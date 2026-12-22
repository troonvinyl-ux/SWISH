# NumisEdge Intelligence rollout
The existing authenticated swish-identify function remains the single identification route. No scanner, original storage, production background-removal code, pricing, entitlement or Numista credentials were changed.

## What is implemented
- Literal, separately indexed face observations and a bounded advisory feature-weight map; circularity, portraits, holes, borders and patina are not hard classifications. The existing two-pass vision provider reads the polar variants as OCR assistance; no new paid AI request is made.
- Analysis-only polar bands from uploaded JPEG/PNG copies; existing active swish_edge_control version and compiled production engine are reused if needed. Original bytes and inventory are not written. Opaque or rejected masks, unsupported formats, stored URLs, oversized input and unavailable engine fail back to the existing photos. Tilt is described through aspect ratio and shape-relative polar coordinates, not forced circle cropping.
- Separate face legends enter the existing four-query text discovery budget. An advisory matching bonus requires at least two literal tokens from each face to match the corresponding retrieved catalogue lettering (either face order). It cannot alone promote a sub-strong match. Existing physical contradiction and explicit N# lookup rules remain in place.
- Coin feedback proposals continue in ai_id_feedback. Only platform-owner-approved, tenant/specialist-scoped snapshots are consumed after the migration; if unavailable, coin learning fails closed. Unreviewed changes cannot alter approved snapshots. The owner-only swish_numisedge_review_feedback RPC approves or revokes a specific correction with review notes. This is human-reviewed examples, not automatic learning of parameters; no weight promotion/UI is included.

## Deployment gate
1. Apply the new migration on the existing OnSpace database, verify grants and owner/non-owner RPC behavior, and deploy the updated swish-identify. No new database.
2. Both NUMISEDGE_INTELLIGENCE_ENABLED and NUMISEDGE_POLAR_ENABLED are server environment settings, false unless explicitly set to true. Enable intelligence in a controlled environment first; benchmark the existing set of 16 photographs (eight coins), plus worn, holed, non-circular and two identical-face inputs. Compare catalogue identity, literal legend accuracy, confidence and independent physical contradictions to the current baseline.
3. Enable polar only after the active Edge version and image-copy pipeline are verified. Measure p50/p95 complete scan latency, supervisor cancellations and original hashes. Disable polar on timeout regressions. No production engine version is promoted or changed by either toggle.
4. Review feedback against real reference coins and holdout results before invoking the approval RPC. Do not treat the reviewer notes field as automatic proof of regression testing. Revoke inaccurate approved examples immediately.

## Test
node --test scripts/test-numisedge-intelligence.mjs
deno test --allow-env supabase/tests/numista_image_search.test.ts supabase/tests/numismatic_evidence.test.ts

Photographic validation, actual OCR accuracy, white-balance references, connected database migration and end-to-end OnSpace deployment require the real environment. No claim of a 20-second full scan or trained model is made.

## Large-phone-photo review
The automatic Edge review uses the archived original directly only when the original fits the existing decoder. Otherwise, the client produces a JPEG derivative with a maximum 1440px edge, stores it as an immutable, owner/photo/hash-scoped experimental artefact, and uses the same verified copy for the baseline and candidate. Original evidence is never overwritten. Experimental copy approval can only queue a benchmark, never change production. Ground-truth source-coordinate masks and frozen promotion benchmarks still require supported archived originals; a high-resolution benchmark face that cannot be decoded is not counted as a pass.
