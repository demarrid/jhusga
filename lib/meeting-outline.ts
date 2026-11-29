import type { DocumentSection } from "@/lib/outline";
import type { AgendaMatch } from "@/lib/agenda-mapping";
import type { RelatedDocument, UnresolvedLink } from "@/server/documents";
import { documentPath } from "@/lib/document-path";

/** Keep the agenda's ancestry while locating each branch in the minutes. */
export function meetingOutline(sections: DocumentSection[], matches: AgendaMatch[], documents: RelatedDocument[], unresolved: UnresolvedLink[] = [], agenda?: { id: string; slug?: string | null; sections: DocumentSection[] }): DocumentSection[] {
    const result = structuredClone(sections);
    const used = new Set<string>();
    const usedUrls = new Set<string>();
    const position = (section: DocumentSection): number => Number(/^section-(\d+)$/.exec(section.id)?.[1] ?? Infinity);
    const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const place = (rows: DocumentSection[], match: AgendaMatch, links: { title: string; href: string }[]): DocumentSection => {
        const authored = rows.filter(row => Number.isFinite(position(row)));
        const parent = authored.find((row, index) => position(row) <= match.startOffset && match.startOffset < (authored[index + 1] ? position(authored[index + 1]) : Infinity));
        if (parent && normalize(parent.title) === normalize(match.title)) {
            parent.href = match.minutesHref;
            parent.documentLinks = [...(parent.documentLinks ?? []), ...links];
            return parent;
        }
        if (parent) return place(parent.children, match, links);
        const added = { id: `agenda-${match.agendaId}-${match.sectionId}-${match.startOffset}`, title: match.title,
            href: match.minutesHref, documentLinks: links, children: [] };
        rows.push(added);
        const offset = (row: DocumentSection) => row.id.startsWith("agenda-") ? Number(row.id.split("-").at(-1)) : position(row);
        rows.sort((a, b) => offset(a) - offset(b));
        return added;
    };
    // Authored link positions are stronger evidence than title similarity or AI mapping.
    const attachAt = (offset: number | undefined, link: { title: string; href: string }): boolean => {
        if (offset === undefined) return false;
        const descend = (rows: DocumentSection[]): DocumentSection | undefined => {
            const preceding = rows.filter(row => position(row) <= offset).sort((a, b) => position(b) - position(a));
            const parent = preceding[0];
            return parent ? descend(parent.children) ?? parent : undefined;
        };
        const section = descend(result);
        if (!section) return false;
        section.documentLinks = [...new Map([...(section.documentLinks ?? []), link].map(item => [item.href, item])).values()];
        return true;
    };
    for (const document of documents) {
        if (attachAt(document.sourceOffset, { title: document.anchorText || document.title, href: documentPath(document) })) used.add(document.id);
    }
    for (const link of unresolved) {
        if (attachAt(link.sourceOffset, { title: link.text || "Document", href: link.url })) usedUrls.add(link.url);
    }
    const branches = new Map<string, DocumentSection>();
    for (const match of [...matches].sort((a, b) => a.startOffset - b.startOffset)) {
        const links = documents.filter(document => !used.has(document.id) && match.linkedDocumentIds?.includes(document.id)).map(document => {
            used.add(document.id);
            return { title: document.anchorText || document.title, href: documentPath(document) };
        });
        links.push(...unresolved.filter(link => !usedUrls.has(link.url) && match.linkedUrls?.includes(link.url)).map(link => {
            usedUrls.add(link.url);
            return { title: link.text || "Document", href: link.url };
        }));
        let siblings = result;
        for (const ancestor of match.ancestors ?? []) {
            const key = `${match.agendaId}:${ancestor.id}`;
            let branch = branches.get(key);
            if (!branch) {
                branch = place(siblings, { ...match, sectionId: ancestor.id, title: ancestor.title }, []);
                branches.set(key, branch);
            }
            siblings = branch.children;
        }
        const key = `${match.agendaId}:${match.sectionId}`;
        const existing = branches.get(key);
        if (existing) {
            existing.documentLinks = [...new Map([...(existing.documentLinks ?? []), ...links].map(link => [link.href, link])).values()];
        } else {
            branches.set(key, place(siblings, match, links));
        }
    }
    // A uniquely named authored section can hold its document link even when
    // there is no generated agenda-to-minutes passage match.
    const flatten = (rows: DocumentSection[]): DocumentSection[] => rows.flatMap(row => [row, ...flatten(row.children)]);
    const candidates = flatten(result).filter(row => !row.group);
    const attach = (titles: string[], link: { title: string; href: string }) => {
        const names = new Set(titles.filter(Boolean).map(normalize));
        const matching = candidates.filter(row => names.has(normalize(row.title)) ||
            names.has(normalize(row.title.replace(/^[a-z][.)]\s+/i, "").split(/\s[-–—]\s/)[0])));
        if (matching.length !== 1) return false;
        const section = matching[0];
        section.documentLinks = [...new Map([...(section.documentLinks ?? []), link].map(item => [item.href, item])).values()];
        return true;
    };
    for (const document of documents) {
        if (!used.has(document.id) && attach([document.anchorText ?? "", document.title],
            { title: document.anchorText || document.title, href: documentPath(document) })) used.add(document.id);
    }
    for (const link of unresolved) {
        if (!usedUrls.has(link.url) && attach([link.text], { title: link.text || "Document", href: link.url })) usedUrls.add(link.url);
    }
    // Retain links with no unambiguous section rather than guessing a location.
    const remaining = [
        ...documents.filter(document => !used.has(document.id)).map(document => ({ title: document.anchorText || document.title, href: documentPath(document) })),
        ...unresolved.filter(link => !usedUrls.has(link.url)).map(link => ({ title: link.text || "Document", href: link.url })),
    ];
    const withRemaining = (rows: DocumentSection[], stray: { title: string; href: string }[] = []): DocumentSection[] => {
        const placed = new Set(flatten(rows).flatMap(row => (row.documentLinks ?? []).map(link => link.href)));
        const links = [...new Map([...remaining, ...stray].filter(link => !placed.has(link.href)).map(link => [link.href, link])).values()];
        return links.length ? [...rows, { id: "linked-documents", title: "Documents", group: true, documentLinks: links, children: [] }] : rows;
    };
    if (!agenda) return withRemaining(result);
    const mergeLinks = (...lists: ({ title: string; href: string }[] | undefined)[]) =>
        [...new Map(lists.flatMap(list => list ?? []).map(link => [link.href, link])).values()];
    // Minutes write their own headings for the agenda's items -- "Senator
    // Reports" for "Senator Reports Initiatives Updates", "Meeting called to
    // order" for "Call to Order & Roll Call". Pair the two only where each is
    // the other's one best match, so a heading is never claimed by two items.
    const paired = titlePairs(flatten(agenda.sections).filter(row => !branches.has(agenda.id + ":" + row.id)),
        candidates.filter(row => ![...branches.values()].includes(row)));
    // Every entry of the outline is a place in these minutes. An agenda item
    // the minutes never reach is not a link to the agenda: it is a caption
    // over the items under it that were found, or, with none, it hands its
    // authored document links to the item above it.
    const consumed = new Set<DocumentSection>();
    // Captions with scheduled items still unfound after the last found one:
    // minutes-only sections that follow may be those items.
    const open = new Set<string>();
    type Links = { title: string; href: string }[];
    const complete = (rows: DocumentSection[], top: boolean): { rows: DocumentSection[]; stray: Links; found: boolean[] } => {
        const stray: Links = [];
        const found: boolean[] = [];
        const placed = rows.flatMap((item): DocumentSection[] => {
            const existing = branches.get(agenda.id + ":" + item.id) ?? paired.get(item.id);
            const matched = existing && !consumed.has(existing) ? existing : undefined;
            if (matched) consumed.add(matched);
            const inner = complete(item.children, false);
            const documentLinks = mergeLinks(item.documentLinks, matched?.documentLinks, inner.stray);
            found.push(!!matched || inner.rows.length > 0);
            // The minutes' own sections under it are placed again below.
            if (matched) {
                return [{ ...item, ...matched, documentLinks, id: matched.id, href: matched.href ?? "#" + matched.id, children: inner.rows }];
            }
            if (!inner.rows.length && !(top && documentLinks.length)) {
                stray.push(...documentLinks);
                return [];
            }
            const id = "agenda-source-" + agenda.id + "-" + item.id;
            const last = inner.found.lastIndexOf(true);
            if (inner.found.slice(last + 1).includes(false)) open.add(id);
            return [{ id, title: item.title, group: true as const, documentLinks, children: inner.rows }];
        });
        return { rows: placed, stray, found };
    };
    const completed = complete(agenda.sections, true);
    const unconsumed = (rows: DocumentSection[]): DocumentSection[] => rows
        .filter(row => !consumed.has(row))
        .map(row => ({ ...row, children: unconsumed(row.children) }));
    const inside = new Map<string, Set<string>>();
    const record = (row: DocumentSection): string[] => {
        const ids = row.children.flatMap(child => [child.id, ...record(child)]);
        inside.set(row.id, new Set(ids));
        return ids;
    };
    result.forEach(record);
    // Reused nodes appear only under their agenda parent. Every other
    // section of the minutes is placed on its own, in document order: under
    // the authored heading that held it, or in the agenda item it continues.
    // Placed whole, a heading that opens the meeting would hold every later
    // section, agenda items and all.
    const known = new Map(flatten(result).map(row => [row.id, startOf(row)]));
    const outline = unconsumed(completed.rows);
    const pool = flatten(result).filter(row => !consumed.has(row)).map(row => ({ ...row, children: [] }))
        .sort((a, b) => known.get(a.id)! - known.get(b.id)!);
    for (const row of pool) insertByPosition(outline, row, { inside, open, known });
    return withRemaining(outline, completed.stray);
}

