// Adaptive dual-rim correction. Analysis only: never write to the source raster.
// Distances are in 380px analysis units, measured along local contour normals.
// The existing outline is the fallback: uncertain, unpaired or irregular rims
// must not be made round or trimmed merely to match an average.
type Point = {x:number;y:number};
type Raster = {width:number;height:number;data:Uint8ClampedArray};
type Sample = {l:number;a:number;b:number};
type Peak = {d:number;strength:number;dl:number};
const median = (xs:number[]) => {
 const sorted=xs.slice().sort((a,b)=>a-b),m=Math.floor(sorted.length/2);
 return sorted.length%2?sorted[m]:(sorted[m-1]+sorted[m])/2;
};
const area=(ps:Point[])=>ps.reduce((sum,p,i)=>{
 const q=ps[(i+1)%ps.length];return sum+p.x*q.y-q.x*p.y;
},0)/2;
const chromaDistance=(a:Sample,b:Sample)=>Math.hypot(a.a-b.a,a.b-b.b);

export function refineDualRim(original:Raster, polygon:Point[]):Point[] {
 const {width:w,height:h,data}=original,n=polygon.length;
 if(n<60||n>1440||w<64||h<64||data.length!==w*h*4)return polygon;
 const signedArea=area(polygon),unit=Math.max(1,Math.max(w,h)/380);
 if(!Number.isFinite(signedArea)||Math.abs(signedArea)<100*unit*unit)return polygon;
 const minX=Math.min(...polygon.map(p=>p.x)),maxX=Math.max(...polygon.map(p=>p.x));
 const minY=Math.min(...polygon.map(p=>p.y)),maxY=Math.max(...polygon.map(p=>p.y));
 if(minX<5*unit||minY<5*unit||maxX>w-1-5*unit||maxY>h-1-5*unit)return polygon;
 const search=Math.min(32,Math.floor(Math.min(maxX-minX,maxY-minY)/unit*.12));
 if(search<10)return polygon;
 const sample=(x:number,y:number):Sample=>{
  const ix=Math.min(w-2,Math.max(0,Math.floor(x))),iy=Math.min(h-2,Math.max(0,Math.floor(y)));
  const fx=Math.max(0,Math.min(1,x-ix)),fy=Math.max(0,Math.min(1,y-iy)),i=(iy*w+ix)*4;
  const rgb=[0,1,2].map(c=>(data[i+c]*(1-fx)+data[i+4+c]*fx)*(1-fy)+(data[i+w*4+c]*(1-fx)+data[i+w*4+4+c]*fx)*fy);
  const [r,g,b]=rgb,total=Math.max(48,r+g+b);
  return {l:.299*r+.587*g+.114*b,a:(r-g)/total,b:(b-g)/total};
 };
 type Profile={normal:Point;values:Sample[];peaks:Peak[];outer?:Peak};
 const profiles:(Profile|undefined)[]=Array(n);
 const refs:{i:number;width:number;inner:Peak}[]=[];
 for(let i=0;i<n;i++){
  const p=polygon[i];
  // Use a local tangent over about 3 analysis pixels, independent of radius.
  let left=1,right=1;
  while(left<8&&Math.hypot(p.x-polygon[(i-left+n)%n].x,p.y-polygon[(i-left+n)%n].y)<3*unit)left++;
  while(right<8&&Math.hypot(p.x-polygon[(i+right)%n].x,p.y-polygon[(i+right)%n].y)<3*unit)right++;
  const a=polygon[(i-left+n)%n],b=polygon[(i+right)%n],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
  if(len<unit||!Number.isFinite(len))continue;
  const sign=Math.sign(signedArea),normal={x:-dy/len*sign,y:dx/len*sign};
  // An abrupt corner is not a reliable normal/rim-width reference.
  const al=Math.hypot(p.x-a.x,p.y-a.y),bl=Math.hypot(b.x-p.x,b.y-p.y);
  if(al<.5*unit||bl<.5*unit||((p.x-a.x)*(b.x-p.x)+(p.y-a.y)*(b.y-p.y))/(al*bl)<.65)continue;
  const values:Sample[]=[];
  for(let d=-5;d<=search+12;d++){
   let l=0,aa=0,bb=0;
   for(const t of [-.65,0,.65]){
    const s=sample(p.x+unit*(normal.x*d-normal.y*t),p.y+unit*(normal.y*d+normal.x*t));
    l+=s.l;aa+=s.a;bb+=s.b;
   }
   values.push({l:l/3,a:aa/3,b:bb/3});
  }
  const g:Peak[]=[];
  for(let d=-3;d<=search+10;d++){
   const before=values[d+4],after=values[d+6],dl=after.l-before.l;
   g.push({d,dl,strength:Math.hypot(dl,150*chromaDistance(before,after))});
  }
  const peaks=g.filter((v,j)=>v.strength>=10&&v.strength>=(g[j-1]?.strength??0)&&v.strength>(g[j+1]?.strength??0));
  const outer=peaks.filter(v=>Math.abs(v.d)<=2).sort((a,b)=>b.strength-a.strength)[0];
  profiles[i]={normal,values,peaks,outer};
  if(!outer||outer.strength<14)continue;
  // Clean, edge-aligned paired peaks vote for the rim width. Avoid peaks
  // spread across a single broad gradient (minimum separation 2 analysis px).
  const inner=peaks.filter(v=>v.d-outer.d>=2&&v.d-outer.d<=10&&v.strength>=Math.max(12,outer.strength*.30))
   .sort((a,b)=>b.strength-a.strength)[0];
  if(inner)refs.push({i,width:inner.d-outer.d,inner});
 }
 // Learn a robust modal thickness rather than assume two pixels or a circle.
 if(refs.length<n*.35)return polygon;
 let mode=2,best=0;
 for(let d=2;d<=10;d++){
  const count=refs.filter(r=>Math.abs(r.width-d)<=1).length;
  if(count>best){best=count;mode=d;}
 }
 const clean=refs.filter(r=>Math.abs(r.width-mode)<=1);
 if(clean.length<n*.30||clean.length<refs.length*.55)return polygon;
 if(new Set(clean.map(r=>Math.floor(r.i*4/n))).size<3)return polygon;
 const thickness=median(clean.map(r=>r.width)),mad=median(clean.map(r=>Math.abs(r.width-thickness)));
 const tolerance=Math.max(1,1+2*mad);
 const positive=clean.filter(r=>r.inner.dl>3).length,negative=clean.filter(r=>r.inner.dl<-3).length;
 const innerPolarity=positive>=clean.length*.70?1:negative>=clean.length*.70?-1:0;
 const shifts=new Float32Array(n);
 for(let i=0;i<n;i++){
  const q=profiles[i];if(!q?.outer)continue;
  const {values,peaks,outer}=q;
  const outside=values[1]; // d=-4, clean exterior
  const candidates:{shift:number;score:number}[]=[];
  for(const edge of peaks){
   if(edge.d<Math.max(5,outer.d+5)||edge.d>search||edge.strength<15)continue;
   const paired=peaks.filter(v=>Math.abs(v.d-edge.d-thickness)<=tolerance&&v.d-edge.d>=2&&v.strength>=12&&(!innerPolarity||v.dl*innerPolarity>3));
   if(!paired.length)continue;
   // Require a darker, low-variation, background-coloured strip between
   // the old boundary and measured metallic edge. A wide rim alone is not
   // an error; genuine metal/patina and textured interiors get no override.
   const strip=values.slice(outer.d+7,edge.d+4); // d=outer+2 .. edge-2
   if(strip.length<3)continue;
   const l=median(strip.map(v=>v.l)),spread=median(strip.map(v=>Math.abs(v.l-l)));
   if(outside.l-l<12||spread>4||strip.filter(v=>chromaDistance(v,outside)<.075&&v.l<outside.l-8).length<strip.length*.8)continue;
   const inner=paired.sort((a,b)=>Math.abs(a.d-edge.d-thickness)-Math.abs(b.d-edge.d-thickness)||b.strength-a.strength)[0];
   const score=Math.min(edge.strength,35)+Math.min(inner.strength,30)-5*Math.abs(inner.d-edge.d-thickness);
   candidates.push({shift:edge.d,score});
  }
  candidates.sort((a,b)=>b.score-a.score);
  if(!candidates.length||candidates.some(c=>Math.abs(c.shift-candidates[0].shift)>2&&c.score>=candidates[0].score-5))continue;
  shifts[i]=candidates[0].shift;
 }
 // Only coherent, contiguous arcs qualify; do not connect isolated detections.
 const support=new Float32Array(n);
 for(let i=0;i<n;i++){
  if(!shifts[i])continue;
  let a=0,b=0;
  const limit=Math.max(3,Math.round(n/72));
  for(let j=1;j<=limit;j++){const k=(i-j+n)%n,prev=(k+1)%n;if(!shifts[k]||Math.abs(shifts[k]-shifts[prev])>2.5)break;a++;}
  for(let j=1;j<=limit;j++){const k=(i+j)%n,prev=(k-1+n)%n;if(!shifts[k]||Math.abs(shifts[k]-shifts[prev])>2.5)break;b++;}
  if(a+b+1>=limit+2) support[i]=shifts[i]*Math.min(1,(Math.min(a,b)+1)/3);
 }
 const count=support.reduce((sum,v)=>sum+(v>0?1:0),0);
 if(!count||count>n*.4)return polygon;
 const corrected=polygon.map((p,i)=>{
  const q=profiles[i];if(!q||!support[i])return p;
  return {x:p.x+q.normal.x*support[i]*unit,y:p.y+q.normal.y*support[i]*unit};
 });
 const newArea=area(corrected);
 if(!Number.isFinite(newArea)||Math.sign(newArea)!==Math.sign(signedArea)||Math.abs(newArea)>Math.abs(signedArea)||Math.abs(newArea)<Math.abs(signedArea)*.88)return polygon;
 return corrected;
}
