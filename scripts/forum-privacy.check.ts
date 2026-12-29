import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { createRequire } from "node:module";
import { redactedCopy, suggestedSpans, reviewBody } from "../lib/forum-redaction";
import { BODY_MAX_CHARS, DEFAULT_CATEGORY_SLUG } from "../config/forum";

async function main() {
    const db = new PGlite();
    const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0 });
    const migration = (name: string) => readFile("prisma/migrations/" + name + "/migration.sql", "utf8");
    const initial = await migration("20260910010000_integrity_and_forum");
    await db.exec(initial.slice(initial.indexOf('CREATE TABLE "ForumCategory"'), initial.indexOf('-- AddForeignKey', initial.indexOf('CREATE TABLE "ForumCategory"'))));
    await db.exec('CREATE TABLE "HopkinsAffiliate" ("id" TEXT PRIMARY KEY, "name" TEXT NOT NULL)');
    await db.exec(await migration("20260910023000_posts_are_permanent"));
    await db.exec(await migration("20260910030000_screening_holds"));
    await db.exec(await migration("20261228010000_moderation_redactions"));
    await server.start();
    const connectionString = "postgresql://postgres:postgres@" + server.getServerConn() + "/postgres";
    const client = new PrismaClient({ adapter: new PrismaPg({ connectionString, max: 1 }) });
    try {
        await checkForum(client);
    } finally {
        await client.$disconnect();
        await server.stop();
        await db.close();
    }
}