const STOP_WORDS = new Set(["a", "an", "and", "the", "of", "to", "for", "from", "with", "in", "on", "at", "by", "about"]);

/**
 * The ways a title may name its item: whole, before a dash (the sponsor
 * after it is who brought the bill), and after one (the time before it is
 * when, in "7:10 p.m. — Meeting called to order").
 */
function titleWords(title: string): string[][] {
    const stem = (word: string) => word.length > 4 && word.endsWith("ed") ? word.slice(0, -2)
        : word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
    const words = (text: string) => [...new Set(text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
        .split(" ").filter(word => word && !STOP_WORDS.has(word)).map(stem))];
    const dash = /\s[-–—]\s/.exec(title);
    return [title, ...(dash ? [title.slice(0, dash.index), title.slice(dash.index + dash[0].length)] : [])]
        .map(words).filter(list => list.length);
}

/** Agenda item id → minutes section, where each is the other's unique best title match. */
function titlePairs(items: DocumentSection[], sections: DocumentSection[]): Map<string, DocumentSection> {
    const compare = (a: string[], b: string[]): number => {
        if (!a.length || !b.length) return 0;
        const shared = a.filter(word => b.includes(word)).length;
        const exact = shared === a.length && shared === b.length;
        if (!exact && shared < 2) return 0;
        const ratio = shared / Math.min(a.length, b.length);
        return ratio >= 2 / 3 ? ratio + shared / 100 + (exact ? 1 : 0) : 0;
    };
    const score = (a: string[][], b: string[][]) => Math.max(0, ...a.flatMap(x => b.map(y => compare(x, y))));
    const itemWords = items.map(item => titleWords(item.title));
    const sectionWords = sections.map(section => titleWords(section.title));
    const scores = itemWords.map(a => sectionWords.map(b => score(a, b)));
    const uniqueBest = (values: number[]): number => {
        const best = Math.max(0, ...values);
        return best > 0 && values.filter(value => value === best).length === 1 ? values.indexOf(best) : -1;
    };
    const pairs = new Map<string, DocumentSection>();
    items.forEach((item, i) => {
        const j = uniqueBest(scores[i]);
        if (j >= 0 && uniqueBest(scores.map(row => row[j])) === i) pairs.set(item.id, sections[j]);
    });
    return pairs;
}

