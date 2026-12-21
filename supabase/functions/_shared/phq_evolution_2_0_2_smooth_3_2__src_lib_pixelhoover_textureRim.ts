import { insidePolygon, polygonArea, polygonCentroid } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_polygon.ts';
import type { HooverPoint, HooverRaster } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_types.ts';

export interface TextureRim { outline:HooverPoint[]; support:number; removedArea:number }

/** Detect the persistent transition from granular substrate to smoother metal.
 * This works only in a narrow band around the detected perimeter. The selected
 * path has independently varying radii (not a fitted circle or ellipse).
 * If the substrate is not consistently rougher, leave the original path alone. */
export function refineTextureRim(image:HooverRaster,w:number,h:number,outline:HooverPoint[]):TextureRim|undefined {
 const centre=polygonCentroid(outline),area=Math.abs(polygonArea(outline)),radius=Math.sqrt(area/Math.PI);
 if(radius<45||!insidePolygon(centre,outline))return;
 const count=360,outer=new Float32Array(count),cos=new Float32Array(count),sin=new Float32Array(count);
 let maxR=0;
 for(let i=0;i<count;i++){
  const angle=i*2*Math.PI/count,dx=cos[i]=Math.cos(angle),dy=sin[i]=Math.sin(angle);
  const hits:number[]=[];
  for(let j=0;j<outline.length;j++){
   const a=outline[j],b=outline[(j+1)%outline.length],ex=b.x-a.x,ey=b.y-a.y,den=dx*ey-dy*ex;
   if(Math.abs(den)<1e-8)continue;
   const ax=a.x-centre.x,ay=a.y-centre.y,t=(ax*ey-ay*ex)/den,u=(ax*dy-ay*dx)/den;
   if(t>0&&u>=0&&u<1)hits.push(t);
  }
  // Ignore the small repeated crossings created by background fringe; preserve
  // genuinely deep reentrant concavities by falling back to the original path.
  if(!hits.length||Math.max(...hits)-Math.min(...hits)>Math.min(35,radius*.13))return;
  outer[i]=Math.max(...hits);maxR=Math.max(maxR,hits[0]);
 }
 const n=w*h,gray=new Float32Array(n),tmp=new Float32Array(n),smooth=new Float32Array(n),rough=new Float32Array(n);
 for(let y=0;y<h;y++){
  const sy=Math.min(image.height-1,Math.floor((y+.5)*image.height/h));
  for(let x=0;x<w;x++){
   const sx=Math.min(image.width-1,Math.floor((x+.5)*image.width/w)),p=(sy*image.width+sx)*4;
   gray[y*w+x]=.299*image.data[p]+.587*image.data[p+1]+.114*image.data[p+2];
  }
 }
 const kernel=[1,4,6,4,1];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let sum=0;for(let k=-2;k<=2;k++)sum+=gray[y*w+Math.min(w-1,Math.max(0,x+k))]*kernel[k+2];
  tmp[y*w+x]=sum/16;
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let sum=0;for(let k=-2;k<=2;k++)sum+=tmp[Math.min(h-1,Math.max(0,y+k))*w+x]*kernel[k+2];
  smooth[y*w+x]=Math.abs(gray[y*w+x]-sum/16);
 }
 // Five-pixel neighbourhood mean of high-frequency texture energy.
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let sum=0;for(let k=-2;k<=2;k++)sum+=smooth[y*w+Math.min(w-1,Math.max(0,x+k))];
  tmp[y*w+x]=sum/5;
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let sum=0;for(let k=-2;k<=2;k++)sum+=tmp[Math.min(h-1,Math.max(0,y+k))*w+x];
  rough[y*w+x]=sum/5;
 }
 // Verify that texture is a property of the photograph's background, not
 // merely a strong intensity edge or fine detail inside the coin. Smooth
 // paper, gentle grain, and genuinely clipped solid-background coins must
 // keep the original protected contour.
 const border:number[]=[];
 const inset=Math.min(8,Math.floor(Math.min(w,h)/12));
 for(let x=inset;x<w-inset;x+=4){border.push(rough[inset*w+x],rough[(h-1-inset)*w+x]);}
 for(let y=inset;y<h-inset;y+=4){border.push(rough[y*w+inset],rough[y*w+w-1-inset]);}
 border.sort((a,b)=>a-b);
 const backgroundTexture=border[Math.floor(border.length*.5)]??0;
 if(backgroundTexture<7||(border[Math.floor(border.length*.25)]??0)<4)return;
 const stride=Math.ceil(maxR)+12,band=Math.min(35,Math.max(8,Math.round(radius*.13))),sample=new Float32Array(count*stride),signal=new Float32Array(count*stride),scores=new Float32Array(count*stride).fill(-1e6);
 const sampleAt=(x:number,y:number)=>{
  x=Math.min(w-1,Math.max(0,x-.5));y=Math.min(h-1,Math.max(0,y-.5));
  const a=Math.floor(x),b=Math.floor(y),u=x-a,v=y-b,c=Math.min(w-1,a+1),d=Math.min(h-1,b+1);
  return (rough[b*w+a]*(1-u)+rough[b*w+c]*u)*(1-v)+(rough[d*w+a]*(1-u)+rough[d*w+c]*u)*v;
 };
 const lo=new Int32Array(count),hi=new Int32Array(count);
 for(let i=0;i<count;i++){
  lo[i]=Math.max(10,Math.floor(outer[i])-band);hi[i]=Math.floor(outer[i])+2;
  for(let r=0;r<stride;r++)sample[i*stride+r]=sampleAt(centre.x+cos[i]*r,centre.y+sin[i]*r);
 }
 let credible=0;
 for(let i=0;i<count;i++){
  const row=i*stride,prev=((i+count-1)%count)*stride,next=((i+1)%count)*stride;
  for(let r=Math.max(0,lo[i]-8);r<=Math.min(stride-1,hi[i]+8);r++)signal[row+r]=(sample[prev+r]+2*sample[row+r]+sample[next+r])/4;
  let best=0;
  for(let r=lo[i];r<=hi[i];r++){
   let inside=0,outside=0;
   for(let k=2;k<=8;k++){outside+=signal[row+r+k];inside+=signal[row+r-k];}
   outside/=7;inside/=7;
   const contrast=outside-inside,score=1.2*contrast+3*Math.log((outside+2)/(inside+2))-.035*(outer[i]-r);
   if(outside>=Math.max(4,backgroundTexture*.4)&&contrast>=1.5&&outside>=inside*1.25){
    scores[row+r]=score;best=Math.max(best,score);
   }else scores[row+r]=-1-.025*Math.abs(outer[i]-r);
  }
  const o=Math.floor(outer[i]);scores[row+o]=Math.max(0,scores[row+o]);
  if(best>=3)credible++;
 }
 const support=credible/count;
 if(support<.65)return;
 // Fit a closed path with only local continuity penalties; no global circular prior.
 // A bounded search and outward safety allowance protect the metal rim.
 const jump=Math.max(7,Math.ceil(radius*.026)),starts=Array.from({length:hi[0]-lo[0]+1},(_,k)=>k+lo[0]).sort((a,b)=>scores[b]-scores[a]).slice(0,8);
 let bestValue=-Infinity,bestPath:Int32Array|undefined;
 const cost=(d:number)=>.6*Math.abs(d)+.07*d*d;
 for(const first of starts){
  let dp=new Float32Array(stride).fill(-1e6);dp[first]=scores[first];
  const back=new Int16Array(count*stride).fill(-1);
  for(let i=1;i<count;i++){
   const next=new Float32Array(stride).fill(-1e6);
   for(let r=lo[i];r<=hi[i];r++){
    let best=-1e6,from=-1;
    for(let q=Math.max(lo[i-1],r-jump);q<=Math.min(hi[i-1],r+jump);q++){
     const value=dp[q]-cost(r-q);if(value>best){best=value;from=q;}
    }
    if(from>=0){next[r]=best+scores[i*stride+r];back[i*stride+r]=from;}
   }
   dp=next;
  }
  let last=-1,value=-1e6;
  for(let r=Math.max(lo[count-1],first-jump);r<=Math.min(hi[count-1],first+jump);r++){
   const v=dp[r]-cost(r-first);if(v>value){value=v;last=r;}
  }
  if(last<0||value<=bestValue)continue;
  const points=new Int32Array(count);points[count-1]=last;
  let valid=true;for(let i=count-1;i>0;i--){last=back[i*stride+last];if(last<0){valid=false;break;}points[i-1]=last;}
  if(valid){bestValue=value;bestPath=points;}
 }
 if(!bestPath)return;
 let selected=0;
 for(let i=0;i<count;i++)if(scores[i*stride+bestPath[i]]>=3)selected++;
 if(selected/count<.55)return;
 const supported=new Uint8Array(count);
 const radii=Float32Array.from(bestPath,(r,i)=>{
  const row=i*stride;
  let inside=0,outside=0;
  for(let k=4;k<=8;k++){inside+=signal[row+r-k];outside+=signal[row+r+k];}
  inside/=5;outside/=5;
  // Refine only when rough substrate persists outward and the adjacent
  // inner strip is substantially smoother. Keep a margin on uncertain
  // arcs, especially bright highlights and genuinely irregular chips.
  if(scores[row+r]<3||outside<Math.max(5,backgroundTexture*.45)||outside-inside<3||outside<inside*1.45)return Math.min(outer[i],r+2);
  supported[i]=1;
  const cut=inside+.55*(outside-inside);
  let edge=r+2;
  while(edge>r-3&&(signal[row+edge-1]+signal[row+edge]+signal[row+edge+1])/3>=cut)edge--;
  return Math.min(outer[i],Math.max(r-2,Math.min(r+2,edge+1)));
 });
 // Locally remove narrow outward spikes only where the texture transition
 // is credible. Broad changes in flan radius are not constrained to a circle.
 // Weak arcs get outward-only smoothing to avoid cutting uncertain metal.
 const result:HooverPoint[]=Array.from(radii,(r,i)=>{
  const at=(k:number)=>radii[(i+count+k)%count];
  const neighbourhood=[at(-3),at(-2),at(-1),r,at(1),at(2),at(3)].sort((a,b)=>a-b);
  const median=neighbourhood[3],mean=(at(-3)+2*at(-2)+3*at(-1)+4*r+3*at(1)+2*at(2)+at(3))/16;
  const nearbySupport=supported[(i+count-1)%count]+supported[i]+supported[(i+1)%count];
  const smoothed=nearbySupport===3?Math.max(r-2,Math.min(r+2,(median+mean)/2)):Math.max(r,Math.min(r+2,mean));
  const safe=Math.min(outer[i]+2,smoothed);
  return {x:Math.max(0,Math.min(w,centre.x+cos[i]*safe)),y:Math.max(0,Math.min(h,centre.y+sin[i]*safe))};
 });
 const removedArea=area-Math.abs(polygonArea(result));
 if(removedArea<area*.008||removedArea>area*.15)return;
 return {outline:result,support,removedArea:Math.round(removedArea)};
}
