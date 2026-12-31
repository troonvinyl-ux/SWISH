# UK eBay exonumia discovery (2026-12-31)
The official UK category structure (eBay May 2022, https://ir.ebaystatic.com/pictures/aw/pics/uk/categorychanges/2022/UK_New_Structure_May2022.pdf#page=127) describes UK-specific paths. These references are not live-verified runtime IDs; publish still performs the existing live taxonomy, aspects and condition-policy validation.

| Branch | UK category IDs in published structure |
| --- | --- |
| Coins > Tokens (parent) | 58534 |
| Tokens > British (parent) | 72383 |
| British tokens 17th / 18th / 19th / 20th Century | 72384 / 3455 / 72385 / 72386 |
| European / World / Collections & Bulk Lots tokens | 58535 / 259 / 93503 |
| Coins > Historical Medals/Medallions (parent) | 72378 |
| British historical medals (parent) | 141163 |
| British medals 18th / 19th / 20th Century | 141164 / 3454 / 141165 |
| European / World / Collections & Bulk Lots medals | 72379 / 72380 / 93501 |

Current UK browse pages corroborate European tokens and historical medals:
https://www.ebay.co.uk/b/bn_2316982 and https://www.ebay.co.uk/b/bn_2317522.
The seller-authenticated Taxonomy and Metadata APIs must still confirm exact leaf and conditions before submission.

The official Taxonomy example (https://developer.ebay.com/api-docs/sell/static/metadata/sell-categories.html) lists ancestors nearest-parent-first. Sort by node level, preserve the breadcrumb, and use explicit published root navigation rather than legacy non-UK exonumia IDs. Query aliases do not assign category IDs. Current-tree cache rows retain actual eBay IDs, names and paths; no schema migration. If eBay declines a category, do not assume a parent or a replacement circulating coin is valid.

SwishWeb-v2 uses the same endpoints, distinguishes tokens/jettons/medals from ordinary coin periods, permits manual browsing and stores the chosen ID/name/path in its existing editor metadata. Ungraded is selected only from the returned policy; a category that does not require condition may omit ConditionID.

Acceptance after normal deployment: on the same saved draft try a French or Nuremberg jetton, British Conder token and historical medal; check actual category breadcrumb and ID, supported condition policy, save/reopen, verify required specifics, then explicitly review before actual publication. No live item was submitted in development, no OnSpace credits were used and no database migration was made.
