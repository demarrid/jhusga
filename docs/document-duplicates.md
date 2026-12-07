# Duplicate documents

The archive reached Drive through overlapping trees, so one document is often several Drive files: a bill's Word original beside its PDF in "Legislation for Archives", the same folder under `Historical Documents/2015-2016` and `Archives/JHU SGA (2015-2016)`, an archived copy beside the live Google Doc an agenda linked to. Each file is its own `Document` row, keyed on `driveFileId`.

A reviewed copy gets `duplicateOfId`, pointing at the copy kept. It stays in the database (Drive would only send it again, and its folder is provenance) but is left out of listings, filter counts, the people/office/role filters, search and Ask retrieval, home-page activity, lineage, the sitemap and summary generation. Its addresses redirect to the kept document, which says where else it was filed and links each copy's source when the source may be shown. Links to a copy count for the kept document.

## Workflow

1. `npm run duplicates` proposes groups (same kind, session and title; at least 0.9 word overlap with the copy to keep) and writes `docs/research/document-duplicates/proposals.md` plus a config snippet. Same-titled files with different wording are listed as versions and never proposed. Constitutions and bylaws are left to `lib/editions.ts`. No Drive requests or model calls.
2. Read each group, then copy the approved ones into `config/document-duplicates.ts`.
3. The next sync applies the list (`duplicates` step, before `references`), or run `npm run duplicates -- --apply` and then a sync to rebuild references and caches. Removing a group shows its copies again.

The copy kept is, in order: the one the site formats as legislation, a native document over a PDF, a filed copy over one reached by a link, then the lower Drive file ID.

Apply the additive migration (`npx prisma migrate deploy`, which `vercel-build` runs) before running the updated app or `--apply`. Check with `npm run check -- duplicates`.
