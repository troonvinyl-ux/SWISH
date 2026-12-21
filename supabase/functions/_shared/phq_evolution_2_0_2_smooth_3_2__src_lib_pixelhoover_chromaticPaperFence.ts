import { approximateContour, centralComponent, externalContour } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_contours.ts';
import { closeMask } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_morphology.ts';
import { polygonCentroid, simplePolygon } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_polygon.ts';
import type { RawImageBuffer, Point } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_removeCoinBackground.ts';

type Fence = {originalPolygon:Point[];originalCentroid:Point;candidateCount:number};
const quantile=(values:number[],q:number)=>values.sort((a,b)=>a-b)[Math.floor((values.length-1)*q)];
/**
 * Narrow, shape-agnostic paper-shadow recovery.
 * Normalised blue/red chromaticity is insensitive to a neutral cast shadow;
 * use it only when the surrounding paper is demonstrably warm and the coin
 * centre is demonstrably cool. No fitted circle, invented radius, RGB editing
 * or blanket erosion. Other photographs use the frozen engine unchanged.
 */
export function chromaticPaperFence(original:RawImageBuffer):Fence|undefined {
 const {width:ow,height:oh,data}=original;
 if(ow<64||oh<64||data.length!==ow*oh*4)return;
 const scale=Math.min(1,768/Math.max(ow,oh)),w=Math.round(ow*scale),h=Math.round(oh*scale);
 const sx=ow/w,sy=oh/h,n=w*h;
 const index=(x:number,y:number)=>(Math.min(oh-1,Math.floor((y+.5)*sy))*ow+Math.min(ow-1,Math.floor((x+.5)*sx)))*4;
 const score=(i:number)=>(data[i+2]-data[i])/Math.max(48,data[i]+data[i+1]+data[i+2]);
 const borders:number[]=[],centres:number[]=[];
 const band=Math.max(2,Math.floor(Math.min(w,h)*.035));
 // Cheap colour gate: ordinary photos never enter the full-resolution
 // recovery analysis, and continue to use the proven frozen method.
 for(let y=0;y<h;y+=3)for(let x=0;x<w;x+=3){
  if(x<band||x>=w-band||y<band||y>=h-band)borders.push(score(index(x,y)));
  if(Math.abs(x-w/2)<w*.12&&Math.abs(y-h/2)<h*.12)centres.push(score(index(x,y)));
 }
 if(!borders.length||!centres.length)return;
 const bg=quantile(borders,.5),bg90=quantile(borders,.90),fg=quantile(centres,.5),fg20=quantile(centres,.20);
 if(bg>-.023||bg90>.012||fg<.075||fg20<.035||fg-bg<.13)return;
 const chroma=new Float32Array(n),lum=new Float32Array(n);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const p=y*w+x,i=index(x,y);
  if(data[i+3]!==255)return;
  chroma[p]=score(i);lum[p]=(data[i]+data[i+1]+data[i+2])/3;
 }
 // A conservative transition between cool metal and warm/neutral shaded paper.
 // Smooth the score over three pixels, not the RGB or the finished coin.
 const threshold=Math.max(-.012,Math.min(.012,bg90-.008));
 const raw=new Uint8Array(n);
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
  const p=y*w+x,c=(chroma[p]*4+chroma[p-1]+chroma[p+1]+chroma[p-w]+chroma[p+w])/8;
  if(c>threshold && (lum[p]<170||c>.025))raw[p]=1;
 }
 try {
  const selected=centralComponent(closeMask(raw,w,h),w,h);
  const mask=selected.mask;
  let left=w,right=-1,top=h,bottom=-1,area=0,strong=0;
  for(let p=0;p<n;p++)if(mask[p]){
   const x=p%w,y=Math.floor(p/w);
   left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
   area++;if(chroma[p]>.035)strong++;
  }
  // Insist on an isolated, substantial, colour-supported object with real
  // margins: never return a clipped or nearly blank photo as successful.
  if(left<2||top<2||right>=w-2||bottom>=h-2||area<n*.06||area>n*.78||
   right-left<Math.min(w,h)*.12||bottom-top<Math.min(w,h)*.12||
   strong<area*.65||selected.candidates>1)return;
  const outline=approximateContour(externalContour(mask,w,h),.65);
  const polygon=outline.map(p=>({x:p.x*sx,y:p.y*sy}));
  const refined=refineCoolMetalRim(original,polygon);
  return {originalPolygon:refined,originalCentroid:polygonCentroid(refined),candidateCount:0};
 }catch{return;}
}

