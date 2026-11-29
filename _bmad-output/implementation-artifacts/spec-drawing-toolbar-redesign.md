---
title: 'Drawing toolbar redesign (guide §6 parity)'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'dispatch'
baseline_commit: '874ec453201a180145279a136e0b31aa278d36e9'
review_loop_iteration: 0
context:
  - '{project-root}/resource docs/ECM Player — User Introduction.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §6 and the mockup describe a grouped vertical drawing toolbar on the left of the video (✕ / Pen▸{freehand,line,arrow} / Shape▸{circle,rect} / T▸{S,M,L,Background} / Laser / Eraser▸{Clear all} / Colour▸5 swatches / Width▸3 levels / Undo / Redo / green camera / ▴ shrink), a post-close "N drawings on screen" box with Save/Clear, click-to-edit and drag-to-move text labels, and Shift-drag for perfect circles/squares. Today `Stage.tsx` shows a flat horizontal row of 8 buttons above the video, a native colour input, continuous width/text-size sliders, no shrink or post-close box, text labels that can never be edited or moved, no Shift constraint, an eraser without clear-all, and a laser that takes the chosen colour instead of always red.

**Approach:** Replace the horizontal draw row with a new `DrawToolbar` component overlaid on the stage's left edge, following the mockup's structure, swatch colours and interaction (clicking a group selects its last-used tool and toggles its side flyout). Extend `Stage.tsx`'s drawing logic for text edit/move, Shift constraint, clear-all and the post-close box, all through the existing undo/redo history.

## Boundaries & Constraints

**Always:**
- Keys 1–8, D, Esc, Ctrl+Z/Y/S keep working exactly as now; a digit key also updates that group's last-used tool.
- Every new mutation (text edit, text move, clear-all, post-close Clear) is undoable/redoable through `undoStack`/`redoStack`.
- Mouse/wheel/double-click events on the toolbar and post-close box must not reach the stage (no stray strokes, pans, fullscreen toggles, or frame steps).
- Toolbar lives inside `stageContainerRef` so it shows in full screen; Live projector dot moves into it.
- Colours exactly: white `#ffffff`, blue `#3d9cff`, yellow `#ffd23f`, red `#ff4d4d`, green `#3ddc84`; default red. Laser always red `#ff4d4d`.
- Saved-annotation (AD-10) behaviour is unchanged: seeding, `savedShapeIds`, base-image swap, in-place re-save.

**Never:**
- No change to `Shape`/`DrawTool` types in `src/shared/types.ts`, the projector payload shape, IPC, or the DB.
- No drawing in `ComparePanel` (separate deferred item).
- Do not remove the top-bar Draw/Exit draw button.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Group flyout | Click Pen group | Selects last-used of pen/line/arrow and toggles flyout to its right; picking an option selects it and closes the flyout | Click elsewhere / Esc closes flyout first (before exiting draw mode) |
| Shrink | Click ▴ | Toolbar collapses to one button showing current tool; ▾ or that button restores | N/A |
| Text edit | Text tool, click existing label (no drag) | Editor opens prefilled with label's text, keeping its colour/size/bg; original hidden while editing; Enter commits as one undoable change | Empty text on commit deletes the label (undoable); Esc cancels, label unchanged |
| Text move | Text tool, press on label and drag >3px | Label follows pointer; one undoable move on release | N/A |
| Shift | Circle/rect drag with Shift held | Bounding box forced square (sign of each axis preserved) | N/A |
| Clear all | Eraser ▸ Clear all | Removes every shape in `shapes`; toast "Drawings cleared — Ctrl+Z brings them back" | No shapes → no-op, no history entry |
| Post-close box | Draw mode off, `unsavedShapes.length > 0` | Small box on left edge: pencil with count badge (re-enters draw mode), Save (`saveAnnotatedFrame`), Clear (removes unsaved shapes, undoable) | Hidden when count is 0 or no recording |

</frozen-after-approval>

## Code Map

