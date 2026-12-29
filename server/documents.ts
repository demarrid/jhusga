import { listedOnly } from "@/lib/document-listing";
import { documentQueryFilter } from "@/lib/document-query-filter";
import { oldestAgenda } from "@/lib/meeting-agenda";
import { amendmentReviewMessage } from "@/lib/amendment-clearance";
import type { DocumentSection } from "@/lib/outline";
import { loadDocumentMedia } from "@/lib/document-media";
import type { DocumentImage } from "@/lib/document-images";
import { pdfImageMarkers } from "@/lib/pdf-image-markers";
import { isPdfFile } from "@/lib/drive";
import { sanitizeExport } from "@/lib/markdown";
import { unstable_cache } from "next/cache";
import {
    ARCHIVE_CACHE_SECONDS,
    ARCHIVE_CACHE_TAG,
    DOCUMENT_CACHE_SECONDS,
    DOCUMENT_PAGES_TAG,
    documentAddressTag,
    documentCacheTags,
} from "@/lib/archive-cache";
import { SESSION_NUMBER } from "@/config/sga";
import { LEGISLATION_EDITIONS } from "@/config/legislation-editions";
import { findQuote } from "@/lib/anchor";
import { sheetDelimiter } from "@/lib/csv";
import { documentFindRank } from "@/lib/document-find";
import {
    DOCUMENT_PAGE_SIZE,
    compareDocuments,
    defaultDocumentSort,
    pageOf,
    type DocumentCursor,
    type DocumentSort,
} from "@/lib/document-sort";
import { heldNotice } from "@/lib/integrity";
import { agendaMappingKey, agendaMappingHash, agendaSectionLinks, agendaOutlineWithLinks, validateAgendaMatches, type AgendaMatch } from "@/lib/agenda-mapping";
import { DOCUMENT_CATEGORIES, documentCategory, documentCategoryFilter, type DocumentKind, isDocumentCategory, isDocumentKind } from "@/lib/kinds";
import { parseFilterValues } from "@/lib/document-filters";
import { extractDocumentLinks, extractInternalDocumentLinks } from "@/lib/links";
import { compareNamesBySurname } from "@/lib/contributors";
import { isMeetingRole, meetingForDocument, type MeetingRole } from "@/lib/meetings";
import { prisma } from "@/lib/prisma";
import { renderDocument, type Block } from "@/lib/render";
import { publicArchiveData } from "@/lib/public-archive";
import { isPersonalDocument, redactPersonalData } from "@/lib/archive-redaction";
import { originalBlocked, requiresReview } from "@/lib/release-review";
import { protectSourceLinks, sourceAccess, type SourceAccess } from "@/lib/source-redaction";
import type { SectionStatus } from "@/lib/sections";
import { demoModeEnabled } from "@/lib/data-mode";
import { documentPath, isDocumentAlias, isDocumentUuid, type DocumentAlias } from "@/lib/document-path";
import { currentEditions, currentRulesBill } from "@/lib/editions";
import { governingLineageKey } from "@/lib/lineage";
import {
    demoDocument,
    demoDocuments,
    demoKinds,
    demoOffices,
    demoPeople,
    demoRoles,
} from "@/lib/demo-data";
import type { Prisma } from "@prisma/client";
import { copyFormatLabel } from "@/lib/duplicates";

/** One row in the document listing. */
export type DocumentListing = {
    id: string;
    /** The readable permalink segment, once the document has one; lib/slugs.ts. */
    slug?: string | null;
    /** The standardised name shown to readers. */
    title: string;
    /** The Drive filename, for the hover and for "what the author called it". */
    driveTitle: string;
    description: string;
    /**
     * The stored plain-language reading of the document, when there is one.
     *
     * Shown in place of the Drive description, which is usually empty and
     * otherwise says whatever the officer who uploaded the file typed. See
     * lib/summarize.ts for how it is written and checked.
     */
    summary: string;
    kind: DocumentKind;
    meetingRole?: string | null;
    folderPath: string;
    /**
     * "walk" for a file filed in the master folder, "link" for one the archive
     * reached by following a link out of an agenda or a report. A linked
     * document has no folder path to show in its place.
     */
    discoveredVia: string;
    sessionNumber: number | null;
    driveCreatedTime: Date | null;
    driveModifiedTime: Date | null;
    /** When this document first entered our archive. */
    createdAt: Date | null;
    /** The date the document itself states, in its body or in its title. */
    datedAt: Date | null;
    /**
     * Applied AI date, when one has been reviewed. A year, month, exact day,
     * or session year range. Empty when the parser date is what readers see.
     */
    aiDateValue?: string | null;
    /** People this document names, for the listing. */
    contributors: { id: string; name: string; role: string }[];
};

/**
 * A specific session, or "all" to include the archive of prior sessions.
 * Defaults to the current session everywhere, so the archive is always opt-in
 * and a reader never mistakes a superseded document for one in force.
 */
export type SessionFilter = number | "all";

/**
 * Also the one place listings, filter counts and the people and office
 * filters leave out filed copies of a document shown elsewhere (`duplicateOfId`;
 * see lib/duplicates.ts), so "how many resolutions" counts each resolution once.
 */
function sessionWhere(session: SessionFilter = SESSION_NUMBER) {
    return { ...listedOnly(), duplicateOfId: null, ...(session === "all" ? {} : { sessionNumber: session }) };
}

/** One value, or several chosen together; see lib/document-filters. */
type FilterValues = string | readonly string[];

export type DocumentFilters = {
    /** Only documents in any of these categories. */
    kind?: FilterValues;
    query?: string;
    session?: SessionFilter;
    /** Only documents naming any of these people (affiliate ids). */
    personId?: FilterValues;
    /** Only documents where someone acted in any of these capacities. */
    role?: FilterValues;
    /** Only documents naming someone who holds any of these offices (HopkinsCategory ids). */
    officeId?: FilterValues;
};

