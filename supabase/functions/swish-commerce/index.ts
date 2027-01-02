// Shared public shop gateway. Private actions explicitly verify and retain the caller's JWT.
import { serve } from 'https://deno.land/std@0.190.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.2';
import { corsHeaders } from '../_shared/cors.ts';
import registry from '../_shared/niche-modules.json' with {type:'json'};
import { commerceChecked as checked } from '../_shared/commerceCore.ts';
import { commerceCatalogue } from '../_shared/commerceCatalogueHandler.ts';
import { commerceEnquiry } from '../_shared/commerceEnquiryHandler.ts';
import { commerceCheckout,reconcileCommerceOrder } from '../_shared/commerceCheckoutHandler.ts';
import { commerceOwnerAction } from '../_shared/commerceOwnerHandler.ts';
import { showcaseCatalogue,showcaseOwner } from '../_shared/numispathShowcase.ts';
serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:corsHeaders});
 const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...corsHeaders,'Content-Type':'application/json','Cache-Control':'no-store'}});
 if(req.method!=='POST')return response({error:'Method not allowed'},405);
 try{
  const raw=await req.text();
  if(raw.length>9500000)return response({error:'Request too large'},413);
  const body=JSON.parse(raw);
  if(!body||typeof body!=='object'||Array.isArray(body))throw new Error('A Commerce request object is required');
  const db=createClient(Deno.env.get('SUPABASE_URL')??'',Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'',{auth:{persistSession:false}});
  if(body.action==='numispath_catalogue')return response(await showcaseCatalogue(db,body,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??''));
  if(body.action==='catalogue'){
   if(!Object.hasOwn(registry.products,String(body.nicheId)))throw new Error('Registered niche required');
   return response(await commerceCatalogue(db,body.nicheId,body.shopId??null));
  }
  if(body.action==='enquire')return response(await commerceEnquiry(db,body,req));
  const authorization=req.headers.get('Authorization')??'';
  if(!authorization.startsWith('Bearer ')||!authorization.slice(7).trim())return response({error:'Sign in to use this Commerce action'},401);
  const client=createClient(Deno.env.get('SUPABASE_URL')??'',Deno.env.get('SUPABASE_ANON_KEY')??'',{auth:{persistSession:false},global:{headers:{Authorization:authorization}}});
  // Edge Functions do not have a persisted browser session; getUser must receive the actual JWT.
  const verified=await client.auth.getUser(authorization.slice(7).trim());
  if(verified.error||!verified.data.user)return response({error:'Sign in to use this Commerce action'},401);
  const user=verified.data.user;
  if(body.action==='numispath_showcase_get'||body.action==='numispath_showcase_set')return response(await showcaseOwner(db,client,user.id,body,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??''));
  if(body.action==='checkout')return response(await commerceCheckout(db,client,user,body));
  if(body.action==='orders')return response({orders:checked(await client.from('swish_commerce_orders').select('id,shop_id,status,total_pence,sandbox,created_at,stripe_session_id,tracking_number,dispatched_at,refund_pence').eq('buyer_id',user.id).order('created_at',{ascending:false}).limit(100))});
  if(body.action==='reconcile')return response(await reconcileCommerceOrder(db,client,body.orderId));
  return response(await commerceOwnerAction(db,client,user,body,authorization));
 }catch(cause){
  const message=cause instanceof Error?cause.message:'Commerce operation failed';
  console.error('[SWISH Commerce] Action failed');
  return response({error:message.slice(0,400)},400);
 }
});

