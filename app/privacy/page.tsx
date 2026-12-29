import type { Metadata } from "next";
import Link from "next/link";

import DiscussionHeader from "@/app/discussion/DiscussionHeader";
import styles from "@/app/discussion/discussion.module.css";
import { pageMetadata } from "@/lib/seo";
import { CORRECTIONS_EMAIL, CORRECTIONS_MAILTO } from "@/lib/site-contact";

export const metadata: Metadata = pageMetadata({
    title: "Privacy",
    description:
        "What sgaarchives.org collects, keeps and sends to other providers: aggregate " +
        "metrics, abuse protection, forum sign-in, AI processing, and how to ask " +
        "for a correction or removal.",
    path: "/privacy",
});

/**
 * Everything the site collects, keeps or sends elsewhere, not only metrics.
 * When a feature starts storing or sending something new, it belongs here.
 */
export default function Privacy() {
    return <div className={styles.page}>
        <DiscussionHeader eyebrow="Site information" title="Privacy" compact>
            <p>What this site collects, what it keeps, and who else handles it. Last updated December 28, 2026.</p>
        </DiscussionHeader>
        <div className={styles.content}><div className={styles.rulesList}>
        <section className={styles.rule}>
            <h2>Who runs this site</h2>
            <p>sgaarchives.org is an independent, student-run site. It is not run, reviewed or endorsed by the Student Government Association or Johns Hopkins University, and neither is responsible for how it handles information. Questions about this page go to <a href={CORRECTIONS_MAILTO}>{CORRECTIONS_EMAIL}</a>.</p>
        </section>
        <section className={styles.rule}>
            <h2>Meeting files</h2>
            <p>The meeting reader opens files you choose on your device. It keeps edits in browser storage or, with your permission, writes to a selected file. A cloud-synced folder can send that file to its provider. Clear site data to remove local drafts. Exports include all three versions, including the raw transcript. Your edits do not update the public archive.</p>
            <p>Some public minutes include a reviewed meeting file from Drive. We serve those copies through the archive so your browser need not contact Drive to read them.</p>
        </section>
        <section className={styles.rule}>
            <h2>Reading the site</h2>
            <p>Everything is readable without an account. There are no advertising integrations, analytics cookies, fingerprinting, session replay or third-party analytics scripts.</p>
            <p>The site keeps aggregate counters to understand hosting costs and reliability: database operation counts, failures and processing time, in 15-minute totals kept for up to 90 days. To estimate daily reach, your browser remembers in local storage only the UTC date it was last counted and sends an empty request once a day. That date is never sent, and requests carrying Do Not Track or Global Privacy Control are left out of the count. These counters contain no IP addresses, visitor IDs, account details, document or discussion IDs, search terms, query strings, referrers or raw browser headers.</p>
        </section>
        <section className={styles.rule}>
            <h2>Abuse protection</h2>
            <p>To stop floods of sign-in attempts, posts and searches, the site counts requests per network. It stores only a one-way digest of the network address, computed using a secret and the UTC date, next to a count. Expired counts are removed during scheduled cleanup.</p>
        </section>
        <section className={styles.rule}>
            <h2>Signing in to the discussion forum</h2>
            <p>Posting needs a university email address. The site sends a six-digit code to it through its email provider and stores only one-way hashes of the address and the code. The code expires after 15 minutes. If a code bounces, the server notes the email domain and the time, not the address, for three days so the next code goes from its backup sending address. Signing in sets one cookie that keeps you signed in for six hours; it is not used for tracking.</p>
            <p>If the address is one the archive lists for an SGA officeholder, the session is linked to that person so they can choose to post under their office. Otherwise the session is not linked to anyone, and no record connects a post to the address that wrote it.</p>
        </section>
        <section className={styles.rule}>
            <h2>Posts and replies</h2>
            <p>Posts are anonymous unless an officeholder chooses to post under their office. Possible private identifiers can trigger local review. Otherwise, when screening is available, we send the full submission to the AI provider to screen for abuse, suggest a category and identify passages that may need redaction. Incomplete checks and flagged submissions await private review. We retain submissions, including removed content, private review notes and suggested redaction positions indefinitely for moderation and appeals.</p>
            <p>The public moderation log shows recent decisions, type and time. A moderator can approve a redacted copy of a held or removed submission for the log. The copy shows the rule category and remaining text. We store the approved copy and redaction positions until the copy is replaced, withdrawn or the original is restored. The original stays private during redacted publication. Restoring it makes the unredacted submission public in the discussion. Private reports go to the operators by email. See the <Link href="/discussion/rules">forum rules</Link>.</p>
        </section>
        <section className={styles.rule}>
            <h2>Archive search</h2>
            <p>Questions typed into the archive search are sent to the AI provider to write an answer. Each question is stored as typed, with a count of how often it was asked, so the same answer can be reused. Do not type personal information into the search.</p>
        </section>
        <section className={styles.rule}>
            <h2>AI processing</h2>
            <p>An AI provider, currently OpenAI, receives archived document text and news articles to write summaries, timelines and search answers, and receives forum posts and search questions as described above. It handles them under its terms for API customers. See <Link href="/terms#ai">how AI is used</Link>.</p>
        </section>
        <section className={styles.rule}>
            <h2>Archive processing</h2>
            <p>For transcription we have sent scans, handwriting, file titles, filenames and text extracted from images to OpenAI. These inputs may include personal information before redaction. New image transfers require local review. We retain originals, extracted text, model results, review records, version history and backups for verification without a fixed deletion date. Provider retention depends on account settings and terms.</p>
            <p>For corrections, safety concerns or removal requests, email <a href={CORRECTIONS_MAILTO}>{CORRECTIONS_EMAIL}</a> with a link. Avoid repeating sensitive details. Copies already saved by others or held by the original publisher may remain available.</p>
        </section>
        <section className={styles.rule}>
            <h2>People named in the archive</h2>
            <p>Selected records may be unlisted for one year from their respective dates. Direct links still work during that time.</p>
            <p>The archive reproduces SGA documents and articles about the SGA, so it names the people those records name, and we generally retain those names subject to safety and privacy review. Names are matched to people automatically and can be wrong; a wrong match is corrected when reported to <a href={CORRECTIONS_MAILTO}>{CORRECTIONS_EMAIL}</a>. We use automated filters and review to remove sensitive identifiers such as Social Security and account numbers, dates of birth, and private home addresses and phone numbers. Filters can miss details. Contact details on the Contact page are the published SGA addresses of officeholders. See <Link href="/terms#corrections">corrections and removal</Link>.</p>
        </section>
        <section className={styles.rule}>
            <h2>Other providers</h2>
            <p>The site&apos;s hosting and network providers (including Cloudflare), its database provider, the email provider that delivers sign-in codes and the AI provider handle data to run the site. They may keep their own request and security logs under their own policies. The protections described here apply to what this site stores, not those logs.</p>
        </section>
        </div></div>
    </div>;
}
