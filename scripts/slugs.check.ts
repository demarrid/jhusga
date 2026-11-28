/**
 * Checks the permalink rules in lib/slugs.ts and the migration that stores
 * them. No configured database: the migration runs against in-memory PGlite.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

import { DOCUMENT_ALIASES, documentPath, isDocumentAlias, isDocumentUuid } from "../lib/document-path";
import { minuteTitleSourceHash } from "../lib/minute-title-ai";
import { planSlugs, slugify, type SlugClaim, type SlugSource } from "../lib/slugs";

let created = 0;
function doc(overrides: Partial<SlugSource> & { id: string; displayTitle: string }): SlugSource {
    return {
        slug: null, driveFileId: `file-${overrides.id}`, kind: "report", title: overrides.displayTitle,
        content: "", folderPath: "", sessionNumber: 114, aiNormalizedTitle: "", aiTitleSourceHash: "",
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, created++)),
        ...overrides,
    };
}

/** Run a pass and apply it, as recordSlugs would. */
function pass(documents: SlugSource[], claims: Map<string, SlugClaim>) {
    const assignments = planSlugs(documents, claims);
    for (const assignment of assignments) {
        const document = documents.find(row => row.id === assignment.documentId)!;
        document.slug = assignment.slug;
    }
    return assignments;
}

