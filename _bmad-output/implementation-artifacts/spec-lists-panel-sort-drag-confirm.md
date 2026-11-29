---
title: 'Lists panel: sort, drag-to-add, delete confirmation'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §10 describes three things that are missing:
- an **A–Z / Newest first** sort for the Lists panel's playlists;
- dragging a thumbnail from the file list onto a playlist's name to add it;
- a confirmation before a playlist is deleted, with Undo after.

Today the Lists bin deletes outright (no Undo), and the Playlists Manager's Delete button, context menu and Del key delete with Undo but no confirmation.

**Approach:**
- **Sort:** `PlaylistSummary` gains `createdAt`, set in every main-process summary/detail. The Lists panel gets an A–Z / Newest first toggle (`aria-pressed`, remembered per viewer in localStorage).
- **Drag-to-add:** file-list thumbnails (both layouts) are draggable with `RECORDING_DRAG_TYPE`. Lists playlist rows accept the drop (dashed outline), add the recording and toast.
- **Delete confirm:** the store gains `deleteConfirm`/`requestDeletePlaylist`/`cancelDeletePlaylist`. One `ConfirmDeletePlaylistDialog` (useModalDialog), rendered in App, confirms and then runs the existing `deletePlaylistWithUndo`. Every delete entry point routes through it.

The second half of the ledger entry (Add videos per-patient tick, greying out, disk browse, folder preview counts) is a separate change.

</frozen-after-approval>

## Implementation Notes
- `PlaylistSummary.createdAt` from `listPlaylists`/`createPlaylist`/`getPlaylistTree`. Lists panel: A–Z / Newest first (`aria-pressed`, localStorage `ecm.listsSort`); rows accept `RECORDING_DRAG_TYPE` drops from draggable file-list thumbnails (no flicker over child spans; cleared on window dragend/drop; "Already in" instead of a duplicate; clean IPC error text); names and tooltips masked under Hide patient names.
- `ConfirmDeletePlaylistDialog` (App-level, useModalDialog, Cancel focused) is the only path into `deletePlaylistWithUndo`: Lists bin, Manager Delete button, context menu, Del key. Playlists tab shortcuts are inert while it's open.
- Ledger: the entry is narrowed to its remaining Playlists-Manager half.

## Review Triage Log

- BH1 panel focus stole Cancel's autoFocus -- low, patched.
- BH2 playlist names unmasked in new UI -- medium, patched (dialog, toast, rows, tooltip).
- BH3 duplicate drop silently added -- low, patched.
- BH4 drop highlight flicker / stuck -- low, patched.
- BH5 raw IPC error text -- low, patched.
- BH6 F2/Del act behind the confirm -- low, patched.
- BH7 tooltip hid truncated names -- low, patched.
- BH8 Undo gives the playlist a new created_at -- low, rejected (needs createPlaylist API change).
- BH9 'this playlist' fallback with quotes -- low, patched.
- BH10 single-thumbnail drag; no other drop targets; Manager unsorted -- rejected (scope).
- BH11 no tests -- rejected.
- BH12 mixed quote styles -- low, patched.
