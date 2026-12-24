# ECM Player — Whole-Codebase Code Review Findings (23 December 2026)

- **Date:** 2026-12-23 · **Branch:** `develop` @ `32a8e48` (`32a8e48e8943621de3a1863cc77683283855064d`)
- **Scope:** all non-test source files under `src/`, plus the build config, reviewed in 7 groups. `theme.css` was not reviewed.
- **Method:** BMad code-review workflow, no-code mode, no plan. Three independent reviewers per group (blind hunter, edge-case hunter, verification-gap), 21 in all. The user guide (`resource docs/ECM Player — User Introduction.md`) was the reference for intended behaviour. No reviewer failed.
- **How it was checked:** by reading the code. The app, the tests, the typecheck and the build were **not** run, and no app code was changed.
- **Triage:** 390 raw findings, merged into the findings below.
- **Earlier review:** `CODE-REVIEW-FINDINGS.md` (17 December, all closed). Its decisions D1–D11 still stand.

## How to use this document (for AI fix agents)

1. **Take one finding, or one small group in the same file, per task.** Read `AGENTS.md` first; its rules on masking, the projector API, `partFiles`, sql.js transactions, ffmpeg and pure-module tests all apply.
2. **The ids here start with N** (`N1`, `ND1`, `NT1`). Comments in the code that say F, T, D, E, A or CR refer to earlier reviews.
3. **Status:**
   - `Verified`: the claim was checked against the code during triage. It was not reproduced in the running app unless the text says so.
   - `Reported`: a reviewer found it, and part of it was not re-checked. **Confirm it in the code first.**
   - `Unverified`: plausible but uncertain. The text says what would settle it.
4. **Route:**
   - `Fix`: the fix is clear.
   - `Fix (ND…: a)`: the product owner has chosen option (a) of that decision. Build it as described under **Decisions**.
5. **Find code by function name.** Line numbers are from `32a8e48` and move as fixes land.
6. Where a fix needs a test, put the logic in a pure module and add a colocated `*.test.ts`, so that the test fails before the fix. Both `npm run typecheck` and `npm test` must pass.
7. If a fix changes what the user sees, update the user guide in the same task.
8. When done, tick `[x]` and add a short `**Resolution:**`. If a finding turns out false, mark it `[~]` with one line of evidence.

**Severity** (rarity is not considered):
- **High:** data loss, patient-data exposure or a security risk, a silently wrong result, or a broken function with no way round it.
- **Medium:** broken but noticeable, or limited in reach.
- **Low:** minor or cosmetic.

## Summary

| | Count |
|---|---|
| High | 27 |
| Medium | 97 |
| Low | 11 |
| **All findings** | **135** |
| Decisions, all made (included above) | 10 |
| Test-coverage gaps (all Medium) | 46 |
| Rejected | 5 |

By status: 132 verified, 1 reported, 2 unverified.

### High findings at a glance

- **N1** Re-importing the same export overwrites a picture the user has annotated since.
- **N2** A package without `checksums` says "All files verified" but imports no media. *(ND2: a)*
- **N3** A failed save to disk is treated as "nothing was written", although the row is in memory and is saved later.
- **N4** A `.tmp` database kept because it could not be read is overwritten at once.
- **N5** A rescan silently moves recordings back to a patient the user did not choose.
- **N28** Cancel or Pause can delete a file or folder this conversion never wrote.
- **N29** Cancel or Pause during the last step leaves a library entry for a deleted file.
- **N30** Resuming an interrupted batch uses the newest batch's settings for older jobs, so De-identify can be lost.
- **N31** A cut-off lossless JPEG frame decodes to an invented picture and is reported as done.
- **N32** Pictures from a disc can be joined into a video in the wrong order.
- **N33** A series with clips of different frame rates becomes one video at a single speed. *(ND3: a)*
- **N34** After a restart, a disc series is converted with frames missing and reported as done.
- **N35** Swapping the disc before a queued job runs can save another patient's images under the first patient's name.
- **N36** A series listed twice in a DICOMDIR loses one half without notice.
- **N37** Unusual bit layouts produce a wrong picture without an error.
- **N51** The export's checksum is taken from the copy, so a file damaged while copying is reported as intact.
- **N52** An export with names hidden still carries names stored inside the video and picture files. *(ND1: a)*
- **N56** Patient IDs stay in exports with names hidden when a digit follows a separator.
- **N58** Electron 33 no longer gets security fixes. *(ND5: a)*
- **N71** If the settings can't be read at startup, real patient names are shown.
- **N72** Turning on Hide patient names doesn't tick De-identify in an open Converter tab.
- **N77** Play all opens each video paused, so a playlist does not play by itself.
- **N84** A picture saved with changed brightness is shown, projected and captured with the change applied twice.
- **N86** On the right side, changes to drawings that were saved once are lost without a question.
- **N87** After a Swap, an outdated drawing layer can overwrite newer saved drawings without the conflict question.
- **N107** Deleting a playlist, or undoing it, can lose its contents when the list fails to refresh.
- **N124** When a batch ends, its results disappear, including failures.

---

## Decisions (all made on 2026-12-23)

The product owner chose option (a), the recommended one, for every question. Build that option; the others are kept for the record.

- [x] **ND1. Exports with names hidden: what about names stored inside the files?** (N52) — **Decided 2026-12-23: (a)**
  - (a) Strip the metadata while copying, by remuxing videos with ffmpeg and dropping picture tags, without re-encoding. **Recommended**: the export already promises hidden names.
  - (b) Copy unchanged and warn in the dialog and guide §14.
- [x] **ND2. Old export packages without checksums** (N2) — **Decided 2026-12-23: (a)**
  - (a) Import the media the playlists list, and say "could not be verified". **Recommended**: old teaching sets stay usable.
  - (b) Refuse them with a clear message.
- [x] **ND3. DICOM series with clips of different frame rates** (N33) — **Decided 2026-12-23: (a)**
  - (a) Make one copy per clip, each at its own speed. **Recommended**.
  - (b) Refuse the series with a message.
  - (c) Join them as now and show a warning.
- [x] **ND4. DICOM window and rescale values** (N38) — **Decided 2026-12-23: (a)**
  - (a) Use the file's own window for viewing formats, and keep the full range for the lossless archive. **Recommended**.
  - (b) Keep today's scaling and warn when the file has a window.
- [x] **ND5. Upgrading Electron** (N58) — **Decided 2026-12-23: (a)**
  - (a) Upgrade to a supported version as its own task, then check playback, the projector, the installer and `check:ffmpeg`. **Recommended**.
  - (b) Stay on 33 and record the risk.
- [x] **ND6. Names inside editable boxes while names are hidden** (N75) — **Decided 2026-12-23: (a)**
  - (a) Show the masked text until the box is clicked, and make the note searches match the masked text. **Recommended**.
  - (b) Leave them readable and say so in guide §13.
- [x] **ND7. Dragging to reorder a playlist** (N109) — **Decided 2026-12-23: (a)**
  - (a) Build it. **Recommended**: the guide and the status bar both promise it.
  - (b) Remove it from guide §11 and the status bar; the ↑ ↓ arrows remain.
- [x] **ND8. Re-importing a package whose patient was already settled** (N11) — **Decided 2026-12-23: (a)**
  - (a) Don't ask again, and say which patient it goes to. **Recommended**: keeps the earlier choice (E-27).
  - (b) Ask, and move the earlier import when the answer changes.
- [x] **ND9. Closing the app while Compare holds a borrowed file** (N104) — **Decided 2026-12-23: (a)**
  - (a) Ask the same "add to a patient?" question before closing. **Recommended**: it is what the guide describes for closing compare.
  - (b) Keep releasing it silently, and say so in the guide.
- [x] **ND10. The + on a playlist group** (N115) — **Decided 2026-12-23: (a)**
  Guide §10 says it adds the video on screen; it opens the Add videos window.
  - (a) Change the guide. **Recommended**: the window can do both.
  - (b) Change the button.

---


## Group 1 — Main process: storage, import, library

- [x] **N1 · High · Verified · Fix. Re-importing the same export overwrites a picture the user has annotated since.** `src/main/import.ts:426-440` with `copyViaPart` in `src/main/partFiles.ts:95-113`. A destination whose SHA-1 differs from the package is replaced. An imported annotated picture that was later re-saved in place (`ipc/library.ts`, `library:saveAnnotatedFrame`) always differs, so the old pixels replace the new ones while the database keeps the new shapes. Fix: when the destination's library row has a local annotation, keep the local file and skip the copy. Test: mismatching destination + annotated row → not replaced. *(edge-case, verification-gap)*
  **Resolution:** `localPictureToKeep` (`importDedupe.ts`): when the destination's library row has a drawing and the file is there, the copy is skipped and playlists, notes and bookmarks link to the local file. Tests in `importDedupe.test.ts`.
- [x] **N2 · High · Verified · Fix (ND2: a). A package without `checksums` says "All files verified" but imports no media.** `verifyImportPackage` (`src/main/import.ts:237-263`) counts bad files over an empty list, so `ok` is true. `mediaKeysToImport(undefined)` (`src/main/importShape.ts:105`) returns `[]`, so no recording, note or file bookmark is imported, and the import still reports success. See ND2. *(blind-hunter, verification-gap)*
  **Resolution:** In a package without checksums the media the playlists list is imported (a path outside `media/` refuses the package), and the check step says how many files "could not be verified". A file present but without a checksum is 'unverified', not 'missing'. The oldest notes, which name a recording number, go to the one file carrying that number; notes and bookmarks left out are counted on the done step. Tests: `importShape.test.ts`, `importCheck.test.ts`.
