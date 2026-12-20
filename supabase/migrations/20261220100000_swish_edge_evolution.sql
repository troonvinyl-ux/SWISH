-- SWISH Edge: additive engine registry, immutable photographs, benchmark jobs and audit.
-- Does not modify existing inventory, authentication, entitlements or photo buckets.
begin;
create table if not exists public.swish_edge_versions (
 id text primary key, engine text not null default 'pixel-hoover-quad-2.0.2',
 source_revision text not null, adjustment jsonb not null default '{}'::jsonb,
 parent_id text references public.swish_edge_versions(id), created_at timestamptz not null default now()
);
create table if not exists public.swish_edge_control (
 id boolean primary key default true check(id), enabled boolean not null default false,
 production_id text not null references public.swish_edge_versions(id),
 experimental_id text not null references public.swish_edge_versions(id), revision integer not null default 1
);
create table if not exists public.swish_edge_photos (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.user_profiles(id),
 tenant_id uuid not null references public.tenants(id), original_path text not null,
 source_sha256 text not null check(source_sha256 ~ '^[a-f0-9]{64}$'), bytes integer not null check(bytes between 1 and 20971520),
 content_type text not null, created_at timestamptz not null default now(), unique(user_id,tenant_id,source_sha256)
);
create table if not exists public.swish_edge_fixtures (
 id text primary key, coin_number integer, face text not null, required boolean not null default true,
 created_at timestamptz not null default now()
);
create table if not exists public.swish_edge_fixture_images (
 id uuid primary key default gen_random_uuid(), fixture_id text not null references public.swish_edge_fixtures(id),
 photo_id uuid not null references public.swish_edge_photos(id), actor_id uuid not null references public.user_profiles(id),
 created_at timestamptz not null default now()
);
create table if not exists public.swish_edge_batches (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.user_profiles(id),
 version_id text not null references public.swish_edge_versions(id), baseline_id text not null references public.swish_edge_versions(id),
 manifest jsonb not null, status text not null default 'queued' check(status in ('queued','running','complete','cancelled')),
 max_jobs integer not null check(max_jobs between 1 and 72), created_at timestamptz not null default now()
);
create table if not exists public.swish_edge_jobs (
 id uuid primary key default gen_random_uuid(), batch_id uuid not null references public.swish_edge_batches(id),
 fixture_id text not null references public.swish_edge_fixtures(id), photo_id uuid references public.swish_edge_photos(id),
 version_id text not null references public.swish_edge_versions(id),
 status text not null default 'queued' check(status in ('queued','running','ready','failed','missing')),
 claim_id uuid, lease_until timestamptz, attempts integer not null default 0, error text,
 unique(batch_id,fixture_id,version_id)
);
create table if not exists public.swish_edge_runs (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.user_profiles(id),
 tenant_id uuid not null references public.tenants(id), photo_id uuid not null references public.swish_edge_photos(id),
 version_id text not null references public.swish_edge_versions(id), job_id uuid unique references public.swish_edge_jobs(id),
 outcome text not null check(outcome in ('ready','failed')), original_sha256 text not null,
 cutout_path text, white_path text, mask_path text, output_sha256 text,
 metrics jsonb not null default '{}'::jsonb, defects text[] not null default '{}', error text,
 duration_ms integer not null default 0, storage_bytes integer not null default 0,
 cost_basis text not null default 'Platform compute and storage billing not measured; not zero cost',
 created_at timestamptz not null default now()
);
create table if not exists public.swish_edge_reviews (
 id uuid primary key default gen_random_uuid(), batch_id uuid not null references public.swish_edge_batches(id),
 fixture_id text not null references public.swish_edge_fixtures(id), actor_id uuid not null references public.user_profiles(id),
 verdict text not null check(verdict in ('approve','reject')), notes text not null default '',
 created_at timestamptz not null default now()
);
create table if not exists public.swish_edge_events (
 id uuid primary key default gen_random_uuid(), actor_id uuid not null references public.user_profiles(id),
 action text not null, before_state jsonb, after_state jsonb, reason text not null,
 created_at timestamptz not null default now()
);
create table if not exists public.swish_edge_usage (
 user_id uuid not null references public.user_profiles(id), minute_key text not null,
 count integer not null default 0, primary key(user_id,minute_key)
);
create index if not exists swish_edge_runs_recent on public.swish_edge_runs(created_at desc);
create index if not exists swish_edge_jobs_pending on public.swish_edge_jobs(batch_id,status);
insert into public.swish_edge_versions(id,source_revision,adjustment,parent_id) values
 ('quad-2.0.2-production','aec502d36ba3acda07e5cc2975c4291d2ee86f20','{}',null),
 ('evolution-2.0.2-baseline','aec502d36ba3acda07e5cc2975c4291d2ee86f20','{}','quad-2.0.2-production'),
 ('evolution-2.0.2-smooth-3.2','aec502d36ba3acda07e5cc2975c4291d2ee86f20','{"smoothnessPenalty":{"before":2.8,"after":3.2}}','evolution-2.0.2-baseline'),
 ('evolution-2.0.2-taper-12','aec502d36ba3acda07e5cc2975c4291d2ee86f20','{"shadowTaperDegrees":{"before":10,"after":12}}','evolution-2.0.2-baseline')
 on conflict do nothing;
