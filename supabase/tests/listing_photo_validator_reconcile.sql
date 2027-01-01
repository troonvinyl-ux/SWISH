\set ON_ERROR_STOP on
-- Isolated PostgreSQL fixture, never run against OnSpace or real inventory.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.user',true),'')::uuid$$;
grant usage on schema auth to authenticated;
create table public.tenant_memberships(user_id uuid,tenant_id uuid);
create table public.items(id uuid,tenant_id uuid,specialist_id text,media text[],attributes jsonb,updated_at timestamptz);
create table public.swish_edge_photos(id uuid primary key,tenant_id uuid,user_id uuid,source_sha256 text);
create table public.swish_edge_runs(id uuid primary key,tenant_id uuid,user_id uuid,photo_id uuid,version_id text,original_sha256 text,outcome text,metrics jsonb,output_sha256 text,cutout_path text,white_path text);
create table public.swish_edge_events(id uuid primary key,action text,after_state jsonb);
create table public.swish_edge_learning_samples(consented boolean,created_at timestamptz);
create function public.swish_specialist_niche(p_specialist text) returns text language sql immutable as $$select p_specialist$$;
create function public.swish_listing_photo_allowed(p_media text[],p_attributes jsonb,p_tenant_id uuid,p_niche_id text,p_uri text) returns boolean language sql stable security invoker as $$select p_uri=any(p_media)$$;
create function public.swish_save_listing_editor() returns boolean language sql as $$select public.swish_listing_photo_allowed('{}'::text[],'{}'::jsonb,null,'coins','')$$;
\ir ../migrations/20261230181000_swish_precision_selection_learning.sql
\ir ../migrations/20261230200000_numisedge_listing_photo_approval.sql
-- Simulate older backend migrations overwriting both the main predicate and atomic editor guard.
create or replace function public.swish_listing_photo_allowed(p_media text[],p_attributes jsonb,p_tenant_id uuid,p_niche_id text,p_uri text) returns boolean language sql stable security invoker as $$select p_uri=any(p_media)$$;
create or replace function public.swish_save_listing_editor() returns boolean language sql as $$select exists(select 1 from public.items i cross join unnest(i.media) u where u=any(i.media))$$;
\ir ../migrations/20270101001000_listing_photo_validator_reconcile.sql
\ir ../migrations/20270101001000_listing_photo_validator_reconcile.sql

insert into tenant_memberships values('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222');
insert into swish_edge_photos values('33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111',repeat('a',64));
insert into swish_edge_runs values('44444444-4444-4444-8444-444444444444','22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','33333333-3333-4333-8333-333333333333','production',repeat('a',64),'ready',jsonb_build_object('engineBuildHash',repeat('c',64),'checks','{"sourceUnchanged":true,"foregroundPresent":true,"transparencyPresent":true,"closeCrop":true}'::jsonb),repeat('d',64),
'item-images/22222222-2222-4222-8222-222222222222/studio/11111111-1111-4111-8111-111111111111/coins/edge/'||repeat('b',64)||'/transparent.png',
'item-images/22222222-2222-4222-8222-222222222222/studio/11111111-1111-4111-8111-111111111111/coins/edge/'||repeat('b',64)||'/presentation.png');
do $$
declare origin text:='https://fixture.invalid/storage/v1/object/public/'; original text:=origin||'item-images/55555555-5555-4555-8555-555555555555/front.png';
 auto_root text:=origin||'item-images/22222222-2222-4222-8222-222222222222/studio/11111111-1111-4111-8111-111111111111/coins/edge/'||repeat('b',64)||'/';
 manual_root text:=origin||'item-images/22222222-2222-4222-8222-222222222222/studio/11111111-1111-4111-8111-111111111111/coins/precision/'||repeat('e',64)||'/';
 checks jsonb:='{"sourceUnchanged":true,"foregroundPresent":true,"transparencyPresent":true,"closeCrop":true}';
 automatic jsonb; manual jsonb;
begin
 automatic:=jsonb_build_object('originalUri',original,'status','review','approved',false,'version','backgrounderase-3.0.0','cacheKey',repeat('b',64),'sourceHash',repeat('a',64),'runId','44444444-4444-4444-8444-444444444444','engineVersion','production','engineBuildHash',repeat('c',64),'quality',jsonb_build_object('method','pixelhoover','sourcePixelsOnly',true,'presentationVersion','pixel-hoover-quad-2.0.2-white-1200','checks',checks),'transparentUri',auto_root||'transparent.png','enhancedUri',auto_root||'presentation.png','variants',jsonb_build_object('transparentPng',auto_root||'transparent.png','whitePng',auto_root||'presentation.png'));
 manual:=jsonb_build_object('originalUri',original,'status','ready','approved',true,'manualVerified',true,'cacheKey',repeat('e',64),'sourceHash',repeat('a',64),'correctionId','correction','quality',jsonb_build_object('method','manual-outline','sourcePixelsOnly',true),'transparentUri',manual_root||'transparent.png','enhancedUri',manual_root||'presentation.png');
 insert into swish_edge_events values('66666666-6666-4666-8666-666666666666','precision_outline_attached_v1',jsonb_build_object('tenantId','22222222-2222-4222-8222-222222222222','originalUri',original,'sourceHash',repeat('a',64),'cacheKey',repeat('e',64),'correctionId','correction','transparentUri',manual_root||'transparent.png','enhancedUri',manual_root||'presentation.png'));
 insert into items values('55555555-5555-4555-8555-555555555555','22222222-2222-4222-8222-222222222222','coins',array[original],jsonb_build_object('_smart_studio_images',jsonb_build_object('auto',automatic,'manual',manual)),now());
end $$;
grant select on items,tenant_memberships to authenticated;
alter table items enable row level security;
create policy fixture_read on items for select to authenticated using(exists(select 1 from tenant_memberships m where m.tenant_id=items.tenant_id and m.user_id=auth.uid()));
set role authenticated;
select set_config('fixture.user','11111111-1111-4111-8111-111111111111',false);
do $$
declare i record; a jsonb; m jsonb; selections text[]; result jsonb; denied boolean:=false;
begin
 select * into i from items;
 a:=i.attributes#>'{_smart_studio_images,auto}';m:=i.attributes#>'{_smart_studio_images,manual}';
 selections:=array[a->>'transparentUri',a->>'enhancedUri',m->>'transparentUri',m->>'enhancedUri'];
 result:=public.swish_listing_photo_eligibility(i.tenant_id,i.id,selections);
 if result->'rejected'<>'[]'::jsonb or result->>'item_id'<>i.id::text then raise exception 'Verified variants rejected: %',result; end if;
 if public.swish_listing_photo_allowed(i.media,i.attributes||jsonb_build_object('_rapid_photo_roles',jsonb_build_array(jsonb_build_object('original',i.media[1],'role','evidence'))),i.tenant_id,'coins',selections[1]) then raise exception 'Private packet derivative allowed';end if;
 if public.swish_listing_photo_allowed(i.media,i.attributes,i.tenant_id,'coins','https://fixture.invalid/forged.png') then raise exception 'Forged photo allowed';end if;
 begin perform public.swish_listing_photo_eligibility('77777777-7777-4777-8777-777777777777',i.id,selections);exception when others then denied:=true;end;
 if not denied then raise exception 'Foreign workspace allowed';end if;
end $$;
reset role;
