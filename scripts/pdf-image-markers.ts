/**
 * Record where published PDFs have pictures, so their pages can say
 * "[Image attachment]" there. The pictures themselves are never stored.
 *
 * The sync reads a PDF's text layer only. Each picture is placed beside a line
 * printed next to it, and the places go to
 * config/pdf-image-markers.json with a hash of the exact text they index
 * (lib/pdf-image-markers.ts). The stored text, citations and database are not
 * touched. A picture whose page cannot be found in the text gets no marker.
 *
 * node --env-file=.env --import tsx scripts/pdf-image-markers.ts [DOCUMENT_ID...] [--pdfs DIR] [--write]
 *
 * With no ID it covers every published PDF. `--pdfs` reads DIR/DOCUMENT_ID.pdf
 * when it is there and keeps what it downloads; use a folder under
 * .archive-local. It stops downloading once Drive refuses several in a row.
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { mediaTextHash } from '../lib/document-media';
import { formattingFreeText } from '../lib/docx-refresh';
import { downloadFile, getFile, isPdfFile } from '../lib/drive';
import { pdfImageMarkers, type PdfImageMarkers } from '../lib/pdf-image-markers';
import { prisma } from '../lib/prisma';
import { renderDocument } from '../lib/render';

type PdfImage = { page: number; lines: string[]; above: string[]; below: string[]; beside: string[]; leftOut: string | null };
type Row = { id: string; title: string; driveFileId: string; driveModifiedTime: Date | null; content: string };

const FILE = fileURLToPath(new URL('../config/pdf-image-markers.json', import.meta.url));
const REFUSALS = 3;
/** Drive blocks a machine that downloads many files at once. */
const PAUSE_MS = 1500;
/** A shorter line on its own, such as a page number, could match anywhere. */
const LONE_LINE = 12;

async function pdfImages(file: string): Promise<PdfImage[]> {
    const script = fileURLToPath(new URL('./pdf-images.py', import.meta.url));
    const { stdout } = await promisify(execFile)(process.env.PYTHON ?? 'python3', [script, file], { maxBuffer: 64_000_000 });
    return JSON.parse(stdout);
}

async function download(row: Row): Promise<Uint8Array | null> {
    await new Promise(resolve => setTimeout(resolve, PAUSE_MS));
    const current = await getFile(row.driveFileId, { includeManual: true });
    if (row.driveModifiedTime && current?.modifiedTime && new Date(current.modifiedTime).getTime() !== row.driveModifiedTime.getTime()) throw new Error('source changed since it was synced');
    const bytes = await downloadFile(row.driveFileId);
    if (bytes && !bytes.length) throw new Error('too large to read');
    return bytes;
}

