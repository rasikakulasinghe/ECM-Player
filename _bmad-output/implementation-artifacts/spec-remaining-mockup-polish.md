---
title: 'Remaining mockup-parity polish: Playlists Manager read-only/NEW/Undo/preview, menu & toggle accessibility, backend robustness fixes'
type: 'feature'
created: '2026-11-27'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
context: []
baseline_commit: 'e70a5d255bca5858bb2b99c9ab531e0253a29a26'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** After the mockup-parity-full-app spec shipped, 13 smaller gaps remain between the app and `resource docs/ECM Player mockup design.html` / the reference screenshot, all previously captured as review findings in `deferred-work.md`: (A) Playlists Manager — auto-discovered nested linked-folder rows aren't read-only yet, rescanned-in files show no "NEW" badge, playlist deletion has no Undo, and "New playlist from folder…" is a one-shot action with no preview dialog; (B) menus (`MoreToolsMenu.tsx`, the Playlists sidebar context menu) lack ARIA semantics/focus management/hover feedback, and toggle-style buttons signal active state via color alone; (C) six backend findings — `projector:*` IPC handlers still live in `src/main/index.ts` instead of their own domain file, a dead `kind === 'other'` draw-overlay branch, three capture handlers that silently overwrite same-named files, a Stage.tsx toolbar row that overflows onto FileListPanel at narrow widths, an unbounded Converter job queue, and triplicated probe+thumbnail logic across 3 call sites.

**Approach:** Fix all 13 in the existing conventions — sql.js additive migration via `rebuildTable` for the one schema change, `window.api`/`PreloadApi`/`ipc/*.ts` for any new IPC, existing zustand store actions for Undo reconstruction, and promoting the duplicated inline menu-item style to one shared CSS class. No new dependencies, no network calls.

## Boundaries & Constraints

**Always:**
- A `linked_folder` playlist item that was auto-discovered by recursing into an already-linked folder (not the top-level folder the user explicitly linked) renders read-only in `PlaylistTree.tsx`: no rename, drag, or individual-remove affordance — only the top-level linked folder's own remove/rescan actions apply.
- New `added_at` column on playlist items is set only when `syncFolderChildren` inserts a row during a *rescan* of an already-linked folder, never during the initial `addLinkedFolder` call.
- NEW badge clears the first time the user selects/opens the playlist containing that item (one-time "seen" clear on `selectPlaylist`, not on next rescan).
- Undo reconstruction reuses existing store actions only (`createPlaylist`, `addGroup`, `addLinkedFolder`, `addRecordingToPlaylist`) in original depth-first order — no new bulk-restore IPC path.
- `probeAndThumbnail(filePath, kind)` extraction in `recordings.ts` touches only the duplicated probe+thumbnail block; each of the 3 call sites keeps its own INSERT/conflict/assessment-linking logic and `import.ts`'s try/catch wrapping unchanged.
- Converter queue trimming happens only inside `enqueue()`, prunes only `done`/`skipped`/`canceled` jobs beyond the most recent 50, and never touches `error`-status jobs.
- The new shared menu-item CSS class (hover/focus-visible) and ARIA roles (`role="menu"`/`"menuitem"`, focus move on open, focus restore on close) apply identically to both `MoreToolsMenu.tsx` and the Playlists sidebar context menu.
- `aria-pressed` goes on `FileListPanel.tsx`'s `PillButton`/`FilterButton` only (layout, size, studyType, kind filters). `SettingsModal.tsx`'s section tab bar gets `role="tablist"`/`role="tab"`/`aria-selected` instead — correct semantics for a tab strip, not `aria-pressed`.
- Fix the `kind === 'other'` draw-overlay branch defensively in both `Stage.tsx` and `ProjectorWindow.tsx` (render a placeholder box instead of assuming `<video>`), even though no current ingestion path inserts a `kind: 'other'` recording row today — cheap (~10 lines, 2 files) and keeps the renderer consistent with the type system.

