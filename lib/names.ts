import { generateJson } from "@/lib/ai";
import { lookupAdministrator, type AdministratorResult } from "@/lib/administrator-lookup";
import { bodyForOffice, type SgaBody } from "@/lib/bodies";
import { nameKey } from "@/lib/contributors";
import { sessionStartDate } from "@/config/session";
import { prisma } from "@/lib/prisma";
import { foldReviewedAdministrator } from "@/lib/reviewed-administrators";

/**
 * Resolving "Sumi" and "Jazz" onto people the archive already knows by a
 * full name.
 *
 * Only existing full names are eligible. Short forms in these documents are
 * used for people the archive already knows; a first name with no matching
 * full name is left as itself rather than guessed into someone new. The model
 * may only pick from that list; it never invents a person.
 *
 * When several people answer to the same first name, the document itself
 * usually settles it, and is asked before the model is:
 *
 *   1. The document names one of them in full somewhere else. Minutes open
 *      with "Treasurer - Amy Xu" and then say "Amy" for the rest of the hour.
 *   2. Only one of them sits in the body that met. Three people called Grace
 *      serve, but one is on the Executive Board.
 *   3. Only one of them is serving at all. Amy Li left; Amy Xu is Treasurer.
 *
 * Each of these is a fact about one document, so none of them is remembered
 * as a global alias -- "Amy" means a different person in the 112th session's
 * minutes, and pinning it here would rewrite history there.
 */

export const REGULAR_MIN_DOCUMENTS = 1;

/**
 * Confirmed alternate full names.
 *
 * Unlike inferred nicknames, these are durable identity decisions: they do
 * not expire when another person with a similar name enters the directory.
 */
const MANUAL_NAME_ALIASES = [
    { alias: "Tola Alaofin", canonical: "Omotola Alaofin" },
    { alias: "Nifemi Ajayi", canonical: "Oluwanifemi Ajayi" },
    { alias: "Alexander (AJ) Tsang", canonical: "AJ Tsang" },
    { alias: "Noh Membratu", canonical: "Noh Mebrahtu" },
    // Both hold the same 114th seats over the same dates as the verified row.
    { alias: "Shreemman Patel", canonical: "Shreemann Patel" },
    { alias: "Kayla Marie Gonzalez", canonical: "Kayla Gonzalez" },
    // The 114th attendance sheet's spelling; "San" is a typo in one document.
    { alias: "Sienna San Kim", canonical: "Sienna Sian Kim" },
    // Confirmed by the maintainer (2026-12-26): one person, 2023-25.
    { alias: "Tim Huang", canonical: "Timothy Huang" },
    // The Dining staff page's spelling; "Trinae" is how the recording was transcribed.
    { alias: "Trinae Price", canonical: "Tranay Price" },
] as const;

/**
 * Notes a roll or a transcriber attached to a name, not part of it:
 * "Veda Kommineni (LATE)", "KIRR ANGEL (?)", "Enis (sp?)", "Yash Gupta
 * (Removed)", and pronunciation guides like "Kanami (KA-na-mee) Mori".
 * Nicknames -- "Caitlin (Kate) Dwyer" -- are left alone; whether one is the
 * same person as a row without it is a question for the archive, not the text.
 */
const NAME_STATUS_TAG =
    /\s*\((?:late|early|left early|arrived late|\?+|sp\.?\s*\?*|maybe|removed|interim|absent|excused|proxy)\)/gi;
const NAME_PRONUNCIATION = /\s*\([A-Za-z]+(?:-[A-Za-z]+)+\)/g;
/** "Lauren Fuller (Chair of Halls)": the seat, written beside the name. */
const NAME_ROLE_NOTE =
    /\s*\([^)]*\b(?:chair|senator|president|director|secretary|treasurer|member|representative)\b[^)]*\)/gi;

export function withoutNameAnnotations(name: string): string {
    const stripped = name
        .replace(NAME_STATUS_TAG, "")
        .replace(NAME_PRONUNCIATION, "")
        .replace(NAME_ROLE_NOTE, "")
        // "Chesie Rider?" -- a doubt about the spelling, not the name.
        .replace(/(?<=[A-Za-z])\?+$/, "")
        .replace(/\s+/g, " ")
        .trim();
    return stripped || name;
}

/**
 * Text that a roll or an extraction read as a person and that a maintainer
 * removed: an action item, the mascot, a caucus. Never given a row again.
 */
const NOT_PEOPLE = new Set(
    ["send follow-up to Jake", "Blue Jay", "Jay the Blue Jay", "Disabled Students"].map(nameKey),
);

export function isNotAPerson(name: string): boolean {
    return NOT_PEOPLE.has(nameKey(withoutNameAnnotations(name)));
}

export function canonicalPersonName(name: string): string {
    const cleaned = withoutNameAnnotations(name);
    const key = nameKey(cleaned);
    return (
        MANUAL_NAME_ALIASES.find(({ alias }) => nameKey(alias) === key)?.canonical ??
        cleaned
    );
}

export type RegularPerson = {
    id: string;
    name: string;
    nameKey: string;
    documentCount: number;
    /** Offices currently held. Empty for people who only appear in the archive. */
    positions: string[];
    /** The bodies those offices sit in. */
    bodies: SgaBody[];
};

/** What is known about the document a set of names was read from. */
export type NameContext = {
    /** Required for automatic university lookup; scopes its persisted evidence. */
    documentId?: string;
    administratorText?: string;
    /** Optional ingestion sink; lets callers retain provenance without inferring a current office. */
    administratorResolutions?: Map<number, AdministratorResult>;
    /** The document text, for finding a candidate's full name in it. */
    text?: string;
    /** The body whose meeting it records, when it records one. */
    body?: SgaBody | null;
    /** Current-session documents may be read against who is serving now. */
    isCurrentSession?: boolean;
    /**
     * When set, `positions` on each regular are the seats held on this date
     * rather than the seats held today. An archived document is read against
     * who sat then: RSO senator as a sophomore, KSAS senator as a senior.
     */
    asOf?: Date;
    sessionNumber?: number;
};

let regularsCache: RegularPerson[] | null = null;
const regularsByDay = new Map<string, RegularPerson[]>();

export function resetNameResolverCache() {
    regularsCache = null;
    regularsByDay.clear();
}

export function isShortForm(name: string): boolean {
    return nameKey(name).split(" ").filter(Boolean).length === 1;
}

export function nameTokens(name: string): string[] {
    return nameKey(name).split(" ").filter(Boolean);
}

/**
 * Regulars whose full name contains the short form as a given name or surname.
 * "Grace" hits "Grace Wang"; "Sumi" hits "Sumire Sumi".
 */
export function tokenCandidates(
    short: string,
    regulars: RegularPerson[],
): RegularPerson[] {
    const key = nameKey(short);
    if (!key) return [];

    return regulars.filter((person) => nameTokens(person.name).includes(key));
}

