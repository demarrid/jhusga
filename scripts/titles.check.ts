/**
 * Checks that display titles tidy real filenames without inventing or losing
 * anything, and that a rename is abandoned when it would collide.
 */
import { canonicalTitle, cleanTitle, standardTitles } from "../lib/titles";
import { acceptedMinuteTitle, minuteTitleSourceHash } from "../lib/minute-title-ai";

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown) {
    if (condition) {
        console.log(`  ok   ${label}`);
    } else {
        failures += 1;
        console.log(`  FAIL ${label}`, detail ?? "");
    }
}

const GBM_AGENDAS = "General SGA/General Body Meetings/Agenda Items";
const GBM_MINUTES = "General SGA/General Body Meetings/Minutes";
const EXEC = "Executive Branch/Minutes for Exec Meetings";
const CE = "Senate/Committees/Civic Engagement";

const on = (iso: string) => new Date(`${iso}T16:00:00Z`);

console.log("cleaning");

check("leading and doubled spaces go", cleanTitle(" Senate GBM  #13 ") === "Senate GBM #13");
check(
    "a PDF filename loses its extension and its underscores",
    cleanTitle("OPINION OF THE JUDICIARY_MORRIS v SGA No.26-0503E .pdf") ===
        "Opinion of the Judiciary Morris v SGA No.26-0503E",
    cleanTitle("OPINION OF THE JUDICIARY_MORRIS v SGA No.26-0503E .pdf"),
);
check(
    "shouting is undone but acronyms survive",
    cleanTitle("MINUTES of Senate GBM #14") === "Minutes of Senate GBM #14",
    cleanTitle("MINUTES of Senate GBM #14"),
);
check(
    "a fully shouted title comes back readable",
    cleanTitle("EXEC x PRESIDENT DANIELS LUNCH AGENDA") ===
    "Exec x President Daniels Lunch Agenda",
    cleanTitle("EXEC x PRESIDENT DANIELS LUNCH AGENDA"),
);
check(
    // The reason re-casing is restricted to shouting titles.
    "a correctly cased title is left alone",
    cleanTitle("JHU SGA Bylaws 2025-2026") === "JHU SGA Bylaws 2025-2026",
    cleanTitle("JHU SGA Bylaws 2025-2026"),
);
check(
    "a short acronym title is not mangled",
    cleanTitle("114th SGA Roster") === "114th SGA Roster",
    cleanTitle("114th SGA Roster"),
);
check(
    "a bracketed word is capitalised, not left lowercase",
    cleanTitle("[TEMPLATE] Committee Meeting Minutes") ===
    "[Template] Committee Meeting Minutes",
    cleanTitle("[TEMPLATE] Committee Meeting Minutes"),
);
check(
    "a listed acronym survives even at four letters",
    cleanTitle("Questions for SHWB") === "Questions for SHWB",
    cleanTitle("Questions for SHWB"),
);
for (const [label, raw, expected] of [
    // The Drive filename, which came back "(Mcasa)".
    ["an acronym spelled out before it survives", "Maryland Coalition Against Sexual Assault (MCASA) Membership Bill",
        "Maryland Coalition Against Sexual Assault (MCASA) Membership Bill"],
    ["an acronym spelled out after it survives", "NAACP (National Association for the Advancement of Colored People) Bill",
        "NAACP (National Association for the Advancement of Colored People) Bill"],
    ["every use of a spelled-out acronym survives", "Students for Fair Admissions (SFFA) Statement on SFFA Ruling",
        "Students for Fair Admissions (SFFA) Statement on SFFA Ruling"],
    ["a listed acronym survives without its name", "MCASA Membership Bill", "MCASA Membership Bill"],
    ["a shouted word beside its initials is still shouting", "MOTION TO TABLE OVERSIGHT",
        "Motion to Table Oversight"],
    ["a shouted word in parentheses is still shouting", "Funding Bill (DRAFT)", "Funding Bill (Draft)"],
] as const) check(label, cleanTitle(raw) === expected, cleanTitle(raw));
check(
    "CHEW stays an acronym",
    cleanTitle("2_14 CHEW Meeting") === "2 14 CHEW Meeting",
    cleanTitle("2_14 CHEW Meeting"),
);
check(
    // Two short acronyms hyphenated together are not one long shout.
    "a hyphenated acronym is not un-shouted",
    cleanTitle("Important Changes to SGA-FC guidelines") ===
    "Important Changes to SGA-FC guidelines",
    cleanTitle("Important Changes to SGA-FC guidelines"),
);
check(
    "a bill number keeps its case",
    cleanTitle("SGA-R-1718.08 - SGA Powers and Authorities Resolution") ===
    "SGA-R-1718.08 - SGA Powers and Authorities Resolution",
    cleanTitle("SGA-R-1718.08 - SGA Powers and Authorities Resolution"),
);
check(
    "CSAC stays an acronym",
    cleanTitle("Bylaws Amendment: Choosing the CSAC Representative") ===
    "Bylaws Amendment: Choosing the CSAC Representative",
    cleanTitle("Bylaws Amendment: Choosing the CSAC Representative"),
);
check(
    // Bills naming a student group are how most groups reach the archive.
    "a group's name is an acronym, not a person's name",
    cleanTitle("JHUMA Funding Bill Fall 2026") === "JHUMA Funding Bill Fall 2026",
    cleanTitle("JHUMA Funding Bill Fall 2026"),
);

