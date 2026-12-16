/** Scholarly citation shapes, so cited researchers are not read as SGA people. */

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SURNAME = String.raw`(?:[A-Z]\.\s*)*[\p{Lu}][\p{L}'’-]+(?:\s+[\p{Lu}][\p{L}'’-]+)?`;
// The rest of an author list after one name: ", Knight, and Cerce", " & Hine", " et al.", ", et al."
const AUTHOR_TAIL = new RegExp(String.raw`^((?:\s*(?:,|&|\band\b)\s*(?:&\s*|\band\s+)?${SURNAME}|,?\s+et\s+al\.?)*)`, 'u');
const YEAR = String.raw`(?:1[89]\d{2}|20\d{2})[a-z]?`;
// What closes a cited year: ")", ", p. 3", "; Next, 2021", or the end of the quote.
// Exported Docs escape parentheses ("2007\)").
const CITATION_CLOSE = String.raw`\s*\\?(?:[),;:]|$)`;

/** True when every occurrence of the name in its quote is a scholarly citation
 * author, e.g. "Prentky, Lee, Knight, and Cerce (1997)" or "(Sasson & Paul, 2014)".
 * Cited researchers are not SGA people, and their bare surnames would otherwise
 * resolve to unrelated members. A full name with a lone year is kept, since a
 * roster can write "Julia Lee (2027)". A possessive counts as the name:
 * "J. Cohen’s (1977) criteria". */
export function isCitationOnlyName(name: string, evidence: string): boolean {
    const pattern = new RegExp(String.raw`(?<![\p{L}'’-])${escapeRegExp(name.trim()).replace(/\s+/g, String.raw`\s+`)}(?:['’]s)?(?![\p{L}'’-])`, 'giu');
    const occurrences = [...evidence.matchAll(pattern)];
    if (!occurrences.length) return false;
    const surnameOnly = /^(?:[A-Z]\.\s*)*[\p{Lu}][\p{L}'’-]+$/u.test(name.trim());
    return occurrences.every(match => {
        const after = evidence.slice(match.index! + match[0].length);
        const tail = AUTHOR_TAIL.exec(after)![1];
        const before = evidence.slice(0, match.index!);
        // Preceded by another author in the same list: "Sasson and Paul", "Prentky, Lee".
        const listed = /(?:,|&|\band)\s*$/.test(before) && new RegExp(String.raw`${SURNAME}\s*(?:,|&|\band)\s*$`, 'u').test(before);
        const multiAuthor = listed || /(?:,|&|\band\b|et\s+al)/.test(tail);
        if (!surnameOnly && !multiAuthor && !/et\s+al/.test(tail)) return false;
        const rest = after.slice(tail.length);
        const insideParens = before.lastIndexOf('(') > before.lastIndexOf(')');
        // Narrative "Paul (2014)" or "Paul (2014, p. 3)", not "Bonsu (2012 Class Council Election)".
        if (new RegExp(String.raw`^\s*\\?\(\s*${YEAR}${CITATION_CLOSE}`, 'u').test(rest)) return true;
        // Parenthetical "(Paul, 2014)", "(Finley 2012)", "(Craig et al., in press)".
        return insideParens && new RegExp(String.raw`^\s*,?\s*(?:${YEAR}|n\.d\.|in\s+press)${CITATION_CLOSE}`, 'u').test(rest);
    });
}

// "Spring 2016)", "Election (2017)" and "November 2, 2018" are dates, not authors.
const NOT_AUTHOR = String.raw`(?!(?:Spring|Summer|Fall|Autumn|Winter|January|February|March|April|May|June|July|August|September|October|November|December|Class|Session|Election|Senate|Meeting)\b)`;
const AUTHOR = String.raw`${NOT_AUTHOR}[\p{Lu}][\p{L}'’-]+`;
const MORE_AUTHORS = String.raw`(?:,?\s+et\s+al\.?|(?:,\s*|\s+)(?:&|and)\s+${AUTHOR}|,\s*${AUTHOR})`;
// "(Sasson & Paul, 2014)", "(Bringing in the Bystander; Banyard, Moynihan, & Plante, 2007"
const PARENTHETICAL = String.raw`\(\s*(?:[^()]{0,120}?;\s*)?${AUTHOR}${MORE_AUTHORS}*,\s*${YEAR}\b`;
// "Sasson and Paul (2014)", "Campbell et al. (2020)": several authors, so not "Election (2017)".
const NARRATIVE = String.raw`\b${AUTHOR}${MORE_AUTHORS}+\s+\\?\(\s*${YEAR}\s*\\?[),]`;
const CITATION = new RegExp(String.raw`${PARENTHETICAL}|${NARRATIVE}`, 'gu');

/** Distinct author-year citations in the text. */
export function citationCount(content: string): number {
    return new Set([...content.matchAll(CITATION)].map(match => match[0].replace(/\s+/g, ' '))).size;
}

/** A literature review or research writeup: at least 15 distinct scholarly
 * citations. Its one-word names are cited authors or study subjects ("a
 * mistake on Natalie's part"), not SGA members, so they are not linked by a
 * short name. */
export function isScholarlyText(content: string): boolean {
    return citationCount(content) >= 15;
}
