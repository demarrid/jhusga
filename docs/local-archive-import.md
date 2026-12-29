# Historical archive ingestion

The archive now includes the complete photographed collection and the owner's uploaded past-document folders. Individual HEIC photographs are parts of documents, never separate published records.

## Sources and exclusions

- Photo root: Drive `1y9Pae1O56ZPaSnTMQPTxgABaqD66kzQq`; local `C:\Real\College\2026-2027\SGA\Selections of JHU Student Council Archives-1-001\Selections of JHU Student Council Archives`.
- Past documents root: Drive `154WPl9-3wRYzhjqep7eOEP6BUS9L30_1`; local `C:\Real\College\2026-2027\SGA\JHU SGA Past Documents`.
- Local **Historical Documents** maps to Drive **morris**; **JHU SGA (2015-2016)** to **2015-2016**; **JHU SGA (2019-2020)** to **2019-2020**.
- Exclude **Personal Trainers' Feedback / trainer feedback**. It was intentionally not uploaded. Do not inspect its contents or publish it.
- The root photo ZIP duplicates the photographed collection. Preserve it in the inventory, but do not duplicate its documents.

The archive report's starting-image table defines 86 photo chains, containing 356 images (IMG_2369–IMG_2727, with a numbering gap at IMG_2483–2485). IMG_2368 was visually checked: it shows the archival storage box, not a document, and is retained as collection-overview media. Numbering gaps do not prove missing document pages. Titles and date labels come from the report; dates visible in the transcription may differ and must not be silently reconciled.

Local file matching first uses normalized paths/names and file types. Renamed files are confirmed by MD5 against Drive metadata; ZIP members are materialized only when their bytes match an uploaded source. Source auditing covers every matched past-document file. Keep ambiguous or unmatched files out of publication until resolved.

## Local extraction and approved AI review

Artifacts live in `.archive-local/`, outside Git: originals, raw OCR, source hashes, embedded-text extraction, image-model responses, token usage, uncertainties, review reports, backups, and progress. Never commit these or API keys.

`archive-native.py` extracts Word XML, spreadsheet values, slide text, HTML/CSV and PDF text locally. Scanned pages and image-only sources become vision tasks. Zero/false spreadsheet values are retained. Empty files, theme-only corrupt Office files, and preview-only Apple Pages extraction are explicitly recorded. Full-page image layers are reviewed even if a PDF already contains OCR text. Uploaded form-export ZIPs are read through their CSV contents and flagged for personal/free-text responses; feedback ZIPs remain excluded. Legacy Word reading uses a local `antiword` installation under `.archive-local/tools/antiword`.

The owner explicitly authorized sending archive images, handwriting and OCR—including potentially sensitive material—to **OpenAI's API** using the configured project key/model. `archive-vision.py` uses that connection; `ARCHIVE_VISION_MODEL` may override `AI_MODEL`. Images are supplied at high detail using the [official image-input format](https://developers.openai.com/api/docs/guides/images-vision?api-mode=chat). The prompt treats images as evidence and OCR as an unreliable hint. It requires faithful complete transcription, preserves original wording and edits, excludes background sheets, and marks unreadable or uncertain words rather than inventing plausible text. It does not infer credits, authorship, legislative passage, or dates. No Drive revision-history requests are made.

Vision outputs are cached by original image hash, model, title, orientation and prompt version. Truncated/invalid outputs remain errors, not accepted transcriptions. Duplicate page images with matching titles are reviewed once. Raw local OCR remains intact. Do not run the old raw-OCR reflow script over image-reviewed documents.

## Workflow (WSL, project directory)

Start with [release review](release-review.md). Each new transfer needs an
exact request digest approved after local review. Historical permission
does not automatically clear future images or text.

```sh
python3 -m pip install --target .archive-local/python -r scripts/archive-ocr-requirements.txt
node_modules/.bin/tsx scripts/archive-inventory.ts
node_modules/.bin/tsx scripts/archive-inventory.ts 154WPl9-3wRYzhjqep7eOEP6BUS9L30_1 .archive-local/past-drive-inventory.json
python3 scripts/archive-chains-prepare.py
python3 scripts/archive-ocr.py --workers 12 --offline --inventory chains-inventory.json
python3 scripts/archive-vision.py --workers 6
python3 scripts/archive-match-local.py
# Resolve/audit renamed files with archive-match-checksums.py,
# archive-match-zips.py, and archive-audit-sources.ts before publication.
python3 scripts/archive-native.py --workers 4
python3 scripts/archive-dedupe-pages.py
python3 scripts/archive-vision.py --tasks .archive-local/native-vision-unique.json --workers 12
node_modules/.bin/tsx scripts/archive-publish.ts
node_modules/.bin/tsx scripts/archive-publish.ts --apply
```

