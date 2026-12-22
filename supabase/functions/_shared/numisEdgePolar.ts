// Optional analysis-only adapter: use the existing active Edge engine, never a second segmentation implementation.
import { measureMask,unwrapRim,type Raster } from './numisEdgeIntelligence.ts';
import {encode as pngEncode} from 'npm:fast-png@6.2.0';
export async function preparePolarImages(images:unknown,admin:any){
 const content:any[]=[];
 if(!Array.isArray(images)||!images.length)return content;
 try{
  const {data:control,error}=await admin.from('swish_edge_control').select('enabled,production_id').eq('id',true).single();
  if(error||!control?.enabled)return content;
  const {processEdgeRaster,decodeEdgeRaster,compiledEdgeAvailable}=await import('./swishEdgeEngine.ts');
  if(!compiledEdgeAvailable())return content;
  for(let i=0;i<Math.min(images.length,2);i++){
   try{
    const image=images[i];
    if(typeof image!=='string'||image.length>900_000||image.startsWith('http'))continue;
    const encoded=image.replace(/^data:image\/(?:jpeg|png);base64,/i,'');
    const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
    let raster:Raster=decodeEdgeRaster(bytes);
    if(raster.width*raster.height>1_100_000)continue;
    let geometry=measureMask(raster);
    if(!geometry){
     const processed=await processEdgeRaster(bytes,control.production_id);
     if(processed.defects.length)continue;
     raster=decodeEdgeRaster(processed.cutout);geometry=measureMask(raster);
    }
    if(!geometry)continue;
    // Two bands, each with counter-rotated reading direction and shifted seam.
    const variants=[unwrapRim(raster,geometry,.60,.96),unwrapRim(raster,geometry,.60,.96,true,Math.PI),unwrapRim(raster,geometry,.48,.85,false,Math.PI),unwrapRim(raster,geometry,.48,.85,true)];
    const width=variants[0].width,height=variants.length*variants[0].height,rgba=new Uint8ClampedArray(width*height*4);
    variants.forEach((strip,j)=>rgba.set(strip.data,j*strip.data.length));
    const png=pngEncode({width,height,data:new Uint8Array(rgba),depth:8,channels:4});
    let binary='';for(let j=0;j<png.length;j+=8192)binary+=String.fromCharCode(...png.subarray(j,j+8192));
    content.push({type:'text',text:`Analysis-only polar rim bands from uploaded photo ${i+1}; rows are alternate reading directions/seams, not distinct faces. Mask aspect ratio ${geometry.aspectRatio.toFixed(2)}, circularity ${geometry.circularity.toFixed(2)}, central hole ${geometry.hole}. Weak clues only.`},{type:'image_url',image_url:{url:'data:image/png;base64,'+btoa(binary)}});
   }catch{/* Failed cutouts do not block identification. */}
  }
 }catch{/* Existing identification remains available if the Edge registry is unavailable. */}
 return content;
}
