-- SWISH Commerce milestone 1: additive tables, private stock reservations and scoped commands.
-- No existing stock, subscriptions, scanner or NumisEdge settings are rewritten.
begin;
create table if not exists public.swish_commerce_shops (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id),
 niche_id text not null, name text not null, published boolean not null default false,
 payment_mode text not null default 'disabled' check(payment_mode in ('disabled','sandbox','live')),
 terms_url text, return_policy text not null default '', shipping_policy text not null default '',
 currency text not null default 'GBP' check(currency='GBP'), country text not null default 'GB' check(country='GB'),
 features jsonb not null default '{"retail":true,"acquisition":true,"marketplace":false,"wanted":false,"consignment":false,"exchanges":false}',
 commercial_rules jsonb not null default '{"freeCommissionBps":800,"premiumCommissionBps":400,"listingFeePence":0,"processingBps":0,"processingFixedPence":0,"minimumCommissionPence":0,"vatTreatment":"requires_review"}',
 created_at timestamptz not null default now(), unique(tenant_id,niche_id)
);
create table if not exists public.swish_commerce_listings (
 id uuid primary key default gen_random_uuid(), shop_id uuid not null references public.swish_commerce_shops(id),
 tenant_id uuid not null references public.tenants(id), item_id uuid not null references public.items(id),
 user_id uuid not null references public.user_profiles(id), niche_id text not null,
 price_pence integer not null check(price_pence between 1 and 100000000), shipping_pence integer not null check(shipping_pence between 0 and 10000000),
 status text not null default 'draft' check(status in ('draft','published','withdrawn','sold','review_required')),
 condition_confirmed boolean not null default false, legal_confirmed boolean not null default false,
 created_at timestamptz not null default now(), unique(item_id)
);
create table if not exists public.swish_commerce_orders (
 id uuid primary key default gen_random_uuid(), buyer_id uuid not null references public.user_profiles(id),
 shop_id uuid not null references public.swish_commerce_shops(id), tenant_id uuid not null references public.tenants(id), niche_id text not null,
 request_key uuid not null, status text not null default 'reserved' check(status in ('reserved','checkout_creating','checkout','paid','expired','cancelled','refund_review','refunded','conflict')),
 total_pence integer not null check(total_pence>0), currency text not null default 'GBP', sandbox boolean not null,
 expires_at timestamptz not null, stripe_session_id text unique, payment_intent_id text unique,
 shipping_address jsonb not null default '{}', tracking_number text, carrier text, dispatched_at timestamptz,
 refund_pence integer not null default 0, paid_at timestamptz, created_at timestamptz not null default now(), unique(buyer_id,request_key)
);
create table if not exists public.swish_commerce_order_lines (
 id uuid primary key default gen_random_uuid(), order_id uuid not null references public.swish_commerce_orders(id),
 listing_id uuid not null references public.swish_commerce_listings(id), item_id uuid not null references public.items(id),
 quantity integer not null check(quantity between 1 and 100), price_pence integer not null, shipping_pence integer not null,
 snapshot jsonb not null, fulfilment_order_id uuid references public.orders(id), sale_id uuid references public.sales(id), unique(order_id,item_id)
);
create table if not exists public.swish_commerce_reservations (
 order_id uuid not null references public.swish_commerce_orders(id), item_id uuid not null references public.items(id),
 quantity integer not null check(quantity>0), status text not null default 'reserved' check(status in ('reserved','consumed','released')),
 primary key(order_id,item_id)
);
create table if not exists public.swish_commerce_payment_events (
 event_id text primary key, order_id uuid references public.swish_commerce_orders(id), event_type text not null,
 amount_pence integer, livemode boolean not null, created_at timestamptz not null default now()
);
create table if not exists public.swish_commerce_channel_jobs (
 id uuid primary key default gen_random_uuid(), order_id uuid not null references public.swish_commerce_orders(id),
 listing_id uuid not null references public.listings(id), tenant_id uuid not null references public.tenants(id),
 niche_id text not null, user_id uuid not null references public.user_profiles(id),
 action text not null default 'withdraw', status text not null default 'pending' check(status in ('pending','running','confirmed','conflict','retry')),
 attempts integer not null default 0, lease_until timestamptz, error text, created_at timestamptz not null default now(), unique(order_id,listing_id)
);
create table if not exists public.swish_commerce_enquiries (
 id uuid primary key default gen_random_uuid(), shop_id uuid not null references public.swish_commerce_shops(id),
 name text not null, email text not null, description text not null, location text not null, collection_size text not null,
 preferred_method text not null check(preferred_method in ('purchase','consignment','self_sell')),
 status text not null default 'new' check(status in ('new','reviewing','valuation','offer_issued','accepted','received','purchased','consigned','closed')),
 photo_paths text[] not null default '{}', ip_hash text not null, consent_at timestamptz not null,
 admin_notes text not null default '', created_at timestamptz not null default now()
);
create index if not exists swish_commerce_reservation_item on public.swish_commerce_reservations(item_id,status);
create index if not exists swish_commerce_orders_scope on public.swish_commerce_orders(shop_id,created_at desc);
create index if not exists swish_commerce_enquiry_rate on public.swish_commerce_enquiries(ip_hash,created_at);
create index if not exists swish_commerce_channel_pending on public.swish_commerce_channel_jobs(status,lease_until);

