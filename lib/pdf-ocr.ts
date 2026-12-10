import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { sanitizeExport } from "@/lib/markdown";
import { pdfItemsToText, type PdfTextItem } from "@/lib/pdf-text";
import { workDeadline } from "@/lib/work-deadline";

/**
 * Text for a PDF that has none to extract.
 *
 * Windows' "Microsoft: Print To PDF" draws every letter as a filled outline,
 * so a browser print of a Google Doc or an Outlook email reaches the archive
 * with no text layer and used to be stored with an empty body. When a PDF
 * has no text, scripts/pdf-ocr.py reads it with the local OCR the archive
 * tools already use (.archive-local/python), and the lines it finds are laid
 * out by the same code that reads a text layer.
 *
 * Each result is cached under .archive-local/pdf-ocr by Drive file and
 * modified time, an empty one included, so an unreadable PDF is tried once
 * per source version rather than on every sync. Where OCR is not installed
 * (a host without .archive-local) the PDF stays empty, as it did before.
 */

/** Bump to read every cached PDF again after an OCR change. */
const OCR_VERSION = "pdf-ocr-v1";

/**
 * OCR takes six or seven seconds a page here, and a sync slice has two
 * minutes (config/sync.ts). A longer PDF without text is stored empty, as
 * before, and not tried again until its source changes.
 */
export const MAX_OCR_PAGES = 8;

/** Less time than this before the slice's deadline is not worth starting OCR in. */
const OCR_MIN_MS = 30_000;

const run = promisify(execFile);

function root(): string {
    return process.cwd();
}

function cachePath(fileId: string): string {
    return path.join(root(), ".archive-local", "pdf-ocr", `${fileId.replace(/[^\w-]/g, "_")}.json`);
}

type CachedOcr = { version: string; modifiedTime: string; text: string };

function cached(fileId: string, modifiedTime: string): CachedOcr | null {
    try {
        const entry = JSON.parse(readFileSync(cachePath(fileId), "utf8")) as CachedOcr;
        return entry.version === OCR_VERSION && entry.modifiedTime === modifiedTime ? entry : null;
    } catch {
        return null;
    }
}

/** Whether this host has the OCR the helper needs. */
export function pdfOcrAvailable(): boolean {
    return existsSync(path.join(root(), ".archive-local", "python", "rapidocr_onnxruntime"))
        && existsSync(path.join(root(), "scripts", "pdf-ocr.py"));
}

/**
 * Whether an empty PDF has nothing more to gain from being read again: OCR
 * already read this version of it and found nothing, or this host cannot run
 * OCR at all. A cached reading with text is not settled: the empty row is
 * read again, and the cache spares that read the OCR.
 */
export function pdfOcrSettled(fileId: string, modifiedTime: string | undefined): boolean {
    if (!pdfOcrAvailable()) return true;
    const hit = modifiedTime ? cached(fileId, modifiedTime) : null;
    return hit !== null && !hit.text.trim();
}

type OcrLine = { text: string; confidence: number; box: [number, number, number, number] };
type OcrPage = { width: number; height: number; lines: OcrLine[] };

/**
 * OCR lines as the text-layer items pdfItemsToText reads: PDF points from the
 * bottom of the page, one item per line, and lines that share a row (a label
 * and its value) given one baseline so they read as one line.
 */
export function ocrPagesToItems(pages: OcrPage[]): PdfTextItem[][] {
    return pages.map(page => {
        const lines = [...page.lines].filter(line => line.text.trim())
            .sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
        const sameRow = (a: OcrLine, b: OcrLine) => {
            const shared = Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1]);
            return shared > 0.5 * Math.min(a.box[3] - a.box[1], b.box[3] - b.box[1]);
        };
        const rows: OcrLine[][] = [];
        for (const line of lines) {
            const row = rows.at(-1);
            if (row && sameRow(row[0], line)) row.push(line);
            else rows.push([line]);
        }
        return rows.flatMap(row => {
            const sorted = row.sort((a, b) => a.box[0] - b.box[0]);
            const baseline = page.height - Math.max(...sorted.map(line => line.box[3]));
            // An OCR box stands a little taller than the type it holds.
            const size = Math.max(...sorted.map(line => line.box[3] - line.box[1])) * 0.7;
            return sorted.map((line, index) => ({
                str: line.text,
                x: line.box[0],
                y: baseline,
                width: line.box[2] - line.box[0],
                fontSize: size,
                hasEOL: index === sorted.length - 1,
            }));
        });
    });
}

/**
 * The text OCR reads from a PDF, or "" when it reads nothing or cannot run.
 * A failure to run, or a run cut short by the sync's deadline, is not
 * cached, so a later sync tries again.
 */
export async function ocrPdfText(bytes: Uint8Array, source: { fileId: string; modifiedTime?: string }): Promise<string> {
    if (!pdfOcrAvailable() || bytes.byteLength === 0) return "";
    if (source.modifiedTime) {
        const hit = cached(source.fileId, source.modifiedTime);
        if (hit) return hit.text;
    }
    // Inside a sync slice, finish before its deadline rather than run on past it.
    const deadline = workDeadline();
    const timeout = deadline === undefined ? 10 * 60_000 : deadline - Date.now() - 5_000;
    if (timeout < OCR_MIN_MS) return "";

    const work = path.join(tmpdir(), `jhusga-ocr-${process.pid}-${Date.now()}.pdf`);
    let text: string;
    try {
        writeFileSync(work, bytes);
        const script = path.join(root(), "scripts", "pdf-ocr.py");
        const { stdout } = await run(process.env.PYTHON ?? "python3", [script, work, "--max-pages", String(MAX_OCR_PAGES)], {
            cwd: root(), encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout,
        });
        const { pages } = JSON.parse(stdout) as { pages: OcrPage[] };
        text = sanitizeExport(pdfItemsToText(ocrPagesToItems(pages)));
    } catch (cause) {
        console.warn(`OCR of Drive file ${source.fileId} failed: ${cause instanceof Error ? cause.message.split("\n")[0] : cause}`);
        return "";
    } finally {
        rmSync(work, { force: true });
    }

    if (source.modifiedTime) {
        mkdirSync(path.dirname(cachePath(source.fileId)), { recursive: true });
        const entry: CachedOcr = { version: OCR_VERSION, modifiedTime: source.modifiedTime, text };
        writeFileSync(cachePath(source.fileId), JSON.stringify(entry));
    }
    return text;
}
