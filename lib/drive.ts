import {manualArchiveFolders, manualArchiveIds} from "@/lib/manual-archive";
import { captureDocumentMedia, type CapturedDocument } from "@/lib/document-media";
import {
    ARCHIVE_FOLDER_PATTERN,
    EXCLUDED_FOLDER_PATTERNS,
    MAX_FILES_PER_SYNC,
    MAX_FOLDER_DEPTH,
    SESSION_NUMBER,
} from "@/config/sga";
import { restoreCellBreaks } from "@/lib/cells";
import { appendWorkbookSheets, formatDelimited } from "@/lib/csv";
import { sanitizeExport } from "@/lib/markdown";
import { docxRuns, docxToText, docxToMarkdown, xlsxSheets } from "@/lib/office";
import { textStyleRanges, type TextStyleRanges } from "@/lib/small-caps";

/**
 * Read-only Google Drive access.
 *
 * A bare API key is sufficient because the master folder is shared "anyone with
 * the link"; the Drive API serves public resources without OAuth. If the folder
 * is ever restricted, every call here starts returning 404 and this module has
 * to move to a service account (share the folder with the service account's
 * email, then swap the `key` query param for an Authorization header).
 */

const DRIVE_FILES_ENDPOINT = "https://www.googleapis.com/drive/v3/files";

export const FOLDER_MIME = "application/vnd.google-apps.folder";
export const SHORTCUT_MIME = "application/vnd.google-apps.shortcut";
export const GOOGLE_DOC_MIME = "application/vnd.google-apps.document";
export const GOOGLE_SHEET_MIME = "application/vnd.google-apps.spreadsheet";
export const GOOGLE_SLIDES_MIME = "application/vnd.google-apps.presentation";
export const PDF_MIME = "application/pdf";
export const DOCX_MIME =
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * A native PDF, including files Drive stored as a generic binary but named
 * `.pdf`. Google Docs that *happen* to be printable as PDF are a different
 * thing -- those still go through the markdown export.
 */
export function isPdfFile(file: { mimeType: string; name: string }): boolean {
    return file.mimeType === PDF_MIME || /\.pdf$/i.test(file.name);
}

/** An uploaded Word document, including files Drive labels as generic binary. */
export function isDocxFile(file: { mimeType: string; name: string }): boolean {
    return file.mimeType === DOCX_MIME || /\.docx$/i.test(file.name);
}

/** A Drive account. Public files expose these even to a bare API key. */
export type DriveUser = {
    displayName: string | null;
    emailAddress: string | null;
};

export type DriveFile = {
    id: string;
    name: string;
    mimeType: string;
    createdTime: string | null;
    modifiedTime: string | null;
    webViewLink: string | null;
    owner: DriveUser | null;
    lastModifyingUser: DriveUser | null;
    /**
     * Whether a stranger can edit this file.
     *
     * Drive reports capabilities from the point of view of whoever asked, and
     * this project asks with a bare API key and no user. So `canEdit` here is
     * literally the answer Drive would give someone who found the link -- if
     * it is true, the file is shared "anyone with the link can edit".
     *
     * Null when Drive did not report capabilities at all, which is not the
     * same as false and must not be treated as reassurance.
     */
    anyoneCanEdit: boolean | null;
    /**
     * What this file points at, when it is a shortcut rather than a file.
     *
     * A shortcut is how Drive files something in two places at once, and the
     * SGA uses it for exactly that: each master folder holds the previous one,
     * but the 112th holds the 111th as a shortcut. Left unresolved, an entire
     * session is a single unreadable row.
     */
    shortcutTo: { id: string; mimeType: string } | null;
};

/** A file found by the walk, tagged with the folder trail that led to it. */
export type WalkedFile = DriveFile & {
    folderPath: string;
    /**
     * The SGA session this file belongs to, from the nearest enclosing
     * "Nth SGA Master Folder". Files not under any such folder belong to the
     * current session.
     */
    sessionNumber: number;
};

