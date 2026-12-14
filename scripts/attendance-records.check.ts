/**
 * Checks the attendance workbook's later tabs are read as per-meeting
 * registers: each tab to the right body, empty template columns dropped,
 * group rows kept as headings, and non-register tabs ignored.
 *
 * The fixture is trimmed from "Official SGA Attendance Sheet (2026-2027)".
 */
import {
    meetingLabel,
    parseAttendanceRegisters,
    isPracticeSheetName,
} from "../lib/attendance-records";

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown) {
    if (condition) {
        console.log(`  ok   ${label}`);
    } else {
        failures += 1;
        console.log(`  FAIL ${label}`, detail ?? "");
    }
}

const WORKBOOK = [
    "Jason Yu,Totals,GBM,Exec",
    "Excused,0.0,0.0,0.0",
    "\fGBM",
    ",,,Total Excused,Total Unexcused,9/1/2026,9/8/2026,Dec 3 (Constituency Cafe),5/12/2026",
    "Exec,,,5,1,7,8,6,0",
    "Jason,Yu,President,0,0,Present,Present",
    "Senators,,,21.5,10.5,22,16.5,20,0",
    "Kai,Martin,Sophomore class senator,0.5,0,Present,Half Excused,Present",
    "Omotola,Alaofin,Ksas,2,1,Excused,Unexcused,Incentive",
    "\fEB",
    "-",
    "Name,,,Total Excused,Total Unexcused,4/8/2026",
    "Exec,,,,,7",
    "Jason,Yu,President,0,0,Present",
    "Totals:,,,4,0",
    "\fJC",
    "Name,,,Total Excused,Total Unexcused",
    "Judiciary,,,0,0",
    "Felix,Titre,Chief Justice,0,0",
    "CSE,,,0,0",
    "Sajiv,Harikrishnan,CSE Chair,0,0",
    "\fFinance(D)",
    "Name,,,Total Excused,Total Unexcused,9/1/2026,,1/27/2026",
    "Finance,,Position,,,9,0,0",
    "Peter,Tarpley,Chair,0,0,Present",
    "Yash Gupta (Removed),,,0,0",
    "Yash,Gupta,Member",
    "\fProgrammingCouncil",
    "Name,,Total Excused,Total Unexcused",
    "Chair of Programming,,0,0,0",
    "Tim,Huang,0,0",
    "\fPC",
    "Name,,,Total Excused,Total Unexcused,ADD DATE",
    "Programming,,Position,,,0",
    "Grace,Guan,Chair,0,0",
    "\fInauguration",
    "Name,,,Inauguration",
    "Stone,Meng,President,Inaugurated",
    "\fAA (D)",
    "Name,,,Total Excused,Total Unexcused,9/5/2026,3/13/2026",
    "Academic Affairs,,Position,,,7,0",
    "Isaac,Zhang,Chair,0,0,Present,,,,Tarini",
].join("\n");

const registers = parseAttendanceRegisters(WORKBOOK);
const keys = registers.map((register) => register.key);

console.log("attendance registers");
const filtered = parseAttendanceRegisters(WORKBOOK, (name) => name === "Kai Martin");
check("only bodies with directory members remain", filtered.length === 1 && filtered[0]?.key === "gbm");
check("Jason Yu is omitted while the listed senator keeps his marks",
    filtered[0]?.rows.length === 1 && filtered[0].rows[0]?.name === "Kai Martin" &&
    filtered[0].rows[0].marks.join() === "present,half-excused,present");
check("an empty directory shows nobody", parseAttendanceRegisters(WORKBOOK, () => false).length === 0);
check(
    "bodies come out executive, then legislative (GBM first), then judiciary",
    JSON.stringify(keys) ===
        JSON.stringify([
            "executive-board",
            "programming",
            "gbm",
            "committee:academic-affairs",
            "committee:finance",
            "judiciary",
        ]),
    keys,
);
check("the roster tab and the inauguration list are not registers", !keys.includes("inauguration"));

const gbm = registers.find((register) => register.key === "gbm")!;
check(
    "a meeting nobody is marked for is dropped, and headings are tidied",
    JSON.stringify(gbm.meetings) === JSON.stringify(["9/1", "9/8", "12/3 (Constituency Cafe)"]),
    gbm.meetings,
);
check(
    "group rows become headings over their members",
    gbm.rows.map((row) => row.group).join() === "Exec,Senators,Senators",
    gbm.rows.map((row) => row.group),
);
const omotola = gbm.rows.find((row) => row.name === "Omotola Alaofin")!;
check(
    "marks are read per meeting",
    JSON.stringify(omotola.marks) === JSON.stringify(["excused", "unexcused", "incentive"]),
    omotola.marks,
);
check("the sheet's totals are kept", omotola.excused === 2 && omotola.unexcused === 1);
check("school abbreviations are capitalised", omotola.position === "KSAS", omotola.position);
check(
    "a member who joined later is blank before they joined",
    JSON.stringify(gbm.rows.find((row) => row.name === "Jason Yu")!.marks) ===
        JSON.stringify(["present", "present", null]),
);

const finance = registers.find((register) => register.key === "committee:finance")!;
check("removed members are left out", finance.rows.every((row) => !/removed/i.test(row.name)));
check("a body with one group does not repeat it as a heading", finance.rows.every((row) => row.group === null));
check("a member with nothing recorded still appears", finance.rows.some((row) => row.name === "Yash Gupta"));

const programming = registers.find((register) => register.key === "programming")!;
check("of two tabs for one body, the later wins a tie", programming.tab === "PC", programming.tab);

const judiciary = registers.find((register) => register.key === "judiciary")!;
check("a register with no meetings yet still lists its members", judiciary.meetings.length === 0 && judiciary.rows.length === 2);
check("the Judiciary keeps CSE as its own group", judiciary.rows[1]!.group === "CSE");

const aa = registers.find((register) => register.key === "committee:academic-affairs")!;
check("notes past the last heading are not read as meetings", aa.meetings.join() === "9/5", aa.meetings);

console.log("meeting labels");
check("9/1/2026", meetingLabel("9/1/2026") === "9/1");
check("8.04", meetingLabel("8.04") === "8/4");
check("Sept 17", meetingLabel("Sept 17") === "9/17");

console.log("practice sheets");
check("demo copy", isPracticeSheetName("DEMO / TESTING Official SGA Attendance Sheet (2026-2027)"));
check("real sheet", !isPracticeSheetName("2Official SGA Attendance Sheet (2026-2027)"));

if (failures > 0) {
    console.log(`\n${failures} failure(s)`);
    process.exit(1);
}
