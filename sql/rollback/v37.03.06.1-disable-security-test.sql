-- TEST ONLY: restore legacy invite behavior and disable new endpoints. Preserves all existing accounts and progression.
begin;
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
 elsif p_action='publish' and me=v.sender and v.state='accepted' and p_code ~ '^[A-Z0-9]{10}$' then
  update pd_social_v370301.invites_v370302 set state='room',room_code=p_code,updated_at=now() where id=v.id;
 elsif p_action='joined' and me=v.receiver and v.state='room' then
  update pd_social_v370301.invites_v370302 set state='joined',room_code=null,updated_at=now() where id=v.id;
 else return jsonb_build_object('ok',false,'error','INVALID'); end if;
 return jsonb_build_object('ok',true);
end;
$function$;
revoke execute on function public.pd_invite_room_v3703061(text,uuid,uuid,text,text) from service_role;
revoke execute on function pd_social_v370301.invite_room_3703061(text,uuid,uuid,text,text) from service_role;
revoke execute on function public.pd_create_solo_v3703061(uuid,text,jsonb) from service_role;
revoke execute on function pd_social_v370301.create_solo_3703061(uuid,text,jsonb) from service_role;
revoke usage on schema pd_social_v370301 from service_role;
notify pgrst,'reload schema';
commit;
