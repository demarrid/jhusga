import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import { getViewer } from "@/server/auth";
import { getPost, type ForumAuthor } from "@/server/forum";
import ModerationControls from "@/app/(components)/ModerationControls";
import ReplyForm from "@/app/(components)/ReplyForm";
import { formatDateShort } from "@/lib/dates";
import { pageMetadata } from "@/lib/seo";

import DiscussionHeader from "../DiscussionHeader";
import styles from "../discussion.module.css";

export const dynamic = "force-dynamic";

// One read per request, shared between the metadata and the page.
const loadPost = cache(getPost);

// A preview can outlive a takedown. Keep submission text out of embeds.
export const metadata: Metadata = {
    ...pageMetadata({ title: "Discussion thread", description: "Student discussion",
        path: "/discussion", noIndex: true }),
    alternates: null,
};

export default async function Thread({
    params,
}: {
    params: Promise<{ postId: string }>;
}) {
    const { postId } = await params;
    const [viewer, post] = await Promise.all([getViewer(), loadPost(postId)]);

    if (!post) notFound();

    const moderating = viewer?.role === "moderator";

    return (
        <main className={styles.page}>
          <DiscussionHeader eyebrow={post.categoryName} title="Discussion thread" compact />
          <div className={styles.content}>
           <article className={styles.thread}>
            <p className={styles.breadcrumb}>
                <Link href="/discussion" prefetch={false}>
                    Discussion
                </Link>
                {" · "}
                <Link
                    href={`/discussion?category=${post.categorySlug}`}
                >
                    {post.categoryName}
                </Link>
            </p>

            <h1 className={styles.threadTitle}>{post.title}</h1>

            <p className={styles.threadMeta}>
                <Byline author={post.author} />
                {" · "}
                {formatDateShort(post.createdAt)}
                {post.locked && " · replies are locked"}
            </p>

            <Body text={post.body} />

            {moderating && (
                <ModerationControls
                    targetType="post"
                    targetId={post.id}
                    hidden={post.hidden}
                    hiddenBy={post.hiddenBy}
                    locked={post.locked}
                />
            )}

            <section className={styles.replies}>
            <h2 className={styles.repliesHeading}>
                {post.replies.length === 0
                    ? "No replies yet"
                    : post.replies.length === 1
                        ? "1 reply"
                        : `${post.replies.length} replies`}
            </h2>

            {post.replies.map((reply) => (
                <article key={reply.id} className={styles.reply}>
                    <p className={styles.threadMeta}>
                        <Byline author={reply.author} />
                        {" · "}
                        {formatDateShort(reply.createdAt)}
                    </p>

                    <Body text={reply.body} />

                    {moderating && (
                        <ModerationControls
                            targetType="reply"
                            targetId={reply.id}
                            hidden={reply.hidden}
                            hiddenBy={reply.hiddenBy}
                        />
                    )}
                </article>
            ))}
            </section>

            {post.locked ? (
                <p className={styles.lockedNotice}>
                    A moderator locked this thread. It stays readable, and the
                    decision is in the{" "}
                    <Link className={styles.inlineLink} href="/discussion/moderation">
                        log
                    </Link>
                    .
                </p>
            ) : viewer ? (
                <ReplyForm
                    postId={post.id}
                    officeLabel={viewer.affiliateId ? viewer.officeLabel : null}
                />
            ) : (
                <p className={styles.replyPrompt}>
                    <Link
                        className={styles.inlineLink}
                        href={`/auth?next=/discussion/${post.id}`}
                    >
                        Sign in with a university address
                    </Link>{" "}
                    to reply. Reading needs nothing.
                </p>
            )}
           </article>
          </div>
        </main>
    );
}

/** Anonymous unless an officeholder chose otherwise, which is nearly always. */
function Byline({ author }: { author: ForumAuthor }) {
    if (!author.name) return <span>Anonymous</span>;
    return (
        <span>
            {author.name}
            {author.label ? `, ${author.label}` : ""}
        </span>
    );
}

function Body({ text }: { text: string }) {
    const paragraphs = text.split(/\n{2,}/).filter((line) => line.trim().length > 0);

    const content = paragraphs.map((paragraph, index) => (
        <p key={index}>
            {paragraph}
        </p>
    ));

    return <div className={styles.body}>{content}</div>;
}