function documentWhere(filters: DocumentFilters) {
    const categoryFilters = parseFilterValues(filters.kind)
        .filter(isDocumentCategory)
        .map((category) => documentCategoryFilter(category));
    const query = filters.query?.trim();
    const personIds = parseFilterValues(filters.personId);
    const roles = parseFilterValues(filters.role);
    const officeIds = parseFilterValues(filters.officeId);

    // Values within one filter are alternatives. Person, document-role, and
    // office compose: given more than one, a single contributor row must
    // satisfy all of them.
    const contributorWhere =
        personIds.length || roles.length || officeIds.length
            ? {
                contributors: {
                    some: {
                        ...(personIds.length ? { hopkinsAffiliateId: { in: personIds } } : {}),
                        ...(roles.length ? { role: { in: roles } } : {}),
                        ...(officeIds.length
                            ? {
                                hopkinsAffiliate: {
                                    hopkinsRelationships: {
                                        some: {
                                            hopkinsCategoryId: { in: officeIds },
                                            ...(filters.session === "all" ? {} : { endedAt: null }),
                                        },
                                    },
                                },
                            }
                            : {}),
                    },
                },
            }
            : {};

    // Each part is its own AND clause: several categories and a typed query
    // both use OR, and spreading them into one object would let the second
    // silently replace the first.
    const clauses: Prisma.DocumentWhereInput[] = [
        sessionWhere(filters.session),
        categoryFilters.length > 1 ? { OR: categoryFilters } : (categoryFilters[0] ?? {}),
        contributorWhere,
        // Postgres LIKE is case-sensitive, so the mode is required here --
        // without it, searching "constitution" would miss "Constitution".
        documentQueryFilter(query ?? ""),
    ];

    return {
        AND: clauses.filter((clause) => Object.keys(clause).length > 0),
    } satisfies Prisma.DocumentWhereInput;
}

const listingSelect = {
    id: true,
    slug: true,
    title: true,
    displayTitle: true,
    description: true,
    kind: true,
    meetingRole: true,
    folderPath: true,
    discoveredVia: true,
    sessionNumber: true,
    driveCreatedTime: true,
    driveModifiedTime: true,
    createdAt: true,
    datedAt: true,
    aiDateValue: true,
    summary: { select: { content: true, status: true } },
    contributors: {
        select: {
            role: true,
            hopkinsAffiliate: { select: { id: true, name: true } },
        },
        orderBy: { hopkinsAffiliate: { name: "asc" } },
    },
} satisfies Prisma.DocumentSelect;

type ListingRow = Prisma.DocumentGetPayload<{ select: typeof listingSelect }>;

function shownSummary(summary: { content: string; status: string } | null): string {
    return summary && (summary.status === "fresh" || summary.status === "stale")
        ? summary.content
        : "";
}

function toListing(document: ListingRow): DocumentListing {
    return publicArchiveData({
        id: document.id,
        slug: document.slug,
        description: document.description,
        meetingRole: document.meetingRole,
        folderPath: document.folderPath,
        discoveredVia: document.discoveredVia,
        sessionNumber: document.sessionNumber,
        driveCreatedTime: document.driveCreatedTime,
        driveModifiedTime: document.driveModifiedTime,
        createdAt: document.createdAt,
        datedAt: document.datedAt,
        title: document.displayTitle || document.title,
        driveTitle: document.title,
        kind: isDocumentKind(document.kind) ? document.kind : "unknown",
        summary: shownSummary(document.summary),
        contributors: document.contributors.map((entry) => ({
            id: entry.hopkinsAffiliate.id,
            name: entry.hopkinsAffiliate.name,
            role: entry.role,
        })),
        aiDateValue: document.aiDateValue,
    });
}

function findRankOf(document: DocumentListing, query: string | undefined): number {
    return query
        ? documentFindRank(
              { title: document.title, description: document.description, summary: document.summary },
              query,
          )
        : 0;
}

/** Every matching document at once. The listing pages; see getDocumentPage. */
export async function getDocuments(filters: DocumentFilters = {}): Promise<DocumentListing[]> {
    if (demoModeEnabled()) return demoDocuments(filters);
    const query = filters.query?.trim();

    const documents = (
        await prisma.document.findMany({
            where: documentWhere(filters),
            select: listingSelect,
        })
    ).map(toListing);

    return documents
        .map((document) => ({ document, sortable: { ...document, findRank: findRankOf(document, query) } }))
        .sort((left, right) => compareDocuments(left.sortable, right.sortable, defaultDocumentSort(Boolean(query))))
        .map((entry) => entry.document);
}

export type DocumentPage = {
    documents: DocumentListing[];
    /** Every document matching the filters, not just this page. */
    total: number;
    /** Null on the last page. */
    next: DocumentCursor | null;
};

/**
 * One page of the listing, in the order the reader chose.
 *
 * The order cannot be an ORDER BY -- relevance to a typed query is worked out
 * in JavaScript, and the default date falls back across three columns -- so
 * every match is sorted on a narrow row, and only the page being shown pays
 * for contributors and summaries.
 */
export async function getDocumentPage(
    filters: DocumentFilters & {
        sort?: DocumentSort;
        cursor?: DocumentCursor | null;
        limit?: number;
    } = {},
): Promise<DocumentPage> {
    const limit = Math.min(Math.max(1, filters.limit ?? DOCUMENT_PAGE_SIZE), 100);
    const query = filters.query?.trim();
    const sort = filters.sort ?? defaultDocumentSort(Boolean(query));

    if (demoModeEnabled()) {
        const sorted = demoDocuments(filters)
            .map((document) => ({
                id: document.id,
                document,
                sortable: { ...document, findRank: findRankOf(document, query) },
            }))
            .sort((left, right) => compareDocuments(left.sortable, right.sortable, sort));
        const { items, next } = pageOf(sorted, filters.cursor ?? null, limit);
        return {
            documents: items.map((item) => item.document),
            total: sorted.length,
            next,
        };
    }

    const page = await cachedDocumentPage(documentPageKey({ ...filters, query, sort, limit }));
    return hydrateDocumentPage(page);
}

/**
 * A listing request reduced to what decides its result, in one order, so the
 * same page asked two ways (`?kind=a,b` and `?kind=b,a`, or the listing and
 * the infinite-scroll route) shares one cache entry.
 */
type DocumentPageKey = {
    query: string;
    kind: string[];
    session: SessionFilter;
    personId: string[];
    role: string[];
    officeId: string[];
    sort: DocumentSort;
    cursor: DocumentCursor | null;
    limit: number;
};

function documentPageKey(
    filters: DocumentFilters & { sort: DocumentSort; cursor?: DocumentCursor | null; limit: number },
): DocumentPageKey {
    const values = (value: FilterValues | undefined) => [...new Set(parseFilterValues(value))].sort();
    return {
        query: filters.query ?? "",
        kind: values(filters.kind),
        session: filters.session ?? SESSION_NUMBER,
        personId: values(filters.personId),
        role: values(filters.role),
        officeId: values(filters.officeId),
        sort: filters.sort,
        cursor: filters.cursor ? { after: filters.cursor.after, offset: filters.cursor.offset } : null,
        limit: filters.limit,
    };
}

