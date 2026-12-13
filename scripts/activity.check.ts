import { weeklyMinutes } from "./weekly-minutes.fixture";
/**
 * What the home carousel is willing to call recent.
 *
 * The fixtures are shortened from the way Senate minutes actually record a
 * vote: a motion on its own line, the result indented under it, and a
 * committee recommendation that must not be mistaken for passage.
 */

import {
    activityDate,
    latestMinutesEntry,
    latestMinutesSummary,
    authorLine,
    contactCredit,
    collectiveResolutionAuthor,
    isHomepageHighlight,
    calendarDay,
    chooseMeetings,
    countsAsSenateRecord,
    hasOccurred,
    isPersonalSenateMinutes,
    legislationLane,
    passedLegislation,
    recordedResolutionPassage,
} from "../lib/activity";
import { canonicalPersonName } from "../lib/names";

let failures = 0;

check("a contact seat without a title cannot inherit a former chair role",
    contactCredit("Sumire Sumi", [{
        name: "Sumire Sumi", group: "senate", email: null,
        positions: ["Chair of the Committee on Internal Affairs"],
        seats: [{ group: "senate", path: [], title: null, offices: [], committees: ["Internal Affairs"], order: 1 }],
    }]).full === "Sumire Sumi");

const contactPeople = [
    { name: "Oluwanifemi Ayaji", group: "senate" as const, email: null, positions: ["Black and African-Origin Students Caucus Senator"] },
    { name: "Kayla Gonzalez", group: "senate" as const, email: null, positions: ["Hispanic/Latine Students Caucus Senator"] },
    { name: "Jazzlyn Fernandez", group: "executive" as const, email: null, positions: ["President of the Senate", "First-Generation Limited Income Students Caucus Senator"] },
];
check("the Ayaji contact spelling supplies Ajayi's caucus position", contactCredit("Oluwanifemi Ajayi", contactPeople).full === "Black and African-Origin Students Caucus Senator Oluwanifemi Ajayi");
check("omitted contact middle names preserve the full credited name", contactCredit("Kayla Marie Gonzalez", contactPeople).full === "Hispanic/Latine Students Caucus Senator Kayla Marie Gonzalez");
check("all contact positions precede the name", contactCredit("Jazzlyn Fernandez", contactPeople).full === "President of the Senate and First-Generation Limited Income Students Caucus Senator Jazzlyn Fernandez");
check("ambiguous contact variants do not guess a position", contactCredit("Kayla Marie Gonzalez", [...contactPeople, { ...contactPeople[1], name: "Kayla Ana Gonzalez" }]).full === "Kayla Marie Gonzalez");
// The 114th roster spells him "Shreemman"; server/activity.ts reads roster
// names through the reviewed aliases before matching credits.
const rosterTypo = { name: canonicalPersonName("Shreemman Patel"), group: "executive" as const, email: null, positions: ["Student Body Vice President"] };
check("Sienna's one-document typo resolves to the attendance sheet's spelling", canonicalPersonName("Sienna San Kim") === "Sienna Sian Kim");
check("a roster misspelling with a reviewed alias still supplies the office", contactCredit("Shreemann Patel", [rosterTypo]).full === "Student Body Vice President Shreemann Patel", contactCredit("Shreemann Patel", [rosterTypo]));

check("combined card uses the last summary bullet without formatting or citation markers",
    latestMinutesSummary({status: "fresh", content: "- Earlier meeting. [1]\n- **October 14:** Discussed housing access. [2]"}) === "October 14: Discussed housing access.");
check("paragraph summaries use their closing sentence",
    latestMinutesSummary({status: "stale", content: "Earlier meetings covered dining. The latest meeting addressed housing."}) === "The latest meeting addressed housing.");
check("unavailable summaries remain empty", latestMinutesSummary(null) === "" && latestMinutesSummary({status: "pending", content: "Unpublished."}) === "");

const rolling = { content: "# 9/3\n\nNotes\n\n# 10/14\n\nMeeting Minutes: 10/1\n\nUpdates\n\n# 10/21\n\nFuture notes", sessionNumber: 114 };
const latest = latestMinutesEntry(rolling, new Date("2026-10-14T20:00:00Z"));
check("combined minutes use the latest occurred heading, ignoring stale captions and future entries",
    latest?.when.toISOString().startsWith("2026-10-14") === true
    && latest.sectionId === `section-${rolling.content.indexOf("# 10/14")}`);
