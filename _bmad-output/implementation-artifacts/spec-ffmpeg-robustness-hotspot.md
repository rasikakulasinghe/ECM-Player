---
title: 'ffmpeg robustness — output buffer, quiet logging, timeouts, short-video thumbnails'
type: 'bugfix'
created: '2026-11-30'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** BUG-REVIEW A-7/E-8 and E-9 (what's left of the ffmpeg cache/robustness ledger entry; A-6/E-5/E-6/E-7 shipped in 3fc8b45). No ffmpeg/ffprobe `execFile` call sets `maxBuffer`, a `timeout`, or a quiet log level. A long transcode's progress output on stderr can exceed Node's default 1 MB buffer, and the run is then killed partway. A probe or thumbnail on a file that makes ffmpeg hang blocks forever, and error messages are buried in banner and progress noise. Separately, a video shorter than 1 s gets no thumbnail, because the `-ss 00:00:01` seek lands past its end and ffmpeg writes nothing.

**Approach:** Run every ffmpeg call with `-hide_banner -nostats -loglevel error` and every `execFile` with a large `maxBuffer`. Give the short-lived calls (probe, encoder listing, thumbnail) a timeout. Long encodes stay cancellable by their AbortSignal and get no timeout, because a long video can legitimately take a long time. A video thumbnail that comes out empty (or fails) after the 1 s seek is retried once from the first frame, unless the run was aborted.

</frozen-after-approval>

## Implementation Notes

- Keep the rules in a new Electron-free `src/main/ffmpegExec.ts` so they can be unit-tested: quiet-args prefix, exec-options per call kind (`maxBuffer` 64 MB; `timeout` 60 s probe/encoders, 120 s thumbnail; none for encodes), the video-thumbnail attempt list (seek 1 s, then from frame 0), and `runAttempts(attempts, exec, produced, signal)`, which tries each attempt until one produces output.
- `-encoders` listing keeps its stdout output (it's printed, not logged), so `-loglevel error` there is harmless; add `-hide_banner` as before.
- The thumbnail `signal` handed in by `createCachedWriter` is now passed to `execFile`, so a timeout or an abort kills the process.
- Checked with the bundled ffmpeg: a `-ss 00:00:01` seek on a 0.5 s MJPEG AVI exits 0 and writes nothing; the first-frame retry writes the thumbnail.
- Files: `src/main/ffmpeg.ts`, new `src/main/ffmpegExec.ts` and `src/main/ffmpegExec.test.ts`.

## Review Triage Log

- Timed-out thumbnail retried (up to 240 s): medium, real (`execFile` timeout rejects with `killed: true` and `runAttempts` retried it). Patched: a `killed` error is final; test added.
- Stale non-empty part file passes `produced()`: low, real (a seek that finds no frame never opens the output). Patched with a one-line `rmSync(partPath)` before the attempts.
- DICOM encodes have no signal or timeout: medium, pre-existing. Deferred.
- Thumbnail abort path unreachable (no caller signal): low. Rejected: the signal is harmless and a timeout now covers a hang.
- Repeated timeouts per rescan of a broken file: medium, pre-existing (it hung forever before). Deferred.
- Timeout error not worded as a timeout: low. Rejected: thumbnail errors are swallowed, and probe failures already fail the import of that file.
- Inconsistent quiet args (encoders, ffprobe, inline transcode args): low. Rejected: `-encoders` already has `-hide_banner`, ffprobe uses `-v error`.
- Test gaps (duplicate assertion, TIMEOUT values, empty attempts): low. Rejected: they guard nothing a user would hit.
- 64 MB buffer too large: false. `maxBuffer` is a cap, not an allocation, and quiet calls print almost nothing.
