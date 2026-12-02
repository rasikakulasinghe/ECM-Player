---
title: 'WP-5: Import'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

Fix BUG-REVIEW WP-5: A-12/E-26, A-13/E-27, E-29, E-66, E-67, E-68, E-69, A-15. Also closes the ledger entries on re-import with keep-separate and `relink`/`markMissing` parsing.

</frozen-after-approval>

## Implementation Notes

- `importIds.ts` (tested): `localPatientIdFor` namespaces hidden-name ids as `<exportId[0..8]>-P01`; `assessmentFolderNames` gives same-named patients separate folders. `detectConflicts` and `runImport` compare by local id.
- Re-import: an assessment already at the package's folder keeps its earlier patient (merged, kept separate or new), so keep-separate no longer makes another `-N` patient and a shared folder is never moved between patients.
- E-29: `linked_folder` items are imported as a group of their children (`mergeExportedItems`; test updated).
- E-66 was fixed in `aa57227`.
- E-67: `readJsonList`/`readAnnotations` go through `packageFile`; a link leaving the package refuses it.
- E-68: `importedPackages` removed from `AppSettingsUpdate` and `SETTABLE_KEYS`; relink stays on `import:relink`.
- E-69: choosing another package folder clears the old verification and conflicts.
- A-15: streamed `sha1Stream` for import verify, annotation-base check and export checksums (`verifyImportPackage` is now async; also fixes empty checksums for files over 2 GB).
- Old local patients (already imported) keep their ids; only new imports are namespaced.
- Review: Blind Hunter skipped; verified by typecheck and tests.
