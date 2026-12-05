/**
 * Copies of one document filed more than once.
 *
 * The archive reached the site through several overlapping trees: a session's
 * "Passed Legislation" folder beside a "Legislation for Archives" copy of it,
 * "Historical Documents/2015-2016" beside "Archives/JHU SGA (2015-2016)", the
 * archived Word file of a bill beside the live Google Doc an agenda linked
 * to. Each is its own Drive file, so each became its own document, and a
 * reader counting resolutions counted most of them twice.
 *
 * Nothing here is merged automatically. `proposeDuplicateGroups` suggests
 * groups for a person to review, and only the reviewed groups in
 * config/document-duplicates.ts are applied (`recordDuplicates` in
 * lib/sync.ts). The copy kept is the one that reads best on the site; the
 * others stay in the database, out of listings, with their addresses
 * redirecting to it.
 */

import { presentBill } from "@/lib/bill-presentation";
import { renderDocument } from "@/lib/render";

export type DuplicateCandidate = {
    id: string;
    driveFileId: string;
    title: string;
    displayTitle: string;
    kind: string;
    sessionNumber: number | null;
    mimeType: string;
    discoveredVia: string;
    folderPath: string;
    content: string;
};

/**
 * Kinds that are never proposed. A constitution or the bylaws re-filed under
 * the same name is usually another edition, not another copy, and
 * lib/editions.ts already decides which edition is in force.
 */
const EXCLUDED_KINDS = /^guiding\./;

/** Word overlap at or above which two same-titled files are the same text. */
export const DUPLICATE_SIMILARITY = 0.9;
/** Below DUPLICATE_SIMILARITY but above this, reported as different versions. */
export const VERSION_SIMILARITY = 0.6;

