---
title: 'Compare: one side''s save can''t silently overwrite the other side''s drawings on the same picture'
type: 'bugfix'
created: '2026-12-01'
status: 'done'
baseline_commit: '6715d5ab0920c30ad2e5355eeb7599bbad28e7db'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** When the same annotated picture is open on both Compare sides, each side keeps the annotation it loaded. Ctrl+S on one side re-composites from the base with *its* shapes and overwrites the file in place, so drawings the other side saved meanwhile are silently lost (`library:saveAnnotatedFrame` overwrites unconditionally when `compositedFromBase` is true).

**Approach:** Optimistic version check: the renderer sends the `updatedAt` of the annotation it composited from, and main refuses an in-place overwrite when the stored row has moved on. After a successful in-place save, the other side showing the same picture adopts the new saved drawings if it has no unsaved changes of its own, so ordinary back-and-forth use never hits the refusal.

**Decision (2026-12-01, conflict UX):** a refused save opens a small dialog: "The other side saved this picture since you started drawing. Save your drawings as a new picture?" with **Save as new picture** / **Cancel**. Save as new picture writes this side's version as a separate `_annotated` copy composited on P's same pristine base, with its own base copy and annotation row (same path as a first annotation, but the base is copied from P's annotation base, not from P's burned-in file). After that, this side adopts P's latest saved drawings (its edits now live in the copy). Cancel keeps everything as is. When the refused save came from the leave-with-unsaved-drawings prompt, a successful copy counts as saved.

## Boundaries & Constraints

**Always:** Check in main, inside the in-place branch, before writing the file. A refused save writes nothing and changes no rows. The refusing side keeps its on-screen drawings. Each save result returns the annotation's new `updatedAt` so the saving side's token is current at once (no false conflict on a quick second Ctrl+S before the re-read lands). The conflict decision lives in a pure module with unit tests.