async function main() {
    // Slugify: parentheses go, what they held stays.
    assert.equal(slugify("SGA IEGS Report of Findings (Final)"), "sga-iegs-report-of-findings-final");
    assert.equal(slugify("JHU SGA Bylaws (114th Session)"), "jhu-sga-bylaws-114th-session");
    assert.equal(slugify("Senate Meeting #9 — Minutes (10/13/26)"), "senate-meeting-9-minutes-10-13-26");
    assert.equal(slugify("Arts & Culture Committee’s Report"), "arts-and-culture-committees-report");
    assert.equal(slugify("Café Résumé"), "cafe-resume");
    assert.equal(slugify("  ((  ))  "), "");
    const long = slugify("A Resolution to Establish a Permanent Committee on the Review of Student Organization Funding and Allocation Procedures");
    assert.ok(long.length <= 80 && !long.endsWith("-") && long.startsWith("a-resolution-to-establish"), long);
    assert.ok(!isDocumentUuid(slugify("bafa7171-1f46-4c9e-aa2d-0990b4cc04e4")), "a slug never reads as a UUID");
    assert.equal(documentPath({ id: "uuid", slug: null }), "/documents/uuid");
    assert.equal(documentPath({ id: "uuid", slug: "report" }), "/documents/report");

    // First stored keeps the bare slug; later ones count up, whatever order they are read in.
    {
        const first = doc({ id: "b-first", displayTitle: "SGA IEGS Report of Findings" });
        const second = doc({ id: "a-second", displayTitle: "SGA IEGS Report of Findings" });
        const third = doc({ id: "c-third", displayTitle: "SGA IEGS Report of Findings." });
        const claims = new Map<string, SlugClaim>();
        pass([third, second, first], claims);
        assert.deepEqual([first.slug, second.slug, third.slug],
            ["sga-iegs-report-of-findings", "sga-iegs-report-of-findings-1", "sga-iegs-report-of-findings-2"]);
        assert.equal(pass([first, second, third], claims).length, 0, "a second pass changes nothing");
    }

    // Minutes wait for a reviewed title; everything else is named by rule.
    {
        const raw = doc({ id: "gbm", kind: "minutes.senate", title: "Copy of GBM #xx", displayTitle: "Copy of GBM #xx" });
        const claims = new Map<string, SlugClaim>();
        assert.equal(pass([raw], claims).length, 0, "minutes without an accepted title get no slug");
        raw.aiNormalizedTitle = "Senate Meeting #9 — Minutes (10/13/26)";
        raw.aiTitleSourceHash = minuteTitleSourceHash(raw);
        raw.displayTitle = raw.aiNormalizedTitle;
        pass([raw], claims);
        assert.equal(raw.slug, "senate-meeting-9-minutes-10-13-26");
        // The text changed after review: the accepted title no longer holds,
        // but the address it was given is kept.
        raw.content = "new text";
        assert.equal(pass([raw], claims).length, 0);
        assert.equal(raw.slug, "senate-meeting-9-minutes-10-13-26");
    }

    // Renames move the slug; the old one stays the document's.
    {
        const report = doc({ id: "report", displayTitle: "IEGS Report" });
        const claims = new Map<string, SlugClaim>();
        pass([report], claims);
        report.displayTitle = "SGA IEGS Report of Findings";
        const [moved] = pass([report], claims);
        assert.deepEqual(moved, { documentId: "report", slug: "sga-iegs-report-of-findings", title: "SGA IEGS Report of Findings", previous: "iegs-report" });
        assert.equal(claims.get("iegs-report")?.documentId, "report", "the old slug still names the document");

        // A different document now titled like the retired slug does not take it.
        const newcomer = doc({ id: "newcomer", displayTitle: "IEGS Report" });
        pass([report, newcomer], claims);
        assert.equal(newcomer.slug, "iegs-report-1");

        // Renamed back, the document has its own old slug again.
        report.displayTitle = "IEGS Report";
        pass([report, newcomer], claims);
        assert.equal(report.slug, "iegs-report");
    }

    // Punctuation is not a rename, and a suffix is kept along with the words.
    {
        const a = doc({ id: "a", displayTitle: "Executive Meeting #11" });
        const b = doc({ id: "b", displayTitle: "Executive Meeting #11" });
        const claims = new Map<string, SlugClaim>();
        pass([a, b], claims);
        b.displayTitle = "Executive Meeting 11";
        assert.equal(pass([a, b], claims).length, 0);
        assert.equal(b.slug, "executive-meeting-11-1");
    }

    // A slug that only looks like the new title's suffixed form is not kept.
    {
        const taken = doc({ id: "taken", displayTitle: "Senate Meeting" });
        const twelve = doc({ id: "twelve", displayTitle: "Senate Meeting 12" });
        const claims = new Map<string, SlugClaim>();
        pass([taken, twelve], claims);
        twelve.displayTitle = "Senate Meeting";
        pass([taken, twelve], claims);
        assert.equal(twelve.slug, "senate-meeting-1");
    }

    // Standing aliases are never a document's own slug.
    {
        const bylaws = doc({ id: "bylaws-doc", displayTitle: "Bylaws" });
        const rules = doc({ id: "rules-doc", displayTitle: "Rules" });
        const constitution = doc({ id: "constitution-doc", displayTitle: "Constitution" });
        const claims = new Map<string, SlugClaim>();
        pass([bylaws, rules, constitution], claims);
        assert.deepEqual([bylaws.slug, rules.slug, constitution.slug], ["bylaws-1", "rules-1", "constitution-1"]);
        assert.ok(DOCUMENT_ALIASES.every(isDocumentAlias) && !isDocumentAlias("bylaws-1"));
    }

    // The migration: unique slugs, history rows go with their document.
    const db = new PGlite();
    try {
        await db.exec('CREATE TABLE "Document" (id TEXT PRIMARY KEY); INSERT INTO "Document" VALUES (\'one\'), (\'two\');');
        await db.exec(await readFile("prisma/migrations/20261128010000_document_slugs/migration.sql", "utf8"));
        await db.exec(`UPDATE "Document" SET slug = 'report' WHERE id = 'one';
            INSERT INTO "DocumentSlug" (slug, "documentId", title) VALUES ('report', 'one', 'Report'), ('old-report', 'one', 'Old Report');`);
        await assert.rejects(db.exec(`UPDATE "Document" SET slug = 'report' WHERE id = 'two'`), "two documents cannot share a slug");
        await assert.rejects(db.exec(`INSERT INTO "DocumentSlug" (slug, "documentId", title) VALUES ('old-report', 'two', 'Old Report')`),
            "a retired slug cannot be handed to another document");
        await db.exec(`DELETE FROM "Document" WHERE id = 'one'`);
        const left = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM "DocumentSlug"');
        assert.equal(left.rows[0].count, 0);
    } finally { await db.close(); }

    console.log("Slug rules and migration checks passed.");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
