-- Synthetic disposable database only. Never run on hosted POKADUEL.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
create table auth.users(id uuid primary key,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to authenticated;
create table public.player_stats_profiles(profile_hash text primary key, baseline_json jsonb not null, created_at timestamptz default now(),updated_at timestamptz default now());
create table public.pd_account_profile_links(user_id uuid primary key references auth.users(id),profile_hash text not null unique references public.player_stats_profiles(profile_hash),created_at timestamptz default now());
create table public.pd_rank_profiles_v3600(uid uuid primary key references auth.users(id),alias text,rating integer,played integer,wins integer);
