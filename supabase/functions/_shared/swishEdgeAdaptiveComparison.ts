// Owner laboratory only. The preview may abstain; neither result is a production registration.
import {proposeAdaptiveProfile,type AppearanceRaster} from './swishEdgeAdaptiveProfile.ts';
import {runAdaptiveTrial} from './swishEdgeAdaptiveTrial.ts';
import {prepareHooverRaster,hasAttachedBackground,HOOVER_STUDIO_VERSION} from './phq_quad_2_0_2_production__src_lib_pixelhoover_studio.ts';
import type {SourceBounds} from './swishEdgeAdaptiveScore.ts';
import {severelyPinchedAlpha} from './swishEdgeMaskSafety.ts';
export const ADAPTIVE_REVISION='adaptive-lab-20261228-v2';
type Raster=AppearanceRaster;
type Result={status:'ready'|'review'|'failed';image:Raster|null;ms:number;reason?:string;opaque?:number;rgbVerified?:boolean;sourceBounds?:SourceBounds;method?:'frozen-reference'|'radial'|'blocked'};
function ready(image:Raster,ms:number,rgbVerified?:boolean):Result {
 let opaque=0,transparent=0;
 for(let i=3;i<image.data.length;i+=4){if(image.data[i]===255)opaque++;if(image.data[i]===0)transparent++;}
 if(!opaque||!transparent)throw new Error('Cutout lacks foreground or transparent background');
 return {status:'ready',image,ms,opaque,rgbVerified};
}
function failure(start:number,error:unknown):Result{return {status:'failed',image:null,ms:Math.round(performance.now()-start),reason:error instanceof Error?error.message:'Detector failed'};}
function baseline(source:Raster):Result{
 const start=performance.now();
 try{const out=prepareHooverRaster(source.data,source.width,source.height);if(!out.ok)throw new Error(out.reason);
 return {...ready({width:out.width,height:out.height,data:out.pixels},Math.round(performance.now()-start)),...(out.version===HOOVER_STUDIO_VERSION?{sourceBounds:out.bounds}:{})};}catch(e){return failure(start,e);}
}
export function compareAdaptivePhoto(source:Raster){
 const base=baseline(source),start=performance.now(),proposal=proposeAdaptiveProfile(source);
 if(proposal.blockReason)return {proposal,baseline:base,adaptive:{status:'review',image:null,ms:Math.round(performance.now()-start),reason:proposal.blockReason,method:'blocked'} as Result};
 if(proposal.profile==='baseline')return {proposal,baseline:base,adaptive:{...base,method:'frozen-reference' as const,ms:Math.round(performance.now()-start)}};
 let adaptive:Result;
 try{
  const trial=runAdaptiveTrial(source,proposal);
  if(!trial.output||!('image' in trial.output))throw new Error('Radial candidate did not return an outline');
  const {image,originalBounds:b,boundaryPolygon}=trial.output;
  if(![b.left,b.top,b.right,b.bottom].every(Number.isFinite)||b.right-b.left<Math.min(source.width,source.height)*.12||b.bottom-b.top<Math.min(source.width,source.height)*.12||image.width<32||image.width!==image.height||image.width>512)throw new Error('No reliable coin outline found');
  if(b.left<=1||b.top<=1||b.right>=source.width-2||b.bottom>=source.height-2)throw new Error('Outline touches original edge; retake with margin');
  if(hasAttachedBackground(boundaryPolygon)||severelyPinchedAlpha(image.data,image.width,image.height))throw new Error('Possible attached background or pinched silhouette; manual review required');
  // Check every opaque rendered pixel against its exact nearest-neighbour original coordinate.
  const raw=Math.max(b.right-b.left,b.bottom-b.top)+32,scale=Math.min(1,512/raw),ox=raw/2-(b.left+b.right)/2,oy=raw/2-(b.top+b.bottom)/2;
  for(let y=0;y<image.height;y++)for(let x=0;x<image.width;x++){
   const i=(y*image.width+x)*4;if(image.data[i+3]===0)continue;
   const sx=Math.round(x/scale-ox),sy=Math.round(y/scale-oy),j=(sy*source.width+sx)*4;
   if(sx<0||sy<0||sx>=source.width||sy>=source.height||source.data[j+3]!==255||image.data[i+3]!==255||[0,1,2].some(c=>image.data[i+c]!==source.data[j+c]))throw new Error('Original RGB/alpha protection failed');
  }
  adaptive={...ready(image,Math.round(performance.now()-start),true),method:'radial',sourceBounds:b};
  if(adaptive.opaque!<image.width*image.height*.12||adaptive.opaque!>image.width*image.height*.95)throw new Error('Unclear coin outline');
  // Low-confidence previews are evidence only, never eligible for approval.
  if(proposal.profile==='review')adaptive={...adaptive,status:'review',reason:proposal.reason};
 }catch(e){adaptive={...failure(start,e),method:'radial'};}
 return {proposal,baseline:base,adaptive};
}
