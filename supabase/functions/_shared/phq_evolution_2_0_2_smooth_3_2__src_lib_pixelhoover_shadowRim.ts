import { approximateContour, externalContour } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_contours.ts';
import { insidePolygon, polygonArea, polygonCentroid, polygonMask } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_polygon.ts';
import type { HooverPoint, HooverRaster } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_types.ts';
interface Sample {r:number;g:number;red:number;l:number}
export interface ShadowRim {outline:HooverPoint[];support:number;removedArea:number}
/** Local cast-shadow evidence, not a fitted circle. On a copper rim, a darkened
 * patch of the surrounding paper retains its normalized RGB chromaticity.
 * Require continuous evidence of a redder metal edge before shaving this
 * exterior-only band. Ambiguous sectors retain the provisional perimeter. */
export function refineChromaticShadow(image:HooverRaster,w:number,h:number,coarse:HooverPoint[]):ShadowRim|undefined{
 const area=Math.abs(polygonArea(coarse)),radius=Math.sqrt(area/Math.PI),centre=polygonCentroid(coarse);
 if(radius<65||!insidePolygon(centre,coarse))return;
 const count=360,outer=new Float32Array(count),cut=new Float32Array(count),confirmed=new Uint8Array(count),band=Math.min(48,Math.max(12,Math.round(radius*.28))),tau=Math.PI*2;
 const distance=(a:Sample,b:Sample)=>Math.hypot(a.r-b.r,a.g-b.g);
 const at=(x:number,y:number):Sample|undefined=>{
  if(x<2||y<2||x>w-2||y>h-2)return;
  let rr=0,gg=0,bb=0;
  for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
   const sx=Math.floor((x+i)*image.width/w),sy=Math.floor((y+j)*image.height/h),p=(sy*image.width+sx)*4;
   if(image.data[p+3]!==255)return;
   rr+=image.data[p];gg+=image.data[p+1];bb+=image.data[p+2];
  }
  const sum=rr+gg+bb;if(sum<90)return;
  return {r:rr/sum,g:gg/sum,red:(rr-gg)/sum,l:(.299*rr+.587*gg+.114*bb)/9};
 };
 for(let i=0;i<count;i++){
  const a=i*tau/count,dx=Math.cos(a),dy=Math.sin(a),hits:number[]=[];
  for(let j=0;j<coarse.length;j++){
   const p=coarse[j],q=coarse[(j+1)%coarse.length],ex=q.x-p.x,ey=q.y-p.y,den=dx*ey-dy*ex;
   if(Math.abs(den)<1e-8)continue;
   const ax=p.x-centre.x,ay=p.y-centre.y,t=(ax*ey-ay*ex)/den,u=(ax*dy-ay*dx)/den;
   if(t>0&&u>=0&&u<1)hits.push(t);
  }
  if(!hits.length)continue;
  const o=outer[i]=Math.max(...hits);
  if(hits.length!==1||o<radius*.78)continue;
  const sample=(r:number)=>at(centre.x+dx*r,centre.y+dy*r);
  const average=(lo:number,hi:number):Sample|undefined=>{
   let r=0,g=0,red=0,l=0,n=0;for(let k=lo;k<=hi;k+=2){const s=sample(k);if(!s)return;r+=s.r;g+=s.g;red+=s.red;l+=s.l;n++;}
   return {r:r/n,g:g/n,red:red/n,l:l/n};
  };
  const bg=average(o+8,o+18);
  if(!bg||bg.l<95||bg.red>.105||bg.red<-.045)continue;
  let best=0;
  for(let d=7;d<=band;d++){
   const r=o-d,inner=average(r-8,r-3),shadow=average(r+3,Math.min(o-1,r+8));
   if(!inner||!shadow||inner.red<.105||inner.red-shadow.red<.045||distance(inner,bg)<.045||distance(shadow,bg)>.032||shadow.l>bg.l-10||inner.l>shadow.l-4)continue;
   let matches=0,total=0;
   for(let k=r+3;k<o;k+=2){const s=sample(k);total++;if(s&&distance(s,bg)<.04&&s.l<bg.l-7)matches++;}
   if(total<3||matches/total<.80)continue;
   const score=inner.red-shadow.red-distance(shadow,bg)*.6+matches/total*.02-d*.0007;
   if(score>best){best=score;cut[i]=Math.min(o,r+4);}
  }
  if(best>0)confirmed[i]=1;
 }
 // Evidence must persist along the edge. Short isolated marks, patina and
 // individual dark relief pixels must never trigger a trim.
 const supported=confirmed.slice();
 for(let i=0;i<count;i++)if(confirmed[i]){
  let n=0;for(let j=-4;j<=4;j++)n+=confirmed[(i+j+count)%count];
  if(n<7)supported[i]=0;
 }
 const support=supported.reduce((n,v)=>n+v,0)/count;if(support<.045)return;
 const mask=polygonMask(coarse,w,h);let removed=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const p=y*w+x;if(!mask[p])continue;
  const dx=x+.5-centre.x,dy=y+.5-centre.y,r=Math.hypot(dx,dy),angle=(Math.atan2(dy,dx)+tau)%tau*count/tau,i=Math.floor(angle),j=(i+1)%count;
  if(!supported[i]||!supported[j])continue;
  // Prefer the outer of the two supported radii; never interpolate inwards
  // across an unsupported edge/notch. Four analysis pixels of safety above.
  if(r>Math.max(cut[i],cut[j])){mask[p]=0;removed++;}
 }
 if(removed<area*.002||removed>area*.085)return;
 const outline=approximateContour(externalContour(mask,w,h)),newArea=Math.abs(polygonArea(outline));
 if(newArea>=area||newArea<area*.91)return;
 return {outline,support,removedArea:Math.round(area-newArea)};
}
