import { detectCoinFence } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_removeCoinBackground.ts';
import type { RawImageBuffer, Point } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_removeCoinBackground.ts';
import { polygonCentroid, simplePolygon } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_polygon.ts';

type Fence = ReturnType<typeof detectCoinFence>;
const median=(arr:number[])=>arr.sort((a,b)=>a-b)[Math.floor(arr.length/2)];
/** Fast evidence gate: use signed bright-metal transitions only for a clearly
 * brighter central object on darker surrounding material. The general-purpose
 * frozen algorithm remains untouched. */
export function brightMetalFence(original:RawImageBuffer):Fence|undefined {
 const {width:w,height:h,data}=original;
 if(w<64||h<64||data.length!==w*h*4)return;
 const luminance=(x:number,y:number)=>{
  const xx=Math.max(0,Math.min(w-1,x)),yy=Math.max(0,Math.min(h-1,y));
  const x0=Math.floor(xx),y0=Math.floor(yy),x1=Math.min(w-1,x0+1),y1=Math.min(h-1,y0+1),fx=xx-x0,fy=yy-y0;
  const at=(px:number,py:number)=>{const i=(py*w+px)*4;return (data[i]*.299+data[i+1]*.587+data[i+2]*.114);};
  return (at(x0,y0)*(1-fx)+at(x1,y0)*fx)*(1-fy)+(at(x0,y1)*(1-fx)+at(x1,y1)*fx)*fy;
 };
 const border:number[]=[],centre:number[]=[],borderChroma:number[]=[],centreChroma:number[]=[],steps=48;
 for(let iy=0;iy<steps;iy++)for(let ix=0;ix<steps;ix++){
  const x=(ix+.5)*w/steps,y=(iy+.5)*h/steps;
  const i=(Math.floor(y)*w+Math.floor(x))*4,r=data[i],g=data[i+1],b=data[i+2],q=(b-r)/Math.max(48,r+g+b);
  if(ix<2||ix>=steps-2||iy<2||iy>=steps-2){border.push(luminance(x,y));borderChroma.push(q);}
  if(Math.abs(ix-steps/2)<steps*.12&&Math.abs(iy-steps/2)<steps*.12){centre.push(luminance(x,y));centreChroma.push(q);}
 }
 const bg=median(border),fg=median(centre),bg80=border[Math.floor(border.length*.8)];
 if(bg>135||fg<150||fg-bg<48||fg-bg80<16||Math.abs(median(borderChroma))>.045||Math.abs(median(centreChroma))>.07)return;
 let base:Fence;
 try{base=detectCoinFence(original);}catch{return;}
 const pts=base.originalPolygon, minX=Math.min(...pts.map(p=>p.x)),maxX=Math.max(...pts.map(p=>p.x)),minY=Math.min(...pts.map(p=>p.y)),maxY=Math.max(...pts.map(p=>p.y));
 if(minX<=1||minY<=1||maxX>=w-2||maxY>=h-2)return base;
 const size=Math.min(maxX-minX,maxY-minY);
 if(size<Math.min(w,h)*.12)return base;
 // Subdivide the existing observed fence, without fitting a regular shape.
 const path:Point[]=pts.flatMap((p,i)=>{const next=pts[(i+1)%pts.length];return [p,{x:(p.x+next.x)/2,y:(p.y+next.y)/2}];});
 const n=path.length,unit=Math.max(1,size/400),inward=Math.min(38*unit,size*.065),outward=7*unit;
 const shifts=new Float32Array(n),supported=new Uint8Array(n),normals:Point[]=[];
 for(let i=0;i<n;i++){
  const p=path[i],a=path[(i+n-3)%n],b=path[(i+3)%n],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
  if(len<.01){normals.push({x:0,y:0});continue;}
  let nx=dy/len,ny=-dx/len;
  if(nx*(p.x-base.originalCentroid.x)+ny*(p.y-base.originalCentroid.y)<0){nx=-nx;ny=-ny;}
  normals.push({x:nx,y:ny});
  const sample=(d:number)=>{let sum=0;for(const t of [-unit,0,unit])sum+=luminance(p.x+nx*d-ny*t,p.y+ny*d+nx*t);return sum/3;};
  let best=-Infinity,bestShift=0;
  for(let t=outward;t>=-inward;t-=unit*.5){
   const il=sample(t-2*unit),ol=sample(t+2*unit),inside=(sample(t-4*unit)+sample(t-6*unit))/2,outside=(sample(t+4*unit)+sample(t+6*unit))/2;
   const sharp=il-ol,contrast=inside-outside;
   if(sharp<17||contrast<23||inside<Math.max(bg+22,130))continue;
   const score=sharp*.75+contrast*.45-Math.abs(t/unit)*.25;
   if(score>best){best=score;bestShift=t;}
  }
  if(best>-Infinity){shifts[i]=bestShift;supported[i]=1;}
 }
 // Apply a correction only where neighbouring observations agree. Missing
 // or conflicting evidence keeps the frozen outline rather than guessing.
 if(supported.reduce((a,v)=>a+v,0)<n*.70)return base;
 const output=path.map((p,i)=>{
  if(!supported[i])return p;
  const near:number[]=[];for(let k=-3;k<=3;k++){const j=(i+k+n)%n;if(supported[j])near.push(shifts[j]);}
  if(near.length<5)return p;
  const med=median(near);
  if(Math.abs(med-shifts[i])>unit*5)return p;
  const shift=(med+shifts[i])*.5;
  return {x:Math.max(0,Math.min(w-1,p.x+normals[i].x*shift)),y:Math.max(0,Math.min(h-1,p.y+normals[i].y*shift))};
 });
 if(!simplePolygon(output))return base;
 return {...base,originalPolygon:output,originalCentroid:polygonCentroid(output)};
}
