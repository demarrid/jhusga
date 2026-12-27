/** The text-layer geometry returned by unpdf (in PDF points). */
export type PdfTextItem = {
    str: string;
    x: number;
    y: number;
    width: number;
    fontSize: number;
    hasEOL: boolean;
};

type Line = { items: PdfTextItem[]; text: string; x: number; y: number; size: number; right: number };

function linesFromItems(items: PdfTextItem[]): Line[] {
    const lines: Line[] = [];
    let current: PdfTextItem[] = [];
    const flush = () => {
        if (!current.length) return;
        const first = current[0];
        let text = "";
        let right = first.x;
        let edge = first.x;
        // Faux bold: Outlook's print stamps a bold run several times a fraction
        // of a point apart ("Subject:Subject:Subject:Subject:"). A run drawn
        // over the last one at the same spot is that run again, possibly
        // carrying the rest of the line with it.
        let last: { item: PdfTextItem; start: number } | null = null;
        for (const item of current) {
            if (last && item.str.trim() && Math.abs(item.x - last.item.x) <= Math.min(1, item.fontSize * 0.1)) {
                if (last.item.str.startsWith(item.str)) continue;
                if (item.str.startsWith(last.item.str)) {
                    text = text.slice(0, last.start);
                    right = item.x;
                }
            }
            // PDF producers sometimes omit explicit space tokens.
            if (text && !/\s$/.test(text) && !/^\s/.test(item.str)
                && item.x - right > item.fontSize * 0.2) text += " ";
            if (item.str.trim()) last = { item, start: text.length };
            text += item.str;
            right = item.x + item.width;
            edge = Math.max(edge, right);
        }
        lines.push({ items: current, text: text.trim(), x: first.x, y: first.y, size: first.fontSize, right: edge });
        current = [];
    };
    for (const item of items) {
        // Empty EOL tokens can describe the *next* line, so use geometry too.
        if (current.length && Math.abs(item.y - current[0].y) > 2) flush();
        if (item.str) current.push(item);
        if (item.hasEOL) flush();
    }
    flush();
    return lines.filter(line => line.text);
}

/** Slashed pairs people really type; never read as a lost "ti". */
const REAL_SLASHES = /^(?:and\/or|or\/and|he\/she|she\/he|s\/he|his\/her|her\/his|him\/her|her\/him|they\/them|w\/o?|c\/o|n\/a|y\/n|a\/c|i\/o|on\/off|yes\/no|either\/or|pass\/fail|p\/f)$/i;

/**
 * Undo the broken glyph map some PDF printers (Outlook's "Print to PDF" of a
 * Calibri email is the usual one) write for ligatures: "ti" comes out as "/",
 * "tt" as "X", and "fi"/"ffi" as presentation-form ligature characters --
 * "mee/ng", "aXend", "oﬃce".
 *
 * The "/" and "X" repairs only run when the text plainly has the fault (a
 * few "-/on" or "-/ng" word endings), so a document that merely says
 * "and/or" or "OpenX" is left alone.
 */
