import { revalidateTag } from "next/cache";

import { documentPageChanges, type DocumentFingerprints, type DocumentPageChanges } from "./document-page-changes";

export const ARCHIVE_CACHE_TAG = "archive-derived";

// CLI imports/reviews cannot invalidate the deployed Next cache. Refresh on
// demand after an hour too, including time-dependent homepage eligibility.
// Cached pages inherit this lifetime from the reads they make, so it also sets
// how often a busy page is re-rendered: shorter costs function CPU on every
// popular page, not just a database read.
export const ARCHIVE_CACHE_SECONDS = 60 * 60;

// The forum listing and its category counts (server/forum.ts). Every forum
// write expires the tag; the hour covers changes made elsewhere.
export const FORUM_CACHE_TAG = "forum";
export const FORUM_CACHE_SECONDS = 60 * 60;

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
 * document expires that document. A sync run's steps touch documents (text,
 * summaries, the links between them) without listing which, so when a run ends
 * expireChangedDocumentPages compares a hash of what each page shows with the
 * last one (lib/document-page-changes.ts) and expires the pages that differ.
 * The hourly resume cron runs the same check, which is what picks up changes
 * made outside a sync run, such as CLI corrections.
 */
export const DOCUMENT_PAGES_TAG = "document-pages";

// Only a backstop for anything the page check misses: changes are expired as
// they are found. At a day, each document a crawler kept visiting was rendered
// from the database again every day whether or not it had changed. The
// document page's segment `revalidate` repeats this as a literal, which the
// build requires.
export const DOCUMENT_CACHE_SECONDS = 30 * 24 * 60 * 60;

/**
 * The bills and resolutions that passed, which a bill's page reads for its
 * seal (server/activity.ts). Expired when that list changes.
 */
export const PASSED_LEGISLATION_TAG = "passed-legislation";

/**
 * One URL segment's resolution to a document (resolveDocumentAddress). Per
 * segment, so a new slug or a folded copy expires the pages at that address
 * and no others; a page carries the tag of the address it was rendered at.
 */
export function documentAddressTag(segment: string): string {
    return `document-address:${segment}`;
}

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
    // stale data and then kept for weeks.
    revalidateTag(documentCacheTag(documentId), { expire: 0 });
}

/**
 * Expire every document page, with the address and passage reads behind them,
 * which carry the same tag. For when there is nothing to compare against.
 */
export function invalidateDocumentPages(): void {
    revalidateTag(DOCUMENT_PAGES_TAG, { expire: 0 });
}

/** Where the page check reads current hashes and keeps the last ones. */
export type DocumentPageCheck = {
    current(): Promise<DocumentFingerprints>;
    previous(): Promise<DocumentFingerprints | null>;
    save(fingerprints: DocumentFingerprints): Promise<void>;
};

async function databasePageCheck(): Promise<DocumentPageCheck> {
    const { readDocumentFingerprints, readStoredFingerprints, storeFingerprints } = await import("./document-fingerprints");
    return { current: readDocumentFingerprints, previous: readStoredFingerprints, save: storeFingerprints };
}

// One check at a time per process: a sync run can end while the hourly check
// runs, and two could otherwise each save over the other's comparison.
let pageCheck: Promise<unknown> = Promise.resolve();

/**
 * Expire the document pages whose contents changed since the last check, and
 * the addresses that now resolve elsewhere. When the comparison cannot be made
 * (no hashes kept yet, a different hash version, a failed read) or too much
 * changed, every document page goes instead, as it did before the check.
 */
export function expireChangedDocumentPages(check?: DocumentPageCheck): Promise<DocumentPageChanges | null> {
    const run = pageCheck.then(() => expireChanged(check));
    pageCheck = run.catch(() => undefined);
    return run;
}

async function expireChanged(check?: DocumentPageCheck): Promise<DocumentPageChanges | null> {
    let previous: DocumentFingerprints | null;
    let next: DocumentFingerprints;
    let source: DocumentPageCheck;
    try {
        source = check ?? await databasePageCheck();
        [previous, next] = await Promise.all([source.previous(), source.current()]);
    } catch (error) {
        console.warn("Document page check failed; expiring every document page.",
            error instanceof Error ? error.message : String(error));
        invalidateDocumentPages();
        return null;
    }
    const changes = documentPageChanges(previous, next);
    if (changes.all) {
        invalidateDocumentPages();
    } else {
        for (const documentId of changes.documents) invalidateDocument(documentId);
        for (const segment of changes.addresses) revalidateTag(documentAddressTag(segment), { expire: 0 });
        if (changes.passed) revalidateTag(PASSED_LEGISLATION_TAG, { expire: 0 });
    }
    try {
        await source.save(next);
    } catch (error) {
        // The next check compares against the older hashes and expires these again.
        console.warn("Could not keep document page hashes.", error instanceof Error ? error.message : String(error));
    }
    console.log(changes.all ? "document pages: expired all"
        : `document pages: expired ${changes.documents.length} documents, ${changes.addresses.length} addresses${changes.passed ? ", passed legislation" : ""}`);
    return changes;
}

/**
 * What a sync route expires after working a slice. Lists and the homepage go
 * after every slice, as before: they are cheap and show progress. Document
 * pages are checked once the run is over, finished or failed, or when the
 * slice threw before it could say. "more" and "busy" leave the run going, so a
 * later slice will.
 */
export async function invalidateAfterSyncSlice(outcome: string | undefined, check?: DocumentPageCheck): Promise<void> {
    invalidateArchiveCache();
    if (outcome !== "more" && outcome !== "busy") await expireChangedDocumentPages(check);
}