- [x] **N3 · High · Verified · Fix. A failed save to disk is treated as "nothing was written", although the row is in memory and is saved later.** `dbWrap.ts` throws `PersistFailedError` *after* the COMMIT. Callers treat it as a rollback:

  - `src/main/ipc/library.ts:326-336` and `607-618`: `createAnnotation` throws, so the clean base picture is deleted. The next successful save stores an annotation that points at the missing base, and the drawings can never be edited again.
  - `ipc/library.ts:315-324`, `354-361`, `599-605`, `638-644`: a picture that is listed is reported as "not in library", with no Undo.
  - `src/main/importVisits.ts:178-194`: a file that was added is reported as skipped, and a compare borrow is never registered, so "Don't add" can't remove it.

  Fix: on `PersistFailedError`, read the row back and carry on as added. Delete the base only when no annotation row exists. Test with a database whose persist fails.

  *(blind-hunter, edge-case, verification-gap)*

  **Resolution:** Fixed at the source instead of in each caller: a write whose disk save fails returns normally (`dbWrap.ts`), so no caller can take it for a rollback. `persistRetry.ts` tries again every 10 seconds until it is saved, and the quit path tries once more; the window shows one bar until then. A replaced annotation base stays on disk while the library file may still refer to it (`annotations.ts`). Real database errors still throw. Tests: `dbWrap.test.ts`, `persistRetry.test.ts`.
- [x] **N4 · High · Verified · Fix. A `.tmp` database kept because it could not be read is overwritten at once.** `src/main/dbFile.ts:157-187` keeps an unreadable `.tmp` for the next launch, because it may hold the newest write. `migrate()` (`src/main/db.ts:53`) then always saves, which reopens the same `.tmp` for writing. Fix: retry the read, then rename the file aside (for example `.tmp.unread`) before anything can save. Test in `dbFile.test.ts`. *(edge-case)*
  **Resolution:** `loadDbFile` retries the read for about a second, then renames the unread `.tmp` to `ecm-player.sqlite.unread-<time>`. If the rename is blocked too, `createDbFileWriter` tries it again before each save and saves nothing until it works (the change stays in memory, N3). The user is told that the last changes may be missing and where the file is, and the start-up sweep of drawing bases is skipped that time. Tests in `dbFile.test.ts`.
- [x] **N5 · High · Verified · Fix. A rescan silently moves recordings back to a patient the user did not choose.** In compare, a file from an unscanned patient-named folder can be added to another patient (`src/main/borrowed.ts:219`). The next scan runs `patient_id = excluded.patient_id` (`src/main/recordingRows.ts:68-70`) and files the visit back under the folder's patient. Fix: mark the visit as filed by the user in `keepBorrowed`, and leave marked visits' patient alone. Test: keep under B, rescan → still B. *(blind-hunter, edge-case, verification-gap)*
  **Resolution:** A new `assessments.patient_by_user` column is set when compare's "Add" moves a visit to another patient. `writeScannedFolder` leaves such a visit's patient alone and does not create the folder's own patient. Visits moved before this fix carry no mark and can't be recognised. Tests: `recordingRows.test.ts`, `dbSchema.test.ts`.
- [ ] **N6 · Medium · Verified · Fix. The app will not open when the first save at startup fails.** `src/main/db.ts:52-53`: `migrate` always saves, even with nothing to migrate. With a full disk or a briefly locked file, `initDb` rejects and the user sees "ECM Player could not start", although the library loaded. The needless save also replaces `.bak` at every launch. Fix: save only when something changed, and let a `PersistFailedError` leave the database dirty for a later retry. *(blind-hunter, edge-case)*
  **Partly done:** the failed start is closed by N3: a first save that fails no longer throws, and is retried. Still open: the needless save, which replaces `.bak`, at every launch.
