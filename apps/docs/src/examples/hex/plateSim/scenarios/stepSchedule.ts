import { Fn, If, float, select, storage, uint, uniform } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createStepSchedule } from "../systems/stepSchedule";
import { createWorld } from "../world";

export async function checkStepSchedule(renderer: WebGPURenderer) {
  const fixtures = [
    {
      name: "relative request extends an in-flight absolute endpoint",
      request: 0.125,
      absolute: true,
      laterRequests: [{ batch: 1, value: 0.125, absolute: false }],
      maxStep: 0.3,
      fixedExchanges: 9,
      batches: 32,
      expectedTime: 0.25,
      expectedPending: 0,
      expectedRivers: 0,
      expectedSteps: 2,
      precision: 1e-14,
    },
    {
      name: "relative request during final-step exchanges requires another motion",
      request: 0.125,
      laterRequests: [{ batch: 1, value: 0.125, absolute: false }],
      maxStep: 0.3,
      fixedExchanges: 9,
      batches: 32,
      expectedTime: 0.25,
      expectedPending: 0,
      expectedRivers: 0,
      expectedSteps: 2,
      precision: 1e-14,
    },
    {
      name: "absolute request during final-step exchanges cannot skip motion",
      request: 0.125,
      laterRequests: [{ batch: 1, value: 0.5, absolute: true }],
      maxStep: 0.3,
      fixedExchanges: 9,
      batches: 32,
      expectedTime: 0.5,
      expectedPending: 0,
      expectedRivers: 0,
      expectedSteps: 3,
      precision: 1e-14,
    },
    {
      name: "extending an in-flight river endpoint preserves both barriers",
      request: 1,
      laterRequests: [{ batch: 1, value: 2, absolute: true }],
      maxStep: 1,
      fixedExchanges: 9,
      batches: 32,
      expectedTime: 2,
      expectedPending: 0,
      expectedRivers: 2,
      expectedSteps: 2,
      precision: 1e-14,
    },
    {
      name: "earlier absolute request preserves unfinished later work",
      request: 2.5,
      subsequentTarget: 0.5,
      maxStep: 0.3,
      batches: 200,
      expectedTime: 2.5,
      expectedPending: 0,
      expectedRivers: 2,
      precision: 1e-14,
    },
    {
      name: "later absolute request extends unfinished work exactly once",
      request: 2.5,
      subsequentTarget: 4.25,
      maxStep: 0.3,
      batches: 200,
      expectedTime: 4.25,
      expectedPending: 0,
      expectedRivers: 4,
      precision: 1e-14,
    },
    {
      name: "request just below river stays below it",
      request: 1,
      requestLow: -(2 ** -30),
      maxStep: 0.3,
      batches: 100,
      expectedTime: 1 - 2 ** -30,
      expectedPending: 0,
      expectedRivers: 0,
      precision: 1e-14,
    },
    {
      name: "request just above river retains the remainder",
      request: 1,
      requestLow: 2 ** -30,
      maxStep: 0.3,
      batches: 100,
      expectedTime: 1 + 2 ** -30,
      expectedPending: 0,
      expectedRivers: 1,
      precision: 1e-14,
    },
    {
      name: "tiny first step preserves the exact requested river endpoint",
      request: 1,
      maxStep: 0.3,
      firstStep: 2 ** -30,
      batches: 100,
      expectedTime: 1,
      expectedPending: 0,
      expectedRivers: 1,
      precision: 1e-14,
    },
    {
      name: "tiny first step preserves a nonbinary requested endpoint",
      request: Math.fround(0.7),
      maxStep: 0.3,
      firstStep: 2 ** -30,
      batches: 100,
      expectedTime: Math.fround(0.7),
      expectedPending: 0,
      expectedRivers: 0,
      precision: 1e-14,
    },
    {
      name: "reaction barrier precedes each next movement and river",
      request: 2.5,
      maxStep: 0.25,
      batches: 200,
      expectedTime: 2.5,
      expectedPending: 0,
      expectedRivers: 2,
      reactions: true,
      expectedReactions: 10,
    },
    {
      name: "unfinished reaction retains pending physical time",
      request: 2.5,
      maxStep: 0.25,
      batches: 32,
      expectedTime: 0.25,
      expectedPending: 2.25,
      expectedRivers: 0,
      reactions: true,
      stalledReaction: true,
      expectedReactions: 0,
      expectedPhase: 6,
    },
    {
      name: "failed reaction stops before another movement or river",
      request: 2.5,
      maxStep: 0.25,
      batches: 32,
      expectedTime: 0.25,
      expectedPending: 2.25,
      expectedRivers: 0,
      reactions: true,
      failedReaction: true,
      expectedReactions: 0,
      expectedPhase: 5,
      expectedError: 4,
    },
    {
      name: "idle batches do no physics",
      request: 0,
      maxStep: 0.3,
      batches: 16,
      expectedTime: 0,
      expectedPending: 0,
      expectedRivers: 0,
    },
    {
      name: "odd exchanges and exact river boundaries",
      request: 2.5,
      maxStep: 0.3,
      batches: 100,
      expectedTime: 2.5,
      expectedPending: 0,
      expectedRivers: 2,
    },
    {
      name: "backlog survives a bounded batch",
      request: 2.5,
      maxStep: 0.3,
      batches: 1,
      expectedTime: Math.fround(0.3),
      expectedPending: 2.5 - Math.fround(0.3),
      expectedRivers: 0,
    },
    {
      name: "river work blocks further advancement",
      request: 2.5,
      maxStep: 0.25,
      batches: 8,
      expectedTime: 1,
      expectedPending: 1.5,
      expectedRivers: 0,
      expectedPhase: 4,
    },
    {
      name: "failed river stops without acknowledging or losing backlog",
      request: 2.5,
      maxStep: 0.25,
      batches: 32,
      expectedTime: 1,
      expectedPending: 1.5,
      expectedRivers: 0,
      expectedPhase: 5,
      expectedError: 3,
      failedRiver: true,
    },
    {
      name: "small increments at a large elapsed time",
      request: 0.002,
      maxStep: 0.0001,
      batches: 100,
      initialTime: 1000000.125,
      expectedTime: 1000000.125 + Math.fround(0.002),
      expectedPending: 0,
      expectedRivers: 0,
    },
    {
      name: "invalid step stops without discarding backlog",
      request: 1,
      maxStep: 0,
      batches: 4,
      expectedTime: 0,
      expectedPending: 1,
      expectedRivers: 0,
      expectedError: 1,
    },
    {
      name: "unrepresentable count stops without aging",
      request: 1,
      maxStep: 0.25,
      batches: 4,
      expectedTime: 0,
      expectedPending: 1,
      expectedRivers: 0,
      expectedError: 2,
      invalidCount: true,
    },
  ];
  fixtures.push({
    name: "requests arriving during unfinished GPU work",
    request: 0.75,
    maxStep: 0.25,
    batches: 100,
    expectedTime: 2.25,
    expectedPending: 0,
    expectedRivers: 2,
  });
  const results = [];
  for (const shared of [false, true])
    for (const fixture of fixtures) {
      // Counts: rotation/move/first/second/age, parity violations, current parity,
      // river work ticks/completions, synthetic post-movement maximum, river done.
      const attribute = new StorageBufferAttribute(new Uint32Array(16), 1);
      const counts = storage(attribute, "uint", 16);
      const world = shared ? createWorld(1, {}, true, true) : undefined;
      if (world) {
        world.plates.data.fill(0.875);
        world.hotspots.data.fill(0.25);
        world.provenance!.data.fill(0.625);
      }
      const before = world ? new Float32Array(world.plates.attribute.array).slice() : undefined;
      const changingRequest = uniform(fixture.request),
        changingAbsolute = uniform(fixture.absolute ?? false);
      const schedule = createStepSchedule({
        state: world?.clock,
        requestedYears: fixture.laterRequests
          ? changingRequest
          : fixture.subsequentTarget === undefined
            ? float(fixture.request)
            : select(
                counts.element(1).greaterThan(0),
                float(fixture.subsequentTarget),
                float(fixture.request),
              ),
        requestedYearsLow: float(fixture.requestLow ?? 0),
        requestedAbsolute: fixture.laterRequests
          ? changingAbsolute
          : fixture.subsequentTarget === undefined
            ? undefined
            : counts.element(1).greaterThan(0),
        maximumStepYears:
          fixture.firstStep === undefined
            ? float(fixture.maxStep)
            : select(counts.element(1).equal(0), float(fixture.firstStep), float(fixture.maxStep)),
        initialTime: fixture.initialTime,
        requiredExchanges: () =>
          fixture.invalidCount
            ? float(1e30)
            : fixture.fixedExchanges
              ? float(fixture.fixedExchanges)
              : counts.element(9).toFloat(),
        clearMaximumCrust: () => counts.element(9).assign(uint(0)),
        riverDone: counts.element(10).equal(uint(1)),
        riverFailed: float(fixture.failedRiver ? 1 : 0).greaterThan(0),
        reaction: fixture.reactions
          ? {
              required: float(1).greaterThan(0),
              complete: counts.element(13).equal(1),
              failed: float(fixture.failedReaction ? 1 : 0).greaterThan(0),
            }
          : undefined,
        workgroups: { rotation: 1, move: 1, exchange: 1, age: 1 },
      });
      const rotation = Fn(() => counts.element(0).addAssign(uint(1)))()
        .compute(1)
        .setName("plateSimScheduleFixtureRotate");
      const move = Fn(() => {
        If(counts.element(6).notEqual(uint(0)), () => counts.element(5).addAssign(uint(1)));
        counts.element(6).assign(uint(1));
        // Counts1/3/9 alternate, exercising multiple batches and no-exchange steps.
        const which = counts.element(1).mod(uint(3)).toVar();
        counts.element(9).assign(uint(1));
        If(which.equal(uint(1)), () => counts.element(9).assign(uint(3)));
        If(which.equal(uint(2)), () => counts.element(9).assign(uint(9)));
        counts.element(1).addAssign(uint(1));
      })()
        .compute(1)
        .setName("plateSimScheduleFixtureMove");
      const first = Fn(() => {
        If(counts.element(6).notEqual(uint(1)), () => counts.element(5).addAssign(uint(1)));
        counts.element(6).assign(uint(0));
        counts.element(2).addAssign(uint(1));
      })()
        .compute(1)
        .setName("plateSimScheduleFixtureFirst");
      const second = Fn(() => {
        If(counts.element(6).notEqual(uint(0)), () => counts.element(5).addAssign(uint(1)));
        counts.element(6).assign(uint(1));
        counts.element(3).addAssign(uint(1));
      })()
        .compute(1)
        .setName("plateSimScheduleFixtureSecond");
      const age = Fn(() => {
        If(counts.element(6).notEqual(uint(1)), () => counts.element(5).addAssign(uint(1)));
        counts.element(6).assign(uint(0));
        counts.element(4).addAssign(uint(1));
      })()
        .compute(1)
        .setName("plateSimScheduleFixtureAge");
      const river = Fn(() => {
        counts.element(10).assign(uint(0));
        If(schedule.riverActive, () => {
          counts.element(7).addAssign(uint(1));
          If(counts.element(7).mod(uint(3)).equal(uint(0)), () => {
            counts.element(10).assign(uint(1));
            counts.element(8).addAssign(uint(1));
          });
        });
      })()
        .compute(1)
        .setName("plateSimScheduleFixtureRiver");
      const reaction = Fn(() => {
        counts.element(13).assign(uint(0));
        If(schedule.reactionActive, () => {
          counts.element(12).addAssign(uint(1));
          if (!fixture.stalledReaction && !fixture.failedReaction)
            If(counts.element(12).mod(4).equal(0), () => {
              counts.element(13).assign(uint(1));
              counts.element(14).addAssign(uint(1));
            });
        });
      })()
        .compute(1)
        .setName("plateSimScheduleFixtureReaction");
      try {
        schedule.reset(renderer);
        schedule.request(renderer);
        const repeatedRequests =
          fixture.name === "requests arriving during unfinished GPU work" ||
          fixture.subsequentTarget !== undefined;
        for (let batch = 0; batch < fixture.batches; batch++) {
          for (const request of fixture.laterRequests ?? [])
            if (request.batch === batch) {
              changingRequest.value = request.value;
              changingAbsolute.value = request.absolute;
              schedule.request(renderer);
            }
          if (repeatedRequests && (batch === 2 || batch === 7)) schedule.request(renderer);
          schedule.begin(renderer);
          renderer.compute(rotation as never, schedule.dispatch.rotation);
          renderer.compute(move as never, schedule.dispatch.move);
          schedule.afterMove(renderer);
          schedule.prepareExchange1to0(renderer);
          renderer.compute(first as never, schedule.dispatch.exchange1to0);
          schedule.prepareExchange0to1(renderer);
          renderer.compute(second as never, schedule.dispatch.exchange0to1);
          schedule.prepareAge(renderer);
          renderer.compute(age as never, schedule.dispatch.age);
          schedule.finish(renderer);
          renderer.compute(reaction as never);
          schedule.finishReaction(renderer);
          renderer.compute(river as never);
          schedule.finishRiver(renderer);
        }
        const [clockData, countData] = await Promise.all([
          renderer.getArrayBufferAsync(schedule.attribute),
          renderer.getArrayBufferAsync(attribute),
        ]);
        const clock = Array.from(new Float32Array(clockData, schedule.offset * 4, 16)),
          actualCounts = Array.from(new Uint32Array(countData));
        const actualTime = clock[0] + clock[1],
          pending = clock[2] + clock[3];
        const timeBalanceError = Math.abs(
          actualTime -
            (fixture.initialTime ?? 0) +
            pending -
            (fixture.laterRequests
              ? fixture.expectedTime
              : fixture.subsequentTarget === undefined
                ? (Math.fround(fixture.request) + Math.fround(fixture.requestLow ?? 0)) *
                  (repeatedRequests ? 3 : 1)
                : Math.max(fixture.request, fixture.subsequentTarget)),
        );
        const parity = actualCounts[5] === 0 && actualCounts[2] === actualCounts[3];
        const accounting =
          actualCounts[4] === clock[10] &&
          actualCounts[2] + actualCounts[3] + actualCounts[4] === clock[12];
        const sharedStatePreserved =
          !before ||
          new Float32Array(clockData).every(
            (v, i) => (i >= schedule.offset && i < schedule.offset + 16) || v === before[i],
          );
        const pass =
          sharedStatePreserved &&
          Math.abs(actualTime - fixture.expectedTime) < (fixture.precision ?? 1e-8) &&
          Math.abs(pending - fixture.expectedPending) < (fixture.precision ?? 1e-8) &&
          timeBalanceError < (fixture.precision ?? 1e-8) &&
          clock[13] === fixture.expectedRivers &&
          clock[14] === (fixture.expectedError ?? 0) &&
          (fixture.expectedSteps === undefined || clock[10] === fixture.expectedSteps) &&
          (fixture.expectedReactions === undefined ||
            actualCounts[14] === fixture.expectedReactions) &&
          (fixture.expectedPhase === undefined || clock[7] === fixture.expectedPhase) &&
          parity &&
          accounting;
        results.push({
          name: `${fixture.name}, shared=${shared}`,
          sharedStatePreserved,
          actualTime,
          pending,
          timeBalanceError,
          clock,
          counts: actualCounts,
          parity,
          accounting,
          pass,
        });
      } finally {
        schedule.dispose();
        for (const pass of [rotation, move, first, second, age, river, reaction]) pass.dispose();
      }
    }
  return { cases: results, pass: results.every((r) => r.pass) };
}
