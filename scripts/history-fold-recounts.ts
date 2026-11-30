/**
 * Fold sexual-violence events that only recount an earlier one into the event
 * recorded at the time, and move recounted lines to when they happened,
 * without a model call or a full regeneration. Keeps the surviving events'
 * prose and citation IDs; adds one cited sentence where a later record's
 * citation joins an event. Steps already applied are skipped, so it can rerun.
 *
 * The November 2014 SGA community forum on sexual assault appeared six times:
 * on its day, and from a 2015 article, a 2016 report ("in 2013"), both copies
 * of a 2017 retreat deck, and the 2019 training deck (in 2019-20). The retreat
 * deck's other late-2014 lines sat in 2017-18; the training deck's 2018-19
 * Title IX Resolution and Daniels' Dinner presentation in 2019-20, its spring
 * 2016 forum in 2016-17. config/history-dates.ts and the merge's recountedIn
 * rule make the next generation agree; this applies it to what is published.
 *
 * Also drops the training deck's session note from SGA events dated to the
 * day or month by records of the time, which the note never dated.
 *
 * Preview: npx tsx scripts/history-fold-recounts.ts; write: add --apply.
 */
import { headingSessionNote, reviewedFindingDate } from "../config/history-dates";
import { academicYearKey } from "../lib/history";

process.loadEnvFile(".env");

const MARK = "folded-recounts-2026-11-29";
const DECK_SOURCE = "the SGA's 2019 transition-training history";
const RETREAT = "84345692-c3d9-402d-90af-1f28680679eb";

/** A recount's citation joins `into`; the event it came from is deleted once empty. */
type Fold = {
    into: string;
    /** The recounts, by annotation, in the order they are cited. */
    from: { event: string; title: string; annotation: string }[];
    /** A sentence for the joined citations, or a citation to follow: they share its sentence. */
    sentence?: string;
    after?: string;
};

const FOLDS: Fold[] = [
    {
        into: "d852237b-511c-40e6-ae03-c37a49f8b945", // SGA convened community forum on sexual assault, 2014-11-12
        sentence: "Later records recall it as an emergency forum on a sexual assault at a party near campus.",
        from: [
            { event: "9ced8b1d-0ba7-485d-8b5e-d77b70b29887", title: "SGA hosts sexual assault forum", annotation: "285de139-55d6-4bef-872c-fec53b4ac4b4" },
            { event: "1199c21d-2c94-4c2d-99e8-458f7edd236f", title: "Emergency forum on sexual assault", annotation: "e1e8d356-7829-4246-9207-c515fb7a2c18" },
            { event: "cdde3126-4679-4451-9d1f-37925f40619d", title: "SGA held emergency sexual assault forum", annotation: "c76e7fc9-1aab-469d-98ee-527829dfce56" },
            { event: "29b079db-231b-4258-8796-86405d6a7403", title: "SGA held an emergency sexual assault forum", annotation: "288f6fe2-ef37-4330-bca5-7a1b9e2e5b8e" },
            { event: "ce2c2dc4-fe0d-4cd9-9006-071803362315", title: "SGA holds forum after Pike incident", annotation: "dfa8e1c0-c852-4a4c-850f-184abde38e4d" },
        ],
    },
    {
        into: "1970b1e4-5187-496a-94d0-eb571ec10f7b", // SGA pursued reforms to OIE and Title IX processes, 2018-12-04
        sentence: "The SGA's 2019 transition-training history recalls it as the Title IX Resolution.",
        from: [{ event: "23346de4-a2ec-4232-acb9-785d84aac447", title: "SGA pursues Title IX resolution", annotation: "8b1b2f04-e793-4fc2-8a85-9cd298a6f646" }],
    },
    {
        into: "778c5d10-faed-48e8-ba1e-4b9912e272f7", // SGA prepared sexual-violence discussion for Daniels Dinner, 2018
        sentence: "The SGA's 2019 transition-training history recalls the presentation.",
        from: [{ event: "cb1c87d7-86d0-4688-ae4c-f5b504dc6287", title: "Sexual violence topics prepared for Daniels Dinner", annotation: "615a5485-4fc8-4778-b4ae-cefbdc57b2e4" }],
    },
    {
        into: "eedee50a-fb66-433d-b792-f08a00ee8039", // SGA joined sexual violence working group (retreat deck)
        after: "34069711-bb11-444e-bf1b-d3ef9001665f",
        from: [{ event: "6ea838bf-d38b-4a47-9dd9-6bb66ba98cd9", title: "SGA joined the Sexual Violence Working Group", annotation: "93613ec1-2b11-4103-99be-96e5a5705dbd" }],
    },
    {
        into: "92c49eb2-1263-49f5-98a8-6080fb38f85e", // SGA promoted It’s On Us survey (retreat deck)
        after: "72628a16-b879-48b4-9db7-d0211ea5fa57",
        from: [{ event: "9b38ae1b-2015-4a4a-84f5-ca0cc9189b14", title: "SGA promoted the It’s On Us survey", annotation: "454906be-8643-4bd1-84bd-2d24f667b5cd" }],
    },
];

