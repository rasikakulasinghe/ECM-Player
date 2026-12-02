---
title: 'WP-6: Converter, DICOM and ffmpeg'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

Fix BUG-REVIEW WP-6 (A-9/E-12, A-58, E-70..E-75, A-59, A-22, A-28, A-29, E-14, E-13, E-56/E-76, E-57, E-58). A-57 (JPEG-LS archive) stays as is: the user decided on 2026-11-29 to leave it.

</frozen-after-approval>

## Implementation Notes

- A-9/E-12: each `ConverterJobState` carries its own `destination` and `options` from enqueue; `processQueue`/`convertJob` use them (module globals only as fallback for old persisted jobs).
- A-58: done earlier (`e0404c0`): signal threaded into both DICOM encodes with a 30 min timeout; the raw path also checks the signal between instances.
- E-70: playback proxy uses `ExecKind 'proxy'` (2 h timeout). E-71: failed encoder probe is not cached. E-72: if the output name appeared during the run, the next free `_N` name is used before the rename. E-73: done in `d6b9a90`.
- A-59: converter stems are Windows-safe (trailing dots/spaces, reserved names); tested.
- A-28: libx264/libx265 and the proxy add an even-size scale filter when no other scale applies.
- A-22/A-29/E-74/E-75: `dicomPixels.ts` (tested) plans the raw pixel format (MONOCHROME1 negate, bits-stored scale-up, refuses YBR/palette/planar/signed); frames are appended to the raw file per instance (no `Buffer.concat`), cut to the declared frame size; missing frame size and mixed transfer syntaxes return typed errors.
- E-14: `ConverterSourceItem.dicomRoot`; an empty series map re-reads the disc/folder.
- E-13: new `converter:getJobs`; the tab shows the live queue on mount and no resume banner while a batch runs.
- E-56/E-76: enqueue, resume and playlist add are wrapped in try/catch with a toast. E-57: falling back to Visually lossless when the last DICOM source goes. E-58: `Converted` falls back to userData when the data folder is gone.
- Review: Blind Hunter skipped. Raw DICOM decode changes (planar/YBR refusal, scaling) are unverified against real discs: check a sample CD.