- [ ] **N7 · Medium · Verified · Fix. A different USB stick or disc under the same drive letter makes a whole source look deleted.** `src/main/missingFiles.ts:25-65` checks that the folder can be read, not that it is the same volume. For a source at a drive root (`E:\`), every recording reads as gone: rows without saved work are removed, and the user is asked to delete the rest. Fix: remember the volume id (`stat(source).dev`) per source and answer "unknown" when it differs. *(edge-case)*
- [ ] **N8 · Medium · Verified · Fix. Changing only the letter case of a visit folder creates a duplicate, empty visit.** `src/main/recordingRows.ts:65-80` matches `folder_path` exactly, while recordings and `visitForFolder` ignore case. Fix: look the visit up with `pathMatchSql` and reuse its stored path. Test: rescan with a different case → one visit. *(blind-hunter, edge-case)*
- [ ] **N9 · Medium · Verified · Fix. A picture added from a patient folder's `images` subfolder is filed under "Unassigned imports" for good.** `src/main/importVisits.ts:32-53` parses the parent folder's name (`images`). A later scan can't correct it, because the visit is kept by `COALESCE`. Fix: when the folder is `images` and its parent parses as a patient folder, use the parent. *(blind-hunter, edge-case)*
- [ ] **N10 · Medium · Verified · Fix. Importing a second export of the same teaching set adds empty visits, and with hidden names empty patients too.** `src/main/import.ts:476-498`: the files are reused from the earlier import, but a patient and visit are always created. With hidden names the ids carry the new export id, so a second set of patients appears. Fix: create the patient and visit only when a new file or a patient bookmark needs them. *(blind-hunter, edge-case)*
- [ ] **N11 · Medium · Verified · Fix (ND8: a). Re-importing a package asks the patient question again and ignores the answer.** `detectConflicts` (`src/main/import.ts:278`) compares only the original id and name, while `resolveImportedPatient` (`src/main/importIds.ts:49-55`) reuses the earlier patient first. See ND8. *(blind-hunter)*
- [ ] **N12 · Medium · Verified · Fix. Files with the read-only attribute (typical of CDs) can't be used as an annotation base or imported.** `fsyncPath` in `src/main/partFiles.ts:120` opens the copied `.part` with `'r+'`. `copyFile` keeps the attribute, so Windows answers `EPERM` (a reviewer reproduced this in a throwaway script). An annotated picture is then saved as not re-editable, and a package with such files fails to import. Fix: clear the attribute on the `.part` (`chmod 0o666`) before syncing. Test with a read-only source. *(blind-hunter)*
- [ ] **N13 · Medium · Verified · Fix. One unreadable file aborts the whole import.** `src/main/import.ts:433-439` skips only `ChecksumMismatchError`. Guide §15 says the rest still import. Fix: skip source read errors too, but still stop on a full disk or a destination error. Report the skipped files; see N128. *(edge-case)*
- [ ] **N14 · Medium · Verified · Fix. A damaged `annotations.json` is refused only after the user has answered every question.** The comment in `verifyImportPackage` (`src/main/import.ts:231-234`) says it is refused at the check step, but only `runImport` calls `readAnnotations`. Fix: call it in verify. *(blind-hunter, verification-gap)*
- [ ] **N15 · Medium · Verified · Fix. Two playlists with the same name in one package are merged into one.** `src/main/import.ts:532-558` looks the local playlist up by name for each one, so the second merges into the first and shared items are dropped as duplicates. `Import/index.tsx:143-148` also keys the choices by name, so one answer drives both. Fix: take the local name → id map before the loop, let each local playlist be merged into once, and key the choices by the playlist's place in the package. *(edge-case)*
- [ ] **N16 · Medium · Verified · Fix. "Don't add" can leave a new visit and patient behind.** `src/main/importVisits.ts:142-147`: borrowing a file known only through a linked folder attaches it to a newly created visit that is not recorded. The 17 December review (F4) decided on purpose not to register such a row as borrowed, because releasing it would delete the linked folder's row. Keep that. Record only the created visit and patient, so release can detach the row and remove them. *(edge-case)*
- [ ] **N17 · Medium · Verified · Fix. Upgrading an old library tags added-from-disk visits as belonging to the data folder.** `src/main/dbSchema.ts:250` and `scannableUnder` (`src/main/sourceFolders.ts:93`) check only that the path is inside the root. A visit from `D:\Data\Misc` is then hidden when the source is removed, and can be removed as missing. Fix: also require a folder name that parses and a depth the scan would reach. *(blind-hunter)*
- [ ] **N18 · Medium · Verified · Fix. A half-written export on an unplugged drive is forgotten and never cleaned up.** `src/main/partials.ts:90-92`, `144-147`: `rmSync` with `force` ignores the missing path, so the entry is dropped. The `.part` folder, which holds patient recordings, stays on the USB drive for good. Fix: keep the entry when the drive root doesn't exist. *(blind-hunter, edge-case)*
- [ ] **N19 · Medium · Verified · Fix. Choosing a patient folder itself as a source finds nothing and does not say why.** `src/main/patientFolders.ts:66` looks only below the root. Fix: also test the root's own name with `parsePatientFolder`. *(edge-case)*
- [ ] **N20 · Medium · Verified · Fix. Very large playlists fail or freeze the app.**

  - `src/main/playlists.ts:165-170` binds one `?` per item, while a linked folder may hold 50,000 files. SQLite's default limit is 32,766, above which the playlist would no longer open. The limit of this sql.js build was not tested. Use a subquery on `playlist_items`.
  - `src/main/playlistRows.ts:283` with `nextPosition` (line 10) re-reads all siblings for every file, inside one synchronous transaction. Compute the position once and count up.

  *(blind-hunter, edge-case)*
- [ ] **N21 · Medium · Verified · Fix. Relinking or removing a linked folder while it is being scanned leaves stray rows.** `src/main/playlists.ts:348-367`, `408-419`: the running scan keeps inserting files from the old path, or adds rows under an item that no longer exists. Fix: before each write, re-read the item and stop when it is gone or its `folder_path` has changed. *(edge-case)*
- [ ] **N22 · Medium · Verified · Fix. Linking a folder on a mapped drive adds its recordings a second time, without their notes and drawings.** `canonicalFolder` (`src/main/playlists.ts:375`) uses `realpath`, which turns `Z:\Echo` into `\\server\share`. The library rows are stored as `Z:\…`, so nothing matches. The preview uses the original path and says the files are already known. Fix: match and store with the path the user chose, and use the real path only to detect loops. *(blind-hunter)*
- [ ] **N23 · Medium · Verified · Fix. Preview and drop-to-play enter hidden folders such as `$RECYCLE.BIN`.** `src/main/folderWalk.ts:47-63` skips nothing, while linking, scanning and searching all skip names that start with `.` or `$`. Dropping a USB drive can import deleted videos and play them, and the preview count is wrong. Its cap also counts files that are not media. Fix: share one skip rule, and count only media. *(blind-hunter, edge-case)*
- [ ] **N24 · Medium · Verified · Fix. The compare search over chosen folders misses files without saying so.**

  - `src/main/folderSearch.ts:70`: the entry and hit limits are shared by all folders, so a large first folder hides the others, and the result has no `truncated` flag.
  - `src/main/ipc/library.ts:453`: a file with a library row is left out even when the patient tree doesn't show it (removed source, linked folder only), so typing can't find it anywhere.
  - `src/main/ipc/library.ts:458`: junctions are not followed. Source scans follow them through `readdirFollowingLinks`.

  *(blind-hunter)*
- [ ] **N25 · Medium · Verified · Fix. A capture made during Play all can land in the wrong group.** `insertRecordingAfterRows` (`src/main/playlistRows.ts:31`) picks the lowest `position` across the whole playlist, but positions only mean something among siblings. Fix: pass the playing playlist item's id, and otherwise use the first occurrence in tree order. *(blind-hunter)*
- [ ] **N26 · Low · Verified · Fix. A failed thumbnail refresh leaves a broken picture.** `src/main/annotationThumb.ts:20` deletes the old thumbnail before the new one exists. Create the new one first, then swap. *(blind-hunter)*
- [ ] **N27 · Low · Verified · Fix. Outdated comments and unused code.**

  - `src/main/dbSchema.ts:182-184` describes a table copy that is no longer done that way.
  - `src/main/dicom-parser.d.ts:1-2` says the package ships no types. It does (`node_modules/dicom-parser/index.d.ts`), and the local copy lacks `untilTag`.
  - `src/main/ipc/export.ts:61` says "done" is sent after the work is committed. For an export it is sent before the final rename.
  - `lib/playQueueIndex.ts` `queueIndexAfterRemove`, and `tickedFileCount` / `totalFiles` in `lib/exportSize.ts`, are no longer used.

  *(verification-gap, blind-hunter)*

## Group 2 — Main process: converter, DICOM, export, ffmpeg

- [x] **N28 · High · Verified · Fix. Cancel or Pause can delete a file or folder this conversion never wrote.** `src/main/converter.ts:273-276` removes `files.outputPath` recursively whenever a run is stopped, even when the copy was never renamed to that name. If another program created something there meanwhile, it is lost. Fix: delete the final name only after this run's own rename succeeded. Test: stopped before the rename → final name untouched. *(edge-case, verification-gap)*
  **Resolution:** Fixed. `runJob` no longer deletes the final name; only `finishConversion`'s new `discard` step touches it, and only after this run's own rename. The stopped copy goes back to its `.part` name, whose usual cleanup removes it; the final name is never registered for a later removal (`takeBackCopy`). A copy that can be neither moved nor deleted stays where it is. Tests: `converterFinish.test.ts`.
- [x] **N29 · High · Verified · Fix. Cancel or Pause during the last step leaves a library entry for a deleted file.** `src/main/converterFinish.ts:18-24` checks for a stop only before the rename, which can wait for about half a second while a virus scanner holds the file. `markDone` and `link` then run, and the copy is deleted. Fix: check again after the rename. Test: stop while the rename is pending → `markDone` and `link` not called. *(blind-hunter, edge-case, verification-gap)*
  **Resolution:** Fixed. `finishConversion` looks for a stop again after the rename; the copy is then removed, and nothing is marked done or linked. Test: `converterFinish.test.ts`.
- [x] **N30 · High · Verified · Fix. Resuming an interrupted batch uses the newest batch's settings for older jobs, so De-identify can be lost.** `persistQueueState` (`src/main/converter.ts:135-155`) exposes only the latest options and folder. `resumeInterrupted` (`Converter/index.tsx:217-236`) sends every unfinished source with those, and `unfinishedSources` (`lib/converterRules.ts`) drops each job's own values. A copy that should be de-identified is written with the patient's name, possibly to the wrong folder. Fix: replace it with a pure `resumeGroups(state)` that groups sources by their job's own `options` and `destination`. Test with two mixed batches. *(blind-hunter, edge-case, verification-gap)*
  **Resolution:** Fixed. `resumeGroups` (`converterRules.ts`) replaces `unfinishedSources`: unfinished jobs are grouped by their own options and folder, and `converter:enqueue` takes all groups in one call. A folder that can't be used fails only its own jobs (`prepareFolders` in `converterPlan.ts`), and its message no longer carries the path. Tests: `converterRules.test.ts`, `converterPlan.test.ts`.
- [x] **N31 · High · Verified · Fix. A cut-off lossless JPEG frame decodes to an invented picture and is reported as done.** `src/main/dicomCodecs.ts:181-197`, `213-218`: past the end of the data the reader returns zero bits. The RLE decoder refuses short data. Fix: throw when bits are read past the end or past a marker. Test with a shortened stream. *(blind-hunter, edge-case, verification-gap)*
  **Resolution:** Fixed. `decodeScan` (`dicomCodecs.ts`) throws when a frame needs data past its end or past a marker, when a restart marker isn't the next one expected, and on a damaged Huffman table, so the series fails. Tests: `dicomCodecs.test.ts`.
- [x] **N32 · High · Verified · Fix. Pictures from a disc can be joined into a video in the wrong order.** `src/main/dicomDir.ts:129-136` keeps the directory's order and never reads Instance Number (0020,0013). `groupSeries`, for loose files, sorts by it. Fix: sort the same way. Test with shuffled records. *(blind-hunter, edge-case)*
  **Resolution:** Fixed. `mergeSeries` (`dicomDir.ts`) sorts a disc series by Instance Number, as loose files are; ties and files without a number keep the directory's order, the latter last. Series keys are still made from the directory's order, so saved jobs resolve. Test: `dicomDir.test.ts`.
- [x] **N33 · High · Verified · Fix (ND3: a). A series with clips of different frame rates becomes one video at a single speed.** `src/main/dicom.ts:103-140` takes the rate from the first readable file, and `mismatch` never compares timing. Later clips play too fast or too slow, with no notice, which matters when judging motion. See ND3. *(blind-hunter)*
  **Resolution:** Fixed as ND3 (a). Before a DICOM series is decoded for a video format, its file headers are read (`dicomClips.ts`); when speeds differ by more than 1 % and at least one file has several frames, its queue line is replaced by one line per clip, each converted at its own speed. Clips pause, resume, retry and link like any other job, and running the series again replaces them. PNG formats are unchanged. Tests: `dicomClips.test.ts`, `converterPlan.test.ts`, `converterSources.test.ts`.
- [x] **N34 · High · Verified · Fix. After a restart, a disc series is converted with frames missing and reported as done.** `src/main/converterSources.ts:192-193` re-reads the DICOMDIR and ignores its errors ("N referenced files could not be found"). The branch for loose files refuses in the same case. Fix: refuse here too. *(verification-gap)*
  **Resolution:** Fixed. A series remembers how many files it had when it was added, and `restoreSeries` refuses with a count when fewer are found, also after falling back from a disc copy. The DICOMDIR's own errors cover the whole disc, so they decide only for batches saved without a count. Tests: `converterSources.test.ts`.
- [x] **N35 · High · Verified · Fix. Swapping the disc before a queued job runs can save another patient's images under the first patient's name.** `decodeSeries` (`src/main/dicom.ts:87-137`) opens files by path and never checks that they belong to the queued series. Discs often use identical file names. Fix: compare each file's Series Instance UID (0020,000E) and patient ID with the queued series, and refuse on a mismatch. Test with files from another series. *(edge-case)*
  **Resolution:** Fixed. A series remembers its Series UID and patient; every file is checked against them as it is decoded (`dicomIdentity.ts`), and a mismatch fails the job with a message to check the disc. Tests: `dicomIdentity.test.ts`.
- [x] **N36 · High · Verified · Fix. A series listed twice in a DICOMDIR loses one half without notice.** `src/main/dicomDir.ts:119-153`: `seriesKeys` gives both records the same key for the same patient, so the second overwrites the first in the `files` map. Fix: merge records with equal keys. *(edge-case)*
  **Resolution:** Fixed. `mergeSeries` joins the records that share a key into one series, each file once. Test: `dicomDir.test.ts`.
- [x] **N37 · High · Verified · Fix. Unusual bit layouts produce a wrong picture without an error.**

  - `src/main/dicomPixels.ts:42-47` never reads High Bit (0028,0102). Data in the upper bits, or old overlay bits, clips to white.
  - `src/main/dicom.ts:192-196` accepts a JPEG precision above Bits Allocated, and the high bits are dropped.

  Fix: refuse when High Bit is not Bits Stored − 1, mask to Bits Stored, and refuse a precision above Bits Allocated.

  *(edge-case, verification-gap)*

  **Resolution:** Fixed. `planRawPixels` reads High Bit and refuses a layout other than the low bits of the word (`bitLayoutError`, also used for ordinary JPEG), and masks grey to Bits Stored with `bitand` before scaling. 8-bit grey in fewer bits gets the same; 8-bit colour in fewer bits is refused. A JPEG precision above Bits Allocated is refused, for lossless JPEG in `decodeJpegLosslessFrame` and for baseline and extended JPEG with `jpegPrecision`. Tests: `dicomPixels.test.ts`, `dicomCodecs.test.ts`; `check:ffmpeg` has two cases with other bits set above the picture.
- [ ] **N38 · Medium · Verified · Fix (ND4: a). Window and rescale values in DICOM files are ignored.** `src/main/dicomPixels.ts` scales by Bits Stored only. A 12-bit image with a narrow useful range becomes a nearly flat, dark video. See ND4. *(blind-hunter)*
- [ ] **N39 · Medium · Verified · Fix. DICOM files that a DICOMDIR doesn't mention are dropped without being counted.** `src/main/converterSources.ts:158-160` discards a file whose series is on the disc but which the DICOMDIR doesn't reference. Fix: add it to that series, or count it as skipped. *(blind-hunter, edge-case)*
- [ ] **N40 · Medium · Unverified · Fix. Baseline JPEG series tagged RGB may convert with wrong colours.** `src/main/dicom.ts:214-243` hands the frames to ffmpeg, which may read them as YCbCr when they lack an Adobe marker. A sample file of this kind would settle it. If confirmed, tell ffmpeg the colour model or refuse the series. *(edge-case)*
- [ ] **N41 · Medium · Verified · Fix. Patient names in UTF-8 or other character sets are garbled.** `src/main/dicomHeader.ts:74-78` and `src/main/dicomDir.ts:112-123` never read Specific Character Set (0008,0005). The garbled name goes into output file names, and name hiding can't match it with the library. Fix: decode with a `TextDecoder` chosen from that tag. *(blind-hunter, edge-case)*
- [ ] **N42 · Medium · Verified · Fix. Reading DICOM from a slow disc freezes every window.** `src/main/dicom.ts:107`, `124` read whole files with `readFileSync`, the first one twice. `src/main/dicomDir.ts:132` with `dicomRefs.ts:24-29` runs a synchronous check per image and a folder listing per miss. Cancel can't get through meanwhile. Fix: use async reads, list each folder once, and yield between files. *(blind-hunter)*
- [ ] **N43 · Medium · Verified · Fix. DICOM progress writes the whole database at every percent, and a failed write is an uncaught error.** `src/main/converter.ts:317-322` calls `emitProgress()` from ffmpeg's output listener. The encode phase avoids this (line 354). A failed save at lines 303 and 348 also marks a healthy conversion as failed. Fix: use the send-only progress call there, and don't let a failed queue save fail the job. *(blind-hunter, edge-case)*
- [ ] **N44 · Medium · Verified · Fix. The "can I write here" test gives wrong answers.** `canWriteIn` (`src/main/converter.ts:212-221`) writes an empty file, so a full drive passes. The write and the delete share one `try`, so a briefly locked probe marks a good folder as unwritable and leaves a hidden `.ecm-write-test` file in the patient folder. Fix: write some data, and treat a failed delete separately. *(blind-hunter, edge-case)*
- [ ] **N45 · Medium · Verified · Fix. A failed conversion shows ffmpeg's whole command line, including patient folder names.** `src/main/converter.ts:260` stores the raw error as `job.message`. The renderer hides only library names and the source's own label, so a patient who isn't in the library stays readable with names hidden. Fix: turn it into a short message without paths. Test with a sample `execFile` error. *(blind-hunter)*
- [ ] **N46 · Medium · Verified · Fix. The converter queue drops or restarts work in three timing cases.**

  - `mergeEnqueued` (`src/main/converterPlan.ts:66-70`): a source started again while its cancelled run is still stopping is dropped silently.
  - `pauseAll` (`src/main/converter.ts:565`) skips a job that is paused with a pending resume, and it then starts anyway.
  - `jobReadPaths` (`converterPlan.ts:77-79`) ignores `item.dicomFiles`, so a disc copy still needed after a restart can be deleted.

  *(blind-hunter, edge-case)*
- [ ] **N47 · Medium · Verified · Fix. PNG-sequence conversion probably fails in a folder with `%` in its name.** `src/main/ffmpegExec.ts:108-110` puts `frame_%05d.png` after an unescaped path. The missing escape is confirmed; ffmpeg's reaction was not tested. Fix: write `%%` for each `%` in the folder part. *(blind-hunter, edge-case)*
- [ ] **N48 · Medium · Verified · Fix. Cancel can wait up to a minute, and a failed encoder check blames the build.** `src/main/ffmpeg.ts:214` starts `probe` without `options.signal`. Lines 162-166 turn a failed encoder check into an empty list, so the job says the encoder is not included. Fix: pass the signal, and report "Could not check the available encoders". *(blind-hunter, edge-case)*
- [ ] **N49 · Medium · Verified · Fix. The playback cache limit is applied only at startup.** `sweepCacheParts` (`src/main/ffmpeg.ts:63`) is called only from `src/main/index.ts:237`. A computer left on for days can fill its system drive, after which the database can't be saved either. Fix: also run the eviction after a proxy is written, at most once an hour. *(blind-hunter)*
- [ ] **N50 · Medium · Verified · Fix. A capture is lost on a failing or disconnected drive instead of going to the fallback folder.** `UNWRITABLE_CODES` (`src/main/pictureWrite.ts:8`) lacks `EIO`, `UNKNOWN`, `ENAMETOOLONG`, `ENOTDIR` and `EMFILE`. Add them and extend the test. *(blind-hunter, edge-case)*
- [x] **N51 · High · Verified · Fix. The export's checksum is taken from the copy, so a file damaged while copying is reported as intact.** `src/main/export.ts:235-240` copies and then hashes the destination. If the copy can't be read, the checksum is empty and the export still succeeds. Fix: hash the source, compare it with the copy, and fail on a mismatch or an empty hash. Base pictures (line 335) need the same. *(blind-hunter)*
  **Resolution:** Fixed. The checksum is the original's; every copy (base pictures too) is read back and must match it, otherwise the export stops and its folder is removed (`copyVerified` in `src/main/exportClean.ts`).
- [x] **N52 · High · Verified · Fix (ND1: a). An export with names hidden still carries names stored inside the video and picture files.** `src/main/export.ts:235` copies media byte for byte, including title and comment tags and EXIF. The Converter strips these. See ND1. *(blind-hunter)*
  **Resolution:** Fixed as ND1 (a). With names hidden, videos are copied stream by stream without tags, chapters, cover art or attachments, and JPEG, PNG, TIFF and BMP pictures (drawing bases too) keep only what is needed to show them; nothing is re-encoded and the checksum is the cleaned file's. A file that can't be cleaned is left out and listed. Names drawn into the picture stay, and the guide says so. `src/main/pictureClean.ts`, `exportClean.ts`, `cleanVideoArgs` in `ffmpegExec.ts`.
- [ ] **N53 · Medium · Verified · Fix. The free-space check leaves out the drawings' base pictures.** `exportPreflight` (`src/main/export.ts:99`) counts recordings only, so an export can run out of space part-way. Add the base pictures' sizes when drawings are included. *(blind-hunter)*
- [ ] **N54 · Low · Verified · Fix. Small message errors in the converter.**

  - `src/main/converter.ts:445-452`: a DICOM source with no visit says the patient's folder couldn't be written to, although there is none.
  - `src/main/dicom.ts:198-199`: `dicom-parser` can throw plain strings, which show as "undefined".
  - `src/main/ipc/converter.ts:173-176`: a second disc copy says to retry or restart instead of "already being copied", because `hasUnsettled` is tested before `isRunning`.

  *(edge-case)*
- [ ] **N55 · Low · Verified · Fix. Pressing Rescan twice around a missing-files check scans everything twice.** `src/main/singleFlight.ts:8` remembers only the newest job. Keep a map by key. *(blind-hunter)*

## Group 3 — App start and quit, IPC, shared rules

- [x] **N56 · High · Verified · Fix. Patient IDs stay in exports with names hidden when a digit follows a separator.** `src/shared/patientMask.ts:153-155` skips any ID next to `-`, `.`, `:` or `/` plus a digit, in order to protect dates. `05996-2 echo`, `ID 05996.1` and `05001-20260501.mp4` go out unmasked (a reviewer ran the pattern). Fix: skip only when the whole token is a date, time or version, and mask otherwise. Add these strings to `patientMask.test.ts`. *(blind-hunter, edge-case, verification-gap)*
  **Resolution:** The whole token around an ID (numbers joined by `-` `.` `:` `/`) is judged: only a real date, time or version keeps its numbers, anything else is masked. A year and month alone ("2026-05") counts as neither, so it is masked when 2026 is a patient ID. Tests in `patientMask.test.ts`.
- [ ] **N57 · Medium · Verified · Fix. Masking can put the wrong patient's number on a name.** `src/shared/patientMask.ts:177-204` searches text that already contains inserted labels. With a patient called "Patient 1", `Patient #05001` can become `Patient #1 #05001`. Fix: use private placeholders while matching, and swap the labels in at the end. *(edge-case)*
- [ ] **N58 · High · Verified · Fix (ND5: a). Electron 33 no longer gets security fixes.** `package.json` pins `^33.4.11`. The app opens video and pictures from outside discs, USB sticks and packages, so the media decoders are its main exposure. See ND5. *(blind-hunter)*
- [ ] **N59 · Medium · Verified · Fix. Quitting ignores running saves, scans and imports from disk.** `isWorkRunning` (`src/main/index.ts:146`) and `before-quit` (`:283`) know only about conversions, export/import and disc copies. `sweepPartials()` can delete a picture that is still being written, or the app can exit before its library row is added. Fix: track these handlers as `ipc/export.ts` `tracked` does, and wait for them. *(blind-hunter)*
- [ ] **N60 · Medium · Reported · Fix. Shutting Windows down skips the final save and leaves disc copies behind.** `src/main/index.ts:70-72` only sets `allowClose`. Electron's documentation says `before-quit` is not sent when Windows shuts down or logs off, so `flushDb()` doesn't run, and patient images copied from a disc stay in the temp folder until the next start. Fix: flush in `session-end`, and remove the disc copies there if time allows. *(blind-hunter, edge-case)*
- [ ] **N61 · Medium · Verified · Fix. A crash or a failed page load leaves a blank window with no buttons.**

  - No `render-process-gone` or `did-fail-load` handler exists in `src/main/index.ts`. The window has no Windows frame, so nothing is left to click, and a projector keeps showing the last picture.
  - The renderer has no React error boundary (`src/renderer/src/main.tsx:10`), so one render error blanks the app or the projector and loses unsaved drawings.

  Fix: offer Reload or Close in a dialog, and add an error boundary with a reload button to both roots.

  *(blind-hunter, edge-case)*
- [ ] **N62 · Medium · Verified · Fix. Closing the projector and reopening it quickly leaves it closed.** `src/main/ipc/projector.ts:122-127` focuses the window that is still closing and answers "open". Fix: remember that it is closing, wait for `closed`, then create a new one. *(blind-hunter, edge-case)*
- [ ] **N63 · Medium · Unverified · Fix. A refused navigation may turn off the unsaved-drawings prompt.** `src/main/index.ts:73-76` clears `guardReady` on any main-frame navigation start. If `will-navigate` then refuses it, the page stays and never re-arms the guard. Whether Electron sends the start event for a refused navigation needs a quick test. Fix: clear it only for a real, allowed page load. *(edge-case)*
- [ ] **N64 · Medium · Verified · Fix. Note edits are not checked, and an edit to a deleted note is reported as saved.** `marks:update` (`src/main/ipc/marks.ts:39-41`) checks neither the id nor the 10,000-character limit that `marks:add` applies. `videoNotes:setFrame` and both `remove` handlers don't check the id. No update checks that a row was changed. Fix: use `assertId` and `assertNoteText`, and throw "This note no longer exists" when nothing matched. *(blind-hunter, edge-case, verification-gap)*
- [ ] **N65 · Medium · Verified · Fix. The app can suggest an export folder name that it then refuses.** `suggestedFolderName` (`src/shared/exportName.ts:15`) gives `Aux. views 2026-12-23` for a playlist called "Aux. views", and `folderNameProblem` rejects it. It is also a local sanitizer, which AGENTS.md forbids. Fix: build it with `safeNameSegment`. Test: every suggestion passes `folderNameProblem`. *(blind-hunter, verification-gap)*
- [ ] **N66 · Medium · Verified · Fix. Choosing another import package doesn't stop the first check, and their progress is mixed up.** `import:verify` (`src/main/ipc/export.ts:95`) has no way to stop and no run id, and `Import/index.tsx:86` accepts every message. Fix: send a token with each run, ignore other tokens, and stop the old run. *(blind-hunter)*
- [ ] **N67 · Medium · Verified · Fix. Annotated saves don't return the new picture's id.** `src/main/ipc/library.ts:337`, `619` leave out `recordingId`, although `SaveResult` (`src/shared/types.ts:579`) promises it. The app therefore can't offer Undo or add the picture to the playing playlist, as it does for plain captures. *(blind-hunter)*
- [ ] **N68 · Medium · Verified · Fix. One failed save while dropping several folders cancels the whole drop.** `src/main/ipc/library.ts:421-432`: a `setSetting` error rejects everything. Sources already added are neither reported nor scanned, and dropped files aren't imported. Fix: catch it per folder and list that folder as refused. *(edge-case)*
- [ ] **N69 · Low · Verified · Fix. A brief read error hides a visit's other files until its folder changes.** `src/main/ipc/library.ts:107-117` returns an empty list on error, and `createMtimeCache` keeps it. Let the error out of the cached function and catch it in the caller. *(edge-case)*
- [ ] **N70 · Low · Verified · Fix. Starting the app while it is still closing does nothing.** `src/main/index.ts:197-203`: the new copy exits, and the old one has no window left. Remember the request and call `app.relaunch()` before the final quit. *(edge-case)*

## Group 4 — Hiding patient names on screen

- [x] **N71 · High · Verified · Fix. If the settings can't be read at startup, real patient names are shown.** `src/renderer/src/App.tsx:61-70` carries on after a failed settings load, and `DEFAULT_SETTINGS.hidePatientNames` is false (`state/store.ts:70`). The projector hides names in the same case. The app also opens the Sources panel as if it had never been set up. Fix: treat names as hidden until settings have loaded, and don't act on the empty default source list. Test: failed settings step → names hidden. *(blind-hunter, edge-case, verification-gap)*
  **Resolution:** Fixed. Until the settings have been read, and if they can't be, names are hidden (`src/renderer/src/state/initialSettings.ts`), and an empty source list counts as a first run only when it was really read (`isFirstRun`).
- [x] **N72 · High · Verified · Fix. Turning on Hide patient names doesn't tick De-identify in an open Converter tab.** `Converter/index.tsx:87` reads the setting only when the tab opens, and main doesn't enforce it, unlike for exports. Copies are then written with names, although guide §13 says the setting ticks the box. Fix: let the box follow the setting until the user changes it, using a pure `deIdentifyChoice(userChoice, hideNames)` with tests. *(blind-hunter, verification-gap)*
  **Resolution:** Fixed. Turning Hide patient names on ticks De-identify in an open Converter tab every time; it can be unticked afterwards (`deIdentifyAfterHideChange`). Jobs already queued keep their own settings.
- [ ] **N73 · Medium · Verified · Fix. A real name stays in the search box after Hide patient names is turned on.** `goToPatient` (`state/store.ts:966-971`) and `SearchEverything.tsx:93` put the name into `query`, and `updateSettings` doesn't clear it. The list also goes empty. Fix: clear `query` when hiding is switched on. *(blind-hunter, verification-gap)*
- [ ] **N74 · Medium · Verified · Fix. Add videos finds hidden patients by their real name.** `AddVideosModal.tsx:65-73` matches the raw file name and shows the masked one, so typing a name reveals which "Patient #" it belongs to. The other three searches match the text as shown. Fix: do the same through a pure filter that takes the mask, and test it. *(blind-hunter, verification-gap)*
- [ ] **N75 · Medium · Verified · Fix (ND6: a). Names typed into notes, reminders and playlist names stay readable in their edit boxes.** `Bookmarks.tsx:213`, `VideoNotes.tsx:202`, `Playlists/index.tsx:239` and `PlaylistTree.tsx:300` show the raw text while names are hidden, and the two note searches match it. See ND6. *(blind-hunter, verification-gap)*
- [ ] **N76 · Medium · Verified · Fix. If the first library read fails, names in playlists, notes and messages are not hidden.** `loadPatients` (`state/store.ts:767-773`) asks for the list of names only after the patient tree has loaded. Fix: load the names on their own, first. *(verification-gap)*

## Group 5 — Playing: Play all, resume, jumps

- [x] **N77 · High · Verified · Fix. Play all opens each video paused, so a playlist does not play by itself.** Nothing starts a queued video. `advance('queueNext')` calls `playQueueNext()` without setting a play intent (`Stage.tsx:528-529`), `startPlayAll` and `startDropPlay` set none, and the `<video>` has no `autoPlay` (`Stage.tsx:2415`). Only patient auto-advance (line 535) and the file arrows (line 477) set `stepCarryRef`. Guide §12 says the next item starts by itself. This was found by reading the code: confirm it once in the running app. Fix: set the same play intent for every step of a queue, including the first. Test it as a pure rule in `fileStep.ts`. *(edge-case)*
  **Resolution:** Fixed, and confirmed in the built app: a playlist started from the Playlists Manager played its three videos and stopped at the end by itself. Every step of a queue, the first included, and a dropped file now set the play intent, which moved from the Stage to the store (`playCarry`) because Play all can start from another tab. The file arrows still keep a paused video paused. Tests: `fileStep.test.ts`.
- [x] **N78 · Medium · Verified · Fix. Play all stops for good at a file that can't be played.** A missing, failed or `other` file never sends `ended`, and the timer covers pictures only (`Stage.tsx:2077`, `2432`, `2449`). Guide §12 says such files are skipped and counted. Fix: on a prepare or media error, or an `other` file, move on and tell the user how many were skipped. *(blind-hunter, edge-case)*
  **Resolution:** Fixed. A failed preparation, a video or picture that does not load, or an `other` file is passed over in the direction Play all was going, with a running count (`skipUnplayable` in `Stage.tsx`). Guide §12 updated. Tests: `fileStep.test.ts`.
- [x] **N79 · Medium · Verified · Fix. Play all doesn't move on when Repeat, Compare or an "After a video ends" setting is active.**
  **Resolution:** Fixed. A queue goes on whatever "After a video ends" says, except Random, which still picks its items at random. Starting turns Repeat off and closes Compare first, asking about unsaved drawings on the right. Guide §12 updated. Tests: `fileStep.test.ts`.

  - `endedAction` (`lib/fileStep.ts:168`) checks Stop and Loop before the queue, so Stop halts after one video and Loop replays it forever.
  - `startPlayAll` (`state/store.ts:1224-1238`) leaves Repeat on. A drop turns it off.
  - Both can start while Compare is open, where nothing advances. If the first file is on the right side, starting becomes a Swap.

  Fix: let a queue override Stop and Loop, turn Repeat off, and close Compare first through `guardRightDrawings`.

  *(blind-hunter, edge-case)*
- [ ] **N80 · Medium · Verified · Fix. The "Continue where you left off" position is overwritten with 0.** `Stage.tsx:629-634` saves every 5 seconds for any open file. While a video is still being prepared the time is 0, and a picture always saves 0 and replaces the last video. Fix: save only for a video whose metadata has loaded. *(blind-hunter, edge-case)*
- [ ] **N81 · Medium · Verified · Fix. Three smaller faults in resuming.**

  - `checkResumePrompt` (`state/store.ts:1446-1453`) looks only in the patient tree, so a video from a linked folder is never offered. Ask `library.getRecording`.
  - `applyResumePrompt` (`:1459-1465`) sets the jump before the switch. After Cancel it stays set, and opening that video later jumps unexpectedly.
  - `saveResumePoint` (`:1475-1481`) records a position as saved before the write succeeds, so a failed one is not retried.

  *(blind-hunter, edge-case)*
- [ ] **N82 · Medium · Verified · Fix. Clicking a note opens the video at the start when preparing takes over 15 seconds.** `Stage.tsx:581-583` drops the jump by clock time. Fix: count the 15 seconds only once preparing has ended. *(blind-hunter, edge-case)*
- [ ] **N83 · Medium · Verified · Fix. Several buttons do nothing, with no message, when the call fails.** Bare `void` calls: Play all (`Lists.tsx:201`, `Playlists/index.tsx:272`), + Group (`Playlists/index.tsx:281`), Show tips again (`state/store.ts:1079`), remembering the export folder (`ExportModal.tsx:207`), and `play()` (`Stage.tsx:570`, `2443`). Fix: wrap them in `reportFailure`. *(edge-case, blind-hunter)*

## Group 6 — Drawing, brightness, captures

- [x] **N84 · High · Verified · Fix. A picture saved with changed brightness is shown, projected and captured with the change applied twice.** The saved file already has the brightness and contrast in it. On opening, the same values are also set on the sliders and applied as a filter: left `Stage.tsx:349-352` and `2410`, right `ComparePanel.tsx:179` and `635`, projector `ProjectorWindow.tsx:186` and `337`. 130% shows as about 169%, and C or the combined capture writes that into a new file. The filter is right only over the clean base (`showingBase`). Fix: one pure rule for all four places. Base shown → the full values. Saved file shown → only the difference from the saved values. *(blind-hunter, edge-case, verification-gap)*
  **Resolution:** Fixed, but not as a difference filter: brightening clips pixels for good, so the file can't be corrected to another value. At the saved brightness and contrast the saved file is shown with no filter; at any other value, and while drawing, its clean base with the full values (the file, unfiltered, if the base can't be shown). The filter follows the image that has actually loaded. One rule for both sides, captures and the projector: `wantsCleanBase` and `pictureFilterCss` in `lib/sideView.ts`, `useShownPicture`.
