revoke execute on function public.pd_v3407_enable_recovery(uuid,text),public.pd_v3407_get_recovery(uuid) from service_role;
create schema pd_account_private_test;
revoke all on schema pd_account_private_test from public,anon,authenticated;
grant usage on schema pd_account_private_test to authenticated;
create function pd_account_private_test.profile_preview() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce((
 select jsonb_build_object('state','found',
 'ai_played',coalesce(p.baseline_json->'ai'->'played','0'::jsonb),
 'ai_wins',coalesce(p.baseline_json->'ai'->'wins','0'::jsonb),
 'ai_losses',coalesce(p.baseline_json->'ai'->'losses','0'::jsonb),
 'local_played',coalesce(p.baseline_json->'local'->'played','0'::jsonb),
 'online_played',coalesce(p.baseline_json->'online'->'played','0'::jsonb),
 'xp',p.baseline_json->'playerState'->'progression'->'xp',
 'history_count',case when jsonb_typeof(p.baseline_json->'history')='array' then jsonb_array_length(p.baseline_json->'history') else 0 end,
 'updated_at',p.updated_at)
 from public.pd_account_profile_links l join public.player_stats_profiles p using(profile_hash)
 join auth.users u on u.id=l.user_id
 where l.user_id=auth.uid() and u.email_confirmed_at is not null
 and auth.jwt()->>'role'='authenticated'
 ),jsonb_build_object('state','not_linked'));
$$;
revoke all on function pd_account_private_test.profile_preview() from public,anon,authenticated,service_role;
grant execute on function pd_account_private_test.profile_preview() to authenticated;
create function public.pd_v3407_profile_preview() returns jsonb
language sql stable security invoker set search_path='' as $$
 select pd_account_private_test.profile_preview();
$$;
revoke all on function public.pd_v3407_profile_preview() from public,anon,authenticated,service_role;
grant execute on function public.pd_v3407_profile_preview() to authenticated;
notify pgrst,'reload schema';