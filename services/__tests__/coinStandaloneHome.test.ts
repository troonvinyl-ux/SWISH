import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const source = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

describe('Coin standalone home', () => {
  test('keeps the approved Coin landing page only in the isolated Coin route tree', () => {
    const routes = source('scripts/prepare-niche-routes.js');
    expect(routes).toContain("niche === 'coins'");
    expect(routes).toContain("CoinFlipperHome");
    expect(routes).toContain("SharedNicheDashboard nicheId=\"");
  });

  test('reuses the shared scanner and Coin AI Studio rather than a web wrapper or duplicate workflow', () => {
    const home = source('components/feature/CoinFlipperHome.tsx');
    for (const value of [
      'Quick List · Scan Coin',
      'Collector’s Envelope',
      'COIN AI STUDIO',
      "router.push('/(tabs)/scan' as any)",
      "router.push('/capture' as any)",
      "getNicheHeaderArtwork('coins')",
      'SwishFlipBrand',
    ]) expect(home).toContain(value);
    expect(home).not.toContain('WebView');
  });
});
