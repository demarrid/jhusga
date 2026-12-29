import {manualArchiveIds} from "@/lib/manual-archive";
import { releaseHold, requiresReview } from "@/lib/release-review";
import { redactCapturedDocument, saveDocumentMedia } from "@/lib/document-media";
import { isPersonalDocument, redactPersonalData } from "@/lib/archive-redaction";
import { recordDocumentVersion } from "@/lib/document-version-history";
import { type AdministratorResult } from "@/lib/administrator-lookup";
import { reconcileMeetingDates } from "@/lib/meeting-dates";
import { createHash } from "node:crypto";
import { pdfOcrSettled } from "@/lib/pdf-ocr";

import { SESSION_NUMBER } from "@/config/sga";
import { inferAccountFromDocuments, matchAccount } from "@/lib/accounts";
import { findQuote } from "@/lib/anchor";
import { bodyForDocument } from "@/lib/bodies";
import { extractContributors, UNIVERSITY_OFFICE } from "@/lib/contributors";
import { assessChange, isGoverning } from "@/lib/integrity";
import { driveFileIdFrom, extractDocumentLinks, resolveReferences } from "@/lib/links";
import { meetingFor, documentMeetingRole } from "@/lib/meetings";
import { resolveAffiliates } from "@/lib/names";
import { validatePersonMentions } from "@/lib/person-validation";
import { documentPeople } from "@/lib/people-extraction-cache";
import { findReviewedMentions, loadReviewedRoster, REVIEWED_SOURCE } from "@/lib/reviewed-administrators";
import { standardTitles } from "@/lib/titles";
import { isAttendanceSheetName } from "@/lib/attendance";
import { isDirectorySheetName } from "@/lib/directory";
import { linkedSession } from "@/lib/identity";
import { resolveRecordedDate } from "@/lib/document-date-ai";
import {
    GOOGLE_DOC_MIME,
    GOOGLE_SHEET_MIME,
    GOOGLE_SLIDES_MIME,
    type DriveFile,
    type WalkedFile,
    driveViewLink,
    exportDocxAsText,
    exportDocumentAsMarkdown,
    exportDocumentWithMedia,
    exportPdfAsText,
    exportPresentationAsText,
    exportSpreadsheetAsCsv,
    getFile,
    getFileOwner,
    isDocxFile,
    isPdfFile,
} from "@/lib/drive";
import {
    exportSharePointAsText,
    getSharePointFile,
    isSharePointFileId,
} from "@/lib/sharepoint";
import { PREFERRED_VOTING_RECORD_FILE } from "@/lib/bill-votes";
import { LEGISLATION_EDITIONS } from "@/config/legislation-editions";
import { DOCUMENT_DUPLICATES } from "@/config/document-duplicates";
import { duplicateTargets } from "@/lib/duplicates";
import { SECONDARY_KINDS, classifyDocument, isDocumentKind } from "@/lib/kinds";
import { lineageKeyFor } from "@/lib/lineage";
import { deriveDescription } from "@/lib/markdown";
import { prisma } from "@/lib/prisma";
import { indexDocumentPassages } from "@/lib/search";

/**
 * Reconciling the database against the SGA master Drive folder.
 *
 * Safe to run repeatedly: documents are keyed on their Drive file ID, and a
 * document whose content hash is unchanged costs one metadata call and no
 * writes. Only genuinely changed documents trigger a re-export, a new
 * revision, and re-anchoring of the citations that point into them.
 */

function hashContent(content: string): string {
    return createHash("sha256").update(content).digest("hex");
}

/** A document stored with no text at all. */
const EMPTY_CONTENT_HASH = hashContent("");

export type SyncSummary = {
    syncRunId: string;
    filesSeen: number;
    documentsCreated: number;
    documentsUpdated: number;
    documentsUnchanged: number;
    /**
     * Documents whose new text was stored but not published, because the
     * change was large enough to want a human. See lib/integrity.ts.
     */
    documentsHeld: number;
    /** How many of the written documents belong to a prior session. */
    documentsArchived: number;
    /** Documents reached by following a link rather than by the folder walk. */
    documentsLinkedIn: number;
    /** Documents that state a date of their own, rather than leaving Drive's. */
    documentsDated: number;
    annotationsOrphaned: number;
    sectionsInvalidated: number;
    /** People linked to documents by the contributor parser. */
    contributorsLinked: number;
    /** Links between two stored documents. */
    referencesLinked: number;
    /** Meetings where both an agenda and its minutes were found. */
    meetingsPaired: number;
    /** Drive accounts resolved onto a known person. */
    driveAccountsLinked: number;
    /** Sessions with at least one document whose published text changed. */
    sessionsChanged: number[];
    /** New or changed native meeting documents; filtered to published minutes after classification. */
    revisionAuthorFileIds: string[];
    revisionAuthors: { imported: number; failed: number; skipped: number };
    /**
     * Milliseconds each phase took, summed over every invocation that worked
     * on it. This is how to see which phase is eating the run.
     */
    timings: Record<string, number>;
};

/**
 * Re-locate every citation into a document whose text just changed.
 *
 * Quotes that survive get fresh offsets. Quotes that no longer appear are
 * marked orphaned and the sections citing them are flagged stale, which is the
 * mechanism that makes an amendment visible on the site instead of leaving a
 * confidently wrong summary in place.
 */
export async function reanchorDocument(
    documentId: string,
    content: string,
): Promise<{ orphaned: number; sectionsInvalidated: number }> {
    const annotations = await prisma.documentAnnotation.findMany({
        where: { documentId },
        select: { id: true, content: true, orphanedAt: true },
    });

    const orphanedIds: string[] = [];

    for (const annotation of annotations) {
        const anchor = findQuote(content, annotation.content);

        if (anchor) {
            await prisma.documentAnnotation.update({
                where: { id: annotation.id },
                data: {
                    startOffset: anchor.startOffset,
                    endOffset: anchor.endOffset,
                    orphanedAt: null,
                },
            });
            continue;
        }

        orphanedIds.push(annotation.id);
        if (!annotation.orphanedAt) {
            await prisma.documentAnnotation.update({
                where: { id: annotation.id },
                data: {
                    startOffset: null,
                    endOffset: null,
                    orphanedAt: new Date(),
                },
            });
        }
    }

    if (orphanedIds.length === 0) {
        return { orphaned: 0, sectionsInvalidated: 0 };
    }

    const affected = await prisma.citation.findMany({
        where: { annotationId: { in: orphanedIds } },
        select: { sectionId: true },
        distinct: ["sectionId"],
    });

    const { count } = await prisma.generatedSection.updateMany({
        where: {
            id: { in: affected.map((citation) => citation.sectionId) },
            status: "fresh",
        },
        data: { status: "stale" },
    });

    // A document summary quoting a passage that has just been amended away is
    // wrong in the same way a section is.
    const affectedSummaries = await prisma.documentSummaryCitation.findMany({
        where: { annotationId: { in: orphanedIds } },
        select: { summaryId: true },
        distinct: ["summaryId"],
    });

    await prisma.documentSummary.updateMany({
        where: {
            id: { in: affectedSummaries.map((citation) => citation.summaryId) },
            status: "fresh",
        },
        data: { status: "stale" },
    });

    // A cached answer to a reader's question is wrong in exactly the same way.
    const affectedAnswers = await prisma.searchAnswerCitation.findMany({
        where: { annotationId: { in: orphanedIds } },
        select: { answerId: true },
        distinct: ["answerId"],
    });

    await prisma.searchAnswer.updateMany({
        where: {
            id: { in: affectedAnswers.map((citation) => citation.answerId) },
            status: "fresh",
        },
        data: { status: "stale" },
    });

    return { orphaned: orphanedIds.length, sectionsInvalidated: count };
}

