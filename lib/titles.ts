import { acceptedMinuteTitle } from "./minute-title-ai";
/**
 * The name the site shows for a document.
 *
 * Drive filenames are whatever the officer typing that day felt like: leading
 * spaces, SHOUTING, "Exective Meeting #1 Minutes", "MINUTES senate 3",
 * "112th SGA Senate Meeting 7", "2Official SGA Attendance Sheet". Listing
 * those side by side makes a consistent series look like unrelated documents,
 * and makes it hard to see that #13 and #14 are the same kind of thing.
 *
 * So the site shows a tidied name, and keeps the filename. Three rules:
 *
 * 1. Every title is cleaned -- whitespace collapsed, shouting undone, known
 *    acronyms preserved.
 * 2. A document that is one half of a meeting is rewritten into one house
 *    style, "Senate General Body Meeting #3 — Minutes (09/08/26)", so a
 *    session's meetings sort and read as a series.
 * 3. A document that is a whole session of meetings typed into one file gets
 *    the same name stamped with the session instead of a date, "Civic
 *    Engagement Committee Meeting Minutes (114th Session)", so a committee
 *    that keeps its minutes that way is not filed differently from one that
 *    keeps a file per meeting.
 * 4. A document the SGA keeps one of per session -- the constitution, the
 *    bylaws, the attendance sheet -- is named for what it is and stamped with
 *    the session, so the copies line up next to each other.
 *
 * Renaming is never allowed to lose information. The original filename is
 * stored alongside and shown on hover, and a canonical name that would collide
 * with another document's is abandoned in favour of the cleaned original --
 * see `standardTitles`.
 */

import { toPlainText } from "./markdown";
import { formatDateNumeric } from "@/lib/dates";
import { DOCUMENT_CORRECTIONS } from "@/config/document-corrections";
import { meetingHeaderDate } from "@/lib/identity";
import { isCommitteeRecordsFolder, isSecondaryKind } from "@/lib/kinds";
import { committeeAcronym, committeeFrom, documentMeetingRole, isExternalMeeting, meetingFor, meetingLog, meetingNumber, yearlessDate, type MeetingRole } from "@/lib/meetings";
import { sessionOrdinal } from "@/config/session";

/**
 * Strings that are not words and must not be title-cased. Lowercase form
 * mapped to the way the SGA writes them.
 */
const ACRONYMS = new Map(
    [
        "SGA", "JHU", "GBM", "RSO", "KSAS", "WSE", "CE", "IA", "SS", "AA",
        "HSS", "CSO", "PC", "FC", "SBP", "CSC", "BSC", "MSE", "TBD", "AV",
        "SHWB", "Q&A", "II", "III", "IV",
        // Four letters, so without this a shouted "CSAC" is read as a word
        // and comes back "Csac".
        "CSAC",
        // Center for Health Education and Wellness. Four letters, so a shouted
        // "CHEW Meeting" was being read as a word and coming back "Chew".
        "CHEW",
        // Student groups and events the SGA funds, which reach the archive
        // only through the bills that fund them: "JHUMA Funding Bill Fall
        // 2026" is the Muslim Association, not somebody called Jhuma.
        "JHUMA", "SARU", "ABSA", "MELA", "PRDC",
        // Maryland Coalition Against Sexual Assault, which the SGA joins by
        // bill. Listed for the titles that use the acronym without spelling
        // it out; see `spelledOutAcronyms` for the ones that do.
        "MCASA",
    ].map((word) => [word.toLowerCase(), word]),
);

/** Words that stay lowercase inside a title. */
const MINOR_WORDS = new Set([
    "a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or",
    "the", "to", "with", "vs", "v",
]);

/** Committee folder names, as the SGA would write them in prose. */
const COMMITTEE_NAMES: Record<string, string> = {
    "internal affairs": "Internal Affairs",
    "civic engagement": "Civic Engagement",
    "academic affairs": "Academic Affairs",
    "student services": "Student Services",
    "health safety and sustainability": "Health, Safety and Sustainability",
    finance: "Finance",
    programming: "Programming",
};

/**
 * A word that is shouting rather than an acronym.
 *
 * Length is the discriminator, and four is the threshold because every SGA
 * acronym a title actually uses is three letters or fewer, or is listed in
 * ACRONYMS. "MINUTES" is shouting; "GBM" and "KSAS" are not.
 *
 * Measured over each run of letters rather than the word as a whole, because
 * the SGA hyphenates its acronyms together: "SGA-FC" and "SGA-R-1718.08" are
 * short acronyms stuck end to end, and counting their letters in one lump
 * makes them long enough to look like shouting and come back as "Sga-fc".
 */
