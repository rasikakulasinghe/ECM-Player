- source_spec: none
  summary: Fix the remaining Medium and Low bugs, WP-B items CR-16 to CR-46 in CODE-REVIEW-FIXES.md.
  evidence: Split from the CODE-REVIEW-FIXES.md run, which covers WP-A and the High bugs CR-12 to CR-15 only.

- source_spec: none
  summary: Fix the performance items, WP-C (CR-47 to CR-53) in CODE-REVIEW-FIXES.md.
  evidence: Split from the CODE-REVIEW-FIXES.md run; independently shippable.

- source_spec: none
  summary: Fix the accessibility items, WP-D (CR-54 to CR-58) in CODE-REVIEW-FIXES.md.
  evidence: Split from the CODE-REVIEW-FIXES.md run; independently shippable.

- source_spec: none
  summary: Add the regression guards, WP-E (CR-59 to CR-67) in CODE-REVIEW-FIXES.md.
  evidence: Split from the CODE-REVIEW-FIXES.md run; independently shippable.

- source_spec: `_bmad-output/implementation-artifacts/spec-cr-wp-a-privacy-and-high-bugs.md`
  summary: With Hide patient names on, names of patients not yet in the library (DICOM CD series, import packages) can still show in the DICOM picker and Import dialog.
  evidence: The mask only knows library patients and the id_code_NAME form; the incoming names could be added to the mask list.

- source_spec: `_bmad-output/implementation-artifacts/spec-cr-wp-a-privacy-and-high-bugs.md`
  summary: The disc copy cannot be cancelled, and the close button is disabled while it runs.
  evidence: A stalled scratched disc leaves no way out; CODE-REVIEW-FIXES.md D-4 already records the missing progress and cancel design.

- source_spec: `_bmad-output/implementation-artifacts/spec-cr-wp-a-privacy-and-high-bugs.md`
  summary: Add a check that runs the bundled ffmpeg on known DICOM pixel values for the H.264 and lossless paths.
  evidence: Current tests compare argument strings only; the earlier lutyuv filter produced white frames while its test passed.

- source_spec: `_bmad-output/implementation-artifacts/spec-cr-wp-a-privacy-and-high-bugs.md`
  summary: Screen masking call sites, DICOM error texts and the fullscreen-only permission handler have no automated check.
  evidence: The repo tests pure logic only, with no component or Electron tests.

- source_spec: `_bmad-output/implementation-artifacts/spec-cr-wp-a-privacy-and-high-bugs.md`
  summary: Update the AGENTS.md projector note, since typecheck now catches missing calls in ProjectorWindow.tsx but not in components it renders.
  evidence: The edit is to an agent-context file; the note is partly out of date.
