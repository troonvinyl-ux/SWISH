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

import {fitPrecisionEllipse,resolvePrecisionOutline} from '../supabase/functions/_shared/swishPrecisionEllipse.ts';
const ellipse=(w,h,cx,cy,a,b,rotation,n=180,noise=0)=>Array.from({length:n},(_,i)=>{const t=i*2*Math.PI/n,j=1+noise*Math.sin(t*13),u=a*j*Math.cos(t),v=b*j*Math.sin(t);return point((cx+Math.cos(rotation)*u-Math.sin(rotation)*v)/w,(cy+Math.sin(rotation)*u+Math.cos(rotation)*v)/h);});
test('noisy rotated oval becomes one smooth 360-point ellipse without moving the true centre',()=>{
 const w=1200,h=800,raw=ellipse(w,h,590,410,280,175,.38,179,.022),before=JSON.stringify(raw),fit=fitPrecisionEllipse(raw,w,h);assert.equal(fit.points.length,360);assert.equal(JSON.stringify(raw),before);assert.doesNotThrow(()=>validateOutline(fit.points));assert.ok(fit.rmsDeviation<.025);
 const center=fit.points.reduce((s,p)=>({x:s.x+p.x*w/360,y:s.y+p.y*h/360}),{x:0,y:0});assert.ok(Math.hypot(center.x-590,center.y-410)<1.5);
 const angle=.38;for(const p of fit.points){const x=p.x*w-590,y=p.y*h-410,u=Math.cos(angle)*x+Math.sin(angle)*y,v=-Math.sin(angle)*x+Math.cos(angle)*y;assert.ok(Math.abs(Math.hypot(u/280,v/175)-1)<.025);}
});
test('ellipse uses real photo aspect ratio; a circle stays circular in a non-square source',()=>{
 const w=1000,h=600,raw=ellipse(w,h,480,300,190,190,0),fit=fitPrecisionEllipse(raw,w,h);
 const xs=fit.points.map(p=>p.x*w),ys=fit.points.map(p=>p.y*h),dw=Math.max(...xs)-Math.min(...xs),dh=Math.max(...ys)-Math.min(...ys);
 assert.ok(Math.abs(dw-dh)<.1);assert.ok(Math.abs(dw-380)<.3);
});
test('ellipse fit is deterministic and is not silently applied to the original trace',()=>{
 const w=900,h=900,raw=ellipse(w,h,460,430,270,220,.9,180,.012),fit=fitPrecisionEllipse(raw,w,h);
 assert.deepEqual(resolvePrecisionOutline({points:raw},w,h).evidence,{traceMode:'freehand'});
 const resolved=resolvePrecisionOutline({points:fit.points,traceMode:'ellipse',drawnPoints:fit.drawnPoints},w,h);
 assert.deepEqual(resolved.points,fit.points);assert.equal(resolved.evidence.traceMode,'ellipse');assert.deepEqual(resolved.evidence.drawnPoints,fit.drawnPoints);
 const wrong=fit.points.map(p=>({...p,x:p.x+.01}));assert.throws(()=>resolvePrecisionOutline({points:wrong,traceMode:'ellipse',drawnPoints:fit.drawnPoints},w,h),/differs/);
});
test('rejects a crossing, an insufficient trace, or a strongly non-elliptical outline',()=>{
 assert.throws(()=>fitPrecisionEllipse([point(.2,.2),point(.8,.8),point(.8,.2),point(.2,.8)],800,800));
 assert.throws(()=>fitPrecisionEllipse(box,800,800),/eight/);
 const jagged=ellipse(800,800,400,400,220,220,0,180,.48);assert.throws(()=>fitPrecisionEllipse(jagged,800,800));
});
test('ellipse fit cannot silently clip an out-of-frame result',()=>{
 // An oval estimated from an extremely clipped contour may not fit within the original photo.
 const leftClipped=ellipse(1000,800,170,400,260,230,0,180).map(p=>point(Math.max(.02,p.x),p.y));
 assert.throws(()=>fitPrecisionEllipse(leftClipped,1000,800));
});

import {scoreRenderedRim} from '../supabase/functions/_shared/swishEdgeAdaptiveScore.ts';
function projectedFixture(w,h,bounds,predicate){
 const source=raster(w,h),raw=Math.max(bounds.right-bounds.left,bounds.bottom-bounds.top)+32,scale=Math.min(1,512/raw),size=Math.round(raw*scale),ox=raw/2-(bounds.left+bounds.right)/2,oy=raw/2-(bounds.top+bounds.bottom)/2;
 const output={width:size,height:size,data:new Uint8ClampedArray(size*size*4)};
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const sx=Math.round(x/scale-ox),sy=Math.round(y/scale-oy);if(sx>=0&&sy>=0&&sx<w&&sy<h&&predicate(sx,sy))output.data.set(source.data.subarray((sy*w+sx)*4,(sy*w+sx)*4+4),(y*size+x)*4);
 }
 return {source,output};
}
test('source-coordinate score detects missed coin AND retained background, exact for half-pixel offset',()=>{
 const bounds={left:10,top:10,right:41,bottom:40},expected=(x,y)=>x>=10&&x<40&&y>=10&&y<40,pred=(x,y)=>x>=11&&x<41&&y>=10&&y<40;
 const {source,output}=projectedFixture(60,60,bounds,pred),ref=Uint8Array.from({length:3600},(_,i)=>Number(expected(i%60,Math.floor(i/60))));
 const score=scoreRenderedRim(source,ref,output,bounds);
 assert.equal(score.referencePixels,900);assert.equal(score.coinPixelsLost,30);assert.equal(score.backgroundPixelsRetained,30);assert.equal(score.maskOverlap,870/930);assert.equal(score.estimated,false);
});
test('large source comparison is explicitly an estimate; mapping validates original RGB',()=>{
 const bounds={left:80,top:80,right:690,bottom:670},pred=(x,y)=>x>=80&&x<690&&y>=80&&y<670;
 const {source,output}=projectedFixture(800,750,bounds,pred),ref=Uint8Array.from({length:800*750},(_,i)=>Number(pred(i%800,Math.floor(i/800))));
 const score=scoreRenderedRim(source,ref,output,bounds);assert.equal(score.estimated,true);assert.ok(score.maskOverlap>.99);
 const i=output.data.findIndex((v,i)=>i%4===3&&v===255);output.data[i-1]^=255;
 assert.throws(()=>scoreRenderedRim(source,ref,output,bounds),/original RGB/);
});

