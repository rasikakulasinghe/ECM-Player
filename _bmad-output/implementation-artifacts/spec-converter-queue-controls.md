---
title: 'Converter queue controls, copy actions, DICOM picker by patient'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §17 (queue half) is missing three things:
- **Queue controls:** each queue line should have pause, cancel and remove buttons, with **Pause all**, **Cancel all** and **Clear finished** for the whole queue. Today only per-row Cancel exists, and it can't stop a running transcode: `cancelJob` only flags it.
- **Finished copies:** these should offer **Open copy** and **Show in folder**.
- **DICOM picker:** it should list each patient with their series, with a **Copy the disc to this PC first** option. Today it is a flat series list.

**Approach:**
- **Stoppable transcodes:** `convert()` takes an `AbortSignal` that kills ffmpeg. The converter keeps an AbortController per running job.
- **Queue actions:**
  - Add a new `'paused'` status. Pausing a running job aborts it, deletes the partial copy, and restarts it from the beginning on resume. A pause during an un-abortable DICOM decode applies right after that step.
  - Cancel also aborts a running job.
  - Remove stops a running job first.
  - Pause all / Cancel all act on every eligible line. Clear finished drops done/skipped/canceled lines and keeps failures.
- **IPC:** new `converter:*` calls for the queue actions. `openOutput`/`showOutputInFolder` only accept paths the converter produced (`shell.openPath` / `showItemInFolder`).
- **Open copy:** plays the copy in the app when it joined the library, otherwise opens it with the system player.
- **DICOM picker:** groups series by patient, with a tri-state "all series of …" checkbox. "Copy the disc to this PC first" (default on) copies the disc to a temp folder and re-reads its DICOMDIR from the copy before adding, so decoding reads the copy.

Out of scope (stays deferred): the single-file details panel, preview and size estimate.

</frozen-after-approval>

## Implementation Notes
- `convert()` takes an `AbortSignal` (execFile kills ffmpeg). Converter: per-job AbortController; `'paused'` status; pause (running → "Pausing…" until the run exits, then "Paused — resuming starts this file from the beginning"), resume / retry (a resume while still stopping is deferred until the old run exits — no double run), cancel (aborts), remove, pause all, cancel all, clear finished (keeps failures); per-run flags cleared in `finally`; partial outputs deleted on stop.
- IPC/preload: `pauseJob`, `resumeJob`, `removeJob`, `pauseAll`, `cancelAll`, `clearFinished`, `openOutput`, `showOutputInFolder` (paths checked case-insensitively against the live queue via `currentJobs()`), `copyDiscToTemp` (DICOMDIR required; previous copies removed at startup).
- UI: per-row Pause / Resume / Retry / Cancel / ✕ remove; queue toolbar; Open copy (in-app when linked, else system player) and Show in folder on done rows; paused rows tinted; a paused batch blocks starting a new one; restart recovery requeues only unfinished rows (incl. paused) and never everything.
- DICOM picker: series grouped by patient (tri-state per patient; unknown/unnamed fallback labels); "Copy the disc to this PC first" (default on) copies, re-reads and verifies every ticked series is present before adding.

## Review Triage Log

- BH1 Open copy / Show in folder fail once the batch finishes -- high, patched (live queue).
- BH2 pause→resume double run -- high, patched (unwinding/resumeWhenStopped).
- BH3 status set before the abort lands; stale flags -- medium, patched ("Pausing…", flags cleared in finally).
- BH4 paused jobs don't block a new batch -- medium, patched.
- BH5 restart recovery re-converts everything -- high, patched.
- BH6 disc copies never deleted -- medium, patched (startup sweep); free-space check rejected (low).
- BH7 copy has no progress/cancel; copies whole disc -- low, rejected.
- BH8 re-read result ignored -- medium, patched (verify ticked series).
- BH9 single-slot DICOM cache -- medium, pre-existing, deferred.
- BH10 copy-first default for local folders -- low, rejected.
- BH11 copyDiscToTemp copies any path -- low, patched (DICOMDIR required).
- BH12 no retry for failed rows -- low, patched.
- BH13 no confirmations for bulk stop/remove -- low, rejected.
- BH14 paused vs canceled look alike -- low, patched.
- BH15 unnamed patients merged -- low, patched (labels).
- BH16 no tests -- rejected (Electron/ffmpeg-bound).
