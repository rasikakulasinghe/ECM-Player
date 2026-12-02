---
title: 'Media cache eviction, DICOM encode abort/timeout, failed-file memo'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

(1) Evict old/over-budget transcoded proxies from the media cache. (2) Give the DICOM intermediate encodes an AbortSignal and a timeout so converter pause/cancel stops them. (3) Do not repeat a probe/thumbnail timeout for a file that already failed. (4) Close the DICOM-leftovers-sweep entry. Source: deferred-work ledger.

</frozen-after-approval>

## Implementation Notes

- `cacheWrite.selectCacheEvictions` (pure, tested): proxies unused 30 days, then LRU to 10 GB; never thumbnails, `.part.` files or anything touched in the last day. Cache hits refresh mtime. Run from `sweepCacheParts` at startup.
- `ExecKind 'dicomEncode'` (30 min timeout); `signal` threaded converter -> `decodeSeriesToMp4` -> both encoders. The job's AbortController is now created before the DICOM decode.
- `failureMemo.ts` (10 min TTL, key = path+size+mtime) used by `probeAndThumbnail`.
- (4) Already closed by WP-1 (E-60/E-61): DICOM work folders and intermediates are registered partials swept at startup. No code change.
- Review: Blind Hunter skipped (small changes, pure parts unit-tested).
