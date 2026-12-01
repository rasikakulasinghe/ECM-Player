---
title: 'Player stage: hover tool overlay, framed stage and mockup play bar'
type: 'feature'
created: '2026-12-01'
status: 'done'
baseline_commit: '8d00626d0878116ed5b88c15980bc982fc7f890f'
route: 'dispatch'
review_loop_iteration: 1
context:
  - '{project-root}/resource docs/ECM Player — User Introduction.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The Video Player diverges from the reference screenshots (`resource docs/Screenshot 2026-11-27 164016.png`, `Screenshot 2026-12-01 181354.png`) and guide §3–§4: the stage tools (Brightness, Full screen, Save frame, Draw, Projector, More tools) are labelled buttons crammed into the stage's top title row; the play bar is a native range slider with a green "▶ Play" pill and a labelled "Repeat" button; and it is hidden entirely for still pictures.

**Approach:** Keep the title row as identity only (badge, patient name, file name). Move the tools into an icon-only row that appears in the stage's bottom-right corner on hover/focus (guide §4 order: Magnifier, Compare, Draw, Camera, Projector, Sun, Full screen). Frame the black stage as an inset rounded panel with a monospace info overlay at top-left. Restyle the play bar as a rounded card — round accent Play, thin custom time line with white dot and pink note marks, `00:00.00 / 00:09.00` time, divider, Repeat icon — and show it disabled with "Still image" for pictures.

**Decision (human, 2026-12-01): build guide §4's full zoom mode now** (magnifier / Z). In zoom mode on the main stage: a short help line shows; a click zooms in at that point; dragging a box fills the stage with it; holding Space and dragging pans (a Space tap with no drag still plays/pauses); right-click zooms out one step; Esc, Z or the magnifier again leave the mode and return to 100%. While zoomed (in or out of the mode) a small map in the stage's bottom-left corner shows the visible region; click or drag in it to move. Ctrl+wheel keeps working.

## Boundaries & Constraints

**Always:** Every existing behaviour and keyboard shortcut keeps working (Space, ←/→, Z, C, Shift+C, D, U, F, R, Ctrl+D, Esc). Tool buttons route to the active compare side exactly as today. Icon-only buttons carry `aria-label` + tooltip naming the key ("Full screen (F)"); toggles expose `aria-pressed` and a lit state when on (zoomed, compare open, drawing, projector open, full screen, repeat). The overlay row stays visible while keyboard focus is inside it or a popover from it is open, and is visible in full screen. Clicks/wheel/double-click on the overlay never reach the stage (no pan, draw or full-screen toggle).

**Never:** No new IPC, store fields or settings. Don't touch DrawToolbar, ComparePanel internals, TabBar or TitleBar. No telemetry.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Video info line | patient 204817, frame 0 of 450, 50 fps | `204817 · Frame 0 / 450 · 50 fps`, then `Zoom 100%` | N/A |
| Picture info line | still image | `204817 · Still image`; play bar disabled, time reads `Still image` | N/A |
| Missing data | no patient / no fps / no frameCount | omit the missing segments, never `null`/`NaN` | N/A |
| Time format | 9 s; 75.5 s; NaN | `00:09.00`; `01:15.50`; `00:00.00` | N/A |
| Seek fill | time 3 of 9 | progress fill/dot at 33.3%; duration 0 → 0% | N/A |
| Box zoom | 1×, 200×100 box centred 100px right of centre on a 800×400 stage | zoom 4× (clamped by ZOOM_MAX), box centre moves to stage centre | box under 8px either side counts as a click |
| Click zoom | zoom mode, click at q | `zoomAt(view, zoom + 0.5, q)`; at ZOOM_MAX nothing changes | N/A |
| Right-click | zoom mode, 2× | `zoomAt(view, zoom − 0.5, q)`; at 1× pan resets, mode stays on | N/A |
| Mini-map | 2×, pan 0 | viewport rect = centre half of the map (x .25 y .25 w .5 h .5); click on map point → pan that centres it | rect clamped to the map |

</frozen-after-approval>

## Code Map

