- source_spec: `_bmad-output/implementation-artifacts/spec-cr-wp-a-privacy-and-high-bugs.md`
  summary: The disc copy cannot be cancelled, and the close button is disabled while it runs.
  evidence: A stalled scratched disc leaves no way out; CODE-REVIEW-FIXES.md D-4 already records the missing progress and cancel design.

- source_spec: `_bmad-output/implementation-artifacts/spec-cr-wp-a-privacy-and-high-bugs.md`
  summary: Screen masking call sites have no automated check.
  evidence: The repo tests pure logic only, with no component or Electron tests.

- source_spec: `_bmad-output/implementation-artifacts/spec-cr-wp-a-privacy-and-high-bugs.md`
  summary: Update the AGENTS.md projector note, since typecheck now catches missing calls in ProjectorWindow.tsx but not in components it renders.
  evidence: The edit is to an agent-context file; the note is partly out of date.