console.log("\ncanonical meeting names");

const canon = (
    title: string,
    folderPath: string,
    sessionNumber = 113,
    driveCreatedTime: Date | null = on("2025-11-04"),
) =>
    canonicalTitle({ id: title, title, folderPath, sessionNumber, driveCreatedTime });

check(
    "an agenda gets the house style, dated",
    canon("Senate GBM #23", GBM_AGENDAS) ===
    "Senate General Body Meeting #23 — Agenda (11/04/25)",
    canon("Senate GBM #23", GBM_AGENDAS),
);
check(
    "its minutes get the matching name",
    canon("MINUTES of  Senate GBM #23", GBM_MINUTES) ===
    "Senate General Body Meeting #23 — Minutes (11/04/25)",
    canon("MINUTES of  Senate GBM #23", GBM_MINUTES),
);
check(
    "a differently-worded series lands in the same style",
    canon("112th SGA Senate Meeting 7", GBM_AGENDAS, 112) ===
    "Senate General Body Meeting #7 — Agenda (11/04/25)",
    canon("112th SGA Senate Meeting 7", GBM_AGENDAS, 112),
);
check(
    "a misspelling is corrected by the rename",
    canon("Exective Meeting #1 Minutes", EXEC) ===
    "Executive Board Meeting #1 — Minutes (11/04/25)",
    canon("Exective Meeting #1 Minutes", EXEC),
);
check(
    // The summer board numbers its own meetings, so #2 of one series is not
    // #2 of the other.
    "a summer executive meeting says so",
    canon("EXECUTIVE SUMMER MEETING #2", EXEC) ===
    "Summer Executive Board Meeting #2 — Minutes (11/04/25)",
    canon("EXECUTIVE SUMMER MEETING #2", EXEC),
);
check(
    "the 114th's abbreviation for it is read the same way",
    canon("Sum Exec Minutes 4", "Executive Branch/Minutes for Executive Meeting", 114) ===
    "Summer Executive Board Meeting #4 — Minutes (11/04/25)",
    canon("Sum Exec Minutes 4", "Executive Branch/Minutes for Executive Meeting", 114),
);
check(
    "a dated committee meeting is dated from its own filename, not from Drive",
    canon(
        "IA.114.02 - 09.06.2026 Internal Affairs Committee Meeting Minutes",
        "Senate/Committees/Internal Affairs",
        114,
    ) === "Internal Affairs Committee Meeting — Minutes (09/06/26)",
    canon(
        "IA.114.02 - 09.06.2026 Internal Affairs Committee Meeting Minutes",
        "Senate/Committees/Internal Affairs",
        114,
    ),
);
check(
    // Civic Engagement files this as "CE June 15 2026" with no "minutes" in
    // the title; Internal Affairs always writes "Meeting Minutes". Same kind
    // of document, so the same name.
    "a committee meeting that does not call itself minutes is still one",
    canon("CE June 15 2026 (CSC Summer Meeting 1)", CE, 114, on("2026-06-15")) ===
    "Civic Engagement Committee Meeting — Minutes (06/15/26)",
    canon("CE June 15 2026 (CSC Summer Meeting 1)", CE, 114, on("2026-06-15")),
);
check(
    // Filed under Internal Affairs by the senator who took them, which had it
    // published as that committee's minutes -- a meeting it was not.
    "minutes of a Senate meeting kept in a committee folder are named for the Senate",
    canon(
        "Demarri's Senate GBM Minutes - 9/8",
        "Senate/Committees/Internal Affairs/Senate Minutes",
        114,
        on("2026-09-08"),
    ) === "Senate General Body Meeting — Minutes (09/08/26)",
    canon(
        "Demarri's Senate GBM Minutes - 9/8",
        "Senate/Committees/Internal Affairs/Senate Minutes",
        114,
        on("2026-09-08"),
    ),
);
check(
    "a meeting Drive cannot date still gets the house style",
    canon("Senate GBM #23", GBM_AGENDAS, 113, null) ===
    "Senate General Body Meeting #23 — Agenda",
    canon("Senate GBM #23", GBM_AGENDAS, 113, null),
);
check("a bill is not a meeting and is not renamed", canon("Funding Bill Jay-Fil-a", "Senate/Bills") === null);
check(
    // Renaming it "Executive Board Meeting" would file a meeting with the
    // University's advisors as one of the Board's own.
    "an exec meeting with outsiders keeps its filename",
    canon("March 10 2025 Exec x Advisor Meeting", EXEC, 112) === null,
    canon("March 10 2025 Exec x Advisor Meeting", EXEC, 112),
);
for (const kind of ["notes.meeting", "minutes.committee"]) {
    const input = {
        id: "ksas-sac",
        title: "11/20 - KSAS Student Advisory Council",
        folderPath: "Senate/Committees/Internal Affairs/Committee Minutes",
        sessionNumber: 114,
        driveCreatedTime: on("2026-11-20"),
        kind,
        content: "a: math dept now requires 75% of course grade to be exams\n\nbraley: the policy is that 75% must be proctored",
    };
    check(
        `a university advisory council in a committee's folder keeps its filename (${kind})`,
        canonicalTitle(input) === null,
        canonicalTitle(input),
    );
}

