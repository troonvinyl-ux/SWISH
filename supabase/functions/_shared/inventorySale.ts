// Pure master-content contract shared by Expo and deployed marketplace adapters.
// Legacy listing columns are compatibility mirrors, never a second editable item.
export interface InventorySaleContent {version:1;title:string;description:string;price:number;floorPrice:number;ceilingPrice:number;shippingCost:number}
export function inventorySaleContent(item:any,legacy?:any):InventorySaleContent|null{
 const content=item?.attributes?._sale_content;
 if(content?.version===1&&typeof content.title==='string'&&typeof content.description==='string')return content;
 if(!legacy)return null;
 return {version:1,title:String(legacy.title??item?.canonical_title??''),description:String(legacy.description??item?.description??''),price:Number(legacy.price??0),floorPrice:Number(legacy.floor_price??0),ceilingPrice:Number(legacy.ceiling_price??0),shippingCost:Number(legacy.shipping_cost??0)};
}
export function withInventorySale(row:any):any{
 if(!row)return row;
 const item=Array.isArray(row.items)?row.items[0]:row.items,content=inventorySaleContent(item);
 return content?{...row,title:content.title,description:content.description,price:content.price,floor_price:content.floorPrice,ceiling_price:content.ceilingPrice,shipping_cost:content.shippingCost}:row;
}
export type MarketplacePublicationState='not_listed'|'publishing'|'verification_required'|'active'|'sold'|'ended'|'unsold'|'failed'|'restricted';
export function marketplacePublicationState(row:any):MarketplacePublicationState{
 const status=String(row?.status??'draft').toLowerCase(),phase=row?.publication_metadata?.phase;
 if(status==='sold')return 'sold';
 if(phase==='restricted')return 'restricted';
 if(row?.publish_claim_id||row?.publishClaimId){
  const claimed=Date.parse(row.publish_claimed_at??row.publishClaimedAt??'');
  return phase==='publishing'&&Number.isFinite(claimed)&&Date.now()-claimed<90000?'publishing':'verification_required';
 }
 if(['active','live'].includes(status)&&String(row?.external_listing_id??row?.externalListingId??'').trim())return 'active';
 if(status==='ended')return phase==='unsold'?'unsold':'ended';
 if(status==='failed')return 'failed';
 if(phase==='verification_required')return 'verification_required';
 return 'not_listed';
}
export const marketplaceStateLabels:Record<MarketplacePublicationState,string>={not_listed:'Not listed',publishing:'Publishing to eBay',verification_required:'Publication verification required',active:'Active on eBay',sold:'Sold',ended:'Ended on eBay',unsold:'Ended unsold · ready to relist',failed:'Publication failed',restricted:'eBay policy restriction · review required'};