function apiKey(): string {
    const key = process.env.GOOGLE_API_KEY;
    if (!key) {
        throw new Error(
            "GOOGLE_API_KEY is not set; create a Drive-restricted API key in the Google Cloud console",
        );
    }
    return key;
}

/**
 * The 403 reasons that are about the key rather than about a file.
 *
 * Drive answers 403 to both "this file is not shared with you" and "this key
 * may not call Drive at all", and the two want opposite handling. The per-file
 * paths below deliberately swallow the first, so without this they swallow the
 * second too -- a key with an application restriction on it then produces a
 * clean sync in which every linked file is missing and every PDF is blank.
 */
const KEY_REJECTED =
    /API_KEY_(HTTP_REFERRER_BLOCKED|IP_ADDRESS_BLOCKED|ANDROID_APP_BLOCKED|IOS_APP_BLOCKED|SERVICE_BLOCKED|INVALID)|SERVICE_DISABLED/;

/**
 * Drive refused the key itself, so every other call in the sync will fail too.
 *
 * Its own type because the "Drive will not give us this one file" paths have
 * to let it through instead of recording an empty document.
 */
export class DriveKeyError extends Error {
    constructor(body: string) {
        super(
            "Drive rejected GOOGLE_API_KEY itself, so no file can load: " +
            `${body.slice(0, 300)} -- the key must carry no application ` +
            "restriction, since server-side calls send no Referer and " +
            "serverless IPs are not fixed. Restrict it to the Drive API only.",
        );
        this.name = "DriveKeyError";
    }
}

/**
 * Drive is rate limited per key, and a full sync is a few hundred calls, so
 * retry the failures that are worth retrying and fail fast on the rest.
 */
async function driveFetch(url: string, attempt = 0): Promise<Response> {
    const response = await fetch(url, { cache: "no-store" });

    if (response.ok) return response;

    const retriable = response.status === 429 || response.status >= 500;
    if (retriable && attempt < 4) {
        const backoffMs = 500 * 2 ** attempt;
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
        return driveFetch(url, attempt + 1);
    }

    // Drive puts a useful reason in the body; surface it rather than a bare code.
    // The status is not worth checking here -- a referrer-blocked key is a 403
    // but a malformed one is a 400, and both want the same explanation.
    const body = await response.text().catch(() => "");
    if (KEY_REJECTED.test(body)) throw new DriveKeyError(body);
    throw new Error(
        `Drive API ${response.status} ${response.statusText}: ${body.slice(0, 500)}`,
    );
}

/**
 * The metadata worth having about a file, in the shape Drive returns it.
 *
 * `capabilities` is asked for unauthenticated on purpose; see anyoneCanEdit on
 * DriveFile. Drive omits the field rather than failing when it will not answer,
 * so asking costs nothing.
 */
const FILE_FIELDS =
    "id, name, mimeType, parents, createdTime, modifiedTime, webViewLink," +
    " shortcutDetails(targetId, targetMimeType)," +
    " capabilities(canEdit, canModifyContent)," +
    " owners(displayName, emailAddress)," +
    " lastModifyingUser(displayName, emailAddress)";

type RawUser = { displayName?: string; emailAddress?: string };

type RawFile = {
    parents?: string[];
    id?: string;
    name?: string;
    mimeType?: string;
    createdTime?: string;
    modifiedTime?: string;
    webViewLink?: string;
    shortcutDetails?: { targetId?: string; targetMimeType?: string };
    capabilities?: { canEdit?: boolean; canModifyContent?: boolean };
    owners?: RawUser[];
    lastModifyingUser?: RawUser;
};

function toUser(raw: RawUser | undefined): DriveUser | null {
    if (!raw?.displayName && !raw?.emailAddress) return null;
    return {
        displayName: raw.displayName ?? null,
        emailAddress: raw.emailAddress ?? null,
    };
}

