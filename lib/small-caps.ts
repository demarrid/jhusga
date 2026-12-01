/**
 * Where a Google Doc's author set text in small capitals.
 *
 * A bill's caption -- "SENATE of the Student Government Association of Johns
 * Hopkins University", the bill number, "Introduced by", the enacting clause
 * -- is set in small caps in the template, and Drive's markdown export, which
 * is what the archive stores, drops that without a trace. Its Word export
 * keeps it (lib/office.ts, `docxRuns`).
 *
 * The stored text is never rewritten to say so. Citations, passages, version
 * diffs and the search index all count characters in it, and wrapping a
 * caption in markers would move every one of them. Small caps are kept the
 * way images are (lib/document-media.ts): as character ranges into one exact
 * text, beside it, and drawn by the renderer.
 *
 * The Word export and the stored markdown are the same words formatted two
 * ways -- the markdown has `**`, `\-`, list numbers and link targets the Word
 * runs do not, and the stored text may come from an older converter -- so the
 * runs are placed by their letters and digits alone, read through both texts
 * in step.
 */
import type { DocxRun } from "@/lib/office";

export type SmallCapsRange = { start: number; end: number };

/** A letter or digit, the only characters both texts are sure to share. */
const WORD_CHARACTER = /[\p{L}\p{N}]/u;

/**
 * Parts of the markdown that are never words on the page: a link's target, a
 * list or heading marker, a restored cell break. Their letters would otherwise
 * be matched in place of the text's own ("Price" against the "p" of "https").
 */
const NOT_TEXT = [
    /\]\((?:\\.|[^()\s])*\)/g,
    /^[ \t]*(?:#{1,6}[ \t]+|[-*+][ \t]+|(?:\d+|[a-z]|[ivx]+)[.)][ \t]+)/gim,
    /<br\s*\/?>/gi,
];

/**
 * The run styles the markdown export drops and the Word export keeps, each as
 * ranges of the stored text. Superscripts are the ordinals of a bill's
 * "Presented for First Reading this 1st day", which the markdown writes as a
 * plain "1st".
 */
export type TextStyleRanges = { smallCaps: SmallCapsRange[]; superscript: SmallCapsRange[] };

const STYLES: { key: keyof TextStyleRanges; styled: (run: DocxRun) => boolean }[] = [
    { key: "smallCaps", styled: run => run.smallCaps },
    { key: "superscript", styled: run => run.verticalAlign === "superscript" },
];

/** Small caps from `runs` as ranges of `content`; see `textStyleRanges`. */
export function smallCapsRanges(content: string, runs: readonly DocxRun[]): SmallCapsRange[] {
    return textStyleRanges(content, runs).smallCaps;
}

/**
 * Each style of `runs` as ranges of `content`, or none when the two cannot be
 * lined up with confidence. A wrong range would set the wrong words in small
 * caps or raise them, so a document that does not match is left plain.
 */
export function textStyleRanges(content: string, runs: readonly DocxRun[]): TextStyleRanges {
    const none: TextStyleRanges = { smallCaps: [], superscript: [] };
    if (!runs.some(run => STYLES.some(style => style.styled(run)) && WORD_CHARACTER.test(run.text))) return none;

    const masked = new Uint8Array(content.length);
    for (const pattern of NOT_TEXT) {
        for (const match of content.matchAll(pattern)) {
            // A link keeps its label: only the `(target)` after `]` is masked.
            const from = match.index + (match[0].startsWith("]") ? 1 : 0);
            masked.fill(1, from, match.index + match[0].length);
        }
    }
    const page: { character: string; offset: number }[] = [];
    for (let offset = 0; offset < content.length; offset++) {
        const character = content[offset]!;
        if (!masked[offset] && WORD_CHARACTER.test(character)) page.push({ character: character.toLowerCase(), offset });
    }

    const source: { character: string; run: number }[] = [];
    runs.forEach((run, index) => {
        for (const character of run.text) {
            if (WORD_CHARACTER.test(character)) source.push({ character: character.toLowerCase(), run: index });
        }
    });

    // The two differ by a handful of characters -- footnote numbers the
    // markdown writes inline, list numbers -- so a shortest edit script lines
    // them up exactly. Many more edits than that means a different text, not a
    // differently formatted one.
    const pairs = matchingCharacters(source.map(entry => entry.character), page.map(entry => entry.character), MAX_EDITS);
    if (!pairs) return none;
    const placed = new Map<number, number[]>();
    let matched = 0;
    pairs.forEach((at, index) => {
        if (at < 0) return;
        matched += 1;
        const { run } = source[index]!;
        placed.set(run, [...placed.get(run) ?? [], page[at]!.offset]);
    });
    if (matched < source.length * 0.95) return none;

    const result: TextStyleRanges = { smallCaps: [], superscript: [] };
    for (const style of STYLES) {
        result[style.key] = rangesOf(content, runs, [...placed].filter(([run]) => style.styled(runs[run]!)));
    }
    return result;
}

