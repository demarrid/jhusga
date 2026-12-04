import assert from "node:assert/strict";

import { editionTime, newestEditionFirst } from "../lib/edition-order";

const edition = (title: string, datedAt: string | null, sessionNumber: number | null) =>
    ({ title, datedAt: datedAt ? new Date(datedAt) : null, sessionNumber });

// The bylaws lineage as it was listed: archive editions with no session, and
// an undated 2026 file, sorted ahead of the 2026 editions.
const listed = newestEditionFirst([
    edition("SGA BYLAWS DECEMBER 2020", null, null),
    edition("SGA BYLAWS SEPTEMBER 2021", null, null),
    edition("By-Laws Of the Johns Hopkins University Student Council Constitution", "1968-01-01", null),
    edition("Getting Started", null, 114),
    edition("JHU SGA Bylaws (Amended November 3rd 2026)", "2026-11-03", 114),
    edition("JHU SGA Bylaws (Amended October 20th 2026)", "2026-10-20", 114),
    edition("JHU SGA Bylaws (Amended April 2026)", "2026-04-01", 114),
    edition("JHU SGA Bylaws 2025-2026", "2024-04-01", 113),
    edition("SGA Bylaws — April 4, 2017 (Tentative, Annotated Draft)", "2017-04-04", null),
]).map(row => row.title);

assert.deepEqual(listed, [
    "JHU SGA Bylaws (Amended November 3rd 2026)",
    "JHU SGA Bylaws (Amended October 20th 2026)",
    "JHU SGA Bylaws (Amended April 2026)",
    "JHU SGA Bylaws 2025-2026",
    "SGA BYLAWS SEPTEMBER 2021",
    "SGA BYLAWS DECEMBER 2020",
    "SGA Bylaws — April 4, 2017 (Tentative, Annotated Draft)",
    "By-Laws Of the Johns Hopkins University Student Council Constitution",
    "Getting Started",
], "newest first by the date shown, undated last");

// The edition a title names is the date shown, so it outranks datedAt.
assert.equal(editionTime(edition("SGA BYLAWS (OCT 2018)", "2018-09-01", 106)), Date.UTC(2018, 9, 1));
assert.equal(editionTime(edition("Constitution Fall 2025", null, null)), Date.UTC(2025, 8, 1));
assert.equal(editionTime(edition("Bylaws", "2023-11-14", 111)), Date.UTC(2023, 10, 14));
assert.equal(editionTime(edition("Bylaws", null, 111)), null);

// Same date: the later session, then the title, so the order is stable.
assert.deepEqual(newestEditionFirst([
    edition("B", "2024-04-01", 111), edition("A", "2024-04-01", 113), edition("C", "2024-04-01", 113),
]).map(row => row.title), ["A", "C", "B"]);

console.log("Edition order checks passed.");
