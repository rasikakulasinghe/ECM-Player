---
title: 'WP-1: partial files and atomic writes'
type: 'bugfix'
created: '2026-12-01'
status: 'done'
baseline_commit: 'eda475dfc806e7d8a5da19c6ad4c1b66a5d5a462'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/BUG-REVIEW.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Several writers skip the `.part` → rename + `partials.ts` discipline, or the registry itself can go stale, so a crash or a failed persist can delete a finished export (A-46), leave truncated or hidden patient pictures in visit folders (A-47, A-48), link a truncated imported video (E-43), strand decoded patient studies in cache/temp (E-60, E-61, A-40), or drop the newest DB write (E-62).

**Approach:** Route every one of those writes through a `.part` (or registered scratch) path registered with `partials.ts`. Make the registry retry a failed persist. Have DB load promote a complete `.tmp` when the main file is missing.

**Decision (A-40):** Delete a disc copy on quit, at startup, and when a newer disc copy replaces it, unless a queued or running converter job still reads from it. At most one idle copy remains, so the same copy can still feed more series in the session.

## Boundaries & Constraints

**Always:** Follow AGENTS.md: sql.js, `window.api` only, `.part` + rename, register outputs in folders the app doesn't own, and pure-logic unit tests only. A registry entry is always a path this run created and that is not yet final. Run `npm run typecheck` and `npm test`.

**Never:** No streaming-hash rewrite (that is A-15, in WP-5). No converter option or queue redesign (WP-6). No changes to IPC signatures or `PreloadApi`. No new deletion of any path the app did not create.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Export finishes, registry persist fails | AV locks `partial-outputs.json` | The final folder is never the registered path, so a stale entry only names a `<name>.part` that no longer exists | Persist retried on the next registry change and at the quit sweep |
| Export crashes mid-write | `<dest>/<name>.part/` half full | Removed at the next startup; `<name>` never appears | — |
| Export final name taken meanwhile | `<name>` created by another export during the write | Rename to the next free `(n)` name | — |
| Import dest exists, checksum matches | Re-import of the same package | Reused, no copy | — |
| Import dest exists, checksum differs | Truncated earlier copy | Copied again via `.part`, then replaces the old file | Rename error propagates as today's copy errors do |
| DB: main missing, `.tmp` valid | Crash between the two renames | `.tmp` promoted to main, `recovery: null` | Invalid `.tmp` → removed, fall back to `.bak` as today |

</frozen-after-approval>

## Code Map

- `src/main/partials.ts` -- registry. `persist()` (:63) swallows errors. `sweepPartials()` (:117) returns early when the list is empty. `withRegisteredPartial` is used by export.
- `src/main/partials.test.ts` -- real-fs registry tests. To make a persist fail, make `partial-outputs.json.tmp` a directory.
- `src/main/export.ts:152-168` -- creates `root` with a non-recursive `mkdirSync` in a `uniqueFolderName` loop, then `withRegisteredPartial(root, writePackage, rm)`. `writePackage` closes over `root`. Checksums are relative, and it returns `destinationPath: root`.
- `src/main/ipc/library.ts:104-119` -- `writeNewPicture` candidate loop: `uniqueOutputPath` → `writeFile(out)`; on error, `releaseOutputPath` + `unlink`.
- `src/main/ipc/library.ts:453-462` -- in-place re-save: `.<name>.<uuid>.tmp` → `rename`.
- `src/main/import.ts:441-447` -- `copyFileSync` if `!existsSync(destPath)`. `sha1File` is at :93, and `manifest.checksums[relativePath]` is in scope.
- `src/main/dicom.ts:187-188, 299-303` -- `workDir` under `cacheDir()`, removed in `finally`. `findDicomDir` (:40) is private and should be exported.
- `src/main/converter.ts:175, 216-220, 255, 295` -- the intermediate path is computed twice: in `materializeSource` and in `files.intermediatePath`. `runJob`'s finally uses `removeQuietly`.
- `src/main/ipc/converter.ts:109-124` -- disc copies go to `%TEMP%\ecm-player-dicom-disc\<ts>`. The root folder is removed at startup, and the check covers the root DICOMDIR only.
- `src/main/dbFile.ts:135-158` -- `loadDbFile` deletes `.tmp` first. `openChecked` is reusable. `src/main/dbFile.test.ts` covers this module.
- `src/main/index.ts:190-196, 222-256` -- the startup and before-quit sweeps. Do not change their order.

