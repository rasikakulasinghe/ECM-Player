# ECM Player — Full-Project Bug Review

- **Date:** 2026-11-30. This replaces the review dated 2026-11-29.
- **Branch:** `feature/mockup-ui-refresh-batch-1` at `a7a7cd4`, working tree.
- **Scope:** The whole `src/` tree, about 19.5k lines, plus a comparison of the UI with `resource docs/ecm-player-user-guide.pdf`.
- **Method:** `bmad-review` with three independent lenses: **adversarial** (design and security attacks), **edge-case-hunter** (paths nothing handles) and **verification-gap** (risky logic no test covers). Two more passes were added:
  - a re-check of every finding in the previous review against today's code;
  - a dead-code sweep, done with grep plus `tsc --noUnusedLocals`.
- **Line numbers:** They refer to the working tree at `a7a7cd4`. Re-check them before editing.

Findings are **not ranked**, because the review method does not rank them. When more than one lens reports the same defect, the overlap is noted rather than removed, since agreement between lenses is a useful signal.

These items were checked by hand against the source:
- the import path traversal;
- the in-place DB write;
- the missing single-instance lock;
- `sandbox: false` with an unfiltered `openExternal`;
- the `note != ''` export filter (A-26);
- the projector outliving the main window (A-27);
- the converter output name ignoring de-identify (A-25);
- the DICOMDIR backslash-only split (V-12).

The other findings come from the reviewers and were not re-checked one by one.

### How to use this document to fix things later with AI

- Work **one section, or one cross-lens hotspot, per session**. Give the AI the IDs, for example "fix A-1, A-2, E-25, V-10", plus `AGENTS.md`.
- Follow the project rules:
  - all renderer↔main calls go through `window.api`, which means updating `PreloadApi`, the preload and `src/main/ipc/*` together;
  - keep sql.js;
  - unit-test pure logic only, in colocated `src/**/*.test.ts`. Extract the logic into a pure module where a finding says so.
- Before calling a fix done, run `npm run typecheck` and `npm test`.
- When an item is fixed, change its status here to **FIXED (commit)**. Don't delete it, so the next review can tell new findings from old ones.
- The UI items (UI-1…UI-9) are design work, not bugs. Do them in their own branch, and compare screenshots with the guide pictures they name.

---

## Summary

| Section | Count |
|---|---|
| Earlier findings (A-1…A-23, E-1…E-33, V-1…V-9): fixed | 12 |
| Earlier findings: partly fixed | 10 |
| Earlier findings: still open | 43 |
| New adversarial findings (A-24…A-45) | 22 |
| New edge-case findings (E-34…E-59) | 26 |
| Verification gaps (V-1…V-13, re-stated) | 13 |
| Dead and unused code items | 4 groups |
| UI alignment with the guide (UI-1…UI-9) | 9 |

---

## Cross-lens hotspots (reported by 2 or more lenses)

| Area | Findings |
|---|---|
| The DB is overwritten in place on every statement, with no atomic write, no backup and no transactions (`db.ts:90-110`). A specific case: resume position saved every 5 s (A-34) | A-3, A-5, E-1, E-2, E-4, E-22, V-7, A-34 |
| Import package path traversal: checksum keys, `exportId`, `ref.fileName` (`import.ts:110-113, 205-216, 353-382`) | A-1, A-2, E-25, A-45, V-10, E-41, E-42 |
| PHI leaks when names are meant to be hidden or the copy de-identified: export file, folder and group names; converter output names; chooser search; short surnames | A-11, V-11, E-40, A-25, E-51, A-36 |
| Export silently drops or misreports data: empty-note bookmarks and notes, missing source files, partial folders | A-26, E-36, A-42, E-39, E-38, E-37 |
| Converter pause or cancel races: `unwinding` stuck during DICOM decode, cancel after ffmpeg exits | A-24, E-34, E-35, A-10 |
| Partial output files: ffmpeg cache, converter output, export folder, disc copy | A-6, E-5, A-37, E-38, E-59 |
| Compare right side: stale `ensurePlayable` with no catch, pictures sent through transcode, same recording on both sides, swap side-effects | A-30, E-45, E-46, E-15, A-31, E-47, E-48, E-49 |
| `loadPlayback` staleness or unhandled rejection | E-16, V-13 |
| Re-import duplicates notes, bookmarks and package entries | A-14, E-30, V-8, E-44 |
| DICOM robustness: lost on restart, pixel formats, `..` guard | A-22, E-14, A-29, V-12 |
| Blocking and slow paths: synchronous hashing, copying and directory walks, N+1 queries, regexes built per row | A-15, E-32, A-38, A-39, A-35 |
| Electron hardening: sandbox, CSP, `openExternal`, unchecked IPC senders, projector preload | A-16, A-44, A-43 |

---

## Status of the earlier findings (review of 2026-11-29)

Each finding was re-checked against `a7a7cd4`. The "Remaining fix" column is all that still needs doing. The full original wording is in git history (`git log -p BUG-REVIEW.md`).

### Fixed (no action needed)

| ID | Evidence |
|---|---|
| A-8 / E-10 | `converter.ts:256-272`: The output name gets `_2`, `_3`… and is checked against other jobs' outputs, the source and the disk. |
| A-10 / E-11 | `converter.ts:274-320, 426-438`: There is an AbortController per job, and the partial output is deleted on cancel. The remaining race (E-35) is **FIXED (b2465a0)**. |
| A-17 | `lib/fileUrl.ts:9`: `?` and `#` are encoded, and `fileUrl.test.ts` covers it. |
| A-18 | `ipc/library.ts:265, 278-284`: Main refuses a re-save when `compositedFromBase` is false. |
| A-23 | `export.ts:133-148`, `shared/exportName.ts:28-35`: `uniqueFolderName` adds " (2)"… |
| E-21 / V-5 | `annotations.ts:95-109`: Bases live in `userData/annotation-bases/`. |
| E-28 | `export.ts:180-187, 231`: Playlist folder and file names are deduplicated. |
| V-6 | `thumbVersion` cache-busting. *Still missing in CompareChooser (see V-6 below).* |
| V-9 | v3 export and import carry `annotations.json` plus bases. *There is no test yet (see V-9 below).* |

### Partly fixed

