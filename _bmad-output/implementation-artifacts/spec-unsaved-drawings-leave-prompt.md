---
title: 'Ask before leaving a recording with unsaved drawings'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Switching recordings (a click, Play all advancing, search, the resume prompt) silently discards unsaved drawing work in `Stage.tsx`: both new shapes and pending edits to a saved annotation. Coming back re-seeds the old saved shapes.

**Approach:** Decision (user, 2026-11-29): ask before leaving. The store gains a `navigationGuard`, and `selectRecording(recording, patientId, onSelected?)` consults it when switching to a different recording. Stage registers a guard that, while there are unsaved changes (`unsavedChangeCount > 0` or a non-empty label being typed), holds the switch and shows `LeaveDrawingsDialog` (Save / Discard / Cancel, built on `useModalDialog`):
- **Save** commits any open label, runs `saveAnnotatedFrame` (now reporting `onDone(ok)`), and proceeds only on success.
- **Discard** proceeds.
- **Cancel** stays.

Play-all next/previous/random advance the queue index only via `onSelected`, so a held or cancelled switch leaves the queue in place (Play all pauses on the prompt).

</frozen-after-approval>

## Implementation Notes
- Store: `navigationGuard` + `setNavigationGuard`; `selectRecording(recording, patientId, onSelected?)` consults the guard when switching to a different recording. Play-all next/prev/random advance the index only in `onSelected`, re-resolved by recording id if the queue was reloaded meanwhile (and ignored if Play all stopped or changed).
- Stage registers the guard: holds the switch while drawings are unsaved, keeps the *first* pending request (an automatic advance can't replace the user's click), pauses the video. `LeaveDrawingsDialog` (useModalDialog): names what's unsaved; **Save** commits an open label then `saveAnnotatedFrame(onDone)` (now reports success/failure at every exit) and proceeds only on success; **Discard drawings** (danger-styled) proceeds; **Cancel** stays and, during Play all, stops it with a message. Stage shortcuts and its capture-phase Escape layers are inert while the prompt is open.
- FileListPanel Ctrl-click two-recording Compare runs its side effects in `onSelected`.

## Review Triage Log

- BH1 Play all frozen after Cancel -- medium, patched (Cancel stops Play all with a message).
- BH2 auto-advance replaces the user's pending choice -- medium, patched (first request kept; video paused).
- BH3 stage shortcuts active behind the modal (double save, undo) -- medium, patched.
- BH4 Escape captured by Stage layers before the dialog -- medium, patched.
- BH5 Compare multi-select ignores the guard -- low, patched.
- BH6 window close/quit drops drawings; undo-capture bypass -- close deferred (main-process hook); undo-capture path rejected (the recording was just deleted).
- BH7 stale queue index after a long prompt -- low, patched.
- BH8 Save relies on render timing -- low, rejected (React flushes the commit's state before the macrotask).
- BH9 dialog stuck in Saving… -- low, patched (null-ref fallback; every save exit calls onDone).
- BH10 generic text, undifferentiated Discard, no type=button -- low, patched.
- BH11 wording wrong for pictures -- low, patched.
- BH12 no tests -- rejected (store logic is window.api/DOM-bound).