/**
 * Re-derive every document's meeting identity.
 *
 * A whole-corpus pass rather than a per-document one so that improving
 * lib/meetings.ts takes effect without a Drive walk. Returns how many meetings
 * ended up with both an agenda and its minutes, which is the number worth
 * watching: it should only ever go up.
 */
export async function recordMeetings(): Promise<{ keyed: number; paired: number }> {
    const documents = await prisma.document.findMany({
        select: {
            id: true,
            driveFileId: true,
            title: true,
            folderPath: true,
            sessionNumber: true,
            driveCreatedTime: true,
            meetingKey: true,
            meetingRole: true,
            content: true,
            // Read only so `meetingFor` can refuse a News-Letter headline,
            // which otherwise reads as minutes of the meeting it reports on.
            kind: true,
        },
    });

    const roles = new Map<string, Set<string>>();
    let keyed = 0;

    for (const document of documents) {
        const meeting = meetingFor(document);
        const meetingRole = meeting.role || documentMeetingRole(document);

        if (
            meeting.key !== document.meetingKey ||
            meetingRole !== document.meetingRole
        ) {
            await prisma.document.update({
                where: { id: document.id },
                data: { meetingKey: meeting.key, meetingRole },
            });
        }

        if (!meeting.key) continue;
        keyed += 1;
        const sides = roles.get(meeting.key) ?? new Set<string>();
        sides.add(meeting.role);
        roles.set(meeting.key, sides);
    }

    const paired = [...roles.values()].filter(
        (sides) => sides.has("agenda") && sides.has("minutes"),
    ).length;

    return { keyed, paired };
}

/**
 * Re-derive every document's display title.
 *
 * Corpus-wide because a canonical meeting name is only allowed when no other
 * document would answer to it; see lib/titles.ts.
 */
export async function recordTitles(): Promise<number> {
    const documents = await prisma.document.findMany({
        select: {
            id: true,
            driveFileId: true,
            title: true,
            displayTitle: true,
            aiNormalizedTitle: true,
            aiTitleSourceHash: true,
            folderPath: true,
            sessionNumber: true,
            meetingRole: true,
            meetingKey: true,
            driveCreatedTime: true,
            datedAt: true,
            // A committee that types every meeting of the year into one file
            // can only be recognised from the text; see lib/titles.ts.
            content: true,
            // Read only so `canonicalTitle` can refuse a headline, which is
            // already the name its author gave it.
            kind: true,
        },
    });

    const titles = standardTitles(documents);
    let renamed = 0;

    for (const document of documents) {
        const displayTitle = titles.get(document.id) ?? document.title;

        // The count is of documents the site is showing under a name of its
        // own, not of rows this pass happened to touch: reruns are common and
        // "0 renamed" would read as the rules having stopped working.
        if (displayTitle !== document.title) renamed += 1;
        if (displayTitle === document.displayTitle) continue;

        await prisma.document.update({
            where: { id: document.id },
            data: { displayTitle },
        });
    }

    return renamed;
}

/**
 * Re-derive the date every document states about itself.
 *
 * A whole-corpus pass for the same reason the meeting keys are: the rules for
 * reading a date out of a bill's enacting clause or a report's byline improve,
 * and every document ingested before they did should get the benefit without
 * waiting for its text to change.
 */
export async function recordDates(): Promise<number> {
    const documents = await prisma.document.findMany({
        // A News-Letter article is dated by the paper's own byline at ingest.
        // Re-reading it here would date the article by whatever day its
        // reporter mentioned in the second paragraph.
        where: { kind: { notIn: SECONDARY_KINDS } },
        select: {
            id: true,
            title: true,
            content: true,
            driveCreatedTime: true,
            datedAt: true,
            driveFileId: true,
            kind: true,
            folderPath: true,
            sessionNumber: true,
            aiDateValue: true,
            aiDateSourceHash: true,
        },
    });

    const reconciled = reconcileMeetingDates(documents);
    let dated = 0;

    for (const document of documents) {
        const final = LEGISLATION_EDITIONS.find(edition => edition.finalFileId === document.driveFileId && findQuote(document.content, edition.passageQuote));
        const reconciledDate = reconciled.get(document.id);
        const next = resolveRecordedDate({
            ...document,
            passageOn: final?.passedOn ?? null,
            reconciledAt: reconciledDate?.date ?? null,
        });
        if (next.datedAt !== null) dated += 1;

        const sameTime = (next.datedAt?.getTime() ?? null) === (document.datedAt?.getTime() ?? null);
        if (sameTime && !next.clearAi) continue;

        await prisma.document.update({
            where: { id: document.id },
            data: {
                datedAt: next.datedAt,
                ...(next.clearAi ? { aiDateValue: "", aiDateSourceHash: "" } : {}),
            },
        });
        if (reconciledDate && next.datedAt?.getTime() === reconciledDate.date.getTime()) {
            console.log(`Reconciled ${document.title}: ${reconciledDate.statedDate.toISOString().slice(0, 10)} → ${next.datedAt!.toISOString().slice(0, 10)} (earlier record ${reconciledDate.evidenceId})`);
            await prisma.documentSummary.updateMany({ where: { documentId: document.id, status: { in: ["fresh", "empty"] } }, data: { status: "stale" } });
        }
    }

    return dated;
}

/**
 * Re-derive every document's kind from its filename and folder, and the
 * lineage key that follows from it.
 *
 * Improving classifyDocument should take effect without a Drive walk, the
 * same way improving the meeting keys does. Cheap-path syncs skip the
 * classify call, so without this a bill ingested before "Act" was a kind
 * would stay unknown forever — and dated constitutions would keep the
 * keys that could not join them.
 */
export async function recordKinds(): Promise<number> {
    const documents = await prisma.document.findMany({
        // `classifyDocument` reads a Drive filename and a folder trail, and an
        // article has neither, so every pass would reclassify it as "unknown"
        // and undo the one thing that keeps it out of the SGA's own record.
        where: { kind: { notIn: SECONDARY_KINDS } },
        select: { id: true, title: true, folderPath: true, kind: true, driveFileId: true, lineageKey: true, content: true, displayTitle: true, mimeType: true },
    });

    let changed = 0;

    for (const document of documents) {
        const kind = classifyDocument({
            name: document.title,
            driveFileId: document.driveFileId,
            folderPath: document.folderPath,
            content: document.content,
            displayTitle: document.displayTitle,
            mimeType: document.mimeType,
        });
        const lineageKey = lineageKeyFor(document.title, document.driveFileId, kind);
        if (kind === document.kind && lineageKey === document.lineageKey) continue;

        await prisma.document.update({
            where: { id: document.id },
            data: { kind, lineageKey },
        });
        changed += 1;
    }

    return changed;
}

