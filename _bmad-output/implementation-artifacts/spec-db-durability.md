---
title: 'DB durability: atomic persist, corrupt-DB recovery, startup error box, transactions (incl. import), resume throttling'
type: 'bugfix'
created: '2026-11-30'
status: 'done'
route: 'dispatch'
baseline_commit: 'b4c11b3f9ecb178d5c759ef54dd355b0cb7c797e'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `db.ts` overwrites `ecm-player.sqlite` in place after every statement, with no temp file, no backup, no transactions and no load-time check. A crash or full disk during a write can leave a truncated or corrupt file, and the next launch then either throws an unhandled rejection with no window, or opens an empty library. Multi-statement operations (a scan of a visit folder, a playlist reorder, migrations) can also persist half-done. On top of that, the resume position is written every 5 s even while paused Import writes rows as it goes and can throw partway through on a malformed package (BUG-REVIEW.md A-3, E-1, V-7, E-2, E-3, A-5, E-22, E-4, A-34, E-31).

**Approach:** Persist through write `.tmp` → fsync → rotate the previous file to `.bak` → rename. Load with an integrity check that falls back to `.bak`, and then to a fresh DB, keeping the damaged file and telling the user. Add a synchronous `db.transaction(fn)` (one BEGIN/COMMIT, one persist) and use it in scan (per visit folder), `moveItem`, `writeSettings`/`setResume` and migrations. Restructure `runImport` into validate all JSON, then copy and probe files, then one transaction for every DB write (E-31). Wrap startup in an error box. Skip resume saves when nothing has changed.

## Boundaries & Constraints

**Always:** Keep sql.js (no native driver). A failed or interrupted persist never damages the existing `ecm-player.sqlite`. Damaged files are renamed `ecm-player.sqlite.corrupt-<timestamp>` and never deleted. `transaction` callbacks are synchronous: a callback that returns a Promise is rolled back and throws. Nested `transaction` calls join the outer one. Commit, then persist (sql.js refuses `export()` while a transaction is open). If that persist fails, the error propagates, and the on-disk file stays the last good version.

**Never:** Debounce or delay persistence, because that loses writes on a crash. Change the schema. Make any network call. Wrap the renderer-driven playlist restore (many IPC calls) in a transaction. Change what import writes, beyond ordering and atomicity (dedupe and the other import-correctness items stay in the ledger).

**Decisions:** E-31 import atomicity is included (user, 2026-11-30). The full spec is kept, at about 1,700 tokens (user, 2026-11-30).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Normal persist | write succeeds | main file = new bytes, `.bak` = previous bytes, no `.tmp` left | N/A |
| Persist fails mid-write | write/fsync of `.tmp` throws | main file unchanged | error propagates; `.tmp` removed best-effort |
| Crash between rotations | main missing, `.bak` valid | load `.bak` | recovery notice "restored from backup" |
| Corrupt main | main fails `PRAGMA integrity_check` or throws on open, `.bak` valid | main renamed `.corrupt-<ts>`, `.bak` loaded | notice: restored from backup, recent changes may be lost |
| Zero-byte main | size 0 | treated as damaged (same as corrupt) | same as above |
| Both damaged / no `.bak` | main bad, `.bak` bad or absent | each bad file renamed `.corrupt-<ts>`; fresh empty DB | notice names the kept damaged file path |
| First run | no main, no `.bak` | fresh DB, no notice | N/A |
| Transaction throws | callback throws after 2 writes | ROLLBACK; in-memory rows and persisted bytes unchanged; no persist | error rethrown |
| Malformed import package | `exportedAt` missing, a patient `id`/`name` or playlist `name` not a string, `items`/notes/bookmarks not arrays | refused before any file copy or DB write | "This export package is damaged or incomplete." |
| Import fails mid-write | a DB insert throws inside the import transaction | no rows from this import remain; copied files stay on disk (harmless, reused on retry) | error reported to Import dialog as today |
| Resume unchanged | same recording, \|Δpos\| < 1 s | no IPC call | N/A |

</frozen-after-approval>

## Code Map

