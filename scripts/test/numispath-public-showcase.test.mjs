import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {signSelection,validatedSelection,buyerPhotos,shopPhotoChoices,canBuy,publicCoin,showcaseOwner,showcaseCatalogue} from '../../supabase/functions/_shared/numispathShowcase.ts';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),secret='disposable-test-signing-key';
const tenant=id(1),itemId=id(2),listingId=id(3),owner=id(4);
const image='https://i.ebayimg.com/images/g/coin.jpg',packet='https://iwgaqieyoahmcjfziwga.backend.onspace.ai/storage/v1/object/public/item-images/packet/example.png';
const original={id:itemId,tenant_id:tenant,updated_at:'2027-01-01T00:00:00Z',quantity:1,attributes:{ebay_listing_media:[image,packet],private_field:'keep',_rapid_photo_roles:[{role:'evidence',original:packet}]},media:[image,packet],canonical_title:'Roman silver',sku:'private',acquired_cost:1};
const listing={id:listingId,tenant_id:tenant,item_id:itemId,marketplace_id:'ebay',status:'active',ended_at:null,external_listing_id:'123456789012',publish_claim_id:null,title:'Roman silver coin',description:'Buyer description',price:495};
const canonical={item_id:itemId,tenant_id:tenant,niche_id:'coins',inventory_tab:'live',quantity:1};
const selection={id:id(5),mode:'premium',listingId,ownerId:owner,selectedAt:'2027-01-01T00:01:00Z'};
const body={tenantId:tenant,itemId,listingId,action:'numispath_showcase_set',mode:'premium'};
function fixture(){
 const tables={items:[structuredClone(original)],listings:[structuredClone(listing)],swish_inventory_canonical_rows:[structuredClone(canonical)],swish_inventory_listing_rows:[structuredClone(listing)],tenant_memberships:[{id:id(6),tenant_id:tenant,user_id:owner}]};
 const db={tables,owner:true,conflict:false,updates:[],rpc:async(name,args)=>({data:name==='swish_is_platform_owner'?db.owner:name==='swish_owner_for_user'?args.p_user_id===owner:false,error:null}),from(name){
  const filters=[];let update=null,single=false,limit=Infinity;
  const q={select:()=>q,eq:(key,value)=>{filters.push(r=>key.includes('->')?value===key.split('->').reduce((v,k)=>v?.[k.replace(/^>/,'')],r):key==='attributes'?JSON.stringify(r[key])===value:r[key]===value);return q},is:(key,value)=>q.eq(key,value),in:(key,values)=>{filters.push(r=>values.includes(key.includes('->')?key.split('->').reduce((v,k)=>v?.[k.replace(/^>/,'')],r):r[key]));return q},gt:(key,v)=>{filters.push(r=>r[key]>v);return q},order:()=>q,limit:n=>{limit=n;return q},maybeSingle:()=>{single=true;return q},update:value=>{update=value;return q},then(resolve,reject){
   try{let rows=tables[name].filter(r=>filters.every(f=>f(r))).slice(0,limit);
    if(update){db.updates.push({name,update});if(db.conflict)rows=[];else rows.forEach(r=>Object.assign(r,structuredClone(update)));}
    resolve({data:structuredClone(single?rows[0]??null:rows),error:null});
   }catch(e){reject(e)}
  }};return q;
 }};return db;
}
test('only owner-selected signed metadata can be published; copying or changing it fails',async()=>{
 const signed=await signSelection(original,selection,secret);
 const item={...original,attributes:{...original.attributes,_numispath_showcase:signed}};
 assert.deepEqual(await validatedSelection(item,secret),signed);
 assert.equal(await validatedSelection({...item,id:id(100)},secret),null);
 assert.equal(await validatedSelection({...item,attributes:{...item.attributes,_numispath_showcase:{...signed,mode:'display'}}},secret),null);
 assert.equal(await validatedSelection(item,'wrong-key'),null);
});
test('only existing item metadata is written; ownership, membership, stale edits and visibility are checked',async()=>{
 const db=fixture();db.owner=false;
 await assert.rejects(showcaseOwner(db,db,owner,body,secret),/Verified owner/);assert.equal(db.updates.length,0);
 db.owner=true;await assert.rejects(showcaseOwner(db,db,id(90),body,secret),/private owner inventory/);
 const state=await showcaseOwner(db,db,owner,{...body,action:'numispath_showcase_get'},secret);assert.equal(state.mode,'hidden');assert.equal(state.sameListing,true);assert.equal(state.canBuy,true);assert.deepEqual(state.photos,[]);assert.equal(state.photoChoices.length,1);
 db.conflict=true;await assert.rejects(showcaseOwner(db,db,owner,body,secret),/Coin changed/);db.conflict=false;
 assert.equal((await showcaseOwner(db,db,owner,body,secret)).mode,'premium');
 db.tables.tenant_memberships.push({id:id(10),tenant_id:tenant,user_id:id(11)});
 assert.deepEqual(await showcaseCatalogue(db,{},secret),[]);
 await assert.rejects(showcaseOwner(db,db,owner,body,secret),/private owner inventory/);
 db.tables.tenant_memberships.pop();
 assert.equal(db.tables.items[0].attributes.private_field,'keep');
 assert.equal(db.updates.at(-1).name,'items');assert.deepEqual(Object.keys(db.updates.at(-1).update),['attributes']);
 assert.deepEqual(db.tables.listings[0],listing);
 const catalogue=await showcaseCatalogue(db,{},secret);assert.equal(catalogue.length,1);assert.equal(catalogue[0].price,495);assert.equal(catalogue[0].ebayItemNumber,'123456789012');assert.deepEqual(catalogue[0].photos,[image]);assert.equal(catalogue[0].sku,undefined);assert.equal(catalogue[0].attributes,undefined);
 assert.equal((await showcaseCatalogue(db,{id:catalogue[0].id},secret)).length,1);
 db.tables.swish_inventory_canonical_rows[0].inventory_tab='sold';assert.deepEqual(await showcaseCatalogue(db,{},secret),[]);
 db.tables.swish_inventory_canonical_rows[0].inventory_tab='live';db.tables.listings[0].status='ended';assert.deepEqual(await showcaseCatalogue(db,{},secret),[]);
 assert.equal((await showcaseOwner(db,db,owner,{...body,mode:'display'},secret)).mode,'display');
 const display=(await showcaseCatalogue(db,{},secret))[0];assert.equal(display.price,null);assert.equal(display.ebayItemNumber,null);
 assert.equal((await showcaseOwner(db,db,owner,{...body,mode:'hidden'},secret)).mode,'hidden');assert.deepEqual(await showcaseCatalogue(db,{},secret),[]);
});
test('invalid/duplicate live eBay listing or packet photos cannot leak',async()=>{
 assert.equal(canBuy(original,canonical,listing,[listing],[listing]),true);
 assert.equal(canBuy(original,canonical,listing,[],[listing]),false);
 assert.equal(canBuy(original,canonical,listing,[listing],[listing,{...listing,id:id(9),external_listing_id:'999999999999'}]),false);
 assert.deepEqual(buyerPhotos(original),[image]);assert.equal(publicCoin(original,listing,{...selection,mode:'display'}).price,null);
});
test('public handler precedes JWT gate; owner actions occur only after verified JWT',()=>{
 const gateway=readFileSync(new URL('../../supabase/functions/swish-commerce/index.ts',import.meta.url),'utf8');
 assert.ok(gateway.indexOf("body.action==='numispath_catalogue'")<gateway.indexOf('client.auth.getUser'));
 assert.ok(gateway.indexOf("body.action==='numispath_showcase_get'")>gateway.indexOf('client.auth.getUser'));
});

