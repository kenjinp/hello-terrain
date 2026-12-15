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