function isShouting(word: string, spelledOut: ReadonlySet<string> = new Set()): boolean {
    const runs = word.match(/[A-Za-z]+/g) ?? [];
    return runs.some((run) => {
        if (ACRONYMS.has(run.toLowerCase()) || spelledOut.has(run)) return false;
        if (run !== run.toUpperCase()) return false;
        // "OF" and "THE" are shouting even at three letters; "SGA" is not,
        // because it is listed above. Without this, a fully shouted PDF
        // title comes back as "Opinion OF THE Judiciary".
        if (MINOR_WORDS.has(run.toLowerCase())) return true;
        return run.length >= 4;
    });
}

/**
 * The acronyms a title spells out for itself.
 *
 * "Maryland Coalition Against Sexual Assault (MCASA) Membership Bill" names
 * the coalition and then its acronym. MCASA is five letters, so by length
 * alone it is shouting and came back "(Mcasa)" -- and no list kept here can
 * know every outside organisation a bill will fund or join. The title itself
 * says: an all-caps run whose letters are the initials of the words right
 * before it, or right after it, is the acronym of those words. Minor words
 * may be skipped ("Center for Health Education and Wellness (CHEW)") or
 * counted ("Office of Outreach (OO)"). Every use of an acronym in the title
 * is kept once it is spelled out anywhere in it.
 *
 * A shouted word is not mistaken for one: "AGENDA" would need the six words
 * beside it to start A, G, E, N, D, A. And the spelled-out words have to be
 * written in ordinary case, because in a fully shouted title "MOTION TO
 * TABLE OVERSIGHT" the "TO" does start the two words after it.
 */
function spelledOutAcronyms(words: string[]): Set<string> {
    const initials = words.map((word) => word.replace(/[^A-Za-z]/g, ""));

    // Whether `letters` are the initials of the words read from `index` in
    // steps of `step` (-1 backwards, +1 forwards), skipping minor words at
    // will. Backtracks, because "and" can either start a letter or be skipped.
    const spells = (letters: string, index: number, step: 1 | -1): boolean => {
        if (!letters) return true;
        const word = initials[index];
        if (word === undefined) return false;
        if (!word) return spells(letters, index + step, step);
        const next = step === -1 ? letters.slice(0, -1) : letters.slice(1);
        const wanted = step === -1 ? letters[letters.length - 1] : letters[0];
        if (word[0]!.toUpperCase() === wanted && word !== word.toUpperCase()
            && spells(next, index + step, step)) return true;
        return MINOR_WORDS.has(word.toLowerCase()) && spells(letters, index + step, step);
    };

    const found = new Set<string>();
    words.forEach((word, index) => {
        for (const run of word.match(/[A-Za-z]+/g) ?? []) {
            if (run.length < 2 || run !== run.toUpperCase()) continue;
            // "OF" and "THE" stay shouting; see `isShouting`.
            if (MINOR_WORDS.has(run.toLowerCase())) continue;
            if (spells(run, index - 1, -1) || spells(run, index + 1, 1)) found.add(run);
        }
    });
    return found;
}

function capitaliseWord(word: string, isFirst: boolean): string {
    const bare = word.replace(/[^A-Za-z&]/g, "").toLowerCase();

    const acronym = ACRONYMS.get(bare);
    if (acronym) return word.replace(/[A-Za-z&]+/, acronym);

    if (!isFirst && MINOR_WORDS.has(bare)) return word.toLowerCase();

    // The first *letter*, not the first character: "[TEMPLATE]" leads with a
    // bracket, and capitalising that leaves "[template]".
    return word.toLowerCase().replace(/[a-z]/, (letter) => letter.toUpperCase());
}

/**
 * Tidy a filename into something readable, without changing what it says.
 *
 * Re-casing is done per word, and only to words that are shouting. Titles here
 * are routinely half-shouted ("MINUTES of Senate GBM #14"), and a whole-title
 * rule would either miss those or flatten the author's correct capitalisation
 * in "JHU SGA Bylaws 2025-2026".
 */
export function cleanTitle(raw: string): string {
    const collapsed = raw
        .replace(/\.(docx?|pdf|txt|md)$/i, "")
        .replace(/_/g, " ")
        .replace(/\s+/g, " ")
        .replace(/\s+([,.;:])/g, "$1")
        .trim();

    if (!collapsed) return "";

    const words = collapsed.split(" ");
    const spelledOut = spelledOutAcronyms(words);
    return words
        .map((word, index) =>
            isShouting(word, spelledOut) ? capitaliseWord(word, index === 0) : word,
        )
        .join(" ");
}

