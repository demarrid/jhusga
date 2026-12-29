# Meeting files

Open `/documents/meeting`. Choose a
`.meeting.json` export from the transcription project, up to 8 MiB. It opens
in the browser. Click **Prose** under a minutes entry to see the supporting
passages. Select one to jump to it, then follow **Raw** the same way.

Use **Edit** for all three views. In desktop Chrome, choose a writable file
in a Drive for desktop folder and allow file changes. Check for **Saved to**
and the filename before switching devices. Wait for Drive to finish syncing.
When file writes are unavailable, reopening the same unchanged file in the
same browser can restore its local draft. **Export meeting** saves all three
views. A Markdown download saves just the current view. Concurrent changes
aren't merged. Export a separate copy if you see a conflict.

## Optional public companion for an archived minutes document

Only use a separate, reviewed file cleared for public release, including the
raw transcript and speaker names. A public Drive file is accessible directly,
even if the site filters some personal information. Never make a private
working file public for this purpose.

1. Upload the reviewed JSON unchanged as a separate public file. Keep it out
   of automated folder imports. Compute its digest with `sha256sum`.
2. Set `SGA_MEETING_FILES` in the local host environment to a JSON map from
   the canonical archive document UUID to the Drive file ID and digest.
   For example, replace all the placeholders in
   `{"document-uuid":{"file":"drive-file-id","sha256":"64-lowercase-hex-digits"}}`.
3. Use the normal local rebuild and refresh the affected document cache
   when adding, replacing or removing a mapping. The latest minutes page
   shows the reader above the original record. Historical versions and
   comparisons keep the archive viewer. A missing file or digest mismatch
   leaves only the archive viewer on a fresh render. A cached page can still
   serve the earlier approved copy until invalidated.

The server uses the existing public Drive reader. No file IDs from visitors
or editor credentials are used. Archive edits stay personal. Visitors cannot
write back to the public source.

## Format and checks

`sga.meeting.v1` stores a stable meeting ID, a save revision, a minutes
outline, and ordered prose and raw rows. Minutes entries cite prose row IDs.
Each prose row cites raw row IDs. Text and speaker edits preserve these links.
The shared editor and base stylesheet come from the transcription project's
`meeting_transcript/meeting-reader.js` and `meeting-reader.css`. Keep the
site-specific styles below the shared CSS when syncing. Run
`node --import tsx scripts/meeting-source.check.ts` to verify public filtering,
the file digest, and both sets of references.
