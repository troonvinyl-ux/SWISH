import { trimScreenshot } from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_screenshot.ts';
import { borderLab, labDifference, protectedForegroundSignal } from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_lab.ts';
import { bridgePerimeter, cleanPerimeter, closeMask, gaussian, otsu } from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_morphology.ts';
import { approximateContour, centralComponent, externalContour } from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_contours.ts';
import { polygonCentroid, polygonMask } from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_polygon.ts';
import { attachmentEvidence, severThinBridges, refineAttachmentRim } from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_attachmentRim.ts';
import { refineChromaticShadow } from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_shadowRim.ts';
import { refineDarkRim } from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_darkRim.ts';
import { refinePaperRim } from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_paperRim.ts';
import { recoverFrameShadow } from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_frameShadow.ts';
import { refineTextureRim } from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_textureRim.ts';
import type { HooverDetection, HooverPhotoEdge, HooverRaster } from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_types.ts';
export interface PreparedCoin { image:HooverRaster; foreground:Uint8Array; removal:Uint8Array; detection:HooverDetection }
export function detectHooverCoin(original:HooverRaster,protectRim=false,rimCleanup=true,experimentalAttachment=false):PreparedCoin {
 const start=performance.now(),{width:w,height:h,data}=original;if(!Number.isInteger(w)||!Number.isInteger(h)||w<16||h<16||w*h>13_000_000||data.length!==w*h*4)throw new Error('Use a photograph of at least 16 pixels per side and at most 13 megapixels.');
 const trim=trimScreenshot(original),background=borderLab(trim.image),protectedSignal=protectRim?protectedForegroundSignal(trim.image,background,rimCleanup):undefined,difference=protectedSignal??labDifference(trim.image,background);if(difference.range<5)throw new Error('Coin and background have insufficient LAB contrast. Use a contrasting background.');
 const threshold=otsu(protectedSignal?difference.values:gaussian(difference.values,difference.width,difference.height),difference.range),attachment=protectRim&&rimCleanup&&experimentalAttachment?attachmentEvidence(trim.image,difference.width,difference.height):undefined,candidates=closeMask(attachment?severThinBridges(threshold.mask,difference.width,difference.height,attachment):threshold.mask,difference.width,difference.height),selected=centralComponent(candidates,difference.width,difference.height);
 const bridge=protectRim?bridgePerimeter(selected.mask,difference.width,difference.height,candidates):undefined;
 const cleanup=bridge&&protectedSignal&&rimCleanup?cleanPerimeter(bridge.mask,difference.width,difference.height,protectedSignal.rimEvidence):undefined;
 const coarseOutline=approximateContour(externalContour(cleanup?.mask??bridge?.mask??selected.mask,difference.width,difference.height));
 const textureRim=protectRim&&rimCleanup?refineTextureRim(trim.image,difference.width,difference.height,coarseOutline):undefined,paperRim=protectRim&&rimCleanup&&!textureRim?refinePaperRim(trim.image,difference.width,difference.height,coarseOutline):undefined,darkRim=protectRim&&rimCleanup&&!textureRim&&!paperRim?refineDarkRim(trim.image,difference.width,difference.height,coarseOutline):undefined,baseOutline=textureRim?.outline??paperRim?.outline??darkRim?.outline??coarseOutline,shadowRim=protectRim&&rimCleanup?refineChromaticShadow(trim.image,difference.width,difference.height,baseOutline):undefined,provisional=shadowRim?.outline??baseOutline,attachmentRim=attachment?refineAttachmentRim(provisional,difference.width,difference.height,attachment):undefined,preRecoveryOutline=attachmentRim?.outline??provisional,outline=protectRim&&rimCleanup?recoverFrameShadow(trim.image,difference.width,difference.height,preRecoveryOutline):preRecoveryOutline;
 const fullPolygon=outline.map(p=>({x:Math.max(0,Math.min(w,p.x*difference.scaleX)),y:Math.max(trim.top,Math.min(h-trim.bottom,p.y*difference.scaleY+trim.top))})),xs=fullPolygon.map(p=>p.x),ys=fullPolygon.map(p=>p.y),bounds={left:Math.floor(Math.min(...xs)),top:Math.floor(Math.min(...ys)),right:Math.ceil(Math.max(...xs)),bottom:Math.ceil(Math.max(...ys))},centroid=polygonCentroid(fullPolygon),warnings:string[]=[];
 const edgeContacts:HooverPhotoEdge[]=[];
 // Check the polygon itself rather than rounded crop bounds. A frame edge
 // is a limit of available source pixels, not proof of an invalid contour.
 if(outline.some(p=>p.x===0))edgeContacts.push('left');
 if(outline.some(p=>p.x===difference.width))edgeContacts.push('right');
 if(outline.some(p=>p.y===0))edgeContacts.push('top');
 if(outline.some(p=>p.y===difference.height))edgeContacts.push('bottom');
 if(edgeContacts.length)warnings.push('The detected perimeter reaches the '+edgeContacts.join(', ')+' photograph edge. The visible portion can be exported, but the coin may be clipped or attached background may have been detected. Inspect against the original; no missing material is reconstructed.');
 if(outline!==preRecoveryOutline)warnings.push('Frame-connected cast shadow removed using the surrounding surface colour and measured metal transition. Inspect against the original.');
 if(textureRim)warnings.push('Texture-aware rim refinement followed the rough-background to smooth-metal transition. Inspect the refined rim against the original; disable rim cleanup to compare.');
 if(paperRim)warnings.push('Smooth-paper rim refinement removed a supported exterior shadow or paper attachment. Deep flan notches remain protected; inspect the result against the original.');
 if(darkRim)warnings.push('Independent luminance rim trace removed a large dark-background attachment using the observed metal edge. Inspect the rim against the original.');
 if(attachmentRim)warnings.push('Exterior-connected background fringe or thin attachment removed using original colour evidence. Inspect the retained rim against the original.');
 if(shadowRim)warnings.push('Chromatic shadow correction removed a supported paper-coloured outer fringe while preserving the copper rim. Inspect against the original.');
 if(bridge?.added)warnings.push('Protected perimeter retained '+bridge.added+' additional analytical pixels. Narrow genuine chips may also be bridged; inspect against the original.');
 if(bridge&&bridge.addedFraction>.15)warnings.push('Large perimeter repair: '+(bridge.addedFraction*100).toFixed(1)+'% of the provisional area added. Inspect this result against the original for attached background or bridged genuine chips.');
 if(threshold.separation<.55)warnings.push('Weak foreground/background separation: inspect the rim and any attached shadow.');if(selected.candidates>1)warnings.push('Multiple central objects detected; the largest was selected.');if(difference.range<15)warnings.push('Low colour contrast: this outline needs visual verification.');
 const crop={left:Math.max(0,bounds.left-20),top:Math.max(trim.top,bounds.top-20),right:Math.min(w,bounds.right+20),bottom:Math.min(h-trim.bottom,bounds.bottom+20)},width=crop.right-crop.left,height=crop.bottom-crop.top,polygon=fullPolygon.map(p=>({x:p.x-crop.left,y:p.y-crop.top})),foreground=polygonMask(polygon,width,height),output=new Uint8ClampedArray(width*height*4),removal=new Uint8Array(w*h).fill(1);let kept=0;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const p=y*width+x,src=(y+crop.top)*w+x+crop.left;output.set(data.subarray(src*4,src*4+4),p*4);if(foreground[p]){if(protectRim&&data[src*4+3]!==255)throw new Error('The protected perimeter contains pre-existing transparency. Use the original opaque photograph rather than a previously cut-out PNG.');removal[src]=0;if(data[src*4+3])kept++;}else output[p*4+3]=0;}
 if(!kept)throw new Error('No opaque coin material lies inside the detected contour.');
 let edgeSupported=0;if(protectedSignal)for(let p=0;p<protectedSignal.values.length;p++)if(protectedSignal.edge[p]>protectedSignal.colour[p]&&protectedSignal.values[p]>threshold.threshold)edgeSupported++;
 let originalOpaque=0;for(let p=0;p<w*h;p++)if(data[p*4+3])originalOpaque++;
 const detection:HooverDetection={polygon,fullPolygon,bounds,crop,centroid:{x:centroid.x-crop.left,y:centroid.y-crop.top},originalCentroid:centroid,trimTop:trim.top,trimBottom:trim.bottom,backgroundLab:background,threshold:threshold.threshold,separation:threshold.separation,analysisWidth:difference.width,analysisHeight:difference.height,detectionMs:performance.now()-start,backgroundRemoved:originalOpaque-kept,warnings,edgeContacts,bridgeRadius:bridge?.radius,bridgedAnalysisPixels:bridge?.added,bridgedAreaFraction:bridge?.addedFraction,darkRimSupport:darkRim?.support,darkRimRemovedArea:darkRim?.removedArea,paperRimSupport:paperRim?.support,paperRimRemovedArea:paperRim?.removedArea,textureRimSupport:textureRim?.support,textureRimRemovedArea:textureRim?.removedArea,shadowRimSupport:shadowRim?.support,shadowRimRemovedArea:shadowRim?.removedArea,smoothedFringePixels:cleanup?.smoothedAway,shavedHaloPixels:cleanup?.shavedAway,guardedRimPixels:cleanup?.protectedRim,restoredRimPixels:cleanup?.restoredRim,edgeSupportedAnalysisPixels:protectedSignal?edgeSupported:undefined,shadowSuppressedAnalysisPixels:protectedSignal?.shadowSuppressed};
 return {image:{width,height,data:output},foreground,removal,detection};
}

