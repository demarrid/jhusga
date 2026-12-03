import { permanentRedirect } from "next/navigation";

import { queryValue } from "../document-page";

/*
 * The address the version route used to have. proxy.ts now rewrites
 * `?version=` and `?diff=` URLs to ./[versionId]/[mode], which is cached; a
 * request that names this path directly is sent to the public URL, which
 * reaches the cached route, instead of being rendered here.
 */
export const dynamic = "force-dynamic";

export default async function LegacyDocumentVersionPage({ params, searchParams }: PageProps<"/documents/[documentId]/version">) {
    const { documentId } = await params;
    const query = await searchParams;
    const search = new URLSearchParams();
    const version = queryValue(query.version);
    if (version) search.set("version", version);
    if (queryValue(query.diff) === "1") search.set("diff", "1");
    // A bare /version showed what the plain document URL shows.
    permanentRedirect(search.size ? `/documents/${documentId}?${search}` : `/documents/${documentId}`);
}
