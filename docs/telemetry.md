# Aggregate usage metrics

Set TELEMETRY_ENABLED=true in Vercel and redeploy. The existing vercel-build
command applies the new migration. No deployment or live migration is performed
by editing this repository. Local commands need the same flag to record their
work. DATABASE_URL must point to the intended database.

Counts are filed under the environment TELEMETRY_ENVIRONMENT names, or failing
that VERCEL_ENV: production, preview, or local when neither is set. A
deployment without VERCEL_ENV needs TELEMETRY_ENVIRONMENT=production, or its
counts are filed as local and the default report leaves them out. Commands run
with the same .env then count as production too, which they are when they use
its database; their source is still "local". Some production counts from
December 10, 2026 are under local, saved before the setting was added.

Run from your computer, using the existing .env credentials:

    npm run metrics
    npm run metrics -- 30
    npm run metrics -- 7 preview
    npm run metrics -- 7 local

The default report covers seven UTC dates including today (partial), production
only. Output is daily totals grouped by metric, source, route and request kind.
It reads the database directly, not Vercel logs. No public reporting endpoint.
scripts/telemetry-report.ts remains a legacy JSON log importer for old exports.

## What the metrics mean

- request: no longer collected since December 3, 2026. It was counted in
  proxy.ts, which had to match every page to do it; on Fluid compute that turned
  each CDN cache hit into a function invocation and kept an instance alive,
  most of the Vercel bill. Older rows remain in reports. For traffic, use
  Vercel's request logs (`vercel logs requests`) or daily-browser.
- database: ORM operation counts, failures, summed milliseconds; separates
  application, sync and local work. Not provider-billed SQL counts. Writes and
  reads made by the metrics system itself are excluded, but still cost database
  resources. Concurrent query durations do not equal wall-clock duration.
- daily-browser: an approximate daily count of browser profiles with JavaScript
  and local storage. The browser stores only the last UTC date counted, no
  random ID. The date is never transmitted; the endpoint receives an empty POST.
  Web Locks prevent same-profile tab races when supported. One browser can be
  used by several people; one person can use several browsers. Clearing storage,
  races on browsers without locks, or automated JS clients can overcount;
  blocked JS/storage, privacy signals and network failures can undercount.
  NOT unique people; do not sum into monthly unique visitors.

Bot labels are self-declared and spoofable. Unknown is not a human classification.
Daily-browser is a reach proxy, not verified human traffic. The public endpoint
can be inflated deliberately and is not used for billing or access control.
No cookies, IDs, IPs, accounts, raw user agents, URLs, document IDs, search terms,
referrers, query contents or browsing histories are stored. No fingerprinting.
DNT and GPC suppress audience counters (server headers and browser signals).
Database health counters remain on without any per-request/visitor identifiers.

## Storage, batching, reliability

TelemetryQuarter holds 15-minute aggregate rows; TelemetryHour retains legacy hourly data.
TelemetryBatch holds random server batch IDs solely for idempotent retries;
they do not identify clients. One parameterized SQL statement atomically records
a batch receipt and increments all its counters. Duplicate batch retries do not
increment again. Parallel instances add atomically rather than overwriting.

Each instance accumulates counters and writes them at most once a minute: after
a response when a minute has passed since its last write, at 100 operations,
every 60 seconds in active processes, and on clean local exit. Flushing after
every response made each request a billed database operation of its own, a
large share of the total. Counts made since an instance's last write are lost
if it shuts down first, so the totals undercount slightly.

Pending failures are retained for up to 10 minutes while the process survives.
Buffers are capped at 500 aggregate keys plus one in-flight batch. Crashes,
timeouts and long outages may lose counts; this is not a billing ledger.
Local applications that force process.exit must explicitly await flushMetrics.
The daily-browser endpoint acknowledges the database write; no identifiers or
client event log are retained.

Existing sync work prunes aggregates older than 90 days and batch receipts older
than 2 days, at most once daily per process. If sync stops, cleanup is delayed.
Keep the sync cron running. Reports are restricted to the last 90 dates.
Database backups and provider/security logs have separate retention controls.
These metrics are for capacity planning and coarse reach, never advertising,
personalization, user scoring, identity reconstruction, or access restrictions.

Failed saves use instance-local exponential backoff: 60 seconds, 120 seconds,
240 seconds, then at most one attempt per 300 seconds until a save succeeds.
Warnings contain only a fixed error category and retry delay; no raw database
error, query text, connection details or visitor data. Separate instances can
each emit a warning. A successful save resets the backoff.

Diagnostics also include an allowlisted error type and bounded Prisma/SQLSTATE
codes, including codes nested under driver-adapter causes. Raw error messages,
metadata, SQL and connection strings are still excluded.


## Time-series export

    npm run --silent metrics -- 1 production 15m > metrics.jsonl
    npm run --silent metrics -- 7 production hour

The fourth argument is 15m, hour, or day (default day). JSON lines on stdout
contain bucketStart as an ISO UTC timestamp; explanatory notes go to stderr.
New collection rounds to :00, :15, :30, :45. The bucket width is independent
of save frequency: this does not add a per-request timestamp or change flush
timing. Finer buckets can create up to four times as many aggregate rows.

Apply the new migration before starting the updated application. Old hourly
data remains available in hour/day reports but is excluded from 15m reports,
rather than falsely assigning a full hour to its first quarter. The current
bucket is partial; missing buckets are not proof of zero traffic.
Daily-browser counts in a quarter mean first counted appearances that UTC day,
not all active browsers or simultaneous users during that quarter.
