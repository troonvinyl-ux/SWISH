// Deterministic measurement and source-coordinate outline geometry. No external dependencies.
export type Point={x:number;y:number};
export type Raster={width:number;height:number;data:Uint8ClampedArray};
export const PRECISION_REVISION='precision-outline-v1';
export function calibratedDiameter(span:number,referenceSpan:number,referenceMm=20):number{
 if(![span,referenceSpan,referenceMm].every(v=>Number.isFinite(v)&&v>0))throw new Error('Calibrate against a physical ruler first');
 return Math.round(span/referenceSpan*referenceMm*10)/10;
}
const cross=(a:Point,b:Point,c:Point)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
function intersects(a:Point,b:Point,c:Point,d:Point){
 const ab1=cross(a,b,c),ab2=cross(a,b,d),cd1=cross(c,d,a),cd2=cross(c,d,b);
 const on=(p:Point,q:Point,r:Point)=>Math.abs(cross(p,q,r))<1e-10&&r.x>=Math.min(p.x,q.x)&&r.x<=Math.max(p.x,q.x)&&r.y>=Math.min(p.y,q.y)&&r.y<=Math.max(p.y,q.y);
 return (ab1*ab2<0&&cd1*cd2<0)||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);
}
export function validateOutline(value:unknown):Point[]{
 if(!Array.isArray(value)||value.length<3||value.length>2000)throw new Error('Trace a complete outline (3–2000 points)');
 const points:Point[]=[];
 for(const p of value){
  if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<=0||p.y<=0||p.x>=1||p.y>=1)throw new Error('Keep the outline inside the photograph');
  if(!points.length||Math.hypot(p.x-points[points.length-1]!.x,p.y-points[points.length-1]!.y)>0.0001)points.push({x:p.x,y:p.y});
 }
 if(points.length>3&&Math.hypot(points[0].x-points[points.length-1]!.x,points[0].y-points[points.length-1]!.y)<.001)points.pop();
 if(points.length<3)throw new Error('Trace at least three distinct points');
 let area=0;
 for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length];area+=a.x*b.y-b.x*a.y;
  for(let j=i+2;j<points.length;j++){if(i===0&&j===points.length-1)continue;if(intersects(a,b,points[j],points[(j+1)%points.length]))throw new Error('Outline crosses itself; undo or redraw');}}
 if(Math.abs(area)/2<.001||Math.abs(area)/2>.96)throw new Error('Outline must enclose a coin with background margin');
 return points;
}
// Binary outer silhouette only; existing alpha is preserved for transparent source pixels.
// Pixel-centre rasterisation, full-size original-coordinate RGB, padded square crop.
export function renderOutline(source:Raster,outline:unknown){
 const points=validateOutline(outline),{width:w,height:h,data}=source;
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<2||h<2||w*h>3_000_000||data.length!==w*h*4)throw new Error('Invalid source raster');
 const px=points.map(p=>({x:p.x*w,y:p.y*h})),mask=new Uint8Array(w*h);
 let l=w,t=h,r=-1,b=-1,foreground=0;
 for(let y=0;y<h;y++){const py=y+.5,nodes:number[]=[];
  for(let i=0,j=px.length-1;i<px.length;j=i++){const a=px[i],z=px[j];if((a.y<=py&&z.y>py)||(z.y<=py&&a.y>py))nodes.push(a.x+(py-a.y)/(z.y-a.y)*(z.x-a.x));}
  nodes.sort((a,b)=>a-b);
  for(let i=0;i+1<nodes.length;i+=2)for(let x=Math.max(0,Math.ceil(nodes[i]-.5));x<Math.min(w,Math.ceil(nodes[i+1]-.5));x++){
   if(!data[(y*w+x)*4+3])continue;mask[y*w+x]=1;foreground++;l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
  }
 }
 if(!foreground||l<=0||t<=0||r>=w-1||b>=h-1)throw new Error('Outline needs a full visible coin with background margin');
 const size=Math.max(r-l+1,b-t+1)+16;if(size>2048)throw new Error('Outline output exceeds the safe canvas limit; use a smaller original photograph');const dx=Math.floor((size-(r-l+1))/2),dy=Math.floor((size-(b-t+1))/2),out=new Uint8ClampedArray(size*size*4);
 for(let y=t;y<=b;y++)for(let x=l;x<=r;x++){let s=y*w+x;if(mask[s])out.set(data.subarray(s*4,s*4+4),((y-t+dy)*size+x-l+dx)*4);}
 return {points,mask,cutout:{width:size,height:size,data:out},bounds:[l,t,r,b],foreground};
}
