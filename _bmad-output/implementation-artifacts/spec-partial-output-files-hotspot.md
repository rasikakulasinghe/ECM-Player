---
title: 'No half-written files left behind: ffmpeg cache, converter output, export folder, disc copy (BUG-REVIEW partial-output hotspot)'
type: 'bugfix'
created: '2026-11-30'
status: 'done'
baseline_commit: '2db89cf6fc133198489fa52da46de89d3a0f3b8a'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Several writers put output straight at its final path, so a crash, quit or failure leaves a truncated file that later looks valid (BUG-REVIEW A-6/E-5/E-6/E-7, A-37, E-59; E-38 already fixed in bc8ffe0). The playback proxy and thumbnail cache are keyed by path only and skipped on `existsSync`, so a truncated proxy plays broken forever, an edited source keeps its stale proxy, and two callers transcode the same file at once. Converter copies go straight into the patient's visit folder, where the next scan imports a truncated video as a recording. Closing the app gives no warning while conversion, import or export work runs, and a quit mid-export leaves a half-written folder of patient media. A failed disc copy leaves partial DICOM images in temp.

**Approach:** Write every ffmpeg output to a `.part` name and rename on success. Key the cache on path + size + mtime and share in-flight work. Keep a small persisted registry of partial outputs that is swept on startup and on quit. Before quit, cancel converter jobs and wait briefly for them to settle. Ask before closing while long-running work is active. Remove a failed disc copy.

## Boundaries & Constraints

**Always:** Leftover partials can never be imported by a scan. That means a `.part` suffix after the real extension (`x.mp4.part`), or `<stem>.part` for a PNG-sequence folder, and scan's `classify` already ignores unknown extensions. The registry only deletes paths this app registered, and an entry is dropped only once its removal succeeds (a file still locked on Windows is retried at next startup). A finished output is unregistered before success is reported. Converter naming (`_2`, `_3`…) and de-identify behaviour are unchanged. The renderer's unsaved-drawings close prompt keeps working as it does today.

**Decision (2026-11-30, user): closing while work is running.** When converter jobs are queued, running or stopping, or an import or export run is in progress, main shows a native prompt: "Work is still running — Quit anyway / Keep working". It appears on the `window:confirmClose` path, after the renderer's drawings prompt (if any). The 5 s no-ack fallback, `unresponsive` and `session-end` still close without asking; `before-quit` cleanup still runs on those paths.

**Never:** No change to the DB layer, import's path-safety checks or the export package format. No `maxBuffer`/`timeout` work (A-7 is separate). No network calls. No renderer→main call except through `window.api`/`PreloadApi`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Proxy interrupted | app killed mid-transcode | next start: `*.part.*` swept from cache; next play transcodes again | N/A |
| Source edited | same path, new size or mtime | new cache key, so a fresh proxy and thumbnail | N/A |
| Concurrent play | two `ensurePlayable` calls for one file | one ffmpeg run, both get the same path | a rejection reaches both; the entry is cleared so it can be retried |
| Converter crash | killed mid-encode into the visit folder | only `<stem>.mp4.part` on disk, never scanned; deleted at next startup | N/A |
| Converter success | encode finishes | `.part` renamed to the final name, then linked into the library | rename failure → job `error`, `.part` removed |
| Quit during conversion | running job, user confirms quit | jobs canceled, partials removed, app exits within about 10 s | if settling times out, quit anyway; the registry cleans up at next start |
| Quit mid-export | export copying | export folder removed (on quit, or at next start if locked) | N/A |
| Disc copy fails | `cp` throws partway | `dest` removed, original error rethrown | rm failure swallowed |

</frozen-after-approval>

## Code Map

