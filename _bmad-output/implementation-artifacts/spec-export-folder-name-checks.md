---
title: 'Export: folder name, no overwrite, summary.txt, safety and free-space checks'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §14 asks for the following, none of which Export has:
- an editable **Folder name**;
- "(2)" added when a folder with that name exists, so nothing is overwritten (today `export.ts` reuses/merges into an existing folder);
- a readable **summary.txt**;
- the numbers along the bottom including **free space**;
- a grey Export button that says *why*: "Nothing ticked", "Not enough free space", "Windows does not allow that folder name";
- a required "drive is kept safe" confirmation for **three or more named patients**, unless Hide patient names is on.

**Approach:**
- **Shared helper:** a pure, tested `src/shared/exportName.ts` with `folderNameProblem` (Windows rules), `suggestedFolderName` and `uniqueFolderName`.
- **Request:** `ExportRequest` gains `folderName`. `runExport` validates it, picks a unique folder, and writes `summary.txt`: date, counts, patients (marked when names are hidden) and each playlist's tree.
- **Preflight:** a new `export:preflight` returns free space (`statfsSync`) and the distinct patient count for the ticked playlists.
- **Modal:** shows the Folder name box (it follows the ticked playlists until edited), the free-space figure, the safety checkbox when needed, and one `blockedReason` line beside the disabled Export button.

The guide's per-playlist self-contained copies, Contents/Your-data choices and the Import-side options are separate changes. The per-playlist layout changes the package format that Import reads patients from, so it ships with the Import work.

</frozen-after-approval>

## Implementation Notes
- `src/shared/exportName.ts` (tested): `folderNameProblem`, `suggestedFolderName` (local date, control chars stripped), `uniqueFolderName`, `localDate`.
- Main: `exportPreflight` (free space via `statfsSync`, distinct patients; input shape checked) + `export:preflight` IPC/preload; `runExport` validates the folder name, creates the folder non-recursively with an EEXIST retry onto the next "(n)" (race-free no-overwrite), enforces the 3+-named-patients confirmation (`confirmedSafe`), and writes `summary.txt` (local time; with names hidden, file/folder/group names are replaced by "Video N (Patient 01)" etc.).
- Modal: Folder name box (follows the ticked playlists until edited; clearing it restores the suggestion; error tied via `aria-describedby`), free-space figure, safety checkbox (reset when the choice changes), and one reason line beside a disabled Export ("Checking the destination…" until a fresh preflight arrives; "Not enough free space (needs about X, Y free)").
- Ledger: §14-15 entry narrowed to Contents/Your-data, per-playlist copies, and the Import-side options.

## Review Triage Log

- BH1 safety skipped while preflight loading; main doesn't enforce -- high, patched.
- BH2 stale preflight after changes / swallowed errors -- medium, patched.
- BH3 safety confirmation never reset -- medium, patched.
- BH4 UTC dates -- low, patched (local).
- BH5 summary.txt leaks names when hidden -- high, patched.
- BH6 existsSync→mkdir race -- low, patched.
- BH7 full path length -- low, rejected.
- BH8 suggestion can fail its own validation -- low, patched.
- BH9 doc comment on the wrong function -- low, patched.
- BH10 free-space message unhelpful / magic margin -- low, patched.
- BH11 error not tied to input -- low, patched.
- BH12 no way back to the suggestion -- low, patched.
- BH13 tests -- patched for the helper (local date, control chars); main/UI tests rejected (fs/IPC-bound).
- BH14 preflight input not validated -- low, patched.
