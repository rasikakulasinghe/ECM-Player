- source_spec: none
  summary: Refresh Playlists Manager UI/UX to match the attached mockup (resource docs/ECM Player mockup design.html) — groups, linked-folder badges, reorder/rename affordances, and overall visual styling.
  evidence: Split from a multi-goal intent ("update existing ui/ux and functionalities according to attached software Mockup design"). Playlists Manager already has partial groups/linked-folder support in code, so this is mostly a visual/interaction refresh, but is an independently shippable deliverable from the Video Player and Converter work.

- source_spec: none
  summary: Build the Converter feature end-to-end per the mockup — add-sources flow, output format/preset selection, save-copies path template, de-identify toggle, plus the backing ffmpeg transcode/IPC work.
  evidence: Split from a multi-goal intent ("update existing ui/ux and functionalities according to attached software Mockup design"). Converter is currently a ComingSoon placeholder (src/renderer/src/components/ComingSoon.tsx) with no backend — a ground-up build, not a UI tweak, and independently shippable from the other two goals.

- source_spec: `_bmad-output/implementation-artifacts/spec-video-player-stage-tools.md`
  summary: Add a Draw/Annotate tool on the video stage (pen, line, arrow, circle, rectangle, text, laser, eraser via keys 1-8, Shift for perfect circle/square, Ctrl+Z/Y undo/redo, Ctrl+S saves `<video>_f<frame>_annotated.png`) and rework the Projector window (src/renderer/src/ProjectorWindow.tsx) from its current independent `<video controls>` into a live, undecorated mirror of the main stage's current frame/zoom/drawings, with U to open/close and K to blank/unblank.
  evidence: Split from the "Video Player" goal (resource docs/ECM Player mockup design.html, Keyboard & mouse shortcuts section) for token-budget reasons. Bundled together because drawings must render live on the projector, coupling the two features. Biggest net-new subsystem in the Video Player mockup — needs its own spec.

- source_spec: `_bmad-output/implementation-artifacts/spec-video-player-stage-tools.md`
  summary: Compare-panel enhancements per the mockup — `L` link/unlink the two panes, `[`/`]` to switch the active pane, and `Shift+C` to save both panes as one combined PNG (src/renderer/src/components/ComparePanel.tsx).
  evidence: Split from the "Video Player" goal for token-budget reasons. Compare side-by-side already works; these are incremental additions independent of the stage view/capture tools spec.

- source_spec: `_bmad-output/implementation-artifacts/spec-video-player-stage-tools.md`
  summary: File list panel refresh per the mockup (src/renderer/src/components/FileListPanel.tsx) — add an Echo/Cath study-type filter row, expand the 3 view modes to the mockup's 6 (single/double column, list, small/medium/large icons), add a "Hide file list" toggle, and show the folder path footer. Likely pairs with a general side-panel/title-bar visual pass.
  evidence: Split from the "Video Player" goal for token-budget reasons. Purely additive filters/view-modes and cosmetic polish, independent of the stage view/capture tools spec.

- source_spec: `_bmad-output/implementation-artifacts/spec-video-player-stage-tools.md`
  summary: Restructure Settings (src/renderer/src/components/SettingsModal.tsx) from its current 3 sections (general/shortcuts/about) into the mockup's 5 (General, Playback, Import & export, Keyboard & mouse, About Developer), adding the new General toggles (Hide patient names, Always save captures to the patient's images folder, Text size, File list position) and Playback prefs (picture dwell time during Play All, after-video-ends behavior).
  evidence: Split from the "Video Player" goal for token-budget reasons. The "Always save captures to images folder" toggle in particular needs a per-patient images-folder convention that doesn't exist yet in this codebase (scan.ts treats each assessment folder as flat) — worth resolving together with whoever defines that convention, possibly alongside the deferred Converter work's "Library, under each patient" save-copies scheme.

- source_spec: `_bmad-output/implementation-artifacts/spec-draw-annotate-projector.md`
  summary: Extract the `projector:*` IPC handlers (toggle, setBlank, sync — 5 handlers total) out of `src/main/index.ts` into a dedicated `src/main/ipc/projector.ts`, per AGENTS.md's "one file per IPC domain" convention.
  evidence: Review finding (Blind Hunter) — the original `projector:open` handler was already placed directly in `src/main/index.ts` before this story, so this is a pre-existing deviation that this change grew rather than introduced; not this story's problem to fix, but worth a cleanup pass.

