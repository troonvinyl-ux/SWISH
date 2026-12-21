// Training-only selection. Independent validation vetoes regressions on each actual silhouette.
const metricNames=['coinPixelsLost','backgroundPixelsRetained','maskOverlap','boundaryAccuracy','processingMs'];
function validMetrics(r:any){const m=r?.metrics;return r?.status==='ready'&&m?.sourceMaskExact===true&&metricNames.every(k=>Number.isFinite(m[k])&&m[k]>=0)&&m.maskOverlap<=1&&m.boundaryAccuracy<=1;}
export function recommendEdgeParameters(job:any){
 if(job.kind!=='optimise'||job.status!=='complete'||!Array.isArray(job.manifest)||!Array.isArray(job.results)||!Array.isArray(job.candidates))return [];
 const n=job.manifest.length;if(!n||new Set(job.manifest.map((r:any)=>r.photoId)).size!==n)return [];
 const aligned=(rows:any[])=>rows.length===n&&new Set(rows.map(r=>r.photoId)).size===n&&rows.every(r=>validMetrics(r)&&job.manifest.some((f:any)=>f.photoId===r.photoId&&f.split===r.split&&f.silhouette===r.silhouette));
 const base=job.results.filter((r:any)=>r.candidate===0);if(!aligned(base)||!base.some((r:any)=>r.split==='training')||!base.some((r:any)=>r.split==='validation'))return [];
 const eligible:{candidate:number;trainingGain:number;rows:any[]}[]=[];
 for(let candidate=1;candidate<job.candidates.length;candidate++){
  const rows=job.results.filter((r:any)=>r.candidate===candidate);if(!aligned(rows))continue;
  let trainingGain=0,regression=false;
  for(const row of rows.filter((r:any)=>r.split==='training')){const prior=base.find((r:any)=>r.photoId===row.photoId);if(!prior){regression=true;break;}trainingGain+=row.metrics.maskOverlap-prior.metrics.maskOverlap;if(row.metrics.coinPixelsLost>prior.metrics.coinPixelsLost||row.metrics.boundaryAccuracy<prior.metrics.boundaryAccuracy-.001||row.metrics.maskOverlap<prior.metrics.maskOverlap-.000001)regression=true;}
  if(!regression&&trainingGain>0)eligible.push({candidate,trainingGain,rows});
 }
 eligible.sort((a,b)=>b.trainingGain-a.trainingGain||a.candidate-b.candidate);const best=eligible[0];if(!best)return [];
 let improved=0,lostBefore=0,lostAfter=0,bgBefore=0,bgAfter=0,validationGain=0,processingBefore=0,processingAfter=0;const affected=[];
 for(const row of best.rows){const prior=base.find((r:any)=>r.photoId===row.photoId);if(!prior||prior.split!==row.split||prior.silhouette!==row.silhouette)return [];const m=row.metrics,t=prior.metrics;
  if(m.coinPixelsLost>t.coinPixelsLost||m.boundaryAccuracy<t.boundaryAccuracy-.001||m.maskOverlap<t.maskOverlap-.000001)return [];
  const gain=m.maskOverlap-t.maskOverlap;if(gain>0)improved++;if(row.split==='validation')validationGain+=gain;lostBefore+=t.coinPixelsLost;lostAfter+=m.coinPixelsLost;bgBefore+=t.backgroundPixelsRetained;bgAfter+=m.backgroundPixelsRetained;processingBefore+=t.processingMs;processingAfter+=m.processingMs;
  affected.push({photoId:row.photoId,split:row.split,silhouette:row.silhouette,before:t,after:m,artifactRoot:row.artifactRoot??null});
 }
 if(validationGain<=0||bgAfter>=bgBefore)return [];
 const current=job.candidates[0],recommended=job.candidates[best.candidate],changes=Object.keys(recommended).filter(k=>recommended[k]!==current[k]).map(key=>({key,current:current[key],recommended:recommended[key]}));if(!changes.length)return [];
 return [{candidate:best.candidate,currentParameters:current,recommendedParameters:recommended,evidence:{changes,improved,total:n,coinPixelsLostBefore:lostBefore,coinPixelsLostAfter:lostAfter,backgroundPixelsBefore:bgBefore,backgroundPixelsAfter:bgAfter,backgroundReductionPct:100*(bgBefore-bgAfter)/Math.max(1,bgBefore),trainingOverlapGain:best.trainingGain,validationOverlapGain:validationGain,processingMsBefore:processingBefore/n,processingMsAfter:processingAfter/n,selection:'Training-only ranking followed by independent validation veto',affected,completeBenchmarkRequired:true}}];
}
