import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { hasRedactions, isPersonalDocument } from "./archive-redaction";

// Look for individual files and completed forms. A policy discussion mentioning
// health care, a payment or an application is not in itself a private record.
const personalTitle = /\b(?:w[- ]?[249]|1099|tax (?:return|form)|payroll|direct deposit|payment (?:request|form|details)|reimbursement (?:request|form)|invoice|bank statement|identification|passport|driver'?s licen[cs]e|student id|medical (?:record|report|history)|disciplin(?:ary|e) (?:record|report|case|complaint)|conduct (?:case|report)|application(?:s| form| responses)?|survey|form responses?|private (?:email|letter|correspondence)|confidential|closed session|executive session)\b/i;
const recordFields = /(?:^|\n|\|)\s*(?:social security(?: number)?|ssn|taxpayer id|account number|bank routing|date of birth|patient name|diagnosis|respondent name|applicant name|student id|passport number|disciplinary action|submitted by email)\s*[:|]|(?:^|\n)from:.*\n(?:sent|to|date):|\b(?:form w[- ]?[249]|request for taxpayer identification|direct deposit authorization|confidential correspondence)\b/i;

export function requiresReview(title: string, content: string, flags: readonly string[] = []) {
    return flags.length > 0 || isPersonalDocument(title) || personalTitle.test(title.replace(/_/g, " ")) ||
        hasRedactions(content) || recordFields.test(content);
}

// Digests are local reviewer decisions. No visitor input or imported metadata
// can approve a record. Replacing the text, title or flags voids the decision.
export function publicationDigest(key: string, title: string, content: string, flags: readonly string[] = []) {
    return createHash("sha256").update(JSON.stringify(["release-v1", key, title, content, flags])).digest("hex");
}

export function releaseHold(key: string, title: string, content: string, flags: readonly string[] = []) {
    if (!requiresReview(title, content, flags)) return null;
    const digest = publicationDigest(key, title, content, flags);
    return process.env.ARCHIVE_PUBLICATION_APPROVALS?.split(/[\s,]+/).includes(digest) ? null : digest;
}

type ImageReview = { id: string; versionId: string; mimeType: string; alt: string; bytes: Uint8Array };
export function imageDigest(image: ImageReview) {
    return createHash("sha256").update(JSON.stringify([image.id, image.versionId, image.mimeType, image.alt]))
        .update(image.bytes).digest("hex");
}

export function approvedImages(): Map<string, string> {
    const ids = new Map<string, string>();
    for (const pair of (process.env.ARCHIVE_IMAGE_APPROVALS ?? "").split(/[\s,]+/)) {
        const match = /^([\w-]+):([a-f0-9]{64})$/.exec(pair);
        if (match) ids.set(match[1], match[2]);
    }
    return ids;
}

// Historical imports predate the release gate. Only read the private ID index,
// never raw local review notes or Drive identifiers from a page request.
export function originalBlocked(rows: { id: string; discoveredVia: string; source: string }[]) {
    if (rows.some(row => !row.source)) return true;
    if (!rows.some(row => row.discoveredVia === "archive")) return false;
    try {
        const ids: unknown = JSON.parse(readFileSync(".archive-local/source-holds.json", "utf8"));
        return !Array.isArray(ids) || rows.some(row => ids.includes(row.id));
    } catch {
        return true;
    }
}