**Never:**
- Never add `aria-pressed` to FileListPanel's "Hide file list" button — it is a momentary action, not a persistent toggle.
- Never extend this spec to `TabBar.tsx`/`SideRail.tsx`'s active-state styling (same color-only pattern, but outside this spec's named scope) — append a new `deferred-work.md` entry for it instead of touching those files here.
- Never unify the 3 probe/insert call sites' INSERT statements themselves — only the shared probe+thumbnail block is extracted.
- Never attempt real conflict resolution for Undo when underlying files changed during the 6-second window — best-effort recreation via the normal store actions is acceptable; a partial-failure toast is enough.
- Never add any network call, telemetry, or analytics anywhere in this work (project-wide policy).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Rescan adds files to linked folder | User clicks Rescan on an already-linked folder; new files found on disk | New playlist_items get `added_at` = now; render with green "NEW" badge | N/A |
| View clears NEW badge | User selects the playlist containing NEW-badged items | Badge disappears after this one view | N/A |
| Delete playlist, Undo within 6s | User deletes a playlist, clicks Undo before the toast expires | Playlist and its full nested structure (groups, linked folders, recordings) recreated in original order | Partial-failure leaves whatever was restored and shows an error toast |
| Delete playlist, Undo expires | User deletes a playlist, lets the 6s toast expire | Deletion stays permanent (unchanged from today) | N/A |
| New-from-folder preview | User picks a folder in the new dialog | Dialog shows resolved path + Change…, media file count, count already in library, editable name field | Folder with 0 media files still shows the dialog (count 0), Create stays enabled |
| New-from-folder, playlist already open | Same as above, with an active playlist selected | Dialog offers "Add to current playlist" alongside "New playlist" | N/A |
| Duplicate capture filename | `saveCapture`/`saveAnnotatedFrame`/`saveCompareFrame` targets a `(recordingId, frame)` already on disk | Saved as `<stem>_fN (2).png` (next free suffix), never overwrites | N/A |
| Narrow Stage width | Window resized narrow enough that Stage's toolbar buttons exceed its width | Toolbar scrolls horizontally inside its own row; never paints over FileListPanel | N/A |
| Converter queue growth | 51st+ finished/skipped/canceled job enqueued | Oldest such jobs beyond the most recent 50 pruned from `queue` and persisted state | `error`-status jobs are never pruned |

</frozen-after-approval>

## Code Map

