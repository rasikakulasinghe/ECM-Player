# ECM Player — Whole-Codebase Code Review Findings

- **Date:** 2026-12-17 · **Branch:** `develop` @ `5e54518`
- **Scope:** all 188 non-test source files under `src/` (≈29k lines; `*.test.ts` and CSS excluded), reviewed in 7 groups.
- **Method:** BMad code-review workflow, no plan. Each group was given to three independent reviewers: blind hunter, edge-case hunter, and verification-gap. The intent-alignment reviewer was skipped because there is no plan or intent. Where intended behaviour was ambiguous, the user guide (`resource docs/ECM Player — User Introduction.md`) was the reference.
- **Reviewer that failed:** the edge-case hunter for **Group 2** (main: media/converter/DICOM/export) hit an API rate limit and returned nothing, so Group 2 had only two reviewers. Re-run that reviewer later for full coverage.
- **Triage:** about 250 raw findings, merged into the root-cause findings below.

## How to use this document (for AI fix agents)

1. **Take one finding (or one small group in the same file) per task.** Read `AGENTS.md` first. Its rules on masking, the projector API, `partFiles`, sql.js transactions, ffmpeg via `ffmpeg.ts`, and pure-module testing all apply.
2. **Check the `Status` field:**
   - `Verified`: the claim was checked against the code during triage.
   - `Reported`: a reviewer found it; it was not re-checked line by line. **Confirm the behaviour in the code before changing anything.** If it turns out to be false, mark it `[~] false` with one line of evidence and move on.
   - `Unverified`: the claim is plausible but uncertain. The note says what would settle it.
3. **Route:**
   - `Fix`: the correct fix is clear.
   - `Decide`: needs the product owner's decision first. Don't guess. See the **Decisions needed** section.
4. **Line numbers are approximate.** Several reviewers cited line numbers in the review diff, not in the file. Find the code by function or symbol name.
5. Every fix needs `npm run typecheck` **and** `npm test` to pass. Where a finding says "extract + test", put the logic in a pure module (`src/renderer/src/lib/`, `src/shared/`, or an Electron-free file beside its caller in `src/main/`) and add a colocated `*.test.ts`.
6. Tick the box when done: `[x]`. Mark a finding that turned out false `[~]`.

**Severity:**
- **High:** data loss or corruption, a patient-data exposure, a silently wrong result, or a broken path with no workaround.
- **Medium:** broken but noticeable, or limited in reach.
- **Low:** minor or cosmetic.

## Summary

| | Count |
|---|---|
| High | 6 |
| Medium | ~70 |
| Low | ~25 |
| Test-coverage gaps (all Medium) | 39 |
| Decisions needed | 11 |
| Rejected | 5 |

---

## Decisions needed (resolve before fixing the related finding)

- [x] **D1. Quitting during conversion: should the batch be resumable?** (F21) Guide §17 says "If the app is closed in the middle, it offers to carry on next time". Today a normal quit cancels every job, so the resume offer only appears after a crash. Options: **Resolution:** Decided (a), 2026-12-18.
  - (a) Persist interrupted jobs as resumable on quit. **Recommended**: matches the guide.
  - (b) Change the guide to say "after a crash".
- [x] **D2. Export note and bookmark text when Hide patient names is on.** Guide §14 step 5 (around line 525) says note and bookmark text is "exported exactly as written". The code masks it (`export.ts` ~285/291, `exportContents.ts` `maskNote`, pinned by `importShape.test.ts`). Options: **Resolution:** Decided (a), 2026-12-18.
  - (a) Update the guide to say the text is masked. **Recommended**: the safer behaviour.
  - (b) Stop masking.
- [x] **D3. Content-Security-Policy** (F93). `src/renderer/index.html` has no CSP, so nothing in the renderer enforces the "no network transmission" policy. Options: **Resolution:** Decided (a), 2026-12-18.
  - (a) Add a strict CSP meta: `default-src 'self'`, plus the media/img schemes `toFileUrl` uses, and no remote origins. **Recommended**.
  - (b) Rely on review alone.
- [x] **D4. Should main enforce masking itself?** (F39) The `projector:headerFor` `hideNames` flag and `ExportRequest.hidePatientNames` come from the renderer. Options: **Resolution:** Decided (a), 2026-12-18.
  - (a) Main ORs them with the stored `hide_patient_names` setting, so it fails closed. **Recommended**.
  - (b) Keep trusting the renderer.
- [x] **D5. Relinking a linked folder rewrites other links** (F3). `relinkFolder` rewrites *every* linked folder in the playlist whose path is under the old root, including top-level siblings, not only its own descendants. Options: **Resolution:** Decided (a), 2026-12-18.
  - (a) Restrict the rewrite to rows reachable through `parent_group_id`.
  - (b) Keep it: a sibling under a moved root is broken anyway. Document this.
- [x] **D6. Playback proxy audio** (F28). `ensurePlayable` always passes `-an`, so proxied AVI/MOV files play silent. Doppler audio can matter clinically. Options: **Resolution:** Decided (b), 2026-12-18.
  - (a) Transcode the audio (`-c:a aac`).
  - (b) Keep the proxy silent on purpose and document it.
- [x] **D7. The S key: "Stop" or "rewind"?** (F74) Guide §3/§20 calls S **Stop**. The code only seeks to 0 and keeps playing. Options: **Resolution:** Decided (a), 2026-12-18.
  - (a) Pause as well as rewind. **Recommended**.
  - (b) Rename the key "Back to start" in the guide.
- [x] **D8. Full screen while comparing** (F75). Today only the left pane goes full screen, and the right side, the compare toolbar and the play bar disappear. Options: **Resolution:** Decided (a), 2026-12-18.
  - (a) Full screen the whole compare area.
  - (b) Full screen only the active side.
  - (c) Refuse full screen while comparing.
- [x] **D9. Brightness/contrast baked into annotated saves** (F76). `composite` bakes in `filterCss`, but the base and the shapes don't record it. Re-editing therefore silently reverts the picture to 100%. Options: **Resolution:** Decided (a), 2026-12-18.
  - (a) Persist the view filter with the annotation.
  - (b) Don't bake the filter into a save that can be re-edited.
- [x] **D10. DICOM transfer-syntax support** (F26). RLE Lossless, JPEG Lossless, JPEG-LS, JPEG 2000, Big Endian and Deflated are all rejected as "Unsupported". This is feature scope: decide which to support. RLE and JPEG Lossless are common in cardiology. **Resolution:** Decided: add RLE Lossless and JPEG Lossless (process 14, SV1) decoding in pure TS; other syntaxes stay rejected with a message naming the syntax.
- [x] **D11. Thumbnail cache eviction policy** (F12). `*.thumb.jpg` is never evicted, and orphaned thumbnails pile up. Options: **Resolution:** Decided (a), 2026-12-18.
  - (a) Evict thumbnails that no `recordings.thumb_path` references.
  - (b) Apply the age rule to thumbnails too.

---

## Group 1 — Main process: storage, import, library (`src/main/` db*, import*, scan, recordings, playlists, partFiles…)

- [x] **F1 · High · Verified · Fix. Database loader throws away a newer, complete `.tmp`.** `src/main/dbFile.ts` `loadDbFile` (~137-160) promotes `.tmp` only when the main file is missing. A crash after `.tmp` is fsynced but before main is rotated to `.bak` leaves the newest write in `.tmp`, and the loader then `rmSync`s it, so the last write is lost silently. Writes are sequential and a failed write removes `.tmp`, so a `.tmp` that passes `openChecked` is always the newest. Fix: when main exists, still validate `.tmp` with `openChecked`. If it is valid, rotate main to `.bak` and promote `.tmp`, using the same recovery notice. Add a case to `dbFile.test.ts`. *(blind-hunter)* **Resolution:** loadDbFile now promotes a valid .tmp even when main exists (main rotated to .bak); test added. Per the user's decision of 2026-12-19, promoting a valid .tmp shows no recovery notice (nothing is lost), unlike the "same recovery notice" above. A .tmp that can't be read while main exists is left in place and main loads (tested); with no main, the read error still stops the load.
- [x] **F2 · Medium · Verified · Fix. A capture lands inside a linked folder when its video is in a nested linked subfolder.** `src/main/playlists.ts` `insertRecordingAfter` (~184-187) climbs only one parent. Loop while `parent.kind === 'linked_folder'` up to the outermost linked folder. *(verification-gap + edge-case)* **Resolution:** insertRecordingAfterRows climbs to the outermost linked folder (tested).
- [x] **F3 · Medium · Verified · Decide (D5). `relinkFolder` rewrites linked folders that aren't its descendants.** `playlists.ts` ~467: the query uses `playlist_id = ? AND kind='linked_folder' AND id <> ?`. *(blind-hunter + edge-case)* **Resolution:** Per D5: relinkFolderRows rewrites only rows reachable through parent_group_id (tested).
- [x] **F4 · Medium · Reported · Fix. Adding files can leave empty visits and patients, and borrow can't clean them up.** `src/main/diskImport.ts` `importFilesIntoLibrary`: **Resolution:** Extracted importFilesCore (importVisits.ts): probe first, then visit + row in one transaction; probe vs DB failures reported separately. Attaching a linked-folder-only row is not added to the borrow list on purpose: releasing it would delete a row a linked folder owns.
  - `visitFor()` inserts the patient and visit *before* `insertRecordingForAssessment` probes the file. A probe failure leaves an empty visit and patient, not recorded in `added`.
  - Later files reuse that visit with `createdVisit:false` (`importVisits.ts`), so compare's "Don't add" can't remove it (guide §7).
  - An existing linked-folder row (`assessment_id NULL`) attached through `visitFor` is not recorded either.
  - The `visitForFolder` inserts and the assessment UPDATE run outside `getDb().transaction` (AGENTS rule).
  - The catch reports DB errors as "could not read this file".

  Fix: probe first, then create the visit and insert inside one transaction. Record created visits before any step that can fail. *(blind-hunter + edge-case ×2 + verification-gap)*
