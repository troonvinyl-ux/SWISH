// Existing owner-only Evolution routes. Production never reads these parameter drafts.
import {EDGE_PARAMETER_REGISTRY,validateEdgeParameters,isBaselineParameters} from './swishEdgeParameters.ts';
import {processParameterizedEdge,evaluateGroundTruth,sourcePolygonMask,LEARNING_ENGINE_REVISION} from './swishEdgeLearningEngine.ts';
import {planEdgePhotoTrial} from './swishEdgePhotoTrial.ts';
import {recommendEdgeParameters} from './swishEdgeLearningEvidence.ts';
import {edgeHash,decodeEdgeRaster,edgeBuildHashes,EDGE_SOURCE_REVISION} from './swishEdgeEngine.ts';
import {edgeDownload,edgePut,signedEdge} from './swishEdgeStorage.ts';
import {simplePolygon} from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_polygon.ts';
import {encode} from 'npm:fast-png@6.2.0';
import {EdgeAccessError} from './swishEdgeAuthorization.ts';
import {canUseArchivedOriginal} from './swishEdgeInput.ts';
import {REVIEW_COPY_REQUIRED,reviewCopyPath,decodeReviewCopy,sameReviewInput} from './swishEdgeReviewInput.ts';
const baselineId='00000000-0000-0000-0000-000000000203';
const canonical=(p:Record<string,number>)=>JSON.stringify(Object.keys(p).sort().map(k=>[k,p[k]]));
function check(r:any):any{if(r.error)throw new EdgeAccessError(409,r.error.message);return r.data;}
function uuid(v:unknown){if(typeof v!=='string'||! /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v))throw new EdgeAccessError(400,'Valid reference required');return v;}
async function audit(ctx:any,action:string,data:unknown){check(await ctx.admin.from('swish_edge_events').insert({actor_id:ctx.user.id,action,after_state:data,reason:'Explicit owner parameter operation; production unchanged'}));}
async function photoForOwner(ctx:any,photoId:string){if(ctx.isOwner!==true)throw new EdgeAccessError(403,'Trusted platform owner required');return check(await ctx.admin.from('swish_edge_photos').select('*').eq('id',uuid(photoId)).single());}
async function sourceBytes(ctx:any,photo:any){const bytes=await edgeDownload(ctx.admin,'swish-edge-originals',photo.original_path);if(await edgeHash(bytes)!==photo.source_sha256)throw new Error('Original hash mismatch');return bytes;}
// Only experimental previews may use a derived copy. Ground-truth masks and promotion
// benchmarks still read the immutable original. The input hash binds both preview runs.
async function reviewInput(ctx:any,photo:any,body:any){
 const original=await sourceBytes(ctx,photo);
 if(canUseArchivedOriginal(original)){
  if(body.processingInputHash&&body.processingInputHash!==photo.source_sha256)throw new EdgeAccessError(409,'Archived original is the required review input');
  return {bytes:original,hash:photo.source_sha256,mode:'archived-original'};
 }
 if(photo.user_id!==ctx.user.id)throw new EdgeAccessError(403,'Only the original owner may prepare a bounded review copy');
 if(body.imageDataUrl){
  const bytes=decodeReviewCopy(body.imageDataUrl),hash=await edgeHash(bytes);
  if(body.processingInputHash&&body.processingInputHash!==hash)throw new EdgeAccessError(409,'Review copy hash differs');
  await edgePut(ctx.admin,'swish-edge-experiments',reviewCopyPath(ctx.user.id,photo.id,hash),bytes,'image/jpeg');
  return {bytes,hash,mode:'bounded-copy'};
 }
 if(!body.processingInputHash)throw new EdgeAccessError(422,REVIEW_COPY_REQUIRED);
 const hash=body.processingInputHash,bytes=await edgeDownload(ctx.admin,'swish-edge-experiments',reviewCopyPath(ctx.user.id,photo.id,hash));
 if(await edgeHash(bytes)!==hash||!canUseArchivedOriginal(bytes))throw new EdgeAccessError(409,'Verified bounded review copy unavailable');
 return {bytes,hash,mode:'bounded-copy'};
}

