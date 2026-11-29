---
title: 'Converter one-file view: details, preview, size estimate'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §17: "When you add a single file, the screen shows its details and a preview. Check the size estimate and click **Convert**." Today a single source shows only the generic empty state, with no details, preview or estimate.

**Approach:**
- **Probe:** `probe()` also reports width/height.
- **IPC:** a new `converter:sourceDetails(filePath, kind)` returns `SourceDetails` (resolution, fps, duration, frame count, file size; unknowns null, never throws).
- **Estimate:** a pure, tested `src/shared/sizeEstimate.ts` `estimateOutputBytes`, using a bits-per-pixel model. x264 at CRF 20 ≈ 0.10 bpp, halving per +6 CRF; x265 ≈ 60% of that; PNG ≈ 1.5 bytes/px. It respects scale, and "same" follows the source kind. It returns null when no estimate is sensible.
- **UI:** with exactly one source and no queue, the right side shows the name, a preview (`<video controls>` / `<img>`, with a fallback message when Chromium can't play it; DICOM gets a note), size, length, file size and "about N MB (estimate)". The start button reads **Convert** for one file and **Start batch (N)** for several. The existing Open copy / Show in folder appear on the finished row.

</frozen-after-approval>

## Implementation Notes
- `probe()` reports width/height; `converter:sourceDetails` (absolute paths only; async stat; never throws) returns `SourceDetails` (now in `types.ts`).
- `src/shared/sizeEstimate.ts` `estimateOutputBytes` (video track only), tested (61 tests total incl. PNG sequence, still-from-video, scale floor, null cases).
- One-file panel: name, preview (video/img with fallback messages, DICOM note), size, length (videos only), file size, "about N (≈ P% of the original) — an estimate[, audio not counted]"; KB/MB/GB formatting; lookup failure shows "can't be estimated". Start button: **Convert** / **Start batch (N)**.

## Review Triage Log

- BH1 H.265 discounted twice -- medium, patched (estimator gets the preset quality).
- BH2 stuck on "Reading the file…" -- low, patched.
- BH3 no picture preview fallback (TIFF) -- low, patched.
- BH4 misleading Length on pictures -- low, patched.
- BH5 audio ignored -- low, patched (labelled).
- BH6 "0.0 MB" -- low, patched (KB).
- BH7 sync stat in main -- low, patched.
- BH8 SourceDetails outside the shared contract -- low, patched.
- BH9 kind round trip -- low, rejected.
- BH10 path not checked -- low, patched (absolute only).
- BH11 tests miss branches -- patched.
- BH12 not compared to source -- low, patched (% of original); free-space check rejected.
- BH13 effect deps -- low, patched.
