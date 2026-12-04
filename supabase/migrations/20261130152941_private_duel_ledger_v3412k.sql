-- POKADUEL V34.12K: isolated private duel ledger. TEST only until separately approved.
create table public.pd_mp_duels_v3412k (
 duel_id text primary key check (duel_id ~ '^[0-9a-f]{32}$'),
 player0 uuid not null,
 player1 uuid not null,
 winner smallint not null check (winner in (0,1)),
 cause text not null check (cause in ('normal','abandon','inaction','disconnect')),
 columns0 smallint not null check (columns0 between 0 and 5),
 columns1 smallint not null check (columns1 between 0 and 5),
 finished_at timestamptz not null,
 check (player0<>player1),
 check (columns0+columns1<=5)
);
create index pd_mp_k_p0 on public.pd_mp_duels_v3412k(player0,finished_at desc,duel_id);
create index pd_mp_k_p1 on public.pd_mp_duels_v3412k(player1,finished_at desc,duel_id);
alter table public.pd_mp_duels_v3412k enable row level security;
revoke all on public.pd_mp_duels_v3412k from public,anon,authenticated,service_role;
grant select,insert on public.pd_mp_duels_v3412k to service_role;
create function public.pd_mp_record_v3412k(p_id text,p_0 uuid,p_1 uuid,p_winner smallint,p_cause text,p_c0 smallint,p_c1 smallint,p_finished timestamptz)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 insert into public.pd_mp_duels_v3412k values(p_id,p_0,p_1,p_winner,p_cause,p_c0,p_c1,p_finished) on conflict(duel_id) do nothing;
 if not exists(select 1 from public.pd_mp_duels_v3412k d where d.duel_id=p_id and d.player0=p_0 and d.player1=p_1 and d.winner=p_winner and d.cause=p_cause and d.columns0=p_c0 and d.columns1=p_c1 and d.finished_at=p_finished) then
 raise exception 'DUEL_RESULT_CONFLICT';
 end if;
 return true;
end $$;
revoke all on function public.pd_mp_record_v3412k(text,uuid,uuid,smallint,text,smallint,smallint,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.pd_mp_record_v3412k(text,uuid,uuid,smallint,text,smallint,smallint,timestamptz) to service_role;
create function public.pd_mp_stats_v3412k(p_uid uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
with games as (
 select duel_id,finished_at,cause,(case when player0=p_uid then winner=0 else winner=1 end) as won,
 case when player0=p_uid then columns0 else columns1 end as my_columns,
 case when player0=p_uid then columns1 else columns0 end as their_columns
 from public.pd_mp_duels_v3412k where player0=p_uid or player1=p_uid
), seq as (
 select *, count(*) filter(where not won) over(order by finished_at desc,duel_id desc rows unbounded preceding) as loss_group from games
), streaks as (select count(*) as n from seq where won group by loss_group)
select jsonb_build_object('played',count(*),'wins',count(*) filter(where won),'losses',count(*) filter(where not won),
 'forfeitWins',count(*) filter(where won and cause<>'normal'),'forfeitLosses',count(*) filter(where not won and cause<>'normal'),
 'abandonLosses',count(*) filter(where not won and cause='abandon'),
 'inactionLosses',count(*) filter(where not won and cause='inaction'),
 'disconnectLosses',count(*) filter(where not won and cause='disconnect'),
 'winRate',coalesce(round(100.0*count(*) filter(where won)/nullif(count(*),0),1),0),
 'currentStreak',count(*) filter(where won and loss_group=0),
 'bestStreak',coalesce((select max(n) from streaks),0),
 'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.finished_at desc,h.duel_id desc) from (select duel_id,finished_at,cause,won,my_columns,their_columns from games order by finished_at desc,duel_id desc limit 30) h),'[]'::jsonb))
from seq
$$;
revoke all on function public.pd_mp_stats_v3412k(uuid) from public,anon,authenticated,service_role;
grant execute on function public.pd_mp_stats_v3412k(uuid) to service_role;