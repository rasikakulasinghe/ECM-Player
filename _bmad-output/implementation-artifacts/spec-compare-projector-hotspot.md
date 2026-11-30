---
title: 'Compare/projector hotspot: stale right side, pictures through transcode, same recording twice, swap side-effects, lost right drawings, preview pile-up, laser re-render, orphan projector'
type: 'bugfix'
created: '2026-11-30'
status: 'done'
baseline_commit: '3fc8b45875b1a2d2c8655c12c599c61621c3b074'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** BUG-REVIEW compare/projector findings (A-30, E-45, E-46, E-15, A-31, E-47, E-48, E-49, E-50, E-52, A-27). The compare right side's `ensurePlayable` has no staleness check or catch, so a fast switch plays A's video under B's id (saves land on B) and a failure shows "Preparing…" forever. Pictures are sent through `ensurePlayable` (projector main side and compare mirror), which transcodes them. Opening the right-side recording from the file list/search/bookmark puts the same recording on both sides, and each side's Ctrl+S overwrites the other's drawings. Swap closes the projector, and a swap of equal ids leaves a stale `compareStartTime`. Switching tab unmounts the compare panel and drops unsaved right drawings without the prompt (layout toggle does too). Arrowing through the compare chooser starts an unstoppable transcode per non-MP4 row. The right-side laser tick allocates a new array every frame, re-rendering Stage and pushing a projector sync per frame. Closing the main window while the projector is open leaves the process running with only the projector showing patient media.

**Approach:** Fix each in place, reusing existing patterns: cancellation flag + `.catch` in the right-side load; main's `playback:ensurePlayable` returns pictures as-is; projector follows the payload's main recording id so Swap can keep it open; guard `setTab` with the existing right-drawings discard prompt and key the layout children so a layout switch reorders instead of remounting; make the cached writer abortable per caller so an abandoned chooser preview kills its ffmpeg run when nobody else waits on it; laser tick keeps `prev` when nothing expired; main-window `closed` closes the projector and quits.

## Boundaries & Constraints

**Always:** All renderer→main calls through `window.api` (`PreloadApi` + preload + `src/main/ipc/playback.ts` together). A shared in-flight transcode is killed only when every waiter has aborted; a caller without a signal (Stage, compare panel, projector, scan) is never aborted by someone else's cancel. Existing behaviour stays: projector auto-closes on a normal recording change (only Swap is exempt); the chooser still plays the preview after 450 ms of settling (guide §7 "It plays there"); the right-drawings discard prompt UI is reused, not duplicated.

**Decision (2026-11-30, user): A-31.** Opening the recording that is already on the compare right side (file list, search, bookmark, playlist) swaps the sides, the same as Swap: it moves to the left, the old left moves to the right, and the usual discard prompt comes first if the right side has unsaved drawings.

**Never:** No network calls. No DB/schema change. No `maxBuffer`/`timeout`/loglevel work (A-7/E-8 stay open). No change to the per-picture version check (separate ledger entry).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Fast right switch | right A→B while A's `ensurePlayable` pending | B's path shown; A's result ignored | A's rejection ignored |
| Right load fails | `ensurePlayable` rejects | "Couldn't prepare this recording." in place of "Preparing…" | no unhandled rejection |
| Picture anywhere | `kind==='image'` via `playback:ensurePlayable` | returns `filePath`, `transcoded:false`, no ffmpeg | — |
| Swap with projector open | compare A\|B, projector open | projector stays open, now B left / A right | — |
| Normal change, projector open | select C from file list | projector closes with existing toast | — |
| Tab switch, unsaved right drawings | `compareRightUnsaved>0`, setTab('playlists') | discard prompt; Cancel stays on Player | — |
| Chooser arrows past 3 AVIs | each settled >450 ms | each superseded preview's ffmpeg killed; only current runs | aborted preview rejects quietly |
| Preview row also opened in Stage | waiter without signal joined | ffmpeg keeps running after preview abort | — |
| Main window closed | projector open | projector closes, app quits | — |

</frozen-after-approval>

## Code Map

