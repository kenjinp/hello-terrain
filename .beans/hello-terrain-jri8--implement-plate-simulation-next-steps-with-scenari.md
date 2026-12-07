---
# hello-terrain-jri8
title: Implement plate simulation next steps with scenario evidence
status: in-progress
type: feature
priority: normal
created_at: 2026-12-05T18:55:59Z
updated_at: 2026-12-07T00:34:00Z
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


D checkpoint complete: frozen C+D targeted five-test run33/9/2 original measurement (34/8/2 with the committed reversed-width fix),1118.26s. Collision10/1, rift8/1 corrected, margin7/4/1, erosion6/1/1, levels3/1. All individual checks and L9 cold cost recorded in SCENARIO_RESULTS.md. Erosion height retention34.9% misses35%; level7/8 differs28%, so D is not complete. Channel-width averaging candidate under test, not adopted.

B-only Andes direct inspection confirms false collision stress150–600km inland in the one-continent fixture. Added experimental dominant continental material origin packed with heat, preserving mixed fringe provenance through movement/spreading; CPU precision and typecheck pass, GPU results pending. The frozen E flexure Andes run is4/9 with920m trench and feature regressions; Marianas is running. No feature completion or publication claimed.


D channel-width averaging candidate now passes erosion7/0/1 and erosion level agreement (height4%,width0%); Andes height32% still fails. Candidate is frozen separately, not adopted in source pending preservation checks. First F run invalidated by a9-buffer aging shader; combined plate/plume records into one buffer, retaining8bindings. Added GPU-error/binding trapping in task harness and active-plate/age execution checks to conservation diagnostic. Corrected F/origin smoke invariants pass with live aging, mass errors≤1.28e-8. All failures and valid/invalid evidence are recorded in SCENARIO_RESULTS.md. Current automatic queue: originalD margin slope150km, clean warmL9river timing, correctedF six scenarios plus hotspot supply1.5/2 comparisons, then material-origin Andes/collision/transform.


Corrected F results so far: Andes 3/10, island-arc 7/2 (trench 1490m and deferred back-arc fail), collision 10/1 (whole-crust retention96.4% fails). Material-origin Andes improves to6/7, restoring continent area97.7% and crust98.2%; consumed ocean82.8% still fails. Raw probes expose distant rift tags overriding the nearer subduction field. Isolated nearest-boundary correction is running, followed by an independent consistent slab-length flexure experiment.

Channel-width averaging is now in working source based on its7/0/1 erosion and cross-resolution volume evidence; combined preservation checks remain required. OriginalD warmL9 measurements are complete and recorded:121.467ms CPU,47.067ms routing,611.967ms readback including pending GPU,3568.363ms/requested0.1Myr frame on SwiftShader. Unit tests3/3, docs typecheck and explicit40-file lint pass. No feature completion or publication claim.


Corrected F six-scenario checkpoint completed34/22/1,1884.30s summed with overlapping correctness runs. Full checks recorded. Rift shelves pass but age550Myr/area104.5%/slope/sediment fail; a thermal-age-at-breakup candidate is isolated. Hotspot remains6/2/1; accretion3/3. An independent weathering check is being added because the existing volcanic wear rule discards lava rather than transferring it to sediment.

Nearest-boundary selection restores Andes8/5 without losing any prior pass: arc139km, width176km, height2710m, crust99%. Channel averaging retains those8passes (height2750/root43 still fail). Shared100km-depth/35degree slab geometry gives Marianas8/1 with2750m trench; only explicitly deferred back-arc fails. Nearest-boundary and shared geometry selected in source. Default shortening/hotspot/shelf parameters remain unchanged pending isolated calibration results.


Selected the nearer-boundary, channel-width, shared-slab-length, breakup thermal-age, basin-overflow and explicit-home-preservation corrections, with isolated evidence in SCENARIO_RESULTS.md. Home preservation improves Andes8/5 to10/3, retaining all prior passes. Earlier combined source now passes collision11/0, but transform5/2/1 exposes height/fault-position regressions; joint corrected-source checks are running. Shortening0.15 was rejected for three lost passes; default0.05 remains. Coarse planet7 is5/7 and not final evidence. Spill tests atL5–9 conserve mass within1.43e-8 and prevent the reproduced deposit spike. Thermal-age correction fixes550Myr to40Myr and preserves five rift passes. Weathering invariant reveals13% discarded rock; conservative candidate error2.50e-7, feature checks pending. Quartic volcanic reconstruction peak37.98% vs29.5%, still spreading and unselected. Feature remains incomplete; no publication or no-mistakes run.


Implementation/evidence checkpoint committed903d08a with6/6docs tests, typecheck and44-file lint passing. Selected conservative volcanic weathering after hotspot/accretion retained every previous pass; added reproducible GPU invariant. Shortening0.3 reachesAndes4010m/root50km but consumption79.3% and area96.4% regress, so default unchanged. Slower spreading/shortening comparison underway. Quartic hotspot6/2/1 still fails height−40m/continuous485km. Unrestricted MP variants rejected for sharp-pile overshoots. Flux-corrected candidate preserves maxima/mass in CPU probes and uniformGPU6; it adds a pass and16.81MB atL9 and remains unselected pending peak/features/cost. Own-origin preservation, spill planet/margin and wave-margin queues continue; final full suites/L8–9 agreement/no-mistakes/directpush still outstanding.


Combined ownership checkpoint finishes19/5/1: collision11/0, transform5/2/1, accretion3/3. Drowned-arc experiment improves4/2 but retained21.3% and root5km still fail; root interval appears to measure waterward fringe rather than welded rock, documented without changing checks. Slower collapse4000/shortening0.2 preserves collision11/0 and Andes10/3; consumption83.8/root49/shelf0 fail. FCT Gaussian peak40.90%, nonnegative/mass−2.10e−7; hotspot6/2/1 remains. Extension-disable probe does not fix transform compression; shared sliding flux reduces3000→2690m but remains experimental. Wider physical normal-estimation probe and uncapped magma-supply probe are isolated. Full selected-source19b9a58 level8 checkpoint started as combined-weathering; final delivery remains outstanding.


Corrected accretion measurement to use the advected original continental edge, retaining50–400km growth and15km root targets and excluding one old-edge cell. Eight tests/typecheck/focused lint pass. Saved baseline/preB/postB still fail; F growth passes were false and now fail. Buried-arc candidate becomes5/1 (retention21.3% still fails). Dense600km transform-normal probe fixes peak3000→310m,6/1/1 atL7; bounded two-ring estimator queued forL7/L8/collision. Spill planet7 improves6/6, removes13210m sediment spike to4730m but globaltargets still open. All evidence recorded, no completion/publication.


