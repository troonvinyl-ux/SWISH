-- Run on the same SWISH database after installing the migration, before enabling the lab.
-- This catalog test does not create data, invoke privileged writes, or change policies.
begin transaction read only;
do $$
declare n int;
begin
 if not exists(select 1 from storage.buckets where id='item-originals' and public=false) then raise exception 'Private bucket missing'; end if;
 if not exists(select 1 from pg_class c join pg_namespace ns on ns.oid=c.relnamespace where ns.nspname='public' and c.relname='swish_numisedge_samples' and c.relrowsecurity) then raise exception 'Dataset registry RLS missing'; end if;
 if has_table_privilege('anon','public.swish_numisedge_samples','SELECT') or has_table_privilege('authenticated','public.swish_numisedge_samples','INSERT') or has_table_privilege('authenticated','public.swish_numisedge_samples','UPDATE') or has_table_privilege('authenticated','public.swish_numisedge_samples','DELETE') then raise exception 'Unapproved registry grant'; end if;
 select count(*) into n from pg_policies where schemaname='storage' and tablename='objects' and permissive='RESTRICTIVE' and policyname in ('numisedge_read_guard','numisedge_insert_guard','numisedge_no_update','numisedge_no_delete');
 if n<>4 then raise exception 'Restrictive namespace guards missing'; end if;
 select count(*) into n from public.swish_numisedge_verified_training_set t join public.swish_numisedge_golden_holdout_set g using(source_sha256);
 if n<>0 then raise exception 'Holdout overlap'; end if;
 if exists(select 1 from public.swish_numisedge_verified_training_set where verified_at is null or is_benchmark_holdout) then raise exception 'Unverified or holdout sample in training'; end if;
 if exists(select 1 from public.swish_numisedge_golden_holdout_set where verified_at is null or not is_benchmark_holdout) then raise exception 'Invalid holdout row'; end if;
end $$;
rollback;
