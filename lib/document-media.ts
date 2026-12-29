import { approvedImages, imageDigest } from "./release-review";
import { createHash } from "node:crypto";
import sharp from "sharp";
import type { Prisma } from "@prisma/client";
import { redactedOffset, redactPersonalData, type RedactOptions } from "@/lib/archive-redaction";
import { sanitizeExportWithOffsets } from "@/lib/markdown";
import { prisma } from "@/lib/prisma";
import type { DocumentImage } from "@/lib/document-images";
import { storedSmallCaps, type SmallCapsRange } from "@/lib/small-caps";

export type CapturedImage = Omit<DocumentImage, "src"> & { bytes: Uint8Array; mimeType: string };
/** `smallCaps` and `superscript` are ranges into `content`, like each image's offset. */
export type CapturedDocument = { content: string; images: CapturedImage[]; smallCaps?: SmallCapsRange[]; superscript?: SmallCapsRange[] };
export const mediaTextHash = (text: string) => createHash("sha256").update(text).digest("hex");

/** Read embedded raster images only: no source URL fetches or executable SVG. */
export async function captureDocumentMedia(markdown: string): Promise<CapturedDocument> {
    const definitions = new Map(Array.from(markdown.matchAll(/^\s*\[([^\]\n]+)\]:\s*<(data:image\/[^>]+)>[^\n]*$/gm), match => [match[1].toLowerCase(), match[2]]));
    const markers = Array.from(markdown.matchAll(/!\[([^\]\n]*)\](?:\[([^\]\n]*)\]|\(([^)\n]*)\))/g));
    const positions = markers.map(match => {
        const start = markdown.lastIndexOf("\n", match.index - 1) + 1;
        const end = markdown.indexOf("\n", match.index);
        const line = markdown.slice(start, end < 0 ? markdown.length : end);
        const inline = /^\s*(?:[-+*]|\d+[.)])\s+/.test(line) || /[^*\s]/.test(line.replace(/!\[[^\]\n]*\](?:\[[^\]\n]*\]|\([^)\n]*\))/g, ""));
        return { offset: inline ? match.index : start, inline };
    });
    const cleaned = sanitizeExportWithOffsets(markdown, positions.map(position => position.offset));
    const images: CapturedImage[] = [];
    let totalBytes = 0;
    for (const [index, marker] of markers.entries()) {
        const uri = marker[3] ?? definitions.get((marker[2] || marker[1]).toLowerCase());
        const data = /^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(uri ?? "");
        if (!data) continue;
        const bytes = Buffer.from(data[2], "base64");
        totalBytes += bytes.length;
        if (bytes.length > 10_000_000 || totalBytes > 30_000_000 || images.length >= 100) throw new Error("Document image limit exceeded");
        const metadata = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata();
        if (!metadata.width || !metadata.height || metadata.format !== data[1].toLowerCase()) throw new Error("Invalid embedded document image");
        images.push({ bytes, mimeType: `image/${metadata.format}`, width: metadata.width, height: metadata.height,
            alt: marker[1] || `Document image ${index + 1}`, offset: cleaned.offsets[index], inline: positions[index].inline });
    }
    return { content: cleaned.content, images };
}

/** The capture with personal data removed and image positions moved to match. */
export function redactCapturedDocument(capture: CapturedDocument, options: RedactOptions = {}): CapturedDocument {
    const content = redactPersonalData(capture.content, options);
    if (content === capture.content) return capture;
    const moved = (offset: number) => redactedOffset(capture.content, offset, options);
    const movedRanges = (ranges?: SmallCapsRange[]) => ranges?.map(range => ({ start: moved(range.start), end: moved(range.end) }))
        .filter(range => range.start < range.end);
    return { content, images: capture.images.map(image => ({ ...image, offset: moved(image.offset) })),
        smallCaps: movedRanges(capture.smallCaps), superscript: movedRanges(capture.superscript) };
}

/** Capture once; retries cannot rewrite the media of a saved source occurrence. */
export async function saveDocumentMedia(tx: Prisma.TransactionClient, versionId: string, capture: CapturedDocument) {
    await tx.documentMedia.upsert({ where: { versionId }, update: {}, create: {
        versionId, contentHash: mediaTextHash(capture.content), smallCaps: capture.smallCaps ?? [],
        superscript: capture.superscript ?? [],
        images: { create: capture.images.map((image, ordinal) => ({ ...image, bytes: new Uint8Array(image.bytes), ordinal })) },
    } });
}

/** Return metadata only, and only for the exact published version and stored text. */
export async function loadDocumentImages(documentId: string, content: string, versionId?: string, modifiedAt?: Date | null): Promise<DocumentImage[]> {
    return (await loadDocumentMedia(documentId, content, versionId, modifiedAt)).images;
}

/** Images, small caps and superscripts, with the same guarantee as `loadDocumentImages`. */
export async function loadDocumentMedia(documentId: string, content: string, versionId?: string, modifiedAt?: Date | null): Promise<{ images: DocumentImage[]; smallCaps: SmallCapsRange[]; superscript: SmallCapsRange[] }> {
    const approvals = approvedImages();
    const media = await prisma.documentMedia.findFirst({
        where: { contentHash: mediaTextHash(content), version: { status: "published", revision: { documentId },
            ...(versionId ? { id: versionId } : { sourceModifiedTime: modifiedAt ?? null }) } },
        orderBy: { createdAt: "desc" },
        select: { smallCaps: true, superscript: true, images: { where: { id: { in: [...approvals.keys()] } }, orderBy: { ordinal: "asc" }, select: { id: true, versionId: true, bytes: true, mimeType: true, offset: true, inline: true, alt: true, width: true, height: true } } },
    });
    return {
        images: (media?.images ?? []).flatMap(image => {
            if (!approvals.has(image.id) || approvals.get(image.id) !== imageDigest(image)) return [];
            const { id, offset, inline, alt, width, height } = image;
            return [{ offset, inline, alt, width, height, src: `/api/document-images/${id}` }];
        }),
        smallCaps: storedSmallCaps(media?.smallCaps, content.length),
        superscript: storedSmallCaps(media?.superscript, content.length),
    };
}

export async function loadPublishedImage(id: string) {
    const expected = approvedImages().get(id);
    if (!expected) return null;
    const image = await prisma.documentImage.findFirst({ where: { id, media: { version: { status: "published" } } },
        select: { id: true, versionId: true, alt: true, bytes: true, mimeType: true } });
    return image && imageDigest(image) === expected ? image : null;
}
