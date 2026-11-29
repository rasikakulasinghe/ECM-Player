---
title: 'Do not leave an orphan playlist when New-from-folder fails to link'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** In `NewFromFolderDialog.tsx` `handleCreateNew`, if `createPlaylist` succeeds but linking the folder fails, the empty playlist is left behind under a misleading "Could not create the playlist" toast, and a retry creates a same-named duplicate.

**Approach:** Track the just-created playlist id. If the link fails, remove that playlist (`removePlaylist`) and say so. If removal also fails, say "created, but the folder could not be linked". Link through `window.api.playlists.addLinkedFolder` directly, because the store action also refreshes, and a refresh failure must not cause a good playlist to be deleted. Treat a failure to open the new playlist afterwards separately ("created, but it could not be opened").

</frozen-after-approval>

## Implementation Notes
- `handleCreateNew`: `rollbackId` is set from create until the link succeeds. On failure: `window.api.playlists.remove(rollbackId)` directly, then a best-effort `loadPlaylists()`; the toast says whether the playlist was removed (and names it if it wasn't).
- Link via raw IPC; a result of `added === 0` with skipped items (unreadable folder: main returns this instead of throwing) is treated as a failure. The success toast includes the skipped count.
- A failure to open the playlist after a good link gets one combined toast and a `loadPlaylists()` fallback.
- `handleAddToCurrent`: raw IPC link, then a best-effort refresh (a refresh failure no longer reads as a failed link); `cleanIpcError` text.
- `SidePanel/Lists.tsx` "New playlist from folder" now opens the same `NewFromFolderDialog` (preview plus this rollback) instead of an unguarded inline create→link.

## Review Triage Log

- BH1 unreadable folder returns `{added:0, skipped}` without throwing → orphan kept -- medium, patched.
- BH2 skipped files ignored in toast -- low, patched.
- BH3 store `removePlaylist`'s refresh failure misreports rollback -- medium, patched (raw IPC remove + separate refresh).
- BH4 stale sidebar / unnamed leftover after failed rollback -- low, patched.
- BH5 open failure leaves a half-set store and stale list -- low, patched (`loadPlaylists` fallback).
- BH6 Add-to-current: refresh failure reads as link failure; raw IPC text -- medium, patched.
- BH7 Lists.tsx sibling create→link has no rollback/catch -- medium, patched (routed through the dialog).
- BH8 rollback not atomic; imported recordings remain -- low, rejected: library imports are a harmless, wanted side effect.
- BH9 toasts overwrite each other -- low, patched (combined).
- BH10 `createdId` naming -- low, patched (`rollbackId`).
- BH11 no tests -- rejected (DOM-bound).
