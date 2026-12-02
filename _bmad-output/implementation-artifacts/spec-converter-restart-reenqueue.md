---
title: 'Converter: re-enqueue of a stopping run, and restored "Pausing…" rows'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

(1) `enqueue` must not replace/restart a source whose run is still stopping (paused or canceled but not yet exited). (2) A queue saved mid-stop must not come back showing "Pausing…" after restart. Source: deferred-work ledger, spec-converter-stop-races-hotspot.

</frozen-after-approval>

## Implementation Notes

- `enqueue`: in-flight = status running, or id in `runningAborts` / `pausedJobIds` / `canceledJobIds`.
- `converterStop.normaliseRestoredJob` (pure, tested) applied in `getQueueState`: "Pausing…" -> paused note; pending resume -> queued.
- Review: Blind Hunter skipped (small, unit-tested pure helper).
