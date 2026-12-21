import { approximateContour, externalContour } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_contours.ts';
import { ellipseOutline, fitRimEllipse } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_ellipseFit.ts';
import { erodeMask, fillEnclosed, openMask } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_morphology.ts';
import { polygonArea, polygonMask } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_polygon.ts';
import type { HooverPoint, HooverRaster } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_types.ts';
type Chroma=[number,number];
const distance=(a:Chroma,b:Chroma)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const median=(a:number[])=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
/** Chromaticity is independent of cast-shadow luminance. Only enable this
 * additional cleanup when the surrounding colour and central specimen are
 * demonstrably distinct. Neutral or same-colour images use the old engine. */
export function attachmentEvidence(image:HooverRaster,w:number,h:number):Uint8Array|undefined {
 const at=(x:number,y:number):Chroma|undefined=>{const i=(Math.floor((y+.5)*image.height/h)*image.width+Math.floor((x+.5)*image.width/w))*4;const r=image.data[i],g=image.data[i+1],b=image.data[i+2],sum=r+g+b;return image.data[i+3]===255&&sum>=75?[r/sum,g/sum]:undefined;};
 const border:Chroma[]=[],core:Chroma[]=[];
 for(let i=0;i<64;i++){const x=Math.floor(i*(w-1)/63),y=Math.floor(i*(h-1)/63);for(const v of [at(x,1),at(x,h-2),at(1,y),at(w-2,y)])if(v)border.push(v);}
 for(let j=0;j<15;j++)for(let i=0;i<15;i++){const v=at(Math.floor(w*(.4+i*.2/14)),Math.floor(h*(.4+j*.2/14)));if(v)core.push(v);}
 if(border.length<100||core.length<120)return;
 const centre=(samples:Chroma[]):Chroma=>[median(samples.map(v=>v[0])),median(samples.map(v=>v[1]))];
 const bg=centre(border),metal=centre(core),separation=distance(bg,metal);
 if(separation<.065||distance(bg,[1/3,1/3])<.045)return;
 const tolerance=Math.min(.045,separation*.38);
 if(border.filter(v=>distance(v,bg)<tolerance).length<border.length*.75||core.filter(v=>distance(v,bg)>tolerance*1.8).length<core.length*.85)return;
 const out=new Uint8Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const v=at(x,y);if(v&&distance(v,bg)<=tolerance&&distance(v,metal)>tolerance*1.5)out[y*w+x]=1;}
 return out;
}
/** Opening before any close can sever a hair or thin scratch. Restore pixels
 * unless their original source chromaticity independently supports background. */
export function severThinBridges(mask:Uint8Array,w:number,h:number,evidence:Uint8Array):Uint8Array {
 const r=Math.min(5,Math.max(1,Math.round(Math.min(w,h)/60))),opened=openMask(mask,w,h,r);
 return Uint8Array.from(mask,(v,p)=>v&&(!evidence[p]||opened[p])?1:0);
}
export function contourCircularity(points:HooverPoint[]):number {
 const perimeter=points.reduce((s,p,i)=>{const q=points[(i+1)%points.length];return s+Math.hypot(p.x-q.x,p.y-q.y);},0);
 return perimeter?4*Math.PI*Math.abs(polygonArea(points))/(perimeter*perimeter):0;
}
/** Trim only exterior-connected, independently background-coloured pixels.
 * An ellipse is a geometric suggestion, never a replacement coin silhouette.
 * Neither low circularity nor a thin genuine metal feature justifies erosion. */
export function refineAttachmentRim(coarse:HooverPoint[],w:number,h:number,evidence:Uint8Array):{outline:HooverPoint[];removed:number;ellipse:boolean}|undefined {
 if(coarse.some(p=>p.x<=0||p.y<=0||p.x>=w||p.y>=h))return;
 const mask=polygonMask(coarse,w,h),area=Math.abs(polygonArea(coarse)),radius=Math.sqrt(area/Math.PI);
 if(radius<24)return;
 const opened=openMask(mask,w,h,Math.min(5,Math.max(1,Math.round(radius*.06))));
 const inner=erodeMask(mask,w,h,Math.min(18,Math.max(2,Math.round(radius*.075))));
 let ellipseMask:Uint8Array|undefined;
 try {const candidate=approximateContour(externalContour(opened,w,h),.75),circularity=contourCircularity(candidate);
  if(circularity>.82){const fit=fitRimEllipse(candidate);if(fit&&Math.abs(Math.PI*fit.major*fit.minor/Math.abs(polygonArea(candidate))-1)<.06){ellipseMask=polygonMask(ellipseOutline(fit),w,h);}}
 }catch{/* retain irregular source contour */}
 const result=mask.slice(),queue=new Int32Array(mask.length),seen=new Uint8Array(mask.length);let head=0,tail=0;
 const add=(p:number)=>{if(!seen[p]&&mask[p]&&evidence[p]&&(!inner[p]||!opened[p]||(ellipseMask&&!ellipseMask[p]))){seen[p]=1;queue[tail++]=p;}};
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const p=y*w+x;if(mask[p]&&(!mask[p-1]||!mask[p+1]||!mask[p-w]||!mask[p+w]))add(p);}
 while(head<tail){const p=queue[head++],x=p%w,y=Math.floor(p/w);result[p]=0;if(x)add(p-1);if(x+1<w)add(p+1);if(y)add(p-w);if(y+1<h)add(p+w);}
 // Limit speculative cleanup; topology and retained interior remain unchanged.
 if(tail<3||tail>area*.12)return;
 try {const outline=approximateContour(externalContour(fillEnclosed(result,w,h),w,h));const newArea=Math.abs(polygonArea(outline));if(newArea>=area||newArea<area*.88)return;return {outline,removed:Math.round(area-newArea),ellipse:!!ellipseMask};}catch{return;}
}
