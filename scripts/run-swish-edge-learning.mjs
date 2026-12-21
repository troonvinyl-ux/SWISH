#!/usr/bin/env node
// External scheduled worker for the existing authenticated OnSpace endpoint, not another backend.
import fs from 'node:fs';
const base=process.env.SWISH_EDGE_BACKEND_URL||'https://iwgaqieyoahmcjfziwga.backend.onspace.ai',jwt=process.env.SWISH_EDGE_OWNER_JWT,anon=process.env.SWISH_EDGE_ANON_KEY;
if(!jwt||!anon){fs.writeFileSync('edge-learning-evidence.json',JSON.stringify({status:'NOT_CONFIGURED',outcomes:[],productionMutation:false},null,2));console.log('Learning worker not configured: trusted owner JWT and backend anon key are required. No jobs executed.');process.exit(0);}
const outcomes=[];
// Require the updated authenticated module graph before processing persisted jobs.
const health=await fetch(base+'/functions/v1/swish-edge-evolution',{method:'POST',headers:{Authorization:'Bearer '+jwt,apikey:anon,'Content-Type':'application/json'},body:JSON.stringify({route:'health'}),signal:AbortSignal.timeout(110000)});
let ready;try{ready=await health.json();}catch{ready=null;}
if(!health.ok||ready?.handlerRevision!=='edge-learning-v2-delivery-20261221'||ready.built!==true){fs.writeFileSync('edge-learning-evidence.json',JSON.stringify({status:'DEPLOYMENT_NOT_VERIFIED',http:health.status,outcomes:[],productionMutation:false},null,2));throw new Error('Updated, authenticated and built Edge graph is required; no jobs executed.');}
for(let i=0;i<20;i++){
 const r=await fetch(base+'/functions/v1/swish-edge-evolution',{method:'POST',headers:{Authorization:'Bearer '+jwt,apikey:anon,'Content-Type':'application/json'},body:JSON.stringify({route:'learning_worker'}),signal:AbortSignal.timeout(110000)});let body;try{body=await r.json();}catch{body={error:'Non-JSON backend response'};}
 outcomes.push({http:r.status,jobId:body.job?.id??null,cursor:body.job?.cursor??null,status:body.result?.status??null,error:body.result?.error??body.error??null,idle:body.idle===true});fs.writeFileSync('edge-learning-evidence.json',JSON.stringify({outcomes,productionMutation:false},null,2));
 if(!r.ok)throw new Error('Authenticated learning worker failed: HTTP '+r.status+' '+(typeof body.error==='string'?body.error:'Unknown backend error'));if(body.idle)break;await new Promise(resolve=>setTimeout(resolve,6500));
}
