import {availableListingPhotos,selectedListingPhotos,processedListingPhotoIssue,preferredListingPhotos,SMART_STUDIO_VERSION,EDGE_PRESENTATION_VERSION,type StudioResult} from '../functions/_shared/smartStudio.ts';
import {verifySelectedCoinPhotoProof} from '../functions/_shared/listingCoinPhotoProof.ts';
import {verifyNumisEdgeMarketplacePhoto} from '../functions/_shared/numisEdgeListingVerification.ts';
const eq=(actual:unknown,expected:unknown)=>{if(JSON.stringify(actual)!==JSON.stringify(expected))throw new Error(JSON.stringify({actual,expected}));};
const hash=async(bytes:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes))),v=>v.toString(16).padStart(2,'0')).join('');
const base='https://example.test/storage/v1/object/public/item-images/',original=base+'item/originals/front.jpg',packet=base+'item/originals/packet.jpg',key='b'.repeat(64),build='c'.repeat(64),root='tenant/studio/user/coins/edge/'+key+'/',checks={sourceUnchanged:true,foregroundPresent:true,transparencyPresent:true,closeCrop:true};
const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII='),c=>c.charCodeAt(0)),source=new Uint8Array([255,216,1,2,3]);
const entry:StudioResult={version:SMART_STUDIO_VERSION,status:'review',approved:false,originalUri:original,transparentUri:base+root+'transparent.png',enhancedUri:base+root+'presentation.png',maskUri:base+root+'mask.png',sourceHash:await hash(source),engineVersion:'production',engineBuildHash:build,runId:'run',cacheKey:key,variants:{transparentPng:base+root+'transparent.png',whitePng:base+root+'presentation.png'},confidence:0,warnings:['Inspect rim'],quality:{method:'pixelhoover',presentationVersion:EDGE_PRESENTATION_VERSION,sourcePixelsOnly:true,checks,completeness:'',boundary:'',detailCheck:'',background:''}};
const attrs={_smart_studio_images:{front:entry},_rapid_photo_roles:[{role:'evidence',original:packet}]};
const media=[original,packet];
Deno.test('Ready and review candidates selectable; originals and private evidence preserved',()=>{
 for(const status of ['ready','review'] as const){const a={...attrs,_smart_studio_images:{front:{...entry,status}}};eq(availableListingPhotos(media,a),[original,entry.enhancedUri,entry.transparentUri]);eq(processedListingPhotoIssue(media,a,[entry.transparentUri!]),null);eq(preferredListingPhotos(media,a),[original]);}
 const before=JSON.stringify(attrs);const selected=[entry.transparentUri!,entry.enhancedUri!];eq(selectedListingPhotos(media,{...attrs,ebay_listing_media:selected}),selected);eq(JSON.stringify(attrs),before);
 eq(!!processedListingPhotoIssue(media,attrs,[packet]),true);eq(!!processedListingPhotoIssue(media,attrs,[entry.maskUri!]),true);
});
Deno.test('Technical failures and unrelated sources cannot be overridden',()=>{
 for(const bad of [{...entry,runId:undefined},{...entry,restored:true},{...entry,originalUri:packet},{...entry,quality:{...entry.quality,checks:{...checks,foregroundPresent:false}}}])eq(availableListingPhotos(media,{...attrs,_smart_studio_images:{front:bad}}),[original]);
});
Deno.test('Manual corrected transparent and white variants remain available',()=>{
 const manual={...entry,status:'ready',approved:true,manualVerified:true,correctionId:'correction',quality:{...entry.quality,method:'manual-outline',presentationVersion:'precision-presentation-v1'}};
 eq(availableListingPhotos(media,{...attrs,_smart_studio_images:{front:manual}}),[original,entry.enhancedUri,entry.transparentUri]);
});
Deno.test('eBay provenance verifies both variants, rejects forged run, missing bytes, wrong source and tenant',async()=>{
 const run={tenant_id:'tenant',user_id:'user',version_id:'production',outcome:'ready',original_sha256:entry.sourceHash,cutout_path:'item-images/'+root+'transparent.png',white_path:'item-images/'+root+'presentation.png',output_sha256:await hash(bytes),metrics:{engineBuildHash:build,checks},photo_id:'photo'};
 const data:Record<string,Uint8Array>={'item/originals/front.jpg':source,[root+'transparent.png']:bytes,[root+'presentation.png']:bytes};
 const db={from:(table:string)=>{const filters:Record<string,string>={};const query={select:()=>query,eq:(k:string,v:string)=>{filters[k]=v;return query;},maybeSingle:async()=>({data:filters.tenant_id!=='tenant'?null:table==='swish_edge_runs'&&filters.id==='run'?run:table==='swish_edge_photos'&&filters.id==='photo'?{tenant_id:'tenant',user_id:'user',source_sha256:entry.sourceHash}:null})};return query;},storage:{from:()=>({getPublicUrl:(p:string)=>({data:{publicUrl:base+p}}),download:async(p:string)=>({data:data[p]?new Blob([new Uint8Array(data[p])]):null,error:data[p]?null:'missing'})})}};
 const verify=(e:StudioResult,u:string,t='tenant')=>verifyNumisEdgeMarketplacePhoto(db,e,u,'item',t,media);
 eq(await verify(entry,entry.transparentUri!),true);eq(await verify(entry,entry.enhancedUri!),true);
 eq(await verify({...entry,runId:'forged'},entry.transparentUri!),false);eq(await verify(entry,entry.enhancedUri!,'another'),false);eq(await verify(entry,entry.maskUri!),false);
 delete data[root+'presentation.png'];eq(await verify(entry,entry.enhancedUri!),false);
 data['item/originals/front.jpg']=bytes;eq(await verify(entry,entry.transparentUri!),false);
});

Deno.test('marketplace proof tries every linked candidate instead of preferring stale first metadata',async()=>{
 const stale={...entry,runId:'stale'},foreign={...entry,runId:'foreign',originalUri:base+'other/one.jpg'};
 const calls:string[]=[];
 const check=async(e:StudioResult)=>{calls.push(String(e.runId));return e.runId===entry.runId;};
 for(const uri of [entry.transparentUri!,entry.enhancedUri!]){
  calls.length=0;
  eq(await verifySelectedCoinPhotoProof([foreign,stale,entry],uri,media,'coins',check,async()=>false),true);
  eq(calls,['stale','run']);
  eq(await verifySelectedCoinPhotoProof([foreign,stale],uri,media,'coins',check,async()=>false),false);
  eq(await verifySelectedCoinPhotoProof([entry],uri,media,'cards',check,async()=>false),false);
 }
 const manual={...entry,status:'ready' as const,approved:true,manualVerified:true,correctionId:'correction',quality:{...entry.quality,method:'manual-outline' as const,presentationVersion:'precision-presentation-v1'}};
 eq(await verifySelectedCoinPhotoProof([manual],manual.enhancedUri!,media,'coins',async()=>false,async e=>e.correctionId==='correction'),true);
 eq(await verifySelectedCoinPhotoProof([manual],manual.transparentUri!,media,'coins',async()=>false,async()=>false),false);
});
