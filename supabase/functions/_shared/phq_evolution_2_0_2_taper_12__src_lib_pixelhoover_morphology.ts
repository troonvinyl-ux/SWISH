/** Local equivalents of GaussianBlur, THRESH_OTSU and MORPH_CLOSE; no runtime/API downloads. */
export function gaussian(values:Float32Array,w:number,h:number):Float32Array {
 const kernel=[1,4,6,4,1],tmp=new Float32Array(w*h),out=new Float32Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let sum=0;for(let k=-2;k<=2;k++)sum+=values[y*w+Math.max(0,Math.min(w-1,x+k))]*kernel[k+2];tmp[y*w+x]=sum/16;}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let sum=0;for(let k=-2;k<=2;k++)sum+=tmp[Math.max(0,Math.min(h-1,y+k))*w+x]*kernel[k+2];out[y*w+x]=sum/16;}return out;
}
export interface ThresholdMask { mask:Uint8Array; threshold:number; separation:number }
export function otsu(values:Float32Array,range:number):ThresholdMask {
 const hist=new Uint32Array(256),bytes=new Uint8Array(values.length);let total=0;for(let p=0;p<values.length;p++){const v=Math.min(255,Math.round(values[p]/Math.max(range,1)*255));bytes[p]=v;hist[v]++;total+=v;}
 let count=0,sum=0,best=-1,threshold=0;for(let t=0;t<255;t++){count+=hist[t];sum+=t*hist[t];const other=values.length-count;if(!count||!other)continue;const variance=count*other*(sum/count-(total-sum)/other)**2;if(variance>best){best=variance;threshold=t;}}
 let variance=0;const mean=total/values.length;for(let i=0;i<256;i++)variance+=hist[i]*(i-mean)**2;
 return {mask:Uint8Array.from(bytes,v=>v>threshold?1:0),threshold:threshold/255*range,separation:variance?Math.max(0,best)/(values.length*variance):0};
}
export function closeMask(mask:Uint8Array,w:number,h:number):Uint8Array {
 const dilated=new Uint8Array(mask.length),out=new Uint8Array(mask.length);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)v|=mask[Math.max(0,Math.min(h-1,y+dy))*w+Math.max(0,Math.min(w-1,x+dx))];dilated[y*w+x]=v;}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=1;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)v&=dilated[Math.max(0,Math.min(h-1,y+dy))*w+Math.max(0,Math.min(w-1,x+dx))];out[y*w+x]=v;}return out;
}
/** RETR_EXTERNAL semantics: fill enclosed highlights/shadows, not genuine exterior-connected chips. */
export function fillEnclosed(mask:Uint8Array,w:number,h:number):Uint8Array {
 const seen=new Uint8Array(w*h),queue=new Int32Array(w*h);let head=0,tail=0;const add=(p:number)=>{if(mask[p]||seen[p])return;seen[p]=1;queue[tail++]=p;};
 for(let x=0;x<w;x++){add(x);add((h-1)*w+x);}for(let y=0;y<h;y++){add(y*w);add(y*w+w-1);}while(head<tail){const p=queue[head++],x=p%w,y=Math.floor(p/w);if(x)add(p-1);if(x+1<w)add(p+1);if(y)add(p-w);if(y+1<h)add(p+w);}return Uint8Array.from(seen,v=>v?0:1);
}

/** Elliptical (disk) morphology using row prefix sums, not a fitted coin
 * shape. A 25px kernel costs at most 25 row checks per analytical pixel. */
function diskPass(mask:Uint8Array,w:number,h:number,r:number,dilate:boolean,replicateEdge=false):Uint8Array {
 const stride=w+1,prefix=new Int32Array(stride*h),out=new Uint8Array(mask.length);
 const extents=Array.from({length:2*r+1},(_,i)=>Math.floor(Math.sqrt(r*r-(i-r)**2)));
 for(let y=0;y<h;y++){let sum=0;for(let x=0;x<w;x++){sum+=mask[y*w+x];prefix[y*stride+x+1]=sum;}}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let value=dilate?0:1;
  for(let dy=-r;dy<=r;dy++){
   const dyRow=y+dy,dx=extents[dy+r],left=x-dx,right=x+dx+1;
   if(!replicateEdge&&(dyRow<0||dyRow>=h)){if(!dilate){value=0;break;}continue;}
   if(!replicateEdge&&!dilate&&(left<0||right>w)){value=0;break;}
   const row=Math.max(0,Math.min(h-1,dyRow));
   let count=prefix[row*stride+Math.min(w,right)]-prefix[row*stride+Math.max(0,left)];
   if(replicateEdge)count+=Math.max(0,-left)*mask[row*w]+Math.max(0,right-w)*mask[row*w+w-1];
   if(dilate?count>0:count!==right-left){value=dilate?1:0;break;}
  }
  out[y*w+x]=value;
 }
 return out;
}
/** Strong, bounded additive MORPH_CLOSE with an elliptical kernel.
 * Nearby independently detected edge pixels can join the principal contour;
 * distant objects never seed it. Retain only the seed-connected component. */
