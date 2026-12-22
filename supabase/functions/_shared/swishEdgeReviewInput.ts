import {canUseArchivedOriginal} from './swishEdgeInput.ts';
export const REVIEW_COPY_REQUIRED='Bounded review copy required; archived original retained';
export function reviewCopyPath(owner:string,photo:string,hash:unknown){
 if(typeof hash!=='string'||! /^[a-f0-9]{64}$/.test(hash)||! /^[a-f0-9-]{36}$/i.test(owner)||! /^[a-f0-9-]{36}$/i.test(photo))throw new Error('Invalid review copy reference');
 return owner+'/review-input/'+photo+'/'+hash+'.jpg';
}
export function decodeReviewCopy(data:unknown){
 if(typeof data!=='string'||data.length>3_000_023)throw new Error('Review copy exceeds bounded upload limit');
 const m=data.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
 if(!m)throw new Error('JPEG review copy required');
 const bytes=Uint8Array.from(atob(m[1]),v=>v.charCodeAt(0));
 if(bytes[0]!==255||bytes[1]!==216||!canUseArchivedOriginal(bytes))throw new Error('Review copy must be orientation-normalized and no larger than 3 megapixels');
 return bytes;
}
export function sameReviewInput(a:unknown,b:unknown,originalHash:string){
 return (a??originalHash)===(b??originalHash);
}
