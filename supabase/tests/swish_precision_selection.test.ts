import {encode} from 'npm:fast-png@6.2.0';
import {edgeHash,decodeEdgeRaster} from '../functions/_shared/swishEdgeEngine.ts';
import {renderOutline,PRECISION_REVISION} from '../functions/_shared/swishPrecisionGeometry.ts';
import {attachPrecisionCorrection,consentPrecision,existingPrecisionCorrection,reviewPrecision,verifyPrecisionMarketplacePhoto} from '../functions/_shared/swishPrecisionSelection.ts';
const assert=(ok:unknown,msg:string)=>{if(!ok)throw new Error(msg);};
const user=crypto.randomUUID(),tenant=crypto.randomUUID(),itemId=crypto.randomUUID(),photoId=crypto.randomUUID(),correctionId=crypto.randomUUID();
const url=(path:string)=>'https://test.invalid/storage/v1/object/public/item-images/'+path;
const originalPath=user+'/'+tenant+'/source.png',itemPath=itemId+'/one.png',originalUri=url(itemPath),cutoutPath=user+'/precision/'+tenant+'/'+photoId+'/cutout.png';
Deno.test('human selection persists separate verified artifacts; consent, owner review and withdrawal are independent',async()=>{
 const data=new Uint8ClampedArray(80*80*4).fill(255),bytes=encode({width:80,height:80,data,channels:4,depth:8}),sourceHash=await edgeHash(bytes),points=[{x:.2,y:.2},{x:.8,y:.2},{x:.8,y:.8},{x:.2,y:.8}],rendered=renderOutline(decodeEdgeRaster(bytes),points),png=encode({...rendered.cutout,channels:4,depth:8});
 const photo={id:photoId,user_id:user,tenant_id:tenant,source_sha256:sourceHash,original_path:originalPath};
 const saved={id:correctionId,action:'precision_outline_saved_v1',actor_id:user,after_state:{revision:PRECISION_REVISION,photoId,tenantId:tenant,sourceHash,inputHash:sourceHash,inputMode:'archived-original',inputBucket:'swish-edge-originals',inputPath:originalPath,cutoutPath,cutoutHash:await edgeHash(png),humanConfirmed:true,points}};
 const item={id:itemId,tenant_id:tenant,specialist_id:'coins',media:[originalUri],attributes:{note:'keep me'},updated_at:'version'};
 const tables:Record<string,any[]>={items:[item],swish_edge_events:[saved],swish_edge_photos:[photo],swish_edge_learning_samples:[],swish_edge_fixture_images:[]};
 const files=new Map<string,Uint8Array>([['swish-edge-originals/'+originalPath,bytes],['item-images/'+itemPath,bytes],['swish-edge-experiments/'+cutoutPath,png]]);
 function query(name:string){
  let filters:((r:any)=>boolean)[]=[],one=false,limit=Infinity,inserted:any,update:any;
  const q:any={select:()=>q,eq:(key:string,val:unknown)=>{filters.push(r=>key.split('.').reduce((v,k)=>v?.[k],r)===val);return q;},in:(key:string,vals:any[])=>{filters.push(r=>vals.includes(r[key]));return q;},contains:(key:string,v:any)=>{filters.push(r=>Object.entries(v).every(([k,val])=>r[key]?.[k]===val));return q;},order:()=>q,limit:(n:number)=>{limit=n;return q;},single:()=>{one=true;return q;},maybeSingle:()=>{one=true;return q;},insert:(v:any)=>{inserted={...v,id:crypto.randomUUID()};tables[name].unshift(inserted);return q;},upsert:(v:any)=>{const old=tables[name].find(r=>r.photo_id===v.photo_id);if(old){Object.assign(old,v);inserted=old;}else{inserted={...v};tables[name].push(inserted);}return q;},update:(v:any)=>{update=v;return q;},then:(resolve:any)=>{let rows=inserted?[inserted]:tables[name].filter(r=>filters.every(f=>f(r))).slice(0,limit);if(update)for(const row of rows)Object.assign(row,update);if(name==='swish_edge_learning_samples')rows=rows.map(r=>({...r,photo}));resolve({data:one?rows[0]??null:rows,error:null});}};return q;
 }
 const db={from:query,rpc:async(name:string)=>({data:name==='swish_specialist_niche'?'coins':true,error:null}),storage:{from:(bucket:string)=>({download:async(path:string)=>({data:files.has(bucket+'/'+path)?new Blob([new Uint8Array(files.get(bucket+'/'+path)!)]):null,error:null}),upload:async(path:string,b:Uint8Array)=>{files.set(bucket+'/'+path,b);return {error:null};},createSignedUrl:async(path:string)=>({data:{signedUrl:'https://private.invalid/'+path},error:null}),getPublicUrl:(path:string)=>({data:{publicUrl:url(path)}})})}};
 const ctx={admin:db,userClient:db,user:{id:user},isOwner:false};
 const body={correctionId,itemId,originalUri,confirm:true};
 const result=await attachPrecisionCorrection(ctx,tenant,body);
 assert(result.metadata.manualVerified&&result.metadata.transparentUri.endsWith('/transparent.png'),'corrected variant');
 assert(item.media.length===1&&item.media[0]===originalUri&&item.attributes.note==='keep me','original and unrelated metadata preserved');
 assert(await verifyPrecisionMarketplacePhoto(db,result.metadata,result.metadata.enhancedUri,itemId,tenant,item.media),'server proof rechecked');
 assert(!await verifyPrecisionMarketplacePhoto(db,result.metadata,result.metadata.enhancedUri,crypto.randomUUID(),tenant,item.media),'other item refused');
 assert(tables.swish_edge_learning_samples.length===0,'no implicit consent');
 const prior=await existingPrecisionCorrection(ctx,tenant,photo);assert(prior?.correctionId===correctionId,'saved correction reused');
 await consentPrecision(ctx,tenant,{correctionId,consented:true});const sample=tables.swish_edge_learning_samples[0];
 assert(sample.consented&&sample.precision_review_status==='pending'&&!sample.verified_at,'consent not equivalent to verification');
 let rejected=false;try{await reviewPrecision(ctx,{route:'precision_review_queue'});}catch{rejected=true;}assert(rejected,'owner gate');
 const owner={...ctx,user:{id:crypto.randomUUID()},isOwner:true};
 const q=await reviewPrecision(owner,{route:'precision_review_queue'});assert('queue' in q&&q.queue?.length===1,'consenting reference queued');
 await reviewPrecision(owner,{route:'precision_review',photoId,correctionId,verdict:'approve',silhouette:'irregular',confirm:true});assert(sample.precision_review_status==='approved'&&sample.verified_by===owner.user.id,'owner verification');
 await consentPrecision(ctx,tenant,{correctionId,consented:false});assert(!sample.consented&&!sample.verified_at,'withdrawal invalidates reference');
 assert(await verifyPrecisionMarketplacePhoto(db,result.metadata,result.metadata.enhancedUri,itemId,tenant,item.media),'withdrawal does not alter chosen photo');
 files.set('item-images/'+itemPath,new Uint8Array([1,2,3]));assert(!await verifyPrecisionMarketplacePhoto(db,result.metadata,result.metadata.enhancedUri,itemId,tenant,item.media),'modified original cannot publish');
});
