/**
 * What a crawler that names itself may not have, mirroring app/robots.ts.
 *
 * robots.txt disallows these because each is a fresh server render with
 * database work: listing searches and modes, saved versions, version history,
 * comparisons and search-return copies. A crawler that says what it is and
 * asks anyway is refused in the proxy, before any of that runs. Crawlers that
 * pass as browsers are not caught here; that is the firewall's job.
 */

/** Listing parameters robots.txt disallows. `kind` and `archive` are category views. */
const DISALLOWED_LISTING_PARAMS = ["q", "person", "role", "office", "sort", "lineage", "mode"];

/** Document parameters robots.txt disallows; the plain URL is the indexable one. */
const DISALLOWED_DOCUMENT_PARAMS = ["version", "diff", "returnTo"];

export function disallowedForCrawlers(pathname: string, searchParams: URLSearchParams): boolean {
    if (pathname === "/documents") return DISALLOWED_LISTING_PARAMS.some(key => searchParams.has(key));
    if (/^\/documents\/[^/]+\/(version|compare)(\/|$)/.test(pathname)) return true;
    return /^\/documents\/[^/]+$/.test(pathname)
        && DISALLOWED_DOCUMENT_PARAMS.some(key => searchParams.has(key));
}