function toDriveFile(raw: RawFile): DriveFile | null {
    if (!raw.id || !raw.name || !raw.mimeType) return null;
    return {
        id: raw.id,
        name: raw.name,
        mimeType: raw.mimeType,
        createdTime: raw.createdTime ?? null,
        modifiedTime: raw.modifiedTime ?? null,
        webViewLink: raw.webViewLink ?? null,
        // Drive returns a list, but SGA files have a single owner.
        owner: toUser(raw.owners?.[0]),
        lastModifyingUser: toUser(raw.lastModifyingUser),
        anyoneCanEdit: anonymousCanEdit(raw.capabilities),
        shortcutTo:
            raw.shortcutDetails?.targetId && raw.shortcutDetails.targetMimeType
                ? {
                    id: raw.shortcutDetails.targetId,
                    mimeType: raw.shortcutDetails.targetMimeType,
                }
                : null,
    };
}

/**
 * Both flags have to be true to call a file world-editable.
 *
 * `canEdit` is set on a file somebody can comment on but not change, so on its
 * own it would flag half the archive as open. `canModifyContent` is the one
 * that means the text can be rewritten.
 */
function anonymousCanEdit(
    capabilities: RawFile["capabilities"],
): boolean | null {
    if (!capabilities) return null;
    if (capabilities.canEdit === undefined && capabilities.canModifyContent === undefined) {
        return null;
    }
    return capabilities.canEdit === true && capabilities.canModifyContent === true;
}

/** One page-following pass over the immediate children of a folder. */
export async function listFolderChildren(
    folderId: string,
): Promise<DriveFile[]> {
    const children: DriveFile[] = [];
    let pageToken: string | undefined;

    do {
        const params = new URLSearchParams({
            q: `'${folderId}' in parents and trashed = false`,
            fields: `nextPageToken, files(${FILE_FIELDS})`,
            pageSize: "1000",
            // Harmless for an ordinary folder, required if it ever becomes a
            // shared drive.
            supportsAllDrives: "true",
            includeItemsFromAllDrives: "true",
            key: apiKey(),
        });
        if (pageToken) params.set("pageToken", pageToken);

        const response = await driveFetch(
            `${DRIVE_FILES_ENDPOINT}?${params.toString()}`,
        );

        const payload = (await response.json()) as {
            files?: RawFile[];
            nextPageToken?: string;
        };

        for (const raw of payload.files ?? []) {
            const file = toDriveFile(raw);
            if (file) children.push(file);
        }

        pageToken = payload.nextPageToken;
    } while (pageToken);

    return children;
}

/**
 * One file by ID, or null when Drive will not serve it to us.
 *
 * Unlike everything reached by the folder walk, a file reached by following a
 * link is not inside the master folder and so is not covered by its "anyone
 * with the link" sharing. A good number of the bills the Senate reads live in
 * their author's own Drive and are shared with nobody. That is an ordinary
 * outcome rather than an error: the link stays unresolved, the reader still
 * has the URL the author typed, and the file appears the day it is shared.
 */
export async function getFile(
    fileId: string,
    // Explicit, owner-requested manual imports read manual-only folders.
    { includeManual = false }: { includeManual?: boolean } = {},
): Promise<DriveFile | null> {
    const params = new URLSearchParams({
        fields: FILE_FIELDS,
        supportsAllDrives: "true",
        key: apiKey(),
    });

    const response = await fetch(
        `${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}?${params.toString()}`,
        { cache: "no-store" },
    );

    // 404 is what Drive returns for both "no such file" and "not shared with
    // you"; 403 is the quota and permission family. Neither is worth failing a
    // sync over, and neither is worth retrying -- unless the 403 is about the
    // key, in which case the next few hundred calls are all going to fail the
    // same way and the walk should say so on the first one.
    if (response.status === 404) return null;
    if (response.status === 403) {
        const body = await response.text().catch(() => "");
        if (KEY_REJECTED.test(body)) throw new DriveKeyError(body);
        return null;
    }
    if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(
            `Drive API ${response.status} ${response.statusText}: ${body.slice(0, 500)}`,
        );
    }

    const raw = (await response.json()) as RawFile;
    if (!includeManual && await belongsToManualArchive(raw)) return null;
    return toDriveFile(raw);
}

