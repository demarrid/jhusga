import recorded from "@/config/pdf-image-markers.json";
import type { DocumentImage } from "@/lib/document-images";
import { mediaTextHash } from "@/lib/document-media";

/**
 * Where a PDF's pictures were. The page prints "[Image attachment]" there and
 * never shows the picture. Written by scripts/pdf-image-markers.ts.
 *
 * `text` is the hash of the text `at` indexes, so markers disappear rather
 * than land in the wrong place when the text changes. Each place is
 * [offset, pictures there, 1 when inside a line].
 */
export type PdfImageMarkers = Record<string, { text: string; at: [offset: number, count: number, inline: number][] }>;

const markers = recorded as unknown as PdfImageMarkers;

const label = (count: number) => count > 1 ? `[${count} image attachments]` : "[Image attachment]";

export function pdfImageMarkers(documentId: string, content: string, all: PdfImageMarkers = markers): DocumentImage[] {
    const entry = Object.hasOwn(all, documentId) ? all[documentId] : undefined;
    if (!entry || entry.text !== mediaTextHash(content)) return [];
    return entry.at.map(([offset, count, inline]) => ({ offset, inline: inline === 1, src: "", alt: label(count), width: 0, height: 0, marker: true }));
}
