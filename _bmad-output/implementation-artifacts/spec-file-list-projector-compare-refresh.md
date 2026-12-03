---
title: 'File list thumbnails, top-bar projector that stays open, compare view refresh'
type: 'feature'
created: '2026-12-03'
status: 'done'
baseline_commit: '914ad0ea67a01cfd67c3337ca66740262003ee2f'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The right-side file list and the compare view do not look like the mockup screenshots in `resource docs/sc/`. The projector button is hidden in the hover tools on the video, and the projector window closes whenever another file is opened.

**Approach:** Restyle `FileListPanel` and the compare view to match the screenshots, move the projector toggle to the top toolbar, and let the open projector window follow whichever file is opened.

## Boundaries & Constraints

**Always:**
- File list: "PATIENT FOLDER" + patient name + hide arrow; segmented layout (1 / 2 / list) and size (three square icons) controls; segmented All/Echo/Cath and All/Images/Videos filters. List cards: thumbnail, badge, file name, "date · mm:ss · fps" (pictures: "date · Picture"). Grid tiles: badge top-left, duration or "Picture" bottom-right. The playing item has an accent frame and a play dot. Captures show IMG plus a gold "CAPTURE f<n>" chip ("CAPTURE" if the name has no frame number). Missing values are left out.
- Existing file list behaviour stays: click, Ctrl+click compare, drag to playlist, study-type menu, filter banner, collapse, persisted view, name masking.
- Projector toggle lives only in the top toolbar (nav row), lit while open, and works from every tab; U and K keep working on the Player.
- The projector closes only on the toggle/U, its own window close, or the main window closing. Opening any file (any patient, picture, video, playlist item, compare side) switches it to that file; blank stays on across switches.
- A switch never shows the previous file's drawings, zoom or brightness on the new file, and the projector honours Hide patient names.
- Leaving the Player tab freezes the projector (paused). With no recording selected it shows black.
- Compare view: one toolbar above both panes (Linked, Swap, status text, zoom, brightness, Draw, C, Both, Close compare) replacing the hover tools while comparing; each pane has a header (badge, file name · patient, Active chip, Left/Right, change button on the right) and frame/fps and time overlays; one play bar below. Existing compare shortcuts, per-side drawing/zoom/brightness, unlinked right play bar and save flows stay.
- Linked playback keeps a time offset (right = left + offset), replacing proportional sync and the earlier "proportional only" decision in `spec-compare-panel-enhancements.md`. It starts at 0; unlinking, lining the sides up and relinking keeps that gap; Swap negates it; a new file on either side resets it to 0. The status text reads "Offset +0.00 s" while linked and "Left/Right side active" while unlinked. Outside the right file's range the right side holds its first or last frame.
- "Comparison windows" means the side-by-side view only; the "Compare side by side" chooser dialog is unchanged.
- Update `resource docs/ECM Player — User Introduction.md` §3, §7, §13 to match.

**Never:** No network calls, DB schema or dependency changes. No new projector preload calls unless the projector page needs one. No full screen button in the compare toolbar. No changes to Playlists Manager or Converter screens beyond the shared top toolbar.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Switch file | projector open, A playing, pick B (other patient) | window stays, shows B; button stays lit | B fails to prepare: "Couldn't load this recording." |
| Blanked switch | blank on, pick B | stays black; K shows B | — |
| No selection | selected recording cleared | black, window stays open | — |
| Tab leave | video playing, open Converter | projector paused on that frame | — |
| Toggle with no file | nothing selected, projector closed | toolbar button disabled | — |
| Capture chip | `x_f96.png`, source capture | IMG + "CAPTURE f96" | no `_f<n>`: "CAPTURE" |
| Missing metadata | fps/duration/date null | those parts omitted, no stray "·" | — |

</frozen-after-approval>

## Code Map

- `src/renderer/src/components/FileListPanel.tsx` -- whole panel; keep `PANEL_WIDTH`, `StudyTypeMenu`, handlers, `ecm.fileListView` storage.
- `src/renderer/src/lib/badge.ts` -- `badgeFor`; used elsewhere, don't change its output.
- `src/renderer/src/lib/playerChrome.ts` -- `formatTime`, `stageInfoLine`.
- `src/renderer/src/components/TitleBar.tsx:131-158` -- nav-row buttons; add projector toggle.
- `src/renderer/src/components/Stage.tsx` -- projector state `:229-237`, toggle/blank/close-on-change `:1611-1658`, sync push `:1660-1697` (returns early with no selection), keys U/K `:1858-1865`, stage tool `:2661-2673` (remove), `live={projectorOpen}` `:2363`, hover tools `:2607-2771`, brightness popover `:2695`, combined save `:598`. Move open/blank state to the store; on a recording change check that no payload mixes the new id with the old file's view state.
- `src/renderer/src/App.tsx` -- always mounted; subscribe `projector.onClosed` / `isOpen` here.
- `src/renderer/src/state/store.ts:299-367,966-1019` -- compare state, `swapSides`, `compareSwapTo` (only serves the close-on-change rule).
- `src/renderer/src/lib/compareRules.ts` (+ test) -- remove `projectorClosesOnChange`/`compareSwapTo`.
- `src/renderer/src/ProjectorWindow.tsx` -- already follows `payload.recordingId` (`recordingToSwitchTo`); needs the idle/black state and no stale payload across a switch.
- `src/main/ipc/projector.ts`, `src/shared/types.ts:484` -- sender checks stay; add any idle flag to `ProjectorSyncPayload`.
- `src/renderer/src/components/ComparePanel.tsx:268-287` (link sync), `:400-467` (header to replace), `ActiveTag`.
- `src/renderer/src/components/Transport.tsx`, `src/renderer/src/styles/theme.css` -- play bar and tokens.
- `resource docs/ECM Player mockup design.html` -- minified; search `isCmp`, `linkCmp`, `swapCmp` for the compare layout and offset rules.

