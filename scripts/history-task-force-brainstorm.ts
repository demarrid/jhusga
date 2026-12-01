/**
 * The 2026-27 sexual-violence timeline said the SGA "developed" a
 * sexual-violence prevention task force, as a landmark program. Its sources
 * only brainstorm one: the HSS notes ("Have a task force for sexual assault
 * potentially"), the 11/17 Senate minutes ("there's a brainstorm doc"), and the
 * brainstorm doc itself ("Investigate logistical steps required to have a task
 * force within sga"). Rewrites the published event as the discussion it was,
 * keeping its citations. The merge prompt's rule on plans keeps a re-merge
 * from saying it again.
 *
 * Preview: npx tsx --env-file=.env scripts/history-task-force-brainstorm.ts; write: add --apply.
 */
import { prisma } from "../lib/prisma";

const EVENT = "f04c2f9f-1002-41d5-ac02-b7ec8b1784c9";
const BEFORE_TITLE = "SGA developed a sexual-violence prevention task force";

const AFTER = {
    title: "SGA brainstormed a sexual-violence prevention task force",
    label: "Task force brainstorm",
    content:
        "SGA members brainstormed a student-focused sexual-violence task force involving Greek organizations, SGA, SARU, " +
        "and other student groups, alongside focus groups and Inter-Club Safety Chats.[1][2][3][4][6] " +
        "SGA members also asked students working on prevention coalitions to coordinate their efforts.[5]",
    kind: "discussion",
    weight: 1,
};

async function main() {
    const event = await prisma.historyEvent.findUniqueOrThrow({ where: { id: EVENT }, include: { citations: true } });
    if (event.title === AFTER.title) return console.log("Already applied.");
    if (event.title !== BEFORE_TITLE) throw new Error(`Event changed since review: ${event.title}`);
    if (event.citations.length !== 6) throw new Error(`Expected 6 citations, found ${event.citations.length}`);
    console.log({ before: { title: event.title, label: event.label, content: event.content, kind: event.kind, weight: event.weight }, after: AFTER });
    if (!process.argv.includes("--apply")) return console.log("Preview only; add --apply to write.");
    await prisma.historyEvent.update({ where: { id: EVENT }, data: AFTER });
    console.log("Applied.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
