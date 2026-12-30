// Human-confirmed correction publication and opt-in evidence, not detector production approval.
import {encode} from 'npm:fast-png@6.2.0';
import {EdgeAccessError} from './swishEdgeAuthorization.ts';
import {decodeEdgeRaster,edgeHash,whitePresentation} from './swishEdgeEngine.ts';
import {edgeDownload,edgePut,signedEdge} from './swishEdgeStorage.ts';
import {renderOutline,PRECISION_REVISION} from './swishPrecisionGeometry.ts';
import {SMART_STUDIO_VERSION} from './smartStudio.ts';
export const savedAction='precision_outline_saved_v1',attachedAction='precision_outline_attached_v1';
const traceAction='adaptive_lab_trace_v1',bucket='swish-edge-experiments';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const hex=/^[a-f0-9]{64}$/;
function id(v:unknown){if(typeof v!=='string'||!uuid.test(v))throw new EdgeAccessError(400,'Valid correction or item reference required');return v;}
function checked(r:any,message='Precision evidence unavailable'){if(r.error||!r.data)throw new EdgeAccessError(409,message);return r.data;}
async function event(db:any,eventId:unknown,actor?:string){
 let q=db.from('swish_edge_events').select('id,action,actor_id,after_state').eq('id',id(eventId));
 if(actor)q=q.eq('actor_id',actor);
 return checked(await q.single());
}
async function audit(ctx:any,action:string,state:unknown){checked(await ctx.admin.from('swish_edge_events').insert({actor_id:ctx.user.id,action,after_state:state,reason:'Explicit human outline selection or learning contribution; frozen engine unchanged'}).select('id').single());}
async function verifiedCorrection(db:any,e:any,photo:any){
 const s=e.after_state,adaptive=e.action===traceAction;
 if(![savedAction,traceAction].includes(e.action)||s.humanConfirmed!==true||(adaptive?s.precisionRevision:s.revision)!==PRECISION_REVISION||s.sourceHash!==photo.source_sha256||e.actor_id!==photo.user_id||(!adaptive&&(s.photoId!==photo.id||s.tenantId!==photo.tenant_id)))throw new EdgeAccessError(403,'Correction does not belong to this original');
 const inputBucket=adaptive?'swish-edge-originals':s.inputBucket,inputPath=adaptive?photo.original_path:s.inputPath,inputHash=adaptive?photo.source_sha256:s.inputHash,mode=adaptive?'archived-original':s.inputMode;
 if(!['archived-original','bounded-copy'].includes(mode)||!hex.test(inputHash)||typeof inputPath!=='string'||!inputPath.startsWith(photo.user_id+'/')||(mode==='archived-original'&&(inputBucket!=='swish-edge-originals'||inputHash!==photo.source_sha256||inputPath!==photo.original_path))||(mode==='bounded-copy'&&(inputBucket!==bucket||!inputPath.startsWith(photo.user_id+'/precision/'+photo.tenant_id+'/'))))throw new EdgeAccessError(409,'Unverified correction raster');
 const sourceBytes=await edgeDownload(db,inputBucket,inputPath);if(await edgeHash(sourceBytes)!==inputHash)throw new EdgeAccessError(409,'Correction input changed');
 const source=decodeEdgeRaster(sourceBytes),rendered=renderOutline(source,s.points),png=encode({...rendered.cutout,channels:4,depth:8}),cutoutPath=adaptive?s.path:s.cutoutPath;
 if(typeof cutoutPath!=='string'||!cutoutPath.startsWith(photo.user_id+'/')||await edgeHash(png)!==s.cutoutHash||await edgeHash(await edgeDownload(db,bucket,cutoutPath))!==s.cutoutHash)throw new EdgeAccessError(409,'Saved correction does not match the confirmed rim');
 return {source,rendered,png,mode,inputHash,cutoutPath,cutoutHash:s.cutoutHash};
}
async function photoForEvent(ctx:any,tenantId:string,e:any){
 if(e.action===traceAction&&ctx.isOwner!==true)throw new EdgeAccessError(403,'Owner benchmark reference required');
 let q=ctx.admin.from('swish_edge_photos').select('*').eq('user_id',ctx.user.id).eq('tenant_id',tenantId).eq('source_sha256',e.after_state?.sourceHash);
 if(e.action===savedAction)q=q.eq('id',e.after_state.photoId);
 return checked(await q.single(),'Matching archived original not found');
}
/** Same source bytes only; old benchmark traces can be reused without redrawing. */
export async function existingPrecisionCorrection(ctx:any,tenantId:string,photo:any){
 const db=ctx.admin,actions=ctx.isOwner?[savedAction,traceAction]:[savedAction];
 const rows=checked(await db.from('swish_edge_events').select('id,action,actor_id,after_state').eq('actor_id',ctx.user.id).in('action',actions).contains('after_state',{sourceHash:photo.source_sha256,humanConfirmed:true}).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(10));
 const e=rows.find((r:any)=>r.action===traceAction||r.after_state.tenantId===tenantId&&r.after_state.photoId===photo.id);
 if(!e)return null;
 const s=e.after_state,p=e.action===traceAction?s.path:s.cutoutPath;
 if(typeof p!=='string'||!p.startsWith(ctx.user.id+'/'))return null;
 const sample=await db.from('swish_edge_learning_samples').select('consented,correction_event_id,precision_review_status').eq('photo_id',photo.id).maybeSingle();
 return {correctionId:e.id,transparentUrl:await signedEdge(db,bucket,p),sourceHash:photo.source_sha256,inputMode:e.action===traceAction?'archived-original':s.inputMode,contributionEligible:e.action===savedAction&&s.inputMode==='archived-original',learningConsented:sample.data?.consented===true&&!!sample.data?.correction_event_id};
}
function canonicalPath(db:any,uri:unknown,itemId:string){
 if(typeof uri!=='string')throw new EdgeAccessError(400,'Canonical original required');
 const prefix='/storage/v1/object/public/item-images/',url=new URL(uri),offset=url.pathname.indexOf(prefix);
 if(offset!==0||url.search||url.hash||url.username||url.password)throw new EdgeAccessError(400,'Canonical item image required');
 const path=decodeURIComponent(url.pathname.slice(prefix.length));
 if(!path.startsWith(itemId+'/')||path.includes('..')||db.storage.from('item-images').getPublicUrl(path).data.publicUrl!==uri)throw new EdgeAccessError(409,'Original is not the saved item image');
 return path;
}
/** Link only after canonical inventory save. Never edit media, listing selection or production state. */
export async function attachPrecisionCorrection(ctx:any,tenantId:string,body:any){
 if(body.confirm!==true)throw new EdgeAccessError(400,'Choose the corrected image explicitly');
 const itemId=id(body.itemId),e=await event(ctx.admin,body.correctionId,ctx.user.id),photo=await photoForEvent(ctx,tenantId,e),originalUri=body.originalUri;
 const read=async()=>checked(await ctx.userClient.from('items').select('id,tenant_id,specialist_id,media,attributes,updated_at').eq('id',itemId).eq('tenant_id',tenantId).single(),'Saved inventory item not available');
 const row=await read();
 const niche=await ctx.userClient.rpc('swish_specialist_niche',{p_specialist:row.specialist_id});
 // Existing scope is already verified; the actual item must be a coin niche too.
 if(niche.error||niche.data!=='coins')throw new EdgeAccessError(403,'Coin inventory item required');
 if(!Array.isArray(row.media)||!row.media.includes(originalUri))throw new EdgeAccessError(409,'Original is not linked to this item');
 const path=canonicalPath(ctx.admin,originalUri,itemId);
 if(await edgeHash(await edgeDownload(ctx.admin,'item-images',path))!==photo.source_sha256)throw new EdgeAccessError(409,'Saved original bytes differ from the traced original. Redraw from the saved inventory photo instead.');
 const correction=await verifiedCorrection(ctx.admin,e,photo);
 const cacheKey=await edgeHash(new TextEncoder().encode(JSON.stringify([tenantId,ctx.user.id,itemId,originalUri,e.id,correction.cutoutHash,'precision-presentation-v1'])));
 const root=`${tenantId}/studio/${ctx.user.id}/coins/precision/${cacheKey}`,store=ctx.admin.storage.from('item-images');
 const white=encode({...whitePresentation(correction.rendered.cutout),channels:4,depth:8});
 await edgePut(ctx.admin,'item-images',root+'/transparent.png',correction.png,'image/png');
 await edgePut(ctx.admin,'item-images',root+'/presentation.png',white,'image/png');
 const transparentUri=store.getPublicUrl(root+'/transparent.png').data.publicUrl,enhancedUri=store.getPublicUrl(root+'/presentation.png').data.publicUrl;
 const metadata={version:SMART_STUDIO_VERSION,status:'ready',approved:true,originalUri,enhancedUri,transparentUri,variants:{transparentPng:transparentUri,whitePng:enhancedUri},sourceHash:photo.source_sha256,processingInputHash:correction.inputHash,inputMode:correction.mode,cacheKey,correctionId:e.id,engineEndpoint:'swish-edge-remove-background',manualVerified:true,manualPreferred:true,precisionRevision:PRECISION_REVISION,confidence:0,warnings:['Human-confirmed outer rim; original retained. Not an automatic detector result.'],quality:{method:'manual-outline',sourcePixelsOnly:true,presentationVersion:'precision-presentation-v1',completeness:'User confirmed outline',boundary:'Human-drawn or fitted rim',detailCheck:'Original raster pixels only',background:'white_centered',checks:{sourceUnchanged:true,foregroundPresent:true,transparencyPresent:true,closeCrop:true}}};
 const proof={tenantId,itemId,originalUri,sourceHash:photo.source_sha256,correctionId:e.id,cacheKey,transparentUri,enhancedUri,transparentHash:correction.cutoutHash,whiteHash:await edgeHash(white)};
 // Server-only event is the listing provenance, not an editable item metadata flag.
 await audit(ctx,attachedAction,proof);
 for(let i=0;i<3;i++){
  const fresh=i===0?row:await read();
  if(!fresh.media?.includes(originalUri))throw new EdgeAccessError(409,'Original no longer linked');
  const attrs={...(fresh.attributes??{})},entries={...(attrs._smart_studio_images??{})};
  // Keep automatic evidence and previously created artefacts; only one selected human correction per original.
  for(const key of Object.keys(entries))if(entries[key]?.originalUri===originalUri&&entries[key]?.quality?.method==='manual-outline')entries[key]={...entries[key],manualPreferred:false};
  entries['precision_'+cacheKey]=metadata;attrs._smart_studio_images=entries;
  const updated=await ctx.userClient.from('items').update({attributes:attrs}).eq('id',itemId).eq('tenant_id',tenantId).eq('updated_at',fresh.updated_at).select('id,media,attributes').maybeSingle();
  if(updated.error)throw new EdgeAccessError(409,'Corrected photo could not be linked; original retained');
  if(updated.data){if(!updated.data.media?.includes(originalUri)||updated.data.attributes?._smart_studio_images?.['precision_'+cacheKey]?.enhancedUri!==enhancedUri)throw new EdgeAccessError(409,'Correction readback differs');return {success:true,metadata};}
 }
 throw new EdgeAccessError(409,'Inventory changed; retry linking the same correction');
}
export async function verifyPrecisionMarketplacePhoto(db:any,entry:any,uri:string,itemId:string,tenantId:string,originals:string[]){
 try{
  if(!originals.includes(entry.originalUri)||![entry.enhancedUri,entry.transparentUri].includes(uri))return false;
  const rows=checked(await db.from('swish_edge_events').select('after_state').eq('action',attachedAction).contains('after_state',{tenantId,itemId,originalUri:entry.originalUri,sourceHash:entry.sourceHash,correctionId:entry.correctionId,cacheKey:entry.cacheKey,enhancedUri:entry.enhancedUri,transparentUri:entry.transparentUri}).limit(1));
  const p=rows[0]?.after_state;if(!p)return false;
  if(await edgeHash(await edgeDownload(db,'item-images',canonicalPath(db,p.originalUri,itemId)))!==p.sourceHash)return false;
  const path=decodeURIComponent(new URL(uri).pathname.slice('/storage/v1/object/public/item-images/'.length));
  if(db.storage.from('item-images').getPublicUrl(path).data.publicUrl!==uri||!path.startsWith(tenantId+'/studio/')||!path.endsWith('/coins/precision/'+p.cacheKey+'/'+(uri===p.enhancedUri?'presentation.png':'transparent.png')))return false;
  return await edgeHash(await edgeDownload(db,'item-images',path))===(uri===p.enhancedUri?p.whiteHash:p.transparentHash);
 }catch{return false;}
}
export async function consentPrecision(ctx:any,tenantId:string,body:any){
 const e=await event(ctx.admin,body.correctionId,ctx.user.id),photo=await photoForEvent(ctx,tenantId,e),db=ctx.admin;
 if(typeof body.consented!=='boolean')throw new EdgeAccessError(400,'Explicit consent choice required');
 const old=await db.from('swish_edge_learning_samples').select('*').eq('photo_id',photo.id).maybeSingle();if(old.error)throw new EdgeAccessError(503,'Learning consent unavailable');
 if(body.consented===false){
  if(old.data?.correction_event_id){const r=await db.from('swish_edge_learning_samples').update({consented:false,verified_by:null,verified_at:null,precision_review_status:'withdrawn'}).eq('photo_id',photo.id).eq('correction_event_id',old.data.correction_event_id);if(r.error)throw new EdgeAccessError(409,'Consent withdrawal failed');}
  return {consented:false};
 }
 if(e.action!==savedAction||e.after_state.inputMode!=='archived-original')throw new EdgeAccessError(409,'Only exact archived originals can contribute; benchmark and bounded-copy corrections stay separate.');
 if(old.data?.consented&&old.data.correction_event_id===e.id&&['pending','approved'].includes(old.data.precision_review_status))return {consented:true,status:old.data.precision_review_status};
 const budget=await db.rpc('swish_edge_reserve',{p_user_id:ctx.user.id});if(budget.error||budget.data!==true)throw new EdgeAccessError(429,'Learning contribution rate limit reached. Retry shortly.');
 const correction=await verifiedCorrection(db,e,photo);if(correction.mode!=='archived-original')throw new EdgeAccessError(409,'Original-coordinate mask required');
 const fixtures=checked(await db.from('swish_edge_fixture_images').select('id,photo:swish_edge_photos!inner(source_sha256)').eq('photo.source_sha256',photo.source_sha256).limit(1));
 const split=fixtures.length?'validation':old.data?.split??(parseInt(photo.source_sha256[0],16)<4?'validation':'training');
 if(fixtures.length&&old.data?.split==='training')throw new EdgeAccessError(409,'Benchmark original cannot enter training');
 const mask=encode({width:correction.source.width,height:correction.source.height,data:Uint8Array.from(correction.rendered.mask,v=>v*255),channels:1,depth:8}),hash=await edgeHash(mask),path=`${ctx.user.id}/ground-truth/${photo.id}/${hash}.png`;
 await edgePut(db,bucket,path,mask,'image/png');
 const next={photo_id:photo.id,consented_by:ctx.user.id,consented:true,split,silhouette:old.data?.silhouette??'irregular',mask_path:path,mask_sha256:hash,verified_by:null,verified_at:null,correction_event_id:e.id,precision_review_status:'pending'};
 checked(await db.from('swish_edge_learning_samples').upsert(next,{onConflict:'photo_id'}).select('photo_id').single(),'Consent could not be saved');
 return {consented:true,status:'pending'};
}
export async function reviewPrecision(ctx:any,body:any){
 if(ctx.isOwner!==true)throw new EdgeAccessError(403,'Platform owner required');
 const db=ctx.admin;
 if(body.route==='precision_review_queue'){
  const rows=checked(await db.from('swish_edge_learning_samples').select('*,photo:swish_edge_photos!inner(id,user_id,tenant_id,source_sha256,original_path)').eq('consented',true).eq('precision_review_status','pending').order('created_at',{ascending:true}).limit(20));
  const queue=[];for(const row of rows){
   const e=await event(db,row.correction_event_id,row.consented_by);
   const s=e.after_state;if(e.action!==savedAction||s.photoId!==row.photo_id||s.sourceHash!==row.photo.source_sha256||row.photo.user_id!==row.consented_by)continue;
   queue.push({photoId:row.photo_id,correctionId:e.id,split:row.split,traceMode:s.traceMode,originalUrl:await signedEdge(db,'swish-edge-originals',row.photo.original_path),correctionUrl:await signedEdge(db,bucket,s.cutoutPath)});
  }return {queue};
 }
 if(!['approve','reject'].includes(body.verdict)||body.confirm!==true)throw new EdgeAccessError(400,'Confirm contribution review');
 const row=checked(await db.from('swish_edge_learning_samples').select('*,photo:swish_edge_photos!inner(*)').eq('photo_id',id(body.photoId)).eq('correction_event_id',id(body.correctionId)).eq('consented',true).eq('precision_review_status','pending').single(),'Contribution changed or withdrawn');
 const e=await event(db,row.correction_event_id,row.consented_by);
 if(body.verdict==='approve'){
  if(!['regular','irregular','hammered','clipped','polygonal'].includes(body.silhouette))throw new EdgeAccessError(400,'Select real silhouette');
  const r=await verifiedCorrection(db,e,row.photo);if(r.mode!=='archived-original')throw new EdgeAccessError(409,'Exact archived reference required');
  const mask=encode({width:r.source.width,height:r.source.height,data:Uint8Array.from(r.rendered.mask,v=>v*255),channels:1,depth:8});
  if(await edgeHash(mask)!==row.mask_sha256||await edgeHash(await edgeDownload(db,bucket,row.mask_path))!==row.mask_sha256)throw new EdgeAccessError(409,'Reference mask changed');
 }
 const next=body.verdict==='approve'?{precision_review_status:'approved',silhouette:body.silhouette,verified_by:ctx.user.id,verified_at:new Date().toISOString()}:{precision_review_status:'rejected',verified_by:null,verified_at:null};
 checked(await db.from('swish_edge_learning_samples').update(next).eq('photo_id',row.photo_id).eq('correction_event_id',e.id).eq('consented',true).eq('precision_review_status','pending').eq('mask_sha256',row.mask_sha256).select('photo_id').single(),'Contribution changed or withdrawn');
 return {success:true,verdict:body.verdict,productionMutation:false};
}
