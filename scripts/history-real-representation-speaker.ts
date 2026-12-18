/**
 * The 2026-27 sexual-violence timeline said the Student Body President
 * attributed required sexual-violence prevention training and the Office of
 * Student Health and Well-Being to the SGA's efforts. Senator Demarri said it,
 * presenting a preview of the Real Representation bill in the 12/8 Senate
 * minutes. The minutes run past the excerpt limit, and the excerpt kept the
 * speech's paragraph without its "Demarri:" line, straight after a "[…]" that
 * followed the Student Body President's report, so the extraction credited
 * the report's speaker. Rewrites both findings and the published event as a
 * senator's remarks, keeping the citations. The extraction prompt's rule on
 * excerpted speakers keeps a re-extraction from guessing again.
 *
 * Preview: npx tsx --env-file=.env scripts/history-real-representation-speaker.ts; write: add --apply.
 */
import { prisma } from "../lib/prisma";

const EVENT = "a9c4a17d-9650-413d-9bef-d4466ffe9091";
const DOCUMENT = "b422ee48-73b1-4ada-9254-8afcc42902e8";
const BEFORE_TITLE = "Student Body President attributed initiatives to SGA";

const AFTER = {
    title: "Senator credited SGA with sexual-violence training",
    label: "Senator's bill preview",
    content:
        "Previewing a proposed bill on SGA accountability, a senator said that required student training to prevent " +
        "sexual violence and the existence of the Office of Student Health and Well-Being were results of SGA efforts. [1][2]",
    kind: "discussion",
};

/** Finding quote → corrected summary. */
const SUMMARIES: Record<string, string> = {
    "That students at this school must undergo training to prevent sexual violence is a result of SGA's efforts.":
        "Previewing a proposed bill, a senator said required student training to prevent sexual violence resulted from SGA efforts.",
    "That the Office of Student Health and Well-Being exists is a result of SGA's efforts.":
        "Previewing a proposed bill, a senator said the Office of Student Health and Well-Being exists because of SGA efforts.",
};

type Finding = { quote: string; summary: string; kind: string };

async function main() {
    const event = await prisma.historyEvent.findUniqueOrThrow({ where: { id: EVENT }, include: { citations: true, topic: true } });
    const row = await prisma.historyFinding.findUniqueOrThrow({
        where: { topicId_documentId: { topicId: event.topicId, documentId: DOCUMENT } },
    });
    const findings = row.findings as Finding[];
    const corrected = findings.map((finding) =>
        SUMMARIES[finding.quote] ? { ...finding, summary: SUMMARIES[finding.quote]!, kind: "discussion" } : finding,
    );
    const findingsChanged = JSON.stringify(corrected) !== JSON.stringify(findings);
    const eventDone = event.title === AFTER.title;

    if (eventDone && !findingsChanged) return console.log("Already applied.");
    if (!eventDone && event.title !== BEFORE_TITLE) throw new Error(`Event changed since review: ${event.title}`);
    if (event.citations.length !== 2) throw new Error(`Expected 2 citations, found ${event.citations.length}`);
    const matched = findings.filter((finding) => SUMMARIES[finding.quote]).length;
    if (matched !== Object.keys(SUMMARIES).length) throw new Error(`Expected ${Object.keys(SUMMARIES).length} findings to correct, found ${matched}`);

    console.log({
        event: { before: { title: event.title, label: event.label, content: event.content, kind: event.kind }, after: AFTER },
        findings: findings.filter((finding) => SUMMARIES[finding.quote]).map((finding) => ({ before: finding.summary, after: SUMMARIES[finding.quote] })),
    });
    if (!process.argv.includes("--apply")) return console.log("Preview only; add --apply to write.");
    await prisma.$transaction([
        prisma.historyFinding.update({ where: { id: row.id }, data: { findings: corrected } }),
        prisma.historyEvent.update({ where: { id: EVENT }, data: AFTER }),
    ]);
    console.log("Applied.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
