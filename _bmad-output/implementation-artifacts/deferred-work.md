- source_spec: `_bmad-output/implementation-artifacts/spec-export-v3-per-playlist-annotations.md`
  summary: Guide §14 "3 · Your data" still can't offer tags or player view settings: the app has neither per-recording tags nor saved per-recording view settings, so there is nothing to export (and Import's "Apply view settings" stays disabled). Build those features first, then add them to the v3 package (annotations, notes, bookmarks and per-playlist self-contained copies have shipped).
  evidence: Narrowed on 2026-11-30 after export v3.

- source_spec: none
  summary: BUG-REVIEW.md import-correctness leftovers (non-security) — namespaced anonymised patient ids, same-name patients collapsing, linked_folder items, truncated reused copies (A-12, E-26, A-13, E-27, E-29, E-43). Re-import duplicates and post-import reload failures (A-14, E-30, V-8, E-44) were fixed in spec-reimport-duplicates-hotspot.md.
  evidence: Split on 2026-11-30 from the bmad-build run over BUG-REVIEW.md; only the path-traversal subset was built.

- source_spec: none
  summary: BUG-REVIEW.md Electron hardening — single-instance lock, openExternal allow-list, will-navigate guard, CSP, sandbox, IPC sender checks, reduced projector preload, frame/pngData validation (A-4, A-16, A-43, A-44). Without the lock a second instance's startup partial-file sweep also deletes the first instance's in-progress partials, and the two sql.js DBs clobber each other.
  evidence: Split on 2026-11-30 from the bmad-build run over BUG-REVIEW.md.

- source_spec: none
  summary: BUG-REVIEW.md DICOM robustness — DICOMDIR forward-slash `..` guard, series map lost on restart, whole-series Buffer.concat, pixel format handling (V-12, E-14, A-22, A-29).
  evidence: Split on 2026-11-30 from the bmad-build run over BUG-REVIEW.md.

- source_spec: none
  summary: BUG-REVIEW.md library/state leftovers — scan COALESCE, getOrCreate race, playlist move cycles, relink descendants, Windows path case-folding, renderer staleness (loadPlayback, loadVideoNotes), bookmarks for linked-folder files, orphan marks on capture undo, bookmark/video-note input drafts, CompareChooser thumbVersion (A-19, E-23, A-20, E-19, E-20, A-21, E-18, E-24, E-33, E-16, V-13, E-17, A-32, A-33, E-54, E-55, V-6).
  evidence: Split on 2026-11-30 from the bmad-build run over BUG-REVIEW.md.

- source_spec: none
  summary: BUG-REVIEW.md performance — synchronous hashing, N+1 patient tree with readdirSync, unbounded folder walks, per-row RegExp in patient masking (A-15, A-38, A-39, A-35). Includes export's `sha1File` (whole-file `readFileSync`), which stalls the main process per large video and gives files over ~2 GB an empty checksum that import reports as damaged.
  evidence: Split on 2026-11-30 from the bmad-build run over BUG-REVIEW.md.

- source_spec: none
  summary: BUG-REVIEW.md verification gaps — migration test, planAnnotatedSave, refreshThumbnail, mergeSavedShapes, annotation export/import round-trip (V-1, V-2, V-3, V-4, V-9).
  evidence: Split on 2026-11-30 from the bmad-build run over BUG-REVIEW.md.

- source_spec: none
  summary: BUG-REVIEW.md dead-code cleanup (D-1, D-2, D-3).
  evidence: Split on 2026-11-30 from the bmad-build run over BUG-REVIEW.md.

- source_spec: none
  summary: BUG-REVIEW.md UI alignment with the user guide — two-row top bar, patient header, hover overlay tools, B/C popover, on-video text and zoom pill, one-row play bar, draw toolbar details, status bar text (UI-1…UI-9).
  evidence: Split on 2026-11-30 from the bmad-build run over BUG-REVIEW.md; design work for its own branch.

