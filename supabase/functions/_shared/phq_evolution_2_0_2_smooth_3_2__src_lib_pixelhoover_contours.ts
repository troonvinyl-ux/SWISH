import type { HooverPoint } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_types.ts';
import { fillEnclosed } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_morphology.ts';
import { polygonArea, simplePolygon } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_polygon.ts';
export interface SelectedContour { mask:Uint8Array; candidates:number; area:number }
/** Largest connected foreground near the photo centre; excludes detached screenshot/background components. */
export function centralComponent(mask:Uint8Array,w:number,h:number):SelectedContour {
 const labels=new Int32Array(w*h),queue=new Int32Array(w*h);let id=0,bestId=0,bestArea=0,candidates=0;
 for(let p=0;p<mask.length;p++)if(mask[p]&&!labels[p]){id++;let head=0,tail=1,sx=0,sy=0;queue[0]=p;labels[p]=id;while(head<tail){const q=queue[head++],x=q%w,y=Math.floor(q/w);sx+=x+.5;sy+=y+.5;const add=(n:number)=>{if(mask[n]&&!labels[n]){labels[n]=id;queue[tail++]=n;}};if(x)add(q-1);if(x+1<w)add(q+1);if(y)add(q-w);if(y+1<h)add(q+w);}const near=Math.hypot(sx/tail-w/2,sy/tail-h/2)/Math.hypot(w,h)<.3;if(near&&tail>=w*h*.005&&tail<w*h*.92){candidates++;if(tail>bestArea){bestArea=tail;bestId=id;}}}
 if(!bestId)throw new Error('No distinct central coin contour found. Crop out screenshot controls or use a more contrasting background.');return {mask:fillEnclosed(Uint8Array.from(labels,v=>v===bestId?1:0),w,h),area:bestArea,candidates};
}
/** Ordered pixel-edge loops, rather than a circle/ellipse/convex hull. Closed interior holes were filled before this RETR_EXTERNAL step. */
export function externalContour(mask:Uint8Array,w:number,h:number):HooverPoint[] {
 const stride=w+1,edges=new Map<number,number[]>(),add=(a:number,b:number)=>{const list=edges.get(a)??[];list.push(b);edges.set(a,list);};
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x]){const a=y*stride+x;if(!y||!mask[(y-1)*w+x])add(a,a+1);if(x===w-1||!mask[y*w+x+1])add(a+1,a+1+stride);if(y===h-1||!mask[(y+1)*w+x])add(a+1+stride,a+stride);if(!x||!mask[y*w+x-1])add(a+stride,a);}
 let best:HooverPoint[]=[];while(edges.size){const start=edges.keys().next().value as number,points:HooverPoint[]=[];let current=start,previous=start-stride,closed=false;for(let step=0;step<mask.length*4;step++){points.push({x:current%stride,y:Math.floor(current/stride)});const list=edges.get(current);if(!list?.length)break;const direction=(v:number)=>v===1?0:v===stride?1:v===-1?2:3,dir=direction(current-previous);list.sort((a,b)=>{const priority=(v:number)=>{const turn=(direction(v-current)-dir+4)%4;return turn===1?0:turn===0?1:turn===3?2:3;};return priority(a)-priority(b);});const next=list.shift()!;if(!list.length)edges.delete(current);previous=current;current=next;if(current===start){closed=true;break;}}if(closed&&Math.abs(polygonArea(points))>Math.abs(polygonArea(best)))best=points;}
 if(best.length<3)throw new Error('The detected perimeter did not close.');return best;
}
/** Closed Douglas–Peucker approximation with a subpixel tolerance; falls back to the unsmoothed grid outline if a chip would cross itself. */
export function approximateContour(points:HooverPoint[],epsilon=.55):HooverPoint[] {
 const compact=points.filter((p,i)=>{const a=points[(i+points.length-1)%points.length],b=points[(i+1)%points.length];return (p.x-a.x)*(b.y-p.y)!==(p.y-a.y)*(b.x-p.x);});if(compact.length<3)return points;
 let split=1,distance=0;for(let i=1;i<compact.length;i++){const d=(compact[i].x-compact[0].x)**2+(compact[i].y-compact[0].y)**2;if(d>distance){distance=d;split=i;}}
 const reduce=(path:HooverPoint[])=>{const keep=new Uint8Array(path.length),stack=[[0,path.length-1]];keep[0]=keep[path.length-1]=1;while(stack.length){const [left,right]=stack.pop()!,a=path[left],b=path[right],dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy;let max=epsilon*epsilon,index=-1;for(let i=left+1;i<right;i++){const p=path[i],t=length?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/length)):0,d=(p.x-a.x-t*dx)**2+(p.y-a.y-t*dy)**2;if(d>max){max=d;index=i;}}if(index>=0){keep[index]=1;stack.push([left,index],[index,right]);}}return path.filter((_,i)=>keep[i]);};
 const a=reduce(compact.slice(0,split+1)),b=reduce([...compact.slice(split),compact[0]]),result=[...a.slice(0,-1),...b.slice(0,-1)];if(result.length>4000||!simplePolygon(result)){if(compact.length>4000||!simplePolygon(compact))throw new Error('Perimeter is too ambiguous or self-touching. Use a closer, clearer photograph.');return compact;}return result;
}