/** Prose that claimed what a folded-away citation said, rewritten without it. */
const EDITS: { event: string; before: string; after: string }[] = [
    {
        event: "cb1c87d7-86d0-4688-ae4c-f5b504dc6287",
        before: "The SGA made a presentation at Daniels’ Dinner concerning Title IX policy and included sexual misconduct on public transport among discussion topics.[2][3]",
        after: "The SGA included sexual misconduct on public transport among discussion topics.[2]",
    },
];

/** Events placed by a recounting document's date, moved to when they happened. */
const MOVES: { event: string; title: string; occurredAt: string; precision: "month" | "session"; note: string }[] = [
    {
        event: "7f8f7638-37a9-4732-b494-82799963d9ad",
        title: "SGA held a sexual assault forum",
        occurredAt: "2015-12-01T12:00:00.000Z",
        precision: "session",
        note: headingSessionNote(2015, DECK_SOURCE),
    },
    ...[
        { event: "eedee50a-fb66-433d-b792-f08a00ee8039", title: "SGA joined sexual violence working group" },
        { event: "92c49eb2-1263-49f5-98a8-6080fb38f85e", title: "SGA promoted It’s On Us survey" },
        { event: "64aa75ee-5d03-4dc9-8bc1-ccbdb89ad289", title: "University developed training and party policies" },
    ].map((move) => ({ ...move, occurredAt: "2014-12-01T12:00:00.000Z", precision: "session" as const, note: reviewedFindingDate(RETREAT, "joins the SVWG")!.note })),
];

const DECK_SESSION_NOTE = /\n\nDated to the \d{4}–\d{2} session, the heading this sits under in the SGA's 2019 transition-training history: a later summary, not a record made at the time\./g;

