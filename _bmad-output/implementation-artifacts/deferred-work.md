- source_spec: `_bmad-output/implementation-artifacts/spec-clear-deferred-work-ledger.md`
  summary: The masking check does not follow neutral names (name, label, error, message), values put into state or toasts, or renamed destructuring, so removing a mask there passes.
  evidence: `maskingCallSites.test.ts` judges values by their names and reads only JSX text and the shown attributes.
- source_spec: `_bmad-output/implementation-artifacts/spec-clear-deferred-work-ledger.md`
  summary: A disc copy that fails the completeness check stays on the PC until the next copy or quit.
  evidence: `itemsForSelection` reads the disc again and throws without removing the copy; this behaviour is from before this change.
- source_spec: `_bmad-output/implementation-artifacts/spec-clear-deferred-work-ledger.md`
  summary: The close prompt and quit abort for a running disc copy have no automated check, and "Quit anyway" mid-copy has not been exercised by hand.
  evidence: The wiring is in `src/main/index.ts`, and the repo has no Electron tests.
- source_spec: `_bmad-output/implementation-artifacts/spec-clear-deferred-work-ledger.md`
  summary: Stopping and retrying while the first DICOMDIR lookup is hung can still tie up the main process's file threads.
  evidence: The refusal of a new copy counts only copies that have started; the lookup before that is not tracked.
