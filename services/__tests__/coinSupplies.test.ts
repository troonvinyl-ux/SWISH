import { COIN_SUPPLIES, HOLDER_WINDOW_OPTIONS, coinSupplySearchUrl } from '../coinSupplies';
import type { CoinSupplyId, HolderWindow } from '../coinSupplies';

describe('NumisPath supplies catalogue', () => {
  test('all categories use unique IDs and plain UK retailer search links', () => {
    expect(new Set(COIN_SUPPLIES.map(item => item.id)).size).toBe(COIN_SUPPLIES.length);
    for (const item of COIN_SUPPLIES) {
      const url = new URL(coinSupplySearchUrl(item.id));
      expect(url.origin).toBe('https://www.amazon.co.uk');
      expect(url.pathname).toBe('/s');
      expect(Array.from(url.searchParams.keys())).toEqual(['k']);
      expect(url.searchParams.get('k')).toBe(item.query);
    }
  });

  test('holder window selection applies only to cardboard holders', () => {
    for (const size of HOLDER_WINDOW_OPTIONS) {
      expect(new URL(coinSupplySearchUrl('flips', size)).searchParams.get('k')).toContain(size + 'mm window');
      expect(coinSupplySearchUrl('albums', size)).toBe(coinSupplySearchUrl('albums'));
    }
    expect(coinSupplySearchUrl('flips', 999 as HolderWindow)).toBe(coinSupplySearchUrl('flips'));
  });

  test('unknown categories cannot redirect to an arbitrary URL', () => {
    expect(() => coinSupplySearchUrl('https://example.com' as CoinSupplyId)).toThrow('Unknown supply category');
  });
});