async function checkForum(client: PrismaClient) {
    const marker = "PRIVATE-SYNTHETIC-MARKER";
    const safe = (value: unknown) => assert.ok(!JSON.stringify(value).includes(marker));
    let role = "";
    delete process.env.JHUSGA_DATA_MODE;
    Object.assign(process.env, { FORUM_SECRET: "fixture", RATE_LIMIT_SALT: "fixture", AI_API_KEY: "fixture", AI_PROVIDER: "openai" });
    Object.assign(globalThis, { AsyncLocalStorage });
    const headers = createRequire(import.meta.url)("next/headers");
    headers.cookies = async () => ({ get: () => role ? { value: "fixture" } : undefined });
    headers.headers = async () => new Headers();
    const now = new Date();
    const invalidate = { incrementalCache: {}, pendingRevalidatedTags: [] };
    const post = { id: "" };
    const reply = { id: "", body: "" };
    Object.assign(globalThis, { prisma: {
        forumSession: { findUnique: async () => ({ id: "session", role, createdAt: now, expiresAt: new Date(+now + 60000) }) },
        rateBucket: { upsert: async () => ({ count: 1 }) },
        forumCategory: client.forumCategory,
        forumPost: client.forumPost,
        forumReply: client.forumReply,
        moderationAction: client.moderationAction,
        $transaction: client.$transaction.bind(client),
    } });
    const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
    const forum = await import("../server/forum");
    const { screenSubmission } = await import("../lib/moderate");
    let sent = "";
    let decision: unknown = { flag: true, redactions: [marker, "hallucination"], reason: marker, category: DEFAULT_CATEGORY_SLUG };
    globalThis.fetch = async (_url, init) => {
        sent = String(init?.body);
        if (!decision) throw Error("unavailable");
        return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(decision) } }] });
    };
    const checkPublic = async () => {
        role = "";
        assert.deepEqual(await forum.getHeldQueue(), []);
        safe(await forum.getModerationLog());
        safe(await forum.getPosts());
        safe(await forum.getPost(post.id));
    };
    await workAsyncStorage.run(invalidate as unknown as Parameters<typeof workAsyncStorage.run>[0], async () => {
        role = "member";
        const body = marker.padStart(BODY_MAX_CHARS, "a");
        const submission = await forum.createPost({ title: marker, body, categorySlug: DEFAULT_CATEGORY_SLUG });
        assert.ok(submission.notice && submission.id);
        post.id = submission.id;
        assert.ok(sent.includes(body));
        await checkPublic();
        assert.equal(await forum.getPost(post.id), null);
        role = "member";
        assert.deepEqual(await forum.getHeldQueue(), []);
        role = "moderator";
        assert.equal((await forum.getHeldQueue())[0]?.body, body);
        const act = async (targetType: "post" | "reply", action: "hide" | "restore") => {
            role = "moderator";
            const targetId = targetType === "post" ? post.id : reply.id;
            const version = (await forum.getHeldQueue()).find(item => item.id === targetId)?.version;
            const result = await forum.moderate({ targetType, targetId, action, reason: marker, version });
            assert.equal(result.ok, true);
        };
        const held = (await forum.getHeldQueue())[0];
        const start = body.indexOf(marker);
        assert.deepEqual(held.suggestions, [{ start, end: body.length }]);
        const category = "Private information";
        const preview = body.slice(0, start) + "[PRIVATE INFORMATION REDACTED]";
        const approve = { targetType: "post", targetId: post.id, action: "redact",
            version: held.version, ranges: held.suggestions, category, preview } as const;
        for (role of ["", "member"]) {
            assert.equal((await forum.reviewCopy(approve)).ok, false);
        }
        role = "moderator";
        for (const changes of [
            { preview: body }, { ranges: [] }, { category: marker }, { ranges: [{ start: -1, end: 2 }] },
            { ranges: [{ start: 0, end: body.length }] }, { ranges: [{ start, end: body.length + 1 }] },
        ]) assert.equal((await forum.reviewCopy({ ...approve, ...changes })).ok, false);
        assert.equal((await forum.reviewCopy(approve)).ok, true);
        assert.equal((await forum.reviewCopy(approve)).ok, false);
        assert.equal((await forum.moderate({ targetType: "post", targetId: post.id,
            action: "restore", version: held.version, reason: "" })).ok, false);
        const approved = (await forum.getHeldQueue())[0];
        assert.equal(approved.body, body);
        assert.equal(approved.active?.text, preview);
        await checkPublic();
        assert.equal(await forum.getPost(post.id), null);
        const copies = async () => (await forum.getModerationLog()).flatMap(r => r.copy ? [r.copy] : []);
        assert.deepEqual(await copies(), [{ text: preview, category }]);
        role = "moderator";
        const replacement = { ...approve, version: approved.version, category: "Targeted harassment",
            preview: body.slice(0, start) + "[TARGETED HARASSMENT REDACTED]" };
        assert.ok((await forum.reviewCopy(replacement)).ok);
        assert.deepEqual(await copies(), [{ text: replacement.preview, category: replacement.category }]);
        const withdraw = { action: "withdraw", targetType: "post", targetId: post.id,
            version: (await forum.getHeldQueue())[0].version } as const;
        role = "member";
        assert.equal((await forum.reviewCopy(withdraw)).ok, false);
        role = "moderator";
        assert.ok((await forum.reviewCopy(withdraw)).ok);
        assert.deepEqual(await copies(), []);
        assert.equal(await client.moderationAction.count({ where: { publicText: { not: null } } }), 0);
        await checkPublic();
        assert.equal(await forum.getPost(post.id), null);
        await act("post", "restore");
        assert.equal((await forum.reviewCopy(approve)).ok, false);
        assert.equal((await forum.getPost(post.id))?.body, body);
        await act("post", "hide");
        await checkPublic();
        await client.forumPost.update({ where: { id: post.id }, data: { title: "Public again", body: "Public message" } });
        await act("post", "restore");
        decision = null;
        const response = await forum.createReply({ postId: post.id, body: marker });
        assert.ok(response.notice && response.id);
        reply.id = response.id;
        await checkPublic();
        await act("reply", "restore");
        assert.equal((await forum.getPost(post.id))?.replies[0]?.body, marker);
        await act("reply", "hide");
        await checkPublic();
        role = "moderator";
        reply.body = "Keep this.\r\n" + marker + " email@invalid.test";
        await client.forumReply.update({ where: { id: reply.id }, data: { body: reply.body } });
        const removed = (await forum.getHeldQueue())[0];
        const cut = [{ start: 11, end: 11 + marker.length }];
        const replyApproval = { ...approve, targetType: "reply", targetId: reply.id, version: removed.version,
            ranges: cut, preview: "Keep this.\n[PRIVATE INFORMATION REDACTED] email@invalid.test" } as const;
        assert.equal((await forum.reviewCopy(replyApproval)).ok, false);
        const masked = "Keep this.\n[PRIVATE INFORMATION REDACTED] [PRIVATE INFORMATION REDACTED]";
        assert.ok((await forum.reviewCopy({ ...replyApproval, preview: masked })).ok);
        await checkPublic();
        assert.deepEqual(await copies(), [{ text: masked, category }]);
        assert.equal((await forum.getPost(post.id))?.replies.length, 0);
        await act("reply", "restore");
        assert.deepEqual(await copies(), []);
        assert.equal((await forum.getPost(post.id))?.replies[0].body, reply.body);
        assert.equal(reviewBody("a\rb\r\nc"), "a\nb\nc");
        assert.deepEqual(suggestedSpans("one one", ["one", "invented"]), []);
        assert.equal(redactedCopy("a😀b", category, [{ start: 2, end: 3 }], []), null);
        assert.equal(redactedCopy("keep secret", category,
            [{ start: 6, end: 11 }, { start: 5, end: 7 }], [])?.text, "keep [PRIVATE INFORMATION REDACTED]");
        decision = {};
        assert.equal((await screenSubmission({ body })).state, "skipped");
        decision = { flag: false, category: DEFAULT_CATEGORY_SLUG, reason: "" };
        assert.equal((await screenSubmission({ body })).state, "ok");
        delete process.env.AI_API_KEY;
        assert.equal((await screenSubmission({ body })).state, "skipped");
    });
    console.log("Private holds, outages, redaction approvals, withdrawal, restoration, screening length and public projections passed.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
