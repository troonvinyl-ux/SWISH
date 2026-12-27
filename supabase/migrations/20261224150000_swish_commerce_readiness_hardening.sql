-- Additive command hardening. Only function definitions change; no stock or subscription backfill.
begin;
do $$ declare d text; marker text; begin
 d=pg_get_functiondef('public.swish_commerce_reserve(uuid,uuid,jsonb)'::regprocedure);
 marker='if found then return old.id;end if;';
 if position(marker in d)=0 then marker='if found then return old.id;end if;';end if;
 if position(marker in d)=0 then raise exception 'Unreviewed Commerce reservation definition';end if;
 d=replace(d,marker,$patch$
 if found then
 if old.shop_id is distinct from p_shop_id or
 (select jsonb_agg(jsonb_build_object('listingId',listing_id::text,'quantity',quantity) order by listing_id::text) from public.swish_commerce_order_lines where order_id=old.id) is distinct from
 (select jsonb_agg(jsonb_build_object('listingId',(x->>'listingId')::uuid::text,'quantity',(x->>'quantity')::integer) order by (x->>'listingId')::uuid::text) from jsonb_array_elements(p_lines) x)
 then raise exception 'Checkout key is already bound to another basket';end if;return old.id;end if;
 $patch$);
 execute d;
 d=pg_get_functiondef('public.swish_commerce_settle(text,text,text,uuid,boolean,integer,boolean,text,jsonb)'::regprocedure);
 -- Actual achieved prices are known; processing/shipping expenses and net profit are not yet reconciled.
 d=replace(d,'marketplace_id,sale_price,shipping_cost,net_revenue,profit,external_order_id','marketplace_id,sale_price,marketplace_fee,shipping_cost,net_revenue,profit,external_order_id');
 d=replace(d,'''swish_commerce'',l.quantity*l.price_pence/100.0,0,l.quantity*l.price_pence/100.0,null,o.id::text','''swish_commerce'',l.quantity*l.price_pence/100.0,null,null,null,null,o.id::text');
 d=replace(d,'buyer_address,status,sale_price,shipping_cost,net_revenue','buyer_address,status,sale_price,marketplace_fee,shipping_cost,net_revenue');
 d=replace(d,'''paid'',l.quantity*l.price_pence/100.0,0,l.quantity*l.price_pence/100.0','''paid'',l.quantity*l.price_pence/100.0,null,null,null');
 execute d;
end $$;
notify pgrst,'reload schema';
commit;
