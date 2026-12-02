---
title: 'Imported-packages setting: safe parse in relink and mark-missing'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

`relinkImportedPackage` and `markImportedPackagesMissing` in `src/main/import.ts` read the `imported_packages` setting with a bare `JSON.parse`, so a corrupt or non-array value throws. Use `parseImportedPackages` (tolerant, returns `[]`) in both. Source: deferred-work ledger, spec-reimport-duplicates-hotspot.

</frozen-after-approval>

## Implementation Notes

- Both functions now call `parseImportedPackages(getSetting('imported_packages'))`; `markImportedPackagesMissing` returns early on an empty list (no write).
- Review: Blind Hunter skipped (two-line change reusing a tested helper).