| ID | Location now | What remains |
|---|---|---|
| A-7 / E-8 | `ffmpeg.ts:110-124, 243, 263, 290, 316` | **FIXED (1cbdacc)** Converter jobs can be aborted. No `execFile` call has `maxBuffer` (default 1 MB), a `timeout` or `-nostats -loglevel error`. Add all three, and an AbortSignal to `ensurePlayable` and the thumbnail calls. |
| A-9 / E-12 | `converter.ts:49-50, 204-205, 363, 394-395` | `destinationFolder` and `activeOptions` are still module globals that each `enqueue` replaces. Store `destination` and `options` **on each job**. |
| A-11 | `export.ts:157-167, 201-225` | **Names part FIXED (99df64d); the free-text notes warning is still open.** Patient folders and `patients.json` use the labels. Media file names `${id}_${slug(fileName)}`, the playlist JSON `name` and the group names still carry real names, and there is no warning that free-text notes go out as written. See V-11 and E-40. |
| A-13 / E-27 | `import.ts:315-327, 369-374` | v3 maps media by patient id. The assessment folder is still `slug(p.name)` with `ON CONFLICT … SET patient_id`, so patients with the same name collapse into one. Key the folders by patient id. |
| A-22 | `dicom.ts:30-38, 147, 216-256` | The series map is merged for the session but lost on restart (E-14). The uncompressed path still does `Buffer.concat` of the whole series. Stream it to ffmpeg's stdin or to a temp file. |
| E-13 | `Converter/index.tsx:92-95, 196-212, 430-440` | Running sources are no longer queued again. On mount, fetch the live queue, and hide the resume banner while jobs run. |
| E-16 | `store.ts:418-433` | **FIXED (fb4d5c1)** `playbackPath` is guarded. Add a `.catch` that sets `playbackError`, and guard `playbackLoading` in the `finally` with the selected id (V-13). |

### Still open

| ID | Location now | Remaining fix |
|---|---|---|
| A-1 / E-25 | `import.ts:353-382` (and 148-160) | **FIXED (8a1a32c)** Containment check for every checksum key on both the read side and the write side. Reject `..`, absolute paths and drive prefixes; then `resolve(dest).startsWith(resolve(destRoot)+sep)`. See A-45 and V-10. |
| A-2 | `import.ts:110-114, 201-216, 407-408` | **FIXED (8a1a32c)** Check `exportId` against a UUID regex, and require `fileName` to match `^playlists/[^\/]+\.json$`. |
| A-3 / E-1 / V-7 | `db.ts:90-94` | Write `.tmp`, fsync, rename, and keep `.bak`. |
| E-2 | `db.ts:147` | Wrap the load in try/catch, run `PRAGMA integrity_check`, rename the bad file to `.corrupt`, and fall back to `.bak` or a fresh DB. |
| E-3 | `index.ts:100-115` | Wrap startup in try/catch, then `dialog.showErrorBox` and `app.quit()`. |
| A-4 | `index.ts` | `if (!app.requestSingleInstanceLock()) app.quit()`, and focus the existing window on `second-instance`. |
| A-5 / E-22 / E-4 | `db.ts:96-110`; `scan.ts:84-167` | Add a `db.transaction(fn)` (BEGIN/COMMIT, one persist, ROLLBACK when persisting fails). Use it in scan, import, `moveItem`, restore and migration. Alternatively debounce `persist()`. |
| A-6 / E-5 / E-6 / E-7 | `ffmpeg.ts:27-29, 99-127` | **FIXED (3fc8b45)** Add size and mtime to the cache key. Write `.part` and rename. Keep an in-flight `Map<string, Promise>`. |
| E-9 | `ffmpeg.ts:311-333` | **FIXED (1cbdacc)** Videos shorter than 1 s: retry without `-ss`, and return `null` if the output doesn't exist. |
| A-12 / E-26 | `import.ts:176-198, 298-313` | Anonymised packages always get namespaced patient ids, for example `${exportId.slice(0,8)}-P01`. |
| A-14 / E-30 / V-8 | `import.ts:433-492` | **FIXED (ba5041b)** Skip, or ask, when the `exportId` was already imported. Dedupe notes, bookmarks and `imported_packages`. |
| A-15 | `import.ts:79-85`; `export.ts:10-16` | Hash with a stream: `createReadStream(p).pipe(createHash('sha1'))`. |
| A-16 | `index.ts:22, 80-83`; `ipc/projector.ts:54`; `renderer/index.html:5-9` | Allow only `https:` and `mailto:` in `openExternal`. Add a `will-navigate` guard to both windows, a CSP, `sandbox: true`, and validate renderer-supplied paths. See A-43 and A-44. |
| A-19 / E-23 | `playlists.ts:258-274`; `PlaylistTree.tsx:182` | Walk up the parent chain and refuse a move into itself or a descendant. Validate the drop payload type. |
| A-20 / E-19 / E-20 | `scan.ts:62-73` | Use `COALESCE(excluded.x, recordings.x)` for the probe fields, and `assessment_id = COALESCE(recordings.assessment_id, excluded.assessment_id)`. |
| A-21 / E-18 | `recordings.ts:95-109` | `INSERT … ON CONFLICT(file_path) DO NOTHING`, then select the row. |
| E-14 | `dicom.ts:181-185`; `converter.ts:141-150` | Store the series root with the queue item, and call `readDicomDir` again on a cache miss. |
| E-15 | `ProjectorWindow.tsx:47-61` | **FIXED (7c843ab)** For `kind==='image'`, use the original file; add a catch. Also see E-46. |
| E-17 | `store.ts:487-490` | **FIXED (fb4d5c1)** `loadVideoNotes`: check that the selected id still matches before calling `set`. |
| E-24 | `playlists.ts:386-412` | `relinkFolder`: rewrite the descendants' `folder_path` prefixes before rescanning. |
| E-29 | `import.ts:390-402` | Import `linked_folder` items, which export writes with their children at `export.ts:225`, as a group plus children. |
| E-31 | `import.ts:281-497` | Validate all JSON before writing anything, and run the writes in one transaction (see A-5). |
| E-32 | `export.ts:203, 290` | **FIXED (bc8ffe0)** Replace `copyFileSync` with `await fs.promises.copyFile`. |
| E-33 | `db.ts:32`; `playlists.ts:312-315` | Normalise and case-fold Windows paths before storing and looking them up, or use `COLLATE NOCASE`, with a migration. |
| V-1…V-4 | — | See the verification-gap section below. |

---

## Adversarial lens: new findings (22)

**A-24 — `src/main/converter.ts:230-254` (early returns) and `:321-334` (`finally`), `resumeJob` at `:459-467`** — **FIXED (b2465a0)**
- **Problem:** The user pauses or cancels a DICOM job while `materializeSource` is decoding, which takes minutes and can't be aborted. The materialize-error, canceled and paused early returns all sit outside the `try/finally` that clears `unwinding`, `canceledJobIds` and the "Pausing…" message.
- **Fix:** Wrap the whole `runJob` body after `status='running'` in one try/finally that clears `unwinding`, `pausedJobIds` and `canceledJobIds`, resets the STOPPING message, and moves a `resumeWhenStopped` job back to `queued`. Don't overwrite a `paused` status with `error`.
- **Consequence:** The job shows "Pausing…" for good, and every Resume or Retry says "Resumes as soon as it has stopped…" and never runs until the app restarts. This overlaps with E-34.

**A-25 — `converter.ts:256`; `Converter/DicomPickerModal.tsx:88`; `Converter/index.tsx:396-400`** *(checked by hand)* — **FIXED (99df64d)**
- **Problem:** "De-identify copies" promises "Strips file names and metadata", but `baseName = slug(item.label…)` ignores `deIdentify`. A DICOM label is `${patientName} — ${seriesDescription}`, and a file label is the original name, such as `05996_26_BONAKA_…`.
- **Fix:** When `deIdentify` is on, use a neutral base name such as `converted_<job id prefix>`, and build DICOM labels from series and date only. Alternatively, reword the UI text.
- **Consequence:** De-identified copies still carry the patient's name and ID in the file name. This is a PHI leak that contradicts the on-screen promise.

