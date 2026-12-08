begin;
create function pd_social_v370301.h2h_370304(p_action text,p_peer uuid default null,p_mode text default 'all',p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); h jsonb; s jsonb;
begin
 if me is null then raise exception 'AUTH_REQUIRED'; end if;
 h:=pd_social_v370301.history_370303(p_action,p_peer,p_mode,p_offset);
 if h->>'ok' is distinct from 'true' or p_action<>'detail' then return h; end if;
 with raw as (
 select 'ranked'::text as mode,duel_id,player0,player1,winner,cause,columns0,columns1,finished_at,
 case when player0=me then after0-before0 else after1-before1 end as elo
 from public.pd_rank_duels_v3600 where (player0=me and player1=p_peer) or (player1=me and player0=p_peer)
 union all
 select 'private',d.duel_id,d.player0,d.player1,d.winner,d.cause,d.columns0,d.columns1,d.finished_at,null::integer
 from public.pd_mp_duels_v3412k d where ((d.player0=me and d.player1=p_peer) or (d.player1=me and d.player0=p_peer))
 and not exists(select 1 from public.pd_rank_duels_v3600 r where r.duel_id=d.duel_id and me in(r.player0,r.player1))
 ), norm as (
 select mode,duel_id,finished_at,cause,elo,
 case when winner in(0,1) then case when winner=case when player0=me then 0 else 1 end then 'W' else 'L' end else '?' end as outcome,
 case when cause='normal' and columns0 between 0 and 5 and columns1 between 0 and 5 and columns0+columns1<=5 then case when player0=me then columns0 else columns1 end end as cw,
 case when cause='normal' and columns0 between 0 and 5 and columns1 between 0 and 5 and columns0+columns1<=5 then case when player0=me then columns1 else columns0 end end as cl
 from raw where p_mode='all' or mode=p_mode
 ), ordered as (
 select *,row_number() over(order by finished_at desc nulls last,mode,duel_id) as rn,
 row_number() over(order by finished_at desc nulls last,mode,duel_id)-row_number() over(partition by outcome order by finished_at desc nulls last,mode,duel_id) as grp
 from norm
 ), streaks as (select outcome,grp,count(*) n,min(rn) first from ordered group by outcome,grp)
 select jsonb_build_object(
 'total',count(*),'wins',count(*) filter(where outcome='W'),'losses',count(*) filter(where outcome='L'),'unknown',count(*) filter(where outcome='?'),
 'last',max(finished_at),'recent',coalesce(jsonb_agg(outcome order by rn) filter(where rn<=10),'[]'::jsonb),
 'current_result',(select outcome from streaks where first=1),'current_length',coalesce((select n from streaks where first=1 and outcome in('W','L')),0),
 'best_win',coalesce((select max(n) from streaks where outcome='W'),0),
 'columns_won',sum(cw),'columns_lost',sum(cl),'scored',count(cw),'perfect',count(*) filter(where cw=5 and cl=0 and outcome='W'),
 'abandon_won',count(*) filter(where cause='abandon' and outcome='W'),'abandon_lost',count(*) filter(where cause='abandon' and outcome='L'),
 'forfeit_won',count(*) filter(where cause in('inaction','disconnect','timeout') and outcome='W'),'forfeit_lost',count(*) filter(where cause in('inaction','disconnect','timeout') and outcome='L'),
 'elo_gain',sum(greatest(elo,0)) filter(where elo is not null),'elo_loss',sum(least(elo,0)) filter(where elo is not null),'elo_net',sum(elo),'elo_count',count(elo))
 into s from ordered;
 return h||jsonb_build_object('summary',s);
end $$;
revoke all on function pd_social_v370301.h2h_370304(text,uuid,text,integer) from public,anon,authenticated;
grant execute on function pd_social_v370301.h2h_370304(text,uuid,text,integer) to authenticated;
create function public.pd_social_history_v370304(p_action text,p_peer uuid default null,p_mode text default 'all',p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$
 select pd_social_v370301.h2h_370304(p_action,p_peer,p_mode,p_offset)
$$;
revoke all on function public.pd_social_history_v370304(text,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.pd_social_history_v370304(text,uuid,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;