-- Synthetic local Supabase only; no real records or secrets.
begin;
do $$
declare n int; s text; probe uuid; payload text := 'synthetic-reconstruction-probe';
begin
 if current_setting('server_version_num')::int / 10000 <> 17 then raise exception 'Expected PostgreSQL major 17'; end if;
 if current_database() <> 'postgres' then raise exception 'Unexpected local database'; end if;
 raise notice 'POSTGRES_MAJOR_17_OK';
 select count(*) into n from pg_class c join pg_namespace ns on ns.oid=c.relnamespace
 where ns.nspname in ('public','pd_social_v370301','pd_account_private_test') and c.relkind in ('r','p');
 if n <> 24 then raise exception 'Expected 24 business tables, got %',n; end if;
 if exists(select 1 from pg_class c join pg_namespace ns on ns.oid=c.relnamespace
 where ns.nspname in ('public','pd_social_v370301','pd_account_private_test') and c.relkind in ('r','p') and not c.relrowsecurity) then raise exception 'Business table missing RLS'; end if;
 raise notice 'BUSINESS_TABLES_24_RLS_OK';
 if to_regclass('auth.users') is null or to_regclass('storage.objects') is null or to_regclass('vault.secrets') is null then raise exception 'Managed schemas missing'; end if;
 if not exists(select 1 from pg_publication where pubname='supabase_realtime') then raise exception 'Realtime publication missing'; end if;
 raise notice 'AUTH_STORAGE_REALTIME_CATALOG_OK';
 if has_table_privilege('anon','public.daily_duel_results','SELECT') or has_table_privilege('authenticated','public.daily_duel_results','SELECT') or not has_table_privilege('service_role','public.daily_duel_results','SELECT') then raise exception 'Daily duel ACL mismatch'; end if;
 if has_function_privilege('authenticated','public.pd_invite_room_v3703061(text,uuid,uuid,text,text)','EXECUTE') or has_function_privilege('anon','public.pd_create_solo_v3703061(uuid,text,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pd_create_solo_v3703061(uuid,text,jsonb)','EXECUTE') or not has_function_privilege('service_role','public.pd_create_solo_v3703061(uuid,text,jsonb)','EXECUTE') then raise exception 'Privileged RPC ACL mismatch'; end if;
 raise notice 'TARGETED_ACL_OK';
 select count(*) into n from vault.decrypted_secrets where name='pd_v3407_test_recovery_key' and length(decrypted_secret)=64;
 if n<>1 then raise exception 'Generated local Vault key missing'; end if;
 probe := vault.create_secret(payload,'ci_disposable_probe','synthetic');
 select decrypted_secret into strict s from vault.decrypted_secrets where id=probe;
 if s is distinct from payload then raise exception 'Vault roundtrip mismatch'; end if;
 raise notice 'SYNTHETIC_VAULT_ROUNDTRIP_OK';
end $$;
rollback;
select 'LOCAL_RECONSTRUCTION_STAGE_1_OK' as result;
