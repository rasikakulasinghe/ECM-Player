---
title: 'Compare slice 2: per-side drawing, both sides on the projector, Swap keeps places'
type: 'feature'
created: '2026-11-30'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §7 says:
- "Magnifier, sun and Draw work on the active side. Each side keeps its own drawings."
- "**Both** saves the two sides together as one picture."
- "Screen button: the projector shows both sides."

The compare pane can't draw at all, the combined capture leaves out drawings, the projector mirrors only the left side, and Swap restarts both sides from the beginning. The user approved refactoring the drawing code so both sides can share it.

**Approach:**
- **Shared engine:** the pure drawing helpers (ids, screen-to-media mapping, hit tests, shape building) move from `Stage.tsx` into `lib/drawingEngine.ts`, plus `applyUndo`/`applyRedo`. The main stage uses them unchanged; this is a behaviour-preserving move, with tests.
- **Right-side state:** `lib/useSideDrawing.ts` gives one side its own shapes, undo/redo, the stroke in progress, laser, a new-label draft and the saved-ids set, for a surface with no zoom or pan.
- **ComparePanel:** a drawing surface (media drawn `contain`-style with an overlay that matches it). It draws with the main toolbar's tool, colour, width and text settings while draw mode is on. It reports its state (undo/redo, unsaved count, time, live shapes) and exposes `takeShapes` / `undo` / `redo` / `clear` / `markSaved` / `cancelText`.
- **Stage routing:** with the right side active, the toolbar's Undo/Redo/Clear/Save and Ctrl+Z/Y/S act on the right. Ctrl+S saves the right frame plus its drawings via `saveAnnotatedFrame`, with a clean base for a video. Esc cancels a label being typed on the right.
- **Both capture:** Shift+C composites both sides' drawings, each scaled from its own media pixels.
- **Projector:** the sync payload gains `compare {recordingId, time, shapes}`, and `ProjectorWindow` renders a second pane next to the main one.
- **Swap:** carries each side's time across (`compareStartTime` for the right; a seek request for the left).
- **Unsaved right drawings:** closing compare, replacing the right recording or swapping first asks to discard them (`CompareDiscardDialog`).

**Limits (documented):**
- On the right side, text can only be added, not edited or moved.
- The magnifier (zoom) and the sun (brightness/contrast) stay on the main stage.
- An annotated picture on the right gets new drawings over its burned-in ones; it doesn't re-open its saved drawings for editing.

</frozen-after-approval>

## Implementation Notes
- `lib/drawingEngine.ts` (tested: fit/mapping, hit tests incl. pen/circle/text, shape building, undo/redo incl. replace); Stage imports it and uses `applyUndo`/`applyRedo`. `LASER_COLOR`/`LASER_FADE_MS` now live in `drawingShapes.tsx` (toolbar re-exports).
- `lib/useSideDrawing.ts`: per-side shapes/history/laser (rAF fade like the main stage)/label draft, `peekShapes` (read-only) vs `takeShapes` (commits a label, for Ctrl+S).
- ComparePanel: contain-fit surface + overlay; draws only once the side is already active; label editor matches the main stage (textarea, Shift+Enter); toolbar state reported only on change; time/live shapes read on demand (`getMirror`) with a nudge only while the projector is open.
- Stage: toolbar + Ctrl+Z/Y/S routed to the active side; `saveRightAnnotated`; Esc cancels a right label; Shift+C draws both sides' shapes (no state changes); projector payload `compare`; closing the app asks about right-side drawings too (after the left's prompt).
- Projector: `CompareMirror` pane (cache-busted for re-saved pictures). Store: guarded close/replace/swap, `CompareDiscardDialog`, Swap carries both times.

## Review Triage Log

- BH1 app close / navigation ignores right drawings -- high, patched (close path; left-recording navigation doesn't touch the right side).
- BH2 Swap double prompt, drawings don't travel -- low, deferred (ledger).
- BH3 Swap position race with link-sync/resume -- low, rejected.
- BH4 activating click draws -- medium, patched.
- BH5 right laser doesn't fade / constant mismatch -- low, patched.
- BH6 Stage re-renders per tick -- medium, patched.
- BH7 label editor differs; no edit/drag -- low, patched (look/Shift+Enter); edit/drag deferred.
- BH8 right side doesn't reload saved annotations -- low, deferred (documented limit).
- BH9 replace test vacuous -- patched.
- BH10 tests for hook/store -- partially patched (engine); hook/store rejected (React/store-bound).
- BH11 Shift+C side effects -- low, patched (peekShapes).
- BH12 projector right side not cache-busted -- low, patched.
- BH13 engine imports from a component -- low, patched.
- BH14 misplaced doc comment -- patched.
