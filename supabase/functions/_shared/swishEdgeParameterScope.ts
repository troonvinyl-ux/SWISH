// Synchronous request-local scope around the experimental detector only.
// No await is permitted inside work; try/finally resets even on detector failure.
let active:Readonly<Record<string,number>>|null=null;
export function edgeParameter(key:string,baseline:number){return active?.[key]??baseline;}
export function withEdgeParameters<T>(values:Record<string,number>,work:()=>T):T{if(active)throw new Error('Nested experimental scope forbidden');active=Object.freeze({...values});try{return work();}finally{active=null;}}