- [x] **F5 · Medium · Reported · Fix. `readAnnotations` silently drops a damaged `annotations.json`.** `src/main/import.ts`: any parse error returns `[]`, so drawings are lost without warning. This contradicts the module's own rule "Unparseable or malformed JSON refuses the package". Treat only ENOENT as "no annotations". *(blind-hunter)* **Resolution:** readAnnotations: only ENOENT means no annotations; unparseable or non-list JSON refuses the package (DAMAGED_PACKAGE_MESSAGE).
- [x] **F6 · Medium · Reported · Fix. Package shape validation gaps.** `src/main/importShape.ts` `findInvalidPackageShape`: **Resolution:** findInvalidPackageShape now refuses non-boolean hidePatientNames, negative/fractional note frames, unknown item kinds, nesting deeper than 64, and duplicate patient ids (tests added).
  - `manifest.hidePatientNames` type is not checked. A string `"false"` is truthy and sends files to Unlinked.
  - `notes[].frame` may be negative or fractional, but goes into an INTEGER column.
  - Playlist item `kind` is not checked; unknown kinds are dropped silently.
  - `invalidItems`/`mergeExportedItems` recurse with no depth limit, so a deep package throws `RangeError` instead of `DAMAGED_PACKAGE_MESSAGE`.
  - Duplicate patient ids in `patients.json` overwrite each other in a Map, and two patients end up sharing a visit.

  *(blind-hunter + edge-case)*
- [x] **F7 · Medium · Reported · Fix. `copyViaPart` / `writeFileViaTemp` are not robust.** `src/main/partFiles.ts`: **Resolution:** copyViaPart/writeFileViaTemp fsync before rename and rename via renameWithRetry; copyViaPart hashes the .part against expectedSha1 (ChecksumMismatchError; runImport skips that file, as guide §15 says the rest still import). Test added.
  - (a) A bare `fsp.rename` with no EPERM/EBUSY/EACCES retry, unlike `renameWithRetry` and `renamePartFolderToFinal`. A brief antivirus lock fails a whole import.
  - (b) No fsync before the rename.
  - (c) `copyViaPart` never hashes the copied `.part` against `expectedSha1`, so a damaged or changing source is imported as good.

  *(blind-hunter + edge-case)*
- [x] **F8 · Medium · Reported · Fix. `renameRetry.ts` blocks the Electron main process.** It sleeps with `Atomics.wait`, up to about 500 ms, which freezes all IPC. It is called from async code (`cacheWrite.ts`). Make it async, or reuse one async retry helper. *(blind-hunter)* **Resolution:** renameWithRetry is async (setTimeout back-off); cacheWrite, converter and converterFinish await it.
- [x] **F9 · Medium · Reported · Fix. Settings writes are not atomic, and one setting is not validated.** `src/main/settingsCodec.ts`: **Resolution:** Transaction part false: ipc/settings.ts already wraps writeSettings/writeResume in getDb().transaction. readSettings now uses parseImportedPackages (test added).
  - `writeSettings`/`writeResume` issue one `setSetting` per key. Each one rewrites the whole DB file, and a failure partway leaves a mix of old and new values. Wrap them in `getDb().transaction` (AGENTS rule).
  - `readSettings` passes `importedPackages` through `parseJson` as a bare cast. Use the existing `parseImportedPackages`.

  *(blind-hunter + edge-case)*
- [x] **F10 · Medium · Reported · Fix. Duplicate rows from path letter-case and separator differences on Windows.** **Resolution:** pathMatchSql (case + separator) used by recordingRowByPath and visitForFolder; insertRecordingForAssessment/insertCaptureRecording update the row found under another spelling instead of inserting; findRelinkCandidates and uniqueOutputPath's reserved check compare by pathKey. Tests added.
  - `recordingRowByPath` (`recordingRows.ts`) uses `COLLATE NOCASE` but doesn't normalise separators, so `D:/x/a.mp4` and `D:\x\a.mp4` don't match.
  - The upserts in `recordings.ts` rely on the case-sensitive `ON CONFLICT(file_path)`, so they can insert a duplicate and return the older row (also `insertCaptureRecording`).
  - `importVisits.ts` looks up a visit with `folder_path = ?` case-sensitively, which creates a duplicate visit.
  - `findRelinkCandidates` (`full === deadPath`) and `pictureWrite.ts` `reserved` compare paths exactly.

  Use `pathKey` consistently. *(blind-hunter + edge-case)*
- [x] **F11 · Medium · Reported · Fix. `thumbRepair.ts` over-counts and redoes work at every startup.** `repaired++` runs even when `repairedPathToStore` returns null. When the source has changed, the new thumbnail is built and then thrown away, so ffmpeg reruns for that file at every start. Count only stored rows. For a changed source, store the path or mark the row for a re-probe. *(blind-hunter + edge-case)* **Resolution:** thumbRepairAction (tested): counts only thumbnails the row now shows; a changed source clears thumb_path so the next scan re-probes it instead of rebuilding at every start.
- [x] **F12 · Medium · Reported · Decide (D11). Cache eviction gaps.** `cacheWrite.ts` `selectCacheEvictions` never evicts `*.thumb.jpg`, but counts them toward the total, so they push out proxies that are in use. A cache or base file with an mtime in the future is never evicted or swept (`cacheWrite.ts` ~age compare, `annotationBases.ts:25`): clamp mtime to now. *(blind-hunter + edge-case)* **Resolution:** Per D11: orphaned *.thumb.jpg (not in recordings.thumb_path; none when nothing is referenced) are evicted, thumbnails no longer count toward the proxy byte cap, and a future mtime counts as now and is restamped (cache and annotation bases). Tests added.
- [x] **F13 · Medium · Reported · Fix. Linked-folder scale and robustness.** `playlists.ts`: **Resolution:** syncFolderChildren: depth 12 / 50k-file caps and hidden (. and $) folder skip, with a 'only part linked' note; previewFolder returns truncated and the dialog says so; tree uses childrenByParent; getTree checks linked folders async in parallel (3 s cap); addLinkedFolder refuses a missing path. No abort signal added: there is no cancel control for a link scan.
  - `syncFolderChildren` recurses with no depth or file cap, no abort and no hidden-folder skip, unlike `previewFolder`/`walkFiles` (12 levels, 50k files, A-39).
  - `previewFolder` discards `truncated`, so the preview undercounts silently. Show it to the user.
  - `getPlaylistTree` calls `existsSync` for each linked folder on the main thread, which stalls on offline network paths.
  - `buildTree` re-filters the whole item list for every node (O(n²)). Group by parent once.
  - `addLinkedFolder` accepts a path that doesn't exist.

  *(blind-hunter + edge-case)*
- [x] **F14 · Medium · Unverified · Fix. Import creates an empty "Unlinked files" patient and visit even when every file matched.** `src/main/import.ts` (around the unlinked-patient creation). Settle it by checking whether that patient and visit are created unconditionally. If so, create them only when some file has no match. *(edge-case)* **Resolution:** Confirmed (created unconditionally). The Unlinked patient, visit and folder are now created only when some file matches no imported patient.
- [x] **F15 · Medium · Unverified · Fix. The `recordings` NOT NULL rebuild migration copies with `SELECT *` by position.** `src/main/dbSchema.ts`: if the old table's column order differs, the columns misalign or the migration fails. Copy with an explicit column list from `PRAGMA table_info`, as the source-CHECK rebuild below it does. *(edge-case)* **Resolution:** Confirmed: rebuildTable used SELECT * by position. Now copies by the column names both tables share (test with a reordered Phase-1 table). Also: the either-separator path lookup is written as 'COLLATE NOCASE IN (?, ?)' so it keeps using idx_recordings_path_nocase (test).
- [x] **F16 · Low · Reported · Fix. Short-write handling.** **Resolution:** dbFile write loop throws on n<=0; partials registry uses writeAll.
  - `dbFile.ts` write loop: `writeSync` returning 0 loops forever. Throw on `n <= 0`.
  - `partials.ts` writes the registry with `writeSync(fd, string)` without checking the byte count; use `writeAll`.

  *(edge-case)*
- [x] **F17 · Low · Reported · Fix. Related import and folder issues.** **Resolution:** relinkImportedPackage checks export.json exportId; startup package check is async with a 3 s cap per folder; patientFolders skips $-prefixed folders; scan follows junctions/symlinked folders (readdirFollowingLinks).
  - `relinkImportedPackage` accepts any folder that exists. Validate that `export.json`'s `exportId === packageId`.
  - `import.ts` calls `existsSync` per package at startup, which blocks on offline shares.
  - `patientFolders.ts` doesn't skip `$`-prefixed system folders as `folderSearch.ts` does.
  - Junction or symlinked patient folders are silently not scanned.

  *(blind-hunter + edge-case)*
- [x] **F18 · Low · Reported · Fix. Maintenance.** **Resolution:** failureMemo sweeps expired entries (tested); recordings.ts JSDoc moved onto probeAndThumbnail and the stale names fixed; importShape.folderSlug removed (F36).
  - `failureMemo.ts` entries are never swept, because keys include size and mtime. Sweep or cap them.
  - The `recordings.ts` JSDoc for `probeAndThumbnail` sits on `const failedMedia`, names the nonexistent `importRecordingFile`, and calls `insertCaptureRecording`'s helper "scan.ts upsertRecording".
  - `importShape.ts` `folderSlug` duplicates `export.ts`'s cleaning rule; see F36.

  *(blind-hunter)*

## Group 2 — Main process: media, converter, DICOM, export, app shell

> Only two of the three reviewers ran on this group (the edge-case hunter failed). Re-run it.