-- No browser role can directly mutate financial, reservation or provider evidence rows.
do $$ declare t text; begin
 foreach t in array array['swish_commerce_shops','swish_commerce_listings','swish_commerce_orders','swish_commerce_order_lines','swish_commerce_reservations','swish_commerce_payment_events','swish_commerce_channel_jobs','swish_commerce_enquiries'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon,authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 end loop;
end $$;
-- Financial/enquiry reads are owner-only; buyers read only their own order, never another buyer's address.
create policy authenticated_select_commerce_orders on public.swish_commerce_orders for select to authenticated using(buyer_id=auth.uid() or public.swish_is_platform_owner());
create policy authenticated_select_commerce_lines on public.swish_commerce_order_lines for select to authenticated using(exists(select 1 from public.swish_commerce_orders o where o.id=order_id));
grant select on public.swish_commerce_orders,public.swish_commerce_order_lines to authenticated;

-- These helpers are internal. Public shop reads use a bounded, explicitly whitelisted projection.
create or replace function public.swish_commerce_available(p_item_id uuid) returns integer language sql security definer set search_path=pg_catalog,public as $$
 select case when i.status in ('sold','fulfilled','completed','held','disposed','scrapped','wholesaled','bundled') or i.sold_at is not null then 0 else greatest(0,coalesce(i.quantity,1)-coalesce((select sum(r.quantity) from public.swish_commerce_reservations r join public.swish_commerce_orders o on o.id=r.order_id where r.item_id=i.id and (r.status='consumed' or (r.status='reserved' and (o.status in ('checkout_creating','checkout') or o.expires_at>now())))),0)::integer) end from public.items i where i.id=p_item_id;
$$;
create or replace function public.swish_commerce_public_item(p_item_id uuid) returns jsonb language sql security definer set search_path=pg_catalog,public as $$
 select jsonb_build_object('title',coalesce(i.attributes->'_sale_content'->>'title',i.canonical_title),'description',coalesce(i.attributes->'_sale_content'->>'description',i.description,''),'photos',i.media,'condition',i.condition,'conditionNotes',i.condition_notes,'identificationSource',i.identification_source,'identificationConfidence',i.identification_confidence,'attributes',jsonb_build_object('country',i.country_of_origin,'denomination',i.denomination,'date',i.year_made,'ruler',i.ruler,'material',i.material,'manufacturer',i.manufacturer,'weightGrams',i.weight_grams,'diameterMm',i.diameter_mm,'catalogueNumber',i.catalogue_number,'period',i.period,'mint',i.mint)) from public.items i where i.id=p_item_id;
$$;
revoke all on function public.swish_commerce_available(uuid),public.swish_commerce_public_item(uuid) from public,anon,authenticated;

create or replace function public.swish_commerce_catalogue(p_niche_id text,p_shop_id uuid default null) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
 begin return jsonb_build_object('shops',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'niche_id',s.niche_id,'payment_mode',s.payment_mode,'terms_url',s.terms_url,'return_policy',s.return_policy,'shipping_policy',s.shipping_policy,'features',s.features)) from public.swish_commerce_shops s where s.published and s.niche_id=p_niche_id and (p_shop_id is null or s.id=p_shop_id)),'[]'::jsonb),'listings',coalesce((select jsonb_agg(x) from (select l.id,l.shop_id,l.niche_id,l.price_pence,l.shipping_pence,public.swish_commerce_available(l.item_id) as available,public.swish_commerce_public_item(l.item_id) as item,'first_party' as seller_type,s.name as seller_name from public.swish_commerce_listings l join public.swish_commerce_shops s on s.id=l.shop_id join public.items i on i.id=l.item_id and i.tenant_id=l.tenant_id where s.published and l.status='published' and l.niche_id=p_niche_id and s.niche_id=l.niche_id and public.swish_specialist_niche(i.specialist_id)=l.niche_id and (p_shop_id is null or s.id=p_shop_id) and public.swish_commerce_available(i.id)>0 order by l.created_at desc limit 200) x),'[]'::jsonb)); end;
