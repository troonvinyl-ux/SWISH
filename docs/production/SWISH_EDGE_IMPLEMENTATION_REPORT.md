# SWISH Edge implementation report — 20 December 2026

## Actual completion state

The backend data model, immutable Storage policies, bounded job/control RPCs, shared production entry point, separate admin experiment entry point, shared scanner routing integration, Master Admin panel, exact-source build adapter, regression tests and external integration contract have been implemented.

**This is not a live photographic acceptance or deployment certificate.** The editor has no shell, GitHub dispatch, commit/push, deployed-function POST invocation, native build or authenticated-device execution tool. Consequently the generated vendor graph has not been materialized/executed in this session, no genuine new cutout has been produced here, and deployed function revisions cannot be independently confirmed. The production activation gate remains OFF. Existing scanner processing remains operational rather than switching to an unverified implementation.

## Applied live database changes

All three migrations were applied successfully to the existing OnSpace Cloud database:

- `supabase/migrations/20261220100000_swish_edge_evolution.sql`.
- `supabase/migrations/20261220110000_swish_edge_collector_archive.sql`.
- `supabase/migrations/20261220120000_swish_edge_transaction_safety.sql` (continuation: atomic creation/outcome writes, lease invalidation, genuine compiled promotion evidence and additional private Storage boundaries).

New RLS tables: `swish_edge_versions`, `swish_edge_control`, `swish_edge_photos`, `swish_edge_fixtures`, `swish_edge_fixture_images`, `swish_edge_batches`, `swish_edge_jobs`, `swish_edge_runs`, `swish_edge_reviews`, `swish_edge_events`, `swish_edge_usage`.

New RPCs: `swish_edge_reserve`, `swish_edge_claim`, `swish_edge_finish_job`, `swish_edge_set_control`, `swish_edge_original_path_allowed`, `swish_edge_start_batch`, `swish_edge_commit_job`. The last two are service-role-only; ordinary users cannot create jobs or submit synthetic outcomes.

New private buckets: `swish-edge-originals` (20 MB JPEG/PNG originals) and `swish-edge-experiments` (5 MB PNG/JPEG artifacts). Ordinary authenticated/anonymous users cannot update/delete either bucket. Original uploads use caller-owned user/tenant paths, membership checks and a 60-new-originals/hour limit. Existing `item-originals`, canonical item data and existing immutable capture policies were not replaced.

The pre-existing restrictive collector Storage policy originally rejected every unfamiliar bucket. The second migration adds a narrow, validated `swish-edge-originals` path exception while retaining the old function and all other collector restrictions. It does not create inventory before save, change free collection capacity, confer paid access or permit experiments for collectors.

Four immutable version records are present, with production disabled and the experimental pointer at the baseline clone. Sixteen required face slots exist. There are **zero supplied benchmark originals and zero actual processing runs** in these new tables.

## Implemented functions and processing files

- `supabase/functions/swish-edge-remove-background/index.ts`: one shared production route, authorised original/readback, source hash, pinned-core call, real transparent/white/mask/JPEG artifact writes, paired faces and persisted processing outcomes.
- `supabase/functions/swish-edge-evolution/index.ts`: trusted-owner-only snapshot, original registration, benchmark attachments, bounded proposals, review-ranked learning history, full-manifest jobs, single-step lease execution, failure retention, cancel, per-face review and explicit promotion/rollback.
- `_shared/swishEdgeEngine.ts`: codec/export adapter, source immutability/alpha/crop checks, version allowlist, output comparison and paired presentation. It never substitutes the old SWISH segmenter for the new production core.
- `_shared/swishEdgeAuthorization.ts`: existing SWISH session, role, current coin module, membership, collector usage and distributed rate checks.
- `_shared/swishEdgeStorage.ts`: immutable original metadata and artifact readback, signed private URLs.
- `_shared/swishEdgeModules.ts`: reviewed independent module contract, source-pixel safety validation and empty registry awaiting actual supplied modules.

The staged vendor files under `docs/vendor/pixel-hoover-2.0.2` are unchanged. `scripts/prepare-swish-edge.mjs` validates all 20 Git-blob checksums before copying files into `.swish-build/edge/supabase/functions/_shared/pixelHoover/<version>/`. Only alias paths become explicit relative TypeScript imports. Production and the independent experimental baseline have identical source-hash expectations. Candidate copies alter exactly one reviewed constant each: smoothness 2.8→3.2 or shadow taper 10→12. Runtime TS evaluation, arbitrary uploads, third-party removal APIs and AI-generated code are not used.

