/** Keep browse links, canonicals and the sitemap in the same query order. */
export function documentListPath(allSessions: boolean, kind?: string): string {
    const params = new URLSearchParams();
    if (kind) params.set("kind", kind);
    if (allSessions) params.set("archive", "1");
    return params.size ? `/documents?${params}` : "/documents";
}

/**
 * Where the site links a document. Pure, so client components can use it;
 * the slugs themselves are assigned in lib/slugs.ts.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isDocumentUuid(segment: string): boolean {
    return UUID.test(segment);
}

/** `/documents/<slug>`, or `/documents/<uuid>` for a document without one yet. */
export function documentPath(document: { id: string; slug?: string | null }): string {
    return `/documents/${document.slug || document.id}`;
}

/**
 * Standing addresses for the instruments in force: /documents/bylaws is
 * whichever edition of the SGA's bylaws is in force now, and moves when a new
 * one is adopted. The page renders at the alias rather than redirecting, so
 * the address keeps meaning "the current one" wherever it is shared. These
 * words are never given to a document as its own slug.
 *
 * - bylaws, constitution: the SGA's edition in force (lib/editions.ts).
 * - rules: the newest edition of the Senate Rules Bill (lib/editions.ts).
 */
export const DOCUMENT_ALIASES = ["bylaws", "constitution", "rules"] as const;
export type DocumentAlias = (typeof DOCUMENT_ALIASES)[number];

export function isDocumentAlias(segment: string): segment is DocumentAlias {
    return (DOCUMENT_ALIASES as readonly string[]).includes(segment);
}