Added optional passive initial-volcanic provenance to measure accretion retention directly instead of subtracting erosion of the old continent or crediting converted islands as old crust. It follows paired transport/exchange, weathering, conversion and rivers; no target changes, no physical-column changes, no extra compute pass/binding, 33.62MB optional GPU state plus8.405MB optional river loads atL9. Initial-upload range reuse bug found/fixed. Four GPU L5 invariants pass with exact physical equivalence, nonnegative bounded markers, maximum inventory error1.31e-7; river basin-spill mixed-source test passes, docs9/9/typecheck/67-filelint clean. L8 invariants and traced current/whole-arc accretion comparisons underway. Source units remain explicitly equivalent-height, not density-resolved mass.

Bounded two-loop transform candidate passes7/0/1 atL8 (530mpeak,101.7%area,98.9%crust,36kmfault), preservation running. Intrusive-magma trial rejected afterAndes1/12. Ridge Courant-only control restorescrest2880m from2960m withoutchangingcooling, identifying age-sampling sensitivity. Selected-source fullcheckpoint retainscollision11/0; firstfourtests34/6. Older spill+shelf150 comparisonmargin9/2/1, withbreakdepth andslope stillfailing. Feature remainsincomplete; no pipeline or publication.


Browser restarted around02:42UTC, losing unsaved concurrent jobs; savedpartialresultsretained and recoveryserialized. Found final-river snapshot defect: GPUreadbackomittedpendingCPUerosion. Per-bufferfreshness now selects currentrecordsfor snapshots,measurements,riftanalysis,withoutnewpassorbuffer. LiveL5snapshot/probecrustdifference0.000491km→0; fourmarkerchecksremainpassing,maxerror1.31e-7,physicaldifference0. Docs9/9,typecheck,68-filelintpass. L8marker/currentandwhole-arc comparisons,preservation remainder,andfullcheckpoint remainder queued; nofinalclaim.


Level8 passive provenance nowpassesallfourprobes: transport2.09e-10,exchange1.08e-6,conversion1.20e-6,magma0 inventoryerror; physicaldifference0,negative/excessmarker0. Measurement/readbackcheckpointreadytocommit; sourcecurrentaccretionrunning,whole-arccandidateandpreservation/fullremainderqueued. No feature-completionclaim.


Inspection units now match snapshots, including sea-level elevation and submerged surface-column thickness. Live final-river witness has zero elevation/crust/sediment difference; docs typecheck and focused lint pass. Traced current accretion3/3; whole-column capture candidate6/0 atL8 (57.8% original island solid retained,122km growth,34km root), pending preservation and level agreement. New delivery steering: retain history from718db80; validate without rebasing onto advanced original branch; publish only origin/fm/terrain-plate-scenarios. No publication or completion claim.


Physical-volume audit finds direct continental/surface-column transfers use42.9km vs6.5km units: saved margin retains92.9455% physical volume despite its100% model-unit check. Whole-arc6/0 is not physical conservation evidence; its pending old-unit preservation/level9 runs were cancelled. Fresh full1f28198 before-suite is running, firstfour34/6, collision11/0. Unit-conversion candidate preserves volume but exposes land sediment loading and downstream deposition feedback defects. Task-only coupled candidate passes unchanged pond/coast invariants atL5–9 (maxvolumeerror1.43e-8,pond650.0006m,exacttracked/untrackedphysicalequivalence), adds26.27MB CPU scratch atL9; GPU provenance/collision/margin/erosion queued. New physics unselected.

Sliding-potential additive gauge defect reproduced: curvedL8 contact requests484.6% column/step; alignedoffsetreduces10.8%. Task-onlygaugeprototypeadds18,432counterbytes,noextraGPUbinding/pass/readback. L7transform6/1/1 after removingfacefallback, curvedL6uniformfailure remains; classifiercoverageL8/L9is100%, finerGPUtestqueued. Browserrestoredsessionqueues had resumed concurrently and overwrote anearlierpartialfullrawfile; reportcorrected,fullbaselinespreserved,freshsinglepageprofileactive. Featureincomplete,no no-mistakes run orpublication.


Repeated tests reject the earlier rounded coupled solver. Bounded hybrid transport with conservative paired fallback passes10pond/coast and9repeatedterrain probes, withphysicalvolumeerror≤3.43e−10 and exacttracked/untracked physical equivalence. CPU-only oldrangeL8/9 stillfailsheight; GPU preservationqueued. Separatecommonverticalunitcandidate corrects five analytic height failures (including1230.77m rise from1000m lava); all9analyticchecks andfullvirtualdocstypecheckpass. Minimumcontinental-endmember mixture is explicit andunselected. FullcandidateGPU suitequeued; before-suite11scenarioscomplete,planetstillrunning. Featuretargets,finalL8/9agreement,warmcost,no-mistakes andpublicationremainopen.


Full1f28198 L8before-physical-unit suite completed80/25/4 in4809.72s onSwiftShader. Collision11/0,erosion7/0; planet7/5, levels3/2. Complete rawproofpreservedwithSHA256andallchecks; physicalplanetvolume88.34% exposesold95.9%model-unitpass. Firstmate reportscheckpoint77f5571 pushedtoorigin/fm/terrain-plate-scenarios; notfinalvalidation. Numericalaudit tightensoutgoingpositivityboundto0.5forallreservoirs; task-onlymeasured-CFLretryprototype typechecks, GPUstresspending. Newphysicsunselectedandfinalgoalsremainopen.


Curved L8 gauge probe preserves uniform columns (1.44e-4 max relative error), reservoir inventory (<4.84e-8), and positive columns, but exposes an82.7Myr false thermal-age reset. Metadata correction is isolated and queued for continental/oceanic checks. High-spin retry probe fixes negative columns, conserves reservoirs within4.4e-9, and exactly preserves accepted-step census counts; no final cost claim. Isolated physical-unit GPU6 provenance passes all4probes, maxerror2.47e-7. Corrected520m land rendering offset in palette/TectonicEarth with docs; typecheck and focusedlintpass.


GPU-only steering005 acknowledged and prioritized. Isolated Windows Chrome158 now exposes hardware RTX4090/Lovelace (nonfallback). Actual interactive L9 cold/warm and natural-rifting traces reproduce stutter: river warm median347ms; a later river solve stalls CPU25.8s. GPU move/exchange/age medians0.890/0.097/0.592ms; rift GPU0.024ms versus host up to51.5ms. Full raw trace and measurements preserved; no performance-fix claim. Added GPU system inventory and exact parallel drainage-area builder with4/4 hardware fixtures; typecheck/lint pass. Builder not yet integrated. GPU routing/erosion/transport/deposition/plate updates/scheduler and final feature/performance validation remain. Physical-unit/hybrid candidates still regress margin and erosion width; oceanic transform conservation remains open. Unguarded gauge trial became unstable and was interrupted; full dimensional candidate continues on hardware.


GPU drainage routing builder passes6/6 isolated hardware cases; area remains4/4. Combined real spherical graphL7/8/9 reaches exact contributing counts, zero height error and no unreachable cells. L9 means over3warm repetitions: routes31.207ms GPU/87.233ms completion, area0.697ms GPU/4.433ms completion; newGPUstorage50,430,020B. Runtime integration and bounded frame scheduling still pending. Full dimensional candidate75/30/4 in112.2894s hardware; collision6060m and erosionwidth1.64 regress unchanged gates, so candidate not selected. Typecheck/four-filelintpass. No final completion or publication claim.