- [x] **F19 · High · Verified · Fix. Export copies annotation text unmasked when Hide patient names / De-identify is on.** `src/main/export.ts` ~301-320 copies `shapes_json` verbatim. Text shapes (`kind:'text'`) can hold names, and notes and bookmarks are masked but drawings are not. Map the text shapes through `namer.text` when hiding names. Also, `annotations/<recording_id>.png` collides if a recording has two annotation rows. *(blind-hunter + verification-gap)* **Resolution:** Text shapes masked via maskShapesJson(namer.text) when hiding names (tested). The base-path collision part is false: annotations.recording_id is UNIQUE (dbSchema ANNOTATIONS_COLUMNS).
- [x] **F20 · High · Unverified · Fix. Quitting can delete an export or import that is still being written.** `src/main/index.ts` `before-quit` doesn't abort or wait for an export or import in flight (`isTransferActive` is only used for the close prompt). `sweepPartials()` can then remove the `.part` folder while `copyFile` is still writing. Also, `isWorkRunning()` returns false on any exception, so the close prompt fails open. *(blind-hunter)* **Resolution:** Confirmed: before-quit ignored transfers. Quit now stops export/import at their next progress step (each undoes its own partial) and waits up to 10 s (stopTransfers) before sweepPartials; isWorkRunning fails closed.
- [x] **F21 · Medium · Verified · Decide (D1). A normal quit cancels the converter batch, so it can't be resumed.** `index.ts` ~315 calls `cancelAll()`, which persists every job as `canceled`. `converter.ts` `getQueueState` (~134) then returns null. Also, `normaliseRestoredJob` doesn't reset `progressPct` for a resume-pending job. *(blind-hunter + verification-gap)* **Resolution:** Per D1: before-quit calls stopForQuit (running jobs pause with a pending resume, nothing new starts, queue saved) instead of cancelAll, so getQueueState offers the batch next launch; normaliseRestoredJob resets progressPct for a resume-pending job. Tests in converterPlan.test.ts / converterStop.test.ts.
- [x] **F22 · Medium · Reported · Fix. A run that is still stopping loses its protection of the disc copy (A-40).** `converter.ts` `removeJob`, `clearFinished` and `retainRecentFinishedJobs` drop jobs that are still in `runningAborts`/`canceledJobIds`. `isFolderInUse` only scans `queue`, so a disc copy can be deleted mid-read. *(blind-hunter + verification-gap)* **Resolution:** Lines removed, cleared or trimmed while their run is still in flight keep their read paths in detachedRuns until runJob settles; isFolderInUse checks them (and canceled-still-stopping runs).
- [x] **F23 · Medium · Reported · Fix. DICOMDIR series identity.** `src/main/dicomDir.ts` `parseDicomDir`: **Resolution:** seriesKeys: a UID-less series gets a key hashed from patient, study, description and its DICOMDIR references (same on every read); a UID shared by two patients is suffixed per patient; study date reset per PATIENT. Tests in dicomDir.test.ts.
  - A series without a Series UID gets `randomUUID()`, so reading the disc again breaks saved and restored jobs ("no longer available"). Use a deterministic key.
  - `currentStudyDate` is not reset on a new PATIENT record.
  - Series are keyed by UID only (`dicom.ts:49`), so two patients sharing a UID (the faulty-anonymiser case `groupSeries` handles) overwrite each other.

  *(blind-hunter + verification-gap)*
- [x] **F24 · Medium · Reported · Fix. DICOM frame rate.** `dicom.ts` `frameRateFor` reads only Frame Time (0018,1063), from the first instance. It ignores Cine Rate (0018,0040), Recommended Display Frame Rate (0008,2144) and Frame Time Vector, and falls back silently to 15 fps, so converted loops play at the wrong speed. *(blind-hunter)* **Resolution:** frameRateFor (dicomPixels.ts, tested): Frame Time, then Frame Time Vector mean, Cine Rate, Recommended Display Frame Rate, then 15.
- [x] **F25 · Medium · Reported · Fix. The JPEG DICOM path doesn't check consistency.** `dicom.ts` `decodeSeries`: the JPEG path doesn't check that frame size and MONOCHROME1 match across instances, which the uncompressed path does. *(blind-hunter)* **Resolution:** Every instance on every path is checked for transfer syntax, frame size and colour model; a MONOCHROME1 JPEG series is inverted (negate in jpegSequenceArgs, tested), and refused for the stream-copy archive.
- [x] **F26 · Medium · Reported · Decide (D10). Unsupported DICOM transfer syntaxes.** *(blind-hunter)* **Resolution:** Per D10: pure-TS RLE Lossless and JPEG Lossless (process 14 incl. SV1, all predictors, restarts) decoders in dicomCodecs.ts feed the raw path; other syntaxes fail with a message naming the syntax. Unit-tested against encoded fixtures; not run on a real disc. Guide §17 says which formats are read.
- [x] **F27 · Medium · Reported · Fix. No progress or stall watchdog during DICOM encoding.** `ffmpeg.ts` `encodeRawVideo`/`encodeJpegSequence` skip `runWatched`. The job sits at 5%, and a hung encode holds a converter slot for 30 minutes. *(blind-hunter)* **Resolution:** DICOM encodes run through runWatched with -progress (stall watchdog) and report frames/total; the job's bar moves 5-40 % during the decode.
- [x] **F28 · Medium · Reported · Decide (D6). The playback proxy drops audio (`-an`).** *(blind-hunter)* **Resolution:** Per D6: the proxy stays silent; guide §3 now says videos the app prepares play without sound (original and Converter copies keep it).
- [x] **F29 · Medium · Reported · Fix. H.264 profiles Chromium can't decode are treated as playable.** `playableSource.ts` `needsTranscode` checks only HEVC profiles. H.264 High 10, 4:2:2 and 4:4:4, and 10-bit `pix_fmt`, should get the proxy. Add `pix_fmt` to `VideoFormat`. *(blind-hunter)* **Resolution:** VideoFormat/ProbeResult carry pix_fmt; needsTranscode sends H.264 High 10 / 4:2:2 / 4:4:4 profiles and 10-bit, 4:2:2, 4:4:4 pix_fmts to the proxy (tests).
- [x] **F30 · Medium · Reported · Fix. Converter destination check.** `converter.ts` `destinationForJob`: **Resolution:** destinationForJob returns {dir, usedFallback} from chooseDestination with a real write probe (canWriteIn); no more /Converted$/ guess (tested).
  - `accessSync(W_OK)` on Windows only checks the read-only attribute.
  - `usedFallback` is guessed with the regex `/[\\/]Converted$/`, which misfires when a patient folder is itself named "Converted".

  Return `{dir, usedFallback}`, and try a real write probe. *(blind-hunter + verification-gap)*
- [x] **F31 · Medium · Reported · Fix. No path-length limits on Windows.** **Resolution:** Every written name segment is capped at 100 characters (safeNameSegment, surrogate-safe); runExport refuses up front, before copying, when longestExportPath exceeds 259 characters, naming the length. converter fileSlug capped too.
  - `exportNaming.ts` `slug`/`mediaFileName` don't cap segment lengths.
  - `folderNameProblem` allows 120 characters, then `uniqueFolderName` appends " (n)", and the final path is never checked in `exportPreflight`.
  - `converterNames.ts` `fileSlug` doesn't cap long DICOM labels.

  A long path fails mid-copy and the whole export is undone. *(blind-hunter + edge-case G3)*
- [x] **F32 · Medium · Reported · Fix. `discCopies.ts` `isUnder` doesn't normalise separators or `..`.** It can then say a copy is unused while a job reads it. Use `pathKey`/`resolve` as `isCopyPath` does. *(blind-hunter)* **Resolution:** isUnder resolves both paths and compares by pathKey (test).
- [x] **F33 · Medium · Reported · Fix. Previews can't be cancelled after a token is reused.** `previewRegistry.ts` `start(token)` overwrites an existing entry without aborting it (`ipc/playback.ts` ~24-31), so ffmpeg is leaked until timeout. Abort the old controller first. *(blind-hunter + edge-case G3)* **Resolution:** previewRegistry.start aborts a controller already holding the token before replacing it (test).
- [x] **F34 · Low · Reported · Fix. Disc copy doesn't check free space.** `discCopy.ts` `startDiscCopy` computes `total` but never compares it with free space, unlike the export preflight with `statfsSync`. *(blind-hunter)* **Resolution:** startDiscCopy compares the listed total with the free space (statfs) before writing and refuses with the sizes (test).
- [x] **F35 · Low · Reported · Fix. Stale comments and checks.** **Resolution:** dicom.ts cache comment rewritten; dicom-parser.d.ts header names its users; ExecKind doc covers proxy and the MKV archive; ffmpegcheck has 16-bit MONOCHROME1 and 12-bit + MONOCHROME1 cases (pass).
  - `dicom.ts` cache comment contradicts itself ("single-slot" vs map).
  - `dicom-parser.d.ts` header comment says only `dicom.ts` uses it.
  - The `ExecKind` doc doesn't mention `proxy` and says `dicomEncode` makes MP4 only.
  - `dicomPixels.ffmpegcheck.ts` lacks 16-bit MONOCHROME1 and 12-bit + MONOCHROME1 cases.

  *(blind-hunter)*
- [x] **F36 · Low · Reported · Fix. Three copies of the file-name sanitiser.** `exportNaming.ts` `slug`, `packagePaths.ts` `safeFolderName`, `shared/converterNames.ts` `fileSlug`, plus `importShape.ts` `folderSlug`. If they drift apart, imports stop matching patients. Move the rule into one `src/shared/` helper. *(blind-hunter ×2)* **Resolution:** One rule in src/shared/fileNameSlug.ts (safeNameSegment, tested); exportNaming.slug, packagePaths.safeFolderName, converterNames.fileSlug and importShape (now uses slug) build on it.

## Group 3 — IPC handlers, preload, shared modules

- [x] **F37 · Medium · Verified · Fix. `webContents.send` without an `isDestroyed()` guard.** **Resolution:** New safeSend (tested) used for projector:closed, export/import progress and converter:progress.
  - `ipc/projector.ts:92` (`projector:closed`).
  - `ipc/export.ts:47/61/78` (export and import progress). A throw here aborts or undoes an export that was otherwise fine.

  Add a guarded `sendToMain` like `converter.ts`'s `sendProgress`. *(blind-hunter + edge-case)*
- [x] **F38 · Medium · Verified · Fix. The projector window receives the full `AppSettings`.** `src/preload/projector.ts` exposes `settings.get`, which includes `rootFolder`, recent folders, `importedPackages` paths and `compareSearchFolders`; these paths can carry patient names. AGENTS.md says to expose only what is needed. Add a narrow `projector:settings` returning, for example, `{ hidePatientNames, playbackSpeed }`, and update `ProjectorApi`. *(blind-hunter)* **Resolution:** New projector:settings returns only { hidePatientNames }; settings.get removed from the projector preload and ProjectorApi.
- [x] **F39 · Low · Verified · Decide (D4). Main trusts the renderer's hide-names flag** for the projector header and for export. *(blind-hunter)* **Resolution:** Per D4: headerForRecording and runExport OR the renderer's flag with the stored hide_patient_names (test); the export dialog's box is locked on while the setting is on; guide §14 says so.
- [x] **F40 · Medium · Reported · Fix. Disc-copy IPC is fragile.** `ipc/converter.ts` `copyDiscToTemp` ~170-197: **Resolution:** copyDiscToTemp refuses a second copy while one runs, names copies with a random suffix, and releases/removes the folder if startDiscCopy throws.
  - `dest` is added to `copiesInProgress` before `startDiscCopy`/`track`. A synchronous throw leaks it, and `mayRemoveCopy` never removes the folder.
  - Two overlapping invokes can start concurrent copies, and their `Date.now()` destinations can collide, so one copy's failure `rm` deletes the other.

  Use try/finally and refuse a second copy while one runs. *(blind-hunter + edge-case)*