- [x] **N85 · Medium · Verified · Fix. Swap, or a save on the other side, loses or reverts saved brightness.**

  - `Stage.tsx:345`: after Swap the early return also skips restoring the saved values, so the next save writes 100%. Track the two separately, as `ComparePanel` does with `viewSeededRef`.
  - `Stage.tsx:927`, `944-957` and `ComparePanel.tsx:405`: a side that takes over the other's save gets the shapes but not the brightness, and its next save reverts it. Pass `view` along.

  *(blind-hunter, edge-case, verification-gap)*

  **Resolution:** Fixed. The left side takes the saved brightness apart from the drawings, so Swap no longer skips it, and a side that takes over the other's save takes its brightness and contrast too.
- [x] **N86 · High · Verified · Fix. On the right side, changes to drawings that were saved once are lost without a question.** `unsavedDrawingCount` (`lib/annotationDiff.ts:80`), `ComparePanel.tsx:189` and `markSaved` (`useSideDrawing.ts:401`) remember saved shapes by id only. Move or reword a saved label, close Compare, and it is gone. Fix: keep a content snapshot, as the left side does with `snapshotSaved`. Test: saved, then moved → counts as 1. *(blind-hunter, edge-case, verification-gap)*
  **Resolution:** Fixed. Both sides remember what a save wrote by content (`snapshotSaved`), so a saved shape that was moved or reworded counts as unsaved, and moved back it doesn't.