/**
 * Re-derive the session of documents reached by a link, from what they say
 * about themselves.
 *
 * A linked file inherits a session from the earliest agenda that pointed at
 * it, which is right for a bill that is still being cited years later -- and
 * wrong for a Google Doc that was copied from last session and rewritten. It
 * is also wrong for anything old enough that the agenda linking it was citing
 * history: a report on the 2018/2019 referendum is the 106th's, not the 113th's.
 * So the caption wins ("S.B.26-27" is the 114th even where a 112th agenda still
 * links the file id), and failing a caption the date the document states does.
 * Files the walk found keep their folder's session.
 */
export async function recordSessions(): Promise<number> {
    const documents = await prisma.document.findMany({
        where: { OR: [{ discoveredVia: "link" }, { driveFileId: { in: LEGISLATION_EDITIONS.map(edition => edition.finalFileId) } }] },
        select: { id: true, title: true, content: true, sessionNumber: true, driveFileId: true },
    });

    let changed = 0;

    for (const document of documents) {
        if (document.sessionNumber === null) continue;

        const final = LEGISLATION_EDITIONS.find(edition => edition.finalFileId === document.driveFileId && findQuote(document.content, edition.passageQuote));
        const inferred = final?.sessionNumber ?? linkedSession(
            { title: document.title, content: document.content },
            document.sessionNumber,
        );
        if (inferred === document.sessionNumber) continue;

        await prisma.document.update({
            where: { id: document.id },
            data: { sessionNumber: inferred },
        });
        changed += 1;
    }

    return changed;
}

/**
 * Mark the reviewed copies in config/document-duplicates.ts, and unmark any
 * copy no longer listed. Idempotent and cheap, so every sync runs it: a copy
 * Drive sends again, or one imported after the list was written, is caught
 * on the next run. A group whose kept file is not in the database leaves its
 * copies showing, rather than redirecting them nowhere.
 */
export async function recordDuplicates(): Promise<number> {
    const targets = duplicateTargets(DOCUMENT_DUPLICATES);
    const fileIds = [...new Set([...targets.keys(), ...targets.values()])];
    const rows = await prisma.document.findMany({
        where: { OR: [{ driveFileId: { in: fileIds } }, { NOT: { duplicateOfId: null } }] },
        select: { id: true, driveFileId: true, duplicateOfId: true },
    });
    const idFor = new Map(rows.map(row => [row.driveFileId, row.id]));

    let changed = 0;
    for (const row of rows) {
        const keepFileId = targets.get(row.driveFileId);
        const wanted = keepFileId ? idFor.get(keepFileId) ?? null : null;
        if (keepFileId && !wanted) console.warn(`duplicates: kept file ${keepFileId} for ${row.driveFileId} is not in the database`);
        if (row.duplicateOfId === wanted) continue;
        await prisma.document.update({ where: { id: row.id }, data: { duplicateOfId: wanted } });
        changed += 1;
    }
    return changed;
}

/**
 * Rebuild the cross-document link graph.
 *
 * Wholesale, because resolution is not stable per document: an agenda linking
 * a bill that had not been ingested yet resolves the moment the bill arrives.
 */
export async function rebuildReferences(): Promise<number> {
    const [documents, slugs] = await Promise.all([
        prisma.document.findMany({ select: { id: true, driveFileId: true, content: true, duplicateOfId: true } }),
        // A link typed as sgaarchives.org/documents/<slug> (or the former
        // jhusga.org), current or retired.
        prisma.documentSlug.findMany({ select: { slug: true, documentId: true } }),
    ]);

    // A link to a filed copy counts for the copy kept, and a copy's own links
    // repeat the kept text's, so they are not counted twice.
    const keptFor = new Map(documents.flatMap(document => document.duplicateOfId ? [[document.id, document.duplicateOfId] as const] : []));
    const seen = new Set<string>();
    const edges = resolveReferences(documents, new Map(slugs.map(row => [row.slug, row.documentId])))
        .filter(edge => !keptFor.has(edge.fromDocumentId))
        .map(edge => ({ ...edge, toDocumentId: keptFor.get(edge.toDocumentId) ?? edge.toDocumentId }))
        .filter(edge => {
            const key = `${edge.fromDocumentId}|${edge.toDocumentId}`;
            if (edge.fromDocumentId === edge.toDocumentId || seen.has(key)) return false;
            seen.add(key);
            return true;
        });

    await prisma.$transaction([
        prisma.documentReference.deleteMany({}),
        prisma.documentReference.createMany({ data: edges, skipDuplicates: true }),
    ]);

    return edges.length;
}

/**
 * Give archive documents the Drive owner of the file they were transcribed from.
 *
 * Archive records are imported by script and never pass through the folder
 * walk, so they arrive without owner metadata. An excerpt split out of a
 * compilation PDF shares that PDF as its `source`, so every excerpt inherits
 * the compilation's owner, and recordDriveAccounts then lists that owner in
 * People named when the account matches a known person.
 *
 * The public key is tried first; archive files are often unshared, so the
 * revision OAuth account is asked next when it is configured. A file Drive
 * definitively names no owner for is marked with an empty email so later syncs
 * do not ask again; `force` asks again. A file nobody could be asked about
 * (private, OAuth not configured) stays unmarked and is retried next sync.
 * Only the owner is copied: the last editor of a compilation did not edit the
 * excerpt in any meaningful sense.
 */
export async function recordArchiveSourceOwners(options: {
    force?: boolean;
    deadline?: number;
    /** Source files already looked up in this run; added to as it goes. */
    checked?: Set<string>;
} = {}): Promise<{ complete: boolean; documentsUpdated: number }> {
    const checked = options.checked ?? new Set<string>();
    const documents = await prisma.document.findMany({
        where: {
            discoveredVia: "archive",
            driveOwnerName: null,
            OR: [{ driveOwnerEmail: null }, ...(options.force ? [{ driveOwnerEmail: "" }] : [])],
        },
        select: { id: true, source: true },
    });

    const byFile = new Map<string, string[]>();
    for (const document of documents) {
        const fileId = driveFileIdFrom(document.source);
        if (!fileId || checked.has(fileId)) continue;
        byFile.set(fileId, [...(byFile.get(fileId) ?? []), document.id]);
    }

    let documentsUpdated = 0;
    for (const [fileId, ids] of byFile) {
        if (options.deadline !== undefined && Date.now() >= options.deadline) {
            return { complete: false, documentsUpdated };
        }
        checked.add(fileId);
        // Only what the public file shows. A file whose owner the public API
        // will not name is recorded as having none, rather than asked of an
        // account with editor access to the SGA's files.
        const owner: DriveFile["owner"] | null = await getFileOwner(fileId);
        const result = await prisma.document.updateMany({
            where: { id: { in: ids } },
            data: owner
                ? { driveOwnerName: owner.displayName, driveOwnerEmail: owner.emailAddress }
                : { driveOwnerEmail: "" },
        });
        if (owner) documentsUpdated += result.count;
    }
    return { complete: true, documentsUpdated };
}

