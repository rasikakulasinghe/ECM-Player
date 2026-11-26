---
title: 'Playlists Manager visual/interaction refresh'
type: 'feature'
created: '2026-11-26'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
context: []
baseline_commit: '407a47a86ea4dd8eeb8c7b2a9f25a4d9789f4861'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The Playlists Manager (`Playlists/index.tsx`, `Playlists/PlaylistTree.tsx`) already has groups and linked folders working functionally, but per the mockup (`resource docs/ECM Player mockup design.html`, "Playlists Manager" screen) its styling is plainer than intended (no visible border on groups, playlist rows don't read as cards, the "+ New playlist" button is accent-green — identical to "▶ Play all", which invites mix-ups), and two mockup-documented interactions are missing entirely: dragging a recording into a different group (today only possible by deleting and re-adding it), and `F2`/`Delete` keyboard shortcuts for the selected playlist.

**Approach:** Restyle the sidebar playlist rows, group rows, and the "+ Group"/"+ Linked folder…" buttons to match the mockup's per-type coloring (purple for groups, amber for linked folders) using the hex values already inline in `PlaylistTree.tsx`; recolor "+ New playlist" off of `.btn-primary` so it no longer twins with "Play all"; add a new `moveItemToGroup` primitive (mirrors the existing `moveItem` up/down primitive) wired to native HTML5 drag-and-drop between recording rows and group rows; add `F2`-renames/`Delete`-deletes for the active playlist, reusing the existing rename input and delete-confirm dialog.

## Boundaries & Constraints

**Always:** Only `recording`-kind rows are draggable, and only when their immediate parent is not a `linked_folder`. Only `group`-kind rows are drop targets. `F2`/`Delete` only act while `tab === 'playlists'`, a playlist is open (`playlistDetail` non-null), and focus isn't in a text input (reuse `isTypingTarget`).

**Never:** No drag-based sibling reordering (up/down buttons keep doing that). No top-level/un-group drop zone, no dragging group/linked-folder rows, no cross-playlist drag. Out of scope (tracked in `deferred-work.md`): nested subfolder display, "NEW"-since-rescan badges, an Undo-after-delete toast, a richer "New playlist from folder…" wizard, a sidebar right-click context menu.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Drag a recording onto a group | Recording dropped on a `group` row, same playlist | Re-parents via `moveItemToGroup`, tree refreshes | N/A |
| Drag a linked-folder recording | Recording's parent is a `linked_folder` | Not `draggable` -- no drag starts | N/A |
| Drop onto a non-group row | Target is `recording`/`linked_folder` | No `drop` handler fires | N/A |
| `F2`/`Delete`, no playlist open or typing | `playlistDetail` null, or focus in a text input | No-op | N/A |

</frozen-after-approval>

## Code Map

- `src/main/playlists.ts:140-166` (`addRecordingToPlaylist`/`addGroup`, both use `nextPosition`) -- add `moveItemToGroup(itemId, newParentGroupId)`: look up the item's `playlist_id`, then `UPDATE playlist_items SET parent_group_id = ?, position = ?`, position via the existing `nextPosition` helper.
- `src/main/ipc/playlists.ts:38-40` (`playlists:moveItem`) -- template for the new `playlists:moveItemToGroup` handler.
- `src/preload/index.ts`, `src/shared/types.ts` (`PreloadApi.playlists`) -- add `moveItemToGroup` binding/type beside `moveItem`.
- `src/renderer/src/state/store.ts:320-323` (`moveItem` action) -- template for a new `moveItemToGroup` action: call the IPC, then `refreshActivePlaylist()`.
- `src/renderer/src/components/Playlists/PlaylistTree.tsx` -- `TreeNode` needs an `insideLinkedFolder: boolean` prop (true only for a `linked_folder`'s own children), threaded through the recursive `children.map`; recording rows get `draggable={!insideLinkedFolder}` + `onDragStart`; group rows get `onDragOver`/`onDrop` (dashed `var(--mark-green)` outline while dragged-over, calling `moveItemToGroup` on drop) and a visible border -- today's `border: isLinked ? '1px solid #4a3d1c' : '1px solid transparent'` leaves groups borderless; give the `isLinked`-false branch a visible border matching its own purple icon color. The "+ Group"/"+ Linked folder…" buttons (`Playlists/index.tsx:162-167`) get the matching purple/amber dashed-border treatment, reusing those same hex values.
- `src/renderer/src/components/Playlists/index.tsx:89-107` (sidebar row map) -- card styling: unselected `background: var(--bg-button)`/`border: 1px solid var(--border)`, selected `background: var(--accent-bg)`/`border: 1px solid var(--accent)`. `:74-76` ("+ New playlist") -- drop `.btn-primary` (green, twins with "▶ Play all" at `:156-158`) for an accent-colored treatment. New `window` keydown listener (same shape as `Stage.tsx:760`'s, not its content) for `F2`/`Delete`, gated per Boundaries.

## Tasks & Acceptance

**Execution:**
- [x] `src/main/playlists.ts`, `src/main/ipc/playlists.ts`, `src/preload/index.ts`, `src/shared/types.ts` -- add `moveItemToGroup` end to end -- backend primitive the drag feature needs
- [x] `src/renderer/src/state/store.ts` -- add `moveItemToGroup` action -- renderer entry point for the new primitive
- [x] `src/renderer/src/components/Playlists/PlaylistTree.tsx` -- `insideLinkedFolder` prop, draggable recording rows, group-row drop targets + hover feedback, group-row border fix -- the drag/re-parent feature plus the group-border styling bug
- [x] `src/renderer/src/components/Playlists/index.tsx` -- sidebar row card styling, "+ New playlist" recolor, "+ Group"/"+ Linked folder…" dashed-border styling, `F2`/`Delete` keydown handling -- the remaining visual + keyboard-affordance scope

**Acceptance Criteria:**
- Given a playlist with a recording at the top level and an existing group, when the user drags that recording onto the group row and drops it, then the recording becomes a child of that group and the tree reflects it without a manual refresh.
- Given a recording whose parent is a linked folder, when the user attempts to drag it, then no drag starts (it is not `draggable`).
- Given the Playlists tab is open with a playlist selected and focus is not in a text field, when the user presses `F2`, then the same inline rename input the "Rename" button opens appears; when the user presses `Delete`, then the same confirm-delete dialog the "Delete" button opens appears.
- Given the Playlists screen is rendered, then a group row has a visible border, the "+ New playlist" button is visually distinct in color from "▶ Play all", and the "+ Group"/"+ Linked folder…" buttons are dashed-bordered in their respective group/linked colors.

## Implementation Notes

- **`insideLinkedFolder` propagation:** made sticky through recursion (`isLinked ? true : insideLinkedFolder`) rather than only checking the immediate parent, so any descendant nested arbitrarily deep under a `linked_folder` stays non-draggable too -- a safe generalization of the spec's "immediate parent" wording, not a deviation (groups can't currently nest inside a `linked_folder` in this data model anyway).
- **"+ New playlist" recolor** added a reusable `.btn-accent` CSS class (mirroring the existing `.btn-primary`/`.btn-danger` pattern in `theme.css`) rather than inline styling.
- **Verification performed:** `npm run typecheck` and `npm run build` both re-run clean, independently of the implementing subagent's own report.
- **Matrix Test Audit:** same situation as `spec-compare-panel-enhancements.md` -- no automated test framework or GUI driver in this repo/environment. The 4 I/O & Edge-Case Matrix rows are covered by the manual checks listed under Verification, but those have not been run against a live Electron window.
- **Review patch round (one loop):** three review layers (Blind Hunter, Edge Case Hunter, Verification Gap) found 9 findings; after triage 5 routed to `patch`, 4 rejected as `false` (pre-existing error-handling convention reused as-is; the whole-playlist-only `Delete`/`F2` scope and the mouse-only drag are both the spec's own explicit intent; the hardcoded border hex matches this file's established semantic-color convention). All 5 patches applied by the original implementation agent and independently verified here: `moveItemToGroup` no longer reorders on a drop onto its own current parent, and now validates the target exists/is a group/shares the playlist; the drag-over highlight no longer flickers across a group row's nested children (`relatedTarget` containment check) and now reliably clears via a window-level `dragend`/`drop` listener; `F2`/`Delete` are now no-ops while `AddVideosModal`/`ExportModal` is open. `npm run typecheck` and `npm run build` both re-run clean after the patch round. See `## Review Triage Log` for full evidence.

## Review Triage Log

- **Dropping a recording back onto its own current parent group's row silently reorders it to the end** -- `medium` -- all three review layers found this independently. `nextPosition` counts the item's own current row among siblings when computing the append position, so re-dropping onto the group the item already belongs to moves it to the end -- a drag interaction producing sibling reordering, directly contradicting the frozen "Never: No drag-based sibling reordering" boundary. Verified by reading `moveItemToGroup`/`nextPosition`. Routed to **patch**.
- **`moveItemToGroup` has no validation that `newParentGroupId` exists, is `group`-kind, or belongs to the same playlist** -- `low` -- not reachable through today's UI (only `group`-kind rows in the single rendered playlist are ever used as `node.id`), but the primitive itself has none of the guards its sibling `addRecordingToPlaylist` has (which throws if the referenced recording doesn't exist) -- a dangling id would orphan the item with no error, and a future group-to-group drag feature would risk a self-referential cycle. Verified by reading the function and comparing to its sibling's validation convention. Routed to **patch**.
- **`dragOver` highlight flickers while dragging over a group row's own nested children** -- `low` -- `onDragEnter`/`onDragLeave` toggle a plain boolean with no depth counter or `relatedTarget` containment check; the group row has several nested interactive children (icon, name, rescan/add/reorder buttons) that each re-trigger enter/leave on the parent. Purely cosmetic -- drop still works regardless. Verified by reading the handlers. Routed to **patch**.
- **No `dragend`-level reset if a drag is aborted or dropped outside any valid target** -- `low` -- the dashed highlight can stay stuck on if `dragleave` doesn't fire for every way a drag can end. Purely cosmetic, self-corrects on the next drag. Verified by reading the handlers (no `onDragEnd` anywhere). Routed to **patch**.
- **`F2`/`Delete` fire while `AddVideosModal` or `ExportModal` is open** -- `medium` -- `isTypingTarget` only excludes `INPUT`/`TEXTAREA`/contentEditable, not buttons or a modal's backdrop; neither modal's open state is checked, so focusing a button inside either and pressing `Delete` pops the whole-playlist delete-confirmation dialog stacked on top of it. Verified by reading `isTypingTarget` and the new keydown handler. Routed to **patch**.
- **`void moveItemToGroup(...)` in `onDrop` has no `.catch`, so an IPC failure shows no user-visible error** -- `false` -- matches the pre-existing, already-established convention for every sibling tree-mutation call in this exact file (`onMoveUp`/`onMoveDown`/`onRemove` all use the identical bare `void actionCall(...)` with no catch/toast); not a problem this diff introduced.
- **Global `Delete` only deletes the whole selected playlist, no per-item keyboard delete** -- `false` -- this is the spec's explicit, frozen intent (`F2`/`Delete` act on the selected playlist, mirroring the mockup's own documented shortcut scope), not a defect.
- **Drag-and-drop re-parenting has no touch/keyboard fallback** -- `false`, out of scope -- the frozen Intent explicitly specifies "native HTML5 drag-and-drop," which is inherently mouse-only, matching the mockup's own identical fidelity; the intent itself excludes this, not just the plan.
- **Group row's new border uses a hardcoded hex (`#3a2f4f`) instead of a CSS variable, "inconsistent" with the sidebar rows in the same diff** -- `false` -- every other type-color in this exact file (group/linked-folder icon colors, linked badge, the new "+ Group"/"+ Linked folder…" button colors) is likewise hardcoded hex, pre-existing and by design; the sidebar's `var(--border)`/`var(--accent-bg)` is unrelated neutral chrome, not the same category of color.

## Design Notes

**Drag-and-drop, not drag-reorder:** native HTML5 drag-and-drop, used only to re-parent a recording into a different group -- sibling order stays on the existing up/down buttons (`ReorderButtons`, untouched). No new drag library.

## Verification

**Commands:**
- `npm run typecheck` -- expected: no new TypeScript errors
- `npm run build` -- expected: electron-vite build succeeds

**Manual checks (if no CLI):**
- Open a playlist with a group and a top-level recording; drag the recording onto the group and confirm it moves there (and stays gone from the top level).
- Confirm a linked folder's own recordings are not draggable.
- Press `F2` and `Delete` with a playlist open and confirm they open the same rename/delete UI as their respective header buttons; confirm both are no-ops when typing in any text field.
- Visually compare the sidebar list, group rows, and the four playlist-detail buttons against the mockup's Playlists Manager screen.