- [x] **F41 · Medium · Verified · Fix. `hideSourceLabel` replaces substrings, not whole words.** `src/shared/converterNames.ts:20-23`: **Resolution:** hideSourceLabel replaces whole words only and ignores labels with no letters or digits (tests).
  - A short label ("LI") rewrites letters inside other words.
  - A label made only of forbidden characters slugs to `file`, so every "file" is replaced.
  - An empty label with a masked label set makes `split('')` garble the whole text.

  Use `patientMask`'s `bounded()` matching and skip degenerate slugs. *(blind-hunter + edge-case)*
- [x] **F42 · Medium · Verified · Fix. The export masker wipes unrelated numbers when patient ids are short.** `src/shared/patientMask.ts` `exportMasker` (~142) matches every library patient id as a bounded token. Ids like "01" or "26" replace parts of ISO dates ("2026-05-01") or "frame 26" in notes, `summary.txt` and file names. Set a minimum id length, or match ids only in name-like positions. *(blind-hunter)* **Resolution:** exportMasker skips ids under 3 characters in free text and never matches inside a date, time or version (tests).
- [x] **F43 · Medium · Reported · Fix. `exportCopyPlan` silently drops dangling items.** `src/shared/exportContents.ts`: a `kind:'recording'` item with `recording === null` is neither in `present` nor in `missing`. List it as missing. *(blind-hunter)* **Resolution:** exportCopyPlan counts recording items with no recording (unavailable); summary.txt lists them (test).
- [x] **F44 · Medium · Reported · Fix. An annotation overwrite reports success when the row is gone.** `ipc/library.ts` ~460-469: if `updateAnnotationShapes` returns null (the row was deleted, for example by `deleteCapture`), the handler still reports a clean success. Return a warning. *(edge-case)* **Resolution:** An in-place overwrite whose annotation row is gone returns the shapes-not-recorded warning.
- [~] **F45 · Medium · Unverified · Fix. `library:searchFolders` runs one query per hit.** It runs `SELECT 1 … file_path = ? COLLATE NOCASE` for each hit on every keystroke, which may scan the table each time. Settle it by checking for a NOCASE index. Otherwise load the paths once into a lowercased `Set`, as `withVisits` does. *(blind-hunter)* **Resolution:** False: idx_recordings_path_nocase serves file_path = ? COLLATE NOCASE (EXPLAIN QUERY PLAN pinned in dbSchema.test.ts), so each hit is one index seek.
- [x] **F46 · Low · Reported · Fix. IPC input validation.** **Resolution:** assertStudyType/assertId/assertNoteText/assertMarkInput (captureInput.ts, tested) guard setStudyType, marks:add, videoNotes:add/update; baseData must be a PNG; annotations refused on kind 'other'; settings null partial done earlier.
  - `library:setStudyType` accepts any value; check against `'ECHO'|'CATH'|'IMG'|null`.
  - `marks:add` doesn't check `kind`, `refId` or `note`.
  - `videoNotes:add`/`update` don't check `note` or `recordingId` types.
  - `settings:update` accepts a null partial.
  - `baseData` is not checked to be a PNG (`assertPngData`).
  - An annotation can be saved on a `kind:'other'` recording (`ipc/library.ts` ~429, `annotationConflict.ts:101`).

  *(blind-hunter + edge-case)*
- [x] **F47 · Low · Reported · Fix. Listener isolation.** In `preload/syncLatch.ts` and the preload `thumbnailsRepaired` loop, one throwing subscriber stops the rest. Wrap each callback in try/catch. *(edge-case)* **Resolution:** createLatch and the thumbnailsRepaired loop call each subscriber in try/catch (test).
- [x] **F48 · Low · Reported · Fix. Small shared and type issues.** **Resolution:** estimateOutputBytes returns null for non-finite scale/quality; suggestedFolderName cuts by code point, eslint-disable added (tests); Recording.source and ImportProgress docs fixed.
  - `sizeEstimate.ts` returns NaN for a non-finite scale or quality, so the UI shows "about NaN".
  - `exportName.ts`: `slice(0,80)` can split a surrogate pair; leading and trailing spaces are validated only after trimming; the control-character regex lacks the eslint-disable.
  - `types.ts`: `Recording.source` has two stacked JSDoc blocks, the first stale; the `ImportProgress` doc is incomplete.
  - `PreloadApi.projector.onSync` on the main window is dead surface.
  - The `patientMask` cache is keyed on array identity.

  *(blind-hunter + edge-case)*

## Group 4 — Renderer state (`store.ts`) and `lib/`

- [x] **F49 · High · Verified (partly) · Fix. Error text with patient names reaches the screen unmasked.** Main-process errors often contain file paths, and those paths contain patient-named folders. AGENTS.md requires masking. Sites: **Resolution:** Every toast/undo toast is masked in the store (showToast/showUndoToast); scanError, playbackError, previewError, AddVideos error (incl. skipped list), compare pcError/folders error and group names masked at render. maskingCallSites.test now treats *error/err, skipped, localName, importedName as sensitive.
  - `lib/reportFailure.ts`.
  - `store.ts`: `rescan` → `scanError` (rendered raw in `SidePanel/Search.tsx:122`, **verified**), `selectPlaylist`, `deletePlaylistWithUndo`, `releaseQuietly`, `settleCompareBorrows`, `resolveCompareKeep`, `saveResumePoint`, `dismissResumePrompt`.
  - `Stage.tsx`: `playbackError` (~2607) and the capture and annotation failure toasts (~741, 811, 883, 1103, 1134, 1317, 2758).
  - `AddVideosModal.tsx` `handleBrowse` `skipped` list and `handleAdd` error.
  - `NewFromFolderDialog.tsx` `previewError`.
  - `PlaylistTree.tsx:232` group names (linked folders are masked; groups are not, **verified**).

  Route these through `maskForDisplay`/`displayName`. `maskingCallSites.test.ts` misses them all because the variables are named `err`/`scanError`; add these names to its sensitive lists. *(blind-hunter G4/G5/G6 + edge-case G6 + verification-gap G6)*
- [x] **F50 · Medium · Verified · Fix. Play all doesn't stop when another recording is clicked or Compare opens.** Guide §12 and its troubleshooting table say it should stop. `store.ts` `selectRecording` (603) and `chooseCompareRecording` (1051) never clear `playQueue`. Only Stop, the leave-prompt Cancel, playlist delete and queue end do. Clear the queue on a user-initiated select or compare, but not on Play all's own steps. *(verification-gap)* **Resolution:** selectRecording clears playQueue on a user-opened other recording (selectionStopsPlayAll, tested); Play all's own steps pass playAllStep; chooseCompareRecording clears it.
- [x] **F51 · Medium · Reported · Fix. Play all loses its place when a recording appears twice.** **Resolution:** One stepPlayQueue for next/prev/random (random now takes onSelected) realigns with queueIndexAfterSelect (same occurrence); removeFromPlayQueue drops every occurrence of a deleted file (queueAfterRemoveAll). Tested.
  - In `playQueueNext`/`Prev`/`Random` (`store.ts` ~984/999/1020), `onSelected` realigns with `findIndex` (the first occurrence) instead of the same-occurrence rule of `queueIndexAfterReload` (E-83).
  - Removal also uses `findIndex` (~1007).
  - `playQueueRandom` takes no `onSelected`, so Stage's carry is skipped on random steps.
  - The three steppers are copy-pasted.

  Extract a pure `queueIndexAfterSelect` with tests. *(verification-gap + edge-case + blind-hunter)*
- [x] **F52 · Medium · Reported · Fix. `selectRecording` ordering.** `doSelect` runs `onSelected?.()` before `selectedRecording` is set, across five `set` calls. During Swap, both sides briefly show the same recording (the projector and compare can act on that), and a Play all started behind a cancelled leave prompt stays active on another recording (~4260). Make the selection one `set` and run `onSelected` after it. *(blind-hunter + edge-case)* **Resolution:** doSelect makes the selection in one set, then runs onSelected; startPlayAll sets the queue only in onSelected, so a cancelled leave prompt starts nothing.
- [x] **F53 · Medium · Reported · Fix. `loadAnnotation` has no newest-request guard.** Going A→B→A, or a re-read after an in-place save, lets an older answer overwrite the newer one. Use `createLatestRequest`, as `loadPlayback` does. *(blind-hunter)* **Resolution:** loadAnnotation uses createLatestRequest; an overtaken read writes nothing.
- [x] **F54 · Medium · Reported · Fix. Projector state is optimistic.** **Resolution:** projector:open is now an invoke answering whether the window opened; the store lights the button from that answer and toasts a failure. App ignores a stale isOpen=true after a close event.
  - `toggleProjector`/`toggleProjectorBlank` set the state without awaiting or catching the call, so a failed open shows the projector as on (unhandled rejection).
  - In `App.tsx` ~91-95, if `onClosed` arrives before the `isOpen()` reply, `projectorOpen` stays stuck at true.

  *(blind-hunter + edge-case G7)*
- [x] **F55 · Medium · Reported · Fix. Store races on async results.** **Resolution:** selectPlaylist clears NEW badges only if still on that playlist; settleCompareBorrows doesn't release 'gone' files after a failed loadPatients; closeCompareNow resets compareStartTime, compareRightTime and compareDiscardPrompt.
  - `refreshActivePlaylist` clears NEW badges for a playlist the user has already left; check `activePlaylistId` after the await.
  - In `settleCompareBorrows`, a failed `loadPatients` makes borrowed files look gone, so they are released without asking.
  - `closeCompareNow` doesn't reset `compareStartTime`, `compareRightTime` or `compareDiscardPrompt`, so the next compare starts at a leftover time.

  *(edge-case + blind-hunter)*