// Reuse only the owner's completed, current-build immutable production benchmark.
async function baselineReference(ctx:any,photo:any,p:Record<string,number>,diagnostics:boolean){
 if(!isBaselineParameters(p))return undefined;
 const db=ctx.admin,build=edgeBuildHashes()['quad-2.0.2-production'];if(!build)return undefined;
 const rows=check(await db.from('swish_edge_runs').select('id,original_sha256,output_sha256,cutout_path,white_path,mask_path,metrics,defects').eq('user_id',ctx.user.id).eq('photo_id',photo.id).eq('version_id','quad-2.0.2-production').eq('outcome','ready').not('job_id','is',null).eq('original_sha256',photo.source_sha256).order('created_at',{ascending:false}).limit(10));
 for(const row of rows){const m=row.metrics;if(!m||m.sourceRevision!==EDGE_SOURCE_REVISION||m.engineBuildHash!==build||m.outputHash!==row.output_sha256||!m.checks||!Object.values(m.checks).every(v=>v===true))continue;
  if(![row.cutout_path,row.mask_path,row.white_path].every(path=>typeof path==='string'&&path.startsWith(ctx.user.id+'/')))continue;
  try{const cutout=await edgeDownload(db,'swish-edge-experiments',row.cutout_path);if(await edgeHash(cutout)!==row.output_sha256)continue;
   const mask=await edgeDownload(db,'swish-edge-experiments',row.mask_path),white=diagnostics?await edgeDownload(db,'swish-edge-experiments',row.white_path):new Uint8Array(0);
   return {cutout,mask,white,metrics:m,defects:Array.isArray(row.defects)?row.defects:[]};
  }catch{/* Missing archived artifact: fall back to normal frozen reference, never fabricate output. */}
 }
 return undefined;
}
async function profileForOwner(ctx:any,id:string){const p=check(await ctx.admin.from('swish_edge_parameter_profiles').select('*').eq('id',uuid(id)).single());if(p.engine_revision!==LEARNING_ENGINE_REVISION)throw new EdgeAccessError(409,'Load the current baseline or save a new parameter-v2 profile');validateEdgeParameters(p.parameters);return p;}
async function saveProfile(ctx:any,parameters:Record<string,number>,name:string){const p=check(await ctx.admin.from('swish_edge_parameter_profiles').insert({actor_id:ctx.user.id,name:name.trim().slice(0,100),parameters,engine_revision:LEARNING_ENGINE_REVISION}).select('*').single());await audit(ctx,'save_parameter_profile',{profileId:p.id,parameters});return p;}
async function reserve(ctx:any){const r=await ctx.admin.rpc('swish_edge_reserve',{p_user_id:ctx.user.id});if(r.error||r.data!==true)throw new EdgeAccessError(429,'Bounded experimental minute budget reached');}
// Round-robin silhouette coverage within each immutable split; recently verified originals participate.
function selectSamples(rows:any[],limit:number){const shapes=['irregular','hammered','clipped','polygonal','regular'],buckets=shapes.map(shape=>rows.filter(r=>r.silhouette===shape)),selected:any[]=[];for(let i=0;selected.length<limit&&buckets.some(b=>b.length>i);i++)for(const bucket of buckets)if(bucket[i]&&selected.length<limit)selected.push(bucket[i]);return selected;}
async function startJob(ctx:any,profile:any,kind:string,comparison?:Record<string,number>){
 const db=ctx.admin,active=check(await db.from('swish_edge_learning_jobs').select('id').eq('actor_id',ctx.user.id).in('status',['queued','running']).limit(1));if(active.length)throw new EdgeAccessError(429,'Complete or cancel the current parameter job first');
 const recent=await db.from('swish_edge_learning_jobs').select('id',{count:'exact',head:true}).eq('actor_id',ctx.user.id).gte('created_at',new Date(Date.now()-86400000).toISOString());check(recent);if((recent.count??0)>=4)throw new EdgeAccessError(429,'Daily learning budget is four bounded jobs');
 let manifest:any[]=[];
 if(kind==='benchmark'){
  const fixtures=check(await db.from('swish_edge_fixtures').select('*').order('id')),required=new Set(fixtures.filter((f:any)=>f.required).map((f:any)=>f.id));
  const expected=Array.from({length:8},(_,i)=>['obverse','reverse'].map(face=>`coin-${String(i+1).padStart(2,'0')}-${face}`)).flat();
  if(required.size!==16||expected.some(id=>!required.has(id))||fixtures.length>36)throw new EdgeAccessError(409,'All sixteen exact benchmark face slots are required');
  for(const f of fixtures){const rows=check(await db.from('swish_edge_fixture_images').select('photo_id').eq('fixture_id',f.id).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1));manifest.push({fixtureId:f.id,photoId:rows[0]?.photo_id??null,split:'validation'});}
 }else{
  const rows=check(await db.from('swish_edge_learning_samples').select('*').eq('consented',true).not('verified_at','is',null).not('verified_by','is',null).not('mask_sha256','is',null).order('verified_at',{ascending:false}).limit(500));
  const photos=rows.length?check(await db.from('swish_edge_photos').select('id,source_sha256').in('id',rows.map((r:any)=>r.photo_id))):[],hashes=new Map<string,string>(photos.map((p:any)=>[p.id,p.source_sha256])),seen=new Set<string>();
  const unique=rows.filter((r:any)=>{const hash=hashes.get(r.photo_id);if(!hash||seen.has(hash))return false;seen.add(hash);return true;});
  const training=selectSamples(unique.filter((r:any)=>r.split==='training'),10),validation=selectSamples(unique.filter((r:any)=>r.split==='validation'),10);
  if(!training.length||!validation.length)throw new EdgeAccessError(409,'Separate consented, verified training and validation masks are required');
  manifest=[...training,...validation].map((r:any)=>({photoId:r.photo_id,split:r.split,silhouette:r.silhouette,maskPath:r.mask_path,maskHash:r.mask_sha256}));
 }
 const candidates:Record<string,number>[]=[profile.parameters];
 if(comparison){if(kind!=='benchmark'||!isBaselineParameters(validateEdgeParameters(profile.parameters)))throw new EdgeAccessError(400,'A comparison requires the immutable baseline');candidates.push(validateEdgeParameters(comparison));}
 if(kind==='optimise'){
  const history=await db.from('swish_edge_learning_jobs').select('id',{count:'exact',head:true}).eq('actor_id',ctx.user.id).eq('kind','optimise');check(history);
  // Three controls per job, at most seven candidates. Rotate through the full registry,
  // not just three hard-coded controls. Hold-out data never chooses candidate values.
  const specs=EDGE_PARAMETER_REGISTRY,offset=((history.count??0)*3)%specs.length;
  for(let i=0;i<3;i++){const spec=specs[(offset+i)%specs.length];for(const sign of [-1,1]){const value=Number((profile.parameters[spec.key]+sign*spec.step).toFixed(6));if(value<spec.min||value>spec.max)continue;try{candidates.push(validateEdgeParameters({...profile.parameters,[spec.key]:value}));}catch{/* Invalid coupled arc setting is not a candidate. */}}}
 }
 const rejected=check(await db.from('swish_edge_parameter_suggestions').select('recommended_parameters').eq('actor_id',ctx.user.id).eq('status','rejected'));
 const accepted=comparison?candidates:candidates.filter((p,i)=>i===0||!rejected.some((r:any)=>canonical(r.recommended_parameters)===canonical(p)));
 const job=check(await db.from('swish_edge_learning_jobs').insert({actor_id:ctx.user.id,profile_id:profile.id,engine_revision:LEARNING_ENGINE_REVISION,kind,manifest,candidates:accepted}).select('*').single());
 await audit(ctx,'queue_parameter_'+kind,{jobId:job.id,samples:manifest.length,candidates:accepted.length});return job;
}
async function persistSuggestions(ctx:any,job:any){if(job.engine_revision!==LEARNING_ENGINE_REVISION)return;for(const recommendation of recommendEdgeParameters(job)){const existing=check(await ctx.admin.from('swish_edge_parameter_suggestions').select('id,recommended_parameters').eq('job_id',job.id));if(existing.some((r:any)=>canonical(r.recommended_parameters)===canonical(recommendation.recommendedParameters)))continue;const inserted=await ctx.admin.from('swish_edge_parameter_suggestions').insert({actor_id:ctx.user.id,job_id:job.id,current_parameters:recommendation.currentParameters,recommended_parameters:recommendation.recommendedParameters,evidence:recommendation.evidence});if(inserted.error&&inserted.error.code!=='23505')check(inserted);}}
// Photo review accepts persisted owner-scoped run IDs, never client-supplied measurements.
async function trialRun(ctx:any,photo:any,runId:unknown){
 const r=check(await ctx.admin.from('swish_edge_parameter_runs').select('*').eq('id',uuid(runId)).eq('actor_id',ctx.user.id).eq('photo_id',photo.id).single());
 if(r.source_sha256!==photo.source_sha256||r.metrics?.parameterRevision!==LEARNING_ENGINE_REVISION||r.metrics?.sourceUnchanged!==true||!r.artifact_root?.startsWith(ctx.user.id+'/parameters/')||!r.metrics?.checks||!['sourceUnchanged','foregroundPresent','transparencyPresent','closeCrop'].every(k=>r.metrics.checks[k]===true))throw new EdgeAccessError(409,'A current verified photo preview is required');
 return r;
}
async function trialPlan(ctx:any,photo:any,baseline:any){
 if(photo.user_id!==ctx.user.id)throw new EdgeAccessError(403,'Automatic photo trials require your own archived original');
 if(!isBaselineParameters(validateEdgeParameters(baseline.parameters))||baseline.metrics?.baselineIdentical!==true)throw new EdgeAccessError(409,'A frozen baseline preview is required');
 const cutout=await edgeDownload(ctx.admin,'swish-edge-experiments',baseline.artifact_root+'/transparent.png');
 if(await edgeHash(cutout)!==baseline.metrics.outputHash)throw new EdgeAccessError(409,'Baseline output hash differs');
 const input=await reviewInput(ctx,photo,{processingInputHash:baseline.metrics.processingInputHash});
 return planEdgePhotoTrial(decodeEdgeRaster(input.bytes),decodeEdgeRaster(cutout),baseline.metrics.sourceBounds);
}
async function trialDecision(ctx:any,photoId:string,baselineRunId:string){
 const rows=check(await ctx.admin.from('swish_edge_events').select('action,after_state').eq('actor_id',ctx.user.id).in('action',['photo_trial_approved','photo_trial_rejected']).contains('after_state',{photoId,baselineRunId}).order('created_at',{ascending:false}).limit(1));
 return rows[0]??null;
}
export async function handleEdgeLearning(ctx:any,body:Record<string,any>):Promise<any|null>{
 const db=ctx.admin,route=body.route;
 if(!['continuous_learning','learning_worker','parameters','save_parameters','save_profile','preview_parameters','original_info','photo_trial_plan','photo_trial_decision','consent_sample','verify_mask','start_learning','cancel_learning','learning_step','suggestion_action'].includes(route))return null;
 if(ctx.isOwner!==true)throw new EdgeAccessError(403,'Trusted platform owner required');
 if(route==='parameters'){
  const [registry,profiles,draft,photos,samples,jobs,settings]=await Promise.all([db.from('swish_edge_parameter_registry').select('*').order('key'),db.from('swish_edge_parameter_profiles').select('*').eq('engine_revision',LEARNING_ENGINE_REVISION).order('created_at',{ascending:false}).limit(100),db.from('swish_edge_parameter_drafts').select('*').eq('actor_id',ctx.user.id).maybeSingle(),db.from('swish_edge_photos').select('*').order('created_at',{ascending:false}).limit(100),db.from('swish_edge_learning_samples').select('*'),db.from('swish_edge_learning_jobs').select('*').eq('actor_id',ctx.user.id).order('created_at',{ascending:false}).limit(10),db.from('swish_edge_learning_settings').select('*').eq('actor_id',ctx.user.id).maybeSingle()]);[registry,profiles,draft,photos,samples,jobs,settings].forEach(check);
  const specs=registry.data.map((r:any)=>({key:r.key,label:r.label,group:r.group_name,baseline:Number(r.baseline),min:Number(r.minimum),max:Number(r.maximum),step:Number(r.increment),unit:r.unit,toggle:r.toggle}));
  if(specs.length!==EDGE_PARAMETER_REGISTRY.length||EDGE_PARAMETER_REGISTRY.some(p=>{const r=specs.find((v:any)=>v.key===p.key);return !r||['baseline','min','max','step'].some(k=>r[k]!==p[k as keyof typeof p]);}))throw new EdgeAccessError(409,'Database and compiled parameter registries differ');
  for(const job of jobs.data)if(job.status==='complete')await persistSuggestions(ctx,job);
  const suggestions=check(await db.from('swish_edge_parameter_suggestions').select('*').eq('actor_id',ctx.user.id).order('created_at',{ascending:false}).limit(40));
  return {registry:specs,profiles:profiles.data,draft:draft.data,photos:await Promise.all(photos.data.filter((p:any)=>p.user_id===ctx.user.id||samples.data.some((s:any)=>s.photo_id===p.id&&s.consented&&s.verified_at)).map(async(p:any)=>({...p,originalUrl:await signedEdge(db,'swish-edge-originals',p.original_path)}))),samples:samples.data,jobs:jobs.data,suggestions,baselineId,engineRevision:LEARNING_ENGINE_REVISION,settings:settings.data,workerRevision:'lab-worker-reference-v1'};
 }
 if(route==='original_info'){const photo=await photoForOwner(ctx,body.photoId),source=decodeEdgeRaster(await sourceBytes(ctx,photo));return {photoId:photo.id,width:source.width,height:source.height,sourceHash:photo.source_sha256};}
 if(route==='photo_trial_plan'||route==='photo_trial_decision'){
  const photo=await photoForOwner(ctx,body.photoId);
  if(photo.user_id!==ctx.user.id)throw new EdgeAccessError(403,'Automatic photo trials require your own archived original');
  const baseline=await trialRun(ctx,photo,body.baselineRunId),plan=await trialPlan(ctx,photo,baseline);
  const previous=await trialDecision(ctx,photo.id,baseline.id);
  const control=check(await db.from('swish_edge_control').select('enabled,production_id').eq('id',true).single());
  if(route==='photo_trial_plan'){
   const previousJob=previous?.after_state?.jobId?check(await db.from('swish_edge_learning_jobs').select('*').eq('id',previous.after_state.jobId).eq('actor_id',ctx.user.id).maybeSingle()):null;
   return {plan,previous,job:previousJob,productionId:control.production_id,productionEnabled:control.enabled};
  }
  if(!['approve','reject'].includes(body.action))throw new EdgeAccessError(400,'Approve or reject required');
  if(previous){
   const priorAction=previous.action==='photo_trial_approved'?'approve':'reject';
   if(priorAction!==body.action||previous.after_state?.candidateRunId!==body.candidateRunId)throw new EdgeAccessError(409,'This photo trial already received a different decision');
   const job=previous.after_state?.jobId?check(await db.from('swish_edge_learning_jobs').select('*').eq('id',previous.after_state.jobId).eq('actor_id',ctx.user.id).maybeSingle()):null;
   return {decision:priorAction,job};
  }
  const candidate=await trialRun(ctx,photo,body.candidateRunId);
  if(!plan.parameters||canonical(validateEdgeParameters(candidate.parameters))!==canonical(plan.parameters)||candidate.metrics?.baselineIdentical!==false||candidate.metrics?.sourceMaskExact!==true)throw new EdgeAccessError(409,'Current photo-specific trial and verified candidate output required');
  if(!sameReviewInput(candidate.metrics.processingInputHash,baseline.metrics.processingInputHash,photo.source_sha256))throw new EdgeAccessError(409,'Baseline and candidate must use the same photograph copy');
  if(candidate.metrics.outputHash===baseline.metrics.outputHash)throw new EdgeAccessError(409,'Candidate did not change the image');
  const artifact=await edgeDownload(db,'swish-edge-experiments',candidate.artifact_root+'/transparent.png');
  if(await edgeHash(artifact)!==candidate.metrics.outputHash)throw new EdgeAccessError(409,'Candidate output hash differs');
  const evidence={photoId:photo.id,baselineRunId:baseline.id,candidateRunId:candidate.id,parameters:plan.parameters,baselineOutputHash:baseline.metrics.outputHash,candidateOutputHash:candidate.metrics.outputHash,processingInputHash:baseline.metrics.processingInputHash??photo.source_sha256,inputMode:baseline.metrics.inputMode??'archived-original'};
  if(body.action==='reject'){await audit(ctx,'photo_trial_rejected',evidence);return {decision:'reject',job:null};}
  // A visual yes authorises a paired benchmark, not the global production engine.
  // No arbitrary profile may bypass the frozen-version promotion contract.
  if(control.production_id!=='quad-2.0.2-production')throw new EdgeAccessError(409,'The live version differs from this frozen baseline; benchmark the current live version first');
  const fixtures=check(await db.from('swish_edge_fixtures').select('id').eq('required',true));
  const ids=fixtures.map((f:any)=>f.id);const supplied=check(await db.from('swish_edge_fixture_images').select('fixture_id').in('fixture_id',ids));
  if(ids.length!==16||new Set(supplied.map((f:any)=>f.fixture_id)).size!==16)throw new EdgeAccessError(409,'All sixteen benchmark originals must be attached before approval can queue the comparison');
  const baseProfile=await profileForOwner(ctx,baselineId);
  const job=await startJob(ctx,baseProfile,'benchmark',plan.parameters);
  await audit(ctx,'photo_trial_approved',{...evidence,jobId:job.id});
  return {decision:'approve',job};
 }
 if(route==='save_parameters')return {draft:check(await db.rpc('swish_edge_save_parameter_draft',{p_actor:ctx.user.id,p_parameters:validateEdgeParameters(body.parameters),p_revision:body.revision??null}))};
 if(route==='save_profile'){if(typeof body.name!=='string'||!body.name.trim())throw new EdgeAccessError(400,'Profile name required');return {profile:await saveProfile(ctx,validateEdgeParameters(body.parameters),body.name)};}
 if(route==='preview_parameters'){
  const p=validateEdgeParameters(body.parameters),photo=await photoForOwner(ctx,body.photoId),input=await reviewInput(ctx,photo,body),hash=await edgeHash(new TextEncoder().encode(JSON.stringify({parameters:canonical(p),source:photo.source_sha256,...(input.mode==='bounded-copy'?{input:input.hash}:{}),engine:LEARNING_ENGINE_REVISION}))),prior=check(await db.from('swish_edge_parameter_runs').select('*').eq('actor_id',ctx.user.id).eq('photo_id',photo.id).eq('parameter_hash',hash).limit(1));let run=prior[0];
  if(!run){await reserve(ctx);const out=await processParameterizedEdge(input.bytes,p,{reference:input.mode==='archived-original'?await baselineReference(ctx,photo,p,true):undefined}),root=`${ctx.user.id}/parameters/${hash}`;for(const [name,bytes] of Object.entries({transparent:out.cutout,white:out.white,mask:out.mask,analysis:out.analysis,boundary:out.boundary}))await edgePut(db,'swish-edge-experiments',root+'/'+name+'.png',bytes,'image/png');run=check(await db.from('swish_edge_parameter_runs').insert({actor_id:ctx.user.id,photo_id:photo.id,parameters:p,parameter_hash:hash,source_sha256:photo.source_sha256,artifact_root:root,metrics:{...out.metrics,inputMode:input.mode,processingInputHash:input.hash,baselineIdentical:out.baselineIdentical,outputHash:await edgeHash(out.cutout)}}).select('*').single());}
  const urls:any={original:await signedEdge(db,'swish-edge-originals',photo.original_path)};for(const name of ['transparent','white','mask','analysis','boundary'])urls[name]=await signedEdge(db,'swish-edge-experiments',run.artifact_root+'/'+name+'.png');return {run,urls};
 }
 if(route==='consent_sample'){
  const photo=await photoForOwner(ctx,body.photoId);if(photo.user_id!==ctx.user.id)throw new EdgeAccessError(403,'Only the original photograph owner may grant or withdraw consent');
  const old=check(await db.from('swish_edge_learning_samples').select('*').eq('photo_id',photo.id).maybeSingle());
  if(body.consented!==true){if(old)check(await db.from('swish_edge_learning_samples').update({consented:false}).eq('photo_id',photo.id));await audit(ctx,'learning_consent',{photoId:photo.id,consented:false});return {success:true};}
  if(!['training','validation'].includes(body.split)||!['regular','irregular','hammered','clipped','polygonal'].includes(body.silhouette))throw new EdgeAccessError(400,'Dataset split and silhouette required');if(old&&old.split!==body.split)throw new EdgeAccessError(409,'Dataset split is immutable; select the existing split');
  check(await db.from('swish_edge_learning_samples').upsert({photo_id:photo.id,consented_by:ctx.user.id,consented:true,split:body.split,silhouette:body.silhouette}));await audit(ctx,'learning_consent',{photoId:photo.id,consented:true,split:body.split});return {success:true};
 }
 if(route==='verify_mask'){
  const photo=await photoForOwner(ctx,body.photoId),sample=check(await db.from('swish_edge_learning_samples').select('*').eq('photo_id',photo.id).eq('consented',true).single());if(!sample||photo.user_id!==sample.consented_by)throw new EdgeAccessError(403,'Original owner consent required');if(sample.correction_event_id)throw new EdgeAccessError(409,'Review the submitted correction in the contribution queue instead');
  const source=decodeEdgeRaster(await sourceBytes(ctx,photo));if(!Array.isArray(body.boundary)||body.boundary.length<3||body.boundary.length>2000)throw new EdgeAccessError(400,'Corrected source-coordinate polygon required');
  const points=body.boundary.map((p:any)=>{if(!Number.isFinite(p?.x)||!Number.isFinite(p?.y)||p.x<0||p.x>=source.width||p.y<0||p.y>=source.height)throw new EdgeAccessError(400,'Boundary outside the original');return {x:p.x,y:p.y};});
  if(!simplePolygon(points))throw new EdgeAccessError(400,'Corrected boundary crosses itself');const truth=sourcePolygonMask(points,source.width,source.height);if(!truth.some(v=>v))throw new EdgeAccessError(400,'Ground truth has no foreground');
  const mask=encode({width:source.width,height:source.height,data:Uint8Array.from(truth,v=>v*255),channels:1,depth:8}),hash=await edgeHash(mask),path=`${ctx.user.id}/ground-truth/${photo.id}/${hash}.png`;
  await edgePut(db,'swish-edge-experiments',path,mask,'image/png');check(await db.from('swish_edge_learning_samples').update({mask_path:path,mask_sha256:hash,verified_by:ctx.user.id,verified_at:new Date().toISOString()}).eq('photo_id',photo.id).eq('consented',true));await audit(ctx,'verified_ground_truth',{photoId:photo.id,maskHash:hash,points:points.length});return {success:true,maskUrl:await signedEdge(db,'swish-edge-experiments',path)};
 }
 if(route==='continuous_learning'){
  const enabled=body.enabled===true,profile=enabled?await profileForOwner(ctx,body.profileId):null;if(enabled)check(await db.from('swish_edge_learning_settings').upsert({actor_id:ctx.user.id,enabled:true,profile_id:profile.id,updated_at:new Date().toISOString()}));else check(await db.from('swish_edge_learning_settings').update({enabled:false,updated_at:new Date().toISOString()}).eq('actor_id',ctx.user.id));await audit(ctx,'continuous_learning',{enabled,profileId:profile?.id??null});return {success:true};
 }
 if(route==='start_learning'){if(!['optimise','benchmark'].includes(body.kind))throw new EdgeAccessError(400,'Optimise or benchmark required');return {job:await startJob(ctx,await profileForOwner(ctx,body.profileId??baselineId),body.kind)};}
 if(route==='cancel_learning'){check(await db.from('swish_edge_learning_jobs').update({status:'cancelled',claim_id:null,lease_until:null}).eq('id',uuid(body.jobId)).eq('actor_id',ctx.user.id).in('status',['queued','running']));await audit(ctx,'cancel_parameter_job',{jobId:body.jobId});return {success:true};}
 if(route==='learning_worker'){
  const settings=check(await db.from('swish_edge_learning_settings').select('*').eq('actor_id',ctx.user.id).maybeSingle());let active=check(await db.from('swish_edge_learning_jobs').select('*').eq('actor_id',ctx.user.id).in('status',['queued','running']).limit(1));
  if(!active.length&&settings?.enabled){const latest=check(await db.from('swish_edge_learning_samples').select('verified_at').eq('consented',true).not('verified_at','is',null).order('verified_at',{ascending:false}).limit(1)),previous=check(await db.from('swish_edge_learning_jobs').select('created_at').eq('actor_id',ctx.user.id).eq('profile_id',settings.profile_id).eq('kind','optimise').order('created_at',{ascending:false}).limit(1));if(latest.length&&(!previous.length||latest[0].verified_at>previous[0].created_at)){const eligible=check(await db.from('swish_edge_learning_samples').select('split').eq('consented',true).not('verified_at','is',null));if(eligible.some((s:any)=>s.split==='training')&&eligible.some((s:any)=>s.split==='validation'))active=[await startJob(ctx,await profileForOwner(ctx,settings.profile_id),'optimise')];}}
  if(!active.length)return {idle:true};return handleEdgeLearning(ctx,{route:'learning_step',jobId:active[0].id});
 }
 if(route==='learning_step'){
  if(body.jobId){const row=check(await db.from('swish_edge_learning_jobs').select('engine_revision').eq('id',uuid(body.jobId)).eq('actor_id',ctx.user.id).single());if(row.engine_revision!==LEARNING_ENGINE_REVISION)throw new EdgeAccessError(409,'Cancel the old-revision job and start a parameter-v2 job');}
  await reserve(ctx);const job=check(await db.rpc('swish_edge_claim_learning',{p_actor:ctx.user.id,p_job:body.jobId?uuid(body.jobId):null}));if(!job)return {idle:true};
  const n=job.manifest.length,candidate=Math.floor(job.cursor/n),item=job.manifest[job.cursor%n];let result:any={cursor:job.cursor,candidate,photoId:item.photoId,fixtureId:item.fixtureId,split:item.split,silhouette:item.silhouette,status:'failed'};
  try{
   if(job.engine_revision!==LEARNING_ENGINE_REVISION)throw new Error('Current parameter revision required');if(!item.photoId)throw new Error('Missing benchmark original');const photo=await photoForOwner(ctx,item.photoId);
   if(job.kind==='optimise'){const s=check(await db.from('swish_edge_learning_samples').select('*').eq('photo_id',photo.id).maybeSingle());if(!s?.consented||!s.verified_at||!s.verified_by||s.split!==item.split||s.mask_sha256!==item.maskHash||s.mask_path!==item.maskPath)throw new Error('Consent withdrawn or verified ground truth changed');}
   const started=performance.now(),p=validateEdgeParameters(job.candidates[candidate]),out=await processParameterizedEdge(await sourceBytes(ctx,photo),p,{reference:await baselineReference(ctx,photo,p,false),diagnostics:false}),metrics:any={...out.metrics,processingMs:Math.round(performance.now()-started),outputHash:await edgeHash(out.cutout)};
   if(metrics.sourceMaskExact!==true||!Object.values(out.metrics.checks).every(v=>v===true))throw new Error('Exact source mask or experimental safety gate failed');
   if(item.maskPath){const bytes=await edgeDownload(db,'swish-edge-experiments',item.maskPath);if(await edgeHash(bytes)!==item.maskHash)throw new Error('Verified mask hash mismatch');const mask=decodeEdgeRaster(bytes);if(mask.width!==out.source.width||mask.height!==out.source.height)throw new Error('Verified mask coordinates differ');Object.assign(metrics,evaluateGroundTruth(out.fullMask,Uint8Array.from({length:mask.width*mask.height},(_,i)=>mask.data[i*4]>127?1:0),mask.width,mask.height));}
   const root=`${ctx.user.id}/learning/${job.id}/${job.cursor}/${job.claim_id}`;await edgePut(db,'swish-edge-experiments',root+'/transparent.png',out.cutout,'image/png');await edgePut(db,'swish-edge-experiments',root+'/mask.png',out.mask,'image/png');result={...result,status:'ready',metrics,artifactRoot:root,sourceHash:photo.source_sha256,parameters:job.candidates[candidate]};
  }catch(e){result.error=e instanceof Error?e.message:'Learning failed';}
  const committed=check(await db.rpc('swish_edge_commit_learning',{p_actor:ctx.user.id,p_job:job.id,p_claim:job.claim_id,p_result:result}));if(committed!==true)throw new EdgeAccessError(409,'Expired or cancelled lease; stale output does not count');const fresh=check(await db.from('swish_edge_learning_jobs').select('*').eq('id',job.id).single());await persistSuggestions(ctx,fresh);return {job:fresh,result,idle:fresh.status==='complete'};
 }
 if(route==='suggestion_action'){
  if(!['previewed','applied','rejected'].includes(body.action))throw new EdgeAccessError(400,'Invalid suggestion action');const row=check(await db.from('swish_edge_parameter_suggestions').select('*').eq('id',uuid(body.suggestionId)).eq('actor_id',ctx.user.id).single());validateEdgeParameters(row.recommended_parameters);check(await db.from('swish_edge_parameter_suggestions').update({status:body.action}).eq('id',row.id));await audit(ctx,'parameter_suggestion_'+body.action,{id:row.id,evidence:row.evidence});return {suggestion:{...row,status:body.action},parameters:row.recommended_parameters};
 }
 return null;
}
// Bounded runtime work; the scheduled authenticated worker is the durable backstop.
export async function continueEdgeLearning(ctx:any){try{await handleEdgeLearning(ctx,{route:'learning_worker'});}catch(e){console.error('[swish-edge-evolution] bounded learning worker paused',e instanceof EdgeAccessError?e.status:'processing');}}

