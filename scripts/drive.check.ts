/**
 * Checks native Drive file detection and that a PDF's text layer becomes the
 * same kind of stored string a Google Doc export does.
 */
import {
    extractDocxText,
    extractPdfText,
    isDocxFile,
    isPdfFile,
} from "../lib/drive";
import { pdfItemsToText, repairPdfGlyphs, type PdfTextItem } from "../lib/pdf-text";
import { ocrPagesToItems } from "../lib/pdf-ocr";
import { renderDocument } from "../lib/render";

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown) {
    if (condition) {
        console.log(`  ok   ${label}`);
    } else {
        failures += 1;
        console.log(`  FAIL ${label}`, detail ?? "");
    }
}

function pdfLine(x: number, y: number, str: string, width = str.length * 6): PdfTextItem {
    return { x, y, str, width, fontSize: 12, hasEOL: true };
}
function pdfBullet(x: number, y: number, glyph: string, body: string): PdfTextItem[] {
    return [
        { ...pdfLine(x, y, glyph, 6), hasEOL: false },
        pdfLine(x + 18, y, body),
    ];
}
const nestedPdf = pdfItemsToText([[
    ...pdfBullet(72, 700, "•", "Funding streams"),
    ...pdfBullet(108, 682, "o", "Annual allocations"),
    ...pdfBullet(144, 664, "▪", "Request funding for"),
    pdfLine(162, 646, "non-event expenses"),
    ...pdfBullet(108, 628, "o", "Event grants"),
    ...pdfBullet(72, 610, "•", "General principles"),
    pdfLine(72, 580, "o ordinary prose"),
]]);
check("PDF coordinates preserve three list levels and wrapped sentences",
    nestedPdf === "- Funding streams\n    - Annual allocations\n        - Request funding for non-event expenses\n    - Event grants\n- General principles\n\no ordinary prose", nestedPdf);
const renderedPdf = renderDocument(nestedPdf, []);
const rootList = renderedPdf.find(block => block.kind === "list");
const secondList = rootList?.kind === "list" ? rootList.items[0]?.blocks[0] : undefined;
const thirdList = secondList?.kind === "list" ? secondList.items[0]?.blocks[0] : undefined;
check("extracted PDF bullets render as three nested lists", thirdList?.kind === "list");
check("PDF text without bullets retains reading order and page breaks",
    pdfItemsToText([[pdfLine(72, 700, "First")], [pdfLine(72, 700, "Second")]]) === "First\n\nSecond");
check("a word broken at its hyphen inside a list item is joined", pdfItemsToText([[
    ...pdfBullet(72, 700, "•", "Diseases due to second-"), pdfLine(90, 682, "hand smoke, both pre-"), pdfLine(90, 664, "and post-term"),
]]) === "- Diseases due to second-hand smoke, both pre- and post-term");
check("empty PDF text layers remain empty", pdfItemsToText([[]]) === "");
const brokenGlyphs = "Subject: Re: Follow up OIE Mee/ng. I’d like to put this on the record before I leave oﬃce: the mee/ng is when most cannot aXend. Vice Provost HewiX announced the changes, which cons/tute a paXern of /mely administra/on. Use and/or, w/ notes, and http://a.b/c/d.";
check("PDF ligature glyphs are restored when the fault is present", repairPdfGlyphs(brokenGlyphs)
    === "Subject: Re: Follow up OIE Meeting. I’d like to put this on the record before I leave office: the meeting is when most cannot attend. Vice Provost Hewitt announced the changes, which constitute a pattern of timely administration. Use and/or, w/ notes, and http://a.b/c/d.", repairPdfGlyphs(brokenGlyphs));
check("ff printed as c is restored when the fault is present",
    repairPdfGlyphs("will ocicially open; an ocicial RSO; Internal Acairs; the cocoa stack")
    === "will officially open; an official RSO; Internal Affairs; the cocoa stack");
check("one ff-looking spelling alone is left alone", repairPdfGlyphs("the ocicial") === "the ocicial");

