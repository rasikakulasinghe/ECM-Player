---
title: 'Keep every read DICOM series resolvable'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `src/main/dicom.ts` kept a single-slot `lastSeriesInstanceFiles` map, replaced on every `readDicomDir`. Opening the DICOM picker for a second disc or folder while earlier DICOM jobs were queued or paused made those jobs fail with "This series is no longer available".

**Approach:** Merge each read into one session-wide `seriesInstanceFiles` map instead of replacing it. Series UIDs are globally unique, so older jobs keep their files, and re-reading a disc copy ("Copy the disc to this PC first") repoints the same UIDs at the copied files.

</frozen-after-approval>

## Implementation Notes

- One-line behavioural change plus rename; no API change. Memory is a list of file paths per series read this session.

## Review Triage Log

- Self-reviewed (trivial diff): UIDs that repeat across two different discs would resolve to the most recently read files, which is the intended copy-first behaviour and otherwise vanishingly rare given DICOM UID uniqueness rules.
