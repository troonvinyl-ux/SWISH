// One shared authenticated production endpoint; no per-application segmentation fork.
import {corsHeaders} from '../_shared/cors.ts';
import {authorizeEdge,authorizeEdgeCoins,edgeJson,edgeError,EdgeAccessError,readEdgeBody} from '../_shared/swishEdgeAuthorization.ts';
import {processEdgeRaster,EDGE_SOURCE_REVISION,EDGE_PRESENTATION,edgeHash,compiledEdgeAvailable,combineEdgeFaces,edgeBuildHashes} from '../_shared/swishEdgeEngine.ts';
import {registerEdgePhoto,edgePut,edgeDownload} from '../_shared/swishEdgeStorage.ts';
import {chooseProductionInput} from '../_shared/swishEdgeInput.ts';
import {SMART_STUDIO_VERSION} from '../_shared/smartStudio.ts';
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:corsHeaders});
 if(req.method!=='POST')return edgeJson({error:'POST required'},405);
 const started=performance.now();let ctx:any,photo:any,versionId:string|undefined;
 try{
  ctx=await authorizeEdge(req);const body=await readEdgeBody(req);
  if(['precision_prepare','precision_save','precision_attach','precision_consent'].includes(body.route)){const {handlePrecisionRoute}=await import('../_shared/swishPrecisionRoutes.ts');return edgeJson(await handlePrecisionRoute(ctx,body));}
  const control=await ctx.admin.from('swish_edge_control').select('*').eq('id',true).single();if(control.error)throw new EdgeAccessError(503,'Engine registry unavailable');
  if(body.route==='status')return edgeJson({enabled:control.data.enabled&&compiledEdgeAvailable(),versionId:control.data.production_id,sourceRevision:EDGE_SOURCE_REVISION,built:compiledEdgeAvailable(),buildHashes:edgeBuildHashes()});
  if(!control.data.enabled||!compiledEdgeAvailable())throw new EdgeAccessError(409,'Production Pixel Hoover is not activated; original retained');
  if(body.versionId!=null||body.engine!=null||body.nicheId!=='coins')throw new EdgeAccessError(403,'Production route accepts only coin photographs and server-selected versions');
  const tenantId=await authorizeEdgeCoins(ctx,body.tenantId);versionId=control.data.production_id;
  if(body.route==='combine'){
   if(!Array.isArray(body.faceKeys)||body.faceKeys.length!==2||body.faceKeys[0]===body.faceKeys[1]||body.faceKeys.some((v:unknown)=>typeof v!=='string'||! /^[a-f0-9]{64}$/.test(v)))throw new EdgeAccessError(400,'Two distinct prepared face keys required');
   const faces:Uint8Array[]=[];
   for(const key of body.faceKeys){const rows=await ctx.admin.from('swish_edge_runs').select('white_path').eq('user_id',ctx.user.id).eq('tenant_id',tenantId).eq('outcome','ready').eq('white_path',`item-images/${tenantId}/studio/${ctx.user.id}/coins/edge/${key}/presentation.png`).limit(1);if(rows.error||!rows.data?.length)throw new EdgeAccessError(403,'Prepared face does not belong to this account');faces.push(await edgeDownload(ctx.admin,'item-images',rows.data[0].white_path.replace(/^item-images\//,'')));}
   const pair=combineEdgeFaces(faces[0],faces[1]),key=await edgeHash(new TextEncoder().encode(JSON.stringify({faceKeys:body.faceKeys,presentation:EDGE_PRESENTATION}))),root=`${tenantId}/studio/${ctx.user.id}/paired/coins/edge/${key}`,storage=ctx.admin.storage.from('item-images');
   await edgePut(ctx.admin,'item-images',`${root}/combined.png`,pair.png,'image/png');await edgePut(ctx.admin,'item-images',`${root}/combined.jpg`,pair.jpeg,'image/jpeg');
   return edgeJson({combinedPng:storage.getPublicUrl(`${root}/combined.png`).data.publicUrl,combinedJpeg:storage.getPublicUrl(`${root}/combined.jpg`).data.publicUrl,width:2400,height:1200,pairKeys:body.faceKeys});
  }
  if(body.route!=null)throw new EdgeAccessError(400,'Unknown production operation');
  if(typeof body.originalPath!=='string')throw new EdgeAccessError(400,'Immutable originalPath required');
  const original=await registerEdgePhoto(ctx,tenantId,body.originalPath);photo=original.photo;
  let supplied:Uint8Array|undefined;
  if(body.imageDataUrl!=null){
   if(typeof body.imageDataUrl!=='string'||body.imageDataUrl.length>4_000_000)throw new EdgeAccessError(413,'Processing copy limited to 4 MB encoded');
   const match=body.imageDataUrl.match(/^data:image\/(?:jpeg|png);base64,([A-Za-z0-9+/=]+)$/);if(!match)throw new EdgeAccessError(400,'JPEG/PNG processing copy required');
   supplied=Uint8Array.from(atob(match[1]),c=>c.charCodeAt(0));
  }
  const selected=chooseProductionInput(original.bytes,supplied),copy=selected.bytes,copyHash=await edgeHash(copy);
  const out=await processEdgeRaster(copy,versionId!);const key=await edgeHash(new TextEncoder().encode(`${photo.source_sha256}:${copyHash}:${versionId}:${out.metrics.engineBuildHash}:${EDGE_PRESENTATION}`));
  const root=`${tenantId}/studio/${ctx.user.id}/coins/edge/${key}`,storage=ctx.admin.storage.from('item-images');const url=(name:string)=>storage.getPublicUrl(`${root}/${name}`).data.publicUrl;
  await edgePut(ctx.admin,'item-images',`${root}/transparent.png`,out.cutout,'image/png');await edgePut(ctx.admin,'item-images',`${root}/mask.png`,out.mask,'image/png');await edgePut(ctx.admin,'item-images',`${root}/presentation.jpg`,out.jpeg,'image/jpeg');await edgePut(ctx.admin,'item-images',`${root}/presentation.png`,out.white,'image/png');
  const run=await ctx.admin.from('swish_edge_runs').insert({user_id:ctx.user.id,tenant_id:tenantId,photo_id:photo.id,version_id:versionId,outcome:'ready',original_sha256:photo.source_sha256,cutout_path:`item-images/${root}/transparent.png`,white_path:`item-images/${root}/presentation.png`,mask_path:`item-images/${root}/mask.png`,output_sha256:await edgeHash(out.cutout),metrics:{...out.metrics,processingCopySha256:copyHash,inputMode:selected.mode,presentation:EDGE_PRESENTATION},defects:out.defects,duration_ms:Math.round(performance.now()-started),storage_bytes:out.cutout.length+out.mask.length+out.white.length+out.jpeg.length}).select('id').single();if(run.error)throw new Error('Processing history persistence failed');
  return edgeJson({version:SMART_STUDIO_VERSION,status:out.defects.length?'review':'ready',approved:false,originalUri:'',enhancedUri:url('presentation.png'),maskUri:url('mask.png'),transparentUri:url('transparent.png'),variants:{whitePng:url('presentation.png'),transparentPng:url('transparent.png'),jpeg:url('presentation.jpg')},sourceHash:photo.source_sha256,processingInputHash:copyHash,inputMode:selected.mode,cacheKey:key,engineVersion:versionId,runId:run.data.id,originalPath:photo.original_path,engineBuildHash:out.metrics.engineBuildHash,confidence:0,warnings:[`SWISH Edge ${versionId} · ${selected.mode}`, 'Pixel Hoover photographic cutout; inspect fine rims against the permanently archived original.',...out.defects],quality:{method:'pixelhoover',sourcePixelsOnly:true,presentationVersion:EDGE_PRESENTATION,processingVersion:versionId,checks:out.metrics.checks,completeness:'Detected outline; photographic inspection still required',boundary:'Pinned Pixel Hoover Quad 2.0.2 + Adaptive Dual-Rim v2',detailCheck:'Original RGB sampling only; no colour enhancement',background:'white_centered'}});
 }catch(error){
  if(ctx&&photo&&versionId){const r=await ctx.admin.from('swish_edge_runs').insert({user_id:ctx.user.id,tenant_id:photo.tenant_id,photo_id:photo.id,version_id:versionId,outcome:'failed',original_sha256:photo.source_sha256,error:error instanceof Error?error.message:'Processing failed',duration_ms:Math.round(performance.now()-started)});if(r.error)console.error('[swish-edge-remove-background] failure history could not be saved');}
  console.error('[swish-edge-remove-background] request failed; original and inventory unchanged');return edgeError(error);
 }
});
