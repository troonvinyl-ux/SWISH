import test from 'node:test';
import assert from 'node:assert/strict';
import {percentile,summarizeProof} from './contract.ts';
const row={id:'x',name:'test contract only',sourceUri:'file://photo',engine:'onnx-u2netp',decision:'unreviewed',error:'',notes:'',wallMs:10,result:{cached:false,timings:{totalMs:10},sourceHash:'abc',originalHashAfter:'abc'}};
test('empty and interpolated percentiles',()=>{assert.equal(percentile([],0.5),null);assert.equal(percentile([10,20,30],0.95),29)});
test('generated file is not visual acceptance',()=>{const out=summarizeProof([row])[2];assert.equal(out.usableRate,null);assert.equal(out.accepted,false);assert.equal(out.automaticOutputs,1)});
test('cached results excluded from timing',()=>{const out=summarizeProof([{...row,decision:'usable',result:{...row.result,cached:true}}])[2];assert.equal(out.medianMs,null);assert.equal(out.measuredUncached,0)});
test('duplicate original hash is one distinct source',()=>{assert.equal(summarizeProof([row,{...row,id:'y'}])[2].uniqueSourcePhotos,1)});