- source_spec: `_bmad-output/implementation-artifacts/spec-db-durability.md`
  summary: If `persist()` fails after a write or COMMIT (disk full, EPERM), the caller sees an error, but the in-memory DB keeps the rows and the next successful persist writes them to disk. A user who retries a "failed" import then gets duplicate notes, bookmarks and `imported_packages` entries.
  evidence: `dbWrap.ts` `transaction`/`run` persist after the in-memory write; this was true before the change for single statements, and the spec chooses "error propagates, on-disk file stays last good". A fix needs a dirty flag with retry, or reloading from disk.

- source_spec: `_bmad-output/implementation-artifacts/spec-db-durability.md`
  summary: No tests show that `scanLibrary`, `runImport`, `migrate`, `moveItem` and `writeSettings` actually run their writes in one transaction, or that import validates before copying.
  evidence: All of these modules import electron, and the repo allows only pure-logic tests. Covering them needs a "write plan" extracted and applied to an injected `Db`.

- source_spec: `_bmad-output/implementation-artifacts/spec-db-durability.md`
  summary: Other multi-statement writes still persist per statement and are not atomic: playlist delete/duplicate, `moveItemToGroup`, recording-delete cascades, the renderer-driven playlist restore.
  evidence: Only scan, import, `moveItem`, settings and migrations adopted `getDb().transaction` in this change.

- source_spec: `_bmad-output/implementation-artifacts/spec-db-durability.md`
  summary: The user guide doesn't yet describe the library-recovery notice, the `.bak` / `.corrupt-<ts>` files kept next to `ecm-player.sqlite` (they hold patient data and are never cleaned up), or Import's "damaged or incomplete" refusal.
  evidence: `resource docs/ECM Player — User Introduction.md` is unchanged by this change.

- source_spec: `_bmad-output/implementation-artifacts/spec-phi-leak-hotspot.md`
  summary: Export dialog should warn that free-text notes and bookmark text go out as written even with "Hide patient names" on (remaining part of A-11).
  evidence: ExportModal.tsx has no such warning; notesOut/bookmarksOut copy `note` text unmasked (export.ts), and masking notes was out of scope for the PHI-leak spec.

- source_spec: `_bmad-output/implementation-artifacts/spec-export-correctness-hotspot.md`
  summary: runExport's missing-file exclusion (playlist items, checksums, mediaPatients, missingFiles), its runOrUndo wiring, and dropping the `note != ''` filters have no automated test; only the pure helpers do.
  evidence: Verification-gap review. runExport is fs/DB-bound and the pure-logic-only test policy excludes it; covering it needs per-item serialization extracted into a pure module, or a DB test harness.

- source_spec: `_bmad-output/implementation-artifacts/spec-converter-stop-races-hotspot.md`
  summary: Re-enqueueing a source whose run is still stopping (paused/canceled but decode or ffmpeg not yet exited) replaces its row and starts a second concurrent run.
  evidence: `enqueue` in `src/main/converter.ts` builds `runningKeys` from `status === 'running'` only; a paused/canceled job still in flight is in `pausedJobIds`/`canceledJobIds`/`runningAborts` but not protected. Pre-existing (old `pauseJob` also set `paused` while unwinding).

- source_spec: `_bmad-output/implementation-artifacts/spec-converter-stop-races-hotspot.md`
  summary: A job persisted mid-stop (status `paused`, message "Pausing…") is restored after an app restart still showing "Pausing…" (unverified, medium).
  evidence: `persistQueueState` saves the live job including the `STOPPING` message; quitting during a long DICOM decode leaves it so. To verify: pause during a DICOM decode, quit, reopen Converter and check the restored row; fix by normalising `STOPPING` to `PAUSED_NOTE` in `getQueueState`.

- source_spec: `_bmad-output/implementation-artifacts/spec-partial-output-files-hotspot.md`
  summary: Converter run lifecycle (rename into place, discard partial, `settleAll`/`hasActiveWork`, quit cancel) has no automated test.
  evidence: Verification-gap review. converter.ts imports electron; covering it needs the in-flight counter and waiters extracted into a pure module like converterStop.ts.

