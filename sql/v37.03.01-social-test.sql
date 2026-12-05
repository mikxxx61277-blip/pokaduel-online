begin;
create schema pd_social_v370301;
revoke all on schema pd_social_v370301 from public, anon, authenticated;
grant usage on schema pd_social_v370301 to authenticated;
create table pd_social_v370301.links (
  low_id uuid not null references auth.users(id) on delete cascade,
  high_id uuid not null references auth.users(id) on delete cascade,
  requester uuid not null,
  status text not null check(status in ('pending','accepted','closed')),
  updated_at timestamptz not null default now(),
  primary key(low_id,high_id),
  check(low_id<high_id), check(requester in (low_id,high_id))
);
create table pd_social_v370301.blocks (
  owner_id uuid not null references auth.users(id) on delete cascade,
  peer_id uuid not null references auth.users(id) on delete cascade,
  primary key(owner_id,peer_id), check(owner_id<>peer_id)
);
create table pd_social_v370301.requests (
  sender uuid not null references auth.users(id) on delete cascade,
  sent_at timestamptz not null default now()
);
create index pd_social_requests_sender_date on pd_social_v370301.requests(sender,sent_at);
create index pd_social_links_high on pd_social_v370301.links(high_id);
create index pd_social_blocks_peer on pd_social_v370301.blocks(peer_id);
alter table pd_social_v370301.links enable row level security;
alter table pd_social_v370301.blocks enable row level security;
alter table pd_social_v370301.requests enable row level security;
revoke all on all tables in schema pd_social_v370301 from public,anon,authenticated;
create function pd_social_v370301.alias_of(p_uid uuid) returns text
language sql stable security invoker set search_path = '' as $$
 select nullif(normalize(btrim(regexp_replace(p.baseline_json #>> '{playerState,rewardCollectionV3412G,avatarName}', '[[:space:]]+', ' ', 'g')), NFC),'')
 from public.pd_account_profile_links l join public.player_stats_profiles p using(profile_hash)
 where l.user_id=p_uid
$$;
revoke all on function pd_social_v370301.alias_of(uuid) from public,anon,authenticated;
create function pd_social_v370301.act(p_action text,p_peer uuid default null,p_alias text default null)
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
 if not exists(select 1 from public.pd_account_profile_links where user_id=me) then return jsonb_build_object('ok',false,'error','PROFILE_REQUIRED'); end if;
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
  select l.user_id into peer from public.player_stats_profiles p join public.pd_account_profile_links l using(profile_hash)
  where (nullif(normalize(btrim(regexp_replace(p.baseline_json #>> '{playerState,rewardCollectionV3412G,avatarName}', '[[:space:]]+', ' ', 'g')), NFC),'') collate "C") = (alias_name collate "C") and l.user_id<>me;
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
revoke all on function pd_social_v370301.act(text,uuid,text) from public,anon,authenticated;
grant execute on function pd_social_v370301.act(text,uuid,text) to authenticated;
create function public.pd_social_v370301(p_action text,p_peer uuid default null,p_alias text default null)
returns jsonb language sql security invoker set search_path = '' as $$
 select pd_social_v370301.act(p_action,p_peer,p_alias)
$$;
revoke all on function public.pd_social_v370301(text,uuid,text) from public,anon,authenticated;
grant execute on function public.pd_social_v370301(text,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;