export function bridgePerimeter(mask:Uint8Array,w:number,h:number,candidates=mask):{mask:Uint8Array;radius:number;added:number;addedFraction:number} {
 let left=w,right=-1,top=h,bottom=-1,area=0;
 for(let p=0;p<mask.length;p++)if(mask[p]){const x=p%w,y=Math.floor(p/w);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);area++;}
 if(!area)return {mask:mask.slice(),radius:0,added:0,addedFraction:0};
 // Scale small fixtures down; normal 110–1024px coins use 15–25px kernels.
 const radius=Math.max(2,Math.min(12,Math.round(Math.min(right-left+1,bottom-top+1)*.065)));
 const vicinity=diskPass(mask,w,h,radius*2,true),seed=Uint8Array.from(mask,(v,p)=>v||(vicinity[p]&&candidates[p])?1:0);
 const repaired=diskPass(diskPass(seed,w,h,radius,true),w,h,radius,false);
 for(let p=0;p<seed.length;p++)repaired[p]|=seed[p];
 // Only components connected to the selected principal contour can be retained.
 const connected=new Uint8Array(mask.length),queue=new Int32Array(mask.length);let head=0,tail=0;
 for(let p=0;p<mask.length;p++)if(mask[p]){connected[p]=1;queue[tail++]=p;}
 const add=(p:number)=>{if(repaired[p]&&!connected[p]){connected[p]=1;queue[tail++]=p;}};
 while(head<tail){const p=queue[head++],x=p%w,y=Math.floor(p/w);if(x)add(p-1);if(x+1<w)add(p+1);if(y)add(p-w);if(y+1<h)add(p+w);}
 const filled=fillEnclosed(connected,w,h);
 let added=0;for(let p=0;p<mask.length;p++)if(filled[p]&&!mask[p])added++;
 // A small repair of the rim can close a large interior region. Its area
 // relative to the incomplete seed is diagnostic, not a reason to discard it.
 return {mask:filled,radius,added,addedFraction:added/area};
}

/** Smooth the already-filled protective mask, then propose a two-analysis-pixel
 * halo erosion. Source-supported rim material can veto either operation.
 * The final mask remains strictly binary, with all enclosed interior filled. */
export function cleanPerimeter(mask:Uint8Array,w:number,h:number,evidence:Uint8Array,shave=2):{mask:Uint8Array;smoothedAway:number;shavedAway:number;protectedRim:number;restoredRim:number} {
 const kernel=[1,14,91,364,1001,2002,3003,3432,3003,2002,1001,364,91,14,1],sum=16384;
 const tmp=new Float32Array(mask.length),smooth=new Uint8Array(mask.length);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=0;for(let k=-7;k<=7;k++)v+=mask[y*w+Math.max(0,Math.min(w-1,x+k))]*kernel[k+7];tmp[y*w+x]=v/sum;}
 // The binary mask is represented as 0/1, so this is exactly 128/255.
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=0;for(let k=-7;k<=7;k++)v+=tmp[Math.max(0,Math.min(h-1,y+k))*w+x]*kernel[k+7];smooth[y*w+x]=v/sum>128/255?1:0;}
 // The photograph boundary is unknown, not known background. Replicate
 // boundary samples for cleanup so a clipped coin is not shaved just because
 // the filter kernel crosses the edge of its available photograph.
 const eroded=shave?diskPass(smooth,w,h,shave,false,true):smooth;
 const result=new Uint8Array(mask.length);let protectedRim=0;
 for(let p=0;p<mask.length;p++){
  if(!mask[p])continue; // Cleanup proposals initially only shrink the closed contour.
  if(eroded[p]){result[p]=1;continue;}
  if(evidence[p]){result[p]=1;protectedRim++;continue;}
 }
 // The median filter can remove a genuine corner before the provisional
 // mask is formed. Restore only strongly supported raw rim pixels touching
 // the cleaned shape, in at most two single-pixel passes.
 let restoredRim=0;
 for(let pass=0;pass<2;pass++){
  const add=new Uint8Array(mask.length);
  for(let p=0;p<result.length;p++)if(!result[p]&&evidence[p]===2){const x=p%w,y=Math.floor(p/w);if(x&&result[p-1]||x+1<w&&result[p+1]||y&&result[p-w]||y+1<h&&result[p+w])add[p]=1;}
  for(let p=0;p<result.length;p++)if(add[p]){result[p]=1;restoredRim++;}
 }
 const filled=fillEnclosed(result,w,h);let smoothedAway=0,shavedAway=0;for(let p=0;p<mask.length;p++)if(mask[p]&&!filled[p]){if(smooth[p])shavedAway++;else smoothedAway++;}
 return {mask:filled,smoothedAway,shavedAway,protectedRim,restoredRim};
}


/** 11×11 elliptical opening, scaled down for small originals. Used as a proposal only. */
export function openMask(mask:Uint8Array,w:number,h:number,r=5):Uint8Array {
 return diskPass(diskPass(mask,w,h,r,false,true),w,h,r,true,true);
}
export function erodeMask(mask:Uint8Array,w:number,h:number,r=2):Uint8Array {
 return diskPass(mask,w,h,r,false,true);
}
