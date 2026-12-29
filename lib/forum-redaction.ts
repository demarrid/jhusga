export const REDACTION_CATEGORIES = [
    "Private information",
    "Targeted harassment",
    "Threats or incitement",
    "Impersonation",
    "Retaliation",
    "Spam or scams",
    "Other rule violation",
] as const;

export type Span = { start: number; end: number };

// Textarea selection offsets count UTF-16 code units after newline normalization.
export function reviewBody(body: string) {
    return body.replace(/\r\n?/g, "\n");
}

export function readSpans(body: string, input: unknown): Span[] | null {
    if (!Array.isArray(input) || input.length > 200) return null;
    const spans: Span[] = [];
    for (const item of input) {
        if (!item || typeof item !== "object") return null;
        const { start, end } = item;
        if (!Number.isInteger(start) || !Number.isInteger(end) ||
            start < 0 || start >= end || end > body.length ||
            /[\uDC00-\uDFFF]/.test(body[start]) || /[\uDC00-\uDFFF]/.test(body[end] ?? "") ||
            !body.slice(start, end).trim()) return null;
        spans.push({ start, end });
    }
    return spans;
}

export function redactedCopy(body: string, category: string, selected: unknown, required: Span[]) {
    const spans = readSpans(body, selected);
    if (!spans || !REDACTION_CATEGORIES.some(c => c === category)) return null;
    const ordered = [...required, ...spans].sort((a, b) => a.start - b.start);
    const merged: Span[] = [];
    for (const { start, end } of ordered) {
        const last = merged.at(-1);
        if (last && start <= last.end) last.end = Math.max(end, last.end);
        else merged.push({ start, end });
    }
    if (!merged.length) return null;
    const fragments = [];
    let pos = 0;
    for (const span of merged) {
        fragments.push(body.slice(pos, span.start));
        pos = span.end;
    }
    fragments.push(body.slice(pos));
    if (!/[\p{L}\p{N}]/u.test(fragments.join(""))) return null;
    const text = fragments.join("[" + category.toUpperCase() + " REDACTED]");
    return text === body ? null : { text, category, spans };
}

// Model output can only point to passages in the body. Discard invented text.
export function suggestedSpans(body: string, excerpts: unknown): Span[] {
    if (!Array.isArray(excerpts)) return [];
    const spans: Span[] = [];
    for (const excerpt of excerpts.slice(0, 20)) {
        if (typeof excerpt !== "string" || !excerpt.trim()) continue;
        const start = body.indexOf(excerpt);
        if (start < 0 || body.indexOf(excerpt, start + 1) >= 0) continue;
        spans.push({ start, end: start + excerpt.length });
    }
    return readSpans(body, spans) ?? [];
}
