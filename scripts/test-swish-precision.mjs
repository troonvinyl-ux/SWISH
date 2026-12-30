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

import {emptyTrace,beginTrace,advanceTrace,finishTrace,traceOrigin,traceCoordinate,undoTrace} from '../shared/coinPrecisionTrace.ts';
const screen={width:700,height:500};
function record(path){
 let {state}=beginTrace(emptyTrace(),path[0],screen);
 for(const p of path.slice(1))state=advanceTrace(state,p,screen);
 return state;
}
test('a full real pen loop auto-closes and ignores overshoot around the start',()=>{
 const loop=Array.from({length:143},(_,i)=>{const a=i*2*Math.PI/130;return point(.5+.3*Math.cos(a),.5+.31*Math.sin(a));});
 const trace=record(loop);assert.equal(trace.closed,true);assert.ok(trace.points.length>90);assert.doesNotThrow(()=>validateOutline(trace.points));
 assert.deepEqual(advanceTrace(trace,point(.5,.5),screen),trace); // no accidental extra line
});
test('fast pen return through start neighbourhood closes without a crossing',()=>{
 const trace=record([point(.22,.22),point(.78,.22),point(.78,.78),point(.22,.78),point(.22,.4),point(.22,.20)]);
 assert.equal(trace.closed,true);assert.doesNotThrow(()=>validateOutline(trace.points));
});
test('separate touch cannot bridge a discarded outline; resume at endpoint only',()=>{
 const trace=finishTrace(record([point(.2,.2),point(.8,.2),point(.8,.6)]));
 const stray=beginTrace(trace,point(.2,.8),screen);assert.equal(stray.accepted,false);assert.deepEqual(stray.state.points,trace.points);
 const resume=beginTrace(trace,point(.8005,.6005),screen);assert.equal(resume.accepted,true);assert.deepEqual(resume.state.points,trace.points);
});
test('pen-up does not alter geometry and undo clears closure for further tracing',()=>{
 const trace=record([point(.2,.2),point(.8,.2),point(.8,.8),point(.2,.8),point(.2,.2)]);
 assert.equal(trace.closed,true);assert.deepEqual(finishTrace(trace).points,trace.points);assert.equal(undoTrace(trace,screen).closed,false);
});
test('stable page origin ignores changed move location and non-square viewport scales independently',()=>{
 const origin=traceOrigin(150,200,50,80);
 assert.deepEqual(traceCoordinate(450,320,0,0,origin,{width:700,height:500}),point(.5,.4));
 assert.deepEqual(traceCoordinate(NaN,NaN,350,200,null,{width:700,height:500}),point(.5,.4));
});
test('genuine self-intersection still fails without rounding or changing the boundary',()=>{
 const trace=record([point(.2,.2),point(.8,.8),point(.8,.2),point(.2,.8),point(.2,.2)]);
 assert.equal(trace.closed,true);assert.throws(()=>validateOutline(trace.points),/crosses itself/);
});
