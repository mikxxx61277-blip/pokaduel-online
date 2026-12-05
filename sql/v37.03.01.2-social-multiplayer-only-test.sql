begin;
create or replace function pd_social_v370301.alias_of(p_uid uuid) returns text
language sql stable security invoker set search_path = '' as $$
 select coalesce(
 (select nullif(normalize(btrim(regexp_replace(p.baseline_json #>> '{playerState,rewardCollectionV3412G,avatarName}', '[[:space:]]+', ' ', 'g')), NFC),'')
 from public.pd_account_profile_links l join public.player_stats_profiles p using(profile_hash)
 where l.user_id=p_uid),
 (select nullif(normalize(btrim(regexp_replace(r.alias,'[[:space:]]+',' ','g')),NFC),'')
 from public.pd_rank_profiles_v3600 r where r.uid=p_uid
 and not exists(select 1 from public.player_stats_profiles p
 where (nullif(normalize(btrim(regexp_replace(p.baseline_json #>> '{playerState,rewardCollectionV3412G,avatarName}', '[[:space:]]+', ' ', 'g')), NFC),'') collate "C") =
 (nullif(normalize(btrim(regexp_replace(r.alias,'[[:space:]]+',' ','g')),NFC),'') collate "C")))
 )
$$;
create or replace function pd_social_v370301.act(p_action text,p_peer uuid default null,p_alias text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 me uuid := auth.uid();
 peer uuid := p_peer;
 lo uuid; hi uuid;
 rel pd_social_v370301.links%rowtype;
 blocked boolean; mine boolean;
 alias_name text; state text; items jsonb;
begin
 if me is null then raise exception 'AUTH_REQUIRED'; end if;
 if not exists(select 1 from public.pd_account_profile_links where user_id=me) and not exists(select 1 from public.pd_rank_profiles_v3600 where uid=me) then return jsonb_build_object('ok',false,'error','PROFILE_REQUIRED'); end if;
 if p_action not in ('list','search','request','accept','decline','cancel','remove','block','unblock') or p_action is null then return jsonb_build_object('ok',false,'error','INVALID'); end if;
 if p_action='list' then
  select coalesce(jsonb_agg(jsonb_build_object('id',q.peer,'alias',pd_social_v370301.alias_of(q.peer),'state',q.state) order by q.state,pd_social_v370301.alias_of(q.peer)), '[]'::jsonb) into items
  from (
   select case when l.low_id=me then l.high_id else l.low_id end as peer,
    case when l.status='accepted' then 'friend' when l.requester=me then 'outgoing' else 'incoming' end as state
   from pd_social_v370301.links l where me in(l.low_id,l.high_id) and l.status<>'closed'
   and not exists(select 1 from pd_social_v370301.blocks b where (b.owner_id=l.low_id and b.peer_id=l.high_id) or (b.owner_id=l.high_id and b.peer_id=l.low_id))
   union all select peer_id,'blocked' from pd_social_v370301.blocks where owner_id=me
  ) q;
  return jsonb_build_object('ok',true,'items',items,'named',pd_social_v370301.alias_of(me) is not null);
 end if;
 if pd_social_v370301.alias_of(me) is null then return jsonb_build_object('ok',false,'error','NAME_REQUIRED'); end if;
 if p_action='search' then
  if p_alias is null or char_length(p_alias)>80 then return jsonb_build_object('ok',false,'error','INVALID'); end if;
  alias_name:=nullif(normalize(btrim(regexp_replace(p_alias,'[[:space:]]+',' ','g')),NFC),'');
  if alias_name is null then return jsonb_build_object('ok',false,'error','INVALID'); end if;
  -- Exact lookup across both account types; ambiguous names are never resolved arbitrarily.
  select case when count(*)=1 then (array_agg(c.uid))[1] else null end into peer
  from (
    select l.user_id as uid from public.player_stats_profiles p join public.pd_account_profile_links l using(profile_hash)
    where (nullif(normalize(btrim(regexp_replace(p.baseline_json #>> '{playerState,rewardCollectionV3412G,avatarName}', '[[:space:]]+', ' ', 'g')), NFC),'') collate "C") = (alias_name collate "C")
    union
    select r.uid from public.pd_rank_profiles_v3600 r
    where (nullif(normalize(btrim(regexp_replace(r.alias,'[[:space:]]+',' ','g')),NFC),'') collate "C")=(alias_name collate "C")
    and (pd_social_v370301.alias_of(r.uid) collate "C")=(alias_name collate "C")
  ) c;
  if peer=me then peer:=null; end if;
 else
  if peer is null or peer=me then return jsonb_build_object('ok',false,'error','UNAVAILABLE'); end if;
  -- Single transaction lock serializes social mutations in TEST; no gameplay table is locked.
  perform pg_advisory_xact_lock(370301);
 end if;
 if peer is null then return jsonb_build_object('ok',false,'error','UNAVAILABLE'); end if;
 lo:=least(me,peer); hi:=greatest(me,peer);
 select * into rel from pd_social_v370301.links where low_id=lo and high_id=hi;
 select exists(select 1 from pd_social_v370301.blocks where owner_id=me and peer_id=peer) into mine;
 select exists(select 1 from pd_social_v370301.blocks where (owner_id=me and peer_id=peer) or (owner_id=peer and peer_id=me)) into blocked;
 if p_action='unblock' then
  delete from pd_social_v370301.blocks where owner_id=me and peer_id=peer;
  return jsonb_build_object('ok',true);
 end if;
 if p_action='block' then
  -- Only known contacts or a currently discoverable named account can be blocked.
  if not mine and rel.low_id is null and pd_social_v370301.alias_of(peer) is null then return jsonb_build_object('ok',false,'error','UNAVAILABLE'); end if;
  insert into pd_social_v370301.blocks(owner_id,peer_id) values(me,peer) on conflict do nothing;
  update pd_social_v370301.links set status='closed',updated_at=now() where low_id=lo and high_id=hi;
  return jsonb_build_object('ok',true);
 end if;
 if blocked or pd_social_v370301.alias_of(peer) is null then return jsonb_build_object('ok',false,'error','UNAVAILABLE'); end if;
 if p_action='search' then
  state:=case when rel.status='accepted' then 'friend' when rel.status='pending' and rel.requester=me then 'outgoing' when rel.status='pending' then 'incoming' else 'available' end;
  return jsonb_build_object('ok',true,'item',jsonb_build_object('id',peer,'alias',pd_social_v370301.alias_of(peer),'state',state));
 elsif p_action='request' then
  if rel.status in ('pending','accepted') then return jsonb_build_object('ok',false,'error','ALREADY'); end if;
  if rel.status='closed' and rel.updated_at>now()-interval '24 hours' then return jsonb_build_object('ok',false,'error','COOLDOWN'); end if;
  if (select count(*) from pd_social_v370301.requests where sender=me and sent_at>now()-interval '24 hours')>=20 then return jsonb_build_object('ok',false,'error','LIMIT'); end if;
  if (select count(*) from pd_social_v370301.links where me in(low_id,high_id) and status<>'closed')>=200
    or (select count(*) from pd_social_v370301.links where peer in(low_id,high_id) and status<>'closed')>=200 then return jsonb_build_object('ok',false,'error','LIMIT'); end if;
  insert into pd_social_v370301.links(low_id,high_id,requester,status,updated_at) values(lo,hi,me,'pending',now())
  on conflict(low_id,high_id) do update set requester=excluded.requester,status='pending',updated_at=now();
  insert into pd_social_v370301.requests(sender) values(me);
  delete from pd_social_v370301.requests where sender=me and sent_at<now()-interval '48 hours';
 elsif p_action='accept' then
  if rel.status is distinct from 'pending' or rel.requester=me then return jsonb_build_object('ok',false,'error','INVALID'); end if;
  update pd_social_v370301.links set status='accepted',updated_at=now() where low_id=lo and high_id=hi;
 elsif p_action in ('decline','cancel','remove') then
  if not coalesce((p_action='decline' and rel.status='pending' and rel.requester<>me) or (p_action='cancel' and rel.status='pending' and rel.requester=me) or (p_action='remove' and rel.status='accepted'),false) then return jsonb_build_object('ok',false,'error','INVALID'); end if;
  update pd_social_v370301.links set status='closed',updated_at=now() where low_id=lo and high_id=hi;
 else return jsonb_build_object('ok',false,'error','INVALID');
 end if;
 return jsonb_build_object('ok',true);
end;
$$;
revoke all on function pd_social_v370301.alias_of(uuid) from public,anon,authenticated;
revoke all on function pd_social_v370301.act(text,uuid,text) from public,anon,authenticated;
grant execute on function pd_social_v370301.act(text,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;