// Integration seam for independently developed, reviewed, deterministic modules.
// Add static imports at build time only; never load subscriber URLs, SQL code or generated TS.
import type {EdgeRaster} from './swishEdgeEngine.ts';
export interface EdgeProcessingModule {
 id:string;version:string;phase:'defect-analysis'|'mask-refinement';sourceRevision:string;
 run:(input:{original:Readonly<EdgeRaster>;cutout:Readonly<EdgeRaster>;parameters:Readonly<Record<string,number>>})=>{cutout?:EdgeRaster;defects:string[];metrics:Record<string,number>};
}
export interface EdgeModuleVersionContract {
 versionId:string;parentVersionId:string;moduleIds:readonly string[];parameters:Readonly<Record<string,number>>;
 sourceRevision:string;requiresFullBenchmark:true;
}
export function validateModuleResult(original:EdgeRaster,before:EdgeRaster,result:ReturnType<EdgeProcessingModule['run']>){
 const out=result.cutout??before;if(out.width!==before.width||out.height!==before.height||out.data.length!==before.data.length)throw new Error('Module cannot silently change the output coordinate system');
 // Refinements can remove disputed pixels but cannot create new coin pixels or recolour evidence.
 for(let p=0;p<out.data.length;p+=4){if(out.data[p+3]>before.data[p+3])throw new Error('Module cannot invent foreground');if(out.data[p+3]&&[0,1,2].some(c=>out.data[p+c]!==before.data[p+c]))throw new Error('Module cannot recolour original coin pixels');}
 if(original.data.length!==original.width*original.height*4)throw new Error('Original raster invalid');return out;
}
// No independently supplied modules have been installed. Empty is not a success result.
export const reviewedEdgeModules:Readonly<Record<string,EdgeProcessingModule>>=Object.freeze({});
