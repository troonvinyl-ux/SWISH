import type { HooverRaster } from './phq_evolution_2_0_2_smooth_3_2__src_lib_pixelhoover_types.ts';
export interface ScreenshotTrim { top:number; bottom:number; image:HooverRaster }
/** Trim only a near-solid neutral edge bar ending in a broad, abrupt photo transition. A white photo margin is NOT a status bar. */
export function trimScreenshot(image:HooverRaster):ScreenshotTrim {
 const {width:w,height:h,data}=image;
 const tone=(y:number)=>{let black=0,white=0;for(let x=0;x<w;x++){const i=(y*w+x)*4;if(data[i+3]<250)continue;if(Math.max(data[i],data[i+1],data[i+2])<24)black++;if(Math.min(data[i],data[i+1],data[i+2])>235)white++;}return black/w>=.94?0:white/w>=.94?255:-1;};
 const run=(direction:1|-1)=>{const edge=direction===1?0:h-1,t= tone(edge);if(t<0)return 0;let length=0;while(length<Math.floor(h*.3)&&tone(edge+direction*length)===t)length++;if(length<2||length>=Math.floor(h*.3))return 0;const y=edge+direction*length;let changed=0;for(let x=0;x<w;x++){const i=(y*w+x)*4;if(Math.max(Math.abs(data[i]-t),Math.abs(data[i+1]-t),Math.abs(data[i+2]-t))>32)changed++;}return changed/w>.65?length:0;};
 const top=run(1),bottom=run(-1);if(h-top-bottom<16)return {top:0,bottom:0,image};
 return {top,bottom,image:{width:w,height:h-top-bottom,data:data.slice(top*w*4,(h-bottom)*w*4)}};
}
