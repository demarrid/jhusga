import { isPersonalDocument, redactPersonalData } from "./archive-redaction";

// Cached views must never embed a provider link. Known references point to
// archive pages. Only the uncached original-file route may redirect off-site.
const storageUrl = /(?:https?:\/\/|\/\/)?(?:(?:drive|docs)\.google\.com|drive\.usercontent\.google\.com|(?:[\w-]+\.)*sharepoint\.com|1drv\.ms|onedrive\.live\.com)\/[^\s<>)\]"']*/gi;

export function publicText(text: string): string {
    return text.replace(storageUrl, "[source link withheld]");
}

export function publicRevision(content: string, ...titles: string[]) {
    return publicText(redactPersonalData(content, { personal: titles.some(isPersonalDocument) }));
}

/** Apply after rendering, so source offsets still match the original text. */
export function publicArchiveData<T>(value: T, destinations = new Map<string, string>()): T {
    const visit = (node: unknown, key = ""): unknown => {
        if (typeof node === "string") {
            const clean = publicText(node);
            if (clean !== node && (key === "href" || key === "url")) {
                return destinations.get(node) ?? (key === "href" ? null : "");
            }
            return clean;
        }
        if (Array.isArray(node)) return node.map(item => visit(item));
        if (!node || typeof node !== "object" || node instanceof Date) return node;
        return Object.fromEntries(Object.entries(node).map(([k, child]) => [k, visit(child, k)]));
    };
    return visit(value) as T;
}