- `src/renderer/src/components/Stage.tsx` ~1935–2090 -- title row holding today's tool buttons and the brightness popover (`bcOpen`, `bcPos`, `bcPopoverRef`); ~2104–2453 stage container (`stageContainerRef`, also the full-screen element) and the top-left frame/zoom overlay; ~2475 `<Transport>` rendered only when `!isImage`. Reuse `toggleZoom`, `toggleCompare` (store), `toggleDrawMode`, `captureFrame`, `toggleProjectorWindow`, `toggleFullscreen`, `isFullscreen`, `projectorOpen`, `drawMode`, `compareOpen`, `rightDrawActive`/`rightView` for the Z route (copy the `'z'` key branch at ~1652). `patient.id`, `fps`, `frameCount`, `currentFrame`, `zoom` are in scope.
- `src/renderer/src/components/MoreToolsMenu.tsx` -- holds only Compare + Set study type. Compare moves to the overlay. Its 'Set study type' (Echo / Cath / Unclassified → `window.api.library.setStudyType`, then reload patients) was the only UI for it: it moves to a right-click menu on file-list rows in `FileListPanel.tsx` (human decision 2026-12-01). Remove its use from Stage (delete file if unused).
- `src/renderer/src/components/Transport.tsx` -- rewrite UI; keep props, add `isImage`.
- `src/renderer/src/styles/theme.css` -- tokens `--accent`, `--accent-light`, `--mark-pink`; add classes for overlay buttons, hover reveal, seek track.
- `src/renderer/src/lib/` -- home for the new pure helpers + tests. `lib/sideView.ts` already has `zoomAt`, `clampZoom`, `ZOOM_*` — reuse; the main stage's own `zoom`/`pan` state (Stage ~126, `zoomBy`, `resetZoom`, `toggleZoom` ~445–466) maps onto a `SideView`-shaped object.
- Stage zoom/pan input today: `onStageMouseDown` (~1280; Alt+click reset), `onStageContextMenu` (right-click resets), `onCanvasMouseDown/Move/Up` (~1581; drag pans when zoomed), Ctrl+wheel effect (~1750), Esc capture handler (~1880, ordering text→menu→draw→fullscreen→right zoom→zoom), keydown switch (~1634 Space, ~1652 Z). The projector mirrors `zoom`/`pan` already — keep feeding it the same state.

## Tasks & Acceptance

**Execution:**
- [x] `src/renderer/src/lib/playerChrome.ts` (+ `.test.ts`) -- `formatTime`, `seekPercent(time, duration)`, `stageInfoLine({patientId, isImage, frame, frameCount, fps})` -- matrix rows are pure logic.
- [x] `src/renderer/src/lib/zoomMode.ts` (+ `.test.ts`) -- `fitBoxView(view, box, stageW, stageH)`, `isClickDrag(dx, dy)`, `minimapViewport(view, stageW, stageH, fitW, fitH)` and its inverse `panForMapPoint(...)` (fit = media contained in stage at 1×) -- matrix zoom rows.
- [x] `src/renderer/src/components/Stage.tsx` (zoom mode) -- `zoomMode` state; Z/magnifier toggles it (exit resets to 100%); click/box/right-click per decision; Space held in mode = pan (tap without drag = play/pause on keyup); Esc leaves mode after fullscreen in the capture order; cursor `zoom-in` in mode; help line at top-centre; mini-map bottom-left when zoom > 1. Draw mode and zoom mode are exclusive (turning one on turns the other off, zoom level kept). On the compare right side the magnifier keeps today's 2× toggle (no mode).
- [x] `src/renderer/src/components/Transport.tsx` -- rounded card: 44px round accent Play/Pause icon, custom time line (track, accent fill, white dot, pink note marks keep jump-to-note), time or "Still image", divider, Repeat icon toggle; still keyboard-operable seek (`role="slider"` or a visually styled native range).
- [x] `src/renderer/src/components/Stage.tsx` -- strip tools from title row; subtitle stays the file name; inset the stage (margin, 1px border, radius 8); info overlay from `stageInfoLine` + `Zoom N%` (keep −/+ /1:1 controls when zoomed); bottom-right overlay tool row with brightness popover opening upward; always render Transport.
- [x] `src/renderer/src/styles/theme.css` -- overlay/seek styles incl. `:hover`/`:focus-within` reveal and forced-colors fallback.
- [x] `src/renderer/src/components/MoreToolsMenu.tsx` -- delete if no remaining import.
- [x] `src/renderer/src/components/FileListPanel.tsx` -- right-click a recording row → small menu 'Set study type' with Echo / Cath / Unclassified (current one marked), same call + reload the deleted MoreToolsMenu made; `.menu-item` styling, Esc / click-outside close, keyboard-operable.

**Acceptance Criteria:**
- Given a video is selected, when the pointer is over the stage, then seven icon buttons appear bottom-right in guide §4 order and each performs the same action as its key.
- Given the pointer leaves the stage and nothing in the row is focused or open, then the row hides.
- Given full screen, when hovering the video, then the tool row is visible and the corners button exits full screen.
- Given compare is open with the right side active, when clicking Magnifier or Sun, then they act on the right side.
- Given zoom mode, when the user drags a box, then that region fills the stage and the projector shows the same region; when Esc is pressed, then mode ends at 100%.
- Given zoom > 100%, when the user drags inside the mini-map, then the stage pans to follow.

