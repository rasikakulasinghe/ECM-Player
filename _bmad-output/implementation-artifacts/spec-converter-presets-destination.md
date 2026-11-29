---
title: 'Converter: Same-as-input, presets, patient-folder default, CONVERTED badge'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §17 (setup half) asks for four things the Converter doesn't have:
- an **Output format: Same as input** default;
- named **presets** (Visually lossless — the default — Balanced, Small for sharing, Lossless archive, Custom) instead of raw CRF/scale sliders;
- **Save copies** defaulting to the patient's own folder, with **Change…**;
- converted copies that appear with a green **CONVERTED** label.

Today the format defaults to H.264, only raw sliders exist, and a destination must be browsed every time. No CONVERTED badge exists.

**Approach:**
- **Types:** `ConverterFormat` gains `'same'`, resolved per source in main: video → H.264 MP4, picture → PNG, DICOM → lossless DICOM copy when the JPEG-LS encoder exists, else MP4. Add `ConverterPreset`; the preset is a UI choice that sets quality/scale and is stored in the options for resume. "Lossless archive" selects the DICOM format; "Custom" reveals the sliders.
- **Default destination:** the `PATIENT_FOLDER_DESTINATION` sentinel. Each job resolves it to the source's visit folder, else the folder beside the source; an unwritable place such as a CD falls back to `<data folder>/Converted`. The folder is created per job. The UI shows "Patient's own folder", **Change…** and **Reset**.
- **CONVERTED badge:** library rows created by the Converter get `source = 'converted'` (new value; `insertRecordingForAssessment` gains a `source` parameter), and `badgeFor` shows a green **CONVERTED** badge.

The queue controls, single-file details and DICOM grouping half of §17 is a separate change.

</frozen-after-approval>

## Implementation Notes
- Types: `ConverterFormat` + `'same'`; `ConverterPreset`; `PATIENT_FOLDER_DESTINATION`; `Recording.source` + `'converted'`.
- DB: `recordings.source` CHECK now allows `'converted'`; a migration rebuilds `recordings` (explicit column list) for databases whose stored CHECK doesn't, before the dangling-FK repair.
- Main converter: `resolveFormat` (video → H.264, picture → PNG, DICOM → MP4); `destinationForJob` (visit folder → beside source → `<data folder>/Converted`, writability-checked, created per job; job message names the fallback); DICOM intermediates in the OS temp folder; output names never equal the source or an existing file (`_2`, `_3`…); converted rows get `source = 'converted'`.
- UI: format list starts with "Same kind as input"; presets (radio group) with hints; Lossless only enabled with a JPEG-LS encoder *and* DICOM sources; picking a format by hand moves the preset to Lossless/Custom; x265 gets CRF +4 for presets; Custom shows the sliders; "Save copies: Patient's own folder" with Change… / Reset; start no longer requires a folder. Green `CONVERTED` badge (`--badge-converted`).
- Ledger: §17 entry narrowed to its queue/details half; JPEG-LS-in-MP4 deferred.

## Review Triage Log

- BH1 CHECK constraint rejects 'converted' -- high, patched (schema + migration).
- BH2 default destination can overwrite the source (ffmpeg -y) -- high, patched.
- BH3 overwrites unrelated existing files -- medium, patched (existsSync).
- BH4 DICOM intermediate written into the patient folder -- medium, patched (OS temp).
- BH5 main RecordingRow type not widened -- low, patched.
- BH6 "Same as input" doesn't keep the type -- low, patched (label says what happens).
- BH7 JPEG-LS in .mp4 linked as video -- medium, pre-existing, deferred ("same" avoids it).
- BH8 Lossless preset traps non-DICOM batches -- low, patched.
- BH9 preset/format disagree -- low, patched.
- BH10 same CRF for x264/x265 -- low, patched (+4).
- BH11 Small silently downsizes -- low, patched (hint).
- BH12/BH13 IPC validation / sentinel string -- low, rejected (own renderer).
- BH14 fallback location unreported -- low, patched.
- BH15 per-job destination not shown -- false: the job row shows its (masked) output path.
- BH16 badge token placement/contrast -- low, patched.
- BH17 no tests -- rejected (Electron/ffmpeg-bound).
- BH18 markup nits -- low, rejected.
