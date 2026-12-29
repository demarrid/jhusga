'use server'

import { Prisma } from "@prisma/client";
import { findSensitiveSpans } from "@/lib/archive-redaction";
import { readSpans, REDACTION_CATEGORIES, redactedCopy, reviewBody, type Span } from "@/lib/forum-redaction";
import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";

import { FORUM_CACHE_SECONDS, FORUM_CACHE_TAG } from "@/lib/archive-cache";

import {
    BODY_MAX_CHARS,
    BODY_MIN_CHARS,
    DEFAULT_CATEGORY_SLUG,
    FORUM_CATEGORIES,
    TITLE_MAX_CHARS,
    TITLE_MIN_CHARS,
} from "@/config/forum";
import { currentViewer } from "@/lib/login";
import { screenSubmission } from "@/lib/moderate";
import { prisma } from "@/lib/prisma";
import { consumeRateLimit } from "@/lib/ratelimit";
import { demoModeEnabled } from "@/lib/data-mode";
import {
    demoForumCategories,
    demoForumPost,
    demoForumPosts,
    demoModerationLog,
} from "@/lib/demo-data";

// Public reads return only visible submissions. Private review is authorized here,
// since every exported action can be invoked independently of its page.
export type ForumAuthor = {
    /** Null for an anonymous post, which is most of them. */
    name: string | null;
    /** The office as it read when the post was made. */
    label: string | null;
};

export type ForumPostSummary = {
    id: string;
    title: string;
    categorySlug: string;
    categoryName: string;
    createdAt: Date;
    replyCount: number;
    author: ForumAuthor;
    /** An excerpt, for the listing. */
    preview: string;
    hidden: boolean;
    hiddenReason: string;
    /** "" when visible, else "screen" (awaiting review) or "moderator". */
    hiddenBy: string;
    locked: boolean;
};

export type ForumReplyView = {
    id: string;
    body: string;
    createdAt: Date;
    author: ForumAuthor;
    hidden: boolean;
    hiddenReason: string;
    hiddenBy: string;
};

export type ForumPostView = ForumPostSummary & {
    body: string;
    replies: ForumReplyView[];
};

export type WriteResult = { ok: boolean; error?: string; id?: string; notice?: string };

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/**
 * The categories, created on first use.
 *
 * Seeded from config rather than a migration so that editing the list is a
 * code change with a diff, and so a new category does not need a deploy of the
 * database to appear.
 */
export async function getCategories(): Promise<
    { slug: string; name: string; description: string; count: number }[]
> {
    if (demoModeEnabled()) return demoForumCategories();
    await ensureCategories();
    return cachedCategories();
}

/*
 * The listing's reads are cached under FORUM_CACHE_TAG. /discussion has to
 * render on every request, since it shows who is signed in, and it was five
 * queries a view, crawlers included. Every write in this file expires the
 * tag; the hour covers changes made elsewhere, such as a merged name.
 */
const cachedCategories = unstable_cache(
    () => loadCategories(),
    ["forum-categories-v1"],
    { tags: [FORUM_CACHE_TAG], revalidate: FORUM_CACHE_SECONDS },
);

async function loadCategories(): Promise<
    { slug: string; name: string; description: string; count: number }[]
> {
    const counts = await prisma.forumPost.groupBy({
        by: ["categoryId"],
        _count: { categoryId: true },
        where: { hiddenAt: null },
    });

    const categories = await prisma.forumCategory.findMany({
        orderBy: { ordinal: "asc" },
    });

    return categories.map((category) => ({
        slug: category.slug,
        name: category.name,
        description: category.description,
        count:
            counts.find((row) => row.categoryId === category.id)?._count.categoryId ?? 0,
    }));
}

// Once per process, not once per page view. The seed is idempotent, but six
// upserts on every render of a page that is already `force-dynamic` is a cost
// for nothing; a cold start re-syncs whatever the last deploy changed.
let categoriesReady: Promise<void> | null = null;

