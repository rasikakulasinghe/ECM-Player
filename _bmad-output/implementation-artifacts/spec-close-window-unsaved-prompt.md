---
title: 'Ask before closing the app with unsaved drawings'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Closing the window or quitting drops unsaved drawings with no prompt. The leave prompt from spec-unsaved-drawings-leave-prompt.md only guards switching recordings.

**Approach:** Follows the same user decision (ask before leaving).
- **Main:** the main `BrowserWindow` intercepts `close` (`preventDefault`) and sends `window:closeRequested`. The preload acks immediately; if no ack arrives within 2 s (hung renderer), or the renderer crashed, the window closes anyway.
- **Renderer:** `App.tsx` runs the store's `navigationGuard` with "close" as the proceed action. Unsaved drawings show the existing Save / Discard / Cancel prompt; otherwise, or after Save/Discard, it calls `windowControls.confirmClose()`.
- **API:** new `windowControls.onCloseRequested`/`confirmClose`, with types, preload binding and main handler updated together.

</frozen-after-approval>

## Implementation Notes
- Main (`src/main/index.ts`, per-window): `close` is intercepted only once the renderer has subscribed (`window:closeGuardReady`; reset on reload), and not if the renderer crashed or the OS is ending the session (`session-end`). Sends `window:closeRequested`; a 5 s timer (cleared by the automatic `window:closeAck`) and Electron's `unresponsive` event — only while a request awaits its ack — force the close. All three messages are accepted only from the main window's webContents (the projector shares the preload).
- Renderer: `App.tsx` subscribes once and calls the store guard with reason `'close'`; the guard gives a close request priority over a pending switch; the prompt says "before closing the app" / "Discard and close"; cancelling a close does not stop Play all.
- Contract documented on `windowControls.onCloseRequested` (implicit ack, must confirm, single subscriber).

## Review Triage Log

- BH1 close request dropped while a switch prompt is open -- medium, patched (close takes priority).
- BH2 cancelling a close stopped Play all -- low, patched (reason-aware).
- BH3 2 s fallback closes a merely busy renderer -- medium, patched (5 s pre-ack + `unresponsive`).
- BH4 window unclosable if the renderer hangs after ack -- low, patched (pressing X again re-arms the pre-ack fallback).
- BH5 closes before React mounts wait 2 s -- low, patched (ready flag).
- BH6 quit/OS shutdown -- patched for `session-end` (Windows logoff/shutdown); macOS Cmd+Q not a target platform.
- BH7 confirmClose accepted from any window -- low, patched (sender check).
- BH8 IPC wiring outside `src/main/ipc/`, untested state machine -- low, rejected (window-lifecycle-bound).
- BH9 contract under-documented -- low, patched.
- BH10 dialog wording for closing -- low, patched.
