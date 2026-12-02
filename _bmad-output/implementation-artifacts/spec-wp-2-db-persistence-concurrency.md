---
title: 'WP-2: DB persistence and concurrency'
type: 'bugfix'
created: '2026-12-02'
status: 'done'
baseline_commit: '8c1cb84'
route: 'dispatch'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/BUG-REVIEW.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** A second app instance loads the same DB file and overwrites the first one's writes (A-4). A failed persist leaves memory ahead of disk while the caller sees a plain failure, so users retry and duplicate rows (E-63). Overlapping linked-folder rescans insert duplicate playlist rows, each insert rewriting the whole DB (A-50). The sibling shift and insert in `insertRecordingAfter` can half-apply (E-64). `ensureRecordingForFile` races between lookup and insert (A-21 / E-18). Windows paths that differ only by case make duplicate recordings and folder items (E-33).

**Approach:** Single-instance lock that focuses the existing window. `wrap()` keeps a dirty flag, retries on the next write and on quit, and throws a typed "saved in memory, not on disk" error. Rescans of one item run one at a time (same folder shares the in-flight promise), probe first, then write one folder level in a single transaction. `insertRecordingAfter` runs in a transaction. Recording inserts become `ON CONFLICT DO NOTHING` + select. Paths are compared case-folded on Windows, with no schema migration.

**Decisions:**
- E-63: no ROLLBACK/reload for failed single writes (sql.js cannot export inside an open transaction). Memory stays ahead of disk, is flagged dirty, and is flushed on the next write and at quit.
- E-33: no `COLLATE NOCASE` table rebuild. Existing case-variant duplicate rows would need their notes, bookmarks, drawings and playlist rows merged. Instead, look up case-folded on win32 and take the root path of a linked folder from `realpathSync.native`.

## Boundaries & Constraints

**Always:** Follow AGENTS.md: sql.js, `window.api` only, synchronous transaction callbacks, pure-logic unit tests only. Run `npm run typecheck` and `npm test`.

**Never:** No schema change or migration. No changes to IPC signatures or `PreloadApi`. No merging of existing duplicate rows. No new network calls.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Second launch | App already running | Second process quits, the first window is restored and focused | — |
| Persist fails once | Disk full or file locked on a write | Memory keeps the change. A `PersistFailedError` ("saved in memory, not on disk, retried on next change") is thrown. DB is dirty | The next successful write, or quit flush, writes everything and clears dirty |
| Double-click rescan | Same linked folder, same path, scan in flight | Both callers get the same result. Rows are added once | — |
| Relink during rescan | Path changed while a scan is in flight | The new scan runs after the old one finishes | — |
| Rescan of a big folder | N new files | Probes run first, then one transaction and one persist per folder level | A probe failure skips that file only |
| Insert-after fails mid-way | Insert throws after the shift | The shift is rolled back, no position gap | — |
| Same file, other casing (win32) | `D:\Rec\a.mp4` vs `d:\rec\A.MP4` | The existing row is returned, no new row | — |

</frozen-after-approval>

## Code Map

- `src/main/index.ts:166, 223` -- `whenReady` init and `before-quit`. Take the lock before `whenReady`. In the callback of a losing instance, skip init and quit. Add `second-instance` → restore/focus `mainWindow`. Call the DB flush in the before-quit branches, next to `sweepPartials()`.
- `src/main/dbWrap.ts:55-142` -- `wrap(sqlDb, persist)`. `persist()` is called by `persistUnlessInTransaction` and after COMMIT. Add `dirty`, `PersistFailedError`, `isDirty()` and `flush()` to the `Db` interface. `db.ts` has `persist` (:70) and `getDb`. `dbWrap.test.ts` has the `persisted[]` stub pattern.
- `src/main/playlists.ts:180-197` -- `insertRecordingAfter` shift + insert (E-64). `:290-358` `syncFolderChildren` (A-50). `:312-315` `existingFolderByPath` (E-33). `:400-410` `rescanLinkedFolder`, `relinkFolder` and `addLinkedFolder` (:365).
- `src/main/recordings.ts:47-123` -- `getRecordingByPath` (NOCASE on win32), `probeAndThumbnail` (reuse), `ensureRecordingForFile`. Add a sync `insertRecordingIfMissing(filePath, fileName, kind, probed)` that uses `ON CONFLICT(file_path) DO NOTHING`, then selects. Reuse it in `ensureRecordingForFile`. Do not touch `insertRecordingForAssessment` (already `ON CONFLICT DO UPDATE`).
- New `src/main/pathKey.ts` -- Electron-free `pathKey(p, platform = process.platform)`: on win32 normalise separators and lowercase, otherwise return as is. Test in `pathKey.test.ts`.

## Tasks & Acceptance

**Execution:**
- [x] `src/main/index.ts` -- `requestSingleInstanceLock()`, `second-instance` focus handler, skip init and `app.quit()` for a losing instance. Flush the DB at quit -- A-4, E-63.
- [x] `src/main/dbWrap.ts` -- Dirty flag, `PersistFailedError`, `isDirty()`, `flush()`. Both persist sites go through one helper that sets and clears the flag. Update the `Db` doc comment -- E-63.
- [x] `src/main/dbWrap.test.ts` -- A persist stub that fails: memory keeps the row, the error type is right, `isDirty()` is true. The next write persists both rows and clears dirty. `flush()` retries. A failed COMMIT persist behaves the same way -- E-63.
- [x] `src/main/pathKey.ts` + `pathKey.test.ts` -- as in the Code Map -- E-33.
- [x] `src/main/recordings.ts` -- NOCASE lookup on win32, `insertRecordingIfMissing`, and `ensureRecordingForFile` built on both -- A-21, E-18, E-33.
- [x] `src/main/playlists.ts` -- Transaction in `insertRecordingAfter` (E-64). Per-item rescan queue with a shared promise for the same path (A-50). `syncFolderChildren`: probe the folder's files, then one transaction that re-reads the existing children, inserts items in sorted order, and returns the added count. Recurse into subfolders afterwards. Key `existingFolderByPath` with `pathKey` (E-33). Take the link/relink root through `realpathSync.native` with a fallback to the given path (E-33).

**Acceptance Criteria:**
- Given an app already running, when a second one starts, then it exits and the first window is focused.
- Given a persist that failed once, when any later write succeeds, then disk holds every earlier change and the DB is no longer dirty.
- Given a double-click on rescan, when it finishes, then each file has exactly one playlist row.
- Given a failed insert after the shift, when it throws, then positions are unchanged.

## Implementation Notes

## Verification

**Commands:**
- `npm run typecheck` -- expected: no errors
- `npm test` -- expected: all pass, including the new dbWrap and pathKey cases

## Review Triage Log

Reviewed inline by the implementer (no review subagents were launched).

| Finding | Verdict | Evidence |
|---|---|---|
| Losing instance's `before-quit` calls `getDb()` before init | false | `flushDb()` catches the throw. |
| Persist failing after COMMIT in `syncFolderChildren` skips subfolders | low | The caller gets `PersistFailedError`. Rows are in memory and written by the next flush. Accepted per the E-63 decision. |
| `COLLATE NOCASE` lookup cannot use the unique index | low | Recordings table is small. The spec rules out a schema change. |
| Playlist rescan queue and `insertRecordingAfter` transaction have no unit test | low | Electron/DB-bound. AGENTS.md allows pure-logic tests only. |
