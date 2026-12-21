import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {verifyVendor,prepareSwishEdge,edgeCandidates} from './prepare-swish-edge.mjs';
test('all twenty vendor files match pinned Git blob checksums',()=>{const r=verifyVendor();assert.equal(r.files.size,20);});
test('isolated compilation graph has identical production/experimental baseline',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'swish-edge-'));
 try{fs.cpSync('docs/vendor',path.join(root,'docs/vendor'),{recursive:true});fs.cpSync('supabase/functions',path.join(root,'supabase/functions'),{recursive:true});const out=prepareSwishEdge(root),e=JSON.parse(fs.readFileSync(path.join(out,'engine-build-evidence.json')));assert.equal(e.frozenHashes['quad-2.0.2-production'],e.frozenHashes['evolution-2.0.2-baseline']);
 assert.ok(fs.readFileSync(path.join(out,'supabase/functions/_shared/pixelHoover/evolution-2.0.2-baseline/src/lib/pixelhoover/removeCoinBackground.ts'),'utf8').includes("ep('smoothnessPenalty',2.8)"));assert.notEqual(e.hashes['evolution-2.0.2-smooth-3.2'],e.hashes['quad-2.0.2-production']);assert.notEqual(e.hashes['evolution-2.0.2-taper-12'],e.hashes['quad-2.0.2-production']);assert.ok(fs.readFileSync(path.join(out,'supabase/functions/_shared/swishEdgeEngine.ts'),'utf8').includes("import * as compiledRegistry from './pixelHooverRegistry.generated.ts'"));assert.equal(edgeCandidates.length,4);}finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('vendor corruption fails before materialization',()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'swish-edge-corrupt-'));try{fs.cpSync('docs/vendor',path.join(root,'docs/vendor'),{recursive:true});fs.appendFileSync(path.join(root,'docs/vendor/pixel-hoover-2.0.2/src/lib/pixelhoover/studio.ts.txt'),'\n');assert.throws(()=>verifyVendor(root),/checksum/);assert.ok(!fs.existsSync(path.join(root,'.swish-build/edge')));}finally{fs.rmSync(root,{recursive:true,force:true});}});
