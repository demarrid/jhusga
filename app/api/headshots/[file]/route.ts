import { loadHeadshot } from "@/lib/headshots";

export const runtime = "nodejs";

/** `<local part>.<version>.webp`; see headshotPath in lib/headshots.ts. */
const FILE = /^([a-z0-9][a-z0-9._+-]*)\.([0-9a-f]{12})\.webp$/;

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
    const match = FILE.exec(decodeURIComponent((await params).file));
    if (!match) return new Response(null, { status: 404 });

    const headshot = await loadHeadshot(match[1]!);
    if (!headshot) return new Response(null, { status: 404 });

    // A URL names one version of a photo, so the current one can be cached for
    // good. An older URL still answers, with the newer photo, but uncached.
    const current = headshot.version === match[2];
    return new Response(new Uint8Array(headshot.bytes), {
        headers: {
            "Content-Type": headshot.mimeType,
            "Content-Length": String(headshot.bytes.length),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": current ? "public, max-age=31536000, immutable" : "no-store",
            // Browser max-age alone does not cache function responses on Vercel.
            // Share versioned photos across visitors without another DB read.
            // Keep stale URLs uncached because they serve the replacement photo.
            "CDN-Cache-Control": current ? "public, s-maxage=31536000" : "no-store",
            "Content-Security-Policy": "default-src 'none'; sandbox",
        },
    });
}
