import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";

import type { DocumentPageCheck } from "../lib/archive-cache";
import type { DocumentFingerprints } from "../lib/document-page-changes";

async function main() {
    // Exercise Next's actual cache wrapper with an in-memory persistence fixture.
    // No credentials, database connections, or live cache entries are used.
    Object.assign(globalThis, { AsyncLocalStorage });
    const entries = new Map<string, { value: unknown; tags: string[]; expires: number }>();
    let clock = 0;
    const backend = {
        generateSimpleCacheKey: async (key: string) => key,
        get: async (key: string) => {
            const entry = entries.get(key);
            return entry ? { value: entry.value, isStale: clock >= entry.expires } : null;
        },
        set: async (key: string, value: { revalidate: number }, options: { tags: string[] }) => {
            entries.set(key, { value, tags: options.tags, expires: clock + value.revalidate });
        },
    };
    let reads = 0;
    let directoryReads = 0;
    const meeting = { id: "meeting-fixture", title: "Committee Minutes", displayTitle: "", kind: "minutes.committee",
        meetingRole: "minutes", meetingKey: "114:committee:fixture", folderPath: "Committees/Minutes",
        datedAt: new Date("2026-01-01T12:00:00Z"), content: "", sessionNumber: 114, summary: null,
        driveOwnerName: "Jane Example", driveOwnerEmail: "" };
    const documents = {
        findMany: async () => { reads++; return []; },
        groupBy: async () => { reads++; return []; },
    };
    const detail = {
        ...meeting, id: "detail", driveFileId: "fixture-detail", kind: "bill.funding",
        meetingKey: "", meetingRole: "", content: "A published funding bill.",
        title: "Funding bill", description: "", lineageKey: "funding bill",
        source: "https://example.test/document", discoveredVia: "walk", matchedPhrases: "",
        driveLastEditorName: null, anyoneCanEdit: false,
        driveCreatedTime: new Date("2026-01-01T12:00:00Z"), driveModifiedTime: null,
        lastSyncedAt: new Date("2026-10-19T12:00:00Z"),
        summary: {content: "A summary", status: "fresh", model: "fixture", generatedAt: new Date("2026-10-18T12:00:00Z"), citations: []},
        documentAnnotations: [], contributors: [], referencesIn: [], referencesOut: [], duplicates: [], _count: {revisions: 1},
    };
    const archiveDocuments = { ...documents,
        findUnique: async () => {reads++; return detail;}, findMany: async (query: { where?: { meetingRole?: string; sessionNumber?: number }; select?: Record<string, unknown> }) => {
        reads++;
        if (query.where?.meetingRole === "minutes") return [meeting];
        if (query.where?.sessionNumber !== undefined) { directoryReads++; return []; }
        if (query.select?.driveOwnerName) return [meeting];
        if (query.select?.id && query.select?.sessionNumber && Object.keys(query.select).length === 2) return [{id: meeting.id, sessionNumber: 114}];
        return [];
    } };
    Object.assign(globalThis, {
        __incrementalCache: backend,
        prisma: { document: archiveDocuments, driveRevision: documents, hopkinsAffiliate: documents, hopkinsCategory: documents, documentContributor: documents,
            documentMedia: { findFirst: async () => { reads++; return null; } } },
    });
    delete process.env.JHUSGA_DATA_MODE;
    const { getRecentActivity } = await import("../server/activity");
    const { getDocument, getPeopleInUse, getOfficesInUse, getContributorRolesInUse, getDocumentKindsInUse } = await import("../server/documents");
    const filters = [getPeopleInUse, getOfficesInUse, getContributorRolesInUse, getDocumentKindsInUse];
    const { getContactDirectory } = await import("../server/contact");
    const {
        ARCHIVE_CACHE_SECONDS, DIRECTORY_CACHE_SECONDS, ARCHIVE_CACHE_TAG, invalidateArchiveCache,
        DOCUMENT_CACHE_SECONDS, DOCUMENT_PAGES_TAG, documentCacheTag, invalidateDocument, invalidateAfterSyncSlice,
        documentAddressTag, expireChangedDocumentPages, PASSED_LEGISLATION_TAG,
    } = await import("../lib/archive-cache");
    const { documentPageChanges, MAX_TARGETED_EXPIRIES } = await import("../lib/document-page-changes");
    const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");

    async function renderHomepage() {
        const requestStore = {
            incrementalCache: backend,
            forceDynamic: true,
            pendingRevalidates: {} as Record<string, Promise<unknown>>,
        };
        const result = await workAsyncStorage.run(
            requestStore as unknown as Parameters<typeof workAsyncStorage.run>[0],
            getRecentActivity,
        );
        await Promise.all(Object.values(requestStore.pendingRevalidates));
        return result;
    }
    const first = await renderHomepage();
    assert.equal(first[0]?.cards[0]?.authors, "Jane Example");
    assert.equal(directoryReads, 1, "a populated carousel must resolve its directory");
    const coldReads = reads;
    assert.ok(coldReads > 0);
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.deepEqual(await renderHomepage(), first);
    assert.equal(reads, coldReads, "a new request/time must reuse the carousel without database reads");

    assert.equal((await getContactDirectory(114)).sessionNumber, 114);
    const directoryReadCount = reads;
    assert.equal((await getContactDirectory(114)).sessionNumber, 114);
    assert.equal(reads, directoryReadCount, "directory cache hits must avoid database reads");
    assert.equal((await getContactDirectory(113)).sessionNumber, 113);
    assert.ok(reads > directoryReadCount, "different sessions must have different cache entries");

    for (const filter of filters) {
        await filter(114);
        const cold = reads;
        await filter(114);
        assert.equal(reads, cold, "filter options must be shared across requests");
        await filter("all");
        assert.ok(reads > cold, "archive scope must have a separate cache entry");
    }

    const detailCold = await getDocument("detail");
    const afterDetail = reads;
    const detailWarm = await getDocument("detail");
    assert.equal(reads, afterDetail, "repeat document reads must avoid all database queries");
    // The cache stores JSON, which has no undefined: an optional field left
    // undefined comes back absent, and reads the same either way.
    const defined = (value: unknown): unknown => Array.isArray(value) ? value.map(defined)
        : value && typeof value === "object" && !(value instanceof Date)
            ? Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined).map(([key, field]) => [key, defined(field)]))
            : value;
    assert.deepEqual(defined(detailWarm), defined(detailCold), "cache serialization must preserve the Date contract");
    assert.ok(detailWarm?.datedAt instanceof Date);
    assert.ok(detailWarm?.restatement?.generatedAt instanceof Date);
    await getDocument("different-id");
    assert.ok(reads > afterDetail, "document ids need separate cache entries");

    const beforeActivityRefresh = directoryReads;
    clock += ARCHIVE_CACHE_SECONDS + 1;
    await renderHomepage();
    await renderHomepage();
    assert.equal(directoryReads, beforeActivityRefresh, "refreshing homepage activity must reuse the independent directory cache");

    // Next records tags in the route context; its response lifecycle applies them.
    const store = { incrementalCache: backend, pendingRevalidatedTags: [] as { tag: string; profile: unknown }[] };
    workAsyncStorage.run(store as unknown as Parameters<typeof workAsyncStorage.run>[0], invalidateArchiveCache);
    assert.equal(store.pendingRevalidatedTags.length, 1);
    assert.equal(store.pendingRevalidatedTags[0].tag, ARCHIVE_CACHE_TAG);
    assert.deepEqual(store.pendingRevalidatedTags[0].profile, { expire: 0 });
    for (const [key, entry] of entries) {
        if (entry.tags.includes(ARCHIVE_CACHE_TAG)) entries.delete(key);
    }
    for (const filter of filters) {
        const before = reads;
        await filter(114);
        assert.equal(reads, before + 1, "sync invalidation must refresh each filter");
    }
    // Document pages are not archive-derived: a slice, cron or refresh that
    // expires the archive leaves every document page cached.
    const original = detail.content;
    detail.content = "Updated published funding bill.";
    assert.equal((await getDocument("detail"))?.content, original, "archive invalidation must leave document pages cached");
    const detailEntry = [...entries.values()].find(entry => entry.tags.includes(documentCacheTag("detail")));
    assert.deepEqual(detailEntry?.tags, [DOCUMENT_PAGES_TAG, documentCacheTag("detail")],
        "a document read must carry its own tag and the document pages' tag, not the archive's");
    assert.equal((detailEntry?.value as { revalidate: number }).revalidate, DOCUMENT_CACHE_SECONDS);

    const expire = async (run: () => unknown) => {
        const recorded = { incrementalCache: backend, pendingRevalidatedTags: [] as { tag: string; profile: unknown }[] };
        await workAsyncStorage.run(recorded as unknown as Parameters<typeof workAsyncStorage.run>[0], async () => { await run(); });
        for (const { profile } of recorded.pendingRevalidatedTags) assert.deepEqual(profile, { expire: 0 });
        const tags = recorded.pendingRevalidatedTags.map(({ tag }) => tag);
        for (const [key, entry] of entries) {
            if (entry.tags.some(tag => tags.includes(tag))) entries.delete(key);
        }
        return tags;
    };
    // What the page check reads, in place of the database and the file.
    const prints = (documents: Record<string, string>, more: Partial<DocumentFingerprints> = {}): DocumentFingerprints =>
        ({ version: 1, documents, addresses: { "funding-bill": "a" }, aliases: "a", passed: "a", ...more });
    let stored: DocumentFingerprints | null = null;
    let current = prints({ detail: "1", "different-id": "1" });
    let failing = false;
    const check: DocumentPageCheck = {
        current: async () => { if (failing) throw new Error("database unavailable"); return current; },
        previous: async () => stored,
        save: async (fingerprints) => { stored = fingerprints; },
    };
    // A run still going expires the lists, not the document pages, and checks nothing.
    assert.deepEqual(await expire(() => invalidateAfterSyncSlice("more", check)), [ARCHIVE_CACHE_TAG]);
    assert.deepEqual(await expire(() => invalidateAfterSyncSlice("busy", check)), [ARCHIVE_CACHE_TAG]);
    assert.equal(stored, null, "a slice mid-run must not check document pages");
    assert.equal((await getDocument("detail"))?.content, original, "a slice mid-run must leave document pages cached");
    // Another document's refresh leaves this one cached; its own expires it.
    assert.deepEqual(await expire(() => invalidateDocument("different-id")), [documentCacheTag("different-id")]);
    assert.equal((await getDocument("detail"))?.content, original, "refreshing one document must leave the others cached");
    assert.deepEqual(await expire(() => invalidateDocument("detail")), [documentCacheTag("detail")]);
    assert.equal((await getDocument("detail"))?.content, detail.content, "a refresh that changed a document refreshes its text");

    // With nothing to compare against, the end of a run expires every page, however it ends.
    for (const outcome of ["finished", "failed", undefined]) {
        stored = null;
        detail.content = `Published funding bill, ${outcome ?? "threw"}.`;
        assert.deepEqual(await expire(() => invalidateAfterSyncSlice(outcome, check)), [ARCHIVE_CACHE_TAG, DOCUMENT_PAGES_TAG]);
        assert.equal((await getDocument("detail"))?.content, detail.content, "a first check refreshes document text");
        assert.deepEqual(stored, current, "the check keeps the hashes it compared");
    }
    // A run that changed nothing a page shows leaves every page cached.
    const unchanged = detail.content;
    detail.content = "Text the hashes do not know about.";
    assert.deepEqual(await expire(() => invalidateAfterSyncSlice("finished", check)), [ARCHIVE_CACHE_TAG]);
    assert.equal((await getDocument("detail"))?.content, unchanged, "an unchanged document must stay cached after a run");
    // A changed document expires its own pages and no others.
    current = prints({ detail: "2", "different-id": "1" });
    assert.deepEqual(await expire(() => invalidateAfterSyncSlice("finished", check)), [ARCHIVE_CACHE_TAG, documentCacheTag("detail")]);
    assert.equal((await getDocument("detail"))?.content, detail.content, "a changed document refreshes at the end of a run");
    // So does one that disappeared, which must stop rendering.
    current = prints({ detail: "2" });
    assert.deepEqual(await expire(() => expireChangedDocumentPages(check)), [documentCacheTag("different-id")]);
    // An address that moved, the standing aliases, and passage each expire their own tags.
    current = prints({ detail: "2" }, { addresses: { "funding-bill": "b", "new-slug": "a" } });
    assert.deepEqual(await expire(() => expireChangedDocumentPages(check)),
        [documentAddressTag("funding-bill"), documentAddressTag("new-slug")]);
    current = { ...current, aliases: "b" };
    assert.deepEqual(await expire(() => expireChangedDocumentPages(check)),
        ["bylaws", "constitution", "rules"].map(documentAddressTag));
    current = { ...current, passed: "b" };
    assert.deepEqual(await expire(() => expireChangedDocumentPages(check)), [PASSED_LEGISLATION_TAG]);
    assert.deepEqual(await expire(() => expireChangedDocumentPages(check)), [], "a second check with no change expires nothing");
    // A check that cannot read expires everything, and keeps the old hashes.
    failing = true;
    const kept = stored;
    assert.deepEqual(await expire(() => expireChangedDocumentPages(check)), [DOCUMENT_PAGES_TAG]);
    assert.equal(stored, kept);
    failing = false;
    // A new hash version, or more changes than are worth a tag each, expire everything.
    assert.equal(documentPageChanges(prints({ detail: "1" }), { ...prints({ detail: "1" }), version: 2 }).all, true);
    const many = Object.fromEntries(Array.from({ length: MAX_TARGETED_EXPIRIES + 1 }, (_, index) => [`d${index}`, "1"]));
    assert.equal(documentPageChanges(prints({}), prints(many)).all, true);
    assert.equal(documentPageChanges(prints({}), prints({ d1: "1" })).all, false);
    // Passage and addresses carry the document pages' tag, so expiring every page takes them too.
    const passedEntry = [...entries.values()].find(entry => entry.tags.includes(PASSED_LEGISLATION_TAG));
    if (passedEntry) assert.ok(passedEntry.tags.includes(DOCUMENT_PAGES_TAG));
    const beforeInvalidation = reads;
    await getRecentActivity();
    await getContactDirectory(114);
    assert.ok(reads > beforeInvalidation, "archive invalidation must refresh derived data");

    const beforeExpiry = reads;
    clock += ARCHIVE_CACHE_SECONDS + 1;
    await getRecentActivity();
    await getContactDirectory(114);
    assert.ok(reads > beforeExpiry, "TTL must pick up CLI updates without a sync webhook");
    for (const filter of filters) {
        const before = reads;
        await filter(114);
        assert.equal(reads, before + 1, "filter TTL must pick up CLI updates");
    }
    clock += DIRECTORY_CACHE_SECONDS + 1;
    const beforeDirectoryExpiry = directoryReads;
    await getContactDirectory(114);
    assert.equal(directoryReads, beforeDirectoryExpiry + 1, "directory fallback TTL must pick up CLI updates");
    process.env.JHUSGA_DATA_MODE = "demo";
    const beforeDemo = reads;
    await getRecentActivity();
    await getContactDirectory();
    for (const filter of filters) await filter(114);
    assert.equal(reads, beforeDemo, "demo mode must bypass live cached data and database reads");
    console.log("all archive cache checks passed");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