/** Where a row sits in the minutes: its own anchor, else its first found descendant. */
function startOf(row: DocumentSection, known?: Map<string, number>): number {
    const recorded = known?.get(row.id);
    if (recorded !== undefined) return recorded;
    if (!row.group) {
        const own = /^section-(\d+)$/.exec(row.id)?.[1] ?? /^agenda-.*-(\d+)$/.exec(row.id)?.[1] ?? /^#minutes-(\d+)$/.exec(row.href ?? "")?.[1];
        if (own !== undefined) return Number(own);
    }
    return Math.min(Infinity, ...row.children.map(child => startOf(child, known)));
}

function insertByPosition(rows: DocumentSection[], node: DocumentSection,
    context: { inside: Map<string, Set<string>>; open: Set<string>; known: Map<string, number> }): void {
    const start = (row: DocumentSection) => startOf(row, context.known);
    const at = start(node);
    if (!Number.isFinite(at)) {
        rows.push(node);
        return;
    }
    let host: DocumentSection | undefined;
    let index = -1;
    rows.forEach((row, i) => {
        const begins = start(row);
        if (begins > at) return;
        index = i;
        if (!host || begins > start(host)) host = row;
    });
    const enters = host && (host.group && host.id.startsWith("agenda-source-")
        ? context.open.has(host.id) || host.children.some(child => start(child) > at)
        : context.inside.get(host.id)?.has(node.id));
    if (host && enters) return insertByPosition(host.children, node, context);
    if (index < 0) {
        const next = rows.findIndex(row => Number.isFinite(start(row)));
        index = next < 0 ? rows.length : next;
    } else index += 1;
    rows.splice(index, 0, node);
}