export function repairPdfGlyphs(text: string): string {
    text = text.replace(/[ﬀ-ﬆ]/g, ligature => ligature.normalize("NFKC"));
    text = repairFfAsC(text);
    const faults = text.match(/[a-z]\/(?:ons?|ngs?|ve[sd]?|ves|tude|tu[a-z]*)\b/g)?.length ?? 0;
    if (faults < 2) return text;
    // Token by token, so a link or path is never touched.
    return text.replace(/\S+/g, token => {
        if (/:\/\/|^www\.|@/i.test(token)) return token;
        return token
            .replace(/(?<![\w/])[A-Za-z]*\/[a-z][A-Za-z/]*/g, word =>
                REAL_SLASHES.test(word) ? word : word.replace(/\//g, "ti"))
            // Lower-case letter, capital X, then a letter or the word's end: "aXend", "HewiX".
            .replace(/(?<=[a-z])X(?=[a-z]|\b)/g, "tt");
    });
}

/**
 * The same printer's other ligature fault: "ff" comes out as "c" -- "ocicially",
 * "Internal Acairs". A "c" is an ordinary letter, so only these spellings,
 * which are not words, are repaired, and only when two or more show the fault.
 */
const FF_AS_C: [RegExp, string][] = [
    [/\b([Oo])cic(e|es|er|ers|ial|ially|ials|iate|iated|iating)\b/g, "$1ffic$2"],
    [/\b([Aa])cair(s)?\b/g, "$1ffair$2"],
    [/\b([Dd])icer(ent|ently|ence|ences)\b/g, "$1iffer$2"],
    [/\b([Ee])cect(s|ive|ively|ed|ing)?\b/g, "$1ffect$2"],
    [/\b([Ee])cort(s|less|lessly)?\b/g, "$1ffort$2"],
    [/\b([Dd])icicult(y|ies)?\b/g, "$1ifficult$2"],
    [/\b([Ss])ucicient(ly)?\b/g, "$1ufficient$2"],
    [/\b([Ss])tac(ed|ing|er|ers)?\b/g, "$1taff$2"],
    [/\b([Oo])cer(s|ed|ing|ings)?\b/g, "$1ffer$2"],
];

function repairFfAsC(text: string): string {
    const faults = FF_AS_C.reduce((count, [pattern]) => count + (text.match(pattern)?.length ?? 0), 0);
    if (faults < 2) return text;
    return FF_AS_C.reduce((repaired, [pattern, replacement]) => repaired.replace(pattern, replacement), text);
}

const BULLET =/^([•▪◦●○■‣⁃\-*+])\s+(\S.*)$/;

/**
 * A typed item label: "d.", "iv)", "12.". The PDF draws it in the same run as
 * the item's first words, so only the layout says it is a label: a hanging
 * indent under it, or the line set in from the page's margin.
 */
const TYPED_ITEM = /^((?:[a-z]|[ivx]{2,5}|\d{1,3})[.)])\s+(\S.*)$/i;
/** One glyph a broken font map put where the letter was: "^." among "d." and "h.". */
const GARBLED_ITEM = /^([^\s\w][.)])\s+(\S.*)$/;

type Marker = { label: string | null; body: string; bodyX: number };

function marker(line: Line, next: Line | undefined, margin: number, typed: boolean): Marker | null {
    const match = BULLET.exec(line.text);
    const ink = line.items.filter(item => item.str.trim());
    // Word's hollow bullet is often exported as the letter "o". Require a
    // separate glyph and a hanging gap; ordinary prose beginning "o ..." stays.
    const hollow = ink[0]?.str === "o" && ink[1]
        && ink[1].x - (ink[0].x + ink[0].width) >= line.size * 0.5;
    if (match || hollow) {
        const body = match ? match[2] : line.text.replace(/^o\s+/, "");
        return { label: null, body, bodyX: ink[1]?.x ?? line.x + line.size * 1.5 };
    }
    const item = TYPED_ITEM.exec(line.text) ?? (typed ? GARBLED_ITEM.exec(line.text) : null);
    if (!item) return null;
    const hanging = next && line.y - next.y > 0 && line.y - next.y <= Math.max(line.size, next.size) * 2
        && next.x - line.x >= line.size * 0.5 && next.x - line.x <= line.size * 4;
    const indented = line.x - margin >= line.size * 0.5;
    if (!hanging && !indented) return null;
    return { label: item[1], body: item[2], bodyX: hanging ? next.x : line.x + line.size * 1.5 };
}

