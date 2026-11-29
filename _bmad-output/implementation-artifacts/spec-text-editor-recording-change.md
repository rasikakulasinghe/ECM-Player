---
title: 'Cancel an open text-label editor when the recording changes'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** If the selected recording changes while the text-label editor is focused (e.g. Play All auto-advance), `Stage.tsx`'s per-recording reset effect unmounts the textarea without marking it cancelled. A blur dispatched on removal would run `onBlur={commitText}` and write the previous recording's label, shapes and history into the new one.

**Approach:** In the reset effect, clear the editor through a functional `setTextEditor` updater that first records the open editor's id in `cancelledTextIdRef`, the same guard `exitDrawMode` uses. Whether or not Chromium dispatches blur on removal, the commit is skipped. A half-typed label is discarded on recording change, as with Esc.

</frozen-after-approval>

## Implementation Notes
- Reset effect (on `selectedRecording?.id`) now sets `cancelledTextIdRef` from the current `textEditor` before `setTextEditor(null)`; after review, it reads state directly instead of using a side effect inside an updater. Comments name the paths that hit this (Play All advance, resume prompt, search panels).
- Whether Chromium fires blur on removal is no longer relevant (the guard holds either way); it was never confirmed here.

## Review Triage Log

- BH1 ref write inside a state updater (impure) -- low, patched (effect reads current `textEditor`).
- BH2 cancel-then-unmount logic duplicated 3× -- low, rejected (refactor).
- BH3 ref comment out of date -- low, patched.
- BH4 comment didn't name the triggering paths -- low, patched.
- BH5 no tests -- rejected (DOM-bound).
- BH6 half-typed label discarded silently -- low, rejected: matches Esc behaviour.
- BH7 `playbackPath` change within a recording leaves the editor misplaced -- low, maybe-false, rejected: no in-recording path swap found while the editor is open.
