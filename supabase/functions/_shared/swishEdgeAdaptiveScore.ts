// Source-coordinate comparison of actual rendered detector alpha with a human reference.
// Not a claim of independent ground truth, or an approval/production decision.
import type {Raster} from './swishPrecisionGeometry.ts';
export const ADAPTIVE_SCORE_REVISION='human-reference-projected-v1';
export type SourceBounds={left:number;top:number;right:number;bottom:number};
export type RimScore={referencePixels:number;coinPixelsLost:number;backgroundPixelsRetained:number;coinLossRate:number;backgroundRetentionRate:number;maskOverlap:number;estimated:boolean};
function sampleAxis(length:number,outputSize:number,scale:number,offset:number){
 const samples=Array.from({length:outputSize},(_,i)=>Math.round(i/scale-offset)),map=new Int32Array(length).fill(-1);
 let index=0;
 for(let x=Math.max(0,samples[0]);x<=Math.min(length-1,samples[outputSize-1]);x++){
  while(index+1<outputSize&&Math.abs(samples[index+1]-x)<Math.abs(samples[index]-x))index++;
  map[x]=index;
 }
 return {samples,map};
}
export function scoreRenderedRim(source:Raster,reference:Uint8Array,output:Raster,bounds:SourceBounds):RimScore{
 const {width:w,height:h}=source,{left,top,right,bottom}=bounds;
 if(reference.length!==w*h||source.data.length!==w*h*4||![left,top,right,bottom].every(Number.isInteger)||left<0||top<0||right>=w||bottom>=h||right<=left||bottom<=top)throw new Error('Source-coordinate geometry unavailable');
 const raw=Math.max(right-left,bottom-top)+32,scale=Math.min(1,512/raw),size=Math.round(raw*scale);
 if(output.width!==size||output.height!==size||output.data.length!==size*size*4)throw new Error('Output crop geometry differs');
 const xs=sampleAxis(w,size,scale,raw/2-(left+right)/2),ys=sampleAxis(h,size,scale,raw/2-(top+bottom)/2);
 // Validate actual opaque output pixels and the coordinate mapping. No comparison
 // of independently centred or scaled images; no guessed geometry for legacy paths.
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const i=(y*size+x)*4,a=output.data[i+3];if(!a)continue;
  const sx=xs.samples[x],sy=ys.samples[y],j=(sy*w+sx)*4;
  if(a!==255||sx<0||sx>=w||sy<0||sy>=h||source.data[j+3]!==255||[0,1,2].some(c=>source.data[j+c]!==output.data[i+c]))throw new Error('Rendered output cannot be mapped to original RGB');
 }
 let tp=0,fn=0,fp=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const tx=xs.map[x],ty=ys.map[y],expected=reference[y*w+x]!==0;
  const predicted=tx>=0&&ty>=0&&output.data[(ty*size+tx)*4+3]===255;
  if(expected){if(predicted)tp++;else fn++;}else if(predicted)fp++;
 }
 const foreground=tp+fn,background=w*h-foreground,union=foreground+fp;
 if(!foreground||!background||!union)throw new Error('Reference requires coin and background');
 return {referencePixels:foreground,coinPixelsLost:fn,backgroundPixelsRetained:fp,coinLossRate:fn/foreground,backgroundRetentionRate:fp/background,maskOverlap:tp/union,estimated:scale<1};
}