function titleCase(value: string): string {
    return value
        .split(" ")
        .map((word, index) => capitaliseWord(word, index === 0))
        .join(" ");
}

/** The body a meeting key names, as the site writes it. */
function bodyLabel(body: string): string | null {
    if (body.startsWith("committee:")) {
        const name = body.slice("committee:".length).replace(/^committee on\s+|\s+committee$/gi, '');
        return `${COMMITTEE_NAMES[name] ?? titleCase(name)} Committee Meeting`;
    }
    if (body.startsWith("caucus:")) {
        const name = titleCase(body.slice("caucus:".length));
        return `${/\bcaucus$/i.test(name) ? name : `${name} Caucus`} Meeting`;
    }

    switch (body) {
        case "senate":
            return "Senate General Body Meeting";
        case "executive":
            return "Executive Board Meeting";
        case "executive:summer":
            return "Summer Executive Board Meeting";
        case "judicial":
            return "Judiciary Meeting";
        default:
            return null;
    }
}

/** "2026-09-06" -> "09/06/26". */
function shortIsoDate(iso: string): string | null {
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!parts) return null;
    return `${parts[2]}/${parts[3]}/${parts[1].slice(2)}`;
}

/** "113:senate:13" -> { label: "Senate General Body Meeting", ordinal: "13" }. */
function meetingParts(
    key: string,
): { label: string; number: string | null; date: string | null } | null {
    // The body may itself contain a colon ("committee:internal affairs",
    // "executive:summer"), so the session is everything before the first colon
    // and the ordinal is everything after the last.
    const firstColon = key.indexOf(":");
    const lastColon = key.lastIndexOf(":");
    if (firstColon === -1 || lastColon <= firstColon) return null;

    const body = key.slice(firstColon + 1, lastColon);
    const ordinal = key.slice(lastColon + 1);
    if (!body || !ordinal) return null;

    const label = bodyLabel(body);
    if (!label) return null;

    // A meeting keyed by date was dated by whoever named the file, which beats
    // anything inferred; one keyed by number has to fall back to Drive.
    const date = shortIsoDate(ordinal);
    return date
        ? { label, number: null, date }
        : { label, number: ordinal, date: null };
}

const ROLE_SUFFIX: Record<MeetingRole | 'combined', string> = {
    agenda: "Agenda",
    minutes: "Minutes",
    combined: "Agenda and Minutes",
};

export type TitleInput = {
    aiNormalizedTitle?: string;
    aiTitleSourceHash?: string;
    meetingRole?: string;
    /** "114:executive:11". Two records of one meeting may share its name; see `standardTitles`. */
    meetingKey?: string;
    datedAt?: Date | null;
    driveFileId?: string;
    id: string;
    title: string;
    folderPath: string;
    sessionNumber: number | null;
    /**
     * The document's kind, where the caller knows it. Only read to rule a
     * secondary source out; see the guard in `canonicalTitle`.
     */
    kind?: string;
    /**
     * When Drive says the file was made. Used as the meeting's date when the
     * filename carries none, which is most of them: the SGA writes the agenda
     * the day of or a day or two before, and the minutes into the same file
     * the evening it meets. Checked against the dates the documents state in
     * their own headers before being relied on here.
     */
    driveCreatedTime?: Date | null;
    /**
     * The exported text. Only a document's own contents can say that it holds
     * a whole session of meetings rather than one; see `logTitle`.
     */
    content?: string;
};

/**
 * When each meeting met, for meetings whose filenames do not say.
 *
 * One date per meeting rather than per document, because the two halves are
 * written on different days: the agenda is drafted a day or two ahead, and the
 * minutes are typed in the room. Dating each by its own file would put the
 * agenda and the minutes of one meeting on two different dates, which is
 * exactly the sort of thing a reader reads as two meetings.
 *
 * A date printed in either half's header beats Drive, whose createdTime is
 * the day somebody copied the template -- GBM #4's agenda and minutes were
 * both made in April for a meeting held in September. Among printed dates and
 * among Drive dates alike, the minutes win, being the half written while the
 * meeting was happening.
 */
