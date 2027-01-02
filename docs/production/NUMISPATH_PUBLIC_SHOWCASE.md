# NumisPath public coin showcase

Release: read-only first-party showcase, no shop checkout or subscriptions. One source of truth: the existing OnSpace SWISH items/listings. The owner explicitly selects a coin in Swish Flip's saved listing editor or listing details. Existing eBay status, prices, inventory and photos are never written by the showcase commands.

## Deployment order

1. Apply `supabase/migrations/20270102100000_numispath_public_showcase.sql` once in the existing OnSpace SWISH backend, with the authorised migration process. Alternatively, if the existing repository secret `ONSPACE_DATABASE_URL` is configured, use the **Apply NumisPath showcase to existing OnSpace** manual GitHub workflow and type `APPLY_NUMISPATH_SHOWCASE`. It validates the shared schema and access privileges and never triggers on push. This only adds a selection table and RPCs, with no changes to existing stock or publication procedures. Do not create a new backend. Do not enable checkout.
2. Publish SwishWeb-v2 main and NumisPath main through their existing deployment flows.
3. Sign into Swish Flip as the verified platform owner, open a saved coin listing and choose Not shown, Coin shop, Premium collection or Display only. Save NumisPath visibility, then open https://numispath.com/shop in an anonymous browser.
4. Verify an active eBay item opens exactly the existing item number. Confirm hide removes it, premium places it in the premium range and display-only has no eBay link or price. Display-only does **not** end an existing eBay listing; separately end or revise it if you do not wish to sell.
5. Reconcile an ended or sold eBay listing via existing sync, then reload the catalogue. Buy ranges disappear when canonical inventory is no longer available. Verify private packet/reference images, SKU, cost, inventory IDs, notes and other non-public fields are absent. Confirm non-owner calls to get/set and direct anonymous table queries are denied.

## Security and limitations

- Owner writes require the existing verified owner RPC, tenant membership, same-tenant saved coin item and eBay listing. Public access is limited to one explicit read-only allowlist RPC, including selection UUID distinct from item UUID. No general read policy on inventory.
- Public records use buyer-facing saved eBay descriptions and prices. Selected public storage photos are restricted to linked media/prepared derivatives, excluding evidence, references and masks; legacy eBay CDN photographs are a conservative fallback. Coins without safe photos show a placeholder.
- Public availability uses the saved canonical eBay and inventory state, not a live marketplace request. eBay is authoritative for price, availability and checkout. Existing sync is unchanged.
- Hidden by default; no automatic bulk publish. Selection is not an authenticity, grade or rarity guarantee. Premium means owner-selected, not independently certified.
- Display-only requires a saved eBay-type listing (draft or ended is allowed) and unsold stock. It is not a way to delist from eBay.
- Production access, migration application and end-to-end anonymous/owner acceptance must be separately verified. A missing migration is surfaced as an unavailable catalogue rather than a false empty result.
