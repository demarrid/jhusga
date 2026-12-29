import { archiveMeetings } from "@/config/archive-meetings";
import { classifyArchiveRecord } from "@/lib/archive-record-kinds";
import archiveReviewedCategories from "@/config/archive-reviewed-categories.json";
import archiveReviewedKinds from "@/config/archive-reviewed-kinds.json";
/**
 * Document taxonomy.
 *
 * Stored on Document.kind as a plain string rather than a Postgres enum: the
 * taxonomy grows as the SGA adds document types, and adding one should not
 * require a schema migration. The tuple below is the canonical list, and the
 * type guard keeps application code honest about it.
 */
import { toPlainText } from "@/lib/markdown";

export const DOCUMENT_KINDS = [
    "minutes.executive",
    "minutes.senate",
    "minutes.committee",
    "minutes.judicial",
    "bill.senate_rules",
    "bill.funding",
    "bill.bylaws_amendment",
    "bill.constitution_amendment",
    "bill.bylaws_constitution_amendment",
    "bill.other",
    "resolution",
    "senate.order",
    "guiding.constitution",
    "guiding.bylaws",
    "guiding.other",
    "judicial.writ_of_certiorari",
    "judicial.writ_of_mandamus",
    "judicial.writ",
    "judicial.advisory_opinion",
    "judicial.opinion",
    "judicial.order",
    "judicial.complaint",
    "judicial.other",
    "attendance",
    "directory",
    "tracker",
    "presentation",
    "template",
    "newsletter.article",
    "gazette.article",
    "minutes.class_council",
    "minutes.other",
    "notes.meeting",
    "report",
    "plan",
    "correspondence",
    "statement",
    "schedule",
    "survey",
    "application",
    "resume",
    "finance.record",
    "reference",
    "transition",
    "event.material",
    "media",
    "working.document",
    "petition",
    "election",
    "collection",
    "unknown",
] as const;

export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** Reviewed exceptions follow Drive identity across renames and future syncs. */
const REVIEWED_DOCUMENT_KINDS: Record<string, DocumentKind> = {
    ...archiveReviewedKinds as Record<string, DocumentKind>,
    ...Object.fromEntries(Object.entries(archiveReviewedCategories).map(([id, record]) => [id, record.kind as DocumentKind])),
    // General Plan is working notes about the bylaws.
    "1an78T3Wl0r6Yh1hTfbyKGdXTPtA9LScD7FaTbOo0ceI": "plan",
    "1sK0Q2N8sjJ-WJNFAgwaZHAtxAPUzyB2x5b36m3XP7qM": "bill.funding",
    "1LGp96ElM0w4a4qpAgnNiHWndpq6fd1hv14_mgWkXjWs": "unknown",
    "12IpFP0qlLBDgPkzxJuXGSZA8KWyDSOnLdjnvuFTRzLk": "presentation",
    // On the State of Programming: slides whose contents list is headed AGENDA.
    "1uX_CF0xuhM7Wud2_lWrCPGPNcNkHtsfx": "presentation",
};

export function isDocumentKind(value: string): value is DocumentKind {
    return (DOCUMENT_KINDS as readonly string[]).includes(value);
}

/**
 * Kinds the rule below would misname.
 *
 * "Newsletter / Article" reads as a newsletter the SGA sends out, which is the
 * one thing this kind is not. The paper spells its own name with the hyphen.
 */
const KIND_LABELS: Partial<Record<DocumentKind, string>> = {
    "newsletter.article": "News-Letter article",
    "gazette.article": "Gazette article",
    "judicial.writ_of_certiorari": "Judiciary / Writ of certiorari",
    "judicial.writ_of_mandamus": "Judiciary / Writ of mandamus",
    "judicial.advisory_opinion": "Judiciary / Advisory opinion",
    "bill.bylaws_constitution_amendment": "Bill / Bylaws and constitutional amendment",
    resolution: "Resolution",
    "senate.order": "Senate authorization order",
    presentation: "Presentation",
    template: "Template",
    "notes.meeting": "Meeting notes",
    "finance.record": "Financial record",
    "event.material": "Event materials",
    "working.document": "Working document",
    reference: "Reference material",
    transition: "Transition guide",
    media: "Photos and graphics",
    resume: "Resume / CV",
    plan: "Plan / Proposal",
    survey: "Survey / Feedback",
    application: "Application / Evaluation",
    election: "Election materials",
    collection: "Archive collection",
    unknown: "Uncategorized",
};

