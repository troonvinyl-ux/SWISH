import {useCallback,useEffect,useRef,useState} from 'react';
import {useAuth} from '@/template';
import {readEvolution,invokeEvolution,attachEvolutionOriginal,type EvolutionSnapshot} from '@/services/swishEdgeService';
export function useEdgeEvolutionController(){
 const {user}=useAuth(),uid=user?.id??'';
 const [snapshot,setSnapshot]=useState<EvolutionSnapshot|null>(null),[batchId,setBatchId]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null),[enabled,setEnabled]=useState(false),[proposals,setProposals]=useState<string[]>([]);
 const mounted=useRef(true),generation=useRef(0),flight=useRef(false),identity=useRef(uid);identity.current=uid;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;generation.current++;};},[]);
 useEffect(()=>{generation.current++;setSnapshot(null);setBatchId('');setError(null);setEnabled(false);setProposals([]);setBusy(false);},[uid]);
 const execute=useCallback(async(work:(current:()=>boolean)=>Promise<unknown>)=>{
  if(!uid||flight.current||!enabled)return;flight.current=true;
  const g=generation.current,owner=uid,current=()=>mounted.current&&generation.current===g&&identity.current===owner;
  setBusy(true);setError(null);
  try{await work(current);}catch(e){if(current())setError(e instanceof Error?e.message:'Evolution operation failed');}
  finally{flight.current=false;if(current())setBusy(false);}
 },[uid,enabled]);
 const refresh=useCallback(async(selected=batchId)=>{
  const g=generation.current,owner=uid;if(!owner||!enabled)return;
  const data=await readEvolution(selected||undefined);
  if(mounted.current&&generation.current===g&&identity.current===owner)setSnapshot(data);
 },[batchId,uid,enabled]);
 useEffect(()=>{if(enabled&&uid)void execute(()=>refresh());},[enabled,uid,execute,refresh]);
 const activate=useCallback(()=>setEnabled(true),[]);
 const deactivate=useCallback(()=>{generation.current++;setEnabled(false);setSnapshot(null);setError(null);setBusy(false);},[]);
 const attach=useCallback((uri:string,tenantId:string,fixtureId:string)=>execute(async current=>{await attachEvolutionOriginal(uri,tenantId,fixtureId);if(current())await refresh();}),[execute,refresh]);
 const start=useCallback((versionId:string)=>execute(async current=>{const r=await invokeEvolution({route:'start',versionId});if(!current())return;setBatchId(r.batch.id);await refresh(r.batch.id);}),[execute,refresh]);
 const cancel=useCallback(()=>execute(async current=>{await invokeEvolution({route:'cancel',batchId});if(current())await refresh();}),[execute,refresh,batchId]);
 const step=useCallback(()=>execute(async current=>{await invokeEvolution({route:'step',batchId});if(current())await refresh();}),[execute,refresh,batchId]);
 const selectBatch=useCallback((value:string)=>{if(!flight.current)setBatchId(value);},[]);
 const review=useCallback((fixtureId:string,verdict:'approve'|'reject',notes:string)=>execute(async current=>{await invokeEvolution({route:'review',batchId,fixtureId,verdict,notes});if(current())await refresh();}),[execute,refresh,batchId]);
 const control=useCallback((action:string,versionId:string|undefined,reason:string)=>execute(async current=>{await invokeEvolution({route:'control',action,versionId,batchId:batchId||undefined,reason,revision:snapshot?.control.revision});if(current())await refresh();}),[execute,refresh,batchId,snapshot?.control.revision]);
 const suggest=useCallback(()=>execute(async current=>{const r=await invokeEvolution({route:'suggest'});if(!current())return;setProposals(r.proposals??[]);await refresh();}),[execute,refresh]);
 return {snapshot,batchId,busy,error,proposals,activate,deactivate,refresh:()=>execute(()=>refresh()),attach,start,cancel,step,selectBatch,review,control,suggest};
}
