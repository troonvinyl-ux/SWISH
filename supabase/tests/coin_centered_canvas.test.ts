// Offline geometry only; no AI/provider requests or user data writes.
import { assertEquals,assert } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { centeredWhiteCoinRaster } from '../functions/_shared/smartStudioEngine.ts';
Deno.test('coin presentation trims empty canvas and fills a high-resolution square from retained foreground pixels',()=>{
 const width=128,height=96,data=new Uint8Array(width*height*4);
 for(let y=30;y<62;y++)for(let x=44;x<76;x++){const offset=(y*width+x)*4;data[offset]=100;data[offset+1]=120;data[offset+2]=80;data[offset+3]=255;}
 const before=data.slice(),out=centeredWhiteCoinRaster({width,height,data});
 assertEquals(out.width,1600);assertEquals(out.height,1600);
 let left=out.width,top=out.height,right=-1,bottom=-1;for(let y=0;y<out.height;y++)for(let x=0;x<out.width;x++){const offset=(y*out.width+x)*4;if(out.data[offset]!==255||out.data[offset+1]!==255||out.data[offset+2]!==255){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}}
 assert(left>=127&&left<=129);assert(top>=127&&top<=129);assert(right>=1470&&right<=1472);assert(bottom>=1470&&bottom<=1472);assertEquals(data,before);
});
Deno.test('centred presentation rejects an empty cutout instead of inventing a coin',()=>{
 let rejected=false;try{centeredWhiteCoinRaster({width:32,height:32,data:new Uint8Array(4096)});}catch{rejected=true;}assert(rejected);
});
Deno.test('irregular flans and partial-alpha pixels are kept without forced circular reconstruction',()=>{
 const data=new Uint8Array(16*16*4);for(const [x,y,a] of [[2,3,255],[9,12,255],[5,8,128]]){const at=(y*16+x)*4;data[at]=60;data[at+1]=70;data[at+2]=80;data[at+3]=a;}
 const out=centeredWhiteCoinRaster({width:16,height:16,data});let nonWhite=0;for(let at=0;at<out.data.length;at+=4)if(out.data[at]<255)nonWhite++;assert(out.width===1600&&out.height===1600);assert(nonWhite>0&&nonWhite<out.width*out.height);
});

Deno.test('faint provider halos and opaque white canvas pixels do not shrink the coin presentation',()=>{
 const width=120,height=120,data=new Uint8Array(width*height*4);data.fill(255);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const at=(y*width+x)*4;data[at+3]=8;}
 for(let y=38;y<82;y++)for(let x=42;x<78;x++){const at=(y*width+x)*4;data[at]=90;data[at+1]=100;data[at+2]=110;data[at+3]=255;}
 const out=centeredWhiteCoinRaster({width,height,data});let left=out.width,top=out.height,right=-1,bottom=-1;
 for(let y=0;y<out.height;y++)for(let x=0;x<out.width;x++){const at=(y*out.width+x)*4;if(out.data[at]!==255||out.data[at+1]!==255||out.data[at+2]!==255){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}}
 // The foreground is taller than it is wide. It must fill the limiting
 // dimension with the safety margin while retaining that aspect ratio — never
 // stretch a coin simply to touch every side of the square.
 assert(left>=197&&left<=199);assert(top>=127&&top<=129);assert(right>=1400&&right<=1402);assert(bottom>=1470&&bottom<=1472);
});
