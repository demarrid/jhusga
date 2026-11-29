import { revalidateTag } from "next/cache";

export const ARCHIVE_CACHE_TAG = "archive-derived";

// CLI imports/reviews cannot invalidate the deployed Next cache. Refresh on
// demand after an hour too, including time-dependent homepage eligibility.
// Cached pages inherit this lifetime from the reads they make, so it also sets
// how often a busy page is re-rendered: shorter costs function CPU on every
// popular page, not just a database read.
export const ARCHIVE_CACHE_SECONDS = 60 * 60;

// Roles change with archive updates, not the homepage clock. Sync invalidates
// this tag immediately; the fallback also picks up out-of-band CLI changes.
export const DIRECTORY_CACHE_SECONDS = 6 * 60 * 60;

// Keep the existing router configuration: unstable_cache supports database
// reads without the app-wide Cache Components migration required by use cache.
export function invalidateArchiveCache(): void {
    // Expire both the carousel and its directory inputs together, so rebuilding
    // the carousel cannot capture stale offices after an archive update.
    revalidateTag(ARCHIVE_CACHE_TAG, { expire: 0 });
}

/*
 * Document pages are kept apart from ARCHIVE_CACHE_TAG. They are the costliest
 * render on the site (a survey export renders to 7 MB of HTML), there is one
 * per document, and crawlers walk all of them. Under the archive tag every
 * sync slice, cron and visit refresh expired the lot, and each crawler visit
 * after that rendered its page again from the database.
 *
 * Instead a document page and the reads behind it carry two tags: one for the
 * document and one for every document page. A visit refresh that changes a
 * document expires that document; a sync run expires them all once, when it
 * ends, because its steps touch documents (text, summaries, the links between
 * them) without listing which.
 */
export const DOCUMENT_PAGES_TAG = "document-pages";

// The fallback for changes made outside a sync run, such as CLI corrections.
// The Request sync button picks those up sooner, since its run ends by
// expiring every document page. The document page's segment `revalidate`
// repeats this as a literal, which the build requires.
export const DOCUMENT_CACHE_SECONDS = 24 * 60 * 60;

export function documentCacheTag(documentId: string): string {
    return `document:${documentId}`;
}

/** The tags for a read that only one document's pages depend on. */
export function documentCacheTags(documentId: string): string[] {
    return [DOCUMENT_PAGES_TAG, documentCacheTag(documentId)];
}

/** Expire one document's pages and the reads behind them. */
export function invalidateDocument(documentId: string): void {
    // `expire: 0` for the same reason as the archive tag: a page and the data
    // it is rendered from must expire together, or the page is rebuilt from
    // stale data and then kept for a day.
    revalidateTag(documentCacheTag(documentId), { expire: 0 });
}

/** Expire every document page. Once per sync run, not per slice. */
export function invalidateDocumentPages(): void {
    revalidateTag(DOCUMENT_PAGES_TAG, { expire: 0 });
}

/**
 * What a sync route expires after working a slice. Lists and the homepage go
 * after every slice, as before: they are cheap and show progress. Document
 * pages go once the run is over, finished or failed, or when the slice threw
 * before it could say. "more" and "busy" leave the run going, so a later slice
 * will.
 */
export function invalidateAfterSyncSlice(outcome: string | undefined): void {
    invalidateArchiveCache();
    if (outcome !== "more" && outcome !== "busy") invalidateDocumentPages();
}
