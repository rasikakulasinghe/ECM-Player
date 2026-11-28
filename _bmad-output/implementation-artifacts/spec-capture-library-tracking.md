---
title: 'Captures become tracked library recordings'
type: 'feature'
created: '2026-11-28'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
context: []
baseline_commit: '731e6e41a0f11db5dbec6c89a7ed0d58e5b55856'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `saveCapture`, `saveAnnotatedFrame`, and `saveCompareFrame` (`src/main/ipc/library.ts`) only `writeFile` a PNG to disk — none inserts a `recordings` row, so a capture can never appear in the file list, carry the guide's gold CAPTURE badge, or be found/tagged/bookmarked. Worse, `src/main/scan.ts`'s `CAPTURE_FILE_PATTERN` explicitly skips any `_f<frame>[...].png` file forever, so a rescan can't recover one either. This is architecturally mandated by AD-8 in `ARCHITECTURE-SPINE.md` (status final): "a capture is a `recordings` row at save time, not after the next scan."

**Approach:** Add a nullable `source TEXT` column to `recordings` (NULL = imported/normal, `'capture'` = a saved frame) via the existing `migrate()` ADD-COLUMN pattern in `db.ts`. Add `insertCaptureRecording(assessmentId, studyType, filePath, fileName)` to `recordings.ts`, mirroring `insertRecordingForAssessment`'s probe+thumbnail+`ON CONFLICT(file_path)` upsert shape but fixed to `kind='image'`, `source='capture'`, and inheriting the source recording's `studyType` (needed so a capture of an echo video still matches the Echo filter in the file list, the same way a normal echo still does). Call it from all three `library.ts` handlers, right after their existing `writeFile`, passing the source recording's own `assessmentId`/`studyType` (which may be null for a linked-folder file with no assessment — pass null through, don't error). Delete `scan.ts`'s `CAPTURE_FILE_PATTERN` skip branch entirely: the pre-existing `ON CONFLICT(file_path)` upsert already makes rescanning an already-tracked capture a true no-op (same row, metadata refresh only, never a duplicate), and a scan that finds a *legacy* capture file with no DB row yet now correctly library-tracks it as a plain image — a strict improvement over today's permanent, unrecoverable skip. Add a `CAPTURE` badge to `badge.ts`, checked first (before `studyType`/`kind`, since a capture's own identity is the more useful single-slot fact for that file-list row), reusing the existing `--badge-img` gold color token — the guide calls both IMG and CAPTURE "gold," so no new CSS variable is needed.

## Boundaries & Constraints

**Always:** Additive-only migration (nullable `ALTER TABLE ... ADD COLUMN`, no rebuild, no backfill) through `db.ts`'s existing pattern; update `RECORDINGS_COLUMNS` so a future `rebuildTable('recordings', ...)` doesn't drop the new column. Keep captures at `kind='image'`, written to the same on-disk location as today (`dirname(recording.filePath)`) — this spec only adds the DB-tracking side, not where files land.

**Never:** Do not change `saveCapture`/`saveAnnotatedFrame`/`saveCompareFrame`'s IPC return shape (`{ path: string }`) — the new recording's id isn't consumed by any renderer code yet (Undo, which would need it, is deferred). Do not add a capture-save flash effect, a green Undo toast, or playlist auto-insert (all deferred — see `deferred-work.md`). Do not touch the "always save captures to the patient's images folder" setting, any CD/read-only-destination fallback, or a CONVERTED badge for Converter output (separate, already-deferred concerns).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Capture a frame from a video with an assessment | Press C on an ECHO video | A `recordings` row is inserted: `kind='image'`, `source='capture'`, `study_type='ECHO'`, same `assessment_id` as the source; file list shows it with the gold CAPTURE badge | N/A |
| Capture from a linked-folder file (no assessment) | Press C on a recording with `assessmentId === null` | Capture row inserted with `assessment_id = NULL`, `study_type = NULL` — no error | N/A |
| Rescan after a capture is already tracked | `library:scan` runs again over the same folder | `ON CONFLICT(file_path)` upsert refreshes metadata on the same row; no duplicate `recordings` row is ever created | N/A |
| Rescan discovers a legacy/imported capture file with no DB row | A `_f12.png`-style file exists on disk with no matching `recordings` row | It is now imported as a normal `kind='image'`, `source=NULL` recording (no CAPTURE badge, since its origin can't be known retroactively) — previously it was skipped forever | N/A |
| Save an annotated frame or a compare frame | Ctrl+S, or Compare's C/Shift+C | Each gets its own independent capture row at its own unique output path (already enforced by `uniqueOutputPath`) — no collision between the three capture kinds | N/A |

</frozen-after-approval>

## Code Map

- `src/main/db.ts` -- `RECORDINGS_COLUMNS` (the column list used by `rebuildTable`): add `source TEXT` (nullable, no CHECK constraint). `migrate()`: add an `ALTER TABLE recordings ADD COLUMN source TEXT;` step following the existing `PRAGMA table_info` → check-if-column-exists → `ALTER TABLE ... ADD COLUMN` pattern already used for `playlist_items.added_at` — placed *before* any `rebuildTable('recordings', ...)` call in the same function, per the existing ordering comment.
- `src/main/recordings.ts` -- `RecordingRow` interface: add `source: string | null`. `toRecording()`: map it to `Recording.source`. New function `insertCaptureRecording(assessmentId: number | null, studyType: StudyType | null, filePath: string, fileName: string): Promise<Recording>` -- same shape as `insertRecordingForAssessment` (calls `probeAndThumbnail(filePath, 'image')`, same `INSERT ... ON CONFLICT(file_path) DO UPDATE SET assessment_id = excluded.assessment_id` upsert), but the INSERT also sets `kind = 'image'`, `source = 'capture'`, `study_type = ?` (bound to the `studyType` param), `captured_at = ?` (bound to `new Date().toISOString()`, matching the ISO-TEXT dates convention).
- `src/shared/types.ts` -- `Recording` interface: add `source: string | null`.
- `src/main/ipc/library.ts` -- in `saveCapture`, `saveAnnotatedFrame`, and `saveCompareFrame` (each already looks up the source `recording` via `getRecordingById` and already has `outPath` after `writeFile`): after the `writeFile` succeeds, call `await insertCaptureRecording(recording.assessmentId, recording.studyType, outPath, basename(outPath))` and keep it awaited inside the existing `try` so a DB failure still hits the existing `catch`/`finally releaseOutputPath` — but do not change the handlers' return value (`{ path: outPath }` stays as-is; the returned `Recording` from `insertCaptureRecording` is intentionally unused for now, see Boundaries).
- `src/main/scan.ts` -- delete the `CAPTURE_FILE_PATTERN` skip branch (`if (ext.toLowerCase() === '.png' && CAPTURE_FILE_PATTERN.test(stem)) { skipped.push(...); continue }`) and the now-dead `CAPTURE_FILE_PATTERN` constant/comment above it. Grep the file (and `library.ts`) first to confirm neither is referenced anywhere else before deleting — if either is, keep the constant and only remove the skip branch.
- `src/renderer/src/lib/badge.ts` -- `badgeFor()`: add `if (recording.source === 'capture') return { label: 'CAPTURE', color: 'var(--badge-img)' }` as the *first* check, before the existing `studyType`/`kind` checks. `Pick<Recording, 'studyType' | 'kind'>` in its signature becomes `Pick<Recording, 'studyType' | 'kind' | 'source'>`.

## Tasks & Acceptance

**Execution:**
- [x] `src/main/db.ts` -- additive `source` column via the existing migrate()/RECORDINGS_COLUMNS pattern -- the schema foundation everything else needs.
- [x] `src/main/recordings.ts` -- `RecordingRow`/`toRecording` updated; new `insertCaptureRecording()` -- the one reusable insert path for all three capture handlers.
- [x] `src/shared/types.ts` -- `Recording.source` field -- keeps the shared contract in sync.
- [x] `src/main/ipc/library.ts` -- wire `insertCaptureRecording()` into `saveCapture`/`saveAnnotatedFrame`/`saveCompareFrame` -- makes captures actually library-tracked.
- [x] `src/main/scan.ts` -- remove the `CAPTURE_FILE_PATTERN` skip branch (after confirming no other usage) -- satisfies AD-8's "no-op, not a duplicate or a skip" requirement.
- [x] `src/renderer/src/lib/badge.ts` -- `CAPTURE` badge, checked first -- the one user-visible change in this spec.

**Acceptance Criteria:**
- Given a video with an assessment, when a frame capture/annotated-frame/compare-frame is saved, then a `recordings` row exists at that output path with `kind='image'`, `source='capture'`, and the source's `assessment_id`/`study_type`.
- Given a recording with `assessmentId === null`, when a capture is saved from it, then the capture insert succeeds with `assessment_id = NULL` and no thrown error.
- Given an already-tracked capture file, when `library:scan` runs again, then no second `recordings` row is created for that path.
- Given the file list showing a capture, when rendered, then its badge reads "CAPTURE" in the same gold used for "IMG," not "ECHO"/"CATH"/"IMG"/"VIDEO".

## Implementation Notes

- Implemented as specified, no deviations. `RECORDINGS_COLUMNS` places the new `source TEXT` column last, matching where `ALTER TABLE ... ADD COLUMN` appends it, so the pre-existing `rebuildTable('recordings', ...)` path (triggered when an older schema's `assessment_id` is still `NOT NULL`) copies rows correctly via `INSERT INTO ... SELECT *` regardless of which migration step ran first.
- Verified via `npm run typecheck` (no errors) and `npm run build` (electron-vite build succeeded for main/preload/renderer). No automated test suite exists in this repo to extend; manual in-app verification (capture a frame, confirm it appears in the file list with the gold CAPTURE badge without a rescan) was not performed in this environment.

**Review-pass fixes (round 2):** `scan.ts`'s `upsertRecording` now does `captured_at = COALESCE(excluded.captured_at, recordings.captured_at)` instead of unconditionally overwriting it — a rescan was silently wiping every capture's save timestamp to NULL, since a capture filename's stem never matches `NAME_PATTERN`. Each of the three `library.ts` handlers now wraps `insertCaptureRecording(...)` in its own `try/catch` (matching `converter.ts`'s existing "library-link failure shouldn't fail the primary action" precedent) so a DB error there no longer fails the whole capture save. `recordings.source` gained a `CHECK (source IN ('capture') OR source IS NULL)` constraint matching `kind`'s existing convention, and is now typed as the literal union `'capture' | null` instead of bare `string`. `insertCaptureRecording`'s docstring no longer claims to handle the rescan path (it doesn't — that's `scan.ts`'s separate `upsertRecording`, now fixed above).

**Correction to this spec's own Approach text (frozen, not edited in place):** the Approach's claim that the pre-existing `ON CONFLICT(file_path)` upsert "already makes rescanning an already-tracked capture a true no-op" was imprecise — it's true for every column *except* `captured_at`, which the separate `scan.ts` upsert (not `insertCaptureRecording`) was unconditionally overwriting with a failed-parse `NULL` until the fix above. The underlying requirement (no duplication, no silent data loss) is unchanged and is now actually satisfied.

## Spec Change Log

## Review Triage Log

- **A rescan silently wipes a capture's `captured_at` to NULL** (raised independently by Verification Gap, Blind Hunter, and Edge Case Hunter) — `high`, real. Verified directly: `scan.ts`'s own `upsertRecording` statement (untouched by this diff, separate from the new `insertCaptureRecording`) runs `ON CONFLICT(file_path) DO UPDATE SET captured_at = excluded.captured_at`; a capture filename's stem (`..._f12`, `..._f12_annotated`) never matches `NAME_PATTERN`, so `parseName` yields `null`, and that `null` unconditionally overwrites the real save timestamp on every subsequent rescan. Happens on ordinary, expected use (any "Rescan folders" click), not an edge case. **Route: patch** — `COALESCE(excluded.captured_at, recordings.captured_at)` so a parse failure never clobbers an existing value; trivial, no new public surface.
- **`insertCaptureRecording`'s docstring, and this spec's own frozen Approach text, both claim the rescan path is "a true no-op" through the upsert — inaccurate once traced**: the rescan path actually runs through `scan.ts`'s separate `upsertRecording`, never `insertCaptureRecording`, which is exactly what let the bug above ship unnoticed (Blind Hunter + Edge Case Hunter, 2 angles on the same root cause) — `low`, real prose inaccuracy, no change to the underlying goal/requirement. **Route: patch** — correct the docstring; the frozen Approach's imprecise claim is corrected in Implementation Notes below rather than edited in place, since the actual requirement (no duplication, no silent data loss) is unchanged and satisfied by the code fix above.
- **Wasted re-probe/re-thumbnail of every capture on every rescan** (Blind Hunter) — `low`, real but already mitigated: images only thumbnail (no ffprobe), and the thumbnail cache is keyed by a path hash (confirmed by Verification Gap), so this is a cache lookup, not real repeated ffmpeg work. **Reject** — unlikely to be hit as a real performance problem, and the correct fix (an explicit "already tracked by path, skip entirely" short-circuit in `scanLibrary`'s hot loop) is more than a direct correction.
- **Badge checks `source === 'capture'` before `studyType`, so a capture from an ECHO/CATH video loses its teal/purple color** (Blind Hunter) — real outcome, but **reject**: this spec's frozen Approach explicitly chose this ordering ("checked first... since a capture's own identity is the more useful single-slot fact"). Reopening it means re-litigating an already-decided, reasoned design choice, not fixing a defect.
- **`recordings.source` has no `CHECK` constraint, unlike the sibling `kind` column in the same table** (Blind Hunter) — `low`, real, trivial to add (SQLite supports a self-contained `CHECK` on an `ALTER TABLE ADD COLUMN`). **Route: patch.**
- **`source` is typed as bare `string | null` instead of a literal union, unlike `RecordingKind`/`StudyType` in the same files** (Blind Hunter) — `low`, real, trivial (`'capture' | null`). **Route: patch.**
- **A DB failure in `insertCaptureRecording` (after `writeFile` already succeeded) propagates unhandled — no `catch`, just `try/finally` — leaving an orphaned, untracked PNG and reporting the whole save as failed even though the file exists** (Blind Hunter + Edge Case Hunter, same root cause) — `medium`, real, and verified against a better existing precedent: `converter.ts:196-203` wraps its own `insertRecordingForAssessment` call in a local `try/catch` and, on failure, does *not* fail the whole job — it keeps the converted file and just notes the library-link failure (`"Converted, but could not be linked into the library: ..."`). The capture handlers should do the same. **Route: patch** — wrap each `insertCaptureRecording` call in its own `try/catch`; on failure, still `return { path: outPath }` (the capture itself did save), matching the Converter's established "the primary action succeeded; a library-link failure is secondary" convention.
- **Removing the capture skip also removed its `skipped.push(...)` entry, so already-tracked captures are now counted in `ScanResult.recordings` on every rescan** (Blind Hunter) — **false**: `recordingCount++` (`scan.ts:162`) already increments for every processed file on every rescan regardless of whether it was a new insert or an existing upsert-conflict — confirmed by reading the counter, which has never distinguished new-vs-existing for any file type. Captures now simply follow the same pre-existing, unchanged counting convention as every other recording; this isn't a new inflation this diff introduces.

## Verification

**Commands:**
- `npm run typecheck` -- expected: no errors.
- `npm run build` -- expected: electron-vite build succeeds.

**Manual checks (if no CLI):**
- Open the running app, capture a frame (C), and confirm it appears in the file list with the gold CAPTURE badge without a manual rescan.
