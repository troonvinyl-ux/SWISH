-- Reuse the existing event log, inventory attributes and learning samples.
-- No new storage, engine, bucket, account, inventory or listing rewrite.
begin;
alter table public.swish_edge_learning_samples
 add column if not exists correction_event_id uuid references public.swish_edge_events(id),
 add column if not exists precision_review_status text check(precision_review_status in ('pending','approved','rejected','withdrawn'));
create index if not exists swish_precision_pending_idx on public.swish_edge_learning_samples(precision_review_status,created_at) where consented and correction_event_id is not null;
create index if not exists swish_precision_attached_proof_idx on public.swish_edge_events using gin(after_state jsonb_path_ops) where action='precision_outline_attached_v1';

-- The service-only event created after byte verification is authoritative, not an
-- editable JSON flag or guessed public URL. This narrow function cannot expose photos.
create or replace function public.swish_precision_listing_photo_allowed(p_media text[],p_attributes jsonb,p_tenant_id uuid,p_niche_id text,p_uri text)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select p_niche_id='coins' and auth.uid() is not null
 and exists(select 1 from public.tenant_memberships m where m.tenant_id=p_tenant_id and m.user_id=auth.uid())
 and exists(
  select 1 from jsonb_each(case when jsonb_typeof(p_attributes->'_smart_studio_images')='object' then p_attributes->'_smart_studio_images' else '{}'::jsonb end) e
  where e.value->>'originalUri'=any(coalesce(p_media,'{}'::text[]))
   and e.value->>'status'='ready' and e.value->>'manualVerified'='true' and e.value->>'approved'='true'
   and e.value#>>'{quality,method}'='manual-outline' and e.value#>>'{quality,sourcePixelsOnly}'='true'
   and e.value->>'sourceHash' ~ '^[a-f0-9]{64}$' and e.value->>'cacheKey' ~ '^[a-f0-9]{64}$'
   and p_uri in (e.value->>'enhancedUri',e.value->>'transparentUri')
   and exists(select 1 from public.swish_edge_events ev where ev.action='precision_outline_attached_v1'
    and ev.after_state @> jsonb_build_object('tenantId',p_tenant_id::text,'originalUri',e.value->>'originalUri','sourceHash',e.value->>'sourceHash','correctionId',e.value->>'correctionId','cacheKey',e.value->>'cacheKey','enhancedUri',e.value->>'enhancedUri','transparentUri',e.value->>'transparentUri'))
 );
$$;
revoke all on function public.swish_precision_listing_photo_allowed(text[],jsonb,uuid,text,text) from public,anon;
grant execute on function public.swish_precision_listing_photo_allowed(text[],jsonb,uuid,text,text) to authenticated,service_role;

-- Extend the installed SQL predicate rather than replace or weaken its existing
-- branches. Fail the migration if the known SQL shape differs.
do $$
declare d text; src text; extended text; wrapped text; lang text;
begin
 select pg_get_functiondef(p.oid),p.prosrc,l.lanname into d,src,lang
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_language l on l.oid=p.prolang
 where n.nspname='public' and p.oid=to_regprocedure('public.swish_listing_photo_allowed(text[],jsonb,uuid,text,text)');
 if d is null or lang<>'sql' or src !~* '^\s*select\s+' then raise exception 'Known shared SQL photo predicate required'; end if;
 if position('public.swish_precision_listing_photo_allowed(' in src)=0 then
  extended:=regexp_replace(src,';\s*$','');
  wrapped:=' select public.swish_precision_listing_photo_allowed(p_media,p_attributes,p_tenant_id,p_niche_id,p_uri) or coalesce(('||extended||'),false); ';
  execute replace(d,src,wrapped);
 end if;
end $$;
commit;
