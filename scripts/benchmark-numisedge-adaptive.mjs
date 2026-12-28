// Offline candidate benchmark with synthetic ground truth only. No network, credentials, or production changes.
// Node >=22.18: node scripts/benchmark-numisedge-adaptive.mjs
import assert from 'node:assert/strict';
import {proposeAdaptiveProfile} from './numisedge/adaptiveProfile.ts';
import {runAdaptiveTrial} from './numisedge/adaptiveTrial.ts';
import {compareAdaptivePhoto} from '../supabase/functions/_shared/swishEdgeAdaptiveComparison.ts';
import {createHash} from 'node:crypto';
import {prepareHooverRaster} from '../supabase/functions/_shared/phq_quad_2_0_2_production__src_lib_pixelhoover_studio.ts';

const hash=data=>createHash('sha256').update(data).digest('hex');
const configs=[
 {name:'irregular-grey',bg:[115,115,115],metal:[85,88,90],irregular:true},
 {name:'bronze-shadow',bg:[165,160,151],metal:[119,77,48],shadow:true},
 {name:'near-luminance-colour',bg:[124,132,153],metal:[161,115,86],irregular:true},
 {name:'calibrated-label',bg:[235,235,235],metal:[140,137,128],label:true,irregular:true},
 {name:'polygonal',bg:[185,185,185],metal:[96,98,101],polygon:true},
 {name:'copper-light',bg:[235,233,232],metal:[174,93,54]},
 {name:'silver-dark-texture',bg:[49,48,48],metal:[185,184,181],texture:true,irregular:true},
 {name:'bronze-green-patina',bg:[146,134,120],metal:[94,140,98],irregular:true},
 {name:'mixed-textured',bg:[135,133,131],metal:[90,111,119],texture:true,irregular:true},
 {name:'weak-dark-patina',bg:[48,45,42],metal:[51,47,40],irregular:true},
 {name:'copper-warm-background',bg:[147,114,93],metal:[161,102,62],irregular:true},
 {name:'silver-bright',bg:[225,224,222],metal:[164,164,166]}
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
  const noise=coin?Math.round(7*Math.sin(x*.61)*Math.cos(y*.39)):Math.round((cfg.texture?35:1.5)*Math.sin(x*.4+y*.2));
  const i=y*width+x;truth[i]=Number(coin);
  for(let c=0;c<3;c++)data[i*4+c]=rgb[c]+noise;
  data[i*4+3]=255;
 }
 return {width,height,data,truth};
}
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
function production(source){const out=prepareHooverRaster(source.data,source.width,source.height);if(!out.ok)throw Error(out.reason);return projected(source,out);}
const rows=[];
for(const cfg of configs){
 const source=fixture(cfg),before=hash(source.data),proposal=proposeAdaptiveProfile(source);
 let baseline,candidate;
 try{baseline=score(production(source),source.truth);}catch(e){if(e.code==='ERR_ASSERTION')throw e;baseline={error:e.message};}
 if(proposal.blockReason)candidate={review:proposal.blockReason};
 else try{const trial=runAdaptiveTrial(source);assert.equal(trial.proposal.profile,proposal.profile);assert.ok(trial.output);candidate=score(projected(source,trial.output),source.truth);}catch(e){if(e.code==='ERR_ASSERTION')throw e;candidate={error:e.message};}
 assert.equal(hash(source.data),before,'source raster mutated');
 rows.push({fixture:cfg.name,profile:proposal.profile,appearance:proposal.diagnostics.appearance,baseIoU:baseline.iou,trialIoU:candidate.iou,baseLoss:baseline.lost,trialLoss:candidate.lost,baseBg:baseline.retained,trialBg:candidate.retained,review:candidate.review??candidate.error??''});
}
console.table(rows);
assert.equal(rows.length,configs.length);
for(const name of ['calibrated-label','silver-dark-texture','mixed-textured','weak-dark-patina'])assert.equal(rows.find(r=>r.fixture===name).profile,'review');
assert.ok(runAdaptiveTrial(fixture(configs.find(c=>c.name==='calibrated-label'))).output,'Support suspicion must not silently suppress detection');
for(const name of ['silver-dark-texture','mixed-textured','weak-dark-patina'])assert.ok(runAdaptiveTrial(fixture(configs.find(c=>c.name===name))).output,'Review must attempt radial detection');
assert.equal(rows.find(r=>r.fixture==='irregular-grey').profile,'baseline');
assert.equal(rows.find(r=>r.fixture==='bronze-shadow').profile,'warm-metal-shadow');
assert.equal(rows.find(r=>r.fixture==='near-luminance-colour').profile,'chromatic-separation');
for(const r of rows.filter(r=>r.trialIoU!==undefined&&r.profile!=='baseline'&&r.profile!=='review')){
 assert.ok(r.trialIoU>=r.baseIoU,'Synthetic selected trial regressed IoU: '+r.fixture);
 assert.ok(r.trialLoss<=Math.max(.25,r.baseLoss),'Synthetic selected trial removed extra genuine pixels: '+r.fixture);
}
console.log('Synthetic candidate regression checks passed; real-photo acceptance and promotion remain separate.');

// The admin preview runs the same candidate, reuses the frozen cutout for baseline
// profiles, and performs additional original-coordinate RGB checks on radial outputs.
for(const cfg of configs){
 const source=fixture(cfg),before=hash(source.data),result=compareAdaptivePhoto(source);
 assert.equal(result.proposal.profile,proposeAdaptiveProfile(source).profile);
 assert.equal(hash(source.data),before);
 if(result.proposal.blockReason){assert.equal(result.adaptive.status,'review');assert.equal(result.adaptive.image,null);assert.equal(result.adaptive.method,'blocked');}
 else if(result.proposal.profile==='review'){
  assert.equal(result.adaptive.method,'radial');
  assert.notEqual(result.adaptive.status,'ready');
  if(['silver-dark-texture','mixed-textured'].includes(cfg.name)){assert.equal(result.adaptive.status,'review');assert.ok(result.adaptive.image,cfg.name+' must return a preview');}
  if(['weak-dark-patina','calibrated-label'].includes(cfg.name)){assert.equal(result.adaptive.status,'failed');assert.equal(result.adaptive.image,null);}
  if(result.adaptive.image)assert.equal(result.adaptive.rgbVerified,true);
  else assert.ok(result.adaptive.reason);
  console.log(cfg.name,result.adaptive.status,result.adaptive.reason,Boolean(result.adaptive.image));
 }
 if(result.proposal.profile==='baseline'){assert.equal(result.adaptive.status,result.baseline.status);assert.equal(result.adaptive.image,result.baseline.image);assert.equal(result.adaptive.method,'frozen-reference');}
 if(['bronze-shadow','near-luminance-colour','copper-warm-background'].includes(cfg.name)){
  assert.equal(result.baseline.status,'ready',cfg.name);
  assert.equal(result.adaptive.status,'ready',cfg.name+': '+result.adaptive.reason);
  assert.equal(result.adaptive.rgbVerified,true,cfg.name);
 }
}
const insufficient=fixture(configs[0]);insufficient.data.fill(0);
const blocked=compareAdaptivePhoto(insufficient);
assert.equal(blocked.adaptive.method,'blocked');assert.equal(blocked.adaptive.image,null);
assert.equal(blocked.adaptive.status,'review');assert.ok(blocked.adaptive.reason);
console.log('Admin adaptive comparison checks passed (synthetic only).');
