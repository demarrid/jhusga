import type { Metadata } from "next";
import Link from "next/link";

import { getRecentActivity } from "@/server/activity";
import HeroBackground from "@/app/(components)/HeroBackground";
import RecentCarousel from "@/app/(components)/RecentCarousel";
import styles from "@/app/home.module.css";
import JsonLd from "@/app/(components)/JsonLd";
import { SITE_NAME, SITE_TITLE, UNOFFICIAL_NOTICE, absoluteUrl, organizationJsonLd, pageMetadata } from "@/lib/seo";

/** The same paragraph the page opens with under "About the SGA". */
const ABOUT_THE_SGA =
  "The Student Government Association (SGA) is the " +
  "primary representative body of undergraduate students. It is a student-run " +
  "organization that is responsible for representing the interests of the " +
  "student body to the University's administration.";

// No title: the home page carries the site's full name from the root layout.
export const metadata: Metadata = pageMetadata({
  description: "Search Student Government Association meeting minutes, bills, resolutions and voting records. Explore attendance and policy history in this independent student archive.",
  path: "/",
});

// Cached (ISR). Sync expires it through the archive cache tag; the hourly
// fallback picks up changes made outside a deployment, such as CLI scripts.
export const revalidate = 3600;

export default async function Home() {
  const activity = await getRecentActivity();

  return (
    <div className={styles.page}>
      <JsonLd data={{
        "@type": "WebSite",
        url: absoluteUrl("/"),
        name: SITE_NAME,
        alternateName: SITE_TITLE,
        description: metadata.description,
        publisher: organizationJsonLd(),
      }} />
      <section className={styles.hero}>
        {/* A row of its own across the hero, above the title and the carousel. */}
        <a className={styles.noticeLink} href={UNOFFICIAL_NOTICE.url} target="_blank" rel="noopener noreferrer">
          <span>
            {UNOFFICIAL_NOTICE.title.replace(/jhusga\.org$/, "")}
            <span className={styles.noticeTail}>
              <span className={styles.noticeDomain}>jhusga.org</span>
              <span className={`${styles.arrow} ${styles.noticeArrow}`} aria-hidden="true">↗︎</span>
            </span>
          </span>
        </a>

        <div className={styles.copy}>
          {/* The heading names whose records these are, so it says first that
              this is an unofficial archive of them, not the SGA's own page. */}
          <h1 className={styles.title}>
            <span className={styles.session}>Unofficial archive · The 114th</span>
            <span>Student Government Association</span>
          </h1>

          {/* This prompt is an invitation to ask the archive, not browse it. */}
          <Link className={styles.primaryLink} href="/documents?mode=ask" prefetch={false} target="_blank" rel="noopener noreferrer">
            <span>See what happened this week</span>
            <span className={styles.arrow} aria-hidden="true">↗︎</span>
          </Link>
        </div>
        {activity.length > 0 && <RecentCarousel lanes={activity} />}
        <HeroBackground />
      </section>

      <section
        className={styles.introduction}
        id="about-sga"
        aria-labelledby="about-sga-heading"
      >
        <div className={styles.sectionLabel}>
          <span>01</span>
          <h2 id="about-sga-heading">About the SGA</h2>
        </div>

        <div className={styles.introductionCopy}>
          <p>{ABOUT_THE_SGA}</p>
          <Link href="/about">
            Learn how the SGA works <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>

      <section
        className={styles.quickLinks}
        id="quick-links"
        aria-labelledby="quick-links-heading"
      >
        <div className={`${styles.sectionLabel} ${styles.sectionLabelOnWhite}`}>
          <span>02</span>
          <h2 id="quick-links-heading">Quick Links</h2>
        </div>

        <ul className={styles.quickLinksList}>
          <li>
            <Link href="/documents" prefetch={false} target="_blank" rel="noopener noreferrer">
              <span className={styles.quickLinkName}>Documents</span>
              <span className={styles.arrow} aria-hidden="true">↗︎</span>
              <span className={styles.quickLinkNote}>
                Legislation, meeting minutes, and the governing documents of the
                SGA, searchable in full.
              </span>
            </Link>
          </li>
          <li>
            <Link href="/contact#funding" target="_blank" rel="noopener noreferrer">
              <span className={styles.quickLinkName}>RSO Funding</span>
              <span className={styles.arrow} aria-hidden="true">↗︎</span>
              <span className={styles.quickLinkNote}>
                How a Registered Student Organization (RSO) can request funding from SGA.
              </span>
            </Link>
          </li>
          <li>
            <Link href="/discussion" prefetch={false} target="_blank" rel="noopener noreferrer">
              <span className={styles.quickLinkName}>Discussion</span>
              <span className={styles.arrow} aria-hidden="true">↗︎</span>
              <span className={styles.quickLinkNote}>
                Bring issues to the Student Body and to the Senators who vote
                on it.
              </span>
            </Link>
          </li>
        </ul>
      </section>
    </div>
  );
}
