-- Reconcile the shared draft guard after older BackgroundErase/editor deployments.
-- Additive only: no item/media/listing writes, storage policy changes or marketplace calls.
begin;
do $$
declare definition text; source text; lang text; wrapped text; editor text;
begin
 if to_regprocedure('public.swish_numisedge_listing_photo_allowed(text[],jsonb,uuid,text,text)') is null
 or to_regprocedure('public.swish_precision_listing_photo_allowed(text[],jsonb,uuid,text,text)') is null then
  raise exception 'Apply the existing 20261230181000 and 20261230200000 photo approval migrations first';
 end if;
 select pg_get_functiondef(p.oid),p.prosrc,l.lanname into definition,source,lang
 from pg_proc p join pg_language l on l.oid=p.prolang
 where p.oid=to_regprocedure('public.swish_listing_photo_allowed(text[],jsonb,uuid,text,text)');
 if definition is null or lang<>'sql' or source !~* '^\s*select\s+' then
  raise exception 'Known shared SQL photo predicate required';
 end if;
 -- Reinstall both verified branches even when a previous migration was overwritten.
 -- Retain all existing supported branches, but apply the evidence exclusion to ALL of them.
 if position('/* swish_photo_reconcile_v1 */' in source)=0 then
  wrapped:=$guard$ select /* swish_photo_reconcile_v1 */ not exists(
   select 1 from jsonb_array_elements(case when jsonb_typeof(p_attributes->'_rapid_photo_roles')='array' then p_attributes->'_rapid_photo_roles' else '[]'::jsonb end) r
   where r->>'role'='evidence' and (r->>'original'=p_uri or exists(
    select 1 from jsonb_each(case when jsonb_typeof(p_attributes->'_smart_studio_images')='object' then p_attributes->'_smart_studio_images' else '{}'::jsonb end) e
    where e.value->>'originalUri'=r->>'original' and p_uri in(e.value->>'enhancedUri',e.value->>'transparentUri')))
  ) and (public.swish_numisedge_listing_photo_allowed(p_media,p_attributes,p_tenant_id,p_niche_id,p_uri)
   or public.swish_precision_listing_photo_allowed(p_media,p_attributes,p_tenant_id,p_niche_id,p_uri)
   or coalesce(($guard$||regexp_replace(source,';\s*$','')||$guard$),false)); $guard$;
  execute replace(definition,source,wrapped);
 end if;
 -- Reinstall the documented atomic editor guard if an older editor definition was restored.
 -- Unknown definitions fail closed; preserve all other save logic and invoker security.
 select pg_get_functiondef(p.oid) into editor from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname='swish_save_listing_editor';
 if editor is null then raise exception 'Shared atomic listing editor missing'; end if;
 if position('public.swish_listing_photo_allowed(' in editor)=0 then
  if position('u=any(i.media)' in editor)=0 then raise exception 'Unknown atomic editor photo guard; no functions changed'; end if;
  editor:=replace(editor,'u=any(i.media)','public.swish_listing_photo_allowed(i.media,i.attributes,i.tenant_id,public.swish_specialist_niche(i.specialist_id),u)');
  editor:=replace(editor,'Choose original inventory photographs','Choose original or accepted clean inventory photographs');
  execute editor;
 end if;
end $$;

-- Read the real saved stock row through caller RLS, not the editor's cached JSON.
-- This is a diagnostic/read-only preflight; the atomic save and server byte checks still decide.
create or replace function public.swish_listing_photo_eligibility(p_tenant_id uuid,p_item_id uuid,p_uris text[])
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog,public as $$
declare i record; niche text; rejected text[];
begin
 if auth.uid() is null or p_uris is null or cardinality(p_uris)>128 then raise exception 'Invalid photo eligibility request'; end if;
 if not exists(select 1 from public.tenant_memberships m where m.tenant_id=p_tenant_id and m.user_id=auth.uid()) then raise exception 'Coin workspace unavailable'; end if;
 select id,tenant_id,specialist_id,media,attributes,updated_at into i from public.items where id=p_item_id and tenant_id=p_tenant_id;
 if not found then raise exception 'Saved item unavailable'; end if;
 niche:=public.swish_specialist_niche(i.specialist_id);
 select coalesce(array_agg(uri order by ordinal),'{}'::text[]) into rejected
 from unnest(p_uris) with ordinality as x(uri,ordinal)
 where public.swish_listing_photo_allowed(i.media,i.attributes,i.tenant_id,niche,uri) is distinct from true;
 return jsonb_build_object('item_id',i.id,'updated_at',i.updated_at,'rejected',rejected);
end $$;
revoke all on function public.swish_listing_photo_eligibility(uuid,uuid,text[]) from public,anon;
grant execute on function public.swish_listing_photo_eligibility(uuid,uuid,text[]) to authenticated;
notify pgrst,'reload schema';
commit;