Publication waits for every page of a document to finish. Explicit numbered PDF parts are combined only when all parts are ready. Other similarly named files are not merged by guesswork. The same archive URLs are updated with revision snapshots; citations and search passages are refreshed. Existing non-archive site records are preserved. Original-image/source links are kept under Sources, separate from readable document prose. Historical dates/sessions are assigned only where directly supported; no adoption/current-law status is inferred.

`publication-report.json` lists published/updated/unchanged records and source IDs. `publication-pending.json` accounts for pending tasks and media/container assets. `ALL-REVIEW.md` links documents with sensitivity or text/source issues. Flagged records wait in the pending report until their publication digest is approved. A hold on an update leaves the previous edition in place. `source-checksum-audit.json` verifies local-to-Drive identity. `publish-backups/` and database revisions preserve prior text.

Checks:

```sh
python3 scripts/archive-ocr-check.py
python3 scripts/archive-pipeline-check.py
node_modules/.bin/tsx scripts/archive-transcription.check.ts
node_modules/.bin/tsc --noEmit
```

## Manual-only archive policy (November 12, 2026)

Historical Documents (`154WPl9-3wRYzhjqep7eOEP6BUS9L30_1`) and the photograph collection are excluded from automated walks and linked imports. The original inventory IDs are recorded in `config/manual-archive-ids.json`; linked new files are checked through their parent folders. Manual imports require an explicit chat request. Trainer feedback remains excluded.

Sync never follows links out of archive documents. When the owner asks in chat for an archive document's linked files, `scripts/archive-follow-links.ts <documentId|driveFileId>... [--from <file>] [--apply]` imports them the way sync imports any linked file: public Drive metadata only, manual-only folders refused, the same file types and redaction. They become `discoveredVia: link`, so later syncs keep them current.

### Word layout

`archive-native.py` keeps a plain XML transcription for comparison. For a single Word XML part, `archive-publish.ts` checks the local original against the cached SHA-256 and uses the same Markdown converter as Drive. It preserves nested lists, headings, emphasis, tables and links when the words match. Word files bypass whitespace reflow because indentation determines list depth. If verification fails, the XML transcription remains available and the quality report flags the layout for review.

For a published record, preview with `node --import tsx scripts/refresh-docx.ts --local <driveFileId>` from the repository root. Omitting the ID selects all published archive DOCX records. Adding `--apply` saves a new version, moves the citations, marks the summary stale and reindexes search. The refresh skips changed wording and unmatched citations. The local option uses the configured database and reads the original from the native cache's recorded path without contacting Drive.

Imported `discoveredVia: archive` documents expose only current corrected text, including requests carrying old version IDs. Internal revisions remain stored but are not offered by the viewer. Summaries remain source-cited; unreadable sources cannot receive invented summaries.

## Adding a new folder (2019-2022 Dump, November 21, 2026)

The owner explicitly requested **2019-2022 Dump** (`1LfD5DSVxxmUDftwstL__1Ifcwt1Hbcb9`; local `C:\Real\College\2026-2027\SGA\2019-2022 Dump`). It is now manual-only like the other archive roots: the folder and its file IDs are in `config/manual-archive-ids.json` and `lib/manual-archive.ts`. Use the same steps for any future folder the owner names, with a new prefix:

```sh
node_modules/.bin/tsx scripts/archive-inventory.ts <folderId> .archive-local/<prefix>-inventory.json
python3 scripts/archive-new-folder-match.py .archive-local/<prefix>-inventory.json "<local dir>" <prefix>
python3 scripts/archive-native.py --manifest <prefix>-matches.json --prefix <prefix>
python3 scripts/archive-vision.py --tasks .archive-local/<prefix>-vision-tasks.json --workers 6
node_modules/.bin/tsx scripts/archive-publish.ts --manifest <prefix>-matches.json --prefix <prefix>          # dry run
node_modules/.bin/tsx scripts/archive-publish.ts --manifest <prefix>-matches.json --prefix <prefix> --apply
node_modules/.bin/tsx scripts/archive-date-all.ts --only .archive-local/<prefix>-publication-report.json --apply
node_modules/.bin/tsx scripts/archive-summarize-batch.ts .archive-local/<prefix>-publication-report.json
node_modules/.bin/tsx scripts/archive-verify-batch.ts <prefix>
```

