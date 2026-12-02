---
title: 'WP-9: Projector'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

Fix BUG-REVIEW WP-9: A-66, A-67, A-68, E-89, E-90, E-91.

</frozen-after-approval>

## Implementation Notes

- A-66: the compare mirror shows a picture from its file without `preview`/transcode; a missing recording shows the failure text.
- A-67: the sync carries `playing` and `time`; `lib/projectorMirror.planMirror` (tested) makes the projector video play/pause with the Stage, correct drift past 0.4 s, and land on the exact frame when paused (works without fps).
- A-68: `projector:toggle` is replaced by `open(id)`, `close()` and `isOpen()` (sender-checked); the Stage asks main on mount, so the button state survives tab switches.
- E-89: the sync carries `burnedShapeIds`; while the base image failed and the annotated file is shown, only unsaved shapes are overlaid. E-90: the failed-base flag clears on imageVersion/recording change. E-91: the compare mirror falls back to the annotated file when its base fails.
- Not run in a live projector window (sandbox, reduced preload and playback mirroring unverified): check once by opening the projector, playing a video and toggling draw mode.
- Review: Blind Hunter skipped.
