import fs from 'node:fs';
import { optimiseListingQuality } from '@/shared/listingQualityOptimiser';

const item = {
  canonical_title: '1874 Carte de Visite Portrait of Alf Popplewell',
  condition: 'Used',
  condition_notes: 'Light foxing and corner wear are visible.',
  valuation_low: 8.95,
  valuation_mid: 14.95,
  valuation_high: 19.95,
  valuation_confidence: 'medium',
  attributes: {
    year: '1874', location: 'Llandudno, North Wales', photographer: 'Alfred Ford Smith',
    market_value_result: { valuation: { valuationMethod: 'ebay_verified_sold_data' }, soldMarket: { relevantSoldCount: 3 } },
  },
};

describe('shared Listing Quality Optimiser', () => {
  test('keeps evidence-led date/location/name appeal, supported fields and commercial price bands', () => {
    const result = optimiseListingQuality({
      listing: { title: 'Very rare 1874 CDV portrait, museum quality', description: 'Victorian photographic portrait.', conditionDescription: '', itemSpecifics: { Photographer: 'Alfred Ford Smith', Date: '1874', Provenance: 'Unknown' } },
      item, nicheId: 'antiques', provisional: false, priceGateBlocked: false,
    });
    expect(result.title.length).toBeLessThanOrEqual(80);
    expect(result.title).not.toMatch(/rare|museum/i);
    expect(result.description).toContain('date: 1874');
    expect(result.description).toContain('location: Llandudno, North Wales');
    expect(result.itemSpecifics).toEqual({ Photographer: 'Alfred Ford Smith', Date: '1874' });
    expect(result.report.estimates.quick_sale.amount).toBe(8.95);
    expect(result.report.estimates.market.amount).toBe(14.95);
    expect(result.report.estimates.patient_retail.amount).toBe(19.95);
    expect(result.report.estimates.market.evidence).toContain('3 relevant completed-sale evidence records');
    expect(result.report.delivery).toEqual({ mode: 'saved_ebay_business_policy', requiresSellerPolicy: true });
    expect(result.report.storeCategory).toEqual({ nicheId: 'antiques', status: 'verified_on_publish' });
  });

  test('does not manufacture a price or definite claim from low-confidence evidence', () => {
    const result = optimiseListingQuality({
      listing: { title: 'Old item', description: 'Visible object.', itemSpecifics: { Colour: 'Unknown' } },
      item: { canonical_title: 'Old item', valuation_mid: 25, valuation_confidence: 'very_low', attributes: {} },
      nicheId: 'collectibles', provisional: true, priceGateBlocked: true,
    });
    expect(result.title).toMatch(/^Possible /);
    expect(result.report.estimates.market.amount).toBeNull();
    expect(result.report.estimates.market.requiresManualReview).toBe(true);
    expect(result.report.validation.warnings.join(' ')).toMatch(/provisional|Price needs seller review/i);
    expect(result.itemSpecifics).toEqual({});
  });

  test.each(['coins', 'clothing', 'bicycles', 'motocross', 'trading_cards', 'antiques', 'fossils', 'beauty', 'tech', 'surplus_flip', 'collectibles', 'tunes_flip', 'stamps'])('applies the same evidence and price gates for %s', nicheId => {
    const result = optimiseListingQuality({
      listing: { title: 'Very rare example', description: 'Documented item.', itemSpecifics: { Colour: 'Blue', Notes: 'Unknown' } },
      item: { canonical_title: 'Documented example', valuation_mid: 12, valuation_confidence: 'medium', attributes: {} },
      nicheId, provisional: false, priceGateBlocked: false,
    });
    expect(result.title.length).toBeLessThanOrEqual(80);
    expect(result.title).not.toMatch(/very rare|museum quality/i);
    expect(result.report.storeCategory).toEqual({ nicheId, status: 'verified_on_publish' });
    expect(result.report.estimates.market.amount).toBe(12);
    expect(result.itemSpecifics).toEqual({ Colour: 'Blue' });
  });

  test('is deployed as a byte-identical shared edge asset and invoked by the generator', () => {
    expect(fs.readFileSync('shared/listingQualityOptimiser.ts', 'utf8')).toBe(fs.readFileSync('supabase/functions/_shared/listingQualityOptimiser.ts', 'utf8'));
    const generator = fs.readFileSync('supabase/functions/swish-list-generate/index.ts', 'utf8');
    expect(generator).toContain("optimiseListingQuality");
    expect(generator).toContain("listing.quality = quality.report");
    expect(fs.readFileSync('scripts/sync-backend-registry.mjs', 'utf8')).toContain("'listingQualityOptimiser.ts'");
  });

  test('uses live seller Shop categories only at the separate publication boundary', () => {
    const edge = fs.readFileSync('supabase/functions/swish-ebay-list/index.ts', 'utf8');
    expect(edge).toContain('GetStoreRequest');
    expect(edge).toContain('resolveVerifiedStoreCategory');
    expect(edge).toContain('STORE_CATEGORY_ROUTING_REQUIRED');
    expect(edge).toContain('storeCategoryId: storeCategory.storeCategoryId');
    expect(edge).not.toMatch(/StoreCategoryID>\d{3,}/);
  });
});
