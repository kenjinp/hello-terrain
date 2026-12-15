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
