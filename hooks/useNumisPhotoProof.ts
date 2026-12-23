import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { importProofPhotos, prepareProofEngine, processProof, proofCapabilities, readProofRows, saveProofRows, shareProofBundle } from '@/services/numisPhotoProofService';
import type { ProofCapability, ProofEngine, ProofRow, VisualDecision } from '@/photographic-proof/contract';
import { summarizeProof } from '@/photographic-proof/contract';
export function useNumisPhotoProof() {
  const [capabilities,setCapabilities]=useState<ProofCapability[]>([]),[rows,setRows]=useState<ProofRow[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[viewer,setViewer]=useState<string|null>(null);
  const alive=useRef(true),locked=useRef(false),currentRows=useRef<ProofRow[]>([]),writeQueue=useRef<Promise<void>>(Promise.resolve());
  useEffect(()=>{alive.current=true;void Promise.all([proofCapabilities(),readProofRows()]).then(([engines,saved])=>{if(alive.current){setCapabilities(engines);currentRows.current=saved;setRows(saved);}}).catch(cause=>{if(alive.current)setError(cause instanceof Error?cause.message:'Native prototype unavailable');});return()=>{alive.current=false;};},[]);
  const commit=useCallback((next:ProofRow[])=>{currentRows.current=next;if(alive.current)setRows(next);writeQueue.current=writeQueue.current.catch(()=>{}).then(()=>saveProofRows(next)).catch(()=>{if(alive.current)setError('Evidence could not be retained. Export the current results before closing.');});},[]);
  const evaluate=useCallback(async()=>{
    if(locked.current)return;locked.current=true;setBusy(true);setError('');
    try{
      const inputs=await importProofPhotos(),engines=capabilities.filter(row=>row.available);
      if(!engines.length)throw Error('No on-device engine in this binary. Install a Phase 1 native build.');
      // Same original, same canvas, one model at a time: timing comparisons are not contaminated by parallel CPU contention.
      for(const input of inputs)for(const capability of engines){
        if(!alive.current)return;setMessage(`${input.name} · ${capability.engine}`);const started=Date.now();
        const row:ProofRow={id:`${input.id}-${capability.engine}`,name:input.name,sourceUri:input.uri,engine:capability.engine,result:null,error:'',decision:'unreviewed',notes:'',wallMs:0};
        try{row.result=await processProof(input,capability.engine);}catch(cause){row.error=cause instanceof Error?cause.message:'Segmentation failed; original retained';}
        row.wallMs=Date.now()-started;commit([...currentRows.current,row]);
      }
      if(alive.current)setMessage(inputs.length?'Comparison complete. Inspect the actual rim, holes and surface, then export evidence.':'No photograph selected.');
    }catch(cause){if(alive.current)setError(cause instanceof Error?cause.message:'Photographic comparison failed');}
    finally{locked.current=false;if(alive.current)setBusy(false);}
  },[capabilities,commit]);
  const prepare=useCallback(async(engine:ProofEngine)=>{if(locked.current)return;locked.current=true;setBusy(true);setError('');try{const result=await prepareProofEngine(engine);if(alive.current)setMessage(`${engine}: ${result.ready?'ready':result.message??'Model not ready'} · ${Math.round(result.modelLoadMs)} ms setup`);}catch(cause){if(alive.current)setError(cause instanceof Error?cause.message:'Engine preparation failed');}finally{locked.current=false;if(alive.current)setBusy(false);}},[]);
  const review=useCallback((id:string,decision:VisualDecision)=>{if(locked.current)return;commit(currentRows.current.map(row=>row.id===id?{...row,decision}:row));},[commit]);
  const note=useCallback((id:string,notes:string)=>{if(locked.current)return;commit(currentRows.current.map(row=>row.id===id?{...row,notes}:row));},[commit]);
  const exportEvidence=useCallback(async()=>{if(locked.current)return;locked.current=true;setBusy(true);setError('');try{await writeQueue.current;await shareProofBundle(currentRows.current);}catch(cause){if(alive.current)setError(cause instanceof Error?cause.message:'Evidence export failed');}finally{locked.current=false;if(alive.current)setBusy(false);}},[]);
  const summaries=useMemo(()=>summarizeProof(rows),[rows]);
  return {capabilities,rows,summaries,busy,message,error,viewer,setViewer,evaluate,prepare,review,note,exportEvidence};
}
