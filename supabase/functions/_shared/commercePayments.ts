import Stripe from 'https://esm.sh/stripe@18.5.0';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.57.2';
export function commerceStripe(sandbox:boolean){const key=Deno.env.get('STRIPE_SECRET_KEY')??'';if(!key)throw new Error('Stripe secret is not configured');if(sandbox&&!key.startsWith('sk_test_'))throw new Error('Sandbox requires a Stripe test-mode secret; subscription credentials have not been changed');if(!sandbox&&(Deno.env.get('SWISH_COMMERCE_LIVE_APPROVED')!=='true'||!key.startsWith('sk_live_')))throw new Error('Live commerce payments are not approved');return new Stripe(key,{apiVersion:'2025-08-27.basil'});}
export async function settleCommerceSession(db:SupabaseClient,stripe:Stripe,sessionId:string,eventId:string,eventType:string){
 const s=await stripe.checkout.sessions.retrieve(sessionId);
 if(s.mode!=='payment'||s.currency!=='gbp'||!s.metadata?.swish_commerce_order)throw new Error('Not a SWISH Commerce payment');
 if(s.payment_status!=='paid'&&s.status!=='expired')return 'pending';
 const result=await db.rpc('swish_commerce_settle',{p_event_id:eventId,p_event_type:eventType,p_session_id:s.id,p_order_id:s.metadata.swish_commerce_order,p_paid:s.payment_status==='paid',p_amount:s.amount_total,p_livemode:s.livemode,p_intent:typeof s.payment_intent==='string'?s.payment_intent:null,p_address:s.collected_information?.shipping_details??{}});
 if(result.error)throw new Error(result.error.message);
 if(result.data==='duplicate'){const order=await db.from('swish_commerce_orders').select('status').eq('id',s.metadata.swish_commerce_order).single();if(order.error)throw new Error(order.error.message);return order.data.status;}
 return result.data;
}
