# sgaarchives.org

This repository contains the code for an **unofficial**, independent archive of the Student Government Association at Johns Hopkins University. It is not run, reviewed or endorsed by the SGA or the University. The open-source nature of this project is a commitment to transparency regarding informational flow as well as security and privacy. 

The official website, hosted on CampusGroups, is available here: [https://jhu.campusgroups.com/sga/home](https://jhu.campusgroups.com/sga/home). While it (usually) serves the main necessary functions an SGA website should have, CampusGroups is less corrigible than a site of its own; hence, this repository.

The content below, as well as the vast majority of this repository's backend, was generated using Opus 5 and 6 Astra.

## Architecture

Minutes are credited to the owner of the published file. Credits from Google
Drive edit history are switched off; see [docs/drive-revisions.md](docs/drive-revisions.md).

SGA governing documents live in Google Docs, inside a master folder that changes
every year. Because legislation mutates by amendment, any claim this site makes
about how the SGA works has to be traceable to a specific passage of a specific
document, and has to stop being trusted the moment that passage changes.

The pipeline that enforces this runs once a day:

1. **Walk the Drive folder** (`lib/drive.ts`). Recurses the master folder,
   exports each Google Doc as markdown, and extracts text from uploaded Word
   documents and PDFs. Nested `Nth SGA Master Folder` folders are recognised as
   archives and tagged with their session number, including the ones filed as
   shortcuts rather than as folders -- the 112th holds the 111th that way, and
   following shortcuts is the difference between having that session and not.
2. **Follow links** (`lib/sync.ts`, `lib/links.ts`). Agendas mostly list Drive
   and SharePoint URLs. Those targets are ingested if they can be read.
   A linked-in file is dated and placed by what it says about itself
   (`lib/identity.ts`): the caption first (`S.B.26-27`, `S-B.114.09.08.2026-1`),
   then the date it states. The folder of whichever agenda linked it is the last
   resort, so a report on the 2018/2019 referendum stays the 106th's work rather
   than becoming the 113th's for having been cited. SharePoint files need Graph
   credentials when the share is not public (see `.env.example`).
3. **Sync** (`lib/sync.ts`). Compares each export's hash against the stored
   copy. Unchanged documents are skipped; changed ones get a new
   `DocumentRevision` and their citations are re-anchored.
4. **Generate** (`lib/generate.ts`). Asks a model to answer a fixed question
   from the documents and to quote its evidence. Every quote is checked to
   appear verbatim in the source before the answer is stored; quotes that do not
   are discarded. Only current-session documents are eligible, so repealed
   language is never described as current law.
   The same step restates each document on its own (`lib/summarize.ts`) for the
   summary shown beside it, under the same verification and a per-run budget,
   so a new document is summarised by the run that ingests it rather than
   whenever somebody remembers to ask for one.
5. **Index** (`lib/passages.ts`, `lib/search.ts`). Splits each document at its
   own headings into passages and indexes them for full-text search, which is
   what lets a question find the clause that answers it rather than the file
   that mentions the word.
6. **Render**. Pages read cached sections and never call a model on request.
   The one exception is a question nobody has asked before; see below.

### Asking the archive a question

`/documents` takes a question in the reader's own words. Postgres full-text
search over passages picks the evidence, and a model is asked to answer from
that evidence alone. The answer goes through the same verification gate as
everything else: quotes that are not in the document are dropped, and an
answer with no surviving quotes is never shown.

Unqualified questions search across sessions and document types. Explicit
questions about current rules prioritize the latest governing editions without
excluding older minutes, decisions, or other context. Governing passages carry
edition labels so an older rule is not presented as current law. A failed answer
means the retrieved excerpts were insufficient, not that the archive has no answer.
Matching more of the question takes priority over repeating a generic word:
"What motions has Aarshi made" retrieves minutes naming Aarshi ahead of motion
handouts, including minutes that use "moved" instead of "motion".

The retrieval half is deterministic and costs nothing, so the documents that
matched are shown whether or not the model produced anything -- a deployment
with no `AI_API_KEY` still has a working search. Answers are cached against a
normalised question and the content hashes behind them, so the same question
is answered once, and an amendment expires it rather than leaving it wrong.

### Documents anyone can edit

Some files in the master folder are shared as "anyone with the link can edit".
That is usually an accident, and it means the text this site republishes can be
rewritten by a stranger. The sync asks Drive, unauthenticated, whether it could
edit each file, and stores the answer -- so the signal is what an anonymous
outsider can actually do, not what the SGA meant to allow. The answer is
rewritten on every run, including for files whose text has not changed:
tightening a share to suggestions-only does not touch the file's modifiedTime,
and the warning has to come down when the hole is closed or it stops meaning
anything.

Sharing permissions inform the reader. The sync applies the same publication
rules to every file of a given kind. It archives each text revision and holds
guiding-document edits for verification against an adopted amendment. Other
edits publish; a version that removes a large share of the previous text
(thresholds by document kind, never for working documents) carries a notice
linking to the version before it. Review held revisions with `npm run review`.

### The forum, and what it does not keep

`/discussion` is anonymous, and anonymous against whoever holds the database
rather than merely against other readers. Posting needs a Hopkins address,
which is mailed a code through Resend, checked against an HMAC, and then gone:
what persists is a session row saying somebody at Hopkins signed in, with no
record of which address, and an anonymous post has no author column at all.
Officers are the exception, opt-in per post, because a senator posting as a
senator is on the record.

Rate limiting works without identity for the same reason. `lib/ratelimit.ts`
keys a counter on an HMAC of the action, the caller's network coarsened to a
/24, and the window, under a salt mixed with the UTC date. No address is
written down, the key stops being computable at midnight, and `RateBucket` has
no column pointing at a post -- so "which posts came from this address" is not
a query anyone can write. It is imprecise on purpose: it exists to stop
somebody posting every ten seconds, not to make evasion impossible.

Screening (`lib/moderate.ts`) holds a flagged submission back instead of
publishing it, and announces the hold in the same request: a row goes into
`ModerationAction` naming what was held and why. So the text waits and the fact
that it is waiting does not. `/discussion/moderation` carries both the held
queue -- readable, so the hold can be checked against what was written -- and
every decision since. A moderator ends a hold by publishing it or upholding it
under their own name; either way it leaves the queue and enters the log.

Two things withhold content and they are kept distinct by `hiddenBy`. A
screening hold is a model's guess nobody has checked, so it stays out of the
listing entirely. A moderator's decision has a person behind it, so it stays
listed and readable behind a click, where it can be argued with. Every failure
path in screening -- no key, model down, malformed reply -- posts unscreened.

There is no author-side delete, which is a rule and not a gap. Where nobody is
named, withdrawing your own words means being able to say something about
somebody, let it be read, and then remove every trace that it was said. Posts
come down only through a moderator, so every removal is one somebody signed
their name to.

### Why the citations survive amendments

A citation is a byte range into a document's stored text, not a copy of it. When
a document changes, `lib/anchor.ts` searches the new text for the quote and
moves the range. If the quote is gone -- the clause was amended away -- the
annotation is marked orphaned and every section citing it is marked `stale`, so
the site can say "this is being rechecked" instead of quietly asserting
something no longer true.

Normalisation lets a quote survive reformatting (whitespace, smart quotes,
markdown emphasis) while still refusing to guess: a short quote appearing more
than once anchors to nothing rather than to the wrong place.

The same constraint is why spreadsheets are turned into tables at render time
rather than at ingest. `lib/render.ts` parses the stored CSV into cells that
each remember the range of the original text they came from, so a roster reads
as a table while a citation still indexes into the export exactly as Drive
produced it. Rewriting the stored text into a markdown table would have been
easier and would have moved every offset in the document.

### How a document is dated

Drive's `createdTime` is the day somebody copied a template, so it is the answer
of last resort. `lib/identity.ts` reads the date the document states about
itself, in this order: the clause it was written to be quoted on ("presented for
first reading this 8th day of September in the year 2026", "enacted this 22nd
day of April"), the date in its own caption (`S-B.114.09.08.2026-1`), the date in
a meeting's filename, and finally the byline under its title. Where a bill
carries several clauses the furthest it got wins, so an enacted bill is filed
under the day it was enacted and a bill that only ever got introduced under the
day it was introduced.

That date is stored on the document (`datedAt`, written by `recordDates` in
`lib/sync.ts`) rather than worked out on read, because the listing and the
date-aware search order by it and neither can afford to load every document's
text to find out.

### The other source: what the newspaper wrote

Everything above is the SGA's own paperwork. It has a gap that no amount of
Drive-walking will close: the SGA keeps almost nothing before about 2019, and
what it kept says only what it decided, never how that landed. The Johns Hopkins
News-Letter has covered the same body since it was called Student Council, and
its online archive reaches back to 2001.

So `lib/newsletter.ts` reads it. Each of three phrases -- "sga", "student
government", "student council" -- is searched a calendar year at a time, and
`lib/coverage.ts` stores what comes back as a document of kind
`newsletter.article`, dated by the paper's own byline and filed to the session
that date falls in.

Two things about that search decide the shape of the code. It caps a query at
1000 hits and reports the cap as though it were a count, so a query spanning the
whole archive cannot be enumerated and every search is fenced to one year. And it
matches loose stemmed words across an entire page, including the navigation that
says "Student Government" on every article the paper has ever published -- so
what it offers is a candidate list and nothing more. Two thirds of what it offers
for one year turns out to use none of the three phrases. The archive re-checks
every article against its own fetched text, keeps only what passes, and writes
the phrases that passed to `matchedPhrases`, which the document page prints. An
article the archive read and refused goes in `NewsletterMiss` so that the next
run does not spend a request rediscovering it.

**An article is a secondary source and the site never presents it as an SGA
record.** It cannot source a claim about how the SGA works (`AUTHORITATIVE_KINDS`
excludes it), it is not diffed against other sessions, its headline is shown
exactly as printed rather than rewritten into the SGA's house style, and it is
never paired with a meeting -- "SGA discusses transportation services" reads as
minutes of that meeting to every rule in `lib/meetings.ts`,
which is why `SECONDARY_KINDS` in `lib/kinds.ts` exists and why those rules
refuse it outright. It does get the plain-language summary every document gets,
under the same verification, but written to its own prompt in
`lib/summary-prompt.ts`: an SGA record is restated as fact, and an article is
attributed to the reporting that carried it ("the News-Letter reported that the
Senate approved ..."), because stated as fact a reporter's sentence becomes the
archive's own claim about what the SGA did. The document page says in as many
words that the paper published it, the SGA did not write or approve it, and which
phrase is why it is here.

`robots.txt` asks for a ten-second crawl delay and `config/newsletter.ts`
honours it, which is the one fact that shapes operating this: a full backfill is
hours of wall clock, so runs are budgeted and resumable rather than exhaustive.
An article already stored is never fetched again, so a settled year costs six
search requests. A manual `npm run sync` runs the same recent-years pass after
it finishes with Drive, so a new article is noticed without waiting for the
nightly job. That nightly job is its own cron route (`app/api/cron/newsletter/`)
rather than a step inside `/api/cron/sync`, because a job bounded by somebody
else's crawl delay cannot share a five-minute function with one that has to
finish. Reaching 2001 is `npm run newsletter -- --backfill`, or
`npm run sync -- --newsletter-backfill`.

The daily newsletter check runs at 06:30 UTC, before the Drive and summary
jobs. It resumes from a persisted last completed check (yesterday on the first
run), skips articles already processed, and fetches at most two new
candidates per run. Search, crawl delays, response bodies, and retries share
a 40-second network deadline; the route retains a 60-second maximum to leave
headroom for database writes. Completed search result counts avoid an extra
request for an empty page. A budget-limited run reports `budgetReached` and
retains the checkpoint so subsequent days retry the remaining candidates. Failed
searches, unreadable articles, and truncated results also retain the checkpoint.
The search uses calendar dates, so it includes the day of the last check; already
processed articles are skipped. The checkpoint migration runs during deployment.
Recover an existing gap with `npm run newsletter -- --since 2026-10-27`.
This one-time range leaves the daily checkpoint unchanged. Older gaps can also
use a manual year-specific run or backfill.

Public article pages show the generated summary and a link to the original
News-Letter article, without the article body or citation quotations. Source
text is still stored internally for summary generation and verification.

The search is not restricted to the paper's `Archives` tag. That tag is the
digitised print section and ends around 2012; the year-fenced queries include
those pages and everything published online since. Natural-language search
reads the articles too: they stay eligible even when the question is about the
rules now, because reporting is not a superseded edition of the constitution.
They are still attributed as reporting, never as an SGA record.

### The third source: the university's own paper

The Johns Hopkins Gazette, the administration's newspaper for faculty and staff,
was online from 1994 until it closed in 2015, and it reported the Student
Council's elections and budgets from the other side of the table. It is held
exactly as News-Letter articles are -- kind `gazette.article`, in
`SECONDARY_KINDS`, summarized to its own prompt ("the Gazette reported that ..."),
with the body withheld from the public page and a link to the live JHU copy.

It is read from the Internet Archive's Wayback Machine, not from JHU. The
Gazette's search is a Google box under a `robots.txt`-forbidden `/search/`, and
every JHU host that serves it (`pages.jh.edu`, `gazette.jhu.edu`,
`hub.jhu.edu`) answers an honestly identified crawler with a Cloudflare 403. The
archive does not disguise itself to get past that. `lib/gazette.ts` lists each
year's captured articles from the Wayback CDX index -- the paper lived on three
sites in three templates, and one article captured under several hosts is one
key -- fetches each capture's raw bytes, and runs the same phrase test as the
News-Letter on the article's own text. `lib/gazette-coverage.ts` stores what
passes through the shared `storeSecondaryArticle` in `lib/coverage.ts`, and
records refusals in `NewsletterMiss` under the `gazette:` prefix. The stored
text ends by naming the capture it was read from.

There is no search to narrow the candidates, so every article is read: roughly
twelve thousand over 1994-2015, at four seconds a request
(`GAZETTE_REQUEST_DELAY_MS`). `npm run gazette` works oldest year first and stops
at its article budget (400 by default, `--all` for none); anything stored or
refused is skipped next time, so repeated runs finish the backfill. There is no
cron: the paper is not publishing any more.

### Layout

| Path | What lives there |
| --- | --- |
| `config/sga.ts` | **The yearly change surface.** Master folder ID, session number, folder exclusions, walk limits. |
| `config/newsletter.ts` | The other source: phrases searched for, crawl delay, per-run budget, earliest year. |
| `schema.prisma` | Documents, revisions, annotations, generated sections, citations, sync runs, affiliates. |
| `lib/` | The pipeline: `drive`, `sync`, `generate`, `ai`, `anchor`, `kinds`, `lineage`, `diff`, `sections`, `passages`, `search`, `integrity`. |
| `config/gazette.ts` | The third source: Wayback hosts per era, skipped departments, request delay, per-run budget. |
| `lib/` (the paper) | `newsletter` (reads jhunewsletter.com, no database) and `coverage` (stores what it read). |
| `lib/` (the Gazette) | `gazette` (lists and parses Wayback captures, no database) and `gazette-coverage` (stores what it read). |
| `lib/` (forum) | `login`, `ratelimit`, `moderate`, `resend`, `prune` -- the only modules that touch identity, and the reason each keeps so little. |
| `config/` | Everything meant to be edited: `sga`, `search`, `office-hours`, `forum` (categories, limits), `integrity` (large-removal thresholds). |
| `server/` | Internal data modules and server actions the pages read: `documents`, `sections`, `archive`, `search`, `community`, `auth`, `forum`. |
| `app/(components)/` | `SourceChip`, `DocumentViewer`, `DocumentDiff`, `CitedProse`, `NaturalLanguageSearch`, `SignIn`, `NewPostForm`, `ReplyForm`, `ModerationControls`. |
| `app/api/documents/` | Public document pagination endpoint. Keep internal modules in `server/`: Vercel treats root `api/` files as functions, which can shadow this route. |
| `app/api/cron/sync/` | The daily job, guarded by `CRON_SECRET`. Scheduled in `vercel.json`. |
| `app/api/sync/` | The same job, started by the Request sync button on the documents page. Off with `MANUAL_SYNC_ENABLED=false`; one run at a time, a cooldown after each, and a per-network limit. |
| `app/api/cron/newsletter/` | The daily News-Letter pass, same guard. Separate because it is budgeted, not finite. |
| `scripts/` | `sync` (manual run: Drive, then recent News-Letter coverage; supports `--dry`), `newsletter`, `review`, `prune`, `seed.demo`, and the `*.check.ts` suites. |

### Historical documents

Past sessions' folders are ingested and kept, but excluded from generation.
`lib/lineage.ts` derives a key that collapses the same document across sessions
("SGA Constitution" and "113th SGA Constitution 2025-2026" share one), which is
what makes `/documents/<id>/compare` able to diff them.

### Commands

```sh
npm run dev          # develop
npm run sync         # Drive, then new News-Letter coverage; --dry to walk without writing
npm run reprocess    # re-parse stored text (people, dates, links); no Drive walk
npm run newsletter   # News-Letter coverage; -- --backfill for every year, --dry to search only
npm run gazette      # Gazette coverage via the Wayback Machine; -- --year Y, --dry to list only, --all for no budget
npm run summarize    # restate the documents a sync left over; -- --force to redo
npm run search       # -- --index to build the search index; -- "a question" to try it
npm run review       # changes the sync held back; -- --show/--approve/--reject <id>
npm run prune        # drop expired sessions, sign-in codes, and rate buckets
npm run seed:demo    # plausible fixtures, no API keys needed; -- --clear to remove
npm run check        # anchoring, archive/diff, and database integration checks
npm run db:migrate   # apply schema changes
```

Copy `.env.example` to `.env` before any of these. The database is Postgres: the
app connects through the provider's pooled endpoint in `DATABASE_URL`, and
migrations use its direct/session endpoint in `DIRECT_URL`. `.env.example`
shows Prisma Postgres endpoints.

Node 20.19 or later, and 22.12 or later on the 22 line, as `engines` in
`package.json` says. That is Prisma 7's own floor and not a preference: the
Prisma CLI `require`s an ES module, which earlier releases of Node refuse, so
`prisma generate` and `npm run db:migrate` fail outright on 20.18 while the
app's own code runs fine.

## Contributions

thanks to hari for visual design (i added some things)

thanks to opus 5 for burning a hole in my wallet

thanks to cursor for aggressively trying to switch to grok

thanks to archives for existing

## Guidelines to Adhere To

nothing is binding, since the official website is still [https://jhu.campusgroups.com/sga/home](https://jhu.campusgroups.com/sga/home)


### Evidence-based archive automation

Scheduled and manual syncs now run two bounded verification passes. Install the
additive evidence tables with `npx prisma migrate deploy` before deploying the
code; missing tables disable automatic decisions rather than publishing without
an audit.

**University administrators.** Titled mentions such as “Dean Martin” are kept
separate from SGA surname matches. A narrative mention is labeled “Mentioned”,
not “Present.” For ambiguous university names, the configured AI provider
performs a web search; only the public name/title, document date and fixed topic
keywords leave the archive. The surrounding minutes and document ID are not sent.
Directly checked identities require exact quotations independently fetched from
official JHU domains and compatible name/title/context. When every cited page is
unavailable, recent mentions may instead use the provider's answer-level web
citations corroborating the same identity on two distinct official university
hosts. This fallback is explicitly recorded as `provider-cited`, not directly
verified; model-written URLs or a list of consulted search results are insufficient.
Older/undated mentions still require directly fetched period evidence. A current
directory never creates a standing university-office relationship in the archive.

Every result, including an inconclusive search, is cached against the document,
mention, context and date in `AdministratorLookup`. No global surname alias is
created. Each sync permits four new lookups within a shared 90-second search
budget, with an additional process hourly cap. A persisted scan cursor revisits
unchanged minutes throughout the archive. Positive results expire after 30 days,
negative results after seven days, and provider failures after 15 minutes.
Manual contribution corrections are preserved.

```sh
# Read-only search links and source lines:
node --env-file=.env --import tsx scripts/lookup-people.ts DOCUMENT_ID
# Run the bounded lookup and update verified contributor identities:
node --env-file=.env --import tsx scripts/lookup-people.ts --resolve DOCUMENT_ID
# Advance the bounded backlog scan:
node --env-file=.env --import tsx scripts/lookup-people.ts --resolve
```

`ADMINISTRATOR_LOOKUP_ENABLED=false` disables network searches.
`ADMINISTRATOR_LOOKUP_MODEL` optionally selects a search-capable model within
the configured provider. OpenAI uses the
[Responses web-search tool](https://developers.openai.com/api/docs/guides/tools-web-search);
Anthropic uses its native search tool, and Gemini uses grounded search. A
provider response without direct institutional source URLs and adequate evidence
remains unresolved. OpenAI and Anthropic answer citations support the fallback;
Gemini responses without mapped answer-level citations use direct verification only. No bill/resolution credit label uses these lookups.

**Governing amendments.** Any changed Constitution or Bylaws text starts held.
After ingestion, the review searches the complete archived evidence set for
same-session amendment bills, including combined amendments. Explicit final
Senate status in Bill Voting Records is preferred; Senate minutes supply missing
evidence. Committee recommendations, referral votes, first-reading “Passed”,
future/undated results, ambiguous title matches and contradictory outcomes cannot
clear a revision.

Passage must also be tied to an archived bill version. Date-only votes cannot
order edits made on the same day. A usable snapshot has a modification timestamp
before the passage day and was observed after that day; an old draft seen only
before the vote does not qualify. No Drive revision history is fetched.

The matcher replays explicit quoted replacements, insertions and deletions, or
labeled Current/Proposed table rows, including balanced redlines and separated
provision blocks. The entire resulting text must equal the held revision after
limited Markdown/whitespace normalization. Unexplained changes, overlapping
instructions, unsupported layouts, ambiguous anchors, conditional effective
provisions and conflicting replacements stay held for review. This is a
conservative automatic-clearance path, not a general semantic rewrite engine.

Decisions retain source IDs, hashes, dates, exact vote quotations, bill version
and amendment instructions in `AmendmentClearance`. Before publication, a
serializable transaction rechecks the baseline, held revision and full evidence
set. Publication marks summaries stale and refreshes contributors, passages and
citations. Interrupted derived-data updates resume on a later run. Changed
evidence invalidates the cached decision even if the governing source itself did
not change.

```sh
# Preview decisions without writes or publication:
npm run review -- --auto --dry
# Run automatic review (only fully verified revisions are published):
npm run review -- --auto
# Restrict either command to one held document:
npm run review -- --auto --dry --document DOCUMENT_ID
# Inspect its diff and latest evidence audit:
npm run review -- --show DOCUMENT_ID
```

The reader notice describes the previously published text and the latest check;
it does not claim the edit was never ratified or the baseline was verified
adopted. Existing unsupported office relationships are not deleted automatically.