/**
 * Link Drive owner and last-editor accounts onto people the archive knows.
 *
 * Runs after every document has been ingested, because the candidate list is
 * built from the people named across the whole archive: a handle that matches
 * nobody early in a sync may match once the roster has been read.
 *
 * Rows are written with source "drive". Parser-authored rows are a different
 * source, so a later re-parse of the text does not drop a Drive match.
 */
export async function recordDriveAccounts(documentIds?: string[]): Promise<number> {
    const people = await prisma.hopkinsAffiliate.findMany({
        select: { id: true, name: true },
    });

    const documents = await prisma.document.findMany({
        where: {
            ...(documentIds ? { id: { in: documentIds } } : {}),
            OR: [
                { NOT: { driveOwnerName: null } },
                { NOT: { driveLastEditorName: null } },
                { NOT: { driveOwnerEmail: null } },
                { NOT: { driveLastEditorEmail: null } },
            ],
        },
        select: {
            id: true,
            driveOwnerName: true,
            driveOwnerEmail: true,
            driveLastEditorName: true,
            driveLastEditorEmail: true,
        },
    });

    const rows: {
        documentId: string;
        hopkinsAffiliateId: string;
        role: string;
        source: string;
        evidence: string;
    }[] = [];
    /** Owner account (email, else display name) -> in-scope documents it owns. */
    const unmatchedOwners = new Map<string, string[]>();

    for (const document of documents) {
        const accounts = [
            {
                role: "drive_owner",
                email: document.driveOwnerEmail,
                displayName: document.driveOwnerName,
            },
            {
                role: "drive_editor",
                email: document.driveLastEditorEmail,
                displayName: document.driveLastEditorName,
            },
        ];

        for (const account of accounts) {
            if (!account.email && !account.displayName) continue;

            const match = matchAccount(account, people);
            if (!match) {
                if (account.role === "drive_owner") {
                    const key = account.email || account.displayName!;
                    unmatchedOwners.set(key, [...(unmatchedOwners.get(key) ?? []), document.id]);
                }
                continue;
            }

            rows.push({
                documentId: document.id,
                hopkinsAffiliateId: match.person.id,
                role: account.role,
                source: "drive",
                evidence: match.evidence,
            });
        }
    }

    // Owners the handle could not resolve: corroborate from who the account's
    // documents name, counted over everything it owns, not only this scope.
    for (const [key, ids] of unmatchedOwners) {
        const byEmail = key.includes("@");
        const owned = await prisma.document.findMany({
            where: byEmail ? { driveOwnerEmail: key } : { driveOwnerName: key, driveOwnerEmail: null },
            select: { contributors: { where: { NOT: { source: "drive" } }, select: { hopkinsAffiliateId: true } } },
        });
        const named = new Map<string, number>();
        for (const document of owned) {
            for (const id of new Set(document.contributors.map((row) => row.hopkinsAffiliateId))) {
                named.set(id, (named.get(id) ?? 0) + 1);
            }
        }
        const match = inferAccountFromDocuments(
            byEmail ? { email: key } : { displayName: key }, named, owned.length, people);
        if (!match) continue;
        for (const documentId of ids) {
            rows.push({
                documentId,
                hopkinsAffiliateId: match.person.id,
                role: "drive_owner",
                source: "drive",
                evidence: match.evidence,
            });
        }
    }

    // One transaction rather than a round trip per document, which is what
    // made this one of the slowest phases of the sync. The roles here are
    // Drive's own, so no parser row can already hold the same key.
    await prisma.$transaction([
        prisma.documentContributor.deleteMany({ where: { source: "drive", ...(documentIds ? { documentId: { in: documentIds } } : {}) } }),
        prisma.documentContributor.createMany({ data: rows, skipDuplicates: true }),
    ]);

    return rows.length;
}

/**
 * Record who a document names, replacing what the parser previously found.
 *
 * Short forms ("Sumi", "Jazz") are folded onto a regular full-name person
 * when one already exists; see lib/names.ts. Staff on the reviewed roster are
 * credited wherever the text names them; see lib/reviewed-administrators.ts.
 * Only rows derived here are cleared: a `manual` correction outlives every
 * later sync.
 */
export async function recordContributors(
    documentId: string,
    content: string,
): Promise<number> {
    // A first name means whoever the *document* means, so the resolver is
    // told which meeting this is and gets the text to look full names up in.
    const document = await prisma.document.findUnique({
        where: { id: documentId },
        select: {
            kind: true,
            folderPath: true,
            title: true,
            sessionNumber: true,
            datedAt: true,
            driveOwnerName: true,
            driveLastEditorName: true,
        },
    });

    const discovered = await documentPeople(documentId, { title: document?.title ?? '', kind: document?.kind ?? 'unknown', content });
    const parsedCandidates = await validatePersonMentions(
        extractContributors(content, document?.title, document?.kind),
        { title: document?.title ?? "", content },
    );

    // Preserve explicit source-line credits; AI discovers names outside those shapes.
    const parsed = [...parsedCandidates];
    for (const person of discovered.people) {
        if (!parsed.some(existing => existing.name.toLocaleLowerCase() === person.name.toLocaleLowerCase() &&
            (existing.role === person.role || person.role === 'mentioned'))) parsed.push(person);
    }

    const administratorResolutions = new Map<number, AdministratorResult>();
    const affiliateIds = await resolveAffiliates(
        parsed.map((person) => ({
            name: person.name,
            role: person.role,
            evidence: person.evidence,
            onlyIfKnown: person.onlyIfKnown,
            office: person.office,
        })),
        {
            documentId,
            administratorText: content,
            administratorResolutions,
            text: [
                document?.title,
                document?.driveOwnerName,
                document?.driveLastEditorName,
                content,
            ]
                .filter(Boolean)
                .join("\n\n"),
            body: document ? bodyForDocument(document) : null,
            isCurrentSession: document?.sessionNumber === SESSION_NUMBER,
            asOf: document?.datedAt ?? undefined,
            sessionNumber: document?.sessionNumber ?? undefined,
        },
    );

    // Resolve network-backed identities before replacing existing rows.
    // An interrupted lookup must not erase the document's current people.
    await prisma.documentContributor.deleteMany({
        where: { documentId, source: { in: ["parsed", REVIEWED_SOURCE] } },
    });

    let linked = 0;
    const manualContributions = await prisma.documentContributor.findMany({
        where: { documentId, source: "manual" },
        select: { hopkinsAffiliateId: true, role: true },
    });
    const manual = new Set(manualContributions.map(row => row.hopkinsAffiliateId + ":" + row.role));

    for (const [index, person] of parsed.entries()) {
        const hopkinsAffiliateId = affiliateIds[index];

        // A name read off a remark that turned out to be nobody the archive
        // knows was a heading, not a person. See harvestSpeaker.
        if (!hopkinsAffiliateId || manual.has(hopkinsAffiliateId + ":" + person.role)) continue;

        await prisma.documentContributor.upsert({
            where: {
                documentId_hopkinsAffiliateId_role: {
                    documentId,
                    hopkinsAffiliateId,
                    role: person.role,
                },
            },
            create: {
                documentId,
                hopkinsAffiliateId,
                role: person.role,
                source: "parsed",
                evidence: person.evidence,
                note: administratorResolutions.has(index)
                    ? [person.note, person.office, (administratorResolutions.get(index)!.sources.some(source => source.verification === "provider-cited")
                        ? "Identity supported by provider-cited official sources: " : "Identity verified: ") + administratorResolutions.get(index)!.sources.map(source => source.url).join(" · ")].filter(Boolean).join(" · ")
                    : person.note,
            },
            update: {
                source: "parsed",
                evidence: person.evidence,
                note: administratorResolutions.has(index)
                    ? [person.note, person.office, (administratorResolutions.get(index)!.sources.some(source => source.verification === "provider-cited")
                        ? "Identity supported by provider-cited official sources: " : "Identity verified: ") + administratorResolutions.get(index)!.sources.map(source => source.url).join(" · ")].filter(Boolean).join(" · ")
                    : person.note,
            },
        });
        linked += 1;

        // An office named next to someone ("Jackson Morris (CE Chair)") is a
        // standing role, not a fact about this document, so it lands on the
        // person rather than on the contribution.
        if (person.office && person.role !== "mentioned" && !administratorResolutions.has(index) &&
            !UNIVERSITY_OFFICE.test(person.office) && !/\bdirector\b.*\b(?:advising|academic|krieger|whiting|university)\b/i.test(person.office)) {
            const category = await prisma.hopkinsCategory.upsert({
                where: {
                    type_name: { type: "committee_role", name: person.office },
                },
                create: { type: "committee_role", name: person.office },
                update: {},
                select: { id: true },
            });

            const held = await prisma.hopkinsRelationship.findFirst({
                where: {
                    hopkinsAffiliateId,
                    hopkinsCategoryId: category.id,
                },
                select: { id: true },
            });

            if (!held) {
                await prisma.hopkinsRelationship.create({
                    data: {
                        hopkinsAffiliateId,
                        hopkinsCategoryId: category.id,
                    },
                });
            }
        }
    }

    // After the parser, so staff it already credited keep that credit.
    if (document) {
        const credited = await prisma.documentContributor.findMany({
            where: { documentId },
            select: { hopkinsAffiliateId: true },
        });
        const mentions = findReviewedMentions(
            { ...document, content },
            await loadReviewedRoster(),
            new Set(credited.map(row => row.hopkinsAffiliateId)),
        );
        for (const mention of mentions) {
            await prisma.documentContributor.create({
                data: { documentId, source: REVIEWED_SOURCE, ...mention },
            });
        }
        linked += mentions.length;
    }

    await prisma.documentPeopleExtraction.updateMany({
        where: { documentId, fingerprint: discovered.fingerprint },
        data: { appliedAt: new Date() },
    });
    return linked;
}

