// One authenticated SWISH image-processing gateway. Coin segmentation has no external provider.
// The Cloud request stores verified derivatives; original evidence is never replaced.
import * as ImageManipulator from 'expo-image-manipulator';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CryptoDigestAlgorithm, digestStringAsync, digest } from 'expo-crypto';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/template';
import { SMART_STUDIO_VERSION, COIN_PRESENTATION_VERSION, COIN_PROCESSING_VERSION, shouldAutoRemoveBackground, studioImageIsUsable, studioFallbackWarnings, type StudioResult, type CoinPhotoSettings, type CoinPhotoVariants } from '@/shared/smartStudio';
import type { CapturedImage } from './aiIdentificationService';
import { readOriginalBytes } from './originalImageService';
import { archiveEdgeOriginal } from './swishEdgeService';
export interface StudioRequest {original:{uri:string;width?:number;height?:number};nicheId?:string;tenantId?:string;angle?:string;hint?:string;additionalPhotos?:Array<{uri:string;angle:string}>;quality?:'standard'|'high';signal?:AbortSignal;timeoutMs?:number;settings?:CoinPhotoSettings}
export interface PreparedObjectImageReference {enhancedUri:string;warning:string;generatedBy?:string;studio?:StudioResult}
const flights=new Map<string,Promise<StudioResult>>();
const fingerprints=new Map<string,Promise<string>>();
function originalFingerprint(uri:string){let work=fingerprints.get(uri);if(!work){work=readOriginalBytes(uri).then(original=>original.hash);fingerprints.set(uri,work);void work.catch(()=>fingerprints.delete(uri));if(fingerprints.size>24)fingerprints.delete(fingerprints.keys().next().value!);}return work;}
function normalizedSettings(raw:CoinPhotoSettings={}):CoinPhotoSettings {return {exposure:raw.exposure??0,contrast:raw.contrast??1.06,sharpening:raw.sharpening??.12,warmth:raw.warmth??0,rotation:raw.rotation??0,knownCircular:raw.knownCircular===true,...(raw.boundary?{boundary:raw.boundary}:{}),holes:raw.holes??[]};}
const warning='Photographic processing only. Original evidence retained; review fine edges, defects and lettering before listing.';
function fallback(uri:string,message:string):StudioResult{return {version:SMART_STUDIO_VERSION,status:'fallback',originalUri:uri,confidence:0,warnings:studioFallbackWarnings([message]),diagnostics:[message],quality:{sourcePixelsOnly:true,completeness:'not_assessed',boundary:'not_assessed',detailCheck:'Original unchanged',background:'original'}};}
function checkSignal(signal:AbortSignal){if(signal.aborted)throw new Error('Studio processing cancelled or timed out; original retained.');}
async function errorDetail(error:Error):Promise<string>{if(error instanceof FunctionsHttpError){try{const body=JSON.parse(await error.context.text());return `[Code: ${error.context.status}] ${typeof body.error==='string'?body.error:error.message}`;}catch{return `[Code: ${error.context?.status??500}] Studio unavailable.`;}}return error.message||'Studio unavailable.';}
async function copy(uri:string,maxEdge:number,signal:AbortSignal,width?:number,height?:number):Promise<string>{
 checkSignal(signal);const scale=width&&height?Math.min(1,maxEdge/Math.max(width,height)):null;
 const actions=scale!==null?scale<1?[{resize:{width:Math.max(1,Math.round(width!*scale)),height:Math.max(1,Math.round(height!*scale))}}]:[]:[{resize:{width:maxEdge}}];
 let prepared=await ImageManipulator.manipulateAsync(uri,actions,{compress:.9,format:ImageManipulator.SaveFormat.JPEG,base64:true});checkSignal(signal);
 if(Math.max(prepared.width??0,prepared.height??0)>maxEdge){const ratio=maxEdge/Math.max(prepared.width,prepared.height);prepared=await ImageManipulator.manipulateAsync(prepared.uri,[{resize:{width:Math.max(1,Math.round(prepared.width*ratio)),height:Math.max(1,Math.round(prepared.height*ratio))}}],{compress:.9,format:ImageManipulator.SaveFormat.JPEG,base64:true});}
 checkSignal(signal);if(!prepared.base64)throw new Error('Could not prepare the photographic copy. Original unchanged.');
 const data=`data:image/jpeg;base64,${prepared.base64.replace(/^data:image\/[^;]+;base64,/i,'')}`;if(data.length>3_000_000)throw new Error('Photographic processing copy too large.');return data;
}
async function process(request:StudioRequest,signal:AbortSignal):Promise<StudioResult>{
 const uri=request.original.uri,client=getSupabaseClient();checkSignal(signal);
 const session=await client.auth.getSession(),userId=session.data.session?.user.id;
 if(session.error||!userId)throw new Error('Verified session required; original retained.');checkSignal(signal);
 const automatic=!request.settings?.boundary&&!request.settings?.holes?.length&&!request.settings?.knownCircular&&!request.settings?.rotation&&!request.settings?.exposure&&!request.settings?.warmth&&(request.settings?.contrast==null||request.settings.contrast===1.06)&&(request.settings?.sharpening==null||request.settings.sharpening===.12);
 const useEdge=request.nicheId==='coins'&&automatic;
 let route:any=null;
 if(useEdge){
  const status=await client.functions.invoke('swish-edge-remove-background',{body:{route:'status'},signal});checkSignal(signal);
  if(status.error||!status.data?.enabled||!status.data?.built)return fallback(uri,'Shared SWISH engine unavailable or not active. Original retained.');
  route=status.data;
  if(route.sourceRevision!=='aec502d36ba3acda07e5cc2975c4291d2ee86f20'||! /^[a-f0-9]{64}$/.test(route.buildHashes?.[route.versionId]??''))return fallback(uri,'Shared SWISH engine revision not verified. Original retained.');
 }
 const originalHash=await originalFingerprint(uri);const rawHash=useEdge?Array.from(new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256,new Uint8Array((await readOriginalBytes(uri)).bytes))),v=>v.toString(16).padStart(2,'0')).join(''):undefined;checkSignal(signal);const settings=normalizedSettings(request.settings);
 const hash=await digestStringAsync(CryptoDigestAlgorithm.SHA256,JSON.stringify({version:SMART_STUDIO_VERSION,presentation:COIN_PRESENTATION_VERSION,processing:request.nicheId==='coins'?(useEdge?route?.versionId:COIN_PROCESSING_VERSION):undefined,engineBuild:useEdge?route.buildHashes[route.versionId]:undefined,inputContract:'archived-first-v1',originalHash,userId,tenantId:request.tenantId,nicheId:request.nicheId,quality:request.quality??'high',settings})),key=`@swish_studio:${userId}:${hash}`;
 const cached=await AsyncStorage.getItem(key).catch(()=>null);checkSignal(signal);
 if(cached){try{const saved=JSON.parse(cached);if(studioImageIsUsable(saved)&&(!useEdge||(saved.engineVersion===route.versionId&&saved.engineBuildHash===route.buildHashes[route.versionId]&&saved.sourceHash===rawHash&&saved.processingInputHash&&saved.inputMode))&&saved.cachedAt>Date.now()-6*60*60*1000)return {...saved,originalUri:uri};}catch{}}
 const existing=flights.get(key);if(existing)return {...await existing,originalUri:uri};
 const work=(async()=>{
  // Expo ImageManipulator decodes EXIF orientation into the processing copy; the archived bytes remain untouched.
  const imageDataUrl=await copy(uri,request.quality==='standard'?1280:1600,signal,request.original.width,request.original.height);
  checkSignal(signal);let data:any=null,error:any=null;
  if(useEdge){
   if(!request.tenantId)return fallback(uri,'Verified tenant required. Original retained.');
   const originalPath=await archiveEdgeOriginal(uri,request.tenantId,signal);checkSignal(signal);
   const edge=await client.functions.invoke('swish-edge-remove-background',{body:{imageDataUrl,originalPath,tenantId:request.tenantId,nicheId:'coins'},signal});checkSignal(signal);
   if(edge.error)return fallback(uri,await errorDetail(edge.error));
   const x=edge.data;
   if(x?.status!=='ready'||x.quality?.method!=='pixelhoover'||!studioImageIsUsable(x)||x.engineVersion!==route.versionId||x.engineBuildHash!==route.buildHashes[route.versionId]||x.sourceHash!==rawHash||! /^[a-f0-9]{64}$/.test(x.processingInputHash??'')||!['archived-original','bounded-copy'].includes(x.inputMode)||(x.inputMode==='archived-original'&&x.processingInputHash!==rawHash))return fallback(uri,'Shared SWISH cutout could not be verified. Original retained.');
   data=x;
  }else{
   // Only explicit manual photo adjustments may enter the legacy photographic route.
   const legacy=await client.functions.invoke('swish-coin-image-enhance',{body:{imageDataUrl,tenantId:request.tenantId,nicheId:request.nicheId,settings},signal});data=legacy.data;error=legacy.error;
  }
  if(error)throw new Error(await errorDetail(error));checkSignal(signal);
  if(data?.version!==SMART_STUDIO_VERSION||!['ready','review','fallback'].includes(data?.status))throw new Error('Studio returned no usable reference/provenance.');
  if(data.status!=='fallback'&&!studioImageIsUsable(data))throw new Error('No validated photographic cutout; original retained.');
  const diagnostics:string[]=[...(Array.isArray(data.warnings)?data.warnings.filter((message:unknown):message is string=>typeof message==='string'):[])];
  const result:StudioResult={...data,originalUri:uri,warnings:data.status==='fallback'?studioFallbackWarnings(diagnostics.length?diagnostics:['Background removal unavailable. Your original photo is safe.']):[...new Set([...diagnostics,warning])],...(data.status==='fallback'?{diagnostics}:{} )};
  if(result.enhancedUri)await AsyncStorage.setItem(key,JSON.stringify({...result,cachedAt:Date.now()})).catch(()=>{});return result;
 })();flights.set(key,work);try{return await work;}finally{flights.delete(key);}
}
/** Whole-operation timeout includes auth/codecs/cache/network. */
export function prepareObjectImage(request:StudioRequest):Promise<StudioResult>{
 const uri=request.original.uri;
 if(!shouldAutoRemoveBackground(request.nicheId))return Promise.resolve(fallback(uri,'Natural seller photograph retained. Automatic cutout is a NumisPath coin capability only.'));
 if(!uri?.trim())return Promise.resolve(fallback(uri??'','Capture a complete coin photograph first.'));
 const controller=new AbortController(),timeout=Math.max(1,Math.min(70_000,request.timeoutMs??70_000));
 return new Promise(resolve=>{
  let settled=false,timer:ReturnType<typeof setTimeout>|null=null;
  const finish=(result:StudioResult)=>{if(settled)return;settled=true;if(timer)clearTimeout(timer);request.signal?.removeEventListener('abort',cancel);resolve(result);};
  const cancel=()=>{controller.abort();finish(fallback(uri,'Studio processing cancelled or timed out; original retained.'));};
  timer=setTimeout(cancel,timeout);request.signal?.addEventListener('abort',cancel,{once:true});if(request.signal?.aborted){cancel();return;}
  void process(request,controller.signal).then(finish,cause=>finish(fallback(uri,cause instanceof Error?cause.message:'Studio unavailable; original retained.')));
 });
}
export async function generateSharedObjectImageReference(uri:string,options:Omit<StudioRequest,'original'>={}):Promise<PreparedObjectImageReference>{
 const studio=await prepareObjectImage({...options,original:{uri}});if(!studio.enhancedUri)throw new Error(studio.warnings.join(' '));return {enhancedUri:studio.enhancedUri,warning:studio.warnings.join(' '),generatedBy:'Conventional photography',studio};
}
export async function prepareCapturedImages(images:readonly CapturedImage[],options:{tenantId?:string;nicheId?:string;deadlineMs?:number;manual?:boolean}={}):Promise<CapturedImage[]>{
 if(!shouldAutoRemoveBackground(options.nicheId))return images.map(image=>({...image}));
 const output:CapturedImage[]=[],deadline=Date.now()+(options.deadlineMs??150_000);
 for(const image of images){
  if(/packet|ticket|holder|information|edge/i.test(`${image.slotId} ${image.slotLabel}`)){output.push({...image});continue;}
  // A failed attempt is not automatically replayed on save. Explicit Regenerate may retry.
  if(!options.manual&&image.studio?.version===SMART_STUDIO_VERSION&&image.studio.originalUri===image.uri){output.push(image);continue;}
  const remaining=deadline-Date.now();const studio=remaining>0?await prepareObjectImage({original:image,nicheId:options.nicheId,tenantId:options.tenantId,angle:image.slotLabel||image.slotId,timeoutMs:remaining}):fallback(image.uri,'Studio time budget reached. Original retained. Retry photographic processing separately.');
  output.push({...image,studio,enhancedUri:studio.enhancedUri,enhancementStatus:studio.enhancedUri?'ready':'failed',enhancementWarning:studio.warnings.join(' ')});
 }
 return combineCapturedCoinFaces(output,options.tenantId);
}
export async function combineCapturedCoinFaces(images:CapturedImage[],tenantId?:string,signal?:AbortSignal):Promise<CapturedImage[]>{
 const obverse=images.find(image=>image.slotId==='obverse'),reverse=images.find(image=>image.slotId==='reverse');
 if(!tenantId||!obverse?.studio||!reverse?.studio||!studioImageIsUsable(obverse.studio)||!studioImageIsUsable(reverse.studio)||!obverse.studio.variants?.jpeg||!reverse.studio.variants?.jpeg)return images;
 const keys=[obverse.studio.cacheKey,reverse.studio.cacheKey];
 if(obverse.studio.variants.combinedPng&&JSON.stringify(obverse.studio.variants.pairKeys)===JSON.stringify(keys)&&reverse.studio.variants?.combinedPng===obverse.studio.variants.combinedPng)return images;
 const result=await combinePreparedCoinFaces(tenantId,obverse.studio,reverse.studio,signal);
 if(result.error)return images.map(image=>['obverse','reverse'].includes(image.slotId)?{...image,enhancementWarning:result.error!}:image);
 return images.map(image=>['obverse','reverse'].includes(image.slotId)&&image.studio?{...image,studio:{...image.studio,variants:{...image.studio.variants,...result.variants,pairOriginals:[obverse.originalStorageUri??obverse.uri,reverse.originalStorageUri??reverse.uri]}}}:image);
}
const pairFlights=new Map<string,Promise<{variants:CoinPhotoVariants|null;error:string|null}>>();
export async function combinePreparedCoinFaces(tenantId:string,obverse:StudioResult,reverse:StudioResult,signal?:AbortSignal):Promise<{variants:CoinPhotoVariants|null;error:string|null}>{
 if(!studioImageIsUsable(obverse)||!studioImageIsUsable(reverse)||!obverse.cacheKey||!reverse.cacheKey)return {variants:null,error:'Prepare both complete coin faces before combining.'};
 const controller=new AbortController(),cancel=()=>controller.abort(),timer=setTimeout(cancel,30_000);signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
 try{
  const client=getSupabaseClient(),session=await client.auth.getSession();if(session.error||!session.data.session)return {variants:null,error:'Verified account required.'};
  const key=`${session.data.session.user.id}:${tenantId}:${obverse.cacheKey}:${reverse.cacheKey}`,existing=pairFlights.get(key);if(existing)return await existing;
  const work=(async()=>{try{checkSignal(controller.signal);const pixelPair=obverse.quality.method==='pixelhoover'&&reverse.quality.method==='pixelhoover';
   if((obverse.quality.method==='pixelhoover')!==(reverse.quality.method==='pixelhoover'))return {variants:null,error:'Coin faces use different processing engines. Retain the individual photos or regenerate both with the same route.'};
   const {data,error}=await client.functions.invoke(pixelPair?'swish-edge-remove-background':'swish-coin-image-enhance',{body:{route:'combine',tenantId,nicheId:'coins',faceKeys:[obverse.cacheKey,reverse.cacheKey]},signal:controller.signal});if(error)return {variants:null,error:await errorDetail(error)};
   if(!data?.combinedPng?.startsWith('https://')||!data?.combinedJpeg?.startsWith('https://')||data.width!==2400||data.height!==1200)return {variants:null,error:'Combined output not verified.'};
   return {variants:{combinedPng:data.combinedPng,combinedJpeg:data.combinedJpeg,pairKeys:[obverse.cacheKey!,reverse.cacheKey!]},error:null};
  }catch(cause){return {variants:null,error:cause instanceof Error?cause.message:'Combined output unavailable.'};}})();pairFlights.set(key,work);try{return await work;}finally{pairFlights.delete(key);}
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}
