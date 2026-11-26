---
title: 'Compare-panel enhancements (link/unlink, active pane, combined PNG save)'
type: 'feature'
created: '2026-11-26'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
context: []
baseline_commit: '49a0f09a860611c335a93a36fb1bda6f6c1f9f2e'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The mockup (`resource docs/ECM Player mockup design.html`) defines three Compare-mode shortcuts that `ComparePanel.tsx`/`Stage.tsx` don't implement yet: `L` links/unlinks the two panes' playback, `[`/`]` switches which pane is "active" (and `C` without Shift captures from whichever pane is active), and `Shift+C` saves both panes as one combined PNG.

**Approach:** Add `compareLinked`/`compareActivePane` to the zustand store. When linked, `ComparePanel`'s video seeks/plays proportionally to the main stage's time (duration-ratio mapping, no manual offset UI). `ComparePanel` exposes its capture source via `forwardRef`/`useImperativeHandle` so `Stage.tsx`'s existing `C` handler can target either pane; `Shift+C` composites both sources into one canvas and saves via a new `library:saveCompareFrame` IPC handler, mirroring the existing `saveCapture`/`saveAnnotatedFrame` pattern.

## Boundaries & Constraints

**Always:** Reset `compareLinked` to `true` and `compareActivePane` to `0` whenever compare mode closes. Active-pane routing and link-sync apply only to video panes (an `image`-kind compare recording has no time axis). Extend `scan.ts`'s `CAPTURE_FILE_PATTERN` to exclude the new `_compare` suffix so combined saves are never re-ingested.

**Never:** No manual link-offset UI (mockup's `off` field) — proportional sync only. Don't touch Esc-layering, `Ctrl+D` compare toggle, or the `recording.kind === 'other'` draw-overlay gap — pre-existing, tracked in `deferred-work.md`. Don't route `Ctrl+S` (annotated save) through active-pane logic — drawings only exist on the main stage.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Pane switch, no recording | `[`/`]`, no `compareRecording` chosen | No-op | Toast "Pick a file to compare first." |
| Active-pane capture | `C`, `compareActivePane === 1` | Capture from compare pane's video via existing `saveCapture(compareRecording.id, ...)` | No compare video element → fall back to main-stage capture + toast |
| Combined save | `Shift+C`, both panes have a frame | One side-by-side PNG via new `saveCompareFrame` | Either pane not ready → toast "Nothing to capture yet.", abort |

</frozen-after-approval>

## Code Map

- `src/renderer/src/state/store.ts:126-129,376` -- `compareOpen` block; add `compareLinked`/`compareActivePane`/`toggleCompareLink`/`setCompareActivePane`; reset both in `toggleCompare`'s closing branch.
- `src/renderer/src/components/ComparePanel.tsx` -- `forwardRef<ComparePanelHandle, Props>` exposing `getCaptureSource()`; track own video duration via `onLoadedMetadata`; link-sync effects on new `linked`/`mainCurrentTime`/`mainPlaying`/`mainDuration` props; `var(--accent)` border when `activePane === 1`.
- `src/renderer/src/components/Stage.tsx:348-412` (`captureFrame`), `:760-838` (keydown switch), `:1313` (`<ComparePanel>`) -- `L`/`[`/`]` cases; branch `c`/`C` on `e.shiftKey`/`compareOpen`; new `saveCombinedComparePng()`; `comparePanelRef`; pass new props down.
- `src/main/ipc/library.ts:85-99` -- template for new `saveCompareFrame` handler (same shape, `_compare` suffix).
- `src/main/scan.ts:18` -- `CAPTURE_FILE_PATTERN` gains `|_compare`.
- `src/preload/index.ts:40-43`, `src/shared/types.ts:199-200` -- `saveCompareFrame` binding/type beside `saveCapture`.
- `src/renderer/src/components/SettingsModal.tsx:4-15` -- append the three shortcuts to `SHORTCUTS`.

## Tasks & Acceptance

**Execution:**
- [x] `src/renderer/src/state/store.ts` -- add `compareLinked`/`compareActivePane` state + actions, reset on compare-close -- backs the other three changes
- [x] `src/main/scan.ts` -- widen `CAPTURE_FILE_PATTERN` to exclude `_compare` -- must land before the save handler ships or combined captures get re-ingested
- [x] `src/main/ipc/library.ts`, `src/preload/index.ts`, `src/shared/types.ts` -- add `saveCompareFrame` handler/binding/type -- IPC surface for the combined save
- [x] `src/renderer/src/components/ComparePanel.tsx` -- `forwardRef` capture-source exposure, link-sync effects, active-pane highlight -- core of link/active-pane behavior
- [x] `src/renderer/src/components/Stage.tsx` -- `L`/`[`/`]` keys, active-pane-aware `C`, new `Shift+C` combined save -- wires the keyboard contract
- [x] `src/renderer/src/components/SettingsModal.tsx` -- document the three shortcuts -- discoverability

**Acceptance Criteria:**
- Given compare mode open with a video loaded in the compare pane, when the user presses `L`, then `compareLinked` toggles and a toast confirms it, and when linked and the main stage seeks, the compare video's time moves proportionally within ~0.2s.
- Given compare mode open, when the user presses `]` then `C`, then the saved PNG is captured from the compare pane's current frame (not the main stage's).
- Given compare mode open with a loaded pane, when the user presses `Shift+C`, then one PNG containing both panes side-by-side is written beside the main recording with a `_compare` suffix, and a rescan does not re-ingest it as a recording.

