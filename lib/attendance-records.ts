import { SHEET_BREAK, parseCsvLine } from "@/lib/csv";
import { COMMITTEE_CODES } from "@/lib/attendance";

/**
 * Reading attendance meeting by meeting off the attendance workbook.
 *
 * The first tab of "Official SGA Attendance Sheet" is the seat roster that
 * lib/attendance.ts reads. Every later tab is one body's register, kept by
 * that body's secretary in the same shape:
 *
 *   Name,,,Total Excused,Total Unexcused,9/1/2026,9/8/2026,...   <- header
 *   Exec,,,5,1,7,8,...                                            <- group row
 *   Jason,Yu,President,0,0,Present,Present,...                     <- a member
 *   Totals:,,,4,0                                                  <- tally
 *
 * Tabs are named by abbreviation ("GBM", "EB", "Finance(D)", "IA (D)"), and
 * the same body sometimes has two tabs, one of them a stale template. Columns
 * are carried over from previous years' templates with nobody marked in them,
 * so a date column is kept only when somebody's attendance is recorded in it.
 *
 * Tabs with no "Total Excused" header -- the roster, the inauguration list,
 * the incentive tracker, the retreat sign-in -- are not registers and are
 * skipped.
 */

export type AttendanceBranch = "executive" | "legislative" | "judiciary";

export type AttendanceMark =
    | "present"
    | "excused"
    | "unexcused"
    | "half-excused"
    | "half-unexcused"
    | "incentive";

const MARKS: Record<string, AttendanceMark> = {
    present: "present",
    excused: "excused",
    unexcused: "unexcused",
    "half excused": "half-excused",
    "half unexcused": "half-unexcused",
    incentive: "incentive",
};

export type AttendanceRow = {
    name: string;
    /** The position column as the sheet writes it, if the tab has one. */
    position: string | null;
    /** The group row above this member, e.g. "Exec" or "Senators". */
    group: string | null;
    /** One mark per kept meeting; null where nothing is recorded. */
    marks: (AttendanceMark | null)[];
    /** The sheet's own totals, which count half and incentive absences. */
    excused: number | null;
    unexcused: number | null;
};

export type AttendanceTable = {
    /** Stable key for the body, e.g. "gbm" or "committee:finance". */
    key: string;
    branch: AttendanceBranch;
    label: string;
    /** The workbook tab it was read from. */
    tab: string;
    /** Meeting column headings, as written on the sheet. */
    meetings: string[];
    rows: AttendanceRow[];
};

type Body = { key: string; branch: AttendanceBranch; label: string; order: number };

const COMMITTEES = [...new Set(Object.values(COMMITTEE_CODES))].sort((a, b) =>
    a.localeCompare(b),
);

/** The body a tab is the register of, or null when it is not one we show. */
export function bodyForTab(tab: string): Body | null {
    const key = tab
        .toLowerCase()
        .replace(/\([^)]*\)/g, "")
        .replace(/[^a-z]/g, "");

    switch (key) {
        case "eb":
        case "exec":
        case "executive":
        case "executiveboard":
            return { key: "executive-board", branch: "executive", label: "Executive Board", order: 0 };
        case "pc":
        case "programming":
        case "programmingcouncil":
        case "programmingcouncils":
            return { key: "programming", branch: "executive", label: "Programming Council", order: 1 };
        case "gbm":
        case "senate":
        case "generalbody":
        case "generalbodymeeting":
            return { key: "gbm", branch: "legislative", label: "Senate General Body Meeting", order: 0 };
        case "jc":
        case "judiciary":
        case "judicial":
        case "judicialcouncil":
            return { key: "judiciary", branch: "judiciary", label: "Judiciary", order: 0 };
    }

    const committee = COMMITTEE_CODES[key];
    if (committee) {
        return {
            key: `committee:${committee.toLowerCase().replace(/[^a-z]+/g, "-")}`,
            branch: "legislative",
            label: `${committee} Committee`,
            order: 1 + COMMITTEES.indexOf(committee),
        };
    }

    return null;
}

function normalise(text: string): string {
    return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function markFrom(cell: string | undefined): AttendanceMark | null {
    return MARKS[normalise(cell ?? "")] ?? null;
}

function numberFrom(cell: string | undefined): number | null {
    const text = (cell ?? "").trim();
    if (!text) return null;
    const value = Number(text);
    return Number.isFinite(value) ? value : null;
}

/** "Ksas" and "wse" are how the sheet sometimes writes the schools. */
function tidyPosition(text: string): string | null {
    const clean = text.replace(/\s+/g, " ").trim();
    if (!clean) return null;
    if (/^(?:ksas|wse|cse|fli)$/i.test(clean)) return clean.toUpperCase();
    return clean.charAt(0).toUpperCase() + clean.slice(1);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * A meeting heading in one style: "9/1/2026", "8.04" and "Sept 3" read as
 * "9/1", "8/4" and "9/3". A note after the date, as in "Dec 3 (Constituency
 * Cafe)", is kept; anything that is not a date is kept as written.
 */
export function meetingLabel(heading: string): string {
    const clean = heading.replace(/\s+/g, " ").trim();
    const numeric = clean.match(/^(\d{1,2})[/.](\d{1,2})(?:[/.]\d{2,4})?(.*)$/);
    if (numeric) return `${Number(numeric[1])}/${Number(numeric[2])}${numeric[3]}`;

    const named = clean.match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s*\d{4})?(.*)$/i);
    const month = named ? MONTHS.indexOf(named[1]!.toLowerCase()) : -1;
    if (named && month !== -1) return `${month + 1}/${Number(named[2])}${named[3]}`;

    return clean;
}

