CREATE OR REPLACE FUNCTION public.pd_mp_reward_catalog_v3412l(p_uid uuid)
 RETURNS TABLE(id text, slot text, progress bigint, goal bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with m as (select public.pd_mp_reward_metrics_v3412l(p_uid) j)
select v.id,v.slot,v.progress,v.goal from m cross join lateral (values
 ('CLASSIC','mat',1::bigint,1::bigint),('surround-blue','surround',1,1),('surround-red','surround',1,1),
 ('badge-first','badge',(j->>'allWins')::bigint,1),('badge-sweep','badge',(j->>'sweeps')::bigint,1),
 ('badge-streak3','badge',(j->>'best')::bigint,3),('badge-streak5','badge',(j->>'best')::bigint,5),
 ('badge-streak10','badge',(j->>'best')::bigint,10),('badge-wins25','badge',(j->>'allWins')::bigint,25),
 ('badge-close32','badge',(j->>'close32')::bigint,1),('badge-sweep3','badge',(j->>'sweeps')::bigint,3),
 ('badge-sfwin','badge',(j->>'sfwin')::bigint,1),('badge-quadwin','badge',(j->>'quadwin')::bigint,1),('badge-remontada','badge',(j->>'remontadas')::bigint,1),
 ('legend','frame',(j->>'allWins')::bigint,1000),('monument','mat',(j->>'allPlayed')::bigint,2500),
 ('unstoppable','unstoppable',(j->>'best')::bigint,15),('domination','domination',(j->>'domination')::bigint,75),
 ('duelist','duelist',(j->>'opponents')::bigint,250),('multivet','multivet',(j->>'allWins')::bigint,500),
 ('precision','precision',(j->>'sweeps')::bigint,100),('faithful','avatar',jsonb_array_length(j->'allDays')::bigint,100),
 ('oneyear','frame',jsonb_array_length(j->'allDays')::bigint,365),('architect','architect',(j->>'combos')::bigint,1000),
 ('royal','royal',(j->>'royals')::bigint,25),('again','again',(j->>'rematches')::bigint,100),
 ('comeback','comeback',(j->>'comebacks')::bigint,1),('untouchable','untouchable',(j->>'best')::bigint,10),
 ('bluffmaster','frame',(j->>'bluffBest')::bigint,5),
 ('MAT_CHAMPION','mat',(j->>'sweeps')::bigint,5),('MAT_CARBONE','mat',(j->>'perfect')::bigint,1),
 ('MAT_NEON','mat',(j->>'perfect')::bigint,4),('MAT_COLLECTOR','mat',(j->>'perfect')::bigint,12),
 ('surround-gold','surround',(j->>'sweeps')::bigint,1)
 ) v(id,slot,progress,goal)
$function$
;