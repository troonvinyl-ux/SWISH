import { approximateContour, externalContour } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_contours.ts';
import { insidePolygon, polygonArea, polygonCentroid, polygonMask } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_polygon.ts';
import type { HooverPoint, HooverRaster } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_types.ts';

export interface PaperRim {outline:HooverPoint[];support:number;removedArea:number}

/** Complement to the granular-substrate pass: on relatively smooth paper,
 * trace the transition from textured metal to smooth paper/cast shadow.
 * The search is restricted to an outer band and intersects the original
 * closed contour, so it never fills a broken flan or invents a circular rim. */
export function refinePaperRim(image:HooverRaster,w:number,h:number,coarse:HooverPoint[]):PaperRim|undefined {
 const area=Math.abs(polygonArea(coarse)),radius=Math.sqrt(area/Math.PI),centre=polygonCentroid(coarse);
 if(radius<65||!insidePolygon(centre,coarse))return;
 const n=w*h,mask=polygonMask(coarse,w,h),gray=new Float32Array(n),blur=new Float32Array(n),tmp=new Float32Array(n),high=new Float32Array(n),rough=new Float32Array(n);
 const kernel=[1,4,6,4,1],clamp=(v:number,max:number)=>Math.max(0,Math.min(max-1,v));
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const sx=clamp(Math.floor((x+.5)*image.width/w),image.width),sy=clamp(Math.floor((y+.5)*image.height/h),image.height),p=(sy*image.width+sx)*4;
  gray[y*w+x]=.299*image.data[p]+.587*image.data[p+1]+.114*image.data[p+2];
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let sum=0;for(let k=-2;k<=2;k++)sum+=gray[y*w+clamp(x+k,w)]*kernel[k+2];tmp[y*w+x]=sum/16;}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let sum=0;for(let k=-2;k<=2;k++)sum+=tmp[clamp(y+k,h)*w+x]*kernel[k+2];const pos=y*w+x;blur[pos]=sum/16;high[pos]=Math.abs(gray[pos]-blur[pos]);}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let sum=0;for(let k=-2;k<=2;k++)sum+=high[y*w+clamp(x+k,w)];tmp[y*w+x]=sum/5;}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let sum=0;for(let k=-2;k<=2;k++)sum+=tmp[clamp(y+k,h)*w+x];rough[y*w+x]=sum/5;}
 const border:number[]=[],inside:number[]=[],inset=Math.min(8,Math.floor(Math.min(w,h)/12));
 for(let x=inset;x<w-inset;x+=4)border.push(rough[inset*w+x],rough[(h-1-inset)*w+x]);
 for(let y=inset;y<h-inset;y+=4)border.push(rough[y*w+inset],rough[y*w+w-1-inset]);
 for(let y=4;y<h-4;y+=5)for(let x=4;x<w-4;x+=5){const p=y*w+x;if(mask[p])inside.push(rough[p]);}
 border.sort((a,b)=>a-b);inside.sort((a,b)=>a-b);
 const paper=border[Math.floor(border.length*.5)]??0,metal=inside[Math.floor(inside.length*.5)]??0;
 // This is the opposite texture polarity to the existing rough-paper pass.
 // In particular, low-texture synthetic/clean coins are left untouched.
 if(paper>3.5||(border[Math.floor(border.length*.75)]??0)>5||metal<7||metal<paper*2.5+2)return;
 const count=360,cos=new Float32Array(count),sin=new Float32Array(count),outer=new Int32Array(count),first=new Int32Array(count),protect=new Uint8Array(count),deepNotch=new Uint8Array(count);
 let maxR=0;for(const q of coarse)maxR=Math.max(maxR,Math.hypot(q.x-centre.x,q.y-centre.y));
 const stride=Math.ceil(maxR)+22,band=Math.min(80,Math.max(20,Math.round(radius*.31))),states=band+1;
 const sampleAt=(a:Float32Array,x:number,y:number)=>{
  x=Math.max(0,Math.min(w-1,x-.5));y=Math.max(0,Math.min(h-1,y-.5));
  const i=Math.floor(x),j=Math.floor(y),u=x-i,v=y-j,k=Math.min(w-1,i+1),l=Math.min(h-1,j+1);
  return (a[j*w+i]*(1-u)+a[j*w+k]*u)*(1-v)+(a[l*w+i]*(1-u)+a[l*w+k]*u)*v;
 };
 const tex=new Float32Array(count*stride),lum=new Float32Array(count*stride),st=new Float32Array(count*stride),sl=new Float32Array(count*stride);
 for(let i=0;i<count;i++){
  const a=i*2*Math.PI/count,dx=cos[i]=Math.cos(a),dy=sin[i]=Math.sin(a);let left=false;
  for(let r=0;r<stride;r++){
   const x=centre.x+dx*r,y=centre.y+dy*r,ix=Math.floor(x),iy=Math.floor(y),inMask=ix>=0&&ix<w&&iy>=0&&iy<h&&mask[iy*w+ix]!==0;
   if(inMask)outer[i]=r;else if(!left){first[i]=r;left=true;}
   tex[i*stride+r]=sampleAt(rough,x,y);lum[i*stride+r]=sampleAt(blur,x,y);
  }
  if(!left||outer[i]<20)return;
 }
 for(let i=0;i<count;i++)for(let r=0;r<stride;r++){
  const p=i*stride+r,a=((i+count-1)%count)*stride+r,b=((i+1)%count)*stride+r;
  st[p]=(tex[a]+2*tex[p]+tex[b])/4;sl[p]=(lum[a]+2*lum[p]+lum[b])/4;
 }
 const sorted=Array.from(outer).sort((a,b)=>a-b),typical=sorted[Math.floor(count/2)];
 // Keep a deep genuine notch and adjacent tips exactly as initially detected.
 for(let i=0;i<count;i++){
  const x=centre.x+cos[i]*outer[i],y=centre.y+sin[i]*outer[i];
  if(Math.min(outer[i],first[i])<typical*.78)for(let k=-3;k<=3;k++){const j=(i+count+k)%count;protect[j]=deepNotch[j]=1;}
  // A photograph edge supplies no evidence for removing visible metal.
  if(x<2||x>w-2||y<2||y>h-2)protect[i]=1;
 }
 const scores=new Float32Array(count*states).fill(-1e6),evidence=new Uint8Array(count*states);
 for(let i=0;i<count;i++){
  const o=outer[i],row=i*stride;scores[i*states]=0;
  if(protect[i])continue;
  for(let d=1;d<=band;d++){
   const r=o-d,p=i*states+d;if(r<20)continue;
   scores[p]=-2-.06*d;
   let inner=0,outerTexture=0,smooth=0,total=0;
   for(let k=5;k<=14;k++){inner+=st[row+r-k];outerTexture+=st[row+r+k];}
   inner/=10;outerTexture/=10;
   for(let k=r+4;k<Math.max(r+8,o+3);k++){if(st[row+k]<4.5)smooth++;total++;}
   if(inner<4.5||outerTexture>inner*.64||inner-outerTexture<3||smooth/total<.4)continue;
   const edge=Math.abs(sl[row+r+2]-sl[row+r-2]);
   scores[p]=.85*(inner-outerTexture)+2.4*Math.log((inner+2)/(outerTexture+2))+.09*Math.min(edge,35)-.05*d;
   evidence[p]=1;
  }
 }
 // Find a locally continuous trace. A short unsupported section (such as an
 // ink mark crossing the rim) can be bridged by neighbouring real edge
 // evidence. The deep notch stays fixed and its two tips are exempt from
 // smoothing across that discontinuity.
 const starts=Array.from({length:states},(_,i)=>i).sort((a,b)=>scores[b]-scores[a]).slice(0,3);
 let best=-Infinity,path:Int32Array|undefined;
 for(const start of starts){
  let dp=new Float32Array(states).fill(-1e6);dp[start]=scores[start];const back=new Int16Array(count*states).fill(-1);
  for(let i=1;i<count;i++){
   const next=new Float32Array(states).fill(-1e6),jump=protect[i]||protect[i-1];
   for(let d=0;d<states;d++){
    const p=i*states+d;if(scores[p]<=-1e5)continue;
    let value=-1e6,from=-1;
    for(let q=0;q<states;q++){
     if(dp[q]<=-1e5)continue;
     const delta=Math.abs(q-d),rad=Math.abs(outer[i]-d-outer[i-1]+q);
     const v=dp[q]-.1*delta-.015*delta*delta-(jump?.1:1.45)*rad-(jump?0:.21)*rad*rad;
     if(v>value){value=v;from=q;}
    }
    if(from>=0){next[d]=value+scores[p];back[p]=from;}
   }
   dp=next;
  }
  let last=-1,value=-1e6;
  for(let d=0;d<states;d++){const v=dp[d]-.3*Math.abs(d-start);if(v>value){value=v;last=d;}}
  if(last<0||value<=best)continue;
  const candidate=new Int32Array(count);candidate[count-1]=last;let valid=true;
  for(let i=count-1;i>0;i--){last=back[i*states+last];if(last<0){valid=false;break;}candidate[i-1]=last;}
  if(valid){path=candidate;best=value;}
 }
 if(!path)return;
 let substantial=0,credible=0;
 for(let i=0;i<count;i++)if(path[i]>=8){substantial++;if(evidence[i*states+path[i]])credible++;}
 // A tight, already-good cutout is not a candidate for this second pass.
 if(substantial/count<.08||credible<Math.max(10,substantial*.45))return;
 const radii=Float32Array.from(path,(d,i)=>outer[i]+1-Math.max(0,d-3));
 const refined=radii.slice();
 // A single very narrow paper/ink projection can survive the first trace
 // if the coarse boundary actually reaches the photo frame. Only suppress
 // it when the two neighbouring arcs agree and the strip being removed
 // has the texture of paper, not metal. Never apply to the genuine break.
 for(let i=0;i<count;i++){
  if(deepNotch[i])continue;
  const left=[-5,-4,-3,-2].map(k=>radii[(i+count+k)%count]).sort((a,b)=>a-b);
  const right=[2,3,4,5].map(k=>radii[(i+count+k)%count]).sort((a,b)=>a-b);
  const a=(left[1]+left[2])/2,b=(right[1]+right[2])/2,reference=(a+b)/2;
  if(Math.abs(a-b)>Math.max(8,radius*.04)||radii[i]-reference<Math.max(10,radius*.045))continue;
  let smoothPixels=0,total=0,inward=0;
  const begin=Math.round(reference),end=Math.floor(radii[i]),row=i*stride;
  for(let r=begin+3;r<end-1;r++){if(st[row+r]<5)smoothPixels++;total++;}
  for(let k=5;k<=14;k++)inward+=st[row+begin-k];
  if(total>=7&&smoothPixels/total>=.48&&inward/10>=4.5)refined[i]=Math.min(radii[i],reference+3);
 }
 const envelope:HooverPoint[]=Array.from(refined,(r,i)=>{
  return {x:Math.max(0,Math.min(w,centre.x+cos[i]*r)),y:Math.max(0,Math.min(h,centre.y+sin[i]*r))};
 });
 const gate=polygonMask(envelope,w,h),cut=Uint8Array.from(mask,(v,i)=>v&&gate[i]?1:0);
 try{
  const outline=approximateContour(externalContour(cut,w,h)),removedArea=area-Math.abs(polygonArea(outline));
  if(removedArea<area*.015||removedArea>area*.09)return;
  return {outline,support:credible/substantial,removedArea:Math.round(removedArea)};
 }catch{return;}
}