test('shop-only cutouts use saved faces, reject masks/private evidence and do not modify eBay photos',async()=>{
 const db=fixture(),item=db.tables.items[0],root='https://iwgaqieyoahmcjfziwga.backend.onspace.ai/storage/v1/object/public/item-images/'+tenant+'/';
 const front=root+'front.jpg',back=root+'back.jpg',cut=root+'studio/user/coins/edge/front/transparent.png',white=root+'studio/user/coins/edge/front/presentation.png',mask=root+'studio/user/coins/edge/front/mask.png',reverse=root+'studio/user/coins/precision/back/transparent.png',privateCut=root+'studio/user/coins/edge/packet/transparent.png';
 item.media=[front,back,packet];
 item.attributes={...item.attributes,ebay_listing_media:[front,back],_rapid_photo_roles:[{role:'obverse',original:front},{role:'reverse',original:back},{role:'evidence',original:packet}],_smart_studio_images:{front:{originalUri:front,status:'review',transparentUri:cut,enhancedUri:white,maskUri:mask},back:{originalUri:back,status:'ready',transparentUri:reverse},packet:{originalUri:packet,status:'ready',transparentUri:privateCut}}};
 const groups=shopPhotoChoices(item);
 assert.deepEqual(groups.map(g=>g.options.map(o=>o.url)),[[front,cut,white],[back,reverse]]);
 for(const photos of [[mask,reverse],[privateCut,reverse],[reverse,cut],[cut,cut],['https://i.ebayimg.com/images/unrelated.png',reverse]])await assert.rejects(showcaseOwner(db,db,owner,{...body,photos},secret),/Choose saved photographs/);
 await showcaseOwner(db,db,owner,{...body,photos:[cut,reverse]},secret);
 assert.deepEqual((await showcaseCatalogue(db,{},secret))[0].photos,[cut,reverse]);
 assert.deepEqual(item.attributes.ebay_listing_media,[front,back]);
 assert.deepEqual(db.tables.listings[0],listing);
 const signed=item.attributes._numispath_showcase;
 assert.equal(await validatedSelection({...item,attributes:{...item.attributes,_numispath_showcase:{...signed,photos:[white,reverse]}}},secret),null);
 delete item.attributes._smart_studio_images.front;
 assert.deepEqual((await showcaseCatalogue(db,{},secret))[0].photos,[front,back]);
});
