import fs from 'fs';
describe('SWISH Edge continuation safety contracts',()=>{
 const sql=fs.readFileSync('supabase/migrations/20261220120000_swish_edge_transaction_safety.sql','utf8');
 const endpoint=fs.readFileSync('supabase/functions/swish-edge-evolution/index.ts','utf8');
 test('benchmark creation and leased outcomes use atomic server-only RPCs',()=>{
  expect(endpoint).toContain("rpc('swish_edge_start_batch'");expect(endpoint).toContain("rpc('swish_edge_commit_job'");
  expect(endpoint).not.toContain("from('swish_edge_runs').upsert");
  expect(sql).toContain('from public,anon,authenticated');expect(sql).toContain('pg_advisory_xact_lock');expect(sql).toContain("lease_until>clock_timestamp()");expect(sql).toContain('p_claim_id::text');
 });
 test('promotion requires actual processing from both current compiled engines',()=>{
  expect(sql).toContain('Actual verified processing for both engines required');expect(sql).toContain('Current source and explicit per-face approvals required');expect(sql).toContain('engineBuildHash');expect(sql).toContain('||f.face and required');
  expect(endpoint).toContain('currently deployed compiled graph');
 });
 test('PNG white output is opaque even for partially transparent input',()=>{
  const adapter=fs.readFileSync('supabase/functions/_shared/swishEdgeEngine.ts','utf8');
  expect(adapter).toContain('Math.round(r.data[s+c]*alpha+255*(1-alpha))');expect(adapter).toContain('data.fill(255)');
 });
 test('denials never fall back around access or usage gates',()=>{
  const service=fs.readFileSync('services/sharedImagePreparationService.ts','utf8');
  expect(service).toContain('if(edge.error)return fallback(');expect(service).toContain('Only explicit manual photo adjustments may enter the legacy photographic route.');expect(service).toContain('Coin faces use different processing engines');
 });
 test('mobile timeout handling does not assume AbortSignal.timeout support',()=>{
  const service=fs.readFileSync('services/swishEdgeService.ts','utf8');expect(service).not.toContain('AbortSignal.timeout');expect(service).toContain('finally{clearTimeout(timer);}');
 });
 test('selected historical batch loads its own actual runs',()=>{expect(endpoint).toContain('Selected benchmark outcome read failed');expect(endpoint).toContain('outcomeRows');});
});
