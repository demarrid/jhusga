import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { LEGISLATION_EDITIONS } from "@/config/legislation-editions";
import { prisma } from "@/lib/prisma";
import type { DocumentFingerprints } from "@/lib/document-page-changes";

/**
 * Reads the hashes lib/document-page-changes.ts compares, and keeps the last
 * set beside the Next cache they describe.
 *
 * One SQL statement hashes, for every document, the reads behind its page in
 * server/documents.ts (loadDocument), server/document-versions.ts and
 * lib/document-media.ts: its own row, its filed copies, annotations,
 * contributors and their names, links both ways with the linked documents'
 * names, summary and citations, published versions with their text and
 * images, the agenda or minutes it is paired with, agenda mappings, the
 * amendment check on a held edit, and the other edition of reviewed
 * legislation. A change to any of them changes the hash. `lastSyncedAt` is left
 * out: a page does not show it, and a forced run touches it on every file.
 *
 * When you change what a document page reads, change the statement to match
 * and bump FINGERPRINT_VERSION, which expires every page once.
 */
export const FINGERPRINT_VERSION = 1;

/**
 * Beside the Data Cache it describes: a build keeps both, and a wiped cache
 * takes the hashes with it, so the next check expires everything, which is
 * then empty anyway. Without a file the check expires everything too.
 */
function storePath(): string {
    return process.env.DOCUMENT_FINGERPRINTS_FILE
        ?? path.join(process.cwd(), ".next", "cache", "document-page-fingerprints.json");
}

const short = (hash: string) => hash.slice(0, 16);

type Row = { scope: string; key: string; hash: string };