function meetingDates(documents: TitleInput[]): Map<string, Date | null> {
    const seen = new Map<
        string,
        { minutes: Date | null; agenda: Date | null; minutesDrive: Date | null; earliest: Date | null }
    >();

    // A day Drive says several different meetings of one body were made on is
    // the day somebody uploaded the semester, not any one meeting's date: "AA
    // sp26 minutes 1" through "4" were all created on 25 February 2026.
    const madeOn = new Map<string, Set<string>>();
    const uploadDay = (key: string, created: Date) =>
        `${key.slice(0, key.lastIndexOf(":"))}|${created.toISOString().slice(0, 10)}`;
    for (const document of documents) {
        const key = meetingFor(document).key;
        if (!key || !document.driveCreatedTime) continue;
        const day = uploadDay(key, document.driveCreatedTime);
        madeOn.set(day, (madeOn.get(day) ?? new Set()).add(key));
    }

    for (const document of documents) {
        const meeting = meetingFor(document);
        if (!meeting.key) continue;

        const stated = meetingHeaderDate(document.content);
        const created = document.driveCreatedTime &&
            madeOn.get(uploadDay(meeting.key, document.driveCreatedTime))!.size === 1
            ? document.driveCreatedTime
            : null;

        const entry = seen.get(meeting.key) ?? {
            minutes: null,
            agenda: null,
            minutesDrive: null,
            earliest: null,
        };

        if (meeting.role === "minutes") {
            if (stated && (!entry.minutes || stated < entry.minutes)) entry.minutes = stated;
            if (created && (!entry.minutesDrive || created < entry.minutesDrive)) {
                entry.minutesDrive = created;
            }
        }
        if (meeting.role === "agenda" && stated && (!entry.agenda || stated < entry.agenda)) {
            entry.agenda = stated;
        }
        if (created && (!entry.earliest || created < entry.earliest)) entry.earliest = created;
        seen.set(meeting.key, entry);
    }

    const dates = new Map<string, Date | null>();
    for (const [key, entry] of seen) {
        dates.set(key, entry.minutes ?? entry.agenda ?? entry.minutesDrive ?? entry.earliest);
    }

    return dates;
}

/** The canonical name for a meeting document, or null if it is not one. */
function meetingTitle(input: TitleInput, dates?: Map<string, Date | null>): string | null {
    const meeting = meetingFor(input);
    if (!meeting.key || !meeting.role) return null;

    const parts = meetingParts(meeting.key);
    if (!parts) return null;

    const explicitNumber = /\b(?:meeting|gbm)\s*#\s*(\d{1,3})\b/i.exec(input.title)?.[1];
    const number = explicitNumber ? ` #${Number(explicitNumber)}` : parts.number ? ` #${parts.number}` : "";
    const date =
        formatDateNumeric(input.datedAt) ?? parts.date ??
        formatDateNumeric(dates?.has(meeting.key) ? dates.get(meeting.key) : input.driveCreatedTime);

    return formatMeetingTitle(
        parts.label,
        /\bagenda\s*(?:and|&|\+|\/)\s*minutes\b/i.test(`${input.title}\n${(input.content ?? '').split(/\r?\n/).map(toPlainText).filter(Boolean).slice(0, 10).join('\n')}`)
            ? 'combined' : meeting.role,
        number,
        date,
    );
}

/**
 * One house style for every meeting document.
 *
 * The qualifier is a date for a single meeting and a session for a file that
 * holds a whole year of them, so Internal Affairs' "one file per meeting" and
 * Civic Engagement's "one file for the semester" read as the same kind of
 * thing sitting next to each other.
 */
function formatMeetingTitle(
    label: string,
    role: MeetingRole | 'combined',
    number: string,
    qualifier: string | null,
): string {
    return `${label}${number} — ${ROLE_SUFFIX[role]}${qualifier ? ` (${qualifier})` : ""}`;
}

/** Old imports often have neither the modern folder layout nor a session key.
 * Read their own heading for display only; do not invent meeting identities.
 */
