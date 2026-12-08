# ECM Player: whole-codebase review, fixes to make later

- **Date:** 2026-12-07
- **Reviewed at:** `81c7c8b` on `feature/mockup-ui-refresh-batch-1`
- **Scope:** every non-test file under `src/`, 27,290 lines, read as four groups:
  1. main-process core
  2. IPC handlers, preload and shared code
  3. renderer core (Stage, state, lib, projector)
  4. other renderer components
- **Method:** BMAD code review with no spec. Three reviewers (Blind Hunter, Edge Case Hunter, Verification Gap) read each of the four groups, 12 runs in total, and every finding was then checked against the code. No reviewer failed.
- **Prior ledger:** `BUG-REVIEW.md` is not in the repository at this commit, so these findings could not be checked against it. Before fixing an item, search for it in that ledger if you have a copy.

**IDs and conventions.** Items are numbered `CR-N` so they don't collide with the `A-/E-/V-/UI-/D-` IDs. Line numbers are as of `81c7c8b`, so check them again before editing. Each item gives:

- **Severity:**
  - **High:** a user will hit it, or patient data is at risk.
  - **Med:** a real defect that can be worked around.
  - **Low:** minor.
- **Check:**
  - ✔ means triage read the cited code and confirmed the defect.
  - ◐ means the reviewer's evidence is credible but triage did not re-open the code; confirm it before fixing.

After fixing an item, change its checkbox to `[x]` and add `**FIXED (<sha>)**`.

---

## Summary

| Area | High | Med | Low | Total |
|---|---|---|---|---|
| Security & patient privacy | 2 | 6 | 3 | 11 |
| Bugs | 4 | 18 | 13 | 35 |
| Performance | 1 | 5 | 1 | 7 |
| Accessibility | 0 | 3 | 2 | 5 |
| Test gaps (regression guards) | — | — | — | 9 |
| Deferred (needs a decision or a bigger change) | | | | 6 |
| Rejected after checking | | | | 13 |

**Suggested order:**

1. WP-A (privacy leaks)
2. WP-B (high-severity bugs)
3. WP-C (performance)
4. Everything else, in any order

---

## WP-A: Security and patient privacy

AGENTS.md says patient names shown on screen or leaving the app must go through `src/shared/patientMask.ts` when Hide patient names is on. Several screens don't do this.

- [x] **CR-1 · High · ✔ Ctrl+K "Search everything" shows real file and playlist names, and finds a patient by real name, while names are hidden.** **FIXED (e599fa9)**
  - **Where:** `src/renderer/src/components/SearchEverything.tsx`:
    - lines 136 and 169 set `title: f.recording.fileName` and `title: p.name` without masking;
    - matching at lines 113 and 116 runs on the raw values.
  - The "Recently opened" list in the same file uses `<Masked>` (line 273), so the two parts of one dialog disagree.
  - **Fix:**
    - Build the result titles with `maskForDisplay(...)`.
    - When names are hidden, match against the masked text, as `CompareChooser` does by passing `mask` to `filterCandidates`.
  - Found by: Blind Hunter, Edge Case Hunter and Verification Gap (renderer components).

- [x] **CR-2 · High · ✔ Converter queue rows show the source label unmasked.** **FIXED (e599fa9)**
  - **Where:** `src/renderer/src/components/Converter/index.tsx:518` renders `{job.sourceLabel}`. The source list beside it (`:280`) and the output path (`:564`) are masked.
  - **Fix:** `{mask(job.sourceLabel)}`.

- [x] **CR-3 · Med · ✔ The Export dialog shows unmasked paths and names.** **FIXED (e599fa9)**
  - **Where:** `src/renderer/src/components/Playlists/ExportModal.tsx`:
    - `:258` renders `{result.destinationPath}`;
    - `:431` renders `{o.name}.json` in the package preview;
    - the destination path display is unmasked too.
  - **Fix:** wrap each of these in `mask()` or `<Masked>`.

- [x] **CR-4 · Med · ✔ The Import dialog shows the package folder, bad-file paths and patient IDs unmasked.** **FIXED (e599fa9)**
  - **Where:** `src/renderer/src/components/Import/index.tsx`:
    - `:193` renders `{folder}`;
    - `:218` renders `{f.relativePath}`;
    - `:276` renders `{c.importedId}`.

    `copyTo` (`:240`) is already masked.
  - **Fix:** apply `mask()` to each.