console.log("\nrunning logs of meetings");

// Half the committees keep one file per meeting and half keep one file for all
// of them. Both are that committee's minutes, so both are named that way.
const logged = (title: string, folderPath: string, content: string, sessionNumber = 113) =>
    canonicalTitle({
        id: title,
        title,
        folderPath,
        sessionNumber,
        driveCreatedTime: null,
        content,
    });

const HSS_LOG = [
    "Committee on Health, Safety, and Sustainability MEETING \\#1 **7 SEPTEMBER 2025**",
    "ATTENDANCE",
    "Zoe Gaillard",
    "Committee on Health, Safety, and Sustainability MEETING \\#2 **14 SEPTEMBER 2025**",
    "ATTENDANCE",
    "Zaynab Mirza",
].join("\n");

check(
    "a whole session of meetings in one file is named for the committee and the session",
    logged("HSS Meeting Notes 2025-2026", "Senate/Committees/Health, Safety and Sustainability", HSS_LOG) ===
    "Health, Safety and Sustainability Committee Meeting — Minutes (113th Session)",
    logged("HSS Meeting Notes 2025-2026", "Senate/Committees/Health, Safety and Sustainability", HSS_LOG),
);
check(
    // The complaint that prompted the rule: one committee's minutes read as a
    // dated series while the next committee's kept whatever the author typed.
    "so it sits under the same name as the committee that files one per meeting",
    logged(
        "Civic Engagement Fall 2026 Weekly Minutes",
        CE,
        "# Meeting \\#1: September 3rd, 2026\n**Present**: JM\n# Meeting \\#2: September 10th, 2026\n**Present**: SB",
        114,
    ) === "Civic Engagement Committee Meeting — Minutes (114th Session)",
    logged(
        "Civic Engagement Fall 2026 Weekly Minutes",
        CE,
        "# Meeting \\#1: September 3rd, 2026\n**Present**: JM\n# Meeting \\#2: September 10th, 2026\n**Present**: SB",
        114,
    ),
);
check(
    "a file holding one meeting is dated instead, not stamped with a session",
    logged("CE Meeting Minutes - 7 September 2025", CE, "Date: 7 September 2025\nPresent: Chair") ===
    "Civic Engagement Committee Meeting — Minutes (09/07/25)",
    logged("CE Meeting Minutes - 7 September 2025", CE, "Date: 7 September 2025\nPresent: Chair"),
);
check(
    "a tracker the committee keeps is not its minutes",
    logged("CEC Initiatives Working Doc", CE, "Background:\n9/15 talk to the CSC\n10/2 draft it") === null,
);

