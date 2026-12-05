---
# hello-terrain-jri8
title: Implement plate simulation next steps with scenario evidence
status: in-progress
type: feature
priority: normal
created_at: 2026-12-05T18:55:59Z
updated_at: 2026-12-05T23:24:10Z
---







Implement NEXT_STEPS.md A–F and two small fixes while preserving all passing checks and deferred physics. Record device, full level-8 baseline and final results, isolated conservation before/after suites, level agreement, and measured level-9 cost. Commit on fm/terrain-plate-scenarios; validation and fast-forward publication follow firstmate direction.

## Checklist

- [x] Record full level-8 baseline, device and reproducible harness.
- [ ] A: plate cooling, submarine volcanic preservation and sediment loading; targeted scenarios.
- [x] Small fixes: conservative crust spreading and visible ledger; targeted scenarios.
- [ ] B: isolated conservative movement and shortening commit, full suites before and after.
- [ ] C: exchange substeps, level agreement and measured level-9 cost.
- [ ] D: routed rivers and sediment base level, measured level-9 cost and targeted scenarios.
- [ ] E: plate bending and trenches; targeted scenarios.
- [ ] F: slab-depth arc flux and pre-break rift thinning; targeted scenarios.
- [ ] Final full suite, cross-level evidence, docs, checks and clean committed head.

## Setup

Isolated worktree verified. Base head recorded in task evidence directory. Dependencies and all four library package builds succeeded. No-mistakes doctor reports a live daemon and runnable validation agent. Full level-8 baseline is running on Chrome 145 SwiftShader; RTX 4090 is present on the Windows host, but the task browser currently uses software WebGPU.

Baseline reproduced at 718db8004cd5cf65a3bae453edf199669e5b6985: 62 pass, 42 fail, 4 deferred, 598.84 seconds total on Chrome 145 SwiftShader. Full JSON, environment and reproducible harness are in /home/kenny/projects/firstmate/data/terrain-plate-scenarios/.

A implementation is in progress. Level-8 hotspot improved from 4 pass / 4 fail to 8 pass / 0 fail; plume-head check remains deferred. Collision retains 9 passing checks after the spreading correction (belt 5,700 m; width 1,235 km). GDH1 cooling, sediment loading and submerged volcanic preservation are implemented. Margin subsidence currently regressed from 65.8% to 10.0% because its old pass was cooling rather than new sediment loading; the pile remains unchanged at 300 m. River/deposition work must resolve it before delivery. Planet depth remains outside target (5,470 m). Same-parameter level-9 hotspot run passed all eight modelled checks (199.74 s). Full pre-conservation suite: 65 pass, 39 fail, 4 deferred (596.03 s), recorded in SCENARIO_RESULTS.md and committed at b51acc33433a269ad63f684ced84ed319a2e9465.

B is blocked after repeated feature regressions despite passing mass-conservation invariants. The uncommitted spherical transport experiment preserves all nine collision passes and adds the sediment pass, but regresses hotspot peaks, transform displacement/area, and subduction ownership/continental retention. Stopped for Firstmate under launch rule 5. Full evidence and reproduction: /home/kenny/projects/firstmate/data/terrain-plate-scenarios/blocked.txt. B is not committed; C–F and final validation/publication remain outstanding.

Firstmate inbox 001 resolves the conservation block and directs independent iteration through A–F, validation and direct push. Resumed with isolated ownership and rotating-peak comparisons against the committed pre-B source; existing feature thresholds remain unchanged.


Isolated B comparisons identify and correct continental ownership and a scalar-condition slope-limiter bug. Ownership-only subduction improves from 39.1% to 102.8% expected with conserved continental rock. Independent volcanic peak retention improves from 4.5% to 22.1%, then 29.5% with bounded quadratic reconstruction; volume and nonnegativity checks pass. Transform now passes all seven modelled checks. Hotspot island height/continuous length, collision height/root and Andes crust retention still mismatch. Experiments and exact measurements are recorded in SCENARIO_RESULTS.md; next capture the full conservative checkpoint and continue independent exchange-substep work. B and the feature are not marked complete.


Conservation checkpoint committed as 6afd52cc3dacd95a61cff60fea7606aac8504785; its frozen full level-8 after-suite completed with 60 pass,44 fail,4 deferred in1385.71seconds, versus65/39/4 before B. Every result and regression is recorded in SCENARIO_RESULTS.md. It is a checkpoint, not a claim that B meets feature targets. Plain quadratic reconstruction regresses sharp continental margins in that full suite; a dimensionless smoothness/face-bound limiter is prepared as a separate B-only bundle for the next comparison. A cyclic-neighbour geometry optimization failed invariants and was rejected completely.

C implementation is prepared but unvalidated on GPU: one maximum-crust word in the existing counter buffer chooses an odd number of exchange-only substeps, replacing the three fixed exchange caps. Existing buffers are reused, physical aging runs once, advance is awaited, and reset/disposal generations cancel obsolete readbacks. Typecheck and lint pass. Pending: targeted features, conservation, level agreement and before/after level-9 frame cost.

D drainage graph is implemented but not wired into erosion. Actual erosion-fixture checks at levels8/9 have no cycles, conserve catchment area, and route 50.047%/50.005% west. Level9 graph uses80.9MB, builds in124ms, and warmed routing takes15–49ms on Node24 (CPU-only, while the SwiftShader suite runs). Browser transfer/full erosion costs remain to be measured. Benchmark sources/results remain in the task evidence directory.


B follow-up selected monotone continental/sediment contacts and a bounded hybrid for smooth volcanic piles after isolated comparison: affected tests 27 pass/12 fail/2 deferred; both uniform/converging inventories pass below 6.53e-9 error. All margin regressions caused by quadratic continental reconstruction are recovered. Collision and hotspot mismatches remain. C frozen source is now measuring the L9 before/after cost. D river prototype conserves material below 5e-9 in CPU L8/L9 experiments; integration and scenario verification remain pending.


C GPU validation completed: spherical-harmonic diffusion passes mass/bounds/amplitude at levels8/9; all four original level-agreement checks now pass. L9 mean frame cost rises1466.925→3977.183ms on SwiftShader. Targeted suite22/13/1: collision height/root recover but crust retention still fails; Andes crest position regresses; old range consistently too low/wide. Full details recorded. C is not marked complete while regressions remain.

D integrated frozen bundle is running its L9 benchmark and collision/rift/margin/erosion/levels tests. CPU-only rivers conserve total material below1e-8 and pass the seven physical erosion checks at L8/L9, but cross-resolution crest agreement fails strongly (L7/8/9 height shares28.1/47.2/73.6%). This remains open.

E and F experiments are prepared but unvalidated: exact Float32 boundary metadata carries trench distance and closing supply; age-dependent elastic flexure affects lower-plate basement consistently on CPU/GPU; arc feed derives from slab-depth geometry and boundary flux; distributed extensional transport thins bridging continent; coastal/arc conversion transfers existing cover instead of creating a root. Separate frozen D/E/arc/extension bundles preserve comparisons. Typecheck and focused lint pass; no feature-completion claim.


Found and reproduced a measurement bug: the east rift margin is scanned in descending x, but lengthOf summed signed spans, returning negative widths. Corrected physical length without changing the50–400km target; two regression tests pass via the new docs test command using existing workspace Vitest resolution. Saved baseline/pre-B remain failures; after-B and D sections satisfy the corrected two-sided width. Original results retained and retrospective numbers recorded in SCENARIO_RESULTS.md.
