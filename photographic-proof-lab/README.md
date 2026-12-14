# NumisPath Photo Lab — isolated Phase 1

This lab imports the three-engine native modules and measurement contract from the product owner's `code (8)(1).zip` export. It is intentionally separate from the older root SWISH manifest: the export's package manifest and pnpm lock disagree on over 80 direct dependencies, and several root image assets are absent. The lab has a distinct application identity (`com.swish.numisphotolab`), disables OTA, and does not use production credentials, storage, Supabase or eBay. No production integration has been approved.

## Build and evidence

- `npm install --package-lock-only --ignore-scripts && npm ci` generates an initial lab-specific lock and installs exact direct versions; retain the generated lockfile and use `npm ci` on subsequent builds. A frozen transitive lock is not available until this step succeeds.
- `npm test` runs the configuration checks. This is not native compilation.
- `npx expo prebuild --platform android --clean --no-install` then `cd android && ./gradlew assembleDebug` produces a separately identified debug APK. No production signing material required.
- iOS uses `npx expo prebuild --platform ios --clean --no-install` then `cd ios && pod install`; compile for iOS 17+ on macOS. Device distribution needs separate bundle registration/provisioning; a simulator build is not a device build.
- Public builds do not distribute the U²-NetP model. In a local/private evaluation checkout, `node scripts/prepare-model.mjs --required` downloads the candidate weights and verifies the published MD5 corruption check, records SHA-256, and enforces the reviewed evaluation SHA-256 baseline (or an explicitly configured `NUMIS_MODEL_SHA256`). Commercial rights remain unverified. A successful checksum is not licensing evidence. Rebuild native after adding weights. Google ML Kit may need Google Play model download before going offline.
- Install on a device, import two actual original photographs, prepare any unavailable Google model, compare each available engine and explicitly review rim and surface. Export the comparison ZIP. The lab retains original bytes and outputs alpha, white and mask; timing is per engine, not the full application workflow.
- CPU reference: install Pillow, numpy, onnxruntime or OpenCV from `scripts/requirements.txt`. `python scripts/reference.py --engine grabcut --input-dir /private/originals --output build-evidence/grabcut` or `python scripts/reference.py --engine onnx --input-dir /private/originals --output build-evidence/onnx --model modules/numis-photo-proof/android/src/main/assets/u2netp.onnx --metadata build-evidence/model.json`. `--diagnostic` excludes screenshot-derived inputs from acceptance. Missing originals are a blocker, never a pass. Use a fresh output directory per run.

## Release gate

No native compilation, photo acceptance, 100-photo success rate or 20-second full workflow is implied by this source. The standard lab build does not integrate camera/identification/valuation or inventory. Do not merge into main or deploy until genuine visual and real-device evidence passes, the model terms are cleared, and the production export is reconciled with GitHub. User photos, screenshots and credentials are deliberately excluded from the public branch and CI artifacts. The isolated debug APK is for testing only.
