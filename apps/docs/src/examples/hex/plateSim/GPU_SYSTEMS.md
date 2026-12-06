# GPU simulation systems and validation contract

Status: implementation in progress. The December 6 requirement supersedes the
optional CPU river routing in the original plan. This document describes the
migration boundary; it does **not** claim that the current implementation meets it.

## State ownership

All evolving physical state belongs to GPU storage: material columns and origin,
thermal age, deformation, sediment provenance, water/drainage state, plate pose,
angular velocity, loads, strain, activity, mantle forcing, rift topology, physical
clock, and conservation totals. The host may supply initial conditions and user
inputs, submit passes, render their outputs, and inspect snapshots asynchronously.
An inspection readback must never determine the next simulation pass, time step,
force, transport amount, or topology change. Initial grid construction is static
input, not an evolving simulation.

Both `PlateTectonicsScene` and `TectonicEarthScene`, and the feature runner, call
`createPlateSim`. Fixtures must execute those same system builders. A separate
fixture implementation cannot establish correctness of the interactive path.

## Current behavior inventory

Read/write abbreviations: C = continental column, S = sediment, V = volcanic
column; P = plate state; R = rest position/owner; T = thermal age and material
metadata; B = boundary cause/distance/closing rate; Q = conserved passive markers.
C currently uses a 42.9 km reference column, while S/V use 6.5 km. Any physical
volume sum or reservoir conversion must account for that ratio. Distances are km,
areas km², time Myr, angular rates rad/Myr. Display heights are metres above sea
level. The dimensional candidates are recorded separately in SCENARIO_RESULTS.

| Behavior / source | State read → written | Current execution | Physical model and remaining gap |
|---|---|---|---|
| `plates/motion` rotation | P spin, pose, dt → pose | CPU each step | Quaternion exponential of rigid angular velocity; GPU port pending. |
| `behaviours/hotspots` source evolution | clock, initial plume source → plume strength | CPU each step | Prescribed forcing; distinguish an input source from computed time evolution. GPU evolution pending. |
| `arrivals`, `transport` | R/C/S/V/T/P/Q → advected records/Q | GPU move | Conservative finite-volume surface flux, reconstruction and CFL stability. Curved-contact gauge and positivity candidates remain unselected. |
| `subduction`, `docking` | arrivals, relative motion, columns → owner, consumed columns, B | GPU move | Buoyancy selection and convergent consumption; continental retention and arc docking remain feature gates. |
| `spreading`, `seaFloor`, `riftHeating` | separation, C, age → new floor, T | GPU move/age | Plate cooling and extension; transform metadata regression is under isolated test. |
| `plateForces`, `squeeze` | contact motion, columns, age → totals/B | GPU move/age | Slab pull, collision resistance and transmitted stress. Calibrated force coefficients require unit audit. |
| `extension` | B, P, distance → divergence/shortening flux | GPU move | Local strain-rate transport. Contact integration must be independent of cell width. |
| `mountains`, `relief`, `exchange` | adjacent C/S, height, dt → paired C/S transfers | GPU exchange | Symmetric diffusion/creep with thickness-dependent collapse. Host currently reads maximum C to choose substeps. This dependency must move to GPU. |
| `flexure`, `trench` | plate age, slab load, boundary distance → bending displacement | GPU age/elevation | Elastic plate response, age-dependent rigidity, slab buoyancy. Isolated bending and boundary-condition checks required. |
| `arcMelt`, `volcanism` | subduction flux, B, sources, dt → V/C/T | GPU age | Flux source placed at slab depth; source partition and existing caps remain model gaps. |
| weathering / cover conversion | exposed V/C, S, dt → C/S/V/Q | GPU age | Transfers must conserve physical volume and markers, including emergence/loading. |
| `drainage` | elevation/ocean outlets → receiver, filled water surface, area/order | CPU river | Priority-flood routing; GPU-only exact or physically converged replacement pending. Filled routing surface must not alter bedrock. |
| `rivers` incision | area, slope, columns → C/S/V, suspended material/Q | CPU river | Stream power K A^0.5 S with cell-averaged channel width. GPU fixture and stability evidence pending. |
| `rivers`, `sedimentSpill` transport/deposition | receiver, capacity, carried volume → S/Q | CPU river | Conservative sediment continuity and receiving-surface accommodation. Coupled solver candidates are correctness references, not a permitted final CPU path. |
| `plates/census`, `ledger` | GPU counters → activity, land share, balance/repayment | CPU readback | Retire empty plates and track budget; no global repair may hide local material creation. GPU reduction/update pending. |
| `plates/forces` | totals, mantle, P → spin/load | CPU reorganisation | Overdamped torque balance; GPU solve pending. |
| `plates/mantle` | clock, forcing seed, P → flow/target | CPU reorganisation | Current stochastic prescribed flow is not a mantle-convection solution; retain that limitation visibly. |
| `plates/rifting` strain | totals/area/continent, dt → strain | CPU reorganisation | Current insulation/size thresholds are heuristic; replace with documented physical strain/thermal weakening approximation. |
| `plates/rifting`, `systems/splitPlate` | strain, full R/C readback → cut, new P/ownership | CPU selection + GPU rewrite | Current 24-plane scoring and preferred continental shapes are geometric heuristics, not fracture physics. GPU topology selection and isolated conservation tests pending. |