- [x] **N87 · High · Verified · Fix. After a Swap, an outdated drawing layer can overwrite newer saved drawings without the conflict question.** `DrawingSnapshot` (`lib/drawingHandoff.ts:10-18`) carries no version. The receiving side starts with no token and takes the newest one (`tokenAfterRead`), so main accepts its save. Fix: hand the token over with the snapshot, in both directions. *(edge-case)*
  **Resolution:** Fixed. Swap hands the version token over with the layer, in both directions; the receiving side keeps it, so an outdated layer's save is refused and the conflict question appears.
- [ ] **N88 · Medium · Verified · Fix. With the Text tool, clicking elsewhere throws away the label being typed.** `Stage.tsx:1218-1242`: the press prevents the blur that would have saved the label, and `setTextEditor` then replaces it. The right side saves it first (`useSideDrawing.ts:156`). Fix: call `commitText()` at the start of the Text branch. *(blind-hunter, edge-case, verification-gap)*
- [ ] **N89 · Medium · Verified · Fix. Save in the "unsaved drawings" prompt moves on in two cases where it should not.**

  - `Stage.tsx:1160-1177` reports success even with the `shapes-not-recorded` warning, whose own text says to save again before leaving.
  - `Stage.tsx:2562-2579` uses the action it started with. If the user asked to close the app during the save, the close is forgotten.

  *(edge-case, verification-gap)*