**Deploy the materialized graph, not the editor's unmaterialized entry files.** A compile-time marker binds the generated static registry. Without it the entry point reports `built:false` / rejects processing; it never fabricates a cutout. The output's `engine-build-evidence.json` records generated source hashes but does not claim photographic acceptance.

## Application changes

- `services/swishEdgeService.ts`: authenticated API contract, byte-preserving original archive/readback, route-control read and administrative data calls.
- `services/sharedImagePreparationService.ts`: central coin processing route selection, version-aware cache keys, readiness validation and explicit per-request rollback to the existing route on processing/review failure. 401/403/429 do not route around denials.
- `shared/smartStudio.ts` and its byte-identical Edge mirror: additive `pixelhoover` provenance validation and available/selected image integration; existing provenance rules remain.
- `contexts/EdgeEvolutionContext.tsx`, `hooks/useEdgeEvolutionController.ts`, `hooks/useEdgeEvolution.ts`: shared admin state and actions.
- `components/feature/EdgeEvolutionPanel.tsx`: real versions/history, exact adjustments, originals/before/after, all benchmark slots, per-face approvals/rejections, controlled promotion and immediate existing-route rollback.
- `app/master-admin.tsx`: new owner-only Edge Evolution section, also reused by the isolated Master Admin application.
- `app/_layout.tsx` and `master-admin-app/_layout.tsx`: provider integration, preserving outermost AlertProvider and existing auth/state providers.

The central scanner hook call graph already enters `prepareObjectImage`; no camera/scanner controls, identification, valuation, inventory creation, eBay calls, collection save handlers, native packages, app IDs or signing configuration were replaced.

## Verification actually executed

Live SQL readback passed:

1. All 11 new tables have RLS enabled.
2. Control/lease/quota RPCs deny authenticated/anonymous execute and allow service-role execute.
3. Both new buckets are private.
4. Four immutable update/delete Storage boundary policies exist.
5. Sixteen mandatory slots and four versions exist; production remains disabled.
6. Authenticated database role **without user/owner claims** sees one production version and route-control row, zero administrative fixtures and zero owner audit rows. This is a limited policy probe, not a real subscriber-device test.
7. A rollback-only test using an existing trusted-owner identity returned `PASS: missing benchmark activation denied`. No control update or user record modification survived this probe.
8. Narrow collector archive policy and guarded authenticated path function were applied; anonymous execute is revoked.

Anonymous web fetches of the two target function URLs returned no usable response evidence through the available fetch tool. They do not establish deployed status, JWT behavior or genuine processing.

## Regression and execution infrastructure provided, not executed here

- `scripts/swish-edge-build.test.mjs`: complete vendor checksums, isolated identical baseline hashes, distinct candidate hashes and corruption rejection.
- `supabase/tests/swish_edge_engine.test.ts`: executes the actual frozen core on the existing Flint obverse/reverse files; compares genuine baseline/clone PNG bytes; writes transparent, white, mask and timing/hash evidence. It fails on missing images or unusable outputs.
- `services/__tests__/swishEdgeIntegration.test.ts`: additive provenance checks, shared legacy fallback, security gates and mirror parity.
- `supabase/tests/swish_edge_readonly.sql`: live schema/policy inspection.
- `supabase/tests/swish_edge_missing_benchmark_rollback.sql`: repeatable negative activation probe.
- `.github/workflows/swish-edge-evolution.yml`: checksum/materialization, Deno graph compilation, genuine local photograph execution and retained deployment/evidence artifact; optional continuation of an existing live admin batch.
- `scripts/run-swish-edge-batch.mjs`: bounded authenticated external runner for persisted jobs after app closure.

No checksum-script PASS, Deno compile PASS, photographic PNG acceptance, full benchmark PASS, runtime cost, installed-device PASS, GitHub commit or deployment revision is claimed from this session.

## Durable adaptive behavior and limits

A batch freezes every required and supplemental photo reference and creates baseline/candidate jobs separately. A missing photo is `missing`, not PASS. One call leases one job for two minutes, with at most two lease attempts, 12 step/processing reservations per user/minute, at most 36 photographs and 72 jobs per batch. Original checksums and before/after artifacts remain stored for successful and unsuccessful experiments. An expired/crashed job can be resumed; completed results are not deleted. New modules/parameters are reviewed compiled versions, never unrestricted self-modifying code.