- `src/renderer/src/components/Stage.tsx` -- all drawing state/logic. Reuse: `TOOLS`/`TOOL_BY_DIGIT` (33-53), `HistoryAction` (55), `TextEditorState` (57), `hitTestShape` (117), `buildDraggableShape` (143, laser colour), state (227-240), `beginDraw`/`continueDraw`/`endDraw`/`eraseAt` (723-813), `undo`/`redo` (853-876), `commitText` (878), `exitDrawMode` (912), `saveAnnotatedFrame` (600), `unsavedShapes`/`stageShapes` (321-323), digit keys (1117-1126), capture-phase Esc chain (1248-1276), horizontal draw row to delete (1446-1508), stage container + text editor overlay (1522-1648). Top-bar Draw button (1415-1428) stays.
- `src/renderer/src/components/DrawToolbar.tsx` -- new; presentational, props-driven (no store access). Visual reference: mockup `role="toolbar"` block in `resource docs/ECM Player mockup design.html` (search `aria-label="Drawing tools"`) and its `drVals` script (icon paths, 38px buttons, `#1f7f99` active, flyout styling).
- `src/renderer/src/lib/drawingShapes.tsx` -- read-only reference for text box metrics (`boxW`/`boxH`); do not change.

## Tasks & Acceptance

**Execution:**
- [x] `src/renderer/src/components/DrawToolbar.tsx` -- create the vertical toolbar (`role="toolbar"`, `aria-orientation="vertical"`, `aria-label` on every icon button, `aria-pressed` on tool/option buttons, `aria-expanded` on ▸ triggers), flyouts, mini mode, Live dot; export the colour/width/text-size preset constants -- isolates ~250 lines of UI from the 1700-line Stage.
- [x] `src/renderer/src/components/Stage.tsx` -- delete the horizontal draw row; render `DrawToolbar` in the stage container with stopPropagation wrappers; add group last-used + flyout + mini state (persist across recordings like `tool`/`color`); replace width/text-size state with presets; Esc closes an open flyout before exiting draw mode; laser always red; Shift square constraint in `continueDraw`; text hit-test/edit/move with a new `{ type: 'replace'; before: Shape; after: Shape }` history action (handled in `undo`/`redo`); clear-all and post-close box using the existing `erase` action -- the behaviour changes.

**Acceptance Criteria:**
- Given draw mode is on, when the stage renders, then no horizontal draw row exists and the vertical toolbar is centred on the stage's left edge with buttons in guide order.
- Given a label was edited, moved, or cleared, when the user presses Ctrl+Z then Ctrl+Y, then the previous state is restored and then re-applied.
- Given the projector is open, when drawings change (including text edit/move), then the projector reflects them via the existing sync.
- Given Esc is pressed in draw mode with no flyout open, then draw mode exits and drawings stay on screen (post-close box appears).

## Design Notes

Presets (screen px, converted to native via `computeFitScale` as today): width Thin 2 / Medium 4 / Thick 7 (default Medium); text Small 14 / Medium 20 / Large 30 (default Medium); text Background on by default (current behaviour).

Text drag: on mousedown with text tool, topmost text shape where `hitTestShape(s, p, 0)` → store `{ shapeId, startPoint, origAt, moved:false }` in a ref; mousemove beyond 3 screen px sets `moved` and updates `at` live; mouseup → if moved push `replace`, else open editor for that label. Post-close Clear and Clear all reuse `{ type: 'erase', removed }` so undo restores them.

## Verification

**Commands:**
- `npm run typecheck` -- expected: no errors
- `npm run build` -- expected: succeeds

**Manual checks (if no CLI):**
- In the running app: every I/O matrix row; digits 1–8 switch tools and update group icons; toolbar clicks never draw; toolbar visible in full screen.

## Implementation Notes

- Toolbar hover/active backgrounds live in `theme.css` (`.draw-tb-btn`, `.draw-tb-more`, `.draw-tb-save`) so hover can override them; inline styles carry only layout.
- Toolbar and post-close box sit in `stageContainerRef`; React `mousedown`/`dblclick`/`contextmenu` are stopped on their wrappers. The stage wheel listeners are native and run before React's, so they skip events whose target is inside either overlay (`isOverDrawUi`).
- An open flyout swallows the next click on the stage (closes, does not draw); a window `mousedown` listener closes it for clicks anywhere else.
- Esc chain in draw mode: brightness popover, then open text editor (cancel), then flyout, then exit draw mode.
- Text editor keeps its own font size/colour/background, so editing a label keeps that label's look. A cancelled editor is marked by id so its unmount blur cannot commit it.
- Edited or moved labels keep their own id. For a label already burned into the saved annotation (AD-10), the change shows outside draw mode and on the projector only after the next save, the same as erasing a saved shape.
- Text size S/M/L and colour/width picks close the flyout; the Background toggle keeps it open.
- Not run by hand in the Electron app: only typecheck and build were run.