// An Outlook email printout: faux-bold headers, a lettered quote list with a
// hanging indent, a link wrapped mid-address, and a "N of M" page footer.
const fauxBold = (x: number, y: number, label: string, rest: string): PdfTextItem[] => [
    ...[0, 0.3, 0.3].map(dx => ({ ...pdfLine(x + dx, y, label), hasEOL: false })),
    pdfLine(x + 0.5, y, `${label} ${rest}`),
];
const email = pdfItemsToText([[
    { ...pdfLine(557, 28, "1 of 2"), hasEOL: false },
    ...fauxBold(59, 700, "Subject:", "Missing details"),
    ...fauxBold(59, 685.6, "To:", "editor@example.org"),
    pdfLine(56, 654, "Good evening,"),
    pdfLine(56, 622, "From the article:"),
    pdfLine(71, 590, "d. Chair Kommineni asked about"),
    pdfLine(88, 574, "a mobile app."),
    pdfLine(71, 558, "n. Senator of the Month, as reported:"),
    pdfLine(88, 542, "https://www.example.org/article/2026/10/sga-discusses-budget-and-", 466),
    pdfLine(88, 526, "potential-caucus)."),
    pdfLine(71, 510, "p. The bill"),
], [
    { ...pdfLine(557, 28, "2 of 2"), hasEOL: false },
    pdfLine(88, 730, "intends to ensure membership."),
    pdfLine(56, 698, "Best,"),
]]);
check("an email printout keeps its headers, paragraphs, lettered items and wrapped links", email === [
    "Subject: Missing details",
    "To: editor@example.org",
    "",
    "Good evening,",
    "",
    "From the article:",
    "",
    "    d. Chair Kommineni asked about a mobile app.",
    "    n. Senator of the Month, as reported: https://www.example.org/article/2026/10/sga-discusses-budget-and-potential-caucus).",
    "    p. The bill intends to ensure membership.",
    "",
    "Best,",
].join("\n"), email);
const emailBlocks = renderDocument(email, []);
const emailList = emailBlocks.find(block => block.kind === "list");
check("the printout's lettered items render as one list", emailList?.kind === "list" && emailList.items.length === 3);
const linked = emailList?.kind === "list" ? emailList.items[1].runs.find(run => run.href) : undefined;
check("a bare link in PDF text is clickable and stops before its closing punctuation",
    linked?.href === "https://www.example.org/article/2026/10/sga-discusses-budget-and-potential-caucus", linked);
check("a word wrapped after a link is not glued onto it", pdfItemsToText([[
    pdfLine(72, 700, "Read it at https://jhusga.org", 466),
    pdfLine(72, 684, "before Monday."),
]]) === "Read it at https://jhusga.org\nbefore Monday.");
check("slashes are left alone without the ligature fault", repairPdfGlyphs("Bring a pen and/or pencil; 9/12 meeting; MaX and Pri/ka.") === "Bring a pen and/or pencil; 9/12 meeting; MaX and Pri/ka.");

/**
 * A one-page PDF whose only content is `phrase`, using Helvetica so PDF.js
 * can extract it. Offsets in the xref table are computed rather than
 * guessed, or the fixture would be a file that only looks like a PDF.
 */
