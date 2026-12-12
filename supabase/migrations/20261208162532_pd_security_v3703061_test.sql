-- CANDIDATE TEST ONLY. Coordinate server and client activation; do not apply before backup.
begin;
create function pd_social_v370301.invite_room_3703061(p_action text,p_actor uuid,p_invite uuid,p_device text,p_code text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v pd_social_v370301.invites_v370302%rowtype;
begin
 if p_actor is null or p_invite is null or p_device is null or p_device !~ '^[0-9a-f]{32}$' or p_code is null or p_code !~ '^[A-F0-9]{10}$' then return jsonb_build_object('ok',false); end if;
 if not exists(select 1 from auth.users where id=p_actor and email_confirmed_at is not null) then return jsonb_build_object('ok',false);end if;
 perform pg_advisory_xact_lock(370301);
 select * into v from pd_social_v370301.invites_v370302 where id=p_invite for update;
 if not found or v.expires_at<=now() or not pd_social_v370301.is_friend_370302(v.sender,v.receiver) then return jsonb_build_object('ok',false);end if;
 if p_action='bind' and v.state='accepted' and p_actor=v.sender and p_device=v.sender_device then
   if exists(select 1 from pd_social_v370301.invites_v370302 where room_code=p_code and state='room' and expires_at>now() and id<>v.id) then return jsonb_build_object('ok',false);end if;
   update pd_social_v370301.invites_v370302 set state='room',room_code=p_code,updated_at=now() where id=v.id;
   return jsonb_build_object('ok',true,'receiver',v.receiver);
 elsif p_action='join' and v.state='room' and v.room_code=p_code and p_actor=v.receiver and p_device=v.receiver_device then
   update pd_social_v370301.invites_v370302 set state='joined',room_code=null,updated_at=now() where id=v.id;
   return jsonb_build_object('ok',true,'sender',v.sender);
 end if;
 return jsonb_build_object('ok',false);
end $$;
revoke all on function pd_social_v370301.invite_room_3703061(text,uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant usage on schema pd_social_v370301 to service_role;
grant execute on function pd_social_v370301.invite_room_3703061(text,uuid,uuid,text,text) to service_role;
create function public.pd_invite_room_v3703061(p_action text,p_actor uuid,p_invite uuid,p_device text,p_code text)
returns jsonb language sql security invoker set search_path='' as $$ select pd_social_v370301.invite_room_3703061(p_action,p_actor,p_invite,p_device,p_code) $$;
revoke all on function public.pd_invite_room_v3703061(text,uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.pd_invite_room_v3703061(text,uuid,uuid,text,text) to service_role;
CREATE OR REPLACE FUNCTION pd_social_v370301.duel_370302(p_action text, p_device text, p_state text DEFAULT NULL::text, p_peer uuid DEFAULT NULL::uuid, p_invite uuid DEFAULT NULL::uuid, p_code text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid:=auth.uid(); v pd_social_v370301.invites_v370302%rowtype; friends jsonb; invitations jsonb; other uuid;
begin
 if me is null then raise exception 'AUTH_REQUIRED'; end if;
 if p_device is null or p_device !~ '^[0-9a-f]{32}$' or p_action is null or p_action not in ('pulse','invite','accept','decline','cancel','publish','joined') then return jsonb_build_object('ok',false,'error','INVALID'); end if;
 if pd_social_v370301.alias_of(me) is null then return jsonb_build_object('ok',false,'error','NAME_REQUIRED'); end if;
 -- All mutations use the social lock, also used by remove/block actions.
 if p_action='pulse' then
  if p_state is null or p_state not in ('ready','busy','dnd','away') then return jsonb_build_object('ok',false,'error','INVALID'); end if;
  insert into pd_social_v370301.presence_v370302(uid,device,state,seen_at) values(me,p_device,p_state,now())
   on conflict(uid,device) do update set state=excluded.state,seen_at=excluded.seen_at;
  delete from pd_social_v370301.presence_v370302 where uid=me and seen_at<now()-interval '2 minutes';
  delete from pd_social_v370301.invites_v370302 where sender=me and created_at<now()-interval '1 day';
  select coalesce(jsonb_agg(jsonb_build_object('id',q.peer,'status',pd_social_v370301.presence_370302(q.peer))),'[]'::jsonb) into friends
  from (select case when low_id=me then high_id else low_id end as peer from pd_social_v370301.links where me in(low_id,high_id) and status='accepted') q
  where pd_social_v370301.is_friend_370302(me,q.peer);
  select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'peer',case when i.sender=me then i.receiver else i.sender end,'alias',pd_social_v370301.alias_of(case when i.sender=me then i.receiver else i.sender end),'direction',case when i.sender=me then 'out' else 'in' end,'state',i.state,'seconds',greatest(0,ceil(extract(epoch from i.expires_at-now()))::integer),'code',case when i.state='room' then i.room_code else null end) order by i.created_at),'[]'::jsonb) into invitations
  from pd_social_v370301.invites_v370302 i
  where ((i.sender=me and i.sender_device=p_device) or (i.receiver=me and (i.state='pending' or i.receiver_device=p_device)))
    and ((i.state in ('pending','accepted','room') and i.expires_at>now()) or (i.state in ('declined','cancelled','joined') and i.updated_at>now()-interval '15 seconds'))
    and pd_social_v370301.is_friend_370302(i.sender,i.receiver);
  return jsonb_build_object('ok',true,'friends',friends,'invites',invitations);
 end if;
 perform pg_advisory_xact_lock(370301);
 if p_action='invite' then
  if p_peer is null or p_peer=me or not pd_social_v370301.is_friend_370302(me,p_peer) then return jsonb_build_object('ok',false,'error','UNAVAILABLE'); end if;
  if pd_social_v370301.presence_370302(p_peer)<>'ready' or pd_social_v370301.presence_370302(me)<>'ready' or not exists(select 1 from pd_social_v370301.presence_v370302 where uid=me and device=p_device and state='ready' and seen_at>now()-interval '20 seconds') then return jsonb_build_object('ok',false,'error','UNAVAILABLE'); end if;
  if exists(select 1 from pd_social_v370301.invites_v370302 where (sender in(me,p_peer) or receiver in(me,p_peer)) and state in ('pending','accepted','room') and expires_at>now()) then return jsonb_build_object('ok',false,'error','ALREADY'); end if;
  if (select count(*) from pd_social_v370301.invites_v370302 where sender=me and created_at>now()-interval '1 minute')>=5 or exists(select 1 from pd_social_v370301.invites_v370302 where sender=me and receiver=p_peer and created_at>now()-interval '15 seconds') then return jsonb_build_object('ok',false,'error','LIMIT'); end if;
  insert into pd_social_v370301.invites_v370302(sender,receiver,sender_device) values(me,p_peer,p_device) returning * into v;
  return jsonb_build_object('ok',true,'id',v.id);
 end if;
 select * into v from pd_social_v370301.invites_v370302 where id=p_invite and me in(sender,receiver) for update;
 if not found or v.expires_at<=now() or not pd_social_v370301.is_friend_370302(v.sender,v.receiver) then return jsonb_build_object('ok',false,'error','UNAVAILABLE'); end if;
 if (me=v.sender and v.sender_device<>p_device) or (me=v.receiver and v.receiver_device is not null and v.receiver_device<>p_device) then return jsonb_build_object('ok',false,'error','UNAVAILABLE'); end if;
 if p_action='accept' and me=v.receiver and v.state='pending' then
  if pd_social_v370301.presence_370302(v.sender)<>'ready' or pd_social_v370301.presence_370302(me)<>'ready' or not exists(select 1 from pd_social_v370301.presence_v370302 where uid=me and device=p_device and state='ready' and seen_at>now()-interval '20 seconds') then return jsonb_build_object('ok',false,'error','UNAVAILABLE'); end if;
  update pd_social_v370301.invites_v370302 set state='accepted',receiver_device=p_device,expires_at=now()+interval '90 seconds',updated_at=now() where id=v.id;
 elsif p_action='decline' and me=v.receiver and v.state='pending' then
  update pd_social_v370301.invites_v370302 set state='declined',receiver_device=p_device,updated_at=now() where id=v.id;
 elsif p_action='cancel' and v.state in ('pending','accepted','room') then
  update pd_social_v370301.invites_v370302 set state='cancelled',room_code=null,updated_at=now() where id=v.id;
 elsif p_action='publish' and me=v.sender and v.state='room' and p_code=v.room_code then
  -- Acknowledgement only. Only the trusted lobby service may publish a room.
  return jsonb_build_object('ok',true);
 elsif p_action='publish' and me=v.sender and v.state='joined' then
  return jsonb_build_object('ok',true);
 elsif p_action='joined' and me=v.receiver and v.state='joined' then
  -- Acknowledgement only. The trusted lobby service has already validated joining.
  return jsonb_build_object('ok',true);
 else return jsonb_build_object('ok',false,'error','INVALID'); end if;
 return jsonb_build_object('ok',true);
end;
$function$
;
revoke all on function pd_social_v370301.duel_370302(text,text,text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function pd_social_v370301.duel_370302(text,text,text,uuid,uuid,text) to authenticated;
-- The new SOLO profile is created only on an explicit authenticated request by the lobby server.
-- No claim of an arbitrary existing hash; no merge or change of UID.
create function pd_social_v370301.create_solo_3703061(p_actor uuid,p_hash text,p_baseline jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v text; b jsonb;
begin
 if p_actor is null or not exists(select 1 from auth.users where id=p_actor and email_confirmed_at is not null) then raise exception 'AUTH_REQUIRED';end if;
 perform pg_advisory_xact_lock(370305);
 if exists(select 1 from public.pd_account_profile_links where user_id=p_actor) then return jsonb_build_object('ok',true,'created',false);end if;
 v:=pd_social_v370301.alias_of(p_actor);
 if v is null then return jsonb_build_object('ok',false,'error','NAME_REQUIRED');end if;
 if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_baseline is null or jsonb_typeof(p_baseline)<>'object' or jsonb_typeof(p_baseline->'playerState') is distinct from 'object' then return jsonb_build_object('ok',false,'error','INVALID');end if;
 -- Insert without avatar, link only the new profile, then save the existing account's confirmed alias.
 b:=jsonb_set(p_baseline,'{playerState,rewardCollectionV3412G}','{}'::jsonb,true);
 insert into public.player_stats_profiles(profile_hash,baseline_json) values(p_hash,b);
 insert into public.pd_account_profile_links(user_id,profile_hash) values(p_actor,p_hash);
 update public.player_stats_profiles set baseline_json=jsonb_set(b,'{playerState,rewardCollectionV3412G,avatarName}',to_jsonb(v),true) where profile_hash=p_hash;
 return jsonb_build_object('ok',true,'created',true);
end $$;
revoke all on function pd_social_v370301.create_solo_3703061(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function pd_social_v370301.create_solo_3703061(uuid,text,jsonb) to service_role;
create function public.pd_create_solo_v3703061(p_actor uuid,p_hash text,p_baseline jsonb)
returns jsonb language sql security invoker set search_path='' as $$ select pd_social_v370301.create_solo_3703061(p_actor,p_hash,p_baseline) $$;
revoke all on function public.pd_create_solo_v3703061(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.pd_create_solo_v3703061(uuid,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;