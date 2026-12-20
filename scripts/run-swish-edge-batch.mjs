#!/usr/bin/env node
// Authenticated external runner. Jobs persist in PostgreSQL independently of app lifetime.
import fs from 'node:fs';
const endpoint=process.env.SWISH_EDGE_BACKEND_URL||'https://iwgaqieyoahmcjfziwga.backend.onspace.ai';
const token=process.env.SWISH_EDGE_OWNER_JWT,anon=process.env.SWISH_EDGE_ANON_KEY,batchId=process.env.SWISH_EDGE_BATCH_ID;
if(!token||!anon||!batchId)throw new Error('Owner JWT, existing backend anon key and persisted batch ID are required');
if(!/^[a-f0-9-]{36}$/i.test(batchId))throw new Error('Invalid batch ID');
const results=[];
for(let index=0;index<74;index++){
 const response=await fetch(`${endpoint}/functions/v1/swish-edge-evolution`,{method:'POST',headers:{Authorization:`Bearer ${token}`,apikey:anon,'Content-Type':'application/json'},body:JSON.stringify({route:'step',batchId}),signal:AbortSignal.timeout(110_000)});
 const body=await response.json();if(!response.ok)throw new Error(`Evolution job failed with HTTP ${response.status}: ${body.error??'No result'}`);
 results.push({jobId:body.jobId??null,status:body.status??null,idle:body.idle===true});
 fs.writeFileSync('edge-batch-evidence.json',JSON.stringify({batchId,results,photographicApproval:'REQUIRES ADMIN PER-FACE REVIEW'},null,2));
 if(body.idle){console.log(`Batch runner stopped after ${results.length} checkpoint responses. Check batch status; idle alone is not acceptance.`);break;}
 await new Promise(resolve=>setTimeout(resolve,6000));
}