- [ ] **N90 · Medium · Verified · Fix. A held key or a quick second press makes duplicates.**

  - `Stage.tsx:1739`: key repeat is ignored only for the arrow keys. Holding C, Shift+C, B or Ctrl+S writes many files or notes, and holding Space or D flickers.
  - `Stage.tsx:1131` and `994`: the "Still saving…" check covers only in-place saves.
  - `addCurrentRecordingToActivePlaylist` (`state/store.ts:1214`): two quick presses of P add the video twice.

  *(blind-hunter, edge-case)*
- [ ] **N91 · Medium · Verified · Fix. Ctrl+C writes a capture into the patient folder.** `Stage.tsx:1816-1835`: C, F, R and Z don't check for Ctrl. Ctrl+Shift+Z switches the magnifier on and leaves draw mode instead of redoing. Fix: ignore these letters with Ctrl held, and make Ctrl+Shift+Z redo. *(blind-hunter, edge-case)*
- [ ] **N92 · Medium · Verified · Fix. A video or picture that fails to load leaves a black area with no message.** There is no `onError` on the main `<img>` and `<video>` (`Stage.tsx:2404`, `2415`) or on the projector's videos (`ProjectorWindow.tsx:257`, `367`). A missing base picture shows a broken image in draw mode. Fix: show the existing message with "Try again", and fall back to the annotated file when only the base failed. *(blind-hunter, edge-case)*
- [ ] **N93 · Medium · Verified · Fix. When a picture's saved drawings can't be read, the app treats it as never annotated.**

  - Left (`lib/annotationAfterLoad.ts:12`): every save is refused with "still loading — try again" until the picture is reopened.
  - Right (`ComparePanel.tsx:152`): it doesn't use that rule, so a failed re-read also wipes drawings that were already known.

  Main refuses the save in this state, so nothing is damaged. Fix: remember the failure, show it, and offer a retry. Use `annotationAfterLoad` on both sides.

  *(edge-case, blind-hunter, verification-gap)*
- [x] **N94 · Medium · Verified · Fix. Swap forgets that the left side's drawings were saved.** `Stage.tsx:366-377` doesn't hand over `savedCopy`, so the right side asks about drawings that are already saved. Ids handed the other way are never used. Fix this together with N86. *(blind-hunter, verification-gap)*
  **Resolution:** Fixed with N86: the hand-over (`DrawingSnapshot.saved`) carries what was saved, in both directions.
- [ ] **N95 · Medium · Verified · Fix. Labels with line breaks are drawn on one line.** Shift+Enter is accepted, but neither the screen nor the saved picture splits the text (`lib/drawingShapes.tsx:138-147`, `217-227`; `textBox` at 23-30). Fix: draw one line per break and size the box to match, or refuse line breaks. *(blind-hunter, edge-case)*
- [ ] **N96 · Medium · Verified · Fix. The eraser misses fast pen strokes, and undoing an erase changes the stacking order.**

  - `lib/drawingEngine.ts:82-84` tests only the recorded points. Use `distToSegment` between them.
  - `applyUndo` (`:157`) and `captureSnapshot` (`lib/drawingHandoff.ts:85`) put shapes back on top, so a rectangle can cover a label in the saved picture. Remember each shape's place. The existing test sorts the ids, so it can't see this.

  *(blind-hunter, edge-case, verification-gap)*
- [ ] **N97 · Medium · Verified · Fix. The + and − buttons move the view, and the picture can be dragged off the screen.** `zoomBy` (`Stage.tsx:636-642`) keeps the old pan; use `zoomAt(view, next, 0, 0)` as the right side does. Panning (`:1726-1728`) has no limit; keep it within the picture's edges. *(blind-hunter, edge-case)*
- [ ] **N98 · Medium · Verified · Fix. In full screen, "Saved", Undo and errors can't be seen, and Ctrl+D opens an invisible window that blocks the keys.** Only the stage goes full screen (`Stage.tsx:716`), while the messages and the compare chooser are drawn in `App.tsx`. Fix: put the whole app root in full screen, or leave full screen before opening a dialog and draw messages inside the stage. *(blind-hunter)*
- [ ] **N99 · Low · Verified · Fix. Small drawing and stepping faults.**

  - `Stage.tsx:604`: stepping to the end shows and stores a frame number one past the last. Cap it at `frameCount - 1`.
  - `lib/drawingEngine.ts:53-68`: drawing outside the picture is allowed but missing from the saved file. Ignore those presses or clamp them.
  - `Stage.tsx:407`: opening a label without changing it counts as unsaved, and emptying one doesn't. Use the right side's rule.

  *(blind-hunter, edge-case, verification-gap)*

## Group 7 — Compare and projector

- [ ] **N100 · Medium · Verified · Fix. Choosing the same file again for the right side breaks it.** `ComparePanel.tsx:268-297` depends on the recording object. After a library reload the same file is a new object. A picture then loses its size, so its drawings disappear and drawing is blocked. A video starts again from 0. Fix: depend on `id`, `kind` and `filePath`. *(blind-hunter, edge-case)*
- [ ] **N101 · Medium · Verified · Fix. One failed picture on the right side has lasting effects.**

  - `ComparePanel.tsx:627-634`: a missing clean base replaces the whole side with an error, although the annotated file is fine. Fall back to it, as the projector does.
  - The error stays until another file is chosen, and there is no retry.
  - `:443` and `:243`: after an error, the new picture gets no wheel and resize handling, because `hasSurface` didn't change. Include `loadError` in it.

  *(blind-hunter, edge-case)*
- [ ] **N102 · Medium · Verified · Fix. Swap can lose both sides' positions.** Pressing Swap again before the videos have loaded reads two zeros (`state/store.ts:455-465`). A video with no known frame rate restarts at 0 (`lib/compareRules.ts:48-49`). Fix: carry seconds instead of frames, and use the pending positions. *(edge-case)*
- [ ] **N103 · Medium · Verified · Fix. Files borrowed for compare can be removed without the question, or lost after a failure.**

  - `state/store.ts:448-471`: a borrowed file opened on the left and then swapped to the right is not marked as shown, so closing compare removes it without asking.
  - `:1375-1395`: if keeping fails, the prompt is already gone and the files are removed at the next start, with no warning.
  - `:1396-1401`: one failed playlist add stops the rest.

  *(edge-case)*
- [ ] **N104 · Medium · Verified · Fix (ND9: a). Closing the app with a borrowed file in Compare skips the "add to a patient?" question.** `App.tsx:132` asks only about drawings, and the next start releases the file. See ND9. *(blind-hunter)*
- [ ] **N105 · Medium · Verified · Fix. The compare chooser hides added files and shows errors as "empty".** `CompareChooser.tsx`:

  - `234-240`, `288-295`, `483`: a file added from this PC but hidden by a filter, or already on the left, leaves a blank list with no reason. Reset the filters, pick the first usable file, and say when it is already open.
  - `134-154`, `189-191`: a failed playlist read says "No playlists yet." or "Nothing here.", which also flashes while loading.
  - `482`: "Nothing matches." shows while folders are still being searched.
  - `619`: the preview can show old drawings, because `thumbVersion` is not passed.

  *(blind-hunter, edge-case)*