GPU implicit incision builder passes4analyticfixtures and1/2/4/8-step refinement. It composes capped-affine downstream dependencies inlogarithmicpasses; no CPU behavior calculations/readback. Real spherical L7/8/9 residual<=7.16e-7km, no height bound violations. WarmL9 incision0.253msGPU/4.10mscompletion,33,620,000B scratch; route+area+incision84,050,020B. Produces lowering requests only; conservative material/marker conversion, transport/deposition and live scheduler integration remain required. Typecheck/lintpass.


Isolated GPU material model now passes6conversion+6Airyloading fixtures on hardware. C/Vsolidkm,Sbulk withsolidfraction2/3; actualfloat32removalconservessolid/markers to7.46e-8/3.50e-8, preservesmetadata andbounds. Density/modelsourceanddeferredcompaction/porewater/volcanicflexure documented. Typecheck/two-filelintpass. Notlive; alltransfer/elevation/inventory consumers mustchangeconsistently beforefullpreservation. Transport/depositionandschedulerstillopen.


GPU grounded-tree linear solver added for implicittransport: ninehardwarefixtures andreal sphericalL7/8/9pass; L9contracts16rounds,error1.43e-6km,scaledresidual1.73e-7. Warm19.866msGPU/30mscompletion,201,720,028Bscratchbefore reuse. Incomplete/singularsolvesgatedonGPU;<=8bindings,typechecklintpass. This isnotyetphysicaltransport orliveintegration; nonlinearpositivity/conservation/markers/marinebehavior remainopen.


GPU rigidrotation component passes20hardware checks; directsinlosttinyspin anddrifted2.82e-5 over256steps, sincseriesfixreduces3.58e-7 withunchangedthreshold/tightertinyspincheck. Typecheck/three-filelintpass. NotliveuntilGPUplateownership. Transportpotentialprototype rejected forpassingasedimentloadthroughahighbaresill; fixed-bedpolicycorrectsanalyticcasesbutcyclesinrandombranches, explicitlyunselected.


GPU stepcontroller passes8hardware fixtures includingretainedbacklog,newrequests,1/3/9exchanges,riverbarrier,andlargeelapsedtime. 2.5Myrrequest=10moves/ages+40exchanges+2rivers; no parityerrors. Timebalanceerror<=4.66e-10Myr,124Bstate/indirectrecords,<=3bindings. Typecheck/two-filelintpass. Notliveuntilsource-buffer/GPUriver/platebalanceintegration; nofinalperformanceclaim.


GPU fixed-policy subtree responses pass6fixtures and sphericalL7/8/9recurrences. L9=11rounds,2.739msGPU,100,860,024Bscratch; scaledresidual6.47e-7. Exactbinaryrescalingimprovesstiffcaseerror. Typechecklintpass. CPUreferencefixed-bedtransport withtemporarysmoothing+exactunsmoothedfinalcheckpasses5analytic+1000randomforests,max40iterations. GPUouterNewton/line-search/materialmarkers/marinebehavior/liveintegration remainopen.


GPU convergence reduction passes6fixturesthroughL9allocation: sums/maxima,partialworkgroups,repeatdeterminism; maxrelativeerror5.72e-8,65,968Bscratch,2bindings. Typechecklintpass. Ready for GPU nonlinear residual/line-search decisions; live transport remainsopen.


Implemented isolated GPU nonlinear sediment request solve with correction equations and paired-float state. All10 analytic/hard fixtures and1000 combined seeded31-node forests pass unchanged residual/deposit checks; absolute-value predecessor stalls are preserved. Combined31k test requires156 Newton updates/857 backtracks,7.1125s cold elapsed: performance remains open. Six tree-response preservation checks, docs typecheck and focused lint pass. No material/provenance application or live-path integration claim; those, marine redistribution, per-basin scheduling, final physical/full suites and publication remain outstanding.


GPU nonlinear control is now per basin. Fixed a missing Newton capacity-intercept term when trials cross sea emergence; added regressions209/531. All12 nonlinear fixtures and1000 independent forests pass, plus8 deterministic forest diagnostics and6 tree-response preservation checks. Combined31k cold diagnostic1.938s versus7.1125s previous global schedule; not L9 pacing evidence. Typecheck/focused lint pass. Conservative positive sediment/marker transfer is under isolated implementation; live integration and final gates remain open.


Implemented positive GPU sediment/marker transfer from converged requests. Seven carry fixtures and all12 combined nonlinear/material fixtures pass;1000 random forests have nonnegative material/markers, no marker excess and inventory errors below9e-10. Paired coefficient multiplication fixed the1025-cell chain drift without loosening2e-6 checks. Typecheck/focused lint pass. Whole-sphere L7/8/9 timing is running; live integration, marine redistribution and final gates remain outstanding.


Measured spherical GPU transport atL7/8/9, all conservation/positivity/convergence checks pass. Fixed shared atomic completion-read contention, batched GPU commands, and retained partial inner solves with per-basin completion. L9 warm median GPU6238.72→364.01ms, instrumented submission6781→7.5ms for256 scheduled steps. All12 nonlinear/material outputs match exactly;1000 forests and existing component checks pass. Full timing and rejected global-inner scheduling result recorded. Live integration/interactive pacing, marine physics, final feature suites and publication remain outstanding.


Ordinary GPU response gates preserve all12 exact nonlinear/material outputs and pass1000forest/6response/L7–9spherical checks. Level9 warmGPU350ms; final one-word gate saves8bytes. Typecheck/lintpass; raw hashes/timings recorded. Live GPU state/schedule integration remains next; no final completion claim.


Integrated GPU poses, prescribed plume strengths and shared physical-step clock into createPlateSim. Removed CPU rotation/evolving pulses and per-step max-crust readback/exchange-count decisions; fixed GPU source-view alias and partial uploads. Full hardware L8 before/source/clock runs each79pass/26fail/4info, all individual outcomes preserved (collision11/0, erosion7/0).40 source,20 rotation,16 clock,10 runtime/reset checks pass; actual movement/exchange/age under GPU clock passes L5/8/9, <=8bindings, volume error<=2.46e-7. Final river witness and L8 provenance pass. Full check tables/hashes recorded. Transitional CPU river acknowledgement, plate reactions/fracture, request clamps, physical unit/river migration, existing feature mismatches and final interactive/resolution/no-mistakes/publication gates remain open.


Skipped ineffective zero-valued global status atomics in isolated nonlinear GPU solver. All12 fixture arrays/material/controls identical,1000forests and sphericalL9 pass. Warm L9GPU~350→341.4ms, submit7.2ms; proof recorded, no live-river completion claim. Continuing physical-unit and GPU river integration.


Composed physical GPU river builders:6 end-to-end column/marker/metadata cases pass, solid inventory error<7e-10. Seven water-loaded basement cases plus existing12 rock/loading cases pass. Typecheck/focused lintpass; hashesrecorded. Still isolated, host convergence polling and live unit/marine migration remain pending.