/** "button" is a reader pressing Request sync on the documents page. */
export type SyncTrigger = "cron" | "manual" | "button";

export type SyncOptions = { trigger?: SyncTrigger; force?: boolean };

async function exportIngestible(file: WalkedFile): Promise<string | null> {
    if (isSharePointFileId(file.id)) {
        const sharingUrl = file.webViewLink;
        if (!sharingUrl) return null;
        return exportSharePointAsText(
            {
                id: file.id,
                name: file.name,
                mimeType: file.mimeType,
                createdTime: file.createdTime,
                modifiedTime: file.modifiedTime,
                webViewLink: sharingUrl,
                ownerName: file.owner?.displayName ?? null,
                lastEditorName: file.lastModifyingUser?.displayName ?? null,
                kind: /spreadsheetml|excel/i.test(file.mimeType) ? "excel" : "word",
            },
            sharingUrl,
        );
    }

    if (file.mimeType === GOOGLE_SHEET_MIME) return exportSpreadsheetAsCsv(file.id);
    if (file.mimeType === GOOGLE_SLIDES_MIME) return exportPresentationAsText(file.id);
    if (isPdfFile(file)) return exportPdfAsText(file.id, file.modifiedTime ?? undefined);
    if (isDocxFile(file)) return exportDocxAsText(file.id);
    return exportDocumentAsMarkdown(file.id);
}

/**
 * What Drive says about the file, as opposed to what the file says.
 *
 * Every one of these changes without the text changing, and two of them are
 * why this is written on the paths that skip the export as well as the ones
 * that do not:
 *
 * - Sharing does not touch modifiedTime at all, so a file whose permissions
 *   were tightened would otherwise be described as world-editable until
 *   somebody happened to edit it -- the site warning readers off text that is
 *   no longer open, which is the opposite of the warning's purpose.
 * - A rename does touch modifiedTime, but leaves the export identical, so it
 *   used to stop at the content-hash check and never reach the row. Names are
 *   what the site derives the kind, the meeting and the display title from,
 *   so a file renamed to say what it actually is stayed misfiled.
 *
 * `sessionNumber` is deliberately absent: for a linked-in file it is settled
 * from the text by `linkedSession`, and rewriting it from the fallback here
 * would undo that. `recordSessions` keeps it current instead.
 */
function driveMetadata(file: WalkedFile, discoveredVia: "walk" | "link", previousKind?: string) {
    // Metadata-only refreshes must not erase a classification based on published text.
    const kind = previousKind && isDocumentKind(previousKind) ? previousKind : classifyDocument({
        name: file.name,
        driveFileId: file.id,
        folderPath: file.folderPath,
        mimeType: file.mimeType,
    });
    return {
        source: driveViewLink(file),
        mimeType: file.mimeType,
        title: file.name,
        kind,
        folderPath: file.folderPath,
        discoveredVia,
        lineageKey: lineageKeyFor(file.name, file.id, kind),
        driveCreatedTime: file.createdTime ? new Date(file.createdTime) : null,
        driveModifiedTime: file.modifiedTime ? new Date(file.modifiedTime) : null,
        lastSyncedAt: new Date(),
        anyoneCanEdit: file.anyoneCanEdit,
        driveOwnerName: file.owner?.displayName ?? null,
        driveOwnerEmail: file.owner?.emailAddress ?? null,
        driveLastEditorName: file.lastModifyingUser?.displayName ?? null,
        driveLastEditorEmail: file.lastModifyingUser?.emailAddress ?? null,
    };
}

/** Refresh metadata for stable files in bulk; changed text keeps the normal ingest path.
 * Permissions and folder moves can change without modifiedTime, so compare all
 * metadata before grouping the heartbeat writes. Never read document text here.
 */
