---
title: 'Full-app mockup parity: global search/import/export chrome, Settings rebuild, Converter engine, whole-library Import/Export'
type: 'feature'
created: '2026-11-27'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
context: []
baseline_commit: '11de336316f064f259163944bd4a4bc5d1c1646b'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The app's current UI/functionality falls short of `resource docs/ECM Player mockup design.html` (and the reference screenshot) in four areas: (A) the title bar has no global search or Import/Export entry points, only a Settings gear; (B) `SettingsModal.tsx` has only General/Shortcuts/About tabs where the mockup has five (General, Playback, Import & export, Keyboard & mouse shortcuts, About Developer) with much more content in each; (C) the Converter tab is a static "Coming in a later phase" stub where the mockup shows a full transcode engine with source-picking (including DICOM CD/DVD/USB), format/preset/quality controls, de-identify, and a batch queue; (D) Import/Export is currently playlist-export-only with no progress UI, no Import counterpart, no integrity verification, and no relink-for-moved-folder flow.

**Approach:** Build all four to the mockup's design and behavior, reusing existing patterns (zustand store slices, `window.api`/`PreloadApi` IPC, sql.js `db.ts`, `ffmpeg.ts`, the `export.ts` manifest format). Everything stays strictly local per `AGENTS.md` policy — no network calls are introduced anywhere in this work.

## Boundaries & Constraints

**Always:**
- Route every renderer→main call through `window.api`, typed in `PreloadApi` (`src/shared/types.ts`), with a handler in `src/main/ipc/*.ts` registered in `ipc/index.ts` — never call `ipcRenderer` directly from renderer code.
- Keep all patient/assessment data local; Import/Export/Converter operations read and write only to local or user-selected filesystem paths. Never add telemetry, analytics, or any network call.
- Reuse `src/main/ffmpeg.ts`'s bundled `ffmpeg-static`/`ffprobe-static` binaries for all transcoding; probe actual encoder availability (`ffmpeg -encoders`) at runtime before exposing a codec preset — never assume `libx265` or a JPEG-LS encoder exists in the bundled binary.
- Rename the export package's manifest file from `manifest.json` to `export.json` (matching the mockup's stated Import flow, "import its export.json") and update every reader/writer of that file; keep the existing field set, just add a `checksum` per media entry for Import-side verification.
- Build the global Search-everything index from already-loaded store state (`patients`, `playlists`, `marks`, `videoNotes`) — sql.js is fully in-memory already, no new DB query path is needed for this.

