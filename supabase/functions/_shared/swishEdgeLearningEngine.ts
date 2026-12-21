// Experimental adapter around the pinned detector. Frozen production never reads parameter scopes.
// bb
import {encode as pngEncode} from 'npm:fast-png@6.2.0';
import {processEdgeRaster,decodeEdgeRaster,edgeHash,whitePresentation,inspectAlpha,type EdgeRaster} from './swishEdgeEngine.ts';
import {detectCoinFence,cutoutFromFence} from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_removeCoinBackground.ts';
import {chromaticPaperFence} from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_chromaticPaperFence.ts';
import {brightMetalFence} from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_brightMetalFence.ts';
import {withEdgeParameters} from './swishEdgeParameterScope.ts';
import {validateEdgeParameters,isBaselineParameters} from './swishEdgeParameters.ts';
import {simplePolygon} from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_polygon.ts';
import {hasAttachedBackground} from './phq_quad_2_0_2_production__src_lib_pixelhoover_studio.ts';
export const LEARNING_ENGINE_REVISION='quad-2.0.2-parameters-v2';
const encode=(r:EdgeRaster)=>pngEncode({...r,channels:4,depth:8});
interface Point {x:number;y:number}
export function sourcePolygonMask(points:Point[],w:number,h:number){const mask=new Uint8Array(w*h);for(let y=0;y<h;y++){const py=y+.5,nodes:number[]=[];for(let i=0,j=points.length-1;i<points.length;j=i++){const a=points[i],b=points[j];if((a.y<py&&b.y>=py)||(b.y<py&&a.y>=py))nodes.push(a.x+(py-a.y)/(b.y-a.y)*(b.x-a.x));}nodes.sort((a,b)=>a-b);for(let i=0;i<nodes.length-1;i+=2)for(let x=Math.max(0,Math.ceil(nodes[i]-.5));x<=Math.min(w-1,Math.floor(nodes[i+1]-.5));x++)mask[y*w+x]=1;}return mask;}
function morphology(mask:Uint8Array,w:number,h:number,r:number,dilate:boolean){if(!r)return mask.slice();const out=new Uint8Array(mask.length),offsets:number[][]=[];for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++)if(dx*dx+dy*dy<=r*r)offsets.push([dx,dy]);for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=dilate?0:1;for(const [dx,dy] of offsets){const xx=x+dx,yy=y+dy,a=xx>=0&&xx<w&&yy>=0&&yy<h?mask[yy*w+xx]:0;if(dilate&&a){v=1;break;}if(!dilate&&!a){v=0;break;}}out[y*w+x]=v;}return out;}
function boxBlur(values:Float32Array,w:number,h:number,r:number){if(!r)return values.slice();const horizontal=new Float32Array(values.length),out=new Float32Array(values.length);for(let y=0;y<h;y++){let sum=0;for(let x=0;x<=Math.min(w-1,r);x++)sum+=values[y*w+x];for(let x=0;x<w;x++){if(x>0){if(x-r-1>=0)sum-=values[y*w+x-r-1];if(x+r<w)sum+=values[y*w+x+r];}horizontal[y*w+x]=sum/(Math.min(w-1,x+r)-Math.max(0,x-r)+1);}}for(let x=0;x<w;x++){let sum=0;for(let y=0;y<=Math.min(h-1,r);y++)sum+=horizontal[y*w+x];for(let y=0;y<h;y++){if(y>0){if(y-r-1>=0)sum-=horizontal[(y-r-1)*w+x];if(y+r<h)sum+=horizontal[(y+r)*w+x];}out[y*w+x]=sum/(Math.min(h-1,y+r)-Math.max(0,y-r)+1);}}return out;}
export function refineSourceAlpha(mask:Uint8Array,w:number,h:number,p:Record<string,number>){let binary=mask;
 if(p.maskOpen)binary=morphology(morphology(binary,w,h,p.maskOpen,false),w,h,p.maskOpen,true);
 if(p.maskClose)binary=morphology(morphology(binary,w,h,p.maskClose,true),w,h,p.maskClose,false);
 let opacity=Float32Array.from(binary,v=>v*255);
 if(p.rimShift){const radius=Math.abs(p.rimShift),lo=Math.floor(radius),fraction=radius-lo,a=morphology(binary,w,h,lo,p.rimShift>0),b=fraction?morphology(binary,w,h,lo+1,p.rimShift>0):a;opacity=Float32Array.from(a,(v,i)=>(v*(1-fraction)+b[i]*fraction)*255);}
 if(p.feather){const blurred=boxBlur(opacity,w,h,p.feather);opacity=Float32Array.from(opacity,(v,i)=>v?blurred[i]:0);}
 return Uint8Array.from(opacity,v=>Math.round(v));
}
export function analysisLayer(source:EdgeRaster,p:Record<string,number>):EdgeRaster{const data=source.data.slice(),weights=[p.redWeight,p.greenWeight,p.blueWeight];if(!p.greyscale&&!p.invert&&p.contrast===1&&weights.every(w=>w===1))return {...source,data};for(let i=0;i<data.length;i+=4){const grey=p.greyscale?data[i]*.299+data[i+1]*.587+data[i+2]*.114:0;for(let c=0;c<3;c++){const v=((p.greyscale?grey:data[i+c])*weights[c]-128)*p.contrast+128;data[i+c]=p.invert?255-v:v;}}return {...source,data};}
function downscale(source:EdgeRaster,max=768):EdgeRaster{const scale=Math.min(1,max/Math.max(source.width,source.height)),w=Math.max(1,Math.round(source.width*scale)),h=Math.max(1,Math.round(source.height*scale)),data=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const sx=Math.min(source.width-1,Math.round(x*(source.width-1)/Math.max(1,w-1))),sy=Math.min(source.height-1,Math.round(y*(source.height-1)/Math.max(1,h-1)));data.set(source.data.subarray((sy*source.width+sx)*4,(sy*source.width+sx)*4+4),(y*w+x)*4);}return {width:w,height:h,data};}
function boundaryPreview(source:EdgeRaster,points:Point[]){const out=downscale(source),sx=out.width/source.width,sy=out.height/source.height;for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length],steps=Math.max(1,Math.ceil(Math.hypot((b.x-a.x)*sx,(b.y-a.y)*sy)));for(let k=0;k<=steps;k++){const x=Math.round((a.x+(b.x-a.x)*k/steps)*sx),y=Math.round((a.y+(b.y-a.y)*k/steps)*sy);if(x<0||x>=out.width||y<0||y>=out.height)continue;const at=(y*out.width+x)*4;out.data[at]=0;out.data[at+1]=255;out.data[at+2]=160;}}return encode(out);}
// Exact radial analysis view is returned by the instrumented core as Lab channels (not cosmetic RGB blur).
function labPreview(raw:{width:number;height:number;lab:Float32Array}){const data=new Uint8ClampedArray(raw.width*raw.height*4);for(let i=0;i<raw.width*raw.height;i++){data[i*4]=raw.lab[i*3]*2.55;data[i*4+1]=raw.lab[i*3+1]+128;data[i*4+2]=raw.lab[i*3+2]+128;data[i*4+3]=255;}return encode({width:raw.width,height:raw.height,data});}
type BaselineReference=Pick<Awaited<ReturnType<typeof processEdgeRaster>>,'cutout'|'white'|'mask'|'metrics'|'defects'>;
export async function processParameterizedEdge(bytes:Uint8Array,input:unknown,options:{reference?:BaselineReference;diagnostics?:boolean}={}){
 const diagnostics=options.diagnostics!==false;
 const p=validateEdgeParameters(input),source=decodeEdgeRaster(bytes),before=await edgeHash(new Uint8Array(source.data)),started=performance.now(),analysis=analysisLayer(source,p);
 if(source.width<64||source.height<64)throw new Error('A photograph at least 64px on each side is required');
 let method='radial';let radialAnalysis:{width:number;height:number;lab:Float32Array}|null=null;
 const fence=withEdgeParameters(p,()=>{const paper=chromaticPaperFence(analysis);if(paper){method='chromatic-paper';return paper;}const bright=brightMetalFence(analysis);if(bright){method='bright-metal';const f=bright as typeof bright & {analysis?:{width:number;height:number;lab:Float32Array}};radialAnalysis=f.analysis??null;return bright;}const radial=detectCoinFence(analysis) as ReturnType<typeof detectCoinFence> & {analysis?:{width:number;height:number;lab:Float32Array}};radialAnalysis=radial.analysis??null;return radial;});
 if(!simplePolygon(fence.originalPolygon))throw new Error('Detected boundary crosses itself');
 const mask=sourcePolygonMask(fence.originalPolygon,source.width,source.height);
 const analysisPng=()=>radialAnalysis?labPreview(radialAnalysis):encode(downscale(analysis));
 // Default parity is checked against a verified archived frozen run when available.
 // Without one, execute the frozen reference as before. Avoid all unused refined-alpha/crop work.
 if(isBaselineParameters(p)){
  const unchanged=before===await edgeHash(new Uint8Array(source.data));if(!unchanged)throw new Error('Original RGB protection failed');
  const out=options.reference??await processEdgeRaster(bytes,'quad-2.0.2-production');
  const rendered=encode(cutoutFromFence(source,fence,16,512).image),exact=await edgeHash(rendered)===await edgeHash(out.cutout);
  return {...out,source,fullMask:mask,parameters:p,baselineIdentical:true,analysis:diagnostics?analysisPng():new Uint8Array(0),boundary:diagnostics?boundaryPreview(source,fence.originalPolygon):new Uint8Array(0),metrics:{...out.metrics,referenceUsed:!!options.reference,parameterProcessingMs:Math.round(performance.now()-started),sourceMaskExact:exact,parameterRevision:LEARNING_ENGINE_REVISION,analysisMethod:method,analysisMeaning:radialAnalysis?'Detector Lab: L / a / b channels after blur':'Conditional colour detector working RGB; radial blur not used'}};
 }
 const alpha=refineSourceAlpha(mask,source.width,source.height,p);
 // Crop the refined alpha, not the old fence: outward shifts must not be clipped.
 let left=source.width,top=source.height,right=-1,bottom=-1;
 for(let y=0;y<source.height;y++)for(let x=0;x<source.width;x++)if(alpha[y*source.width+x]){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}
 if(right<left||bottom<top)throw new Error('Experimental mask has no foreground');
 const b={left,top,right:right+1,bottom:bottom+1};
 const raw=Math.max(b.right-b.left,b.bottom-b.top)+p.padding*2,scale=Math.min(1,512/raw),size=Math.max(1,Math.round(raw*scale)),cut:EdgeRaster={width:size,height:size,data:new Uint8ClampedArray(size*size*4)},ox=raw/2-(b.left+b.right)/2,oy=raw/2-(b.top+b.bottom)/2;
 for(let y=0;y<cut.height;y++)for(let x=0;x<cut.width;x++){const sx=Math.round(x/scale-ox),sy=Math.round(y/scale-oy),i=(y*cut.width+x)*4;if(sx<0||sx>=source.width||sy<0||sy>=source.height)continue;const si=(sy*source.width+sx)*4;for(let c=0;c<3;c++)cut.data[i+c]=source.data[si+c];cut.data[i+3]=Math.min(source.data[si+3],alpha[sy*source.width+sx]);}
 const sourceMask=Uint8Array.from(alpha,(v,i)=>Math.min(v,source.data[i*4+3])>127?1:0),unchanged=before===await edgeHash(new Uint8Array(source.data));if(!unchanged)throw new Error('Original RGB protection failed');
 const stats=inspectAlpha(cut);if(!stats.foreground||!stats.transparent)throw new Error('Experimental mask is empty or has no transparent background');
 if(left<=1||top<=1||right>=source.width-2||bottom>=source.height-2)throw new Error('Experimental outline touches the original edge; retain the original and retake');
 if(hasAttachedBackground(fence.originalPolygon))throw new Error('Background attachment requires manual review; experimental output not accepted');
 const mr={...cut,data:new Uint8ClampedArray(cut.data.length)};for(let i=0;i<cut.width*cut.height;i++){mr.data[i*4]=mr.data[i*4+1]=mr.data[i*4+2]=cut.data[i*4+3];mr.data[i*4+3]=255;}
 return {cutout:encode(cut),white:diagnostics?encode(whitePresentation(cut)):new Uint8Array(0),mask:encode(mr),boundary:diagnostics?alphaBoundaryPreview(source,sourceMask):new Uint8Array(0),analysis:diagnostics?analysisPng():new Uint8Array(0),source,fullMask:sourceMask,parameters:p,baselineIdentical:false,defects:[],metrics:{sourceWidth:source.width,sourceHeight:source.height,sourceBounds:b,processingMs:Math.round(performance.now()-started),sourceUnchanged:unchanged,sourceMaskExact:true,parameterRevision:LEARNING_ENGINE_REVISION,analysisMethod:method,analysisMeaning:radialAnalysis?'Detector Lab: L / a / b channels after blur':'Conditional colour detector working RGB; radial blur not used',checks:{sourceUnchanged:unchanged,foregroundPresent:true,transparencyPresent:true,closeCrop:stats.bounds[0]>0&&stats.bounds[1]>0&&stats.bounds[2]<cut.width-1&&stats.bounds[3]<cut.height-1}}};
}
function alphaBoundaryPreview(source:EdgeRaster,mask:Uint8Array){const out=downscale(source);for(let y=1;y<out.height-1;y++)for(let x=1;x<out.width-1;x++){const sx=Math.min(source.width-2,Math.max(1,Math.floor(x*source.width/out.width))),sy=Math.min(source.height-2,Math.max(1,Math.floor(y*source.height/out.height))),at=sy*source.width+sx;if(mask[at]&&(!mask[at-1]||!mask[at+1]||!mask[at-source.width]||!mask[at+source.width])){const i=(y*out.width+x)*4;out.data[i]=0;out.data[i+1]=255;out.data[i+2]=160;}}return encode(out);}
export function evaluateGroundTruth(predicted:Uint8Array,truth:Uint8Array,w:number,h:number){if(predicted.length!==truth.length||truth.length!==w*h)throw new Error('Ground truth must match source coordinates');let lost=0,retained=0,intersection=0,union=0,coin=0,bg=0,edges=0,matched=0;
 const isEdge=(mask:Uint8Array,x:number,y:number)=>mask[y*w+x]>0&&(x===0||x===w-1||y===0||y===h-1||!mask[y*w+x-1]||!mask[y*w+x+1]||!mask[(y-1)*w+x]||!mask[(y+1)*w+x]);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,a=predicted[i]>0,b=truth[i]>0;if(b)coin++;else bg++;if(b&&!a)lost++;if(a&&!b)retained++;if(a&&b)intersection++;if(a||b)union++;if(isEdge(truth,x,y)){edges++;let match=false;for(let dy=-2;dy<=2&&!match;dy++)for(let dx=-2;dx<=2;dx++){const xx=x+dx,yy=y+dy;if(xx>=0&&xx<w&&yy>=0&&yy<h&&isEdge(predicted,xx,yy)){match=true;break;}}if(match)matched++;}}
 return {coinPixelsLost:lost,backgroundPixelsRetained:retained,coinLossRate:lost/Math.max(1,coin),backgroundRetentionRate:retained/Math.max(1,bg),maskOverlap:intersection/Math.max(1,union),boundaryAccuracy:matched/Math.max(1,edges),boundaryTolerancePx:2,foregroundThreshold:127};
}