- source_spec: `_bmad-output/implementation-artifacts/spec-draw-annotate-projector.md`
  summary: `recording.kind === 'other'` recordings render as a bare `<video>` element in both `Stage.tsx` and `ProjectorWindow.tsx`; `onLoadedMetadata` never fires for a non-media file, so `mediaSize` stays null and the draw/annotate overlay never appears for that recording kind.
  evidence: Review finding (Edge Case Hunter) — `Stage.tsx` already had the identical `isImage ? <img> : <video>` branching for `recording.kind` before this change, unmodified by this diff; pre-existing gap, not caused by this story.

- source_spec: none
  summary: Refresh Playlists Manager UI/UX to match the attached mockup (resource docs/ECM Player mockup design.html) — groups, linked-folder badges, reorder/rename affordances, and overall visual styling.
  evidence: Split from a combined intent to tackle two deferred-work.md items at once (this item + Compare-panel enhancements). Compare-panel enhancements was picked first as the smaller, more contained piece continuing directly off the just-finished video-stage/projector work; this item remains queued.

- source_spec: `_bmad-output/implementation-artifacts/spec-compare-panel-enhancements.md`
  summary: `saveCapture` (and the new compare-pane single-frame capture path that reuses it) silently overwrites any existing `<stem>_fN.png` with no warning, since the output path depends only on (recordingId, frame). Compare mode makes this easier to hit — the compare dropdown doesn't exclude the recording already open on the main stage, so capturing the same frame number of the same recording from either pane collides.
  evidence: Review finding (Blind Hunter) — confirmed the (recordingId, frame) → path collision is pre-existing `saveCapture` behavior, not introduced by the compare-panel story; this story only added a second caller that can reach it.

- source_spec: `_bmad-output/implementation-artifacts/spec-playlists-manager-refresh.md`
  summary: Linked folders in the Playlists Manager mockup show nested subfolder structure as their own indented, read-only rows (thin yellow-outline folder icon) instead of flattening everything into one list. Needs a `PlaylistItemKind`/data-model change (or a rendering-only grouping pass) plus backend support — bigger than a visual tweak.
  evidence: Found reading the mockup's Playlists Manager screen for the refresh spec; current `PlaylistItemNode`/`buildTree` has no subfolder concept, only `recording`/`group`/`linked_folder`.

- source_spec: `_bmad-output/implementation-artifacts/spec-playlists-manager-refresh.md`
  summary: Files inside a linked folder that were indexed by a rescan after the folder was first linked show a green "NEW" badge in the mockup. Needs new tracking (e.g. an `added_at` or "since last rescan" flag per playlist item) — a backend/DB change, not styling.
  evidence: Found reading the mockup's Playlists Manager screen; no such tracking exists today, `rescanLinkedFolder` just re-syncs flatly.

- source_spec: `_bmad-output/implementation-artifacts/spec-playlists-manager-refresh.md`
  summary: Deleting a playlist in the mockup shows a 6-second bottom "Undo" toast that restores it, instead of today's permanent delete-after-confirm. Doable by caching the full `PlaylistDetail` client-side and recreating it via existing `createPlaylist`/`addGroup`/`addLinkedFolder`/`addRecordingToPlaylist` calls, but reconstructing nested structure/order correctly is real work, not a styling pass.
  evidence: Found reading the mockup's Playlists Manager screen; current delete is immediate and irreversible.

- source_spec: `_bmad-output/implementation-artifacts/spec-playlists-manager-refresh.md`
  summary: "New playlist from folder…" in the mockup opens a dialog showing the resolved path with a Change… button, found-file count, a de-dup note, a generated-name preview, and either a "New playlist" or (if a playlist is already open) an "Add to current playlist" button — richer than today's one-shot folder-picker-then-create flow.
  evidence: Found reading the mockup's Playlists Manager screen; current `handleNewFromFolder` in `Playlists/index.tsx` just picks a folder and immediately creates+links it.

- source_spec: `_bmad-output/implementation-artifacts/spec-playlists-manager-refresh.md`
  summary: The mockup has a right-click context menu on sidebar playlist rows (Export…, Rename, Delete) as a shortcut alongside the detail-header buttons.
  evidence: Found reading the mockup's Playlists Manager screen; today those actions are only reachable via the detail-pane header buttons (plus the new F2/Delete keys from the refresh spec).

- source_spec: `_bmad-output/implementation-artifacts/spec-playlists-sidebar-context-menu.md`
  summary: The new Playlists sidebar context menu (and `MoreToolsMenu.tsx`, the dropdown pattern it reuses) has no `role="menu"`/`role="menuitem"` ARIA semantics and doesn't move focus into the menu on open or restore it to the triggering row on close.
  evidence: Review finding (Blind Hunter) — confirmed `MoreToolsMenu.tsx` has the identical gap already, so this is a pre-existing pattern this change reused rather than introduced; worth a focus-management pass across both menus together.

