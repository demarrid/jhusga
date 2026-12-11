import Link from "next/link";

import { CORRECTIONS_EMAIL, CORRECTIONS_MAILTO } from "@/lib/site-contact";

import styles from "./AiNotice.module.css";

/**
 * Marks text an AI model wrote from the archive, so nobody reads it as the
 * SGA's words or as a checked account of what a named person did, and says
 * where to report a mistake in it.
 */
export default function AiNotice({ subject = "This text", compact = false }: {
    subject?: string;
    /** A one-line tag for tight spaces such as the home page carousel. */
    compact?: boolean;
}) {
    if (compact) {
        return (
            <Link className={styles.tag} href="/terms#ai" prefetch={false}>
                {subject} written by AI
            </Link>
        );
    }
    return (
        <p className={styles.notice}>
            {subject} was written by an AI model from the archived documents and may contain
            mistakes. Check the sources it cites before relying on it. To report an error, email{" "}
            <a href={CORRECTIONS_MAILTO}>{CORRECTIONS_EMAIL}</a>{" "}
            (<Link href="/terms#ai">how AI is used</Link>).
        </p>
    );
}