- `src/main/ffmpeg.ts:27-29` `hashFor`, `:99-127` `ensurePlayable`, `:311-333` `thumbnail`, `:243` `convert`'s `execFile`. These are the cache key, the cache writers and the converter write.
- `src/main/annotations.ts:88-99` `refreshThumbnail` rebuilds the thumb cache path by hand. Switch it to a new exported `thumbCachePath(filePath)`.
- `src/main/converter.ts:194-230` `RunFiles`/`removeQuietly`/`runJob` (the settle step already deletes `files.outputPath` on stop; extend it to the partial path). `:263-299` covers output naming and `convert` call. `:82` `runningAborts`, `:468` `cancelAll`.
- `src/main/ipc/converter.ts:110-117` holds `converter:copyDiscToTemp`. The startup `rm` of `discCopies` stays.
- `src/main/export.ts:150-165` holds root folder creation. The existing catch→`rmSync(root)` (bc8ffe0) stays; add register/unregister around it.
- `src/main/ipc/export.ts:29-31, 58-62` holds `export:run` and `import:run`. Wrap these to count active runs for the close check.
- `src/main/index.ts:31-75` holds the close guard (`forceClose`, `window:confirmClose`). Add the `app.whenReady` startup housekeeping (pattern: `sweepOrphanedAnnotationBases` in try/catch) and a new `before-quit`.
- `src/main/scan.ts:126-128` with `mediaTypes.classify` already skips unknown extensions. Do not change it.

## Tasks & Acceptance

**Execution:**
- [x] `src/main/partials.ts` (new) -- registry persisted at `userData/partial-outputs.json`: `registerPartial(path)`, `unregisterPartial(path)`, `sweepPartials()` (sync rm, keep entries that fail). Keep the list add/remove/dedupe logic in a pure helper with a colocated `partials.test.ts` -- crash-safe cleanup of paths outside userData.
- [x] `src/main/ffmpeg.ts` -- cache key = sha1 of `path|size|mtimeMs` (fall back to path-only if `stat` fails). Write to `<key>.part.mp4` / `<key>.part.thumb.jpg` and rename. Add an in-flight `Map<string, Promise<string>>` for `ensurePlayable` and `thumbnail`, plus `sweepCacheParts()` and `thumbCachePath()`. `convert` takes an output path and writes `-f mp4`/`-f image2` explicitly when the path ends `.part` -- covers A-6/E-5/E-6/E-7.
- [x] `src/main/annotations.ts` -- use `thumbCachePath`.
- [x] `src/main/converter.ts` -- encode to `${outputPath}.part` (PNG sequence: `${outputPath}.part` folder). Register it before ffmpeg starts, rename on success, then unregister. Settle removes the partial on stop or error. Export `settleAll(timeoutMs)`, which resolves when no run is in flight, and `hasActiveWork()` -- A-37.
- [x] `src/main/ipc/converter.ts` -- try/catch around `cp`, `rm(dest, {recursive, force})` on failure -- E-59.
- [x] `src/main/export.ts` -- register `root` right after creation; unregister after success and after the catch's rm.
- [x] `src/main/ipc/export.ts` -- active-run counter for `export:run`/`import:run`; export `isTransferActive()`.
- [x] `src/main/index.ts` -- startup: `sweepPartials()` + `sweepCacheParts()` in try/catch. Close: busy check per the close-prompt decision. `before-quit`: once, if converter work is active then `preventDefault`, `cancelAll`, `await settleAll(10000)`; then `sweepPartials()` and `app.quit()`.

**Acceptance Criteria:**
- Given a converter job is running, when the app quits, then no `.part` file or folder remains in the destination after the next startup at the latest.
- Given an existing proxy at the old path-only key, when the source is played, then a new key is used and playback still works (old cache files are left as harmless orphans).
- Given a completed export, when the app restarts, then the export folder is untouched.

## Implementation Notes

## Spec Change Log

## Review Triage Log

