import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const source = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

describe('Coin standalone home', () => {
  test('uses the manifest-owned native Coin workspace only in the isolated Coin route tree', () => {
    const routes = source('scripts/prepare-niche-routes.js');
    expect(routes).toContain("niche === 'coins'");
    expect(routes).toContain("import CoinFlipperScreen from '../coin-flipper'");
    expect(routes).toContain('CoinFlipperScreen isHomeTab');
    expect(routes).toContain('SharedNicheDashboard');
  });

  test('retains the production Coin scanner, evidence and commerce workflow rather than a substitute or web wrapper', () => {
    const home = source('app/coin-flipper.tsx');
    for (const value of [
      'QuickListWorkspace nicheId="coins"',
      'generateCoinImageReference',
      'processIslamicBatch',
      'getMarketValue',
      "router.push('/(tabs)/inventory' as any)",
      'CoinFlipperScreen',
    ]) expect(home).toContain(value);
    expect(home).not.toContain('WebView');
  });
});
