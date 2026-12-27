-- Add an optional first-party retail channel to a confirmed fixed-price eBay listing.
-- One canonical item, one buyer-facing listing source. Existing owner and checkout gates remain.
begin;
alter table public.swish_commerce_listings
 add column if not exists source_listing_id uuid references public.listings(id),
 add column if not exists source_snapshot jsonb;
create unique index if not exists commerce_saved_listing_link on public.swish_commerce_listings(source_listing_id) where source_listing_id is not null;

-- Authoritative copy of the exact saved listing; neither browser supplies sale text nor photos.
-- Explicitly require seller-selected photo URLs linked to the same physical item.
create or replace function public.swish_commerce_saved_listing_snapshot(p_listing uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare l public.listings%rowtype; i public.items%rowtype; photos jsonb; u text; p numeric; postage numeric;
begin
 select * into l from public.listings where id=p_listing;
 if not found or l.marketplace_id is distinct from 'ebay' or l.status not in ('active','live') or l.external_listing_id is null or btrim(l.external_listing_id)='' or l.publish_claim_id is not null then return null; end if;
 select * into i from public.items where id=l.item_id and tenant_id=l.tenant_id;
 if not found or coalesce(i.quantity,1)<>1 or i.sold_at is not null or i.status in ('sold','fulfilled','completed','held','disposed','scrapped','wholesaled','bundled') or coalesce(i.attributes->'ebay_listing_options'->>'listingType','')<>'FixedPriceItem' then return null;end if;
 p=l.price*100;postage=l.shipping_cost*100;
 if p is null or postage is null or p<1 or p>100000000 or postage<0 or postage>10000000 or p<>trunc(p) or postage<>trunc(postage) or nullif(btrim(l.title),'') is null or nullif(btrim(l.description),'') is null then return null;end if;
 photos=i.attributes->'ebay_listing_media';
 if jsonb_typeof(photos) is distinct from 'array' then return null;end if;
 if jsonb_array_length(photos) not between 1 and 12 or (select count(distinct v) from jsonb_array_elements_text(photos) v)<>jsonb_array_length(photos) then return null;end if;
 for u in select jsonb_array_elements_text(photos) loop
  -- Same existing storage origin, non-signed public image path; no arbitrary URL.
  if u not like 'https://iwgaqieyoahmcjfziwga.backend.onspace.ai/storage/v1/object/public/item-images/%' or u ~ '[?#]' then return null;end if;
  if not (u=any(coalesce(i.media,array[]::text[]))) and not exists(
   select 1 from jsonb_each(case when jsonb_typeof(i.attributes->'_smart_studio_images')='object' then i.attributes->'_smart_studio_images' else '{}'::jsonb end) as s(k,v)
    where s.v->>'originalUri'=any(coalesce(i.media,array[]::text[]))
      and s.v->>'status'='ready' and s.v->>'engineEndpoint'='swish-edge-remove-background'
      and s.v->>'productionVerified'='true' and s.v->'quality'->>'method'='pixelhoover'
      and s.v->'quality'->>'sourcePixelsOnly'='true'
      and s.v->'quality'->'checks'->>'sourceUnchanged'='true'
      and s.v->'quality'->'checks'->>'foregroundPresent'='true'
      and s.v->'quality'->'checks'->>'transparencyPresent'='true'
      and s.v->'quality'->'checks'->>'closeCrop'='true'
      and u in (s.v->>'transparentUri',s.v->>'enhancedUri')
  ) then return null;end if;
 end loop;
 return jsonb_build_object('title',l.title,'description',l.description,'photos',photos,'condition',coalesce(i.condition,''),'conditionNotes',coalesce(i.condition_notes,''),'identificationSource',i.identification_source,'identificationConfidence',i.identification_confidence,'pricePence',p::integer,'shippingPence',postage::integer,'attributes',jsonb_build_object('country',i.country_of_origin,'denomination',i.denomination,'date',i.year_made,'ruler',i.ruler,'material',i.material,'weightGrams',i.weight_grams,'diameterMm',i.diameter_mm,'catalogueNumber',i.catalogue_number));
end $$;
revoke all on function public.swish_commerce_saved_listing_snapshot(uuid) from public,anon,authenticated;

create or replace function public.swish_commerce_publish_saved_listing(p_shop_id uuid,p_listing_id uuid,p_expected_listing_updated_at timestamptz,p_expected_item_updated_at timestamptz,p_confirmed boolean)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.swish_commerce_shops%rowtype; l public.listings%rowtype; i public.items%rowtype; snapshot jsonb; v uuid;
begin
 if auth.uid() is null or not coalesce(public.swish_is_platform_owner(),false) or p_confirmed is distinct from true then raise exception 'Verified first-party shop owner and seller confirmation required';end if;
 -- Same lock order as the shared listing editor: listing, then physical item.
 select * into l from public.listings where id=p_listing_id for update;
 if not found then raise exception 'Saved eBay listing not found';end if;
 select * into i from public.items where id=l.item_id and tenant_id=l.tenant_id for update;
 if not found then raise exception 'Canonical stock unavailable';end if;
 select * into s from public.swish_commerce_shops where id=p_shop_id and tenant_id=i.tenant_id and published and features->>'retail'='true' for share;
 if not found or public.swish_specialist_niche(i.specialist_id) is distinct from s.niche_id or not exists(select 1 from public.tenant_memberships where user_id=auth.uid() and tenant_id=s.tenant_id) then raise exception 'Published shop, existing tenant membership and matching niche required';end if;
 if p_expected_listing_updated_at is null or p_expected_item_updated_at is null or p_expected_listing_updated_at is distinct from l.updated_at or p_expected_item_updated_at is distinct from i.updated_at then raise exception 'Listing or item changed; review the latest saved listing first';end if;
 if public.swish_commerce_available(i.id)<1 or exists(select 1 from public.listings where item_id=i.id and publish_claim_id is not null) or exists(select 1 from public.listings where item_id=i.id and marketplace_id='ebay' and status in ('active','live') and id<>l.id) then raise exception 'Stock unavailable or eBay listing state requires review';end if;
 snapshot=public.swish_commerce_saved_listing_snapshot(l.id);
 if snapshot is null then raise exception 'A confirmed fixed-price eBay listing with reviewed photos, delivery and one available physical item is required';end if;
 insert into public.swish_commerce_listings(shop_id,tenant_id,item_id,user_id,niche_id,price_pence,shipping_pence,status,condition_confirmed,legal_confirmed,source_listing_id,source_snapshot)
 values(s.id,s.tenant_id,i.id,auth.uid(),s.niche_id,(snapshot->>'pricePence')::integer,(snapshot->>'shippingPence')::integer,'published',true,true,l.id,snapshot)
 on conflict(item_id) do update set price_pence=excluded.price_pence,shipping_pence=excluded.shipping_pence,status='published',condition_confirmed=true,legal_confirmed=true,source_listing_id=excluded.source_listing_id,source_snapshot=excluded.source_snapshot where swish_commerce_listings.shop_id=s.id returning id into v;
 if v is null then raise exception 'Item already linked to another shop';end if;
 insert into public.audit_events(tenant_id,user_id,entity_type,entity_id,action,after_state) values(s.tenant_id,auth.uid(),'commerce_listing',v::text,'publish_saved_listing',jsonb_build_object('itemId',i.id,'sourceListingId',l.id,'pricePence',snapshot->>'pricePence'));return v;
end $$;
revoke all on function public.swish_commerce_publish_saved_listing(uuid,uuid,timestamptz,timestamptz,boolean) from public,anon;
grant execute on function public.swish_commerce_publish_saved_listing(uuid,uuid,timestamptz,timestamptz,boolean) to authenticated;

-- An old owner publish request cannot alter the cross-listed price independently.
create or replace function public.swish_commerce_link_guard() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if new.source_listing_id is not null and new.status='published' then
  if new.source_snapshot is null or new.source_snapshot is distinct from public.swish_commerce_saved_listing_snapshot(new.source_listing_id) or (new.source_snapshot->>'pricePence')::integer is distinct from new.price_pence or (new.source_snapshot->>'shippingPence')::integer is distinct from new.shipping_pence then raise exception 'Cross-listed retail content changed; publish again from the shared listing editor';end if;
 end if;return new;
end $$;
drop trigger if exists commerce_link_guard on public.swish_commerce_listings;
create trigger commerce_link_guard before insert or update on public.swish_commerce_listings for each row execute function public.swish_commerce_link_guard();
revoke all on function public.swish_commerce_link_guard() from public,anon,authenticated;

-- Changes to actual content or availability remove the old offer; do not silently repost.
create or replace function public.swish_commerce_link_changed() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare item uuid;
begin
 if tg_table_name='listings' then item=new.item_id;else item=new.id;end if;
 update public.swish_commerce_listings c set status='review_required'
 where c.item_id=item and c.source_listing_id is not null and c.status='published'
 and public.swish_commerce_saved_listing_snapshot(c.source_listing_id) is distinct from c.source_snapshot;
 return new;
end $$;
drop trigger if exists commerce_link_listing_changed on public.listings;
create trigger commerce_link_listing_changed after update on public.listings for each row execute function public.swish_commerce_link_changed();
drop trigger if exists commerce_link_item_changed on public.items;
create trigger commerce_link_item_changed after update on public.items for each row execute function public.swish_commerce_link_changed();
revoke all on function public.swish_commerce_link_changed() from public,anon,authenticated;

-- Existing checkout reservation and catalogue already use this helper.
create or replace function public.swish_commerce_public_item(p_item_id uuid) returns jsonb language sql security definer set search_path=pg_catalog,public as $$
 select coalesce((select c.source_snapshot from public.swish_commerce_listings c where c.item_id=i.id and c.status='published' and c.source_listing_id is not null),
 jsonb_build_object('title',coalesce(i.attributes->'_sale_content'->>'title',i.canonical_title),'description',coalesce(i.attributes->'_sale_content'->>'description',i.description,''),'photos',i.media,'condition',i.condition,'conditionNotes',i.condition_notes,'identificationSource',i.identification_source,'identificationConfidence',i.identification_confidence,'attributes',jsonb_build_object('country',i.country_of_origin,'denomination',i.denomination,'date',i.year_made,'ruler',i.ruler,'material',i.material,'manufacturer',i.manufacturer,'weightGrams',i.weight_grams,'diameterMm',i.diameter_mm,'catalogueNumber',i.catalogue_number,'period',i.period,'mint',i.mint))) from public.items i where i.id=p_item_id;
$$;
revoke all on function public.swish_commerce_public_item(uuid) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