/*
 * The listing used to read the database on every request: two queries, three
 * with a search. Crawlers that pass as browsers walk its category views and
 * filter combinations, which made it most of the daily operation count while
 * about a hundred people a day were reading. Sync, a visit refresh and the
 * newsletter expire ARCHIVE_CACHE_TAG, so a reader still sees a change as soon
 * as it lands; CLI edits show within the hour, as on the homepage.
 */
const cachedDocumentPage = unstable_cache(
    loadDocumentPage,
    ["getDocumentPage-v4"],
    { tags: [ARCHIVE_CACHE_TAG], revalidate: ARCHIVE_CACHE_SECONDS },
);

/** Next's Data Cache serializes Dates as strings; see hydrateDocumentDetail. */
function hydrateDocumentPage(page: DocumentPage): DocumentPage {
    const date = (value: Date | string | null) => value === null ? null : new Date(value);
    return {
        ...page,
        documents: page.documents.map((document) => ({
            ...document,
            driveCreatedTime: date(document.driveCreatedTime),
            driveModifiedTime: date(document.driveModifiedTime),
            createdAt: date(document.createdAt),
            datedAt: date(document.datedAt),
        })),
    };
}

async function loadDocumentPage(filters: DocumentPageKey): Promise<DocumentPage> {
    const { query, sort, limit } = filters;
    const candidates = await prisma.document.findMany({
        where: documentWhere(filters),
        select: {
            id: true,
            title: true,
            displayTitle: true,
            // Descriptions are only needed for search relevance.
            description: Boolean(query),
            datedAt: true,
            driveCreatedTime: true,
            driveModifiedTime: true,
            createdAt: true,
        },
    });

    // Summaries only count towards relevance, so they are read only when a
    // query is typed, and then only for the documents it matched.
    const summaries = query
        ? new Map(
              (
                  await prisma.documentSummary.findMany({
                      where: {
                          documentId: { in: candidates.map((candidate) => candidate.id) },
                          status: { in: ["fresh", "stale"] },
                      },
                      select: { documentId: true, content: true },
                  })
              ).map((row) => [row.documentId, row.content]),
          )
        : new Map<string, string>();

    const sorted = candidates
        .map((candidate) => {
            const title = candidate.displayTitle || candidate.title;
            return {
                ...candidate,
                title,
                findRank: query
                    ? documentFindRank(
                          {
                              title,
                              description: candidate.description,
                              summary: summaries.get(candidate.id) ?? "",
                          },
                          query,
                      )
                    : 0,
            };
        })
        .sort((left, right) => compareDocuments(left, right, sort));

    const { items, next } = pageOf(sorted, filters.cursor ?? null, limit);
    const ids = items.map((item) => item.id);

    const rows = ids.length
        ? await prisma.document.findMany({ where: { id: { in: ids } }, select: listingSelect })
        : [];
    const byId = new Map(rows.map((row) => [row.id, toListing(row)]));

    return {
        documents: ids.flatMap((id) => byId.get(id) ?? []),
        total: sorted.length,
        next,
    };
}

/**
 * People named in at least ten documents: the person filter's options, and
 * the only people given a name chip on a search result.
 *
 * Listing every passing mention buried the people the filter is for. A person
 * linked directly (the directory) is still added back to the filter by
 * `getPersonFilterOption`, so the control names who the URL filters by.
 */
export const PERSON_FILTER_MIN_DOCUMENTS = 10;

export async function getPeopleInUse(
    session: SessionFilter = SESSION_NUMBER,
): Promise<{ id: string; name: string; count: number }[]> {
    if (demoModeEnabled()) {
        return demoPeople(session).filter((person) => person.count >= PERSON_FILTER_MIN_DOCUMENTS);
    }
    return cachedPeopleInUse(session);
}

const cachedPeopleInUse = unstable_cache(
    loadPeopleInUse,
    ["getPeopleInUse-v5"],
    { tags: [ARCHIVE_CACHE_TAG], revalidate: ARCHIVE_CACHE_SECONDS },
);

async function loadPeopleInUse(
    session: SessionFilter = SESSION_NUMBER,
): Promise<{ id: string; name: string; count: number }[]> {
    // Documents, not credits: one set of minutes can name someone as both
    // present and reporting, and that is still one document.
    const credits = await prisma.documentContributor.findMany({
        where: { document: sessionWhere(session) },
        select: { hopkinsAffiliateId: true, documentId: true },
    });
    const documents = new Map<string, Set<string>>();
    for (const credit of credits) {
        const held = documents.get(credit.hopkinsAffiliateId) ?? new Set<string>();
        held.add(credit.documentId);
        documents.set(credit.hopkinsAffiliateId, held);
    }
    const ids = [...documents]
        .filter(([, held]) => held.size >= PERSON_FILTER_MIN_DOCUMENTS)
        .map(([id]) => id);
    if (!ids.length) return [];

    const people = await prisma.hopkinsAffiliate.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true },
    });

    return people
        .map((person) => ({
            id: person.id,
            name: person.name,
            count: documents.get(person.id)?.size ?? 0,
        }))
        .sort((left, right) => compareNamesBySurname(left.name, right.name));
}

/**
 * One person for the filter dropdown, including when they name no documents.
 *
 * Directory links can arrive with a person id that `getPeopleInUse` omits
 * because its count is zero. Without this the URL still filters while the
 * control reads "Anyone".
 */
export async function getPersonFilterOption(
    personId: string,
    session: SessionFilter = SESSION_NUMBER,
): Promise<{ id: string; name: string; count: number } | null> {
    const id = personId.trim();
    if (!id) return null;

    if (demoModeEnabled()) {
        return demoPeople(session).find((person) => person.id === id) ?? null;
    }

    const person = await prisma.hopkinsAffiliate.findUnique({
        where: { id },
        select: {
            id: true,
            name: true,
            _count: {
                select: {
                    contributions: { where: { document: sessionWhere(session) } },
                },
            },
        },
    });

    if (!person) return null;

    return {
        id: person.id,
        name: person.name,
        count: person._count.contributions,
    };
}