GPU river stage controller replaces host convergence polling in the isolated composition. Six lifecycle/material fixtures, coupled clock barriers, all component checks and1000forests pass; zero-removal marker drift fixed. Ordinary flags cut matchedL7 scheduling651→127ms. Large spherical basin reveals pending nonlinear limits: L7converges2227ticks with5.35e-12inventoryerror; L8budget/L9line-search fail safely withunchangedinput. Rawfailedsystems,timings,CPUreferencesrecorded;8bindings,typechecklintpass. Notliveyet; numericalperformance,units/marineintegration and all finalfeature/interactivegatesremainopen.


Resolved large-basin GPU capacity failures by algebraically eliminating each cell loading before Newton, with paired branch/residual arithmetic. Original physical equations/tolerances unchanged; no smoothing needed. L7/8/9 mixed-cover spheres pass (138/230/369capacityticks), <=2.2e-12physicalinventoryerror;12fixtures,1000forests,6lifecycle andclockbarrierspass. Independentreference22updates largebasin/max7random. Fulloutputhashes and rejectednumericalexperimentsrecorded; typechecklintpass,8bindings. L9fixed1024tickGPU2.45s includesidlework; optimize/measureliveperformance next. Units/marine/GPUplateforces/fracture/finalfeaturegatesstillopen.


Live GPU river integration checkpoint: shared physical builder now owns river evolution and completion at integer-Myr GPU barriers; zero forcing skips exactly, failures preserve pending time, reset repeats. Normalized C/S/V and passive markers convert to physical solid/bulk quantities; loading and measurement units are consistent. Adapter/reference L5/8/9 and reset pass within 0.01 m; solid inventory error <7.1e-9. Provenance, weathering, snapshot, shared clock, lifecycle and 18 scheduler cases pass. Full hardware L8 is 73/32/4 versus 79/26/4 before: collision belt 6070 m and erosion width 2.64x regress; shelf/planet feature gaps remain. No target relaxed. Outer clock polling, CPU plate forces/mantle/rifting and frame pacing remain open. No completion or publication claim.

GPU torque equilibrium builder passes seven hardware fixtures against independent dense reference, including strong/rank-one coupling and48-plate network; maximum original residual9.85e-7 under unchanged1e-6gate. Paired tensor products fix reproduced cancellation stalls. Reset/idle deterministic,4640B solverstate,12.60msGPU fixed512iterations;typecheck/lintpass. Notliveyet:contactassembly,physicalcadence,forcepublication/mantle/fracture and finalfeature/pacinggatesremainopen.

Live GPU collision-contact observer passes five isolated64-bit/tensor/composed-solver fixtures and actual L8/9 motion/reset/provenance checks. All collision/erosion samples,metrics,checks remain bit-identical. Added90256B,no movement binding; medianL9movement1.0871→1.0875ms within timing spread. Typecheck/lintpass. Contact-derived GPU forcepublication/cadence,mantle/fracture,featurepreservation and finalinteractivegatesremainopen.

GPU force transaction and optional clock barrier pass7publication/closed-form fixtures,24scheduler cases,2actual reaction-clock compositions and5publicclock/reset preservationcases. Maxload/spinerror2.97e-7;incomplete/failingmotionuntouched,backlogretained,onepublicationpersequence.48-slotstate6980B,512fixedwarmbatches12.615msGPU;typecheck/lintpass. Notliveyet; forcecadence/stabilityadapter,mantle/fracture,fullfeature/performancegatesremainopen. Freshpre-forcefullL8suite running.


Shared triangle vertex precision correction eliminates spurious rigid-rotation divergence. Four direct L8/9 axial/oblique transport cases fail before and pass after; worst relative column error6.78e-4→4.18e-6 with unchanged2e-5gate. Existing uniform/mixed/converging inventory checks pass. Isolated fullL8 preserves73/32/4, all passing collision checks; optimized exact summation final full run73/32/4, allverdictsbit-identicaltofullsort. L9 median frozen move1.0878→1.1298ms, no buffers/passes. Typecheck/lintpass. GPU force integration still experimental; physical Couette contact candidate passes collision11/0L8, full/resolution pending; mantle/fracture/final pacing and existing feature gaps remain.


Live GPU force transaction now replaces CPU relaxation at every physical step. Shared spherical edges, finite Couette resistance and actual lithostatic pressure pass independent9pressure/6contact/7transaction fixtures and liveL8/9reset/provenance/freeplate checks. FullL8 preserves all prior passes,73/32/4→74/31/4; ten nonforce verdicts bit-identical. Collision11/0 atL8/9 and halfdt; level height/width/root differences13.73%/13.74%/2.18%. L9frozenmovement1.1379ms, notinteractivepacing. Planet peak worsens9980→32390m and remains open; rejected force variants/evidencehashes documented. GPU mantle/fracture, bounded scheduling, remaining physical targets, final suites and publication still required.


Isolated spherical-shell Stokes flow and GPU basal-flow projection pass hardware physical-equation, boundary/scaling and L8/9 quadrature checks. Degree-two prescribed buoyancy, constant viscosity and omitted feedback/thermal evolution are explicit. L9 projection1540B/threepasses,0.1836ms medianGPU; maxdiscreteerror1.87e-10rad/Myr,continuumerror0.3912%,exactreset/failurepreservation. Typecheck/lintpass; compiler/diagnostic failed variants recorded. Notliveyet; connect GPU mantle then replace CPU fracture and request polling, preserve physical scenarios and measure actual pacing.


Live GPU mantle integration candidate passes15compositionchecks atL8/9: independent angularerror<=3.0e-10rad/Myr, exactreset, changedforcing, disabledgates, hostuploadprotection, failedprojectionmotion/backlogpreservation. Added1576B,<=8bindings,typecheck/lintpass. FullL8 preserves elevenisolatedverdicts includingcollision11/0, butplanetdrownedmarginsregress21.6→12.0%; total74/31/4→73/32/4. Explicitlyunacceptedcandidatependingmarginpreservation andphysicalfracture/schedulingmigration;rawhashesrecorded. Continuingstress-basedfracturemodel, no finalpublicationclaim.


Isolated physical stress/rheology builders: plate-average traction moment and tangent principal stress pass analytic strips, covariance, reset/failure and sphericalL8/9;4996B,0.2104/0.6455msGPU. RegularizedDrucker-Prager strain lawpasses240independentRK4/scaling/subdivision/dissipationcases. Fixedsmall-incrementworkloss withdirectincrements+compensatedhistory;workerror52.48%→2.59e-6 withunchangedgates. Typecheck/lintpass,evidencehashescommitted. Notlive:completeforceassembly,thermal/mechanicalparameters,spatialfracture/deformation/ownershipsplit stillpending;planetmarginregression andallfinalgatesremainopen.


