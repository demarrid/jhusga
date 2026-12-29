"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { moderate } from "@/server/forum";
import styles from "@/app/discussion/discussion.module.css";

export default function ModerationControls({
    targetType,
    targetId,
    hidden,
    hiddenBy,
    version,
    locked,
}: {
    targetType: "post" | "reply";
    targetId: string;
    hidden: boolean;
    /** "" visible, "screen" awaiting review, "moderator" already decided. */
    hiddenBy: string;
    version?: string;
    /** Undefined for a reply, which cannot be locked on its own. */
    locked?: boolean;
}) {
    const router = useRouter();
    const [reason, setReason] = useState("");
    const [error, setError] = useState("");
    const [pending, startTransition] = useTransition();

    const awaitingReview = hidden && hiddenBy === "screen";

    function act(action: "hide" | "uphold" | "restore" | "lock" | "unlock") {
        if (action === "restore" && !window.confirm(
            "Publish the full unredacted original in the discussion? This also removes any redacted copy from the log."
        )) return;
        startTransition(async () => {
            setError("");
            const result = await moderate({ targetType, targetId, action, reason, version });
            if (!result.ok) {
                setError(result.error ?? "That did not work.");
                return;
            }
            setReason("");
            router.refresh();
        });
    }

    return (
        <div className={styles.moderationControls}>
            <p className={styles.muted}>
                Decisions are public. Keep private notes brief and omit identifying details.
            </p>

            <p className={styles.field}>
                <input
                    type="text"
                    value={reason}
                    placeholder="Private reason"
                    aria-label="Private moderation reason"
                    className={styles.input}
                    onChange={(event) => setReason(event.target.value)}
                />
            </p>

            <p className={styles.moderationActions}>
                {hidden ? (
                    <button
                        type="button"
                        disabled={pending}
                        className={styles.textButton}
                        onClick={() => act("restore")}
                    >
                        Publish unredacted original
                    </button>
                ) : (
                    <button
                        type="button"
                        disabled={pending || reason.trim().length < 4}
                        className={styles.dangerButton}
                        onClick={() => act("hide")}
                    >
                        Remove immediately
                    </button>
                )}


                {awaitingReview && (
                    <button
                        type="button"
                        disabled={pending || reason.trim().length < 4}
                        className={styles.dangerButton}
                        onClick={() => act("uphold")}
                    >
                        Keep fully private
                    </button>
                )}

                {locked !== undefined &&
                    (locked ? (
                        <button
                            type="button"
                            disabled={pending}
                            className={styles.textButton}
                            onClick={() => act("unlock")}
                        >
                            Unlock replies
                        </button>
                    ) : (
                        <button
                            type="button"
                            disabled={pending || reason.trim().length < 4}
                            className={styles.dangerButton}
                            onClick={() => act("lock")}
                        >
                            Lock replies
                        </button>
                    ))}
            </p>

            <div aria-live="polite">{error && <p className={styles.error}>{error}</p>}</div>
        </div>
    );
}
