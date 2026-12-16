/** node --env-file=.env --import tsx scripts/correct-isaac-zhang-aa-minutes.ts [--apply]
 *
 * The maintainer confirmed (2026-12-16) that Isaac Zhang wrote the 12/12/26
 * Academic Affairs minutes, a file his own Drive account owns. Minutes carry
 * no byline for the parser to read, so the credit is manual and survives
 * later syncs (lib/sync.ts keeps `manual` rows).
 */
import { prisma } from '../lib/prisma';
import { nameKey } from '../lib/contributors';

const TITLE = 'AA Meeting 12-12-26.docx';
const OWNER_EMAIL = 'isaac90630@gmail.com';
const EVIDENCE = 'Writing credit confirmed by the maintainer; Drive account isaac90630@gmail.com owns the file.';
const ROLE = 'author';

async function main() {
    const person = await prisma.hopkinsAffiliate.findUnique({ where: { nameKey: nameKey('Isaac Zhang') } });
    if (!person) throw new Error('Isaac Zhang not found');
    const minutes = await prisma.document.findMany({ where: { title: TITLE }, select: { id: true, title: true, kind: true, driveOwnerEmail: true } });
    if (minutes.length !== 1) throw new Error(`Expected one ${TITLE}, found ${minutes.length}`);
    const document = minutes[0]!;
    if (document.driveOwnerEmail !== OWNER_EMAIL || !document.kind.startsWith('minutes')) throw new Error('Unexpected document; review required');

    const existing = await prisma.documentContributor.findUnique({
        where: { documentId_hopkinsAffiliateId_role: { documentId: document.id, hopkinsAffiliateId: person.id, role: ROLE } },
    });
    console.log(JSON.stringify({ person: person.name, document: document.title, documentId: document.id, role: ROLE, existing: existing?.source ?? null }, null, 2));
    if (!process.argv.includes('--apply')) return;
    if (existing?.source === 'manual') {
        console.log('Credit already present.');
        return;
    }
    await prisma.documentContributor.upsert({
        where: { documentId_hopkinsAffiliateId_role: { documentId: document.id, hopkinsAffiliateId: person.id, role: ROLE } },
        create: { documentId: document.id, hopkinsAffiliateId: person.id, role: ROLE, source: 'manual', evidence: EVIDENCE },
        update: { source: 'manual', evidence: EVIDENCE },
    });
    const check = await prisma.documentContributor.count({ where: { documentId: document.id, hopkinsAffiliateId: person.id, role: ROLE, source: 'manual' } });
    if (check !== 1) throw new Error('Credit not recorded');
    console.log('Credited Isaac Zhang as author of the 12/12/26 Academic Affairs minutes.');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