async function ensureCategories(): Promise<void> {
    categoriesReady ??= (async () => {
        for (const [ordinal, seed] of FORUM_CATEGORIES.entries()) {
            await prisma.forumCategory.upsert({
                where: { slug: seed.slug },
                create: { ...seed, ordinal },
                update: { name: seed.name, description: seed.description, ordinal },
            });
        }
    })().catch((cause) => {
        // Let the next caller try again rather than caching the failure.
        categoriesReady = null;
        throw cause;
    });

    return categoriesReady;
}

function authorOf(row: {
    authorLabel: string;
    authorAffiliate: { name: string } | null;
}): ForumAuthor {
    return {
        name: row.authorAffiliate?.name ?? null,
        label: row.authorLabel || null,
    };
}

const PREVIEW_CHARS = 240;

export async function getPosts(
    categorySlug?: string,
): Promise<ForumPostSummary[]> {
    if (demoModeEnabled()) return demoForumPosts(categorySlug);
    // Do not retain titles or previews across a removal, even in a concurrent cache fill.
    const posts = await prisma.forumPost.findMany({
        where: {
            hiddenAt: null,
            ...(categorySlug ? { category: { slug: categorySlug } } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
            id: true,
            title: true,
            body: true,
            createdAt: true,
            authorLabel: true,
            lockedAt: true,
            authorAffiliate: { select: { name: true } },
            category: { select: { slug: true, name: true } },
            // Held replies are not counted either; a thread should not
            // advertise three replies and then show one.
            _count: { select: { replies: { where: { hiddenAt: null } } } },
        },
    });

    return posts.map((post) => ({
        id: post.id,
        title: post.title,
        categorySlug: post.category.slug,
        categoryName: post.category.name,
        createdAt: post.createdAt,
        replyCount: post._count.replies,
        author: authorOf(post),
        preview: post.body.replace(/\s+/g, " ").slice(0, PREVIEW_CHARS),
        hidden: false,
        hiddenReason: "",
        hiddenBy: "",
        locked: post.lockedAt !== null,
    }));
}

export async function getPost(postId: string): Promise<ForumPostView | null> {
    if (demoModeEnabled()) return demoForumPost(postId);
    const post = await prisma.forumPost.findUnique({
        where: { id: postId, hiddenAt: null },
        select: {
            id: true,
            title: true,
            body: true,
            createdAt: true,
            authorLabel: true,
            lockedAt: true,
            authorAffiliate: { select: { name: true } },
            category: { select: { slug: true, name: true } },
            replies: {
                where: { hiddenAt: null },
                orderBy: { createdAt: "asc" },
                select: {
                    id: true,
                    body: true,
                    createdAt: true,
                    authorLabel: true,
                    authorAffiliate: { select: { name: true } },
                },
            },
        },
    });

    if (!post) return null;

    const replies: ForumReplyView[] = post.replies.map((reply) => ({
        id: reply.id,
        body: reply.body,
        createdAt: reply.createdAt,
        author: authorOf(reply),
        hidden: false,
        hiddenReason: "",
        hiddenBy: "",
    }));

    return {
        id: post.id,
        title: post.title,
        body: post.body,
        categorySlug: post.category.slug,
        categoryName: post.category.name,
        createdAt: post.createdAt,
        replyCount: post.replies.length,
        author: authorOf(post),
        preview: "",
        hidden: false,
        hiddenReason: "",
        hiddenBy: "",
        locked: post.lockedAt !== null,
        replies,
    };
}

const moderatorActions = ["uphold", "hide", "restore", "lock", "unlock"];
const outcomes = ["withhold", "redact", "withdraw", ...moderatorActions];

export async function getModerationLog() {
    const actions = demoModeEnabled() ? demoModerationLog().map(row => ({ ...row, publicText: null, publicCategory: null })) : await prisma.moderationAction.findMany({
        orderBy: { createdAt: "desc" },
        take: 200,
        select: { targetType: true, action: true, createdAt: true, publicText: true, publicCategory: true },
    });
    return actions.map(row => ({
        targetType: row.targetType === "post" ? "thread" : "reply",
        copy: row.action === "redact" && row.publicText && REDACTION_CATEGORIES.some(c => c === row.publicCategory)
            ? { text: row.publicText, category: row.publicCategory } : null,
        action: outcomes.includes(row.action) ? row.action : "review",
        createdAt: row.createdAt,
    }));
}

function checkBody(body: string): string | null {
    const trimmed = body.trim();
    if (trimmed.length < BODY_MIN_CHARS) return "That is too short to post.";
    if (trimmed.length > BODY_MAX_CHARS) {
        return `That is longer than the ${BODY_MAX_CHARS.toLocaleString()} character limit.`;
    }
    return null;
}

export async function createPost(input: {
    title: string;
    body: string;
    categorySlug: string;
    /** Officeholders only, and off by default. */
    postAsOfficer?: boolean;
}): Promise<WriteResult> {
    if (demoModeEnabled()) return { ok: true, id: "demo-post-library", notice: "Demo mode: the post was not saved." };
    const viewer = await currentViewer();
    if (!viewer) {
        return { ok: false, error: "Sign in with a university address to post." };
    }

    const title = input.title.trim();
    if (title.length < TITLE_MIN_CHARS) return { ok: false, error: "Give it a longer title." };
    if (title.length > TITLE_MAX_CHARS) {
        return { ok: false, error: `Titles are limited to ${TITLE_MAX_CHARS} characters.` };
    }

    const bodyProblem = checkBody(input.body);
    if (bodyProblem) return { ok: false, error: bodyProblem };

    for (const action of ["post", "post_daily"] as const) {
        const limit = await consumeRateLimit(action);
        if (!limit.allowed) {
            return {
                ok: false,
                error: `You have posted several threads recently. Try again in ${describe(limit.retryAfterSeconds)}. Replies are not affected.`,
            };
        }
    }

    await ensureCategories();

    const screen = await screenSubmission({ title, body: input.body.trim() });

    const slug = FORUM_CATEGORIES.some((entry) => entry.slug === input.categorySlug)
        ? input.categorySlug
        : screen.categorySlug ?? DEFAULT_CATEGORY_SLUG;

    const category = await prisma.forumCategory.findUnique({ where: { slug } });
    if (!category) return { ok: false, error: "That category no longer exists." };

    const named = Boolean(input.postAsOfficer && viewer.affiliateId);
    const held = screen.state !== "ok";

    const post = await prisma.forumPost.create({
        data: {
            categoryId: category.id,
            title,
            body: input.body.trim(),
            screenState: screen.state,
            screenReason: screen.reason,
            ...heldFields(screen),
            authorAffiliateId: named ? viewer.affiliateId : null,
            authorLabel: named ? viewer.officeLabel ?? "" : "",
        },
        select: { id: true },
    });

    if (held) await logHold("post", post.id, screen.reason, screen.suggestions);

    revalidateTag(FORUM_CACHE_TAG, { expire: 0 });
    revalidatePath("/discussion");
    revalidatePath("/discussion/moderation");

    return {
        ok: true,
        id: post.id,
        notice: held ? HELD_NOTICE : undefined,
    };
}

const HELD_NOTICE = "Your submission is private and awaiting moderator review.";

/** The columns that put a submission on hold, or leave it published. */
function heldFields(screen: { state: string; reason: string }) {
    const held = screen.state !== "ok";
    return {
        hiddenAt: held ? new Date() : null,
        hiddenReason: held ? screen.reason : "",
        hiddenBy: held ? "screen" : "",
    };
}

/**
 * Record the hold, immediately.
 *
 * Written in the same request as the post, not by a later job, because the
 * whole justification for withholding something automatically is that the
 * withholding is public from the first moment. A hold nobody can see is a
 * silent deletion with extra steps.
 */
async function logHold(
    targetType: "post" | "reply",
    targetId: string,
    reason: string,
    reviewRanges?: Span[],
): Promise<void> {
    await prisma.moderationAction.create({
        data: {
            targetType,
            targetId,
            action: "withhold",
            reviewRanges,
            reason: reason || "Flagged by screening without a stated reason",
            // Not a person, and it does not pretend to be one.
            actorLabel: "Automatic screening",
        },
    });
}

export async function createReply(input: {
    postId: string;
    body: string;
    postAsOfficer?: boolean;
}): Promise<WriteResult> {
    if (demoModeEnabled()) return { ok: true, id: "demo-reply-1", notice: "Demo mode: the reply was not saved." };
    const viewer = await currentViewer();
    if (!viewer) {
        return { ok: false, error: "Sign in with a university address to reply." };
    }

    const bodyProblem = checkBody(input.body);
    if (bodyProblem) return { ok: false, error: bodyProblem };

    const post = await prisma.forumPost.findUnique({
        where: { id: input.postId, hiddenAt: null },
        select: { id: true, lockedAt: true },
    });
    if (!post) return { ok: false, error: "That thread no longer exists." };
    if (post.lockedAt) return { ok: false, error: "That thread is locked." };

    for (const action of ["reply", "reply_daily"] as const) {
        const limit = await consumeRateLimit(action);
        if (!limit.allowed) {
            return {
                ok: false,
                error: `You have replied a lot in a short time. Try again in ${describe(limit.retryAfterSeconds)}.`,
            };
        }
    }

    const screen = await screenSubmission({ body: input.body.trim() });
    const named = Boolean(input.postAsOfficer && viewer.affiliateId);
    const held = screen.state !== "ok";

    const reply = await prisma.forumReply.create({
        data: {
            postId: post.id,
            body: input.body.trim(),
            screenState: screen.state,
            screenReason: screen.reason,
            ...heldFields(screen),
            authorAffiliateId: named ? viewer.affiliateId : null,
            authorLabel: named ? viewer.officeLabel ?? "" : "",
        },
        select: { id: true },
    });

    if (held) await logHold("reply", reply.id, screen.reason, screen.suggestions);

    // The listing counts replies.
    revalidateTag(FORUM_CACHE_TAG, { expire: 0 });
    revalidatePath(`/discussion/${post.id}`);
    revalidatePath("/discussion/moderation");

    return { ok: true, id: reply.id, notice: held ? HELD_NOTICE : undefined };
}

// ---------------------------------------------------------------------------
// Moderation
// ---------------------------------------------------------------------------

function requiredSpans(body: string): Span[] {
    const spans = findSensitiveSpans(body, { personal: true }).map(({ start, end }) => ({ start, end }));
    for (const match of body.matchAll(/https?:\/\/\S+|www\.\S+|\S*@\S+/gi)) {
        spans.push({ start: match.index, end: match.index + match[0].length });
    }
    return spans;
}

type Target = { targetType: "post" | "reply"; targetId: string };

async function clearCopy(tx: Prisma.TransactionClient, target: Target) {
    const { targetType, targetId } = target;
    return tx.moderationAction.updateMany({
        where: { targetType, targetId, action: "redact", publicText: { not: null } },
        data: { publicText: null, publicCategory: null, reviewRanges: Prisma.DbNull },
    });
}

const changed = { ok: false, error: "The submission changed. Refresh and review it again." };

export async function reviewCopy(input: Target & { version: string } & (
    | { action: "redact"; category: string; ranges: Span[]; preview: string }
    | { action: "withdraw" }
)): Promise<WriteResult> {
    const viewer = await currentViewer();
    if (demoModeEnabled() || viewer?.role !== "moderator") {
        return { ok: false, error: "Only a moderator can do that." };
    }
    const { targetType, targetId, action, version } = input;
    if (!["post", "reply"].includes(targetType) || typeof targetId !== "string" ||
        !["redact", "withdraw"].includes(action) || typeof version !== "string") return changed;

    const result = await prisma.$transaction(async tx => {
        const query = {
            where: { id: targetId, hiddenAt: { not: null } },
            select: { body: true, hiddenAt: true },
        };
        const original = targetType === "post"
            ? await tx.forumPost.findUnique(query) : await tx.forumReply.findUnique(query);
        if (!original?.hiddenAt || original.hiddenAt.toISOString() !== version) return changed;
        if (action === "withdraw" && !await tx.moderationAction.findFirst({
            where: { targetType, targetId, action: "redact", publicText: { not: null } },
            select: { id: true },
        })) return changed;
        const body = reviewBody(original.body);
        const copy = input.action === "redact"
            ? redactedCopy(body, input.category, input.ranges, requiredSpans(body)) : null;
        if (input.action === "redact" && (!copy || copy.text !== input.preview)) {
            return { ok: false, error: "Check the redactions and review the exact preview again." };
        }

        // Claim this version before changing any public copy. The original stays hidden.
        const update = {
            where: { id: targetId, hiddenAt: original.hiddenAt, body: original.body },
            data: { hiddenBy: "moderator", hiddenAt: new Date(Math.max(Date.now(), +original.hiddenAt + 1)) },
        };
        const claimed = targetType === "post"
            ? await tx.forumPost.updateMany(update) : await tx.forumReply.updateMany(update);
        if (!claimed.count) return changed;
        await clearCopy(tx, input);
        await tx.moderationAction.create({
            data: {
                targetType, targetId, action,
                actorLabel: [viewer.affiliateName, viewer.officeLabel].filter(Boolean).join(", ") || "Site moderator",
                publicCategory: copy?.category,
                publicText: copy?.text,
                reviewRanges: copy?.spans,
            },
        });
        return { ok: true };
    });
    if (result.ok) revalidatePath("/discussion/moderation");
    return result;
}

export type ModerationVerb = "hide" | "uphold" | "restore" | "lock" | "unlock";

export async function moderate(input: {
    targetType: "post" | "reply";
    targetId: string;
    action: ModerationVerb;
    version?: string;
    reason: string;
}): Promise<WriteResult> {
    const viewer = await currentViewer();
    if (viewer?.role !== "moderator") {
        return { ok: false, error: "Only a moderator can do that." };
    }

    if (!["post", "reply"].includes(input.targetType) || typeof input.targetId !== "string" || !moderatorActions.includes(input.action)) {
        return { ok: false, error: "Unknown moderation action." };
    }
    const reason = input.reason.trim().slice(0, 300);
    const needsReason = input.action === "hide" || input.action === "uphold" || input.action === "lock";
    if (needsReason && reason.length < 4) {
        return { ok: false, error: "Give a short private reason." };
    }

    // A moderator acts under their own name. This is the one place on the
    // forum where anonymity is not on offer.
    const actorLabel =
        [viewer.affiliateName, viewer.officeLabel].filter(Boolean).join(", ") ||
        "Site moderator";

    const now = new Date();

    // Hiding and upholding write the same columns. They differ in what came
    // before -- a moderator reaching for a visible post, or ratifying a hold
    // the screening put there -- and the log keeps them apart so a reader can
    // tell how a decision was arrived at.
    const withhold = { hiddenAt: now, hiddenReason: reason, hiddenBy: "moderator" };
    const publish = { hiddenAt: null, hiddenReason: "", hiddenBy: "" };

    const { targetId, targetType, action, version } = input;
    const locking = action === "lock" || action === "unlock";
    if (locking && targetType !== "post") return { ok: false, error: "Only a thread can be locked." };
    const reviewing = action === "restore" || action === "uphold";
    if (reviewing && (typeof version !== "string" || !Number.isFinite(Date.parse(version)))) return changed;

    const done = await prisma.$transaction(async tx => {
        const where = { id: targetId, hiddenAt: reviewing ? new Date(version!) : null };
        const data = action === "restore" ? publish : withhold;
        const updated = targetType === "post"
            ? await tx.forumPost.updateMany({ where, data: locking ? { lockedAt: action === "lock" ? now : null } : data })
            : await tx.forumReply.updateMany({ where, data });
        if (!updated.count) return false;
        if (!locking) await clearCopy(tx, input);
        await tx.moderationAction.create({ data: { targetType, targetId, action, reason, actorLabel } });
        return true;
    });
    if (!done) return changed;

    // The whole subtree: a reply's id is not a route, so revalidating the
    // thread it belongs to would mean fetching its parent just to name a path.
    revalidateTag(FORUM_CACHE_TAG, { expire: 0 });
    revalidatePath("/discussion", "layout");

    return { ok: true, notice: "Done, and logged." };
}

/** Removed submissions remain available to moderators for reversal. */
export async function getHeldQueue() {
    if (demoModeEnabled() || (await currentViewer())?.role !== "moderator") return [];
    const [posts, replies] = await Promise.all([
        prisma.forumPost.findMany({
            where: { hiddenAt: { not: null } },
            orderBy: { createdAt: "asc" },
            select: { id: true, title: true, body: true, hiddenAt: true, hiddenReason: true, screenReason: true, hiddenBy: true, createdAt: true },
        }),
        prisma.forumReply.findMany({
            where: { hiddenAt: { not: null } },
            orderBy: { createdAt: "asc" },
            select: {
                id: true,
                body: true,
                hiddenAt: true,
                screenReason: true,
                hiddenReason: true,
                hiddenBy: true,
                createdAt: true,
                post: { select: { title: true } },
            },
        }),
    ]);

    const rows = [
        ...posts.map((post) => ({
            id: post.id,
            targetType: "post" as const,
            title: post.title,
            body: post.body,
            version: post.hiddenAt!.toISOString(),
            reason: post.hiddenReason,
            screenReason: post.screenReason,
            hiddenBy: post.hiddenBy,
            createdAt: post.createdAt,
        })),
        ...replies.map((reply) => ({
            id: reply.id,
            targetType: "reply" as const,
            title: `Reply to “${reply.post.title}”`,
            body: reply.body,
            version: reply.hiddenAt!.toISOString(),
            reason: reply.hiddenReason,
            screenReason: reply.screenReason,
            hiddenBy: reply.hiddenBy,
            createdAt: reply.createdAt,
        })),
    ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    if (!rows.length) return [];
    const reviews = await prisma.moderationAction.findMany({
        where: {
            targetId: { in: rows.map(row => row.id) },
            OR: [{ action: "withhold" }, { action: "redact", publicText: { not: null } }],
        },
        select: { targetId: true, targetType: true, action: true, reviewRanges: true, publicCategory: true, publicText: true },
    });
    const byAction = new Map(reviews.map(r => [r.targetType + ":" + r.targetId + ":" + r.action, r]));
    return rows.map(row => {
        const key = row.targetType + ":" + row.id + ":";
        const active = byAction.get(key + "redact");
        const { screenReason, ...item } = row;
        const body = reviewBody(row.body);
        return {
            ...item, body, required: requiredSpans(body),
            aiReason: row.reason === screenReason && Array.isArray(byAction.get(key + "withhold")?.reviewRanges),
            suggestions: readSpans(body, byAction.get(key + "withhold")?.reviewRanges) ?? [],
            active: active?.publicText && active.publicCategory ? {
                text: active.publicText, category: active.publicCategory,
                spans: readSpans(body, active.reviewRanges) ?? [],
            } : null,
        };
    });
}

function describe(seconds: number): string {
    if (seconds < 90) return "a minute";
    const minutes = Math.ceil(seconds / 60);
    if (minutes < 90) return `${minutes} minutes`;
    return `${Math.ceil(minutes / 60)} hours`;
}
