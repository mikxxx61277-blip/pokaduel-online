-- V34.12L: separate private multiplayer reward authority. Never writes solo profiles.
create table public.pd_mp_reward_events_v3412l (
 seq bigint generated always as identity unique,
 duel_id text primary key references public.pd_mp_duels_v3412k(duel_id),
 eligible boolean not null,
 facts jsonb not null check(jsonb_typeof(facts)='object')
);
create table public.pd_mp_reward_unlocks_v3412l (
 uid uuid not null, reward_id text not null, source_duel text not null references public.pd_mp_duels_v3412k(duel_id),
 primary key(uid,reward_id)
);
create table public.pd_mp_reward_equipment_v3412l (
 uid uuid not null, slot text not null, reward_id text not null, primary key(uid,slot)
);
alter table public.pd_mp_reward_events_v3412l enable row level security;
alter table public.pd_mp_reward_unlocks_v3412l enable row level security;
alter table public.pd_mp_reward_equipment_v3412l enable row level security;
revoke all on public.pd_mp_reward_events_v3412l,public.pd_mp_reward_unlocks_v3412l,public.pd_mp_reward_equipment_v3412l from public,anon,authenticated,service_role;
grant select,insert on public.pd_mp_reward_events_v3412l,public.pd_mp_reward_unlocks_v3412l to service_role;
grant select,insert,update,delete on public.pd_mp_reward_equipment_v3412l to service_role;
revoke all on sequence public.pd_mp_reward_events_v3412l_seq_seq from public,anon,authenticated;
grant usage,select on sequence public.pd_mp_reward_events_v3412l_seq_seq to service_role;

