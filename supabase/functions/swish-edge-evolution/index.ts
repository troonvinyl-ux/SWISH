// Admin-only bounded experiment execution. No generated TS, eval or arbitrary module URLs.
import {corsHeaders} from '../_shared/cors.ts';
declare const EdgeRuntime: {waitUntil(work:Promise<unknown>):void} | undefined;
import {authorizeEdge,edgeJson,edgeError,EdgeAccessError,readEdgeBody} from '../_shared/swishEdgeAuthorization.ts';
// Reviewed local modules load inside the request boundary. A codec/core import failure
// is a reported request error, not a boot failure that hides all admin diagnostics.
const HANDLER_REVISION='edge-learning-v2-adaptive-lab-20261228';
const uuid=/^[a-f0-9-]{36}$/i;
function id(v:unknown){if(typeof v!=='string'||!uuid.test(v))throw new EdgeAccessError(400,'Valid internal reference required');return v;}
function check(r:any,message:string){if(r.error)throw new Error(message);return r.data;}
async function audit(ctx:any,action:string,after:unknown,reason:string){check(await ctx.admin.from('swish_edge_events').insert({actor_id:ctx.user.id,action,after_state:after,reason}),'Audit persistence failed');}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:corsHeaders});
 // Liveness only: no tenant, image, account or production configuration is public.
 if(req.method==='GET')return edgeJson({service:'swish-edge-evolution',handlerRevision:HANDLER_REVISION,liveness:true,engineVerified:false});
 if(req.method!=='POST')return edgeJson({error:'POST required'},405);
 try{
  const ctx=await authorizeEdge(req,true),body=await readEdgeBody(req,3_100_000),db=ctx.admin;
  if(body.route!=='preview_parameters'&&JSON.stringify(body).length>96_000)throw new EdgeAccessError(413,'Request exceeds the normal operation limit');
  if(['adaptive_overview','adaptive_detail','adaptive_run','adaptive_review','adaptive_trace','adaptive_score','adaptive_validation_reference'].includes(body.route)){
   const {handleAdaptiveLab}=await import('../_shared/swishEdgeAdaptiveRoutes.ts');
   return edgeJson(await handleAdaptiveLab(ctx,body));
  }
  if(['precision_review_queue','precision_review'].includes(body.route)){
   const {reviewPrecision}=await import('../_shared/swishPrecisionSelection.ts');
   const result=await reviewPrecision(ctx,body);
   if(body.route==='precision_review'&&body.verdict==='approve'&&typeof EdgeRuntime!=='undefined'){
    const {continueEdgeLearning}=await import('../_shared/swishEdgeLearningRoutes.ts');EdgeRuntime.waitUntil(continueEdgeLearning(ctx));
   }
   return edgeJson(result);
  }
  const learningRoutes=['continuous_learning','learning_worker','parameters','save_parameters','save_profile','preview_parameters','original_info','photo_trial_plan','photo_trial_decision','consent_sample','verify_mask','start_learning','cancel_learning','learning_step','suggestion_action'];
  if(learningRoutes.includes(body.route)){
   let module:typeof import('../_shared/swishEdgeLearningRoutes.ts');
   try{module=await import('../_shared/swishEdgeLearningRoutes.ts');}catch{throw new EdgeAccessError(503,'Experimental module could not load. Check the verified Edge deployment graph; production is unchanged.');}
   const {handleEdgeLearning,continueEdgeLearning}=module;
   const learning=await handleEdgeLearning(ctx,body);
   if(['start_learning','verify_mask','continuous_learning'].includes(body.route)&&typeof EdgeRuntime!=='undefined')EdgeRuntime.waitUntil(continueEdgeLearning(ctx));
   return edgeJson(learning);
  }
  let core:typeof import('../_shared/swishEdgeEngine.ts');
  try{core=await import('../_shared/swishEdgeEngine.ts');}catch{throw new EdgeAccessError(503,'Verified Pixel Hoover module could not load. Production control has not changed.');}
  const {processEdgeRaster,assertEdgeVersion,EDGE_VERSIONS,compiledEdgeAvailable,edgeHash,decodeEdgeRaster,normalizedAlphaOverlap,EDGE_SOURCE_REVISION,edgeBuildHashes}=core;
  const {registerEdgePhoto,edgePut,edgeDownload,signedEdge}=await import('../_shared/swishEdgeStorage.ts');
  if(body.route==='health')return edgeJson({handlerRevision:HANDLER_REVISION,built:compiledEdgeAvailable(),sourceRevision:EDGE_SOURCE_REVISION,buildHashes:edgeBuildHashes(),productionMutation:false});
  if(body.route==='overview'){
   const [versions,control,fixtures,images,batches,runs,reviews,events,jobs]=await Promise.all([
    db.from('swish_edge_versions').select('*').order('created_at',{ascending:false}),db.from('swish_edge_control').select('*').eq('id',true).single(),
    db.from('swish_edge_fixtures').select('*').order('id'),db.from('swish_edge_fixture_images').select('*,photo:swish_edge_photos(*)').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(200),
    db.from('swish_edge_batches').select('*').order('created_at',{ascending:false}).limit(10),db.from('swish_edge_runs').select('*,photo:swish_edge_photos(*)').order('created_at',{ascending:false}).limit(100),
    db.from('swish_edge_reviews').select('*').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(300),db.from('swish_edge_events').select('*').order('created_at',{ascending:false}).limit(40),
    body.batchId?db.from('swish_edge_jobs').select('*').eq('batch_id',id(body.batchId)):db.from('swish_edge_jobs').select('*').limit(0)
   ]);[versions,control,fixtures,images,batches,runs,reviews,events,jobs].forEach(r=>check(r,'Evolution snapshot read failed'));
   // Always include every selected-batch outcome, not merely the most recent 100 runs.
   if(runs.data===null||jobs.data===null||images.data===null)throw new Error('Evolution snapshot missing rows');
   let outcomeRows=runs.data;
   if(body.batchId){const selected=check(await db.from('swish_edge_runs').select('*,photo:swish_edge_photos(*)').in('job_id',jobs.data.map((j:any)=>j.id).length?jobs.data.map((j:any)=>j.id):['00000000-0000-0000-0000-000000000000']),'Selected benchmark outcome read failed');outcomeRows=[...new Map([...selected,...runs.data].map((r:any)=>[r.id,r])).values()];}
   const signedRuns=await Promise.all(outcomeRows.map(async (r:any)=>{
    const production=r.cutout_path?.startsWith('item-images/'),bucket=production?'item-images':'swish-edge-experiments',path=(v:string|null)=>production?v?.replace(/^item-images\//,'')??null:v;
    return {...r,originalUrl:await signedEdge(db,'swish-edge-originals',r.photo?.original_path??null),cutoutUrl:await signedEdge(db,bucket,path(r.cutout_path)),whiteUrl:await signedEdge(db,bucket,path(r.white_path)),maskUrl:await signedEdge(db,bucket,path(r.mask_path))};
   }));
   const signedImages=await Promise.all(images.data.map(async (r:any)=>({...r,originalUrl:await signedEdge(db,'swish-edge-originals',r.photo?.original_path??null)})));
   return edgeJson({versions:versions.data,control:control.data,fixtures:fixtures.data,fixtureImages:signedImages,batches:batches.data,runs:signedRuns,reviews:reviews.data,events:events.data,jobs:jobs.data,built:compiledEdgeAvailable(),handlerRevision:HANDLER_REVISION,sourceRevision:EDGE_SOURCE_REVISION,compiledVersions:EDGE_VERSIONS,buildHashes:edgeBuildHashes()});
  }
  if(body.route==='register_photo'){
   const tenantId=id(body.tenantId),member=await ctx.userClient.from('tenant_memberships').select('id').eq('tenant_id',tenantId).eq('user_id',ctx.user.id).maybeSingle();if(member.error||!member.data)throw new EdgeAccessError(403,'Own business account required');
   if(typeof body.originalPath!=='string')throw new EdgeAccessError(400,'originalPath required');const original=await registerEdgePhoto(ctx,tenantId,body.originalPath);return edgeJson({photo:original.photo});
  }
  if(body.route==='attach_fixture'){
   const photo=check(await db.from('swish_edge_photos').select('*').eq('id',id(body.photoId)).eq('user_id',ctx.user.id).single(),'Upload and register your own benchmark original first');
   if(typeof body.fixtureId!=='string'||! /^(coin-0[1-8]-(obverse|reverse)|supplement-[a-z0-9_-]{1,40})$/.test(body.fixtureId))throw new EdgeAccessError(400,'Use a benchmark face slot or supplement-name');
   if(body.fixtureId.startsWith('supplement-')){const existing=await db.from('swish_edge_fixtures').select('id').eq('id',body.fixtureId).maybeSingle();check(existing,'Supplement read failed');if(!existing.data){const count=await db.from('swish_edge_fixtures').select('id',{count:'exact',head:true}).eq('required',false);check(count,'Fixture count unavailable');if(count.count===null)throw new Error('Fixture count unavailable');if(count.count>=20)throw new EdgeAccessError(429,'Supplemental benchmark limit is 20');check(await db.from('swish_edge_fixtures').insert({id:body.fixtureId,face:'supplement',required:false}),'Supplement registration failed');}}
   check(await db.from('swish_edge_fixture_images').insert({fixture_id:body.fixtureId,photo_id:photo.id,actor_id:ctx.user.id}),'Fixture association failed');
   await audit(ctx,'attach_fixture',{fixtureId:body.fixtureId,photoId:photo.id},'Administrative benchmark original attachment');return edgeJson({success:true});
  }
  if(body.route==='suggest'){
   // Proposals reflect recorded defects and approvals, but are never automatic production mutations.
   const evidence=check(await db.from('swish_edge_runs').select('defects,error,version_id').order('created_at',{ascending:false}).limit(50),'Defect evidence unavailable');
   const reviews=check(await db.from('swish_edge_reviews').select('verdict,notes,batch_id').order('created_at',{ascending:false}).limit(100),'Review history unavailable');
   const batches=check(await db.from('swish_edge_batches').select('id,version_id').order('created_at',{ascending:false}).limit(50),'Learning batch history unavailable');
   const score=(version:string)=>reviews.reduce((total:number,r:any)=>batches.find((b:any)=>b.id===r.batch_id)?.version_id===version?total+(r.verdict==='approve'?1:-1):total,0);
   const weak=evidence.some((r:any)=>/rim|shadow|background|occupancy/i.test(`${r.error??''} ${(r.defects??[]).join(' ')}`));
   const proposals=(weak?['evolution-2.0.2-smooth-3.2','evolution-2.0.2-taper-12']:['evolution-2.0.2-baseline']).sort((a,b)=>score(b)-score(a));
   const result={proposals,reviewScores:Object.fromEntries(proposals.map(v=>[v,score(v)])),evidenceCount:evidence.length,administrativeRejections:reviews.filter((r:any)=>r.verdict==='reject').length,method:'Compiled defect-driven proposals ranked by administrative review history; no automatic promotion'};
   await audit(ctx,'suggest',result,'Defect-driven compiled candidate proposals');return edgeJson(result);
  }
  if(body.route==='start'){
   if(!compiledEdgeAvailable())throw new EdgeAccessError(409,'Build the verified vendor graph before starting experiments');
   const versionId=assertEdgeVersion(body.versionId),baselineId=assertEdgeVersion(body.baselineId??'quad-2.0.2-production');
   const created=await db.rpc('swish_edge_start_batch',{p_actor_id:ctx.user.id,p_version_id:versionId,p_baseline_id:baselineId});
   if(created.error)throw new EdgeAccessError(/existing batch/.test(created.error.message)?429:409,'Benchmark start denied. Complete or cancel the active batch and verify the full fixture registry.');
   if(!created.data)throw new Error('Atomic benchmark creation returned no batch');return edgeJson({batch:created.data});
  }
  if(body.route==='cancel'){
   const batchId=id(body.batchId);check(await db.from('swish_edge_batches').update({status:'cancelled'}).eq('id',batchId).eq('user_id',ctx.user.id).in('status',['queued','running']),'Batch cancellation failed');await audit(ctx,'cancel',{batchId},'Administrative bounded experiment stop; outputs retained');return edgeJson({success:true});
  }
  if(body.route==='step'){
   const budget=await db.rpc('swish_edge_reserve',{p_user_id:ctx.user.id});if(budget.error||budget.data!==true)throw new EdgeAccessError(429,'Experiment minute budget reached');
   const batchId=id(body.batchId),lease=await db.rpc('swish_edge_claim',{p_batch_id:batchId,p_actor_id:ctx.user.id});check(lease,'Job lease unavailable');const job=lease.data;if(!job)return edgeJson({idle:true});
   const start=performance.now();let run:any;
   try{
    if(!job.photo_id)throw new Error('Benchmark original missing');
    const photo=check(await db.from('swish_edge_photos').select('*').eq('id',job.photo_id).single(),'Benchmark photograph metadata unavailable'),bytes=await edgeDownload(db,'swish-edge-originals',photo.original_path);
    if(await edgeHash(bytes)!==photo.source_sha256)throw new Error('Archived original hash mismatch');
    const out=await processEdgeRaster(bytes,job.version_id),root=`${ctx.user.id}/${batchId}/${job.fixture_id}/${job.version_id}/${job.claim_id}`;
    await edgePut(db,'swish-edge-experiments',`${root}/transparent.png`,out.cutout,'image/png');await edgePut(db,'swish-edge-experiments',`${root}/white.png`,out.white,'image/png');await edgePut(db,'swish-edge-experiments',`${root}/mask.png`,out.mask,'image/png');
    const metrics:any={...out.metrics,outputHash:await edgeHash(out.cutout)};
    const peers=check(await db.from('swish_edge_jobs').select('id').eq('batch_id',batchId).eq('fixture_id',job.fixture_id).neq('version_id',job.version_id),'Comparison job read failed');
    if(peers.length){const prior=check(await db.from('swish_edge_runs').select('*').in('job_id',peers.map((r:any)=>r.id)).eq('outcome','ready').maybeSingle(),'Previous outcome read failed');if(prior){const png=await edgeDownload(db,'swish-edge-experiments',prior.cutout_path);metrics.normalizedAlphaOverlap=normalizedAlphaOverlap(decodeEdgeRaster(png),decodeEdgeRaster(out.cutout));metrics.identicalPng=prior.output_sha256===metrics.outputHash;metrics.comparisonRunId=prior.id;metrics.comparisonMeaning='Normalized output alpha overlap, not ground-truth accuracy';}}
    run={user_id:ctx.user.id,tenant_id:photo.tenant_id,photo_id:photo.id,job_id:job.id,version_id:job.version_id,outcome:'ready',original_sha256:photo.source_sha256,cutout_path:`${root}/transparent.png`,white_path:`${root}/white.png`,mask_path:`${root}/mask.png`,output_sha256:metrics.outputHash,metrics,defects:out.defects,duration_ms:Math.round(performance.now()-start),storage_bytes:out.cutout.length+out.white.length+out.mask.length};
   }catch(error){
    const photo=job.photo_id?check(await db.from('swish_edge_photos').select('*').eq('id',job.photo_id).maybeSingle(),'Failure source metadata unavailable'):null;
    if(photo)run={user_id:ctx.user.id,tenant_id:photo.tenant_id,photo_id:photo.id,job_id:job.id,version_id:job.version_id,outcome:'failed',original_sha256:photo.source_sha256,error:error instanceof Error?error.message:'Processing failed',duration_ms:Math.round(performance.now()-start)};
   }
   const status=run?.outcome==='ready'?'ready':job.photo_id?'failed':'missing';
   const finished=await db.rpc('swish_edge_commit_job',{p_batch_id:batchId,p_actor_id:ctx.user.id,p_job_id:job.id,p_claim_id:job.claim_id,p_run:run??null,p_error:run?.error??null});
   if(finished.error)throw new Error('Atomic outcome persistence failed; original and prior evidence retained');
   if(finished.data!==true)throw new EdgeAccessError(409,'Job lease expired or batch was cancelled. Stale artifacts are retained but cannot count as a benchmark result.');
   return edgeJson({jobId:job.id,status,run:run??null});
  }
  if(body.route==='review'){
   if(!['approve','reject'].includes(body.verdict)||typeof body.fixtureId!=='string')throw new EdgeAccessError(400,'Per-face verdict required');
   const batch=check(await db.from('swish_edge_batches').select('*').eq('id',id(body.batchId)).single(),'Batch missing');
   const result=check(await db.from('swish_edge_jobs').select('*').eq('batch_id',batch.id).eq('fixture_id',body.fixtureId).eq('version_id',batch.version_id).single(),'Face result missing');if(body.verdict==='approve'&&result.status!=='ready')throw new EdgeAccessError(409,'Cannot approve a failed or missing face');
   if(body.verdict==='approve'){const accepted=check(await db.from('swish_edge_runs').select('id').eq('job_id',result.id).eq('outcome','ready').single(),'Actual successful processing required before approving a face');if(!accepted)throw new EdgeAccessError(409,'Actual successful processing required');}
   check(await db.from('swish_edge_reviews').insert({batch_id:batch.id,fixture_id:body.fixtureId,actor_id:ctx.user.id,verdict:body.verdict,notes:String(body.notes??'').slice(0,2000)}),'Review persistence failed');return edgeJson({success:true});
  }
  if(body.route==='control'){
   if(typeof body.reason!=='string'||body.reason.trim().length<5||!Number.isInteger(body.revision))throw new EdgeAccessError(400,'Audit reason and current revision required');
   if(body.action!=='disable')assertEdgeVersion(body.versionId);
   if(['promote','rollback'].includes(body.action)){if(!compiledEdgeAvailable())throw new EdgeAccessError(409,'Verified compiled graph required');const batch=id(body.batchId),jobs=check(await db.from('swish_edge_jobs').select('id,version_id').eq('batch_id',batch),'Promotion outcomes unavailable');const outcomes=check(await db.from('swish_edge_runs').select('version_id,metrics').in('job_id',jobs.length?jobs.map((j:any)=>j.id):['00000000-0000-0000-0000-000000000000']),'Compiled evidence unavailable');const hashes=edgeBuildHashes();if(!outcomes.length||outcomes.some((r:any)=>!hashes[r.version_id]||r.metrics?.engineBuildHash!==hashes[r.version_id]||r.metrics?.sourceRevision!==EDGE_SOURCE_REVISION))throw new EdgeAccessError(409,'Benchmark was not processed with the currently deployed compiled graph. Rerun every face before promotion.');}
   const result=await db.rpc('swish_edge_set_control',{p_actor_id:ctx.user.id,p_action:body.action,p_version_id:body.versionId??null,p_batch_id:body.batchId??null,p_reason:body.reason,p_revision:body.revision});check(result,'Control denied: complete current benchmark and per-face approval required, or refresh the revision');return edgeJson({control:result.data});
  }
  throw new EdgeAccessError(400,'Unknown Evolution operation');
 }catch(error){console.error('[swish-edge-evolution] operation failed; production code unchanged');return edgeError(error);}
});