- `src/renderer/src/components/ComparePanel.tsx:139-143` -- consumes `compareStartTime` keyed on `compareRecording?.id`; `:181-195` right-side load effect (no cancel/catch); `:493` "Preparing…" render.
- `src/renderer/src/state/store.ts:302` `guardRightDrawings`; `:308` `setTab`; `:396` `selectRecording`; `:418` `loadPlayback` (leave as is, E-16 separate); `:803` `swapCompare`.
- `src/renderer/src/components/Stage.tsx:1327-1341` projector auto-close on recording change; `:1347-1375` sync payload build; `:2249` `compareMirrorTick` bump.
- `src/renderer/src/ProjectorWindow.tsx:47-62` main-side load (`ensurePlayable` for pictures, no catch); `:167,182-196` `CompareMirror`.
- `src/renderer/src/components/CompareChooser.tsx:351-378` `Preview` (450 ms timer, `ensurePlayable`).
- `src/renderer/src/lib/useSideDrawing.ts:95-105` laser tick.
- `src/renderer/src/App.tsx:141-156` player layout branches (unkeyed children → remount on layout switch).
- `src/main/cacheWrite.ts` `createCachedWriter` (pure, tested in `cacheWrite.test.ts`); `src/main/ffmpeg.ts:120-146` `ensurePlayable`.
- `src/main/ipc/playback.ts` handler; `src/main/ipc/projector.ts` (window module state); `src/main/index.ts:108-111` main `closed`, `:243` `window-all-closed`.
- `src/shared/types.ts:437` `ProjectorSyncPayload`, `PreloadApi.playback`; `src/preload/index.ts` playback/projector bindings.

## Tasks & Acceptance

**Execution:**
- [x] `src/main/cacheWrite.ts` + test -- `createCachedWriter` passes an `AbortSignal` to `write`; callers may pass `signal`. Per entry track waiters and whether any is signal-less; an aborting caller rejects with an `AbortError` at once; when the last waiter aborts and none is signal-less, abort the run (partial removed, entry cleared). Unit-test: share, single abort kills, signal-less waiter protects, abort after finish is a no-op.
- [x] `src/main/ffmpeg.ts` -- `ensurePlayable(filePath, signal?)` threads the signal to `execFile`'s `signal` option.
- [x] `src/main/ipc/playback.ts`, `src/shared/types.ts`, `src/preload/index.ts` -- `ensurePlayable` returns `{path: filePath, transcoded:false}` for `kind==='image'`. Add `playback.preview(id, token)` (abortable, same result) and `playback.cancelPreview(token)` backed by a `Map<string, AbortController>` cleared on settle.
- [x] `src/renderer/src/components/CompareChooser.tsx` -- `Preview` uses `preview`/`cancelPreview` with a fresh token; cleanup cancels; abort errors don't set `failed`.
- [x] `src/renderer/src/components/ComparePanel.tsx` -- `cancelled` flag + `.catch` → `loadError` state rendered instead of "Preparing…"; consume `compareStartTime` in an effect keyed on the `compareRecording` object.
- [x] `src/renderer/src/state/store.ts` -- `setTab` leaving `'player'` with compare open goes through `guardRightDrawings`; `selectRecording` of the right-side recording while compare is open calls `swapCompare` (A-31 decision); `swapCompare` sets `compareStartTime` only when ids differ and sets `compareSwapTo: right.id` (new state) before selecting.
- [x] `src/renderer/src/components/Stage.tsx` -- auto-close effect skips (and clears `compareSwapTo`) when the new id equals it; sync payload adds `recordingId: selectedRecording.id`.
- [x] `src/shared/types.ts`, `src/renderer/src/ProjectorWindow.tsx` -- optional `recordingId` on `ProjectorSyncPayload`; projector keeps its shown id in state, switches when a payload's `recordingId` differs; main-side load skips `ensurePlayable` for pictures, has a cancel flag and catch.
- [x] `src/renderer/src/lib/useSideDrawing.ts` -- laser tick returns `prev` when no stroke expired.
- [x] `src/renderer/src/App.tsx` -- stable `key`s on SideRail/FileListPanel/SidePanel/Stage in both layout branches.
- [x] `src/main/ipc/projector.ts`, `src/main/index.ts` -- export `closeProjector()`; main window `closed` calls it, then `app.quit()`.
- [x] `BUG-REVIEW.md`, `deferred-work.md` -- mark the 11 IDs FIXED (commit); remove the compare/projector ledger entry.

**Acceptance Criteria:**
- Given compare open with unsaved right drawings, when the file-list layout is switched in Settings, then the drawings are still there and no prompt shows.
- Given the chooser preview is closed mid-transcode, when the dialog closes, then no ffmpeg process for that preview remains.
- Given the right-side laser on with the projector open, when strokes are on screen but none expired, then `compareMirrorTick` is not bumped by the tick.

