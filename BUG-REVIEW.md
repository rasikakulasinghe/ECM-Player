# ECM Player: Open Bug Review

- **Date:** 2026-12-01. This replaces the review dated 2026-11-30.
- **Branch:** `feature/mockup-ui-refresh-batch-1` at `2262c71`.
- **Scope:** The whole `src/` tree, about 24k lines, plus 45 test files.
- **Method:** `bmad-review` with three lenses run in parallel. The adversarial and edge-case lenses were each split into main/preload/shared and renderer.
  - **adversarial:** design, security and data-loss attacks;
  - **edge-case-hunter:** paths that nothing handles;
  - **verification-gap:** claimed fixes that no test guards.
- **What this file holds:** Only items that are **still open**. Fixed items were removed. The *Fixed ledger* at the end lists their IDs, so a later review can tell old findings from new ones.
- **Line numbers:**
  - New items (A-46+, E-60+, V-14+) refer to `2262c71`.
  - Carried-over items were checked with grep to confirm the code is still there, but their line numbers may still be from `a7a7cd4`.
  - Re-check every line number before editing.

Findings are **not ranked**, because the review method does not rank them. When two lenses reported the same defect, the item says so, since agreement between lenses is a useful signal. Items marked *(checked by hand)* were confirmed against the source. The others come from the reviewers.

---

## How to fix these with an AI agent

1. **Work one package (WP-n) per session.** Give the agent the package heading and its IDs, for example "Fix WP-1: A-46, A-47, A-48, E-43, E-60, E-61, A-40, E-62". Also point it at `AGENTS.md`. Packages are grouped so that one session touches one area of the code.
2. **Follow the project rules in `AGENTS.md`.** In particular:
   - all renderer↔main calls go through `window.api`, which means updating `PreloadApi`, the preload and `src/main/ipc/*` together;
   - keep sql.js;
   - run multi-statement writes in `getDb().transaction(fn)` with a synchronous `fn`;
   - write outputs as `.part` files and register them with `partials.ts`;
   - run ffmpeg only through `execOptions()` / `quiet()`;
   - send patient names through `patientMask.ts`.
3. **Add a test where the item says "Test".** Extract the logic into a pure module, either in `src/renderer/src/lib/`, in `src/shared/`, or as an Electron-free file in `src/main/`, and test it in a colocated `*.test.ts`. Don't write component or Electron tests.
4. **Before calling an item done,** run `npm run typecheck` and `npm test`.
5. **After a fix,** put `**FIXED (<sha>)**` after the item's title in a separate `docs:` commit. The next review moves it to the Fixed ledger.
6. **Don't mix UI and bug work.** The UI items (UI-1, UI-8, UI-9) are design work. Do them on their own branch.

---

## Summary

| Package | Area | Items |
|---|---|---|
| WP-1 | Partial files and atomic writes | 8 |
| WP-2 | DB persistence and concurrency | 6 |
| WP-3 | PHI leaks under Hide patient names / De-identify | 8 |
| WP-4 | Electron hardening and untrusted input | 5 |
| WP-5 | Import | 8 |
| WP-6 | Converter, DICOM and ffmpeg | 18 |
| WP-7 | Library, scan, recordings and playlists (main) | 13 |
| WP-8 | Renderer: drawings, navigation and state | 16 |
| WP-9 | Projector | 6 |
| WP-10 | Verification gaps (tests) | 10 |
| D | Dead and unused code | 4 groups |
| UI | UI alignment with the guide | 3 |

---

## Cross-lens hotspots (reported by 2 or more lenses)

| Area | Items |
|---|---|
| Writes that skip `.part` and `partials.ts` (captures, in-place re-save, import copy, DICOM work folders) | A-47, A-48, E-43, E-60, E-61 |
| A failed persist leaves memory and disk out of step | E-63 |
| Overlapping linked-folder rescans insert duplicates | A-50 |
| Compare mirror on the projector sends pictures through transcode (E-46 is not fully fixed) | A-66 |
| A resume position is applied to the wrong recording | A-63 |
| A fast playlist switch shows the wrong playlist's items | A-64 |
| Playlist names shown unmasked | A-52 |
| Claimed PHI fixes with no regression test | V-14, V-17, A-11 |

---

## WP-1: Partial files and atomic writes

**A-46: A completed export folder is deleted at the next startup** **FIXED (a51ec3c)** (`src/main/partials.ts:63-121`, `src/main/export.ts:168`) *(adversarial; checked by hand)*
- **Problem:** Export registers its *final* root folder as a partial. When the export finishes, `unregisterPartial` calls `persist()`, which swallows any write error (for example when AV or an indexer holds `partial-outputs.json`). If nothing else changes the registry before quit, `sweepPartials()` returns early because `entries.length === 0`, so the stale JSON on disk is never rewritten. At the next start, `configurePartials` loads the stale entry and the sweep runs `rmSync(recursive)` on the user's finished export.
- **Fix:**
  - The best fix is for export to write into `<root>.part` and rename it at the end, so the registry only ever lists a `.part` path.
  - Also make `persist()` report failure and retry it.
  - In `sweepPartials`, always persist when the file on disk is not empty.
- **Test:** Pure registry logic in `partials.ts`: an unregister whose persist failed must not lead to a later sweep removing the path.
- **Consequence:** A finished patient package on a USB stick is silently deleted.

**A-47: Captures and annotated pictures are written straight to their final name** **FIXED (a51ec3c)** (`src/main/ipc/library.ts:104-119`, `writeNewPicture`) *(adversarial + edge-case)*
- **Problem:** `writeFile` writes directly to `<stem>_f<frame>.png` in the patient folder, with no `.part` file and no partials registration.
- **Fix:** `registerPartial(part)`, write `${out}.part`, rename it, then `unregisterPartial`. Alternatively use `withRegisteredPartial`.
- **Consequence:** A crash or power loss leaves a truncated PNG, and the next scan imports it as a broken recording.

**A-48: The in-place re-save temp file is not registered** **FIXED (a51ec3c)** (`src/main/ipc/library.ts:453-462`) *(adversarial + edge-case)*
- **Problem:** `.<name>.<uuid>.tmp` is written beside the target in the patient folder, and it is removed only when an error is thrown.
- **Fix:** `registerPartial(tmpPath)` before the write, and `unregisterPartial` after the rename.
- **Consequence:** After a crash, hidden full-size patient pictures stay in the visit folder for good. They travel with any copy of the folder and are listed as "other files".

