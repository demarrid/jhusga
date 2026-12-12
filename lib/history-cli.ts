/** Parse before loading credentials or touching the database. */
export function parseHistoryArgs(args: string[]) {
    const options = { force: false, dryRun: false, extractOnly: false, limit: undefined as number | undefined };
    const slugs: string[] = [];
    let ifChanged = false;
    for (let index = 0; index < args.length; index += 1) {
        const arg = args[index]!;
        if (arg === "--force") options.force = true;
        else if (arg === "--if-changed") ifChanged = true;
        else if (arg === "--dry-run") options.dryRun = true;
        else if (arg === "--extract-only") options.extractOnly = true;
        else if (arg === "--limit") {
            const value = args[++index];
            if (!value || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
                throw new Error("--limit takes a non-negative whole number");
            }
            options.limit = Number(value);
        } else if (arg.startsWith("-")) throw new Error(`Unknown history option: ${arg}`);
        else slugs.push(arg);
    }
    if (ifChanged && (options.force || options.dryRun)) throw new Error("--if-changed is for scheduled refreshes; it does not combine with --force or --dry-run");
    return { options, slugs, ifChanged };
}

/**
 * Whether a scheduled refresh has anything to do: not while an archive sync
 * is running (a run reads a snapshot of the archive), and only when a
 * document changed after a topic was last generated or checked. A topic left
 * stale or failed is retried on the next change, not every hour.
 */
export function historyRefreshDue(state: {
    syncRunning: boolean;
    lastDocumentChange: Date | null;
    topicsChecked: (Date | null)[];
}): { due: boolean; reason: string } {
    if (state.syncRunning) return { due: false, reason: "an archive sync is running" };
    if (state.topicsChecked.some((checked) => checked === null)) return { due: true, reason: "a topic has never been generated" };
    const oldest = Math.min(...state.topicsChecked.map((checked) => checked!.getTime()));
    if (state.lastDocumentChange && state.lastDocumentChange.getTime() > oldest) {
        return { due: true, reason: `documents changed since ${new Date(oldest).toISOString()}` };
    }
    return { due: false, reason: "no document changed since the last refresh" };
}
