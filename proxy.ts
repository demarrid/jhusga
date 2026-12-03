import { recordMetric } from "@/lib/telemetry";
import { NextResponse, type NextRequest } from "next/server";
import { audience, requestKind, routeGroup, selfDeclaredAutomation } from "@/lib/telemetry-policy";
import { versionRoutePath } from "@/lib/version-route";
import { disallowedForCrawlers } from "@/lib/crawl-policy";

export function proxy(request: NextRequest) {
    if (process.env.TELEMETRY_ENABLED === "true") {
        const source = audience(request.headers);
        if (source) {
            try {
                recordMetric("request", routeGroup(request.nextUrl.pathname), source, requestKind(request.headers));
            } catch { /* Metrics must never prevent access. */ }
        }
    }
    // See lib/crawl-policy.ts: a self-declared crawler ignoring robots.txt.
    if (selfDeclaredAutomation(request.headers)
        && disallowedForCrawlers(request.nextUrl.pathname, request.nextUrl.searchParams)) {
        return new NextResponse("Disallowed by robots.txt.\n", { status: 403, headers: { "content-type": "text/plain" } });
    }
    return versionRewrite(request) ?? NextResponse.next();
}

/**
 * A chosen version or open version history is served by a sibling route whose
 * path carries the choice, so it is cached like the plain document page; see
 * lib/version-route.ts. The address bar keeps its URL.
 */
function versionRewrite(request: NextRequest): NextResponse | null {
    const { pathname, searchParams } = request.nextUrl;
    const match = /^\/documents\/([^/]+)$/.exec(pathname);
    if (!match || (!searchParams.has("version") && !searchParams.has("diff"))) return null;
    const url = request.nextUrl.clone();
    // The page never reads the query, so it is cached by path alone.
    url.pathname = versionRoutePath(match[1]!, searchParams.get("version"), searchParams.get("diff"));
    return NextResponse.rewrite(url);
}
// Excludes assets, sign-in, and preference changes.
export const config = { matcher: ["/", "/documents/:path*", "/discussion/:path*", "/history/:path*",
    "/about", "/contact", "/community/:path*", "/api/cron/:path*", "/api/sync/:path*",
    "/api/documents/:path*", "/api/search/:path*"] };
