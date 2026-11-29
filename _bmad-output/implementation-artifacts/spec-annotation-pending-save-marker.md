---
title: 'Show when changes to saved drawings are not saved yet'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** On an annotated picture, changes to already-saved shapes (erase, Clear all, text move or edit) only reach the annotated file, and so the stage outside draw mode and the projector, after the next Ctrl+S. Nothing says a re-save is pending: "Drawings cleared" and the post-close box, which counts only brand-new shapes, both read as if the change already took effect.

**Approach:** Compute `pendingSavedEdits` in `Stage.tsx`: the number of saved shapes (from `annotation.shapesJson`) that are now missing or differ from the current shapes.
- **Post-close box:** show it when there are new shapes *or* pending edits. Badge the total, and say "N changes to saved drawings not saved yet (Ctrl+S)" in its label. Its Clear button is disabled when there are no new shapes to clear.
- **Draw-mode toolbar:** its Save button shows a small amber dot and "unsaved changes" wording while edits are pending.
- **Clear all:** when it removes saved shapes, the toast says to press Ctrl+S to save the change.

The save model itself (changes take effect on Ctrl+S) is unchanged.

</frozen-after-approval>

## Implementation Notes
- `Stage.tsx`: `savedShapesById` (Map) replaces the old Set parse; `savedShapeIds` derives from it. `pendingSavedEdits` counts saved shapes now missing or JSON-different; `unsavedChangeCount` = new + pending; `unsavedSummary` built only when > 0.
- Post-close box: shown for new shapes or pending edits; badge = total; group label, Save title/aria and a disabled-with-reason Clear reflect pending edits.
- `DrawToolbar.tsx`: new `pendingSavedEdits` prop → amber dot + title/aria on Save.
- `clearAllShapes` toast mentions Ctrl+S when saved shapes were removed.

## Review Triage Log

- BH1 swallowed `updateAnnotationShapes` failure keeps the marker on -- medium (rare), deferred.
- BH2 recording switch discards pending/unsaved drawing work silently -- medium, pre-existing, deferred (needs a decision).
- BH3 post-close Save button and group label lacked the pending cue -- low, patched.
- BH4 dot invisible in forced colors -- false: forced colors keep (recolour) borders, and the dot has a 1px border.
- BH5 Ctrl+S hint only on Clear all -- low, rejected: dot/badge cover the other paths.
- BH6 disabled Clear next to a non-zero badge, no reason -- low, patched (title).
- BH7 projector shows stale picture while edits are pending -- medium, pre-existing, deferred.
- BH8 JSON compare cost/z-order -- low, rejected: seeded shapes are separate parses (reference compare impossible); cost only bites during text drag.
- BH9 summary built every render -- low, patched.
- BH10 no tests -- rejected (pure-logic extraction can come with the Vitest item).
