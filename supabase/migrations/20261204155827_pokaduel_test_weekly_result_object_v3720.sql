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
 'weekly',coalesce((select to_jsonb(wkrow) from weektasks wkrow,periods p where wkrow.week=p.thisweek),jsonb_build_object('week',(select thisweek from periods),'n',0,'w',0,'s',0,'o',0,'d',0,'streak',0,'done',0)),
 'last',coalesce((select jsonb_build_object('id',duel_id,'eligible',eligible,'cause',cause,'won',won) from b order by seq desc limit 1),'null'::jsonb))
from m
$function$
;