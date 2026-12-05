# Plate simulation scenario measurements

Baseline: `718db8004cd5cf65a3bae453edf199669e5b6985`, 2026-12-05. All 12 scenarios at level 8 reproduce the working plan: **62 pass, 42 fail, 4 not modelled**. Total runner time: **598.84 seconds**.

Device: Linux WSL2, Chrome 145, WebGPU **SwiftShader software fallback**. The host has an NVIDIA RTX 4090 (driver 610.88), but it was not the browser adapter. These are software timings and do not establish hardware real-time performance.

## Reproduction

Use the docs Tectonic Feature Tests page, select level 8, and run all tests. The recorded run uses the same `createRunner` and `FEATURE_TESTS` exports in a stand-alone browser harness, with a fresh renderer and each scenario reset before running. No thresholds or scenario fixtures changed.

The task evidence directory `/home/kenny/projects/firstmate/data/terrain-plate-scenarios/` contains `harness.ts`, `serve.mjs`, `browser.sh`, `environment.json`, the baseline bundle SHA-256, and the complete JSON including cross-sections. `runScenarios(8, [], "baseline")` runs the full suite and saves each completed result.

## Baseline checks

| Scenario | Pass | Fail | Not modelled | Seconds | Steps |
|---|---:|---:|---:|---:|---:|
| ridge | 6 | 1 | 0 | 36.06 | 303 |
| andes | 6 | 7 | 0 | 34.58 | 303 |
| island-arc | 6 | 3 | 0 | 34.45 | 303 |
| collision | 9 | 2 | 0 | 30.10 | 303 |
| rift | 6 | 3 | 0 | 40.85 | 378 |
| margin | 6 | 5 | 1 | 104.30 | 908 |
| hotspot | 4 | 4 | 1 | 34.64 | 303 |
| transform | 6 | 1 | 1 | 26.21 | 227 |
| accretion | 3 | 3 | 0 | 18.58 | 189 |
| erosion | 4 | 3 | 1 | 52.41 | 454 |
| levels | 1 | 3 | 0 | 12.70 | 400 |
| planet | 5 | 7 | 0 | 173.95 | 1512 |

### ridge

| Check | Measured | Target | Result |
|---|---|---|---|
| New sea floor on each side matches what the plates opened | 1297 km and 1195 km | 1034 km to 1366 km each | pass |
| Age of the floor grows evenly away from the ridge (mean error) | 2 Myr | at most 3 Myr | pass |
| Old floor left stranded inside the new | 0.0% | at most 1.0% | pass |
| Depth of the ridge crest | 2,430 m | 2,300 m to 2,900 m | pass |
| Floor 28 to 40 million years old lies deeper than floor under 8 by | 1,430 m | 1,100 m to 1,700 m | pass |
| No land or continental crust is made | 0 km | at most 0 km | pass |
| The ridge is broken into segments offset along transform faults | 5 km | at least 100 km | fail |

### andes

| Check | Measured | Target | Result |
|---|---|---|---|
| The sea floor goes under, not the continent (share of what was swallowed) | 97.1% | 85.0% to 110.0% | pass |
| A trench runs along the boundary, deeper than the floor beside it | -100 m | 1,500 m to 5,000 m | fail |
| A narrow shelf off the coast, as on an active margin | 0 km | 5 km to 120 km | fail |
| Height of the range (averaged along it) | 670 m | 3,000 m to 5,500 m | fail |
| Width of the range above 1,500 m | 0 km | 150 km to 700 km | fail |
| Crest stands this far inland of the boundary | 232 km | 100 km to 500 km | pass |
| Thickest crust under the range | 39 km | 50 km to 75 km | fail |
| Volcanoes sit this far inland of the boundary | 73 km | 100 km to 400 km | fail |
| The volcanic line is this wide | 132 km | at most 250 km | pass |
| Sediment scraped off at the edge is thicker than what arrives by | 2.62× | at least 3.00× | fail |
| The interior, 1,500 km and more inland, stays low | 300 m | at most 800 m | pass |
| Area of continent kept | 100.5% | 97.0% to 108.0% | pass |
| Continental crust kept | 102.0% | 98.0% to 106.0% | pass |

### island-arc

| Check | Measured | Target | Result |
|---|---|---|---|
| The older plate is the one that goes under (share of what was swallowed) | 96.5% | 85.0% to 110.0% | pass |
| A trench runs along the boundary, deeper than the floor beside it | 10 m | 1,500 m to 5,000 m | fail |
| Volcanoes sit this far behind the boundary | 97 km | 100 km to 350 km | fail |
| The volcanic line is this wide | 243 km | at most 250 km | pass |
| Separate islands along 4,000 km of the arc | 5 | at least 3 | pass |
| Share of the arc that stands above the sea | 4.4% | 3.0% to 60.0% | pass |
| Volcanic rock on the rest of the upper plate (mean thickness) | 0 m | at most 50 m | pass |
| A back-arc basin opens: youngest floor behind the arc | 70 Myr | at most 20 Myr | fail |
| No continent appears | 0.0% | at most 0.1% | pass |

### collision

| Check | Measured | Target | Result |
|---|---|---|---|
| Sea floor left between the continents | 0 km | at most 44 km | pass |
| Joins between the two plates across the belt | 1 | 1 to 1 | pass |
| Continental crust kept, whole planet | 95.0% | 97.0% to 103.0% | fail |
| Crust kept on the line across the bench | 97.9% | 92.0% to 108.0% | pass |
| Height of the belt (averaged along it) | 5,770 m | 4,000 m to 6,000 m | pass |
| Highest single point | 6,110 m | at most 9,000 m | pass |
| Width of the belt above 2,000 m | 1213 km | 300 km to 1500 km | pass |
| Thickest crust under the belt | 73 km | 55 km to 80 km | pass |
| The interiors, 1,500 km and more from the join, stay low | 230 m | at most 800 m | pass |
| The plates slow once the continents meet (closing speed against the start) | 12.5% | at most 60.0% | pass |
| Sediment shed from the belt, thickest pile | 850 m | at least 1,000 m | fail |

### rift

| Check | Measured | Target | Result |
|---|---|---|---|
| Width of the new ocean | 2161 km | 1700 km to 2300 km | pass |
| The ridge is this far from half way | 20 km | at most 200 km | pass |
| Oldest floor in the new ocean | 48 Myr | 40 Myr to 53 Myr | pass |
| Area of continent kept | 99.0% | 97.0% to 103.0% | pass |
| No mountains on either new coast (highest ground within 500 km) | 300 m and 300 m | at most 1,500 m each | pass |
| Shelf: sea shallower than 200 m off each coast | 44 km and 0 km | 30 km to 400 km each | fail |
| Slope: from the shelf edge down to 3,000 m | 154 km and 66 km | 15 km to 200 km each | pass |
| Stretched crust, thinner than 30 km, under each margin | 110 km and 22 km | 50 km to 400 km each | fail |
| Sediment piled against each margin, thickest | 0 m and 0 m | at least 500 m each | fail |

