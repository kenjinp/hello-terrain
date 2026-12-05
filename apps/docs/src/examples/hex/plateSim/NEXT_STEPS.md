# Plate simulation: open issues and next steps

Status as of 2026-12-05, branch `hex-sphere-crater-moon` at `2463076`.

This is the working list for `plateSim`. The feature tests it refers to are in `scenarios/`, and the docs page _Examples → Tectonic Feature Tests_ runs them. The full feature-by-feature targets and the history of each fix are kept in the project notes (`tectonic-feature-targets.md`).

## Ground rules

- **Physics over heuristics.** A feature should come out of a rule that moves crust, heat or rock, not a target height or a pattern painted on.
- **One system, one file.** Each behaviour lives in its own file under `plateSim/behaviours/` or `plateSim/plates/`, and has a feature test that isolates it.
- **Real time.** No new passes or storage buffers without measuring the cost. Both step passes are already at the 8-buffer limit. The whole suite currently runs in a few seconds at level 8.
- **Same at every level.** Rates are written per km or per km², never per cell.
- **The tests are the referee.** A step is done when its own checks pass and nothing that passed before fails, the collision test above all.

## Where things stand

Level 8, kenbox GPU: **62 pass, 42 fail, 4 not modelled**.

| Test                                 | Pass | Fail | Not modelled |
| ------------------------------------ | ---- | ---- | ------------ |
| Mid-ocean ridge                      | 6    | 1    |              |
| Sea floor under a continent (Andes)  | 6    | 7    |              |
| Sea floor under sea floor (Marianas) | 6    | 3    |              |
| Continent meets continent            | 9    | 2    |              |
| Rift and passive margins             | 6    | 3    |              |
| Continental shelf, slope and rise    | 6    | 5    | 1            |
| Hotspot chain                        | 4    | 4    | 1            |
| Transform boundary                   | 6    | 1    | 1            |
| Island arc meets a continent         | 3    | 3    |              |
| An old range wears down              | 4    | 3    | 1            |
| The same at every level              | 1    | 3    |              |
| A whole planet                       | 5    | 7    |              |

Fixed and committed in this round: sediment arriving from one neighbour in six; exchanges overshooting on fine grids (capped); old floor stranded at ridges; the wrong plate subducting; trenches flipping where new floor was made at their ragged front; the transform letting in sea; the lopsided rift.

## Stable point, 2026-12-05 (after a regression)

Two of the move-pass rules added while chasing feature tests broke whole planets, and were taken out again:

- **"No new sea floor among squeezed parcels"** (and the docking restriction beside it). It patched holes with copies of the crust next to them. In a rift between continents that made copies of continent, in strips ("string cheese"), and the extra crust cancelled what the ledger owed, so no collision belt was ever repaid: land topped out near 800 m. Continent area grew to 108%.
- **"A gap opens only where the plates part"**. Same fault, milder: mountains a third lower.
- **Age decided cell by cell** made plates interleave. Kept in a different form: the older floor still sinks, but decided per plate from the mean age of its sea floor (`plates/buoyancy.ts`).

Kept: the sediment fix and exchange caps, holes patched with arriving crust (no stranded floor at ridges), per-plate buoyancy.

Whole planet, level 6, seed 4, 200 Myr:

|                                | Plate-edge cells | Continent area | Land p99 | Land max |
| ------------------------------ | ---------------- | -------------- | -------- | -------- |
| Before any of this (`edd3081`) | 15.7%            | 90%            | 3,737 m  | 4,727 m  |
| Broken (`587cbc2`)             | 14.9%            | 108%           | 784 m    | 1,252 m  |
| Now                            | 13.6%            | 87%            | 4,136 m  | 4,546 m  |

Feature tests at level 8: 61 pass, 43 fail, 4 not modelled at that point (67 pass, 38 fail after the mountain-building work below). The transform test fails two checks again (sea let in along the fault, volcanic rock made); that is the honest state.

**Rule from now on:** every change to the move pass is measured on a whole planet (plate-edge share, continent area, land heights) as well as on the feature tests, before it is kept. A hole must never be patched with a copy of continental crust: it creates crust and silences the ledger.

## Mountain building: catalogue and state (2026-12-05)

How each kind of range on Earth is made, what makes it here, and where it stands. Level 8 unless said.