async function main() {
    const { prisma } = await import("../lib/prisma");
    try {
        type Citation = { id: string; annotationId: string; ordinal: number };
        type State = { id: string; title: string; content: string; citations: Citation[]; exists: boolean; touched: boolean };
        const states = new Map<string, State>();
        const state = async (id: string): Promise<State> => {
            const known = states.get(id);
            if (known) return known;
            const row = await prisma.historyEvent.findUnique({ where: { id }, include: { citations: { orderBy: { ordinal: "asc" } } } });
            const loaded: State = row
                ? { id, title: row.title, content: row.content, citations: row.citations.map(({ id, annotationId, ordinal }) => ({ id, annotationId, ordinal })), exists: true, touched: false }
                : { id, title: "", content: "", citations: [], exists: false, touched: false };
            states.set(id, loaded);
            return loaded;
        };
        const markers = (target: State, annotations: string[]) =>
            target.citations.filter((citation) => annotations.includes(citation.annotationId))
                .sort((left, right) => left.ordinal - right.ordinal).map((citation) => `[${citation.ordinal + 1}]`).join("");
        const writes: { describe: string; run: (tx: typeof prisma) => Promise<unknown> }[] = [];

        for (const fold of FOLDS) {
            const target = await state(fold.into);
            if (!target.exists) throw new Error(`Event ${fold.into} is gone; review before proceeding.`);
            for (const recount of fold.from) {
                if (target.citations.some((citation) => citation.annotationId === recount.annotation)) continue;
                const source = await state(recount.event);
                const citation = source.citations.find((candidate) => candidate.annotationId === recount.annotation);
                if (!source.exists || source.title !== recount.title || !citation) throw new Error(`"${recount.title}" has changed; review before proceeding.`);
                const ordinal = target.citations.length;
                source.citations = source.citations.filter((candidate) => candidate !== citation);
                target.citations.push({ ...citation, ordinal });
                target.touched = true;
                writes.push({ describe: `move "${recount.title}" citation to "${target.title}" as [${ordinal + 1}]`, run: (tx) => tx.historyEventCitation.update({ where: { id: citation.id }, data: { eventId: target.id, ordinal } }) });
                if (source.citations.length === 0) {
                    source.exists = false;
                    writes.push({ describe: `delete "${recount.title}"`, run: (tx) => tx.historyEvent.delete({ where: { id: source.id } }) });
                } else {
                    // Close the gap the moved citation leaves.
                    for (const [index, rest] of source.citations.sort((left, right) => left.ordinal - right.ordinal).entries()) {
                        if (rest.ordinal === index) continue;
                        writes.push({ describe: `renumber "${source.title}" [${rest.ordinal + 1}] -> [${index + 1}]`, run: (tx) => tx.historyEventCitation.update({ where: { id: rest.id }, data: { ordinal: index } }) });
                        rest.ordinal = index;
                    }
                    source.touched = true;
                }
            }
            const folded = fold.from.map((recount) => recount.annotation);
            let content = target.content;
            if (fold.sentence) {
                const paragraph = `${fold.sentence}${markers(target, folded)}`;
                const paragraphs = content.split("\n\n");
                const at = paragraphs.findIndex((part) => part.startsWith(fold.sentence!));
                if (at >= 0) paragraphs[at] = paragraph;
                else paragraphs.push(paragraph);
                content = paragraphs.join("\n\n");
            } else if (fold.after) {
                const lead = markers(target, [fold.after]);
                const cited = `${lead}${markers(target, folded)}`;
                if (!content.includes(cited)) {
                    if (!content.includes(lead)) throw new Error(`"${target.title}" no longer cites ${lead}; review before proceeding.`);
                    content = content.replace(lead, cited);
                }
            }
            if (content !== target.content) {
                const next = content;
                target.content = next;
                target.touched = true;
                writes.push({ describe: `"${target.title}" prose -> ${JSON.stringify(next.slice(-160))}`, run: (tx) => tx.historyEvent.update({ where: { id: target.id }, data: { content: next } }) });
            }
        }

        for (const edit of EDITS) {
            const target = await state(edit.event);
            if (target.content.includes(edit.after) && !target.content.includes(edit.before)) continue;
            if (!target.content.includes(edit.before)) throw new Error(`"${target.title}" has changed; review before proceeding.`);
            const next = target.content.replace(edit.before, edit.after);
            target.content = next;
            target.touched = true;
            writes.push({ describe: `"${target.title}": ${JSON.stringify(edit.after)}`, run: (tx) => tx.historyEvent.update({ where: { id: target.id }, data: { content: next } }) });
        }

        for (const move of MOVES) {
            const row = await prisma.historyEvent.findUnique({ where: { id: move.event } });
            if (!row || row.title !== move.title) throw new Error(`"${move.title}" has changed; review before proceeding.`);
            const occurredAt = new Date(move.occurredAt);
            const content = (states.get(move.event)?.content ?? row.content);
            if (row.occurredAt?.getTime() === occurredAt.getTime() && row.datePrecision === move.precision && content.includes(move.note)) continue;
            const next = content.includes(move.note) ? content : `${content}\n\n${move.note}`;
            const tracked = states.get(move.event);
            if (tracked) tracked.content = next;
            writes.push({
                describe: `"${move.title}": ${row.occurredAt?.toISOString().slice(0, 10)} ${row.datePrecision} (${row.batchKey}) -> ${move.occurredAt.slice(0, 10)} ${move.precision} (${academicYearKey(occurredAt)})`,
                run: (tx) => tx.historyEvent.update({
                    where: { id: move.event },
                    data: { occurredAt, endedAt: null, datePrecision: move.precision, batchKey: academicYearKey(occurredAt), batchHash: MARK, content: next },
                }),
            });
        }

        // Folded events' batches regenerate on the next run.
        for (const touched of [...states.values()].filter((entry) => entry.touched && entry.exists)) {
            writes.push({ describe: `mark "${touched.title}" for re-merge`, run: (tx) => tx.historyEvent.update({ where: { id: touched.id }, data: { batchHash: MARK } }) });
        }

        const noted = await prisma.historyEvent.findMany({
            where: { topic: { slug: "sga" }, datePrecision: { not: "session" }, content: { contains: "the heading this sits under in the SGA's 2019 transition-training history" } },
        });
        for (const row of noted) {
            const content = row.content.replace(DECK_SESSION_NOTE, "");
            if (content === row.content) continue;
            writes.push({ describe: `drop the deck's session note from "${row.title}" (${row.occurredAt?.toISOString().slice(0, 10)}, ${row.datePrecision})`, run: (tx) => tx.historyEvent.update({ where: { id: row.id }, data: { content } }) });
        }

        console.log(writes.length ? `${writes.length} writes:\n  ${writes.map((write) => write.describe).join("\n  ")}` : "Nothing to do: already applied.");
        if (writes.length && process.argv.includes("--apply")) {
            await prisma.$transaction(async (tx) => {
                for (const write of writes) await write.run(tx as typeof prisma);
            });
            console.log("Applied.");
        } else if (writes.length) {
            console.log("Preview only; add --apply to write.");
        }
    } finally {
        await prisma.$disconnect();
    }
}
main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