- [x] **F56 · Medium · Reported · Fix. Drawing handlers read stale shape state (both sides).** **Resolution:** Both sides keep a shapes ref updated with each change (setShapes wrapper); the eraser (eraseHits, tested), label-drag release and history pushes read the newest shapes / functional updates.
  - `Stage.tsx` eraser (~1512-1527) and `useSideDrawing.ts` `eraseAt`: two mousemoves before a re-render read stale `shapes`, so erased shapes come back and undo re-adds duplicate ids. Use `setShapes(prev => …)`.
  - Drag mouseup (`Stage.tsx` ~1441-1453, `useSideDrawing.ts`): the undo entry is missing or records a stale position.

  *(edge-case G4 + G5)*
- [x] **F57 · Medium · Reported · Fix. `useSideDrawing` diverges from the tested helpers.** **Resolution:** useSideDrawing seeds with mergeSavedShapes, commits labels with textCommitAction and previews them with shapesWithDraft (keeps z-order, tested), squares with squareConstrain; dead SideDrawing type and stale header removed. useBackdropClose goes with F90.
  - `seed` re-implements `mergeSavedShapes` without its de-duplication, so duplicate saved ids give duplicate shapes and React keys.
  - `commitText` and `withDraft` re-implement `commitLabelDraft`, and `withDraft` moves an edited label to the top of the z-order.
  - `useBackdropClose` duplicates `useModalDialog` without the busy guard.
  - Dead `type SideDrawing`; the header comment says "no zoom/pan".

  Use the shared helpers. *(blind-hunter + edge-case + verification-gap)*
