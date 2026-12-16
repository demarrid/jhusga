"use server";

import { listedOnly } from "@/lib/document-listing";
import { unstable_cache } from "next/cache";

import { SESSION_NUMBER } from "@/config/session";
import { ARCHIVE_CACHE_TAG, DIRECTORY_CACHE_SECONDS } from "@/lib/archive-cache";
import { isAttendanceSheetName } from "@/lib/attendance";
import {
    isPracticeSheetName,
    parseAttendanceRegisters,
    type AttendanceRow,
    type AttendanceTable,
} from "@/lib/attendance-records";
import { nameKey } from "@/lib/contributors";
import { demoModeEnabled } from "@/lib/data-mode";
import { isEmptySeat } from "@/lib/directory";
import { prisma } from "@/lib/prisma";
import { getContactDirectory } from "@/server/contact";

export type AttendancePerson = AttendanceRow & { id: string | null };

export type AttendanceRegister = Omit<AttendanceTable, "rows"> & {
    rows: AttendancePerson[];
};

export type AttendanceSource = {
    id: string;
    href: string;
    title: string;
    modified: string | null;
};

export type SessionAttendance = {
    sessionNumber: number;
    source: AttendanceSource | null;
    registers: AttendanceRegister[];
};

const cachedAttendance = unstable_cache(loadAttendance, ["session-attendance-v2"], {
    tags: [ARCHIVE_CACHE_TAG],
    revalidate: DIRECTORY_CACHE_SECONDS,
});

export async function getSessionAttendance(
    session: number = SESSION_NUMBER,
): Promise<SessionAttendance> {
    if (demoModeEnabled()) return { sessionNumber: session, source: null, registers: [] };
    return cachedAttendance(session);
}

/**
 * The session's attendance workbook, found the way the contact directory finds
 * its roster: the newest spreadsheet in the session whose name says it is the
 * attendance sheet, leaving out copies and the demo/testing drafts.
 */
async function loadAttendance(session: number): Promise<SessionAttendance> {
    const candidates = await prisma.document.findMany({
        where: {
            sessionNumber: session,
            ...listedOnly(),
            kind: "attendance",
            title: { contains: "attendance", mode: "insensitive" },
        },
        select: {
            id: true,
            slug: true,
            title: true,
            displayTitle: true,
            content: true,
            driveModifiedTime: true,
        },
        orderBy: { driveModifiedTime: "desc" },
    });

    const { members } = await getContactDirectory(session);
    const ids = new Map(
        members.filter((member) => !isEmptySeat(member.name)).map((member) => [nameKey(member.name), member.id]),
    );
    const inDirectory = (name: string) => ids.has(nameKey(name));

    const workbooks = candidates
        .filter((doc) => isAttendanceSheetName(doc.title) && !isPracticeSheetName(doc.title))
        .map((doc) => ({ doc, registers: parseAttendanceRegisters(doc.content, inDirectory) }))
        .filter(({ registers }) => registers.length > 0);

    const chosen = workbooks[0];
    if (!chosen) return { sessionNumber: session, source: null, registers: [] };

    return {
        sessionNumber: session,
        source: {
            id: chosen.doc.id,
            href: `/documents/${chosen.doc.slug ?? chosen.doc.id}`,
            title: chosen.doc.displayTitle || chosen.doc.title,
            modified: chosen.doc.driveModifiedTime?.toISOString() ?? null,
        },
        registers: chosen.registers.map((table) => ({
            ...table,
            rows: table.rows.map((row) => ({ ...row, id: ids.get(nameKey(row.name)) ?? null })),
        })),
    };
}
