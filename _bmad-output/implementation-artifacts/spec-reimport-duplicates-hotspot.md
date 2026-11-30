---
title: 'Re-importing a package no longer duplicates notes, bookmarks, playlist items or package entries'
type: 'bugfix'
created: '2026-11-30'
status: 'in-progress'
baseline_commit: 'b07bc657851cc3499cf04e5933b9aced33984af0'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Importing the same export package twice — on purpose, or as a retry after the dialog wrongly said the import failed — adds every note, file bookmark and `imported_packages` entry again. A playlist merge also re-adds every item and group (BUG-REVIEW A-14, E-30, V-8, E-44). The dialog shows a failure when the import succeeded but one of the library reloads that follow it rejects.

**Approach:** Make the phase-3 writes in `runImport` idempotent. Skip a note or bookmark that already exists, skip a playlist recording or group that already exists under the same parent, and replace the package's `imported_packages` entry instead of appending a second one. Before Import runs, tell the user when the package was already imported. In the dialog, a failed reload after a successful import no longer reads as a failure.

## Boundaries & Constraints

**Always:** All writes stay inside the existing single `getDb().transaction`. Merge follows guide §15: "Merge (add only the new items)". Dedupe keys use exact equality:
- note: `(recording_id, frame, note)`;
- file bookmark: `(kind='file', ref_id, note)`;
- patient bookmark: unchanged; it is already deduped;
- playlist recording: `(playlist_id, parent_group_id, recording_id)`;
- group: `(playlist_id, parent_group_id, name)`. Reuse the existing group and recurse into it.

The counts in `ImportRunResult` report only rows actually added. Logic that can be tested goes in an electron-free module, tested with in-memory sql.js the way `dbWrap.test.ts` does.

**Never:**
- No schema migration or UNIQUE constraints.
- Don't block or refuse a re-import.
- Don't dedupe across different recordings. A copy to a different "Copy files to" folder creates new recordings, which is intended.
- Don't touch patient conflict logic, "Keep both" (keep-separate), or the A-12/E-26/A-13/E-43 import items.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Same package twice, default folder | 2nd import, playlists set to Merge | No new notes, bookmarks, playlist items or groups. One `imported_packages` entry for the exportId, with `importedAt`/`folderPath`/`name` updated and `missing: false`. Summary counts are 0. | N/A |
| Same package, Keep both | 2nd import, playlist set to keep-separate | A new "(imported 2)" playlist is filled in full. Notes and bookmarks are still not duplicated. | N/A |
| Package gains a new note | 2nd export of the same set adds one note | Only that note is added; `notes` = 1 | N/A |
| Already imported | `imported_packages` has this exportId | The resolve step shows "This package was imported on <date>. Importing it again adds only what is missing." | A corrupt `imported_packages` JSON is treated as "not imported" (no throw) |
| Reload fails after success | `import.run` resolves; e.g. `loadMarks` rejects | The done step and summary still show, and no error is shown | Reload failures are ignored (`Promise.allSettled`) |

</frozen-after-approval>

## Code Map

- `src/main/import.ts:461-626` -- the phase-3 transaction:
  - note insert (567-570);
  - file-mark insert (606-609);
  - patient-mark dedupe to copy (593-596);
  - `createItemsFromExport` (523-535), which calls `playlists.addRecordingToPlaylist` / `addGroup`;
  - `imported_packages` push (614-623).
- `src/main/import.ts:246-267` -- `detectConflicts`. Add the already-imported lookup here.
- `src/main/dbWrap.ts` -- the electron-free `Db` interface (`prepare().get/run/all`). New helpers take a `Db` param.
- `src/main/dbWrap.test.ts` -- the pattern for in-memory sql.js tests (`initSqlJs`, `wrap`).
- `src/main/playlists.ts:146` -- `addRecordingToPlaylist` (always inserts). Leave it unchanged; do the existence check in the import helper.
- `src/main/db.ts:115+` -- `marks`, `video_notes` and `playlist_items` columns. Copy only the needed columns into the test schema.
- `src/shared/types.ts:356` -- `ImportConflicts`.
- `src/renderer/src/components/Import/index.tsx:112-128` (`runImport`) and 210+ (the resolve step UI).

## Tasks & Acceptance

**Execution:**
- [ ] `src/main/importDedupe.ts` (new) -- Electron-free helpers taking `db: Db`:
  - `insertNoteIfNew`, `insertFileMarkIfNew`, `insertPatientMarkIfNew` (each returns boolean);
  - `findPlaylistRecording(db, playlistId, parentGroupId, recordingId)`;
  - `findGroup(db, playlistId, parentGroupId, name)`, null-safe on `parent_group_id IS ?`;
  - pure `upsertImportedPackage(list, entry)`, which replaces by id or appends;
  - pure `parseImportedPackages(raw)`, which returns `[]` on bad JSON or a non-array.
  -- Gives the dedupe rules a testable home.
- [ ] `src/main/importDedupe.test.ts` (new) -- In-memory sql.js. Inserting the same note, file mark or patient mark twice leaves the count at 1. A different frame or note adds a row. Group/recording lookup handles a null parent. Upsert replaces and does not append. Parse tolerates garbage. -- V-8.
- [ ] `src/main/import.ts` -- Use the helpers in phase 3, counting only real inserts. In `createItemsFromExport`, skip a recording already present and reuse a same-name group. Upsert the package entry with `parseImportedPackages`. `detectConflicts` returns `alreadyImportedAt`. -- A-14/E-30.
- [ ] `src/shared/types.ts` -- `ImportConflicts.alreadyImportedAt: string | null`.
- [ ] `src/renderer/src/components/Import/index.tsx` -- Show the already-imported line at the top of the resolve step, with a local date. In `runImport`, run the reloads as `void Promise.allSettled([...])` after `setStep('done')`, outside the try that resets to 'resolve'. -- E-44.
- [ ] `BUG-REVIEW.md` -- Mark A-14/E-30/V-8 and E-44 as **FIXED (commit)** after commit.

**Acceptance Criteria:**
- Given a package already imported once, when it is imported again with Merge, then the library's note, mark and playlist_item row counts are unchanged.
- Given the import transaction commits, when any post-import reload rejects, then the dialog stays on the done step with the summary.
- `npm run typecheck` and `npm test` pass.

## Implementation Notes

## Spec Change Log

## Review Triage Log

## Design Notes

Idempotent writes were chosen over "skip or refuse when the exportId was seen before", for two reasons:
- A retry after a reported failure must still fill any gaps.
- Each export gets a fresh exportId, so an exportId check would miss a second export of the same set anyway.

Dedupe by content covers both cases. The notice tells the user without adding another choice.

## Verification

**Commands:**
- `npm test` -- expected: all pass, including the new importDedupe tests
- `npm run typecheck` -- expected: no errors