- [x] **F58 · Medium · Reported · Fix. `dicomSelection.ts` abort and cleanup.** A signal that is already aborted still starts `copyDiscToTemp`. On a failed copy check or a `readDicomDir` throw, it doesn't `cancelDiscCopy`, so an incomplete temp copy stays on disk. *(edge-case)* **Resolution:** itemsForSelection starts no copy when the signal is already aborted, and removes the copy (cancelDiscCopy) after a failed or unreadable check (tests).
- [~] **F59 · Medium · Reported · Fix. `sourceScanMessage.ts` gives no feedback on some results.** A scan that finds only DICOM series, or has only DICOM errors, returns null, so no toast is shown (guide §17). Report series counts and failures. *(blind-hunter + edge-case)* **Resolution:** False: Converter/index.tsx opens the DICOM picker (setDicomScan) whenever series or DICOM errors were found, and the picker lists the errors; the toast stays quiet only then.
- [x] **F60 · Low · Reported · Fix. Small `lib/` correctness issues.** **Resolution:** linkedRightTime safe for NaN/0 durations; Ctrl+H any case; impossible card dates unreadable; normalizeFolderPath ignores separator; trapTabKey adds video/summary/contenteditable, drops disabled, follows radio groups; eraser hits outlines only; buildDraggableShape throws for text/eraser; errorWithoutPaths ignores date slashes; exportSize checks the whole estimate until measured (tests except trapTabKey, which needs a DOM).
  - `compareRules.ts`: a right duration of NaN or 0 gives a NaN seek.
  - `shortcutsKey.ts`: Ctrl+H fails with Caps Lock or Shift (use `toLowerCase()`).
  - `fileCard.ts` shows impossible dates such as 13/45.
  - `folderPath.ts` `normalizeFolderPath` ignores the `/` vs `\` difference.
  - `trapTabKey.ts`: the FOCUSABLE list misses `video[controls]`, `summary` and `contenteditable`, includes disabled elements, and radio-group order can let Tab escape.
  - `drawingEngine.hitTestShape` treats outlined circles and rects as filled.
  - `buildDraggableShape` silently turns `text`/`eraser` into a rect.
  - `errorWithoutPaths` matches any slash, including dates.
  - `exportSize.ts` can underestimate the space needed when unticked files are smaller than average.

  *(edge-case + blind-hunter)*
- [x] **F61 · Low · Reported · Fix. Store user-path gaps.** **Resolution:** addLinkedFolder reports skipped files; restore messages no longer show internal ids; displayName is maskForDisplay's single definition. Not changed: a restored playlist is recreated with a new id, so Play all position and NEW badges do not carry over.
  - `store.addLinkedFolder` discards `skipped`; the restore path reports it.
  - Restoring a deleted playlist gets a new id, loses the Play all position and NEW badges, and its messages show internal ids.
  - `displayName` duplicates `maskForDisplay`.

  *(blind-hunter + verification-gap)*

## Group 5 — `Stage.tsx`

- [x] **F62 · High · Reported · Fix. Undo after a capture discards unsaved drawings without asking.** The Undo callback in `onCaptureSaved` (~924-942) calls `useAppStore.setState({selectedRecording:null,…})` directly, which bypasses the navigation guard and `LeaveDrawingsDialog`. Route it through the guard, or refuse Undo while there are unsaved drawings. *(edge-case + blind-hunter)* **Resolution:** Undo of a capture that is on screen now goes through the navigation guard (Save/Discard/Cancel); Cancel keeps the capture.
- [x] **F63 · High · Unverified · Fix. Drawings may be stored at wrong media coordinates when the media is smaller than the stage.** `<video>`/`<img>` use `maxWidth/maxHeight:100%` and are never enlarged (~2568, 2577, comment ~2337). Pointer mapping uses `computeFitScale` (~1353, 1399, 1428, 1454), which does enlarge, and the `DrawingLayer` SVG fills the stage. If real, strokes look correct on screen but are composited elsewhere on Ctrl+S. To settle it, draw on a 320×240 picture in a large window, save, and inspect the PNG. *(verification-gap)* **Resolution:** Confirmed from the code: stage/projector media are never enlarged but pointer mapping and the SVG layer were. Stage maps with computeFitScale(..., false) and DrawingLayer is sized to the shown media box (Stage and projector main mirror); mapping pinned by a drawingEngine test. Not run in npm run dev here.
- [x] **F64 · Medium · Reported · Fix. The global keydown handler has stale dependencies.** The effect at ~1912-2072 omits `rightView`, `annotation`, `stageShapes`, `savedShapeIds` and `thumbVersion`. C, Shift+C and Ctrl+S on the right side bake in an old brightness/contrast, and Ctrl+S can save a new file instead of overwriting in place. Use a ref refreshed every render (the `advanceRef` pattern). *(blind-hunter + verification-gap)* **Resolution:** The global keydown listener is attached once and calls a handler ref refreshed every render (advanceRef pattern).
- [x] **F65 · Medium · Reported · Fix. A right-side in-place save result lands on the wrong recording.** ~1084-1090: if the right side changes before the result arrives, the old picture's shapes and token are applied to the new one. Check `compareRecording?.id === target.id` first. *(edge-case)* **Resolution:** saveRightAnnotated applies a result (reloadAnnotation, markSaved, adopt after Save as new) only while compareRecording is still the saved one.
- [x] **F66 · Medium · Reported · Fix. Keys ignore the active compare side** (guide §7: "the side with the blue border is the one your keys act on"). Space, ←/→, Shift+←/→ and S always act on the left side, and B adds the note to the left recording. *(blind-hunter)* **Resolution:** keySide (tested): Space, arrows, Shift+arrows and S act on the right side when it is active and not linked (linked: the left drives both); B adds the note to the active side's recording at its frame. ComparePanel exposes togglePlay/stepFrames/seekBy/stop/currentFrame.
- [x] **F67 · Medium · Reported · Fix. C saves the wrong content.** **Resolution:** (a) C with the right side active and not ready refuses with a toast. (b) In draw mode an annotated picture's saved drawings are drawn back over its base, so C saves the picture as saved in either mode (both sides).
  - (a) With the right side active but not ready, it saves the *left* frame ("trying main stage instead", ~818). It should refuse.
  - (b) In draw mode on an annotated picture, `imageSrc` is `annotation.basePath`, so C saves the clean base without the drawings shown on screen (~425). Capture what is shown, consistently.

  *(blind-hunter)*
- [x] **F68 · Medium · Reported · Fix. Frame stepping starts from a lagging frame number.** `stepFrame` (~577-590) uses the store's `currentFrame`, which updates only on `timeupdate`/`seeked`, so key repeat collapses several steps into one (guide §3 "exactly one frame"). Use `el.currentTime * fps`. *(edge-case + blind-hunter)* **Resolution:** stepFrame starts from Math.round(video.currentTime * fps); Shift+arrow seeks from the video's own time.
- [x] **F69 · Medium · Reported · Fix. Alt+click in zoom mode doesn't match right-click** (guide §4 step 4). The Alt check (~1531) runs before the zoom-mode branch. When zoomed, Alt+click jumps straight to 100%; at 100% it zooms *in*. Use `rightClickView`. *(blind-hunter)* **Resolution:** Alt+click (primary) in zoom mode uses rightClickView like right-click; outside zoom mode it resets like right-click. Not tried in npm run dev.
- [x] **F70 · Medium · Reported · Fix. Play all picture timer.** The dwell effect (~2266-2290) keeps counting in draw mode, then raises the leave prompt, and Cancel stops Play all; pause it while `drawMode` is on. A NaN or undefined `playAllPictureDurationSeconds` never advances and the banner shows NaN; validate it. *(blind-hunter + edge-case)* **Resolution:** dwellApplies holds the picture timer in draw mode; playAllPictureSeconds falls back to 5 s for a missing/NaN/non-positive setting (tested).
- [x] **F71 · Medium · Reported · Fix. Draw mode on a `kind:'other'` file shows "Still loading media" forever** (~1352-1357). Disable drawing with a clear message. *(edge-case)* **Resolution:** Draw mode (D, pen button) and a draw press refuse on a kind 'other' file with a clear toast.
- [x] **F72 · Medium · Reported · Fix. Duplicated logic in Stage drifts from the tested helpers.** **Resolution:** Ctrl+wheel uses zoomAt and the shared clampZoom; squareConstrain and textCommitAction shared by both sides; captureFrame/tryCaptureComparePane/saveAnnotatedFrame/saveRightAnnotated build on lib/frameCapture (composeFrame, framePng, loadImage).
  - Ctrl+wheel (~2112-2128) re-implements `zoomAt`, and a local `clampZoom` (~614) duplicates the one in `lib/sideView`.
  - Shift-to-square (~1407-1413, also `useSideDrawing.ts:215-219`).
  - The label commit rules (~1674-1712, also in `useSideDrawing`).
  - The capture/annotate pipeline is copied four times (`captureFrame`, `tryCaptureComparePane`, `saveAnnotatedFrame`, `saveRightAnnotated`).

  Extract to `lib/` and reuse. *(verification-gap + blind-hunter)*
- [x] **F73 · Medium · Verified · Decide (D7). S rewinds but doesn't stop.** *(blind-hunter)* **Resolution:** Per D7: S pauses and seeks to 0; Settings shortcut table and guide §3/§20 say Stop pauses and goes back to the start. Not tried in npm run dev.
- [x] **F74 · Medium · Reported · Decide (D8). Full screen while comparing.** *(blind-hunter)* **Resolution:** Per D8: F, double-click and the button put the whole compare area (both sides, compare toolbar, play bar) in full screen while comparing; opening or closing compare leaves full screen. Guide §4 says so. Not tried in npm run dev.
- [x] **F75 · Medium · Reported · Decide (D9). Brightness/contrast is baked into annotated saves.** *(blind-hunter)* **Resolution:** Per D9: annotations.view_json (migration, tested) stores the baked-in brightness/contrast; saveAnnotatedFrame options carry it (parseAnnotationView, tested), export/import keep it, and both sides restore it when an annotated picture is opened. Guide §6 says so.
- [x] **F76 · Low · Reported · Fix. Accessibility.** The label `<textarea>` has no `aria-label`, and its position is fixed when it opens, so it drifts on zoom or resize. The mini-map (`role="img"`) can only be used with a pointer. *(blind-hunter)* **Resolution:** Label textarea has aria-label and is placed from its media point every render (follows zoom/pan/resize); the right side commits its label on a resize as on a zoom; the mini-map is focusable and pans with the arrow keys.

## Group 6 — Renderer components: Playlists, Converter, Import, SidePanel, Settings, Search

- [x] **F77 · Medium · Verified · Fix. Pressing Escape in the new-playlist name field still creates "New playlist".** In `Playlists/index.tsx:146-149` and `SidePanel/Lists.tsx:163-166`, Escape unmounts the input, its `onBlur` then calls `handleCreate()`. Add a cancelled ref, like `renameCancelledRef` in the same file. *(blind-hunter + edge-case)* **Resolution:** Both new-playlist fields (Playlists tab, side-panel Lists) set a cancelled ref on Escape, so the blur that follows creates nothing.
- [x] **F78 · Medium · Reported · Fix. Pressing Escape on a group rename can still commit it.** `PlaylistTree.tsx` ~213-222: same blur-on-unmount problem. Re-entering rename also doesn't reset `renameValue`. *(blind-hunter + edge-case)* **Resolution:** Group rename: Escape sets a cancelled ref the blur checks; starting a rename resets the value to the current name.
- [x] **F79 · Medium · Verified · Fix. A playlist item whose file is missing disappears.** `PlaylistTree.tsx:96` returns `<></>` when `recording` is null. The item can't be removed but still counts toward the totals and Play all. Render a "Missing file" row with a remove button. *(blind-hunter + edge-case)* **Resolution:** An item with no recording renders a 'Missing file' row with its remove (and order) buttons.
- [x] **F80 · Medium · Verified · Fix. The export dialog's file count is wrong when playlists share a file.** `ExportModal.tsx:110-121` `tickedFileCount` counts a recording once across all playlists, but `exportCopyPlan` copies it once per playlist, so the footer count and size estimate are low. It also counts stale exclusions and unloaded trees. Compute the count from `exportCopyPlan(pruneExcluded(...))` in a tested `lib/` helper. *(verification-gap + edge-case)* **Resolution:** Footer count and 'nothing ticked' come from exportFileCount (lib/exportFileCount.ts, tested): exportCopyPlan(pruneExcluded(...)) per ticked playlist, so shared files count once per playlist, stale exclusions are ignored and an unloaded tree counts its itemCount.
- [x] **F81 · Medium · Reported · Fix. Export dialog safety and preview issues.** **Resolution:** A failed preflight shows the safety box ('couldn't be checked'); the false argument is explained; notes.json/bookmarks.json show '(empty)' when unticked; formatBytes has a GB tier (tested); sections numbered 1-3; ticked ids not in the loaded list are dropped.
  - When `export.preflight` rejects, the fallback `patientCount:0` hides the "drive kept safe" confirmation, which main then requires, so the user is stuck.
  - The hard-coded `exportNeedsSafety(...,false)` has no explanation.
  - The package preview always lists `notes.json`/`bookmarks.json` even when they are unticked.
  - `formatBytes` has no GB tier.
  - Section numbering starts at "2 ·".
  - A stale `initialPlaylistId` stays selected invisibly and is sent to preflight and run.

  *(blind-hunter + edge-case)*
- [x] **F82 · Medium · Reported · Fix. Import dialog issues.** **Resolution:** Header ✕ on the done step goes through finish (toast); a failed check says the bad files are left out and the rest imports (guide §15); progress resets at runImport; resolveConflicts uses a latest-request token reset on reopen; the step bar shows Check/Choose/Import/Done.
  - On the done step, the header ✕ calls `closeImport` and skips the result toast (Escape and the backdrop go through `finish`).
  - When `verifyResult.ok === false`, Continue stays enabled with no explanation.
  - `progress` isn't reset at `runImport`.
  - A `resolveConflicts` result can land on a newly reopened session; add a latest-request token.
  - The raw step ids are shown.

  *(blind-hunter + edge-case)*
- [x] **F83 · Medium · Reported · Fix. Converter UI issues.** **Resolution:** Lossless MKV radio disabled (with reason) without a DICOM source; queueActive counts only unfinished jobs; ✕ shows only on finished lines (Cancel first); a progress event beats an older getJobs snapshot; Discard goes through startOnce with Resume; a non-DICOM source without a path says 'No preview for this file'; the picker names the disc only when copying failed; statuses use JOB_STATUS_LABELS.
  - The Lossless MKV format radio is enabled with no DICOM source, then reverted at once by the E-57 effect, so the click looks ignored.
  - `queueActive = jobs.length > 0` counts finished jobs, which hides the one-file preview (guide §17).
  - The job ✕ works on a running job with no confirmation.
  - An `onProgress` event can be overwritten by an older `getJobs` snapshot.
  - Discard can race the resume enqueue.
  - A non-DICOM source without `filePath` is labelled "DICOM series".
  - `DicomPickerModal` shows a misleading "Could not copy the disc" message.
  - Status is shown as raw enum values.

  *(blind-hunter + edge-case)*
- [x] **F84 · Medium · Reported · Fix. Side-panel failures are silent and lose typed text.** **Resolution:** VideoNotes: saves, move, add and Undo report failures; a failed delete keeps (and re-saves) the typed text; a jump to a linked-folder-only recording looks it up with getRecording. Search ribbon: failures reported, one toggle at a time, Undo skips if re-bookmarked. Bookmarks Undo skips if re-bookmarked. Add current video checks for duplicates (store).
  - `VideoNotes.tsx`: `saveNoteText`, `moveVideoNote`, `addVideoNote`, the Undo re-add and `videoNotes.update(...).then(done)` have no catch.
  - `handleRemove` discards the draft before `await removeVideoNote` with no try/catch, so a failed delete loses the text.
  - The ribbon `addMark`/`removeMark` in `Search.tsx:46-54` have no `reportFailure`, and a double click makes duplicate bookmarks.
  - `Lists.tsx:224` `addCurrentRecordingToActivePlaylist` has no catch and no duplicate check.
  - In `Bookmarks.tsx:241`, Undo after re-bookmarking duplicates the bookmark.
  - `VideoNotes` jumps to a note on a linked-folder-only recording show a false "no longer in library" (no `getRecording` fallback, unlike Bookmarks A-32).

  *(blind-hunter + edge-case + verification-gap)*
- [x] **F85 · Medium · Reported · Fix. Add-videos and new-from-folder races.** **Resolution:** AddVideosModal re-reads the playlist before adding and skips what is there (refuses if it can't read it); NewFromFolderDialog creates via IPC and refreshes separately, so a failed refresh isn't 'not created'; Add to names and links into the open playlist only (playlistDetail.id === activePlaylistId).
  - `AddVideosModal.tsx` ~124-126: rows ticked before `getTree` resolves, or after a `contentsError`, are added again as duplicates.
  - `NewFromFolderDialog.tsx`: if `createPlaylist` succeeds but the refresh rejects, it reports "not created", so a retry makes a duplicate.
  - During a playlist switch, the button can name one playlist and link into another.

  *(edge-case)*
- [x] **F86 · Medium · Reported · Fix. Settings issues.** **Resolution:** Import and export recent folders go through pushRecentFolder (normalised, tested); the Export dialog opens in the Default export folder whatever Remember is set to (Remember only updates it); the Hide-names description says what it does (guide §13); Database line shows the library's patient and recording counts. Also corrected the Export dialog note that said note/bookmark text isn't masked (export.ts masks it, guide §14).
  - `pickImportFolder` de-duplicates by exact string (`SettingsModal.tsx:148`), but the export side normalises, so duplicate chips appear.
  - "Default export folder" works only when "Remember last export folder" is on.
  - The "Hide patient names by default" description understates what it does.
  - "Database connected." is a fixed string.

  *(blind-hunter + edge-case + verification-gap)*
- [x] **F87 · Low · Reported · Fix. Playlist tree usability.** **Resolution:** ✕ removes with an Undo toast that re-adds the item (a group with its contents) via restorePlaylistItems; ⇤ and a drop on the list move an item back to the top level (moveItemToGroup accepts null, refuses files inside linked folders, IPC validates); drags use PLAYLIST_ITEM_DRAG_TYPE (draggedPlaylistItemId, tested); colours are theme variables; the expand label names linked folders. Guide §11 updated.
  - Removing an item (even a group with its whole subtree) has no confirmation or Undo.
  - Moving into a group is drag-only, with no way back to the top level.
  - Drag uses numeric `text/plain`, so a foreign drop of "12" moves item 12; use a custom MIME type.
  - Colours are hard-coded hex values.
  - The expand label says "group" on linked folders.

  *(blind-hunter + edge-case)*
- [x] **F88 · Low · Reported · Fix. The shortcut table and the code disagree.** Settings says F2/Delete act on "the playlist or playlist item", but only the playlist is handled. "Delete playlist (Del)" works only when `tab === 'playlists'`. In `Playlists/index.tsx` ~367, a context-menu Rename followed by a `selectPlaylist` rejection leaves `renamingId` set. *(blind-hunter + edge-case)* **Resolution:** F2/Delete act on a focused tree item (rename a group or folder, remove with Undo); Delete deletes the selected playlist from the side-panel Lists too; context-menu Rename starts only after the playlist switch succeeds.
- [x] **F89 · Low · Reported · Fix. SearchEverything.** **Resolution:** Notes search reads every note (videoNotes.listAll) when it opens and a note result opens its recording before seeking; recent rows are the list with no query (arrow keys, Enter); combobox/listbox/option semantics with aria-activedescendant; a bookmark or note whose target is gone says so (getRecording fallback for linked-folder files); the highlight is clamped to the list.
  - The notes search covers only the open recording, although the box says "notes".
  - The recent rows can't be reached by keyboard, and there are no listbox semantics.
  - A missing bookmark target does nothing on Enter, with no feedback.
  - `activeIndex` can point past the end after the list shrinks.

  *(blind-hunter + edge-case)*
- [x] **F90 · Low · Reported · Fix. Dialog plumbing and accessibility.** **Resolution:** ExportModal, NewFromFolderDialog and SettingsModal use useModalDialog (useBackdropClose removed); bookmark reminder inputs have aria-labels; both Rescan buttons have aria-labels; the VideoNotes comment names 'Move here'.
  - `ExportModal`, `NewFromFolderDialog` and `SettingsModal` hand-roll focus trap, Escape and backdrop handling instead of `useModalDialog`.
  - Bookmark reminder inputs have no `aria-label`.
  - The Rescan button has only a `title`.
  - The VideoNotes doc comment ("＋") doesn't match the button ("Move here").

  *(blind-hunter)*

## Group 7 — Renderer shell and other components (App, ProjectorWindow, Compare*, FileListPanel, DrawToolbar…)

- [x] **F91 · Medium · Verified · Decide (D3). No Content-Security-Policy.** *(blind-hunter + verification-gap)* **Resolution:** Partly false: the packaged build already got a strict CSP from a build-only plugin. Per D3 the CSP now sits in src/renderer/index.html (no remote origins, file:/blob:/data: for media); a serve-only plugin relaxes script-src/connect-src for hot reload. electron-vite build checked (one CSP, script-src 'self'); csp.test.ts pins it. npm run dev not exercised.
- [x] **F92 · Medium · Reported · Fix. Projector window robustness** (`ProjectorWindow.tsx`). **Resolution:** Settings are read on their own (a failure keeps names hidden, the header still loads); kind 'other' never goes through playback.preview and shows the placeholder on either side; an image that fails with no base shows 'Couldn't load this recording' and no shapes; both sides share the laser frame loop. main.tsx: a missing/NaN id was already shown black by shownRecordingId (CR-46), so unchanged.
  - A rejected `settings.get()` fails the whole load, and the header is never fetched (~93-97).
  - A `kind:'other'` file goes through `playback.preview` before the `isOther` check (~99).
  - On an `img` error with no `baseImagePath`, the audience sees a broken image and the shapes stick (~204-207).
  - `CompareMirror` renders a `<video>` for a right side of `kind:'other'`.
  - `RecordingMirror` lacks `CompareMirror`'s `hasLaser` frame loop, so the laser freezes or jumps on the main side.
  - `main.tsx:8`: a missing or NaN `recordingId` loads recording 0 or NaN instead of a black screen.

  *(blind-hunter + edge-case + verification-gap)*
- [x] **F93 · Medium · Reported · Fix. Escape on the first-run tour also triggers App's Escape actions.** `FirstRunTour.tsx:93-103`: App's window listener was registered first, so `stopImmediatePropagation` comes too late. The query is cleared, the side panel closes, or compare exits. Register the tour listener in the capture phase. The listener also uses a stale `finish` and fires inside text fields. *(blind-hunter + edge-case)* **Resolution:** The tour's Escape listener is in the capture phase (runs before App's), reads finish through a ref, and leaves Escape in text fields alone.
- [x] **F94 · Medium · Reported · Fix. Window drop and the P key.** **Resolution:** Window drop: skipped if a panel handled it, refused with a toast behind an open dialog, says when only the first item is used; dragover accepts only file drags. P ignores Ctrl/Meta/Alt and auto-repeat.
  - In `App.tsx` `onDrop`, a dropped folder opens Import even while another `aria-modal` dialog is open. Only the first item is used, silently. `onDragOver` accepts non-file drags.
  - `App.tsx:170-173`: P fires with Ctrl/Meta/Alt held and on auto-repeat, so it can add to the playlist several times.

  *(blind-hunter + edge-case)*
- [x] **F95 · Medium · Reported · Fix. The right compare pane has no load-error state.** In `ComparePanel.tsx`: **Resolution:** ComparePanel: img/video onError shows 'Couldn't show this recording' with Choose another (capture then refuses); play() rejection caught; step and seek clamp to the duration; the Play button shows Play/Pause from the video's state; −1/+1 and Play have aria-labels.
  - The `<img>`/`<video>` have no `onError` (~553-581), so the pane stays black and drawing is disabled silently (the projector has an E-91 fallback).
  - `void el.play()` has no catch (~272).
  - `step()` doesn't clamp to the duration.
  - The Play button never reflects playing or paused, and −1/+1 lack `aria-label`s.

  *(blind-hunter + edge-case)*
- [x] **F96 · Medium · Reported · Fix. `CompareKeepDialog` can be resolved twice.** `addingRef` guards only Add. "Don't add", Escape or the backdrop can still `resolve(null)` while the add is running. Use one resolved guard and pass `busy` to `useModalDialog`. *(blind-hunter)* **Resolution:** One resolved guard covers Add, Don't add, Escape and the backdrop; busy is passed to useModalDialog while the add runs and both buttons are disabled.
- [x] **F97 · Low · Reported · Fix. CompareChooser.** **Resolution:** Reopening resets This PC (ids and records); a drop while adding says so; a row with no patient/folder shows no stray ' · '; added files are kept by their own record so a failed loadPatients still lists and allows picking them; CompareFoldersDialog reports picker and default-folder failures.
  - The reset misses `pcRecordingIds`, so released files stay in "This PC".
  - A drop while busy is silently ignored.
  - A fallback row's second line renders as " · ".
  - A `loadPatients` rejection after a borrow leaves "This PC" empty and the pick can't be confirmed.
  - `CompareFoldersDialog` `addFolder` swallows picker and default-folder errors.

  *(blind-hunter + edge-case)*
- [x] **F98 · Low · Reported · Fix. FileListPanel.** **Resolution:** Border side and show/hide arrows follow fileListPosition; the collapsed strip has aria-label and aria-expanded (Hide button too); the Ctrl+click compare pick is cleared when a filter changes.
  - Always uses `borderLeft` and right-facing arrows, even when `fileListPosition === 'left'`.
  - The collapsed strip lacks `aria-label`/`aria-expanded`.
  - The Ctrl+click compare pick survives filter changes, so compare can open with a file the user can't see.

  *(blind-hunter)*
- [x] **F99 · Low · Reported · Fix. Small UI items.** **Resolution:** Status dot reflects whether the patient tree read (store libraryReadFailed); note marks are keyed by time and reachable with Tab; DrawToolbar imports at the top, flyouts take arrow keys and Escape; RelinkDialog toast never empty; TitleBar isMaximized caught and not applied after a newer change event, all window buttons titled; CompareDiscardDialog never says '0 drawings'; PlayAllBanner disables Previous at the first item, says Next ends Play all at the last, SVG icons; every button without a type now has type="button" (93 across the renderer).
  - App's "connected" status dot ignores whether the DB actually loaded.
  - Transport note marks can't be reached by keyboard and are keyed by index.
  - DrawToolbar has imports in the middle of the file, and its flyouts have no Escape or arrow keys.
  - RelinkDialog can show an empty toast (no `|| 'unknown error'`).
  - TitleBar's `isMaximized()` has no catch, can apply a stale value, and Minimize/Close lack titles.
  - CompareDiscardDialog can say "0 drawings".
  - PlayAllBanner never disables Prev/Next at the ends and uses emoji glyphs.
  - Buttons lack `type="button"`.

  *(blind-hunter + edge-case)*

---

## Test-coverage gaps (verification-gap lens; all Medium, Fix = extract the logic into a pure module and add a colocated test)

Group 1 (main storage/import)
- [x] **T1** `playlists.ts` `insertRecordingAfter`: capture placement (sibling shift, linked-folder anchor, append fallback). Move it to an Electron-free `playlistRows.ts` that takes a `Db`, and test it with sql.js. **Resolution:** playlistRows.ts insertRecordingAfterRows + playlistRows.test.ts.
- [x] **T2** `playlists.ts` `syncFolderChildren` and `relinkFolder`: no duplicates on rescan, `added_at` set only on rescan, the descendant path rewrite. **Resolution:** relinkFolderRows and writeFolderLevel (the sync's DB step) tested in playlistRows.test.ts.
- [x] **T3** `import.ts` ~448-484: re-import reuses the same patient (E-27), and keep-separate ids don't mint `P1-3`. Extract `resolveImportedPatient(db, …)`. **Resolution:** resolveImportedPatient(db, ...) extracted to importIds.ts and tested (re-import reuses the folder's patient, keep-separate never mints P1-3).
- [x] **T4** `scan.ts` ~300-328: the case-variant `storedPath` (CR-50) is only tested by a copy of the logic. Extract the folder write step. **Resolution:** The folder write step is writeScannedFolder (with storedScanPath) in recordingRows.ts, used by scan.ts and tested against sql.js, including the case-variant path.
- [x] **T5** `diskImport.ts` `importFilesIntoLibrary`: attach for `assessment_id NULL`, existing rows untouched, `.dcm` skipped. Inject `Db`. **Resolution:** importFilesCore tested against sql.js (attach for assessment_id NULL, known rows untouched, .dcm skipped, no empty visit on probe failure).

Group 2 (main media/export)
- [x] **T6** `converter.ts` `resolveFormat`, the lossless-only-for-DICOM skip, and `deIdentify` → `stripMetadata`. **Resolution:** Extracted to converterPlan.ts and tested in converterPlan.test.ts.
- [x] **T7** `converter.ts` the first output-name pick (source, other jobs, disk, `.part`). **Resolution:** Extracted to converterPlan.ts and tested in converterPlan.test.ts.
- [x] **T8** `converter.ts` `enqueue` de-duplication against running, stopping and canceled jobs. **Resolution:** Extracted to converterPlan.ts and tested in converterPlan.test.ts.
- [x] **T9** `converter.ts` `destinationForJob` fallback order and `usedFallback`. **Resolution:** Extracted to converterPlan.ts and tested in converterPlan.test.ts.
- [x] **T10** `converter.ts` `isFolderInUse` job→paths mapping (series files + DICOMDIR, CR-13). **Resolution:** Extracted to converterPlan.ts and tested in converterPlan.test.ts.
- [x] **T11** `ffmpeg.ts` `parseFrameRate`/`probe`: fps and frame-count derivation. Extract `parseProbe(stdout)`. **Resolution:** parseProbe/parseFrameRate moved to Electron-free src/main/probeParse.ts (ffmpeg.ts probe calls it) and tested: fps sources, nb_frames vs fps x duration, format duration, stream choice, no video.
- [x] **T12** `dicomDir.ts`: multiple series and patients, an empty series, a nested DICOMDIR. **Resolution:** dicomDir.test.ts: several patients and series (own patient, study date not carried over), an empty series dropped, a DICOMDIR one folder down.
- [x] **T13** `export.ts` ~281-295: note and bookmark masking and per-copy fan-out. **Resolution:** perCopyEntries (shared/exportContents.ts) does the notes/bookmarks fan-out and masking in export.ts; tested in exportNaming.test.ts with the real namer.
- [x] **T14** `export.ts` ~196-203: case-insensitive de-duplication of playlist folder names. **Resolution:** playlistFolderNames (main/exportNaming.ts) does the case-insensitive folder de-duplication; tested.

Group 3 (IPC/preload/shared)
- [x] **T15** `library:deleteCapture`: the captures-only guard and the unlink-then-delete order. A regression here could delete an original recording. **Resolution:** The capture-only guard and unlink-then-delete order live in src/main/captureDelete.ts (used by library:deleteCapture) and are tested: refusal touches nothing, order, kept rows on failure, ENOENT.
- [x] **T16** `library:saveAnnotatedFrame` / `saveNewAnnotatedPicture`: the warnings and the decision to drop the base. Extract `annotatedSaveOutcome`. **Resolution:** annotatedSaveOutcome (src/main/saveOutcome.ts) decides the warnings and dropping the base for a first annotated video frame; tested. saveNewAnnotatedPicture's two early returns are direct and unchanged.
- [x] **T17** `result()` / `saveCapture` / `saveCompareFrame`: `recordingId` and `'saved-elsewhere'`; Undo depends on them. **Resolution:** result() is saveResult in src/main/saveOutcome.ts (saved-elsewhere once, recordingId); tested.
- [x] **T18** `library:getPatientTree` assembly and the `otherFilesCache` mtime check. **Resolution:** assemblePatientTree and createMtimeCache (src/main/patientTree.ts) do the tree assembly and the otherFiles mtime cache for library:getPatientTree; tested.
- [x] **T19** Preload channel names vs `ipcMain.handle`/`on` registrations: add `src/main/ipcChannels.test.ts`, a source-scan test like `maskingCallSites.test.ts`. **Resolution:** src/main/ipcChannels.test.ts scans both preloads and main: every invoke has a handle, every send an ipcMain.on, every listened event is sent by main, every handle is used.

Group 4 (state/lib)
- [x] **T20** `store.ts` Play all realignment keeps the same occurrence (see F51). **Resolution:** queueIndexAfterSelect tests in playQueueIndex.test.ts.
- [x] **T21** `store.ts` ~512/517/568: the `patients` masking rule, inline three times. Extract `displayedPatients(raw, hide)`. **Resolution:** displayedPatients in lib/storeRules.ts, used at all three sites (tested).
- [x] **T22** `store.ts` ~1163-1195: the resume-prompt gates (`rememberPosition`, <3 s, no seek for pictures). **Resolution:** resumeOffer / resumeSeekFor in lib/storeRules.ts (tested).
- [x] **T23** `useSideDrawing` `commitText`/`withDraft` pinned to `commitLabelDraft`; z-order preserved. **Resolution:** textCommitAction/shapesWithDraft tests in drawingHandoff.test.ts (z-order kept).
- [x] **T24** No tests for `useSideDrawing.ts`, `trapTabKey.ts`, `folderPath.ts`, `drawingShapes.tsx` or `store.ts`. The `staleLoads.mayClearPlaybackLoading` test checks an identity function. **Resolution:** trapTabKey's wrap and radio rules (tabWrapTarget, radioTabStop) and drawingShapes' textBox/shapeOpacity/arrowHeadPoints are tested; folderPath has pushRecentFolder/nearest tests; useSideDrawing's logic is in drawingEngine/drawingHandoff (tested, T23/T28/T29) and store rules in storeRules.ts (tested); the identity mayClearPlaybackLoading and its test are gone. The hook and store themselves stay untested (no DOM/React test setup, by policy).

Group 5 (Stage)
- [x] **T25** Ctrl+wheel zoom should use `zoomAt`/`clampZoom` from `lib/sideView`. **Resolution:** Ctrl+wheel goes through zoomAt (sideView, already tested).
- [x] **T26** Navigation-guard decision (Stage ~390-408): the first switch is kept, a close replaces it, then the right-side prompt. **Resolution:** leavePromptAfter in lib/stageRules.ts (tested), used by the navigation guard.
- [x] **T27** Stage Esc layer order (~2202-2256). Extract `stageEscLayer(state)`. **Resolution:** stageEscLayer in lib/stageRules.ts (tested), used by the Esc capture handler.
- [x] **T28** Shift-to-square constraint: extract `squareConstrain` into `drawingEngine.ts` and use it on both sides. **Resolution:** squareConstrain in drawingEngine.ts (tested), used on both sides.
- [x] **T29** Label commit rules: extract `textCommitAction` and use it on both sides. **Resolution:** textCommitAction in drawingHandoff.ts (tested), used by both sides and commitLabelDraft.

Group 6 (components)
- [x] **T30** Converter "unfinished" status set, repeated four times. Extract `isUnfinishedJob`/`unfinishedSources`. **Resolution:** isUnfinishedJob/unfinishedSources in lib/converterRules.ts (tested) replace the repeated status sets.
- [x] **T31** Converter preset/format coupling. Extract `nextPresetState`. **Resolution:** nextPresetState in lib/converterRules.ts (tested) drives preset, format and the no-DICOM fallback.
- [x] **T32** `Import/index.tsx:48` `patientLabel` masking. Add `localName`/`importedName` to `SENSITIVE_EXACT` in `maskingCallSites.test.ts`. **Resolution:** localName/importedName added to SENSITIVE_EXACT; patientLabel renamed maskedPatientLabel so the check recognises it.
- [x] **T33** Export `tickedFileCount` vs `exportCopyPlan` (see F80). **Resolution:** exportFileCount.test.ts covers shared files, duplicates, pruned groups, stale ids and unloaded trees.
- [x] **T34** Recent-folder push at three sites. Add `pushRecentFolder` and `folderPath.test.ts`. **Resolution:** pushRecentFolder in lib/folderPath.ts (tested), used by Settings (both lists, chips) and the Export dialog.
- [x] **T35** Bookmarks/VideoNotes debounce, flush and delete-cancel (E-54/E-55). Extract `createDebouncedSaver`. **Resolution:** createDebouncedSaver in lib/debouncedSaver.ts (tested: pause, flush once, cancel on delete, flushAll) used by Bookmarks and VideoNotes.
- [x] **T36** AddVideosModal partial-failure untick logic. **Resolution:** idsToAdd/afterPartialAdd in lib/playlistAdd.ts (tested).
- [x] **T37** NewFromFolderDialog `linkFailed`/`describeLink` rollback rule. **Resolution:** linkFailed/describeLink in lib/playlistAdd.ts (tested).
- [x] **T38** SettingsModal `nearest()` tie-breaking. **Resolution:** nearest moved to lib/folderPath.ts with tie-breaking tests.

Group 7 (shell)
- [x] **T39** Untested inline logic: **Resolution:** Extracted and tested in lib/t39Rules.test.ts: projectorShapes (projectorMirror.ts), unsavedDrawingCount (annotationDiff.ts, the right side's Discard count), appEscapeAction (lib/escapeLayer.ts, App's Escape layers), runStartupLoads (lib/startupLoads.ts), nextComparePick (fileStep.ts).
  - The projector shape selection on fallback (`burnedShapeIds`): extract `projectorShapes`.
  - The right-side unsaved count that drives the Discard prompt.
  - App's Escape layer order (`lib/escapeLayer.ts`).
  - The A-65 startup loads (`lib/startupLoads.ts`).
  - The Ctrl+click compare pair (`nextComparePick` in `fileStep.ts`).

---

## Rejected during triage (no action)

- `dicom-parser.d.ts` lacks `untilTag`, "so typecheck fails": **false**. `npm run typecheck` passes on `5e54518`. Only the header comment is stale (kept in F35).
- `AddVideosModal.tsx` shows `{g.name}` unmasked: **false**. `groups` come from the store's `patients`, which are already masked (`store.ts` ~568).
- `settingsCodec.ts` lacks an upper bound on `playbackSpeed` (>16 throws): **low, rejected**. It is only reachable through a renderer bug, since the UI offers fixed choices.
- `ipc/projector.ts` `getAllDisplays()` returns an empty array: **false**. It is unreachable on a running desktop.
- `FileListPanel` `patient.name` unmasked: **false**. The reviewer itself noted the store's `patients` are masked.
- Duplicate restatements of findings above (several "Other findings" entries) were merged into their F entries.

## Follow-up

- Re-run the **Group 2 edge-case hunter**, which failed on a rate limit.
- After fixing, run a fresh review of the branch diff.
