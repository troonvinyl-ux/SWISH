-- Parameter-v2 delivery guards. Profiles/jobs and RPC definitions only.
-- Production control, inventory and archived original records are not modified.
begin;
insert into public.swish_edge_parameter_profiles(id,name,parameters,engine_revision)
select '00000000-0000-0000-0000-000000000203','Immutable Quad 2.0.2 baseline (parameter v2)',jsonb_object_agg(key,baseline),'quad-2.0.2-parameters-v2' from public.swish_edge_parameter_registry on conflict do nothing;
create or replace function public.swish_edge_validate_learning_job() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare p public.swish_edge_parameter_profiles;c jsonb;f jsonb;begin
if public.swish_owner_for_user(new.actor_id) is distinct from true then raise exception 'Trusted owner required';end if;
select * into p from public.swish_edge_parameter_profiles where id=new.profile_id;
if not found or p.engine_revision is distinct from 'quad-2.0.2-parameters-v2' or new.engine_revision is distinct from p.engine_revision then raise exception 'Current immutable parameter profile required';end if;
if jsonb_typeof(new.manifest) is distinct from 'array' or jsonb_typeof(new.candidates) is distinct from 'array' then raise exception 'Bounded manifest and candidates required';end if;
if jsonb_array_length(new.manifest) not between 1 and 36 or jsonb_array_length(new.candidates) not between 1 and 7 or jsonb_array_length(new.manifest)*jsonb_array_length(new.candidates)>160 or new.candidates->0 is distinct from p.parameters or octet_length(new.manifest::text)+octet_length(new.candidates::text)>80000 then raise exception 'Parameter job exceeds approved bounds';end if;
for c in select value from jsonb_array_elements(new.candidates) loop if not public.swish_edge_validate_parameters(c) then raise exception 'Invalid candidate';end if;end loop;
if new.kind='optimise' then
if not exists(select 1 from jsonb_array_elements(new.manifest) f where f->>'split'='training') or not exists(select 1 from jsonb_array_elements(new.manifest) f where f->>'split'='validation') then raise exception 'Independent training and validation required';end if;
if (select count(distinct f->>'photoId') from jsonb_array_elements(new.manifest) f)<>jsonb_array_length(new.manifest) then raise exception 'Repeated training original';end if;
for f in select value from jsonb_array_elements(new.manifest) loop
if not exists(select 1 from public.swish_edge_learning_samples s where s.photo_id::text=f->>'photoId' and s.consented and s.verified_at is not null and s.verified_by is not null and s.split=f->>'split' and s.silhouette=f->>'silhouette' and s.mask_path=f->>'maskPath' and s.mask_sha256=f->>'maskHash') then raise exception 'Consented verified mask required';end if;end loop;
end if;return new;end $$;
do $$ begin if not exists(select 1 from pg_trigger where tgrelid='public.swish_edge_learning_jobs'::regclass and tgname='validate_edge_learning_job') then create trigger validate_edge_learning_job before insert on public.swish_edge_learning_jobs for each row execute function public.swish_edge_validate_learning_job();end if;end $$;
create or replace function public.swish_edge_commit_learning(p_actor uuid,p_job uuid,p_claim uuid,p_result jsonb) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare j public.swish_edge_learning_jobs;f jsonb;c integer;photo public.swish_edge_photos;k text;v numeric;begin
if public.swish_owner_for_user(p_actor) is distinct from true then raise exception 'Trusted platform owner required';end if;
select * into j from public.swish_edge_learning_jobs where id=p_job and actor_id=p_actor and status='running' and claim_id=p_claim and lease_until>clock_timestamp() for update;
if not found then return false;end if;
if j.engine_revision is distinct from 'quad-2.0.2-parameters-v2' then raise exception 'Cancel old parameter job and rerun with current immutable profile';end if;
if jsonb_typeof(p_result) is distinct from 'object' or (p_result->>'cursor')::integer is distinct from j.cursor or coalesce(p_result->>'status','') not in ('ready','failed') or octet_length(p_result::text)>10000 then raise exception 'Stale or invalid optimisation result';end if;
f:=j.manifest->(j.cursor%jsonb_array_length(j.manifest));c:=j.cursor/jsonb_array_length(j.manifest);
if (p_result->>'candidate')::integer is distinct from c or p_result->>'photoId' is distinct from f->>'photoId' or p_result->>'split' is distinct from f->>'split' or p_result->>'silhouette' is distinct from f->>'silhouette' then raise exception 'Optimisation source or candidate mismatch';end if;
if p_result->>'status'='ready' then
select * into photo from public.swish_edge_photos where id=(f->>'photoId')::uuid;
if not found or p_result->>'sourceHash' is distinct from photo.source_sha256 or p_result->'parameters' is distinct from j.candidates->c or p_result#>>'{metrics,parameterRevision}' is distinct from j.engine_revision or p_result#>>'{metrics,sourceMaskExact}' is distinct from 'true' or p_result->>'artifactRoot' is distinct from p_actor::text||'/learning/'||j.id::text||'/'||j.cursor::text||'/'||p_claim::text or exists(select 1 from unnest(array['sourceUnchanged','foregroundPresent','transparencyPresent','closeCrop']) k where p_result#>>array['metrics','checks',k] is distinct from 'true') then raise exception 'Verified parameter output provenance required';end if;
if j.kind='optimise' then
if not exists(select 1 from public.swish_edge_learning_samples s where s.photo_id=photo.id and s.consented and s.verified_at is not null and s.verified_by is not null and s.split=f->>'split' and s.silhouette=f->>'silhouette' and s.mask_path=f->>'maskPath' and s.mask_sha256=f->>'maskHash') then raise exception 'Training consent or ground truth changed';end if;
foreach k in array array['coinPixelsLost','backgroundPixelsRetained','maskOverlap','boundaryAccuracy','processingMs'] loop
if jsonb_typeof(p_result->'metrics'->k) is distinct from 'number' then raise exception 'Numerical mask evidence required';end if;
v:=(p_result->'metrics'->>k)::numeric;
if v<0 or v>1000000000 or (k in ('maskOverlap','boundaryAccuracy') and v>1) then raise exception 'Numerical mask evidence outside bounds';end if;end loop;
end if;end if;
update public.swish_edge_learning_jobs set results=results||jsonb_build_array(p_result),cursor=cursor+1,attempts=0,lease_until=null,claim_id=null,status=case when cursor+1>=jsonb_array_length(manifest)*jsonb_array_length(candidates) then 'complete' else 'queued' end where id=j.id;
return true;end $$;
revoke all on function public.swish_edge_validate_learning_job(),public.swish_edge_commit_learning(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.swish_edge_validate_learning_job(),public.swish_edge_commit_learning(uuid,uuid,uuid,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
