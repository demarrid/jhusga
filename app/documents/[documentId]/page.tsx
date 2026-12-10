import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { resolveDocumentAddress } from "@/server/documents";

import { DocumentPageBody, documentMetadata } from "./document-page";

/*
 * The latest version of a document, cached (ISR) so repeat visits and crawlers
 * are served without rendering. Its data reads carry this document's tags, not
 * the archive's (lib/archive-cache.ts): a visit refresh that changes the
 * document expires it, and so does a sync run or the hourly page check that
 * finds what it shows has changed. The month-long lifetime is only a backstop
 * for what that check misses; at an hour, and then a day, crawlers walking the
 * archive rendered nearly every page they reached.
 *
 * `?version=` and `?diff=` URLs are rewritten to ./version/[versionId]/[mode]
 * by proxy.ts, which is cached the same way.
 * Reading searchParams here would make every visit render on request again.
 *
 * The segment is a UUID or a slug (lib/slugs.ts). A document with a slug lives
 * at it: its UUID and any slug an earlier title gave it redirect there.
 */
// DOCUMENT_CACHE_SECONDS, which the reads use too; a segment config has to be a literal.
export const revalidate = 2592000;

// Nothing is prerendered at build; each document is rendered on its first visit.
export async function generateStaticParams(): Promise<Array<{ documentId: string }>> {
    return [];
}

export async function generateMetadata({ params }: PageProps<"/documents/[documentId]">): Promise<Metadata> {
    const { documentId } = await params;
    const address = await resolveDocumentAddress(documentId);
    if (!address) notFound();
    // A UUID or old slug only redirects. Redirect before the metadata reads
    // the whole document, which crawlers following old links made the
    // costliest part of a redirect.
    if (documentId !== address.canonical) permanentRedirect(`/documents/${address.canonical}`);
    return documentMetadata({ documentId: address.id });
}

export default async function DocumentPage({ params }: PageProps<"/documents/[documentId]">) {
    const { documentId } = await params;
    const address = await resolveDocumentAddress(documentId);
    if (!address) notFound();
    if (documentId !== address.canonical) permanentRedirect(`/documents/${address.canonical}`);
    return <DocumentPageBody documentId={address.id} />;
}