check("yearless combined minutes need an archived session", latestMinutesEntry({ ...rolling, sessionNumber: null }, new Date()) === null);
check("combined minutes use the spring year of their academic session",
    latestMinutesEntry({ content: "# 12/3\n\nNotes\n\n# 1/14\n\nNotes", sessionNumber: 114 }, new Date("2027-01-15T20:00:00Z"))?.when.toISOString().startsWith("2027-01-14") === true);

function check(label: string, condition: boolean, detail?: unknown) {
    if (condition) {
        console.log(`  ok   ${label}`);
    } else {
        failures += 1;
        console.log(`  FAIL ${label}`, detail ?? "");
    }
}

function ids(content: string): string[] {
    return passedLegislation(content).map((item) => item.fileId);
}

const doc = (id: string) => `https://docs.google.com/document/d/${id}/edit`;


const weekly = {content: weeklyMinutes, sessionNumber: 114};
const weeklyNow = new Date("2026-10-16T16:00:00Z");
const weeklyLatest = latestMinutesEntry(weekly, weeklyNow);
check("named weekly headings use the latest recorded meeting and its actual section anchor",
    weeklyLatest?.when.toISOString().startsWith("2026-10-15") === true
    && weeklyLatest.sectionId === `section-${weeklyMinutes.indexOf("# Meeting \\#6")}`);
check("empty minutes, contents links, instructions and templates never become recent meetings",
    latestMinutesEntry(weekly, new Date("2026-11-06T16:00:00Z"))?.sectionId === weeklyLatest?.sectionId);
check("a future recorded meeting stays out until its date",
    latestMinutesEntry(weekly, new Date("2026-10-14T16:00:00Z"))?.when.toISOString().startsWith("2026-09-29") === true);
check("newly filled minutes automatically replace the previous weekly entry",
    latestMinutesEntry({...weekly, content: weeklyMinutes.replace("**Minutes**:\n*\n", "**Minutes**:\n* Reviewed outreach results.\n")},
        new Date("2026-10-23T16:00:00Z"))?.when.toISOString().startsWith("2026-10-22") === true);
check("full numeric date headings also work in rolling minutes",
    latestMinutesEntry({content: "# 10/08/2026\nNotes\n# 10/15/2026\nNotes",sessionNumber: 114}, weeklyNow)?.when.toISOString().startsWith("2026-10-15") === true);

// HSS 114th: each meeting is a plain line with its date and scribe run on.
const hssMeeting = (number: number, date: string, notes: string) => [
    `Committee on Health, Safety, and Sustainability MEETING \\#${number} **${date} / Minutes By: Srika Popuri / Location: BLC**`,
    "", "ATTENDANCE", "Tanisha, Srika", "AGENDA", "**Last Meeting Follow-up**", "NOTES", notes, "",
].join("\n");
const hss = {sessionNumber: 114, content: ["JHU Student Government",
    hssMeeting(7, "15 NOVEMBER 2026", "* Food Culture Event planning"),
    hssMeeting(8, "6 DECEMBER 2026", "* Sustainability Initiative\n  * Tabling dates in Levering?"),
    hssMeeting(9, "13 DECEMBER 2026", ""),
].join("\n")};
const hssLatest = latestMinutesEntry(hss, new Date("2026-12-14T16:00:00Z"));
check("meeting titles written as plain lines date a series file",
    hssLatest?.when.toISOString().startsWith("2026-12-06") === true
    && hssLatest.sectionId === `section-${hss.content.indexOf("Committee on Health, Safety, and Sustainability MEETING \\#8")}`,
    hssLatest);
check("a plain-line meeting with no notes yet is not recent",
    latestMinutesEntry(hss, new Date("2026-12-07T16:00:00Z"))?.when.toISOString().startsWith("2026-12-06") === true);

console.log("passage");

