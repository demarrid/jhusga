import { AsyncLocalStorage } from "node:async_hooks";
import assert from "node:assert/strict";
import { mergeUnchangedVersions, selectDocumentVersion, sortVersionOccurrences, versionCutoffDate, versionDay, versionOptions } from "../lib/document-versions";

import type { Prisma } from "@prisma/client";

const options = versionOptions([
    { id: "before", modifiedAt: "2026-10-31T20:00:00Z", observedAt: "2026-11-02T12:00:00Z" },
    { id: "end-of-day", modifiedAt: "2026-11-01T03:59:59Z", observedAt: "2026-11-02T12:01:00Z" },
    { id: "after", modifiedAt: "2026-11-01T04:00:00Z", observedAt: "2026-11-02T12:02:00Z" },
]);
const dated = new Date("2026-10-31T12:00:00Z");
assert.equal(selectDocumentVersion(options, dated)?.selected.id, "end-of-day");
assert.equal(selectDocumentVersion(options, null)?.selected.id, "after");
assert.equal(selectDocumentVersion(options, dated, "latest")?.selected.id, "after");
assert.equal(selectDocumentVersion(options, dated, "before")?.selected.id, "before");
assert.equal(selectDocumentVersion(options, dated, "private-version"), null);
assert.equal(selectDocumentVersion([], dated), null);
assert.equal(selectDocumentVersion(options, new Date("2026-10-30T12:00:00Z"))?.selected.id, "before");
assert.equal(selectDocumentVersion(options, new Date("2026-10-30T12:00:00Z"))?.missingDatedVersion, true);
assert.match(options[0].label, /4:00:00 PM EDT/);
assert.equal(versionDay("2026-11-02T04:59:59Z"), "2026-11-01", "fall-back day includes the extra hour");
assert.equal(versionDay("2026-11-02T05:00:00Z"), "2026-11-02");
assert.equal(versionDay("2026-03-09T03:59:59Z"), "2026-03-08", "spring-forward day uses EDT");
assert.equal(versionDay("2026-03-09T04:00:00Z"), "2026-03-09");
const unknownTime = versionOptions([{ id: "saved", modifiedAt: null, observedAt: "2026-10-31T16:00:00Z" }]);
assert.match(unknownTime[0].label, /first saved/);
assert.equal(selectDocumentVersion(unknownTime, dated)?.missingDatedVersion, false);
const anchor = new Date("2026-06-01T12:00:00Z");
assert.equal(versionCutoffDate({ id: "session", datedAt: anchor, aiDateValue: "2026/2027" }), null, "a session range is not a day");
assert.equal(versionCutoffDate({ id: "year", datedAt: anchor, aiDateValue: "2026" }), null);
assert.equal(versionCutoffDate({ id: "day", datedAt: anchor, aiDateValue: "2026-06-01" }), anchor);
assert.equal(versionCutoffDate({ id: "stated", datedAt: anchor }), anchor);
assert.equal(selectDocumentVersion(options, versionCutoffDate({ id: "session", datedAt: anchor, aiDateValue: "2026/2027" }))?.selected.id, "after");

// A save that changed neither text nor images folds into the save before it.
const save = (id: string, revisionId: string, day: string, mediaHash: string | null = null) =>
    ({ id, revisionId, mediaHash, sourceModifiedTime: new Date(`2026-${day}T12:00:00Z`), observedAt: new Date(`2026-${day}T12:00:00Z`) });
const saves = sortVersionOccurrences([
    save("comment", "A", "11-18"), save("written", "A", "10-06"), save("edit", "B", "11-20"),
    save("revert", "A", "11-21"), save("image", "A", "11-22", "picture"), save("image-comment", "A", "11-23", "picture"),
]);
const merged = mergeUnchangedVersions(saves);
assert.deepEqual(merged.kept.map(row => row.id), ["written", "edit", "revert", "image"],
    "comment-only saves fold back; a reversion and an image-only edit stay versions");
assert.equal(merged.aliases.get("comment"), "written");
assert.equal(merged.aliases.get("image-comment"), "image");