## Tasks & Acceptance

**Execution:**
- [x] `src/renderer/src/lib/fileCard.ts` (+ test) -- pure meta line and capture chip -- testable
- [x] `src/renderer/src/components/FileListPanel.tsx`, `styles/theme.css` -- new header, segmented controls, list cards, grid tiles
- [x] `src/renderer/src/state/store.ts`, `App.tsx`, `components/TitleBar.tsx` -- projector state, subscription, toolbar button
- [x] `src/renderer/src/components/Stage.tsx`, `ProjectorWindow.tsx`, `src/shared/types.ts`, `lib/projectorMirror.ts` (+ test) -- follow file changes, freeze on tab leave, black when idle
- [x] `src/renderer/src/lib/compareRules.ts` (+ test) -- drop close-on-change; add the offset link rules (target time, relink, swap) with range clamping
- [x] `src/renderer/src/components/CompareToolbar.tsx`, `Stage.tsx`, `ComparePanel.tsx`, `theme.css` -- unified toolbar, pane headers and overlays
- [x] `resource docs/ECM Player — User Introduction.md`, `components/SettingsModal.tsx` -- text matches the new behaviour

**Acceptance Criteria:**
- Given any tab and a selected recording, when the toolbar projector button is clicked, then the window opens or closes and the button state matches.
- Given compare mode, when it is open, then toolbar, pane headers and single play bar match `resource docs/sc/Screenshot 2026-12-03 152337.png` apart from the projector button.
- Given each file list layout, then it matches the screenshots dated 2026-12-03 15:18 and 15:20.

## Implementation Notes

- Resumed run (2026-12-03): the tasks were already in the working tree, uncommitted. Verified against the diff from `baseline_commit`.
- Matrix audit: added `src/main/projectorRelay.ts` (+ test; blank across switches) and `projectorToggle` in `lib/projectorMirror.ts` (+ test; button disabled with no file).
- "Couldn't load this recording." is the projector window's existing failure text; it has no unit test (no DOM tests in this repo).

## Spec Change Log

## Review Triage Log

| Finding (layer) | Verdict | Evidence | Route |
|---|---|---|---|
| Preload latest-sync buffer untested (gap) | medium | No test imported `preload/projector.ts` | patch: `preload/syncLatch.ts` + test |
| Offset reset/swap/relink wiring untested (gap) | medium | Only the arithmetic was tested | patch: pure transitions in `compareRules.ts` |
| Projector open/close/blank transitions untested (gap) | medium | Store logic had no test | patch: pure helpers in `projectorMirror.ts` |
| Owner guard against mixing two files untested (gap) | medium | Inline in `Stage`/`ComparePanel` | patch: `whenOwned` + test |
| Window-level projector wiring untested (gap) | medium | React/Electron lifecycle; no harness in repo | defer |
| Discarded drawings stay on the projector (blind, edge) | medium | `onDiscard` calls `proceed()`; the unmount cleanup re-sent the last payload with them | patch |
| K unavailable on other tabs (blind, edge) | false | Intent: "U and K keep working on the Player" | reject |
| Nothing in the main window shows blank (blind) | low | No component read blank before this change either | defer |
| Renderer reload leaves store unblanked, window black (blind, edge) | low | Needs a main-window reload while blanked; fix chooses a reveal behaviour | reject |
| Ctrl+picked playing item loses accent frame (blind, edge) | low | `.is-picked` followed `.is-playing` in CSS | patch |
| "Linked / Offset" shown with a picture side (blind, edge) | low | `compareStatusText` ignored `linkApplies` | patch: status empty |
| Relink while a video is loading keeps old offset (blind, edge) | low | New files reset to 0; window is a brief load; fix adds a branch | reject |
| Double L while right side held replaces offset (edge) | low | Relink takes the visible gap, as specified; fix adds state | reject |
| Swap while right side held loses a position (blind, edge) | low | Only when clamped; spec says Swap negates; fix adds a branch | reject |
| Playback speed not applied to right side or projector (blind) | medium | `playbackRate` set on the left video only, before this change too | defer |
| Returning to Player restarts the projector picture (blind) | low | Stage remount reset position before this change too | defer |
| "Linked file" header during each load (blind) | low | `patient` null until loaded | patch |
| Left switch reloads the compare mirror (blind) | low | Brief reload; fix restructures the keyed tree | reject |
| File cards not keyboard-activatable; picked state visual only (blind) | medium | No `onKeyDown` before this change either | defer |
| Compare capture buttons named "C"/"Both" (blind) | low | Name came from text content | patch: aria-label |
| Layout/size controls wrap at 270 px (blind) | low | 248 px of content in 245 px | patch: gap 4 |
| New stateful rules untested (blind) | medium | Same as the gap rows above | patch (with them) |
| Pending sync frame after close refills the remembered sync (edge) | low | rAF not tied to open state | patch: send only while open |
| Held U/K auto-repeats (edge) | low | No `e.repeat` check before this change either | defer |
| Failed projector load not retried for the same id (edge) | low | Needs main to succeed where projector failed; fix adds a generation field | reject |
| Capture of a capture shows "CAPTURE f0" (edge) | low | Annotating a captured still appends `_f0` | patch: last non-zero frame |

## Verification

**Commands:**
- `npm run typecheck` -- expected: no errors
- `npm test` -- expected: all pass
- `npm run build` -- expected: succeeds

**Manual checks:**
- With a second window: open the projector, switch files, tabs and compare; compare both views against `resource docs/sc/`.
