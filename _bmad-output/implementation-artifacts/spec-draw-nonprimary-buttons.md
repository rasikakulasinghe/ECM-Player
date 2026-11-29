---
title: 'Ignore non-primary buttons during draw gestures'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** In `Stage.tsx` draw mode, releasing a non-primary mouse button mid-stroke or mid-label-drag ends the gesture early (`onStageMouseUp` doesn't check the button). A right-click mid-gesture reaches `onStageContextMenu`, which resets zoom under the in-progress shape.

**Approach:** `onStageMouseUp` ignores non-primary releases while a stroke or label drag is in progress. `onStageContextMenu` suppresses the menu and does nothing while a gesture is in progress. Right-click zoom-out otherwise keeps working, in draw mode too, since right-click no longer draws.

</frozen-after-approval>

## Implementation Notes
- `onStageMouseUp(e?)`: non-primary release mid-gesture is ignored and sets `suppressContextMenuRef`; draw-mode non-primary mousedown mid-gesture sets it too.
- `onStageContextMenu`: suppresses the menu and skips zoom-out while a gesture runs or the suppress flag is set (Windows fires contextmenu on release, possibly after the stroke already ended); flag cleared there.
- `onStageMouseMove`: if a gesture is active but `(e.buttons & 1) === 0` (primary release missed, e.g. window lost focus), end it.
- Updated the stale Alt/right-click comment in `onStageMouseDown`.

## Review Triage Log

- BH1 right button held past primary release still zooms out via contextmenu -- medium, patched (suppress flag).
- BH2 missed primary release leaves a gesture stuck (any-button release no longer ends it) -- medium, patched (`e.buttons` check on move).
- BH3 pan gesture has the same any-button issue outside draw mode -- medium, pre-existing, deferred.
- BH4 optional `e?` param obscures the event-less path -- low, rejected (refactor).
- BH5 stale onStageMouseDown comment -- low, patched.
- BH6 no regression tests -- rejected (DOM-bound).
