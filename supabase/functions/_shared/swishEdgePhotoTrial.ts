// Photo-specific experiment planning. No training label, accuracy or production claim.
import {EDGE_PARAMETER_BASELINE,validateEdgeParameters} from './swishEdgeParameters.ts';
type Raster={width:number;height:number;data:Uint8ClampedArray};
type Bounds={left:number;top:number;right:number;bottom:number};
type Sample={l:number;r:number;b:number};
const median=(v:number[])=>{const a=v.slice().sort((x,y)=>x-y);return a[Math.floor(a.length/2)]??0;};
function pixel(r:Raster,x:number,y:number):Sample|null{
 if(x<0||y<0||x>=r.width||y>=r.height)return null;
 const i=(y*r.width+x)*4;if(r.data[i+3]<250)return null;
 const [red,g,b]=r.data.subarray(i,i+3),sum=Math.max(1,red+g+b);
 return {l:.299*red+.587*g+.114*b,r:(red-g)/sum,b:(b-g)/sum};
}
const chroma=(a:Sample,b:Sample)=>Math.hypot(a.r-b.r,a.b-b.b);
function centre(s:Sample[]):Sample{return {l:median(s.map(x=>x.l)),r:median(s.map(x=>x.r)),b:median(s.map(x=>x.b))};}
export function planEdgePhotoTrial(source:Raster,cut:Raster,bounds:Bounds) {
 const abstain=(reason:string)=>({parameters:null,reason,observations:null});
 if(!bounds||![bounds.left,bounds.top,bounds.right,bounds.bottom].every(Number.isFinite)||bounds.left<2||bounds.top<2||bounds.right>source.width-2||bounds.bottom>source.height-2||bounds.right<=bounds.left||bounds.bottom<=bounds.top)return abstain('The current outline lacks a reliable surrounding margin. Retake the photograph.');
 if(cut.width<32||cut.height<32)return abstain('The baseline image is too small for a reliable trial.');
 const bg:Sample[]=[];
 // Sample actual paper outside the baseline bounds. Do not assume a circular coin.
 const pad=Math.max(4,Math.round(Math.min(bounds.right-bounds.left,bounds.bottom-bounds.top)*.06));
 const xs=[Math.max(0,Math.floor(bounds.left-pad)),Math.min(source.width-1,Math.ceil(bounds.right+pad))],ys=[Math.max(0,Math.floor(bounds.top-pad)),Math.min(source.height-1,Math.ceil(bounds.bottom+pad))];
 for(let k=0;k<=40;k++){
  const x=Math.round(xs[0]+(xs[1]-xs[0])*k/40),y=Math.round(ys[0]+(ys[1]-ys[0])*k/40);
  for(const [xx,yy] of [[x,ys[0]],[x,ys[1]],[xs[0],y],[xs[1],y]]){const p=pixel(source,xx,yy);if(p)bg.push(p);}
 }
 if(bg.length<48)return abstain('Not enough opaque background to compare with the rim.');
 const exterior=centre(bg);
 if(bg.filter(p=>Math.abs(p.l-exterior.l)<=30&&chroma(p,exterior)<=.06).length<bg.length*.7)return abstain('The surrounding background is too varied to identify a shadow reliably.');
 const core:Sample[]=[],edge:Sample[]=[];
 const step=Math.max(1,Math.floor(Math.min(cut.width,cut.height)/180)),deep=Math.max(4,Math.round(Math.min(cut.width,cut.height)*.045)),near=Math.max(1,Math.round(deep/3));
 const opaque=(x:number,y:number)=>x>=0&&y>=0&&x<cut.width&&y<cut.height&&cut.data[(y*cut.width+x)*4+3]>=250;
 for(let y=0;y<cut.height;y+=step)for(let x=0;x<cut.width;x+=step){
  const p=pixel(cut,x,y);if(!p)continue;
  if(!opaque(x-near,y)||!opaque(x+near,y)||!opaque(x,y-near)||!opaque(x,y+near))edge.push(p);
  else if(opaque(x-deep,y)&&opaque(x+deep,y)&&opaque(x,y-deep)&&opaque(x,y+deep))core.push(p);
 }
 if(core.length<100||edge.length<50)return abstain('Not enough visible coin interior and edge samples.');
 const interior=centre(core),separation=chroma(interior,exterior);
 const similar=edge.filter(p=>p.l<exterior.l-10&&chroma(p,exterior)<=.06);
 const shadowShare=similar.length/edge.length;
 const observations={edgeSamples:edge.length,shadowLikeRimShare:shadowShare,interiorBackgroundChromaDistance:separation};
 // Strong chromatic separation enables the tested warmer-metal profile.
 // Neutral coins use a shallower trial; never classify silver as background by saturation alone.
 if(separation>=.055&&shadowShare>=.10)return {
  parameters:validateEdgeParameters({...EDGE_PARAMETER_BASELINE,luminanceWeight:.65,chromaWeight:2.3,thresholdScale:1.05,searchIn:18,searchOut:2}),
  reason:'Some retained rim pixels are darker but similar in colour to the surrounding paper. The coin interior has a different colour signature. Trial a stronger chroma-weighted inward rim search.',
  observations
 };
 if(shadowShare>=.18)return {
  parameters:validateEdgeParameters({...EDGE_PARAMETER_BASELINE,searchIn:15,searchOut:3}),
  reason:'A dark band resembles the surrounding background. Colour separation is uncertain, so trial only a more conservative inward rim search.',
  observations
 };
 return {parameters:null,reason:'No sufficiently supported shadow band was found in the actual baseline cutout. Keep the baseline rather than guess.',observations};
}
