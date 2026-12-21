import type { HooverRaster } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_types.ts';
/** Original RGB and retained alpha remain byte-for-byte unchanged. */
export function isolateHoover(image:HooverRaster,mask:Uint8Array):HooverRaster{if(mask.length!==image.width*image.height)throw new Error('Removal mask dimensions differ from the photograph.');const data=image.data.slice();for(let p=0;p<mask.length;p++)if(mask[p])data[p*4+3]=0;return {width:image.width,height:image.height,data};}
export function centreHoover(image:HooverRaster):HooverRaster{
 const {width:w,height:h,data}=image;let left=w,right=-1,top=h,bottom=-1;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(data[(y*w+x)*4+3]){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
 if(right<left)throw new Error('No foreground remains. Review the thresholds; no isolated coin can be exported.');
 const bw=right-left+1,bh=bottom-top+1,side=Math.ceil(Math.max(bw,bh)/.88);if(side*side>32_000_000)throw new Error('Centred canvas exceeds the safe browser limit. Use a smaller photograph.');
 const out=new Uint8ClampedArray(side*side*4),ox=Math.floor((side-bw)/2),oy=Math.floor((side-bh)/2);for(let y=top;y<=bottom;y++){const start=((y-top+oy)*side+ox)*4;out.set(data.subarray((y*w+left)*4,(y*w+right+1)*4),start);}return {width:side,height:side,data:out};
}
export function whiteHoover(image:HooverRaster):HooverRaster{const data=image.data.slice();for(let i=0;i<data.length;i+=4){const alpha=data[i+3]/255;for(let c=0;c<3;c++)data[i+c]=Math.round(data[i+c]*alpha+255*(1-alpha));data[i+3]=255;}return {width:image.width,height:image.height,data};}
