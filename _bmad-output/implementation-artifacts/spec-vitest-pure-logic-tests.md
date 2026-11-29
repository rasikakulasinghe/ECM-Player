---
title: 'Add Vitest and unit tests for pure logic'
type: 'chore'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The project has no test framework. Several deferred entries ask for regression coverage of logic that has already broken or been hand-patched: converter queue retention, playlist Undo/restore, drawing helpers, Stage keyboard shortcuts, and the annotations round trip.

**Approach:** Decision (user, 2026-11-29): add Vitest as a devDependency with an `npm test` script and unit-test the *pure* logic only. Electron- and DOM-bound tests stay out. Pin `vitest@2.1.x`, the line built for the project's Vite 5, and add a node-environment `vitest.config.ts` with the `@shared`/`@renderer` aliases. Extract the logic into testable modules without changing behaviour:
- `retainRecentFinishedJobs` → `src/main/converterRetention.ts`
- `restorePlaylistItems` → `src/renderer/src/state/restorePlaylist.ts`
- `countPendingSavedEdits` → `src/renderer/src/lib/annotationDiff.ts`

Test those three, plus `groupOfTool`, `cleanIpcError` and `onTablistKeyDown` (with a stubbed `document`). Entries that would need Electron or a rendered DOM are closed as out of scope under that decision: Stage keyboard/wheel shortcuts, the annotations IPC/DB round trip, and Stage's undo/redo and text-drag history.

</frozen-after-approval>

## Implementation Notes
- `vitest@^2.1.9` devDependency, `npm test` = `vitest run`, `vitest.config.ts` (node env, `@shared`/`@renderer` aliases; added to `tsconfig.node.json` so it typechecks). Tests: `src/**/*.test.ts` — 6 files, 22 tests, all passing; `npm run typecheck` clean.
- Extracted with no behaviour change: `retainRecentFinishedJobs` (`src/main/converterRetention.ts`, used by `trimFinishedJobs`), `restorePlaylistItems` (`state/restorePlaylist.ts`, imported by the store; restore now has an explicit unknown-kind branch), `countPendingSavedEdits` (`lib/annotationDiff.ts`, used by Stage).
- Covered: retention (error/queued/running never pruned, oldest finished dropped), restore (order, nesting, linked-folder children not walked, failure messages, playlist id pass-through, "Group" fallback, failed group skips children), pending-edit counting (incl. documented key-order assumption), `groupOfTool` (Record-typed so new tools must be added), `cleanIpcError`, `onTablistKeyDown` (auto/manual, wrap, Home/End, modifiers, empty/unknown).
- Closed as out of scope per the user's decision (need Electron or a rendered DOM): Stage keyboard/wheel shortcut tests, annotations IPC/DB round-trip tests, Stage undo/redo + text-drag history tests.

## Review Triage Log

- BH1 unused `ConverterJobStatus` import -- low, patched.
- BH2 stale/duplicated retention comments in converter.ts -- low, patched.
- BH3 restore catch-all branch misreports unknown kinds -- low, patched.
- BH4 restore tests under-asserted (messages, failing relink, null name, playlist id) -- low, patched.
- BH5 groupOfTool test not exhaustive by type -- low, patched (`Record<DrawTool, DrawGroupKey>`).
- BH6 JSON comparison is key-order dependent -- low, patched (documented + pinned by a test).
- BH7 vitest.config.ts not typechecked -- low, patched.
- BH8 no CI runs the suite -- rejected: the repo has no CI; `npm test` is available.
- BH9 manual-activation paths under-tested -- low, patched.
- BH10 other pure helpers (folderPath, fileUrl, badge…) untested -- low, rejected for now (not in any deferred entry).
- BH11 converter trim→prune→persist wiring untested -- rejected: Electron-bound (out of scope per decision).
