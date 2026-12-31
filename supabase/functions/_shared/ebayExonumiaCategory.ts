// eBay GB distinguishes Tokens and Historical Medals/Medallions from circulating coins.
// Search aliases are leads only; IDs and leaf status come from current eBay taxonomy.
export function exonumiaKind(query: string): 'token' | 'medal' | 'exonumia' | null {
  if (/\bexonumia\b/i.test(query) && /\b(?:tokens?|jettons?|jetons?)\b/i.test(query) && /\b(?:medals?|medallions?)\b/i.test(query)) return 'exonumia';
  if (/\b(?:tokens?|jettons?|jetons?|reckoning counters?)\b/i.test(query)) return 'token';
  if (/\b(?:medals?|medallions?)\b/i.test(query)) return 'medal';
  return /\bexonumia\b/i.test(query) ? 'exonumia' : null;
}
export function exonumiaQueries(query: string): string[] {
  const kind = exonumiaKind(query);
  if (!kind) return [query];
  const alias = kind === 'token' ? 'collectible tokens' : kind === 'medal' ? 'historical medals medallions' : 'collectible exonumia tokens medals';
  return [...new Set([query, alias])];
}
export function suggestionCategoryPath(suggestion: any): string {
  const ancestors = Array.isArray(suggestion.categoryTreeNodeAncestors) ? suggestion.categoryTreeNodeAncestors : [];
  return [...ancestors.slice().sort((a: any, b: any) => Number(a.categoryTreeNodeLevel ?? 0) - Number(b.categoryTreeNodeLevel ?? 0))
    .map((a: any) => a.category?.categoryName ?? a.categoryName ?? ''), suggestion.category?.categoryName ?? ''].filter(Boolean).join(' > ');
}
export function matchesExonumia(query: string, path: string): boolean {
  const kind = exonumiaKind(query);
  if (!kind) return true;
  if (!/^coins\s*>/i.test(path) || /\b(?:publications?|supplies|equipment|virtual currency)\b/i.test(path)) return false;
  const token = /\b(?:tokens?|jettons?|jetons?)\b/i.test(path);
  const medal = /\b(?:medals?|medallions?)\b/i.test(path);
  return kind === 'token' ? token : kind === 'medal' ? medal : token || medal || /\bexonumia\b/i.test(path);
}
