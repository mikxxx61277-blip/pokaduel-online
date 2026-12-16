-- POKADUEL V37.04.07 TEST only. No INSERT, UPDATE, DELETE, grants on tables, or RLS changes.
-- Resolves public avatar names only for the already-recorded results of a given day.
begin;
create function public.pd_daily_avatar_names_v370407(p_day date)
returns table(player_id text, avatar_name text)
language sql stable security invoker set search_path = ''
as $$
  select d.player_id, a.avatar_name
  from public.daily_duel_results d
  join public.pd_account_profile_links l
    on d.player_id = 'ACCT-' || left(encode(extensions.digest('POKADUEL-DAILY-ACCOUNT-V1:' || l.profile_hash,'sha256'),'hex'),32)
  join public.player_stats_profiles s on s.profile_hash = l.profile_hash
  cross join lateral (select nullif(normalize(btrim(regexp_replace(s.baseline_json #>> '{playerState,rewardCollectionV3412G,avatarName}', '[[:space:]]+', ' ', 'g')), NFC),'') as avatar_name) a
  where d.duel_day = p_day and a.avatar_name is not null and char_length(a.avatar_name) <= 80;
$$;
revoke execute on function public.pd_daily_avatar_names_v370407(date) from public, anon, authenticated;
grant execute on function public.pd_daily_avatar_names_v370407(date) to service_role;
commit;
