# Plate simulation: handoff, remaining issues and action plan

2026-12-06. Branch `hex-sphere-crater-moon` of `kenjinp/hello-terrain` at `ee05255`, pushed, working tree clean. PR #35. Code in `apps/docs/src/examples/hex/plateSim`.

History of every round, with what was tried and dropped, is in `claude/level9-long-run-audit.md`. This doc is what a new session needs to carry on.

## 1. Where things stand

**Level 8 feature tests: 19 checks fail** (24 two days ago). Accretion, transform and erosion pass in full.

**Level 9 audit, seed 4, at 2,000 Myr:**

| | Now | Target | |
|---|---|---|---|
| Plates | 11 | 8 to 20 | pass |
| Rock kept | 100.6% | 97 to 103 | pass |
| Continent area against the start | 101% | 90 to 110 | pass |
| Cells cut off from their plate | 0.01% | under 1 | pass |
| Land above 3 km | 1.1% | 0.5 to 3 | pass |
| Land | 24% | 25 to 35 | fail by 1 |
| Sea shallower than 200 m | 12.7% | 4 to 12 | fail by 0.7 |
| Oldest sea floor | 2,500 Myr | under 300 | fail |

Also at level 9: mean sea depth about 5,000 m (Earth 3,700 m); median plate speed 1.0 to 1.4 cm/yr (Earth about 4).

Only seed 4 has been run since the first audit. Seeds 11 and 23 have not been rechecked.

## 2. Remaining issues

### Failing checks at level 8, by cause

| Cause | Checks | Count |
|---|---|---|
| Lowland does not erode, so margins get no sediment | Rift: sediment against margins 0 to 10 m (wants 500), shelf 22 km (wants 30). Andes: no shelf on the active margin. Margin: shelf break at 450 and 420 m (wants 60 to 250). | 4 |
| Nothing lifts or bends the plate | Rift shoulders 0 m (wants 300 to 1,200). Collision: no foreland basin. | 2 |
| Squeeze from a collision reaches too far and piles a little too high | Plateau: mean 5,600 m (limit 5,500), relief 1,850 m (limit 1,500). Oblique belt 397 km wide (limit 350). Inland range: 740 m high (wants 1,500), 440 m above its surroundings (wants 800), crust 40 km (wants 45). | 6 |
| Arc range built only from recycled sediment, in a band one cell wide at level 7 | Andes: 2,790 m (wants 3,000). Levels 7 against 8: crest 27% apart, width 22% apart (limit 15%). | 3 |
| Plates held by collision joins; old floor not recycled fast enough | Planet: mean sea depth 5,180 m (wants 3,300 to 4,100), median plate speed 1.7 to 1.8 cm/yr (wants 2 to 8). | 2 |
| One each | Island arc: no back-arc basin. Ridge: no transform offsets (5 km, wants 100). Stretching: crust thins to 17 km (wants 22). Hotspot: 419 km of unbroken volcano (limit 400). | 4 |

The count is 21 because the full-suite run and the latest single-test runs differ by run-to-run noise on the plateau and planet checks.

### Known faults that no check catches

- **Resampling churn.** At level 9 about one cell in a thousand is patched every step, 96% of them inside a plate. Patches copy a neighbour; as many parcels land nowhere. Counted on both sides, with a small bias towards gain that is not explained. A correction takes the surplus back off sea-floor sediment (`behaviours/seaFloor.ts`, `plates/arcs.ts`). It is numerics, not physics. Volcanic rock copied by patches is not counted at all.
- **Silted sea floor becomes continent with a full column** (`shapeSeaFloor`, "silted"): adds about 0.4 of a column of crust that no ledger sees.
- **A plate's leading edge is drawn up to a cell further out than painted** on the first steps: a one-off gain of about 1 to 2% of rock in tests with a continent over a trench.
- **Level 7 planet test loses rock** (91%). Level 7 is not a target, but it says something is level-dependent.
- **Plate speed is noisy between runs** at the 2 cm/yr limit, so that check flips.
- **Old depth curve.** Old floor sits at 6,800 m; Earth's levels off near 5,700 m. Fixing it (in `crust.ts`: amplitude 0.41, time 45 Myr) brings mean depth to about 4,200 m at level 9 but pushes shallow sea to 16%. Waiting on lowland erosion.

### Not done

- `plate-tectonics.mdx` docs page is not updated for rivers, arcs, pieces, faults, docking, foundering.
- Seeds 11 and 23 at level 9.
- From earlier, awaiting Ken: the `run-gpu.cmd` benchmark on kenbox; whether to push the local `healpix-comparison` branch.

## 3. Action plan

Order is by checks fixed per unit of risk. Every item is judged on its level 8 tests **and** the level 9 audit before it is committed.

### A. Lowland erosion towards sea level
- **What:** replace the fixed 520 m base level (`PLAINS`) with erosion that follows the slope to the coast, slow on flat ground.
- **Fixes:** the four margin and shelf checks; interiors get relief.
- **Then:** bring in the Earth depth curve for old floor, which needs shelves held back first.
- **Watch:** continent area and land at level 9; the erosion test (range survival 35 to 85% over 60 Myr).

### B. Mantle heat field, as a map layer only
- **What:** one field, heat under each cell, on a coarse grid (level 5 or 6). Slabs cool it, continents insulate it, young floor vents it. Flow runs from hot to cold. It drives nothing yet; it is drawn.
- **Decide from it:** whether it organises into a few upwellings and downwellings. If not, stop.
- **Cost:** small. New file `systems/mantle.ts`; one more map layer.

