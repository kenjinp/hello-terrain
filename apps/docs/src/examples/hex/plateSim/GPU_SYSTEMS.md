# GPU simulation systems and validation contract

Status: migration in progress. The December 6 requirement supersedes the optional
CPU river routing in NEXT_STEPS. This document distinguishes the implemented
runtime from the remaining GPU-only delivery contract. Full evidence, failed
experiments and physical feature measurements are in SCENARIO_RESULTS.md.

## State ownership contract

All evolving physical state must ultimately belong to GPU storage: material
columns and origin, thermal age, deformation, sediment provenance, drainage,
plate pose, angular velocity, loads, strain, activity, mantle forcing, rift
ownership, physical clock and conservation totals. The host may provide initial
conditions and user inputs, submit passes, render results and inspect snapshots.
An observation must not select physical behavior, time steps or topology.

Both interactive scenes and the feature runner use `createPlateSim`. Independent
fixtures execute the same system builders; a separate fixture implementation
cannot establish correctness of the live path. Grid construction is static input.

## Current runtime

`systems/stepRuntime.ts` submits a fixed sequence: surface-speed bound → begin → rigid rotation/plume
source → movement → GPU exchange-count calculation → a pair of exchanges →
aging when exchanges finish → clock commit → converged plate reaction → river stages → GPU river completion. One batch is one traversal of this list;
GPU state selects the work. The diagnostic completion loop submits eight batches
between observations; bounded submission defaults to one. The odd exchange count preserves buffer parity and
includes the final exchange in aging. Time advances only after that aging pass.

`stepSchedule.ts` owns compensated elapsed/pending time, physical step length,
exchange length/count, phase and counters. Its four vec4 records share the source
buffer after the immutable hotspot positions. Kernels reading the clock while
writing poses/provenance use one writable view of this buffer. Binding the same
buffer as both read-only and writable in one dispatch is invalid; the rejected
integration experiment and corrected hardware results are retained.

`plateRotation.ts` now evolves poses in the live runtime. Spin/load uploads cannot
overwrite those poses. Reset initializes all poses; the remaining CPU rift path
reads a parent's GPU pose only when selecting a cut and initializes the daughter
slot alone. `hotspotSources.ts` evaluates the existing two-period prescribed
plume strength on GPU. Its periods and vent permeability are empirical source
approximations, not a mantle-convection or plume-head simulation.

Integer-Myr barriers now run `riverEvolution` through the same fixed command list.
GPU state owns routing, erosion, capacity iteration, positive material transfer,
completion and failure. A failed river stops the physical clock while retaining
pending time. Exact zero forcing bypasses the solver without touching columns.
Reset is an explicit host input that clears the river controller before the next
request. No river convergence readback chooses a physical stage or result.

The public `advance` API still polls a 1600-byte clock/motion observation to
fulfill its complete-request promise and refresh the legacy fracture mirror.
The remaining CPU fracture bridge, this diagnostic scheduling dependency,
request clamps and call-based reorganisation remain outside the final GPU-only
contract. The live mantle and forces already run on GPU. `submit` now provides
bounded submission with retained time, but the interactive scenes still use
`advance` until fracture and its bridge are replaced; this is not a completion claim.

## Behavior inventory

C = continental column, S = sediment, V = volcanic column, P = plate state,
R = material coordinates/owner, T = age/material metadata, B = boundary state,
Q = passive provenance. Lengths are km, areas km², time Myr, angular rates rad/Myr.
C stores 42.9 km of solid per unit; S stores 6.5 km of saturated bulk and V
stores 6.5 km of solid. The live adapter converts these to physical km; passive
markers use each reservoir's normalized storage scale and physical solid km in snapshots.

| Behavior | Read → write | Current execution | Model / remaining gap |
|---|---|---|---|
| Clock and exchange stability | request, max C, rates → dt, phase, counts | GPU, live | Conservative diffusion CFL bound; GPU river completion/error barrier. |
| Rigid rotation | spin, pose, dt → pose | GPU, live | Quaternion exponential, small-angle sinc series, normalization. |
| Plume source | time, prescribed source → strength | GPU, live | Existing harmonic forcing; empirical source periods and vent pattern remain explicit approximations. |
| Movement | R/C/S/V/T/P/Q → transported records | GPU, live | Paired finite-volume flux; curved-contact gauge and oceanic transform preservation remain open. |
| Subduction/docking | arrivals, motion, buoyancy → owner, columns, B | GPU, live | Retention, crustal roots and active-margin features remain failing gates. |
| Spreading/thermal age | separation, C, age → new floor, T | GPU, live | GDH1 cooling and extension; transform metadata/positivity corrections remain unselected. |
| Exchange/collapse | adjacent columns, dt → paired C/S/Q flux | GPU, live | Symmetric diffusion and thickness-dependent collapse; dimensional reservoir conversion is applied. |
| Flexure/trench | age, slab load, distance → bending | GPU, live | Age-dependent elastic rigidity and prescribed slab geometry; feature and boundary-condition checks remain. |
| Arc/hotspot volcanism | subduction/source flux, dt → V/C/T | GPU, live | Slab-depth source placement; source partition and caps remain; weathering conserves solid into porous bulk. |
| River routing/incision/transport | surface, columns → drainage and C/S/V/Q | GPU, live | Shared physical builders and dimensional adapter; marine feature targets still fail. |
| Census/ledger | running counters → time integrals, budget | GPU observer live; CPU consumer pending replacement | Per-step unsigned/signed wrap decoding and physical-time weighting; diagnostic budget never repairs material. |
| Plate forces | census, mantle, contacts, P → spin/load | GPU, live | Converged overdamped torque balance after each physical step; viscous contact and integrated lithostatic pressure; reduced slab/load laws remain approximations. |
| Mantle forcing | prescribed buoyancy, ownership → basal flow | GPU, live candidate | Analytic spherical-shell Stokes flow and deterministic torque projection; planet drowned-margin preservation regresses, so integration is not accepted yet. |
| Strain/fracture selection | stress/thermal state → strain, new ownership | CPU selection, GPU rewrite | Existing size/insulation thresholds and 24-plane scoring are heuristic; replace with a documented physical approximation. |

`probe`, `snapshot`, `measure`, rendering and terrain sampling are observations.
Their readbacks are allowed outside advancement dependencies. CPU plate readbacks and outer clock polling are still advancement dependencies,
explicitly pending removal. River material columns are no longer read back to evolve.

`plateCensus` samples only completed physical steps and integrates areas and
force observations against their actual duration. Its 6,912 B of state holds
previous integer counters and five vec4 records per plate. Signed torques and
unsigned inventories are decoded before float conversion; interval clearing
preserves counter history and the diagnostic ledger. The GPU force transaction consumes one completed physical step per window.
The remaining CPU fracture/ledger bridge still reads the old counters.
Independent wrap/unequal-step/idle/reset fixtures pass, and the real level-8/9
clock fixtures have zero area, duration or step-count error. Isolated 1024-sample
GPU cost is 21.4 ms; no physical result changes in collision/erosion preservation.

`plateTorqueBalance` replaces the removed CPU force consumer and its
call-dependent half-relaxation. It solves
`d_i ω_i + Σ K_ij (ω_i − ω_j) = τ_i`, with positive angular mantle drag
and symmetric positive-semidefinite contact tensors. This is the minimizer of
the quadratic dissipation potential minus applied torque work; each contact
applies equal and opposite torques. The coefficients and applied torques are
inputs, so this solver does not validate the existing empirical force gains.
Diagonal-preconditioned conjugate gradients, restart from original residual,
and paired float32 tensor arithmetic keep convergence decisions on GPU.
Only a relative original torque residual at most 1e-6 completes the solve.
The 48-plate fixture reaches that gate in 226 iterations, uses 4640 B of solver
state, and costs 12.60 ms GPU for 512 fixed scheduled iterations including idle
work. Seven fixtures pass against independent double-precision elimination,
including strongly locked and directional contacts, reset and inert completed
work. The live physical-step barrier now waits for this solve and atomic publication
before any further movement or due river.

The live `boundaryForces` behavior visits every shared continental edge once,
using the same spherical triangle vertices as transport. For midpoint r and
along-edge tangent t it accumulates `L (r × t)(r × t)ᵀ`, where L is the actual
great-circle edge length. This replaces intermittent parcel-overlap contact
counts; it persists at zero velocity and during unloading. Quantizing the
weighted axis before its integer outer product preserves positive semidefiniteness.
Exact signed two-word atomics hold six components per unordered pair; a separate
`plateContacts` pass integrates/clears them after each step. Its existing 54144 B
of counters and 36112 B of moments are reused, with no new movement binding.
The axis scale uses the conservative bound L < 2 cell widths (exhaustively
checked at levels 0–9; largest observed ratio 0.868). Static live L8/9 tensors
agree with independent double-precision polygon quadrature to 7.19e-7 of total
boundary length. Moving and stationary cases repeat exactly with either
provenance mode. The previous trace-versus-overlap-count assertion is replaced
by this geometric reference, retaining the 0.002 tolerance and all reset,
positive-semidefinite, unused-slot and counter-clear checks.

`plateReactions` freezes force inputs, solves, then publishes all spin/load
records only after convergence. Empty slots retire; failed solves preserve
prior motion; repeated sequence numbers cannot apply twice. Collision tuning
is frozen for the transaction. The reaction state is 6980 B including the
solver; live integration adds a 4 B observation-clear gate, 768 B of prescribed
flow inputs and 1536 B to the transitional host observation. Seven transaction
fixtures, the reaction/clock composition, 24 scheduler cases and five public
clock cases pass. Free rotating-plate live fixtures at L8/9 also cover reset,
zero initial speed and speed above the former reference maximum. GPU-selected
dt shrinks for faster solved motion; motion is not artificially capped.

### Force model and units

