-- Repair OnSpace storage.objects.created_at, which can be text rather than timestamptz.
-- Preserve ownership, immutable duplicates, per-hour quota and advisory locking.
begin;
create or replace function public.swish_edge_original_path_allowed(p_name text) returns boolean
language plpgsql security definer set search_path=pg_catalog,public as $$
declare tenant uuid;
begin
 if auth.uid() is null or split_part(p_name,'/',1)<>auth.uid()::text or split_part(p_name,'/',2)!~'^[0-9a-fA-F-]{36}$' then return false; end if;
 begin tenant:=split_part(p_name,'/',2)::uuid; exception when invalid_text_representation then return false; end;
 if not exists(select 1 from public.tenant_memberships where user_id=auth.uid() and tenant_id=tenant) then return false; end if;
 if not (public.swish_is_platform_owner() or public.swish_can_access_niche(tenant,'coins') or public.swish_collector_access(auth.uid(),tenant)) then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended('swish-edge-originals:'||auth.uid()::text,0));
 -- Immutable duplicates remain permitted; new originals are resource-bounded per hour.
 return exists(select 1 from storage.objects where bucket_id='swish-edge-originals' and name=p_name)
 or (select count(*)<60 from storage.objects where bucket_id='swish-edge-originals' and split_part(name,'/',1)=auth.uid()::text and created_at::timestamptz>now()-interval '1 hour');
end $$;
revoke all on function public.swish_edge_original_path_allowed(text) from public,anon;
grant execute on function public.swish_edge_original_path_allowed(text) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