export function givenNameCandidates(
    short: string,
    regulars: RegularPerson[],
): RegularPerson[] {
    const key = nameKey(short);
    return regulars.filter((person) => nameTokens(person.name)[0] === key);
}

export function surnameCandidates(
    short: string,
    regulars: RegularPerson[],
): RegularPerson[] {
    const key = nameKey(short);
    return regulars.filter((person) => {
        const tokens = nameTokens(person.name);
        return tokens.length >= 2 && tokens[tokens.length - 1] === key;
    });
}

/**
 * Shortest a nickname may be before it is allowed to match by shape alone.
 *
 * Four, because three-letter fragments are inside far too many given names to
 * mean anything: "Sun" opens Sunita and closes Jaesun, and picking either is a
 * coin flip dressed up as a deduction.
 */
const MIN_DIMINUTIVE = 4;

/**
 * Regulars whose given name is the short form with something on one end.
 *
 * The nicknames in these documents are mostly clipped given names -- Nora for
 * Honora, Tori for Victoria, Alex for Alexander -- and none of them can be
 * found by matching whole name tokens, so "Nora" was becoming a second person
 * standing beside the Honora Muratori she is.
 *
 * Only ends count. A fragment taken out of the middle of a name is a
 * coincidence far more often than it is a nickname, and the archive has to be
 * able to say it does not know.
 */
export function diminutiveCandidates(
    short: string,
    regulars: RegularPerson[],
): RegularPerson[] {
    const key = nameKey(short);
    if (key.length < MIN_DIMINUTIVE) return [];

    return regulars.filter((person) => {
        const given = nameTokens(person.name)[0];
        if (!given || given === key || given.length <= key.length) return false;
        return given.startsWith(key) || given.endsWith(key);
    });
}

/**
 * Shortest a name may be before one letter out of place can be called a slip.
 *
 * Five, because the roster already holds four-letter names a single edit apart
 * -- Ryan and Ryann are two people who both serve -- and below that almost
 * every given name is one letter from another one.
 */
const MIN_TYPO_LENGTH = 5;

/** Whether one insertion, deletion, or substitution turns `a` into `b`. */
function withinOneEdit(a: string, b: string): boolean {
    if (a === b) return false;

    const [short, long] = a.length <= b.length ? [a, b] : [b, a];
    if (long.length - short.length > 1) return false;

    let seen = 0;
    let edited = false;

    for (let at = 0; at < long.length; at += 1) {
        if (short[seen] === long[at]) {
            seen += 1;
            continue;
        }
        if (edited) return false;
        edited = true;
        // A substitution consumes a character from both; an insertion only
        // consumes one from the longer.
        if (short.length === long.length) seen += 1;
    }

    return true;
}

/**
 * Regulars whose name holds this word with a single letter wrong.
 *
 * These documents are typed in a hurry during a meeting and the archive is
 * full of the result -- Demari for Demarri, Srigori for Srigouri, Vishnue for
 * Vishnu, Caityln for Caitlyn. Each one was becoming a second person standing
 * beside the senator they are, and the person filter offered both.
 *
 * The last thing tried, after everyone actually named this has been ruled out,
 * and only ever when exactly one person is that close: two senators a letter
 * apart is a coin flip, and the archive has to be able to say it does not
 * know. Recorded as a deduction, so it expires the moment the roster grows
 * someone who really is spelled this way.
 */
export function misspellingCandidates(
    short: string,
    regulars: RegularPerson[],
): RegularPerson[] {
    const key = nameKey(short);
    if (key.length < MIN_TYPO_LENGTH) return [];

    return regulars.filter((person) =>
        nameTokens(person.name).some(
            (token) => token.length >= MIN_TYPO_LENGTH && withinOneEdit(key, token),
        ),
    );
}

export async function loadRegulars(asOf?: Date): Promise<RegularPerson[]> {
    if (!asOf) {
        if (regularsCache) return regularsCache;
        regularsCache = await loadRegularsAt(undefined);
        return regularsCache;
    }

    const key = asOf.toISOString().slice(0, 10);
    const cached = regularsByDay.get(key);
    if (cached) return cached;

    const loaded = await loadRegularsAt(asOf);
    regularsByDay.set(key, loaded);
    return loaded;
}

async function loadRegularsAt(asOf: Date | undefined): Promise<RegularPerson[]> {
    const affiliates = await prisma.hopkinsAffiliate.findMany({
        select: {
            id: true,
            name: true,
            nameKey: true,
            contributions: { select: { documentId: true } },
            hopkinsRelationships: {
                where: {
                    hopkinsCategory: { type: "position" },
                    ...(asOf
                        ? {
                            startedAt: { lte: asOf },
                            OR: [{ endedAt: null }, { endedAt: { gt: asOf } }],
                        }
                        : { endedAt: null }),
                },
                select: {
                    startedAt: true,
                    endedAt: true,
                    hopkinsCategory: { select: { name: true } },
                },
            },
        },
    });

    return affiliates
        .map((person) => {
            // A missing start date is not evidence that the seat existed on a
            // historical document date. "Sophia" in 2018 cannot be someone
            // whose only dated offices begin in 2025.
            const positions = person.hopkinsRelationships
                .filter((row) => !asOf || (row.startedAt && row.startedAt <= asOf &&
                    (!row.endedAt || row.endedAt > asOf)))
                .map((row) => row.hopkinsCategory.name);
            return {
                id: person.id,
                name: person.name,
                nameKey: person.nameKey,
                documentCount: new Set(person.contributions.map((row) => row.documentId))
                    .size,
                positions,
                bodies: [
                    ...new Set(
                        positions
                            .map(bodyForOffice)
                            .filter((body): body is SgaBody => body !== null),
                    ),
                ],
            };
        })
        .filter(
            (person) =>
                nameTokens(person.name).length >= 2 &&
                // Someone holding a seat this session is a candidate even
                // before a document has named them: the Student Body
                // President is exactly who "Jason" means, and he cannot earn
                // his first mention until his first mention resolves.
                (person.documentCount >= REGULAR_MIN_DOCUMENTS ||
                    person.positions.length > 0),
        )
        .sort((a, b) => b.documentCount - a.documentCount);
}

/** Whether a candidate's full name is written out in the document. */
export function namedInFull(text: string, person: RegularPerson): boolean {
    const tokens = nameTokens(person.name);
    if (tokens.length < 2) return false;

    // Matched on the normalised text so that "Amy  Xu", "Amy Xu," and
    // "*Amy Xu*" all count, and so a surname alone never does.
    const haystack = ` ${nameKey(text)} `;
    return haystack.includes(` ${tokens.join(" ")} `);
}

export type Narrowing = {
    person: RegularPerson;
    /** Why this candidate was chosen, for the alias source and for logs. */
    reason: "holds_the_office" | "named_in_full" | "serving_in_body" | "serving_now";
};

