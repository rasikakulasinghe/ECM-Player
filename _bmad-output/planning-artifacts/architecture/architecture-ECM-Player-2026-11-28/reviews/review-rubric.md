# Review — ARCHITECTURE-SPINE.md (ECM Player, 2026-11-28)

Reviewed against the "good-spine" checklist only. Source files cross-checked:
`src/shared/types.ts`, `src/main/db.ts`, `src/main/scan.ts`, `src/main/ipc/library.ts`,
`src/main/converter.ts`, `src/main/index.ts`, `src/main/ipc/projector.ts`,
`src/renderer/src/state/store.ts`, `src/renderer/src/components/SearchEverything.tsx` (existence
only), `package.json`, `AGENTS.md`, plus live version lookups for the Stack table.

---

## 1. Does it fix the real divergence points for the level below, and miss none?

Covered well: IPC crossing (AD-1), one-file-per-domain (AD-2), single store/no shadow state
(AD-3), write-then-refetch (AD-4), sql.js persistence (AD-5), network/telemetry (AD-6), error
shape (AD-7), capture-as-row (AD-8), tags join table (AD-9), annotations entity (AD-10),
converter concurrency (AD-11), packaging (AD-12). These are genuinely the areas where two
independently-built features would otherwise diverge, and the AD list is the right shape for an
initiative-altitude spine.

Gaps found:

