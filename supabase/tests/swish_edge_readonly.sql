-- Read-only SWISH Edge security, missing benchmark and activation checks.
select (select count(*) from public.swish_edge_fixtures where required)=16 as sixteen_required_faces;
select id,enabled,production_id,experimental_id,revision from public.swish_edge_control;
select c.relname,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname like 'swish_edge_%';
select p.proname,has_function_privilege('authenticated',p.oid,'execute') as subscriber_execute,has_function_privilege('anon',p.oid,'execute') as anonymous_execute,has_function_privilege('service_role',p.oid,'execute') as server_execute from pg_proc p join pg_namespace n on p.pronamespace=n.oid where n.nspname='public' and p.proname in ('swish_edge_reserve','swish_edge_claim','swish_edge_finish_job','swish_edge_set_control');
select id,public,file_size_limit from storage.buckets where id in ('swish-edge-originals','swish-edge-experiments');
select f.id,case when x.photo_id is null then 'MISSING ORIGINAL' else 'SUPPLIED; NOT TESTED' end as state from public.swish_edge_fixtures f left join lateral(select photo_id from public.swish_edge_fixture_images x where x.fixture_id=f.id order by created_at desc limit 1) x on true order by f.id;