/** Office names compared the way nameKey compares people. */
function officeKey(office: string): string {
    return office.toLowerCase().replace(/[^a-z]+/g, " ").trim();
}

/**
 * Narrow several people who answer to one short name down to one, using what
 * the document itself says. Returns null when the document does not settle it,
 * which is the point: a coin flip here is a false claim about who was there.
 */
export function narrowByDocument(
    candidates: RegularPerson[],
    context: NameContext,
    /** An office the line named alongside them, e.g. "Chair of Programming". */
    office?: string | null,
): Narrowing | null {
    if (candidates.length === 0) return null;

    const only = <T>(rows: T[]): T | null => (rows.length === 1 ? rows[0]! : null);

    // The line said which seat they hold, and one of the candidates holds it.
    // Stronger than anything below, because it is about this mention rather
    // than about the document: "Chair of Programming - Grace" is the Chair of
    // Programming whoever else in the room is also called Grace -- and these
    // minutes go on to introduce a Grace Yang who is not her.
    //
    // Only when we know who sat: the session now sitting, or an archived
    // document whose seats were recorded as of its date. Who holds which seat
    // today is not what "Chair of Programming - Grace" meant in the 112th.
    const officesKnown = Boolean(context.isCurrentSession || context.asOf);
    if (office && officesKnown) {
        const wanted = officeKey(office);
        const holder = only(
            candidates.filter((person) =>
                person.positions.some((held) => officeKey(held) === wanted),
            ),
        );
        if (holder) return { person: holder, reason: "holds_the_office" };
    }

    if (context.text) {
        const written = only(
            candidates.filter((person) => namedInFull(context.text!, person)),
        );
        if (written) return { person: written, reason: "named_in_full" };
    }

    // Who is serving is only known for the current session, so an archived
    // document is never read against today's officers.
    if (!officesKnown) return null;

    if (context.body) {
        const seated = only(
            candidates.filter((person) => person.bodies.includes(context.body!)),
        );
        if (seated) return { person: seated, reason: "serving_in_body" };
    }

    const serving = only(candidates.filter((person) => person.positions.length > 0));
    return serving ? { person: serving, reason: "serving_now" } : null;
}

async function rememberAlias(
    alias: string,
    affiliateId: string,
    source: string,
): Promise<void> {
    const key = nameKey(alias);
    if (!key) return;

    await prisma.hopkinsAlias.upsert({
        where: { aliasKey: key },
        create: {
            alias,
            aliasKey: key,
            hopkinsAffiliateId: affiliateId,
            source,
        },
        update: { hopkinsAffiliateId: affiliateId, source },
    });
}

/**
 * Apply confirmed full-name aliases to rows created before the mapping existed.
 *
 * If only the alternate spelling exists, keep its stable ID and rename it.
 * If both spellings exist, fold the alternate row onto the canonical one.
 */
export async function applyManualNameAliases(): Promise<number> {
    let changed = 0;

    for (const { alias: aliasName, canonical: canonicalName } of MANUAL_NAME_ALIASES) {
        const aliasKey = nameKey(aliasName);
        const canonicalKey = nameKey(canonicalName);
        const [alias, canonical] = await Promise.all([
            prisma.hopkinsAffiliate.findUnique({
                where: { nameKey: aliasKey },
                select: { id: true, name: true },
            }),
            prisma.hopkinsAffiliate.findUnique({
                where: { nameKey: canonicalKey },
                select: { id: true },
            }),
        ]);

        if (alias && canonical && alias.id !== canonical.id) {
            await mergeAffiliate(alias.id, canonical.id);
            changed += 1;
            continue;
        }

        if (alias && !canonical) {
            await prisma.hopkinsAffiliate.update({
                where: { id: alias.id },
                data: { name: canonicalName, nameKey: canonicalKey },
            });
            await rememberAlias(alias.name, alias.id, "manual");
            changed += 1;
            continue;
        }

        if (canonical) {
            await rememberAlias(aliasName, canonical.id, "manual");
        }
    }

    if (changed > 0) resetNameResolverCache();
    return changed;
}

/**
 * Move every mention of `fromId` onto `intoId` and drop the leftover row.
 *
 * Used when "Sumi" was created as its own person and later recognised as
 * Sumire Sumi. Verified identities (email or a login) are never deleted.
 */
export async function mergeAffiliate(
    fromId: string,
    intoId: string,
): Promise<void> {
    if (fromId === intoId) return;

    const from = await prisma.hopkinsAffiliate.findUnique({
        where: { id: fromId },
        select: {
            name: true,
            email: true,
            userId: true,
            contributions: {
                select: { id: true, documentId: true, role: true },
            },
            hopkinsRelationships: {
                select: { id: true, hopkinsCategoryId: true, startedAt: true },
            },
        },
    });
    if (!from) return;

    for (const row of from.contributions) {
        const clash = await prisma.documentContributor.findUnique({
            where: {
                documentId_hopkinsAffiliateId_role: {
                    documentId: row.documentId,
                    hopkinsAffiliateId: intoId,
                    role: row.role,
                },
            },
            select: { id: true },
        });

        if (clash) {
            await prisma.documentContributor.delete({ where: { id: row.id } });
        } else {
            await prisma.documentContributor.update({
                where: { id: row.id },
                data: { hopkinsAffiliateId: intoId },
            });
        }
    }

    for (const row of from.hopkinsRelationships) {
        const clash = await prisma.hopkinsRelationship.findFirst({
            where: {
                hopkinsAffiliateId: intoId,
                hopkinsCategoryId: row.hopkinsCategoryId,
                startedAt: row.startedAt,
            },
            select: { id: true },
        });
        if (clash) {
            await prisma.hopkinsRelationship.delete({ where: { id: row.id } });
        } else {
            await prisma.hopkinsRelationship.update({
                where: { id: row.id },
                data: { hopkinsAffiliateId: intoId },
            });
        }
    }

    await rememberAlias(from.name, intoId, "merge");
    await foldReviewedAdministrator(prisma, fromId, intoId);

    if (!from.email && !from.userId) {
        // Spellings already folded onto the old row ("Sam Mollins") would
        // otherwise cascade away with it and come back as people.
        await prisma.hopkinsAlias.updateMany({
            where: { hopkinsAffiliateId: fromId },
            data: { hopkinsAffiliateId: intoId },
        });
        await prisma.hopkinsAffiliate.delete({ where: { id: fromId } });
    }
}

/** Alias sources that were a deduction, and can therefore be out of date. */
const DERIVED_SOURCES = [
    "unique_given",
    "unique_surname",
    "diminutive",
    "misspelling",
    "model",
];

/**
 * Drop aliases the archive has outgrown.
 *
 * "Srika" was recorded as Srigouri Oruganty back when she was the only person
 * whose name began that way; the 114th session then seated Srika Popuri, and
 * every later document would have credited the wrong person. "Grace" meant
 * Grace Wang when she was the only Grace and now means one of three.
 *
 * Only deductions are pruned. A merge is a statement that two rows were one
 * person, and a manual correction is somebody's considered decision; neither
 * expires because the roster grew.
 */
