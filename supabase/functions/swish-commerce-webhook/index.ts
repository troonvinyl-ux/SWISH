// Separate from subscriptions. Raw-body signature verification and transactional event deduplication.
import { serve } from 'https://deno.land/std@0.190.0/http/server.ts';
import Stripe from 'https://esm.sh/stripe@18.5.0';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.2';
import { corsHeaders } from '../_shared/cors.ts';
import { settleCommerceSession } from '../_shared/commercePayments.ts';
serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:corsHeaders});
 const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,'Content-Type':'application/json'}});
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 const secret=Deno.env.get('SWISH_COMMERCE_WEBHOOK_SECRET'),key=Deno.env.get('STRIPE_SECRET_KEY');
 if(!secret||!key)return json({error:'Commerce webhook configuration required'},503);
 try{
 const raw=await req.text();if(raw.length>1000000)return json({error:'Event too large'},413);
 const stripe=new Stripe(key,{apiVersion:'2025-08-27.basil'});
 const event=await stripe.webhooks.constructEventAsync(raw,req.headers.get('stripe-signature')??'',secret,undefined,Stripe.createSubtleCryptoProvider());
 if(event.livemode&&Deno.env.get('SWISH_COMMERCE_LIVE_APPROVED')!=='true')return json({error:'Live Commerce is not approved'},503);
 if(!['checkout.session.completed','checkout.session.expired','checkout.session.async_payment_succeeded'].includes(event.type))return json({received:true,ignored:true});
 const session=event.data.object as Stripe.Checkout.Session;
 if(session.mode!=='payment'||!session.metadata?.swish_commerce_order)return json({received:true,ignored:true});
 const db=createClient(Deno.env.get('SUPABASE_URL')??'',Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'',{auth:{persistSession:false}});
 const state=await settleCommerceSession(db,stripe,session.id,event.id,event.type);
 return json({received:true,state});
 }catch{console.error('[SWISH Commerce] Verified event processing failed; retry retained');return json({error:'Event verification or settlement failed'},400);}
});
