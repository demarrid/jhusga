"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { REDACTION_CATEGORIES, redactedCopy, type Span } from "@/lib/forum-redaction";
import { reviewCopy, type getHeldQueue } from "@/server/forum";
import styles from "../discussion.module.css";

type Item = Awaited<ReturnType<typeof getHeldQueue>>[number];

export default function RedactionEditor({ item }: { item: Item }) {
    const { id: targetId, targetType, version, body, required, active, suggestions } = item;
    const router = useRouter();
    const [category, setCategory] = useState(active?.category ?? "");
    const [ranges, setRanges] = useState<Span[]>(active?.spans ?? []);
    const [selection, setSelection] = useState<Span | null>(null);
    const [checked, setChecked] = useState(false);
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState("");
    const preview = redactedCopy(body, category, ranges, required);

    function change(next: Span[]) {
        setRanges(next);
        setChecked(false);
        setError("");
    }

    function submit(withdraw: boolean) {
        const target = { targetId, targetType, version };
        startTransition(async () => {
            setError("");
            try {
                const result = withdraw
                    ? await reviewCopy({ ...target, action: "withdraw" })
                    : checked && preview && await reviewCopy({
                        ...target, action: "redact", category, ranges, preview: preview.text,
                    });
                if (result && result.ok) router.refresh();
                else setError((result && result.error) || "Check the preview again.");
            } catch {
                setError("Could not confirm the change. Refresh and check the log.");
            }
        });
    }

    return (
        <fieldset disabled={pending} className={styles.redactionEditor}>
            <legend>{active ? "Edit redacted copy" : "Prepare a redacted copy"}</legend>
            {active && <div>
                <strong>Currently public · {active.category}</strong>
                <p className={styles.redactedText}>{active.text}</p>
                <button type="button" className={styles.dangerButton} onClick={() => submit(true)}>
                    Withdraw copy and keep original private
                </button>
            </div>}
            <p>Highlight text in the private original, then select “Redact selection”. Check for
                names and identifying context. Leave the entire submission private if needed.</p>
            <label>Public rule category
                <select className={styles.input} value={category}
                    onChange={e => { setCategory(e.target.value); setChecked(false); }}>
                    <option value="">Choose a category</option>
                    {REDACTION_CATEGORIES.map(c => <option key={c}>{c}</option>)}
                </select>
            </label>
            <textarea className={styles.textarea} aria-label="Private original" readOnly rows={6}
                value={body} spellCheck={false} onSelect={({ currentTarget: field }) => {
                    const { selectionStart: start, selectionEnd: end } = field;
                    setSelection(body.slice(start, end).trim() ? { start, end } : null);
                }} />
            {required.length > 0 && <p>Detected identifiers and links are masked automatically.</p>}
            <div className={styles.moderationActions}>
                <button className={styles.textButton} type="button" disabled={!selection}
                    onClick={() => selection && change([...ranges, selection])}>Redact selection</button>
                {suggestions.length > 0 && <button className={styles.textButton} type="button"
                    onClick={() => change([...ranges, ...suggestions])}>
                    Add AI suggestions ({suggestions.length})
                </button>}
                <button type="button" className={styles.textButton} disabled={!ranges.length}
                    onClick={() => change(ranges.slice(0, -1))}>Undo last</button>
                <button type="button" className={styles.textButton} disabled={!ranges.length}
                    onClick={() => change([])}>Clear selections</button>
            </div>
            <div aria-live="polite">
                <strong>Public log preview</strong>
                <p className={styles.redactedText}>{preview?.text ??
                    "Choose a category and redact part of the text. Leave something meaningful to read."}</p>
            </div>
            <label className={styles.checkboxLabel}>
                <input type="checkbox" disabled={!preview} checked={checked}
                    onChange={event => setChecked(event.target.checked)} /> I reviewed this exact copy.
                It protects those involved and fairly represents the submission.
            </label>
            <button className={styles.submitButton} type="button"
                disabled={!checked || !preview || preview.text === active?.text}
                onClick={() => submit(false)}>
                {active ? "Replace public copy" : "Publish redacted copy in log"}
            </button>
            {error && <p role="alert" className={styles.error}>{error}</p>}
        </fieldset>
    );
}
