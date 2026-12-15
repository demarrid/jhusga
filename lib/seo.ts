import type { Metadata } from "next";

import { SESSION_NUMBER, sessionOrdinal } from "@/config/session";
import { truncateAtWord } from "@/lib/cite";

/**
 * What a page says about itself to anything that is not a browser.
 *
 * Search results, Discord, Slack, iMessage and the rest read the <head> and
 * nothing else, so a page whose only metadata is the site's name shows up
 * everywhere under the site's name with the same sentence under it. Every page
 * builds its metadata through `pageMetadata` so that what the embed shows is
 * the same thing a reader would see first on the page: a document's summary,
 * a thread's opening lines, the paragraph the home page leads with.
 *
 * Open Graph is replaced wholesale by whichever segment sets it last, not
 * merged, which is why this helper returns the whole object rather than
 * trusting the root layout to fill in the site name and image.
 */

// The site is not run or endorsed by the SGA or the University, and says so
// wherever a search result or embed names it. See UNOFFICIAL_NOTICE. The
// University's name rules require prior approval before a student site uses
// its name at all, and none has been granted, so the site's own words do not
// name it (AGENTS.md). "Unofficial" leads, and the name describes the archive
// rather than brands it.
export const SITE_NAME = "Unofficial SGA Archive";

export const SITE_TITLE =
    "Unofficial archive of the Student Government Association";

/**
 * The statement on why the site is unofficial, linked from the home page. It
 * is archived like a linked file (Drive 1do_bE6Ea1xd6FCEos1Lkb0YorTkqsWwNvT0vLBH5Cm4);
 * the UUID redirects to the document's slug once it has one, query intact.
 * It is a living statement, so the link opens its latest text rather than
 * the version as of the day written at its top. The title is the archived
 * document's own, written when the site was at jhusga.org; it is a record,
 * so it is not renamed for the move to sgaarchives.org.
 */
export const UNOFFICIAL_NOTICE = {
    title: "On the Unofficial Nature of jhusga.org",
    url: "/documents/02c03528-e7de-41a4-8fc1-e9a62bb22b57?version=latest",
} as const;

/** "%s" is the page's own title; the suffix keeps the site name in every tab and embed. */
export const TITLE_TEMPLATE = `%s · ${SITE_NAME}`;

/**
 * Where the site is reachable. Needed to turn the relative image and
 * canonical paths below into the absolute URLs embeds insist on.
 *
 * NEXT_PUBLIC_SITE_URL wins so a preview deploy can describe itself;
 * Vercel's production hostname is next; the domain in the README is last.
 */
export function siteUrl(): URL {
    const configured =
        process.env.NEXT_PUBLIC_SITE_URL ||
        (process.env.VERCEL_PROJECT_PRODUCTION_URL &&
            `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`) ||
        "https://sgaarchives.org";
    return new URL(configured);
}

/**
 * The site's own mark with "Unofficial" under it, as the thumbnail beside
 * every embed. Never the SGA's seal: an embed shows the image without the
 * page's notices, so the image itself has to say whose site this is not.
 *
 * Square rather than a 1200x630 banner on purpose: with `twitter:card` set to
 * "summary", Discord and Slack render the image as an icon beside the text
 * rather than a billboard above it.
 */
export const OG_IMAGE = {
    url: "/og-image.png",
    width: 512,
    height: 512,
    alt: "Unofficial SGA Archive",
    type: "image/png",
} as const;

/** The site in one sentence, for the pages that have no better one. */
export const DEFAULT_DESCRIPTION =
    "An unofficial, student-run site: documents, legislation, meeting minutes, " +
    "contacts, and a public forum for the Student Government Association. Not " +
    "affiliated with or endorsed by the SGA or the university.";

/** Longest a description gets before search engines and embeds cut it themselves. */
const DESCRIPTION_MAX = 300;

/** The current session, for descriptions that should say which year they describe. */
export const SESSION_LABEL = `${sessionOrdinal(SESSION_NUMBER)} session`;

/**
 * Metadata for one page.
 *
 * `path` is the canonical path of the page, used for og:url and the canonical
 * link; pass it without the query string unless the query is what makes the
 * page what it is. `noIndex` keeps a page out of search results without
 * hiding it from the embeds people paste into chat: a sign-in form and a
 * composer are reachable but not worth a search engine's time.
 */
export function pageMetadata({
    title,
    description,
    path,
    noIndex = false,
    type = "website",
}: {
    /** The page's own title. Omit for the home page, which uses the site title. */
    title?: string;
    description: string;
    path: string;
    noIndex?: boolean;
    type?: "website" | "article";
}): Metadata {
    const text = tidyDescription(description);

    return {
        ...(title ? { title } : {}),
        description: text,
        alternates: { canonical: path },
        openGraph: {
            type,
            siteName: SITE_NAME,
            locale: "en_US",
            url: path,
            // Title and description are left unset so they inherit the
            // resolved page title (template applied) and description above.
            images: [OG_IMAGE],
        },
        twitter: {
            card: "summary",
        },
        ...(noIndex ? { robots: { index: false, follow: true } } : {}),
    };
}

/**
 * Prose to one line, cut at a word, within what a snippet will show.
 *
 * Body text arrives as paragraphs, bulleted restatements, and whatever a
 * poster typed; a description is one run of plain text.
 */
export function tidyDescription(text: string, max: number = DESCRIPTION_MAX): string {
    return truncateAtWord(text, max);
}

// ---------------------------------------------------------------------------
// Structured data
// ---------------------------------------------------------------------------

/** Schema.org data is read by machines that need absolute URLs, as embeds do. */
export function absoluteUrl(path: string): string {
    return new URL(path, siteUrl()).toString();
}

/** The site's publisher, as a node other structured data can point at. */
export function organizationJsonLd() {
    return {
        "@type": "Organization",
        "@id": absoluteUrl("/#organization"),
        name: SITE_TITLE,
        alternateName: SITE_NAME,
        url: absoluteUrl("/"),
        logo: absoluteUrl(OG_IMAGE.url),
    };
}

/** The trail search results show in place of a URL: Home › History › Topic. */
export function breadcrumbJsonLd(trail: { name: string; path: string }[]) {
    return {
        "@type": "BreadcrumbList",
        itemListElement: [{ name: "Home", path: "/" }, ...trail].map((crumb, index) => ({
            "@type": "ListItem",
            position: index + 1,
            name: crumb.name,
            item: absoluteUrl(crumb.path),
        })),
    };
}

/**
 * JSON-LD as the text of a <script> tag.
 *
 * `<` is escaped so a title containing "</script>" cannot end the tag early;
 * JSON parsers read `<` as the same character.
 */
export function serializeJsonLd(data: object): string {
    return JSON.stringify({ "@context": "https://schema.org", ...data }).replace(/</g, "\\u003c");
}
