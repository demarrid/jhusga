import { SESSION_NUMBER, sessionEndDate, sessionStartDate } from "@/config/session";
import { COMMITTEE_CODES, isAttendanceSheet, parseAttendanceSheet } from "@/lib/attendance";
import { compareNamesBySurname, nameKey } from "@/lib/contributors";
import { firstSheetText, parseCsvLine } from "@/lib/csv";
import { resolveAffiliates } from "@/lib/names";
import { toPlainText } from "@/lib/markdown";
import { canonicalOffices } from "@/lib/offices";
import { prisma } from "@/lib/prisma";

/**
 * Turning the current session's contact list into a directory.
 *
 * Membership is the current-session email / contact list — not the roster
 * spreadsheet, which is often leftover from elections and still names people
 * who have since left. Offices come from recent minutes first (the GBM
 * officer block), then from the roster only for people already on the list.
 * Every office and email keeps the passage it was read from, so a stale
 * claim is inspectable.
 *
 * All of that is overruled by a positions document when the session has one:
 * a directory Doc laid out as an outline of branch, seat, holder, and what
 * the holder sits on. It is the roll and the only source of offices, because
 * it is written to be the answer while every other source disagrees with it
 * somewhere. The email lists then only supply addresses, for people it names.
 *
 * The email list is a Google Doc whose table export jams every name into one
 * cell and every address into another, so names and emails are paired by the
 * JHU local-part convention (ssumi2 → Sumire Sumi) rather than by row. Group
 * inboxes are taken only from current-session documents that actually tell
 * the reader to write to that address.
 */

export const DIRECTORY_GROUPS = [
    "executive",
    "senate",
    "caucus",
    "judiciary",
    "cse",
    "programming",
    "staff",
    "other",
] as const;

export type DirectoryGroup = (typeof DIRECTORY_GROUPS)[number];

export function isEmptySeat(name: string): boolean {
    return /^empty\s+seat$/i.test(name.trim());
}

export type DirectoryCitation = {
    documentId: string;
    documentTitle: string;
    quote: string;
};

/**
 * One place a member is listed, as the positions document lays it out. A
 * person holding two seats is listed under both.
 */
export type DirectorySeat = {
    group: DirectoryGroup;
    /** Headings between the group and the member, outermost first. */
    path: string[];
    /** The role under those headings, or null when the headings already name it. */
    title: string | null;
    /** Other offices written under the member at this seat. */
    offices: string[];
    committees: string[];
    /** Where the seat falls in the document, which is the order the page keeps. */
    order: number;
};

export type DirectoryMember = {
    name: string;
    email: string | null;
    positions: string[];
    group: DirectoryGroup;
    /** Senate class / constituency, when the office names one. */
    subgroup?: string | null;
    /** Standing committees sat on, from the attendance sheet. */
    committees?: string[];
    /** Only a positions document lays out seats; other sources leave this unset. */
    seats?: DirectorySeat[];
    emailSource?: DirectoryCitation | null;
    positionSources?: (DirectoryCitation | null)[];
    /** Where the committee list was read from. */
    committeeSource?: DirectoryCitation | null;
};

export type GroupInbox = {
    email: string;
    label: string;
    evidence: string;
    documentId: string;
    documentTitle: string;
};

export type DirectorySource = {
    id: string;
    title: string;
};

export type DirectoryDocument = {
    id: string;
    title: string;
    content: string;
    kind?: string;
    folderPath?: string;
    driveModifiedTime?: Date | string | null;
};

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

const SECTION_HEADERS: Record<string, DirectoryGroup> = {
    exec: "executive",
    executive: "executive",
    senators: "senate",
    senate: "senate",
    programming: "programming",
    "programming council": "programming",
    staff: "staff",
    advisors: "staff",
    advisor: "staff",
};

const CLASS_YEAR = /^20\d{2}$/;

export function isDirectoryDocument(input: {
    title: string;
    kind?: string;
    folderPath?: string;
}): boolean {
    if (input.kind === "directory") return true;
    const haystack = `${input.folderPath ?? ""} ${input.title}`.toLowerCase();
    return /roster|email list|contact list|directory/.test(haystack);
}

const CLASS_SUBGROUPS = [
    "Senior Class",
    "Junior Class",
    "Sophomore Class",
    "Freshman Class",
] as const;

const SENATE_SUBGROUPS = [
    "Officers",
    ...CLASS_SUBGROUPS,
    "KSAS",
    "WSE",
    "RSO",
    "Caucus",
] as const;

const SUBGROUP_HEADINGS: Record<string, string> = {
    KSAS: "Krieger School of Arts and Sciences Senators",
    WSE: "Whiting School of Engineering Senators",
    RSO: "Registered Student Organization Senators",
    Caucus: "Caucus Senators",
};

function classSubgroup(haystack: string): string | null {
    if (/senior class/i.test(haystack)) return "Senior Class";
    if (/junior class/i.test(haystack)) return "Junior Class";
    if (/sophomore class/i.test(haystack)) return "Sophomore Class";
    if (/freshman class|first-?year class/i.test(haystack)) return "Freshman Class";
    return null;
}

export function directorySubgroup(
    group: DirectoryGroup,
    positions: string[],
): string | null {
    const haystack = positions.join(" ");
    if (group === "senate") {
        const year = classSubgroup(haystack);
        if (year) return year;
        if (/\bksas\b/i.test(haystack)) return "KSAS";
        if (/\bwse\b/i.test(haystack)) return "WSE";
        if (/\brso\b/i.test(haystack)) return "RSO";
        if (/president of the senate/i.test(haystack)) return "Officers";
    }
    // Programming runs one council per class, and the councils are the only
    // structure the section has.
    if (group === "programming") return classSubgroup(haystack);
    return null;
}

function subgroupOrder(group: DirectoryGroup): readonly string[] {
    if (group === "senate") return SENATE_SUBGROUPS;
    if (group === "programming") return CLASS_SUBGROUPS;
    return [];
}

/**
 * A subgroup only means something inside the group that defines it. The Chair
 * of Programming also sits on the Junior Class council; she belongs under
 * Executive, not under a "Junior Class" heading there.
 */
function validSubgroup(
    group: DirectoryGroup,
    subgroup: string | null | undefined,
): string | null {
    if (!subgroup) return null;
    return subgroupOrder(group).includes(subgroup) ? subgroup : null;
}

function subgroupRank(group: DirectoryGroup, subgroup: string | null): number {
    const order = subgroupOrder(group);
    const index = order.indexOf(subgroup ?? "");
    return index === -1 ? order.length : index;
}

function seatRank(positions: string[]): number {
    const joined = positions.join(" ");
    if (/chief justice/i.test(joined)) return -1;
    if (/class president/i.test(joined)) return 0;
    const numbered = /\b(?:senator\s*)?(\d+)\b/i.exec(joined);
    if (numbered) return Number(numbered[1]);
    return 50;
}

type DirectoryListing = {
    group: DirectoryGroup;
    subgroup?: string | null;
    name: string;
    positions: string[];
    committees?: string[];
    seats?: DirectorySeat[];
};

export type DirectoryRow<T> = {
    member: T;
    title: string | null;
    offices: string[];
    committees: string[];
};

export type DirectorySubsection<T> = {
    key: string;
    /** Headings this subsection opens, which its predecessor has not already. */
    headings: { text: string; depth: number }[];
    rows: DirectoryRow<T>[];
};

/** Councils sit within Executive; the elections committee sits within Judiciary. */
const DISPLAY_GROUPS = DIRECTORY_GROUPS.filter((group) => group !== "programming" && group !== "cse");

const PROGRAMMING_ORDER = 100_000;

/**
 * Where a member sits when nothing laid out their seats. The order reproduces
 * the subgroup and seat ranking the roster and attendance sheet imply.
 */