export async function pruneStaleAliases(): Promise<number> {
    const regulars = await loadRegulars();
    const aliases = await prisma.hopkinsAlias.findMany({
        where: { source: { in: DERIVED_SOURCES } },
        select: { id: true, alias: true, hopkinsAffiliateId: true },
    });

    const stale: string[] = [];

    for (const alias of aliases) {
        const candidates = tokenCandidates(alias.alias, regulars);

        if (candidates.length === 0) {
            // No full name contains this word, so it is a clipped one ("Nora",
            // "Kemi") or a mistyped one ("Demari"), and both expire the same
            // way: only while exactly one person's name still answers to it.
            // A nickname nothing answers to ("Jazz") is a name of its own and
            // cannot be contradicted.
            const answering = [
                ...diminutiveCandidates(alias.alias, regulars),
                ...misspellingCandidates(alias.alias, regulars),
            ];
            const distinct = [...new Map(answering.map((p) => [p.id, p])).values()];
            if (distinct.length === 0) continue;
            if (distinct.length === 1 && distinct[0]!.id === alias.hopkinsAffiliateId) {
                continue;
            }
            stale.push(alias.id);
            continue;
        }

        const stillUnique =
            candidates.length === 1 && candidates[0]!.id === alias.hopkinsAffiliateId;
        if (!stillUnique) stale.push(alias.id);
    }

    if (stale.length > 0) {
        await prisma.hopkinsAlias.deleteMany({ where: { id: { in: stale } } });
    }

    return stale.length;
}

/** Whether two adjacent letters were swapped: Rasamsetty for Rasmasetty. */
function transposed(a: string, b: string): boolean {
    if (a.length !== b.length) return false;

    const differ: number[] = [];
    for (let at = 0; at < a.length; at += 1) {
        if (a[at] === b[at]) continue;
        differ.push(at);
        if (differ.length > 2) return false;
    }

    const [first, second] = differ;
    return (
        differ.length === 2 &&
        second === first! + 1 &&
        a[first!] === b[second!] &&
        a[second!] === b[first!]
    );
}

/**
 * Whether one name is the other mistyped: a letter doubled, dropped, swapped
 * with its neighbour, or struck wrong in the middle of a word.
 *
 * A substitution at the *start* of a word does not count, because that is
 * where two different names differ rather than where one name is typed badly.
 * Grace Yang and Grace Wang both sat in the 114th; so did Kiana and Diana.
 */
export function looksMistyped(a: string, b: string): boolean {
    if (a === b) return false;
    if (a.length !== b.length) return withinOneEdit(a, b);
    if (transposed(a, b)) return true;

    let struck = -1;
    for (let at = 0; at < a.length; at += 1) {
        if (a[at] === b[at]) continue;
        if (struck !== -1) return false;
        struck = at;
    }

    return struck > 0 && a[struck - 1] !== " ";
}

/** Name words that say nothing about who someone is: suffixes and degrees. */
const NAME_SUFFIX_WORDS = new Set(["jr", "sr", "ii", "iii", "iv", "phd", "md", "esq"]);

/**
 * Whether two name keys are the same written name, differing only in
 * spacing, a middle initial or a suffix.
 *
 * "AJ Tsang" and "A.J. Tsang", "Noel DeSantos" and "Noel de Santos",
 * "Ronald Daniels" and "Ronald J. Daniels", "Calvin Smith, Jr." and
 * "Calvin L. Smith Jr.". Initials only fill a gap: "Mitchell O. Smith" and
 * "Mitchell D. Smith" disagree about the one thing they both state, so they
 * stay two rows.
 */
export function writtenAlike(a: string, b: string): boolean {
    if (a === b) return false;
    if (a.replace(/ /g, "") === b.replace(/ /g, "")) return a.includes(" ") && b.includes(" ");

    const left = nameWords(a);
    const right = nameWords(b);
    if (!left.last || !right.last) return false;
    if (left.first !== right.first || left.last !== right.last) return false;
    if (left.first.length < 2 || left.last.length < 2) return false;
    // "Robert Miller" and "Robert Miller III" are, as often as not, father and son.
    if (left.numeral !== right.numeral) return false;

    // One side states middle initials the other leaves out, or both agree.
    // An "O" in front of a surname is O'Connor, not an initial: Bill Connor
    // and Bill O'Connor are two people.
    const initialsOnly = (middle: string[]) =>
        middle.every((word, at) =>
            word.length === 1 && !(at === middle.length - 1 && word === "o"));
    if (left.middle.length === 0) return initialsOnly(right.middle);
    if (right.middle.length === 0) return initialsOnly(left.middle);
    return left.middle.join(" ") === right.middle.join(" ");
}

function nameWords(key: string) {
    const words = key.split(" ").filter(Boolean);
    const numeral = words.find((word) => /^(?:ii|iii|iv)$/.test(word)) ?? "";
    const all = words.filter((word) => !NAME_SUFFIX_WORDS.has(word));
    return {
        first: all[0] ?? "",
        last: all.length > 1 ? all[all.length - 1] : undefined,
        middle: all.slice(1, -1),
        numeral,
    };
}

/** Both names state middle initials, and the initials disagree. */
function conflictingInitials(a: string, b: string): boolean {
    const left = nameWords(a);
    const right = nameWords(b);
    if (left.numeral !== right.numeral) return true;
    const initials = (middle: string[]) =>
        middle.length > 0 && middle.every((word) => word.length === 1);
    return (
        left.first === right.first && left.last === right.last &&
        initials(left.middle) && initials(right.middle) &&
        left.middle.join(" ") !== right.middle.join(" ")
    );
}

/** A surname and something before it, each more than an initial. */
function fullyWritten(key: string): boolean {
    const words = key.split(" ").filter((word) => word && !NAME_SUFFIX_WORDS.has(word));
    const last = words.pop() ?? "";
    return last.length > 1 && words.join("").length > 1;
}

/**
 * Names one typo apart that belong to different people. Checked against the
 * archive before the typo rule was allowed to fold them.
 */
const DISTINCT_PEOPLE: [string, string][] = [
    ["Erin Yun", "Eric Yun"], // student affairs 2012-19; a 2019 senator
    ["Chris Park", "Chris Pak"], // 2020 News-Letter reporter; 2018 CSE member
    ["Christian Jimenez", "Christina Jimenez"],
    ["Jackie Chan", "Jackie Chang"], // Class of 2004; a 2019 respondent
    ["Tiffany Chen", "Tiffany Cohen"],
    ["Alex Mo", "Alex Ma"],
    ["Christine Hwang", "Christine Wang"],
    ["Anna Gordon", "Ann Gordon"],
    ["Robert E. Lee", "Robert Lee"], // the general; a 2015 freshman
    ["Jamie Chen", "Jamie Chan"],
    ["Michael Lan", "Michael Lin"],
    ["John Hunt", "Jon Hunt"], // a junior in 2012 and a senior in 2014
];

