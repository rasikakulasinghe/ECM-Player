- source_spec: `_bmad-output/implementation-artifacts/spec-export-v3-per-playlist-annotations.md`
  summary: Guide §14 "3 · Your data" still can't offer tags or player view settings: the app has neither per-recording tags nor saved per-recording view settings, so there is nothing to export (and Import's "Apply view settings" stays disabled). Build those features first, then add them to the v3 package (annotations, notes, bookmarks and per-playlist self-contained copies have shipped).
  evidence: Narrowed on 2026-11-30 after export v3.

- source_spec: `_bmad-output/implementation-artifacts/spec-db-durability.md`
  summary: No tests show that `scanLibrary`, `runImport`, `migrate`, `moveItem` and `writeSettings` actually run their writes in one transaction, or that import validates before copying.
  evidence: All of these modules import electron, and the repo allows only pure-logic tests. Covering them needs a "write plan" extracted and applied to an injected `Db`.

- source_spec: `_bmad-output/implementation-artifacts/spec-db-durability.md`
  summary: The user guide doesn't yet describe the library-recovery notice, the `.bak` / `.corrupt-<ts>` files kept next to `ecm-player.sqlite` (they hold patient data and are never cleaned up), or Import's "damaged or incomplete" refusal.
  evidence: `resource docs/ECM Player — User Introduction.md` is unchanged by this change.

- source_spec: `_bmad-output/implementation-artifacts/spec-export-correctness-hotspot.md`
  summary: runExport's missing-file exclusion (playlist items, checksums, mediaPatients, missingFiles), its runOrUndo wiring, and dropping the `note != ''` filters have no automated test; only the pure helpers do.
  evidence: Verification-gap review. runExport is fs/DB-bound and the pure-logic-only test policy excludes it; covering it needs per-item serialization extracted into a pure module, or a DB test harness.

- source_spec: `_bmad-output/implementation-artifacts/spec-compare-swap-drawings-travel.md`
  summary: `swapSides` skipping `guardRightDrawings`, and `snapshotSide('left'/'right')` being filed under left.id/right.id, have no test (the rule that `selectRecording` skips the navigation guard while `swapping` is now tested).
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
  summary: BUG-REVIEW.md UI-9 visual checks against the guide pictures (both file-list layouts, Compare open, brightness popover, draw toolbar, forced-colors, first-run tips anchors). UI-1 and UI-8 are built; the app boots with the new top bar, but nobody has compared it with the guide pictures yet. Dead-code cleanup (D-1 to D-3) is done; D-4 (unused DB columns) is left alone on purpose.
  evidence: Split on 2026-12-01 from the bmad-build run over BUG-REVIEW.md; only WP-1 was built.

- source_spec: `_bmad-output/implementation-artifacts/spec-wp-1-partial-files-atomic-writes.md`
  summary: runExport's wiring of reservePartFolder → withRegisteredPartial → renamePartFolderToFinal (register only the .part, rename before unregister, return the final path) has no test.
  evidence: Verification-gap review of WP-1; export.ts imports ./db (Electron), so covering it needs the sequence extracted from runExport.

- source_spec: `_bmad-output/implementation-artifacts/spec-wp-7-library-playlists.md`
  summary: E-80: choosing a file that the library only knows through a linked folder in the compare chooser attaches it to a newly created visit (and maybe patient); "Don't add" later leaves that visit and patient behind.
  evidence: `importFilesIntoLibrary` (diskImport.ts) only registers rows it inserted, so the created visit is never in the borrow registry. A fix needs a registry entry that removes the visit but never the recording.

- source_spec: `_bmad-output/implementation-artifacts/spec-search-tab-videos-not-playing.md`
  summary: The library scan returns a list of skipped and unreadable folders that the app never shows to the user.
  evidence: The scan call in src/renderer/src/state/store.ts ignores the ScanResult, so a folder the scan could not read or match fails silently.

- source_spec: `_bmad-output/implementation-artifacts/spec-file-list-projector-compare-refresh.md`
  summary: Add an automated check for the projector window wiring (freeze on tab leave, replay on load, U/K with nothing selected, blank overlay).
  evidence: Review (verification gap): changing the freeze layout effect or removing did-finish-load replay fails no test; needs an Electron or DOM harness the repo does not have.

- source_spec: `_bmad-output/implementation-artifacts/spec-file-list-projector-compare-refresh.md`
  summary: Show in the main window that the projector is blanked.
  evidence: Review: projectorBlank is read by no component, and blank now persists across file switches.

- source_spec: `_bmad-output/implementation-artifacts/spec-file-list-projector-compare-refresh.md`
  summary: Apply the playback speed setting to the compare right video and the projector videos.
  evidence: Review: playbackRate is set only on the Stage left video, so at other speeds the others drift and re-seek.

- source_spec: `_bmad-output/implementation-artifacts/spec-file-list-projector-compare-refresh.md`
  summary: Keep the projector picture and view when returning to the Video Player tab.
  evidence: Review: the Stage remounts at the start with default view and syncs that to the audience.

- source_spec: `_bmad-output/implementation-artifacts/spec-file-list-projector-compare-refresh.md`
  summary: Make file list cards keyboard-activatable and expose the Ctrl-picked state to assistive technology.
  evidence: Review: role=button items have no onKeyDown; Space falls through to play/pause.

- source_spec: `_bmad-output/implementation-artifacts/spec-file-list-projector-compare-refresh.md`
  summary: Ignore auto-repeat for the U and K keys.
  evidence: Review: holding U opens and closes the projector repeatedly; there is no e.repeat check.

- source_spec: `_bmad-output/implementation-artifacts/spec-repeat-file-arrows-projector-blank.md`
  summary: Extract the Play all queue step rule from the store so `onSelected` pass-through and the shared file-filter wiring can be unit tested.
  evidence: Review (verification gap): `playQueueNext/Prev` now call `onSelected`, but no test covers it; dropping it silently loses play-state carry during Play all.

- source_spec: `_bmad-output/implementation-artifacts/spec-converter-single-source-button.md`
  summary: A converted DICOM series saved to the default destination always goes to `Converted` and says the patient's folder couldn't be written to.
  evidence: `destinationForJob` has no candidate folder for a DICOM item, and `usedFallback` shows that message; now also seen for loose DICOM in a writable folder.
- source_spec: `_bmad-output/implementation-artifacts/spec-converter-single-source-button.md`
  summary: "Copy the disc to this PC first" copies everything in the folder holding the DICOMDIR, not just the listed series.
  evidence: `copyDiscToTemp` copies the root recursively, so a DICOMDIR beside videos or other patient files copies those into temp too.

- source_spec: `_bmad-output/implementation-artifacts/spec-play-modes-auto-advance-ctrl-arrows.md`
  summary: Store wiring for Repeat around Compare and for the `selectionSeq` order before `onSelected` has no test.
  evidence: Deleting the close-time restore, or moving the bump below `onSelected`, leaves all tests passing; the store has no test harness.

- source_spec: `_bmad-output/implementation-artifacts/spec-play-modes-auto-advance-ctrl-arrows.md`
  summary: Guide §12 says opening Compare or clicking another recording stops Play all, but nothing stops it.
  evidence: `stopPlayAll` is called only from the banner, playlist removal and the unsaved-drawings Cancel; predates this change.