insert into public.swish_edge_control(id,production_id,experimental_id) values(true,'quad-2.0.2-production','evolution-2.0.2-baseline') on conflict do nothing;
insert into public.swish_edge_fixtures(id,coin_number,face,required)
 select 'coin-'||lpad(n::text,2,'0')||face,n,face,true from generate_series(1,8) n cross join (values('-obverse'),('-reverse')) f(face) on conflict do nothing;
-- Every table is fail-closed. Browser/mobile clients can never write registry, audit or results.
do $$ declare t text; begin
 foreach t in array array['versions','control','photos','fixtures','fixture_images','batches','jobs','runs','reviews','events','usage'] loop
 execute format('alter table public.swish_edge_%I enable row level security',t);
 execute format('revoke all on public.swish_edge_%I from anon, authenticated',t);
 execute format('grant select on public.swish_edge_%I to authenticated',t);
 execute format('grant all on public.swish_edge_%I to service_role',t);
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='swish_edge_'||t and policyname='authenticated_select_owner_edge') then
 execute format('create policy authenticated_select_owner_edge on public.swish_edge_%I for select to authenticated using (public.swish_is_platform_owner())',t);
 end if;
 end loop;
end $$;
create policy authenticated_select_own_edge_photos on public.swish_edge_photos for select to authenticated using(user_id=auth.uid());
create policy authenticated_select_own_edge_runs on public.swish_edge_runs for select to authenticated using(user_id=auth.uid());
create policy authenticated_select_edge_control on public.swish_edge_control for select to authenticated using(true);
create policy authenticated_select_edge_versions on public.swish_edge_versions for select to authenticated using(id=(select production_id from public.swish_edge_control where id));
-- Private immutable originals permit only the caller's own tenant path; no update/delete policies.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('swish-edge-originals','swish-edge-originals',false,20971520,array['image/jpeg','image/png']),
 ('swish-edge-experiments','swish-edge-experiments',false,5242880,array['image/png','image/jpeg']) on conflict do nothing;
create policy authenticated_insert_own_edge_original on storage.objects for insert to authenticated with check(
 bucket_id='swish-edge-originals' and split_part(name,'/',1)=auth.uid()::text
 and exists(select 1 from public.tenant_memberships m where m.user_id=auth.uid() and m.tenant_id::text=split_part(name,'/',2))
 and (public.swish_is_platform_owner() or public.swish_can_access_niche(split_part(name,'/',2)::uuid,'coins') or public.swish_collector_access(auth.uid(),split_part(name,'/',2)::uuid))
);
create policy authenticated_select_own_edge_original on storage.objects for select to authenticated using(bucket_id='swish-edge-originals' and (split_part(name,'/',1)=auth.uid()::text or public.swish_is_platform_owner()));
create policy authenticated_select_owner_edge_experiments on storage.objects for select to authenticated using(bucket_id='swish-edge-experiments' and public.swish_is_platform_owner());
-- Independent restrictive policies also protect immutable originals from unrelated permissive policies.
create policy authenticated_update_edge_immutable on storage.objects as restrictive for update to authenticated using(bucket_id not in ('swish-edge-originals','swish-edge-experiments')) with check(bucket_id not in ('swish-edge-originals','swish-edge-experiments'));
create policy authenticated_delete_edge_immutable on storage.objects as restrictive for delete to authenticated using(bucket_id not in ('swish-edge-originals','swish-edge-experiments'));
create policy anon_update_edge_immutable on storage.objects as restrictive for update to anon using(bucket_id not in ('swish-edge-originals','swish-edge-experiments')) with check(bucket_id not in ('swish-edge-originals','swish-edge-experiments'));
create policy anon_delete_edge_immutable on storage.objects as restrictive for delete to anon using(bucket_id not in ('swish-edge-originals','swish-edge-experiments'));
-- Atomic server-only quota and leased work; durable jobs do not rely on app lifetime.
create or replace function public.swish_edge_reserve(p_user_id uuid) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare k text:=to_char(clock_timestamp() at time zone 'utc','YYYYMMDDHH24MI'); c integer;
begin
 insert into public.swish_edge_usage(user_id,minute_key,count) values(p_user_id,k,1)
 on conflict(user_id,minute_key) do update set count=swish_edge_usage.count+1 where swish_edge_usage.count<12 returning count into c;
 return c is not null;
