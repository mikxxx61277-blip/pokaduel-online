create table public.pd_account_recovery_test (
 user_id uuid primary key references public.pd_account_profile_links(user_id) on delete restrict,
 ciphertext bytea not null,
 created_at timestamptz not null default now()
);
alter table public.pd_account_recovery_test enable row level security;
revoke all on public.pd_account_recovery_test from public,anon,authenticated,service_role;
grant select,insert on public.pd_account_recovery_test to service_role;
do $$ begin
 if exists(select 1 from vault.secrets where name='pd_v3407_test_recovery_key') then raise exception 'Recovery key already exists'; end if;
 perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'pd_v3407_test_recovery_key','POKADUEL TEST V34.07 recovery encryption');
end $$;
create function public.pd_v3407_enable_recovery(p_user uuid,p_code text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare v_key text; v_hash text;
begin
 if p_code is null or p_code !~ '^TEST-5G-[A-F0-9]{48}$' then return false; end if;
 select profile_hash into v_hash from public.pd_account_profile_links where user_id=p_user;
 if v_hash is null or v_hash<>encode(extensions.digest(p_code,'sha256'),'hex') then return false; end if;
 select decrypted_secret into strict v_key from vault.decrypted_secrets where name='pd_v3407_test_recovery_key';
 insert into public.pd_account_recovery_test(user_id,ciphertext) values(p_user,extensions.pgp_sym_encrypt(p_code,v_key,'cipher-algo=aes256, compress-algo=0')) on conflict(user_id) do nothing;
 return true;
end $$;
create function public.pd_v3407_get_recovery(p_user uuid) returns text
language plpgsql security invoker set search_path='' as $$
declare v_key text; v_enc bytea; v_hash text; v_code text;
begin
 select r.ciphertext,l.profile_hash into v_enc,v_hash from public.pd_account_recovery_test r join public.pd_account_profile_links l using(user_id) where r.user_id=p_user;
 if v_enc is null then return null; end if;
 select decrypted_secret into strict v_key from vault.decrypted_secrets where name='pd_v3407_test_recovery_key';
 v_code:=extensions.pgp_sym_decrypt(v_enc,v_key);
 if v_code !~ '^TEST-5G-[A-F0-9]{48}$' or encode(extensions.digest(v_code,'sha256'),'hex')<>v_hash then raise exception 'Recovery integrity failed'; end if;
 return v_code;
end $$;
revoke all on function public.pd_v3407_enable_recovery(uuid,text),public.pd_v3407_get_recovery(uuid) from public,anon,authenticated,service_role;
grant execute on function public.pd_v3407_enable_recovery(uuid,text),public.pd_v3407_get_recovery(uuid) to service_role;
notify pgrst,'reload schema';