$$;
revoke all on function public.swish_commerce_catalogue(text,uuid) from public;
grant execute on function public.swish_commerce_catalogue(text,uuid) to anon,authenticated,service_role;

-- Owner-only publish command: reuses the physical item, never copies private attributes or creates stock.
create or replace function public.swish_commerce_publish(p_shop_id uuid,p_item_id uuid,p_price_pence integer,p_shipping_pence integer,p_confirmed boolean) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
 declare s public.swish_commerce_shops%rowtype; i public.items%rowtype; v uuid;
 begin
 if not coalesce(public.swish_is_platform_owner(),false) then raise exception 'Platform owner required'; end if;
 select * into s from public.swish_commerce_shops where id=p_shop_id for share;
 if not found then raise exception 'Shop not found';end if;
 select * into i from public.items where id=p_item_id and tenant_id=s.tenant_id for update;
 if not found or public.swish_specialist_niche(i.specialist_id) is distinct from s.niche_id then raise exception 'Canonical item and shop niche must match';end if;
 if not exists(select 1 from public.tenant_memberships where user_id=auth.uid() and tenant_id=s.tenant_id) then raise exception 'Existing inventory membership required';end if;
 if p_confirmed is distinct from true or coalesce(array_length(i.media,1),0)=0 or public.swish_commerce_available(i.id)<1 or p_price_pence is null or p_shipping_pence is null then raise exception 'Confirm photographs, condition, legal eligibility, price and shipping';end if;
 if exists(select 1 from public.listings where item_id=i.id and publish_claim_id is not null) then raise exception 'Resolve pending eBay publication first';end if;
 if coalesce(i.quantity,1)>1 and exists(select 1 from public.listings where item_id=i.id and marketplace_id='ebay' and status in('active','live')) then raise exception 'Multi-unit eBay stock requires quantity reconciliation before retail publication';end if;
 insert into public.swish_commerce_listings(shop_id,tenant_id,item_id,user_id,niche_id,price_pence,shipping_pence,status,condition_confirmed,legal_confirmed) values(s.id,s.tenant_id,i.id,auth.uid(),s.niche_id,p_price_pence,p_shipping_pence,'published',true,true)
 on conflict(item_id) do update set price_pence=excluded.price_pence,shipping_pence=excluded.shipping_pence,status='published',condition_confirmed=true,legal_confirmed=true where swish_commerce_listings.shop_id=s.id returning id into v;
 if v is null then raise exception 'Item already linked to another shop';end if;
 insert into public.audit_events(tenant_id,user_id,entity_type,entity_id,action,after_state) values(s.tenant_id,auth.uid(),'commerce_listing',v::text,'publish',jsonb_build_object('itemId',i.id,'pricePence',p_price_pence));return v;
 end;
