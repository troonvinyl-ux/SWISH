import fs from 'node:fs';
import path from 'node:path';
const read=(p:string)=>fs.readFileSync(path.resolve(__dirname,'../..',p),'utf8');
describe('NumisPath approved home slice',()=>{
 test('native home uses real scoped counts and keeps identify and sell destinations distinct',()=>{
  const home=read('app/coin-flipper.tsx');
  expect(home).toContain('useInventory({}, { countsOnly: true })');
  expect(home).toContain("verified ? inventory.stats.activeTotal : '—'");
  expect(home).toContain("route:'/capture?advanced=1'");
  expect(home).toContain("route:'/listing-studio'");
  expect(home).toContain('Keep every story.');
  expect(home).not.toContain('WebView');
 });
 test('coin footer and scanner remain separate from other niche defaults',()=>{
  expect(read('app/(tabs)/_layout.tsx')).toContain("title:coins?'Record':'Inventory'");
  expect(read('app/(tabs)/scan.tsx')).toContain("selection.niche===niche?selection.advanced:niche==='coins'");
  expect(read('components/feature/PremiumScanner.tsx')).toContain("'Add to collection':'Save to inventory'");
 });
});
