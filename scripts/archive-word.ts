import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { sameWords } from "../lib/docx-refresh";
import { sanitizeExport } from "../lib/markdown";
import { docxToMarkdown } from "../lib/office";

type NativeWord = {
    id: string;
    localPath: string;
    sha256: string;
    parts: { method: string; content: string }[];
};

/** Keep the native XML transcription as an independent check on the richer import. */
export function archiveWordMarkdown(bytes: Buffer, sha256: string, transcription: string): string {
    if (createHash("sha256").update(bytes).digest("hex") !== sha256) {
        throw new Error("Word file changed since extraction");
    }
    const markdown = sanitizeExport(docxToMarkdown(bytes) ?? "");
    if (!sameWords(transcription, markdown)) throw new Error("Word transcription differs from formatted copy");
    return markdown;
}

export async function readArchiveWord(id: string, native?: NativeWord): Promise<string> {
    if (!/^[\w-]+$/.test(id)) throw new Error("Invalid archive file ID");
    const file: NativeWord = native ?? JSON.parse(await readFile(`.archive-local/native/${id}.json`, "utf8"));
    if (file.id !== id || file.parts.length !== 1 || file.parts[0].method !== "Word XML") {
        throw new Error("Expected a single Word transcription");
    }
    return archiveWordMarkdown(await readFile(file.localPath), file.sha256, file.parts[0].content);
}
