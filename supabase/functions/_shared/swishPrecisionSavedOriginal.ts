// Resolve only an already-linked canonical coin original, through the caller's RLS-scoped item read.
// The service storage client is used solely for the verified canonical object, never a caller URL.
export async function savedPrecisionOriginal(ctx:any,tenantId:string,body:Record<string,any>){
 const itemId=body.itemId,uri=body.originalUri;
 if(typeof itemId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(itemId)||typeof uri!=='string')throw new Error('Saved coin and original photograph required.');
 const row=await ctx.userClient.from('items').select('id,tenant_id,specialist_id,media').eq('id',itemId).eq('tenant_id',tenantId).maybeSingle();
 if(row.error||!row.data||row.data.id!==itemId||row.data.tenant_id!==tenantId||!Array.isArray(row.data.media)||!row.data.media.includes(uri))throw new Error('Original is not linked to a coin in your workspace.');
 const niche=await ctx.userClient.rpc('swish_specialist_niche',{p_specialist:row.data.specialist_id});
 if(niche.error||niche.data!=='coins')throw new Error('Coin inventory item required.');
 const url=new URL(uri),prefix='/storage/v1/object/public/item-images/';
 if(url.protocol!=='https:'||!url.pathname.startsWith(prefix)||url.search||url.hash||url.username||url.password)throw new Error('Canonical original photograph required.');
 const path=decodeURIComponent(url.pathname.slice(prefix.length));
 const storage=ctx.admin.storage.from('item-images');
 if(!path.startsWith(itemId+'/')||path.includes('..')||path.includes('\\')||storage.getPublicUrl(path).data.publicUrl!==uri)throw new Error('Original is not the saved item image.');
 const download=await storage.download(path);
 if(download.error||!download.data)throw new Error('Saved original unavailable. Retry on this coin.');
 const bytes=new Uint8Array(await download.data.arrayBuffer());
 const png=[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v),jpeg=bytes[0]===255&&bytes[1]===216;
 if(!bytes.length||bytes.length>20*1024*1024||(!png&&!jpeg))throw new Error('Original JPEG or PNG up to 20 MB required. Original retained.');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
 if(body.sourceHash!==hash)throw new Error('Saved original changed. Reopen this coin and retry.');
 const originalPath=ctx.user.id+'/'+tenantId+'/'+hash+(png?'.png':'.jpg');
 return {bytes,originalPath,contentType:png?'image/png':'image/jpeg'};
}
