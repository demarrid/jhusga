import { createHash } from "node:crypto";
import { unstable_cache } from "next/cache";
import sharp from "sharp";

import { HEADSHOT_SIZE, HEADSHOTS_FOLDER_ID } from "@/config/headshots";
import { ARCHIVE_CACHE_TAG, DIRECTORY_CACHE_SECONDS } from "@/lib/archive-cache";
import { demoModeEnabled } from "@/lib/data-mode";
import { type DriveFile, downloadFile, listFolderChildren } from "@/lib/drive";
import { prisma } from "@/lib/prisma";

/**
 * Member headshots for the contact page.
 *
 * The photos live in their own Drive folder, one per member, each named for the
 * member's email address before the @. That file name is the only identity
 * used: a name that could not be an email local part is passed over rather
 * than guessed at, and nothing is matched by the person's name.
 *
 * The sync stores each photo centre-cropped to a small square (Sharp's
 * attention strategy, so an off-centre face stays in frame); the page draws
 * the circle. Stored bytes rather than files under public/, because a deployed
 * function cannot write to its own bundle.
 */

/** What may come before the @ in an address. */
const LOCAL_PART = /^[a-z0-9][a-z0-9._+-]*$/;

/** "DDosunm1.JPG" -> "ddosunm1"; null when the name is not an email local part. */
export function headshotLocalPart(fileName: string): string | null {
    const stem = fileName.replace(/\.[^.]+$/, "").trim().toLowerCase();
    return LOCAL_PART.test(stem) ? stem : null;
}

/** The local part of an address, as headshots are keyed. */
export function emailLocalPart(email: string | null | undefined): string | null {
    const localPart = email?.split("@")[0]?.trim().toLowerCase();
    return localPart || null;
}

function headshotVersion(file: Pick<DriveFile, "id" | "modifiedTime">): string {
    return createHash("sha256").update(`${file.id}\n${file.modifiedTime ?? ""}`).digest("hex").slice(0, 12);
}

/** The image URL. The version is in the path: query strings on local images need extra config. */
export function headshotPath(localPart: string, version: string): string {
    return `/api/headshots/${encodeURIComponent(localPart)}.${version}.webp`;
}

export type HeadshotSyncResult = {
    /** False when the deadline passed first; run again to finish. */
    complete: boolean;
    written: number;
    unchanged: number;
    removed: number;
    passedOver: string[];
};

/**
 * Bring the stored headshots in line with the Drive folder.
 *
 * Costs one listing call when nothing changed: a file is downloaded only when
 * its Drive id or modified time differs from what is stored. That also makes a
 * run cut short by the deadline safe to repeat, since finished photos are
 * skipped the second time.
 */
export async function syncHeadshots(
    options: { deadline?: number; onWritten?: () => Promise<void> } = {},
): Promise<HeadshotSyncResult> {
    const result: HeadshotSyncResult = { complete: true, written: 0, unchanged: 0, removed: 0, passedOver: [] };
    const children = await listFolderChildren(HEADSHOTS_FOLDER_ID);

    const byLocalPart = new Map<string, DriveFile>();
    for (const file of [...children].sort((a, b) => a.name.localeCompare(b.name))) {
        if (!file.mimeType.startsWith("image/")) {
            result.passedOver.push(`${file.name}: not an image`);
            continue;
        }
        const localPart = headshotLocalPart(file.name);
        if (!localPart) {
            result.passedOver.push(`${file.name}: file name is not an email local part`);
            continue;
        }
        const earlier = byLocalPart.get(localPart);
        if (earlier) {
            result.passedOver.push(`${file.name}: ${earlier.name} already covers ${localPart}`);
            continue;
        }
        byLocalPart.set(localPart, file);
    }

    // A photo taken out of the folder comes off the page.
    const removed = await prisma.headshot.deleteMany({ where: { localPart: { notIn: [...byLocalPart.keys()] } } });
    result.removed = removed.count;

    const stored = new Map(
        (await prisma.headshot.findMany({ select: { localPart: true, driveFileId: true, sourceModifiedTime: true } }))
            .map((row) => [row.localPart, row]),
    );

    for (const [localPart, file] of byLocalPart) {
        const current = stored.get(localPart);
        if (current && current.driveFileId === file.id && current.sourceModifiedTime === (file.modifiedTime ?? "")) {
            result.unchanged += 1;
            continue;
        }
        if (options.deadline !== undefined && Date.now() >= options.deadline) {
            result.complete = false;
            return result;
        }

        const source = await downloadFile(file.id);
        if (!source?.byteLength) {
            result.passedOver.push(`${file.name}: Drive did not serve the file, or it is too large`);
            continue;
        }

        let bytes: Buffer;
        try {
            bytes = await sharp(source, { limitInputPixels: 60_000_000 })
                .rotate() // honour EXIF orientation from phone cameras
                .resize(HEADSHOT_SIZE, HEADSHOT_SIZE, { fit: "cover", position: sharp.strategy.attention })
                .webp({ quality: 82 })
                .toBuffer();
        } catch (cause) {
            result.passedOver.push(`${file.name}: not a readable image (${cause instanceof Error ? cause.message : String(cause)})`);
            continue;
        }

        const data = {
            driveFileId: file.id,
            sourceModifiedTime: file.modifiedTime ?? "",
            version: headshotVersion(file),
            mimeType: "image/webp",
            bytes: new Uint8Array(bytes),
        };
        await prisma.headshot.upsert({ where: { localPart }, create: { localPart, ...data }, update: data });
        result.written += 1;
        await options.onWritten?.();
    }

    return result;
}

const cachedHeadshotPaths = unstable_cache(
    async (): Promise<[string, string][]> => {
        const rows = await prisma.headshot.findMany({ select: { localPart: true, version: true } });
        return rows.map((row) => [row.localPart, headshotPath(row.localPart, row.version)]);
    },
    ["headshot-paths-v1"],
    { tags: [ARCHIVE_CACHE_TAG], revalidate: DIRECTORY_CACHE_SECONDS },
);

/**
 * Image URL by email local part, for every member with a headshot.
 *
 * Empty rather than failing when the table cannot be read: a headshot is
 * decoration, and the directory beside it must still load.
 */
export async function getHeadshotPaths(): Promise<Map<string, string>> {
    if (demoModeEnabled()) return new Map();
    try {
        return new Map(await cachedHeadshotPaths());
    } catch (cause) {
        console.warn("Headshots unavailable:", cause instanceof Error ? cause.message : String(cause));
        return new Map();
    }
}

export async function loadHeadshot(localPart: string) {
    return prisma.headshot.findUnique({ where: { localPart }, select: { bytes: true, mimeType: true, version: true } });
}
