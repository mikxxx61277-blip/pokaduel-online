create table public.player_stats_profiles(profile_hash text primary key,baseline_json jsonb not null default '{}'::jsonb,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create table public.player_stats_events(profile_hash text not null,event_id text not null,event_json jsonb not null,created_at timestamptz not null default now(),primary key(profile_hash,event_id));
alter table public.player_stats_profiles enable row level security;
alter table public.player_stats_events enable row level security;
revoke all on public.player_stats_profiles,public.player_stats_events from public,anon,authenticated;
grant select,insert,update,delete on public.player_stats_profiles,public.player_stats_events to service_role;
CREATE OR REPLACE FUNCTION public.pokaduel_consume_life_atomic(p_profile_hash text, p_kind text DEFAULT 'standard'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_base jsonb;
  v_ps jsonb;
  v_e jsonb;
  v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_day text := to_char(clock_timestamp() at time zone 'Europe/Paris','YYYY-MM-DD');
  v_lives integer;
  v_anchor bigint;
  v_add integer;
  v_daily boolean;
  v_cost integer := 1;
  v_result_kind text := 'standard';
begin
  select baseline_json into v_base from public.player_stats_profiles
  where profile_hash = p_profile_hash for update;
  if not found then raise exception 'STATS_PROFILE_NOT_FOUND'; end if;
  v_base := coalesce(v_base,'{}'::jsonb);
  v_ps := case when jsonb_typeof(v_base->'playerState')='object' then v_base->'playerState' else '{}'::jsonb end;
  v_e := case when jsonb_typeof(v_ps->'serverEconomy')='object' then v_ps->'serverEconomy' else jsonb_build_object('schema','POKADUEL_ECONOMY_V1','lives',5,'regenAnchor',v_now,'language','fr','dailyDate',v_day,'dailyFreeUsed',false,'recentRewardNonces','[]'::jsonb,'updatedAt',v_now) end;
  v_lives := greatest(0,least(5,coalesce(nullif(v_e->>'lives','')::numeric,0)::integer));
  v_anchor := coalesce(nullif(v_e->>'regenAnchor','')::numeric::bigint,v_now);
  if v_anchor=0 then v_anchor:=v_now; end if;
  if v_lives>=5 then v_lives:=5;v_anchor:=v_now;
  else
    v_add:=greatest(0,floor(greatest(0,v_now-v_anchor)::numeric/1800000)::integer);
    if v_add>0 then
      v_lives:=least(5,v_lives+v_add);
      v_anchor:=v_anchor+v_add*1800000::bigint;
      if v_lives>=5 then v_anchor:=v_now;end if;
    end if;
  end if;
  v_daily:=coalesce((v_e->>'dailyFreeUsed')::boolean,false);
  if v_e->>'dailyDate' is distinct from v_day then v_daily:=false; end if;
  if p_kind='daily' and not v_daily then
    v_daily:=true;v_cost:=0;v_result_kind:='daily-free';
  else
    if v_lives<=0 then raise exception 'NO_LIFE'; end if;
    if v_lives>=5 then v_anchor:=v_now; end if;
    v_lives:=v_lives-1;
    v_result_kind:=case when p_kind='daily' then 'daily' else 'standard' end;
  end if;
  v_e:=v_e || jsonb_build_object('schema','POKADUEL_ECONOMY_V1','lives',v_lives,'regenAnchor',v_anchor,'dailyDate',v_day,'dailyFreeUsed',v_daily,'updatedAt',v_now);
  v_base:=jsonb_set(v_base,'{playerState}',jsonb_set(v_ps,'{serverEconomy}',v_e,true),true);
  update public.player_stats_profiles set baseline_json=v_base,updated_at=clock_timestamp() where profile_hash=p_profile_hash;
  return jsonb_build_object('economy',v_e,'result',jsonb_build_object('allowed',true,'cost',v_cost,'kind',v_result_kind));
end $function$
;
revoke all on function public.pokaduel_consume_life_atomic(text,text) from public,anon,authenticated;
grant execute on function public.pokaduel_consume_life_atomic(text,text) to service_role;

create table if not exists public.pd_match_settlements (
 match_id uuid primary key,
 winner_hash text not null,
 loser_hash text not null,
 created_at timestamptz not null default now(),
 check(winner_hash <> loser_hash)
);
alter table public.pd_match_settlements enable row level security;
revoke all on public.pd_match_settlements from public, anon, authenticated;
grant select, insert on public.pd_match_settlements to service_role;
create or replace function public.pd_settle_match_v3365(
 p_match_id uuid, p_winner text, p_loser text, p_win_entry jsonb, p_lose_entry jsonb, p_forfeit boolean
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
 n integer;
 h text;
 b jsonb;
 o jsonb;
 hist jsonb;
 won boolean;
begin
 if p_match_id is null or p_winner is null or p_loser is null or p_winner=p_loser then raise exception 'BAD_MATCH'; end if;
 insert into public.pd_match_settlements(match_id,winner_hash,loser_hash)
 values(p_match_id,p_winner,p_loser) on conflict(match_id) do nothing;
 get diagnostics n = row_count;
 if n=0 then
  if not exists(select 1 from public.pd_match_settlements where match_id=p_match_id and winner_hash=p_winner and loser_hash=p_loser) then raise exception 'MATCH_ID_CONFLICT'; end if;
  return jsonb_build_object('ok',true,'duplicate',true);
 end if;
 for h,b in select profile_hash,baseline_json from public.player_stats_profiles where profile_hash in(p_winner,p_loser) order by profile_hash for update loop
  won := h=p_winner;
  o := coalesce(b->'online','{}'::jsonb);
  o := o || jsonb_build_object('played',coalesce((o->>'played')::bigint,0)+1,'wins',coalesce((o->>'wins')::bigint,0)+case when won then 1 else 0 end,'losses',coalesce((o->>'losses')::bigint,0)+case when won then 0 else 1 end,'forfeits',coalesce((o->>'forfeits')::bigint,0)+case when not won and p_forfeit then 1 else 0 end);
  select coalesce(jsonb_agg(v order by ord),'[]'::jsonb) into hist from (select v,ord from jsonb_array_elements(jsonb_build_array(case when won then p_win_entry else p_lose_entry end)||coalesce(b->'history','[]'::jsonb)) with ordinality as t(v,ord) order by ord limit 20) q;
  update public.player_stats_profiles set baseline_json=b||jsonb_build_object('online',o,'history',hist),updated_at=greatest(clock_timestamp(),updated_at+interval '1 microsecond') where profile_hash=h;
 end loop;
 select count(*) into n from public.player_stats_profiles where profile_hash in(p_winner,p_loser);
 if n<>2 then raise exception 'STATS_PROFILE_NOT_FOUND'; end if;
 return jsonb_build_object('ok',true,'duplicate',false);
end;
$$;
revoke all on function public.pd_settle_match_v3365(uuid,text,text,jsonb,jsonb,boolean) from public, anon, authenticated;
grant execute on function public.pd_settle_match_v3365(uuid,text,text,jsonb,jsonb,boolean) to service_role;
