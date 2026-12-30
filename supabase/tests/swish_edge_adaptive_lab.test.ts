import {fitPrecisionEllipse} from '../functions/_shared/swishPrecisionEllipse.ts';
import {encode as pngEncode,decode as pngDecode} from 'npm:fast-png@6.2.0';
import {handleAdaptiveLab} from '../functions/_shared/swishEdgeAdaptiveRoutes.ts';
import {edgeHash} from '../functions/_shared/swishEdgeEngine.ts';
const assert=(ok:unknown,message:string)=>{if(!ok)throw new Error(message);};
async function rejects(work:()=>Promise<unknown>,status:number){try{await work();}catch(e){assert((e as {status?:number}).status===status,'Expected HTTP '+status+', got '+String(e));return;}throw new Error('Expected rejection');}
const fixtureId='coin-01-obverse',owner='owner-test',attachmentId='attachment-1';
Deno.test('owner-only adaptive route: archived bytes, paired evidence, stale review guard, no production writes',async()=>{
 const width=240,height=240,data=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const coin=Math.hypot(x-120,y-120)<65,i=(y*width+x)*4;data.set(coin?[164,164,166,255]:[225,224,222,255],i);}
 const bytes=pngEncode({width,height,data,channels:4,depth:8}),hash=await edgeHash(bytes);
 const files=new Map<string,Uint8Array>([['swish-edge-originals/original.png',bytes]]),events:any[]=[],samples:any[]=[],writes:string[]=[];
 const fixtures=Array.from({length:8},(_,i)=>['obverse','reverse'].map(face=>({id:`coin-${String(i+1).padStart(2,'0')}-${face}`,required:true}))).flat();
 let photo={id:'photo-1',user_id:owner,source_sha256:hash,original_path:'original.png'},attachment={id:attachmentId,fixture_id:fixtureId,actor_id:owner,photo};
 const tables:Record<string,()=>any[]>={
  swish_edge_fixtures:()=>fixtures,swish_edge_fixture_images:()=>[attachment],swish_edge_events:()=>events,swish_edge_learning_samples:()=>samples,swish_edge_control:()=>[{id:true,production_id:'quad-2.0.2-production',enabled:true}]
 };
 function query(table:string){
  let filters:((r:any)=>boolean)[]=[],single=false,limit=Infinity,inserted:any=null;
  const q:any={select:()=>q,eq:(key:string,value:unknown)=>{filters.push(r=>key.split('.').reduce((v,k)=>v?.[k],r)===value);return q;},contains:(key:string,value:Record<string,unknown>)=>{filters.push(r=>Object.entries(value).every(([k,v])=>r[key]?.[k]===v));return q;},order:()=>q,limit:(n:number)=>{limit=n;return q;},single:()=>{single=true;return q;},maybeSingle:()=>{single=true;return q;},upsert:(value:any)=>{writes.push(table);const i=samples.findIndex(s=>s.photo_id===value.photo_id);if(i>=0)samples[i]=value;else samples.push(value);inserted=value;return q;},insert:(value:any)=>{writes.push(table);inserted={...value,id:'event-'+(events.length+1)};events.unshift(inserted);return q;},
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
 const points=[{x:.23,y:.23},{x:.77,y:.23},{x:.77,y:.77},{x:.23,y:.77}];
 await rejects(()=>handleAdaptiveLab(ctx,{route:'adaptive_trace',fixtureId,attachmentId,runId:'wrong',points,confirm:true}),409);
 await rejects(()=>handleAdaptiveLab({...ctx,isOwner:false},{route:'adaptive_trace',fixtureId,attachmentId,runId,points,confirm:true}),403);
 const trace:any=await handleAdaptiveLab(ctx,{route:'adaptive_trace',fixtureId,attachmentId,runId,points,confirm:true});
 assert(trace.transparentUrl&&trace.productionMutation===false,'Trace did not save separate evidence');
 assert(trace.score?.baseline?.status==='scored'&&trace.score?.adaptive?.status==='scored','Automatic comparison unavailable: '+JSON.stringify(trace));
 assert(trace.score.baseline.coinPixelsLost>=0&&trace.score.baseline.maskOverlap>0&&trace.score.baseline.maskOverlap<=1,'Invalid score');
 const oldRun=events.find(e=>e.id===runId);
 delete oldRun.after_state.baseline.sourceBounds;delete oldRun.after_state.adaptive.sourceBounds;
 // Mimic a saved trace from before scoring support: exact replay is required.
 const scoreIndex=events.findIndex(e=>e.action==='adaptive_lab_score_v1');events.splice(scoreIndex,1);
 const restored:any=await handleAdaptiveLab(ctx,{route:'adaptive_score',fixtureId,attachmentId,runId,traceId:trace.id});
 assert(restored.score.baseline.status==='scored'&&restored.score.baseline.maskOverlap===trace.score.baseline.maskOverlap,'Historical correction replay failed: '+JSON.stringify(restored));
 await rejects(()=>handleAdaptiveLab(ctx,{route:'adaptive_score',fixtureId,attachmentId,runId,traceId:'stale'}),409);

 const traced:any=await handleAdaptiveLab(ctx,{route:'adaptive_detail',fixtureId});
 assert(traced.result.correctedUrl===trace.transparentUrl&&traced.review===null,'Correction was not kept separate from approval');
 const evidence=events.find(e=>e.action==='adaptive_lab_trace_v1').after_state;
 assert(evidence.trainingEligible===false&&evidence.sourceHash===hash&&evidence.runId===runId,'Trace provenance missing');
 const rawOval=Array.from({length:96},(_,i)=>{const a=i*2*Math.PI/96,r=.27*(1+.01*Math.sin(a*9));return {x:.5+r*Math.cos(a),y:.5+r*Math.sin(a)};});
 const fitted=fitPrecisionEllipse(rawOval,width,height);
 const oval:any=await handleAdaptiveLab(ctx,{route:'adaptive_trace',fixtureId,attachmentId,runId,points:fitted.points,traceMode:'ellipse',drawnPoints:fitted.drawnPoints,confirm:true});
 assert(oval.transparentUrl&&oval.productionMutation===false,'Ellipse did not save separate evidence');
 const ovalEvidence=events.find(e=>e.action==='adaptive_lab_trace_v1').after_state;
 assert(ovalEvidence.traceMode==='ellipse'&&ovalEvidence.drawnPoints.length===fitted.drawnPoints.length&&ovalEvidence.points.length===360&&ovalEvidence.trainingEligible===false,'Ellipse provenance missing');
 const ovalDetail:any=await handleAdaptiveLab(ctx,{route:'adaptive_detail',fixtureId});assert(ovalDetail.result.correctedUrl===oval.transparentUrl&&ovalDetail.review===null,'Ellipse changed review state');
 assert(ovalDetail.result.score?.traceId===oval.id&&ovalDetail.result.score?.referenceMode==='ellipse','Old score reused after redraw');

 await rejects(()=>handleAdaptiveLab(ctx,{route:'adaptive_validation_reference',fixtureId,attachmentId,runId,traceId:oval.id,silhouette:'regular'}),400);
 await rejects(()=>handleAdaptiveLab(ctx,{route:'adaptive_validation_reference',fixtureId,attachmentId,runId,traceId:trace.id,silhouette:'regular',confirmLearning:true}),409);
 const ref:any=await handleAdaptiveLab(ctx,{route:'adaptive_validation_reference',fixtureId,attachmentId,runId,traceId:oval.id,silhouette:'regular',confirmLearning:true});
 assert(ref.success&&ref.split==='validation'&&samples[0].consented===true&&samples[0].verified_by===owner,'Validation handoff failed');
 const mask=pngDecode(files.get('swish-edge-experiments/'+samples[0].mask_path)!);
 assert(mask.width===width&&mask.height===height&&mask.channels===1&&await edgeHash(files.get('swish-edge-experiments/'+samples[0].mask_path)!)===ref.maskHash,'Reference mask provenance invalid');
 samples[0].split='training';
 await rejects(()=>handleAdaptiveLab(ctx,{route:'adaptive_validation_reference',fixtureId,attachmentId,runId,traceId:oval.id,silhouette:'regular',confirmLearning:true}),409);
 samples[0].split='validation';
 
 assert(((await handleAdaptiveLab(ctx,{route:'adaptive_run',fixtureId,attachmentId})) as any).cached,'Resume repeated work');
 await rejects(()=>handleAdaptiveLab(ctx,{route:'adaptive_review',fixtureId,attachmentId,runId:'wrong',verdict:'approve',confirmRim:true}),409);
 await rejects(()=>handleAdaptiveLab(ctx,{route:'adaptive_review',fixtureId,attachmentId,runId,verdict:'approve'}),400);
 await handleAdaptiveLab(ctx,{route:'adaptive_review',fixtureId,attachmentId,runId,verdict:'approve',confirmRim:true,notes:'Visual only'});
 assert(((await handleAdaptiveLab(ctx,{route:'adaptive_detail',fixtureId})) as any).review==='approve','Review did not persist');
 attachment={...attachment,id:'attachment-2'};assert(!((await handleAdaptiveLab(ctx,{route:'adaptive_detail',fixtureId})) as any).run,'Old attachment evidence was reused');
 // Mixed/uncertain textured originals must execute the radial path, persist a
 // distinct transparent PNG and remain unapprovable while classification is review.
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const dx=x-120,dy=y-120,angle=Math.atan2(dy,dx),radius=65*(1+.09*Math.sin(5*angle)+.055*Math.cos(9*angle));
  const coin=Math.hypot(dx,dy)<=radius,rgb=coin?[90,111,119]:[135,133,131];
  const noise=coin?Math.round(7*Math.sin(x*.61)*Math.cos(y*.39)):Math.round(35*Math.sin(x*.4+y*.2));
  const i=(y*width+x)*4;for(let c=0;c<3;c++)data[i+c]=rgb[c]+noise;data[i+3]=255;
 }
 const mixed=pngEncode({width,height,data,channels:4,depth:8}),mixedHash=await edgeHash(mixed);
 files.set('swish-edge-originals/mixed.png',mixed);
 photo={...photo,source_sha256:mixedHash,original_path:'mixed.png'};
 attachment={...attachment,id:'attachment-3',photo};
 const mixedRun:any=await handleAdaptiveLab(ctx,{route:'adaptive_run',fixtureId,attachmentId:attachment.id});
 assert(mixedRun.slot.run.status==='review','Mixed preview must require review');
 const mixedDetail:any=await handleAdaptiveLab(ctx,{route:'adaptive_detail',fixtureId}),r=mixedDetail.result;
 assert(r.adaptiveUrl&&r.adaptive.path!==r.baseline.path&&r.adaptive.method==='radial'&&r.adaptive.rgbVerified,'Missing separately generated radial evidence');
 const stored=files.get('swish-edge-experiments/'+r.adaptive.path)!;
 assert(await edgeHash(stored)===r.adaptive.sha256,'Stored PNG hash mismatch');
 const decoded=pngDecode(stored),alpha=Array.from(decoded.data).filter((_,i)=>i%4===3);
 assert(decoded.channels===4&&alpha.includes(0)&&alpha.includes(255),'Expected actual transparent RGBA PNG');
 assert(await edgeHash(files.get('swish-edge-originals/mixed.png')!)===mixedHash,'Mixed original changed');
 await rejects(()=>handleAdaptiveLab(ctx,{route:'adaptive_review',fixtureId,attachmentId:attachment.id,runId:mixedRun.slot.run.id,verdict:'approve',confirmRim:true}),409);
 assert(writes.every(t=>t==='swish_edge_events'||t==='swish_edge_learning_samples'),'Production database write occurred');
});

