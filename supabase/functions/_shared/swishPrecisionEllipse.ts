// Optional deterministic oval fit for an explicitly confirmed manual coin trace.
// Coordinates are normalized to the source photo; fitting takes place in source pixels.
import {validateOutline,type Point} from './swishPrecisionGeometry.ts';

export const ELLIPSE_REVISION='source-conic-ellipse-v1';
export type EllipseFit={points:Point[];drawnPoints:Point[];rmsDeviation:number;maxDeviation:number;warning:boolean};
const count=360;
const quantize=(p:Point):Point=>({x:Math.round(p.x*1_000_000)/1_000_000,y:Math.round(p.y*1_000_000)/1_000_000});
function solve(matrix:number[][],rhs:number[]){
 const n=rhs.length,a=matrix.map((r,i)=>[...r,rhs[i]]);
 for(let i=0;i<n;i++){
  let pivot=i;for(let j=i+1;j<n;j++)if(Math.abs(a[j][i])>Math.abs(a[pivot][i]))pivot=j;
  if(Math.abs(a[pivot][i])<1e-10)throw new Error('Not enough elliptical rim detail. Keep the original trace.');
  [a[i],a[pivot]]=[a[pivot],a[i]];
  const d=a[i][i];for(let k=i;k<=n;k++)a[i][k]/=d;
  for(let j=0;j<n;j++)if(j!==i){const f=a[j][i];for(let k=i;k<=n;k++)a[j][k]-=f*a[i][k];}
 }
 return a.map(r=>r[n]);
}
// Equal arc-length sampling ensures the fit does not favour locations where the
// stylus moved more slowly or Android emitted a denser stream of touch events.
function resample(points:Point[],n:number){
 const lengths=[0];for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length];lengths.push(lengths[i]+Math.hypot(a.x-b.x,a.y-b.y));}
 const total=lengths[lengths.length-1];if(total<=0)throw new Error('Trace the full rim first.');
 const out:Point[]=[];let j=0;
 for(let i=0;i<n;i++){
  const s=i*total/n;while(j<points.length-1&&lengths[j+1]<s)j++;
  const a=points[j],b=points[(j+1)%points.length],t=(s-lengths[j])/Math.max(1e-12,lengths[j+1]-lengths[j]);
  out.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
 }
 return out;
}
export function fitPrecisionEllipse(input:unknown,width:number,height:number):EllipseFit{
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<2||height<2)throw new Error('Photograph geometry unavailable.');
 const saved=validateOutline(input);
 // Fixed six-decimal normalized coordinate precision (<0.01 source pixel at supported sizes)
 // keeps the original drawing evidence and fit request within the existing request budget.
 const drawnPoints=validateOutline(saved.map(quantize));
 if(drawnPoints.length<8)throw new Error('Trace at least eight distinct rim points before fitting an ellipse.');
 const samples=resample(drawnPoints.map(p=>({x:p.x*width,y:p.y*height})),256),mean={x:0,y:0};
 for(const p of samples){mean.x+=p.x/samples.length;mean.y+=p.y/samples.length;}
 const scale=Math.max(...samples.map(p=>Math.hypot(p.x-mean.x,p.y-mean.y)));
 if(!Number.isFinite(scale)||scale<2)throw new Error('Trace is too small for a reliable elliptical fit.');
 const normalized=samples.map(p=>({x:(p.x-mean.x)/scale,y:(p.y-mean.y)/scale}));
 // Least-squares conic u²A+uvB+v²C+uD+vE=1.
 const matrix=Array.from({length:5},()=>Array(5).fill(0) as number[]),rhs=Array(5).fill(0) as number[];
 for(const {x,y} of normalized){const v=[x*x,x*y,y*y,x,y];for(let i=0;i<5;i++){rhs[i]+=v[i];for(let j=0;j<5;j++)matrix[i][j]+=v[i]*v[j];}}
 const [A,B,C,D,E]=solve(matrix,rhs),half=B/2,det=A*C-half*half;
 if(A<=0||C<=0||det<=1e-10)throw new Error('The drawn boundary does not form a reliable ellipse. Keep the original trace.');
 const cx=-(C*D-half*E)/(2*det),cy=-(-half*D+A*E)/(2*det),k=1+A*cx*cx+2*half*cx*cy+C*cy*cy;
 const disc=Math.hypot(A-C,B),large=(A+C+disc)/2,small=(A+C-disc)/2;
 if(k<=0||small<=0||!Number.isFinite(k))throw new Error('Unable to fit one closed ellipse. Keep the original trace.');
 const angle=Math.atan2(B,A-C)/2,cos=Math.cos(angle),sin=Math.sin(angle),rx=Math.sqrt(k/large),ry=Math.sqrt(k/small);
 if(![cx,cy,rx,ry].every(Number.isFinite)||rx/ry<.15||rx<=0)throw new Error('The fitted oval is too narrow or uncertain. Keep the original trace.');
 let square=0,max=0;
 for(const {x,y} of normalized){const u=x-cx,v=y-cy,radial=Math.abs(Math.hypot((cos*u+sin*v)/rx,(-sin*u+cos*v)/ry)-1);square+=radial*radial;max=Math.max(max,radial);}
 const rms=Math.sqrt(square/normalized.length);
 if(max>.35||rms>.15)throw new Error('The drawn rim differs too much from an ellipse. Keep the actual outline instead.');
 const points=Array.from({length:count},(_,i)=>{const t=i*2*Math.PI/count,u=rx*Math.cos(t),v=ry*Math.sin(t);return {x:(mean.x+scale*(cx+cos*u-sin*v))/width,y:(mean.y+scale*(cy+sin*u+cos*v))/height};});
 // Never clamp or distort an out-of-frame ellipse or silently fix an invalid trace.
 validateOutline(points);
 return {points,drawnPoints,rmsDeviation:rms,maxDeviation:max,warning:max>.12||rms>.045};
}
export function resolvePrecisionOutline(body:{points?:unknown;traceMode?:unknown;drawnPoints?:unknown},width:number,height:number){
 if(body.traceMode===undefined||body.traceMode==='freehand')return {points:validateOutline(body.points),evidence:{traceMode:'freehand' as const}};
 if(body.traceMode!=='ellipse')throw new Error('Unknown outline refinement mode');
 const fit=fitPrecisionEllipse(body.drawnPoints,width,height),submitted=validateOutline(body.points);
 if(submitted.length!==fit.points.length||submitted.some((p,i)=>Math.hypot(p.x-fit.points[i].x,p.y-fit.points[i].y)>1e-7))throw new Error('Elliptical preview differs from the confirmed fit. Refit and confirm.');
 return {points:fit.points,evidence:{traceMode:'ellipse' as const,ellipseRevision:ELLIPSE_REVISION,drawnPoints:fit.drawnPoints,ellipseRmsDeviation:fit.rmsDeviation,ellipseMaxDeviation:fit.maxDeviation}};
}