- [ ] **N106 · Medium · Verified · Fix. The projector's right side lacks the protections of its left side.** `ProjectorWindow.tsx`:

  - `356-358`: a picture that fails to load shows as a broken image to the audience.
  - `335`: switching Draw on or off briefly shows saved drawings twice or not at all.
  - `292`: a failed base is never tried again after a re-save.
  - `171-178`, `324-331`: `play()` on a video that has just ended flashes its first frames.

  Fix: share the main mirror's logic (`imageReady`, `failedImageSrc`, `projectorShapes`) and test it for the compare payload too.

  *(blind-hunter, edge-case, verification-gap)*

## Group 8 — Playlists

- [x] **N107 · High · Verified · Fix. Deleting a playlist, or undoing it, can lose its contents when the list fails to refresh.**

  - `removePlaylist` (`state/store.ts:1071-1077`): the delete worked, but the failed reload is reported as "Could not delete". Undo is never offered, and the deleted playlist stays open.
  - `restorePlaylistFromSnapshot` (`:1115-1120`) through `createPlaylist`: a failed reload stops before the items are put back, leaves an empty playlist, and uses up the Undo.

  Fix: treat the reload as a separate step whose failure is only reported.

  *(blind-hunter, edge-case)*

  **Resolution:** Fixed. The reload is a separate step whose failure is only reported: a deleted playlist leaves the view and offers Undo, and Undo puts the items back before the list is reloaded (`deletePlaylistThenReload`, `restorePlaylistItems` in `src/renderer/src/state/restorePlaylist.ts`).
- [ ] **N108 · Medium · Verified · Fix. Dragging an item from one group to another drops it at the top level.** `PlaylistTree.tsx:257-264` moves it into the group, then the same drop reaches the list handler (`405-410`), which moves it out. Dropping it on its own group does the same. Fix: `stopPropagation()`, and a pure `dropMove` rule with tests. *(blind-hunter, edge-case, verification-gap)*
- [ ] **N109 · Medium · Verified · Fix (ND7: a). Dragging to reorder, promised by guide §11 and the status bar, doesn't exist.** See ND7. *(blind-hunter)*
- [ ] **N110 · Medium · Verified · Fix. Groups light up for drops they ignore.** `PlaylistTree.tsx:234-265` accepts any drag. A thumbnail from the file list or a file from Explorer dropped on a group does nothing, and the app's own drop handling is blocked. Fix: add a dragged recording to the group, and let Explorer files through. *(edge-case)*
- [ ] **N111 · Medium · Verified · Fix. Delete and F2 can act on the whole playlist by mistake.**

  - `PlaylistTree.tsx:152-159`: on a row that can't be deleted or renamed, the key falls through to the playlist.
  - `Playlists/index.tsx:97-105` and `Lists.tsx:113-118`: the keys also work behind Settings, Import, Add videos and other dialogs.

  Fix: consume the key on the row, and check `[aria-modal="true"]` as `App.tsx` does for P.

  *(blind-hunter, edge-case)*
- [ ] **N112 · Medium · Verified · Fix. "Browse files on disk…" can add duplicates and forget the ticked videos.** `AddVideosModal.tsx:166` falls back to a possibly empty list when the playlist can't be read; `handleAdd` refuses in that case. Lines 186-189 close the window and drop the ticks. Fix: use one tested "read, then plan" helper for both paths, and keep the window open while ticks remain. *(blind-hunter, edge-case, verification-gap)*
- [ ] **N113 · Medium · Verified · Fix. Faults in "New playlist from folder".** `NewFromFolderDialog.tsx`:

  - `133-141`: after a failed link the folder row already exists, so a retry links it twice.
  - `67-72`: picking the same folder again after an error doesn't check it again.
  - `72`: Change… overwrites a name the user typed.

  *(blind-hunter, edge-case)*
- [ ] **N114 · Medium · Verified · Fix. Rescanning a linked folder says "No new files found." when files could not be added.** `rescanLinkedFolder` in `state/store.ts` ignores `result.skipped`, while linking reports it (`:1195-1199`). Use the same wording rule. *(verification-gap)*
- [ ] **N115 · Low · Verified · Fix (ND10: a). The + on a group doesn't do what the guide says.** See ND10. *(blind-hunter)*
- [ ] **N116 · Low · Verified · Fix. Small faults in the Export dialog.**

  - `lib/exportFileCount.ts:33` counts files that are missing from the disk.
  - `ExportModal.tsx:59`, `79-88`: an answer requested before a refresh can bring back old contents, and `treeErrors` is never cleared.
  - `formatBytes` can show "1024 KB".

  *(blind-hunter, edge-case, verification-gap)*

## Group 9 — Sources, search, notes

- [ ] **N117 · Medium · Verified · Fix. Two scans at once confuse the status and hide warnings.** `state/store.ts:781-800`: the first scan to finish clears `scanning` while the other still runs. A scan of one source clears the "could not read" warning about another, and removing a source leaves its warning up. Fix: count running scans, and keep warnings per source. *(blind-hunter, edge-case)*
- [ ] **N118 · Medium · Verified · Fix. Work that succeeded is reported as failed when only the refresh failed.**

  - `state/store.ts:823-839`: deleting or keeping missing recordings.
  - `RelinkDialog.tsx:55-66`: relinking; the dialog also stays open.
  - `state/store.ts:770-775` and `:508`: an older read that fails counts as a failure although a newer one is running. In `findMissing` that drops the whole check.

  Fix: catch refresh errors separately, and ignore errors from overtaken requests.

  *(blind-hunter, edge-case)*
- [ ] **N119 · Medium · Verified · Fix. Opening a patient from a bookmark or Ctrl+K can show the wrong list or none.** `goToPatient` (`state/store.ts:966`) and `SearchEverything.tsx:93` type the name into the search box. "Ann" also lists "Joanne", patients with the same name can't be told apart, and an active source filter hides the patient. Fix: search by ID and clear the source filter, which has to move into the store. *(blind-hunter, edge-case)*
- [ ] **N120 · Medium · Verified · Fix. Ctrl+K misses most bookmarks and loses the highlighted row.** `SearchEverything.tsx:165` matches only a bookmark's reminder, not the patient or file, and doesn't show which one it is. The arrow keys (`:299`) don't scroll the highlighted row into view, so Enter can open something unseen. *(blind-hunter, edge-case)*
- [ ] **N121 · Medium · Verified · Fix. Notes on linked-folder videos appear under "Unknown patient" with no file name.** `VideoNotes.tsx:95-104`, `219`, `283` know only the patient tree, so notes from different videos look alike. Look the recordings up by id, as Bookmarks does. *(blind-hunter)*
- [ ] **N122 · Medium · Verified · Fix. A note disappears while it is being edited in a filtered list.** After the 500 ms automatic save, the text no longer matches the search and the row is removed (`Bookmarks.tsx:122-126`, `VideoNotes.tsx:101-104`). Keep rows that have a draft or the focus. *(blind-hunter, edge-case)*
- [ ] **N123 · Low · Verified · Fix. Bookmarks and selections can point at patients or files that are gone.**

  - `Bookmarks.tsx:98-101`: a bookmark of a patient no longer listed opens an empty search.
  - `Bookmarks.tsx:65-75`: a linked recording is looked up once and never again after it goes or returns.
  - `state/store.ts:700-713`: removing a source leaves its patient selected.
  - `FileListPanel.tsx:307-309`: a file that has left the list stays picked for Compare.

  *(edge-case)*

## Group 10 — Converter and Import screens

- [x] **N124 · High · Verified · Fix. When a batch ends, its results disappear, including failures.** `Converter/index.tsx:248`, `462`, `528` show the job list only while a job is unfinished. Error messages, Retry, Open copy and Show in folder exist only in that list, so a failed conversion just vanishes. Guide §17 says to click **Open copy** when it finishes. This looks like a side effect of the earlier F83 fix. Fix: show the list whenever there are jobs, below the one-file preview when nothing is running. *(blind-hunter, edge-case)*
  **Resolution:** Fixed. The job list shows whenever there are jobs, below the one-file preview when nothing is running (`converterPane` in `converterRules.ts`). Guide §17 updated. Tests: `converterRules.test.ts`.
- [x] **N125 · Medium · Verified · Fix. Switching tabs empties the Converter.** `App.tsx:311` removes the tab, so chosen files, ticked DICOM series, options and destination are lost. Keep them in the store. *(blind-hunter, edge-case)*
  **Resolution:** Fixed. Sources, options, destination and a series list waiting to be ticked are kept in the store until the app closes (`lib/converterForm.ts`). Guide §17 updated. Tests: `converterForm.test.ts`.
- [x] **N126 · Medium · Verified · Fix. The "interrupted batch" banner can lose a batch, or appear by mistake.** `Converter/index.tsx:210`: starting a new batch silently overwrites the interrupted one. Line 114: a batch that finished with one failure in this session is shown as interrupted. Fix: ask before replacing it, and show the banner only when main has no live jobs. *(blind-hunter, edge-case)*
  **Resolution:** Fixed. Starting a new batch asks before an interrupted one is discarded (`ReplaceBatchDialog.tsx`), and the banner shows only when main has no jobs of this session (`interruptedBatch`). Guide §17 updated. Tests: `converterRules.test.ts`.
- [x] **N127 · Medium · Verified · Fix. Ticks changed while a disc is being copied are ignored.** `DicomPickerModal.tsx:121`, `150`: the boxes stay active, but the selection was already taken. Disable them while copying. *(blind-hunter)*
  **Resolution:** Fixed. The boxes are disabled while the disc is copied.
- [x] **N128 · Medium · Verified · Fix. "Import complete" doesn't say that files were left out.** `Import/index.tsx:370` shows only totals after an import with damaged or missing files, and `ImportRunResult` has no field for them. Add the count and names (masked), as the Export dialog does. *(blind-hunter)*
  **Resolution:** Fixed. `ImportRunResult.filesLeftOut` carries the skipped files, and the last step counts and names them (masked) per reason, with pictures whose drawings could not be read. Guide §15 updated. Tests: `importCheck.test.ts`.