/** The ranges `placed` runs cover, joined where only spacing or markup is between. */
function rangesOf(content: string, runs: readonly DocxRun[], placed: [number, number[]][]): SmallCapsRange[] {
    const ranges: SmallCapsRange[] = [];
    for (const [run, offsets] of placed.sort((a, b) => a[0] - b[0])) {
        let start = offsets[0]!;
        let end = offsets.at(-1)! + 1;
        // A run that only lined up by skipping far across the text is not
        // trusted with everything in between.
        const text = runs[run]!.text;
        const letters = [...text].filter(character => WORD_CHARACTER.test(character)).length;
        if (offsets.length < letters || end - start > letters * 3 + 40) continue;
        // Only letters and digits are matched, so the run's own punctuation at
        // either end -- the brackets of a "[1]" footnote marker -- is taken in
        // here where the text has it, markdown's escaping backslashes included.
        start -= punctuationBefore(content, start, /^[^\p{L}\p{N}\s]*/u.exec(text)![0]);
        end += punctuationAfter(content, end, /[^\p{L}\p{N}\s]*$/u.exec(text)![0]);
        const previous = ranges.at(-1);
        // Neighbouring runs separated only by spacing or markup are one range.
        if (previous && previous.end <= start && /^[\s*~\\_.,:;'’"“”()-]*$/.test(content.slice(previous.end, start))) previous.end = end;
        else if (!previous || previous.end <= start) ranges.push({ start, end });
    }
    return ranges;
}

/** How many characters before `at` spell `punctuation`, with a backslash allowed before each. */
function punctuationBefore(content: string, at: number, punctuation: string): number {
    let position = at;
    for (const character of [...punctuation].reverse()) {
        if (content[position - 1] !== character) return 0;
        position -= content[position - 2] === "\\" ? 2 : 1;
    }
    return at - position;
}

/** How many characters from `at` spell `punctuation`, with a backslash allowed before each. */
function punctuationAfter(content: string, at: number, punctuation: string): number {
    let position = at;
    for (const character of punctuation) {
        if (content[position] === "\\" && content[position + 1] === character) position += 2;
        else if (content[position] === character) position += 1;
        else return 0;
    }
    return position - at;
}

/** More edits than this and the Word export is not the stored text. */
const MAX_EDITS = 1000;

/**
 * For each character of `a`, the index of the same character in `b` under a
 * shortest edit script, or -1 for one `b` does not have. Myers' O(ND)
 * algorithm; null past `limit` edits.
 */
function matchingCharacters(a: readonly string[], b: readonly string[], limit: number): Int32Array | null {
    const n = a.length;
    const m = b.length;
    const max = Math.min(limit, n + m);
    const middle = max + 1;
    const frontier = new Int32Array(2 * max + 3);
    // The frontier before each round, kept to walk the path back.
    const history: Int32Array[] = [];
    for (let d = 0; d <= max; d++) {
        history.push(frontier.slice(middle - d - 1, middle + d + 2));
        for (let k = -d; k <= d; k += 2) {
            let x = k === -d || (k !== d && frontier[middle + k - 1]! < frontier[middle + k + 1]!)
                ? frontier[middle + k + 1]!
                : frontier[middle + k - 1]! + 1;
            let y = x - k;
            while (x < n && y < m && a[x] === b[y]) { x += 1; y += 1; }
            frontier[middle + k] = x;
            if (x < n || y < m) continue;

            const pairs = new Int32Array(n).fill(-1);
            let px = n;
            let py = m;
            for (let step = d; step > 0; step--) {
                const before = history[step]!;
                const at = (diagonal: number) => before[diagonal + step + 1]!;
                const diagonal = px - py;
                const from = diagonal === -step || (diagonal !== step && at(diagonal - 1) < at(diagonal + 1))
                    ? diagonal + 1 : diagonal - 1;
                const fromX = at(from);
                const fromY = fromX - from;
                while (px > fromX && py > fromY) { px -= 1; py -= 1; pairs[px] = py; }
                px = fromX;
                py = fromY;
            }
            while (px > 0 && py > 0) { px -= 1; py -= 1; pairs[px] = py; }
            return pairs;
        }
    }
    return null;
}

/** Ranges as stored, which are only ever written by `smallCapsRanges`. */
export function storedSmallCaps(value: unknown, length: number): SmallCapsRange[] {
    if (!Array.isArray(value)) return [];
    return value.filter((range): range is SmallCapsRange =>
        typeof range?.start === "number" && typeof range?.end === "number"
        && range.start >= 0 && range.start < range.end && range.end <= length);
}