- `src/shared/types.ts:192-208` -- `PlaylistItemKind`/`PlaylistItemNode`; add nullable `addedAt`.
- `src/main/db.ts:52-62,182-195` -- `PLAYLIST_ITEMS_COLUMNS`, `rebuildTable`/`hasDanglingForeignKey`; additive-migration pattern for the new `added_at` column.
- `src/main/playlists.ts:231-296` -- `syncFolderChildren` already recurses into subfolders and inserts nested `linked_folder` items; thread an `isInitialLink: boolean` to gate `added_at`, and a `topLevel: boolean` (or reuse recursion depth) to mark auto-discovered rows read-only downstream.
- `src/renderer/src/components/Playlists/PlaylistTree.tsx:37-264` (esp. `:127,166-189,214-218,250-259`) -- `TreeNode` recursion and existing `linked_folder` yellow styling; add a read-only flag (reuse the existing `insideLinkedFolder`-style threading) that hides rename/drag/remove for nested auto-discovered rows.
- `src/main/ipc/playlists.ts:1-77` -- handler registration pattern; add `playlists:previewFolder` (read-only recursive media count + dedup count via `classify()` in `src/main/mediaTypes.ts`).
- `src/renderer/src/state/store.ts:369-428` -- `createPlaylist`/`removePlaylist`/`selectPlaylist`/`refreshActivePlaylist`/`addLinkedFolder`/`addGroup`/`addRecordingToPlaylist` — reuse for Undo and the new dialog; add one-time NEW-badge clear inside `selectPlaylist`.
- `src/renderer/src/components/Playlists/index.tsx:97-105,~350` -- `handleNewFromFolder` (replace with new dialog launch), delete-confirm call site (replace confirm with optimistic delete + Undo toast).
- New `src/renderer/src/components/Playlists/NewFromFolderDialog.tsx` -- path + Change…, preview counts, name field, New/Add-to-current button.
- `src/renderer/src/components/MoreToolsMenu.tsx:37,46-101` -- dropdown open state, items, `menuItemStyle`; add ARIA roles, focus move/restore, hover class.
- `src/renderer/src/components/Playlists/index.tsx:16-24,58-71,141-154,273-335` -- `ctxMenuItemStyle` (byte-identical duplicate of `menuItemStyle`), existing Escape/outside-click (more complete than MoreToolsMenu's — use as the template), context-menu trigger row.
- `src/renderer/src/components/FileListPanel.tsx:65-138,298-324` -- `PillButton`/`FilterButton` shared components; add `aria-pressed={active}` + a non-color active signal inside these two components (fixes layout/size/studyType/kind toggles at once).
- `src/renderer/src/components/SettingsModal.tsx:115-133` -- section tab bar; add `role="tablist"`/`"tab"`/`aria-selected`.
- `src/main/index.ts:9-17,51-84,88-113` -- `projector:*` state/window/handlers to extract; match `src/main/ipc/converter.ts:14`'s `registerXHandlers(getWindow: () => BrowserWindow | null)` pattern into new `src/main/ipc/projector.ts`, registered from `src/main/ipc/index.ts`.
- `src/renderer/src/components/Stage.tsx:187` / `src/renderer/src/ProjectorWindow.tsx:69` -- `isImage = kind === 'image'`; add an explicit placeholder render for `kind === 'other'` instead of falling into the `<video>` branch.
- `src/main/ipc/library.ts:85-99,101-115,118+` -- `saveCapture`/`saveAnnotatedFrame`/`saveCompareFrame`; add a shared `uniqueOutputPath(dir, stem, suffix, ext)` helper used by all three.
- `src/renderer/src/components/Stage.tsx:1165` -- toolbar row (`height: 52`, `flex: 'none'`, no wrap/overflow); add `overflowX: 'auto'`.
- `src/main/converter.ts:44-51,210-241` -- `queue`/`enqueue()`; trim retained finished/skipped/canceled jobs to 50 before appending new ones, rebuild `sourcesByKey`/`allSources` to match.
- `src/main/recordings.ts:55-84,91-123` / `src/main/import.ts:199-234` -- extract shared `probeAndThumbnail(filePath, kind)` from the two byte-identical blocks; call it from `import.ts` too, keeping its try/catch wrapper.

## Tasks & Acceptance

**Execution:**
- [x] `src/shared/types.ts`, `src/main/db.ts` -- add nullable `added_at` to playlist items via `rebuildTable` migration -- backing field for the NEW badge
- [x] `src/main/playlists.ts` -- gate `added_at` on rescan-only inserts in `syncFolderChildren`; mark auto-discovered nested `linked_folder` rows read-only -- items 1 & 2
- [x] `src/renderer/src/components/Playlists/PlaylistTree.tsx` -- render NEW badge from `addedAt`; suppress rename/drag/remove on read-only nested rows -- items 1 & 2
- [x] `src/renderer/src/state/store.ts` -- clear `added_at` (one-time) on `selectPlaylist`; add Undo-capable delete (snapshot + 6s-windowed restore via existing create/add actions) -- items 2 & 3
- [x] `src/renderer/src/components/Playlists/index.tsx` -- wire delete to the Undo toast; replace `handleNewFromFolder` with the new dialog -- items 3 & 4
- [x] `src/main/ipc/playlists.ts`, `src/shared/types.ts` (PreloadApi), `src/preload/index.ts` -- add `playlists:previewFolder` read-only counter IPC -- item 4
- [x] `src/renderer/src/components/Playlists/NewFromFolderDialog.tsx` (new) -- path/Change…/counts/name/New-or-Add-to-current -- item 4
- [x] `src/renderer/src/components/MoreToolsMenu.tsx`, `src/renderer/src/components/Playlists/index.tsx` -- `role="menu"`/`"menuitem"`, focus move on open + restore on close, shared `.menu-item` hover/focus-visible CSS class -- accessibility items 1 & 2
- [x] `src/renderer/src/components/FileListPanel.tsx` -- `aria-pressed` + non-color active signal on `PillButton`/`FilterButton` -- accessibility item 3
- [x] `src/renderer/src/components/SettingsModal.tsx` -- `role="tablist"`/`"tab"`/`aria-selected` on the section tab bar -- accessibility item 3
- [x] `src/main/ipc/projector.ts` (new), `src/main/ipc/index.ts`, `src/main/index.ts` -- extract `projector:*` handlers -- backend item 1
- [x] `src/renderer/src/components/Stage.tsx`, `src/renderer/src/ProjectorWindow.tsx` -- placeholder render for `kind === 'other'` -- backend item 2
- [x] `src/main/ipc/library.ts` -- shared `uniqueOutputPath` helper across the 3 capture handlers -- backend item 3
- [x] `src/renderer/src/components/Stage.tsx` -- `overflowX: 'auto'` on the toolbar row -- backend item 4
- [x] `src/main/converter.ts` -- trim finished/skipped/canceled jobs to 50 in `enqueue()` -- backend item 5
- [x] `src/main/recordings.ts`, `src/main/import.ts` -- extract shared `probeAndThumbnail` -- backend item 6

**Acceptance Criteria:**
- Given a linked folder with subfolders, when viewed in Playlists Manager, then only the top-level linked folder row offers rename/remove — nested auto-discovered subfolder rows are read-only.
- Given a rescan that finds new files in an already-linked folder, when the tree re-renders, then only the newly-inserted items show a NEW badge, and the badge clears after the playlist is next selected.
- Given a deleted playlist, when Undo is clicked within 6 seconds, then the playlist and its nested structure reappear in their original order; when the toast expires unclicked, the deletion remains permanent.
- Given "New playlist from folder…" is clicked and a folder chosen, then a dialog shows the path, media count, already-in-library count, and an editable name, offering "Add to current playlist" only when a playlist is active.
- Given either menu is open, when Tab/Arrow keys are used, then focus stays trapped in the menu and returns to the triggering control on close; both menus share identical hover-state styling.
- Given any FileListPanel layout/size/studyType/kind toggle, then its `aria-pressed` matches its visual active state; given SettingsModal's tab bar, then it exposes `role="tablist"`/`"tab"`/`aria-selected` instead.
- Given the app starts, then `src/main/index.ts` no longer registers any `projector:*` handler directly — all live in `src/main/ipc/projector.ts`.
- Given a capture is saved twice for the same recording+frame, then the second save lands at a new, non-colliding filename.
- Given the Stage window is narrowed below its toolbar's natural width, then the toolbar scrolls within its own row instead of overlapping FileListPanel.
- Given more than 50 finished/skipped/canceled Converter jobs have run in a session, then only the most recent 50 remain in `queue` and the persisted state, while any `error` jobs remain untouched.

## Implementation Notes

- All 16 tasks implemented as specified; `npm run typecheck` and `npm run build` both verified clean by the coordinating session (not just the implementation subagent's self-report).
- `added_at` added via a plain `ALTER TABLE ADD COLUMN` (not a `rebuildTable` rewrite) — run before any `rebuildTable()` call in `migrate()` since that path does `INSERT INTO ... SELECT *` and needs matching old/new column counts.
- `probeAndThumbnail` extraction also benefited `import.ts`'s `importRecordingFile`, which previously had its own separate, slightly different probe block — now shares the same helper while keeping its own try/catch ("keep file even if probing fails") wrapper.
- Unplanned but necessary follow-on fix: making Stage's toolbar row and `MoreToolsMenu`'s dropdown anchor `overflowX: 'auto'` also makes the browser compute `overflow-y: auto` (CSS overflow spec), which would have clipped the Brightness popover and the More-tools dropdown (both render inside that row). Both were repositioned from `position: absolute; top: 100%` to `position: fixed` with coordinates from `getBoundingClientRect()` to escape the new clipping — not in the spec's literal wording, but required for the toolbar-overflow fix not to silently break two existing features.
- Scope explicitly left out, matching the spec's "Never" list: `TabBar.tsx`/`SideRail.tsx` active-state styling (filed as its own new `deferred-work.md` entry instead); `src/renderer/src/components/SidePanel/Lists.tsx`'s own separate one-shot "new playlist from folder" / permanent-delete flow (untouched — spec's Code Map scoped the Undo/dialog work to `Playlists/index.tsx` only).
- No in-app/Electron runtime click-through was performed in this environment (no display available); the manual-check list below is unexercised pending a human (or browser-driven) pass.
- I/O & Edge-Case Matrix rows have no automated test coverage, consistent with this project's pre-existing, previously-accepted convention of no test framework anywhere in its history (no test script, no jest/vitest config, no `*.test.*`/`*.spec.*` files) — same precedent recorded in `spec-mockup-parity-full-app.md`. Coverage relies on the manual checks below.
- **Review pass 1** (Blind Hunter, Edge Case Hunter, Verification Gap) found 18 findings total; see `## Review Triage Log`. 11 routed to `patch` and were fixed by the implementation agent in a follow-up round (all independently re-verified against the resulting code by the coordinating session, not just the subagent's self-report): recording rows inside linked folders no longer expose reorder/remove controls; both menus' ArrowUp/Shift+Tab no longer land one item short when focus starts untracked; `uniqueOutputPath` is capped at 1000 attempts and now reserves its returned path (via a module-level `Set`, released in `finally`) so concurrent captures can't collide; `showUndoToast` compares by a unique id instead of message text; `deletePlaylistWithUndo` and `restorePlaylistFromSnapshot` now catch and report failures instead of rejecting silently or showing misleading wording; `restorePlaylistItems` now records a `failures` entry for any unmatched item shape instead of silently dropping it; `NewFromFolderDialog`'s create/add-to-current handlers and its preview-loading effect now catch and surface errors; the duplicated "can't be previewed" placeholder was extracted into a shared `UnpreviewablePlaceholder.tsx`; and `App.tsx` now renders the plain toast and the undo toast simultaneously instead of the undo toast suppressing the plain one. 4 findings routed to `deferred-work.md` (a 4th probe/thumbnail duplicate site in `scan.ts`, two test-coverage gaps, and `NewFromFolderDialog`'s own dialog-level ARIA/focus gap — out of this spec's named accessibility scope). 3 findings were rejected with evidence (one because the "fix" would mean editing this spec's own frozen Boundaries; two as low-severity with non-trivial fixes, matching this codebase's existing synchronous-directory-walk convention).
- `npm run typecheck` and `npm run build` re-verified clean after the patch round.

## Review Triage Log

Pass 1 (Blind Hunter, Edge Case Hunter, Verification Gap — all 3 layers run against the full implementation diff):

- **PlaylistTree.tsx recording rows bypass read-only** (Blind Hunter + Edge Case Hunter, same root cause) — verdict: `medium`. Verified: the `kind === 'recording'` branch (line 94) returns before `readOnly` is computed (line 143) and unconditionally renders `<ReorderButtons {...reorderProps} />` (line 133), even though the same branch already disables `draggable` via `insideLinkedFolder` (line 100). A recording auto-discovered inside a linked folder keeps working move/remove controls. → **patch**.
- **Menu ArrowUp off-by-one at currentIndex === -1** (MoreToolsMenu.tsx + Playlists/index.tsx, shared root cause) — verdict: `low`. Verified: `(currentIndex - 1 + items.length) % items.length` with `currentIndex === -1` resolves to `items.length - 2`, not `items.length - 1`. Low real-world reach (focus is always moved onto a tracked item on open), but the fix is a one-line special case in both files. → **patch**.
- **`uniqueOutputPath` has no iteration cap** (Blind Hunter) — verdict: `low`. Verified: the `for (;;)` loop in `src/main/ipc/library.ts` has no upper bound. → **patch**.
- **Capture handlers' check-then-write race** (Blind Hunter + Edge Case Hunter) — verdict: `medium`. Verified: `uniqueOutputPath`'s `existsSync` check and the caller's `await writeFile(...)` aren't atomic; two near-simultaneous captures for the same recording+frame can resolve to the same "free" path, defeating this spec's own AC ("the second save lands at a new, non-colliding filename"). → **patch**.
- **`showUndoToast` keys its dismiss timer off message text, not an id** (Blind Hunter + Edge Case Hunter) — verdict: `medium`. Verified in `store.ts:414-419`: `get().undoToast?.message === message`. Deleting two identically-named playlists (e.g. two never-renamed "New playlist" defaults) within 6s lets the first timer dismiss the second's still-valid toast early. → **patch**.
- **`deletePlaylistWithUndo` has no try/catch around `removePlaylist`** (Edge Case Hunter) — verdict: `medium`. Verified in `store.ts:452`: a thrown error rejects silently since callers use `void deletePlaylistWithUndo(...)`, leaving the user with no feedback. → **patch**.
- **`restorePlaylistItems` silently drops unmatched item shapes** (Blind Hunter + Edge Case Hunter) — verdict: `medium`. Verified: a `recording` item with null `recording`, or a `linked_folder` item with a falsy `folderPath`, matches none of the `if`/`else if` branches and is never pushed to `failures` — an Undo-restore can lose structure while still reporting a clean "Restored" toast. → **patch**.
- **`restorePlaylistFromSnapshot`'s toast doesn't distinguish total vs. partial failure** (Edge Case Hunter + Verification Gap "Other findings") — verdict: `medium`. Verified in `store.ts:461-476`: if `createPlaylist` itself throws, the catch still produces "Restored "X" with 1 issue" even though nothing was recreated. → **patch**.
- **`NewFromFolderDialog.tsx` has no error handling** (Blind Hunter + Edge Case Hunter) — verdict: `medium`. Verified: `handleCreateNew`/`handleAddToCurrent` have no catch (an `addLinkedFolder` failure after a successful `createPlaylist` leaves an orphaned empty playlist with no feedback), and the preview `useEffect`'s `.then(...)` has no `.catch` (a failure leaves the dialog stuck on "Scanning folder…"). Inconsistent with this same diff's catch+toast pattern elsewhere. → **patch**.
- **Duplicate "can't be previewed" placeholder** (Blind Hunter) — verdict: `low`. Verified: identical SVG+copy block in `Stage.tsx` and `ProjectorWindow.tsx`, the one pair of new UI elements in this diff not deduplicated (unlike the `.menu-item` CSS extraction done elsewhere in the same diff). → **patch**.
- **App.tsx toast/undo-toast collision** (Edge Case Hunter + Verification Gap "Other findings") — verdict: `medium`. Verified: `{undoToast ? (...) : toast ? (...) : null}` means a `showToast(...)` call made while an undo toast is visible is never shown, and its own 2500ms timer still clears it. → **patch**.
- **Converter `trimFinishedJobs` only runs at `enqueue()`, not mid-batch** (Blind Hunter) — verdict: `low`. Not an oversight: the spec's frozen Boundaries explicitly state trimming happens only inside `enqueue()` ("avoids interfering with an in-progress or about-to-resume batch"), a deliberate planning-time decision. Rejected — fix would mean editing this build's own frozen spec.
- **`previewFolder` is a fully synchronous, uncapped recursive walk** (Blind Hunter) — verdict: `low`. Real, but matches this codebase's pre-existing convention of synchronous directory walks (`scan.ts`, `syncFolderChildren`), unlikely to be hit picking one new-playlist folder rather than a whole library, and a correct fix needs genuine async-chunking/cancellation complexity. Rejected per the low-and-nontrivial-fix rule.
- **`previewFolder` can't distinguish a vanished/unreadable folder from an empty one** (Blind Hunter) — verdict: `low`. Real but narrow (folder must disappear between the native picker and the IPC call); fix needs a new result field plus UI branching. Rejected per the low-and-nontrivial-fix rule.
- **`src/main/scan.ts`'s library-scan path still has its own separate, diverging probe+thumbnail implementation** (Verification Gap, pre-verified, filed `defer`) — a 4th duplicate site beyond the 3 this spec named (`ensureRecordingForFile`, `insertRecordingForAssessment`, `importRecordingFile`); pre-existing, outside this spec's named scope. → **defer**.
- **No automated test for the Converter retention invariant** (`error` jobs never pruned) (Verification Gap, pre-verified, filed `defer`) — consistent with the project's pre-existing no-test-framework convention. → **defer**.
- **No automated test for the Undo/restore round-trip** (Verification Gap, pre-verified, filed `defer`) — distinct from the specific silent-item-drop bug patched above; this is the general test-coverage gap. → **defer**.
- **`NewFromFolderDialog.tsx` lacks dialog ARIA/focus/Escape handling** (Blind Hunter) — verdict: `medium`. Real, but this spec's frozen Intent scoped the accessibility goal specifically to "menus (MoreToolsMenu.tsx, the Playlists sidebar context menu)" and "toggle-style buttons" — modals were never named as part of the accessibility problem. → **defer** (intent itself excludes it, not just the Boundaries section).

## Verification

**Commands:**
- `npm run typecheck` -- expected: no new type errors
- `npm run build` -- expected: clean build

**Manual checks (if no CLI):**
- Playlists Manager: link a folder with nested subfolders, rescan after adding a file, verify read-only nested rows + NEW badge + badge-clear-on-select; delete a playlist and click Undo within 6s; run "New playlist from folder…" against an empty folder and a folder with existing-in-library files.
- Open both `MoreToolsMenu` and the Playlists sidebar context menu with keyboard only; verify Tab/Arrow navigation, Escape, and focus restore; verify hover highlight on both.
- Toggle every FileListPanel pill/filter and inspect `aria-pressed` in DevTools; open Settings and inspect the tab bar's ARIA attributes.
- Resize the main window narrow and confirm Stage's toolbar scrolls instead of overlapping FileListPanel.
- Save the same capture/annotated-frame/compare-frame twice and confirm the second file doesn't overwrite the first.
- Run a Converter batch, let 50+ jobs finish, and confirm old finished jobs are pruned from the queue panel while any errored job stays visible.
