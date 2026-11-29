---
title: 'Delete orphaned annotation base images'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Annotation base images in `<userData>/annotation-bases/` are never deleted. Removing a recording cascades away its `annotations` row (`ON DELETE CASCADE`) but leaves the base PNG, and `createAnnotation`'s upsert can replace a row's `base_path`, orphaning the old file. The folder only grows.

**Approach:** Add `sweepOrphanedAnnotationBases()` in `src/main/annotations.ts`. It deletes every `.png` in the bases directory that no `annotations.base_path` references, comparing resolved paths case-insensitively on Windows and skipping files it can't delete. Call it once at startup in `src/main/index.ts`, right after `initDb()` and before IPC handlers are registered, so it can't race a save that is writing a new base. A failure never blocks startup.

</frozen-after-approval>

## Implementation Notes
- `sweepOrphanedAnnotationBases()` in `src/main/annotations.ts`, called once in `src/main/index.ts` after `initDb()` and before IPC registration (wrapped so it never blocks startup). Logs the removed count locally (`console.info`).
- Safety rails (from review): matching by **file name** via the pure `findOrphanedBaseNames` (`src/main/annotationBases.ts`); **nothing deleted when no base is referenced** (empty/reset DB); only files older than **24 h**; plain files only (`withFileTypes`).
- `createAnnotation`'s upsert now unlinks the replaced row's previous base right away.
- Tests: `src/main/annotationBases.test.ts` (5 cases); a test caught a shell-escaping bug in the Windows-separator regex before commit. Suite: 7 files / 27 tests passing.
- Correction to the frozen Problem: no recording-delete path exists in `src/main`; real orphan sources are upsert replacement and partially failed saves.

## Review Triage Log

- BH1 empty/reset DB would wipe all bases -- high, patched (no-op when nothing referenced; 24h age floor).
- BH2 absolute-path matching deletes live bases if userData moves -- high, patched (match by file name).
- BH3 orphans not cleaned where created (upsert, failed saves) -- medium, patched for the upsert; failed-save leftovers are covered by the sweep.
- BH4 doc comment cites a non-existent delete path -- low, patched.
- BH5 no tests -- patched (pure matcher extracted and tested).
- BH6 silent results -- low, patched (local log line only, per AGENTS.md no-telemetry policy).
- BH7 rows whose base file is missing -- low, rejected (separate degrade-path concern; rare).
- BH8 case folding only on win32 -- resolved by name matching (case-insensitive everywhere).
- BH9 sync startup cost / directories named *.png -- low, patched for non-files; sync cost accepted (small flat dir).
- BH10 race guarantee depends on call order -- low, patched (24h mtime floor makes it order-independent).
