import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.57.2';
import { decode } from 'https://esm.sh/base64-arraybuffer@1.0.2';
import { commerceChecked as checked,commerceUuid as uuid,type CommerceBody } from './commerceCore.ts';
export async function commerceEnquiry(db:SupabaseClient,body:CommerceBody,req:Request){
 if(!uuid.test(body.shopId??'')||!body.input||!/^\S+@\S+\.\S+$/.test(body.input.email??''))throw new Error('Valid shop and email required');
 if(body.honeypot)throw new Error('Enquiry refused');
 const photos=body.photos??[];if(!Array.isArray(photos)||photos.length>6)throw new Error('Use at most six photographs');
 let total=0;const files=photos.map((p:{base64:string;type:string})=>{if(!['image/jpeg','image/png','image/webp'].includes(p.type)||typeof p.base64!=='string'||!/^[a-zA-Z0-9+/=]+$/.test(p.base64))throw new Error('JPEG, PNG or WebP photographs required');const bytes=decode(p.base64),b=new Uint8Array(bytes);const signature=p.type==='image/jpeg'?b[0]===255&&b[1]===216:p.type==='image/png'?b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71:String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP';if(!signature)throw new Error('Photograph format does not match its content');total+=bytes.byteLength;if(bytes.byteLength>5242880||total>6500000)throw new Error('Photographs exceed the 6.5 MB enquiry limit');return {bytes,type:p.type};});
 const ip=req.headers.get('x-real-ip')??req.headers.get('x-forwarded-for')?.split(',')[0]??'unknown';
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ip+':'+(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??''))),ipHash=Array.from(new Uint8Array(hash)).map(x=>x.toString(16).padStart(2,'0')).join('');
 const id=checked(await db.rpc('swish_commerce_enquire',{p_shop_id:body.shopId,p_input:body.input,p_ip_hash:ipHash}));
 const paths:string[]=[];let photoWarning='';
 for(let index=0;index<files.length;index++){const file=files[index],path=`${id}/${index}.${file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg'}`;const upload=await db.storage.from('swish-commerce-enquiries').upload(path,file.bytes,{contentType:file.type,upsert:false});if(upload.error){photoWarning='Enquiry received; some photographs could not be saved. Contact the shop with your reference.';continue;}paths.push(path);}
 const save=await db.from('swish_commerce_enquiries').update({photo_paths:paths}).eq('id',id);if(save.error)photoWarning='Enquiry received; photograph association needs review. Retain your reference.';
 return {id,photoWarning};
}