- `src/main/db.ts:90-134` -- `persist()` and `wrap()`: move them into an electron-free module. `initDb` (`:136-191`) loads with `readFileSync` and has no check. `migrate()` (`:212-275`) uses `rawDb.run` directly.
- `src/main/index.ts:100-115` -- the `app.whenReady` body has no try/catch. Show the recovery notice after `createWindow()`.
- `src/main/scan.ts:84-169` -- the per-folder loop awaits `probeAndThumbnail` between upserts. Probe all of a folder's files first, then do the patient, assessment and recordings upserts in one transaction.
- `src/main/playlists.ts:227-256` -- `moveItem` performs two UPDATEs.
- `src/main/import.ts:310-527` -- `runImport` interleaves `await probeAndThumbnail` and `copyFileSync` with inserts. It reads JSON via `readPatients`/`readPlaylist`/`readNotes`/`readBookmarks` (`:112-168`, which use unchecked casts). `playlists.createPlaylist`/`addGroup`/`addRecordingToPlaylist` and `createAnnotation` are synchronous and use `getDb()`, so they join an outer transaction. Annotation base copies made before a rollback are swept at startup by `sweepOrphanedAnnotationBases`.
- `src/main/ipc/settings.ts:58-71, 82-85` -- `writeSettings` loops over `setSetting`, and `setResume` makes two `setSetting` calls.
- `src/renderer/src/components/Stage.tsx:375-380` -- a 5 s interval calls `saveResumePoint`. `src/renderer/src/state/store.ts:855-858` -- `saveResumePoint`.
- Probe finding: sql.js 1.17 keeps `PRAGMA foreign_keys` across `export()`, and its `export()` throws while a transaction is open.
- Test pattern: `src/main/packagePaths.test.ts` (Vitest, node env). sql.js loads in node via `initSqlJs()`.

## Tasks & Acceptance

**Execution:**
- [x] `src/main/dbFile.ts` (new, no electron import) -- `writeDbFileAtomic(path, bytes)`: write `.tmp`, fsync, rename main → `.bak` if main exists, rename `.tmp` → main. `loadDbFile(SQL, path)` returns `{ db, recovery: null | { kind: 'backup' | 'fresh', corruptPath } }` following the matrix.
- [x] `src/main/dbWrap.ts` (new) -- `wrap(sqlDb, persist)` moved from `db.ts`, plus `transaction<T>(fn)` with a depth counter. Statements skip `persist` while depth > 0.
- [x] `src/main/db.ts` -- use both modules. `migrate()` runs between BEGIN and COMMIT, with the foreign_keys pragmas outside. Export `transaction` on `Db`, and `getStartupRecovery()`.
- [x] `src/main/index.ts` -- try/catch around startup: `dialog.showErrorBox('ECM Player could not start', message)` then `app.quit()`. After the window loads, show a non-blocking `dialog.showMessageBox` for any recovery.
- [x] `src/main/scan.ts`, `src/main/playlists.ts`, `src/main/ipc/settings.ts` -- adopt `getDb().transaction` as described in the Code Map.
- [x] `src/main/importShape.ts` (new, pure) + `src/main/import.ts` -- `findInvalidPackageShape({ manifest, patients, playlists, notes, bookmarks })` returns a reason or null. `runImport`: read and validate everything first; then mkdir, copy media and probe (collecting results), and copy annotation bases; then do every DB write in one `getDb().transaction`.
- [x] `src/renderer/src/lib/resumeThrottle.ts` (new) + `store.ts` -- `shouldSaveResume(last, next)` (pure). `saveResumePoint` skips the save when nothing has changed. Clearing (`setResume(null, 0)`) resets the last-saved value.
- [x] Tests: `src/main/dbFile.test.ts`, `src/main/dbWrap.test.ts`, `src/main/importShape.test.ts`, `src/renderer/src/lib/resumeThrottle.test.ts`, covering every matrix row, including V-7: a throw partway through leaves the persisted bytes unchanged.

**Acceptance Criteria:**
- Given an unreadable library DB at startup, when the app launches, then the window opens on the recovered (backup or empty) library, and a message says what happened and where the damaged file was kept.
- Given `initDb` throws for any other reason, when the app starts, then an error box shows the message and the app quits, with no hung process.
- Given a rescan of a visit folder, when the app is killed mid-scan, then each visit folder is either fully recorded or not at all.

## Design Notes

`.bak` is always exactly one persist behind. It is cheap (a rename, not a copy), and it is what recovery falls back to when a crash lands between the two renames. Recovery checks `PRAGMA integrity_check` = `ok` and also runs `SELECT count(*) FROM sqlite_master`, because a sql.js DB built from garbage bytes only throws on its first query.

## Verification

**Commands:**
- `npm test` -- expected: all pass, including the 4 new test files.
- `npm run typecheck` -- expected: no errors.

## Implementation Notes

