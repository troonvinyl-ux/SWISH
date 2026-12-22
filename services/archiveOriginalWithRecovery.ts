// The immutable content-addressed upload may have committed before storage
// returns a 5xx/network error. Verify exact bytes before accepting or retrying.
type StorageReply<T=never>={data?:T|null;error:unknown};
type ArchiveOperations={
 upload:()=>PromiseLike<StorageReply<unknown>>;
 download:()=>PromiseLike<StorageReply<Blob>>;
 verify:(blob:Blob)=>Promise<boolean>;
 signal?:AbortSignal;
};
function status(error:unknown):number|undefined {
 if(!error||typeof error!=='object')return;
 const e=error as {statusCode?:unknown;status?:unknown;context?:{status?:unknown}};
 const code=Number(e.statusCode??e.status??e.context?.status);
 return Number.isInteger(code)&&code>=100&&code<=599?code:undefined;
}
function message(error:unknown):string{
 const raw=typeof error==='string'?error:error&&typeof error==='object'&&typeof (error as {message?:unknown}).message==='string'?(error as {message:string}).message:'Storage request failed';
 // Surface the provider diagnosis without publishing URLs, accounts or tokens.
 return raw.replace(/https?:\/\/[^\s]+/gi,'[url]').replace(/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/gi,'[id]').replace(/[A-Za-z0-9_+./=-]{40,}/g,'[redacted]').replace(/[\r\n\t]+/g,' ').slice(0,180);
}
function failure(stage:string,error:unknown):Error{
 const code=status(error);return new Error('Original archive '+stage+' failed'+(code?' ['+code+']':'')+': '+message(error));
}
function denied(error:unknown):boolean{const s=status(error);return s===401||s===403||s===429||/row.level security|unauthori[sz]ed|permission denied|forbidden|rate limit/i.test(message(error));}
function duplicate(error:unknown):boolean{return status(error)===409||/already exists|duplicate/i.test(message(error));}
function transient(error:unknown):boolean{
 if(denied(error))return false;const s=status(error);
 return (s!==undefined&&(s>=500||s===408))||/network|failed to fetch|fetch failed|timeout|timed out|connection|internal server error|service unavailable|bad gateway/i.test(message(error));
}
function missing(error:unknown):boolean{return status(error)===404||/not found|does not exist|no such object/i.test(message(error));}
async function request<T>(operation:()=>PromiseLike<StorageReply<T>>):Promise<StorageReply<T>>{try{return await operation();}catch(error){return {error};}}
export async function archiveOriginalWithRecovery(ops:ArchiveOperations):Promise<void>{
 const check=()=>{if(ops.signal?.aborted)throw new Error('Photo preparation cancelled; original retained.');};
 const pause=async()=>{check();await new Promise<void>(resolve=>setTimeout(resolve,750));check();};
 const readback=async()=>{
  check();const result=await request(ops.download);check();
  if(result.error||!result.data)return {verified:false,error:result.error??new Error('Archived photograph not found')};
  if(!await ops.verify(result.data))throw new Error('Original archive bytes differ; no processed result accepted');
  check();return {verified:true,error:null};
 };
 for(let attempt=0;attempt<2;attempt++){
  check();const upload=await request(ops.upload);check();
  const error=upload.error;
  if(error&&denied(error))throw failure('upload',error);
  const recoverable=!!error&&transient(error);
  if(error&&!duplicate(error)&&!recoverable)throw failure('upload',error);
  // Upload success, duplicate or uncertain result all require exact readback.
  const back=await readback();if(back.verified)return;
  if(denied(back.error))throw failure('readback',back.error);
  if(recoverable){
   if(attempt===0&&(missing(back.error)||transient(back.error))){await pause();continue;}
   throw failure('upload',error);
  }
  // A successful create/duplicate cannot justify another write. Retry only GET.
  if(missing(back.error)||transient(back.error)){
   await pause();const again=await readback();if(again.verified)return;throw failure('readback',again.error);
  }
  throw failure('readback',back.error);
 }
}