function fallbackSeat(member: DirectoryListing): DirectorySeat {
    const subgroup =
        validSubgroup(member.group, member.subgroup) ??
        directorySubgroup(member.group, member.positions);
    const committees = member.committees ?? [];

    if (member.group === "programming") {
        return {
            group: "executive",
            path: ["Programming Council", ...(subgroup ? [subgroup] : [])],
            title: null,
            offices: member.positions.filter((position) => !/programming council/i.test(position)),
            committees,
            order: PROGRAMMING_ORDER + subgroupRank("programming", subgroup) * 100,
        };
    }

    const heading = subgroup
        ? SUBGROUP_HEADINGS[subgroup] ?? (classSubgroup(subgroup) ? `${subgroup} Senators` : subgroup)
        : null;
    const [title = null, ...offices] = member.positions;
    return {
        group: member.group,
        path: heading ? [heading] : [],
        title,
        offices,
        committees,
        order: subgroupRank(member.group, subgroup) * 100 + seatRank(member.positions) + 1,
    };
}

/**
 * The document's order, except that people holding the same role are listed
 * by surname. Each role keeps the place of its first holder.
 */
function orderRows<T extends DirectoryListing>(
    rows: { member: T; seat: DirectorySeat }[],
): { member: T; seat: DirectorySeat }[] {
    const roleOrder = new Map<string, number>();
    for (const { seat } of rows) {
        const role = seat.title ?? "";
        roleOrder.set(role, Math.min(roleOrder.get(role) ?? Infinity, seat.order));
    }
    const rank = (seat: DirectorySeat) => roleOrder.get(seat.title ?? "")!;

    return [...rows].sort(
        (a, b) =>
            rank(a.seat) - rank(b.seat) ||
            compareNamesBySurname(a.member.name, b.member.name),
    );
}

function sharedPrefix(left: string[], right: string[]): number {
    let index = 0;
    while (index < left.length && index < right.length && left[index] === right[index]) index += 1;
    return index;
}

/** Contact-page hierarchy, including corrections to inherited roster headings. */
function displaySeat(seat: DirectorySeat): DirectorySeat {
    if (seat.group === "cse") {
        return { ...seat, group: "judiciary", path: ["Committee on Student Elections", ...seat.path], order: PROGRAMMING_ORDER + seat.order };
    }
    if (seat.group === "executive" && /^Student Body President$/i.test(seat.title ?? "")) {
        return { ...seat, path: seat.path.filter(heading => !/\bcabinet\b/i.test(heading)), order: -1 };
    }
    return seat;
}

export function membersByGroup<T extends DirectoryListing>(
    members: T[],
): {
    group: DirectoryGroup;
    label: string;
    subgroups: DirectorySubsection<T>[];
}[] {
    const placed = members.flatMap((member) =>
        (member.seats?.length ? member.seats : [fallbackSeat(member)]).map((seat) => ({
            member,
            seat: displaySeat(seat),
        })),
    );

    return DISPLAY_GROUPS.map((group) => {
        const byPath = new Map<
            string,
            { path: string[]; order: number; rows: { member: T; seat: DirectorySeat }[] }
        >();
        for (const row of placed) {
            if (row.seat.group !== group) continue;
            const key = row.seat.path.join(" / ");
            const entry = byPath.get(key) ?? { path: row.seat.path, order: row.seat.order, rows: [] };
            entry.order = Math.min(entry.order, row.seat.order);
            entry.rows.push(row);
            byPath.set(key, entry);
        }

        let previous: string[] = [];
        const subgroups = [...byPath.entries()]
            .sort((a, b) => a[1].order - b[1].order)
            .map(([key, entry]): DirectorySubsection<T> => {
                const opened = sharedPrefix(previous, entry.path);
                previous = entry.path;
                return {
                    key,
                    headings: entry.path
                        .slice(opened)
                        .map((text, index) => ({ text, depth: opened + index })),
                    rows: orderRows(entry.rows).map(({ member, seat }) => ({
                        member,
                        title: seat.title,
                        offices: seat.offices,
                        committees: seat.committees,
                    })),
                };
            });

        return { group, label: directoryGroupLabel(group), subgroups };
    }).filter((section) => section.subgroups.length > 0);
}

export function directoryGroupLabel(group: DirectoryGroup): string {
    switch (group) {
        case "executive":
            return "Executive";
        case "senate":
            return "Legislative"; // preferred (by me) consitency
        case "caucus":
            return "Caucuses"; // not a thing
        case "judiciary":
            return "Judiciary";
        case "cse":
            return "Committee on Student Elections";
        case "programming":
            return "Programming Council";
        case "staff":
            return "Advisors"; // legal(?) name
        case "other":
            return "Also listed";
    }
}

function titleCaseName(parts: string[]): string {
    return parts
        .map((part) => part.trim())
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
}

const GENERATIONAL = /^(?:III|II|IV|Jr|Sr)\.?$/i;
const NOT_A_NAME = /^(?:programming|council|senate|exec|executive|staff|name|email|role|members?)$/i;

function isNameToken(token: string): boolean {
    if (GENERATIONAL.test(token)) return true;
    if (NOT_A_NAME.test(token)) return false;
    return /^[A-Z][A-Za-z'’.-]*$/.test(token) && token !== token.toUpperCase();
}

/**
 * Pull Title-Case names out of a jammed cell ("Sumire Sumi Honora Muratori").
 *
 * Every 2-to-4-token window is a candidate, because the export has no
 * separators. Pairing then keeps the window that actually matches an email.
 */
export function extractWrittenNames(text: string): string[] {
    const tokens = toPlainText(text)
        .replace(EMAIL_RE, " ")
        .split(/\s+/)
        .filter(Boolean);

    const names: string[] = [];
    const seen = new Set<string>();

    for (let start = 0; start < tokens.length; start += 1) {
        if (!isNameToken(tokens[start]!)) continue;

        for (let length = 2; length <= 4; length += 1) {
            const parts = tokens.slice(start, start + length);
            if (parts.length < length) continue;
            if (!parts.every((token) => isNameToken(token))) continue;

            const name = titleCaseName(parts);
            const key = nameKey(name);
            if (seen.has(key)) continue;
            seen.add(key);
            names.push(name);
        }
    }

    return names;
}

export function extractEmails(text: string): string[] {
    const found = text.match(EMAIL_RE) ?? [];
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const raw of found) {
        const email = raw.toLowerCase();
        if (seen.has(email)) continue;
        seen.add(email);
        unique.push(email);
    }
    return unique;
}

function localStem(email: string): string {
    return (email.split("@")[0] ?? "").toLowerCase().replace(/[^a-z]/g, "");
}

/**
 * How well a JHU local-part matches a written name. 3 is initial+surname
 * exact (ssumi2 / Sumire Sumi); 0 is no overlap.
 */
export function emailNameScore(name: string, email: string): number {
    const tokens = nameKey(name).split(" ").filter(Boolean);
    if (tokens.length === 0) return 0;

    const stem = localStem(email);
    if (stem.length < 2) return 0;

    const given = tokens[0]!;
    const surname = tokens[tokens.length - 1]!;
    const initialSurname = `${given[0]}${surname}`;

    if (stem === initialSurname) return 3;
    if (stem.startsWith(initialSurname) || initialSurname.startsWith(stem)) {
        if (Math.min(stem.length, initialSurname.length) >= 4) return 3;
    }

    if (stem[0] === given[0]) {
        const rest = stem.slice(1);
        if (rest.length >= 3 && (surname.startsWith(rest) || rest.startsWith(surname.slice(0, 5)))) {
            return 2;
        }
        for (const token of tokens.slice(1)) {
            if (token.length >= 4 && rest.startsWith(token.slice(0, 5))) return 2;
        }
    }

    if (tokens.some((token) => token.length >= 4 && stem.includes(token))) return 1;
    if (tokens.some((token) => token.length >= 4 && token.includes(stem))) return 1;

    return 0;
}

