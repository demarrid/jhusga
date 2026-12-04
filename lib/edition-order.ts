import { documentEdition } from "@/lib/titles";

/**
 * The order editions of one governing document are listed in: newest first,
 * by the date a reader sees beside each one.
 *
 * The database cannot sort this. Archive editions carry no session number and
 * some no date at all, and PostgreSQL puts NULLs first in a descending sort,
 * so "September 2021" and "1968" were listed above every 2026 edition, and an
 * undated 2026 file above the dated ones. The label prefers the edition its
 * title names ("SGA BYLAWS DECEMBER 2020"), then the listed date, so the sort
 * does too. Editions with neither go last.
 */

type Edition = { title: string; datedAt: Date | null; sessionNumber: number | null };

const MONTHS = [
    "january", "february", "march", "april", "may", "june",
    "july", "august", "september", "october", "november", "december",
];

// A season edition sorts at the month it usually starts.
const SEASON_MONTH: Record<string, number> = { spring: 2, summer: 5, fall: 8, winter: 0 };

/** When an edition is from, as shown beside it; null when undated. */
export function editionTime({ title, datedAt }: Pick<Edition, "title" | "datedAt">): number | null {
    const edition = documentEdition(title);
    if (edition) {
        const [name, year] = edition.toLowerCase().split(" ");
        const month = MONTHS.indexOf(name!) !== -1 ? MONTHS.indexOf(name!) : SEASON_MONTH[name!];
        if (month !== undefined && year) return Date.UTC(Number(year), month, 1);
    }
    return datedAt ? datedAt.getTime() : null;
}

export function newestEditionFirst<T extends Edition>(editions: T[]): T[] {
    const keyed = editions.map(edition => ({ edition, time: editionTime(edition) }));
    keyed.sort((a, b) => {
        if (a.time !== b.time) {
            if (a.time === null) return 1;
            if (b.time === null) return -1;
            return b.time - a.time;
        }
        const sessionA = a.edition.sessionNumber ?? -Infinity;
        const sessionB = b.edition.sessionNumber ?? -Infinity;
        if (sessionA !== sessionB) return sessionB - sessionA;
        return a.edition.title.localeCompare(b.edition.title);
    });
    return keyed.map(({ edition }) => edition);
}
