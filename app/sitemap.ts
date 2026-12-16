import { listedOnly } from "@/lib/document-listing";
import type { MetadataRoute } from "next";
import { unstable_cache } from "next/cache";

import { ARCHIVE_CACHE_SECONDS, ARCHIVE_CACHE_TAG, FORUM_CACHE_TAG } from "@/lib/archive-cache";
import { getDocumentKindsInUse, getDocuments } from "@/server/documents";
import { documentListPath, documentPath } from "@/lib/document-path";
import { getHistoryTopics } from "@/server/history";
import { getPosts } from "@/server/forum";
import { prisma } from "@/lib/prisma";
import { demoModeEnabled } from "@/lib/data-mode";
import { siteUrl } from "@/lib/seo";

/**
 * Every page a search engine should know about.
 *
 * Built on request rather than at deploy time: the archive changes with the
 * nightly sync and the forum changes whenever somebody posts, and a build
 * machine does not necessarily have a database to read either from.
 */
export const dynamic = "force-dynamic";

// Crawlers fetch this often, and each fetch was four queries over the whole
// archive. It follows the archive and the forum, so it expires with either.
const cachedEntries = unstable_cache(
    async () => Promise.all([
        // A filed copy redirects to the copy kept, so it is not a page of its own.
        prisma.document.findMany({ where: { ...listedOnly(), duplicateOfId: null }, select: { id: true, slug: true, driveModifiedTime: true } }),
        prisma.forumPost.findMany({
            where: { hiddenAt: null, NOT: { hiddenBy: "screen" } },
            orderBy: { createdAt: "desc" },
            take: 100,
            select: { id: true, createdAt: true },
        }),
    ]),
    ["sitemap-entries-v3"],
    { tags: [ARCHIVE_CACHE_TAG, FORUM_CACHE_TAG], revalidate: ARCHIVE_CACHE_SECONDS },
);

async function entries() {
    if (demoModeEnabled()) {
        return Promise.all([getDocuments({ session: "all" }), getPosts().then(posts => posts.filter(post => !post.hidden))]);
    }
    // The cache stores JSON, which turns Dates into strings.
    const date = (value: Date | string | null) => value === null ? null : new Date(value);
    const [documents, posts] = await cachedEntries();
    return [
        documents.map((document) => ({ ...document, driveModifiedTime: date(document.driveModifiedTime) })),
        posts.map((post) => ({ ...post, createdAt: new Date(post.createdAt) })),
    ] as const;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    const [[documents, posts], historyTopics, current, archive] = await Promise.all([
        entries(), getHistoryTopics(), getDocumentKindsInUse(), getDocumentKindsInUse("all"),
    ]);
    // A timeline changes when it is recomputed, so that is its modification date.
    const historyUpdated = historyTopics
        .map((summary) => summary.generatedAt?.getTime() ?? 0)
        .reduce((latest, time) => Math.max(latest, time), 0);

    const fixed: MetadataRoute.Sitemap = [
        { url: "/", changeFrequency: "weekly", priority: 1 },
        { url: "/about", changeFrequency: "monthly", priority: 0.8 },
        { url: "/documents", changeFrequency: "daily", priority: 0.9 },
        { url: documentListPath(true) },
        ...current.map(({ kind }) => ({ url: documentListPath(false, kind) })),
        ...archive.map(({ kind }) => ({ url: documentListPath(true, kind) })),
        {
            url: "/history",
            lastModified: historyUpdated > 0 ? new Date(historyUpdated) : undefined,
            changeFrequency: "monthly",
            priority: 0.7,
        },
        ...historyTopics.map(({ topic, generatedAt }) => ({
            url: `/history/${topic.slug}`,
            lastModified: generatedAt ?? undefined,
            changeFrequency: "monthly" as const,
            priority: 0.6,
        })),
        { url: "/contact", changeFrequency: "monthly", priority: 0.7 },
        { url: "/attendance", changeFrequency: "weekly", priority: 0.6 },
        { url: "/discussion", changeFrequency: "daily", priority: 0.7 },
        { url: "/discussion/rules", changeFrequency: "yearly", priority: 0.3 },
        { url: "/privacy", changeFrequency: "yearly", priority: 0.3 },
        { url: "/terms", changeFrequency: "yearly", priority: 0.3 },
        { url: "/discussion/moderation", changeFrequency: "daily", priority: 0.3 },
        { url: "/community", changeFrequency: "yearly", priority: 0.2 },
    ];

    const documentEntries: MetadataRoute.Sitemap = documents.map((document) => ({
        url: documentPath(document),
        lastModified: document.driveModifiedTime ?? undefined,
        changeFrequency: "monthly",
        priority: 0.6,
    }));

    // Hidden threads carry their own noindex, so they are left out here too.
    const postEntries: MetadataRoute.Sitemap = posts
        .map((post) => ({
            url: `/discussion/${post.id}`,
            lastModified: post.createdAt,
            changeFrequency: "weekly",
            priority: 0.4,
        }));

    // Sitemap entries must be absolute; metadataBase does not reach this file.
    const base = siteUrl();
    return [...fixed, ...documentEntries, ...postEntries].map((entry) => ({
        ...entry,
        // Next inserts loc verbatim into XML, including query separators.
        url: new URL(entry.url, base).toString().replaceAll("&", "&amp;"),
    }));
}