function encodeMinimalPdf(phrase: string): Uint8Array {
    const escaped = phrase.replace(/\\/g, "\\\\").replace(/[()]/g, "\\$&");
    const stream = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
    const objects = [
        "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
        `4 0 obj\n<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream\nendobj\n`,
        "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    ];

    let body = "%PDF-1.4\n";
    const offsets = [0];
    for (const object of objects) {
        offsets.push(body.length);
        body += object;
    }

    const xrefStart = body.length;
    let xref = `xref\n0 6\n0000000000 65535 f \n`;
    for (let i = 1; i <= 5; i++) {
        xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }
    body += xref;
    body += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
    return new TextEncoder().encode(body);
}

/** The local-file part of a stored ZIP, sufficient for the DOCX reader. */
function encodeMinimalDocx(phrase: string): Uint8Array {
    const name = Buffer.from("word/document.xml");
    const xml = Buffer.from(
        `<w:document><w:body><w:p><w:r><w:t>${phrase}</w:t></w:r></w:p></w:body></w:document>`,
    );
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt32LE(xml.length, 18);
    header.writeUInt32LE(xml.length, 22);
    header.writeUInt16LE(name.length, 26);

    // The reader finds entries through the central directory, as every ZIP
    // writer leaves one.
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt32LE(xml.length, 20);
    entry.writeUInt32LE(xml.length, 24);
    entry.writeUInt16LE(name.length, 28);

    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(1, 8);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(46 + name.length, 12);
    end.writeUInt32LE(30 + name.length + xml.length, 16);

    return Buffer.concat([header, name, xml, entry, name, end]);
}

console.log("isPdfFile");
check(
    "Drive's PDF mime type is a PDF",
    isPdfFile({ mimeType: "application/pdf", name: "Opinion" }),
);
check(
    "a .pdf filename is a PDF even when Drive called it a generic binary",
    isPdfFile({ mimeType: "application/octet-stream", name: "Opinion.pdf" }),
);
check(
    "a Google Doc is not treated as a PDF",
    !isPdfFile({
        mimeType: "application/vnd.google-apps.document",
        name: "Minutes",
    }),
);

console.log("\nisDocxFile");
check(
    "Drive's Word mime type is a DOCX",
    isDocxFile({
        mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        name: "Finance minutes",
    }),
);
check(
    "a .docx filename is a DOCX even when Drive called it a generic binary",
    isDocxFile({
        mimeType: "application/octet-stream",
        name: "09.01.2026 Finance Committee Agenda and Meeting Minutes.docx",
    }),
);
check(
    "a Google Doc is not treated as a DOCX",
    !isDocxFile({
        mimeType: "application/vnd.google-apps.document",
        name: "Minutes",
    }),
);

console.log("\nextractDocxText");
check(
    "paragraph text survives an uploaded Word document",
    extractDocxText(encodeMinimalDocx("Finance Committee convened."))
        === "Finance Committee convened.",
);
check(
    "an empty Word buffer yields no text",
    extractDocxText(new Uint8Array()) === "",
);

console.log("\nextractPdfText");

const phrase = "The Judiciary grants the petition.";

async function main() {
    const extracted = await extractPdfText(encodeMinimalPdf(phrase));
    check(
        "the words on the page survive extraction",
        extracted.includes("The Judiciary grants the petition"),
        extracted,
    );
    check(
        "an empty buffer yields no text",
        (await extractPdfText(new Uint8Array())) === "",
    );

    // OCR of a "Print To PDF" page: boxes in points from the top-left corner.
    const ocrLine = (top: number, x: number, text: string) =>
        ({ text, confidence: 0.99, box: [x, top, x + text.length * 5, top + 15] as [number, number, number, number] });
    const ocrText = pdfItemsToText(ocrPagesToItems([{
        width: 612, height: 792, lines: [
            ocrLine(72, 72, "Chair:"),
            ocrLine(73, 110, "Veda Kommineni"),
            ocrLine(100, 72, "Committee Accomplishments"),
            ocrLine(160, 72, "Successfully advocated for the inclusion of two sides"),
            ocrLine(178, 72, "with Char Mar meal swipes"),
        ],
    }]));
    check("OCR boxes on one row read as one line", ocrText.startsWith("Chair: Veda Kommineni\n"), ocrText);
    check("a wide gap between OCR lines is a paragraph break",
        ocrText.includes("Committee Accomplishments\n\nSuccessfully"), ocrText);
    check("OCR lines at the body's spacing stay together",
        ocrText.includes("two sides\nwith Char Mar"), ocrText);

    console.log(failures === 0 ? "\nall checks passed" : `\n${failures} failure(s)`);
    process.exitCode = failures === 0 ? 0 : 1;
}

main();
