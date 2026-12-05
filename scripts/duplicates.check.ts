import { DOCUMENT_DUPLICATES } from "../config/document-duplicates";
import {
    copyFormatLabel,
    duplicateKey,
    duplicateTargets,
    formatsAsLegislation,
    proposeDuplicateGroups,
    textSimilarity,
    type DuplicateCandidate,
} from "../lib/duplicates";

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown) {
    if (condition) {
        console.log(`  ok   ${label}`);
    } else {
        failures += 1;
        console.log(`  FAIL ${label}`, detail ?? "");
    }
}

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PDF = "application/pdf";

// The two Ban the Box files, abridged: the Word original keeps the title page
// line by line; the PDF export runs it together out of order.
const WORD = `Senate

of the

Student Government Association

of

The Johns Hopkins University

 { S. Resolution 17-18, 01 }

A Resolution in Support of the Maryland Ban the Box Initiative

Introduced By: Vice President AJ Tsang and considered this 19th day of September in the Year 2017

Sponsored By: Senator Clarissa Chen of the Junior Class

Whereas Johns Hopkins University, like most colleges and universities, requires prospective students to check a box on their application(s) indicating previous criminal convictions, incarcerations and history; and

Whereas the Ban the Box Initiative is a nationwide effort to remove the criminal convictions checkbox(es) from college applications; and

Be It Resolved that the Student Government Association supports the Maryland Ban the Box Initiative.`;

const SCRAMBLED = `Senate of the Student Government Association of The Johns Hopkins University ​{​ S. Resolution 17-18, 01 ​}

## A RESOLUTION IN SUPPORT OF THE — MARYLAND BAN THE BOX INITIATIVE

AND CONSIDERED THIS DAY OFINTRODUCED BY: VICE PRESIDENT AJ TSANG 19TH SEPTEMBER IN THE YEAR 2017 THESPONSORED BY: SENATOR CLARISSA CHEN OF JUNIOR CLASS

Whereas Johns Hopkins University, like most colleges and universities, requires prospective students to check a box on their application(s) indicating previous criminal convictions, incarcerations and history; and

Whereas the Ban the Box Initiative is a nationwide effort to remove the criminal convictions checkbox(es) from college applications; and

Be It Resolved that the Student Government Association supports the Maryland Ban the Box Initiative.`;

function doc(overrides: Partial<DuplicateCandidate> & Pick<DuplicateCandidate, "id">): DuplicateCandidate {
    return {
        driveFileId: overrides.id,
        title: "SGA-R-1718.01 - Ban the Box Resolution",
        displayTitle: "SGA-R-1718.01 - Ban the Box Resolution",
        kind: "resolution",
        sessionNumber: 105,
        mimeType: DOCX,
        discoveredVia: "archive",
        folderPath: "JHU SGA (2017-2018)/Legislation/Passed Legislation",
        content: WORD,
        ...overrides,
    };
}

console.log("similarity");
check("a PDF export of the same text is a copy", textSimilarity(WORD, SCRAMBLED) >= 0.9, textSimilarity(WORD, SCRAMBLED));
check("identical texts are 1", textSimilarity(WORD, WORD) === 1);
const amended = WORD.replace(/Be It Resolved[^]*$/, "Be It Resolved that the Senate requests a report from the Office of Undergraduate Admissions on the checkbox, its history, its use in review, and any plans for its removal before the next cycle.");
check("an amended resolving clause reads lower than a copy", textSimilarity(WORD, amended) < textSimilarity(WORD, SCRAMBLED));
check("unrelated texts are far apart", textSimilarity(WORD, "Minutes of the Finance Committee. Attendance taken.") < 0.2);

console.log("keys");
check("export extension is ignored", duplicateKey(doc({ id: "a", title: "Bill.pdf", displayTitle: "" })) === duplicateKey(doc({ id: "b", title: "Bill", displayTitle: "" })));
check("different sessions never group", duplicateKey(doc({ id: "a" })) !== duplicateKey(doc({ id: "b", sessionNumber: 106 })));
check("constitutions are left to lib/editions.ts", duplicateKey(doc({ id: "a", kind: "guiding.constitution" })) === null);

console.log("choosing the copy to keep");
check("the Word copy is formatted as a resolution", formatsAsLegislation(WORD));
const pair = proposeDuplicateGroups([
    doc({ id: "pdf", mimeType: PDF, content: SCRAMBLED, folderPath: "Legislation for Archives/Passed Legislation" }),
    doc({ id: "word" }),
]);
check("Ban the Box is one group", pair.length === 1 && pair[0].copies.length === 1, pair);
check("the Word original is kept over the PDF", pair[0]?.keep.id === "word", pair[0]?.keep.id);

const linked = proposeDuplicateGroups([
    doc({ id: "z-linked", discoveredVia: "link", folderPath: "" }),
    doc({ id: "a-filed" }),
]);
check("a filed copy is kept over one reached by a link", linked[0]?.keep.id === "a-filed", linked[0]?.keep.id);

const versions = proposeDuplicateGroups([doc({ id: "passed" }), doc({ id: "draft", content: WORD.slice(0, 420) })]);
check("a same-titled file with different wording is a version, not a copy",
    versions[0]?.copies.length === 0 && versions[0]?.versions.length === 1, versions[0]);
check("files with nothing in common are not proposed",
    proposeDuplicateGroups([doc({ id: "a" }), doc({ id: "b", content: "Funding request spreadsheet totals." })]).length === 0);

console.log("reviewed groups");
check("the reviewed list applies cleanly", (() => { try { duplicateTargets(DOCUMENT_DUPLICATES); return true; } catch { return false; } })());
check("Ban the Box's PDF folds into the Word original",
    duplicateTargets(DOCUMENT_DUPLICATES).get("1rmdE25rOWZDLcjoVp86EFc9-21oMrm79") === "1qx7veDW2RyZqRjDBCqAvbKUGbvWd9xXW");
let threw = false;
try { duplicateTargets([{ title: "a", keep: "1", copies: ["2"] }, { title: "b", keep: "2", copies: ["3"] }]); } catch { threw = true; }
check("a file kept in one group and a copy in another is refused", threw);
threw = false;
try { duplicateTargets([{ title: "a", keep: "1", copies: ["3"] }, { title: "b", keep: "2", copies: ["3"] }]); } catch { threw = true; }
check("a copy claimed by two groups is refused", threw);

console.log("labels");
check("PDF", copyFormatLabel(PDF) === "a PDF");
check("Word", copyFormatLabel(DOCX) === "a Word document");
check("Google Doc", copyFormatLabel("application/vnd.google-apps.document") === "a Google Doc");

console.log(failures === 0 ? "\nall checks passed" : `\n${failures} failure(s)`);
process.exitCode = failures === 0 ? 0 : 1;
