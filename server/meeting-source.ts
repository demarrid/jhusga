import { createHash } from "node:crypto";
import { downloadFile } from "@/lib/drive";
import { publicText } from "@/lib/public-archive";
import { redactPersonalData } from "@/lib/archive-redaction";
import { validateMeeting } from "@/app/documents/meeting/meeting-reader";

// Only an operator-approved public file at the reviewed version. Never take
// a Drive ID from a URL or use an editor's credentials to open private files.
export function publicMeetingText(bytes: Uint8Array, sha256: string): string | null {
    if (!bytes.length || bytes.length > 8 * 1024 * 1024 ||
        createHash("sha256").update(bytes).digest("hex") !== sha256) return null;
    try {
        const data = validateMeeting(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
        const fields = new Set(["format", "id", "revision", "minutes", "front", "sections", "items",
            "title", "children", "entry", "question", "sources", "raw", "prose", "speaker", "text",
            "start", "end", "explicit", "header"]);
        const result = JSON.stringify(data, function (key, value) {
            if (key && !Array.isArray(this) && !fields.has(key)) return undefined;
            if (typeof value === "string" && !["id", "format"].includes(key)) return publicText(redactPersonalData(value));
            return value;
        });
        validateMeeting(JSON.parse(result));
        return result;
    } catch { return null; }
}

export async function publicMeeting(documentId: string): Promise<string | null> {
    const config = process.env.SGA_MEETING_FILES;
    if (!config) return null;
    try {
        const entry = JSON.parse(config)[documentId];
        if (!entry || !/^[a-zA-Z0-9_-]{10,150}$/.test(entry.file) || !/^[a-f0-9]{64}$/.test(entry.sha256)) return null;
        const bytes = await downloadFile(entry.file);
        return bytes ? publicMeetingText(bytes, entry.sha256) : null;
    } catch {
        // Preserve the normal archive viewer if the companion is unavailable.
        return null;
    }
}
