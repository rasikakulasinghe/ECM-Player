---
title: 'Projector-aware concurrent converter jobs (AD-11)'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** AD-11 (ARCHITECTURE-SPINE.md, final) requires the converter to run up to `min(2, floor(os.cpus().length/2))` transcode jobs at once while the Projector is closed, and exactly 1 while it's open, via a synchronous `isProjectorOpen()` exported from `main/ipc/projector.ts`. Today `processQueue()` is strictly sequential, and the projector window is a private closure variable.

**Approach:** Move `projectorWindow` to module scope and export `isProjectorOpen()`. Add a pure, tested `maxConcurrentJobs(cpuCount, projectorOpen)` in `src/main/converterSchedule.ts` (floor of 1). Rewrite `processQueue` as a pull scheduler: while `inFlight < max`, claim the next queued job (status `running` before any await) and start it. Re-enter on every job finish and on enqueue, so the getter is read only when about to start a job. The projector opening never preempts a running job. Two concurrent same-named outputs get a " (2)" suffix via an in-use path set.

</frozen-after-approval>

## Implementation Notes
- `ipc/projector.ts`: `projectorWindow` at module scope; exports `isProjectorOpen()` and `onProjectorClosed(listener)` (called after close).
- `converter.ts`: pull scheduler (`inFlight`, `maxConcurrentJobs(availableParallelism(), isProjectorOpen())`), projector query injected via `configureScheduler` (no IPC/Electron import in the domain module); `kickQueue()` is called by `ipc/converter.ts` when the projector closes, so a freed slot fills immediately. Jobs claim `running` before any await. Guarded catch never flips a finished job to error.
- Each job captures its destination at start (a later batch can't redirect it or orphan its DICOM intermediate). Re-enqueue never replaces a running job. Output names: `_2`, `_3`… against running jobs and other jobs' outputs in the queue (deterministic, matches `slug()` style).
- Tests: `converterSchedule.test.ts` (incl. `cpuCount = 0`). Suite 9 files / 32 tests passing.

## Review Triage Log

- BH1 projector close didn't free the second slot -- medium, patched (`onProjectorClosed` → `kickQueue`).
- BH2 domain module imported the IPC layer -- low, patched (injected query).
- BH3 re-enqueue of a running source started a second copy -- high, patched.
- BH4 timing-dependent output names / overwrite after a non-overlapping duplicate -- medium, patched (reserve against queue outputs too).
- BH5 " (2)" suffix style inconsistent with slug -- low, patched (`_2`).
- BH6 outer catch could flip a done job / leak rejections -- low, patched.
- BH7 shared `destinationFolder` read after awaits -- medium, patched (captured per job).
- BH8 scheduler behaviour untested -- partially patched (`cpuCount=0`); the scheduler loop itself is Electron/ffmpeg-bound (out of scope per test decision).
- BH9 stale "sequential" comment; case-insensitivity note -- low, patched.
- BH10 doubled persistence/DICOM load; `cpus()` cost -- low; `availableParallelism()` patched, throttling rejected (two jobs max).
