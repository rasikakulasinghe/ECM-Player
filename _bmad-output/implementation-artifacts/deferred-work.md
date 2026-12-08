- source_spec: `_bmad-output/implementation-artifacts/spec-cr-wp-a-privacy-and-high-bugs.md`
  summary: The disc copy cannot be cancelled, and the close button is disabled while it runs.
  evidence: A stalled scratched disc leaves no way out; CODE-REVIEW-FIXES.md D-4 already records the missing progress and cancel design.

- source_spec: `_bmad-output/implementation-artifacts/spec-cr-wp-a-privacy-and-high-bugs.md`
  summary: Screen masking call sites have no automated check.
  evidence: The repo tests pure logic only, with no component or Electron tests.

- source_spec: `_bmad-output/implementation-artifacts/spec-cr-wp-b-to-e-and-follow-ups.md`
  summary: The projector plays both sides at 1x whatever the playback speed is.
  evidence: Only Stage sets `playbackRate` and the sync payload carries no speed; at other speeds the mirror drifts and is snapped back.

- source_spec: `_bmad-output/implementation-artifacts/spec-cr-wp-b-to-e-and-follow-ups.md`
  summary: A 10-bit or range-extension HEVC file may skip the transcode and play black (medium, unverified).
  evidence: `hevcSupported()` asks about 8-bit Main only; settled by playing such a file on a machine that decodes only Main.

- source_spec: `_bmad-output/implementation-artifacts/spec-cr-wp-b-to-e-and-follow-ups.md`
  summary: Sleeping the PC for over 5 minutes during a conversion may fail it as stalled (medium, unverified).
  evidence: The stall timer has no suspend handling; settled by sleeping the PC mid-conversion and checking the job after waking.
