---
title: 'Video notes and bookmarks per guide §8-9'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §8–9 behaviours are missing.
- **Video notes:** you can't jump to a note by clicking its pink time or its time-line mark (marks have `pointerEvents: none`). There's no ＋ to move a note to the current frame, no This video / All videos (grouped by patient) view, no By time / Newest order, no search, and notes can be added on pictures.
- **Bookmarks:** there is no ribbon next to patients and recordings in the search list, names can't be clicked to open them, and there's no A–Z / Newest order or search over names and reminders.
- **Search Everything:** "go to note" only sets `currentFrame`, which the Stage never follows, so it doesn't actually seek.

**Approach:**
- **Seek requests:** the store gains `seekRequest {frame, recordingId}` / `requestSeekToFrame` / `clearSeekRequest`. The Stage applies a request once *that* recording's media metadata has loaded, then clears it. This also fixes Search Everything's note jump.
- **Notes IPC:** new `videoNotes:listAll` and `videoNotes:setFrame`, plus a store `moveVideoNote`.
- **Video notes panel (rewritten):**
  - a pink time button jumps (opening the note's recording first if needed, via `selectRecording`'s `onSelected`);
  - ＋ moves the note to the current frame; ✕ deletes it with an app Undo toast;
  - This video / All videos (grouped by patient), By time / Newest, and a search box;
  - add only for videos.
- **Time-line marks:** become buttons that seek.
- **Bookmarks panel:** names are buttons that open the patient (new store `goToPatient`) or the recording. Adds A–Z / Newest and a search over names and reminders.
- **Side Search:** each patient and recording row gets a ribbon toggle (`aria-pressed`). Clicking it again removes the bookmark with Undo.

</frozen-after-approval>

## Implementation Notes
- Store: `seekRequest {frame, recordingId, nonce, at}` + `requestSeekToFrame(frame, recordingId?)`/`clearSeekRequest`; `selectRecording` drops a request for another recording; the Stage applies a request once the target's media metadata has loaded (path read from the store at load time) and expires it after 15 s. `goToPatient(id)` opens side Search on the patient's displayed name. `moveVideoNote`.
- Main: `videoNotes:listAll`, `videoNotes:setFrame` (finite-number check).
- VideoNotes panel rewritten: pink time button jumps (opening the note's recording first); "Move here"; ✕ with app Undo (refreshes All videos); This video / All videos (grouped by patient); By time / Newest; search; note text saves debounced (500 ms) and on blur, flushed if the panel closes; add only for videos; message for notes whose recording is gone.
- Transport: note marks are buttons that seek (not tab stops; inert while disabled). Search Everything's note jump now seeks.
- Bookmarks: names open the patient/recording (message if the recording is gone); A–Z / Newest; search over names and reminders. Side Search: module-level ribbon toggle per patient/recording row (Undo on removal).

## Review Triage Log

- BH1 stale seek requests fire later -- medium, patched (cleared on other selection; 15 s expiry).
- BH2 loadedmetadata reads a stale playbackPath -- low, patched.
- BH3 undo restore invisible in All videos -- low, patched (re-read); new id/createdAt accepted.
- BH4 IPC + DB write per keystroke; out-of-order replies -- medium, patched (debounced drafts, flush on unmount).
- BH5 Ribbon defined inside render (focus loss) -- low, patched.
- BH6 goToPatient ID substring match / replaces query -- low, patched (name).
- BH7 silent no-op for missing recordings -- low, patched (messages).
- BH8 mark buttons as tab stops / blocking slider -- low, patched.
- BH9 dead setCurrentFrame; search note jump doesn't open recording -- low, patched dead code; notes there are the open recording's.
- BH10 "＋" misread, no undo -- low, patched ("Move here"); undo for moves rejected.
- BH11 search scope / sort by recording id -- low, rejected.
- BH12 no tests -- rejected (UI/IPC-bound).
- BH13 setFrame validation; orphan notes -- low, patched validation; orphans can be deleted with ✕.
