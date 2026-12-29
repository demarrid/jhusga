'use server'

import { publicArchiveData } from "@/lib/public-archive";
import { unlistedIds } from "@/lib/document-listing";
import { prisma } from "@/lib/prisma";
import { type SectionStatus } from "@/lib/sections";
import { demoModeEnabled } from "@/lib/data-mode";
import { documentPath } from "@/lib/document-path";
import { demoSections } from "@/lib/demo-data";

/**
 * Read access to cached, cited prose.
 *
 * Pages only ever read from here. Generation happens on the cron path, so a
 * page render never waits on (or pays for) a model call.
 */

export type SectionCitation = {
    id: string;
    annotationId: string;
    documentId: string;
    documentTitle: string;
    /** The verbatim supporting passage. */
    quote: string;
    /** Deep link that scrolls to and highlights the passage. */
    href: string;
    /** True when the quoted passage has since been amended away. */
    orphaned: boolean;
};

export type Section = {
    key: string;
    content: string;
    status: SectionStatus;
    generatedAt: Date | null;
    citations: SectionCitation[];
};

function normaliseStatus(status: string): SectionStatus {
    return status === "fresh" || status === "stale" || status === "failed"
        ? status
        : "empty";
}

export async function getSection(key: string): Promise<Section | null> {
    if (demoModeEnabled()) return demoSections([key])[key] ?? null;
    const section = await prisma.generatedSection.findUnique({
        where: { key },
        select: {
            key: true,
            content: true,
            status: true,
            generatedAt: true,
            citations: {
                orderBy: { ordinal: "asc" },
                select: {
                    id: true,
                    annotationId: true,
                    annotation: {
                        select: {
                            content: true,
                            orphanedAt: true,
                            document: { select: { id: true, slug: true, title: true } },
                        },
                    },
                },
            },
        },
    });

    if (!section) return null;
    const hidden = new Set(unlistedIds());
    if (section.citations.some(c => hidden.has(c.annotation.document.id))) return null;

    return publicArchiveData({
        key: section.key,
        content: section.content,
        status: normaliseStatus(section.status),
        generatedAt: section.generatedAt,
        citations: section.citations.map((citation) => ({
            id: citation.id,
            annotationId: citation.annotationId,
            documentId: citation.annotation.document.id,
            documentTitle: citation.annotation.document.title,
            quote: citation.annotation.content,
            href: `${documentPath(citation.annotation.document)}?version=latest#annotation-${citation.annotationId}`,
            orphaned: citation.annotation.orphanedAt !== null,
        })),
    });
}

/** Batch variant, so a page with several slots issues one query. */
export async function getSections(
    keys: string[],
): Promise<Record<string, Section>> {
    if (demoModeEnabled()) return demoSections(keys);
    const sections = await Promise.all(keys.map((key) => getSection(key)));

    return sections.reduce<Record<string, Section>>((accumulator, section) => {
        if (section) accumulator[section.key] = section;
        return accumulator;
    }, {});
}

/** Most recent sync attempt, for a "last updated" or health indicator. */
export async function getLatestSyncRun() {
    if (demoModeEnabled()) {
        return { id: "demo-sync", startedAt: new Date("2026-09-09T15:15:00.000Z"), finishedAt: new Date("2026-09-09T15:16:00.000Z"), status: "completed" };
    }
    return prisma.syncRun.findFirst({
        orderBy: { startedAt: "desc" },
        select: { id: true, startedAt: true, finishedAt: true, status: true },
    });
}