/**
 * Only the owner of a file, or null when Drive will not say.
 *
 * Unlike getFile this ignores the manual-archive filter: archive records are
 * transcribed from exactly those files, and reading who owns one ingests
 * nothing.
 */
export async function getFileOwner(fileId: string): Promise<DriveUser | null> {
    const params = new URLSearchParams({
        fields: "owners(displayName, emailAddress)",
        supportsAllDrives: "true",
        key: apiKey(),
    });
    const response = await fetch(
        `${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}?${params.toString()}`,
        { cache: "no-store" },
    );
    if (response.status === 404) return null;
    if (response.status === 403) {
        const body = await response.text().catch(() => "");
        if (KEY_REJECTED.test(body)) throw new DriveKeyError(body);
        return null;
    }
    if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(`Drive API ${response.status} ${response.statusText}: ${body.slice(0, 500)}`);
    }
    return toUser(((await response.json()) as RawFile).owners?.[0]);
}

/** Drive requests the walk keeps in flight at once. */
const WALK_CONCURRENCY = 8;

/** `items.map(work)`, in order, with at most `limit` running at a time. */
async function mapConcurrently<T, R>(
    items: T[],
    limit: number,
    work: (item: T) => Promise<R>,
): Promise<R[]> {
    const results = new Array<R>(items.length);
    let nextIndex = 0;

    async function worker() {
        while (nextIndex < items.length) {
            const index = nextIndex++;
            results[index] = await work(items[index]!);
        }
    }

    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
}

function isExcluded(folderName: string): boolean {
    return EXCLUDED_FOLDER_PATTERNS.some((pattern) => pattern.test(folderName));
}

/**
 * The session a folder introduces, or null if it is not an archive boundary.
 *
 * Each master folder nests the previous one, so descending through
 * "114th ... / 113th ... / 112th ..." reassigns the session at every level.
 */
export function archiveSessionFor(folderName: string): number | null {
    const match = ARCHIVE_FOLDER_PATTERN.exec(folderName);
    if (!match) return null;

    const session = Number.parseInt(match[1], 10);
    return Number.isFinite(session) ? session : null;
}

/**
 * Breadth-first walk of the master folder, yielding non-folder files.
 *
 * Drive folders form a graph rather than a tree (a file can have several
 * parents, and a shortcut files one folder inside another), so visited IDs are
 * tracked to avoid revisiting a subtree.
 *
 * Shortcuts are followed as though they were the thing they point at, because
 * to everyone using the Drive they are: the 112th master folder holds the 111th
 * as a shortcut, and until this followed them the 111th session did not exist
 * as far as the archive was concerned. The shortcut's own name is what is
 * followed into the folder path, since that is the name a reader clicked.
 */