### C. Plates ride the mantle
- **What:** each plate's drive is the flow added up under it, replacing the random drift in `plates/mantle.ts`. Keep the old drive behind a setting until the audit matches.
- **Should replace:** slab pull as a counted force, strain under big continents, foundering by plate-average age, dice-placed hotspots.
- **Expected:** continents gathering and breaking up; trenches where floor is old. Plate speed is about even odds without item D.
- **Watch:** every test moves. Budget three or four rounds at level 9.

### D. Collided plates become one
- **What:** two plates whose shared join has stopped closing merge.
- **Why:** measured: plates are held by 70 to 350 cells of continent-on-continent join each, with grip up to five times the mantle's drive. Doubling slab pull changed nothing.
- **Fixes:** plate speed; probably plate count stability.

### E. The surface lifts and sags
- **What:** hot mantle lifts the surface, cold pulls it down (from B); a load bends the plate down beside it and unloading lifts the flanks (same smoothing technique as `systems/faults.ts`).
- **Fixes:** rift shoulders, foreland basin; gives back-arc basins a cause.
- **Note:** an earlier attempt to lift warm *crust* by its heat channel failed (Andes +40 m, plateau over its limit). This is a different source: the mantle field, not crust heat.

### F. Squeeze that reaches the right distance
- **What:** scale collision squeeze by how head-on the boundary is; let old thick belts take squeeze first; retune the strength limit in the same change.
- **Fixes:** plateau, oblique, inland range (six checks).
- **Risk:** highest. These tests pull against each other; scaling by head-on alone broke the plateau once.

### G. Arc crust by distance, not by squeeze band
- **What:** lay arc crust at a distance from the trench in km, so the same amount lands in the same width at every level.
- **Fixes:** levels 7 against 8; maybe Andes height. If still short, the missing physics is shortening of the upper plate.

### H. Singles
Back-arc basin (after C and E), ridge transform offsets seeded at rifting, hotspot pulsing. Stretching limit: raising it to 24 km was tried and broke two other checks.

## 4. How to work on it

### Rules Ken has set
- Simple, organised code. Physical simulation over heuristics. Features and systems kept apart. Must run in real time.
- Work stays on the GPU; no per-cell readback.
- Nothing is reported as working until measured on a whole planet at level 9 as well as on the feature tests.
- Iterate without stopping to ask. Commit checkpoints that hold up.
- Commit messages end with the `Co-Authored-By` and `Claude-Session` lines. Push with `git -c push.negotiate=true push origin hex-sphere-crater-moon`.
- `AGENTS.md`: functions over classes, no three.js in library internals, no module-scope variables, docs kept in step with the API.

### Measuring
- **Cloud harness** `/tmp/gpucheck` (software GPU; may need rebuilding in a new session). Level 7 single tests take 40 to 70 s; level 8 is too slow; the level 7 planet test takes about 280 s.
  - `FEAT_QUERY="" node buildfeatures.cjs 7`, then `timeout 280 node runpage.mjs "only=<id>&level=7&dump=<km>&at=<x>" <name>`.
- **Kenbox GPU**, through two private artifacts opened in Chrome:
  - Feature tests: `https://claude.ai/artifact/93TfQGgXSZ6ZvRhGthggTY`. Build with the test list baked in (`kb.sh "only=a,b"`), publish, open, wait 30 to 80 s. Failing checks show in three columns.
  - Long-run audit: `https://claude.ai/artifact/PPTcU5zp7RSRpA3EZcQ6Ue`. `node buildaudit.cjs 9 4 2000 250 <outDir>`, publish, open, wait about 4 minutes.
- **Finding a cause:** switch one thing off at level 9 and rerun, or count by kind into spare counter slots and print from the census. Both have found faults that reading the code did not. Tracing through sediment is unreliable (erosion and burial remove it); the age channel works.

### Pitfalls that have each cost a round
- **TSL scope.** A variable or expression first used inside an `If` does not exist after it. Declare with `.toVar()` before the branch. `If` callbacks also run later than the code around them, so do not index by call order.
- **An expression used twice** must be a `.toVar()`.
- **Eight storage buffers per pass** is the limit. Plate data and hotspots are uniform arrays for that reason.
- **Anything "per step" depends on level** (a step is 0.26 Myr at level 7, 0.066 at level 9), and anything "per census" depends on how often the host calls `reorganise` (every 6 Myr in the tests). Write rates in years.
- **Counters wrap at 2^32.** Take differences as signed numbers; never read a running total as an amount.
- **A change that passes its own test can drain the planet.** The arc ridge, ungated stretching and the bare patch each did.
- **Both sides of an exchange between neighbours must read the same numbers**, or rock appears from nothing.

### Map of the code
- `systems/`: GPU passes. `moveCrust` (carry parcels, overlaps, gaps), `ageCrust` (everything that happens in place), `faults` (how head-on each boundary is), `capturePieces` (stray pieces), `surveyPlate` (rift cuts).
- `behaviours/`: one rule each. `arrivals`, `docking`, `subduction`, `spreading` run in the move; `surroundings`, `mountains`, `arcs`, `volcanism`, `rivers`, `burial`, `seaFloor` in the ageing.
- `plates/`: CPU side, a few hundred numbers per census. `census`, `forces`, `ledger` (collision crust), `arcs` and rivers accounts, `rifting` (splits and foundering), `mantle`, `reorganise`.
- `scenarios/`: `tests.ts` (feature tests), `audit.ts` (long run), `runner.ts`.
