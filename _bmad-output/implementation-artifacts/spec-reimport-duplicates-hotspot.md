---
title: 'Re-importing a package no longer duplicates notes, bookmarks, playlist items or package entries'
type: 'bugfix'
created: '2026-11-30'
status: 'done'
baseline_commit: 'b07bc657851cc3499cf04e5933b9aced33984af0'
route: 'dispatch'
review_loop_iteration: 1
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
| Package folder gains a new note | The same package folder (same exportId) is re-imported after one note was added to its export.json | Only that note is added; `notes` = 1. A fresh export of the same set (new exportId) is out of scope: it copies the files again as new recordings (user decision 2026-11-30, deferred). | N/A |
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
- [x] `src/main/importDedupe.ts` (new) -- Electron-free helpers taking `db: Db`:
  - `insertNoteIfNew`, `insertFileMarkIfNew`, `insertPatientMarkIfNew` (each returns boolean);
  - `findPlaylistRecording(db, playlistId, parentGroupId, recordingId)`;
  - `findGroup(db, playlistId, parentGroupId, name)`, null-safe on `parent_group_id IS ?`;
  - pure `upsertImportedPackage(list, entry)`, which replaces by id or appends;
  - pure `parseImportedPackages(raw)`, which returns `[]` on bad JSON or a non-array.
  -- Gives the dedupe rules a testable home.
- [x] `src/main/importDedupe.test.ts` (new) -- In-memory sql.js. Inserting the same note, file mark or patient mark twice leaves the count at 1. A different frame or note adds a row. Group/recording lookup handles a null parent. Upsert replaces and does not append. Parse tolerates garbage. -- V-8.
- [x] `src/main/import.ts` -- Use the helpers in phase 3, counting only real inserts. In `createItemsFromExport`, skip a recording already present and reuse a same-name group. Upsert the package entry with `parseImportedPackages`. `detectConflicts` returns `alreadyImportedAt`. -- A-14/E-30.
- [x] `src/shared/types.ts` -- `ImportConflicts.alreadyImportedAt: string | null`.
- [x] `src/renderer/src/components/Import/index.tsx` -- Show the already-imported line at the top of the resolve step, with a local date. In `runImport`, run the reloads as `void Promise.allSettled([...])` after `setStep('done')`, outside the try that resets to 'resolve'. -- E-44.
- [x] `BUG-REVIEW.md` -- Mark A-14/E-30/V-8 and E-44 as **FIXED (commit)** after commit.
- [x] `src/main/import.ts` (annotation loop) -- If the recording already has an annotation (`getAnnotation(recordingId)` non-null), skip it. Don't replace it and don't count it; its copied base becomes an orphan that the startup sweep removes. Count only real creates. -- Re-import must not overwrite local drawings.
- [x] `src/main/importDedupe.ts` + `importDedupe.test.ts` -- Move the recursive `createItemsFromExport` into a tested `mergeExportedItems(db, playlistId, items, deps)`. `deps` carries `recordingIdFor(mediaPath)`, `addRecording` and `addGroup`, all injected so the code stays electron-free. Dedupe only when the target playlist existed before this import (the Merge branch), and only against rows that existed before this call: track ids created during the call and never reuse them. New and Keep-both playlists recreate the export exactly, duplicates included. Tests: merging the same nested tree twice leaves the `playlist_items` count unchanged. A tree with two sibling groups named "Group" keeps both on a fresh playlist and on the first merge into an empty one. -- Closes the merge wiring gap.

**Acceptance Criteria:**
- Given a package already imported once, when it is imported again with Merge, then the library's note, mark and playlist_item row counts are unchanged.
- Given the import transaction commits, when any post-import reload rejects, then the dialog stays on the done step with the summary.
- `npm run typecheck` and `npm test` pass.

## Implementation Notes

- Loop 1 committed as `ba5041b` (fix) + `55c3ac7` (BUG-REVIEW). `insertImportedRecording` now returns `{ id, added }` so `recordings` counts only new rows.
- Loop 2 is applied as a follow-up commit on top of loop 1, not a revert and re-derive. Almost all of loop 1 is KEEP, and the commits are local only.

## Spec Change Log

- **Loop 1 → 2 (review_loop_iteration 1).**
  - **Triggering findings:** re-import overwrote local annotation edits and counted them as added (Blind Hunter, Edge Case Hunter). The dedupe also collapsed duplicates inside one package on a first import or Keep both, for example two sibling groups both named "Group" merging into one (Blind Hunter, Edge Case Hunter). Playlist merge wiring had no test (Verification Gap).
  - **Amended:** Tasks (new annotation rule; merge-only, pre-existing-only playlist dedupe extracted and tested) and Design Notes.
  - **Known-bad states avoided:** losing local drawings on re-import; a fresh or Keep-both playlist missing groups or items the export has.
  - **KEEP:**
    - the `importDedupe.ts` helpers and tests;
    - the `parseImportedPackages`/`upsertImportedPackage` use;
    - `alreadyImportedAt` and the banner;
    - the E-44 `allSettled` flow;
    - the `insertImportedRecording` `added` flag.

