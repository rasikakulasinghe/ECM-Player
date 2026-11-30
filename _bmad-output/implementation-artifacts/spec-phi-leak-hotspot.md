---
title: 'Hide patient names / De-identify: stop name and ID leaks (BUG-REVIEW PHI hotspot)'
type: 'bugfix'
created: '2026-11-30'
status: 'done'
baseline_commit: '72b8bd54da76f63bae39c566caa317bf7fedca71'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** With "Hide patient names" (export, Settings) or "De-identify copies" (converter) on, real names and IDs still leak: exported media file names, playlist/group/folder names, the export folder suggestion and summary.txt (A-11, V-11, E-40); converter output file names (A-25); Compare chooser search matching masked patients by real name (E-51); and short surnames ("YU LI") left visible by the in-app mask (A-36).

**Approach:** Move the masking rule to `src/shared` so main can use it, make it hide the whole NAME group of conventional `id_code_NAME_date` names, and apply it (or neutral names) everywhere an export, converter copy or chooser search would otherwise carry a name or ID.

## Boundaries & Constraints

**Always:** Fail closed — when unsure whether text holds a name/ID under a hide/de-identify switch, hide it. Exports with names hidden never contain real patient IDs either (they use `P01`-style labels, as `patients.json` already does). Behaviour with the switches off is unchanged. Import of new and older packages keeps working (it keys media by `mediaPatients`/`mediaPath`, not by file names).

**Decision (2026-11-30, user):** exported playlist, group and linked-folder names keep their text with patient details masked inside them (option B), not neutral `Playlist N` names. Export masking uses the label "Patient" (never an ID), covers every library patient's name, any library patient ID as a whole token, and the `id_code_NAME` part of conventional `id_code_NAME_date` names.

**Never:** No change to how originals are stored or named in the library. No masking of free-text notes/bookmarks content (out of scope). No network calls.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Export media, hidden | `05996_26_BONAKA_20261031120551887.mp4`, patient label P01 | copied as `<recId>_P01_video.mp4`; playlist JSON item `name` the same neutral name | N/A |
| Export names, hidden | playlist "Bonaka review", group "Jane Doe", linked folder `05074_26_YUHAS SULAKSHANA_20260817`, playlist "Teaching cases" | "Patient review", "Patient", `Patient_20260817`, "Teaching cases" (also in playlist JSON, media folder names, summary.txt, suggested export folder name) | N/A |
| Export names, hidden, ID alone | group "05996 follow-up" (05996 a library patient ID) | "Patient follow-up" | N/A |
| Export, names shown | anything | identical to today | N/A |
| Converter, de-identify on | source `05996_26_BONAKA_…mp4` or DICOM label `JANE DOE — LV` | output stem `converted_<first 8 of job id>` (+ `_2`… collisions) | N/A |
| Chooser search, hidden | type "bonaka" | no match via name, file or folder; "patient #05996" matches | N/A |
| In-app mask, short name | patient "YU LI", file `05001_26_YU LI_20260101.mp4` | `05001_26_Patient #05001_20260101.mp4` | N/A |

</frozen-after-approval>

## Code Map

- `src/renderer/src/lib/patientMask.ts` (+ `.test.ts`) -- masking rule; move both to `src/shared/patientMask.ts`; importers: `state/store.ts`, `lib/usePatientMask.ts`, `ProjectorWindow.tsx`. Add conventional-name rule (pattern from `main/scan.ts` `NAME_PATTERN`, allowing a trailing suffix/extension): NAME group → `maskedPatientName(<leading id>)`.
- `src/main/export.ts:runExport` -- `labelFor` (P01 labels), `playlistFolders` from `slug(p.name)`, `copyRecording` dest name `${id}_${slug(fileName)}`, `serializeItems` item `name`, `playlistManifests` `name`, summary `Playlist: ${p.name}`, fallback `suggestedFolderName`.
- `src/renderer/src/components/Playlists/ExportModal.tsx:133` -- folder-name suggestion; must follow the hide switch (re-suggest when toggled unless edited).
- `src/main/converter.ts:256` -- `baseName` from `item.label`; `opts.deIdentify` available; job `id` is a UUID.
- `src/renderer/src/lib/compareChooser.ts:filterCandidates` -- search haystack; `CompareChooser.tsx:130` already has `mask` from `usePatientMask()`.

## Tasks & Acceptance