| Kind                                 | Earth                                 | Made here by                                                                                                                                 | State                                                          |
| ------------------------------------ | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Collision chain                      | Himalaya, Alps, Zagros                | Crust a plate loses where two continents overlap is handed back to that plate at the join, as squeeze^8 (`mountains.ts`, `plates/ledger.ts`) | **Works.** 5,390 m, 706 km wide above 2 km, 71 km crust        |
| Collision plateau                    | Tibet, Altiplano–Puna                 | Crust near 5.5 km takes no more, so the belt grows outward (`STRONGEST` in `mountains.ts`)                                                   | Rule in place, **no test of its own** (needs a long collision) |
| Subduction range                     | Andes, Cascades                       | Nothing that works: plates are rigid and a margin cannot shorten                                                                             | **Missing.** 690 m. Needs step B (parcels that move)           |
| Continental volcanic arc             | Andes, Cascades                       | `erupt` over the slab                                                                                                                        | Present; too near the trench (72 km)                           |
| Island arc                           | Marianas, Aleutians                   | `erupt` on the upper plate                                                                                                                   | 6 islands along 4,000 km; passes                               |
| Accreted terranes                    | Western North America, Taiwan         | Islands scraped onto the upper plate (`subduction.ts`)                                                                                       | Half kept (53%); never counted as continent                    |
| Old belt wearing down                | Appalachians, Urals                   | Rivers carry what erosion takes to the coasts (`rivers.ts`)                                                                                  | 30% of height left after 60 Myr (target 35%); stays narrow     |
| Foreland basin, fold-and-thrust belt | Ganges plain, Po basin                | Nothing: river load goes to the coast, none stays inland                                                                                     | **Missing**                                                    |
| Rift shoulders                       | East Africa, Red Sea flanks           | Nothing                                                                                                                                      | **Missing**                                                    |
| Fault-block ranges                   | Basin and Range                       | Nothing: no extension inside a plate                                                                                                         | **Missing**                                                    |
| Ranges far from a boundary           | Tien Shan, Rockies (Laramide)         | Nothing: squeeze fades with distance and thickens nothing there                                                                              | **Missing**                                                    |
| Ranges along oblique transforms      | Southern Alps (NZ), Transverse Ranges | Nothing                                                                                                                                      | **Missing**                                                    |
| Hotspot swells and shields           | Hawaii, Yellowstone                   | `hotspots.ts`, `volcanism.ts`                                                                                                                | Partial: piles are worn away under water                       |

### What changed to get chains instead of blobs

Measured on a whole planet (level 7, 200 Myr): land above 3 km was 9.2% of all land in patches about 830 km across; it is now 1.4% at level 8, and patches are about 400 km across at level 7.

1. **Rivers** (`behaviours/rivers.ts`, `plates/rivers.ts`). Eroded rock used to be handed to the next cell downhill as sediment. It could not get away (the exchange caps bind at every level), so it piled a kilometre deep on a range's flanks and turned every chain into a swell. It now goes into one account and is laid down along the coasts, up to sea level. Exact: both ends are counted.
2. **Erosion rate** 3000 → 150 km²/Myr. The old value was tuned while eroded rock stayed on the range. With rock leaving, it flattened everything within 40 Myr.
3. **Each plate has its own ledger.** Crust lost in a collision was handed back across every collision belt on the planet; now only on the plate that lost it.
4. **Sharper belt** (squeeze^8, was ^4) with a **strength limit**: first a narrow chain at the join, then outward growth once it is as high as crust can stand.

Known weak points: rivers are one account for the planet, so a range's sediment lands on every coast, not its own (routing is step D); the collision test keeps 94.7% of its rock, so about 5% is still being lost somewhere; continents shrink to about 85% of their area over 200 Myr.

## Open issues

### Bugs and weaknesses in the core

1. **The move pass does not conserve crust.** When two parcels of the same plate land in one cell, `arrivals.ts` keeps the nearer and drops the other. Holes are patched with copies. The ledger then makes up the difference after the fact. In a subduction run the ledger went to −58 within 5 Myr: the move pass was creating crust. This is also why the transform test keeps 102.7% of its crust against a 102% limit.
2. **A continent cannot be narrowed by acting on cells.** Every cell within a cell's width of a parcel holds a copy of it, so a margin that is thinned or removed regrows from the parcels behind it. This is what stopped step 1 (below).
3. **Exchange caps instead of sub-stepping.** Wear, carry and crust spreading are each capped per neighbour per step (0.05, 0.06, 0.04) so they cannot overshoot. On fine grids erosion therefore runs slower than its rate asks, which is why the level-agreement test fails.
4. **Crust spreading is not conservative in `mountains.ts`.** It is multiplied by a fold pattern there, so a parcel's gain is not its neighbour's loss.
5. **The ledger is invisible.** `status()` does not report what the ledger owes or is repaying. It should; it was the only way to see issue 1.

### Missing physics