## Review Triage Log

- Re-import overwrites local annotation edits and counts them (`createAnnotation` upserts `ON CONFLICT(recording_id)`, confirmed at annotations.ts:43-57) — high, bad_spec (the spec's dedupe rules left annotations out).
- Dedupe collapses duplicates inside one package on a first import or Keep both: sibling groups sharing a name (including the 'Group' fallback), the same recording twice under one parent — medium, bad_spec (rules not limited to Merge or to pre-existing rows).
- Identical notes or file bookmarks inside one package collapse to one on a first import — low, rejected: an identical note at the same frame, or the same bookmark text on the same file, carries no information, and the fix would add an id cutoff to every helper.
- Playlist merge wiring (`createItemsFromExport`) untested — medium, bad_spec (addressed by extracting it, see Tasks).
- `insertImportedRecording` `added` flag untested — low, defer.
- `detectConflicts.alreadyImportedAt` untested — low, defer.
- `relinkImportedPackage`/`markImportedPackagesMissing` still use bare `JSON.parse` — pre-existing, already deferred.
- Banner "adds only what is missing" is misleading under Keep both or a different "Copy files to" folder — low, rejected: the banner wording is frozen intent, the Merge/Keep both choices sit right under it, and Keep both filling in full is specified.
- Keep separate on a re-imported patient reassigns the assessment — pre-existing patient-conflict logic, which the spec's Never list excludes; defer.
- A corrupt `imported_packages` is replaced by a one-entry list — low, rejected: the old value was unreadable anyway (it made every import throw before).
- Entries with a string id but other fields missing pass `parseImportedPackages` — low, rejected: same cast as before the change.
- A non-string `importedAt` shows no banner — low, rejected: only reachable by hand-editing the DB.
- Deleted items come back on re-import — false as a defect: by design, "adds only what is missing".
- Done screen shows zeros on a no-op re-import — low, rejected: the counts are accurate, and the banner already explained it.
- `importedAt` is overwritten with the latest date — false: the type doc says "last imported", which matches.
- `allSettled` hides reload failures — low, rejected: this is the E-44 fix as specified; views refresh on the next action.
- An unnamed exported group pours into a local "Group" — low, rejected: after the merge-only amendment this happens only when merging, where reusing a same-name group is the rule.

- Pass 2: a re-merge maps two same-name sibling groups onto the first local one, so the second group's children are added there; an export listing a recording twice, merged into a playlist holding it once, skips both. Same root cause: one pre-existing row matched more than once. Medium, patch (match each pre-existing row at most once).
- Pass 2: the drawing guard (`getAnnotation` skip) is untested. Medium, patch (electron-free `hasAnnotation` helper with a test).
- Pass 2: two playlist refs with the same name, both merged, dedupe against each other's rows. Low, rejected: export dedupes playlist names (E-28).
- Pass 2: a base image is still copied for a drawing that is then skipped. Low, rejected: the startup sweep removes the unreferenced base.
- Pass 2: a missing `exportId` stores an undefined id. False: `importDestRoot` → `join(..., undefined)` throws before any write.
- Pass 2: an older group with a NULL name never matches. Low, rejected: `addGroup` always stores a name.
- Pass 2: a recording moved into a group locally is re-added at the top level on merge. Low, rejected: matching is per parent by design.
- Pass 2: `localDate` is inline in the component. Low, rejected: a trivial formatter.
- Pass 2: E-44 is bundled into this change. False: it is in the spec's intent.
- Pass 2, carried: `added` flag and `alreadyImportedAt` untested (defer); relink/markMissing `JSON.parse` (defer); keep-separate patient reassignment (defer); a different "Copy files to" folder and Keep both vs the banner (rejected); identical notes or bookmarks inside one package (rejected); deleted items return (false); done screen shows zeros (rejected); `allSettled` hides reload failures (rejected).

## Design Notes

Idempotent writes were chosen over "skip or refuse when the exportId was seen before", for two reasons:
- A retry after a reported failure must still fill any gaps.
- Each export gets a fresh exportId, so an exportId check would miss a second export of the same set anyway. (Content dedupe also misses that case: the files are copied into a folder named after the new exportId and become new recordings. Deferred by user decision.)

Dedupe by content covers re-imports of the same package. The notice tells the user without adding another choice.

## Verification

**Commands:**
- `npm test` -- expected: all pass, including the new importDedupe tests
- `npm run typecheck` -- expected: no errors
