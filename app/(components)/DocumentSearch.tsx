"use client";

import { useEffect, useRef, useState } from "react";

import Checkbox from "@/app/(components)/Checkbox";
import { useDocumentQuery } from "@/app/(components)/DocumentQuery";
import Select from "@/app/(components)/Select";
import { contributorRoleLabel } from "@/lib/contributors";
import { joinFilterValues } from "@/lib/document-filters";
import { documentKindLabel } from "@/lib/kinds";

import styles from "./DocumentSearch.module.css";

/** How long typing pauses before the listing is asked to catch up. */
const TYPING_SETTLE_MS = 250;

/**
 * The filters above the document listing.
 *
 * Still a plain GET form, so every result set stays a linkable URL and the
 * page keeps working with JavaScript off -- the Search button below is the
 * fallback for that case. With JavaScript, changing a filter applies it
 * immediately: choosing a person and then having to press Search reads as a
 * bug, and the listing is cheap enough to re-fetch on each keystroke once
 * typing has settled.
 */
export default function DocumentSearch({
    query,
    kind,
    person,
    role,
    office,
    archive,
    kinds,
    people,
    roles,
    offices,
}: {
    query?: string;
    kind: string[];
    person: string[];
    role: string[];
    office: string[];
    archive: boolean;
    kinds: { kind: string; count: number }[];
    people: { id: string; name: string; count: number }[];
    roles: { role: string; count: number }[];
    offices: { id: string; name: string; count: number }[];
}) {
    // Applied to the live URL rather than rebuilt from props, so unrelated
    // params such as `lineage` and `sort` survive. See DocumentQuery.
    const { pending, apply } = useDocumentQuery();
    const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const queryInput = useRef<HTMLInputElement>(null);

    useEffect(() => {
        return () => {
            if (typingTimer.current) clearTimeout(typingTimer.current);
        };
    }, []);

    // The form outlives a navigation: a name chip or the header's Documents
    // link changes the URL without remounting it, and an uncontrolled box
    // would keep showing a search that no longer filters anything. So the
    // box takes the URL's query whenever that changes, unless the reader is
    // typing in it, where the URL is catching up with the box, not the reverse.
    useEffect(() => {
        const input = queryInput.current;
        if (!input || input === document.activeElement) return;
        if (typingTimer.current) clearTimeout(typingTimer.current);
        input.value = query ?? "";
    }, [query]);

    // Ticks at once when clicked, and follows the URL when a link changes it.
    const [archiveChecked, setArchiveChecked] = useState(archive);
    const [urlArchive, setUrlArchive] = useState(archive);
    if (archive !== urlArchive) {
        setUrlArchive(archive);
        setArchiveChecked(archive);
    }

    function applyQuery(value: string) {
        if (typingTimer.current) clearTimeout(typingTimer.current);
        typingTimer.current = setTimeout(() => apply({ q: value }), TYPING_SETTLE_MS);
    }

    return (
        <form
            className={styles.form}
            autoComplete="off"
            // Enter should apply what has been typed now rather than waiting
            // out the timer, but without the full page load a GET would do.
            onSubmit={(event) => {
                event.preventDefault();
                if (typingTimer.current) clearTimeout(typingTimer.current);
                const value = new FormData(event.currentTarget).get("q");
                apply({ q: typeof value === "string" ? value : "" });
            }}
        >
            <div className={styles.queryRow}>
                <span className={styles.queryCaption}>Search documents and people</span>
                <label className={styles.queryControl}>
                    <span className={styles.hiddenLabel}>Search documents and people</span>
                    <input
                        ref={queryInput}
                        type="text"
                        name="q"
                        defaultValue={query}
                        placeholder='Keywords, "exact phrase", OR, +required, -excluded'
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        onChange={(event) => applyQuery(event.target.value)}
                    />
                    <button
                        type="button"
                        className={styles.clearQuery}
                        aria-label="Clear document search"
                        onClick={() => {
                            if (typingTimer.current) clearTimeout(typingTimer.current);
                            if (queryInput.current) {
                                queryInput.current.value = "";
                                queryInput.current.focus();
                            }
                            apply({ q: "" });
                        }}
                    >
                        <span aria-hidden="true">×</span>
                    </button>
                </label>

                <div className={styles.archiveToggle}>
                    <Checkbox
                        name="archive"
                        value="1"
                        checked={archiveChecked}
                        onChange={(checked) => {
                            setArchiveChecked(checked);
                            apply({ archive: checked ? "1" : "" });
                        }}
                    >
                        Include past sessions
                    </Checkbox>
                </div>
            </div>

            <div className={styles.filterRow}>
                <div className={styles.filterField}>
                    <span>Type</span>
                    <Select
                        name="kind"
                        multiple
                        value={kind}
                        ariaLabel="Filter by document type"
                        onChange={(values) => apply({ kind: joinFilterValues(values) })}
                        options={[
                            { value: "", label: "All types" },
                            ...kinds.map((option) => ({
                                value: option.kind,
                                label: `${documentKindLabel(option.kind)} (${option.count})`,
                            })),
                        ]}
                    />
                </div>

                <div className={styles.filterField}>
                    <span>Person</span>
                    <Select
                        name="person"
                        multiple
                        value={person}
                        ariaLabel="Filter by person"
                        onChange={(values) => apply({ person: joinFilterValues(values) })}
                        options={[
                            { value: "", label: "Anyone" },
                            ...people.map((option) => ({
                                value: option.id,
                                label: `${option.name} (${option.count})`,
                            })),
                        ]}
                    />
                </div>

                <div className={styles.filterField}>
                    <span>Capacity</span>
                    <Select
                        name="role"
                        multiple
                        value={role}
                        ariaLabel="Filter by capacity"
                        onChange={(values) => apply({ role: joinFilterValues(values) })}
                        options={[
                            { value: "", label: "Any capacity" },
                            ...roles.map((option) => ({
                                value: option.role,
                                label: `${contributorRoleLabel(option.role)} (${option.count})`,
                            })),
                        ]}
                    />
                </div>

                {offices.length > 0 && (
                    <div className={styles.filterField}>
                        <span>Office</span>
                        <Select
                            name="office"
                            multiple
                            value={office}
                            ariaLabel="Filter by office"
                            onChange={(values) => apply({ office: joinFilterValues(values) })}
                            options={[
                                { value: "", label: "Any office" },
                                ...offices.map((option) => ({
                                    value: option.id,
                                    label: `${option.name} (${option.count})`,
                                })),
                            ]}
                        />
                    </div>
                )}
            </div>

            <noscript>
                <button type="submit" className={styles.fallbackButton}>
                    Search
                </button>
            </noscript>

            <span
                aria-live="polite"
                className={`${styles.status} ${pending ? "" : styles.hidden}`}
            >
                Filtering…
            </span>
        </form>
    );
}