**A-26 — `src/main/export.ts:258, 266`** *(checked by hand)* — **FIXED (bc8ffe0)**
- **Problem:** Bookmarks and N-key video notes are created with `note = ''` (`Bookmarks.tsx:177,185`, `Search.tsx:49`, `VideoNotes.tsx:271`, `Stage.tsx:1505`), but the export queries filter on `AND note != ''`. Patient bookmarks (`kind='patient'`) are never exported.
- **Fix:** Drop the filters. Export patient marks, or say in the UI and `summary.txt` that they are left out.
- **Consequence:** "Bookmarks" and "Notes" silently drop the common case, and `summary.txt` reports the reduced count as complete. This overlaps with E-36.

**A-27 — `src/main/index.ts:75-78, 117-119`; `ipc/projector.ts:176-188`** *(checked by hand)* — **FIXED (7c843ab)**
- **Problem:** The main window is closed while the projector is open. `mainWindow.on('closed')` only nulls the reference, and `window-all-closed` never fires.
- **Fix:** In `closed`, close every other `BrowserWindow` (for example an exported `closeProjector()`), then call `app.quit()`.
- **Consequence:** The process keeps running with only the projector showing a patient image, possibly with the name, on the external display. There is no main UI, and converter jobs keep running.

**A-28 — `src/main/ffmpeg.ts:110-124, 210-217, 263-285, 288-308`**
- **Problem:** The source has an odd width or height, which some DICOM and ultrasound geometries do. libx264 and libx265 with `yuv420p` reject this.
- **Fix:** Always add `-vf scale=trunc(iw/2)*2:trunc(ih/2)*2`, or a `pad` to even sizes, when there is no other scale.
- **Consequence:** These recordings can never play, and their conversions fail with an ffmpeg error the user can't act on.

**A-29 — `src/main/dicom.ts:225-252`**
- **Problem:** The uncompressed path ignores:
  - PhotometricInterpretation (MONOCHROME1 must be inverted; YBR needs its own handling);
  - PlanarConfiguration=1;
  - BitsStored < 16 and PixelRepresentation=1;
  - the even-length padding of Pixel Data.
- **Fix:** Read tags 0028,0004 / 0006 / 0101 / 0103 / 0008. Slice each chunk to exactly `rows*cols*spp*bytes*frames`. Reject or convert unsupported combinations, and window or shift 12-bit data.
- **Consequence:** Converted clinical studies come out inverted, nearly black, colour-scrambled or drifting diagonally, with no warning. A clinician may review the wrong picture.

**A-30 — `src/renderer/src/components/ComparePanel.tsx:181-195`** — **FIXED (7c843ab)**
- **Problem:** The right-side recording changes while the previous `ensurePlayable` is pending, or that call rejects. There is no cancellation, no staleness check and no `.catch`.
- **Fix:** Add a `cancelled` flag in the effect, plus a `.catch` that sets a load error unless cancelled.
- **Consequence:** The right side plays A's video while `compareRecording` is B. Captures, Ctrl+S drawings and the projector mirror are then saved against B's id. A failure leaves "Loading…" forever. This overlaps with E-45.

**A-31 — `src/renderer/src/state/store.ts:385-405` (`selectRecording`) with `ComparePanel`** — **FIXED (7c843ab)**
- **Problem:** With compare open (A | B), the user opens B from the file list, search or a bookmark, so both sides show the same recording.
- **Fix:** If `compareOpen && compareRecording?.id === recording.id`, swap the sides, or refuse with a toast.
- **Consequence:** Two independent drawing states exist for one annotated picture. Each in-place Ctrl+S overwrites the other side's `shapes_json` and composite, so drawings disappear.

**A-32 — `src/renderer/src/components/SidePanel/Bookmarks.tsx:32-60`**
- **Problem:** A file bookmark points at a recording with `assessment_id IS NULL`, meaning it is only in a linked folder. `labelFor` and `openMark` search only the patient tree.
- **Fix:** Fall back to `window.api.library.getRecording(Number(refId))`.
- **Consequence:** The bookmark shows as "File 123", and clicking it says "no longer in the library" although the file exists.

**A-33 — `src/main/ipc/library.ts:239-254` (`deleteCapture`); `marks` in `db.ts:164-170`**
- **Problem:** A capture is bookmarked and then undone. `marks.ref_id` has no FK and is not cleaned up.
- **Fix:** Run `DELETE FROM marks WHERE kind='file' AND ref_id = ?` with `String(recordingId)` alongside the recordings delete.
- **Consequence:** Orphaned "File N" bookmarks pile up and can't be opened.

**A-34 — `Stage.tsx:375-380`; `store.ts:855-858`; `ipc/settings.ts:311-314`** *(performance; a specific case of A-5)*
- **Problem:** While any recording is open, even paused, `settings:setResume` runs every 5 s. It makes two `setSetting` calls, each a full DB export plus a synchronous write, with no check that the position changed.
- **Fix:** Skip the call when `|pos − lastSaved| < 1 s`. Write both keys in one statement, or save only on pause, recording switch and `beforeunload`.
- **Consequence:** The main thread stalls about every 2.5 s on a large DB, the disk is rewritten constantly, and the A-3 corruption window keeps widening.

**A-35 — `src/shared/patientMask.ts`; `Masked.tsx`; `FileListPanel.tsx:404`** *(performance)*
- **Problem:** With Hide patient names on, `maskSegment` compiles 1 to 4 new `RegExp` objects per patient, per path segment, per rendered row, and does it again on every `rawPatients` replacement, which happens after every save.
- **Fix:** Memoise the compiled patterns per patient list (`WeakMap<readonly NamedPatient[], RegExp[][]>`), and memoise the `maskText` results.
- **Consequence:** On a library of hundreds of patients, scrolling or saving freezes the renderer.

**A-36 — `src/shared/patientMask.ts`** — **FIXED (99df64d)**
- **Problem:** In a multi-word name, words shorter than 4 letters are masked only as part of the full name, so "YU LI" or "NG BO" leak when a file or folder contains one word alone. The module says it "fails closed".
- **Fix:** Also mask short words that sit next to an ID or date token, or mask the whole NAME group from `parseName` for conventional file names. Add test cases to `src/shared/patientMask.test.ts`.
- **Consequence:** Short surnames show on the screen or projector with Hide patient names on.

**A-37 — `converter.ts:263-279` with `ffmpeg.ts:243`; close guard `App.tsx:63-68`**
- **Problem:** ffmpeg writes straight to the final `<stem>.mp4` in the patient's visit folder. The app is closed (the close guard only checks drawings, not converter, import or export work), crashes, or leaves an orphaned ffmpeg child.
- **Fix:** Write to `<out>.part` and rename when done. On `before-quit`, call `cancelAll()` and await `runningAborts`. The close guard should ask when converter, import or export work is active.
- **Consequence:** The next scan (`scan.ts:117-166`) imports a truncated video as a normal recording. On resume the job picks a `_2` name, and the corrupt file stays beside it.

