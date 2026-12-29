/** Prepare one local review copy. This never changes publication status. */
import { mkdir, writeFile } from "node:fs/promises";
import { imageDigest } from "../lib/release-review";
import { prisma } from "../lib/prisma";

async function main() {
    process.loadEnvFile(".env");
    const id = process.argv[2];
    if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) throw Error("Pass a document image ID");
    const image = await prisma.documentImage.findFirst({
        where: { id, media: { version: { status: "published" } } },
        select: { id: true, versionId: true, alt: true, mimeType: true, bytes: true },
    });
    if (!image) throw Error("No published version for this image");
    const digest = imageDigest(image);
    const folder = ".archive-local/image-review/" + digest;
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const { bytes, ...info } = image;
    await writeFile(folder + "/original", bytes, { mode: 0o600 });
    await writeFile(folder + "/review.json", JSON.stringify({ ...info, approval: id + ":" + digest }, null, 2), { mode: 0o600 });
    console.log("Private preview ready in", folder);
}
main().catch(() => {
    console.error("Unable to prepare image. Check the ID and database connection.");
    process.exitCode = 1;
}).finally(() => prisma.$disconnect());
