import { presentationSections } from "@/lib/presentation-sections";
import { nominationSlides } from "@/lib/nomination-slides";
import type { DocumentImage } from "@/lib/document-images";
import type { AnnotationSpan } from "@/lib/anchor";
import type { SmallCapsRange } from "@/lib/small-caps";
import { csvCellRanges, SHEET_BREAK } from "@/lib/csv";
import { cellBreakAt, maskImagePayloads } from "@/lib/markdown";
import { indexSections } from "@/lib/outline";

/**
 * Rendering a document's markdown without breaking its citations.
 *
 * The viewer printed the export verbatim for a reason: citation offsets index
 * into that exact string, so handing the text to a markdown renderer would
 * shift every position and land the highlights on the wrong words. The cost
 * was that readers saw `**`, `|` and `\.` instead of a document.
 *
 * This module keeps both. It parses the export into blocks whose inline runs
 * each remember the range of the original string they came from, so a
 * highlight is applied by splitting runs at offsets rather than by searching
 * rendered text. Syntax characters are dropped from the output but stay inside
 * the ranges, which is why a quote spanning `**emphasis**` still highlights as
 * one continuous passage.
 *
 * Only what Google Docs actually exports is handled: headings, ordered and
 * bulleted lists, pipe tables, block quotes, rules, bold, italic,
 * strikethrough, links and backslash escapes. Indented code blocks are
 * deliberately absent -- Docs indents nested list items by four spaces, and
 * reading those as code would turn most agendas into grey boxes. Underscores
 * are never emphasis either: the export escapes them as `\_` instead.
 */

export type InlineRun = {
    image?: Omit<DocumentImage, "offset">;
    navigationId?: string;
    text: string;
    bold: boolean;
    italic: boolean;
    strike: boolean;
    /** Set in small caps in the Doc. Absent rather than false, like `image`. */
    smallCaps?: true;
    /** Set in superscript in the Doc, like the "st" of "1st". Absent rather than false. */
    superscript?: true;
    /** An http(s) or mailto target, or null for ordinary text. */
    href: string | null;
    /** The citation highlighted here, or null between citations. */
    annotationId: string | null;
    /**
     * True on the first run of an annotation, which carries the `id` a
     * SourceChip links to. A citation split across runs by a bold word must
     * not repeat that id.
     */
    anchor: boolean;
};

export type ListItem = {
    checked?: boolean;
    runs: InlineRun[];
    /** Nested lists, and the heading Docs sometimes puts inside an item. */
    blocks: Block[];
    /**
     * Set when this item is a section the outline scrolls to. The id matches
     * lib/outline.ts, which keyed it by the line the item starts on.
     */
    sectionId?: string;
    /**
     * The ordinal the export printed for this item. An agenda's notes restart
     * at 1 under each item and the export skips numbers, so counting from
     * `start` would show numbers the author never wrote.
     */
    value?: number;
    /**
     * How many characters at the start of `runs` are the "a." or "iv." the
     * author typed. Those are text in the source rather than list syntax, so
     * they stay in the runs; the viewer sets them where a marker would go.
     */
    typedMarker?: number;
};

export type TableRow = { cells: InlineRun[][] };

export type HeadingBlock = {
    kind: "heading";
    level: number;
    runs: InlineRun[];
    sectionId?: string;
    /** An agenda item's own number, "7.", as the export printed it. */
    marker?: string;
    /** Docs drew a line under it: the `---` the export put on the next line. */
    ruled?: boolean;
};

export type Block =
    | HeadingBlock
    | { kind: "paragraph"; runs: InlineRun[]; sectionId?: string; clause?: { depth: number; markerLength: number } }
    | { kind: "quote"; blocks: Block[] }
    | {
        kind: "list";
        ordered: boolean;
        start: number;
        items: ListItem[];
        /** Set when the author typed "a." or "iv." rather than a number. */
        numbering?: "letter" | "roman";
        /**
         * The numbered items of an agenda, each item's first block its
         * heading and the rest of its blocks what falls under it.
         */
        agenda?: boolean;
    }
    | { kind: "table"; header: TableRow | null; rows: TableRow[] }
    /** A table the author used to lay out a page rather than to hold data. */
    | { kind: "layout"; rows: TableRow[] }
    | { kind: "rule" };

/** The text a cell's runs spell out, with the markdown syntax already gone. */
export function runsText(runs: InlineRun[]): string {
    return runs.map((run) => run.text).join("");
}

/** Inline markdown in generated prose: bold, italic, links, without document anchors. */
export function proseInlineRuns(text: string): InlineRun[] {
    return inlineRuns(text, [{ start: 0, end: text.length }], [], new Set());
}

/** A half-open slice of the original document. */
type Range = { start: number; end: number };

/** The same, named for the modules outside this one that read offsets. */
export type SourceRange = Range;

/** A source line, with the offset it begins at. */
type Line = { text: string; start: number };

type Inline = (ranges: Range[], mode?: "cell") => InlineRun[];

// Indentation carries no meaning outside a list here. Docs indents headings
// and rules to whatever the paragraph style used, and with no support for
// indented code blocks there is nothing for the usual three-space limit to
// guard against.
const HEADING = /^\s*(#{1,6})(?:\s+|\s*$)/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const QUOTE = /^\s*(?:>\s?)+/;
// A marker with nothing after it is an empty item -- Docs exports the blank
// bullets people leave behind as a bare "2." line. Reading it as a paragraph
// would print that number as body text and break the numbering below it.
const BULLET = /^(\s*)[-*+](?:\s+|\s*$)/;
const ORDERED = /^(\s*)(\d+)[.)](?:\s+|\s*$)/;
/**
 * "a." and "iv.", which Docs leaves as typed text when an agenda's levels were
 * lettered by hand. Only counted when indented, or inside an agenda: a PDF's
 * text puts every line at the margin, wrapped lines included, so a list there
 * would cut each item off at its first wrap.
 */
const LETTERED = /^(\s*)([a-z]|[ivx]+)[.)]\s+(?=\S)/;
const ROMAN = /^x{0,3}(?:ix|iv|v?i{0,3})$/;
/** A link reduced to its label, for testing what an item says rather than where it points. */
const LINK_LABEL = /\[([^\]\n]*)\]\((?:\\.|[^()\s])*\)/g;
/** "The first 3 hours are required!" is a bold notice, not an agenda item. */
const SENTENCE_VERB =
    /\b(is|are|was|were|be|will|would|shall|should|must|can|could|has|have|had)\b/i;
const TABLE_ROW = /^\s*\|/;
/** `| :---- | ----- |`. Must contain dashes: a row of empty cells is data. */
const TABLE_DELIMITER = /^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/;

const BARE_URL = /^(?:https?:\/\/[^\s<>"`*\]]+|www\.[^\s<>"`*\]]+\.[^\s<>"`*\]]+)/i;

/**
 * How long the bare link starting at `index` runs, or 0 when there is none.
 * Sentence punctuation after it is not part of it, nor is a closing
 * parenthesis it never opened: "(see https://a.org/b)." links "https://a.org/b".
 */