create function public.pd_mp_reward_metrics_v3412l(p_uid uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
with base as (
 select e.seq,d.duel_id,d.finished_at,d.cause,e.eligible,e.facts,
 (case when d.player0=p_uid then d.player1 else d.player0 end) as opponent,
 (case when d.player0=p_uid then d.winner=0 else d.winner=1 end) as won,
 (case when d.player0=p_uid then d.columns0 else d.columns1 end) as own,
 (case when d.player0=p_uid then d.columns1 else d.columns0 end) as opp,
 (case when d.player0=p_uid then e.facts->'p0' else e.facts->'p1' end) as f,
 (d.finished_at at time zone 'Europe/Paris')::date as day,
 date_trunc('week',d.finished_at at time zone 'Europe/Paris')::date as week
 from public.pd_mp_duels_v3412k d join public.pd_mp_reward_events_v3412l e using(duel_id)
 where d.player0=p_uid or d.player1=p_uid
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
 'daily',coalesce((select to_jsonb(d) from daytasks d,periods p where d.day=p.today),jsonb_build_object('day',(select today from periods),'n',0,'w',0,'c',0,'done',0)),
 'weekly',coalesce((select to_jsonb(w) from weektasks w,periods p where w.week=p.thisweek),jsonb_build_object('week',(select thisweek from periods),'n',0,'w',0,'s',0,'o',0,'d',0,'streak',0,'done',0)),
 'last',coalesce((select jsonb_build_object('id',duel_id,'eligible',eligible,'cause',cause,'won',won) from b order by seq desc limit 1),'null'::jsonb))
from m
$$;
create function public.pd_mp_reward_catalog_v3412l(p_uid uuid)
returns table(id text,slot text,progress bigint,goal bigint) language sql stable security invoker set search_path='' as $$
with m as (select public.pd_mp_reward_metrics_v3412l(p_uid) j)
select v.id,v.slot,v.progress,v.goal from m cross join lateral (values
 ('CLASSIC','mat',1::bigint,1::bigint),('surround-blue','surround',1,1),('surround-red','surround',1,1),
 ('badge-first','badge',(j->>'wins')::bigint,1),('badge-sweep','badge',(j->>'sweeps')::bigint,1),
 ('badge-streak3','badge',(j->>'best')::bigint,3),('badge-streak5','badge',(j->>'best')::bigint,5),
 ('badge-streak10','badge',(j->>'best')::bigint,10),('badge-wins25','badge',(j->>'wins')::bigint,25),
 ('badge-close32','badge',(j->>'close32')::bigint,1),('badge-sweep3','badge',(j->>'sweeps')::bigint,3),
 ('badge-sfwin','badge',(j->>'sfwin')::bigint,1),('badge-quadwin','badge',(j->>'quadwin')::bigint,1),('badge-remontada','badge',(j->>'remontadas')::bigint,1),
 ('legend','frame',(j->>'wins')::bigint,1000),('monument','mat',(j->>'played')::bigint,2500),
 ('unstoppable','unstoppable',(j->>'best')::bigint,15),('domination','domination',(j->>'domination')::bigint,75),
 ('duelist','duelist',(j->>'opponents')::bigint,250),('multivet','multivet',(j->>'wins')::bigint,500),
 ('precision','precision',(j->>'sweeps')::bigint,100),('faithful','avatar',(j->>'days')::bigint,100),
 ('oneyear','frame',(j->>'days')::bigint,365),('architect','architect',(j->>'combos')::bigint,1000),
 ('royal','royal',(j->>'royals')::bigint,25),('again','again',(j->>'rematches')::bigint,100),
 ('comeback','comeback',(j->>'comebacks')::bigint,1),('untouchable','untouchable',(j->>'best')::bigint,10),
 ('bluffmaster','frame',((j->>'bluff')::boolean)::int::bigint,1),
 ('MAT_CHAMPION','mat',(j->>'sweeps')::bigint,5),('MAT_CARBONE','mat',(j->>'perfect')::bigint,1),
 ('MAT_NEON','mat',(j->>'perfect')::bigint,4),('MAT_COLLECTOR','mat',(j->>'perfect')::bigint,12),
 ('surround-gold','surround',(j->>'sweeps')::bigint,1)
 ) v(id,slot,progress,goal)
$$;
create function public.pd_mp_reward_state_v3412l(p_uid uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
with m as (select public.pd_mp_reward_metrics_v3412l(p_uid) j),
c as (select c.*, (c.progress>=c.goal or u.reward_id is not null) as unlocked,e.reward_id=c.id as equipped,u.source_duel
 from public.pd_mp_reward_catalog_v3412l(p_uid) c
 left join public.pd_mp_reward_unlocks_v3412l u on u.uid=p_uid and u.reward_id=c.id
 left join public.pd_mp_reward_equipment_v3412l e on e.uid=p_uid and e.slot=c.slot)
select m.j || jsonb_build_object('level',floor((m.j->>'xp')::numeric/100)+1,
 'items',(select jsonb_agg(to_jsonb(c) order by id) from c),
 'equipped',coalesce((select jsonb_object_agg(slot,reward_id) from public.pd_mp_reward_equipment_v3412l where uid=p_uid),'{}'::jsonb))
from m
$$;
create function public.pd_mp_equip_v3412l(p_uid uuid,p_id text,p_on boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_slot text; v_ok boolean;
begin
 perform pg_advisory_xact_lock(hashtextextended('pd-mp-reward:'||p_uid::text,0));
 select c.slot,(c.progress>=c.goal or u.reward_id is not null) into v_slot,v_ok from public.pd_mp_reward_catalog_v3412l(p_uid) c left join public.pd_mp_reward_unlocks_v3412l u on u.uid=p_uid and u.reward_id=c.id where c.id=p_id;
 if v_slot is null or not coalesce(v_ok,false) then raise exception 'REWARD_LOCKED';end if;
 if p_on then insert into public.pd_mp_reward_equipment_v3412l values(p_uid,v_slot,p_id) on conflict(uid,slot) do update set reward_id=excluded.reward_id;
 else delete from public.pd_mp_reward_equipment_v3412l where uid=p_uid and slot=v_slot and reward_id=p_id;end if;
 return public.pd_mp_reward_state_v3412l(p_uid);
end $$;
create function public.pd_mp_record_v3412l(p_id text,p_0 uuid,p_1 uuid,p_winner smallint,p_cause text,p_c0 smallint,p_c1 smallint,p_finished timestamptz,p_facts jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare can_reward boolean; old_facts jsonb; person uuid;
begin
 -- Serialize all reward writes for both users in UUID order; no double grants even on retries.
 perform pg_advisory_xact_lock(hashtextextended('pd-mp-reward:'||least(p_0,p_1)::text,0));
 perform pg_advisory_xact_lock(hashtextextended('pd-mp-reward:'||greatest(p_0,p_1)::text,0));
 perform public.pd_mp_record_v3412k(p_id,p_0,p_1,p_winner,p_cause,p_c0,p_c1,p_finished);
 select facts into old_facts from public.pd_mp_reward_events_v3412l where duel_id=p_id;
 if found then
  if old_facts is distinct from p_facts then raise exception 'DUEL_REWARD_CONFLICT';end if;
  return true;
 end if;
 select p_cause='normal' and count(*)<5 into can_reward from public.pd_mp_reward_events_v3412l e join public.pd_mp_duels_v3412k d using(duel_id)
 where e.eligible and least(d.player0,d.player1)=least(p_0,p_1) and greatest(d.player0,d.player1)=greatest(p_0,p_1) and (d.finished_at at time zone 'Europe/Paris')::date=(p_finished at time zone 'Europe/Paris')::date;
 insert into public.pd_mp_reward_events_v3412l(duel_id,eligible,facts) values(p_id,can_reward,p_facts);
 foreach person in array array[p_0,p_1] loop
  insert into public.pd_mp_reward_unlocks_v3412l(uid,reward_id,source_duel)
  select person,c.id,p_id from public.pd_mp_reward_catalog_v3412l(person) c where c.progress>=c.goal and c.id not in ('CLASSIC','surround-blue','surround-red') on conflict do nothing;
 end loop;
 return true;
end $$;
revoke all on function public.pd_mp_reward_metrics_v3412l(uuid),public.pd_mp_reward_catalog_v3412l(uuid),public.pd_mp_reward_state_v3412l(uuid),public.pd_mp_equip_v3412l(uuid,text,boolean),public.pd_mp_record_v3412l(text,uuid,uuid,smallint,text,smallint,smallint,timestamptz,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.pd_mp_reward_metrics_v3412l(uuid),public.pd_mp_reward_catalog_v3412l(uuid),public.pd_mp_reward_state_v3412l(uuid),public.pd_mp_equip_v3412l(uuid,text,boolean),public.pd_mp_record_v3412l(text,uuid,uuid,smallint,text,smallint,smallint,timestamptz,jsonb) to service_role;