- source_spec: `_bmad-output/implementation-artifacts/spec-partial-output-files-hotspot.md`
  summary: The proxy/thumbnail cache is never evicted: old path-only keys and proxies of edited sources stay forever.
  evidence: No pruning of cacheDir() exists besides the `.part.` sweep; full-length proxies make this grow without bound. Pre-existing lack of eviction, now with more orphans after the key change.

- source_spec: `_bmad-output/implementation-artifacts/spec-partial-output-files-hotspot.md`
  summary: Crash/quit leftovers of DICOM decoding (`dicom-<uid>-<ts>` work folders in cacheDir, `.dicom-intermediate-*.mp4` in converter scratch) are not swept at startup.
  evidence: Pre-existing; same crash cases as this hotspot; they hold decoded patient images.

- source_spec: `_bmad-output/implementation-artifacts/spec-partial-output-files-hotspot.md`
  summary: Converter/cache final `renameSync` has no retry on transient Windows EPERM/EBUSY, so a finished conversion can be thrown away (unverified, medium).
  evidence: To verify: rename a large PNG-sequence folder while Defender/indexer scans it; fix with a short retry loop.

- source_spec: `_bmad-output/implementation-artifacts/spec-partial-output-files-hotspot.md`
  summary: If saving `partial-outputs.json` fails while unregistering a finished export, the next startup deletes the completed export (unverified, high).
  evidence: `persist()` swallows errors. To verify: make the registry file read-only and run an export; fix by keeping a completion marker or retrying the persist.

- source_spec: `_bmad-output/implementation-artifacts/spec-compare-projector-hotspot.md`
  summary: The compare right side and the projector still call `ensurePlayable` without a signal, so quickly changing the right-side recording (or a projector Swap) starts transcodes that can't be stopped.
  evidence: Review of the compare/projector hotspot. Only the chooser preview uses the abortable `playback.preview`; the cached writer already supports per-caller signals.

- source_spec: `_bmad-output/implementation-artifacts/spec-compare-projector-hotspot.md`
  summary: The chooser-preview abort wiring (`playback:preview`/`cancelPreview` token map → `ensurePlayable` signal → ffmpeg `execFile` signal) and the projector following `ProjectorSyncPayload.recordingId` after Swap have no automated test.
  evidence: Verification-gap review. Both ends are Electron/React-bound; covering them needs the token registry and the projector's "which recording to show" decision extracted into pure modules.

- source_spec: `_bmad-output/implementation-artifacts/spec-ffmpeg-robustness-hotspot.md`
  summary: The DICOM intermediate encodes (`encodeRawVideoToMp4`, `encodeJpegSequenceToMp4`) take no AbortSignal and have no timeout, so a hung ffmpeg during a DICOM decode runs until the app quits, and converter pause/cancel can't stop it.
  evidence: Both use `execOptions('encode')` without a signal; their callers in `src/main/dicom.ts` (~257, ~294) have none to pass. This predates the change, which only added maxBuffer and quiet logging there.

- source_spec: `_bmad-output/implementation-artifacts/spec-ffmpeg-robustness-hotspot.md`
  summary: A file that makes ffmpeg hang costs the full probe (60 s) and thumbnail (120 s) timeouts again on every rescan or folder visit, because failures are not remembered.
  evidence: `probeAndThumbnail` in `src/main/recordings.ts` swallows thumbnail errors and keeps no failure list keyed by `cacheKey`. Before this change such a file hung forever.

- source_spec: `_bmad-output/implementation-artifacts/spec-reimport-duplicates-hotspot.md`
  summary: Importing a fresh export of a teaching set that was already imported (new exportId) copies every file again into `_Imported/<new exportId>`, creating duplicate recordings, and attaches the notes and bookmarks to them. Reuse an earlier imported recording whose SHA-1 matches the manifest checksum instead.
  evidence: User decision on 2026-11-30 to narrow the re-import fix; `importDestRoot` keys the copy folder by exportId, and export.ts gives every export a `randomUUID()`.