const secondReading = `
8. ## **Second Reading (10 min)**

1. [Nutrition Tabling Supplies Funding Bill](${doc("NUTRITIONBILLID123456")}) \\- HSS Chair
   1. Nutrition infographics
   2. Demarri : Motion to pass bill, passed
2. [Sexual Assault Awareness Tabling](${doc("ASSAULTBILLID12345678")})
   1. Banner that students can sign
   2. Passed with positive recommendation from finance committee
   3. Motion
3. [Black Jays 90s Photoshoot Funding Bill](${doc("BLACKJAYSBILLID123456")})
   1. Demarri: Motion to pass bill, passed
`;

check(
    "a motion to pass the bill is passage",
    ids(secondReading).includes("NUTRITIONBILLID123456"),
    ids(secondReading),
);
check(
    "a committee recommendation is not passage",
    !ids(secondReading).includes("ASSAULTBILLID12345678"),
    ids(secondReading),
);
check(
    "the next bill's vote is not borrowed",
    ids(secondReading).includes("BLACKJAYSBILLID123456"),
);

const splitResult = `
   1. [Survey Tabling Bill](${doc("SURVEYBILLID123456789")}) \\- Veda
      1. Peter: Motion to table until next week, passed
   1. [Tabling supplies funding bill](${doc("TABLINGBILLID12345678")})
      1. Passed finance with positive recommendation
      5. Aishani: motion to pass
         1. passed
   2. *[Freedom of Expression Directive (Resolution)](${doc("FREEDOMRESID123456789")})*
      5. Jackson: motion to vote to vote
         1. Passed
      6. Jackson: Motion to pass
         1. Passes
   3. [RSO Outreach Call to Action Funding Bill](${doc("RSOOUTREACHID12345678")})
      2. Jackson: Motion to strike section 3
         1. Passes
      5. Demarri: motion to pass
         1. Passes
`;

check("tabling a bill does not pass it", !ids(splitResult).includes("SURVEYBILLID123456789"), ids(splitResult));
check("a result indented under the motion counts", ids(splitResult).includes("TABLINGBILLID12345678"));
check("a resolution recorded as passed counts", ids(splitResult).includes("FREEDOMRESID123456789"));
check(
    "an amendment passing is not the bill passing, but the later motion is",
    ids(splitResult).includes("RSOOUTREACHID12345678"),
);

const amendmentOnly = `
1. [Only Amended](${doc("ONLYAMENDEDID1234567")})
   2. Jackson: Motion to strike the date
      1. Passes
`;

check("an amendment alone does not pass the bill", ids(amendmentOnly).length === 0, ids(amendmentOnly));
for (const line of ["Motion to pass the amendment, passed", "Motion to pass, not passed",
    "Bill never passed", "Motion to pass in finance committee, passed"]) {
    const content = `1. [Draft Bill](${doc("DRAFTBILLID123456789")})\n   1. ${line}`;
    check(`${line} does not record Senate passage`, ids(content).length === 0, ids(content));
}

const noResult = `
   2. [JHUMA Funding Bill](${doc("JHUMAFUNDINGID1234567")})
      1. Passed in finance committee
      2. Jason: motion to pass
   3. ClerPa
`;

check("a motion with no result is not passage", ids(noResult).length === 0, ids(noResult));

const explicit = `
1. [Rules Bill](${doc("RULESBILLID1234567890")})
   4. Bill passes!
2. [Bad Bill](${doc("BADBILLID12345678901")})
   1. Cole: motion to pass, failed
3. [Retreat Bill](${doc("FALLRETREATID12345678")})
   2. Demarri: motion to tabled indefinitely, passed
4. [Library Hours](${doc("LIBRARYHOURS123456789")})
   1. Passes to finance committee
`;

check("bill passes is passage", ids(explicit).includes("RULESBILLID1234567890"), ids(explicit));
check("a failed motion is not passage", !ids(explicit).includes("BADBILLID12345678901"));
check("tabling indefinitely is not passage", !ids(explicit).includes("FALLRETREATID12345678"));
check("passing a bill on to committee is not passage", !ids(explicit).includes("LIBRARYHOURS123456789"));

const prefixed = `
1. a. [Survey Tabling Bill](${doc("SURVEYBILLID123456789")}) \\- Veda
   1. passed finance committee with negative recommendations
   7. Cole: motion to pass, demarri opposes
      1. passed
`;

check("a lettered heading still belongs to its bill", ids(prefixed).includes("SURVEYBILLID123456789"), ids(prefixed));