function knownDistinct(a: string, b: string): boolean {
    return DISTINCT_PEOPLE.some(
        ([x, y]) =>
            (nameKey(x) === a && nameKey(y) === b) || (nameKey(x) === b && nameKey(y) === a),
    );
}

/** Two rows that the archive should treat as one person written twice. */
export function samePersonWritten(a: string, b: string): boolean {
    return looksMistyped(a, b) || writtenAlike(a, b);
}

/**
 * How much a spelling deserves to be the one kept: text-extraction damage
 * (mojibake, soft hyphens, zero-width spaces) and all-capitals lose.
 */
function spellingDamage(name: string): number {
    let damage = 0;
    if (/[ÃÂ]|­|[​-‍﻿]/.test(name)) damage += 2;
    // "Mitchell D. SMITH": a word in capitals is a heading, not a spelling.
    if (/\b[A-Z]{3,}\b/.test(name)) damage += 1;
    // "tiara pitt", "Roger becks": lower-case words that are not particles.
    const lowered = name.split(/\s+/).filter((word) =>
        /^[a-z]/.test(word) && !/^(?:de|del|la|le|van|von|der|du|da|di|dit|bin|al|el)$/.test(word));
    if (lowered.length > 0) damage += 1;
    // "President Daniels", "Dean Ruzicka": a title is not a name.
    if (/^(?:president|vice|dean|dr|chair|senator|major|professor|prof|provost|director)\b/i.test(name)) damage += 2;
    return damage;
}

/** Words of the name itself: Ronald J. Daniels says more than Ronald Daniels. */
function nameFullness(key: string): number {
    // "A.J. Tsang" is as full as "AJ Tsang": run-on initials are one word.
    return key.replace(/\b([a-z]) (?=[a-z]\b)/g, "$1").split(" ")
        .filter((word) => word && !NAME_SUFFIX_WORDS.has(word)).length;
}

type MergeCandidate = {
    id: string;
    name: string;
    nameKey: string;
    email: string | null;
    userId: string | null;
    _count: { contributions: number };
};

/**
 * Group people that are one person written differently, and pick the row
 * each group keeps. Pure, so the plan can be printed before anything moves.
 */
export function planPersonMerges<T extends MergeCandidate>(
    people: T[],
): { kept: T; folded: T[] }[] {
    // Everyone reachable from everyone else by single typos, so that a name
    // written three ways settles into one row rather than two.
    const group = new Map<string, string>();
    const findRoot = (id: string): string => {
        let root = id;
        while (group.get(root) !== root) root = group.get(root)!;
        return root;
    };
    for (const person of people) group.set(person.id, person.id);

    for (let i = 0; i < people.length; i += 1) {
        for (let j = i + 1; j < people.length; j += 1) {
            const left = people[i]!;
            const right = people[j]!;
            if (!left.nameKey.includes(" ") || !right.nameKey.includes(" ")) continue;
            // "Jason Y" and "Kevin X." say too little to be anyone in particular.
            if (!fullyWritten(left.nameKey) || !fullyWritten(right.nameKey)) continue;
            if (!samePersonWritten(left.nameKey, right.nameKey)) continue;
            if (knownDistinct(left.nameKey, right.nameKey)) continue;
            if (left.email && right.email && left.email !== right.email) continue;
            if (left.userId && right.userId) continue;
            group.set(findRoot(left.id), findRoot(right.id));
        }
    }

    const clusters = new Map<string, T[]>();
    for (const person of people) {
        const root = findRoot(person.id);
        clusters.set(root, [...(clusters.get(root) ?? []), person]);
    }

    const plans: { kept: T; folded: T[] }[] = [];
    for (const cluster of clusters.values()) {
        if (cluster.length < 2) continue;

        // Toward the full name, unless another spelling in the group gives a
        // different middle initial: then neither is the safe one to keep.
        const middle = (key: string) => nameWords(key).middle.join(" ");
        const fullness = (row: T) =>
            cluster.some((other) => middle(other.nameKey) && middle(row.nameKey) && middle(other.nameKey) !== middle(row.nameKey))
                ? 0 : nameFullness(row.nameKey);
        const ranked = [...cluster].sort(
            (a, b) =>
                spellingDamage(a.name) - spellingDamage(b.name) ||
                fullness(b) - fullness(a) ||
                b._count.contributions - a._count.contributions ||
                b.name.length - a.name.length,
        );

        // The cleanest spelling the archive uses most. Only spellings a single
        // step from *it* fold; one further out (Siddarth Dhahi, two letters
        // from Siddharth Dhadi) is left for a person to decide, rather than
        // letting a zero-document typo become the name everyone sees.
        const kept = ranked[0]!;
        const folded: T[] = [];
        for (const other of ranked.slice(1)) {
            if (!samePersonWritten(kept.nameKey, other.nameKey)) continue;
            if (knownDistinct(kept.nameKey, other.nameKey)) continue;
            // Mitchell O. Smith and Mitchell D. Smith can each be "Mitchell
            // Smith"; they cannot both be.
            if ([kept, ...folded].some((row) => conflictingInitials(row.nameKey, other.nameKey))) continue;
            if (other.email && kept.email && other.email !== kept.email) continue;
            if (other.userId && kept.userId) continue;
            folded.push(other);
        }
        if (folded.length > 0) plans.push({ kept, folded });
    }
    return plans;
}

export type PersonMerge = {
    keptId: string;
    keptName: string;
    /** Names folded onto it, each now an alias rather than a row of its own. */
    foldedNames: string[];
    /** Documents behind the kept spelling, which is why it was the one kept. */
    documents: number;
};

/**
 * Fold rows that are one typo apart onto the spelling the archive uses most.
 *
 * Distinct from the short-form rule above, which never creates a row it was
 * unsure of. These are rows that already exist, both written out in full:
 * Shreemann and Shreeman Patel, Katherine and Katherin Zhu, Caraline and
 * Caroline Sommer. Each pair is one senator appearing twice in the person
 * filter, splitting their own record between two entries.
 *
 * Whole names are compared, not words, because a word is far too little to go
 * on -- Andrew Gao and Andrei Espelien differ by a letter and are two people
 * who served together, as do Brandon Benjamin and Branden Ngo. For the same
 * reason a row with no surname is left alone entirely: Ryan and Ryann are two
 * senators, and a bare given name has nothing to corroborate it.
 *
 * Refused outright when both rows carry an email or a login, because an
 * address is the one identity here that was verified rather than read, and two
 * of them are two people however alike the names look.
 */
