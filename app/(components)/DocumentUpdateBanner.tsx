"use client";
import { useEffect, useState } from "react";
import styles from "./DocumentUpdateBanner.module.css";

// Past the page's own database work. The pooled session stays open for its
// idle window after the response, and a reader who only pauses on the way to
// the next document should not start a Drive check.
const SOURCE_CHECK_DELAY_MS = 8_000;

// Input a person makes and a page cannot fake for itself. Scrolling is left
// out: a script can scroll, and the event it fires is still marked trusted.
const HUMAN_EVENTS = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"] as const;

/**
 * Each check reads Drive and the database, and crawlers that run scripts
 * would otherwise start one on every page they load. So the check waits for
 * both the delay and a sign of a person: real input while the tab is in view,
 * from a browser that is not under automation.
 */
function afterHumanVisit(start: () => void): () => void {
    if (navigator.webdriver) return () => {};
    let waited = false;
    let interacted = false;
    let started = false;
    const maybeStart = () => {
        if (started || !waited || !interacted) return;
        started = true;
        start();
    };
    const onInput = (event: Event) => {
        if (!event.isTrusted || document.visibilityState !== "visible") return;
        interacted = true;
        for (const name of HUMAN_EVENTS) window.removeEventListener(name, onInput);
        maybeStart();
    };
    for (const name of HUMAN_EVENTS) window.addEventListener(name, onInput, { passive: true });
    const timer = window.setTimeout(() => { waited = true; maybeStart(); }, SOURCE_CHECK_DELAY_MS);
    return () => {
        window.clearTimeout(timer);
        for (const name of HUMAN_EVENTS) window.removeEventListener(name, onInput);
    };
}

/** The site header's height, so the notice pins just below it at any width. */
function useHeaderOffset(active: boolean): number {
    const [offset, setOffset] = useState(0);
    useEffect(() => {
        if (!active) return;
        const header = document.querySelector<HTMLElement>("[data-site-header]");
        if (!header) return;
        // The header's height is fractional (104.2px, say), and the two sticky
        // boxes round it to device pixels apart, which can leave a hairline of
        // page showing between them. Tucking the notice a pixel under the
        // header's bottom edge, which is drawn above it, closes that at any
        // width or zoom.
        const measure = () => setOffset(Math.max(0, Math.floor(header.getBoundingClientRect().height) - 1));
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(header);
        return () => observer.disconnect();
    }, [active]);
    return offset;
}

export default function DocumentUpdateBanner({ documentId, latestVersionId }: {
    documentId: string;
    latestVersionId: string;
}) {
    const [updated, setUpdated] = useState(false);
    const top = useHeaderOffset(updated);
    useEffect(() => {
        let active = true;
        const stop = afterHumanVisit(() => {
            void fetch(`/api/documents/${encodeURIComponent(documentId)}/refresh`, {
                method: "POST", cache: "no-store",
            }).then(async response => {
                if (!response.ok) return;
                const result = await response.json();
                if (active && typeof result.latestVersionId === "string") {
                    setUpdated(result.latestVersionId !== latestVersionId);
                }
            }).catch(() => {
                // Source outages must not interrupt reading the archived copy.
            });
        });
        return () => {
            active = false;
            stop();
        };
    }, [documentId, latestVersionId]);

    function reload() {
        const url = new URL(window.location.href);
        // Otherwise a dated or explicitly selected old version would stay old.
        url.searchParams.set("version", "latest");
        window.location.assign(url.href);
    }

    return updated ? (
        <div className={styles.banner} role="status" style={{ top }}>
            This document has been updated.{" "}
            <button type="button" onClick={reload}>
                Reload
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 7v5h-5M20 12a8 8 0 1 0-2.3 5.7M20 12a8 8 0 0 0-2.3-5.7" />
                </svg>
            </button>
        </div>
    ) : null;
}
