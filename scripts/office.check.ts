/**
 * Checks that an uploaded workbook contributes every tab, not only sheet1,
 * and that the ZIP reader opens the archives real tools write.
 *
 * Drive's xlsx export streams: every entry is deflated with bit 3 set, the
 * local header's sizes are zero, and the real sizes are in a data
 * descriptor after the payload and in the central directory. The fixtures
 * here are written that way, because a reader that only walks local headers
 * passes a hand-built stored ZIP and opens no Drive export at all.
 */
import { deflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { throws } from "node:assert/strict";
import { archiveWordMarkdown } from "./archive-word";
import { renderDocument, type Block } from "../lib/render";
import { csvCellRanges, formatDelimited, parseCsvLine } from "../lib/csv";
import { docxToMarkdown, docxToText, xlsxSheets, xlsxToText } from "../lib/office";
import { inLinkDestination, relocateQuote, sameLetters, sameWords, splitSources } from "../lib/docx-refresh";

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown) {
    if (condition) {
        console.log(`  ok   ${label}`);
    } else {
        failures += 1;
        console.log(`  FAIL ${label}`, detail ?? "");
    }
}

/** A deflated ZIP laid out the way Drive's export lays one out. */
function encodeZip(files: Record<string, string>): Buffer {
    const local: Buffer[] = [];
    const central: Buffer[] = [];
    let offset = 0;

    for (const [name, text] of Object.entries(files)) {
        const fileName = Buffer.from(name);
        const data = deflateRawSync(Buffer.from(text));
        const size = Buffer.byteLength(text);

        const header = Buffer.alloc(30);
        header.writeUInt32LE(0x04034b50, 0);
        header.writeUInt16LE(0x0808, 6);
        header.writeUInt16LE(8, 8);
        header.writeUInt16LE(fileName.length, 26);

        // The CRC is left zero; the reader trusts the directory's sizes.
        const descriptor = Buffer.alloc(16);
        descriptor.writeUInt32LE(0x08074b50, 0);
        descriptor.writeUInt32LE(data.length, 8);
        descriptor.writeUInt32LE(size, 12);

        const entry = Buffer.alloc(46);
        entry.writeUInt32LE(0x02014b50, 0);
        entry.writeUInt16LE(0x0808, 8);
        entry.writeUInt16LE(8, 10);
        entry.writeUInt32LE(data.length, 20);
        entry.writeUInt32LE(size, 24);
        entry.writeUInt16LE(fileName.length, 28);
        entry.writeUInt32LE(offset, 42);

        local.push(header, fileName, data, descriptor);
        central.push(entry, fileName);
        offset += 30 + fileName.length + data.length + 16;
    }

    const directory = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(central.length / 2, 8);
    end.writeUInt16LE(central.length / 2, 10);
    end.writeUInt32LE(directory.length, 12);
    end.writeUInt32LE(offset, 16);

    return Buffer.concat([...local, directory, end]);
}

const RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

