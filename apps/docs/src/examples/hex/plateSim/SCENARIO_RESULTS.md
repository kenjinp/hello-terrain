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

## D checkpoint: routed rivers and sediment

Frozen C+D, before flexure/arc/rift experiments, on the same SwiftShader adapter. Five targeted scenarios: **33 pass / 9 fail / 2 deferred**, 1118.26 seconds. Applying the separately documented reversed-width correction gives34/8/2; no target changes. Collision retains all nine original passing checks and gains the sediment check, but whole-planet continental retention remains96.1% against97%. Margin sediment, mass delivery, rise and loading now pass; shelf shape remains open. Erosion improves to6/1/1, but34.9% crest retention misses35% and differs28% from level7. This is an experimental checkpoint, not completion.

Routing alone at levels7/8/9 conserves total rock to9.4e-9 relative with nonnegative columns, but its erosion rates do not yet agree across levels. A cell-wide incision assumption is under investigation. The default drainage and material scratch footprint is24.72MB at level8 and98.73MB at level9.

Level9:12 queue-completed0.1-Myr frames after0.2Myr warm-up measured2783.475ms mean,2217.5ms median,4072.2ms p95,1391.7375ms per physical step and0.035926Myr/s. The one cold river call measured680ms readback (including pending GPU work),57.9ms routing and284.8ms total CPU work including graph construction. CPU diagnostics overlapped part of this frame benchmark, so its variance cannot be attributed solely to river work. A clean warmed measurement is still required.

Evidence: `d-rivers-level-8.json`, `d-steps-level-9.json`, `rivers-check.json`, `drainage-check.json`. Frozen D bundle SHA-256: `eda53d70c0b2ba6d01d39ac8d1dce0a938e0587d42704a7f3d975cb5ef396a4d`.

### D: collision

| Check | Measured | Target | Result |
|---|---|---|---|
| Sea floor left between the continents | 0 km | at most 44 km | pass |
| Joins between the two plates across the belt | 1 | 1 to 1 | pass |
| Continental crust kept, whole planet | 96.1% | 97.0% to 103.0% | fail |
| Crust kept on the line across the bench | 96.8% | 92.0% to 108.0% | pass |
| Height of the belt (averaged along it) | 5,880 m | 4,000 m to 6,000 m | pass |
| Highest single point | 5,900 m | at most 9,000 m | pass |
| Width of the belt above 2,000 m | 904 km | 300 km to 1500 km | pass |
| Thickest crust under the belt | 74 km | 55 km to 80 km | pass |
| The interiors, 1,500 km and more from the join, stay low | 80 m | at most 800 m | pass |
| The plates slow once the continents meet (closing speed against the start) | 12.4% | at most 60.0% | pass |
| Sediment shed from the belt, thickest pile | 1,690 m | at least 1,000 m | pass |

### D: rift

| Check | Measured | Target | Result |
|---|---|---|---|
| Width of the new ocean | 2029 km | 1700 km to 2300 km | pass |
| The ridge is this far from half way | 8 km | at most 200 km | pass |
| Oldest floor in the new ocean | 48 Myr | 40 Myr to 53 Myr | pass |
| Area of continent kept | 101.9% | 97.0% to 103.0% | pass |
| No mountains on either new coast (highest ground within 500 km) | 170 m and 180 m | at most 1,500 m each | pass |
| Shelf: sea shallower than 200 m off each coast | 22 km and 22 km | 30 km to 400 km each | fail |
| Slope: from the shelf edge down to 3,000 m | 110 km and 110 km | 15 km to 200 km each | pass |
| Stretched crust, thinner than 30 km, under each margin | 66 km and -44 km | 50 km to 400 km each | fail |
| Sediment piled against each margin, thickest | 980 m and 1,090 m | at least 500 m each | pass |

### D: margin

| Check | Measured | Target | Result |
|---|---|---|---|
| Width of the shelf | 132 km and none | 30 km to 400 km each | fail |
| Depth of the water at the shelf break | 340 m and none | 60 m to 250 m each | fail |
| Tilt of the shelf | 0.1° and none | 0.0° to 0.5° each | fail |
| Tilt of the slope, from the break down to 3,000 m | 0.9° and none | 1.0° to 10.0° each | fail |
| Sediment under the margin, thickest | 5,650 m and 4,970 m | at least 2,000 m each | pass |
| Share of the rock worn off the continent that rests on its margins | 96.1% | at least 50.0% | pass |
| Rock kept: crust and sediment together | 100.0% | 98.0% to 102.0% | pass |
| A rise: sediment at the foot of the slope against the open floor | 5.88× and 6.93× | at least 2.00× each | pass |
| The rock under the pile sinks beneath its weight (share of the pile's thickness) | 47.9% | 30.0% to 80.0% | pass |
| The shore has stayed near where it was | 66 km and 82 km away | at most 200 km each | pass |
| A quiet margin: volcanic rock made, thickest | 0 m | at most 50 m | pass |
| Shelves drowned and laid bare as the sea rises and falls | not measurable | Sea level here never changes; on Earth it stood 100 to 120 m lower in the last ice age and most shelves were dry land | not modelled |

### D: erosion

| Check | Measured | Target | Result |
|---|---|---|---|
| Height left after 60 million years | 34.9% | 35.0% to 85.0% | fail |
| Rock kept: crust and sediment together | 100.0% | 98.0% to 102.0% | pass |
| Sediment shed to the west, as a share of all of it (the range is the same both ways) | 49.7% | 40.0% to 60.0% | pass |
| Width of the range against its width at the start | 1.21× | at most 1.60× | pass |
| Mean height of the lowlands | 300 m | 100 m to 700 m | pass |
| Share of the worn rock that reached the sea | 70.8% | at least 30.0% | pass |
| Crust left under the crest | 45 km | 40 km to 65 km | pass |
| Valleys cut into the range | not measurable | A cell has one height; there are no rivers, so no valleys or relief inside the range | not modelled |

### D: levels

| Check | Measured | Target | Result |
|---|---|---|---|
| Sea floor under a continent: crest height | 944 at level 8, 833 at level 7 (12% apart) | within 15% | pass |
| Sea floor under a continent: thickest crust | 41 at level 8, 40 at level 7 (2% apart) | within 15% | pass |
| An old range wears down: share of height left | 0.35 at level 8, 0.26 at level 7 (28% apart) | within 15% | fail |
| An old range wears down: width against the start | 1.21 at level 8, 1.14 at level 7 (6% apart) | within 15% | pass |

## E checkpoint: elastic plate bending

Same C+D source plus packed distance-to-trench and age-dependent elastic flexure; arcs still use the previous stress-driven feed. The level6 uniform transport invariant remains nonnegative and conservative (maximum relative inventory error6.53e-9, uniform variation2.12e-5). Andes4/9 in160.68s; Marianas6/3 in153.55s,343physical steps each. Trench depths920m/1470m miss the unchanged1500–5000m target. Andes still shows ownership and arc-width regressions; this is not a completion claim. The separate F run replaces the arc feed.

Evidence: `e-flexure-uniform-level-6.json`, `e-flexure-level-8.json`, `e-flexure-arc-level-8.json`; frozen source reconstructed from `harness-e-flexure.js.map` into `harness-e-probe.js` with only the documented profile-length correction and additional harness inspection.

### E: andes

| Check | Measured | Target | Result |
|---|---|---|---|
| The sea floor goes under, not the continent (share of what was swallowed) | 79.7% | 85.0% to 110.0% | fail |
| A trench runs along the boundary, deeper than the floor beside it | 920 m | 1,500 m to 5,000 m | fail |
| A narrow shelf off the coast, as on an active margin | 0 km | 5 km to 120 km | fail |
| Height of the range (averaged along it) | 1,570 m | 3,000 m to 5,500 m | fail |
| Width of the range above 1,500 m | 110 km | 150 km to 700 km | fail |
| Crest stands this far inland of the boundary | 408 km | 100 km to 500 km | pass |
| Thickest crust under the range | 43 km | 50 km to 75 km | fail |
| Volcanoes sit this far inland of the boundary | 479 km | 100 km to 400 km | fail |
| The volcanic line is this wide | 838 km | at most 250 km | fail |
| Sediment scraped off at the edge is thicker than what arrives by | 4.12× | at least 3.00× | pass |
| The interior, 1,500 km and more inland, stays low | 290 m | at most 800 m | pass |
| Area of continent kept | 95.9% | 97.0% to 108.0% | fail |
| Continental crust kept | 98.5% | 98.0% to 106.0% | pass |

### E: island-arc

| Check | Measured | Target | Result |
|---|---|---|---|
| The older plate is the one that goes under (share of what was swallowed) | 95.2% | 85.0% to 110.0% | pass |
| A trench runs along the boundary, deeper than the floor beside it | 1,470 m | 1,500 m to 5,000 m | fail |
| Volcanoes sit this far behind the boundary | 171 km | 100 km to 350 km | pass |
| The volcanic line is this wide | 243 km | at most 250 km | pass |
| Separate islands along 4,000 km of the arc | 7 | at least 3 | pass |
| Share of the arc that stands above the sea | 18.1% | 3.0% to 60.0% | pass |
| Volcanic rock on the rest of the upper plate (mean thickness) | 350 m | at most 50 m | fail |
| A back-arc basin opens: youngest floor behind the arc | 70 Myr | at most 20 Myr | fail |
| No continent appears | 0.0% | at most 0.1% | pass |

## Rejected F execution: storage-binding overflow

The first F attempt is **invalid evidence**, including its superficially passing uniform conservation result. Extension added plate-motion reads to the aging pass, which already used six state buffers, the plume buffer and counters. WebGPU rejected its nine bindings against the device limit of eight; the age pass did not execute, plate census fell to zero, and unchanged columns could falsely appear conserved. These files are retained as `f-invalid-bindings-level-8.json` and `f-invalid-bindings-uniform-level-6.json`, and excluded from physical comparisons.

The correction combines the existing small plate and plume records into one buffer with disjoint CPU views. No extra storage or pass is needed. The task harness now traps uncaptured validation errors and checks compiled storage-binding counts. The conservation diagnostic additionally requires two live plates and, for rigid rotation, the expected ten-million-year increase in material age. Corrected F and ownership runs are pending.

## D follow-up: average channel incision over cell area

A physically distinct candidate keeps channel-bed incision proportional to area^0.5 × slope and multiplies it by the channel's fraction of cell area. Width is0.01√A km; channel-bed erodibility is1/Myr at the usual control value. These are model calibration parameters, not a target-height rule. The candidate remains separate from the main implementation pending other feature checks. Width/area scaling is motivated by [Turowski2023](https://doi.org/10.1029/2023GL105344); cell-mean averaging and resolution dependence are discussed by [Kargère et al.2025](https://esurf.copernicus.org/articles/13/403/2025/index.html).

For the initial erosion fixture, normalized first-Myr worn volume at levels7/8/9 is0.000686943/0.000686846/0.000686866, a0.014% spread. The original cell-wide law gives0.00148813/0.00109937/0.000791862. Total rock remains conserved to8e-9 relative in the river-only test. River-only divide-height convergence is still slow; the coupled crust-spreading run is the physical feature test below.

Coupled level8 erosion now passes7/0/1; its height and width agree with level7 within4% and1%. Andes height still differs32%, so this is not completion of the level-agreement gate. Runs took193.83s and179.81s respectively; brief separate level6 GPU smoke tests overlapped this diagnostic session, so these durations are not isolated frame benchmarks. Evidence: `rivers-width-1-check.json`, `d-width-level-8.json`, frozen `harness-d-width-queue.js`.

### D channel-width candidate: erosion

| Check | Measured | Target | Result |
|---|---|---|---|
| Height left after 60 million years | 42.9% | 35.0% to 85.0% | pass |
| Rock kept: crust and sediment together | 100.0% | 98.0% to 102.0% | pass |
| Sediment shed to the west, as a share of all of it (the range is the same both ways) | 43.1% | 40.0% to 60.0% | pass |
| Width of the range against its width at the start | 1.57× | at most 1.60× | pass |
| Mean height of the lowlands | 180 m | 100 m to 700 m | pass |
| Share of the worn rock that reached the sea | 98.3% | at least 30.0% | pass |
| Crust left under the crest | 48 km | 40 km to 65 km | pass |
| Valleys cut into the range | not measurable | A cell has one height; there are no rivers, so no valleys or relief inside the range | not modelled |

### D channel-width candidate: levels

| Check | Measured | Target | Result |
|---|---|---|---|
| Sea floor under a continent: crest height | 1,111 at level 8, 803 at level 7 (32% apart) | within 15% | fail |
| Sea floor under a continent: thickest crust | 42 at level 8, 40 at level 7 (6% apart) | within 15% | pass |
| An old range wears down: share of height left | 0.43 at level 8, 0.41 at level 7 (4% apart) | within 15% | pass |
| An old range wears down: width against the start | 1.57 at level 8, 1.57 at level 7 (0% apart) | within 15% | pass |

Corrected F and origin smoke runs compile with8storage bindings in both movement and aging, retain2active plates, and age the rigidly rotating columns by10Myr (maximum age error7.63e-5Myr). All inventory errors are≤1.28e-8; the origin converging case is≤2.10e-9. The first smoke report's `uniformError` is conservatively bounded by both material variation and age error due to a diagnostic aggregation mistake; the next diagnostic version separates them. This does not affect inventory values or physical code. Evidence: `f-fixed-uniform-level-6.json`, `origin-fixed-uniform-level-6.json`, `origin-fixed-converging-level-6.json`.

## D slope calibration and warmed CPU cost

Changing only `shelfWidthKm` from300to150 in the original D bundle increases the sediment resting slope from0.86° to1.71°. This is a transport parameter, not a prescribed shelf height. The calibration is within observed continental-margin slopes ([295-segment study](https://doi.org/10.1111/bre.12863)); no scenario threshold was changed. The level8 margin improves from7/4/1to10/1/1 in385.72s, but its east shelf break remains840m deep. This parameter is still provisional and the missing shallow-water reworking is being tested separately.

| Check | Measured | Target | Result |
|---|---|---|---|
| Width of the shelf | 154 km and 198 km | 30 km to 400 km each | pass |
| Depth of the water at the shelf break | 210 m and 840 m | 60 m to 250 m each | fail |
| Tilt of the shelf | 0.1° and 0.2° | 0.0° to 0.5° each | pass |
| Tilt of the slope, from the break down to 3,000 m | 1.7° and 1.3° | 1.0° to 10.0° each | pass |
| Sediment under the margin, thickest | 7,010 m and 5,400 m | at least 2,000 m each | pass |
| Share of the rock worn off the continent that rests on its margins | 98.2% | at least 50.0% | pass |
| Rock kept: crust and sediment together | 100.0% | 98.0% to 102.0% | pass |
| A rise: sediment at the foot of the slope against the open floor | 4.34× and 4.37× | at least 2.00× each | pass |
| The rock under the pile sinks beneath its weight (share of the pile's thickness) | 48.3% | 30.0% to 80.0% | pass |
| The shore has stayed near where it was | 22 km and 82 km away | at most 200 km each | pass |
| A quiet margin: volcanic rock made, thickest | 0 m | at most 50 m | pass |
| Shelves drowned and laid bare as the sea rises and falls | not measurable | Sea level here never changes; on Earth it stood 100 to 120 m lower in the last ice age and most shelves were dry land | not modelled |

Clean level9 warmed river benchmark: four consecutive1-Myr intervals, each requested as0.1-Myr frames and awaited through the GPU queue. First interval includes drainage construction; next three reuse arrays. Same SwiftShader adapter, original D physics; no concurrent scenario or CPU diagnostic jobs. `readback` includes the final pending GPU work and is not a pure transfer measurement.

| Interval | Full wall ms | Physical steps | Exchanges | Readback ms | Routing ms | Total CPU ms | Fixed array bytes |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 (cold) | 25035.600 | 20 | 180 | 506.400 | 44.500 | 252.900 | 98725998 |
| 2 | 35701.700 | 20 | 180 | 606.200 | 49.200 | 136.500 | 98725998 |
| 3 | 35946.500 | 20 | 180 | 613.200 | 54.100 | 131.000 | 98725998 |
| 4 | 35402.700 | 20 | 180 | 616.500 | 37.900 | 96.900 | 98725998 |

Warm means: 121.467ms CPU, 47.067ms routing, 611.967ms readback-plus-pending-GPU, 3568.363ms per requested0.1-Myr frame, 0.028024Myr/s. This is measured software-adapter cost, not a hardware real-time claim. Evidence: `d-slope-150-level-8.json`, `d-warm-level-9.json`.


## Material-origin comparison and boundary-tag diagnosis

The material-origin experiment preserves continental provenance below the buoyancy threshold, then transfers ownership when that material becomes continental. Compared with corrected F, Andes improves from 3/10 to 6/7: continent area rises from 95.8% to 97.7%, continental crust from 97.7% to 98.2%, and expected ocean-floor consumption from 76.7% to 82.8%. The latter still fails. Its 311.59 s duration overlaps another correctness run and is not a performance sample.

Direct probes find rift cause 5 at 75–600 km inland, with high compressive stress (0.71–0.78) and rift distances of 718–754 km. Extension settled after trench propagation and unconditionally replaced a nearer compressive boundary with any reachable rift. A separate comparison now selects the nearer boundary influence, retaining all original targets. This is a diagnosed implementation error, not justification for a new target.

Evidence: `origin-andes-level-8.json`, frozen `harness-origin-fixed-v4.js`; all checks follow.

| Check | Measured | Target | Result |
|---|---|---|---|
| The sea floor goes under, not the continent (share of what was swallowed) | 82.8% | 85.0% to 110.0% | fail |
| A trench runs along the boundary, deeper than the floor beside it | 1,460 m | 1,500 m to 5,000 m | fail |
| A narrow shelf off the coast, as on an active margin | 0 km | 5 km to 120 km | fail |
| Height of the range (averaged along it) | 1,210 m | 3,000 m to 5,500 m | fail |
| Width of the range above 1,500 m | 0 km | 150 km to 700 km | fail |
| Crest stands this far inland of the boundary | 210 km | 100 km to 500 km | pass |
| Thickest crust under the range | 43 km | 50 km to 75 km | fail |
| Volcanoes sit this far inland of the boundary | -46 km | 100 km to 400 km | fail |
| The volcanic line is this wide | 132 km | at most 250 km | pass |
| Sediment scraped off at the edge is thicker than what arrives by | 4.50× | at least 3.00× | pass |
| The interior, 1,500 km and more inland, stays low | 270 m | at most 800 m | pass |
| Area of continent kept | 97.7% | 97.0% to 108.0% | pass |
| Continental crust kept | 98.2% | 98.0% to 106.0% | pass |


## Nearest-boundary correction

Selecting the nearer compressive or extensional boundary fixes the diagnosed rift-tag overwrite. Andes improves from 6/7 to 8/5: arc centre −46 → 139 km inland, range width 0 → 176 km, height 1,210 → 2,710 m, and crust retained 98.2% → 99.0%. All six prior passes remain passing. Direct probes now carry subduction cause 2 at 75–600 km inland, with increasing trench distance and nonzero boundary supply. Height, root, shelf and consumption still fail; no check is relaxed. This correction is kept in source.

Evidence: `origin-nearest-level-8.json`, frozen `harness-origin-nearest.js`; 302.71 s with another correctness run active.

| Check | Measured | Target | Result |
|---|---|---|---|
| The sea floor goes under, not the continent (share of what was swallowed) | 82.5% | 85.0% to 110.0% | fail |
| A trench runs along the boundary, deeper than the floor beside it | 1,390 m | 1,500 m to 5,000 m | fail |
| A narrow shelf off the coast, as on an active margin | 0 km | 5 km to 120 km | fail |
| Height of the range (averaged along it) | 2,710 m | 3,000 m to 5,500 m | fail |
| Width of the range above 1,500 m | 176 km | 150 km to 700 km | pass |
| Crest stands this far inland of the boundary | 165 km | 100 km to 500 km | pass |
| Thickest crust under the range | 44 km | 50 km to 75 km | fail |
| Volcanoes sit this far inland of the boundary | 139 km | 100 km to 400 km | pass |
| The volcanic line is this wide | 243 km | at most 250 km | pass |
| Sediment scraped off at the edge is thicker than what arrives by | 4.83× | at least 3.00× | pass |
| The interior, 1,500 km and more inland, stays low | 290 m | at most 800 m | pass |
| Area of continent kept | 97.5% | 97.0% to 108.0% | pass |
| Continental crust kept | 99.0% | 98.0% to 106.0% | pass |

Channel-width averaging is now selected for the working river implementation from the isolated erosion and volume-scaling results above. Its combined effect with corrected boundary ownership is being checked separately. A subsequent parameter-only comparison uses `mountainRate: 0.15`, raising the maximum shortening speed at subduction stress 0.7 from 1.7 to 5.1 mm/yr. This is motivated by reconstructed [Central Andean shortening rates](https://doi.org/10.1016/j.tecto.2004.12.013); the default remains 0.05 until all physical checks are assessed.


## Shared slab geometry: isolated trench-load comparison

The elastic model applies the vertical buoyant load of a slab with thickness from thermal age. Its loaded length now reaches the arc’s 100-km vertical depth: 100/sin(35°) = 174.345 km. This explicitly approximates transmission of the body load to an elastic plate; it does not solve mantle support, plastic bending, or the downdip force balance. Slab buoyancy scales with density contrast, gravity, thickness and length ([force formulation](https://pmc.ncbi.nlm.nih.gov/articles/PMC10290141/)); projection into a downdip force is a different calculation ([Sekiguchi](https://www.jstage.jst.go.jp/article/jpe1952/33/4/33_4_369/_pdf)).

Against otherwise identical corrected F, Marianas trench depth increases from 1,490 m to 2,750 m, preserving every other pass. Result: 8 pass, 1 fail, with the remaining back-arc failure expressly deferred. The shared depth and dip are now used by both flexure and arc supply in source. Evidence: `f-slab-length-level-8.json`, `harness-f-slab-length.js`; duration 317.43 s with a second correctness run active.

| Check | Measured | Target | Result |
|---|---|---|---|
| The older plate is the one that goes under (share of what was swallowed) | 97.0% | 85.0% to 110.0% | pass |
| A trench runs along the boundary, deeper than the floor beside it | 2,750 m | 1,500 m to 5,000 m | pass |
| Volcanoes sit this far behind the boundary | 189 km | 100 km to 350 km | pass |
| The volcanic line is this wide | 243 km | at most 250 km | pass |
| Separate islands along 4,000 km of the arc | 5 | at least 3 | pass |
| Share of the arc that stands above the sea | 45.6% | 3.0% to 60.0% | pass |
| Volcanic rock on the rest of the upper plate (mean thickness) | 0 m | at most 50 m | pass |
| A back-arc basin opens: youngest floor behind the arc | 70 Myr | at most 20 Myr | fail |
| No continent appears | 0.0% | at most 0.1% | pass |

The fresh uniform diagnostic separates numerical column variation from age error: corrected F has 2.048e-5 relative column variation, 7.629e-5 Myr age error, two live plates and maximum inventory error 1.272e-8. Evidence: `f-fixed-v2-uniform-level-6.json`.


## Corrected F targeted checkpoint

The six-scenario run with the valid eight-binding layout finishes at **34 pass, 22 fail, 1 not modelled**, summing 1884.30 s. Independent correctness comparisons overlap parts of this run, so these durations are not an isolated performance claim. No GPU validation errors were recorded. Evidence: `f-fixed-level-8.json`, `harness-f-fixed-v2.js` SHA-256 `6e168763b3152e126833806e5c67b4b4c0fdf8edcb7d272eae5b4811c3eca7b3`.

This is the original F physics before the separately measured origin, nearest-boundary, channel-width and slab-length corrections. It improves the arc supply and rift shelves but regresses old-floor age, continent area and sediment in the rift. Hotspot peak/continuity and accretion remain unresolved. It is not the delivery head.

### F: andes

268.27 s; 649 physical steps.

| Check | Measured | Target | Result |
|---|---|---|---|
| The sea floor goes under, not the continent (share of what was swallowed) | 76.7% | 85.0% to 110.0% | fail |
| A trench runs along the boundary, deeper than the floor beside it | 980 m | 1,500 m to 5,000 m | fail |
| A narrow shelf off the coast, as on an active margin | 0 km | 5 km to 120 km | fail |
| Height of the range (averaged along it) | 1,240 m | 3,000 m to 5,500 m | fail |
| Width of the range above 1,500 m | 0 km | 150 km to 700 km | fail |
| Crest stands this far inland of the boundary | 121 km | 100 km to 500 km | pass |
| Thickest crust under the range | 43 km | 50 km to 75 km | fail |
| Volcanoes sit this far inland of the boundary | none | 100 km to 400 km | fail |
| The volcanic line is this wide | none | at most 250 km | fail |
| Sediment scraped off at the edge is thicker than what arrives by | 3.12× | at least 3.00× | pass |
| The interior, 1,500 km and more inland, stays low | 270 m | at most 800 m | pass |
| Area of continent kept | 95.8% | 97.0% to 108.0% | fail |
| Continental crust kept | 97.7% | 98.0% to 106.0% | fail |

### F: island-arc

284.85 s; 649 physical steps.

| Check | Measured | Target | Result |
|---|---|---|---|
| The older plate is the one that goes under (share of what was swallowed) | 97.0% | 85.0% to 110.0% | pass |
| A trench runs along the boundary, deeper than the floor beside it | 1,490 m | 1,500 m to 5,000 m | fail |
| Volcanoes sit this far behind the boundary | 189 km | 100 km to 350 km | pass |
| The volcanic line is this wide | 243 km | at most 250 km | pass |
| Separate islands along 4,000 km of the arc | 5 | at least 3 | pass |
| Share of the arc that stands above the sea | 45.6% | 3.0% to 60.0% | pass |
| Volcanic rock on the rest of the upper plate (mean thickness) | 0 m | at most 50 m | pass |
| A back-arc basin opens: youngest floor behind the arc | 70 Myr | at most 20 Myr | fail |
| No continent appears | 0.0% | at most 0.1% | pass |

### F: collision

360.52 s; 649 physical steps.

| Check | Measured | Target | Result |
|---|---|---|---|
| Sea floor left between the continents | 0 km | at most 44 km | pass |
| Joins between the two plates across the belt | 1 | 1 to 1 | pass |
| Continental crust kept, whole planet | 96.4% | 97.0% to 103.0% | fail |
| Crust kept on the line across the bench | 96.9% | 92.0% to 108.0% | pass |
| Height of the belt (averaged along it) | 5,660 m | 4,000 m to 6,000 m | pass |
| Highest single point | 5,680 m | at most 9,000 m | pass |
| Width of the belt above 2,000 m | 860 km | 300 km to 1500 km | pass |
| Thickest crust under the belt | 72 km | 55 km to 80 km | pass |
| The interiors, 1,500 km and more from the join, stay low | 80 m | at most 800 m | pass |
| The plates slow once the continents meet (closing speed against the start) | 11.1% | at most 60.0% | pass |
| Sediment shed from the belt, thickest pile | 1,880 m | at least 1,000 m | pass |

### F: rift

395.87 s; 813 physical steps.

| Check | Measured | Target | Result |
|---|---|---|---|
| Width of the new ocean | 1919 km | 1700 km to 2300 km | pass |
| The ridge is this far from half way | 8 km | at most 200 km | pass |
| Oldest floor in the new ocean | 550 Myr | 40 Myr to 53 Myr | fail |
| Area of continent kept | 104.5% | 97.0% to 103.0% | fail |
| No mountains on either new coast (highest ground within 500 km) | 80 m and 70 m | at most 1,500 m each | pass |
| Shelf: sea shallower than 200 m off each coast | 66 km and 66 km | 30 km to 400 km each | pass |
| Slope: from the shelf edge down to 3,000 m | 221 km and 198 km | 15 km to 200 km each | fail |
| Stretched crust, thinner than 30 km, under each margin | 198 km and 243 km | 50 km to 400 km each | pass |
| Sediment piled against each margin, thickest | 410 m and 610 m | at least 500 m each | fail |

### F: hotspot

313.35 s; 649 physical steps.

| Check | Measured | Target | Result |
|---|---|---|---|
| Length of the track against how far the plate travelled | 103.2% | 80.0% to 115.0% | pass |
| Separate volcanoes along the track | 5 | at least 5 | pass |
| Longest unbroken stretch of volcano | 507 km | at most 400 km | fail |
| Width of the track | 198 km | at most 300 km | pass |
| Eruptions reach no farther from the plume than | 348 km | at most 400 km | pass |
| Height of the island over the plume | -470 m | 500 m to 4,500 m | fail |
| The old end of the chain is lower: pile there against the young end | 55.5% | at most 80.0% | pass |
| No island is left more than 1,500 km down the track | 0 km | at most 0 km | pass |
| A flood of lava where the plume first arrived | not measurable | Plumes here have no beginning: no plume head, so no plateau at the old end of a track | not modelled |

### F: accretion

261.45 s; 405 physical steps.

| Check | Measured | Target | Result |
|---|---|---|---|
| Island rock that ends up on the continent's plate, as volcanic rock or new crust | -15.5% | 50.0% to 110.0% | fail |
| Island rock still riding the sinking plate | 0.1% | at most 10.0% | pass |
| The continent's plate has grown seaward by | 77 km | 50 km to 400 km | pass |
| The sea floor behind carries on going under (share of what was swallowed) | 71.0% | 85.0% to 110.0% | fail |
| The continent loses no crust of its own | 99.2% | at least 98.0% | pass |
| In time the welded islands count as continent (crust under them) | 7 km | at least 15 km | fail |

Follow-up conservation inspection found that existing volcanic weathering removed lava without transferring it into sediment. A separate candidate transfers exactly the weathered amount into the loose column, for river and marine transport. This is not yet selected. Rift thermal age is also tested separately: continental material thinned through breakup should start cooling as newly exposed oceanic lithosphere, retaining all rock. Both candidates preserve the original checks.


## Rejected shortening calibration and global diagnostic

Channel-width averaging with the nearer-boundary correction preserves all eight Andes passes, at 2,750 m height and 43 km maximum root. Raising only `mountainRate` to 0.15 reaches 3,320 m, but root remains 47 km and previous passes regress: arc width 265 km, sediment wedge 2.43×, continent area 95.7%. Ocean consumption falls to 78.4%. The calibration is rejected; default remains 0.05. Evidence: `nearest-width-level-8.json`, `nearest-width-shortening-15-level-8.json`.

A coarse level-7 whole-planet diagnostic of the combined selected physics gives 5/7. This is not the required final level-8 suite. Evidence: `progress-planet-level-7.json`, frozen `harness-progress-planet.js`. Its high sediment pile motivated the isolated basin-overflow reproduction below.

| Check | Measured | Target | Result |
|---|---|---|---|
| Land | 19.8% | 25.0% to 35.0% | fail |
| Continental crust, drowned or dry | 27.2% | 33.0% to 45.0% | fail |
| Two levels: the commonest heights between them are this rare against the two peaks | 7.2% | at most 50.0% | pass |
| Mean height of the land | 740 m | 600 m to 1,000 m | pass |
| Land above 3,000 m | 5.4% | 0.5% to 5.0% | fail |
| Highest point | 13,210 m | 6,000 m to 9,500 m | fail |
| Mean depth of the sea | 4,940 m | 3,300 m to 4,100 m | fail |
| Sea shallower than 200 m | 2.7% | 4.0% to 12.0% | fail |
| Continental crust that lies under the sea: the margins | 27.5% | 15.0% to 35.0% | pass |
| Rock kept: crust and sediment together | 96.4% | 95.0% to 105.0% | pass |
| Plates | 11 | 6 to 20 | pass |
| Median plate speed | 1.9 cm/yr | 2.0 cm/yr to 8.0 cm/yr | fail |

## D correction: sediment spills across a filled outlet’s rim

The old marine routing deposited all excess in one cell when no immediately adjacent water remained. A flat 650-m continent draining into a one-cell pond then built a 26.1-km spike at level 5, 104.7 km at level 6 and 400.1 km at level 7. Those increasing spikes are a routing defect.

A priority fill now raises the temporary sediment surface to its lowest spill rim, then sends excess downhill. It modifies sediment only and settles each basin once; no target height or per-cell removal limit is introduced. The same synthetic cases retain a maximum of 650.000015 m at levels 5–9. Three regression tests cover the closed pond at two levels and exact spill-volume accounting into an open outlet; all six docs tests pass. Evidence: `spill-before-check.json`, `spill-after-check.json`, `spill-large-check.json` and their scripts.

| Level | Maximum m | Relative mass error | Fixed scratch-array bytes | CPU solve ms |
|---|---:|---:|---:|---:|
| 5 | 650.000015 | 6.26e-10 | 444802 | not timed |
| 6 | 650.000015 | 2.97e-10 | 1757826 | not timed |
| 7 | 650.000015 | 2.28e-09 | 6988930 | not timed |
| 8 | 650.000015 | 9.74e-09 | 27871362 | 124.92225099999999 |
| 9 | 650.000015 | 1.43e-08 | 111317122 | 408.685293 |

The level-9 CPU solve is 408.685 ms in this whole-planet closed-basin stress case; browser correctness jobs were active, so it is not an isolated steady-state benchmark. Fixed arrays grow from 98,725,998 to 111,317,122 bytes at level 9; no GPU buffer or pass is added. Final warmed timing and global scenario preservation remain required.

## F correction: cooling starts at continental breakup

The rift’s 550-Myr ocean was carrying its former continental thermal age. The corrected transition starts ocean cooling when stretching makes a continental column oceanic, retaining its rock. Representative continental arrivals are included, so their old age cannot leak into newly oceanic cells. The correction fixes oldest floor to 40 Myr and preserves all five previous rift passes: result 6/3. Continent area 104.5%, west slope 221 km and west sediment 410 m still fail. Evidence: `f-thermal-level-8.json`, `harness-f-thermal.js`. The transition is selected in source.

## Hotspot supply comparisons

Increasing only plume supply from 1 to 1.5 leaves 6/2/1: the island rises from −470 m to 120 m but the longest continuous stretch stays 507 km. Supply 2 yields 7/1/1, with a 580-m island and a longer 573-km continuous stretch. Defaults remain unchanged while transport accuracy and conservative volcanic weathering are isolated. Evidence: `f-plume-15-level-8.json`, `f-plume-20-level-8.json`.

At supply 1 the retained volcanic-plus-sediment volume averages 0.02912 km³/yr over the 40-Myr fixture; it is not gross magma supply because the existing weathering rule discards exposed rock. For context, [Hawaiian volume reconstructions](https://pubs.usgs.gov/publication/70030338) give long-chain rates of about 0.010–0.017 km³/yr and substantially higher young-island rates. These contextualize supply, without establishing a universal rate or relaxing the feature checks.


## Ownership correction: keep existing continental provenance

The mixed-edge representative can change ownership without docking. Previously an existing continental column then adopted that representative’s plate, losing its actual source. Movement now preserves the old home for existing continent, uses the dominant donor for new continental arrivals, and changes home only when docking explicitly transfers it. The independent nearest-boundary/channel-width Andes comparison improves 8/5 to 10/3 with all eight prior passes retained. Evidence: `own-home-level-8.json`, `harness-own-home.js`; no shortening-rate change. Joint preservation tests are still running.

| Check | Measured | Target | Result |
|---|---|---|---|
| The sea floor goes under, not the continent (share of what was swallowed) | 89.3% | 85.0% to 110.0% | pass |
| A trench runs along the boundary, deeper than the floor beside it | 1,750 m | 1,500 m to 5,000 m | pass |
| A narrow shelf off the coast, as on an active margin | 0 km | 5 km to 120 km | fail |
| Height of the range (averaged along it) | 2,460 m | 3,000 m to 5,500 m | fail |
| Width of the range above 1,500 m | 176 km | 150 km to 700 km | pass |
| Crest stands this far inland of the boundary | 165 km | 100 km to 500 km | pass |
| Thickest crust under the range | 40 km | 50 km to 75 km | fail |
| Volcanoes sit this far inland of the boundary | 144 km | 100 km to 400 km | pass |
| The volcanic line is this wide | 243 km | at most 250 km | pass |
| Sediment scraped off at the edge is thicker than what arrives by | 3.35× | at least 3.00× | pass |
| The interior, 1,500 km and more inland, stays low | 230 m | at most 800 m | pass |
| Area of continent kept | 100.0% | 97.0% to 108.0% | pass |
| Continental crust kept | 98.5% | 98.0% to 106.0% | pass |

## Combined preservation checkpoint before spill, thermal-age and home corrections

Frozen `harness-progress-planet.js` combines channel-width averaging, material origin, nearer boundary selection and the shared slab geometry. Collision passes all eleven checks: 97.2% continental crust retained, 5,590-m mean belt, 882-km width, 72-km root, and 1,120-m shed-sediment pile. Transform regresses to 5/2/1: 3,010-m maximum near the fault (limit 1,200 m) and 52-km departure from its line (one-cell limit 44 km). Slip, area, crust retention, no sea and no volcanism pass. These regressions remain open; the independent home-preservation candidate is under test. Evidence: `progress-preserve-level-8.json` (erosion still running when this checkpoint was recorded). Overlapping correctness runs are not performance measurements.

## Volcanic weathering invariant and reconstruction experiment

A stationary level-6 ocean covered by 6,000 m of volcanic rock, no magma supply or transport, and five Myr of weathering loses 13.0000% of its total volcanic-plus-sediment column under the old rule. Transferring the weathered amount to loose sediment reduces relative mass error to 2.5022e-7; two live plates and aging to 85 Myr verify shader execution. Evidence: `weathering-before-level-6.json`, `weathering-after-level-6.json`. The candidate’s hotspot and accretion comparisons remain pending; it is not selected yet.

A five-cell quartic volcanic reconstruction improves the level-8 rotating Gaussian’s 40-Myr peak retention from 29.5% to 37.98%; nonnegative columns, relative volume error 9.26e-9 and the uniform-column check pass. Its centroid error is 49.30 km and width grows from 55.00 to 94.98 km. This still represents substantial numerical spreading. The hotspot comparison and isolated cost remain pending, so the wider stencil is not selected. Evidence: `long-stencil-peak-level-8.json`, `long-stencil-uniform-level-6.json`.


## Conservative weathering selected; shortening and transport remain open

The weathering candidate retains all previous hotspot and accretion passes: hotspot6/2/1 and accretion3/3. Accretion’s retained island-rock diagnostic improves from −15.5% to −10.9%, but remains a failure; ocean consumption71.9% and new root6km also fail. The correction is selected because weathered rock must become sediment rather than disappear, supported by the separate mass invariant. `scenarios/weathering.ts` now contains the reproducible GPU check; pass a ready WebGPURenderer to `checkConservativeWeathering(renderer, 6)`. Evidence: `f-wear-level-8.json` and the two weathering invariant JSON files.

Combined home, spill, thermal-age and slab corrections with shortening0.3 reach an Andes height4,010m and root50km. Result10/3, but ocean consumption79.3% and continent area96.4% lose previous home-correction passes; shelf remains0km. This calibration is not selected. A separate test reduces both shortening and gravitational spreading to assess whether the available rock can form a narrower range, without changing targets or initial conditions. Evidence: `progress-v2-shortening-30-level-8.json`.

The five-cell quartic stencil retains hotspot6/2/1; island height rises −470→−40m and continuous length falls507→485km, both still fail. Evidence: `long-stencil-hotspot-level-8.json`. Further flat-grid checks expose sharp-pile overshoots in unrestricted high-order/MP variants; they are not selected. A flux-corrected candidate instead limits each shared edge using both cells’ complete update capacities, following [multidimensional flux correction](https://doi.org/10.1016/0021-9991(79)90051-2). Its flat-grid seven-cell probe retains53.47% of a narrow Gaussian and87.45% of a disk after304steps, with no new maximum and conserved mass; the spherical GPU comparison is pending.

This candidate adds one preparation pass and expands the existing source buffer by16,810,000bytes at level9. It uploads only the plate/plume prefix, leaving GPU correction capacities resident. Preparation uses4storage bindings and movement/aging retain8. Level6 uniform-column execution passes (maximum inventory error1.2721e-8, variation2.2056e-5). Additional pass/memory and final level9 timing are mandatory selection criteria, not hidden costs. Evidence: `fct-check.py`, `fct-uniform-level-6.json`, frozen `harness-fct.js`; it is not in the selected implementation.

The combined preservation checkpoint subsequently finishes at23/2/2: collision11/0, transform5/2/1 and erosion7/0/1. Erosion retains42.9% height,1.57× width,100% rock,45.5% west sediment,98.5% delivery to sea and48-km root. Evidence: completed `progress-preserve-level-8.json`. The selected-source weathering invariant also reproduces its2.5022e-7 error and passes (`selected-weathering-level-6.json`, frozen `harness-progress-v3.js`).


## Combined ownership preservation and slower-spreading comparison

Frozen `progress-v2` includes home preservation, basin spill, breakup thermal age and the shared slab geometry, before conservative volcanic weathering. Its collision/transform/accretion run finishes with the following results. Collision retains all eleven passing checks; transform height/area and accretion remain open. Evidence: `progress-v2-preserve-level-8.json`. Durations overlap other correctness jobs on SwiftShader and are not performance benchmarks.

### collision: 11 pass / 0 fail / 0 deferred

860.36 s; 649 steps.

| Check | Measured | Target | Result |
|---|---|---|---|
| Sea floor left between the continents | 0 km | at most 44 km | pass |
| Joins between the two plates across the belt | 1 | 1 to 1 | pass |
| Continental crust kept, whole planet | 97.0% | 97.0% to 103.0% | pass |
| Crust kept on the line across the bench | 97.2% | 92.0% to 108.0% | pass |
| Height of the belt (averaged along it) | 5,670 m | 4,000 m to 6,000 m | pass |
| Highest single point | 5,860 m | at most 9,000 m | pass |
| Width of the belt above 2,000 m | 970 km | 300 km to 1500 km | pass |
| Thickest crust under the belt | 72 km | 55 km to 80 km | pass |
| The interiors, 1,500 km and more from the join, stay low | 70 m | at most 800 m | pass |
| The plates slow once the continents meet (closing speed against the start) | 10.8% | at most 60.0% | pass |
| Sediment shed from the belt, thickest pile | 3,290 m | at least 1,000 m | pass |

### transform: 5 pass / 2 fail / 1 deferred

550.25 s; 487 steps.

| Check | Measured | Target | Result |
|---|---|---|---|
| The two halves are out of line by | 1500 km | 1350 km to 1650 km | pass |
| Area of continent kept | 102.3% | 98.0% to 102.0% | fail |
| Continental crust kept | 98.8% | 98.0% to 102.0% | pass |
| Highest ground within 300 km of the fault | 3,320 m | at most 1,200 m | fail |
| Sea let in along the fault | 0.0% | at most 5.0% | pass |
| The fault strays from its line by | 36 km | at most 44 km | pass |
| Volcanic rock made, thickest | 0 m | at most 50 m | pass |
| Basins and ranges where the fault bends | not measurable | A fault here is the edge between cells; it has no bends of its own to pull apart or press together | deferred |

### accretion: 3 pass / 3 fail / 0 deferred

455.51 s; 405 steps.

| Check | Measured | Target | Result |
|---|---|---|---|
| Island rock that ends up on the continent's plate, as volcanic rock or new crust | -15.9% | 50.0% to 110.0% | fail |
| Island rock still riding the sinking plate | 0.0% | at most 10.0% | pass |
| The continent's plate has grown seaward by | 11 km | 50 km to 400 km | fail |
| The sea floor behind carries on going under (share of what was swallowed) | 86.8% | 85.0% to 110.0% | pass |
| The continent loses no crust of its own | 99.1% | at least 98.0% | pass |
| In time the welded islands count as continent (crust under them) | none | at least 15 km | fail |

Reducing gravitational spreading from12000 to4000 km²/Myr and using shortening0.2 retains collision11/0. Andes is10/3: height3810m passes, root49km misses50km, consumption83.8% misses85%, shelf0km remains absent. Compared with shortening0.3, area recovers to97.6% but root loses its pass. This calibration is not selected; defaults remain unchanged. Evidence: `collapse-4000-shortening-20-level-8.json` (690steps each; Andes780.94s, collision868.85s).

## Drowned arc retention experiment

A task-only candidate retains incoming volcanic cover when its combined solid column exceeds the existing buoyancy threshold, independently of whether water covers it. Coastal conversion then transfers existing rock under compression. The candidate improves accretion to4/2: island retention21.3% still misses50%; lower-plate remainder0.1%, seaward growth55km, ocean consumption96.4% and continental retention100.8% pass; the reported welded root5km still fails15km. It is not selected pending preservation and diagnosis. Evidence: `buried-accretion-level-8.json`,494.60s/405steps.

The fixture's root measurement selects the waterward fringe ending one cell before the first majority-continental profile sample. That is not a direct measurement of the welded islands. For this run the measured interval ends near−985.5km, where mean root is5.15km; the first majority-continental sample at−941.4km has21.82km. This potential measurement mismatch is recorded, not treated as a pass, and the target/check is unchanged. Drowned relief is not universally unsinkable: [subduction experiments](https://doi.org/10.1029/2012JB009316) distinguish arc/plateau behavior by structure and rheology; they do not validate this simplified column threshold.

## Transform compression probes

Selected weathering source at level7 yields transform5/2/1: height3000m and area102.8% fail, all other modelled checks pass. Disabling extension alone gives3010m and102.4%, disproving extension as the main height cause. A shared vertex stream-function candidate for classified sliding contacts lowers the peak to2690m, but area102.5% still fails; it is not selected. The boundary classifier uses a fixed300-km physical radius and the original10% normal/relative-speed criterion. Its uniform-column invariant passes with no extra storage bindings; a wider-radius classification probe is pending. Evidence: `transform-probe-level-7.json`, `transform-no-extension-level-7.json`, `transform-flux-level-7.json`, `transform-flux-uniform-level-6.json`.

The highest cells in the shared-flux probe still carry compressive/rift metadata rather than the candidate's sliding marker. This motivates checking contact-direction estimation before changing compression physics or thresholds. No transform target has been relaxed.

## Flux-corrected volcanic transport: spherical measurements

The bounded seven-cell candidate retains40.90% of the rotating Gaussian's peak after40Myr at level8, versus29.5% selected and37.98% quartic. Width grows55.00→85.14km, centroid error21.74km, relative mass error−2.10e−7, with nonnegative columns. It takes585.29s/640steps under overlapping load. The hotspot run remains6/2/1: continuous length463km and island−140m still fail, while track103.2%, five separate volcanoes, width176km, eruption reach348km, old/young pile69.6% and no distant islands pass. This is insufficient to select its additional pass and16.81MB at level9; sharp-pile, accretion and isolated cost checks remain pending. Evidence: `fct-peak-level-8.json`, `fct-features-level-8.json`.

A full level8 checkpoint of selected source19b9a58 (conservative weathering included) is now running. It is an intermediate combined-physics comparison, not final delivery validation. Remaining physical mismatches, level8/9 agreement, final level9 timing, no-mistakes and publication are still outstanding.


## Accretion measurement correction: advect the original edge

The original `shore` was the first currently continental profile sample, but it was labelled “old edge”. Measuring the welded root only from the trench to one cell *before* that sample excludes the new continent itself. Growth then measured the underwater fringe rather than added territory. The corrected material edge is the known upper-plate translation: −35km/Myr ×25Myr =−875km. Both measurements now use that original edge; root sampling excludes one cell next to it so the old continent's root cannot supply the result. The50–400km growth and≥15km root targets are unchanged. Two regression cases cover a welded strip and exclusion of a pre-existing root. Docs tests8/8, typecheck and focused lint pass.

Retrospective evaluation uses saved profiles, without rerunning or altering physical state. Original result files/tables remain intact. Baseline and the isolated pre/post-conservation runs still fail both checks. The earlier F/F-weathering apparent growth passes are exposed as failures; the buried-arc candidate gains a measured root pass and becomes5/1, still failing retained island rock21.3% against50%. Evidence: `accretion-measurement-review.json`.

| Saved level8 run | Corrected growth km | Corrected root km | Growth/root |
|---|---:|---:|---|
| after-conservation-level-8.json | -209 | none | fail/fail |
| baseline-level-8.json | -11 | none | fail/fail |
| before-conservation-level-8.json | 33 | none | fail/fail |
| buried-accretion-level-8.json | 122 | 28.81 | pass/pass |
| f-fixed-level-8.json | -11 | none | fail/fail |
| f-wear-level-8.json | -11 | none | fail/fail |
| origin-fixed-level-8.json | -11 | none | fail/fail |
| progress-v2-preserve-level-8.json | -11 | none | fail/fail |

The current combined-weathering full checkpoint was frozen before this measurement correction. Its saved accretion profile must be evaluated with the corrected measurement as well; future frozen bundles use current scenario measurements. No already-running bundle was replaced.

## Spill and sliding-contact follow-up

The isolated basin-spill planet7 run improves5/7 to6/6: land above3000m becomes4.9% (passes), highest point drops13210→4730m (now below the6000–9500m range). Land19.8%, continent27.1%, sea4950m, shallow sea2.6% and median speed1.8cm/yr still fail. Mean land710m, bimodality7%, drowned margins27.4%, rock96.1% and11plates pass. This confirms removal of the deposit spike, not completion of global targets. Evidence: `spill-planet-level-7.json`,1747.68s/1600steps under overlapping load.

Expanding sliding-contact normal estimation to600km yields transform6/1/1 at level7: maximum310m fixes the3000m compression artifact, crust99.0% and the other five modelled checks pass; area102.4% still misses102%. The dense estimator is not selected because its samples grow with resolution. A fixed128-sample, two-ring600km estimator is under test before level8 preservation and level9 cost. An explicitly diagnostic all-sliding interface control isolates flux accuracy; it is not eligible as production physics or feature-completion evidence. Evidence: `transform-flux-600-level-7.json`,312.92s/240steps.

## Source supply, arc provenance and transport checks

Removing the height-dependent reduction of incoming magma, with no change to the supplied rate, improves hotspot6/2/1 to7/1/1: island1640m passes; longest continuous stretch507km still fails. Other results are track103.2%, five volcanoes, width176km, eruption reach348km, old/young pile52.0% and no distant islands. Retained volcanic-plus-sediment inventory corresponds to0.04365km³/yr over40Myr, versus0.02938 with conservative weathering and the height cap. This is a candidate, not a selected supply calibration. Evidence: `volcanic-supply-level-8.json`,1032.11s/649steps under overlapping SwiftShader load.

Continental arc supply cannot simply all be treated as surface lava. An isolated candidate partitions the existing slab-derived production into intrusive root and extrusive lava using representative10:1 continental and5:1 oceanic volume ratios from [Crisp1984](<https://doi.org/10.1016/0377-0273(84)90039-8>). These uncertain ratios are explicit model calibrations. Intrusive thickness is converted from physical kilometres to the model's buoyant crust unit; source totals and slab geometry are unchanged. Andes/Marianas validation is pending. No extra pass or buffer. Evidence source: `arc-intrusion-notes.md`, frozen `harness-arc-intrusion.js`.

Preserving an emerged arc's material provenance through subsequent cooling and conservative mixing improves retained island rock21.3→47.0%, still below50%. With the corrected original-edge measurement it gives4/2: growth77km, ocean consumption91.9%, own continental crust100.8% and lower-plate island remainder0.9% pass; welded root7km fails. A separate whole-column welding candidate is pending. These conversions conserve the model's equivalent-height column inventory; that inventory is not a density-resolved physical mass measurement. No initial physical columns, targets or thresholds were changed. Evidence: `arc-origin-level-8.json`,665.29s/405steps.

The FCT sharp-disk test at level8 retains69.99% peak after40Myr; peak never exceeds its initial4800.0001m, sampled minima remain0, and relative volume error stays within1.93e−7. Width54.00→87.27km and centroid error21.91km still show substantial spreading. Its complete feature run is9/5/1: hotspot6/2/1 and accretion3/3, with no newly passing feature check. The additional pass and16.81MB remain unselected. A later two-dimensional quadratic/FCT CPU probe retains only30.79% Gaussian peak and51.02% disk peak, so it is rejected without a GPU implementation. Evidence: `fct-box-level-8.json` (757.24s/641steps), completed `fct-features-level-8.json`, `fct-2d-check.json`.

## Fixed-sample sliding estimator and further calibration results

Two physical sampling rings at300/600km,64samples each, reproduce the low transform peak at level7:360m, with crust98.9%, slip1544km, fault63km, no sea and no volcanoes passing. Area102.7% still fails. A CPU check of320contact positions over five great-circle orientations at each of levels7/8/9 recognizes all pure sliding cases with this estimator; maximum spurious normal fractions are0.09284/0.06117/0.03488, below the unchanged0.1criterion. Curved/evolving contacts and feature preservation still require GPU checks. Evidence: `transform-flux-rings-level-7.json` (396.29s/240steps), `sliding-normal-check.json` and script.

The unrolled level8 classifier has a substantial startup delay and is not selected. An equivalent GPU-loop candidate keeps128samples but emits two loops instead of128copies, without new storage. Its level6 uniform check executes successfully with8movement/aging bindings; level8 validation is running. The loop candidate emits roughly345kcharacters for movement and176k for aging; final timing must include startup and warmed frame cost. Evidence: `transform-loop-uniform-level-6.json`, frozen `harness-transform-flux-loop.js`.

The collapse4000/shortening0.15/crumple600 experiment is10/3: consumption86.8%, height3390m, width198km, crest187km, arc186km/width243km, wedge4.41×, interior220m, area98.8% and crust98.5% pass. Trench1050m, shelf0km and root46km fail; the default parameters remain unchanged. Evidence: `collapse-4000-shortening-15-crumple-600-level-8.json`,1066.83s/687steps.

Wave-driven marine mobility at shelfWidth150 keeps10/1/1, with shelf221/221km and break180/760m. Eastern break depth still fails; the candidate is not selected. Other checks: shelf tilt0.0/0.2°, slope1.7/1.3°, piles7050/5460m, delivery98.3%, rock100%, rise4.36/4.50×, subsidence48.3%, shore88/104km and no lava. Evidence: `d-waves-150-level-8.json`,1730.22s/1031steps.

The selected-source full checkpoint exposes a ridge-crest regression:2960m against2300–2900m, versus2840m in the isolated pre/post-conservation suites. Mean crest age increases0.443→0.988Myr. Other ridge checks pass except explicitly deferred segmentation (19km). A mountainRate0 control is running: because this fixture has no continental rock, it changes the conservative timestep bound without changing shortening physics. This is diagnostic, not a new default or acceptance relaxation. Evidence: in-progress `combined-weathering-level-8.json`.


### Passive island provenance and continued preservation comparisons

The old accretion-retention calculation added the **whole planet's net change in continental crust** to volcanic rock on the receiving plate. It therefore charged erosion of the old continent against retained island rock, and the original-continent check credited converted islands as original continental material. Those are source-accounting errors. Optional passive initial-volcanic markers now follow the three existing reservoirs through the same face fluxes, subduction masks, spreading, weathering, cover conversion and river routing. New magma is unmarked. Retained solid island rock excludes its sediment reservoir; the receiving plate, sinking plate, and original continent are counted separately. The 50–110%, ≤10%, and ≥98% targets are unchanged. Existing saved runs cannot be retroactively assigned exact provenance.

The default simulation allocates no marker storage. Tracking adds two vec4 records per slot (33,620,000 bytes at level 9), sharing the existing source binding, with no added compute pass. River marker loads add 8,405,000 bytes at level 9. Physical columns and this marker use the existing **equivalent-height column-unit convention**, not a density-resolved geological mass budget.

The first marker probe exposed an initial-upload bug: Three.js creates a storage buffer from the full CPU array without consuming its update ranges, so the next update restored reset-time markers. Clearing consumed ranges after the completed move readback fixes this. Both failing and corrected raw runs are saved as `provenance-v1-level-5.json` and `provenance-v2-level-5.json`. Corrected GPU level-5 checks:

| Probe | Relative marked-inventory error | Largest physical-column difference vs untracked | Excess marker above physical reservoir | Result |
| --- | ---: | ---: | ---: | --- |
| Rigid transport | 2.053e-10 | 0 | 0 | pass |
| Spreading, weathering and rivers | 5.271e-8 | 0 | 0 | pass |
| Cover conversion | 1.307e-7 | 0 | 0 | pass |
| New unmarked magma | 0 | 0 | 0 | pass |

All marker reservoirs are nonnegative. Movement and aging remain at eight storage bindings. The river mixed-source/basin-spill regression also conserves markers within 1e-7 and produces byte-identical physical arrays. Docs tests are 9/9 passing; typecheck passes and explicit 67-file lint is clean. Level-8 marker invariants and current/whole-arc accretion comparisons are running; this is not a feature-completion claim.

The bounded two-loop sliding-normal candidate (`transform-flux-loop`) passes **7/0/1** at level 8 in 637.27 s, 487 steps: slip 1500 km, area 101.7%, crust 98.9%, highest ground 530 m, sea incursion 0%, fault drift 36 km, new lava 0 m. Collision/Andes/island-arc preservation is running. The earlier unrolled-ring level-8 collision attempt was stopped at 02:16:58 UTC after more than 15 minutes without the first 6-Myr progress callback; `transform-rings-aborted-level-8.json` is incomplete evidence, not a verdict or a measured benchmark.

The intrusive-magma partition trial is rejected: Andes falls to **1/12**, with ocean consumption 4.4%, trench 510 m, height 8390 m, root 90 km, crest 1180 km inland, arc 560 km inland/684 km wide, wedge 1.57×, interior 960 m, area 75.2%, crust 97.5%; only range width 265 km passes. Regional intrusive/extrusive ratios alone do not justify this unstable joint behavior.

A ridge control changes only `mountainRate` to zero; there is no continental shortening in this fixture, but the global Courant bound changes. It gives crest 2880 m (pass) rather than 2960 m (fail), 643 rather than 649 steps, and preserves all other modeled checks. This identifies timestep/age sampling sensitivity; no cooling target or initial age has been altered. Ridge segmentation remains expressly deferred.

The whole-column arc-origin trial, before passive markers, is **5/1** with the corrected old-edge geometry: apparent retention 39.9% fails, root 34 km, growth 122 km, ocean consumption 97.6%, apparent original crust 101.9%, lower-plate lava 0.3% pass. The two inventory numbers still have the source-accounting errors above. It remains experimental, including the model-unit conversion limitation.

The selected weathering/ownership full checkpoint has reached collision: ridge **5/2**, Andes **10/3**, island-arc **8/1**, collision **11/0**. Collision retains 97.3% global crust/97.5% section crust, with 5960 m belt, 6070 m maximum, width 1015 km, root 74 km, interior 40 m, closing 12.2%, sediment 3350 m. The run is frozen before the latest measurement correction and will not substitute for the final-head suite.

The older spill + 150-km shelf comparison finishes **9/2/1** at level 8: shelves 265/221 km, breaks 640/1380 m (fail), shelf tilt 0.1/0.3°, slope 1.7/rounded 1.0° (second just below target), sediment 8710/5210 m, delivery 99%, rock 100%, rises 7.11/6.99×, loading subsidence 48.6%, shores 66/82 km, lava zero. Sea-level cycles remain deferred. This frozen earlier-physics comparison is not selected final-head evidence.


The task browser restarted around 02:42 UTC, restoring pages with new time origins. Its cause is not established. Later inspection disproved the initial assumption that restored pages were idle: restored session queues resumed concurrently. A second restoration overwrote `combined-weathering-level-8.json` at03:11:15UTC with a ridge-only rerun. Its earlier four-scenario measurements are retained in this report, but that raw partial file no longer contains them. `restored-queue-evidence-loss.json` records the loss. Completed baseline and isolated before/after conservation suites remain intact and have preservation copies. Interrupted jobs have no verdict. At03:15UTC only the task browser was stopped and relaunched with a fresh task profile, one page and one serial queue. No shared browser or daemon was changed. A fresh full current-source checkpoint replaces the interrupted partial run; no publication occurred.

Source-accounting review also reproduced a final-river readback defect. `getArrayBufferAsync` reads the GPU buffer without uploading pending CPU edits. A snapshot immediately after the final river solve could therefore omit that solve. In the stationary level-5 fixture after 1 Myr, the snapshot reports peak crust59.9980214596km while a probe that uploads pending attributes reports59.9975305080km (`river-readback-before-level-5.json`). The raw probe also shows a520m display-elevation offset because inspection subtracts `PLAINS`; that offset is separate from the readback defect. The regression compares physical crust/sediment instead. Per-buffer CPU freshness now makes snapshots, measurements and rift analysis read the authoritative copy. GPU motion/splits invalidate only the records they change. This adds no buffer or pass. Corrected live GPU validation is queued before further scenarios.

Corrected final-river readback passes: the snapshot and uploaded GPU probe both report59.9975305080km at the sampled peak, with zero crust/sediment difference. `river-readback-after-level-5.json` and `provenance-v4-level-5.json` preserve the evidence. All four source-marker invariants still pass after the readback correction: maximum error1.307e-7, no marker exceeding its reservoir, zero physical difference between tracked and untracked runs. Docs tests9/9, docs typecheck and explicit68-file lint pass. Level8 verification is running in the serialized recovery queue.


Level-8 passive provenance verification now passes all four probes (`provenance-v4-level-8.json`): transport inventory error2.094e-10, exchange/weathering/rivers1.075e-6, cover conversion1.199e-6, new unmarked magma0. Physical differences between tracked and untracked runs are exactly0 for every probe; all marker reservoirs are nonnegative with maximum excess0. Exchange remains7storage bindings, movement/aging8. The final-river readback and source-accounting implementation is validated as a measurement checkpoint; traced accretion and candidate preservation continue, and feature completion is still open.

## Inspection units and traced accretion follow-up

Inspection used to subtract the 520m plains elevation from land and scale submerged sediment/volcanic columns with the ocean-depth unit. Its labels say elevation above sea level and column thickness, so inspection now uses the same sea-level reference and surface-column units as snapshots. The live level5 final-river witness compares elevation, crust and sediment: all differences are exactly0 (`inspection-consistent-level-5.json`). This changes display values only. Docs typecheck and focused lint pass.

The current traced accretion baseline is3/3 (`provenance-current-v4-level-8.json`,218.33s/405steps): original island solid rock retained3.8%, lower-plate remainder0.1%, growth−11km, ocean consumption86.5%, old continent retained98.9%, no welded root. Direct source accounting leaves the physical accretion failure visible.

The whole-column capture candidate passes all six level8 checks (`traced-arc-whole-v2-level-8.json`,223.45s/405steps): island retention57.8%, lower-plate remainder1.1%, growth122km, ocean consumption97.6%, old continent99.0%, welded root34km. It carries volcanic material origin after drowning and converts trapped arc cover at a compressive continental contact. No initial topography or target changed. The subsequent unit audit below shows that its equivalent-height transfer does not conserve physical column volume, even before considering density differences. The root/retention pass therefore cannot establish physical completion. Pending preservation and level9 runs of this unselected conversion were cancelled. Neither duration is a warmed performance benchmark.

Delivery steering now retains this branch's history from718db80 and publishes only a validated `origin/fm/terrain-plate-scenarios`, without rebasing onto the advanced original branch. No publication has occurred.

## Sliding-potential gauge and physical-volume audit (unselected experiments)

The shared sliding streamfunction has an additive-constant defect. A rigid plate's potential is `spin · position`; blending two plates' potentials across a shared vertex is only valid after their constants agree along the contact. The earlier uniform test used identical spins on both plates and did not exercise this difference.

`transform-gauge.mjs` checks opposite rotations about normalized[0.3,−0.5,0.81], with the contact at `axis · position = 0.4`. At levels6/7/8 the unaligned potential requests128.8/247.4/484.6% of a cell's column in one production timestep. A boundary-sampled gauge offset reduces those fractions to10.5/10.7/10.8%, with uniform divergence below1e−14. A great-circle contact has no offset and does not expose the defect. This CPU diagnostic uses the known contact to isolate the flux formula; production classification still has to find the contact from the plate field.

The task-only gauge prototype reduces pairwise potential differences in the existing counter buffer, solves plate offsets on the CPU, and stores them in unused plate-record components. It adds18,432bytes of counter storage and no pass, binding or readback. Cost is not yet benchmarked. A face-velocity fallback breaks the uniform-flux cancellation: both direct face averaging and the bounded gauged variant regress level7 transform height. Removing that fallback gives level7 **6/1/1** (300m peak,99.8% crust,103.3% area; area fails). It is not selected. A curved level6 uniform test still changes columns by34.5%, despite conserving each reservoir within3.5e−5. The contact classifier covers only85.5% of that coarse curved boundary, versus100% at levels8/9 (`sliding-coverage.json`); a level8 GPU curved-contact check and island-arc/collision/transform preservation are queued. Neither gauge alignment nor a passing straight fault proves positivity at arbitrary contacts.

Other rejected comparisons remain outside source:

| Experiment | Result and reason |
| --- | --- |
| Local memory of oceanic upper-plate polarity | Andes9/4 at default shortening; range width132km loses a pass. At shortening0.3 it is8/5, including consumption83.8% and wedge2.84× failures. |
| Wave-driven marine sediment on the current source | Level7 margin9/2/1; break depths2420/700m and slope1.4/0.7° fail. Adding wave run-up gives8/3/1. |
| Narrower hotspot permeability vents with uncapped supply | Level8 hotspot6/2/1; continuous573km track and−190m island fail. |
| Ridge transect diagnostic | Level8 ridge5/2. Eighteen of21 sampled crest transects have age1Myr/depth2965m; mean age0.9846Myr. The2960m crest failure is not caused by averaging across the axis. Segmentation remains deferred. |

The physical unit audit finds a separate conservation error. One stored continental unit represents42.9km of crust, while one stored sediment or volcanic unit represents6.5km. A one-for-one transfer between these reservoirs conserves display-height units but not physical column volume. The equal-volume conversion is `surfaceToCrust = 6.5 / 42.9`; this discrepancy exists even at equal rock density. Density-dependent mass accounting remains a further limitation.

Saved physical inventories, computed as the sum of crust thickness in km plus sediment/volcanic thickness in km, demonstrate the discrepancy:

| Saved experiment | Physical column volume retained | Existing model-unit check |
| --- | ---: | --- |
| Old range, `progress-preserve-level-8.json` |97.3460%|100% rock kept |
| Margin, `spill-margin-level-8.json` |92.9455%|100% rock kept |
| Whole-arc candidate, `traced-arc-whole-v2-level-8.json` |100.8915% despite subduction|six feature checks pass |

A full level8 suite is frozen at source1f28198 as `physical-units-before`, before any new physical correction. Its first four completed results are ridge5/2, Andes10/3, island-arc8/1 and collision11/0. Collision retains97.1% global and97.4% section crust, with5950m mean belt,6070m maximum,992km width,74km root and3470m sediment. This fresh checkpoint includes authoritative final-river readback. It is still running and is not a final-head suite.

The isolated `physical-units` candidate converts continental erosion to surface-column volume and cover incorporation to continental volume. Passive markers use one common surface-volume unit across all reservoirs; continental marker bounds and old-continent subtraction use the conversion factor. Closed-scenario rock inventories and delivery ratios use physical volume. All existing target intervals are unchanged, and no GPU buffer/pass/binding is added.

CPU pond/coast probes at levels5–9 conserve physical volume within1.43e−8 and source markers within3.3e−9, with identical physical arrays whether tracing is enabled or disabled. However, the isolated conversion fails the existing651m pond ceiling: a650m flat continent develops a1047m deposit at level9. The audit exposes two further defects rather than justifying a looser check:

1. Deposited sediment on land raises the surface without loading the basement. A task-only variant applies the existing crust/mantle buoyancy ratio to emerged sediment while retaining the existing half-thickness submerged loading rule. It restores the pond bound through level8, but level9 still reaches839m.
2. The upstream-first deposition sweep does not revisit earlier transport when a downstream bed rises. Instrumentation locates the level9 overshoot in land deposition, before the marine spill solver. A coupled drainage-tree solve represents each subtree's sediment outflow as an affine function of its downstream bed height. Available-sediment and non-reversed-flow bounds preserve nonnegative cover and physical volume. This uses the existing drainage graph; it does not prescribe a target surface.

The latest task-only variant, `physical-rounded`, also converts transport capacity to the common surface-volume unit. Its solver stops switching bounds below the precision of stored Float32 columns; an earlier version cycled on sub-millimetre bed differences. The independent651m ceiling and1e−7 inventory tolerances stay unchanged. All ten pond/coast probes pass at levels5–9: highest pond650.0006m, maximum volume error1.43e−8, maximum marker error3.24e−9, no negative column, and byte-identical physical arrays with/without markers. Maximum marker excess6.44e−7 is Float32 rounding in common surface-column units.

The coupled prototype adds three Float64 arrays and one Uint8 array:26,265,625bytes at level9, giving137,582,747bytes untraced or145,987,747bytes with river marker loads. Its level9 global pond/coast CPU probes took1.25/1.05s while the SwiftShader suite was active; these stress timings are not warmed frame benchmarks. CPU-only old-range runs omit GPU crust spreading and still fail height at levels8/9, so they do not establish feature or level agreement. GPU provenance and collision/margin/erosion checks are queued. All new physical variants remain outside the repository implementation pending preservation, full before/after suites, level agreement and cost measurements. Oceanic basement remains implicit; no untracked rock is added to repair an accretion root.


## Repeated transport and consistent vertical units (still unselected)

The earlier `physical-rounded` solver passed one-step ponds but failed to converge in the level9 old-range run at year33. It was removed from the GPU queue. Strict residual convergence fixes that case but still cycles in rugged closed basins; unrestricted subdivision was too costly and was stopped without a result. These failed experiments are not validation evidence for the selected source.

`physical-hybrid` bounds the coupled active-set solve to16 iterations, then uses symmetric paired exchanges when necessary. Each fallback exchange includes the receiving bed's rise, preserves physical volume, and cannot reverse the local slope. Erosion and passive markers transfer the actual Float32 column difference rather than the requested unrounded cut. The production source remains unchanged.

| CPU probe | Result |
| --- | --- |
| Ten pond/coast cases, levels5–9 | Unchanged651m pond ceiling passes; largest physical-volume error4.19e−12; marker error6.45e−9; nonnegative columns; marker excess≤2.39e−7. |
| Nine repeated dry/rugged/fragmented cases, levels5/7/8,12Myr | Physical-volume error≤3.43e−10; marker error≤2.11e−10; marker excess≤4.77e−7; traced and untraced physical arrays identical. |
| Old range,60Myr, levels7/8/9 | Height retention77.4/90.3/97.0%; delivery90.6/71.8/55.6%. Levels8/9 height still fail. These runs omit GPU crust spreading. |
| Half-year old-range steps, levels8/9 | Height90.4/97.0%, delivery71.5/55.8%; no fallback in120steps. One-year runs used zero/one fallback in60steps. |

The dry closed-basin cases use fallback in10/12steps at level5 and12/12steps at levels7/8. Rugged and fragmented cases converge without fallback. This is an explicit accuracy limitation, not proof of timestep independence in every terrain. Scratch remains26,265,625additional CPU bytes at level9, without additional GPU passes, buffers or bindings. Evidence: `physical-hybrid-rivers-check.json`, `physical-hybrid-repeat.json`, `physical-hybrid-erosion-cpu.json`, `physical-hybrid-halfyear-cpu.json` and their build scripts.

A separate vertical-unit witness reproduces five failures out of nine analytic checks. With the old sign-dependent scale,1000m of submerged lava raises the surface1230.77m,1000m submerged sediment raises it615.38m instead of500m, and removing1km of continental crust lowers the surface186.48m instead of151.52m. A6000m volcanic pile on100Myr floor emerges1533.22m rather than502.42m. Emerged sediment also lacks its basement load.

`physical-dimensions` combines the physical-volume/river candidate with one6500m elevation unit on both sides of sea level. The6500m surface-column and42.9km continental-column thickness units remain distinct. GDH1 still gives−2600m at birth and−5497.58m at100Myr. The former `max(oceanFloor, continental−seaLevelCrust)` also capped even zero-crust ocean at−5303m under the common scale. The candidate removes that phantom support by treating subthreshold continental columns as partial coverage by the existing minimum buoyant continental endmember, mixed with bare ocean floor. This endmember assumption is explicit and requires feature validation. There is no new target-height parameter or added oceanic basement material.

All nine analytic checks now pass within1e−8m (`vertical-units-before.json`, `vertical-units-after.json`). The existing initial passive-margin slope drop is preserved in metres. Elevation palette and terrain rendering prototypes use the same sea-level reference. Ten pond/coast and nine repeated terrain cases retain the conservation/nonnegativity results above; virtual full-docs typecheck passes. GPU provenance, final-river readback and a full level8 suite are queued as `physical-dimensions-full`, after isolated unit correction and preservation comparisons. None of these new variants is selected or a completion claim.

The fresh full `physical-units-before` checkpoint has completed eleven scenarios: ridge5/2, Andes10/3, island-arc8/1, collision11/0, rift6/3, margin9/2/1, hotspot6/2/1, transform5/2/1, accretion3/3, erosion7/0/1, level agreement3/2. Its level7/8 Andes height differs44% and width67%; erosion height differs4% and width0%. Margin physical volume is92.9047% despite100% in the old model-unit check. Planet is still running. Cross-level results now include five comparisons, so totals must be counted from the completed suite, not the historical108-check count.

The sliding gauge queue also records the maximum outgoing column fraction in one extra counter word (18,436bytes total added counters). Its curved level8 probe requires at most1/2 outgoing fraction: volcanic reconstruction is bounded at1.5× the source column, but the monotone continental/sediment face reconstruction can reach2×. The stricter bound covers all three reservoirs. This diagnostic adds no pass or binding and is still pending.


## Completed full checkpoint before physical-unit corrections

The full level8 suite frozen at1f28198 finishes **80pass,25fail,4deferred** in4809.72s of summed scenario time. Chrome145 reports the Google SwiftShader adapter; the eight-storage-binding guard remains active. CPU diagnostics overlapped parts of this correctness run, so this is not a warmed frame benchmark. Original targets and thresholds are unchanged. The present five-check level-agreement scenario makes109total checks, versus108in the historical baseline.

| Scenario | Pass | Fail | Deferred | Seconds |
| --- | ---: | ---: | ---: | ---: |
| ridge | 5 | 2 | 0 | 265.14 |
| andes | 10 | 3 | 0 | 256.28 |
| island-arc | 8 | 1 | 0 | 255.43 |
| collision | 11 | 0 | 0 | 284.54 |
| rift | 6 | 3 | 0 | 339.78 |
| margin | 9 | 2 | 1 | 823.30 |
| hotspot | 6 | 2 | 1 | 273.94 |
| transform | 5 | 2 | 1 | 199.59 |
| accretion | 3 | 3 | 0 | 195.39 |
| erosion | 7 | 0 | 1 | 412.53 |
| levels | 3 | 2 | 0 | 87.02 |
| planet | 7 | 5 | 0 | 1416.79 |

Planet passes bimodality7.6%, mean land690m, land above3000m3.1%, drowned continental margins26.3%, old model-unit rock95.9%,11plates and median speed2.4cm/yr. Land20.5%, continental area27.6%, maximum11210m, sea4920m and shallow sea2.4% still fail. Its physical column-volume ratio is88.34%; the95.9% model-unit result does not establish physical conservation.

Complete raw evidence is `physical-units-before-level-8.json`, preserved as `preserved-20261206-physical-units-before-level-8.json`; SHA256 `b0471db27a3f7384a1f048ed810ea9ee59489940ad4fc20927714f4d46ce538a`. `physical-units-before-checks.json` contains every check without map/height arrays. The comparison after dimensional correction is queued, and final-head evidence remains outstanding.

Firstmate's steering004 reports checkpoint77f5571 pushed and verified on `origin/fm/terrain-plate-scenarios`. That checkpoint publication is separate from final feature validation. Work continues on the same branch.

A stricter movement-bound prototype retries only the move pass when measured outgoing fractions exceed0.5, before the input state is overwritten. It restores plate rotations and move-owned counters, retains prior aging counts, and advances physical time only for accepted steps. It adds no GPU buffer/binding; rejected steps add a movement dispatch and readback, whose cost remains unmeasured. A high-spin level5 stress probe will verify conservation, nonnegative columns, passive source bounds, age and exact census totals. Virtual full-docs typecheck passes. This prototype is task-only and unselected.


## Sliding transport probes and rendering reference

The curved-contact level-8 gauge probe passes uniform-column and inventory checks: maximum relative uniform error 1.4422e−4, largest reservoir inventory error 4.84e−8, and maximum outgoing fraction 0.100864. Both uniform and varying columns stay positive. However, thermal age differs by 82.698 Myr from the expected 83 Myr: gap metadata can describe newly created ocean floor even when conservative transport retains an old continental column. This is a separate failing invariant. The candidate is not selected. Evidence: `transform-gauged-circle-level-8.json`.

The high-spin stress fixture uses 0.15 radians/Myr solely to exercise the stability path. The original movement produces negative material columns and a 1.3026e−4 volcanic-inventory error. The measured-bound prototype rejects four trial movements and accepts five steps to reach 0.5 Myr. Its maximum accepted outgoing fraction is 0.450001; all columns and markers stay nonnegative, marker excess is zero, and every reservoir inventory error is below 4.4e−9. Both area/continent census totals and the uniform fixture's settled/moved rock counters exactly count accepted steps. Age rounding error is 1.53e−5 Myr. Rejected trials do not advance time or duplicate census totals. Evidence: `movement-bound-before-level-5.json`, `movement-bound-after-level-5.json`. The 5.87/6.02-second stress runs include shader setup and are not warmed performance measurements.

A task-only metadata correction retains the transported continent's age and stress when an ownership gap still contains continental rock, and prevents an explicitly classified sliding gap from creating new floor. Continental and oceanic curved-contact age checks are queued. It adds no GPU allocation or pass and passes virtual docs typecheck.

The isolated physical-unit candidate passes all four GPU level-6 source-provenance probes: maximum inventory error 2.473e−7, zero physical difference between tracked/untracked runs, no negative markers and zero marker excess. Margin/erosion feature checks are running. Evidence: `physical-units-provenance-level-6.json`.

The committed elevation palette and Tectonic Earth base-height mapping now use the same sea-level datum as snapshots and inspection. They previously subtracted the 520 m plains offset on land; the palette also clamped near-zero heights. The docs describe the corrected reference. This display correction does not alter simulated columns or numerical scenario checks. Docs typecheck and focused source lint pass.


## December 6 GPU ownership requirement and hardware reproduction

The requested GPU-only behavior requirement supersedes the original optional CPU
river path. `GPU_SYSTEMS.md` inventories the existing GPU/CPU behaviors, ownership,
units, integration order and outstanding physical-model gaps. CPU river candidates
remain correctness experiments, not final implementations.

A hardware path is now working through chrome-devtools-axi with a separate task
profile and Windows Node 24.3.0/Chrome 158, launched from WSL without changing shared
browser or GPU infrastructure. WebGPU reports NVIDIA Lovelace, nonfallback, and
supports timestamp queries. Windows nvidia-smi identifies RTX 4090, driver 610.88,
24564 MiB. Linux Vulkan exposes llvmpipe; the previous Chrome 145/SwiftShader
measurements must not be presented as hardware frame pacing.

The first hardware capture imports the actual `PlateTectonicsScene`, canvas and
controls, bundled in production mode. Initial control changes only: level 9 and
paused, then normal playback. Fixed seed 9, ten plates, land 0.3, speed 6 Myr/s,
1280×800 canvas, DPR 1, default globe camera `[2.5,-1.9,1.5]`, up `[0,0,1]`, FOV 40.
Observation hooks record normal method calls and WebGPU API operations. This is the
interactive scene, not the 16×16 feature runner. The standalone host omits the docs
navigation shell. The task's SwiftShader queue was stopped before capture, with
remaining jobs saved for migration to hardware; its partially completed erosion
run has no verdict.

The 65.10 s playback window advanced 142.1784 Myr (4583 movement steps, 44647
exchanges, 142 river solves); no GPU validation or page errors. The selected 6 Myr/s
is not achieved: actual throughput is about 2.18 Myr/s. The existing frame/backlog
clamps discard requested elapsed simulation time; a rewrite must preserve physical
work instead of reporting a pacing win by doing less.

| Metric, milliseconds | First 10 s | Remaining 55.10 s |
|---|---:|---:|
| rAF interval median | 8.3 | 8.3 |
| rAF interval p95 | 191.7 | 16.6 |
| rAF interval p99 | 391.6 | 275.0 |
| Worst rAF interval | 1816.7 | 308.3 |
| Advance-call median | 387.1 | 316.75 |
| Advance-call p95 | 522.7 | 400.1 |
| Advance-call p99 | 4132.2 | 418.3 |
| Advance-call worst | 4132.2 | 432.0 |
| River-containing advance median | 413.6 | 347.2 |
| Non-river advance median | 93.4 | 78.8 |
| Main-thread long-task count | 15 | 130 |
| Main-thread long-task median | 299.0 | 264.5 |
| Main-thread long-task p99 | 398.0 | 309.0 |

There were 147 rAF intervals over 33.33 ms. rAF gaps are observable pacing proxies,
not a count of compositor-dropped frames. The panel runs near 120 Hz, so the scratch
summary's estimated 60-Hz missed opportunities must not be confused with actual
dropped frames. Browser trace analysis remains required.

Rivers consumed 37.2501 s CPU in total (10.5765 s routing), plus 1.7504 s readback
wait. The trace recorded 5031 mapAsync calls, 5050 GPU buffer allocations and
7,276,550,936 bytes cumulatively allocated (not peak live memory). Synchronous
createComputePipeline calls returned in 0–0.1 ms; those API timings do not measure
asynchronous shader compilation. The 4.132 s first advance includes shader build,
compilation, transfer and work; further trace attribution is needed.

Evidence in the task directory:
- `hardware-adapter-level-0.json`, `hardware-vulkaninfo.txt`;
- `interactive-before-gpu-cold-warm-level-9.json`, compact
  `interactive-before-gpu-summary.json`;
- `build-interactive.mjs`, `interactive.tsx`, `interactive-observe.ts`,
  `serve-interactive.mjs`, `browser-hardware.sh`, `windows-mcp.cjs`;
- `hardware-queue-migration-level-0.json` records interrupted and pending jobs.

A longer warm capture with actual per-pass GPU timestamp queries is in progress;
natural rifting has already increased the active plate count from 10 to 21 by
558.51 Myr. These results reproduce the problem; no performance fix is claimed.


### Longer hardware trace: GPU costs and natural rifting

The following 210.0006 s warm window advanced from 142.1784 to 625.6974 Myr.
Thirteen natural rifts increased the plate count from 10 to 23. Reorganisation
median/p95/worst was 3.4/24.8/51.5 ms; rift-containing updates were 23.0 ms median,
51.5 ms worst. The GPU split itself was only 0.023552 ms median, 0.047104 ms worst.

| GPU pass | Samples | Median ms | p95 ms | p99 ms | Worst ms |
|---|---:|---:|---:|---:|---:|
| Move | 15,640 | 0.889856 | 1.375232 | 1.625088 | 8.938496 |
| Exchange from 1 | 55,226 | 0.097280 | 0.184320 | 0.210944 | 12.767232 |
| Exchange from 0 | 55,226 | 0.097280 | 0.186368 | 0.207872 | 18.254848 |
| Age | 15,640 | 0.591872 | 1.091584 | 1.323008 | 6.244352 |
| Split | 13 | 0.023552 | 0.047104 | 0.047104 | 0.047104 |

These are actual WebGPU timestamp differences around each compute pass. Query
results were read after playback stopped; no timestamp readback chose or delayed
a simulation step. Query blocks were allocated as needed, so this diagnostic
capture has some profiling overhead. The first 65-second capture did not add
these queries. Each before/after comparison must use the same instrumentation.

The main thread stalled for **25.802 s** at roughly 571 Myr. The enclosing advance
lasted 26.0985 s, of which the river CPU counter accounts for 25.7964 s. The browser
trace independently records RunTask duration 25,802,306 µs and CPU thread duration
25,055,052 µs. This is not a GPU compilation or rift rewrite stall. Identifying the
exact river subroutine still requires deeper attribution; the combined river
path includes priority flood, incision, transport, deposition and repeated basin
spill searches. The CPU path cannot remain in the requested implementation.

Warm-window rAF median/p95/p99/worst: 8.3/16.7/225.0/25,800.4 ms. Main-thread long
tasks: 483, median 211 ms, p95 337 ms, p99 421 ms, worst 25,802 ms. Raw trace contains
12,606 DroppedFrame events across its full bounds; that number is not yet filtered
to the playback window or deduplicated by frame identity, so it is not a final
presentation of dropped-frame rate.

Raw proof: `interactive-before-gpu-rifting-level-9.json`,
`interactive-before-gpu-rifting-summary.json`, `interactive-gpu-profile.js`, and
`interactive-before-gpu-rifting-trace.json.gz` (SHA256
`6195d8151cc1d4cbbc19270ac8b627c6c6f951cbbbe9d3f0b6b8509025e61516`).
The trace export's MCP response timed out, but the complete gzip was written and
stream-parsed successfully. `interactive-before-gpu-cdp-analysis.json` records
trace-level corroboration. No final frame-pacing improvement is claimed.

### First isolated GPU river component

`systems/drainageArea.ts` accumulates catchment cell counts by parallel binary
receiver jumps. Each round copies the previous counts and then atomically scatters
them to the doubled ancestor; separate dispatches provide the necessary global
barrier. The identity product `(I + P)(I + P²)...` sums every upstream contribution
exactly once on an acyclic receiver forest. Inputs/outputs, units, DAG precondition
and outlet sentinel are documented with the system. No simulation readback is
used. It allocates 16 bytes per slot and uses at most three storage bindings.

The same builder is independently executed by `scenarios/drainageArea.ts` on the
RTX4090. Single outlet, branched catchment, separate outlets plus grid padding,
and a 1,025-cell chain all have zero integer area error and exactly preserve total
catchment weight at outlets (4/4). Evidence:
`hardware-gpu-drainage-area-level-0.json`; docs typecheck and focused two-file lint
pass. This component is not yet wired into the live river path. Routing,
incision/transport/deposition, GPU plate systems and the readback-free scheduler
remain open, as does the level-9 memory/time measurement for this component.

### Hardware follow-up of physical candidates

The unit-only candidate preserves physical rock at 100% but gives margin 7/4/1
and erosion 6/1/1; range width is 2.36× (limit 1.60×). The coupled conservative
river candidate keeps collision 11/0 and physical rock at 100%, but margin remains
7/4/1, hotspot 6/2/1 and erosion 6/1/1 (width 1.64×). These are not selected fixes.

The thermal-metadata correction passes continental curved sliding at level 8:
age error 9.1553e-5 Myr, maximum relative column error 1.5491e-4, maximum volume
error 5.183e-8, outgoing fraction 0.100864. Oceanic sliding preserves age but still
loses 0.056–0.114% of cover volumes and fails uniformity (maximum error ~0.99964).
Those failures remain open; the continental result is not whole-system proof.

The unguarded gauge-only preservation experiment became unstable in island-arc:
recorded outgoing fraction 11.36085 exceeds the proved 0.5 limit, with 5,913
exchange substeps in one step by 38.06 Myr. It was interrupted without a final
verdict and is not selected. `hardware-gauge-stability-observation.json` preserves
the progress evidence. The hardware dimensional candidate's full suite is next.


### Full dimensional candidate: not selected

The hardware full level-8 run completed **75 pass / 30 fail / 4 deferred**, 109
checks, in 112.2894 s. The earlier 80/25/4 before-run used SwiftShader; its wall
clock cannot serve as a performance comparison with this hardware run. Full raw:
`hardware-physical-dimensions-full-level-8.json`, SHA256
`443ce14bb1f4e166d58dc55badd2f60b73b3496cb25ca4bb94df2fdd22c38d33`.
`hardware-physical-dimensions-checks.json` preserves every check without maps.

| Scenario | Pass / fail / deferred |
|---|---|
| Ridge | 5 / 2 / 0 |
| Andes | 10 / 3 / 0 |
| Island arc | 8 / 1 / 0 |
| Collision | 10 / 1 / 0 |
| Rift | 7 / 2 / 0 |
| Margin | 7 / 4 / 1 |
| Hotspot | 6 / 2 / 1 |
| Transform | 5 / 2 / 1 |
| Accretion | 3 / 3 / 0 |
| Erosion | 6 / 1 / 1 |
| Level agreement | 3 / 2 / 0 |
| Planet | 5 / 7 / 0 |

Collision height 6060 m exceeds its unchanged 6000 m maximum; range width remains
1.64× versus 1.60×. Planet sea depth remains 4960 m, mean continental coverage
28.4%, and maximum elevation 10950 m. The physically consistent unit conversion
is still required, but this candidate does not preserve passing features and is
not selected as a completed fix. No threshold was changed.

### GPU drainage routes and measured component costs

`systems/drainageRoutes.ts` solves the minimax spill-elevation equation with
parallel relaxation. Shortest physical distance resolves flats; equal labels
choose the steepest gradient, then slot identity only for equal gradients. This
is a numerical drainage approximation, not a rainfall/runoff or shallow-water
simulation. The filled surface is temporary routing state and never modifies
bedrock. The depression-filling formulation is consistent with
[Barnes, Lehman and Mulla's priority-flood problem](https://arxiv.org/abs/1511.04463);
this implementation uses relaxation rather than their CPU priority queue.

A GPU convergence counter writes the indirect dispatch size. The host submits a
fixed schedule without reading intermediate convergence. Once solved, additional
rounds dispatch zero cells. All 6 small fixtures pass: downhill chain, spill rim,
flat nearest-coast drainage, no-outlet boundary, steepest gradient, and a changed
receiver when physical edge lengths differ. No cycles, incorrect receivers or
reachability errors occurred. The area builder now accepts GPU field callbacks,
so route output feeds accumulation directly without a receiver readback/copy.
Its existing 4 fixtures still pass. At most 5 storage bindings are used.

A spherical cap fixture then runs both actual builders, with analytic height
`4(z - 0.25)` km, real spherical neighbours/edge lengths and ocean outlets. The
fixture is authored initial data; the simulation has no cap-specific rule.
Levels 7/8/9 all converge, leave the analytic surface unchanged, have no unreachable
real cells, and exactly conserve contributing cell counts at outlets.

| Level | Actual route iterations | Route GPU ms | Route submit CPU ms | Route completion ms | Area GPU ms | Area completion ms |
|---|---:|---:|---:|---:|---:|---:|
| 7 | 112 | 25.829 | 2.433 | 43.333 | 0.329 | 4.767 |
| 8 | 223 | 34.301 | 4.033 | 69.833 | 0.872 | 5.967 |
| 9 | 445 | 31.207 | 7.667 | 87.233 | 0.697 | 4.433 |

Values are means of three warm repetitions following initialization/compilation.
GPU time sums actual timestamp pairs; completion includes host submission and
queue completion, while result readback is afterwards. Timing is not monotonic
across levels; these three samples are a component measurement, not a broad
hardware performance guarantee. The level-9 fixture submits 1028 route rounds,
with zero-cell dispatch after convergence; a live scheduler must spread bounded
batches across frames. Submitting a whole solve in one frame is not acceptable
frame-pacing evidence.

Level-9 new GPU storage is **33,620,020 B routing + 16,810,000 B area**. No per-cell
host simulation arrays or behavior readbacks are used by these builders. Their
small single-thread preparation passes and extra buffers are now measured, not
assumed free. The 31.2 ms aggregate route GPU cost and 87.2 ms completion mean
runtime scheduling/optimization remains necessary. These builders are still not
wired into the live river path.

Proof: `hardware-gpu-drainage-routes-gradient-level-0.json`,
`hardware-gpu-drainage-area-functions-level-0.json`,
`hardware-gpu-drainage-benchmark-level-{7,8,9}.json`, and reproducible task source
`gpu-drainage-benchmark.ts`. Docs typecheck and four-file lint pass. The full
feature/interactive before-after validation remains open.


### GPU implicit river incision

`behaviours/streamPower.ts` writes the existing channel-averaged stream-power
coefficient with explicit km/km²/Myr units. `systems/riverIncision.ts` solves the
implicit downstream dependence by composing capped affine functions. If
`f(x)=min(c,a+b*x)`, then composition has coefficients
`a'=a+b*a_parent`, `b'=b*b_parent`, `c'=min(c,a+b*c_parent)`.
Receiver doubling evaluates the complete drainage forest in `ceil(log2 N)`
passes. The cap prevents incision from raising a depression; ocean base level
is zero for the incision variable while submerged terrain is left unchanged.

Four analytic hardware fixtures pass exactly: downstream coupling, depression
without uplift, branched tributaries, and zero forcing/submerged outlet. A one-Myr
exponential-decay fixture with 1/2/4/8 substeps matches implicit Euler to within
3.32e-8 km and its error against the continuous solution decreases monotonically
0.132121 → 0.076565 → 0.041721 → 0.021865 km. This tests time integration without
material conversion or deposition, which remain separate obligations.

The actual spherical routing and area fields at levels 7/8/9 feed this builder
directly on GPU. Residual checks independently substitute the computed heights
into the coupled implicit equation. No bound violations occurred; maximum
residual is 4.77e-7 / 7.16e-7 / 7.16e-7 km respectively.

| Level | Incision GPU ms | Submit CPU ms | Completion ms | New GPU bytes |
|---|---:|---:|---:|---:|
| 7 | 0.068949 | 0.200 | 4.200 | 2,113,568 |
| 8 | 0.102741 | 0.267 | 8.433 | 8,421,408 |
| 9 | 0.252587 | 0.167 | 4.100 | 33,620,000 |

Means of three warm repetitions; initialization/compilation precedes measurement.
GPU timestamp pairs cover compute passes; completion includes submission and
queue completion, with diagnostic readback afterwards. Combined route/area/
incision scratch at level 9 is 84,050,020 bytes before any future aliasing.

The builder produces a lowering request in physical km. It does not equate that
height with removed solid volume and does not yet mutate the live C/S/V columns.
A separate conservative conversion must account for each reservoir's loading
response, remove matching provenance, and supply sediment transport. No live
river speedup is claimed while that integration remains unfinished.

Proof: `hardware-gpu-river-incision-bindings-level-0.json` and
`hardware-gpu-incision-benchmark-level-{7,8,9}.json`. The fixture harness now records
the maximum binding count across repeated same-named pipelines instead of only
the last instance. Docs typecheck and three-file lint pass. No physics feature
threshold changed.


## GPU physical column conversion (isolated, December 6)

`behaviours/rockColumns.ts` supplies the same pure TSL operations exercised by
`scenarios/rockColumns.ts`; it is not yet connected to live rivers. C/V are solid
km, S is bulk km, and passive markers are solid-equivalent km. With existing
crystalline density 2800 kg/m³, mantle 3300, water 1000 and saturated sediment
2200, porosity is 1/3. Solid inventory is C + (2/3)S + V. The sediment density is
an explicit loading approximation, consistent with a published modelling value,
not a fitted feature target: [Patton et al. 2024, Table 2](https://doi.org/10.1016/j.earscirev.2024.104936).
That paper uses different bedrock/water densities; this implementation retains
this simulation's stated crystalline density and uses fresh-water density.
Compaction, evolving porewater and volcanic flexural compensation remain omitted.

Airy sediment responses are 1/3 above water and 11/23 below water, with continuous
emergence. Subaerial erosion removes loose cover, lava, then basement, respecting
their surface responses and available columns. It emits bulk sediment from the
actual float32 solid removed. An unrepresentable removal emits zero sediment.
The caller must bound the requested incision to land above sea level.

On the same RTX 4090/Chrome 158 hardware, all six material fixtures and all six
loading fixtures pass. The worst solid-inventory error is 7.46e-8 relative, marker
error 3.50e-8, and column deviation from analytic values 1.53e-6 km. Metadata is
unchanged; columns and markers remain nonnegative and bounded. The mixed fixture
removes 1 km of surface elevation and emits 3.3999977 km bulk sediment, conserving
its solid inventory exactly at the readback precision. Four storage bindings are
used by the combined material fixture; the loading fixture uses one. These are
material/height witnesses, not a transport or whole-planet conservation verdict.

Reproduction: call `checkRockColumns(renderer)` from the scenario module with an
initialized WebGPU renderer. Task harness bundle `gpu-rock-columns`, method
`runRockColumnsCheck("hardware-gpu-rock-columns")`, saves
`hardware-gpu-rock-columns-level-0.json` under the task proof directory.
SHA256: `bbb2bfedda199bfa8cf3a75ac8a70744a17c8c072c1f3294689787ad76f46627`.
Docs typecheck and focused two-file lint pass. Live conversion, inventory
measurements, transport/deposition and combined feature preservation remain open.


## GPU tree linear solver for implicit transport (isolated, December 6)

`systems/treeLinearSolve.ts` solves a grounded tree Laplacian
`a_i x_i + sum_j w_ij (x_i - x_j) = b_i` by parallel Schur elimination of
nonadjacent degree-0/1/2 nodes and reverse substitution. Inputs must be symmetric
nonnegative weights on an acyclic graph, maximum degree eight, with a positive
anchor in every connected component. It preserves the positive anchor separately
from edge weights to avoid cancellation in stiff diffusion systems. A fixed
integer priority hash selects the elimination order only; it does not affect any
physical law. GPU counters gate completion, incomplete/singular solves cannot
start substitution, and the host only submits batches. This is a numerical
component for the pending transport solve, not a new sediment model or live path.

Nine manufactured GPU fixtures pass: isolated cell, 1025-cell chain, binary tree,
degree-eight star, stiff uniform chain (weight 1e6), single-anchor chain,
disconnected components, deliberately incomplete elimination and a singular
component. Maximum solution error in complete nonsingular fixtures is 9.54e-7;
maximum scaled backward residual is 8.31e-8. The long chain contracts in 16 rounds.
No shader exceeds eight storage bindings. A typed boolean correction was made
after the first run; the final fixtures rerun and docs typecheck/focused lint pass.

The spherical benchmark uses the same level-dependent drainage forest, a
manufactured field `2 + z`, anchor 3 and coefficients from the stream-power
transport weight (20 times incision). Both the known field and the original
matrix equation are checked; every fixture passes. NVIDIA RTX 4090, Chrome 158,
same hardware session, three warm repetitions after one cold build. Timestamp
query totals are actual GPU pass time, separate from CPU submission and queued
completion. The 64 scheduled forward/back rounds are a fixture budget whose
completion is checked, not an assumed physical convergence criterion.

| Level | Actual rounds | Max error km | Scaled residual | Warm GPU ms | CPU submit ms | Completion ms | Scratch bytes |
|---|---:|---:|---:|---:|---:|---:|---:|
| 7 | 13 | 1.19e-06 | 1.37e-07 | 22.471 | 1.533 | 36.467 | 12,681,436 |
| 8 | 14 | 1.19e-06 | 1.64e-07 | 20.404 | 1.500 | 33.033 | 50,528,476 |
| 9 | 16 | 1.43e-06 | 1.73e-07 | 19.866 | 1.267 | 30.000 | 201,720,028 |

The three-sample timings are not monotonic in resolution and are not a general
scaling claim. Level-9 storage is substantial: 201,720,028 bytes before reuse.
Runtime batching, storage reuse, nonlinear transport, positivity and marker
continuity remain open. An equation solve alone does not prove rock conservation.

Reproduction: `checkTreeLinearSolve(renderer)` runs the committed fixtures.
Task harness `gpu-tree-benchmark` calls `runTreeLinearCheck` then
`runGpuTreeBenchmark(level, "hardware-gpu-tree-benchmark")` at 7/8/9. Raw files and
SHA256 under the task proof directory:

- `hardware-gpu-tree-linear-final-level-0.json`: `ddc40b85eb2dddf8f517bb3259cc6266233364a79a5913b730e1d6fc4930e445`.
- `hardware-gpu-tree-benchmark-level-7.json`: `1a132ea2b32147a409f5b47ca837c0b3e198f3badb4a7ea475d972ec726545b7`.
- `hardware-gpu-tree-benchmark-level-8.json`: `662e41b8424ad2ef0792069ee747b445072c67bc053cfc45f457971ea5bae41c`.
- `hardware-gpu-tree-benchmark-level-9.json`: `492c34bb170e865897aca705a0b69e82f981c8e39f255c0f3b16a255991d7040`.


## GPU rigid plate rotation and transport exclusions (December 6)

`systems/plateRotation.ts` applies `behaviours/rigidRotation.ts`, the quaternion
exponential of world angular velocity in rad/Myr. It writes only the pose;
activity, angular velocity and interval are inputs. World-space rotation
left-multiplies the current material-to-world pose. This remains isolated until
the shared GPU plate records and scheduler replace CPU uploads/reorganisation.

The first hardware fixture found direct GPU sine unsuitable for tiny increments:
quarter-turn quaternion error reached2.81543e-5 after256steps, and a1e-8rad/Myr
spin disappeared. The [WGSL accuracy rules](https://www.w3.org/TR/2025/CRD-WGSL-20250322/#accuracy-of-builtin-functions)
allow absolute trigonometric error. For |half-angle|<=1/8, the implementation now
uses sinc/cos Taylor expansions with the first omitted term below1.5e-12; larger
angles use trig functions. This is numerical evaluation of the same exponential,
not a physical rate cutoff or feature calibration.

Five fixtures at1/2/16/256steps all pass: stationary pose, quarter turn,
noncommuting initial pose, inactive plate, and tiny finite spin. The original
5e-6 quaternion error limit stays; the tiny-spin case now also requires5e-14.
Worst quaternion error3.58e-7, norm error below1.1e-7; spins/activity are unchanged.
One storage binding. Docs typecheck and focused three-file lint pass. Reproduce
with `checkPlateRotation(renderer)`, or the task bundle`gpu-plate-rotation-sinc`
method`runPlateRotationCheck("hardware-gpu-plate-rotation-sinc")`.
Raw`hardware-gpu-plate-rotation-sinc-level-0.json` SHA256:`270d838e6efa439df42a2d51586694bbbf9507b4b3ab42e0703e4730385634a1`.
The failed direct-sine result is retained as`hardware-gpu-plate-rotation-level-0.json`.

Two task-only transport probes are explicitly rejected, not connected to live
physics. `implicit-transport-probe.py/json` solves a convex potential formulation
with a nonnegative-sediment constraint. It incorrectly lowers the effective
potential of a bare sill: a3-cell basin with bed[0,4,1]km and2km bulk sediment at
the last cell sends1.923km past the4km sill. That does not implement the required
bed-limited capacity law. A fixed physical bed plus zero/capacity/exhausted active
states corrects the five analytic cases, but`transport-policy-probe.py/json`
finds policy cycles in random branching fixtures0,4,34(seed1827). No unconverged
iteration or conservation-only result is accepted as transport correctness.
The grounded tree solver remains valid for its stated linear equation; these
failures concern the nonlinear physical transport closure and active-set method.


## GPU advancement schedule (isolated, December 6)

`systems/stepSchedule.ts` owns requested backlog, accepted physical time, step
interval, exchange count/parity and the integer-Myr river barrier. The host
submits the same sequence of indirect passes in each batch. A GPU callback reads
the post-movement stability bound; no intermediate readback selects dt or the
number of exchanges. Time advances after aging completes. The final age pass
performs the last exchange, leaving the settled buffer authoritative. Unfinished
river work gates further movement while preserving all pending physical time.
The controller uses124bytes, including five indirect dispatch records; time and
backlog use compensated float32 pairs. A nonrepresentable exchange count produces
an explicit numerical error rather than clipping the count.

Eight RTX4090/Chrome158 fixtures pass: idle batches;1/3/9exchange counts;
backlog after a single batch; a river still pending; small increments at large
elapsed time; invalid step/count errors; and new requests during unfinished work.
The2.5Myr request completes10moves/ages and40total exchanges, with15each of the
exchange-only passes and2river solves. The unfinished-river witness stays at
1Myr with1.5Myr pending, no duplicate moves or parity errors. At elapsed
1,000,000.125Myr, a float32request of0.002Myr is preserved to4.66e-10Myr.
Other time-balance errors are zero. Additional requests totaling2.25Myr complete
without dropping backlog. Shader use is at most3storage bindings in these
fixtures. Docs typecheck and focused two-file lint pass.

Reproduce with`checkStepSchedule(renderer)` or task bundle
`gpu-step-schedule-requests`, method
`runStepScheduleCheck("hardware-gpu-step-schedule-requests")`.
Raw`hardware-gpu-step-schedule-requests-level-0.json` SHA256:`2da1c9c15845cb51257ead215be21a9557e576c813821f17e29a746892d69e56`.

This controller is not connected to live simulation yet. Integration must place
its shared fields where movement/aging retain the eight-binding limit, connect
the GPU river completion gate, move plate balance/topology to GPU, and remove
both existing host backlog clamps. The fixture's river work is an explicit
three-batch test gate, not a replacement physical river model. No final pacing
or throughput improvement is claimed from these scheduling fixtures.


## GPU subtree responses and safeguarded transport reference (December 6)

`systems/treeFlowResponses.ts` evaluates fixed-policy subtree response functions
`q_i = A_i - B_i*h_parent` with branch raking and binary dependency composition.
It keeps all original-node responses, normalizes homogeneous matrices by exact
powers of two, and requires GPU completion/error flags. Its final copy leaves
both buffers complete, including after extra idle dispatches. This is an inner
numerical component; it does not choose a physical transport policy or update
live sediment.

Six hardware fixtures pass. The1025-cell capacity chain finishes13rounds; a
511-node branching case finishes10; subtree integer sums are exact. Relative
response error is at most4.07e-6 in a deliberately stiff257-node chain with
coefficient1e6 (absolute response-coefficient error0.002548). Ordinary chain and
branch errors stay below3.78e-7 relative. That stiff coefficient error is not a
material error or permission to skip the final nonlinear residual. A singular
map records an error; one extra idle round preserves every output word. At most
five storage bindings are used by the independent fixtures.

On the real spherical drainage forest, each local recurrence is independently
checked against the solved child responses. Same RTX4090/Chrome158 session;
three warm repetitions after cold compilation. This fixed capacity policy is a
numerical benchmark, not a complete physical sediment timestep.

| Level | Rounds | Max recurrence error | Scaled residual | GPU ms | CPU submit ms | Completion ms | Scratch bytes |
|---|---:|---:|---:|---:|---:|---:|---:|
| 7 | 9 | 4e-06 | 4.62e-07 | 10.152 | 0.867 | 17.300 | 6,340,728 |
| 8 | 10 | 8e-06 | 6.04e-07 | 7.448 | 0.667 | 13.367 | 25,264,248 |
| 9 | 11 | 1.4e-05 | 6.47e-07 | 2.739 | 0.600 | 9.133 | 100,860,024 |

These three-sample timings are not monotonic in resolution; do not infer general
scaling from them. The L9 cost is2.739ms GPU/9.133ms queued completion and
100,860,024bytes before buffer reuse. GPU nonlinear policy selection, line search,
material/marker application, marine transport and live integration remain open.
Docs typecheck and focused two-file lint pass.

The task-only CPU reference now tests the fixed-bed law
`q=min(available,max(k*(h-h_parent),0))`, `S=available-q`, and the continuous Airy
loading law. A semismooth Newton solve with residual line search alone still
stalls on one deterministic branching fixture. Temporary smooth min/max terms,
reduced through0.01/1e-4/1e-6/1e-8 to exactly0, resolve those corners. No smoothed
state is accepted as final: the last stage checks the original unsmoothed law,
nonnegative sediment/flows, and inventory. The five analytical cases and all1000
random31-node forests (seed1827) pass, with at most40iterations including smoothing
stages. The high bare sill retains all2km of basin sediment until filled.
This is CPU reference evidence only, not a permitted final execution path or
proof of GPU nonlinear convergence.

Reproduction: committed`checkTreeFlowResponses(renderer)`; task bundle
`gpu-tree-responses-binary-scale`, method`runTreeResponsesCheck`. The spherical
bundle`gpu-response-benchmark` calls`runGpuResponseBenchmark` at7/8/9. CPU reference:
`python3 transport-smooth-newton-probe.py` under the task proof directory.
Raw evidence and SHA256:

- `hardware-gpu-tree-responses-binary-scale-level-0.json`: `0f1ea4290c3618ab4fe33c16e335291ee885d7eac729ba7203e280d61627b54a`.
- `hardware-gpu-response-benchmark-level-7.json`: `ab68f2fff5e30cc4380188b44e4a4a19bce681589ca001eaa853967353a403f2`.
- `hardware-gpu-response-benchmark-level-8.json`: `ebbecdf5f8d2b3ee87f904d12350aa8f0278a41cdc36e4897358deb9605438e2`.
- `hardware-gpu-response-benchmark-level-9.json`: `689bce199bd16dcdd567a128b3445bf9ebd320826cc19c24aa57efc0ca706117`.
- `transport-smooth-newton-probe.py`: `5d7b1af0496097657316cc2859df32ad8e0c7958bca133b99634b323b3df42cf`.
- `transport-smooth-newton-probe.json`: `1192c8dd7cc3dcdc05a3435c1d15844ce7f283097aefbe0d516a112f182db8f9`.


## GPU convergence diagnostics reduction (December 6)

`systems/reduceDiagnostics.ts` reduces two sum components and two nonnegative
maximum components entirely on GPU. It uses deterministic pairwise workgroup
reductions, including all padded invocations in each barrier, followed by smaller
reduction passes. The output stays in storage for nonlinear convergence and line
search decisions;`run` performs no readback. It is not yet connected to live
transport or the final runtime scheduler.

Six independent fixtures at1/63/65/257/65,537/1,050,625entries pass. The last size
matches the level-9 grid allocation. Maxima and signed sums are exact in these
fixtures; the largest positive sum differs by0.375 on6,566,397.375, or5.72e-8
relative. Repeated evaluations are bitwise identical. L9scratch65,968bytes,
two storage bindings per pass. Docs typecheck and focused lint pass. An initial
TypeScript return-type and shared-array index annotation were corrected before
the final typecheck.

Reproduce with`checkDiagnosticReduction(renderer)` or task bundle`gpu-reduction`,
method`runReductionCheck("hardware-gpu-reduction")`. Raw
`hardware-gpu-reduction-level-0.json` SHA256:`6fca84cbebc029e9f5a0f8b72e5d4f1358b25f34c231e2b9b3e35885235ca88f`.
This checks reduction arithmetic and barriers; it does not itself prove nonlinear
transport convergence or conservation.


## GPU nonlinear sediment solver: correction formulation (December 6)

The isolated `systems/implicitSediment.ts` now solves the coupled fixed-bed law
`available = S0 + sum(child q)`, `S = available - q`,
`h = Airy(bare,S)`, `q = min(available,max(k*(h-h_parent),0))`; outlets have
zero outgoing flow. Inputs are immutable. Thickness and height are km; `k` is
the time-integrated carrying coefficient. Continuous Airy loading uses the
previously documented solid/bulk density model, including sea emergence.
Smooth min/max continuation and a GPU residual line search choose Newton
updates. Only the original unsmoothed equations can mark completion. No host
residual readback chooses a step, policy or convergence decision.

This is a request solver, **not yet a material update or live river path**.
Conservative float32 sediment/marker application, marine redistribution,
physical-step refinement, whole-sphere cost and integration remain open.
Small negative requested amounts within solver tolerance must not be published
as material columns. The material application must enforce nonnegativity and
measure its conservation and equation error.

The first absolute-value Newton formulation passed seven analytic cases but
failed all three hard fixtures after64 scheduled macro steps. Each macro step
attempts only one line-search trial. Float64 reference runs require101/91/124
backtracks for branching cases467/847 and the33-cell dry channel respectively.
At256 steps, case467 converged, while847 and the dry channel stalled at
float32 residual floors (independent residual0.005 and0.000105). Increasing
the schedule alone did not resolve these two cases.

The replacement solves for Newton **corrections**, retaining high/low float32
parts of height and flow. This avoids subtracting large absolute subtree
responses for a small correction and retains height changes below one ulp.
The physical equations and acceptance thresholds are unchanged. All10
committed fixtures pass on RTX4090/Chrome158: dry-bed passage, unfilled/filled
sills, marine emergence, zero supply/transport, tributaries, both branching
regressions and a stiff33-cell channel. Maximum deposit error across these
fixtures is1.310e-5km (1.31cm). The smallest requested deposit/flow in the
hard cases is of order−1e-6km; this is explicitly not a positivity result for
final material state. Maximum shader storage bindings:7.

| Hard fixture | Accepted Newton updates | Rejected line trials | Independent relative residual | Max deposit error km |
|---|---:|---:|---:|---:|
| branching continuation regression 467 | 21 | 109 | 6.31e-07 | 1.13e-06 |
| branching continuation regression 847 | 22 | 95 | 5.1e-07 | 5.25e-07 |
| stiff dry channel with a finite supply | 28 | 124 | 1.07e-07 | 9e-07 |

A broader31,000-node test combines all1000 seeded31-node forests from the
float64 reference into one shared GPU solve. It remains unconverged after256
macro steps; with1024 scheduled steps it completes after156 Newton updates,
857 rejected trials and all four smoothing transitions. Independent maximum
relative residual1.362e-6; maximum deposit difference from the float64 reference
3.013e-6km; minimum requested S−1.362e-6km and q−1.115e-6km. The global line
search couples otherwise independent basins and is expensive:7.1125s elapsed
for that cold diagnostic, including compilation/submission/completion/readback.
This is **not** a GPU timestamp, warm timing or level-9 performance result.
Scheduling per basin and runtime batching remain performance work, not a
reason to omit difficult fixtures or accept an unconverged solve.

The optional enable gate on `treeFlowResponses` preserves all six existing
response fixtures. Docs typecheck and focused five-file lint pass.
Reproduce the10 cases with `checkImplicitSediment(renderer)` (default256
macro steps); the checker also accepts explicit fixtures and a scheduling
budget. Task bundle`gpu-implicit-sediment-corrections` calls
`runImplicitSedimentCheck`. The random fixture is
`sediment-random-forests.json`, generated with NumPy RandomState1827 and the
previously recorded float64 reference; bundle`gpu-implicit-sediment-random-1024`
calls`runRandomSedimentCheck`. All proof files are under the task proof
directory stated above. Raw evidence SHA256:

- `hardware-gpu-implicit-sediment-branches-level-0.json`: `aa9ed6013921a75650d0c688457d005f3b9eaf43cb872a199a5cae76933d38ee`.
- `hardware-gpu-implicit-sediment-stress-level-0.json`: `3c901962828519959af0af2c34abd803af1a9b5aa179af71b6be87beb0856420`.
- `hardware-gpu-implicit-sediment-stress-256-level-0.json`: `bf4585d7af0fed9c10e8222355dce6735c38e90c42052c9f7b7f9f65d75bb51e`.
- `hardware-gpu-implicit-sediment-corrections-level-0.json`: `5d684923b638c850c8907c069019202427c317a35059abd926aba948b403985e`.
- `hardware-gpu-implicit-sediment-random-level-0.json`: `46b05e8384c07a360986287a594095bb9284c374e485d7755bbffa3ef493f008`.
- `hardware-gpu-implicit-sediment-random-1024-level-0.json`: `9ebbf2518b16b2730f014d99d6efb3160dfd058595e4116daff909a4638703d5`.
- `sediment-random-forests.json`: `eeb06380a51d823df0b45bd38d852320271c7c607d3fec720e6839215c527379`.
- `hardware-gpu-tree-responses-enabled-preservation-level-0.json`: `ed27a2ecacd714872572241de1be430cdd16d48f4b4f045601929e9248d8ea2c`.


## Independent basin convergence and emergence correction (December 6)

Nonlinear controls now belong to drainage basins. GPU parent jumps label each
node by its outlet; each root owns smoothing, line-search and completion state.
A GPU aggregate reports all unfinished/error roots. Completed basins are
inactive in later inner solves. No host observation determines basin progress.
The numerical forest still must be acyclic.

This broader test exposed a missing term in the preceding correction formulation.
Writing the height residual as an artificial source `s=-Fh/alpha` changes
`available` in the response solver. The capacity correction must therefore use
`c=-Fq-d*s`, so `d*(s+sum(dq_child))+c` reduces to
`d*sum(dq_child)-Fq`. Omitting `-d*s` produced incorrect Newton directions when
a trial crossed sea emergence. Global damping had masked it in the first
1000-forest run. New committed31-node regressions209 and531 exercise that case.

The attempted infinity-norm merit stalled on five basins; restoring the squared
merit without fixing the correction source still failed six. Both results remain
recorded. After the source correction, all1000 independent forests pass in256
scheduled macro steps, versus1024 for the previous globally coupled solve.
Worst per-basin Newton count34 and backtracks130; no unfinished or error roots.
Independent relative residual1.510e-6, maximum deposit error3.997e-6km. Cold
elapsed time1.938s versus7.1125s for the preceding global diagnostic. This compares
the complete diagnostic schedules, including compile/submission/readback; it
is not a warm GPU speedup or a level-9 frame-pacing result.

All12 committed nonlinear fixtures pass (maximum deposit error1.324e-5km),
and all six prior tree-response checks remain passing. Final hardware bundles
are`gpu-implicit-sediment-correction-source` for the1000-forest comparison and
`gpu-implicit-sediment-basin-final` for the12 fixtures and preservation checks.
The fixture parent adapter now explicitly converts negative CPU sentinels to
`uint(count)`: directly casting−1 to unsigned in WGSL saturates to zero. The
first basin experiment therefore accidentally shared root0; its combined result
is not evidence for independent basin control. Its isolated single-root cases
remain valid.

`systems/forestMaxima.ts` provides deterministic maxima and optional squared
norms per tree. Squared residuals are normalized by the basin maximum and
accumulated as a two-word unsigned fixed-point sum. Atomic low-word carry makes
addition independent of invocation order. The scale is selected from the slot
count with overflow headroom; the final float conversion has ordinary float32
rounding. Four root/max fixtures pass exactly, including a1025-node chain. Four
squared-norm fixtures65/1025/4099/1,050,625 pass; largest relative error1.128e-7,
all repeated results bitwise identical. The largest fixture puts every value
in one basin and exercises low-word carries. It is an arithmetic test, not a
whole-sphere nonlinear performance measurement. L9 reduction scratch33,620,000B;
the complete nonlinear request solver now reserves319,390,040B before reuse.
Maximum nonlinear shader storage bindings8. Docs typecheck and focused six-file
lint pass. Conservative material/marker application and live integration remain
open; solver requests may still contain tolerance-scale negative amounts.

Raw evidence SHA256 (same task proof directory):

- `hardware-gpu-implicit-sediment-basins-random-level-0.json`: `0c9aa5367257e97081d0f88a35fd945da61fb5c606c0c9e70f59e25129d251de`.
- `hardware-gpu-implicit-sediment-basins-outlets-random-level-0.json`: `3e52e1fb795b7d806961b76ed229722aa042ddb85899e1e11d288b780560c46b`.
- `hardware-gpu-implicit-sediment-basin-l2-random-level-0.json`: `b775fac0b6c85cb014dbc822b1429c566959458a0c84576b6c43ca8cdb692c2c`.
- `hardware-gpu-implicit-sediment-correction-source-random-level-0.json`: `b8dfedd31115d92d5f8da7acea653f8240b4a151fd6f9ced3cce60a0b861ecc4`.
- `hardware-gpu-implicit-sediment-basin-final-level-0.json`: `605a323d5e39672e401893e1dee7ab2c62dfd39fff945af2b914c96cb1fe51dc`.
- `hardware-gpu-forest-norm-final-level-0.json`: `7498e53a9ae8ac0aac72ef39b8e324dcde6b2fa6d5ca1e24b3694fbd777f2442`.
- `hardware-gpu-tree-responses-basin-final-level-0.json`: `2a687b053b4dd2ad3102e60a53f39dd461e075928ae287879cf31df44a58fbe9`.


## GPU nonnegative sediment and marker application (December 6)

`systems/treeCarry.ts` evaluates `flow=f*(initial+sum(child flow))` for four
nonnegative conserved amounts on a forest. The retained amount is
`(1-f)*(initial+sum(child flow))`. Raking and affine dependency composition
evaluate the whole forest; completion is checked on GPU. Both output amounts
and markers stay nonnegative by construction. It performs no global inventory
repair and never clips a final deposit.

`systems/sedimentTransfer.ts` obtains `f` from the converged nonlinear request
`q/(S0+sum(child q))`, bounded to[0,1], with zero at outlets. It then transports
bulk sediment and passive marked solid together with `treeCarry`. In exact
arithmetic it preserves a feasible nonlinear solution; tolerance-scale negative
requests do not become negative stored columns. Inputs remain immutable; the
caller writes deposits only when both GPU completion predicates hold. Equal-area
cells are the current drainage-volume approximation. Full evolving-column
integration, marine redistribution, timestep refinement and final live checks
remain open.

The initial one-word affine coefficient passed six of seven transfer fixtures.
A1025-cell channel with carried fraction0.999 accumulated3.078e-6 relative
inventory error, exceeding the2e-6 check. Keeping the product's low float32
part, computed by significand splitting without assuming fused multiply-add
accuracy, reduces that error to5.416e-8 and maximum local error to7.074e-8.
All seven fixtures pass, including a pulse traversing1025 otherwise dry cells,
branch mixing, disconnected forests and zero transport. All four conserved
amounts pass inventory checks; a fully marked channel stays bitwise identical
to its total amount. Transfer scratch is64bytes/slot+20, or67,240,020B atL9.

The nonlinear fixture now executes this GPU transfer before reading results.
All12 analytic/regression cases pass both the unchanged request checks and new
strict nonnegative-material/marker checks. Maximum bulk inventory error1.811e-8,
marker error3.378e-8, deposit difference from independent float64 solutions
1.350e-5km. The1000-forest/31,000-node combined GPU test also passes: bulk
inventory error−8.065e-10, marker error−5.668e-10, maximum deposit difference
2.242e-6km; minimum sediment and marker0 and no marker exceeds available solid.
Its diagnostic elapsed time is2.1171s, including compilation and observation;
this remains separate from whole-sphere and interactive performance evidence.
Maximum shader storage bindings8. Docs typecheck and focused four-file lint pass.

Reproduce via`checkTreeCarry(renderer)` and`checkImplicitSediment(renderer)`;
task bundles`gpu-tree-carry-product` and`gpu-sediment-transfer`, methods
`runTreeCarryCheck`, `runImplicitSedimentCheck`, `runRandomSedimentCheck`.
Raw evidence SHA256:

- `hardware-gpu-tree-carry-level-0.json`: `cb03b0246db11bb69a6879adcd5014c8c4689c77d4c57003a329bd07bb213557`.
- `hardware-gpu-tree-carry-product-level-0.json`: `eb03a001c5729ae801df300ad6069a52a404094e150e581ccc1cb00282a1b49f`.
- `hardware-gpu-tree-carry-final-level-0.json`: `d0bd4503603bf7097cea3e2ddb856b7087509bfc84d884172d329a3427bdd6e7`.
- `hardware-gpu-sediment-transfer-level-0.json`: `38c4116d51346b2cfa8f72b7f9f3959538598e76b3bbb5dc22697752a0b5ef24`.
- `hardware-gpu-sediment-transfer-random-level-0.json`: `821689ec419ad5875836062c705b1a125d09633c9e55c8d1c2ba3b19565e72dd`.


## Spherical GPU sediment cost and scheduling corrections (December 6)

The task benchmark uses the real spherical hex graph and the existing cap
fixture `bare=4*(z-0.25)`km, with0.05km bulk sediment on subaerial valid cells,
37% of its solid marked, real drainage area/edge lengths, transport coefficient
20 times the stream-power weight and a1Myr interval. It solves capacity and
positive material mixing. It does not include incision or marine redistribution.
Routing/area are prepared once and checked; their cost is excluded from this
transport timing. Same RTX4090/Chrome158 hardware. All runs schedule256 outer
steps and check convergence rather than accepting that budget as a solution.
Cold compilation is recorded separately, followed by three warm repetitions.

The first measurement was too expensive: level9 warm median6,238.72ms GPU and
6,781ms instrumented host submission. More than5seconds of GPU time was in
height composition. Every invocation was atomically reading one shared
completion address, even though those passes only consume the result of an
earlier writer dispatch. Ordinary read-only storage views retain atomics for
writers and remove that contention. Level9 GPU cost fell to about775ms.

Stable compute-node arrays then submit a complete outer step in one command
pass. Per-node indirect dispatch sizes preserve the existing GPU work gates;
the installed three.js backend supports this runtime property although its
type declarations omit it. Warm level9 submission falls to19.5ms for the
whole256-step schedule. The command batching preserves numerical outputs.

The inner response solve now advances four rounds per outer step and retains
partial state. A basin can proceed only after every response in that basin is
resolved. This removes most empty indirect dispatches while preserving the
ability to continue a difficult solve. A first global completion barrier left
seven random basins unfinished at256steps; its failed result is retained.
Per-basin inner completion removes that scheduling coupling, and all1000
random forests pass again within the same256-step schedule. No physical
coefficient, equation or acceptance threshold changed.

All12 nonlinear/material fixtures pass with **identical height, flow, sediment
arrays and material metrics** to the pre-optimization result. The1000-forest
material inventory errors remain−8.065e-10 bulk/−5.668e-10 marker. Six tree
response checks, seven material-carry checks and eight forest reduction checks
also pass. Docs typecheck and focused seven-file lint pass.

Median of three warm repetitions (instrumented CPU submission; completion
includes waiting for the submitted work):

| Level | Before GPU ms | After GPU ms | Before submit ms | After submit ms | Before completion ms | After completion ms |
|---|---:|---:|---:|---:|---:|---:|
| 7 | 677.431 | 52.329 | 1609.000 | 7.000 | 1838.500 | 57.700 |
| 8 | 1686.528 | 92.926 | 2539.600 | 6.700 | 2820.800 | 97.600 |
| 9 | 6238.720 | 364.013 | 6781.000 | 7.500 | 7119.900 | 369.600 |

The level9 warm completion samples are419.4/369.6/369.2ms; the first is an
outlier relative to GPU time364.013/363.853/364.628ms. These are three samples,
not estimates of interactive p95/p99. Timestamps for a batched pass cover the
whole batch; its final pipeline label does not attribute that time to the final
kernel alone. CPU timings include timestamp instrumentation, which changes its
call count when passes are grouped.

All three levels pass completion, nonnegative stocks, marker bounds and
inventory checks. Bulk relative inventory errors are1.037e-8/7.900e-9/8.111e-9;
marker errors−1.627e-9/−3.668e-9/−4.401e-9. Maximum per-basin Newton updates
16/23/26 and backtracks50/108/155. Level9 scratch remains319,390,040B for
nonlinear state plus67,240,020B for transfer before reuse. The physical feature
level-agreement checks are separate and remain open.

This benchmark establishes a large isolated cost reduction, **not** a live
simulation speedup. GPU integration, real interactive cold/warm/rift pacing,
marine transport, feature preservation and the final full suite still remain.
Reproduce task`gpu-sediment-benchmark.ts` via bundle`gpu-sediment-basin-inner`,
method`runGpuSedimentBenchmark(level,"hardware-gpu-sediment-basin-inner")`.
The original slow bundle is`gpu-sediment-benchmark`; intermediate bundles
`gpu-sediment-readonly-control`, `gpu-sediment-command-batches` and
`gpu-sediment-short-inner` preserve the attribution experiments.

Raw evidence SHA256:

- `hardware-gpu-sediment-benchmark-level-7.json`: `d9745fc8a51d774fc45af10e4817482bc87d0dbe146681e5e5f74cef7b4bb9a9`.
- `hardware-gpu-sediment-benchmark-level-8.json`: `c6d13dbf056fd461219f403a98a0b6d6102dbf39d4f22cc10ed63bb563226183`.
- `hardware-gpu-sediment-benchmark-level-9.json`: `807fde747155c3aba6603b7abb80ddf16d4d92d8510288f0b8db61a25fd446c2`.
- `hardware-gpu-sediment-readonly-control-level-9.json`: `292dfc6f0c93f845fb78957eafa0b28d2fc020351b5008d0e0da35e671b0b613`.
- `hardware-gpu-sediment-command-batches-level-9.json`: `47eba307def33b3b5eb6e51fbd7ae6c02dcc187106493ef31bb91871261467c6`.
- `hardware-gpu-sediment-short-inner-level-9.json`: `ef09ee8e0a9fcc65acbe9109e071e0f92c335bfbae7f86920343def631c2b329`.
- `hardware-gpu-sediment-short-inner-random-level-0.json`: `c30213505b41f863e80b61b827461ae04e6cf44df101ae266027b85bf74089af`.
- `hardware-gpu-sediment-basin-inner-random-level-0.json`: `607299f5af6cf2ae99d89ac6a3017976b15d35c74a82f238b7ee6a8a24d5b259`.
- `hardware-gpu-sediment-basin-inner-level-0.json`: `29ae7e8001c6ddfc3ae708f59eaf08260b94f383d90f8a7e3dc413019e46cb9d`.
- `hardware-gpu-sediment-basin-inner-level-7.json`: `f24139d126e3c5b1a2d3140fad8623a245f0136900cd536b1cfeecc2916cbdf9`.
- `hardware-gpu-sediment-basin-inner-level-8.json`: `fc85f7428b12600575c35627a3a7cec7f4163fdc48bc13f2c339b4908c7b6487`.
- `hardware-gpu-sediment-basin-inner-level-9.json`: `e35f09d644975697589ec6ab96481eba4d900b4d0333691ad7ef41884b7aae8c`.
- `hardware-gpu-tree-responses-basin-inner-level-0.json`: `540ac063790848858384aa85f9e9773060fd8dddad2d03b1fd7abed2dc4dd9cb`.
- `hardware-gpu-tree-carry-basin-inner-level-0.json`: `349e8d749c2308262c7d106e704c001013fbadf5d1ab741bb4e96f13270cd5b7`.
- `hardware-gpu-forest-norm-basin-inner-level-0.json`: `9dac1bd9b7ef8c643ce5c91908dcedaa788a3bc01004d3d8e13dbc82f47f63be`.


## Ordinary GPU response gates (December 6)

The response solver now uses a one-word GPU-written gate with ordinary read-only loads instead of indirect dispatch for its many idle rounds. No host convergence decision, equation or threshold changes. All12 sediment/material fixtures, the1000 seeded forests and6 response fixtures pass; sphericalL7/8/9 completion and inventory checks pass. All12 physical result arrays and material metrics match the preceding per-basin-inner results exactly. Docs typecheck and focused lint pass.

| Level | Warm GPU ms (three samples) | Warm submit ms (three samples) | Warm completion ms (three samples) |
|---|---|---|---|
| 7 | 34.915/34.885/35.158 | 7.100/6.800/6.900 | 40.600/39.600/39.600 |
| 8 | 89.750/89.624/83.154 | 7.200/7.200/7.000 | 94.800/95.100/87.300 |
| 9 | 350.202/350.060/350.442 | 7.400/7.200/7.800 | 355.700/354.400/355.300 |

Level9 nonlinear scratch is319,390,032B, eight bytes less than the previous indirect record. Transfer scratch remains67,240,020B. These are isolated timings; live integration and actual interactive pacing remain required. Reproduce bundle`gpu-sediment-direct-flag` with the same fixture/benchmark methods as above.

Raw evidence SHA256:

- `hardware-gpu-sediment-direct-flag-level-0.json`: `6801c0a485c1c0103e086d3d6104cc3501b1e67849f755187ef4291237905d36`.
- `hardware-gpu-sediment-direct-flag-level-7.json`: `000614f731d58087b1dfa1e3f0bc2baee04f458e2191e898ce8e0ca182d533f9`.
- `hardware-gpu-sediment-direct-flag-level-8.json`: `006441af0fdb9e2e38a1cd1b8cba9c010b1fe2ad953b768335e1c081d5842f62`.
- `hardware-gpu-sediment-direct-flag-level-9.json`: `e92d6ee5e0b26c5f79c2e93a312759731b9163eeea1bd0d96d8d9231074756de`.
- `hardware-gpu-sediment-direct-flag-random-level-0.json`: `287f713621f2fcac22b98c2d6c7962cf5055ce32358e4956816208696aacbab0`.
- `hardware-gpu-tree-responses-direct-flag-level-0.json`: `adb7de73ff43ab27b06770d624acbc47ea420574ee0a96fadfec4a46cda0be48`.


## Live GPU poses, sources and physical-step clock (December 6)

`createPlateSim` now uses the tested GPU quaternion rotation, prescribed plume-strength update and physical-step scheduler. The host no longer rotates plates, evaluates evolving plume strength, reads maximum crust each step or calculates the exchange count. GPU elapsed/pending time shares four vec4 records in the source buffer, followed by optional provenance. Spin/load uploads preserve GPU poses; reset initializes poses and the legacy CPU rift path copies a sampled parent pose into the new daughter slot only.

`stepRuntime` batches a fixed begin/rotation/source/move/stability/exchange-pair/age/commit sequence eight times. GPU phase and indirect counts select the work. A 64-byte clock observation still connects to the old CPU river solve at integer Myr; the host acknowledges that solve before further physical time can advance. CPU plate census, forces, mantle and fracture selection, both request clamps and the call-based reorganisation cadence remain outstanding. This is an integrated migration checkpoint, **not completion of the GPU-only requirement**.

The existing harmonic plume periods remain prescribed empirical forcing, not a convection or plume-head model. Physical coefficients, feature thresholds and deferred-physics checks were not changed in this migration. Source timing differs at float32 precision; nonlinear terrain trajectories therefore need preservation measurements rather than a claim of bitwise equality to the old CPU pose path.

On the same RTX 4090 / Windows Chrome 158 hardware, all 40 source-storage fixtures pass, including pose preservation during force uploads, daughter initialization, marker ranges, source positions and 0–1000 Myr prescribed strengths. Maximum plume-strength difference from the float64 reference is 1.416e-4. All 20 rotation checks remain passing. Sixteen clock fixtures pass in owned and shared storage, protecting neighboring source/provenance records.

The actual movement/exchange/aging builders also pass with deliberately invalid host timing uniforms, proving they consume GPU time. Both provenance modes advance exactly 0.5 Myr through 16 physical steps. The diffusion amplitude is checked against the spherical-harmonic analytic solution; bounds, volume and thermal age are checked independently.

| Level | GPU-selected exchanges | Relative volume error | Maximum marker difference | Thermal age error | Measured amplitude / analytic |
|---|---:|---:|---:|---:|---:|
| 5 | 48 | 9.952e-09 | 2.98e-08 | 0 | 2.33430976 / 2.34490294 |
| 8 | 1168 | 3.369e-08 | 8.941e-08 | 0 | 2.33375130 / 2.34490294 |
| 9 | 4592 | 2.455e-07 | 2.98e-08 | 0 | 2.33400976 / 2.34490294 |

All pipelines remain within eight storage bindings. The first combined rotation/clock attempt bound the same source buffer through both read-only and writable views and was rejected by WebGPU. A shared writable view fixes that alias without another binding; the failed artifact is retained. Clock storage adds 64 bytes in the source prefix, plus 60 bytes of indirect records and 64 bytes for observation. Reported runtime GPU bytes now include the source/counter/control buffers.

Ten public-runtime checks at levels 5 and 8 pass: concurrent request serialization, two river barriers, reset, cancellation of a queued old generation, and advancement of the new generation. Time error is at most 7.46e-9 Myr; maximum accumulated age error is 9.92e-5 Myr. The final-river snapshot/probe witness remains exactly equal. Four level-8 provenance invariants pass, with identical traced/untraced physical columns and maximum inventory error recorded below. Docs typecheck and focused lint pass.

### Full level-8 preservation comparison

Before source bundle `before-live-gpu-sources` freezes commit 4683dbb. Intermediate `gpu-shared-clock-physics-view` contains live GPU poses/sources and shared-clock fixtures, with the old host physical loop. Final `live-gpu-clock-full` contains the integrated GPU clock loop. Each runs all 12 suite entries / 109 checks on hardware. All three have **79 pass / 26 fail / 4 informational**, with every individual pass/fail result preserved. Collision remains 11/0 and old-range erosion 7/0/1. The 26 existing failures remain outstanding.

| Run | Sum of scenario wall seconds | Pass / fail / info |
|---|---:|---|
| Before GPU sources | 84.6172 | 79 / 26 / 4 |
| GPU poses/sources | 84.8769 | 79 / 26 / 4 |
| GPU clock integrated | 69.9474 | 79 / 26 / 4 |

These one-run suite durations include compilation, snapshots and rendering, and are not controlled interactive frame-pacing statistics. A comparable final interactive cold/warm/rift trace and final physical L8/L9 agreement are still required.

| Scenario | Check | Before | GPU poses/sources | GPU clock | Target | Result |
|---|---|---|---|---|---|---|
| ridge | New sea floor on each side matches what the plates opened | 1316 km and 1198 km | 1316 km and 1198 km | 1316 km and 1198 km | 1034 km to 1366 km each | pass |
| ridge | Age of the floor grows evenly away from the ridge (mean error) | 1 Myr | 1 Myr | 1 Myr | at most 3 Myr | pass |
| ridge | Old floor left stranded inside the new | 0.0% | 0.0% | 0.0% | at most 1.0% | pass |
| ridge | Depth of the ridge crest | 2,960 m | 2,960 m | 2,960 m | 2,300 m to 2,900 m | fail |
| ridge | Floor 28 to 40 million years old lies deeper than floor under 8 by | 1,440 m | 1,440 m | 1,440 m | 1,100 m to 1,700 m | pass |
| ridge | No land or continental crust is made | 0 km | 0 km | 0 km | at most 0 km | pass |
| ridge | The ridge is broken into segments offset along transform faults | 19 km | 19 km | 19 km | at least 100 km | fail |
| andes | The sea floor goes under, not the continent (share of what was swallowed) | 89.2% | 89.3% | 89.3% | 85.0% to 110.0% | pass |
| andes | A trench runs along the boundary, deeper than the floor beside it | 2,610 m | 2,810 m | 2,420 m | 1,500 m to 5,000 m | pass |
| andes | A narrow shelf off the coast, as on an active margin | 0 km | 0 km | 0 km | 5 km to 120 km | fail |
| andes | Height of the range (averaged along it) | 2,570 m | 2,560 m | 2,580 m | 3,000 m to 5,500 m | fail |
| andes | Width of the range above 1,500 m | 176 km | 176 km | 176 km | 150 km to 700 km | pass |
| andes | Crest stands this far inland of the boundary | 210 km | 165 km | 165 km | 100 km to 500 km | pass |
| andes | Thickest crust under the range | 40 km | 40 km | 40 km | 50 km to 75 km | fail |
| andes | Volcanoes sit this far inland of the boundary | 191 km | 144 km | 148 km | 100 km to 400 km | pass |
| andes | The volcanic line is this wide | 265 km | 265 km | 265 km | at most 250 km | fail |
| andes | Sediment scraped off at the edge is thicker than what arrives by | 5.16× | 5.12× | 4.95× | at least 3.00× | pass |
| andes | The interior, 1,500 km and more inland, stays low | 240 m | 240 m | 230 m | at most 800 m | pass |
| andes | Area of continent kept | 100.0% | 100.0% | 100.0% | 97.0% to 108.0% | pass |
| andes | Continental crust kept | 98.7% | 98.7% | 98.7% | 98.0% to 106.0% | pass |
| island-arc | The older plate is the one that goes under (share of what was swallowed) | 96.8% | 96.9% | 96.9% | 85.0% to 110.0% | pass |
| island-arc | A trench runs along the boundary, deeper than the floor beside it | 2,750 m | 2,750 m | 2,750 m | 1,500 m to 5,000 m | pass |
| island-arc | Volcanoes sit this far behind the boundary | 189 km | 189 km | 189 km | 100 km to 350 km | pass |
| island-arc | The volcanic line is this wide | 243 km | 243 km | 243 km | at most 250 km | pass |
| island-arc | Separate islands along 4,000 km of the arc | 5 | 5 | 5 | at least 3 | pass |
| island-arc | Share of the arc that stands above the sea | 45.6% | 45.6% | 45.6% | 3.0% to 60.0% | pass |
| island-arc | Volcanic rock on the rest of the upper plate (mean thickness) | 0 m | 0 m | 0 m | at most 50 m | pass |
| island-arc | A back-arc basin opens: youngest floor behind the arc | 70 Myr | 70 Myr | 70 Myr | at most 20 Myr | fail |
| island-arc | No continent appears | 0.0% | 0.0% | 0.0% | at most 0.1% | pass |
| collision | Sea floor left between the continents | 0 km | 0 km | 0 km | at most 44 km | pass |
| collision | Joins between the two plates across the belt | 1 | 1 | 1 | 1 to 1 | pass |
| collision | Continental crust kept, whole planet | 97.2% | 97.2% | 97.2% | 97.0% to 103.0% | pass |
| collision | Crust kept on the line across the bench | 97.4% | 97.3% | 97.3% | 92.0% to 108.0% | pass |
| collision | Height of the belt (averaged along it) | 5,700 m | 5,820 m | 5,800 m | 4,000 m to 6,000 m | pass |
| collision | Highest single point | 5,950 m | 6,020 m | 6,030 m | at most 9,000 m | pass |
| collision | Width of the belt above 2,000 m | 992 km | 992 km | 992 km | 300 km to 1500 km | pass |
| collision | Thickest crust under the belt | 73 km | 73 km | 73 km | 55 km to 80 km | pass |
| collision | The interiors, 1,500 km and more from the join, stay low | 50 m | 60 m | 80 m | at most 800 m | pass |
| collision | The plates slow once the continents meet (closing speed against the start) | 10.4% | 11.5% | 10.8% | at most 60.0% | pass |
| collision | Sediment shed from the belt, thickest pile | 2,460 m | 2,550 m | 5,790 m | at least 1,000 m | pass |
| rift | Width of the new ocean | 1941 km | 1941 km | 1941 km | 1700 km to 2300 km | pass |
| rift | The ridge is this far from half way | 22 km | 22 km | 22 km | at most 200 km | pass |
| rift | Oldest floor in the new ocean | 40 Myr | 40 Myr | 40 Myr | 40 Myr to 53 Myr | pass |
| rift | Area of continent kept | 104.5% | 104.5% | 104.5% | 97.0% to 103.0% | fail |
| rift | No mountains on either new coast (highest ground within 500 km) | 80 m and 70 m | 80 m and 70 m | 80 m and 70 m | at most 1,500 m each | pass |
| rift | Shelf: sea shallower than 200 m off each coast | 44 km and 66 km | 44 km and 66 km | 44 km and 66 km | 30 km to 400 km each | pass |
| rift | Slope: from the shelf edge down to 3,000 m | 221 km and 198 km | 221 km and 198 km | 221 km and 198 km | 15 km to 200 km each | fail |
| rift | Stretched crust, thinner than 30 km, under each margin | 198 km and 221 km | 198 km and 221 km | 198 km and 221 km | 50 km to 400 km each | pass |
| rift | Sediment piled against each margin, thickest | 400 m and 590 m | 410 m and 600 m | 400 m and 630 m | at least 500 m each | fail |
| margin | Width of the shelf | 221 km and 243 km | 221 km and 243 km | 198 km and 221 km | 30 km to 400 km each | pass |
| margin | Depth of the water at the shelf break | 890 m and 1,760 m | 890 m and 1,760 m | 390 m and 1,800 m | 60 m to 250 m each | fail |
| margin | Tilt of the shelf | 0.2° and 0.4° | 0.2° and 0.4° | 0.1° and 0.4° | 0.0° to 0.5° each | pass |
| margin | Tilt of the slope, from the break down to 3,000 m | 0.9° and 0.9° | 0.9° and 0.9° | 0.9° and 0.9° | 1.0° to 10.0° each | fail |
| margin | Sediment under the margin, thickest | 7,030 m and 4,820 m | 7,030 m and 4,820 m | 7,240 m and 4,670 m | at least 2,000 m each | pass |
| margin | Share of the rock worn off the continent that rests on its margins | 97.6% | 97.6% | 97.8% | at least 50.0% | pass |
| margin | Rock kept: crust and sediment together | 100.0% | 100.0% | 100.0% | 98.0% to 102.0% | pass |
| margin | A rise: sediment at the foot of the slope against the open floor | 9.12× and 8.13× | 9.12× and 8.13× | 9.76× and 7.80× | at least 2.00× each | pass |
| margin | The rock under the pile sinks beneath its weight (share of the pile's thickness) | 48.3% | 48.3% | 48.3% | 30.0% to 80.0% | pass |
| margin | The shore has stayed near where it was | 66 km and 104 km away | 66 km and 104 km away | 66 km and 82 km away | at most 200 km each | pass |
| margin | A quiet margin: volcanic rock made, thickest | 0 m | 0 m | 0 m | at most 50 m | pass |
| margin | Shelves drowned and laid bare as the sea rises and falls | not measurable | not measurable | not measurable | Sea level here never changes; on Earth it stood 100 to 120 m lower in the last ice age and most shelves were dry land | deferred/info |
| hotspot | Length of the track against how far the plate travelled | 103.2% | 103.2% | 103.2% | 80.0% to 115.0% | pass |
| hotspot | Separate volcanoes along the track | 5 | 5 | 5 | at least 5 | pass |
| hotspot | Longest unbroken stretch of volcano | 507 km | 507 km | 507 km | at most 400 km | fail |
| hotspot | Width of the track | 198 km | 198 km | 198 km | at most 300 km | pass |
| hotspot | Eruptions reach no farther from the plume than | 348 km | 348 km | 348 km | at most 400 km | pass |
| hotspot | Height of the island over the plume | -470 m | -530 m | -530 m | 500 m to 4,500 m | fail |
| hotspot | The old end of the chain is lower: pile there against the young end | 55.5% | 56.2% | 56.2% | at most 80.0% | pass |
| hotspot | No island is left more than 1,500 km down the track | 0 km | 0 km | 0 km | at most 0 km | pass |
| hotspot | A flood of lava where the plume first arrived | not measurable | not measurable | not measurable | Plumes here have no beginning: no plume head, so no plateau at the old end of a track | deferred/info |
| transform | The two halves are out of line by | 1500 km | 1500 km | 1500 km | 1350 km to 1650 km | pass |
| transform | Area of continent kept | 102.3% | 102.1% | 102.2% | 98.0% to 102.0% | fail |
| transform | Continental crust kept | 98.8% | 98.8% | 98.8% | 98.0% to 102.0% | pass |
| transform | Highest ground within 300 km of the fault | 2,710 m | 2,280 m | 3,050 m | at most 1,200 m | fail |
| transform | Sea let in along the fault | 0.0% | 0.0% | 0.0% | at most 5.0% | pass |
| transform | The fault strays from its line by | 36 km | 36 km | 36 km | at most 44 km | pass |
| transform | Volcanic rock made, thickest | 0 m | 0 m | 0 m | at most 50 m | pass |
| transform | Basins and ranges where the fault bends | not measurable | not measurable | not measurable | A fault here is the edge between cells; it has no bends of its own to pull apart or press together | deferred/info |
| accretion | Island rock that ends up on the continent's plate, as volcanic rock or new crust | 3.8% | 3.9% | 3.8% | 50.0% to 110.0% | fail |
| accretion | Island rock still riding the sinking plate | 0.1% | 0.1% | 0.1% | at most 10.0% | pass |
| accretion | The continent's plate has grown seaward by | 33 km | 33 km | -11 km | 50 km to 400 km | fail |
| accretion | The sea floor behind carries on going under (share of what was swallowed) | 86.6% | 86.6% | 86.5% | 85.0% to 110.0% | pass |
| accretion | The continent loses no crust of its own | 98.9% | 98.9% | 98.9% | at least 98.0% | pass |
| accretion | In time the welded islands count as continent (crust under them) | none | none | none | at least 15 km | fail |
| erosion | Height left after 60 million years | 42.9% | 42.9% | 42.9% | 35.0% to 85.0% | pass |
| erosion | Rock kept: crust and sediment together | 100.0% | 100.0% | 100.0% | 98.0% to 102.0% | pass |
| erosion | Sediment shed to the west, as a share of all of it (the range is the same both ways) | 45.2% | 45.2% | 45.5% | 40.0% to 60.0% | pass |
| erosion | Width of the range against its width at the start | 1.57× | 1.57× | 1.57× | at most 1.60× | pass |
| erosion | Mean height of the lowlands | 180 m | 180 m | 180 m | 100 m to 700 m | pass |
| erosion | Share of the worn rock that reached the sea | 98.6% | 98.6% | 96.3% | at least 30.0% | pass |
| erosion | Crust left under the crest | 48 km | 48 km | 48 km | 40 km to 65 km | pass |
| erosion | Valleys cut into the range | not measurable | not measurable | not measurable | Each cell stores one mean surface height; channels and valleys within a cell remain unresolved | deferred/info |
| levels | Sea floor under a continent: crest height | 2,570 at level 8, 1,625 at level 7 (45% apart) | 2,563 at level 8, 1,631 at level 7 (44% apart) | 2,577 at level 8, 1,601 at level 7 (47% apart) | within 15% | fail |
| levels | Sea floor under a continent: range width | 176 at level 8, 88 at level 7 (67% apart) | 176 at level 8, 88 at level 7 (67% apart) | 176 at level 8, 88 at level 7 (67% apart) | within 15% | fail |
| levels | Sea floor under a continent: thickest crust | 40 at level 8, 39 at level 7 (3% apart) | 40 at level 8, 39 at level 7 (3% apart) | 40 at level 8, 39 at level 7 (3% apart) | within 15% | pass |
| levels | An old range wears down: share of height left | 0.43 at level 8, 0.41 at level 7 (4% apart) | 0.43 at level 8, 0.41 at level 7 (4% apart) | 0.43 at level 8, 0.41 at level 7 (4% apart) | within 15% | pass |
| levels | An old range wears down: width against the start | 1.57 at level 8, 1.57 at level 7 (0% apart) | 1.57 at level 8, 1.57 at level 7 (0% apart) | 1.57 at level 8, 1.57 at level 7 (0% apart) | within 15% | pass |
| planet | Land | 20.6% | 20.7% | 20.4% | 25.0% to 35.0% | fail |
| planet | Continental crust, drowned or dry | 27.6% | 27.7% | 27.6% | 33.0% to 45.0% | fail |
| planet | Two levels: the commonest heights between them are this rare against the two peaks | 7.3% | 7.3% | 7.6% | at most 50.0% | pass |
| planet | Mean height of the land | 700 m | 680 m | 710 m | 600 m to 1,000 m | pass |
| planet | Land above 3,000 m | 3.2% | 2.6% | 3.3% | 0.5% to 5.0% | pass |
| planet | Highest point | 9,590 m | 5,870 m | 5,840 m | 6,000 m to 9,500 m | fail |
| planet | Mean depth of the sea | 4,920 m | 4,930 m | 4,920 m | 3,300 m to 4,100 m | fail |
| planet | Sea shallower than 200 m | 2.2% | 2.3% | 2.4% | 4.0% to 12.0% | fail |
| planet | Continental crust that lies under the sea: the margins | 26.0% | 25.7% | 26.7% | 15.0% to 35.0% | pass |
| planet | Rock kept: crust and sediment together | 95.8% | 96.2% | 95.7% | 95.0% to 105.0% | pass |
| planet | Plates | 11 | 11 | 11 | 6 to 20 | pass |
| planet | Median plate speed | 2.5 cm/yr | 2.4 cm/yr | 2.4 cm/yr | 2.0 cm/yr to 8.0 cm/yr | pass |

Final level-8 provenance:

| Case | Relative inventory error | Physical difference | Marker excess | Result |
|---|---:|---:|---:|---|
| transport | 1.12458e-09 | 0 | 5.96046e-08 | pass |
| exchange | 1.06943e-06 | 0 | 5.96046e-08 | pass |
| conversion | 1.19871e-06 | 0 | 0 | pass |
| magma | 0 | 0 | 0 | pass |

Reproduce the task bundles and methods `runPlateSourcesCheck`, `runStepScheduleCheck`, `runSharedClockCheck`, `runLiveClockCheck`, `runProvenanceCheck`, `runRiverReadback` and `runScenarios`. Raw evidence SHA256:

- `hardware-before-live-gpu-sources-full-level-8.json`: `1fe93e5d19a9fcd0eeb0e81135eee73e01f6b5ea8501285490cc8dd73f3c1016`.
- `hardware-live-gpu-sources-full-level-8.json`: `08f47e1d730829bc74846a51417383395aed6b686d61729f9b19a493c674024e`.
- `hardware-live-gpu-clock-full-level-8.json`: `6134d4668f94c05ed484597a1f97539c17807db3e32f9ab2ed67e9c16de4c28d`.
- `hardware-live-gpu-sources-rotation-level-0.json`: `ee8d42a9cb1277eacd242feeaf2e88623f4b8a4c45090145b3dc0a150265365e`.
- `hardware-live-gpu-sources-final-level-0.json`: `ba38406f88143aaaad459a68e65a64671b1f5c2fd06a030605459479c56c7946`.
- `hardware-gpu-shared-clock-final-level-0.json`: `bfd1d3256c1a700b10b6687a038ce57c0ea0ef35d5832feed70fe661f39ff7df`.
- `hardware-gpu-shared-clock-binding-rejected-level-5.json`: `ab7c572ff380533353a6fe7d24f9edc2fb119e668d683b44587aa871ba5782b4`.
- `hardware-gpu-shared-clock-physics-view-level-5.json`: `4a3df082222eb1773f30b07e618d9b9b4010eb57adb3c79220801f2fc7a227a7`.
- `hardware-gpu-shared-clock-physics-view-level-8.json`: `dc4244ed9ee7c9505c218cb355319adec71c897918f4a9d9aa8f4e45ea7f8b0e`.
- `hardware-gpu-shared-clock-physics-view-level-9.json`: `5e250e9f16d0c49c609f1b37323b5193867c76e163c805dd96d160aada5f2a1d`.
- `hardware-live-gpu-clock-api-level-5.json`: `b83d49df79f8c2464579afc7cb45db6f9cc0fc47e8afb127fdf9a506fa8b08b2`.
- `hardware-live-gpu-clock-api-level-8.json`: `83dc315974d49952dcf23ec71c74c8751842710f166e7e769cb388a420827c7a`.
- `hardware-live-gpu-clock-provenance-level-8.json`: `f2d22bbd062d19be3c260086d71013f1df94a3cd48850fb3ecf5b56e2601fae3`.
- `hardware-live-gpu-clock-readback-level-5.json`: `25585cb4f121cd9eaf2c5852c30c897f7fbbb15221c09a80e8f18547858b2c60`.


## Skip zero-valued global status atomics (December 6)

The nonlinear status collection now skips atomicMax(0) after its destination is cleared to zero. Spherical ocean/padding roots generally need no Newton iterations or backtracks; these writes could not affect the maxima. No physical or convergence decision changes. All 12 fixture arrays, material metrics and controls are identical to the preceding direct-gate result; the 1,000-forest comparison and spherical level-9 conservation/convergence checks pass.

Level-9 warm GPU samples are 341.387/341.291/341.589 ms, instrumented submission 7.3/7.2/7.1 ms and completion 345.4/345.2/346.7 ms, versus about 350 ms GPU previously. This small isolated reduction does not establish final interactive pacing. The nonlinear river solver remains separate from the live CPU river bridge. Focused lint passes. Raw evidence SHA256:

- `hardware-gpu-sediment-status-nonzero-level-0.json`: `2f1633a15ba5862cc2fb7422ca656badf5bfb62729062908ab97da72c40a56f0`.
- `hardware-gpu-sediment-status-nonzero-random-level-0.json`: `656b0b660f529bf3b8890ebe16bd738bc4bc936b35a02c20dbc4ce9e8fab23d7`.
- `hardware-gpu-sediment-status-nonzero-level-9.json`: `7c13bff52581b56429ead1865ad93ea03c89398e9274277de93cd4c6cde959c7`.

## Combined physical GPU river pipeline (transitional host polling)

The tested builders now compose routing, exact catchment area, implicit incision, physical rock conversion, nonlinear capacity and positive bulk/solid-marker transfer. This checkpoint is isolated from live rivers. It still polls GPU convergence between command batches; replacing that scheduling is the next step. Ocean outlets retain delivered sediment; marine redistribution is not established by these cases.

Seven additional analytic basement checks include water displacement below sea level and prevent zero continental stock from imposing a phantom crustal root above the cooling floor. These pass alongside six rock conversions and six sediment-loading cases. The live elevation/unit model remains unchanged pending consistent migration.

| Combined case | Relative solid inventory error | Relative marker error | Minimum stock/marker | Pass |
|---|---:|---:|---:|---|
| zero erosion preserves every column | 0.000e+00 | 0.000e+00 | 0.000e+00 | True |
| bedrock incision supplies conservative bulk sediment | 5.551e-10 | 8.765e-10 | 0.000e+00 | True |
| loose cover and lava are removed before basement | 6.919e-10 | 3.052e-10 | 0.000e+00 | True |
| no outlet retains an isolated land basin | 0.000e+00 | 0.000e+00 | 0.000e+00 | True |
| submerged sediment remains an outlet reservoir | 0.000e+00 | 0.000e+00 | 0.000e+00 | True |
| a dry sill retains sediment in its closed lowland | 1.532e-11 | 1.104e-10 | 0.000e+00 | True |

All cases retain metadata and marker bounds. Zero erosion, no outlet and wholly submerged cases are unchanged. The dry-sill lowland retains its sediment. Maximum storage bindings are seven. Docs typecheck and focused lint pass.

Reproduction: task harness `runRockColumnsCheck("hardware-gpu-river-columns")` and `runRiverEvolutionCheck("hardware-gpu-river-columns-evolution")`, frozen bundle `gpu-river-columns`, same hardware adapter as the preceding runs. Raw evidence under the task data directory:

- `hardware-gpu-river-columns-level-0.json` SHA-256 `230a20cf7c2cca3692707d9d4bd40dfc5665248c3311ed0bc99d46fca8f0a333`
- `hardware-gpu-river-columns-evolution-level-0.json` SHA-256 `77aacbb7d48c728cd04008fe71df85854d53b14da9f08a6c21be3e6105f70626`

## GPU-controlled river stages and unresolved large-basin convergence

`riverEvolution` now submits a fixed GPU command sequence for preparation, routing, incision, nonlinear capacity, positive mixing and application. GPU state owns every transition, request identity, parameter capture, iteration counter and failure gate. The builder has no convergence readback. Inputs remain immutable until a complete result is applied; numerical failure does not publish partial material. This remains an isolated integration, pending consistent live-unit migration and marine transport.

Six end-to-end fixtures pass, including incomplete-state preservation, inert extra ticks, repeated zero-rate requests, reset, cancellation of a partial solve and deterministic restart. Two coupled clock/river observations pass: a 2.5 Myr request completes ten quarter-Myr steps and two river barriers; a further 0.5 Myr completes a third barrier. Each application occurs once, pending time is retained, witness age is exact and relative solid inventory error is 5.56e-10.

The repeated zero-rate test found 5.96e-8 km of passive-marker drift. A GPU quotient of an unchanged stock by itself was not exactly one. Retention now uses one minus the fraction actually removed, making zero removal exact; complete removal remains exact zero. Zero transport capacity also requests exact zero flux. Neither correction relaxes the material checks. Six conversion, six loading and seven basement cases pass; six routes, four area, four incision, seven carry, twelve nonlinear/material cases and all 1000 seeded forests also pass. Docs typecheck and focused twelve-file lint pass; all pipelines remain at or below eight storage bindings.

A first indirect-stage implementation cost about 651 ms GPU for 256 level-7 ticks. A shared ordinary GPU flag reduced the same work to about 127 ms with identical numerical progress. A rejected wrapper accidentally dropped the shader body; the activity checks caught it. Returning the original body from the conditional fixes that omission. The earlier mixed-return conditional shader error is also retained in the raw failed run. These rejected results are not passes.

The spherical fixture uses the real grid, a smooth continental cap, exposed upper basement, lower cover/volcanic stock, passive markers and identical physical parameters across levels. The initially all-covered cap did not remove continental basement, so its explicit basement-activity check failed; the mixed-cover fixture now exercises that material path. A limited tick budget correctly reports incomplete results. With a long diagnostic budget, level 7 converges; finer levels expose unresolved solver failures:

| Level | Submitted ticks | Route iterations | Capacity scheduling steps | Max Newton updates / backtracks | Result | Relative solid / marker error | Warm GPU time (ms) |
|---|---:|---:|---:|---:|---|---|---|
| 7 | 4352 | 193 | 2227 | 181 / 1317 | complete | 5.346e-12 / 1.995e-12 | [1956.152, 1955.819, 1956.167] |
| 8 | 4864 | 386 | 4096 | 260 / 2797 | capacity step budget exhausted; input unchanged | 0.000e+00 / 0.000e+00 | [5094.583, 5094.652, 5094.896] |
| 9 | 4864 | 770 | 151 | 20 / 117 | line-search failure; input unchanged | 0.000e+00 / 0.000e+00 | [7937.533, 7618.727, 7618.933] |

Level-7 completion needs 2227 capacity ticks, 181 Newton updates and 1317 backtracks. Level 8 reaches the 4096-step safety limit. Level 9 rejects a line search after 151 scheduled steps; two basins fail while a third remains incomplete. Zero inventory error in those failed runs means the original columns were preserved, not that the physical evolution passed. The thresholds remain unchanged.

Level-9 solver scratch is 537,920,108 B plus 33,620,000 B of fixture input. The 4864-tick diagnostic loop submits thousands of idle/error-state command groups and incurs queue backpressure (about 5.56–5.88 s instrumented CPU submission). These totals are not interactive performance evidence. Live integration and the final comparable frame trace remain open.

The captured level-7 difficult basin has 12,993 nodes and a maximum transport coefficient of 2555.958. Independent double-precision experiments reproduce slow nonlinear convergence. Smaller smoothing does not resolve it; 64/256/1024 damped local warm-up sweeps converge in 138/196/210 Newton iterations, while coefficient continuation takes roughly 190–204 total updates. These are numerical experiments, not selected changes to the physical model. Further solver work is required before the spherical defaults and live migration can pass.

Reproduce with `runRiverEvolutionCheck`, `runRiverScheduleCheck`, and `runRiverSphereCheck(level,label,batches)` from frozen bundle `gpu-river-stage-checkpoint`; the long spherical evidence uses equivalent solver bundle `gpu-river-sphere-long`, budgets 4352 (level 7) and 4864 (levels 8/9). Same Chrome/NVIDIA hardware as preceding evidence. Raw files and SHA-256 hashes:

- `hardware-gpu-river-sphere-long-level-7.json`: `cd787fac86981c7e7784c899433b2db1d4e95ba4ec1919891b69e67fe4ec1662`
- `hardware-gpu-river-sphere-long-level-8.json`: `228b5d6a49a1a259e714d746750912dc97766cb9c2939ffcb18df598a6dbba77`
- `hardware-gpu-river-sphere-long-level-9.json`: `0039132926a69e60abf5db1ad727e128a5ae80c711a49663d50d747c9d238556`
- `hardware-gpu-river-stage-checkpoint-area-level-0.json`: `76dc4ee4c83d2c5680e0ee6513e98d28ceb74d1fc63a576ac4bb24d9a510ca12`
- `hardware-gpu-river-stage-checkpoint-carry-level-0.json`: `4271cd96336a7b7882572f3f000fc0f1022c5628af244be7bc5ffd2aa9557ee8`
- `hardware-gpu-river-stage-checkpoint-clock-level-0.json`: `8338d0af04446919f394acf872e0dc020f27efd8d741199627b9cd73e3588dad`
- `hardware-gpu-river-stage-checkpoint-incision-level-0.json`: `da04e926ece2127b2d60a0378bb03467653e18c2233cb2de33cf77222c470a40`
- `hardware-gpu-river-stage-checkpoint-level-0.json`: `146365561dd86c355fbd699bd5aeec5617be2fb8d143e16aa5fbe8bdf73ffd6b`
- `hardware-gpu-river-stage-checkpoint-random-level-0.json`: `2100428fcc7cb2b5eaeb0d2f8a9b950b0b347cc8a84d479ab5f6059d3beae4c5`
- `hardware-gpu-river-stage-checkpoint-rock-level-0.json`: `4ac905fa1fee16e4debf1daf4d3be67e2e2fee52372930d3516b0bba287d0d13`
- `hardware-gpu-river-stage-checkpoint-routes-level-0.json`: `88a6f409903effb7865247aa654e3a80292146a166d0625ac9eb5f63a3d98951`
- `hardware-gpu-river-stage-checkpoint-sediment-level-0.json`: `ec2caac21e188d1c86b3490410603d23e0f991aa1d36fe5891b6ec450e4dd502`
- `hardware-gpu-river-sphere-indirect-level-7.json`: `1d51ca9974bd3f027480f72e38d0a19e20dbe6012e605f83fc8e7b5553750c7f`
- `hardware-gpu-river-sphere-flags-body-level-7.json`: `07cf570f509b39481be23c15c14f48de7d8a7d87a3cecab26135f737f79db428`
- `hardware-gpu-river-sphere-flags-fixtures-level-0.json`: `fcad4b63e302dcf6b2af1bd15df3e2b1e631aae11d4618aec50fa43cbcee0369`
- `hardware-gpu-river-gates-level-0.json`: `c1d9eb2350f1f19b99e2e13b011ac935724f1cf009f05ee6d26d8f6f2e4c42e3`
- `hardware-gpu-river-gates-zero-level-0.json`: `cc675934c9ce3ba3b2cd231b9861dc8317da9099387755c21796f4351e3e0f46`
- `hardware-gpu-river-sphere-capture-level-7.json`: `16f5c796d221531f9d0f690c4ced0059a3851f2e87118786dbd3d6e645f42108`
- `river-sphere-failed-basin.npz`: `7583d03b2cfec917cc1798c8ccdd4d706834ed8383404040e95cfedac174aaf0`
- `river-sphere-reference.py`: `44d4c2fe50a1c496338e04a1b15bcc96154fea3f1ee294d1bc760a5eeb06c865`
- `river-sphere-reference.json`: `634fee044e43e451f0fb202c585ae0b96934a1f31bfa638a2fda39aea5f8ebc9`
- `river-sphere-warm-start.py`: `923093c6591fe10ad1c8f7a3d070883202e363abaada5c36855c92220db09a68`
- `river-sphere-warm-start.json`: `da1ebc3748dc5c25a1c26b8bc0628afc60e9cf44421148492ea5428e1e1fd363`
- `river-sphere-coefficient-path.py`: `466c1d75f34ab1a23c0b159b22062645ffb3b5b2c843b5d13c631f634b3c1674`
- `river-sphere-coefficient-path.json`: `4f06be34b3074ec74daece7cc24d001a27da18ccf979a140a6b45d9eb4b06151`

## Resolve large-basin convergence by eliminating local loading

The selected nonlinear formulation preserves the physical equations. On a loading branch `h=B+alpha*(A-q)`, substitute that relation into capacity before Newton: `q=clamp(k*(B+alpha*A-h_parent)/(1+alpha*k),0,A)`. This changes the numerical residual and bounds its derivatives; it does not change sediment supply, transport, loading, targets or the final original-equation check. The same rational-tree solver evaluates the resulting correction with a distinct parent coefficient and no self-height coefficient. Smooth continuation is no longer needed.

The independent double-precision reference solves the captured 12,993-node basin in 22 Newton updates with original residual 1.90e-13 and zero inventory error; all 1000 seeded forests pass, maximum 7 updates. GPU fixtures retain their existing tolerances. The first local formulation still stalled just above the original 2e-6 threshold at level 9. Paired loading arithmetic removed one roundoff floor; paired comparisons of the available load and parent height removed the remaining nearly-flat branch-selection error. The threshold and line-search failure bound remain unchanged.

A diagnostic worst cell had height 1.437499914556394km and parent height 1.4374999173336604km, with outgoing 2.1969173430865744e-6km despite a slightly negative gradient. Rounding absolute heights during the local decision hid the difference. The selected code evaluates capacity at the dry and fully loaded bounds using high/low pairs, including the continuous water/land branch test. It can now finish the same level-9 basin without relaxing its original capacity test.

| Level | Old capacity steps / outcome | Selected capacity steps | Newton updates / backtracks | Relative solid / marker inventory error | Warm GPU ms, fixed diagnostic budget |
|---|---|---:|---:|---|---|
| 7 | 2227 / complete | 138 | 22 / 27 | 9.311e-13 / 4.444e-12 | [261.558, 261.755, 261.479] |
| 8 | 4096 / exhausted | 230 | 37 / 44 | 2.561e-12 / 9.779e-13 | [582.129, 582.502, 582.733] |
| 9 | 151 / line-search failure | 369 | 61 / 63 | 1.648e-12 / 5.254e-13 | [2455.604, 2454.324, 2454.416] |

All four repetitions at each level pass and produce identical full output SHA-256 values within that level. Metadata, stock and markers remain bounded, and only completed results are applied. The six lifecycle/material cases, coupled GPU-clock barriers, twelve nonlinear/material fixtures and all 1000 random forests pass; docs typecheck and focused lint pass. Maximum storage bindings remain eight. The GPU river composition still awaits live physical-unit and marine integration.

These timing budgets are 640/768/1024 submitted ticks at levels 7/8/9, including inactive work after completion; they are not interactive frame measurements. Level 9 retains 537,920,108 B of solver scratch plus fixture input. Optimizing inactive work and measuring the live scene remain necessary. The initial-condition cap removes 14.386/12.124/10.120 million km³ of continental solid at levels 7/8/9. That comparison is recorded, but is not the feature-suite level-agreement gate; final feature resolution/dt validation remains outstanding.

Unselected numerical experiments are retained for reproducibility: smaller or larger smoothing, extra local Jacobi warm-up, coefficient/source continuation, scaled/nonmonotone/different-norm merit functions, regularized directions and Anderson acceleration did not give the selected improvement. Exact piecewise-linear line minimization converged in 79 updates but needed substantially more numerical machinery. Extending the line-search depth to 2^-30 avoided the early failure but remained slow and was reverted. None of these changes was used to weaken physical checks.

Reproduction: frozen `gpu-river-local-final`, `runImplicitSedimentCheck`, `runRandomSedimentCheck`, `runRiverEvolutionCheck`, `runRiverScheduleCheck`, and `runRiverSphereCheck(level,label)`. Same hardware environment as preceding runs. Raw evidence and SHA-256 hashes:

- `hardware-gpu-river-local-final-sphere-level-7.json`: `7ebdd070ac27a93ac8cbcdf08d5d947dfdf49a11f0131bba18b9be26927cde2a`
- `hardware-gpu-river-local-final-sphere-level-8.json`: `d5664255bd6cffa7b1c1a9aa619ef4fa48e36def81f8c591668616afec0a1677`
- `hardware-gpu-river-local-final-sphere-level-9.json`: `3bbcf25ee8fccce7c9589b0bdde7f3a09185964cb7ba88ee8deb5cdfdcbac0e1`
- `hardware-gpu-river-local-final-clock-level-0.json`: `700b4d982d0682d8ea8466ee35ffb1515e16a876705fcc2a692c93ea6a44d3f1`
- `hardware-gpu-river-local-final-evolution-level-0.json`: `bbd9079b2babe15168e9c26f4cc148a8cc8f975cd60703812f31fd6de11f899d`
- `hardware-gpu-river-local-final-random-level-0.json`: `078e37d375a3b8c3ee3c51e645916c503320f30ebed464458c71eb5a83cf799d`
- `hardware-gpu-river-local-final-sediment-level-0.json`: `58f8d62b47d3ba729208b3afac8c41b18bf51970fb691addd7ddd8553f39f8cb`
- `hardware-gpu-river-local-newton-sphere-level-9.json`: `5ba0010785451c1bd84af5d0f7750dc7673858a556881014f05b9ac8d7129239`
- `hardware-gpu-river-local-paired-sphere-level-9.json`: `49daba400053c37f439ab4b06075366b2e1d9e7953d85c6732d4565fd6e8a68a`
- `hardware-gpu-river-local-policy-probe-level-9.json`: `2c837070fbe7e05d2c8c7cc1135c25bfa7f6624467b69b6e260db32175d6a185`
- `hardware-gpu-river-directional-residual-level-9.json`: `45f3e51883007b27426cc850cc271df5d746c936f28ed54e60665153f49de3da`
- `hardware-gpu-river-line-depth-level-9.json`: `9a736059392c9f384106976b1e13b7669ac921aa4defda54b28d1af6e993d09e`
- `river-sphere-residual-diagnostics.ts`: `76aaaf73727418d33d420f2e4ad56f72fd916694e78067a23d2e1cfcea64ab5b`
- `river-sphere-local-newton.py`: `864e2a676723565f018bf98e4b9365b59e1f512220acc9faa5bd9fd8c61e6d76`
- `river-sphere-local-newton.json`: `9b3b9bf568fa2af507a951b5bbef67027ee4c3b0dc1fbedda4271683ba01c6da`
- `river-local-newton-random.py`: `3e1baea6a8ecb9f20af96619d652979e7d7ce35ff0bd15ae84c4d320c5c263e8`
- `river-local-newton-random.json`: `de0ca5d758a18f1b97d6474cf06cf3bda4a001a02750f1733726606202e40d5c`
- `river-sphere-continuation.py`: `1d2c73a18d85cb0de952c43bc28b175952da45e81c31bdda9e6ef807f1903971`
- `river-sphere-continuation.json`: `44a8e96a60d0f4b51d085235b5e0775db2da2f25333b5f31816bf18695391d65`
- `river-sphere-coefficient-path.py`: `466c1d75f34ab1a23c0b159b22062645ffb3b5b2c843b5d13c631f634b3c1674`
- `river-sphere-coefficient-path.json`: `4f06be34b3074ec74daece7cc24d001a27da18ccf979a140a6b45d9eb4b06151`
- `river-sphere-warm-start.py`: `923093c6591fe10ad1c8f7a3d070883202e363abaada5c36855c92220db09a68`
- `river-sphere-warm-start.json`: `da1ebc3748dc5c25a1c26b8bc0628afc60e9cf44421148492ea5428e1e1fd363`
- `river-sphere-scaled-merit.py`: `1dc2de58e062b6b8ed94266e050badfb28f12aeaa71a8f585c2f24b0c3abccec`
- `river-sphere-scaled-merit.json`: `3f75da0406c42facbb3204a263f7d968b049cd8b8ff8634e575485b80a6f3420`
- `river-sphere-nonmonotone.py`: `a6f6e873e8877d296d2d44fda758f7eb9f89abf37b5f1cdab5db11501779fe30`
- `river-sphere-nonmonotone.json`: `e966229a63ecdd9752132fc442d02110ae4b144df37df29e3b60212386a8e4a6`
- `river-sphere-other-norms.py`: `00055a37d9bb42f2991481af1a756df4654609583c7766547b376abcb18ee6c2`
- `river-sphere-other-norms.json`: `dec0f9313a76e5e4274a5c5361c28248f4a8b707140b190e2862c651f471d189`
- `river-sphere-source-path.py`: `420a2affa37b9433885163b6a99bbd7f122b86dfce1c866ba806bc394145095b`
- `river-sphere-source-path.json`: `27f3d8aa6f6583ae14d5e6ee325083030f54e180c855e12f124daa435d3de518`
- `river-sphere-regularized.py`: `7bb0b107027d929d53257422bb36e435d139961c398708ac25886b82406c4b43`
- `river-sphere-regularized.json`: `bece2fd5023523ce02ac021206130686212d0895baaaafb8444a353eaefc1db3`
- `river-sphere-anderson.py`: `e7ce1a091b4ad92bc2f9607152abf6667d4e44cf24e756c074d16f08e458626b`
- `river-sphere-anderson.json`: `56050105af91b7524747c5e9a234f47c6e3c81d5b0faaf671df54df3c0725adc`
- `river-sphere-exact-line.py`: `cdc3c55f2998b728422b77ca0321e782e03f0accc0dd4dde579361ef8c9ddccf`
- `river-sphere-exact-line.json`: `78dc329435098a5b1b10e8e2f90705995b636c4be77c7c9397ea5728a7e9a512`

## Bound idle compute launches while preserving every cell

The river composition now launches at most 16,384 invocations for each owned gated kernel. Active invocations traverse the original slots at that stride; dispatch boundaries, atomics, physical equations and completion tests remain unchanged. These kernels have no workgroup barriers. Small kernels retain their original launch. This removes most inactive launch work at fine levels without an indirect-dispatch round trip.

All four spherical repeats at levels 7/8/9 have exactly the same output SHA-256 values as the preceding checkpoint. Lifecycle/cancellation and coupled-clock fixtures pass. Typecheck and focused lint pass; no extra storage binding or allocation was added. On the same hardware and fixed diagnostic budgets:

| Level | Previous warm GPU ms | Bounded warm GPU ms |
|---|---|---|
| 7 | 261.558, 261.755, 261.479 | 240.617, 241.030, 241.103 |
| 8 | 582.129, 582.502, 582.733 | 433.519, 432.814, 433.019 |
| 9 | 2455.604, 2454.324, 2454.416 | 1349.316, 1349.131, 1354.308 |

At level 9, alternative bounds of 65,536 and 262,144 workers measured [1381.881,1380.088,1386.422] ms and [1445.643,1445.530,1445.825] ms respectively, with identical output. The selected bound is a dispatch-performance choice, never a physical resolution or convergence limit. These totals include inactive ticks and remain distinct from the pending actual interactive frame measurements.

Reproduce with frozen `gpu-river-bounded` (the identical selected gate in `gpu-river-stride-16384` supplied the level-9 comparison), `runRiverSphereCheck`, `runRiverEvolutionCheck`, and `runRiverScheduleCheck`. Evidence:

- `hardware-gpu-river-bounded-sphere-level-7.json`: `f22e2e23890fe628dcbe0d32c1641ba22074ef9793e5d8604e84f3533ee01679`
- `hardware-gpu-river-bounded-sphere-level-8.json`: `68b99a204d076e6de0d046116bc9fab0dc7ec59f89f36a68eb35b25960ee9a4e`
- `hardware-gpu-river-stride-16384-sphere-level-9.json`: `2b67be2bc75dda8d563f09f95f64871dc1f09ebd2da42f6dc511b05eb07add3e`
- `hardware-gpu-river-bounded-evolution-level-0.json`: `ebb7e4858b606d0029ca864e40f92223afe791d805709b8836773bce2034e242`
- `hardware-gpu-river-bounded-clock-level-0.json`: `a7b3ae7d0782f7830b5f529dea490fe7a288ce3a3dcb158007b6868e9773406f`
- `hardware-gpu-river-stride-sphere-level-9.json`: `05bf04623bf903f7c483b5cd89127ab9f3532cb0ce38046dc9490b1d7cad5ea5`
- `hardware-gpu-river-stride-262144-sphere-level-9.json`: `6fc35f6531d0a95c88443323d737f8094971ac1f5dcadba44c433e8c4e890685`

## Live GPU rivers and dimensional column integration — preservation still open

The live runtime now uses the same GPU routing, incision, material conversion, nonlinear capacity and positive transfer builders as the isolated fixtures. The fixed physical-step sequence includes their stage controller and GPU completion/error gate. No river material readback or CPU river solve remains in advancement. A failed solver stops the clock with pending time intact; zero forcing preserves inputs without running the solve. Reset clears river sequence state before the next request. The outer complete-request API still polls a clock observation, and CPU plate reactions/clamps remain; the GPU-only interactive contract is not complete.

Material units are corrected together: continental storage is 42.9 km of solid per unit, sediment is 6.5 km of saturated bulk, and lava is 6.5 km of solid. A common 6500-m elevation unit applies above and below water. Continental water loading and continuous sediment Airy loading use the tested densities. Volcanic weathering emits removed solid divided by sediment solid fraction 2/3; surface incorporation converts the physical volume and marker scales. Snapshot markers are physical solid km, and measurement volumes distinguish solid C/V from bulk S. Conservation judges now compare physical solid quantities with unchanged limits. Their former sum of incompatible normalized column units was not a physical inventory.

The first adapter probe omitted the erosion slider's division by its default 0.004, making K 250 times too small. This was corrected to the existing K=1/Myr calibration; no rate was fitted to a target. An accidental fourth marker-scale argument in that intermediate bundle was caught by typecheck and removed. Both intermediate bundles and their physical results remain recorded.

`checkLiveRiver` independently supplies physical columns and K=1/Myr to the shared builder, then compares it to public `advance` and repeats after reset. Maximum difference is 8.24e-6/9.26e-6/8.39e-6 km at levels 5/8/9; relative solid inventory error is 1.39e-9/7.02e-9/5.32e-9. Every reset repeats exactly. Removed continental solid is 18,759,334/18,748,941/18,748,788 km³ respectively; level 8/9 differ by 0.00082% for this one-Myr cap fixture. This is an adapter/resolution check, not the full feature agreement gate. Provenance transport/exchange/conversion/magma cases pass, with identical tracked/untracked physical results and worst marked inventory error 7.90e-8. Volcanic weathering has zero measured solid error; final-river snapshot/probe values agree exactly. Public clock/reset tests, shared physical clock tests at levels 8/9 and composed river lifecycle/barrier tests pass.

The full unchanged-target level-8 comparison is **79 pass / 26 fail / 4 info before**, **73 pass / 32 fail / 4 info after**. This is an integration checkpoint, not a selected final feature result. Collision loses its belt-height pass (6070 m against 6000 m), erosion loses its width pass (2.64× against 1.60×), shelf geometry remains inadequate, and whole-planet distributions regress. Solid conservation now passes using correct units. No threshold was relaxed and deferred checks remain visible. The table records every result:

| Scenario | Check | Before | After | Target | Before / after |
|---|---|---|---|---|---|
| ridge | New sea floor on each side matches what the plates opened | 1316 km and 1198 km | 1316 km and 1198 km | 1034 km to 1366 km each | pass / pass |
| ridge | Age of the floor grows evenly away from the ridge (mean error) | 1 Myr | 1 Myr | at most 3 Myr | pass / pass |
| ridge | Old floor left stranded inside the new | 0.0% | 0.0% | at most 1.0% | pass / pass |
| ridge | Depth of the ridge crest | 2,960 m | 2,960 m | 2,300 m to 2,900 m | fail / fail |
| ridge | Floor 28 to 40 million years old lies deeper than floor under 8 by | 1,440 m | 1,450 m | 1,100 m to 1,700 m | pass / pass |
| ridge | No land or continental crust is made | 0 km | 0 km | at most 0 km | pass / pass |
| ridge | The ridge is broken into segments offset along transform faults | 19 km | 19 km | at least 100 km | fail / fail |
| andes | The sea floor goes under, not the continent (share of what was swallowed) | 89.3% | 89.2% | 85.0% to 110.0% | pass / pass |
| andes | A trench runs along the boundary, deeper than the floor beside it | 2,420 m | 2,510 m | 1,500 m to 5,000 m | pass / pass |
| andes | A narrow shelf off the coast, as on an active margin | 0 km | 0 km | 5 km to 120 km | fail / fail |
| andes | Height of the range (averaged along it) | 2,580 m | 2,570 m | 3,000 m to 5,500 m | fail / fail |
| andes | Width of the range above 1,500 m | 176 km | 198 km | 150 km to 700 km | pass / pass |
| andes | Crest stands this far inland of the boundary | 165 km | 165 km | 100 km to 500 km | pass / pass |
| andes | Thickest crust under the range | 40 km | 40 km | 50 km to 75 km | fail / fail |
| andes | Volcanoes sit this far inland of the boundary | 148 km | 149 km | 100 km to 400 km | pass / pass |
| andes | The volcanic line is this wide | 265 km | 265 km | at most 250 km | fail / fail |
| andes | Sediment scraped off at the edge is thicker than what arrives by | 4.95× | 5.22× | at least 3.00× | pass / pass |
| andes | The interior, 1,500 km and more inland, stays low | 230 m | 430 m | at most 800 m | pass / pass |
| andes | Area of continent kept | 100.0% | 100.0% | 97.0% to 108.0% | pass / pass |
| andes | Continental crust kept | 98.7% | 99.0% | 98.0% to 106.0% | pass / pass |
| island-arc | The older plate is the one that goes under (share of what was swallowed) | 96.9% | 96.9% | 85.0% to 110.0% | pass / pass |
| island-arc | A trench runs along the boundary, deeper than the floor beside it | 2,750 m | 2,780 m | 1,500 m to 5,000 m | pass / pass |
| island-arc | Volcanoes sit this far behind the boundary | 189 km | 189 km | 100 km to 350 km | pass / pass |
| island-arc | The volcanic line is this wide | 243 km | 243 km | at most 250 km | pass / pass |
| island-arc | Separate islands along 4,000 km of the arc | 5 | 5 | at least 3 | pass / pass |
| island-arc | Share of the arc that stands above the sea | 45.6% | 16.5% | 3.0% to 60.0% | pass / pass |
| island-arc | Volcanic rock on the rest of the upper plate (mean thickness) | 0 m | 0 m | at most 50 m | pass / pass |
| island-arc | A back-arc basin opens: youngest floor behind the arc | 70 Myr | 70 Myr | at most 20 Myr | fail / fail |
| island-arc | No continent appears | 0.0% | 0.0% | at most 0.1% | pass / pass |
| collision | Sea floor left between the continents | 0 km | 0 km | at most 44 km | pass / pass |
| collision | Joins between the two plates across the belt | 1 | 1 | 1 to 1 | pass / pass |
| collision | Continental crust kept, whole planet | 97.2% | 98.6% | 97.0% to 103.0% | pass / pass |
| collision | Crust kept on the line across the bench | 97.3% | 99.0% | 92.0% to 108.0% | pass / pass |
| collision | Height of the belt (averaged along it) | 5,800 m | 6,070 m | 4,000 m to 6,000 m | pass / fail |
| collision | Highest single point | 6,030 m | 6,410 m | at most 9,000 m | pass / pass |
| collision | Width of the belt above 2,000 m | 992 km | 1147 km | 300 km to 1500 km | pass / pass |
| collision | Thickest crust under the belt | 73 km | 74 km | 55 km to 80 km | pass / pass |
| collision | The interiors, 1,500 km and more from the join, stay low | 80 m | 210 m | at most 800 m | pass / pass |
| collision | The plates slow once the continents meet (closing speed against the start) | 10.8% | 10.9% | at most 60.0% | pass / pass |
| collision | Sediment shed from the belt, thickest pile | 5,790 m | 4,100 m | at least 1,000 m | pass / pass |
| rift | Width of the new ocean | 1941 km | 1941 km | 1700 km to 2300 km | pass / pass |
| rift | The ridge is this far from half way | 22 km | 22 km | at most 200 km | pass / pass |
| rift | Oldest floor in the new ocean | 40 Myr | 40 Myr | 40 Myr to 53 Myr | pass / pass |
| rift | Area of continent kept | 104.5% | 104.5% | 97.0% to 103.0% | fail / fail |
| rift | No mountains on either new coast (highest ground within 500 km) | 80 m and 70 m | 220 m and 240 m | at most 1,500 m each | pass / pass |
| rift | Shelf: sea shallower than 200 m off each coast | 44 km and 66 km | 22 km and 22 km | 30 km to 400 km each | pass / fail |
| rift | Slope: from the shelf edge down to 3,000 m | 221 km and 198 km | 243 km and 221 km | 15 km to 200 km each | fail / fail |
| rift | Stretched crust, thinner than 30 km, under each margin | 198 km and 221 km | 198 km and 221 km | 50 km to 400 km each | pass / pass |
| rift | Sediment piled against each margin, thickest | 400 m and 630 m | 1,780 m and 1,460 m | at least 500 m each | fail / pass |
| margin | Width of the shelf | 198 km and 221 km | 44 km and none | 30 km to 400 km each | pass / fail |
| margin | Depth of the water at the shelf break | 390 m and 1,800 m | 360 m and none | 60 m to 250 m each | fail / fail |
| margin | Tilt of the shelf | 0.1° and 0.4° | 0.3° and none | 0.0° to 0.5° each | pass / fail |
| margin | Tilt of the slope, from the break down to 3,000 m | 0.9° and 0.9° | 0.8° and none | 1.0° to 10.0° each | fail / fail |
| margin | Sediment under the margin, thickest | 7,240 m and 4,670 m | 6,470 m and 6,690 m | at least 2,000 m each | pass / pass |
| margin | Share of the rock worn off the continent that rests on its margins | 97.8% | 74.2% | at least 50.0% | pass / pass |
| margin | Rock kept: crust and sediment together | 100.0% | 100.0% | 98.0% to 102.0% | pass / pass |
| margin | A rise: sediment at the foot of the slope against the open floor | 9.76× and 7.80× | 7.45× and 11.59× | at least 2.00× each | pass / pass |
| margin | The rock under the pile sinks beneath its weight (share of the pile's thickness) | 48.3% | 50.4% | 30.0% to 80.0% | pass / pass |
| margin | The shore has stayed near where it was | 66 km and 82 km away | 22 km and 38 km away | at most 200 km each | pass / pass |
| margin | A quiet margin: volcanic rock made, thickest | 0 m | 0 m | at most 50 m | pass / pass |
| margin | Shelves drowned and laid bare as the sea rises and falls | not measurable | not measurable | Sea level here never changes; on Earth it stood 100 to 120 m lower in the last ice age and most shelves were dry land | info / info |
| hotspot | Length of the track against how far the plate travelled | 103.2% | 103.2% | 80.0% to 115.0% | pass / pass |
| hotspot | Separate volcanoes along the track | 5 | 5 | at least 5 | pass / pass |
| hotspot | Longest unbroken stretch of volcano | 507 km | 507 km | at most 400 km | fail / fail |
| hotspot | Width of the track | 198 km | 176 km | at most 300 km | pass / pass |
| hotspot | Eruptions reach no farther from the plume than | 348 km | 348 km | at most 400 km | pass / pass |
| hotspot | Height of the island over the plume | -530 m | -1,380 m | 500 m to 4,500 m | fail / fail |
| hotspot | The old end of the chain is lower: pile there against the young end | 56.2% | 55.0% | at most 80.0% | pass / pass |
| hotspot | No island is left more than 1,500 km down the track | 0 km | 0 km | at most 0 km | pass / pass |
| hotspot | A flood of lava where the plume first arrived | not measurable | not measurable | Plumes here have no beginning: no plume head, so no plateau at the old end of a track | info / info |
| transform | The two halves are out of line by | 1500 km | 1500 km | 1350 km to 1650 km | pass / pass |
| transform | Area of continent kept | 102.2% | 102.3% | 98.0% to 102.0% | fail / fail |
| transform | Continental crust kept | 98.8% | 99.1% | 98.0% to 102.0% | pass / pass |
| transform | Highest ground within 300 km of the fault | 3,050 m | 3,650 m | at most 1,200 m | fail / fail |
| transform | Sea let in along the fault | 0.0% | 0.0% | at most 5.0% | pass / pass |
| transform | The fault strays from its line by | 36 km | 36 km | at most 44 km | pass / pass |
| transform | Volcanic rock made, thickest | 0 m | 0 m | at most 50 m | pass / pass |
| transform | Basins and ranges where the fault bends | not measurable | not measurable | A fault here is the edge between cells; it has no bends of its own to pull apart or press together | info / info |
| accretion | Island rock that ends up on the continent's plate, as volcanic rock or new crust | 3.8% | 8.5% | 50.0% to 110.0% | fail / fail |
| accretion | Island rock still riding the sinking plate | 0.1% | 0.2% | at most 10.0% | pass / pass |
| accretion | The continent's plate has grown seaward by | -11 km | -11 km | 50 km to 400 km | fail / fail |
| accretion | The sea floor behind carries on going under (share of what was swallowed) | 86.5% | 86.2% | 85.0% to 110.0% | pass / pass |
| accretion | The continent loses no crust of its own | 98.9% | 99.2% | at least 98.0% | pass / pass |
| accretion | In time the welded islands count as continent (crust under them) | none | none | at least 15 km | fail / fail |
| erosion | Height left after 60 million years | 42.9% | 46.2% | 35.0% to 85.0% | pass / pass |
| erosion | Rock kept: crust and sediment together | 100.0% | 100.0% | 98.0% to 102.0% | pass / pass |
| erosion | Sediment shed to the west, as a share of all of it (the range is the same both ways) | 45.5% | 48.4% | 40.0% to 60.0% | pass / pass |
| erosion | Width of the range against its width at the start | 1.57× | 2.64× | at most 1.60× | pass / fail |
| erosion | Mean height of the lowlands | 180 m | 380 m | 100 m to 700 m | pass / pass |
| erosion | Share of the worn rock that reached the sea | 96.3% | 47.2% | at least 30.0% | pass / pass |
| erosion | Crust left under the crest | 48 km | 49 km | 40 km to 65 km | pass / pass |
| erosion | Valleys cut into the range | not measurable | not measurable | Each cell stores one mean surface height; channels and valleys within a cell remain unresolved | info / info |
| levels | Sea floor under a continent: crest height | 2,577 at level 8, 1,601 at level 7 (47% apart) | 2,575 at level 8, 1,601 at level 7 (47% apart) | within 15% | fail / fail |
| levels | Sea floor under a continent: range width | 176 at level 8, 88 at level 7 (67% apart) | 198 at level 8, 88 at level 7 (77% apart) | within 15% | fail / fail |
| levels | Sea floor under a continent: thickest crust | 40 at level 8, 39 at level 7 (3% apart) | 40 at level 8, 39 at level 7 (3% apart) | within 15% | pass / pass |
| levels | An old range wears down: share of height left | 0.43 at level 8, 0.41 at level 7 (4% apart) | 0.46 at level 8, 0.44 at level 7 (4% apart) | within 15% | pass / pass |
| levels | An old range wears down: width against the start | 1.57 at level 8, 1.57 at level 7 (0% apart) | 2.64 at level 8, 2.71 at level 7 (3% apart) | within 15% | pass / pass |
| planet | Land | 20.4% | 23.0% | 25.0% to 35.0% | fail / fail |
| planet | Continental crust, drowned or dry | 27.6% | 27.5% | 33.0% to 45.0% | fail / fail |
| planet | Two levels: the commonest heights between them are this rare against the two peaks | 7.6% | 16.0% | at most 50.0% | pass / pass |
| planet | Mean height of the land | 710 m | 1,730 m | 600 m to 1,000 m | pass / fail |
| planet | Land above 3,000 m | 3.3% | 19.3% | 0.5% to 5.0% | pass / fail |
| planet | Highest point | 5,840 m | 9,690 m | 6,000 m to 9,500 m | fail / fail |
| planet | Mean depth of the sea | 4,920 m | 5,050 m | 3,300 m to 4,100 m | fail / fail |
| planet | Sea shallower than 200 m | 2.4% | 0.6% | 4.0% to 12.0% | fail / fail |
| planet | Continental crust that lies under the sea: the margins | 26.7% | 16.7% | 15.0% to 35.0% | pass / pass |
| planet | Rock kept: crust and sediment together | 95.7% | 98.7% | 95.0% to 105.0% | pass / pass |
| planet | Plates | 11 | 11 | 6 to 20 | pass / pass |
| planet | Median plate speed | 2.4 cm/yr | 2.2 cm/yr | 2.0 cm/yr to 8.0 cm/yr | pass / pass |

Reproduce frozen `gpu-river-bounded` before and `gpu-live-river-adapter` after via `runScenarios(8,[],label)`. Auxiliary methods: `runLiveRiverCheck`, `runProvenanceCheck`, `runRiverReadback`, `runWeatheringCheck`, `runLiveClockCheck`, and `runSharedClockCheck`. Hardware is the same nonfallback RTX 4090/Chrome 158 environment; these suite durations are not interactive pacing measurements. Evidence SHA-256:

- `hardware-before-live-physical-river-full-level-8.json`: `bff45461953aea23cb238bc297703ce3a80712e6a790a861f7da68890b3fd785`
- `hardware-gpu-live-physical-river-full-level-8.json`: `550d4cae6351b134c396619a874dcb8b5d6aca42358472911c3835a77028f6e2`
- `hardware-gpu-live-river-adapter-level-5.json`: `7697fdbefaecf7bdafd62c6d23dd0715ddf7f3b1a0005de20b2549918e3b843f`
- `hardware-gpu-live-river-adapter-level-8.json`: `35e53280ac0692bc79b04f6661dc28d5bd7f41a9db5b126dfd1e57f1d46626e8`
- `hardware-gpu-live-river-adapter-level-9.json`: `94ac1667b1dda2e090729a5c69ff809208d72bc0b5ab5935b9b66890c77f760e`
- `hardware-gpu-live-river-sharedclock-level-8.json`: `92feb35f635f995f3814282e5f5136abc0b323cefcb9b56fe9185b71a0a74112`
- `hardware-gpu-live-river-sharedclock-level-9.json`: `d17bbc6fc6182f68dbe6146704f15b264ae043089a048007de0b8c53c4418dbe`
- `hardware-gpu-live-river-rate-provenance-level-5.json`: `2099e813cd574d51d1ce1cfe844c2f22cb2192af3c96abdec1594eaaeaf11af2`
- `hardware-gpu-live-river-rate-readback-level-5.json`: `920d862d300ece20e36590c716e1e28cb59564c6dd0166cf7951b8f2cbb1af3d`
- `hardware-gpu-live-river-first-weathering-level-5.json`: `85e9e2bee5921815fb7eaabcd6d7181943c180cc1f213f305c22343e2c874a8a`
- `hardware-gpu-live-river-first-liveclock-level-5.json`: `55c52ee3ac5f4bcdaae1305edca8240c041ee543c6c8b433428494e9b4fb50de`
- `hardware-gpu-live-river-first-targeted-level-8.json`: `335bb0410ab64b74f15f74730c27458a2504086c355d9939f71ebf686f7b2b53`
- `hardware-gpu-live-river-rate-targeted-level-8.json`: `faad78f61a6c2e2e88ceeb1b74eaf8d67c6def95fa6e07c52adf9f6d4afe1602`

The clock suite now has 18 passing cases, including shared and independent storage for a failed river. Both stop at 1 Myr with 1.5 Myr still pending, zero acknowledged rivers and error 3; 32 submitted batches do not advance through the failure. Evidence: `hardware-gpu-live-river-errors-clock-level-0.json`, SHA-256 `c7ee7da153d25bfd1ae4c283d2022f31e2a7045d180930e2d47a886ca71cd741`. Final docs typecheck and focused lint pass.

## Diagnose the spreading conflict; add physical-time GPU census

Unselected global collapse-rate sensitivity, with the physical GPU river checkpoint fixed, confirms that a single spreading-rate reduction does not preserve both features:

| Collapse km²/Myr | Collision belt / root | Erosion height left / width ratio |
|---|---|---|
| 12000 (unchanged) | 6070 m / 74 km | 46.2% / 2.64 |
| 6000 | 6780 m / 79 km | 51.5% / 2.29 |
| 3000 | 7470 m / 84 km | 57.1% / 2.00 |
| 0 (diagnostic only) | 13550 m / 124 km | 86.2% / 1.00 |

None is selected; no target changes. Correcting the remaining force-update cadence and pressure/rheology model requires separate physical validation. Marine physics research also identifies depth-dependent wave transport as a missing mechanism, rather than a geometric shelf fill: Kaufman, Grotzinger & McCormick, [depth-dependent diffusion](https://www.kgs.ku.edu/Publications/Bulletins/233/Kaufman/), and the USACE [bed-mobility model](https://cirp.usace.army.mil/Downloads/PDF/CHELR-15-7.pdf) provide model references. No new wave parameters or marine model is selected at this checkpoint.

`systems/plateCensus.ts` now samples only completed physical steps, integrating plate observations against actual Myr rather than weighting unequal steps equally. It reads completed integer counters through a read-only view and retains their previous values. Counter differences are formed before float conversion, preserving signed torque wrap and small inventory differences above float32's exact integer range. Clearing a force interval preserves raw counter history and the cumulative diagnostic ledger. It never creates rock, and does not yet replace the CPU force/rift consumer.

Four isolated cases pass for signed/unsigned wrap, unequal intervals, idle work and interval clearing; the zero-duration check preserves unconsumed history. Both provenance modes of the actual shared-clock fixtures at levels 8 and 9 have exactly zero integrated-area, duration and step-count error. The public live river/reset fixture still passes. Every reported collision/erosion check and value is unchanged from the preceding full-suite checkpoint, including the outstanding failures. Storage is 6912 B for 48 plates. Typecheck and focused lint pass.

A 1024-sample hardware microbenchmark measured 21.423 ms GPU and 5.8 ms submission with ordinary reads, compared with 28.145 ms GPU and 6.2 ms submission using unnecessary atomic loads. The maximum ordinary-read sample was 0.141 ms; these instrumented small-dispatch timings are not interactive frame measurements. No new binding is added to the movement or aging kernels; the observation pass uses three storage bindings.

Reproduce frozen `gpu-plate-census-readonly` with `runPlateCensusCheck` and `runSharedClockCheck`; `gpu-plate-census-live` records preservation. Evidence SHA-256:

- `hardware-gpu-physical-collapse-0-level-8.json`: `bfe19cb0314e4af9a56ff3114af0f7baa757c108381427b6e5110e871b1c2b13`
- `hardware-gpu-physical-collapse-3000-level-8.json`: `a6cfae230cd918126b689c16aa4719fc800f084652ef76e524bb0a7664a9436a`
- `hardware-gpu-physical-collapse-6000-level-8.json`: `4d7c3f79c08054ecac7ece0e7283713fb1c7ec182d765441a4897800efdc2530`
- `hardware-gpu-plate-census-final-level-0.json`: `c8a01adddf789acc18effc524aa58b21bacabc93414a5cf267d47216447442b4`
- `hardware-gpu-plate-census-readonly-level-0.json`: `6ea877a2142d86ed5aa90af026d8a9a436e80eaf0f8017ba1d6b95627f0eaa18`
- `hardware-gpu-plate-census-sharedclock-level-8.json`: `cdbd012d59a8e457346b65a3aa9a9b6aa168a037165f7b2b9b26e5f53e41e139`
- `hardware-gpu-plate-census-sharedclock-level-9.json`: `ca440b0a2a080f6fea923806c6e09ad9a7729a7a42bf54ed9e659e310284deee`
- `hardware-gpu-plate-census-readonly-sharedclock-level-9.json`: `226e20add39d32071ad90895ea398d9cf78a578ad448abdfb54e00bea4da01f7`
- `hardware-gpu-plate-census-live-river-level-5.json`: `1b525e1e35da89ae2729e91d86b93b70348eb4cd7d4d7ff2fe5fe69a39d38dbf`
- `hardware-gpu-plate-census-preservation-level-8.json`: `af4a1e05fda2bc1146667f529a42e9650025bc46d6ba90ad767d36beb21a6f80`

## Isolated GPU torque equilibrium

`systems/plateTorqueBalance.ts` solves positive mantle drag plus symmetric
dissipative interplate contact tensors. Its equation is
`d_i ω_i + Σ K_ij(ω_i − ω_j) = τ_i`. Contact tensors must be equal from both
sides and positive semidefinite; positive drag grounds the common rigid mode.
The unique velocity minimizes
`Σ d_i |ω_i|²/2 + Σ_edges (ω_i−ω_j)ᵀK_ij(ω_i−ω_j)/2 − Σ τ_i·ω_i`.
The solver supplies no terrain patterns or target velocities. Existing mantle,
slab and mountain-force coefficients remain separate model inputs, pending
their live GPU assembly and physical cadence.

The previous CPU rule moved halfway towards an estimated answer on each
reorganisation call. The new builder instead uses diagonal-preconditioned
conjugate gradients with GPU residual decisions. A recursively small residual
triggers a check of the original torque equation; failed verification restarts
from that residual while retaining the angular estimate. Completion requires
relative L2 residual ≤1e-6; invalid grounding/curvature or 4096 unsuccessful
iterations fail without publishing a partial velocity. Completed work is inert.

The first shader build exposed mixed value/void return branches in TSL; explicit
statement blocks fixed that compile error. The first numerical version retained
paired angular differences but rounded tensor products. A rank-one contact
stalled at original residual 1.40e-5 and the 48-plate graph at 2.87e-6 after 512
scheduled iterations. Neither was accepted. Paired tensor products and sums
preserve cancellations in nearly free directions, without changing tolerance.

| Fixture | Solve iterations | Independent relative torque residual | Relative velocity error |
|---|---:|---:|---:|
| Independent mantle drag | 1 | 3.84e-9 | 2.15e-9 |
| Two plates, coupling 1e6 | 4 | 2.42e-8 | 3.84e-8 |
| Rank-one contact, coupling 1000 | 10 | 2.58e-7 | 2.21e-7 |
| Heterogeneous 12-plate chain | 72 | 5.95e-7 | 4.04e-7 |
| Seeded 48-plate network | 226 | 9.85e-7 | 5.99e-7 |
| Zero torque | 0 | 0 | 0 |
| Ungrounded drag | rejected before iteration | error 1 | no applied motion |

All seven fixtures pass. Valid cases have nonnegative torque work, match an
independent dense double-precision solve, repeat exactly after initialization,
and remain bit-identical under extra completed iterations. The test reference
is never used in live evolution. Solver state is 4640 B for 48 plates; the dense
test-input representation adds 111360 B. Maximum storage bindings are four.
On the same RTX 4090/Chrome 158 hardware, a warm fixed 512-iteration schedule
including initialization and idle work takes 12.6003 ms GPU, 4.4 ms instrumented
submission and 26.8 ms completion. This is an isolated benchmark, not an
interactive result. Docs typecheck and focused lint pass.

Reproduce frozen `gpu-plate-torque-paired` using `runPlateTorqueCheck(label)`.
Rejected `gpu-plate-torque-branches` retains the precision failure.
Evidence SHA-256:

- `hardware-gpu-plate-torque-branches-level-0.json`: `ac4aacca552ea1fffd93a1868fa9c5559025b3b49458b3851fa25999da8dba91`
- `hardware-gpu-plate-torque-paired-level-0.json`: `b618421669fd67ba0a78eec17d67dd1ebb9c5aeabc3a26c1869e69108dcc9523`

This builder is not connected to live motion yet. No feature-preservation,
GPU-only runtime or final pacing claim follows from these isolated results.


## Live GPU contact tensor observation

The collision pass now records along-boundary angular resistance in the same
counter binding. For surface position r and sliding tangent t, relative sliding
is `(r × t)·(ω_i−ω_j)`; the resistance tensor is the outer product of that angular
axis with itself. It applies equal and opposite torques and dissipates a
nonnegative quadratic amount of relative motion. The existing nominal cell
width measures each observed collision, in km; material or ownership is unchanged.
This observer does not yet drive spin/load, and does not claim to correct the
existing overlap detector's geometric resolution error.

Quantizing the three axis components at 1/32767, then forming integer products,
preserves a positive-semidefinite tensor before conversion. Independently rounding
six tensor entries could instead create negative resistance in a nearly free
direction. Six signed two-word atomic sums per unordered pair avoid 32-bit
accumulation overflow and unsupported float atomics. The consuming pass decodes
negative magnitudes before float conversion, clears only its own counter range,
and integrates the tensor against actual completed-step duration. It adds 54144 B
to the existing counter storage and 36112 B for time integrals; no binding is added
to movement. Movement still uses at most eight storage buffers.

Five isolated hardware cases pass: a negative one-quantum off-diagonal,
131072 concurrent observations with positive/negative 64-bit carry and unequal
quarter/three-quarter time intervals, idle sampling, unordered pair/window
isolation, and composition with the actual torque solver. Tensor relative error
against an exact integer reference is 5.93e-8. Shared-buffer prefix/suffix
sentinels survive. The composed solve completes in five iterations, with
original residual 4.09e-7 and net internal torque below 2e-7.

The first live fixture used only 0.25 Myr at 0.004 rad/Myr: neither level had yet
formed an overlapping collision, so its positive-contact assertion correctly
failed. The final fixture advances 0.75 Myr at 0.01 rad/Myr, below the supported
initial maximum speed. Actual runtime builders complete 12 steps at level 8 and
23 at level 9. Both provenance modes repeat exactly after reset; unused pair
records stay zero, consumed counters clear and duration error stays below
1.2e-7 Myr. Tensor trace matches the independent collision count times cell
width within 1.08e-5 at level 8 and 4.18e-6 at level 9. The integrated observed
lengths differ (75.865 versus 97.749 km·Myr); this early overlap fixture is not
physical level-agreement evidence.

Every collision and erosion section sample, metric and check is bit-identical
to the prior census checkpoint. The existing collision-height and erosion-width
failures remain open. Typecheck and eight-file focused lint pass.

A warm fixed-input level-9 movement comparison isolates the additional atomics.
Three 64-dispatch runs without contact writes take 69.561/69.575/69.814 ms GPU;
with writes they take 69.601/69.544/70.403 ms. Median per-dispatch cost is
1.0871 versus 1.0875 ms: the difference is below this experiment's timing spread.
The control deliberately disables the observer and therefore fails its
positive-contact assertion; it is a timing control, not a selected implementation.
The standalone 512-sample consuming pass measured 8.609 ms GPU,
2.6 ms instrumented submission and 29 ms completion on its first run; its
final rerun measured 1.673 ms GPU, 2.5 ms submission and 20.9 ms completion.
This spread reinforces the limits of small-dispatch microbenchmarks. These are isolated timings,
not interactive frame pacing. Frozen bundles are `gpu-plate-contacts-cost` and
`gpu-plate-contacts-disabled`; methods are `runPlateContactsCheck` and
`runLiveContactsCheck`. Preservation uses `gpu-plate-contacts-live` with
`runScenarios(8,["collision","erosion"],label)`.

Evidence SHA-256:

- `hardware-gpu-plate-contacts-first-level-0.json`: `e33ed9a34d91b859ea81329e8eadc4d0881ef2e9bcf713c57667f6557ca1fe8e`
- `hardware-gpu-plate-contacts-final-level-0.json`: `fef6ce4ce2d94adab5f94a0ce4bf907caab10140c36fd9a8ed8152859282761e`
- `hardware-gpu-plate-contacts-live-level-8.json`: `4c067ffce01598fc389cc48cff668ff16701decce52d9c06de2f79108d289312`
- `hardware-gpu-plate-contacts-live-level-9.json`: `d3c98dc1b3bc788b3e2f3ed47f6e10f39bffc5980b087a691fd335003da6bbb9`
- `hardware-gpu-plate-contacts-converging-level-8.json`: `a02c31f29255532cdf740d5740d46998368e87987e5658a1ad1115f1d5840efd`
- `hardware-gpu-plate-contacts-converging-level-9.json`: `a64597ebd0bedda55a21615229ddc09ce4895d7aca5b99b495e7dd986251cec8`
- `hardware-gpu-plate-contacts-disabled-cost-level-9.json`: `3a3055b6f0738e5d8fa3e8bd1673339e08bbd81d07b4edcd73e6fac957795e89`
- `hardware-gpu-plate-contacts-enabled-cost-level-9.json`: `95ac7abcd19b718152f0b48b99d9c5690480eec9244a5d84a62262d188c01f0d`
- `hardware-gpu-plate-contacts-preservation-level-8.json`: `e53879a5d37ec42ea9eb6d8fd97749bc0bfa371397ee775663c3b911f3de5bd0`

## GPU reaction publication and clock barrier

`plateReactions` composes the tested torque solver with physical-time census
inputs and the existing documented mantle/slab/gravity force coefficients.
It freezes a transaction, solves on GPU, and publishes all plate spin/load
only after the original-equation check passes. Empty slots become inactive.
There is no half relaxation or speed clamp in this builder; the eventual live
adapter must use its GPU maximum-speed observation in the movement stability
bound. This does not claim that existing empirical force coefficients are
independently validated.

The 48-slot transaction fixture has seven passing cases. Incomplete motion
remains at a poisoned sentinel; completed velocities and loads match an
independent two-plate closed form within 2.97e-7. Changing collision tuning during
the solve cannot alter the frozen operator. The next sequence sees new tuning,
each sequence publishes once, invalid negative drag fails without overwriting
the prior result, reset repeats exactly, and disabled requests are inert.
Scratch is 6980 B including torque state and gates, with at most five storage
bindings in this fixture. Three warm 512-batch runs cost
12.6176/12.6176/12.6142 ms GPU, 6.3/6.0/5.8 ms instrumented submission and
31.2/31.0/31.8 ms completion. Most scheduled batches are idle after completion;
these timings are not a live or interactive performance result.

`stepSchedule` accepts an optional GPU reaction barrier after a committed
physical movement/aging step, before any later motion or due river. Unfinished
work retains pending time. Reaction failure enters the existing scheduler error
phase with code 4 and does not acknowledge a river. The 24 standalone clock
cases, including all previous cases in shared and independent storage, pass.
The separate composition fixture runs the actual reaction and clock builders:
1.25 Myr produces five published reactions, one river acknowledgement and
rotation within 2.12e-10 rad of the closed form. Its failed solve stops at
0.25 Myr, retains 1 Myr pending and leaves every motion output untouched.
Five public live-clock/reset preservation cases also pass.

Reproduce frozen `gpu-plate-reactions-final` with `runPlateReactionsCheck`,
`runStepScheduleCheck`, `runReactionScheduleCheck` and `runLiveClockCheck`.
Docs typecheck and five-file focused lint pass. No live force consumer is
replaced yet; physical cadence, stability integration, GPU mantle/fracture and
final scenario/performance gates remain open.

- `hardware-gpu-plate-reactions-first-level-0.json`: `18bfacda630811580ca084362f268cda4d725c3d45cea86227724fe4578fa24e`
- `hardware-gpu-plate-reactions-final-level-0.json`: `08e0ae2a3c6c0c7c96178f53cd3f001e5a88bc3fa125b85dbc66c1f6d2207172`
- `hardware-gpu-reaction-clock-final-level-0.json`: `dc2d3ad7aa8c9d8daf8b9dc556927271c5d8f24b9ca1789d83e209e3a20967d0`
- `hardware-gpu-reaction-schedule-final-level-0.json`: `6a6e1421c3c2fe5c90b5caa88d64c7e3b415a1311ca7c8eb39188257e718fbca`
- `hardware-gpu-reaction-clock-preservation-level-5.json`: `28d00a5d35ff193ffa1c8ac6e04848ca0d220fd40a553587013ed57d2065bd77`


## Shared transport vertex precision

A free-plate force/cadence test exposed spurious divergence in uniform rock
columns at higher spin. The rigid-rotation edge flux uses differences of a
stream function at shared triangle vertices. Each incident cell summed the
same three centers in its own order, producing different float32 vertices;
the resulting edge differences no longer telescoped. `triangleVertex` gives
the last summand a common identity using the largest cell index. The first two
finite summands commute, so a full three-way sort is unnecessary. No rates,
material thresholds, flux reconstruction or physical target checks change.
There is no new buffer or pass, and movement retains its eight-binding limit.

`checkTransportPrecision` exercises the live transport builder directly for
0.5 Myr with three uniform material columns, without force or clock integration.
The axial spin is (0,0,0.05) rad/Myr; the oblique spin is (0.03,-0.04,0.02).
The physical CFL bound chooses 25/26 steps at level 8 and 49/52 at level 9.
The unchanged maximum-column error gate is 2e-5 and inventory gate is 2e-6.

| Level / spin | Before maximum relative column error | After | After inventory error |
|---|---:|---:|---:|
| 8 / axial | 8.172e-5 | 1.788e-6 | 2.224e-8 |
| 8 / oblique | 1.421e-4 | 3.099e-6 | 2.060e-8 |
| 9 / axial | 2.863e-4 | 3.115e-6 | 2.088e-8 |
| 9 / oblique | 6.776e-4 | 4.172e-6 | 2.151e-8 |

All four cases fail before and pass after. The optimized summation gives
exactly the same measured results as the full-sort candidate. Existing 10-Myr
movement invariants also pass: uniform columns at levels 8/9, mixed columns
and converging continental plates at level 8 remain nonnegative and conserve
all three inventories. The largest relative inventory error is 1.87e-7
(level-9 sediment); uniform-column deviation is at most 2.89e-5 over 10 Myr.

A fresh full level-8 suite before this isolated transport correction has
73 pass / 32 fail / 4 not modelled. The full-sort correction has exactly the
same check outcomes. Collision remains 10/1: height changes 6070→6110 m
(still above 6000 m), peak 6410→6520 m, width 1147→1169 km, root 74 km;
all previously passing collision checks remain passing. Erosion verdict is
unchanged. The optimized summation's final full suite is also 73/32/4, with every
section sample, metric and check bit-identical to the full-sort candidate.
These runs freeze the prior CPU force consumer, isolating this correction from
the separately experimental GPU force integration.

Matched RTX4090/Chrome158 warm frozen-input movement timings at level 9,
three trials of 64 dispatches: before 69.603/69.619/69.853 ms GPU; full sort
76.958/77.111/72.917 ms; optimized 72.129/72.305/72.418 ms. Median dispatch
cost rises 1.0878→1.1298 ms (+3.86%, 0.0420 ms). Optimized instrumented
submission is 0.3–0.6 ms and completion 73.5–75 ms per 64 calls.
This is an isolated cost, not an interactive frame-pacing result.

Reproduce `runTransportPrecisionCheck(level,label)` using frozen bundles
`gpu-before-transport-precision`, `gpu-after-transport-precision` and
`gpu-canonical-vertex-max`. Full suites use `runScenarios(8,[],label)` on
`gpu-plate-reactions-final`, `gpu-canonical-vertex-isolated` and
`gpu-canonical-vertex-max`. Existing invariants use `runConservation`, and
cost uses `runLiveContactsCheck(9,label)`. Docs typecheck and focused lint pass.
Raw evidence remains in the task data directory:

- `hardware-before-gpu-plate-reactions-full-level-8.json`: `ad4c2944fd43e754484a328c4f75e3ee4b7ae7a136c163568b566a125bf984e3`
- `hardware-canonical-vertex-isolated-full-level-8.json`: `add48dca7ce7c5bb0cea0d4e8e35b4c882bd3faed14194cb59d238103e0c6a58`
- `hardware-before-transport-precision-level-8.json`: `25f30ddd8d03a410bd5282577180d2040995c92d89da4b9ae7a78a40af81730f`
- `hardware-before-transport-precision-level-9.json`: `19be9a933777e2b09f4bd0895fabc291139bb30073a258f9d7aa820d42aebf23`
- `hardware-after-transport-precision-level-8.json`: `331edc32186a02789f0e218629a1e73ed9c34aaf30da05b628a6ef2cd14171c4`
- `hardware-after-transport-precision-level-9.json`: `2ce55b56f66912ff3fd46fcd516f72b9ceedacfb16fdeb72850a042c0b1c0914`
- `hardware-canonical-vertex-max-precision-level-8.json`: `4750680750ec09697221396946580940172a81a1be3964d8ff6f94bb7c25ce3c`
- `hardware-canonical-vertex-max-precision-level-9.json`: `1a2e21d1da08f6e56b2645503dbef75aa326f348f91aeed2237dd047340d3f71`
- `hardware-before-canonical-vertex-cost-level-9.json`: `caf811f811f7db27fdc2a8f1d56c9175b30b3002a1e194a8bbf1e69dea4f1c0b`
- `hardware-after-canonical-vertex-cost-level-9.json`: `abce14e680002996fcccb4861a500c1daedb6d6133c93f2f93ef85fc94b71c6b`
- `hardware-canonical-vertex-max-cost-level-9.json`: `a4498de718ff44e01f32921e255cfb1db34ecf29edeb0078fe94a2d772f5d526`
- `hardware-canonical-vertex-uniform-level-8.json`: `2725b8d665fd7f44a4cf8912e5774b686b34b2c6ddd10d7a915f8bcad8ebca41`
- `hardware-canonical-vertex-uniform-level-9.json`: `49c468d9f287aec0e05d89e1698ad5c72c4c1830ce0ba68fae1c5f29f610e082`
- `hardware-canonical-vertex-mixed-level-8.json`: `880d9fb470a80380557f89bdc55765cfca990aa1588333db82f0abd7564debfd`
- `hardware-canonical-vertex-converging-level-8.json`: `c6f310b8586be5ef4c7aed3743cac4594d638fb00c84d0e3d9ef67cd75444667`

- `hardware-canonical-vertex-max-full-level-8.json`: `6cb05a8786a57d47bc99b9e657f0430a9ca8825d25a2d7b1dd218206af8fb0e7`


## Live GPU plate force balance and physical edge tractions (December 6)

Intermediate implementation checkpoint after 546cb82; not feature completion.
The live GPU clock now waits for converged plate torque balance after each
completed movement/aging step. It then publishes angular velocity/load and
clears that step's force observations. CPU force relaxation is removed.
Prescribed flow is a separate input, and diagnostic snapshots read GPU motion.
CPU mantle/fracture selection, outer clock polling and request clamps remain
explicitly outside the final GPU-only contract.

The model/units, primary references and unresolved constitutive approximations
are in GPU_SYSTEMS.md. Contact length now comes from actual shared spherical
edges, including stationary contacts. Normal repulsion comes from the actual
column's integrated lithostatic pressure, replacing the empirical elevation
squared force. Finite viscous slip resistance and spherical basal drag use
physical Couette units. No target pattern or scenario-specific force is added.

Same hardware: Windows Chrome 158, nonfallback RTX 4090/Lovelace, timestamp
queries, driver 610.88. Full L8 before (`hardware-canonical-vertex-max-full`)
**73 pass / 32 fail / 4 info**; after (`hardware-physical-edge-full`)
**74 / 31 / 4**, 131.56 s runner time. Every prior pass is preserved. The ten
scenarios other than collision and planet have bit-identical full verdicts
(including sections, metrics and checks). These are harness timings, not frame
pacing measurements.

| Scenario | Pass | Fail | Info |
|---|---:|---:|---:|
| ridge | 5 | 2 | 0 |
| andes | 9 | 4 | 0 |
| island-arc | 8 | 1 | 0 |
| collision | 11 | 0 | 0 |
| rift | 6 | 3 | 0 |
| margin | 7 | 4 | 1 |
| hotspot | 6 | 2 | 1 |
| transform | 5 | 2 | 1 |
| accretion | 3 | 3 | 0 |
| erosion | 6 | 1 | 1 |
| levels | 3 | 2 | 0 |
| planet | 5 | 7 | 0 |

Collision at 40 Myr uses the original 4000–6000 m height, 300–1500 km width,
55–80 km root, ≤9000 m point-peak and conservation/slowing targets.

| Metric | Before L8 | After L8 | After L9 | Half dt L8 | Half dt L9 |
|---|---:|---:|---:|---:|---:|
| Mean belt height, m | 6108.70 | 5222.89 | 5992.65 | 5257.97 | 5984.98 |
| Belt width, km | 1168.93 | 771.93 | 672.69 | 771.93 | 683.71 |
| Maximum crust, km | 73.80 | 69.40 | 67.91 | 69.69 | 68.37 |
| Point peak, m (rounded judge value) | 6520 | 5360 | 6960 | 5300 | 6630 |
| Closing speed / initial | 10.4% | 17.6% | 16.3% | 17.5% | 16.5% |
| Checks | 10/1 | 11/0 | 11/0 | 11/0 | 11/0 |

Symmetric L8/L9 differences: height 13.73%, width 13.74%, root 2.18%, each
within the existing 15% level-agreement criterion. Half dt means changing
world.maxStepYears' 0.3 factor to 0.15, with all physical coefficients and final
time unchanged. Height changes 0.67%/0.13%, width 0%/1.63%, root 0.42%/0.68%
at L8/L9. The L9 height is close to the upper target; this is measured
agreement, not a claim of convergence at all finer grids.

Planet still has seven failing targets. Its maximum height worsens from
9980 to 32390 m; land falls 23.0→21.7%, mean land rises 1720→1780 m,
continental fraction falls 27.6→27.4%. Mean sea depth improves 5050→4500 m
but still fails. Existing passes remain: bimodality 27.1%, submerged continental
share 21.6%, solid inventory 98.4%, 12 plates, median speed 3.7 cm/yr.
The high peak is an unresolved failure, not hidden by the aggregate pass gain.
Erosion width remains 2.64× and the previously listed shelf, arc, accretion,
transform, hotspot and Andes resolution failures remain unchanged.

Independent evidence using the same live builders:

- Nine layered lithostatic integrals pass; maximum absolute error 2.87e-5 TN/m.
  The separate compensated 70 km Airy case is 7.6473409 TN/m, GPU error
  4.63e-6 TN/m. Rigid uncompensated volcanic support explicitly retains
  reference-depth dependence. Tiny-relief checks use absolute error and do
  not establish high relative accuracy near zero pressure.
- Six physical edge fixtures pass: 32/64/128-segment half-circle quadrature,
  rotated axes, duplicate reversed edges, zero velocity and noncontinental
  exclusion. Net internal torque is exactly zero. Tensor relative error
  ≤5.28e-5; gravity quadrature error declines 4.01e-4→3.48e-5.
- Seven reaction transaction fixtures pass with physical drag coefficients;
  maximum spin/load error 2.40e-7 against independent equations.
- Actual stationary/converging hemisphere fixtures at L8/9 pass with/without
  provenance. All six tensor moments agree with separately sorted,
  double-precision spherical polygon quadrature to 7.19e-7 / 6.56e-7 of
  boundary length. Reset and provenance results are exact; positive
  semidefiniteness, empty contacts and clearing also pass. The obsolete
  nominal-overlap-count trace assertion is replaced by actual geometric
  integration, retaining its 0.002 tolerance. Old assertion failures are kept
  in `hardware-physical-edge-cost-level-9.json`, not reported as passes.
- Actual GPU-driven free plate rotation at L8/9 passes rest-to-motion and
  above-reference-speed cases. Maximum accumulated angle error is 7.22e-9
  rad, relative column error 1.92e-6 and inventory error 7.81e-9; reset repeats.

The geometry fixture's L9 frozen movement batches (64 dispatches) cost
72.2842 / 72.8402 / 72.8279 ms GPU, median 1.1379 ms/dispatch. The earlier
optimized transport baseline median was 1.1298 ms/dispatch; +0.0081 ms
(+0.72%) is within the observed timing spread. This freezes inputs and excludes
interactive rendering, completed force solves, river barriers and host pacing;
it cannot establish the required stutter improvement. No extra movement
binding/pass is added. Force integration adds 6980 B transaction state,
4 B gate, 768 B input flow and 1536 B additional transitional observation.

Rejected force experiments remain reproducible:

| Frozen bundle | L8 collision | L9 collision | Reason not selected |
|---|---|---|---|
| gpu-plate-reactions-live-first | 8/3, height1390m | — | Legacy GRIP1500 fails instantaneous GPU equilibrium. |
| gpu-plate-reactions-no-grip | 10/1, height6260m | — | No viscous shear; height still fails. |
| gpu-plate-reactions-couette | 11/0, height5900m | 9/2, height7710m | Overlap contact is resolution dependent; L9 slowing also fails. |
| gpu-couette-wide | 11/0, height5940m | 10/1, height7260m | Stronger effective resistance does not repair geometry. |
| gpu-couette-strong | 11/0, height5750m | 10/1, height7030m | Same unresolved resolution failure. |
| gpu-couette-persistent-contact | height8820m | height12390m | Persisting overlap-based loads alone destabilizes the belt. |
| gpu-couette-edge-contact | height3250m | height3550m | Geometric contact improves agreement; old empirical pressure/drag scale underpredicts height. |

The selected `gpu-physical-edge-forces` / `gpu-physical-edge-fixtures` bundles
use shared edges, physical pressure units and spherical basal drag. Source maps
freeze the implementations; `gpu-physical-edge-half-step` changes only dt.
`gpu-physical-edge-geometry` adds the independent live polygon fixture. Harness
calls: `runScenarios(8, [], label)`, `runScenarios(9, ["collision"], label)`,
`runLithostaticForceCheck(label)`, `runBoundaryForcesCheck(label)`,
`runPlateReactionsCheck(label)`, `runLiveReactionsCheck(level, label)` and
`runLiveContactsCheck(level, label)`. All raw JSON/source maps and the exhaustive
L0–9 geometric bound scan are in the task evidence directory. SHA-256:

| Evidence | SHA-256 |
|---|---|
| `hardware-physical-edge-full-level-8.json` | `81b719c672fbc4ffa2fccbe13fc2fb7f64ad6e66bf2b38b31a9ce27c6d7ab9e7` |
| `hardware-physical-edge-forces-level-9.json` | `80d574a2d9e1362a2b626a9dcb9b225eec2351666c414ae688260cf290f5fd8a` |
| `hardware-physical-edge-half-step-level-8.json` | `46535d86163d1af2a478b37883248b9fe5130bb7e1b8642ba447640b4934e1b9` |
| `hardware-physical-edge-half-step-level-9.json` | `7918deb385efb27ef7995111f5774fa0eabde54a54f226d942efefc906b44017` |
| `hardware-physical-lithostatic-force-level-0.json` | `b729f7116bf94f2bc8f325ac923c7611548274f5b53366dd0152484db60e4333` |
| `hardware-physical-boundary-forces-level-0.json` | `78e3ea85130b8e522d0cdd1d43056ca774312ad502f614b966366a60ae3f0ab4` |
| `hardware-physical-edge-geometry-level-8.json` | `0991c97c3a27069b627cd073ee63d16025753b1238979d5d09aeac516ee75894` |
| `hardware-physical-edge-geometry-level-9.json` | `3380713ea27964f7e7035c5eda4100686f4e00ee7e01d9f447e319b7166388e5` |
| `hardware-physical-edge-reactions-level-0.json` | `e0df90938a1e03559b183200a7e6baabe09bc9f2f504ead48d8839c7f48720d2` |
| `hardware-physical-edge-live-reactions-level-8.json` | `239c52727d4cae75c574cdaeb46afd809d266fe87da23104beb3624548101fd8` |
| `hardware-physical-edge-live-reactions-level-9.json` | `6fbe205499f67aabcd5089104ca6893fec9e8373cdb4139e583da8d4a2e8a3a7` |

Final force-checkpoint preservation: 24 scheduler, five public-clock and five
64-bit contact fixtures pass. The coupled reaction/clock fixture initially
retained the old unit basal drag in its independent two-plate formula; applying
the model’s spherical 2/3 projection fixes that reference, with the original
1e-8 angular-error tolerance unchanged. Both cases now pass (maximum error
1.0651332871258745e-09 rad). The rejected stale-reference run is preserved as
`hardware-physical-edge-final-composition-level-0.json`. Corrected evidence
`hardware-physical-edge-final-reference-composition-level-0.json`, SHA-256 `f64f15049869f77cec5904c1c6b4677e2be26ed9aec63e2e7f1a3bd73582fd2b`. Docs typecheck and focused lint pass.


## Spherical Stokes background and GPU plate-flow projection (isolated)

The new `mantleFlow` behavior and `plateFlow` system are not connected to the
runtime yet. Existing scenario physics is unchanged from 37b63a6. Their model,
units and omitted feedback/thermal evolution are recorded in GPU_SYSTEMS.md.
Same RTX 4090 hardware, Chrome 158 nonfallback adapter.

All five flow-equation groups pass: four slip/no-slip boundary combinations
and independent physical parameter/rotation checks. Maximum normalized momentum
residual 5.099e-4, divergence 1.011e-4, impermeability error 5.119e-7,
slip-condition error 7.871e-4 and scaling error 3.461e-6. The initial second-order
Cartesian derivative diagnostic overestimated divergence near the no-slip inner
boundary (0.00691 at h/R=0.01, 0.00174 at 0.005). Fourth-order differences of the
same GPU values resolve that truncation error; the 0.003 gate is unchanged.
The initial diagnostic is retained as `hardware-mantle-flow-level-0.json`.

Projection uses 48 allocated plate slots, four quarter-sphere owners and the
same actual Stokes builder. Synthetic 513-cell inputs cross signed 32-bit sum
limits, exercise partial workgroups and include a tiny negative component.
Maximum angular error 8.38e-13 rad/Myr; empty slots clear exactly. Invalid input
preserves all previous flow and sets failure; resets repeat bit-for-bit.

| Projection | L8 | L9 |
|---|---:|---:|
| Error against independent discrete integral, rad/Myr | 1.18e-10 | 1.87e-10 |
| Error against continuum quarter-sphere integral | 0.7834% | 0.3912% |
| 32 projections, warm GPU milliseconds | 2.4320 / 2.4381 / 2.4330 | 5.8737 / 5.8593 / 5.8819 |
| Median per projection, GPU milliseconds | 0.0760 | 0.1836 |
| Persistent projection bytes (output owned by caller) | 1540 | 1540 |

Three passes per projection: reset, workgroup accumulation, publication.
The L9 test evaluates the field at all 1,048,578 canonical cells. This is an
isolated cost; it excludes rendering, force equilibrium, rivers and host pacing.

Rejected intermediate bundles are retained. `gpu-plate-flow` emitted a void
atomic store as a value; `gpu-plate-flow-store` attempted round on an unsigned
weight. Explicit statement/value types fix both. `gpu-plate-flow-weight` lost
atomic load return values passed through a helper, producing zero torque;
explicit local captures in `gpu-plate-flow-load` fix that. Its remaining
8.33e-7/4.65e-7 rad/Myr discrepancy was a diagnostic domain mismatch: CPU and
GPU independently assigned owners using signs of almost-zero coordinates.
`gpu-plate-flow-48` supplies one common ownership field, as the actual runtime
will, retaining the original 1e-7 angular-error and 2% continuum gates.
No coefficient, pressure law or physical target changed to accommodate these
failures. Typecheck and focused five-file lint pass.

Reproduce from frozen bundles `gpu-mantle-flow-cartesian` and
`gpu-plate-flow-48` with `runMantleFlowCheck(label)` and
`runPlateFlowCheck(level, label)`. Source maps and raw output are in the task
evidence directory. SHA-256:

| Evidence | SHA-256 |
|---|---|
| `hardware-mantle-flow-cartesian-level-0.json` | `6cf552e6137faaaaba63e0c367e2297afd46affd0ac48c952436145f64019ed4` |
| `hardware-plate-flow-48-level-8.json` | `3053fcd42637e7772bc35e547a0cd797e955e121bb150a1f96ffe7134c90674c` |
| `hardware-plate-flow-48-level-9.json` | `e1199d1bf87775cc9264cacbb8b438aa184ca14c29d3e9e6a6e0e9c8dddd00c2` |


## Live GPU mantle candidate: preservation regression remains open

Same RTX 4090 / Chrome 158 hardware as the preceding checkpoint. Frozen bundles
`gpu-mantle-live` (full suite) and `gpu-mantle-live-fixtures` (composition).
Reproduce with `runScenarios(8, [], label)` and `runLiveMantleCheck(level, label)`.
The candidate replaces stochastic CPU target shifts with the shared Stokes flow
and three-pass GPU projection. Indirect phase gating adds 36 B to the 1540 B
projection; no movement binding is added. The physical background assumptions
and omitted coupling are specified in GPU_SYSTEMS.

All 15 live composition assertions pass at each of L8/9. Initial projection,
changed buoyancy and force publication agree with independent double-precision
surface quadrature within 2.992e-10 / 2.496e-10 rad/Myr. Motion equals the projected
flow exactly in these free-plate cases. Invalid buoyancy is inert when either
forcing flag is off. A poisoned CPU flow mirror cannot overwrite GPU flow.
Invalid active forcing leaves prior flow/spin/load unchanged, stops after the
already completed physical step and retains exactly half of the pending request;
extra submitted work is inert. Reset repeats all observations bit-for-bit.
Typecheck and focused lint pass; no pipeline exceeds eight storage bindings.

Full L8 changes **74 pass / 31 fail / 4 info → 73 / 32 / 4**. All checks and
reported values in the eleven isolated feature scenarios are bit-identical.
Collision remains 11/0. The whole planet changes as follows:

| Planet quantity | Before | Mantle candidate |
|---|---:|---:|
| Land | 21.7% | 22.8% |
| Continental area | 27.4% | 25.8% |
| Bimodal valley/peak ratio | 27.1% | 19.3% |
| Mean land elevation | 1780 m | 2230 m |
| Land above 3000 m | 18.1% | 29.6% |
| Maximum elevation | 32390 m | 26750 m |
| Mean ocean depth | 4500 m | 4970 m |
| Ocean shallower than 200 m | 0.7% | 0.5% |
| Drowned continental fraction | 21.6% (pass) | 12.0% (fail) |
| Solid rock retained | 98.4% | 98.7% |
| Plates | 12 | 10 |
| Median plate speed | 3.7 cm/yr | 3.5 cm/yr |

The drowned-margin regression prevents accepting this integration. Neither its
15–35% gate nor any other target is relaxed. The old CPU fracture rule remains
in this candidate; replacing it and diagnosing the planetary margins are open.
These composition checks do not establish interactive L9 pacing or completion.

| Evidence | SHA-256 |
|---|---|
| `hardware-mantle-live-full-level-8.json` | `7b89a7db548ad942723741b84fb856eb7390d4556fca5f5657c04fd1a75e1ca6` |
| `hardware-mantle-live-fixtures-level-8.json` | `5e04af33b661d1a8018e342b4073361e352363345c11eaaa63deea73a1519d79` |
| `hardware-mantle-live-fixtures-level-9.json` | `b4943ebb576ed77fadb10e0b737fc14be537e69881c62b2fe77fa463df62141a` |


## Isolated GPU stress / rheology checkpoint

Same RTX 4090 hardware; current live scenario physics is unchanged from the
mantle candidate above. Three new physical builders are described with their
assumptions in GPU_SYSTEMS. No claim of live fracture or resolved planetary
margin regression is made.

Stress reduction: four fixture groups pass at L8/9. Six manufactured traction
fields cover extension, compression, shear, antisymmetric loading, uniform
translation force and coordinate rotation. The free-edge strip analytic
mean is `k L²/3`; midpoint quadrature differs by `1/33²`, reproduced within
2e-6. Maximum discrete stress error is 4.20e-7 relative; principal-direction
error 5.93e-8. Invalid input retains the previous output, and both repeats are
bit-identical. All 44 unused spherical slots clear exactly.

| Spherical traction moments | L8 | L9 |
|---|---:|---:|
| Independent covariance/eigen error | 1.915e-7 | 8.051e-8 |
| Warm GPU milliseconds, 32 reductions | 6.7533 / 6.7338 / 6.7287 | 20.6531 / 20.6551 / 20.6746 |
| Median milliseconds per reduction | 0.210432 | 0.645472 |
| Persistent reduction state | 4996 B | 4996 B |

Three passes, two storage bindings per test pipeline. The caller owns output
storage. The continuum identity is exact for the stated flat equilibrium;
these spherical tests verify numerical quadrature only, not a curved-shell
stress solution or complete live force assembly.

Rheology: 120 loads/history/duration combinations, each with and without
weakening, are checked against independent 32768-step RK4 integration of the
original overstress ODE. Strong/weak reference cohesion is 20/5 MPa, friction
30/7.5 degrees, weakening interval 0.5–1.5, ductile viscosity 1e23 Pa s and
plastic damper viscosity 1e21 Pa s. These are test inputs, not tuned live
fracture parameters. Stress-resultant/thickness scaling is exact; compression
and extension dissipate nonnegative work and preserve volume strain.

The first version lost sub-ulp plastic increments when calculating new-minus-old
strain, causing up to 52.48% relative work error. The preserved failing raw file
is `hardware-membrane-rheology-level-0.json`. Accumulating the increment directly
and storing history as a compensated float pair fixes the same checks:
maximum relative work error 2.588e-6, independent strain error 1.180e-6,
one-versus-32-substep error 1.292e-5 and trace error 1.021e-7. Exact repeat,
zero-duration and unit scaling pass. Tolerances remain 2e-5 strain/subdivision,
2e-6 trace and 2e-4 work. The rheology builder adds no state or dispatch itself.
Typecheck and focused five-file lint pass.

Reproduce selected checks from frozen `gpu-membrane-rheology` (stress, whose
only subsequent edits were unrelated rheology/type/lint fixes) and
`gpu-membrane-rheology-paired` (rheology), using
`runPlateStressCheck(level,label)` and `runMembraneRheologyCheck(label)`.
Initial stress output and the later typed fixture have identical physical
results. Source maps and raw results are in the task evidence directory.

| Evidence | SHA-256 |
|---|---|
| `hardware-plate-stress-level-8.json` | `e3d6ef0f314004ba90c2977847dd965da273a0ee5c400e04b539ac8cf0d6420a` |
| `hardware-plate-stress-level-9.json` | `338b04fb5b23cda001cb3adc046f0ccff3205c5a74caa860a49456199f34b297` |
| `hardware-plate-stress-types-level-8.json` | `209878ca156a42e3d955d1028526246fd374115779a29caaa761b9b17492ab10` |
| `hardware-plate-stress-types-level-9.json` | `0f4e0b0fbb37ca9d423e8a169f19dff1c4d159ae99dbd6ab821000495dc852cd` |
| `hardware-membrane-rheology-level-0.json` | `a5cfbcc506ab8358aa3652f2f1e8de21bd08c09d4a8d8c4d8bfdad49632c688e` |
| `hardware-membrane-rheology-paired-level-0.json` | `0d835fe159132bdf8b7ed31aea8126dcee1287e64f9e07d522c053265345e149` |


## Point-force stress moments, isolated

Frozen `gpu-boundary-stress-unsigned`, `runBoundaryStressCheck(label)`, same RTX
4090. Five groups pass: signed wide force/moment accumulation, exact radius and
area scaling, invalid-force publication rejection, shared-counter isolation and
balanced tensile/compressive force dipoles with zero torque. Maximum relative
stress error 1.083e-7. All resets repeat exactly; 44 unused plate outputs clear.
The state range is 3460 B, including the failure word. It can be embedded in an
existing uint counter buffer, but no live physics uses it yet.

For 128 repetitions of reset + 257 point additions + diagnostic publication,
GPU samples are 6.380544 / 6.362112 / 6.348800 ms (median 0.049704 ms/repetition).
The initial equivalent-bitwise implementation also passed; final unsigned
ones-complement arithmetic satisfies the published Three typings. Typecheck and
three-file lint pass. Actual movement overhead still needs measurement after
integration. Neither this observer nor the preceding stress/rheology components
resolve the current planetary margin regression or establish a fracture law.

| Evidence | SHA-256 |
|---|---|
| `hardware-boundary-stress-level-0.json` | `11468b9b010564636b6ff1ff7719d94c907486bb3b218664cee7d26995e6e2bb` |
| `hardware-boundary-stress-unsigned-level-0.json` | `71ccb2747e0f36b676418ca49c8d0d316e04284dd86ad63e42df52a24b3531ed` |


## Closed-face pressure torque correction (acceptance still open)

A constant pressure on a closed irregular plate must produce zero torque. The
old center-to-center normal is not the normal of the barycentric dual face.
For a spherical face, the exact integrated normal-pressure torque is proportional
to its start vertex minus its end vertex. Quantizing each vertex potential before
differencing additionally makes constant pressure telescope exactly, including
seams and triple junctions. Opposite plates receive exactly opposite integers.
This changes no pressure magnitude, continental-contact condition or threshold,
and adds no storage or pass.

Same RTX 4090; `runPressureClosureCheck(level,label)` assigns three irregular
closed plates uniform 40 km, 70 km or ocean columns and uses the actual movement
builder at zero velocity. Before, maximum absolute raw plate-torque component is
29596 at L8 and 29250 at L9 (FORCE_SCALE=4096). After, every component is exactly
zero for all three columns and both resolutions, with exact reset/repeat.
Existing six contact-force fixtures pass (maximum torque error 3.60e-7 relative).
Both live L9 free-plate/clock cases pass, including conservation and repeatability.

After 128 fixed warmup movements, three 32-move L9 GPU samples are
41.453568 / 41.478144 / 39.037952 ms before and
41.082880 / 41.398272 / 39.172096 ms after. Median per move is
1.295424 / 1.283840 ms; the difference is within device timing spread. These are
frozen-state movement costs, not interactive pacing. Initial samples without that
warmup included a large clock/cache ramp and are not steady-state comparisons.

Full L8 preserves every previous passing check: **73 pass / 32 fail / 4 info**.
Collision remains 11/0. Planet maximum elevation changes 26750 to 19110 m, still
well above target; drowned continental fraction 12.0 to 11.4% remains below target.
**L9 collision now fails belt height**; it was already near the upper limit before.
The 6000 m gate is unchanged and this regression prevents final acceptance.

| Collision metric | L8 | L9 | L8 half dt | L9 half dt |
|---|---:|---:|---:|---:|
| Belt height (m) | 5215.0154 | 6004.3324 | 5245.4572 | 6040.8112 |
| Belt width (km) | 771.9319 | 672.6854 | 771.9319 | 683.7130 |
| Thickest crust (km) | 69.3508 | 68.2151 | 69.6178 | 68.4274 |
| Checks pass/fail | 11/0 | 10/1 | 11/0 | 10/1 |

The isolated all-edge signed-pressure experiment is rejected: it changes L8
collision to 9/2 (7640 m belt, 85 km root) and planet peak to 29510 m. The ocean
model uses GDH1 thermal subsidence with implicit basement, whereas a zero-C input
to the current pressure-column helper represents mantle up to that floor. Those
are not a consistent ocean density column. Applying that helper to all ocean
edges would introduce an unsupported force model. The retained continental law
is a reduced repulsive-contact approximation relative to a 35 km continent, not
a complete, pressure-gauge-independent global gravitational-energy model.
Future stress assembly must describe that limitation and include every force
actually used by this reduced model. No failed physical gate is waived.

Reproduce from `gpu-pressure-closure` (full/target/freeplate),
`gpu-pressure-vertex-half` (half-dt collision), `gpu-pressure-vertex-forces`
(existing forces), and `gpu-pressure-closure-before-warm` /
`gpu-pressure-closure-warm` (timed closure). Frozen bundles, source maps and raw
measurements remain in the task evidence directory. Typecheck and focused lint
pass. GPU fracture/deformation, bounded scheduling, physical target mismatches
and final interactive/full-suite gates remain open.

| Evidence | SHA-256 |
|---|---|
| `hardware-pressure-closure-before-level-8.json` | `29f581fe76b16b07f9093996015d7c5575ff1ea5c2cc2e318f0ea6784a8e72e8` |
| `hardware-pressure-closure-before-level-9.json` | `adebc88ea870904c090d789b124714b64ff24f3a55720f8b30ec609ee630df96` |
| `hardware-pressure-closure-level-8.json` | `f8e8fd0e8a5263c721267a76641b8f1024cafb19a3dd85a36e13da957cdef7a2` |
| `hardware-pressure-closure-level-9.json` | `8c2641817bc9b7e33eb6c1763ece16b9a351c7839337d241164da347bc2a1a6f` |
| `hardware-pressure-closure-before-warm-level-9.json` | `c44912c5123c6845f79e349d245fa3463700c95278df96c1e4adcc9dc60c8234` |
| `hardware-pressure-closure-warm-level-9.json` | `2bfa6c5945dadacc538c14adee72c166ce99a26bb29661caaee3540886dadf6a` |
| `hardware-pressure-vertex-forces-level-0.json` | `b20a5f775fb909b4fdcd233648990d99bccbc9b1bde6f5bc2fa939da3e2a9eb6` |
| `hardware-pressure-closure-freeplate-level-9.json` | `3db1d9d9ab6b62a88fa84638377b7dc40a155b8438f41cc02357d50d31e65e3c` |
| `hardware-pressure-closure-full-level-8.json` | `d4f3e479af105e113a36a618a19a4da747c646d7c0f548c46f74621dc7973637` |
| `hardware-pressure-closure-target-level-9.json` | `309bf9618216147b2cd9a9d98dd0c876c25b03d5c1093f8db933170fc752bf30` |
| `hardware-pressure-vertex-half-level-8.json` | `c232b10012af1ccd9ebed091003f98e1bcc25dac4accdde6ebd4bf018c60df31` |
| `hardware-pressure-vertex-half-level-9.json` | `31f7cc49216c14b8be5c1aefbea6c0fa95d8190593e0ea266dd07b4793078edb` |
| `hardware-signed-pressure-target-level-8.json` | `caf8914b4a1c92f6a404d62f86ebf88d71799ad79952f461f48cf3f3e0168e58` |


## Isolated GPU ownership split

`plateSplit` receives a GPU-selected plane/parent and sequence. It chooses the
first inactive slot, validates all affected coordinates and counts both sides
before publishing anything. Empty cuts and exhaustion complete without mutation;
invalid geometry fails without a partial daughter. A successful cut copies the
parent pose/motion and changes ownership only. It introduces no velocity impulse,
noise displacement, target-shaped crust or readback-dependent decision.

The component deliberately does not decide whether/where the physical model
fractures. Stress/rheology integration and conservative pre-break deformation
are still open. Live simulations still use the old CPU fracture bridge.

Same RTX 4090, frozen `gpu-plate-split-lifecycle`, `runPlateSplitCheck(level,label)`:
13 groups pass at both L8 and L9. Tests include sequence zero, repeated/next
requests, first-free-slot reuse, exact parent inheritance, scaled/oblique planes,
empty cut, capacity exhaustion, ineligible/inactive parent, disabled requests,
invalid normals and nonfinite geometry. The full canonical spherical grid checks
every bit of position, rock columns and passive metadata, including folded seams.
Only the expected owner words change. Reset repeats all output and control words.

The transaction owns 64 B and uses at most four storage bindings in these tests.
For 32 cycles of **GPU fixture restoration + controller reset + complete split**,
L8 GPU samples are 14.251008 / 10.880000 / 10.877952 ms; L9 samples are
11.860992 / 11.858944 / 11.853824 ms. Median per cycle is 0.340000 / 0.370592 ms.
These include restoration of three vec4 cell records and do not establish live
fracture/frame cost. Typecheck and focused two-file lint pass. No live physics
changed, so the latest full feature results remain the pressure-face checkpoint.

| Evidence | SHA-256 |
|---|---|
| `hardware-plate-split-lifecycle-level-8.json` | `ed7cddb69176cc19bdf7bff68cf9ed69732e53df35b85fc86ced3c9f31ac1512` |
| `hardware-plate-split-lifecycle-level-9.json` | `ef387ab21c203edcfd55dca9c63273fbe8636889d38f409548052ea7204e41ac` |


## Shape-dependent basal resistance, live checkpoint

The scalar `(2/3) weighted area` resistance assumes isotropic plate geometry.
`plateFlow` now optionally sums the complete `I-r*r^T` tensor on GPU, and the
live force transaction freezes/solves that matrix. The driving Stokes torque
and finite viscous boundary law are unchanged. Prescribed rigid basal flow is
multiplied by the same matrix, retaining free-plate equilibrium. The matrix is
validated as finite, symmetric and positive definite before any motion publishes;
there is no artificial diagonal resistance. Original residual tolerance is still
1e-6. Existing scalar consumers retain their former calculation.

Finite cell area matters for small plates. For an equal-area spherical cap,
`q=solidAngle/(2 pi)` and `<cos²(theta)>=1-q+q²/3`. Its angular resistance has
finite axial value `q-q²/3`. A cross-product expression avoids subtracting
nearly equal float values. Equal-area cap geometry is an approximation to each
hexagon, distinct from adding a numerical damping constant. The background
mantle and continent coupling remain prescribed reduced models.

Same RTX 4090. Fourteen torque-system groups pass independent dense elimination,
including anisotropic matrices, strongly coupled plates, small axial resistance,
zero force and invalid/singular/asymmetric inputs. Maximum original residual
9.851e-7; all seven previous groups retain their checks. Seven new geometric
projection groups pass at L8/9: independent 256×256 cap-area quadrature, coordinate
rotation, large weighted terms, invalid publication, canonical seams and weighted
spherical sums. Maximum tensor error is 8.98e-8 relative; the L9 one-cell axial
error is 5.49e-6 relative. Reset/repetition is exact and empty slots clear.

The isolated tensor projection owns 3844 B. For 32 warmed spherical reductions,
GPU samples are 6.161408 / 6.162432 / 6.169600 ms at L8 and
19.302400 / 19.316736 / 19.340288 ms at L9; median 0.192576 / 0.603648 ms per
reduction. The fixture uses stored positions/drive, so these are not timings of
the live Stokes-field evaluation or interactive frames. The live adapter grows
by 4608 B and the force transaction by 2304 B, 6912 B total. All tested live
pipelines remain within eight storage bindings.

Fifteen live composition checks pass at L8/9, including changed buoyancy,
disabled gates, exact reset, protected GPU output and failed publication/backlog.
The angular-motion reference now independently solves the actual 3×3 spherical
Couette balance; equating equivalent scalar flow with angular motion would be
incorrect after this model change. Initial/reversed maximum motion error is
7.48e-10 at L8 and 8.90e-10 rad/Myr at L9, below the unchanged 1e-7 gate.
Both free-plate/transport clock cases pass at both levels.

Full L8 is **73 pass / 32 fail / 4 info**, with every prior pass preserved.
Collision is 11/0 at L8/9 and both half-timestep runs, restoring the preceding
L9 height regression. The upper height gate remains 6000 m.

| Collision metric | L8 | L9 | L8 half dt | L9 half dt |
|---|---:|---:|---:|---:|
| Belt height (m) | 5202.5772 | 5956.7708 | 5228.6238 | 5988.6110 |
| Belt width (km) | 749.8767 | 672.6854 | 771.9319 | 672.6854 |
| Thickest crust (km) | 69.2362 | 67.9798 | 69.4833 | 68.2913 |

Symmetric L8/9 differences are 13.517% height, 10.852% width and 1.832% root.
Half-dt changes are 0.500/0.534% height, 2.899/0% width and 0.357/0.458% root
for L8/L9. L9 height remains close to the limit; this is not a claim of fine
convergence. The additional L9 quarter-step witness also passes all eleven checks: height
5909.2185 m, width661.6578 km and root68.6846 km. Its nonmonotone height change
confirms that the half-step result alone is not a fine-convergence claim.

Planet maximum height improves 19110→15510 m but remains far above 9500 m;
drowned margins improve 11.4→12.6% but remain below 15%. Mean land elevation
2120 m, highland fraction 27.1%, ocean depth 4750 m, shallow sea 0.6%, land
23.0% and continental area 25.9% also fail their unchanged gates. Rock98.8%,
ten plates, speed5.8cm/yr and bimodality23.5% pass. The mantle candidate remains
unaccepted for final publication because the earlier drowned-margin pass is
still lost.

The full-suite elapsed sum rises 131.1992→201.7791 s. Most of that is the planet:
52.87→120.22 s with 3453→6304 physical steps. Shape-dependent torque allows
faster angular rotation of small plates, which triggers the current conservative
global angular-speed dt bound. Collision elapsed is 8.96→10.53 s at the same 649
steps. These are scenario runtimes, not frame times. Faster conservative surface
bounds and bounded interactive scheduling remain required; the cost is not hidden
by discarding requested time or loosening physical checks.

Reproduce `gpu-basal-tensor` with `runPlateTorqueCheck`, `gpu-basal-resistance`
with `runBasalResistanceCheck`/`runPlateFlowCheck`, and
`gpu-basal-live-reference` with live mantle/freeplate checks and the full suite.
`gpu-basal-live-half` changes only maximum physical dt by 1/2. Raw source maps
and measurements are in the task evidence directory. Typecheck and focused
nine-file lint pass. Stress/deformation and physical rupture, CPU bridge removal,
bounded scheduling, unresolved physical targets and final validation remain open.

| Evidence | SHA-256 |
|---|---|
| `hardware-basal-tensor-level-0.json` | `7f6110c5e80793930879cac331e9169f188434a1b7f8dad3e67747442dca51cc` |
| `hardware-basal-resistance-level-8.json` | `651fad88c576e59870fdafde8ad2d8a2af46b10805c6a8d74e1d7161f2c0ad14` |
| `hardware-basal-resistance-level-9.json` | `d4bf497b80836f8b727d830beefa1c399b6ed7dac8f4a9d01cd89f50484b4d3b` |
| `hardware-basal-scalar-preservation-level-8.json` | `0030546a33de3c95f136e1db362f2695da541ffe1b9937881f439fbabba9cd59` |
| `hardware-basal-scalar-preservation-level-9.json` | `af539c87a861c4193919163aadeac12e4f151018841b9630f98ddf26eaaafb0b` |
| `hardware-basal-live-reference-level-8.json` | `317476f6d88620e9d18f89817b9a464d72a5cae32c84d2c0339bbad8fad3bf3e` |
| `hardware-basal-live-reference-level-9.json` | `143d313659c18bebc9b7b7dceb112df0ad670b423027363a44ee2dfb88ca5e65` |
| `hardware-basal-live-freeplate-level-8.json` | `cc01a741573546925417960b65a65204b99b891854e48848fe84af92355ea589` |
| `hardware-basal-live-freeplate-level-9.json` | `b7356ffe30f543b48e57f9031bfb8e5d66d5165d51dfc37afe638ba9dc4c1be7` |
| `hardware-basal-live-full-level-8.json` | `8914a307c3181330c9987c52a8df83385e229bc626c7538d41c9226517a3ada8` |
| `hardware-basal-live-collision-level-9.json` | `a194f04da77ef23299860d4118a359766c974622c6c9ca38f9f5e74ddc9b55c5` |
| `hardware-basal-live-half-level-8.json` | `4725eed67cad44e320f2325fc8885f83fdf698b99c6192a425c6bd4af4eef8a4` |
| `hardware-basal-live-half-level-9.json` | `2152aebef227c1b036299ec90dd61d33df31d10e88715d79ff9f81d232a97f02` |

Additional frozen `gpu-basal-live-quarter` evidence: `hardware-basal-live-quarter-level-9.json` SHA-256
`43e034139f4c9ae11b2b217af70b9429e10718b010b1c2804e0431fe6c06185b`. Only maximum dt changes to 1/4.


## GPU occupied-surface speed bound

The preceding shape-dependent drag permits a compact plate to rotate quickly
about its own center without large local surface velocity. Bounding all motion
by global `|omega|` then makes dt unnecessarily small. `surfaceSpeed` now reduces
`min(|omega|, |omega × center| + |omega| radius)` over occupied cells. The radius
bounds both transport face vertices and representative parcels. The maximum
neighbor chord is computed once on GPU, with a conservative global fallback when
the local cap is not geodesically convex. A small active-plate scan bypasses dense
work when the existing reference-rate step is already safe. Ownership and motion
remain GPU inputs; no observation chooses dt or reduction work.

The two finite nonnegative maximum reductions and controller add 80 B. Eleven
fixture groups pass on the same RTX 4090 at both L8/9: independent geometry and
speed references, axial/oblique compact plates, whole sphere, stationary and slow
paths, reset/repetition/new sequences, signed-zero and partial workgroups,
invalid input, and actual live movement. The maximum CPU/GPU bound discrepancy
is 2.83e-8 rad/Myr. A .5 rad/Myr compact plate has bounds .09039867 / .08786555
at L8/9; whole-sphere ownership retains .5. Live .1 Myr transport takes 9/17
physical steps versus 49/97 with the old bound, keeps every column nonnegative,
and has inventory errors 3.12e-9 / 4.86e-9. Injecting nonfinite spin stops before
motion, preserves every material bit and the previous published bound, and keeps
the additional .05 Myr pending. Repeated failed work is inert.

For 32 warmed reset+bound cycles, L9 GPU samples are 2.814976 / 2.808832 /
2.803712 ms on the slow path and 3.008512 / 3.011584 / 3.014656 ms on the compact
fast path: medians .087776 / .094112 ms per cycle. L8 samples in the same queued
run are 20.743168 / 20.537344 / 20.550656 and 21.773312 / 21.764096 / 21.706752 ms.
These large between-run differences prevent inferring a resolution speedup;
within-run samples and raw timestamps are retained. Timing includes the fixture
reset and whole command array, despite the final-pass group label. It does not
measure interactive rendering, cold compilation, or complete physical-step cost.
All tested live pipelines still use at most eight storage bindings.

The first full L8 surface-bound suite preserves **73 pass / 32 fail / 4 info**;
L9 collision remains 11/0. Planet steps fall 6304→5042 and full-suite elapsed sum
201.7791→195.2704 s, but maximum planet height worsens 15510→35250 m. Drowned
margins remain failing at13.3%; mean land2030m, highland24.9%, ocean4740m,
shallow sea0.6%, land22.9% and continental area26.2% also fail. The new numerical
trajectory and remaining CPU call-based fracture mean this is not a physical
convergence claim. The old endpoint is199.9999999972Myr with199 river events;
the new endpoint is200Myr with200 events. The public request/runner endpoint
handling needs correction before final comparisons.

The additional slow-path gate preserves every full-suite verdict exactly, with
73/32/4 in195.9412s (planet108.6271s,5042steps). L9 collision is11/0: height
5956.7708m, width672.6854km and root67.9798km, identical to the preceding
shape-dependent-drag head. The collision
quarter-step witness above also passes all eleven checks. No feature target,
conservation gate or iteration tolerance was relaxed. Physical fracture,
readback-dependent outer scheduling, final interactive pacing and all outstanding
feature mismatches remain open.

Reproduce frozen `gpu-surface-speed-gated` with `runSurfaceSpeedCheck(8/9)`,
`runScenarios(8, [])`, and `runScenarios(9, ["collision"])` in the task harness.
The ungated comparison uses `gpu-surface-speed-live`; the added invalid-live
fixture uses `gpu-surface-speed-failure`. Typecheck and focused lint pass.

| Surface-bound evidence | SHA-256 |
|---|---|
| `hardware-surface-speed-failure-level-8.json` | `b4f7a632a59f1a28b76f3d8a4972b4e29f60a11faa09436218db414e09c118a9` |
| `hardware-surface-speed-failure-level-9.json` | `1c78a7212f7211535279da6209821f9bd2ad19da8d5738cfa40af84bba8307d7` |
| `hardware-surface-speed-full-level-8.json` | `13d2e1e27abdee2b2625831e112ebb0557d776a537ab3b3af5fb9469976bdd3d` |
| `hardware-surface-speed-collision-level-9.json` | `15b743ee65b0ae64b6aeb79a3ceab286a9529323e59eaadf9c123b0154b2d666` |
| `hardware-surface-speed-gated-level-8.json` | `2b8a12c707790cff4dcc10869fd60f203bab1c0efea0b32883df2b28ec539a04` |
| `hardware-surface-speed-gated-level-9.json` | `61af6dde3dd3d1e5abbbae8a8000110c022e26696a66da86175c9535710d29bd` |
| `hardware-surface-speed-gated-full-level-8.json` | `88159f41bff893b1febc92b8ed72722e92cf2689ee04721c43b1868324647a62` |
| `hardware-surface-speed-gated-collision-level-9.json` | `fa27cf2ef5f25dcd9782fb5cd69010276fb627a0a1aedb150ef399f78284b080` |
| `harness-gpu-surface-speed-gated.js.map` | `458d3d21eb3d40f39c973063b5c354ed41a3bcd5e48a4ccf208b5724a0a496c3` |


## Compensated requests and retained absolute endpoints

The surface-bound comparison exposed an endpoint defect: a nominal200Myr run
could stop a few billionths of a Myr below200, omitting its last river event. Isolated
fixtures reproduce another symptom: after a2^-30Myr first step, the old
controller leaves pending time at-9.313225746e-10Myr. At an integer endpoint
that also violates requested-time accounting; at a nonbinary endpoint it
overshoots elapsed time. All24 older scheduler cases still pass, showing why
the new exact-endpoint cases are necessary.

Requests now preserve high/low float components. The GPU compares normalized
pairs, commits the exact remaining interval at a request endpoint and subtracts
the compensated gap at river endpoints. Physical kernels retain float32 dt;
material is never altered to repair clock accounting. An absolute diagnostic
request additionally retains its accepted endpoint verbatim alongside the frozen started-step interval/endpoint in32B of GPU state.
Without that record, repeated pair subtraction/readdition still produced
30.000000000000057 and25.00000000000003Myr in the transform/accretion runs.
The retained endpoint fixes those cases without an epsilon-based early river.
No per-step pass is added; the standalone controller grows124→156B.

An intermediate endpoint candidate incorrectly committed new queued time when
requests arrived during the final step's unfinished exchanges. Six new private/
shared cases reproduce skipped motion or a lost river in that candidate. The
started interval and endpoint are now frozen at begin; finish consumes only that
interval and retains later requests. A separate check extends an active absolute
endpoint with a relative request, and the public runtime resets after GPU work
has already been submitted. These checks exercise the upcoming bounded-submission
path; no incorrect candidate was committed.

`advanceTo` waits through an absolute endpoint and all due GPU barriers. Earlier
requests preserve already queued later work. The feature runner makes its final
request absolute and verifies exact represented time and the due river count.
Relative `advance` remains capped and readback-driven during the CPU fracture
transition; this change does not close that migration gate.

Forty-four isolated cases pass in private/shared-buffer forms, including exact
and nonbinary endpoints, requests immediately below/above a river, extended and
earlier absolute requests during unfinished work, failures, parity and reset.
Eight public-runtime groups pass at L8/9. The six river lifecycle groups, L8 live
river comparison and L9 free-plate/reaction checks also pass. Existing physical gates remain unchanged; new endpoint cases require1e-14Myr
accounting accuracy.

Full L8 with the retained endpoint is **73 pass / 32 fail / 4 info**, preserving
every previous passing check. Every scenario finishes at its specified integer
Myr and has exactly that many river completions. Collision is11/0 at both levels:

| Metric | L8 | L9 |
|---|---:|---:|
| Belt height (m) | 5236.8729 | 5940.8311 |
| Belt width (km) | 771.9319 | 683.7130 |
| Thickest crust (km) | 69.4403 | 67.9593 |

Planet reaches200Myr/200rivers in4210physical steps. Its peak29980m still fails;
land23.3%, continental area26.3%, mean land1970m, highland24.0%, ocean4790m,
shallow sea0.7% and drowned margins12.6% also fail. Rock98.8%,11plates,
median3.0cm/yr and bimodality24.1% pass. Endpoint correction and changed floating
step partitions do not establish physical convergence.

The final full-suite elapsed sum is280.3527s, versus195.9412s for the prior
surface-bound run. The planet accounts for175.7731s versus108.6271s despite fewer physical
steps. These run-level timings include the changed numerical trajectory and
substantial timing variation; the performance regression remains visible and
must be resolved by the final interactive measurement.

A control-only before/after microbenchmark alternates both builders in the same
renderer after128warm batches. Five samples of512batches each have GPU medians
.027538→.030868ms per batch for relative requests and.023802→.028076ms for an
active absolute endpoint. Before/after ranges overlap on the relative
path. Every run has identical exact time, pending time, step and river counts.
The benchmark contains clock phases only, without movement, forces, rivers or
rendering, so it cannot explain or replace full interactive performance.

Reproduce `gpu-clock-precision-before` for the old-controller failure,
`gpu-clock-inflight-frozen` for the final full L8 suite, L9 collision and alternating
controller cost, and `gpu-clock-final-lifecycle` for44scheduler/eight public-clock
groups. The latter adds only fixtures; physical source is identical. The full
run exercises the exact runner endpoint guards on every scenario. Earlier
`gpu-clock-endpoint` and `gpu-clock-endpoint-strict` raws remain as rejected
endpoint-rounding experiments. The retained-endpoint candidate has the same
73/32/4 full verdicts (300.5506s total,192.7224s planet) but fails six subsequently
added in-flight request cases. Typecheck and focused lint pass.

| Endpoint evidence | SHA-256 |
|---|---|
| `hardware-clock-precision-before-level-0.json` | `8079bffcec66ea4d200aa782d39ff842902e79abcbd0191e72f1b02d86fe7153` |
| `hardware-clock-endpoint-retained-schedule-level-0.json` | `94efc26e20d8b9e49dae3d378651312176f3f7417d2bd7ce453cde2fe61b8c88` |
| `hardware-clock-endpoint-retained-live-level-8.json` | `762c6776c68a664d67dd2ab67095abc01fdb78952010cf881787466f7266f4ae` |
| `hardware-clock-endpoint-retained-live-level-9.json` | `c01b3ebb4cec06ed40b4ae73ddd427fead95d8dcf960722e95388792f4c2f319` |
| `hardware-clock-endpoint-river-level-0.json` | `719b95c2fa20b8ce8b756f2dcbf81528bbe517d1ea6ab5abff1ff6505471bf77` |
| `hardware-clock-endpoint-river-live-level-8.json` | `5150c7073f99cf569d23b24cd7ea3bf0612949aff08e8f0405ecf4e7c6fb21cb` |
| `hardware-clock-endpoint-reactions-level-9.json` | `0f15ef7e68cd5d7db72ea4b3a6e0f6fca2f2cfcf984ba9eac238e6dce0912541` |
| `hardware-clock-endpoint-retained-full-level-8.json` | `f2d6a5b23d607ce5cbf6022824d2f1a12025529ad589caa600dbcfa1701ec06c` |
| `hardware-clock-endpoint-retained-collision-level-9.json` | `92b7611a96c0d3069a878d076841b8cd9614a34fb2fd7827999576b692364f35` |
| `hardware-clock-benchmark-before-level-0.json` | `d4aa2c0f78284c9f8323e727153259e6043ec7ffe93def8198ae74cc6cad208d` |
| `hardware-clock-benchmark-after-level-0.json` | `eff274f86afa25f47c98cd5f5f80524931bbfd50e8c4e4d79e0135a098df68de` |
| `hardware-clock-benchmark-comparison-level-0.json` | `cea580cdbc57cbb4943fbbe17f67f00b64faf2355277f81902cf90871d700f2e` |
| `harness-gpu-clock-endpoint-retained.js.map` | `b78433c9436c66a6374e3e4b29faa262be0be5f31b3cd2b2e828ba761ef7539f` |
| `harness-gpu-clock-benchmark-comparison.js.map` | `8a3a16955563746ee4de3bcfabdda78a1cc3e072b8cdbc1bc9b6cd28a64dc24b` |
| `hardware-clock-inflight-before-level-0.json` | `1b24392478e886b5d8666e3ebc6fbd88a2faaa8343886115f6a3087d9069031c` |
| `hardware-clock-inflight-frozen-full-level-8.json` | `02017fca5fe5efc0788fe7665a54ee14b0f469625571442a45079ea686d3cf56` |
| `hardware-clock-inflight-frozen-collision-level-9.json` | `482bf7b8a5222042e429ec7dcdba0fa6f82a62ca210cd5448f843cd3e2ebb931` |
| `hardware-clock-inflight-frozen-benchmark-level-0.json` | `f21110a20a0b3a3eaf2e5860a533493beee347c3f5d10420ea49a083d354d768` |
| `hardware-clock-final-schedule-level-0.json` | `ba94ff0c2d8078c2735804d80569f15c5298cdb40b8c352294ee3a128145b709` |
| `hardware-clock-final-live-level-8.json` | `f0793448d279b59692ad97a509edb4723497a7eadab5f908d55cb1a37bc6055b` |
| `hardware-clock-final-live-level-9.json` | `9b42243414c0636b82d4f9bfce1c8e61bf8a471719c04969b6de3b11a7454c39` |
| `harness-gpu-clock-inflight-frozen.js.map` | `7101065bf3ec5336904b4e90057df771fb44e68f49e589fd868f372c900e8725` |
| `harness-gpu-clock-final-lifecycle.js.map` | `0151783e05aca4e43e12ec07c817aa7fc14ae6f7fd93b0626813fce7acd8ad7f` |


## Isolated curved membrane kinematics

Five hardware groups pass across593 samples using the same spherical velocity/strain
builder intended for deformation. Independent geodesic finite differences have
maximum normalized velocity1.77e-7, strain2.25e-7, divergence3.46e-7 and
dissipation2.85e-6 errors. Rigid rotation and isotropic gauge have exactly zero
strain; coordinate-rotation error is1.38e-7. Independent spherical quadrature
agrees with analytic modal Gram matrices to1.16e-8 for velocity and6.29e-8
for plane-stress dissipation. Repetition is bit exact.

On the same RTX4090,128 warmed evaluations take.423680/.414624/.425984ms
GPU, median.003310ms per593-point evaluation. This is a component fixture,
not level-9 transport, force equilibrium, fracture or interactive performance.
There is no live pass or buffer change. The five global deformation modes are
a reduced approximation; force balance, conservative transport and localization
remain unimplemented. The model, units and limitations are in GPU_SYSTEMS.md.

Reproduce `runSphericalMembraneCheck` with frozen `gpu-clock-benchmark-comparison`
(the final fixture) or `gpu-spherical-membrane-typed` (initial equivalent
physical builder). Typecheck and focused lint pass.

| Curved membrane evidence | SHA-256 |
|---|---|
| `hardware-spherical-membrane-level-0.json` | `a5155465b8ac3870af7b0d74031be6ff5996b908e38c01fa1225ffbc56da8e46` |
| `hardware-spherical-membrane-final-level-0.json` | `9a35ee4676f3896d5604bc8016bc4464387900ea476a1229bc04046d0a6416c8` |
| `harness-gpu-spherical-membrane-typed.js.map` | `e2c9f3856089bac87ddd2cd696d4c09e1950541093b6b001b94a2afcb6b4b1d6` |
| `harness-gpu-clock-benchmark-comparison.js.map` | `8a3a16955563746ee4de3bcfabdda78a1cc3e072b8cdbc1bc9b6cd28a64dc24b` |


## Bounded GPU submission API

`submit` retains an entire external interval and submits one-to-eight fixed
GPU batches without readback. `observe` only refreshes diagnostics. The existing
completion API and both interactive scenes retain their prior behavior while
physical GPU fracture is unfinished; this is not a final pacing claim. No pass
or storage is added.

Nine lifecycle groups pass atL8/9: one/four/eight-batch results match diagnostic
completion bit for bit; a single batch retains all unconsumed time from10Myr;
interleaved requests complete exactly1Myr/one river; observations do not advance
work; reset cancels pending work, observations and a diagnostic drain; exclusive
completion guards release correctly; invalid inputs submit no GPU operation.
The eight pre-existing public-clock groups also pass at both levels.

A separate mixed-topography case with nonzero river erosion, GPU mantle and
forces completes1.125Myr in18/35steps atL8/9. One/eight-batch submission produces
identical material values, plate spins and counters to diagnostic completion,
with zero submission readbacks. Solid errors are5.08e-9/3.51e-9. Fixed1792/2048
batches include idle work after completion, so their timings measure a bounded
command list, not throughput:

| Level | Batches per call | Total GPU ms | CPU submission ms | Worst GPU batch ms |
|---|---:|---:|---:|---:|
| 8 | 1 | 1135.452 | 361.3 | 1.462 |
| 8 | 8 | 1131.745 | 505.3 | 1.363 |
| 9 | 1 | 1489.463 | 841.6 | 4.365 |
| 9 | 8 | 1485.620 | 884.0 | 4.346 |

Full L8 remains **73 pass / 32 fail / 4 info**, with every check's result, value
and target identical to the preceding frozen-clock run. L9 collision remains
11/0. Full elapsed sum207.4673s and planet111.0730s versus280.3527/175.7731s
previously demonstrate substantial between-run variation; no physical change or
performance speedup is inferred. Feature mismatches, CPU fracture and actual
rendered cold/warm pacing remain open.

Reproduce `gpu-submission-final` with `runSubmissionCheck(8/9)`; the same runtime
in `gpu-submission-river` supplies `runRiverSubmissionCheck(8/9)`, full L8 and
L9 collision. `gpu-submission-initial` contains the eight-case predecessor and
public-clock preservation checks. Typecheck and focused lint pass.

| Bounded submission evidence | SHA-256 |
|---|---|
| `hardware-submission-final-level-8.json` | `955079929c7bb2c2ae0a1b403e666dc86715ade6cb141ee93a373c0a0ea81de6` |
| `hardware-submission-final-level-9.json` | `a56ad13eb90d367ad8e8b0f4a5e44611c2d94d39e9fca255932acbe77d79bc28` |
| `hardware-submission-clock-level-8.json` | `6ce05c8ee499b408a1724c878bcbb1feb41c4e8b20b8cc193bbc09c8fa5f9a03` |
| `hardware-submission-clock-level-9.json` | `321113671824a2122ac29c9591bff7a936d79481ae5c74ee65eb2c664d48372b` |
| `hardware-submission-river-level-8.json` | `8f21d8623db34f91a087d459330ab7b46fb30eaee702855e7fea4d13a1026603` |
| `hardware-submission-river-level-9.json` | `983346884434f907ab5a06c9efc5e5a0972e8f2f3765e814877bf3212e792704` |
| `hardware-submission-full-level-8.json` | `4409d3b1951b0fbc8bab6472b328a9058ad2d3ce4867dc1737303c047d7f0225` |
| `hardware-submission-collision-level-9.json` | `9bae72b196343ba965ce31edea88e4c4f4d737f73483e1ebad79b8f82c3d9524` |
| `harness-gpu-submission-initial.js.map` | `27c5481bb9026db8403929928629432504ea1363788e2a457fc74a0a81e4378d` |
| `harness-gpu-submission-river.js.map` | `6bd84678ceab8af71b6c1cd22dde58f4c061a5719f558c53372f6cadaddcc792` |
| `harness-gpu-submission-final.js.map` | `9720164ae533ffbf39b873959fa55c5b183ae3b7f573d515dfe490e48c3ef4f1` |


## Shared shader geometry and construction cost

The same hex algorithms now compile as per-world shader functions. They add no
GPU pass, storage or binding. Every canonical coordinate, center component and
six-neighbor result matches the original inline implementation across all289 /
263169 /1050625slots atL3/8/9. Independent257CPU samples per level have no
neighbor mismatch and center error at most1.53e-7.

| L9 shader | Before characters | Shared-function characters |
|---|---:|---:|
| Movement | 419266 | 330053 |
| Exchange, state0 | 70165 | 39045 |
| Aging | 129365 | 85567 |
| Surface geometry | 214447 | 19399 |

Three fresh-page first-submission comparisons on the same RTX4090:

| Trial | Before CPU submit ms | After CPU submit ms | Before GPU completion ms | After GPU completion ms |
|---|---:|---:|---:|---:|
| 1 | 2929.2 | 1380.1 | 7568.6 | 8260.7 |
| 2 | 2963.5 | 1437.2 | 7710.0 | 6615.4 |
| 3 | 2958.3 | 1115.4 | 7946.1 | 5193.7 |

CPU submission median falls53.3%. Completion is wall time from submission start
through the GPU queue fence, including allocation and driver compilation; it is
not GPU timestamp duration. Driver caches were not cleared, and first-use
completion varies substantially. These are construction measurements without
rendering; the actual interactive cold/warm trace remains required.

The warmed irregular-plate pressure fixture retains exact-zero closure. Three
32-movement GPU samples are41.48736/41.485312/38.971392ms before and
41.126912/39.673856/38.484992ms after: median1.296416→1.239808ms per movement,
with overlapping ranges. All nine bounded-submission lifecycle groups passL9;
active river/force submission remains bit-identical to diagnostic completion.

Full L8 remains **73 pass / 32 fail / 4 info**, with every check's value, target
and result identical to the prior submission head. Elapsed206.7837s versus
207.4673s; planet112.1217s versus111.0730s. L9 collision remains11/0. No physical
model or target is changed by shader extraction.

The broader checks found stale clock expectations in the surface-speed fixture:
its pre-geometry build also fails the two checks that expected single-float
truncation. The fixture now requests an explicit absolute endpoint and compares
the exact represented pair; retained pending time also uses exact pair equality.
A rejected intermediate fixture still used a relative request with exact endpoint
equality, ignoring compensated accumulation's third rounding component. All11
final surface-speed groups passL8/9. The movement fixture now uses an absolute
last request and asserts exact10Myr/10rivers; both levels retain positivity,
uniformity and all three inventory checks. Physical tolerances are unchanged.

Reproduce `gpu-geometry-before` and `gpu-geometry-shared` for construction and
pressure timing; `gpu-geometry-checks` for all-slot geometry, full L8 and L9
collision; `gpu-geometry-surface-absolute` for final speed/retained-time checks;
`gpu-geometry-final-guards` for movement and river composition. Only fixture code
changes between the latter bundles. Typecheck, focused lint and diff checks pass.
Physical GPU fracture, feature mismatches and final rendered pacing remain open.

| Shared-geometry evidence | SHA-256 |
|---|---|
| `hardware-geometry-check-level-3.json` | `00bda4f128f023e71b2704ab1c9850dc1d329d234007cd951ac5a51df28f7705` |
| `hardware-geometry-check-level-8.json` | `3b3315e2962f2cecabeec35a2ac81e4657f8e09196fae62c67c10ddb5f9dffb1` |
| `hardware-geometry-check-level-9.json` | `c5631f96ee68200b11cdf62129a6014095e3126953fcff7f9d0d6dcc8b1f7fd4` |
| `hardware-geometry-before-pressure-level-9.json` | `0aa73133fa25df1525befd08552eea7a4ec96623ef50024fcf86032ec0d5280d` |
| `hardware-geometry-shared-pressure-level-9.json` | `8062d582d05b77e4b58df4cc33d46b1dd2d13d9d944e778f68851f7c7dba1407` |
| `hardware-geometry-shared-submission-level-9.json` | `ab6dd1e45ff943a88961f9b6dd8323e757b5cf08a1ef36711de39c51ef9c5035` |
| `hardware-geometry-full-level-8.json` | `0436ca8b120a6a35f593213cf0c03f90a25c0f14fdf3a84438ecec45920d4e43` |
| `hardware-geometry-collision-level-9.json` | `8ab13e20bfc9fff0fc220849afba128c8b239d8c3d6fa010c1c4514091443c87` |
| `hardware-geometry-before-surface-level-9.json` | `b2df21882a1ff399889db75e0a48f4fb467cdccf74ed8093a008abdbc7d17c61` |
| `hardware-geometry-final-surface-level-9.json` | `d5a80e5ef8f9a3feb776a3f8656493723a30bbefc980ac0883449765f45318f1` |
| `hardware-geometry-surface-absolute-level-8.json` | `ddb5b20f984df7fde8e020480be8acf808a86c0ea30d30f7fa848a6a73fe358e` |
| `hardware-geometry-surface-absolute-level-9.json` | `67a77827ccc558d81e9c6b85308791db8cf2fdd74938677b0e1702cb022b41fc` |
| `hardware-geometry-final-conservation-level-8.json` | `cd11605c038b558bada62174fde3d0d6dfcb03e7010e009e71cda1f482e32b4a` |
| `hardware-geometry-final-conservation-level-9.json` | `9cc7be7777ef8b06d7aa1a2c80933f29e6f6d12e657df9811dfbc893bb7293d2` |
| `hardware-geometry-final-river-level-9.json` | `30ef88fe0e06759a473a6cb668c286766f90da8232508857555afe297cc62487` |
| `hardware-geometry-before-compile-1-level-9.json` | `126b7764d5bc2ed20911af6f554f69d9098c9dea7f8f3951cd6df63e89db8d4f` |
| `hardware-geometry-before-compile-2-level-9.json` | `84672406846739c4d604594ed342fe06ae60a4a6031dec224cb3dbf5ed1fca00` |
| `hardware-geometry-before-compile-3-level-9.json` | `90f854f0f39065e439e76307fb85f0fd4345f8447d700c100b0256e2dbcd6fec` |
| `hardware-geometry-shared-compile-1-level-9.json` | `7922ef9b308597ac9b73fcb123d51cef2802efca45f2dd54ccfaf4daefcffe93` |
| `hardware-geometry-shared-compile-2-level-9.json` | `2d702bd45418b52bfee3cb0af7a2b059c0a590e316a93355bc20ea89811c05af` |
| `hardware-geometry-shared-compile-3-level-9.json` | `6ce7d4e0d719362454a444edef2aa484e209b69030286fe8caa39de8d8ca9813` |
| `harness-gpu-geometry-before.js.map` | `bb4261a470264fe8d366c5b058ce5a64869f1c81bf14f9ba73f62785a29ccaf7` |
| `harness-gpu-geometry-shared.js.map` | `f82e1d1f81733d25b1287d5e8999edd485d3142071974d2388dc215c063efd99` |
| `harness-gpu-geometry-checks.js.map` | `0b169501fcc3c34a4d82c47a0162eceb9d5302e58674c172c72fb5ac714d648a` |
| `harness-gpu-geometry-fixture-fix.js.map` | `85c6ff76d0c499b64c1b07105af81a2a8a4e2dfd68c92d0072337f08af7079af` |
| `harness-gpu-geometry-surface-absolute.js.map` | `5c9d264c36bd0eb7bacd601775310d7e1156c562faf325b651f07e094ed171ee` |
| `harness-gpu-geometry-final-guards.js.map` | `1bad03f33c711eb43cbf82d82b477ed3382131cbd80c678a212cd054d55a0c81` |


## Isolated finite-cap membrane energy

The geometric Gram products for rigid rotation plus the five spherical membrane
modes now integrate over a finite equal-area cap. Completing the coupled
rotation/deformation square preserves weak positive modes without subtractive
cancellation or a damping floor. The equations, SI power factors and reduced
model limits are documented in GPU_SYSTEMS.md.

Independent80-point spherical-cap quadrature checks200 samples at eight cap
sizes, including point, L3/L8/L9, hemisphere and full sphere. Maximum normalized
basal/membrane errors are3.8986e-7/2.4863e-7. The analytic full-sphere identity
and quadrature differ by2.67e-15. All self energies are nonnegative, all sampled
positive weights stay nonnegative and repeated GPU outputs are bit exact.
The L9 coupled weak mode is6.0632623054e-12 versus6.0632621607e-12 from
independent quadrature (relative2.39e-8); the largest weak-mode relative error
is3.22e-8, below the2e-6 check.

The fixture uses two storage bindings and eight small compute passes. Final
128-evaluation GPU samples are30.369792/23.672832/19.082240ms; initial samples
were15.738880/16.722944/14.664704ms. This variation and dispatch-heavy200-sample
fixture cannot establish level-9 assembly or frame cost. It adds no live pass
or storage and changes no physical scenario. Coupled force equilibrium,
deformation transport, localization and rupture remain unimplemented.

Reproduce `runMembraneCapCheck` from frozen `gpu-membrane-cap-typed`. An initial
TypeScript reduction-inference error was fixed with an explicit Node accumulator;
the GPU expressions are unchanged. Final typecheck and focused lint pass.

| Cap energy evidence | SHA-256 |
|---|---|
| `hardware-membrane-cap-level-0.json` | `db4a54eaf60a71e874e3ce26cc678bba4bd6bd2bbfbd402b358696c1f59bc4c7` |
| `hardware-membrane-cap-final-level-0.json` | `2a5f8255d1fb42a560e6d1efcaee50f8fb45c0d9733286229ca2e8cf7d054a64` |
| `harness-gpu-membrane-cap.js.map` | `106028973d7983e3bf16e7ccf872df21e479985f3c1eeec1dca4e7a02d69c6c7` |
| `harness-gpu-membrane-cap-typed.js.map` | `c124d2827ad9324b78b5d6d41139af0191b4f42ada4ac857deccbad8a3517cc5` |


## Wide fixed-point accumulation for coupled mechanics

Frozen `gpu-wide-float`, `runWideFloatCheck("hardware-wide-float")`, hardware
Chrome158/RTX4090:22 exact BigInt-reference cases pass, repeat is bit exact and
maximum decoded paired relative error is0. The review caught a half-integer
rounding hazard before GPU execution: adding0.5 to the immediate float below0.5
can round to1. The retained implementation compares the fractional remainder
instead, and individual positive/negative boundaries guard against cancellation
hiding that error. Atomic reset explicitly uses atomicStore.

Three32-cycle samples (reset,22 accumulation kernels, publication) take
1.492992/1.529856/1.495040msGPU, about0.04672ms per complete fixture cycle.
CPU submission is2.4/1.1/1.0ms and queue completion7.5/6.9/5.6ms for32 cycles.
Maximum storage bindings are2. This synthetic fixture is not a level-9 matrix
assembly or frame measurement; the live simulation is unchanged. Typecheck,
focused lint and diff whitespace checks pass.

The independent NumPy conditioning witness integrates a one-cell eight-mode
basal-plus-membrane matrix atL3/8/9 and three sheet viscosities. AtL9 and1e19Pa·s,
float32 matrix rounding changes its softest eigenvalue1.8190005e-9 to1.4716792e-8;
paired entries retain1.8189997e-9. The condition number is8.246e8. This motivates
preserving low matrix terms; it does not validate a force solver or select live
material parameters. Run `python3 membrane-conditioning.py` in the task evidence
directory to reproduce the witness. Coupled solve, deformation, localization,
physical rupture, all outstanding feature mismatches and final rendered pacing
remain open; no full-suite claim is attached to these isolated helpers.

| Accumulation evidence | SHA-256 |
|---|---|
| `hardware-wide-float-level-0.json` | `8b326244cfb158c85b3832d9d546640ef3f4b1574cfc1bdb3f66be001be87273` |
| `harness-gpu-wide-float.js.map` | `8174e5df6fc71a22d24b4db6d4311cc7f5fcedd037a870f9110b9f8f384f085a` |
| `membrane-conditioning.py` | `76d14b3c20adb04b37ac51c7d6b72ff7ae5d7d8538f7fef0f254bb050aa0d630` |
| `membrane-conditioning.json` | `a3a7a9c5762509fe07c25bc079e2f30981e17345934b2f7e962d8d510a238dd6` |


## Coupled eight-mode GPU solver

Frozen `gpu-membrane-balance-final`, `runMembraneBalanceCheck`, Chrome158/RTX4090:
all19 groups pass. They cover full-sphere analytic motion, fourL8/L9 finite-cap
weak-mode systems, manufactured symmetric inter-plate dissipation, eight-decade
basal contrast,1e-10/1e10 equation scaling,384 coupled modes, zero load, invalid
matrices/loads, publication gates and exact repeated resets. The manufactured
contact directions test algebra; they are not physical spherical-edge assembly.

The one-cellL9 low-viscosity solution has9.88e-7 relative amplitude error and
1.09e-9 reported original residual. Contact strengths5/1000/1e6 converge in5/7/8
iterations, with amplitude errors2.41e-10/3.76e-11/3.47e-8. The48-plate system
converges in87 iterations, amplitude error8.57e-11 and original residual5.71e-12.
All failed and incomplete solves preserve the publication sentinel. The additional
nonzero1e-25 load explicitly fails its underflowed squared-norm range check.
Original torque balance14groups and exact accumulation22cases also still pass.
Final typecheck and focused lint pass. The final source differs from the frozen
bundle only by explanatory solver comments.

Three final samples each run two complete48-plate solves with128 fixed ticks
per solve (including idle tails):52.413440/53.448704/53.297152msGPU,
4.3/4.0/4.1msCPU submission,60.4/60.6/58.8ms queue completion. Maximum iteration
batch times are0.728064/0.892928/0.730112ms. These do not include force assembly,
material evolution or rendering and cannot establish final interactive performance.
Solver scratch is40,384B, dense input1,182,720B, maximum bindings3. No live pass
or storage changes; physical feature results remain73/32/4 with all existing
mismatches and final pacing gates still open.

Rejected development results are retained. The first generated shader shadowed
nested loop counters, producing `i<=i` and a device timeout; explicit distinct
shader counter names corrected it. The task-only hardware browser session was
restarted and the NVIDIA nonfallback adapter verified. The next run correctly
rejected low-word asymmetry in the independently filled fixture triangles;
mirroring each constructed entry fixed the fixture without relaxing symmetry.
A1e-6 recursive stopping threshold then accepted the strong-contact case with
0.2423% amplitude error. Adding only the block-preconditioned correction check
reduced that to0.01031%, still failing. The retained1e-10 recursive target and
independent original residual/correction checks remove that failure. Residuals
are normalized before squaring to avoid unit-dependent underflow in verification.
The original1e-6 validation and all amplitude thresholds remain intact.

| Coupled solver evidence | SHA-256 |
|---|---|
| `hardware-membrane-balance-failure-level-0.json` | `33c53b06a6a87d15c2fc35f89c21d10b55fa3d7d1afaae6d5e9199285cd19f26` |
| `hardware-membrane-balance-loops-level-0.json` | `4b3d4f98a68ed2a2e1ed1a804b599e5d6525641cedf91ca3b0b867e3f48552a6` |
| `hardware-membrane-balance-symmetric-level-0.json` | `a3fc9e86d7d559eead033285f7717cfb8f20ecd703a2999ec7ac49433fd945a9` |
| `hardware-membrane-balance-correction-level-0.json` | `0aa4371b9c924ae91f9d34f693d943898f924eef34ee5e33870813a13c434f97` |
| `hardware-membrane-balance-refined-level-0.json` | `901d2e6614f73838dfeb8a3307008b96b83ae9e400ae78d5c7cdf770a73588a4` |
| `hardware-membrane-balance-final-level-0.json` | `fcf795e0f30974591e9fff95232db4531d2cfe2d815b985746fc7c9713dae508` |
| `hardware-membrane-balance-wide-preservation-level-0.json` | `91455321eee987777aa17a5d6d6371bc9790ddf1184219d94d09e355a3c62b68` |
| `hardware-membrane-balance-torque-preservation-level-0.json` | `ace8ee88a189602513cb499ef4f243f4b43b9cabfb1855d9085c1c44320b8389` |
| `harness-gpu-membrane-balance-final.js.map` | `bee16cbe4b24d03116e2cb28f5c4fa19818932e573c72e89006ed83531758334` |


## GPU finite-cell projection and bounded assembly

Frozen `gpu-membrane-projection-composed`, `runMembraneProjectionCheck(8/9)`:
all seven groups pass at both levels. Independent 80-point cap quadrature checks
axial and oblique one-cell weak modes, leading unused slots, heterogeneous
material and mixed ownership, partial workgroups, failed publication, reset and
coefficient scaling. The weakest L9 eigenvalue is 1.819e-9; relative eigenvalue
error is 1.04e-6 or less, with no stiffness floor. Existing 200 cap checks pass.
Typecheck and focused lint pass.

The same fixture sends the assembled GPU blocks directly to `membraneBalance`.
A prescribed degree-two mantle velocity supplies `B*m` on the GPU. Independent
quadrature and double-precision Gaussian elimination give maximum amplitude
error 6.96e-7 and power/work discrepancy 8.06e-8. Every solve completes in one
block-preconditioned iteration. This is cell projection plus equilibrium, not
live contact/traction integration or deformation. No feature check was changed.

Frozen `gpu-membrane-projection-bounded`,
`runMembraneProjectionSphereCheck(7/8/9)`:

| Level | Occupied cells | Batches | Matrix relative error | GPU total, three samples (ms) | Largest batch, three samples (ms) |
|---|---:|---:|---:|---|---|
| 7 | 65,538 | 3 | 8.192e-8 | 4.173 / 4.169 / 4.163 | 1.734 / 1.714 / 1.703 |
| 8 | 262,146 | 9 | 9.600e-8 | 14.374 / 14.306 / 14.330 | 1.718 / 1.719 / 1.724 |
| 9 | 1,048,578 | 33 | 9.121e-8 | 40.217 / 35.205 / 35.519 | 1.721 / 1.094 / 1.338 |

Reference integration independently sums second/fourth moments of every
canonical cell and uses analytic cap moments. Counts, positive definiteness,
empty blocks, exact repeats, partial-result preservation, reset during a partial
sum and idle preservation all pass. Each bounded matrix is bit-identical to its
monolithic `gpu-membrane-projection-hoisted` counterpart. The monolithic L9
samples took 26.222592 / 26.223616 / 26.220544 ms. Batching reduces individual
GPU occupancy while adding total work. Storage is 77,004 B for 48 plate slots,
with two bindings per projection kernel; the composed fixture uses at most four.
Hardware remains Chrome158, NVIDIA RTX4090/Lovelace, nonfallback WebGPU.
No cold-render or final frame-pacing claim follows from these timings.

Rejected assembly attempts are retained. Three's installed runtime lacks the
`setCount` method advertised by its declarations; explicit multidimensional
`dispatchSize` is used. Implicit arrow-function returns of `atomicStore` emitted
invalid WGSL and were replaced with braced void bodies. The first numerically
running assembly passed small tests and L6 but failed L7/8/9 (errors 0.008528,
0.001462 and 0.000652). Instrumented per-cell output isolated the issue from
exact atomic reduction: TSL cached a rotation expression inside its first
conditional use. A folded first slot left later valid slots without that mode.
Hoisting the rotation variable before all cell guards fixes it. A dedicated
leading-unused-slots case fails before the fix (0.9303 matrix error) and passes
after it (2.64e-8). Equal-area caps remain an explicit approximation to distorted
hex polygons; no target pattern or artificial damping was introduced.

The latest full physical suite remains 73 pass / 32 fail / 4 not modelled.
No live consumer changed in this checkpoint. Boundary-force assembly,
conservative deformation/localization, physical rupture and final rendered
level-9 pacing remain required before completion.

| Projection evidence | SHA-256 |
|---|---|
| `hardware-membrane-projection-holes-before-level-9.json` | `d631c9f8de98244ab342c343a8e7b2ba62668de0a1d5d2e313941b60eb3c7f1d` |
| `hardware-membrane-projection-cap-preservation-level-0.json` | `9a368fa7a4b2d66344eaf9c1b0e23273e370ed39f6a1c4441859ba23483da238` |
| `hardware-membrane-projection-composed-cap-preservation-level-0.json` | `ec53b6d30db0f32a61b18804e476a3deb416b6f69a9edbba084304bad23bf8af` |
| `harness-gpu-membrane-projection-composed.js.map` | `e680c432b29fc035b46395b3737ed7ad96d69293ea4baff24548a1cfbc9bd2a9` |
| `harness-gpu-membrane-projection-bounded.js.map` | `5a05f0b1ddbc6b0c2b9a74891956ab52dfbea161ba99cb2be1dea3cc589e9b31` |
| `hardware-membrane-projection-composed-level-8.json` | `22443a232c6d7c82f84387c6341ace9080c9e535a555ad444d5783200809b9b9` |
| `hardware-membrane-projection-composed-level-9.json` | `114f7ddb6051b7dc540a892a89ecb5494073e821bd7142e999030467c8328044` |
| `hardware-membrane-projection-hoisted-sphere-level-7.json` | `1373436b54e2821390afe130e0c21bedfd8a5566a9844ee6ab7a04c14b00cd32` |
| `hardware-membrane-projection-hoisted-sphere-level-8.json` | `c928e3f0886f5c06ee4bf333a192ff683b28abd25b98aca8ce0996b9cf964df1` |
| `hardware-membrane-projection-hoisted-sphere-level-9.json` | `3536f191034c2f7662aa4402b676e633b35a9fed643774f015449a351db7991d` |
| `hardware-membrane-projection-bounded-sphere-level-7.json` | `9e1fdaea46eba0af65e341e5546ff4c230da325c8fd9393348357f92721c08a7` |
| `hardware-membrane-projection-bounded-sphere-level-8.json` | `57595a6a731c299365ef984f4235cc6da58439e6feb16a0aedd33e9def88a0ae` |
| `hardware-membrane-projection-bounded-sphere-level-9.json` | `10c75a896fc21052a8436b1b1675c06c8911175796590f017599e2f6544b068f` |


## Finite-edge contact and pressure assembly

Frozen `gpu-membrane-boundary-final`, Chrome158/RTX4090:
`runMembraneEdgeCheck` passes all 171 cases. Independent 32-point quadrature
covers angles 1e-4–2.8 radians, reversed orientation, mixed modes, an isotropic
null mode, reciprocity and positive self energies. Maximum normalized product
error is 5.89e-7; pressure error is below 2.45e-7. The smallest cancellation
fixture retains positive power about 5e-22 without a damping floor.

The first version failed the 0.5-radian weak-slip case: error 2.909e-6 against a
2e-6 gate. Replacing asin by a small-angle series did not change that result and
was rejected. Refining the unit vectors additively fixes the cancellation;
multiplying by an already rounded `1+correction` would lose the half-ulp update.
The final geometry retains the original angle calculation. Failed bundles and
raw results are preserved below. The final 128-evaluation samples take
3.415040 / 3.334144 / 3.330048 ms GPU; these are isolated fixtures.

`runMembraneBoundaryCheck(label,3)` and `(label,48)` each pass eight groups:
closed constant-pressure rim, variable pressure, mixed plates, leading unused
edges, incomplete/reset/idle publication, invalid coefficients, recovery and
linear scaling. All exact signed64 action–reaction sums are zero; constant
pressure torque closes to exactly zero on each plate. Assembly agrees with
independent 24-point velocity quadrature within 1.33e-7. The resulting GPU
contact blocks and pressure loads feed the coupled solver directly. Symmetric
area scaling with areas 1, 5 and 11 agrees with independent double Gaussian
elimination within 2.51e-7. The positive analytic cell blocks in this fixture
are manufactured inputs; this is not a live material or edge-selection test.

The 48-slot builder uses 913,072 B and at most two storage bindings. Three
samples, each 32 complete transactions over 257 potential edges (two batches),
take 6.171648 / 5.672960 / 5.682176 ms GPU. Maximum individual sample/publish
batches are 0.087040 / 0.079872 / 0.079872 ms. Only three slots are occupied.
The corresponding 3-slot samples take 6.330368 / 6.112256 / 6.033408 ms; run
variation precludes a throughput comparison. Live level-9 edge enumeration,
cold compilation and rendered performance are still unmeasured for this system.

The seven L9 projection/equilibrium preservation groups also pass unchanged.
Typecheck and focused lint pass. No live consumer changes, so no new full-suite
claim is made: the latest physical suite remains 73/32/4. Internal pressure work
and thermal consistency must join these tractions before deformation is driven;
material transport/localization, physical rupture and final pacing remain open.

| Finite-edge evidence | SHA-256 |
|---|---|
| `hardware-membrane-edge-level-0.json` | `f58a133615e2ede37e69102c481750749b6bb362c699f0c11e7872afd04af2af` |
| `hardware-membrane-edge-angle-level-0.json` | `a7c0bc39d6ab9fce9673e7321cf4e343fdaf1f32703c4785a67bec7deeb40fb5` |
| `hardware-membrane-edge-unit-level-0.json` | `33b3ebd008e81225f2a959d088c557b82d682309bca20a91601cbe3f9d44beae` |
| `hardware-membrane-boundary-final-level-0.json` | `6e3c69dea9ba492afaef142d674fcee95c85aecf684d79ba5fe8690e6cda9b37` |
| `hardware-membrane-boundary-capacity-level-0.json` | `fba1aa471b088a142b2ce48ba56f160a15c8f97e4abc901cf8d56642a0990d16` |
| `hardware-membrane-boundary-edge-preservation-level-0.json` | `e675f93053a562734f405ac7c142ff9de5bd133af14ec5f703a70091affc519b` |
| `hardware-membrane-boundary-projection-preservation-level-9.json` | `1517d46b60c36b22523cc468d1c983bb0418e382e316b30aefafe29f81debde0` |
| `harness-gpu-membrane-boundary-final.js.map` | `e9cf10a0f3e328586dec8c74a7424b7cac769e52fd18d3c2a9e10cec8d346c55` |


## GPU compact edges on the actual folded grid

Final implementation is frozen in `gpu-plate-edge-measured` (only a TypeScript
overload disambiguation follows, producing the same shader nodes).
`runPlateEdgeListCheck` passes all nine groups at L3/8/9; L3 was checked in
`gpu-plate-edge-typed`, and final L8/9 in the measured bundle. CPU comparison
visits every canonical slot and all six neighbor directions independently.
The GPU set has exactly 768 / 786,432 / 3,145,728 distinct edges, including
folds and square cells. Irregular selected boundaries contain 95 / 3,087 / 6,171
edges; excluded material reduces them to 70 / 2,208 / 4,396. Empty reset,
capacity overflow, oversized source count, upstream failure and valid zero-length
publication all pass. Invalid sources preserve the prior matrix/load sentinel.

A GPU list feeds actual dual-face geometry and the bounded force assembler
without a readback. Rotation contact blocks agree with independently constructed
CPU vertices/integrals at relative errors 1.323e-7 / 2.233e-7 / 5.008e-7.
Constant pressure has exactly zero torque on each irregular plate. All output
matrix values repeat exactly after rebuilding the unordered list. The original
eight boundary/equilibrium groups pass with 48 allocated slots. Typecheck and
focused lint pass; live world consumers remain unchanged.

| Level | List bytes | Active boundary batches | Complete active composition GPU (ms), three samples |
|---|---:|---:|---|
| 8 | 3,145,740 | 13 | 1.629184 / 1.640448 / 1.627136 |
| 9 | 12,582,924 | 25 | 2.964480 / 2.964480 / 2.957312 |

The active composition includes list creation, count setup and force assembly;
it excludes cell projection, equilibrium solve, deformation and rendering. The
fixed active budgets come from independent CPU fixture geometry, not GPU
readback. GPU completion is checked afterward. L9 CPU submission is
0.3 / 0.3 / 0.4 ms, queue completion 8.5 / 6.6 / 5.7 ms; maximum active batch
0.124928 / 0.114688 / 0.114688 ms. In the preceding final-head run, 32 isolated
L9 list builds take 4.455424 / 4.447232 / 4.431872 ms GPU, and the 256-batch
composition with idle tails takes 15.783936 / 15.784960 / 15.791104 ms.
These are hardware compute fixtures, not cold-render or frame-pacing results.

The first composition correctly finished but count setup still scanned all
potential edges: L9 2.223104 / 2.247680 / 2.205696 ms. A GPU-written indirect
count dispatch reduces that to 0.182272 / 0.182272 / 0.183296 ms in the final
active samples. An intermediate shader failed parsing a cached uint compared
with a float literal; explicitly typed integer limits correct it. The failure
artifact is retained. The GPU-sized path adds 16 B to the earlier assembler;
fixed-size sources add only the frozen-count word (4 B). No additional pass.
The 48-slot static fixture now uses 913,076 B. List kernels use at most two
bindings; composed boundary kernels at most three.

The full physical outcome remains 73/32/4. This checkpoint does not supply the
missing internal pressure work, a consistent thermal GPE model, conservative
membrane deformation, spatial rupture, or final interactive pacing.

| Edge-list evidence | SHA-256 |
|---|---|
| `hardware-plate-edge-list-level-3.json` | `34f02226cc8cbb79ca1186bc6a1b709f7e8d5073ee9590feb862e5688f9c100c` |
| `hardware-plate-edge-list-level-8.json` | `655cba6d36f600cceab5893fef805faf731213b60ec06ce80af094a7574ff1f1` |
| `hardware-plate-edge-list-level-9.json` | `adbd2c982a54d5c95333c2ee66143afe2ffc9c5ca214fca4a59eb9e15676ecf0` |
| `hardware-plate-edge-composed-level-9.json` | `18ccb80db214ae34c6f14a1b1302f55d9014449d7f04690fc7c4ce8306d9d8bd` |
| `hardware-plate-edge-indirect-failure-level-3.json` | `e698f6ae271c2c87aa37873576277c0761cc063daf831fd35b8fa064721a9393` |
| `hardware-plate-edge-typed-level-3.json` | `7a75a5c1ca76675dc8a7da6fae4fa1d695cd5159c380a06ab320c28628cd3764` |
| `hardware-plate-edge-measured-level-8.json` | `39e0d8ab722c3ca5175cd7b2a2a82c2ed2a221bcefd915c135d503e3dd41b034` |
| `hardware-plate-edge-measured-level-9.json` | `5a06327d4b0a235b1ac2818fe2676305ab30449b6050b51b3da48218e4bc90ea` |
| `hardware-plate-edge-final-head-level-9.json` | `54299f690431eddcd8980e14a55e4e8bd3f9cb43df94a623d545004425e8d6e9` |
| `hardware-plate-edge-static-preservation-level-0.json` | `69f8ce498d1148eb37fbbe6f78f9065459091333d0a8b12a5cfbdd51eb3bfc58` |
| `harness-gpu-plate-edge-measured.js.map` | `40d46b0ef42a811ac629297c489a5e5b349a8d05529470d12ecc088847957269` |


## Internal pressure virtual work and whole-sphere gauge checks

Final operator source is frozen in `gpu-membrane-pressure-final`; the final
fixture adds a fixed-length-source witness in `gpu-membrane-pressure-checked`.
Hardware is the same Windows Chrome 158 / RTX 4090 nonfallback WebGPU adapter
and timestamp-query instrumentation recorded above. Commands are
`runMembranePressureCheck(label,3)`, `(label,48)` and
`runMembranePressureSphereCheck(level,label)` for levels 7, 8 and 9.

Fifteen small-fixture groups pass at each capacity, over 8,193 potential edges
and two batches. Independent 16-point great-circle velocity quadrature agrees
within 9.930e-8 relative error. Matched uniform pressure, reference shifts,
reversed orientation/owners, leading unused slots, partial/reset/idle behavior,
invalid pressure, recovery, oversized/failed GPU sources, empty output, signed
zero and fixed-source dispatch all pass. The 48-slot fixture still occupies
only three plates. Reference changes and face reversal preserve every output.

Whole-grid checks include every unique edge (196,608 / 786,432 / 3,145,728),
including folds and square cells. For `P(r)=r.Q.r / cellSolidAngle`, trace-free
`Q`, the independent continuum identity is
`int(P*div(phi_E)) = -8*pi*(Q:E)/(5*cellSolidAngle)`.
Thus total load divided by cell count is `-2*(Q:E)/5`.
Irregular ownership partitions the loads but does not alter their global sum.
Four groups at each level pass: matched uniform pressure, smooth degree-two
work, discrete variable internal pressure with reference shift, and variable
applied pressure with reference shift and zero total rigid torque. Outputs
repeat exactly despite unordered list construction.

| Level | Degree-two relative error | Reference-shift error | Batches | Final full composition GPU ms, three samples |
|---|---:|---:|---:|---|
| 7 | 7.028796e-5 | 0 | 24 | 8.033280 / 8.026112 / 8.091648 |
| 8 | 1.760934e-5 | 0 | 96 | 29.894656 / 29.868032 / 29.875200 |
| 9 | 4.437729e-6 | 0 | 384 | 98.101248 / 71.430144 / 71.005184 |

All rigid-torque integer counters close exactly for internal pressure. Variable
applied traction has exactly zero summed published torque. The continuum
errors decrease approximately fourfold per refinement. No tolerance or physical
feature target changed.

The initial implementation passed its 1,025-edge fixture but failed reference
invariance on the full grid: 6.934e-6 / 8.290e-5 / 7.773e-3 relative error at
L7/8/9. Quantizing large reference terms separately lost small deformation loads
across millions of faces. Compensated pressure differences remove that loss;
a deterministic shared GPU pressure reference also protects rotational vertex
potentials with variable applied pressure. Binary-exact shifted test inputs
separate this operator error from rounding the prescribed pressure itself.

Batch size 1,024 initially required 3,072 L9 steps and 128.486–128.638 ms GPU.
Increasing it to 8,192 retained identical loads and took 110.361–110.547 ms.
Workgroup sums reduced that to 71.178–71.204 ms. A geometry-cache experiment
preserved the outputs but took 78.462–78.695 ms and added 393,216 B plus one
pass, so it was removed. Grouped count/reference reduction is retained; its
final L9 setup times are 2.501632 / 1.624064 / 1.624064 ms, versus approximately
1.83 ms before grouping. The first final sample slowed across all stages; all
samples are reported rather than treating this run variation as an improvement.
Two intermediate harness registration/timing errors and shader setup errors
were corrected. The retained shader failures show the required workgroup atomic
annotation and typed `uint` element indices; no invalid shader result is counted
as passing numerical evidence.

Final L9 CPU submission is 3.2 / 3.2 / 2.6 ms and queue completion is
107.0 / 78.3 / 78.2 ms. Maximum sample batches are 0.658432 / 0.410624 /
0.181248 ms. The count/init pass remains a separate measured cost. The complete
transaction includes edge-list construction, initialization and every pressure
batch; it excludes matrix projection, solving, evolving material and rendering.
There is no readback-dependent scheduling or physical decision in the builder.

Pressure storage is 420 B for three GPU-sized slots and 6,180 B for 48;
fixed sources use 12 B less. Workgroup scratch is at most 384 B. Actual-grid
composition has at most four storage bindings, while the standalone fixture
uses at most three. The unchanged eight boundary/equilibrium and seven L9
projection/equilibrium groups pass. Typecheck and focused lint pass.

This operator remains isolated. No live physics or rendered performance result
changes. Thermal GPE, complete contact/material deformation, spatial rupture,
the existing 73/32/4 physical outcome and final interactive level-9 pacing remain
open; this checkpoint is not feature completion.

A final observer witness in `gpu-membrane-pressure-exact` explicitly compares
both published float words after reference shifts and sums the original signed
64-bit torque counters modulo 2^64. All four groups pass at L7/8/9, with both
exact checks true. The operator source is unchanged. Its additional L9 timing
samples are 71.439360 / 71.004160 / 71.004160 ms GPU, with maximum batches
0.423936 / 0.181248 / 0.181248 ms and count/setup 1.628160 / 1.628160 /
1.633280 ms. These repeat samples confirm the typical cost without discarding
the slower earlier sample.

| Pressure evidence | SHA-256 |
|---|---|
| `hardware-membrane-pressure-level-0.json` | `84d9976843a7f2a9fc2132c55d13fd2d885f05f77b36565609d31be74366d6fa` |
| `hardware-membrane-pressure-sphere-level-7.json` | `76d1f6135a092a0bba9268f41df6d10a26254410ec106880ba95d5de3068dc28` |
| `hardware-membrane-pressure-sphere-level-8.json` | `0a5fb7c69875693f73ac4d5f64e2d4988ad20b1f695a3561108217b777a35216` |
| `hardware-membrane-pressure-sphere-level-9.json` | `15257c907361010bd4de5ebe65ce53581cded2e2b81e769fc64ccea2e7d306a8` |
| `hardware-membrane-pressure-reference-level-9.json` | `f2ca9eba695b94f9c656ebe8663db6171ebfa92ef412b4ea178e1700b102a680` |
| `hardware-membrane-pressure-batched-level-9.json` | `fb7fb18970b7261a87fbd95a8bfeaba9bd44c4d7f5fbb29cad6421f6e51ca6a7` |
| `hardware-membrane-pressure-shared-failure-level-0.json` | `bc272bd86426194ad93e677f4117bbcf8b79e1f27dba8f3a7d8d78ce2d5e3188` |
| `hardware-membrane-pressure-shared-fixed-level-9.json` | `d48f64212e461b930357ba9f22484319a52e8e6fe810e9620ab476d17de04cb1` |
| `hardware-membrane-pressure-cached-level-9.json` | `d6f90e294d29571b3401a80bbe837fc19f28e8cf67de540067730f62c528c2d3` |
| `hardware-membrane-pressure-count-failure-level-0.json` | `071dcc21ffd7e20886fb7319706f94cadbc34eedd7d0e5a02a8b81c3aa83f708` |
| `hardware-membrane-pressure-final-level-7.json` | `f6abd592e017f3a0cc48f1abefab3f36fbd30428f797c8d7ef33cf0c70011c20` |
| `hardware-membrane-pressure-final-level-8.json` | `0accb4f9b94fc4ef539a9578e7554da95883034bccdaae2d05dd4bec0109640a` |
| `hardware-membrane-pressure-final-level-9.json` | `43bdd882b157546a3065343d03894a231e35d506353c3a9aa8e174d530511952` |
| `hardware-membrane-pressure-checked-small-level-0.json` | `7eb99ed042f02c123af864855b337207aaf05f0a4d993378bc9f7abf157ac1cc` |
| `hardware-membrane-pressure-checked-capacity-level-0.json` | `0b2987356560620323b989f4952dea88c4e458313490e426b7ec4659c5b995fd` |
| `hardware-membrane-pressure-boundary-preservation-level-0.json` | `73e3267561a8e16b907c395ddfd6b839110a72f0608e499cf197222a2b6d0a73` |
| `hardware-membrane-pressure-projection-preservation-level-9.json` | `94dcfa74e1b055e5b3ec324912d8efa1d9f91207f19cdf4d9d9779a13083f174` |
| `harness-gpu-membrane-pressure-final.js.map` | `74aac0a6cf2a19d13c7936df4d94f594fda78a956a0b10f939456f0a2fb28b78` |
| `harness-gpu-membrane-pressure-checked.js.map` | `e03ce4cd4db676f0be81e3c86ed9d944927647ea9daaa8f8a9a6eca5f0203537` |
| `hardware-membrane-pressure-exact-level-7.json` | `2fb5af484dba41f5e4f0293795db2d6b663aed669fd3c4dbd6359498f93b643e` |
| `hardware-membrane-pressure-exact-level-8.json` | `afb77f13217d446a5e52774136e5c75b4aead6b566ff941775a9cddc7e7c9130` |
| `hardware-membrane-pressure-exact-level-9.json` | `dd45d0b6f7f55d9646d86bd5b83168bbfadd7fccf9f5c7c494bdc7a6f2c70d75` |
| `harness-gpu-membrane-pressure-exact.js.map` | `e199e13ab3ef723d33e65bacb54afa08ea6d23989c03cf5a833c3d03987fe814` |


## Normal viscous boundary response

`gpu-membrane-normal` introduces the optional normal resistance; the final
public input names are verified in `gpu-membrane-normal-final`. The operator
adds no pass or storage to the existing boundary assembly. The model is a
narrow incompressible Newtonian strip, with normal coefficient four times its
tangential coefficient as derived in `GPU_SYSTEMS.md`; neither this ratio nor
its test values selects a live material strength or fracture threshold.

`runMembraneEdgeCheck(label,"normal")` passes 171 independent 32-point
velocity-quadrature, reversal, reciprocity, positivity and isotropic-null
cases. Maximum normalized product error is 4.219e-7; the smallest positive
normal power is 8.333331e-14 at angle 1e-4 rad. Paired small-angle weights retain
this mode without an artificial floor. The original 171 tangential cases also
pass unchanged (maximum error 5.889e-7). Three samples of 128 normal fixture
evaluations take 4.379648 / 4.385792 / 4.385792 ms GPU; this is not world cost.

`runMembraneBoundaryCheck(label,3,"normal")`, `(label,3,"both")` and
`(label,48,"both")` each pass all eight assembly/lifecycle groups. Independent
24-point quadrature gives maximum matrix/load error 6.172e-8. Direct GPU
assembly-to-equilibrium composition with unequal cell areas agrees with an
independent double-precision solve within 3.404e-7 for normal-only resistance
and 2.863e-7 for combined resistance. Exact quantized action–reaction, closed
constant-pressure torque, repeat/reset/idle, leading unused slots, failure
preservation and linear scaling remain passing. The 48-slot fixture occupies
three plates and 257 edges; 32 complete two-batch transactions at the final
input names take 7.448576 / 7.440384 / 7.441408 ms GPU, maximum batch 0.106496 ms.

`runPlateEdgeListCheck(level,label,true)` supplies the normal coefficient on
actual spherical faces. All nine list/composition groups pass at L3/8/9;
rotation blocks are checked by independently evaluating `omega×r` and its
normal projection with four-point face quadrature. Relative errors are
1.240e-7 / 2.571e-7 / 3.348e-7. Pressure torque remains exactly zero, every
matrix repeats exactly, and existing source-failure/overflow checks pass.
The final L9 witness repeats these checks after naming the coefficient inputs.

| Level | Active edges / batches | Combined list and force GPU ms, three samples |
|---|---|---|
| 3 | 95 / 1 | 0.370688 / 0.368640 / 0.347136 |
| 8 | 3,087 / 13 | 1.712128 / 1.707008 / 1.714176 |
| 9, final | 6,171 / 25 | 3.104768 / 3.103744 / 3.103744 |

Final L9 submission is 0.4 / 0.4 / 0.4 ms and queue completion 5.6 / 5.1 / 5.8 ms.
Largest active batches are 0.120832 / 0.122880 / 0.121856 ms. A contemporaneous
tangential-only L9 preservation run passes all nine groups and takes
2.392064 / 2.388992 / 2.392064 ms GPU. Earlier tangential-only measurements were
about 2.96 ms; the varying list/setup times show run variation, so these samples
are costs of the fixtures rather than a precise isolated arithmetic slowdown.
The active timing budget is determined by the prescribed CPU fixture geometry;
GPU state controls completion, with no production readback scheduling.

Boundary storage stays 913,076 B for 48 fixed slots, or 913,088 B with GPU-sized
sources; the edge list is separate. Maximum actual-composition binding count
is three. Typecheck and focused lint pass. Default tangential behavior and all
previous eight boundary/solver groups remain passing. No live consumer changed,
so the existing physical outcome is still 73/32/4. The thermal column model,
material transport/localization, physical rupture and final interactive pacing
remain open.

| Normal-resistance evidence | SHA-256 |
|---|---|
| `hardware-membrane-normal-level-0.json` | `2ccdb2a7fedfed1daf1a55101fd62456cb0cbca8a0f64bc5ff82f9716c1dc354` |
| `hardware-membrane-normal-tangent-preservation-level-0.json` | `f6493f7019761e60344fe9f3a7349e2d623027d14c5cf3a5f7b9aa1912af911d` |
| `hardware-membrane-normal-boundary-level-0.json` | `78e8b452fde12196d9647c09fd533a54367f7befdfee9eb62f29f87285043403` |
| `hardware-membrane-normal-combined-level-0.json` | `1d74295254a58e7696f064269b8bc7c4ced01af3c840a0331a9dc2298f93aec1` |
| `hardware-membrane-normal-capacity-level-0.json` | `3eaea06f80e499c32f58bfb1e5128621e621ad2726f5d4baa4df74263a6057ec` |
| `hardware-membrane-normal-boundary-preservation-level-0.json` | `9ce308a4138f41ee08418504850b379cee53116ddca2c4ce1eda855ec6517fb5` |
| `hardware-membrane-normal-geometry-level-3.json` | `7bdeae0e5b88a358efbd4228548c627801f4aabb53e8700035851d0a080d8e93` |
| `hardware-membrane-normal-geometry-level-8.json` | `cbce5a9416b9a8374d0dcbc8039dab8f58f23649b23cb5046f3d2b122ece321d` |
| `hardware-membrane-normal-geometry-level-9.json` | `af136a70c668b6554c6cc4a108344fd41aa3f61e469eaa063a93bc38ce090d8b` |
| `hardware-membrane-normal-geometry-preservation-level-9.json` | `0a3707b0331256b5014c5f5e82cfbfca32016f58e8490fb9237104a9fc554490` |
| `hardware-membrane-normal-final-capacity-level-0.json` | `8c975ccb12515acab8c832734d09bd250d449d505187bddcf80c42968f45cb00` |
| `hardware-membrane-normal-final-geometry-level-9.json` | `0b115b6926e072a22bd7bba8aca52138dd9bb9ccc3ac316eeef17d964cace5a5` |
| `harness-gpu-membrane-normal-final.js.map` | `269b98c7b97b94c8ec64648b10cd87ae7e9b7870ab99e139ba0679cba47bb77c` |

## GPU membrane force transaction

The new isolated `systems/membraneForces` combines the tested projection,
normal/tangential contact, internal/applied pressure and equilibrium builders.
`gpu-membrane-forces-final` is the final frozen bundle; the task harness exposes
`runMembraneForcesCheck(level,label,allocatedSlots,lifecycle,occupiedSlots)`.
Source lists, geometry, all reductions, completion and publication run on GPU.
Readback observes fixed submissions; it never selects a production work budget.
The coefficient normalization and lifecycle contract are in `GPU_SYSTEMS.md`.
These tests prescribe loads and material coefficients, not feature patterns.

The final eight `runComputeDispatchGateCheck(label)` groups cover inactive and
active dispatch, a partial final workgroup, multidimensional workgroup barriers,
a producer changing its consumer's indirect size, repeated kernels under a
second condition, zero length and restoration on disposal. The helper uses
12 B per target and retains original invocation indexing. The four-target
fixture uses 48 B. The initial numerical run passed; TypeScript declaration
errors were then fixed and the final eight groups pass with typecheck/lint.

The transaction passes 19 lifecycle/equilibrium groups at L3 with three occupied
plates. The fully occupied 48-plate L3 witness also passes all 19 groups in
`gpu-membrane-forces-terminal`; the final controller changes only source-dispatch
restoration at disposal. At L5 the same checks additionally observe partially
completed pressure assembly. Unequal areas, normal and tangent contact,
complete-only output, reset, duplicate/pending requests, all 32 sequence bits,
upstream/parameter/solver failures, zero loads and an empty world pass. All
completed repeated outputs are bit-identical.

For mixed prescribed mantle and pressure loads, an observer forms the physical
unscaled equations from completed child matrices and solves them by independent
double-precision pivoted elimination. Relative amplitude error is 2.020e-11 for
three occupied L3 plates, 1.709e-11 at L5 and 2.071e-10 for 48 occupied plates.
The original physical-equation residual and supplied/resistance power agreement
also pass 1e-6. The component quadrature tests remain independent of this
composition reference. Common rigid rotation with unequal areas has relative
error about 4.44e-8, including normal contact.

An initial 512-tick extreme-contact fixture at 48 occupied slots was still
solving. Later cases then violated its immutable-source contract by changing
fields; their cascaded failures are retained in the raw record. The corrected
observer submits the full fixed 4,096-iteration contract and resets between
cases. The same operator converges in 1,480 iterations, amplitude error
4.390e-8, with unchanged internal 1e-10 and independent 1e-6 gates. This is a
slow-convergence limitation, not a performance pass. Three occupied plates
need 57 iterations in the same strong-contact test.

All five full-grid groups pass with 48 occupied slots at L7/8/9. A separate
single global plate tests the known continuum solution: rotation follows the
prescribed mantle, while each deformation coefficient is
`(m/5 - 2*q/5)/(1/5 + 0.2*11/5)` for degree-two pressure `r.Q.r` and membrane
coefficient 0.2. Relative solution errors are 1.428232e-5 / 3.548533e-6 /
2.923160e-6. Unused slots remain exactly zero. Fully occupied mixed loads in
final timed runs converge in four/four/three iterations at L7/8/9 and every
recorded timed transaction reaches a valid completed publication.

| Configuration | Submitted batches | GPU ms, three samples |
|---|---|---|
| Initial all-indirect gating, L9, 48 allocated / 3 occupied | 512 | 512.714 / 514.175 / 512.900 |
| Hybrid gating, same L9 fixture | 512 | 248.549 / 246.438 / 248.445 |
| Final L7, 48 occupied | 152 | 336.336 / 321.406 / 286.696 |
| Final L8, 48 occupied | 224 | 506.095 / 374.664 / 582.643 |
| Final L9, 48 occupied | 512 | 789.364 / 811.737 / 741.879 |

These budgets include completed idle batches; they are whole fixed submissions,
not a per-active-iteration estimate. The hybrid uses indirect gating only for
barrier kernels and opaque source producers, and ordinary shared body gates
for the remaining owned kernels. It preserves every numerical result and
reduces scratch by 320 B. Later fully occupied L9 runs varied from approximately
771–796 ms to 1,375–1,587 ms before the final samples above. No outlier is
silently removed: all raw records are retained. RTX4090 utilization remained
93–95% after the task page completed during investigation and 77% after the
final queue, with P0/2,685 MHz graphics; this task browser had only its completed
diagnostic tab open. The workload behind that utilization was not identified
or modified. These observations prevent attributing the timing variation solely
to this change or claiming controlled final performance.

Final L9 submission costs 23.6 / 22.0 / 23.7 ms CPU, queue completion
807.3 / 835.4 / 763.5 ms, and maximum GPU batches 14.387200 / 18.033664 /
11.676672 ms. Each maximum occurs in the first source/init/assembly batch.
The final assembly/matrix/solver-initialization batch costs 4.026368 / 3.637248 /
4.931584 ms. Per-batch GPU timestamps are included in the final raw records.
There is no rendering in these measurements and no final pacing claim.

The force system including child scratch uses 15,804 B for three slots or
2,222,604 B for 48; the L9 diagnostic separately allocates 25,165,848 B for two
edge lists and 16,811,568 B for prescribed input fields. Six storage bindings
is the measured maximum of the composed system. No live pass or buffer changes.
The unchanged 19 equilibrium, seven projection/equilibrium, eight combined
boundary/equilibrium and 15 pressure groups all pass in the final bundle.
Docs typecheck and focused lint pass.

This checkpoint is isolated. It does not change the latest physical suite
73/32/4, choose a column/thermal GPE model, evolve material deformation, localize
or rupture plates, remove the live CPU bridge, or satisfy final interactive
performance. Those gates and all expressly deferred physics remain open.

| Force-transaction evidence | SHA-256 |
|---|---|
| `hardware-compute-dispatch-gate-level-0.json` | `825b714b853471966e82977ba1eb2fbf99b8629f728483ec53150385329086a3` |
| `hardware-compute-dispatch-gate-final-level-0.json` | `4e5f0b8e41d6d9c2eeacdc0347a5dfea20f228954329f6906bcf43dfbdb8a851` |
| `hardware-membrane-forces-level-3.json` | `fee4f18dfea6dbc34158428be273118fc4d03a3f13ec53f4f9b45e36fb59621f` |
| `hardware-membrane-forces-capacity-level-3.json` | `e662819339ca1002d84081b5cc6756daed68d1cb9cca1eb9bc693b6773a9c77b` |
| `hardware-membrane-forces-sphere-level-9.json` | `dc89c7dc6a0daacd1eeac39fe94a3a6318d4f90d3ef10bf166ad9210e57d040b` |
| `hardware-membrane-forces-hybrid-level-9.json` | `1453efa7862b71ef7daa6a62e8563fb3ead749e66ad1a0d21d5ced45493287c4` |
| `hardware-membrane-forces-occupied-level-3.json` | `bd3043b2f737f51fd1f516f7eb563b144af72e8ad80590cc852ac9c8f9d7bd2b` |
| `hardware-membrane-forces-assembly-level-5.json` | `2c5dc4b59e6c50b40f3e7dde794c63a50e795f63ce20f8700deb25f7b8d3e876` |
| `hardware-membrane-forces-occupied-level-9.json` | `7ea9e80c599a876fe5d76bc04562320498b84217089e58f7cd9be18ba7445d33` |
| `hardware-membrane-forces-terminal-level-3.json` | `9e3bb138d20fb75bb0555cf52cc03ed2a80ff2160453526911dc599666dfd2af` |
| `hardware-membrane-forces-timed-level-9.json` | `e38002cac5381a85dd5a9bec06b0e09e21c79d1d7e8f8495c6640a99072fd174` |
| `hardware-membrane-forces-final-small-level-3.json` | `0d0c7af3ed21181638f4c03e269c32f236eb16a3f18bce884f2612f858b43d17` |
| `hardware-membrane-forces-final-level-7.json` | `8d2bf3e77ffa8a47648836427b3951254889b7d7f4224c93adf66bc4e4d6bc5b` |
| `hardware-membrane-forces-final-level-8.json` | `107e3d69973918495e011914e99cc337468932e592977aa59fe4cccb2022c996` |
| `hardware-membrane-forces-final-level-9.json` | `5b87f78fc591334de06c6221057ffde1b1b77c34867bb6213a928a0f6605a540` |
| `hardware-membrane-forces-balance-preservation-level-0.json` | `a6d9b91e3466bc470486e36c1eb0f3b6baac282a9f80b94fe40e649d7b1e041f` |
| `hardware-membrane-forces-projection-preservation-level-9.json` | `f59bddc95afb0986539988e18ea4c66ae26135e4e5eae62ee239d51833e84edc` |
| `hardware-membrane-forces-boundary-preservation-level-0.json` | `9a276defc753f1c85d2f367c5cca59db0313f9cd0b661fe1c27d40e8adffd498` |
| `hardware-membrane-forces-pressure-preservation-level-0.json` | `f84496ad7fc23b7c143059a457fd11bccbbf31e5acac3b2c574191a0d9b64a3b` |
| `hardware-membrane-forces-device-during-final.txt` | `9f218365f56df43dc76911320151931a63588c38c8f43ce20cf480e1cf5096a1` |
| `hardware-membrane-forces-device-after-final.txt` | `9d884c6f753b3325ef3613aa755305f9075cdd7606727f8b4e5bd9eebf9355f7` |
| `harness-gpu-membrane-forces.js.map` | `4ada8de5dfd41917ddd3dc65028e753020aebaad0c66139350e4b3079552c80c` |
| `harness-gpu-membrane-forces-hybrid.js.map` | `900bd6452f0a32c843db28134f6577edc03cdba30d08f190f84afe8c2f34898f` |
| `harness-gpu-membrane-forces-occupied.js.map` | `1faa58031a1dc243240da3394897802fc70c9d56b975ec215903fc1d510ffdc8` |
| `harness-gpu-membrane-forces-terminal.js.map` | `dc876b68f38c6e31cc4beebe64e7ccdecb158da1bc5ec9711f17355183fd83f8` |
| `harness-gpu-membrane-forces-final.js.map` | `fe0cdf05ccf8b6238f933ad52a38b7a9f66148df57877bef8f3b76ee9fc5b120` |

## Membrane trajectories and conservative face-flux geometry

`runMembraneMotionCheck(label)` in frozen `gpu-membrane-motion-canonical`
checks 88 prescribed samples, including rigid rotation, diagonal deformation,
coupled velocity, positive/negative time, zero time, an isotropic null mode,
unit scaling, cancellation and invalid maps. This is isolated geometry for
material transport, not a live transport implementation or fracture model.

Independent 256-step RK4 integration of the spherical velocity and continuity
equation supplies trajectory and area references. A separate 24-point Gaussian
edge integral checks the normal flux; 16-by-32 sphere quadrature checks the
represented map's total area. Full versus two half steps checks time subdivision.
All 88 groups pass. Maximum trajectory error is 9.981e-8, relative area error
4.848e-7, normalized flux error 4.259e-8, global area error 1.732e-7, split
trajectory error 1.909e-7 and split area error 8.036e-7. Six cancellation cases
retain the expected weak flux exactly, including about 9.537e-11 at face angle
1e-4. Oversized/nonfinite maps are rejected by their validity flag.

The first implementation passed the numerical references but failed four
bit-exact face-reversal checks in a low float word. Canonicalizing endpoint
order before paired arithmetic fixes those checks without changing their
threshold or discarding the low word. The original failure is retained as
`hardware-membrane-motion-level-0.json`. Three TypeScript tuple-cast errors
were corrected with an explicit three-row mapping helper. Final typecheck,
focused lint, exact repetition and every face-reversal check pass.

The final two-binding diagnostic has 18,304 B of fixture input/output, no new
live buffer or pass. Three 128-evaluation samples take 7.235584 / 18.735104 /
8.815616 ms GPU; CPU submission is 2.1 / 1.3 / 1.2 ms, queue completion
21.6 / 32.2 / 16.5 ms, and maximum dispatch 0.086016 / 3.198976 / 1.695744 ms.
The previously observed device contention and variation remain relevant; these
are costs of the 88-sample full/half-map/flux fixture, not a material-world or
rendered L9 benchmark. Physical 73/32/4, live deformation/localization/rupture,
thermal column consistency and final pacing gates remain open.

| Motion-geometry evidence | SHA-256 |
|---|---|
| `hardware-membrane-motion-level-0.json` | `8d724675269a9383ef60aa9d1904b7b3169591ec9df34817fbd93780932cfdc5` |
| `hardware-membrane-motion-canonical-level-0.json` | `d3fa37846b00208de2e69c56f6f35f4e3fda11938a8ddb71e691935bdcfcbea4` |
| `harness-gpu-membrane-motion.js.map` | `172fc4b5de8b4c71fd60b4e6f667889f05378a8cf4e3b5fa4e152363cbe33692` |
| `harness-gpu-membrane-motion-canonical.js.map` | `dfac11fc49207b7697a3f9bcbc6a1c00ae32903343f8c3171f4a6f85df0ce013` |

## GPU membrane pose, conservative material transport and interval bounds

The final frozen bundle is `gpu-membrane-material-final`. These are optional
components: live scenarios and interactive scenes retain the previous force,
deformation and fracture path. The full L8 preservation run reproduces every
check name, value, target and outcome from `hardware-geometry-full-level-8.json`:
**73 pass, 32 fail, 4 deferred**. Total measured runtime is 335.629 s, not a
speedup. L9 collision retains all 11 checks. Existing rigid movement retains
uniform/variable columns, with all inventory errors below 9.07e-9. No physical
feature mismatch or final rendered performance gate is closed by this work.

Reproduce with `runMembranePoseCheck(label)`,
`runMembraneTimeStepCheck(level,label)` and `runMembraneMaterialCheck(level,label)`.
The fixtures use the actual system builders and existing conservative mover.
`gpu-membrane-pose-fixed` contains pose and original motion preservation;
`gpu-membrane-material` contains the initial adapter and full legacy suite;
`gpu-membrane-bounded-material` adds GPU intervals and provenance;
`gpu-membrane-bounded-shared` extracts repeated face arithmetic; the final
bundle adds two-plate contacts and correct bound timestamp capture. Device:
hardware Windows Chrome 158 / RTX 4090, not SwiftShader.

All 12 pose groups pass over 48 slots: arbitrary material frames, 1/4/16/64
subdivisions, exact zero rigid increments/rest coordinates, weak strain down
to a 1.243e-17 map increment, repeat identity, zero time, invalid input excluding
all publication, and recovery. Maximum trajectory error against independent
512-step RK4 is 3.211e-6 after 64 subdivisions (unchanged threshold 2e-5).
The original 88 motion groups still pass. The initial reset incorrectly
returned void atomicStore, which WGSL rejected; an explicit function body fixes
it. Failure text/source are retained. A bound loop initially failed TypeScript
named-loop inference; an ordinary local loop resolves the compile-time issue.

All 12 interval groups pass at L3/L8/L9. Independent CPU tangent-azimuth sorting
constructs every dual polygon without the GPU's dot-score/slot ordering.
Maximum perimeter errors are 1.254e-7 / 7.413e-7 / 2.340e-6. Mixed-rate GPU
intervals are 0.4426094 / 0.01328752 / 0.006622382 Myr, with outgoing bounds
below 0.5 and interval errors below 6.87e-8. Rate multipliers 1e-8 and 1000
inversely scale time. Invalid active fields publish zero time; inactive garbage
is ignored; repeats/cached geometry are exact. Every selected interval passes
the pose accuracy domain. The positivity derivation uses the correct maximum
linear reconstruction of twice the cell column, not the preliminary 1.5 bound.

All five full-mover groups pass at L5/L8/L9. Rigid, strain and coupled motion
are compared with independent inverse-flow RK4 and density `|M^-1*r|^-3`.
Every case carries passive provenance. Two adjoining plates share a continuous
velocity field in the sharp-contact fixture; 16 full GPU-selected intervals
preserve all rock/tracer inventories, keep values nonnegative and tracers
inside their columns. No readback selects physical time. Rejected poses
suppress the whole move/copy transaction, preserving every material/tracer word.

| Level | Smooth steps over 0.2 Myr | Coupled inventory error | Density RMS error | Moment error | Sharp rock / tracer error |
|---|---:|---:|---:|---:|---:|
| 5 | 4 | 1.978e-9 | 2.47622e-4 | 7.76999e-4 | 6.303e-9 / 5.580e-9 |
| 8 | 31 | 7.139e-10 | 2.81290e-5 | 2.02447e-5 | 8.371e-10 / 8.810e-10 |
| 9 | 62 | 6.274e-10 | 1.29365e-5 | 1.42862e-5 | 1.967e-10 / 1.937e-10 |

Reference RMS deformation is about 0.008147 at all levels. Maximum rigid
uniform-column error is 7.391e-6 at L9. These test discretization/conservation;
the outstanding physical feature targets remain open.

Optional state is 3,840 B motion rows + 3,076 B pose scratch + 24 B move/copy
gates + 48 B interval state = **6,988 B**. Diagnostic provenance is a separate
existing allocation (33,620,000 B at L9). The fixture submits 12 passes: four
interval passes, clock selection, three pose passes, and two gates plus
move/copy. After initialization the two geometry data passes dispatch zero work.
The mover remains at eight storage bindings; pose/bound stay below that limit.
Default worlds allocate none of these optional mechanics rows.

Initial `hardware-membrane-bound-level-*` timing rows are invalid: renderer-owned
timestamps blocked the custom observer, yielding empty groups and zeros. They
are retained but excluded from cost claims. The final harness disables that
conflict. L9 cold bound cost is 1.014 ms GPU, 34.7 ms CPU submission and 700 ms
through compilation/completion. Warm 128-call runs cost 21.516 / 19.005 /
21.760 ms GPU; largest grouped call 1.319 ms. These are contended diagnostic
costs, not controlled rendered frame measurements.

A pure shared face-flux function reduces L9 move shader text from 770,473 to
327,171 characters with no added resource/pass and identical one-plate check
values. An initial nonalternating comparison showed 21.48–22.57 versus
39.30–40.64 ms per eight moves. Three subsequent alternating pairs, reversing
order in pair 2, distinguish that timing variation from a repeatable regression:

| Pair | Inline CPU first submit, ms | Shared CPU first submit, ms | Inline GPU, eight moves (three trials), ms | Shared GPU, eight moves (three trials), ms |
|---|---:|---:|---|---|
| 1 | 721.5 | 457.5 | 39.547 / 40.065 / 38.770 | 40.075 / 37.681 / 40.893 |
| 2 | 723.9 | 444.0 | 40.531 / 41.422 / 41.151 | 39.399 / 39.480 / 40.547 |
| 3 | 635.6 | 443.5 | 37.795 / 39.323 / 39.306 | 40.533 / 39.821 / 39.297 |

Median first CPU submission falls from 721.5 to 444.0 ms; warm GPU medians
are 39.547 and 39.821 ms per eight moves. Keep extraction for CPU construction,
without claiming GPU speedup. Driver cache is warm in pairs 2/3; completion
times are not fresh-device compilation. Final two-plate L9 cold move: 434.5 ms
CPU, 2,885.3 ms through completion, 5.495 ms GPU including geometry setup.
Warm eight-move trials: 40.813 / 35.434 / 40.383 ms; largest grouped move 5.897 ms.
Other device activity remains a measurement limitation, captured in the device
snapshot. Actual interactive cold/warm pacing, river/plate/fracture events and
fully GPU-authoritative live physics remain required.

Artifacts below are in the task data directory used throughout this report.
Source maps retain the exact frozen diagnostic TypeScript.

| Artifact | SHA-256 |
|---|---|
| `hardware-membrane-pose-reset-failure.txt` | `d52601f69bf8484f55b421c9807b042b33e200879fbf5d525853f86551781c34` |
| `hardware-membrane-pose-fixed-level-0.json` | `58013ac8df04dec84b9b0c76f8e78d25b705e62739a04e65afb8a4419b4d1cb1` |
| `hardware-membrane-pose-motion-preservation-level-0.json` | `dd33b5df12bd3809fd6a68234caae7712467b5fe0746715faef49cee820f26ae` |
| `hardware-membrane-material-legacy-movement-level-9.json` | `e5a65416b0c0a5edcf5f04787f0573d6715112a17a55282f559e15fecbaf1102` |
| `hardware-membrane-material-legacy-full-level-8.json` | `1c073467988925343d785ada9d5e66135058af2c05896c8eac6411dfac1ccfbd` |
| `hardware-membrane-material-legacy-collision-level-9.json` | `7f02576e521e943b93d911601e2abb4bda60788d1558eb52daf602588cc9cfb5` |
| `hardware-membrane-material-device-after-comparison.txt` | `6fd703b56f7d26c3b84635f7ffa01444997ced79bb295e9b3d74ab4010b3e3bf` |
| `hardware-membrane-material-level-5.json` | `e6ed8cbb4500e0c6de67aec475f76ae763a7bf8b19aaf3bb2d4ee8c4789dbf68` |
| `hardware-membrane-material-level-8.json` | `d155dc2eb7089fcb97db3950f975f8a0f51f415442659d89010cbf53cfbeb4db` |
| `hardware-membrane-material-level-9.json` | `6520983945cf13d2eb07a0649af14ad5a3de20e1fd6dcdcce6771a3060e8c675` |
| `hardware-membrane-bound-level-3.json` | `ac4362bc0e765c0569fc963a30a54794b4e567f8abc9c988290ad2b9ddc63e26` |
| `hardware-membrane-bound-level-8.json` | `ebe5b00e1fd8cc50a66fd685b1045a5d214540929e7df85a05059dd626dfa7db` |
| `hardware-membrane-bound-level-9.json` | `fdd7b84042df7e793b4be7513ce024cd17cc559edf69abf72ef3f62cc684aecb` |
| `hardware-membrane-bounded-material-level-5.json` | `afe9c5e7a18138a760ee5df75758fde43fd138437255969674eee03f5cbf96d1` |
| `hardware-membrane-bounded-material-level-8.json` | `0c589c392ca17b3b6dc6ae8f62e2dca618b7989a96ebbf583034e7f140f21d11` |
| `hardware-membrane-bounded-material-level-9.json` | `1b2ec9b9dc99a5f158503afedf7a9b5823e16c0cdc97ab2083c484e40b8394b6` |
| `hardware-membrane-bounded-shared-level-5.json` | `63514e8f6c30acd01b39b1eef34148ddd1e250a0f8634360b62bd18102b37f84` |
| `hardware-membrane-bounded-shared-level-8.json` | `bab9808ddf0a2df929691f36bb26c50c373ec97bdf8602f1642b5dd60175ad85` |
| `hardware-membrane-bounded-shared-level-9.json` | `4442a4c0bac2d903cb22783b23f0717d5eef00a751ec06aa5ee3e9b9fe42aeaa` |
| `hardware-membrane-bound-final-level-3.json` | `8fa5ec3f5196b7e0f7f1b9d13b917464b291d26c3827b33bf801a5c2534a8447` |
| `hardware-membrane-bound-final-level-8.json` | `2cd18deafa2883fa78c52bd6509f7040c27086eee8ebbfa7c129b6084e1b3d04` |
| `hardware-membrane-bound-final-level-9.json` | `dff909ab007bb6a061b3042982d27250683e82934d8b67533fad9959670d3626` |
| `hardware-membrane-material-final-level-5.json` | `2471b9bb0e5867a08828858154bac729d9d8d06affdaffe07232cf259c4f7d57` |
| `hardware-membrane-material-final-level-8.json` | `9c69c421234be71efbabadaef09c578ae979c4c24313a93e2494f4823cdea1b3` |
| `hardware-membrane-material-final-level-9.json` | `fe5c0e21e1a940793e39222a1a8254c2e1273e20671e6fd8653ef2c3ad508539` |
| `hardware-membrane-sharing-material-pair1-level-9.json` | `cd8d7063539071b1cfd0d36c6ea4ec1e52ebe5ec6e9f14d8d5ab4c0884b27045` |
| `hardware-membrane-sharing-shared-pair1-level-9.json` | `61701f4439b4cf604991eb78daf5d1b7848c17b0d3c9b63add98aca3ad2a670f` |
| `hardware-membrane-sharing-material-pair2-level-9.json` | `a313aa0c898c3a39b677e8d4c2c64748311c2c5755ed8d5dd33bee3fab97c802` |
| `hardware-membrane-sharing-shared-pair2-level-9.json` | `1ada53599e81da3e014ceb0fbd6393ba7c9fe29e1b7141b73013fe00a700e91d` |
| `hardware-membrane-sharing-material-pair3-level-9.json` | `5edbbd07f23fc6ce608fe69a332dd15f668b6c646cd954f4395e83d14c1e22c8` |
| `hardware-membrane-sharing-shared-pair3-level-9.json` | `a6f2494d6b7ec2bf8b12ead1294e807e88ed323b19eb4d42387ec04dac2b7f29` |
| `harness-gpu-membrane-pose.js.map` | `a0cdcf22e049b6e36b97884573c7131d3a91a283547b2cd624af0f40360a5a8e` |
| `harness-gpu-membrane-pose-fixed.js.map` | `11cd3b951740a7077185e9905c12d62fd92783ef4fe8abfac7d11094cc179beb` |
| `harness-gpu-membrane-material.js.map` | `1a0fc3177a23271fae00e11fd19cb605846685a30e75d2e7192ea7d069895ee3` |
| `harness-gpu-membrane-bound.js.map` | `e5caf3ba48c0a829f1ab133438e843f4721342ad58e364bdc4418d5a532b60e4` |
| `harness-gpu-membrane-bounded-material.js.map` | `abae4116c5e6c30aabb0819e2b4ccf4f4e7f98bd06da73e5e3f649e6155982d2` |
| `harness-gpu-membrane-bounded-shared.js.map` | `94af86f41dae3488a27ac6825d6b888e5ddbe815e49cf435b3adb87e1b22e1e6` |
| `harness-gpu-membrane-material-final.js.map` | `5b88e12e808692f86259d69adc08a2dd7dad65fd374feaf4cc4c4fb2c24c2f19` |


## Plate-cooling moment constitutive check

`gpu-plate-cooling` / `runPlateCoolingCheck(label)` passes all 58 groups using
independent temperature-image solutions, with Gaussian integration of both
moments and erfc. Includes zero/young/old ages, H=25/95/200 km, both sides of
F=.01, length/time-unit covariance, 11 invalid inputs and exact repeat words.
Maximum relative error 8.940675e-7; threshold 3e-6. The pure helper leaves live
elevation/pressure unchanged. No new full physical suite is claimed here;
the preceding f41ebde suite remains 73/32/4 with 11 L9 collision passes.

Fixture: 56 input samples, 1,792 B, two storage bindings, 53,169 shader
characters. Three 128-evaluation GPU trials: 5.616640 / 6.057984 / 6.102016 ms;
largest grouped evaluations: 2.359296 / 1.640448 / 2.864128 ms. These are
contended diagnostic timings, not L9 grid or rendered costs. Typecheck and
focused lint pass. Two initial unary-minus/exponentiation syntax errors were
caught before browser execution and fixed with explicit parentheses.
The finite cooling profile, common reference pressure and implicit-crust
interpretation are still not wired into live material or forces.

| Artifact | SHA-256 |
|---|---|
| `hardware-plate-cooling-level-0.json` | `3f42e4d9a2a87b2c540842e8506e404d7fbdf322572a7aaa1e5519e137993ed9` |
| `harness-gpu-plate-cooling.js.map` | `8da789c9ca85395232bbb08da07016b57dfc7f21c464bf2aa2a6bbcb1e884633` |


## Full membrane velocity at existing boundary consumers

`gpu-membrane-boundary-motion-fixed` / `runMembraneBoundaryMotionCheck(label)`
passes 20 groups: 18 rigid/local-velocity equivalences, three explicit
rigid-only omission witnesses, and exact repeated output. Pure deformation
and 70% deformation/30% spin cover closing, separating and transverse motion
for subduction, docking and gap opening. Maximum normalized output error is
8.940697e-8. These are kinematic adapter checks, not validation of the legacy
squeeze, docking thresholds or approximate slab forces as physical laws.
Those limitations remain visible before live membrane integration.

The initial witness mistakenly selected transverse rather than separating
motion for opening, so only that group failed. The corrected fixture selects
the separating case and uses properly packed material words/rest coordinates.
A TypeScript-only Node annotation fixes the final mutable-result inference
error; it does not change emitted JavaScript or the checked arithmetic.

No new live pass/storage/binding. The three-pass 18-case fixture uses 1,152 B
of output and at most five bindings. Three 128-cycle GPU trials cost
5.196800 / 5.143552 / 13.553664 ms (largest group .045056 / .048128 / 2.683904 ms).
L9 full mover retains all five groups with every measured value identical to
`hardware-membrane-material-final-level-9.json`; shader text grows from
327,171 to 336,655 characters, still eight bindings. Its cold submission is
510 ms CPU / 3,941.4 ms through completion / 27.884 ms GPU including setup.
Warm eight-move runs cost 13.192 / 13.722 / 13.305 ms GPU. This large change
from earlier timings occurs amid shared-device variation and is not a claimed
speedup. L8 ridge, collision and transform preserve every check/value/target
from the preceding full 73/32/4 suite. Typecheck and focused lint pass.
Physical feature mismatches, thermal-column selection, rupture and final
rendered pacing remain open.

| Artifact | SHA-256 |
|---|---|
| `hardware-membrane-boundary-motion-level-0.json` | `3bfb75b41587497cfdb97b46dbbcf085387b99dbe67e74b0d09a7de4ca22f613` |
| `hardware-membrane-boundary-motion-fixed-level-0.json` | `3bceca691cd763bee5bd3b0b5c6cd67d274225b968faf7043b46f68295e39988` |
| `hardware-membrane-boundary-motion-material-level-9.json` | `cc2bd011eb358abe7fe4aa59a99280543035a327f019496fbd27bd59cbf38e68` |
| `hardware-membrane-boundary-motion-legacy-level-8.json` | `f51eb2d2ad2930da0cd0a872d080072b929b66524e01bb5162a6817476a5ea78` |
| `harness-gpu-membrane-boundary-motion.js.map` | `e502b15b3e8835176387df01b80b718b5999ed76aa377786a7e47c52972f5b2c` |
| `harness-gpu-membrane-boundary-motion-fixed.js.map` | `e3519b95e1c5c7016203ecc51621f4e9163192a534d8f0d142d344f0ce8a0ea9` |


## Closed continental pressure/material feedback

Frozen `gpu-membrane-relaxation-signal`, method
`runMembraneRelaxationCheck(level,label)`, passes all four groups at L5/L8/L9.
This is a closed GPU integration using the actual force assembly/solve,
material pose, interval bound and conservative mover. No live scene or legacy
scenario arithmetic changes. Physical constants and independent degree-two
decay derivation are in GPU_SYSTEMS. Initial coefficient 1 km on a 40 km column;
10 Myr duration; requested intervals 2/1/.5 Myr. Every trial completes exactly
10 Myr, solver phase 5/error 0, positive columns.

| Level | Final coefficient, dt .5 Myr (km) | Largest continuum amplitude error | Largest rate error | Largest rock error | Temporal refinement ratio |
|---|---:|---:|---:|---:|---:|
| 5 | 0.907577818 | 0.000923481 | 0.00954767 | 2.72986e-09 | 2.042747 |
| 8 | 0.907160897 | 0.00138809 | 0.0143545 | 4.0607e-10 | 2.002527 |
| 9 | 0.907126747 | 0.00148317 | 0.0153384 | 2.15391e-10 | 2.127017 |

L8/L9 final coefficient differs by 3.765e-5 relative. Thresholds remain .004
amplitude error, .04 rate error and 2e-6 inventory error. Time convergence
uses successive amplitude differences, requiring their ratio in [1.5,2.5].
The original assertion that absolute continuum error must shrink monotonically
at a fixed coarse mesh was incorrect: spatial/time errors can cancel. This
was corrected before increasing the signal. At .1 km, L5/L8 ratios were
2.098/2.225 but L9 was .0836; all physical continuum/inventory checks already
passed. Increasing the perturbation to 1 km gives a measurable time-error
signal while retaining the same small-amplitude agreement bounds. Both
preliminary result sets are preserved. Earlier setup failures were a missing
cell helper (caught by typecheck), zero maximumSlip rejected even with zero
contacts, and a diagnostic read of a buffer before its first GPU allocation.
All were fixed without modifying physical components.

The L9 optional fixture storage is 19,015,064 B, maximum eight bindings,
512 fixed batches per interval. First sampled whole interval: 1181.9 ms CPU
submission / 1226.9 ms through completion / 215.874 ms GPU. This reused browser
shader caches and is not a controlled cold compilation measurement. Later
warm trials: 20.4/23.2 ms CPU, 226.5/461.2 ms completion, 197.314/440.742 ms GPU;
largest grouped batches 3.900/7.379 ms. L8 warm GPU 65.455/65.654 ms. Excess
completed-batch submission and shared-device variation are included. These
are integration timings, not rendered frame statistics or final performance
acceptance. Typecheck/focused lint pass. The preceding complete legacy L8
suite is still 73/32/4; no new full suite is claimed for this fixture-only
checkpoint. Deferred physics and outstanding live integration remain open.

| Artifact | SHA-256 |
|---|---|
| `hardware-membrane-relaxation-initialized-level-5.json` | `9ae8ca84a8cddc3d42c3bcbd08deb41fcc27a12e3ac8c814ef09f9657c0c3b07` |
| `hardware-membrane-relaxation-initialized-level-8.json` | `ebbc824880d70a400f03f18c98d143a2766d55c2a3fbc4e08c763245bda5ee80` |
| `hardware-membrane-relaxation-initialized-level-9.json` | `cd8975f0d5961347183bbb69534def922b9654037ee6e94fd743063da36c323c` |
| `hardware-membrane-relaxation-final-level-5.json` | `5cc21824157325fd0d25093c5204d3f8dad150dd1d39c552290ee9470df31d28` |
| `hardware-membrane-relaxation-final-level-8.json` | `5525fbba5b524f1401ca68814951d18bcff780da97e2038f50a5aaa719f74393` |
| `hardware-membrane-relaxation-final-level-9.json` | `dc6ca8db4e96aa98c867d260b862290320c82f89565ad648b12e4413156dbf4c` |
| `hardware-membrane-relaxation-signal-level-5.json` | `6547252dbaaae57030d0b8abecd007163929afaa3335b09849514f8bb17d1fc9` |
| `hardware-membrane-relaxation-signal-level-8.json` | `cd90e308a5b27570994c8a9a61d8d072ead27f5eded93e4bbe8a4f1bfb9a735f` |
| `hardware-membrane-relaxation-signal-level-9.json` | `283b0a71fa9a7ad2cc292c06446cb6250da5e1d699340c79d669104c3fc8178a` |
| `harness-gpu-membrane-relaxation-valid.js.map` | `ceecc3d9c64b853f5607f30eb591ceb04171f02850489211c5b1829ee9ec691d` |
| `harness-gpu-membrane-relaxation-initialized.js.map` | `e4336d78dc1980e45ebed8f0fa3a21cc58ccda80f1a5626d155c3c32e7d6c236` |
| `harness-gpu-membrane-relaxation-final.js.map` | `91afc898fce89d6ce2c0a98a47db1d4ccaff6175e0313188e2846495d0409732` |
| `harness-gpu-membrane-relaxation-signal.js.map` | `689fae351d1201367980586d3cd3f649a775e49c3ce94c673b006b54a953e829` |


## Consistent layered column and coupled pressure rejection

`gpu-isostatic-feedback-rejection` / `runIsostaticColumnCheck(label)` passes161
groups (159 inputs plus scaling/repeat). All nine invalid samples return
invalid/zero scratch. Independent mass balance and density integration at two
compensation planes agree within6.158096e-8 scaled error; depth independence
within1.461803e-11; three weak-thickening checks have relative pressure
error<=2.989838e-8. Their smallest input is one float32 ULP above35km.
The checks keep3e-6 value,1e-8 depth-gauge and2e-6 weak/scaling criteria.
No target patterns, continental-mixture policy or live reference calibration.

The coupled feedback now uses this helper, with the same purely continental
homogeneous density profile as before. All six groups pass atL5/L8/L9, including
invalid pressure rejection with bitwise unchanged source/material and reset
recovery. AtL9 the largest continuum amplitude error is.001470727, rate error
.015209694, rock inventory error1.13136e-10 and temporal ratio2.112445. These
meet the unchanged.004/.04/2e-6/[1.5,2.5] criteria. L5/L8 ratios2.038597/1.971398.

Pure helper fixture:15,264B,two bindings,71,963shader characters. Initial128-call
GPU trials.636928/.625664/.629760ms, largest evaluation.014336ms. Coupled pressure
shader grows3,340→74,246characters with no extra pass/storage/binding. FinalL9
first interval1147.6msCPU/1181.8mscompletion/203.515msGPU; warm25.0/22.9msCPU,
222.6/222.9mscompletion,201.013/203.094msGPU. Largest grouped warm batches
3.846/3.474ms. Browser caches and shared-device variation preclude a controlled
cold-performance claim. Typecheck and focused lint pass after removing one
unused import. Only a final explanatory comment differs from the frozen source.
The complete live suite remains73/32/4 from its prior run; no live component
changed here. Thermal state, physical rupture and final rendered tests remain.

| Artifact | SHA-256 |
|---|---|
| `hardware-isostatic-column-level-0.json` | `df3df6b25161fb2fa1dfa511086a53670870f5d8ba609ec697d7cbf60d0d9432` |
| `hardware-isostatic-feedback-column-level-0.json` | `f6ac23a0c779c1133c3d6bfb30627afce6a6c1ad14bf49c504d2d7653e0ad2c0` |
| `hardware-isostatic-feedback-rejection-column-level-0.json` | `8af12d79f8612a591d5090a7db3747a75a71319586d6ac7810c73d27a9474d0b` |
| `hardware-isostatic-feedback-level-5.json` | `ff196b8bc8e4dbdfcfbd71b921d305e132a764a0e07d21950b4762fbea1c1fd3` |
| `hardware-isostatic-feedback-level-8.json` | `c95321a628a004febb485f0172b1127559149c1c8bb5922a3dca50351f58fbc4` |
| `hardware-isostatic-feedback-level-9.json` | `5924aedd1ede6c90e0db39658bdd32e906d648cb4884fb12e1de0df5bf7c7268` |
| `hardware-isostatic-feedback-rejection-level-5.json` | `ba18068bce9989122f1aac791009784834cafe01e3228169a7ce763a68c1ed4a` |
| `hardware-isostatic-feedback-rejection-level-8.json` | `00edd2b5a112b96b0d887e8f50987d607ca3f53344a44b90dea5a65a07ccf2c0` |
| `hardware-isostatic-feedback-rejection-level-9.json` | `79e17f542e42293ca00991258ce8d4c32f9922538aa179f533fb6e1e952b887c` |
| `harness-gpu-isostatic-column.js.map` | `5cd943962ed5d7d6258e182fae4f72bb3eefe2acd50febec6f5f59abdcb1c328` |
| `harness-gpu-isostatic-feedback.js.map` | `663ee7426978c333fa7fd8a85dba24bee15b607c103828ad473c884447d0ef3a` |
| `harness-gpu-isostatic-feedback-rejection.js.map` | `f44ea1bee831109e40d2f55951936d7184e4505074607c541cfb5f783cb8dcd0` |


## Pressure assembly: shared face work and bounded batching

Final source `gpu-pressure-selected-complete` uses one face worker for all eight
modes and 65,536 faces per batch. Geometry/source data are reused; mode-specific
Q60 sums stay separate. No source buffer/binding, physical law or tolerance is
added or changed. At 48 slots, workgroup scratch384 -> 3,072B; persistent operator
storage stays6,180B. L9 pressure batches384 -> 48, feedback solve budget512 -> 176.

The original, batching-only (32,768/65,536/131,072), specialized pressure geometry,
all-mode8,192 and combined variants were measured independently. Specializing
unused geometry alone preserved all values but did not establish a GPU speedup.
The final forward/reverse comparison pairs3/4 use the original source versus
all-mode65,536, fresh pages in opposite order, same inputs and hardware device.

| Measurement | Original | Selected |
|---|---:|---:|
| L9 pressure assembly GPU median (6 samples) |71.185408ms|10.881536ms|
| L9 pressure assembly CPU submission median |3.50ms|.65ms|
| L9 pressure GPU range |71.063552–92.878848ms|10.868736–11.099136ms|
| Largest grouped pressure work |2.527232ms|1.642496ms|
| L9 warm closed-feedback GPU median (4 samples) |189.288848ms|75.045968ms|
| L9 warm closed-feedback CPU submission median |24.00ms|10.25ms|
| Largest grouped warm feedback work |3.468288ms|3.485696ms|

Feedback first samples include compilation/setup and are excluded from those
warm medians. Pressure fixtures already perform their physical checks before
timing. Source-shader size99,407 -> 96,035characters for the three-owner sphere;
four bindings unchanged. Raw exploratory runs show large shared-device variation;
one device snapshot reports60% GPU utilization, RTX4090/driver610.88. These are
bounded compute measurements, not actual render/frame-drop or final performance
acceptance. No other workload was administered.

Exact case-value comparisons preserve the original whole-sphere pressure and
closed-feedback results. Fully occupied L9 force cases also match the previous
`hardware-membrane-forces-final-level-9.json` exactly; fresh GPU timings
95.740928/95.664128/95.632096ms (176 batches) are not paired with its old timings.
All171 tangent +171 normal edge checks, eight mixed-contact groups, 19 force
lifecycle groups, five L9 force groups, four pressure groups atL7/L8/L9 and six
feedback groups atL5/L8/L9 pass. Expanded65,537-edge pressure fixtures pass all15
groups at3/48 slots, max quadrature error2.515508e-7 below unchanged2e-6.

The first final small-fixture run failed only its partial-publication assertion:
8,193 edges now fit in one batch. Expanded the source to65,537 instead of changing
the assertion/tolerances; the final one-edge workgroup and intermediate/reset/idle
publication checks all pass. The14 passing checks and failed assumption remain
in `hardware-pressure-selected-final-small-level-0.json`. Typecheck also caught
an accidentally removed workgroupId import, restored before the final GPU bundle.
Final typecheck/focused lint pass. No live path changed; the previous full legacy
suite remains73/32/4. Final rendered pacing and feature completion remain open.

`pressure-assembly-measurements.json` records66 raw/result/source-map artifact
hashes, timing derivations, exact-comparison outcomes and the device snapshot.
All raw proof is under the task evidence directory. Key artifacts:

| Artifact | SHA-256 |
|---|---|
| `pressure-assembly-measurements.json` | `14cb09c3b9ce58f98c58ec54f37a84fa510ab21799cdd57345cfc9b387b2d372` |
| `hardware-pressure-batching-device.txt` | `c62f67aead1c25030ffaef58ba7d76f3a9685776e63630386509905142816148` |
| `hardware-pressure-selected-complete-small-level-0.json` | `18c6c1f3410cfb941b9fbdd37d7f36d954e743e752377d12d53f469db57cf44e` |
| `hardware-pressure-selected-complete-capacity-level-0.json` | `4b5fe22fa18840634882e4dd178a974ec3d0d824c2068e575ea5fc03b38663a4` |
| `hardware-pressure-selected-final-small-level-0.json` | `07b71bf9040e9e465352f7a1e07e9081a12dabd498e4504e213f262539eb8fb6` |
| `hardware-pressure-selected-final-sphere-level-9.json` | `8ebdaa2979cdb91d0f7cf4fb87e58255042ef436d28de88a97a644d2bcdbf7dd` |
| `hardware-pressure-selected-final-feedback-level-9.json` | `bc7bc1605a0fa12d5d26cead87aed0c0a5aefbd13b0c592c6227612e3f56788a` |
| `hardware-pressure-selected-final-lifecycle-level-3.json` | `878178290f97d01b1ef05a29ae89b5e3ba83d2a58c078f34c3fbd5c4f363e612` |
| `hardware-pressure-selected-forces-level-9.json` | `fa3f33caa671293385947a862897203cb5a68a11d30cf8cb8111a3d4880d368e` |
| `harness-gpu-pressure-selected-complete.js.map` | `4cf5ec2e46515b5523ef6ae381d6f19403ba1601a35e2e2660c837425d4c4fe5` |


## Local constant-strain membrane element

`gpu-triangle-membrane` / `runTriangleMembraneCheck(label)` passes128 groups on
hardware WebGPU. The helper uses an orthonormal element frame; the reference
uses a Cartesian projected velocity gradient and barycentric basis. Checks
include force/work consistency, force/torque balance, reciprocal work, rigid
motions, scaling over eight length decades, weak rates down to1e-10, zero
viscosity, seven invalid inputs/overflow and exact repeat. Maximum scaled
errors: action8.585175e-6, power4.368565e-6, divergence4.947462e-7,
work1.794646e-5, force balance3.240692e-7, torque5.311229e-6. Largest normalized
rigid power3.920692e-10; numerical inputs/rates are float32, so exact arithmetic
invariance does not imply bitwise zero for independently rounded rotations.

125 inputs,20,000B,two bindings,8,258shader characters. Three128-evaluation
GPU trials.685056/.669696/.692224ms. Typecheck/focused lint pass. No live path
changed and no new whole-scenario suite or rendered timing is claimed. A local
operator alone is not a compatible field solve, nonlinear rheology, fault
selection or rupture implementation; these remain required before integration.

| Artifact | SHA-256 |
|---|---|
| `hardware-triangle-membrane-level-0.json` | `1c882727f35576f9f647ede11e4f11d9712ba247c28e8265f7a26399cac42b84` |
| `harness-gpu-triangle-membrane.js.map` | `7cff5b0f64f79c016ac8b8e89bc859457481e7a8f9c0d7f172bc51382703525d` |


## Spherical local membrane assembly evidence

`plateTriangleMesh` builds immutable positions and oriented incident triangles
on the actual folded grid. `plateMembraneOperator` gathers each node's six/four
incident elements and projects input velocity and output action tangentially:
`P*K*P`. Face viscosity must be nonnegative and cyclically invariant. There is
no floating-point atomic scatter. Each element contributes one third of its
positive power to each incident node. These are operator scratch outputs, not
published motion: inputs remain frozen, uninitialized geometry cannot complete,
and invalid element data rejects the transaction. No local force solver,
pressure/basal model, plastic law, rupture selector or live path is added here.

Topology passes at L0/L3/L8/L9 against independent CPU polar-angle ordering,
including all folded seams and six four-neighbor cells. Every face is positively
oriented and present at all three corners; exact Euler counts hold. L9 has
1,048,578 vertices and2,097,152 faces. Spherical area closes to4*pi within8.1e-14
relative; cached-position error is at most2.850e-7. Reinitialization is exact.
The L9 cache costs67,240,008B; three setup passes measure.225280/.223232/.223232ms
GPU. First CPU submission was78.2ms, including shader preparation; this is not
an isolated cold GPU compilation measurement.

Nine operator groups pass at L3/L8/L9. For the unit Frobenius-norm degree-two
strain mode, continuum power is88*pi/5. Relative energy errors decrease
4.1162e-2 ->4.13284e-5 ->1.03917e-5. Largest work discrepancy4.1341e-7,
normalized tangent-action error2.251e-7; uniform-viscosity reciprocity error
9.041e-9. Spatially varying viscosity changes action by45.8–48.6% while retaining
work and symmetry (largest relative errors6.736e-8/6.758e-8). Rigid rotation has
normalized float32 residual power at most5.462e-10, below1e-7. Zero velocity and
zero viscosity are exact; negative viscosity rejects and reset recovers exactly.

L9 operator scratch is16,810,008B plus16,810,000B for the fixture's input velocity;
the geometry cache is separate. Three passes/application, five storage bindings,
16,843 shader characters. Final16-application GPU trials13.331456/13.256704/
11.386880ms show contention; earlier trials with the same operator source range
3.273728–12.369920ms. All trials are retained. These measurements are neither a
complete force solve nor rendered frame pacing. Typecheck/focused lint pass.
Live deformation, consistent pressure/material coupling, thermal state,
yielding/rupture, the32 physical mismatches and final interactive evidence remain
open; the existing73/32/4 full scenario result has not been rerun for these
isolated builders.

Reproduce with `runPlateTriangleMeshCheck(level,label)` in `gpu-triangle-mesh`
and `runPlateMembraneOperatorCheck(level,label)` in `gpu-local-membrane-complete`.
All artifacts remain under the task evidence directory. The complete frozen
bundle matches all189 included plate-simulation sources.

| Artifact | SHA-256 |
|---|---|
| `local-membrane-artifacts.json` | `91e6b4a41266bdb2b0779591aa974f33796b14b2dae3c91daa991e809f3776f0` |
| `hardware-triangle-mesh-level-9.json` | `28a060fc26043096bdc5e47fd34c95a3e4c2fdefc9757f00fb0145aaeda2ec34` |
| `hardware-local-membrane-complete-level-3.json` | `dc2c2ac8f355743e86bbcb0439224617a4f8878a56cea8d64279ac95eb4b96e8` |
| `hardware-local-membrane-complete-level-8.json` | `a61ae5a948949d60d9c6dd2e0bdad05b2b8e099f7645e825ca14540a1c09489f` |
| `hardware-local-membrane-complete-level-9.json` | `7b8db3c090aed36f1cc26d0b4ee9d05240efa2c592290f49da081d5489a422dd` |
| `harness-gpu-local-membrane-complete.js.map` | `9cb170175198ad347493d073cdb8b26af7a251ec8af60a7b78d77417d5621742` |


## Physical membrane normalization correction

Comparing the local element's independently verified spherical energy with
`membraneProjection` exposed a factor2 omission in the closed-feedback fixture.
Projection's documented coefficient is2*eta*H/(basalDrag*R²), but the fixture
supplied eta*H/(basalDrag*R²). The old analytic reference reused that same
coefficient, so agreement alone did not catch the dimensional conversion error.
The old outputs remain valid for half the stated sheet viscosity (5e22 Pa s),
not the labelled1e23 Pa s. This affects the isolated fixture, not live mechanics.

The fixture now supplies the documented factor2 and derives its continuum
reference directly from physical work integrals: for ||E||_F=1,
int|v|²=4*pi/5 and int2*(D:D+trace(D)^2)=88*pi/5, giving total resistance
basalDrag*R²+22*eta*H. Thus mu=.98547311616 and lambda=.005247034183/Myr.
No accuracy, temporal-convergence, conservation or rejection bound changes.

All six groups pass L5/L8/L9. Largest amplitude error5.18546e-4, decay-rate
error9.88521e-3, inventory error7.69048e-9. Temporal ratios2.10972/1.97838/
2.03469; invalid columns still preserve every physical/source word and reset
recovers. Warm L9 whole-interval samples278.637/281.410ms GPU were measured
under contention; they are not paired performance comparisons or frame pacing.
The remaining physical targets, local solve/coupling and live integration are
unchanged open gates.

Reproduce `runMembraneRelaxationCheck(level,label)` in frozen bundle
`gpu-membrane-units-corrected`.

| Artifact | SHA-256 |
|---|---|
| `hardware-membrane-units-corrected-level-5.json` | `74db10f25c85b5ac66086761e8eabf3ec9ceabfebc550dc5e2daa0cf1a40c864` |
| `hardware-membrane-units-corrected-level-8.json` | `eb0635add101c1ad641fbe12c1a25c3cc00d9acdebbe093a1e2a1170da0ac6dd` |
| `hardware-membrane-units-corrected-level-9.json` | `7536ef767a33cae8bb8093196bccb77f9890ea9dd22e50e416a7a636d67c18ec` |
| `harness-gpu-membrane-units-corrected.js.map` | `7ba99a9fa2b207cf6fa7e4d2aa4c956b6c9977d5c48f4fdb453da49accc45b2e` |


## Compatible local pressure, volume flux and basal drag (isolated)

`triangleMembraneLoads` uses the same planar P1 triangle geometry as local
membrane strain. Pressure load at each node is `-A*grad(Pi)/3`; lumped basal
action is `beta_i*A*v_i/3`. For unit-sphere angular velocities, beta is physical
basal drag timesR², while the membrane coefficient remains eta*H. The algebraic
central volume flux from i to j is
`A/3 * mean(v) dot (grad(N_j)-grad(N_i))`. Its paired transfers give pressure
work `sum_edges (Pi_i-Pi_j)*flux_ij`, equal to load work in real arithmetic.
Pressure differences remove the gauge before multiplication. No thermal,
compositional, viscosity or rupture parameters are chosen by this helper.

112 element groups (110 inputs) pass independent frame-gradient and barycentric
dual-segment references: rotated/scaled geometry, weak pressure differences,
exact uniform pressure offsets, zero drag/velocity, repeat and eight invalid
inputs/overflow. Maximum relative/scaled errors: load2.837e-7, basal1.421e-7,
flux1.637e-7, pressure work9.615e-8, basal work9.741e-8, area1.533e-7. Storage
24,640B, two bindings,8,941shader characters. Typecheck initially caught a Node
component-key/reduce type error; fixing the types leaves every GPU case value
identical. Initial128-evaluation GPU trials.761/.732/4.829ms include contention.

`plateMembranePressure` assembles tangent pressure forces and unit-column
volume inflow by gathering the mesh's incident triangles. A canonical cyclic
vertex order makes each face flux identical at its three incident nodes.
Two-word subtraction/accumulation retains small net inflows. Initial float32
accumulation failed the unchanged3e-5 relative conservation criterion under
nearly divergence-free rigid rotation: L8/L9 errors.002275/.000656. Paired
accumulation reduces these to0/7.24e-14. Those failures remain in the evidence.

All seven whole-sphere groups pass L3/L8/L9: pressure work converges to the
independent degree-two integral-8*pi/5, with errors.0500796/5.04292e-5/1.27077e-5;
pressure/volume work agrees; transfers close; constant pressure gives exactly
zero force without changing flux; uninitialized/invalid sources reject and
reset recovers exactly. The L9 pressure builder uses16,810,008B, three passes,
five bindings and38,814shader characters. Three16-application trials cost
5.695488/13.237248/16.159744ms GPU under shared contention, not rendered pacing.

Optional nodal basal drag is also composed with the local viscous operator.
Its diagonal action is added after summing internal membrane forces, so weak
nodal drag is not rounded into larger cancelling face actions. Superposition
error drops from1.361e-6 to2.531e-8 at L9 without changing the3e-6 criterion.
All12 operator groups pass L3/L8/L9, including the independent spherical rigid
rotation drag integral, zero/negative drag and positive work. L9 integral error
3.134e-6. No new persistent storage or bindings; its shader is18,189characters.
Final16-application trials12.143/13.854/16.248ms GPU are not paired speed evidence.

These are compatible weak-form building blocks, not a force-balance solver or
an authoritative material update. Central unit-column flux must be combined
with reconstructed/upwind columns and a GPU positivity interval before use.
The facet interpolation is not an exact spherical rigid-motion interpolant:
rigid rotation still produces local absolute inflow.02637/.0001043/.0001917 at
L3/L8/L9 (the finest level reaches float32 flux noise), despite a closed total.
Preserving the existing rigid-motion transport behavior remains an explicit
integration gate. No live feature checks, physical targets or deferred physics
were changed. Local solve, thermal state, yielding/rupture,32 physical mismatches
and final interactive level-9 pacing remain open. Typecheck/focused lint pass.

Reproduce the element fixture with `runTriangleMembraneLoadsCheck(label)` in
`gpu-local-membrane-loads`; final whole-sphere fixtures use
`runPlateMembranePressureCheck(level,label)` and
`runPlateMembraneOperatorCheck(level,label)` in `gpu-local-loads-paired`.
The final source map matches all193 included plate-simulation files.

| Artifact | SHA-256 |
|---|---|
| `local-loads-artifacts.json` | `2f8118d3d0fece45aefac9967d2e22946cbd72d301b3b63e753306eec361f493` |
| `hardware-triangle-loads-complete-level-0.json` | `1cc2dad77233cffe119e9cb533594a2a8e3974f3e3dc3cadcfec61842a4f9e57` |
| `hardware-local-pressure-level-9.json` | `3545dfb606e50f8df2bba800ac0eb4b91c9ddd83fa1be82062c1683ccdf0c7a0` |
| `hardware-local-pressure-paired-level-9.json` | `093a370616a7b4673aa268aad10bcc0dab175bbfe099bffe8d8ac81b0e65f445` |
| `hardware-local-basal-paired-level-9.json` | `be1ee3ca3e436b2b31a00259d078c0155cea1db0f15b434a6ca2ec745ceca17c` |
| `harness-gpu-local-loads-paired.js.map` | `f3d83d75dcd21a4d5baf3a48a62bd4bc288a450787e198d3972fa26d8c5dc06a` |


## Paired local-solve arithmetic (isolated)

`triangleMembranePaired` retains high/low words for velocity differences,
strain, action and power. Float32 geometry defines a fixed element; the strain
operator and its transpose use the same rounded gradient coefficients. The
existing single-word helper remains available and its128 fixture results are
bit-for-bit numerically unchanged. This is numerical representation, not a
new constitutive law, precision claim for geometry, or a completed field solve.

The paired element passes138 groups against the independent Cartesian reference,
including corrections1/1e-4/1e-8/1e-12 underneath a common translation of order1e8,
nonfinite low words, and exact translation invariance. Maximum scaled action
error9.674e-6, power4.842e-6, work1.272e-13, force balance2.605e-14, torque4.161e-6;
rigid power3.866e-10. Geometry and physical comparison limits remain unchanged.
The first paired observer discarded output low words and failed one work check
(3.092e-5 versus3e-5). The corrected observer retains both words and evaluates
work relative to one common translation, with force balance checked separately;
no tolerance is relaxed. Typecheck also caught a vec3 spread overload, corrected
by explicit components. The134-input paired fixture uses36,448B/two bindings,
104,673shader characters.128 evaluations cost1.108/1.084/3.827ms GPU, including
contention, not world-frame cost.

`pairedSum` supplies a deterministic64-lane, four-items-per-lane binary reduction
hierarchy, with no floating atomics, host-selected levels or evolving decisions.
An exact IEEE-float BigInt superaccumulator checks sizes1/257/4097/1,050,625,
including cancellation, low words, exact repeat and nonfinite propagation.
All numerical groups pass; largest relative discrepancy5.212e-15. L9 uses
32,984B and three stages;32 reductions cost.352256/.338944/.324608ms GPU.
Consumers must freeze inputs through the passes and reject nonfinite results.
Barrier kernels require dispatch gating, not a nonuniform branch wrapper.

The initial whole-sphere paired-operator experiment passes energy,
work and reciprocity, but its strict1e-8 correction probe fails at L8/L9 when
subtracting independently evaluated large fields. It is not claimed complete.
A separate correction equation is under investigation to avoid that cancellation;
the failures and their raw results remain available. Local equilibrium, physical
localization/rupture, material integration,32 feature mismatches and interactive
level-9 pacing remain open. Typecheck/focused lint pass for this checkpoint.

Reproduce `runPairedSumCheck(label)`, `runTriangleMembranePairedCheck(label)`
and `runTriangleMembraneCheck(label)` in `gpu-local-solve-numerics-complete`.

| Artifact | SHA-256 |
|---|---|
| `hardware-local-paired-sum-complete-level-0.json` | `c9f2fbf81d6106bd72404f63ac6c17a7c0bafcb249e72512a66e69b1117c1d40` |
| `hardware-triangle-paired-level-0.json` | `c40b88005599d8e4eb2ec82dc50bb649c32b11aa1c4423bd605aeedc4de570b2` |
| `hardware-triangle-paired-complete-level-0.json` | `395b37225e6d0bd37cacf9bce85ac55e29505dcdbd831afd15d4b80a6ccc4335` |
| `hardware-triangle-single-preserved-level-0.json` | `75984169fdd9728f292126fd0993b47c8e6da9c478f53a9f36d7ca20e688a739` |
| `harness-gpu-local-solve-numerics-complete.js.map` | `dbfb7db24d39a06fa70f2954439f4d14451629f3defbc49106cfa6450ae963ab` |


## Local tangent-field equilibrium and multilevel acceleration (experimental)

`plateMembranePairedOperator` now represents each node by two tangent coordinates,
with high/low words for each coordinate. Its least-aligned-axis frame is only a
numerical basis. Canonically ordered triangle strain and transpose-strain share
coefficients, with positive nodal basal drag added after internal force summation.
The force-only path skips diagnostic power and saves8,405,000B at L9; it changes
neither the represented physical action nor the original default element path.
The original128 single-word and138 paired-element case values remain exactly
unchanged. Mesh metadata now exposes its immutable level.

The operator's standalone energy/work/reciprocity/rigid/basal/invalid groups pass
at L3/L8/L9, but its strict tiny-perturbation witness remains a recorded failure:
`A(v+1e-8 e)-A(v)` differs from `1e-8 A(e)` by0.0048658/0.0194621 at L8/L9,
against the unchanged1e-4 limit. Two-word field rounding followed by fine-grid
stiffness amplifies this subtraction. It is not fixed by the solver below, and
no check is removed or relabelled as passing. Separate correction representation
and preservation of the existing exact rigid-motion transport remain open.

`plateMembraneBalance` is an isolated GPU conjugate-gradient transaction with
paired x/r/p fields and hierarchical paired dot products. It freezes geometry,
viscosity, drag and load for the solve. The recursive relative target is1e-10;
completion additionally requires recomputing the original equation's residual
and satisfying1e-6. A failed verification restarts from that residual, within a
4096-iteration limit. GPU phases reject invalid inputs, nonpositive curvature,
nonfinite/overflowing reductions and nonzero loads or residuals whose squared
norm underflows. Scratch cannot publish while partial or failed. Reset must be
explicit. All state, residual decisions and work gating are GPU resident; the
host submits a fixed budget and observations do not select iterations. This is
still experimental, not a full-range floating-point solver or a live field update.

Optional `plateMembraneMultilevel` applies the symmetric additive inverse
`sum_l P_l D_l^-1 transpose(P_l)`. Each refinement copies old vertices and gives
edge midpoints half of each endpoint's world tangent vector, then projects into
the fine tangent frame. Restriction uses the transpose of the same rounded
coefficients. Finest scalar D is half the nodal stiffness trace. Coarser viscous
D uses one quarter of restricted fine D (2D scaling), while basal mass uses the
unscaled restriction. These are numerical approximations to an inverse; they
add no physical drag and never change the equation being verified. The design
uses the additive multilevel idea described by
[Bramble, Pasciak and Xu](https://digital.library.unt.edu/ark:/67531/metadc1208264/);
no optimal-convergence theorem is claimed for this curved tangent discretization.

Four algebra groups pass L3/L8/L9 for uniform, spatially varying and purely basal
coefficients, plus exact zero/reset behavior. At L9 all1,398,120 canonical nodes
across the hierarchy contribute. Maximum reciprocity discrepancy is4.29e-16;
independently summed additive energy differs by at most1.01e-13. The first energy
observer reconstructed GPU reciprocals using CPU division and failed1e-10 with
errors up to1.10e-8. The reciprocal is now stored and used by both the actual GPU
operator and its independent energy observation; unchanged bounds pass. Initial
failures remain in the evidence. The hierarchy uses89,806,696B at L9, including
coarse meshes and all restricted residuals/corrections/diagonals.

Eleven complete equilibrium/lifecycle groups pass L3/L8/L9. They include an
independent spherical pressure solution, manufactured discrete fields, variable
viscosity/drag, true zero, invalid/zero resistance, underflow/overflow/NaN loads,
partial-publication exclusion and exact reset recovery. For uniform etaH=.05,
beta=1, pressure Pi=r.E.r has continuum velocity `-2 P E r/(beta+22 etaH)`.
The same full operator constructs the manufactured loads; the pressure reference
is independent. The independent pressure errors converge with grid refinement:

| Level | Manufactured / pressure iterations | Manufactured relative error | Pressure continuum error | Heterogeneous iterations / error |
|---|---:|---:|---:|---:|
| 3 | 32 / 27 | 1.61e-11 | .0279692 | 45 / 2.22e-11 |
| 8 | 85 / 82 | 2.01e-13 | 2.77147e-5 | 92 / 1.43e-13 |
| 9 | 91 / 88 | 9.64e-14 | 6.97414e-6 | 98 / 1.02e-13 |

Largest fresh equation residual in those completed solves is4.67e-10, below the
unchanged1e-6 gate. Heterogeneous etaH varies by9x and basal drag by16x. The
unpreconditioned path also retains all11 checks at L3. The initial implementation
mixed writable atomic and readonly aliases of its control buffer in one shader;
WebGPU correctly rejected it. All evolving phase reads now use atomicLoad. That
initial error capture is retained.

Hardware is Windows Chrome158 WebGPU on RTX4090, driver610.88, nonfallback with
hardware timestamps. L9 unpreconditioned solves needed2000/1895 iterations.
Measured active GPU time was25,187.541/23,378.507ms, plus2618.043/2635.557ms of
submitted work after convergence in a4097-step budget. The first multilevel
version needed91/88 iterations and1415.815/1581.285ms active GPU, with256-step
whole budgets1845.253/2204.080ms. Force-only assembly and hybrid gating preserve
all solution values and reduce L9 submission from70 to49 passes per iteration.
The final192-step experiment measures571.882/404.295ms active GPU and
21.836/22.849ms after convergence; CPU submission10.4/9.2ms. Other hybrid trials
measured1209.763/1214.380ms active. These are unpaired, contention-affected
observations, not a claimed stable speedup or rendered frame-pacing result.
A read-only device sample after this task's queue was idle still showed96% GPU
utilization and6406MiB used. No other workload was inspected or modified.

Four individually timestamped warm L9 iterations attribute9.148ms to matrix
application,2.511ms to updates,2.355ms to search directions, and.830ms to finest
prolongation; these measurements add per-pass submission overhead. The largest
whole-iteration timestamp in the final uniform trials is11.031ms. The optional
solver uses157,145,836B, plus the separately owned67,240,008B fine mesh and source
buffers; its force shader is347,593characters before varying fixture-source
expressions, with seven bindings. These costs do not yet establish live usability.

No live scene, feature target, passing collision check, or deferred physics was
changed. The full physical suite remains73 passing/32 failing/4 deferred at its
latest full run. Local material compatibility, thermal state, physical yielding
and rupture, all outstanding feature mismatches, and actual interactive L9 cold/
warm/river/rift pacing remain open. Typecheck and focused lint pass.

Reproduce the final solver with `runPlateMembraneBalanceCheck(level,label,192,true)`
in frozen `gpu-local-balance-complete`; use `(3,label,512,false)` for its retained
unpreconditioned path. `runPlateMembraneMultilevelCheck(level,label)` in
`gpu-local-balance-profile` checks the represented reciprocal; the preceding
`gpu-multilevel-algebra` bundle preserves the failed observer. Frozen
`gpu-local-balance-unpreconditioned-rows` supplies the L9 baseline with4097 ticks.
The final map contains202 plateSim sources matching this checkpoint exactly.
All45 raw/frozen artifacts are enumerated in task-data `local-balance-artifacts.json`
(SHA-256 c95dac62e6855d1a56e2e49c67a8b492073515b7cd3fd642fe44e20181be35da).

| Artifact | SHA-256 |
|---|---|
| `hardware-local-balance-unpreconditioned-rows-level-9.json` | `348f2d8eb73c990ef5b5d90be9a4af3e1534170252af654a6ec25e60f6d6a7a3` |
| `hardware-local-balance-complete-level-9.json` | `1896fa1c7297705306d1b06eba571947a437de2dcab0bc69f91dc46993309b81` |
| `hardware-multilevel-represented-level-9.json` | `4d8cf9da01d54adb3eff4ee213a129576ccf9607090c8d7bb775055eedcfe193` |
| `harness-gpu-local-balance-complete.js.map` | `2254ca93d779e95426fb751b7a682ac8b2874cac272a74f68a4fbe9997c9f1c7` |


## Sparse local stiffness cache and bounded assembly (experimental)

`triangleMembraneFrame` and `triangleMembraneStrain` now supply exactly the same
rounded geometry and paired B operation to the existing element and a new
`triangleMembraneStiffness` builder. The original128 single-word/138 paired
case values and all preceding L9 uncached equilibrium case values remain
identical after extraction. For strain coordinates(ux,vy,shear), the cached
block is B_i^T W B_j with W=2 etaH A times [[2,1,0],[1,2,0],[0,0,2]].
No constitutive equation, coefficient or physical target changes.

`plateMembraneMatrix` stores three paired entries of each symmetric nodal block
and four paired entries for each undirected edge. Reverse action uses the same
block transposed. The fixed-side node map makes summation independent of atomic
edge-list order. Its L9 matrix binding is125,878,296B, below the guaranteed
128MiB storage-binding size; all topology/maps/coefficient state use188,891,240B.
`plateMembraneMatrixOperator` uses16,810,008B and excludes inactive folded slots.
The source fields and cached coefficients must remain frozen through each solve.

All12 cache groups pass L3/L8/L9: independent original-element action/power,
rigid and basal behavior, reciprocity, unassembled/partial exclusion, invalid
coefficients/active inputs, ignored inactive inputs, zero rebuild and exact
recovery after atomically reordered topology. L9 degree-two action error1.668e-10,
oscillatory2.138e-11, rigid absolute error4.191e-14 per input norm, basal relative
error3.703e-9; work discrepancy<=4.032e-11 and reciprocity3.894e-14. Limits remain
1e-6 for nonzero force,1e-10 absolute rigid difference,1e-9 work and1e-10 reciprocity.

The initial cache run was rejected by WebGPU for mixing atomic writes and a
readonly alias of the same control buffer. Internal reads now use atomicLoad.
The next run correctly refused an invalid topology map: TSL had initialized a
reused slot expression inside one conditional branch, so other directions read
its default zero. Explicit variables before the direction branches fix it;
saved generated shaders document the cause. Neither failed run is discarded.

Assembly is independently budgetable on GPU. Geometry setup is reusable; `begin`
resets only coefficient assembly, and each `batch` processes at most16,384 nodes
and edges. A GPU cursor exposes complete only after all192 L9 batches. The
standalone fixture uses128 entries at L3 to exercise partial assembly there.
Both malformed coefficients and unfinished work prevent cached action. The
full-list `passes` convenience remains available for offline experiments.

Optional `cacheMatrix` in `plateMembraneBalance` uses cached actions only for CG.
Final verification always recomputes b-Ax with the original element operator.
Initialization submits geometry setup if needed and starts coefficient assembly;
it does not submit all assembly batches. New GPU phase5 performs one batch per
tick, then starts CG in that same tick when assembly completes. Phases1/2/3/4
retain solve/verify/complete/failure meanings. All decisions stay on GPU. The
sixth control word counts preparation batches for observation; it never drives
host scheduling. Coefficients in invalid-source fixtures are now set before
initialization, consistent with the frozen-source contract. Invalid or nonpositive
preconditioned norms fail at initialization with reason3; no rejection assertion
or physical tolerance is relaxed.

All11 cached equilibrium/lifecycle groups pass L3/L8/L9; all11 matrix-free groups
still pass. L9 requires192 preparation batches,91 manufactured-field or88
pressure iterations, then original-operator verification (the final preparation
tick also performs the first CG iteration). Manufactured field error1.264e-12,
pressure continuum error6.9741405e-6, heterogeneous field error4.880e-12. The
largest fresh original-equation residual is4.852e-10 versus the1e-6 limit.
The cache changes neither iteration count nor the independently observed
second-order pressure convergence. Total optional L9 solver state is362,847,088B,
plus the separately owned fine mesh/source fields, and58 passes per tick.

On the same hardware RTX4090/Chrome158 path, paired forward/reverse L9 trials
before phased assembly measured active matrix-free pressure solves386.154/
390.924ms versus cached211.470/229.427ms, excluding cache construction. Corresponding
manufactured solves585.558/576.070ms versus415.431/254.271ms show more contention.
The final phased transaction includes construction and verification in its
active ticks:428.461/279.581ms for manufactured/pressure, plus22.905/23.597ms
submitted after completion in a384-tick budget. Host submission24.0/22.7ms is for
the complete diagnostic budget, not a frame. Largest active tick3.805ms; preceding
trial3.988ms. This is still an isolated throughput experiment, not rendered pacing.

Standalone final L9 topology setup.583ms GPU; first whole assembly127.342ms;
warm separately submitted assembly37.810ms over192 batches, largest.361ms.
Other warmed trials31.143ms, largest.759ms, demonstrate contention variation.
Sixteen final cached actions cost7.686/7.641/7.644ms; preceding trials3.832/
3.843/3.832ms. First CPU assembly submission and asynchronous shader compilation
are still material cold-start costs. Batching provides a scheduling mechanism;
it does not establish final live frame cost or permit readback-selected budgets.

No live material/ownership/thermal/rupture system or feature target is changed.
The strict1e-8 full-field subtraction witness is still a failure, and the local
flat-element volume flux still needs a compatible material adapter preserving
existing analytic rigid-motion flux. Full-suite status remains73 passing/32
failing/4 deferred at the latest full run. Feature matching, physical localization
and rupture, live integration, and actual L9 cold/warm/river/rift pacing remain
open. Typecheck and focused lint pass.

Reproduce `runPlateMembraneMatrixCheck(level,label)` using
`gpu-local-matrix-complete`, and `runPlateMembraneBalanceCheck(level,label,384,true,true)`
using `gpu-local-cache-final` (L8 also recorded in `gpu-local-cache-progress`).
Use `(3,label,512,true,false)` for the preserved matrix-free path. The final
source map contains207 plateSim sources matching this checkpoint. All42
raw/frozen artifacts, including rejected runs, are in task-data
`local-matrix-artifacts.json` (SHA-256 `5a83bc3083de80ec7a8c9c36282e753c7ed6802fbbcecaee8b15dfe0fa6a239f`).

| Artifact | SHA-256 |
|---|---|
| `hardware-local-matrix-complete-level-9.json` | `27b6d1ef30e767dc62649fa234919bc9a3568d6b5964e0fb54238497f5e61ba4` |
| `hardware-local-cache-final-level-9.json` | `1a4c3e765f0755c64c03a16014ff609ea0eecdc213eb0e616afacea023dc01ad` |
| `hardware-triangle-strain-paired-preserved-level-0.json` | `83b8a27ae6ae2da7ba5b12a21c35e06f7d1c0018307211035296f40a3823c323` |
| `harness-gpu-local-cache-final.js.map` | `91c7451e39fa5ad08f0f960c7696c4b34fef1773c93493f784ee21b0ea814958` |


## Conservative local material transport (experimental)

`plateMembraneFlux` assembles the same P1 weak-form edge flux as the local
pressure builder, with a separately supplied rigid background represented by
shared vertex stream-function differences. Each undirected edge is evaluated
in canonical order and reversed by negating both words. The local divergence
is stored separately; rigid rotation has analytically zero divergence. This
preserves the pressure/volume adjoint and the existing rigid-motion identity.
It does not resolve the still-failing full-field operator subtraction witness
or select a multi-plate contact/rupture model.

`plateMembraneAdvection` advances four nonnegative columns by first-order
upwind finite volumes. Its flux-difference form is algebraically
sum(F*(upwind-central)) + central*div(F); the exact zero rigid divergence
preserves a uniform state, including low words. The GPU maximum outgoing
flux/area selects dt<=.5/(1+2^-20)/maxRate. This is a numerical positivity
interval, not a physical rate cap. Areas are explicit inputs. Invalid columns,
areas, intervals or incomplete flux reject the entire publication. The owner
publishes both high and low density words and advances its GPU clock only
when complete. No clipping, inventory redistribution or Jacobian rescale is
used. Fixed experiment submissions never depend on readback.

The first single-word version failed the unchanged2e-6 inventory limit at L9:
1024 smooth-rotation steps accumulated1.35784e-5 relative mass error. Retaining
rounding remainders reduced that error to8.835e-14. The first paired variant
also exposed tiny rounded rigid-divergence errors; the equivalent flux-difference
form restores exact uniform-column preservation without weakening its assertion.
Both failures and the initial observer-before-allocation error remain in evidence.

All6 flux groups and10 advection groups now pass L3/L8/L9. At L9 all6,291,456
directed edge transfers have exact opposite partners; local inflow/divergence
error7.873e-9 and pressure-work error2.971e-8 are below3e-6. Separate1e-8 local
corrections survive a large rigid background with relative error9.659e-8.
Sharp mixed columns retain positivity and tracer bounds; mass errors are
3.428e-12 with uniform areas and1.079e-12 with deliberately unequal areas.
Zero intervals, invalid input, whole-publication rejection and exact reset
recovery pass. Smooth rigid-rotation perturbation errors at L3/L8/L9 are
.06670488/.00262703/.00141399 over a fixed.25 interval, consistent with the
expected first-order spatial accuracy; this is not a higher-order claim.

New optional L9 flux state is58,835,008B (three passes); transport scratch and
control use33,620,056B (seven passes), plus the owner's paired columns and
publication pass. On the hardware RTX4090/Chrome158 path, the final1024-step
L9 run costs983.586ms GPU, largest step2.805ms, CPU submission14.4ms for the
whole budget. Eight flux rebuilds cost68.623/64.222/64.472ms in the final run;
earlier repeated trials ranged4.098–69.267ms, showing substantial device
contention. These are isolated compute measurements, not rendered frame pacing.
Typecheck and focused lint pass. The live full feature result remains73 passing,
32 failing and4 deferred; live material/contact integration, thermal state,
yielding/rupture, feature matching and actual L9 cold/warm/river/rift pacing
remain open.

Reproduce `runPlateMembraneFluxCheck(level,label)` and
`runPlateMembraneAdvectionCheck(level,label)` with frozen bundle
`gpu-local-material-compatible`. Its source map contains211 matching plateSim
sources. The26 raw/frozen artifacts are indexed by task-data
`local-material-artifacts.json` (SHA-256
`e98b86b31568c430bf9f42112277b7cc4a01d0c3c6bdb0926db1582186d53b0d`).

| Artifact | SHA-256 |
|---|---|
| `hardware-local-advection-compatible-level-9.json` | `763c2a502f1c97cef9bb898dcaa3bf558988fac1c5861f1d06d30898d0d86fd1` |
| `hardware-local-flux-compatible-level-9.json` | `52dd9db02867998f90dd9f964c4c4a8e145224a9ceebc4fe7129324ba57982f7` |
| `harness-gpu-local-material-compatible.js.map` | `11a8b9e3150cf64a1f6ca781dc214bb891a0f47bdfa49885ef065aafc4623c85` |


## Local pressure/equilibrium/material feedback and load range

Optional `normalizeLoad` in `plateMembraneBalance` uses a GPU maximum reduction
and the float exponent to select an exact power-of-two scale. The normalized
right-hand side and iterates keep squared norms away from under/overflow;
publication restores physical units. The original-element residual still
checks the same equation at the same1e-6 relative tolerance, with the same
1e-10 recursive target. A nonfinite restored velocity fails before publication.
The default path is unchanged. This costs32B and five initialization passes;
it adds no iteration pass, physical drag or readback decision.

All14 normalized groups pass L3/L8/L9: the original manufactured/continuum,
heterogeneous/lifecycle tests; recovery of finite point loads1e-25 and1e30
whose unscaled squared norms are unrepresentable; restoration of manufactured
velocity at1e-12/1e12 load scales; and rejection when finite3e38 input would
produce nonfinite physical velocity. All11 default-path groups still pass,
including the original norm-rejection checks. Previous L3/L9 default case
values are exactly preserved. At L9 normalized scaled-field error<=1.426e-12;
manufactured/pressure iterations remain91/88, with192 bounded cache batches.

`scenarios/plateMembraneRelaxation` connects the shared local GPU pressure,
cached equilibrium, flux and conservative paired-column builders. It uses the
same dry continental40km+1km degree-two perturbation and10Myr experiment as the
existing global-mode fixture, with eta=1e23Pa s, H=100km and basal eta/h=
1e20Pa s/200km. The local etaH parameter is.4927365581; the global projection
parameter is twice this. Pressure is scaled by.00155495832 per TN/m without
an extra cell-area division. A common pressure gauge is subtracted in paired
arithmetic; the physical35km reference column remains unchanged. An explicit
load-staging pass keeps every pipeline at or below eight storage bindings.

All six groups pass L5/L8/L9 with unchanged amplitude(.004), rate(.04),
inventory(2e-6), exact-time and temporal-refinement(1.5..2.5) limits. The
independent SI decay rate is.005247034183/Myr. At L9 the largest amplitude
error is5.257e-4, rate error1.003%, inventory error6.240e-14, and first-order
refinement ratio2.01042. L5/L8 ratios are2.01011/2.01049. L8/L9 amplitudes agree
within1.515e-6 relatively; local/global-mode L9 amplitudes differ by at most
2.072e-5. Invalid columns leave every material word and time unchanged; reset
recovers. The unnormalized L9 physical experiment also passes and gives the
same amplitude to1.4e-15: normalization extends usable load range, not a fix
for a demonstrated failure of this particular physical experiment.

The initial coupled run exposed a ten-binding pressure-load expression and
an invalid compile-time NaN constant. A separate GPU load stage and a stored
invalid sentinel fix those integration errors. The rejected run is retained.
The final frozen source map contains212 matching plateSim sources; focused
lint and docs typecheck pass.

Total optional local-feedback storage, including mesh, source, scratch and
solver, is593,984,708B at L9. Fixed512-tick transactions include initialization,
assembly, original-operator verification, material publication and submitted
idle work after convergence. Hardware RTX4090/Chrome158 GPU times are879.065/
482.903/878.276ms; largest grouped work10.641ms. Initialization groups cost
8.312/3.407/7.086ms, including normalization. First CPU submission is3035.8ms
with shader construction; subsequent full-budget submissions27.1/24.9ms.
These contended isolated measurements neither establish live frame pacing
nor justify submitting the whole transaction inside a frame.

This closes the homogeneous local feedback experiment, not live tectonic
integration. Multi-plate contact and ownership, thermal columns, physical
yield localization/rupture, the strict full-field subtraction witness, the
73-pass/32-fail/4-deferred feature result and final interactive L9 cold/warm/
river/rift pacing remain open. No feature thresholds or deferred physics change.

Reproduce `runPlateMembraneBalanceCheck(level,label,384,true,true,true)` and
`runPlateMembraneRelaxationCheck(level,label,true)` using
`gpu-local-relaxation-staged`. Pass false as the last argument for the retained
unscaled paths. All16 raw/frozen artifacts are in task-data
`local-feedback-artifacts.json` (SHA-256
`d8a96475704cd4a27ccf5d8344f9d9f00159ec4ef800f3a7ef407073b13edce3`).

| Artifact | SHA-256 |
|---|---|
| `hardware-local-relaxation-staged-level-9.json` | `ceab9706a1c8656e4aabee83dc16cda9cde81732f453b2253b979182db7bc670` |
| `hardware-local-load-normalized-complete-level-9.json` | `ab61730716275455b7c0ad904bec2f48141aa4a2ca5ff220e217f0b12b53ca0d` |
| `harness-gpu-local-relaxation-staged.js.map` | `f5c7dff9868b88c61ab201d0d76fc756211a2a2e8c551a7e63ebc0ea564a7d87` |


## Cooling integrals through individual layers

`gpu-thermal-layers-final` / `runPlateCoolingCheck(label, true)` tests the
optional depth argument to the shared cooling helper. All407 groups pass the
existing3e-6 relative criterion against independent image-temperature/erfc
quadrature. Depths range from zero and1e-8H to H, across H=25/95/200km and
Fourier numbers0..1000. Cases cover both numerical switches, physical unit
covariance, invalid depth/age/thickness/diffusivity and exact repetition.
Maximum relative error is1.006016e-6. The first implementation also passed,
but its Fourier cos-minus-sinc evaluation had2.549028e-6 error; extending the
small-angle series to angle1 reduces cancellation without changing the model
or tolerance. Both records remain available. The full-column run still passes
all58 groups and every observed/reference case value exactly matches the
original `hardware-plate-cooling-level-0.json`.

Hardware: RTX4090/Chrome158, nonfallback WebGPU, same device as earlier runs.
The405-sample partial fixture uses12,960B and two storage bindings. Three
128-evaluation GPU trials cost5.366784/5.362688/5.374976ms. These are small
constitutive-fixture costs, not whole-grid or rendered L9 measurements.
Docs typecheck and focused lint pass; the final source map matches212
plateSim sources. The initial TypeScript inference error in the polynomial
accumulator was corrected with a Node annotation before the final build.

A fresh live ridge run on the preceding unchanged implementation reproduces
5 passing/2 failing checks: crest2960m exceeds the2900m upper bound, and
segmentation remains explicitly deferred. Most crest samples carry thermal
age exactly1Myr and GDH1 depth2965m. This repeats the documented representative
parcel birth/sampling issue; resetting boundary age or adjusting the curve
intercept would not establish conservative thermal creation/advection.

This checkpoint changes no live physics. The latest full result remains
73 passing/32 failing/4 deferred. Shared density references, composition,
thermal history under mixing/stretching, live material/force integration,
physical localization/rupture and final interactive L9 pacing remain open.
In particular, the cumulative moments do not by themselves provide a thermal
history closure or select a continental geotherm.

Evidence is under the task data directory. `thermal-layer-artifacts.json`
lists seven frozen raw/source artifacts; SHA-256
`e735ea4857bcfb7dc676e2d3cc4becbe1f83faba84942202e3a32182eb6226df`.

| Artifact | SHA-256 |
|---|---|
| `hardware-thermal-layers-final-partial-level-0.json` | `a0f838d18ef8f3d0253ec1837753391bc7c16ea37fe9a5c0490084bb3d9c76b7` |
| `hardware-thermal-layers-final-full-level-0.json` | `e62980ce016f1f79a90b04785689625704f7fd323263bb3b2c87ba9f13418b04` |
| `harness-gpu-thermal-layers-final.js.map` | `a372998f53208069eeea3e946e1715d2bd3b0eba3c5f8d95175bceb614533474` |
| `hardware-thermal-ridge-baseline-level-8.json` | `3e86f8025a6ab4e4e9bc1e55a19a07643bc49069936bcb0cca480ec7e037feb7` |


## GPU coefficient revisions for local equilibrium

The optional `coefficientRevision` in `plateMembraneBalance` identifies the
viscosity and basal-drag fields. The owner must change this GPU uint whenever
either field changes and hold it fixed through the transaction. A matching,
completed cache reuses both the stiffness matrix and multilevel diagonals;
changed revisions rebuild them with the same bounded assembly. Changing the
revision during preparation or CG fails before publication with error7 and
invalidates cache eligibility. The original-element residual remains the
publication check at1e-6; the recursive target stays1e-10. A revision is an
invalidation contract, not a hash that detects unreported input mutations.
Without this optional input every initialization still rebuilds. The change
adds16B and two initialization gates, with no additional iteration pass.

All21 groups pass at L3/L8/L9, including exact cold/reused velocity equality,
changed pressure loads, zero load preserving the cache, changed heterogeneous
coefficients, interrupted preparation/CG and exact recovery. The original14
normalized groups preserve all previous case values. All11 default groups
pass L3/L9 with exactly unchanged values. The closed physical relaxation also
passes all six groups at L5/L8/L9; every value matches the earlier experiment
except the expected assembly count (zero after reuse instead of rebuilding).
No amplitude, rate, inventory, refinement or residual limit changes.

RTX4090/Chrome158 L9 fixed512-tick manufactured solves cost338.287ms GPU with
rebuilding and310.985ms with reuse; a changed pressure load costs304.438ms.
They retain91/88 CG iterations, and the reused cache avoids192 assembly
batches. Solver state is362,847,136B. The full local-feedback fixture uses
593,984,724B and at most eight bindings. Its first transaction costs678.790ms
GPU and3277.9ms CPU submission including shader construction; subsequent
reused transactions cost322.692/323.038ms GPU and24.6/26.5ms CPU submission
for the entire512-tick budget. The largest grouped first-transaction work is
60.295ms, compared with4.886/4.877ms in the subsequent trials. These remain
contended compute measurements including submitted idle work, not rendered
frame pacing or a justification for submitting an entire solve in one frame.

The final frozen map matches212 sources; docs typecheck and focused lint pass.
This optimization leaves live physics unchanged. The73/32/4 physical feature
result, local integration, thermal history/reference choices, physical
localization/rupture and actual interactive L9 pacing remain open. Both scenes
still await diagnostic advancement and the transitional CPU fracture bridge;
simply replacing that loop with submit would violate the bridge's requirement
for drained GPU work before ownership changes.

Reproduce with `gpu-coefficient-reuse-checked`:
`runPlateMembraneBalanceCheck(level,label,512,true,true,true,true)` and
`runPlateMembraneRelaxationCheck(level,label,true,true)`. The default-preservation
calls use the last two balance flags false. The initial L3 preparation
interruption probe changed the revision after its single assembly batch had
already completed; the final probe interrupts before that batch at L3, and
between batches at L8/L9. The initial record is retained with that limitation.

`coefficient-reuse-artifacts.json` lists eleven frozen artifacts under the task
data directory; SHA-256
`ba825e405275efc42dd3648066dc2e6f11180f1c0b8ec902aaba4649ff7dc69e`.

| Artifact | SHA-256 |
|---|---|
| `hardware-coefficient-reuse-level-9.json` | `f32afd278bf7ffd0723955734eec66c7ad8ea58c8700fa5200e4a0223dc4acef` |
| `hardware-coefficient-default-preserved-level-9.json` | `4adae83a214b1d38cc84fa406c60532deb103de6451890ae7064dcf837666954` |
| `hardware-coefficient-feedback-level-9.json` | `3a18011eaaf4885f77134da9832159366e8e76a303738d06d1ee5dbdc98070bd` |
| `harness-gpu-coefficient-reuse-checked.js.map` | `942b650701b1f09b00a9ef512c6018c6fab07ef81d83695ab66b39be18edfe63` |


## Verified initial velocity for local equilibrium

Optional `initialVelocity(slot)` supplies a paired tangent velocity in physical
units. Initialization scales it with the new load, computes its residual using
the original element operator, and retains the full new load norm as the
relative-error denominator. Phase6 performs this initialization check. An
immediate completion requires1e-10; otherwise CG continues from the supplied
velocity with the unchanged1e-10 recursive and1e-6 fresh-publication limits.
A zero load explicitly clears a nonzero guess. Nonfinite guesses and failed
operator evaluation cannot publish. This is a numerical initial value, not a
physical lag or a relaxed force balance. The default path remains unchanged.

All30 solver groups pass L3/L8/L9, including exact/nearby/perturbed guesses,
changed resistance, zero load, invalid input,1e-12/1e12 physical scaling and
recovery. Exact supplied solutions require zero iterations; a1.192e-7 relative
initial error still iterates under the retained1e-10 target. The11 default
and21 coefficient-revision groups at L3/L9 preserve every previous case value.
The separate strict full-field tiny-correction subtraction witness remains
unresolved; this change does not claim to fix it.

The coupled fixture stores previous velocity only after successful equilibrium
and material publication. A separate store pass keeps the portable maximum
at eight bindings. It adds16,810,000B at L9, for610,794,724B total optional
fixture state. All six physical groups pass L5/L8/L9. L9 amplitudes differ
from the zero-start experiment by at most1.950e-12; inventory error is below
3.820e-14 and temporal refinement ratio is2.010418. Final-step CG iterations
for dt2/1/.5Myr fall from88 to76/73/71 (L8:70/68/66; L5:47/46/44).

RTX4090/Chrome158 fixed512-tick warm transactions cost734.492/718.480/317.674ms
GPU and26.1/24.5/28.3ms CPU submission, with largest grouped work11.767/
11.140/11.694ms. An earlier paired-fixture run measured627.716/285.593/
650.401ms. This variability does not establish a robust timing improvement
from the iteration reduction. The final first transaction costs885.159ms GPU
and3427.2ms CPU submission with shader construction. These budgets include
idle work after convergence and are not rendered frame measurements.

The first prototype exposed a void atomic-write callback emitted as a value;
statement callbacks fix its WGSL. Adding velocity storage to the material
publication shader exceeded eight bindings; a separate gated store fixes it.
The first nearby-guess fixture multiplied paired words separately, adding
fine-grid noise and correctly requiring38/44 iterations at L8/L9 instead of
the expected zero. Paired multiplication fixes that fixture. A subsequent
prototype accepted guesses at the existing1e-6 publication limit; the final
version strengthens this shortcut to1e-10 to retain both original accuracy
requirements. All intermediate records and source maps remain in evidence.

The final map matches212 sources; docs typecheck and focused lint pass. Live
physics and the73/32/4 feature result are unchanged. Thermal history/reference
selection, live local deformation, physical localization/rupture, the CPU
fracture bridge and final actual L9 pacing remain open.

Reproduce with `gpu-initial-velocity-strict`:
`runPlateMembraneBalanceCheck(level,label,512,true,true,true,true,true)` and
`runPlateMembraneRelaxationCheck(level,label,true,true,true)`.
`initial-velocity-artifacts.json` inventories27 frozen artifacts in the task
data directory; SHA-256
`63b8747043670bb23bfdf8a35cdafd572782d20863fceb28924af26389b77578`.

| Artifact | SHA-256 |
|---|---|
| `hardware-initial-velocity-strict-level-9.json` | `be3cfd90bbc3394051b4bd149155dee6547dea47fe33bd7e3141fcbcd3e20613` |
| `hardware-initial-velocity-feedback-strict-level-9.json` | `17108186fc528b3eae8d3b46ce61c86941ca09e59c187e06a98f9a14e238ecbf` |
| `harness-gpu-initial-velocity-strict.js.map` | `d73b54fd64c375882e972224fde33b6be1b7b560301ca97c55664b3acbe73dc8` |


## Known-elevation reference column

`isostaticColumn` now accepts optional `referenceElevationKm`, relative to sea
level. A submerged reference uses support rho_m-rho_w; an emerged reference
uses rho_m. Its common mass datum is `B0=Bref-support(er)*er`. The current
elevation is `(B-B0)/support(e)`, and pressure is
`g*(M-Mref-[e*(B+B0)-er*(Bref+B0)]/2)`, with the existing km²-to-TN/m
conversion. Thus an observed ridge elevation can set the sea-level datum
without selecting a continental thermal thickness solely to fit ridge depth.
The caller still supplies a physically justified density/temperature profile;
this change selects no live reference or thermal history.

Independent piecewise density quadrature and mass-balance bisection pass506
checks, including reference elevations -12 to8km, mixed thermal/compositional
anomalies, sea-level crossings, scale changes and invalid/overflowing inputs.
Equal-mass reference columns at different elevations preserve elevation and
spatial pressure differences. Maximum scaled error is6.159e-8; changing the
compensation plane from400 to800scaled km changes the independent answer by
at most2.281e-11. The original161 case records are exactly unchanged on the
default path, and all159 original input cases are exact with explicit zero
reference elevation. Six coupled membrane-feedback groups at each of L5/L8/L9
preserve every previous physical result, including iteration counts.

The helper adds no storage or pass. On RTX4090/Chrome158, the503-input fixture
uses48,288B/two bindings;128 evaluations cost4.575/4.527/4.519ms GPU. The default
159-input fixture costs4.316/4.341/4.324ms in the same run. These are small
fixture timings, not full-grid or rendered performance measurements. Typecheck
and focused lint pass; the frozen map matches212 plateSim sources. Live
features remain73pass/32fail/4deferred; thermal evolution, live local mechanics,
physical rupture and final interactive pacing are still open.

Reproduce with bundle `gpu-reference-datum`,
`runIsostaticColumnCheck(label,true)` (false for the original fixture), and
`runPlateMembraneRelaxationCheck(level,label,true,true,true)`. The task-data
manifest `reference-datum-artifacts.json` inventories seven artifacts; SHA-256
`6274dee5c469f5639c9c944406a2377f81fab8b9bd44ec88e577f92487a0c643`.

| Artifact | SHA-256 |
|---|---|
| `hardware-reference-datum-level-0.json` | `768ee35493500b977277eacbada21753bc67c884b68e1a545875fb111855a058` |
| `hardware-reference-datum-feedback-level-9.json` | `44fc32cca58d0a2f9c1527e976c0f69135cfd8314c8e3ec8dc8c5a6e3f155f6c` |
| `harness-gpu-reference-datum.js.map` | `9e39861fc265bdce593b06357e643db2de6ea79dce4e0a7aab0a68ba10a7be4d` |


## Conservative column heat conduction (isolated)

`behaviours/columnHeat` advances `C*dT/dt=d/dz(k*dT/dz)+Q` by a backward-Euler
finite-volume step. Cells may have different positive thicknesses, volumetric
heat capacities and conductivities. The interface conductance is the reciprocal
of the sum of the half-cell thermal resistances. Each boundary independently
prescribes temperature or heat flux. Inputs use m, seconds, K, J/(m³K), W/(mK),
and W/m³; downward boundary flux is positive. There is no numerical timestep
cap, temperature clamp, or age reset.

The GPU solves temperature increments with a direct tridiagonal factorization.
A positive Schur-complement recurrence retains heat capacity in stiff steps;
one residual correction reuses those factors against the original flux balance.
Paired temperature words preserve weak heating. The returned compensated
increment budget is separate from the final rounding of stored temperatures;
both are checked independently. Nonfinite, invalid or negative final
temperatures reject the whole column and produce zero scratch. The caller owns
transactional publication across coupled columns. This helper itself creates
no storage or pass and selects no thermal grid, basal depth or reference profile.

The344 groups at each of1/24/48 depth cells pass independent dense pivoted
equations and heat accounting: all four temperature/flux boundary combinations,
heterogeneous capacities/conductivities, intervals1e-8 to1000Myr, radiogenic
heating, distributed heat removal, maximum principle, zero interval, unit
covariance, exact repeat, overflow and invalid inputs. The24-cell maximum
compensated budget error is2.394e-12 against2e-9; the stored-temperature heat
error is1.866e-8 against2e-6. The one-cell stiff stress case reaches3.255e-10
for the compensated budget. Its weakest stored-temperature changes reach
1.516e-6, still under2e-6. No existing feature criterion changed.

A separately evolved Dirichlet sine mode passes four groups at each of12/24/48
cells, using16/32/64 physical steps over10Myr. Temporal-error ratios are
1.988/1.994, demonstrating first-order backward Euler. Measured spatial decay
rate errors are.00569854/.00142708/.000356923; refinement ratios3.993/3.998
demonstrate second-order convergence on the uniform depth grid. Discrete-mode
amplitude error is below3.631e-14, and the evolved heat budget below1.693e-13.
The24-cell grid is a benchmark, not a selected grid for young ridge geotherms.

The same evolution kernel checks every column in batches of263,169 and
1,050,625, corresponding to L8/L9 atlas capacities. All three trials pass at
each capacity with identical amplitudes and no readback-dependent decisions.
The L9 fixture owns201,720,032B, split across two100,860,000B temperature
bindings plus diagnostics; each binding stays below128MiB. The advance pass
uses three bindings. Coefficients are uniform in this batch benchmark, and
independent columns publish in place; this is not the storage or timing of a
live coupled thermal/material transaction.

RTX4090/Chrome158/driver610.88 measurements:

| Batch | First run GPU ms | Later repeated GPU ms | First CPU submission ms |
|---|---|---|---|
| L8 capacity |89.689 /89.831 /90.947|2.840 /2.857 /2.853|51.5; repeat61.3|
| L9 capacity |206.180 /11.581 /11.601|11.580 /11.596 /11.579|51.8; repeat57.2|

Warm CPU submission is0–.1ms at this timer's resolution. These samples expose
substantial cold/warm variation; they do not isolate driver compilation from
GPU clock changes or shared contention. No rendered-frame improvement is
claimed. Shader depth loops replace the first1,450,519-character unrolled
prototype while preserving every then-current case value. The final generic
24-cell shader, including residual correction, is159,025characters; the
uniform-coefficient evolution shader is156,572characters.

Early evidence retains a missing scratch-harness export, an incorrect audit
normalization by nearly zero net heat, and an observer that collapsed paired
words before subtracting a tiny change. Those observer errors were corrected
without changing their numerical limits. The original stiff one-cell budget
failure4.475e-9 at a2e-9 limit was a numerical issue: residual correction fixes
it. Keeping the compensated increment budget distinct from rounded owner
temperatures avoids claiming more precision than their two-word representation.

All215 frozen source files match; docs typecheck and focused lint pass. Live
features remain73pass/32fail/4deferred. Thermal advection, strain heating and
vertical material motion, melt/latent heat, reference/composition selection,
live local mechanics, physical rupture and final interactive pacing remain open.
This is a conduction building block, not a claim that the full thermal model
or the original scenario targets are complete.

Reproduce with `gpu-column-heat-final`, `runColumnHeatCheck(label,depthCells)`
and `runColumnHeatEvolutionCheck(label,depthCells,columns)`. The task-data
manifest `column-heat-artifacts.json` inventories55 artifacts, including failed
prototypes; SHA-256
`db4a6999e3e11c3b4af9786404aa8261b04efd51905022043aec20ce07f05161`.

| Artifact | SHA-256 |
|---|---|
| `hardware-column-heat-final-24-level-0.json` | `4158a863811b865d88ff4136940f878a2b136edef40ad9a229df4d36de2fa7ae` |
| `hardware-column-heat-batch-repeat-level9-level-0.json` | `0a67b58015f132e3a273238befb2e5666a076d361d938a057c58380578d25460` |
| `hardware-column-heat-evolution-final-48-level-0.json` | `3c9fe6b25540f39e61b93f124c48e7642a90223b8828eb79a7b4f3151bc43870` |
| `harness-gpu-column-heat-final.js.map` | `53c005553442a17a1b514f4f36445d840926381b4c08e15a1a25894f2bcec15b` |
