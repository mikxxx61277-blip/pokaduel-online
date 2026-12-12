begin;
create table pd_social_v370301.identity_v370305(
 uid uuid primary key references auth.users(id) on delete cascade,
 alias text collate "C" not null unique,
 updated_at timestamptz not null default now()
);
alter table pd_social_v370301.identity_v370305 enable row level security;
revoke all on pd_social_v370301.identity_v370305 from public,anon,authenticated;
create function pd_social_v370301.norm_name_370305(v text) returns text language sql immutable security invoker set search_path='' as $$
 select nullif(normalize(btrim(regexp_replace(v,'[[:space:]]+',' ','g')),NFC),'')
$$;
create function pd_social_v370301.name_taken_370305(v text,u uuid,h text default null) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.player_stats_profiles p left join public.pd_account_profile_links l using(profile_hash)
 where p.profile_hash is distinct from h and (u is null or l.user_id is distinct from u)
 and (pd_social_v370301.norm_name_370305(p.baseline_json #>> '{playerState,rewardCollectionV3412G,avatarName}') collate "C")=(v collate "C"))
 or exists(select 1 from public.pd_rank_profiles_v3600 r where r.uid is distinct from u and (pd_social_v370301.norm_name_370305(r.alias) collate "C")=(v collate "C"))
 or exists(select 1 from pd_social_v370301.identity_v370305 i where i.uid is distinct from u and (i.alias collate "C")=(v collate "C"))
$$;
create function pd_social_v370301.guard_solo_name_370305() returns trigger language plpgsql security definer set search_path='' as $$
declare v text:=pd_social_v370301.norm_name_370305(new.baseline_json #>> '{playerState,rewardCollectionV3412G,avatarName}'); u uuid;
begin
 if tg_op='UPDATE' and v is not distinct from pd_social_v370301.norm_name_370305(old.baseline_json #>> '{playerState,rewardCollectionV3412G,avatarName}') then return new; end if;
 if v is null then return new;end if;
 perform pg_advisory_xact_lock(370305);
 select user_id into u from public.pd_account_profile_links where profile_hash=new.profile_hash;
 if pd_social_v370301.name_taken_370305(v,u,new.profile_hash) then raise unique_violation using message='AVATAR_NAME_TAKEN';end if;
 return new;
end $$;
create trigger pd_guard_solo_name_370305 before insert or update of baseline_json on public.player_stats_profiles for each row execute function pd_social_v370301.guard_solo_name_370305();
create function pd_social_v370301.guard_rank_name_370305() returns trigger language plpgsql security definer set search_path='' as $$
declare v text:=pd_social_v370301.norm_name_370305(new.alias);
begin
 if tg_op='UPDATE' and v is not distinct from pd_social_v370301.norm_name_370305(old.alias) then return new; end if;
 if v is null then return new;end if;
 perform pg_advisory_xact_lock(370305);
 if pd_social_v370301.name_taken_370305(v,new.uid,null) then raise unique_violation using message='AVATAR_NAME_TAKEN';end if;
 return new;
end $$;
create trigger pd_guard_rank_name_370305 before insert or update of alias on public.pd_rank_profiles_v3600 for each row execute function pd_social_v370301.guard_rank_name_370305();
create or replace function pd_social_v370301.alias_of(p_uid uuid) returns text language sql stable security invoker set search_path='' as $$
 select coalesce(
 (select pd_social_v370301.norm_name_370305(p.baseline_json #>> '{playerState,rewardCollectionV3412G,avatarName}') from public.pd_account_profile_links l join public.player_stats_profiles p using(profile_hash) where l.user_id=p_uid),
 (select i.alias from pd_social_v370301.identity_v370305 i where i.uid=p_uid),
 (select pd_social_v370301.norm_name_370305(r.alias) from public.pd_rank_profiles_v3600 r where r.uid=p_uid and not pd_social_v370301.name_taken_370305(pd_social_v370301.norm_name_370305(r.alias),p_uid,null))
 )
$$;
create function pd_social_v370301.identity_370305(p_action text,p_alias text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); v text; linked boolean; current_name text;
begin
 if me is null or not exists(select 1 from auth.users where id=me and email_confirmed_at is not null) then raise exception 'AUTH_REQUIRED'; end if;
 select exists(select 1 from public.pd_account_profile_links where user_id=me) into linked;
 if p_action='get' then return jsonb_build_object('ok',true,'alias',pd_social_v370301.alias_of(me),'linked',linked);end if;
 if p_action is distinct from 'claim' then return jsonb_build_object('ok',false,'error','INVALID');end if;
 -- A linked Solo profile is changed only via its existing guarded save mechanism.
 if linked then return jsonb_build_object('ok',false,'error','SOLO_PROFILE');end if;
 v:=pd_social_v370301.norm_name_370305(p_alias);
 if v is null or char_length(v)>20 or char_length(p_alias)>80 or v !~ '^[[:alnum:] _.-]+$' then return jsonb_build_object('ok',false,'error','INVALID_NAME');end if;
 perform pg_advisory_xact_lock(370305);
 if exists(select 1 from public.pd_account_profile_links where user_id=me) then return jsonb_build_object('ok',false,'error','SOLO_PROFILE');end if;
 if (v ~* '^JOUEUR-[0-9A-F]{8}$' and not exists(select 1 from public.pd_rank_profiles_v3600 where uid=me and (alias collate "C")=(v collate "C"))) or pd_social_v370301.name_taken_370305(v,me,null) then return jsonb_build_object('ok',false,'error','AVATAR_NAME_TAKEN');end if;
 insert into pd_social_v370301.identity_v370305(uid,alias) values(me,v) on conflict(uid) do update set alias=excluded.alias,updated_at=now();
 return jsonb_build_object('ok',true,'alias',v,'linked',false);
end $$;
revoke all on function pd_social_v370301.norm_name_370305(text),pd_social_v370301.name_taken_370305(text,uuid,text),pd_social_v370301.guard_solo_name_370305(),pd_social_v370301.guard_rank_name_370305(),pd_social_v370301.identity_370305(text,text) from public,anon,authenticated;
grant execute on function pd_social_v370301.identity_370305(text,text) to authenticated;
create function public.pd_identity_v370305(p_action text,p_alias text default null) returns jsonb language sql security invoker set search_path='' as $$
 select pd_social_v370301.identity_370305(p_action,p_alias)
$$;
revoke all on function public.pd_identity_v370305(text,text) from public,anon,authenticated;
grant execute on function public.pd_identity_v370305(text,text) to authenticated;
CREATE OR REPLACE FUNCTION pd_social_v370301.act(p_action text, p_peer uuid DEFAULT NULL::uuid, p_alias text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 me uuid := auth.uid();
 peer uuid := p_peer;
 lo uuid; hi uuid;
 rel pd_social_v370301.links%rowtype;
 blocked boolean; mine boolean;
 alias_name text; state text; items jsonb;
begin
 if me is null then raise exception 'AUTH_REQUIRED'; end if;
 if not exists(select 1 from public.pd_account_profile_links where user_id=me) and not exists(select 1 from public.pd_rank_profiles_v3600 where uid=me) and not exists(select 1 from pd_social_v370301.identity_v370305 where uid=me) then return jsonb_build_object('ok',false,'error','PROFILE_REQUIRED'); end if;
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
  -- All names are compared using the same account identity projection.
  select case when count(*)=1 then (array_agg(c.uid))[1] else null end into peer
  from (
    select l.user_id as uid from public.pd_account_profile_links l join public.player_stats_profiles p using(profile_hash)
    where (pd_social_v370301.norm_name_370305(p.baseline_json #>> '{playerState,rewardCollectionV3412G,avatarName}') collate "C")=(alias_name collate "C")
    union
    select r.uid from public.pd_rank_profiles_v3600 r where (pd_social_v370301.norm_name_370305(r.alias) collate "C")=(alias_name collate "C")
    union
    select i.uid from pd_social_v370301.identity_v370305 i where (i.alias collate "C")=(alias_name collate "C")
  ) c where (pd_social_v370301.alias_of(c.uid) collate "C")=(alias_name collate "C");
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
$function$
;
revoke all on function pd_social_v370301.act(text,uuid,text) from public,anon,authenticated;
grant execute on function pd_social_v370301.act(text,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;