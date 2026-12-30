import {createClient} from 'npm:@supabase/supabase-js@2';
import {corsHeaders} from './cors.ts';
export const edgeJson=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,'Content-Type':'application/json','Cache-Control':'no-store'}});
export class EdgeAccessError extends Error{constructor(public status:number,message:string){super(message);}}
export async function readEdgeBody(req:Request,maxLength=4_500_000):Promise<Record<string,any>>{
 const length=Number(req.headers.get('Content-Length')??0);if(length>maxLength)throw new EdgeAccessError(413,'Request exceeds the image-processing limit');
 const text=await req.text();if(text.length>maxLength)throw new EdgeAccessError(413,'Request exceeds the image-processing limit');
 let body:unknown;try{body=JSON.parse(text);}catch{throw new EdgeAccessError(400,'Valid JSON object required');}
 if(!body||typeof body!=='object'||Array.isArray(body))throw new EdgeAccessError(400,'Request must be an object');return body as Record<string,any>;
}
export async function authorizeEdge(req:Request,ownerOnly=false){
 const authorization=req.headers.get('Authorization')??'';if(!authorization.startsWith('Bearer '))throw new EdgeAccessError(401,'Authenticated SWISH session required');
 const userClient=createClient(Deno.env.get('SUPABASE_URL')??'',Deno.env.get('SUPABASE_ANON_KEY')??'',{global:{headers:{Authorization:authorization}},auth:{persistSession:false}});
 const {data:{user},error}=await userClient.auth.getUser(authorization.slice(7));if(error||!user)throw new EdgeAccessError(401,'Session verification failed');
 const role=await userClient.rpc('swish_is_platform_owner');if(role.error)throw new EdgeAccessError(503,'Owner authorization unavailable');
 if(ownerOnly&&role.data!==true)throw new EdgeAccessError(403,'Trusted platform owner required');
 const admin=createClient(Deno.env.get('SUPABASE_URL')??'',Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'',{auth:{persistSession:false}});
 return {user,userClient,admin,isOwner:role.data===true};
}
export async function authorizeEdgeCoins(ctx:Awaited<ReturnType<typeof authorizeEdge>>,tenantId:unknown,accountUsage=true){
 if(typeof tenantId!=='string'||! /^[a-f0-9-]{36}$/i.test(tenantId))throw new EdgeAccessError(400,'Valid tenantId required');
 const member=await ctx.userClient.from('tenant_memberships').select('id').eq('user_id',ctx.user.id).eq('tenant_id',tenantId).maybeSingle();if(member.error||!member.data)throw new EdgeAccessError(403,'Photograph belongs to another account');
 const scope=await ctx.userClient.rpc('swish_current_module');if(scope.error||scope.data?.tenant_id!==tenantId||scope.data?.niche_id!=='coins')throw new EdgeAccessError(403,'Open your entitled coin module before processing');
 const allowed=await ctx.userClient.rpc('swish_can_access_niche',{p_tenant_id:tenantId,p_niche_id:'coins'});if(allowed.error||allowed.data!==true)throw new EdgeAccessError(403,'Verified coin-module access required');
 const collector=await ctx.userClient.rpc('swish_numis_collector_context');if(collector.error&&collector.error.code!=='PGRST202')throw new EdgeAccessError(503,'Collector authorization unavailable');
 if(collector.data&&!collector.data.premium_entitlement){if(collector.data.tenant_id!==tenantId||!collector.data.enabled)throw new EdgeAccessError(403,'Collector scope mismatch');if(accountUsage){const reserve=await ctx.userClient.rpc('swish_reserve_collector_usage',{p_feature:'photography'});if(reserve.error||!reserve.data)throw new EdgeAccessError(503,'Collector photographic usage accounting unavailable');if(reserve.data.allowed!==true)throw new EdgeAccessError(429,'Collector photographic allowance reached');}}
 if(accountUsage){const reserve=await ctx.admin.rpc('swish_edge_reserve',{p_user_id:ctx.user.id});if(reserve.error||reserve.data!==true)throw new EdgeAccessError(429,'Photographic rate limit reached');}return tenantId;
}
export function edgeError(error:unknown){return edgeJson({error:error instanceof Error?error.message:'Edge processing failed; original retained'},error instanceof EdgeAccessError?error.status:422);}
