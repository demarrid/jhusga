import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { releaseHold, requiresReview } from "../lib/release-review";
import { publicArchiveData, publicRevision } from "../lib/public-archive";
import { renderDocument } from "../lib/render";

async function main() {
    delete process.env.JHUSGA_DATA_MODE;
    delete process.env.ARCHIVE_PUBLICATION_APPROVALS;
    const marker = "SyntheticPrivateLocation000001";
    const source = "https://drive.google.com/file/d/" + marker + "/view";
    const safe = (value: unknown) => assert.ok(!JSON.stringify(value).includes(marker));
    const title = "Transportation bill";
    const content = "A funding proposal.";
    assert.equal(releaseHold("fixture", title, content), null);
    const digest = releaseHold("fixture", title, content, ["review"])!;
    assert.ok(digest);
    process.env.ARCHIVE_PUBLICATION_APPROVALS = digest;
    assert.equal(releaseHold("fixture", title, content, ["review"]), null);
    assert.ok(releaseHold("fixture", title, content + " changed", ["review"]));
    for (const name of ["W-9", "Medical record", "Disciplinary case", "Survey responses", "Private correspondence", "Passport"]) {
        assert.ok(requiresReview(name, content));
    }
    const agenda = "[minutes](" + source + ")";
    safe(publicArchiveData({ agendaOutline: renderDocument(agenda, []), citation: source, linkedUrls: [source] }));
    safe(publicRevision(agenda + " https://example.sharepoint.com/" + marker, title));
    const row = {
        id: "doc", slug: "doc", title, displayTitle: "", source, content: agenda, description: source,
        discoveredVia: "walk", kind: "bill.funding", driveFileId: marker, sessionNumber: 114,
        folderPath: "", createdAt: new Date(), datedAt: null, driveModifiedTime: null, driveCreatedTime: null,
        lastSyncedAt: new Date(), meetingRole: "", meetingKey: "", lineageKey: "",
        summary: { content: source, status: "fresh", model: "model", generatedAt: new Date(), citations: [] },
        documentAnnotations: [], contributors: [], referencesIn: [], referencesOut: [], _count: { revisions: 1 },
        redactedSource: null as null | { status: string }, reviewState: "published",
        revisions: [{ title, content: "Clean snapshot" }], duplicateOfId: null,
    };
    const duplicate = { ...row, id: "duplicate", duplicateOfId: row.id, mimeType: "text/plain" };
    let listing = true;
    const cache = new Map();
    Object.assign(globalThis, { AsyncLocalStorage, __incrementalCache: {
        generateSimpleCacheKey: async (key: string) => key,
        get: async (key: string) => cache.has(key) ? { value: cache.get(key), isStale: false } : null,
        set: async (key: string, value: unknown) => cache.set(key, value),
    }, prisma: {
        document: {
            findUnique: async () => ({ ...row, duplicates: [duplicate] }),
            findMany: async ({ select }: { select: Record<string, unknown> }) => {
                if (select.revisions) return [row, duplicate];
                if (!listing) return [];
                assert.ok(!select.source);
                return [row];
            },
        },
        documentMedia: { findFirst: async () => null },
        documentSummary: { findMany: async () => [] },
        documentVersion: { findFirst: async () => ({ revision: { title, content: "Earlier version " + source } }) },
        documentRedactedSource: { findFirst: async () => null },
    } });
    const { getDocumentPage, loadDocument } = await import("../server/documents");
    const { GET } = await import("../app/api/documents/[documentId]/original/route");
    const open = async () => GET(new Request("https://example.test"), { params: Promise.resolve({ documentId: "doc" }) });
    const first = await getDocumentPage({});
    assert.equal(first.documents.length, 1);
    assert.ok(!("source" in first.documents[0]));
    safe(first);
    safe(await getDocumentPage({}));
    safe(await getDocumentPage({ query: "bill" }));
    listing = false;
    assert.equal((await open()).status, 302);
    for (const status of ["pending", "approved", "withdrawn"]) {
        row.redactedSource = { status };
        for (const version of [undefined, "old"]) {
            const view = await loadDocument(row.id, version);
            safe(view);
            assert.equal(view?.source, status === "approved" ? "/api/documents/doc/source" : "");
            assert.equal(view?.filedCopies?.[0].sourceHref, null);
        }
        assert.equal((await open()).status, 404);
    }
    row.redactedSource = null;
    duplicate.redactedSource = { status: "pending" };
    assert.equal((await open()).status, 404);
    duplicate.redactedSource = null;
    row.revisions[0].content = "[REDACTED: home address]";
    assert.equal((await open()).status, 404);
    console.log("Source restrictions, listings, cached reads, revisions, duplicates and release decisions passed.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