### margin

| Check | Measured | Target | Result |
|---|---|---|---|
| Width of the shelf | 66 km and 110 km | 30 km to 400 km each | pass |
| Depth of the water at the shelf break | 920 m and 1,380 m | 60 m to 250 m each | fail |
| Tilt of the shelf | 0.6° and 0.6° | 0.0° to 0.5° each | fail |
| Tilt of the slope, from the break down to 3,000 m | 1.8° and 1.2° | 1.0° to 10.0° each | pass |
| Sediment under the margin, thickest | 300 m and 300 m | at least 2,000 m each | fail |
| Share of the rock worn off the continent that rests on its margins | 33.8% | at least 50.0% | fail |
| Rock kept: crust and sediment together | 100.0% | 98.0% to 102.0% | pass |
| A rise: sediment at the foot of the slope against the open floor | 1.00× and 1.00× | at least 2.00× each | fail |
| The rock under the pile sinks beneath its weight (share of the pile's thickness) | 65.8% | 30.0% to 80.0% | pass |
| The shore has stayed near where it was | 44 km and 60 km away | at most 200 km each | pass |
| A quiet margin: volcanic rock made, thickest | 0 m | at most 50 m | pass |
| Shelves drowned and laid bare as the sea rises and falls | not measurable | Sea level here never changes; on Earth it stood 100 to 120 m lower in the last ice age and most shelves were dry land | not modelled |

### hotspot

| Check | Measured | Target | Result |
|---|---|---|---|
| Length of the track against how far the plate travelled | 56.4% | 80.0% to 115.0% | fail |
| Separate volcanoes along the track | 2 | at least 5 | fail |
| Longest unbroken stretch of volcano | 243 km | at most 400 km | pass |
| Width of the track | 44 km | at most 300 km | pass |
| Eruptions reach no farther from the plume than | 503 km | at most 400 km | fail |
| Height of the island over the plume | -4,710 m | 500 m to 4,500 m | fail |
| The old end of the chain is lower: pile there against the young end | 0.0% | at most 80.0% | pass |
| No island is left more than 1,500 km down the track | 0 km | at most 0 km | pass |
| A flood of lava where the plume first arrived | not measurable | Plumes here have no beginning: no plume head, so no plateau at the old end of a track | not modelled |

### transform

| Check | Measured | Target | Result |
|---|---|---|---|
| The two halves are out of line by | 1544 km | 1350 km to 1650 km | pass |
| Area of continent kept | 101.7% | 98.0% to 102.0% | pass |
| Continental crust kept | 102.7% | 98.0% to 102.0% | fail |
| Highest ground within 300 km of the fault | 660 m | at most 1,200 m | pass |
| Sea let in along the fault | 0.0% | at most 5.0% | pass |
| The fault strays from its line by | 30 km | at most 44 km | pass |
| Volcanic rock made, thickest | 0 m | at most 50 m | pass |
| Basins and ranges where the fault bends | not measurable | A fault here is the edge between cells; it has no bends of its own to pull apart or press together | not modelled |

### accretion

| Check | Measured | Target | Result |
|---|---|---|---|
| Island rock that ends up on the continent's plate, as volcanic rock or new crust | 29.3% | 50.0% to 110.0% | fail |
| Island rock still riding the sinking plate | 0.0% | at most 10.0% | pass |
| The continent's plate has grown seaward by | 33 km | 50 km to 400 km | fail |
| The sea floor behind carries on going under (share of what was swallowed) | 90.5% | 85.0% to 110.0% | pass |
| The continent loses no crust of its own | 101.3% | at least 98.0% | pass |
| In time the welded islands count as continent (crust under them) | none | at least 15 km | fail |

### erosion

| Check | Measured | Target | Result |
|---|---|---|---|
| Height left after 60 million years | 30.4% | 35.0% to 85.0% | fail |
| Rock kept: crust and sediment together | 100.0% | 98.0% to 102.0% | pass |
| Sediment shed to the west, as a share of all of it (the range is the same both ways) | 50.1% | 40.0% to 60.0% | pass |
| Width of the range against its width at the start | 3.86× | at most 1.60× | fail |
| Mean height of the lowlands | 350 m | 100 m to 700 m | pass |
| Share of the worn rock that reached the sea | 3.2% | at least 30.0% | fail |
| Crust left under the crest | 44 km | 40 km to 65 km | pass |
| Valleys cut into the range | not measurable | A cell has one height; there are no rivers, so no valleys or relief inside the range | not modelled |

### levels

| Check | Measured | Target | Result |
|---|---|---|---|
| Sea floor under a continent: crest height | 674 at level 8, 795 at level 7 (16% apart) | within 15% | fail |
| Sea floor under a continent: thickest crust | 39 at level 8, 40 at level 7 (1% apart) | within 15% | pass |
| An old range wears down: share of height left | 0.30 at level 8, 0.26 at level 7 (17% apart) | within 15% | fail |
| An old range wears down: width against the start | 3.86 at level 8, 5.14 at level 7 (29% apart) | within 15% | fail |

### planet

| Check | Measured | Target | Result |
|---|---|---|---|
| Land | 31.0% | 25.0% to 35.0% | pass |
| Continental crust, drowned or dry | 31.1% | 33.0% to 45.0% | fail |
| Two levels: the commonest heights between them are this rare against the two peaks | 0.3% | at most 50.0% | pass |
| Mean height of the land | 610 m | 600 m to 1,000 m | pass |
| Land above 3,000 m | 0.0% | 0.5% to 5.0% | fail |
| Highest point | 1,230 m | 6,000 m to 9,500 m | fail |
| Mean depth of the sea | 6,150 m | 3,300 m to 4,100 m | fail |
| Sea shallower than 200 m | 0.1% | 4.0% to 12.0% | fail |
| Continental crust that lies under the sea: the margins | 0.3% | 15.0% to 35.0% | fail |
| Rock kept: crust and sediment together | 102.5% | 95.0% to 105.0% | pass |
| Plates | 11 | 6 to 20 | pass |
| Median plate speed | 1.9 cm/yr | 2.0 cm/yr to 8.0 cm/yr | fail |

## Deferred physics

Back-arc basins, ridge segmentation and fracture zones, plume heads, subduction initiation, and sea-level change remain deferred. Their existing failing or not-modelled checks remain visible.

## Validation baseline

All four library package builds pass. The docs typecheck passes after `pnpm --filter @hello-terrain/docs exec next typegen`. The initial directory lint invocation enumerated zero files and is not counted as lint evidence.

## Sea-floor and hotspot work

The first cooling/loading run preserved collision (9 passing checks), but exposed a margin regression: measured subsidence fell from 65.8% to 10.0% of the pile thickness. The old pass came from continued cooling, while the margin still receives no new sediment and its thickest pile stays at 300 m. This remains open for routed sediment transport. Mean ocean depth improved from 5,550 m to 5,470 m and remains outside the 3,300–4,100 m target.

The completed hotspot calibration retains submerged rock, erodes only exposed islands, removes the prescribed island-height ceiling, and uses a supply of one column unit/Myr. It adds no simulation passes or storage buffers. Both levels use identical physical rates and unchanged checks.

| Hotspot check | Level 8 | Level 9 |
|---|---|---|
| Length of the track against how far the plate travelled | 103.2% | 102.2% |
| Separate volcanoes along the track | 10 | 15 |
| Longest unbroken stretch of volcano | 353 km | 243 km |
| Width of the track | 88 km | 88 km |
| Eruptions reach no farther from the plume than | 326 km | 381 km |
| Height of the island over the plume | 1,190 m | 1,270 m |
| The old end of the chain is lower: pile there against the young end | 78.4% | 76.4% |
| No island is left more than 1,500 km down the track | 0 km | 0 km |
| A flood of lava where the plume first arrived | not measurable | not measurable |

Each level passes all 8 modelled checks; the plume-head check remains not modelled. Level 8: 35.23 s / 303 steps. Level 9: 199.74 s / 605 steps. Those runner times include setup, compilation, readbacks, measurements and maps; they are not isolated frame timings.

After the conservative spreading fix, collision still passes its original 9 checks: mean belt height 5,700 m, width above 2 km 1,235 km, maximum point 5,960 m, and maximum crust 73 km. Its existing crust-retention and sediment-pile failures remain open. `status()` now exposes the quantised ledger deficit and repayment.

## Immediately before the conservative movement change

Full level-8 suite, after the sea-floor changes and both small fixes: **65 pass, 39 fail, 4 not modelled**, 596.03 seconds. No original passing check was lost except margin subsidence, which remains explicitly open. Four hotspot failures are fixed. Collision retains all nine original passes.

### Before conservation: ridge

| Check | Measured | Target | Result |
|---|---|---|---|
| New sea floor on each side matches what the plates opened | 1297 km and 1195 km | 1034 km to 1366 km each | pass |
| Age of the floor grows evenly away from the ridge (mean error) | 2 Myr | at most 3 Myr | pass |
| Old floor left stranded inside the new | 0.0% | at most 1.0% | pass |
| Depth of the ridge crest | 2,840 m | 2,300 m to 2,900 m | pass |
| Floor 28 to 40 million years old lies deeper than floor under 8 by | 1,380 m | 1,100 m to 1,700 m | pass |
| No land or continental crust is made | 0 km | at most 0 km | pass |
| The ridge is broken into segments offset along transform faults | 5 km | at least 100 km | fail |

### Before conservation: andes

| Check | Measured | Target | Result |
|---|---|---|---|
| The sea floor goes under, not the continent (share of what was swallowed) | 97.1% | 85.0% to 110.0% | pass |
| A trench runs along the boundary, deeper than the floor beside it | -50 m | 1,500 m to 5,000 m | fail |
| A narrow shelf off the coast, as on an active margin | 0 km | 5 km to 120 km | fail |
| Height of the range (averaged along it) | 670 m | 3,000 m to 5,500 m | fail |
| Width of the range above 1,500 m | 0 km | 150 km to 700 km | fail |
| Crest stands this far inland of the boundary | 232 km | 100 km to 500 km | pass |
| Thickest crust under the range | 39 km | 50 km to 75 km | fail |
| Volcanoes sit this far inland of the boundary | 73 km | 100 km to 400 km | fail |
| The volcanic line is this wide | 132 km | at most 250 km | pass |
| Sediment scraped off at the edge is thicker than what arrives by | 2.62× | at least 3.00× | fail |
| The interior, 1,500 km and more inland, stays low | 300 m | at most 800 m | pass |
| Area of continent kept | 100.5% | 97.0% to 108.0% | pass |
| Continental crust kept | 102.0% | 98.0% to 106.0% | pass |

### Before conservation: island-arc

| Check | Measured | Target | Result |
|---|---|---|---|
| The older plate is the one that goes under (share of what was swallowed) | 96.5% | 85.0% to 110.0% | pass |
| A trench runs along the boundary, deeper than the floor beside it | 0 m | 1,500 m to 5,000 m | fail |
| Volcanoes sit this far behind the boundary | 98 km | 100 km to 350 km | fail |
| The volcanic line is this wide | 198 km | at most 250 km | pass |
| Separate islands along 4,000 km of the arc | 8 | at least 3 | pass |
| Share of the arc that stands above the sea | 13.7% | 3.0% to 60.0% | pass |
| Volcanic rock on the rest of the upper plate (mean thickness) | 0 m | at most 50 m | pass |
| A back-arc basin opens: youngest floor behind the arc | 70 Myr | at most 20 Myr | fail |
| No continent appears | 0.0% | at most 0.1% | pass |

### Before conservation: collision

| Check | Measured | Target | Result |
|---|---|---|---|
| Sea floor left between the continents | 0 km | at most 44 km | pass |
| Joins between the two plates across the belt | 1 | 1 to 1 | pass |
| Continental crust kept, whole planet | 95.0% | 97.0% to 103.0% | fail |
| Crust kept on the line across the bench | 97.9% | 92.0% to 108.0% | pass |
| Height of the belt (averaged along it) | 5,700 m | 4,000 m to 6,000 m | pass |
| Highest single point | 5,960 m | at most 9,000 m | pass |
| Width of the belt above 2,000 m | 1235 km | 300 km to 1500 km | pass |
| Thickest crust under the belt | 73 km | 55 km to 80 km | pass |
| The interiors, 1,500 km and more from the join, stay low | 240 m | at most 800 m | pass |
| The plates slow once the continents meet (closing speed against the start) | 12.6% | at most 60.0% | pass |
| Sediment shed from the belt, thickest pile | 840 m | at least 1,000 m | fail |

### Before conservation: rift

| Check | Measured | Target | Result |
|---|---|---|---|
| Width of the new ocean | 2161 km | 1700 km to 2300 km | pass |
| The ridge is this far from half way | 20 km | at most 200 km | pass |
| Oldest floor in the new ocean | 48 Myr | 40 Myr to 53 Myr | pass |
| Area of continent kept | 99.0% | 97.0% to 103.0% | pass |
| No mountains on either new coast (highest ground within 500 km) | 300 m and 300 m | at most 1,500 m each | pass |
| Shelf: sea shallower than 200 m off each coast | 0 km and 0 km | 30 km to 400 km each | fail |
| Slope: from the shelf edge down to 3,000 m | 198 km and 44 km | 15 km to 200 km each | pass |
| Stretched crust, thinner than 30 km, under each margin | 110 km and 22 km | 50 km to 400 km each | fail |
| Sediment piled against each margin, thickest | 0 m and 0 m | at least 500 m each | fail |

### Before conservation: margin

| Check | Measured | Target | Result |
|---|---|---|---|
| Width of the shelf | 66 km and 110 km | 30 km to 400 km each | pass |
| Depth of the water at the shelf break | 920 m and 1,380 m | 60 m to 250 m each | fail |
| Tilt of the shelf | 0.6° and 0.6° | 0.0° to 0.5° each | fail |
| Tilt of the slope, from the break down to 3,000 m | 1.6° and 1.1° | 1.0° to 10.0° each | pass |
| Sediment under the margin, thickest | 300 m and 300 m | at least 2,000 m each | fail |
| Share of the rock worn off the continent that rests on its margins | 36.3% | at least 50.0% | fail |
| Rock kept: crust and sediment together | 100.0% | 98.0% to 102.0% | pass |
| A rise: sediment at the foot of the slope against the open floor | 1.00× and 1.00× | at least 2.00× each | fail |
| The rock under the pile sinks beneath its weight (share of the pile's thickness) | 10.0% | 30.0% to 80.0% | fail |
| The shore has stayed near where it was | 44 km and 60 km away | at most 200 km each | pass |
| A quiet margin: volcanic rock made, thickest | 0 m | at most 50 m | pass |
| Shelves drowned and laid bare as the sea rises and falls | not measurable | Sea level here never changes; on Earth it stood 100 to 120 m lower in the last ice age and most shelves were dry land | not modelled |

### Before conservation: hotspot

| Check | Measured | Target | Result |
|---|---|---|---|
| Length of the track against how far the plate travelled | 103.2% | 80.0% to 115.0% | pass |
| Separate volcanoes along the track | 10 | at least 5 | pass |
| Longest unbroken stretch of volcano | 353 km | at most 400 km | pass |
| Width of the track | 88 km | at most 300 km | pass |
| Eruptions reach no farther from the plume than | 326 km | at most 400 km | pass |
| Height of the island over the plume | 1,190 m | 500 m to 4,500 m | pass |
| The old end of the chain is lower: pile there against the young end | 78.4% | at most 80.0% | pass |
| No island is left more than 1,500 km down the track | 0 km | at most 0 km | pass |
| A flood of lava where the plume first arrived | not measurable | Plumes here have no beginning: no plume head, so no plateau at the old end of a track | not modelled |

### Before conservation: transform

| Check | Measured | Target | Result |
|---|---|---|---|
| The two halves are out of line by | 1544 km | 1350 km to 1650 km | pass |
| Area of continent kept | 101.7% | 98.0% to 102.0% | pass |
| Continental crust kept | 102.7% | 98.0% to 102.0% | fail |
| Highest ground within 300 km of the fault | 660 m | at most 1,200 m | pass |
| Sea let in along the fault | 0.0% | at most 5.0% | pass |
| The fault strays from its line by | 30 km | at most 44 km | pass |
| Volcanic rock made, thickest | 0 m | at most 50 m | pass |
| Basins and ranges where the fault bends | not measurable | A fault here is the edge between cells; it has no bends of its own to pull apart or press together | not modelled |

### Before conservation: accretion

| Check | Measured | Target | Result |
|---|---|---|---|
| Island rock that ends up on the continent's plate, as volcanic rock or new crust | 42.5% | 50.0% to 110.0% | fail |
| Island rock still riding the sinking plate | 0.0% | at most 10.0% | pass |
| The continent's plate has grown seaward by | 11 km | 50 km to 400 km | fail |
| The sea floor behind carries on going under (share of what was swallowed) | 95.2% | 85.0% to 110.0% | pass |
| The continent loses no crust of its own | 102.1% | at least 98.0% | pass |
| In time the welded islands count as continent (crust under them) | none | at least 15 km | fail |

### Before conservation: erosion

| Check | Measured | Target | Result |
|---|---|---|---|
| Height left after 60 million years | 30.4% | 35.0% to 85.0% | fail |
| Rock kept: crust and sediment together | 100.0% | 98.0% to 102.0% | pass |
| Sediment shed to the west, as a share of all of it (the range is the same both ways) | 50.1% | 40.0% to 60.0% | pass |
| Width of the range against its width at the start | 3.86× | at most 1.60× | fail |
| Mean height of the lowlands | 350 m | 100 m to 700 m | pass |
| Share of the worn rock that reached the sea | 3.1% | at least 30.0% | fail |
| Crust left under the crest | 44 km | 40 km to 65 km | pass |
| Valleys cut into the range | not measurable | A cell has one height; there are no rivers, so no valleys or relief inside the range | not modelled |

### Before conservation: levels

| Check | Measured | Target | Result |
|---|---|---|---|
| Sea floor under a continent: crest height | 669 at level 8, 791 at level 7 (17% apart) | within 15% | fail |
| Sea floor under a continent: thickest crust | 39 at level 8, 40 at level 7 (1% apart) | within 15% | pass |
| An old range wears down: share of height left | 0.30 at level 8, 0.26 at level 7 (17% apart) | within 15% | fail |
| An old range wears down: width against the start | 3.86 at level 8, 5.14 at level 7 (29% apart) | within 15% | fail |

### Before conservation: planet

| Check | Measured | Target | Result |
|---|---|---|---|
| Land | 30.5% | 25.0% to 35.0% | pass |
| Continental crust, drowned or dry | 30.7% | 33.0% to 45.0% | fail |
| Two levels: the commonest heights between them are this rare against the two peaks | 0.3% | at most 50.0% | pass |
| Mean height of the land | 600 m | 600 m to 1,000 m | pass |
| Land above 3,000 m | 0.0% | 0.5% to 5.0% | fail |
| Highest point | 2,770 m | 6,000 m to 9,500 m | fail |
| Mean depth of the sea | 5,450 m | 3,300 m to 4,100 m | fail |
| Sea shallower than 200 m | 0.2% | 4.0% to 12.0% | fail |
| Continental crust that lies under the sea: the margins | 0.6% | 15.0% to 35.0% | fail |
| Rock kept: crust and sediment together | 100.9% | 95.0% to 105.0% | pass |
| Plates | 11 | 6 to 20 | pass |
| Median plate speed | 1.7 cm/yr | 2.0 cm/yr to 8.0 cm/yr | fail |

### Ledger diagnostics before conservation

| Scenario | Owed | Repaying |
|---|---:|---:|
| ridge | 0.000000 | 0.000000 |
| andes | -294.562500 | 0.000000 |
| island-arc | 0.000000 | 0.000000 |
| collision | 1534.120161 | 0.012724 |
| rift | 283.687500 | 0.000000 |
| margin | -1.687500 | 0.000000 |
| hotspot | 0.000000 | 0.000000 |
| transform | -128.619551 | 0.000000 |
| accretion | -247.750000 | 0.000000 |
| erosion | -0.875000 | 0.000000 |
| planet | -1110.590786 | 0.000000 |

Validation: docs typecheck passes. Explicit-file lint passes on all 45 existing plate-simulation TypeScript files. Cooling/load numerical checks cover monotonic sinking, the old-age limit, the young/old curve join, negative-age handling, submerged loading, emergent sediment and filling to sea level.


## Conservative transport: isolated diagnostics

These diagnostics disable erosion, spreading, shortening and magma. Each uses the same level-8 grid and a 40 Myr duration. They separate changes to plate ownership from numerical spreading of volcanic columns; they are additional invariants, not replacements for any feature target.

| Movement implementation | Volcanic peak retained | Gaussian width at end | Volume change at end | Subducted floor / expected | Continental rock retained |
|---|---:|---:|---:|---:|---:|
| Pre-B nearest parcel | 95.2% | 55.1 km | −1.69% (up to +8.61% during run) | 97.0% | 100.532% |
| Conservative edges, initial limiter | 4.5% | 286.4 km | −0.000006% | 39.1% | 100.000% |
| Correct continental donor ownership, otherwise same | — | — | — | 102.8% | 100.000% |
| Limiter applied independently to each column | 22.1% | 106.2 km | −0.000002% | — | — |
| Bounded quadratic reconstruction | 29.5% | 100.2 km | −0.000003% | — | — |

The original peak has Gaussian sigma 55 km and amplitude 4,800 m. It rides eastward at 8 cm/yr, with snapshots every 10 Myr; peak retention compares against the analytic peak sampled at the destination grid. The ownership run uses the Andes setup with all rock-changing rates off. `runTransportDiagnostics(8, "peak", label)` and `runTransportDiagnostics(8, "ownership", label)` reproduce these additional checks in the task harness.

Two specific errors were isolated. Continental material arriving in an ocean-owned cell could retain the ocean plate identity and create a false collision boundary; ownership now follows the largest arriving continental contribution when that cell becomes continent. Also, TSL `select` creates a scalar branch: using a vector condition made the volcanic slope limiter depend on the continental column, which is zero on sea floor. The per-column comparison established that error before trying the quadratic reconstruction.

The finite-volume edge flux uses the difference in the rigid-rotation stream function at shared face vertices. On all 262,146 level-8 cells, the CPU geometry check gives a maximum rigid-flow divergence residual of 1.42e−13 per Myr; the flat-hex approximation had a maximum residual of 0.578 per Myr. A separate uniform-column GPU run at level 6 preserves uniformity to 2.13e−5 relative error and all three total columns to 4.28e−9 or better. A converging two-continent run retains each column to 2.41e−9 or better, without negative columns.

Numerical diffusion remains measurable and is not claimed to be solved. The quadratic hotspot run retains five separate volcanoes and the correct track length, but its active island is −410 m (target 500–4,500 m) and its longest continuous volcanic stretch is 463 km (target at most 400 km). The transform passes all seven modelled checks: displacement 1,389 km, area 100.4%, crust 98.6%, highest ground 970 m. The combined ownership/linear-limiter run also exposes collision height/root regressions (7,100 m / 82 km) and an Andes crust-retention mismatch (97.8%). These remain open while exchange substeps and the remaining physical rules are implemented; no threshold has changed.

## Full conservative checkpoint at `6afd52cc3dacd95a61cff60fea7606aac8504785`

2026-12-05, same Chrome 145 SwiftShader adapter. The complete level-8 suite after the isolated conservation commit reports **60 pass, 44 fail, 4 not modelled**, in **1,385.71 seconds** (2.32× the pre-conservation runner time). This is an intermediate checkpoint with regressions, not a completion claim. The following hybrid limiter and exchange-substep work must recover the lost checks before delivery.

The frozen `harness-b-checkpoint.js` bundle ran independently of subsequent source edits. Its uniform-column gate passed again: maximum uniform error 2.13e−5, worst total-column error 4.28e−9, no negative columns. Full results are `after-conservation-level-8.json` and `.txt` in the evidence directory.

| Scenario | Pass | Fail | Not modelled | Seconds | Steps |
|---|---:|---:|---:|---:|---:|
| ridge | 6 | 1 | 0 | 62.13 | 303 |
| andes | 3 | 10 | 0 | 72.86 | 303 |
| island-arc | 6 | 3 | 0 | 63.67 | 303 |
| collision | 8 | 3 | 0 | 82.06 | 303 |
| rift | 6 | 3 | 0 | 85.39 | 378 |
| margin | 5 | 6 | 1 | 248.37 | 908 |
| hotspot | 6 | 2 | 1 | 75.78 | 303 |
| transform | 7 | 0 | 1 | 61.36 | 227 |
| accretion | 1 | 5 | 0 | 45.57 | 189 |
| erosion | 4 | 3 | 1 | 124.46 | 454 |
| levels | 2 | 2 | 0 | 32.77 | 400 |
| planet | 6 | 6 | 0 | 431.30 | 1512 |

### Conservative checkpoint: ridge

| Check | Measured | Target | Result |
|---|---|---|---|
| New sea floor on each side matches what the plates opened | 1297 km and 1195 km | 1034 km to 1366 km each | pass |
| Age of the floor grows evenly away from the ridge (mean error) | 2 Myr | at most 3 Myr | pass |
| Old floor left stranded inside the new | 0.0% | at most 1.0% | pass |
| Depth of the ridge crest | 2,840 m | 2,300 m to 2,900 m | pass |
| Floor 28 to 40 million years old lies deeper than floor under 8 by | 1,370 m | 1,100 m to 1,700 m | pass |
| No land or continental crust is made | 0 km | at most 0 km | pass |
| The ridge is broken into segments offset along transform faults | 5 km | at least 100 km | fail |

### Conservative checkpoint: andes

| Check | Measured | Target | Result |
|---|---|---|---|
| The sea floor goes under, not the continent (share of what was swallowed) | 82.0% | 85.0% to 110.0% | fail; regression |
| A trench runs along the boundary, deeper than the floor beside it | -0 m | 1,500 m to 5,000 m | fail |
| A narrow shelf off the coast, as on an active margin | 0 km | 5 km to 120 km | fail |
| Height of the range (averaged along it) | 820 m | 3,000 m to 5,500 m | fail |
| Width of the range above 1,500 m | 0 km | 150 km to 700 km | fail |
| Crest stands this far inland of the boundary | 187 km | 100 km to 500 km | pass |
| Thickest crust under the range | 40 km | 50 km to 75 km | fail |
| Volcanoes sit this far inland of the boundary | none | 100 km to 400 km | fail |
| The volcanic line is this wide | none | at most 250 km | fail; regression |
| Sediment scraped off at the edge is thicker than what arrives by | 4.54× | at least 3.00× | pass; fixed |
| The interior, 1,500 km and more inland, stays low | 300 m | at most 800 m | pass |
| Area of continent kept | 94.9% | 97.0% to 108.0% | fail; regression |
| Continental crust kept | 94.8% | 98.0% to 106.0% | fail; regression |

### Conservative checkpoint: island-arc

| Check | Measured | Target | Result |
|---|---|---|---|
| The older plate is the one that goes under (share of what was swallowed) | 96.5% | 85.0% to 110.0% | pass |
| A trench runs along the boundary, deeper than the floor beside it | 0 m | 1,500 m to 5,000 m | fail |
| Volcanoes sit this far behind the boundary | 153 km | 100 km to 350 km | pass; fixed |
| The volcanic line is this wide | 243 km | at most 250 km | pass |
| Separate islands along 4,000 km of the arc | 2 | at least 3 | fail; regression |
| Share of the arc that stands above the sea | 15.4% | 3.0% to 60.0% | pass |
| Volcanic rock on the rest of the upper plate (mean thickness) | 0 m | at most 50 m | pass |
| A back-arc basin opens: youngest floor behind the arc | 70 Myr | at most 20 Myr | fail |
| No continent appears | 0.0% | at most 0.1% | pass |

### Conservative checkpoint: collision

| Check | Measured | Target | Result |
|---|---|---|---|
| Sea floor left between the continents | 0 km | at most 44 km | pass |
| Joins between the two plates across the belt | 1 | 1 to 1 | pass |
| Continental crust kept, whole planet | 92.7% | 97.0% to 103.0% | fail |
| Crust kept on the line across the bench | 92.8% | 92.0% to 108.0% | pass |
| Height of the belt (averaged along it) | 7,050 m | 4,000 m to 6,000 m | fail; regression |
| Highest single point | 7,180 m | at most 9,000 m | pass |
| Width of the belt above 2,000 m | 948 km | 300 km to 1500 km | pass |
| Thickest crust under the belt | 81 km | 55 km to 80 km | fail; regression |
| The interiors, 1,500 km and more from the join, stay low | 130 m | at most 800 m | pass |
| The plates slow once the continents meet (closing speed against the start) | 10.3% | at most 60.0% | pass |
| Sediment shed from the belt, thickest pile | 3,650 m | at least 1,000 m | pass; fixed |

### Conservative checkpoint: rift

| Check | Measured | Target | Result |
|---|---|---|---|
| Width of the new ocean | 2007 km | 1700 km to 2300 km | pass |
| The ridge is this far from half way | 13 km | at most 200 km | pass |
| Oldest floor in the new ocean | 46 Myr | 40 Myr to 53 Myr | pass |
| Area of continent kept | 101.1% | 97.0% to 103.0% | pass |
| No mountains on either new coast (highest ground within 500 km) | 440 m and 440 m | at most 1,500 m each | pass |
| Shelf: sea shallower than 200 m off each coast | 22 km and 0 km | 30 km to 400 km each | fail |
| Slope: from the shelf edge down to 3,000 m | 110 km and 110 km | 15 km to 200 km each | pass |
| Stretched crust, thinner than 30 km, under each margin | 88 km and -22 km | 50 km to 400 km each | fail |
| Sediment piled against each margin, thickest | 0 m and 0 m | at least 500 m each | fail |

### Conservative checkpoint: margin

| Check | Measured | Target | Result |
|---|---|---|---|
| Width of the shelf | 66 km and 110 km | 30 km to 400 km each | pass |
| Depth of the water at the shelf break | 920 m and 1,380 m | 60 m to 250 m each | fail |
| Tilt of the shelf | 0.6° and 0.6° | 0.0° to 0.5° each | fail |
| Tilt of the slope, from the break down to 3,000 m | 1.6° and 1.1° | 1.0° to 10.0° each | pass |
| Sediment under the margin, thickest | 300 m and 300 m | at least 2,000 m each | fail |
| Share of the rock worn off the continent that rests on its margins | 36.3% | at least 50.0% | fail |
| Rock kept: crust and sediment together | 100.0% | 98.0% to 102.0% | pass |
| A rise: sediment at the foot of the slope against the open floor | 1.00× and 1.00× | at least 2.00× each | fail |
| The rock under the pile sinks beneath its weight (share of the pile's thickness) | 10.0% | 30.0% to 80.0% | fail |
| The shore has stayed near where it was | 44 km and 60 km away | at most 200 km each | pass |
| A quiet margin: volcanic rock made, thickest | 0 m | at most 50 m | pass |
| Shelves drowned and laid bare as the sea rises and falls | not measurable | Sea level here never changes; on Earth it stood 100 to 120 m lower in the last ice age and most shelves were dry land | not modelled |

### Conservative checkpoint: hotspot

| Check | Measured | Target | Result |
|---|---|---|---|
| Length of the track against how far the plate travelled | 103.2% | 80.0% to 115.0% | pass |
| Separate volcanoes along the track | 5 | at least 5 | pass |
| Longest unbroken stretch of volcano | 463 km | at most 400 km | fail; regression |
| Width of the track | 176 km | at most 300 km | pass |
| Eruptions reach no farther from the plume than | 282 km | at most 400 km | pass |
| Height of the island over the plume | -410 m | 500 m to 4,500 m | fail; regression |
| The old end of the chain is lower: pile there against the young end | 64.4% | at most 80.0% | pass |
| No island is left more than 1,500 km down the track | 0 km | at most 0 km | pass |
| A flood of lava where the plume first arrived | not measurable | Plumes here have no beginning: no plume head, so no plateau at the old end of a track | not modelled |

### Conservative checkpoint: transform

| Check | Measured | Target | Result |
|---|---|---|---|
| The two halves are out of line by | 1389 km | 1350 km to 1650 km | pass |
| Area of continent kept | 100.4% | 98.0% to 102.0% | pass |
| Continental crust kept | 98.6% | 98.0% to 102.0% | pass; fixed |
| Highest ground within 300 km of the fault | 970 m | at most 1,200 m | pass |
| Sea let in along the fault | 0.0% | at most 5.0% | pass |
| The fault strays from its line by | 30 km | at most 44 km | pass |
| Volcanic rock made, thickest | 0 m | at most 50 m | pass |
| Basins and ranges where the fault bends | not measurable | A fault here is the edge between cells; it has no bends of its own to pull apart or press together | not modelled |

### Conservative checkpoint: accretion

| Check | Measured | Target | Result |
|---|---|---|---|
| Island rock that ends up on the continent's plate, as volcanic rock or new crust | -81.2% | 50.0% to 110.0% | fail |
| Island rock still riding the sinking plate | 0.5% | at most 10.0% | pass |
| The continent's plate has grown seaward by | 33 km | 50 km to 400 km | fail |
| The sea floor behind carries on going under (share of what was swallowed) | 67.6% | 85.0% to 110.0% | fail; regression |
| The continent loses no crust of its own | 95.6% | at least 98.0% | fail; regression |
| In time the welded islands count as continent (crust under them) | none | at least 15 km | fail |

### Conservative checkpoint: erosion

| Check | Measured | Target | Result |
|---|---|---|---|
| Height left after 60 million years | 30.4% | 35.0% to 85.0% | fail |
| Rock kept: crust and sediment together | 100.0% | 98.0% to 102.0% | pass |
| Sediment shed to the west, as a share of all of it (the range is the same both ways) | 50.1% | 40.0% to 60.0% | pass |
| Width of the range against its width at the start | 3.86× | at most 1.60× | fail |
| Mean height of the lowlands | 350 m | 100 m to 700 m | pass |
| Share of the worn rock that reached the sea | 3.1% | at least 30.0% | fail |
| Crust left under the crest | 44 km | 40 km to 65 km | pass |
| Valleys cut into the range | not measurable | A cell has one height; there are no rivers, so no valleys or relief inside the range | not modelled |

### Conservative checkpoint: levels

| Check | Measured | Target | Result |
|---|---|---|---|
| Sea floor under a continent: crest height | 823 at level 8, 761 at level 7 (8% apart) | within 15% | pass; fixed |
| Sea floor under a continent: thickest crust | 40 at level 8, 40 at level 7 (0% apart) | within 15% | pass |
| An old range wears down: share of height left | 0.30 at level 8, 0.26 at level 7 (17% apart) | within 15% | fail |
| An old range wears down: width against the start | 3.86 at level 8, 5.14 at level 7 (29% apart) | within 15% | fail |

### Conservative checkpoint: planet

| Check | Measured | Target | Result |
|---|---|---|---|
| Land | 21.7% | 25.0% to 35.0% | fail; regression |
| Continental crust, drowned or dry | 26.7% | 33.0% to 45.0% | fail |
| Two levels: the commonest heights between them are this rare against the two peaks | 6.2% | at most 50.0% | pass |
| Mean height of the land | 1,250 m | 600 m to 1,000 m | fail; regression |
| Land above 3,000 m | 9.6% | 0.5% to 5.0% | fail |
| Highest point | 9,240 m | 6,000 m to 9,500 m | pass; fixed |
| Mean depth of the sea | 5,090 m | 3,300 m to 4,100 m | fail |
| Sea shallower than 200 m | 0.8% | 4.0% to 12.0% | fail |
| Continental crust that lies under the sea: the margins | 18.6% | 15.0% to 35.0% | pass; fixed |
| Rock kept: crust and sediment together | 96.0% | 95.0% to 105.0% | pass |
| Plates | 11 | 6 to 20 | pass |
| Median plate speed | 2.3 cm/yr | 2.0 cm/yr to 8.0 cm/yr | pass; fixed |

## Conservative transport follow-up: sharp contacts

B-only comparisons load every plateSim source from `6afd52c` except `behaviours/transport.ts`; neither exchange substeps nor rivers participates. The all-column smoothness hybrid scored 24 pass, 15 fail, 2 deferred in 343.09 s. Limiting continental crust and sediment monotonically, while retaining the bounded smooth quadratic option for volcanic piles, restores the sharp-margin checks: 27 pass, 12 fail, 2 deferred in 318.57 s. Andes swallowed floor returns from 83.1% to 90.1%, retained continent area from 95.6% to 98.2%, and its volcanic line is again measurable (176 km width). Transform retains all seven modelled passes. Collision height/root/crust and hotspot island height/continuous length remain mismatches; no completion claim is made.

The selected reconstruction passes the independent ten-Myr, level-6 uniform and converging inventory checks. Maximum relative material error is 6.53e-9; all columns remain nonnegative. Uniform column variation is 2.12e-5. Evidence: `b-contacts-{uniform,converging}-level-6.json`, `b-contacts-level-8.json`, frozen `harness-b-contacts.js` and `build-b-contacts.mjs` under the task evidence directory.

### Contact-limited transport: andes

| Check | Measured | Target | Result |
|---|---|---|---|
| The sea floor goes under, not the continent (share of what was swallowed) | 90.1% | 85.0% to 110.0% | pass |
| A trench runs along the boundary, deeper than the floor beside it | -0 m | 1,500 m to 5,000 m | fail |
| A narrow shelf off the coast, as on an active margin | 0 km | 5 km to 120 km | fail |
| Height of the range (averaged along it) | 640 m | 3,000 m to 5,500 m | fail |
| Width of the range above 1,500 m | 0 km | 150 km to 700 km | fail |
| Crest stands this far inland of the boundary | 143 km | 100 km to 500 km | pass |
| Thickest crust under the range | 39 km | 50 km to 75 km | fail |
| Volcanoes sit this far inland of the boundary | 33 km | 100 km to 400 km | fail |
| The volcanic line is this wide | 176 km | at most 250 km | pass |
| Sediment scraped off at the edge is thicker than what arrives by | 3.15× | at least 3.00× | pass |
| The interior, 1,500 km and more inland, stays low | 300 m | at most 800 m | pass |
| Area of continent kept | 98.2% | 97.0% to 108.0% | pass |
| Continental crust kept | 97.8% | 98.0% to 106.0% | fail |

### Contact-limited transport: collision

| Check | Measured | Target | Result |
|---|---|---|---|
| Sea floor left between the continents | 0 km | at most 44 km | pass |
| Joins between the two plates across the belt | 1 | 1 to 1 | pass |
| Continental crust kept, whole planet | 92.7% | 97.0% to 103.0% | fail |
| Crust kept on the line across the bench | 92.8% | 92.0% to 108.0% | pass |
| Height of the belt (averaged along it) | 7,130 m | 4,000 m to 6,000 m | fail |
| Highest single point | 7,210 m | at most 9,000 m | pass |
| Width of the belt above 2,000 m | 948 km | 300 km to 1500 km | pass |
| Thickest crust under the belt | 82 km | 55 km to 80 km | fail |
| The interiors, 1,500 km and more from the join, stay low | 120 m | at most 800 m | pass |
| The plates slow once the continents meet (closing speed against the start) | 9.8% | at most 60.0% | pass |
| Sediment shed from the belt, thickest pile | 3,660 m | at least 1,000 m | pass |

### Contact-limited transport: hotspot

| Check | Measured | Target | Result |
|---|---|---|---|
| Length of the track against how far the plate travelled | 103.2% | 80.0% to 115.0% | pass |
| Separate volcanoes along the track | 5 | at least 5 | pass |
| Longest unbroken stretch of volcano | 507 km | at most 400 km | fail |
| Width of the track | 176 km | at most 300 km | pass |
| Eruptions reach no farther from the plume than | 282 km | at most 400 km | pass |
| Height of the island over the plume | -730 m | 500 m to 4,500 m | fail |
| The old end of the chain is lower: pile there against the young end | 62.5% | at most 80.0% | pass |
| No island is left more than 1,500 km down the track | 0 km | at most 0 km | pass |
| A flood of lava where the plume first arrived | not measurable | Plumes here have no beginning: no plume head, so no plateau at the old end of a track | not modelled |

### Contact-limited transport: transform

| Check | Measured | Target | Result |
|---|---|---|---|
| The two halves are out of line by | 1456 km | 1350 km to 1650 km | pass |
| Area of continent kept | 101.2% | 98.0% to 102.0% | pass |
| Continental crust kept | 98.8% | 98.0% to 102.0% | pass |
| Highest ground within 300 km of the fault | 1,070 m | at most 1,200 m | pass |
| Sea let in along the fault | 0.0% | at most 5.0% | pass |
| The fault strays from its line by | 30 km | at most 44 km | pass |
| Volcanic rock made, thickest | 0 m | at most 50 m | pass |
| Basins and ranges where the fault bends | not measurable | A fault here is the edge between cells; it has no bends of its own to pull apart or press together | not modelled |

## C: uncapped exchange checkpoint

The frozen `harness-c-substeps.js` adds C to the selected contact-limited B transport; no rivers, trench flexure or new arc/rift rules participate. The targeted level-8 suite is **22 pass, 13 fail, 1 not modelled**, 579.02 s. All four original level-agreement checks pass. Collision height and root recover, but continental retention and cross-section retention still fail. Andes crest position regresses. Erosion becomes consistently too low and too wide at both resolutions; agreement does not establish physical correctness.

An independent stationary spherical-harmonic creep check (P4, 30,000 km²/Myr, 2 Myr) passes mass conservation, extrema and the analytic decay rate at levels8/9. Expected amplitude2.912606 km; measured2.908038/2.908194 km. Relative mass errors2.26e-8/4.31e-7. Exchanges168/575; times13.008/82.335 s.

### Level-9 cost before and after C

Same SwiftShader device, initial erosion fixture,0.2 Myr warmup,12 requests of0.1 Myr, queue completion awaited for every measurement. No rendering, river routing or flexure is included.

| Measurement | Before C | C |
|---|---:|---:|
| Mean frame ms | 1466.925 | 3977.183 |
| Median frame ms | 1460.900 | 3941.800 |
| p95 frame ms | 1515.700 | 4124.000 |
| Mean physical-step ms | 733.463 | 1988.592 |
| Simulated Myr/s | 0.068170 | 0.025143 |

C uses20–22 exchange substeps per requested frame (two physical steps). Its2.71× frame cost is measured, not a real-time performance claim. The analytical check and physical level agreement explain why the old caps cannot be retained merely to reduce cost.

Evidence: `c-exchange-level-{8,9}.json`, `before-c-steps-level-9.json`, `c-steps-level-9.json`, `c-substeps-level-8.json`.

Frozen C bundle SHA-256: `a51f2c7309457cfc54c1214d0c5a1579450a1a03026c1750e036ef2b7b44d1b2`.

### C: andes

| Check | Measured | Target | Result |
|---|---|---|---|
| The sea floor goes under, not the continent (share of what was swallowed) | 89.2% | 85.0% to 110.0% | pass |
| A trench runs along the boundary, deeper than the floor beside it | -0 m | 1,500 m to 5,000 m | fail |
| A narrow shelf off the coast, as on an active margin | 0 km | 5 km to 120 km | fail |
| Height of the range (averaged along it) | 520 m | 3,000 m to 5,500 m | fail |
| Width of the range above 1,500 m | 0 km | 150 km to 700 km | fail |
| Crest stands this far inland of the boundary | 11 km | 100 km to 500 km | fail |
| Thickest crust under the range | 38 km | 50 km to 75 km | fail |
| Volcanoes sit this far inland of the boundary | -32 km | 100 km to 400 km | fail |
| The volcanic line is this wide | 132 km | at most 250 km | pass |
| Sediment scraped off at the edge is thicker than what arrives by | 3.77× | at least 3.00× | pass |
| The interior, 1,500 km and more inland, stays low | 300 m | at most 800 m | pass |
| Area of continent kept | 97.9% | 97.0% to 108.0% | pass |
| Continental crust kept | 97.2% | 98.0% to 106.0% | fail |

### C: collision

| Check | Measured | Target | Result |
|---|---|---|---|
| Sea floor left between the continents | 0 km | at most 44 km | pass |
| Joins between the two plates across the belt | 1 | 1 to 1 | pass |
| Continental crust kept, whole planet | 89.6% | 97.0% to 103.0% | fail |
| Crust kept on the line across the bench | 90.0% | 92.0% to 108.0% | fail |
| Height of the belt (averaged along it) | 4,060 m | 4,000 m to 6,000 m | pass |
| Highest single point | 4,080 m | at most 9,000 m | pass |
| Width of the belt above 2,000 m | 1434 km | 300 km to 1500 km | pass |
| Thickest crust under the belt | 62 km | 55 km to 80 km | pass |
| The interiors, 1,500 km and more from the join, stay low | 120 m | at most 800 m | pass |
| The plates slow once the continents meet (closing speed against the start) | 13.2% | at most 60.0% | pass |
| Sediment shed from the belt, thickest pile | 2,740 m | at least 1,000 m | pass |

### C: erosion

| Check | Measured | Target | Result |
|---|---|---|---|
| Height left after 60 million years | 22.6% | 35.0% to 85.0% | fail |
| Rock kept: crust and sediment together | 100.0% | 98.0% to 102.0% | pass |
| Sediment shed to the west, as a share of all of it (the range is the same both ways) | 49.9% | 40.0% to 60.0% | pass |
| Width of the range against its width at the start | 5.86× | at most 1.60× | fail |
| Mean height of the lowlands | 420 m | 100 m to 700 m | pass |
| Share of the worn rock that reached the sea | 4.4% | at least 30.0% | fail |
| Crust left under the crest | 42 km | 40 km to 65 km | pass |
| Valleys cut into the range | not measurable | A cell has one height; there are no rivers, so no valleys or relief inside the range | not modelled |

### C: levels

| Check | Measured | Target | Result |
|---|---|---|---|
| Sea floor under a continent: crest height | 523 at level 8, 538 at level 7 (3% apart) | within 15% | pass |
| Sea floor under a continent: thickest crust | 38 at level 8, 38 at level 7 (0% apart) | within 15% | pass |
| An old range wears down: share of height left | 0.23 at level 8, 0.23 at level 7 (2% apart) | within 15% | pass |
| An old range wears down: width against the start | 5.86 at level 8, 5.86 at level 7 (0% apart) | within 15% | pass |

## Measurement correction: reversed margin profiles

The rift judge walks the east margin from the interior towards the sea, in descending x. `lengthOf` previously added signed endpoint differences, reporting negative widths (D measured −44 km on that side). Physical length now uses the absolute endpoint difference. The 50–400 km stretched-crust target, fixture and sampled columns are unchanged. Two executable regression checks reproduce the old failure and pass with the correction: `pnpm --filter docs test`. Docs uses the workspace's existing Vitest4.0.17 resolution.

Re-evaluating the saved rift sections gives the following widths; original JSON and original tables above remain unchanged as historical measurements. This correction affects only the reversed rift-margin width in these suites.

| Saved run | West km | East km | Existing target | Corrected result |
|---|---:|---:|---|---|
| Baseline | 110.276 | 22.055 | 50–400 km each | fail |
| Before B | 110.276 | 22.055 | 50–400 km each | fail |
| After B checkpoint | 88.221 | 66.166 | 50–400 km each | pass |
| D river checkpoint | 66.166 | 88.221 | 50–400 km each | pass |

The corrected after-B aggregate would therefore be61pass/43fail/4deferred. Final runs use the corrected physical-length calculation.
