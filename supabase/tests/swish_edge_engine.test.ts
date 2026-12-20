import {assertEquals,assertRejects,assert} from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {processEdgeRaster,EDGE_PRESENTATION,decodeEdgeRaster,edgeHash,edgeBuildHashes,whitePresentation} from '../functions/_shared/swishEdgeEngine.ts';
// The CI materialized graph is required; this is a real codec/core execution, not a mocked engine.
Deno.test('pinned source produces identical baseline clone on the actual Flint photographs',async()=>{
 const hashes=edgeBuildHashes();assert(/^[a-f0-9]{64}$/.test(hashes['quad-2.0.2-production']??''),'A genuine materialized core is required');assertEquals(hashes['quad-2.0.2-production'],hashes['evolution-2.0.2-baseline']);
 for(const name of ['flint-1813-obverse.jpeg','flint-1813-reverse.jpeg']){
  const original=await Deno.readFile(`test-lab/studio/${name}`),before=await edgeHash(original),out=await processEdgeRaster(original,'quad-2.0.2-production'),clone=await processEdgeRaster(original,'evolution-2.0.2-baseline');
  assertEquals(await edgeHash(out.cutout),await edgeHash(clone.cutout));assertEquals(await edgeHash(original),before);assertEquals(out.metrics.checks.sourceUnchanged,true);assertEquals(out.metrics.checks.transparencyPresent,true);
  const png=decodeEdgeRaster(out.cutout);assertEquals(png.width,png.height);const white=decodeEdgeRaster(out.white);assertEquals(white.width,1200);assertEquals(white.height,1200);
  await Deno.mkdir('edge-evidence',{recursive:true});await Deno.writeFile(`edge-evidence/${name}-transparent.png`,out.cutout);await Deno.writeFile(`edge-evidence/${name}-white.png`,out.white);await Deno.writeFile(`edge-evidence/${name}-mask.png`,out.mask);await Deno.writeTextFile(`edge-evidence/${name}-metrics.json`,JSON.stringify({presentation:EDGE_PRESENTATION,originalSha256:before,...out.metrics},null,2));
 }
});
Deno.test('white presentation remains opaque for soft alpha edges',()=>{
 const data=new Uint8ClampedArray(16);data.set([120,60,30,128],0);data.set([120,60,30,255],4);data.set([0,0,0,0],8);data.set([120,60,30,255],12);
 const white=whitePresentation({width:2,height:2,data});assertEquals(white.width,1200);for(let p=3;p<white.data.length;p+=4)assertEquals(white.data[p],255);assert(white.data.some((value,index)=>index%4===0&&value<255));
});
Deno.test('unknown and malformed images fail closed',async()=>{await assertRejects(()=>processEdgeRaster(new Uint8Array([1,2,3]),'quad-2.0.2-production'));await assertRejects(()=>processEdgeRaster(new Uint8Array([1,2,3]),'unreviewed-engine'));});
