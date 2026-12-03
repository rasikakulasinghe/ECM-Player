---
title: 'Search tab: show the real patients so their videos play'
type: 'bugfix'
created: '2026-12-02'
status: 'done'
baseline_commit: '94af003bd9fc85f3e39544ed715927414a7f0170'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Videos in the Search tab do not work. `scanLibrary` reads only the folders directly under the data folder and requires a trailing date in the folder name, but the user's data is `<DD-MM-YYYY>/<id_code_NAME[_YYYYMMDD]>/files`, so no real patient is ever listed. The only two patients listed are leftovers pointing at 18–20 byte fake files in an old temp folder, which cannot play.

**Approach:** Make the scan find patient folders at any shallow depth below the data folder and accept patient folder names without a date, so a Rescan lists the real patients and adopts their already-known recordings.

## Boundaries & Constraints

**Always:** Existing recording rows are adopted in place (same id), keeping playlist items, notes, bookmarks and drawings. Scan writes stay one transaction per patient folder with a synchronous callback. Names hidden by Hide patient names stay hidden for dateless folder names too. Unit tests cover pure logic only.

**Never:** No change to transcoding or the player (the real msvideo1 AVIs transcode cleanly). No schema migration. No moving, renaming or editing of files in the data folder. No automatic deletion of library entries by the scan. No network calls.

**Decision (human):** Remove the 2 leftover test patients (their 2 visits and 11 fake recordings) once, by hand, after copying the library database to a backup. Delete nothing else.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Nested, dated | `<root>/02-12-2026/1_26_NAME_20261201/` | Visit for patient 1, date 2026-12-01 | N/A |
| Nested, dateless | `<root>/02-12-2026/1_26_NAME/` | Visit for patient 1, date 2026-12-02 from the enclosing folder | N/A |
| No usable folder date | `<root>/02-12-202/1_26_NAME/` | Date taken from the earliest dated file name, else undated | N/A |
| Direct child (old layout) | `<root>/1_26_NAME_20261201/` | Unchanged behaviour | N/A |
| Container folder | Name not a patient folder | Descended into, not listed as a patient | Reported in `skipped` only if no patient folder is found below it |
| App folders | `images`, `Converted`, `_Imported` | Never descended into as containers; a patient's `images` is still read | N/A |
| Impossible date | `1_26_NAME_20261399` | Not a patient folder (as today) | Reported in `skipped` |
| Unreadable subfolder | Permission error | Scan continues | Reported in `skipped` |

</frozen-after-approval>

## Code Map

- `src/main/scan.ts` -- `scanLibrary` loops over direct children of the root only (the bug). Reuse its per-visit probe then transaction body; `upsertRecording` already adopts unlinked rows via `COALESCE(recordings.assessment_id, ...)`. All 161 unlinked rows match on-disk paths exactly.
- `src/main/nameParse.ts` -- `parseName` demands the trailing date; it also parses file names, so leave it as is and add a folder parser beside it.
- `src/main/folderWalk.ts` -- existing bounded walk is file-oriented; scan needs folder discovery, so keep that logic in a new Electron-free module.
- `src/main/diskImport.ts` -- passes `parseName` to `visitForFolder` (`importVisits.ts`); dateless folders currently land in "Unassigned imports".
- `src/main/playlists.ts` (~line 535, `previewFolder`) -- patient count uses `parseName` on folder segments.
- `src/shared/patientMask.ts` -- `CONVENTIONAL` only matches names that have a date.
- `src/renderer/src/components/SidePanel/Search.tsx` -- renders the patient tree correctly; no change.

## Tasks & Acceptance

**Execution:**
- [x] `src/main/nameParse.ts` -- add `parsePatientFolder`: `parseName`'s result, else a dateless `digits_digits_NAME` (NAME contains a letter and does not end in an `_<8+ digits>` group); add a `DD-MM-YYYY` folder-date parser using `isRealDate`.
- [x] `src/main/patientFolders.ts` (new) -- Electron-free discovery with injected `readdir`: returns patient folders (path, parsed name, enclosing date) and skipped names; bounded depth 3 below root; does not descend into a patient folder, hidden folders or app folders.
- [x] `src/main/scan.ts` -- iterate the discovered folders; visit date = folder date, else enclosing date, else earliest file-name date.
- [x] `src/main/diskImport.ts`, `src/main/playlists.ts` -- use `parsePatientFolder` for folder names.
- [x] `src/shared/patientMask.ts` -- hide the NAME part of a dateless `id_code_NAME` path segment.
- [x] `src/main/patientFolders.test.ts`, `src/main/nameParse.test.ts`, `src/shared/patientMask.test.ts` -- cover the matrix and dateless masking.
- [x] One-off, not shipped code -- with the app closed, back up `%APPDATA%/ecm-player/ecm-player.sqlite`, then delete only the patients whose visit folders are under the old temp directory, with their visits and recordings, after re-checking they have no playlist items, notes, drawings or bookmarks.

