-- Disposable PostgreSQL fixture. Never run against OnSpace or real inventory.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user',true),'')::uuid $$;
create table public.tenants(id uuid primary key);
create table public.user_profiles(id uuid primary key);
create table public.tenant_memberships(tenant_id uuid,user_id uuid);
create table public.items(
 id uuid primary key, tenant_id uuid, specialist_id text, status text, quantity integer, sold_at timestamptz,
 attributes jsonb, media text[], canonical_title text, country_of_origin text, denomination text, year_made text,
 ruler text, material text, weight_grams numeric, diameter_mm numeric, catalogue_number text, period text, mint text
);
create table public.listings(
 id uuid primary key, item_id uuid, tenant_id uuid, marketplace_id text, status text, ended_at timestamptz,
 publish_claim_id uuid, external_listing_id text, price numeric, title text, description text
);
create view public.swish_inventory_listing_rows as select * from public.listings;
create view public.swish_inventory_canonical_rows as select i.tenant_id,i.id item_id,
 case when i.sold_at is not null or i.status='sold' then 'sold'
      when exists(select 1 from public.listings l where l.item_id=i.id and l.status='active' and l.ended_at is null) then 'live'
      else 'stock' end inventory_tab,coalesce(i.quantity,1) quantity from public.items i;
create function public.swish_specialist_niche(text) returns text language sql immutable as $$ select $1 $$;
create function public.swish_owner_for_user(uuid) returns boolean language sql stable as $$ select $1='00000000-0000-0000-0000-000000000001'::uuid $$;
create function public.swish_is_platform_owner() returns boolean language sql stable as $$ select public.swish_owner_for_user(auth.uid()) $$;
insert into public.tenants values('10000000-0000-0000-0000-000000000001'),('10000000-0000-0000-0000-000000000002');
insert into public.user_profiles values('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into public.tenant_memberships values('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001');
insert into public.items(id,tenant_id,specialist_id,status,quantity,attributes,media,canonical_title,material)
 values('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','coins','active',1,
 '{"ebay_listing_media":["https://i.ebayimg.com/images/coin.jpg","https://i.ebayimg.com/images/packet.jpg","https://unsafe.example/photo.jpg"],"_rapid_photo_roles":[{"role":"evidence","original":"https://i.ebayimg.com/images/packet.jpg"}]}'::jsonb,
 array['https://i.ebayimg.com/images/coin.jpg','https://i.ebayimg.com/images/packet.jpg'],'Roman coin','Silver'),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','coins','active',1,'{}'::jsonb,array[]::text[],'Other tenant','Gold');
insert into public.listings(id,item_id,tenant_id,marketplace_id,status,external_listing_id,price,title,description)
 values('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','ebay','active','123456789012',495,'Roman coin','Silver denarius'),
 ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','ebay','active','123456789013',99,'Other tenant','Other tenant');
