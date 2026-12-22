// Build adapter: pinned vendor core plus source-controlled dual-rim production refinement.
import {severelyPinchedAlpha} from './swishEdgeMaskSafety.ts';
import * as compiledRegistry from './pixelHooverRegistry.generated.ts';
import {decode as jpegDecode,encode as jpegEncode} from 'npm:jpeg-js@0.4.4';
import {decode as pngDecode,encode as pngEncode} from 'npm:fast-png@6.2.0';
export const EDGE_SOURCE_REVISION='aec502d36ba3acda07e5cc2975c4291d2ee86f20';
export const EDGE_PRESENTATION='pixel-hoover-quad-2.0.2-white-1200';
export const EDGE_VERSIONS=['quad-2.0.2-production','evolution-2.0.2-baseline','evolution-2.0.2-smooth-3.2','evolution-2.0.2-taper-12'] as const;
export function assertEdgeVersion(value:unknown):string {if(typeof value!=='string'||!(EDGE_VERSIONS as readonly string[]).includes(value))throw new Error('Version is not in the reviewed compiled registry');return value;}
export function edgeBuildHashes():Record<string,string> {
 // @ts-ignore Build injects the static import.
 return typeof compiledRegistry==='undefined'?{}:compiledRegistry.engineHashes;
}
export function compiledEdgeAvailable():boolean {
 // The editor checkout is deliberately inactive until the verified vendor graph is materialized.
 // @ts-ignore Build injects the static import, never an eval or remote import.
 return typeof compiledRegistry!=='undefined'&&compiledRegistry.sourceRevision===EDGE_SOURCE_REVISION&&EDGE_VERSIONS.every(id=>typeof compiledRegistry.engines[id]==='function'&&/^[a-f0-9]{64}$/.test(compiledRegistry.engineHashes[id]??''));
}
export async function edgeHash(bytes:Uint8Array):Promise<string>{const buffer=new ArrayBuffer(bytes.length);new Uint8Array(buffer).set(bytes);return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),v=>v.toString(16).padStart(2,'0')).join('');}
export interface EdgeRaster {width:number;height:number;data:Uint8ClampedArray}
export function decodeEdgeRaster(bytes:Uint8Array):EdgeRaster{
 if(bytes.length>20*1024*1024)throw new Error('Image exceeds 20 MB');
 if(bytes[0]===255&&bytes[1]===216){const r=jpegDecode(bytes,{useTArray:true,formatAsRGBA:true,maxResolutionInMP:3,maxMemoryUsageInMB:64});if(r.width*r.height>3_000_000)throw new Error('Processing copy exceeds 3 megapixels');return {width:r.width,height:r.height,data:new Uint8ClampedArray(r.data)};}
 if(bytes.length<24||bytes[0]!==137||bytes[1]!==80||bytes[2]!==78||bytes[3]!==71)throw new Error('JPEG or PNG required');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(view.getUint32(16)*view.getUint32(20)>3_000_000)throw new Error('Processing copy exceeds 3 megapixels');
 const r=pngDecode(bytes);if(r.depth!==8||![1,2,3,4].includes(r.channels)||r.palette)throw new Error('8-bit grayscale/RGB/RGBA PNG required; indexed palettes need an explicit processing copy');
 const data=new Uint8ClampedArray(r.width*r.height*4);for(let p=0;p<r.width*r.height;p++){for(let c=0;c<3;c++)data[p*4+c]=r.data[p*r.channels+(r.channels<=2?0:c)];data[p*4+3]=r.channels===4?r.data[p*4+3]:r.channels===2?r.data[p*2+1]:255;}return {width:r.width,height:r.height,data};
}
function encodePng(r:EdgeRaster){return pngEncode({...r,depth:8,channels:4});}
export function inspectAlpha(r:EdgeRaster){let foreground=0,transparent=0,left=r.width,top=r.height,right=-1,bottom=-1;
 for(let y=0;y<r.height;y++)for(let x=0;x<r.width;x++){const a=r.data[(y*r.width+x)*4+3];if(a){foreground++;left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}if(a<255)transparent++;}
 return {foreground,transparent,occupancy:foreground/Math.max(1,r.width*r.height),bounds:[left,top,right,bottom]};
}
export function whitePresentation(r:EdgeRaster):EdgeRaster {const [l,t,right,b]=inspectAlpha(r).bounds,sw=right-l+1,sh=b-t+1,scale=1080/Math.max(sw,sh),w=Math.max(1,Math.round(sw*scale)),h=Math.max(1,Math.round(sh*scale)),dx=Math.floor((1200-w)/2),dy=Math.floor((1200-h)/2),data=new Uint8ClampedArray(1200*1200*4);data.fill(255);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const sx=Math.min(right,l+Math.floor(x/scale)),sy=Math.min(b,t+Math.floor(y/scale)),s=(sy*r.width+sx)*4,d=((dy+y)*1200+dx+x)*4;const alpha=r.data[s+3]/255;for(let c=0;c<3;c++)data[d+c]=Math.round(r.data[s+c]*alpha+255*(1-alpha));}return {width:1200,height:1200,data};}
export async function processEdgeRaster(bytes:Uint8Array,versionId:string){
 assertEdgeVersion(versionId);if(!compiledEdgeAvailable())throw new Error('ENGINE_NOT_BUILT: materialize checksum-verified vendor graph before deployment');
 const source=decodeEdgeRaster(bytes),before=await edgeHash(new Uint8Array(source.data));
 // @ts-ignore Static build import resolves the reviewed function registry.
 const engine=compiledRegistry.engines[versionId];
 const t=performance.now(),out=engine(source.data,source.width,source.height),processingMs=Math.round(performance.now()-t);
 if(!out.ok)throw new Error(out.reason);
 const cutout:EdgeRaster={width:out.width,height:out.height,data:out.pixels},alpha=inspectAlpha(cutout),unchanged=before===await edgeHash(new Uint8Array(source.data));
 const closeCrop=alpha.bounds[0]>0&&alpha.bounds[1]>0&&alpha.bounds[2]<cutout.width-1&&alpha.bounds[3]<cutout.height-1;
 if(!unchanged||!alpha.foreground||!alpha.transparent||!closeCrop)throw new Error('Output protection/alpha/crop checks failed');
 const white=whitePresentation(cutout),mask:EdgeRaster={width:cutout.width,height:cutout.height,data:new Uint8ClampedArray(cutout.data.length)};
 for(let p=0;p<cutout.width*cutout.height;p++){mask.data[p*4]=mask.data[p*4+1]=mask.data[p*4+2]=cutout.data[p*4+3];mask.data[p*4+3]=255;}
 const defects:string[]=[...(out.warnings??[])];if(severelyPinchedAlpha(cutout.data,cutout.width,cutout.height))defects.push('Severely constricted coin silhouette; retain original for manual review');if(alpha.occupancy<.25||alpha.occupancy>.9)defects.push('Unusual foreground occupancy; administrative review required');
 return {cutout:encodePng(cutout),white:encodePng(white),jpeg:new Uint8Array(jpegEncode({width:white.width,height:white.height,data:white.data},95).data),mask:encodePng(mask),
  metrics:{sourceRevision:EDGE_SOURCE_REVISION,engineBuildHash:edgeBuildHashes()[versionId],sourceWidth:source.width,sourceHeight:source.height,width:cutout.width,height:cutout.height,sourceBounds:out.bounds,alpha,processingMs,sourceUnchanged:unchanged,sourcePixelSampling:'Nearest original RGB; adaptive dual-rim mask refinement only; no colour enhancement',estimatedWorkingBytes:source.width*source.height*24+1200*1200*8,memoryMeasurement:'Estimated buffer footprint, not measured peak RSS',checks:{sourceUnchanged:unchanged,foregroundPresent:true,transparencyPresent:true,closeCrop:true}},defects};
}
export function combineEdgeFaces(first:Uint8Array,second:Uint8Array){const a=decodeEdgeRaster(first),b=decodeEdgeRaster(second);if([a,b].some(r=>r.width!==1200||r.height!==1200))throw new Error('Two prepared 1200px coin faces required');const data=new Uint8ClampedArray(2400*1200*4);for(let y=0;y<1200;y++){data.set(a.data.subarray(y*1200*4,(y+1)*1200*4),y*2400*4);data.set(b.data.subarray(y*1200*4,(y+1)*1200*4),y*2400*4+1200*4);}return {png:encodePng({width:2400,height:1200,data}),jpeg:new Uint8Array(jpegEncode({width:2400,height:1200,data},95).data)};}
/** Shape comparison only, not ground-truth segmentation accuracy. */
export function normalizedAlphaOverlap(a:EdgeRaster,b:EdgeRaster):number{let intersection=0,union=0;for(let y=0;y<128;y++)for(let x=0;x<128;x++){const aa=a.data[(Math.min(a.height-1,Math.floor(y*a.height/128))*a.width+Math.min(a.width-1,Math.floor(x*a.width/128)))*4+3]>0,bb=b.data[(Math.min(b.height-1,Math.floor(y*b.height/128))*b.width+Math.min(b.width-1,Math.floor(x*b.width/128)))*4+3]>0;if(aa&&bb)intersection++;if(aa||bb)union++;}return intersection/Math.max(1,union);}
