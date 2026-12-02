import { AsyncLocalStorage } from "node:async_hooks";

/**
 * The latest moment outbound model work may still be running, for code that
 * cannot be handed a deadline argument through every layer in between.
 *
 * A sync slice sets it a few seconds short of the function limit. A model call
 * that would run past it is aborted instead, so the slice can save its
 * checkpoint and hand the run on rather than being killed by the platform with
 * the work of the file in progress lost. Scoped to the async call tree, so a
 * page request served by the same instance is unaffected.
 */
const store = new AsyncLocalStorage<number>();

export function withWorkDeadline<T>(deadline: number, run: () => Promise<T>): Promise<T> {
    return Number.isFinite(deadline) ? store.run(deadline, run) : run();
}

export function workDeadline(): number | undefined {
    return store.getStore();
}

/** The earlier of an explicit deadline and the ambient one; undefined when neither is set. */
export function effectiveDeadline(deadline?: number): number | undefined {
    const ambient = workDeadline();
    if (deadline === undefined) return ambient;
    if (ambient === undefined) return deadline;
    return Math.min(deadline, ambient);
}
