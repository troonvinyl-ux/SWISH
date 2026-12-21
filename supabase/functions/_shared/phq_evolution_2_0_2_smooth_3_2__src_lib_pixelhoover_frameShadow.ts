import { insidePolygon, polygonArea, polygonCentroid, simplePolygon } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_polygon.ts';
import type { HooverPoint, HooverRaster } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_types.ts';

type Colour={r:number;g:number;b:number;light:number};
const median=(v:number[])=>v.sort((a,b)=>a-b)[Math.floor(v.length/2)];
const chroma=(c:Colour)=>Math.hypot(c.r-1/3,c.g-1/3,c.b-1/3);
const dist=(a:Colour,b:Colour)=>Math.hypot(a.r-b.r,a.g-b.g,a.b-b.b);

/** Rescue a frame-connected cast shadow before the clipped-coin guard.
 * A shadow changes brightness, but the paper's normalized RGB hue persists.
 * Require a continuous surface-coloured exterior and a distinct metal step;
 * never extrapolate beyond the photograph or assume a circular coin. */
export function recoverFrameShadow(image:HooverRaster,w:number,h:number,outline:HooverPoint[]):HooverPoint[]{
 if(outline.length<3||!outline.some(p=>p.x<=1||p.y<=1||p.x>=w-1||p.y>=h-1))return outline;
 const centre=polygonCentroid(outline),area=Math.abs(polygonArea(outline));
 if(!insidePolygon(centre,outline)||area<800)return outline;
 const at=(x:number,y:number):Colour|undefined=>{
  if(x<0||x>=w||y<0||y>=h)return;
  const sx=Math.min(image.width-1,Math.floor(x*image.width/w)),sy=Math.min(image.height-1,Math.floor(y*image.height/h)),p=(sy*image.width+sx)*4;
  if(image.data[p+3]!==255)return;
  const r=image.data[p],g=image.data[p+1],b=image.data[p+2],sum=r+g+b;
  if(sum<55)return;
  return {r:r/sum,g:g/sum,b:b/sum,light:sum/3};
 };
 // Infer the visible surrounding surface from unaffected frame segments,
 // not from pixels beyond the suspect shadow's clipped outer boundary.
 const samples:Colour[]=[];let sides=0;
 for(let side=0;side<4;side++){
  let n=0;
  for(let k=0;k<64;k++){
   const t=(k+.5)/64,x=side===0?1.5:side===1?w-1.5:t*w,y=side===2?1.5:side===3?h-1.5:t*h;
   if(insidePolygon({x,y},outline))continue;
   const s=at(x,y);if(s){samples.push(s);n++;}
  }
  if(n>=8)sides++;
 }
 if(samples.length<32||sides<2)return outline;
 const bg={r:median(samples.map(s=>s.r)),g:median(samples.map(s=>s.g)),b:median(samples.map(s=>s.b)),light:median(samples.map(s=>s.light))};
 const saturation=chroma(bg);
 // Neutral surfaces and mixed backgrounds do not provide a reliable hue
 // discriminator: genuinely clipped silver/black coins must remain rejected.
 if(saturation<.035||bg.light<65||samples.filter(s=>dist(s,bg)<.045).length/samples.length<.70)return outline;
 function paper(c:Colour):boolean{
  const cs=chroma(c);
  if(dist(c,bg)<=.035)return true;
  if(cs<saturation*.43||cs>saturation*3.2)return false;
  const dot=(c.r-1/3)*(bg.r-1/3)+(c.g-1/3)*(bg.g-1/3)+(c.b-1/3)*(bg.b-1/3);
  return dot/(cs*saturation)>=.94;
 }
 function metal(c:Colour):boolean{return !paper(c)&&dist(c,bg)>=.055;}
 // Sample along the existing contour itself, preserving vertices and notches.
 const dense:HooverPoint[]=[];
 for(let i=0;i<outline.length;i++){
  const p=outline[i],q=outline[(i+1)%outline.length],n=Math.max(1,Math.ceil(Math.hypot(q.x-p.x,q.y-p.y)/2));
  for(let j=0;j<n;j++)dense.push({x:p.x+(q.x-p.x)*j/n,y:p.y+(q.y-p.y)*j/n});
 }
 if(dense.length>5000)return outline;
 const rays=dense.map(p=>{
  const dx=p.x-centre.x,dy=p.y-centre.y,r0=Math.hypot(dx,dy),ux=dx/r0,uy=dy/r0;
  const ray={r0,ux,uy,cut:0};
  if(r0<25)return ray;
  const sample=(r:number)=>at(centre.x+ux*r,centre.y+uy*r);
  let dark=0,run=0;
  // Up to 45% of this radius: only a continuous paper-coloured strip
  // may be removed. Never scan through the established metal into relief.
  for(let d=.75;d<=Math.min(96,r0*.45);d+=.5){
   const r=r0-d,c=sample(r);if(!c)break;
   if(paper(c)){
    run+=.5;if(c.light<bg.light*.82)dark+=.5;continue;
   }
   if(run>=4&&dark>=3&&metal(c)){
    let stable=true;
    for(let k=.5;k<=3;k+=.5){const inner=sample(r-k);if(!inner||!metal(inner)){stable=false;break;}}
    // Retain an outer safety margin at the measured transition.
    if(stable)ray.cut=Math.max(0,d-1.5);
   }
   break;
  }
  return ray;
 });
 const n=rays.length,cut=rays.map((r,i)=>{
  if(!r.cut)return 0;
  let support=0,total=0,weight=0;
  for(let j=-3;j<=3;j++){
   const c=rays[(i+j+n)%n].cut,k=4-Math.abs(j);
   if(c>0)support++;
   total+=c*k;weight+=k;
  }
  return support>=6?Math.min(r.cut,total/weight):0;
 });
 if(!cut.some(c=>c>1))return outline;
 const result=dense.map((p,i)=>({x:p.x-rays[i].ux*cut[i],y:p.y-rays[i].uy*cut[i]}));
 const removed=area-Math.abs(polygonArea(result));
 if(removed<area*.001||removed>area*.25||!simplePolygon(result))return outline;
 return result;
}
