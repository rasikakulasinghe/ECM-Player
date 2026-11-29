---
title: 'Pan with the primary button only'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Outside draw mode, `Stage.tsx`'s zoomed-in pan starts on any mouse button and ends on any release, and a right-press "pan" ends in `contextmenu` → `resetZoom()`.

**Approach:** The user guide (§3: "To zoom out, right-click") settles it: right-click is zoom-out, not pan. Start a pan only on the primary button. Ignore non-primary releases mid-pan, and suppress the zoom-out their contextmenu would trigger (reusing `suppressContextMenuRef`). The existing plain primary-drag pan and Space = play/pause are left unchanged.

</frozen-after-approval>

## Implementation Notes
- `onCanvasMouseDown`: pan starts on the primary button only (`zoom <= ZOOM_MIN` gate). A right press during an active pan sets `suppressContextMenuRef`.
- `onStageMouseUp`: non-primary releases mid-pan are ignored.
- Flag lifecycle (also fixes the draw branch from spec-draw-nonprimary-buttons): set only on a **right-button press** mid-gesture, never on release, so it's consumed by that press's contextmenu on every platform (press-time on macOS/Linux, release-time on Windows); middle/back buttons never set it.
- `onCanvasMouseMove` ends a pan if the primary button isn't held; `resetZoom` clears `dragState`; cursor uses `ZOOM_MIN`.

## Review Triage Log

- BH1 middle/back release left the suppress flag set, eating the next right-click -- medium, patched (right-button press only).
- BH2 macOS/Linux contextmenu fires on press: zoom reset mid-pan, then stale flag -- medium, patched (flag set on press).
- BH3 stuck pan when the primary release is missed -- medium, patched (`e.buttons` check).
- BH4 `zoom <= 1` vs `ZOOM_MIN` -- low, patched.
- BH5 `resetZoom` mid-pan left `dragState` -- low, patched.
- BH6 no regression tests -- rejected (DOM-bound).