/** Refine only a few source pixels along the colour-supported perimeter. This
 * retains metallic highlights that a coarse chroma mask can narrowly miss.
 * There is no global shrink or shape prior. */
function refineCoolMetalRim(original:RawImageBuffer,polygon:Point[]):Point[] {
 const {width:w,height:h,data}=original;
 const unit=Math.max(1,Math.max(w,h)/1536);
 const distances=polygon.map((p,i)=>Math.hypot(p.x-polygon[(i+1)%polygon.length].x,p.y-polygon[(i+1)%polygon.length].y));
 const total=distances.reduce((a,v)=>a+v,0),n=Math.max(60,Math.min(1400,Math.round(total/(3*unit))));
 const path:Point[]=[];let at=0,travel=0;
 for(let k=0;k<n;k++){
  const target=k*total/n;while(at<distances.length-1&&travel+distances[at]<target){travel+=distances[at++];}
  const p=polygon[at],q=polygon[(at+1)%polygon.length],t=distances[at]?(target-travel)/distances[at]:0;
  path.push({x:p.x+(q.x-p.x)*t,y:p.y+(q.y-p.y)*t});
 }
 const center=polygonCentroid(polygon),shift=new Float32Array(n),support=new Uint8Array(n),normals:Point[]=[];
 const sample=(x:number,y:number)=>{
  const xx=Math.max(0,Math.min(w-1,x)),yy=Math.max(0,Math.min(h-1,y)),ix=Math.floor(xx),iy=Math.floor(yy),fx=xx-ix,fy=yy-iy;
  let r=0,g=0,b=0;
  for(let dy=0;dy<=1;dy++)for(let dx=0;dx<=1;dx++){
   const offset=(Math.min(h-1,iy+dy)*w+Math.min(w-1,ix+dx))*4,weight=(dx?fx:1-fx)*(dy?fy:1-fy);
   r+=data[offset]*weight;g+=data[offset+1]*weight;b+=data[offset+2]*weight;
  }
  return {q:(b-r)/Math.max(48,r+g+b),l:(r+g+b)/3};
 };
 for(let i=0;i<n;i++){
  const p=path[i],a=path[(i+n-2)%n],b=path[(i+2)%n],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
  if(!len){normals.push({x:0,y:0});continue;}
  let nx=dy/len,ny=-dx/len;
  if(nx*(p.x-center.x)+ny*(p.y-center.y)<0){nx=-nx;ny=-ny;}
  normals.push({x:nx,y:ny});
  let best=0,bestShift=0;
  const local=(r:number)=>{
   let q=0,l=0;
   for(const s of [-unit,0,unit]){const v=sample(p.x+nx*r-ny*s,p.y+ny*r+nx*s);q+=v.q;l+=v.l;}
   return {q:q/3,l:l/3};
  };
  for(let t=-4*unit;t<=4*unit;t+=unit*.5){
   const a=local(t-1.6*unit),b=local(t+1.6*unit),inside=local(t-3.5*unit),outside=local(t+3.5*unit);
   const dQ=a.q-b.q,wideQ=inside.q-outside.q,dL=b.l-a.l;
   if(!((dQ>.018&&wideQ>.008)||(dL>26&&inside.q>-.023&&outside.q<.025)))continue;
   const score=dQ*500+wideQ*180+Math.max(0,dL)*.27-Math.abs(t/unit)*1.5;
   if(score>best){best=score;bestShift=t;}
  }
  if(best>8){support[i]=1;shift[i]=bestShift;}
 }
 const refined=path.map((p,i)=>{
  if(!support[i])return p;
  const near:number[]=[];
  for(let k=-2;k<=2;k++){const j=(i+k+n)%n;if(support[j])near.push(shift[j]);}
  if(near.length<3)return p;
  const med=quantile(near,.5);
  if(Math.abs(med-shift[i])>3*unit)return p;
  const t=(shift[i]+med)*.5;
  return {x:p.x+normals[i].x*t,y:p.y+normals[i].y*t};
 });
 return simplePolygon(refined)?refined:polygon;
}
