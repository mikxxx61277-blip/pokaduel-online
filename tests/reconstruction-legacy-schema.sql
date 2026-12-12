-- Reconstruction supplement only, NOT an historical migration.
-- Schema metadata observed in TEST on 12 December 2026; no records or secrets.
-- Run only against the fresh disposable database after replaying all 24 originals.
begin;
do $$
begin
  if current_setting('pokaduel.reconstruction_disposable',true) is distinct from 'yes'
     or current_database() <> 'postgres' then
    raise exception 'Disposable reconstruction marker required';
  end if;
end $$;
create table pd_account_private_test.legacy_recovery_v370307 (
  source_fingerprint text not null,
  target_uid uuid not null,
  target_hash text not null,
  previous_profile jsonb not null,
  migrated_at timestamptz not null default now(),
  constraint legacy_recovery_v370307_pkey primary key (source_fingerprint),
  constraint legacy_recovery_v370307_target_uid_key unique (target_uid),
  constraint legacy_recovery_v370307_target_hash_key unique (target_hash)
);
alter table pd_account_private_test.legacy_recovery_v370307 owner to postgres;
alter table pd_account_private_test.legacy_recovery_v370307 enable row level security;
revoke all on table pd_account_private_test.legacy_recovery_v370307 from public, anon, authenticated, service_role;
do $$
declare t oid := 'pd_account_private_test.legacy_recovery_v370307'::regclass;
begin
  if exists (select 1 from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a where c.oid=t and a.grantee<>c.relowner)
    then raise exception 'Unexpected legacy recovery table grant'; end if;
  if exists (select 1 from pg_policy where polrelid=t) or exists(select 1 from pg_trigger where tgrelid=t and not tgisinternal)
    then raise exception 'Unexpected legacy recovery policy or trigger'; end if;
  if (select count(*) from pg_constraint where conrelid=t and contype in ('p','u'))<>3
    then raise exception 'Unexpected legacy recovery constraint count'; end if;
  if exists (select 1 from pd_account_private_test.legacy_recovery_v370307)
    then raise exception 'Expected empty legacy recovery table'; end if;
end $$;
commit;
select 'LEGACY_SCHEMA_SUPPLEMENT_OK' as result;