function historicalMeetingTitle(input: TitleInput): string | null {
    if (!input.kind?.startsWith('minutes.')) return null;
    const title = cleanTitle(input.title);
    if (/\b(?:retreat|dinner|roundtable|template|with|w\/|w_|deans?|provost|advisor|adviser|cabinet|coalition)\b/i.test(input.title) || isExternalMeeting(input.title)) return null;
    const heading = (input.content ?? '').split(/\r?\n/).map(toPlainText).filter(Boolean).slice(0, 10);
    const headingText = heading.join('\n');
    const combined = /\bagenda\s*(?:and|&|\+|\/)\s*minutes\b/i.test(`${title}\n${headingText}`);
    const role = documentMeetingRole({ kind: input.kind, title: `${title}\n${headingText}`, folderPath: input.folderPath, content: input.content }) || input.meetingRole;
    if (!combined && role !== 'agenda' && role !== 'minutes') return null;
    let label: string | null = null;
    if (input.kind === 'minutes.committee') {
        const names = heading.map(line => line
            .replace(/^SGA\s+/i, '').replace(/\s+(?:19|20)\d{2}(?:\s*[-–]\s*\d{2,4})?\s*$/, '')
            .replace(/\s+Meeting(?:\s+(?:Agenda|Minutes))?\s*$/i, ''));
        const explicit = names.map(line => /^(?:Committee on ([A-Za-z&, -]{3,70})|([A-Za-z&, -]{3,70}) Committee)$/i.exec(line)).find(Boolean);
        let committee = explicit ? (explicit[1] ?? explicit[2]).trim() : committeeFrom(input.folderPath);
        if (!committee) {
            // Exact historical folder names, not arbitrary personal subfolders.
            const known = ['academic affairs', 'civic engagement', 'constitution and bylaws', 'finance', 'health and safety', 'health safety and sustainability', 'student organizations', 'student services', 'sustainability and development'];
            committee = input.folderPath.split('/').map(part => part.toLowerCase().replace(/[_&,]+/g, ' ').replace(/\s+/g, ' ').trim())
                .map(part => part === 'health safety' ? 'health and safety' : part === 'student orgs' || part === 'student organziations' ? 'student organizations' : part)
                .find(part => known.includes(part)) ?? null;
        }
        if (committee) label = bodyLabel(`committee:${committee.toLowerCase().replace(/^committee on\s+|\s+committee$/gi, '')}`);
    } else if (input.kind === 'minutes.class_council') {
        const evidence = `${headingText}\n${title}`;
        const cohort = /\bClass of ((?:19|20)\d{2})\s+(?:Council\s+)?Meeting\b/i.exec(evidence);
        const year = /\b(Freshm[ae]n|Sophomore|Junior|Senior)\s+Class(?:\s+Council)?\b/i.exec(evidence);
        if (cohort) label = `Class of ${cohort[1]} Council Meeting`;
        else if (year) label = `${/^fresh/i.test(year[1]) ? 'Freshman' : titleCase(year[1])} Class Council Meeting`;
        else if (/\bSoCC\s+Meeting\b/i.test(evidence)) label = 'Sophomore Class Council Meeting';
    } else if (input.kind === 'minutes.senate' && /\b(?:senate|general body|gbm)\b/i.test(`${title}\n${headingText}`)) {
        label = 'Senate General Body Meeting';
    } else if (input.kind === 'minutes.executive' && /\bexec(?:utive)?\s+(?:board\s+)?(?:meeting|minutes)\b/i.test(`${title}\n${headingText}`)) {
        label = 'Executive Board Meeting';
    } else if (input.kind === 'minutes.judicial' && /\bjudiciar[yi]\b/i.test(`${title}\n${headingText}`)) {
        label = 'Judiciary Meeting';
    }
    if (!label) return null;
    // Explicit numbers survive even when the filename also contains a date.
    const numbered = /\b(?:meeting|gbm)\s*#?\s*(\d{1,3})(?!\d|[./_-])\b/i.exec(`${input.title}\n${headingText}`);
    const number = numbered ? Number(numbered[1]) : meetingNumber(input.title);
    const partial = yearlessDate(input.title.replace(/_/g, '/'));
    if (partial && input.datedAt && (partial.month !== input.datedAt.getUTCMonth() + 1 || partial.day !== input.datedAt.getUTCDate())) return null;
    const date = formatDateNumeric(input.datedAt ?? meetingHeaderDate(input.content));
    const suffix = combined ? 'Agenda and Minutes' : ROLE_SUFFIX[role as MeetingRole];
    // Keep editorial distinctions when two copies are deliberately retained.
    const qualifier = /\b(cancelled|canceled|annotated copy|second copy|first copy|draft)\b/i.exec(title)?.[1];
    return `${label}${number ? ` #${number}` : ''} — ${suffix}${date ? ` (${date})` : ''}${qualifier ? ` — ${titleCase(qualifier)}` : ''}`;
}

/**
 * The canonical name for a file holding a whole session of meetings, or null.
 *
 * Committees split evenly between keeping one file per meeting and keeping one
 * file for all of them, and only the first kind was getting a house name --
 * so the 114th's Internal Affairs minutes read as a dated series while its
 * Civic Engagement minutes stayed "Civic Engagement Fall 2026 Weekly Minutes".
 * Both are that committee's minutes, so both are named that way; the log takes
 * the session where a single meeting takes its date.
 */