const workbook = encodeZip({
    "[Content_Types].xml": "<Types/>",
    "xl/media/image1.png": "not really a png",
    "xl/workbook.xml":
        `<workbook xmlns:r="${RELS}"><workbookPr/><sheets>` +
        `<sheet state="visible" name="Roster" sheetId="1" r:id="rId1"/>` +
        `<sheet state="visible" name="Chart" sheetId="2" r:id="rId2"/>` +
        `<sheet state="hidden" name="Ways &amp; Means" sheetId="3" r:id="rId3"/>` +
        `<sheet state="visible" name="Blank" sheetId="4" r:id="rId4"/>` +
        `<sheet state="visible" name="Kinds" sheetId="5" r:id="rId5"/>` +
        `</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels":
        `<Relationships>` +
        `<Relationship Id="rId9" Type="${RELS}/styles" Target="styles.xml"/>` +
        `<Relationship Id="rId1" Type="${RELS}/worksheet" Target="worksheets/sheet1.xml"/>` +
        `<Relationship Id="rId2" Type="${RELS}/chartsheet" Target="chartsheets/sheet1.xml"/>` +
        `<Relationship Id="rId3" Type="${RELS}/worksheet" Target="/xl/worksheets/sheet3.xml"/>` +
        `<Relationship Id="rId4" Type="${RELS}/worksheet" Target="worksheets/sheet4.xml"/>` +
        `<Relationship Id="rId5" Type="${RELS}/worksheet" Target="./worksheets/sheet5.xml"/>` +
        `</Relationships>`,
    "xl/styles.xml":
        `<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="mmm&quot; &quot;d"/></numFmts>` +
        `<cellStyleXfs count="1"><xf numFmtId="0"/></cellStyleXfs>` +
        `<cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/>` +
        `<xf numFmtId="164"><alignment wrapText="1"/></xf><xf numFmtId="2"/></cellXfs></styleSheet>`,
    "xl/sharedStrings.xml":
        `<sst>` +
        `<si><t>Ada</t></si>` +
        `<si><r><rPr><b/></rPr><t xml:space="preserve">Civic </t></r><r><t>Engagement</t></r></si>` +
        `<si><t>漢字</t><rPh sb="0" eb="2"><t>カンジ</t></rPh><phoneticPr fontId="1"/></si>` +
        `<si/>` +
        `<si><t/></si>` +
        `<si><t>after the empties</t></si>` +
        `<si><t>two&#10;lines, quoted "here"</t></si>` +
        `<si><t>Tom &amp;lt;3 &#x1F600;</t></si>` +
        `<si><t>carriage_x000D_return</t></si>` +
        `</sst>`,
    "xl/worksheets/sheet1.xml":
        `<worksheet><sheetData>` +
        `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>` +
        `<row r="2" spans="1:3"/>` +
        `<row r="3"><c r="A3" t="inlineStr"><is><t>Grace</t></is></c><c r="B3" s="1"/><c r="C3"><v>1.0</v></c></row>` +
        `</sheetData></worksheet>`,
    "xl/chartsheets/sheet1.xml": `<chartsheet/>`,
    "xl/worksheets/sheet2.xml":
        `<worksheet><sheetData><row><c r="A1" t="inlineStr"><is><t>IGNORE ME</t></is></c></row></sheetData></worksheet>`,
    "xl/worksheets/sheet3.xml":
        `<worksheet><sheetData>` +
        `<row><c r="A1" t="inlineStr"><is><t>Coffee</t></is></c><c r="B1"><v>12</v></c></row>` +
        `</sheetData></worksheet>`,
    "xl/worksheets/sheet4.xml": `<worksheet><sheetData/></worksheet>`,
    "xl/worksheets/sheet5.xml":
        `<worksheet><sheetData>` +
        `<row r="1"><c r="A1" t="s"><v>2</v></c><c r="B1" t="s"><v>3</v></c><c r="C1" t="s"><v>4</v></c><c r="D1" t="s"><v>5</v></c></row>` +
        `<row r="2"><c r="A2" t="b"><v>1</v></c><c r="B2" t="e"><v>#N/A</v></c><c r="C2" t="str"><f>A1&amp;"!"</f><v>漢字!</v></c><c r="D2" s="1"><v>45398</v></c><c r="E2" s="2"><v>45398.5</v></c><c r="F2" s="3"><v>0.5</v></c></row>` +
        `<row r="3"><c r="A3" t="s"><v>6</v></c><c r="B3" t="s"><v>7</v></c><c r="C3" t="s"><v>8</v></c></row>` +
        `</sheetData></worksheet>`,
});

console.log("xlsxSheets");

const sheets = xlsxSheets(workbook);
check(
    "a Drive-style archive (data descriptors, zero local sizes) opens",
    sheets.length > 0,
    sheets,
);
check(
    "tabs follow the workbook, empty and hidden ones included, chart sheets left out",
    sheets.map((sheet) => sheet.name).join("|") === "Roster|Ways & Means|Blank|Kinds",
    sheets.map((sheet) => sheet.name),
);
check(
    "an omitted blank cell keeps the next value in its column",
    JSON.stringify(sheets[0]?.rows[0]) === JSON.stringify(["Ada", "", "Civic Engagement"]),
    sheets[0]?.rows[0],
);
check(
    "a self-closing row neither takes the next row nor leaves one behind",
    sheets[0]?.rows.length === 2 &&
        JSON.stringify(sheets[0].rows[1]) === JSON.stringify(["Grace", "", "1"]),
    sheets[0]?.rows,
);