export async function refreshUnchangedFiles(
    files: WalkedFile[],
    discoveredVia: "walk" | "link",
    options: SyncOptions,
    summary: Pick<SyncSummary, "documentsUnchanged">,
): Promise<Set<string>> {
    const handled = new Set<string>();
    if (options.force || files.length === 0) return handled;
    // The voting register needs the existing missing-tabs repair in ingestFile.
    const candidates = files.filter(file => !manualArchiveIds.has(file.id) && file.modifiedTime && file.id !== PREFERRED_VOTING_RECORD_FILE);
    if (!candidates.length) return handled;
    const existing = await prisma.document.findMany({
        where: { driveFileId: { in: candidates.map(file => file.id) } },
        select: {
            id: true, driveFileId: true, source: true, mimeType: true, title: true,
            kind: true, folderPath: true, discoveredVia: true, lineageKey: true,
            driveCreatedTime: true, driveModifiedTime: true, anyoneCanEdit: true,
            driveOwnerName: true, driveOwnerEmail: true,
            driveLastEditorName: true, driveLastEditorEmail: true, contentHash: true,
        },
    });
    const byFile = new Map(existing.map(row => [row.driveFileId, row]));
    const heartbeats: string[] = [];
    for (const file of candidates) {
        if (requiresReview(file.name, "")) continue;
        const row = byFile.get(file.id);
        if (!row?.driveModifiedTime || row.driveModifiedTime.getTime() !== new Date(file.modifiedTime!).getTime()) continue;
        // An empty PDF OCR has not tried yet goes on to ingestFile to be read.
        if (row.contentHash === EMPTY_CONTENT_HASH && isPdfFile(file) && !pdfOcrSettled(file.id, file.modifiedTime ?? undefined)) continue;
        const metadata = driveMetadata(file, discoveredVia, row.kind);
        if (row.source === "") metadata.source = "";
        const unchanged = Object.entries(metadata).every(([key, value]) => {
            if (key === "lastSyncedAt" || value === undefined) return true;
            const prior = row[key as keyof typeof row];
            return value instanceof Date
                ? prior instanceof Date && prior.getTime() === value.getTime()
                : prior === value;
        });
        if (unchanged) heartbeats.push(row.id);
        else await prisma.document.update({ where: { id: row.id }, data: metadata, select: { id: true } });
        handled.add(file.id);
    }
    // Bound parameter counts even if the archive grows substantially.
    for (let at = 0; at < heartbeats.length; at += 500) {
        await prisma.document.updateMany({
            where: { id: { in: heartbeats.slice(at, at + 500) } },
            data: { lastSyncedAt: new Date() },
        });
    }
    summary.documentsUnchanged += handled.size;
    return handled;
}

/**
 * Store one Drive file, exporting it only if its text has actually changed.
 *
 * Shared by the folder walk and the link-follower, which differ only in how
 * they found the file: the walk knows the folder it sits in, and the follower
 * knows the document that pointed at it.
 */
export async function ingestFile(
    file: WalkedFile,
    discoveredVia: "walk" | "link",
    options: SyncOptions,
    summary: SyncSummary,
): Promise<boolean> {
    if (manualArchiveIds.has(file.id)) return false;
    const existing = await prisma.document.findUnique({
        where: { driveFileId: file.id },
        // Not `content`: most files are unchanged and take the cheap path
        // below, and reading every document's full text to compare dates was
        // a large part of what the walk cost. It is fetched once it is needed.
        select: {
            id: true,
            contentHash: true,
            driveModifiedTime: true,
            kind: true,
            content: file.id === PREFERRED_VOTING_RECORD_FILE,
            source: true,
            reviewState: true,
            rejectedContentHash: true,
        },
    });

    const metadata = driveMetadata(file, discoveredVia, existing?.kind);
    if (existing?.source === "") metadata.source = "";
    const { driveModifiedTime } = metadata;

    // Cheap path: Drive says the file has not been touched.
    const mtimeUnchanged =
        existing &&
        driveModifiedTime &&
        existing.driveModifiedTime &&
        existing.driveModifiedTime.getTime() === driveModifiedTime.getTime();

    const missingVotingTabs = file.id === PREFERRED_VOTING_RECORD_FILE
        && existing && !existing.content?.includes("\f");
    // Size screening no longer holds anything, so a revision it held is
    // re-read and published even though Drive has not touched the file.
    const screeningHold = existing?.reviewState === "held" && !isGoverning(existing.kind);
    // A PDF stored empty, from before OCR could read one with no text layer,
    // is read again once: lib/pdf-ocr.ts remembers each version it has tried.
    const unreadPdf = !!existing && existing.contentHash === EMPTY_CONTENT_HASH && isPdfFile(file)
        && !pdfOcrSettled(file.id, file.modifiedTime ?? undefined);
    if (!requiresReview(file.name, "") && mtimeUnchanged && !options.force && !missingVotingTabs && !screeningHold && !unreadPdf) {
        await prisma.document.update({
            where: { id: existing.id },
            data: metadata,
            select: { id: true },
        });
        summary.documentsUnchanged += 1;
        return true;
    }

    // Personal data (SSNs, home addresses, personal phones) is removed before
    // hashing, so a later export of the same source is recognised as unchanged.
    // A résumé or CV is personal throughout (lib/archive-redaction.ts).
    const redaction = { personal: isPersonalDocument(file.name) };
    const media = file.mimeType === GOOGLE_DOC_MIME ? redactCapturedDocument(await exportDocumentWithMedia(file.id), redaction) : null;
    const exported = media ? media.content : await exportIngestible(file);
    const content = exported === null ? null : redactPersonalData(exported, redaction);
    // Do not attach images from a moving source to the timestamp listed earlier.
    if (media && (await getFile(file.id))?.modifiedTime !== file.modifiedTime) return false;
    // A SharePoint file we cannot flatten is not stored as an empty row.
    if (content === null) return false;

    const hold = releaseHold(file.id, file.name, content);
    if (requiresReview(file.name, content)) {
        // A formerly safe public URL follows edits even while we keep the old
        // text. Suppress that redirect immediately and across later refreshes.
        metadata.source = "";
        if (existing?.source) await prisma.document.update({
            where: { id: existing.id }, data: { source: "" }, select: { id: true },
        });
    }
    if (hold) {
        console.warn("Publication awaiting local review", hold);
        return false;
    }
    const contentHash = hashContent(content);

    // Drive bumps modifiedTime for changes that do not alter text, such as a
    // comment or a formatting tweak.
    if (existing && existing.contentHash === contentHash) {
        await prisma.$transaction(async tx => {
            await tx.document.update({
                where: { id: existing.id },
                data: {
                    ...metadata,
                    ...(() => {
                        const kind = classifyDocument({ name: file.name, folderPath: file.folderPath,
                            driveFileId: file.id, mimeType: file.mimeType, content });
                        return { kind, lineageKey: lineageKeyFor(file.name, file.id, kind) };
                    })(),
                    // The published text is what Drive is serving again, so
                    // whatever was held has been reverted at the source.
                    ...(existing.reviewState === "held"
                        ? {
                            reviewState: "published",
                            heldRevisionId: null,
                            heldReason: "",
                            heldAt: null,
                        }
                        : {}),
                },
            });
            // Image-only edits still create a source occurrence even when text
            // deduplicates to an existing revision.
            const revision = await tx.documentRevision.upsert({
                where: { documentId_contentHash: { documentId: existing.id, contentHash } },
                create: { documentId: existing.id, contentHash, content, title: file.name, driveModifiedTime },
                update: {},
            });
            const versionId = await recordDocumentVersion(tx, revision.id, driveModifiedTime, "published");
            if (media) await saveDocumentMedia(tx, versionId, media);
        });
        summary.documentsUnchanged += 1;
        return true;
    }

    // A change a reviewer already turned down, arriving again because nobody
    // reverted it at the source. Recognised rather than re-queued.
    if (existing && existing.rejectedContentHash === contentHash) {
        await prisma.document.update({
            where: { id: existing.id },
            data: metadata,
            select: { id: true },
        });
        summary.documentsUnchanged += 1;
        return true;
    }

    const sessionNumber =
        discoveredVia === "link"
            ? linkedSession({ title: file.name, content }, file.sessionNumber)
            : file.sessionNumber;

    // Metadata is always current, whether or not the new text is one the site
    // is willing to publish. The session joins it only here, since settling it
    // for a linked-in file needs the text this path has just fetched.
    const stored = { ...metadata, sessionNumber };

    const publishedKind = classifyDocument({ name: file.name, folderPath: file.folderPath,
        driveFileId: file.id, mimeType: file.mimeType, content });
    const published = {
        kind: publishedKind,
        lineageKey: lineageKeyFor(file.name, file.id, publishedKind),
        description: deriveDescription(content),
        content,
        contentHash,
        reviewState: "published",
        heldRevisionId: null,
        heldReason: "",
        heldAt: null,
    };

    const before = existing
        ? (
              await prisma.document.findUnique({
                  where: { id: existing.id },
                  select: { content: true },
              })
          )?.content ?? ""
        : "";

    const verdict = assessChange({
        kind: metadata.kind,
        before,
        after: content,
    });

    const document = await prisma.$transaction(async tx => {
        const document = await tx.document.upsert({
            where: { driveFileId: file.id },
            // A document being created has nothing to protect, so its first text
            // is published whatever the verdict says.
            create: { driveFileId: file.id, ...stored, ...published },
            update: verdict.publish ? { ...stored, ...published } : stored,
        });

        // Stored either way. The revision history is append-only precisely so that
        // a change nobody has accepted is still recoverable and still diffable.
        const revision = await tx.documentRevision.upsert({
            where: { documentId_contentHash: { documentId: document.id, contentHash } },
            create: {
                documentId: document.id,
                title: file.name,
                content,
                contentHash,
                driveModifiedTime,
                editorName: file.lastModifyingUser?.displayName?.trim() ?? "",
                editorEmail: file.lastModifyingUser?.emailAddress?.trim().toLowerCase() ?? "",
            },
            update: {},
        });

        const versionId = await recordDocumentVersion(tx, revision.id, driveModifiedTime,
            !existing || verdict.publish ? "published" : "held");
        if (media) await saveDocumentMedia(tx, versionId, media);
        if (existing && !verdict.publish) {
            await tx.document.update({
                where: { id: document.id },
                data: {
                    reviewState: "held",
                    heldRevisionId: revision.id,
                    heldReason: verdict.reason,
                    heldAt: new Date(),
                },
            });

        }
        return document;
    });

    if (existing && !verdict.publish) {
        // Everything downstream -- citations, passages, summaries, contributor
        // rows -- describes the published text, and the published text has not
        // changed. Touching any of it here is what would let a held revision
        // affect the site anyway.
        summary.documentsHeld += 1;
        return true;
    }

    summary.contributorsLinked += await recordContributors(document.id, content);
    if (file.mimeType === GOOGLE_DOC_MIME && metadata.kind.startsWith("minutes.")) {
        summary.revisionAuthorFileIds.push(file.id);
    }

    // The search index is derived from the text that just landed, so it is
    // rebuilt here rather than in a corpus pass: a document whose clause moved
    // must not be findable at its old offsets for the rest of the sync.
    await indexDocumentPassages(document.id, content);

    if (sessionNumber !== SESSION_NUMBER) summary.documentsArchived += 1;
    if (!summary.sessionsChanged.includes(sessionNumber)) {
        summary.sessionsChanged.push(sessionNumber);
    }

    if (!existing) {
        summary.documentsCreated += 1;
        return true;
    }

    summary.documentsUpdated += 1;
    const reanchored = await reanchorDocument(document.id, content);
    summary.annotationsOrphaned += reanchored.orphaned;
    summary.sectionsInvalidated += reanchored.sectionsInvalidated;

    // The summary restates the whole document, so any change to the text dates
    // it -- not just a change to a quoted passage.
    //
    // "empty" as much as "fresh". Finding nothing to restate is a reading of
    // the text like any other, so new text retires it too. Exempting it is what
    // left a set of minutes still calling itself a stub a week after it was
    // written up: the secretary opens "MINUTES 4" in Drive before the meeting,
    // it syncs at a few hundred characters, and that verdict then outlived
    // every word typed into it. "failed" is left as it is, because the queue
    // already comes back for it and the record of the failure is worth keeping.
    await prisma.documentSummary.updateMany({
        where: { documentId: document.id, status: { in: ["fresh", "empty"] } },
        data: { status: "stale" },
    });
    return true;
}