export async function mergePeopleOneTypoApart(
    options: { dryRun?: boolean } = {},
): Promise<PersonMerge[]> {
    const people = await prisma.hopkinsAffiliate.findMany({
        select: {
            id: true,
            name: true,
            nameKey: true,
            email: true,
            userId: true,
            description: true,
            _count: { select: { contributions: true } },
        },
    });

    const merged: PersonMerge[] = [];

    for (const plan of planPersonMerges(people)) {
        const { kept, folded } = plan;
        if (options.dryRun) {
            merged.push({
                keptId: kept.id,
                keptName: kept.name,
                foldedNames: folded.map((person) => person.name),
                documents: kept._count.contributions,
            });
            continue;
        }

        for (const loser of folded) {
            await prisma.$transaction(async (tx) => {
                const held = await tx.documentContributor.findMany({
                    where: { hopkinsAffiliateId: loser.id },
                    select: { id: true, documentId: true, role: true },
                });
                for (const row of held) {
                    const clash = await tx.documentContributor.findUnique({
                        where: {
                            documentId_hopkinsAffiliateId_role: {
                                documentId: row.documentId,
                                hopkinsAffiliateId: kept.id,
                                role: row.role,
                            },
                        },
                        select: { id: true },
                    });
                    if (clash) {
                        await tx.documentContributor.delete({ where: { id: row.id } });
                    } else {
                        await tx.documentContributor.update({
                            where: { id: row.id },
                            data: { hopkinsAffiliateId: kept.id },
                        });
                    }
                }

                const seats = await tx.hopkinsRelationship.findMany({
                    where: { hopkinsAffiliateId: loser.id },
                    select: { id: true, hopkinsCategoryId: true, startedAt: true },
                });
                for (const seat of seats) {
                    // findFirst rather than the compound key, which a null
                    // startedAt -- a seat with no recorded term -- cannot use.
                    const clash = await tx.hopkinsRelationship.findFirst({
                        where: {
                            hopkinsAffiliateId: kept.id,
                            hopkinsCategoryId: seat.hopkinsCategoryId,
                            startedAt: seat.startedAt,
                        },
                        select: { id: true },
                    });
                    if (clash) {
                        await tx.hopkinsRelationship.delete({ where: { id: seat.id } });
                    } else {
                        await tx.hopkinsRelationship.update({
                            where: { id: seat.id },
                            data: { hopkinsAffiliateId: kept.id },
                        });
                    }
                }

                for (const move of [
                    tx.hopkinsAlias.updateMany({
                        where: { hopkinsAffiliateId: loser.id },
                        data: { hopkinsAffiliateId: kept.id },
                    }),
                    tx.forumSession.updateMany({
                        where: { hopkinsAffiliateId: loser.id },
                        data: { hopkinsAffiliateId: kept.id },
                    }),
                    tx.forumPost.updateMany({
                        where: { authorAffiliateId: loser.id },
                        data: { authorAffiliateId: kept.id },
                    }),
                    tx.forumReply.updateMany({
                        where: { authorAffiliateId: loser.id },
                        data: { authorAffiliateId: kept.id },
                    }),
                ]) {
                    await move;
                }
                await foldReviewedAdministrator(tx, loser.id, kept.id);

                await tx.hopkinsAffiliate.delete({ where: { id: loser.id } });

                // Whatever the kept row was missing and the folded one had.
                // Only once the folded row is gone: an email is unique across
                // the table, so the two cannot both hold it even in passing.
                await tx.hopkinsAffiliate.update({
                    where: { id: kept.id },
                    data: {
                        email: kept.email ?? loser.email,
                        userId: kept.userId ?? loser.userId,
                        description: kept.description || loser.description,
                    },
                });

                // So the spelling resolves here next time rather than digging
                // the row back out of the next document that uses it.
                await tx.hopkinsAlias.upsert({
                    where: { aliasKey: loser.nameKey },
                    create: {
                        alias: loser.name,
                        aliasKey: loser.nameKey,
                        hopkinsAffiliateId: kept.id,
                        source: "merge",
                    },
                    update: { hopkinsAffiliateId: kept.id, source: "merge" },
                });
            });
        }

        merged.push({
            keptId: kept.id,
            keptName: kept.name,
            foldedNames: folded.map((person) => person.name),
            documents: kept._count.contributions,
        });
    }

    if (merged.length > 0) resetNameResolverCache();
    return merged;
}

async function askModelToPick(
    mentions: { name: string; evidence: string }[],
    regulars: RegularPerson[],
    context: NameContext = {},
): Promise<Map<string, string>> {
    const picked = new Map<string, string>();
    if (mentions.length === 0 || regulars.length === 0) return picked;

    try {
        console.log(
            `resolving ${mentions.length} short name${mentions.length === 1 ? "" : "s"} against ${regulars.length} regulars: ${mentions.map((m) => m.name).join(", ")}`,
        );
        const { value } = await generateJson<{
            matches?: { name?: string; affiliateId?: string | null }[];
        }>({
            system: `You map first names and nicknames used in Johns Hopkins SGA documents onto people who already exist.

Rules:
- You may only pick an affiliateId from the provided list. Never invent a person or an id.
- Only match when it is the same person (Sumi → Sumire Sumi, Jazz → Jazzlyn, Grace → Grace Wang).
- If two listed people could fit (Amy Li vs Amy Xu), use the evidence line and the office each holds to pick, or return affiliateId null if it is unclear.
- People are named in the meetings of the body they serve in: an executive meeting names the Executive Board, a Senate meeting names senators.
- Never pick someone just because they are the most frequent.

Reply with a single JSON object:
{"matches": [{"name": string, "affiliateId": string | null}]}`,
            user: [
                context.asOf ? `Document date: ${context.asOf.toISOString().slice(0, 10)}. A person is eligible only if they were around then.` : "",
                context.body ? `This document records a meeting of: ${context.body}` : "",
                "Known people:",
                ...regulars.map((person) => {
                    const office =
                        person.positions.length > 0
                            ? `, currently ${person.positions.join(" / ")}`
                            : "";
                    return `- ${person.id}  ${person.name}  (${person.documentCount} documents${office})`;
                }),
                "",
                "Names to resolve:",
                ...mentions.map(
                    (mention) =>
                        `- "${mention.name}"  evidence: ${mention.evidence.slice(0, 200)}`,
                ),
            ]
                .filter(Boolean)
                .join("\n"),
            maxTokens: 800,
        });

        const allowed = new Set(regulars.map((person) => person.id));
        for (const match of value.matches ?? []) {
            const written = match.name?.trim();
            const id = match.affiliateId?.trim();
            if (!written || !id || !allowed.has(id)) continue;
            picked.set(nameKey(written), id);
        }
    } catch {
        // Leave unresolved; the short form stays a short form.
    }

    return picked;
}

type Pending = {
    index: number;
    name: string;
    evidence: string;
    exactId: string | null;
    onlyIfKnown: boolean;
    pool: RegularPerson[];
};

