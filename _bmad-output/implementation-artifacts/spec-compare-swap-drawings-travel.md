---
title: 'Compare Swap carries each side''s unsaved drawings with its recording'
type: 'feature'
created: '2026-12-01'
status: 'done'
baseline_commit: '38b9062ca40a34dc42a47a47ff3d99c945f9afa7'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §7: "Swap: changes left and right … Each side keeps its own drawings." Today Swap first asks to discard the right side's unsaved drawings, then, if the left side has unsaved drawings, the Save / Discard / Cancel leave prompt appears too. Neither side's drawings move with its recording. That is up to two prompts in a row, and drawings are lost.

**Approach:** When the two sides hold different recordings, Swap takes a snapshot of each side's drawing layer before selecting. Each snapshot is filed under its own recording id. The side that receives that recording restores it instead of clearing. Swap therefore shows no prompts. When both sides hold the same recording, nothing moves: each side keeps its layer as it is, with no prompt.

## Boundaries & Constraints

**Always:** A snapshot holds the shapes, the undo and redo stacks, whether the saved annotation was already merged in ("seeded"), and the ids saved to a new file (right side only). A label being typed or edited is committed into the snapshot, with its history step, using the same rules as each side's `commitText`. A snapshot that was seeded must not be re-seeded on the receiving side, so saved shapes the user erased stay erased. Snapshots are consumed once. A new Swap replaces any snapshots left from an earlier one.

**Never:** Change the prompts for the other paths: closing compare, replacing the right side, leaving the Player tab, a normal recording switch, and closing the app all keep `guardRightDrawings` and the navigation guard. Do not carry a stroke or label drag in progress, or laser strokes. Do not persist snapshots anywhere. Make no main-process or IPC change.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Both sides drawn | L=A with 2 shapes, R=B with 1 shape, different ids | No prompt; left now shows B with its 1 shape, right shows A with its 2; Ctrl+Z on each side undoes that side's last step | N/A |
| Typed label | Right has a new label "LV" typed but not committed | After Swap the left shows the "LV" label as a shape; one Ctrl+Z removes it | N/A |
| Edited label emptied | Draft edits label X and its text is empty | X is gone in the snapshot; undo restores it | N/A |
| Seeded annotated picture | Left = annotated picture, one saved shape erased | After Swap the right side does not bring back the erased saved shape | N/A |
| Same recording both sides | L=R=A | No prompt, no snapshot; layers stay on their sides; existing seek plan unchanged | N/A |
| Nothing drawn | Both layers empty | Same as today, with no prompt | N/A |

</frozen-after-approval>

## Code Map

- `src/renderer/src/state/store.ts` -- `swapSides` (~l.323) wraps the work in `guardRightDrawings` (remove that for Swap). `selectRecording` (~l.446) checks `navigationGuard`; skip it while module-level `swapping` is true. `onSelected` runs synchronously inside `doSelect`, so both sides switch in the same tick.
- `src/renderer/src/components/Stage.tsx` -- left layer: `shapes`/`undoStack`/`redoStack`/`textEditor` (~l.165-170). Reset effect on `selectedRecording?.id` (~l.219-237) must restore a handed-off snapshot instead of clearing; when the snapshot was seeded, set `seededForRecordingRef` to the new id. Seed effect at ~l.245. Label commit rules are in `commitText` (~l.1210). It has no saved-to-new-file set, so a right→left `savedIds` is ignored and those shapes count as unsaved, as the left's own new-file saves already do.
- `src/renderer/src/lib/useSideDrawing.ts` -- right layer (used only by ComparePanel). The reset effect on `resetKey` must restore a snapshot instead, setting `seededKeyRef` and `savedIds`. Expose `snapshot()` built from `shapes`, `undoStack`, `redoStack`, `textDraft`, `savedIds`, and `seededKeyRef === resetKey`.
- `src/renderer/src/components/ComparePanel.tsx` -- registers the right side's snapshot getter (via a ref, so it is always current) and unregisters it on unmount.
- `src/renderer/src/lib/drawingEngine.ts` -- `HistoryAction` type; reuse it.
- `src/renderer/src/lib/compareRules.ts` -- `swapPlan`; do not change it.

## Tasks & Acceptance

