# Coin Flipper — standalone pilot release gate

Source of truth: `SWISH/main` and the existing OnSpace Cloud project. This pilot
does not fork the database, eBay bindings, auth, image pipeline, or inventory.

## Automated checks
- [ ] CI TypeScript + full Jest suite and physical isolated Coin route closure.
- [ ] Preview-signed Coin APK built by **Coin Flipper isolated Android pilot**.
- [ ] APK inspector confirms `com.swish.coinflipper`, signing, runtime and preview OTA channel.
- [ ] No unregistered routes or cross-niche screens in generated route tree.
- [ ] Master app CI remains green after merge.

## Owner's physical-device acceptance (required before public release)
- [ ] Fresh install and existing-session login; unentitled account stays in Coin, not master.
- [ ] Install alongside SWISHFlip and a second niche app; sessions/caches stay isolated.
- [ ] Capture obverse/reverse, flash/zoom, edit image, recover interrupted draft.
- [ ] Identify known coin using catalogue reference and measured weight/diameter.
- [ ] Save coin to collection **without** listing; reopen the same inventory item.
- [ ] Prepare eBay draft, revise it, publish explicitly and reconcile the same listing ID.
- [ ] Recover from lost network, duplicate taps and failed/unknown eBay responses.
- [ ] Verify collection/inventory views share the same item ID and correct tenant.
- [ ] Check cold start, camera ready, inventory first page and AI ID timing on the same device as SWISHFlip.
- [ ] Check privacy notice, account deletion/support, store billing policy and release signing.

## Release rules
- Preview APK is for testing, **not production acceptance**.
- No automatic OnSpace migrations, production OTA, live eBay actions or store uploads.
- Keep production publication blocked until current-source CI, owner-reviewed
  operational evidence, native acceptance and billing/store review pass.
- Never paste service-role keys, eBay credentials or user data into build logs.