## Tasks & Acceptance

**Execution:**
- [x] `src/main/partials.ts` -- Make `persist()` return success. Keep a `dirty` flag that is set on failure. Retry on every register, unregister or sweep. `sweepPartials` persists when `dirty` is set, even if the list is empty -- A-46.
- [x] `src/main/export.ts` -- Reserve a name where neither `<name>` nor `<name>.part` exists. `mkdirSync` `<name>.part` and register it. Write into it. When done, rename it to `<name>`, retrying the next `(n)` if that name was taken. Return the final path -- A-46.
- [x] `src/main/ipc/library.ts` -- `writeNewPicture`: register `${out}.part`, write, rename to `out`, then unregister. On failure, call `discardPartial`. Re-save: register `tmpPath` before writing and unregister after the rename; on failure, call `discardPartial` -- A-47, A-48.
- [x] `src/main/import.ts` -- When `destPath` exists, reuse it only if `sha1File(destPath) === manifest.checksums[relativePath]`. Otherwise run `withRegisteredPartial(destPath + '.part', fsp.copyFile → fsp.rename, rm)` -- E-43.
- [x] `src/main/dicom.ts` -- Call `registerPartial(workDir)` before `mkdirSync`, and `discardPartial(workDir)` in `finally`. Export `findDicomDir` -- E-60.
- [x] `src/main/converter.ts` -- Compute the intermediate path once and pass it to `materializeSource`. Register it when it is set, and call `discardPartial` in `runJob`'s finally -- E-61.
- [x] `src/main/ipc/converter.ts` -- Check with `findDicomDir(rootPath)`. Before a new copy, remove older copies that no queued or running job reads from; this needs a converter helper that reports whether a path is in use (the job's series files sit under the copy folder). On `before-quit`, after `settleAll`, remove the whole `ecm-player-dicom-disc` folder. Keep the startup removal -- A-40.
- [x] `src/main/dbFile.ts` -- Before removing `.tmp`: if the main file is missing and `openChecked(.tmp)` is ok, rename `.tmp` to main and load it. Otherwise remove `.tmp` as today -- E-62.
- [x] `src/main/partials.test.ts` -- A failed unregister persist, followed by a successful sweep, leaves an empty file on disk. A restart then removes nothing.
- [x] `src/main/dbFile.test.ts` -- Add the cases "main missing + valid tmp → promoted, recovery null" and "main missing + garbage tmp → `.bak` used".

**Acceptance Criteria:**
- Given a finished export, when the app restarts with any registry state, then the export folder still exists.
- Given a crash while a capture, re-save, import copy, DICOM decode or converter intermediate is being written, when the app restarts, then no partial or temp file of that write is left.
- Given a disc whose DICOMDIR is one folder down, when "Copy the disc to this PC first" is used, then the copy is accepted.

## Implementation Notes

- The tasks were implemented by a dispatched subagent. The verifier then added the Electron-free `src/main/partFiles.ts`, holding `reservePartFolder`, `renamePartFolderToFinal` and `copyViaPart`. `export.ts` and `import.ts` now call these helpers, so the export and import matrix rows are unit-tested in `src/main/partFiles.test.ts`. Both files import Electron, so they can't be tested directly.
- `copyViaPart` copies again whenever the manifest has no checksum for a file. Previously an existing file was always reused.
- New converter helper: `isFolderInUse(folder)`, which checks queued and running jobs only. A paused DICOM job whose disc copy is replaced or removed on quit fails on resume and asks for the source to be re-read. This is accepted under the frozen A-40 decision.
- `removeDiscCopies()` (in `ipc/converter.ts`) runs on quit after `sweepPartials()` in both before-quit branches. It uses a synchronous `rmSync`.
- An export whose final rename fails for any reason other than a taken name discards the whole package and reports an error, following the E-38 rule.
- Verified: `npm run typecheck` is clean and `npm test` passes (46 files, 435 tests).

## Spec Change Log

## Review Triage Log

Pass 1 (blind = B, edge-case = E, verification-gap = V).

| # | Finding | Verdict | Evidence | Route |
|---|---|---|---|---|
| 1 | `isFolderInUse` skips paused and error jobs (B1, E1, V-other) | medium | `pauseJob` (converter.ts:499-503) sets a running job to `paused` while its run is still unwinding and reading. Deleting under it is real. A paused job that is idle is unprotected, as the frozen A-40 decision ("queued or running") says. | patch: count every job with a run in flight (`runningAborts`/`pausedJobIds`) as running |
| 2 | `isFolderInUse` has no test (V1) | medium | Pre-verified. It sits in Electron-bound converter.ts, and no test touches it. | patch: extract a pure predicate and test it |
| 3 | A transient EPERM/EBUSY on the export folder rename deletes the finished package (B6, E5) | medium | `renamePartFolderToFinal` rethrows when the target is absent, and `withRegisteredPartial`'s undo then removes the whole `.part`. AV and indexer locks on new folders are common on Windows. | patch: bounded back-off retry on EPERM/EBUSY/EACCES |
| 4 | The rename catch uses existsSync, not the error code (B7) | low | It retries under a new name only when the target really exists, so the real error never decides. Same code as #3. | patch (folded into #3) |
| 5 | The retry branch of `renamePartFolderToFinal` never runs in tests (V3) | low | Pre-verified. | patch: test it through an injectable rename, together with #3 |
| 6 | An empty expected checksum reuses a truncated copy (E6) | medium | `sha1File` returns '' on failure, and export writes '' for files over ~2 GB (see the ledger), so '' === '' passes. | patch: treat ''/undefined as unknown |
| 7 | With no checksum an existing file is always re-copied, and the rename over a locked file aborts the import (B4, E7) | medium | The old code reused any existing file. Unknown checksums now force a rename over a possibly open file. | patch: when the checksum is unknown, reuse the existing file (old behaviour) |
| 8 | A mismatching, locked destination aborts the whole import (B4, E7 rest) | low | It fails loudly on a corrupt and locked file, which is rare. A fix would need new skip/report branches. | reject |
| 9 | Each existing destination is hashed synchronously on the main thread (B5) | medium | Added by this change: previously existing files were never hashed. | patch: async streaming hash in `copyViaPart` |
| 10 | The "stale registry entry" test does not simulate a failed persist or reload (B8) | low | Its name is wrong; it passes either way. | patch: fix the test |
| 11 | The dirty retry in `unregisterPartial` when nothing is removed is untested (V4) | low | Pre-verified. A one-line test. | patch |
| 12 | Quitting during an in-progress disc copy (B3, E9) | low | Before this change copies were never removed on quit. Files that are still locked are removed at the next startup, exactly as before. Not worse than baseline. | reject |
| 13 | A re-read moves a series to a new copy while a running decode reads the old one (E2), and an old copy lingers until quit (B2) | low | Needs the same series re-read from a second copy during a decode. The fix adds per-job tracking. | reject |
| 14 | Idle copies are removed before the new copy is re-read (E3) | low | The renderer re-reads the new DICOMDIR and replaces the listing, so a series from the old copy can't be picked afterwards. | reject |
| 15 | Two copies in the same `Date.now()` ms (E4) | false | The modal-driven copy is awaited and runs one at a time. The same code was there before the change. | reject |
| 16 | A registry written before the upgrade still names a final export root (E8) | low | Applies once, only to a persist that already failed before the upgrade. Can't be fixed retroactively. | reject |
| 17 | dbFile promotion is silent, and a rename failure is ignored (B10, V-other) | low | The DB is loaded correctly and the next persist writes main. Harmless. | reject |
| 18 | The registry `.tmp` is not fsynced (B11) | medium | Pre-existing behaviour of `persist()`. Not caused by this change. | defer |
| 19 | The DICOM intermediate is written in place (B12) | false | `materializeSource` uses the path only when `decodeSeriesToMp4` succeeds, and it is registered and discarded in `finally`. A half-written intermediate is never consumed. | reject |
| 20 | The diff omits the spec and there are no FIXED marks yet (B13) | false | By design: the spec is not code, and the FIXED marks come in the docs commit after the fix commit. | reject |
| 21 | `runExport` wiring untested (V2) | medium | Pre-verified. Covering it means extracting runExport from an Electron-bound module. | defer |
| 22 | Picture `.part` flows in library.ts untested (V5) | medium | Pre-verified. Electron IPC module. | defer |

## Verification

**Commands:**
- `npm run typecheck` -- expected: no errors
- `npm test` -- expected: all pass, including the new partials and dbFile cases