**E-43: Import copies with `copyFileSync` straight to the final path, and reuses truncated files** **FIXED (a51ec3c)** (`src/main/import.ts:441-447`) *(adversarial + edge-case; carried over and extended)*
- **Problem:**
  - There is no `.part` file and no partials registration.
  - `if (!existsSync(destPath))` reuses whatever is already at the destination, even if a previous copy was cut off.
  - The copy is synchronous on the main process.
- **Fix:**
  - Use `await fs.promises.copyFile` to `${destPath}.part` inside `withRegisteredPartial`, then rename.
  - When `destPath` already exists, compare its SHA-1 with `manifest.checksums[relativePath]` and copy again if they differ.
- **Consequence:**
  - A truncated video is linked as the patient's recording.
  - Large imports freeze every IPC call and the UI while they run.

**E-60: DICOM decode work folders are never swept** **FIXED (a51ec3c)** (`src/main/dicom.ts:187-188, 256, 290`, `src/main/cacheWrite.ts:169-178`) *(adversarial + edge-case)*
- **Problem:** Raw and JPEG frames go to `userData/cache/dicom-<uid>-<ts>`, and only the `finally` removes them. The startup sweep deletes only names that contain `.part.`.
- **Fix:** Register `workDir` with `partials.ts`, or make the startup sweep also remove `dicom-*` folders.
- **Consequence:** Decoded patient studies stay in the cache indefinitely after a crash or kill, and disk use grows without limit.

**E-61: Converter DICOM intermediates stay in `%TEMP%`** **FIXED (a51ec3c)** (`src/main/converter.ts:216-220`)
- **Problem:** After a crash, or a quit while a DICOM decode outlasts `settleAll(10000)` (`index.ts:333`), the intermediate MP4 is left in `%TEMP%\ecm-player-converter`.
- **Fix:** `registerPartial(intermediatePath)`, or clear that folder at startup.
- **Consequence:** Patient video sits in the shared temp folder.

**A-40: "Copy the disc to this PC first" copies pile up in `%TEMP%`** **FIXED (a51ec3c)** (`src/main/ipc/converter.ts:111-143`) *(carried over)*
- **Problem:** Whole DICOM discs are copied into `%TEMP%\ecm-player-dicom-disc` and deleted only at the next start. The DICOMDIR check looks only at the root, but `findDicomDir` accepts one level down.
- **Fix:** Delete each copy once its jobs finish, and on `before-quit`. Reuse `findDicomDir` for the check.
- **Consequence:** Many GB of patient studies sit in temp, and nested-layout discs are refused.

**E-62: A crash between the two renames makes load delete the newest DB** **FIXED (a51ec3c)** (`src/main/dbFile.ts:50-63, 136-140`)
- **Problem:** `writeDbFileAtomic` renames main→`.bak` and then `.tmp`→main. A crash between the two leaves no main file, and at load the complete, fsynced `.tmp` is deleted before the app falls back to `.bak`.
- **Fix:** When the main file is missing and `.tmp` passes `openChecked`, promote `.tmp` to main.
- **Test:** `dbFile.test.ts` already covers this module. Add the "missing main + valid tmp" case.
- **Consequence:** The last write is lost.

---

## WP-2: DB persistence and concurrency

**A-4: No single-instance lock** **FIXED (cc907de)** (`src/main/index.ts:165-200`, `src/main/db.ts:75-78`) *(checked by hand; carried over)*
- **Problem:** A second instance loads the same SQLite file into its own in-memory database and persists the whole file after every write.
- **Fix:** `if (!app.requestSingleInstanceLock()) { app.quit(); return }`, and focus the existing window on `second-instance`.
- **Consequence:** The last writer wins, so notes, bookmarks, playlists and drawings are silently erased.

**E-63: A failed persist leaves memory and disk out of step** **FIXED (cc907de)** (`src/main/dbWrap.ts:98-116, 511-529`) *(adversarial + edge-case)*
- **Problem:** `persist()` throws (disk full, file locked) after a COMMIT or after a single write outside a transaction. The in-memory DB keeps the change, but the caller gets an error.
- **Fix:** Mark the DB dirty and retry persist on the next write. Return a "saved in memory, not on disk" result rather than a plain failure. For single writes, either wrap them in a transaction and ROLLBACK when persist fails, or reload from disk.
- **Test:** `dbWrap.test.ts`: with a persist stub that fails, the state after the error must be clear-cut.
- **Consequence:** The UI says "failed" and the user retries, which duplicates notes, bookmarks or import rows. A later write then silently persists everything.

**A-50: Overlapping linked-folder rescans insert duplicates, and each insert persists the whole DB** **FIXED (cc907de)** (`src/main/playlists.ts:290-358, 400-410`) *(adversarial + edge-case)*
- **Problem:** `syncFolderChildren` reads `existingChildren` once and then awaits `ensureRecordingForFile` for each file. A double-click, or a relink during a rescan, runs twice. Each insert is outside a transaction.
- **Fix:** Keep an in-flight `Map<itemId, Promise>` so rescans of one item run one at a time. Probe first, then run every insert in one `getDb().transaction`, re-checking existence inside it.
- **Consequence:** Duplicate playlist entries, and a main-process freeze on large folders because every insert rewrites the whole DB.

**E-64: The position shift and the insert are not in one transaction** **FIXED (cc907de)** (`src/main/playlists.ts:180-197`)
- **Problem:** The `UPDATE` that shifts sibling positions and the following `INSERT` are separate writes.
- **Fix:** Wrap both in `getDb().transaction(() => { … })`.
- **Consequence:** After a failure, there is a gap in the positions and no new row. This breaks the AGENTS.md transaction rule.

**A-21 / E-18: `ensureRecordingForFile` races** **FIXED (cc907de)** (`src/main/recordings.ts:95-109`) *(carried over)*
- **Fix:** `INSERT … ON CONFLICT(file_path) DO NOTHING`, then select the row.

**E-33: Windows paths are compared case-sensitively** **FIXED (cc907de)** (`src/main/db.ts:32`, `src/main/playlists.ts:312-315`) *(carried over)*
- **Fix:** Normalise and case-fold paths before storing and looking them up, or use `COLLATE NOCASE`, with a migration (see V-1).

---

## WP-3: PHI leaks under Hide patient names / De-identify

Use `usePatientMask()` / `<Masked>` / `maskForDisplay` in the renderer and `src/shared/patientMask.ts` in main. Real paths stay unmasked in the data used to open, convert or export files.