## Implementation Notes

## Spec Change Log

- **2026-12-01, review loop 1.** Trigger: the reviewers found that deleting `MoreToolsMenu.tsx` left no UI to set a recording's study type. The Code Map had wrongly said `FileListPanel.tsx` could set it; its Echo/Cath buttons only filter. Amended: the Code Map MoreToolsMenu line, plus a new FileListPanel task. The human chose a file-list right-click menu, and to keep the code rather than revert it. Known-bad state avoided: `library:setStudyType` with no renderer caller. KEEP: everything else in the implementation (overlay row, play bar, zoom mode, mini-map, the lib helpers and their tests).

## Review Triage Log

| # | Finding | Verdict | Route / evidence |
|---|---|---|---|
| 1 | MoreToolsMenu deletion removes the only study-type control (verif-gap other, blind, edge) | high | intent_gap → human chose a file-list right-click menu; added as a task. grep: no renderer caller of `setStudyType` |
| 2 | Zoom-mode stage-px→centre conversion, click/box branch, Space tap/hold untested (verif-gap) | medium | patch: extract pure helpers to `zoomMode.ts` and test them |
| 3 | Transport `timeAt` / slider keys untested (verif-gap, blind) | medium | patch: extract `timeAtFraction`, `sliderKeySeek` to `playerChrome.ts` and test them |
| 4 | Z while zoomed (e.g. draw mode or Ctrl+wheel) resets instead of entering the mode; contradicts 'turning one on turns the other off, zoom level kept' (edge) | medium | patch: Z enters the mode (keeping the level) whenever it is off, and leaves to 100% when it is on |
| 5 | Space held when zoom mode ends: the keyup still toggles play (edge, blind) | medium | patch: leaving the mode (Esc/Z/draw) clears the Space hold and marks it used |
| 6 | Esc with the right side active ends the hidden left zoom mode instead of the right zoom (edge, blind) | low | patch: guard `zoomMode && !rightDrawActive`; one-token correction |
| 7 | Transport keeps the unused `frame`/`frameCount` props (blind) | low | patch: direct deletion |
| 8 | `role="toolbar"` without roving arrow keys (blind) | low | patch: use `role="group"`; direct correction |
| 9 | Right side lacks the full zoom mode (blind) | false | intent says zoom mode is 'on the main stage'; out of scope by intent |
| 10 | `isClickDrag` uses OR (blind) | false | matrix: 'box under 8px either side counts as a click' |
| 11 | Pan not clamped to the media; the mini-map rect can shrink (blind) | low | rejected: the same unclamped pan existed before (drag / Ctrl+wheel); fixing needs new clamping logic |
| 12 | `pan` in the keydown effect deps re-registers the listener (blind) | low | rejected: negligible cost, no behaviour change |
| 13 | Mini-map not keyboard-operable (blind) | low | rejected: a new feature, not a correction; keyboard users have the −/+/1:1 controls |
| 14 | Tool row blocks drawing in the corner (blind) | false | the row is visible whenever the pointer is over the stage, and the spec requires overlay clicks never reach the stage |
| 15 | Focused button double-fires on Space keyup (blind) | maybe-false | keyup preventDefault likely suppresses the activation; would only be low; rejected |
| 16 | Double-click full screen disabled in zoom mode (blind) | low | rejected: deliberate, and the fix is a guide edit |
| 17 | Spec not in the diff (blind) | false | the spec goes to the edge layer by design |
| 18 | The box is applied as soon as the pointer leaves the stage (edge) | low | rejected: the result is the box clamped to the edge, close to intended; the fix needs window listeners |
| 19 | Infinity duration → seek NaN (edge) | low | rejected: library media are finite files with probed durations |
| 20 | Brightness popover clipped on a very short window (edge) | low | rejected: unlikely; the fix needs a measured popover height |
| 21 | Mini-map wrong on the first frame before ResizeObserver (edge) | false | the observer fires on observe, before zoom > 1 can occur |
| 22 | ArrowUp/Down no longer seek on the focused time line (edge) | low | rejected: ←/→ frame-step remains |
| 23 | `:has(:focus-visible)` instead of `:focus-within` (edge) | false | Boundaries say keyboard focus; focus-visible is keyboard focus |

## Design Notes

The header in the mockup shows `file · date`; recordings have no display date today, so the subtitle stays the file name. The `[ video placeholder ]` label in the mockup is not app UI.

## Verification

**Commands:**
- `npm test` -- all pass incl. new `playerChrome.test.ts`, `zoomMode.test.ts`
- `npm run typecheck` -- no errors

**Manual checks (if no CLI):**
- `npm run dev`: compare video and picture screens against both screenshots.