const kinds = sheets[3]?.rows ?? [];
check(
    "phonetic runs are not part of the string",
    kinds[0]?.[0] === "漢字",
    kinds[0],
);
check(
    "`<si/>` and `<t/>` hold their index, so later strings stay aligned",
    kinds[0]?.[1] === "" && kinds[0]?.[2] === "" && kinds[0]?.[3] === "after the empties",
    kinds[0],
);
check(
    "booleans, errors, and cached formula results read as Drive prints them",
    kinds[1]?.slice(0, 3).join("|") === "TRUE|#N/A|漢字!",
    kinds[1],
);
check(
    "a date-formatted serial reads as a date, built-in or custom format",
    kinds[1]?.[3] === "4/16/2024" && kinds[1]?.[4] === "4/16/2024 12:00:00",
    kinds[1],
);
check(
    "a number that is not a date is not turned into one",
    kinds[1]?.[5] === "0.5",
    kinds[1],
);
check(
    "entities decode once, astral characters included",
    kinds[2]?.[1] === "Tom &lt;3 \u{1F600}",
    kinds[2],
);
check(
    "Excel's _x000D_ escape is a carriage return",
    kinds[2]?.[2] === "carriage\rreturn",
    JSON.stringify(kinds[2]?.[2]),
);

console.log("\nxlsxToText");

const text = xlsxToText(workbook) ?? "";
check(
    "the first tab is unmarked and comes first",
    text.startsWith("Ada\t\tCivic Engagement\nGrace\t\t1\n"),
    JSON.stringify(text),
);
check(
    "a later tab is indexed under its name",
    text.includes("\fWays & Means\nCoffee\t12"),
    JSON.stringify(text),
);
check(
    "an empty tab adds no marker",
    !text.includes("\fBlank"),
    JSON.stringify(text),
);
check(
    "a worksheet the workbook does not list is not indexed",
    !text.includes("IGNORE ME"),
);
check(
    "a line break inside a cell does not start a new row",
    text.includes("\ntwo lines, quoted \"here\"\tTom"),
    JSON.stringify(text),
);

