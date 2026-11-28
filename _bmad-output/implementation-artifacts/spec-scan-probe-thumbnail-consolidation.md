---
title: 'Consolidate scan.ts probe+thumbnail onto the shared helper'
type: 'refactor'
created: '2026-11-28'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `src/main/scan.ts`'s `scanLibrary` has its own inline probe+thumbnail block instead of using the shared `probeAndThumbnail()` helper in `src/main/recordings.ts` (already used by `ensureRecordingForFile`, `insertRecordingForAssessment`, and `import.ts`'s `importRecordingFile`). It has drifted from those: a thumbnail failure on a video file is caught by the same `try` as the probe call and gets misreported as `"probe failed"` in the scan's skipped list even though probing itself succeeded.

**Approach:** Replace `scan.ts`'s inline `probe`/`thumbnail` calls in the per-file loop with a call to `probeAndThumbnail(filePath, kind)` from `./recordings`, matching the pattern `import.ts` already uses. Drop the now-unused `probe`/`thumbnail` import from `./ffmpeg`.

</frozen-after-approval>

## Implementation Notes

- `src/main/scan.ts`: replaced the inline `probe`/`thumbnail` block in `scanLibrary`'s per-file loop with a single call to `probeAndThumbnail(filePath, kind)`; dropped the now-unused `probe`/`thumbnail` import from `./ffmpeg` in favor of importing `probeAndThumbnail` from `./recordings`.
- Behavior change (intentional, per Problem statement): a video file whose probe succeeds but whose thumbnail generation fails is no longer pushed to `skipped` as `"(probe failed: ...)"` — `probeAndThumbnail` swallows thumbnail failures internally for both kinds, so the `catch` in `scan.ts` now only ever fires on an actual probe failure. Documented with a comment at the call site.
- `src/main/recordings.ts`: updated `probeAndThumbnail`'s JSDoc to list `scan.ts`'s `scanLibrary` as a 4th call site (it enumerated only the original 3).
- Typecheck: `npx tsc --noEmit -p tsconfig.node.json` passes clean.

## Review Triage Log

- Skip-list semantics change undocumented — real, caused by this change. **patch**: added Implementation Notes entry above and an explanatory comment in `scan.ts`.
- `probeAndThumbnail` JSDoc didn't list `scan.ts` as a call site — real, stale enumeration. **patch**: comment updated in `recordings.ts`.
- `tsconfig.*.tsbuildinfo` tracked and showing modified — real but pre-existing (dirty before this spec's work began) and already tracked as its own deferred-work entry (`spec-siderail-nav-aria-current.md`'s `.gitignore` finding). Not re-added.
- `scan.ts`'s catch relies on `probeAndThumbnail` only ever throwing from `probe()`, never from `thumbnail()` — real but pre-existing: the same implicit contract is already relied on by the 3 existing call sites (`ensureRecordingForFile`, `insertRecordingForAssessment`, `import.ts`'s `importRecordingFile`). Not new risk introduced by this change; fixing it would mean restructuring the shared helper's typed contract, not a simple correction. Rejected (low).
- No test coverage for `scanLibrary` — consistent with this project's pre-existing, previously-accepted convention of no test framework anywhere in its history. Not actioned.