console.log("\nstanding documents");

const standing = (title: string, sessionNumber = 114) =>
    canonicalTitle({
        id: title,
        title,
        folderPath: "Guiding Documents",
        sessionNumber,
        driveCreatedTime: null,
    });

check(
    "the bylaws are named for what they are and stamped with the session",
    standing("JHU SGA Bylaws 2026-2027") === "JHU SGA Bylaws (114th Session)",
    standing("JHU SGA Bylaws 2026-2027"),
);
check(
    "a dated constitution keeps the month it was adopted, not the session that holds the file",
    standing("SGA Constitution April 2026") === "JHU SGA Constitution (April 2026)" &&
        standing("Constitution Fall 2025", 113) === "JHU SGA Constitution (Fall 2025)",
    [standing("SGA Constitution April 2026"), standing("Constitution Fall 2025", 113)],
);
check(
    "a prior session's copy lines up beside it",
    standing("JHU SGA Bylaws", 112) === "JHU SGA Bylaws (112th Session)",
    standing("JHU SGA Bylaws", 112),
);
check(
    "the sort digit an officer typed to pin the file to the top is dropped",
    standing("2Official SGA Attendance Sheet (2026-2027)") ===
    "SGA Attendance Sheet (114th Session)",
    standing("2Official SGA Attendance Sheet (2026-2027)"),
);
check(
    "the roster and the contact list get one name each",
    standing("114th SGA Roster") === "SGA Roster (114th Session)" &&
    standing("114th email list") === "SGA Contact List (114th Session)",
    [standing("114th SGA Roster"), standing("114th email list")],
);
check(
    // The whole risk of the rule: an amendment is not the thing it amends.
    "a document that merely mentions the bylaws is left alone",
    standing("JHU SGA Bylaws (Amended April 2026)") === null &&
    standing("SGA Bylaws Omnibus Update 2026") === null &&
    standing("IA Revisions of JHU SGA Bylaws April 2024") === null,
    [
        standing("JHU SGA Bylaws (Amended April 2026)"),
        standing("SGA Bylaws Omnibus Update 2026"),
        standing("IA Revisions of JHU SGA Bylaws April 2024"),
    ],
);
check(
    "a copy is not presented as the session's own",
    standing("Copy of Constitution Updates 2025", 112) === null,
);

console.log("\ndates come from the meeting, not the file");

// The agenda is drafted the day before; the minutes are typed in the room.
const pair = standardTitles([
    {
        id: "agenda",
        title: "Senate GBM #13",
        folderPath: GBM_AGENDAS,
        sessionNumber: 113,
        driveCreatedTime: on("2025-11-03"),
    },
    {
        id: "minutes",
        title: "MINUTES of Senate GBM #13",
        folderPath: GBM_MINUTES,
        sessionNumber: 113,
        driveCreatedTime: on("2025-11-04"),
    },
]);

check(
    "both halves of one meeting show the meeting's date",
    pair.get("agenda") === "Senate General Body Meeting #13 — Agenda (11/04/25)" &&
    pair.get("minutes") === "Senate General Body Meeting #13 — Minutes (11/04/25)",
    [pair.get("agenda"), pair.get("minutes")],
);

const gbm4 = standardTitles([
    {
        id: "gbm4-agenda",
        title: "SGA GBM Agenda #4",
        folderPath: GBM_AGENDAS,
        sessionNumber: 114,
        driveCreatedTime: on("2026-04-02"),
        content:
            "**Senate General Body Meeting #4**\n" +
            "*September 15th, 2026 | 07:00 PM EST | BSC 404*\n\n" +
            "Second Reading\nS-B.114.09.08.2026-1 | The Accountability Act",
    },
]);

