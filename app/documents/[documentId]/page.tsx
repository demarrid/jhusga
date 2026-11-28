import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { resolveDocumentAddress } from "@/server/documents";

import { DocumentPageBody, documentMetadata } from "./document-page";

/*
 * The latest version of a document, cached (ISR) so repeat visits and crawlers
 * are served without rendering. Archive updates expire it through the
 * `archive-derived` tag its data reads carry (lib/archive-cache.ts), and the
 * data cache's own lifetime bounds how stale it can get after CLI changes.
 *
 * `?version=` and `?diff=` URLs are rewritten to ./version by proxy.ts.
 * Reading searchParams here would make every visit render on request again.
 *
 * The segment is a UUID or a slug (lib/slugs.ts). A document with a slug lives
 * at it: its UUID and any slug an earlier title gave it redirect there.
 */
export const revalidate = 3600;

// Nothing is prerendered at build; each document is rendered on its first visit.
export async function generateStaticParams(): Promise<Array<{ documentId: string }>> {
    return [];
}

export async function generateMetadata({ params }: PageProps<"/documents/[documentId]">): Promise<Metadata> {
    const { documentId } = await params;
    const address = await resolveDocumentAddress(documentId);
    if (!address) notFound();
    return documentMetadata({ documentId: address.id });
}

export default async function DocumentPage({ params }: PageProps<"/documents/[documentId]">) {
    const { documentId } = await params;
    const address = await resolveDocumentAddress(documentId);
    if (!address) notFound();
    if (documentId !== address.canonical) permanentRedirect(`/documents/${address.canonical}`);
    return <DocumentPageBody documentId={address.id} />;
}