Isolatedpoint-forcemomentobserverpasses5wide-atomic/dipole/scaling/reset/failure/sharedrangefixtures;balancedpullssurvivenettorquecancellation.3460B,1.09e-7relativeerror,0.0497msGPUper257pointsyntheticcycle. Typecheck/lintpass;notliveyet. Beforefractureloadintegration,testingconsistentnormalpressuretractionacrossallplateedgesandreferencegauge;currentcontinental-only/clampedpressureomitsloadsneededbycompletevirialstress. Collision/fullpreservationremainsmandatory.


Corrected actual-face pressure torque and quantized shared vertex potentials: constant pressure closes exactly on irregular L8/9 plates, existing six force and two L9 freeplate fixtures pass. Full L8 retains73/32/4; planet peak26.75→19.11km still fails. L9 collision6004m/halfdt6041m now exceeds unchanged6000m gate; explicitly open regression, not accepted final. Warm L9move1.2954→1.2838ms within spread. Rejected all-ocean pressure extension (inconsistent implicit thermal basement); retained law is reduced continental contact. Corrects previous exploratory note about treating that extension as necessary. Typecheck/lint and raw evidence recorded. GPU split transaction under implementation; remaining physics/pacing/final gates open.


GPU ownership transaction passes13 lifecycle/conservation/failure groups atL8/9. Exact unchangedrock/coordinates/metadata and inheritedmotion; noimpulse/noise/readbackdecisions.64B;L9fullsplitplusfixturerestore0.3706msGPU. Typecheck/lintpass,evidencehashesrecorded. Notlive: physicalselector/deformation integration and remainingphysics/pacinggates open. Checking shape-dependent basal resistance before using complete tractions for deformation.


Live shape-dependent basal resistance now uses finite-cell spherical moments and full3x3GPUtorquebalance.14torque/7geometry groups and15liveL8/9compositionchecks pass; <=8bindings, residual1e-6unchanged, motionerror<9e-10rad/Myr. FullL8preserves73/32/4;collision11/0L8/9andhalfdt, restoringpreviousheightregression(5957/5989m). Planetpeak15.51km anddrownedmargins12.6% stillfail. +6912B;isolatedL9tensorprojection0.6036ms. Fullscenarioelapsed131.2→201.8s, largely3453→6304planetsteps underglobalangularCFLbound; performanceworkexplicitlyopen. Quarterdtwitnesspending; physicalfracture/deformation,CPUbridgeremoval,framepacingandfinalgatesstillrequired.


GPU occupied-surface speed bound adds80B; eleven L8/9 fixture groups pass independent geometry/speed, lifecycle, failure and actual positive conservative movement (error<4.86e-9). Compact-plate .1Myr now9/17steps versus49/97. FullL8 retains73/32/4; L9collision11/0 at5956.77m. Planetsteps6304→5042/fullruntime201.78→195.94s, but peak15510→35250m worsens and remains open. L9 bound-cycle median.0878ms slow/.0941ms fast; large between-run timing variation recorded, no interactive pacing claim. L9quarter-dt collision witness also11/0. Public request endpoint can omit the final integer-Myr river due float truncation/runner tolerance; correcting that is next. Physical fracture, readback-free scheduling, feature targets and final validation remain open.

Compensated GPU requests now retain absolute endpoints and freeze each started interval so requests submitted during unfinished exchanges cannot skip motion or lose river events. Reproduced old endpoint failures and six rejected in-flight candidate cases. Final44 scheduler cases and8 public-clock groups atL8/9 pass, including reset after submitted work. FullL8 preserves73/32/4 with exact endpoints/rivers; collision11/0 both levels. Final full280.35s versus195.94s prior; controller-only relative.02754→.03087ms/absolute.02380→.02808ms per batch; performance remains open. Added32B/no per-step pass; typecheck/lint pass and all raw hashes recorded. Physical feature failures, GPU fracture, bounded interactive scheduling and final validation remain outstanding.

Isolated curved-membrane velocity/strain builder passes5 independent GPU groups over593 samples, including geodesic finite differences, null modes, rotations and spherical modal Gram integrals. Strainerror2.25e-7, powererror2.85e-6;128evaluations median.42368msGPU, not live/L9 performance. No live pass/storage change; typecheck/lint pass, model limitations and hashes recorded. Reduced spherical basis is groundwork only: coupled force balance, conservative deformation/localization and physical fracture remain open.

Bounded public submit/observe API retains all requested time with no submission readback, one-to-eight fixed GPU batches and no added pass/storage. Nine lifecycle groups plus8 existing public-clock groups passL8/9. Nonzero river/mantle/force composition reproduces every material value/spin/counter exactly; soliderror<5.1e-9, L9worstGPUbatch4.365ms across2048 fixed ticks includingidle. FullL8 all checks/values/targets identical73/32/4, L9collision11/0; full207.47s versus280.35s prior is run variation, not speedup claim. Typecheck/lintpass, evidence hashes recorded. Both interactive scenes still use completion/CPU fracture bridge; GPUphysicalfracture and actual final rendered pacing remain open.

Shared per-world shader geometry preserves every all-slot center/canonical/neighbor result atL3/8/9, no new pass/buffer/binding. L9movement shader419266→330053chars; first-submit CPU median2958.3→1380.1ms across3freshpages, full GPU completion variable5.19–8.26s; not rendered pacing. Pressure closure exactlyzero, all9 bounded lifecycle groups and active river/force composition pass. FullL8 all check values/targets identical73/32/4, L9collision11/0. Reproduced stale single-float CFL fixture failures before extraction; final explicit absolute endpoint and exact paired pending checks pass11groupsL8/9. Movement fixture now10Myr/10rivers, positivity/uniformity/inventory pass. Typecheck/lint and raw hashes recorded. Physical GPUfracture, feature targets and final interactive validation remain open.

Isolated finite-cell membrane energy products pass200 GPU cases against independent80-point cap quadrature: basal3.90e-7/membrane2.49e-7 normalizederror, positive self energies, exactrepeat. Factored coupled weak mode atL9 retains6.06e-12 with2.39e-8relative error, no damping floor. Eight-pass200-sample fixture costs19.08–30.37ms per128 evaluations; not live assembly/frame cost. No live pass/storage; typecheck/lintpass and equations/hashes recorded. Next mechanics work is coupled force assembly/solve and conservative deformation/localization before physical fracture can replace the CPU bridge. Feature targets and final rendered pacing/validation remain open.

Isolated signed64 fixed-point/paired publication passes22 independent BigInt GPU cases: exact words, invalid-input exclusion, rounding boundaries, carries/cancellation and repeat; decoded error0. Synthetic32cycles median1.49504msGPU, <=2bindings, no live pass/storage change. Independent L9 one-cell matrix witness shows float32 soft-mode stiffness8.09times too large; paired entries preserve it. Typecheck/lint pass, hashes recorded. Coupled force matrix/solve, conservative deformation/localization/fracture and all physical/pacing/final gates remain open.

