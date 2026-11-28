import archivePrecision from "@/config/archive-date-precision.json";
import { normalizedDateDay, normalizedDateLabel, normalizedDateMachine, normalizedDateNote } from "@/lib/document-date-value";
/**
 * Dates as the site shows them.
 *
 * The timezone is pinned to Baltimore rather than left to the machine doing
 * the rendering. Drive stores UTC instants, and a document filed at 9pm on a
 * Tuesday would otherwise be dated Wednesday on a server running in UTC --
 * which matters here, because a meeting date is often the whole point of the
 * document.
 */
const ZONE = "America/New_York";

/** "September 8, 2026". For anywhere a reader reads the date as a date. */
export function formatDate(date: Date | null | undefined): string | null {
    if (!date) return null;

    return date.toLocaleDateString("en-US", {
        timeZone: ZONE,
        year: "numeric",
        month: "long",
        day: "numeric",
    });
}

/** "Sep 8, 2026". For listings, where the date sits beside other metadata. */
export function formatDateShort(date: Date | null | undefined): string | null {
    if (!date) return null;

    return date.toLocaleDateString("en-US", {
        timeZone: ZONE,
        year: "numeric",
        month: "short",
        day: "numeric",
    });
}

/** "April 2026". For an edition of a governing document. */
export function formatMonthYear(date: Date | null | undefined): string | null {
    if (!date) return null;

    return date.toLocaleDateString("en-US", {
        timeZone: ZONE,
        year: "numeric",
        month: "long",
    });
}

/**
 * "09/08/26". For the date a standardised title carries, where the whole
 * point is that every title in a listing is the same width and sorts by eye.
 */
export function formatDateNumeric(date: Date | null | undefined): string | null {
    if (!date) return null;

    return date.toLocaleDateString("en-US", {
        timeZone: ZONE,
        year: "2-digit",
        month: "2-digit",
        day: "2-digit",
    });
}

/** The pieces of a document a listing reads a date off. */
export type DatedDocument = {
    /** The date the document states, when it states one. */
    datedAt: Date | null;
    driveCreatedTime: Date | null;
    driveModifiedTime: Date | null;
};

/**
 * The date a document is filed under.
 *
 * What the document says about itself first, and only then what Drive says.
 * A bill copied from last year's template has a createdTime from last July,
 * so Drive is the answer of last resort rather than the first one.
 */
export function listedDate(document: DatedDocument): Date | null {
    return document.datedAt ?? document.driveCreatedTime ?? document.driveModifiedTime;
}

/**
 * The date a document was last touched.
 *
 * Drive's modified time first here, the opposite way round from `listedDate`:
 * a bill filed in September and amended last night is news last night, even
 * though it is still filed under September. Documents Drive has never
 * reported a modification for fall back to the date they are filed under.
 */
export function updatedDate(document: DatedDocument): Date | null {
    return document.driveModifiedTime ?? listedDate(document);
}

/**
 * Most recently updated first, which is the order a record is read in.
 *
 * Someone opening the listing wants what has moved this week, not the
 * constitution that has sat at the top of the alphabet since 2019. Documents
 * the archive cannot date sink below the ones it can, rather than being dated
 * zero and taking the bottom of the list in a random order.
 */
export function byRecentlyUpdatedFirst<T extends DatedDocument & { title: string }>(
    left: T,
    right: T,
): number {
    const a = updatedDate(left);
    const b = updatedDate(right);

    if (a && b && a.getTime() !== b.getTime()) return b.getTime() - a.getTime();
    if (a && !b) return -1;
    if (b && !a) return 1;

    return left.title.localeCompare(right.title, undefined, { sensitivity: "base" });
}

/** "September 8, 2026 at 9:14 PM". For hover text, where precision is cheap. */
export function formatDateTime(date: Date | null | undefined): string | null {
    if (!date) return null;

    return date.toLocaleString("en-US", {
        timeZone: ZONE,
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
    });
}

/** Source-supported partial dates; sorting anchors do not imply an exact day. */
export const ARCHIVE_DATE_PRECISION: Record<string, {label:string;precision:string;date:string;until?:string;sourceKey:string}> = archivePrecision;
export const DOCUMENT_DATE_LABELS: Record<string,string> = Object.fromEntries(Object.entries(ARCHIVE_DATE_PRECISION).map(([id,value])=>[id,value.label]));
export function archivePartialDateISO(id:string):string|undefined {const value=ARCHIVE_DATE_PRECISION[id];return value?.date.slice(0,value.precision==='year'||value.precision==='approximate'?4:7);}

export type ShownDate = { text: string; dateTime: string; note: string | null };

/**
 * The date a reader should see.
 *
 * An applied AI value keeps its precision: a year stays a year, and a session
 * filing stays that academic-year range. Reviewed archive labels do the same.
 * Only an exact day is formatted as a calendar date.
 */
export function documentDateText(
    document: { id: string; datedAt?: Date | null; aiDateValue?: string | null },
    style: "long" | "short" = "long",
): ShownDate | null {
    // A reviewed circa range outranks a single AI year: the year is only its sort anchor.
    const circa = ARCHIVE_DATE_PRECISION[document.id];
    if (circa?.precision === "approximate") {
        return { text: circa.label, dateTime: archivePartialDateISO(document.id) ?? circa.date, note: "Approximate: estimated from the text; the source is undated." };
    }
    const value = document.aiDateValue?.trim() ?? "";
    const day = value ? normalizedDateDay(value) : null;
    const partial = value && !day ? normalizedDateLabel(value) : null;
    if (day || partial) {
        return {
            text: day ? (style === "short" ? formatDateShort(day) : formatDate(day))! : partial!,
            dateTime: normalizedDateMachine(value) ?? day?.toISOString() ?? value,
            note: normalizedDateNote(value),
        };
    }
    const archived = DOCUMENT_DATE_LABELS[document.id];
    if (archived) {
        return {
            text: archived,
            dateTime: archivePartialDateISO(document.id) ?? document.datedAt?.toISOString() ?? archived,
            note: "Source gives only a partial date; exact day unknown",
        };
    }
    if (!document.datedAt) return null;
    return {
        text: (style === "short" ? formatDateShort(document.datedAt) : formatDate(document.datedAt))!,
        dateTime: document.datedAt.toISOString(),
        note: null,
    };
}
