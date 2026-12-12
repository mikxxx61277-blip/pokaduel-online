begin;
create table pd_social_v370301.presence_v370302 (
 uid uuid not null references auth.users(id) on delete cascade,
 device text not null check(device ~ '^[0-9a-f]{32}$'),
 state text not null check(state in ('ready','busy','dnd','away')),
 seen_at timestamptz not null default now(), primary key(uid,device)
);
create table pd_social_v370301.invites_v370302 (
 id uuid primary key default gen_random_uuid(),
 sender uuid not null references auth.users(id) on delete cascade,
 receiver uuid not null references auth.users(id) on delete cascade,
 sender_device text not null, receiver_device text,
 state text not null default 'pending' check(state in ('pending','accepted','room','joined','declined','cancelled')),
 room_code text check(room_code is null or room_code ~ '^[A-Z0-9]{10}$'),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '60 seconds',
 updated_at timestamptz not null default now(),
 check(sender<>receiver)
);
create index pd_invite370302_sender on pd_social_v370301.invites_v370302(sender,created_at);
create index pd_invite370302_receiver on pd_social_v370301.invites_v370302(receiver,expires_at);
alter table pd_social_v370301.presence_v370302 enable row level security;
alter table pd_social_v370301.invites_v370302 enable row level security;
revoke all on pd_social_v370301.presence_v370302,pd_social_v370301.invites_v370302 from public,anon,authenticated;
create function pd_social_v370301.is_friend_370302(a uuid,b uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from pd_social_v370301.links l where l.low_id=least(a,b) and l.high_id=greatest(a,b) and l.status='accepted')
 and not exists(select 1 from pd_social_v370301.blocks x where (x.owner_id=a and x.peer_id=b) or (x.owner_id=b and x.peer_id=a))
$$;
create function pd_social_v370301.presence_370302(a uuid) returns text language sql stable security invoker set search_path='' as $$
 select case when count(*) filter(where state='busy')>0 then 'busy'
 when count(*) filter(where state='ready')>0 then 'ready'
 when count(*) filter(where state='dnd')>0 then 'dnd' else 'offline' end
 from pd_social_v370301.presence_v370302 where uid=a and seen_at>now()-interval '20 seconds'
$$;
create function pd_social_v370301.duel_370302(p_action text,p_device text,p_state text default null,p_peer uuid default null,p_invite uuid default null,p_code text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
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
$$;
revoke all on function pd_social_v370301.is_friend_370302(uuid,uuid),pd_social_v370301.presence_370302(uuid),pd_social_v370301.duel_370302(text,text,text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function pd_social_v370301.duel_370302(text,text,text,uuid,uuid,text) to authenticated;
create function public.pd_social_duel_v370302(p_action text,p_device text,p_state text default null,p_peer uuid default null,p_invite uuid default null,p_code text default null)
returns jsonb language sql security invoker set search_path='' as $$
 select pd_social_v370301.duel_370302(p_action,p_device,p_state,p_peer,p_invite,p_code)
$$;
revoke all on function public.pd_social_duel_v370302(text,text,text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.pd_social_duel_v370302(text,text,text,uuid,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;