/** Only formatting between here and the line's edge. */
const BARE = /^[\s#>*_+\-•●○▪]*$/;

/**
 * Each place as [offset, pictures there, 1 when inside a line].
 *
 * The page is found first, by its long lines that occur once in the text. The
 * picture then goes before the line printed below it, or after the one above
 * or beside it, when that line occurs once within the page, and otherwise
 * after the page's last line.
 */
function place(content: string, pictures: PdfImage[]): { at: PdfImageMarkers[string]['at']; unplaced: number } {
    const kept = formattingFreeText(content);
    const plain = (line: string) => formattingFreeText(line).text;
    const once = (needle: string, from: number, to: number) => {
        const found = needle ? kept.text.indexOf(needle, from) : -1;
        if (found < 0 || found + needle.length > to) return -1;
        const again = kept.text.indexOf(needle, found + 1);
        return again >= 0 && again + needle.length <= to ? -1 : found;
    };
    const pages = new Map<number, [number, number] | null>();
    const pageOf = (picture: PdfImage) => {
        const known = pages.get(picture.page);
        if (known !== undefined) return known;
        const lines = picture.lines.map(plain);
        const length = lines.reduce((sum, line) => sum + line.length, 0);
        const spans = lines.filter(line => line.length >= LONE_LINE)
            .flatMap(line => { const at = once(line, 0, kept.text.length); return at < 0 ? [] : [[at, at + line.length] as const]; })
            .sort((a, b) => a[0] - b[0]);
        const middle = spans[Math.floor(spans.length / 2)]?.[0] ?? 0;
        // A line quoted on another page can be the only copy that matches.
        const near = spans.filter(([at]) => Math.abs(at - middle) <= length + 200);
        const range: [number, number] | null = near.length ? [near[0]![0], Math.max(...near.map(span => span[1]))] : null;
        pages.set(picture.page, range);
        return range;
    };
    const before = (index: number): [number, number] => {
        const offset = kept.map[index]!;
        const start = content.lastIndexOf('\n', offset - 1) + 1;
        return offset === start || BARE.test(content.slice(start, offset)) ? [start, 0] : [offset, 1];
    };
    const after = (index: number): [number, number] => {
        const offset = kept.map[index - 1]! + 1;
        const end = content.indexOf('\n', offset);
        const row = content.slice(content.lastIndexOf('\n', offset - 1) + 1, end < 0 ? undefined : end);
        if (row.trimStart().startsWith('|') || !BARE.test(content.slice(offset, end < 0 ? undefined : end))) return [offset, 1];
        return end < 0 ? [offset, 1] : [end + 1, 0];
    };

    const places = new Map<number, [number, number, number]>();
    let unplaced = 0;
    for (const picture of pictures) {
        const range = pageOf(picture);
        if (!range) { unplaced++; continue; }
        // Short lines at the page's edges are not among the long ones that found it.
        const from = Math.max(0, range[0] - 80), to = Math.min(kept.text.length, range[1] + 80);
        const above = plain(picture.above[0] ?? ''), below = plain(picture.below[0] ?? ''), beside = plain(picture.beside[0] ?? '');
        const both = above && below ? above + below : '';
        const near = once(both, from, to), pair = near >= 0 ? near : once(both, 0, kept.text.length);
        const under = pair >= 0 ? pair + above.length : once(below, from, to);
        const over = once(above, from, to), next = once(beside, from, to);
        const [offset, inline] = under >= 0 ? before(under) : next >= 0 ? after(next + beside.length)
            : over >= 0 ? after(over + above.length) : after(range[1]);
        const same = places.get(offset);
        if (same) same[1]++;
        else places.set(offset, [offset, 1, inline]);
    }
    return { at: [...places.values()].sort((a, b) => a[0] - b[0]), unplaced };
}

/** Every marker shows, and the text around them reads as it did. */
function renders(id: string, content: string, at: PdfImageMarkers[string]['at']): boolean {
    const entry = { [id]: { text: mediaTextHash(content), at } };
    const read = (blocks: unknown) => {
        const text: string[] = []; let shown = 0;
        const visit = (node: unknown) => {
            if (Array.isArray(node)) return node.forEach(visit);
            if (!node || typeof node !== 'object') return;
            const run = node as { text?: unknown; image?: { marker?: boolean } };
            if (run.image?.marker) shown++;
            else if (typeof run.text === 'string') text.push(run.text);
            Object.values(node).forEach(visit);
        };
        visit(blocks);
        return { text: text.join('').replace(/\s+/g, ''), shown };
    };
    const marked = read(renderDocument(content, [], { images: pdfImageMarkers(id, content, entry) }));
    return marked.shown === at.length && marked.text === read(renderDocument(content, [])).text;
}

async function main() {
    const argv = process.argv.slice(2);
    const folderAt = argv.indexOf('--pdfs');
    const folder = folderAt >= 0 ? argv[folderAt + 1] : undefined;
    const ids = argv.filter((arg, index) => !arg.startsWith('--') && (folderAt < 0 || index !== folderAt + 1));
    if ((folderAt >= 0 && !folder) || argv.some(arg => arg.startsWith('--') && !['--pdfs', '--write'].includes(arg))) throw new Error('Usage: pdf-image-markers.ts [DOCUMENT_ID...] [--pdfs DIR] [--write]');
    const work = folder ?? await mkdtemp(path.join(tmpdir(), 'pdf-images-'));
    await mkdir(work, { recursive: true });

    const rows = (await prisma.document.findMany({
        where: { reviewState: 'published', content: { not: '' }, ...(ids.length ? { id: { in: ids } } : { duplicateOfId: null }) },
        select: { id: true, title: true, mimeType: true, driveFileId: true, driveModifiedTime: true, content: true }, orderBy: { id: 'asc' },
    })).filter(row => isPdfFile({ name: row.title, mimeType: row.mimeType }));
    const saved: PdfImageMarkers = JSON.parse(await readFile(FILE, 'utf8').catch(() => '{}'));
    const tally: Record<string, number> = {};
    const count = (key: string, by = 1) => { tally[key] = (tally[key] ?? 0) + by; };
    let refused = 0;
    const mark = async (row: Row) => {
        const file = path.join(work, `${row.id}.pdf`);
        try {
            if (!existsSync(file)) {
                if (refused >= REFUSALS) { count('PDFs not checked'); return; }
                const bytes = await download(row);
                if (!bytes) { refused++; count('PDFs not checked'); console.log('not served', row.id, row.title); return; }
                refused = 0;
                await writeFile(file, bytes);
            }
            const pictures = (await pdfImages(file)).filter(image => !image.leftOut);
            const placed = place(row.content, pictures);
            let { at, unplaced } = placed;
            // Leave out a marker that would not show or would break up the text.
            if (!renders(row.id, row.content, at)) {
                at = at.reduce<typeof at>((good, one) => renders(row.id, row.content, [...good, one]) ? [...good, one] : good, []);
                unplaced = pictures.length - at.reduce((sum, one) => sum + one[1], 0);
            }
            delete saved[row.id];
            if (at.length) saved[row.id] = { text: mediaTextHash(row.content), at };
            count(at.length ? 'PDFs with markers' : 'PDFs without markers');
            count('pictures marked', pictures.length - unplaced);
            count('pictures left unmarked', unplaced);
            if (at.length || unplaced) console.log(row.id.slice(0, 8), `${pictures.length - unplaced}/${pictures.length}`, row.title);
        } catch (error) {
            count('PDFs not checked');
            console.log('skipped', row.id, row.title, (error instanceof Error ? error.message : String(error)).split('\n')[0]);
        } finally {
            if (!folder) await rm(file, { force: true });
        }
    };
    // Files at hand can be read side by side; downloads go one at a time.
    const local = rows.filter(row => existsSync(path.join(work, `${row.id}.pdf`)));
    await Promise.all(Array.from({ length: 6 }, async () => { for (let row = local.pop(); row; row = local.pop()) await mark(row); }));
    for (const row of rows) if (!folder || !existsSync(path.join(work, `${row.id}.pdf`))) await mark(row);
    if (refused >= REFUSALS) console.log('Drive is refusing downloads; run this again later for the rest.');
    if (!folder) await rm(work, { recursive: true, force: true });
    console.log(tally);
    if (argv.includes('--write')) {
        const lines = Object.entries(saved).sort(([a], [b]) => a.localeCompare(b)).map(([id, entry]) => `${JSON.stringify(id)}: ${JSON.stringify(entry)}`);
        await writeFile(FILE, `{\n${lines.join(',\n')}\n}\n`);
    }
}
main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