**FIXED (94af451)** **A-11 (remaining part): Free-text notes leave a "names hidden" export unmasked** (`src/main/export.ts:301-315`) *(adversarial)*
- **Problem:** Patient-bookmark notes go through `namer.text`, but video notes (`:306`) and file-bookmark notes (`:314`) are written as typed.
- **Fix:** Apply `hidePatientNames ? namer.text(note) : note` to `notesOut` and `bookmarksOut`. Alternatively, warn in the dialog and in `summary.txt` that free text goes out as written.
- **Consequence:** A note such as "Bonaka – repeat echo" ends up on a package the user believes is anonymised.

**FIXED (94af451)** **A-51: Import conflict names are not masked** (`src/renderer/src/components/Import/index.tsx:265-282`)
- **Problem:** `c.localName` and `c.importedName` are rendered raw in the conflict text and in the "Merge into …" button.
- **Fix:** Use `mask(c.localName)` and `maskedPatientName(c.importedId)` when names are hidden.

**FIXED (94af451)** **A-52: Playlist names are shown unmasked** *(adversarial + edge-case)*
- **Where:**
  - `PlayAllBanner.tsx:24`
  - `Playlists/index.tsx:188, 226, 334`
  - `Playlists/ExportModal.tsx:304` (`:324` of the same file *is* masked)
  - `Converter/index.tsx:289`
  - the toasts built in `state/store.ts:744, 754, 766`
- **Problem:** Some playlist names are masked (`Lists.tsx:60,142`, `NewFromFolderDialog.tsx:244`), but the places above show them raw.
- **Fix:** Wrap every playlist or group name you display in `<Masked>` or `maskForDisplay`, including the toast text.
- **Consequence:** A patient's name shows in the "Playing:" banner over the stage during teaching.

**FIXED (94af451)** **A-53: The "New playlist from folder" name is pre-filled from the unmasked folder name** (`src/renderer/src/components/Playlists/NewFromFolderDialog.tsx:26, 81, 231`)
- **Problem:** The folder path above the field is masked, but the editable name field is filled with `basenameOf(folderPath)` as is.
- **Fix:** When names are hidden, pre-fill with `mask(basename)`, or leave the field empty with a neutral placeholder.
- **Consequence:** The name is saved as the playlist name and then shows up everywhere A-52 applies.

**FIXED (94af451)** **A-54: `<img alt>` uses the raw file name** (`Stage.tsx:2214`, `ComparePanel.tsx:598`, `FileListPanel.tsx:543`)
- **Problem:** When the image fails to load, Chromium draws the alt text on screen, and screen readers announce it.
- **Fix:** Use `alt={mask(recording.fileName)}`, or `alt=""` for decorative thumbnails.

**FIXED (94af451)** **A-55: The status bar shows the root folder unmasked** (`src/renderer/src/App.tsx:179-180`)
- **Fix:** `mask(settings.rootFolder ?? '—')`. Do this together with UI-8.

**FIXED (94af451)** **E-65: Short names are not masked outside conventional file names** (`src/shared/patientMask.ts:47`)
- **Problem:** Multi-word names made only of words under 4 letters (for example "YU LI"), and single 2-letter names, aren't masked in a segment that isn't in `id_code_NAME_date` form. The A-36 fix covers only conventional names.
- **Fix:** For multi-word names, also mask bounded words of 2 or more letters, as `exportMasker` does at `:113`.
- **Test:** Add cases to `patientMask.test.ts`.

**A-9 / E-12: Converter options are module globals, which leaks PHI across batches.** **FIXED (1da064f)** This is listed under WP-6. Fix it there; it is noted here because its main harm is a PHI leak.

---

## WP-4: Electron hardening and untrusted input

**A-16: `openExternal` accepts any scheme, the sandbox is off, and the projector has no navigation guards** **FIXED (cbbd0f7)** (`src/main/index.ts:26-29, 117-120`, `src/main/ipc/projector.ts:279-286`, `src/renderer/index.html`) *(checked by hand; carried over)*
- **Fix:**
  - Allow only `https:` and `mailto:` in `openExternal`.
  - Add a `will-navigate` deny and a window-open handler to both windows.
  - Add a CSP.
  - Set `sandbox: true`.

**A-44: Window and projector IPC accept any sender** **FIXED (cbbd0f7)** (`src/main/index.ts:137-143`, `src/main/ipc/projector.ts:315-340`) *(carried over)*
- **Problem:** `window:minimize|maximize|close` and `projector:toggle|setBlank|sync` don't check the sender. The projector window loads the full preload.
- **Fix:**
  - Check `event.sender === mainWindow.webContents`, as the close-guard channels already do.
  - Give the projector a reduced preload that exposes only `projector.onSync`, `library.getRecording` and `playback.ensurePlayable`.

**A-43: The renderer-supplied `frame` and `pngData` are not checked** **FIXED (cbbd0f7)** (`src/main/ipc/library.ts`, capture and save handlers) *(carried over)*
- **Fix:** Throw unless `Number.isInteger(frame) && frame >= 0`. Check that `pngData` is an `ArrayBuffer` that starts with the PNG signature.

