---
title: 'Deferred-work small fixes bundle'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Four small, already-diagnosed gaps from `deferred-work.md` remain: (1) Settings > General "Text size" and "File list panel position" button groups inline the selected style and lack `aria-pressed`, unlike the Playback groups; (2) a new text label typed while zoomed in (zoom > 1) grows by the zoom factor on commit because the editor shows `textSizePx` screen px but `commitText` divides only by `scale`; (3) draw mode starts strokes / text-label drags on right and middle mouse presses, not only the primary button; (4) `SidePanel` cannot be closed with Escape, so a keyboard user who tabs into it has no close affordance.

**Approach:** (1) Reuse `SELECTED_BUTTON_STYLE` and add `aria-pressed` on both General groups. (2) Open new text editors at `textSizePx * zoom` and divide by `scale * zoom` on commit, so the preview matches the committed label and the stored size equals the unzoomed result. (3) In `onStageMouseDown`'s draw-mode branch, ignore non-primary buttons. (4) In `App.tsx`'s global Escape chain, after the existing overlay and query-clear branches, close the side panel when focus is inside it and return focus to its opening rail button.

Decision (scope): the "Setup button has no `id` for SettingsModal's `aria-labelledby`" entry is not part of this bundle — a dialog is labelled by its own title, not its trigger, so it is folded into the existing sibling-modals dialog-semantics entry instead.

</frozen-after-approval>

## Implementation Notes

- `SettingsModal.tsx`: both General groups now use `SELECTED_BUTTON_STYLE` + `aria-pressed`, matching the Playback groups.
- `Stage.tsx`: new-label editor opens at `textSizePx * zoom` and records `fontSizeNative = textSizePx / scale` on `TextEditorState` at open time; `commitText` uses that stored value (removes the zoom-at-commit dependency and the container-missing fallback). Re-edit path stores `shape.fontSize`.
- `Stage.tsx`: draw-mode branch of `onStageMouseDown` still calls `preventDefault()` but returns early for `e.button !== 0` (no stroke, no label drag/edit; context-menu handling unchanged).
- `App.tsx`: Escape chain gains a final branch — if `panelOpen` and `document.activeElement` is inside `#side-panel-content`, toggle the panel closed and focus `#side-rail-<tab>`. Placed after query-clear so an Escape in the panel's search box still clears the query first; skipped when focus is a typing target (input/textarea/contentEditable) so Escape inside a panel input never discards the panel. No per-input `stopPropagation` needed.
- `deferred-work.md`: pruned 15 resolved entries, merged the duplicate `alwaysSaveCaptures` entry, removed the 4 entries fixed here, folded the Setup-id entry into the sibling-modals entry.

## Review Triage Log

- BH1 zoom change between editor open and commit skews label size -- medium, patched (native size fixed at open).
- BH2 container-missing fallback stored zoom-inflated size -- medium, patched (same root cause as BH1; branch removed).
- BH3 mouse-up/leave of another button ends stroke; right-click in draw mode resets zoom -- medium, pre-existing, deferred.
- BH4 Escape while typing in Bookmarks/VideoNotes/Search inputs closes the panel -- medium, patched (`isTypingTarget` guard).
- BH5 Stage's capture-phase Escape handles draw mode/zoom before the panel close -- false as a defect: documented one-layer-per-press Esc layering; the next Escape closes the panel.
- BH6 closing the panel drops a pending Bookmarks/VideoNotes Undo -- low, rejected: the same loss already happens when the rail toggle closes it, and it's rare.
- BH7 `togglePanel` used to close; rail button may be missing -- false: the branch only runs when `sideTab === tab && panelOpen`, and SideRail always renders every rail item.
- BH8 button groups should be a radiogroup or labelled group -- low, rejected: consistent with the existing Playback groups' `aria-pressed` pattern.