export async function walkFolder(rootFolderId: string): Promise<WalkedFile[]> {
    if (manualArchiveFolders.has(rootFolderId)) return [];
    const found: WalkedFile[] = [];
    const visited = new Set<string>([rootFolderId]);

    type QueuedFolder = {
        id: string;
        path: string;
        depth: number;
        sessionNumber: number;
    };

    // The walk starts inside the current master folder, so its own name is
    // never seen; everything at the root is therefore the current session.
    let queue: QueuedFolder[] = [
        { id: rootFolderId, path: "", depth: 0, sessionNumber: SESSION_NUMBER },
    ];

    while (queue.length > 0) {
        const next: QueuedFolder[] = [];

        // One level at a time, listed concurrently. The walk was one request
        // after another, which made it the second-slowest phase of the sync.
        // Results are still read in queue order, so the walk's output and its
        // visited-set decisions do not depend on which request came back first.
        const listings = await mapConcurrently(queue, WALK_CONCURRENCY, (folder) =>
            listFolderChildren(folder.id),
        );
        const shortcutTargets = await mapConcurrently(
            listings.flat().filter(
                (child) => child.shortcutTo && child.shortcutTo.mimeType !== FOLDER_MIME,
            ),
            WALK_CONCURRENCY,
            async (child) => [child.id, await getFile(child.shortcutTo!.id)] as const,
        );
        const resolved = new Map(shortcutTargets);

        for (const [index, folder] of queue.entries()) {
            const children = listings[index]!;

            for (const child of children) {
                const target = child.shortcutTo;
                const isFolder =
                    child.mimeType === FOLDER_MIME || target?.mimeType === FOLDER_MIME;

                if (isFolder) {
                    const folderId = target?.id ?? child.id;
                    if (
                        manualArchiveFolders.has(folderId) || isExcluded(child.name) ||
                        visited.has(folderId) ||
                        folder.depth + 1 > MAX_FOLDER_DEPTH
                    ) {
                        continue;
                    }
                    visited.add(folderId);
                    next.push({
                        id: folderId,
                        path: folder.path ? `${folder.path}/${child.name}` : child.name,
                        depth: folder.depth + 1,
                        sessionNumber:
                            archiveSessionFor(child.name) ?? folder.sessionNumber,
                    });
                    continue;
                }

                // A shortcut carries none of its target's own metadata -- no
                // modifiedTime to skip an unchanged export by, no owner, no
                // sharing -- so the target is fetched and the shortcut
                // discarded. It is the target that gets exported and stored.
                const file = target ? resolved.get(child.id) ?? null : child;
                if (!file || manualArchiveIds.has(file.id)) continue;

                if (found.length >= MAX_FILES_PER_SYNC) {
                    throw new Error(
                        `Walk exceeded MAX_FILES_PER_SYNC (${MAX_FILES_PER_SYNC}); check MASTER_FOLDER_ID is the intended folder`,
                    );
                }
                found.push({
                    ...file,
                    folderPath: folder.path,
                    sessionNumber: folder.sessionNumber,
                });
            }
        }

        queue = next;
    }

    return found;
}

/**
 * The reasons Drive gives for having no text to give.
 *
 * A file it will not convert (a deck of scanned images, a doc past the export
 * size limit) is a fact about that file, not a failure of the sync -- and one
 * of them in a folder of two hundred must not stop the walk, which is what it
 * did until this was caught. The document is still recorded and still links to
 * Drive; it just has no text, like the templates and stubs already do.
 */
const NOTHING_TO_EXPORT = /cannotExportFile|exportSizeLimitExceeded/;

/** One Drive export, as text, or empty when Drive will not export the file. */
async function exportFile(fileId: string, mimeType: string): Promise<string> {
    const params = new URLSearchParams({
        mimeType,
        supportsAllDrives: "true",
        key: apiKey(),
    });

    try {
        const response = await driveFetch(
            `${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}/export?${params.toString()}`,
        );
        return await response.text();
    } catch (cause) {
        // driveFetch puts Drive's own reason in the message; see above.
        if (cause instanceof Error && NOTHING_TO_EXPORT.test(cause.message)) {
            return "";
        }
        throw cause;
    }
}

/** A markdown table row, which is where the export loses the author's breaks. */
const TABLE_ROW = /^[ \t]*\|/m;

/**
 * Export a Google Doc as markdown, with the line breaks Drive drops put back.
 *
 * Markdown rather than plain text because it preserves the heading and list
 * structure that makes an article or section citable.
 *
 * HTML is fetched as well, but only for documents with a table in them, and
 * only for its structure: a markdown table row is one line, so Drive flattens
 * everything an author put inside a cell onto it, and the minutes template
 * holds whole meetings in cells. See lib/cells.ts. The second export is worth
 * the call because the alternative is storing an hour of discussion as a single
 * line, but it is a repair rather than a requirement -- if it fails, the
 * document is still the document.
 */
