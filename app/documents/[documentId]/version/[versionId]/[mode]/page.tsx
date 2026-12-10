import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { parseVersionRoute, versionQuery } from "@/lib/version-route";
import { resolveDocumentAddress } from "@/server/documents";

import { DocumentPageBody, documentMetadata } from "../../../document-page";

/*
 * A chosen saved version, or a page opened with version history showing.
 *
 * Readers reach this through `/documents/<id>?version=…` or `?diff=1`, which
 * proxy.ts rewrites here with the choice in the path (lib/version-route.ts);
 * the address bar keeps the original URL. It never reads the query, so it is
 * cached (ISR) like ../../../page.tsx, and expires with the same document tags.
 * A version ID that is not this document's renders the 404 page.
 */
// DOCUMENT_CACHE_SECONDS; a segment config has to be a literal.
export const revalidate = 2592000;

// Nothing is prerendered at build; each view is rendered on its first visit.
export async function generateStaticParams(): Promise<Array<{ versionId: string; mode: string }>> {
    return [];
}

type Props = { params: Promise<{ documentId: string; versionId: string; mode: string }> };

async function resolveView({ params }: Props) {
    const { documentId, versionId, mode } = await params;
    const view = parseVersionRoute(versionId, mode);
    if (!view) notFound();
    const address = await resolveDocumentAddress(documentId);
    if (!address) notFound();
    if (documentId !== address.canonical) {
        const query = versionQuery(view);
        permanentRedirect(`/documents/${address.canonical}${query ? `?${query}` : ""}`);
    }
    return { documentId: address.id, ...view };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
    const { documentId, version } = await resolveView(props);
    return documentMetadata({ documentId, version });
}

export default async function DocumentVersionPage(props: Props) {
    const { documentId, version, comparing } = await resolveView(props);
    return <DocumentPageBody documentId={documentId} version={version} comparing={comparing} />;
}