- source_spec: `_bmad-output/implementation-artifacts/spec-playlists-sidebar-context-menu.md`
  summary: Neither the new Playlists sidebar context menu nor `MoreToolsMenu.tsx`'s `menuItemStyle` has a hover/focus-visible state, so mouse users get no feedback about which item they're about to click until the click lands.
  evidence: Review finding (Blind Hunter) — confirmed `menuItemStyle` in `MoreToolsMenu.tsx` has the same gap; a shared hover style for this dropdown-menu-item pattern would fix both at once.

- source_spec: none
  summary: `tsconfig.web.tsbuildinfo` is a committed, tracked file that changes on every `npm run build`/`typecheck`, showing up as unrelated diff noise in every feature's changes going forward. Add `*.tsbuildinfo` to `.gitignore` and untrack the file.
  evidence: Review finding (Blind Hunter) on this story — confirmed via `git status`/`.gitignore` that the file is tracked with no ignore entry; unrelated to this story's feature, a repo-hygiene chore.

- source_spec: `_bmad-output/implementation-artifacts/spec-file-list-panel-refresh.md`
  summary: Stage.tsx's own header/secondary toolbar row (Brightness/Full screen/Save frame/Draw/Projector/More tools, around the former line 1253) doesn't wrap or clip cleanly at reduced Stage widths — at some window sizes its buttons visually overlap the adjacent FileListPanel's header row instead of wrapping within Stage's own box, making FileListPanel's "Hide file list" button unreachable by a click at its expected position.
  evidence: Found live while manually verifying the file-list-panel-refresh story in the running app. Confirmed via DevTools that FileListPanel's own elements render with correct, non-overlapping geometry; the overlap is Stage.tsx's toolbar row painting past its own bounds, a pre-existing gap this story's panel-visibility fix (adding `minWidth: 0` to Stage.tsx's flex containers) exposed but didn't cause.

- source_spec: `_bmad-output/implementation-artifacts/spec-file-list-panel-refresh.md`
  summary: Toggle-style buttons across the app (FileListPanel's new layout/size/study-type/kind pills, the original pre-existing filter buttons, SettingsModal's section tabs) show active/selected state via background-color change alone, with no `aria-pressed`/`aria-current` and fairly low color contrast — no non-color signal for screen-reader or low-vision users.
  evidence: Review finding (Blind Hunter) on this story — confirmed the identical color-only pattern already existed in this file's pre-diff filter buttons and in `SettingsModal.tsx`'s tabs, so this is a repo-wide convention this story continued rather than introduced; worth a shared fix across all toggle-button instances at once.

- source_spec: `_bmad-output/implementation-artifacts/spec-mockup-parity-full-app.md`
  summary: Converter's in-memory job queue (`queue`/`sourcesByKey`/`allSources` in `src/main/converter.ts`) grows unbounded for the app process's lifetime — finished/errored/canceled jobs are never trimmed, bloating memory and the persisted `converter_queue_state` settings blob over a long session.
  evidence: Review finding (Blind Hunter) — real but needs a retention-policy decision (how many finished jobs to keep, interaction with the resume-after-restart banner) rather than a one-line fix; unlikely to bite in normal (periodically-restarted) desktop use.

- source_spec: `_bmad-output/implementation-artifacts/spec-mockup-parity-full-app.md`
  summary: Three near-duplicate "probe + thumbnail + insert recording row" implementations now exist (`src/main/recordings.ts`'s `ensureRecordingForFile` and `insertRecordingForAssessment`, plus `src/main/import.ts`'s `importRecordingFile`) with no shared helper — a future fix to one (e.g. probe error handling) won't propagate to the others.
  evidence: Review finding (Blind Hunter) — pre-existing duplication (2 of 3 sites) worsened to 3 by this story's Converter library-link fix; a real consolidation touches all three call sites and is a refactor, not a scoped patch.

- source_spec: `_bmad-output/implementation-artifacts/spec-mockup-parity-full-app.md`
  summary: No automated/scripted test exists for any of this spec's I/O & Edge-Case Matrix rows (search empty/typed query, converter unsupported preset/incompatible source, import checksum mismatch/patient collision, relink missing folder) — coverage relies entirely on the spec's manual verification checklist.
  evidence: Review finding (Blind Hunter), explicitly raised to and accepted by the human during this story's verification pass: deliberate choice consistent with the project's pre-existing convention of having no test framework anywhere in its history (confirmed: no test script, no jest/vitest config, no `*.test.*`/`*.spec.*` files).
