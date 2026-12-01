/**
 * Record where existing Google Docs are set in small caps or superscript,
 * without touching their text.
 *
 *   node --env-file=.env --import tsx scripts/backfill-text-styles.ts [DOCUMENT_ID...] [--limit N] [--apply]
 *
 * With no IDs, every published Google Doc. Sync records these styles for a Doc
 * from the next time it changes (lib/drive.ts, `exportTextStyles`); this is
 * for the ones that have not changed since. The Word export is lined up
 * against the stored text itself (lib/small-caps.ts), so a Doc stored by an
 * older converter is placed on the text the site actually shows. A Doc edited
 * since its last sync is skipped -- its export is not the stored text -- and
 * picks up its small caps when the next sync stores the edit.
 *
 * The ranges go on the media row of the published version the page reads
 * (lib/document-media.ts, `loadDocumentMedia`), created if that version has
 * none. Without `--apply` nothing is written.
 */
import { prisma } from "../lib/prisma";
import { exportTextStyles, getFile, GOOGLE_DOC_MIME } from "../lib/drive";
import { mediaTextHash } from "../lib/document-media";
import { sanitizeExport } from "../lib/markdown";

type Outcome = "recorded" | "none" | "changed" | "no version" | "failed";

async function backfill(id: string, apply: boolean): Promise<{ outcome: Outcome; ranges: number; title: string }> {
    const document = await prisma.document.findUniqueOrThrow({
        where: { id },
        select: { id: true, title: true, driveFileId: true, mimeType: true, content: true, driveModifiedTime: true },
    });
    const result = (outcome: Outcome, ranges = 0) => ({ outcome, ranges, title: document.title });
    if (document.mimeType !== GOOGLE_DOC_MIME || !document.driveModifiedTime) return result("none");

    const before = await getFile(document.driveFileId);
    if (before?.modifiedTime !== document.driveModifiedTime.toISOString()) return result("changed");
    const styles = await exportTextStyles(document.driveFileId, document.content);
    const ranges = styles.smallCaps.length + styles.superscript.length;
    if (!ranges) return result("none");
    const after = await getFile(document.driveFileId);
    if (after?.modifiedTime !== before.modifiedTime) return result("changed");

    // The version the page reads its media from: published, at the stored
    // modified time, holding the stored text.
    const versions = await prisma.documentVersion.findMany({
        where: { status: "published", sourceModifiedTime: document.driveModifiedTime, revision: { documentId: id } },
        select: { id: true, revision: { select: { content: true } }, media: { select: { contentHash: true } } },
    });
    const hash = mediaTextHash(document.content);
    const matching = versions.filter(version =>
        (version.revision.content === document.content || sanitizeExport(version.revision.content) === document.content)
        && (!version.media || version.media.contentHash === hash));
    if (!matching.length) return result("no version", ranges);

    if (apply) {
        for (const version of matching) {
            await prisma.documentMedia.upsert({
                where: { versionId: version.id },
                create: { versionId: version.id, contentHash: hash, ...styles },
                update: styles,
            });
        }
    }
    return result("recorded", ranges);
}

async function main() {
    const argv = process.argv.slice(2);
    const apply = argv.includes("--apply");
    const limitAt = argv.indexOf("--limit");
    const limit = limitAt >= 0 ? Number(argv[limitAt + 1]) : undefined;
    const named = argv.filter((arg, index) => !arg.startsWith("--") && (limitAt < 0 || index !== limitAt + 1));
    const ids = named.length ? named : (await prisma.document.findMany({
        where: { mimeType: GOOGLE_DOC_MIME, reviewState: "published" },
        orderBy: { driveModifiedTime: "desc" },
        select: { id: true },
        ...(limit ? { take: limit } : {}),
    })).map(row => row.id);

    const tally: Record<string, number> = {};
    let next = 0;
    // A few at a time: each Doc is two metadata reads and one export.
    await Promise.all(Array.from({ length: 4 }, async () => {
        while (next < ids.length) {
            const id = ids[next++]!;
            const { outcome, ranges, title } = await backfill(id, apply).catch((error: unknown) => {
                console.log("failed", id, error instanceof Error ? error.message : String(error));
                return { outcome: "failed" as const, ranges: 0, title: "" };
            });
            tally[outcome] = (tally[outcome] ?? 0) + 1;
            if (outcome === "recorded" || outcome === "no version") console.log(`${outcome.padEnd(10)} ${String(ranges).padStart(3)} ranges  ${title}`);
        }
    }));
    console.log({ ...tally, documents: ids.length, apply });
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