**A-38 — `src/main/ipc/library.ts:113-123, 134-176`; `ProjectorWindow.tsx:51`** *(performance)*
- **Problem:** `library:getPatientTree` runs N+1 queries plus a synchronous `readdirSync` of every visit folder (`otherFilesIn`). It runs after every save and on every projector open, just to find one name.
- **Fix:** Cache `otherFiles` and refresh it on scan. Use one JOIN query. Add a `library:getPatientForRecording(id)` call for the projector.
- **Consequence:** On a network or USB library, each save or projector open freezes all IPC for seconds.

**A-39 — `converter.ts:17-40` (`listFolderMedia`); `playlists.ts:415-457` (`previewFolder`)** *(performance)*
- **Problem:** The user picks a drive root or another huge tree. Both run an unbounded synchronous recursive `readdirSync` on the main process, and `previewFolder` adds a DB lookup per file.
- **Fix:** Walk asynchronously with `fs.promises.opendir`, add depth and count caps, and allow cancelling.
- **Consequence:** The app hangs, possibly for minutes, with no progress shown and no way to cancel.

**A-40 — `src/main/ipc/converter.ts:135-143`**
- **Problem:** "Copy the disc to this PC first" puts whole DICOM discs (PHI) in `%TEMP%\ecm-player-dicom-disc`. They are deleted only at the next start, and they pile up within a session. The DICOMDIR check looks only at the root, while `findDicomDir` accepts one level down.
- **Fix:** Delete each copy once its jobs finish, and on `before-quit`. Reuse `findDicomDir` for the check.
- **Consequence:** Many GB of patient studies sit in the shared temp folder, and nested-layout discs are refused when the copy option is ticked.

**A-41 — `scan.ts:89-92`; `converter.ts:182-183`; `import.ts:214-216`**
- **Problem:** The app creates its own `Converted` and `_Imported` folders under the root, but the scan exempts only `images`.
- **Fix:** Exempt `images`, `converted` and `_imported`, compared case-insensitively.
- **Consequence:** Every rescan lists the app's own folders as "skipped / not recognised".

**A-42 — `export.ts:201-211`** — **FIXED (bc8ffe0)**
- **Problem:** A playlist recording's file is missing. The copy is skipped, but an empty checksum is still written, and the playlist JSON and `mediaPatients` still reference it.
- **Fix:** Collect the missing files, leave them out of the checksums and playlist, and show them in `ExportResult` and `summary.txt`.
- **Consequence:** The export reports success, and the recipient's import flags the package as corrupt. This overlaps with E-39.

**A-43 — `src/main/ipc/library.ts:196-203, 256-266, 404-411`**
- **Problem:** The renderer-supplied `frame` goes into a file name (`_f${frame}`) unchecked, and `pngData` is not checked to be a PNG.
- **Fix:** Throw unless `Number.isInteger(frame) && frame >= 0`. Check that `pngData instanceof ArrayBuffer` and that it starts with the PNG signature.
- **Consequence:** With A-16, a compromised renderer can write outside the intended folder. Bugs produce `_fNaN` files in patient folders.

**A-44 — `src/main/index.ts:92-98`; `ipc/projector.ts:203-228`**
- **Problem:** `window:*` and `projector:toggle|setBlank|sync` accept messages from any sender, and the projector window loads the full preload.
- **Fix:** Check `event.sender === mainWindow.webContents`. Give the projector a reduced preload that exposes only `projector.onSync`, `library.getRecording` and `playback.ensurePlayable`.
- **Consequence:** The projector renderer can close the main window, spoof sync messages, or call the import, export and converter APIs.

**A-45 — `src/main/import.ts:356-380, 408, 110-113, 212, 216`** *(re-report of A-1 and A-2 with new detail)* — **FIXED (8a1a32c)**
- **Problem:** v3 added a strict containment regex for annotation base paths (`:128`), but media checksum keys, `exportId` and `ref.fileName` are still joined unchecked. The hardening is inconsistent within one file.
- **Fix:** Apply the same pattern to media keys: `^media/` followed by plain segments, no `..`, and then `resolve(dest).startsWith(resolve(destRoot)+sep)`. Check `exportId` against a UUID regex, and `fileName` against `^playlists/[^\\/]+\.json$`.
- **Consequence:** A crafted package can still read or write any file the user can.

---

## Edge-case hunter lens: new findings (26)

The numbering continues from the earlier review's E-1..E-33. Their status is in the status table above.

**E-34 — `src/main/converter.ts:230-254`** — **FIXED (b2465a0)**
- **Problem:** Pause is pressed during a DICOM decode (`materializeSource`), or the decode then fails. The early returns never clear `unwinding`.
- **Fix:** On every early return in `runJob`, delete the job from `unwinding`, `pausedJobIds` and `canceledJobIds`. If it was in `resumeWhenStopped`, set it back to `queued`.
- **Consequence:** Resume shows "Resumes as soon as it has stopped…" for good, and the job never restarts.

**E-35 — `converter.ts:279-305`** — **FIXED (b2465a0)**
- **Problem:** Cancel arrives after ffmpeg has exited, or during the library insert.
- **Fix:** After `await convert(...)`, if the job is in `canceledJobIds`, delete the output with `rmSync(outputPath, {force: true})`, mark the job `canceled` and return.
- **Consequence:** The cancelled job becomes "done", and the output, possibly with patient metadata, is linked into the library.

**E-36 — `export.ts:256-269`** — **FIXED (bc8ffe0)**
- **Problem:** Bookmarks and notes with an empty note, which is the default (`Bookmarks.tsx:185`, `Stage.tsx:1505`), are filtered out by `AND note != ''`. Patient bookmarks are never exported.
- **Fix:** Drop the filter, and export `kind='patient'` marks too, or tell the user they are left out.
- **Consequence:** "Your data: bookmarks" silently drops most bookmarks.

**E-37 — `ExportModal.tsx:98-108, 161-162`** — **FIXED (bc8ffe0)**
- **Problem:** The size estimate dedupes files across playlists, but v3 copies a file once per playlist folder.
- **Fix:** Dedupe within each playlist only, and sum the playlists.
- **Consequence:** The free-space check under-counts, and the export fails on a drive that is too small.

**E-38 — `export.ts:138-353`** — **FIXED (bc8ffe0)**
- **Problem:** Any error after the root folder is created (ENOSPC, a copy error, an unreadable file).
- **Fix:** Wrap the work in `try { … } catch (e) { rmSync(root, {recursive: true, force: true}); throw e }`.
- **Consequence:** A half-written folder of patient media, with no `export.json`, is left on the USB stick.

**E-39 — `export.ts:201-216`** — **FIXED (bc8ffe0)**
- **Problem:** A playlist recording's source file is missing.
- **Fix:** Skip the item and its notes, list it in the result and in `summary.txt`, and tell the user.
- **Consequence:** The package has entries with an empty checksum. Import reports them as "damaged", and the exporter was never told.