check(
    "an agenda title carries the meeting date from its header",
    gbm4.get("gbm4-agenda") === "Senate General Body Meeting #4 — Agenda (09/15/26)",
    gbm4.get("gbm4-agenda"),
);

const citing = standardTitles([
    {
        id: "gbm5-minutes",
        title: "MINUTES of Senate GBM #5",
        folderPath: GBM_MINUTES,
        sessionNumber: 114,
        driveCreatedTime: on("2026-09-22"),
        content: "Present: everyone\n\nThe Senate passed S-B.114.09.08.2026-1 | The Accountability Act.",
    },
]);

check(
    "a bill number cited in minutes does not date the meeting",
    citing.get("gbm5-minutes") === "Senate General Body Meeting #5 — Minutes (09/22/26)",
    citing.get("gbm5-minutes"),
);

console.log("\ncollisions");

const documents = [
    {
        id: "bylawsA",
        title: "JHU SGA Bylaws 2026-2027",
        folderPath: "Guiding Documents",
        sessionNumber: 114,
        driveCreatedTime: null,
    },
    {
        id: "bylawsB",
        title: "JHU SGA Bylaws 2026-2027",
        folderPath: "Guiding Documents",
        sessionNumber: 114,
        driveCreatedTime: null,
    },
    {
        id: "gbm23a",
        title: " Senate GBM #23",
        folderPath: GBM_AGENDAS,
        sessionNumber: 113,
        driveCreatedTime: on("2026-03-10"),
    },
    {
        id: "gbm23m",
        title: "MINUTES of Senate GBM #23",
        folderPath: GBM_MINUTES,
        sessionNumber: 113,
        driveCreatedTime: on("2026-03-10"),
    },
];

const titles = standardTitles(documents);

check(
    // Both canonicalise to "JHU SGA Bylaws (114th Session)", so neither may:
    // naming them alike would assert the two files are one document.
    "two documents that would share a name keep their own filenames",
    titles.get("bylawsA") === "JHU SGA Bylaws 2026-2027" &&
    titles.get("bylawsB") === "JHU SGA Bylaws 2026-2027",
    [titles.get("bylawsA"), titles.get("bylawsB")],
);
check(
    "an unambiguous pair is still renamed",
    titles.get("gbm23a") === "Senate General Body Meeting #23 — Agenda (03/10/26)" &&
    titles.get("gbm23m") === "Senate General Body Meeting #23 — Minutes (03/10/26)",
    [titles.get("gbm23a"), titles.get("gbm23m")],
);
check(
    "every document gets some title",
    documents.every((document) => (titles.get(document.id) ?? "").length > 0),
);


console.log("\nnumbered committee archive folders");
for (const [title, folderPath, expected] of [
    ["Civic Engagement Fall 2026 Weekly Minutes", "05_Committees/Civic Engagement", "Civic Engagement Committee Meeting — Minutes (114th Session)"],
    ["AA Meeting 10-31-26", "05_Committees/Academic Affairs/Minutes", "Academic Affairs Committee Meeting — Minutes (10/31/26)"],
    ["Academic Affairs Committee Meeting Minute", "05_Committees/Academic Affairs/Minutes", "Academic Affairs Committee Meeting — Minutes"],
    ["CSO minutes 10-7-26", "05_Committees/Student Organizations", "Student Organizations Committee Meeting — Minutes (10/07/26)"],
    ["Student Services Meeting Mins (ALL)", "05_Committees/Student Services/Meeting Minutes", "Student Services Committee Meeting — Minutes (114th Session)"],
] as const) {
    check(title, canon(title, folderPath, 114) === expected, canon(title, folderPath, 114));
}
check("numbered committee folders support content-proven logs",
    logged("Weekly Minutes", "05_Committees/Academic Affairs/Minutes",
        "Date: 9/1/2026\nPresent: Chair\nDate: 9/8/2026\nPresent: Chair", 114) ===
        "Academic Affairs Committee Meeting — Minutes (114th Session)");
check("personal folders do not become committee records",
    canon("AA Meeting 10-31-26", "05_Committees/Academic Affairs/Alex", 114) === null);
check("outside meetings retain their descriptive names",
    canon("Academic Affairs Meeting with Dean Minutes", "05_Committees/Academic Affairs/Minutes", 114) === null);


