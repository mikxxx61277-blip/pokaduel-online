create table public.pd_account_profile_links (
 user_id uuid primary key references auth.users(id) on delete restrict,
 profile_hash text not null unique references public.player_stats_profiles(profile_hash) on delete restrict,
 created_at timestamptz not null default now(),
 constraint pd_account_profile_hash_format check (profile_hash ~ '^[a-f0-9]{64}$')
);
alter table public.pd_account_profile_links enable row level security;
revoke all on public.pd_account_profile_links from public,anon,authenticated,service_role;
grant select,insert on public.pd_account_profile_links to service_role;
notify pgrst,'reload schema';