import type { Metadata } from "next";
import Link from "next/link";

import { getViewer } from "@/server/auth";
import { getHeldQueue, getModerationLog } from "@/server/forum";
import AiNotice from "@/app/(components)/AiNotice";
import ModerationControls from "@/app/(components)/ModerationControls";
import { formatDateShort, formatDateTime } from "@/lib/dates";
import { pageMetadata } from "@/lib/seo";

import RedactionEditor from "./RedactionEditor";
import DiscussionHeader from "../DiscussionHeader";
import styles from "../discussion.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata({
    title: "Moderation log",
    description: "Recent moderation decisions and approved redacted copies.",
    path: "/discussion/moderation",
    noIndex: true,
});

export default async function ModerationLog() {
    const [viewer, entries, held] = await Promise.all([
        getViewer(),
        getModerationLog(),
        getHeldQueue(),
    ]);

    const moderating = viewer?.role === "moderator";

    return (
        <main className={styles.page}>
          <DiscussionHeader eyebrow="Public record" title="Moderation log" compact />
          <div className={`${styles.content} ${styles.moderationContent}`}>
            {moderating && <section className={styles.recordSection}>
                <h2 className={styles.recordHeading}>Private review</h2>
                {!held.length && <p>No submissions awaiting review or removed.</p>}
                {held.map((item) => (
                    <div key={item.targetType + item.id + item.version}>
                        <details className={styles.heldItem}>
                            <summary>
                                {item.hiddenBy === "screen" ? "Pending" : item.active ? "Redacted copy approved" : "Removed"} · {item.title}
                                <span className={styles.muted}>
                                    {" — "}
                                    {formatDateShort(item.createdAt)}
                                </span>
                            </summary>
                            {item.reason && <p>
                                {item.aiReason ? <AiNotice compact subject="Screening reason" /> : <strong>Private reason</strong>}
                                {" · "}{item.reason}
                            </p>}
                            <RedactionEditor item={item} />
                        </details>

                        <ModerationControls
                            targetType={item.targetType}
                            targetId={item.id}
                            hidden
                            version={item.version}
                            hiddenBy={item.hiddenBy}
                        />
                    </div>
                ))}
            </section>}

            <section className={styles.recordSection}>
            <h2 className={styles.recordHeading}>Recent decisions</h2>
            <p>Moderators may publish a redacted copy here after review. The original stays
                private unless a moderator restores it. Titles, bylines and review notes are omitted.</p>

            {entries.length === 0 ? (
                <p className={styles.muted}>
                    Nothing has been moderated. This page will fill itself in if
                    that changes.
                </p>
            ) : (
                <ul className={styles.recordList}>
                    {entries.map((entry, index) => (
                        <li key={index}>
                            <span>{describe(entry.action)} {entry.targetType}</span>
                            <span className={styles.muted}> · {formatDateTime(entry.createdAt)}</span>
                            {entry.copy && <div>
                                <strong>{entry.copy.category}</strong>
                                <p className={styles.redactedText}>{entry.copy.text}</p>
                            </div>}
                        </li>
                    ))}
                </ul>
            )}
            </section>
            <Link className={styles.backLink} href="/discussion" prefetch={false}>← Back to the discussion</Link>
          </div>
        </main>
    );
}

function describe(action: string): string {
    switch (action) {
        case "withhold":
            return "Held for review ·";
        case "redact":
            return "Approved a redacted copy of a";
        case "withdraw":
            return "Withdrew the redacted copy of a";
        case "hide":
            return "Hid";
        case "uphold":
            return "Upheld the hold on";
        case "restore":
            return "Published";
        case "lock":
            return "Locked replies on";
        case "unlock":
            return "Unlocked replies on";
        default:
            return "Reviewed";
    }
}