/** A name as some document wrote it, and the line it was written on. */
export type NameMention = {
    role?: string;
    name: string;
    evidence: string;
    /**
     * Do not create anybody for this name: answer with null instead.
     *
     * For names read from a shape loose enough that an unrecognised one is far
     * more likely to be a heading than a person -- the word in front of the
     * colon on a line of minutes. See harvestSpeaker in lib/contributors.ts.
     */
    onlyIfKnown?: boolean;
    /** An office the same line gave them, which can settle a shared name. */
    office?: string | null;
};

/** University titles must never be inferred from an SGA surname collision. */
export function hasUniversityTitle(mention: NameMention): boolean {
    // Only inspect the title, or the prefix attached to this name. A remark by
    // Senator Martin *about* the dean is not a dean speaking.
    const prefix = mention.evidence.split(new RegExp(
        "\\b" + nameKey(mention.name) + "\\b", "i",
    ))[0] ?? "";
    return /\b(?:dean|provost|professor|chancellor)\b/i.test(mention.office ?? prefix) ||
        /\bdirector\b.*\b(?:advising|academic|krieger|whiting|university)\b/i.test(mention.office ?? "");
}

/** A review query, never evidence of identity or an automatic alias. */
export function universityNameLookup(
    mention: NameMention,
    regulars: RegularPerson[],
): string | null {
    if (!isShortForm(mention.name) || /^(?:author|introducer|sponsor)$/.test(mention.role ?? "")) return null;
    const universityTitle = hasUniversityTitle(mention);
    if (!universityTitle && mention.office &&
        /\b(?:senators?|student body|sga|caucus|justice|parliamentarian|treasurer|secretary|committee|programming council|vpots|president of the senate)\b/i.test(mention.office)) return null;
    if (!universityTitle && givenNameCandidates(mention.name, regulars).length) return null;
    if (!universityTitle && diminutiveCandidates(mention.name, regulars).length) return null;
    // Explicit attendance names reach the typo resolver, or remain as written
    // when the archive has no match. A known bare surname still needs review.
    if (!universityTitle && /^(?:present|absent|excused|late)$/.test(mention.role ?? "") &&
        (misspellingCandidates(mention.name, regulars).length ||
            surnameCandidates(mention.name, regulars).length === 0)) return null;
    return ["jhu", mention.office, mention.name, "site:jhu.edu"].filter(Boolean).join(" ");
}

/** Keep a nearby passage, not unrelated subjects elsewhere in the document. */
export function administratorMentionContext(mention: NameMention, context: NameContext): string {
    // Contributor evidence collapses export whitespace, so raw minutes may
    // contain a double space or line break where the evidence has one space.
    const text = (context.administratorText ?? context.text ?? mention.evidence).replace(/\s+/g, " ");
    const evidence = mention.evidence.replace(/\s+/g, " ");
    const at = text.indexOf(evidence);
    return at >= 0 ? text.slice(Math.max(0,at-400),at+evidence.length+900) : mention.evidence;
}

async function resolveAdministratorMention(
    mention: NameMention, context: NameContext, index: number,
): Promise<string | null> {
    if (!context.documentId || /^(?:author|introducer|sponsor)$/.test(mention.role ?? "")) return null;
    const result = await lookupAdministrator({
        documentId: context.documentId, name:mention.name, office:mention.office,
        evidence:mention.evidence, context:administratorMentionContext(mention,context), asOf:context.asOf,
    });
    if (result?.status !== "resolved" || !result.fullName) return null;
    const person = await prisma.hopkinsAffiliate.upsert({
        where:{nameKey:nameKey(result.fullName)},
        create:{name:result.fullName,nameKey:nameKey(result.fullName)},
        update:{},select:{id:true},
    });
    context.administratorResolutions?.set(index,result);
    return person.id;
}

/**
 * Resolve many written names at once so a minutes roll costs at most one
 * model call, not one per nickname.
 *
 * Uncorroborated university titles and bare surnames also return null.
 */
