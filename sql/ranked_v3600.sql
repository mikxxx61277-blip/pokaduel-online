-- POKADUEL V36.00: ranked TEST, separate from private ledger; shared multiplayer wallet.
create table public.pd_rank_profiles_v3600 (
 uid uuid primary key,
 alias text not null unique default ('JOUEUR-'||upper(substr(gen_random_uuid()::text,1,8))),
 rating int not null default 1000 check(rating>=0),
 played int not null default 0 check(played>=0),
 wins int not null default 0 check(wins between 0 and played)
);
create table public.pd_rank_duels_v3600 (
 duel_id text primary key check(duel_id ~ '^[0-9a-f]{32}$'),
 player0 uuid not null references public.pd_rank_profiles_v3600(uid),
 player1 uuid not null references public.pd_rank_profiles_v3600(uid),
 winner smallint not null check(winner in (0,1)),
 cause text not null check(cause in ('normal','abandon','inaction','disconnect')),
 columns0 smallint not null check(columns0 between 0 and 5),
 columns1 smallint not null check(columns1 between 0 and 5),
 finished_at timestamptz not null,
 before0 int not null, before1 int not null, after0 int not null, after1 int not null,
 check(player0<>player1 and columns0+columns1<=5)
);
create index pd_rank_duels0_v3600 on public.pd_rank_duels_v3600(player0,finished_at desc);
create index pd_rank_duels1_v3600 on public.pd_rank_duels_v3600(player1,finished_at desc);
create index pd_rank_pair_v3600 on public.pd_rank_duels_v3600(least(player0,player1),greatest(player0,player1),finished_at desc);
alter table public.pd_rank_profiles_v3600 enable row level security;
alter table public.pd_rank_duels_v3600 enable row level security;
revoke all on public.pd_rank_profiles_v3600,public.pd_rank_duels_v3600 from public,anon,authenticated,service_role;
grant select,insert,update on public.pd_rank_profiles_v3600 to service_role;
grant select,insert on public.pd_rank_duels_v3600 to service_role;

create function public.pd_rank_state_v3600(p_uid uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
with p as (select coalesce(r.rating,1000) rating,coalesce(r.played,0) played,coalesce(r.wins,0) wins,r.alias from (select p_uid uid) u left join public.pd_rank_profiles_v3600 r using(uid)),
 h as (select d.duel_id,d.finished_at,d.cause,(d.winner=case when d.player0=p_uid then 0 else 1 end) won,
 case when d.player0=p_uid then d.before0 else d.before1 end rating_before,
 case when d.player0=p_uid then d.after0 else d.after1 end rating_after
 from public.pd_rank_duels_v3600 d where d.player0=p_uid or d.player1=p_uid order by d.finished_at desc,d.duel_id desc limit 30)
select to_jsonb(p)||jsonb_build_object('losses',p.played-p.wins,'placementRemaining',greatest(0,5-p.played),
 'history',coalesce((select jsonb_agg(to_jsonb(h) order by finished_at desc,duel_id desc) from h),'[]'::jsonb)) from p
$$;
create function public.pd_rank_board_v3600()
returns jsonb language sql stable security invoker set search_path='' as $$
select coalesce(jsonb_agg(to_jsonb(x) order by position),'[]'::jsonb) from (
 select row_number() over(order by rating desc,played desc,alias) position,alias,rating,played,wins
 from public.pd_rank_profiles_v3600 where played>=5 order by rating desc,played desc,alias limit 50
) x
$$;
create function public.pd_rank_pair_v3600(p_0 uuid,p_1 uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
select public.pd_mp_life_gate_v3412m(p_0,p_1)||jsonb_build_object('pairAllowed',p_0<>p_1 and (select count(*) from public.pd_rank_duels_v3600
 where least(player0,player1)=least(p_0,p_1) and greatest(player0,player1)=greatest(p_0,p_1) and (finished_at at time zone 'Europe/Paris')::date=(now() at time zone 'Europe/Paris')::date)<3)
$$;
create function public.pd_rank_record_v3600(p_id text,p_0 uuid,p_1 uuid,p_winner smallint,p_cause text,p_c0 smallint,p_c1 smallint,p_finished timestamptz)
returns boolean language plpgsql security invoker set search_path='' as $$
declare d public.pd_rank_duels_v3600%rowtype; a int;b int;delta int;na int;nb int;person uuid;s jsonb;l int;anchor_at timestamptz;
begin
 if p_0=p_1 or p_winner not in (0,1) then raise exception 'INVALID_RANK_DUEL';end if;
 -- Same wallet lock order as M.1: all ranked/private debit and ad rewards serialize.
 perform pg_advisory_xact_lock(hashtextextended('pd-mp-life:'||least(p_0,p_1)::text,0));
 perform pg_advisory_xact_lock(hashtextextended('pd-mp-life:'||greatest(p_0,p_1)::text,0));
 select * into d from public.pd_rank_duels_v3600 where duel_id=p_id;
 if found then
  if (d.player0,d.player1,d.winner,d.cause,d.columns0,d.columns1,d.finished_at) is distinct from (p_0,p_1,p_winner,p_cause,p_c0,p_c1,p_finished) then raise exception 'RANK_RESULT_CONFLICT';end if;
  return true;
 end if;
 insert into public.pd_rank_profiles_v3600(uid) values(p_0),(p_1) on conflict(uid) do nothing;
 select rating into a from public.pd_rank_profiles_v3600 where uid=p_0;
 select rating into b from public.pd_rank_profiles_v3600 where uid=p_1;
 delta:=round(32*((case when p_winner=0 then 1 else 0 end)-1/(1+power(10::numeric,(b-a)::numeric/400))))::int;
 na:=greatest(0,a+delta);nb:=greatest(0,b-delta);
 insert into public.pd_rank_duels_v3600 values(p_id,p_0,p_1,p_winner,p_cause,p_c0,p_c1,p_finished,a,b,na,nb);
 update public.pd_rank_profiles_v3600 set rating=na,played=played+1,wins=wins+(p_winner=0)::int where uid=p_0;
 update public.pd_rank_profiles_v3600 set rating=nb,played=played+1,wins=wins+(p_winner=1)::int where uid=p_1;
 foreach person in array array[p_0,p_1] loop
  s:=public.pd_mp_life_state_v3412m(person);
  l:=(s->>'lives')::int;anchor_at:=(s->>'anchor')::timestamptz;
  insert into public.pd_mp_lives_v3412m values(person,greatest(0,l-1),case when l=5 then now() else anchor_at end)
  on conflict(uid) do update set lives=excluded.lives,anchor=excluded.anchor;
 end loop;
 return true;
end $$;
revoke all on function public.pd_rank_state_v3600(uuid),public.pd_rank_board_v3600(),public.pd_rank_pair_v3600(uuid,uuid),public.pd_rank_record_v3600(text,uuid,uuid,smallint,text,smallint,smallint,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.pd_rank_state_v3600(uuid),public.pd_rank_board_v3600(),public.pd_rank_pair_v3600(uuid,uuid),public.pd_rank_record_v3600(text,uuid,uuid,smallint,text,smallint,smallint,timestamptz) to service_role;