$$;
revoke all on function public.swish_commerce_publish(uuid,uuid,integer,integer,boolean) from public,anon;
grant execute on function public.swish_commerce_publish(uuid,uuid,integer,integer,boolean) to authenticated;

-- Row locks are acquired in canonical item order, not basket order. Same request retries return same order.
create or replace function public.swish_commerce_reserve(p_shop_id uuid,p_request_key uuid,p_lines jsonb) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
 declare s public.swish_commerce_shops%rowtype; l record; v uuid; total bigint:=0; n integer; q integer; old public.swish_commerce_orders%rowtype;
 begin
 if auth.uid() is null or p_request_key is null then raise exception 'Sign in before purchasing';end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||p_request_key::text,0));
 select * into old from public.swish_commerce_orders where buyer_id=auth.uid() and request_key=p_request_key;
 if found then return old.id;end if;
 if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 10 then raise exception 'Use 1–10 distinct basket items';end if;
 select * into s from public.swish_commerce_shops where id=p_shop_id and published for share;
 if not found or s.payment_mode='disabled' or s.terms_url is null or s.return_policy='' or s.shipping_policy='' then raise exception 'Checkout is not activated for this shop';end if;
 select count(distinct x->>'listingId') into n from jsonb_array_elements(p_lines) x;
 if n<>jsonb_array_length(p_lines) then raise exception 'Duplicate basket lines';end if;
 perform i.id from public.items i join public.swish_commerce_listings c on c.item_id=i.id where c.id in(select (x->>'listingId')::uuid from jsonb_array_elements(p_lines) x) order by i.id for update of i;
 for l in select c.*,x->>'quantity' as requested_quantity from jsonb_array_elements(p_lines) x join public.swish_commerce_listings c on c.id=(x->>'listingId')::uuid order by c.item_id loop
 q=l.requested_quantity::integer;
 if q is null or q not between 1 and 100 or l.shop_id<>s.id or l.niche_id<>s.niche_id or l.status<>'published' or l.user_id=auth.uid() or public.swish_commerce_available(l.item_id)<q then raise exception 'Stock or basket eligibility changed';end if;
 total=total+q*(l.price_pence::bigint+l.shipping_pence);end loop;
 get diagnostics n=row_count;
 if (select count(*) from public.swish_commerce_listings where id in(select(x->>'listingId')::uuid from jsonb_array_elements(p_lines) x))<>jsonb_array_length(p_lines) or total<1 or total>100000000 then raise exception 'Invalid basket';end if;
 insert into public.swish_commerce_orders(buyer_id,shop_id,tenant_id,niche_id,request_key,total_pence,sandbox,expires_at) values(auth.uid(),s.id,s.tenant_id,s.niche_id,p_request_key,total,s.payment_mode='sandbox',now()+interval '35 minutes') returning id into v;
 for l in select c.*, (x->>'quantity')::integer as q from jsonb_array_elements(p_lines) x join public.swish_commerce_listings c on c.id=(x->>'listingId')::uuid loop
 insert into public.swish_commerce_order_lines(order_id,listing_id,item_id,quantity,price_pence,shipping_pence,snapshot) values(v,l.id,l.item_id,l.q,l.price_pence,l.shipping_pence,public.swish_commerce_public_item(l.item_id));
 insert into public.swish_commerce_reservations(order_id,item_id,quantity) values(v,l.item_id,l.q);end loop;return v;
 end;
$$;
revoke all on function public.swish_commerce_reserve(uuid,uuid,jsonb) from public,anon;
grant execute on function public.swish_commerce_reserve(uuid,uuid,jsonb) to authenticated;

