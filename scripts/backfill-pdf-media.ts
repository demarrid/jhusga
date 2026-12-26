/**
 * Restore the embedded images of a published PDF without modifying its text.
 *
 * The sync reads a PDF's text layer only, so its charts are missing from the
 * page. Each image is placed in the stored text directly before the line
 * printed below it in the PDF, usually its caption. Nothing is saved unless
 * every image has such a place and the document, rendered with them, shows
 * every one. Text, citations and versions are left as they are.
 *
 * node --env-file=.env --import tsx scripts/backfill-pdf-media.ts DOCUMENT_ID [--apply]
 */
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { redactPersonalData } from '../lib/archive-redaction';
import { formattingFreeText, splitSources } from '../lib/docx-refresh';
import { saveDocumentMedia, type CapturedImage } from '../lib/document-media';
import { downloadFile, extractPdfText, isPdfFile } from '../lib/drive';
import { prisma } from '../lib/prisma';
import { renderDocument } from '../lib/render';

type PdfImage = { page: number; before: string | null; mimeType: string; data: string };

async function pdfImages(bytes: Uint8Array): Promise<PdfImage[]> {
    const work = await mkdtemp(path.join(tmpdir(), 'pdf-images-'));
    try {
        const file = path.join(work, 'source.pdf');
        await writeFile(file, bytes);
        const script = fileURLToPath(new URL('./pdf-images.py', import.meta.url));
        const { stdout } = await promisify(execFile)(process.env.PYTHON ?? 'python3', [script, file], { maxBuffer: 64_000_000 });
        return JSON.parse(stdout);
    } finally {
        await rm(work, { recursive: true, force: true });
    }
}

/** The letters and digits alone: two extractors differ on hyphens, bullets and signature rules. */
const words = (text: string) => formattingFreeText(text).text.replace(/[^\p{L}\p{N}]/gu, '');

async function main() {
    const [id, flag] = process.argv.slice(2);
    if (!id || (flag && flag !== '--apply')) throw new Error('Usage: backfill-pdf-media.ts DOCUMENT_ID [--apply]');
    const document = await prisma.document.findUniqueOrThrow({ where: { id }, include: { redactedSource: { select: { id: true } } } });
    if (!isPdfFile({ name: document.title, mimeType: document.mimeType }) || document.reviewState !== 'published') throw new Error('Requires a published PDF');
    // Its images could show what was taken out of its text.
    if (document.redactedSource) throw new Error('The source is redacted; its images need review first');
    const bytes = await downloadFile(document.driveFileId);
    if (!bytes) throw new Error('Drive did not serve the file');
    const { body } = splitSources(document.content);
    if (words(redactPersonalData(await extractPdfText(bytes.slice()))) !== words(body)) throw new Error('PDF words differ from the stored document; no media saved');

    const kept = formattingFreeText(document.content);
    const images: CapturedImage[] = [];
    let from = 0;
    for (const [index, image] of (await pdfImages(bytes)).entries()) {
        const name = `Image ${index + 1} (page ${image.page})`;
        const needle = formattingFreeText(image.before ?? '').text;
        const at = needle ? kept.text.indexOf(needle, from) : -1;
        if (at < 0) throw new Error(`${name} has no matching position in the stored text; no media saved`);
        from = at;
        const offset = kept.map[at]!;
        const data = Buffer.from(image.data, 'base64');
        const { width, height } = await sharp(data, { limitInputPixels: 40_000_000 }).metadata();
        if (!width || !height) throw new Error(`${name} is unreadable`);
        images.push({ offset, inline: offset > 0 && document.content[offset - 1] !== '\n', width, height, bytes: data, mimeType: image.mimeType,
            alt: /^(?:Figure|Chart|Table|Exhibit)\s+\w+/i.test(image.before!) ? image.before! : `Document image ${index + 1}` });
    }
    if (!images.length) return console.log('no images', id);

    const marked = images.map(({ offset, inline, alt, width, height }, index) => ({ offset, inline, alt, width, height, src: `/backfill-check/${index}` }));
    const rendered = JSON.stringify(renderDocument(document.content, [], { images: marked }));
    const missing = marked.find(image => rendered.split(`"${image.src}"`).length !== 2);
    if (missing) throw new Error(`${missing.alt} would not render in the stored text; no media saved`);

    const versions = await prisma.documentVersion.findMany({ where: { status: 'published', sourceModifiedTime: document.driveModifiedTime,
        revision: { documentId: id, contentHash: document.contentHash } }, include: { media: { select: { versionId: true } } } });
    if (!versions.length) throw new Error('No matching published occurrence; no media saved');
    // saveDocumentMedia never rewrites a saved occurrence, so say so rather than report a save.
    if (versions.some(version => version.media)) throw new Error('This version already has media; nothing saved');
    for (const image of images) console.log(String(image.offset).padStart(6), image.inline ? 'inline' : 'block ', `${image.width}x${image.height}`, image.bytes.length, image.alt);
    console.log({ documentId: id, title: document.title, versions: versions.map(version => version.id), images: images.length, apply: flag === '--apply' });
    if (flag === '--apply') await prisma.$transaction(async tx => {
        const current = await tx.document.findUniqueOrThrow({ where: { id } });
        if (current.contentHash !== document.contentHash) throw new Error('Archive changed during backfill');
        for (const version of versions) await saveDocumentMedia(tx, version.id, { content: document.content, images });
    });
}
main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
