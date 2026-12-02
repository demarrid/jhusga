import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { extractDocumentPeople, parseExtractedPeople, peopleFingerprint, PEOPLE_VERSION, type PeopleChunkResult, type PeopleDocument, type PeopleProgress } from './people-extraction';

/**
 * An extraction still in progress is stored under this prefix, with the chunks
 * finished so far, so a document whose chunks outlast one function invocation
 * resumes from them instead of starting over. It never matches a complete
 * fingerprint, so it is never mistaken for a finished extraction.
 */
const PARTIAL = 'partial:';
type PartialPeople = { chunks: Record<string, PeopleChunkResult> };

function partialChunks(people: unknown): Map<number, PeopleChunkResult> {
    const chunks = people && typeof people === 'object' && 'chunks' in people ? (people as PartialPeople).chunks : null;
    const done = new Map<number, PeopleChunkResult>();
    if (!chunks || typeof chunks !== 'object') return done;
    for (const [key, result] of Object.entries(chunks)) {
        if (result && typeof result.model === 'string' && Number.isInteger(Number(key))) done.set(Number(key), result);
    }
    return done;
}

export async function documentPeople(documentId: string, document: PeopleDocument,
    extract: (document: PeopleDocument, generate?: undefined, logRejections?: undefined, progress?: PeopleProgress) =>
        ReturnType<typeof extractDocumentPeople> = extractDocumentPeople) {
    const fingerprint = peopleFingerprint(document);
    const cached = await prisma.documentPeopleExtraction.findUnique({ where: { documentId } });
    if (cached?.fingerprint === fingerprint) {
        return { fingerprint, people: parseExtractedPeople({ people: cached.people }, document.content) };
    }

    const done = cached?.fingerprint === PARTIAL + fingerprint ? partialChunks(cached.people) : new Map<number, PeopleChunkResult>();
    // Chunks finish concurrently; one write at a time keeps the row's create
    // from racing itself, and each write carries every chunk so far.
    let writes = Promise.resolve();
    const onChunk = (index: number, result: PeopleChunkResult) => {
        done.set(index, result);
        const people: PartialPeople = { chunks: Object.fromEntries([...done].map(([key, value]) => [String(key), value])) };
        const data = { fingerprint: PARTIAL + fingerprint, promptVersion: PEOPLE_VERSION, model: result.model, people: people as unknown as Prisma.InputJsonObject, appliedAt: null };
        writes = writes.then(async () => {
            await prisma.documentPeopleExtraction.upsert({ where: { documentId }, create: { documentId, ...data }, update: data });
        });
        return writes;
    };

    const result = await extract({ ...document, id: documentId }, undefined, undefined, { done, onChunk });
    await writes;
    const data = { fingerprint, promptVersion: PEOPLE_VERSION, model: result.model, people: result.people, appliedAt: null };
    await prisma.documentPeopleExtraction.upsert({ where: { documentId }, create: { documentId, ...data }, update: data });
    return { fingerprint, people: result.people };
}