export function pairNamesToEmails(
    names: string[],
    emails: string[],
): { name: string; email: string }[] {
    const shorterFirst = [...names].sort(
        (a, b) => nameKey(a).split(" ").length - nameKey(b).split(" ").length,
    );
    const remainingNames = shorterFirst;
    const pairs: { name: string; email: string }[] = [];
    const usedEmails = new Set<string>();

    const tryThreshold = (minimum: number) => {
        for (const email of emails) {
            if (usedEmails.has(email)) continue;

            const scored = remainingNames
                .map((name, index) => ({
                    name,
                    index,
                    score: emailNameScore(name, email),
                    tokens: nameKey(name).split(" ").length,
                }))
                .filter((row) => row.score >= minimum)
                .sort((a, b) => b.score - a.score || a.tokens - b.tokens);

            if (scored.length === 0) continue;
            if (
                scored.length > 1 &&
                scored[0]!.score === scored[1]!.score &&
                scored[0]!.tokens === scored[1]!.tokens
            ) {
                continue;
            }

            const winner = scored[0]!;
            pairs.push({ name: winner.name, email });
            remainingNames.splice(winner.index, 1);
            usedEmails.add(email);
        }
    };

    tryThreshold(3);
    tryThreshold(2);
    tryThreshold(1);

    return pairs;
}

type MutableMember = {
    name: string;
    email: string | null;
    positions: string[];
    group: DirectoryGroup;
    subgroup: string | null;
    committees: string[];
    seats: DirectorySeat[];
    emailSource: DirectoryCitation | null;
    positionSources: (DirectoryCitation | null)[];
    committeeSource: DirectoryCitation | null;
    /** Minutes named this person in the current officer block. */
    authoritative: boolean;
};

function blankMember(
    input: Pick<MutableMember, "name" | "email" | "group"> &
        Partial<Pick<MutableMember, "positions" | "emailSource" | "authoritative">>,
): MutableMember {
    const positions = input.positions ?? [];
    return {
        name: input.name.trim(),
        email: input.email?.toLowerCase() ?? null,
        positions,
        group: input.group,
        subgroup: directorySubgroup(input.group, positions),
        committees: [],
        seats: [],
        emailSource: input.emailSource ?? null,
        positionSources: positions.map(() => null),
        committeeSource: null,
        authoritative: input.authoritative ?? false,
    };
}

function publishedMember(member: MutableMember): DirectoryMember {
    // A subgroup read from the attendance sheet stands: it says "RSO" or
    // "Freshman Class" outright, where a seat title only sometimes implies one.
    member.subgroup =
        validSubgroup(member.group, member.subgroup) ??
        directorySubgroup(member.group, member.positions);
    return {
        name: member.name,
        email: member.email,
        positions: member.positions,
        group: member.group,
        subgroup: member.subgroup,
        committees: member.committees,
        ...(member.seats.length > 0 && { seats: member.seats }),
        emailSource: member.emailSource,
        positionSources: member.positionSources,
        committeeSource: member.committeeSource,
    };
}

function groupRank(group: DirectoryGroup): number {
    return DIRECTORY_GROUPS.indexOf(group);
}

function preferGroup(current: DirectoryGroup, incoming: DirectoryGroup): DirectoryGroup {
    return groupRank(incoming) < groupRank(current) ? incoming : current;
}

function isRealPersonName(name: string): boolean {
    const key = nameKey(name);
    const tokens = key.split(" ").filter(Boolean);
    if (tokens.length < 2) return false;
    if (tokens.some((token) => /^(name|email|role|exec|senators?|programming|council)$/.test(token))) {
        return false;
    }
    return true;
}

function upsertMember(
    byKey: Map<string, MutableMember>,
    input: {
        name: string;
        email?: string | null;
        position?: string | null;
        group: DirectoryGroup;
        /** Standalone staff lines win over a guessed Programming Council tag. */
        forceGroup?: boolean;
    },
): void {
    const key = nameKey(input.name);
    if (!key || !isRealPersonName(input.name)) return;

    const existing = byKey.get(key);
    if (!existing) {
        const created = blankMember({
            name: input.name,
            email: input.email ?? null,
            group: input.group,
            positions: input.position ? [input.position] : [],
        });
        byKey.set(key, created);
        return;
    }

    if (input.email && !existing.email) existing.email = input.email.toLowerCase();
    if (input.position && !existing.positions.includes(input.position)) {
        const covered = existing.positions.findIndex(
            (held) => held.includes(input.position!) || input.position!.includes(held),
        );
        if (covered === -1) {
            existing.positions.push(input.position);
            existing.positionSources.push(null);
        } else if (
            input.position.includes(existing.positions[covered]!) &&
            input.position.length > existing.positions[covered]!.length
        ) {
            existing.positions[covered] = input.position;
        }
    }
    existing.group = input.forceGroup
        ? input.group
        : preferGroup(existing.group, input.group);
    existing.subgroup =
        existing.subgroup ?? directorySubgroup(existing.group, existing.positions);

    // Prefer the longer / more complete spelling ("Kayla Marie Gonzalez").
    if (input.name.trim().length > existing.name.length) existing.name = input.name.trim();
}

function groupForOffice(office: string, section: DirectoryGroup): DirectoryGroup {
    if (/caucus/i.test(office)) return "caucus";
    if (CLASS_YEAR.test(office.trim())) return "programming";
    if (/staff|advisor|adviser|faculty|admin/i.test(office)) return "staff";
    return section;
}

export function parseRosterCsv(csv: string): DirectoryMember[] {
    const byKey = new Map<string, MutableMember>();
    let section: DirectoryGroup = "other";

    for (const rawLine of firstSheetText(csv).split(/\r?\n/)) {
        const cells = parseCsvLine(rawLine);
        if (cells.every((cell) => !cell)) continue;

        const first = cells[0] ?? "";
        const last = cells[1] ?? "";
        const office = cells[2] ?? "";
        const header = nameKey(first);

        if (!last && !office && header) {
            if (header === "name") continue;
            section = SECTION_HEADERS[header] ?? section;
            continue;
        }

        const name = titleCaseName([first, last]);
        if (!name || nameKey(name).split(" ").length < 2) continue;

        // The roster is the one source that numbers seats and jams two offices
        // into a cell, so it is where the spellings are reconciled.
        const positions = CLASS_YEAR.test(office)
            ? ["Programming Council"]
            : canonicalOffices(office);
        const group = groupForOffice(office, section);

        if (positions.length === 0) {
            upsertMember(byKey, { name, position: null, group });
            continue;
        }

        for (const position of positions) {
            upsertMember(byKey, { name, position, group });
        }
    }

    return [...byKey.values()];
}

export function parseEmailList(markdown: string): DirectoryMember[] {
    markdown = firstSheetText(markdown);
    const byKey = new Map<string, MutableMember>();
    const names = extractWrittenNames(markdown);
    const emails = extractEmails(markdown);

    const header = markdown.search(/programming\s+council/i);
    const programmingNames = new Set(
        header === -1 ? [] : extractWrittenNames(markdown.slice(header)).map((name) => nameKey(name)),
    );

    for (const pair of pairNamesToEmails(names, emails)) {
        upsertMember(byKey, {
            name: pair.name,
            email: pair.email,
            group: programmingNames.has(nameKey(pair.name)) ? "programming" : "other",
        });
    }

    // "Jessica Snell\njsnell11@jh.edu" — a name on its own line, address next.
    // toPlainText collapses newlines, so this reads the raw markdown lines.
    const lines = markdown
        .split(/\n+/)
        .map((line) => toPlainText(line).trim())
        .filter(Boolean);
    for (let index = 0; index < lines.length - 1; index += 1) {
        const nameLine = lines[index]!;
        const emailLine = extractEmails(lines[index + 1]!)[0];
        if (!emailLine) continue;
        if (extractWrittenNames(nameLine).length !== 1 && nameKey(nameLine).split(" ").length < 2) {
            continue;
        }
        const name =
            extractWrittenNames(nameLine).find((candidate) => nameKey(candidate) === nameKey(nameLine)) ??
            nameLine;
        if (nameKey(name).split(" ").length < 2) continue;
        upsertMember(byKey, { name, email: emailLine, group: "staff", forceGroup: true });
    }

    return [...byKey.values()];
}

