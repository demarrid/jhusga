import path from "node:path";
import { historyRefreshDue, parseHistoryArgs } from "../lib/history-cli";

/**
 * Compute history timelines.
 *
 *   npm run history -- sexual-violence --dry-run     candidates and excerpt sizes, no model calls
 *   npm run history -- sexual-violence --limit 20    extract 20 uncached documents, then merge
 *   npm run history -- sexual-violence               everything not already cached
 *   npm run history -- --force                       every topic, ignoring the cache
 *   npm run history -- --if-changed                  every topic, only if documents changed since the last run
 *
 * Flags: --dry-run, --force, --extract-only, --limit N, --if-changed.
 *
 * --if-changed is the scheduled refresh: it does nothing while an archive sync
 * is running or when no document changed since every topic was last checked,
 * and otherwise runs as without it, reusing every cache that still applies.
 */
async function main() {
    const { options, slugs, ifChanged } = parseHistoryArgs(process.argv.slice(2));
    const { HISTORY_TOPICS } = await import("../config/history");
    const topics = slugs.length > 0 ? slugs : HISTORY_TOPICS.map((topic) => topic.slug);
    for (const slug of topics) {
        if (!HISTORY_TOPICS.some((topic) => topic.slug === slug)) throw new Error(`Unknown history topic "${slug}"`);
    }
    process.loadEnvFile(path.join(process.cwd(), ".env"));
    const { generateHistoryTopic } = await import("../lib/history-generate");

    if (ifChanged) {
        const { prisma } = await import("../lib/prisma");
        const { activeSyncRun, isAbandoned } = await import("../lib/sync-run");
        const active = await activeSyncRun();
        const latest = await prisma.document.aggregate({ _max: { updatedAt: true } });
        const rows = await prisma.historyTopic.findMany({ where: { slug: { in: topics } }, select: { slug: true, updatedAt: true } });
        const checked = new Map(rows.map((row) => [row.slug, row.updatedAt]));
        const { due, reason } = historyRefreshDue({
            syncRunning: Boolean(active && !isAbandoned(active)),
            lastDocumentChange: latest._max.updatedAt,
            topicsChecked: topics.map((slug) => checked.get(slug) ?? null),
        });
        console.log(`history refresh ${due ? "running" : "skipped"}: ${reason}`);
        if (!due) return;
    }

    for (const slug of topics) {
        const result = await generateHistoryTopic(slug, {
            ...options,
            log: (line) => console.log(line),
        });
        console.log("history:", result);
        if (result.extractFailures || result.mergeFailures) process.exitCode = 1;
    }
}

main()
    .catch((error) => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(async () => {
        const { prisma } = await import("../lib/prisma");
        if (process.env.DATABASE_URL) await prisma.$disconnect();
    });
