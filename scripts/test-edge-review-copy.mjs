import test from 'node:test';
import assert from 'node:assert/strict';
import {canUseArchivedOriginal} from '../supabase/functions/_shared/swishEdgeInput.ts';
import {decodeReviewCopy,reviewCopyPath,sameReviewInput} from '../supabase/functions/_shared/swishEdgeReviewInput.ts';
const header=(w,h)=>Uint8Array.from([255,216,255,192,0,17,8,h>>8,h&255,w>>8,w&255,3,1,17,0,2,17,0,3,17,0,255,217,0]);
const data=b=>'data:image/jpeg;base64,'+Buffer.from(b).toString('base64');
test('12MP camera input cannot enter the bounded decoder, 1440px copy can',()=>{
 const original=header(4032,3024),before=original.slice();
 const copy=header(1440,1080);
 assert.equal(canUseArchivedOriginal(original),false);
 assert.equal(canUseArchivedOriginal(copy),true);
 assert.throws(()=>decodeReviewCopy(data(original)),/3 megapixels/);
 assert.deepEqual(decodeReviewCopy(data(copy)),copy);
 assert.deepEqual(original,before);
});
test('wrong format and invalid data do not enter the decoder',()=>{
 assert.throws(()=>decodeReviewCopy('data:image/png;base64,AAAA'),/JPEG/);
 assert.throws(()=>decodeReviewCopy('data:image/jpeg;base64,AAAA'),/orientation-normalized/);
});
test('copy paths scoped to the owner and specific photo, inputs cannot be mixed',()=>{
 const owner='00000000-0000-0000-0000-000000000001',photo='00000000-0000-0000-0000-000000000002',original='a'.repeat(64),copy='b'.repeat(64);
 assert.equal(reviewCopyPath(owner,photo,copy),owner+'/review-input/'+photo+'/'+copy+'.jpg');
 assert.throws(()=>reviewCopyPath(owner,photo,'../other'));
 assert.equal(sameReviewInput(copy,copy,original),true);
 assert.equal(sameReviewInput(copy,undefined,original),false);
 assert.equal(sameReviewInput(undefined,original,original),true);
});