export function parseDirectoryDocument(input: {
    title: string;
    content: string;
}): DirectoryMember[] {
    const title = input.title.toLowerCase();
    if (/roster/.test(title) || /^name,/im.test(firstSheetText(input.content))) {
        return parseRosterCsv(input.content);
    }
    if (/email list|contact list/.test(title)) {
        return parseEmailList(input.content);
    }
    if (extractEmails(firstSheetText(input.content)).length > 0) {
        return parseEmailList(input.content);
    }
    return [];
}

export function assignLeftoverEmails(
    members: DirectoryMember[],
    emails: string[],
): void {
    const used = new Set(
        members.map((member) => member.email).filter((email): email is string => Boolean(email)),
    );

    for (const email of emails) {
        if (used.has(email)) continue;

        const scored = members
            .filter((member) => !member.email && !isEmptySeat(member.name))
            .map((member) => ({ member, score: emailNameScore(member.name, email) }))
            .filter((row) => row.score >= 2)
            .sort((a, b) => b.score - a.score);

        if (scored.length === 0) continue;
        if (scored.length > 1 && scored[0]!.score === scored[1]!.score) continue;

        scored[0]!.member.email = email;
        used.add(email);
    }
}

function preferStructuredName(member: MutableMember, incoming: string): void {
    const next = incoming.trim();
    if (!next) return;
    const incomingTokens = nameKey(next).split(" ").filter(Boolean).length;
    const currentTokens = nameKey(member.name).split(" ").filter(Boolean).length;
    if (incomingTokens >= currentTokens) member.name = next;
}

function findCurrentMember(
    current: Map<string, MutableMember>,
    incoming: { name: string; email?: string | null },
): MutableMember | null {
    const exact = current.get(nameKey(incoming.name));
    if (exact) return exact;

    if (incoming.email) {
        const byEmail = [...current.values()].find(
            (member) => member.email === incoming.email,
        );
        if (byEmail) return byEmail;

        const scored = [...current.values()]
            .map((member) => ({
                member,
                score: emailNameScore(member.name, incoming.email!),
            }))
            .filter((row) => row.score >= 2)
            .sort((a, b) => b.score - a.score);

        if (
            scored.length === 1 ||
            (scored.length > 1 && scored[0]!.score > scored[1]!.score)
        ) {
            return scored[0]!.member;
        }
    }

    const close = [...current.values()].filter((member) =>
        namesLikelySame(member.name, incoming.name),
    );
    if (close.length === 1) return close[0]!;

    return null;
}

function namesLikelySame(left: string, right: string): boolean {
    const a = nameKey(left).split(" ").filter(Boolean);
    const b = nameKey(right).split(" ").filter(Boolean);
    if (a.length < 2 || b.length < 2) return false;

    const givenClose =
        a[0] === b[0] ||
        (Math.min(a[0]!.length, b[0]!.length) >= 4 &&
            (a[0]!.startsWith(b[0]!) || b[0]!.startsWith(a[0]!)));
    if (!givenClose) return false;

    const surnameA = a[a.length - 1]!;
    const surnameB = b[b.length - 1]!;
    if (surnameA === surnameB) return true;
    if (surnameA.startsWith(surnameB) || surnameB.startsWith(surnameA)) return true;

    // One typo in a long surname, and only there. The SGA has a Grace Wang, a
    // Grace Yang and a Grace Guan; any looser and they become one person.
    const shortest = Math.min(surnameA.length, surnameB.length);
    return shortest >= 6 && editDistance(surnameA, surnameB) <= 1;
}

function editDistance(left: string, right: string): number {
    if (left === right) return 0;
    const rows = left.length + 1;
    const cols = right.length + 1;
    const grid: number[][] = Array.from({ length: rows }, (_, row) =>
        Array.from({ length: cols }, (__, col) => (row === 0 ? col : col === 0 ? row : 0)),
    );
    for (let row = 1; row < rows; row += 1) {
        for (let col = 1; col < cols; col += 1) {
            const cost = left[row - 1] === right[col - 1] ? 0 : 1;
            grid[row]![col] = Math.min(
                grid[row - 1]![col]! + 1,
                grid[row]![col - 1]! + 1,
                grid[row - 1]![col - 1]! + cost,
            );
        }
    }
    return grid[left.length]![right.length]!;
}

/**
 * The email / contact list is the roll. Roster rows only attach offices onto
 * people already listed — a name that appears only on an old roster is dropped.
 */
export function mergeDirectoryMembers(lists: DirectoryMember[][]): DirectoryMember[] {
    const current = new Map<string, MutableMember>();
    const offices: DirectoryMember[] = [];

    for (const list of lists) {
        for (const member of list) {
            if (member.positions.length > 0) {
                offices.push(member);
            } else {
                upsertMember(current, {
                    name: member.name,
                    email: member.email,
                    group: member.group,
                    forceGroup: member.group === "staff",
                });
            }
        }
    }

    for (const member of offices) {
        const match = findCurrentMember(current, member);
        if (!match) continue;

        preferStructuredName(match, member.name);
        if (member.email && !match.email) match.email = member.email;
        for (const position of member.positions) {
            addPosition(match, position, null, member.group);
        }
    }

    return [...current.values()]
        .map(publishedMember)
        .sort((a, b) => {
            const group = groupRank(a.group) - groupRank(b.group);
            if (group !== 0) return group;
            return compareNamesBySurname(a.name, b.name);
        });
}

function isSgaInbox(email: string): boolean {
    const [local = "", domain = ""] = email.toLowerCase().split("@");
    if (!/(?:jh\.edu|jhu\.edu)$/.test(domain)) return false;
    if (/^(sga|senate|judicial)([-_.]|$)/.test(local)) return true;
    return /sga|senate|judicial|programmingcouncil|sgaprogramming/.test(local);
}

function looksLikeInstruction(text: string): boolean {
    return /email|e-mail|contact|write to|reach|inbox|mailto|send\b.{0,40}\bto\b/i.test(
        text,
    );
}

export function extractGroupInboxes(
    documents: { id: string; title: string; content: string }[],
): GroupInbox[] {
    const found = new Map<string, GroupInbox>();

    for (const document of documents) {
        const text = document.content;
        for (const match of text.matchAll(EMAIL_RE)) {
            const email = match[0].toLowerCase();
            if (!isSgaInbox(email)) continue;

            const index = match.index ?? 0;
            const context = toPlainText(text.slice(Math.max(0, index - 160), index + 160));
            if (!looksLikeInstruction(context) && !/mailto:/i.test(match[0])) continue;

            if (!found.has(email)) {
                found.set(email, {
                    email,
                    label: inboxLabel(email),
                    evidence: context.replace(/\s+/g, " ").trim().slice(0, 240),
                    documentId: document.id,
                    documentTitle: document.title,
                });
            }
        }
    }

    return [...found.values()].sort((a, b) => a.email.localeCompare(b.email));
}

function inboxLabel(email: string): string {
    const local = email.split("@")[0] ?? "";
    if (local === "sga") return "SGA";
    return local
        .split(/[-_.]/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" ");
}

export function isDirectorySheetName(name: string): boolean {
    return /roster|email list|contact list|directory/i.test(name);
}

const EXEC_OFFICES = [
    "President of the Senate",
    "Chair of Programming",
    "Vice President",
    "President",
    "Secretary",
    "Treasurer",
] as const;

const OFFICER_LINE = new RegExp(
    String.raw`(^|\n)\s*(?:#{1,6}\s*)?(?:\d+\.\s*)?(?:Student\s+Body\s+)?(${EXEC_OFFICES.map((office) => office.replace(/ /g, String.raw`\s+`)).join("|")})\s*[-–—:]\s*\*?([A-Z][A-Za-z'’.-]+(?:\s+[A-Z][A-Za-z'’.-]+){0,3})\*?`,
    "gi",
);

const OFFICER_PLACEHOLDER = /^(?:name|tbd|n\/?a|none|insert|student|senator)$/i;