- source_spec: `_bmad-output/implementation-artifacts/spec-reimport-duplicates-hotspot.md`
  summary: `relinkImportedPackage` and `markImportedPackagesMissing` still read `imported_packages` with a bare `JSON.parse`; switch them to `parseImportedPackages`.
  evidence: Implementation report for the re-import fix; these were outside its scope.

- source_spec: `_bmad-output/implementation-artifacts/spec-reimport-duplicates-hotspot.md`
  summary: The re-import paths still untested: `insertImportedRecording`'s `added` flag (recordings count) and `detectConflicts.alreadyImportedAt` (id match against `imported_packages`).
  evidence: Verification-gap review. import.ts imports electron; extract a pure `findPreviousImport(list, exportId)` and the recording upsert taking a `Db`.

- source_spec: `_bmad-output/implementation-artifacts/spec-reimport-duplicates-hotspot.md`
  summary: Re-importing a package whose patient was first imported as "different patient" (keep separate) creates another suffixed patient and moves the shared assessment folder to it through `ON CONFLICT(folder_path) DO UPDATE SET patient_id`.
  evidence: Edge-case review. Pre-existing patient-conflict logic in runImport; same area as A-13/E-27 (key assessment folders by patient id).

- source_spec: `_bmad-output/implementation-artifacts/spec-compare-swap-drawings-travel.md`
  summary: The store's Swap wiring has no test. Nothing checks that `swapSides` skips `guardRightDrawings` or that `selectRecording` skips the navigation guard while `swapping` is set. Nothing checks that `snapshotSide('left'/'right')` are filed under left.id/right.id either.
  evidence: Verification-gap review. store.ts uses `window.api` and zustand; only the pure `swapHandoffEntries` and `restoreFromHandoff` are tested. Covering it needs the swap decision extracted into a pure "swap plan" (entries + skip guard) or a store test harness.

- source_spec: `_bmad-output/implementation-artifacts/spec-compare-same-picture-save-conflict.md`
  summary: Swap carries a side's unsaved drawings across, but the receiving side takes the picture's current annotation version instead of the version those drawings started from, so with the same annotated picture on both sides a pending save conflict can disappear and the next Ctrl+S overwrites silently.
  evidence: Stage resets `leftTokenRef` on recording change and ComparePanel re-reads its token; `drawingHandoff` snapshots carry no version token.

- source_spec: `_bmad-output/implementation-artifacts/spec-compare-same-picture-save-conflict.md`
  summary: After Cancel in the "saved meanwhile" dialog that side can't save the picture in place again (every Ctrl+S re-opens the dialog) until the picture is reopened; consider a "Discard mine and load the saved version" choice.
  evidence: Cancel keeps the old version token and adoption only happens right after the other side saves while this side is clean; needs a UX decision beyond the frozen Save as new / Cancel dialog.

- source_spec: `_bmad-output/implementation-artifacts/spec-projector-pan-pane-size.md`
  summary: Main Stage drawing/pointer maths uses `computeFitScale` (always "contain"-enlarged), but the Stage's `<video>`/`<img>` use `max-width/max-height: 100%` and never grow past natural size, so on media smaller than the pane drawings may not line up with the picture (unverified, medium).
  evidence: drawingEngine.ts `computeFitScale` has no cap at 1; Stage.tsx media styles have no width/height 100%. To verify: open a small (e.g. 320x240) recording on a large stage, draw a rect around a feature, and check that it lines up and stays put on zoom.

- source_spec: none
  summary: BUG-REVIEW.md (2026-12-01) WP-2 DB persistence and concurrency (A-4, E-63, A-50, E-64, A-21/E-18, E-33).
  evidence: Split on 2026-12-01 from the bmad-build run over BUG-REVIEW.md; only WP-1 was built.

- source_spec: none
  summary: BUG-REVIEW.md (2026-12-01) WP-3 PHI leaks under Hide patient names / De-identify (A-11 rest, A-51, A-52, A-53, A-54, A-55, E-65).
  evidence: Split on 2026-12-01 from the bmad-build run over BUG-REVIEW.md; only WP-1 was built.

