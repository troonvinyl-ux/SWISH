import test from 'node:test';
import assert from 'node:assert/strict';
import {calibratedDiameter,renderOutline,validateOutline} from '../supabase/functions/_shared/swishPrecisionGeometry.ts';
const point=(x,y)=>({x,y});
const box=[point(.2,.2),point(.8,.2),point(.8,.8),point(.2,.8)];
function raster(w=100,h=80){const data=new Uint8ClampedArray(w*h*4);for(let i=0;i<w*h;i++){data[i*4]=i%256;data[i*4+1]=(i*3)%256;data[i*4+2]=(i*7)%256;data[i*4+3]=255;}return {width:w,height:h,data};}
test('physical 20 mm calibration ratio, invalid numeric inputs',()=>{assert.equal(calibratedDiameter(125,100),25);assert.equal(calibratedDiameter(73,80),18.3);for(const args of [[0,80],[80,0],[-1,50],[NaN,50]])assert.throws(()=>calibratedDiameter(...args));});
test('exact source RGB, transparency, untouched source, source-coordinate mask',()=>{const src=raster(),before=src.data.slice();const out=renderOutline(src,box);assert.deepEqual(src.data,before);assert.equal(out.foreground,60*48);assert.deepEqual(out.bounds,[20,16,79,63]);assert.equal(out.cutout.width,76);for(let y=16;y<64;y++)for(let x=20;x<80;x++){const i=(y*100+x)*4,j=((y-16+14)*76+x-20+8)*4;assert.deepEqual(out.cutout.data.slice(j,j+4),src.data.slice(i,i+4));}assert.equal(out.cutout.data[3],0);});
test('irregular flan retains non-round silhouette',()=>{const src=raster(),p=[point(.2,.2),point(.8,.2),point(.8,.5),point(.45,.5),point(.45,.8),point(.2,.8)],out=renderOutline(src,p);assert.equal(out.mask[60*100+70],0);assert.equal(out.mask[60*100+30],1);assert.ok(out.foreground<2880);});
test('crossing, out-of-bounds, excessive points and tiny polygons rejected',()=>{for(const x of [[point(.2,.2),point(.8,.8),point(.8,.2),point(.2,.8)],[point(0,.2),point(.8,.2),point(.8,.8)],Array(2001).fill(point(.5,.5)),[point(.5,.5),point(.501,.5),point(.501,.501)]])assert.throws(()=>validateOutline(x));});
test('existing transparency is never made opaque',()=>{const src=raster();src.data[(40*100+50)*4+3]=0;const out=renderOutline(src,box);assert.equal(out.mask[40*100+50],0);assert.equal(out.foreground,2879);});
test('malformed raster and unsafe output canvas rejected',()=>{assert.throws(()=>renderOutline({width:100,height:80,data:new Uint8ClampedArray(4)},box));assert.throws(()=>renderOutline(raster(4000,100),box),/safe canvas/);});
