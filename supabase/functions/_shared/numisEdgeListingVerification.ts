// Marketplace-only proof check. No segmentation, engine invocation or storage mutation.
import { numisEdgeListingCandidate, type StudioResult } from './smartStudio.ts';
const prefix='/storage/v1/object/public/item-images/';
const hex=(value:unknown)=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const digest=async(bytes:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes))),b=>b.toString(16).padStart(2,'0')).join('');
async function download(db:any,path:string):Promise<Uint8Array>{
 const r=await db.storage.from('item-images').download(path);
 if(r.error||!r.data)throw new Error('Saved photo missing');
 return new Uint8Array(await r.data.arrayBuffer());
}
function canonicalPath(db:any,uri:string):string{
 const u=new URL(uri);
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!u.pathname.startsWith(prefix))throw new Error('Invalid photo URL');
 const path=decodeURIComponent(u.pathname.slice(prefix.length));
 if(!path||path.split('/').some(p=>!p||p==='.'||p==='..')||db.storage.from('item-images').getPublicUrl(path).data.publicUrl!==uri)throw new Error('Noncanonical photo URL');
 return path;
}
// Server-created immutable PNGs still need structural integrity verification on readback.
function validPng(bytes:Uint8Array):boolean{
 if(bytes.length<45||bytes.length>20*1024*1024||![137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b))return false;
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 let offset=8,header=false,image=false;
 while(offset+12<=bytes.length){
  const length=view.getUint32(offset),end=offset+12+length;
  if(end>bytes.length)return false;
  const name=String.fromCharCode(...bytes.subarray(offset+4,offset+8));
  let crc=0xffffffff;
  for(let i=offset+4;i<end-4;i++){crc^=bytes[i];for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  if((~crc>>>0)!==view.getUint32(end-4))return false;
  if(!header){if(name!=='IHDR'||length!==13||!view.getUint32(offset+8)||!view.getUint32(offset+12)||view.getUint32(offset+8)*view.getUint32(offset+12)>3_000_000)return false;header=true;}
  if(name==='IDAT')image=true;
  if(name==='IEND')return length===0&&image&&end===bytes.length;
  offset=end;
 }
 return false;
}
export async function verifyNumisEdgeMarketplacePhoto(db:any,entry:StudioResult,uri:string,itemId:string,tenantId:string,originals:string[]):Promise<boolean>{
 try{
  if(!numisEdgeListingCandidate(entry)||!originals.includes(entry.originalUri)||![entry.transparentUri,entry.enhancedUri].includes(uri))return false;
  const row=await db.from('swish_edge_runs').select('tenant_id,user_id,version_id,outcome,original_sha256,cutout_path,white_path,output_sha256,metrics,photo_id').eq('id',entry.runId).eq('tenant_id',tenantId).maybeSingle();
  const run=row.data;
  if(row.error||!run||run.outcome!=='ready'||run.version_id!==entry.engineVersion||run.original_sha256!==entry.sourceHash||run.metrics?.engineBuildHash!==entry.engineBuildHash||
   !['sourceUnchanged','foregroundPresent','transparencyPresent','closeCrop'].every(k=>run.metrics?.checks?.[k]===true)||!hex(run.output_sha256))return false;
  const root=tenantId+'/studio/'+run.user_id+'/coins/edge/'+entry.cacheKey+'/';
  if(run.cutout_path!=='item-images/'+root+'transparent.png'||run.white_path!=='item-images/'+root+'presentation.png')return false;
  if(canonicalPath(db,entry.transparentUri!)!==root+'transparent.png'||canonicalPath(db,entry.enhancedUri!)!==root+'presentation.png')return false;
  const photo=await db.from('swish_edge_photos').select('source_sha256,user_id,tenant_id').eq('id',run.photo_id).eq('tenant_id',tenantId).maybeSingle();
  if(photo.error||photo.data?.source_sha256!==entry.sourceHash||photo.data?.user_id!==run.user_id)return false;
  const originalPath=canonicalPath(db,entry.originalUri);
  // Canonical inventory archive uses item-id paths. Do not accept a different item's source.
  if(!originalPath.startsWith(itemId+'/')||await digest(await download(db,originalPath))!==entry.sourceHash)return false;
  // Transparent bytes have a server-recorded digest; white PNG is an immutable service-only path.
  const cutout=await download(db,root+'transparent.png');
  if(await digest(cutout)!==run.output_sha256||!validPng(cutout))return false;
  const bytes=uri===entry.transparentUri?cutout:await download(db,root+'presentation.png');
  return validPng(bytes);
 }catch{return false;}
}