/** "bill.bylaws_amendment" -> "Bill / Bylaws amendment". */
export function documentKindLabel(kind: string, meetingRole?: string | null): string {
    kind = documentCategory(kind, meetingRole);
    const label = isDocumentKind(kind) ? KIND_LABELS[kind] : undefined;
    if (label) return label;

    return kind
        .split(".")
        .map((part) => part.replace(/_/g, " "))
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" / ");
}

/** Browse categories split meeting records using their archived role.
 * Stored kinds remain stable for meeting pairing and evidence processing. */
export const DOCUMENT_CATEGORIES = DOCUMENT_KINDS.flatMap((kind) =>
    kind.startsWith("minutes.") ? [kind.replace("minutes.", "agenda."), kind] : [kind],
);

export function isDocumentCategory(value: string): boolean {
    return DOCUMENT_CATEGORIES.includes(value);
}

export function documentCategory(kind: string, meetingRole?: string | null): string {
    return kind.startsWith("minutes.") && meetingRole === "agenda"
        ? kind.replace("minutes.", "agenda.") : kind;
}

export function documentCategoryFilter(category?: string) {
    if (!category || !isDocumentCategory(category)) return {};
    if (category.startsWith("agenda.")) {
        return { kind: category.replace("agenda.", "minutes."), meetingRole: "agenda" };
    }
    if (category.startsWith("minutes.")) {
        return { kind: category, NOT: { meetingRole: "agenda" } };
    }
    return { kind: category };
}

/**
 * Kinds that are *about* the SGA rather than *by* it.
 *
 * Everything else in the archive is a document somebody with a seat wrote,
 * filed, or put in front of the Senate, and the whole pipeline is built on that
 * assumption: a document can be cited as evidence of what the SGA did, its
 * title can be rewritten into the SGA's house style, its text can be diffed
 * against last session's copy of itself, and a change to it is a change the SGA
 * made and might need reviewing.
 *
 * None of that holds for a News-Letter article. It is a published, immutable
 * secondary source written by people the SGA has no authority over, and reading
 * it as an SGA record would let the archive attribute a reporter's
 * characterisation to the body it was reporting on. So the passes that assume
 * authorship refuse these kinds outright rather than being taught to handle
 * them: see `meetingFor`, `canonicalTitle`, and the corpus passes in
 * lib/sync.ts. lib/search.ts keeps them in a current-focus question: they
 * are reporting, not superseded editions of the rules.
 *
 * The same holds for The Johns Hopkins Gazette, the university's own paper,
 * which reported on the student government from the administration's side.
 */
export const SECONDARY_KINDS: DocumentKind[] = ["newsletter.article", "gazette.article"];

/** The paper a secondary kind was published in, as a reader would name it. */
export function secondaryPublisher(kind: string | null | undefined): { name: string; short: string } | null {
    if (kind === "newsletter.article") return { name: "The Johns Hopkins News-Letter", short: "the News-Letter" };
    if (kind === "gazette.article") return { name: "The Johns Hopkins Gazette", short: "the Gazette" };
    return null;
}

export function isSecondaryKind(kind: string | null | undefined): boolean {
    return (SECONDARY_KINDS as readonly string[]).includes(kind ?? "");
}

/**
 * Kinds that carry binding rules. Interpretations of how the SGA is *currently*
 * structured should be grounded in these, never in meeting minutes, which
 * record discussion rather than adopted text.
 */