/** One tab's register, or null when the tab is not a register at all. */
export function parseRegister(
    tab: string,
    text: string,
    includeMember?: (name: string) => boolean,
): AttendanceTable | null {
    const body = bodyForTab(tab);
    if (!body) return null;

    const rows = text.split(/\r?\n/).map(parseCsvLine);
    const headerAt = rows.findIndex((row) => row.some((cell) => normalise(cell) === "total excused"));
    if (headerAt === -1) return null;

    const header = rows[headerAt]!;
    const excusedCol = header.findIndex((cell) => normalise(cell) === "total excused");
    const unexcusedCol = header.findIndex((cell) => normalise(cell) === "total unexcused");
    const firstMeeting = Math.max(excusedCol, unexcusedCol) + 1;
    const hasPosition = excusedCol >= 3;

    type Raw = { row: AttendanceRow; cells: string[] };
    const members: Raw[] = [];
    let group: string | null = null;

    for (const cells of rows.slice(headerAt + 1)) {
        const first = (cells[0] ?? "").trim();
        const last = (cells[1] ?? "").trim();
        if (!first || /^totals?:?$/i.test(first) || first.length < 2) continue;

        // "Yash Gupta (Removed)" left the body; there is nothing to show.
        if (/\(removed\)/i.test(first)) continue;

        if (!last) {
            // A group row ("Exec", "Senators", "Finance,,Position", "CSE").
            group = first;
            continue;
        }

        const name = `${first} ${last}`.replace(/\s+/g, " ").trim();
        if (includeMember && !includeMember(name)) continue;

        members.push({
            cells,
            row: {
                name,
                position: hasPosition ? tidyPosition(cells[2] ?? "") : null,
                group,
                marks: [],
                excused: numberFrom(cells[excusedCol]),
                unexcused: unexcusedCol === -1 ? null : numberFrom(cells[unexcusedCol]),
            },
        });
    }

    // Keep a meeting only when its heading is there and somebody is marked.
    const kept: number[] = [];
    for (let col = firstMeeting; col < header.length; col += 1) {
        if (!header[col]?.trim()) continue;
        if (members.some(({ cells }) => markFrom(cells[col]) !== null)) kept.push(col);
    }

    for (const member of members) {
        member.row.marks = kept.map((col) => markFrom(member.cells[col]));
    }

    // A group heading that is just the body's own name says nothing.
    const groups = new Set(members.map(({ row }) => row.group));
    if (groups.size === 1) for (const { row } of members) row.group = null;

    return {
        key: body.key,
        branch: body.branch,
        label: body.label,
        tab,
        meetings: kept.map((col) => meetingLabel(header[col]!)),
        rows: members.map(({ row }) => row),
    };
}

function recorded(table: AttendanceTable): number {
    return table.rows.reduce((sum, row) => sum + row.marks.filter(Boolean).length, 0);
}

/**
 * Every register in a stored workbook, one per body, in the order the page
 * shows them: Executive, then the Senate's general body and its committees,
 * then the Judiciary. When two tabs claim one body, the one with more
 * attendance recorded wins, and on a tie the later tab.
 */
export function parseAttendanceRegisters(
    content: string,
    includeMember?: (name: string) => boolean,
): AttendanceTable[] {
    const tabs = content.split(`\n${SHEET_BREAK}`).slice(1);
    const byBody = new Map<string, { table: AttendanceTable; order: number }>();

    for (const chunk of tabs) {
        const breakAt = chunk.indexOf("\n");
        const name = (breakAt === -1 ? chunk : chunk.slice(0, breakAt)).trim();
        const body = bodyForTab(name);
        if (!body) continue;

        const table = parseRegister(name, breakAt === -1 ? "" : chunk.slice(breakAt + 1), includeMember);
        if (!table || table.rows.length === 0) continue;

        const held = byBody.get(table.key);
        if (!held || recorded(table) >= recorded(held.table)) {
            byBody.set(table.key, { table, order: body.order });
        }
    }

    const branchOrder: Record<AttendanceBranch, number> = {
        executive: 0,
        legislative: 1,
        judiciary: 2,
    };

    return [...byBody.values()]
        .sort(
            (a, b) =>
                branchOrder[a.table.branch] - branchOrder[b.table.branch] || a.order - b.order,
        )
        .map(({ table }) => table);
}

/**
 * Whether a workbook is a draft rather than the register: the archive holds
 * "DEMO / TESTING Official SGA Attendance Sheet" beside the real one.
 */
export function isPracticeSheetName(title: string): boolean {
    return /\b(?:demo|test|testing|practice|template)\b/i.test(title) || /^\s*copy of\b/i.test(title);
}
