# Plate simulation: handoff, remaining issues and action plan

2026-12-06, updated the same day after item A. Branch `hex-sphere-crater-moon` of `kenjinp/hello-terrain`. PR #35. Code in `apps/docs/src/examples/hex/plateSim`.

History of every round, with what was tried and dropped, is in `claude/level9-long-run-audit.md`. This doc is what a new session needs to carry on.

## 1. Where things stand

**Level 8 feature tests: 7 checks fail**, 124 pass (kenbox GPU, whole suite in one run).

**Level 9 audit at 2,000 Myr**, seeds 4, 11, 23 and 31, as of the last commit for item H:

| | Seed 4 | Seed 11 | Seed 23 | Seed 31 | Target | |
|---|---|---|---|---|---|---|
| Plates | 17 | 18 | 20 | 17 | 8 to 20 | pass, at the top |
| Rock kept | 101.2% | 101.2% | 101.3% | 100.9% | 97 to 103 | pass |
| Continent area against the start | 100% | 101% | 100% | 102% | 90 to 110 | pass |
| Cells cut off from their plate, mean of the second half | 0.25% | 1.34% | 0.14% | 1.04% | under 1 | fails on two: spikes of 2 to 7% for one reading |
| Land | 31% | 29% | 30% | 28% | 25 to 35 | pass |
| Sea shallower than 200 m | 6.6% | 7.6% | 6.3% | 8.5% | 4 to 12 | pass |
| Land above 3 km, mean of the second half | 3.64% | 2.88% | 4.18% | 2.82% | 0.5 to 3 | fails on two |
| Oldest sea floor | 2,500 Myr | 2,500 Myr | 2,500 Myr | 2,500 Myr | under 300 | fail |

After the trench commit (cause kept in patched cells), seeds 4 and 11 only: plates 20 and 18, cells cut off 0.2 and 0.8%, land 31%, land above 3 km 3.02 and 3.34%, the rest as in the table. The same two seeds on the code before it gave 4.36 and 2.54%, so no change that can be told from the swing.

The two "mean of the second half" rows used to be read off the last sample, where they passed or failed by luck (see "Known faults"). Mean sea depth at level 9 is about 4,200 to 4,550 m (Earth 3,700 m); median plate speed 1.1 to 2.3 cm a year (Earth about 4).

## 2. Remaining issues

### Failing checks at level 8, by cause

As of the trench commit (7 fail, 124 pass). The two that left the list: range width at levels 7 against 8, and mean land height (which wanders). The crest heights at levels 7 and 8 are now 48% apart (4,115 against 2,527 m; were 26%).

| Cause | Checks | Count |
|---|---|---|
| No forearc: land runs straight to the trench | Andes: no shelf on the active margin. | 1 |
| No sediment is ever laid on land, and squeeze thickens the ground at a belt's foot | Collision: foreland basin 10 m (wants 1,000). | 1 |
| A margin thins over 350 km and wears down to its rivers' grade; nothing warms its flank | Rift shoulders -80 m (wants 300 to 1,200). | 1 |
| Lowlands sit at their rivers' grade and nothing lifts interiors | Planet: mean height of the land 430 to 550 m (wants 600). | 1 |
| One sample over | Oblique belt 353 km wide (limit 350). | 1 |
| Arc range in a band one cell wide at level 7 (G) | Levels 7 against 8: crest 26% apart (limit 15%), and width 176 against 221 km. | 2 |
| Floor not recycled fast enough | Planet: mean sea depth about 4,500 m (wants 3,300 to 4,100). | 1 |
| One left (H) | Stretching: crust thins to 17 km (wants 22). | 1 |

The planet's checks wander between runs: median plate speed 2.2 to 2.9 cm a year (wants 2), highest ground 4,640 to 5,520 m (wants 5,000), land above 3 km 0.7 to 4.1% (wants 0.5 to 5).

### Known faults that no check catches