/**
 * A seat in the Senate, which the roster is the least trustworthy source for:
 * its rows are left over from the election, so a seat it claims yields to the
 * attendance sheet and to minutes.
 *
 * Matched on the word rather than on the school, so that it holds for both the
 * canonical "WSE Senator" and the "WSE 1" the roster used to be recorded as.
 */
function isSenateSeat(office: string): boolean {
    return /\bsenator\b|class president|\b(?:ksas|wse|rso)\s*\d+/i.test(office);
}

function isExecOffice(office: string): boolean {
    return EXEC_OFFICES.some(
        (title) => nameKey(title) === nameKey(office.replace(/\s+/g, " ").trim()),
    );
}

export function isOfficerMinutes(input: {
    title: string;
    kind?: string;
}): boolean {
    if (/template/i.test(input.title)) return false;
    if (input.kind?.startsWith("minutes")) return true;
    return /minutes|gbm/i.test(input.title);
}

/**
 * GBM / exec minutes write the current slate as "Treasurer - Amy Xu".
 * Templates that still say "Treasurer - Name" are ignored.
 */
export function extractOfficerAssignments(
    content: string,
): { office: string; name: string; quote: string }[] {
    const text = content.replace(/\\-/g, "-");
    const found: { office: string; name: string; quote: string }[] = [];
    const seen = new Set<string>();

    for (const match of text.matchAll(OFFICER_LINE)) {
        const office = match[2]!.replace(/\s+/g, " ").trim();
        const name = match[3]!.replace(/\s+/g, " ").trim();
        if (OFFICER_PLACEHOLDER.test(name) || nameKey(name).split(" ").length < 2) {
            continue;
        }

        const key = nameKey(office);
        if (seen.has(key)) continue;
        seen.add(key);

        const canonical =
            EXEC_OFFICES.find((title) => nameKey(title) === key) ?? office;
        found.push({
            office: canonical,
            name,
            quote: toPlainText(match[0]).replace(/\s+/g, " ").trim(),
        });
    }

    return found;
}

function citationFrom(
    document: DirectoryDocument,
    quote: string,
): DirectoryCitation {
    return {
        documentId: document.id,
        documentTitle: document.title,
        quote: toPlainText(quote).replace(/\s+/g, " ").trim().slice(0, 240),
    };
}

function modifiedAt(document: DirectoryDocument): number {
    if (!document.driveModifiedTime) return 0;
    return new Date(document.driveModifiedTime).getTime();
}

function officerGroup(office: string): DirectoryGroup {
    return office === "President of the Senate" ? "senate" : "executive";
}

/**
 * Clear out seats an older document claimed, now that minutes have named the
 * current holder of an office.
 *
 * Seats read from the attendance sheet are kept: it is maintained weekly, and
 * a senator who is also Treasurer holds both, unlike a roster row left over
 * from the election.
 */
function dropSupersededOffices(
    member: MutableMember,
    attendanceDocumentId: string | null,
): void {
    const kept: { title: string; source: DirectoryCitation | null }[] = [];
    for (const [index, title] of member.positions.entries()) {
        const source = member.positionSources[index] ?? null;
        const fromAttendance =
            attendanceDocumentId !== null && source?.documentId === attendanceDocumentId;

        // "Executive Board" is all the attendance sheet can say; once minutes
        // name the actual office, listing both is just noise.
        if (nameKey(title) === nameKey("Executive Board")) continue;
        if (!fromAttendance && (isSenateSeat(title) || isExecOffice(title))) continue;
        kept.push({ title, source });
    }
    member.positions = kept.map((row) => row.title);
    member.positionSources = kept.map((row) => row.source);
}

function addPosition(
    member: MutableMember,
    title: string,
    source: DirectoryCitation | null,
    group: DirectoryGroup,
): void {
    const index = member.positions.findIndex(
        (held) => held.toLowerCase() === title.toLowerCase(),
    );
    if (index === -1) {
        member.positions.push(title);
        member.positionSources.push(source);
    } else if (source) {
        member.positions[index] = title;
        member.positionSources[index] = source;
    }
    member.group = preferGroup(member.group, group);
    member.subgroup =
        member.subgroup ?? directorySubgroup(member.group, member.positions);
}

function rosterEvidence(person: DirectoryMember): string {
    const office = person.positions[0] ?? "";
    return `${person.name}, ${office}`.replace(/\s+/g, " ").trim();
}

type OutlineNode = { text: string; children: OutlineNode[] };

/** A list item of any marker, nested by indentation. */
const OUTLINE_ITEM = /^([ \t]*)(?:\d+[.)]|[-*+])(?:\s+(.*))?$/;

/**
 * The document's nested list as a tree. Depth is read off the indentation
 * relative to the items around it rather than a fixed width, because "10."
 * pushes its children two columns further in than "9." does.
 */
function parseOutline(markdown: string): OutlineNode[] {
    const roots: OutlineNode[] = [];
    const stack: { indent: number; node: OutlineNode }[] = [];

    for (const raw of markdown.split(/\r?\n/)) {
        const item = OUTLINE_ITEM.exec(raw);
        if (!item) continue;

        const indent = item[1]!.replace(/\t/g, "    ").length;
        const node: OutlineNode = {
            text: toPlainText(item[2] ?? "").replace(/\s+/g, " ").trim(),
            children: [],
        };
        while (stack.length > 0 && stack[stack.length - 1]!.indent >= indent) stack.pop();
        (stack[stack.length - 1]?.node.children ?? roots).push(node);
        stack.push({ indent, node });
    }

    return roots;
}

const BRANCH_HEADING = /^(?:executive|legislative|judicia(?:l|ry))\s+branch$/i;

/**
 * A directory document laid out as branches of the association. Two branch
 * headings, so a document that merely lists "Executive Branch" once among
 * other things is not mistaken for one.
 */
export function isPositionsDocument(document: DirectoryDocument): boolean {
    if (!isDirectoryDocument(document)) return false;
    const branches = parseOutline(document.content).filter((node) =>
        BRANCH_HEADING.test(node.text),
    );
    return branches.length >= 2;
}

const OUTLINE_ROLE_WORD =
    /\b(?:senators?|president|vice|chair|co-chair|justices?|chief|committees?|councils?|class|branch|school|caucus|representatives?|secretary|treasurer|director|members?|board|programming|executive|legislative|judiciary|senate|officers?|elections)\b/i;