**E-40 — `export.ts:182-186, 223-225, 348-350`** — **FIXED (99df64d)**
- **Problem:** "Hide patient names" is on, and a playlist or group is named after a patient.
- **Fix:** When names are hidden, use the folder name `Playlist N` and the group name "Group", and print the label in `summary.txt`.
- **Consequence:** Names leak through folder names, the playlist JSON and `summary.txt`. This overlaps with A-11 and V-11.

**E-41 — `import.ts:205-206`** — **FIXED (8a1a32c)**
- **Problem:** The "Copy files to" folder is inside the package, and its name starts with `..`, for example `..backup`.
- **Fix:** `rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)`.
- **Consequence:** The "outside the export folder" check passes for a subfolder of the package.

**E-42 — `import.ts:225-228, 315-327`** — **FIXED (8a1a32c)**
- **Problem:** A name in `patients.json` is `.`, `..`, `Unlinked files`, or a reserved or trailing-dot Windows name.
- **Fix:** Sanitise the name. Reject `.` and `..`, prefix reserved names, and assert that the resolved folder is inside `destRoot`.
- **Consequence:** The assessment folder resolves to `destRoot` itself. `ON CONFLICT` then reassigns an existing assessment, or merges files into Unlinked.

**E-43 — `import.ts:378-382`**
- **Problem:** A re-import uses the same "Copy files to" folder after an earlier copy was cut off.
- **Fix:** When `destPath` exists, compare its SHA-1 with the manifest's checksum, and copy the file again if they differ.
- **Consequence:** The truncated earlier copy is reused and linked as the patient's recording.

**E-44 — `Import/index.tsx:121-128`** — **FIXED (ba5041b)**
- **Problem:** `import.run` succeeds, but `loadPatients`, `loadPlaylists`, `loadMarks` or `loadSettings` rejects.
- **Fix:** Call `setRunResult` and `setStep('done')` first, then `await Promise.allSettled([...])`.
- **Consequence:** A successful import shows as failed, and a retry duplicates playlists, notes and bookmarks.

**E-45 — `ComparePanel.tsx:181-195`** — **FIXED (7c843ab)**
- **Problem:** The right-side recording changes quickly, or `ensurePlayable` rejects.
- **Fix:** Add a cancelled flag and a `.catch` that shows a load error.
- **Consequence:** A stale video plays under the newer recording's drawings, or "Preparing…" shows forever and the rejection is unhandled.

**E-46 — `ProjectorWindow.tsx:184-196`** — **FIXED (7c843ab)**
- **Problem:** The compare right side is a picture, and it always calls `ensurePlayable`.
- **Fix:** For `kind==='image'`, use `filePath`.
- **Consequence:** A pointless transcode, or the projector's right side is stuck on "Loading…". This is the compare twin of E-15.

**E-47 — `Stage.tsx:1331-1341`, `store.ts:800-812`** — **FIXED (7c843ab)**
- **Problem:** Swap is pressed while the projector is open.
- **Fix:** Set a `swapInProgress` flag, and skip the "recording changed" auto-close.
- **Consequence:** Swap closes the projector when both sides should stay up.

**E-48 — `ComparePanel.tsx:139-143`, `store.ts:800-812`** — **FIXED (7c843ab)**
- **Problem:** Swap is pressed when the left and right show the same recording.
- **Fix:** Use up `compareStartTime` in an effect keyed on the `compareRecording` object, or don't set it when the ids are equal.
- **Consequence:** The stale `compareStartTime` makes the next right-side recording open at an unrelated time.

**E-49 — `App.tsx:141-159`** — **FIXED (7c843ab)**
- **Problem:** The user switches tab or the file-list layout while there are unsaved right-side compare drawings.
- **Fix:** Guard `setTab` and the layout toggle with `guardRightDrawings`, or lift the side drawing state into the store.
- **Consequence:** `ComparePanel` unmounts, and the right-side drawings are lost without the discard prompt.

**E-50 — `CompareChooser.tsx:363-378`** — **FIXED (7c843ab)**
- **Problem:** The user arrows through the chooser, stopping for more than 450 ms on several non-MP4 videos.
- **Fix:** Preview from `thumbPath`, or pass an abort token so main kills the transcode.
- **Consequence:** A full transcode that can't be stopped starts for each row, and they pile up on the CPU.

**E-51 — `lib/compareChooser.ts:70`, `CompareChooser.tsx:130`** — **FIXED (99df64d)**
- **Problem:** "Hide patient names" is on, and the user types a patient's real name.
- **Fix:** Leave `patientName` and `patientId` out of the search text while names are hidden.
- **Consequence:** The search finds masked patients by their real names, which confirms who they are.

**E-52 — `useSideDrawing.ts:95-105`, `ComparePanel.tsx:173-176`, `Stage.tsx:2248-2250`** — **FIXED (7c843ab)**
- **Problem:** The laser is used on the right side while the projector is open.
- **Fix:** In the laser tick, return `prev` when nothing has expired.
- **Consequence:** A new array each frame bumps `compareMirrorTick`. The whole Stage re-renders and pushes a projector sync on every frame.

**E-53 — `ProjectorWindow.tsx:212-217`**
- **Problem:** The right side is zoomed and panned, and the projector pane is a different size from the app pane.
- **Fix:** Send pan as a fraction of the surface size.
- **Consequence:** The projector's right side shows a different region from the app.

**E-54 — `SidePanel/Bookmarks.tsx:144-149`, `store.ts:477-480`**
- **Problem:** The user types in a bookmark's note box.
- **Fix:** Keep a local draft and debounce `marks.update`, as VideoNotes does.
- **Consequence:** The controlled input keeps reverting, so characters are dropped. Every keystroke also rewrites the whole DB.

**E-55 — `SidePanel/VideoNotes.tsx:76-79, 123-132`**
- **Problem:** The panel unmounts with a save pending, or the user deletes a note while its edit is pending.
- **Fix:** Clear the timers on unmount before flushing. In `handleRemove`, cancel the pending save and use `drafts[n.id] ?? n.note` for Undo.
- **Consequence:** A double save and a `setState` after unmount, and Undo brings back the note without the text just typed.

**E-56 — `Converter/index.tsx:186-194`**
- **Problem:** `converter.enqueue` rejects, for example when `mkdir` fails for the destination.
- **Fix:** Use try/catch and `showToast(cleanIpcError(err))`.
- **Consequence:** An unhandled rejection, and nothing visibly happens.

**E-57 — `Converter/index.tsx:71-79`**
- **Problem:** The Lossless preset is chosen, then every DICOM source is removed.
- **Fix:** Fall back to `visually-lossless` when no DICOM source is left.
- **Consequence:** The format stays `dicom-jpegls`, and every file is skipped.

**E-58 — `converter.ts:182-183, 206`**
- **Problem:** `root_folder` is set but its drive is gone, or the real destination folder is named `Converted`.
- **Fix:** Fall back to `userData` when the root folder doesn't exist, and have `destinationForJob` return a `usedFallback` boolean.
- **Consequence:** The job fails, or the app wrongly says the patient folder could not be written.

