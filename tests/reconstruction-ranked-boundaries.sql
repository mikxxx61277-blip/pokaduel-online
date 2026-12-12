-- Independent SQL boundary tests: synthetic UUIDs only, rollback all.
begin;
do $$
declare
 a uuid:='00000000-0000-4000-8000-000000000101';
 b uuid:='00000000-0000-4000-8000-000000000102';
 c uuid:='00000000-0000-4000-8000-000000000103';
 d uuid:='00000000-0000-4000-8000-000000000104';
 f jsonb:='{"p0":{"combos":3,"royals":0,"sfwin":0,"quadwin":0,"remontada":false,"comeback":false},"p1":{"combos":2,"royals":0,"sfwin":0,"quadwin":0,"remontada":false,"comeback":false},"rematch":false}';
 t timestamptz:=now(); id text; r jsonb; before_state jsonb; after_state jsonb;
begin
 -- Gate tests at 0, 5, 9 and 10; do not bypass matchmaking in the actual game test.
 -- Terminal record RPC is called directly here to seed synthetic history; not a gameplay test.
 for i in 1..10 loop
  if (public.pd_rank_pair_v3600(a,b)->>'pairAllowed')::boolean is distinct from true then raise exception 'Pair denied before ten: %',i;end if;
  id:=lpad(to_hex(i),32,'0');
  if not public.pd_rank_record_v3720(id,a,b,0::smallint,'normal',3::smallint,2::smallint,t,f) then raise exception 'Record failed';end if;
  if i=4 and exists(select 1 from jsonb_array_elements(public.pd_rank_board_v3600()) x where (x->>'played')::int=4) then raise exception 'Placement threshold';end if;
  if i=5 and (select count(*) from jsonb_array_elements(public.pd_rank_board_v3600()) x where (x->>'played')::int=5)<>2 then raise exception 'Board threshold 5';end if;
 end loop;
 if (public.pd_rank_pair_v3600(a,b)->>'pairAllowed')::boolean is distinct from false then raise exception 'Pair 11 not denied';end if;
 if (public.pd_rank_pair_v3600(b,a)->>'pairAllowed')::boolean is distinct from false then raise exception 'Reverse pair 11 not denied';end if;
 before_state:=public.pd_rank_state_v3600(a);
 if not public.pd_rank_record_v3720(id,a,b,0::smallint,'normal',3::smallint,2::smallint,t,f) then raise exception 'Exact retry failed';end if;
 after_state:=public.pd_rank_state_v3600(a);
 if before_state is distinct from after_state or (after_state->>'played')::int<>10 then raise exception 'Duplicate rank result';end if;
 raise notice 'RANK_BOARD_AFTER_FIVE_PAIR_LIMIT_TEN_RETRY_OK';
 -- Private cap baseline, independent pair; observe ranked cap without changing historical logic.
 for i in 1..6 loop
  if not public.pd_mp_record_v3412m(lpad(to_hex(100+i),32,'0'),c,d,0::smallint,'normal',3::smallint,2::smallint,t,f) then raise exception 'Private record failed';end if;
 end loop;
 r:=public.pd_mp_reward_metrics_v3412l(c);
 if (r->>'played')::int<>5 or (r->>'allPlayed')::int<>6 then raise exception 'Private reward cap mismatch';end if;
 raise notice 'PRIVATE_REWARD_CAP_FIVE_OK';
 r:=public.pd_mp_reward_metrics_v3412l(a);
 if (r->>'allPlayed')::int<>10 then raise exception 'Ranked career total mismatch';end if;
 raise notice 'RANKED_REWARD_CAP_OBSERVED_ELIGIBLE=% EXPECTED_IF_GLOBAL_CAP=5',r->>'played';
 -- Preserve the finding instead of silently redefining the user's rule.
 if (r->>'played')::int>5 then raise notice 'FINDING_RANKED_REWARD_CAP_EXCEEDED';end if;
end $$;
rollback;