| Missing                                         | Fails in                                        | Earth                                 |
| ----------------------------------------------- | ----------------------------------------------- | ------------------------------------- |
| A range and thick crust above a subduction zone | Andes: height 650 m, crust 39 km                | 3–5.5 km, 50–75 km                    |
| Trenches (the sinking plate bending down)       | Andes, Marianas                                 | 1.5–5 km deeper than the floor beside |
| Sinking under sediment                          | Margin: no subsidence under the pile            | about half the pile's thickness       |
| A base level for sediment                       | Margin: break at 920–1,380 m, 300 m of sediment | break at ~140 m, km of sediment       |
| Seamounts that sink instead of eroding          | Hotspot: 2 volcanoes, track 56%                 | chain lasts 80 Myr                    |
| An age–depth curve that flattens                | Planet: sea 5,550 m deep                        | ~3,700 m mean                         |
| Rivers (erosion by drainage area and slope)     | Old range: 3.9× wider, 3% reaches sea           | stays narrow, most reaches sea        |
| Arc melt placed by slab depth                   | Andes, Marianas: arc width                      | 100–170 km behind the trench, narrow  |
| Rifting that thins the crust before it breaks   | Rift, margin: stretched crust on neither side   | 50–300 km of thinned crust            |

Left out on purpose for now, each with a failing or not-modelled check so the gap stays visible: back-arc basins, ridge segmentation and fracture zones, plume heads, subduction initiation, sea-level change.

## Step 1 attempt: what did not work

Four designs for building a range above a subduction zone were tried. None was kept; the last is in a git stash in the cloud workspace (`step 1 attempt 4`).

1. **Old supported-height rule.** Tops out near 700 m. Removing it changes little.
2. **Carry crust inland along each cell's push direction.** The direction comes from seven parcels and is noisy; neighbours push at and away from each other. Holes and bumps, no range.
3. **Carry crust down the slope of the squeeze.** The squeeze field has a long flat tail, so crust spread 900 km wide and only 3 km thicker; the thinned edge was then subducted with 8% of the continent's crust.
4. **Take crust at the edge into the ledger and hand it back across the belt.** Thinning made no range and lost about 3% of the crust. Removing whole cells did nothing: the margin regrew and the ledger went negative.

## Next steps

In order. Each names the tests that decide it.

### A. Sea floor (low risk, local)

One file, `behaviours/seaFloor.ts` and its helpers, no new buffers.

- Age–depth from a plate-cooling model that flattens near 5.6 km.
- Volcanic rock below wave base is not eroded; it sinks with its plate. Islands plane off to sea level and drown.
- Crust sinks under sediment by about half the sediment's thickness where it displaces water.

Decided by: hotspot (track length, island, older end lower), planet (sea depth), margin (sinking under the pile).

### B. Make the move pass conserve crust

The decision still open from the last round. The proposed design:

- When two parcels of the same plate arrive in one cell, add their crust (and sediment) together instead of dropping one.
- When a hole is patched, take the crust from the parcel it copies rather than duplicating it.
- Then shortening can be done honestly: shift the rest positions of a margin's parcels inland at the shortening speed, and their crust thickens where they meet. Collision and subduction become the same rule.

This is the riskiest change so far: it touches every test and could regress the collision test before it helps. Do it on its own commit with the full suite before and after.

Decided by: andes (range height, width, root), collision (must not regress; crust kept), transform (crust kept), levels.

### C. Sub-stepping

Replace the three exchange caps with as many sub-steps of the exchange as the rates need at the current level, so erosion runs at its asked-for rate everywhere. Measure the frame cost at level 9.

Decided by: levels, erosion.

### D. Rivers and a base level

Flow routing (each cell drains to its lowest neighbour), drainage area accumulated downhill, erosion as area^0.5 × slope, sediment carried down until the slope cannot carry it or it reaches the sea, where it fills to sea level and builds outward. Routing could run on the CPU from the readback rifting already takes; measure at level 9 before committing to it.

Decided by: erosion, margin, collision (shed sediment), rift (sediment pile).

### E. Plate bending and trenches

A trench profile on the lower plate in distance from the trench, with a width set by the plate's age. Needs a distance-to-trench value the squeeze pass can carry.

Decided by: andes, marianas (trench depth), margin (narrow shelf above a trench).

### F. Arc melt and rift thinning

- Arc volcanism from the flux of subducted floor, placed where the slab reaches ~100 km depth.
- Rifting thins the crust over a strip before the plate breaks, so new margins start stretched.

Decided by: andes, marianas, accretion (arc position and width, islands, rock counted as continent), rift and margin (stretched crust).

### Small fixes to do along the way

- Make crust spreading in `mountains.ts` conservative.
- Report `owed` and `repaying` in `status()`.

## How to run the tests

- In the docs site: Examples → Tectonic Feature Tests. Pick a level and press Run all tests. Results also appear as plain text under "All results as plain text".
- Stand-alone: the "Tectonic feature tests" artifact page, which runs the suite at level 8 as soon as it opens.
- Code: `apps/docs/src/examples/hex/plateSim/scenarios/` (`tests.ts` for the checks, `geometry.ts` for the bench, `runner.ts`, `page.ts`).
- Level 8 or 9 is the fair test; at level 6 a cell is 176 km and shelves, trenches and arcs cannot pass whatever the rules are.
