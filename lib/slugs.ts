import { DOCUMENT_CORRECTIONS } from "@/config/document-corrections";
import { acceptedMinuteTitle } from "@/lib/minute-title-ai";
import { isDocumentAlias, isDocumentUuid } from "@/lib/document-path";
import { prisma } from "@/lib/prisma";

/**
 * Readable permalinks: /documents/sga-iegs-report-of-findings.
 *
 * A document gets a slug only once its display title is a normalized one,
 * and the slug is made from that title. A later title change gives it a new
 * slug, and every earlier one stays in DocumentSlug pointing at the same
 * document, so a link shared under an old title redirects instead of breaking.
 *
 * The first document to answer to a slug keeps it. Another document whose
 * title slugifies the same gets `-1`, then `-2`, in the order the archive
 * first stored them. A slug is never handed to a second document: once it
 * has named one, it is that document's for good.
 */

const MAX_LENGTH = 80;
/** Documents written per round trip by `recordSlugs`. */
const SLUG_BATCH = 500;

/**
 * "SGA IEGS Report of Findings (Final)" -> "sga-iegs-report-of-findings-final".
 *
 * Accents are folded and `&` is read as "and"; every other run of punctuation
 * and space becomes one hyphen, so parentheses go and what they held stays.
 * Long titles are cut at a word boundary. An empty result means the title has
 * nothing to make an address from.
 */
export function slugify(title: string): string {
    let slug = title
        .normalize("NFKD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/&/g, " and ")
        .replace(/['’]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    if (slug.length > MAX_LENGTH) {
        const cut = slug.slice(0, MAX_LENGTH + 1);
        const boundary = cut.lastIndexOf("-");
        slug = (boundary > 0 ? cut.slice(0, boundary) : slug.slice(0, MAX_LENGTH)).replace(/-+$/, "");
    }
    // A slug shaped like a UUID would be read as one.
    return isDocumentUuid(slug) ? `${slug}-document` : slug;
}

export type SlugSource = {
    id: string;
    slug: string | null;
    displayTitle: string;
    driveFileId: string;
    kind: string;
    title: string;
    content: string;
    folderPath: string;
    sessionNumber: number | null;
    aiNormalizedTitle: string;
    aiTitleSourceHash: string;
    createdAt: Date;
};

/**
 * Whether the title the site shows is a finished name rather than one still
 * waiting on review.
 *
 * Every document's display title is derived by rule (lib/titles.ts) on each
 * sync. Minutes are the exception: their filenames ("Copy of GBM #xx") are
 * too often wrong for a rule to fix, so a set of minutes is named only once
 * the minute-title review has accepted a title for its current text, or a
 * person has corrected it in config/document-corrections.ts.
 */
export function hasNormalizedTitle(document: SlugSource): boolean {
    if (!document.displayTitle.trim()) return false;
    if (!document.kind.startsWith("minutes.")) return true;
    return Boolean(DOCUMENT_CORRECTIONS[document.driveFileId]) || acceptedMinuteTitle(document) !== null;
}

/** Who holds a slug, and the title it was made from. */
export type SlugClaim = { documentId: string; title: string };

export type SlugAssignment = { documentId: string; slug: string; title: string; previous: string | null };

/**
 * The slug changes one pass over the corpus would make. Pure, so the rules
 * can be checked without a database.
 *
 * `claims` is every row of DocumentSlug and is updated in place.
 */
export function planSlugs(documents: SlugSource[], claims: Map<string, SlugClaim>): SlugAssignment[] {
    const ordered = [...documents].sort((a, b) =>
        a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    const assignments: SlugAssignment[] = [];

    for (const document of ordered) {
        if (!hasNormalizedTitle(document)) continue;
        const base = slugify(document.displayTitle);
        if (!base) continue;

        // Unchanged in substance: the same words, however punctuated, keep the
        // slug the document already has, `-1` included.
        const current = document.slug ? claims.get(document.slug) : undefined;
        if (current && current.documentId === document.id && slugify(current.title) === base) continue;

        let slug = base;
        for (let n = 1; ; n += 1) {
            const holder = claims.get(slug);
            // Free, or one of this document's own earlier slugs coming back.
            // A standing alias (/documents/bylaws) is never free.
            if (!isDocumentAlias(slug) && (!holder || holder.documentId === document.id)) break;
            slug = `${base}-${n}`;
        }
        if (slug === document.slug) continue;

        claims.set(slug, { documentId: document.id, title: document.displayTitle });
        assignments.push({ documentId: document.id, slug, title: document.displayTitle, previous: document.slug });
    }

    return assignments;
}

/**
 * Give every document with a normalized title its slug, and move the slug of
 * any whose title has changed since. Run after anything that writes
 * `displayTitle`. Returns the number of documents whose address changed.
 */
export async function recordSlugs(): Promise<number> {
    const select = {
        id: true, slug: true, displayTitle: true, driveFileId: true, kind: true, title: true,
        folderPath: true, sessionNumber: true, aiNormalizedTitle: true, aiTitleSourceHash: true, createdAt: true,
    } as const;
    const [others, minutes, rows] = await Promise.all([
        prisma.document.findMany({ where: { NOT: { kind: { startsWith: "minutes." } } }, select }),
        // Only minutes need their text, to tell whether an accepted title
        // still matches it; see `hasNormalizedTitle`.
        prisma.document.findMany({ where: { kind: { startsWith: "minutes." } }, select: { ...select, content: true } }),
        prisma.documentSlug.findMany({ select: { slug: true, documentId: true, title: true } }),
    ]);
    const documents: SlugSource[] = [...others.map(document => ({ ...document, content: "" })), ...minutes];
    const claims = new Map(rows.map(row => [row.slug, { documentId: row.documentId, title: row.title }]));
    const assignments = planSlugs(documents, claims);

    // Two statements per batch rather than two per document: the first full
    // pass gave 3,456 documents slugs, which one row at a time took minutes,
    // more than a sync slice has. Raw SQL also leaves `updatedAt` alone, which
    // the title scripts use to notice a document changed under them; a new
    // address is not a change to the document.
    for (let start = 0; start < assignments.length; start += SLUG_BATCH) {
        const batch = assignments.slice(start, start + SLUG_BATCH);
        const slugs = batch.map(row => row.slug);
        const ids = batch.map(row => row.documentId);
        const titles = batch.map(row => row.title);
        await prisma.$transaction([
            // A slug the document held before keeps its row; its title is
            // brought up to date so the slug is kept the next time. A slug
            // held by another document is never taken over.
            prisma.$executeRaw`
                INSERT INTO "DocumentSlug" (slug, "documentId", title)
                SELECT * FROM unnest(${slugs}::text[], ${ids}::text[], ${titles}::text[])
                ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title
                WHERE "DocumentSlug"."documentId" = EXCLUDED."documentId"`,
            prisma.$executeRaw`
                UPDATE "Document" AS document SET slug = moved.slug
                FROM unnest(${ids}::text[], ${slugs}::text[]) AS moved(id, slug)
                WHERE document.id = moved.id`,
        ]);
    }

    return assignments.length;
}