/**
 * Offices currently held by people the archive names, for the office filter.
 *
 * Restricted to seats (`position`) that are still held. A relationship the
 * directory has closed is a seat somebody used to hold, and an office category
 * outlives the last person in it -- which is how "WSE 1" and "WSE 4" went on
 * being offered in the filter long after the roster stopped being the thing
 * that named the school senators.
 */
export async function getOfficesInUse(
    session: SessionFilter = SESSION_NUMBER,
): Promise<{ id: string; name: string; count: number }[]> {
    if (demoModeEnabled()) return demoOffices();
    return cachedOfficesInUse(session);
}

const cachedOfficesInUse = unstable_cache(
    loadOfficesInUse,
    ["getOfficesInUse-v3"],
    { tags: [ARCHIVE_CACHE_TAG], revalidate: ARCHIVE_CACHE_SECONDS },
);

async function loadOfficesInUse(
    session: SessionFilter = SESSION_NUMBER,
): Promise<{ id: string; name: string; count: number }[]> {
    const held = {
        ...(session === "all" ? {} : { endedAt: null }),
        hopkinsAffiliate: {
            contributions: { some: { document: sessionWhere(session) } },
        },
    };

    const offices = await prisma.hopkinsCategory.findMany({
        where: {
            type: "position",
            hopkinsRelationships: { some: held },
        },
        select: {
            id: true,
            name: true,
            _count: { select: { hopkinsRelationships: { where: held } } },
        },
        orderBy: { name: "asc" },
    });

    return offices.map((office) => ({
        id: office.id,
        name: office.name,
        count: office._count.hopkinsRelationships,
    }));
}

/** Distinct contribution roles actually present, for the role filter. */
export async function getContributorRolesInUse(
    session: SessionFilter = SESSION_NUMBER,
): Promise<{ role: string; count: number }[]> {
    if (demoModeEnabled()) return demoRoles(session);
    return cachedContributorRolesInUse(session);
}

const cachedContributorRolesInUse = unstable_cache(
    loadContributorRolesInUse,
    ["getContributorRolesInUse-v3"],
    { tags: [ARCHIVE_CACHE_TAG], revalidate: ARCHIVE_CACHE_SECONDS },
);

async function loadContributorRolesInUse(
    session: SessionFilter = SESSION_NUMBER,
): Promise<{ role: string; count: number }[]> {
    const grouped = await prisma.documentContributor.groupBy({
        by: ["role"],
        where: { document: sessionWhere(session) },
        _count: { role: true },
        orderBy: { _count: { role: "desc" } },
    });

    return grouped.map((group) => ({
        role: group.role,
        count: group._count.role,
    }));
}

/** A document mentioned from somewhere else on the page. */
export type RelatedDocument = {
    id: string;
    slug?: string | null;
    title: string;
    kind: DocumentKind;
    sessionNumber: number | null;
    /** The link text the author wrote, when there was one. */
    anchorText?: string;
    sourceOffset?: number;
};

/** A link the author typed whose target has not been ingested. */
export type UnresolvedLink = {
    sourceOffset?: number;
    url: string;
    text: string;
    source: "drive" | "sharepoint";
};

/**
 * The other half of a meeting: an agenda's minutes, or the minutes' agenda.
 * A list rather than one document because the archive occasionally holds two
 * copies of one side, and picking a winner silently would be a guess.
 */
export type MeetingCounterpart = {
    role: MeetingRole;
    documents: RelatedDocument[];
};

/** One claim's supporting passage, on the same page as the claim. */
export type SummaryCitation = {
    annotationId: string;
    quote: string;
    /** Anchor into this document's own text. */
    href: string;
    orphaned: boolean;
};

export type DocumentRestatement = {
    content: string;
    status: SectionStatus;
    /**
     * Whether a model ever read the document.
     *
     * Only interesting alongside an empty status, where it separates the two
     * ways of having nothing to say: refused before it was sent, because there
     * was barely any text to send, or read and found to state nothing a
     * restatement would add. One sentence for both told readers that a full set
     * of minutes was a template.
     */
    readByModel: boolean;
    generatedAt: Date | null;
    citations: SummaryCitation[];
};

export type DocumentDetail = {
    id: string;
    /** The readable permalink segment, once the document has one; lib/slugs.ts. */
    slug?: string | null;
    /** The standardised name shown to readers. */
    title: string;
    /** The Drive filename, kept so the page can show what the author called it. */
    driveTitle: string;
    description: string;
    kind: DocumentKind;
    folderPath: string;
    /**
     * "walk" if filed in the master folder, "link" if reached from a link,
     * "newsletter" for an article the archive found in the student paper.
     */
    discoveredVia: string;
    /**
     * For a secondary source, the phrases found in its own text -- which is the
     * whole reason it is in an SGA archive, and so is said out loud rather than
     * left for somebody to infer. Empty for anything the SGA wrote.
     */
    matchedPhrases: string;
    /**
     * What "view source" opens: the Drive file, the redacted copy, or "" when
     * the original is withheld. See `sourceAccess`.
     */
    source: string;
    /** Whether the source is the original, a redacted copy, or withheld; lib/source-redaction.ts. */
    sourceAccess: SourceAccess;
    content: string;
    sessionNumber: number | null;
    /** False for documents belonging to a prior session. */
    isCurrentSession: boolean;
    lineageKey: string;
    legislationEdition?: { role: "draft" | "final"; counterpartId: string; counterpartSlug: string | null; passedOn: string } | null;
    /**
     * Other files holding this same document, folded into it (lib/duplicates.ts):
     * where each was filed, and its source when that may be shown.
     */
    filedCopies?: { id: string; format: string; folderPath: string; sourceHref: string | null }[];
    driveCreatedTime: Date | null;
    driveModifiedTime: Date | null;
    /** The date the document itself states, in its body or in its title. */
    datedAt: Date | null;
    /** Applied AI date. Partial values explain the precision of `datedAt`. */
    aiDateValue?: string | null;
    lastSyncedAt: Date | null;
    revisionCount: number;
    /** Set when this document is one half of an agenda/minutes pair. */
    meetingRole: MeetingRole | null;
    counterpart: MeetingCounterpart | null;
    agendaReferences?: RelatedDocument[];
    agendaUnresolvedLinks?: UnresolvedLink[];
    agendaMatches?: AgendaMatch[];
    agendaOutline?: { id: string; slug: string | null; sections: DocumentSection[] };
    /** Documents this one links to, in the order they appear in the text. */
    references: RelatedDocument[];
    /** Documents that link here -- usually the meetings that took this up. */
    referencedBy: RelatedDocument[];
    /**
     * Links the author typed whose targets we do not hold: a private Drive
     * bill, a SharePoint report that needs a JHU login. Shown so the URL is
     * not only buried in the body.
     */
    unresolvedLinks: UnresolvedLink[];
    /** The neutral restatement shown beside the document. */
    restatement: DocumentRestatement | null;
    /**
     * `content` parsed into markdown blocks with the citations already
     * highlighted. Rendering is a plain walk over this; no offset arithmetic
     * belongs in a component.
     */
    blocks: Block[];
    /** People the document names, with the line each was read from. */
    contributors: {
        id: string;
        name: string;
        role: string;
        note: string | null;
        evidence: string;
    }[];
    /** Drive account provenance. Not authorship -- see the schema comment. */
    driveOwnerName: string | null;
    driveLastEditorName: string | null;
    /**
     * Set when the source file has changed by more than the site will publish
     * unread, and the text below is the last version that was checked. The
     * string is the reader-facing explanation; see lib/integrity.ts.
     */
    heldNotice: string | null;
    /** Whether anyone holding the link can edit the source file. */
    anyoneCanEdit: boolean | null;
};

