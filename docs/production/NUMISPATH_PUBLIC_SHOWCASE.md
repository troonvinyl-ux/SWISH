# NumisPath public coin showcase (no database migration)

The original proposed showcase table was not applied to the shared OnSpace project and is superseded. Existing items and eBay listings remain the only inventory and listing records. The `items.attributes._numispath_showcase` key holds the selected mode and its link to the saved listing. Missing selection means hidden. The existing swish-commerce Edge Function handles owner selection and public read actions; no new table, column, checkout, subscription, backend or database secret is required.

## Release
1. Sync SWISH main to its existing OnSpace project and deploy the updated **swish-commerce** Edge Function (including its shared helper). Verify the new public `numispath_catalogue` action returns an array; check the owner actions reject unauthenticated callers. Do not enable checkout, run the superseded SQL or grant anonymous table access.
2. Publish SwishWeb-v2 and NumisPath through their existing website deployment flows. The V2 saved listing editor and listing details show the control only to the verified platform owner.
3. On a chosen saved coin, select Not shown, Coin shop, Premium collection or Display only. Verify anonymous /shop displays precisely the selected coin, its correct safe photos and the saved eBay price/link; revert selection to Hidden and verify it disappears. Display-only has no price or buy link; it does not automatically end a live eBay listing.
4. Verify a sold/archived item and unavailable eBay listing do not remain purchasable. Public state uses canonical saved reconcile state; eBay itself remains authoritative for checkout and availability.
5. Confirm normal edits and sync preserve the metadata key; no changes to eBay listings, prices or originals are performed by the selection action.

## Security
The owner mutation checks the caller's verified JWT, platform-owner RPC, tenant membership, matching saved coin and listing, and uses optimistic revision matching. It changes only the selection key. The selection is signed using the existing server-only key and bound to the item, tenant, owner and listing; arbitrary unsigned user attributes or copied selections on other items are ignored. Public reads check current owner/membership, canonical stock and listing status, and return only enumerated public fields and buyer-selected photographs. The public does not receive inventory IDs, costs, references, private images, signatures or raw attributes.

The shop is deliberately limited to private, sole-member owner workspaces. A workspace member with inventory write permissions could otherwise replay a previously approved signed flag; shared workspaces are excluded on both mutation and public read. A protected metadata field would be required before extending this feature to external editors. Key rotation invalidates old signatures; reselect those coins. The owner should verify the public catalogue after stock edits. No new storage privileges or payment functionality are granted.

Source tests are not production deployment evidence. A successful public response is required before reporting the shop live.
