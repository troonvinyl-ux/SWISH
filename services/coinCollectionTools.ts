import type { Item } from './itemService';
import { HOLDER_WINDOW_OPTIONS } from './coinSupplies';
import type { HolderWindow } from './coinSupplies';

export type CollectionCoin = Pick<Item, 'id'> & Partial<Item> & { canonical_title?: string; inventoryTab?: string };
export const MAX_LABEL_BATCH = 100;
const LABEL_PREFIX = 'numispath:v1:';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** QR contains only a versioned canonical item identifier, never account data or a URL. */
export function coinLabelCode(id: string): string {
  if (!UUID.test(id)) throw new Error('A canonical item UUID is required for QR labels.');
  return LABEL_PREFIX + id.toLowerCase();
}
export function findCoinByLabel(rows: readonly CollectionCoin[], code: string): CollectionCoin | undefined {
  const value = code.trim();
  if (!value.startsWith(LABEL_PREFIX)) return undefined;
  const id = value.slice(LABEL_PREFIX.length);
  if (!UUID.test(id)) return undefined;
  return collectionCoins(rows).find(row => row.id.toLowerCase() === id.toLowerCase());
}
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
export interface LabelMatrix { size: number; path: string }
function label(coin: CollectionCoin, matrix?: LabelMatrix): string {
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
  if (matrix && (!Number.isInteger(matrix.size) || matrix.size < 21 || matrix.size > 185 || !/^(?:M\d+ \d+h1v1h-1z)+$/.test(matrix.path))) throw new Error('Invalid QR matrix');
  const qr = matrix ? '<svg xmlns="http://www.w3.org/2000/svg" class="qr" viewBox="0 0 ' + matrix.size + ' ' + matrix.size + '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="' + matrix.path + '" fill="black"/></svg>' : '';
  return '<td><div class="label">' + qr + '<div class="brand">NUMISPATH</div><div class="ref">' + escape(coinReference(coin)) + '</div>' + lines.map(line => '<div>' + line + '</div>').join('') + '</div></td>';
}
/** A4 cut-out labels; no remote images, scripts, prices or private notes. One label per canonical record. */
export function coinLabelHtml(coins: readonly CollectionCoin[], matrices?: ReadonlyMap<string, LabelMatrix>): string {
  const unique = [...new Map(coins.map(coin => [coin.id, coin])).values()];
  if (!unique.length || unique.length > MAX_LABEL_BATCH) throw new Error('Select 1–100 coin records.');
  const pages: string[] = [];
  for (let start = 0; start < unique.length; start += 15) {
    const page = unique.slice(start, start + 15);
    const rows: string[] = [];
    for (let offset = 0; offset < page.length; offset += 3) {
      rows.push('<tr>' + page.slice(offset, offset + 3).map(coin => { const matrix = matrices?.get(coin.id); if (matrices && !matrix) throw new Error('QR generation incomplete'); return label(coin, matrix); }).join('') + '</tr>');
    }
    pages.push('<section><table>' + rows.join('') + '</table></section>');
  }
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>@page{size:A4;margin:10mm}*{box-sizing:border-box}body{margin:0;color:#111;font:8pt Arial,sans-serif}section{page-break-after:always}section:last-child{page-break-after:auto}table{border-collapse:collapse;table-layout:fixed}td{width:50mm;height:50mm;padding:0;vertical-align:top;border:0.25mm dashed #888}.label{width:49mm;height:49mm;padding:2mm;overflow:hidden;overflow-wrap:anywhere;line-height:1.12} .qr{float:right;width:19mm;height:19mm;margin:0 0 1mm 1mm}.brand{font-weight:bold;letter-spacing:1px}.ref{font-size:7pt;margin:1mm 0;overflow-wrap:anywhere}strong{font-size:9pt}tr{page-break-inside:avoid}</style></head><body>' + pages.join('') + '</body></html>';
}