check("HSS academic-year notes in the numbered archive get a session title",
    canon("HSS Meeting Notes 2026-2027", "05_Committees/Health, Safety, and Sustainability/Minutes", 114) ===
        "Health, Safety and Sustainability Committee Meeting — Minutes (114th Session)");
check("HSS annual notes preserve the year range when the session is unknown",
    canonicalTitle({id: "hss-unknown", title: "HSS Meeting Notes 2026-2027",
        folderPath: "05_Committees/Health, Safety, and Sustainability/Minutes", sessionNumber: null}) ===
        "Health, Safety and Sustainability Committee Meeting — Minutes (2026–2027)");
check("HSS project notes keep their descriptive title",
    canon("HSS Project Notes 2026-2027", "05_Committees/Health, Safety, and Sustainability/Minutes", 114) === null);
check("HSS notes in personal folders are not committee collections",
    canon("HSS Meeting Notes 2026-2027", "05_Committees/Health, Safety, and Sustainability/Alex", 114) === null);

console.log("\ncommittee filenames the archive actually uses");
const AA_113 = "10_Transitions & Archives/113th SGA Master Folder 2025-2026/Senate/Committees/Academic Affairs";
check("an underscored date names the meeting",
    canon("AA fa25 minutes 10_28_25.docx", AA_113, 113, on("2026-02-25")) ===
        "Academic Affairs Committee Meeting — Minutes (10/28/25)",
    canon("AA fa25 minutes 10_28_25.docx", AA_113, 113, on("2026-02-25")));
const CSO_111 = "SGA Senate/Committees/Student Organizations";
check("a committee's own GBM is the committee's meeting, not the Senate's",
    canon("CSO GBM #1 Minutes", CSO_111, 111, on("2023-09-10")) ===
        "Student Organizations Committee Meeting #1 — Minutes (09/10/23)",
    canon("CSO GBM #1 Minutes", CSO_111, 111, on("2023-09-10")));
check("a Senate GBM filed in a committee folder is still the Senate's",
    canon("Demarri's Senate GBM Minutes - 9/8", "Senate/Committees/Internal Affairs/Senate Minutes", 114, on("2026-09-08")) ===
        "Senate General Body Meeting — Minutes (09/08/26)");
check("an unnumbered CSO GBM file still gets the committee's name",
    canonicalTitle({ id: "cso", title: "CSO GBM Minutes", folderPath: CSO_111, sessionNumber: 111, datedAt: on("2023-11-12") }) ===
        "Student Organizations Committee Meeting — Minutes (11/12/23)");

check("a caucus's numbered meeting is the caucus's, not the Senate's",
    canon("DC Meeting Minutes #3", "111th SGA Master Folder (2023-24)/SGA Senate/Caucuses/Disability Caucus", 111, on("2023-12-09")) ===
        "Disability Caucus Meeting #3 — Minutes (12/09/23)",
    canon("DC Meeting Minutes #3", "111th SGA Master Folder (2023-24)/SGA Senate/Caucuses/Disability Caucus", 111, on("2023-12-09")));
check("a caucus keeps the ampersand in its name",
    canon("10/26 Meeting #1", "SGA Senate/Caucuses/Women & Gender Minority Caucus/Minutes", 111, on("2023-10-27")) ===
        "Women & Gender Minority Caucus Meeting #1 — Minutes (10/26/23)",
    canon("10/26 Meeting #1", "SGA Senate/Caucuses/Women & Gender Minority Caucus/Minutes", 111, on("2023-10-27")));

const uploaded = standardTitles([1, 2, 3, 5].map((number) => ({
    id: `sp26-${number}`,
    title: `AA sp26 minutes ${number}.pdf`,
    folderPath: AA_113,
    sessionNumber: 113,
    driveCreatedTime: number === 5 ? on("2026-03-11") : on("2026-02-25"),
})));
check("a day several meetings were uploaded on dates none of them",
    uploaded.get("sp26-1") === "Academic Affairs Committee Meeting #1 — Minutes" &&
        uploaded.get("sp26-3") === "Academic Affairs Committee Meeting #3 — Minutes",
    [uploaded.get("sp26-1"), uploaded.get("sp26-3")]);
