import type { Metadata } from "next";
import Link from "next/link";

import { ALLOWED_EMAIL_DOMAINS, SESSION_HOURS } from "@/config/forum";
import { pageMetadata } from "@/lib/seo";

import DiscussionHeader from "../DiscussionHeader";
import styles from "../discussion.module.css";

export const metadata: Metadata = pageMetadata({
    title: "How the discussion works",
    description: "What readers can see, how submissions are reviewed and how to report abuse privately.",
    path: "/discussion/rules",
});

/**
 * How the forum works, written out in full.
 *
 * On its own page and linked from everywhere that asks somebody to post,
 * because the rules a forum runs by are most of whether it is worth posting
 * on, and a claim of anonymity that cannot be checked is worth nothing. What
 * follows describes what the code actually does; where it gives something up,
 * it says so.
 */
export default function Rules() {
    return (
        <main className={styles.page}>
          <DiscussionHeader eyebrow="Discussion rules" title="How the discussion works" compact>
            <p>Raise issues anonymously, with moderation decisions kept public.</p>
          </DiscussionHeader>

          <div className={styles.content}>
            <div className={styles.rulesList}>
            <section className={styles.rule}>
                <h2>Who can post</h2>
                <p>Verify a university email address ({ALLOWED_EMAIL_DOMAINS.join(", ")}) to post.
                    Sessions last {SESSION_HOURS} hours. Officeholders can choose to sign a post.
                    Anonymous posts carry no author link. Email delivery, session data, network limits
                    and provider logs still involve personal information. Read our{" "}
                    <Link href="/privacy">privacy notice</Link> before posting.</p>
            </section>
            <section className={styles.rule}>
                <h2>Criticism and safety</h2>
                <p>Disagreement and criticism of decisions or officials are welcome.
                    Do not threaten, target or harass others, retaliate, impersonate someone,
                    disclose private information or share material you have no right to publish.
                    Report abuse privately using the email link below. For imminent danger,
                    contact local emergency services immediately.</p>
            </section>
            <section className={styles.rule}>
                <h2>Screening and review</h2>
                <p>We check for private identifiers locally. Other submissions go to an AI provider for screening when available.
                    Flagged submissions and incomplete checks wait privately for a moderator.
                    Moderators can remove or restore material. Only moderators can read the withheld
                    originals and private review notes on the site.</p>
                <p>We retain posts and replies, including removed submissions, for review.
                    The <Link href="/discussion/moderation">public log</Link> lists recent
                    decisions by time and type. A moderator may approve a redacted copy for the log,
                    showing the rule category and remaining text without the title or byline.
                    AI can suggest passages to remove. If the remaining text would still put someone
                    at risk, the entire submission stays private. Use the private report link to
                    appeal a decision or request withdrawal of a copy.</p>
            </section>
            </div>
            <Link className={styles.backLink} href="/discussion" prefetch={false}>← Back to the discussion</Link>
          </div>
        </main>
    );
}
