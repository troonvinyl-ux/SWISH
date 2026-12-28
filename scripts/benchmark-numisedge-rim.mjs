// Offline, synthetic ground truth only. No network, credentials, or production changes.
// Node >=22.18: node scripts/benchmark-numisedge-rim.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {prepareHooverRaster} from '../supabase/functions/_shared/phq_quad_2_0_2_production__src_lib_pixelhoover_studio.ts';
import {detectCoinFence,cutoutFromFence} from '../supabase/functions/_shared/phq_evolution_2_0_2_baseline__src_lib_pixelhoover_removeCoinBackground.ts';
import {chromaticPaperFence} from '../supabase/functions/_shared/phq_evolution_2_0_2_baseline__src_lib_pixelhoover_chromaticPaperFence.ts';
import {brightMetalFence} from '../supabase/functions/_shared/phq_evolution_2_0_2_baseline__src_lib_pixelhoover_brightMetalFence.ts';
import {withEdgeParameters} from '../supabase/functions/_shared/swishEdgeParameterScope.ts';
import {EDGE_PARAMETER_BASELINE,validateEdgeParameters} from '../supabase/functions/_shared/swishEdgeParameters.ts';

const hash=data=>createHash('sha256').update(data).digest('hex');
const configs=[
 {name:'irregular-grey',bg:[115,115,115],metal:[85,88,90],irregular:true},
 {name:'bronze-shadow',bg:[165,160,151],metal:[119,77,48],shadow:true},
 {name:'near-luminance-colour',bg:[124,132,153],metal:[161,115,86],irregular:true},
 {name:'calibrated-label',bg:[235,235,235],metal:[140,137,128],label:true,irregular:true},
 {name:'polygonal',bg:[185,185,185],metal:[96,98,101],polygon:true}
];
function fixture(cfg){
 const width=240,height=240,data=new Uint8ClampedArray(width*height*4),truth=new Uint8Array(width*height);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const dx=x-120,dy=y-120,angle=Math.atan2(dy,dx);
  const radius=65*(cfg.irregular?1+.09*Math.sin(5*angle)+.055*Math.cos(9*angle):cfg.polygon?Math.cos(Math.PI/6)/Math.cos(((angle+Math.PI*2+Math.PI/6)%(Math.PI/3))-Math.PI/6):1);
  const coin=Math.hypot(dx,dy)<=radius,shadow=cfg.shadow&&Math.hypot(dx-7,dy-12)<68;
  const square=cfg.label&&Math.abs(dx)<89&&Math.abs(dy)<89;
  const ruler=cfg.label&&((x>10&&x<22&&y%8<2)||(y>215&&y<225&&x%8<2));
  const rgb=coin?cfg.metal:shadow?cfg.bg.map(v=>v-39):square?[38,38,38]:ruler?[25,25,25]:cfg.bg;
  const noise=coin?Math.round(7*Math.sin(x*.61)*Math.cos(y*.39)):Math.round(1.5*Math.sin(x*.4+y*.2));
  const i=y*width+x;truth[i]=Number(coin);
  for(let c=0;c<3;c++)data[i*4+c]=rgb[c]+noise;
  data[i*4+3]=255;
 }
 return {width,height,data,truth};
}
function crop(source,left,top,size){
 const data=new Uint8ClampedArray(size*size*4);
 for(let y=0;y<size;y++)data.set(source.data.subarray(((top+y)*source.width+left)*4,((top+y)*source.width+left+size)*4),y*size*4);
 return {width:size,height:size,data};
}
function grey(source){const data=source.data.slice();for(let i=0;i<data.length;i+=4){const l=.299*data[i]+.587*data[i+1]+.114*data[i+2];data[i]=data[i+1]=data[i+2]=l;}return {...source,data};}
// Source coordinates of the actual rendered alpha; all fixtures are small
// enough that nearest-neighbour rendering has scale 1. No guessed ground truth.
function projected(source,out,offset=0){
 const bounds=out.originalBounds??out.bounds,im=out.image??{width:out.width,height:out.height,data:out.pixels};
 const dx=im.width/2-(bounds.left+bounds.right)/2,dy=im.height/2-(bounds.top+bounds.bottom)/2;
 const mask=new Uint8Array(source.width*source.height);
 for(let y=0;y<im.height;y++)for(let x=0;x<im.width;x++){
  if(im.data[(y*im.width+x)*4+3]!==255)continue;
  const sx=Math.round(x-dx)+offset,sy=Math.round(y-dy)+offset;
  if(sx<0||sx>=source.width||sy<0||sy>=source.height)continue;
  const i=sy*source.width+sx;
  assert.deepEqual(Array.from(im.data.subarray((y*im.width+x)*4,(y*im.width+x)*4+3)),Array.from(source.data.subarray(i*4,i*4+3)),'opaque RGB must come from original');
  mask[i]=1;
 }
 return mask;
}
function score(mask,truth){let lost=0,retained=0,intersection=0,union=0,coin=0,bg=0;for(let i=0;i<truth.length;i++){const a=mask[i],b=truth[i];lost+=Number(b&&!a);retained+=Number(a&&!b);intersection+=Number(a&&b);union+=Number(a||b);coin+=b;bg+=1-b;}return {iou:+(intersection/union).toFixed(4),lost:+(100*lost/coin).toFixed(2),retained:+(100*retained/bg).toFixed(2)};}
function detect(source,params,grayscale=false,forceRadial=false){
 const analysis=grayscale?grey(source):source;
 return withEdgeParameters(validateEdgeParameters({...EDGE_PARAMETER_BASELINE,...params}),()=>{
  const fence=(!forceRadial&&(chromaticPaperFence(analysis)??brightMetalFence(analysis)))||detectCoinFence(analysis);
  return cutoutFromFence(source,fence);
 });
}
const variants=[
 ['production',s=>{const out=prepareHooverRaster(s.data,s.width,s.height);if(!out.ok)throw Error(out.reason);return projected(s,out);}],
 ['blurred LAB radial',s=>projected(s,detect(s,{},false,true))],
 ['unblurred LAB radial',s=>projected(s,detect(s,{blurRadius:0},false,true))],
 ['luminance radial',s=>projected(s,detect(s,{blurRadius:0},true,true))],
 ['gradient-weighted radial',s=>projected(s,detect(s,{blurRadius:0,gradientWeight:.8},false,true))],
 ['unblurred combined conditional',s=>projected(s,detect(s,{blurRadius:0,gradientWeight:.5}))]
];
const rows=[];
for(const cfg of configs){
 const source=fixture(cfg),before=hash(source.data);
 const methods=[...variants];
 // Only a simulated, already-known label ROI. This is NOT a label detector;
 // no crop should be used on real inputs until the four corners are validated.
 if(cfg.label)methods.push(['known square ROI + blurred baseline',s=>projected(s,detect(crop(s,36,36,168),{}),36)],['known square ROI + unblurred combined',s=>projected(s,detect(crop(s,36,36,168),{blurRadius:0,gradientWeight:.5}),36)]);
 for(const [name,run] of methods){let result;try{result=score(run(source),source.truth);}catch(e){if(e.code==='ERR_ASSERTION')throw e;result={error:e.message};}assert.equal(hash(source.data),before,'source raster mutated');rows.push({fixture:cfg.name,method:name,...result});}
}
console.table(rows);
assert.equal(rows.length,32);
assert(rows.some(r=>r.method==='production'&&r.iou>.8),'benchmark sanity: production must detect at least one fixture');