- **Electron window security posture is never codified, despite being load-bearing for AD-1.**
  AD-1's whole claim — "the renderer never touches Node/fs APIs" — rests on `contextIsolation`/
  `nodeIntegration`/`sandbox` BrowserWindow settings, not just on `window.api` discipline. The
  actual code (`src/main/index.ts:19-22` and `src/main/ipc/projector.ts:33-40`) explicitly sets
  `sandbox: false` on both windows and never sets `contextIsolation`/`nodeIntegration` at all
  (relying on Electron's current defaults). The spine states the invariant but never turns the
  webPreferences requirement into a Rule. A future third window (there will be at least one more
  candidate: a frameless child dialog, or a future "export preview" window) could be created with
  `nodeIntegration: true` and no AD would be violated, because the spine never actually pins this
  down as a checkable rule — it only asserts the outcome. This is exactly the kind of thing one
  unit could get right and another get wrong with nothing in the spine to catch it.
- **No convention for IPC push-event channels.** `export:progress`, `import:progress`,
  `converter:progress`, `projector:onSync/onClosed` are four independently-shaped one-way
  main→renderer event mechanisms already in the codebase. The spine documents each as it exists
  but never states a convention for the *next* one (naming, payload shape, subscribe/unsubscribe
  contract). Minor, but it is a real repeatable pattern a new feature will have to invent from
  scratch.
- **Search Everything is implicitly resolved, not explicitly.** The Capability Map lists "Search
  Everything → `components/SearchEverything.tsx`, governed by AD-3" only. AD-3 says state lives in
  the one store — it does not say whether search is pure client-side filtering over
  already-loaded store state (which is what the existing code does, confirmed by inspection) or
  whether it should eventually go through a dedicated main-process query. This happens to already
  be resolved correctly in the codebase, but the spine doesn't say so, so a builder reading only
  the spine (not the code) could reasonably invent a `search:query` IPC endpoint instead. Not
  flagged as a finding on its own (the existing precedent already settles it) but worth an
  explicit line if this document is meant to stand alone.

## 2. Is every AD's Rule enforceable and does it actually prevent its stated divergence?

Walked each AD's Binds/Prevents/Rule triplet:

- AD-1 through AD-10, AD-12: Rules are concrete and checkable (file to touch, table shape, table
  column, exact behavior). No issues beyond the webPreferences gap noted above.
- **AD-11 is not self-consistent and two builders could genuinely diverge under it.** The Rule
  says "runs up to 2 concurrent transcode jobs (half of 4 CPU cores)". This reads as two different
  rules depending on which builder you ask: (a) a literal constant, `MAX_CONCURRENT = 2`, or (b) a
  formula, `Math.floor(os.cpus().length / 2)`. On the 4-core box the author apparently had in mind
  these agree; on any other machine (a clinical workstation with 8, 12, or 16 logical cores is
  common) they do not — (a) always schedules 2, (b) schedules 4, 6, or 8. The current codebase
  (`src/main/converter.ts`, lines ~38-44) doesn't resolve this ambiguity either: it currently has
  **no concurrency control at all** — the comment there reads "In-memory batch queue -- processed
  sequentially in the main process" (concurrency = 1, unconditionally). So AD-11 isn't ratifying an
  existing scheduler, it's specifying a new one, and the spec itself is ambiguous on the one
  number that matters. Recommend: pick one — a fixed constant, or an explicit formula with a
  stated floor/ceiling — and say so.
- Also on AD-11: the "Prevents" clause ("the job scheduler being rebuilt as a naive global queue
  unaware of the projector") implies there's an existing non-naive scheduler being protected from
  regression. There isn't — today's scheduler *is* the naive sequential queue the clause warns
  against. The direction of the Rule is right (build concurrency + projector-awareness in); the
  framing of what it's protecting is backwards relative to the real code.

## 3. Could anything in Deferred let two units diverge?

Most entries are safely deferrable (Electron major upgrade, zustand v5 migration, code signing,
the Annotation-edit-reflatten question, multi-workstation sync, a formal error-code taxonomy) —
none of these affect how two features built today would interoperate.

One entry is softer than the others:

- **"Logging/diagnostics strategy. Not raised by this pass."** The only constraint given is "must
  stay fully local (AD-6)." That rules out the one catastrophic divergence (telemetry leaving the
  device) but leaves every other dimension open: file vs. console, rotation, where on disk, what
  gets logged. Because this is phrased as fully deferred rather than "don't build ad hoc logging
  per feature, wait for a dedicated pass," nothing stops two features shipped in the same release
  from each inventing their own incompatible local debug-log mechanism. Low urgency, but it's the
  one Deferred item that's a feature of omission rather than a genuinely closed question — worth
  tightening to "no feature adds its own logging mechanism in the meantime" if that's the intent.

## 4. Is the named tech verified-current?

Checked each Stack row against live sources (today is 2026-11-28):

| Row | Spine says | Verified current | Verdict |
| --- | --- | --- | --- |
| Electron | `^33.4.11`, flagged ~12 majors behind 45.x | Stable line is 45.x (45.3.3) | Correct, and correctly flagged |
| electron-builder | `^26.18.0` | Plausible (26.15.x confirmed widely, 26.18.0 appears in at least one registry mirror; v27 exists as migration-guide-only/alpha) | Plausible, not strongly contradicted |
| React / react-dom | `^18.3.1`, **not flagged** | React 19.3.x is current stable (React 19 shipped Dec 2024) | **Understated — one major behind, same category as the flagged Electron/zustand rows, but silently omitted** |
| TypeScript | `^5.7.3`, not flagged | 5.9.3 is current | Minor-only gap, correctly left unflagged |
| Vite | `^5.4.21`, **not flagged** | Vite 8.1 is current (8.0 shipped March 2026) | **Understated — three majors behind, unflagged** |
| zustand | `^4.5.7`, flagged one major behind 5.1.0 | 5.1.0 confirmed current | Correct, and correctly flagged |
| sql.js | `^1.11.0`, not flagged, **plus a specific build-variant recommendation** | Current is ~1.14.x; more importantly: **no `sql-wasm-inline.js` build exists in the official sql.js distribution** — the package ships `sql-wasm.js` / `sql-wasm.wasm` (plus debug/asm/worker variants), not an inlined-wasm build | **Fabricated/unverifiable recommendation.** This is the sharpest finding in this section: the spine gives a specific, actionable packaging instruction ("recommend the `sql-wasm-inline.js` build variant to avoid packaging/unpacking a separate `.wasm` asset under NSIS") pointing at a file that does not appear to exist upstream. A builder following this literally will go looking for something that isn't there. |
| dicom-parser, ffmpeg-static, ffprobe-static | versions match `package.json` exactly | not independently re-verified against upstream | Internally consistent at least |

Net: the table is **internally consistent with `package.json`** (good — it isn't inventing
numbers for what's already installed) but the "flagged vs. not flagged" staleness calls are
**inconsistent**: Electron and zustand get a staleness flag, React and Vite (arguably the same
severity of gap) do not, and the one invented technical detail (the sql.js inline-wasm build) sits
unflagged in the same table. This undermines confidence that the "flagged" rows were the result of
a systematic check rather than the two the author happened to already know about.

## 5. Does it ratify or contradict the real brownfield codebase?

Checked every factual claim about existing code against the four source files plus the files it
touches on (`scan.ts`, `ipc/library.ts`, `converter.ts`, `index.ts`, `ipc/projector.ts`):

Ratifies correctly:
- AD-1's `window.api`/`PreloadApi` boundary — matches `src/shared/types.ts` exactly.
- AD-2's one-file-per-IPC-domain — matches `src/main/ipc/*.ts` layout exactly.
- AD-3/AD-4 — `state/store.ts` is in fact one store, and every mutating action in it does
  write-then-refetch (`addMark`→`loadMarks()`, `renameItem`→`refreshActivePlaylist()`, etc., no
  exceptions found).
- AD-5 — matches `db.ts` exactly, including the "export+`writeFileSync` after every mutation"
  mechanism and the native-driver rationale from `AGENTS.md`.
- AD-9's claim that `marks.kind`/`ref_id` is an existing polymorphic-ref precedent — confirmed in
  `db.ts` (`marks` table, `kind TEXT CHECK (...)`, `ref_id TEXT`).
- Naming/ID/date conventions table — all confirmed against `db.ts` schema and `types.ts`
  (`patients.id TEXT`, everything else `INTEGER PRIMARY KEY AUTOINCREMENT`; `toRecording` in
  `recordings.ts`, etc.)
- AD-8's claim that today's `saveCapture`/`saveAnnotatedFrame`/`saveCompareFrame` are disk-only
  writes with no DB row — confirmed in `src/main/ipc/library.ts` (they call `writeFile` and return
  `{ path }`, nothing touches `recordings`).

One claim doesn't match the mechanism it describes:
- **AD-8's "Prevents" framing mischaracterizes how scan currently excludes captures.** It says the
  current problem is that a capture "is untaggable... until an unrelated `library:scan` happens to
  run and discover the PNG on disk" — implying scan would otherwise ingest it. In fact
  `src/main/scan.ts` already has a `CAPTURE_FILE_PATTERN` regex (`_f\d+(_annotated|_compare)?$`)
  that unconditionally **excludes** capture-named PNGs from every scan, by filename, regardless of
  whether they're tracked in the DB. So a capture is not "waiting to be discovered by the next
  scan" — scan never ingests it, ever, by design. The proposed Rule (insert a `recordings` row at
  save time) is still correct and necessary, but the stated rationale is wrong about the
  mechanism, and the Rule's closing sentence ("the next scan must treat an already-tracked capture
  file as a no-op, not a duplicate import") describes a requirement that's already trivially
  satisfied today by the filename exclusion — it isn't a new constraint on the scan code at all.

- **AD-11, as covered in §2 above, documents a scheduler that doesn't exist** (today's converter
  is an unconditionally sequential queue, not a concurrency-aware one being protected from a
  "naive" rebuild).

