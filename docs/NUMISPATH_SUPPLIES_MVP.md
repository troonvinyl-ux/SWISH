# NumisPath Supplies — first release slice

## Now: collector guidance, no commercial agreement required
- Original category guidance and ordinary untagged UK retailer search links.
- Native collapsible section on the existing Coin home; no new route or paid feature check in the component.
- Optional user-selected holder window size, not an automatic fit guarantee.
- Retailer opens externally; no WebView, scraping, retailer images, prices, order placement, tracking, credentials, or coin/account data.
- No new backend, dependencies, or changes to existing eBay/inventory workflows.
- UK only initially. No claim of Amazon partnership or affiliate revenue.

## Next: collection-aware supplies
Read confirmed dimensions from the existing inventory record, suggest compatible holder options with clearance and manual confirmation, then group selected records into a supply checklist. Add printable labels and storage locations using the same inventory IDs. Do not create duplicate coin records.

## Later: commercial integration
Keep supplier links behind a small provider boundary. Before adding affiliate links, obtain approval for the actual mobile application and ensure Amazon links are freely accessible (including the outer app access gate), add required affiliate disclosures, and use approved linking tools. Do not put an affiliate tag in this initial release. Amazon Creators API requires separate eligibility and credentials; never embed secrets in the client. A seller storefront and own-product fulfilment are separate commercial arrangements. No checkout/order status claims until supported by an actual supplier contract and verified integration.

## Acceptance
- CI passes and isolated Coin APK includes the panel.
- Expand/collapse, each category opens the expected external UK search; cancel/retry and offline failure behave safely.
- Holder window selection changes only the holder query.
- Existing capture, collection and eBay flows unchanged.
- Check search results for suitability on a real device before public release; search results are dynamic and not vetted product listings.
- This is a first feature slice, not the full NumisPath rebrand or direct ordering.