**E-59 — `ipc/converter.ts:112-117`**
- **Problem:** `cp` of a scratched or slow disc fails partway.
- **Fix:** Wrap the copy in try/catch, and run `rm(dest, {recursive: true, force: true})` on failure.
- **Consequence:** A partial copy of patient DICOM images stays in temp until the next start.

---

## Verification-gap lens (13 findings)

The repo now has Vitest: `vitest.config.ts` runs `src/**/*.test.ts` in a `node` environment. There are 18 test files (782 lines), and all of them test pure helpers. No test imports `db.ts`, `import.ts`, `export.ts`, `ipc/library.ts`, `annotations.ts`, `scan.ts`, `dicom.ts`, `store.ts` or `Stage.tsx`.

**V-1 — Schema migration and FK repair, `db.ts:212-262`** (*regression-gap, still open*)
- **Gap:** No test opens a legacy-schema DB and runs `migrate()`. `initDb` creates `annotations` before `migrate()` runs.
- **Missing test:** Make `migrate(db)` take the DB as a parameter. Seed the Phase-1 schema with rows, run the migration, then assert that the FK targets, the row counts, `source='converted'` and the cascades are all correct.
- **Consequence:** Reordering `ADD COLUMN` ahead of `rebuildTable` (which uses `SELECT *`), or dropping the annotations FK repair, breaks startup or misaligns data on real user DBs.

**V-2 — `library:saveAnnotatedFrame` branches, `ipc/library.ts:256-366`** (*regression-gap, still open*)
- **Gap:** No test covers the `compositedFromBase` refusal (line 274), the atomic overwrite, the first-time copy-to-base, or the video branch's base and warning bookkeeping.
- **Missing test:** Extract a pure `planAnnotatedSave({kind, hasAnnotation, compositedFromBase, baseWritten, newRecordingId})` that returns `'refuse'|'overwrite'|'copy-base'|'video'` plus warnings, and test it.
- **Consequence:** If the guard is dropped, saved shapes are burned in twice. If the warnings are wrong, the user sees "Saved" for a picture that can't be edited again.

**V-3 — `refreshThumbnail`, `annotations.ts:80-91`** (*regression-gap, still open*)
- **Gap:** No test checks that the stale cache file is deleted before the thumbnail is regenerated, or that `thumb_path` is never set to NULL.
- **Consequence:** If the unlink is dropped, `ffmpeg.ts`'s `existsSync` check returns the old thumbnail.

**V-4 — Annotation merge and staleness guard, `Stage.tsx:243-258`, `store.ts:435-451`** (*regression-gap, still open*)
- **Gap:** `annotationDiff.test.ts` covers only `countPendingSavedEdits` and `parseSavedShapes`.
- **Missing test:** Move the merge into `lib/annotationDiff.ts` as `mergeSavedShapes(saved, prev)`. Assert that early-drawn shapes survive, that ids are not duplicated, and that an erased shape is not added back.
- **Consequence:** Shapes are lost or duplicated, or one picture's shapes show on another.

**V-5 — Fixed.** Bases live in `<userData>/annotation-bases/` (`annotations.ts:98-102`).

**V-6 — Mostly fixed.** `thumbVersion` cache-busting exists. `CompareChooser.tsx:312, 386` still calls `toFileUrl(c.recording.thumbPath)` with no version (*missing-adoption-gap*).
- **Fix:** Pass `thumbVersion`, or add a shared `thumbUrl(path)` helper that reads the version itself.
- **Consequence:** The compare chooser shows the thumbnail from before the edit.

**V-7 — Atomic DB persistence, `db.ts:90-94, 103-108`** (*still open*)
- **Gap:** The file is overwritten in place, and there is no BEGIN/COMMIT anywhere.
- **Missing test:** A failure partway through an operation leaves the persisted bytes unchanged.
- **Overlap:** A-3, A-5, E-1.

**V-8 — Re-import duplicates, `import.ts:438-440, 475-477, 482-490`** — **FIXED (ba5041b)**
- **Gap:** `video_notes` and `marks` use a plain `INSERT`, and the `imported_packages` entry is appended again.
- **Missing test:** Import the same notes twice into an in-memory DB, and assert that the counts are unchanged.
- **Overlap:** A-14, E-30.

**V-9 — Annotation export and import, `export.ts:273-297`, `import.ts:353, 444-468`** (*regression-gap; the code is fixed but untested*)
- **Gap:** There is no round-trip test.
- **Missing test:** Extract as pure functions and test: the `basePath` and shape validation, and the media-path filter that keeps `annotations/*.png` from being imported as recordings.
- **Consequence:** If the filter at line 353 is removed, base images are imported as visible recordings.

**V-10 — Import path traversal, `import.ts:353-379, 208, 213, 110-113`** (*security; untested*) — **FIXED (8a1a32c)**
- **Gap:** Nothing pins the containment rule for `checksums` keys, `exportId` or `ref.fileName`. `verifyImportPackage` compares only SHA-1 values, and the attacker controls those.
- **Fix:** Add a pure `safePackagePath(root, rel)` with a colocated test. It rejects `..`, absolute paths and drive prefixes, and checks `relative(root, joined)` after the join.
- **Overlap:** A-1, A-2, E-25.

**V-11 — An export with "Hide patient names" leaks names in file names, `export.ts:202, 215, 225`** (*missing-adoption-gap*) — **FIXED (99df64d)**
- **Gap:** The masking rule in `src/shared/patientMask.ts` (tested in `src/shared/patientMask.test.ts`) is never applied in `src/main`. Media are named `${id}_${slug(fileName)}`, and the playlist JSON uses `name: fileName`.
- **Fix:** Move `maskText` / `segmentHasName` into `src/shared`, apply them to the exported file names and item names, and test this.
- **Consequence:** This breaks the guide (§13–14). Patient names reach the export the user believes is anonymised.
- **Overlap:** A-11.

