import { prisma } from "@/lib/prisma";
import { extractContributors } from "@/lib/contributors";
import { administratorMentionContext, loadRegulars, universityNameLookup } from "@/lib/names";
import { administratorLookupBudgetRemaining, administratorLookupCacheKey } from "@/lib/administrator-lookup";

const CURSOR_KEY = "administrator-backfill:v1";

/**
 * How far back the review looks, by document date. Older minutes were reviewed
 * when they were ingested; revisiting the whole archive re-ran people
 * extraction on hundreds of documents for a check that, past 90 days, cannot
 * resolve anyone from the current directory anyway (lib/administrator-lookup.ts).
 */
export const ADMINISTRATOR_REVIEW_DAYS = 30;

/** A persisted scan cursor works through recent minutes, then starts over.
 * Search/cache budgets are shared with ordinary ingestion. */
export async function revisitAdministratorMentions(
    {deadline = Number.POSITIVE_INFINITY}: {deadline?: number} = {},
): Promise<{documentsRevisited:number}> {
    if (!process.env.AI_API_KEY || process.env.ADMINISTRATOR_LOOKUP_ENABLED === "false" ||
        administratorLookupBudgetRemaining() <= 0) return {documentsRevisited:0};
    const saved = await prisma.administratorLookup.findUnique({where:{key:CURSOR_KEY}});
    const evidence = saved?.evidence as {cursor?:string|null} | undefined;
    let cursor = typeof evidence?.cursor === "string" ? evidence.cursor : null;
    const regulars = await loadRegulars();
    let documentsRevisited = 0;
    let inspected = 0;
    const since = new Date(Date.now() - ADMINISTRATOR_REVIEW_DAYS * 86_400_000);
    // Saved however the scan ends, including when a document's model work is
    // cut off by the sync's deadline: otherwise every interrupted pass starts
    // again from the same documents and never gets past them.
    try {
        while (inspected < 100 && administratorLookupBudgetRemaining() > 0 && Date.now() < deadline) {
            const documents = await prisma.document.findMany({
                where:{OR:[{kind:{startsWith:"minutes."}},{kind:"unknown",title:{contains:"town hall",mode:"insensitive"}}],reviewState:"published",datedAt:{gte:since},content:{not:""},
                    ...(cursor ? {id:{gt:cursor}} : {})},
                select:{id:true,title:true,kind:true,content:true,datedAt:true},
                orderBy:{id:"asc"},take:20,
            });
            if (!documents.length) {cursor=null;break;}
            const cached = await prisma.administratorLookup.findMany({
                where:{documentId:{in:documents.map(d=>d.id)},expiresAt:{gt:new Date()}},select:{key:true},
            });
            const checked = new Set(cached.map(row=>row.key));
            for (const doc of documents) {
                if (administratorLookupBudgetRemaining() <= 0 || Date.now() >= deadline) break;
                const context = {text:doc.content,asOf:doc.datedAt ?? undefined};
                const pending = extractContributors(doc.content,doc.title,doc.kind).filter(mention=>
                    universityNameLookup(mention,regulars) && !checked.has(administratorLookupCacheKey({
                        documentId:doc.id,name:mention.name,office:mention.office,evidence:mention.evidence,
                        context:administratorMentionContext(mention,context),asOf:context.asOf,
                    })));
                const titlePartners = extractContributors(doc.content,doc.title,doc.kind).filter(mention =>
                    mention.role === "mentioned" && mention.evidence === doc.title);
                const titleLinked = titlePartners.length ? await prisma.documentContributor.findFirst({
                    where:{documentId:doc.id,role:"mentioned",evidence:doc.title},select:{id:true},
                }) : null;
                if (pending.length || (titlePartners.length && !titleLinked)) {
                    const {recordContributors} = await import("@/lib/sync");
                    await recordContributors(doc.id,doc.content);
                    documentsRevisited++;
                }
                cursor=doc.id;
                inspected++;
            }
        }
    } finally {
        const state = {cursor};
        await prisma.administratorLookup.upsert({
            where:{key:CURSOR_KEY},
            create:{key:CURSOR_KEY,mention:"",status:"cursor",evidence:state,model:"none",expiresAt:new Date("9999-01-01")},
            update:{evidence:state,checkedAt:new Date()},
        });
    }
    return {documentsRevisited};
}
