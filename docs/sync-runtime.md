# Sync runtime and summary failures

The manual sync includes News-Letter crawling. The scheduled Drive sync does not;
News-Letter has its own cron. The sync and summary routes declare a 300-second
maxDuration (`SYNC_FUNCTION_LIMIT_SECONDS`, the Pro limit); the newsletter
route keeps 60. A slice starts new work for 120 seconds and leaves the rest for
a unit already under way, the checkpoint and the hand-off. At 60, a
minutes file's Drive history (Drive allows about one revision export every 8
seconds) was killed partway every hour and never saved. The CLI newsletter
default remains four minutes.

## Runs are worked in slices

A full Drive pass takes two to three minutes, and more with summaries, so it is
not left to one invocation. `lib/sync-run.ts` stores a run as a sequence of steps on its SyncRun
row: the walk, ingesting changed files, following links, each whole-corpus
pass, the search index, then summaries, sections, and pruning. The walk's file
list, each step's cursor, and the running counts live on the row as well,
because the next slice is usually a different process.

Each invocation claims the run with a lease, starts new work for 120 seconds
(`SYNC_SLICE_BUDGET_MS`; 40 under the old 60-second limit), checkpoints after every file or pass, and leaves the
rest of its limit for the unit already under way. If work remains it hands the
run on by POSTing to `/api/sync/continue` with `Authorization: Bearer
$CRON_SECRET`; that route answers at once and does its slice after responding.
In production the hand-off goes to `VERCEL_PROJECT_PRODUCTION_URL`, not the
origin the slice was invoked on: Vercel Cron arrives on the deployment's
`*.vercel.app` hostname, where Deployment Protection answers the function's own
POST with 401 (runs of November 24–25, 2026 stalled after one slice this way).
The production domain is behind the firewall's Bot Protection, which challenges
the function's POST (user agent `node`) with 429. The custom firewall rule
"Sync hand-off bypass" (POST to `/api/sync/continue` with an `Authorization:
Bearer` header → Bypass) lets it through; the route still checks the secret.
Removing that rule, or renaming the route, stalls every run after one slice
again (runs of December 2–3, 2026 did). Previews and local runs keep their own origin. The hand-off
follows only same-origin or apex/www HTTPS redirects, explicitly retaining
authentication; automatic cross-origin redirects drop the bearer header.

- `/api/cron/sync` and the Request sync button start a run and return. The
  button then polls `GET /api/sync?run=<id>` for progress.
- A slice the platform kills loses only the unit it was on. Its lease expires
  after 315 seconds (the function limit plus 15) and the run resumes from the last checkpoint.
- Vercel's recursion protection forwards the originating `x-vercel-id` on the
  function's own fetches and answers a long enough chain of self-invocations
  with HTTP 508 (Loop Detected). Runs of November 15–26, 2026 got only 1–15
  summaries before the chain was cut, then waited for the next daily cron. A
  508 is not retried: the same chain gets the same answer. The 120-second
  budget makes each hop do three times what a 40-second one did (December 3,
  2026: a chain reached the 508 after about five hops).
- `/api/cron/resume` is listed in `vercel.json` once per hour (Hobby allows
  each cron job only once a day). It resumes the oldest stalled run as a fresh
  chain, never starts one, and does nothing while any run is live, so the
  daily Drive pass and the 25-summary allowance are unchanged.
- A run with no live lease and no checkpoint for two minutes has lost its
  hand-off. The hourly resume cron, the next button press, or a start cron
  resumes it; the button nudges it once while polling. A run stalled for three hours is abandoned and a new one starts,
  except at the summary step: its considered IDs and attempt budget survive until
  the next trigger resumes it. Daily crons must not reset this queue every day.
- Hand-offs retry transient network errors, HTTP 429, and server failures once,
  with a five-second timeout per attempt. A final failure is saved on the run
  and thrown, leaving the checkpoint resumable and the failure observable.
- A file that is started by three slices in a row without finishing is passed
  over so the rest can land; the run still succeeds and names it in `error`.
  Any other step that does the same fails the run.
- Without `CRON_SECRET` (local development) there is nothing to authenticate
  the hand-off with, and no time limit, so slices run back to back in-process.
- `npm run sync` works the same steps in one process with no budget.

Unchanged Drive files refresh metadata with six bounded workers. Changed content
and contributor identity resolution stay sequential. Linked Drive metadata reads
also use bounded workers; directory category, email, and seat lookups are loaded
once per session rather than once per person.

Summaries run before page sections, with a fresh slice. Each result
checkpoints the considered document IDs and the attempt count. Further slices
exclude those IDs, so a failed document cannot monopolize a run. The existing
25-attempt allowance applies across all slices, not afresh in each invocation.
A request is only started with at least 30 seconds left and is aborted at the
slice deadline. Successful summaries are cached; unchanged model-generated
“nothing substantive” verdicts are cached too. Remaining backlog stays queued
for the next run. Sections get a separate slice after summaries.

The independent summary cron now starts a leased summary-only run using the
same continuation route, or resumes a stalled existing sync. It never starts
an overlapping worker while a sync is live. No schema change or Fluid Compute
is required. The manual CLI keeps its unbounded summary deadline.

An OpenAI 429 with insufficient_quota or credit_balance_exhausted is a billing
failure, not request throttling. Section and summary queues stop on that error,
and summary logs include the provider's reason. A failed refresh leaves a prior
nonempty summary stale and visible; documents without a summary remain failed.
Ordinary Drive throttling retains the Drive retry/backoff behavior.

A measured unchanged-source archive pass on October 14, 2026 took about 54 seconds:
ingest 5.1s, linked files 7.0s, directories 3.5s. The preceding user-provided run
had about 131s of archive work (160s including CLI-only work). On November 8 the
walk alone took about 9 seconds for 1,190 files from a local machine. Each slice
logs `sync phase <step>: <ms>`, and the run's `state.summary.timings` sums them.

Newsletter budgets are checked between articles; search requests, crawl delays,
retries, and in-flight work can still exceed the budget. Large ingestion and
backfill jobs should run through the CLI outside the serverless time limit.