Basal traction follows Couette shear, `eta_m (v-u)/h`, with reference mantle
viscosity 1e20 Pa s and shear depth 200 km. This is an effective plate-drag
approximation, consistent with the reference scale in
[Iaffaldano (2014)](https://agupubs.onlinelibrary.wiley.com/doi/full/10.1002/2013gc005088).
Angular drag now integrates `I-rrᵀ` over the plate's actual ownership and
factor-three continental coupling. Each finite cell is approximated by an
equal-area spherical cap; its analytic second moment gives finite axial drag
even for a one-cell plate, without an artificial damping floor. The GPU torque
solver uses the resulting symmetric positive-definite 3×3 matrix. This retains
plate shape but still uses a prescribed background mantle and fixed coupling.

Along-boundary slip uses a viscous zone: force per length is
`eta_b H (v_i-v_j)/w`. Dividing by basal drag gives effective length
`ell = (eta_b/eta_m) H h/w`. With eta_b=1e20 Pa s, H=100 km and w=30 km,
ell=666.667 km. Areas are stored in million km² and contact lengths in thousand
km, so `GRIP_GAIN=ell/1000`. The 30 km / 1e20 Pa s weak-zone reference follows
[Goldberg and Holt (2024)](https://agupubs.onlinelibrary.wiley.com/doi/10.1029/2023GC011134).
Viscosity and width jointly specify effective resistance; neither is an
independently measured literal global boundary property. The existing grip
slider scales this resistance and the normal pressure traction together.

Normal repulsion uses the depth-integrated lithostatic pressure anomaly of the
actual C/S/V/water column relative to flat 35 km continental crust. The integral
starts at a fixed depth 100 km below sea level, not at a surface-following base;
see the fixed-depth thin-sheet construction in
[Ghosh et al. (2006)](https://ceas.iisc.ac.in/~aghosh/Ghosh_geology06.pdf).
`lithostaticForceTN` evaluates density jumps with factored square differences,
returns TN/m, and includes sediment/water loading using the shared densities.
For a compensated 70 km crustal column it gives 7.64734 TN/m, consistent in
scale with the Tibetan plateau pressure contrasts discussed by
[Macherel et al. (2024)](https://agupubs.onlinelibrary.wiley.com/doi/10.1029/2023GC011356).
The two incident anomalies are averaged at each face and clamped to repulsion;
no cohesive tensile law is implied. Multiplying by physical edge length and
opposite tangent-plane normals supplies exactly equal/opposite internal torques.
`RESIST_GAIN` converts TN/m to the same normalized Couette balance, replacing
the former empirical height-squared coefficient. Nine independent layered
pressure-integral fixtures pass, including submerged columns, roots below the
reference plane, tiny relief and a separate Airy analytic solution. Six contact
fixtures verify rotated axes, quadrature refinement, duplicate suppression,
noncontinental exclusion and zero net internal torque.

Rigid volcanic support remains an explicit inherited approximation: an
uncompensated volcanic load makes the pressure anomaly depend on reference
depth. Compaction, volcanic flexure and the full lateral stress field remain
unresolved. The existing reduced slab-pull gain and stress-to-shortening law
are not validated by the new contact tests and remain visible approximations.
Full L8 preservation improves from 73/32/4 to 74/31/4, with every previous pass
retained. Collision passes all 11 checks at L8/9 and at half timestep; the
planet peak-height failure worsens and the other feature gaps remain open.

Uniform-column transport now uses canonical shared triangle vertices. Four
axial/oblique high-spin fixtures at levels 8/9 fail before and pass after;
worst relative column error falls from 6.78e-4 to 4.18e-6. No new buffer/pass
is added. Full isolated level-8 checks preserve 73/32/4; collision-height and
erosion-width gaps remain. Warm level-9 movement median rises from 1.0878 to
1.1298 ms per dispatch; this is not an interactive pacing result.

## Mantle flow and live integration candidate

`behaviours/mantleFlow` evaluates an analytic incompressible Stokes solution in
a spherical shell. Its prescribed, radially uniform, degree-two density anomaly
is a symmetric tensor; the isotropic part is hydrostatic and removed. Four
static boundary equations determine the radial coefficients. GPU expressions
return velocity in km/Myr and dynamic pressure in Pa; both boundaries are
impermeable with independently selectable free-slip or no-slip conditions.
This uses the poloidal spherical-shell construction of
[Kramer, Davies and Wilson (2021)](https://gmd.copernicus.org/articles/14/1899/2021/).
The model treats buoyancy as prescribed and viscosity as constant. Thermal
advection, viscosity stratification and feedback of plate tractions on the
background mantle are omitted; it is not a complete convection calculation.
No evolving state or velocity sample is solved/read on CPU.

Four boundary combinations pass Cartesian finite-difference checks of the
original momentum and continuity equations using GPU velocities/pressures.
Separate checks establish zero hydrostatic flow, rotation covariance and the
expected density/gravity/viscosity/radius scaling. Factoring the radial
polynomial by both shell boundaries preserves impermeability in float32.
Maximum normalized momentum residual is 5.10e-4 and divergence 1.02e-4.

`systems/plateFlow` stores a spatial basal flow's equivalent torque using the
legacy convention `omega_m = sum(w r×u/R) / ((2/3) sum(w))`. This quantity is
not the solved angular velocity for a plate with anisotropic resistance.
The live adapter also integrates the full shape-dependent resistance tensor.
Ownership and positive integer coupling weights are explicit inputs. Equal
cell area cancels. Local workgroup sums and global signed 64-bit accumulation
at a 1e-9 rad/Myr quantum make the reduction deterministic. Invalid input
sets a GPU failure flag and preserves every previous output. Reset, sample and
publish are separate passes, intended to share a GPU phase gate. Publication
of an incomplete/failed projection must not allow later physical advancement.

The initial scalar-only 48-slot system used 1540 B, excluding flow output.
Actual degree-two Stokes fields on L8/9 spherical grids match independent
quadrature within 1.87e-10 rad/Myr; continuum quarter-sphere error halves
0.7834%→0.3912%. Partial workgroups, signed carry/cancellation, empty plates,
invalid input and reset repeatability pass. Thirty-two warm reset/sample/publish
repetitions cost median 2.4330 ms at L8 and 5.8737 ms at L9, or 0.0760/0.1836 ms
per projection. These isolated costs do not establish interactive frame pacing.
The live candidate uses this builder after completed aging and before the force
transaction, with a phase-controlled indirect dispatch (workgroup barriers must
remain unconditional). Its current tensor form uses 3844 B of sums, 2304 B of
resistance output and 36 B of indirect buffers, totaling 6184 B. The force
transaction additionally freezes 2304 B of tensor coefficients. When prescribed
mantle evolution is disabled, the same tensor multiplies the prescribed rigid
flow, so a free plate still attains exactly that flow. Projection failure blocks force publication and further movement while
retaining pending time. Fifteen composed checks pass independently at L8/9,
including changed buoyancy, disabled forcing, poisoned host flow uploads, failed
projection and exact reset. Maximum angular error is 3.0e-10 rad/Myr.

Background shell radii are 3480/6171 km, with constant viscosity 1e22 Pa s and
free-slip boundaries. This chosen deep-shell reference is distinct from the
weak 1e20 Pa s / 200 km basal Couette layer. Initial density is a seeded,
trace-free quadrupole with eigenvalues (-9.9, 0, 9.9) kg/m³, from 3300 kg/m³,
thermal expansion 3e-5/K and a prescribed ±100 K anomaly. These are explicit
initial-condition/model assumptions, not a temperature evolution or uniquely
inferred Earth viscosity. Orientation is independent of the plate/continent map.
The spatial flow stays fixed; changed plate ownership changes its integrated
traction. The old random target changes are removed.

Full L8 candidate: 73/32/4 versus 74/31/4 before. All eleven isolated feature
verdicts are bit-identical, but planetary drowned continental margins fall from
21.6% (pass) to 12.0% (fail). This preservation gate remains open; the candidate
is not accepted for final publication. Legacy CPU fracture selection still
injects arbitrary daughter velocities and must be replaced, then the combined
physical scenarios and interactive pacing must be measured again.

## Tested stress and rheology components (not yet live)

`plateStress` integrates applied-traction moments. For a flat membrane in
force equilibrium, integrating `div(N)+traction=0` against position gives
`mean(N)=mean(sym((x-mean(x)) tensor traction))`, provided boundary loads are
included in the supplied force density. Output is a symmetric stress resultant
in N/m. `principalStress` projects it to a specified local tangent plane and
returns principal values/direction. For a spherical plate this chord/tangent
construction is a plate-average approximation; it does not resolve a shell
stress field, local concentrations, bending or a fracture path. Missing slab,
gravity or boundary tractions cannot be silently treated as a complete load.

Twelve signed two-word moments plus count use 4996 B for 48 slots. Position
quantum is 1e-7 radii; force/moment quantum 0.01 Pa. Invalid contributions fail
publication and preserve prior output. Three passes have exact repeatability;
empty slots clear. Analytic free-edge rectangular strips, rotated coordinates,
compression/shear and uniform-force cancellation pass. Independent L8/9
quadrature relative error is 1.92e-7 / 8.06e-8; warm GPU cost is 0.2104 /
0.6455 ms per reduction. These costs exclude a live force-density adapter.

`plateBoundaryStress` preserves point-force vectors and symmetric first moments
that a torque-only census discards. Balanced collinear pulls have zero net torque
but finite tensile stress. Its 3460 B range can share the existing movement
counter binding; no live adapter is connected yet. Nine signed wide moments use
1e8 N units. Splitting a rounded float magnitude into two words avoids int32
conversion overflow; a declared contribution bound prevents signed-int64 overflow.
The consumer centers moments and divides by physical area, returning N/m.
Five fixtures pass, including large signed terms, force dipoles, radius/area
scaling, translated/rotated coordinates, exact reset, rejected publication and
untouched surrounding counters. Error is 1.09e-7 relative. A synthetic 257-point
reset/accumulate/publish costs 0.0497 ms GPU; this is not a live boundary cost.

`membraneRheology` is an isothermal incompressible Newtonian branch in series
with a regularized Drucker–Prager plastic branch. The explicit convention is
`plastic strain-rate invariant = max(tauII-Y,0)/(2 eta_p)`. Rate-dependent
plastic regularization follows the approach discussed by
[Duretz et al. (2020)](https://agupubs.onlinelibrary.wiley.com/doi/full/10.1029/2019GL086027);
this reduced builder omits their elastic and thermal/power-law branches.
Yield strength interpolates between strong/weak Drucker–Prager values over
accumulated plastic strain. This differs from linearly interpolating friction
angle itself. Friction/cohesion weakening is a constitutive approximation used
in, for example, [the 2021 study of rheological inheritance](https://pmc.ncbi.nlm.nih.gov/articles/PMC8329282/).
No parameter has yet been selected for a live fracture model.

For held stress/pressure, the plastic ODE is piecewise constant/exponential and
integrated across its weakening breakpoints. Compensated strain history and a
separately accumulated increment preserve small dissipative work. All 240
independent RK4/reference, compression/extension, pressure, no-weakening,
zero-duration, unit-scaling and timestep-subdivision cases pass. Maximum
relative work error is 2.59e-6 and one-versus-32-substep error 1.30e-5, with
nonnegative dissipation and zero volume strain within 1.03e-7. The builder owns
no buffer/pass; a future consumer owns history and loads. These fixtures do
not establish a fracture criterion, thermal thickness, spatial localization,
conservative splitting, feature preservation or interactive performance.

## Tested GPU river components

These builders compose in `riverEvolution`, whose GPU stage controller owns
requests, convergence, errors and final application without host polling. Six
material/lifecycle fixtures, coupled clock barriers and mixed-cover spherical
levels7/8/9 pass. Eliminating local loading from the Newton capacity equation
resolves the former fine-grid convergence failures without changing the physical
law or original-equation checks. The live adapter uses these builders with
physical units. Feature preservation, marine physics and final interactive pacing
remain open. Each builder owns instance
state; immutable input/output contracts permit isolated deterministic tests.

| Builder | Contract / algorithm | Hardware evidence |
|---|---|---|
| `drainageRoutes` | Minimax spill elevation and physical-distance flat ties; convergence word; no bedrock alteration or invented outlet. | Six fixtures; real spherical levels 7/8/9 convergence. Level 9 routes: 31.207 ms GPU. |
| `drainageArea` | Exact integer contributing counts by receiver doubling. | Four fixtures and spherical outlet totals. Level 9 area: 0.697 ms GPU. |
| `riverIncision` | Capped affine implicit K sqrt(A) S solve, cell-averaged channel width. | Four analytic cases, time-step refinement, levels 7/8/9 residual ≤7.2e-7 km. Level 9 GPU: 0.253 ms. |
| `treeFlowResponses` | Rational subtree messages, branch elimination and affine composition; per-basin resumable inner work. | Six independent fixtures; spherical local recurrence checks. |
| `forestMaxima`, `reduceDiagnostics` | Per-root extrema and deterministic two-word fixed-point residual norms; small hierarchical sums/maxima. | Carry/rounding, repeatability and full level-9 allocation size checks. |
| `implicitSediment` | Coupled sediment capacity/supply and continuous Airy loading; locally eliminated loading, paired float32 residual/branch calculations and GPU line search; original equations determine completion. | Twelve nonlinear fixtures and 1000 independent 31-node forests pass. |
| `treeCarry`, `sedimentTransfer` | Positive fractional bulk/solid-marker mixing on receiver forests, paired affine coefficient products. | Seven carry cases; all nonlinear/material cases nonnegative and conservative. |
| `treeLinearSolve` | Grounded-tree Schur elimination; incomplete/singular solves remain gated. | Nine fixtures and real spherical levels 7/8/9 manufactured solutions; not currently needed by the selected nonlinear request solver. |

Earlier isolated spherical transport benchmark: level 9 roughly 341 ms GPU and 7 ms
instrumented submission for 256 scheduled outer steps; nonlinear scratch
319,390,032 B plus transfer 67,240,020 B before reuse. This is not an interactive
performance result. Routing, incision and marine redistribution are outside that
transport timing. Runtime integration must spread required work across frames,
retain pending physical time and publish only completed conservative results.
The composed mixed-cover level-9 diagnostic costs about 1.35 s GPU for 1024
fixed ticks, including idle work, with a 16,384-worker grid-stride gate; all output
hashes match the prior 2.45 s launch. It owns 537,920,108 B of scratch before reuse.
Its 369 capacity ticks require 61 Newton updates/63 backtracks. The original
2e-6 convergence gate is unchanged; relative solid inventory error is 1.65e-12.
This is still not an interactive result.

## Physical columns and validation

`behaviours/rockColumns.ts` defines the tested migration model: C/V in solid km,
S in saturated bulk km, solid fraction 2/3 and markers in solid-equivalent km.
Sediment bulk density 2200 kg/m³, water 1000, crystalline grains 2800 and mantle 3300
produce land response 1/3 and marine response 11/23, continuous across emergence.
The density source and explicit differences from that source are recorded in
SCENARIO_RESULTS. Fixed porosity/saturation and rigid volcanic support are
approximations; compaction, porewater evolution and volcanic flexure are omitted.
Six conversion, six loading and seven water-loaded basement fixtures pass.
Zero removal preserves markers exactly; full removal leaves zero markers. Live
elevation and river conversions now use these densities. Weathering expands
solid volcanic rock into bulk sediment by 1/(2/3); incorporation into continental
crust converts thickness scales and preserves marked solid. Measurements report
solid C/V volume and bulk S volume; conservation judges compare solid quantities.
The adapter matches the physical builder within 0.01 m at levels 5/8/9 and exactly
repeats after reset. The full level-8 checkpoint is 73 pass / 32 fail / 4 info,
versus 79 / 26 / 4 before integration. Collision height and erosion width have
regressed; those unchanged gates remain open, alongside existing feature gaps.

The live-clock integration has independent tests using actual movement,
exchange and aging passes with poisoned host timing uniforms. At levels 5/8/9, both
provenance modes advance exactly 0.5 Myr through 16 moves/ages and 48/1168/4592
GPU-selected exchanges, with zero thermal-age error, bounded diffusion and
relative volume error ≤2.46e-7. Every pipeline uses at most eight storage bindings.
Standalone clock fixtures also cover backlog, river barriers, reset state,
invalid inputs and small increments at large elapsed time.

Physical target checks retain their original thresholds. Full level 8 before/after
runs, targeted preservation, level-8/9 agreement and actual interactive performance
must be repeated at the final selected head. Passing an isolated invariant or
porting an existing heuristic does not establish physical feature completion.

## Interactive performance and deferred physics

Hardware baseline: task-isolated Windows Chrome 158, nonfallback NVIDIA Lovelace
adapter, host RTX 4090 driver 610.88, timestamp queries. Actual PlateTectonicsScene:
level 9, seed 9, 10 plates, 30% continent, 6 Myr/s, 1280×800, DPR 1, default globe camera.
Cold/warm and natural-rifting traces record rAF/long tasks, CPU work, allocations,
readbacks, compilation and GPU pass timestamps. One CPU river solve stalled the
main thread 25.8 seconds. Full measurements and trace hashes are in SCENARIO_RESULTS.
The final comparable interactive trace remains pending; SwiftShader timings are
correctness-environment measurements, not hardware pacing evidence.

Deferred physics stays visible: back-arc basins, ridge segmentation/fracture
zones, plume heads, subduction initiation, changing sea level and unresolved
subcell valleys/transform bends. No target patterns or weakened checks may stand
in for those mechanisms.


Continental normal-pressure torque now integrates the actual spherical face and
quantizes its vertex potential before differencing. Uniform pressure produces
exactly zero torque on closed irregular L8/9 plates. Full L8 retains 73/32/4,
but L9 collision height is 6004 m (6041 m at half dt) against 6000 m; acceptance
remains open. The current positive continental contact law is a reduced model,
not complete global gravitational-energy stress. Extending its density helper
to ocean edges was rejected because GDH1 thermal basement and that helper's
zero-C column are inconsistent. SCENARIO_RESULTS records the experiment and
unrelaxed preservation gates.


`plateSplit` is an isolated GPU ownership transaction, not a fracture law. Given
a physical selector's plane/parent, it validates the cut before mutation, allocates
the first inactive slot and inherits motion without a separating impulse. Thirteen
L8/9 fixture groups preserve every material/coordinate bit, handle lifecycle and
failure cases, and repeat exactly. State is 64 B; a full L9 split plus fixture
restoration costs 0.371 ms GPU. It is not connected to the live CPU fracture bridge.


The shape-dependent basal checkpoint retains every L8 outcome (73/32/4) and
restores all eleven L9 collision checks at nominal and half timestep. Height is
5957/5989 m, still close to the 6000 m limit. Planet peak is 15510 m and drowned
margins 12.6%, both failing. Full planet evolution requires 6304 physical steps
versus 3453 before because the fastest angular speed constrains the global dt;
the full-suite elapsed sum rises 131.2 to 201.8 s. These scenario runtimes are
not interactive frame times. Conservative surface-speed bounds and bounded
frame submission remain performance work; no speed or accuracy gate is relaxed.


## Occupied-surface stability bound

`systems/surfaceSpeed` bounds rigid surface velocity before each new physical
step. For angular velocity w and an occupied cell center c, every representative
parcel and shared face vertex r satisfies
`|w × r| <= min(|w|, |w × c| + |w| radius)`.
The GPU computes the maximum neighbor chord once. Normalized positive sums of
centers defining the dual vertices remain inside that geodesically convex cap;
`max(chord, reach)` also covers the representative parcel. Coarse geometry with
neighbor chord at least sqrt(2) uses the global angular bound instead.

A 48-slot GPU scan first checks active spin. When its global bound is at or
below the existing reference rate, the old dt is unchanged and both dense
reductions are skipped. Faster states reduce the occupied bound. The clock owns
publication and the sequence number prevents repeated work during exchange,
reaction or river iterations. Invalid motion preserves the last published bound
and stops the scheduler before movement, retaining pending time. No host readback
selects the bound or dispatches. The controller and two maximum reductions add
80 B; live kernels remain within eight storage bindings.

L8/9 fixtures exercise independent spherical geometry, compact axial/oblique
rotation, whole-sphere motion, stationary and slow paths, changed sequences,
reset, invalid publication and actual conservative transport. A .5 rad/Myr
compact plate needs 9/17 steps for .1 Myr instead of the old angular bound's
49/97; positive columns and inventory errors below 4.86e-9 are preserved.
This bounds rigid motion; a future deformation velocity must also enter the
stability calculation. Full scenario outcomes and the still failing planet
maximum-height response are recorded in SCENARIO_RESULTS.md.


## Exact diagnostic endpoints

The clock now retains a requested interval's float32 high/low components and
compares normalized pairs without first rounding away the low part. Physical
kernels still receive one float dt. When a step reaches a requested endpoint,
the clock commits the exact remaining pair and clears pending time; at a river
endpoint it subtracts the exact compensated gap. This removes negative leftover
time and missed barriers caused by rounding the final dt. It does not change
material to compensate for time errors or loosen any solver tolerance.

`advanceTo(renderer, time)` completes work through an absolute diagnostic
endpoint, including due reaction and river stages. Two vec4 records (32B) retain the accepted high/low endpoint and freeze the
started step's interval/endpoint. New requests during exchanges cannot change
how much motion that already-started step performed. Retaining the target matters: reconstructing it solely from elapsed
and pending pairs can still lose a third rounding component. This adds no
per-step dispatch. External doubles are represented by their two float components. Repeated or earlier endpoints
retain any work already requested. The feature runner uses an absolute final request and verifies the exact
represented endpoint and number of due river events, so the progress-loop
display tolerance cannot omit the final integer-Myr river.
Like the transitional `advance` API, this completion API still polls an
observation. It is intended for diagnostics, not the planned bounded interactive
submission path. The relative `advance` request clamp and CPU fracture bridge
remain explicitly pending removal.


## Curved deformation kinematics (isolated, not yet live)

The earlier centered-force moment and principal stress components are only a
local-plane estimate; projecting them at a plate centroid is not a curved-shell
force solution. `behaviours/sphericalMembrane` instead evaluates an explicit
spherical velocity basis. For unit position r, tangent projection P=I-rrᵀ,
rigid rotation w and symmetric trace-free E,

`v/R = w × r + P E r`, `D = P E P - (rᵀ E r) P`.

D is the covariant surface strain rate. Incompressibility gives vertical strain
`-trace(D)`. A Newtonian plane-stress thin sheet dissipates
`2 eta H [D:D + trace(D)^2]` per area when rates are expressed per second.
This follows the thin viscous-sheet approximation discussed by
[England et al. (2016)](https://agupubs.onlinelibrary.wiley.com/doi/full/10.1002/2016JB013382);
the five global deformation modes are a chosen reduced basis, not that paper's
finite-element solver. They retain spherical curvature, have an isotropic null
mode, and do not introduce a preferred geographical direction. They cannot
represent a local fault field by themselves.

Five hardware fixture groups pass over593 input samples: geodesic finite
differences, rigid/isotropic null modes, coordinate rotation, independent
Gauss-Legendre spherical quadrature and exact repetition. Maximum normalized
velocity/strain errors are1.77e-7/2.25e-7. Spherical orthonormal mode integrals
agree with `<v_i·v_j>/R² = delta_ij/5` and
`<D_i:D_j + tr(D_i)tr(D_j)> = 11 delta_ij/5` to1.16e-8 and6.29e-8.
The component adds no live pass or storage. It does not yet determine E:
force balance, coupled rigid/deforming dissipation, conservative material
transport, localization and a physical rupture criterion remain open.


## Bounded submission and diagnostic observation

`submit(renderer, years, batches=1)` retains the whole external interval in the
GPU clock and submits a fixed one-to-eight traversals of the physical command
list. It performs no readback, awaits nothing and never chooses work from a CPU
clock or phase. `submit(renderer, 0)` pumps already pending work. The upper bound
is an API work quantum, not a convergence cap: incomplete physical steps,
reactions and rivers persist on GPU. This adds no GPU pass or buffer.

`observe(renderer)` only copies the existing1600B diagnostic record; it does not
advance any phase or finish pending work. `status().work` reports the last
observed pending time, phase and error. Observations are serialized for the
reusable copy buffer and discarded after reset. They can lag later submissions.
`advance`/`advanceTo` retain their complete-request behavior for diagnostics and
exclude concurrent bounded submissions. Reset releases that generation's guard.
Invalid intervals or batch counts fail before any GPU operation.

The transitional CPU `reorganise` bridge must only run after diagnostic completion
has drained all submitted work. Bounded submission does not make that bridge
safe during an unfinished transaction or turn its heuristic fracture into a
physical GPU model. Neither interactive scene has switched yet. Final frame
pacing, cold compilation, naturally triggered fracture and requested-versus-
completed throughput must still be measured in the actual rendered scene.

Nine lifecycle groups atL8/9 pass bit-exact comparison against diagnostic
completion for one/four/eight batches, full request retention, interleaved
requests, reset during observation or diagnostic draining, exclusion and invalid input. A separate
nonzero river/force fixture reproduces every material value and plate spin with
one/eight batches, no submission readbacks and solid errors below5.1e-9. Its
L9 fixed2048batches take1489.46/1485.62msGPU, worst individual batch4.365/4.346ms.
These timings include idle work after completion; they are not frame rates or
active-step throughput. SCENARIO_RESULTS.md records final lifecycle/preservation
results and reproducible raw evidence.


## Shared shader geometry

`geometry.ts` builds per-world named shader functions for canonical cells,
neighbours and cell centers using the existing hex algorithms. The movement,
exchange, aging, mantle, river and speed-bound builders share these functions
instead of expanding their geometry at each unrolled call site. No algorithm,
rate, buffer, pass or binding changes. Function instances close over only the
world's fixed level; no mutable module state is introduced.

All slots atL3/8/9 match the original inline functions exactly for canonical
coordinates, all six neighbor results and center components. Independent CPU
samples have center errors below1.53e-7 and no neighbor mismatch. L9 shader
characters fall419266→330053 for movement,70165→39045 for exchange,
129365→85567 for aging and214447→19399 for surface geometry. This reduces
first-submission CPU construction time; first-use GPU completion also includes
allocation and driver compilation, whose variation is recorded separately.

Full L8 preserves every existing check/value/target at73/32/4; L9 collision
remains11/0. The pressure closure stays exactly zero on irregular plates, and
nonzero river/force submission matches diagnostic completion. The surface-speed
fixture now explicitly requests its exact absolute endpoint; its old single-float
time expectations also fail on the pre-geometry clock. The movement conservation
fixture likewise completes exact10Myr/10rivers. These test-contract corrections
do not alter physical tolerances. See SCENARIO_RESULTS.md for measured costs and
raw hashes. Actual interactive pacing and physical GPU fracture remain open.


## Finite-cell membrane energy (isolated)

`membraneCap` integrates the spherical velocity and strain products above over
an equal-area cap of solid angleOmega. It supplies geometric Gram products for
three rigid and five deforming modes; it does not solve their amplitudes. For
unit cap normaln, P=I-nnᵀ, split trace-free E into s=nᵀEn, t=PEn and
S=PEP+sP/2. Axisymmetry separates the scalar, tangent and shear products. Only
tangent rotation u=omega×n couples to t in basal drag.

Let q=Omega/(2pi), a=1-q/2+q²/6 and b=1-3q/2+q²/2. Completing the basal square
gives `a*(u+b*t/a)²` plus positive normal, shear and tangent terms. The small
tangent remainder is evaluated as
`q²*(25-40q+26q²-8q³+q⁴)/(15*a)`, not a subtraction of nearly equal moments.
All coefficients are exact cap integrals of the chosen velocity basis. They
contain no material strength, target shape, eigenvalue clamp or damping floor.
The zero-area input is the analytic point limit;4pi is the whole sphere.

Rates are perMyr. To obtain dissipated power in SI, multiply the basal product
by `(eta_a/h)*R²*area/secondsPerMyr²` and the membrane product by
`2*eta_l*H*area/secondsPerMyr²`, with all lengths in metres. Viscosity and sheet
thickness remain external material parameters. This is an equal-area cell-cap
approximation, not an exact integration of each distorted polygon.

Independent five-ring/sixteen-azimuth quadrature checks200 modes/caps, including
point/L3/L8/L9/hemisphere/full-sphere limits. Maximum normalized basal/membrane
errors are3.90e-7/2.49e-7. The L9 coupled weak basal mode remains6.0632623e-12,
with2.39e-8relative error; all self energies are nonnegative and repetition is
bit exact. No live pass/storage changes. Coupled force assembly/solve,
conservative deformation, localization and physical rupture remain open.


## Compensated matrix accumulation (isolated)

`wideFloat` rounds float32 contributions into two-word signed fixed-point sums,
using an exact power-of-two scale (0–60 fractional bits). It rejects nonfinite
inputs and magnitudes reaching2^62 integer units, leaving the sum unchanged.
The caller must separately bound the accumulated total; this helper does not
turn a modulo64-bit overflow into a valid physical matrix. Ties round away from
zero, including neighbors of half-integers and already integral large floats.

Publication converts four exact16-bit limbs into a normalized float32 pair,
retaining small residuals after large positive/negative cancellation. Plain
float32 matrix entries can erase the finite-cap weak modes: the independent
one-cell L9 witness with sheet viscosity1e19Pa·s, thickness100km, basal viscosity
1e20Pa·s and layer200km has true smallest eigenvalue1.819e-9. Single-float entries
give1.472e-8 (8.09times too stiff); paired entries give1.819e-9. These witness
parameters are not a selected live constitutive model.

The isolated22-case GPU fixture compares exact words against an IEEE-bit/BigInt
reference, including invalid values, carries, individual rounding boundaries,
4097-contribution partial workgroups and exact repeated publication. All pass;
paired decoded errors are zero at the JavaScript reference precision. No live
pass or storage is added. Accurate matrix products, force balance and physical
deformation/fracture integration still need their own validation.


## Coupled membrane equilibrium (isolated)

`systems/membraneBalance` solves a symmetric positive-definite Galerkin system
with eight modes per plate, up to48 plates. Three amplitudes represent rotation
and five represent trace-free deformation. Inputs are immutable normalized
float pairs; their construction must supply a physically dissipative matrix.
This solver does not assemble live forces or select a constitutive model.

Block-Jacobi preconditioning factors each full8x8 plate block with paired LDLᵀ.
All matrix products, amplitudes and reductions retain both float components.
The recursive residual targets1e-10; completion separately checks the original
force residual and the block-preconditioned correction, each at1e-6. The latter
is not a universal forward-error bound, so independent known-amplitude fixtures
also test stiff couplings and nearly null cap modes. No eigenvalue floor,
artificial drag or partial motion publication is introduced. Nonpositive pivots,
negative curvature, invalid data and4096 unsuccessful iterations fail. A nonzero
load whose squared norm underflows also fails explicitly instead of becoming
false zero-force completion; callers should nondimensionalize physical inputs.

Four initialization kernels and ten kernels per iteration execute fixed GPU
batches. The observer is diagnostic only. Storage is40,384B for48 plates,
excluding the input matrix/RHS (1,182,720B for the dense fixture). Maximum
bindings are3. The actual48-plate test converges in87 iterations; two128-tick
solves including idle tails take52.41–53.45msGPU, with worst individual iteration
batch0.893ms in the final three samples. This is isolated algebra cost, not a
live level-9 step or frame rate. Physical force assembly, conservative deformation,
localization and rupture remain required before replacing the CPU fracture bridge.


## Bounded finite-cell membrane projection (isolated)

`systems/membraneProjection` assembles each plate's eight-mode basal and
Newtonian sheet resistance from occupied spherical cells. It uses the factored
cap Gram products above, paired arithmetic and Q60 signed-wide accumulation.
The basal block is retained separately so a prescribed degree-two mantle mode
vector supplies the consistent force `B*m`. The mean blocks divide by occupied
cell count. A future coupled matrix must use symmetric area scaling
`x'=sqrt(N)*x`, scaling contact blocks by `1/sqrt(N_i*N_j)` and loads consistently.
Empty slots publish zero blocks; the solver adapter must remove their degrees
of freedom or give them identity equations with zero loads.

Inputs remain immutable from initialization through completion. Two setup
passes clear the accumulators and count valid cells. Each subsequent fixed batch
samples at most 32,768 slots, advances a GPU cursor and conditionally publishes.
Only a complete, valid sum replaces the previous matrix. Reset discards partial
work, invalid material preserves the prior result, and idle ticks do not publish
again. Workgroup barriers are unconditional. The convenience `passes` array
submits the entire transaction for diagnostics; interactive scheduling must use
`stepPasses` and the GPU completion flag. No readback chooses a batch.

At 48 plate slots, projection storage is 77,004 B and each kernel uses at most
two storage bindings. Full-grid L7/8/9 results match independent cap-moment
integration within 9.61e-8 normalized error and are bit-identical across bounded
and monolithic accumulation. Small L8/9 fixtures also feed the GPU matrices
straight into `membraneBalance`, with prescribed basal forcing: amplitude error
is below 6.96e-7 against independent quadrature plus a double-precision solve;
mechanical work and dissipation agree within 8.06e-8. These fixtures do not yet
include boundary contacts, tractions, material deformation or rupture.

On RTX4090, monolithic L9 assembly takes 26.22 ms. Batching yields a largest
observed batch of 1.72 ms, with 35.21–40.22 ms total GPU work across 33 batches.
This is a latency/throughput tradeoff, not a rendered-frame performance result.
The projection adds no live pass or storage until its force transaction is wired
into evolution. Physical feature mismatches and final interactive pacing remain
open.


## Finite-edge membrane forces (isolated)

`membraneEdge` integrates the same eight velocity modes along a great-circle
edge. Write `r=m*cos(s)+t*sin(s)`, with conormal `n=m×t` and
`s∈[-theta/2,theta/2]`. Along-edge speed is
`a+b*cos(2s)+c*sin(2s)`, where `a=omega·n`, `b=t·E*m` and
`c=(t·E*t-m·E*m)/2`. Its contact Gram product uses the completed mean square
plus the nonnegative cosine and sine variances. Small-angle polynomial
variances and paired means retain weak slip power proportional to theta⁵;
there is no artificial resistance floor. A Newton refinement of normalized
vectors prevents their reciprocal-square-root error from spoiling cancellation.

For pressure acting along `n`, the integrated generalized load is
`omega·(before-after)+chord*n·E*m`. The rotational term retains the shared vertex
potential structure. `systems/membraneBoundary` uses Q60 sums to assemble
unordered-pair contact blocks and per-plate loads. It quantizes pressure vertex
potentials before differencing; constant pressure closes exactly, and each
internal quantized force has an exactly opposite contribution to its neighbor.
The output contains sums. With cell-projection mean blocks and `x'=sqrt(N)*x`,
add contact `K/N_i` to each diagonal, `-K/sqrt(N_i*N_j)` off diagonal, and
pressure load `f_i/sqrt(N_i)` to the area-scaled right-hand side.

Slip coefficients are `(eta_b/eta_a)*H*h*R/(w*A_cell)`; pressure coefficients
are `T*secondsPerMyr/((eta_a/h)*A_cell)`, before edge-angle integration. The
default contact resists tangential slip only. Optional normal viscous resistance
is described below; neither option supplies cohesion or a rupture criterion. Coefficients, distinct unit endpoints and plate IDs are
validated before assembly; invalid input preserves prior publication. A fixed
batch samples at most 256 edges. GPU phase/cursor state owns completion, reset
abandons a partial sum, and idle ticks do not republish.

Eight assembly/lifecycle groups pass with 3 and 48 allocated plate slots. Direct
quadrature error is below 1.33e-7; the coupled solver with unequal areas agrees
with an independent double-precision solution within 2.51e-7. Storage is 2,812 B
for 3 slots or 913,072 B for 48, with two assembly bindings. The 48-slot fixture
contains 257 potential edges and three occupied slots; its largest measured
batch is 0.08704 ms. This is not the boundary count, total cost or frame pacing
of a live level-9 world.

Before live deformation, assembly must also include the crustal pressure's
internal virtual work, `integral(P*div(phi), area)`, consistent with the applied
boundary traction and actual spherical faces. Uniform internal pressure and its
matching boundary pressure must cancel for every deformation mode. Rigid modes
have zero divergence, so the existing torque-only checks cannot establish this.
The internal pressure term, ocean thermal-pressure consistency, physical edge
selection, conservative material deformation and spatial rupture remain open.
These isolated boundary tractions must not be treated as a complete deformation
force law. No live pass, storage or physical feature outcome changes here.


## GPU edge enumeration and force composition (isolated)

`systems/plateEdgeList` enumerates each distinct selected spherical edge once,
using the lower slot ID as owner and encoding `slot*6+direction`. The caller
supplies the physical inclusion predicate; no fracture or boundary criterion is
built into compaction. Folded duplicates and repeated square-cell directions
are excluded. List order is unspecified. Consumers use the GPU-published count
only after completion, retain immutable inputs through their transaction, and
reduce independently of append order. Capacity overflow sets failure and never
writes outside storage. This list is scratch, not a persistent physical state.
The maximum capacity is the exact grid edge count `3*N-6`.

`plateEdgeGeometry` recovers actual dual-face vertices using the same neighbor
ordering and shared triangle-vertex function as conservative transport. The
membrane boundary assembler now accepts a GPU-owned active length and upstream
failure flag. Initialization freezes the length, validates capacity, and writes
an indirect dispatch for counting only those edges. Fixed-size sources retain
the direct launch. This adds four bytes to the assembler control state, plus
12 bytes of indirect dispatch storage only for GPU-sized sources; no pass is
added. Source overflow/failure preserves prior output, and an empty valid source
publishes zero blocks and loads.

Exact all-edge and selected-edge comparisons pass at L3/8/9, as do exclusions,
repeat/reset, empty sets and source/capacity failures. For an irregular three-plate
fixture, the GPU list directly drives force assembly on 95 / 3,087 / 6,171 edges.
The rotation contact blocks agree with independent CPU geometry within 5.01e-7,
constant-pressure torque is exactly zero, and all matrix values repeat exactly
despite unordered append. These fixtures select prescribed ownership; they do
not evolve or select a fracture.

L9 list capacity is 3,145,728 edges and storage is 12,582,924 B. The complete
L9 fixture list plus 25 active boundary batches measures 2.957–2.964 ms GPU;
count setup is 0.182–0.183 ms and the largest active batch is 0.124928 ms. The
count setup previously scanned full potential capacity and took 2.206–2.248 ms.
The list uses at most two bindings and the composed assembler at most three.
The separate 256-batch diagnostic includes idle tails and costs about 15.8 ms.
The active-only timing budget comes from the independent static fixture, never
from a production readback scheduler. No live pass or allocation is added yet;
physical pressure work, material deformation/rupture, all scenario mismatches
and final rendered L9 pacing remain open.


## Internal pressure virtual work (isolated)

`systems/membranePressure` supplies the missing internal pressure term with
prescribed cell pressures and applied face tractions. For a unique oriented
face, `before×after` points into its first cell. Let `q=int(phi·n,dtheta)`.
Its contributions are `(P_external-P_first)*q` and
`(P_second-P_external)*q`. Faces within one plate are included. Applied
traction cancels there, but differing cell pressure still drives deformation.
These pressure-gradient body forces need not be equal/opposite on each face.
The whole closed sphere has zero total rigid torque. Uniform cell pressure
matched by its applied boundary pressure cancels all eight modes exactly.

Pressure coefficients are `T*secondsPerMyr/((eta_a/h)*A_cell)`, with
`T` the depth-integrated pressure in N/m. Separate shared-vertex potentials
retain exact rotational closure and action–reaction of applied tractions.
Deformation modes subtract pressures with compensated arithmetic before Q60
rounding. A deterministic GPU minimum supplies a common numerical pressure
reference; subtracting it from all three inputs changes neither physical face
contribution. The minimum uses ordered finite-float keys, with signed zero
canonicalized. Both float components survive multiplication and accumulation.
This numerical reference does not select a thermal or lithostatic model.

Two initialization passes reset state and count/validate faces. The count pass
also reduces the pressure reference. Fixed batches now process at most 65,536
edges. Each 64-lane workgroup shares face geometry/source across all eight
modes, with separate Q60 counters for every plate/mode before exact global addition.
GPU cursor/phase state controls completion. Reset, incomplete work, invalid
inputs and upstream failures preserve previous output; an empty valid source
publishes zero. All sources must remain immutable until completion. Diagnostic
`passes` submits the full transaction; live scheduling must use bounded steps.

Fifteen quadrature/lifecycle groups pass at 3 and 48 allocated plate slots,
including static and GPU-sized sources. Four whole-grid groups pass at each of
L7/8/9. Degree-two pressure work agrees with the analytic spherical integral
with relative errors 7.029e-5 / 1.761e-5 / 4.438e-6. Reference-shift outputs are
bit-identical, rigid torque closes exactly, and rebuilding unordered edge lists
repeats every output. The earlier large-reference failure and rejected caching
optimization are retained in `SCENARIO_RESULTS.md`.

The pressure operator uses 6,180 B at 48 slots with a GPU-sized source (6,168 B
with a fixed source). Actual-grid composition uses at most four bindings;
its edge list is separate, up to 12,582,924 B at L9. The original 8,192-edge
implementation measured 98.101 / 71.430 / 71.005 ms GPU across 384 bounded batches;
the first sample is slower across list, count and sample stages. The largest
sample batch is 0.658432 ms, and setup/count peaks at 2.501632 ms. This is
compute cost, not rendered frame pacing, and no live buffer or pass is added.

Depth-integrated gravity loads require consistent vertical density and thermal
columns; see [Ghosh et al. (2006)](https://ceas.iisc.ac.in/~aghosh/Ghosh_geology06.pdf).
The new operator only integrates supplied pressures. Ocean thermal GPE,
normal contact/cohesion, material deformation/localization and rupture still
require a complete physical adapter. Existing continental-only pressure must
not be silently extended to an ocean whose cooling density is absent. The
latest physical suite remains 73/32/4; all feature and final interactive gates
remain open.


## Normal viscous boundary resistance (isolated)

`behaviours/membraneNormal` integrates normal relative motion along the same
curved edge. For `r=m*cos(s)+t*sin(s)`, normal speed is `U*cos(s)+V*sin(s)`,
where `U=(omega×m+E*m)·n` and `V=(omega×t+E*t)·n`. The symmetric normal Gram
product is `theta*(U_i*U_j*(1+sinc(theta))/2 + V_i*V_j*(1-sinc(theta))/2)`.
Paired coefficients retain the positive small-angle sine weight and its
order-theta³ weak mode. Isotropic strain remains an exact null mode.

For a narrow incompressible Newtonian boundary strip, assume velocity varies
linearly across its width `w` and neglect variation along the strip in the
constitutive reduction. A normal jump has `Dnn=un/w` and `Dzz=-Dnn`; a
tangential jump has `Dnt=ut/(2*w)`. Substituting these into viscous dissipation
and integrating through thickness `H` and across the width gives
`eta*H/w*(4*un²+ut²)` per unit edge length. Thus normal resistance is four times
tangential resistance for this particular strip model. This is derived from
the incompressible thin-sheet constitutive relation in
[Lamb (2015), equations B1–B2](https://academic.oup.com/gji/article/201/2/552/570539).
It assumes a thin strip and supplies viscous compression/extension, not stored
elastic energy, cohesive strength or a fracture threshold.

`membraneBoundary` accepts optional `maximumNormalResistance` and per-edge
`normalResistance`. Both default to zero. Its SI coefficient for this strip is
`4*(eta_b/eta_a)*H*h*R/(w*A_cell)`; material values remain caller inputs. The
existing matrix, lifecycle and failure rules apply to the sum of tangential
and normal Gram terms. This adds arithmetic, with no new pass or storage.
A negative or out-of-bound coefficient prevents publication.

All 171 normal quadrature/weak-mode cases pass (maximum normalized error
4.22e-7), as do eight normal-only and combined assembly/unequal-area solver
groups. The original tangential checks remain passing. Actual GPU edge lists
and combined forces pass all nine groups at L3/8/9, including exact pressure
closure and repeat-identical matrices. The final L9 fixture has 6,171 edges
and 25 active batches, totaling 3.104 / 3.104 / 3.105 ms GPU including the list
and initialization; the largest active batch is 0.122880 ms. Storage remains
913,088 B at 48 slots with GPU-sized inputs (913,076 B for fixed sources), and
actual composition uses at most three bindings. These are isolated compute
measurements, not live frame pacing.

Live material parameters, consistent column GPE, conservative deformation,
localization and a physical rupture model are still required. No live force
consumer changes in this checkpoint; the physical suite remains 73/32/4.

## Coupled membrane force transaction (isolated)

`systems/membraneForces` composes the existing finite-cell resistance,
finite-edge tangent/normal resistance, complete pressure work and eight-mode
solver. Its fixed GPU command sequence accepts a uint request identifier,
builds source lists, initializes and advances bounded assembly, materializes
one symmetric matrix and load vector, solves, and publishes only after the
solver's independent original-equation checks. All source ownership, material
and load fields must remain immutable until completion or failure. A later
request waits for the active transaction; repeating a completed or failed
identifier does not apply it again. Reset abandons work and retains the last
complete physical amplitudes. Empty plate slots have identity equations and
zero load. Contact sources must refer to occupied plates.

The cell builder publishes mean matrices while pressure/contact builders
publish sums. For occupied cell count `N_p`, the transaction chooses the float
`a_p=1/sqrt(N_p)` and solves in coordinates `x_p=a_p*x'_p`. Diagonal blocks
are `a_p²*(N_p*Amean_p + sum_q K_pq)`, off-diagonal blocks are
`-a_p*a_q*K_pq`, and loads are `a_p*(N_p*Bmean_p*m_p + fpressure_p + fother_p)`.
Every product retains float pairs, including the chosen `a_p`; replacing
`N_p*a_p²` with an assumed exact one would lose consistency under strong
contact. Each lower-triangle invocation writes both matrix entries, ensuring
exact stored symmetry. Optional mantle coefficients are prescribed velocities,
not a new mantle model. Boundary pressure is disabled in the contact builder
because the complete pressure operator already includes applied traction.

Assembly activity is latched before each child batch. A child's completion
flag can change in its advance pass without suppressing its following publish
pass. Workgroup-barrier kernels use `computeDispatchGate`, which gates their
original dispatch dimensions without a nonuniform body branch. A dynamic
indirect size is copied immediately before its consumer, after any earlier
producer. Disposal restores original dispatches. Barrier-free owned kernels
use the existing shared body gate to reduce indirect-dispatch overhead. Source
producer passes are caller-owned, dedicated to this transaction during its
lifetime, and treated as opaque/barrier-safe kernels.

The controller and all child scratch use 15,804 B for three plate slots or
2,222,604 B for 48; source lists and input fields are separate. A fully allocated
paired dense matrix accounts for 1,179,648 B at 48 slots. The actual-grid test
uses at most six storage bindings. No live simulation pass or storage changes.
Eight dispatch-gate groups and 19 transaction groups pass, including 48 occupied
plates, strong contact, partial/reset/failure preservation, pending requests,
uint sequence wrap and zero/empty worlds. Independent unscaled dense solves
agree within 2.08e-10. Full-sphere L7/8/9 continuum errors are
1.428e-5 / 3.549e-6 / 2.923e-6. The extreme 48-plate contact fixture needs 1,480
iterations: it passes the unchanged 4,096 limit and 1e-6 verification gates,
but is not evidence of inexpensive convergence.

Measured compute costs, including all submitted idle batches, are in
`SCENARIO_RESULTS.md`. Hybrid gating reduced the initial L9 three-occupied-plate
512-batch measurement from about 513 ms to 248 ms, but later runs show large
variation and substantial device utilization while this task's browser is
idle. Final fully occupied L9 samples are 742–812 ms GPU, with 11.7–18.0 ms
maximum batches. These are not controlled final frame-pacing measurements.
Source/initialization work remains in the first batch, and source-list memory
in this diagnostic is 25,165,848 B at L9. Optimizing assembly and measuring the
actual rendered path remain necessary.

This supplies force composition only. It does not choose a consistent thermal
column pressure, update material with the deformation field, localize faults,
select physical rupture, or replace the live CPU bridge. The five deformation
modes remain a reduced global basis, not a spatial fault mesh. Physical feature
failures (latest full suite 73/32/4), the previously listed deferred physics and
final interactive performance gates remain open.

## Membrane material motion geometry (isolated)

`behaviours/membraneMotion` supplies the material-motion geometry for the same
held velocity `v/R=omega×r+(I-rr^T)E*r`. For a unit position, it is a normalized
linear flow: `r(t)=M*r(0)/|M*r(0)|`, where `M=exp(t*(skew(omega)+E))` and E is
symmetric and trace-free. Differentiating this expression gives the prescribed
velocity. Its surface-area Jacobian is `det(M)/|M*r|³`: applying M to a radial
vector and two tangent vectors multiplies their oriented triple product by
its determinant. The ideal trace-free exponential has determinant one; using
the actual represented determinant includes numerical map error in diagnostics.

The GPU map uses an eighth-order matrix Horner polynomial, valid only when
`||t*(skew(omega)+E)||_F <= 1/4`. The exponential-series remainder is below
1.4e-11 under that bound, so float32 arithmetic dominates the observed error.
The caller must reject an invalid map or subdivide time on GPU; the helper does
not clamp velocity or select a time step. Positive and negative intervals work
for forward tracing and backtracing. A live adapter should compute the three
matrix rows once per plate/interval and reuse them for all parcels.

The outward face flux is
`omega·(after-before) - cross(middle,after-before)·E*middle`, where middle is the
unit arc midpoint and `before×after` points inward. Multiplying this angular-area
rate by Myr and dividing by cell solid angle gives a transport fraction. It is
the negative of the pressure virtual-work face flux. Rotation uses differences
of shared vertex potentials; float pairs retain small differences. A canonical
endpoint order ensures reversed faces negate both stored words exactly.
Finite-volume material transport must use these conservative face exchanges;
applying an additional local thickness rescale by the Jacobian would count the
same deformation twice.

All 88 GPU cases pass independent RK4 trajectory/continuity integration,
24-point face quadrature, global area quadrature, time subdivision, unit scaling,
weak cancellation, invalid-map exclusion and exact reversal/repetition. Maximum
trajectory error is 9.99e-8, relative area error 4.85e-7 and normalized flux error
4.26e-8. The smallest prescribed weak normal flux is retained exactly. The
fixture uses two storage bindings and measures 7.236 / 18.735 / 8.816 ms for
128 evaluations of all 88 samples; these variable diagnostic costs include
full/half maps and observers and are not world or rendered performance.
No live pass, buffer or physical rule changes. Integration with conservative
transport, GPU time-step bounds, material localization and rupture remains open.


## Membrane pose and conservative material adapter (isolated)

`systems/membranePose` prepares all active plate maps, validates them, then
publishes every pose and material-coordinate increment together. Any invalid
active input preserves every previous output. The caller gates the entire
material step on the GPU failure flag. Inactive garbage does not invalidate
active plates; negative time, nonfinite or nonsymmetric strain, invalid poses
and steps outside the polynomial accuracy domain are rejected.

For the old and new rigid frames R_old and R_new, the stored increment is
`R_new^-1 * (exp(dt*(Omega+E)) - exp(dt*Omega)) * R_old`. It is applied as
`normalize(rest + increment*rest)`. A coupled eighth-order Horner recurrence
computes the difference directly: at each descending order k,
`D_next=(dt*E*R + dt*(Omega+E)*D)/k` and `R_next=I+dt*Omega*R/k`.
Every difference term contains E. This preserves exact zero deformation under
rigid rotation and avoids erasing weak strain by subtracting nearly identical
full maps. The full and relative maps share the symmetric-rate and norm checks.

`systems/membraneMaterial` reconstructs the five symmetric trace-free amplitudes,
updates the pose, and supplies the existing mover with material-coordinate
increments, full world velocity for arrival ranking, and paired outward face
flux. `createMoveCrust` accepts this optional adapter. Its default path retains
its existing velocity and reconstruction. With the adapter, finite-volume
exchanges replace legacy cubic shortening and exponential rift lag. There is
no extra Jacobian thinning, which would count the same deformation twice.
Legacy three-mode boundary-force accumulation is disabled in this path;
callers must compose the matching eight-mode force controller.

A world explicitly opts into five additional vec4 rows per plate in its
existing source binding: two for the five amplitudes and three for the cached
rest-coordinate increment. This is 3,840 B for 48 slots. Pose preparation uses
3,076 B and three passes; indirect gates for move and copy use 24 B. No extra
storage binding is added to the eight-binding mover. The world layout is
unchanged when the option is absent, and optional provenance follows the new
rows without overlapping them. The adapter remains isolated from the live
scene, force selection and physical rupture policy.

`systems/membraneTimeStep` supplies a separate GPU interval bound. The actual
largest dual-face chord perimeter divided by the model's cell solid angle is
reduced once per world. For every active plate,
`speed <= |omega| + ||E||_F` and
`||Omega+E||_F = sqrt(2*|omega|^2 + ||E||_F^2)`.
The interval is the smaller of `0.5/(maxPerimeter*maxSpeed)` and
`0.25/maxMatrixNorm`, with a relative 2^-20 floating-point guard. Rates remain
unchanged. The existing monotone linear reconstruction can reach twice the
cell column; the quadratic branch is capped at 1.5. The half-column outgoing
fraction therefore keeps each nonnegative column nonnegative. This replaces
the preliminary 1.5-only reconstruction assumption. Zero/tiny rates permit a
large finite interval (up to approximately 2.5e29 Myr), subsequently limited by
the physical clock's request and event barriers.

The bound adds 48 B and four submitted passes. After geometry initialization,
the two reduction passes dispatch zero work, and only a scalar gate and a scan
of the 48 motion slots execute. Invalid active rates publish zero time and a
failure flag; inactive calls retain the prior result. No GPU readback selects
intervals or work. The pose and bound fields must remain fixed through the
material interval. This is a global conservative bound; an occupied-geometry
refinement remains a possible measured optimization.

Final diagnostics pass 12 pose groups, 12 bound groups at L3/L8/L9 and five
full-mover groups at L5/L8/L9. Coupled density error falls from 2.813e-5 at L8
to 1.294e-5 at L9; two-plate sharp-contact rock/tracer errors are below 2e-10
at L9. A shared face function cuts move shader text from 770,473 to 327,171
characters and paired-run median first CPU submission from 721.5 to 444.0 ms;
warm GPU medians stay about 39.5–39.8 ms per eight moves. The L9 bound measures
1.014 ms GPU once and 19.0–21.8 ms per 128 warm calls under contention. Full
legacy L8 checks/values remain exactly 73/32/4; L9 collision retains 11 passes.
SCENARIO_RESULTS records hashes, invalid initial timing rows, paired comparisons
and limits. Consistent live thermal GPE, local deformation/rupture, physical
feature mismatches and actual rendered performance remain open.


## Plate-cooling density moments (isolated)

`behaviours/plateCooling` integrates the same temperature deficit for both
thermal buoyancy and depth-integrated pressure. For an initially hot plate
with zero surface temperature and fixed hot base, normalized deficit is
`u=1-z/H-sum[2*sin(n*pi*z/H)*exp(-n²*pi²*F)/(n*pi)]`, where
`F=kappa*t/H²`. Its zeroth moment is
`I0/H=1/2-4/pi²*sum_odd exp(-n²*pi²*F)/n²`, and first depth moment is
`I1/H²=1/6+2/pi²*sum_all (-1)^n*exp(-n²*pi²*F)/n²`.
Inputs are physical Myr, km and km²/Myr. Multiplying these moments by
`rho_m*alpha*Tm` supplies density moments, with the corresponding length-unit
conversion. The constitutive model and GDH1 parameter examples are described
by [Cadio and Korenaga (2012), section 3/Table 1](https://doi.org/10.1029/2012JB009524).

For F<=.01, half-space moments `2*sqrt(kappa*t/pi)` and `kappa*t` avoid
cancellation. At the switch, omitted finite-base corrections to normalized
moments are about 5.93e-14. Above it, 16 Fourier modes suffice; the first
omitted exponential is below 4.2e-13. Paired accumulation retains weak moment
differences. For F>=16, transients are negligible at float32 precision and the
steady moments H/2 and H²/6 are used. These branches approximate one heat
equation, not different physical laws. Invalid inputs report invalid and zero
scratch output; a caller must reject them.

All 58 GPU checks pass against independent temperature-image solutions and
nested Gaussian quadrature of erfc, over H=25/95/200 km, Fourier numbers from
0 through 1000, both sides of the numerical switch, unit changes, invalid
inputs and exact repetition. Maximum relative error is 8.941e-7, below the
3e-6 criterion. The 56-sample fixture uses 1,792 B and two bindings; 128
whole-fixture evaluations cost 5.617 / 6.058 / 6.102 ms GPU under contention.
This is not a whole-grid or rendered timing. The helper adds no live pass or
storage and does not alter GDH1 elevation. Oceanic basalt semantics, a
continental geotherm, common compensation and volcanic support still need to
be selected consistently before live pressure and elevation share this model.

An optional fourth argument now limits both integrals to `[0, depth]`, where
`0 <= depth <= H`. This supplies the cumulative thermal moments needed to
integrate distinct crust and mantle density responses to the same temperature
profile. It does not choose those densities or a continental geotherm. The
full-column default preserves all58 original observed/reference case values.

The partial integral uses the same half-space/Fourier solution, integrated to
the specified depth. Small arguments use the integrated erf power series;
the middle half-space branch uses A&S7.1.26, whose absolute erfc error is
below1.5e-7. A cos-minus-sinc series through the twelfth power avoids
thin-layer cancellation in the Fourier first moment; its next term at angle1
is below1.1e-11. These are numerical evaluations of the existing heat equation.
All407 partial-integral checks pass against independent image-temperature
quadrature at the unchanged3e-6 relative limit, with maximum error1.007e-6.
Coverage includes zero depth, depths1e-8H through H, both evaluation switches,
young/old plates, units, invalid depth and exact repetition. The405-sample
fixture uses12,960B and two storage bindings. On RTX4090/Chrome158, three
128-evaluation trials cost5.367/5.363/5.375ms GPU; these are fixture timings,
not whole-grid or interactive L9 costs. This adds no live pass or storage.


The optional material adapter also supplies full local velocity to subduction,
docking and gap-opening consumers. Previously those three paths read only
rigid spin, so pure deformation could advect material across a boundary while
its closing/opening metadata reported no motion. The default rigid path is
unchanged. Twenty isolated checks compare pure/mixed deformation with a rigid
motion having the same local velocity, including closing, separation and
transverse motion. Maximum output error is 8.941e-8; all output words repeat.
Explicit rigid-only witnesses miss strain-driven subduction metadata, docking
and new-floor opening. This validates kinematics only: the existing squeeze,
local-neighbor docking, gap thresholds and slab-load approximations remain
legacy laws requiring physical review before a live membrane model is complete.
No pass, storage or binding is added. L9 mover shader grows from 327,171 to
336,655 characters; its five material checks retain identical measured values.
L8 ridge/collision/transform retain every previous check/value. Timing variation
is recorded in SCENARIO_RESULTS without claiming a speedup.


## Closed continental pressure relaxation (isolated integration)

`scenarios/membraneRelaxation` closes the GPU pressure -> eight-mode equilibrium
-> pose -> conservative material -> changed pressure loop. A wholly continental
sphere starts with C=40 km plus a 1 km degree-two coefficient; its actual local
perturbation ranges from -1/3 to +2/3 km. All columns remain above water, where
the existing homogeneous continental Airy column is self-consistent. This
avoids presuming an unresolved ocean/continent thermal transition.

The independent small-amplitude continuum rate is
`lambda=6*C0*(dPi/dC)*pressureScale/(1+11*mu)`, where
`dPi/dC=g*(rho_m-rho_c)*rho_c/rho_m*C0` with km/TN conversion,
`pressureScale=10^12*secondsPerMyr/(basalDrag*R²)` and
`mu=2*eta_l*H/(basalDrag*R²)`. Here eta_l=10^23 Pa s, H=100 km,
basalDrag=10^20 Pa s / 200 km, giving lambda=.00524703418 / Myr.
The initial fixture omitted the factor2 and therefore simulated eta_l=5e22
Pa s despite its1e23 label; its historical measurements below are retained.
The correction and current measurements are recorded at the end of this document.
For the degree-two mode, surface divergence is -3 r.E.r and pressure equilibrium
sets its rate coefficient to -2 times the pressure coefficient/(1+11*mu).
The finite-volume material equation then supplies the factor 6*C0.

Every physical interval recomputes pressure from current GPU crust, freezes
sources through the solve, publishes all eight amplitudes, bounds time on GPU,
prepares the relative pose and moves the existing columns. Incomplete or failed
solves cannot advance pose/material. Host work budgets are fixed before each
trial; readbacks only measure outcomes. The initial observation uses the known
uploaded data, avoiding reading a GPU buffer before its first allocation.

All four groups pass at L5/L8/L9 over 10 Myr with 2/1/.5 Myr requests. The
unchanged continuum bounds are .4% amplitude and 4% decay rate, with 2e-6 rock
inventory error. Measured rate error is <=1.54%, inventory error <=2.73e-9.
Time self-convergence ratios are 2.043/2.003/2.127. At fixed coarse resolution,
spatial and temporal errors can cancel, so self-convergence is checked separately
from continuum agreement. A preliminary .1 km perturbation met continuum bounds
but its L9 time differences were dominated by numerical error; that failure is
retained in the raw evidence. No feature threshold changes.

The fixture allocates 2,295,704 / 6,428,056 / 19,015,064 B of optional mechanics,
edge-list, pressure and gate storage at L5/L8/L9, excluding the existing world.
Fixed solve budgets are 130/224/512 batches per physical interval, including
completed no-work submissions. The latest L9 warm whole-interval GPU samples
are 197.314 and 440.742 ms, largest grouped batches 3.900/7.379 ms, under shared
GPU variation. These expose scheduling cost, not an interactive improvement.
No production path changes in this checkpoint; live thermal columns, physical
localization/rupture, feature mismatches and final rendered pacing remain open.


## One density column for elevation and horizontal pressure (isolated)

`behaviours/isostaticColumn` accepts four layer thicknesses ordered downward,
their densities, signed zeroth/first density-anomaly moments measured down from
the same surface, ambient mantle/water densities, gravity and a reference
column at a specified elevation (zero by default). A possible layer order is S/V/C/basalt; basalt is explicit input, not
inferred from a continental threshold. One common reference must apply across
the connected physical model. Numerical validity does not prove that arbitrary
moments represent a positive density profile; their physical construction is
the caller's responsibility.

Let B=sum[(rho_m-rho_i)*h_i]-anomaly0 and
M=sum[(rho_m-rho_i)*h_i*midDepth_i]-anomaly1. For a zero-elevation reference, local mass balance gives
`e=(B-Bref)/rho_m` above water and `(B-Bref)/(rho_m-rho_w)` below water.
The depth-integrated horizontal pressure difference is
`g*(M-Mref-e*(B+Bref)/2)`. Terms containing the common compensation plane
cancel exactly by isostasy. Inputs use km/kg/m³/m/s²; pressure output includes
the 1e-6 km²-to-TN/m conversion. Paired arithmetic retains weak differences.
Invalid input or overflow yields invalid/zero scratch, which callers reject.
No passes, storage, default reference density or geotherm are introduced.

Independent direct density integration and bisection pass 161 GPU groups:
layered/submerged/emerged columns, positive and negative triangular density
anomalies, 128 seeded mixed columns, scaling, exact repeat and nine invalid
inputs including overflow. Density integrals use Gaussian quadrature split at
actual layer/anomaly boundaries and compensation planes at 400/800 scaled km.
Maximum scaled error6.158e-8, compensation-depth discrepancy1.462e-11, and
weak-pressure relative error2.990e-8 down to one float32 thickness increment.
The fixture uses15,264B/two bindings; 128 evaluations of all159 inputs cost
about.63ms GPU in the first measurement, not a whole-world benchmark.

The same helper now supplies the closed continental membrane feedback fixture.
Its six groups pass L5/L8/L9 with unchanged decay/conservation bounds. An invalid
column emits an out-of-bound scratch pressure that the force assembly rejects
before gauge subtraction. No pose/material/source words change, and an explicit
reset recovers. This adds no pass/storage to that fixture; its pressure shader
is74,246characters versus3,340 for the earlier homogeneous helper. Warm L9
whole solve+move samples201.013/203.094ms include512 fixed batches and are not
rendered pacing evidence.

Thermal and compositional density semantics remain a live integration choice.
Adding full-column cooling density to already in-situ crust densities can
count thermal effects twice; mantle-only anomalies need their first moment
shifted by the Moho depth. [Theunissen et al. (2022)](https://doi.org/10.1016/j.earscirev.2022.104153)
explicitly distinguish reference densities, thermal effects and mantle depletion
when relating continental and ridge elevations. This helper encodes no such
calibration. The existing live GDH1/continental endmember and volcanic-support
approximations remain unchanged pending consistent state and transport.


## Pressure assembly scheduling and shared geometry

The pressure builder now evaluates all eight modes for a face in one workgroup,
sharing geometry, owner IDs, source pressures and normalization. Mode sums stay
separate. Exact Q60 addition preserves the original output despite regrouping.
`membraneEdgePressureGeometry` and `membraneEdgePressureMode` emit only the
geometry and arithmetic required by pressure; contact resistance still uses
its complete edge moments, with shared flux arithmetic. No physical law,
pressure reference, normalization or solver tolerance changes.

The selected batch is 65,536 faces, versus the original 8,192. At L9 this reduces
pressure batches from 384 to 48 and the closed feedback fixture's fixed solve
budget from 512 to 176. Per-workgroup scratch grows from 384 to 3,072 B at 48
slots, with no new storage buffer or binding. Operator storage remains 6,180 B.
The actual three-owner grid's pressure shader shrinks 99,407 to 96,035 characters.

Two adjacent forward/reverse comparison pairs on hardware WebGPU give median
whole L9 pressure assembly 71.185 -> 10.882 ms GPU, with CPU submission
3.50 -> .65 ms. Warm pressure/equilibrium/material intervals fall 189.289 ->
75.046 ms GPU and 24.0 -> 10.25 ms CPU. Largest grouped pressure work is
2.527 -> 1.642 ms; largest grouped warm feedback work is 3.468 -> 3.486 ms.
These are compute transactions, not rendered frames. Shared GPU variation is
visible in other trials, which are retained. Batching alone gave a smaller gain;
removing unused edge calculations alone did not demonstrate a GPU speedup.

All pressure and coupled-feedback case values in the direct paired comparisons
are identical. Independent checks retain 171 tangent and 171 normal edge cases,
eight mixed-contact groups, 15 pressure groups at 3/48 allocated slots, four
whole-sphere groups at L7/L8/L9, 19 force lifecycle groups, five fully occupied
L9 force groups and six feedback groups at L5/L8/L9. The partial-pressure fixture
now has 65,537 faces so its first batch remains genuinely incomplete; the prior
8,193-face fixture correctly completed in one new batch and failed that fixture
assumption. Its unchanged 14 other checks and the failure are preserved. The
expanded fixture retains every original assertion and tolerance. Typecheck/lint
pass; a missing workgroupId import during cleanup was caught and restored.

The fully occupied 48-slot L9 force fixture measures 95.63–95.74 ms GPU with
176 submitted batches; its previous case values are identical. This measurement
is not directly paired with its older timing. Final interactive scheduling,
thermal state, localization/rupture and physical feature targets remain open.


## Local triangular membrane strain (isolated)

Eight modes per plate supply global motion but cannot resolve a narrow internal
fault or mountain belt. `behaviours/triangleMembrane` starts the local velocity
operator needed for that spatial freedom. It evaluates a constant-strain triangle
in an orthonormal frame and returns nodal viscous actions, strain/divergence, area,
power and numerical validity. The law is
`N=2*eta*H*(e+trace(e)*I)`, with dissipated power
`2*eta*H*A*(e:e+trace(e)^2)`; returned actions are K*v, minus resisting forces.
This follows the incompressible thin-sheet membrane law and constant-strain
triangle construction in [Batty et al. (2012), equations 3/5 and section 3.2](https://www.cs.columbia.edu/cg/DVS/DVS.pdf).

Translations/rotations have zero strain in exact arithmetic. A spherical assembly
must impose tangential velocities, supply pressure/contact/basal loads and solve
for compatible nodal motion. Material must use that same motion; divergence is
not an additional thinning source after conservative transport. This helper does
not add bending, inertia, a plastic law, fracture, topology changes or live passes.
Degenerate/nonfinite geometry, negative viscosity and overflow are rejected, with
zero scratch output. No artificial area, viscosity or strain floor is inserted.

All 128 GPU groups pass against an independent Cartesian tangent-projection and
barycentric-gradient formulation: 96 rotated/scaled affine cases, rigid motions,
weak rates, length scaling, reciprocal work, zero viscosity, seven invalid cases
and exact repetition. Maximum scaled action error8.585e-6, power error4.369e-6,
work error1.795e-5, force balance3.241e-7, torque5.312e-6. Rigid-motion power is
at most3.921e-10 of the characteristic viscous scale (float32 input/arithmetic),
below1e-9. General action/work/torque criteria remain3e-5. The 125-input fixture
uses20,000B/two bindings and8,258shader characters; 128 evaluations cost
.685056/.669696/.692224ms GPU. This is not a global solve or level-9 world cost.
Assembly, physical yielding/localization, transport and interactive integration
remain open, along with the existing physical feature mismatches.


## Local membrane on the spherical mesh (isolated)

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
