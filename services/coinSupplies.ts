/**
 * NumisPath Supplies: original collector guidance and ordinary external search links.
 * No product feeds, prices, tracking tags, checkout, or account data.
 */
export const COIN_SUPPLIES = [
  { id: 'flips', title: 'Cardboard coin holders', guidance: 'Choose a window that fits the coin with clearance. Check the film is archival and PVC-free.', query: 'archival PVC free cardboard coin holders 2x2' },
  { id: 'pockets', title: 'Archival coin flips', guidance: 'Look for PVC-free, inert archival pockets; avoid soft PVC.', query: 'archival PVC free coin flips polyester' },
  { id: 'stapler', title: 'Flat-clinch stapler', guidance: 'Use flat staples for cardboard holders and keep metal away from coin surfaces.', query: 'flat clinch stapler' },
  { id: 'staples', title: 'Staples', guidance: 'Check staple size against your stapler before ordering.', query: 'flat clinch stapler compatible staples' },
  { id: 'albums', title: 'Coin albums and pages', guidance: 'Check pocket dimensions, binder fitting and holder compatibility.', query: 'PVC free coin album pages 2x2 holders binder' },
  { id: 'boxes', title: 'Coin storage boxes', guidance: 'Match the internal dimensions to your holders and storage system.', query: 'coin storage box 2x2 cardboard holders' },
  { id: 'trays', title: 'Coin trays', guidance: 'Check compartment dimensions and lining materials.', query: 'coin collector storage trays' },
  { id: 'labels', title: 'Labels and label sheets', guidance: 'Choose the label dimensions and printer type; avoid adhesive contact with coins.', query: 'small printable labels coin holders archival' },
  { id: 'scales', title: 'Precision scales', guidance: 'For small coins, look for 0.01 g resolution and check calibration and accuracy.', query: 'digital precision scale 0.01g calibration weight' },
  { id: 'callipers', title: 'Digital callipers', guidance: 'Measure diameter gently; avoid scratching or squeezing the coin.', query: 'digital calipers coin diameter measurement' },
  { id: 'magnifiers', title: 'Magnifiers', guidance: 'Use a loupe for legends, mint marks and fine details.', query: 'coin collector loupe 10x magnifier' },
] as const;

export type CoinSupplyId = typeof COIN_SUPPLIES[number]['id'];
export const HOLDER_WINDOW_OPTIONS = [20, 25, 30, 35, 40] as const;
export type HolderWindow = typeof HOLDER_WINDOW_OPTIONS[number];

/** Only fixed catalogue keywords and an optional user-selected holder window leave the app. */
export function coinSupplySearchUrl(id: CoinSupplyId, windowMm?: HolderWindow): string {
  const entry = COIN_SUPPLIES.find(item => item.id === id);
  if (!entry) throw new Error('Unknown supply category');
  const windowQuery = id === 'flips' && windowMm !== undefined && HOLDER_WINDOW_OPTIONS.includes(windowMm)
    ? ' ' + windowMm + 'mm window'
    : '';
  return 'https://www.amazon.co.uk/s?k=' + encodeURIComponent(entry.query + windowQuery);
}
