# NumisEdge rim analysis — 28 December 2026

Scope: SWISH main at b5040fe2a714559595ae1afa0dc772bb06ff1879; SwishWeb-v2 client read-only. No OnSpace invocation, credits, migration, deployment, pointer change, or photographic approval. The only product change is the Learning Lab review presentation.

## Findings

- The blue/teal detector PNG is a false-colour visualization, not an image re-ingested by segmentation. In `swishEdgeLearningEngine.ts`, `labPreview` packs Lab L, a+128 and b+128 into RGB. The parameterized detector receives the working raster from `analysisLayer` (RGB transformations are optional and non-default). The radial detector downsamples to 380 px by default, converts to Lab and applies a 3x3 blur. The numerical Lab values drive background distance, luminance Sobel gradients, ring sampling, morphology, polar tracing and DP rim tracking. The production studio selects chromatic-paper, bright-metal or radial paths; it never invokes the parameterized Learning Lab or reads its sliders.
- Production `swish-edge-remove-background/index.ts` chooses immutable archived original bytes when eligible, otherwise an orientation-normalized bounded processing copy. The output is sampled from this unmodified decoded raster; it does not sample the teal preview. Web V2 `src/lib/numisEdge.ts`, `numisEdgeOriginal.ts`, `numisEdgeInput.ts` and `numisEdgeContract.ts` archive/read back the bytes, invoke the shared production function and require ready, verified output with matching source hash, version/build and scope. No new server or database is needed.
- The baseline Learning Lab shows an intermediate fence over the original with its production cutout, but `cutoutFromFence` can apply the adaptive dual-rim correction before rendering. Consequently the displayed boundary and pre-refinement source mask need not describe the final alpha. The existing baseline sourceMaskExact check compares rendered PNG hashes, not that source-coordinate mask directly. The UI now makes this boundary limitation explicit, prioritises original/cutout/final alpha and hides diagnostic channels by default. Correcting baseline evidence and aligning parameter candidates with the same source mask needs separate revision/cache handling and real mask tests; no evidence or approval gate has been loosened.

## Offline reproduction

Run Node 22.18+ (executed here on Node 24.24.0):

    node scripts/benchmark-numisedge-rim.mjs
    node --test scripts/numisedge-review-contract.test.mjs

The first script executes the actual committed production and experimental detector cores directly on five synthetic 240 px inputs with analytically known coin masks. It scores source-coordinate projected opaque alpha, checks every sampled opaque RGB triplet against the original, and hashes the source before/after each run. It exercises 32 method/fixture combinations, including a simulated known label square crop. This is not the 16-face photographic acceptance battery; it does not exercise archive/network/codec or actual label-corner recognition. The Flint originals named in the existing photographic test are not present on inspected main; the user screenshot is not an untouched source photograph.

Mask intersection over union (1 is ideal), rounded:

| Fixture | Production | Blurred Lab radial | Unblurred Lab radial | Luminance | Gradient-weighted | Unblurred combined |
|---|---:|---:|---:|---:|---:|---:|
| Irregular grey | .9624 | .9624 | .8646 | .8645 | .0060 | .8655 |
| Bronze shadow | .9395 | .9395 | .9507 | .9440 | .9475 | .9477 |
| Near-luminance colour | .9143 | .9143 | .9577 | .9715 | .9577 | .9577 |
| Simulated label | .4260 | .0236 | .0000 | .0000 | .0000 | .0000 |
| Polygonal | .9415 | .9415 | .9537 | .9520 | .9522 | .9522 |

On the simulated label the already-known square interior crop (not automatic calibration) plus unblurred combined channels returned .9558 IoU, 0% coin loss and 1.39% background retention; the known crop with the blurred baseline returned .0321 IoU. Production on the full simulated label returned .4260 IoU and retained 40.64% of background. The geometry and edge mode interact; neither label crop alone nor removal of blur alone is validated. In the irregular grey fixture unblurred Lab lost 11.93% of coin pixels vs .03% for production. The bronze shadow fixture benefited from unblurred Lab with no coin loss. No single parameter choice is safe across all these cases.

## Next gate

Use the actual archived unmodified obverse/reverse files, plus separate NumisPrecision measurement photos and independently traced ground-truth masks. Validate the physical 45 mm square corners and perspective before cropping; retain the measurement image separately from primary listing faces. Compare foreground loss, false foreground, boundary error and original RGB for every irregular, polygonal and regular coin. An uncertain measurement, frame contact or damaged rim must abstain rather than force a circle. Do not promote or replace production without the complete photographic benchmark and Nick's explicit approval.
