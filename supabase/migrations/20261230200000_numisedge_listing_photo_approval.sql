-- Existing atomic draft selection (ebay_listing_media) is the seller approval.
-- No inventory rewrite, table, bucket, engine promotion or marketplace operation.
begin;
create or replace function public.swish_numisedge_listing_photo_allowed(p_media text[],p_attributes jsonb,p_tenant_id uuid,p_niche_id text,p_uri text)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select p_niche_id='coins' and auth.uid() is not null
 and exists(select 1 from public.tenant_memberships m where m.tenant_id=p_tenant_id and m.user_id=auth.uid())
 and exists(
  select 1 from jsonb_each(case when jsonb_typeof(p_attributes->'_smart_studio_images')='object' then p_attributes->'_smart_studio_images' else '{}'::jsonb end) e
  join public.swish_edge_runs r on r.id::text=e.value->>'runId' and r.tenant_id=p_tenant_id
  join public.swish_edge_photos p on p.id=r.photo_id and p.tenant_id=r.tenant_id and p.user_id=r.user_id
  where e.value->>'originalUri'=any(coalesce(p_media,'{}'::text[]))
   and e.value->>'status' in ('ready','review') and coalesce(e.value->>'restored','false')<>'true'
   and e.value->>'version'='backgrounderase-3.0.0'
   and e.value#>>'{quality,method}'='pixelhoover' and e.value#>>'{quality,sourcePixelsOnly}'='true'
   and e.value#>>'{quality,presentationVersion}'='pixel-hoover-quad-2.0.2-white-1200'
   and e.value->>'cacheKey' ~ '^[a-f0-9]{64}$' and e.value->>'sourceHash' ~ '^[a-f0-9]{64}$'
   and r.outcome='ready' and r.version_id=e.value->>'engineVersion'
   and r.original_sha256=e.value->>'sourceHash' and p.source_sha256=r.original_sha256
   and r.metrics->>'engineBuildHash'=e.value->>'engineBuildHash' and r.output_sha256 ~ '^[a-f0-9]{64}$'
   and r.metrics->'checks' @> '{"sourceUnchanged":true,"foregroundPresent":true,"transparencyPresent":true,"closeCrop":true}'::jsonb
   and e.value#>'{quality,checks}' @> '{"sourceUnchanged":true,"foregroundPresent":true,"transparencyPresent":true,"closeCrop":true}'::jsonb
   and r.cutout_path='item-images/'||p_tenant_id::text||'/studio/'||r.user_id::text||'/coins/edge/'||(e.value->>'cacheKey')||'/transparent.png'
   and r.white_path='item-images/'||p_tenant_id::text||'/studio/'||r.user_id::text||'/coins/edge/'||(e.value->>'cacheKey')||'/presentation.png'
   and e.value->>'originalUri' ~ '^https://[^/@?#]+/storage/v1/object/public/item-images/[^?#]+$'
   and e.value->>'transparentUri'=split_part(e.value->>'originalUri','/storage/v1/object/public/item-images/',1)||'/storage/v1/object/public/'||r.cutout_path
   and e.value->>'enhancedUri'=split_part(e.value->>'originalUri','/storage/v1/object/public/item-images/',1)||'/storage/v1/object/public/'||r.white_path
   and e.value#>>'{variants,transparentPng}'=e.value->>'transparentUri'
   and e.value#>>'{variants,whitePng}'=e.value->>'enhancedUri'
   and p_uri in(e.value->>'transparentUri',e.value->>'enhancedUri')
 );
$$;
revoke all on function public.swish_numisedge_listing_photo_allowed(text[],jsonb,uuid,text,text) from public,anon;
grant execute on function public.swish_numisedge_listing_photo_allowed(text[],jsonb,uuid,text,text) to authenticated,service_role;

-- Preserve installed original, legacy and manual-precision checks; add a narrow
-- verified-run branch. Private packet/evidence originals and their derivatives
-- cannot be accidentally added by the listing editor.
do $$
declare d text; src text; lang text; wrapped text;
begin
 select pg_get_functiondef(p.oid),p.prosrc,l.lanname into d,src,lang
 from pg_proc p join pg_language l on l.oid=p.prolang
 where p.oid=to_regprocedure('public.swish_listing_photo_allowed(text[],jsonb,uuid,text,text)');
 if d is null or lang<>'sql' or src !~* '^\s*select\s+' then raise exception 'Known shared SQL photo predicate required'; end if;
 if position('public.swish_numisedge_listing_photo_allowed(' in src)=0 then
  wrapped:=$guard$ select not exists(
   select 1 from jsonb_array_elements(case when jsonb_typeof(p_attributes->'_rapid_photo_roles')='array' then p_attributes->'_rapid_photo_roles' else '[]'::jsonb end) role
   where role->>'role'='evidence' and (role->>'original'=p_uri or exists(
    select 1 from jsonb_each(case when jsonb_typeof(p_attributes->'_smart_studio_images')='object' then p_attributes->'_smart_studio_images' else '{}'::jsonb end) e
    where e.value->>'originalUri'=role->>'original' and p_uri in(e.value->>'enhancedUri',e.value->>'transparentUri')))
  ) and (public.swish_numisedge_listing_photo_allowed(p_media,p_attributes,p_tenant_id,p_niche_id,p_uri) or coalesce(($guard$||regexp_replace(src,';\s*$','')||$guard$),false)); $guard$;
  execute replace(d,src,wrapped);
 end if;
end $$;
notify pgrst,'reload schema';
commit;
