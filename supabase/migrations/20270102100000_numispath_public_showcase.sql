-- Public NumisPath showcase: an opt-in projection of the existing coin inventory.
-- No checkout, pricing writes, listing publication, new backend or inventory duplication.
begin;
create table if not exists public.swish_numispath_showcase (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants(id) on delete cascade,
 item_id uuid not null unique references public.items(id) on delete cascade,
 source_listing_id uuid not null references public.listings(id) on delete cascade,
 owner_id uuid not null references public.user_profiles(id) on delete cascade,
 mode text not null check(mode in ('shop','premium','display')),
 selected_at timestamptz not null default now()
);
alter table public.swish_numispath_showcase enable row level security;
revoke all on public.swish_numispath_showcase from public,anon,authenticated;
create index if not exists swish_numispath_showcase_recent on public.swish_numispath_showcase(selected_at desc,id);

-- Existing buyer-selected images, or legacy eBay-hosted public images if no selection.
-- Never expose the full inventory media array, private evidence, masks or reference photos.
create or replace function public.swish_numispath_buyer_photos(p_item public.items)
returns jsonb language sql stable set search_path=pg_catalog,public as $$
 with evidence as (
   select r->>'original' as uri from jsonb_array_elements(
     case when jsonb_typeof((p_item).attributes->'_rapid_photo_roles')='array'
       then (p_item).attributes->'_rapid_photo_roles' else '[]'::jsonb end) r
   where r->>'role'='evidence'
 ), studio as (
   select v from jsonb_each(case when jsonb_typeof((p_item).attributes->'_smart_studio_images')='object'
     then (p_item).attributes->'_smart_studio_images' else '{}'::jsonb end) s(k,v)
 ), denied as (
   select uri from evidence
   union select v->>'maskUri' from studio
   union select v->>'transparentUri' from studio where v->>'originalUri' in(select uri from evidence)
   union select v->>'enhancedUri' from studio where v->>'originalUri' in(select uri from evidence)
   union select x.value from studio cross join lateral jsonb_each_text(case when jsonb_typeof(v->'variants')='object' then v->'variants' else '{}'::jsonb end) x where v->>'originalUri' in(select uri from evidence)
   union select value from jsonb_each_text(case when jsonb_typeof((p_item).attributes->'_coin_reference_images')='object' then (p_item).attributes->'_coin_reference_images' else '{}'::jsonb end)
 ), candidates as (
   select u, ord from jsonb_array_elements_text(
     case when jsonb_typeof((p_item).attributes->'ebay_listing_media')='array'
       then (p_item).attributes->'ebay_listing_media' else '[]'::jsonb end) with ordinality as a(u,ord)
   union all
   select u, ord from unnest(coalesce((p_item).media,array[]::text[])) with ordinality as a(u,ord)
   where jsonb_typeof((p_item).attributes->'ebay_listing_media') is distinct from 'array'
     and u like 'https://i.ebayimg.com/images/%'
 ), approved as (
   select u,min(ord) as ord from candidates
   where (u like 'https://i.ebayimg.com/images/%'
      or (u like 'https://iwgaqieyoahmcjfziwga.backend.onspace.ai/storage/v1/object/public/item-images/%'
        and (u=any(coalesce((p_item).media,array[]::text[])) or exists(
          select 1 from studio where v->>'originalUri'=any(coalesce((p_item).media,array[]::text[]))
            and v->>'status'='ready' and u in(v->>'transparentUri',v->>'enhancedUri')))))
     and u !~ '[?#[:space:]%]' and u !~* '/(references?|packets?|evidence|masks?)/'
     and not exists(select 1 from denied where denied.uri=u)
   group by u order by min(ord) limit 12
 )
 select coalesce(jsonb_agg(u order by ord),'[]'::jsonb) from approved;
$$;
revoke all on function public.swish_numispath_buyer_photos(public.items) from public,anon,authenticated;