The proposal route uses real defects plus administrative approval/rejection counts to rank the bounded candidates. This is deliberate transparent rule-learning infrastructure, **not autonomous AI code evolution**. Every new compiled version must repeat the full current benchmark. Promotion checks all jobs and every latest per-face approval; changed/new photos invalidate old acceptance. Production is never automatically promoted.

No `pg_cron` / `pg_net` scheduler extension was returned by live preflight. Persistence does not mean jobs run themselves: use explicit app stepping or the supplied authenticated GitHub runner. No undocumented background scheduler is assumed.

Processing copies are bounded to 3 MP. Large unmodified benchmark originals fail rather than silently resize or count as successful; supply an explicit processing fixture and retain its full source separately if needed. Peak RSS/Edge CPU limits and actual costs must be measured on the deployed runtime. Runtime results contain measured elapsed time and artifact bytes plus an explicitly labelled buffer estimate; billing remains unmeasured, not zero.

## Remaining external execution and integration

1. Run **SWISH Edge verified core and photographic evidence** in GitHub on the current source. Inspect source hashes, compile result and actual Flint PNGs. Any checksum or photographic failure blocks deployment/activation.
2. Import the verified materialized function graph into the **existing OnSpace project** using the authorised deployment path. This editor has no function-deploy or GitHub-dispatch tool; a Supabase-project CLI target is not assumed. Preserve existing secrets. Both SQL migrations are already live; do not blindly reapply their create-policy statements.
3. Verify authenticated `status` and owner `overview` on the deployed endpoints, including `built:true`, source revision and compiled hashes. Supply all 16 benchmark originals and supplements through the admin attachment interface; run every job and inspect every face before promotion.
4. Independently test real owner/subscriber/collector sessions, tenant/niche denials, archive integrity, save/logout/login, old-route rollback and installed CoinFlip/NumisFlip behavior. No run demonstrating these device cases has been produced by this editor session.
5. Other NumisPath / SWISHWeb repositories and isolated clients must implement `SWISH_EDGE_INTEGRATION_CONTRACT.md`. No cross-repository files were changed here.
6. Supply independently developed learning modules for static review/version registration and full regression. No such module was supplied or installed in this session.
7. Commit/push and confirm GitHub main through the actual repository controls; no commit/push operation is available in this toolset.

## Continuation fixes and actual verification

The resumed work repaired atomic batch creation and outcome persistence, claim-specific artifact paths, stale/cancelled lease rejection, ready-job backing evidence, exact eight-coin face correlation, current compiled-build/source checks during promotion, and restrictive private Storage read/insert boundaries. Successful and unsuccessful outputs are retained without changing existing user records or production control. Source integrity checks and candidate separation remain unchanged.

The shared scanner now rejects mixed-engine face pairing and keeps manual hole/perspective/adjustment operations on the compatible existing route. Access, subscription and quota denials never invoke fallback. Native service timeouts use explicit AbortController/timer cleanup rather than relying on unsupported `AbortSignal.timeout`. Transparent edge pixels are correctly composited onto fully opaque white presentation images. Historical benchmark selection loads its own actual runs even after the recent-history window has moved on; the panel exposes explicit cancellation.

Live SQL assertions were executed without errors for the two new service-only RPCs, all 16 exact benchmark names, four restrictive private Storage policies, a disabled production route, null-owner rejection and missing-benchmark promotion rejection when a trusted owner exists. These are database safety assertions, not image-processing or device acceptance.

Added `services/__tests__/swishEdgeTransactionSafety.test.ts` and `supabase/tests/swish_edge_transaction_readonly.sql`; the GitHub workflow now includes the third migration and targeted Jest checks. Deno tests additionally require a real materialized core hash and validate opaque white compositing. Jest, Deno and photographic suites remain unexecuted here.

The backend log tool could not find `swish-edge-remove-background`, and the Live Preview request tool returned no requests. Neither result confirms deployment. Materialization/build, authenticated photographic execution and external deployment remain outstanding; no produced PNG, new native build, main-branch commit or complete benchmark PASS is claimed.

## Target endpoints, not confirmed deployed endpoints

`https://iwgaqieyoahmcjfziwga.backend.onspace.ai/functions/v1/swish-edge-remove-background`

`https://iwgaqieyoahmcjfziwga.backend.onspace.ai/functions/v1/swish-edge-evolution`

The exact request, result, signed-image, experiment, module and cross-repository contract is in `docs/production/SWISH_EDGE_INTEGRATION_CONTRACT.md`. Machine-readable actual observations are in `docs/production/swish-edge-verification.json`.
