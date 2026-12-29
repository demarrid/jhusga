import { recordDocumentVersion } from "../lib/document-version-history";
import { releaseHold } from "../lib/release-review";
import { isPersonalDocument, redactPersonalData } from "../lib/archive-redaction";
import { readArchiveWord } from "./archive-word";
/**
 * Refresh formatting of all published Drive DOCX imports.
 * npx tsx scripts/refresh-docx.ts [driveFileId...] [--local [--keep-summaries]] [--apply]
 * --local uses only checksum-verified archive originals, without Drive requests.
 * --keep-summaries preserves verified formatting-only summaries and skips
 * any document whose summary needs review. Only available with --local.
 * Archive imports (plain-text Word reads with a Sources footer) are refreshed
 * too when the fresh conversion has exactly the same words.
 * Dry-run first. Changed source text and held edits stay in the normal review flow.
 */
import { createHash } from "node:crypto";
process.loadEnvFile(".env");
async function main() {
    const { prisma } = await import("../lib/prisma");
    const { exportDocxVersions } = await import("../lib/drive");
    const { deriveDescription } = await import("../lib/markdown");
    const { findQuote } = await import("../lib/anchor");
    const { indexDocumentPassages } = await import("../lib/search");
    const { inLinkDestination, relocateQuote, sameWords, splitSources } = await import("../lib/docx-refresh");
    const { formattingSummaryPlan } = await import("../lib/summarize");
    const apply = process.argv.includes("--apply");
    const local = process.argv.includes("--local");
    const keepSummaries = process.argv.includes("--keep-summaries");
    if (keepSummaries && !local) throw new Error("--keep-summaries requires --local");
    for (const arg of process.argv.slice(2)) {
        if (arg.startsWith("--") && !["--apply", "--local", "--keep-summaries"].includes(arg)) {
            throw new Error("Unknown flag: " + arg);
        }
    }
    // Optional Drive file IDs limit the run to those documents.
    const only = process.argv.slice(2).filter(arg => !arg.startsWith("--"));
    try {
        const documents = await prisma.document.findMany({where:{
            reviewState:"published", NOT:{driveFileId:{startsWith:"sharepoint:"}},
            ...(local ? { discoveredVia: "archive" } : {}),
            ...(only.length ? {driveFileId:{in:only}} : {}),
            OR:[{mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"},{title:{endsWith:".docx",mode:"insensitive"}}],
        }, include: {
            summary: { select: {
                id: true, status: true, model: true, promptHash: true, updatedAt: true,
                citations: { select: { annotationId: true } },
            } },
            documentAnnotations: { where: { orphanedAt: null } },
        }});
        for (const document of documents) {
            const exported = local
                ? await readArchiveWord(document.driveFileId).then(content => ({ content, legacy: null })).catch(() => null)
                : await exportDocxVersions(document.driveFileId);
            if (!exported || !exported.content) { console.log("unreadable",document.id); continue; }
            // Archive imports read Word as plain paragraphs and add a Sources
            // footer; the same words with formatting restored are a safe refresh.
            const stored = splitSources(document.content);
            const archive = document.discoveredVia === "archive";
            const body = redactPersonalData(exported.content, { personal: isPersonalDocument(document.title) });
            const content = archive && stored.sources ? body + "\n\n" + stored.sources : body;
            if (document.content === content) continue;
            const hold = releaseHold(document.driveFileId, document.title, content);
            if (hold) { console.log("Publication awaiting local review", hold); continue; }
            if (archive ? !sameWords(stored.body, body) : document.content !== exported.legacy) {
                console.log("source changed; normal sync/review required",document.id); continue;
            }
            const annotations = document.documentAnnotations;
            // Every citation is placed here, before anything is written. A quote
            // the new formatting splits (a link inside it, a list marker between
            // its lines) moves to the same words; one the document repeats keeps
            // the copy its offset pointed at instead of being orphaned.
            const anchors = new Map<string, { content: string; startOffset: number; endOffset: number }>();
            let moved = 0;
            for (const annotation of annotations) {
                const found = findQuote(content, annotation.content);
                if (found && !inLinkDestination(content, found.startOffset)) {
                    anchors.set(annotation.id, { content: annotation.content, ...found });
                    continue;
                }
                const relocated = relocateQuote(content, annotation.content,
                    annotation.startOffset === null ? undefined : { content: document.content, startOffset: annotation.startOffset });
                if (!relocated) continue;
                anchors.set(annotation.id, { content: relocated.quote, startOffset: relocated.startOffset,
                    endOffset: relocated.startOffset + relocated.quote.length });
                moved++;
            }
            const summary = document.summary;
            if (anchors.size !== annotations.length ||
                (keepSummaries && summary?.citations.some(c => !anchors.has(c.annotationId)))) {
                console.log("citation review required",document.id); continue;
            }
            const contentHash = createHash("sha256").update(content).digest("hex");
            const plan = keepSummaries
                ? formattingSummaryPlan(document, { ...document, content, contentHash }, summary)
                : "invalidate";
            if (plan === "review") { console.log("summary review required", document.id); continue; }
            console.log(apply ? "refreshing" : "would refresh",document.id,document.title,
                moved ? `(${moved} citations moved)` : "",
                typeof plan === "object" ? "update fingerprint" : plan === "keep" ? "keep summary" : "invalidate summary");
            if (!apply) continue;
            await prisma.$transaction(async tx => {
                for (const version of [{content:document.content,contentHash:document.contentHash},{content,contentHash}]) {
                    const revision = await tx.documentRevision.upsert({
                        where:{documentId_contentHash:{documentId:document.id,contentHash:version.contentHash}},
                        create:{documentId:document.id,title:document.title,...version,driveModifiedTime:document.driveModifiedTime,
                            editorName:document.driveLastEditorName ?? "",editorEmail:document.driveLastEditorEmail ?? ""},
                        update:{},
                    });
                    await recordDocumentVersion(tx, revision.id, version.contentHash === document.contentHash ? document.driveModifiedTime : null, "published");
                }
                const updated = await tx.document.updateMany({
                    where:{
                        id:document.id,contentHash:document.contentHash,reviewState:"published",
                        title: document.title, kind: document.kind,
                        summary: summary ? { is: { id: summary.id, updatedAt: summary.updatedAt } } : { is: null },
                        documentAnnotations: { none: { orphanedAt: null, id: { notIn: [...anchors.keys()] } } },
                    },
                    data:{content,contentHash,description:deriveDescription(content)},
                });
                if (updated.count !== 1) throw new Error("Document changed during formatting refresh");
                for (const annotation of annotations) {
                    await tx.documentAnnotation.update({
                        where: { id: annotation.id, updatedAt: annotation.updatedAt, orphanedAt: null },
                        data: anchors.get(annotation.id)!,
                    });
                }
                if (summary && typeof plan === "object") {
                    await tx.documentSummary.update({ where: { id: summary.id, updatedAt: summary.updatedAt }, data: plan });
                } else if (plan === "invalidate") {
                    await tx.documentSummary.updateMany({ where: { documentId: document.id, status: { in: ["fresh", "empty"] } }, data: { status: "stale" } });
                }
            });
            await indexDocumentPassages(document.id,content);
        }
    } finally { await prisma.$disconnect(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