const blankFirst = encodeZip({
    "xl/workbook.xml":
        `<workbook xmlns:r="${RELS}"><sheets>` +
        `<sheet name="Cover" sheetId="1" r:id="rId1"/><sheet name="Data" sheetId="2" r:id="rId2"/>` +
        `</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels":
        `<Relationships>` +
        `<Relationship Id="rId1" Type="${RELS}/worksheet" Target="worksheets/sheet1.xml"/>` +
        `<Relationship Id="rId2" Type="${RELS}/worksheet" Target="worksheets/sheet2.xml"/>` +
        `</Relationships>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="A1" s="0"/></row></sheetData></worksheet>`,
    "xl/worksheets/sheet2.xml":
        `<worksheet><sheetData><row><c r="A1" t="inlineStr"><is><t>Ada</t></is></c></row></sheetData></worksheet>`,
});
check(
    "a workbook whose first tab is blank starts at the next one, unmarked",
    xlsxToText(blankFirst) === "Ada",
    xlsxToText(blankFirst),
);
check(
    "an empty buffer yields no text",
    xlsxToText(Buffer.alloc(0)) === null,
);
check(
    "a truncated archive yields no text rather than throwing",
    xlsxToText(workbook.subarray(0, workbook.length - 30)) === null,
);

console.log("\ndocxToText");

const docx = encodeZip({
    "word/media/image1.png": "not really a png",
    "word/document.xml":
        `<w:document><w:body>` +
        `<w:p><w:r><w:t>A Bill</w:t></w:r><w:r><w:tab/><w:t xml:space="preserve"> to Fund </w:t></w:r><w:r><w:t>Coffee</w:t></w:r></w:p>` +
        `<w:p><w:r><w:t>Section 1</w:t></w:r></w:p>` +
        `</w:body></w:document>`,
});
check(
    "a Word file written with data descriptors still opens",
    docxToText(docx) === "A Bill to Fund Coffee\nSection 1",
    docxToText(docx),
);

console.log("\nformatDelimited");

const awkward = [["Ways, Means", 'a "quoted" word', "line one\nline two", "tab\there", "feed\fhere"]];
const csv = formatDelimited(awkward, ",");
check(
    "a comma row stays on one line and parses back to its cells",
    !csv.includes("\n") &&
        JSON.stringify(parseCsvLine(csv)) ===
            JSON.stringify(["Ways, Means", 'a "quoted" word', "line one line two", "tab\there", "feed here"]),
    csv,
);
check(
    "the renderer's cell ranges agree with the parser",
    csvCellRanges(csv, 0, ",")
        .map((ranges) => ranges.map((range) => csv.slice(range.start, range.end)).join(""))
        .join("|") === parseCsvLine(csv).join("|"),
    csvCellRanges(csv, 0, ","),
);
const tsv = formatDelimited(awkward, "\t");
check(
    "a tab row stays on one line with one cell per column",
    !tsv.includes("\n") && !tsv.includes("\f") && tsv.split("\t").length === 5,
    JSON.stringify(tsv),
);


const styled = encodeZip({
    "word/document.xml": '<w:document><w:body>' +
        '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Access to tools</w:t></w:r></w:p>' +
        '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Equal access</w:t></w:r><w:r><w:br/><w:t>For students</w:t></w:r></w:p>' +
        '<w:p><w:r><w:rPr><w:b w:val="0"/><w:i/></w:rPr><w:t>Request</w:t></w:r></w:p>' +
        '<w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>First item</w:t></w:r></w:p>' +
        '<w:p><w:hyperlink r:id="rId1"><w:r><w:t>Source</w:t></w:r></w:hyperlink></w:p>' +
        '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Name</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Role</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
        '</w:body></w:document>',
    "word/_rels/document.xml.rels": '<Relationships><Relationship Id="rId1" Target="https://example.org/source?a=1&amp;b=2"/></Relationships>',
    "word/numbering.xml": '<w:numbering><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>',
});
const markdown = docxToMarkdown(styled)!;
check("Word headings and paragraph breaks survive", markdown.startsWith("# Access to tools\n\n**Equal access**\nFor students\n\n*Request*"), markdown);
check("Word list nesting survives", markdown.includes("   - First item"), markdown);
check("Word hyperlinks survive", markdown.includes("[Source](https://example.org/source?a=1&b=2)"), markdown);
check("Word table cells survive", markdown.includes("| Name | Role |\n| --- | --- |"), markdown);

// The 11/30/18 outline repeats 1, a, i across six levels. Its plain XML
// transcription has all the words but none of the markers.
const outlineRows: [number, string, string][] = [
    [0, "Discussion", "1."], [1, "Background", "a."], [2, "First", "i."], [2, "Second", "ii."],
    [1, "Next steps", "b."], [2, "Group discussion", "i."], [3, "Presentation", "4."],
    [4, "Winter retreat", "a."], [5, "Agreements", "i."], [5, "Procedure", "ii."],
    [6, "Follow up", "-"], [0, "Questions", "2."], [1, "Schedule", "a."],
];
const formats = ["decimal", "lowerLetter", "lowerRoman", "decimal", "lowerLetter", "lowerRoman", "bullet"];
const outlineFile = encodeZip({
    "word/document.xml": "<w:document><w:body>" + outlineRows.map(([level, name]) =>
        `<w:p><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="7"/></w:numPr></w:pPr>` +
        `<w:r>${level ? "" : "<w:rPr><w:b/></w:rPr>"}<w:t>${name}</w:t></w:r></w:p>`).join("") + "</w:body></w:document>",
    "word/numbering.xml": '<w:numbering><w:abstractNum w:abstractNumId="1">' + formats.map((format, index) =>
        `<w:lvl w:ilvl="${index}"><w:numFmt w:val="${format}"/></w:lvl>`).join("") +
        '</w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="1"/>' +
        '<w:lvlOverride w:ilvl="3"><w:startOverride w:val="4"/></w:lvlOverride></w:num></w:numbering>',
});
const digest = createHash("sha256").update(outlineFile).digest("hex");
const transcript = outlineRows.map(([, name]) => name).join("\n\n");
const restored = archiveWordMarkdown(outlineFile, digest, transcript);
check("archive import restores emphasis, nested numbering, restarts and bullets", restored === outlineRows
    .map(([depth, name, label]) => "   ".repeat(depth) + label + " " + (depth ? name : "**" + name + "**")).join("\n\n"), restored);
const agenda = renderDocument(restored, [])[0];
let nested: Block | undefined = agenda;
const levels: string[] = [];
while (nested?.kind === "list") {
    levels.push(nested.numbering ?? (nested.ordered ? "number" : "bullet"));
    nested = nested.items[nested === agenda ? 0 : nested.items.length - 1].blocks.find(block => block.kind === "list");
}
check("the viewer keeps every Word list level under its parent",
    agenda.kind === "list" && agenda.items.length === 2 && levels.join("/") === "number/letter/roman/number/letter/roman/bullet", levels);
check("a multi-level citation relocates across letter and Roman markers",
    relocateQuote(restored, "Second\n\nNext steps\n\nGroup discussion")?.quote === "Second\n\n   b. Next steps\n\n      i. Group discussion");
throws(() => archiveWordMarkdown(outlineFile, "wrong", transcript), /changed since extraction/);
throws(() => archiveWordMarkdown(outlineFile, digest, transcript + " missing"), /transcription differs/);
check("a left-margin initial remains part of the text", !sameWords("a. Name", "Name"));
const numberedHeading = "1. Topic\n\n   a. ## Schedule";
const parent = renderDocument(numberedHeading, [])[0];
const child = parent.kind === "list" && parent.items[0].blocks[0];
check("a lettered heading keeps both the marker and the heading",
    sameWords("Topic\n\nSchedule", numberedHeading) && !!child && child.kind === "list" &&
    child.items[0].runs[0]?.text === "a." && child.items[0].blocks[0].kind === "heading");

// Senate Meeting #11 (12/4/18): the archive importer stored the agenda as
// plain paragraphs, so its [Link]s were never links.
const plainAgenda = "Agenda\n\nNew Business I (40 min)\n\nHomewood Outreach Programs Tour [Link] — Salem Reiner (25 min)\n\nMotion to vote\n\nMotion approved\n\n## Sources\n\n[Senate Meeting #11.docx](https://docs.google.com/document/d/x/edit)";
const formattedAgenda = "**Agenda**\n\n1. **New Business I (40 min)**\n\n   1. Homewood Outreach Programs Tour \\[[Link](https://drive.google.com/file/d/1W6/view?usp=sharing)\\] — *Salem Reiner* (25 min)\n\n- Motion to vote\n\n- Motion approved";
const stored = splitSources(plainAgenda);
check("an archive record's Sources footer is set apart from its body",
    stored.body.endsWith("Motion approved") && stored.sources.startsWith("## Sources\n"), stored);
check("a fresh Word conversion with the same words is a formatting-only change", sameWords(stored.body, formattedAgenda));
const plainCell = "| Date | Activity |\n| --- | --- |\n| Sunday, 20182:00 PM | Questions:What next?Why? |";
const brokenCell = "| Date | Activity |\n| --- | --- |\n| Sunday, 2018<br>2:00 PM | Questions:<br>- What next?<br>   - Why? |";
check("line breaks and bullets restored in a table cell are formatting-only", sameWords(plainCell, brokenCell));
check("a citation on glued cell lines moves to the restored lines",
    relocateQuote(brokenCell, "Sunday, 20182:00 PM")?.quote === "Sunday, 2018<br>2:00 PM");
check("two readings of a PDF may differ in bullets and hyphens, not letters",
    sameLetters("themes: •  secondhand smoke", "themes:\n\n- second-hand smoke") && !sameLetters("secondhand smoke", "second-hand smokes"));
check("a changed word is not formatting-only", !sameWords(stored.body.replace("Salem", "Sam"), formattedAgenda));
const tour = relocateQuote(formattedAgenda, "Homewood Outreach Programs Tour [Link] — Salem Reiner (25 min)");
const url = "https://example.org/a_b";
const linked = "[https://example.org/a\\_b](" + url + ")";
check("an exact URL match hidden in the destination moves to its visible label",
    inLinkDestination(linked, linked.indexOf(url)) && !inLinkDestination(linked, 1) &&
    relocateQuote(linked, url)?.startOffset === 0);
check("a citation broken by a new link moves onto the same words",
    tour?.quote === "Homewood Outreach Programs Tour \\[[Link](https://drive.google.com/file/d/1W6/view?usp=sharing)\\] — *Salem Reiner* (25 min)"
        && formattedAgenda.slice(tour.startOffset, tour.startOffset + tour.quote.length) === tour.quote, tour);
check("a citation across list items moves with its markers",
    relocateQuote(formattedAgenda, "Motion to vote\n\nMotion approved")?.quote === "Motion to vote\n\n- Motion approved");
check("a repeated quote with no offset to go by is not moved", relocateQuote("Yes\n\n- Yes", "Yes") === null);
// The agenda restates its petition item in Addendum A: the citation was the first copy.
const twice = "Petition [Link] — Bannister\n\nAddendum A\n\nPetition [Link] — Bannister";
const twiceFormatted = "1. Petition \\[[Link](https://a.example/p)\\] — Bannister\n\n**Addendum A**\n\n- Petition \\[[Link](https://a.example/p)\\] — Bannister";
const second = relocateQuote(twiceFormatted, "Petition [Link] — Bannister", { content: twice, startOffset: twice.lastIndexOf("Petition") });
check("a repeated quote keeps the copy its old offset pointed at",
    relocateQuote(twiceFormatted, "Petition [Link] — Bannister", { content: twice, startOffset: 0 })?.startOffset === 3
        && second?.startOffset === twiceFormatted.lastIndexOf("Petition"), second);

console.log(failures === 0 ? "\nall checks passed" : `\n${failures} failure(s)`);
process.exitCode = failures === 0 ? 0 : 1;
