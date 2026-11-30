---
title: 'Export: stop silently dropping or misreporting data (BUG-REVIEW export-correctness hotspot)'
type: 'bugfix'
created: '2026-11-30'
status: 'done'
baseline_commit: '355d4e0f958d3eb3fb57d62d688b26ef775510cf'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Export (guide §14) silently loses or misreports data: bookmarks and video notes with an empty note (the default) are filtered out and patient bookmarks are never exported (A-26, E-36); a playlist file missing from disk still gets an empty checksum and playlist entry, so the recipient's import calls the package damaged while the exporter saw "Export complete" (A-42, E-39); any error mid-export leaves a half-written folder of patient media on the drive (E-38); the free-space estimate under-counts files that appear in more than one playlist (E-37); copies run synchronously and freeze the main process (E-32).

**Approach:** Export every bookmark/note on exported files regardless of note text; skip missing source files entirely and report them in the result screen and `summary.txt`; remove the export folder on any failure; compute the needed size in main exactly the way the export copies (once per playlist) and return it from preflight; copy with `fs.promises.copyFile`.

## Boundaries & Constraints

**Always:** Missing files are left out of `checksums`, `mediaPatients`, playlist JSON, notes, bookmarks and annotations — the package stays internally consistent and imports with no "damaged" warning. With Hide patient names on, `summary.txt` names missing files the same masked way it names present ones ("Video 3 (Patient 01)"). Folder cleanup deletes only the folder this run created. Older packages and existing import behaviour keep working.

**Decision (2026-11-30, user):** patient bookmarks are exported. When bookmarks are included, `bookmarks.json` gains `{ patientId, note }` entries (`mediaPath` absent) for every exported patient that has a patient bookmark, keyed by the exported patient id (the `P01` label when names are hidden). Import attaches them to the resolved local patient (merge, keep-separate or new), and its shape check accepts an entry with either a `mediaPath` or a `patientId`. Older packages (file bookmarks only) import as before.

**Never:** No change to import's path-safety checks, manifest version number, or how originals are stored. No streaming-hash rewrite (A-15 is the separate performance hotspot). No network calls.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Empty-note marks | file bookmark and N-key note with `note = ''` on an exported file | Both appear in `bookmarks.json` / `notes.json` and in summary counts | N/A |
| Missing file | 1 of 3 playlist recordings deleted from disk | 2 files copied; package has no entry for the 3rd; result screen and `summary.txt` list it as left out (missing) | Export still succeeds |
| All files missing | every ticked recording missing | Export fails with a clear message; no folder left behind | Throws, folder removed |
| Mid-export failure | copy throws (ENOSPC/EACCES) | Error shown in modal; export folder removed | rm in catch, original error rethrown |
| Shared file | 100 MB file in playlists A and B, both ticked | Needed size ≈ 200 MB (+5% headroom) | N/A |

</frozen-after-approval>

## Code Map

- `src/main/export.ts` -- `runExport`: lines 201-205 copy/skip, 208 `sha1File` on missing dest → `''` checksum (the A-42 bug); 258/266 `note != ''` filters and `kind = 'file'`; 134-146 root creation (cleanup boundary starts after `root` is set); `copyFileSync` at 202, 290. `exportPreflight` walks pruned trees — reuse that walk for the size. `getExportOptions().estimatedBytes` sums duplicates within a playlist.
- `src/main/exportNaming.ts` -- `createExportNamer`; reuse for masked names. Do not change masking rules.
- `src/shared/exportContents.ts` -- `pruneExcluded`; new pure helper for "unique recordings per playlist" belongs beside it (shared, testable).
- `src/shared/types.ts:298-308` -- `ExportPreflight` (add `neededBytes`), `ExportResult` (add `missingFiles: string[]`, `bookmarksLeftOut`-style info only if needed by the chosen option). Preload/ipc signatures unchanged.
- `src/renderer/src/components/Playlists/ExportModal.tsx` -- 131-167 `totalBytes`/`shareLeft`/`neededBytes` guess → use `preflight.neededBytes`; 443-444 footer size; 250-262 result screen → list missing files via `<Masked>`.
- `src/main/import.ts:77-80, 583-590` -- `ExportedBookmark` and bookmark insert loop; patient resolution loop at 465-480 computes `localPatientId` per imported `p.id` — record it in a map for patient bookmarks.
- `src/main/importShape.ts:76-79` -- bookmark shape check; add `patientId` alternative (`importShape.test.ts` exists).

## Tasks & Acceptance

**Execution:**
- [x] `src/shared/exportContents.ts` -- add pure `exportCopyPlan(playlists, exists)`-style helper returning per-playlist unique recordings split into present/missing, plus `neededBytes(sizes)`; test in `exportContents.test.ts` (dedupe within a playlist, not across; missing split).
- [x] `src/main/export.ts` -- use the plan: skip missing recordings everywhere (items with a missing recording are dropped from playlist JSON and summary tree listing them under "Left out (missing)"); drop `note != ''` filters; add `kind = 'patient'` marks for exported patients as `{ patientId, note }`; wrap all work after root creation in try/catch → `rm(root, {recursive, force})` then rethrow; throw if nothing present; `await fs.promises.copyFile`; preflight returns `neededBytes`; return `missingFiles`.
- [x] `src/main/importShape.ts` + `src/main/import.ts` -- accept `{ patientId, note }` bookmarks (string `patientId` that names a patient in `patients.json`); insert `marks (kind='patient', ref_id=localPatientId)`; count them in `bookmarks`; test the shape check in `importShape.test.ts`.
- [x] `src/shared/types.ts` -- extend `ExportPreflight` and `ExportResult`.
- [x] `ExportModal.tsx` -- free-space check and footer size from `preflight.neededBytes * 1.05` (fall back to current estimate while preflight is pending); result screen shows a yellow "N files left out (missing on this computer)" list.

