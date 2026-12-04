/**
 * Where a `?version=` or `?diff=` document URL is served from.
 *
 * Saved versions never change, but a page that reads its query string renders
 * on every request, and these URLs were the costliest traffic on the site:
 * every citation chip and search hit links to `?version=latest`, and crawlers
 * that ignore robots.txt walk every saved version. proxy.ts rewrites them to a
 * path, so the page can be cached like the plain document page; the address bar
 * keeps the original URL.
 */

/** No `?version=`: the version the document's date selects. A saved version's ID is never this. */
export const DEFAULT_VERSION = "default";

export type VersionView = { version?: string; comparing: boolean };

export function versionRoutePath(documentSegment: string, version: string | null, diff: string | null): string {
    return `/documents/${documentSegment}/version/${encodeURIComponent(version || DEFAULT_VERSION)}/${diff === "1" ? "history" : "read"}`;
}

/**
 * What a rewritten path asks for; null for a path proxy.ts never produces.
 *
 * `segment` is the `[versionId]` param as Next gives it: still
 * percent-encoded, so a saved version's `revision:2026-11-17T23:46:11.727Z`
 * arrives with each colon as `%3A`. Decoding an ID that arrived raw changes
 * nothing, since a version ID never contains `%`.
 */
export function parseVersionRoute(segment: string, mode: string): VersionView | null {
    if (mode !== "read" && mode !== "history") return null;
    let versionId: string;
    try {
        versionId = decodeURIComponent(segment);
    } catch {
        return null;
    }
    return { version: versionId === DEFAULT_VERSION ? undefined : versionId, comparing: mode === "history" };
}

/** The public query for a view, for redirecting to a document's canonical address. */
export function versionQuery({ version, comparing }: VersionView): string {
    const query = new URLSearchParams();
    if (version) query.set("version", version);
    if (comparing) query.set("diff", "1");
    return query.toString();
}