function isOutlineName(text: string): boolean {
    text = outlinePersonName(text);
    if (isEmptySeat(text)) return true;
    if (OUTLINE_ROLE_WORD.test(text)) return false;
    // A roster can put a preferred or alternate given name in parentheses.
    const tokens = text.replace(/\((\p{Lu}[\p{L}\p{M}'’.-]*)\)/gu, "$1").split(/\s+/);
    if (tokens.length < 2 || tokens.length > 4) return false;
    return tokens.every((token) => /^\p{Lu}[\p{L}\p{M}'’.-]*$/u.test(token));
}

/** Roster holders may include an explicit address after their name. */
function outlinePersonName(text: string): string {
    // Take the name before the address annotation, including when an editor
    // leaves stray text after its closing parenthesis.
    const annotated = /^(.+?)\s*\([^)]*@[^)]*\)/.exec(text);
    if (annotated) return annotated[1]!.trim();
    return text.replace(EMAIL_RE, "").replace(/\s+/g, " ").trim();
}

/**
 * Whether an item is a person rather than a heading over people. "Cultural
 * Identity" and "Student Athlete" are shaped like names, and what gives them
 * away is that a name sits underneath them.
 */
function isOutlinePerson(node: OutlineNode): boolean {
    return isOutlineName(node.text) && !node.children.some((child) => isOutlineName(child.text));
}

function outlineText(nodes: OutlineNode[]): string[] {
    return nodes.flatMap((node) => [node.text, ...outlineText(node.children)]);
}

/**
 * The seat a person holds, from the headings above them. `position` is the
 * full office kept on their record; `path` and `title` are how the page lists
 * it, where the headings already say what the long name would repeat.
 */
type OutlineSeat = {
    position: string;
    group: DirectoryGroup;
    subgroup: string | null;
    path: string[];
    title: string | null;
};

function schoolHeading(heading: string): string {
    return /senators$/i.test(heading) ? heading : `${heading} Senators`;
}

function outlineSeat(context: string[]): OutlineSeat {
    const branch = context[0] ?? "";
    const headings = context.slice(1);
    const nearest = headings[headings.length - 1] ?? "";
    const outer = headings.slice(0, -1);
    const singular = nearest.replace(/\b(Senator|Justice|Representative|Member)s\b/i, "$1");

    if (/^executive/i.test(branch)) {
        if (outer.some((heading) => /programming council/i.test(heading))) {
            const year = classSubgroup(nearest);
            return {
                position: year ? `${year} Programming Council` : "Programming Council",
                group: "executive",
                subgroup: null,
                path: headings,
                title: null,
            };
        }
        return { position: nearest, group: "executive", subgroup: null, path: outer, title: nearest };
    }
    if (/^judicia/i.test(branch)) {
        if (headings.some(heading => /student elections/i.test(heading))) {
            return {
                position: /student elections/i.test(nearest) ? "Committee on Student Elections" : `${nearest} of the Committee on Student Elections`,
                group: "cse",
                subgroup: null,
                path: [],
                title: /student elections/i.test(nearest) ? null : nearest,
            };
        }
        return { position: "Justice", group: "judiciary", subgroup: null, path: [], title: "Justice" };
    }
    if (/^legislative/i.test(branch)) {
        const year = classSubgroup(nearest);
        if (year) {
            return { position: `${year} Senator`, group: "senate", subgroup: year, path: [nearest], title: null };
        }
        if (/krieger|arts and sciences|\bksas\b/i.test(nearest)) {
            return {
                position: "KSAS Senator",
                group: "senate",
                subgroup: "KSAS",
                path: [schoolHeading(nearest)],
                title: null,
            };
        }
        if (/whiting|engineering|\bwse\b/i.test(nearest)) {
            return {
                position: "WSE Senator",
                group: "senate",
                subgroup: "WSE",
                path: [schoolHeading(nearest)],
                title: null,
            };
        }
        if (outer.some((heading) => /caucus/i.test(heading))) {
            return {
                position: /caucus/i.test(nearest) ? `${nearest} Senator` : `${nearest} Caucus Senator`,
                group: "senate",
                subgroup: "Caucus",
                path: outer,
                title: nearest,
            };
        }
        if (outer.some((heading) => /representative|\brso\b|registered student organi[sz]ation/i.test(heading))) {
            return { position: `${nearest} Senator`, group: "senate", subgroup: "RSO", path: outer, title: nearest };
        }
        return outer.length > 0
            ? { position: singular, group: "senate", subgroup: null, path: outer, title: nearest }
            : { position: singular, group: "senate", subgroup: null, path: [nearest], title: null };
    }
    return { position: singular, group: "other", subgroup: null, path: outer, title: nearest };
}

const CLASS_PRESIDENT = /^(?:senior|junior|sophomore|freshman|first-?year)\s+class\s+president$/i;

/** "No committees", "Committees: None", and the "." left in an empty slot. */
const OUTLINE_NOTHING =
    /^(?:[.…\s]*|no\s+(?:committees?|councils?)|(?:committees?|councils?)\s*:\s*none)$/i;

const OUTLINE_SEAT_ROLE = /^(co-?chair|vice[- ]?chair|chair|member)\s+of\s+(?:the\s+)?(.+)$/i;

/** "Commitee on Student Services", "Finance Committee" -> the bylaws' name. */
function committeeName(text: string): string {
    const name = text
        .replace(/\bcommit+e+\s+(?:ofon|on|of)\s+/i, "")
        .replace(/\s*\bcommit+e+\b\s*/i, " ")
        .replace(/\s+/g, " ")
        .trim();
    const known = Object.values(COMMITTEE_CODES).find(
        (committee) => nameKey(committee) === nameKey(name),
    );
    return known ?? name;
}

function seatRoleLabel(role: string): string {
    if (/^co/i.test(role)) return "Co-Chair";
    if (/^vice/i.test(role)) return "Vice Chair";
    return "Chair";
}

/**
 * The roll and every office, read from a positions document alone.
 *
 * What sits under a holder is what else they hold: "Chief Justice" replaces
 * the Justice seat it refines, "Chair" under the elections committee is that
 * committee's chair, "Member of Committee on X" is a committee, and anything
 * else ("Vice President of the Senate") is an office as written.
 */
function readPositionsDocument(document: DirectoryDocument): Map<string, MutableMember> {
    const current = new Map<string, MutableMember>();
    const seatPositions = new Map<DirectorySeat, string>();
    let order = 0;

    const visit = (nodes: OutlineNode[], context: string[]) => {
        for (const node of nodes) {
            if (!isOutlinePerson(node)) {
                visit(node.children, [...context, node.text]);
                continue;
            }

            const seat = outlineSeat(context);
            const source = citationFrom(document, `${context.slice(1).join(", ")}: ${node.text}`);
            let seatPosition = seat.position;
            let title = seat.title;
            const offices: string[] = [];
            const listed: string[] = [];
            const committees: string[] = [];

            for (const detail of isEmptySeat(node.text) ? [] : outlineText(node.children)) {
                if (OUTLINE_NOTHING.test(detail)) continue;

                if (seat.group === "judiciary" && /^chief justice$/i.test(detail)) {
                    seatPosition = "Chief Justice";
                    title = "Chief Justice";
                    continue;
                }
                if (seat.group === "cse" && !/\bof\b/i.test(detail)) {
                    seatPosition = `${detail} of the Committee on Student Elections`;
                    title = detail;
                    continue;
                }
                // A class president is one of that class's senators, and the
                // page lists them as such rather than as two separate seats.
                if (seat.subgroup && classSubgroup(seat.subgroup) && CLASS_PRESIDENT.test(detail)) {
                    offices.push(detail);
                    title = `${detail} (Senator)`;
                    continue;
                }

                const role = OUTLINE_SEAT_ROLE.exec(detail);
                if (role && /programming council/i.test(role[2]!)) {
                    const year = classSubgroup(
                        role[2]!.replace(/\b(Senior|Junior|Sophomore|Freshman)\s+(?!Class\b)/i, "$1 Class "),
                    );
                    const council = year ? `${year} Programming Council` : "Programming Council";
                    offices.push(council);
                    listed.push(council);
                    continue;
                }
                if (role && /commit+e+/i.test(role[2]!)) {
                    const committee = committeeName(role[2]!);
                    if (!committees.includes(committee)) committees.push(committee);
                    if (!/^member$/i.test(role[1]!)) {
                        const office = `${seatRoleLabel(role[1]!)} of the Committee on ${committee}`;
                        offices.push(office);
                        listed.push(office);
                    }
                    continue;
                }

                offices.push(detail);
                listed.push(detail);
            }

            const name = outlinePersonName(node.text);
            const key = isEmptySeat(name) ? `empty-seat-${order}` : nameKey(name);
            const member =
                current.get(key) ?? blankMember({
                    name: isEmptySeat(name) ? "Empty Seat" : name,
                    email: null,
                    group: seat.group,
                });
            current.set(key, member);
            const email = extractEmails(node.text)[0];
            if (email && !member.email && !isEmptySeat(name)) {
                member.email = email;
                member.emailSource = citationFrom(document, node.text);
            }

            member.subgroup = member.subgroup ?? seat.subgroup;
            for (const office of [seatPosition, ...offices]) {
                if (office) addPosition(member, office, source, seat.group);
            }
            for (const committee of committees) {
                if (!member.committees.includes(committee)) member.committees.push(committee);
            }
            if (committees.length > 0) member.committeeSource = source;

            const placed: DirectorySeat = {
                group: seat.group,
                path: seat.path,
                title,
                offices: listed,
                committees,
                order: order++,
            };
            member.seats.push(placed);
            seatPositions.set(placed, seatPosition);
        }
    };

    visit(parseOutline(document.content), []);

    // "Member of Junior Class Programming Council" under the Chair of
    // Programming is said again by her row in that council.
    for (const member of current.values()) {
        for (const seat of member.seats) {
            const elsewhere = member.seats
                .filter((other) => other !== seat)
                .map((other) => nameKey(seatPositions.get(other) ?? ""));
            seat.offices = seat.offices.filter((office) => !elsewhere.includes(nameKey(office)));
        }
    }

    return current;
}

/**
 * Addresses for people already on the roll. Nobody is added: a name only an
 * email list carries is not a member when a positions document says who is.
 */
function attachListedEmails(
    current: Map<string, MutableMember>,
    emailDocs: DirectoryDocument[],
): void {
    for (const document of emailDocs) {
        for (const person of parseEmailList(document.content)) {
            if (!person.email) continue;
            const member = findCurrentMember(current, person);
            if (!member || member.email || isEmptySeat(member.name)) continue;
            member.email = person.email;
            member.emailSource = citationFrom(document, `${person.name} ${person.email}`);
        }
    }
}

/** Remaining addresses, then the published, ordered roll. */
function publishDirectory(
    current: Map<string, MutableMember>,
    emailDocs: DirectoryDocument[],
    sources: DirectoryDocument[],
): { members: DirectoryMember[]; sources: DirectorySource[] } {
    assignLeftoverEmails(
        [...current.values()],
        emailDocs.flatMap((document) => extractEmails(firstSheetText(document.content))),
    );
    for (const member of current.values()) {
        if (member.email && !member.emailSource && emailDocs[0]) {
            member.emailSource = citationFrom(
                emailDocs[0],
                `${member.name} ${member.email}`,
            );
        }
    }

    return {
        members: [...current.values()].map(publishedMember).sort((a, b) => {
            const group = groupRank(a.group) - groupRank(b.group);
            if (group !== 0) return group;
            const sub =
                subgroupRank(a.group, a.subgroup ?? null) -
                subgroupRank(b.group, b.subgroup ?? null);
            if (sub !== 0) return sub;
            const seat = seatRank(a.positions) - seatRank(b.positions);
            if (seat !== 0) return seat;
            return compareNamesBySurname(a.name, b.name);
        }),
        sources: sources
            .filter((document, index, all) => all.findIndex((other) => other.id === document.id) === index)
            .map((document) => ({ id: document.id, title: document.title })),
    };
}

/**
 * Current-session contact roll, with offices from recent minutes first and
 * the roster only as a chipped fallback for people still on the list -- or,
 * where the session has one, from the positions document and nothing else.
 */
export function buildSessionDirectory(documents: DirectoryDocument[]): {
    members: DirectoryMember[];
    sources: DirectorySource[];
} {
    const positionsDoc = documents
        .filter(isPositionsDocument)
        .sort((a, b) => modifiedAt(b) - modifiedAt(a))[0];

    const directoryDocs = documents.filter(
        (document) => isDirectoryDocument(document) && document.id !== positionsDoc?.id,
    );
    const emailDocs = directoryDocs.filter((document) => {
        const title = document.title.toLowerCase();
        if (/roster/.test(title)) return false;
        return (
            /email list|contact list/.test(title) ||
            extractEmails(firstSheetText(document.content)).length > 0
        );
    });

    if (positionsDoc) {
        const current = readPositionsDocument(positionsDoc);
        attachListedEmails(current, emailDocs);
        return publishDirectory(current, emailDocs, [positionsDoc, ...emailDocs]);
    }

    const rosterDocs = directoryDocs.filter((document) => {
        const title = document.title.toLowerCase();
        return /roster/.test(title) || /^name,/im.test(firstSheetText(document.content));
    });

    const current = new Map<string, MutableMember>();

    for (const document of emailDocs) {
        for (const person of parseEmailList(document.content)) {
            upsertMember(current, {
                name: person.name,
                email: person.email,
                group: person.group,
                forceGroup: person.group === "staff",
            });
            const member = current.get(nameKey(person.name));
            if (member?.email && !member.emailSource) {
                member.emailSource = citationFrom(
                    document,
                    `${person.name} ${person.email}`,
                );
            }
        }
    }

    // The attendance sheet, which is the only document that says what seat
    // each member holds. It runs before the officer block so that a senator
    // named in both is one person, and before the roster so that a stale
    // roster row cannot claim a seat the sheet has already filled.
    const attendanceDocs = documents
        .filter(isAttendanceSheet)
        .sort((a, b) => modifiedAt(b) - modifiedAt(a))
        .slice(0, 1);

    for (const document of attendanceDocs) {
        for (const seated of parseAttendanceSheet(document.content)) {
            const source = citationFrom(document, seated.evidence);
            const match = findCurrentMember(current, { name: seated.name });
            const member =
                match ??
                blankMember({ name: seated.name, email: null, group: seated.group });

            if (!match) current.set(nameKey(member.name), member);

            preferStructuredName(member, seated.name);
            member.subgroup = seated.subgroup ?? member.subgroup;
            addPosition(member, seated.position, source, seated.group);

            for (const committee of seated.committees) {
                if (!member.committees.includes(committee)) {
                    member.committees.push(committee);
                }
            }
            if (seated.committees.length > 0) member.committeeSource = source;
        }
    }

    const officerDocs = documents
        .filter(isOfficerMinutes)
        .sort((a, b) => modifiedAt(b) - modifiedAt(a));
    const officeTaken = new Set<string>();

    for (const document of officerDocs) {
        for (const row of extractOfficerAssignments(document.content)) {
            const officeKey = nameKey(row.office);
            if (officeTaken.has(officeKey)) continue;
            officeTaken.add(officeKey);

            const source = citationFrom(document, row.quote);
            const match = findCurrentMember(current, { name: row.name });
            const member =
                match ??
                blankMember({
                    name: row.name,
                    email: null,
                    group: officerGroup(row.office),
                    authoritative: true,
                });

            if (!match) current.set(nameKey(member.name), member);

            if (row.name.trim().length > member.name.length) {
                member.name = row.name.trim();
            }
            dropSupersededOffices(member, attendanceDocs[0]?.id ?? null);
            addPosition(member, row.office, source, officerGroup(row.office));
            member.authoritative = true;
        }
    }

    for (const document of rosterDocs) {
        for (const person of parseRosterCsv(document.content)) {
            const member = findCurrentMember(current, person);
            if (!member) continue;

            preferStructuredName(member, person.name);

            for (const position of person.positions) {
                if (member.authoritative && (isSenateSeat(position) || isExecOffice(position))) {
                    continue;
                }
                addPosition(
                    member,
                    position,
                    citationFrom(document, rosterEvidence({ ...person, positions: [position] })),
                    person.group,
                );
            }
        }
    }

    return publishDirectory(current, emailDocs, [
        ...emailDocs,
        ...attendanceDocs,
        ...rosterDocs,
        ...officerDocs.filter((document) => extractOfficerAssignments(document.content).length > 0),
    ]);
}

/**
 * Write emails and roster offices onto affiliates so other pages can use them.
 * The contact page itself re-reads the source documents.
 *
 * Each session is a term. A person who was RSO senator as a sophomore, left,
 * and sat as a KSAS senator as a senior gets two rows with different start
 * dates — and can hold Parliamentarian in both terms with a gap between.
 * Past sessions are recorded with both ends of the term filled in, and never
 * close a seat the current session still lists.
 */
export async function recordDirectory(
    session: number = SESSION_NUMBER,
): Promise<{ members: number; emails: number; offices: number }> {
    const documents = await prisma.document.findMany({
        where: { sessionNumber: session },
        select: {
            id: true,
            title: true,
            content: true,
            kind: true,
            folderPath: true,
            driveModifiedTime: true,
        },
    });

    const members = buildSessionDirectory(documents).members.filter((member) => !isEmptySeat(member.name));
    const isCurrent = session === SESSION_NUMBER;
    const termStart = sessionStartDate(session);
    const termEnd = isCurrent ? null : sessionEndDate(session);

    const affiliateIds = await resolveAffiliates(
        members.map((member) => ({
            name: member.name,
            evidence: member.positions.join(", ") || member.email || member.name,
        })),
        { isCurrentSession: isCurrent, asOf: isCurrent ? undefined : termStart },
    );

    let emails = 0;
    let offices = 0;
    const keep: { affiliateId: string; categoryId: string }[] = [];

    // Read stable lookups once rather than once per member and seat.
    const [categories, affiliates, relationships] = await Promise.all([
        prisma.hopkinsCategory.findMany({ where: { type: "position" }, select: { id: true, name: true } }),
        prisma.hopkinsAffiliate.findMany({ select: { id: true, email: true } }),
        prisma.hopkinsRelationship.findMany({
            where: { hopkinsAffiliateId: { in: affiliateIds.filter((id): id is string => id !== null) }, OR: [{ endedAt: null }, { startedAt: termStart }] },
            select: { id: true, hopkinsAffiliateId: true, hopkinsCategoryId: true, startedAt: true, endedAt: true },
        }),
    ]);
    const categoryByName = new Map(categories.map(category => [category.name, category]));
    const emailById = new Map(affiliates.map(affiliate => [affiliate.id, affiliate.email]));
    const idByEmail = new Map(affiliates.filter(affiliate => affiliate.email).map(affiliate => [affiliate.email!, affiliate.id]));
    const relationshipKey = (affiliateId: string, categoryId: string) => `${affiliateId}:${categoryId}`;
    const openBySeat = new Map(relationships.filter(row => row.endedAt === null).map(row => [relationshipKey(row.hopkinsAffiliateId, row.hopkinsCategoryId), row]));
    const termBySeat = new Map(relationships.filter(row => row.startedAt?.getTime() === termStart.getTime()).map(row => [relationshipKey(row.hopkinsAffiliateId, row.hopkinsCategoryId), row]));

    // Offices whose listed holder could not be tied to one person. Their open
    // seats are left as recorded below rather than ended on a failed match.
    const unmatchedOffices = new Set<string>();
    let unmatched = 0;

    for (const [index, member] of members.entries()) {
        // resolveAffiliates answers null for a name it cannot tie to one
        // person (a bare first name with several candidates, a title, a
        // non-person). There is no one to give the email or seat to.
        const affiliateId = affiliateIds[index];
        if (!affiliateId) {
            unmatched += 1;
            for (const office of member.positions) unmatchedOffices.add(office);
            continue;
        }

        if (member.email && isCurrent) {
            const owner = idByEmail.get(member.email);
            if (!owner || owner === affiliateId) {
                if (emailById.get(affiliateId) !== member.email) {
                    const priorEmail = emailById.get(affiliateId);
                    await prisma.hopkinsAffiliate.update({ where: { id: affiliateId }, data: { email: member.email } });
                    if (priorEmail) idByEmail.delete(priorEmail);
                    emailById.set(affiliateId, member.email);
                    idByEmail.set(member.email, affiliateId);
                }
                emails += 1;
            }
        }

        for (const office of member.positions) {
            const category = categoryByName.get(office) ?? await prisma.hopkinsCategory.upsert({
                where: { type_name: { type: "position", name: office } },
                create: { type: "position", name: office },
                update: {},
                select: { id: true },
            });
            categoryByName.set(office, { ...category, name: office });

            if (isCurrent) {
                const open = openBySeat.get(relationshipKey(affiliateId, category.id)) ?? await prisma.hopkinsRelationship.findFirst({
                    where: { hopkinsAffiliateId: affiliateId, hopkinsCategoryId: category.id, endedAt: null },
                    select: { id: true },
                });

                if (!open) {
                    const sameTerm = termBySeat.get(relationshipKey(affiliateId, category.id)) ?? await prisma.hopkinsRelationship.findFirst({
                        where: { hopkinsAffiliateId: affiliateId, hopkinsCategoryId: category.id, startedAt: termStart },
                        select: { id: true },
                    });

                    if (sameTerm) {
                        await prisma.hopkinsRelationship.update({
                            where: { id: sameTerm.id },
                            data: { endedAt: null },
                        });
                    } else {
                        await prisma.hopkinsRelationship.create({
                            data: {
                                hopkinsAffiliateId: affiliateId,
                                hopkinsCategoryId: category.id,
                                startedAt: termStart,
                            },
                        });
                    }
                }
            } else {
                const existing = termBySeat.get(relationshipKey(affiliateId, category.id)) ?? await prisma.hopkinsRelationship.findFirst({
                    where: { hopkinsAffiliateId: affiliateId, hopkinsCategoryId: category.id, startedAt: termStart },
                    select: { id: true, endedAt: true },
                });

                if (!existing) {
                    await prisma.hopkinsRelationship.create({
                        data: {
                            hopkinsAffiliateId: affiliateId,
                            hopkinsCategoryId: category.id,
                            startedAt: termStart,
                            endedAt: termEnd,
                        },
                    });
                } else if (existing.endedAt === null) {
                    // Left over from a run that recorded this seat while the
                    // session was current. The term is over now, so its end
                    // is filled in: without this, "asOf" lookups treat the
                    // seat as if it were still open years later.
                    await prisma.hopkinsRelationship.update({
                        where: { id: existing.id },
                        data: { endedAt: termEnd },
                    });
                }
            }

            keep.push({ affiliateId, categoryId: category.id });
            offices += 1;
        }
    }

    if (isCurrent) {
        const open = await prisma.hopkinsRelationship.findMany({
            where: { endedAt: null, hopkinsCategory: { type: "position" } },
            select: { id: true, hopkinsAffiliateId: true, hopkinsCategoryId: true },
        });

        const keepKeys = new Set(keep.map((row) => `${row.affiliateId}:${row.categoryId}`));
        const unsure = new Set(
            [...unmatchedOffices].flatMap((office) => categoryByName.get(office)?.id ?? []),
        );
        const stale = open.filter(
            (row) =>
                !keepKeys.has(`${row.hopkinsAffiliateId}:${row.hopkinsCategoryId}`) &&
                !unsure.has(row.hopkinsCategoryId),
        );
        if (stale.length > 0) {
            await prisma.hopkinsRelationship.updateMany({
                where: { id: { in: stale.map((row) => row.id) } },
                data: { endedAt: new Date() },
            });
        }
    }

    if (unmatched > 0) {
        console.warn(
            `Session ${session} directory: ${unmatched} member(s) not matched to one person; their offices were not recorded`,
        );
    }

    return { members: members.length, emails, offices };
}

/**
 * Record every session's directory, oldest first, so a seat held years ago
 * is still a term and the current slate is the one left open.
 *
 * `pastSessions` narrows which prior sessions are re-recorded; the current
 * session always is. Omit it to re-record every session.
 */
export async function recordAllDirectories(
    options: { pastSessions?: number[] } = {},
): Promise<{
    sessions: number;
    members: number;
    emails: number;
    offices: number;
}> {
    const sessions = await prisma.document.findMany({
        where: { sessionNumber: { not: null } },
        distinct: ["sessionNumber"],
        select: { sessionNumber: true },
    });

    const numbers = sessions
        .map((row) => row.sessionNumber)
        .filter((session): session is number => session !== null)
        .sort((left, right) => left - right);

    let members = 0;
    let emails = 0;
    let offices = 0;

    for (const session of numbers) {
        if (session === SESSION_NUMBER) continue;
        if (options.pastSessions && !options.pastSessions.includes(session)) continue;
        const recorded = await recordDirectory(session);
        members += recorded.members;
        emails += recorded.emails;
        offices += recorded.offices;
    }

    const current = await recordDirectory(SESSION_NUMBER);
    return {
        sessions: numbers.length || 1,
        members: members + current.members,
        emails: emails + current.emails,
        offices: offices + current.offices,
    };
}
