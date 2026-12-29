import type { Metadata } from "next";
import Link from "next/link";

import DiscussionHeader from "@/app/discussion/DiscussionHeader";
import styles from "@/app/discussion/discussion.module.css";
import { pageMetadata } from "@/lib/seo";
import { CORRECTIONS_EMAIL, CORRECTIONS_MAILTO, OFFICIAL_SGA_URL } from "@/lib/site-contact";

export const metadata: Metadata = pageMetadata({
    title: "Terms, corrections and removal",
    description:
        "sgaarchives.org is an independent, unofficial archive of the Student Government " +
        "Association. How to use it, what its AI-written text is, " +
        "and how to ask for a correction, a removal or a copyright review.",
    path: "/terms",
});

/**
 * The site's terms, and the one place that says how to get something fixed
 * or taken down. Linked from the footer, the privacy page and every AI notice.
 */
export default function Terms() {
    return <div className={styles.page}>
        <DiscussionHeader eyebrow="Site information" title="Terms, corrections and removal" compact>
            <p>How the site works, what it is not, and how to get something fixed. Last updated December 28, 2026.</p>
        </DiscussionHeader>
        <div className={styles.content}><div className={styles.rulesList}>
        <section className={styles.rule} id="unofficial">
            <h2>An independent, unofficial site</h2>
            <p>sgaarchives.org is an independent student publication. It is not run, reviewed, approved or endorsed by the Student Government Association or Johns Hopkins University, and it does not express the policies, positions or opinions of either. Its operators are solely responsible for its form and content. The SGA&apos;s official site is at <a href={OFFICIAL_SGA_URL} target="_blank" rel="noopener noreferrer">jhu.campusgroups.com/sga</a>.</p>
            <p>The names of the SGA and the University appear here only to say whose public records the archive holds. Seals or logos appear only where they are part of an archived document.</p>
        </section>
        <section className={styles.rule} id="archive">
            <h2>The archive</h2>
            <p>Documents are reproduced as the SGA shared them publicly, with their versions. They can be incomplete, out of date or superseded, and a copy here is not an official record. For anything that matters, check with the SGA. Articles from student newspapers are reporting about the SGA, not records of it, and are summarized with a link to the original rather than reproduced.</p>
        </section>
        <section className={styles.rule} id="ai">
            <h2>AI-written text</h2>
            <p>Document summaries, history timelines, sections of the About page and archive search answers are written by an AI model from the archived text, and each says so. They cite the passages they rely on, and they can still be wrong: a summary can misstate what a document says, and a name can be matched to the wrong person. They are not statements by the SGA, the University or anyone named in them.</p>
        </section>
        <section className={styles.rule} id="forum">
            <h2>The discussion forum</h2>
            <p>Posting needs a university email address and is covered by the <Link href="/discussion/rules">forum rules</Link>. Do not post threats, harassment, intimidation, discrimination, other people&apos;s private information, anything that pretends to come from someone you are not, or anything you do not have the right to share. Students and staff remain bound by their university&apos;s own conduct policies when they post here.</p>
            <p>You are responsible for what you post, and you let the site display it permanently. Moderators can remove or restore posts. The public log lists recent decisions and may include a moderator-approved redacted copy of a held or removed submission with its rule category. Private review notes stay confidential.</p>
        </section>
        <section className={styles.rule} id="corrections">
            <h2>Corrections and removal</h2>
            <p>The archive exists to keep the SGA&apos;s public record public. We generally keep accurate records online, including the names of the people they name, even when someone would prefer they did not.</p>
            <p>Email <a href={CORRECTIONS_MAILTO}>{CORRECTIONS_EMAIL}</a> with a link to the page for any of these, which will be acted on:</p>
            <ul>
                <li><strong>Errors the site made.</strong> A wrong name match, a summary or timeline entry that misstates its source, or a wrong title or date is corrected. The archived document itself is not changed.</li>
                <li><strong>Sensitive identifiers.</strong> Social Security, tax, bank and similar account numbers, dates of birth, and private home addresses and phone numbers are removed. Most are already removed automatically.</li>
                <li><strong>Copyright notices</strong> that meet the requirements below.</li>
                <li><strong>Court orders</strong> and other removals the law requires.</li>
            </ul>
            <p>We review safety and privacy concerns even when a record is accurate. A request to remove an accurate record, or a name from one, for any other reason will generally be declined. Forum posts are handled under the <Link href="/discussion/rules">forum rules</Link>.</p>
        </section>
        <section className={styles.rule} id="copyright">
            <h2>Copyright</h2>
            <p>Archived documents belong to their authors. To object to how a work is reproduced here, email <a href={CORRECTIONS_MAILTO}>{CORRECTIONS_EMAIL}</a> with all of the following:</p>
            <ul>
                <li>the work, and the page or pages where it appears;</li>
                <li>your name, postal address, telephone number and email address;</li>
                <li>a statement that you believe in good faith the use is not authorized by the owner, its agent or the law;</li>
                <li>a statement, under penalty of perjury, that the notice is accurate and that you own the rights or may act for the owner; and</li>
                <li>your physical or electronic signature.</li>
            </ul>
            <p>A complete notice leads to the material being removed. An incomplete one gets a reply saying what is missing.</p>
        </section>
        <section className={styles.rule} id="warranty">
            <h2>No warranty</h2>
            <p>The site is provided as it is, without any warranty. To the extent the law allows, its operators are not liable for losses from using it or relying on it.</p>
        </section>
        </div></div>
    </div>;
}