Coupled8-mode GPU equilibrium passes19 analytic/manufactured/finite-cap/lifecycle groups, original14torque and22accumulator checks retained. Paired block LDL/PCG, internal1e-10 and independent1e-6 original-residual/correction gates,4096iteration failure limit. Strong-contact amplitude error0.2423%→3.76e-11;L9 onecell error9.88e-7.48plates/384modes converge87iterations, two128tick solves52.41–53.45msGPU, worstbatch.893ms;40,384Bscratch,<=3bindings. Rejected shader-loop/symmetry/stopping variants documented;typecheck/lintpass. No live force integration: matrix/load assembly, deformation/localization/rupture, feature targets and final interactive pacing remain open.


Bounded finite-cell GPU matrix projection passes seven L8/9 fixture groups and full-grid L7/8/9 independent moment checks, error<9.61e-8. Direct GPU projection-to-equilibrium composition passes prescribed mantle drive, amplitude error<6.96e-7 and power error<8.06e-8. Leading unused-slot regression fixed; old200cap checks retained. L9 monolithic26.22ms becomes33 batches, worst1.72ms but total35–40ms; exact matrix equality, partial/reset/idle/failure preservation.77,004B,<=2 projection bindings, no live pass/storage. Typecheck/lintpass; equations, rejected variants and evidence hashes recorded. Boundary forces, conservative deformation/localization/rupture, physical73/32/4 failures and final interactive pacing remain open.


Finite-edge GPU contact/pressure builder passes171 quadrature/weak-slip cases and8 assembly/lifecycle/unequal-area coupled-solve groups at3/48 allocated plate slots. Assembly error<1.33e-7, solution error<2.51e-7; exact action-reaction and closed constant-pressure torque. Unit-vector refinement fixes2.909e-6 weak-slip error; rejected angle-series experiment retained.48-slot storage913,072B, two bindings;257-edge worst batch.08704ms, not live L9 cost. Projection/equilibrium preservation, typecheck/lint pass. Internal pressure virtual work and thermal consistency remain necessary before deformation integration; conservative transport/localization/rupture, physical73/32/4 and final rendered pacing remain open.


GPU compact edge list and actual-face force composition pass9 groups atL3/8/9, exact3,145,728 L9 edges and6,171 irregular boundaries. Direct list-to-force assembly has <5.01e-7 contact error, exact constant-pressure torque closure and repeat-identical matrices. Upstream/overflow/empty guards pass; original8 boundary/equilibrium groups retained. L9 list12,582,924B;25 active batches plus list/count cost2.957–2.964msGPU, largest active batch.124928ms. Count launch2.2→.183ms viaGPU indirect length; +16B dynamic/+4B static, no new assemblerpass. Typecheck/lintpass;raw hashes/rejected type-cache shader recorded. No live consumer changed. Complete internal pressure/thermal GPE, deformation/localization/rupture, physical73/32/4 and final interactive pacing remain open.

Isolated GPU internal pressure virtual work passes15 quadrature/lifecycle groups at3/48slots and4 full-sphere groups atL7/8/9. Reference invariance failure grows to0.777% atL9 before correction; compensated differences plusGPU common reference now preserve every shifted result exactly. Rigid torque closes exactly; continuum error7.029e-5/1.761e-5/4.438e-6. Larger bounded batches/workgroup sums reduceL9~128.5ms to~71ms; final samples98.10/71.43/71.01ms include a slow first run. Rejected extra-pass393216Bgeometry cache documented.6180B48-slotstate,<=4 actual-grid bindings; boundary/projection preservation andtypecheck/lintpass. No live consumer changed. Thermal GPE, complete contact/deformation/localization/rupture,73/32/4 feature failures andfinal interactive pacing remain open.

Optional normal viscous boundary resistance passes171 quadrature/weak-mode cases,8 normal-only/combined coupled-solve groups at3/48slots, and9 actual-grid groupsL3/8/9. Derived incompressible thin-strip coefficient4etaH/w; notcohesion/fracture. Noaddedpass/storage; normalmatrixerror<6.18e-8, solutionerror<3.41e-7, exactpressureclosure/repeats. FinalL9list+25activebatches3.104msGPU,maxbatch.12288ms; all tangential preservation, typecheck/lintpass. Isolated only: livecolumnGPE, deformation/localization/rupture,73/32/4physicalgaps andfinalinteractivepacingremainopen.


GPU coupled membrane force transaction passes8dispatch-gate groups,19 lifecycle/equilibrium groups at3and48occupiedslots, and5 actual-grid groupsL7/8/9. Complete-only publication, paired area scaling, partial/reset/failure/pendingsequence/uintwrap verified; independentunscaledsolutionerror<2.08e-10, continuumerrors1.43e-5/3.55e-6/2.92e-6. Extreme48platecontactneeded1480iterations; initial512tick fixture/cascadedinvalidsource failuresretained. HybridgatingreducesearlyL9fixed512batch513→248ms; later fullyoccupiedfinal742–812ms,max11.7–18.0ms, substantialGPUutilizationoutsideourcompletedtabprecludesfinalperformanceclaim.2222604B48slotsplusseparatesources,<=6bindings;19balance/7projection/8boundary/15pressurepreservation,typecheck/lintpass. Stillisolated:consistentthermalGPE,materialdeformation/localization/rupture,73/32/4physicalgapsandfinalrenderedpacingremainopen.


Membrane material-motion geometry passes88independentGPUtrajectory/continuity/flux/area/subdivision/scaling/weak/invalidgroups. Normalizedlinearflow8thordermapvalidonly||dtA||F<=.25; pairedoutwardfluxwithcanonicalendpointsfixes4lowwordreversalfailures. Maxtrajectory9.98e-8,area4.85e-7,flux4.26e-8,weakfluxexact; typecheck/lintpass. Twofixturebindings,no livepass/storage;128evaluations7.24/18.74/8.82mscontendeddiagnosticcosts. Nextadaptermustreplaceexistingdeformationinconservativetransport andrespectGPUCFL withoutdoublecountingJacobianthinning. LiveGPE/localization/rupture,73/32/4featuregapsandfinalpacingremainopen.


Optional GPU membrane pose/material adapter and interval bound pass12pose,
12bound groups L3/L8/L9, and5full-mover groups L5/L8/L9 includingtwo-plate
sharpcontacts/provenance/invalidwhole-step exclusion. Coupled density error
2.813e-5→1.294e-5 L8→L9; sharp L9rock/tracer errors<2e-10.6988Boptionalstate,
8moverbindings; GPUboundsfromactualdualperimeter andall8rates. FulllegacyL8
allvalues/checksexact73/32/4;L9collision11/0;88motionpreserved. Sharedfacecode
770473→327171chars; pairedmedianfirstCPU721.5→444ms, warmGPU39.55/39.82ms
pereightmoves, noGPU speedupclaim. Invalidinitialtimestampzerosretainedand
corrected. FinalL9bound1.014msGPUonce/19–22msper128warmcalls;contendedcosts,
notrenderedpacing. Typecheck/lintpass;equations/rawhashes/sourcebundlesrecorded.
Stillisolatedfromliveforce/deformation/fracture:thermalGPE,localization/rupture,
32physicalmismatches,actualinteractivepacingandfinalvalidationremainopen.


