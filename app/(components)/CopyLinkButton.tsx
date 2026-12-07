"use client";

import { useEffect, useRef, useState } from "react";

// Drawn exactly like the sync button on the search page: same ring, same size.
import styles from "./SyncButton.module.css";

type Status = "idle" | "done" | "error";

/** How long the tick or the cross stays up before the button looks idle again. */
const RESULT_SHOWN_MS = 2_500;

const IDLE_LABEL = "Copy link to this document";

/**
 * The older way to copy, for a browser that withholds the Clipboard API (an
 * embedded view, a denied permission): select the text in a hidden field and
 * ask the document to copy it.
 */
function copyBySelection(text: string): boolean {
    const focused = document.activeElement as HTMLElement | null;
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    try {
        return document.execCommand("copy");
    } catch {
        return false;
    } finally {
        field.remove();
        focused?.focus();
    }
}

/**
 * Copies the page's plain address: the path the reader is on, without the
 * query. A search-return link, a version or a comparison is the reader's own
 * view, not the document; an alias such as /documents/bylaws is kept, since
 * that address is meant to be shared as "the one in force".
 */
export default function CopyLinkButton({ className }: { className?: string }) {
    const [status, setStatus] = useState<Status>("idle");
    const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => () => {
        if (resetTimer.current) clearTimeout(resetTimer.current);
    }, []);

    async function copy() {
        if (resetTimer.current) clearTimeout(resetTimer.current);
        const url = `${window.location.origin}${window.location.pathname}`;
        let copied = false;
        try {
            await navigator.clipboard.writeText(url);
            copied = true;
        } catch {
            copied = copyBySelection(url);
        }
        setStatus(copied ? "done" : "error");
        resetTimer.current = setTimeout(() => setStatus("idle"), RESULT_SHOWN_MS);
    }

    const message = status === "done" ? "Link copied"
        : status === "error" ? "The link could not be copied" : IDLE_LABEL;

    return (
        <span className={className ? `${styles.wrap} ${className}` : styles.wrap}>
            <button
                type="button"
                className={status === "idle" ? styles.button : `${styles.button} ${styles[status]}`}
                onClick={copy}
                aria-label={IDLE_LABEL}
                title={message}
            >
                <svg
                    className={styles.icon}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                >
                    {status === "done" ? (
                        <path d="M5 12.5l4.5 4.5L19 7.5" />
                    ) : (
                        <>
                            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                        </>
                    )}
                </svg>
            </button>
            <span role="status" className={styles.hiddenStatus}>
                {status === "idle" ? "" : message}
            </span>
        </span>
    );
}
