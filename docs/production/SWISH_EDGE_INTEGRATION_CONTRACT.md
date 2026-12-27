# Shared SWISH Edge client contract

## Status and endpoints

Target backend: `https://iwgaqieyoahmcjfziwga.backend.onspace.ai`.

Production: `POST /functions/v1/swish-edge-remove-background`.
Administrative experiments: `POST /functions/v1/swish-edge-evolution`.
These are implemented entry points, not independently confirmed deployed endpoints. Do not activate before the materialized vendor graph is deployed and the benchmark is approved.

Every request requires the existing SWISH session JWT in `Authorization: Bearer <session.access_token>` and the project's existing anon key in `apikey`. Use the existing Supabase-compatible client; never create a second identity or expose service-role secrets. OPTIONS is supported. Use `client.functions.invoke`.

Open the entitled coin module using the existing `swish_open_module` protocol first. The production endpoint checks `swish_current_module`, caller membership and `swish_can_access_niche`. Free NumisPath collectors retain existing photography reservations. Admin requests additionally require `swish_is_platform_owner`; ordinary subscribers cannot access experiments even if they know a version ID.

## Adaptive Dual-Rim v2 (production baseline)

The source-controlled shared production graph now applies conservative dual-rim correction to the existing opaque-coin fence, independent of the production-selected compiled variant. It learns rim spacing from reliable paired image edges, requires a darker background-coloured plateau and coherent local edge evidence, and abstains on uncertain or irregular sections. V2 also identifies a sustained warm-metal transition through a soft, light-coloured halo, learns a representative narrow clearance from coherent arcs on the same coin, and removes only strongly supported muted exterior-coloured prefixes. It keeps a safety margin and does not assume every coin has a uniform rim. The corrected mask is intersected with the original detected mask; RGB samples and archived originals are untouched. Frame-contact and pre-transparent fallback handling is unchanged.

The pinned vendor revision is retained for client compatibility; the generated registry build hashes include the refinement source, so cache keys change without a new database or version selector. Existing benchmark approvals and historical output hashes describe their original build, not photographic acceptance of this update. The existing activation, authorization and rollback controls are unchanged. GitHub main is the delivery source, not evidence of OnSpace deployment.

## Production photograph request

1. Keep the original locally and in existing canonical save flows. Never replace the capture URI with the cutout.
2. Upload the **unmodified JPEG/PNG original bytes** to private bucket `swish-edge-originals` at `<user_uuid>/<tenant_uuid>/<content-key>.jpg` (or `.png`), with `upsert:false`.
3. Download/read back those bytes. The integrated mobile service compares them byte-for-byte. Mobile reads `file://` through FileSystem/base64-arraybuffer, not fetch. Web can use Blob/ArrayBuffer.
4. Prepare an EXIF-oriented JPEG processing copy at longest side at most 1600px and at most 3 megapixels. The original is not resized. This step is the pre-existing scanner codec route.
5. Send:

```ts
const {data,error}=await existingClient.functions.invoke('swish-edge-remove-background', {
 body:{tenantId,nicheId:'coins',originalPath,imageDataUrl:'data:image/jpeg;base64,...'},
 signal,
});
```

No `versionId`, arbitrary source URL, module URL or engine override is accepted. `imageDataUrl` is limited to 4,000,000 characters; the built-in client limits its copies to 3,000,000 characters. Original bucket limit is 20 MB. The server independently downloads the caller-owned original and calculates raw-file SHA-256. The native client uses the existing SHA-256-of-base64 naming convention; NumisPath uses a raw-file SHA-256 content key. The archive filename is not a substitute for the server's independently verified raw-file source hash.

**Current archived-first input contract (source inspected 27 December 2026):** the server prefers the archived original bytes when `canUseArchivedOriginal` in `swishEdgeInput.ts` accepts the supported 8-bit JPEG/PNG, dimensions and orientation (64px minimum each dimension; at most 3 MP). Otherwise it uses the orientation-normalized bounded processing copy. The original remains immutable in either case. The actual decoded input is identified by `inputMode: 'archived-original' | 'bounded-copy'` and its raw `processingInputHash`; when archived-original is selected, this hash must equal `sourceHash`. A bounded copy is not pixel-for-pixel equivalent to the original sensor photograph. No synthetic coin detail or colour enhancement is introduced by the new core.

Ready response contains:

- `version: 'backgrounderase-3.0.0'`: retained historical StudioResult envelope, NOT a claim that the BackgroundErase provider ran.
- `engineVersion`, `engineBuildHash`, `runId`, `sourceHash`, `processingInputHash`, `inputMode`, `cacheKey`, `originalPath`.
- `transparentUri` / `variants.transparentPng`: genuine closely cropped transparent output from the frozen core.
- `enhancedUri` / `variants.whitePng`: white 1200px presentation, original-colour nearest-pixel sampling.
- `maskUri`, `variants.jpeg`.
- `quality.method: 'pixelhoover'`, `quality.presentationVersion: 'pixel-hoover-quad-2.0.2-white-1200'`.
- `quality.checks.sourceUnchanged`, `foregroundPresent`, `transparencyPresent`, `closeCrop`.
- `status: 'ready' | 'review'`, `approved:false`, warnings. Automated quality checks are not numismatic accuracy certification.