Local copies are used only when their MD5 matches Drive, so no media downloads are needed. Manifest mode skips the photograph chains, writes `<prefix>-*` reports instead of the full-archive ones, and skips files whose text is identical to an existing site document (`<prefix>-duplicates.json`). Differing versions of an existing document are still published. Session numbers come from legislative codes (`SGA-B-1819`, `19.20`, `2122`, `2223`). Folder year ranges are used only when they name a single academic year. `--only` keeps the date pass from revisiting reviewed dates elsewhere. Reviewed categories and titles for this batch are in `scripts/archive-new-folder-kinds.ts`.

Results: 132 files; 116 published, 16 skipped as identical to existing documents; 53 scanned pages read through vision; 54 dated; 5 left undated because their "considered" clauses give two different dates; all 116 summarized. The FY23 DOSL allocation is left undated because it says "March 28, 2021" while describing fiscal year 2022–2023. Its "Account Number" lines, like those in the FY21 and FY22 allocations, are SGA's university cost centers, not personal financial data.

## Follow-up batch (November 27, 2026)

`scripts/archive-inventory.ts` passes `getFile(id, {includeManual: true})`, because the manual-only filter otherwise hides an already-registered root. Only the 12 Dump files missing from `config/manual-archive-ids.json` were imported (prefix `n1127`; mostly the new `delayed` subfolder): 10 published, 2 skipped as identical to existing documents, 6 dated. The owner's Rules of the Judiciary folder (`1Hd1nl6a8a4_JEHJeHrCgN2Z7gyBjhLIc`; local `drive-download-20261127T061627Z-1-001`) was imported as `jud1127`: 11 published, 1 dated, 2 left undated because their source dates conflict. Both folders and all file IDs are now manual-only. `scripts/normalize-document-dates-ai.ts --document <id> --apply` then dated 11 of the remaining 13 from dates in their text. Still undated: the Chairs Training Meeting (the model found no evidence) and the $$$ committee press release, whose proposed "2021" rested only on the folder's multi-year range.

## Larkin collection (December 18, 2026)

The owner supplied the public **larkin** folder (`1w2agg7Du_F8Lf8YPU77quzcwy52MvXUn`, previously called wyatt). All 78 local files matched Drive by MD5. The import used prefix `wyatt`. The root and its files are manual-only. The earlier `delayed` files were already covered by the November 27 batch.

The 98th and 99th sessions contain 39 sets of minutes, 23 agendas and 16 other documents in this batch. The reviewed dates in `config/archive-meetings.ts` keep the original filenames intact. Both versions of September 6 and April 17 minutes and both September 13 agendas remain available. The following evidence resolves discrepancies.

- The minutes filed as April 12, 2012 say Tuesday, April 12, 2011. Both files marked `9_7` say Tuesday, September 6, 2011.
- Some agendas retained earlier headers. The September 13 minutes record Janet Kirsch's visit, September 20 covers Ride Share, October 25 covers curriculum appointments and the iPhone committee, November 15 covers Project YOUnion, and January 31 covers the smartphone app and JStreetU. Those items match the respective agendas. The agenda named `03-37-12` says March 27.
- The February 7 minutes repeat January 31 in their heading but approve the January 31 minutes. February 21 minutes also list February 7 for approval.
- The executive draft says March 14. The year 2012 follows from the single 2011–12 session folder and the officers listed. The Maryland wind bill is reference material dated by its printed January 20, 2012 introduction, separate from its January 31 discussion.

Four previously blank binary Word files were repaired at their original addresses, including three copies of the spring 2016 group acceptance template and the `StuCo constitution 09-07`. An embedded theme ZIP can appear inside a valid binary Word document. The native reader checks the file header before using the ZIP reader. Manifest deduplication keeps repairs to existing blank records even when another copy has identical text.
