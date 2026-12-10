import { DOCUMENT_ALIASES } from "./document-path";

/**
 * What every document page shows, reduced to hashes, so that the end of a sync
 * run can expire the pages that changed rather than all of them.
 *
 * Expiring every page after each run made each crawler visit that followed a
 * fresh render from the database: ~22 queries a page, ~3,600 pages, after a
 * run that had typically changed five. lib/document-fingerprints.ts reads the
 * hashes; this module only compares them, so it needs no database.
 */
export type DocumentFingerprints = {
    /** Bumped whenever what is hashed changes; a mismatch expires everything. */
    version: number;
    /** Document id -> hash of what its page renders. */
    documents: Record<string, string>;
    /** Lowercased URL segment (id or slug) -> hash of the address it resolves to. */
    addresses: Record<string, string>;
    /** Hash of the rows the standing aliases (/bylaws, /constitution, /rules) choose among. */
    aliases: string;
    /** Hash of the ids of the bills and resolutions that passed. */
    passed: string;
};

export type DocumentPageChanges = {
    /** Expire every document page: nothing to compare against, or too much changed. */
    all: boolean;
    documents: string[];
    addresses: string[];
    passed: boolean;
};

/** Past this many tags, one expiry of every page is cheaper than a tag each. */
export const MAX_TARGETED_EXPIRIES = 500;

function changedKeys(before: Record<string, string>, after: Record<string, string>): string[] {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    return [...keys].filter((key) => before[key] !== after[key]).sort();
}

export function documentPageChanges(
    previous: DocumentFingerprints | null,
    next: DocumentFingerprints,
): DocumentPageChanges {
    if (!previous || previous.version !== next.version) {
        return { all: true, documents: [], addresses: [], passed: true };
    }
    const documents = changedKeys(previous.documents, next.documents);
    const addresses = changedKeys(previous.addresses, next.addresses);
    if (previous.aliases !== next.aliases) {
        for (const alias of DOCUMENT_ALIASES) if (!addresses.includes(alias)) addresses.push(alias);
    }
    const passed = previous.passed !== next.passed;
    if (documents.length + addresses.length > MAX_TARGETED_EXPIRIES) {
        return { all: true, documents: [], addresses: [], passed: true };
    }
    return { all: false, documents, addresses, passed };
}
