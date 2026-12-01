-- V34.12M: independent multiplayer wallet, debit atomic with terminal result.
create table public.pd_mp_lives_v3412m (
 uid uuid primary key,
 lives smallint not null default 5 check(lives between 0 and 5),
 anchor timestamptz not null default now()
);
create table public.pd_mp_life_debits_v3412m (
 duel_id text primary key references public.pd_mp_duels_v3412k(duel_id),
 debited_at timestamptz not null default now()
);
create table public.pd_mp_life_test_ads_v3412m (
 nonce text primary key check(nonce ~ '^[0-9a-f]{32}$'),
 uid uuid not null,
 redeemed_at timestamptz not null default now()
);
create index pd_mp_m_ads_uid on public.pd_mp_life_test_ads_v3412m(uid,redeemed_at);
alter table public.pd_mp_lives_v3412m enable row level security;
alter table public.pd_mp_life_debits_v3412m enable row level security;
alter table public.pd_mp_life_test_ads_v3412m enable row level security;
revoke all on public.pd_mp_lives_v3412m,public.pd_mp_life_debits_v3412m,public.pd_mp_life_test_ads_v3412m from public,anon,authenticated,service_role;
grant select,insert,update on public.pd_mp_lives_v3412m to service_role;
grant select,insert on public.pd_mp_life_debits_v3412m,public.pd_mp_life_test_ads_v3412m to service_role;
-- Read-time normalization uses the database clock; no write on a status request.
create function public.pd_mp_life_normalize_v3412m(p_lives int,p_anchor timestamptz,p_now timestamptz)
returns jsonb language sql immutable security invoker set search_path='' as $$
with a as (select greatest(0,floor(extract(epoch from (p_now-p_anchor))/1800))::int n),
 b as (select least(5,p_lives+n) l, case when p_lives+n>=5 then p_now else p_anchor+n*interval '30 minutes' end a from a)
select jsonb_build_object('lives',l,'anchor',a,'maxLives',5,'regenMinutes',30,'serverNow',p_now,
 'nextLifeSeconds',case when l=5 then 0 else greatest(0,ceil(extract(epoch from(a+interval '30 minutes'-p_now))))::int end) from b
$$;
create function public.pd_mp_life_state_v3412m(p_uid uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
select public.pd_mp_life_normalize_v3412m(coalesce((select lives from public.pd_mp_lives_v3412m where uid=p_uid),5),coalesce((select anchor from public.pd_mp_lives_v3412m where uid=p_uid),now()),now())
 || jsonb_build_object('testAdRemaining',greatest(0,3-(select count(*) from public.pd_mp_life_test_ads_v3412m where uid=p_uid and (redeemed_at at time zone 'Europe/Paris')::date=(now() at time zone 'Europe/Paris')::date)))
$$;
create function public.pd_mp_life_gate_v3412m(p_0 uuid,p_1 uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
select jsonb_build_object('allowed0',(public.pd_mp_life_state_v3412m(p_0)->>'lives')::int>0,'allowed1',(public.pd_mp_life_state_v3412m(p_1)->>'lives')::int>0)
$$;
create function public.pd_mp_record_v3412m(p_id text,p_0 uuid,p_1 uuid,p_winner smallint,p_cause text,p_c0 smallint,p_c1 smallint,p_finished timestamptz,p_facts jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare person uuid; s jsonb; l int; a timestamptz; t timestamptz:=now();
begin
 perform pg_advisory_xact_lock(hashtextextended('pd-mp-life:'||least(p_0,p_1)::text,0));
 perform pg_advisory_xact_lock(hashtextextended('pd-mp-life:'||greatest(p_0,p_1)::text,0));
 -- Existing L results (including retries) remain immutable.
 perform public.pd_mp_record_v3412l(p_id,p_0,p_1,p_winner,p_cause,p_c0,p_c1,p_finished,p_facts);
 if exists(select 1 from public.pd_mp_life_debits_v3412m where duel_id=p_id) then return true;end if;
 foreach person in array array[p_0,p_1] loop
  s:=public.pd_mp_life_state_v3412m(person);
  l:=(s->>'lives')::int;
  a:=(s->>'anchor')::timestamptz;
  -- The gate prevents zero at launch. Never invalidate a terminal result if the wallet is already empty.
  insert into public.pd_mp_lives_v3412m values(person,greatest(0,l-1),case when l=5 then t else a end)
  on conflict(uid) do update set lives=excluded.lives,anchor=excluded.anchor;
 end loop;
 insert into public.pd_mp_life_debits_v3412m(duel_id) values(p_id);
 return true;
end $$;
-- Simulated ad, explicitly TEST only. Provider verification must replace this before production.
create function public.pd_mp_life_test_reward_v3412m(p_uid uuid,p_nonce text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare s jsonb;l int;a timestamptz;
begin
 perform pg_advisory_xact_lock(hashtextextended('pd-mp-life:'||p_uid::text,0));
 if exists(select 1 from public.pd_mp_life_test_ads_v3412m where nonce=p_nonce) then raise exception 'AD_RECEIPT_REPLAY';end if;
 s:=public.pd_mp_life_state_v3412m(p_uid);
 l:=(s->>'lives')::int;a:=(s->>'anchor')::timestamptz;
 if l>=5 then raise exception 'LIVES_FULL';end if;
 if (s->>'testAdRemaining')::int<=0 then raise exception 'AD_LIMIT';end if;
 insert into public.pd_mp_life_test_ads_v3412m(nonce,uid) values(p_nonce,p_uid);
 insert into public.pd_mp_lives_v3412m values(p_uid,l+1,case when l+1=5 then now() else a end)
 on conflict(uid) do update set lives=excluded.lives,anchor=excluded.anchor;
 return public.pd_mp_life_state_v3412m(p_uid);
end $$;
revoke all on function public.pd_mp_life_normalize_v3412m(int,timestamptz,timestamptz),public.pd_mp_life_state_v3412m(uuid),public.pd_mp_life_gate_v3412m(uuid,uuid),public.pd_mp_record_v3412m(text,uuid,uuid,smallint,text,smallint,smallint,timestamptz,jsonb),public.pd_mp_life_test_reward_v3412m(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.pd_mp_life_normalize_v3412m(int,timestamptz,timestamptz),public.pd_mp_life_state_v3412m(uuid),public.pd_mp_life_gate_v3412m(uuid,uuid),public.pd_mp_record_v3412m(text,uuid,uuid,smallint,text,smallint,smallint,timestamptz,jsonb),public.pd_mp_life_test_reward_v3412m(uuid,text) to service_role;
