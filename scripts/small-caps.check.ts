/**
 * Checks that small caps from a Doc's Word export land on the right words of
 * the stored markdown, and that the renderer marks exactly those words.
 */
import assert from "node:assert/strict";
import { smallCapsRanges, storedSmallCaps, textStyleRanges } from "../lib/small-caps";
import { renderDocument, type InlineRun } from "../lib/render";

const caps = (text: string) => ({ text, smallCaps: true });
const plain = (text: string) => ({ text, smallCaps: false });
const shown = (content: string, ranges: { start: number; end: number }[]) =>
    ranges.map(range => content.slice(range.start, range.end));

// The MCASA bill's caption, as the Word export runs it and as the markdown
// export writes it: bold markers, an escaped hyphen, a footnote number Drive
// writes inline and Word keeps in footnotes.xml.
const caption = "**SENATE**\n**of the**\n**Student Government Association**\n\n**S-B.114.12.01.26-X**\n\n"
    + "**Introduced by:** Whiting School of Engineering Senator\n\n"
    + "**SECTION 1 \\- TITLE AND DEFINITIONS.**\n\nThis Bill may be referred to as the MCASA Act1 of 2026.";
const captionRuns = [
    caps("SENATE"), caps("of the"), caps("Student Government Association"), caps("S-B.114.12.01.26-X"),
    caps("Introduced by: "), plain("Whiting School of Engineering Senator"),
    plain("SECTION 1 - TITLE AND DEFINITIONS."), plain("This Bill may be referred to as the "),
    caps("MCASA Act"), plain(" of 2026."),
];
assert.deepEqual(shown(caption, smallCapsRanges(caption, captionRuns)), [
    "SENATE**\n**of the**\n**Student Government Association**\n\n**S-B.114.12.01.26-X**\n\n**Introduced by",
    "MCASA Act",
], "neighbouring small-caps runs join across markup; a footnote number does not throw the rest off");

// Link targets are not words on the page: "Price" is not matched inside "https".
const table = "| [Vendor](https://example.com/p/r/i/c/e) | Price |";
assert.deepEqual(shown(table, smallCapsRanges(table, [caps("Vendor"), plain(" "), caps("Price")])),
    ["Vendor", "Price"], "a link's target is skipped");

// A Word export of some other text places nothing rather than guessing.
assert.deepEqual(smallCapsRanges("An entirely different document about the budget.",
    [caps("SENATE of the Student Government Association"), plain("BE IT ENACTED by the Senate")]), []);
assert.deepEqual(smallCapsRanges(caption, captionRuns.map(run => ({ ...run, smallCaps: false }))), [],
    "a Doc without small caps costs nothing");

// Stored ranges are trusted only inside the text they describe.
assert.deepEqual(storedSmallCaps([{ start: 0, end: 4 }, { start: 3, end: 99 }, { start: 5, end: 5 }, "junk"], 10),
    [{ start: 0, end: 4 }]);

// The renderer marks the runs inside a range, and only those.
const content = "**BE IT ENACTED** by the Senate, assembled, that:";
const enacted = content.indexOf("BE IT ENACTED");
const blocks = renderDocument(content, [], { smallCaps: [{ start: enacted, end: content.indexOf(", assembled") }] });
const runs = (blocks[0] as { runs: InlineRun[] }).runs;
assert.deepEqual(runs.map(run => [run.text, !!run.smallCaps, run.bold]), [
    ["BE IT ENACTED", true, true],
    [" by the Senate", true, false],
    [", assembled, that:", false, false],
]);
assert.ok(renderDocument(content, []).every(block => !JSON.stringify(block).includes("smallCaps")),
    "no ranges, no flag");

// Superscripts: the "st" of "1st day", which the markdown writes as a plain "1st",
// inside a small-caps reading line.
const reading = "Presented for **First Reading** this **1st** day of **December** in the year **2026**";
const readingRuns = [caps("Presented for "), caps("First Reading"), caps(" this "), caps("1"),
    { text: "st", smallCaps: true, verticalAlign: "superscript" as const }, caps(" day of December in the year 2026")];
const styles = textStyleRanges(reading, readingRuns);
assert.deepEqual(shown(reading, styles.superscript), ["st"], "only the raised letters are superscript");
assert.equal(styles.smallCaps.length, 1, "the small caps around them stay one range");
// A footnote marker is raised whole: the brackets too, markdown escapes and all.
const footnoted = "the federally recognized state sexual assault coalition of Maryland.\\[1\\]\n\n2) MCASA";
const footnoteStyles = textStyleRanges(footnoted, [plain("the federally recognized state sexual assault coalition of Maryland."),
    { text: "[1]", smallCaps: false, verticalAlign: "superscript" as const }, plain("MCASA")]);
assert.deepEqual(shown(footnoted, footnoteStyles.superscript), ["\\[1\\]"]);
const footnoteRuns = (renderDocument(footnoted, [], { superscript: footnoteStyles.superscript })[0] as { runs: InlineRun[] }).runs;
assert.deepEqual(footnoteRuns.filter(run => run.superscript).map(run => run.text), ["[1]"], "drawn as [1], raised");
const readingBlocks = renderDocument(reading, [], { superscript: styles.superscript });
assert.deepEqual((readingBlocks[0] as { runs: InlineRun[] }).runs.filter(run => run.superscript).map(run => run.text), ["st"]);

console.log("small-caps checks passed");