## Spec Change Log

## Review Triage Log

Round 1 (Blind Hunter = BH, Edge Case Hunter = ECH, Verification Gap = VG).

| # | Finding | Verdict | Evidence / route |
|---|---------|---------|------------------|
| BH1 | Edited/moved saved label shows twice outside draw mode and on projector (fresh id → in `unsavedShapes` + burned-in copy) | medium | Confirmed: `stageShapes = unsavedShapes` outside draw mode overlays the forked copy on the annotated file. **patch**: keep the label's id (same semantics as erase). |
| BH2 | "Clear all" toast claims cleared, but saved shapes stay burned into the file until re-save | low | Real, same pending-until-save model as pre-existing erase of saved shapes. **defer** (grouped with BH1 residual: no "unsaved changes to saved annotation" indicator). |
| BH3 / ECH3 | New label grows by zoom factor on commit (editor at screen px, stored `/scale` ignoring zoom) | medium | Confirmed, but pre-existing: old `commitText` used `textSizePx / scale` and the editor showed `textSizePx`. **defer**. |
| BH4 | No way to restyle an existing label | false | Frozen matrix row says editing keeps the label's colour/size/bg — by design. |
| BH5 | Custom colour picker / free sliders removed, defaults changed | false | Frozen Intent and Always rules mandate 5 swatches and presets; defaults are the spec's choices. |
| BH6 | Toolbar lacks roving tabindex/arrow keys; no focus-visible style | low | `theme.css:69` already gives every `button:focus-visible` an outline (focus part false); all controls are native tab-reachable buttons like the old row. Arrow-key nav would add complexity for rare use — rejected. |
| BH7 | Group click always opens its flyout | false | Matches the frozen matrix row and mockup `drVals` ("Clicking a group selects its last-used tool and expands the whole group sideways"). |
| BH8 | Tall toolbar (~460px) may clip on short stages | maybe-false | Window `minHeight: 700` (`src/main/index.ts:15`); whether the stage drops below ~460px needs a measurement at min size. ▴ mini mode is a workaround. **defer** (unverified medium). |
| BH9 | Post-close Save not disabled on `!playbackPath`; tooltip wording | low | Real (handler guards, but button looks live). **patch** (add `disabled`); wording part cosmetic, rejected. |
| BH10 | Post-close box duplicates icons/styles | low | Two copies may drift visually; no functional harm; fix is a refactor — rejected. |
| BH11 | Hardcoded colours instead of theme tokens; red literal repeated | low | Literals copied from the mockup; no theme switcher exists to diverge from. Rejected. |
| BH12 | Esc capture listener re-registers per keystroke; textarea Esc branch unreachable | low | Negligible cost; dead branch harmless. Rejected. |
| BH13 | Shift press/release without moving doesn't update shape | low | Real but cosmetic; next mouse move applies it. Rejected. |
| BH14 | Right/middle button on a label starts drag/edit | low | Pre-existing: draw mode already starts strokes on any button (`onStageMouseDown`). **defer**. |
| BH15 / VG1–3 | No tests for replace undo/redo, id handling, click-vs-drag, cancel-blur guard, Shift constraint, group memory | medium | Pre-verified gap; repo has no test harness (`package.json` has no test runner). **defer**. |
| VG-o1 | Undo of an emptied-label delete restores it on top of later shapes | low | Same append-on-undo behaviour as the pre-existing erase action. Rejected. |
| VG-o2 | `endDraw`/eraser bypass `pushHistory` | low | Behaviour identical; no named divergence. Rejected. |
| ECH1 | Recording change while text editor focused: unmount blur may commit stale shapes into new recording | maybe-false | Pre-existing (old code had same `onBlur={commitText}` + reset effect); depends on whether Chromium fires blur on removal. **defer** (unverified medium). |
| ECH2 | Dragged label not clamped to media bounds | low | User-directed placement; new labels can already be placed in letterbox area. Rejected. |
| ECH4 | Esc/D mid-drag leaves an un-undoable move | low | Confirmed: `exitDrawMode` drops `textDragRef` after `continueTextDrag` mutated `shapes`. **patch** (restore original shape). |