Accept only a ready, validated response. The current SWISH automatic coin path (`services/sharedImagePreparationService.ts`) and NumisPath (`src/lib/sharedEdgeCoin.ts`) retain the original on codec, storage, segmentation, unavailable deployment or review failure; **do not automatically invoke the legacy enhancer**. The legacy route remains for supported explicit manual/nonautomatic photographic operations, not a competing automatic coin engine. On 401/402/403/429, stop and surface the access/quota error; never route around a denial. Failure can consume the reserved photography allowance. Do not cache a legacy/manual result under an active Pixel Hoover engine version. See [27 December integration and parity audit](SWISH_NUMISPATH_PARITY_AUDIT_20261227.md) for observed source and failed release checks.

## Paired faces

For two ready Pixel Hoover faces send `{route:'combine',tenantId,nicheId:'coins',faceKeys:[obverse.cacheKey,reverse.cacheKey]}` to the SAME production endpoint. Returns genuine 2400×1200 `combinedPng` and `combinedJpeg`. The server reads saved successful runs belonging to the caller. Do not combine mixed legacy/Pixel Hoover keys. Existing legacy pairing remains on the legacy endpoint.

## Administrative operations

All are bodies to `swish-edge-evolution`:

- `{route:'overview',batchId?}`: versions, control, genuine history, fixtures, source associations, jobs, reviews, audit, private signed image URLs and build hashes. Signed URLs expire in 15 minutes; refresh to renew.
- `{route:'register_photo',tenantId,originalPath}`: registers the administrator's own unmodified uploaded original.
- `{route:'attach_fixture',photoId,fixtureId}`: append-only photograph attachment. IDs are `coin-01-obverse` through `coin-08-reverse`; additional slots use `supplement-name`.
- `{route:'suggest'}`: deterministic proposals from actual defects, ranked by actual approval/rejection history. No AI key or unrestricted generated code is used.
- `{route:'start',versionId,baselineId?}`: atomically freezes the complete fixture manifest and creates all per-image jobs and audit, including missing-image states. Concurrent starts cannot create two active batches for the same owner. Default baseline is `quad-2.0.2-production`.
- `{route:'step',batchId}`: one leased job, persisted result, comparison and images. Repeated calls resume after app closure. The final accepted job completes the batch atomically; an all-missing batch is finalized on its first step. `idle` alone is NOT a PASS.
- `{route:'cancel',batchId}`: stop the batch without deleting originals/results.
- `{route:'review',batchId,fixtureId,verdict:'approve'|'reject',notes}`: append-only per-face review. Missing/failed faces cannot be approved.
- `{route:'control',action:'experimental'|'promote'|'rollback'|'disable',versionId?,batchId?,reason,revision}`: explicit, audit-logged CAS control. Reason requires at least five characters. `disable` immediately returns scanner requests to the existing route. Promotion/compiled-version rollback require the complete current benchmark and explicit latest approval for every face, including supplements.

The outcome write and job completion share a single `swish_edge_commit_job` transaction. Expired/cancelled leases cannot record success; per-attempt artifact paths include the claim UUID and never overwrite previous output. Promotion requires real successful baseline and candidate runs for every current original, explicit face approval, source revision, a consistent engine build hash per version and a match against the currently deployed static registry. A ready job status alone cannot activate production.

Versions compiled initially:

1. `quad-2.0.2-production`: exact pinned production core, alias adaptation only.
2. `evolution-2.0.2-baseline`: independent source copy with identical parameters.
3. `evolution-2.0.2-smooth-3.2`: only DP smoothness penalty changes from 2.8 to 3.2.
4. `evolution-2.0.2-taper-12`: only shadow plateau taper changes from 10 to 12 degrees.

The latest selected experimental pointer does not change the production pointer. Experiments retain both successes and failures. Normalized alpha overlap and identical-PNG checks compare output shapes, not labelled ground-truth segmentation.

## Cross-repository clients and modules

NumisPath, SWISHWeb and isolated APK clients use this exact same backend, authentication and body/response contract. No additional background-removal endpoint should be created. This session changes only the current repository's shared processing service and Master Admin presentation. Other repositories must implement the calls above and update their StudioResult validation. Do not switch workspace identity, backend or app signing.

Independently developed modules must implement `EdgeProcessingModule` from `supabase/functions/_shared/swishEdgeModules.ts`, be supplied as reviewed source, use static imports only, and receive a new immutable version ID plus registry migration and build-time import. Run the full 16-face-plus-supplement benchmark before promotion. Required migration order: `20261220100000_swish_edge_evolution.sql`, `20261220110000_swish_edge_collector_archive.sql`, `20261220120000_swish_edge_transaction_safety.sql`. These schema changes are already applied in this editor session; deploy the matching function graph without blindly re-running the initial non-idempotent policy creation. The current reviewed module registry is empty: no independently supplied module has been installed or evaluated. The interface deliberately does not permit executing uploaded TS in a secret-bearing function.
