import AsyncStorage from '@react-native-async-storage/async-storage';
import {invokeEvolution} from './swishEdgeService';
import {prepareEdgeReviewCopy} from './edgeReviewCopyService';
export interface ParameterSpec {key:string;label:string;group:string;baseline:number;min:number;max:number;step:number;unit:string;toggle:boolean}
export interface ParameterSnapshot {registry:ParameterSpec[];profiles:any[];draft:any;photos:any[];samples:any[];jobs:any[];suggestions:any[];baselineId:string;engineRevision:string;settings?:{enabled:boolean;profile_id:string}|null}
export interface ParameterPreview {urls:Record<string,string>;run:any}
const key=(uid:string)=>'swish-edge-parameters:'+uid;
export function normalizeParameterValues(registry:ParameterSpec[],input:unknown):Record<string,number>{
 const values=Object.fromEntries(registry.map(p=>[p.key,p.baseline]));if(!input||typeof input!=='object'||Array.isArray(input))return values;
 for(const p of registry){const v=(input as Record<string,unknown>)[p.key];if(typeof v==='number'&&Number.isFinite(v)&&v>=p.min&&v<=p.max&&Math.abs((v-p.min)/p.step-Math.round((v-p.min)/p.step))<1e-6)values[p.key]=v;}
 if(values.tightArc>values.wideArc){values.tightArc=registry.find(p=>p.key==='tightArc')?.baseline??11;values.wideArc=registry.find(p=>p.key==='wideArc')?.baseline??45;}return values;
}
export async function readParameterCache(uid:string):Promise<Record<string,number>|null>{try{const raw=await AsyncStorage.getItem(key(uid));return raw?JSON.parse(raw):null;}catch{return null;}}
export async function cacheParameters(uid:string,values:Record<string,number>){await AsyncStorage.setItem(key(uid),JSON.stringify(values));}
export async function cacheParameterRegistry(uid:string,snapshot:ParameterSnapshot){await AsyncStorage.setItem(key(uid)+':registry',JSON.stringify({registry:snapshot.registry,baselineId:snapshot.baselineId,engineRevision:snapshot.engineRevision}));}
export async function readCachedParameterRegistry(uid:string):Promise<ParameterSnapshot|null>{try{const raw=await AsyncStorage.getItem(key(uid)+':registry');if(!raw)return null;const r=JSON.parse(raw);if(!Array.isArray(r.registry)||!r.baselineId)return null;return {...r,profiles:[],draft:null,photos:[],samples:[],jobs:[],suggestions:[],settings:null};}catch{return null;}}
export async function readEdgeParameters():Promise<ParameterSnapshot>{return invokeEvolution({route:'parameters'});}
export async function previewEdgeParameters(photoId:string,parameters:Record<string,number>,originalUrl?:string,processingInputHash?:string):Promise<ParameterPreview>{
 const body={route:'preview_parameters',photoId,parameters,...(processingInputHash?{processingInputHash}:{})};
 try{return await invokeEvolution(body);}catch(e){
  if(processingInputHash||!(e instanceof Error)||!e.message.includes('Bounded review copy required'))throw e;
  const url=originalUrl??(await readEdgeParameters()).photos.find(p=>p.id===photoId)?.originalUrl;
  if(!url)throw new Error('Refresh photos and retry; the archived original is safe.');
  return invokeEvolution({...body,imageDataUrl:await prepareEdgeReviewCopy(url)});
 }
}
export async function saveEdgeParameterDraft(parameters:Record<string,number>,revision:number|null){return invokeEvolution({route:'save_parameters',parameters,revision});}
export async function saveEdgeParameterProfile(parameters:Record<string,number>,name:string){return invokeEvolution({route:'save_profile',parameters,name});}
export async function requestParameterAction(body:Record<string,unknown>){return invokeEvolution(body);}
