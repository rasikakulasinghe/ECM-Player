---
title: 'Test gaps: converter lifecycle, re-import paths, swap guard, projector recording'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

Close ledger test gaps by extracting pure logic: converter busy/settle rules, the re-import row upsert and previous-import lookup, the Swap-skips-navigation-guard rule, and the projector's "which recording to show" decision. Behaviour is meant to stay the same.

</frozen-after-approval>

## Implementation Notes

- `converterIdle.ts` (`isBusy`, `createSettleWaiters`) used by `hasActiveWork`/`settleAll`/`notifyIfSettled`.
- `importDedupe.ts`: `findPreviousImport`, `upsertImportedRecording` (moved out of `import.ts`), tested on sql.js.
- `compareRules.leaveGuardApplies` used by `selectRecording`; `projectorMirror.recordingToSwitchTo` used by the projector window.
- Still untested: `swapSides` skipping `guardRightDrawings`, and `snapshotSide('left'/'right')` filing (store-bound).
- Review: Blind Hunter skipped.