`probe`, `snapshot`, `measure`, views and terrain sampling are observations. Their
readbacks are allowed outside the advancement dependency chain. Rendering must
consume authoritative GPU state even when a CPU snapshot is stale.

## Integration and fixture gates

The current order is plate rotation/source update → conservative movement →
stable exchanges → age/thermal/source evolution → river solve at each 1 Myr
boundary. Plate reorganisation is currently called every 12 interactive frames
and at a different cadence in scenario runs. That frame-dependent physical
cadence is a migration defect: behavior cadence must be expressed in simulated
time, shared by both callers, with one deterministic pass order.

Each new system needs an explicit input/output buffer contract, units, boundary
conditions, deterministic initial fixture, and readback of observable results.
The fixtures must cover zero forcing, uniform state, nonnegative columns, paired
volume/marker conservation, time-step refinement and resolution refinement where
applicable. Conditional GPU dispatch may avoid empty work, but must not skip
required physics. No fixed iteration limit counts as a converged solver without
a residual/error bound or a conservative fallback whose behavior is validated.

## Frame-pacing evidence

Hardware access was established on December 6 through a task-isolated Windows
Chrome 158 controlled by chrome-devtools-axi. WebGPU reports NVIDIA Lovelace and
`isFallbackAdapter: false`; the host reports RTX 4090 (driver 610.88). Timestamp
queries are advertised. The Linux Vulkan path exposes llvmpipe; earlier Chrome
145 SwiftShader timings are correctness-environment measurements, not hardware
frame-pacing evidence.

The interactive baseline imports the actual PlateTectonicsScene and its normal
canvas/controls. It sets the initial controls to level 9 and paused, then plays
seed 9, 10 plates, 30% continent, 6 Myr/s, the default camera, 1280×800 at DPR 1.
Observation hooks record rAF intervals, long tasks, advance/reorganisation spans,
river counters, GPU buffer allocations, mapAsync transfers and shader pipeline
creation. A browser trace complements those records. Cold/warm distributions,
natural rift frames and actual GPU execution times are recorded in SCENARIO_RESULTS.
Pending evidence includes the final before/after comparison, per-system costs,
and the full scenario suite at the selected final head.

Deferred physics remains visible: back-arc basins, ridge segmentation/fracture
zones, plume heads, subduction initiation and changing sea level. Neither a GPU
port nor an isolated invariant fixture constitutes feature completion.


The first discrete builder, `systems/drainageArea.ts`, now has four exact GPU
fixtures in `scenarios/drainageArea.ts`. It is not integrated into river evolution.
See SCENARIO_RESULTS for the completed hardware cold/warm and natural-rifting
baseline, including the 25.8-second CPU river stall and per-pass GPU timestamps.


`systems/drainageRoutes.ts` now supplies a GPU convergence-gated minimax routing
builder. Six deterministic fixtures and the combined spherical cap at levels
7/8/9 pass. At level 9, measured routing plus area storage is 50,430,020 bytes;
routing GPU time averages 31.207 ms, area 0.697 ms (three warm repetitions).
The integration must distribute work across frames and preserve physical time.
These components do not yet replace `systems/riverErosion.ts`; transport,
deposition and the authoritative GPU scheduler remain required.


`systems/riverIncision.ts` adds an exact capped-affine implicit stream-power solve
on the GPU receiver forest. Four analytic cases plus time-step refinement pass;
L7/8/9 equation residuals stay below 7.2e-7 km. L9 incision averages 0.253 ms GPU,
with 33,620,000 bytes of scratch. It only requests height lowering: conservative
C/S/V conversion, provenance, transport and deposition are still required before
it can replace the live CPU river path.


`behaviours/rockColumns.ts` now defines an isolated physical material contract:
C/V solid km, S saturated bulk km, solid fraction 2/3, all markers solid-equivalent
km. Sediment bulk density 2200 kg/m³ gives consistent Airy responses (land 1/3,
sea 11/23); see SCENARIO_RESULTS for the primary reference and assumptions.
Six conversion and six loading GPU fixtures pass with solid/marker error below
7.5e-8. These operations are not live yet. Integrating them also requires all
reservoir transfers, elevation and inventory measurements to use the same units.
Fixed porosity, prescribed saturation and rigid volcanic support are explicit
approximations; compaction, porewater evolution and volcanic flexure are omitted.


