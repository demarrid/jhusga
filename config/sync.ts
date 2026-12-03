/**
 * The Request sync button on the documents page.
 *
 * On unless `MANUAL_SYNC_ENABLED=false`. Read on the server both when the page
 * renders, to decide whether to show the button, and when a request arrives,
 * so turning it off takes effect for a tab that is already open.
 */
export function manualSyncEnabled(): boolean {
    return process.env.MANUAL_SYNC_ENABLED?.trim().toLowerCase() !== "false";
}

/**
 * How soon after a sync finishes the button will start another, in
 * milliseconds. Site-wide rather than per reader: one sync is enough for
 * everybody, and Drive does not change fast enough to justify more.
 */
export const MANUAL_SYNC_COOLDOWN_MS = Number(
    process.env.MANUAL_SYNC_COOLDOWN_MS || 10 * 60_000,
);

/**
 * The function time limit every sync route declares, in seconds. The routes
 * have to repeat it as a literal for the build to read it; this is the number
 * the slice budget below is planned against.
 *
 * 300 on Pro. At 60 (the Hobby limit) a minutes file's Drive history, where
 * Drive allows about one export every 8 seconds, was killed mid-file every
 * hour from December 3, 2026 and saved nothing.
 */
export const SYNC_FUNCTION_LIMIT_SECONDS = 300;

/**
 * How far into an invocation a sync slice keeps starting new work. What is
 * left of the function limit is for the file or pass already under way, the
 * checkpoint after it, and handing the run to the next invocation.
 *
 * 120 s rather than the whole limit: one Drive history file has taken 145 s
 * once started, and must still finish when started just before the budget
 * ends. Was 40 s under the 60 s limit; Vercel's recursion protection (508)
 * allows only a few hand-offs per chain, so each hop now does three times the
 * work and summaries catch up in fewer hourly resumes.
 */
export const SYNC_SLICE_BUDGET_MS = 120_000;

/**
 * How far into an invocation a model call may still be running. A file whose
 * model work would outlast it is aborted and retried by the next slice, rather
 * than the platform killing the function at the limit. What is left over is
 * for the checkpoint and the hand-off request (two tries of five seconds).
 */
export const SYNC_HARD_DEADLINE_MS = 150_000;

/**
 * How long an invocation holds a run. Longer than the function limit, so a
 * live slice is never preempted; once the platform has killed one, the lease
 * runs out and the next invocation can pick the run up.
 */
export const SYNC_LEASE_MS = (SYNC_FUNCTION_LIMIT_SECONDS + 15) * 1_000;

/**
 * A running sync with no checkpoint for this long, and no live lease, was cut
 * off between slices. The button or the cron resumes it from its checkpoint.
 */
export const SYNC_STALLED_AFTER_MS = 2 * 60_000;

/** A run stalled for longer than this is given up and a fresh one started. */
export const SYNC_ABANDON_AFTER_MS = 3 * 60 * 60_000;

/**
 * How many invocations in a row may start the same piece of work without
 * finishing it. One that never fits in the function limit fails the run
 * rather than being retried forever.
 */
export const SYNC_MAX_ATTEMPTS = 3;

/**
 * Published minutes with no stored Drive history that one sync retries, on
 * top of the files it changed. Each costs a few requests paced 1.5 s apart.
 */
export const REVISION_RETRIES_PER_RUN = 10;
