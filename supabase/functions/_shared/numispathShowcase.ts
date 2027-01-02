// Read-only NumisPath shop, backed by a single private metadata field on existing items.
// The flag is signed by the existing server-only key, since ordinary inventory editors can write attributes.
type Row=Record<string,any>;
type Mode='shop'|'premium'|'display';
type Selection={id:string;mode:Mode;listingId:string;ownerId:string;selectedAt:string;photos?:string[];signature:string};
const KEY='_numispath_showcase';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODES=['shop','premium','display'];
const row=(v:unknown):Row=>v&&typeof v==='object'&&!Array.isArray(v)?v as Row:{};
const str=(v:unknown)=>typeof v==='string'?v.trim():'';
const arr=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
const ebay=(l:Row)=>['ebay','ebay_gb'].includes(str(l.marketplace_id).toLowerCase());
const live=(l:Row)=>ebay(l)&&['active','live'].includes(str(l.status).toLowerCase())&&l.ended_at==null;
const txt=(v:unknown)=>typeof v==='string'||typeof v==='number'?String(v):null;
const bytes=(s:string)=>new TextEncoder().encode(s);
const hex=(a:ArrayBuffer)=>Array.from(new Uint8Array(a),b=>b.toString(16).padStart(2,'0')).join('');
const validPhotoList=(value:unknown):value is string[]=>Array.isArray(value)&&value.length<=2&&value.every(u=>typeof u==='string'&&u.length<=2048)&&new Set(value).size===value.length;
const signaturePayload=(item:Row,s:Omit<Selection,'signature'>)=>JSON.stringify(s.photos===undefined
 ?['numispath-showcase-v1',item.tenant_id,item.id,s.id,s.mode,s.listingId,s.ownerId,s.selectedAt]
 :['numispath-showcase-v2',item.tenant_id,item.id,s.id,s.mode,s.listingId,s.ownerId,s.selectedAt,s.photos]);