-- Reuse canonical sold/order reconciliation and winning eBay observation.
create or replace function public.swish_numispath_can_buy(p_item uuid,p_tenant uuid,p_listing uuid)
returns boolean language sql stable set search_path=pg_catalog,public as $$
 select exists(
  select 1 from public.items i join public.swish_inventory_listing_rows l
    on l.item_id=i.id and l.tenant_id=i.tenant_id
  join public.swish_inventory_canonical_rows c on c.item_id=i.id and c.tenant_id=i.tenant_id
  where i.id=p_item and i.tenant_id=p_tenant and l.id=p_listing
    and c.inventory_tab='live' and coalesce(i.quantity,1)>0
    and lower(btrim(l.marketplace_id)) in ('ebay','ebay_gb')
    and lower(btrim(l.status)) in ('active','live') and l.ended_at is null
    and l.publish_claim_id is null and btrim(l.external_listing_id) ~ '^[0-9]{6,20}$'
    and l.price>0 and nullif(btrim(l.title),'') is not null
    and coalesce(i.attributes->>'_swish_ebay_sync_excluded','')<>btrim(l.external_listing_id)
    and not exists(select 1 from public.listings x where x.item_id=i.id and x.tenant_id=i.tenant_id
      and x.id<>l.id and (x.publish_claim_id is not null or (lower(btrim(x.marketplace_id)) in ('ebay','ebay_gb')
      and lower(btrim(x.status)) in ('active','live') and x.ended_at is null and x.external_listing_id is distinct from l.external_listing_id)))
 );
$$;
revoke all on function public.swish_numispath_can_buy(uuid,uuid,uuid) from public,anon,authenticated;

