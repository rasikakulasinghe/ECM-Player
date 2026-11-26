---
title: 'Draw/Annotate tool + live Projector mirror'
type: 'feature'
created: '2026-11-26'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
context: []
baseline_commit: '3e13d5c3d07180bf53058c0f3565ce8d6455466a'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The mockup (`resource docs/ECM Player mockup design.html`) shows a Draw/Annotate toolbar on the video stage (pen, line, arrow, circle, rectangle, text, laser, eraser; undo/redo; save-with-drawings) and a Projector window that live-mirrors the stage's current frame, zoom, and drawings. Today `Stage.tsx` has no drawing capability at all, and `ProjectorWindow.tsx` is an independent second player with zero connection to the main stage.

**Approach:** Add an SVG-based drawing overlay (vector shapes, not canvas pixels — matches the mockup and serializes cheaply over IPC) inside Stage's zoom/pan-transformed wrapper, with its own tool/undo state and keyboard bindings. Add new `projector` IPC (open/close toggle, blank toggle, and a throttled live-sync push) so the main renderer broadcasts frame/zoom/pan/drawings to the projector window's renderer, which replaces its current independent player with a pure mirror.

## Boundaries & Constraints

**Always:**
- Gate all new Stage keybindings (`1`-`8`, `Ctrl+Z`/`Ctrl+Y`, `Ctrl+S`, `D`, `U`, `K`) behind the existing guard pattern: `tab === 'player' && selectedRecording && !isTypingTarget(e.target)` (`Stage.tsx:257`), matching `Z`/`F`/`C`.
- `1`-`8` select a drawing tool only while draw mode (`D`) is already on; they do not auto-enable draw mode.
- Keep per-recording drawing layers in memory only (no DB/disk persistence beyond the flattened PNG save) — same session lifecycle as existing zoom/pan/brightness/contrast. Drawings persist across frame scrubbing within a recording and are cleared when `selectedRecording` changes.
- Laser-tool strokes fade (~1s) and are excluded from the undo stack and from the Ctrl+S flattened PNG — they are a live pointer, never a permanent mark.
- `Esc` closes exactly one layer per press, checked in this order ahead of the existing chain at `Stage.tsx:366-389`: Settings → brightness/contrast popover → **exit draw mode** → exit fullscreen → exit zoom. Each layer stops at the first one it finds open (`stopImmediatePropagation`).
- `Ctrl+S` rasterizes the current frame plus all non-laser drawing shapes (bake `filterCss` first, matching `captureFrame`, `Stage.tsx:173-237`) to `<stem>_f<frame>_annotated.png` beside the source file, overwriting on collision (same rule as plain capture).
- Fix `CAPTURE_FILE_PATTERN` in `src/main/scan.ts:16` (currently `/_f\d+$/i`) to also match the new `_annotated` suffix, so annotated saves are excluded from rescan ingestion like plain captures.
- `U` toggles the projector window open/closed (close if already open, per mockup `openProj()`); `K` toggles blank (black screen, window stays open) only while the projector is open.
- The projector mirrors the stage's brightness/contrast filter (decided: projector = stage, live, including B/C) in addition to frame/zoom/pan/drawings.
- Projector sync (frame/zoom/pan/drawings, including the in-progress stroke while drawing) is pushed from the main renderer whenever it changes, throttled (e.g. `requestAnimationFrame` or ~50ms) — not on every pointermove tick uncoalesced.
- When the projector window is open, show a small live indicator in the Stage draw toolbar (matches mockup's `drLive` dot).

**Never:**
- Do not touch `ComparePanel.tsx` — it renders its own independent video element, not Stage's; drawings must not leak into it (confirmed no shared rendering today).
- Do not implement Compare-panel drawing layers, the `L`/`[`/`]`/`Shift+C` bindings, the file-list panel refresh, or the Settings restructure — separately deferred, tracked in `deferred-work.md`.
- Do not use `window.open()`/popup HTML for the projector (that's the mockup prototype's approach) — keep the existing Electron `BrowserWindow` + query-param renderer-selection pattern (`src/main/index.ts:42-77`, `src/renderer/src/main.tsx:7-13`).
- Do not persist drawings to SQLite — in-memory only, per this spec's scope.

</frozen-after-approval>

## Code Map

- `src/renderer/src/components/Stage.tsx` — zoom (11-14, 53-54, 123-147), brightness/contrast (16-21, 57-60, 436-493), fullscreen (62, 149-166, 338-345), `captureFrame` (173-237, canvas→PNG→`saveCapture` pattern to reuse for annotated save), main keydown switch (255-296, guard at 257), capture-phase Esc chain (366-389), toolbar row incl. Projector button (417-536, `window.api.projector.open` at ~525), stage video/img wrapper (560-603 — new SVG overlay goes here, as a sibling inside the same transformed `<div>`).
- `src/renderer/src/ProjectorWindow.tsx` (56 lines) — fully independent today (own `getRecording`/`getPatientTree`/`ensurePlayable` fetches, own `<video>`/`<img>`); entire render body replaced by a pure mirror driven by `projector:sync` pushes.
- `src/main/index.ts:8,42-79` — `projectorWindow` module state, `createProjectorWindow` (currently always destroy+recreate at 43-46 — needs toggle-close semantics for `U`), `projector:open` IPC handler (79). Add `projector:close`/`toggle`, `projector:setBlank`, `projector:sync` forwarding (`projectorWindow.webContents.send(...)`), and notify the main renderer when the projector closes (currently only nulls the main-process ref at 64-66).
- `src/renderer/src/main.tsx:7-13` — reads `?projector=1&recordingId=N` to choose `<ProjectorWindow>` vs `<App/>`; unchanged, still the render-selection mechanism.
- `src/preload/index.ts:39-40,88-90` — `library.saveCapture` (model for new `saveAnnotatedFrame`), `projector.open` (model for the new methods below).
- `src/shared/types.ts:151,192-194` — `PreloadApi.library.saveCapture`, `PreloadApi.projector` (currently only `open`).
- `src/main/ipc/library.ts:85-99` — `library:saveCapture` handler (dirname/stem/ext, `writeFile`, overwrite-on-collision) — model for new `library:saveAnnotatedFrame` handler.
- `src/main/scan.ts:16,134` — `CAPTURE_FILE_PATTERN = /_f\d+$/i` tested against filename stem; must also match `..._f<N>_annotated`.
- `src/renderer/src/lib/isTypingTarget.ts` — reuse as-is for the new text-annotation inline input (so typing in a text shape doesn't trigger `1`-`8`/undo bindings).
- `src/renderer/src/components/ComparePanel.tsx` — confirmed independent (own `videoRef`/`playbackPath`, own `<video>`/`<img>`, lines ~78-87); not touched, not affected.

## Tasks & Acceptance

**Execution:**
- [x] `src/main/ipc/library.ts` -- add `library:saveAnnotatedFrame` handler writing `<stem>_f<frame>_annotated.png`, overwrite-on-collision, mirroring `saveCapture` -- backing IPC for annotated save
- [x] `src/main/scan.ts` -- widen `CAPTURE_FILE_PATTERN` to also exclude the `_annotated` suffix -- prevents annotated PNGs being ingested as recordings on rescan
- [x] `src/shared/types.ts`, `src/preload/index.ts` -- add `library.saveAnnotatedFrame`, and expand `projector` to `{ toggle(recordingId), setBlank(blank), pushSync(payload), onSync(cb), onClosed(cb) }` -- typed renderer-to-main surface per AGENTS.md convention
- [x] `src/main/index.ts` -- `U`-driven toggle closes an already-open projector instead of always recreating; add `projector:setBlank` (renderer-side flag, forwarded), `projector:sync` forwarding to `projectorWindow.webContents`, and emit a closed notification back to the main renderer -- cross-window plumbing
- [x] `src/renderer/src/components/Stage.tsx` -- add drawing state (tool, color, width, text size/bg, shape layer, undo/redo stacks), an SVG overlay rendering pen/line/arrow/circle/rect/text/eraser shapes plus a fading laser trail, `1`-`8` tool-select and `Ctrl+Z`/`Ctrl+Y` bindings gated on draw mode -- core drawing subsystem, matches mockup's `KEY` map
- [x] `src/renderer/src/components/Stage.tsx` -- add `D` to toggle draw mode, insert "exit draw mode" into the capture-phase Esc chain ahead of fullscreen/zoom, add a draw-mode toolbar button and the `drLive` projector indicator -- wires drawing into existing mode/Esc conventions
- [x] `src/renderer/src/components/Stage.tsx` -- `Ctrl+S` composites non-laser shapes over the current frame (reusing `captureFrame`'s canvas+filter approach) and calls the new `window.api.library.saveAnnotatedFrame` -- annotated save
- [x] `src/renderer/src/components/Stage.tsx` -- add `U`/`K` bindings (gated like `Z`/`F`/`C`) calling `window.api.projector.toggle`/`setBlank`, and on frame/zoom/pan/brightness-contrast/drawing change call `window.api.projector.pushSync(...)` throttled to ~one push per animation frame -- projector shortcuts + live mirror source
- [x] `src/renderer/src/ProjectorWindow.tsx` -- replace independent player with a renderer that subscribes via `onSync`, shows the mirrored frame/zoom/pan/drawings (black screen when blanked), and has no interactive controls of its own -- live mirror sink

**Acceptance Criteria:**
- Given draw mode is on and the pen tool selected, when the user drags on the stage, then a freehand stroke appears pinned to the frame content under the current zoom/pan.
- Given at least one shape has been drawn, when the user presses `Ctrl+Z` then `Ctrl+Y`, then the shape is removed then restored.
- Given draw mode, fullscreen, and zoom are all active, when the user presses `Esc` once, then only draw mode exits and fullscreen/zoom remain.
- Given drawings exist on the current frame, when the user presses `Ctrl+S`, then a file named `<stem>_f<frame>_annotated.png` is written beside the source video and a rescan does not list it as a recording.
- Given the projector window is closed, when the user presses `U`, then it opens and begins mirroring the stage's current frame/zoom/drawings live, including an in-progress stroke.
- Given the projector window is open, when the user presses `U` again, then it closes; when the user presses `K` instead, then it shows black without closing, and the stage's drawings continue updating underneath.
- Given a laser-tool stroke is active, when 1 second elapses, then it fades from both the stage and the projector and is absent from any `Ctrl+S` save.

## Review Triage Log

- **Projector shows the wrong recording after switching `selectedRecording` while it's open** (Blind Hunter, Edge Case Hunter, Verification Gap — same root cause) — `high`: `ProjectorWindow.tsx` loads its video/image once from the `recordingId` baked into the window at creation; `Stage.tsx`'s sync-push effect fires on `selectedRecording` changes and keeps pushing frame/shape data for the *new* recording to a projector still showing the *old* one's file, with no error shown. Reachable via an ordinary, always-available interaction (picking a different recording while the projector stays open). → **patch**.
- **Text-annotation `<textarea>` has no `stopPropagation`, so clicking inside it to reposition the cursor re-triggers `beginDraw` and wipes the in-progress text** — `medium`: confirmed — the textarea is a descendant of `stageContainerRef`, whose `onMouseDown` calls `beginDraw`, which unconditionally creates a fresh blank `textEditor` when `tool === 'text'`. → **patch**.
- **Projector window's patient/recording identification was removed entirely** — `medium`: the old header (badge, patient name, filename) is gone; a second-monitor/projector display now has no way to confirm which patient is showing. The frozen intent's "no interactive controls of its own" only requires dropping *controls*, not the read-only identification labels — this is an over-broad implementation choice, not a frozen-intent requirement. → **patch**.
- **`projector:sync`/`projector:setBlank` call `webContents.send` without an `isDestroyed()` guard** — `medium`: a sync message arriving in the gap between `projectorWindow.close()` and the `'closed'` event firing can throw in the main process. Low likelihood, but the fix is a one-line idiomatic guard and the failure mode (uncaught main-process exception) is disproportionately severe. → **patch**.
- **`D`/`U`/`K` keydown cases don't exclude `ctrlKey`/`metaKey`, unlike the `1`-`8` digit cases** (Edge Case Hunter) — `low`-`medium`: Ctrl+D/Ctrl+U/Ctrl+K unintentionally toggle draw mode/projector/blank. Trivial, consistent fix. → **patch**.
- **`projector:*` IPC handlers live in `src/main/index.ts` instead of a dedicated `src/main/ipc/projector.ts`** (Blind Hunter) — `low`: violates AGENTS.md's "one file per IPC domain" convention, but the original `projector:open` handler was *already* there before this change — pre-existing, just grown. → **defer**.
- **`recording.kind === 'other'` renders as `<video>` in the rewritten `ProjectorWindow.tsx`, never firing `onLoadedMetadata`** (Edge Case Hunter) — `low`: real, but `Stage.tsx` has the identical `isImage ? <img> : <video>` pattern today for the same `kind`, unmodified by this diff — pre-existing, not caused by this story. → **defer**.
- **`createProjectorWindow` dropped its own close-existing guard** (Blind Hunter) — `false`: its only remaining caller (`projector:toggle`'s else-branch) already guarantees `projectorWindow` is null before calling it; no path currently triggers a double-open.
- **Shapes/undo cleared on recording switch with no save prompt** (Blind Hunter) — `false`: this exact in-memory, cleared-on-switch, no-persistence behavior is explicitly required by the frozen Boundaries ("Keep per-recording drawing layers in memory only... cleared when `selectedRecording` changes").
- **Ctrl+Z/Ctrl+Y not gated on draw mode, contradicting the Tasks description** (Edge Case Hunter, claim) — `false`: the frozen Boundaries only require gating `1`-`8`; nothing in frozen intent requires gating undo/redo, and letting undo/redo work regardless of draw-mode visibility is reasonable, unsurprising UX.
- **Eraser has no drawn/rendered `Shape` variant** (Edge Case Hunter, low-confidence claim) — `false`: deliberate, documented design choice (erase = remove existing shapes; nothing to render), explicitly called out in Implementation Notes.
- **No window-level `mouseup` fallback if the pointer leaves the OS window mid-drag** (Blind Hunter) — `low`, rejected: reaching outside the window requires first crossing the stage container's own boundary, which already triggers `onMouseLeave` → `endDraw`; the described gap needs an additional OS-level focus-loss scenario, and the fix (a global capture-phase listener) is more than a direct correction.
- **Eraser drag ending outside the container leaves the erase un-pushed to the undo stack** (Edge Case Hunter) — `low`, rejected: same root cause as above (already covered by `onMouseLeave`); real only in the same rare focus-loss scenario.
- **`saveAnnotatedFrame` omits the in-progress (uncommitted) shape** (Blind Hunter) — `low`, rejected: only reachable while physically holding the mouse button down during a drag and simultaneously pressing Ctrl+S; arguably correct that an uncommitted stroke isn't included in a save.
- **Unbounded undo/redo stack growth** (Blind Hunter) — `low`, rejected: bounded in practice by per-recording session length (cleared on recording switch), far below realistic memory limits for manual annotation.
- **Projector-toggle race leaves `projectorOpen` inconsistent with actual window state** (Edge Case Hunter + Verification Gap "Other findings", same root cause: optimistic local state with no ack) — `low`, rejected: needs either near-impossible human timing (closing the projector externally and pressing `U` again within the IPC round-trip) or a rare window-creation failure; the fix needs a larger ack-based state-sync change, more than a direct correction.
- **Projector mirrors via discrete per-tick seeks rather than mirrored play/pause with native smooth playback** (Blind Hunter) — `low`, rejected: an already-disclosed, deliberate tradeoff documented in Implementation Notes, consistent with this app's existing `currentFrame`/`onTimeUpdate` granularity elsewhere; the written acceptance criteria require live mirroring, not smooth playback.

## Implementation Notes

- **Coordinate space:** shape points/bounds are stored in the recording's native media pixel space (`video.videoWidth/videoHeight` or `img.naturalWidth/naturalHeight`), not on-screen CSS pixels, and added `Point`/`Shape`/`ProjectorSyncPayload` to `src/shared/types.ts` with that documented. Both Stage's own SVG overlay and the projector's use an `<svg viewBox="0 0 mediaW mediaH">` with the default `preserveAspectRatio="xMidYMid meet"`, which fits that viewBox into the element's box with the same centered "contain" semantics the `<video>`/`<img>` element's own `maxWidth/maxHeight: 100%` sizing uses -- so shapes line up with the content in both windows without either window needing to know the other's container pixel size. This is a stronger guarantee than a stage-container-relative coordinate space would have given (which would misalign once the projector window's size differs from the main window's), so I used it even though it isn't spelled out in the Code Map. New file: `src/renderer/src/lib/drawingShapes.tsx` (`DrawingLayer` SVG renderer + `drawShapesToCanvas` for the Ctrl+S composite) shared by `Stage.tsx` and `ProjectorWindow.tsx`, per the Design Notes' "one source of truth" intent.
- **Eraser tool:** not a stored `Shape` kind -- dragging with the eraser tool hit-tests existing shapes along the drag path (point/segment/bbox proximity) and removes whichever ones it touches, as one batched `{type:'erase', removed: Shape[]}` undo entry per drag (so one undo press restores everything a single eraser gesture removed). The spec's "SVG overlay rendering ... eraser shapes" is satisfied by this removal behavior rather than a drawn eraser mark, since the shape model is vector (there's nothing to "erase to" pixel-wise).
- **Projector playback:** the projector window still loads the same recording locally via `ensurePlayable` (cheap: just a `<video>`/`<img>` + seeks) rather than streaming frames over IPC. On each sync it sets `video.currentTime = frame/fps` if drifted, rather than mirroring a play/pause state -- deterministic and simple, and sufficient for the written acceptance criteria (frame/zoom/drawings), at the cost of looking like discrete scrubbing rather than buttery playback if the main window's own video frame rate is very high. Flagged as the one piece most worth a second look if smooth native playback turns out to matter.
- **Blank toggle:** `K` calls `projector.setBlank(blank)` on its own channel (immediate, doesn't wait for a sync tick); the main process merges the latest `blank` flag into whatever it last forwarded on `projector:sync` and re-sends, so the projector's `onSync` is the only inbound channel it needs (matches the `PreloadApi.projector` shape in the Tasks list, which has no separate `onSetBlank`).
- **Text tool:** click-to-place opens a real `<textarea>` (positioned in plain screen coordinates, outside the zoom/pan transform, so typing isn't affected by zoom) that commits to a `text` shape on Enter/blur. `isTypingTarget` already recognizes it, so `1`-`8`/undo/redo don't fire while typing, per the Code Map's reuse note. Pressing Esc while typing is handled by the existing "exit draw mode" Esc layer (discards the in-progress text box as a side effect of leaving draw mode) rather than being modeled as its own Esc layer, since the frozen Esc order only lists draw mode, not text-editing, as a layer.
- **Stroke width/font size** are entered as a small on-screen-feeling slider value and converted to native pixels at the moment a shape is created/committed (divided by the current contain-fit scale), so a stroke looks similarly thick regardless of the recording's native resolution, then scales normally with zoom afterward like any other vector annotation.
- Not manually exercised end-to-end in a running Electron window (no interactive GUI driver available in this environment) -- verified via `npm run typecheck` and `npm run build` only, both clean. Worth a manual pass per the spec's own "Manual checks" list before treating this as done-done, especially: eraser hit-testing feel, projector alignment on a real second monitor, and the laser fade timing.

## Design Notes

**Sync payload shape (renderer → main → projector renderer):** `{ frame: number, zoom: number, pan: {x,y}, brightnessContrast: {b,c}, shapes: Shape[], inProgress?: Shape }` where `Shape` is a small discriminated union (`{kind:'pen'|'line'|'arrow'|'circle'|'rect'|'text'|'eraser', ...points/bounds/color/width/text}`) — the same shape list drives both the stage's own SVG render and the projector's, so there is exactly one source of truth serialized over `projector:pushSync`.

**IPC naming:** keep the existing bare `ipcRenderer.send('projector:open', ...)` style for fire-and-forget commands (`toggle`, `setBlank`), and use `ipcRenderer.send` + `webContents.send` (not `invoke`) for `pushSync` since it's a one-way, high-frequency, no-response broadcast — matches the existing `projector:open` precedent rather than the request/response `invoke` pattern used by `saveCapture`.

## Verification

**Commands:**
- `npm run typecheck` -- expected: no TypeScript errors across main/preload/renderer
- `npm run build` -- expected: electron-vite build succeeds

**Manual checks (if no CLI):**
- Open a recording, draw with each of the 8 tools, confirm shapes stay pinned under zoom/pan changes.
- Open the projector (`U`), confirm live mirroring of frame/zoom/drawings including an in-progress stroke; blank with `K`; confirm stage drawings keep updating while blanked.
- `Ctrl+S` an annotated frame, confirm the file exists with the `_annotated` suffix and does not reappear as a new recording after a library rescan.
- Switch recordings, confirm drawings clear for the new recording and are not shared across recordings.
