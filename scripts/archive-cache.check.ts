import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";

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
    } = await import("../lib/archive-cache");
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

    const expire = (run: () => void) => {
        const recorded = { incrementalCache: backend, pendingRevalidatedTags: [] as { tag: string; profile: unknown }[] };
        workAsyncStorage.run(recorded as unknown as Parameters<typeof workAsyncStorage.run>[0], run);
        for (const { profile } of recorded.pendingRevalidatedTags) assert.deepEqual(profile, { expire: 0 });
        const tags = recorded.pendingRevalidatedTags.map(({ tag }) => tag);
        for (const [key, entry] of entries) {
            if (entry.tags.some(tag => tags.includes(tag))) entries.delete(key);
        }
        return tags;
    };
    // A run still going expires the lists, not the document pages.
    assert.deepEqual(expire(() => invalidateAfterSyncSlice("more")), [ARCHIVE_CACHE_TAG]);
    assert.deepEqual(expire(() => invalidateAfterSyncSlice("busy")), [ARCHIVE_CACHE_TAG]);
    assert.equal((await getDocument("detail"))?.content, original, "a slice mid-run must leave document pages cached");
    // Another document's refresh leaves this one cached; its own expires it.
    assert.deepEqual(expire(() => invalidateDocument("different-id")), [documentCacheTag("different-id")]);
    assert.equal((await getDocument("detail"))?.content, original, "refreshing one document must leave the others cached");
    assert.deepEqual(expire(() => invalidateDocument("detail")), [documentCacheTag("detail")]);
    assert.equal((await getDocument("detail"))?.content, detail.content, "a refresh that changed a document refreshes its text");
    // The end of a run, however it ends, expires every document page.
    for (const outcome of ["finished", "failed", undefined]) {
        detail.content = `Published funding bill, ${outcome ?? "threw"}.`;
        assert.deepEqual(expire(() => invalidateAfterSyncSlice(outcome)), [ARCHIVE_CACHE_TAG, DOCUMENT_PAGES_TAG]);
        assert.equal((await getDocument("detail"))?.content, detail.content, "the end of a sync run refreshes document text");
    }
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
