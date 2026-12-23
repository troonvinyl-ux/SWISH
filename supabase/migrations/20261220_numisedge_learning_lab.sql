-- Apply only to the existing SWISH project, after reviewing its installed storage policies.
-- No changes to existing image paths, accounts, coin inventory, scanner or public bucket.
begin;
do $$ begin
 if not exists(select 1 from storage.buckets where id='item-originals' and public=false) then
  raise exception 'NumisEdge requires existing private item-originals bucket';
 end if;
end $$;
create table public.swish_numisedge_samples (
 coin_id uuid primary key default gen_random_uuid(),
 operator_id uuid not null,
 source_sha256 text unique not null check(source_sha256 ~ '^[a-f0-9]{64}$'),
 raw_mask_sha256 text not null check(raw_mask_sha256 ~ '^[a-f0-9]{64}$'),
 verified_mask_sha256 text not null check(verified_mask_sha256 ~ '^[a-f0-9]{64}$'),
 engine_version text not null check(engine_version ~ '^[a-zA-Z0-9._-]{1,120}$'),
 is_benchmark_holdout boolean not null,
 coin_morphology text not null check(coin_morphology in ('round','hammered','square','irregular')),
 human_correction_diff_percent double precision not null check(human_correction_diff_percent between 0 and 100),
 width integer not null check(width>=8), height integer not null check(height>=8),
 extension text not null check(extension in ('jpg','png','webp')),
 reserved_at timestamptz not null default now(),
 verified_at timestamptz,
 check(width::bigint*height<=13000000)
);
alter table public.swish_numisedge_samples enable row level security;
revoke all on public.swish_numisedge_samples from public,anon,authenticated;
-- Export surfaces are separate. No pending sample can enter either set.
create view public.swish_numisedge_verified_training_set with (security_invoker=true) as
 select * from public.swish_numisedge_samples where verified_at is not null and not is_benchmark_holdout;
create view public.swish_numisedge_golden_holdout_set with (security_invoker=true) as
 select * from public.swish_numisedge_samples where verified_at is not null and is_benchmark_holdout;
revoke all on public.swish_numisedge_verified_training_set,public.swish_numisedge_golden_holdout_set from public,anon,authenticated;
grant select on public.swish_numisedge_samples,public.swish_numisedge_verified_training_set,public.swish_numisedge_golden_holdout_set to service_role;

create function public.swish_numisedge_prefix(s public.swish_numisedge_samples) returns text
language sql immutable set search_path='' as $$
 select 'numisedge-lab/'||case when s.is_benchmark_holdout then 'golden_holdout_set/' else 'verified_training_set/' end||s.coin_id::text||'/'
$$;
revoke all on function public.swish_numisedge_prefix(public.swish_numisedge_samples) from public,anon,authenticated;
create function public.swish_numisedge_paths(s public.swish_numisedge_samples) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_build_object('original',public.swish_numisedge_prefix(s)||'original_rgb.'||s.extension,
 'raw',public.swish_numisedge_prefix(s)||'raw_prediction_mask.png','verified',public.swish_numisedge_prefix(s)||'ground_truth_mask.png',
 'manifest',public.swish_numisedge_prefix(s)||'manifest.json')
$$;
revoke all on function public.swish_numisedge_paths(public.swish_numisedge_samples) from public,anon,authenticated;
create function public.swish_numisedge_manifest(s public.swish_numisedge_samples) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('coin_id',s.coin_id,'timestamp',s.reserved_at,'operator_id',s.operator_id,'status','verified',
 'engine_version',s.engine_version,'is_benchmark_holdout',s.is_benchmark_holdout,'coin_morphology',s.coin_morphology,
 'human_correction_diff_percent',s.human_correction_diff_percent,'width',s.width,'height',s.height,'decode_orientation','EXIF-applied',
 'source_sha256',s.source_sha256,'raw_mask_sha256',s.raw_mask_sha256,'verified_mask_sha256',s.verified_mask_sha256,
 'assets',jsonb_build_object('original_url','swish://item-originals/'||(public.swish_numisedge_paths(s)->>'original'),
 'raw_prediction_mask_url','swish://item-originals/'||(public.swish_numisedge_paths(s)->>'raw'),
 'verified_mask_url','swish://item-originals/'||(public.swish_numisedge_paths(s)->>'verified'),
 'manifest_url','swish://item-originals/'||(public.swish_numisedge_paths(s)->>'manifest')))
