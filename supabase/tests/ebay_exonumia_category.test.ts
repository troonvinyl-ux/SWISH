import { exonumiaKind, exonumiaQueries, matchesExonumia, suggestionCategoryPath } from '../functions/_shared/ebayExonumiaCategory.ts';
function assert(value: unknown) { if (!value) throw new Error('Assertion failed'); }
Deno.test('eBay documented nearest-parent-first ancestors produce a complete root-first breadcrumb', () => {
  const path = suggestionCategoryPath({ category: { categoryId: '58535', categoryName: 'European' }, categoryTreeNodeAncestors: [
    { categoryId: '58534', categoryName: 'Tokens', categoryTreeNodeLevel: 2 },
    { categoryId: '11116', categoryName: 'Coins', categoryTreeNodeLevel: 1 },
  ] });
  assert(path === 'Coins > Tokens > European');
  assert(matchesExonumia('French jetton', path));
  assert(!matchesExonumia('French jetton', 'Coins > Coins > European'));
  assert(!matchesExonumia('French jetton', 'Collectables > Tokens'));
  assert(!matchesExonumia('French jetton', 'Coins > Historical Medals/Medallions > European'));
  assert(matchesExonumia('historical medal', 'Coins > Historical Medals/Medallions > European'));
});
Deno.test('bounded aliases never imply a hard-coded leaf; generic exonumia allows both branches', () => {
  assert(exonumiaKind('Nuremberg reckoning counter') === 'token');
  assert(exonumiaQueries('Nuremberg jetton').includes('collectible tokens'));
  assert(exonumiaQueries('historical medals medallions').length === 1);
  assert(matchesExonumia('exonumia tokens medals', 'Coins > Historical Medals/Medallions > European'));
  assert(exonumiaQueries('Roman denarius').length === 1);
});
