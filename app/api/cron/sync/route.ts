import { after } from "next/server";

import { invalidateAfterSyncSlice } from "@/lib/archive-cache";
import { hasCronSecret } from "@/lib/cron-auth";
import {
    abandonSyncRun,
    activeSyncRun,
    continueSyncRun,
    isAbandoned,
    isStalled,
    startSyncRun,
} from "@/lib/sync-run";

/**
 * The daily automated pass: re-read the master folder, then regenerate any
 * section whose sources changed and restate any document whose summary is
 * missing or out of date. See lib/sync-run.ts.
 *
 * The run is started here and worked through in slices by later invocations,
 * so this answers as soon as the first slice is scheduled. A run that stalled
 * since the last trigger is resumed rather than started over.
 */

export const dynamic = "force-dynamic";
// Keep this literal equal to SYNC_FUNCTION_LIMIT_SECONDS in config/sync.ts.
export const maxDuration = 300;

export async function GET(request: Request) {
    if (!process.env.CRON_SECRET) {
        return Response.json(
            { error: "CRON_SECRET is not configured" },
            { status: 500 },
        );
    }

    if (!hasCronSecret(request)) {
        return Response.json({ error: "Unauthorised" }, { status: 401 });
    }

    let active = await activeSyncRun();
    if (active && isAbandoned(active)) {
        await abandonSyncRun(active.id);
        active = null;
    }
    if (active && !isStalled(active)) {
        return Response.json({ ok: true, runId: active.id, message: "A sync is already running." });
    }

    const runId = active?.id ?? (await startSyncRun("cron"));
    const origin = new URL(request.url).origin;
    after(async () => {
        let outcome: string | undefined;
        try {
            outcome = await continueSyncRun(runId, origin);
        } finally {
            await invalidateAfterSyncSlice(outcome);
        }
    });

    return Response.json(
        { ok: true, runId, message: active ? "Resumed the interrupted sync." : "Sync started." },
        { status: 202 },
    );
}
