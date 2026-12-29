import { prisma } from "@/lib/prisma";
import { hasRedactions, isPersonalDocument, redactPersonalData } from "@/lib/archive-redaction";
import { sourceFileIds } from "@/lib/source-redaction";
import { originalBlocked, requiresReview } from "@/lib/release-review";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" };
const withheld = () => new Response(null, { status: 404, headers });

/** Recheck the entire filing family on each click, including from a cached page. */
export async function GET(_request: Request, { params }: { params: Promise<{ documentId: string }> }) {
    const { documentId } = await params;
    const doc = await prisma.document.findUnique({
        where: { id: documentId },
        select: { duplicateOfId: true, source: true },
    });
    if (!doc || !/^https:\/\/(?:(?:drive|docs)\.google\.com|[\w.-]+\.sharepoint\.com|1drv\.ms|onedrive\.live\.com)\//i.test(doc.source)) return withheld();
    const root = doc.duplicateOfId ?? documentId;
    const family = await prisma.document.findMany({
        where: { OR: [{ id: root }, { duplicateOfId: root }] },
        select: {
            id: true, title: true, content: true, driveFileId: true, source: true, discoveredVia: true, reviewState: true,
            redactedSource: { select: { status: true } },
            revisions: { select: { content: true, title: true } },
        },
    });
    if (originalBlocked(family) || !family.some(row => row.id === documentId && row.source === doc.source)) return withheld();
    const ids = new Set<string>();
    for (const row of family) {
        if (row.redactedSource || row.reviewState !== "published") return withheld();
        ids.add(row.driveFileId);
        for (const version of [row, ...row.revisions]) {
            if (hasRedactions(version.content) || requiresReview(version.title, version.content) ||
                redactPersonalData(version.content, { personal: isPersonalDocument(version.title) }) !== version.content) return withheld();
            for (const id of sourceFileIds(version.content, row.driveFileId)) ids.add(id);
        }
    }
    // A photograph may also be part of another reviewed source copy.
    if (await prisma.documentRedactedSource.findFirst({
        where: { sourceFileIds: { hasSome: [...ids] } }, select: { id: true },
    })) return withheld();
    return new Response(null, { status: 302, headers: { ...headers, Location: doc.source } });
}
