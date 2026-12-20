-- SWISH Edge continuation: atomic benchmark creation/results and stricter promotion.
-- Only schema/functions/policies change; no existing photo, inventory or control records are modified.
begin;
create or replace function public.swish_edge_start_batch(p_actor_id uuid,p_version_id text,p_baseline_id text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare b public.swish_edge_batches; manifest jsonb; versions text[]; faces integer; total integer;
begin
 if public.swish_owner_for_user(p_actor_id) is distinct from true then raise exception 'Trusted platform owner required'; end if;
 if p_version_id is null or p_baseline_id is null or not exists(select 1 from public.swish_edge_versions where id=p_version_id) or not exists(select 1 from public.swish_edge_versions where id=p_baseline_id) then raise exception 'Registered compiled versions required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('swish-edge-batch:'||p_actor_id::text,0));
 if exists(select 1 from public.swish_edge_batches where user_id=p_actor_id and status in ('queued','running')) then raise exception 'Complete or cancel the existing batch first'; end if;
 lock table public.swish_edge_fixtures,public.swish_edge_fixture_images in share mode;
 select count(*) filter(where required),count(*) into faces,total from public.swish_edge_fixtures;
 if faces<>16 or total>36 or exists(select 1 from generate_series(1,8) n cross join (values('obverse'),('reverse')) f(face) where not exists(select 1 from public.swish_edge_fixtures where id='coin-'||lpad(n::text,2,'0')||'-'||f.face and required)) then raise exception 'Complete sixteen-face benchmark registry required'; end if;
 select jsonb_agg(jsonb_build_object('fixtureId',f.id,'required',f.required,'photoId',(select i.photo_id from public.swish_edge_fixture_images i where i.fixture_id=f.id order by i.created_at desc,i.id desc limit 1)) order by f.id) into manifest from public.swish_edge_fixtures f;
 versions:=case when p_version_id=p_baseline_id then array[p_version_id] else array[p_baseline_id,p_version_id] end;
 insert into public.swish_edge_batches(user_id,version_id,baseline_id,manifest,max_jobs) values(p_actor_id,p_version_id,p_baseline_id,manifest,total*cardinality(versions)) returning * into b;
 insert into public.swish_edge_jobs(batch_id,fixture_id,photo_id,version_id,status,error)
 select b.id,f->>'fixtureId',(f->>'photoId')::uuid,v,case when f->>'photoId' is null then 'missing' else 'queued' end,case when f->>'photoId' is null then 'Benchmark original not supplied' else null end from jsonb_array_elements(manifest) f cross join unnest(versions) v;
 insert into public.swish_edge_events(actor_id,action,after_state,reason) values(p_actor_id,'start',to_jsonb(b),'Explicit atomic full-benchmark execution');
 return to_jsonb(b);
end $$;

create or replace function public.swish_edge_commit_job(p_batch_id uuid,p_actor_id uuid,p_job_id uuid,p_claim_id uuid,p_run jsonb,p_error text default null) returns boolean
language plpgsql security definer set search_path=pg_catalog,public as $$
declare b public.swish_edge_batches; j public.swish_edge_jobs; photo public.swish_edge_photos; outcome text; root text; inserted uuid;
begin
 if public.swish_owner_for_user(p_actor_id) is distinct from true then raise exception 'Trusted platform owner required'; end if;
 select * into b from public.swish_edge_batches where id=p_batch_id and user_id=p_actor_id and status in ('queued','running') for update;
 if not found then return false; end if;
 select * into j from public.swish_edge_jobs where id=p_job_id and batch_id=b.id and status='running' and claim_id=p_claim_id and lease_until>clock_timestamp() for update;
 if not found then return false; end if;
 outcome:=case when p_run->>'outcome'='ready' then 'ready' when j.photo_id is null then 'missing' else 'failed' end;
 if p_run is not null then
  select * into photo from public.swish_edge_photos where id=j.photo_id;
  if not found or jsonb_typeof(p_run) is distinct from 'object' or (p_run->>'photo_id')::uuid is distinct from photo.id or (p_run->>'tenant_id')::uuid is distinct from photo.tenant_id or (p_run->>'user_id')::uuid is distinct from p_actor_id or p_run->>'version_id' is distinct from j.version_id or p_run->>'original_sha256' is distinct from photo.source_sha256 then raise exception 'Outcome source or scope differs from leased job'; end if;
  if p_run->>'outcome' not in ('ready','failed') or p_run->>'outcome' is null then raise exception 'Invalid recorded outcome'; end if;
  root:=p_actor_id::text||'/'||b.id::text||'/'||j.fixture_id||'/'||j.version_id||'/'||p_claim_id::text||'/';
  if outcome='ready' and (p_run->>'cutout_path' is distinct from root||'transparent.png' or p_run->>'white_path' is distinct from root||'white.png' or p_run->>'mask_path' is distinct from root||'mask.png' or coalesce(p_run->>'output_sha256','')!~'^[a-f0-9]{64}$' or coalesce(p_run#>>'{metrics,engineBuildHash}','')!~'^[a-f0-9]{64}$' or p_run#>>'{metrics,sourceRevision}' is distinct from (select source_revision from public.swish_edge_versions where id=j.version_id) or exists(select 1 from unnest(array['sourceUnchanged','foregroundPresent','transparencyPresent','closeCrop']) k where p_run#>>array['metrics','checks',k] is distinct from 'true')) then raise exception 'Verified compiled output and artifact provenance required'; end if;
  insert into public.swish_edge_runs(user_id,tenant_id,photo_id,job_id,version_id,outcome,original_sha256,cutout_path,white_path,mask_path,output_sha256,metrics,defects,error,duration_ms,storage_bytes)
  values(p_actor_id,photo.tenant_id,photo.id,j.id,j.version_id,p_run->>'outcome',photo.source_sha256,p_run->>'cutout_path',p_run->>'white_path',p_run->>'mask_path',p_run->>'output_sha256',coalesce(p_run->'metrics','{}'::jsonb)||jsonb_build_object('claimId',p_claim_id),array(select jsonb_array_elements_text(coalesce(p_run->'defects','[]'::jsonb))),left(p_run->>'error',2000),greatest(0,coalesce((p_run->>'duration_ms')::integer,0)),greatest(0,coalesce((p_run->>'storage_bytes')::integer,0))) on conflict(job_id) do nothing returning id into inserted;
  if inserted is null then raise exception 'An outcome already exists; do not overwrite accepted evidence'; end if;
 end if;
 update public.swish_edge_jobs set status=outcome,error=case when outcome='ready' then null else left(coalesce(p_error,p_run->>'error','Processing failed before source metadata was available'),2000) end,lease_until=null where id=j.id;
 if not exists(select 1 from public.swish_edge_jobs where batch_id=b.id and status in ('queued','running')) then update public.swish_edge_batches set status='complete' where id=b.id; end if;
 return true;
end $$;

create or replace function public.swish_edge_finish_job(p_job_id uuid,p_claim_id uuid,p_status text,p_error text default null) returns boolean
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if p_status is null or p_status not in ('ready','failed','missing') then raise exception 'Invalid job outcome'; end if;
 if p_status='ready' and not exists(select 1 from public.swish_edge_runs r join public.swish_edge_jobs j on j.id=r.job_id where j.id=p_job_id and r.outcome='ready' and r.version_id=j.version_id and r.photo_id=j.photo_id) then raise exception 'Persisted successful processing required'; end if;
 update public.swish_edge_jobs j set status=p_status,error=p_error,lease_until=null where j.id=p_job_id and j.status='running' and j.claim_id=p_claim_id and j.lease_until>clock_timestamp() and exists(select 1 from public.swish_edge_batches b where b.id=j.batch_id and b.status in ('queued','running'));
 return found;
end $$;

create or replace function public.swish_edge_set_control(p_actor_id uuid,p_action text,p_version_id text,p_batch_id uuid,p_reason text,p_revision integer) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare old public.swish_edge_control; fresh public.swish_edge_control; b public.swish_edge_batches; versions text[];
begin
 if public.swish_owner_for_user(p_actor_id) is distinct from true then raise exception 'Trusted platform owner required'; end if;
 if p_reason is null or length(trim(p_reason))<5 then raise exception 'Audit reason required'; end if;
 select * into old from public.swish_edge_control where id for update;
 if not found or p_revision is null or old.revision is distinct from p_revision then raise exception 'Control changed; refresh before retry'; end if;
 if p_action='disable' then update public.swish_edge_control set enabled=false,revision=revision+1 where id;
 elsif p_action='experimental' then
  if p_version_id is null or not exists(select 1 from public.swish_edge_versions where id=p_version_id) then raise exception 'Unknown compiled version'; end if;
  update public.swish_edge_control set experimental_id=p_version_id,revision=revision+1 where id;
 elsif p_action in ('promote','rollback') then
  select * into b from public.swish_edge_batches where id=p_batch_id and user_id=p_actor_id and version_id=p_version_id and status='complete' for update;
  if not found then raise exception 'Complete benchmark required'; end if;
  lock table public.swish_edge_fixtures,public.swish_edge_fixture_images,public.swish_edge_reviews in share mode;
  if (select count(*) from public.swish_edge_fixtures where required)<>16 or exists(select 1 from generate_series(1,8) n cross join (values('obverse'),('reverse')) f(face) where not exists(select 1 from public.swish_edge_fixtures where id='coin-'||lpad(n::text,2,'0')||'-'||f.face and required)) then raise exception 'Complete sixteen-face benchmark registry required'; end if;
  versions:=case when b.version_id=b.baseline_id then array[b.version_id] else array[b.baseline_id,b.version_id] end;
  if b.max_jobs<>(select count(*) from public.swish_edge_fixtures)*cardinality(versions) or b.max_jobs<>(select count(*) from public.swish_edge_jobs where batch_id=b.id) or exists(select 1 from public.swish_edge_fixtures f cross join unnest(versions) v where not exists(select 1 from public.swish_edge_jobs j where j.batch_id=b.id and j.fixture_id=f.id and j.version_id=v and j.status='ready')) then raise exception 'Every benchmark and supplemental photograph must pass'; end if;
  if exists(select 1 from public.swish_edge_jobs j left join public.swish_edge_runs r on r.job_id=j.id left join public.swish_edge_photos p on p.id=j.photo_id where j.batch_id=b.id and (j.status is distinct from 'ready' or r.outcome is distinct from 'ready' or r.version_id is distinct from j.version_id or r.photo_id is distinct from j.photo_id or r.original_sha256 is distinct from p.source_sha256 or coalesce(r.output_sha256,'')!~'^[a-f0-9]{64}$' or coalesce(r.metrics->>'engineBuildHash','')!~'^[a-f0-9]{64}$' or r.metrics->>'sourceRevision' is distinct from (select source_revision from public.swish_edge_versions where id=j.version_id) or exists(select 1 from unnest(array['sourceUnchanged','foregroundPresent','transparencyPresent','closeCrop']) k where r.metrics#>>array['checks',k] is distinct from 'true'))) then raise exception 'Actual verified processing for both engines required'; end if;
  if exists(select 1 from public.swish_edge_jobs j where j.batch_id=b.id and (j.photo_id is distinct from (select fi.photo_id from public.swish_edge_fixture_images fi where fi.fixture_id=j.fixture_id order by fi.created_at desc,fi.id desc limit 1) or coalesce((select verdict from public.swish_edge_reviews r where r.batch_id=b.id and r.fixture_id=j.fixture_id order by r.created_at desc,r.id desc limit 1),'missing')<>'approve')) then raise exception 'Current source and explicit per-face approvals required'; end if;
  if exists(select j.version_id from public.swish_edge_jobs j join public.swish_edge_runs r on r.job_id=j.id where j.batch_id=b.id group by j.version_id having count(distinct r.metrics->>'engineBuildHash')<>1) then raise exception 'Mixed compiled builds cannot be promoted'; end if;
  update public.swish_edge_control set production_id=p_version_id,enabled=true,revision=revision+1 where id;
 else raise exception 'Unsupported control action'; end if;
 select * into fresh from public.swish_edge_control where id;
 insert into public.swish_edge_events(actor_id,action,before_state,after_state,reason) values(p_actor_id,p_action,to_jsonb(old),to_jsonb(fresh),left(p_reason,2000));
 return to_jsonb(fresh);
end $$;
revoke all on function public.swish_edge_start_batch(uuid,text,text),public.swish_edge_commit_job(uuid,uuid,uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.swish_edge_start_batch(uuid,text,text),public.swish_edge_commit_job(uuid,uuid,uuid,uuid,jsonb,text) to service_role;
-- Restrictive boundaries cannot be bypassed by unrelated broad storage policies.
do $$ begin
 if not exists(select 1 from pg_policies where schemaname='storage' and policyname='anon_select_swish_edge_private') then create policy anon_select_swish_edge_private on storage.objects as restrictive for select to anon using(bucket_id not in ('swish-edge-originals','swish-edge-experiments')); end if;
 if not exists(select 1 from pg_policies where schemaname='storage' and policyname='anon_insert_swish_edge_private') then create policy anon_insert_swish_edge_private on storage.objects as restrictive for insert to anon with check(bucket_id not in ('swish-edge-originals','swish-edge-experiments')); end if;
 if not exists(select 1 from pg_policies where schemaname='storage' and policyname='authenticated_insert_swish_edge_private') then create policy authenticated_insert_swish_edge_private on storage.objects as restrictive for insert to authenticated with check(bucket_id<>'swish-edge-experiments' and (bucket_id<>'swish-edge-originals' or public.swish_edge_original_path_allowed(name))); end if;
 if not exists(select 1 from pg_policies where schemaname='storage' and policyname='authenticated_select_swish_edge_private') then create policy authenticated_select_swish_edge_private on storage.objects as restrictive for select to authenticated using((bucket_id<>'swish-edge-experiments' or public.swish_is_platform_owner()) and (bucket_id<>'swish-edge-originals' or split_part(name,'/',1)=auth.uid()::text or public.swish_is_platform_owner())); end if;
end $$;
notify pgrst,'reload schema';
commit;
