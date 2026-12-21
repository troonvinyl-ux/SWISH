import { polygonCentroid } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_polygon.ts';
import type { HooverPoint } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_types.ts';
export interface FittedRimEllipse { x:number; y:number; major:number; minor:number; angle:number }
/** Pivoted normal-equation solve. Degenerate contours fail, never become circles. */
function solve(matrix:number[][],rhs:number[]):number[]|undefined {
 const a=matrix.map((row,i)=>[...row,rhs[i]]),n=rhs.length;
 for(let i=0;i<n;i++){
  let pivot=i;for(let j=i+1;j<n;j++)if(Math.abs(a[j][i])>Math.abs(a[pivot][i]))pivot=j;
  if(Math.abs(a[pivot][i])<1e-10)return;[a[i],a[pivot]]=[a[pivot],a[i]];
  const d=a[i][i];for(let k=i;k<=n;k++)a[i][k]/=d;
  for(let j=0;j<n;j++)if(j!==i){const m=a[j][i];for(let k=i;k<=n;k++)a[j][k]-=m*a[i][k];}
 }
 return a.map(row=>row[n]);
}
function samples(points:HooverPoint[]):HooverPoint[] {
 const lengths=points.map((p,i)=>Math.hypot(p.x-points[(i+1)%points.length].x,p.y-points[(i+1)%points.length].y)),total=lengths.reduce((a,b)=>a+b,0);
 const out:HooverPoint[]=[];let edge=0,start=0;
 for(let i=0;i<360;i++){
  const distance=i*total/360;while(edge<points.length-1&&start+lengths[edge]<distance){start+=lengths[edge++];}
  const a=points[edge],b=points[(edge+1)%points.length],t=lengths[edge]?(distance-start)/lengths[edge]:0;
  out.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
 }
 return out;
}
/** Normalised least-squares conic fit, with bounded robust reweighting for residual rim teeth.
 * Equivalent purpose to fitEllipse, without an OpenCV/WASM download in the phone worker. */
export function fitRimEllipse(points:HooverPoint[]):FittedRimEllipse|undefined {
 if(points.length<5)return;
 const centre=polygonCentroid(points),uniform=samples(points),scale=Math.sqrt(uniform.reduce((s,p)=>s+(p.x-centre.x)**2+(p.y-centre.y)**2,0)/uniform.length);
 if(!Number.isFinite(scale)||scale<3)return;
 const rows=uniform.map(p=>{const x=(p.x-centre.x)/scale,y=(p.y-centre.y)/scale;return [x*x,x*y,y*y,x,y];});
 let weights=rows.map(()=>1),coeff:number[]|undefined;
 for(let pass=0;pass<4;pass++){
  const matrix=Array.from({length:5},()=>Array<number>(5).fill(0)),rhs=Array<number>(5).fill(0);
  rows.forEach((row,p)=>{for(let i=0;i<5;i++){rhs[i]+=weights[p]*row[i];for(let j=0;j<5;j++)matrix[i][j]+=weights[p]*row[i]*row[j];}});
  coeff=solve(matrix,rhs);if(!coeff)return;
  const c=coeff,residual=rows.map(row=>Math.abs(row.reduce((s,v,i)=>s+v*c[i],0)-1)),sorted=[...residual].sort((a,b)=>a-b),limit=Math.max(.006,sorted[Math.floor(sorted.length/2)]*2.5);
  weights=residual.map(r=>r<=limit?1:limit/r);
 }
 if(!coeff)return;
 const [a,b,c,d,e]=coeff,det=a*c-b*b/4;
 if(a<=0||c<=0||det<=1e-9)return;
 const x=(b*e/2-c*d)/(2*det),y=(b*d/2-a*e)/(2*det),level=1-(a*x*x+b*x*y+c*y*y+d*x+e*y);
 const delta=Math.hypot(a-c,b),low=(a+c-delta)/2,high=(a+c+delta)/2;
 if(level<=0||low<=0)return;
 const major=scale*Math.sqrt(level/low),minor=scale*Math.sqrt(level/high),angle=.5*Math.atan2(b,a-c)+Math.PI/2;
 if(![major,minor,x,y,angle].every(Number.isFinite)||minor<3||major/minor>2.5||Math.hypot(x,y)>.25)return;
 return {x:centre.x+x*scale,y:centre.y+y*scale,major,minor,angle};
}
export function ellipseOutline(ellipse:FittedRimEllipse):HooverPoint[] {
 const count=Math.max(360,Math.min(1440,Math.ceil(2*Math.PI*ellipse.major))),cos=Math.cos(ellipse.angle),sin=Math.sin(ellipse.angle);
 return Array.from({length:count},(_,i)=>{const t=i*2*Math.PI/count,x=ellipse.major*Math.cos(t),y=ellipse.minor*Math.sin(t);return {x:ellipse.x+x*cos-y*sin,y:ellipse.y+x*sin+y*cos};});
}