**Acceptance Criteria:**
- Given the nested data folder, when the user rescans, then Search lists each real patient with their recordings and clicking a video plays it.
- Given a recording already in a playlist with no patient, when rescanned, then it keeps its id and appears under its patient too.
- Given the cleanup has run, then the 2 test patients are gone, a backup exists, and all other rows are unchanged.
- Given a second rescan, then no duplicate patients, visits or recordings appear.

## Implementation Notes

- Code tasks done; after review patches `npm test` (585 passed) and `npm run typecheck` clean.
- Manual check run on a copy of the library database (cleanup, then the real `scanLibrary` twice): 4 patients, 4 visits, 161 recordings linked with the same ids, playlist items and notes unchanged, second scan changed nothing.
- One-off cleanup applied 2026-12-03: 2 patients, 2 visits, 11 recordings removed. The script's own timestamped backup holds post-cleanup data (sql.js mutated the input buffer); the true pre-cleanup copy is `ecm-player.sqlite.pre-cleanup-verified-backup`, taken from the app's `.bak` and compared row by row.
- `exportMasker` hides dateless `id_code_NAME` segments too.

## Spec Change Log

## Review Triage Log

| Finding (source) | Verdict | Route | Evidence |
|---|---|---|---|
| Dated match hides a dateless name in the same segment (blind, edge x2, gap) | medium | patch | Early return in maskConventional; reviewers ran it. |
| Dateless NAME swallows trailing text/suffix (blind, gap) | low | reject | Errs toward hiding; no end marker exists without a date, a fix adds suffix rules. |
| Dateless rule rewrites prose such as `4_2_chamber view` (blind, edge) | low | reject | Needs digits_digits_text in free text; narrowing adds rules and risks showing names. |
| Container such as `2026_12_December` taken as a patient (blind, edge) | low | reject | Real, but the data folder groups by DD-MM-YYYY (hyphens); a fix adds a guard. |
| Bad date or copy suffix becomes part of the name (blind, edge) | low | reject | Needs hand-copied or mistyped folders; the spec defines the dateless shape. |
| Root that is a day folder loses its date (blind, edge) | low | patch | Search starts with enclosingDate null. |
| Rescan can erase a stored date (blind, edge) | medium | patch | Upsert sets date = excluded.date and visitDate can return null. |
| Unreadable patient folder still upserted; ENOENT on it ignored (blind) | low | reject | Same as before this change; a fix adds branches. |
| Browse import leaves dateless visits undated (blind, edge, gap) | low | patch | visitForFolder stores parsed.date only. |
| Empty "Unassigned imports" can remain after rescan (blind) | low | reject | Intent forbids automatic deletion; the library copy had none. |
| Deeper search picks up backup copies (blind) | false | reject | Finding patient folders at any shallow depth is the stated intent. |
| Recycle bin folders imported (edge) | false | reject | Deleted folders are renamed $R..., which does not parse, and anything below sits past depth 3. |
| Media in containers or other patient subfolders unreported (blind) | low | reject | Not read before either; reporting adds logic. |
| Skipped entry for images is absolute, others relative (blind) | low | patch | Direct correction. |
| Depth cut-off not distinguished in skipped (blind) | low | reject | Adds branching to a list the UI does not show. |
| Extension list duplicates mediaTypes (blind, gap) | low | reject | All current extensions are listed; unlisted ones are over-hidden only. |
| No tests of row adoption / second rescan (blind) | low | reject | scanLibrary is Electron-bound; checked by running it twice on a library copy. |
| Browse import parser pairing untested (gap) | low | patch | Pre-verified; covered with the date patch. |
| Scan write of derived date untested (gap) | low | reject | Needs extracting the scan write; checked on the library copy. |
| ENOENT vs other error branch untested (gap) | low | reject | Needs extraction for a minor report. |
| previewFolder patient count untested (gap) | low | reject | Needs extraction; one-line parser swap. |
| Skipped list is never shown by the renderer (gap) | low | defer | Pre-existing: store.ts ignores the scan result. |
| Stale comments (blind, gap) | low | patch | Direct correction. |
| User guide not updated (blind) | low | reject | Not a direct correction; behaviour matches the spec. |
| One-off cleanup still open (blind) | medium | open task | Needs the app closed; not a code defect. |

## Design Notes

A folder is a patient folder if its name parses; anything else is a container. That covers the old flat layout and date grouping without hard-coding either.

## Verification

**Commands:**
- `npm test` -- expected: all pass
- `npm run typecheck` -- expected: clean

**Manual checks:**
- Run the new scan against a copy of the library database and the data folder: 4 real patients, 161 recordings linked, no new duplicate rows.