`systems/treeLinearSolve.ts` provides GPU parallel Schur elimination for grounded
symmetric tree Laplacians, for the pending implicit transport system. Nine
fixtures and the real spherical drainage graph at L7/8/9 pass. Completion and
singularity are GPU state. At L9 it contracts in16rounds, with1.43e-6km maximum
manufactured-solution error; 19.866ms GPU and201,720,028bytes scratch are measured
costs before integration/reuse. Nonlinear sediment positivity, conservation,
markers and marine transport remain separate required gates.


`systems/plateRotation.ts` is an isolated quaternion-exponential pose update with
20hardware checks. Small-angle sinc evaluation avoids measured GPU sine loss;
worst quaternion error3.58e-7 over256steps. It is not integrated while CPU plate
uploads/reorganisation remain authoritative. Nonlinear transport is still open:
a potential-based obstacle prototype violates sill blocking, and a fixed-bed
active-set prototype cycles on branching fixtures. Neither is selected.


`systems/stepSchedule.ts` adds an isolated GPU advancement controller with8passing
hardware fixtures. It preserves requested backlog, chooses exchange counts onGPU,
maintains buffer parity and gates on river completion; compensated time error is
at most4.66e-10Myr in the fixtures. State plus indirect records use124bytes.
Shared source-buffer integration, actual river completion, physical-time plate
balance/topology and removal of both host backlog clamps remain required.


`systems/treeFlowResponses.ts` adds fixed-policy rational subtree evaluation for
nonlinear sediment transport. Six hardware fixtures and spherical L7/8/9 local
recurrence checks pass; L9 uses11rounds,2.739msGPU and100,860,024bytes. A separate
CPU reference with temporary smoothing and an exact final unsmoothed check passes
five analytical cases and1000randombranchingforests. GPU nonlinear convergence,
line search, physical/marker application and marine behavior are still required.


`systems/reduceDiagnostics.ts` provides deterministic GPU sums/maxima for the
pending nonlinear residual and line-search decisions. Six fixtures through the
L9allocation size pass; largest relative sum error5.72e-8, repeated results
bitwiseidentical,65,968bytes scratch and2bindings perpass. The reduction result
remainsGPUstate; diagnostic readbacks are only in independent fixtures.


`systems/implicitSediment.ts` is an isolated GPU request solver for coupled
capacity/supply transport and continuous Airy loading. It uses smooth Newton
continuation, correction equations, paired float32 state, tree response solves,
and GPU residual line searches. Ten branch fixtures and a31,000-node combined
random-forest comparison pass the original equations. Its global line search
requires156 updates/857 backtracks in that combined test (7.1125s cold elapsed);
this is an explicit performance gap, not a live-path improvement claim.
Nonnegative conservative material/marker application, marine redistribution,
physical-step refinement and shared runtime integration remain pending.


The nonlinear solver now owns controls per drainage basin, with GPU forest
maxima and deterministic two-word fixed-point squared residual sums. This
exposed and fixed the missing capacity-intercept term associated with the
height-residual correction source at sea emergence. All12 branch fixtures,
1000 independent forests, eight forest reduction fixtures and six response
preservation checks pass. The combined31k cold diagnostic falls to1.938s, with
34 Newton updates/130 backtracks at the worst basin; this remains an isolated
cost, not final level-9 pacing evidence. Solver scratch is319,390,040B atL9
before buffer reuse. Material/provenance application and live integration remain
open.


`systems/sedimentTransfer.ts` now applies converged requests through positive
fractional mixing, using`treeCarry.ts` for bulk sediment and marked solid.
Seven isolated transport fixtures and all12 nonlinear/material fixtures pass;
the1000-forest test has nonnegative columns/markers, no marker-bound violation,
and bulk/marker relative inventory errors below9e-10. A paired affine
coefficient fixes long-channel rounding drift. Transfer scratch67,240,020B atL9.
These systems still operate on isolated inputs: live C/S/V integration, marine
redistribution and physical-step refinement remain pending.


The spherical sediment benchmark now passes atL7/8/9. Ordinary completion
loads, batched command submission and resumable per-basin inner solves reduce
L9 warm median GPU cost6238.72→364.01ms and instrumented submission6781→7.5ms
for a fixed256-step diagnostic. All12 nonlinear/material outputs are unchanged,
and the1000-forest test still passes. The next integration must spread work
through the GPU step scheduler and measure actual frame pacing; these isolated
numbers do not establish a live simulation improvement or complete the physical
feature level-agreement gates.
