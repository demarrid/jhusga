import { NextResponse, type NextRequest } from "next/server";
import { selfDeclaredAutomation } from "@/lib/telemetry-policy";
import { versionRoutePath } from "@/lib/version-route";
import { disallowedForCrawlers } from "@/lib/crawl-policy";

/**
 * Runs only where the matcher below sends it. Every request it sees is a
 * function invocation, and on Fluid compute keeping an instance alive for a
 * cached page view is most of the bill, so it no longer counts requests for
 * telemetry: that matched every page and turned each CDN cache hit into an
 * invocation (December 2026).
 */
export function proxy(request: NextRequest) {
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

// Only requests the proxy acts on: version rewrites, and the paths
// lib/crawl-policy.ts refuses to crawlers. Listing queries match one key each
// (matchers cannot express "any of"). A plain document page, the home page and
// the API never reach it. Keep in step with DISALLOWED_LISTING_PARAMS. Values
// must stay literal: Next reads the matcher at build time.
export const config = {
    matcher: [
        { source: "/documents/:id", has: [{ type: "query", key: "version" }] },
        { source: "/documents/:id", has: [{ type: "query", key: "diff" }] },
        "/documents/:id/version/:path*",
        "/documents/:id/compare/:path*",
        { source: "/documents", has: [{ type: "query", key: "q" }] },
        { source: "/documents", has: [{ type: "query", key: "person" }] },
        { source: "/documents", has: [{ type: "query", key: "role" }] },
        { source: "/documents", has: [{ type: "query", key: "office" }] },
        { source: "/documents", has: [{ type: "query", key: "sort" }] },
        { source: "/documents", has: [{ type: "query", key: "lineage" }] },
        { source: "/documents", has: [{ type: "query", key: "mode" }] },
    ],
};