- [x] **N129 · Medium · Verified · Fix. A dropped folder can reset the Import window while an import is running.** `Import/index.tsx:65-82` resets on every new `initialFolder`, even in the run step, and a second import can then be started. Ignore a new folder while `step === 'run'`. *(blind-hunter, edge-case)*
  **Resolution:** Fixed. A new folder is ignored while an import runs. N131 also refuses a drop that finishes behind an open dialog.

## Group 11 — App window

- [x] **N130 · Medium · Verified · Fix. Ctrl+K, Ctrl+H and Esc work through open dialogs.** `App.tsx:142-147`: Search opens over a running import and can move the screen under it, and Settings opens behind higher dialogs. `lib/escapeLayer.ts:34-35`: Esc can clear the search behind a dialog. Fix: check for an open modal first. *(edge-case, blind-hunter)*
  **Resolution:** Fixed. Ctrl+K, Ctrl+H and ? do nothing while a dialog is open (Shortcuts still opens inside Settings), and Esc changes nothing behind one (`escapeLayer.ts`, and the player’s own Esc in `Stage.tsx`). Guide §2 updated. Tests: `t39Rules.test.ts`.
- [x] **N131 · Medium · Verified · Fix. Dropping files twice, or opening a dialog meanwhile, gives surprising results.** `App.tsx:234-277`: whichever drop is read last takes over the player, whatever the order. "Reading what was dropped…" disappears after 60 seconds although work goes on. Playback or Import can start behind a dialog opened meanwhile. Fix: number the drops, keep the message until done, and check for a dialog again at the end. *(blind-hunter, edge-case)*
  **Resolution:** Fixed. The newest drop that can be played wins, the message stays while any drop is being read, and nothing starts behind a dialog opened meanwhile: a message says so (`dropEnding`). Guide §12 updated. Tests: `dropPlay.test.ts`.
- [x] **N132 · Medium · Verified · Fix. Changing the study type of the open recording doesn't update the screen.** `FileListPanel.tsx:192` reloads only the patient list. The Compare badge and the "Different study type" warning stay wrong. Update `selectedRecording` and `compareRecording` as well. *(blind-hunter)*
  **Resolution:** Fixed. The recordings on both sides, and Play all’s list, take the new study type at once; the right side does not reload (`compareLoadSeq`). Tests: `storeRules.test.ts`.
- [x] **N133 · Medium · Verified · Fix. Files without a thumbnail can't be told apart in the file list.** `FileListPanel.tsx:163`, `570`: the tile shows "No preview" and a badge, with no name, tooltip or label for screen readers. Add the masked file name. *(blind-hunter)*
  **Resolution:** Fixed. The tile shows the masked file name under "No preview", and every tile has it as a tooltip.
- [x] **N134 · Medium · Verified · Fix. Arrow keys in the colour and width menus move the video.** `DrawToolbar.tsx:461`, `497` lack `onKeyDown={onFlyoutKeyDown}`, which the tool menus have, so the picture being drawn on changes. Add it. *(blind-hunter)*
  **Resolution:** Fixed. Both menus use `onFlyoutKeyDown`.
- [x] **N135 · Low · Verified · Fix. Small faults on screen.**
  **Resolution:** All eight fixed. Tests: `ipcError.test.ts`, `fileCard.test.ts`, `fileUrl.test.ts`.

  - `Transport.tsx:88-108`: the note marks sit inside a slider, where screen readers may skip them. Make them siblings.
  - `Transport.tsx:42-44`: a drag still in progress carries on in the next file.
  - `ComparePanel.tsx:711-716`: the frame buttons are active but do nothing when the frame rate is unknown.
  - `RelinkDialog.tsx:36-38`: a failed search says that no folder was found.
  - `FileListPanel.tsx:583`: an empty patient says "No files match this filter."
  - `lib/ipcError.ts:6`: "TypeError:" is left in messages.
  - `lib/fileCard.ts:30-32`: a clip under half a second shows 00:00.
  - `lib/fileUrl.ts:9`: a file name with a broken Unicode character throws while drawing the screen.

  *(edge-case, blind-hunter)*

---

## Test-coverage gaps

Each is Medium. The code looks right today, but nothing would fail if it broke. Gaps that match a defect are part of that finding.

**Group 1 (storage, import, library)**

- [ ] **NT1** `readAnnotations`: bad JSON or a non-list refuses the package, and `view` survives.
- [ ] **NT2** Import's Merge / Keep both choice picks the right playlist (`import.ts:535-558`).
- [ ] **NT3** `updateAnnotationShapes` changes `updated_at`, keeps `base_path`, and keeps `view_json` when no view is given.
- [ ] **NT4** `moveItemToGroup` refuses a cycle, a linked folder's child and another playlist's group.
- [ ] **NT5** The migration of a library from before the `'converted'` source keeps captures, notes, playlists and drawings (`dbSchema.ts:219-235`).
- [ ] **NT6** Writing to the path of a `missing` row reuses it and clears the flag (`recordings.ts:165-227`).
- [ ] **NT7** A rescan keeps an existing visit and fills an empty one (`recordingRows.ts:25`).
- [ ] **NT8** `writeScannedFolder` is all or nothing when the second file fails.

**Group 2 (converter, DICOM, export)**

- [ ] **NT9** The stored Hide patient names setting overrides the export request (`src/main/export.ts:113-122`).
- [ ] **NT10** A whole package written with names hidden contains no library name or ID in any file or path.
- [ ] **NT11** `decodeSeries` refuses mixed sizes, colour models and syntaxes, and short data.
- [ ] **NT12** Multi-frame data is cut into the right frames, with and without an offset table.
- [x] **NT13** Lossless JPEG with restart intervals decodes correctly.
  **Resolution:** Covered by the tests added for N31 (`dicomCodecs.test.ts`).
- [ ] **NT14** A truncated RLE frame and an out-of-range offset are refused.
- [ ] **NT15** `playsAsIs` receives `pixFmt`, and `parseProbe` returns the profile.
- [ ] **NT16** The `proxy` and `dicomEncode` runs have a time limit.

**Group 3 (app, IPC)**

- [ ] **NT17** Quitting during an export or import: the run stops at the next step, "done" is let through, and new work is refused (`ipc/export.ts:20-65`).
- [ ] **NT18** The close guard's states (`src/main/index.ts:47-126`). Extract them into a pure module.
- [ ] **NT19** The order of quit cleanup: settle, save, sweep, remove disc copies.
- [ ] **NT20** Undoing a capture deletes its own bookmark, not a patient bookmark with the same number (`ipc/library.ts:488-492`).
- [ ] **NT21** "Save as new picture" takes the stored base, never the annotated file.
- [ ] **NT22** Folder read errors map to "absent" or "unreadable" (`ipc/library.ts:165-173`).
- [ ] **NT23** The list of names used for hiding includes patients that are not in the tree.
- [ ] **NT24** A missing recording is left out of the tree, the bookmarks and the notes, and comes back.
- [ ] **NT25** Undoing a source removal refuses an overlap (`ipc/settings.ts:50-55`).

**Group 4 (store)**

- [ ] **NT26** Closing compare releases a vanished file only after a successful reload.
- [ ] **NT27** The keep dialog: a failed release doesn't undo the keep, and only declined files are released.
- [ ] **NT28** Deleting a playlist asks for hidden items in its Undo copy.
- [ ] **NT29** Both sides count as open during the missing-files check, and a change asks again.
- [ ] **NT30** No missing-files question while names can't be hidden.
- [ ] **NT31** Messages are masked when hiding is on.
- [ ] **NT32** Switching Hide patient names re-masks the loaded tree, and back.
- [ ] **NT33** Every search passes a mask. Make the parameter required.
- [ ] **NT34** An overtaken drawings read writes nothing.
- [ ] **NT35** Leaving the Player asks about both sides before switching.

**Group 5 (drawing)**

- [ ] **NT36** The save plan: which picture is used, whether the base is unfiltered, and which token is sent.
- [ ] **NT37** `drawShapesToCanvas` draws every kind except the laser, and the filter is off by then.

**Group 6 (screens)**

- [ ] **NT38** Undo of a removed group keeps its missing recordings (`removeWithUndo`).
- [ ] **NT39** Import stays disabled until every conflict is answered, and main never merges an unanswered one.
- [ ] **NT40** `maskingCallSites.test.ts` covers playlist, group, package and message values.
- [ ] **NT41** The export dialog's choices reach the request unchanged.
- [ ] **NT42** "New playlist from folder" removes the playlist only when linking failed.

**Group 7 (compare, shell)**

- [ ] **NT43** The Play all bar and the missing-files dialog hide names.
- [ ] **NT44** What the right side puts into C and into the combined capture.
- [ ] **NT45** Closing the app waits for the guard's answer.
- [ ] **NT46** The keep dialog's answer holds only the ticked files, each with its patient.

---

## Rejected during triage (no action)

- `playableSource.ts:41`, 10-bit HEVC with no profile counts as Main: **documented choice**, not a defect.
- `discCopies.ts:48`, exact path comparison lets a copy in progress be deleted: **not reachable**. The renderer sends back the exact path it was given.
- `navGuard.ts:33`, a page on a network share could pass as the app's own: **false in practice**. Its path would have to equal the local `/D:/…/index.html`, and a share can't contain `D:`.
- `trapTabKey.ts:50`, Tab jumps from an item outside the tab order: **low, rejected**. Rarely visible, and focus stays inside the dialog.
- `Import/index.tsx:145`, a patient ID or playlist named `constructor` counts as answered: **low, rejected**. Not a realistic name.

## Suggested order

1. Privacy and data loss first: the High findings in Groups 1, 3, 4, 6 and 8, and N51–N52 (export).
2. Then the converter and DICOM High findings in Group 2, before using the Converter for new teaching sets.
3. Then Play all (Group 5) and the vanishing converter results (Group 10), which users notice at once.
4. Then the Medium findings file by file, and the test gaps alongside them.

After fixing, run a fresh review of the changes.