/**
 * Every file the archive links to but does not hold, the earliest session
 * that links it, and the URL to fetch it with.
 *
 * The inherited session is the fallback. A bill that names its own year
 * ("S.B.26-27") is reassigned at ingest; see `linkedSession`. Earliest is
 * still the right default for a file that says nothing about itself and is
 * still being cited two sessions later.
 */
async function unheldTargets(): Promise<
    Map<string, { sessionNumber: number | null; url: string }>
> {
    const documents = await prisma.document.findMany({
        select: { driveFileId: true, content: true, sessionNumber: true, discoveredVia: true, source: true },
    });
    return linkedSyncTargets(documents);
}

/** Both newly discovered targets and previously imported files outside the folder walk. */
export function linkedSyncTargets(documents: {
    driveFileId: string; content: string; sessionNumber: number | null; discoveredVia: string; source: string;
}[]): Map<string, { sessionNumber: number | null; url: string }> {
    const held = new Set(documents.map((document) => document.driveFileId));
    const targets = new Map<string, { sessionNumber: number | null; url: string }>();

    // Files discovered through links do not appear in the master-folder walk.
    // Recheck their metadata each sync, even after their first successful import.
    for (const document of documents) {
        if (document.discoveredVia === "link" && !manualArchiveIds.has(document.driveFileId)) {
            targets.set(document.driveFileId, { sessionNumber: document.sessionNumber, url: document.source });
        }
    }

    for (const document of documents) {
        if (document.discoveredVia === "archive") continue;
        for (const link of extractDocumentLinks(document.content)) {
            if (held.has(link.fileId) || manualArchiveIds.has(link.fileId)) continue;

            const known = targets.get(link.fileId);
            const session = document.sessionNumber;
            if (
                !targets.has(link.fileId) ||
                (session !== null &&
                    (known?.sessionNumber === null ||
                        known?.sessionNumber === undefined ||
                        session < known.sessionNumber))
            ) {
                targets.set(link.fileId, {
                    sessionNumber: session,
                    url: known?.url || link.url,
                });
            }
        }
    }

    return targets;
}

/**
 * What Google Docs makes when somebody exports a document's comment thread.
 *
 * The file is named for the document it discusses and reads like an early
 * draft of it, so "Comments for JHU SGA Constitution April 2026" classifies as
 * a constitution and becomes citable as binding text. It is a margin note.
 */
const COMMENT_EXPORT = /^comments for\b/i;