function logTitle(input: TitleInput): string | null {
    if (input.sessionNumber === null || !input.content) return null;

    const log = meetingLog({ ...input, content: input.content });
    if (!log) return null;

    const label = bodyLabel(log.body);
    if (!label) return null;

    return formatMeetingTitle(
        label,
        log.role,
        "",
        `${sessionOrdinal(input.sessionNumber)} Session`,
    );
}

/** Plain committee minutes can have a house title even without a meeting date. */
function committeeMinutesTitle(input: TitleInput): string | null {
    if (!isCommitteeRecordsFolder(input.folderPath)) return null;
    const committee = committeeFrom(input.folderPath);
    if (!committee) return null;
    const name = cleanTitle(input.title).toLowerCase();
    const acronym = committeeAcronym(committee);
    const prefix = [committee, acronym, `c${acronym}`, `committee on ${committee}`]
        .find((value) => name.startsWith(`${value} `));
    if (!prefix) return null;
    const remainder = name.slice(prefix.length).trim();
    const label = bodyLabel(`committee:${committee}`)!;
    // An academic-year meeting-notes file is a collection, not a single meeting.
    const annual = /^(?:committee\s+)?meeting\s+(?:notes|minutes|mins)\s+((?:19|20)\d{2})[-–—]((?:19|20)\d{2})$/.exec(remainder);
    if (annual && Number(annual[2]) === Number(annual[1]) + 1) {
        return formatMeetingTitle(label, "minutes", "", input.sessionNumber === null
            ? `${annual[1]}–${annual[2]}` : `${sessionOrdinal(input.sessionNumber)} Session`);
    }
    // A weekly-minutes title explicitly identifies a running collection even
    // when its exported text does not contain recognizable meeting headings.
    if (/^(?:fall|spring|summer|winter)\s+(?:19|20)\d{2}\s+weekly\s+minutes$/.test(remainder)) {
        return formatMeetingTitle(label, "minutes", "", input.sessionNumber === null
            ? documentEdition(input.title) : `${sessionOrdinal(input.sessionNumber)} Session`);
    }
    // Preserve descriptive titles, copies, templates, and outside meetings.
    if (!/^(?:committee\s+)?(?:meeting\s+|gbm\s+)?(?:minutes?|mins)(?:\s*\(all\))?$/.test(remainder)) return null;
    if (/\(all\)$/.test(remainder)) {
        return formatMeetingTitle(label, "minutes", "", input.sessionNumber === null
            ? "All Meetings" : `${sessionOrdinal(input.sessionNumber)} Session`);
    }
    return formatMeetingTitle(label, "minutes", "",
        formatDateNumeric(input.datedAt ?? meetingHeaderDate(input.content)));
}

/**
 * Documents the SGA keeps exactly one of per session, by the name the site
 * gives them. Keyed on the filename with every year and session marker taken
 * out, so "JHU SGA Bylaws 2026-2027", "JHU SGA Bylaws" and "114th SGA Bylaws"
 * are all recognised as the bylaws.
 */
const STANDING_DOCUMENTS = new Map<string, string>(
    Object.entries({
        "constitution": "JHU SGA Constitution",
        "sga constitution": "JHU SGA Constitution",
        "jhu sga constitution": "JHU SGA Constitution",
        "bylaws": "JHU SGA Bylaws",
        "sga bylaws": "JHU SGA Bylaws",
        "jhu sga bylaws": "JHU SGA Bylaws",
        "attendance sheet": "SGA Attendance Sheet",
        "sga attendance sheet": "SGA Attendance Sheet",
        "official sga attendance sheet": "SGA Attendance Sheet",
        "attendance guidelines": "SGA Attendance Guidelines",
        "sga attendance guidelines": "SGA Attendance Guidelines",
        "roster": "SGA Roster",
        "sga roster": "SGA Roster",
        "email list": "SGA Contact List",
        "sga email list": "SGA Contact List",
        "contact list": "SGA Contact List",
        "links": "SGA Links",
        "sga links": "SGA Links",
        "bill template": "SGA Bill Template",
        "agenda item template": "SGA Agenda Item Template",
    }),
);

/** "113th", "1st" -- the session, never a count. */
const SESSION_ORDINAL = /\b\d{1,3}(?:st|nd|rd|th)\b/g;

/** "2025-2026", "2025-26". */
const ACADEMIC_YEAR = /\b(?:19|20)\d{2}\s*(?:[-–—]|to)\s*(?:(?:19|20)?\d{2})\b/g;

const MONTH_NAMES = [
    "january", "february", "march", "april", "may", "june",
    "july", "august", "september", "october", "november", "december",
];

const MONTH_ABBREVIATIONS = [
    "jan", "feb", "mar", "apr", "may", "jun",
    "jul", "aug", "sept", "sep", "oct", "nov", "dec",
];

