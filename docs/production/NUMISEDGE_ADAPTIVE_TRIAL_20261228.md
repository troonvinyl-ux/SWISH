# Adaptive NumisEdge candidate — 28 December 2026

The existing frozen production detector is unchanged. This experiment runs the actual two committed SWISH detector cores locally, not a replacement NumisPath-only backend. No network, AI service, paid invocation, Edge deployment, registry change or approval.

## Method

The bounded read-only original-RGB sampler in `scripts/numisedge/adaptiveProfile.ts` compares robust centre and exterior colour/luminance statistics, background variability and angular shadow evidence. It describes **appearance**, never claims copper/bronze/silver chemical identity. Neutral or ambiguous high-contrast coins and green patina retain the reviewed production method. Warm copper/bronze-like subjects with a local cast-shadow cue or high chromatic but weak luminance separation propose unblurred Lab radial detection. Textured/mixed backgrounds, low separation and suspected label/support geometry abstain. A precision-label image must go through independently validated NPPS-1 marker geometry; it is not automatically cropped.

`scripts/numisedge/adaptiveTrial.ts` actually executes the chosen detector for offline review and returns no cutout for review classifications. Render from original RGB; no forced circle, interior erosion, colour enhancement, synthesized missing areas or change to the original file. The existing vendor contour and renderer are reused. The sampler assumes a reasonably centred subject and is not a validated metal-ID model. It must not be enabled for users yet.

## Reproduce

Node 24: `node scripts/benchmark-numisedge-adaptive.mjs`. Eleven synthetic masks, source-coordinate projection and exact opaque RGB comparison; source SHA-256 checked unchanged. The previously reported five-fixture baseline benchmark also ran unchanged. The candidate selects the profile without reading the ground truth, and assertions reject additional loss greater than 0.25% or the baseline loss and any synthetic selected-candidate IoU regression. These are development controls, not independent photographic validation.

| Synthetic fixture | Production IoU | Trial IoU | Coin pixel loss baseline → trial | Outcome |
|---|---:|---:|---:|---|
| Irregular grey | .9624 | .9624 | .03% → .03% | Baseline |
| Bronze cast shadow | .9395 | .9507 | 0% → 0% | Unblurred Lab |
| Similar-brightness warm metal/colour background | .9143 | .9577 | 4.28% → .04% | Unblurred Lab |
| Simulated label | .4260 | — | — | Review |
| Polygonal | .9415 | .9415 | 0% → 0% | Baseline |
| Copper on light background | .9449 | .9449 | 0% → 0% | Baseline |
| Silver-like on dark texture | .7297 | — | — | Review |
| Green-patina bronze | .9430 | .9430 | 0% → 0% | Baseline |
| Very dark similar background | Failed | — | — | Review |
| Copper on warm background | .9380 | .9566 | 1.78% → 0% | Unblurred Lab |
| Silver-like on light background | .9440 | .9440 | 0% → 0% | Baseline |

Bronze cast-shadow background retention was 1.93% → 1.55%. Green-patina early unblurred experiment lost genuine pixels, so the candidate deliberately retains baseline for that case. The textured silver sample retained 11.17% background in baseline: review is honest abstention, not successful removal.

## Next gate

Run the 16 archived front/back originals, plus independent dark, white, coloured and textured backgrounds and validated precision labels, with manually traced source masks. Include off-centre, low-contrast, holed and polygonal coins. Compare lost coin pixels, retained background, boundary accuracy, RGB invariance and processing latency. Include failure/abstention rates and do not select the best method using ground truth at runtime. Approve per-face results; only then register and deploy a new reviewed build to the existing OnSpace shared endpoint with rollback. No new frontend detector, DB or provider.

## Owner Learning Lab integration

In SWISH main: Coin Image Studio → NumisEdge Learning Lab (existing Edge Evolution panel) → **Open adaptive benchmark** → **Run adaptive benchmark / resume**. The panel reads the existing sixteen required face slots and up to twenty supplements, scoped to the owner's own archived photos. Attach missing originals in Engine activation & history. The benchmark progresses one photo per request and can pause after the active photo; refresh/resume uses saved outcomes, and a failed face can be rerun from its detail. Each face shows original, frozen Quad 2.0.2, adaptive transparent PNG, detected appearance, reason and timing. If the active route is not Quad, the panel explicitly labels the frozen reference. Possible labels, weak separation and textured scenes may abstain with no adaptive output. Original hashes and radial retained RGB are verified; the shared decoder accepts only eligible JPEG/PNG up to 3 MP/20 MB. Larger originals are not silently downsampled; the face reports failure. No verified ground-truth mask scoring is implied by visual approval.

The owner-only `adaptive_overview`, `adaptive_detail`, `adaptive_run`, `adaptive_review` routes reuse the existing `swish-edge-evolution` function, private experiment storage and append-only audit events. Results bind the owner, candidate revision, frozen build hash, exact selected attachment ID and archived source SHA-256; new attachments or new builds cannot inherit a visual approval. Signed URLs are temporary. A visual approval requires two ready outputs and explicit rim/interior confirmation. The UI identifies missing slots, duplicate hashes, failed/abstained faces and incomplete approvals. A saved approval is not an activation request and cannot be used by the existing promotion RPC. There are no schema changes, production engine registrations, new providers or production control writes. Bump the candidate revision whenever its code or detector parameters change.

Deployment prerequisite: build/verify this SWISH revision and deploy the updated owner-only `swish-edge-evolution` graph to the existing OnSpace project, and load the corresponding SWISH admin build. Do not deploy the remove-background function or promote the candidate for this trial. The offline CI test exercises the synthetic comparison and a mocked owner/API persistence flow; live archived originals, actual owner session, physical device and independently verified masks still require validation.
