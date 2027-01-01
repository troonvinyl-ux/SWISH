import {numisEdgeListingCandidate,studioImageIsUsable,type StudioResult} from './smartStudio.ts';
/** SQL authorizes EXISTS, so byte verification must try each matching linked proof,
 * not fail on the first stale/duplicated metadata row for the same immutable URI. */
export async function verifySelectedCoinPhotoProof(
 entries:unknown[],uri:string,originals:string[],nicheId:string,
 automatic:(entry:StudioResult)=>Promise<boolean>,manual:(entry:StudioResult)=>Promise<boolean>
):Promise<boolean|null>{
 const candidates=entries.filter((entry):entry is StudioResult=>{
  if(!entry||typeof entry!=='object')return false;
  const e=entry as StudioResult;
  return originals.includes(e.originalUri)&&[e.enhancedUri,e.transparentUri].includes(uri)&&!e.restored&&
   (numisEdgeListingCandidate(e)||(e.quality?.method==='manual-outline'&&studioImageIsUsable(e)));
 });
 if(!candidates.length)return null;
 if(nicheId!=='coins')return false;
 for(const e of candidates){
  if(await (e.quality.method==='manual-outline'?manual(e):automatic(e)))return true;
 }
 return false;
}