**Never:** No change to first-time annotation saves (they always write a new `_annotated` file, so they can't overwrite). No shape-level merge of two edit sets. No DB schema change (`annotations.updated_at` already exists). No new IPC channel.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Normal re-save | expected == stored `updatedAt` | overwrite, return new `annotationUpdatedAt` | N/A |
| Other side saved first | expected != stored | nothing written | conflict dialog (Decision above) |
| Annotation not loaded | `compositedFromBase` false, row exists | unchanged existing "still loading" refusal | existing message |
| Other side clean | same picture, no unsaved shapes on other side | other side's layer becomes the newly saved shapes, history cleared, token updated | N/A |
| Other side dirty | same picture, other side has unsaved shapes | other side keeps its layer and its old token | its next save is refused |
| Quick double save | second Ctrl+S before reload resolves | succeeds (token from save result) | N/A |

</frozen-after-approval>

## Code Map

- `src/main/ipc/library.ts:362-421` -- `library:saveAnnotatedFrame` in-place branch: add the version check after the `compositedFromBase` check; return `annotationUpdatedAt` from `updateAnnotationShapes`'s result.
- `src/main/annotations.ts` -- `updateAnnotationShapes` already returns the updated `Annotation` (with `updatedAt`). Reuse; don't change.
- `src/main/annotationBases.ts` -- example of a pure main-side module with tests; put `annotationSaveConflict` in a new sibling `src/main/annotationConflict.ts`.
- `src/shared/types.ts:456-464, 546-554` -- `SaveResult` (add `annotationUpdatedAt?: string`), `saveAnnotatedFrame` signature (add an options arg `{ expectedUpdatedAt: string | null; asNewCopy?: boolean }`).
- `src/preload/index.ts:86-102` -- pass the new argument through.
- `src/renderer/src/components/Stage.tsx:731-806` (`saveRightAnnotated`) and `:822-960` (`saveAnnotatedFrame`) -- send `annotation.updatedAt`; after an in-place success, update own token and tell the other side if it shows the same recording id.
- `src/renderer/src/components/Stage.tsx:187-305` -- left seeding (`seededForRecordingRef`, `setShapes`, undo/redo stacks, `unsavedShapes` + pending saved edits = the left's dirty state).
- `src/renderer/src/components/ComparePanel.tsx:111-145, 284-289` -- right annotation state, `unsavedCount`, `reloadAnnotation`; handle gains the token and an adopt method.
- `src/renderer/src/lib/useSideDrawing.ts:355-363` -- `seed` merges once per key; add a `replaceWithSaved(shapes)` (sets shapes, clears undo/redo, marks seeded).
- `src/renderer/src/state/store.ts:583` -- `loadAnnotation`; left token is `annotation.updatedAt` in the store.

## Tasks & Acceptance

**Execution:**
- [x] `src/main/annotationConflict.ts` + `.test.ts` -- pure `annotationSaveConflict(stored, compositedFromBase, expectedUpdatedAt)` → `'loading' | 'stale' | null`; test every matrix row it decides.
- [x] `src/shared/types.ts`, `src/preload/index.ts` -- new arg + `annotationUpdatedAt` in `SaveResult`.
- [x] `src/main/ipc/library.ts` -- use the helper; on `'stale'` throw a recognisable error (e.g. message prefix `ANNOTATION_STALE:`, or reuse `ipcError` conventions); support an `asNewCopy` option that takes the first-annotation path with P's annotation base as the base source; return `annotationUpdatedAt`.
- [x] `src/renderer/src/lib/useSideDrawing.ts` -- `replaceWithSaved`.
- [x] `src/renderer/src/components/ComparePanel.tsx` -- `reloadAnnotation(json, updatedAt)` keeps the token current; `adoptSaved(json, updatedAt)` replaces the layer only when `unsavedCount + pendingLabel === 0`.
- [x] `src/renderer/src/components/SaveConflictDialog.tsx` -- new dialog modelled on `LeaveDrawingsDialog.tsx` (`useModalDialog`, busy while saving, z-index above the leave prompt).
- [x] `src/renderer/src/components/Stage.tsx` -- send tokens; on a stale refusal open the dialog for that side (keep `onDone`), retry with `asNewCopy`, then adopt P's latest saved drawings on that side; own-token update from the save result; cross-side adopt in both directions; left adopt only when it has no unsaved drawings.

**Acceptance Criteria:**
- Given picture P annotated and open on both sides, when the left saves new drawings and then the right (untouched) adds a shape and saves, then P keeps both the left's and the right's drawings.
- Given both sides edited P without saving, when the left saves and then the right saves, then the right's save opens the conflict dialog; Save as new picture creates a new `_annotated` picture with the right's drawings, P keeps the left's drawings, and the right then shows P as saved.
- Given P only on the main stage, when the user saves twice quickly, then both saves succeed.

## Implementation Notes

## Spec Change Log

## Review Triage Log

| # | Finding (layer) | Verdict | Route / evidence |
|---|---|---|---|
| 1 | Right token advanced by `reloadAnnotation` re-read (BH, ECH) | medium | patch — `loadAnnotation` overwrites `annotation.updatedAt`; dirty right then overwrites the left's save silently. Separate right token like the left's. |
| 2 | Token rules / adopt decisions inline and untested (VG, BH) | medium | patch — AGENTS.md requires UI logic in a pure `lib/` module; extracted with tests. |
| 3 | `parseSaveAnnotatedOptions` and asNewCopy bypass untested (VG, BH) | medium | patch — moved into `annotationConflict.ts` with tests. |
| 4 | Copy uses suffix '' — same name as original in another folder (BH, ECH) | low | patch — trivial suffix change. |
| 5 | Force adopt on left leaves an open label editor whose blur re-commits it (ECH) | low | patch — one-line cancel, same as the recording-change effect. |
| 6 | Second Ctrl+S before first result sends old token → false conflict on a main-stage-only picture (ECH) | medium | patch — AC3; per-side in-flight flag. |
| 7 | Swap hands drawings over but the receiving side takes the current token (BH, VG) | medium | defer — only with the same picture on both sides and a pending conflict; needs the token carried in the drawing handoff snapshot. |
| 8 | After Cancel the side can never save in place again until the picture is reopened (BH) | medium | defer — a "discard mine / load saved" choice is a UX decision beyond the frozen dialog; Save as new picture and reopening still work. |
| 9 | Simultaneous saves of both sides get "already in progress" toast, not the dialog (BH, ECH) | low | reject — needs two Ctrl+S on different sides within one write; retry shows the dialog. |
| 10 | asNewCopy with a vanished annotation row falls to first-annotation path with burned-in base (BH, ECH) | low | reject — row disappears only via capture undo/relink mid-dialog; fix is an added guard. |
| 11 | Wall-clock `updated_at` as token (BH) | low | reject — saves of one file are serialized; same-ms collision not practical (Design Notes). |
| 12 | `shapes-not-recorded` leaves token unchanged (BH) | low | reject — DB write failure only, already warned to the user. |
| 13 | Dialog wording thin / failure keeps dialog open (BH) | low | reject — Cancel resolves the leave prompt; wording matches the decision. |
| 14 | No round-trip test of the main error message through `cleanIpcError` (BH) | low | reject — prefix is a shared constant used on both ends. |
| 15 | Right/left read in flight predating the other side's save → false conflict dialog (ECH) | low | reject — only right after opening; no data loss, the dialog offers a copy. |

## Design Notes

`updatedAt` is an ISO ms timestamp set on every shapes update; in-place saves of one file are already serialized by `reservedOutputPaths`, so two saves sharing a millisecond aren't a practical risk. If `updateAnnotationShapes` fails (`shapes-not-recorded`), the row's token doesn't move; that existing warning already tells the user.

## Verification

**Commands:**
- `npm test` -- expected: all pass, including `annotationConflict.test.ts`
- `npm run typecheck` -- expected: no errors

**Manual checks (if no CLI):**
- Open one annotated picture on both Compare sides and walk through the three acceptance criteria.