## Implementation Notes

- **Link-sync and active-pane plumbing:** implemented as designed -- `ComparePanel` is now a `forwardRef<ComparePanelHandle>` exposing `getCaptureSource()`, with two effects (duration-ratio seek with a 0.2s deadband, and play/pause mirroring) gated on `linked && isVideo`. `Stage.tsx` holds `comparePanelRef` and branches `captureFrame()`/`saveCombinedComparePng()` off `compareOpen`/`compareActivePane`.
- **Outline instead of border** for the active-pane highlight (`outline: 2px solid var(--accent)`, `outlineOffset: -2`) so it doesn't shift the panel's 50%-width layout the way a `border` would have.
- **Toolbar "Save frame" button** still calls the same (now active-pane-aware) `captureFrame()`, so it also routes to the compare pane when pane 1 is active. Its `title` attribute still only describes the main-stage behavior -- a cosmetic follow-up, not fixed here (not called out in the Code Map).
- **Fallback toast ordering:** when active-pane capture fails, `captureFrame()` shows "No compare video to capture -- saved main stage frame instead." before the async main-stage capture's own "Saved frame to …" toast lands a moment later; the first toast may be visually overwritten quickly. Functionally correct either way; not restructured, since that was outside the spec's stated scope.
- **Verification performed:** `npm run typecheck` and `npm run build` both run clean after implementation (re-confirmed independently, not just via the implementing subagent's report).
- **Matrix Test Audit:** this repo has no automated test framework (no `*.test.ts`, no Jest/Vitest/Playwright dependency) and no GUI driver available in this environment, consistent with the prior `spec-draw-annotate-projector.md` and `spec-video-player-stage-tools.md` specs, which reached `done` the same way. All three I/O & Edge-Case Matrix rows are covered by the manual checks listed under Verification below, but those manual checks have **not actually been run** against a live Electron window. Treat this as the one open risk before calling the feature done-done.
- **Review patch round (one loop):** three review layers (Blind Hunter, Edge Case Hunter, Verification Gap) found 9 findings; after triage 7 routed to `patch`, 1 to `defer` (appended to `deferred-work.md` -- pre-existing `saveCapture` overwrite-without-warning behavior, now reachable via a second UI path), 1 rejected (duplicated IPC-handler boilerplate -- real but the smallest real fix touches pre-existing untouched code, which is more than a direct correction). All 7 patches were applied by the original implementation agent and independently verified here: reworded the premature "saved main stage frame instead" toast; added the missing `!e.ctrlKey && !e.metaKey` guards to `[`, `]`, and `Shift+C`; added a matching main-stage active-pane outline; gated `L`'s toast on `compareRecording` existing; fixed the `Shift+C`-outside-compare-mode regression (now falls through to `captureFrame()`); fixed the sub-pixel canvas-rounding seam in the combined save; disabled the compare pane's own Play/−1/+1 while `linked`. `npm run typecheck` and `npm run build` both re-run clean after the patch round. See `## Review Triage Log` for the full finding-by-finding evidence.

## Review Triage Log

- **Stage.tsx `captureFrame()` toast ordering** -- `medium` -- when `compareActivePane === 1` and `tryCaptureComparePane()` fails, the "...saved main stage frame instead." toast fires *before* the main-stage fallback is attempted; if the fallback itself also bails (e.g. no `selectedRecording`), the user is told a frame was saved when nothing was written. Verified: the fallback path returns early with no corrective toast in that case. Routed to **patch**.
- **Missing `!e.ctrlKey && !e.metaKey` guard on `[`, `]`, and the `Shift+C` branch** -- `low` -- inconsistent with the sibling `l`/`L` case added in this same diff, which does guard. Verified: confirmed by reading the switch; real collision risk with OS/app modifier shortcuts is minimal (no accelerator in this app actually binds Ctrl+Shift+C/Ctrl+[/Ctrl+]), but the inconsistency itself is real. Routed to **patch**.
- **No active-pane highlight on the main stage** (Blind Hunter + Edge Case Hunter, same root cause) -- `low` -- `ComparePanel.tsx` gets a `var(--accent)` outline when `activePane === 1`, but `Stage.tsx` never applies the mirror-image highlight for `activePane === 0`, so there's no persistent visual cue which pane is active between toasts. Verified via grep: no `var(--accent)` usage anywhere in `Stage.tsx`. Routed to **patch**.
- **`L` toggles/announces "linked" even with no compare recording loaded** -- `low` -- `case 'l'`/`'L'` only checks `compareOpen`, not `compareRecording`, unlike the sibling `[`/`]` cases which do. Verified by reading the switch. Routed to **patch**.
- **`Shift+C` outside Compare mode now silently no-ops instead of saving a frame** -- `medium` -- deletion: the old `case 'c': case 'C': captureFrame()` fired identically regardless of Shift; the new branch only calls `captureFrame()` when `!e.shiftKey`, so Shift+C outside compare mode is now a silent no-op. Verified by reading old vs. new switch logic. Routed to **patch**.
- **Sub-pixel rounding seam in the combined PNG** -- `low` -- `canvas.width` is `Math.round(mainDrawWidth + compareDrawWidth)` but the two `drawImage` calls use the unrounded widths/offset, so the rounded canvas can have a <1px blank or clipped sliver at the right edge. Verified by reading `saveCombinedComparePng()`. Routed to **patch**.
- **Compare pane's own Play/-1/+1 controls stay live while `linked`** -- `medium` -- clicking them while linked isn't guarded, and nothing corrects a manual local change back toward the main-stage position unless `mainCurrentTime`/`mainPlaying` themselves change next -- if the main stage stays paused, a manually-started local play runs unsynced indefinitely, contradicting the feature's own "follow the main stage" invariant. Verified by reading the link-sync effects' dependency arrays. Routed to **patch**.
- **Compare-pane single-frame capture can silently overwrite a main-stage capture of the same recording+frame** -- `medium`, unverified severity floor (pre-existing) -- `tryCaptureComparePane()` reuses `saveCapture(compareRecording.id, frame, ...)`, the same (recordingId, frame) → path mapping the main-stage capture already uses; since the compare dropdown doesn't exclude the recording already open on the main stage, both panes can reach the identical output path. Verified this collision mapping is **pre-existing** behavior of `saveCapture` (repeat captures of the same frame already silently overwrote before this diff) -- this diff only adds a second caller reaching the same old behavior, it does not introduce a new collision class. Routed to **defer**.
- **Three near-identical IPC handlers in `library.ts` (`saveCapture`/`saveAnnotatedFrame`/`saveCompareFrame`)** -- `false` -- real duplication, but the smallest fix that actually addresses the named harm (compounding triplication) requires refactoring the two pre-existing, untouched handlers into a shared helper -- more than a direct correction, and touches code outside this diff's scope. Rejected (low severity + non-trivial fix).

## Design Notes

**Link-sync:** no RAF loop needed. Pass Stage's existing `currentTime`/`playing` down as props; a `ComparePanel` effect reacts to changes: `compareEl.currentTime = (mainCurrentTime / mainDuration) * compareDuration` (skip when delta < ~0.2s, to avoid fighting native playback). Mirror `mainPlaying` with `.play()`/`.pause()`.

## Verification

**Commands:**
- `npm run typecheck` -- expected: no new TypeScript errors

**Manual checks (if no CLI):**
- Open two recordings in Compare mode (one video main, one video compare); press `L`, `[`, `]`, `C`, `Shift+C` and confirm toasts, active-pane capture targeting, and the combined PNG's two-pane layout.
- Rescan the library after a `Shift+C` save and confirm the `_compare.png` file does not appear as a new recording.
