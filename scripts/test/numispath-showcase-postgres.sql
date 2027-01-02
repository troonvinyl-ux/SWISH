-- Execute only after fixture + release migration in a disposable database.
do $$ begin
 if has_table_privilege('anon','public.swish_numispath_showcase','SELECT') or has_table_privilege('authenticated','public.swish_numispath_showcase','INSERT') then raise exception 'Direct access leaked';end if;
 if has_function_privilege('anon','public.swish_numispath_showcase_set(uuid,uuid,uuid,text)','EXECUTE') then raise exception 'Anonymous write leaked';end if;
end $$;
set role anon;
do $$ begin if public.swish_numispath_catalogue() <> '[]'::jsonb then raise exception 'Not hidden by default';end if;end $$;
reset role;
set role authenticated;
select set_config('test.user','00000000-0000-0000-0000-000000000002',false);
do $$ begin
 begin
  perform public.swish_numispath_showcase_set('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','premium');
  raise exception 'Non-owner write succeeded';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('test.user','00000000-0000-0000-0000-000000000001',false);
do $$ declare v jsonb;begin
 begin
  perform public.swish_numispath_showcase_set('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002','premium');
  raise exception 'Cross-tenant write succeeded';
 exception when insufficient_privilege then null;end;
 v:=public.swish_numispath_showcase_set('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','premium');
 if v->>'mode' is distinct from 'premium' then raise exception 'Selection not persisted';end if;
end $$;
reset role;
set role anon;
do $$ declare v jsonb;begin
 v:=public.swish_numispath_catalogue();
 if jsonb_array_length(v)<>1 or v->0->>'mode' is distinct from 'premium' or v->0->>'ebayItemNumber' is distinct from '123456789012' or v->0->>'price' is distinct from '495' then raise exception 'Premium projection incorrect: %',v;end if;
 if v->0->'photos' is distinct from '["https://i.ebayimg.com/images/coin.jpg"]'::jsonb then raise exception 'Private or foreign photo leaked: %',v;end if;
 if (v->0) ?| array['tenant_id','item_id','owner_id','sku','attributes','cost','notes'] then raise exception 'Private fields leaked';end if;
end $$;
reset role;
update public.listings set status='ended', ended_at=now() where id='30000000-0000-0000-0000-000000000001';
set role anon;
do $$ begin if public.swish_numispath_catalogue() <> '[]'::jsonb then raise exception 'Ended coin remains purchasable';end if;end $$;
reset role;
set role authenticated;
select public.swish_numispath_showcase_set('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','display');
reset role;
set role anon;
do $$ declare v jsonb;begin
 v:=public.swish_numispath_catalogue();
 if jsonb_array_length(v)<>1 or v->0->>'mode' is distinct from 'display' or v->0->>'price' is not null or v->0->>'ebayItemNumber' is not null then raise exception 'Display mode leaks buy data: %',v;end if;
end $$;
reset role;
update public.items set sold_at=now() where id='20000000-0000-0000-0000-000000000001';
set role anon;
do $$ begin if public.swish_numispath_catalogue() <> '[]'::jsonb then raise exception 'Sold coin remains public';end if;end $$;
reset role;
set role authenticated;
select public.swish_numispath_showcase_set('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','hidden');
reset role;
do $$ begin if exists(select 1 from public.swish_numispath_showcase) then raise exception 'Hide did not remove selection';end if;end $$;