export async function exportDocumentAsMarkdown(
    fileId: string,
): Promise<string> {
    return (await exportDocumentWithMedia(fileId)).content;
}

/** Capture images before text cleanup, using the same export as the text. */
export async function exportDocumentWithMedia(fileId: string): Promise<CapturedDocument> {
    let markdown = await exportFile(fileId, "text/markdown");
    if (TABLE_ROW.test(markdown)) {
        try { markdown = restoreCellBreaks(markdown, await exportFile(fileId, "text/html")); }
        catch { /* The markdown remains readable if the HTML export is unavailable. */ }
    }
    const capture = await captureDocumentMedia(markdown);
    return { ...capture, ...await exportTextStyles(fileId, capture.content) };
}

/**
 * Where the Doc is set in small caps or superscript, as ranges of `content`.
 *
 * Neither the markdown nor the HTML export says; the Word export does. Like
 * the HTML export for tables it is a repair, not a requirement: if Drive
 * will not produce it, the document is stored plain.
 */
export async function exportTextStyles(fileId: string, content: string): Promise<TextStyleRanges> {
    try {
        const docx = await exportBinary(fileId, DOCX_EXPORT_MIME);
        const runs = docx && docxRuns(docx);
        return runs ? textStyleRanges(content, runs) : { smallCaps: [], superscript: [] };
    } catch (cause) {
        if (cause instanceof DriveKeyError) throw cause;
        return { smallCaps: [], superscript: [] };
    }
}

const DOCX_EXPORT_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * Export a Google Slides deck as plain text.
 *
 * Drive has no markdown export for slides, and the HTML option is a zip.
 * Plain text keeps the words the Senate was shown -- the slate of CSE
 * appointees, the cohort-time briefing -- without pretending the deck had
 * document structure.
 */
export async function exportPresentationAsText(fileId: string): Promise<string> {
    return sanitizeExport(await exportFile(fileId, "text/plain"));
}

/**
 * The xlsx Drive will export a Google Sheet as.
 *
 * `text/csv` is only the first tab. The workbook export is how the remaining
 * tabs are read without a second API: same key, same file, every sheet.
 */
const XLSX_EXPORT_MIME =
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Export a Google Sheet as CSV, every tab.
 *
 * The first tab stays Drive's own CSV, which is what the roster and
 * attendance readers parse and what existing citations were anchored to.
 * Later tabs are appended from the xlsx export. An agenda pointing at an
 * initiative tracksheet is the Senate being asked to look at that sheet,
 * including the tabs after the first.
 *
 * The later tabs are an addition, not a requirement: when Drive refuses the
 * workbook outright, the first tab is still the sheet. A refusal that might
 * pass on the next run is thrown instead, like any other export failure.
 * Storing the first tab alone would drop the rest until the sheet is next
 * edited, since an unchanged modifiedTime skips the export entirely.
 */
export async function exportSpreadsheetAsCsv(fileId: string): Promise<string> {
    // A form feed in a cell would read as a tab break. Swapping it for a
    // space keeps every offset where it was.
    const first = (await exportFile(fileId, "text/csv"))
        .replace(/^\uFEFF/, "")
        .trim()
        .replace(/\f/g, " ");
    const workbook = await exportWorkbook(fileId);
    if (!workbook) return first;

    // Drive's CSV is the first tab. When that tab is empty the xlsx copy of
    // it is the only text it has, so it is kept; otherwise it would be stored
    // twice, once in each dialect.
    const sheets = xlsxSheets(workbook);
    const rest = (first ? sheets.slice(1) : sheets).map((sheet) => ({
        name: sheet.name,
        text: formatDelimited(sheet.rows, ","),
    }));
    return appendWorkbookSheets(first, rest);
}

const MAX_BINARY_BYTES = 20 * 1024 * 1024;