export const AUTHORITATIVE_KINDS: DocumentKind[] = [
    "guiding.constitution",
    "guiding.bylaws",
    "guiding.other",
    "bill.constitution_amendment",
    "bill.bylaws_amendment",
    "bill.senate_rules",
    "bill.bylaws_constitution_amendment",
    "judicial.writ_of_certiorari",
    "judicial.writ_of_mandamus",
    "judicial.writ",
    "judicial.advisory_opinion",
    "judicial.opinion",
    "judicial.order",
];

/**
 * Kinds worth comparing across sessions.
 *
 * Each session adopts its own constitution and bylaws, so the diff between two
 * sessions' copies *is* the amendment record, and is the reason the archive
 * keeps prior sessions at all. Nothing else gains from the comparison: the
 * documents that otherwise share a lineage key are bill templates, link
 * indexes, and meeting agendas sitting beside the copy somebody made of them,
 * where a line-by-line diff answers a question nobody asked.
 */
export const COMPARABLE_KINDS: DocumentKind[] = [
    "guiding.constitution",
    "guiding.bylaws",
    "guiding.other",
];

export function isComparableKind(kind: string): boolean {
    return (COMPARABLE_KINDS as readonly string[]).includes(kind);
}

/**
 * Whose meeting a string says it was, or null if it says nothing.
 *
 * Ordered most specific first, so a committee -- which is a committee of the
 * Senate, and whose minutes routinely mention it -- is not read as the Senate.
 */
function minutesKind(text: string): DocumentKind | null {
    if (/exec/.test(text)) return "minutes.executive";
    if (/judicial|judiciary/.test(text)) return "minutes.judicial";
    if (/committee|commitee/.test(text)) return "minutes.committee";
    if (/senate|general sga|general body|\bgbm\b/.test(text)) return "minutes.senate";
    return null;
}

/**
 * Best-effort classification from a document's Drive folder path and title.
 *
 * Deliberately conservative: anything unrecognised stays "unknown" rather than
 * being guessed into an authoritative kind, since that would let an arbitrary
 * document be cited as binding rules.
 */