**V-12: DICOMDIR path traversal using forward slashes** **FIXED (cbbd0f7)** (`src/main/dicom.ts:65-71`) *(checked by hand; carried over)*
- **Problem:** `ReferencedFileID` is split only on `\`, and only a segment equal to `..` is rejected.
- **Fix:** Split on `/[\\/]/`, reject segments made only of dots or spaces, and require `!isOutside(dicomDirFolder, joined)` (`packagePaths.isOutside`).
- **Test:** Inputs `..`, `a/../..` and `C:`.
- **Consequence:** A crafted disc makes the Converter read local files from outside the disc.

**A-56: `annotations:update` is still exposed and bypasses the save-conflict guard** **FIXED (cbbd0f7)** (`src/main/ipc/annotations.ts:259-263`, `src/preload/index.ts:133-134`, `src/shared/types.ts`) *(adversarial)*
- **Problem:** No renderer code calls it. It rewrites `shapes_json` without re-compositing the picture and without the `annotationConflict.ts` checks.
- **Fix:** Remove the handler, the preload binding and the `PreloadApi` entry. Keep `updateAnnotationShapes`, which `ipc/library.ts` uses. This replaces the first row of D-1.

---

## WP-5: Import

**A-12 / E-26: Anonymised packages merge unrelated patients** **FIXED (43de11e)** (`src/main/import.ts:258-266, 483-497`) *(carried over)*
- **Problem:** Every names-hidden export uses ids P01, P02… named "Patient 01"… `detectConflicts` flags only a differing name, so P01 from two different packages merges silently.
- **Fix:** Namespace the ids of hidden-names packages, for example `${exportId.slice(0,8)}-P01`, or treat every id collision as a conflict.
- **Consequence:** Recordings, notes and bookmarks of different patients are combined. This is a clinical mix-up risk.

**A-13 / E-27: Assessment folders are keyed by name, and keep-separate re-imports create duplicates** **FIXED (43de11e)** (`src/main/import.ts:407-410, 488-506`) *(carried over and extended)*
- **Problem:** Two patients with the same name share `<copyTo>/<exportId>/<name>`, and `ON CONFLICT(folder_path) … SET patient_id` moves the assessment between them. Re-importing with "keep separate" creates another `<id>-N` patient each time.
- **Fix:** Key the folder by exported patient id. On re-import, reuse the local patient that the previous import of this `exportId` produced.

**E-29: Linked-folder playlist items are not imported** **FIXED (43de11e)** (`src/main/import.ts`) *(carried over)*
- **Fix:** Import `linked_folder` items, which export writes with their children, as a group plus its children.

**E-66: A corrupt `imported_packages` setting breaks relink and the missing-file refresh** **FIXED (aa57227)** (`src/main/import.ts:630-636, 663-669`)
- **Problem:** These two places use a raw `JSON.parse` cast instead of `parseImportedPackages`.
- **Fix:** Use `parseImportedPackages(getSetting('imported_packages'))`.
- **Consequence:** Relink throws, and the startup refresh fails silently.

**E-67: `patients.json`, `notes.json`, `bookmarks.json` and `annotations.json` are read without the symlink check** **FIXED (43de11e)** (`src/main/import.ts:158-162, 207`) *(checked by hand)*
- **Problem:** `readJsonList` and `readAnnotations` use `join(folderPath, name)`, while playlists and media go through `packageFile()`.
- **Fix:** `const path = packageFile(folderPath, fileName); if (!path) throw new Error(UNSAFE_PACKAGE_MESSAGE)`.

**E-68: The renderer can overwrite `importedPackages`** **FIXED (43de11e)** (`src/main/settings.ts:40, 60`)
- **Problem:** A `settings:update` from the renderer can race `runImport`'s upsert (`import.ts:614-621`), and its value is not validated.
- **Fix:** Drop `importedPackages` from `SETTABLE_KEYS`, and expose a dedicated main-side remove and relink call.

**E-69: Choosing a different package folder keeps the old verification** **FIXED (43de11e)** (`src/renderer/src/components/Import/index.tsx:70-78`)
- **Fix:** When a folder is picked, `setVerifyResult(null); setConflicts(null)` before `setFolder(picked)`.
- **Consequence:** An unverified package is imported under the old "verified" result.

**A-15: Import and export hash whole files synchronously** **FIXED (43de11e)** (`src/main/import.ts`, `src/main/export.ts`, hashing helpers) *(carried over)*
- **Fix:** Hash with a stream: `createReadStream(p).pipe(createHash('sha1'))`.

---

## WP-6: Converter, DICOM and ffmpeg

**A-9 / E-12: Destination and options are module globals** **FIXED (1da064f)** (`src/main/converter.ts:52-53, 284, 382-391, 423-424`) *(adversarial; carried over)*
- **Problem:** Each `enqueue()` overwrites `destinationFolder` and `activeOptions`, and jobs queued earlier pick them up when they start.
- **Fix:** Store `destination` and `options` on each `ConverterJobState` at enqueue time, and pass them to `runJob` and `destinationForJob`.
- **Test:** Extend `converterSchedule.test.ts` or a new pure module so that a job keeps its own options.
- **Consequence:** For example, batch 1 is queued with De-identify on and batch 2 with it off. Batch 1's remaining jobs then run un-de-identified, named after the patient and keeping metadata, and can land in the wrong folder.

**A-57: The "Lossless archive (DICOM JPEG-LS)" option can never work** (`src/main/ffmpeg.ts:177-182, 236-240`, `src/main/converter.ts:164-168`, `src/main/cacheWrite.ts:306-309`)
- **Problem:**
  - Encoder detection reports JPEG-LS when only `libopenjpeg` (JPEG 2000) exists.
  - The output is named `.mp4`, and the `.part` path forces `-f mp4`, which has no JPEG-LS mapping.
- **Fix:** Detect only the `jpegls` encoder, and give the format its own container (for example `.mkv` / `-f matroska`). Hide the option until it works end to end.

**A-58: DICOM encodes can't be aborted and have no timeout** **FIXED (e0404c0)** (`src/main/ffmpeg.ts:283-328`, `src/main/converter.ts:296`, `src/main/index.ts:248`)
- **Problem:** `encodeRawVideoToMp4` and `encodeJpegSequenceToMp4` run with `execOptions('encode')`, which means no signal and timeout 0.
- **Fix:** Thread the job's `AbortSignal` through `decodeSeriesToMp4` into both encodes, and check it between instance reads.
- **Consequence:** The job sticks on "Pausing…", and an orphaned ffmpeg keeps writing patient data after quit.

**E-70: The playback proxy encode has no timeout** **FIXED (1da064f)** (`src/main/ffmpeg.ts:123-140`, called from `ipc/playback.ts:247`)
- **Problem:** A hang on a corrupt source never settles the pinned cache entry, so every later open of that file hangs.
- **Fix:** Use a generous duration-based timeout, or an abort signal tied to the waiters.

**E-71: A failed first encoder probe is cached for the whole session** **FIXED (1da064f)** (`src/main/ffmpeg.ts:157-167`)
- **Fix:** `.catch(() => { encoderProbe = null; return new Set<string>() })`.

**E-72: The final rename can replace a file that appeared after the name was chosen** **FIXED (1da064f)** (`src/main/converter.ts:311-315, 339-340`)
- **Fix:** If `existsSync(outputPath)` before `renameSync`, pick the next free stem.

**E-73: Re-enqueueing a job that is still pausing starts a second run of the same source** **FIXED (d6b9a90)** (`src/main/converter.ts:442-445`)
- **Fix:** Count `pausedJobIds` that are still unwinding as running when building `runningKeys`.

**A-59: Converter output names can be invalid on Windows** **FIXED (1da064f)** (`src/main/converterName.ts:99-101`)
- **Problem:** Trailing dots and spaces are not removed, and reserved device names (CON, NUL, COM1…) are not handled.
- **Fix:** Reuse `exportNaming`'s `slug`, which strips trailing dots and spaces and prefixes reserved names.
- **Test:** `converterName.test.ts`.

**A-22: The uncompressed DICOM path builds the whole series in memory** **FIXED (1da064f)** (`src/main/dicom.ts:256`) *(carried over)*
- **Problem:** `Buffer.concat` of the whole series.
- **Fix:** Stream the frames to ffmpeg's stdin or to a temp file.

**A-28: Odd-sized sources fail with libx264 and libx265** **FIXED (1da064f)** (`src/main/ffmpeg.ts`, convert and proxy) *(carried over)*
- **Fix:** When there is no other scale, add `-vf scale=trunc(iw/2)*2:trunc(ih/2)*2`.

**A-29: The uncompressed DICOM path ignores pixel-format tags** **FIXED (1da064f)** (`src/main/dicom.ts:225-252`) *(carried over)*
- **Problem:** PhotometricInterpretation (MONOCHROME1, YBR), PlanarConfiguration=1, BitsStored < 16, PixelRepresentation=1 and Pixel Data padding are all ignored.
- **Fix:** Read tags 0028,0004 / 0006 / 0101 / 0103 / 0008. Slice each chunk to the exact frame size, and reject or convert unsupported combinations.
- **Consequence:** Studies come out inverted, nearly black or colour-scrambled, with no warning. A clinician may review the wrong picture.

**E-74: A missing frame size gives an ffmpeg `-s 0x0` error** **FIXED (1da064f)** (`src/main/dicom.ts:202-203`)
- **Fix:** `if (!rows || !columns) return { error: 'This series has no frame size.' }`.

**E-75: A series that mixes transfer syntaxes produces garbled video** **FIXED (1da064f)** (`src/main/dicom.ts:211-221`)
- **Fix:** Compare each instance's `x00020010` with the first. On a mismatch, return `{ error: 'This series mixes transfer syntaxes.' }`.

**E-14: The DICOM series map is lost on restart** **FIXED (1da064f)** (`src/main/dicom.ts`, `src/main/converter.ts`) *(carried over)*
- **Fix:** Store the series root with the queue item, and call `readDicomDir` again on a cache miss.

**E-13: The Converter tab doesn't show the live queue on mount** **FIXED (1da064f)** (`src/renderer/src/components/Converter/index.tsx:88-95, 196-212`) *(partly fixed; carried over)*
- **Fix:** On mount, fetch the live queue, and hide the resume banner while jobs run.

**E-56 / E-76: Converter rejections are unhandled** **FIXED (1da064f)** (`src/renderer/src/components/Converter/index.tsx`: `enqueue` around `:186-194`, `addFromPlaylist` at `:162-177`) *(carried over + edge-case)*
- **Fix:** Use try/catch and `showToast(cleanIpcError(err))`.

**E-57: The Lossless preset stays selected after every DICOM source is removed** **FIXED (1da064f)** (`src/renderer/src/components/Converter/index.tsx:71-79`) *(carried over)*
- **Fix:** Fall back to `visually-lossless`. See also A-57.

**E-58 (remaining part): The converter fails when the root folder's drive is gone** **FIXED (1da064f)** (`src/main/converter.ts`) *(partly fixed: `usedFallback` exists at `:285`)*
- **Fix:** Fall back to `userData` when the root folder doesn't exist.

---

## WP-7: Library, scan, recordings and playlists (main)

**A-20 / E-19 / E-20: A failed probe on rescan wipes good metadata** **FIXED (6b1ca6d)** (`src/main/scan.ts:62-73, 147-158`) *(carried over)*
- **Fix:** Use `COALESCE(excluded.x, recordings.x)` for fps, frame_count, duration, codec and thumb_path. Use `assessment_id = COALESCE(recordings.assessment_id, excluded.assessment_id)`.

**A-60: A reused capture path keeps the old row's kind, source and thumbnail** **FIXED (6b1ca6d)** (`src/main/recordings.ts:376-382`, `src/main/ipc/library.ts:394`)
- **Problem:** `ON CONFLICT(file_path) DO UPDATE SET assessment_id` keeps the earlier row's other fields. This happens when a file was deleted outside the app but its row stayed.
- **Fix:** On conflict, also set `kind='image'`, `source='capture'`, `study_type`, `captured_at` and `thumb_path` from `excluded`, and clear `fps`, `frame_count`, `duration` and `codec`.
- **Consequence:** The capture shows a stale thumbnail and the old study type, and Undo refuses with "Only saved captures can be undone".

**A-33: Undoing a capture leaves orphaned file bookmarks** **FIXED (6b1ca6d)** (`src/main/ipc/library.ts:391-406`) *(carried over)*
- **Fix:** In the same transaction, `DELETE FROM marks WHERE kind='file' AND ref_id = ?` with `String(recordingId)`.

**A-41: The scan reports the app's own `Converted` and `_Imported` folders as skipped** **FIXED (6b1ca6d)** (`src/main/scan.ts:90-91`) *(carried over)*
- **Fix:** Exempt `images`, `converted` and `_imported`, compared case-insensitively.

**E-77: An unreadable visit folder fails the whole patient tree** **FIXED (6b1ca6d)** (`src/main/ipc/library.ts:130-132`)
- **Fix:** `try { entries = readdirSync(…) } catch { return [] }`.

**E-78: Impossible dates are accepted from folder and file names** **FIXED (6b1ca6d)** (`src/main/scan.ts:26-29`)
- **Problem:** For example `20261399` becomes 2026-13-99.
- **Fix:** Check that the month is 01–12 and that the day fits the month, and return `null` otherwise.
- **Test:** Extract the date parser into a pure module and test it.

**E-79: A NaN or Infinity resume position is stored** **FIXED (6b1ca6d)** (`src/main/ipc/settings.ts:92-96`)
- **Fix:** `if (!Number.isFinite(positionSeconds)) return`.

**E-80: "Don't add" after a compare borrow leaves the created visit or patient behind** (`src/main/diskImport.ts:273-275`)
- **Fix:** Register any visit or patient the borrow created, and release it on "Don't add".

**A-32: A bookmark to a recording that exists only in a linked folder can't be opened** **FIXED (6b1ca6d)** (`src/renderer/src/components/SidePanel/Bookmarks.tsx:32-61`) *(carried over)*
- **Fix:** In `labelFor` and `openMark`, fall back to `window.api.library.getRecording(Number(refId))`.

**A-38: `library:getPatientTree` runs N+1 queries plus a `readdirSync` per visit** **FIXED (6b1ca6d)** (`src/main/ipc/library.ts`) *(performance; carried over)*
- **Fix:** Cache `otherFiles` and refresh it on scan, and use one JOIN query. Add `library:getPatientForRecording(id)` for the projector.

**A-39: Synchronous, unbounded folder walks** **FIXED (6b1ca6d)** (`src/main/converter.ts` `listFolderMedia`, `src/main/playlists.ts` `previewFolder`) *(performance; carried over)*
- **Fix:** Walk asynchronously with `fs.promises.opendir`, add depth and count caps, and allow cancelling.

**A-19 / E-23: A playlist group can be moved into itself or one of its descendants** **FIXED (6b1ca6d)** (`src/main/playlists.ts`, `PlaylistTree.tsx`) *(carried over)*
- **Fix:** Walk up the parent chain and refuse the move. Validate the drop payload type.

**E-24: `relinkFolder` doesn't rewrite the descendants' paths** **FIXED (6b1ca6d)** (`src/main/playlists.ts:388`) *(carried over)*
- **Fix:** Rewrite the descendants' `folder_path` prefixes before rescanning.

---

## WP-8: Renderer: drawings, navigation and state

**A-61: Switching tabs drops the left side's unsaved drawings** **FIXED (7fde272)** (`src/renderer/src/state/store.ts:439-443` `setTab`, `src/renderer/src/App.tsx:143-163`) *(E-49 is not fully fixed)*
- **Problem:** `setTab` only runs `guardRightDrawings`. `<Stage>` unmounts when the tab isn't `player`, which throws away its shapes, undo stack and text editor and clears `navigationGuard` (`Stage.tsx:370`).
- **Fix:** When leaving `player`, call `get().navigationGuard?.(() => set({ tab }))` first, and return if it holds. Alternatively keep Stage mounted but hidden.

**A-62: After Ctrl+S on a video, the left side still counts the drawings as unsaved** **FIXED (7fde272)** (`src/renderer/src/components/Stage.tsx:1100-1117, 342-348`; compare `:958-959`)
- **Problem:** `savedShapeIds` comes only from `annotation`, which is null for a video. The right side calls `markSaved`, but the left side doesn't.
- **Fix:** After a successful save that isn't in place, record the saved ids and leave them out of `unsavedShapes` and `hasUnsavedDrawingsRef`.
- **Test:** Put the rule in `lib/annotationDiff.ts`.
- **Consequence:** A false "unsaved drawings" prompt. Choosing Save there writes a second, duplicate picture, and Play all stops for no reason.

**A-63: A resume position is applied to the wrong recording** **FIXED (7fde272)** (`src/renderer/src/state/store.ts:1058-1063`, `Stage.tsx:437-444`) *(adversarial + edge-case)*
- **Problem:** `resumeSeekSeconds` is set before `selectRecording`. If the navigation guard holds and the user cancels, or the recording is a picture, the value stays set, and the next video's `loadedmetadata` uses it.
- **Fix:** Store `{ recordingId, seconds }`, and seek only when it matches the loaded video. Alternatively set it in `onSelected`, for videos only.

**A-64: A fast playlist switch shows the wrong playlist's items** **FIXED (7fde272)** (`src/renderer/src/state/store.ts:773-789`) *(adversarial + edge-case)*
- **Fix:** After `await getTree(id)`, add `if (get().activePlaylistId !== id) return`. Catch the rejection and show it (callers at `Playlists/index.tsx:165` and `Lists.tsx` use `void`).
- **Consequence:** Rename, remove and move act on the wrong playlist.

**E-81: A failed annotation re-read clears the saved state** **FIXED (7fde272)** (`src/renderer/src/state/store.ts:588-597`, `ComparePanel.tsx:135-140`)
- **Problem:** When the re-read after an in-place save rejects, it sets `annotation = null`. The saved shapes then draw twice over the composite and count as unsaved.
- **Fix:** On failure, keep the previous annotation for the same recording.

**E-82: A repeated toast is dismissed early** **FIXED (7fde272)** (`src/renderer/src/state/store.ts:676-681`)
- **Problem:** When the same toast text is shown twice within its duration, the first timer dismisses the second.
- **Fix:** Use a toast sequence id, and clear only when it still matches.

**E-83: Removing the playing item during Play all resets the queue to the start** **FIXED (7fde272)** (`src/renderer/src/state/store.ts:858-867`)
- **Fix:** When there is no match, clamp to `latest.index` instead of 0.

**E-84: Undoing an on-screen capture leaves stale state** **FIXED (7fde272)** (`src/renderer/src/components/Stage.tsx:768-773`)
- **Problem:** The next item opens without its patient, or the cleared stage keeps the annotation and notes.
- **Fix:** `selectRecording(next, patientIdFor(next))`. When there is no next item, clear `selectedRecording`, `playbackPath`, `annotation`, `videoNotes` and `selectedPatientId`.

**E-85: The compare chooser drops recordings that exist only in a linked folder** **FIXED (7fde272)** (`src/renderer/src/components/CompareChooser.tsx:156-161`)
- **Fix:** Use the playlist's `Recording` objects from `getTree` instead of looking them up in the patient tree.

**E-86: An Infinite duration throws in linked compare** **FIXED (7fde272)** (`src/renderer/src/components/ComparePanel.tsx:265-272`)
- **Fix:** `if (!Number.isFinite(duration) || !Number.isFinite(mainDuration)) return`.

**E-87: Linking a picture with a video disables the right video** **FIXED (7fde272)** (`src/renderer/src/components/ComparePanel.tsx:275-281, 668-693`)
- **Fix:** Treat linking as active only when both sides are videos.
- **Test:** Add the rule to `lib/compareRules.ts`.

**E-88: Playlist actions fail silently** **FIXED (7fde272)** (`Playlists/index.tsx:111-114, 213`, `Playlists/PlaylistTree.tsx:93-95, 182, 217, 269`)
- **Problem:** Unhandled rejections and no message to the user.
- **Fix:** `.catch(err => showToast(cleanIpcError(err)))`.

**A-65: One startup failure silently stops the rest** **FIXED (7fde272)** (`src/renderer/src/App.tsx:45-55`)
- **Problem:** `loadSettings → loadPatients → loadMarks → loadPlaylists` is a single `void (async …)()` with no catch, so one rejection stops all the later loads, `openSettings` and `checkResumePrompt`.
- **Fix:** Use a try/catch per step, or `Promise.allSettled` after `loadSettings`, plus a visible error.

**E-54: The bookmark note box drops characters and rewrites the DB on every keystroke** **FIXED (7fde272)** (`src/renderer/src/components/SidePanel/Bookmarks.tsx:146`) *(carried over)*
- **Fix:** Keep a local draft and debounce `marks.update`, as VideoNotes does.

**E-55: VideoNotes loses edits on unmount and on delete** **FIXED (7fde272)** (`src/renderer/src/components/SidePanel/VideoNotes.tsx`) *(carried over)*
- **Problem:** A pending save can run twice and set state after unmount, and Undo of a delete loses the text just typed.
- **Fix:** Flush and clear the timers on unmount. In `handleRemove`, cancel the pending save and use `drafts[n.id] ?? n.note` for Undo.

**V-6: The compare chooser thumbnails have no cache-busting version** **FIXED (7fde272)** (`src/renderer/src/components/CompareChooser.tsx`) *(carried over)*
- **Fix:** Pass `thumbVersion`, or add a shared `thumbUrl(path)` helper.

---

## WP-9: Projector

**A-66: The compare mirror sends pictures through `ensurePlayable`** **FIXED (a0185cc)** (`src/renderer/src/ProjectorWindow.tsx:251-266`) *(adversarial + edge-case; E-46 is not fully fixed)*
- **Fix:** `const rec = await getRecording(id); const path = rec?.kind === 'image' ? rec.filePath : (await ensurePlayable(id)).path`, as the main pane does at `:90-91`.
- **Consequence:** The audience sees "Couldn't load this recording" for a valid picture, or a needless transcode runs.

**A-67: The projector jumps from frame to frame during playback, and freezes when fps is unknown** **FIXED (a0185cc)** (`ProjectorWindow.tsx:119-126, 203-209`, `Stage.tsx:392-395`)
- **Problem:** The projector `<video>` never plays. It only seeks to `payload.frame`, which updates on `timeupdate` (about 4 Hz) and only when fps is known.
- **Fix:** Send `playing` and the current time in seconds. Mirror play and pause, correct drift past a threshold, and seek by time.
- **Test:** Put the drift rule in a pure lib module.

**A-68: The projector toggle gets out of step and can reopen an old patient's picture** **FIXED (a0185cc)** (`Stage.tsx:1599-1635`, `src/main/ipc/projector.ts:89-95`)
- **Problem:** `projectorOpen` is local Stage state, and `projector:toggle` blindly opens or closes. After a tab switch the button state is inverted. A toggle sent before the "closed" IPC arrives reopens a projector for the previous recording.
- **Fix:** Replace the toggle with explicit `open(id)`, `close()` and `isOpen()` calls, and initialise from main on mount.

**E-89: The fallback image draws saved drawings twice** **FIXED (a0185cc)** (`ProjectorWindow.tsx:144-154`)
- **Problem:** When the base image fails, the window falls back to the annotated file and still overlays the saved shapes.
- **Fix:** While using the fallback, overlay only the unsaved shapes.

**E-90: `failedBaseSrc` is never cleared** **FIXED (a0185cc)** (`ProjectorWindow.tsx:145`)
- **Fix:** `useEffect(() => setFailedBaseSrc(null), [payload?.imageVersion, recordingId])`.

**E-91: The compare mirror pane goes blank when its base image fails** **FIXED (a0185cc)** (`ProjectorWindow.tsx:293-299`)
- **Fix:** Add an `onError` that falls back to `toFileUrl(path, imageVersion)`.

---

## WP-10: Verification gaps (tests)

Each gap names logic to extract into a pure module and the test that pins it. Until then, a regression would not fail any test.

**V-1: Schema migration and FK repair** **FIXED (091a0ac)** (`src/main/db.ts:140, 167+`) *(carried over)*
- **Test:** Make `migrate(db)` take the DB as a parameter. Seed the Phase-1 schema with rows, run the migration, then assert that the FK targets, the row counts, `source='converted'` and the cascades are all correct.

**V-2: The `library:saveAnnotatedFrame` branches** **FIXED (091a0ac)** (`src/main/ipc/library.ts`) *(carried over)*
- **Test:** Extract `planAnnotatedSave({ kind, hasAnnotation, compositedFromBase, baseWritten, newRecordingId })`, which returns `'refuse'|'overwrite'|'copy-base'|'video'` plus warnings, and test it.

**V-3: `refreshThumbnail`** **FIXED (091a0ac)** (`src/main/annotations.ts`) *(carried over)*
- **Test:** The stale cache file is deleted before the thumbnail is regenerated, and `thumb_path` is never set to NULL.

**V-4: Annotation merge and staleness guard** **FIXED (091a0ac)** (`Stage.tsx`, `store.ts`) *(carried over)*
- **Test:** Move the merge into `lib/annotationDiff.ts` as `mergeSavedShapes(saved, prev)`. Assert that early-drawn shapes survive, that ids are not duplicated, and that an erased shape is not added back.

**V-9: Inline import rules** **FIXED (091a0ac)** (`src/main/import.ts:419, 433-438, 458-466`) *(carried over and extended)*
- **Test:** Extract `mediaKeysToImport(checksums)`, `matchImportedPatient(relativePath, manifest, patients)` and `isValidShapesJson(text)` into `importShape.ts`. Assert that:
  - `annotations/*.png` is never imported as media;
  - a v3 `mediaPatients` entry wins over the folder segment;
  - a hidden-names package matches by `slug(id)`;
  - malformed shapes are rejected.

**V-14: The anonymised label, folder and id choice in export** **FIXED (091a0ac)** (`src/main/export.ts:179-189, 222, 226`) *(guards A-11 / V-11 / E-40)*
- **Test:** Move `labelFor` into `exportNaming.ts` as `createPatientLabeler(hidePatientNames)`. Assert that:
  - it returns `P01` / "Patient 01" / `P01`, then `P02`;
  - repeat calls give the same label;
  - `${slug(folderName)}/${namer.mediaFileName(rec, id)}` contains no real name or id.

**V-15: The export bookmark and note queries** **FIXED (091a0ac)** (`src/main/export.ts:278, 303, 312`) *(guards A-26 / E-36)*
- **Test:** Extract `exportMarkRows(db, recordingIds, patientIds)` and test it on sql.js, in the style of `importDedupe.ts`. An empty-note mark, an empty-note video note and a patient mark must all be returned.

**V-16: The converter stops before rename and link when a job is canceled** **FIXED (091a0ac)** (`src/main/converter.ts:338`, `finally` at `:260-266`) *(guards E-35)*
- **Test:** Give `convertJob` injected `convert`, `rename` and `link` steps, or extract a step plan. A cancel that arrives during `convert` must never call `link`, and must end as `canceled` with `outputPath` null.

**V-17: De-identify strips metadata** **FIXED (091a0ac)** (`src/main/ffmpeg.ts:257`, `src/main/converter.ts:334`) *(guards A-25)*
- **Test:** Move the convert argument building into `ffmpegExec.ts` as `convertArgs(input, output, options)`. Assert that `stripMetadata: true` adds `-map_metadata -1` before the output, and also cover the format, scale and `partContainerArgs` branches.

**V-18: The staleness guards in `loadPlayback` and `loadVideoNotes`** **FIXED (091a0ac)** (`src/renderer/src/state/store.ts:566-578, 644-653`) *(guards E-16 / E-17 / V-13)*
- **Test:** Extract `playbackSettle(...)` and `videoNotesAfterLoad(...)` into `lib/`. Assert that:
  - an older request never clears `playbackLoading`;
  - a rejection for a recording that is no longer selected sets no error;
  - a failed reload of the same recording keeps its notes, while a failed load of another recording shows `[]`.

---

## Dead and unused code

Each candidate was confirmed with a grep across `src/` at `2262c71`. Remove them in one cleanup commit, then run `npm run typecheck` and `npm test`.

**D-1: Safe to delete**

| Location | What |
|---|---|
| `src/preload/index.ts:133-134`, `src/shared/types.ts`, `src/main/ipc/annotations.ts:11` | The `annotations.update` binding, its `PreloadApi` member and the handler. This is the A-56 fix. **Keep** `updateAnnotationShapes`. |
| `src/renderer/src/state/store.ts:288, 955` | The `setCompareRecording` action, which is never called |
| `src/shared/types.ts:178` | The `ConverterSourceKind` type |
| `src/main/dicom.ts:308` | `dicomDriveLooksRemovable()` |
| `src/main/import.ts:671, 675` | `generatePackageId()` and `statSafe()`. Drop `randomUUID` too if it becomes unused. |
| `src/main/scan.ts:196` | `statOrNull()` |
| `src/renderer/src/lib/drawingShapes.tsx:26` | `isShapeExpired()` |
| Other locals from the 2026-11-30 list | Re-run `tsc --noUnusedLocals` and remove whatever TS6133 still reports. |

**D-2: Unused parameters (update the callers too):** `converter.ts` `materializeSource(…, destination)`, and `SearchEverything.tsx` `goToPatient(patientId)`.

**D-3: Exports used only inside their own file:** Drop the `export` keyword. The list in the 2026-11-30 review (`git show 2262c71:BUG-REVIEW.md`) still applies. Re-check each name with grep first. Keep `types.ts` `Assessment` and `ImportMediaCheck` exported, because they are part of the shared contract.

**D-4: Check before removing:** The DB columns `recordings.codec`, `playlist_items.linked_at`, `annotations.created_at` and `annotations.updated_at` are written but never read. Dropping them needs a migration (V-1). The recommendation is to leave them.

---

## UI alignment with the guide

Commit `4ca44ec` did UI-2 to UI-6: the header without buttons, the hover tool overlay, the info line, zoom mode with the mini-map, and the one-row play bar. These items remain:

**UI-1: Top bar: split into a title strip and a navigation row** **FIXED (532ac86)** (`components/TitleBar.tsx`, `components/TabBar.tsx`)
- **Row 1, about 28 px:** the logo, **ECM Player**, the muted tagline "· Every loop, every frame, every detail.", and the window buttons. This row is the drag region.
- **Row 2, about 46 px:** the tabs (26 px icon tiles, accent-filled when active, with a 2 px underline), then **Search everything… [Ctrl K]** straight after the Converter tab, a gap, the outlined **Import…** and **Export…** buttons, a divider, and the gear.
- Add `--navbar-height` in `styles/theme.css`. Set `no-drag` on every control.

**UI-8: Status bar** **FIXED (532ac86)** (`App.tsx:179-180`)
- On the left, show the *selected recording's* folder, masked (this also covers A-55), falling back to the root folder.
- Drop "ecm-player.sqlite connected", or move it to a tooltip.
- Change the player hint to `Space play · ←/→ frame · C capture · Ctrl+D compare · Ctrl+K search · ? shortcuts`.

**UI-9: Check after UI work** (includes the leftover checks from UI-4 and UI-7)
- Run `npm run typecheck`, `npm test` and `npm run dev`. Compare the app with guide Pictures 1, 7, 9, 10 and 12, in both file-list layouts and with Compare open. Per guide §7, the magnifier, sun and Draw act on the active side.
- Check that the brightness and contrast popover sits above the sun button, with icon rows, percentages and "↺ Reset" (Picture 9).
- Check the draw toolbar details (Picture 12):
  - flyout pills;
  - the ▸ markers;
  - an accent fill on the active tool;
  - a green save button;
  - the ▴ shrink control at the bottom.
- The projector must not show the overlay.
- Check forced-colors mode, and that the first-run tips still find their anchors.

---

## Fixed ledger (removed from this file)

Use this to recognise old findings in a later review. Full wording is in git history (`git log -p BUG-REVIEW.md`).

| Commit | IDs |
|---|---|
| before `a7a7cd4` | A-8, E-10, A-10, E-11, A-17, A-18, A-23, E-21, V-5, E-28 |
| `8a1a32c` | A-1, A-2, A-45, E-25, E-41, E-42, V-10 |
| `0612864` | A-3, E-1, V-7, E-2, E-3, A-5, E-22, E-4, A-34, E-31 |
| `99df64d` | A-11 (names part), V-11, E-40, A-25, E-51, A-36 |
| `bc8ffe0` | A-26, E-36, A-42, E-39, E-38, E-37, E-32 |
| `b2465a0` | A-24, E-34, E-35 |
| `3fc8b45` | A-6, E-5, E-6, E-7, A-37, E-59 |
| `1cbdacc` | A-7, E-8, E-9 |
| `7c843ab` | A-27, A-30, E-45, E-15, E-46 (main pane only; see A-66), A-31, E-47, E-48, E-49 (right side only; see A-61), E-50, E-52 |
| `0e47046` | Compare same-picture overwrite (rest of A-31 / E-48) |
| `fb4d5c1` | E-16, E-17, V-13 (code fixed; the test gap is V-18) |
| `ba5041b`, `8851648`, `fa03f29` | A-14, E-30, V-8, E-44 |
| `9bfa796` | E-53 |
| found fixed at `2262c71` | A-35 (memoised mask patterns) |
| `4ca44ec` | UI-2, UI-3, UI-5, UI-6 |
