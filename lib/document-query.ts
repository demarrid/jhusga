/** OR separates alternatives; whitespace/AND/+ combine terms; - excludes a term. */
export type QueryTerm = { text: string; excluded: boolean };
export function parseDocumentQuery(query: string): QueryTerm[][] {
    const groups: QueryTerm[][] = [[]];
    for (const token of query.match(/[+-]?"[^"]*"|[^\s]+/g) ?? []) {
        if (/^(OR|\|)$/i.test(token)) { if (groups.at(-1)!.length) groups.push([]); continue; }
        if (/^(AND|\+)$/i.test(token)) continue;
        const excluded = token.startsWith('-');
        const text = token.replace(/^[+-]/, '').replace(/^"|"$/g, '').trim();
        if (text) groups.at(-1)!.push({ text, excluded });
    }
    return groups.filter(group => group.length);
}

/**
 * A highlight term matches whole words only: "a" or "so" inside "agenda" or
 * "also" lights up every line. A term edge that is itself punctuation ("100%")
 * needs no boundary there.
 */
export function documentQueryTermPattern(term: string): RegExp {
    const word = /[\p{L}\p{N}]/u;
    const body = term.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const before = word.test(term.trim().at(0) ?? '') ? '(?<![\\p{L}\\p{N}])' : '';
    const after = word.test(term.trim().at(-1) ?? '') ? '(?![\\p{L}\\p{N}])' : '';
    return new RegExp(`${before}${body}${after}`, 'giu');
}

export function documentQueryHighlights(query: string): string[] {
    return [...new Set(parseDocumentQuery(query).flat().filter(term => !term.excluded).map(term => term.text))];
}
