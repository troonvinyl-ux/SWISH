import { detectHooverCoin } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_detect.ts';
import { centreHoover } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_render.ts';
import { PIXEL_HOOVER_VERSION } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_types.ts';
import { brightMetalFence } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_brightMetalFence.ts';
import { chromaticPaperFence } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_chromaticPaperFence.ts';
import { cutoutFromFence, removeCoinBackground } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_removeCoinBackground.ts';
import type { CoinMaskResult } from './phq_evolution_2_0_2_smooth_3_2__src_types_localCoinPhoto.ts';

// Frozen automatic scanner benchmark; the interactive robot lab remains unchanged.
export const HOOVER_STUDIO_VERSION='pixel-hoover-quad-2.0.2';
// Independent, conservative quality gate. Reject an attached lobe only when
// most of the observed perimeter agrees with a single circular rim; do not
// force hammered, polygonal or irregular coins into circles.
export function hasAttachedBackground(points:readonly {x:number;y:number}[]):boolean {
 if(points.length<60)return false;
 const sample=points.filter((_,i)=>i%Math.max(1,Math.floor(points.length/30))===0);
 const n=sample.length;
 for(let i=0;i<n-2;i++)for(let j=i+2;j<n-1;j++)for(let k=j+2;k<n;k++){
  const a=sample[i],b=sample[j],c=sample[k],bx=b.x-a.x,by=b.y-a.y,cx=c.x-a.x,cy=c.y-a.y;
  const d=2*(bx*cy-by*cx);
  if(Math.abs(d)<1e-6)continue;
  const b2=bx*bx+by*by,c2=cx*cx+cy*cy,x=a.x+(cy*b2-by*c2)/d,y=a.y+(bx*c2-cx*b2)/d,r=Math.hypot(x-a.x,y-a.y);
  if(r<20||Math.abs(d)<r*r*.6)continue;
  let inliers=0,outside=0,inside=0,far=0;
  for(const p of sample){const rel=Math.hypot(p.x-x,p.y-y)/r;if(Math.abs(rel-1)<=.045)inliers++;else if(rel<.90)inside++;else if(rel>1.22){outside++;if(rel>1.40)far++;}}
  if(inliers>=n*.66&&inside<=n*.05&&outside>=n*.13&&far>=n*.07)return true;
 }
 return false;
}
export function prepareHooverRaster(pixels:Uint8ClampedArray,width:number,height:number):CoinMaskResult {
 try {
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<64||height<64||width*height>13_000_000||!(pixels instanceof Uint8ClampedArray)||pixels.length!==width*height*4)return {ok:false,reason:'Invalid decoded photograph'};
  // Do not turn already-transparent source pixels opaque.
  let minR=255,minG=255,minB=255,maxR=0,maxG=0,maxB=0;
  for(let i=0;i<pixels.length;i+=4){
   if(pixels[i+3]!==255)return prepareLegacyFrameRaster(pixels,width,height);
   minR=Math.min(minR,pixels[i]);maxR=Math.max(maxR,pixels[i]);
   minG=Math.min(minG,pixels[i+1]);maxG=Math.max(maxG,pixels[i+1]);
   minB=Math.min(minB,pixels[i+2]);maxB=Math.max(maxB,pixels[i+2]);
  }
  if(Math.max(maxR-minR,maxG-minG,maxB-minB)<5)return {ok:false,reason:'No reliable coin outline found. Retake with a contrasting background.'};
  const paperFence=chromaticPaperFence({width,height,data:pixels})??brightMetalFence({width,height,data:pixels});
  const result=paperFence?cutoutFromFence({width,height,data:pixels},paperFence):removeCoinBackground({width,height,data:pixels});
  const bounds=result.originalBounds, image=result.image;
  const bw=bounds.right-bounds.left,bh=bounds.bottom-bounds.top;
  // The proven legacy frame-shadow recovery is retained only for exceptional
  // frame-contact cases; a genuinely clipped coin must still request a retake.
  if(bounds.left<=1||bounds.top<=1||bounds.right>=width-2||bounds.bottom>=height-2)return prepareLegacyFrameRaster(pixels,width,height);
  if(bw<Math.min(width,height)*0.12||bh<Math.min(width,height)*0.12||image.width<32||image.width!==image.height||image.width>512)return {ok:false,reason:'No reliable coin outline found. Retake with a contrasting background.'};
  let opaque=0;for(let i=3;i<image.data.length;i+=4)if(image.data[i]===255)opaque++;
  if(opaque<image.width*image.height*0.12||opaque>image.width*image.height*0.95)return {ok:false,reason:'Unclear coin outline. Retake with margin around the coin.'};
  if(hasAttachedBackground(result.boundaryPolygon))return {ok:false,reason:'Background may still be attached to the coin. Retake on a matte contrasting surface.'};
  const rawSize=Math.max(bw,bh)+32, scale=Math.min(1,512/rawSize);
  const offset={x:(rawSize-bw)*scale/2,y:(rawSize-bh)*scale/2};
  return {ok:true,pixels:image.data,width:image.width,height:image.height,bounds,offset,warnings:[],version:HOOVER_STUDIO_VERSION};
 }catch(error){return {ok:false,reason:error instanceof Error?error.message:'Pixel Hoover could not establish a protected outline.'};}
}

function prepareLegacyFrameRaster(pixels:Uint8ClampedArray,width:number,height:number):CoinMaskResult {
 try{
  if(!(pixels instanceof Uint8ClampedArray)||pixels.length!==width*height*4)return {ok:false,reason:'Invalid decoded photograph'};
  const prepared=detectHooverCoin({width,height,data:pixels},true,true);
  const d=prepared.detection;
  // Do not make a fabricated or potentially clipped coin the default
  // catalogue image. Keep the source available for inspection and retake.
  if(d.edgeContacts?.length)return {ok:false,reason:'Detected outline touches the photograph edge. Retake with margin around the coin.'};
  const centred=centreHoover(prepared.image);
  const bounds=d.bounds,offset={x:Math.floor((centred.width-(bounds.right-bounds.left))/2),y:Math.floor((centred.height-(bounds.bottom-bounds.top))/2)};
  return {ok:true,pixels:centred.data,width:centred.width,height:centred.height,bounds,offset,warnings:d.warnings,version:PIXEL_HOOVER_VERSION};
 }catch(error){return {ok:false,reason:error instanceof Error?error.message:'Pixel Hoover could not establish a protected outline.'};}
}