$$;
revoke all on function public.swish_numisedge_manifest(public.swish_numisedge_samples) from public,anon,authenticated;
-- RPC locks exact-file duplicates to one partition forever, including incomplete reservations.
create function public.swish_numisedge_reserve_sample(p_approved boolean,p_sha256 text,p_raw_sha256 text,p_verified_sha256 text,
 p_engine text,p_holdout boolean,p_morphology text,p_diff double precision,p_width integer,p_height integer,p_extension text)
 returns jsonb language plpgsql security definer set search_path='' as $$
 declare s public.swish_numisedge_samples;
 begin
 if auth.uid() is null or public.swish_is_platform_owner() is not true then raise exception 'Owner required' using errcode='42501'; end if;
 if p_approved is not true then raise exception 'Human approval required'; end if;
 insert into public.swish_numisedge_samples(operator_id,source_sha256,raw_mask_sha256,verified_mask_sha256,engine_version,is_benchmark_holdout,coin_morphology,human_correction_diff_percent,width,height,extension)
 values(auth.uid(),p_sha256,p_raw_sha256,p_verified_sha256,p_engine,p_holdout,p_morphology,p_diff,p_width,p_height,p_extension)
 on conflict(source_sha256) do nothing;
 select * into strict s from public.swish_numisedge_samples where source_sha256=p_sha256;
 if s.operator_id<>auth.uid() or s.is_benchmark_holdout is distinct from p_holdout or s.engine_version is distinct from p_engine
 or s.raw_mask_sha256 is distinct from p_raw_sha256 or s.verified_mask_sha256 is distinct from p_verified_sha256
 or s.coin_morphology is distinct from p_morphology or s.width<>p_width or s.height<>p_height
 or s.extension<>p_extension or s.human_correction_diff_percent is distinct from p_diff then
 raise exception 'Original already reserved with another verification or partition; do not relabel or duplicate it';
 end if;
 return jsonb_build_object('manifest',public.swish_numisedge_manifest(s),'paths',public.swish_numisedge_paths(s),'already_verified',s.verified_at is not null);
 end $$;
revoke all on function public.swish_numisedge_reserve_sample(boolean,text,text,text,text,boolean,text,double precision,integer,integer,text) from public,anon;
grant execute on function public.swish_numisedge_reserve_sample(boolean,text,text,text,text,boolean,text,double precision,integer,integer,text) to authenticated;

create function public.swish_numisedge_asset_allowed(p_name text,p_write boolean) returns boolean
language plpgsql stable security definer set search_path='' as $$
 begin
 if auth.uid() is null or public.swish_is_platform_owner() is not true then return false; end if;
 return exists(select 1 from public.swish_numisedge_samples s where s.operator_id=auth.uid()
 and (not p_write or s.verified_at is null)
 and p_name in (public.swish_numisedge_paths(s)->>'original',public.swish_numisedge_paths(s)->>'raw',public.swish_numisedge_paths(s)->>'verified',public.swish_numisedge_paths(s)->>'manifest'));
 end $$;
revoke all on function public.swish_numisedge_asset_allowed(text,boolean) from public;
grant execute on function public.swish_numisedge_asset_allowed(text,boolean) to anon,authenticated;
-- Restrictive guards are needed even if an older permissive storage policy covers the namespace.
create policy numisedge_read_guard on storage.objects as restrictive for select to public
 using (bucket_id<>'item-originals' or name not like 'numisedge-lab/%' or public.swish_numisedge_asset_allowed(name,false));
create policy numisedge_insert_guard on storage.objects as restrictive for insert to public
 with check (bucket_id<>'item-originals' or name not like 'numisedge-lab/%' or public.swish_numisedge_asset_allowed(name,true));
create policy numisedge_no_update on storage.objects as restrictive for update to public
 using (bucket_id<>'item-originals' or name not like 'numisedge-lab/%')
 with check (bucket_id<>'item-originals' or name not like 'numisedge-lab/%');
create policy numisedge_no_delete on storage.objects as restrictive for delete to public
 using (bucket_id<>'item-originals' or name not like 'numisedge-lab/%');
create policy numisedge_owner_read on storage.objects for select to authenticated
 using (bucket_id='item-originals' and name like 'numisedge-lab/%' and public.swish_numisedge_asset_allowed(name,false));
create policy numisedge_owner_insert on storage.objects for insert to authenticated
 with check (bucket_id='item-originals' and name like 'numisedge-lab/%' and public.swish_numisedge_asset_allowed(name,true));

create function public.swish_numisedge_finalize_sample(p_coin_id uuid,p_approved boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
 declare s public.swish_numisedge_samples; paths jsonb; asset text; n integer;
 begin
 if auth.uid() is null or public.swish_is_platform_owner() is not true then raise exception 'Owner required' using errcode='42501'; end if;
 if p_approved is not true then raise exception 'Human approval required'; end if;
 select * into strict s from public.swish_numisedge_samples where coin_id=p_coin_id and operator_id=auth.uid() for update;
 paths:=public.swish_numisedge_paths(s);
 for asset in select value from jsonb_each_text(paths) loop
  select count(*) into n from storage.objects where bucket_id='item-originals' and name=asset;
  if n<>1 then raise exception 'Missing private dataset asset'; end if;
 end loop;
 update public.swish_numisedge_samples set verified_at=coalesce(verified_at,now()) where coin_id=s.coin_id;
 return public.swish_numisedge_manifest(s);
 end $$;
revoke all on function public.swish_numisedge_finalize_sample(uuid,boolean) from public,anon;
grant execute on function public.swish_numisedge_finalize_sample(uuid,boolean) to authenticated;
commit;
