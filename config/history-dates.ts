/** Reviewed contextual dates for otherwise undated sources, not printed dates.
 * Keep the archive Document.datedAt unchanged. See the linked research note.
 */
export const HISTORY_DOCUMENT_DATES: Record<string, { year: number; note: string }> = {
    "2c260844-f5e7-4de2-b8fe-505abdd9c23b": {
        year: 1989,
        note: "Date estimated: circa 1989, possibly 1989–90. The report has no printed date; its signatories and policy references place it around this period.",
    },
};

/** The SGA's 2019 transition-training deck recounts 2001-2019 under session
 * headings ("2011/2012", "14/15"); its June 2019 date belongs to none of them.
 * Earlier patterns win, so "end of What Do You Want Wednesdays" precedes the start.
 */
const TRAINING_HISTORY = "ee61d497-da5d-46cb-b07f-3b78bdfd6c72";
const TRAINING_HISTORY_SESSIONS: [RegExp, number][] = [
    [/2001\/2002|Formally separates programming arms/i, 2001],
    [/2003\/2004|Student Assembly and Executive Council/i, 2003],
    [/Board of Elections replaced by CSE|Frequent stumbles by BoE/i, 2005],
    [/2008\/2009|Birth of current senatorial system|name-change from Student Council/i, 2008],
    [/turnout reaches over 2,000/i, 2011],
    [/YouTube/i, 2012],
    [/Start of monthly emails|end of What Do You Want Wednesdays/i, 2015],
    [/What Do You Want Wednesdays/i, 2013],
    [/lowest turnout on record|start of SGA social media feeds/i, 2014],
    [/CLEAR Act|first SGA Presidential resignation|new attendance standards/i, 2015],
    [/Civic Engagement Committee created|First SGA Treasurership resignation|Student Orgs reform|First Fall Forum/i, 2016],
    [/new legislative record|Second Fall Forum|Junior Coffee Chats/i, 2017],
    [/Junior Outreach Events|first SGA Presidential impeachment|Shared Governance Initiative/i, 2018],
    // The impeachment and resignation lists tag each name inline: "(16/17)".
    ...Array.from({ length: 20 }, (_, index): [RegExp, number] => {
        const yy = (offset: number) => String((index + offset) % 100).padStart(2, "0");
        return [new RegExp(`\\(${yy(0)}/${yy(1)}\\)`), 2000 + index];
    }),
];

type ReviewedFindingDate = {
    documentId: string;
    quotePattern: RegExp;
    /** null places the finding as undated, for a source too vague to date. */
    date: string | null;
    precision: "day" | "month" | "year" | "session" | "approximate";
    /** Closes a circa range: the event spans `date` to this. */
    until?: string;
    note: string;
};

/** Event-level dates: a year-long work log must not lend one date to every row.
 * See docs/research/sexual-violence-work-log-dates.md for corroboration.
 */
export const HISTORY_FINDING_DATES: ReviewedFindingDate[] = [
    {
        // "SGA Elected Positions 2026" carries no date of its own (the archive
        // has it as 2026), so it fell in a different year than the minutes
        // passing it and came out as a second event.
        documentId: "41651f93-d907-4978-803d-10a73dd5f0ec",
        quotePattern: /[\s\S]/,
        date: "2026-03-15T12:00:00.000Z",
        precision: "month",
        note: "Dated to March 2026: the bill is undated; the Senate passed it on March 3, 2026, before the 3/9/2026 election period it names.",
    },
    {
        documentId: TRAINING_HISTORY,
        quotePattern: /Emergence of SGA website|earliest known use of SGA email/i,
        date: "2006-07-01T12:00:00.000Z",
        precision: "year",
        until: "2009-07-01T12:00:00.000Z",
        note: "Dated c. 2006–2009. The SGA's 2019 transition-training history says only \"the 2000s\". In May 2006 the " +
            "outgoing Student Council president wrote that the promised StuCo Web site had not been built " +
            "([column](/documents/ec6da80b-ec3e-44d1-aaab-11ecf22a4922?version=latest)); by September 2009 the News-Letter " +
            "cites \"the SGA Web site\" ([article](/documents/4f1525ef-dfc7-4f96-a08e-1d49b8000068?version=latest)).",
    },
    ...TRAINING_HISTORY_SESSIONS.map(([quotePattern, year]) => ({
        documentId: TRAINING_HISTORY,
        quotePattern,
        date: `${year}-12-01T12:00:00.000Z`,
        precision: "session" as const,
        note: `Dated to the ${year}–${String(year + 1).slice(-2)} session, the heading this sits under in the SGA's ` +
            "2019 transition-training history: a later summary, not a record made at the time.",
    })),
    {
        documentId: "203da8e0-2ec3-443b-880c-fc9cbe26c220",
        quotePattern: /jumpstarted collaboration with CHEW|foundations for an anonymous blog|reached out to SARU|interactive resources flowchart/i,
        date: "2021-04-15T12:00:00.000Z",
        precision: "month" as const,
        note: "Date reflects documentation by April 2021, not a known project start date. The April 20 WGMC Website Bill describes the collaboration, resource map, and moderated survivor blog. [Dating evidence](/documents/e33c2981-7875-4945-b27f-236b682f5c72?version=latest)",
    },
    {
        documentId: "203da8e0-2ec3-443b-880c-fc9cbe26c220",
        quotePattern: /FSL OIE Investigation Team/i,
        date: "2020-12-01T12:00:00.000Z",
        precision: "session" as const,
        note: "Dated to the 2020–21 session from the work log. The entry records attendance at investigation-team meetings but supplies no meeting dates; the nearby September 29 date belongs to the member heading.",
    },
    {
        documentId: "203da8e0-2ec3-443b-880c-fc9cbe26c220",
        quotePattern: /special forum.*(?:drugging|fraternit)|forum be held to discuss the drugging/i,
        date: "2020-11-15T12:00:00.000Z",
        precision: "month" as const,
        note: "The forum proposal was already under discussion in November 2020. Contemporary reports disagree on the initial meeting day (November 17 versus 22), so the timeline uses month precision. [Dating evidence](/documents/1a81e29f-4f4e-40c2-98b2-0576fcaf5f58?version=latest)",
    },
    {
        documentId: "243b8b92-fdd0-40f8-9531-8b4c2fa84a31",
        quotePattern: /Sexual Assault Resources|OIE Reform/i,
        date: "2019-10-29T12:00:00.000Z",
        precision: "day" as const,
        note: "Dated by the October 29, 2019 Senate agenda, which lists President Daniels Reception Topics. This establishes the agenda date, not the date of the reception itself. [Dating evidence](/documents/3ab0b069-9a87-41e4-a51e-debefae77d69?version=latest)",
    },
];

export function reviewedFindingDate(documentId: string, quote: string) {
    return HISTORY_FINDING_DATES.find((entry) => entry.documentId === documentId && entry.quotePattern.test(quote));
}