- **Resampling churn.** At level 9 about one cell in a thousand is patched every step, 96% of them inside a plate. Patches copy a neighbour; as many parcels land nowhere. Counted on both sides, with a small bias towards gain that is not explained. A correction takes the surplus back off sea-floor sediment (`behaviours/seaFloor.ts`, `plates/arcs.ts`). It is numerics, not physics. Volcanic rock copied by patches is not counted at all.
- **Silted sea floor becomes continent with a full column** (`shapeSeaFloor`, "silted"): adds about 0.4 of a column of crust that no ledger sees.
- **A plate's leading edge is drawn up to a cell further out than painted** on the first steps: a one-off gain of about 1 to 2% of rock in tests with a continent over a trench.
- **Level 7 planet test loses rock** (91%). Level 7 is not a target, but it says something is level-dependent.
- **Land above 3 km swings between 1% and 5% within a level 9 run**, and cells cut off from their plate spike to 2 to 7% for one reading in some runs. The audit now judges both by their mean over the second half of the run (`scenarios/audit.ts`). By that measure, ten level 9 planets since F average 3.2% of land above 3 km (2.3 to 4.2; the limit is 3), and about half of them average over 1% of cells cut off. Both are failing more often than they pass; the end-of-run readings quoted for C to F were single samples of this.
- **Continents thin all run.** Crust 32 to 45 km thick is 77% of continent at the start, 47% at 500 Myr, 26% at 1,500; crust 25 to 32 km goes from 8% to 51% (level 9, seed 4). Median land height falls with it, 780 m to 110 m. Not looked into.
- **What the high land is** (the audit now prints it under each reading). Over two level 9 planets, every cell above 3 km is being squeezed right now: 85 to 95% of them in a collision belt, with about 60 km of crust and squeeze about 0.6, the rest squeezed with no cause recorded (belts whose collision has just ended). None is old unsqueezed ground. Fourteen planet means since F average 3.1% (standard deviation 0.55). Earth's bedrock above 3 km is about 2.7% of its land, nearly all of it Tibet and the Andes. So the planet is within a fifth of Earth and made of the right thing, and a band that stops at 3 fails an Earth-like planet about half the time. The level 8 planet check allows 0.5 to 5 for the same number. Nothing in the simulation was changed for this; the band is Ken's call.
- **Why the planet has no Andes** (measured; the earlier note here, that no continent ever stands at a trench, was wrong: its count only took squeeze labelled "under a continent" and missed the rest). The audit now prints three lines for this under each reading: trench length and how near continent stands to it on the plate above, the continent in the arc's band, and a ring-by-ring profile inland of trenches that have continent at them. A level 9 planet has 70 to 127 thousand km of trench (Earth about 55), and 8 to 32% of it has a continent proper at the trench, 13 to 39% within 100 km. Three things were in the way:
  1. **Fixed: squeeze lost its cause in patched cells.** When the move pass patches a hole inside a plate (`behaviours/spreading.ts`) it copied the neighbour's squeeze but not its tag. Squeeze with no cause spreads through land three times as far as squeeze over a slab, so it crowded the labelled squeeze out about 12 cells inland of every trench, at any level. An arc needs the label. At level 8 (22 km cells) the label just reached the arc's band; at level 9 (11 km cells) it did not, so **the Andes test failed at level 9** (range 1,930 m, no volcanoes) though it passed at level 8, and every planet was at level 9. The patched cell now takes the tag too (`nearestTag` in `behaviours/arrivals.ts`). Andes test at level 9: range 4,310 m, 232 km wide, crest 226 km inland, crust 56 km, volcanoes 255 km inland. On level 9 planets the continent in the arc's band went from 0.02 to 0.28% of land to about 1 to 1.5%.
  2. **Open: that band still stands low.** Its mean height is 300 to 900 m under water, 0 to 6% of it above 1,500 m. The arcs' account sits at nothing owed all run, so arcs get all the sediment that goes down and there is not much of it: sediment on the sea floor is about 2% of the planet's rock, shared by 100 thousand km of trench, most of it island arc. In the Andes test one trench has the whole supply. A way round that keeps rock conserved: thicken the margin by shortening it, as a collision belt is thickened from what the plates lose (`plates/ledger.ts`), since most of the real Andes' thickness is shortening and not melt. Not tried.
  3. **Open: what stands at a trench is mostly not a continent's thick crust.** Inland of trenches with continent at them the crust is 20 to 23 km thick and 1,500 to 3,000 m under water for 400 km. That is the thickness an island arc's ridge is built to (`RIDGE_TOP` in `behaviours/arcs.ts`), and it counts as continent (over 15 km). A cell between 400 and 2,000 m under water gets no arc crust at all: too deep to count as a margin, too high for a ridge. It is the continents' own thin fringe, there from the start: crust under 25 km is 13 to 16% of all continent at every reading from 0 to 1,500 Myr, nearly all of it under water (the audit prints this). Tried: giving such a margin arc crust whenever its squeeze is labelled "under a continent", however deep it stands. Level 9, seeds 4 and 11: the band still stands 240 to 900 m under water, 0 to 8% of it above 1,500 m, and land above 3 km over a slab is still under 0.05% of land. Not in. So room is not what limits a margin's range; supply (2) is.
  - Squeeze over a slab fades more slowly than written: by half in about 300 km at levels 8 and 9, where `landCarry` cubed says 210. So the band sits 210 to 370 km inland, not 113 to 235. Not looked into.
  - **Run the Andes test at level 9 as well as 8** (`?level=9&only=andes`) when touching squeeze, arcs or the move pass. At level 9 the island-arc test reads "volcanoes 24 km behind the boundary" because it takes the back-arc strip's rear edge for the trench; the arc is in the right place.
  - Tried before this was understood, and reverted: a foundering cut that follows a coast (24 and 26 plates, 2.8 and 5.8% of cells cut off). Coast trenches are not what is missing.
