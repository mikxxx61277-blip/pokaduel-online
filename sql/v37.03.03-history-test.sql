begin;
create function pd_social_v370301.history_370303(p_action text,p_peer uuid default null,p_mode text default 'all',p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); result jsonb; total integer; label text; relation text;
begin
 if me is null then raise exception 'AUTH_REQUIRED'; end if;
 if not exists(select 1 from public.pd_account_profile_links where user_id=me) and not exists(select 1 from public.pd_rank_profiles_v3600 where uid=me) then return jsonb_build_object('ok',false,'error','PROFILE_REQUIRED'); end if;
 if p_action is null or p_action not in ('list','detail') or p_mode is null or p_mode not in ('all','private','ranked') or p_offset is null or p_offset<0 or p_offset>1000000 or (p_action='detail' and (p_peer is null or p_peer=me)) then return jsonb_build_object('ok',false,'error','INVALID'); end if;
 with own_duels as (
  select 'ranked'::text as mode,duel_id,player0,player1,winner,cause,columns0,columns1,finished_at from public.pd_rank_duels_v3600 where me in(player0,player1)
  union all
  select 'private',d.duel_id,d.player0,d.player1,d.winner,d.cause,d.columns0,d.columns1,d.finished_at from public.pd_mp_duels_v3412k d where me in(d.player0,d.player1)
    and not exists(select 1 from public.pd_rank_duels_v3600 r where r.duel_id=d.duel_id and me in(r.player0,r.player1))
 ), normalized as (
 select mode,duel_id,case when player0=me then player1 else player0 end peer,finished_at,
 case when winner in(0,1) then winner=case when player0=me then 0 else 1 end else null end won,
 case when cause in('normal','inaction','abandon','disconnect','timeout') then cause else 'other' end cause,
 case when player0=me then columns0 else columns1 end my_columns,case when player0=me then columns1 else columns0 end other_columns
 from own_duels where player0<>player1 and (p_mode='all' or mode=p_mode)
 ), grouped as (
 select peer,count(*) n,count(*) filter(where won is true) wins,count(*) filter(where won is false) losses,max(finished_at) latest from normalized group by peer
 ), page as (
 select * from grouped order by latest desc nulls last,peer offset p_offset limit 30
 ), details as (
 select mode,won,cause,my_columns,other_columns,finished_at,duel_id from normalized where peer=p_peer order by finished_at desc nulls last,mode,duel_id offset p_offset limit 20
 )
 select case when p_action='list' then
 (select coalesce(jsonb_agg(jsonb_build_object('id',p.peer,'alias',pd_social_v370301.alias_of(p.peer),'count',p.n,'wins',p.wins,'losses',p.losses,'last',p.latest,
 'relation',case when exists(select 1 from pd_social_v370301.blocks b where (b.owner_id=me and b.peer_id=p.peer) or (b.owner_id=p.peer and b.peer_id=me)) then 'unavailable'
 when pd_social_v370301.alias_of(p.peer) is null then 'unavailable'
 else coalesce((select case when l.status='accepted' then 'friend' when l.status='pending' and l.requester=me then 'outgoing' when l.status='pending' then 'incoming' else 'available' end from pd_social_v370301.links l where l.low_id=least(me,p.peer) and l.high_id=greatest(me,p.peer)),'available') end) order by p.latest desc nulls last,p.peer),'[]'::jsonb) from page p)
 else (select coalesce(jsonb_agg(jsonb_build_object('mode',d.mode,'won',d.won,'cause',d.cause,'my_columns',d.my_columns,'other_columns',d.other_columns,'date',d.finished_at) order by d.finished_at desc nulls last,d.mode,d.duel_id),'[]'::jsonb) from details d) end,
 case when p_action='list' then (select count(*) from grouped) else (select count(*) from normalized where peer=p_peer) end
 into result,total;
 return jsonb_build_object('ok',true,'items',result,'total',total,'more',p_offset+jsonb_array_length(result)<total);
end;
$$;
revoke all on function pd_social_v370301.history_370303(text,uuid,text,integer) from public,anon,authenticated;
grant execute on function pd_social_v370301.history_370303(text,uuid,text,integer) to authenticated;
create function public.pd_social_history_v370303(p_action text,p_peer uuid default null,p_mode text default 'all',p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$
 select pd_social_v370301.history_370303(p_action,p_peer,p_mode,p_offset)
$$;
revoke all on function public.pd_social_history_v370303(text,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.pd_social_history_v370303(text,uuid,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;