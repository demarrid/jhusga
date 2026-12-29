/**
 * Runs every assertion suite and reports all of them.
 *
 * `npm run check` used to be the suites chained with `&&`, which made the first
 * failure the last thing that ran. That is the wrong trade for this repository.
 * The suites are independent -- each one asserts against a different area, and
 * none of them leaves state another reads -- so stopping at the first failure
 * buys nothing and costs the report. It cost it twice over in one afternoon:
 * three suites that could not load a module hid the six chained after them, and
 * `when.check.ts` failed on a locale assumption of its own, which hid the
 * database suite behind what everyone took to be a fact about the machine.
 * It was not one -- see the note on the day format in `when.check.ts` -- and
 * the running of every suite is what made it possible to find that out.
 *
 * So every suite runs, and the summary at the end names the ones that failed.
 * Failure is still failure: a non-zero exit from any suite is a non-zero exit
 * from this script, and a suite that crashes before it can count assertions is
 * reported as loudly as one that counts them and finds a problem. Nothing here
 * knows which failures are expected, because a runner that did would be a
 * runner that could hide a real one.
 *
 * Pass suite names to run a subset: `npm run check -- anchor summarize`.
 */

import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * Every suite, in the order it runs.
 *
 * `db` is last because it is the only one that opens the configured database.
 * The rest use pure functions and fixtures (search-ranking uses an in-memory
 * PostgreSQL instance), so they run in a checkout with no `.env` -- see the
 * note on lazy construction in
 * lib/prisma.ts, which is what makes that true.
 */
const SUITES = [
    "telemetry",
    "telemetry-pool",
    "database-priority",
    "sign-in-email",
    "anchor",
    "archive",
    "archive-cache",
    "document-listing",
    "archive-owners",
    "archive-quality",
    "archive-redaction",
    "source-redaction",
    "public-release",
    "forum-privacy",
    "accounts",
    "activity",
    "bill-votes",
    "attendance",
    "attendance-records",
    "cells",
    "cite",
    "contributors",
    "people-extraction",
    "short-names",
    "person-validation",
    "person-validation-sync",
    "directory",
    "document-find",
    "hard-wraps",
    "document-query",
    "document-presentation",
    "document-sort",
    "document-categories",
    "document-filters",
    "document-versions",
    "visit-refresh",
    "document-media",
    "document-media-sync",
    "pdf-image-markers",
    "seal",
    "document-corrections",
    "drive",
    "drive-revisions",
    "drive-connect",
    "editions",
    "duplicates",
    "editors",
    "links",
    "identity",
    "integrity",
    "meetings",
    "relevant-documents",
    "names",
    "university-names",
    "administrator-lookup",
    "reviewed-administrators",
    "amendment-passage",
    "amendment-clearance",
    "governing-review",
    "history",
    "history-generation",
    "newsletter",
    "newsletter-ingest",
    "gazette",
    "office",
    "passages",
    "search",
    "search-ranking",
    "summarize",
    "summary-failures",
    "summary-continuation",
    "sync-batching",
    "sync-run",
    "version-route",
    "edition-order",
    "crawl-policy",
    "titles",
    "slugs",
    "minute-title-ai",
    "document-date-ai",
    "render",
    "small-caps",
    "outline",
    "when",
    "db",
];

function outcome(suite: string): string | null {
    const file = path.join("scripts", `${suite}.check.${suite === "drive-connect" ? "mjs" : "ts"}`);

    console.log(`\n=== ${suite} ${"=".repeat(Math.max(0, 68 - suite.length))}`);

    // tsx through the running Node rather than the shim in node_modules/.bin,
    // so the suites run under the same interpreter as this script.
    const run = spawnSync(process.execPath, ["--import", "tsx", file], {
        stdio: "inherit",
    });

    if (run.error) return run.error.message;
    if (run.signal) return `killed by ${run.signal}`;
    if (run.status !== 0) return `exit ${run.status}`;
    return null;
}

const requested = process.argv.slice(2);
const unknown = requested.filter((name) => !SUITES.includes(name));

if (unknown.length > 0) {
    console.error(`No such suite: ${unknown.join(", ")}`);
    console.error(`Available: ${SUITES.join(" ")}`);
    process.exit(2);
}

const selected = requested.length > 0 ? requested : SUITES;
const failed: { suite: string; reason: string }[] = [];

for (const suite of selected) {
    const reason = outcome(suite);
    if (reason !== null) failed.push({ suite, reason });
}

console.log(`\n=== summary ${"=".repeat(60)}`);
console.log(`${selected.length} suite(s) run, ${selected.length - failed.length} passed`);

for (const { suite, reason } of failed) {
    console.log(`  FAILED ${suite} (${reason})`);
}

if (failed.length > 0) {
    console.log(`\n${failed.length} suite(s) failed`);
}

process.exitCode = failed.length === 0 ? 0 : 1;