type Occurrence = { id: string; revisionId: string; sourceModifiedTime: Date | null; observedAt: Date; status: string };
async function main() {
    Object.assign(globalThis, { AsyncLocalStorage });
    const { recordDocumentVersion } = await import("../lib/document-version-history");
    const occurrences = new Map<string, Occurrence>();
    const tx = { documentVersion: { upsert: async ({ where, create, update }: {
        where: { id: string }; create: Occurrence; update: Partial<Occurrence>;
    }) => {
        const row = occurrences.get(where.id);
        occurrences.set(where.id, row ? { ...row, ...update } : create);
    } } } as unknown as Prisma.TransactionClient;
    await recordDocumentVersion(tx, "snapshot-A", new Date("2026-10-29T12:00:00Z"), "published");
    await recordDocumentVersion(tx, "snapshot-B", new Date("2026-10-30T12:00:00Z"), "published");
    await recordDocumentVersion(tx, "snapshot-A", new Date("2026-10-31T12:00:00Z"), "published");
    await recordDocumentVersion(tx, "snapshot-A", new Date("2026-10-31T12:00:00Z"), "held");
    assert.equal(occurrences.size, 3, "A -> B -> A keeps both occurrences of A; retries are idempotent");
    assert.ok([...occurrences.values()].every(row => row.status === "published"));

    const current = {
        id: "document", driveFileId: "file", title: "Current title", displayTitle: "Current title",
        content: "# Current\n\nAccepted text", kind: "bill", folderPath: "", sessionNumber: 114,
        description: "Current description", lineageKey: "", discoveredVia: "walk", matchedPhrases: "",
        source: "https://example.test/document", driveCreatedTime: dated, driveModifiedTime: new Date("2026-11-01T18:00:00Z"),
        datedAt: dated, lastSyncedAt: new Date("2026-11-01T19:00:00Z"), meetingRole: "", meetingKey: "",
        mimeType: "text/plain", driveOwnerName: null, driveLastEditorName: "Current editor",
        reviewState: "held", heldRevisionId: "held-snapshot", heldReason: "Changed text", anyoneCanEdit: false,
        documentAnnotations: [{ id: "current-annotation", startOffset: 0, endOffset: 9 }],
        contributors: [], referencesOut: [], referencesIn: [], duplicates: [], _count: { revisions: 4 },
        summary: { content: "Summary of current text", status: "fresh", model: "fixture", generatedAt: dated, citations: [] },
    };
    const rows = [
        { id: "old", revisionId: "rev-old", status: "published", sourceModifiedTime: new Date("2026-10-31T20:00:00Z"), observedAt: dated,
            revision: { documentId: "document", content: "# Earlier\n\nEarlier text", title: "Earlier title", editorName: "Earlier editor" } },
        { id: "new", revisionId: "rev-new", status: "published", sourceModifiedTime: new Date("2026-11-01T18:00:00Z"), observedAt: dated,
            revision: { documentId: "document", content: current.content, title: current.title, editorName: "Current editor" } },
        { id: "held", revisionId: "rev-held", status: "held", sourceModifiedTime: new Date("2026-11-02T18:00:00Z"), observedAt: dated,
            revision: { documentId: "document", content: "Do not expose", title: "Held", editorName: "" } },
        { id: "rejected", revisionId: "rev-rejected", status: "rejected", sourceModifiedTime: new Date("2026-11-03T18:00:00Z"), observedAt: dated,
            revision: { documentId: "document", content: "Do not expose", title: "Rejected", editorName: "" } },
        { id: "foreign", revisionId: "rev-foreign", status: "published", sourceModifiedTime: dated, observedAt: dated,
            revision: { documentId: "another-document", content: "Other document", title: "Other", editorName: "" } },
    ];
    type Where = { id?: string; status: string; revision: { documentId: string } };
    const matches = (row: typeof rows[number], where: Where) => row.status === where.status
        && row.revision.documentId === where.revision.documentId && (!where.id || row.id === where.id);
    let reads = 0;
    Object.assign(globalThis, { prisma: {
        document: { findUnique: async () => { reads++; return structuredClone(current); }, findMany: async () => [] },
        documentVersion: {
            findMany: async ({ where }: { where: Where }) => { reads++; return rows.filter(row => matches(row, where)); },
            findFirst: async ({ where }: { where: Where }) => rows.find(row => matches(row, where)) ?? null,
        },
        documentMedia: { findFirst: async () => null },
        amendmentClearance: { findFirst: async () => null },
    } });
    const { loadVersionedDocument: getVersionedDocument, getLatestPublishedVersionId } = await import("../server/document-versions");
    const { loadDocument } = await import("../server/documents");
    const historical = await getVersionedDocument("document");
    assert.equal(historical?.selected.id, "old");
    assert.equal(historical?.document.content, "# Earlier\n\nEarlier text");
    assert.equal(historical?.document.restatement, null);
    assert.equal(historical?.document.driveTitle, "Earlier title");
    assert.ok(!JSON.stringify(historical?.document.blocks).includes("current-annotation"));
    assert.deepEqual(historical?.options.map(row => row.id), ["old", "new"]);
    for (const id of ["held", "rejected", "foreign", "nonexistent"]) {
        assert.equal(await getVersionedDocument("document", id), null);
        assert.equal(await loadDocument("document", id), null, "direct historical reads also enforce publication and document ownership");
    }
    assert.equal(await getLatestPublishedVersionId("document"), "new", "refresh uses published versions only");
    const latest = await getVersionedDocument("document", "latest");
    assert.equal(latest?.selected.id, "new");
    assert.equal(latest?.historical, false);
    assert.equal(latest?.document.restatement?.content, current.summary.content);
    assert.ok(latest?.document.heldNotice, "held source warning remains visible");
    current.discoveredVia = "archive";
    assert.equal(await getLatestPublishedVersionId("document"), "latest");
    current.datedAt = new Date("1978-10-31T12:00:00Z");
    assert.equal((await getVersionedDocument("document"))?.selected.id, "latest", "archive OCR corrections default to the latest transcription");
    assert.equal((await getVersionedDocument("document", "old"))?.selected.id, "latest", "archive historical URLs cannot reopen obsolete OCR");
    current.discoveredVia = "walk";
    current.datedAt = dated;
    // Legacy exports kept unlabeled image definitions after losing their markers.
    const image = "data:image/png;base64,aGVsbG8=";
    rows[1].revision.content = `${current.content}\n\n: <${image}>`;
    const withImages = await getVersionedDocument("document", "new");
    assert.equal(withImages?.historical, false);
    assert.equal(withImages?.document.restatement?.content, current.summary.content);
    assert.equal(withImages?.document.content, current.content, "summary citation offsets retain their source text");
    rows[0].revision.content += `\n\n[image1]: <${image}>`;
    const oldImages = await getVersionedDocument("document", "old");
    assert.equal(oldImages?.historical, true);
    assert.equal(oldImages?.document.restatement, null);

    Object.assign(globalThis, { AsyncLocalStorage });
    const entries = new Map<string, unknown>();
    Object.assign(globalThis, { __incrementalCache: {
        generateSimpleCacheKey: async (key: string) => key,
        get: async (key: string) => entries.has(key) ? { value: entries.get(key), isStale: false } : null,
        set: async (key: string, value: unknown) => { entries.set(key, value); },
    } });
    const { getVersionedDocument: cachedView, getDocumentVersionContent } = await import("../server/document-versions");
    const cold = await cachedView("document", "old");
    const coldReads = reads;
    const warm = await cachedView("document", "old");
    assert.equal(reads, coldReads, "warm versioned page must perform no document/version-list reads");
    assert.equal(warm?.document.content, cold?.document.content);
    assert.ok(warm?.document.driveModifiedTime instanceof Date);
    assert.ok(warm?.document.datedAt instanceof Date);
    assert.equal((await cachedView("document", "new"))?.selected.id, "new", "versions have separate cache keys");
    assert.equal(await cachedView("document", "foreign"), null, "cache never bypasses publication/ownership");
    assert.equal(await getDocumentVersionContent(warm!.document, "foreign"), null);
    rows.push({ ...rows[1], id: "comment-only", sourceModifiedTime: new Date("2026-11-04T12:00:00Z") });
    assert.equal(await getLatestPublishedVersionId("document"), "new", "a save with unchanged text is not a new version");
    entries.clear();
    const folded = await cachedView("document", "comment-only");
    assert.equal(folded?.selected.id, "new", "a link to a folded save opens the version it folded into");
    assert.deepEqual(folded?.options.map(row => row.id), ["old", "new"]);
    await cachedView("document", "new"); // Re-warm for the cache check below.
    rows.push({ ...rows[1], id: "newest", revisionId: "rev-newest", sourceModifiedTime: new Date("2026-11-05T12:00:00Z") });
    assert.equal(await getLatestPublishedVersionId("document"), "newest", "refresh ID bypasses a warm page cache");
    assert.notEqual((await cachedView("document", "new"))?.latest.id, "newest");
    entries.clear(); // Simulate the archive tag invalidation performed after a changed refresh.
    assert.equal((await cachedView("document", "new"))?.latest.id, "newest");
    console.log("Document version checks passed: date defaults, DST, reversions, publication, scoping and summaries.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
