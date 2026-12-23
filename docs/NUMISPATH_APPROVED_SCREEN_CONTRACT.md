# NumisPath — approved screen contract (13 December 2026)

Owner approved the 68-screen interactive prototype as the target for the real standalone APK. This is an acceptance baseline, not a declaration that the current build matches it. The mockup's data and coin art were illustrative.

## Design
Midnight navy (#0C1926), navy cards (#142539), antique gold (#E5BD68), ivory (#F7F1E4), muted blue-grey (#B8C5D4). NumisPath first, small Powered by SWISH AI credit. Compact native layout, accessible controls, no web wrapper. Footer: Home / Record / Identify / Sell / More. Collector-first home: brand, Discover more. Keep every story., verified collection summary, Identify / Record / Sell, collection tools / supplies / research, then secondary specialist tools. No hard-coded example statistics. Home uses counts-only scoped query; portfolio valuation is a link until a verified aggregate is available.

## Two studios (required, not yet complete)
Same native Listing Studio camera, tools, original-photo preservation, Numista authoritative known reference, measurements, evidence review and optional image enhancements. ID Studio builds a reviewed item and writes only on Add to collection. No marketplace account, eBay draft, category requirements, shipping policy or publication call. Listing Studio keeps its existing proven flow. Selling an existing collection record must retain the same canonical ID. No new database or dependencies. Interim Identify opens existing collection-capable specialist scanner, not the unfinished identical ID Studio. The scan tab defaults to that scanner for coins only. Existing Quick List and Listing Studio remain accessible.

## 68-screen visual/device acceptance inventory
Every screen below needs comparison with the approved prototype on an actual APK, navigation and real scoped data verification, including loading/error/empty/recovery states. No screen is marked passed solely by source changes.

| Area | Screen IDs (prototype) |
|---|---|
| Start (3) | welcome, login, onboarding |
| Core (1) | home |
| Identify (15) | id-camera, id-tools, numista, measure, ask, photo, packet, id-review, evidence, saved, quality, deep, batch, islamic, silver |
| Record (9) | collection, item, edit-item, organise, storage, labels, qr, supplies, supply-detail |
| Research (5) | reference, value, insights, lot, watched |
| Sell (11) | listing-camera, existing-listing, listing-review, specifics, delivery, preflight, live, pending, listings, listing-detail, end-listing |
| Manage (19) | more, ebay-hub, ebay-account, marketplaces, orders, dispatch, messages, offers, returns, cases, import, csv, money, analytics, repricing, acquisitions, acquisition, stock-check, tasks |
| Account (5) | settings, subscription, privacy, updates, unavailable |

## Release gates
1. Native home and footer visual comparison, both studio flows, collection and labels, supplies.
2. All 68 screens reviewed; capture/Numista/save/reopen/QR print/scan, two-account isolation, existing listing publish/revise/end/reconcile tested.
3. Typecheck, lint, unit, Edge, route isolation, web and Android build, production acceptance gate all reviewed. Existing test-integrity failure is unresolved; never bypass.
4. Installable signed APK from the reviewed commit, owner verifies visual and functional parity. No public release until name, store/billing and device checks are cleared.

No OnSpace work is required for this presentation slice. Preserve package identity, OTA channel, shared backend, permissions and existing item/eBay linkage.
