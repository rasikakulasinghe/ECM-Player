---
title: 'Compare slice 3: right side re-opens saved drawings and edits/moves labels'
type: 'feature'
created: '2026-11-30'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §7 says "Each side keeps its own drawings". The deferred-work ledger lists these right-side (compare pane) leftovers:
- An annotated picture on the right doesn't re-open its saved drawings. Ctrl+S there is also broken: the renderer sends `compositedFromBase=false`, and `library:saveAnnotatedFrame` rejects that with "annotation is still loading".
- Labels on the right can only be added. They can't be clicked to edit or dragged to move.

**Approach (same behaviour as the main stage):**
- **Saved drawings:** when the right recording is an annotated picture, the pane loads its annotation (`window.api.annotations.get`) and seeds that side's shapes from it once per recording.
- **What shows:** in draw mode with the right side able to draw, the pane shows the pristine base (`annotation.basePath`) with every shape on top. Otherwise it shows the annotated file with only the unsaved shapes. The projector mirror shows the same base and shapes.
- **Unsaved count:** new shapes plus `countPendingSavedEdits` (edits, moves or erases of saved shapes) feed the toolbar state, `compareRightUnsaved` and the discard prompts.
- **Ctrl+S on the right:** for an annotated picture, it composites onto the freshly loaded base and saves in place (`compositedFromBase=true`). It then reloads that side's annotation and busts caches. For other recordings, behaviour is unchanged.
- **Labels:** with the Text tool on the active right side, a press on an existing label followed by a release without moving opens it for editing. Emptying a label deletes it; changing it is one undoable replace. A drag moves the label, and release adds one undoable move. Leaving draw mode mid-drag puts the label back.

**Still out of scope (stays in the ledger):** magnifier and brightness/contrast on the right; Swap carrying unsaved drawings; This PC drag-drop; the "add to a patient/playlist?" prompt on closing compare; "Choose folders…" for search.

</frozen-after-approval>

## Implementation Notes
- `lib/useSideDrawing.ts`:
  - Label drafts carry `editing`. A Text-tool press on a label starts a drag: release without moving opens the editor, a move adds one `replace`, and `leave()` treats an unmoved press as no click.
  - `commitText` handles edit, delete and replace, with a cancelled-id guard so an unmount blur can't commit after Esc.
  - `cancelInProgress` puts a mid-drag label back.
  - `seed()` merges saved shapes once per recording.
  - `withDraft()` replaces `peekShapes`, and `savedIds` is exposed (`unsavedCount` moved to the panel).
- `components/ComparePanel.tsx`:
  - Loads the right picture's annotation (stale responses are ignored) and seeds from it.
  - `showingBase` = draw mode + right side active + annotation: the img shows `basePath` with every shape. Otherwise only shapes not burned in are shown.
  - The unsaved count includes `countPendingSavedEdits`, and a pending edit counts when its text changed or was emptied.
  - The Both capture (`peekShapes`) draws over what's shown.
  - New handle methods: `getAnnotation` / `reloadAnnotation`. The mirror carries `baseImagePath`.
- `components/Stage.tsx` `saveRightAnnotated`: for an annotated picture, it loads the base fresh, composites all shapes and saves with `compositedFromBase=true`, then reloads the annotation (unless `shapes-not-recorded`) and busts caches.
- `shared/types.ts` / `ProjectorWindow.tsx`: the `compare.baseImagePath` mirror shows the base while drawing.


## Review Triage Log

- BH1 Ctrl+S refuses an all-erased annotated picture -- medium, patched (empty save allowed when annotated).
- BH2 failed/slow annotation load -> "still loading" save error -- low, rejected (same as the main stage; message is accurate while loading, IPC failure is rare).
- BH3 emptied edited label not counted as pending -- low, patched.
- BH4 same annotated picture saved on both sides goes stale / last save wins -- medium, deferred (ledger).
- BH5 just-saved shapes briefly drawn twice after in-place save -- low, patched (optimistic shapesJson before re-read).
- BH6 base shown while the left side is active, contrary to spec -- low, patched (`activePane === 1`).
- BH7 Esc mid-drag doesn't restore the label -- low, rejected (Esc while holding the button is rare; leaving draw mode restores it).
- BH8 drag back to start adds a no-op undo step -- low, patched.
- BH9 label committed in the same press can't be hit -- low, rejected (main stage behaves the same).
- BH10 unsavedCount not memoised -- low, patched.
- BH11 saved-shape parsing duplicated -- low, patched (`parseSavedShapes` in annotationDiff.ts, tested).
- BH12 no tests for hook logic -- partially patched (parse helper tested); hook rejected (React-bound, as before).
- BH13 spec notes empty / still in progress -- false (written during review; finalized now).