| # | Source | Finding | Verdict | Evidence | Route |
|---|--------|---------|---------|----------|-------|
| 1 | blind, edge | Output-name loop ignores an existing `<name>.part`, so a leftover partial is reused or a stale PNG folder is mixed in | medium | `convertJob` loop checks only `existsSync(outputPath)` | patch |
| 2 | verif-gap | `thumbnail()` builds its path inline, not via `thumbCachePath` | low | `ffmpeg.ts` thumbnail uses `join(cacheDir(), key+'.thumb.jpg')` | patch |
| 3 | blind, verif-gap | `hashFor` is dead after the change | low | grep: only its definition remains | patch |
| 4 | verif-gap | `.part` container flags in `convert()` untested | medium | no test imports ffmpeg.ts, which imports electron | patch |
| 5 | verif-gap, blind | Export register/unregister around runOrUndo untested; a regression would delete finished exports at startup | medium | export.ts is not unit-tested | patch |
| 6 | blind | Close prompt detail promises "unfinished copies are removed" for import, which has no partial cleanup | low | runImport is not registered | patch |
| 7 | verif-gap | Converter lifecycle (rename, settleAll, hasActiveWork) has no tests | medium | converter.ts imports electron; would need a converterStop-style extraction | defer |
| 8 | blind, edge, verif-gap | Cache never evicts old-key or edited-source proxies | medium | AC2 accepts old-key orphans; no cache eviction ever existed | defer |
| 9 | blind | DICOM work folders and `.dicom-intermediate-*` files are not swept after a crash | medium | pre-existing; not in this change's sweep | defer |
| 10 | blind, edge | Final `renameSync` has no retry on transient EPERM/EBUSY | maybe-false | needs Windows AV/indexer repro | defer |
| 11 | edge | A failed `persist()` on unregister leaves a finished export registered, so the next startup deletes it | maybe-false | persist only fails on userData write errors; unverified | defer |
| 12 | edge | No single-instance lock, so a second instance's startup sweep deletes the first's live partials | medium | pre-existing: no `requestSingleInstanceLock` (the sql.js DB is already unsafe with two instances) | defer |
| 13 | blind | Quit cancels jobs and saves them `canceled`, so the resume banner is lost | false | frozen intent: "cancel converter jobs" on quit | reject |
| 14 | blind | Startup sweep may delete a different USB folder at the same path | low | needs a crash mid-export, then the same drive letter and folder name | reject |
| 15 | blind, edge | Export-only quit sweeps while writePackage still copies | false | locked entries stay registered and are swept next start (matrix row) | reject |
| 16 | blind | Export root registered after mkdir; undo-failure message says "delete by hand" | low | microsecond window; the folder is auto-removed anyway | reject |
| 17 | blind | `isWorkRunning` returns false when a check throws | false | the checks are plain counters that cannot throw | reject |
| 18 | blind | 10 s quit wait gives no feedback | low | matrix accepts about 10 s; the window is already closed | reject |
| 19 | blind | `partial-outputs.json` holds patient folder paths outside SQLite | low | on device, transient, in userData next to the DB; location is set by the spec's task | reject |
| 20 | blind | Tests leave temp dirs and share module state | low | each test resets via sweepPartials | reject |
| 21 | blind, edge | Case-sensitive key, FAT 2 s mtime, stat-failure fallback to legacy key | low | rare edge cases; fallback is spec-mandated | reject |
| 22 | edge | refreshThumbnail unlinks while a same-key thumbnail is in flight | low | needs an unchanged size and mtime plus a concurrent thumbnail | reject |
| 23 | edge | Sweep after a settleAll timeout races ffmpeg | false | locked partials are kept for next start | reject |
| 24 | blind | Guide and BUG-REVIEW not updated | false | BUG-REVIEW is recorded in a follow-up docs commit per repo history | reject |

## Design Notes

A registry beats scanning: converter outputs and export roots live in folders the app does not own (patient folders, USB drives), so they cannot be found by listing directories. The cache dir *is* the app's own, so it is simply swept for `.part.`. Disc copies are already wiped at startup.

## Verification

**Commands:**
- `npm run typecheck` -- expected: no errors
- `npm test` -- expected: all pass, including `partials.test.ts`

**Manual checks (if no CLI):**
- `npm run dev`: start an H.264 conversion of a long AVI into the patient folder, close the window → prompt; Quit → no `.mp4` or `.mp4.part` remains after relaunch.