## Implementation Notes

- Implemented by subagent; npm test (30 files, 247 tests) and typecheck clean.
- Pure decisions extracted to `src/renderer/src/lib/compareRules.ts` (+ test): `reopensRightSide` (A-31), `tabChangeNeedsRightGuard` (E-49), `projectorClosesOnChange` (E-47), `expireLaser` (E-52). Abort sharing tested in `src/main/cacheWrite.test.ts`.
- Matrix rows without a unit test (Electron/DOM-bound, excluded by the pure-logic test policy): fast right switch, right load fails, picture via `playback:ensurePlayable`, main window closed — manual checks only.
- `useSideDrawing` adds a `fadeFrame` counter so the right-side laser still fades on screen; the projector's right-side laser now updates only on expiry or another sync (no per-frame fade there).
- Swap logic moved to module `swapSides(then?)`; a module `swapping` flag stops Swap's own select from re-entering A-31. `compareSwapTo` is set inside the select callback so a cancelled left-drawings prompt can't leave it set.
- Main window `closed` calls `closeProjector()` then `app.quit()` on every platform.

## Spec Change Log

## Review Triage Log

| # | Finding (source) | Verdict | Evidence | Route |
|---|---|---|---|---|
| 1 | Projector right-side laser no longer fades (BH, ECH, VG) | medium | `expireLaser` keeps identity → no per-frame mirror nudge; CompareMirror renders `now` only on sync | patch |
| 2 | CompareMirror catch swallowed → "Loading…" forever (ECH) | low | `.catch(() => undefined)` unchanged; one-line failed flag | patch |
| 3 | Projector keeps old recording/patient while loading after Swap (BH, ECH) | medium | effect resets path/mediaSize only; header shows previous patient | patch |
| 4 | `compareSwapTo` left set on same-id swap (BH, ECH) | low | Stage returns early on unchanged id; direct correction | patch |
| 5 | Choosing the previewed row kills its transcode, restart from scratch (ECH) | medium | chooser unmount sends cancelPreview before ComparePanel's ensurePlayable joins → abortable 0 → kill | patch |
| 6 | Picture shortcut in `playableFor` untested (VG) | gap | no test touches ipc/playback.ts | patch |
| 7 | Swap/reopen store wiring untested (VG, BH) | gap | only predicate tested | patch (with #4 swapPlan) |
| 8 | Caller aborting while waiting on an aborting run isn't rejected at once (BH, ECH) | low | real but only reachable in the abort-then-rejoin window; chooser ignores late results; adds a branch | reject |
| 9 | Cancelled preview logs a handler error in main console (BH) | low | dev-console noise only | reject |
| 10 | Previews not cancelled when renderer reloads/dies (BH, ECH) | low | rare; transcode just finishes into cache | reject |
| 11 | Compare panel / projector loads not abortable (BH) | low | pre-existing, not caused by this change | defer |
| 12 | IPC→ffmpeg abort wiring and projector-follow chain untested (VG) | gap | Electron-bound; node-only test policy | defer |
| 13 | ProjectorWindow re-fetches tree/settings on Swap (BH) | low | extra reads, payload carries live hide-names | reject |
| 14 | Picture rule in three places (BH) | low | renderer checks avoid an IPC round trip; same rule | reject |
| 15 | `app.quit()` on macOS too (BH, ECH) | low | Windows-only app; spec says quit | reject |
| 16 | Projector reload reverts to pre-Swap id (BH) | low | only on dev reload/crash, fixed at next sync | reject |
| 17 | `recordingId` contract undocumented (BH) | false | types.ts comment states it is the main side's recording | reject |
| 18 | BUG-REVIEW "pending commit", ledger pointer (BH) | false | hash filled at commit; ledger entry removal is the convention | reject |
| 19 | Main Stage laser tick hard-codes 1000 (VG other) | low | pre-existing, untouched by diff | reject |

## Verification

**Commands:**
- `npm test` -- expected: all pass incl. new `cacheWrite` abort tests
- `npm run typecheck` -- expected: no errors

**Manual checks (if no CLI):**
- Compare A|B, projector on, Swap → projector stays, sides swapped; open an AVI-heavy chooser and arrow quickly → Task Manager shows at most one preview ffmpeg.
