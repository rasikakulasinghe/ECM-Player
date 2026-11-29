---
title: 'Projector mirrors annotated pictures exactly'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** For annotated pictures the projector drifts from the presenter's screen:
- After an in-place re-save, `ProjectorWindow.tsx` keeps showing the old pixels. It builds `toFileUrl(path)` with no version, and as a separate renderer it never sees the main store's `thumbVersion`.
- While edits to saved drawings are pending, it shows the burned-in file plus only brand-new shapes, so erased or moved saved drawings appear in their old places.

**Approach:** Make the sync payload mirror exactly what the Stage renders. Add two optional fields to `ProjectorSyncPayload`:
- `baseImagePath` — set to the annotation's pristine base while the Stage shows it (draw mode on an annotated picture); the projector then draws that image.
- `imageVersion` — the store `thumbVersion`, otherwise used to cache-bust the projected image.

`shapes` becomes the Stage's own `stageShapes` (plus laser strokes). With identical output, no "projector is behind" indicator is needed.

</frozen-after-approval>

## Implementation Notes
- `ProjectorSyncPayload` gains `baseImagePath?` and `imageVersion?` (documented, including what `shapes` holds in each mode). Stage pushes `stageShapes` (+laser), the base path while `showingBase`, and `thumbVersion`; effect deps narrowed to `annotation?.basePath`.
- `ProjectorWindow.tsx`: picks base vs file (`toFileUrl(path, imageVersion)`); falls back to the file if the base fails to load; keeps drawing the previous shape set until the newly chosen image has loaded (no doubled/missing saved drawings on a draw-mode toggle). Header comment updated.

## Review Triage Log

- BH1 doubled/missing drawings while the swapped image loads -- medium, patched.
- BH2 no fallback if the base image is missing -- medium, patched in the projector (Stage gap is pre-existing, low; rejected).
- BH3 base-vs-file decision written twice -- low, rejected (refactor).
- BH4 no tests for payload building -- low, rejected (logic inline in a React effect).
- BH5/BH6/BH7 stale or narrow docs -- low, patched.
- BH8 effect depends on whole annotation object -- low, patched.