- source_spec: none
  summary: BUG-REVIEW.md (2026-12-01) WP-4 Electron hardening and untrusted input (A-16, A-44, A-43, V-12, A-56).
  evidence: Split on 2026-12-01 from the bmad-build run over BUG-REVIEW.md; only WP-1 was built.

- source_spec: none
  summary: BUG-REVIEW.md (2026-12-01) WP-5 Import (A-12/E-26, A-13/E-27, E-29, E-66, E-67, E-68, E-69, A-15).
  evidence: Split on 2026-12-01 from the bmad-build run over BUG-REVIEW.md; only WP-1 was built.

- source_spec: none
  summary: BUG-REVIEW.md (2026-12-01) WP-6 Converter, DICOM and ffmpeg (A-9/E-12, A-57, A-58, E-70 to E-75, A-59, A-22, A-28, A-29, E-14, E-13, E-56/E-76, E-57, E-58).
  evidence: Split on 2026-12-01 from the bmad-build run over BUG-REVIEW.md; only WP-1 was built.

- source_spec: none
  summary: BUG-REVIEW.md (2026-12-01) WP-7 Library, scan, recordings and playlists (A-20/E-19/E-20, A-60, A-33, A-41, E-77 to E-80, A-32, A-38, A-39, A-19/E-23, E-24).
  evidence: Split on 2026-12-01 from the bmad-build run over BUG-REVIEW.md; only WP-1 was built.

- source_spec: none
  summary: BUG-REVIEW.md (2026-12-01) WP-8 Renderer drawings, navigation and state (A-61 to A-65, E-81 to E-88, E-54, E-55, V-6).
  evidence: Split on 2026-12-01 from the bmad-build run over BUG-REVIEW.md; only WP-1 was built.

- source_spec: none
  summary: BUG-REVIEW.md (2026-12-01) WP-9 Projector (A-66, A-67, A-68, E-89, E-90, E-91).
  evidence: Split on 2026-12-01 from the bmad-build run over BUG-REVIEW.md; only WP-1 was built.

- source_spec: none
  summary: BUG-REVIEW.md (2026-12-01) WP-10 verification gaps (V-1 to V-4, V-9, V-14 to V-18).
  evidence: Split on 2026-12-01 from the bmad-build run over BUG-REVIEW.md; only WP-1 was built.

- source_spec: none
  summary: BUG-REVIEW.md (2026-12-01) dead-code cleanup (D-1 to D-4) and UI alignment (UI-1, UI-8, UI-9).
  evidence: Split on 2026-12-01 from the bmad-build run over BUG-REVIEW.md; only WP-1 was built.

- source_spec: `_bmad-output/implementation-artifacts/spec-wp-1-partial-files-atomic-writes.md`
  summary: partials.ts persist() writes partial-outputs.json.tmp and renames it without fsync, so after a power loss the registry can be empty or stale and orphan partials (DICOM work folders, intermediates, .part copies) are never swept.
  evidence: Blind-hunter review of WP-1; pre-existing in persist(). dbFile.ts already shows the fsync pattern (nodeDbFileIo.writeAndSync).

- source_spec: `_bmad-output/implementation-artifacts/spec-wp-1-partial-files-atomic-writes.md`
  summary: runExport's wiring of reservePartFolder → withRegisteredPartial → renamePartFolderToFinal (register only the .part, rename before unregister, return the final path) has no test.
  evidence: Verification-gap review of WP-1; export.ts imports ./db (Electron), so covering it needs the sequence extracted from runExport.

- source_spec: `_bmad-output/implementation-artifacts/spec-wp-1-partial-files-atomic-writes.md`
  summary: The capture/annotated-picture .part flow and the in-place re-save temp registration in ipc/library.ts have no test.
  evidence: Verification-gap review of WP-1; Electron IPC module. A shared writeViaPart(path, bytes) helper in partFiles.ts could be tested the way copyViaPart is.