export function classifyDocument(input: {
    name: string;
    folderPath: string;
    driveFileId?: string;
    content?: string;
    /** The name the site shows, when it has already been rewritten. */
    displayTitle?: string;
    mimeType?: string;
}): DocumentKind {
    const reviewed = input.driveFileId ? REVIEWED_DOCUMENT_KINDS[input.driveFileId] : undefined;
    if (reviewed) return reviewed;
    const meeting = input.driveFileId && archiveMeetings[input.driveFileId];
    if (meeting) return `minutes.${meeting.body}`;
    const name = input.name.toLowerCase();
    const shown = (input.displayTitle ?? "").toLowerCase();
    const path = input.folderPath.toLowerCase();
    // The Drive filename and the house title both count: "Copy of Senate GBM
    // #15" is still a Senate agenda once recordTitles has said so, and a
    // Google Slides file is a presentation even when it is titled "Updates".
    const titled = `${name} ${shown}`.replace(/_/g, " ").replace(/\s+/g, " ").trim();
    const haystack = `${path}/${titled}`;

    if (isPresentation(input.mimeType, titled, path) && !/\btemplate\b/.test(titled)) return "presentation";
    const archiveRecord = classifyArchiveRecord(input);
    if (archiveRecord) return archiveRecord;

    if (/attendance/.test(haystack)) return "attendance";
    if (/roster|email list|contact list|contact sheet|directory/.test(haystack)) return "directory";

    // A member's personal rewrite may reproduce the bylaws, but it is not an
    // adopted instrument and must not be presented or searched as one.
    if (/\bpersonal rewrite\b/.test(titled)) return "working.document";

    // A bill template is not a bill. Checked before the legislation rules so
    // "SGA Bill Template" does not become one.
    if (/\btemplate\b/.test(titled)) return "template";

    // Voting registers and tracking sheets are records, not legislation.
    if (/vot(?:ing|e) records?|tracksheet|initiative tracker|bill tracker/.test(titled)) return "tracker";

    const body = (input.content ?? "").split("\n").map(toPlainText).join("\n");
    const caption = body.slice(0, 1500);
    const amendmentCaption = /^(?:a\s+)?(?:bill|act)\s+to\s+amend\b[^.\n]{0,100}/im.exec(caption)?.[0] ?? "";
    const bylawsAmendment = /bylaws?/i.test(amendmentCaption);
    const constitutionAmendment = /constitution/i.test(amendmentCaption)
        || /constitutional amendments? proposed in this bill/i.test(body);
    if (bylawsAmendment && constitutionAmendment) return "bill.bylaws_constitution_amendment";
    if (bylawsAmendment) return "bill.bylaws_amendment";
    if (constitutionAmendment) return "bill.constitution_amendment";

    if (/bylaw|constitution/.test(titled) && /amendment|amend\b|resolution/.test(titled)) {
        if (/bylaw/.test(titled) && /constitution/.test(titled)) return "bill.bylaws_constitution_amendment";
        return /bylaw/.test(titled) ? "bill.bylaws_amendment" : "bill.constitution_amendment";
    }

    // Slides and briefing decks remain presentations even when discussing a resolution.
    if (isPresentation(input.mimeType, titled, path)) return "presentation";

    if (/\bresolutions?\b/.test(titled)) return "resolution";
    if (!/\bbill\b|\bact\b/.test(titled) && /^(?:[\s{]*S\.?\s+Resolution\b|A Resolution\b)/im.test(caption)) return "resolution";

    // Constitution and bylaws, whether the adopted text or an amendment to it.
    // The filename wins over the folder: a bylaws file sitting in a folder
    // that also holds the constitution is still the bylaws.
    const amends = /amendment|amend\b|resolution/.test(titled);
    if (/bylaw/.test(titled) && !/constitution/.test(titled)) {
        return amends ? "bill.bylaws_amendment" : "guiding.bylaws";
    }
    if (/constitution/.test(titled) || (/constitution/.test(path) && !/bylaw/.test(titled))) {
        return amends ? "bill.constitution_amendment" : "guiding.constitution";
    }
    if (/bylaw/.test(haystack)) {
        return amends ? "bill.bylaws_amendment" : "guiding.bylaws";
    }
    const judicial = classifyJudicial(titled, haystack, input.content);
    if (judicial) return judicial;

    if (/senate rules|standing rules|\brules bill\b/.test(haystack)) return "bill.senate_rules";
    if (/funding|budget|appropriation/.test(haystack)) return "bill.funding";
    // A bill, act, or resolution that does not say which kind of bill it is.
    // "The Accountability Act" and "Student Government Resolution regarding
    // ICE" are legislation; leaving them unknown hid them from the type
    // filter next to the funding bills they were read with.
    if (/\bbill\b|\bact\b|\bresolution\b/.test(titled) && !/template/.test(titled)) {
        return "bill.other";
    }

    if (/tracksheet|initiative tracker/.test(haystack)) return "tracker";

    if (looksLikeMinutes(titled, path, haystack)) {
        // The filename first: a senator's own minutes of a Senate meeting,
        // filed in the folder of the committee they sit on, are the Senate's
        // minutes and not that committee's. Only a filename saying nothing
        // about which body met falls back to where the file is kept.
        return minutesKind(titled) ?? minutesKind(haystack) ?? "unknown";
    }

    if (/guiding document/.test(path)) return "guiding.other";

    return "unknown";
}

/**
 * Briefing materials a group uses when it presents: Google Slides, a file
 * named as a presentation or deck, or a committee's update doc linked from
 * an agenda.
 */
function isPresentation(mimeType: string | undefined, titled: string, path = ""): boolean {
    if (mimeType && /presentation/i.test(mimeType)) return true;
    if (/\b(?:presentation|slides|deck|briefing)\b/.test(titled)) return true;
    if (/\b(?:committee|council|caucus) updates?\b/.test(titled)) return true;
    // Update docs a group files next to the agenda it presents from.
    if (/\bupdates?\b/.test(titled) && /agenda/.test(path)) return true;
    return false;
}

/** Folder names a committee keeps its meeting records under. */
const COMMITTEE_RECORD_FOLDER =
    /minutes|\bmins\b|meetings?|notes|agendas?|fall|spring|summer|winter|(?:19|20)\d{2}/i;

/**
 * Whether a file sits where a committee keeps its own meeting records: in the
 * committee's folder itself, or below it only through folders named for
 * meetings or a term ("Committee Minutes", "Fall 2026").
 *
 * A member's own folder inside the committee's is their paperwork, not the
 * committee's. "9/25 - Meeting w/ Prof Brodsky" in a personal folder under
 * Internal Affairs is one senator's notes from a meeting with a professor;
 * read as the committee's minutes, it was titled and filed as a meeting of
 * Internal Affairs that never happened.
 */
export function isCommitteeRecordsFolder(folderPath: string): boolean {
    const segments = folderPath.split("/");
    const at = segments.findIndex((segment) => /^(?:\d+_)?committees$/i.test(segment.trim()));
    if (at === -1 || at + 1 >= segments.length) return false;

    return segments
        .slice(at + 2)
        .every((segment) => COMMITTEE_RECORD_FOLDER.test(segment));
}

/** A file under a committee's folder but outside its record folders: a member's own paperwork. */
export function isCommitteeMemberFolder(folderPath: string): boolean {
    return /(?:^|\/)(?:\d+_)?committees\//i.test(folderPath) && !isCommitteeRecordsFolder(folderPath);
}

/**
 * Whether this is a meeting record, including files the SGA never titled
 * "minutes" or "agenda" -- "Senate GBM #15", "Exec Minutes 4/1", a committee
 * file sitting in a Minutes folder.
 */
function looksLikeMinutes(titled: string, path: string, haystack: string): boolean {
    if (/minutes|agenda|\bmins\b|\bgbm\b|general body/.test(titled)) return true;
    if (!/meeting/.test(titled)) return false;
    if (minutesKind(titled) !== null) return true;
    // Under a committee, the folder says "committee" whatever the file is,
    // so only the committee's own record folders count as evidence.
    if (/(?:^|\/)(?:\d+_)?committees\//i.test(path)) return isCommitteeRecordsFolder(path);
    return minutesKind(haystack) !== null;
}

/**
 * Filings of the Judiciary, which the Senate's taxonomy never covered.
 *
 * Distinguished from judicial *minutes*, which fall through and are classified
 * below: a writ of certiorari is an instrument, not a record of who was in the
 * room.
 */
function classifyJudicial(name: string, haystack: string, content?: string): DocumentKind | null {
    if (/minutes|agenda/.test(name)) return null;

    const judicialFolder = /judicial|judiciary/.test(haystack);
    const body = (content ?? "").slice(0, 4_000).toLowerCase();
    const namedOrFiled = (pattern: RegExp) =>
        pattern.test(name) || (judicialFolder && pattern.test(body));

    if (namedOrFiled(/advisory opinion/)) return "judicial.advisory_opinion";

    // An opinion *on* a petition for certiorari is still an opinion. The
    // caption of Morris v. SGA says "CERTIORARI TO THE ... JUDICIARY";
    // reading that as the writ itself would hide every published decision
    // in the Opinions folder.
    if (/opinion|decision/.test(name) || /\bopinions?\b/.test(haystack)) {
        return "judicial.opinion";
    }

    if (namedOrFiled(/writ of certiorari|\bcertiorari\b/)) {
        return "judicial.writ_of_certiorari";
    }
    if (namedOrFiled(/writ of mandamus|\bmandamus\b/)) {
        return "judicial.writ_of_mandamus";
    }

    if (!judicialFolder && !/\bwrit\b/.test(name)) return null;
    if (/\border\b/.test(name)) return "judicial.order";
    if (/complaint|petition/.test(name)) return "judicial.complaint";
    if (/\bwrit\b/.test(name)) return "judicial.writ";
    if (judicialFolder) return "judicial.other";
    return null;
}