const PAGE_NUMBER = /^(?:page\s+)?(\d+)\s+of\s+(\d+)$/i;
const URL_AT_END = /(?:https?:\/\/|www\.)\S+$/i;
const URL_PIECE = /^[\w\-.~%/?#=&+:@!$,;()*'[\]]+$/;

/**
 * Whether `line` is the rest of a link the line above stopped part way
 * through. The piece must look like more of the address and must not have
 * fit on the line above, which is why the printer wrapped it there.
 */
function continuesUrl(before: string, beforeRight: number, line: Line, pageRight: number): boolean {
    if (!URL_AT_END.test(before)) return false;
    const piece = /^\S+/.exec(line.text)?.[0] ?? "";
    if (!URL_PIECE.test(piece) || /^(?:https?:|www\.)/i.test(piece)) return false;
    if (!/[-/_=?&#%~.]$/.test(before) && !/[/?=&#_%]/.test(piece)) return false;
    return beforeRight + piece.length * line.size * 0.45 > pageRight;
}

/** The commonest distance between one line and the next: the body's leading. */
function linePitch(pages: Line[][]): number | null {
    const counts = new Map<number, number>();
    for (const page of pages) {
        for (let index = 1; index < page.length; index++) {
            const gap = page[index - 1].y - page[index].y;
            if (gap > 0 && gap <= Math.max(page[index - 1].size, page[index].size) * 3) {
                const key = Math.round(gap * 2) / 2;
                counts.set(key, (counts.get(key) ?? 0) + 1);
            }
        }
    }
    let best: number | null = null;
    for (const [gap, count] of counts) if (best === null || count > counts.get(best)!) best = gap;
    return best;
}

/**
 * Recover the layout the text layer flattens: list indentation, paragraph
 * breaks, and links wrapped across lines. Keep the PDF's reading order;
 * sorting an entire page by coordinates would interleave columns. Tables and
 * arbitrary page design remain plain text.
 *
 * A gap well over the body's line spacing is a paragraph break, and a page
 * footer that only counts pages ("2 of 3") is dropped, so a sentence or a list
 * item running onto the next page carries on instead of breaking around it.
 */
export function pdfItemsToText(pages: PdfTextItem[][]): string {
    const lines = pages.map((items, index) => linesFromItems(items).filter(line => {
        const number = PAGE_NUMBER.exec(line.text);
        return !number || Number(number[1]) !== index + 1 || Number(number[2]) !== pages.length;
    }));
    const pitch = linePitch(lines);
    const output: string[] = [];
    // The list item the last line belongs to, while its wrapped lines may follow.
    let previous: { bodyX: number; y: number; size: number } | null = null;
    // Where the last line written ended, for a link wrapped onto the next one.
    let tail: { y: number; size: number; right: number } | null = null;
    for (const page of lines) {
        const margin = Math.min(...page.map(line => line.x));
        const pageRight = Math.max(...page.map(line => line.right));
        const typedAt = (x: number) => page.filter((line, index) =>
            Math.abs(line.x - x) <= 3 && marker(line, page[index + 1], margin, false)?.label).length >= 2;
        const markers = page.map((line, index) => marker(line, page[index + 1], margin, typedAt(line.x)));
        const positions: number[] = [];
        for (const [index, line] of page.entries()) {
            if (markers[index] && !positions.some(x => Math.abs(x - line.x) <= 3)) positions.push(line.x);
        }
        positions.sort((a, b) => a - b);
        for (const [index, line] of page.entries()) {
            const turned = index === 0 && output.length > 0;
            const gap = tail && !turned ? tail.y - line.y : 0;
            const paragraphBreak = pitch !== null && gap > pitch * 1.5 && gap > Math.max(tail!.size, line.size) * 1.2;
            const last = output.length - 1;
            const bullet = markers[index];
            if (!paragraphBreak && !turned && tail && output[last] && continuesUrl(output[last], tail.right, line, pageRight)) {
                output[last] += line.text;
            } else if (bullet) {
                const depth = Math.max(0, positions.findIndex(x => Math.abs(x - line.x) <= 3));
                // A list carried onto the next page is still one list.
                if (output.length && output[last] !== "" && (paragraphBreak || !previous)) output.push("");
                output.push(bullet.label === null
                    ? `${"    ".repeat(depth)}- ${bullet.body}`
                    // "a." and "iv." count as a list only when indented; see lib/render.ts.
                    : `${"    ".repeat(depth + (/^\d/.test(bullet.label) ? 0 : 1))}${bullet.label} ${bullet.body}`);
                previous = { bodyX: bullet.bodyX, y: line.y, size: line.size };
            } else if (previous && Math.abs(line.x - previous.bodyX) <= 3 && !paragraphBreak
                && (turned ? /^[a-z]/.test(line.text) : previous.y - line.y > 0
                    && previous.y - line.y <= Math.max(previous.size, line.size) * 2)) {
                // "second-" and "hand" are one word broken at its hyphen; "pre-" and "and post-" are not.
                const hyphenated = /\p{L}-$/u.test(output[last]) && /^(?!(?:and|or|to)\b)\p{Ll}/u.test(line.text);
                output[last] += hyphenated ? line.text : ` ${line.text}`;
                previous.y = line.y;
            } else {
                // A sentence carried over a page break is one paragraph.
                const carried = turned && /^[a-z]/.test(line.text) && !/[.!?:;"”’)]$/.test(output[last]);
                if (output.length && output[last] !== "" && (previous || paragraphBreak || (turned && !carried))) output.push("");
                output.push(line.text);
                previous = null;
            }
            tail = { y: line.y, size: line.size, right: line.right };
        }
        // A page with no text still separates the pages either side of it.
        if (!page.length && output.length && output.at(-1) !== "") output.push("");
    }
    while (output.at(-1) === "") output.pop();
    return output.join("\n");
}
