-- Remove the daily cap on voluntary TEST life recovery; keep wallet cap and unique receipt.
create or replace function public.pd_mp_life_state_v3412m(p_uid uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
select public.pd_mp_life_normalize_v3412m(coalesce((select lives from public.pd_mp_lives_v3412m where uid=p_uid),5),coalesce((select anchor from public.pd_mp_lives_v3412m where uid=p_uid),now()),now())
 || jsonb_build_object('testAdUnlimited',true)
$$;
create or replace function public.pd_mp_life_test_reward_v3412m(p_uid uuid,p_nonce text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare s jsonb;l int;a timestamptz;
begin
 perform pg_advisory_xact_lock(hashtextextended('pd-mp-life:'||p_uid::text,0));
 if exists(select 1 from public.pd_mp_life_test_ads_v3412m where nonce=p_nonce) then raise exception 'AD_RECEIPT_REPLAY';end if;
 s:=public.pd_mp_life_state_v3412m(p_uid);
 l:=(s->>'lives')::int;a:=(s->>'anchor')::timestamptz;
 if l>=5 then raise exception 'LIVES_FULL';end if;
 insert into public.pd_mp_life_test_ads_v3412m(nonce,uid) values(p_nonce,p_uid);
 insert into public.pd_mp_lives_v3412m values(p_uid,l+1,case when l+1=5 then now() else a end)
 on conflict(uid) do update set lives=excluded.lives,anchor=excluded.anchor;
 return public.pd_mp_life_state_v3412m(p_uid);
end $$;
