-- TEST ONLY: separate advertising counters; no changes to game/profile/economy tables.
begin;
create table if not exists public.pd_ad_interstitial_v370502 (
 uid uuid primary key references auth.users(id) on delete cascade,
 state jsonb not null check (jsonb_typeof(state)='object' and octet_length(state::text)<=262144)
);
alter table public.pd_ad_interstitial_v370502 enable row level security;
revoke all on table public.pd_ad_interstitial_v370502 from public, anon, authenticated;
grant select,insert,update on table public.pd_ad_interstitial_v370502 to service_role;
commit;
