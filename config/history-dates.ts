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
 * Every line is dated by the heading it sits under (HISTORY_HEADED_DOCUMENTS),
 * so a topic that reads a line no one has reviewed yet -- "Rape at Pike" under
 * "14/15" -- never lands in 2019-20. The impeachment and resignation lists,
 * after the last heading, tag each name inline instead: "(16/17)".
 */
const TRAINING_HISTORY = "ee61d497-da5d-46cb-b07f-3b78bdfd6c72";
const TRAINING_HISTORY_SOURCE = "the SGA's 2019 transition-training history";
const TRAINING_HISTORY_TAGS: [RegExp, number][] = Array.from({ length: 20 }, (_, index): [RegExp, number] => {
    const yy = (offset: number) => String((index + offset) % 100).padStart(2, "0");
    return [new RegExp(`\\(${yy(0)}/${yy(1)}\\)`), 2000 + index];
});

/**
 * Retrospectives that list what happened under session headings. A line in
 * one is dated to the session of the heading it sits under
 * (lib/history.ts headingSession), unless HISTORY_FINDING_DATES reviews it,
 * and never by the document's own date. `source` names it in the date note.
 */
export const HISTORY_HEADED_DOCUMENTS: Record<string, { source: string }> = {
    [TRAINING_HISTORY]: { source: TRAINING_HISTORY_SOURCE },
};

export function headingSessionNote(year: number, source: string): string {
    return `Dated to the ${year}–${String(year + 1).slice(-2)} session, the heading this sits under in ${source}: ` +
        "a later summary, not a record made at the time.";
}

/** The SGA's emergency community forum on sexual assault, which later documents recount. */
const NOVEMBER_2014_FORUM = "[News-Letter, November 14, 2014](/documents/38566553-f303-40c8-a864-1a88b7767429?version=latest)";

export type ReviewedFindingDate = {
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
        // The Consent Agenda Implementation Bill is prospective (confirmed by
        // the user, 2026-12-27); every line in it belongs to that reading.
        documentId: "7c32ef98-3681-42f7-b233-0f990d2a111b",
        quotePattern: /[\s\S]/,
        date: "2027-02-02T12:00:00.000Z",
        precision: "day",
        note: "Dated to February 2, 2027, the date in the bill's number (SGA-B.114.02.02.27-X). The archived text still prints " +
            "an earlier first-reading date, December 8, 2026.",
    },
    {
        // "SGA Meeting Agendas" is a scanned bundle with no date of its own.
        // The Fall Retreat trainings sit in the spring 2017 reform deck
        // ("Group A Reforms – March 14th", "committee changes for the 17/18
        // year"), beside agendas dated 2/21/17 to 4/18/17.
        documentId: "132a69b0-28b9-4901-a5d4-75c6c919419a",
        quotePattern: /retreat|SARU\/Title IX/i,
        date: "2017-03-14T12:00:00.000Z",
        precision: "month",
        note: "Dated to March 2017: the undated agenda bundle has this in the spring 2017 reform presentation, " +
            "whose first reforms were set for March 14 and which plans for the 2017–18 year.",
    },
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
    ...TRAINING_HISTORY_TAGS.map(([quotePattern, year]) => ({
        documentId: TRAINING_HISTORY,
        quotePattern,
        date: `${year}-12-01T12:00:00.000Z`,
        precision: "session" as const,
        note: `Dated to the ${year}–${String(year + 1).slice(-2)} session, as ${TRAINING_HISTORY_SOURCE} tags it: ` +
            "a later summary, not a record made at the time.",
    })),
    // Later documents recount the November 2014 forum without its date, or
    // with the wrong year, and each became another forum on the timeline.
    {
        documentId: "c09931a7-2c34-42b4-be4b-6665fcd47e92",
        quotePattern: /emergency forum was held to discuss an egregious sexual assault/i,
        date: "2014-11-15T12:00:00.000Z",
        precision: "month",
        note: "Dated to November 2014. The 2016 report puts this forum in 2013, the year of the alleged assault; the SGA " +
            `held its emergency community forum on sexual assault in November 2014 (${NOVEMBER_2014_FORUM}).`,
    },
    {
        documentId: "2a340b1c-55e0-4484-8e87-b48031499000",
        quotePattern: /student government hosted a forum on sexual assault/i,
        date: "2014-11-15T12:00:00.000Z",
        precision: "month",
        note: "Dated to November 2014: the August 2015 article recounts the year before it, when the SGA held its " +
            `community forum on sexual assault (${NOVEMBER_2014_FORUM}).`,
    },
    // The 2017 retreat deck, filed twice, recounts the SGA's response in late
    // 2014 as an undated case study; one copy's lines all fell in 2017-18.
    ...["84345692-c3d9-402d-90af-1f28680679eb", "a7bb382e-ee1f-4072-8da7-1b155e7f4915"].flatMap((documentId): ReviewedFindingDate[] => [
        {
            documentId,
            quotePattern: /SGA holds an emergency forum/,
            date: "2014-11-15T12:00:00.000Z",
            precision: "month",
            note: "Dated to November 2014: the 2017 retreat deck's sexual-assault case study recounts the SGA's emergency " +
                `forum, held then (${NOVEMBER_2014_FORUM}).`,
        },
        {
            documentId,
            quotePattern: /joins the SVWG|promote the Provost’s It’s On Us survey|invoke the school to develop mandatory BIT training/,
            date: "2014-12-01T12:00:00.000Z",
            precision: "session",
            note: "Dated to the 2014–15 session: the 2017 retreat deck's sexual-assault case study places this in the SGA's " +
                "response in late 2014, a later summary rather than a record made at the time.",
        },
    ]),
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

/** A reviewed date for one quote. lib/history.ts reviewedDate adds the session headings of HISTORY_HEADED_DOCUMENTS. */
export function reviewedFindingDate(documentId: string, quote: string) {
    return HISTORY_FINDING_DATES.find((entry) => entry.documentId === documentId && entry.quotePattern.test(quote));
}
