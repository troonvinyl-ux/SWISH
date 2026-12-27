-- Shared stock reference reservation on the existing OnSpace database.
begin;
create table if not exists public.swish_coin_stock_refs (
 tenant_id uuid not null references public.tenants(id),
 capture_id uuid primary key,
 user_id uuid not null,
 code text not null check (code ~ '^[0-9]{4}$'),
 created_at timestamptz not null default now(),
 locked_at timestamptz,
 unique(tenant_id,code)
);
alter table public.swish_coin_stock_refs enable row level security;
revoke all on public.swish_coin_stock_refs from public,anon,authenticated;
grant select on public.swish_coin_stock_refs to service_role;
-- The same lock is taken by item writes and reservations. Existing legacy duplicates
-- are preserved, but no new four digit collision is allowed.
create or replace function public.swish_reserve_coin_stock_ref(p_tenant_id uuid,p_capture_id uuid,p_code text default null,p_lock boolean default false)
returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.swish_coin_stock_refs%rowtype; chosen text;
begin
 if auth.uid() is null or not coalesce(public.swish_can_access_niche(p_tenant_id,'coins'),false) then
  raise exception 'Verified coin workspace required' using errcode='42501';
 end if;
 if p_capture_id is null or (p_code is not null and p_code !~ '^[0-9]{4}$') then
  raise exception 'Enter exactly four digits' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text, 2917));
 select * into r from public.swish_coin_stock_refs where capture_id=p_capture_id;
 if found then
  if r.tenant_id<>p_tenant_id or r.user_id<>auth.uid() then raise exception 'Capture not owned' using errcode='42501';end if;
  if p_code is null or p_code=r.code then
   if p_lock then update public.swish_coin_stock_refs set locked_at=coalesce(locked_at,now()) where capture_id=p_capture_id;end if;
   return r.code;
  end if;
  if r.locked_at is not null then raise exception 'Packet reference is locked';end if;
 end if;
 if exists(select 1 from public.items where id=p_capture_id) then raise exception 'Saved coin reference cannot be changed';end if;
 select c into chosen from (
  select lpad(n::text,4,'0') c from generate_series(1,9999) n
  union all select '0000'
 ) candidates
 where (p_code is null or c=p_code)
 and not exists(select 1 from public.swish_coin_stock_refs s where s.tenant_id=p_tenant_id and s.code=c)
 and not exists(select 1 from public.items i where i.tenant_id=p_tenant_id and (i.sku=c or i.attributes->>'pack_code'=c))
 order by case when c='0000' then 10000 else c::integer end limit 1;
 if chosen is null then raise exception 'Stock reference already used or all four-digit references exhausted' using errcode='23505';end if;
 insert into public.swish_coin_stock_refs(tenant_id,capture_id,user_id,code,locked_at) values(p_tenant_id,p_capture_id,auth.uid(),chosen,case when p_lock then now() end)
 on conflict(capture_id) do update set code=excluded.code,locked_at=excluded.locked_at where swish_coin_stock_refs.tenant_id=excluded.tenant_id and swish_coin_stock_refs.user_id=excluded.user_id;
 if not found then raise exception 'Capture not owned' using errcode='42501';end if;
 return chosen;
end $$;
revoke all on function public.swish_reserve_coin_stock_ref(uuid,uuid,text,boolean) from public,anon;
grant execute on function public.swish_reserve_coin_stock_ref(uuid,uuid,text,boolean) to authenticated;

create or replace function public.swish_guard_coin_stock_ref() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.swish_coin_stock_refs%rowtype; c text;
begin
 if tg_op='UPDATE' and new.id=old.id and new.tenant_id=old.tenant_id and new.sku is not distinct from old.sku and new.attributes->>'pack_code' is not distinct from old.attributes->>'pack_code' then
  if old.attributes->>'_rapid_stock_reference'='true' then new.attributes=coalesce(new.attributes,'{}'::jsonb)||jsonb_build_object('_rapid_stock_reference',true);end if;
  return new;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(new.tenant_id::text,2917));
 select * into r from public.swish_coin_stock_refs where capture_id=new.id;
 if found then
  if r.tenant_id<>new.tenant_id or new.specialist_id<>'coins' then raise exception 'Reserved coin belongs to another workspace';end if;
  if tg_op='INSERT' then
   if auth.uid() is distinct from r.user_id or new.attributes->>'_rapid_capture_id' is distinct from new.id::text then raise exception 'Reserved capture not owned' using errcode='42501';end if;
   new.sku=r.code;
   new.attributes=coalesce(new.attributes,'{}'::jsonb)||jsonb_build_object('pack_code',r.code,'_rapid_stock_reference',true);
  elsif new.sku is distinct from r.code or new.attributes->>'pack_code' is distinct from r.code then
   raise exception 'Packet reference is permanent after capture';
  end if;
 end if;
 for c in select distinct code from unnest(array[new.sku,new.attributes->>'pack_code']) code where code ~ '^[0-9]{4}$' loop
  if exists(select 1 from public.swish_coin_stock_refs s where s.tenant_id=new.tenant_id and s.code=c and s.capture_id<>new.id)
   or exists(select 1 from public.items i where i.tenant_id=new.tenant_id and i.id<>new.id and (i.sku=c or i.attributes->>'pack_code'=c)) then
   raise exception 'Stock reference already used' using errcode='23505';
  end if;
 end loop;
 return new;
end $$;
revoke all on function public.swish_guard_coin_stock_ref() from public,anon,authenticated;
drop trigger if exists zz_coin_stock_ref on public.items;
create trigger zz_coin_stock_ref before insert or update of sku,attributes,tenant_id,id on public.items for each row execute function public.swish_guard_coin_stock_ref();

-- Packet originals are not item-images: no public URL and no buyer-facing media.
insert into storage.buckets(id,name,public,file_size_limit) values('swish-coin-private-evidence','swish-coin-private-evidence',false,20971520)
on conflict(id) do update set public=false;
create or replace function public.swish_can_read_coin_evidence(p_name text) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
 select auth.uid() is not null and exists(select 1 from public.swish_coin_stock_refs r
 where r.tenant_id::text=split_part(p_name,'/',1) and r.capture_id::text=split_part(p_name,'/',2)
 and public.swish_can_access_niche(r.tenant_id,'coins'))
$$;
revoke all on function public.swish_can_read_coin_evidence(text) from public,anon;
grant execute on function public.swish_can_read_coin_evidence(text) to authenticated;
create policy coin_evidence_read on storage.objects for select to authenticated using(bucket_id='swish-coin-private-evidence' and public.swish_can_read_coin_evidence(name));
create policy coin_evidence_insert on storage.objects for insert to authenticated with check(bucket_id='swish-coin-private-evidence' and public.swish_can_read_coin_evidence(name));
create policy coin_evidence_auth_guard on storage.objects as restrictive for all to authenticated using(bucket_id<>'swish-coin-private-evidence' or public.swish_can_read_coin_evidence(name)) with check(bucket_id<>'swish-coin-private-evidence' or public.swish_can_read_coin_evidence(name));
create policy coin_evidence_anon_guard on storage.objects as restrictive for all to anon using(bucket_id<>'swish-coin-private-evidence') with check(bucket_id<>'swish-coin-private-evidence');
create policy coin_evidence_no_overwrite on storage.objects as restrictive for update to authenticated using(bucket_id<>'swish-coin-private-evidence') with check(bucket_id<>'swish-coin-private-evidence');
create policy coin_evidence_no_delete on storage.objects as restrictive for delete to authenticated using(bucket_id<>'swish-coin-private-evidence');
commit;
