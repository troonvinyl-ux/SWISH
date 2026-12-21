// Genuine repository photographs, not synthetic fixtures or an acceptance certificate.
import {assert,assertEquals,assertNotEquals} from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {processParameterizedEdge} from '../functions/_shared/swishEdgeLearningEngine.ts';
import {EDGE_PARAMETER_BASELINE} from '../functions/_shared/swishEdgeParameters.ts';
import {processEdgeRaster,edgeHash,decodeEdgeRaster} from '../functions/_shared/swishEdgeEngine.ts';
Deno.test('actual Flint faces: baseline parity, one slider, preserved original RGB and production',async()=>{
 await Deno.mkdir('edge-evidence/parameters',{recursive:true});
 for(const face of ['obverse','reverse']){
  const bytes=await Deno.readFile(`test-lab/studio/flint-1813-${face}.jpeg`),sourceHash=await edgeHash(bytes),frozen=await processEdgeRaster(bytes,'quad-2.0.2-production'),baseline=await processParameterizedEdge(bytes,EDGE_PARAMETER_BASELINE),candidate=await processParameterizedEdge(bytes,{...EDGE_PARAMETER_BASELINE,padding:24});
  const cached=await processParameterizedEdge(bytes,EDGE_PARAMETER_BASELINE,{reference:frozen}),worker=await processParameterizedEdge(bytes,EDGE_PARAMETER_BASELINE,{reference:frozen,diagnostics:false}),candidateWorker=await processParameterizedEdge(bytes,{...EDGE_PARAMETER_BASELINE,padding:24},{diagnostics:false});
  for(const key of ['cutout','white','mask','analysis','boundary','fullMask'] as const)assertEquals(await edgeHash(cached[key]),await edgeHash(baseline[key]));
  assertEquals(worker.metrics.sourceMaskExact,baseline.metrics.sourceMaskExact);assertEquals(await edgeHash(worker.cutout),await edgeHash(baseline.cutout));assertEquals(await edgeHash(worker.mask),await edgeHash(baseline.mask));assertEquals(worker.analysis.length,0);assertEquals(worker.boundary.length,0);
  assertEquals(await edgeHash(candidateWorker.cutout),await edgeHash(candidate.cutout));assertEquals(await edgeHash(candidateWorker.mask),await edgeHash(candidate.mask));assertEquals(await edgeHash(candidateWorker.fullMask),await edgeHash(candidate.fullMask));assertEquals(candidateWorker.white.length,0);
  const baselineHash=await edgeHash(baseline.cutout),candidateHash=await edgeHash(candidate.cutout);
  assertEquals(baselineHash,await edgeHash(frozen.cutout));assertEquals(await edgeHash(baseline.white),await edgeHash(frozen.white));assertNotEquals(candidateHash,baselineHash);
  assertEquals(await edgeHash(bytes),sourceHash);assertEquals(candidate.metrics.sourceUnchanged,true);assertEquals(candidate.metrics.sourceMaskExact,true);assert(Object.values(candidate.metrics.checks).every(v=>v===true));
  const original=decodeEdgeRaster(bytes),cut=decodeEdgeRaster(candidate.cutout),b=candidate.metrics.sourceBounds,raw=Math.max(b.right-b.left,b.bottom-b.top)+48,scale=Math.min(1,512/raw),ox=raw/2-(b.left+b.right)/2,oy=raw/2-(b.top+b.bottom)/2;
  for(let y=0;y<cut.height;y++)for(let x=0;x<cut.width;x++){const i=(y*cut.width+x)*4;if(!cut.data[i+3])continue;const sx=Math.round(x/scale-ox),sy=Math.round(y/scale-oy);assertEquals(Array.from(cut.data.subarray(i,i+3)),Array.from(original.data.subarray((sy*original.width+sx)*4,(sy*original.width+sx)*4+3)));}
  const after=await processEdgeRaster(bytes,'quad-2.0.2-production');assertEquals(await edgeHash(after.cutout),await edgeHash(frozen.cutout));
  for(const [name,data] of Object.entries({baseline:baseline.cutout,candidate:candidate.cutout,mask:candidate.mask,analysis:candidate.analysis,boundary:candidate.boundary}))await Deno.writeFile(`edge-evidence/parameters/${face}-${name}.png`,data);
  await Deno.writeTextFile(`edge-evidence/parameters/${face}-evidence.json`,JSON.stringify({fixture:`flint-1813-${face}.jpeg`,sourceHash,baselineHash,candidateHash,changedParameter:{key:'padding',before:16,after:24},originalRgbPreserved:true,productionUnchanged:true,metrics:candidate.metrics,meaning:'Executed local photographic regression; not installed-device or 16-face acceptance'},null,2));
 }
});