/** Shape shared by both directions of the reference graph. */
const relatedSelect = {
    id: true,
    slug: true,
    title: true,
    displayTitle: true,
    kind: true,
    sessionNumber: true,
} as const;

function toRelated(
    document: {
        id: string;
        slug: string | null;
        title: string;
        displayTitle: string;
        kind: string;
        sessionNumber: number | null;
    },
    anchorText?: string,
): RelatedDocument {
    return {
        id: document.id,
        slug: document.slug,
        title: document.displayTitle || document.title,
        kind: isDocumentKind(document.kind) ? document.kind : "unknown",
        sessionNumber: document.sessionNumber,
        ...(anchorText ? { anchorText } : {}),
    };
}

function normaliseStatus(status: string): SectionStatus {
    return status === "fresh" || status === "stale" || status === "failed"
        ? status
        : "empty";
}

/**
 * Mark the images that are copies of the site's seal (lib/seal.ts).
 *
 * Only block images near the top are read: a bill's title block is the one
 * place the seal is drawn differently, and it opens the document.
 */
async function markSiteSeals(images: DocumentImage[]): Promise<DocumentImage[]> {
    const candidates = images.filter(image => !image.inline && image.offset <= SEAL_SEARCH_CHARACTERS).slice(0, 3);
    const ids = candidates.flatMap(image => /\/api\/document-images\/([^/?#]+)$/.exec(image.src)?.[1] ?? []);
    if (!ids.length) return images;
    const { isSiteSeal } = await import("@/lib/seal");
    const rows = await prisma.documentImage.findMany({ where: { id: { in: ids } }, select: { id: true, bytes: true } });
    const seals = new Set<string>();
    for (const row of rows) if (await isSiteSeal(row.bytes)) seals.add(`/api/document-images/${row.id}`);
    return seals.size ? images.map(image => seals.has(image.src) ? { ...image, seal: true } : image) : images;
}

/** How far into a document a letterhead seal can sit. */
const SEAL_SEARCH_CHARACTERS = 600;

// Built per call so the entry carries this document's tag (lib/archive-cache.ts).
const cachedDocument = (documentId: string) => unstable_cache(
    loadDocument,
    // v5: images carry `seal`. v6: documents carry `slug`. v7: document tags.
    // v8: `filedCopies`.
    ["document-detail-v12"],
    { tags: documentCacheTags(documentId), revalidate: DOCUMENT_CACHE_SECONDS },
);

export async function getDocument(documentId: string): Promise<DocumentDetail | null> {
    if (demoModeEnabled()) return demoDocument(documentId);
    const document = await cachedDocument(documentId)(documentId);
    if (!document) return null;
    return hydrateDocumentDetail(document);
}

export function hydrateDocumentDetail(document: DocumentDetail): DocumentDetail {
    // Next's Data Cache serializes Dates as strings. Keep the public contract
    // identical on cold and warm reads, without mutating the cached object.
    const date = (value: Date | null) => value === null ? null : new Date(value);
    return {
        ...document,
        driveCreatedTime: date(document.driveCreatedTime),
        driveModifiedTime: date(document.driveModifiedTime),
        datedAt: date(document.datedAt),
        lastSyncedAt: date(document.lastSyncedAt),
        restatement: document.restatement ? {
            ...document.restatement,
            generatedAt: date(document.restatement.generatedAt),
        } : null,
    };
}

/** Uncached entry point for CLI jobs and checks outside a Next request. */
export async function loadDocument(
    documentId: string,
    versionId?: string,
): Promise<DocumentDetail | null> {
    if (demoModeEnabled()) return demoDocument(documentId);
    const listed = listedOnly();
    const hidden = new Set(listed.id.notIn);
    const document = await prisma.document.findUnique({
        where: { id: documentId },
        select: {
            id: true,
            slug: true,
            driveFileId: true,
            title: true,
            displayTitle: true,
            description: true,
            kind: true,
            folderPath: true,
            discoveredVia: true,
            matchedPhrases: true,
            source: true,
            content: true,
            sessionNumber: true,
            lineageKey: true,
            driveCreatedTime: true,
            driveModifiedTime: true,
            datedAt: true,
            aiDateValue: true,
            lastSyncedAt: true,
            meetingRole: true,
            meetingKey: true,
            mimeType: true,
            driveOwnerName: true,
            driveLastEditorName: true,
            reviewState: true,
            heldReason: true,
            heldRevisionId: true,
            anyoneCanEdit: true,
            redactedSource: { select: { status: true } },
            duplicates: {
                select: {
                    id: true, title: true, driveFileId: true, source: true, content: true, discoveredVia: true,
                    mimeType: true, folderPath: true, redactedSource: { select: { status: true } },
                },
                orderBy: { driveFileId: "asc" },
            },
            documentAnnotations: {
                where: { orphanedAt: null },
                select: { id: true, startOffset: true, endOffset: true },
            },
            contributors: {
                select: {
                    role: true,
                    note: true,
                    evidence: true,
                    hopkinsAffiliate: { select: { id: true, name: true } },
                },
                orderBy: [{ role: "asc" }, { hopkinsAffiliate: { name: "asc" } }],
            },
            referencesOut: {
                where: { toDocument: listed },
                select: { anchorText: true, toDocument: { select: relatedSelect } },
                orderBy: { ordinal: "asc" },
            },
            referencesIn: {
                where: { fromDocument: listed },
                select: { fromDocument: { select: relatedSelect } },
                orderBy: { fromDocument: { title: "asc" } },
            },
            summary: {
                select: {
                    content: true,
                    status: true,
                    model: true,
                    generatedAt: true,
                    citations: {
                        orderBy: { ordinal: "asc" },
                        select: {
                            annotationId: true,
                            annotation: {
                                select: { id: true, content: true, orphanedAt: true },
                            },
                        },
                    },
                },
            },
            _count: { select: { revisions: true } },
        },
    });

    if (!document) return null;
    // Decide access from the current family BEFORE replacing text with a snapshot.
    const family = [document, ...document.duplicates];
    const restricted = originalBlocked(family) || family.some(row =>
        row.redactedSource || requiresReview(row.title, row.content));
    const currentTitle = document.title;
    let historical = false;
    let imageVersionTime = document.driveModifiedTime;
    if (versionId && document.discoveredVia !== "archive") {
        const version = await prisma.documentVersion.findFirst({
            where: { id: versionId, status: "published", revision: { documentId } },
            include: { revision: true },
        });
        if (!version) return null;
        imageVersionTime = version.sourceModifiedTime;
        // Old exports retained image payloads that the current text strips.
        // Reuse summaries and their original offsets only when cleaned text matches.
        if (version.revision.content !== document.content &&
            sanitizeExport(version.revision.content) !== document.content) {
            historical = true;
            document.content = redactPersonalData(version.revision.content, {
                personal: isPersonalDocument(currentTitle) || isPersonalDocument(version.revision.title),
            });
            document.title = version.revision.title;
            document.displayTitle = "";
            document.description = "";
            document.documentAnnotations = [];
            document.summary = null;
            document.contributors = [];
            document.driveLastEditorName = version.revision.editorName || null;
        }
    }

    const edition = historical ? undefined : LEGISLATION_EDITIONS.find(item => item.draftFileId === document.driveFileId || item.finalFileId === document.driveFileId);
    const copies = edition ? await prisma.document.findMany({
        where: { ...listed, driveFileId: { in: [edition.draftFileId, edition.finalFileId] }, reviewState: "published" },
        select: { id: true, slug: true, driveFileId: true, content: true },
    }) : [];
    const finalCopy = edition ? copies.find(copy => copy.driveFileId === edition.finalFileId && findQuote(copy.content, edition.passageQuote)) : undefined;
    const counterpart = edition ? copies.find(copy => copy.driveFileId !== document.driveFileId) : undefined;
    const legislationEdition = edition && finalCopy && counterpart ? {
        role: document.driveFileId === edition.finalFileId ? "final" as const : "draft" as const,
        counterpartId: counterpart.id, counterpartSlug: counterpart.slug, passedOn: edition.passedOn,
    } : null;

    const derivedMeeting = meetingForDocument(document);
    const meetingRole = derivedMeeting.role || (isMeetingRole(document.meetingRole)
        ? document.meetingRole
        : null);

    // The other side of the pair: same meeting, opposite role. Restricting to
    // the opposite role is what stops two sets of minutes for one meeting from
    // being presented as each other's agenda.
    const wantedRole: MeetingRole | null =
        meetingRole === "agenda" ? "minutes" : meetingRole === "minutes" ? "agenda" : null;

    const counterpartDocuments =
        (derivedMeeting.key || document.meetingKey) && wantedRole
            ? await prisma.document.findMany({
                where: {
                    ...listed,
                    sessionNumber: document.sessionNumber,
                    kind: document.kind,
                    OR: [
                        { meetingKey: derivedMeeting.key || document.meetingKey },
                        ...(document.meetingKey ? [{ meetingKey: document.meetingKey }] : []),
                        ...(document.datedAt ? [{ datedAt: document.datedAt }] : []),
                    ],
                    NOT: { id: document.id },
                },
                select: { ...relatedSelect, content: true, folderPath: true, datedAt: true, driveCreatedTime: true, createdAt: true, meetingKey: true, meetingRole: true },
                orderBy: { title: "asc" },
            })
            : [];

    const allCounterparts = counterpartDocuments.filter(row => {
        const other = meetingForDocument(row);
        if (derivedMeeting.key && other.key) return other.key === derivedMeeting.key && other.role === wantedRole;
        return !!document.meetingKey && row.meetingKey === document.meetingKey && row.meetingRole === wantedRole;
    });
    const matchedCounterparts = wantedRole === "agenda" ? oldestAgenda(allCounterparts) : allCounterparts;
    const selectedAgenda = wantedRole === "agenda" ? matchedCounterparts[0] : undefined;
    // Resolve only hyperlinks in the published text, including agendas whose
    // reference graph has not yet been refreshed by sync.
    const agendaLinks = wantedRole === "agenda"
        ? matchedCounterparts.flatMap(row => extractDocumentLinks(row.content)) : [];
    const mappingCache = wantedRole === "agenda" && matchedCounterparts.length
        ? await prisma.generatedSection.findMany({ where: { key: { in: matchedCounterparts.map(row => agendaMappingKey(document.id, row.id)) }, status: "fresh" }, select: { key: true, promptHash: true, content: true } }) : [];
    const agendaMatches = matchedCounterparts.flatMap(agenda => {
        const cached = mappingCache.find(row => row.key === agendaMappingKey(document.id, agenda.id));
        if (!cached || cached.promptHash !== agendaMappingHash(document.content, agenda.content)) return [];
        try { return validateAgendaMatches(JSON.parse(cached.content), document.content, agenda.content, agenda.id); }
        catch { return []; }
    }).sort((a, b) => a.startOffset - b.startOffset);
    const agendaTargets = agendaLinks.length ? await prisma.document.findMany({
        where: { driveFileId: { in: agendaLinks.map(link => link.fileId) } },
        select: { ...relatedSelect, driveFileId: true },
    }) : [];
    const agendaReferences = new Map<string, RelatedDocument>();
    for (const match of agendaMatches) {
        match.minutesHref = `#minutes-${match.startOffset}`;
        const agenda = matchedCounterparts.find(row => row.id === match.agendaId);
        if (!agenda) continue;
        match.agendaPath = documentPath(agenda);
        const links = agendaSectionLinks(agenda.content, match.sectionId);
        match.linkedDocumentIds = agendaTargets.filter(row => !hidden.has(row.id) && links.some(link => link.fileId === row.driveFileId)).map(row => row.id);
        match.linkedUrls = [];
    }
    for (const link of agendaLinks) {
        const target = agendaTargets.find(row => row.driveFileId === link.fileId);
        if (target && !hidden.has(target.id) && target.id !== document.id && !matchedCounterparts.some(row => row.id === target.id)) {
            if (!agendaReferences.has(target.id)) agendaReferences.set(target.id, toRelated(target, link.text));
        }
    }

    const outgoing = extractDocumentLinks(document.content);
    const internal = extractInternalDocumentLinks(document.content);
    const linkedTargets = outgoing.length || internal.length ? await prisma.document.findMany({
        where: { OR: [
            { driveFileId: { in: outgoing.map(link => link.fileId) } },
            { id: { in: internal.map(link => link.documentId) }, reviewState: "published" },
            // A link typed with a slug, current or retired.
            { slugs: { some: { slug: { in: internal.map(link => link.documentId) } } }, reviewState: "published" },
        ] },
        select: { ...relatedSelect, driveFileId: true, slugs: { select: { slug: true } } },
    }) : [];
    const directReferences = new Map<string, RelatedDocument>();
    for (const link of outgoing) {
        const target = linkedTargets.find(row => row.driveFileId === link.fileId);
        if (target && !hidden.has(target.id) && target.id !== document.id && !directReferences.has(target.id)) directReferences.set(target.id, { ...toRelated(target, link.text), sourceOffset: link.offset });
    }
    for (const link of internal) {
        const target = linkedTargets.find(row => row.id === link.documentId || row.slugs.some(claim => claim.slug === link.documentId));
        if (target && !hidden.has(target.id) && target.id !== document.id && !directReferences.has(target.id)) {
            directReferences.set(target.id, { ...toRelated(target, /^https?:|^\//i.test(link.text.replace(/\\/g, "")) ? "" : link.text), sourceOffset: link.offset });
        }
    }
    const amendmentReview = document.reviewState === "held" && document.heldRevisionId
        ? await prisma.amendmentClearance.findFirst({
            where: { documentId: document.id, revisionId: document.heldRevisionId },
            orderBy: { checkedAt: "desc" }, select: { reason: true },
        }).catch(() => null)
        : null;
    function accessFor(row: NonNullable<typeof document> | NonNullable<typeof document>["duplicates"][number]) {
        const reporting = row.discoveredVia === "newsletter" || row.discoveredVia === "gazette";
        return sourceAccess({ ...row,
            source: reporting ? row.source : `/api/documents/${row.id}/original`,
            redactedSourceStatus: row.redactedSource?.status ?? (restricted ? "pending" : null),
        });
    }
    const access = accessFor(document);
    const destinations = new Map<string, string>();
    for (const link of outgoing) {
        const target = linkedTargets.find(row => row.driveFileId === link.fileId);
        if (target && !hidden.has(target.id) && target.id !== document.id) destinations.set(link.url, documentPath(target));
    }
    const media = await loadDocumentMedia(document.id, document.content, versionId, imageVersionTime);

    return publicArchiveData<DocumentDetail>({
        slug: document.slug,
        meetingRole,
        counterpart:
            wantedRole && matchedCounterparts.length > 0
                ? { role: wantedRole, documents: matchedCounterparts.map((row) => toRelated(row)) }
                : null,
        agendaReferences: [...agendaReferences.values()],
        agendaUnresolvedLinks: [],
        agendaMatches,
        agendaOutline: selectedAgenda ? { id: selectedAgenda.id, slug: selectedAgenda.slug, sections: agendaOutlineWithLinks(selectedAgenda.content, link => {
            const target = agendaTargets.find(row => row.driveFileId === link.fileId);
            if (!target || hidden.has(target.id) || target.id === document.id || matchedCounterparts.some(row => row.id === target?.id)) return undefined;
            return { title: link.text || (target ? toRelated(target).title : "Document"),
                href: target ? documentPath(target) : link.url };
        }) } : undefined,
        references: [...directReferences.values()].sort((a, b) => (a.sourceOffset ?? 0) - (b.sourceOffset ?? 0)),
        referencedBy: document.referencesIn.map((edge) => toRelated(edge.fromDocument)),
        unresolvedLinks: [],
        restatement: document.summary
            ? {
                content: document.summary.content,
                status: normaliseStatus(document.summary.status),
                readByModel: document.summary.model !== "",
                generatedAt: document.summary.generatedAt,
                citations: document.summary.citations.map((citation) => ({
                    annotationId: citation.annotationId,
                    quote: citation.annotation.content,
                    href: `#annotation-${citation.annotationId}`,
                    orphaned: citation.annotation.orphanedAt !== null,
                })),
            }
            : null,
        id: document.id,
        title: document.displayTitle || document.title,
        driveTitle: document.title,
        description: document.description,
        kind: isDocumentKind(document.kind) ? document.kind : "unknown",
        folderPath: document.folderPath,
        discoveredVia: document.discoveredVia,
        matchedPhrases: document.matchedPhrases,
        source: access.href ?? "",
        sourceAccess: { ...access, protectedIds: [] },
        content: document.content,
        sessionNumber: document.sessionNumber,
        isCurrentSession: document.sessionNumber === SESSION_NUMBER,
        lineageKey: document.lineageKey,
        legislationEdition,
        filedCopies: document.duplicates.map(copy => ({
            id: copy.id,
            format: copyFormatLabel(copy.mimeType),
            folderPath: copy.folderPath,
            // A copy's original holds the same personal details as this one's.
            sourceHref: accessFor(copy).href,
        })),
        driveCreatedTime: document.driveCreatedTime,
        driveModifiedTime: document.driveModifiedTime,
        datedAt: document.datedAt,
        aiDateValue: document.aiDateValue,
        lastSyncedAt: document.lastSyncedAt,
        revisionCount: document._count.revisions,
        // A spreadsheet is rendered as a table rather than as the raw export.
        // The stored text is untouched -- citations still index into the CSV
        // exactly as it came out of Drive -- and only the parse differs.
        // The "## Sources" footer of an archive record links the Drive file too.
        blocks: protectSourceLinks(renderDocument(document.content, document.documentAnnotations, {
            // A PDF's pictures are noted in its text, never shown.
            images: isPdfFile({ name: document.title, mimeType: document.mimeType })
                ? pdfImageMarkers(document.id, document.content)
                : await markSiteSeals(media.images),
            smallCaps: media.smallCaps,
            superscript: media.superscript,
            navigationTargets: agendaMatches.map(match => ({ id: `minutes-${match.startOffset}`, offset: match.startOffset })),
            sheetDelimiter: sheetDelimiter(document.mimeType),
        }), access),
        contributors: document.contributors.map((entry) => ({
            id: entry.hopkinsAffiliate.id,
            name: entry.hopkinsAffiliate.name,
            role: entry.role,
            note: entry.note,
            evidence: entry.evidence,
        })),
        driveOwnerName: document.driveOwnerName,
        driveLastEditorName: document.driveLastEditorName,
        heldNotice:
            document.reviewState === "held"
                ? heldNotice(document.heldReason) + (amendmentReview ? " Latest check: " + amendmentReviewMessage(amendmentReview.reason) : "")
                : null,
        anyoneCanEdit: document.anyoneCanEdit,
    }, destinations);
}

/** Distinct kinds actually present, for building filters without empty options. */
export async function getDocumentKindsInUse(
    session: SessionFilter = SESSION_NUMBER,
): Promise<{ kind: string; count: number }[]> {
    if (demoModeEnabled()) return demoKinds(session);
    return cachedDocumentKindsInUse(session);
}

const cachedDocumentKindsInUse = unstable_cache(
    loadDocumentKindsInUse,
    ["getDocumentKindsInUse-v4"],
    { tags: [ARCHIVE_CACHE_TAG], revalidate: ARCHIVE_CACHE_SECONDS },
);

async function loadDocumentKindsInUse(
    session: SessionFilter = SESSION_NUMBER,
): Promise<{ kind: string; count: number }[]> {
    const grouped = await prisma.document.groupBy({
        by: ["kind", "meetingRole"],
        where: sessionWhere(session),
        _count: { kind: true },
    });

    const counts = new Map<string, number>();
    for (const group of grouped) {
        if (!isDocumentKind(group.kind)) continue;
        const category = documentCategory(group.kind, group.meetingRole);
        counts.set(category, (counts.get(category) ?? 0) + group._count.kind);
    }
    return [...counts].map(([kind, count]) => ({ kind, count }))
        .sort((a, b) => DOCUMENT_CATEGORIES.indexOf(a.kind) - DOCUMENT_CATEGORIES.indexOf(b.kind));
}

/** Version history for a document, newest first. Content excluded. */
export async function getDocumentRevisions(documentId: string) {
    if (demoModeEnabled()) return [];
    return prisma.documentRevision.findMany({
        where: { documentId },
        select: {
            id: true,
            title: true,
            contentHash: true,
            driveModifiedTime: true,
            fetchedAt: true,
        },
        orderBy: { fetchedAt: "desc" },
    });
}

/** What a /documents/<segment> URL names, and where it should live. */
export type DocumentAddress = { id: string; slug: string | null };

/** The document a standing alias names today; see DOCUMENT_ALIASES. */
async function loadAliasTarget(alias: DocumentAlias): Promise<DocumentAddress | null> {
    if (alias === "rules") {
        const rows = await prisma.document.findMany({
            where: { kind: "bill.senate_rules", reviewState: { in: ["published", "held"] }, NOT: { content: "" } },
            select: { id: true, slug: true, title: true, displayTitle: true, kind: true, folderPath: true, datedAt: true, driveModifiedTime: true },
        });
        const current = currentRulesBill(rows);
        return current ? { id: current.id, slug: current.slug } : null;
    }
    const kind = alias === "bylaws" ? "guiding.bylaws" : "guiding.constitution";
    const lineage = alias === "bylaws" ? "sga bylaws" : "sga constitution";
    const rows = await prisma.document.findMany({
        // A held edit leaves the last checked text standing, as on the home page.
        where: { kind, reviewState: { in: ["published", "held"] }, NOT: { content: "" } },
        select: { id: true, slug: true, title: true, kind: true, folderPath: true, datedAt: true, driveModifiedTime: true },
    });
    // The SGA's own instrument: not the CSE's or the YCC's constitution.
    const current = currentEditions(rows).find(row => governingLineageKey(row.kind, row.title) === lineage);
    return current ? { id: current.id, slug: current.slug } : null;
}

/** A filed copy's address is the kept document's; see lib/duplicates.ts. */
const addressSelect = { id: true, slug: true, duplicateOf: { select: { id: true, slug: true } } } satisfies Prisma.DocumentSelect;

function keptAddress(document: Prisma.DocumentGetPayload<{ select: typeof addressSelect }> | null | undefined): DocumentAddress | null {
    if (!document) return null;
    return document.duplicateOf ?? { id: document.id, slug: document.slug };
}

async function loadDocumentAddress(segment: string): Promise<DocumentAddress | null> {
    if (isDocumentAlias(segment)) return loadAliasTarget(segment);
    if (isDocumentUuid(segment)) {
        const document = await prisma.document.findUnique({ where: { id: segment.toLowerCase() }, select: addressSelect });
        if (document) return keptAddress(document);
    }
    // A current slug or one a later title replaced; either way, the document.
    const claim = await prisma.documentSlug.findUnique({
        where: { slug: segment.toLowerCase() },
        select: { document: { select: addressSelect } },
    });
    return keptAddress(claim?.document);
}

// Built per call so the entry, and the page rendered at this address, carries
// the address's own tag: the page check (lib/archive-cache.ts) expires an
// address when a slug, an alias or a folded copy moves it, or when a document
// first appears at it, rather than every document page.
// v5: a filed copy resolves to the copy kept. v6: per-address tags.
const cachedDocumentAddress = (segment: string) => unstable_cache(
    loadDocumentAddress,
    ["document-address-v6"],
    { tags: [DOCUMENT_PAGES_TAG, documentAddressTag(segment)], revalidate: DOCUMENT_CACHE_SECONDS },
);

/**
 * Resolve a document URL segment: a UUID, the document's slug, a slug it had
 * before a rename, or a standing alias. Callers redirect when the segment is
 * not `canonical`; an alias is its own canonical address, so it renders the
 * document in place.
 */
export async function resolveDocumentAddress(segment: string): Promise<(DocumentAddress & { canonical: string }) | null> {
    if (demoModeEnabled()) return { id: segment, slug: null, canonical: segment };
    const lowered = segment.toLowerCase();
    const address = await cachedDocumentAddress(lowered)(lowered);
    if (!address) return null;
    return { ...address, canonical: isDocumentAlias(lowered) ? lowered : address.slug ?? address.id };
}