**Acceptance Criteria:**
- Given an export with a missing file, when it is imported on another computer, then import reports no damaged files.
- Given an export that fails after the folder was created, when the error shows, then the destination has no new folder.
- Given a large export, when copying runs, then the app window stays responsive (progress keeps updating).

## Implementation Notes

- Pure helpers in `src/shared/exportContents.ts`: `exportCopyPlan`, `neededBytes`, `hasFilesToCopy`, `runOrUndo` (folder cleanup). Matrix rows "Missing file", "All files missing", "Mid-export failure" and "Shared file" are covered in `exportContents.test.ts`. "Empty-note marks" is a SQL filter change in `export.ts`. The project's pure-logic-only test policy can't cover it, so it's in the manual check.
- Import skips a patient bookmark when the local patient already has one with the identical note (merge case), so a merge doesn't duplicate it.
- A group whose files are all missing is still exported, as an empty group.
- New `--warning` theme colour for the "left out" list.
- Review patches (triage rows 3, 5, 6, 13, 14, 18): runOrUndo names an undeletable partial folder; patient-bookmark notes masked with names hidden; missing-file labels never assign new patient numbers; `exportPatientRecords` helper (tested against `findInvalidPackageShape` in importShape.test.ts — shared tests can't import main code under tsconfig.web); `src/renderer/src/lib/exportSize.ts` + test; guide §14 and Common questions updated (the PDF needs regenerating).

## Spec Change Log

## Review Triage Log

| # | Layer | Finding | Verdict | Evidence | Route |
|---|---|---|---|---|---|
| 1 | blind, edge (×2 claims) | `sha1File` still reads each copied file synchronously; files over 2 GB give `''` checksum | medium | `readFileSync` after each `copyFile`; it was the same before this change, and the frozen Never excludes a streaming-hash rewrite (A-15) | defer |
| 2 | blind, edge | A file unreadable or removed between the check and the copy aborts the whole export with a raw error | low | Matches the spec matrix row "Mid-export failure" (folder removed, error shown); the error is only shown in the app | reject |
| 3 | blind, edge | A failed `rm` in the undo is swallowed silently, leaving a partial folder of patient media | medium | `runOrUndo` catches and ignores undo errors; Windows AV/EBUSY makes this plausible | patch |
| 4 | blind | Empty video notes are now exported without explanation | false | A-26 names N-key video notes created with `note = ''`; the spec intent covers notes | reject |
| 5 | blind, edge | Patient-bookmark note exported verbatim with Hide patient names on | medium | The new export path writes `m.note` unmasked; a patient's reminder is the likeliest place for their name | patch |
| 6 | blind, edge | Missing-file labels give new "Patient NN" numbers after patients.json is written | low | `fileLabel` → `labelFor` mutates `patientLabel` after `patientsOut` | patch |
| 7 | blind | Preflight counts patients whose files are all missing | low | Errs toward asking for the safety confirmation; rare | reject |
| 8 | blind | No warning before export about missing files | false | Not a defect: the intent requires reporting on the result screen and in summary.txt | reject |
| 9 | blind, edge | Footer file count and `itemCount` include missing files while the size excludes them | low | Cosmetic mismatch, only with missing files | reject |
| 10 | blind | Annotation base PNGs are not in the needed size | low | Small PNGs, covered by the 5% headroom | reject |
| 11 | blind | Bookmark format changed without a manifest version bump | low | Older importers skip entries without `mediaPath` (`if (!bookmark.mediaPath) continue`), no crash | reject |
| 12 | blind, edge | importShape accepts a bookmark with both `mediaPath` and `patientId`, or neither | low | The exporter never writes either; only a hand-made package reaches it | reject |
| 13 | blind | User guide §14 not updated | medium | The guide is the stated source of intended behaviour; it doesn't mention left-out missing files, cleanup or patient bookmarks | patch |
| 14 | verification | Exported patient-bookmark ids are not tested against patients.json ids | medium (pre-verified) | Shape check refuses the whole package on a mismatch; no test ties the two together | patch |
| 15 | verification | Missing-file exclusion only tested at plan level | medium (pre-verified) | `runExport` is fs/DB-bound | defer |
| 16 | verification | runOrUndo wiring in runExport untested | medium (pre-verified) | Same root as 15 | defer (with 15) |
| 17 | verification | Dropping `note != ''` is untested | medium (pre-verified) | SQL text; same root as 15 | defer (with 15) |
| 18 | verification | ExportModal size choice is inline and untested | medium (pre-verified) | AGENTS.md: move UI logic into `src/renderer/src/lib/` | patch |
| 19 | edge | Quitting the app during the now-async export leaves a partial folder | medium | The copy used to be sync so quit waited; the close guard doesn't check export (A-37) | defer |
| 20 | edge | DB changes during awaits make the package inconsistent | low | Needs a user to delete data mid-export from another view | reject |
| 21 | edge | Raw ENOENT error text includes source paths with names hidden | low | Shown in the local app only, never written into the package | reject |
| 22 | edge | Import dedupe drops a second identical patient bookmark from the same package | low | One ribbon per patient makes two identical patient marks rare | reject |

## Verification

**Commands:**
- `npm test` -- expected: all pass, including new exportContents tests
- `npm run typecheck` -- expected: no errors

**Manual checks (if no CLI):**
- Export a playlist with one file renamed away on disk; check result screen, `summary.txt`, `export.json` checksums, then import it.