end $$;
create or replace function public.swish_edge_claim(p_batch_id uuid,p_actor_id uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare j public.swish_edge_jobs; b public.swish_edge_batches;
begin
 select * into b from public.swish_edge_batches where id=p_batch_id and user_id=p_actor_id and status in ('queued','running') for update;
 if not found then return null; end if;
 select * into j from public.swish_edge_jobs where batch_id=p_batch_id and attempts<2 and (status='queued' or (status='running' and lease_until<now())) order by fixture_id,version_id for update skip locked limit 1;
 if not found then
 update public.swish_edge_jobs set status='failed',error='Lease expired; retry limit reached' where batch_id=p_batch_id and status='running' and lease_until<now() and attempts>=2;
 if not exists(select 1 from public.swish_edge_jobs where batch_id=p_batch_id and status in ('queued','running')) then update public.swish_edge_batches set status='complete' where id=p_batch_id; end if;
 return null; end if;
 update public.swish_edge_batches set status='running' where id=p_batch_id;
 update public.swish_edge_jobs set status='running',attempts=attempts+1,claim_id=gen_random_uuid(),lease_until=now()+interval '2 minutes' where id=j.id returning * into j;
 return to_jsonb(j);
end $$;
create or replace function public.swish_edge_finish_job(p_job_id uuid,p_claim_id uuid,p_status text,p_error text default null) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if p_status not in ('ready','failed','missing') then raise exception 'Invalid job outcome'; end if;
 update public.swish_edge_jobs set status=p_status,error=p_error,lease_until=null where id=p_job_id and status='running' and claim_id=p_claim_id;
 return found;
end $$;
-- Promotion requires a complete CURRENT 16-face benchmark AND every supplemental image.
-- Missing images, failed results, source changes and latest rejection all prevent activation.
create or replace function public.swish_edge_set_control(p_actor_id uuid,p_action text,p_version_id text,p_batch_id uuid,p_reason text,p_revision integer) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare old public.swish_edge_control; fresh public.swish_edge_control; b public.swish_edge_batches;
begin
 if not public.swish_owner_for_user(p_actor_id) then raise exception 'Trusted platform owner required'; end if;
 if length(trim(p_reason))<5 then raise exception 'Audit reason required'; end if;
 select * into old from public.swish_edge_control where id for update;
 if old.revision<>p_revision then raise exception 'Control changed; refresh before retry'; end if;
 if p_action='disable' then update public.swish_edge_control set enabled=false,revision=revision+1 where id;
 elsif p_action='experimental' then
 if not exists(select 1 from public.swish_edge_versions where id=p_version_id) then raise exception 'Unknown compiled version'; end if;
 update public.swish_edge_control set experimental_id=p_version_id,revision=revision+1 where id;
 elsif p_action in ('promote','rollback') then
 select * into b from public.swish_edge_batches where id=p_batch_id and version_id=p_version_id and status='complete';
 if not found then raise exception 'Complete benchmark required'; end if;
 if (select count(*) from public.swish_edge_fixtures where required)<>16 or exists(select 1 from public.swish_edge_fixtures f where not exists(select 1 from public.swish_edge_jobs j where j.batch_id=b.id and j.fixture_id=f.id and j.version_id=p_version_id and j.status='ready')) then raise exception 'Every benchmark and supplemental photograph must pass'; end if;
 if exists(select 1 from public.swish_edge_jobs where batch_id=b.id and status<>'ready') then raise exception 'Failed or missing benchmark result'; end if;
 if exists(select 1 from public.swish_edge_jobs j where j.batch_id=b.id and j.version_id=p_version_id and (j.photo_id is distinct from (select fi.photo_id from public.swish_edge_fixture_images fi where fi.fixture_id=j.fixture_id order by fi.created_at desc,fi.id desc limit 1) or coalesce((select verdict from public.swish_edge_reviews r where r.batch_id=b.id and r.fixture_id=j.fixture_id order by r.created_at desc,r.id desc limit 1),'missing')<>'approve')) then raise exception 'Current source and explicit per-face approvals required'; end if;
 update public.swish_edge_control set production_id=p_version_id,enabled=true,revision=revision+1 where id;
 else raise exception 'Unsupported control action'; end if;
 select * into fresh from public.swish_edge_control where id;
 insert into public.swish_edge_events(actor_id,action,before_state,after_state,reason) values(p_actor_id,p_action,to_jsonb(old),to_jsonb(fresh),p_reason);
 return to_jsonb(fresh);
end $$;
revoke all on function public.swish_edge_reserve(uuid),public.swish_edge_claim(uuid,uuid),public.swish_edge_finish_job(uuid,uuid,text,text),public.swish_edge_set_control(uuid,text,text,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.swish_edge_reserve(uuid),public.swish_edge_claim(uuid,uuid),public.swish_edge_finish_job(uuid,uuid,text,text),public.swish_edge_set_control(uuid,text,text,uuid,text,integer) to service_role;
notify pgrst,'reload schema';
commit;