create or replace function public.swish_numispath_showcase_get(p_tenant_id uuid,p_item_id uuid,p_listing_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_mode text; v_source uuid;
begin
 if not coalesce(public.swish_is_platform_owner(),false) or not exists(
   select 1 from public.tenant_memberships where tenant_id=p_tenant_id and user_id=auth.uid())
   or not exists(select 1 from public.items i join public.listings l on l.item_id=i.id and l.tenant_id=i.tenant_id
     where i.id=p_item_id and i.tenant_id=p_tenant_id and l.id=p_listing_id
       and public.swish_specialist_niche(i.specialist_id)='coins' and lower(btrim(l.marketplace_id)) in ('ebay','ebay_gb'))
 then raise exception 'Verified owner and saved coin listing required' using errcode='42501'; end if;
 select mode,source_listing_id into v_mode,v_source from public.swish_numispath_showcase where item_id=p_item_id and tenant_id=p_tenant_id;
 return jsonb_build_object('mode',coalesce(v_mode,'hidden'),'sameListing',v_source is null or v_source=p_listing_id,
   'canBuy',public.swish_numispath_can_buy(p_item_id,p_tenant_id,p_listing_id));
end $$;
revoke all on function public.swish_numispath_showcase_get(uuid,uuid,uuid) from public,anon;
grant execute on function public.swish_numispath_showcase_get(uuid,uuid,uuid) to authenticated;

create or replace function public.swish_numispath_showcase_set(p_tenant_id uuid,p_item_id uuid,p_listing_id uuid,p_mode text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v jsonb;
begin
 if p_mode is null or p_mode not in ('hidden','shop','premium','display') then raise exception 'Invalid showcase mode'; end if;
 v:=public.swish_numispath_showcase_get(p_tenant_id,p_item_id,p_listing_id);
 -- The same lock order as the saved listing editor; recheck ownership and availability after locks.
 perform 1 from public.listings where id=p_listing_id and tenant_id=p_tenant_id and item_id=p_item_id for update;
 if not found then raise exception 'Listing changed; reload and try again';end if;
 perform 1 from public.items where id=p_item_id and tenant_id=p_tenant_id for update;
 if not found then raise exception 'Coin changed; reload and try again';end if;
 v:=public.swish_numispath_showcase_get(p_tenant_id,p_item_id,p_listing_id);
 if p_mode='hidden' then
   delete from public.swish_numispath_showcase where item_id=p_item_id and tenant_id=p_tenant_id;
 else
   if p_mode in ('shop','premium') and not coalesce((v->>'canBuy')::boolean,false)
     then raise exception 'An available, reconciled live eBay listing is required for a shop or premium coin';end if;
   if not exists(select 1 from public.swish_inventory_canonical_rows c where c.item_id=p_item_id and c.tenant_id=p_tenant_id
     and c.inventory_tab<>'sold' and c.quantity>0) then raise exception 'Sold or unavailable coins cannot be selected';end if;
   insert into public.swish_numispath_showcase(tenant_id,item_id,source_listing_id,owner_id,mode)
   values(p_tenant_id,p_item_id,p_listing_id,auth.uid(),p_mode)
   on conflict(item_id) do update set source_listing_id=excluded.source_listing_id,owner_id=excluded.owner_id,
     mode=excluded.mode,selected_at=now() where swish_numispath_showcase.tenant_id=excluded.tenant_id;
   if not found then raise exception 'Coin selection belongs to a different workspace';end if;
 end if;
 return public.swish_numispath_showcase_get(p_tenant_id,p_item_id,p_listing_id);
end $$;
revoke all on function public.swish_numispath_showcase_set(uuid,uuid,uuid,text) from public,anon;
grant execute on function public.swish_numispath_showcase_set(uuid,uuid,uuid,text) to authenticated;

-- Public read-only RPC. Whitelist public facts, never return inventory IDs, raw rows,
-- attributes, SKU, private notes, acquisition prices, contacts or evidence.
create or replace function public.swish_numispath_catalogue(p_id uuid default null,p_limit integer default 100,p_offset integer default 0)
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
 select coalesce(jsonb_agg(q.coin order by q.selected_at desc,q.id),'[]'::jsonb)
 from (
  select s.id,s.selected_at,jsonb_build_object(
     'id',s.id,'mode',s.mode,'title',coalesce(nullif(btrim(l.title),''),nullif(btrim(i.canonical_title),''),'Coin'),
     'description',left(coalesce(l.description,''),24000),
     'photos',public.swish_numispath_buyer_photos(i),
     'price',case when s.mode<>'display' then l.price else null end,
     'ebayItemNumber',case when s.mode<>'display' then btrim(l.external_listing_id) else null end,
     'listingType',case when s.mode<>'display' then i.attributes->'ebay_listing_options'->>'listingType' else null end,
     'country',i.country_of_origin,'denomination',i.denomination,'date',i.year_made,'ruler',i.ruler,
     'material',i.material,'weightGrams',i.weight_grams,'diameterMm',i.diameter_mm,
     'catalogueNumber',i.catalogue_number,'period',i.period,'mint',i.mint
  ) as coin
  from public.swish_numispath_showcase s
  join public.items i on i.id=s.item_id and i.tenant_id=s.tenant_id
  join public.listings l on l.id=s.source_listing_id and l.item_id=i.id and l.tenant_id=i.tenant_id
  join public.swish_inventory_canonical_rows c on c.item_id=i.id and c.tenant_id=i.tenant_id
  where (p_id is null or s.id=p_id)
    and public.swish_owner_for_user(s.owner_id)
    and exists(select 1 from public.tenant_memberships m where m.user_id=s.owner_id and m.tenant_id=s.tenant_id)
    and public.swish_specialist_niche(i.specialist_id)='coins'
    and lower(btrim(l.marketplace_id)) in ('ebay','ebay_gb')
    and c.inventory_tab<>'sold' and c.quantity>0
    and (s.mode='display' or public.swish_numispath_can_buy(i.id,i.tenant_id,l.id))
  order by s.selected_at desc,s.id
  limit greatest(1,least(coalesce(p_limit,100),100)) offset greatest(0,coalesce(p_offset,0))
 ) q;
$$;
revoke all on function public.swish_numispath_catalogue(uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.swish_numispath_catalogue(uuid,integer,integer) to anon,authenticated;
notify pgrst,'reload schema';
commit;
