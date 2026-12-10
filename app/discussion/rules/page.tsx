import type { Metadata } from "next";
import Link from "next/link";

import { ALLOWED_EMAIL_DOMAINS, SESSION_HOURS } from "@/config/forum";
import { pageMetadata } from "@/lib/seo";

import DiscussionHeader from "../DiscussionHeader";
import styles from "../discussion.module.css";

export const metadata: Metadata = pageMetadata({
    title: "How the discussion works",
    description:
        "The rules of the SGA discussion forum: posts are anonymous unless an " +
        "officeholder chooses otherwise, posting needs a university address that is " +
        "hashed and dropped, submissions are screened for malice and flooding, " +
        "posts are permanent, and every moderation action is logged in public.",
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
                <h2>Anonymous</h2>
                <p>
                    Only if a person holds office will their name be displayed. 
                    Otherwise, nothing server-side is known about the poster.
                </p>
            </section>

            <section className={styles.rule}>
                <h2>University addresses only</h2>
                <p>
                    Posting requires a valid address (
                    {ALLOWED_EMAIL_DOMAINS.join(", ")}), which is sent a
                    one-time code. The address is checked against a one-way hash
                    and then dropped; what is stored is a session saying
                    somebody with a university address signed in, with no record of which
                    address did. Sessions last {SESSION_HOURS} hours and can be
                    ended at any time from the{" "}
                    <Link className={styles.inlineLink} href="/auth">
                        sign-in page
                    </Link>
                    .
                </p>
            </section>

            <section className={styles.rule}>
                <h2>Screening</h2>
                <p>
                    Submissions are screened by an AI model, which is sent their text,
                    for malice (harassment, doxxing, etc.) and automated flooding. Anger,
                    rudeness, and contempt for the SGA are not on that list and
                    are not screened for.
                </p>
                <p>
                    A flagged post is held back rather than published, so spam
                    does not land in front of everyone before anyone has looked
                    at it. The hold is announced the moment it happens: the{" "}
                    <Link className={styles.inlineLink} href="/discussion/moderation">
                        moderation log
                    </Link>{" "}
                    names what is being held, on what grounds, and how long it
                    has been waiting, and the text itself is readable there. A
                    moderator then either publishes it or upholds the hold under
                    their own name.
                </p>
                <p className={styles.muted}>
                    If the screening cannot run at all, submissions go up
                    unscreened.
                </p>
            </section>

            <section className={styles.rule}>
                <h2>Posts are permanent</h2>
                <p>
                    They may only be delisted by a moderator,
                        relocating it to logs. 
                </p>
            </section>

            <section className={styles.rule}>
                <h2>Moderation happens in public</h2>
                <p>
                    Every moderation action is logged and visible: what was
                    hidden, when, by whom, and on what grounds.
                </p>
                <p>
                    Moderators act under their own names; the{" "}
                    <Link className={styles.inlineLink} href="/discussion/moderation">
                        log
                    </Link>{" "}
                    is public.
                </p>
            </section>

            </div>
            <Link className={styles.backLink} href="/discussion" prefetch={false}>← Back to the discussion</Link>
          </div>
        </main>
    );
}