export async function resolveAffiliates(
    mentions: NameMention[],
    context: NameContext = {},
): Promise<(string | null)[]> {
    const asOf =
        context.asOf ??
        (!context.isCurrentSession && context.sessionNumber
            ? sessionStartDate(context.sessionNumber)
            : undefined);
    const datedContext = { ...context, asOf };
    const regulars = [...await loadRegulars(context.isCurrentSession ? undefined : asOf)];
    // Establish explicit full names before resolving any shorthand in this document.
    // Otherwise an earlier "Jessica" can attach to the only Jessica in the archive.
    for (const mention of mentions) {
        if (isShortForm(mention.name) || mention.onlyIfKnown || isNotAPerson(mention.name)) continue;
        const name = canonicalPersonName(mention.name);
        if (regulars.some(person => person.nameKey === nameKey(name))) continue;
        // A spelling already folded onto someone else must not come back as
        // its own row; the alias lookup below sends it to the kept person.
        if (await prisma.hopkinsAlias.findUnique({
            where: { aliasKey: nameKey(mention.name) }, select: { id: true },
        })) continue;
        const person = await prisma.hopkinsAffiliate.upsert({
            where: { nameKey: nameKey(name) }, create: { name, nameKey: nameKey(name) },
            update: {}, select: { id: true, name: true, nameKey: true },
        });
        if (!regulars.some(row => row.id === person.id)) {
            regulars.push({ ...person, documentCount: 1, positions: [], bodies: [] });
        }
    }
    const ids: (string | null)[] = mentions.map(() => null);
    const pending: Pending[] = [];
    const unresolved = new Set<number>();

    for (const [index, mention] of mentions.entries()) {
        if (isNotAPerson(mention.name)) {
            unresolved.add(index);
            continue;
        }
        const writtenKey = nameKey(mention.name);
        const canonicalName = canonicalPersonName(mention.name);
        const key = nameKey(canonicalName);

        const aliased = await prisma.hopkinsAlias.findUnique({
            where: { aliasKey: writtenKey },
            select: { hopkinsAffiliateId: true },
        });
        if (aliased && !isShortForm(mention.name)) {
            ids[index] = aliased.hopkinsAffiliateId;
            continue;
        }

        const exact = await prisma.hopkinsAffiliate.findUnique({
            where: { nameKey: key },
            select: { id: true, name: true },
        });

        if (exact && !isShortForm(mention.name)) {
            if (writtenKey !== key) {
                await rememberAlias(mention.name, exact.id, "manual");
            }
            ids[index] = exact.id;
            continue;
        }

        if (isShortForm(mention.name)) {
            // Do this before local names, aliases, current offices, or AI:
            // Kai can be present in the same meeting as Associate Dean Martin,
            // and an earlier bad match may already have polluted his offices.
            if (hasUniversityTitle(mention)) {
                const explicit = tokenCandidates(mention.name, regulars).filter(person =>
                    mentions.some(full => nameKey(full.name) === person.nameKey &&
                        !isShortForm(full.name) && hasUniversityTitle(full)));
                if (explicit.length === 1) ids[index] = explicit[0].id;
                else {
                    ids[index] = await resolveAdministratorMention(mention,datedContext,index);
                    if (!ids[index]) unresolved.add(index);
                }
                continue;
            }
            const local = tokenCandidates(mention.name, regulars).filter(person =>
                context.text && namedInFull(context.text, person));
            // A speaker label is a first name far more often than a surname:
            // "Jackson:" in the debate is the senator Jackson, not Jarron
            // Jackson, whose full name the notes give when he presented.
            const member = mention.onlyIfKnown && context.body &&
                local.length === 1 && givenNameCandidates(mention.name, local).length === 0
                ? givenNameCandidates(mention.name, regulars.filter(person => person.bodies.includes(context.body!)))
                : [];
            if (member.length === 1) {
                ids[index] = member[0].id;
                continue;
            }
            if (local.length === 1) {
                ids[index] = local[0].id;
                continue;
            }
            // A bare surname is not an archive-wide identity. Keep it for
            // source-backed review unless this document names them in full.
            if (universityNameLookup(mention, regulars)) {
                ids[index] = await resolveAdministratorMention(mention,datedContext,index);
                // This branch must never fall through to a speculative student
                // nickname match, even when the search API is unavailable.
                if (!ids[index]) unresolved.add(index);
                continue;
            }
            // Loose speaker/space-separated attendance tokens need corroboration.
            // An archive-wide near-match is not evidence that this person attended.
            // Speakers may address another branch (for example, executive
            // reports to Senate). Attendance remains scoped to the meeting body.
            // Historical short names are matched only against people who held a
            // dated seat then, or who are written in full in this document.
            // The undated remainder of the archive is not a candidate list.
            const roster = asOf
                ? regulars.filter(person => person.positions.length > 0 ||
                    (context.text && namedInFull(context.text, person)))
                : regulars;
            const eligible = mention.onlyIfKnown ? roster.filter(person =>
                (context.text && namedInFull(context.text, person)) ||
                ((context.isCurrentSession || asOf) && context.body &&
                    (person.bodies.includes(context.body) ||
                        (mention.role === "interlocutor" && person.bodies.length > 0)))
            ) : roster;
            const given = givenNameCandidates(mention.name, eligible);
            const surname = surnameCandidates(mention.name, eligible);
            // Shape is the last resort, so it is only consulted once nobody
            // has turned out to actually be named this.
            const clipped =
                given.length + surname.length === 0
                    ? diminutiveCandidates(mention.name, eligible)
                    : [];
            // Later still than shape: a name is only a misspelling once
            // nobody is named it and nothing clips to it.
            const misspelled =
                given.length + surname.length + clipped.length === 0
                    ? misspellingCandidates(mention.name, eligible)
                    : [];

            let resolved: { id: string; source: string } | null = null;

            if (given.length === 1 && surname.length === 0) {
                resolved = { id: given[0].id, source: "unique_given" };
            } else if (surname.length === 1 && given.length === 0) {
                resolved = { id: surname[0].id, source: "unique_surname" };
            } else if (
                given.length === 1 &&
                surname.length === 1 &&
                given[0].id === surname[0].id
            ) {
                resolved = { id: given[0].id, source: "unique_given" };
            } else if (clipped.length === 1) {
                // Nobody is named this, so a clipped given name is the
                // remaining reading -- and exactly one name clips to it.
                resolved = { id: clipped[0].id, source: "diminutive" };
            } else if (misspelled.length === 1) {
                // Nobody is named this and nothing clips to it, so a slip of
                // the keyboard is what is left -- and one name is a letter off.
                resolved = { id: misspelled[0].id, source: "misspelling" };
            }

            if (resolved) {
                ids[index] = resolved.id;
                continue;
            }

            const candidates = [...given, ...surname, ...clipped, ...misspelled];

            // Nobody is named this and nothing clips to it, so there is no one
            // for the model to pick and nothing to be gained by asking: the
            // caller wanted a person the archive already knows, and this is
            // not one. Answering here is also what stops every "Venue:" and
            // "Timeline:" in the archive from costing a model call.
            if (candidates.length === 0 && (mention.onlyIfKnown || asOf)) {
                unresolved.add(index);
                continue;
            }

            const pool =
                candidates.length > 0
                    ? [...new Map(candidates.map((person) => [person.id, person])).values()]
                    : regulars;

            // Several people answer to this name; ask the document which one.
            // The answer holds for this document only, so no alias is written:
            // "Amy" is Amy Xu here and Amy Li in the minutes of two sessions
            // ago, and one global mapping cannot be right in both.
            if (candidates.length > 1) {
                const narrowed = narrowByDocument(pool, datedContext, mention.office);
                if (narrowed) {
                    ids[index] = narrowed.person.id;
                    continue;
                }
            }

            pending.push({
                index,
                name: mention.name,
                evidence: mention.evidence,
                exactId: exact?.id ?? null,
                onlyIfKnown: Boolean(mention.onlyIfKnown),
                pool,
            });
            continue;
        }

        if (exact) {
            ids[index] = exact.id;
            continue;
        }

        if (mention.onlyIfKnown) continue;

        const created = await prisma.hopkinsAffiliate.create({
            data: { name: canonicalName, nameKey: key },
            select: { id: true },
        });
        if (writtenKey !== key) {
            await rememberAlias(mention.name, created.id, "manual");
        }
        ids[index] = created.id;
    }

    if (pending.length > 0) {
        const pool = [
            ...new Map(pending.flatMap((item) => item.pool).map((person) => [person.id, person])).values(),
        ];
        const picked = await askModelToPick(
            pending.map((item) => ({ name: item.name, evidence: item.evidence })),
            pool,
            datedContext,
        );

        for (const item of pending) {
            const id = picked.get(nameKey(item.name));
            if (id && item.pool.some(person => person.id === id)) {
                ids[item.index] = id;
                continue;
            }

            // A short form that is its own row -- an "Amy" the archive has
            // never managed to attach to an Amy -- is not somebody it knows,
            // so it cannot corroborate a name read off a remark.
            if (item.exactId && !item.onlyIfKnown) {
                ids[item.index] = item.exactId;
                continue;
            }

            if (item.onlyIfKnown) continue;

            const created = await prisma.hopkinsAffiliate.create({
                data: { name: item.name, nameKey: nameKey(item.name) },
                select: { id: true },
            });
            ids[item.index] = created.id;
        }
    }

    return ids.map((id, index) => {
        if (id || mentions[index]?.onlyIfKnown || unresolved.has(index)) return id;
        throw new Error(`Failed to resolve "${mentions[index]?.name}"`);
    });
}

export async function resolveAffiliate(
    name: string,
    evidence = "",
): Promise<string> {
    const [id] = await resolveAffiliates([{ name, evidence }]);
    if (!id) throw new Error(`Name needs source-backed review: "${name}"`);
    return id;
}
