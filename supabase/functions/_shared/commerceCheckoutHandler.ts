import type { SupabaseClient,User } from 'https://esm.sh/@supabase/supabase-js@2.57.2';
import { commerceChecked as checked,type CommerceBody } from './commerceCore.ts';
import { commerceStripe,settleCommerceSession } from './commercePayments.ts';
export async function commerceCheckout(db:SupabaseClient,client:SupabaseClient,user:User,body:CommerceBody){
 const shop=checked(await db.from('swish_commerce_shops').select('*').eq('id',body.shopId).single());
 if(shop.payment_mode==='disabled'||!shop.published)throw new Error('Checkout is not activated for this shop');
 if(!Deno.env.get('SWISH_COMMERCE_WEBHOOK_SECRET'))throw new Error('Commerce signing secret is not configured; no checkout started');
 const stripe=commerceStripe(shop.payment_mode==='sandbox');
 if(shop.payment_mode==='live'&&shop.commercial_rules.vatTreatment==='requires_review')throw new Error('Approved VAT treatment required before live retail checkout');
 const callback=Deno.env.get('SWISH_COMMERCE_RETURN_URL');if(!callback||!/^https:\/\//.test(callback)||callback.includes('?')||callback.includes('#'))throw new Error('An approved plain HTTPS commerce return URL must be configured');
 const orderId=checked(await client.rpc('swish_commerce_reserve',{p_shop_id:body.shopId,p_request_key:body.requestKey,p_lines:body.lines}));
 const order=checked(await db.from('swish_commerce_orders').select('*').eq('id',orderId).eq('buyer_id',user.id).single());
 if(order.shop_id!==shop.id||order.sandbox!==(shop.payment_mode==='sandbox'))throw new Error('Existing checkout belongs to a different shop or payment mode; reconcile it first');
 if(order.stripe_session_id){const session=await stripe.checkout.sessions.retrieve(order.stripe_session_id);if(session.status==='open')return {orderId,url:session.url};const status=await settleCommerceSession(db,stripe,session.id,'reconcile:'+session.id+':'+session.status,'reconcile');return {orderId,status};}
 if(!['reserved','checkout_creating'].includes(order.status))throw new Error('Order is no longer eligible for checkout');
 const claim=checked(await db.from('swish_commerce_orders').update({status:'checkout_creating'}).eq('id',order.id).in('status',['reserved','checkout_creating']).select('id').maybeSingle());if(!claim)throw new Error('Order state changed; reconcile before retrying');
 const lines=checked(await db.from('swish_commerce_order_lines').select('*').eq('order_id',order.id).order('id'));
 const stripeLines=[];
 for(const line of lines){const product=await stripe.products.create({name:String(line.snapshot.title).slice(0,180)+' · delivery included',metadata:{swish_commerce_item:line.item_id}},{idempotencyKey:`commerce-product-${order.id}-${line.id}`});const price=await stripe.prices.create({product:product.id,currency:'gbp',unit_amount:line.price_pence+line.shipping_pence},{idempotencyKey:`commerce-price-${order.id}-${line.id}`});stripeLines.push({price:price.id,quantity:line.quantity});}
 // Every retried request has identical parameters, including ordering and expiry.
 const session=await stripe.checkout.sessions.create({mode:'payment',payment_method_types:['card'],customer_email:user.email,line_items:stripeLines,shipping_address_collection:{allowed_countries:['GB']},success_url:`${callback}?orderId=${order.id}`,cancel_url:`${callback}?orderId=${order.id}`,expires_at:Math.floor(Date.parse(order.created_at)/1000)+3600,metadata:{swish_commerce_order:order.id,buyer_id:user.id},payment_intent_data:{metadata:{swish_commerce_order:order.id}}},{idempotencyKey:`commerce-session-${order.id}`});
 const bound=checked(await db.from('swish_commerce_orders').update({stripe_session_id:session.id,status:'checkout',expires_at:new Date(session.expires_at*1000).toISOString()}).eq('id',order.id).eq('buyer_id',user.id).in('status',['checkout_creating','checkout']).select('id').maybeSingle());if(!bound)throw new Error('Payment session created; binding requires reconciliation. Retry this same basket, not another payment.');
 return {orderId,url:session.url};
}
export async function reconcileCommerceOrder(db:SupabaseClient,client:SupabaseClient,orderId:string){const order=checked(await client.from('swish_commerce_orders').select('*').eq('id',orderId).single());if(!order.stripe_session_id)return {status:order.status};const status=await settleCommerceSession(db,commerceStripe(order.sandbox),order.stripe_session_id,'reconcile:'+order.stripe_session_id+':terminal','reconcile');return {status};}