**Execution:**
- [x] `src/shared/patientMask.ts` (+ test) -- move module, add conventional-name rule; add an export-mode masker (label "Patient", also hides library patient IDs as whole tokens and the `id_code_NAME` prefix) -- main needs it; fixes A-36.
- [x] `src/main/export.ts` -- when `hidePatientNames`: neutral media file names and recording item names; playlist/group/linked-folder names, media playlist folders, `playlistManifests`, summary.txt and fallback folder name pass through the export masker (built from `SELECT id, name FROM patients`); naming in a pure tested helper -- A-11, V-11, E-40.
- [x] `src/renderer/src/components/Playlists/ExportModal.tsx` -- suggested folder name masked with the export masker while the switch is on (re-suggest on toggle unless edited); needs raw patients from the store -- E-40.
- [x] `src/main/converter.ts` -- de-identified neutral stem via a small exported pure function with a test -- A-25.
- [x] `src/renderer/src/lib/compareChooser.ts` (+ test), `CompareChooser.tsx` -- `filterCandidates` takes an optional `mask` applied to file name, patient name and folder name -- E-51.
- [x] `BUG-REVIEW.md` -- mark A-11, V-11, E-40, A-25, E-51, A-36 **FIXED (commit)**; remove the PHI ledger entry from `deferred-work.md`.

**Acceptance Criteria:**
- Given an export with names hidden, when its folder is searched for any exported patient's name or real ID, then nothing matches in file/folder names, JSON or summary.txt (notes text excepted).
- Given such a package, when imported, then all media, notes, bookmarks and annotations attach as before.

## Implementation Notes

## Spec Change Log

## Review Triage Log

| # | Source | Finding | Verdict | Evidence | Route |
|---|--------|---------|---------|----------|-------|
| 1 | verification-gap, blind | `runExport` naming wiring (item `name`, masked-name de-dup, summary labels) untested; spec asked for a pure tested helper | medium | No test reaches `runExport`; reverting any of those lines passes all tests | patch |
| 2 | edge-case | Export masker leaves short words of multi-word names ("YU follow-up" for patient YU LI) and 2-letter one-word names | medium | `namePatterns` only adds single words of 4+ letters (3+ for one-word names); `exportMasker` adds nothing else outside conventional names | patch |
| 3 | blind, edge-case | Chooser search still matches a real name through note text | low | `filterCandidates` hay uses raw `noteTextByRecordingId` | patch |
| 4 | blind, edge-case | Chooser now runs `maskText` 3x per candidate per keystroke, recompiling every patient's regexes each call | medium | `maskText` calls `compile(patients, …)` on every call; new call sites in `filterCandidates` | patch |
| 5 | blind, edge-case | Typed folder name masked by main without the dialog saying so | low | `ExportModal` validates/shows the raw typed name; `runExport` masks it; only the done screen shows the real path | patch |
| 6 | blind | A-11 marked FIXED but its "no warning that notes go out as written" part is not done | medium | `ExportModal.tsx` has no such warning | patch (marker) + defer (warning) |
| 7 | blind | Stale `src/renderer/src/lib/patientMask.ts` paths in BUG-REVIEW A-35/A-36/V-11; double blank line in `converter.ts` | low | Module moved to `src/shared`; blank lines at old `slug` spot | patch |
| 8 | blind, edge-case | `safeExtension` keeps a name-like suffix (`scan.BONAKA`) | false | Recordings only exist for `classify(ext)` media extensions (`scan.ts:127`, `diskImport.ts:63`); 'other' is skipped | reject |
| 9 | blind, edge-case, verification-gap | Short numeric library IDs ("2", "30") over-mask "Playlist 2" / the date | low | Real IDs are 5-digit (`05996`); nothing leaks; guard adds complexity | reject |
| 10 | edge-case | Masking growth pushes suggested name past 120 chars | low | Needs 6+ short-name replacements in an 80-char base; unlikely | reject |
| 11 | blind | De-identified copy sits in the patient's own visit folder | low | Intent covers output file names (A-25); destination is the original's folder | reject |
| 12 | blind | `CONVENTIONAL` over-matches non-patient `d_d_text_date` names; underscore NAME untested | false | Over-masking is the fail-closed rule; `.+?` with `_(?=\d{8})` lookahead handles `A_B` | reject |
| 13 | blind | Converter `slug` not Windows-reserved-name safe | low | Pre-existing code moved unchanged; `CON` stems unlikely | reject |
| 14 | verification-gap | `maskText` no longer returns early with no patients | false | Intended fail-closed, tested ("not in the list") | reject |
| 15 | edge-case | A-36 still leaks with 14-digit dates / non-conventional names | false | `scan.ts:11` only treats 8 or 17-digit dates as conventional; other names use the documented word rule | reject |
| 16 | blind | Bookkeeping: "FIXED (uncommitted)" marker, ticked tasks while in-progress, ledger entry removed early | low | Markers get the hash at commit; status flow is the workflow's | reject |

## Verification

**Commands:**
- `npm run typecheck` -- expected: no errors
- `npm test` -- expected: all pass, including new shared/patientMask, export-naming, converter-stem and compareChooser cases
