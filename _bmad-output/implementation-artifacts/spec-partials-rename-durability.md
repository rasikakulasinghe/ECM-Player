---
title: 'Partials registry fsync, rename retry, and unregister-persist failure'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

(1) `partials.ts` persist must fsync before renaming the registry into place. (2) Converter and cache final renames retry on transient Windows EPERM/EBUSY/EACCES. (3) Resolve the "failed unregister persist deletes a finished export" concern. Source: deferred-work ledger (WP-1 and partial-output hotspot reviews).

</frozen-after-approval>

## Implementation Notes

- `partials.persist` writes via open/write/fsync/close, then renames.
- New `renameRetry.ts` (`renameWithRetry`, unit-tested) used by `converter.ts` and `cacheWrite.ts`. Export folders already retried (`partFiles.ts`).
- (3) Already closed by WP-1: only the `.part` path is registered and it is renamed away before unregistering, so a stale registry line names a path that no longer exists and the sweep is a no-op on it. No code change.
- Review: Blind Hunter skipped (small, helper unit-tested).