const latestSurveyVote = `22. ## **Second Reading**
\n   a. [Survey Tabling Bill](${doc("1pxaYyqDal0SdsOSXyfJp-zXRFpy8EtawxKHM6u7XFwg")}) - Student Services Chair Veda Kommineni
      1. passed finance committee with negative recommendations
      2. Open-ended form because wants to be used for several years
      3. Motion for 5 MINUTE MODERATED caucus
         1. Kevin: physical feedback forms would increase feedback
      6. peteR: point of info, can correct $450 to $550
      7. Cole: motion to pass, demarri opposes
         1. passed
   b. [Next Bill](${doc("NEXTBILLID1234567890")})
      1. Passed finance committee
`;
check("October 13 Survey vote adopts the bill despite a negative committee recommendation and an objection",
    ids(latestSurveyVote).join() === "1pxaYyqDal0SdsOSXyfJp-zXRFpy8EtawxKHM6u7XFwg", ids(latestSurveyVote));

const sameLine = `
5. [Crab Fest Funding Bill](${doc("CRABFESTBILLID1234567")})
   5. RC: motion to pass, passes
`;

check("passed on the motion's own line counts", ids(sameLine).includes("CRABFESTBILLID1234567"));

const safelink = `
1. [Crab Fest](https://nam02.safelinks.protection.outlook.com/?url=https%3A%2F%2Fdocs.google.com%2Fdocument%2Fd%2FCRABFESTBILLID123456%2Fedit&data=abc)
   1. RC: motion to pass, passes
`;

check("an outlook-wrapped drive link still resolves", ids(safelink).includes("CRABFESTBILLID123456"), ids(safelink));

console.log("lanes");

check(
    "a resolution in the title is a resolution",
    legislationLane({
        title: "JHU SGA Freedom of Expression Directive (Resolution)",
        kind: "bill.other",
        content: "A Bill this is not.",
    }) === "resolution",
);
check(
    "a captioned resolution is a resolution",
    legislationLane({
        title: "Student opinion",
        kind: "bill.other",
        content: "Senate of the SGA\n{ *S. Resolution 23-24, 1* }\nA Resolution Expressing Support",
    }) === "resolution",
);
check(
    "a funding bill stays a bill",
    legislationLane({
        title: "Canva Pro Funding Bill",
        kind: "bill.funding",
        content: "{ *S. Bill. 26-27* } An SGA Funding Bill. See S. Resolution 23-24 for the policy.",
    }) === "bill",
);
check(
    "a template is neither",
    legislationLane({ title: "Template: Resolution", kind: "template", content: "S. Resolution" }) === null,
);
check(
    "voting records are neither",
    legislationLane({ title: "114th SGA: Bill Voting Records", kind: "bill.other", content: "Name,Vote" }) === null,
);
check(
    "a presentation is neither",
    legislationLane({ title: "SGA Resolution", kind: "presentation", content: "" }) === null,
);

check("an unclassified resolution-named document is excluded", legislationLane({title: "Student Government Resolution regarding ICE", kind: "unknown"}) === null);

check("senior thank-you resolution remains outside homepage highlights", !isHomepageHighlight("1GfPEmdmayF7MwY4R1XQq9YKG3KzIdYz-D1NQr8yPvDo"));
check("other resolutions remain eligible", isHomepageHighlight("another-file"));
check("collective sign-off earns collective credit", collectiveResolutionAuthor("In solidarity with our students,\n\nThe 112th Student Government Association\nJohns Hopkins University") === "112th Student Government Association");
check("mentioning the body is not a signature", collectiveResolutionAuthor("The 112th Student Government Association considered this resolution.") === "");
check("named authors earn legislation credit", authorLine([{role:"author",name:"Honora Muratori"}]) === "Honora Muratori");

console.log("meetings");

const now = new Date("2026-10-13T20:00:00Z");

check("today has occurred", hasOccurred(new Date("2026-10-13T16:00:00Z"), now));
check("tomorrow has not occurred", !hasOccurred(new Date("2026-10-14T16:00:00Z"), now));
check("an earlier month still occurred", hasOccurred(new Date("2026-09-01T16:00:00Z"), now));
check(
    "a dated title is the meeting's day",
    calendarDay(activityDate({ title: "Senate General Body Meeting #2 — Minutes (09/01/26)", datedAt: null })!) ===
        "2026-09-01",
);

