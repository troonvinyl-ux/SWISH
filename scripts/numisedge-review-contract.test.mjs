import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const ui=readFileSync(new URL('../components/feature/EdgeParameterPanel.tsx',import.meta.url),'utf8');
test('review defaults to original, transparent output and final mask; diagnostic colours opt in',()=>{
 const layers=ui.match(/const layers=\[(.*?)\];/)?.[1];
 assert(layers);
 assert.deepEqual([...layers.matchAll(/key:'([^']+)'/g)].map(m=>m[1]),['original','transparent','mask','boundary']);
 assert.match(ui,/\[showDetectorChannels,setShowDetectorChannels\]=useState\(false\)/);
 assert.match(ui,/data=\{showDetectorChannels\?\[\.\.\.layers,diagnosticLayer\]:layers\}/);
 assert.match(ui,/onPress=\{\(\)=>setShowDetectorChannels\(v=>!v\)\}/);
});
test('diagnostic is explicitly distinct from numerical channels and final refined cutout',()=>{
 assert.match(ui,/coloured PNG is not fed back into segmentation/);
 assert.match(ui,/underlying numerical channels/);
 assert.match(ui,/Baseline detector boundaries are intermediate estimates and may differ from the final refined cutout/);
});
