# NumisPath Phase 1: isolated native photo proof

Source: owner-provided code (8)(1).zip, SHA-256 9e6c6fde62cffe4dd1eb2fa25f68b63ff7009ad03161b8c98c5f76eab3b90452. This is an evaluation-only port of the three native engines. Production app, inventory, cloud, camera and selling services remain unchanged. The isolated app has a distinct package/bundle ID, no EAS project, no OTA, no backend and no production signer. It imports actual photos from the device. The absent bundled Flint fixtures no longer prevent compilation. No engine selected; no production or commercial approval.

## Build

On the feature branch use the `NumisPath isolated photographic proof` workflow. The contracts, CPU reference, Android and iOS jobs are independent. CPU reference intentionally fails with a structured missing-fixtures report until both genuine original Flint photographs exist at `test-lab/studio/flint-1813-obverse.jpeg` and `flint-1813-reverse.jpeg`. Do not use screenshots. Android produces an independently installed release APK signed with the generated test signer; iOS compiles for the simulator only, without signing. An actual iPhone build needs separate Apple provisioning. Do not install the prototype over production or use its package ID for production. The workflow adds exact JSZip 3.10.1 in a disposable checkout; the resulting evaluation lockfile is recorded with Android evidence. No production dependency manifest changes. The upstream evaluation model is downloaded with the published MD5 check and recorded SHA-256; commercial redistribution rights and stronger provenance remain open.

## Device acceptance

Import both original faces via the file picker. Prepare Google ML Kit while online and confirm readiness before timing offline. Compare each available engine on the same images. Inspect rim, holes, lettering, texture, shadows and clipping. Mark usable/rejected and export the evidence archive. Repeat with 100 distinct representative original photos; count failures, record device/OS and cold/warm timings, and review all masks. File generation is not a visual pass. The model and engine comparison must be accepted before changing the production scanner. The 20-second end-to-end benchmark is not a Phase 1 result. No simulated outputs count.

## Local verification

`node --test photographic-proof/config.test.cjs` checks distinct identities, no cloud/OTA, fail-closed flags, and source wiring. Python syntax and Swift parse are not native compilation. The actual Android and iOS SDK builds and device evidence remain necessary.

## Platform isolation after CI failures

The Android proof manifest explicitly merges both Expo Camera's `barcode_ui` and ML Kit's `subject_segment` requests. Production manifests are unchanged. iOS CI uses `NUMIS_APPLE_VISION_ONLY=1` and `NUMIS_IOS_ONNX=0`: Apple Vision is evaluated independently, with ONNX truthfully reported unavailable and no model bundled. The optional iOS ONNX pod remains behind `NUMIS_IOS_ONNX=1` pending a secure reachable artifact source; never bypass certificate checks. Android and CPU ONNX remain enabled. No photographic acceptance is inferred from any successful build.
