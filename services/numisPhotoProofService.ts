// Phase 1 local data boundary. No Supabase, AI calls, uploads, inventory or eBay access.
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import Constants from 'expo-constants';
import JSZip from 'jszip';
import type { PhotoProofResult, ProofCapability, ProofEngine, ProofRow } from '@/photographic-proof/contract';
import { summarizeProof } from '@/photographic-proof/contract';
export interface ProofInput { id: string; name: string; uri: string }
interface ProofNative { capabilitiesAsync: () => Promise<ProofCapability[]>; prepareAsync: (engine: ProofEngine) => Promise<{ready:boolean;message?:string;modelLoadMs:number}>; processAsync: (uri:string,engine:ProofEngine) => Promise<PhotoProofResult> }
const directory = () => { if (!FileSystem.documentDirectory || !FileSystem.cacheDirectory) throw Error('Installed native app required for photographic proof'); return `${FileSystem.documentDirectory}numis-photographic-proof/`; };
function native(): ProofNative { if (Platform.OS === 'web') throw Error('Native segmentation cannot run in Live Preview. Install the Phase 1 test build.'); const module = requireOptionalNativeModule<ProofNative>('NumisPhotoProof'); if (!module) throw Error('The installed binary has no photographic proof module. Build and install the new Phase 1 APK or iOS app; do not use an OTA update.'); return module; }
export async function proofCapabilities(): Promise<ProofCapability[]> { return native().capabilitiesAsync(); }
export async function prepareProofEngine(engine:ProofEngine) { return native().prepareAsync(engine); }
async function retainInput(uri:string,name:string):Promise<ProofInput> {
  const id=`${Date.now().toString(36)}-${Math.random().toString(36).slice(2,10)}`,root=directory();
  await FileSystem.makeDirectoryAsync(`${root}inputs/`,{intermediates:true});
  const extension=name.match(/\.(jpe?g|png|heic|heif|webp)$/i)?.[1]??'image',path=`${root}inputs/${id}.${extension}`;
  await FileSystem.copyAsync({from:uri,to:path});return {id,name,uri:path};
}
export async function importProofPhotos():Promise<ProofInput[]> {
  const selected=await DocumentPicker.getDocumentAsync({type:'image/*',copyToCacheDirectory:true,multiple:true});
  if(selected.canceled)return [];
  const result:ProofInput[]=[];for(const photo of selected.assets.slice(0,2))result.push(await retainInput(photo.uri,photo.name));return result;
}
export async function processProof(input:ProofInput,engine:ProofEngine):Promise<PhotoProofResult> {
  const cache=`${FileSystem.cacheDirectory}numis-proof-${input.id}.image`;await FileSystem.copyAsync({from:input.uri,to:cache});
  try{const result=await native().processAsync(cache,engine);if(result.width!==1200||result.height!==1200||result.sourceHash!==result.originalHashAfter||!result.transparentUri||!result.whiteUri)throw Error('Native output contract failed; retain original and do not accept sample');return result;}
  finally{await FileSystem.deleteAsync(cache,{idempotent:true}).catch(()=>{});}
}
export async function readProofRows():Promise<ProofRow[]> {const file=`${directory()}rows.json`,info=await FileSystem.getInfoAsync(file);if(!info.exists)return [];const parsed=JSON.parse(await FileSystem.readAsStringAsync(file));if(!Array.isArray(parsed))throw Error('Photographic evidence manifest is invalid');return parsed;}
export async function saveProofRows(rows:ProofRow[]):Promise<void> {const root=directory();await FileSystem.makeDirectoryAsync(root,{intermediates:true});await FileSystem.writeAsStringAsync(`${root}rows.json`,JSON.stringify(rows));}
export async function shareProofBundle(rows:ProofRow[]):Promise<void> {
  if(!await Sharing.isAvailableAsync())throw Error('File sharing is not available on this device');
  const zip=new JSZip(),manifest:any[]=[],originalPaths=new Map<string,string>();
  let totalBytes=0;
  // Bounded evidence export: the latest two-photo / two-engine comparison only.
  for(const row of rows.slice(-4)){
    const folder=`samples/${row.id.replace(/[^a-zA-Z0-9_-]/g,'_')}`,files:Record<string,string>={};
    const sources=[['original.image',row.result?.originalUri??row.sourceUri],...(row.result?([['transparent.png',row.result.transparentUri],['white.jpg',row.result.whiteUri],['white.png',row.result.whitePngUri],['source-mask.png',row.result.maskUri]]):[])] as Array<[string,string]>;
    for(const [name,uri] of sources){
      if(!uri)continue;
      const originalKey=row.result?.sourceHash??row.sourceUri;
      const previous=name==='original.image'?originalPaths.get(originalKey):undefined;
      if(previous){files[name]=previous;continue;}
      const info=await FileSystem.getInfoAsync(uri);if(!info.exists||info.isDirectory)throw Error('Evidence file is missing; do not accept this sample.');
      totalBytes+=info.size;if(totalBytes>64*1024*1024)throw Error('This export exceeds 64 MB. Compare smaller input files in a new pair; originals remain on device.');
      const path=`${folder}/${name}`;zip.file(path,await FileSystem.readAsStringAsync(uri,{encoding:FileSystem.EncodingType.Base64}),{base64:true});files[name]=path;
      if(name==='original.image')originalPaths.set(originalKey,path);
    }
    manifest.push({...row,sourceUri:undefined,result:row.result?{...row.result,originalUri:undefined,transparentUri:undefined,whiteUri:undefined,whitePngUri:undefined,maskUri:undefined}:null,files});
  }
  zip.file('report.json',JSON.stringify({phase:1,createdAt:new Date().toISOString(),platform:Platform.OS,sourceSha:Constants.expoConfig?.extra?.sourceSha??'unverified',scope:'Latest four attempts with cumulative measurement summary',totalStoredAttempts:rows.length,deviceTestClaim:false,selectedEngine:null,commercialApproval:false,summaries:summarizeProof(rows),samples:manifest},null,2));
  const encoded=await zip.generateAsync({type:'base64',compression:'STORE'}),path=`${directory()}photographic-proof-${Date.now()}.zip`;
  await FileSystem.writeAsStringAsync(path,encoded,{encoding:FileSystem.EncodingType.Base64});await Sharing.shareAsync(path,{mimeType:'application/zip',UTI:'public.zip-archive',dialogTitle:'NumisPath genuine photographic evidence'});
}
