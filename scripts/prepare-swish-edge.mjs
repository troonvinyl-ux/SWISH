#!/usr/bin/env node
// Build-time only. No eval, remote source imports, secrets or runtime code generation.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {instrumentExperimental} from './instrument-swish-edge.mjs';
export const edgeCandidates = [
 {id:'quad-2.0.2-production',patches:[]},
 {id:'evolution-2.0.2-baseline',patches:[]},
 {id:'evolution-2.0.2-smooth-3.2',patches:[{file:'src/lib/pixelhoover/removeCoinBackground.ts',before:'smoothnessPenalty=2.8',after:'smoothnessPenalty=3.2'}]},
 {id:'evolution-2.0.2-taper-12',patches:[{file:'src/lib/pixelhoover/removeCoinBackground.ts',before:'applyShadowPlateauCorrection(bridgedRadii,plateauCandidates,10)',after:'applyShadowPlateauCorrection(bridgedRadii,plateauCandidates,12)'}]},
];
export function verifyVendor(root=process.cwd()) {
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'docs/vendor/pixel-hoover-2.0.2/SOURCE-MANIFEST.json'),'utf8'));
 if(manifest.revision!=='aec502d36ba3acda07e5cc2975c4291d2ee86f20'||manifest.files.length!==20)throw new Error('Pinned source manifest differs.');
 const files=new Map();
 for(const row of manifest.files){
  if(!row.original_path.startsWith('src/')||row.original_path.includes('..')||row.staged_path!==`docs/vendor/pixel-hoover-2.0.2/${row.original_path}.txt`)throw new Error('Unsafe vendor path');
  const bytes=fs.readFileSync(path.join(root,row.staged_path));
  const blob=crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex');
  if(bytes.length!==row.bytes||blob!==row.git_blob_sha1)throw new Error(`Vendor checksum mismatch: ${row.original_path}`);
  files.set(row.original_path,bytes.toString('utf8'));
 }
 return {manifest,files};
}
// OnSpace's deployment copies direct _shared files, but its worker cannot resolve nested vendor paths.
// Flatten only module specifiers; the verified source, variant bytes and engine hashes stay unchanged.
export function flatEdgeModule(candidate,name) {
 return 'phq_'+candidate.replace(/[^a-zA-Z0-9]/g,'_')+'__'+name.replace(/\//g,'_');
}
export function flattenEdgeGraph(shared, candidates, files, committedShared) {
 const modules=new Map();
 for(const c of candidates)for(const name of files.keys()){
  const original=path.join(shared,'pixelHoover',c.id,name);
  modules.set(path.resolve(original),flatEdgeModule(c.id,name));
 }
 for(const [original,flat] of modules){
  const before=fs.readFileSync(original,'utf8');
  const source=before.replace(/(\bfrom\s*|\bimport\s*)(['"])(\.[^'"]+)\2/g,(all,lead,q,dep)=>{
   const resolved=path.resolve(path.dirname(original),dep);
   const target=modules.get(resolved);
   if(target)return lead+q+'./'+target+q;
   if(path.dirname(resolved)===path.resolve(shared)&&fs.existsSync(resolved))return lead+q+'./'+path.basename(resolved)+q;
   throw new Error('Unresolved flattened engine dependency: '+dep+' in '+original);
  });
  const result=path.join(shared,flat);
  if(committedShared&&!fs.readFileSync(path.join(committedShared,flat)).equals(Buffer.from(source)))throw new Error('Committed flattened engine differs from verified source: '+flat);
  fs.writeFileSync(result,source);
 }
}
// Production overlay: apply the same inward-only refinement to every
// compiled production-selectable variant, without altering pinned vendor bytes.
function applyDualRim(source) {
 const patches=[
  ['const {originalPolygon:fullPolygon,originalCentroid}=fence;', 'const {originalCentroid}=fence;\n const proposed=refineDualRim(original,fence.originalPolygon);\n const fullPolygon=proposed!==fence.originalPolygon&&simplePolygon(proposed)?proposed:fence.originalPolygon;'],
  ['const mask=rasterizePolygon(fullPolygon,origW,origH);', 'const mask=rasterizePolygon(fullPolygon,origW,origH);\n // A refinement may only remove foreground, never introduce it.\n if(fullPolygon!==fence.originalPolygon){const before=rasterizePolygon(fence.originalPolygon,origW,origH);for(let p=0;p<mask.length;p++)mask[p]&=before[p];}']
 ];
 for(const [before,after] of patches){
  if(source.split(before).length!==2)throw new Error('Dual-rim production overlay anchor mismatch');
  source=source.replace(before,after);
 }
 return "import {refineDualRim} from '../../../../../swishEdgeDualRim.ts';\nimport {simplePolygon} from './polygon.ts';\n"+source;
}
export function prepareSwishEdge(root=process.cwd()) {
 const {manifest,files}=verifyVendor(root);
 const dualRimSource=fs.readFileSync(path.join(root,'supabase/functions/_shared/swishEdgeDualRim.ts'),'utf8');
 const out=path.join(root,'.swish-build/edge');
 if(fs.existsSync(out))throw new Error('Use a clean checkout: existing build is not overwritten.');
 fs.mkdirSync(out,{recursive:true});fs.cpSync(path.join(root,'supabase/functions'),path.join(out,'supabase/functions'),{recursive:true});
 const coreRoot=path.join(out,'supabase/functions/_shared/pixelHoover');
 const hashes={},frozenHashes={},parameterHashes={};
 for(const candidate of edgeCandidates){
  const transformed=['shared/swishEdgeDualRim.ts\0'+dualRimSource],frozen=['shared/swishEdgeDualRim.ts\0'+dualRimSource];
  for(const [name,original] of files){
   let source=original;
   for(const patch of candidate.patches.filter(p=>p.file===name)){
    if(source.split(patch.before).length!==2)throw new Error('Candidate anchor mismatch');
    source=source.replace(patch.before,patch.after);
   }
   const target=path.join(coreRoot,candidate.id,name);
   source=source.replace(/(['"])@\/([^'"]+)\1/g,(_all,quote,alias)=>{
    const dependency=`src/${alias}.ts`;if(!files.has(dependency))throw new Error(`Unstaged dependency: ${dependency}`);
    let relative=path.relative(path.dirname(target),path.join(coreRoot,candidate.id,dependency)).split(path.sep).join('/');
    if(!relative.startsWith('.'))relative='./'+relative;
    return quote+relative+quote;
   });
   if(name==='src/lib/pixelhoover/removeCoinBackground.ts')source=applyDualRim(source);
   frozen.push(name+'\0'+source);
   if(candidate.id==='evolution-2.0.2-baseline'&&name==='src/lib/pixelhoover/removeCoinBackground.ts')source=instrumentExperimental(source);
   fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,source);transformed.push(name+'\0'+source);
  }
  // Version label is NOT inserted into the frozen segmentation code.
  parameterHashes[candidate.id]=crypto.createHash('sha256').update(transformed.join('\0')).digest('hex');
  frozenHashes[candidate.id]=crypto.createHash('sha256').update(frozen.join('\0')).digest('hex');
  // The registered baseline still dispatches the frozen engine; parameter scopes are separate.
  hashes[candidate.id]=candidate.id==='evolution-2.0.2-baseline'?frozenHashes[candidate.id]:parameterHashes[candidate.id];
 }
 if(frozenHashes[edgeCandidates[0].id]!==frozenHashes[edgeCandidates[1].id])throw new Error('Baseline clone differs from production');
 const shared=path.join(out,'supabase/functions/_shared');
 flattenEdgeGraph(shared,edgeCandidates,files,path.join(root,'supabase/functions/_shared'));
 const registry=edgeCandidates.map((c,i)=>`import {prepareHooverRaster as engine${i}} from './${flatEdgeModule(c.id==='evolution-2.0.2-baseline'?'quad-2.0.2-production':c.id,'src/lib/pixelhoover/studio.ts')}';`).join('\n')+
  `\nexport const sourceRevision=${JSON.stringify(manifest.revision)};\nexport const engineHashes=${JSON.stringify(hashes)};\nexport const engines={${edgeCandidates.map((c,i)=>`${JSON.stringify(c.id)}:engine${i}`).join(',')}};\n`;
 if(fs.readFileSync(path.join(root,'supabase/functions/_shared/pixelHooverRegistry.generated.ts'),'utf8')!==registry)throw new Error('Committed flattened registry differs from verified generated registry');
 fs.writeFileSync(path.join(out,'supabase/functions/_shared/pixelHooverRegistry.generated.ts'),registry);
 const adapter=path.join(out,'supabase/functions/_shared/swishEdgeEngine.ts');
 const text=fs.readFileSync(adapter,'utf8'),anchor='// GENERATED_REGISTRY_IMPORT';
 const staticImport="import * as compiledRegistry from './pixelHooverRegistry.generated.ts';";
 if(text.split(anchor).length===2)fs.writeFileSync(adapter,text.replace(anchor,staticImport));
 else if(text.split(staticImport).length!==2)throw new Error('Registry build anchor mismatch');
 // The active deployable source graph must match the pinned reconstruction byte for byte.
 const checkedRoot=path.join(root,'supabase/functions/_shared/pixelHoover');
 if(fs.existsSync(checkedRoot)){
  for(const candidate of edgeCandidates)for(const name of files.keys()){
   const rel=path.join(candidate.id,name);
   if(!fs.readFileSync(path.join(checkedRoot,rel)).equals(fs.readFileSync(path.join(coreRoot,rel))))throw new Error('Committed engine differs from verified source: '+rel);
  }
  // Baseline instrumentation is verified above. The generated registry is emitted in the build artifact.
 }
 fs.writeFileSync(path.join(out,'engine-build-evidence.json'),JSON.stringify({sourceRevision:manifest.revision,vendorFiles:20,hashes,frozenHashes,parameterHashes,baselineCloneIdentical:true,photographicAcceptance:'NOT EXECUTED'},null,2));
 return out;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(prepareSwishEdge());