**Execution:**
- [x] `src/renderer/src/lib/drawingHandoff.ts` -- new pure module. It holds the `DrawingSnapshot` type and `commitLabelDraft(snap, draft)`, which follows the add / replace / erase / no-op rules and clears redo when it pushes. It also has a handoff registry: `registerDrawingSide('left'|'right', getter|null)`, `snapshotSide(side)`, `setHandoff(entries)`, which replaces any old entries, and `takeHandoff(recordingId)`, which returns the entry once and removes it. -- one shared, testable home.
- [x] `src/renderer/src/lib/drawingHandoff.test.ts` -- cover the label rules (each matrix row), take-once, and replace-on-new-swap.
- [x] `src/renderer/src/state/store.ts` -- `swapSides`: drop the guard. When the ids differ, snapshot both sides and `setHandoff` them, the left snapshot under left.id and the right under right.id, then select. `selectRecording`: skip the navigation guard while `swapping`. Update the `swapCompare` docs.
- [x] `src/renderer/src/lib/useSideDrawing.ts` -- add `snapshot()` and restore on reset.
- [x] `src/renderer/src/components/ComparePanel.tsx` -- register/unregister the right getter.
- [x] `src/renderer/src/components/Stage.tsx` -- register/unregister the left getter (ref-backed) and restore in the reset effect.

**Acceptance Criteria:**
- Given compare is open with unsaved drawings on either or both sides, when the user presses ⇄ Swap or opens the right side's recording from the library, then no discard, save or leave prompt appears and each recording's drawings appear on its new side.
- Given a Swap just happened, when the user then replaces the right side or closes compare, then the usual discard prompt still guards the right side's carried drawings.
- `npm test` and `npm run typecheck` pass.

## Implementation Notes

- `drawingHandoff.ts` also has `captureSnapshot(side)`, shared by both sides' getters. It puts a label drag in progress back where it started, restores shapes that an eraser stroke in progress had removed, then commits the label draft. A cancelled draft is passed as null.
- Both reset effects now mark a still-open label draft as cancelled before unmounting it. Without that, its unmount blur could commit a label that is already in the snapshot into the new recording's layer. Stage already did this; `useSideDrawing` now does too.
- A Swap of the same recording calls `setHandoff([])`, so leftover snapshots are cleared there too.

## Spec Change Log

## Review Triage Log

| # | Source | Finding | Verdict | Evidence / route |
|---|--------|---------|---------|------------------|
| 1 | blind, edge | After a Swap and a Swap back, the right side has lost its saved-to-new-file ids, so a spurious discard prompt appears | medium | The left snapshot always sent `savedIds: []`. → patch: Stage keeps the handed ids and passes them back. |
| 2 | blind | On the left, shapes the right side already saved count as unsaved | false | The spec decided this on purpose; the left side already counts its own new-file saves this way. |
| 3 | verification-gap | The receiving side's seeded → no-re-seed rule is untested | medium | The rule existed only inside React effects. → patch: pure `restoreFromHandoff` + test, used by both effects. |
| 4 | verification-gap | The store's Swap wiring (no guards, ids passed to the handoff) is untested | medium | The store is React/Electron-bound; `swapHandoffEntries` covers the crossing rule only. → defer. |
| 5 | blind | Same-recording check done twice | low | Direct correction. → patch. |
| 6 | blind | Registry tests share module state | low | Adding a `beforeEach` is trivial. → patch. |
| 7 | blind | The `swapping` comment doesn't mention the guard bypass | low | → patch. |
| 8 | blind | Label-commit rules now exist in 3 places | low | Real duplication, but the fix is a refactor of both `commitText` functions; unlikely to bite. Rejected. |
| 9 | blind | Snapshot-building code is duplicated in Stage and useSideDrawing | low | Both are thin calls to the shared `captureSnapshot`. Rejected. |
| 10 | blind, edge, verification-gap | Unconsumed handoff entries can linger | maybe-false (low) | Both entries are taken in every traced path; replaced on the next Swap. Rejected. |
| 11 | blind, edge | Swap during an eraser stroke changes z-order | low | Needs Swap pressed while the mouse is held down on the canvas; effectively unreachable. Rejected. |
| 12 | blind | A pen stroke in progress is dropped | false | Out of scope by design (spec Never). |
| 13 | blind | Test locks the eraser order | low | Same as #11. Rejected. |
| 14 | blind | Spec untracked / guide wording | false | The spec is committed with the change; the guide §7 wording already says "each side keeps its own drawings". |
| 15 | edge | Two Swaps before a re-render file layers under the wrong ids | maybe-false (low) | React 18 flushes renders and passive effects between discrete clicks and keydowns. Rejected. |
| 16 | edge | Swap while the leave dialog is pending | false | The dialog is modal; Swap can't be clicked behind it. |
| 17 | edge | `then` runs while `swapping` is set and would bypass the guard | low | No `onSelected` caller navigates; the behaviour is unchanged from before. Rejected. |
| 18 | edge (claim) | Rapid swaps or an unregistered side mis-route drawings | maybe-false (low) | Same as #10 and #15. Rejected. |

## Verification

**Commands:**
- `npm test` -- expected: all pass, including drawingHandoff tests
- `npm run typecheck` -- expected: no errors