## 6. Are all initiative-owned structural dimensions decided, deferred, or flagged — or is one silently missing?

- **Deployment & environments**: implicitly covered (single local workstation, `userData`-relative
  SQLite file, no multi-tenant — stated explicitly in the Auth row and the Multi-workstation
  Deferred entry). Adequate.
- **Packaging/installer**: AD-12 decides this directly (electron-builder, NSIS, no auto-update).
  Adequate, modulo the sql.js inline-wasm recommendation flagged above, which sits inside this
  same packaging discussion and should be corrected or removed.
- **Operations — logging/diagnostics**: explicitly named in Deferred (see §3 for the one soft
  spot).
- **Operations — data durability / crash-safety / backup of the single SQLite file: silent.**
  This is the one dimension that looks like a genuine miss. AD-5 documents *how* persistence
  works (export + `writeFileSync` after every mutation) but the spine never addresses *what
  happens when that fails or is interrupted*. Concretely, `persist()` in `db.ts` does a direct,
  non-atomic `writeFileSync(dbFilePath, ...)` — no write-to-temp-then-rename, no backup-before-
  overwrite, no corruption detection on load. Because the DB is the sole repository for every
  bookmark, video note, (future) tag and annotation — i.e. the clinical review annotations this
  whole app exists to capture — a crash or disk-full event mid-write has a real chance of
  corrupting the one file that holds all of it, with no recovery path. This isn't mentioned
  anywhere, not even in Deferred. Given AGENTS.md's framing of this as a clinical review tool and
  the Policy section's emphasis on data safety (even if phrased only in terms of *network*
  exposure), the complete silence on *local* durability/backup is a notable gap for a document
  that otherwise takes persistence seriously enough to dedicate a whole AD (AD-5) to it. At
  minimum this belongs in Deferred with an explicit note, the way logging and code-signing are.

No other whole dimension (e.g., auth, state management, error handling, build tooling) was found
silently unaddressed — auth is explicitly decided ("None"), and every other structural axis I
checked has at least an AD, a convention-table row, or a Deferred entry.

---

## Summary of findings by severity

- **High** — Stack table recommends a `sql-wasm-inline.js` sql.js build variant that does not
  appear to exist in the official package; a builder acting on this will waste time chasing a
  nonexistent artifact.
- **High** — AD-11's concurrency rule ("2, half of 4 CPU cores") is ambiguous between a fixed
  constant and a per-machine formula, and two independently-built schedulers could legitimately
  diverge on any machine that isn't 4-core; it also documents a scheduler that doesn't exist yet
  (today's converter is strictly sequential), with "Prevents" phrasing backwards relative to the
  real code.
- **Medium** — No rule anywhere pins the BrowserWindow `contextIsolation`/`nodeIntegration`/
  `sandbox` settings that AD-1's entire boundary claim depends on; the real code already sets
  `sandbox: false` on both windows, and nothing in the spine would catch a future window getting
  this wrong.
- **Medium** — Stack table's staleness flags are inconsistent: Electron and zustand are flagged as
  behind-current, but React (18.3.1 vs. current 19.3.x) and Vite (5.4.21 vs. current 8.1) are at
  least as far behind and are not flagged at all.
- **Medium** — No Deferred (or decided) treatment of SQLite file durability/crash-safety/backup,
  despite `persist()` being a direct non-atomic overwrite and the DB being the sole store for all
  clinical review annotations.
- **Low** — AD-8's rationale mischaracterizes today's scan behavior (scan already excludes capture
  files by filename pattern unconditionally; it was never going to "discover" them on a future
  scan), though the Rule itself is still correct and necessary.
- **Low** — Deferred "Logging/diagnostics strategy" entry only constrains "stay local," leaving
  the door open for independent features to build incompatible ad hoc logging in the meantime.
