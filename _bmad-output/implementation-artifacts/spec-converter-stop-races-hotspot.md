---
title: 'Converter pause/cancel races: stuck "Pausing…", cancel after ffmpeg exits'
type: 'bugfix'
created: '2026-11-30'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** In `src/main/converter.ts` `runJob`, the early returns (Lossless skip, output-folder error, DICOM decode error, canceled or paused while the source was being prepared) are outside the `try/finally` that clears `unwinding`, `pausedJobIds`, `canceledJobIds` and `resumeWhenStopped`. A job paused during a DICOM decode then shows "Pausing…" for good, and Resume or Retry only says "Resumes as soon as it has stopped…" until the app restarts. A decode that fails after Pause or Cancel also overwrites the user's stop with `error`. Separately, a Cancel or Pause that arrives after ffmpeg has already exited is ignored: the job becomes `done` and the output, possibly carrying patient metadata, is linked into the library (BUG-REVIEW A-24, E-34, E-35, the remaining A-10 race).

**Approach:** Wrap the whole of `runJob` in one `try/finally` that always settles the run: clear every stop flag, apply the user's requested stop (Cancel beats Pause beats the run's own outcome, including `error` and `skipped`), and requeue a job resumed while it was stopping. After `convert()` resolves, check for a requested stop before marking the job `done`. If there is one, delete the output and do not link it. Move the settle rules into a pure, unit-tested module.

</frozen-after-approval>

## Implementation Notes

- `src/main/converterStop.ts` (new, pure): `STOPPING`/`PAUSED_NOTE` moved here, plus `settleStoppedRun(job, {pause, cancel, resumeWhenStopped})`. Cancel beats Pause, and both beat the run's own outcome. A pending Resume requeues the job. `converterStop.test.ts` covers the rules.
- `src/main/converter.ts`: `runJob` is now a thin wrapper: `try { convertJob } catch → error } finally { clear abort/intermediate/outputsInUse, settle stop flags, discard output if stopped }`, then one `emitProgress`. `convertJob` holds the old steps and returns early on a stop after `resolveFormat`, after `materializeSource` and after `convert()` resolves (E-35), before anything is marked `done` or linked.
- Removed the separate `unwinding` set. It was always added and removed together with `pausedJobIds`, except on the buggy early returns, so `pausedJobIds.has(id)` now means "paused but still stopping".
- `cancelJob` only records a stop flag for a run in flight (running, or paused but still stopping), so ids no longer leak for queued or paused jobs. It also drops a pending Resume and clears the message. It ignores `done`/`error`/`skipped`/`canceled` jobs (the old code added the id to `canceledJobIds` for any job), so a job already `done` during its library link can't be retro-canceled.


## Review Triage Log

- Re-enqueue while stopping starts a second run — medium, real, pre-existing (`enqueue` guards only `status==='running'`) → deferred.
- Stopped row keeps showing progress — false: `progressPct` 5/40 are written only right after a `stopRequested()` check with no `await` between, and settle resets to 0.
- No tests for the flag transitions in `runJob`/`cancelJob` — low, rejected: the pure rules are tested per repo convention; extracting a flag state machine adds more than a simple fix.
- Failed run leaves partial output — medium, real, pre-existing (A-37/E-5 hotspot) → deferred.
- Intermediate path built in two places — low, pre-existing, no drift today → rejected.
- Resume-pending message duplicated literal — low → patched (`RESUME_PENDING` in `converterStop.ts`).
- `SettledJob` hand-typed — low → patched (`Pick<ConverterJobState, …>`).
- Thin test assertions / missing cancel-after-error/skipped case — low → patched.
- "Pausing…" survives restart via persisted queue — maybe-false/medium, pre-existing → deferred with check steps.
- Bookkeeping (spec status, BUG-REVIEW) — valid → spec finalized; BUG-REVIEW updated with the fix commit.
- Stale `processQueue` `.catch` comment — low → patched.
