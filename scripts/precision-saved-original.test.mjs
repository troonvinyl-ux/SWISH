import test from 'node:test';
import assert from 'node:assert/strict';
import {savedPrecisionOriginal} from '../supabase/functions/_shared/swishPrecisionSavedOriginal.ts';
const user='10000000-0000-4000-8000-000000000000',tenant='20000000-0000-4000-8000-000000000000',itemId='30000000-0000-4000-8000-000000000000';
const root='https://example.invalid/storage/v1/object/public/item-images/',originalUri=root+itemId+'/originals/front.png';
const bytes=Uint8Array.from([137,80,78,71,13,10,26,10,1,2,3]);
const sourceHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
function mock({row={id:itemId,tenant_id:tenant,specialist_id:'coins',media:[originalUri]},niche='coins',data=bytes}={}){
 let reads=0,filters=[];
 const q={select:()=>q,eq:(k,v)=>{filters.push([k,v]);return q;},maybeSingle:async()=>({data:row,error:null})};
 const ctx={user:{id:user},userClient:{from:(name)=>{assert.equal(name,'items');return q;},rpc:async()=>({data:niche,error:null})},admin:{storage:{from:(bucket)=>{assert.equal(bucket,'item-images');return {getPublicUrl:path=>({data:{publicUrl:root+path}}),download:async()=>{reads++;return {data:new Blob([data]),error:null};}};}}}};
 return {ctx,reads:()=>reads,filters};
}
test('verified existing coin derives user/tenant/hash archive path without browser storage upload',async()=>{
 const m=mock(),out=await savedPrecisionOriginal(m.ctx,tenant,{itemId,originalUri,sourceHash});
 assert.equal(out.originalPath,user+'/'+tenant+'/'+sourceHash+'.png');assert.equal(out.contentType,'image/png');assert.deepEqual(out.bytes,bytes);assert.equal(m.reads(),1);assert.deepEqual(m.filters,[['id',itemId],['tenant_id',tenant]]);
});
test('foreign tenant, unlinked URL, another specialist, external host and path are denied before download',async()=>{
 for(const [options,uri] of [[{row:null},originalUri],[{row:{id:itemId,tenant_id:user,specialist_id:'coins',media:[originalUri]}},originalUri],[{},root+itemId+'/other.png'],[{niche:'cards'},originalUri],[{row:{id:itemId,tenant_id:tenant,specialist_id:'coins',media:[originalUri.replace('example.invalid','evil.invalid')]}},originalUri.replace('example.invalid','evil.invalid')],[{row:{id:itemId,tenant_id:tenant,specialist_id:'coins',media:[root+'other/file.png']}},root+'other/file.png']]){
  const m=mock(options);await assert.rejects(savedPrecisionOriginal(m.ctx,tenant,{itemId,originalUri:uri,sourceHash}));assert.equal(m.reads(),0);
 }
});
test('changed source and unsupported bytes cannot become a correction archive',async()=>{
 await assert.rejects(savedPrecisionOriginal(mock().ctx,tenant,{itemId,originalUri,sourceHash:'0'.repeat(64)}),/changed/);
 await assert.rejects(savedPrecisionOriginal(mock({data:Uint8Array.of(1,2,3)}).ctx,tenant,{itemId,originalUri,sourceHash}),/JPEG or PNG/);
});