export async function signSelection(item:Row,s:Omit<Selection,'signature'>,secret:string):Promise<Selection>{
 if(!secret)throw new Error('Showcase signing is unavailable');
 const key=await crypto.subtle.importKey('raw',bytes(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return {...s,signature:hex(await crypto.subtle.sign('HMAC',key,bytes(signaturePayload(item,s))))};
}
export async function validatedSelection(item:Row,secret:string):Promise<Selection|null>{
 const s=row(row(item.attributes)[KEY]);
 if(!UUID.test(str(s.id))||!UUID.test(str(s.listingId))||!UUID.test(str(s.ownerId))||!MODES.includes(s.mode)||typeof s.selectedAt!=='string'||!Number.isFinite(Date.parse(s.selectedAt))||typeof s.signature!=='string'||! /^[0-9a-f]{64}$/.test(s.signature)||!secret||(s.photos!==undefined&&!validPhotoList(s.photos)))return null;
 const key=await crypto.subtle.importKey('raw',bytes(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 const sig=Uint8Array.from(s.signature.match(/../g)!, (v:string)=>parseInt(v,16));
 return await crypto.subtle.verify('HMAC',key,sig,bytes(signaturePayload(item,s as Selection)))?s as Selection:null;
}
function available(c:Row){return c.niche_id==='coins'&&!['sold','archived'].includes(c.inventory_tab)&&Number(c.quantity)>0;}
export function canBuy(item:Row,c:Row,listing:Row,winning:Row[],all:Row[]){
 const id=str(listing.external_listing_id);
 return available(c)&&c.inventory_tab==='live'&&Number(item.quantity??1)>0&&live(listing)&&listing.publish_claim_id==null&&/^\d{6,20}$/.test(id)&&Number(listing.price)>0&&!!str(listing.title)&&str(row(item.attributes)._swish_ebay_sync_excluded)!==id&&winning.some(l=>l.id===listing.id)&&!all.some(x=>x.id!==listing.id&&(x.publish_claim_id!=null||(live(x)&&str(x.external_listing_id)!==id)));
}
const STORAGE='https://iwgaqieyoahmcjfziwga.backend.onspace.ai/storage/v1/object/public/item-images/';
const EBAY='https://i.ebayimg.com/images/';
function safePhoto(u:unknown):u is string{
 return typeof u==='string'&&!/[?#%\s\\]/.test(u)&&! /\/(references?|packets?|evidence|masks?)\//i.test(u)&&! /\/(?:\.\.?|mask\.png)(?:\/|$)/i.test(u)&&(u.startsWith(EBAY)||u.startsWith(STORAGE));
}
function photoSources(item:Row){
 const a=row(item.attributes),media=arr(item.media).filter((u):u is string=>typeof u==='string');
 const studio=Object.values(row(a._smart_studio_images)).map(row);
 const roles=arr(a._rapid_photo_roles).map(row);
 const evidence=new Set(roles.filter(r=>r.role==='evidence').map(r=>r.original));
 const denied=new Set([...evidence,...Object.values(row(a._coin_reference_images))]);
 const derived=new Set<unknown>();
 for(const s of studio){
  denied.add(s.maskUri);
  for(const u of [s.transparentUri,s.enhancedUri,s.maskUri,...Object.values(row(s.variants))])derived.add(u);
  if(evidence.has(s.originalUri)||denied.has(s.originalUri)){denied.add(s.transparentUri);denied.add(s.enhancedUri);for(const v of Object.values(row(s.variants)))denied.add(v)}
 }
 const safe=(u:unknown):u is string=>safePhoto(u)&&!denied.has(u);
 return {a,media,studio,roles,derived,safe};
}
export function buyerPhotos(item:Row):string[]{
 const {a,media,studio,safe}=photoSources(item);
 const candidates=Array.isArray(a.ebay_listing_media)?a.ebay_listing_media:media.filter(u=>u.startsWith(EBAY));
 return [...new Set<string>(candidates.filter((u:unknown):u is string=>safe(u)&&(u.startsWith(EBAY)||(u.startsWith(STORAGE)&&(media.includes(u)||studio.some(s=>s.status==='ready'&&media.includes(s.originalUri)&&[s.transparentUri,s.enhancedUri].includes(u)))))))].slice(0,12);
}
type PhotoOption={url:string;kind:'original'|'cutout'|'white'|'ebay'};
type PhotoGroup={label:string;options:PhotoOption[];defaultUrl:string};
export function shopPhotoChoices(item:Row):PhotoGroup[]{
 const {media,studio,roles,derived,safe}=photoSources(item),buyers=buyerPhotos(item);
 // Only saved coin faces, never packet/reference/mask images. Prefer explicit capture roles.
 const candidates=media.filter(u=>safe(u)&&!derived.has(u)&&!u.includes('/studio/'));
 const tagged=['obverse','reverse'].map(role=>roles.find(r=>r.role===role&&candidates.includes(r.original))?.original).filter((u):u is string=>typeof u==='string');
 const originals=[...new Set(tagged.length?tagged:candidates)].slice(0,2);
 const groups:PhotoGroup[]=originals.map((original,i)=>{
  const options:PhotoOption[]=[{url:original,kind:original.startsWith(EBAY)?'ebay':'original'}];
  for(const s of studio){
   if(s.originalUri!==original||!['ready','review'].includes(s.status)||s.restored===true)continue;
   // A shop choice is independent of eBay's quality gate, but must be a linked,
   // permanent PNG from this item's tenant's saved studio (not a mask or remote URL).
   for(const [kind,u] of [['cutout',s.transparentUri],['white',s.enhancedUri]] as const){
    if(safe(u)&&u.startsWith(STORAGE+item.tenant_id+'/studio/')&&u.endsWith('.png')&&!options.some(o=>o.url===u))options.push({url:u,kind});
   }
  }
  return {label:i===0?'Obverse / front':'Reverse / back',options,defaultUrl:options.find(o=>buyers.includes(o.url))?.url??original};
 });
 // Legacy eBay imports can have only listing media.
 if(!groups.length)return buyers.slice(0,2).map((url,i)=>({label:i===0?'Obverse / front':'Reverse / back',options:[{url,kind:'ebay'}],defaultUrl:url}));
 return groups;
}
function matchesFaces(item:Row,photos:string[]):boolean{
 const groups=shopPhotoChoices(item);
 return photos.length===0||(photos.length===groups.length&&photos.every((u,i)=>groups[i].options.some(o=>o.url===u)));
}
export function showcasePhotos(item:Row,s:Selection):string[]{
 return s.photos?.length&&matchesFaces(item,s.photos)?s.photos:buyerPhotos(item);
}
export function publicCoin(item:Row,l:Row,s:Selection){
 const buying=s.mode!=='display';
 return {id:s.id,mode:s.mode,title:str(l.title)||str(item.canonical_title)||'Coin',description:String(l.description??'').slice(0,24000),photos:showcasePhotos(item,s),
  price:buying?Number(l.price):null,ebayItemNumber:buying?str(l.external_listing_id):null,listingType:buying?txt(row(row(item.attributes).ebay_listing_options).listingType):null,
  country:txt(item.country_of_origin),denomination:txt(item.denomination),date:txt(item.year_made),ruler:txt(item.ruler),material:txt(item.material),weightGrams:txt(item.weight_grams),diameterMm:txt(item.diameter_mm),catalogueNumber:txt(item.catalogue_number),period:txt(item.period),mint:txt(item.mint)};
}
// Structural supabase type keeps this module directly testable without a Deno/network runtime.
type DB={from:(table:string)=>any;rpc:(name:string,args?:Row)=>any};
function checked(r:any){if(r.error)throw new Error('Showcase data unavailable');return r.data}
const itemFields='id,tenant_id,updated_at,quantity,attributes,media,canonical_title,country_of_origin,denomination,year_made,ruler,material,weight_grams,diameter_mm,catalogue_number,period,mint';
const listingFields='id,tenant_id,item_id,marketplace_id,status,ended_at,external_listing_id,publish_claim_id,price,title,description';
// A signed flag prevents forgery, but an editor with access to the same item could replay
// a previously signed flag. For this first-party showcase, fail closed in shared workspaces.
async function membership(db:DB,tenant:string,owner:string){
 const rows:Row[]=checked(await db.from('tenant_memberships').select('user_id').eq('tenant_id',tenant).limit(2))||[];
 return rows.length===1&&rows[0].user_id===owner;
}
async function context(db:DB,tenant:string,itemId:string){
 const [item,canonical,listings,winning]=await Promise.all([
  db.from('items').select(itemFields).eq('tenant_id',tenant).eq('id',itemId).maybeSingle(),
  db.from('swish_inventory_canonical_rows').select('tenant_id,item_id,niche_id,inventory_tab,quantity').eq('tenant_id',tenant).eq('item_id',itemId).maybeSingle(),
  db.from('listings').select(listingFields).eq('tenant_id',tenant).eq('item_id',itemId),
  db.from('swish_inventory_listing_rows').select('id').eq('tenant_id',tenant).eq('item_id',itemId),
 ]);return {item:checked(item),canonical:checked(canonical),listings:checked(listings)||[],winning:checked(winning)||[]};
}
export async function showcaseOwner(db:DB,client:DB,userId:string,body:Row,secret:string){
 const {tenantId,itemId,listingId,mode,action}=body;
 if(![tenantId,itemId,listingId].every(v=>typeof v==='string'&&UUID.test(v))||checked(await client.rpc('swish_is_platform_owner'))!==true )throw new Error('Verified owner and saved coin listing required');
 if(!await membership(db,tenantId,userId))throw new Error('The showcase requires a private owner inventory workspace');
 const {item,canonical,listings,winning}=await context(db,tenantId,itemId);
 const listing=listings.find((l:Row)=>l.id===listingId);
 if(!item||!canonical||canonical.niche_id!=='coins'||!listing||!ebay(listing))throw new Error('Verified owner and saved coin listing required');
 const selection=await validatedSelection(item,secret);
 const buy=canBuy(item,canonical,listing,winning,listings);
 const result=(s:Selection|null)=>({mode:s?.mode??'hidden',sameListing:!s||s.listingId===listingId,canBuy:buy,photoChoices:shopPhotoChoices(item),photos:s?.photos&&matchesFaces(item,s.photos)?s.photos:[]});
 if(action==='numispath_showcase_get')return result(selection);
 if(action!=='numispath_showcase_set'||!['hidden',...MODES].includes(mode))throw new Error('Invalid showcase selection');
 let next:Selection|null=null;
 if(mode!=='hidden'){
  if(!available(canonical)||((mode==='shop'||mode==='premium')&&!buy))throw new Error('An available, reconciled coin is required');
  const requested=body.photos===undefined?selection?.photos:body.photos;
  if(requested!==undefined&&(!validPhotoList(requested)||!matchesFaces(item,requested)))throw new Error('Choose saved photographs for each coin face. Refresh and try again.');
  next=await signSelection(item,{id:selection?.id??crypto.randomUUID(),mode,listingId,ownerId:userId,selectedAt:new Date().toISOString(),...(requested===undefined?{}:{photos:requested})},secret);
 }
 // Optimistic compare-and-swap: never replace attributes read before another inventory edit.
 const attributes={...row(item.attributes)};
 if(next)attributes[KEY]=next;else delete attributes[KEY];
 if(!item.updated_at)throw new Error('Coin revision unavailable; reload and try again');
 const saved=checked(await db.from('items').update({attributes}).eq('tenant_id',tenantId).eq('id',itemId).eq('updated_at',item.updated_at).select('id,attributes').maybeSingle());
 if(!saved)throw new Error('Coin changed; reload and try again');
 const actual=await validatedSelection({...item,attributes:saved.attributes},secret);
 if((actual?.signature??null)!==(next?.signature??null))throw new Error('Showcase save could not be verified');
 return result(actual);
}
export async function showcaseCatalogue(db:DB,body:Row,secret:string){
 if(!secret)throw new Error('Showcase signing is unavailable');
 const id=body.id??null,limit=Math.min(100,Math.max(1,Number.isInteger(body.limit)?body.limit:100)),offset=Math.max(0,Number.isInteger(body.offset)?body.offset:0);
 if((id!==null&&(typeof id!=='string'||!UUID.test(id)))||offset>4900)throw new Error('Invalid catalogue page');
 const ownerChecks=new Map<string,Promise<boolean>>(),memberships=new Map<string,Promise<boolean>>();
 const output:Row[]=[];let cursor:string|null=null,seen=0,eligible=0;
 for(;;){
  let query=db.from('items').select(itemFields).in('attributes->'+KEY+'->>mode',MODES).order('id').limit(100);
  if(id)query=query.eq('attributes->'+KEY+'->>id',id);
  if(cursor)query=query.gt('id',cursor);
  const items:Row[]=checked(await query)||[];
  if(!items.length)break;
  seen+=items.length;if(seen>5000)throw new Error('Catalogue page exceeds limit');
  // Query the current canonical stock and listing state in batches, never one HTTP request per coin.
  const ids=items.map(i=>i.id);
  const [canonicalRows,listingRows,winningRows]=await Promise.all([
   db.from('swish_inventory_canonical_rows').select('tenant_id,item_id,niche_id,inventory_tab,quantity').in('item_id',ids),
   db.from('listings').select(listingFields).in('item_id',ids),
   db.from('swish_inventory_listing_rows').select('id,item_id,tenant_id').in('item_id',ids),
  ]).then(results=>results.map(r=>checked(r)||[]));
  for(const item of items){
   const s=await validatedSelection(item,secret);if(!s||(id&&s.id!==id))continue;
   if(!ownerChecks.has(s.ownerId))ownerChecks.set(s.ownerId,Promise.resolve(db.rpc('swish_owner_for_user',{p_user_id:s.ownerId})).then(r=>checked(r)===true));
   if(!await ownerChecks.get(s.ownerId))continue;
   const mkey=item.tenant_id+':'+s.ownerId;
   if(!memberships.has(mkey))memberships.set(mkey,membership(db,item.tenant_id,s.ownerId));
   if(!await memberships.get(mkey))continue;
   const sameItem=(r:Row)=>r.item_id===item.id&&r.tenant_id===item.tenant_id;
   const canonical=canonicalRows.find(sameItem),listings=listingRows.filter(sameItem),winning=winningRows.filter(sameItem);
   if(!canonical||!available(canonical))continue;
   const listing=listings.find((l:Row)=>l.id===s.listingId);
   if(!listing||!ebay(listing)||(s.mode!=='display'&&!canBuy(item,canonical,listing,winning,listings)))continue;
   if(eligible++<offset)continue;
   output.push(publicCoin(item,listing,s));
   if(id||output.length>=limit)return output;
  }
  if(items.length<100)break;cursor=items.at(-1)!.id;
 }
 return output;
}
