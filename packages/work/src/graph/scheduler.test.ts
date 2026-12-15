import { expect, it } from 'vitest';
import { graph, param, task } from '../index.js';

it('keeps a param update made after get() during discovery and compiled runs', async () => {
    const g = graph();
    const p = param(1);
    let resume!: () => void;
    const source = task(async (get) => {
        const value = get(p);
        await new Promise<void>((resolve) => {
            resume = resolve;
        });
        return value;
    });
    const leaf = task((get) => get(source));
    g.add(leaf);
    const run = () => g.run({ targets: [leaf] });

    for (const value of [1, 2, 3]) {
        const pending = run();
        if (value < 3) g.set(p, value + 1);
        resume();
        await pending;
        expect(g.get(leaf)).toBe(value);
    }
    expect((await run()).taskCount).toBe(0);
});

it.each(['leaf', 'default', 'listener'])(
    'propagates cache:none through a chain (%s)',
    async (mode) => {
        const g = graph();
        let calls = 0;
        const source = task(() => ++calls).cache('none');
        const middle = task((get) => get(source));
        const leaf = task((get) => get(middle));
        g.add(leaf);
        const hits: string[] = [];
        if (mode === 'listener') g.on('task:cacheHit', (event) => hits.push(event.taskId));

        for (let i = 1; i <= 7; i++) {
            const report = await g.run(mode === 'default' ? {} : { targets: [leaf] });
            expect(g.get(leaf)).toBe(i);
            expect(report.taskCount).toBe(3);
            expect(hits).toEqual([]);
        }
    }
);

it('stops cache:none propagation at a cache:once result', async () => {
    const g = graph();
    let calls = 0;
    const source = task(() => ++calls).cache('none');
    const frozen = task((get) => get(source)).cache('once');
    const leaf = task((get) => get(frozen));
    g.add(leaf);
    await g.run();
    expect((await g.run()).taskCount).toBe(1);
    expect(g.get(leaf)).toBe(1);
});

it('queues overlapping runs and rechecks the cache before executing', async () => {
    const g = graph();
    let calls = 0;
    const source = task(async () => ++calls);
    g.add(source);
    const first = g.run();
    const second = g.run();
    expect(g.running).toBe(true);
    const reports = await Promise.all([first, second]);
    expect(g.running).toBe(false);
    expect(calls).toBe(1);
    expect(reports.map((report) => report.taskCount)).toEqual([1, 0]);
});

it('queues a run started by a synchronous listener with its own targets', async () => {
    const g = graph();
    const order: number[] = [];
    const first = task(() => order.push(1));
    const second = task(() => order.push(2));
    g.add(first).add(second);
    let queued: ReturnType<typeof g.run> | undefined;
    const unsubscribe = g.on('run:start', () => {
        unsubscribe();
        queued = g.run({ targets: [second] });
    });
    await g.run({ targets: [first] });
    await queued;
    expect(order).toEqual([1, 2]);
});

it('waits for siblings of a failed task before starting the next run', async () => {
    const g = graph();
    const order: string[] = [];
    const fail = task(() => {
        throw new Error('failed');
    });
    const sibling = task(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        order.push('finished');
    });
    const next = task(() => order.push('next'));
    g.add(sibling).add(fail).add(next);
    const first = g.run({ targets: [sibling, fail] });
    const queued = g.run({ targets: [next] });
    expect((await first).status).toBe('error');
    expect((await queued).status).toBe('ok');
    expect(order).toEqual(['finished', 'next']);
});

it.each(['unknown', 'dirty', 'running'])(
    'discovers a conditional %s task after compilation',
    async (mode) => {
        const g = graph();
        const enabled = param(false);
        const input = param(1);
        let calls = 0;
        const branch = task(async (get) => {
            const value = get(input);
            calls++;
            return value;
        });
        const selected = task((get) => (get(enabled) ? get(branch) : 0));
        const leaf = task((get) => get(selected));
        g.add(leaf);
        if (mode !== 'unknown') g.add(branch);
        await g.run();
        expect(g.get(leaf)).toBe(0);
        g.set(input, 2).set(enabled, true);
        const report = await g.run(mode === 'running' ? {} : { targets: [leaf] });
        expect(report.status).toBe('ok');
        expect(g.get(leaf)).toBe(2);
        expect(calls).toBe(mode === 'unknown' ? 1 : 2);
        g.set(input, 3);
        await g.run({ targets: [leaf] });
        expect(g.get(leaf)).toBe(3);
        g.set(enabled, false);
        await g.run({ targets: [leaf] });
        g.set(input, 4);
        expect((await g.run({ targets: [leaf] })).taskCount).toBe(0);
        expect(g.get(leaf)).toBe(0);
    }
);

it('refreshes volatility when a conditional read selects an already computed task', async () => {
    const g = graph();
    const enabled = param(false);
    let calls = 0;
    const source = task(() => ++calls).cache('none');
    let finished: Promise<void>;
    const selected = task(async (get) => {
        if (!get(enabled)) return 0;
        await finished;
        return get(source);
    });
    g.add(source).add(selected);
    await g.run();
    finished = new Promise<void>((resolve) => {
        const unsubscribe = g.on('task:finish', (event) => {
            if (event.taskId !== source.id) return;
            unsubscribe();
            resolve();
        });
    });
    g.set(enabled, true);
    await g.run();
    expect(g.get(selected)).toBe(2);
    await g.run({ targets: [selected] });
    expect(g.get(selected)).toBe(3);
});
