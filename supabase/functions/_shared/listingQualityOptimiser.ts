/**
 * Deterministic final pass for every generated SWISH listing.
 *
 * The model writes the first draft. This policy then keeps the commercial
 * output grounded in the saved inventory record: no invented superlatives,
 * no silent over-length titles, and no price recommendation without a usable
 * valuation confidence level. It is deliberately marketplace-neutral; eBay
 * category, condition and delivery validation remains in the existing live
 * Taxonomy/business-policy path.
 */
export type ListingQualityConfidence = 'high' | 'medium' | 'low' | 'very_low' | 'insufficient_data' | 'not_established';

export interface ListingQualityEstimate {
  label: 'quick_sale' | 'market' | 'patient_retail';
  amount: number | null;
  currency: 'GBP';
  confidence: ListingQualityConfidence;
  evidence: string[];
  requiresManualReview: boolean;
}

export interface ListingQualityReport {
  version: 'v1';
  title: string;
  titleEvidence: string[];
  buyerAppeal: string;
  conditionSummary: string;
  estimates: {
    quick_sale: ListingQualityEstimate;
    market: ListingQualityEstimate;
    patient_retail: ListingQualityEstimate;
  };
  delivery: {
    mode: 'saved_ebay_business_policy';
    requiresSellerPolicy: true;
  };
  storeCategory: {
    nicheId: string;
    status: 'verified_on_publish';
  };
  validation: {
    passed: boolean;
    warnings: string[];
  };
}

export interface QualityListingInput {
  title: unknown;
  description: unknown;
  conditionDescription?: unknown;
  itemSpecifics?: unknown;
}

export interface QualityItemInput {
  canonical_title?: unknown;
  condition?: unknown;
  condition_notes?: unknown;
  valuation_low?: unknown;
  valuation_mid?: unknown;
  valuation_high?: unknown;
  valuation_confidence?: unknown;
  attributes?: unknown;
}

export interface ListingQualityInput {
  listing: QualityListingInput;
  item: QualityItemInput;
  nicheId?: unknown;
  provisional: boolean;
  priceGateBlocked: boolean;
  mappedSpecifics?: Record<string, string>;
}

export interface ListingQualityOutput {
  title: string;
  description: string;
  conditionDescription: string;
  itemSpecifics: Record<string, string>;
  report: ListingQualityReport;
}

const forbiddenClaims = /\b(?:extremely\s+rare|very\s+rare|museum\s+(?:quality|piece)|valuable)\b/gi;
const whitespace = /\s+/g;
const noEvidence = /^(?:unknown|not established|not legible|n\/?a|none|not applicable|unverified)$/i;

function text(value: unknown, limit = 5000): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).replace(whitespace, ' ').trim().slice(0, limit);
}

function amount(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : null;
}

function confidence(value: unknown): ListingQualityConfidence {
  const parsed = text(value, 40).toLowerCase();
  if (parsed === 'high' || parsed === 'medium' || parsed === 'low' || parsed === 'very_low' || parsed === 'insufficient_data') return parsed;
  return 'not_established';
}

function cutAtWord(value: string, limit: number): string {
  if (value.length <= limit) return value;
  const clipped = value.slice(0, limit + 1);
  const boundary = clipped.lastIndexOf(' ');
  return (boundary > Math.floor(limit * 0.55) ? clipped.slice(0, boundary) : clipped.slice(0, limit)).replace(/[\s,;:/-]+$/, '').trim();
}

