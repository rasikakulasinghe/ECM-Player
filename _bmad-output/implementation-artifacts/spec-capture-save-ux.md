---
title: 'Capture save feedback: flash, green Undo toast, playlist insert'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §5 describes what happens after pressing C:
- the screen flashes white;
- a green message says where the picture was saved, with **Undo** for 6 seconds;
- while playing a playlist, the new picture is added right after its video.

None of this exists: a capture shows a plain toast, there is no Undo path to delete a just-created capture, and playlists only append.

**Approach:**
- **Main:** `playlists.insertRecordingAfter` shifts later siblings. A row inside a linked folder (owned by its rescans) inserts after the folder instead, and it falls back to appending. Add `library:deleteCapture`, restricted to `source = 'capture'` rows so it can never delete an original. It deletes the row (cascading playlist items and annotation), the file, the thumbnail and any annotation base. Capture saves return `recordingId`.
- **Renderer:** `Stage.onCaptureSaved` replays a CSS white flash (reduced-motion aware). It shows a green-toned `showUndoToast` (new optional `tone`) whose Undo deletes the capture, removes it from the Play-all queue and refreshes views. While Play all is on the capture's source video, it inserts the capture into the playlist and the queue right after the current item. Captures with bookkeeping warnings keep the existing warning toast, without Undo.

The images-folder setting and CD fallback are a separate ledger entry.

</frozen-after-approval>

## Implementation Notes
- Main: `playlists.insertRecordingAfter` (shift + insert, NEW badge via `added_at`; linked-folder rows anchor after the folder; falls back to append) + `playlists:insertRecordingAfter` IPC; `library:deleteCapture` (captures only; deletes the file first and fails loudly if it can't, then the row — cascading playlist rows and annotation — thumbnail and base). Capture saves return `recordingId`.
- Renderer: `Stage.onCaptureSaved` for C (main and compare pane) and Shift+C: CSS white flash (`.capture-flash`, reduced-motion aware), green `showUndoToast` (`tone: 'success'`, theme tokens `--toast-success-*`, keyed `capture:<id>`), 6 s Undo. While Play all includes the source video, inserts into the playlist then `reloadPlayQueue()` re-reads the queue from the saved playlist keeping the current position (queue and next Play all agree). Insert failure is named in the message. Undo removes it from the queue, moves off it if it's on screen, refreshes views (now including the playlist list). Annotating that capture (Ctrl+S) closes its Undo.

## Review Triage Log

- BH1 queue insert races auto-advance / wrong anchor -- medium, patched (reload from DB, occurrence-preserving).
- BH2 DB order vs in-memory queue disagree (first occurrence / linked folder) -- medium, patched (queue re-read from DB).
- BH3 playlist-insert failure silent -- low, patched.
- BH4 Undo reports success while the PNG stays -- medium, patched (file first, loud failure).
- BH5 Undo while the capture is on screen leaves a dangling selection -- medium, patched.
- BH6 Undo can discard annotation work made in the window -- medium, patched (keyed toast dismissed on Ctrl+S).
- BH7 second capture replaces the first's Undo -- low, rejected (guide: one Undo within 6 s).
- BH8 playlist list/playing playlist not refreshed -- low, patched.
- BH9 shift+insert not transactional -- low, rejected (worst case is a position gap).
- BH10 inserted row skips NEW badge -- low, patched.
- BH11 Shift+C without flash/Undo -- low, patched (no playlist insert for combined frames).
- BH12 hard-coded toast colours -- low, patched (tokens).
- BH13 full path in the toast -- rejected: guide says the message shows where it was saved.
- BH14 misplaced comment -- low, patched.
- BH15 no tests -- rejected (sql.js/Electron-bound).
