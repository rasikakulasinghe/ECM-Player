---
title: 'Export: Contents tick boxes and Your data switches'
type: 'feature'
created: '2026-11-30'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §14 step 3: "**2 · Contents:** every group, linked folder and file of the ticked playlists has a tick box. Untick anything you want to leave out; unticking a group or folder unticks everything inside it." Step 4, "**3 · Your data**", is switches per data type. Export today has a fixed, non-interactive "Included" list.

**Approach:**
- **Pruning:** a pure, tested `src/shared/exportContents.ts` `pruneExcluded(items, excluded)` drops unticked items and everything inside unticked groups/folders.
- **Request:** `ExportRequest` gains `excludedItemIds`, `includeNotes` and `includeBookmarks` (default on). `runExport` prunes every playlist tree before counting and copying, refuses an export with nothing left, and leaves out notes or bookmarks when switched off.
- **Modal:** "2 · Contents" shows a tick-box tree per ticked playlist (insides of an unticked group/folder shown greyed and unticked; names masked) with the file count updating. "3 · Your data" has Video notes and Bookmarks switches, and says annotations, tags and view settings aren't exported yet.

Per-playlist self-contained copies and exporting annotations, tags and view settings stay on the ledger. They change the package format that Import reads.

</frozen-after-approval>

## Implementation Notes
- `src/shared/exportContents.ts` `pruneExcluded` (tested incl. deep nesting). `ExportRequest` + `excludedItemIds` / `includeNotes` / `includeBookmarks`; `runExport` prunes before counting/copying, refuses an export with no real file left (same rule as the dialog), queries notes/bookmarks only when included, records `includesNotes` / `includesBookmarks` in `export.json`, and writes "not included" in `summary.txt`. Preflight (and the main-process 3+-patient rule) count patients from the pruned trees.
- Modal: "2 · Contents" tree per ticked playlist (masked names; insides of an unticked group/folder greyed; per-playlist load errors shown; no duplicate fetches); file count = distinct existing files still ticked; free space scaled by the share left. "3 · Your data": Video notes / Bookmarks switches, the always-included "files and patient records" line, and the not-yet-exported note.
- Ledger: §14 entry narrowed to the package-format work (annotations/tags/view settings, per-playlist copies).

## Review Triage Log

- BH1 free-space check ignores unticked items -- medium, patched (proportional).
- BH2 patient count / safety rule ignore unticked items -- medium, patched.
- BH3 main allows an export with no files -- low, patched.
- BH4 file count differs from the exporter's -- low, patched.
- BH5 duplicate tree fetches -- low, patched.
- BH6 failed tree load stuck on Loading… -- low, patched.
- BH7 "none" vs "left out" indistinguishable -- low, patched (manifest flags, summary).
- BH8 queries run for switched-off data -- low, patched.
- BH9 "patient records" disclosure dropped -- low, patched.
- BH10 indeterminate / tick-all / live refresh -- low, rejected.
- BH11 playlist headings unmasked -- low, patched.
- BH12 tests -- patched (deep nesting); runExport tests rejected (fs-bound).