import {availableListingPhotos,preferredListingPhotos,selectedListingPhotos,processedListingPhotoIssue,studioImageIsUsable} from '../shared/smartStudio.ts';
test('selected manual correction preferred; originals and old choices preserved',()=>{
 const original='https://test.invalid/storage/v1/object/public/item-images/item/one.png',other=original.replace('one','two'),root='https://test.invalid/storage/v1/object/public/item-images/tenant/studio/user/coins/precision/',key='a'.repeat(64),white=root+key+'/presentation.png',transparent=root+key+'/transparent.png';
 const entry={version:'backgrounderase-3.0.0',status:'ready',approved:true,originalUri:original,enhancedUri:white,transparentUri:transparent,sourceHash:'b'.repeat(64),cacheKey:key,correctionId:'confirmed',manualVerified:true,manualPreferred:true,variants:{whitePng:white,transparentPng:transparent},quality:{method:'manual-outline',sourcePixelsOnly:true,presentationVersion:'precision-presentation-v1',checks:{sourceUnchanged:true,foregroundPresent:true,transparencyPresent:true,closeCrop:true}}};
 const attributes={_smart_studio_images:{precision:entry},ebay_listing_media:[original,other]};
 assert.ok(studioImageIsUsable(entry));assert.deepEqual(preferredListingPhotos([original,other],attributes),[white,other]);assert.deepEqual(selectedListingPhotos([original,other],attributes),[original,other]);assert.ok(availableListingPhotos([original,other],attributes).includes(transparent));assert.equal(processedListingPhotoIssue([original,other],attributes,[transparent,other]),null);assert.ok(processedListingPhotoIssue([original,other],{_smart_studio_images:{precision:{...entry,manualVerified:false}}},[transparent]));
});

import {displayItemPhotos,displayPhotoUri,naturalItemPhotos,studioPresentationUri} from '../shared/smartStudio.ts';
test('native collection display exports remain callable and prefer verified manual correction per original',()=>{
 const root='https://test.invalid/storage/v1/object/public/item-images/',first=root+'item/one.png',second=root+'item/two.png',key='b'.repeat(64),base=root+'tenant/studio/user/coins/precision/'+key+'/',white=base+'presentation.png',transparent=base+'transparent.png';
 const quality={method:'manual-outline',sourcePixelsOnly:true,presentationVersion:'precision-presentation-v1',checks:{sourceUnchanged:true,foregroundPresent:true,transparencyPresent:true,closeCrop:true}};
 const correction={version:'backgrounderase-3.0.0',status:'ready',approved:true,manualVerified:true,manualPreferred:true,originalUri:first,enhancedUri:white,transparentUri:transparent,sourceHash:'c'.repeat(64),cacheKey:key,correctionId:'rim',variants:{whitePng:white,transparentPng:transparent},quality};
 const auto={...correction,quality:{method:'pixelhoover',sourcePixelsOnly:true,presentationVersion:'pixel-hoover-quad-2.0.2-white-1200',checks:quality.checks},enhancedUri:root+'auto-white.png',variants:{transparentPng:root+'auto-transparent.png'}};
 const originals=[first,second],attrs={_photo_niche:'coins',_smart_studio_images:{auto,correction},ebay_listing_media:originals};
 assert.deepEqual(displayItemPhotos(originals,attrs),[transparent,second]);
 assert.equal(displayPhotoUri(auto.enhancedUri,attrs),transparent);
 assert.equal(studioPresentationUri(correction),transparent);
 assert.deepEqual(naturalItemPhotos(originals,attrs),originals);
 assert.deepEqual(displayItemPhotos(originals,{...attrs,_photo_niche:'stamps'}),originals);
 assert.deepEqual(displayItemPhotos(originals,{_smart_studio_images:{correction:{...correction,manualVerified:false}}}),originals);
 assert.deepEqual(displayItemPhotos(originals,{_smart_studio_images:{correction:{...correction,manualPreferred:false}}}),originals);
 assert.deepEqual(displayItemPhotos([],{}),[]);
 assert.deepEqual(displayItemPhotos(undefined,undefined),[]);
 assert.deepEqual(selectedListingPhotos(originals,attrs),originals);
});