Isolated plate-cooling buoyancy/first-depth moments pass58GPUchecks against
independenttemperature-image/erfc quadrature, maxrelativeerror8.94e-7, no
livepass/storage/rulechange. Accuracy-controlledhalfspace/16mode/steadyevaluation,
units/weakages/invalid/repeatcovered.1792Bfixture,two bindings,128evaluations
5.62–6.10msGPUcontended(notL9grid);typecheck/lintpass,equations/rawhashesrecorded.
Livecommonthermalcolumn/GPEandimplicitbasalt/continentalgeothermsemanticsstill
needselection;physicalrupture,32featuremismatchesandfinalpacinggatesremainopen.


Full optionalmembranevelocity nowreachessubduction/docking/gapopening;
previousrigid-onlyreads missedpuredeformationevents.20equivalence/witness/repeat
GPUgroupspass(max8.94e-8);L9five materialgroupsallvaluesidentical,L8ridge/
collision/transformallchecksvaluespreserved. Noaddedpass/storage/binding;
shader327171→336655chars. Timingvariation andinitialwrongtransversewitness
retained;typecheck/lintpass. Thisonlyfixeskinematicplumbing:legacyresponse
heuristicsstillrequirephysicalreview.LiveGPE/fracture,32physicalmismatches
andfinalrenderedpacingremainopen.


Closed GPU continental pressure/equilibrium/material feedback passes four groups at L5/L8/L9: 10 Myr exact, decay rate within1.54% of continuum, rock error<=2.73e-9, temporal refinement2.043/2.003/2.127. Weak .1km fixture exposed cancellation/precision in its convergence assertion; retained failures and final1km perturbation are documented without changing feature thresholds. L8/L9 amplitude agreement3.765e-5. L9 optional19,015,064B, warm197–441ms GPU for a whole512-batch solve+move, so no pacing claim. Fixture-only integration checkpoint; live thermal consistency/localization/rupture,32 physical mismatches and final rendered performance remain open.


Consistent four-layer isostatic column now computes elevation and horizontal pressure from identical supplied density moments/common reference.161 GPU checks pass against direct density integration/bisection, maxscalederror6.16e-8, weakpressure2.99e-8, depthgauge1.46e-11. Coupled continental feedback uses it and all six groups pass L5/L8/L9, including invalidpressure no-publication/reset recovery. No live density/geotherm/mixture choice or new livepass/storage; wholeL9solve+move201–203ms stillnotrenderedpacing. Typecheck/lintpass, exactartifactsrecorded. Physicalthermalstate/rupture/featureandfinalperformancegatesremainopen.


Pressure assembly now shares face geometry/source across all8 modes and batches65,536faces. Paired forward/reverse L9 medians71.185→10.882ms GPU pressure and189.289→75.046ms warm closed-feedback, with exact unchangedcasevalues; largest feedbackgroup3.468→3.486ms. No newbuffer/binding; workgroup scratch384→3072B. All171+171edge/eightcontact/15pressure(3and48slots)/19lifecycle/fiveL9force/fourL7–9pressure/sixL5,8,9feedbackchecks pass. Partialfixture expanded8193→65537 toretain its unchanged multi-batch assertion. Typecheck/lintpass and66-artifactmanifestrecorded. This isisolatedcomputeimprovement,notfinalrenderedpacing; livephysicsintegrationandfeaturegatesstillopen.


Local constant-strain triangular membrane element passes128 hardware checks against independent Cartesian projection/barycentric gradients; actionerror8.59e-6, work1.80e-5, rigidpower3.92e-10. No artificial viscosity/strain/area floors; degenerate/invalidinputsreject.20kBfixture/.67–.69ms GPU per128evaluations; no livechanges. This begins spatialdeformationbeyond eightglobalmodes, not a completedfieldsolve/rupture. Globalassembly/loadcoupling/physicalyielding/transportandfinalfeature/renderedgatesremainopen.


Local spherical triangle mesh and viscous operator are verified: topology L0/L3/L8/L9, nine work/symmetry/continuum/rigid/invalid-input groups L3/L8/L9. L9 analytic energy error1.039e-5; mesh67.24MB, operator16.81MB, three passes, five bindings. Setup~.224ms GPU; final16 applies11.39–13.33ms with contention. Evidence and limitations recorded. No live mechanics change; local solve/pressure/transport, thermal state, physical yielding/rupture and full feature/pacing completion remain open.


Corrected an isolated feedback-fixture SI normalization bug: projection expects2*etaH while the fixture suppliedetaH and reused it in its analytic reference. Current independent physical-work reference giveslambda.005247034/Myr ateta1e23Pa s. SixgroupsL5/8/9 retain all limits and pass; old results are explicitly relabelled as5e22Pa s. Live mechanics and feature targets remain untouched/open.


Local pressure/basal/volume coupling verified:112 element groups,7 pressure groups and12 membrane/basal groupsL3/8/9. Independent continuum/gauge/work/invalid checks pass. Canonical paired flux accumulation fixes near-rigid conservation failures without weakening checks; adding basal action after internal-force summation improves linearity. Facet rigid local inflow still exists (documented), so this is not live transport. All feature/local-solve/thermal/rupture/interactive gates remain open.


Paired element/reduction arithmetic verified:138 paired element groups (including sub-ulp corrections and low-word validity),128 original groups numerically identical, exact-superaccumulator reductions through1,050,625slots. Force/work equality reaches1.3e-13. Experimental paired sphere operator has a strict tiny-correction failure atL8/9; still uncommitted and under investigation. No feature/live completion claim.


Experimental GPU local tangent equilibrium passes11 groupsL3/8/9, plus4multilevel algebra groups and original128/138 element values unchanged. Additive inverse reducesL9 iterations2000/1895→91/88; independentpressureerror6.974e-6, manufactured9.64e-14, worstfreshforce4.67e-10. Optional157145836B+fine67MBmesh; finalactiveGPU572/404ms vsunpreconditioned25188/23379ms, largeunpairedcontentionvariation, nofinalpacingclaim. Hybrid49passes, force-onlyaction unchanged. Reciprocity4.29e-16, additiveenergy1.01e-13; CPU/GPUreciprocalobserverfailure correctedusingactualstoredcoefficient withoutchanginglimits. Strictfullfield1e-8perturbationstillfailsL8/9 andretained. Typecheck/lintpass,45artifactmanifest+202frozenmatching sources. No liveintegration/physicaltargets changed;73/32/4gaps, thermal/materialcompatibility/yielding/rupture andfinalinteractiveperformance remainopen.


GPU sparse local stiffness cache passes12groupsL3/8/9 and11cachedCGgroups, with original128/138element and pre-cache solvervalues preserved after sharedstrainextraction. L9cachedactionerror<=3.703e-9; finalforceverificationalwaysusesoriginaloperator (<4.852e-10). One128MiB-compatiblematrixbinding125878296B; optionalcache188891240B, fullcachedsolver362847088B. GPUphase5 assembles192boundedbatches before91/88CGiterations, nohostreadbackdecisions. Finalwholeactive428/280ms inclassembly, max3.805ms/tick; standalonewarmassembly37.81ms,max.361ms/batch. PairedpressureCG386/391→211/229ms excludingassembly; variablecontention/coldcompilecostexplicit. Atomic-aliasandTSLbranch-hoist failuresretainedandfixed. Typecheck/lintpass,207frozensourcesmatching. Stillnotlive/complete:strict tinyprobe, rigidmaterialcompatibility,thermal/yield/rupture,73/32/4featuregaps andrenderedL9pacingopen.