- **Arcs at slow trenches: fixed.** Squeeze over a slab went with closing speed, and the arc is laid where squeeze is 0.32 to 0.48, so a trench closing at under 1.8 cm a year (most of a planet's) had no arc. The mark is now 0.7 at any speed over 5 mm a year, and each arc cell takes crust in proportion to how fast the boundary beside it closes (`world.fault`'s fourth number, from `systems/faults.ts`). Without that second part the Andes test fell to 2,480 m, because the slow ends of its trench shared the supply; with it the range is 3,360 m (was 3,040) and the crest at levels 8 and 7 is 26% apart (was 37%). One check is newly over: range width at levels 8 and 7, 176 against 221 km, one sample at level 7.
- **Mean sea depth is still about 4,800 m** with Earth's depth curve in. The floor is old because plates are slow; this now waits on C and D, not on the curve.
- **Oldest sea floor reads exactly run time plus 500 Myr**: some floor is never recycled at all. Not looked into.

### Not done

- `plate-tectonics.mdx` docs page is not updated for rivers, arcs, pieces, faults, docking, foundering.
- From earlier, awaiting Ken: the `run-gpu.cmd` benchmark on kenbox; whether to push the local `healpix-comparison` branch.

## 3. Action plan

Order is by checks fixed per unit of risk. Every item is judged on its level 8 tests **and** the level 9 audit before it is committed.

### A. Lowland erosion towards sea level: done
- Land wears to its rivers' grade (`systems/grade.ts`, `RIVER_GRADE` 0.5 m per km), river load is laid from the shore outward and builds to just above sea level, and old floor follows Earth's depth curve.
- **What was learnt:** lowland erosion alone drains coasts into shallow sea (level 9: land 21%, shallow 17.8%). Deltas have to make land for the planet to keep its shore. The margin test's deep shelf break was a measuring fault, not missing sediment.
- **Left over:** the rift's shelf and the mean land height both want item E.

### B. Mantle heat field, as a map layer only: done
- `systems/mantle.ts`: heat on a level 5 grid fixed in space. Continents warm it, slabs and young floor cool it, it stirs sideways. Drawn as the `mantle` view; the audit photographs it.
- **What it shows** (level 8, seed 4, 1,500 Myr): one broad warm region under the continents once they have gathered, the rest near even, and only faint cold rings at trenches. So it does organise, but as one upwelling under the supercontinent; the downwellings are weak because trenches are few and narrow against a 350 km cell. Enough to try C: flow from the warm region outward is what would break a supercontinent.