-- Signature-verified provider events only. Event insert and stock/ledger changes commit atomically.
create or replace function public.swish_commerce_settle(p_event_id text,p_event_type text,p_session_id text,p_order_id uuid,p_paid boolean,p_amount integer,p_livemode boolean,p_intent text,p_address jsonb) returns text language plpgsql security definer set search_path=pg_catalog,public as $$
 declare o public.swish_commerce_orders%rowtype; l record; i public.items%rowtype; conflict_found boolean:=false; f uuid; sale uuid;
 begin
 if auth.role() is distinct from 'service_role' then raise exception 'Verified payment worker required';end if;
 if exists(select 1 from public.swish_commerce_payment_events where event_id=p_event_id) then return 'duplicate';end if;
 select * into o from public.swish_commerce_orders where id=p_order_id for update;
 if not found or o.stripe_session_id is distinct from p_session_id or o.sandbox=p_livemode then raise exception 'Payment order binding mismatch';end if;
 if p_paid and (p_amount is distinct from o.total_pence or p_intent is null) then raise exception 'Payment amount mismatch';end if;
 insert into public.swish_commerce_payment_events(event_id,order_id,event_type,amount_pence,livemode) values(p_event_id,o.id,p_event_type,p_amount,p_livemode) on conflict do nothing;
 if not found then return 'duplicate';end if;
 if not p_paid then
 if o.status not in('paid','conflict','refund_review','refunded') then update public.swish_commerce_orders set status='expired' where id=o.id;update public.swish_commerce_reservations set status='released' where order_id=o.id;end if;return 'expired';end if;
 if o.status in('paid','conflict','refund_review','refunded') then return o.status;end if;
 perform i2.id from public.items i2 join public.swish_commerce_order_lines ll on ll.item_id=i2.id where ll.order_id=o.id order by i2.id for update of i2;
 for l in select * from public.swish_commerce_order_lines where order_id=o.id loop
 select * into i from public.items where id=l.item_id;
 if i.status in('sold','fulfilled','completed','held','disposed','scrapped','bundled','wholesaled') or i.sold_at is not null or coalesce(i.quantity,1)<l.quantity+coalesce((select sum(quantity) from public.swish_commerce_reservations where item_id=i.id and status='consumed'),0) then conflict_found=true;end if;
 end loop;
 update public.swish_commerce_orders set status=case when conflict_found then 'conflict' else 'paid' end,payment_intent_id=p_intent,shipping_address=coalesce(p_address,'{}'),paid_at=now() where id=o.id;
 if conflict_found then
 update public.swish_commerce_listings set status='review_required' where item_id in(select item_id from public.swish_commerce_order_lines where order_id=o.id);
 insert into public.exceptions(tenant_id,exception_type,severity,title,detail,entity_type,entity_id) values(o.tenant_id,'simultaneous_sale','high','Urgent: paid order conflicts with stock','Resolve stock and refund using verified payment evidence. Do not dispatch twice.','commerce_order',o.id::text);return 'conflict';end if;
 update public.swish_commerce_reservations set status=case when o.sandbox then 'released' else 'consumed' end where order_id=o.id;
 -- Sandbox evidence never changes production stock or eBay channels. It still locks test stock until refund/cleanup review.
 if not o.sandbox then
 for l in select * from public.swish_commerce_order_lines where order_id=o.id loop
 select * into i from public.items where id=l.item_id;
 insert into public.sales(item_id,tenant_id,marketplace_id,sale_price,shipping_cost,net_revenue,profit,external_order_id,niche_id,specialist_id) values(i.id,o.tenant_id,'swish_commerce',l.quantity*l.price_pence/100.0,0,l.quantity*l.price_pence/100.0,null,o.id::text,o.niche_id,i.specialist_id) returning id into sale;
 insert into public.orders(tenant_id,item_id,sale_id,marketplace_id,external_order_id,buyer_address,status,sale_price,shipping_cost,net_revenue) values(o.tenant_id,i.id,sale,'swish_commerce',o.id::text,coalesce(p_address,'{}'),'paid',l.quantity*l.price_pence/100.0,0,l.quantity*l.price_pence/100.0) returning id into f;
 update public.swish_commerce_order_lines set fulfilment_order_id=f,sale_id=sale where id=l.id;
 if coalesce((select sum(quantity) from public.swish_commerce_reservations where item_id=i.id and status='consumed'),0)>=coalesce(i.quantity,1) then
 perform public.swish_transition_item(o.tenant_id,i.id,'sold','Verified SWISH Commerce payment',l.quantity*l.price_pence/100.0,now(),'swish_commerce');
 update public.swish_commerce_listings set status='sold' where item_id=i.id;
 insert into public.swish_commerce_channel_jobs(order_id,listing_id,tenant_id,niche_id,user_id) select o.id,e.id,o.tenant_id,o.niche_id,e.ebay_member_id from public.listings e where e.item_id=i.id and e.marketplace_id='ebay' and e.status in('active','live') and e.ebay_member_id is not null on conflict do nothing;
 else
 insert into public.exceptions(tenant_id,exception_type,severity,title,detail,entity_type,entity_id) values(o.tenant_id,'channel_quantity_review','high','Review eBay quantity after retail sale','Multi-unit stock requires external quantity reconciliation before further selling.','item',i.id::text);
 end if;
 insert into public.commercial_events(tenant_id,event_type,entity_type,entity_id,data) values(o.tenant_id,'commerce_achieved_sale','item',i.id::text,jsonb_build_object('orderId',o.id,'quantity',l.quantity,'achievedPricePence',l.price_pence,'shippingChargedPence',l.shipping_pence,'feesKnown',false));
 end loop;end if;return 'paid';
 end;