/**
 * Whether a linked file is a document of record.
 *
 * Docs, sheets, slides, PDFs and uploaded Word files -- the things an SGA
 * agenda actually links.
 * A GBM agenda is a list of those: the bill up for a reading (a Doc), the
 * initiative tracksheet (a Sheet), the slate of CSE appointees (Slides), a
 * judiciary opinion filed as a PDF. Drive cannot export a linked .docx, so it
 * is downloaded and flattened locally.
 *
 * The folder walk still refuses every other sheet; following a link is a
 * different claim. Somebody with a seat put this file in front of the Senate,
 * so it is SGA business even if it lives in its author's Drive.
 */
export function worthFollowing(file: { name: string; mimeType: string }): boolean {
    if (COMMENT_EXPORT.test(file.name.trim())) return false;
    return (
        file.mimeType === GOOGLE_DOC_MIME ||
        file.mimeType === GOOGLE_SHEET_MIME ||
        file.mimeType === GOOGLE_SLIDES_MIME ||
        isPdfFile(file) ||
        isDocxFile(file)
    );
}

/** Bounded independent I/O; drain workers before propagating a failure. */
async function mapSyncIo<T, R>(items: T[], task: (item: T) => Promise<R>): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(6, items.length) }, async () => {
        while (next < items.length) {
            const index = next++;
            results[index] = await task(items[index]!);
        }
    });
    const settled = await Promise.allSettled(workers);
    const failed = settled.find(result => result.status === "rejected");
    if (failed?.status === "rejected") throw failed.reason;
    return results;
}

/** A linked file one round of the follower has decided to ingest. */
export type PendingLink = {
    fileId: string;
    url: string;
    sessionNumber: number;
    /** Drive's metadata, fetched while preparing; null for a SharePoint link. */
    file: DriveFile | null;
};

/**
 * Prepare one round of ingesting the documents the archive links to but does
 * not hold.
 *
 * An SGA agenda is mostly a list of links, and what it links to is the
 * substance of the meeting: the bill up for a second reading, the slate of CSE
 * appointees, the committee's initiative tracker. Almost none of those files
 * are ever filed into the master folder -- they are written wherever their
 * author was working and pasted into the agenda -- so walking the folder
 * collects every agenda and none of the things the agendas are about.
 *
 * So the links get followed. A link out of a document the SGA filed is
 * evidence enough that the target is SGA business: somebody with a seat put it
 * in front of the Senate. Nothing is guessed at, and a file Drive will not
 * serve is simply left where it is.
 *
 * Every target is added to `passedOver`, which is kept across rounds so a file
 * that is private, deleted, or a PDF is asked about once per sync rather than
 * once per round. Unchanged files are refreshed here in bulk and counted in
 * `unchanged`; what remains is returned for `ingestPendingLink`, one at a time,
 * so a round can be split across invocations.
 */
export async function prepareLinkRound(
    passedOver: Set<string>,
    options: SyncOptions,
    summary: SyncSummary,
): Promise<{ pending: PendingLink[]; unchanged: number }> {
    const targets = await unheldTargets();
    const driveIds = [...targets.keys()].filter(id => !passedOver.has(id) && !isSharePointFileId(id));
    const metadata = await mapSyncIo(driveIds, async id => [id, await getFile(id)] as const);
    const metadataById = new Map(metadata);
    const stableFiles = metadata.flatMap(([id, file]) => file && worthFollowing(file)
        ? [{ ...file, folderPath: "", sessionNumber: targets.get(id)?.sessionNumber ?? SESSION_NUMBER }]
        : []);
    const unchangedIds = await refreshUnchangedFiles(stableFiles, "link", options, summary);

    const pending: PendingLink[] = [];
    let unchanged = 0;

    for (const [fileId, target] of targets) {
        if (passedOver.has(fileId)) continue;
        // Check each target once per run, including successfully ingested files.
        passedOver.add(fileId);

        const sessionNumber = target.sessionNumber ?? SESSION_NUMBER;

        if (isSharePointFileId(fileId)) {
            pending.push({ fileId, url: target.url, sessionNumber, file: null });
            continue;
        }

        if (unchangedIds.has(fileId)) {
            unchanged += 1;
            continue;
        }

        const driveFile = metadataById.get(fileId);
        if (!driveFile || !worthFollowing(driveFile)) continue;
        pending.push({ fileId, url: target.url, sessionNumber, file: driveFile });
    }

    return { pending, unchanged };
}

/** Ingest one file `prepareLinkRound` kept; false when it could not be stored. */
export async function ingestPendingLink(
    link: PendingLink,
    options: SyncOptions,
    summary: SyncSummary,
): Promise<boolean> {
    if (link.file) {
        return ingestFile(
            { ...link.file, folderPath: "", sessionNumber: link.sessionNumber },
            "link",
            options,
            summary,
        );
    }

    const file = await getSharePointFile(link.url);
    if (!file) return false;

    return ingestFile(
        {
            id: file.id,
            name: file.name,
            mimeType: file.mimeType,
            createdTime: file.createdTime,
            modifiedTime: file.modifiedTime,
            webViewLink: file.webViewLink || link.url,
            owner: file.ownerName
                ? { displayName: file.ownerName, emailAddress: null }
                : null,
            lastModifyingUser: file.lastEditorName
                ? { displayName: file.lastEditorName, emailAddress: null }
                : null,
            // Graph reports permissions on a different call to the
            // one that fetches the file, and this path only ever
            // has an anonymous sharing link to go on. Null is
            // "unknown", which the hold thresholds treat as
            // ordinary -- only a confirmed `true` tightens them.
            anyoneCanEdit: null,
            // A SharePoint link is the file, not a pointer to one.
            shortcutTo: null,
            folderPath: "",
            sessionNumber: link.sessionNumber,
        },
        "link",
        options,
        summary,
    );
}

/**
 * Google Docs, uploaded Word documents and PDFs, plus the few sheets that say
 * who the SGA is: rosters, email lists, and the attendance workbook, which is
 * the only record of which seat each member holds. Every other sheet the walk
 * finds stays unexported.
 */
export function ingestibleFromWalk(file: WalkedFile): boolean {
    return (
        file.mimeType === GOOGLE_DOC_MIME ||
        isDocxFile(file) ||
        isPdfFile(file) ||
        (file.mimeType === GOOGLE_SHEET_MIME &&
            (isDirectorySheetName(file.name) || isAttendanceSheetName(file.name)))
    );
}

export function emptySyncSummary(syncRunId: string): SyncSummary {
    return {
        syncRunId,
        filesSeen: 0,
        documentsCreated: 0,
        documentsUpdated: 0,
        documentsUnchanged: 0,
        documentsHeld: 0,
        documentsArchived: 0,
        documentsLinkedIn: 0,
        documentsDated: 0,
        annotationsOrphaned: 0,
        sectionsInvalidated: 0,
        contributorsLinked: 0,
        referencesLinked: 0,
        meetingsPaired: 0,
        driveAccountsLinked: 0,
        sessionsChanged: [],
        revisionAuthorFileIds: [],
        revisionAuthors: { imported: 0, failed: 0, skipped: 0 },
        timings: {},
    };
}