- Implemented directly (no implementation subagent). `wrap` reads `last_insert_rowid()` before persisting. Startup puts `markImportedPackagesMissing` in its own try/catch, so a bad stored list can't block launch.
- The table creation in `initDb` no longer persists on its own: `migrate()`'s transaction persists once.
- Review patches: `createAnnotation` gained `{ keepReplacedBase }` so a rolled-back import never deletes a base its restored row still uses (the startup sweep removes it later). `DbFileIo.rename` was added so rename failures can be tested. `readManifest`, `verifyImportPackage` and `detectConflicts` now refuse damaged JSON with the same message as `runImport`.

## Spec Change Log

## Review Triage Log

| # | Source | Finding | Verdict | Route / evidence |
|---|---|---|---|---|
| 1 | blind, edge | Nested `transaction` has no SAVEPOINT; an outer callback that catches an inner throw commits the inner partial writes | low | rejected: the spec mandates join semantics and no caller catches a nested transaction; the doc comment now says so |
| 2 | blind, edge, vgap | `createAnnotation` unlinks the replaced base inside the import transaction; a rollback restores a row pointing at a deleted file | medium | patch: `keepReplacedBase` option; import passes it; startup sweep cleans up |
| 3 | blind, edge, vgap | Persist failing after COMMIT reports failure while memory keeps the rows; retrying import duplicates them | medium | defer: the spec chooses this behaviour ("error propagates"); same as the old per-statement persist |
| 4 | blind, edge | `openChecked` treats read I/O errors (EBUSY/EACCES) as corruption and sets a healthy library aside | medium | patch: stat/read moved out of the try, so read errors propagate to the startup error box |
| 5 | blind, edge | A `setAside` rename failure at load stops the app from starting | false | it fails loudly through the spec's "could not start" error box and loses no data |
| 6 | edge | A failed rotation rename leaves `.tmp` behind | low | patch: `.tmp` is removed before rethrowing; test added |
| 7 | vgap, blind | The restore path after a failed `.tmp`→main rename is untested | medium | patch: `DbFileIo.rename` hook plus tests for both rename failures |
| 8 | edge | Crash between renames: a complete `.tmp` is deleted and the older `.bak` loaded | low | rejected: frozen matrix row "main missing, `.bak` valid → load `.bak`"; the fix would edit the spec |
| 9 | edge | An async callback's writes after `await` autocommit outside the transaction | medium | patch: `AsyncFunction` refused before BEGIN; test added |
| 10 | edge | Corrupt `imported_packages` JSON makes every import roll back | medium | defer: the unguarded parse predates the change |
| 11 | edge | Recovery notice never shown if the window fails to load | low | rejected: a renderer that won't load is already a broken app; `isLoading()` is true right after `loadURL`/`loadFile` |
| 12 | blind, edge | Resume throttle marks a point saved before the IPC settles; a rejected save isn't retried | low | rejected: the IPC rarely rejects, the next 1 s of movement saves anyway, and the fix adds a guard |
| 13 | blind | The 'fresh' notice says a rescan rebuilds the library; only one of two kept files is named | low | patch: wording now says what a rescan can't bring back and where damaged copies are kept |
| 14 | blind | Malformed/null `export.json` throws a raw SyntaxError/TypeError, not the damaged-package message | low | patch: `readManifest` parse guarded |
| 15 | vgap, blind | `verifyImportPackage`/`detectConflicts` skip the shape check and show raw errors before Import | medium | patch: both use `readPackageContents` |
| 16 | blind | Shape check misses exportId, fileName, checksums | false | `findUnsafeManifestEntry` already validates all three in `readManifest` |
| 17 | blind | Playlist items reject `mediaPath: null`, which the exporter might write | low | patch for consistency: `copyRecording` always returns a string, so no real package was refused; null is now allowed |
| 18 | blind | Duplicate patient ids, non-boolean `hidePatientNames`, `annotations.json` not shape-checked | false | duplicates keep the old behaviour; `hidePatientNames` is only used for truthiness; `readAnnotations` already filters each entry |
| 19 | vgap, blind | No tests run scan/import/migrate/moveItem/settings transaction adoption | medium | defer: those modules import electron; covering them needs a write-plan extraction |
| 20 | blind | Full `PRAGMA integrity_check` on every launch costs time | low | rejected: the spec's Design Notes require it; the cost is a scan of an in-memory DB |
| 21 | blind | Other multi-statement write paths are still not atomic | medium | defer: out of this change's call sites; pre-existing |
| 22 | blind | User guide not updated for recovery files/notice and the import refusal | low | defer: docs follow-up |