/**
 * A Google Sheet as xlsx bytes, or null when Drive will not give them: a
 * 4xx about this file, or a workbook larger than the archive will hold.
 * Rate limits and server errors have already been retried by `driveFetch`
 * and are thrown.
 */
async function exportWorkbook(fileId: string): Promise<Buffer | null> {
    return exportBinary(fileId, XLSX_EXPORT_MIME);
}

/** A binary export (xlsx, docx), or null when Drive refuses it or it is too large. */
async function exportBinary(fileId: string, mimeType: string): Promise<Buffer | null> {
    const params = new URLSearchParams({
        mimeType,
        supportsAllDrives: "true",
        key: apiKey(),
    });

    let response: Response;
    try {
        response = await driveFetch(
            `${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}/export?${params.toString()}`,
        );
    } catch (cause) {
        if (cause instanceof DriveKeyError) throw cause;
        if (cause instanceof Error && /Drive API (?!429)4\d\d\b/.test(cause.message)) {
            return null;
        }
        throw cause;
    }

    const declared = Number(response.headers.get("content-length") ?? 0);
    if (declared > MAX_BINARY_BYTES) {
        await response.body?.cancel();
        return null;
    }

    const bytes = Buffer.from(await response.arrayBuffer());
    return bytes.length > MAX_BINARY_BYTES ? null : bytes;
}

/**
 * Native files (PDFs, uploaded Word docs) have no `/export`. Drive serves
 * the bytes themselves at `alt=media`.
 *
 * Empty on the same "Drive will not give us this" cases as `getFile` -- a
 * file that is not shared is not a sync failure -- and on a file that is
 * larger than the archive is willing to hold in memory.
 */
export async function downloadFile(fileId: string): Promise<Uint8Array | null> {
    const params = new URLSearchParams({
        alt: "media",
        supportsAllDrives: "true",
        key: apiKey(),
    });

    let response: Response;
    try {
        response = await driveFetch(
            `${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}?${params.toString()}`,
        );
    } catch (cause) {
        if (cause instanceof DriveKeyError) throw cause;
        if (cause instanceof Error && /Drive API (403|404)\b/.test(cause.message)) {
            return null;
        }
        throw cause;
    }

    const declared = Number(response.headers.get("content-length") ?? 0);
    if (declared > MAX_BINARY_BYTES) return new Uint8Array();

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_BINARY_BYTES) return new Uint8Array();
    return bytes;
}

/**
 * A source file's own bytes for scripts/source-redact.ts: a native upload as
 * stored, a Google Doc, Sheet or Slides deck exported as PDF. Null when Drive
 * will not serve it or it is past the size the archive holds.
 */
export async function downloadSourceFile(fileId: string, mimeType: string): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
    if (!mimeType.startsWith("application/vnd.google-apps.")) {
        const bytes = await downloadFile(fileId);
        return bytes && bytes.byteLength ? { bytes, mimeType } : null;
    }
    const params = new URLSearchParams({ mimeType: "application/pdf", supportsAllDrives: "true", key: apiKey() });
    try {
        const response = await driveFetch(`${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}/export?${params.toString()}`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        return bytes.byteLength && bytes.byteLength <= MAX_BINARY_BYTES ? { bytes, mimeType: "application/pdf" } : null;
    } catch (cause) {
        if (cause instanceof DriveKeyError) throw cause;
        if (cause instanceof Error && (NOTHING_TO_EXPORT.test(cause.message) || /Drive API (403|404)\b/.test(cause.message))) return null;
        throw cause;
    }
}

/**
 * The words a PDF contains, as one string.
 *
 * Page breaks become blank lines. A scanned opinion with no text layer
 * comes back empty, which is the same outcome as a Google Doc Drive
 * will not export: the row is still stored, the reader still has the
 * link, and there is nothing to cite.
 *
 * Exported so the check suite can feed a fixture without going through Drive.
 */