const official = {
    meetingKey: "114:senate:7",
    folderPath: "General SGA/General Body Meetings/Minutes",
    title: "Senate General Body Meeting #7 — Minutes (10/06/26)",
    when: Date.parse("2026-10-06T16:00:00Z"),
};
const personal = {
    meetingKey: "114:senate:7",
    folderPath: "Senate/Committees/Internal Affairs/Demarri's Folder/Senate Minutes",
    title: "Senate General Body Meeting — Minutes (10/06/26)",
    when: Date.parse("2026-10-06T16:00:00Z"),
};
const later = {
    meetingKey: "114:committee:ia",
    folderPath: "Senate/Committees/Internal Affairs/Committee Minutes",
    title: "Internal Affairs Committee Meeting — Minutes (10/11/26)",
    when: Date.parse("2026-10-11T16:00:00Z"),
};

const chosen = chooseMeetings([personal, official, later], 3);
check(
    "the body's own minutes win over another copy",
    chosen[1]?.title.startsWith("Senate General Body Meeting #7"),
    chosen.map((item) => item.title),
);
check("the newest meeting is first", chosen[0]?.title.startsWith("Internal Affairs"));

check(
    "a personal copy is not the senate record",
    !countsAsSenateRecord({
        kind: "minutes.senate",
        meetingRole: "minutes",
        title: personal.title,
        folderPath: personal.folderPath,
    }),
);
check(
    "official senate minutes are",
    countsAsSenateRecord({
        kind: "minutes.senate",
        meetingRole: "minutes",
        title: official.title,
        folderPath: official.folderPath,
    }),
);
const standIn = {
    kind: "minutes.senate",
    meetingRole: "minutes",
    title: "Senate General Body Meeting — Minutes (12/08/26)",
    folderPath: "05_Committees/Internal Affairs/Demarri's Folder/Senate Minutes",
};
check("a member's Senate Minutes folder can stand in for a meeting", isPersonalSenateMinutes(standIn));
check("but it is never the senate record", !countsAsSenateRecord(standIn));
check("official minutes are not a stand-in", !isPersonalSenateMinutes({ ...standIn, folderPath: "02_General Body Meetings/GBM MINUTES" }));
check("other personal folders do not stand in", !isPersonalSenateMinutes({ ...standIn, folderPath: "05_Committees/Internal Affairs/Demarri's Folder/Emails" }));
check("a personal agenda does not stand in", !isPersonalSenateMinutes({ ...standIn, meetingRole: "agenda" }));

check(
    "an agenda is not a meeting that occurred",
    !countsAsSenateRecord({
        kind: "minutes.senate",
        meetingRole: "agenda",
        title: "Senate General Body Meeting #8 — Agenda (10/13/26)",
        folderPath: "General SGA/General Body Meetings/Agenda Items",
    }),
);

check(
    "the introducer leads, and a sponsor who introduced is not named twice",
    authorLine([
        { role: "sponsor", name: "Isaac Zhang" },
        { role: "introducer", name: "Shreemann Patel" },
        { role: "sponsor", name: "Shreemann Patel" },
        { role: "present", name: "Honora Muratori" },
    ]) === "Shreemann Patel, Isaac Zhang",
);
check("a bill with nobody named has an empty byline", authorLine([]) === "");

check("completed resolution enactment verifies passage", recordedResolutionPassage("The Resolution hereby **PASSES** by a vote of **23** to **0** with **0** abstentions."));
check("flattened PDF enactment verifies passage", recordedResolutionPassage("Prior text. The Resolution hereby PASSES by a vote of 23 to 0 with 0 abstentions. Signature below."));
check("template votes do not verify passage", !recordedResolutionPassage("The Resolution hereby PASSES by a vote of XX to XX with XX abstentions."));
check("committee recommendation does not verify passage", !recordedResolutionPassage("The committee recommends passage by a vote of 5 to 0."));
check("losing tally does not verify passage", !recordedResolutionPassage("The Resolution hereby PASSES by a vote of 0 to 23 with 0 abstentions."));
console.log(failures === 0 ? "\nall checks passed" : `\n${failures} failure(s)`);
if (failures > 0) process.exit(1);