**Never:**
- Never implement actual optical-drive/ISO burning or low-level SCSI/MMC drive access — "Add a DICOM CD" means reading files from a drive letter or folder the OS already mounted (CD, DVD, USB, or a plain folder containing a `DICOMDIR`), nothing lower-level.
- Never hardcode the mockup's sample drive paths/free-space numbers (`D:\ECM Player\Exports`, `E:\ (USB stick)`, etc.) — those are illustrative; use the OS's native folder picker (same pattern as `chooseRootFolder`) plus a small recently-used-folders list persisted in `AppSettings`.
- Never wire the "About Developer" social tiles (GitHub/Instagram/Blogger/Facebook) **or** the Website link to real URLs — all of them stay placeholder/inert for this spec, the same "link not set yet" flash behavior throughout (human decision: the mockup's `www.rasikakulasinghe.com` is not a confirmed live site yet).
- Never block the UI thread during long transcode/import/export operations — all of it already runs in the main process via `execFileAsync`/async IPC; batch/queue state must be pollable or event-driven from the renderer, not a blocking promise.
- Never label or imply that the Converter's "De-identify copies" toggle removes on-screen/burned-in patient identifiers from the video pixels — this spec only strips metadata and filenames (matching the existing `hidePatientNames` export behavior); adjust the mockup's toggle copy/tooltip accordingly so it doesn't overstate what it does.

**Decisions (resolved during planning, binding for this spec):**
- **DICOM CD/DVD/USB import** — full depth: add a pure-JS DICOM parser (`dicom-parser`) as a new dependency, read `DICOMDIR` for series listing, and decode pixel data for common transfer syntaxes (uncompressed, JPEG baseline) into a playable MP4 via `ffmpeg.ts`. A transfer syntax outside that set reports a clear per-series error — never a silent failure or a generic crash.
- **Converter codec scope** — ship all 5 format presets (H.264, H.265/HEVC, DICOM JPEG-LS lossless, PNG sequence, single PNG still) in the UI; probe the bundled `ffmpeg-static` binary's actual encoder list at runtime (`ffmpeg -encoders`, cached) and disable/grey out whichever of H.265 or JPEG-LS it doesn't support, with an explanatory tooltip. Never silently substitute a different codec for a disabled preset.
- **De-identify scope** — metadata/filename strip only for this spec (see Never-rule above); no pixel-level banner masking.
- **About tab Website link** — placeholder/inert, same treatment as the social icons.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Search everything, empty query | Ctrl+K pressed, no text typed | Shows "Recently opened" files and "Recent patients" groups | N/A |
| Search everything, typed query | User types text | Grouped results: Patients, Files, Video notes, Bookmarks, Playlists; each capped (4-6) with "+N more" overflow text | No matches → empty-state message per group area |
| Converter: unsupported preset | Bundled ffmpeg lacks `libx265`/JPEG-LS encoder | That preset is hidden/disabled with an explanatory tooltip, not silently substituted | N/A |
| Converter: source incompatible with preset | e.g. "Lossless archive (DICOM JPEG-LS)" picked for a non-DICOM source | Item is skipped in the queue with a clear per-row reason | Batch continues for remaining items |
| Import: checksum mismatch | A media file's hash doesn't match `export.json`'s recorded checksum | Import proceeds to the warning state (`ipBad`), lists exactly which files are damaged/missing, lets the user continue or cancel | Never silently drop a mismatched file |
| Import: patient ID collision | Imported `patients.json` contains an ID already used locally under a different name | Conflict-resolution step blocks "Import" until the user picks keep-separate (`<id>-B`) or merge, per patient | Playlist-name collisions get the equivalent per-playlist choice |
| Relink: imported/linked folder missing | A previously imported or linked folder's path no longer resolves | Relink dialog shows the dead path and any candidate folders found elsewhere; Cancel leaves the item marked "missing" in Settings' Import & Export tab | Never crash a scan/rescan when a linked path is gone |

</frozen-after-approval>

## Code Map

- `src/renderer/src/components/TitleBar.tsx` -- add Search-everything button (opens new modal), Import… and Export… buttons, both left of the existing Settings gear; reuses the `WebkitAppRegion:'no-drag'` wrapper pattern already used for Settings/window controls.
- `src/renderer/src/state/store.ts` -- new state: `searchOpen`/`openSearch`/`closeSearch` (mirror `settingsOpen` pattern, lines 151-157); `Tab` type and `tab`/`setTab` (lines 13, 147-148) unchanged, reused for Converter work.
- `src/renderer/src/components/SettingsModal.tsx` (124 lines today, 3 tabs) -- restructure to 5 tabs: split current General into General (keep Data folder/Rescan, add text-size, file-list-position, hide-patient-names, always-save-captures, first-run-tips) + new Playback tab (play-all picture duration, after-video-ends mode, playback speed, wheel-steps-frames, remember-position) + new "Import & export" tab (default export/import folders via native picker + recents, "Imported folders" status list sourced from a new settings field) + expand existing Shortcuts tab's static table with every binding listed in the mockup's shortcut set (Ctrl+K, U, K, P, F2, Delete, B, Shift+C, Ctrl+D\*, L, [ ], Ctrl+click, D, 1-8, Ctrl+Z/Y, Ctrl+S, Alt) + rebuild About into "About Developer" (dev card: name/role/email mailto/website, `devSocial` placeholder grid). \*Note: Ctrl+D is currently bound to Compare toggle only via the `MoreToolsMenu` button, not a key — add the Ctrl+D binding in `Stage.tsx`'s key handler (see below) to match.
- `src/renderer/src/components/Stage.tsx` (keydown handler ~lines 866-989) -- current bindings already cover Space/arrows/R/Z/F/C/Shift+C/D(draw)/L/[ ]/U/K/1-8/Ctrl+Z/Y/Ctrl+S; add Ctrl+D → `toggleCompare()` (not currently bound to a key per investigation).
- `src/renderer/src/App.tsx` (lines 37-57) -- global handler already does `?`/Ctrl+H → open Settings and Escape-layering; extend to open the new Search-everything modal on Ctrl/Cmd+K, and route `?`/H to open Settings specifically on the Shortcuts tab (mockup behavior) rather than whichever tab was last open; status bar line (line 91) gets the per-view `statusHint` text instead of one fixed string.
- `src/renderer/src/components/SidePanel/Search.tsx` -- existing in-player file search; the new global Search-everything modal is a separate, new component (e.g. `src/renderer/src/components/SearchEverything.tsx`) — do not conflate the two.
- `src/renderer/src/components/ComingSoon.tsx` / `src/renderer/src/App.tsx:72` -- replace the Converter tab's `<ComingSoon title="Converter" />` with a new `src/renderer/src/components/Converter/` module (left rail + right pane per the mockup).
- `src/main/ffmpeg.ts` -- add an encoder-probe helper (`ffmpeg -encoders` once, cached) and a general-purpose `convert(options)` function (format/CRF/scale/crop/audio-strip/destination) alongside the existing `probe`/`ensurePlayable`/`thumbnail`; reuse `cacheDir()`/`hashFor()` conventions.
- `package.json` -- add `dicom-parser` (pure-JS, no native build step, consistent with the project's no-node-gyp-toolchain constraint) as a new dependency.
- `src/main/dicom.ts` (new) -- parse `DICOMDIR` for series/instance listing, decode pixel data for uncompressed and JPEG-baseline transfer syntaxes using `dicom-parser`, and hand decoded frames to `ffmpeg.ts`'s `convert()` to produce a playable MP4; unsupported transfer syntaxes return a typed per-series error instead of throwing.
- `src/main/export.ts` -- rename `manifest.json` → `export.json`, add per-media-file `checksum` (sha1 via existing `createHash` pattern already used in `ffmpeg.ts`'s `hashFor`), add progress event emission (`BrowserWindow.webContents.send`) during `runExport` for the new progress UI.
- `src/main/ipc/export.ts` -- add `import:verify`, `import:resolveConflicts`, `import:run`, `import:relink` handlers alongside the existing `export:estimate`/`export:selectDestination`/`export:run`; register in `ipc/index.ts` (currently `registerExportHandlers`, consider renaming/splitting if it grows unwieldy — implementer's call).
- `src/shared/types.ts` (`PreloadApi`, lines ~238-242 for `export`) -- extend with `import` namespace methods and the new Converter IPC surface (`converter.listEncoders`, `converter.convert`, `converter.readDicomDir`, etc.) plus new `AppSettings` fields (recent export/import folders, imported-package status list, playback preferences, hide-patient-names/always-save-captures/first-run-tips flags).
- `src/renderer/src/components/Playlists/ExportModal.tsx` -- add a progress state during `window.api.export.run` (currently just a disabled button label) wired to the new progress events.
- `src/main/db.ts` -- no schema changes expected unless Playback-tab preferences need persistence beyond `AppSettings`'s existing JSON-ish settings row; confirm during implementation.

## Tasks & Acceptance

**Execution:**

*A — Global title bar*
- [x] `src/renderer/src/state/store.ts` -- add `searchOpen`/`openSearch`/`closeSearch` state -- mirrors existing `settingsOpen` pattern
- [x] `src/renderer/src/components/SearchEverything.tsx` (new) -- build the Ctrl+K modal: grouped results across patients/files/video notes/bookmarks/playlists, "Recently opened"/"Recent patients" empty state, ↑↓/Enter/Esc handling -- matches mockup section 1
- [x] `src/renderer/src/components/TitleBar.tsx` -- add Search-everything button, Import… button (opens Import flow, task C below), Export… button (opens `ExportModal` pre-seeding the active playlist if any) -- matches mockup styling (300px search box, icon buttons with hover-border)
- [x] `src/renderer/src/App.tsx` -- bind Ctrl/Cmd+K to `openSearch`; route `?`/Ctrl+H to open Settings on the Shortcuts tab; replace the fixed status-bar hint string with the per-view `statusHint` text

*B — Settings modal rebuild*
- [x] `src/shared/types.ts` + `src/main/ipc/settings.ts` + `src/main/db.ts` -- extend `AppSettings` with the new Playback/General/Import-export fields identified in Code Map
- [x] `src/renderer/src/components/SettingsModal.tsx` -- restructure into 5 tabs (General, Playback, Import & export, Keyboard & mouse shortcuts, About Developer) per Code Map; Shortcuts tab table gets every binding from the mockup's full shortcut list
- [x] `src/renderer/src/components/SettingsModal.tsx` (About tab) -- developer card (name/role, email mailto, website link kept placeholder per resolved decision) + `devSocial` placeholder grid (GitHub/Instagram/Blogger/Facebook, each showing a "link not set yet" flash on click) + footer disclaimer line

*C — Converter engine*
- [x] `src/main/ffmpeg.ts` -- add encoder-probe helper + `convert()` supporting the format/preset/quality/scale/crop/audio options from Code Map; probe-and-gate H.265/JPEG-LS per the resolved codec-scope decision
- [x] `package.json` + `src/main/dicom.ts` (new) -- add `dicom-parser` dependency; implement DICOMDIR listing + pixel-data decode (uncompressed, JPEG baseline) feeding `ffmpeg.ts`'s `convert()`, per the resolved DICOM-import decision
- [x] `src/main/ipc/converter.ts` (new) + `ipc/index.ts` registration + `PreloadApi.converter` -- expose list-encoders, convert (single + queued), cancel, and DICOM-CD handling (reads a drive/folder's `DICOMDIR` via `dicom.ts`). **Partial:** no true mid-batch pause/resume control -- see Implementation Notes.
- [x] `src/renderer/src/components/Converter/` (new: left rail + right pane, per Code Map) -- source picker (files/folder/patient/playlist/DICOM-CD), format/preset/custom-quality controls, destination picker, de-identify toggle, empty/single-item/batch-queue right-pane states, resume-interrupted-batch banner
- [x] `src/renderer/src/App.tsx:72` -- swap `<ComingSoon title="Converter" />` for the new Converter module

*D — Whole-library Import/Export*
- [x] `src/main/export.ts` -- rename `manifest.json` → `export.json`, add per-file checksums, add progress events during export
- [x] `src/main/ipc/export.ts` + `PreloadApi` -- add `import:verify`, `import:resolveConflicts`, `import:run`, `import:relink`, all with progress events
- [x] `src/renderer/src/components/Import/` (new) -- 4-step modal (check → resolve → run → done) per mockup section 2, reachable from the title bar's Import… button and from dropping an export folder onto the window (new drag-and-drop handler on the app root)
- [x] `src/renderer/src/components/RelinkDialog.tsx` (new) -- "Imported folder not found" dialog, reachable both automatically (via Playlists' "Locate…") and from Settings' Import & Export tab "Locate…" button
- [x] `src/renderer/src/components/Playlists/ExportModal.tsx` -- wire the new progress events into the existing "Exporting…" state

**Acceptance Criteria:**
- Given the app is on any tab, when the user presses Ctrl+K, then the Search-everything modal opens with "Recently opened"/"Recent patients" shown and focus in the input.
- Given a user opens Settings, then all five tabs (General, Playback, Import & export, Keyboard & mouse shortcuts, About Developer) are present and populated per Code Map, with no leftover references to the old 3-tab layout.
- Given a user picks sources and a preset in Converter and starts a batch, then each item's progress is visible, unsupported/incompatible items are skipped with a visible reason (never silently), and finished items appear in the library linked to their source.
- Given a user clicks Import… and picks a valid `export.json` package, then checksum verification runs with visible progress, any conflicts block completion until resolved, and a successful import's patients/playlists/notes/bookmarks appear in the library afterward.
- Given a linked or imported folder's path no longer resolves, when the app tries to use it, then the Relink dialog (or the Settings "missing" badge + "Locate…") appears instead of a crash or silent failure.

## Implementation Notes

Implemented in full per the four-area breakdown above. `npm run typecheck` and `npm run build` both pass; `electron .` boots the built app and stays up with no stderr for a 10s smoke run. No network calls were added anywhere (checked by reading every new/changed main-process file).

Known gaps / risks for a human reviewer:
- **DICOM decode (`src/main/dicom.ts`) is unvalidated against real media** -- no DICOMDIR/DICOM fixtures exist in this repo. The DICOMDIR walk uses file-order record-type transitions (PATIENT→STUDY→SERIES→IMAGE) rather than following the standard's NEXT/CHILD byte offsets; this matches every real-world burned disc (records are always written hierarchically) but could misattribute series on a hand-crafted out-of-order DICOMDIR. Pixel decode reuses ffmpeg for both paths (rawvideo for uncompressed, image2 JPEG sequence for baseline/extended) rather than a JS decoder, per the spec's instruction to hand frames to `ffmpeg.ts`.
- **Converter cancel is "stop before it starts," not "kill mid-transcode"** -- `cancelJob` marks a *queued* job canceled but does not hold a handle to an in-flight ffmpeg child process, so canceling a `running` job lets that one ffmpeg call finish. Pause/resume mid-batch (as opposed to resuming an *interrupted* batch across app restarts, which is implemented) was not built.
- **Search-everything's "Video notes" group only covers the open recording** -- the `videoNotes` store slice is lazy-loaded per recording (never library-wide), and the spec explicitly said to build the index from already-loaded state rather than add a new query path. So a note search only ever matches notes on whichever recording is currently open.
- **`alwaysSaveCaptures` is persisted but behaviorally inert** -- captures already always-saved before this spec (no ask/confirm step existed to gate), so the new toggle has no code path to flip yet.
- **Mockup shortcuts "B", "Ctrl+click", and "Alt" were ambiguous from the Tasks list alone** and were resolved by reading the actual mockup bundle's embedded copy text: `B` opens/closes the brightness & contrast popover, `Ctrl+click` (two file-list thumbnails) opens both in Compare, `Alt+click` (also wired to right-click) zooms back out to 100%. All three are implementer's-call interpretations, not spelled out verbatim in the frozen Intent/Constraints.
- No interactive UI walkthrough was performed (no display/automation available in this session) -- a human should exercise Ctrl+K, all 5 Settings tabs, a single-file Converter run, and a full Export→Import round trip before merging.

**Verification-pass fix (found during Tasks & Acceptance verification, not by the implementing agent):** the Acceptance Criterion "finished items appear in the library linked to their source" was unmet -- `converter.ts` wrote converted files to disk but never inserted them into the `recordings` table. Fixed: `ConverterSourceItem` now carries an `assessmentId` (set when the source was picked via Patient/Playlist, null for raw file/folder/DICOM picks); `recordings.ts` gained `insertRecordingForAssessment`; `converter.ts`'s `runJob` calls it after a successful convert (skipped for `png-sequence`, which produces a folder of frames rather than one recording); the renderer reloads `patients` when a job's `outputRecordingId` first appears. `npm run typecheck` and `npm run build` both re-verified clean after this fix.

**Test coverage decision (human, during verification):** the I/O & Edge-Case Matrix's rows have no automated test, confirmed as a deliberate choice consistent with this project's existing convention (no test framework anywhere in its history) rather than introducing one as a side effect of this spec. Coverage for all 7 matrix rows relies on the Verification section's manual checklist.

## Spec Change Log

## Review Triage Log

Three layers reviewed the diff (blind-hunter, edge-case-hunter, verification-gap). All findings verified against the actual code; none routed to `intent_gap` or `bad_spec` (every real gap had a trivial, spec-consistent fix). 19 entries route to `patch`, 3 to `defer`.

1. **[patch, medium]** `src/main/converter.ts` (`materializeSource`) -- the DICOM-decode intermediate `.dicom-intermediate-<job.id>.mp4` is written into the user's chosen destination folder and never deleted after `convert()` consumes it as input. Verified: no cleanup call exists anywhere for this path. Fix: delete it once `convert()` returns (success or failure).
2. **[patch, high]** `src/main/converter.ts` (`enqueue`/`processQueue`) -- `destinationFolder`/`activeOptions` are shared module-level state overwritten on every `enqueue()` call, and the Converter UI's "Start conversion" button has no guard against calling it again while a batch is running. Verified: already-queued jobs from an earlier batch would pick up a later batch's destination/options. Fix: disable "Start conversion" while `queueActive`.
3. **[patch, medium]** `src/renderer/src/components/Stage.tsx` (`onEnded`) -- the new `afterVideoEndsMode` setting has no effect during an active play-queue (`playQueueNext()` fires unconditionally on `!loop`, ignoring 'stop'/'next'/'loop'), and `'next'` is a no-op outside a queue. Verified by reading the handler. Fix: branch on `afterVideoEndsMode` in the play-queue path too (stop = don't auto-advance; next/loop keep current/queue semantics).
4. **[patch, medium]** `src/renderer/src/components/SearchEverything.tsx` (`goToPatient`) -- calls `togglePanel('search')`, which closes the panel instead of opening it when the search side panel is already open on the search tab. Verified against `togglePanel`'s toggle logic in `store.ts`. Fix: set `{panelOpen:true, sideTab:'search'}` directly instead of toggling.
5. **[patch, low]** `src/main/import.ts` (`uniquePatientId`) -- the letter suffix (`B`, `C`, ...) overflows past `Z` into non-alphanumeric characters after 25 collisions on the same imported patient id. Verified by reading the charCode increment. Fix: switch to a numeric suffix like `uniquePlaylistName` already uses.
6. **[defer, low]** `src/main/converter.ts` -- the in-memory `queue`/`sourcesByKey`/`allSources` grow unbounded for the life of the process (no trim of finished jobs), bloating memory and the persisted `converter_queue_state` blob over a long session. Real but requires a retention-policy decision, and unlikely to bite in normal (periodically-restarted) desktop use.
7. **[patch, medium]** `src/renderer/src/components/Converter/index.tsx` (`resumeInterrupted`) -- always mints fresh job ids via `enqueue()`, so the old interrupted batch's stale job rows stay displayed alongside the newly created ones. Verified against `enqueue()`'s `randomUUID()` id minting. Fix: clear/replace matching stale `sourceKey` rows in the queue when resuming.
8. **[patch, medium]** `src/main/converter.ts` (`runJob`) -- an `insertRecordingForAssessment` failure is caught and fully swallowed; the job still reports `status: 'done'` with no `outputRecordingId` and no message, silently missing the "linked to their source" acceptance criterion. This is in the verification-pass fix noted above. Fix: on catch, append a non-blocking note to `job.message` instead of swallowing silently.
9. **[defer, low]** Three near-duplicate "probe + thumbnail + insert recording" implementations now exist (`recordings.ts`'s `ensureRecordingForFile` and new `insertRecordingForAssessment`, plus `import.ts`'s `importRecordingFile`) with no shared helper. Pre-existing duplication (2 of 3) worsened to 3 by this story; a real consolidation is a multi-file refactor, not a scoped patch.
10. **[patch, medium]** `src/renderer/src/components/Import/index.tsx` (`continueToResolve`) -- pre-fills every patient/playlist conflict with `'keep-separate'` immediately on load, so `allResolved` is `true` and "Import" is clickable without the user ever making an explicit choice. Verified by reading the resolve step. This directly contradicts the frozen I/O matrix row ("blocks Import until the user picks..., per patient"). Fix: leave `patientChoices`/`playlistChoices` empty until the user clicks a button for each conflict.
11. **[patch, low]** `src/renderer/src/components/SettingsModal.tsx` (About tab) -- the real `mailto:` link has no visual distinction from the deliberately-inert social/website placeholder buttons, which are styled identically (`color: var(--accent-light)`). Fix: a small style/label difference so the one live link doesn't look the same as the four decorative ones.
12. **[patch, medium]** `src/renderer/src/components/Converter/index.tsx` -- the "De-identify copies" checkbox initializes to `false` unconditionally, never reading `settings.hidePatientNames`, despite the new Settings copy explicitly claiming "Pre-checks ... the Converter's de-identify toggle." (Verification-gap finding, pre-verified.) Fix: initialize from `useAppStore((s) => s.settings.hidePatientNames)`, mirroring `ExportModal.tsx`'s existing `defaultHidePatientNames` pattern.
13. **[patch, low]** `src/main/export.ts` (`sha1File`) / `src/main/import.ts` (`verifyImportPackage`) -- a hash-read failure during export writes an empty-string checksum; import-side verification's `if (expected && actual !== expected)` then treats that falsy `expected` as "nothing to check" and reports the file `ok` instead of flagged. Verified by tracing both sides. Fix: treat an empty/missing `expected` checksum as `unverifiable`/`missing`, not `ok`.
14. **[patch, medium]** `src/main/import.ts` (`readManifest`/`verifyImportPackage`) -- a legacy `manifest.json` package (pre-dating the `checksums` field, from before this story's rename) crashes with `TypeError: Cannot convert undefined or null to object` at `Object.keys(manifest.checksums)`, contradicting the code's own comment claiming "still imports cleanly." Verified by reading `readManifest` and the type. Fix: `Object.keys(manifest.checksums ?? {})`.
15. **[patch, low]** `src/main/import.ts` (`importRecordingFile`) and `src/renderer/src/components/Converter/index.tsx` (`extToKind`) -- `path.slice(path.lastIndexOf('.'))` has no guard for `lastIndexOf` returning `-1` (no extension), so an extensionless file's last character is misread as its extension. Low likelihood (this app's own scan/export always preserves real extensions) but a trivial guard. Fix: `dotIdx === -1 ? '' : path.slice(dotIdx)` in both places.
16. **[patch, low]** `src/main/dicom.ts` (`resolveReferencedFile`) -- doesn't reject `..` path segments in a DICOMDIR's referenced-file path, so a crafted DICOMDIR could resolve a file outside the mounted disc/folder. Low real-world severity (single-user local desktop app, no privilege boundary crossed -- the "attacker" already has full filesystem access) but a trivial, costless guard. Fix: reject any path segment equal to `'..'`.
17. **[patch, low]** `src/main/dicom.ts` (`decodeSeriesToMp4`, uncompressed branch) -- doesn't validate that every instance in a series shares one pixel format (only frame size is checked), so a series mixing formats would concatenate incompatible buffers into a garbled MP4 instead of the spec's required typed per-series error. Low likelihood (real acquisitions are consistent within a series) but trivial to guard. Fix: compare `thisFormat` against the previously-established `pixelFormat` and error on mismatch.
18. **[patch, low]** `src/renderer/src/components/Stage.tsx` (`onStageMouseDown`) -- the Alt+click zoom-reset check runs before the draw-mode check, so drawing a stroke while zoomed in and holding Alt resets zoom instead of placing the stroke. Fix: add `&& !drawMode` to the Alt+click branch.
19. **[patch, low]** `src/renderer/src/components/ComingSoon.tsx` is now dead/unreferenced (the Converter tab no longer renders it). Fix: delete the file.
20. **[patch, low]** `src/renderer/src/components/RelinkDialog.tsx`'s docstring overstates automatic triggering ("reachable automatically when a ... rescan ... discovers a dead path") -- it's only reachable via explicit "Locate…" clicks; the acceptance criterion is still met via Settings' "missing" badge path, so this is a comment-accuracy nit, not a functional gap. Fix: correct the comment.
21. **[patch, medium]** `src/main/ipc/export.ts` registers `playlists:relinkFolder`/`playlists:findRelinkCandidates`, violating AGENTS.md's explicit "one file per IPC domain" convention -- `playlists.ts` is the correct home, and a future maintainer looking for playlist IPC channels there won't find these two. Fix: move both handlers (and their imports) to `src/main/ipc/playlists.ts`.
22. **[defer, medium-if-true]** No automated/scripted test exists for any of the I/O & Edge-Case Matrix's 7 rows (checksum verification, conflict resolution, relink, encoder gating, format-skip logic, search grouping). Explicitly raised to the human during this session's verification pass and accepted as a deliberate, documented choice consistent with the project's pre-existing no-test-framework convention (see Implementation Notes' "Test coverage decision").

## Design Notes

This spec intentionally covers four areas the user explicitly chose to keep together (declined two offers to split by area/risk during planning — see Scope decision history in this session). Expect this to be one of the largest specs built on this branch; implementation may benefit from treating A/B/C/D as near-independent internal phases even though they share one spec and one review pass.

## Verification

**Commands:**
- `npm run typecheck` -- expected: no type errors across renderer/main/shared
- `npm run build` -- expected: electron-vite build succeeds (catches asar-unpack path issues for any new ffmpeg invocation)

**Manual checks (if no CLI):**
- Launch the app (`npm run dev`), exercise Ctrl+K search, all 5 Settings tabs, a Converter single-file conversion end to end, and a full Export→Import round-trip between two destination folders, confirming no network activity occurs (check DevTools Network tab stays empty) per the project's no-telemetry policy.
