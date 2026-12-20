// Client contract shared by CoinFlip / NumisFlip / NumisPath and external SWISH clients.
import {FunctionsHttpError} from '@supabase/supabase-js';
import {getSupabaseClient} from '@/template';
import {readOriginalBytes} from './originalImageService';
import {readBinaryBlob} from './binaryBlobService';
export interface EdgeControl {enabled:boolean;production_id:string;experimental_id?:string;revision?:number}
export interface EvolutionRow {id:string;[key:string]:any}
export interface EvolutionSnapshot {versions:EvolutionRow[];control:EdgeControl;fixtures:EvolutionRow[];fixtureImages:EvolutionRow[];batches:EvolutionRow[];runs:EvolutionRow[];reviews:EvolutionRow[];events:EvolutionRow[];jobs:EvolutionRow[];built:boolean;compiledVersions:string[];sourceRevision:string;buildHashes?:Record<string,string>}
export async function edgeFailure(error:Error):Promise<string>{if(error instanceof FunctionsHttpError){try{const text=await error.context.text(),body=JSON.parse(text);return `[${error.context.status}] ${body.error??error.message}`;}catch{return `[${error.context?.status??500}] ${error.message}`;}}return error.message;}
export async function readProductionEdgeControl():Promise<EdgeControl|null>{
 const client=getSupabaseClient();if(typeof client.from!=='function')return null;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),4000);
 try{const r=await client.from('swish_edge_control').select('enabled,production_id').eq('id',true).maybeSingle().abortSignal(controller.signal);return r.error?null:r.data;}catch{return null;}finally{clearTimeout(timer);}
}
export async function archiveEdgeOriginal(uri:string,tenantId:string,signal?:AbortSignal):Promise<string>{
 if(signal?.aborted)throw new Error('Processing cancelled');const client=getSupabaseClient(),session=await client.auth.getSession();if(session.error||!session.data.session)throw new Error('Verified SWISH session required');
 const original=await readOriginalBytes(uri);if(!['image/jpeg','image/png'].includes(original.contentType))throw new Error('Pixel Hoover accepts JPEG/PNG originals; existing route remains available');
 const path=`${session.data.session.user.id}/${tenantId}/${original.hash}.${original.extension}`,storage=client.storage.from('swish-edge-originals');
 const upload=await storage.upload(path,original.bytes,{contentType:original.contentType,upsert:false});if(upload.error&&!/already exists|duplicate/i.test(upload.error.message))throw new Error('Immutable original archive upload failed');
 if(signal?.aborted)throw new Error('Processing cancelled');
 const readback=await storage.download(path);if(readback.error||!readback.data)throw new Error('Original archive readback failed');const received=new Uint8Array(await readBinaryBlob(readback.data)),sent=new Uint8Array(original.bytes);if(received.length!==sent.length||received.some((v,i)=>v!==sent[i]))throw new Error('Original archive bytes differ; no processed result accepted');
 return path;
}
export async function invokeEvolution(body:Record<string,unknown>){
 const client=getSupabaseClient(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),110_000);
 try{const r=await client.functions.invoke('swish-edge-evolution',{body,signal:controller.signal});if(r.error)throw new Error(await edgeFailure(r.error));if(!r.data||r.data.error)throw new Error(r.data?.error??'Evolution returned no result');return r.data;}finally{clearTimeout(timer);}
}
export async function readEvolution(batchId?:string):Promise<EvolutionSnapshot>{return invokeEvolution({route:'overview',...(batchId?{batchId}:{})});}
export async function attachEvolutionOriginal(uri:string,tenantId:string,fixtureId:string){const originalPath=await archiveEdgeOriginal(uri,tenantId);const saved=await invokeEvolution({route:'register_photo',tenantId,originalPath});return invokeEvolution({route:'attach_fixture',photoId:saved.photo.id,fixtureId});}
