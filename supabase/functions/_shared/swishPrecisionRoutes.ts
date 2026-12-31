// Explicit per-photo manual correction. No production registration, approval or control writes.
import {encode} from 'npm:fast-png@6.2.0';
import {authorizeEdgeCoins,EdgeAccessError} from './swishEdgeAuthorization.ts';
import {decodeEdgeRaster,edgeHash} from './swishEdgeEngine.ts';
import {edgeDownload,edgePut,registerEdgePhoto,signedEdge} from './swishEdgeStorage.ts';
import {canUseArchivedOriginal} from './swishEdgeInput.ts';
import {decodeReviewCopy} from './swishEdgeReviewInput.ts';
import {proposeAdaptiveProfile} from './swishEdgeAdaptiveProfile.ts';
import {runAdaptiveTrial} from './swishEdgeAdaptiveTrial.ts';
import {detectCoinFence} from './phq_quad_2_0_2_production__src_lib_pixelhoover_removeCoinBackground.ts';
import {renderOutline,PRECISION_REVISION,type Point} from './swishPrecisionGeometry.ts';
import {attachPrecisionCorrection,consentPrecision,existingPrecisionCorrection} from './swishPrecisionSelection.ts';
import {savedPrecisionOriginal} from './swishPrecisionSavedOriginal.ts';
import {resolvePrecisionOutline} from './swishPrecisionEllipse.ts';
const bucket='swish-edge-experiments',startAction='precision_outline_input_v1',saveAction='precision_outline_saved_v1';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function checked(r:any){if(r.error||!r.data)throw new Error('Precision evidence could not be saved or read');return r.data;}
async function record(ctx:any,action:string,after_state:unknown){return checked(await ctx.admin.from('swish_edge_events').insert({actor_id:ctx.user.id,action,after_state,reason:'Explicit user precision-outline operation; no automatic learning or promotion'}).select('id').single()).id;}
export async function handlePrecisionRoute(ctx:Parameters<typeof authorizeEdgeCoins>[0],body:Record<string,any>){
 if(body.nicheId!=='coins')throw new EdgeAccessError(403,'Coin module required');
 const tenantId=await authorizeEdgeCoins(ctx,body.tenantId,!['precision_attach','precision_consent'].includes(body.route));
 if(body.route==='precision_attach'){const budget=await ctx.admin.rpc('swish_edge_reserve',{p_user_id:ctx.user.id});if(budget.error||budget.data!==true)throw new EdgeAccessError(429,'Photographic rate limit reached. Retry attachment shortly.');return attachPrecisionCorrection(ctx,tenantId,body);}
 if(body.route==='precision_consent')return consentPrecision(ctx,tenantId,body);
 if(body.route==='precision_prepare'){
  let originalPath=body.originalPath;
  if(body.itemId!=null||body.originalUri!=null){
   if(originalPath!=null)throw new EdgeAccessError(400,'Choose one original source');
   // Existing coin: no browser write to a private bucket. Scope, usage and item RLS
   // were checked before the immutable server copy; keep the existing archive quota gate.
   const saved=await savedPrecisionOriginal(ctx,tenantId,body);
   const allowed=await ctx.userClient.rpc('swish_edge_original_path_allowed',{p_name:saved.originalPath});
   if(allowed.error||allowed.data!==true)throw new EdgeAccessError(403,'Original archive permission or hourly limit unavailable. Retry later or contact support. Original retained.');
   await edgePut(ctx.admin,'swish-edge-originals',saved.originalPath,saved.bytes,saved.contentType);
   originalPath=saved.originalPath;
  }
  if(typeof originalPath!=='string')throw new EdgeAccessError(400,'Archived original required');
  const {photo,bytes}=await registerEdgePhoto(ctx,tenantId,originalPath);
  const priorCorrection=await existingPrecisionCorrection(ctx,tenantId,photo);
  const original=canUseArchivedOriginal(bytes);
  const input=original?bytes:decodeReviewCopy(body.imageDataUrl),hash=await edgeHash(input),source=decodeEdgeRaster(input);
  const root=`${ctx.user.id}/precision/${tenantId}/${photo.id}/${crypto.randomUUID()}`,inputBucket=original?'swish-edge-originals':bucket,inputPath=original?photo.original_path:root+'/input.jpg';
  if(!original)await edgePut(ctx.admin,bucket,inputPath,input,'image/jpeg');
  let guide:Point[]=[];const proposal=proposeAdaptiveProfile(source);
  try{
   if(proposal.profile==='baseline'){
    guide=detectCoinFence(source).originalPolygon.map(p=>({x:p.x/source.width,y:p.y/source.height}));
   }else if(!proposal.blockReason){
    const result=runAdaptiveTrial(source,proposal).output;
    if(result&&'boundaryPolygon' in result){
     const b=result.originalBounds,raw=Math.max(b.right-b.left,b.bottom-b.top)+32,scale=Math.min(1,512/raw),ox=raw/2-(b.left+b.right)/2,oy=raw/2-(b.top+b.bottom)/2;
     guide=result.boundaryPolygon.map(p=>({x:(p.x/scale-ox)/source.width,y:(p.y/scale-oy)/source.height}));
    }
   }
   if(guide.length>2000||guide.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<=0||p.x>=1||p.y<=0||p.y>=1))guide=[];
  }catch{/* A failed detector must not prevent manual tracing. */}
  const state={revision:PRECISION_REVISION,tenantId,photoId:photo.id,sourceHash:photo.source_sha256,inputHash:hash,inputMode:original?'archived-original':'bounded-copy',inputBucket,inputPath,root,width:source.width,height:source.height,guide,profile:proposal.profile,reason:proposal.reason};
  const previewId=await record(ctx,startAction,state);
  return {previewId,width:state.width,height:state.height,guide,profile:state.profile,reason:state.reason,inputMode:state.inputMode,priorCorrection,sourceUrl:await signedEdge(ctx.admin,inputBucket,inputPath)};
 }
 if(body.route!=='precision_save'||typeof body.previewId!=='string'||!uuid.test(body.previewId)||body.confirm!==true)throw new EdgeAccessError(400,'Current preview and explicit outline confirmation required');
 const event=checked(await ctx.admin.from('swish_edge_events').select('after_state').eq('id',body.previewId).eq('actor_id',ctx.user.id).eq('action',startAction).single()),s=event.after_state;
 if(s.revision!==PRECISION_REVISION||s.tenantId!==tenantId||!s.root.startsWith(`${ctx.user.id}/precision/${tenantId}/`))throw new EdgeAccessError(403,'Preview belongs to another workspace');
 const bytes=await edgeDownload(ctx.admin,s.inputBucket,s.inputPath);if(await edgeHash(bytes)!==s.inputHash)throw new EdgeAccessError(409,'Preview input changed');
 const source=decodeEdgeRaster(bytes);if(source.width!==s.width||source.height!==s.height)throw new EdgeAccessError(409,'Preview geometry changed');
 const chosen=resolvePrecisionOutline(body,source.width,source.height),correction=renderOutline(source,chosen.points),png=encode({...correction.cutout,channels:4,depth:8});
 const correctionHash=await edgeHash(new TextEncoder().encode(JSON.stringify(correction.points))),path=s.root+'/'+correctionHash+'.png';
 await edgePut(ctx.admin,bucket,path,png,'image/png');
 const id=await record(ctx,saveAction,{...s,previewId:body.previewId,points:correction.points,...chosen.evidence,cutoutPath:path,cutoutHash:await edgeHash(png),bounds:correction.bounds,foreground:correction.foreground,humanConfirmed:true,trainingEligible:false});
 const priorConsent=await ctx.admin.from('swish_edge_learning_samples').select('consented,correction_event_id').eq('photo_id',s.photoId).maybeSingle();
 return {correctionId:id,learningConsented:priorConsent.data?.consented===true&&!!priorConsent.data?.correction_event_id,transparentUrl:await signedEdge(ctx.admin,bucket,path),sourceHash:s.sourceHash,inputMode:s.inputMode,contributionEligible:s.inputMode==='archived-original',trainingEligible:false};
}