function bareUrlLength(text: string, index: number): number {
    const match = BARE_URL.exec(text.slice(index, index + 4096));
    if (!match) return 0;
    let url = match[0];
    for (;;) {
        const trimmed = url.replace(/(?:\\?[.,;:!?'"”’])+$/, "").replace(/\\$/, "");
        const opens = (trimmed.match(/\(/g) ?? []).length;
        const closes = (trimmed.match(/\)/g) ?? []).length;
        const next = trimmed.endsWith(")") && closes > opens ? trimmed.slice(0, -1) : trimmed;
        if (next === url) break;
        url = next;
    }
    return /^(?:https?:\/\/|www\.)[^/]*\w/i.test(url) ? url.length : 0;
}

/** `[text](url)`. Docs escapes parentheses inside a URL rather than dropping them. */
const LINK = /^\[([^\]\n]*)\]\(((?:\\.|[^()\s])*)\)/;
const SAFE_URL = /^(?:https?:|mailto:)/i;
/** Docs escapes punctuation aggressively: `SECTION 1\.`, `first\_last`. */
const ESCAPABLE = /[^0-9A-Za-z\s]/;

/**
 * Parse a document into renderable blocks with its citations attached.
 *
 * Pure, so the viewer is a plain walk over the result and no offset arithmetic
 * lives in a component.
 */
export function renderDocument(
    content: string,
    spans: AnnotationSpan[],
    options: RenderOptions = {},
): Block[] {
    content = maskImagePayloads(content);
    const { kept, overlaps } = resolveSpans(content, spans);
    const targets = [...(options.navigationTargets ?? []), ...overlaps];
    const smallCaps = [...options.smallCaps ?? []].sort((a, b) => a.start - b.start);
    const superscript = [...options.superscript ?? []].sort((a, b) => a.start - b.start);
    const anchored = new Set<string>();
    const slides = presentationSections(content);
    const pdfBylaws = /^BYLAWS OF THE SENATE$/m.test(content) && /^ARTICLE \d+, SECTION \d+\./m.test(content) && /^1\n/.test(content);
    // This report's PDF export has column-width wraps and running page titles.
    // Recognize its structure narrowly; minutes and tables keep authored breaks.
    const report = /^TEN FOR ON E\s*:/m.test(content) && /^Introduction \| 0[12]$/m.test(content);
    const oieReport = /^Office of Institutional Equity \| \d{4} Annual Report$/m.test(content);
    const inlineImages = options.images?.filter(image => image.inline);
    const inline = (ranges: Range[], mode?: "cell", images = inlineImages) => {
        const runs = inlineRuns(content, ranges, kept, anchored, mode, targets, images, smallCaps, superscript);
        return slides.length || report || pdfBylaws ? runs.map(run => ({ ...run, text: run.text.replace(/\n/g, " ") })) : runs;
    };

    // Standalone page numbers interrupt clauses in this historical PDF.
    // Filter source lines without rewriting the stored text or its offsets.
    const lines = toLines(content).filter(line => !pdfBylaws || !/^\d+$/.test(line.text.trim()));
    // Same keys the outline links to. Stamping them here, rather than wrapping
    // the stored text, leaves citation offsets where they were.
    const { anchors, minutesEntries, pdfParts } = indexSections(content);
    if (pdfParts && !options.images?.some(image => !image.inline)) {
        return pdfParts.map(({ start, end, level, clause }): Block => {
            // Join physical wraps after resolving citations. A line break in
            // record-keeping or a bylaw number range needs no extra space.
            const ranges: Range[] = [];
            let from = start;
            for (const gap of content.slice(start, end).matchAll(/(?<=\p{L}-)\n(?=\p{Ll})|(?<=\d–)\n(?=\d)/gu)) {
                ranges.push({ start: from, end: start + gap.index });
                from = start + gap.index + 1;
            }
            ranges.push({ start: from, end });
            const runs = inline(ranges).map(run => ({
                ...run, text: run.text.replace(/\n/g, " ").replace(/\bt h e S G A\b/g, "the SGA"),
            }));
            return level
                ? { kind: "heading", level, runs, sectionId: anchors.get(start) }
                : { kind: "paragraph", runs, clause };
        });
    }
    const nominations = nominationSlides(content);
    if (nominations && !options.images?.some(image => !image.inline)) {
        const [committee, roster, sources] = nominations.headings;
        const blocks = parseBlocks(lines.filter(line => line.start < nominations.sentence[0].start), inline, anchors);
        const title = blocks.find(block => block.kind === "heading" && block.sectionId === anchors.get(committee.start));
        if (title?.kind === "heading") {
            for (const run of title.runs) run.text = run.text.replace(/ — /g, " ");
        }
        blocks.push({ kind: "paragraph", runs: inline(nominations.sentence) });
        blocks.push({ kind: "heading", level: 2, sectionId: anchors.get(roster.start),
            runs: inline([{ start: roster.start + 3, end: roster.start + 3 + roster.title.length }]) });
        for (const nominee of nominations.nominees) {
            // Adjacent names are separated only by spaces. Keep each image
            // marker with its own column instead of the previous line's end.
            const images = inlineImages?.filter(i => i.offset >= nominee.name.start && i.offset < nominee.name.end);
            blocks.push({ kind: "heading", level: 3, runs: inline([nominee.name], undefined, images) });
            for (const paragraph of nominee.paragraphs) blocks.push({ kind: "paragraph", runs: inline(paragraph) });
        }
        return [...blocks, ...parseBlocks(lines.filter(line => line.start >= sources.start), inline, anchors)];
    }

    // Historical XLSX imports are already Markdown, unlike live tab/CSV exports.
    // Require an actual pipe header/separator pair and no native delimiters so
    // ordinary spreadsheet cells containing Markdown keep their literal text.
    const markdownSheet = options.sheetDelimiter &&
        !content.includes(options.sheetDelimiter) &&
        lines.some((line, index) => index > 0 && TABLE_DELIMITER.test(line.text) &&
            lines[index - 1].text.trim().startsWith("|"));
    if (options.sheetDelimiter && !markdownSheet) return parseSheet(lines, options.sheetDelimiter, inline, anchors);
    const parse = (segment: Line[]) => report
        ? parseReport(segment, inline, anchors)
        : oieReport ? parseOieReport(segment, inline, anchors, content)
        : parseBlocks(segment, inline, anchors, minutesEntries, slides, Boolean(markdownSheet));
    // Recovered images sit at verified paragraph boundaries. Parse each segment
    // with the original source offsets and shared citation/section anchors.
    const blocks: Block[] = [];
    let from = 0;
    for (const image of [...(options.images ?? [])].filter(image => !image.inline).sort((a, b) => a.offset - b.offset)) {
        const at = image.offset === content.length ? lines.length : lines.findIndex(line => line.start === image.offset);
        if (at < from) continue;
        blocks.push(...parse(lines.slice(from, at)));
        const asset = { src: image.src, alt: image.alt, width: image.width, height: image.height, ...(image.seal ? { seal: true } : {}), ...(image.marker ? { marker: true } : {}) };
        blocks.push({ kind: "paragraph", runs: [{ text: "", image: asset,
            bold: false, italic: false, strike: false, href: null, annotationId: null, anchor: false }] });
        from = at;
    }
    blocks.push(...parse(lines.slice(from)));
    return blocks;
}

/** Reflow the report without rewriting stored text or losing citation offsets.
 * Keep page titles as landmarks, and retain captions and pull quotes verbatim.
 */
function parseReport(lines: Line[], inline: Inline, anchors: Map<number, string>): Block[] {
    const blocks: Block[] = [];
    let paragraph: Line[] = [];
    const flush = () => {
        if (!paragraph.length) return;
        blocks.push({ kind: "paragraph", runs: inline(joinedRanges(paragraph)), sectionId: anchors.get(paragraph[0].start) });
        paragraph = [];
    };
    for (const line of lines) {
        const text = line.text.trim();
        if (!text) { flush(); continue; }
        const pageTitle = /^[A-Za-z][A-Za-z &]+ \| \d{2}$/.test(text);
        const heading = /[A-Z]/.test(text) && /^[A-Z\s:—–-]+$/.test(text);
        if (pageTitle || heading) {
            flush();
            blocks.push({ kind: "heading", level: pageTitle ? 2 : 3, runs: inline([lineRange(line)]), sectionId: anchors.get(line.start) });
            continue;
        }
        const previous = paragraph.at(-1)?.text.trim() ?? "";
        // The export lost paragraph metadata. Sentence boundaries provide
        // conservative reading breaks without guessing at missing words.
        if (anchors.has(line.start) || (/[.!?][”’\"]?$/.test(previous) && /^[A-Z“]/.test(text))) flush();
        paragraph.push(line);
    }
    flush();
    return blocks;
}

/** PDF prose wraps are physical lines, while table/chart rows must stay apart.
 * The report's own contents supplies subheadings, without inventing a hierarchy
 * or guessing which empty table cell an extracted value belongs to.
 */
function parseOieReport(lines: Line[], inline: Inline, anchors: Map<number, string>, content: string): Block[] {
    const titles = new Set([...content.matchAll(/^(.+?)\s*\.{3,}\s*\d+\s*$/gm)].map(match => match[1].trim()));
    const blocks: Block[] = [];
    let paragraph: Line[] = [];
    const flush = () => {
        if (!paragraph.length) return;
        blocks.push({ kind: "paragraph", sectionId: anchors.get(paragraph[0].start),
            runs: inline(joinedRanges(paragraph)).map(run => ({ ...run, text: run.text.replace(/\n/g, " ") })) });
        paragraph = [];
    };
    for (let index = 0; index < lines.length; index++) {
        const line = lines[index];
        const text = line.text.trim();
        if (!text) { flush(); continue; }
        const runningTitle = /^Office of Institutional Equity \| \d{4} Annual Report$/;
        if (/^\d+$/.test(text) && runningTitle.test(lines[index + 1]?.text.trim() ?? "")) {
            flush();
            blocks.push({ kind: "heading", level: 2, sectionId: anchors.get(line.start),
                runs: inline(joinedRanges([line, lines[++index]])).map(run => ({ ...run, text: run.text.replace(/\n/g, " · ") })) });
            continue;
        }
        const toc = /\.{3,}\s*\d+$/.test(text);
        const heading = !toc && (titles.has(text) || /^(?:[IVX]+\.\s|Appendix [A-Z]$|Table of Contents$|(?:Table|Chart) \d+[. –—]|MESSAGE FROM:)/.test(text));
        if (heading) {
            flush();
            blocks.push({ kind: "heading", level: 3, sectionId: anchors.get(line.start), runs: inline([lineRange(line)]) });
            continue;
        }
        const numericRow = (candidate: Line) => anchors.has(candidate.start) ? null
            : /^([A-Za-z].*?)(\s+[\d,]+%?(?:\s+[\d,]+%?)+)\s*$/.exec(candidate.text);
        const firstRow = numericRow(line);
        if (firstRow) {
            const rows: TableRow[] = [];
            let end = index;
            const width = firstRow[2].trim().split(/\s+/).length;
            while (end < lines.length) {
                const match = numericRow(lines[end]);
                if (!match || match[2].trim().split(/\s+/).length !== width) break;
                const source = lines[end];
                const cells = [inline([{ start: source.start, end: source.start + match[1].length }])];
                for (const value of match[2].matchAll(/[\d,]+%?/g)) {
                    const start = source.start + match[1].length + value.index!;
                    cells.push(inline([{ start, end: start + value[0].length }]));
                }
                rows.push({ cells });
                end++;
            }
            if (rows.length > 1) {
                flush();
                blocks.push({ kind: "table", header: null, rows });
                index = end - 1;
                continue;
            }
        }
        // Preserve every numeric row verbatim, including chart labels, footnote
        // markers, and rows whose PDF extraction omitted empty cells.
        const data = toc || /^(?:[\d,% .]+|\([\dn =,]+\)|[a-z])$/.test(text) || /(?:\s[\d,]+%?){2,}$/.test(text);
        if (data) {
            flush();
            blocks.push({ kind: "paragraph", sectionId: anchors.get(line.start), runs: inline([lineRange(line)]) });
            continue;
        }
        const previous = paragraph.at(-1)?.text.trim() ?? "";
        const definition = /^[A-Z][A-Za-z /–-]{2,65}:\s/.test(text);
        if (anchors.has(line.start) || definition || (/^[a-z]\.\s/.test(text)) || (/[.!?][”’\"]?$/.test(previous) && /^[A-Z“]/.test(text))) flush();
        paragraph.push(line);
    }
    flush();
    return blocks;
}

/** The section ids the blocks carry: every target an outline link can land on. */
export function blockSectionIds(blocks: Block[]): Set<string> {
    const ids = new Set<string>();
    const walk = (list: Block[]) => {
        for (const block of list) {
            if ((block.kind === "heading" || block.kind === "paragraph") && block.sectionId) {
                ids.add(block.sectionId);
            }
            if (block.kind === "quote") walk(block.blocks);
            if (block.kind === "list") {
                for (const item of block.items) {
                    if (item.sectionId) ids.add(item.sectionId);
                    walk(item.blocks);
                }
            }
        }
    };
    walk(blocks);
    return ids;
}

export type RenderOptions = {
    images?: DocumentImage[];
    /** Ranges of `content` the author set in small caps; see lib/small-caps.ts. */
    smallCaps?: SmallCapsRange[];
    /** Ranges of `content` the author set in superscript, kept the same way. */
    superscript?: SmallCapsRange[];
    navigationTargets?: { id: string; offset: number }[];
    /**
     * Set for a spreadsheet, to the delimiter its rows use. See
     * `sheetDelimiter` in lib/csv.ts, which decides this from the mime type.
     */
    sheetDelimiter?: "," | "\t" | null;
};

/**
 * One table per tab, rather than the raw export.
 *
 * A sheet has no headings or paragraphs to find, and running the markdown
 * parser over it produces nonsense -- a row beginning with a hyphen becomes
 * a bullet, and a cell containing an asterisk italicises the rest of the
 * line. A workbook with a single tab is still one table, and its first row
 * is the header. A later tab is announced by a form-feed line (`\fBudget`);
 * that line is the heading, and the rows under it are their own table, so a
 * second header is not swallowed as another data row of the first.
 *
 * Rows are padded to the widest one. Drive pads its export already, but the
 * xlsx path drops trailing empty cells, and a table whose rows disagree about
 * their width renders as a staircase.
 */
function parseSheet(
    lines: Line[],
    delimiter: "," | "\t",
    inline: Inline,
    anchors: Map<number, string>,
): Block[] {
    const blocks: Block[] = [];
    let rows: Line[] = [];
    let heading: { start: number; end: number; sectionId?: string } | null = null;

    const flush = () => {
        if (heading) {
            blocks.push({
                kind: "heading",
                level: 2,
                runs: inline([{ start: heading.start, end: heading.end }]),
                ...(heading.sectionId ? { sectionId: heading.sectionId } : {}),
            });
            heading = null;
        }
        const table = sheetTable(rows, delimiter, inline);
        rows = [];
        if (table) blocks.push(table);
    };

    for (const line of lines) {
        if (line.text.startsWith(SHEET_BREAK)) {
            flush();
            const name = line.text.slice(SHEET_BREAK.length).trim();
            if (name) {
                const lead =
                    line.text.slice(SHEET_BREAK.length).match(/^\s*/)?.[0].length ?? 0;
                const start = line.start + SHEET_BREAK.length + lead;
                heading = {
                    start,
                    end: start + name.length,
                    sectionId: anchors.get(line.start),
                };
            }
            continue;
        }
        if (!isBlank(line.text)) rows.push(line);
    }

    flush();
    return blocks;
}

function sheetTable(
    lines: Line[],
    delimiter: "," | "\t",
    inline: Inline,
): Block | null {
    const rows = lines.map((line) => csvCellRanges(line.text, line.start, delimiter));
    if (rows.length === 0) return null;

    const width = rows.reduce((widest, row) => Math.max(widest, row.length), 0);

    const toRow = (cells: Range[][]): TableRow => ({
        cells: Array.from({ length: width }, (_, index) =>
            inline(cells[index] ?? []),
        ),
    });

    // The first row is a header only if it is not the only row; a
    // single-row sheet is data, and heading it would leave the table empty.
    return {
        kind: "table",
        header: rows.length > 1 ? toRow(rows[0]!) : null,
        rows: (rows.length > 1 ? rows.slice(1) : rows).map(toRow),
    };
}

type ResolvedSpan = { id: string; startOffset: number; endOffset: number };

/**
 * Drop unusable spans and reduce the rest to a non-overlapping, ordered list.
 *
 * Overlapping highlights cannot be represented as a flat sequence of runs, so
 * the first one claims the range. Keep the other links as navigation targets
 * so a short citation inside a longer one still scrolls to its own passage.
 */
function resolveSpans(
    content: string,
    spans: AnnotationSpan[],
) {
    const usable = spans
        .filter(
            (span): span is ResolvedSpan =>
                span.startOffset !== null &&
                span.endOffset !== null &&
                span.startOffset >= 0 &&
                span.endOffset <= content.length &&
                span.startOffset < span.endOffset,
        )
        // Longest first at a given start so the widest highlight wins.
        .sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);

    const kept: ResolvedSpan[] = [];
    const overlaps: { id: string; offset: number }[] = [];
    let cursor = 0;
    for (const span of usable) {
        if (span.startOffset < cursor) {
            overlaps.push({ id: `annotation-${span.id}`, offset: span.startOffset });
            continue;
        }
        kept.push(span);
        cursor = span.endOffset;
    }
    return { kept, overlaps };
}

function toLines(content: string): Line[] {
    const lines: Line[] = [];
    let start = 0;
    for (const text of content.split("\n")) {
        lines.push({ text, start });
        start += text.length + 1;
    }
    return lines;
}

/** A line with its first `width` characters -- a marker -- left behind. */
function afterMarker(line: Line, width: number): Line {
    return { text: line.text.slice(width), start: line.start + width };
}

function isBlank(text: string): boolean {
    return text.trim().length === 0;
}

/** Typed legislative numbering, including Docs' escaped dots and quote indentation. */
function clauseLine(line: Line): { line: Line; depth: number; markerLength: number } | null {
    const quote = QUOTE.exec(line.text);
    const source = quote ? afterMarker(line, quote[0].length) : line;
    const match = /^\s*((?:\d{1,3}(?:\\?\.\d{1,3})+)(?:\\?\.)?|\d{1,3}\\\.)(?=\s|[A-Za-z])\s*/.exec(source.text);
    if (!match) return null;
    const marker = match[1].replace(/\\/g, "");
    return { line: source, depth: marker.replace(/\.$/, "").split(".").length - 1, markerLength: match[0].replace(/\\/g, "").trimEnd().length };
}

/** Whether a line opens a block of its own, and so ends the one before it. */
function startsBlock(text: string): boolean {
    return (
        RULE.test(text) ||
        HEADING.test(text) ||
        QUOTE.test(text) ||
        TABLE_ROW.test(text) ||
        clauseLine({ text, start: 0 }) !== null ||
        itemMarker(text) !== null
    );
}

type MarkerStyle = "number" | "letter" | "roman" | "bullet";

type Marker = {
    ordered: boolean;
    style: MarkerStyle;
    indent: number;
    /** The number the export itself printed, so `<ol>` can start there. */
    number: number;
    /** "i", "v" and "x" are letters too; this is their place in the alphabet. */
    letter?: number;
    width: number;
};

function itemMarker(text: string, bareLetters = false): Marker | null {
    if (RULE.test(text)) return null;

    const ordered = ORDERED.exec(text);
    if (ordered) {
        return {
            ordered: true,
            style: "number",
            indent: ordered[1].length,
            number: Number(ordered[2]),
            width: ordered[0].length,
        };
    }

    const bullet = BULLET.exec(text);
    if (bullet) {
        return {
            ordered: false,
            style: "bullet",
            indent: bullet[1].length,
            number: 1,
            width: bullet[0].length,
        };
    }

    const lettered = LETTERED.exec(text);
    if (lettered && (bareLetters || lettered[1].length > 0)) {
        const name = lettered[2];
        const letter = name.length === 1 ? name.charCodeAt(0) - 96 : undefined;
        const roman = ROMAN.test(name);
        if (!roman && letter === undefined) return null;
        return {
            ordered: true,
            style: roman ? "roman" : "letter",
            indent: lettered[1].length,
            number: roman ? romanValue(name) : letter!,
            letter,
            width: lettered[0].length,
        };
    }

    return null;
}

function romanValue(numeral: string): number {
    const digits: Record<string, number> = { i: 1, v: 5, x: 10 };
    let total = 0;
    for (let index = 0; index < numeral.length; index += 1) {
        const value = digits[numeral[index]!]!;
        const next = digits[numeral[index + 1] ?? ""] ?? 0;
        total += value < next ? -value : value;
    }
    return total;
}

/**
 * A top-level agenda item: "7. **First Reading**", or "1. ## Call to Order".
 *
 * The export marks the agenda's own items only by emphasis. Without this they
 * render as body text while the plain lines under them, set off as separate
 * paragraphs, read as the larger and more important thing.
 */
function isAgendaItem(text: string): boolean {
    const marker = ORDERED.exec(text);
    if (!marker || marker[1].length > 3) return false;
    const rest = text.slice(marker[0].length);

    const heading = HEADING.exec(rest);
    if (heading) {
        const title = rest.slice(heading[0].length);
        return /[\p{L}\p{N}]/u.test(title) && !RULE.test(title);
    }

    const bold = /^\*\*((?:[^*]|\*(?!\*))+)\*\*$/.exec(rest.replace(LINK_LABEL, "$1").trim());
    if (!bold) return false;
    const plain = bold[1]!.replace(/\\(.)/g, "$1").trim();
    return (
        plain.length >= 2 &&
        plain.length <= 100 &&
        /\p{L}/u.test(plain) &&
        !/[.!?]$/.test(plain) &&
        !SENTENCE_VERB.test(plain)
    );
}

/** Drop Docs' heading metadata from display, retaining every source offset. */
function withoutHeadingId(line: Line): Line {
    return { ...line, text: line.text.replace(/\s+\{#[^}\n]+\}\s*$/, "") };
}

function parseBlocks(
    lines: Line[],
    inline: Inline,
    anchors: Map<number, string>,
    minutesEntries?: ReadonlyMap<number, string>,
    slides: ReturnType<typeof presentationSections> = [],
    spreadsheet = false,
): Block[] {
    const blocks: Block[] = [];
    let index = 0;

    while (index < lines.length) {
        const line = lines[index];
        const slide = slides.find(heading => heading.start === line.start);
        if (slide) {
            blocks.push({ kind: "heading", level: 2, sectionId: anchors.get(line.start), runs: inline([{ start: slide.textStart ?? slide.start, end: slide.end }]) });
            if (slide.textStart !== undefined && slide.textStart > slide.start) {
                const body = lines.filter(part => part.start >= slide.start && part.start < slide.textStart!);
                blocks.push(...parseBlocks(body, inline, new Map(), undefined, [], spreadsheet));
            }
            while (index < lines.length && lines[index].start < slide.end) index++;
            continue;
        }

        if (isBlank(line.text)) {
            index += 1;
            continue;
        }

        if (RULE.test(line.text)) {
            blocks.push({ kind: "rule" });
            index += 1;
            continue;
        }

        const heading = HEADING.exec(line.text);
        if (heading) {
            const rest = line.text.slice(heading[0].length);
            // `## ---` is how a horizontal line inside a heading comes out.
            const sectionId = anchors.get(line.start);
            blocks.push(
                RULE.test(rest)
                    ? { kind: "rule" }
                    : {
                        kind: "heading",
                        level: heading[1].length,
                        // Hide exported heading IDs without changing source offsets.
                        runs: inline([lineRange(afterMarker(withoutHeadingId(line), heading[0].length))]),
                        ...(sectionId ? { sectionId } : {}),
                    },
            );
            index += 1;
            continue;
        }

        const clause = clauseLine(line);
        if (clause) {
            const ranges = [lineRange(clause.line)];
            index += 1;
            while (index < lines.length && !isBlank(lines[index].text) && !startsBlock(lines[index].text) && !anchors.has(lines[index].start)) {
                ranges[ranges.length - 1].end += 1;
                ranges.push(lineRange(lines[index]));
                index += 1;
            }
            blocks.push({ kind: "paragraph", runs: inline(ranges), sectionId: anchors.get(line.start),
                clause: { depth: clause.depth, markerLength: clause.markerLength } });
            continue;
        }

        if (QUOTE.test(line.text)) {
            // Docs uses stacked `> > >` markers for indentation rather than for
            // nested quotation, so every depth collapses to one quote.
            const quoted: Line[] = [];
            while (index < lines.length) {
                const marker = QUOTE.exec(lines[index].text);
                if (!marker) break;
                quoted.push(afterMarker(lines[index], marker[0].length));
                index += 1;
            }
            blocks.push({ kind: "quote", blocks: parseBlocks(quoted, inline, anchors, minutesEntries, slides, spreadsheet) });
            continue;
        }

        if (TABLE_ROW.test(line.text)) {
            const rows: Line[] = [];
            while (index < lines.length && TABLE_ROW.test(lines[index].text)) {
                rows.push(lines[index]);
                index += 1;
            }
            blocks.push(parseTable(rows, inline, spreadsheet));
            continue;
        }

        if (itemMarker(line.text)) {
            const list = parseList(lines, index, inline, anchors, null, false, spreadsheet);
            blocks.push(list.block);
            index = list.next;
            continue;
        }

        // A paragraph that opens on a section line is its target as it stands.
        // One the export glued under the end of another paragraph starts a new
        // block there, or the outline would have nothing of its own to scroll
        // to. The ranges are unchanged, so a citation that crosses the break
        // still covers the same characters.
        const paragraph: Line[] = [];
        const emitParagraph = () => {
            if (paragraph.length === 0) return;
            const sectionId = anchors.get(paragraph[0]!.start);
            blocks.push({
                kind: "paragraph",
                runs: inline(joinedRanges(paragraph)),
                ...(sectionId ? { sectionId } : {}),
            });
            paragraph.length = 0;
        };

        while (
            index < lines.length &&
            !isBlank(lines[index]!.text) &&
            !startsBlock(lines[index]!.text)
        ) {
            const next = lines[index]!;
            if (slides.some(heading => heading.start === next.start)) break;
            if (paragraph.length > 0 && anchors.has(next.start)) emitParagraph();
            if (minutesEntries?.has(next.start)) {
                blocks.push({ kind: "heading", level: 2, sectionId: anchors.get(next.start), runs: inline([lineRange(next)]) });
                index += 1;
                continue;
            }
            paragraph.push(next);
            index += 1;
        }

        emitParagraph();
    }

    return blocks;
}

function lineRange(line: Line): Range {
    return { start: line.start, end: line.start + line.text.length };
}

/**
 * Ranges for consecutive lines of one block, keeping the newline between them.
 *
 * The export never soft-wraps a paragraph, so a newline inside one is a break
 * the author typed. Carrying it through as a character means the viewer can
 * reproduce it with `whitespace-pre-wrap` and the offsets stay contiguous.
 * Leading indentation is dropped for the same reason: under pre-wrap it would
 * otherwise show up as a ragged left edge.
 */
function joinedRanges(lines: Line[]): Range[] {
    return lines.map((line, position) => ({
        start: line.start + (/^\s*/.exec(line.text)?.[0].length ?? 0),
        end: line.start + line.text.length + (position < lines.length - 1 ? 1 : 0),
    }));
}

function parseTable(rows: Line[], inline: Inline, spreadsheet = false): Block {
    const toRow = (line: Line): TableRow => ({
        cells: cellRanges(line).map((range) => inline([range], "cell")),
    });

    const headed = rows.length > 1 && TABLE_DELIMITER.test(rows[1].text);

    // Built before the kind is decided so that the runs are produced in
    // document order either way: `inline` hands out citation anchors as it
    // goes, and the first run of a citation is the one that carries it.
    const header = headed ? toRow(rows[0]) : null;
    const body = (headed ? rows.slice(2) : rows).map(toRow);

    // An archived workbook is a grid even when its first cell is a long note
    // and most exported columns are empty. The minutes heuristic would print
    // those columns as an unlabeled aside.
    if (spreadsheet) {
        const compacted = compactSheetColumns(header, body);
        return { kind: "table", header: compacted.header, rows: compacted.rows };
    }

    if (isValueGrid(header ? [header, ...body] : body)) {
        // Docs marks the first row of every table as a header, including a
        // roll whose first row is just the chair and their status. A real
        // header names the columns; it does not mark anyone present.
        if (header && (body.length === 0 || (!isAttendanceHeader(header) && header.cells.some((cell) => ATTENDANCE_STATUS.test(runsText(cell).trim()))))) {
            return { kind: "table", header: null, rows: [header, ...body] };
        }
        return { kind: "table", header, rows: body };
    }

    // The delimiter row is syntax, so it is dropped; the header row is not,
    // and in a layout table it is the first agenda item.
    return { kind: "layout", rows: header ? [header, ...body] : body };
}

function blankCell(): InlineRun[] {
    return [{ text: "", bold: false, italic: false, strike: false, href: null, annotationId: null, anchor: false }];
}

function cellHasContent(cell: InlineRun[] | undefined): boolean {
    if (!cell) return false;
    return runsText(cell).trim().length > 0 || cell.some((run) => run.image || run.annotationId);
}

/**
 * Drop columns and rows an Excel export left blank.
 *
 * The cells that remain are the runs already built, so a citation stays on
 * the text it quotes. A kept column that a short row never had is empty
 * padding and has no source of its own.
 */
function compactSheetColumns(
    header: TableRow | null,
    rows: TableRow[],
): { header: TableRow | null; rows: TableRow[] } {
    const all = header ? [header, ...rows] : rows;
    const width = all.reduce((widest, row) => Math.max(widest, row.cells.length), 0);
    const keep: number[] = [];
    for (let column = 0; column < width; column += 1) {
        if (all.some((row) => cellHasContent(row.cells[column]))) keep.push(column);
    }
    const columns = keep.length > 0 ? keep : [...Array(width).keys()];
    const pick = (row: TableRow): TableRow => ({
        cells: columns.map((column) => row.cells[column] ?? blankCell()),
    });
    const compactedRows = rows.map(pick).filter((row) => row.cells.some((cell) => cellHasContent(cell)));
    return { header: header ? pick(header) : null, rows: compactedRows };
}

/**
 * Whether a pipe table is a roster of values rather than page furniture.
 *
 * Spreadsheets are a separate path (`sheetDelimiter`) and always render as a
 * table. Everything else in a Google Doc that looks like a table is usually
 * the minutes template laying out an agenda item next to who leads it, and
 * those are printed as text. The one grid in a Doc that is still a table is
 * the attendance roll: names in one cell, Present/Absent/Excused in the next.
 */
function isValueGrid(rows: TableRow[]): boolean {
    if (rows.length === 0) return false;

    const columns = rows.reduce((widest, row) => Math.max(widest, row.cells.length), 0);
    if (columns < 2) return false;

    // A minutes row is an item beside a short aside ("All Present", "Chair").
    // A bill's amendment table is two columns of the provision itself, and
    // squeezing the second into that aside collapses both of them.
    return looksLikeAttendance(rows) || hasTwoLongColumns(rows) || looksLikeDataTable(rows) || looksLikeSchedule(rows);
}

/**
 * A grid of column headings and values: a funding table, not an agenda item
 * set beside who leads it.
 *
 * The minutes template is two cells, the item and a short aside. Three or
 * more columns whose first row is a row of short names is a table, and
 * printing it as an aside stacks those columns down the margin.
 */
function looksLikeDataTable(rows: TableRow[]): boolean {
    const columns = rows.reduce((widest, row) => Math.max(widest, row.cells.length), 0);
    if (columns < 3) return false;

    const header = rows[0]!.cells.map((cell) => runsText(cell).trim()).filter((cell) => cell.length > 0);
    if (header.length < 3 || header.some((cell) => cell.length > 40)) return false;

    return rows.slice(1).some((row) => row.cells.filter((cell) => runsText(cell).trim().length > 0).length >= 2);
}

/**
 * Two named columns with the passage in the second: "Date/Time/Location" and
 * "Activity". The minutes template is the other way round, the item first and
 * a short aside after it, so a passage in the second column is no aside.
 */
function looksLikeSchedule(rows: TableRow[]): boolean {
    if (rows.length < 3 || rows.some((row) => row.cells.length !== 2)) return false;
    const length = (row: TableRow, column: number) => runsText(row.cells[column]!).trim().length;
    const [header, ...body] = rows as [TableRow, ...TableRow[]];
    if ([0, 1].some((column) => length(header, column) === 0 || length(header, column) > 40)) return false;
    return body.every((row) => length(row, 0) < 80) && body.some((row) => length(row, 1) >= 80);
}

/** Two different columns each hold a passage, not a label. */
function hasTwoLongColumns(rows: TableRow[]): boolean {
    const longest: number[] = [];
    for (const row of rows) {
        row.cells.forEach((cell, index) => {
            const length = runsText(cell).trim().length;
            longest[index] = Math.max(longest[index] ?? 0, length);
        });
    }
    return longest.filter((length) => length >= 80).length >= 2;
}

const ATTENDANCE_STATUS = /^(present|absent|excused|unexcused|late|here)\b/i;

/** Column labels, unlike a cell containing both a label and a roster. */
function isAttendanceHeader(row: TableRow): boolean {
    return row.cells.length >= 2 && row.cells.every(cell =>
        /^(?:present|absent|excused|unexcused|late|here)\s*:?$/i.test(runsText(cell).trim()),
    );
}

function looksLikeAttendance(rows: TableRow[]): boolean {
    // A column can hold an entire roster. Its total length does not make
    // the opposite column an agenda aside; keep the authored grid intact.
    if (rows[0] && isAttendanceHeader(rows[0])) return true;
    const cells = rows
        .flatMap((row) => row.cells.map((cell) => runsText(cell).trim()))
        .filter(Boolean);

    const statuses = cells.filter((cell) => ATTENDANCE_STATUS.test(cell)).length;
    if (statuses < 2) return false;

    // "All Present" on an agenda row is a status word, but the rest of that
    // row is a sentence. A roster's other cells are names and seats.
    return cells.every((cell) => ATTENDANCE_STATUS.test(cell) || cell.length <= 60);
}

/**
 * Every pipe table in a document, as offsets into it: tables, then rows, then
 * cells. Delimiter rows are syntax and are left out.
 *
 * Exported for lib/cells.ts, which repairs cells at ingest and has to agree
 * with this module about where one begins and ends -- a repair written into a
 * span the renderer then read differently would be worse than no repair.
 */
export function markdownTables(content: string): SourceRange[][][] {
    const tables: SourceRange[][][] = [];
    let rows: SourceRange[][] | null = null;

    for (const line of toLines(content)) {
        if (!TABLE_ROW.test(line.text)) {
            if (rows) tables.push(rows);
            rows = null;
            continue;
        }

        rows ??= [];
        if (!TABLE_DELIMITER.test(line.text)) rows.push(cellRanges(line));
    }

    if (rows) tables.push(rows);

    return tables;
}

/** The cells of `| a | b |`, as trimmed ranges into the document. */
function cellRanges(line: Line): Range[] {
    const ranges: Range[] = [];
    let cell: number | null = null;

    for (let index = 0; index < line.text.length; index += 1) {
        const character = line.text[index];
        // An escaped pipe belongs to the cell, not to the table.
        if (character === "\\") {
            index += 1;
            continue;
        }
        // Neither does one inside a link, which Docs writes without escaping:
        // `[S.B. 26-27 | The Accountability Act](...)` is a single cell.
        if (character === "[") {
            const link = LINK.exec(line.text.slice(index));
            if (link) {
                index += link[0].length - 1;
                continue;
            }
        }
        if (character !== "|") continue;

        if (cell !== null) ranges.push(trimmedRange(line, cell, index));
        cell = index + 1;
    }

    // A row that forgot its closing pipe still has a last cell.
    if (cell !== null && line.text.slice(cell).trim().length > 0) {
        ranges.push(trimmedRange(line, cell, line.text.length));
    }

    return ranges;
}

function trimmedRange(line: Line, from: number, to: number): Range {
    let start = from;
    let end = to;
    while (start < end && /\s/.test(line.text[start])) start += 1;
    while (end > start && /\s/.test(line.text[end - 1])) end -= 1;
    return { start: line.start + start, end: line.start + end };
}

type PendingItem = {
    headingMarker?: InlineRun[];
    checked?: boolean;
    ranges: Range[];
    blocks: Block[];
    /** Non-zero when the item's own text is a heading; see below. */
    headingLevel: number;
    sectionId?: string;
    value?: number;
    typedMarker?: number;
    /** An agenda item's heading, already the first of its blocks. */
    title?: HeadingBlock;
};

/**
 * A list under an agenda item: the column the agenda's own items start at,
 * and the number the next of them will carry.
 */
type AgendaContext = { indent: number; next: number };

/** A line indented under the item above it that is not a block of its own. */
function isIndentedText(text: string): boolean {
    return /^\s+\S/.test(text) && !startsBlock(text);
}

/**
 * One list, from `from` until a line that belongs to something else.
 *
 * Indentation decides nesting: deeper than the first item starts a sublist,
 * shallower hands the line back to the caller. The export is inconsistent
 * about widths -- 2, 3, 4 and 6 spaces all appear -- so relative depth is the
 * only workable rule.
 *
 * An agenda is the exception. Its sub-items often come out at the same column
 * as the items themselves ("1. Present" right under "1. **Call to Order**"),
 * so there the emphasis decides: everything up to the next agenda item belongs
 * to the one above it, as lib/outline.ts reads it too.
 */
function parseList(
    lines: Line[],
    from: number,
    inline: Inline,
    anchors: Map<number, string>,
    agenda: AgendaContext | null = null,
    nested = false,
    spreadsheet = false,
): { block: Block; next: number } {
    const isAgenda = !nested && isAgendaItem(lines[from].text);
    const bare = isAgenda || agenda !== null;
    const first = itemMarker(lines[from].text, bare)!;
    const items: ListItem[] = [];
    let current: PendingItem | null = null;
    /** The ordinal of the last item at this list's own depth. */
    let last = Number.NaN;
    let index = from;

    const finish = () => {
        if (!current) return;
        const value = first.ordered && current.value !== undefined ? { value: current.value } : {};
        if (current.title) {
            items.push({ runs: [], blocks: current.blocks, ...value });
            current = null;
            return;
        }
        const runs = inline(current.ranges);
        const sectionId = current.sectionId;
        items.push(
            current.headingLevel > 0
                ? {
                    runs: current.headingMarker ?? [],
                    ...(current.typedMarker ? { typedMarker: current.typedMarker } : {}),
                    blocks: [
                        {
                            kind: "heading",
                            level: current.headingLevel,
                            runs,
                            ...(sectionId ? { sectionId } : {}),
                        },
                        ...current.blocks,
                    ],
                    ...value,
                }
                : {
                    runs,
                    blocks: current.blocks,
                    ...(sectionId ? { sectionId } : {}),
                    ...value,
                    ...(current.typedMarker ? { typedMarker: current.typedMarker } : {}),
                    ...(current.checked !== undefined ? { checked: current.checked } : {}),
                },
        );
        current = null;
    };

    const sublist = () => {
        const context = isAgenda ? { indent: first.indent, next: last + 1 } : agenda;
        const child = parseList(lines, index, inline, anchors, context, true, spreadsheet);
        if (current) current.blocks.push(child.block);
        else items.push({ runs: [], blocks: [child.block] });
        index = child.next;
    };

    const startAgendaItem = (line: Line, marker: Marker) => {
        const rest = line.text.slice(marker.width);
        const heading = HEADING.exec(rest);
        const range = lineRange(afterMarker(heading ? withoutHeadingId(line) : line, marker.width + (heading?.[0].length ?? 0)));
        const sectionId = anchors.get(line.start);
        if (isBlank(line.text.slice(range.start - line.start))) {
            current = { ranges: [range], blocks: [], headingLevel: 0, sectionId, value: marker.number };
            return;
        }
        // Inlined here rather than in `finish`, so the item's title claims a
        // citation's anchor before the notes under it do.
        const title: HeadingBlock = {
            kind: "heading",
            level: 2,
            runs: inline([range]),
            marker: line.text.slice(marker.indent, marker.width).trim(),
            ...(sectionId ? { sectionId } : {}),
        };
        current = { ranges: [], blocks: [title], headingLevel: 0, value: marker.number, title };
    };

    while (index < lines.length) {
        const line = lines[index];

        if (isBlank(line.text)) {
            // Docs leaves a blank line between items often enough that ending
            // the list here would restart the numbering mid-agenda. One blank
            // line before another item keeps the list together.
            const following = lines[index + 1];
            const next = following ? itemMarker(following.text, bare) : null;
            if (next && next.indent >= first.indent) {
                index += 1;
                continue;
            }
            // So does a note indented under an agenda item, like the reminder
            // under "Adjournment".
            if (current?.title && following && isIndentedText(following.text)) {
                index += 1;
                continue;
            }
            break;
        }

        // Docs draws a line under each agenda item, and the export puts it on
        // the next line as `---`. Read as a rule it would end the agenda after
        // its first item.
        if (current?.title && current.blocks.length === 1 && /^\s*-{3,}\s*$/.test(line.text)) {
            current.title.ruled = true;
            index += 1;
            continue;
        }

        const marker = itemMarker(line.text, bare);

        if (!marker) {
            if (current?.title && isIndentedText(line.text)) {
                const note: Line[] = [];
                while (index < lines.length && isIndentedText(lines[index]!.text)) {
                    note.push(lines[index]!);
                    index += 1;
                }
                current.blocks.push(...parseBlocks(note, inline, anchors, undefined, [], spreadsheet));
                continue;
            }
            // A wrapped line continues the item above it. A section does not:
            // "i. Excused" is indented like a wrap and is its own target.
            if (
                current &&
                !current.title &&
                !anchors.has(line.start) &&
                /^\s+\S/.test(line.text) &&
                !startsBlock(line.text)
            ) {
                const last = current.ranges[current.ranges.length - 1];
                last.end += 1;
                current.ranges.push({
                    start: line.start + (/^\s*/.exec(line.text)?.[0].length ?? 0),
                    end: line.start + line.text.length,
                });
                index += 1;
                continue;
            }
            break;
        }

        if (index > from && agenda && marker.indent <= agenda.indent) {
            // The next agenda item ends the notes under this one. So does a
            // plain line numbered as the item after it: "6. Student Advisory
            // Board" following "1." to "4." under item 5.
            const resumes =
                marker.style === "number" &&
                marker.number === agenda.next &&
                marker.number !== last + 1;
            if (isAgendaItem(line.text) || resumes) break;
        }

        // A plain list gives way to an agenda that starts partway down it.
        if (
            index > from &&
            !nested &&
            !isAgenda &&
            marker.indent <= first.indent &&
            isAgendaItem(line.text)
        ) {
            break;
        }

        if (marker.indent < first.indent) break;

        const style: MarkerStyle =
            first.style === "letter" && marker.letter === last + 1 ? "letter" : marker.style;
        const ordinal = style === "letter" ? (marker.letter ?? marker.number) : marker.number;
        // The export indents "b." and "c." under "a." even when they are the
        // same kind of item. A sublist starts again from one.
        const continues =
            !isAgenda && first.ordered && style === first.style && ordinal > 1 && ordinal === last + 1;

        if (marker.indent > first.indent && !continues) {
            sublist();
            continue;
        }

        if (isAgenda) {
            // "3. Public Input", unbolded between two bold items, is still the
            // third item of the agenda rather than a note under the second.
            const sequel = marker.style === "number" && marker.number === last + 1;
            if (sequel || isAgendaItem(line.text)) {
                finish();
                startAgendaItem(line, marker);
                last = marker.number;
                index += 1;
            } else {
                sublist();
            }
            continue;
        }

        // A bulleted list starting where a numbered one left off is a new list.
        if (style !== first.style) break;

        finish();

        // Docs nests a heading inside a list item -- "1. ## Call to Order" --
        // whenever an agenda item is styled as a heading in the source.
        const rest = line.text.slice(marker.width);
        const heading = HEADING.exec(rest);
        const typed = marker.style === "letter" || marker.style === "roman";
        const width = typed && !heading ? marker.indent : marker.width + (heading?.[0].length ?? 0);
        const task = !first.ordered && !heading ? /^\[([ xX])\]\s+/.exec(rest) : null;

        current = {
            ranges: [lineRange(afterMarker(heading ? withoutHeadingId(line) : line, width + (task?.[0].length ?? 0)))],
            // A typed marker belongs in the list margin, outside the heading.
            ...(typed && heading ? { headingMarker: inline([trimmedRange(line, marker.indent, marker.width)]) } : {}),
            ...(task ? { checked: task[1].toLowerCase() === "x" } : {}),
            blocks: [],
            headingLevel: heading ? heading[1].length : 0,
            sectionId: anchors.get(line.start),
            value: ordinal,
            ...(typed
                ? { typedMarker: line.text.slice(marker.indent, marker.width).trimEnd().length }
                : {}),
        };
        last = ordinal;
        index += 1;
    }

    finish();

    return {
        block: {
            kind: "list",
            ordered: first.ordered,
            start: first.number,
            items,
            ...(first.style === "letter" || first.style === "roman"
                ? { numbering: first.style }
                : {}),
            ...(isAgenda ? { agenda: true } : {}),
        },
        next: index,
    };
}

/** The characters of `ranges`, with the offset each one came from. */
function flatten(
    content: string,
    ranges: Range[],
): { text: string; offsets: number[] } {
    const characters: string[] = [];
    const offsets: number[] = [];

    for (const range of ranges) {
        for (let index = range.start; index < range.end; index += 1) {
            characters.push(content[index]);
            offsets.push(index);
        }
    }

    return { text: characters.join(""), offsets };
}

/**
 * Minutes labels and speaker turns, used only when a cell is still one line.
 *
 * Tight on purpose: a colon after a short name is how these notes are taken,
 * and a URL or `Intr. Peter Tarpley` must not start a new line.
 */
const CELL_LABEL =
    /^(Discussion:|Changes Made:|Decision:|S-B\.|Motion by |Aye:|Nay:|Abstain:|Second:)/i;
const CELL_SPEAKER = /^[A-Za-z]{3,}(?:\s+\([^)]+\))?:/;

function suggestCellBreaks(input: {
    text: string;
    offsets: number[];
}): { text: string; offsets: number[] } {
    // HTML-restored paragraphs are authoritative. Guessing additional breaks
    // splits ordinary phrases such as "the role of Chair:" before "Chair:".
    if (/<br\s*\/?>/i.test(input.text)) return input;
    // Legislative comparison cells are prose, not speaker transcripts.
    // In particular, "represented group:" and "Disabled Students:" must
    // not be split before their last word as though it were a speaker name.
    const legislative = /^\s*[*_]*\d+(?:\\?\.\d+){2,}/.test(input.text);
    const characters: string[] = [];
    const offsets: number[] = [];
    let index = 0;
    let skipUntil = 0;

    while (index < input.text.length) {
        if (input.text[index] === "[") {
            const link = LINK.exec(input.text.slice(index));
            if (link) {
                for (let step = 0; step < link[0].length; step += 1) {
                    characters.push(input.text[index + step]!);
                    offsets.push(input.offsets[index + step]!);
                }
                index += link[0].length;
                continue;
            }
        }

        const atWord = index === 0 || /\s/.test(input.text[index - 1]!);
        const rest = input.text.slice(index);
        if (atWord && index > 0 && index >= skipUntil) {
            const label = CELL_LABEL.exec(rest);
            // Keep redlined clause numbers together (4.3.~~7~~8.1), and
            // restore only whitespace before a numbered provision. Offsets
            // still refer to the original export for citation highlighting.
            const provision = /^(?:[*_]*\d+)(?:\\?\.[\d~*_]+){2,}\.?\s+/.test(rest);
            if (legislative ? provision : label || CELL_SPEAKER.test(rest)) {
                if (characters.length > 0 && /\s/.test(characters[characters.length - 1]!)) {
                    characters.pop();
                    offsets.pop();
                }
                characters.push("\n");
                offsets.push(input.offsets[index]!);
                if (label) skipUntil = index + label[0].length;
            }
        }

        characters.push(input.text[index]!);
        offsets.push(input.offsets[index]!);
        index += 1;
    }

    return { text: characters.join(""), offsets };
}

/**
 * Turn a block's ranges into styled runs, split wherever a citation begins or
 * ends.
 *
 * Markers are consumed rather than emitted, so `**Treasurer**` yields one bold
 * run of `Treasurer` whose characters still map back to offsets inside the
 * asterisks. A highlight covering the whole phrase therefore covers the run,
 * and a highlight covering half of it splits the run in the right place.
 */
/** Whether an offset is inside one of `ranges` (sorted), for offsets read in increasing order. */
function rangeCursor(ranges: SmallCapsRange[]): (offset: number) => boolean {
    let index = 0;
    return offset => {
        while (index < ranges.length && ranges[index]!.end <= offset) index += 1;
        const range = ranges[index];
        return !!range && range.start <= offset;
    };
}

function inlineRuns(
    content: string,
    ranges: Range[],
    spans: ResolvedSpan[],
    anchored: Set<string>,
    mode?: "cell",
    navigationTargets: { id: string; offset: number }[] = [],
    images: DocumentImage[] = [],
    smallCaps: SmallCapsRange[] = [],
    superscript: SmallCapsRange[] = [],
): InlineRun[] {
    let flattened = flatten(content, ranges);
    // Layout cells keep an hour of notes. HTML may have restored some
    // paragraphs; the rest still read as one line, so speaker turns and
    // minutes labels are broken out here for display only.
    if (mode === "cell") {
        flattened = suggestCellBreaks(flattened);
    }
    const { text, offsets } = flattened;
    const runs: InlineRun[] = [];

    let bold = false;
    let italic = false;
    let strike = false;
    let href: string | null = null;

    let buffer = "";
    let bufferId: string | null = null;
    let bufferAnchor = false;
    let bufferSmallCaps = false;
    let bufferSuperscript = false;
    // Offsets only ever increase, so one forward cursor covers the block.
    let spanIndex = 0;
    const smallCapsAt = rangeCursor(smallCaps);
    const superscriptAt = rangeCursor(superscript);

    function flush() {
        if (!buffer) return;
        runs.push({
            text: buffer,
            bold,
            italic,
            strike,
            ...(bufferSmallCaps ? { smallCaps: true as const } : {}),
            ...(bufferSuperscript ? { superscript: true as const } : {}),
            href,
            annotationId: bufferId,
            anchor: bufferAnchor,
        });
        buffer = "";
        bufferAnchor = false;
    }

    function annotationAt(offset: number): string | null {
        while (spanIndex < spans.length && spans[spanIndex].endOffset <= offset) {
            spanIndex += 1;
        }
        const span = spans[spanIndex];
        return span && span.startOffset <= offset ? span.id : null;
    }

    function emit(character: string, index: number) {
        for (const target of navigationTargets) {
            const key = `navigation:${target.id}`;
            if (!anchored.has(key) && offsets[index] >= target.offset && ranges.some(range => range.start <= target.offset && target.offset < range.end)) {
                flush();
                runs.push({ text: "", bold: false, italic: false, strike: false, href: null, annotationId: null, anchor: false, navigationId: target.id });
                anchored.add(key);
            }
        }
        const caps = smallCapsAt(offsets[index]);
        const raised = superscriptAt(offsets[index]);
        if (caps !== bufferSmallCaps || raised !== bufferSuperscript) {
            flush();
            bufferSmallCaps = caps;
            bufferSuperscript = raised;
        }
        const id = annotationAt(offsets[index]);
        if (id !== bufferId) {
            flush();
            bufferId = id;
            if (id !== null && !anchored.has(id)) {
                anchored.add(id);
                bufferAnchor = true;
            }
        }
        buffer += character;
    }

    function insertImages(index: number) {
        const offset = offsets[index] ?? ranges.at(-1)?.end ?? 0;
        for (const [ordinal, image] of images.entries()) {
            const key = `image:${image.src}:${image.offset}:${ordinal}`;
            // Table cells trim edge spaces; an image at that edge still belongs
            // to the cell. Never cross a pipe, newline, or non-space character.
            const belongs = ranges.some(range =>
                (range.start <= image.offset && image.offset <= range.end) ||
                (image.offset > range.end && /^[ \t]*$/.test(content.slice(range.end, image.offset))) ||
                (image.offset < range.start && /^[ \t]*$/.test(content.slice(image.offset, range.start))));
            if (anchored.has(key) || !belongs || (offset < image.offset && index < text.length)) continue;
            flush();
            runs.push({ text: "", image: { src: image.src, alt: image.alt, width: image.width, height: image.height, inline: true, ...(image.seal ? { seal: true } : {}), ...(image.marker ? { marker: true } : {}) },
                bold: false, italic: false, strike: false, href: null, annotationId: null, anchor: false });
            anchored.add(key);
        }
    }

    let linkTextEnd = -1;
    let linkResumeAt = -1;
    let index = 0;

    while (index < text.length) {
        insertImages(index);
        // `>=` rather than `==`: an escape at the end of the label can step
        // over the closing bracket, and a link left open would swallow the block.
        if (linkTextEnd !== -1 && index >= linkTextEnd) {
            flush();
            href = null;
            index = linkResumeAt;
            linkTextEnd = -1;
            continue;
        }

        const character = text[index];

        // A break lib/cells.ts restored inside a flattened cell, rendered as
        // the newline it stands for. The viewer is pre-wrap, so it shows.
        const breakWidth = cellBreakAt(text, index);
        if (breakWidth > 0) {
            emit("\n", index);
            index += breakWidth;
            continue;
        }

        if (
            character === "\\" &&
            index + 1 < text.length &&
            ESCAPABLE.test(text[index + 1])
        ) {
            emit(text[index + 1], index + 1);
            index += 2;
            continue;
        }

        if (linkTextEnd === -1 && character === "[") {
            const link = LINK.exec(text.slice(index));
            if (link) {
                const [whole, label, url] = link;
                // `[****](url)` is all that is left of an inline image once the
                // payload is stripped at ingest: a link with nothing to click.
                if (!/[^\s*~]/.test(label)) {
                    index += whole.length;
                    continue;
                }

                flush();
                const target = url.replace(/\\([^0-9A-Za-z])/g, "$1");
                // An unsafe or relative target keeps its words and loses its link.
                href = SAFE_URL.test(target) ? target : null;
                linkTextEnd = index + 1 + label.length;
                linkResumeAt = index + whole.length;
                index += 1;
                continue;
            }
        }

        // A bare address, as a PDF or a plain-text export prints it. The words
        // stay exactly as stored; only the run is made a link.
        if (linkTextEnd === -1 && (character === "h" || character === "w" || character === "H" || character === "W")
            && !/[\w/.@:-]/.test(text[index - 1] ?? "")) {
            const length = bareUrlLength(text, index);
            if (length > 0) {
                flush();
                const target = text.slice(index, index + length).replace(/\\([^0-9A-Za-z])/g, "$1");
                href = /^www\./i.test(target) ? `https://${target}` : target;
                linkTextEnd = index + length;
                linkResumeAt = linkTextEnd;
            }
        }

        if (character === "~" && text[index + 1] === "~") {
            if (strike || text.indexOf("~~", index + 2) !== -1) {
                flush();
                strike = !strike;
                index += 2;
                continue;
            }
        }

        if (character === "*") {
            let width = 1;
            while (width < 3 && text[index + width] === "*") width += 1;

            // A marker that never closes, or one followed by a space, is a
            // literal asterisk; treating it as emphasis would italicise the
            // rest of the block.
            const opening = !bold && !italic;
            const closes = text.indexOf("*", index + width) !== -1;
            const dangling = /^\s?$/.test(text[index + width] ?? "");

            if (!opening || (closes && !dangling)) {
                flush();
                if (width >= 2) bold = !bold;
                if (width !== 2) italic = !italic;
                index += width;
                continue;
            }
        }

        emit(character, index);
        index += 1;
    }

    flush();

    insertImages(text.length);
    return runs;
}
