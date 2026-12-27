-- Run only through a verified connection to the existing SWISH OnSpace Cloud.
-- Read-only: no schema/data modifications, secrets or individual stock codes output.
begin read only;
set local statement_timeout = '30s';
set local lock_timeout = '3s';
select
 to_regclass('public.items') is not null
 and to_regclass('public.tenants') is not null
 and to_regclass('storage.objects') is not null
 and to_regclass('storage.buckets') is not null
 and to_regprocedure('public.swish_can_access_niche(uuid,text)') is not null
 and to_regprocedure('auth.uid()') is not null
 and (select count(*)=5 from information_schema.columns where table_schema='public' and table_name='items' and column_name in ('id','tenant_id','sku','specialist_id','attributes'))
 as required_schema_present;
select to_regclass('public.swish_coin_stock_refs') is not null as reservation_table_exists,
 to_regprocedure('public.swish_reserve_coin_stock_ref(uuid,uuid,text,boolean)') is not null as reserve_rpc_exists,
 exists(select 1 from pg_trigger where tgrelid=to_regclass('public.items') and tgname='zz_coin_stock_ref' and not tgisinternal) as guard_exists,
 exists(select 1 from storage.buckets where id='swish-coin-private-evidence') as evidence_bucket_exists,
 exists(select 1 from storage.buckets where id='swish-coin-private-evidence' and not public) as evidence_bucket_private;
-- Count unique occupied codes and legacy duplicate assignments without exposing
-- tenant identifiers, item identities, stock references, or inventory details.
with legacy as (
 select distinct tenant_id,id,code from public.items
 cross join lateral unnest(array[sku,attributes->>'pack_code']) as code
 where code ~ '^[0-9]{4}$'
), grouped as (
 select tenant_id,code,count(*) as item_count from legacy group by tenant_id,code
), capacity as (
 select tenant_id,count(*) as occupied from grouped group by tenant_id
)
select (select count(*) from grouped where item_count>1) as legacy_duplicate_groups,
 coalesce((select max(occupied) from capacity),0) as max_occupied_codes_in_any_tenant,
 10000-coalesce((select max(occupied) from capacity),0) as minimum_remaining_before_reservations;
rollback;
