---
title: 'Stage keyboard shortcut fixes'
type: 'bugfix'
created: '2026-11-28'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Four keyboard/mouse shortcuts documented in `resource docs/ECM Player — User Introduction.md` (sections 3, 10, 20) don't match what `src/renderer/src/components/Stage.tsx`'s keydown switch and wheel handler actually do: (1) `B` is supposed to add a video note at the current frame, but is instead bound to toggling the brightness/contrast popover (`setBcOpen`) — the guide's own shortcuts table lists no key at all for brightness/contrast (`"Sun | Brightness and contrast | –"`), so this binding is simply wrong, not a second valid use; (2) `S` ("Stop — back to the start") has no keydown case at all, only a button `onClick` calling `seekTo(0)`; (3) holding Shift while turning the mouse wheel over the video is supposed to step 10 frames instead of 1, but the wheel handler always uses the plain `settings.wheelStepFrames` value regardless of Shift; (4) `P` ("add the recording on screen to the open playlist") is advertised by the Lists panel's own button label (`"(P)"`) but has no keydown case anywhere, so pressing it does nothing.

**Approach:** Fix all four inside `Stage.tsx`'s existing keydown switch and wheel handler: rebind `B` to invoke whatever action the Video Notes panel's "+ Add note at …" button already calls (adding a note at the current frame) instead of `setBcOpen`; add an `S` case that calls the same `seekTo(0)` the Stop button already uses; make the wheel handler check `event.shiftKey` and multiply the step by 10 when held (matching the existing Shift+arrow-key 1-second-jump pattern already in the same switch); add a `P` case that calls whatever action the Lists panel's "add to open playlist" button already calls. No new UI, no new store state, no DB/IPC changes — purely rewiring four shortcuts to existing, already-working actions.

</frozen-after-approval>

## Implementation Notes

- `P` was already wired correctly before this spec — `App.tsx`'s global keydown listener (lines ~80-83) already calls `addCurrentRecordingToActivePlaylist()` on `p`/`P` when `tab === 'player'`. The Lists panel's "(P)" button-title audit that fed this spec's Intent only grepped `Stage.tsx` and missed `App.tsx`'s separate listener, so the Intent's claim that `P` was "advertised but not wired" was wrong. Initially added a second, duplicate `case 'p'/'P'` in `Stage.tsx` per that claim; Blind Hunter review caught that both listeners would fire on every keypress (double-insert into the playlist, double toast) — removed the duplicate, leaving `App.tsx`'s existing handler as the sole owner of `P`.
- Similarly, the Intent's claim that `S` was "only a button `onClick` calling `seekTo(0)`" doesn't hold up — no Stop button exists anywhere in the renderer (the `seekTo(0)` call the earlier audit found is inside the video's `ended`-event handler for loop mode, not a user-facing button). `S` is therefore new behavior, not a rewiring of an existing control — but it's exactly what the guide (§3, §20) asks for, so the fix stands; only the Intent's framing was inaccurate, not the implementation.
- `B` (add video note) now shows a `showToast('Note added.')` confirmation, matching the existing pattern `P`'s `addCurrentRecordingToActivePlaylist` already uses — without it, pressing `B` with the Video Notes panel closed gave no feedback that a blank note was created.
- Shift+wheel steps a fixed 10 frames (not 10× the user's configurable `wheelStepFrames` setting), matching the guide's literal "Shift = 10 frames" wording rather than compounding with the Settings slider.
- Added/fixed three rows in `SettingsModal.tsx`'s shortcuts list (`B`'s stale "brightness & contrast popover" description, a missing `S` row, and a missing plain/Shift+wheel row) since the in-app shortcuts help is the one place users can discover these keys and it was actively wrong for `B`.

## Review Triage Log

Blind Hunter found 9 issues against this change.

- `P` double-fires (duplicate playlist insert + duplicate toast) because `App.tsx` already owns this shortcut and the new `Stage.tsx` case duplicated it — **high, patch.** Confirmed by reading `App.tsx:80-83`; removed the duplicate `case 'p'/'P'` from `Stage.tsx` and its now-unused `addCurrentRecordingToActivePlaylist` binding.
- `SettingsModal.tsx`'s shortcuts help still describes `B` as the brightness/contrast toggle — **medium, patch.** Row text corrected.
- No shortcuts-help row exists for the new `S` binding — **low, patch** (trivial one-line addition, done while already touching the same list for the `B` fix).
- Shift+wheel's new 10-frame step is undocumented in the shortcuts help — **low, patch** (folded into the same `Wheel` row addition as the base step behavior, which was also undocumented).
- Shift+wheel multiplied the user's configurable `wheelStepFrames` by 10 instead of stepping a fixed 10 frames, diverging from the guide's literal wording — **medium, patch.** Changed to a fixed 10.
- The spec's Intent inaccurately claimed `S` was rewiring an existing Stop button and `P` was unwired — **low, no code change.** Corrected in Implementation Notes; the fixes themselves were already correct regardless of the inaccurate framing.
- `B` gives no feedback when the Video Notes panel isn't open, unlike `P` which already toasts — **medium, patch.** Added `showToast('Note added.')`.
- Inconsistent guard style (`B`'s case redundantly re-checked `selectedRecording`, already guaranteed non-null by the enclosing handler's early return) — **low, patch** (removed the redundant check while fixing the same case for the toast).
- No automated test covers these shortcuts — **low, defer.** Consistent with this project's pre-existing, previously-accepted convention of no test framework anywhere in its history; logged to `deferred-work.md` rather than silently dropped, matching how the same finding type was handled on `spec-remaining-mockup-polish.md`.