/** The title two copies share once the export's extension and punctuation are gone. */
export function duplicateTitle(document: Pick<DuplicateCandidate, "title" | "displayTitle">): string {
    return (document.displayTitle || document.title)
        .toLowerCase()
        .replace(/\.(?:pdf|docx?|pptx?|xlsx?|md|html?)$/, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

/** Same kind, same session, same title: the files worth comparing. Null when never proposed. */
export function duplicateKey(document: Pick<DuplicateCandidate, "title" | "displayTitle" | "kind" | "sessionNumber">): string | null {
    if (EXCLUDED_KINDS.test(document.kind)) return null;
    const title = duplicateTitle(document);
    if (!title) return null;
    return `${document.kind}|${document.sessionNumber ?? ""}|${title}`;
}

function words(content: string): Map<string, number> {
    const counts = new Map<string, number>();
    const text = content
        // Image payloads and zero-width joiners are export noise, not text.
        .replace(/data:[^)\s]+/g, " ")
        .replace(/[​-‍﻿]/g, "")
        .toLowerCase();
    for (const word of text.match(/[a-z0-9]+/g) ?? []) counts.set(word, (counts.get(word) ?? 0) + 1);
    return counts;
}

/**
 * How much of the wording two texts share, 0 to 1 (Dice over word counts).
 *
 * Word counts rather than sequences, because a PDF export of the same page
 * scrambles the reading order of a title block ("AND CONSIDERED THIS DAY
 * OFINTRODUCED BY") while keeping its words; an amended edition changes the
 * words themselves.
 */
export function textSimilarity(left: string, right: string): number {
    const a = words(left);
    const b = words(right);
    let total = 0;
    let shared = 0;
    for (const count of a.values()) total += count;
    for (const count of b.values()) total += count;
    if (total === 0) return left.trim() === right.trim() ? 1 : 0;
    for (const [word, count] of a) shared += Math.min(count, b.get(word) ?? 0);
    return (2 * shared) / total;
}

/** Whether the site lays this text out as a bill or resolution, title page and all. */
export function formatsAsLegislation(content: string): boolean {
    if (!content.trim()) return false;
    try {
        return presentBill(renderDocument(content, [])).header.length > 0;
    } catch {
        return false;
    }
}

const PDF = /\bpdf$/i;

/**
 * Ordering for which copy to keep, best first:
 *
 * 1. the copy the site formats as legislation, when the others it is
 *    compared with are legislation the site cannot format;
 * 2. a native document (Google Doc, Word, Markdown) over a PDF export, whose
 *    extracted text loses its layout;
 * 3. a file filed in the archive over one reached only by following a link,
 *    because the folder is what places it in a session;
 * 4. the Drive file ID, so the choice does not move between runs.
 */
export function compareForKeeping(
    left: DuplicateCandidate & { formatted?: boolean },
    right: DuplicateCandidate & { formatted?: boolean },
): number {
    const rank = (document: DuplicateCandidate & { formatted?: boolean }) => [
        document.formatted ? 0 : 1,
        PDF.test(document.mimeType) ? 1 : 0,
        document.discoveredVia === "link" ? 1 : 0,
        document.folderPath ? 0 : 1,
    ];
    const a = rank(left);
    const b = rank(right);
    for (let index = 0; index < a.length; index += 1) if (a[index] !== b[index]) return a[index] - b[index];
    return left.driveFileId.localeCompare(right.driveFileId);
}

export type DuplicateProposal = {
    key: string;
    keep: DuplicateCandidate & { formatted: boolean };
    /** Copies close enough to the kept text to merge into it. */
    copies: (DuplicateCandidate & { formatted: boolean; similarity: number })[];
    /** Same title, different enough wording to be another version: not merged. */
    versions: (DuplicateCandidate & { formatted: boolean; similarity: number })[];
};

/**
 * Group documents that look like copies of each other, for review.
 *
 * Within a group of the same kind, session and title, the copy to keep is
 * chosen first, and every other file is compared with it. A file whose
 * wording differs too much is listed as a version, not a copy, so a draft
 * and the passed text of a bill are not folded together.
 */
export function proposeDuplicateGroups(documents: readonly DuplicateCandidate[]): DuplicateProposal[] {
    const groups = new Map<string, DuplicateCandidate[]>();
    for (const document of documents) {
        const key = duplicateKey(document);
        if (!key) continue;
        const group = groups.get(key);
        if (group) group.push(document);
        else groups.set(key, [document]);
    }

    const proposals: DuplicateProposal[] = [];
    for (const [key, group] of groups) {
        if (group.length < 2) continue;
        const legislation = group.some(document => document.kind.startsWith("bill.") || document.kind === "resolution");
        const ranked = group
            .map(document => ({ ...document, formatted: legislation && formatsAsLegislation(document.content) }))
            .sort(compareForKeeping);
        const [keep, ...others] = ranked;
        const compared = others.map(document => ({ ...document, similarity: textSimilarity(keep.content, document.content) }));
        const copies = compared.filter(document => document.similarity >= DUPLICATE_SIMILARITY);
        const versions = compared.filter(document => document.similarity < DUPLICATE_SIMILARITY && document.similarity >= VERSION_SIMILARITY);
        if (copies.length || versions.length) proposals.push({ key, keep, copies, versions });
    }
    return proposals.sort((left, right) => left.key.localeCompare(right.key));
}

/** A reviewed group, by Drive file ID; see config/document-duplicates.ts. */
export type DocumentDuplicate = {
    /** The file the site keeps showing. */
    keep: string;
    /** The other files holding the same document. */
    copies: readonly string[];
    /** For whoever reads the config; not used. */
    title: string;
};

/**
 * Each copy's file ID to the file ID it is a copy of. Throws on a list that
 * cannot be applied as it stands: a file kept in one group and a copy in
 * another, or a copy claimed twice, would leave which page is shown up to
 * the order of the list.
 */
export function duplicateTargets(groups: readonly DocumentDuplicate[]): Map<string, string> {
    const targets = new Map<string, string>();
    const kept = new Set(groups.map(group => group.keep));
    for (const group of groups) {
        for (const copy of group.copies) {
            if (copy === group.keep) throw new Error(`${group.title}: ${copy} is both kept and a copy`);
            if (kept.has(copy)) throw new Error(`${group.title}: ${copy} is kept in another group`);
            if (targets.has(copy)) throw new Error(`${group.title}: ${copy} is a copy in two groups`);
            targets.set(copy, group.keep);
        }
    }
    return targets;
}

/** How a copy is described beside the one kept: "a PDF", "a Word document". */
export function copyFormatLabel(mimeType: string): string {
    if (PDF.test(mimeType)) return "a PDF";
    if (/wordprocessingml|msword/.test(mimeType)) return "a Word document";
    if (/google-apps\.document/.test(mimeType)) return "a Google Doc";
    if (/spreadsheet|google-apps\.sheet|ms-excel/.test(mimeType)) return "a spreadsheet";
    if (/presentation|powerpoint/.test(mimeType)) return "a presentation";
    return "a copy";
}
