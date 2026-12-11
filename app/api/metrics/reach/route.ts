import { audience } from "@/lib/telemetry-policy";
import { flushMetrics, recordMetric, telemetryEnabled } from "@/lib/telemetry";

/**
 * A page on another site cannot set Origin to ours. Compared with the host the
 * request was addressed to, not request.url: behind a proxy the server's own
 * URL is its loopback address, which no visitor's Origin matches.
 */
function sameSite(request: Request): boolean {
    const origin = request.headers.get("origin");
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
    try {
        return !!origin && new URL(origin).host === host;
    } catch {
        return false;
    }
}

export async function POST(request: Request) {
    if (!telemetryEnabled()) return new Response(null, { status: 204 });
    // No client-supplied counters or IDs. This is a public, spoofable counter,
    // never an authentication or billing signal.
    if (!sameSite(request)) return new Response(null, { status: 403 });
    if (audience(request.headers) !== "unknown") return new Response(null, { status: 204 });
    if (request.headers.get("content-length") && request.headers.get("content-length") !== "0") return new Response(null, { status: 400 });
    recordMetric("daily-browser", "all", "browser-estimate", "daily");
    return new Response(null, { status: await flushMetrics() ? 204 : 503 });
}