$$;
revoke all on function public.swish_commerce_settle(text,text,text,uuid,boolean,integer,boolean,text,jsonb) from public,anon,authenticated;
grant execute on function public.swish_commerce_settle(text,text,text,uuid,boolean,integer,boolean,text,jsonb) to service_role;

-- Existing eBay sync writes are preserved; sold canonical stock becomes unavailable to every internal checkout.
create or replace function public.swish_commerce_stock_observed() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
 begin
 if new.status in('sold','fulfilled','completed','disposed','held','scrapped','wholesaled','bundled') or new.sold_at is not null then
 update public.swish_commerce_listings set status='withdrawn' where item_id=new.id and status='published';
 end if;return new;end;
$$;
create trigger commerce_stock_observed after update of status,sold_at,quantity on public.items for each row execute function public.swish_commerce_stock_observed();
revoke all on function public.swish_commerce_stock_observed() from public,anon,authenticated;

-- Public enquiries use a bounded server command with an IP bucket; no anon table writes or contact reads.
create or replace function public.swish_commerce_enquire(p_shop_id uuid,p_input jsonb,p_ip_hash text) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
 declare v uuid;
 begin
 if auth.role() is distinct from 'service_role' then raise exception 'Public enquiry gateway required';end if;
 if p_ip_hash is null or length(p_ip_hash)<>64 or p_input->>'consent' is distinct from 'true' then raise exception 'Consent required';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_ip_hash,0));
 if (select count(*) from public.swish_commerce_enquiries where ip_hash=p_ip_hash and created_at>now()-interval '1 hour')>=3 then raise exception 'Enquiry limit reached. Retry later.';end if;
 if not exists(select 1 from public.swish_commerce_shops where id=p_shop_id and published and features->>'acquisition'='true') then raise exception 'Collection enquiries not activated';end if;
 if length(coalesce(p_input->>'name','')) not between 2 and 120 or length(coalesce(p_input->>'email','')) not between 5 and 254 or length(coalesce(p_input->>'description','')) not between 10 and 6000 or length(coalesce(p_input->>'location','')) not between 2 and 200 then raise exception 'Complete the enquiry details';end if;
 insert into public.swish_commerce_enquiries(shop_id,name,email,description,location,collection_size,preferred_method,ip_hash,consent_at) values(p_shop_id,p_input->>'name',p_input->>'email',p_input->>'description',p_input->>'location',left(coalesce(p_input->>'collectionSize',''),100),p_input->>'method',p_ip_hash,now()) returning id into v;return v;
 end;
$$;
revoke all on function public.swish_commerce_enquire(uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.swish_commerce_enquire(uuid,jsonb,text) to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('swish-commerce-enquiries','swish-commerce-enquiries',false,5242880,array['image/jpeg','image/png','image/webp']) on conflict(id) do nothing;
-- No public bucket policies: only the verified service gateway may upload/sign enquiry photos.
notify pgrst,'reload schema';
commit;
