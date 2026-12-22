import test from 'node:test';
import assert from 'node:assert/strict';
import {measureMask,unwrapRim,rankVisualFeatures,compareFaceLegends,parseFaceEvidence} from '../supabase/functions/_shared/numisEdgeIntelligence.ts';
function disk(hole='none',rx=40,ry=40){
 const width=100,height=100,data=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const dx=x-50,dy=y-50,p=(y*width+x)*4;
  data[p]=x;data[p+1]=y;data[p+2]=140;
  const cut=hole==='round'?dx*dx+dy*dy<100:hole==='square'?Math.abs(dx)<10&&Math.abs(dy)<10:false;
  data[p+3]=((dx/rx)**2+(dy/ry)**2<=1&&!cut)?255:0;
 }
 return {width,height,data};
}
test('geometry preserves original and distinguishes a circular and tilted flan',()=>{
 const r=disk(),before=r.data.slice(),g=measureMask(r);
 assert.ok(g);assert.ok(g.circularity>.85);assert.equal(g.hole,'none');assert.equal(g.aspectRatio,1);
 assert.ok(measureMask(disk('none',40,24)).aspectRatio<.65);
 const strip=unwrapRim(r,g);assert.equal(strip.data.length,720*64*4);
 assert.deepEqual(r.data,before);assert.notDeepEqual(strip.data,unwrapRim(r,g,.62,.96,true).data);
});
test('a true central cutout is distinguished without filling it',()=>{
 assert.equal(measureMask(disk('round')).hole,'round');
 assert.equal(measureMask(disk('square')).hole,'square');
});
test('opaque image and cropped mask have no geometry claim',()=>{
 const r=disk();for(let i=3;i<r.data.length;i+=4)r.data[i]=255;
 assert.equal(measureMask(r),null);
 assert.equal(measureMask(disk('none',50,40)),null);
});
test('weights rank clues not identities; duplicates and invalid keys are ignored',()=>{
 assert.deepEqual(rankVisualFeatures(['radiate','radiate','laurel','constructor'])[0],{family:'roman',weight:5});
 assert.deepEqual(rankVisualFeatures(['unknown']),[]);
 assert.equal(rankVisualFeatures(['round_flan'])[0].weight,1);
});
test('two actual side legends support catalogue independently even if swapped',()=>{
 const c={obverse:{lettering:'EDWARD REX ANGL'},reverse:{lettering:'CIVITAS LONDON'}};
 assert.ok(compareFaceLegends(['EDWARD REX','CIVITAS LONDON'],c).bothSupported);
 assert.ok(compareFaceLegends(['CIVITAS LONDON','EDWARD REX'],c).swapped);
 assert.equal(compareFaceLegends(['EDWARD REX','EDWARD REX'],c).bonus,0);
 assert.equal(compareFaceLegends(['EDWARD REX','CIVITAS LONDON'],{}).bonus,0);
});
test('only distinct actual photo slots can contribute evidence',()=>{
 assert.deepEqual(parseFaceEvidence([{photoIndex:1,legend:'EDWARD',features:['radiate','unknown']},{photoIndex:1,legend:'duplicate'},{photoIndex:3}],2),[{photoIndex:1,legend:'EDWARD',features:['radiate']}]);
 assert.equal(parseFaceEvidence([{photoIndex:2,legend:'test'}],1).length,0);
});
