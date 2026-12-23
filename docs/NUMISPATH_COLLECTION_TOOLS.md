# NumisPath collection organisation and labels — pilot

- Coin inventory opens Organise & print labels using the existing authorised canonical snapshot; no extra collection table, query or AI call.
- Find by title, existing permanent inventory reference, folder, pocket or storage location; filter unassigned locations. Open an item to edit its existing Folder No., Pocket and Storage fields in the existing verified save/readback flow.
- Select up to 100 existing coin records; includes held coins, excludes sold/non-coin records. One label per record (not per unit of a lot).
- Native print dialog, A4 cut-out sheets, nominal 50 x 50 mm; test physical sizing at 100% on plain paper. Web printing is explicitly unavailable in this slice.
- Labels use existing inventory ID or canonical item ID; recorded title, measurements, catalogue reference, location and attribution caution. No price or private notes. No QR lookup or new IDs yet.
- Supply plan groups selected single-unit records by suggested holder window using recorded diameter + 2 mm; unknown/oversized/multi-unit records require manual sizing. User must confirm actual coin dimensions and compatibility. Links are ordinary Amazon UK searches, not orders.
- No backend migration, additional dependencies, eBay changes or OnSpace credits.
- Acceptance: verify fresh account scope, held/sold filtering, existing storage edits and reload, label output/scale on Android, special characters and long labels, batch pagination, holder fit, existing listing flow. CI and real device required before public release.