export async function extractPdfText(bytes: Uint8Array): Promise<string> {
    if (bytes.byteLength === 0) return "";

    const { extractTextItems } = await import("unpdf");
    const { pdfItemsToText, repairPdfGlyphs } = await import("./pdf-text");
    const { items } = await extractTextItems(bytes);
    // An unmapped glyph can come out as U+0000, which Postgres refuses to
    // store in any text column, so one such character would fail the import.
    return sanitizeExport(repairPdfGlyphs(pdfItemsToText(items)).replace(/\u0000/g, ""));
}

/**
 * Download a Drive PDF and flatten it to the same stored text a Doc gets.
 *
 * A PDF with no text layer (a scan, or a "Print To PDF" that drew its letters
 * as outlines) is read with local OCR instead (lib/pdf-ocr.ts). Empty when
 * Drive will not serve the file or nothing can be read from it; the caller
 * still records the document, it just has no body.
 */
export async function exportPdfAsText(fileId: string, modifiedTime?: string): Promise<string> {
    const bytes = await downloadFile(fileId);
    if (!bytes) return "";
    let text = "";
    try {
        // pdf.js takes the buffer it is given, leaving `bytes` empty; OCR
        // still needs them.
        text = await extractPdfText(bytes.slice());
    } catch (cause) {
        // A corrupt PDF is a fact about that file, not a reason to fail the
        // rest of the walk.
        if (!(cause instanceof Error)) throw cause;
    }
    if (text.trim() || bytes.byteLength === 0) return text;
    const { ocrPdfText } = await import("./pdf-ocr");
    return ocrPdfText(bytes, { fileId, modifiedTime });
}

/**
 * Download an uploaded Word document and preserve its structure as Markdown.
 *
 * Drive cannot `/export` native Office files, so they use the same `alt=media`
 * path as PDFs. A malformed or unsupported DOCX remains a visible archive row
 * with an empty body rather than stopping the rest of the sync.
 */
export function extractDocxText(bytes: Uint8Array): string {
    if (bytes.byteLength === 0) return "";
    return sanitizeExport(docxToMarkdown(Buffer.from(bytes)) ?? "");
}

export async function exportDocxAsText(fileId: string): Promise<string> {
    const bytes = await downloadFile(fileId);
    if (!bytes || bytes.byteLength === 0) return "";
    try {
        return extractDocxText(bytes);
    } catch (cause) {
        if (cause instanceof Error) return "";
        throw cause;
    }
}


/** Both parsers read the same bytes, allowing a safe formatting-only migration. */
export async function exportDocxVersions(fileId: string): Promise<{ legacy: string; content: string } | null> {
    const bytes = await downloadFile(fileId);
    if (!bytes?.byteLength) return null;
    const buffer = Buffer.from(bytes);
    return { legacy: sanitizeExport(docxToText(buffer) ?? ""), content: sanitizeExport(docxToMarkdown(buffer) ?? "") };
}

/** Stable link back to the original, for "open in Google Docs". */
export function driveViewLink(file: DriveFile): string {
    if (file.webViewLink) return file.webViewLink;
    if (isPdfFile(file)) {
        return `https://drive.google.com/file/d/${file.id}/view`;
    }
    return `https://docs.google.com/document/d/${file.id}/edit`;
}

/** Linked files cannot bypass the manual-only folder policy. */
async function belongsToManualArchive(raw: RawFile, visited = new Set<string>()): Promise<boolean> {
    if (raw.id && manualArchiveIds.has(raw.id)) return true;
    for (const id of raw.parents ?? []) {
        if (manualArchiveFolders.has(id) || manualArchiveIds.has(id)) return true;
        if (visited.has(id)) continue;
        visited.add(id);
        const params = new URLSearchParams({ fields: "id,parents", supportsAllDrives: "true", key: apiKey() });
        const response = await driveFetch(`${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(id)}?${params}`);
        if (await belongsToManualArchive(await response.json() as RawFile, visited)) return true;
    }
    return false;
}
