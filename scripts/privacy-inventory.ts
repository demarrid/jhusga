/** Read-only exposure triage. Never print records, locations or identifiers. */
import { Client } from "pg";

async function main() {
    process.loadEnvFile(".env");
    const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000 });
    await client.connect();
    try {
        await client.query("BEGIN READ ONLY");
        await client.query("SET LOCAL statement_timeout = '30s'");
        const result = await client.query(`
            SELECT count(*) AS documents,
                count(*) FILTER (WHERE (d.content LIKE '%[REDACTED:%' OR r.status IS NOT NULL)
                  AND d.source <> '' AND d."duplicateOfId" IS NULL) AS restricted_rows_with_original_location,
                count(*) FILTER (WHERE r.status = 'approved') AS approved_copies,
                count(*) FILTER (WHERE r.status = 'pending') AS pending_copies,
                count(*) FILTER (WHERE d.content ~ '[[:<:]][0-9]{3}-[0-9]{2}-[0-9]{4}[[:>:]]') AS possible_identifier_patterns,
                (SELECT count(*) FROM "DocumentImage" i JOIN "DocumentVersion" v ON i."versionId" = v.id
                    WHERE v.status = 'published') AS embedded_images,
                (SELECT count(*) FROM "ForumPost" WHERE "hiddenAt" IS NOT NULL) AS hidden_threads,
                (SELECT count(*) FROM "ForumReply" WHERE "hiddenAt" IS NOT NULL) AS hidden_replies,
                (SELECT count(*) FROM "ForumPost" WHERE "hiddenAt" IS NULL AND "screenState" = 'skipped') AS previous_unscreened_threads,
                (SELECT count(*) FROM "ForumReply" WHERE "hiddenAt" IS NULL AND "screenState" = 'skipped') AS previous_unscreened_replies
            FROM "Document" d LEFT JOIN "DocumentRedactedSource" r ON d.id = r."documentId"
        `);
        console.table(result.rows);
    } finally {
        await client.end();
    }
}
main().catch(error => { console.error("Inventory unavailable", error.code ?? "query failed"); process.exitCode = 1; });
