import type { Item } from './itemService';
import { HOLDER_WINDOW_OPTIONS } from './coinSupplies';
import type { HolderWindow } from './coinSupplies';

export type CollectionCoin = Pick<Item, 'id'> & Partial<Item> & { canonical_title?: string; inventoryTab?: string };
export const MAX_LABEL_BATCH = 100;
const coinSpecialists = new Set(['coins', 'islamic_silver', 'coins_uk', 'coins_world', 'coins_currency', 'numismatic']);

export function collectionCoins(rows: readonly CollectionCoin[]): CollectionCoin[] {
  return [...new Map(rows.filter(row =>
    coinSpecialists.has(String(row.specialistId)) && !row.soldAt &&
    (['stock', 'draft', 'live'].includes(row.inventoryTab ?? '') || row.status === 'held')
  ).map(row => [row.id, row])).values()];
}
export function coinTitle(coin: CollectionCoin): string {
  return coin.canonicalTitle || coin.canonical_title || 'Unattributed coin';
}
export function coinLocation(coin: CollectionCoin): string {
  return [coin.storageLocation?.trim(), coin.folderNumber?.trim() ? 'Folder ' + coin.folderNumber.trim() : '', coin.pocketPosition?.trim() ? 'Pocket ' + coin.pocketPosition.trim() : ''].filter(Boolean).join(' / ');
}
export function coinReference(coin: CollectionCoin): string {
  return coin.inventoryId?.trim() || coin.id;
}
function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}
export function recordedDiameter(coin: CollectionCoin): number | undefined {
  return positive(coin.diameterMm) ? coin.diameterMm : positive(coin.dimensionsMm?.diameter) ? coin.dimensionsMm.diameter : undefined;
}
/** Conservative 2 mm diameter clearance, only a suggestion; check actual maximum span, thickness and seller sizing. */
export function suggestedHolder(coin: CollectionCoin): HolderWindow | undefined {
  if ((coin.quantity ?? 1) !== 1) return undefined;
  const diameter = recordedDiameter(coin);
  return diameter === undefined ? undefined : HOLDER_WINDOW_OPTIONS.find(size => size >= diameter + 2);
}
export function supplyPlan(coins: readonly CollectionCoin[]) {
  const counts = new Map<HolderWindow, number>();
  let manual = 0;
  for (const coin of coins) {
    const size = suggestedHolder(coin);
    if (size === undefined) manual++;
    else counts.set(size, (counts.get(size) ?? 0) + 1);
  }
  return { holders: HOLDER_WINDOW_OPTIONS.filter(size => counts.has(size)).map(size => ({ size, count: counts.get(size)! })), manual, labels: coins.length };
}
function escape(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
}
function shorten(value: string, max: number): string {
  return value.length > max ? value.slice(0, max - 1) + '…' : value;
}
function label(coin: CollectionCoin): string {
  const diameter = recordedDiameter(coin);
  const measures = [positive(coin.weightGrams) ? coin.weightGrams + ' g' : '', diameter !== undefined ? diameter + ' mm' : ''].filter(Boolean).join(' · ');
  const confirmed = ['verified', 'user_confirmed'].includes(String(coin.identificationSource));
  const lines = [
    '<strong>' + escape(shorten(coinTitle(coin), 90)) + '</strong>',
    escape(shorten([coin.yearMade, coin.denomination, coin.material].filter(Boolean).join(' · '), 55)),
    escape(measures),
    coin.catalogueNumber ? 'Ref: ' + escape(shorten(coin.catalogueNumber, 45)) : '',
    escape(shorten(coinLocation(coin) || 'Location not assigned', 60)),
    (coin.quantity ?? 1) !== 1 ? 'Record quantity: ' + escape(coin.quantity) : '',
    confirmed ? 'Recorded attribution' : 'Attribution: verify / provisional',
  ].filter(Boolean);
  return '<td><div class="label"><div class="brand">NUMISPATH</div><div class="ref">' + escape(coinReference(coin)) + '</div>' + lines.map(line => '<div>' + line + '</div>').join('') + '</div></td>';
}
/** A4 cut-out labels; no remote images, scripts, prices or private notes. One label per canonical record. */
export function coinLabelHtml(coins: readonly CollectionCoin[]): string {
  const unique = [...new Map(coins.map(coin => [coin.id, coin])).values()];
  if (!unique.length || unique.length > MAX_LABEL_BATCH) throw new Error('Select 1–100 coin records.');
  const pages: string[] = [];
  for (let start = 0; start < unique.length; start += 15) {
    const page = unique.slice(start, start + 15);
    const rows: string[] = [];
    for (let offset = 0; offset < page.length; offset += 3) {
      rows.push('<tr>' + page.slice(offset, offset + 3).map(label).join('') + '</tr>');
    }
    pages.push('<section><table>' + rows.join('') + '</table></section>');
  }
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>@page{size:A4;margin:10mm}*{box-sizing:border-box}body{margin:0;color:#111;font:8pt Arial,sans-serif}section{page-break-after:always}section:last-child{page-break-after:auto}table{border-collapse:collapse;table-layout:fixed}td{width:50mm;height:50mm;padding:0;vertical-align:top;border:0.25mm dashed #888}.label{width:49mm;height:49mm;padding:2mm;overflow:hidden;overflow-wrap:anywhere;line-height:1.12}.brand{font-weight:bold;letter-spacing:1px}.ref{font-size:7pt;margin:1mm 0;overflow-wrap:anywhere}strong{font-size:9pt}tr{page-break-inside:avoid}</style></head><body>' + pages.join('') + '</body></html>';
}
