---
title: 'Recording switch: playback spinner, transcode errors and notes stay with the selected recording'
type: 'bugfix'
created: '2026-11-30'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** BUG-REVIEW.md hotspot "`loadPlayback` staleness or unhandled rejection" (E-16, V-13) plus its sibling E-17. In `src/renderer/src/state/store.ts`, `loadPlayback`'s `finally` clears `playbackLoading` even when a newer recording is still transcoding, and a failed `ensurePlayable` becomes an unhandled rejection while the stage says "Preparing video…" forever. `loadVideoNotes` sets whatever list arrives last, so a late response for recording A shows A's notes while B is selected.

**Approach:** Give each `loadPlayback` / `loadVideoNotes` call a request token (a small pure helper in `src/renderer/src/lib/`, unit-tested) and let only the latest request for the still-selected recording touch state. Catch the transcode failure into a new `playbackError` store field, and have Stage show "Couldn't prepare this recording: <reason>" instead of "Preparing video…" when it is set. A failed notes load clears the list (current recording) rather than leaving the previous recording's notes.

</frozen-after-approval>

## Implementation Notes

- New `src/renderer/src/lib/latestRequest.ts` (+ test): `createLatestRequest()` → `{ begin(): number, isLatest(token): boolean }`. A token, not only a selected-id check, so A → B → A re-selection can't let the first A's `finally` clear the second A's spinner.
- Error text goes through `cleanIpcError` (`lib/ipcError.ts`) to strip Electron's "Error invoking remote method…" prefix.
- `playbackError` is reset at the start of every `loadPlayback` (pictures never set it). Clearing the selection (capture undo) leaves it, but Stage then shows "Select a recording…", and the next selection resets it.
- Files: `lib/latestRequest.ts` (+test), `state/store.ts`, `components/Stage.tsx` (error panel with "Try again", `overflowWrap: 'anywhere'`).
- After review: a failed notes reload of the same recording keeps its list (module-level `videoNotesRecordingId`) and logs the error. A failed load for a newly selected recording shows an empty list.

## Review Triage Log

- Failed same-recording notes reload empties the list, so it looks like the notes were deleted — medium, patched (keep the list, log the error).
- `playbackError` not cleared on capture-undo `setState` — low, rejected: with no selection Stage renders "Select a recording…", never the error, and the next `loadPlayback` resets it. Notes wording corrected.
- No retry for a failed transcode — low, patched ("Try again" button, a one-line call).
- ComparePanel wording differs ("Couldn't prepare this recording." with no reason) — low, rejected: this predates the change and the panel already reports the failure.
- Long unbroken error text can overflow; muted color — low, patched (`overflowWrap: 'anywhere'`); the color matches the existing stage messages.
- Store decision logic is untested beyond the token helper — low, rejected: what's left is a two-term boolean, and the pure part is tested.
- `isLatest(0)` is true before any `begin()` — false: tokens come only from `begin()`, so no caller ever holds an unissued 0.
- Image branch uses `selectedRecording!`, not `recordingId` — false: the only caller (`selectRecording` → `doSelect`) sets `selectedRecording` to that recording synchronously just before the call.
- Spec status and BUG-REVIEW not updated — process; done in finalize and the follow-up docs commit.
- `playbackError` field comment incomplete — low, patched.