check("a file made alone still borrows Drive's date",
    uploaded.get("sp26-5") === "Academic Affairs Committee Meeting #5 — Minutes (03/11/26)",
    uploaded.get("sp26-5"));

const historical = { id: 'historical', title: 'h_s meeting 2 agenda', kind: 'minutes.committee',
    folderPath: 'Historical Documents/2016-2017/Health _ Safety', sessionNumber: 104,
    datedAt: on('2016-09-22'), content: 'Health and Safety Committee 2016-2017\n\nMeeting #2\n\nThursday, September 22, 2016' };
check('historical committee headings use the modern format without renaming the committee',
    canonicalTitle(historical) === 'Health and Safety Committee Meeting #2 — Agenda (09/22/16)');
check('a historical meeting does not require a session key for its display title',
    canonicalTitle({ ...historical, sessionNumber: null }) === 'Health and Safety Committee Meeting #2 — Agenda (09/22/16)');
check('an underscore date is never a meeting number',
    canonicalTitle({ ...historical, title: '10_07_16', datedAt: on('2016-10-07'), content: 'Committee on Student Organizations 2016-17\nAgenda and Minutes\n10/07/16' }) ===
        'Student Organizations Committee Meeting — Agenda and Minutes (10/07/16)');
check('a historical class council retains its cohort',
    canonicalTitle({ ...historical, kind: 'minutes.class_council', title: '10_17_18 Agenda', datedAt: on('2018-10-17'), content: 'Class of 2021 Council Meeting\n10/17/18 Agenda' }) ===
        'Class of 2021 Council Meeting — Agenda (10/17/18)');
check('historical templates retain their distinction', canonicalTitle({ ...historical, title: 'Copy of Civic Engagement Meeting #XX (XX_XX_XX)' }) === null);

console.log("\na reviewed correction keeps its name beside a copy printing the same title");
const aiResolution = "Senate\nA Resolution To Declare the Formal Opinion of the SGA\nEquitable Access to AI Tools\nIntroduced by: Senator Isaac Zhang";
const aiCopies = standardTitles([
    { id: "passed", driveFileId: "1FnFbaEe2xZcfdVdJt3jpiHQkoJu__NBy", kind: "resolution", sessionNumber: 114,
        title: "SGA Resolution - Equitable Access to AI Tools revised.docx", folderPath: "03_Legislation/Bills_Passed", content: aiResolution },
    { id: "secretary", driveFileId: "1YKqr3xMztlRyHOmbNOaCalYbNV1ghGbj", kind: "resolution", sessionNumber: 114,
        title: "SGA Resolution - Equitable Access to AI Tools 10.27.26.docx", folderPath: "04_Executive Branch/Secretary", content: aiResolution },
]);
check(
    "the corrected copy is named and the other copy keeps its filename",
    aiCopies.get("passed") === "Equitable Access to AI Tools" &&
    aiCopies.get("secretary") === "SGA Resolution - Equitable Access to AI Tools 10.27.26",
    [aiCopies.get("passed"), aiCopies.get("secretary")],
);

// GBM #9's header was copied forward from 10/13; the user confirmed 10/20.
const gbm9 = { id: "gbm9", driveFileId: "1eNX_J_J1joa_uuhBMnhi9cwU91rC5Q1639RzSr_wUDs", kind: "minutes.senate",
    title: "MINUTES of Senate GBM #9", folderPath: GBM_MINUTES, sessionNumber: 114, content: "Senate GBM #9\n10/13/26" };
const reviewedGbm9 = standardTitles([{ ...gbm9, aiNormalizedTitle: "Senate Meeting #9 — Minutes (10/13/26)",
    aiTitleSourceHash: minuteTitleSourceHash(gbm9) }]);
check(
    "a reviewed correction outranks an accepted minute title",
    acceptedMinuteTitle({ ...gbm9, aiNormalizedTitle: "Senate Meeting #9 — Minutes (10/13/26)", aiTitleSourceHash: minuteTitleSourceHash(gbm9) }) !== null &&
    reviewedGbm9.get("gbm9") === "Senate General Body Meeting #9 — Minutes (10/20/26)",
    reviewedGbm9.get("gbm9"),
);
console.log(failures === 0 ? "\nall checks passed" : `\n${failures} failure(s)`);
process.exitCode = failures === 0 ? 0 : 1;
