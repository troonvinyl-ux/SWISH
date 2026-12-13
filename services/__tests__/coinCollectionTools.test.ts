import { collectionCoins, coinLabelHtml, coinLocation, suggestedHolder, supplyPlan } from '../coinCollectionTools';
import type { CollectionCoin } from '../coinCollectionTools';
const coin = (id: string, extra: Partial<CollectionCoin> = {}): CollectionCoin => ({ id, specialistId: 'coins', inventoryTab: 'stock', canonicalTitle: 'Roman coin', ...extra });
describe('NumisPath collection tools', () => {
  test('uses existing coin records, includes held coins, excludes sold and other specialists, deduplicates', () => {
    const a = coin('a');
    expect(collectionCoins([a, a, coin('b', {inventoryTab:'archived', status:'held'}), coin('c', {inventoryTab:'sold'}), coin('d', {soldAt:'2026-01-01'}), coin('e', {specialistId:'banknotes'})]).map(x=>x.id)).toEqual(['a','b']);
  });
  test('formats existing physical location fields', () => {
    expect(coinLocation(coin('a',{storageLocation:'Box A',folderNumber:'2',pocketPosition:'4'}))).toBe('Box A / Folder 2 / Pocket 4');
    expect(coinLocation(coin('b'))).toBe('');
  });
  test('holder suggestions allow clearance and flag unknown, oversized and multi-unit records', () => {
    expect(suggestedHolder(coin('a',{diameterMm:18}))).toBe(20);
    expect(suggestedHolder(coin('b',{diameterMm:18.1}))).toBe(25);
    expect(suggestedHolder(coin('c',{diameterMm:39}))).toBeUndefined();
    expect(supplyPlan([coin('a',{diameterMm:18}),coin('b',{diameterMm:18}),coin('c'),coin('d',{diameterMm:15,quantity:2})])).toEqual({holders:[{size:20,count:2}],manual:2,labels:4});
  });
  test('labels escape untrusted text, omit prices and notes, preserve references and uncertainty', () => {
    const html = coinLabelHtml([coin('a',{canonicalTitle:'<script>alert(1)</script>',inventoryId:'KC-123',customNotes:'PRIVATE',valuationMid:12345,identificationSource:'inferred'})]);
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('PRIVATE');
    expect(html).not.toContain('12345');
    expect(html).toContain('KC-123');
    expect(html).toContain('provisional');
  });
  test('paginates and bounds batch size', () => {
    expect(coinLabelHtml(Array.from({length:16},(_,i)=>coin(String(i)))).match(/<section>/g)).toHaveLength(2);
    expect(()=>coinLabelHtml([])).toThrow();
    expect(()=>coinLabelHtml(Array.from({length:101},(_,i)=>coin(String(i))))).toThrow();
  });
});