function cleanTitle(value: unknown, fallback: unknown, provisional: boolean): string {
  const base = (text(value, 180) || text(fallback, 180) || 'Unidentified item')
    .replace(forbiddenClaims, '')
    .replace(whitespace, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .trim();
  const withMarker = provisional && !/\b(?:possible|provisional|probable|unverified)\b/i.test(base)
    ? `Possible ${base}` : base;
  return cutAtWord(withMarker, 80) || (provisional ? 'Possible unidentified item' : 'Unidentified item');
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function cleanSpecifics(value: unknown, mapped: Record<string, string> = {}): Record<string, string> {
  const clean: Record<string, string> = {};
  const seen = new Set<string>();
  for (const [name, raw] of Object.entries({ ...asRecord(value), ...mapped })) {
    const key = text(name, 65);
    const field = text(raw, 65);
    const canonical = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!key || !field || noEvidence.test(field) || !canonical || seen.has(canonical)) continue;
    seen.add(canonical);
    clean[key] = field;
  }
  return clean;
}

function evidenceFacts(attributes: Record<string, unknown>): string[] {
  const wanted: Array<[string, string[]]> = [
    ['date', ['date', 'year', 'year_made', 'issue_year', 'release_year']],
    ['location', ['location', 'place', 'town', 'city', 'studio_location', 'country']],
    ['name', ['subject_name', 'sitter_name', 'person_name', 'name', 'photographer', 'artist', 'maker']],
  ];
  const lower = new Map(Object.entries(attributes).map(([key, value]) => [key.toLowerCase(), value]));
  const facts: string[] = [];
  for (const [label, keys] of wanted) {
    const raw = keys.map(key => lower.get(key)).find(value => text(value, 100) && !noEvidence.test(text(value, 100)));
    const value = text(raw, 100);
    if (value) facts.push(`${label}: ${value}`);
  }
  return [...new Set(facts)];
}

function conditionSummary(item: QualityItemInput, supplied: unknown): string {
  const condition = text(item.condition, 300);
  const notes = text(item.condition_notes, 700);
  const candidate = text(supplied, 900);
  if (notes) return `${condition ? `${condition}. ` : ''}${notes}`.trim();
  if (candidate) return candidate;
  return condition || 'Condition requires seller review against the photographs.';
}

function appeal(facts: string[], title: string, provisional: boolean): string {
  if (provisional) return 'Identification remains provisional; buyer appeal is limited to the documented physical evidence and photographs.';
  if (facts.length) return `Collector and buyer interest is supported by the recorded ${facts.join('; ')}.`;
  return `Buyer appeal is based on the documented item and photographs for ${title}.`;
}

function valuationEvidence(item: QualityItemInput): string[] {
  const attributes = asRecord(item.attributes);
  const market = asRecord(attributes.market_value_result);
  const valuation = asRecord(market.valuation);
  const sold = asRecord(market.soldMarket);
  const method = text(valuation.valuationMethod, 180);
  const soldCount = amount(sold.relevantSoldCount);
  return [
    method ? `Method: ${method}` : 'Method: saved SWISH market valuation',
    soldCount ? `${soldCount} relevant completed-sale evidence records` : '',
  ].filter(Boolean);
}

function estimate(label: ListingQualityEstimate['label'], value: number | null, confidenceLevel: ListingQualityConfidence, evidence: string[], blocked: boolean): ListingQualityEstimate {
  return {
    label,
    amount: blocked ? null : value,
    currency: 'GBP',
    confidence: confidenceLevel,
    evidence: blocked ? [...evidence, 'Automatic price withheld until market evidence is strong enough.'] : evidence,
    requiresManualReview: blocked || value === null,
  };
}

/** Applies deterministic safeguards after AI generation and before a draft is saved. */
export function optimiseListingQuality(input: ListingQualityInput): ListingQualityOutput {
  const nicheId = text(input.nicheId, 80) || 'collectibles';
  const title = cleanTitle(input.listing.title, input.item.canonical_title, input.provisional);
  const attrs = asRecord(input.item.attributes);
  const facts = evidenceFacts(attrs);
  const condition = conditionSummary(input.item, input.listing.conditionDescription);
  const buyerAppeal = appeal(facts, title, input.provisional);
  const originalDescription = text(input.listing.description, 12000);
  const description = [originalDescription, buyerAppeal].filter((part, index, parts) => part && parts.indexOf(part) === index).join('\n\n').trim();
  const confidenceLevel = confidence(input.item.valuation_confidence);
  const evidence = valuationEvidence(input.item);
  const low = amount(input.item.valuation_low);
  const mid = amount(input.item.valuation_mid);
  const high = amount(input.item.valuation_high);
  const blocked = input.priceGateBlocked || !['high', 'medium'].includes(confidenceLevel) || !mid;
  const estimates = {
    quick_sale: estimate('quick_sale', low, confidenceLevel, evidence, blocked),
    market: estimate('market', mid, confidenceLevel, evidence, blocked),
    patient_retail: estimate('patient_retail', high, confidenceLevel, evidence, blocked),
  };
  const warnings = [
    ...(input.provisional ? ['Identification is provisional; title and appeal retain that uncertainty.'] : []),
    ...(blocked ? ['Price needs seller review because evidence confidence is not high or medium.'] : []),
    ...(!facts.length ? ['No separate date, location or named-person fact was added without saved evidence.'] : []),
  ];
  const report: ListingQualityReport = {
    version: 'v1', title, titleEvidence: [text(input.item.canonical_title, 160), ...facts].filter(Boolean), buyerAppeal,
    conditionSummary: condition, estimates,
    delivery: { mode: 'saved_ebay_business_policy', requiresSellerPolicy: true },
    storeCategory: { nicheId, status: 'verified_on_publish' },
    validation: { passed: !input.provisional && !blocked, warnings },
  };
  return { title, description, conditionDescription: condition, itemSpecifics: cleanSpecifics(input.listing.itemSpecifics, input.mappedSpecifics), report };
}
