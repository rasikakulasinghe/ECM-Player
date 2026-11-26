---
title: 'Playlists sidebar right-click context menu'
type: 'feature'
created: '2026-11-27'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
baseline_commit: '67e4dba1c383e80ba5f9af966f9d741440a1c619'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The Playlists Manager sidebar rows (`src/renderer/src/components/Playlists/index.tsx:107-126`) have no right-click affordance. Per the mockup (`resource docs/ECM Player mockup design.html`, Playlists Manager screen's `pl.ctx`/`onCtx`/`cxExport`/`cxRename`/`cxDelete` logic), right-clicking a sidebar playlist row should open a small context menu offering Export…, Rename, and Delete as a shortcut alongside the existing detail-header buttons — reusing those buttons' own actions, not new ones.

**Approach:** Add local menu state to `Playlists/index.tsx`: `{ playlistId, name, x, y } | null`. An `onContextMenu` handler on each sidebar row (`e.preventDefault()`) opens the menu at `e.clientX`/`e.clientY`, clamped so it stays inside the viewport. Render it as a small fixed-position panel styled like `MoreToolsMenu.tsx`'s dropdown (`var(--bg-panel)` background, `var(--border)` border, same `menuItemStyle` look), closing on outside mousedown (same `ref`-based pattern as `MoreToolsMenu.tsx`) or `Escape`. Three items:
- **Export…** — opens the existing `ExportModal` with that row's playlist pre-ticked via `initialPlaylistId`, without touching `activePlaylistId`/`playlistDetail` (the currently-open playlist, if any, is untouched). Requires threading a target id into the existing `exportOpen`/`ExportModal` wiring instead of always deriving it from `playlistDetail?.id`.
- **Rename** — `void selectPlaylist(playlistId)` then `setTitleValue(name); setRenamingTitle(true)`, i.e. exactly what the header's "Rename" button does once that playlist is open.
- **Delete** (styled with `var(--danger-text)`, matching `.btn-danger`) — `void selectPlaylist(playlistId); setConfirmDelete(playlistId)`, i.e. exactly what the header's "Delete" button does.

No new IPC, store methods, or confirm/rename UI — this only adds a second entry point to flows that already exist in this file.

</frozen-after-approval>

## Implementation Notes

- All changes confined to `src/renderer/src/components/Playlists/index.tsx`: added `ctxMenu`/`ctxMenuRef` state + outside-click/Escape-close effect (same pattern as `MoreToolsMenu.tsx`), an `onContextMenu` handler on each sidebar row, a `ctxExportTarget` state to let the menu's Export… pre-tick a playlist in `ExportModal` independently of `playlistDetail`, and the menu's render block (reusing the existing `renamingTitle`/`titleValue`/`confirmDelete` flows for Rename/Delete).
- Added `ctxMenu` to the existing F2/Delete window-keydown handler's bail-out condition (and its effect deps) so that keyboard shortcut doesn't also fire while the context menu is open.
- `npm run typecheck` and `npm run build` both pass clean.
- **Review patch round (one loop):** Blind Hunter found 9 findings; after triage 3 routed to `patch`, 3 rejected as `false`, 3 deferred. All 3 patches applied and re-verified: `npm run typecheck`/`npm run build` re-run clean after the patch round. See `## Review Triage Log` for full evidence.

## Review Triage Log

- **Renaming the already-open playlist via the context menu flickered to the empty state** -- `low-medium` -- `selectPlaylist` unconditionally nulls `playlistDetail` before its async reload, so the rename `<input>` (rendered only inside the `playlistDetail` truthy branch) briefly disappeared even when the target playlist was already open and no reselect was needed. Verified by reading `selectPlaylist` in `store.ts` and the render branch in `index.tsx`. Routed to **patch**: guard the menu's Rename handler with `if (activePlaylistId !== ctxMenu.playlistId) void selectPlaylist(...)`.
- **Delete via the context menu switched the main pane even if the user then clicked Cancel** -- `low` -- the handler called `selectPlaylist` before opening the confirm dialog, but `removePlaylist`/`confirmDelete` never needed the playlist to be selected, so a cancelled delete left the view switched away from whatever the user was previously looking at, unlike Export (which the spec explicitly keeps non-disruptive). Verified by reading `confirmDelete`'s usage and `removePlaylist` in `store.ts`. Routed to **patch**: dropped the unneeded `selectPlaylist` call from the Delete handler.
- **The context menu never showed which playlist it targets** -- `medium` -- neither the menu nor the row gave any visual confirmation of the right-clicked playlist; on a dense list this is ambiguous, and the mockup's own `cxName` explicitly labels the menu. Verified by reading the menu's render block (no use of `ctxMenu.name`) and the mockup's `cx`/`cxName` logic. Routed to **patch**: added a name header inside the menu and a dashed-highlight on the target row while the menu is open.
- **No keyboard path to the new menu (right-click only)** -- `false` -- this matches the deferred-work.md item's own framing ("a shortcut alongside the detail-header buttons") and the mockup's `onCtx`, which is also mouse-only; the header buttons and existing F2/Delete shortcuts remain the keyboard path once a playlist is open. Not a gap in this change's scope.
- **Hardcoded `window.innerHeight - 140` vertical clamp assumes a fixed 3-item menu height** -- `false` -- rejected as low: the menu's three items (Export…/Rename/Delete) are static text that never wraps or changes count, and 140px already gives roughly 26px of headroom over the actual ~114px rendered height, so the scenario the finding describes cannot occur with this menu's fixed content.
- **New spec's frontmatter still said `status: 'in-progress'` while Implementation Notes said the change was finished** -- `false` -- this is the workflow's own Finalize Spec step (not yet reached when the reviewer ran), which is what sets `status: 'done'`; not a defect.
- **Missing ARIA (`role="menu"`/`role="menuitem"`) and focus management on the new menu** -- `low` -- real gap, but `MoreToolsMenu.tsx` (the pattern this change explicitly copies) has the identical gap already; pre-existing across the codebase, not introduced by this change. Deferred.
- **No hover/focus-visible feedback on menu items** -- `low` -- same root pattern as the ARIA gap: `MoreToolsMenu.tsx`'s `menuItemStyle` has no hover state either. Deferred.
- **`tsconfig.web.tsbuildinfo` is tracked in git with no `.gitignore` entry, so it diffs as noise on every build** -- `low` -- confirmed via `git status`/`.gitignore`; pre-existing repo-hygiene issue unrelated to this feature. Deferred.