**V-12 — The DICOMDIR `..` guard is bypassed with forward slashes, `dicom.ts:60-70`** (*security; untested*)
- **Gap:** `resolveReferencedFile` splits only on `\`, so `a/../../x` gets through, and `path.join` treats `/` as a separator on Windows.
- **Fix:** After the join, require that `relative(dicomDirFolder, joined)` does not start with `..` and is not absolute. Also reject parts that contain `/` or `:`. Test the inputs `..`, `a/../..` and `C:`.
- **Consequence:** A crafted disc can make the Converter read files from outside the disc.

**V-13 — `loadPlayback` loading flag and its rejection, `store.ts:400, 420-432`** — **FIXED (fb4d5c1)**
- **Gap:** The `finally` clears `playbackLoading` for whichever recording is current, and `void get().loadPlayback()` has no `catch`.
- **Fix:** Clear the flag only when `selectedRecording?.id === recordingId`. Catch the error and show it.
- **Consequence:** The spinner disappears while B is still transcoding, and a transcode failure becomes an unhandled rejection with no message.
- **Overlap:** E-16.

---

## Dead and unused code

Each candidate below was checked with a grep across `src/`, including string references such as IPC channels and class names. The unused locals were confirmed with `tsc --noUnusedLocals` (TS6133). Remove them in one cleanup commit, then run `npm run typecheck` and `npm test`.

These checks found nothing: every IPC channel has both a handler and a preload binding; every `src` file is imported or is an entry point; every React component is rendered; every class in `theme.css` is used; every settings key is read and written; every npm dependency is used; and there is no commented-out code and no TODO.

**D-1 — Safe to delete**

| Location | What | Note |
|---|---|---|
| `src/preload/index.ts:117`, `src/shared/types.ts:524`, `src/main/ipc/annotations.ts:10-14` | `annotations.update`: the preload binding, the `PreloadApi` member and the `annotations:update` handler | The renderer only calls `annotations.get`. Remove all three. **Keep** `updateAnnotationShapes` (`annotations.ts:69`), because `ipc/library.ts:305` uses it. |
| `src/renderer/src/state/store.ts:268` (impl ~:790) | `setCompareRecording` action | Never called. |
| `src/shared/types.ts:150` | `ConverterSourceKind` type | Never referenced. |
| `src/main/dicom.ts:308` | `dicomDriveLooksRemovable()` | Never called. |
| `src/main/import.ts:540, 544` | `generatePackageId()`, `statSafe()` | Never called. Drop `randomUUID` too if it becomes unused. |
| `src/main/scan.ts:173` | `statOrNull()` | Never called. Drop the `statSync` import too if it becomes unused. |
| `src/renderer/src/lib/drawingShapes.tsx:26` | `isShapeExpired()` | Never called. |
| `src/renderer/src/lib/useSideDrawing.ts:389` | `SideDrawing` type | Never referenced. |
| `src/main/converter.ts:5` | `listEncoders` import | Unused. |
| `src/main/import.ts:12` | `writeFileSync` import | Unused. |
| `src/main/import.ts:350` | `mediaRoot` local | Unused. |
| `src/renderer/src/App.tsx:42` | `updateSettings` selector | Unused. |
| `src/renderer/src/components/FileListPanel.tsx:151` | `compareOpen` store subscription | Unused, and it re-renders the whole file list on every compare toggle. |
| `src/renderer/src/components/Stage.tsx:20` | `LASER_COLOR` import | Unused. |
| `src/renderer/src/styles/theme.css:34` | `--radius-sm` custom property | Never used. |
| `src/shared/types.ts:32` | The first of two JSDoc blocks on `Recording.source` | Stale. The second block, which also covers `'converted'`, replaced it. |

**D-2 — Unused parameters (update the callers too)**
- `src/main/converter.ts:141` `materializeSource(…, destination)`.
- `src/renderer/src/components/SearchEverything.tsx:70` `goToPatient(patientId)`.

**D-3 — Drop only the `export` keyword (the symbol is used inside its own file only)**

`converterRetention.ts:3 RETAINED_FINISHED_JOBS`, `diskImport.ts:8 UNASSIGNED_PATIENT_ID`, `annotations.ts:100 annotationBasesDir`, `db.ts:17 Db`, `ffmpeg.ts:31,156,171,173,188` (`ProbeResult`, `EncoderSupport`, `ConvertFormat`, `ConvertOptions`, `ConvertResult`), `recordings.ts:51 ProbeAndThumbnailResult`, `ComparePanel.tsx:18 ComparePanelCaptureSource`, `DrawToolbar.tsx:44,109` (`DRAW_COLORS`, `DrawToolbarProps`), `badge.ts:3 BadgeStyle`, `drawingEngine.ts:68 distToSegment`, `drawingShapes.tsx:21 shapeOpacity`, `patientMask.ts:15 NamedPatient`, `tablistKeys.ts:3 TablistKeyOptions`, `useSideDrawing.ts:27 SideTextDraft`, `restorePlaylist.ts:3 RestoreActions`, `store.ts:21 RelinkTarget`, `shared/exportName.ts:38 localDate`.

Keep the exports of `types.ts:11 Assessment` and `types.ts:320 ImportMediaCheck`, because they are part of the shared contract.

**D-4 — Check before removing**
- **`patientMask.ts:47 segmentHasName`:** Only a test uses it today. **Keep it.** V-11 and A-11 need it, moved to `src/shared`, to mask export file names.
- **DB columns that are written but never read:**
  - `recordings.codec` (`db.ts:40`);
  - `playlist_items.linked_at` (`db.ts:74`);
  - `annotations.created_at` and `updated_at` (`db.ts:61-62`).

  Dropping any of them needs a migration (see V-1), and `codec` or `linked_at` may be worth showing later. The recommendation is to leave them in place.

---

## UI alignment with the user guide (player, play bar, video overlay, top bar)

The reference is the screenshots in `resource docs/ecm-player-user-guide.pdf`: Picture 1 (p. 6), Picture 7 (p. 11), Picture 9 and 10 (p. 14) and Picture 12 (p. 16). The guide's text describes the same controls in §1, §3, §4 and §6. Each item lists what the app does now, what the guide shows, and the change to make. Keep all existing behaviour, keyboard shortcuts, `aria-*` labels and `data-tour` anchors (the first-run tips in `FirstRunTour.tsx` point at them). Move them rather than drop them.

**UI-1 — Top bar: split into a title strip and a navigation row (`components/TitleBar.tsx`, `components/TabBar.tsx`)**
- **Now:** One 1-row bar holds the logo, "ECM Player", the tabs, the search button pushed to the right, Import…, Export…, the gear and the window buttons.
- **Guide (Picture 1, callouts 1–2):** Two rows.
  - *Row 1, a thin title strip (about 28 px):* small logo, **ECM** (white, bold) **Player** (accent), then "· Every loop, every frame, every detail." in muted text, and the − ☐ ✕ window buttons on the right. This row is the drag region.
  - *Row 2, the navigation row (about 46 px):* the three tabs; then, straight after the Converter tab, the **Search everything… [Ctrl K]** box (left-aligned, not pushed right); a flexible gap; **Import…** and **Export…** as outlined buttons; a thin divider; and the gear as a square outlined icon button.
- **Tabs:** Each tab icon sits in a 26 px rounded-square tile. In the active tab the tile is filled with the accent colour and the icon is white, the label is bold white, and there is a 2 px accent underline. Inactive tabs have a muted tile with a border, and muted text.
- **Fix:** Turn `TitleBar` into two stacked rows. Move the window buttons and the tagline into row 1, and give `--titlebar-height` a sibling `--navbar-height` in `styles/theme.css`. Put the search button directly after `<TabBar/>`. Restyle the `TabBar` buttons with the icon tile. Keep `WebkitAppRegion: 'drag'` on row 1 only, and `no-drag` on every control.

**UI-2 — Patient header: badge, name, view and date only (`components/Stage.tsx` ~1747-1900)**
- **Now:** The 52 px header row holds the badge, the patient name and the *file name*, and on the right a row of text buttons: Brightness & contrast, Full screen, Save frame, Draw, Projector, and a "More tools" menu (Compare and study type).
- **Guide (Picture 1, callout 5):** `[ECHO] Alvarez, Maria` then, muted, `Apical 4-chamber · 09/12/2026` (view and date). There are no buttons in this row.
- **Fix:** Remove the tool buttons from the header; they move to the video overlay (UI-3). Show the view, or the file name if there is no view, plus `·` and the recording date (`capturedAt`), keeping `<Masked>`. Keep "Preparing…". Study type (Echo, Cath, Unclassified) has no place in the guide's player UI. Move it to the file-list item's context menu or keep a small "⋯" at the end of the header. Decide which and record the choice in the deferred-work ledger.

**UI-3 — Hover overlay of icon buttons in the video's bottom-right corner (`Stage.tsx`, new `components/VideoOverlayTools.tsx`)**
- **Now:** There is no hover overlay. The tools are text buttons in the header (UI-2), and zoom is − / % / + / 1:1 buttons at the top-left.
- **Guide (§4 table, Picture 7):** When the mouse is over the video, a row of seven square icon buttons (about 32 px, rounded 6 px, dark translucent fill, 1 px border, 6 px apart) fades in at the bottom-right of the video. In order:
  1. Magnifier (Z). While zoomed it shows the reset ↺ icon and is accent-filled (Picture 9).
  2. Two boxes, Compare (Ctrl+D).
  3. Pen, Draw (D). Accent-filled while draw mode is on (Picture 12).
  4. Camera, save frame (C).
  5. Screen, projector (U). Accent-filled while the projector is open.
  6. Sun, brightness and contrast. Accent-filled while its popover is open.
  7. Corners, full screen (F).
- Each button shows a white tooltip above it with the action and the key, for example "Save frame beside the video (C)". The row hides about 1.5 s after the mouse leaves the video, or at once on `mouseleave`. It stays visible while a popover is open, while draw mode is on, and while the keyboard focus is inside it (for accessibility).
- **Fix:** Build a `VideoOverlayTools` component that is absolutely positioned at `right: 12px; bottom: 12px` inside the stage container. Wire it to the existing handlers (`toggleZoom`, `toggleCompare`, `toggleDrawMode`, `captureFrame`, `toggleProjectorWindow`, the B/C popover, `toggleFullscreen`). It must not start a draw or pan gesture: stop `mousedown` propagation, as `stopToStage` does. Put the hover/visible decision in a pure helper in `lib/`, for example `overlayVisibility.ts`, and unit-test it.

**UI-4 — Brightness and contrast popover anchored above the sun button (`Stage.tsx` ~1760-1840)**
- **Now:** A labelled popover is positioned with `position: fixed` under the header button.
- **Guide (Picture 9):** A compact card sits just above the overlay row, right-aligned. It has two rows, each a ☀ or ◐ icon, a slider and a percentage on the right (115 %, 130 %), and a small "↺ Reset" button at the bottom-right.
- **Fix:** Re-anchor the popover to the sun button (bottom-right, above the row), and use icon labels in place of the text labels. Keep the existing per-side behaviour (`rightDrawActive`, `bcValues`).

**UI-5 — On-video text and zoom box (`Stage.tsx` ~2211-2232)**
- **Now:** The top-left shows `Frame n / N` in green, and below it the − % + 1:1 buttons, always visible.
- **Guide (Pictures 1 and 9):** Green monospace text at the top-left, on two lines: `204817 · Frame 212 / 660 · 60 fps`, then `Zoom 100%`. Use the patient ID, masked when names are hidden. While zoomed, a separate pill-shaped box `− 220% +` appears below it. A minimap (the "small map", §4) sits at the bottom-left while zoomed.
- **Fix:** Render the info lines with the patient ID, frame, fps and zoom. Show the `− % +` pill only when `zoom > 1`; reset is done by the magnifier/↺ button and Esc. Check that the minimap exists and is placed at the bottom-left. If it is missing, add it as described in §4: click or drag in it to move.

**UI-6 — Play bar: one rounded row (`components/Transport.tsx`)**
- **Now:** Two rows. The range slider sits on top. Below it are a "▶ Play" text button (44 px, primary), a "Repeat" text button with a dot, and the time plus `Frame n / N`.
- **Guide (Pictures 1, 7 and 10):** One bordered, rounded panel (radius 10 px, slightly lighter than the background) with 16 px margins under the video. From left to right:
  1. A **round** 36–40 px accent Play/Pause button with an icon only (▶ or ❚❚) and a soft glow.
  2. A thin vertical divider.
  3. The time line, filling the remaining width: a thin 4 px track, an accent fill up to the play head, and a white round thumb with an accent ring. Video-note marks are small pink ticks on the track.
  4. The time `00:03.53 / 00:11.00` in monospace with tabular numbers.
  5. A thin divider.
  6. The Repeat ⟲ **icon-only** button, accent-coloured or filled when it is on.
- The frame counter moves to the on-video text (UI-5). For a still picture the time reads "Still image" (§3).
- **Fix:** Rewrite the layout as a single flex row. Style the `input[type=range]` with `::-webkit-slider-runnable-track` and `::-webkit-slider-thumb`, plus a `--fill` CSS variable for the played part, in `theme.css` under a class such as `.timeline`. Keep the note-mark buttons over the track, and keep `aria-label` and `aria-pressed` on Repeat. The full-screen view (Picture 10) uses the same bar.

**UI-7 — Drawing toolbar: details still to check against Picture 12 (`components/DrawToolbar.tsx`)**
- The structure already matches the guide: a vertical column at the left of the video with ✕, Pen ▸ flyout, Circle ▸, T ▸, laser, eraser ▸, colour dot ▸, thickness dot ▸, a divider, undo, redo, the green camera, and shrink. These visual details are still to check:
  - The flyout is a horizontal pill to the right of its button, with an accent border and the selected item filled.
  - A tiny ▸ sits at the bottom-right of each button that has a flyout.
  - The active tool is accent-filled.
  - The save button is green and filled.
  - The "▴" shrink control is at the bottom.
- In Picture 12 the overlay row (UI-3) stays visible during draw mode, with Pen lit.

**UI-8 — Status bar text (`App.tsx:118-178`)**
- **Now:** A green or grey dot, "ecm-player.sqlite connected", "· Folder: …", and on the Video Player tab the hint `Space play · ←/→ frame · F full screen · Ctrl+K search · ? shortcuts`.
- **Guide (Picture 1, callout 9):** `Folder: D:\ECM Player\Data\204817\echo\` on the left, which is the folder of the *selected recording*, not the library root. On the right is `Space play · ←/→ frame · C capture · Ctrl+D compare · Ctrl+K search · ? shortcuts`.
- **Fix:** Show the selected recording's folder (masked when patient names are hidden, since the folder name holds the name), falling back to the root folder. Drop the "sqlite connected" text, or move it to a tooltip. Change the player hint to match the guide.

**UI-9 — Verify after the change**
- Run `npm run typecheck` and `npm test`. Then launch the app (`npm run dev`) and compare it side by side with Pictures 1, 7, 9, 10 and 12, in both file-list layouts (`fileListPosition` left and right) and with Compare open: each side needs its own overlay row, or one row that acts on the active side, as §7 says "Magnifier, sun and Draw work on the active side".
- Also check the projector window: it must not show the overlay.
- Check forced-colors mode (see commit 6fa801b).
- Check the first-run tips, which must still find their anchors.
