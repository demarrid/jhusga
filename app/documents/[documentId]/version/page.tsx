import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { resolveDocumentAddress } from "@/server/documents";

import { DocumentPageBody, documentMetadata, queryValue } from "../document-page";

/*
 * A chosen saved version, or a page opened with version history showing.
 *
 * Readers reach this through `/documents/<id>?version=…` or `?diff=1`, which
 * proxy.ts rewrites here; the address bar keeps the original URL. It renders on
 * request because the query decides what it shows. The plain document URL is
 * the cached ../page.tsx.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params, searchParams }: PageProps<"/documents/[documentId]/version">): Promise<Metadata> {
    const { documentId } = await params;
    const { version } = await searchParams;
    const address = await resolveDocumentAddress(documentId);
    if (!address) notFound();
    return documentMetadata({ documentId: address.id, version: queryValue(version) });
}

export default async function DocumentVersionPage({ params, searchParams }: PageProps<"/documents/[documentId]/version">) {
    const { documentId } = await params;
    const query = await searchParams;
    const address = await resolveDocumentAddress(documentId);
    if (!address) notFound();
    if (documentId !== address.canonical) {
        // The reader asked for a version of this document; keep the question.
        const search = new URLSearchParams();
        for (const [key, value] of Object.entries(query)) {
            for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) search.append(key, item);
        }
        permanentRedirect(`/documents/${address.canonical}?${search}`);
    }
    return <DocumentPageBody documentId={address.id} version={queryValue(query.version)} comparing={queryValue(query.diff) === "1"} />;
}