Local conservative material builders pass6flux/10transportgroupsL3/8/9. Canonical pairededgeflux retains pressure-workadjoint; separateexactrigiddivergence preservesuniformcolumns. GPUpositivityinterval, pairedcolumns, wholepublicationgate/clock; noinventoryrescale. L9longrunfloatmassfailure1.358e-5→8.835e-14 withsame2e-6limit; unequalareaerror1.079e-12. Smoothrotationerrors.0667/.002627/.001414. L9flux58.835MB/transport33.620MB;1024steps983.6msGPU,max2.805ms;8rebuilds64–69ms final, contentionexplicit. Typecheck/lintpass,211matchingfrozensources/26artifacts. Stillisolated:livecontact/thermal/yield/rupture,strictoperatorwitness,73/32/4featuregaps andactualrenderedpacingremainopen.


Local physicalpressure/equilibrium/materialfeedback passes6groupsL5/8/9 withunchangedlimits. L9rateerror1.003%,mass6.24e-14,time10Myr,temporalratio2.01042,L8/9amplitudeagreement1.515e-6. OptionalGPUbinaryloadnormalization32B/fiveinitpasses passes14groupsL3/8/9,extends1e-25..1e30loadrange,restoresunits/rejectsoverflow;11defaultgroups andpreviouscasevaluespreserved. RawphysicalL9alsopasses(nofalseclaimofnecessaryfix). Coupledloadstagingfixes10bindingexpression;invalidconstantWGSLfailure retained. L9allstorage593985kB,512tickGPU483–879ms,warmCPU25–27ms,cold3036ms;notrenderedpacing. Typecheck/lintpass,212matchingfrozensources/16artifactmanifest. Stillopenlivecontact/thermal/yield/rupture,strictoperatorwitness,73/32/4featuresandfinalinteractiveperformance.


## Cooling layer integral checkpoint

Optional depth in the shared GPU cooling helper passes407 independent image-temperature quadrature checks at the unchanged3e-6 relative limit, worst1.007e-6. All58 original full-column case values remain exactly identical. Two bindings,12,960B for405 samples;128 evaluations5.367/5.363/5.375ms GPU on RTX4090/Chrome158. No live pass/state changes. Source map matches212 files; typecheck/lint pass. Evidence thermal-layer-artifacts.json SHAe735ea4857bcfb7dc676e2d3cc4becbe1f83faba84942202e3a32182eb6226df. Fresh unchanged ridge run repeats2960m crest and5pass/2fail. Live common thermal/composition references and evolution, physical localization/rupture,32feature failures and final interactive pacing remain open; no completion claim.


## GPU coefficient reuse checkpoint

Optional coefficientRevision reuses completed local stiffness/multilevel diagonals; GPU invalidates/rebuilds changed versions and rejects mid-transaction revision changes before publication. Adds16B/two initialization gates/no iteration pass. All21groupsL3/8/9;original14normalized and11defaultcases exact. Six closed-feedbackgroupsL5/8/9 reproduce every earlier value except assembly count. L9fixed512ticks338.287mscold/310.985reused,pressure304.438ms;still91/88iterations. Coupled678.790/322.692/323.038ms GPU;firstgroup60.295ms,warmmax4.886ms;notrenderedpacing. Fullstorage593984724B,8bindings. Typecheck/lintpass;212sourcesmatch. Evidencecoefficient-reuse-artifacts.json SHAba825e405275efc42dd3648066dc2e6f11180f1c0b8ec902aaba4649ff7dc69e. Livefeatures73/32/4,thermal/rupture integration, CPUfracturebridge andfinalinteractivepacingremainopen.


## Initial velocity checkpoint

GPU optional initialVelocity uses original-operator residual, full new-load denominator and physical scaling. Immediate completion requires1e-10; continuing CG retains1e-10/1e-6 solve/publication limits.30groupsL3/8/9pass;11default+21revisiongroupsL3/9exact. Six coupledphysicalgroupsL5/8/9pass;L9finaliterations88→76/73/71,amplitudediff<=1.950e-12,mass<=3.820e-14,refinement2.010418. Previousvelocityonevec4/nodeplusseparategatedstorekeeps8bindings;total610794724B. WarmGPU734/718/318msfixed512ticks,earlier628/286/650ms:contentionprecludesrobusttimingclaim. ColdCPU3427ms;notinteractivepacing. RetainedWGSLvoid/bindingandunpairedfixturefailures;finalinitialshortcutstrengthenedto1e-10.27artifactmanifest63b8747043670bb23bfdf8a35cdafd572782d20863fceb28924af26389b77578;212sourcesmatch;typecheck/lintpass. Live73/32/4andthermal/rupture/pacinggatesremainopen.

## Known-elevation reference checkpoint

Optional referenceElevationKm sets common sea-level mass datum from a physical reference column.506 independent density integration checks pass, max6.159e-8;400/800km compensation agreement2.281e-11.161 defaultcases and159 explicit-zero originalinputs exact; sixcoupledgroupsL5/8/9 preserveallphysicalvalues/iterations. No livepass/state change.503inputs48,288B/two bindings;128evaluations4.575/4.527/4.519msGPU,notfull-grid/pacing. Typecheck/lintpass,212frozensources;7artifactmanifest6274dee5c469f5639c9c944406a2377f81fab8b9bd44ec88e577f92487a0c643. Live73/32/4,thermalhistory/localmechanics/rupture andfinalinteractivepacingremainopen.

## Column heat conduction checkpoint

Paired GPU finite-volume backward-Euler conduction, heterogeneous layers and temperature/flux boundaries; positive Schur complement plus one residual correction.344 groups each1/24/48cells pass; compensated heat error<=3.255e-10 at2e-9, stored-temperature error<=1.516e-6 at2e-6. Four eigenmode groups each12/24/48cells show first-order time ratios1.988/1.994 and second-order space3.993/3.998. L8/L9 atlas-capacity all-column audits pass, L9 state201720032B/two100860000B temperature bindings plusdiagnostics. RepeatedL9GPU11.58–11.60ms,first206.18ms;CPUfirst51.8ms,warm0–.1ms. Cold/warmvariationnotfullyattributed,notrenderedpacing.215frozensources,typecheck/lintpass,55artifactmanifestdb4a6999e3e11c3b4af9786404aa8261b04efd51905022043aec20ce07f05161. Retainedfailedobserver/stiffsolveprototypes. Isolatedconductiononly; thermaladvection/materialmotion/reference/melt andlivephysics/rupture/73-32-4features/finalpacingremainopen.
