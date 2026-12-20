-- Read-only transaction/provenance assertions. Never creates jobs or changes a control pointer.
select case when count(*)=2 and bool_and(not has_function_privilege('anon',p.oid,'execute') and not has_function_privilege('authenticated',p.oid,'execute') and has_function_privilege('service_role',p.oid,'execute')) then 'pass' else 'fail' end as atomic_rpcs_server_only from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('swish_edge_start_batch','swish_edge_commit_job');
select case when count(*)=16 then 'pass' else 'fail' end as mandatory_faces from public.swish_edge_fixtures where required;
select case when not exists(select 1 from generate_series(1,8) n cross join (values('obverse'),('reverse')) f(face) where not exists(select 1 from public.swish_edge_fixtures s where s.id='coin-'||lpad(n::text,2,'0')||'-'||f.face and s.required)) then 'pass' else 'fail' end as exact_eight_coin_manifest;
select case when position('Persisted successful processing required' in pg_get_functiondef('public.swish_edge_finish_job(uuid,uuid,text,text)'::regprocedure))>0 then 'pass' else 'fail' end as no_unbacked_ready_jobs;
select enabled,production_id,experimental_id,revision from public.swish_edge_control where id;
select count(*) as actual_processing_runs from public.swish_edge_runs;
select policyname,roles,cmd,permissive from pg_policies where schemaname='storage' and policyname in ('anon_select_swish_edge_private','anon_insert_swish_edge_private','authenticated_insert_swish_edge_private','authenticated_select_swish_edge_private');
