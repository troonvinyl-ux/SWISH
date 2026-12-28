import {encode as pngEncode} from 'npm:fast-png@6.2.0';
import {handleAdaptiveLab} from '../functions/_shared/swishEdgeAdaptiveRoutes.ts';
import {edgeHash} from '../functions/_shared/swishEdgeEngine.ts';
const assert=(ok:unknown,message:string)=>{if(!ok)throw new Error(message);};
async function rejects(work:()=>Promise<unknown>,status:number){try{await work();}catch(e){assert((e as {status?:number}).status===status,'Expected HTTP '+status+', got '+String(e));return;}throw new Error('Expected rejection');}
const fixtureId='coin-01-obverse',owner='owner-test',attachmentId='attachment-1';
Deno.test('owner-only adaptive route: archived bytes, paired evidence, stale review guard, no production writes',async()=>{
 const width=240,height=240,data=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const coin=Math.hypot(x-120,y-120)<65,i=(y*width+x)*4;data.set(coin?[164,164,166,255]:[225,224,222,255],i);}
 const bytes=pngEncode({width,height,data,channels:4,depth:8}),hash=await edgeHash(bytes);
 const files=new Map<string,Uint8Array>([['swish-edge-originals/original.png',bytes]]),events:any[]=[],writes:string[]=[];
 const fixtures=Array.from({length:8},(_,i)=>['obverse','reverse'].map(face=>({id:`coin-${String(i+1).padStart(2,'0')}-${face}`,required:true}))).flat();
 let photo={id:'photo-1',user_id:owner,source_sha256:hash,original_path:'original.png'},attachment={id:attachmentId,fixture_id:fixtureId,actor_id:owner,photo};
 const tables:Record<string,()=>any[]>={
  swish_edge_fixtures:()=>fixtures,swish_edge_fixture_images:()=>[attachment],swish_edge_events:()=>events,swish_edge_control:()=>[{id:true,production_id:'quad-2.0.2-production',enabled:true}]
 };
 function query(table:string){
  let filters:((r:any)=>boolean)[]=[],single=false,limit=Infinity,inserted:any=null;
  const q:any={select:()=>q,eq:(key:string,value:unknown)=>{filters.push(r=>key.split('.').reduce((v,k)=>v?.[k],r)===value);return q;},contains:(key:string,value:Record<string,unknown>)=>{filters.push(r=>Object.entries(value).every(([k,v])=>r[key]?.[k]===v));return q;},order:()=>q,limit:(n:number)=>{limit=n;return q;},single:()=>{single=true;return q;},insert:(value:any)=>{writes.push(table);inserted={...value,id:'event-'+(events.length+1)};events.unshift(inserted);return q;},
   then:(resolve:(r:any)=>void)=>{const rows=(inserted?[inserted]:tables[table]()).filter(r=>filters.every(f=>f(r))).slice(0,limit);resolve({data:single?rows[0]:rows,error:null});}
  };return q;
 }
 const db={from:query,rpc:(name:string)=>{assert(name==='swish_edge_reserve','Unexpected control RPC');return Promise.resolve({data:true,error:null});},storage:{from:(bucket:string)=>({download:(path:string)=>{const value=files.get(bucket+'/'+path);return Promise.resolve(value?{data:new Blob([new Uint8Array(value)]),error:null}:{data:null,error:'missing'});},upload:(path:string,value:Uint8Array)=>{assert(bucket==='swish-edge-experiments','Original write attempted');files.set(bucket+'/'+path,value);return Promise.resolve({error:null});},createSignedUrl:(path:string)=>Promise.resolve({data:{signedUrl:'https://example.invalid/'+path},error:null})})}};
 const ctx={isOwner:true,user:{id:owner},admin:db};
 await rejects(()=>handleAdaptiveLab({...ctx,isOwner:false},{route:'adaptive_overview'}),403);
 const start:any=await handleAdaptiveLab(ctx,{route:'adaptive_overview'});assert(start.slots.length===16,'Incomplete registry');assert(start.slots.filter((s:any)=>s.attachmentId).length===1,'Missing face incorrectly marked attached');
 await rejects(()=>handleAdaptiveLab(ctx,{route:'adaptive_run',fixtureId,attachmentId:'stale'}),409);
 const ran:any=await handleAdaptiveLab(ctx,{route:'adaptive_run',fixtureId,attachmentId});assert(ran.slot.run.status==='ready','Expected paired output: '+JSON.stringify(ran));
 const runId=ran.slot.run.id;assert(await edgeHash(files.get('swish-edge-originals/original.png')!)===hash,'Original changed');
 const detail:any=await handleAdaptiveLab(ctx,{route:'adaptive_detail',fixtureId});assert(detail.result.baselineUrl&&detail.result.adaptiveUrl,'Missing private previews');assert(detail.result.sourceUnchanged===true,'No original hash evidence');
 assert(((await handleAdaptiveLab(ctx,{route:'adaptive_run',fixtureId,attachmentId})) as any).cached,'Resume repeated work');
 await rejects(()=>handleAdaptiveLab(ctx,{route:'adaptive_review',fixtureId,attachmentId,runId:'wrong',verdict:'approve',confirmRim:true}),409);
 await rejects(()=>handleAdaptiveLab(ctx,{route:'adaptive_review',fixtureId,attachmentId,runId,verdict:'approve'}),400);
 await handleAdaptiveLab(ctx,{route:'adaptive_review',fixtureId,attachmentId,runId,verdict:'approve',confirmRim:true,notes:'Visual only'});
 assert(((await handleAdaptiveLab(ctx,{route:'adaptive_detail',fixtureId})) as any).review==='approve','Review did not persist');
 attachment={...attachment,id:'attachment-2'};assert(!((await handleAdaptiveLab(ctx,{route:'adaptive_detail',fixtureId})) as any).run,'Old attachment evidence was reused');
 assert(writes.every(t=>t==='swish_edge_events'),'Production database write occurred');
});
