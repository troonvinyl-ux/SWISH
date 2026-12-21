import type { HooverPoint } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_types.ts';
export function polygonArea(points:HooverPoint[]):number {let a=0;for(let i=0;i<points.length;i++){const p=points[i],q=points[(i+1)%points.length];a+=p.x*q.y-q.x*p.y;}return a/2;}
export function polygonCentroid(points:HooverPoint[]):HooverPoint {let x=0,y=0;const a=polygonArea(points);for(let i=0;i<points.length;i++){const p=points[i],q=points[(i+1)%points.length],cross=p.x*q.y-q.x*p.y;x+=(p.x+q.x)*cross;y+=(p.y+q.y)*cross;}if(Math.abs(a)<1)throw new Error('Detected contour has no valid area.');return {x:x/(6*a),y:y/(6*a)};}
export function insidePolygon(point:HooverPoint,points:HooverPoint[]):boolean {let inside=false;for(let i=0,j=points.length-1;i<points.length;j=i++){const a=points[i],b=points[j];if((a.y>point.y)!==(b.y>point.y)&&point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x)inside=!inside;}return inside;}
export function nearestNormal(point:HooverPoint,points:HooverPoint[]):HooverPoint {
 let best=Infinity,normal={x:1,y:0};for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length],dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy;if(!length)continue;const t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/length)),distance=(point.x-a.x-t*dx)**2+(point.y-a.y-t*dy)**2;if(distance<best){best=distance;const m=Math.sqrt(length);normal={x:-dy/m,y:dx/m};}}return normal;
}
/** Pixel-centre scanline polygon fill. Outside alpha is exactly zero, with no antialiased opaque slivers. */
export function polygonMask(points:HooverPoint[],w:number,h:number):Uint8Array {
 const mask=new Uint8Array(w*h),edges=points.map((p,i)=>({a:p,b:points[(i+1)%points.length]}));for(let y=0;y<h;y++){const scan=y+.5,xs:number[]=[];for(const {a,b} of edges)if((a.y>scan)!==(b.y>scan))xs.push(a.x+(scan-a.y)*(b.x-a.x)/(b.y-a.y));xs.sort((a,b)=>a-b);for(let i=0;i+1<xs.length;i+=2){const left=Math.max(0,Math.ceil(xs[i]-.5)),right=Math.min(w,Math.ceil(xs[i+1]-.5));if(right>left)mask.fill(1,y*w+left,y*w+right);}}return mask;
}
export function simplePolygon(points:HooverPoint[]):boolean {
 const cross=(a:HooverPoint,b:HooverPoint,c:HooverPoint)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x),between=(a:number,b:number,v:number)=>v>=Math.min(a,b)&&v<=Math.max(a,b);
 for(let i=0;i<points.length;i++)for(let j=i+2;j<points.length;j++){if(i===0&&j===points.length-1)continue;const a=points[i],b=points[(i+1)%points.length],c=points[j],d=points[(j+1)%points.length];if(Math.max(a.x,b.x)<Math.min(c.x,d.x)||Math.max(c.x,d.x)<Math.min(a.x,b.x)||Math.max(a.y,b.y)<Math.min(c.y,d.y)||Math.max(c.y,d.y)<Math.min(a.y,b.y))continue;const p=cross(a,b,c),q=cross(a,b,d),r=cross(c,d,a),s=cross(c,d,b);if(p*q<0&&r*s<0||p===0&&between(a.x,b.x,c.x)&&between(a.y,b.y,c.y)||q===0&&between(a.x,b.x,d.x)&&between(a.y,b.y,d.y)||r===0&&between(c.x,d.x,a.x)&&between(c.y,d.y,a.y)||s===0&&between(c.x,d.x,b.x)&&between(c.y,d.y,b.y))return false;}return points.length>=3&&Math.abs(polygonArea(points))>1;
}

/** Earliest intersection of a proposed motion with the closed polygon.
 * The normal is that of the struck segment, not a circular approximation. */
export function firstPerimeterHit(start:HooverPoint,end:HooverPoint,points:HooverPoint[]):{t:number;normal:HooverPoint}|undefined {
 const dx=end.x-start.x,dy=end.y-start.y;let hit:{t:number;normal:HooverPoint}|undefined;
 for(let i=0;i<points.length;i++){
  const a=points[i],b=points[(i+1)%points.length],ex=b.x-a.x,ey=b.y-a.y,den=dx*ey-dy*ex;
  if(Math.abs(den)<1e-9)continue;
  const ax=a.x-start.x,ay=a.y-start.y,t=(ax*ey-ay*ex)/den,u=(ax*dy-ay*dx)/den;
  if(t>1e-8&&t<=1&&u>=-1e-8&&u<=1+1e-8&&(!hit||t<hit.t)){const length=Math.hypot(ex,ey);hit={t,normal:{x:-ey/length,y:ex/length}};}
 }
 return hit;
}