export async function readDocumentFingerprints(): Promise<DocumentFingerprints> {
    const drafts = LEGISLATION_EDITIONS.map((edition) => edition.draftFileId as string);
    const finals = LEGISLATION_EDITIONS.map((edition) => edition.finalFileId as string);
    const rows = await prisma.$queryRaw<Row[]>`
        WITH card AS (
            SELECT id, md5(row(slug, title, "displayTitle", kind, "sessionNumber")::text) AS h FROM "Document"
        ),
        redacted AS (SELECT "documentId", status FROM "DocumentRedactedSource"),
        own AS (
            SELECT d.id, md5(row(d.slug, d."driveFileId", d.title, d."displayTitle", d.description, md5(d.content),
                d.kind, d."folderPath", d."discoveredVia", d."matchedPhrases", d.source, d."sessionNumber",
                d."lineageKey", d."driveCreatedTime", d."driveModifiedTime", d."datedAt", d."aiDateValue",
                d."meetingRole", d."meetingKey", d."mimeType", d."driveOwnerName", d."driveLastEditorName",
                d."reviewState", d."heldReason", d."heldRevisionId", d."anyoneCanEdit", d."duplicateOfId",
                r.status)::text) AS h
            FROM "Document" d LEFT JOIN redacted r ON r."documentId" = d.id
        ),
        copies AS (
            SELECT d."duplicateOfId" AS id, md5(string_agg(row(d.id, d."driveFileId", d.source, md5(d.content),
                d."discoveredVia", d."mimeType", d."folderPath", r.status)::text, '|' ORDER BY d."driveFileId", d.id)) AS h
            FROM "Document" d LEFT JOIN redacted r ON r."documentId" = d.id
            WHERE d."duplicateOfId" IS NOT NULL GROUP BY 1
        ),
        annotations AS (
            SELECT "documentId" AS id, md5(string_agg(row(id, "startOffset", "endOffset")::text, '|' ORDER BY id)) AS h
            FROM "DocumentAnnotation" WHERE "orphanedAt" IS NULL GROUP BY 1
        ),
        contributors AS (
            SELECT c."documentId" AS id, md5(string_agg(row(c.role, c.note, c.evidence, a.id, a.name)::text, '|'
                ORDER BY c.role, a.id)) AS h
            FROM "DocumentContributor" c JOIN "HopkinsAffiliate" a ON a.id = c."hopkinsAffiliateId" GROUP BY 1
        ),
        links_out AS (
            SELECT r."fromDocumentId" AS id, md5(string_agg(row(r.ordinal, r."anchorText", r."toDocumentId", k.h)::text, '|'
                ORDER BY r.ordinal, r."toDocumentId")) AS h
            FROM "DocumentReference" r JOIN card k ON k.id = r."toDocumentId" GROUP BY 1
        ),
        links_in AS (
            SELECT r."toDocumentId" AS id, md5(string_agg(row(r."fromDocumentId", k.h)::text, '|' ORDER BY r."fromDocumentId")) AS h
            FROM "DocumentReference" r JOIN card k ON k.id = r."fromDocumentId" GROUP BY 1
        ),
        summaries AS (
            SELECT s."documentId" AS id, md5(row(s.content, s.status, s.model, s."generatedAt", (
                SELECT string_agg(row(c.ordinal, c."annotationId", a.content, a."orphanedAt")::text, '|' ORDER BY c.ordinal, c."annotationId")
                FROM "DocumentSummaryCitation" c JOIN "DocumentAnnotation" a ON a.id = c."annotationId"
                WHERE c."summaryId" = s.id))::text) AS h
            FROM "DocumentSummary" s
        ),
        revisions AS (SELECT "documentId" AS id, count(*)::text AS h FROM "DocumentRevision" GROUP BY 1),
        versions AS (
            SELECT rv."documentId" AS id, md5(string_agg(row(v.id, v."revisionId", v."sourceModifiedTime", v."observedAt",
                rv.title, rv."editorName", md5(rv.content), m."contentHash", m."smallCaps"::text, m.superscript::text, (
                    SELECT string_agg(row(i.id, i.ordinal, i."offset", i."inline", i.alt, i.width, i.height, md5(i.bytes))::text, '|'
                        ORDER BY i.ordinal)
                    FROM "DocumentImage" i WHERE i."versionId" = v.id))::text, '|' ORDER BY v.id)) AS h
            FROM "DocumentVersion" v
            JOIN "DocumentRevision" rv ON rv.id = v."revisionId"
            LEFT JOIN "DocumentMedia" m ON m."versionId" = v.id
            WHERE v.status = 'published' GROUP BY 1
        ),
        clearances AS (
            SELECT d.id, (SELECT a.reason FROM "AmendmentClearance" a
                WHERE a."documentId" = d.id AND a."revisionId" = d."heldRevisionId"
                ORDER BY a."checkedAt" DESC LIMIT 1) AS h
            FROM "Document" d WHERE d."reviewState" = 'held' AND d."heldRevisionId" IS NOT NULL
        ),
        mappings AS (
            SELECT split_part(key, '.', 2) AS id, md5(string_agg(row(key, status, "promptHash", md5(content))::text, '|' ORDER BY key)) AS h
            FROM "GeneratedSection" WHERE key LIKE 'minutes-agenda.%' GROUP BY 1
        ),
        -- The pairing query in loadDocument: same session and kind, and the
        -- same meeting key or date. Its agenda links are that document's links.
        counterparts AS (
            SELECT d.id, md5(string_agg(row(o.id, k.h, md5(o.content), o."folderPath", o."datedAt", o."driveCreatedTime",
                o."createdAt", o."meetingKey", o."meetingRole", lo.h)::text, '|' ORDER BY o.id)) AS h
            FROM "Document" d
            JOIN "Document" o ON o.id <> d.id AND o.kind = d.kind AND o."sessionNumber" IS NOT DISTINCT FROM d."sessionNumber"
                AND ((d."meetingKey" <> '' AND o."meetingKey" = d."meetingKey") OR (d."datedAt" IS NOT NULL AND o."datedAt" = d."datedAt"))
            JOIN card k ON k.id = o.id
            LEFT JOIN links_out lo ON lo.id = o.id
            GROUP BY d.id
        ),
        editions AS (
            SELECT d.id, md5(string_agg(row(o.id, o.slug, o."driveFileId", md5(o.content), o."reviewState")::text, '|'
                ORDER BY o."driveFileId", o.id)) AS h
            FROM unnest(${drafts}::text[], ${finals}::text[]) AS e(draft, final)
            JOIN "Document" d ON d."driveFileId" IN (e.draft, e.final)
            JOIN "Document" o ON o."driveFileId" IN (e.draft, e.final)
            GROUP BY d.id
        )
        SELECT 'document' AS scope, own.id AS key, md5(row(own.h, copies.h, annotations.h, contributors.h, links_out.h,
            links_in.h, summaries.h, revisions.h, versions.h, clearances.h, mappings.h, counterparts.h, editions.h)::text) AS hash
        FROM own
        LEFT JOIN copies ON copies.id = own.id
        LEFT JOIN annotations ON annotations.id = own.id
        LEFT JOIN contributors ON contributors.id = own.id
        LEFT JOIN links_out ON links_out.id = own.id
        LEFT JOIN links_in ON links_in.id = own.id
        LEFT JOIN summaries ON summaries.id = own.id
        LEFT JOIN revisions ON revisions.id = own.id
        LEFT JOIN versions ON versions.id = own.id
        LEFT JOIN clearances ON clearances.id = own.id
        LEFT JOIN mappings ON mappings.id = own.id
        LEFT JOIN counterparts ON counterparts.id = own.id
        LEFT JOIN editions ON editions.id = own.id
        UNION ALL
        -- loadDocumentAddress: an id, or a slug current or retired, resolves to
        -- the copy kept.
        SELECT 'address', lower(d.id), md5(row(coalesce(k.id, d.id), CASE WHEN k.id IS NULL THEN d.slug ELSE k.slug END)::text)
        FROM "Document" d LEFT JOIN "Document" k ON k.id = d."duplicateOfId"
        UNION ALL
        SELECT 'address', lower(s.slug), md5(row(coalesce(k.id, d.id), CASE WHEN k.id IS NULL THEN d.slug ELSE k.slug END)::text)
        FROM "DocumentSlug" s JOIN "Document" d ON d.id = s."documentId" LEFT JOIN "Document" k ON k.id = d."duplicateOfId"
        UNION ALL
        -- loadAliasTarget chooses among these.
        SELECT 'aliases', '', md5(coalesce(string_agg(row(id, slug, title, "displayTitle", kind, "folderPath", "datedAt",
            "driveModifiedTime", "reviewState", content = '')::text, '|' ORDER BY id), ''))
        FROM "Document" WHERE kind IN ('bill.senate_rules', 'guiding.bylaws', 'guiding.constitution')`;

    const fingerprints: DocumentFingerprints = { version: FINGERPRINT_VERSION, documents: {}, addresses: {}, aliases: "", passed: "" };
    for (const row of rows) {
        if (row.scope === "document") fingerprints.documents[row.key] = short(row.hash);
        else if (row.scope === "address") fingerprints.addresses[row.key] = short(row.hash);
        else if (row.scope === "aliases") fingerprints.aliases = short(row.hash);
    }
    const { loadPassedLegislationIds } = await import("@/server/activity");
    const passed = [...await loadPassedLegislationIds()].sort();
    fingerprints.passed = short(createHash("sha256").update(passed.join("|")).digest("hex"));
    return fingerprints;
}

export async function readStoredFingerprints(): Promise<DocumentFingerprints | null> {
    try {
        const stored = JSON.parse(await readFile(storePath(), "utf8")) as DocumentFingerprints;
        return stored && typeof stored === "object" && stored.documents && stored.addresses ? stored : null;
    } catch {
        return null;
    }
}

export async function storeFingerprints(fingerprints: DocumentFingerprints): Promise<void> {
    const file = storePath();
    await mkdir(path.dirname(file), { recursive: true });
    // Written whole then renamed, so a crash never leaves half a file to compare against.
    const partial = `${file}.${process.pid}.tmp`;
    await writeFile(partial, JSON.stringify(fingerprints));
    await rename(partial, file);
}
