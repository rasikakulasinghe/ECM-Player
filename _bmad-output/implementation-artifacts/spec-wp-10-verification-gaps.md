---
title: 'WP-10: Verification gaps (tests)'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

Close BUG-REVIEW WP-10: V-1, V-2, V-3, V-4, V-9, V-14, V-15, V-16, V-17, V-18 by extracting the logic into pure modules and testing it. Behaviour is meant to stay the same.

</frozen-after-approval>

## Implementation Notes

- V-1: `dbSchema.ts` (table SQL, `createTables`, `migrate(rawDb, db)`) moved out of `db.ts`; `dbSchema.test.ts` upgrades a seeded Phase-1 library (NOT NULL `assessment_id`, no `source`) and checks rows, foreign keys, the `converted` source and cascades.
- V-2: `annotationConflict.planAnnotatedSave` decides the branch of `library:saveAnnotatedFrame` (used by the handler).
- V-3: `annotationThumb.refreshThumbnailWith`: stale file deleted first, `thumb_path` never NULL.
- V-4: `annotationDiff.mergeSavedShapes` (used by Stage's seed effect).
- V-9: `importShape.mediaKeysToImport`, `matchImportedPatient`, `isValidShapesJson` (used by `runImport`).
- V-14: `exportNaming.createPatientLabeler` (used by `runExport`). V-15: `exportMarks.ts` (`exportVideoNotes`, `exportFileMarks`, `exportPatientMarks`) tested on sql.js.
- V-16: `converterFinish.finishConversion` fixes the order stop-check, rename, mark done, link (used by `convertJob`). V-17: `ffmpegExec.convertArgs` (used by `convert`).
- V-18: `lib/staleLoads.ts` (`playbackAnswerPatch`, `mayClearPlaybackLoading`, `videoNotesAfterLoad`) used by the store's `loadPlayback`/`loadVideoNotes`.
- Review: Blind Hunter skipped; all behaviour-preserving extractions covered by the new tests and the existing suite.
