import { centralComponent } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_contours.ts';
import { closeMask, gaussian } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_morphology.ts';
import { polygonArea, polygonMask } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_polygon.ts';
import type { HooverPoint, HooverRaster } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_types.ts';
export interface DarkRim {outline:HooverPoint[];support:number;removedArea:number}

/** Independent, high-confidence luminance rim trace for a bright coin on a
 * dark substrate when the colour/edge contour has retained a large
 * background attachment. No fitted circle: every vertex is independently
 * anchored to an observed physical edge around the connected bright seed. */
export function refineDarkRim(image:HooverRaster,w:number,h:number,coarse:HooverPoint[]):DarkRim|undefined {
 const initialArea=Math.abs(polygonArea(coarse));if(initialArea<Math.PI*65*65)return;
 const gray=new Float32Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const sx=Math.min(image.width-1,Math.floor((x+.5)*image.width/w)),sy=Math.min(image.height-1,Math.floor((y+.5)*image.height/h)),p=(sy*image.width+sx)*4;
  gray[y*w+x]=.299*image.data[p]+.587*image.data[p+1]+.114*image.data[p+2];
 }
 const light=gaussian(gray,w,h),border:number[]=[],inset=Math.min(8,Math.floor(Math.min(w,h)/12));
 for(let x=inset;x<w-inset;x+=4)border.push(light[inset*w+x],light[(h-1-inset)*w+x]);
 for(let y=inset;y<h-inset;y+=4)border.push(light[y*w+inset],light[y*w+w-1-inset]);
 border.sort((a,b)=>a-b);const median=border[Math.floor(border.length*.5)]??255,q95=border[Math.floor(border.length*.95)]??255;
 // Dark backdrop only; do not confuse bright paper, mixed backgrounds or
 // dark patina with a consistently brighter metal core.
 if(median>112||q95>155||q95-median>55)return;
 const threshold=Math.min(170,q95+10),bright=Uint8Array.from(light,v=>v>=threshold?1:0);
 let seed:Uint8Array;
 try{seed=centralComponent(closeMask(bright,w,h),w,h).mask;}catch{return;}
 let n=0,xsum=0,ysum=0;
 for(let p=0;p<seed.length;p++)if(seed[p]){n++;xsum+=p%w+.5;ysum+=Math.floor(p/w)+.5;}
 if(n<initialArea*.6||n>initialArea*.96)return;
 const cx=xsum/n,cy=ysum/n,radius=Math.sqrt(n/Math.PI);
 if(!seed[Math.floor(cy)*w+Math.floor(cx)])return;
 const maxR=Math.ceil(Math.hypot(w,h)),count=720,core=new Float32Array(count),radii=new Float32Array(count),supported=new Uint8Array(count),cos=new Float32Array(count),sin=new Float32Array(count);
 const at=(x:number,y:number)=>{
  x=Math.max(0,Math.min(w-1,x-.5));y=Math.max(0,Math.min(h-1,y-.5));
  const a=Math.floor(x),b=Math.floor(y),u=x-a,v=y-b,c=Math.min(w-1,a+1),d=Math.min(h-1,b+1);
  return (light[b*w+a]*(1-u)+light[b*w+c]*u)*(1-v)+(light[d*w+a]*(1-u)+light[d*w+c]*u)*v;
 };
 let support=0;
 for(let i=0;i<count;i++){
  const theta=i*Math.PI*2/count,dx=cos[i]=Math.cos(theta),dy=sin[i]=Math.sin(theta);
  let first=-1,last=-1;
  for(let r=0;r<maxR;r++){
   const x=Math.floor(cx+dx*r),y=Math.floor(cy+dy*r);if(x<0||y<0||x>=w||y>=h)break;
   if(seed[y*w+x])last=r;else if(first<0)first=r;
  }
  // No radial approximation of deep or disconnected flan features.
  if(last<20||first<0||last-first>Math.max(5,radius*.035))return;
  core[i]=last;
  let best=-Infinity,edge=-1;
  for(let r=Math.max(10,last-3);r<=last+12;r++){
   // Require source pixels on both sides of the edge, including exterior.
   const x=cx+dx*(r+12),y=cy+dy*(r+12);if(x<1||y<1||x>w-1||y>h-1)continue;
   let inside=0,outside=0,far=0;
   for(let k=2;k<=6;k++){inside+=at(cx+dx*(r-k),cy+dy*(r-k));outside+=at(cx+dx*(r+k),cy+dy*(r+k));}
   for(let k=8;k<=12;k++)far+=at(cx+dx*(r+k),cy+dy*(r+k));
   inside/=5;outside/=5;far/=5;
   const contrast=inside-outside;
   if(inside<median+32||outside>q95+8||far>q95+12||contrast<24)continue;
   const step=at(cx+dx*(r-1.5),cy+dy*(r-1.5))-at(cx+dx*(r+1.5),cy+dy*(r+1.5));
   if(step<12)continue;
   const score=contrast+.6*step-.6*Math.abs(r-last);
   if(score>best){best=score;edge=r;}
  }
  if(edge>=0){supported[i]=1;radii[i]=Math.max(last+3,edge+4);support++;}
  else radii[i]=last+5;
 }
 if(support/count<.94)return;
 // Never guess a wide missing edge. Short unsupported arcs can receive only
 // the conservative outward margin, not an inward interpolation.
 let gap=0,maxGap=0;for(let i=0;i<count*2;i++){if(!supported[i%count]){gap++;maxGap=Math.max(maxGap,gap);}else gap=0;}
 if(maxGap>10)return;
 const outline:HooverPoint[]=Array.from(radii,(r,i)=>{
  const a=radii[(i+count-2)%count],b=radii[(i+count-1)%count],c=radii[(i+1)%count],d=radii[(i+2)%count];
  const safe=Math.max(r,(a+2*b+3*r+2*c+d)/9);
  return {x:Math.max(0,Math.min(w,cx+cos[i]*safe)),y:Math.max(0,Math.min(h,cy+sin[i]*safe))};
 });
 const finalArea=Math.abs(polygonArea(outline)),removedArea=initialArea-finalArea;
 if(removedArea<initialArea*.045||removedArea>initialArea*.25)return;
 const oldMask=polygonMask(coarse,w,h),candidate=polygonMask(outline,w,h);
 let added=0,removed=0,lostBright=0,lostSeed=0;
 for(let p=0;p<candidate.length;p++){
  if(candidate[p]&&!oldMask[p])added++;
  if(!candidate[p]&&seed[p])lostSeed++;
  if(oldMask[p]&&!candidate[p]){removed++;if(light[p]>threshold+8)lostBright++;}
 }
 // Only a substantial dark-background attachment may be discarded. A
 // strongly lit feature, large notch change, or missing seed rejects the
 // entire alternate trace, leaving the existing protected result intact.
 if(lostSeed>n*.0005||added>finalArea*.005||lostBright>removed*.025)return;
 return {outline,support:support/count,removedArea:Math.round(removedArea)};
}
