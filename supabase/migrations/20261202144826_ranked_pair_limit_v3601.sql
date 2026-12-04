-- V36.01: raise the per-pair daily limit to 10. No global daily duel cap.
create or replace function public.pd_rank_pair_v3600(p_0 uuid,p_1 uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
select public.pd_mp_life_gate_v3412m(p_0,p_1)||jsonb_build_object('pairAllowed',p_0<>p_1 and (select count(*) from public.pd_rank_duels_v3600
 where least(player0,player1)=least(p_0,p_1) and greatest(player0,player1)=greatest(p_0,p_1) and (finished_at at time zone 'Europe/Paris')::date=(now() at time zone 'Europe/Paris')::date)<10)
$$;
