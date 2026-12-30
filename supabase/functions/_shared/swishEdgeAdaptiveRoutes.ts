// Owner-only, original-photo comparison and visual sign-off. Uses existing private
// experiment storage and append-only audit events, never the production registry/control RPC.
import {encode as pngEncode} from 'npm:fast-png@6.2.0';
import {EdgeAccessError} from './swishEdgeAuthorization.ts';
import {compiledEdgeAvailable,decodeEdgeRaster,edgeBuildHashes,edgeHash} from './swishEdgeEngine.ts';
import {edgeDownload,edgePut,signedEdge} from './swishEdgeStorage.ts';
import {ADAPTIVE_REVISION,compareAdaptivePhoto} from './swishEdgeAdaptiveComparison.ts';
import {scoreRenderedRim,ADAPTIVE_SCORE_REVISION} from './swishEdgeAdaptiveScore.ts';
import {renderOutline,PRECISION_REVISION} from './swishPrecisionGeometry.ts';
import {resolvePrecisionOutline} from './swishPrecisionEllipse.ts';
const required=Array.from({length:8},(_,i)=>['obverse','reverse'].map(face=>`coin-${String(i+1).padStart(2,'0')}-${face}`)).flat();
const slotPattern=/^(coin-0[1-8]-(obverse|reverse)|supplement-[a-z0-9_-]{1,40})$/;
const runAction='adaptive_lab_run_v1',reviewAction='adaptive_lab_review_v1',traceAction='adaptive_lab_trace_v1',scoreAction='adaptive_lab_score_v1';
function check(r:any,message:string){if(r.error)throw new Error(message);return r.data;}
function currentBuild(){const hash=edgeBuildHashes()['quad-2.0.2-production'];if(!compiledEdgeAvailable()||!hash)throw new EdgeAccessError(503,'Verified frozen detector graph unavailable');return hash;}
async function slot(ctx:any,fixture:any,buildHash:string){
 const db=ctx.admin,images=check(await db.from('swish_edge_fixture_images').select('id,photo:swish_edge_photos!inner(id,user_id,source_sha256,original_path)').eq('fixture_id',fixture.id).eq('actor_id',ctx.user.id).eq('photo.user_id',ctx.user.id).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1),'Original slot read failed');
 const image=images[0],photo=image?.photo;
 if(!photo)return {fixtureId:fixture.id,required:fixture.required,attachmentId:null,photo:null,run:null,review:null};
 const key={revision:ADAPTIVE_REVISION,buildHash,fixtureId:fixture.id,attachmentId:image.id,sourceHash:photo.source_sha256};
 const rows=check(await db.from('swish_edge_events').select('id,after_state,created_at').eq('actor_id',ctx.user.id).eq('action',runAction).contains('after_state',key).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1),'Adaptive result read failed');
 const row=rows[0];let review=null;
 if(row){const reviews=check(await db.from('swish_edge_events').select('after_state,created_at').eq('actor_id',ctx.user.id).eq('action',reviewAction).contains('after_state',{...key,runId:row.id}).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1),'Adaptive review read failed');review=reviews[0]?.after_state??null;}
 return {fixtureId:fixture.id,required:fixture.required,attachmentId:image.id,photo,run:row?{...row.after_state,id:row.id}:null,review};
}
function publicSlot(s:Awaited<ReturnType<typeof slot>>){
 return {fixtureId:s.fixtureId,required:s.required,attachmentId:s.attachmentId,sourceHash:s.photo?.source_sha256??null,run:s.run?{id:s.run.id,status:s.run.status,profile:s.run.proposal?.profile??null,appearance:s.run.proposal?.diagnostics?.appearance??null,reason:s.run.reason??s.run.adaptive?.reason??null,baselineStatus:s.run.baseline?.status??null}:null,review:s.review?.verdict??null};
}
async function detail(ctx:any,s:Awaited<ReturnType<typeof slot>>){
 const out=publicSlot(s),originalUrl=await signedEdge(ctx.admin,'swish-edge-originals',s.photo?.original_path??null),r=s.run;
 if(!r)return {...out,originalUrl,result:null};
 const [baselineUrl,adaptiveUrl]=await Promise.all([signedEdge(ctx.admin,'swish-edge-experiments',r.baseline?.path??null),signedEdge(ctx.admin,'swish-edge-experiments',r.adaptive?.path??null)]);
 const trace=await currentTrace(ctx,s);
 const correctedUrl=await signedEdge(ctx.admin,'swish-edge-experiments',trace?.after_state?.path??null);
 const score=trace?await currentScore(ctx,s,trace.id):null;
 return {...out,originalUrl,result:{...r,baselineUrl,adaptiveUrl,correctedUrl,traceId:trace?.id??null,score,reviewNotes:s.review?.notes??null}};
}
async function saveEvent(ctx:any,action:string,data:unknown){
 return check(await ctx.admin.from('swish_edge_events').insert({actor_id:ctx.user.id,action,after_state:data,reason:'Owner adaptive photographic experiment; production unchanged'}).select('id').single(),'Adaptive evidence persistence failed');
}
type Slot=Awaited<ReturnType<typeof slot>>;
async function currentTrace(ctx:any,s:Slot){
 const rows=check(await ctx.admin.from('swish_edge_events').select('id,after_state').eq('actor_id',ctx.user.id).eq('action',traceAction).contains('after_state',{runId:s.run.id,attachmentId:s.attachmentId,sourceHash:s.photo.source_sha256}).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1),'Adaptive trace read failed');
 return rows[0]??null;
}
function scoreKey(s:Slot,traceId:string){return {scoringRevision:ADAPTIVE_SCORE_REVISION,runId:s.run.id,traceId,attachmentId:s.attachmentId,sourceHash:s.photo.source_sha256,buildHash:s.run.buildHash};}
async function currentScore(ctx:any,s:Slot,traceId:string){
 const rows=check(await ctx.admin.from('swish_edge_events').select('after_state').eq('actor_id',ctx.user.id).eq('action',scoreAction).contains('after_state',scoreKey(s,traceId)).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1),'Comparison read failed');
 return rows[0]?.after_state??null;
}
async function verifiedReference(ctx:any,s:Slot,trace:any){
 const bytes=await edgeDownload(ctx.admin,'swish-edge-originals',s.photo.original_path);
 if(await edgeHash(bytes)!==s.photo.source_sha256)throw new EdgeAccessError(409,'Archived original hash differs');
 const source=decodeEdgeRaster(bytes);
 if(source.width!==s.run.sourceWidth||source.height!==s.run.sourceHeight)throw new EdgeAccessError(409,'Reference geometry differs');
 const t=trace.after_state;
 if(t.humanConfirmed!==true||t.precisionRevision!==PRECISION_REVISION)throw new EdgeAccessError(409,'Current human-confirmed outline required');
 const reference=renderOutline(source,t.points);
 if(await edgeHash(pngEncode({...reference.cutout,channels:4,depth:8}))!==t.cutoutHash)throw new EdgeAccessError(409,'Saved human correction could not be reproduced exactly');
 return {source,reference,traceState:t};
}
async function compareCorrection(ctx:any,s:Slot,trace:any,retry=false){
 const prior=await currentScore(ctx,s,trace.id);if(prior&&!retry)return prior;
 const {source,reference,traceState:t}=await verifiedReference(ctx,s,trace);
 // Historical runs did not record crop bounds. Replay the pinned graph only
 // when needed, then demand byte identity with the archived output.
 let replay:ReturnType<typeof compareAdaptivePhoto>|undefined;
 const compare=async(name:'baseline'|'adaptive')=>{
  const saved=s.run[name];
  if(!saved?.path||!saved.sha256)return {status:'unavailable',reason:saved?.reason??'No stored detector output'};
  try{
   const artifact=await edgeDownload(ctx.admin,'swish-edge-experiments',saved.path);
   if(await edgeHash(artifact)!==saved.sha256)throw new Error('Archived detector PNG hash differs');
   let bounds=saved.sourceBounds;
   if(!bounds){
    replay??=compareAdaptivePhoto(source);
    const result=replay[name];
    if(!result.image||!result.sourceBounds)throw new Error('Detector crop geometry unavailable (legacy or failed output)');
    if(await edgeHash(pngEncode({...result.image,channels:4,depth:8}))!==saved.sha256)throw new Error('Replayed detector output differs from archived result');
    bounds=result.sourceBounds;
   }
   return {status:'scored',detectorStatus:saved.status,...scoreRenderedRim(source,reference.mask,decodeEdgeRaster(artifact),bounds)};
  }catch(e){return {status:'unavailable',reason:e instanceof Error?e.message:'Comparison unavailable'};}
 };
 const baseline=await compare('baseline'),adaptive=await compare('adaptive');
 const result={...scoreKey(s,trace.id),fixtureId:s.fixtureId,referenceMode:t.traceMode??'legacy',referencePixels:reference.foreground,baseline,adaptive,method:'Rendered alpha projected into original coordinates; downsampled cutouts are estimates',humanReferenceOnly:true,trainingEligible:false};
 // Never write stale evidence after a new run, attachment or trace wins a race.
 const latest=await slot(ctx,{id:s.fixtureId,required:s.required},s.run.buildHash);
 if(latest.run?.id!==s.run.id||(await currentTrace(ctx,latest))?.id!==trace.id)throw new EdgeAccessError(409,'Correction or run changed; refresh to compare');
 await saveEvent(ctx,scoreAction,result);
 return result;
}
export async function handleAdaptiveLab(ctx:any,body:Record<string,any>){
 if(ctx.isOwner!==true)throw new EdgeAccessError(403,'Trusted platform owner required');
 const db=ctx.admin,buildHash=currentBuild();
 if(body.route==='adaptive_overview'){
  const fixtures=check(await db.from('swish_edge_fixtures').select('id,required').order('id'),'Fixture registry unavailable');
  if(fixtures.length>36||fixtures.some((f:any)=>!slotPattern.test(f.id))||fixtures.filter((f:any)=>f.required).length!==16||required.some(id=>!fixtures.some((f:any)=>f.id===id&&f.required)))throw new EdgeAccessError(409,'The complete sixteen-slot benchmark registry is required');
  const results:Awaited<ReturnType<typeof slot>>[]=[];
  for(let i=0;i<fixtures.length;i+=4)results.push(...await Promise.all(fixtures.slice(i,i+4).map((f:any)=>slot(ctx,f,buildHash))));
  const control=check(await db.from('swish_edge_control').select('production_id,enabled').eq('id',true).single(),'Production route read failed');
  return {revision:ADAPTIVE_REVISION,buildHash,slots:results.map(publicSlot),productionId:control.production_id,productionEnabled:control.enabled,productionMutation:false};
 }
 if(typeof body.fixtureId!=='string'||!slotPattern.test(body.fixtureId))throw new EdgeAccessError(400,'Valid benchmark face slot required');
 const fixture=check(await db.from('swish_edge_fixtures').select('id,required').eq('id',body.fixtureId).single(),'Benchmark slot missing');
 const s=await slot(ctx,fixture,buildHash);
 if(body.route==='adaptive_detail')return detail(ctx,s);
 if(!s.photo||!s.attachmentId||body.attachmentId!==s.attachmentId)throw new EdgeAccessError(409,'Original missing or changed. Refresh the benchmark first.');
 const key={revision:ADAPTIVE_REVISION,buildHash,fixtureId:s.fixtureId,attachmentId:s.attachmentId,sourceHash:s.photo.source_sha256};
 if(body.route==='adaptive_validation_reference'){
  if(!s.run||body.runId!==s.run.id||body.confirmLearning!==true||!['regular','irregular','hammered','clipped','polygonal'].includes(body.silhouette))throw new EdgeAccessError(400,'Current run, silhouette and explicit learning consent required');
  const trace=await currentTrace(ctx,s);
  if(!trace||body.traceId!==trace.id)throw new EdgeAccessError(409,'Current saved correction required');
  const {source,reference}=await verifiedReference(ctx,s,trace);
  // The owner can contribute their benchmark original for holdout validation,
  // never for fitting parameters. Existing immutable split protections remain.
  const old=check(await db.from('swish_edge_learning_samples').select('split,consented_by').eq('photo_id',s.photo.id).maybeSingle(),'Learning sample lookup failed');
  if(old&&(old.split!=='validation'||old.consented_by!==ctx.user.id))throw new EdgeAccessError(409,'Existing learning sample has a different immutable split or owner');
  const budget=await db.rpc('swish_edge_reserve',{p_user_id:ctx.user.id});if(budget.error||budget.data!==true)throw new EdgeAccessError(429,'Experiment minute budget reached');
  const mask=pngEncode({width:source.width,height:source.height,data:Uint8Array.from(reference.mask,v=>v*255),channels:1,depth:8}),hash=await edgeHash(mask);
  const path=`${ctx.user.id}/ground-truth/${s.photo.id}/${hash}.png`;
  await edgePut(db,'swish-edge-experiments',path,mask,'image/png');
  const latest=await slot(ctx,fixture,buildHash);
  if(latest.run?.id!==s.run.id||(await currentTrace(ctx,latest))?.id!==trace.id)throw new EdgeAccessError(409,'Correction changed before validation registration');
  check(await db.from('swish_edge_learning_samples').upsert({photo_id:s.photo.id,consented_by:ctx.user.id,consented:true,split:'validation',silhouette:body.silhouette,mask_path:path,mask_sha256:hash,verified_by:ctx.user.id,verified_at:new Date().toISOString()},{onConflict:'photo_id'}),'Validation registration failed');
  await saveEvent(ctx,'adaptive_lab_validation_reference_v1',{...key,runId:s.run.id,traceId:trace.id,photoId:s.photo.id,maskHash:hash,split:'validation',silhouette:body.silhouette,consented:true,productionMutation:false});
  return {success:true,split:'validation',maskHash:hash,productionMutation:false};
 }
 if(body.route==='adaptive_score'){
  if(!s.run||body.runId!==s.run.id)throw new EdgeAccessError(409,'Current adaptive run required');
  const trace=await currentTrace(ctx,s);
  if(!trace||body.traceId!==trace.id)throw new EdgeAccessError(409,'Current saved correction required');
  const prior=await currentScore(ctx,s,trace.id);if(prior&&body.retry!==true)return {score:prior,productionMutation:false};
  const budget=await db.rpc('swish_edge_reserve',{p_user_id:ctx.user.id});if(budget.error||budget.data!==true)throw new EdgeAccessError(429,'Experiment minute budget reached');
  return {score:await compareCorrection(ctx,s,trace,body.retry===true),productionMutation:false};
 }
 if(body.route==='adaptive_trace'){
  if(!s.run||body.runId!==s.run.id||body.confirm!==true)throw new EdgeAccessError(409,'Current adaptive result and explicit rim confirmation required');
  const budget=await db.rpc('swish_edge_reserve',{p_user_id:ctx.user.id});if(budget.error||budget.data!==true)throw new EdgeAccessError(429,'Experiment minute budget reached');
  const bytes=await edgeDownload(db,'swish-edge-originals',s.photo.original_path);
  if(await edgeHash(bytes)!==key.sourceHash)throw new EdgeAccessError(409,'Archived original hash differs');
  const source=decodeEdgeRaster(bytes);
  if(source.width!==s.run.sourceWidth||source.height!==s.run.sourceHeight)throw new EdgeAccessError(409,'Run source geometry unavailable');
  const chosen=resolvePrecisionOutline(body,source.width,source.height),output=renderOutline(source,chosen.points),png=pngEncode({...output.cutout,channels:4,depth:8});
  const path=`${ctx.user.id}/adaptive/${ADAPTIVE_REVISION}/${s.photo.id}/${crypto.randomUUID()}/corrected.png`;
  await edgePut(db,'swish-edge-experiments',path,png,'image/png');
  const traceState={...key,runId:s.run.id,precisionRevision:PRECISION_REVISION,points:output.points,...chosen.evidence,path,cutoutHash:await edgeHash(png),bounds:output.bounds,foreground:output.foreground,humanConfirmed:true,trainingEligible:false};
  const event=await saveEvent(ctx,traceAction,traceState);
  let score=null,scoreError:string|undefined;
  try{score=await compareCorrection(ctx,s,{id:event.id,after_state:traceState});}catch(e){scoreError=e instanceof Error?e.message:'Comparison unavailable';}
  return {id:event.id,transparentUrl:await signedEdge(db,'swish-edge-experiments',path),score,scoreError,productionMutation:false};
 }
 if(body.route==='adaptive_review'){
  if(!s.run||body.runId!==s.run.id||!['approve','reject'].includes(body.verdict))throw new EdgeAccessError(409,'Current saved result and verdict required');
  if(body.verdict==='approve'&&(s.run.status!=='ready'||s.run.baseline?.status!=='ready'||s.run.adaptive?.status!=='ready'))throw new EdgeAccessError(409,'Both cutouts must be ready before visual approval');
  if(body.verdict==='approve'&&body.confirmRim!==true)throw new EdgeAccessError(400,'Confirm you inspected the true rim and original interior');
  await saveEvent(ctx,reviewAction,{...key,runId:s.run.id,verdict:body.verdict,notes:String(body.notes??'').slice(0,2000),visualOnly:true});
  return {success:true,productionMutation:false};
 }
 if(body.route!=='adaptive_run')throw new EdgeAccessError(400,'Unknown adaptive laboratory operation');
 if(s.run&&body.retry!==true)return {slot:publicSlot(s),cached:true};
 const budget=await db.rpc('swish_edge_reserve',{p_user_id:ctx.user.id});if(budget.error||budget.data!==true)throw new EdgeAccessError(429,'Experiment minute budget reached; resume after a minute');
 const started=performance.now(),root=`${ctx.user.id}/adaptive/${ADAPTIVE_REVISION}/${s.photo.id}/${crypto.randomUUID()}`;
 let data:any={...key,status:'failed',baseline:null,adaptive:null,proposal:null,visualOnly:true};
 try{
  const bytes=await edgeDownload(db,'swish-edge-originals',s.photo.original_path);
  if(await edgeHash(bytes)!==key.sourceHash)throw new Error('Archived original hash mismatch');
  const source=decodeEdgeRaster(bytes);data.sourceWidth=source.width;data.sourceHeight=source.height;const hash=await edgeHash(new Uint8Array(source.data));
  const comparison=compareAdaptivePhoto(source);
  if(await edgeHash(new Uint8Array(source.data))!==hash)throw new Error('Original raster changed during processing');
  const persist=async (name:string,out:typeof comparison.baseline)=>{
   const {image,...metrics}=out;if(!image)return {...metrics,path:null};
   const png=pngEncode({...image,channels:4,depth:8}),path=`${root}/${name}.png`;
   await edgePut(db,'swish-edge-experiments',path,png,'image/png');
   return {...metrics,path,sha256:await edgeHash(png)};
  };
  const baseline=await persist('production',comparison.baseline),adaptive=comparison.proposal.profile==='baseline'&&comparison.adaptive.status==='ready'?{...baseline,ms:comparison.adaptive.ms,method:comparison.adaptive.method,reusedBaseline:true}:await persist('adaptive',comparison.adaptive);
  data={...data,proposal:comparison.proposal,baseline,adaptive,sourceWidth:source.width,sourceHeight:source.height,sourceUnchanged:true,status:baseline.status==='ready'&&adaptive.status==='ready'?'ready':adaptive.status==='review'?'review':'failed'};
 }catch(e){data.reason=e instanceof Error?e.message:'Adaptive processing failed';}
 data.durationMs=Math.round(performance.now()-started);
 const saved=await saveEvent(ctx,runAction,data);
 return {slot:publicSlot({...s,run:{...data,id:saved.id},review:null}),productionMutation:false};
}
