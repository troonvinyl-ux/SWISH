export type ProofEngine = 'apple-vision' | 'mlkit-subject' | 'onnx-u2netp';
export type VisualDecision = 'unreviewed' | 'usable' | 'rejected';
export interface ProofCapability { engine: ProofEngine; available: boolean; reason: string }
export interface PhotoProofResult {
  engine: ProofEngine; sourceHash: string; originalHashAfter: string; originalUri: string;
  transparentUri: string; whiteUri: string; whitePngUri: string; maskUri: string;
  width: number; height: number; sourceWidth: number; sourceHeight: number;
  cached: boolean; modelVersion: string; device: string; bounds: number[]; assetHashes: Record<string,string>;
  timings: { archiveMs: number; decodeMs: number; modelLoadMs: number; inferenceMs: number; renderMs: number; totalMs: number };
  warnings: string[];
}
export interface ProofRow { id: string; name: string; sourceUri: string; engine: ProofEngine; result: PhotoProofResult | null; error: string; decision: VisualDecision; notes: string; wallMs: number }
export function percentile(values: number[], p: number): number | null {
  const sorted = values.filter(Number.isFinite).sort((a,b) => a-b);
  if (!sorted.length) return null;
  const index = (sorted.length-1)*p, lo = Math.floor(index), hi = Math.ceil(index);
  return sorted[lo]+(sorted[hi]-sorted[lo])*(index-lo);
}
export function summarizeProof(rows: ProofRow[]) {
  return (['apple-vision','mlkit-subject','onnx-u2netp'] as const).map(engine => {
    const samples = rows.filter(row => row.engine === engine), results = samples.flatMap(row => row.result ? [row.result] : []);
    const uncached = results.filter(result => !result.cached), reviewed = samples.filter(row => row.decision !== 'unreviewed');
    return { engine, attempts: samples.length, automaticOutputs: results.length, technicalFailures: samples.filter(row => row.error).length,
      reviewed: reviewed.length, usable: samples.filter(row => row.decision === 'usable').length,
      usableRate: reviewed.length === samples.length && samples.length > 0 ? samples.filter(row => row.decision === 'usable').length / samples.length : null,
      uniqueSourcePhotos: new Set(samples.map(row => row.result?.sourceHash ?? row.sourceUri)).size,
      medianMs: percentile(uncached.map(result => result.timings.totalMs), .5), p95Ms: percentile(uncached.map(result => result.timings.totalMs), .95),
      measuredUncached: uncached.length, unchangedOriginals: results.every(result => result.sourceHash === result.originalHashAfter),
      accepted: false, note: 'Visual review required. No automatic declaration of silhouette fidelity, 95% success or end-to-end speed.' };
  });
}
