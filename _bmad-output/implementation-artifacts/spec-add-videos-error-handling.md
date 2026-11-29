---
title: 'Report Add videos failures'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `AddVideosModal.tsx` `handleAdd` has no `catch`. A failed `addRecordingToPlaylist` leaves an unhandled rejection, a possibly partial add, and no message to the user.

**Approach:** Catch the failure, keep the dialog open, untick the videos already added so a retry can't duplicate them, and show a toast saying how many were added and why the rest failed.

</frozen-after-approval>

## Implementation Notes
- Reworked after review: `handleAdd` calls `window.api.playlists.addRecording` per ticked video, collecting failures and continuing; then refreshes once (`refreshActivePlaylist` if it's the open playlist, else `loadPlaylists`; a refresh failure is swallowed since the inserts succeeded). Only inserted ids are unticked.
- Failures render as an inline `role="alert"` line above the footer naming each failed file; `cleanIpcError` strips Electron's "Error invoking remote method …" wrapper. No toast.

## Review Triage Log

- BH1 refresh failure after a successful insert left the id ticked → duplicate on retry -- medium, patched (add and refresh split).
- BH2 first failure stops the loop, blocking later videos -- medium, patched (continue and collect).
- BH3 raw Electron IPC wrapper in user text -- low, patched (`cleanIpcError`).
- BH4 2.5s toast too short and not announced -- medium, patched (inline `role="alert"` instead).
- BH5 no in-dialog explanation -- medium, patched (same as BH4).
- BH6 still-ticked videos may be hidden by the search filter -- low, rejected: the error names them.
- BH7 count wording wrong when refresh failed -- patched via BH1.
- BH8 no tests -- rejected (DOM-bound; outside the planned Vitest pure-logic scope).