const SEASONS = ["spring", "summer", "fall", "autumn", "winter"];

const EDITION_WORD = new RegExp(
    `\\b(?:${[...MONTH_NAMES, ...MONTH_ABBREVIATIONS, ...SEASONS].join("|")})\\.?\\b`,
    "g",
);

function titleCaseWord(word: string): string {
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/**
 * The edition a governing document's filename names, if it names one.
 *
 * "Constitution April 2026" and "Constitution Fall 2025" are two snapshots of
 * the same instrument. The edition stays in the display title so a later
 * rewrite of the live constitution file cannot be mistaken for the April
 * 2026 copy sitting next to it.
 */
export function documentEdition(title: string): string | null {
    const monthYear = new RegExp(
        `\\b(${MONTH_NAMES.join("|")})\\s+((?:19|20)\\d{2})\\b`,
        "i",
    ).exec(title);
    if (monthYear) return `${titleCaseWord(monthYear[1]!)} ${monthYear[2]}`;

    const abbreviated = new RegExp(
        `\\b(${MONTH_ABBREVIATIONS.join("|")})\\.?\\s+((?:19|20)\\d{2})\\b`,
        "i",
    ).exec(title);
    if (abbreviated) {
        const token = abbreviated[1]!.toLowerCase().replace(/^sept$/, "sep");
        const index = [
            "jan", "feb", "mar", "apr", "may", "jun",
            "jul", "aug", "sep", "oct", "nov", "dec",
        ].indexOf(token);
        const month = index === -1 ? abbreviated[1]! : MONTH_NAMES[index]!;
        return `${titleCaseWord(month)} ${abbreviated[2]}`;
    }

    const season = new RegExp(
        `\\b(${SEASONS.join("|")})\\s+((?:19|20)\\d{2})\\b`,
        "i",
    ).exec(title);
    if (season) {
        const name = season[1]!.toLowerCase() === "autumn" ? "Fall" : titleCaseWord(season[1]!);
        return `${name} ${season[2]}`;
    }

    return null;
}

/**
 * The filename reduced to what the document *is*.
 *
 * Deliberately strict about what it throws away: only years, session ordinals
 * and the digit officers prefix to a filename to pin it to the top of a Drive
 * listing ("2Official SGA Attendance Sheet"). Every other word survives, which
 * is what keeps "JHU SGA Bylaws (Amended April 2026)" and "SGA Bylaws Omnibus
 * Update 2026" from being mistaken for the bylaws themselves.
 */
function standingKey(title: string): string {
    return (
        title
            .toLowerCase()
            .replace(SESSION_ORDINAL, " ")
            .replace(ACADEMIC_YEAR, " ")
            .replace(/\b(?:19|20)\d{2}\b/g, " ")
            .replace(EDITION_WORD, " ")
            // After the years, never before: the "114" of "114th SGA Roster"
            // leads the string too, and is a session rather than a sort digit.
            .replace(/^\s*\d+\s*(?=[a-z])/, "")
            .replace(/[^a-z]+/g, " ")
            .trim()
    );
}

/** The canonical name for a once-per-session document, or null. */
function standingTitle(input: TitleInput): string | null {
    if (input.sessionNumber === null) return null;

    const name = STANDING_DOCUMENTS.get(standingKey(input.title));
    if (!name) return null;

    // A dated snapshot keeps the date it was adopted, not the session that
    // happens to hold the file. Renaming "Constitution April 2026" to
    // "JHU SGA Constitution (114th Session)" would let a later rewrite of
    // the live constitution look like the same document.
    const edition = documentEdition(input.title);
    if (edition) return `${name} (${edition})`;

    return `${name} (${sessionOrdinal(input.sessionNumber)} Session)`;
}

/** Read the actual resolution title between its purpose and credit lines. */
function resolutionTitle(input: TitleInput): string | null {
    if (input.kind !== "resolution" || !input.content) return null;
    const lines = input.content.slice(0, 6000).split(/\r?\n/).map(toPlainText).filter(Boolean);
    const purpose = lines.findIndex(line => /^A Resolution\b/i.test(line));
    if (purpose < 0) return null;
    const title = lines[purpose + 1];
    const credit = lines[purpose + 2];
    return title && title.length <= 180 && credit && /^Introduced by:/i.test(credit)
        && !/^(?:SECTION|Introduced|Sponsored|Presented)\b/i.test(title) ? title : null;
}

/**
 * The name the site would give this document, or null to keep the filename.
 *
 * `dates` comes from `standardTitles`, which is the only caller that can see
 * the whole corpus and therefore both halves of a meeting.
 */
export function canonicalTitle(
    input: TitleInput,
    dates?: Map<string, Date | null>,
): string | null {
    const corrected = input.driveFileId ? DOCUMENT_CORRECTIONS[input.driveFileId] : undefined;
    if (corrected) return corrected.displayTitle;
    // Every rule below rewrites a filename into the name the SGA would have
    // given the document. A News-Letter headline is not a filename and has no
    // such name: "A fresh start for Student Council" is what the paper called
    // its own piece, and restyling it as "JHU SGA Constitution (96th Session)"
    // would put an opinion column forward under the name of the document it was
    // arguing about. A headline is shown exactly as printed.
    if (isSecondaryKind(input.kind)) return null;
    if (input.kind?.startsWith('minutes.') && /\bcopy of\b|#\s*xx\b|\b\w+(?:['’]s|_s)\s+.+\bmeeting\b/i.test(input.title)) return null;

    return resolutionTitle(input) ?? meetingTitle(input, dates) ?? logTitle(input) ?? historicalMeetingTitle(input) ?? committeeMinutesTitle(input) ?? standingTitle(input);
}

/**
 * Display titles for a whole corpus.
 *
 * Corpus-wide because a canonical name is only safe if it is unique. The
 * 114th's Guiding Documents folder holds two files both called "JHU SGA
 * Bylaws 2026-2027", which canonicalise identically -- naming both "JHU SGA
 * Bylaws (114th Session)" would assert they are one document. When that
 * happens, everyone in the collision keeps their cleaned filename instead.
 *
 * Except when the documents are two sets of minutes, or two agendas, of the
 * same meeting -- Executive Meeting #11 was minuted in two files. There the
 * name is the meeting's and true of both, and falling back to "Minutes #11"
 * and "Executive Meeting #11" would hide which meeting either one records.
 */
export function standardTitles(documents: TitleInput[]): Map<string, string> {
    const cleaned = new Map(
        documents.map((document) => [
            document.id,
            // A headline was set in type by a copy desk, so there is no
            // shouting to undo and nothing to collapse. Un-shouting it turns
            // the acronyms a headline does use ("SGA passes CLERPA reform")
            // into words nobody wrote.
            isSecondaryKind(document.kind)
                ? document.title
                : cleanTitle(document.title) || document.title,
        ]),
    );

    const dates = meetingDates(documents);
    const usage = new Map<string, string[]>();

    // Documents whose name was read from them one at a time, by the minute
    // title review, rather than derived by rule from a filename or a key.
    const reviewed = new Set<string>();
    // A reviewed correction names one document on purpose, so it is not put
    // to the uniqueness vote: a second copy that prints the same title (the
    // Secretary's 10.27.26 file of the AI-access resolution) keeps its
    // filename instead of costing the corrected copy its name.
    const corrected = new Map<string, string>();
    for (const document of documents) {
        const correction = document.driveFileId ? DOCUMENT_CORRECTIONS[document.driveFileId] : undefined;
        // Reviewed by a person against the record, so it also outranks an
        // accepted AI minute title (GBM #9's copied-forward 10/13 header).
        if (correction) corrected.set(document.id, correction.displayTitle);
    }
    const correctedNames = new Set(corrected.values());
    for (const document of documents) {
        if (corrected.has(document.id)) continue;
        const accepted = acceptedMinuteTitle(document);
        if (accepted) reviewed.add(document.id);
        const canonical = accepted ?? canonicalTitle(document, dates);
        if (!canonical) continue;
        usage.set(canonical, [...(usage.get(canonical) ?? []), document.id]);
    }

    const titles = new Map(cleaned);
    const byId = new Map(documents.map((document) => [document.id, document]));
    const sameMeeting = (ids: string[]) => {
        const first = byId.get(ids[0]!);
        return !!first?.meetingKey && !!first.meetingRole && ids.every((id) => reviewed.has(id) &&
            byId.get(id)?.meetingKey === first.meetingKey && byId.get(id)?.meetingRole === first.meetingRole);
    };

    for (const [canonical, ids] of usage) {
        if (ids.length !== 1 && !sameMeeting(ids)) continue;
        if (correctedNames.has(canonical)) continue;
        // Also refuse a canonical name already taken by some other document's
        // cleaned filename.
        const clash = [...cleaned].some(
            ([id, name]) => !ids.includes(id) && name === canonical,
        );
        if (clash) continue;
        for (const id of ids) titles.set(id, canonical);
    }
    for (const [id, name] of corrected) titles.set(id, name);

    return titles;
}