- [x] **CR-5 · Med · ✔ Settings shows the recent export and import folders unmasked.** **FIXED (e599fa9)**
  - **Where:** `src/renderer/src/components/SettingsModal.tsx:416,424-432,458,466-474` (the text, the `title` and the chip labels). `rootFolder` (`:207`) and the imported packages (`:490`) are masked.
  - **Fix:** apply `mask()` to each.
  - While there: for a drive root such as `D:\`, the chip label `split(...).pop()` comes out empty. Use `|| f`.

- [x] **CR-6 · Med · ✔ The projector gets the whole patient tree.** **FIXED (e599fa9)**
  - **Where:** `src/preload/projector.ts:17` exposes `library:getPatientTree`, which returns every patient's name, folder paths and files. The projector only needs the one recording it shows, and its masked patient label.
  - **Fix:** add a narrow call, for example `projector:headerFor(recordingId)` returning the already-masked patient label and file name, and remove `getPatientTree` from the projector preload.
  - Related: no handler checks that `getRecording`, `settings:get` or `playback:preview` come from the main window or the projector. Consider checking the sender.

- [x] **CR-7 · Med · ◐ The projector preload is not type-checked against what `ProjectorWindow.tsx` calls.** **FIXED (e599fa9)**
  - **Where:** `src/preload/projector.ts` builds an untyped object, while the projector page reads `window.api` as the full `PreloadApi`. AGENTS.md notes that typecheck won't catch a call the projector preload is missing.
  - **Fix:**
    - Declare `ProjectorApi = Pick<PreloadApi, …>` in `src/shared/types.ts`.
    - Add `satisfies ProjectorApi` in the preload.
    - Type the projector page's `window.api` as `ProjectorApi`.

- [x] **CR-8 · Med · ✔ There is no Content-Security-Policy and no permission-request handler.** **FIXED (e599fa9)**
  - **Where:** `src/renderer/index.html:6` still has the "TODO: add a strict production CSP". `src/main` has no `session.setPermissionRequestHandler`, so camera and microphone requests are not denied by default.
  - The windows already use `sandbox: true`, a will-navigate guard and `setWindowOpenHandler` deny, so this is defence in depth for windows that show patient data.
  - **Fix:**
    - Add the CSP in the packaged build only, through `session.defaultSession.webRequest.onHeadersReceived` (dev HMR needs `unsafe-eval`).
    - Add `setPermissionRequestHandler((_, __, cb) => cb(false))`.
  - **Correction:** the packaged build already had a CSP, added by `electron.vite.config.ts` (A-16), so only the stale TODO was removed and no second policy was added. The permission handler allows `fullscreen` (the Stage's F key) and refuses everything else.

- [x] **CR-9 · Low · ✔ One-word patient names of 1–2 letters are never masked, and the module comment disagrees with the code.** **FIXED (e599fa9)**
  - **Where:** `src/shared/patientMask.ts:49`.
    - The code matches a one-word name of 3 or more letters.
    - The header comment (lines 8–14) says 4 or more.
    - A name such as "Li" gets no pattern at all, so it shows on screen and on the projector outside the conventional `id_code_NAME` form.
  - **Fix:** decide the rule, for example any one-word name as a whole word. Then update the comment and `patientMask.test.ts`.

- [x] **CR-10 · Low · ✔ `exportMasker` replaces a whole multi-folder path with "Patient" when case-folding changes the text length.** **FIXED (e599fa9)**
  - **Where:** `src/shared/patientMask.ts:156` calls `maskSegment(out, compiled)` on the joined path. When `!offsetsAlign` (`:180`), it returns just the label for the whole string. This hides too much rather than leaking, but it destroys the export path text.
  - **Fix:** call `maskSegment` on each segment inside the `split(/([\\/])/).map(...)`, as `maskText` does.

- [x] **CR-11 · Low · ◐ DICOM error messages can carry patient names into the UI.** **FIXED (e599fa9)**
  - **Where:** `src/main/dicom.ts` `readDicomDir`: its error texts include `rootPath` and the series description. These reach the Converter job message without passing through `patientMask`.
  - **Fix:** report counts and generic text only, as `restoreSeries` already does, or mask the text in the renderer.

### Patient data inside exported files (see Deferred, D-1)
De-identify and Hide patient names change file and folder names, not the media's embedded metadata.

---

## WP-B: Bugs

### High

- [x] **CR-12 · High · ✔ You can't type "?" in any text field.** **FIXED (e599fa9)**
  - **Where:** `src/renderer/src/App.tsx:123`. The `?` / Ctrl+H shortcut runs, calls `preventDefault()` and opens Settings › Shortcuts *before* the `isTypingTarget` check at `:154`. Typing "?" in a video note, bookmark note, search box or drawing label is swallowed and opens Settings instead.
  - **Fix:** return early for `e.key === '?'` when `isTypingTarget(e.target)`. Ctrl+H can keep working everywhere.

- [x] **CR-13 · High · ✔ "Copy the disc to this PC first" doesn't use the copy.** **FIXED (e599fa9)**
  - **Where:** `src/renderer/src/components/Converter/DicomPickerModal.tsx:51-72`. The modal copies the disc and re-reads the copy's DICOMDIR, but only to count missing series. It then calls `onAdd(toSourceItems(series, …))` with the **original** disc series, so the conversion still reads the slow or scratched disc (guide §17).
  - **Fix:** build the items from `reread.series` when a copy was made.
  - Related (Low): the header ✕ (`:80`) is not disabled while `copying`, so the modal can close mid-copy and `onAdd` still fires afterwards.

- [x] **CR-14 · High · ✔ The Converter's "Lossless archive (DICOM JPEG-LS)" format always fails.** **FIXED (e599fa9)**
  - **Where:**
    - `src/main/converter.ts:147-151`: `outputExtensionFor` returns `.mp4`;
    - `src/main/cacheWrite.ts:236-239`: `partContainerArgs` forces `-f mp4`;
    - `src/main/ffmpegExec.ts:101-102`: the run uses `-c:v jpegls`.

    The MP4 muxer can't hold JPEG-LS, so every job of this format fails.
  - On top of that, `src/main/ffmpeg.ts:190` reports JPEG-LS as supported when only `libopenjpeg` is present. That is a JPEG 2000 encoder, not JPEG-LS.
  - **Fix:**
    - Check for `jpegls` only.
    - Give the format a container that can hold the stream: `.mkv` (`-f matroska`), or a real DICOM writer.
    - Or hide the format until it's supported.
  - **Correction:** none of the above was done as written. The format is now `lossless-mkv`, "Lossless archive (MKV)": FFV1 for uncompressed series, the series' own JPEG frames copied for JPEG ones. It is not a DICOM file. A saved `dicom-jpegls` batch runs as `lossless-mkv`.
  - Found while fixing: the 10/12-bit scaling filter (`lutyuv` on `gray16le`) turned uncompressed frames white, in the H.264 DICOM path too. `dicomPixels.ts` now uses `geq`.

- [x] **CR-15 · High · ✔ The Bookmarks panel requests a missing recording over and over without end.** **FIXED (e599fa9)**
  - **Where:** `src/renderer/src/components/SidePanel/Bookmarks.tsx:67-88`. A file bookmark whose recording `getRecording` can't find (null or rejected) stays "missing". `setExtraRecordings` still returns a new object, the effect depends on `extraRecordings`, so it runs again and calls `getRecording` again, without end.
  - **Fix:** keep a set of ids already looked up (or store a `null` tombstone) and return `prev` when nothing was added.

### Medium

- [x] **CR-16 · Med · ✔ Hovering a Ctrl+K result always highlights the last row.** **FIXED (05808db)**
  - **Where:** `src/renderer/src/components/SearchEverything.tsx:230,303-306`. `onMouseEnter={() => setActiveIndex(flatIndex)}` captures the render-scope `let flatIndex`, whose value is the last index by the time the handler runs. Hover, then Enter, opens the wrong result.
  - **Fix:** `const idx = ++flatIndex` and use `idx` in the closure.

- [x] **CR-17 · Med · ✔ The side-panel Lists tab adds videos to the playlist root, not the chosen group.** **FIXED (05808db)**
  - **Where:** `src/renderer/src/components/SidePanel/Lists.tsx:174,218`. `onAddVideos={() => …}` drops the `groupId`, and the modal opens with `parentGroupId={null}`. The Playlists tab handles this correctly.
  - **Fix:** store the target group in state and pass it to `AddVideosModal`.

- [x] **CR-18 · Med · ✔ A one-level-too-deep folder ends the whole folder walk.** **FIXED (05808db)**
  - **Where:** `src/main/folderWalk.ts:48-51`. At `depth >= maxDepth` (12) it sets `truncated = true` and `return`s. Every caller up the recursion checks `truncated` and stops too, so all sibling files not yet visited are dropped from the scan or preview.
  - **Fix:** mark the result truncated and `continue` (skip that folder). Keep the hard stop only for `maxFiles`. Update `folderWalk.test.ts`.

- [x] **CR-19 · Med · ✔ An `.mp4` or `.webm` file is treated as playable whatever its codec.** **FIXED (05808db)**
  - **Where:** `src/main/ffmpeg.ts:128-130`. MP4s holding HEVC (on machines without the decoder), MPEG-4 Part 2 or MJPEG, which imaging equipment often produces, play as a black screen instead of being transcoded.
  - **Fix:** use `probe()`'s codec to decide whether to transcode, not the file extension.

- [x] **CR-20 · Med · ✔ The projector's compare (right) side never plays during linked playback; it only seeks.** **FIXED (05808db)**
  - **Where:** `src/renderer/src/ProjectorWindow.tsx` `CompareMirror` (around `:286-291`). It sets `currentTime` whenever the time drifts, and the `compare` payload (`src/shared/types.ts:540`) has no `playing` flag. The audience sees a stream of seeks. The main side was fixed for this (A-67, `planMirror`).
  - **Fix:** add `playing` to the compare payload and drive the right `<video>` with `planMirror`.
  - Related (Low): in the E-91 base-image fallback, `CompareMirror` overlays every shape on the annotated file, so saved shapes are drawn twice. The payload needs `burnedShapeIds` as on the main side (E-89).

- [x] **CR-21 · Med · ✔ Import can show the previous package's check results under a newly picked folder.** **FIXED (05808db)**
  - **Where:** `src/renderer/src/components/Import/index.tsx:74-87`.
    - Browse… is not disabled during a running check.
    - Picking a new folder clears the result, but the effect's `!busy` guard skips the new check.
    - The old result then lands under the new path, and Continue imports a package that was never checked (the E-69 class of bug).
    - Picking the same folder again after a failure does nothing, because the effect depends only on `[folder]`.
  - **Fix:**
    - Disable Browse while busy.
    - Tag each `runVerify` with its path and ignore any result whose path isn't the current folder.
    - Re-run the check when the same folder is picked again.

- [x] **CR-22 · Med · ✔ Import copies annotation base images straight to their final name.** **FIXED (05808db)**
  - **Where:** `src/main/import.ts:455` uses `copyFileSync(source, base)`. This breaks the AGENTS.md temp-then-rename rule: a crash leaves a truncated base that a retried import would link to.
  - **Fix:** use `copyViaPart(source, base, manifest.checksums[a.basePath])`.

- [x] **CR-23 · Med · ◐ Annotation base files are written in place in the save handlers.** **FIXED (05808db)**
  - **Where:** `src/main/ipc/library.ts`:
    - `saveAnnotatedFrame` (video path) uses a bare `writeFile(basePath, …)` (around `:843-851`);
    - `saveNewAnnotatedPicture` uses `copyFile(baseSource, basePath)`.

    A full disk or a crash leaves a truncated or orphan base in userData.
  - **Fix:** use `writeFileViaTemp` / `copyViaPart`, and unlink the base on failure.

- [x] **CR-24 · Med · ◐ `saveNewAnnotatedPicture` reports failure after the picture is saved.** **FIXED (05808db)**
  - **Where:** `src/main/ipc/library.ts:~623`. `newAnnotationBasePath()` runs outside the inner `try`. If it throws, the picture and its library row exist, the user is told the save failed, and the `savedElsewhere` entry stays in the set for good.
  - **Fix:** move it inside the `try` that returns `result(outPath, ['not-re-editable'])`.

- [x] **CR-25 · Med · ◐ Two captures at once can fail on the fallback-folder `mkdir`.** **FIXED (05808db)**
  - **Where:** `src/main/ipc/library.ts:~427-430`. When both captures find the fallback folder missing, the second `mkdir` throws `EEXIST`. `EEXIST` is not in `UNWRITABLE_CODES`, so that capture fails outright.
  - **Fix:** use `mkdir(dir, { recursive: true })`, or ignore `EEXIST`.

- [x] **CR-26 · Med · ◐ Video notes accept a NaN, negative or fractional frame on add.** **FIXED (05808db)**
  - **Where:** `src/main/ipc/videoNotes.ts:26-33`. `setFrame` validates the frame; `add` does not, so a bad note sorts wrongly or can't be reached.
  - **Fix:** apply the same `Number.isFinite` check, round and clamp to ≥ 0.

- [x] **CR-27 · Med · ◐ A stored empty or garbage numeric setting reads back as 0 or NaN.** **FIXED (05808db)**
  - **Where:** `src/main/ipc/settings.ts:32-35`. `Number(getSetting(k) ?? '5')` only falls back on `null`. An empty string gives `0` (playback speed 0) and text gives `NaN`. `writeSettings` also stores `NaN`/`Infinity` and `null` (as the string `'null'`) without checking.
  - **Fix:**
    - On read, add a `num(k, default)` helper that falls back when the value is not finite or is empty.
    - On write, reject non-finite numbers and check enum values.

- [x] **CR-28 · Med · ◐ Raw IPC error text reaches users.** **FIXED (05808db)**
  - **Where:** `(err as Error).message` is used instead of `cleanIpcError` in:
    - `store.ts`: `deletePlaylistWithUndo`, `restorePlaylistFromSnapshot` and `rescan`;
    - `restorePlaylist.ts`;
    - about ten `Stage.tsx` toasts;
    - `Import/index.tsx:95`, ExportModal, RelinkDialog and StudyTypeMenu.

    Users see "Error invoking remote method 'library:…': Error: …".
  - **Fix:** use `cleanIpcError(err)` everywhere.

- [x] **CR-29 · Med · ◐ Many IPC calls have no `.catch`, so a failure is silent or an unhandled rejection.** **FIXED (05808db)**
  - **Converter:** `listEncoders().then(setEncoders)`, `pickDestination` (`:160`), `discardInterrupted`, and the Pause/Cancel/Clear buttons.
  - **ExportModal:** `export.estimate().then(setOptions)`. If it fails, the list stays empty forever with no message. `selectDestination` has no catch either.
  - **RelinkDialog:** `findRelinkCandidates`. It also doesn't clear the previous target's candidates.
  - **SettingsModal:** every `void updateSettings(...)` and `pickFolder`.
  - **Bookmarks:** the `updateMark` save. If `removeMark` fails, "Bookmark deleted" and Undo are still shown, and Undo then adds a duplicate.
  - **Lists:** `handleCreate`.
  - **Playlists and Lists:** `playlists.selectFolder` and `NewFromFolderDialog`.
  - **App.tsx (P key):** `addCurrentRecordingToActivePlaylist`.
  - **Stage (B key):** `addVideoNote`.
  - **store:** `clearNewBadges` and `setResume`.
  - **Fix:** wrap each in `reportFailure(...)` or catch with `showToast(cleanIpcError(err))`.

- [x] **CR-30 · Med · ◐ Ctrl+click to Compare can mix two patients.** **FIXED (05808db)**
  - **Where:** `src/renderer/src/components/FileListPanel.tsx:~326-343`. `multiSelect` is not cleared when the selected patient changes, so Compare opens patient A's recording with patient B's id.
  - **Fix:** `useEffect(() => setMultiSelect([]), [selectedPatientId])`.

- [x] **CR-31 · Med · ◐ Context-menu Rename can rename the previously open playlist.** **FIXED (05808db)**
  - **Where:** `src/renderer/src/components/Playlists/index.tsx:~357-362`. The handler starts `selectPlaylist` without waiting for it and opens the title editor straight away. The blur handler then renames `playlistDetail.id`, which may still be the old playlist. The title input also has no Escape-to-cancel (`:222`).
  - **Fix:** wait for `selectPlaylist(id)` before opening the editor, or store the target id and rename that id. Add Escape handling.

- [x] **CR-32 · Med · ◐ Convert or Resume can queue the same batch twice on a double-click.** **FIXED (05808db)**
  - **Where:** `src/renderer/src/components/Converter/index.tsx:165-200`. Nothing blocks a second click before the first progress event marks the batch as running. The same thing can happen with `CompareKeepDialog` Add (`:37-43`).
  - **Fix:** add a `startingRef` or `busy` guard, and disable the button while it's set.

- [x] **CR-33 · Med · ◐ The Stage's Play all picture timer and auto-advance ignore `switchBlocked`.** **FIXED (05808db)**
  - **Where:**
    - `src/renderer/src/components/Stage.tsx:~2905-2924`: the picture timer calls `playQueueNext()` without checking `switchBlocked`, so the file can change mid-stroke or behind an open dialog.
    - `:~1185-1197`: auto-advance calls `setAutoChain(null)` *before* the blocked check, so one blocked tick ends the chain for good.
  - **Fix:** check `switchBlocked` first and retry once the switch is no longer blocked.

### Low

- [x] **CR-34 · Low · ✔ Resuming an interrupted H.265 batch loads quality+4 into the slider, so the next Convert adds 4 again.** **FIXED (05808db)**
  - **Where:** `src/renderer/src/components/Converter/index.tsx:168` adds 4; `:184` restores the stored value as-is.
  - **Fix:** subtract 4 on restore when `format === 'h265' && preset !== 'custom'`.

- [x] **CR-35 · Low · ✔ Converter output names: the extension is removed from the first place it appears, not from the end, and a DICOM series description loses text.** **FIXED (05808db)**
  - **Where:** `src/main/converterName.ts:11` uses `label.replace(extname(label), '')`. `a.mp4_clip.mp4` becomes `a_clip.mp4`, and a DICOM label `"LV 2.5"` loses `.5`.
  - **Fix:** strip the extension from the end, and only for file sources.

- [x] **CR-36 · Low · ✔ The E-72 rename loop can take another running job's reserved name.** **FIXED (05808db)**
  - **Where:** `src/main/converter.ts:337` checks only `existsSync`, not `outputsInUse`. If the other job is then cancelled, its cleanup deletes this job's output.
  - **Fix:** also loop while `outputsInUse.has(outputPath.toLowerCase())`.

- [x] **CR-37 · Low · ✔ A restored Converter job left as `running` after a crash shows as running.** **FIXED (05808db)**
  - **Where:** `src/main/converterStop.ts:22-27`. `normaliseRestoredJob` handles only `paused`.
  - **Fix:** map `running` to `queued` with progress 0.

- [x] **CR-38 · Low · ✔ A damaged `.tmp` database file is deleted instead of set aside.** **FIXED (05808db)**
  - **Where:** `src/main/dbFile.ts:151-155`. This goes against the file's own rule: "damaged files are renamed aside, never deleted".
  - **Fix:** `setAside(tmp, path)` when `pending.state === 'bad'`.

- [x] **CR-39 · Low · ✔ Durations round up to `1:60`.** **FIXED (05808db)**
  - **Where:** `Playlists/PlaylistTree.tsx:9-14` and `Playlists/index.tsx:13-17`: 119.6 s shows as `1:60`. The same happens in `ResumeDialog.tsx:5-9` and `SidePanel/VideoNotes.tsx:6-12` (`00:60.00`).
  - **Fix:** round the total first, then split into minutes and seconds. Use one shared, tested formatter, since this function is duplicated 3–4 times.

- [x] **CR-40 · Low · ✔ Patient-ID search is case-sensitive.** **FIXED (05808db)**
  - **Where:** `SearchEverything.tsx:112` and `SidePanel/Search.tsx:61` lowercase the query but compare it with `p.id.includes(q)`.
  - **Fix:** `p.id.toLowerCase().includes(q)`.

- [x] **CR-41 · Low · ✔ Export, New-from-folder and Settings dialogs close when a text selection is dragged out of the panel.** **FIXED (05808db)**
  - **Where:** the backdrop's `onClick` (`ExportModal.tsx:224`, `NewFromFolderDialog.tsx:~154`, `SettingsModal.tsx:~142`) fires when a press starts inside the panel and ends on the backdrop. The Export dialog loses all its choices.
  - **Fix:** use `useModalDialog`'s `backdropProps`, which checks that the press started on the backdrop, as the other dialogs do.

- [x] **CR-42 · Low · ◐ Problems in drawing.** **FIXED (05808db)**
  - A click with no movement, or a zero-size line, rectangle or circle, commits an invisible shape. It counts as unsaved and triggers the leave prompt (`Stage.tsx:~2123-2147`, `useSideDrawing.ts`).
  - Dragging a text label back to where it started pushes an undo step that does nothing and clears redo (`Stage.tsx:~2080-2092`).
  - The text-label click area doesn't match the drawn box (`drawingShapes.tsx` `hitTestShape`).
  - **Fix:** drop zero-size shapes on release, and skip the undo step when nothing moved. Add one shared `textBox(shape)` helper for the hit test, the SVG and the canvas.

- [x] **CR-43 · Low · ◐ Ctrl+S with nothing drawn writes an empty "annotated" copy.** **FIXED (05808db)**
  - **Where:** left side, `Stage.tsx:~1806-1849`. The right side already guards this.
  - **Fix:** show "Nothing drawn yet." and return.

- [x] **CR-44 · Low · ◐ Brightness and contrast change drawings on the Stage and projector main side but not in the compare mirror or the saved PNG.** **FIXED (05808db)**
  - **Fix:** put the CSS `filter` on the media element in every view.

- [x] **CR-45 · Low · ◐ Undoing a capture that is shown in the compare pane leaves the pane pointing at a deleted file.** **FIXED (05808db)**
  - **Where:** `Stage.tsx:~1571-1589`.
  - **Fix:** close the compare side, or clear it, when its recording is deleted.

- [x] **CR-46 · Low · ◐ The projector doesn't validate its query string.** **FIXED (05808db)**
  - **Where:** `src/renderer/src/main.tsx`. A missing or invalid `recordingId` becomes `0` or `NaN`, which is then sent to `getRecording` and `preview`.
  - **Fix:** if it isn't an integer, show black.

---

## WP-C: Performance

- [x] **CR-47 · High · ✔ Library rescan runs ffprobe on every file, even ones that haven't changed.** **FIXED (071dc1f)**
  - **Where:** `src/main/scan.ts:~107` calls `probeAndThumbnail` for every file on every rescan (only the thumbnail is cached). A large library rescans in minutes. `syncFolderChildren` already skips known files.
  - **Fix:** before probing, look up the existing row and skip the probe when the file's size and mtime are unchanged. This needs size and mtime stored, or a probe cache keyed like `cacheKey`.
  - Also: `scan.ts`, `findPatientFolders`, `syncFolderChildren`, `findDicomDir` and `findRelinkCandidates` still use sync `readdirSync`, which freezes the main process on a slow or network drive. A-39 fixed the same thing in `folderWalk`.

- [x] **CR-48 · Med · ✔ Startup waits up to 15 s on thumbnail repair before showing a window.** **FIXED (071dc1f)**
  - **Where:** `src/main/index.ts:237`. The comment says "never delays the window", but `createWindow()` runs after a race with a 15 s timer.
  - **Fix:** create the window first, then repair in the background and send a "thumbnails updated" event so the renderer refreshes.

- [x] **CR-49 · Med · ✔ Lookup columns and foreign keys have no indexes.** **FIXED (071dc1f)**
  - **Where:** `src/main/dbSchema.ts` has only the `UNIQUE` constraints. These columns have no index:
    - `recordings.assessment_id`
    - `assessments.patient_id`
    - `video_notes.recording_id`
    - `playlist_items(playlist_id, parent_group_id)`
    - `playlist_items.recording_id`
    - `marks(kind, ref_id)`

    Cascading deletes and the many per-row `WHERE recording_id = ?` lookups scan whole tables.
  - Also, on Windows `getRecordingByPath` (`recordings.ts:49`) uses `COLLATE NOCASE`, which can't use the BINARY `UNIQUE(file_path)` index. It runs once per file in preview, sync and import.
  - **Fix:**
    - `CREATE INDEX IF NOT EXISTS …` for each column above.
    - A `file_path COLLATE NOCASE` index, or a stored `path_key` column. This also fixes CR-50.

- [x] **CR-50 · Med · ◐ The same file can be stored twice under paths that differ only in letter case.** **FIXED (071dc1f)**
  - **Where:** `scan.ts` `ON CONFLICT(file_path)` is case-sensitive while lookups ignore case. A file first added through a linked folder with different case then gets a second row (Windows).
  - **Fix:** see CR-49 (`path_key`).

- [x] **CR-51 · Med · ◐ `library:getPatientTree` blocks the main process.** **FIXED (071dc1f)**
  - **Where:** `src/main/ipc/library.ts`. Every rebuild calls `statSync` (and on a cache miss `readdirSync`) for every visit folder, freezing the UI and projector on large or network roots.
  - **Fix:** use async `fs/promises` with a concurrency limit, or load each visit's other files only when needed.

- [x] **CR-52 · Med · ◐ Restoring a playlist after Undo is slow and noisy.** **FIXED (071dc1f)**
  - **Where:** `store.ts` `restorePlaylistFromSnapshot`. Each item calls `addRecordingToPlaylist` or `addGroup`, and each of those reloads the tree and playlists: about two full IPC round trips per item. Each linked folder also shows its own toast. The failure reasons are collected but only a count is shown.
  - **Fix:** add a restore mode that skips the per-item refresh and toast, refresh once at the end, and list the failures.

- [x] **CR-53 · Low · ◐ A hung ffmpeg holds a Converter slot until the user cancels.** **FIXED (071dc1f)**
  - **Where:** `src/main/ffmpegExec.ts` `execOptions('encode')` has `timeout: 0`. Job progress is fixed at 5 → 40 → 100, so a stuck job looks the same as a slow one.
  - **Fix:** use `-progress pipe:1` for real progress, plus a timeout that fires when no progress arrives.
  - Also: the DICOM JPEG branch in `decodeSeriesToMp4` never checks `signal?.aborted`, so Pause/Cancel waits until every frame is extracted. The uncompressed branch also ignores a short `writeSync`.

---

## WP-D: Accessibility

- [x] **CR-54 · Med · ✔ The study-type context menu doesn't work from the keyboard.** **FIXED (1ad4d49)**
  - **Where:** `FileListPanel.tsx:174`. The menu searches for `[role="menuitem"]`, but the items are `role="menuitemradio"` (`:240`), so focus, the arrow keys and Tab cycling find nothing.
  - **Fix:** query `[role^="menuitem"]`.

- [x] **CR-55 · Med · ◐ Many `role="button"` rows can't be activated with Enter or Space.** **FIXED (1ad4d49)**
  - **Where:** these rows have `tabIndex={0}` but no key handler:
    - file tiles and cards (`FileListPanel.tsx:~478`);
    - recording rows (`PlaylistTree.tsx:~120`);
    - playlist rows (`Playlists/index.tsx:~170`, `SidePanel/Lists.tsx:~115`);
    - patient, visit and recording rows (`SidePanel/Search.tsx:141,169,187`).
  - **Fix:** move `activateOnKey` from `SearchEverything.tsx` into `lib/` and use it on all of these.

- [x] **CR-56 · Med · ◐ `isTypingTarget` blocks shortcuts after clicking a checkbox or slider, and lets arrow keys through on a `<select>`.** **FIXED (1ad4d49)**
  - **Where:** `src/renderer/src/lib/isTypingTarget.ts`. It counts every `INPUT` as typing, so Space, P and the arrow keys do nothing after clicking a checkbox, radio or range input. It leaves out `SELECT`.
  - **Fix:** treat only text-like input types as typing, add `SELECT`, and add a test.

- [x] **CR-57 · Low · ◐ The plain toast is not announced to screen readers.** **FIXED (1ad4d49)**
  - **Where:** only the Undo toast has `role="status"` / `aria-live`, so error toasts are not announced.

- [x] **CR-58 · Low · ◐ Progress bars and icon-only buttons lack ARIA.** **FIXED (1ad4d49)**
  - **Progress bars:** the Converter, Import and Export bars have no `role="progressbar"` or `aria-valuenow`.
  - **Icon-only buttons with only a `title`:** PlayAllBanner, PlaylistTree ↑/↓/✕, the Lists actions, and the Bookmarks ✕.
    - The group expand toggle also lacks `aria-expanded`.
    - The TitleBar maximize button never switches to "Restore".
  - **Compare chooser:** `aria-activedescendant` sits on a listbox that never takes focus. Use the combobox pattern on the input instead.

---

## WP-E: Test gaps (regression guards)

These are rules that matter for safety or data and are not tested. Per AGENTS.md, move each rule into a pure module and test it there.

- [x] **CR-59: DICOMDIR path-traversal guard (V-12).** `resolveReferencedFile` in `src/main/dicom.ts:74-101` is only ever replaced by a stub in tests. **FIXED (e872407)**
  - **Fix:** move it into an Electron-free module beside `dicomHeader.ts`, then test `..\..\outside`, an absolute reference and the case-insensitive fallback.
- [x] **CR-60: Import symlink/junction escape guard (E-67).** `packageFile` (`src/main/import.ts:134-147`) has no test. **FIXED (e872407)**
  - **Fix:** move it into `packagePaths.ts` and test it with a real `symlinkSync`, using `'junction'` for directories on Windows.
- [x] **CR-61: Export safety rule (3 or more named patients).** It is written out twice, in `ExportModal.tsx:164` and `export.ts:114`, and no test covers either copy. **FIXED (e872407)**
  - **Fix:** extract `exportNeedsSafety(hide, count, confirmed)` into `src/shared/` and test 2 and 3 patients, plus each override.
- [x] **CR-62: Projector header masking decision.** The `hideNames = payload?.hidePatientNames ?? hideNamesAtOpen` logic (`ProjectorWindow.tsx:138-140`) has no test. **FIXED (e872407)**
  - **Fix:** extract `projectorHeader(...)` into `lib/projectorMirror.ts` and test it. Fixing CR-6 covers this.
- [x] **CR-63: Converter `isOutput` guard.** The guard on `openOutput` and `showOutputInFolder` (`ipc/converter.ts:155`) is what stops a request from opening an arbitrary path through `shell.openPath`. **FIXED (e872407)**
  - **Fix:** extract a pure predicate and test it.
- [x] **CR-64: Settings encoding, defaults and the E-79 resume guard.** **FIXED (05808db)**
  - **Fix:** extract `settingsCodec.ts` with injected `get`/`set` and test it: the defaults table, a round trip, and that NaN or Infinity is refused. This pairs with CR-27.
- [x] **CR-65: Picture save fallback and unique naming** (`writeNewPicture` / `uniqueOutputPath`). **FIXED (e872407)**
  - **Fix:** extract `pictureWrite.ts` with injected fs calls and a typed "no free name" error instead of matching the message text.
- [x] **CR-66: Play-all queue index after reload or removal (E-83), and the annotation kept on a failed re-read (E-81).** **FIXED (e872407)**
  - **Fix:** extract `queueIndexAfterReload`, `queueIndexAfterRemove` and `annotationAfterLoad` into `lib/` and test them.
- [x] **CR-67: `badgeFor` precedence and `isTypingTarget`.** Add `badge.test.ts` and `isTypingTarget.test.ts`. **FIXED (e872407)**

---

## Corrections found while fixing CR-16 to CR-67

Where an item's text above differs from what was done:

- CR-19: any codec Chromium can't play is transcoded; HEVC depends on the decoder support the renderer reports.
- CR-28: Stage fullscreen and canvas errors are not IPC errors and were left as they were.
- CR-32: mostly not a defect; a busy flag was enough.
- CR-36: the suggested loop never ends; each candidate is tested before it is reserved.
- CR-42: the no-op move existed only in Stage; zero-size shapes are dropped in both places.
- CR-46: fixed in `shownRecordingId`, not `main.tsx`.
- CR-47: no schema change was needed.
- CR-62: `main/projectorHeader.ts` already existed; the renderer's fallback and stale-header guard are in `lib/projectorNames.ts`.

---

## Deferred: needs a decision or a larger change

- **D-1 · Med · Exports and de-identified copies keep embedded metadata.**
  - De-identify adds only `-map_metadata -1` (`ffmpegExec.ts:114`). Chapters and subtitle/data streams still pass through; add `-map_chapters -1 -sn -dn`.
  - Export with Hide patient names copies media byte for byte, so AVI INFO, MP4 udta and JPEG/TIFF EXIF can still name the patient.
  - **Decision needed:** remux or strip on export, or warn the user in the Export dialog.
- **D-2 · Med · Imported media is not re-hashed after copying.**
  - `copyViaPart` checks the checksum only when the destination already exists (`partFiles.ts:86-101`). Freshly copied media are trusted because the dialog ran a check first, but CR-21 shows the check can be skipped.
  - **Decision needed:** hash after each copy (slower), or require a passed check inside `runImport`.
- **D-3 · Med · Some IPC handlers accept renderer arguments without checking them.**
  - `library:setStudyType` (any string), `marks:add` (any `kind`), `converter:copyDiscToTemp` / `readDicomDir` / `settings:pickFolder` (no string or absolute-path check), and `settings:update` (non-object input).
  - The renderer is sandboxed first-party code, so this is defence in depth. Decide on one validation approach first, for example a small schema helper shared by the handlers.
- **D-4 · Med · Disc copies can't be followed, cancelled or protected at quit.** **FIXED (73ecba8)**
  - `converter:copyDiscToTemp` sends no progress and has no cancel. `isTransferActive()` doesn't count it. `removeDiscCopies()` at quit runs `rmSync` on a copy that may still be in progress. The startup `rm` of `discCopies` is fire-and-forget and can race a new copy.
  - This needs a progress and cancel design, as for export.
  - Fixed: `main/discCopy.ts` copies with progress and "Stop copying"; a running copy counts as work at close and is stopped before quit cleanup; copies wait for the startup sweep.
- **D-5 · Low · The DICOM frame rate reads only Frame Time (0018,1063), with a fixed fallback of 15 fps.**
  - Cine Rate (0018,0040), Recommended Display Frame Rate (0008,2144) and Frame Time Vector (0018,1065) are ignored, so some cine loops play at the wrong speed.
  - **Clinical decision needed:** the order in which to trust these tags.
- **D-6 · Low · The About tab ships placeholder links ("Link not set yet").**
  - This needs the real URLs, or the buttons removed. The icon buttons also lack `aria-label`.

---

## Rejected after checking

| Claim | Verdict | Why |
|---|---|---|
| `parseDicom(..., { untilTag })` fails typecheck because `dicom-parser.d.ts` lacks `untilTag` | false | `npm run typecheck` passes. The package ships its own `index.d.ts`, which takes precedence over the local ambient declaration. That local `.d.ts` is stale, though, and could be deleted. |
| `relinkFolder` repoints unrelated linked folders inside the old path | false | A linked folder that sits inside the moved folder physically moved with it, so rewriting its prefix is correct (E-24). |
| `.replace('app.asar', 'app.asar.unpacked')` double-unpacks | low, unlikely | The required path resolves inside `app.asar`, never already `.unpacked`. |
| A visit folder named "Converted" triggers a false fallback message | low, unlikely | Needs a patient folder literally named `Converted`. |
| Stopped-run cleanup may delete a file another program put at the reserved name | low, unlikely | The path was confirmed free when chosen. |
| Laser fade re-renders every frame | low | It is needed to animate the fade and lasts about 1 s. The hard-coded `1000` could use `LASER_FADE_MS`. |
| `exportMasker` over-masks short numeric patient ids | low, unlikely | Real ids are long PHN-style numbers. Over-masking is the safe side. |
| `syncLatch` subscriber throwing, or subscribing during a push | low, unlikely | Only one subscriber exists, the projector. |
| `exportName` `slice(0, 80)` can split an emoji | low, unlikely | It needs an emoji exactly at character 80. |
| Duplicated `fromMain` / `fromMainInvoke` and the repeated open-dialog blocks | rejected | Duplication with no named defect. |
| `DrawToolbar.tsx` has imports mid-file | rejected | Style only; imports are hoisted. |
| `annotationConflict` treats a non-image `kind` as video | maybe-false, low | Would need to show that a recording of kind `other` can reach the annotated-save path. |
| `dbSchema.rebuildTable` column-set mismatch | maybe-false | Would need an older schema whose columns differ from `*_COLUMNS` and that reaches this migration. Check against the earliest shipped DB before acting. |
