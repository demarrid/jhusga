/**
 * Give every document with a normalized title its permalink, and move the
 * slug of any renamed since, keeping the old one as a redirect. The sync runs
 * this after naming documents; run it by hand after editing titles directly,
 * or once to backfill. See lib/slugs.ts.
 *
 * npm run slugs
 */
import path from "node:path";

process.loadEnvFile(path.join(process.cwd(), ".env"));

async function main() {
    const { recordSlugs } = await import("../lib/slugs");
    const { prisma } = await import("../lib/prisma");
    try {
        console.log(`${await recordSlugs()} documents given a new address`);
    } finally {
        await prisma.$disconnect();
    }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
