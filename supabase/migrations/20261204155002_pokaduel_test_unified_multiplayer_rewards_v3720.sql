
create table public.pd_rank_reward_facts_v3720(
 duel_id text primary key references public.pd_rank_duels_v3600(duel_id),
 facts jsonb not null check(jsonb_typeof(facts)='object')
);
alter table public.pd_rank_reward_facts_v3720 enable row level security;
revoke all on public.pd_rank_reward_facts_v3720 from public,anon,authenticated;
grant select,insert on public.pd_rank_reward_facts_v3720 to service_role;
create table public.pd_rank_reward_unlocks_v3720(
 uid uuid not null, reward_id text not null,
 source_duel text not null references public.pd_rank_duels_v3600(duel_id),
 primary key(uid,reward_id)
);
alter table public.pd_rank_reward_unlocks_v3720 enable row level security;
revoke all on public.pd_rank_reward_unlocks_v3720 from public,anon,authenticated;
grant select,insert on public.pd_rank_reward_unlocks_v3720 to service_role;
CREATE OR REPLACE FUNCTION public.pd_mp_reward_metrics_v3412l(p_uid uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with combined as (
 select d.duel_id,d.player0,d.player1,d.winner,d.cause,d.columns0,d.columns1,d.finished_at,
 coalesce(e.eligible,false) eligible,coalesce(e.facts,'{}'::jsonb) facts,'private'::text mode
 from public.pd_mp_duels_v3412k d left join public.pd_mp_reward_events_v3412l e using(duel_id)
 where d.player0=p_uid or d.player1=p_uid
 union all
 select d.duel_id,d.player0,d.player1,d.winner,d.cause,d.columns0,d.columns1,d.finished_at,
 d.cause='normal',coalesce(f.facts,'{}'::jsonb),'ranked'::text
 from public.pd_rank_duels_v3600 d left join public.pd_rank_reward_facts_v3720 f using(duel_id)
 where (d.player0=p_uid or d.player1=p_uid)
 and not exists(select 1 from public.pd_mp_duels_v3412k p where p.duel_id=d.duel_id)
), base as (
 select row_number() over(order by d.finished_at,d.duel_id) as seq,d.duel_id,d.finished_at,d.cause,d.eligible,d.facts,d.mode,
 case when d.player0=p_uid then d.player1 else d.player0 end as opponent,
 case when d.player0=p_uid then d.winner=0 else d.winner=1 end as won,
 case when d.player0=p_uid then d.columns0 else d.columns1 end as own,
 case when d.player0=p_uid then d.columns1 else d.columns0 end as opp,
 case when d.player0=p_uid then d.facts->'p0' else d.facts->'p1' end as f,
 (d.finished_at at time zone 'Europe/Paris')::date as day,
 date_trunc('week',d.finished_at at time zone 'Europe/Paris')::date as week
 from combined d
), b as (
 select *, (eligible and won) as good,
 coalesce((f->>'combos')::int,0) as combos,coalesce((f->>'royals')::int,0) as royals,
 coalesce((f->>'sfwin')::int,0) as sfwin,coalesce((f->>'quadwin')::int,0) as quadwin,
 coalesce((f->>'remontada')::boolean,false) as remontada,
 coalesce((f->>'comeback')::boolean,false) as comeback
 from base
), seq as (
 select *,count(*) filter(where not good) over(order by seq rows unbounded preceding) as loss_group,
 count(*) filter(where not good) over(partition by week order by seq rows unbounded preceding) as week_loss,
 count(*) over(order by seq rows between 99 preceding and current row) as n100,
 count(*) filter(where good) over(order by seq rows between 99 preceding and current row) as w100,
 array_agg(opponent) over(order by seq rows between 4 preceding and current row) as last5,
 count(*) filter(where good) over(order by seq rows between 4 preceding and current row) as w5
 from b
), runs as (select count(*) as n from seq where good group by loss_group),
 wruns as (select week,max(n) as best from (select week,week_loss,count(*) n from seq where good group by week,week_loss) q group by week),
 days as (select day,count(*) filter(where eligible) n,count(*) filter(where good) w,coalesce(sum(combos) filter(where eligible),0) c from b group by day),
 weeks as (select b.week,count(*) filter(where eligible) n,count(*) filter(where good) w,count(*) filter(where good and own=5 and opp=0) s,count(distinct opponent) filter(where good) o,count(distinct day) filter(where eligible) d,coalesce(max(wruns.best),0) streak from b left join wruns on wruns.week=b.week group by b.week),
 periods as (select (now() at time zone 'Europe/Paris')::date as today,date_trunc('week',now() at time zone 'Europe/Paris')::date as thisweek),
 daytasks as (select day,n,w,c,((n>=3)::int+(w>=1)::int+(c>=5)::int) as done from days),
 weektasks as (select *,((n>=15)::int+(w>=10)::int+(s>=2)::int+(o>=3)::int+(d>=3)::int+(streak>=5)::int) as done from weeks),
 m as (
 select count(*) filter(where eligible) as played,count(*) filter(where good) as wins,
 count(*) filter(where good and own=5 and opp=0) as sweeps,
 count(*) filter(where good and own=3 and opp=2) as close32,
 coalesce((select max(n) from runs),0) as best,
 coalesce(max(w100) filter(where n100=100),0) as domination,
 count(distinct opponent) filter(where good) as opponents,
 count(distinct day) filter(where eligible) as days,
 coalesce(sum(combos) filter(where eligible),0) as combos,
 coalesce(sum(royals) filter(where eligible),0) as royals,
 coalesce(sum(sfwin) filter(where eligible),0) as sfwin,
 coalesce(sum(quadwin) filter(where eligible),0) as quadwin,
 count(*) filter(where good and remontada) as remontadas,
 count(*) filter(where good and comeback) as comebacks,
 count(*) filter(where good and (facts->>'rematch')::boolean) as rematches,
 coalesce(bool_or(w5=5 and (select count(distinct z) from unnest(last5) z)=5),false) as bluff,
 (select count(*) from weektasks where done=6) as perfect,
 (select coalesce(sum(done),0) from daytasks) as daily_done,
 (select coalesce(sum(done),0) from weektasks) as weekly_done,
 count(*) filter(where cause='normal' and not eligible) as excluded
 from seq
)
select to_jsonb(m) || jsonb_build_object(
 'xp',played*5+wins*10+sweeps*15+least(best,10)*3+daily_done*10+weekly_done*25,
 'globalVersion',3720,
 'allPlayed',(select count(*) from base),
 'allWins',(select count(*) from base where won),
 'allAbandons',(select count(*) from base where not won and cause='abandon'),
 'rankAbandons',(select count(*) from base where mode='ranked' and not won and cause='abandon'),
 'allDays',coalesce((select jsonb_agg(day order by day) from (select distinct day from base) q),'[]'::jsonb),
 'recent',coalesce((select jsonb_agg(to_jsonb(h) order by finished_at,duel_id) from
 (select duel_id,finished_at,won,eligible,own,opp,cause,mode from base order by finished_at desc,duel_id desc limit 500) h),'[]'::jsonb),
 'factsMissing',(select count(*) from base where cause='normal' and facts='{}'::jsonb),
 'bluffBest',case when bluff then 5 else coalesce((select max(k) from generate_series(1,4) k where exists(select 1 from seq z where (select count(*) from seq y where y.seq between z.seq-k+1 and z.seq and y.good)=k and (select count(distinct opponent) from seq y where y.seq between z.seq-k+1 and z.seq and y.good)=k)),0) end,

 'daily',coalesce((select to_jsonb(d) from daytasks d,periods p where d.day=p.today),jsonb_build_object('day',(select today from periods),'n',0,'w',0,'c',0,'done',0)),
 'weekly',coalesce((select to_jsonb(w) from weektasks w,periods p where w.week=p.thisweek),jsonb_build_object('week',(select thisweek from periods),'n',0,'w',0,'s',0,'o',0,'d',0,'streak',0,'done',0)),
 'last',coalesce((select jsonb_build_object('id',duel_id,'eligible',eligible,'cause',cause,'won',won) from b order by seq desc limit 1),'null'::jsonb))
from m
$function$
;
CREATE OR REPLACE FUNCTION public.pd_mp_reward_state_v3412l(p_uid uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with m as (select public.pd_mp_reward_metrics_v3412l(p_uid) j),
c as (select c.*, (c.progress>=c.goal or u.reward_id is not null or ru.reward_id is not null) as unlocked,e.reward_id=c.id as equipped,u.source_duel
 from public.pd_mp_reward_catalog_v3412l(p_uid) c
 left join public.pd_mp_reward_unlocks_v3412l u on u.uid=p_uid and u.reward_id=c.id
 left join public.pd_rank_reward_unlocks_v3720 ru on ru.uid=p_uid and ru.reward_id=c.id
 left join public.pd_mp_reward_equipment_v3412l e on e.uid=p_uid and e.slot=c.slot)
select m.j || jsonb_build_object('level',floor((m.j->>'xp')::numeric/100)+1,
 'items',(select jsonb_agg(to_jsonb(c) order by id) from c),
 'equipped',coalesce((select jsonb_object_agg(slot,reward_id) from public.pd_mp_reward_equipment_v3412l where uid=p_uid),'{}'::jsonb))
from m
$function$
;
CREATE OR REPLACE FUNCTION public.pd_mp_equip_v3412l(p_uid uuid, p_id text, p_on boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_slot text; v_ok boolean;
begin
 perform pg_advisory_xact_lock(hashtextextended('pd-mp-reward:'||p_uid::text,0));
 select c.slot,(c.progress>=c.goal or u.reward_id is not null or ru.reward_id is not null) into v_slot,v_ok from public.pd_mp_reward_catalog_v3412l(p_uid) c left join public.pd_mp_reward_unlocks_v3412l u on u.uid=p_uid and u.reward_id=c.id left join public.pd_rank_reward_unlocks_v3720 ru on ru.uid=p_uid and ru.reward_id=c.id where c.id=p_id;
 if v_slot is null or not coalesce(v_ok,false) then raise exception 'REWARD_LOCKED';end if;
 if p_on then insert into public.pd_mp_reward_equipment_v3412l values(p_uid,v_slot,p_id) on conflict(uid,slot) do update set reward_id=excluded.reward_id;
 else delete from public.pd_mp_reward_equipment_v3412l where uid=p_uid and slot=v_slot and reward_id=p_id;end if;
 return public.pd_mp_reward_state_v3412l(p_uid);
end $function$
;
create function public.pd_rank_record_v3720(p_id text,p_0 uuid,p_1 uuid,p_winner smallint,p_cause text,p_c0 smallint,p_c1 smallint,p_finished timestamptz,p_facts jsonb)
returns boolean language plpgsql set search_path to '' as $$
declare person uuid; old_facts jsonb;
begin
 if p_facts is null or jsonb_typeof(p_facts)<>'object' then raise exception 'INVALID_FACTS'; end if;
 if not public.pd_rank_record_v3600(p_id,p_0,p_1,p_winner,p_cause,p_c0,p_c1,p_finished) then raise exception 'RANK_RESULT_NOT_CONFIRMED';end if;
 perform pg_advisory_xact_lock(hashtextextended('pd-mp-reward:'||least(p_0,p_1)::text,0));
 perform pg_advisory_xact_lock(hashtextextended('pd-mp-reward:'||greatest(p_0,p_1)::text,0));
 insert into public.pd_rank_reward_facts_v3720 values(p_id,p_facts) on conflict do nothing;
 select facts into old_facts from public.pd_rank_reward_facts_v3720 where duel_id=p_id;
 if old_facts is distinct from p_facts then raise exception 'RANK_FACTS_CONFLICT'; end if;
 foreach person in array array[p_0,p_1] loop
 insert into public.pd_rank_reward_unlocks_v3720(uid,reward_id,source_duel)
 select person,c.id,p_id from public.pd_mp_reward_catalog_v3412l(person) c where c.progress>=c.goal and c.id not in ('CLASSIC','surround-blue','surround-red') on conflict do nothing;
 end loop;
 return true;
end $$;
revoke all on function public.pd_rank_record_v3720(text,uuid,uuid,smallint,text,smallint,smallint,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.pd_rank_record_v3720(text,uuid,uuid,smallint,text,smallint,smallint,timestamptz,jsonb) to service_role;
-- Persist already verifiable ranked rewards without inventing facts or touching scores.
with participants as (select uid from public.pd_rank_profiles_v3600),
latest as (select p.uid,(select d.duel_id from public.pd_rank_duels_v3600 d where d.player0=p.uid or d.player1=p.uid order by d.finished_at desc,d.duel_id desc limit 1) duel_id from participants p)
insert into public.pd_rank_reward_unlocks_v3720(uid,reward_id,source_duel)
select l.uid,c.id,l.duel_id from latest l cross join lateral public.pd_mp_reward_catalog_v3412l(l.uid) c
where l.duel_id is not null and c.progress>=c.goal and c.id not in ('CLASSIC','surround-blue','surround-red') on conflict do nothing;