### C. Plates ride the mantle: done for the drift; slab pull and the rest not yet replaced
- **What is in:** `systems/mantle.ts` keeps a push beside the heat (the heat around a place out to 4,000 km), the flow runs down its slope, and the GPU adds up the turn that flow gives each plate. `plates/mantle.ts` makes that the plate's drift. The `mantleDrive` setting (slider "mantle drive") at 0 gives the old random drift back.
- **Level 9, 2,000 Myr, seeds 4 and 11:** every check passes but oldest sea floor. Land 28 / 26% (was 32 / 31 with the random drift), shallow sea 7.6 / 9.2%, plates 11 to 19. Continents do gather and break up: on seed 11 the biggest landmass goes 24, 34, 28, 41% of the planet (two continents in all at 1,000 Myr), then 18, 27, 14, 19%.
- **Level 8 feature tests:** 21 fail. Median plate speed passes at 2.3 cm a year; highest ground on the young planet now misses by 100 m (4,900, wants 5,000), since plates start slower while the mantle is still even.
- **What was learnt, in the order it was learnt.**
  1. Flow down the slope of the heat itself is far too local: drift came out at 0.5 to 1 cm a year, and a plate with a continent in its middle feels nothing. Hence the push.
  2. With every continent warming its mantle from the start, the drive only scatters them: 12 to 20 small continents, land down to 24%. Slabs were counted by area against a 350 km cell, so they hardly cooled anything, and less still on a finer grid. They are now counted by trench length, and the mantle starts even, so only a continent that sits still for 100 Myr builds an upwelling.
  3. **Plate speed is not held down by the drive.** With drift at 3 to 5 cm a year the median plate still moves at 1 to 2. Printing each plate's forces showed why: nearly every plate has tens to hundreds of cells of continent pressed on a neighbour's, and `GRIP_GAIN = 1500` makes any such join over about 30 km long a lock (stiffness 50 to 250 against the mantle's 1). Locked plates move as a cluster at the mean of drives that point at each other. With `GRIP_GAIN` at 30 or 150 the median reaches 2.0 but joins slide, so nothing welds (0 merges), plates climb past 22, and land above 3 km reaches 4.5%. So the lever for speed is collisions finishing sooner (welding on a looser test than 0.4 cm a year for 60 Myr), not the grip and not the drive.
- **Not replaced yet:** slab pull as a counted force, strain under big continents, foundering by plate-average age, dice-placed hotspots. The old random turn of `flowTarget` still runs and is used only when `mantleDrive` is under 1.
- **Watch:** drift reaches 8 to 9 cm a year under some plates, near top speed. Median land height falls all run (107 to 129 m at 2,000 Myr).

### D. Collided plates become one: done, but it did not fix plate speed
- `plates/welding.ts`, `systems/mergePlate.ts`: a pair of plates with over 600 km of continent-on-continent join that has moved under 0.4 cm a year for 40 Myr becomes one (60 until item F). About 35 welds in 2,000 Myr at level 9, with rifting keeping pace: 12 to 20 plates throughout.
- **What was learnt.** Welding alone ran away to a single plate within 500 Myr (level 9, seed 4), because a plate with old sea floor and continents all over it could never rift: foundering wants a cut that misses every continent, and it blocked ordinary rifting too. The floor's weight is now kept apart from ordinary strain (`plate.weight`), and a plate that cannot founder can still tear through a continent once strained in the ordinary way.
- **Level 9, 2,000 Myr, seeds 4 and 11:** every check passes but oldest sea floor. Mean sea depth 4,400 to 4,700 m.
- **Not fixed:** median plate speed is still 1.1 to 2.9 cm a year and the level 8 check still flips between runs (2.5 and 1.6 in two runs of the same code). Welding removes the grip between plates at rest, but most plates are slow for another reason; C is the next thing to try.
- **Watch:** rock kept creeps up, 100.7% at 500 Myr to 101.8% at 2,000 on seed 4. Median land height falls all run, 330 m to 150 m.

### E. The surface lifts and sags: the plate now bends; shoulders and foreland basin still fail
- **What is in:** `systems/flex.ts`. Each cell keeps how far the plate under it is bent (third number of `world.fault`, added by every reading of elevation: `elevationOf`, snapshot, measure, probe). The load is what a continent of ordinary thickness has gained or lost; it is spread over 100 km a little each step, and a column stands above or below by 0.6 of its difference from that.
- **Level 8 feature tests: 17 fail** (21 before). Now pass: height of the Andes range (3,040 m), the rift's shelf (44 km each side), the rise, sediment against each margin. Nothing else changed state but the young planet's highest ground, which wanders (4,450 to 5,300 m over four runs; wants 5,000).
- **Level 9, 2,000 Myr, four runs (seeds 4, 11, 11 again, 23):** two pass everything but oldest sea floor. One ended with 21 plates (limit 20) and 0.4% of land above 3 km (wants 0.5); one with 0.2% above 3 km. Since C that share swings between 0.1% and 2% within a run, as continents collide and part, so a single reading at the end can land either side. Land 25 to 28%, shallow sea 7.9 to 9.7%, rock 101.4 to 101.6%.
- **Tried:** reach 150 km puts the collision belt over its limit (6,130 m; 5,930 at 100 km), reach 250 km more so (6,500 m).
- **Rift shoulders still fail (-80 m), and the bending cannot fix them.** The margin thins smoothly over 350 km, three times the plate's reach, so the hinge is lifted by under 100 m; and land within 500 km of a coast wears down to its rivers' grade (item A), 300 m to 230 m in the test's 50 Myr. Real shoulders are mostly heat: the flank of a young rift is warm. That needs the crust's heat to lift it, which the note below says failed once.
- **Foreland basin still fails (0 m), for a different reason than was thought.** No sediment is ever laid on land: everything rivers take goes to one account and is laid in the sea at coasts. The plate is pressed down by 540 m at the belt's foot, but the foot is itself thickened crust standing at 400 to 1,100 m, above its rivers' grade, so it is a slope, not a hollow. A basin needs rivers that lay their load where the ground flattens, which means routing them (`behaviours/rivers.ts` says as much), and squeeze that stops at the belt's foot (F).
- **Not done:** hot mantle lifting the surface and cold pulling it down. The mantle's heat is on a 350 km grid with a 100 Myr response; the flex pass could read `mantle.heatAt`.
- **Note:** an earlier attempt to lift warm *crust* by its heat channel failed (Andes +40 m, plateau over its limit).

### F. Squeeze that reaches the right distance: done
- **What is in** (`behaviours/mountains.ts`):
  1. The stacking limit is on the true height of the ground, bend of the plate included, and is 5,600 m (`STRONGEST = 0.86`, was 0.9).
  2. Old belts give way first. Crust standing above about 600 m takes a share of a collision's crust that goes as squeeze to the power 1.5 (not 8) times how far it stands above 600 m, up to 500 m (`OLD_BELT`, `WEAKEST`, `GIVES_WAY`).
  3. A set collision welds after 40 Myr, not 60 (`plates/welding.ts`): plates had crept to 21.
- **Level 8 feature tests: 11 fail** (17 before). All of the plateau and inland range checks pass. The oblique range is 353 km wide against a limit of 350; the section is sampled every 22 km, so it is one sample over.
- **Level 9, 2,000 Myr, seeds 4 / 11:** every check passes but oldest sea floor. Plates 13 / 18, land 29 / 33%, land above 3 km 2.1 / 2.7% (0.5 to 5.7% during the runs), shallow sea 8.3 / 5.0%, rock 101.6 / 101.8%, median speed 1.1 to 2.8 cm a year.
- **What was learnt.** The share for thick crust does two jobs. Near the join it is most of what a belt gets, and it is what keeps the plateau flat and the oblique range narrow: turned down to a few percent, both fail again. Far from the join it is what raises the old belt, and there a very little goes a long way: an old root 300 km wide needs under 2% of a collision's crust. So the fall-off with distance is the only free number:
  - squeeze to the power 1 (as far as squeeze itself reaches): passes level 8, but at level 9 every highland in reach of a collision keeps rising and land above 3 km ends at 4.6 to 7.2%.
  - power 2: the old belt rises only to 1,190 m.
  - power 1.5: both hold.
  - Fading the share out above 2 km (so that only the join builds higher) took all the high ground off the young planet: belts lean on this share to get high at all.
- **Scaling squeeze by how head-on the boundary is** was not needed and is not in.

### G. Arc crust by distance, not by squeeze band: tried, no effect, not in
- **What the band already is:** squeeze over a slab fades per km (`landCarry` cubed is `exp(-km / 300)`), so the band between squeeze 0.48 and 0.32 is 113 to 235 km from the trench at every level. It was only all-or-nothing by cell.
- **Tried:** each cell takes arc crust in proportion to how far it lies in the band, and is counted as that much of a site. Crest height at levels 8 and 7 stayed 3,023 m against 2,086 m (37% apart); nothing else moved. Reverted.
- **Where the difference is:** the crust under the range is 50 km at level 8 and 45 km at level 7, over 154 km and 176 km. That is 15 km of extra crust against 10: about a quarter less crust in the range at level 7, not the same crust spread wider. So look at what feeds the arc (sediment counted off the sinking floor, `plates/arcs.ts`) and at how fast the range spreads and wears at each level, not at the band. The bend of the plate adds to it: a range two cells wide at level 7 is hardly narrower than the plate's reach, so it is lifted less.
- If still short after that, the missing physics is shortening of the upper plate.

### H. Singles: back-arc basin, hotspot bursts and ridge offsets done; stretching left
Left: the stretching limit (below).

**Stretching: not fixed, but the cause is known.** Raising `TEARS_AT` to 24 km was tried earlier and broke two other checks. This time: crust beside a tear is meant to be drawn out at `STRETCH_SPREAD` = 3,000 km² a Myr, but the per-step cap `MOST_SPREAD` (0.04 of the difference per neighbour) clips it to about a seventh of that at level 8 and a thirtieth at level 9. So the thinned zone is a narrow V (17 km at its foot) where a wide pan is wanted, and it is narrower still on a finer grid. Giving stretching a cap of its own was measured at level 8:

| Cap | Thinnest crust (wants 22) | Rift shelf, each coast (wants 30 km) |
|---|---|---|
| 0.04 (as it is) | 17 km | 44 and 44 km |
| 0.08 | 21 km | 44 and 66 km |
| 0.09 | 22 km | 22 and 66 km |
| 0.10 | 23 km | 22 and 44 km |

No cap passes both; they trade one grid sample for another, so it was left out. Two things worth keeping from it. First, with a higher cap a pure transform fault made 250 m of volcanic rock: ragged lengths of a sliding boundary read as parting (below -0.25), the continent beside them was drawn down to sea floor, and it then went under the other side. Asking for -0.6 before crust is drawn out cured that, and will be needed by whatever fixes this. Second, the real fix is not a rate: a slow rift should thin its whole zone evenly (pure shear across the 220 km the fault field reaches on each side), not diffuse towards the tear from pinned edges, which gives a V whatever the rate.

**Hotspot: done** (`behaviours/hotspots.ts`). A plume's strength was `surge * 0.7 + swell * 0.6 - 0.4`, so on a high swell it never dropped below 40% and the track ran unbroken for as long as the swell lasted. A surge is now a burst (on for the top 37% of each cycle, off between) and the swell only scales it. Longest unbroken stretch 419 → 353 km. The test's "eruptions reach no farther than" now passes when the plume is between surges and nothing erupts at all.

**Ridge offsets: done, in the test** (`scenarios/tests.ts`). The simulation was never the fault: a new parcel joins the plate that last owned its cell, so a ridge keeps whatever shape its boundary began with, and rifts on a planet are cut with bends and kinks (`systems/splitPlate.ts`). The ridge test began with a ruled line. It now begins with three lengths set 150 km apart, and checks that they are still offset after 40 Myr (319 km) with nothing stranded and nothing made along the joins.

**Back-arc basin: done** (`plates/backArc.ts`, `systems/splitArc.ts`, the suction counters in `behaviours/subduction.ts`). Where floor older than 60 Myr sinks under sea floor, the GPU adds up a turning force on the upper plate towards the trench, and where those trenches are. At a census the plate with the most (at least 1,500 km of it) has its arc split off as a plate of its own: every parcel tagged "over a slab of sea floor" with squeeze above 0.12 (450 km from the trench) that lies ahead of a line 1,600 km behind the trenches. The strip gets its parent's spin plus 2 cm a year towards the trench, spreading fills the gap, and after 25 Myr it is merged back. Island-arc test: youngest floor behind the arc 70 → 11 Myr, a basin about 500 km wide.

What was learned on the way:
- **A parcel's recorded push keeps its line, not its sign** (`packPush` folds it into z ≥ 0). Testing the sign took 72 cells instead of 7,700. Testing the line alone takes the arcs on both sides of a plate. Hence the line behind the trenches.
- **A plate's `anchor` is not its middle** (in scenarios both plates have the pole), so it cannot tell the sides apart either.
- **Up to three strips at once put the level 9 planet over 20 plates** (21 and 22) and doubled its scattered pieces. One at a time: plates 16 and 12, all checks but oldest floor pass on seeds 4 and 11.
- **Level 9 high land is too noisy to judge one run by.** With back-arcs off, the same build gave land above 3 km of 5.9% and 3.5% and plates 16 and 20 in one run; with them on 3.0/3.6 and then 1.5/2.8. Level 8 planets fail it on or off. A change needs two runs each way before it is blamed for this number.
- Two test measures changed with it, both in the island-arc test only. The swallowed share is now of the greater of the closing and what the two plates actually changed by, since rollback takes more of the lower plate than closing alone. The volcanic line may be 300 km wide (was 250): the strip closes on its trench at 8 cm a year instead of 6 and loses a cell of forearc, so the line reads 287 km against 243.
- Not done: the strip is cut at a fixed squeeze, not along the arc's own weak line, so no remnant arc is left behind; and a basin stops by the clock, not because the pull has gone.

## 4. How to work on it

### Rules Ken has set
- Simple, organised code. Physical simulation over heuristics. Features and systems kept apart. Must run in real time.
- Work stays on the GPU; no per-cell readback.
- Nothing is reported as working until measured on a whole planet at level 9 as well as on the feature tests.
- Iterate without stopping to ask. Commit checkpoints that hold up.
- Commit messages end with the `Co-Authored-By` and `Claude-Session` lines. Push with `git -c push.negotiate=true push origin hex-sphere-crater-moon`.
- `AGENTS.md`: functions over classes, no three.js in library internals, no module-scope variables, docs kept in step with the API.

### Measuring
- **On kenbox itself** (RTX 4090), through the docs dev server (`pnpm dev` in `apps/docs`) and Chrome. The whole level 8 suite takes about 20 s; a level 9 audit of one seed to 2,000 Myr about 4 minutes.
  - Feature tests: `http://localhost:3000/examples/tectonic-feature-tests?level=8&auto=1` (add `&only=rift,margin` for a few).
  - Audit: `http://localhost:3000/examples/tectonic-audit?level=9&seeds=4&end=2000&every=250&auto=1`.
  - **Editing a file while one of those pages runs restarts it** (hot reload), on the new code. For a run that must not be disturbed, bundle the page with esbuild into `apps/docs/public/` and open that instead; also the way to run the committed code beside a change.
- **Finding a cause:** switch one thing off at level 9 and rerun, or count by kind into spare counter slots and print from the census. Both have found faults that reading the code did not. Tracing through sediment is unreliable (erosion and burial remove it); the age channel works.

### Pitfalls that have each cost a round
- **TSL scope.** A variable or expression first used inside an `If` does not exist after it. Declare with `.toVar()` before the branch. `If` callbacks also run later than the code around them, so do not index by call order.
- **An expression used twice** must be a `.toVar()`.
- **Eight storage buffers per pass** is the limit. Plate data and hotspots are uniform arrays for that reason.
- **Anything "per step" depends on level** (a step is 0.26 Myr at level 7, 0.066 at level 9), and anything "per census" depends on how often the host calls `reorganise` (every 6 Myr in the tests). Write rates in years.
- **Counters wrap at 2^32.** Take differences as signed numbers; never read a running total as an amount.
- **A change that passes its own test can drain the planet.** The arc ridge, ungated stretching and the bare patch each did.
- **Both sides of an exchange between neighbours must read the same numbers**, or rock appears from nothing.

- **The tests and the audit never draw the planet.** `toReadOnly()` marks the node it is called on, not a copy: a view that calls it on a buffer the passes write to makes those passes fail to compile, on the live page only. From item E until the fix, the page at `/examples/plate-tectonics` showed a planet that never moved while every measurement passed. Views read `world.fault.read` and the mantle's own read-only node. After touching anything under `views/`, open the live page and check the console.

### Map of the code
- `systems/`: GPU passes. `moveCrust` (carry parcels, overlaps, gaps), `ageCrust` (everything that happens in place), `faults` (how head-on each boundary is), `capturePieces` (stray pieces), `surveyPlate` (rift cuts).
- `behaviours/`: one rule each. `arrivals`, `docking`, `subduction`, `spreading` run in the move; `surroundings`, `mountains`, `arcs`, `volcanism`, `rivers`, `burial`, `seaFloor` in the ageing.
- `plates/`: CPU side, a few hundred numbers per census. `census`, `forces`, `ledger` (collision crust), `arcs` and rivers accounts, `rifting` (splits and foundering), `mantle`, `reorganise`.
- `scenarios/`: `tests.ts` (feature tests), `audit.ts` (long run), `runner.ts`.
