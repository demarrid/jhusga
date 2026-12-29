# Release review on the local host

Keep review files under `.archive-local/` and approval settings in the local
server environment. Never commit these values. Only the operator should have
access to review files and backups. Document the reviewer, scope, authority,
date and decision privately. Keep sensitive data out of issue trackers.

## Archive

1. Review local originals, OCR, filenames, links and surrounding pages.
   Hold personal forms, payments, private correspondence and individual cases
   unless specifically cleared. Publish a decision or aggregate where feasible.
   Check whether the provider account and data class are authorized before
   allowing an external request. Do not send restricted records for screening.
2. The vision and formatting commands hold unknown requests locally.
   The vision report lists a `reviewDigest` for held requests. Formatting
   progress lists a `held` digest. Approve reviewed requests individually
   using `ARCHIVE_VISION_APPROVALS` or `ARCHIVE_FORMAT_APPROVALS`, then rerun.
   Values are comma-separated. A changed request needs a new decision.
   Approval of external processing conveys no right to publish.
3. Run the import without `--apply` first. Read the pending report and compare
   the final redacted transcription, title and flags with local evidence.
   Sync and refresh commands also report held digests. Only add a digest to
   `ARCHIVE_PUBLICATION_APPROVALS` after clearing that particular text.
   Rerun the original command. An approval permits normal processing, including
   indexing and AI-derived summaries. An existing record keeps its earlier
   published text during a hold. Review the existing edition separately.
4. A historical import can have a private source hold even when its
   transcription is public. Keep `.archive-local/source-holds.json`, a JSON
   array of document UUIDs, on the local host. Missing or unreadable index
   withholds historical originals. The initial index covers 792 distinct IDs
   from the local publication reports with sensitivity flags. Remove an ID
   only after checking every file in its source family. Pending and withdrawn
   copies, sensitive revisions and suppressed originals independently block
   redirects. Use [reviewed PDFs](source-redaction.md) for sensitive originals.
5. Use `node --import tsx scripts/review-image.ts IMAGE_ID` to prepare one
   local image. Check the pixels, every frame, metadata, rights and alternative
   text. Withhold anything uncertain. Only copy the reviewed `id:digest`
   from its review file into `ARCHIVE_IMAGE_APPROVALS` (comma-separated).
   The image endpoint checks the bytes, MIME type, version and alternative
   text again. Remove the entry to revoke and restart the local host.
6. For an incident, stop serving the affected material, restrict originals
   with their owner, preserve minimal evidence privately and review summaries,
   search answers, historical versions, caches and backups. Review access,
   dates, recipients and notification duties with counsel. Never restore an
   old backup directly into the public site without replaying withdrawals.

## Forum

Reports go privately to the corrections mailbox. Check that it is monitored.
For immediate danger, contact emergency services. Moderators can remove
material directly on the thread. Give a brief private reason. Review held and
removed text only in the signed-in moderator queue. To share a partial record, select passages
to redact and choose the rule category. Screening suggestions can miss names
or reveal someone through context. Read the public preview for safety and
fairness. Leave the submission fully private when in doubt. Approval publishes
only the redacted body and category alongside the log decision and time.
Withdraw or replace the copy from the same queue. Publishing the full original
restores the discussion and clears the copy. Check the title, byline, entire
post and any replies that would become visible before restoring.

## Verification

Run `npm run check -- public-release forum-privacy source-redaction document-media archive-cache`
and the Python archive pipeline checks. The aggregate-only inventory is
`node --import tsx scripts/privacy-inventory.ts`. It performs a read-only
database query. Pattern counts cannot prove a disclosure or its absence.

Use the local host rebuild workflow after changing release controls. Verify
signed-out responses at the origin and public hostname, including the
serialized listing, old versions and moderation log. Purge any independently
cached copies at the configured edge. Already downloaded files cannot be
recalled. Recheck from a fresh session before closing a report.
