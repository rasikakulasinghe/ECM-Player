---
title: 'Compare slice 4: magnifier and brightness/contrast on the active side'
type: 'feature'
created: '2026-11-30'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §7 says "Magnifier, sun and Draw work on the active side." Draw already does. The magnifier (zoom and pan) and the sun (brightness/contrast) still act only on the left (main) stage, even when the right side is active.

**Approach:** the right side gets its own view: zoom, pan, brightness and contrast.
- **Ownership:** Stage owns that view. It resets when the right recording changes and is passed to ComparePanel.
- **Routed to the right while it's active:**
  - the Brightness popover, whose heading says which side it changes
  - Z to toggle zoom
  - Esc to reset zoom, as the last layer
- **On the right pane itself:**
  - Ctrl+wheel zooms at the pointer.
  - A drag pans while zoomed, outside draw mode.
  - A small −/%/+/1:1 zoom bar sits on the pane.
- **Drawing while zoomed:** points and the label editor's position and size map through that side's zoom and pan, as on the main stage.
- **Captures bake in the right side's brightness/contrast, like the left:**
  - C on the right
  - Ctrl+S on the right (into the annotated picture, not into the clean base)
  - the right half of Shift+C
- **Projector:** the mirror shows the right side's zoom, pan and filter.

</frozen-after-approval>

## Implementation Notes
- New `lib/sideView.ts`:
  - The zoom/brightness constants move here from Stage.
  - `SideView` and `DEFAULT_SIDE_VIEW`, plus `clampZoom`, `viewFilterCss` and `zoomAt` (zoom at the pointer).
  - Tested in `sideView.test.ts`.
- `useSideDrawing(resetKey, getView)`: points, the editor's font size and edit-editor placement go through zoom/pan.
- `ComparePanel`:
  - New `view` / `onViewChange` props.
  - A transform wrapper zooms and pans media and drawings together; the filter applies to the media only.
  - Native Ctrl+wheel listener, a pan drag outside draw mode, and a bottom-left zoom bar.
  - The mirror carries `view`.
- `Stage`:
  - `rightView` state, reset on recording change.
  - Routed to the right while it's active: Z, the Esc zoom layer (tried before the left's), and the Brightness popover (headed Left/Right side while compare is open).
  - The right filter is baked into C (right), Shift+C (right half) and Ctrl+S (right). The video base stays clean: `toBlob` copies first, then the canvas is redrawn filtered.
- `types.ts` / `ProjectorWindow`: `compare.view` is applied in `CompareMirror`.


## Review Triage Log

- BH1 projector applies the right pan in app-pane px to a different-sized pane -- medium, deferred (the main stage mirror has the same pre-existing behaviour; ledger).
- BH2 right view resets one render late / survives close-reopen -- low, partially patched (also resets when compare closes); one-frame lag rejected (barely visible).
- BH3 pan unclamped, stale after resize -- low, rejected (the main stage behaves the same; 1:1/Esc/Z recover).
- BH4 wheel / zoom bar change the inactive right side -- medium, patched (they make the right side active).
- BH5 zooming while a label is open leaves the editor behind -- low, patched (a view change commits the label).
- BH6 right-click / Alt+click don't zoom the right side out -- low, rejected (Z, Esc, 1:1 do; adds context-menu handling).
- BH7 toBlob-then-redraw trick fragile -- false (toBlob snapshots the bitmap synchronously per the HTML spec).
- BH8 duplicated view type / filter string -- low, patched (projector uses viewFilterCss); type left inline (shared contract file).
- BH9 thin tests -- patched (zoom from a zoomed/panned view, max returns same view); hook mapping rejected (React-bound).
- BH10 a11y: side heading inside the slider label, 1:1 lacks aria-label -- low, patched; live zoom % rejected.
- BH11 spec incomplete -- false (notes written during review; finalized now).
