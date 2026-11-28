# Review: Stack version currency — ARCHITECTURE-SPINE.md

**Reviewer lens:** verify every committed version/decision in the Stack table was web-researched or reality-checked, not asserted from training data; flag anything stale that wasn't confirmed against the web, the project, or the current starter.

**Method:** fetched live `registry.npmjs.org` metadata for all 11 packages (dist-tags.latest, deprecation flag, last-publish time) on 2026-11-28, downloaded the actual `sql.js` 1.17.0 tarball to inspect `dist/` contents, and checked electron-builder's own NSIS docs. Cross-referenced every Stack-table version against `D:\Projects\Current Projects\ECM Player\package.json` (the real, already-installed versions).

## Headline finding

**Every pinned version in the Stack table except `electron-builder` is copied verbatim from the project's existing `package.json`, not independently checked against npm.** That's a legitimate way to pick versions for an *existing* project (and the spine's own `sources:` frontmatter lists `src/shared/types.ts` etc., not a package registry) — but it means the table's two staleness flags ("Electron... ~12 majors behind", "zustand... one major behind") are the only ones that got any currency scrutiny at all. Three other packages are *just as stale or staler* and carry no flag, which is an inconsistent application of the spine's own standard, not a research gap on packages nobody looked at.

## Per-package results (npm registry, checked 2026-11-28)

| Package | Spine version | Installed in project? | **npm latest** | Gap | Flagged in spine? |
|---|---|---|---|---|---|
| electron | `^33.4.11` | yes (exact match) | **45.5.0** (2026-11-24) | 12 majors | Yes — correctly flagged |
| electron-vite | `^2.3.0` | yes (exact match) | **6.0.0** (2026-10-14) | **4 majors** | **No** |
| electron-builder | `^26.18.0` | not yet installed (new) | **26.18.0** (2026-10-20) | **0 — exact match, current** | N/A (correctly current) |
| react / react-dom | `^18.3.1` | yes (exact match) | **19.3.1** (2026-10-14) | 1 major | **No** |
| typescript | `^5.7.3` | yes (exact match) | **7.0.2** (2026-07-08, native-port rewrite) | **2 majors** | **No** |
| vite | `^5.4.21` | yes (exact match) | **8.4.0** | **3 majors** | **No** |
| zustand | `^4.5.7` | yes (exact match) | **5.1.0** | 1 major | Yes — correctly flagged |
| sql.js | `^1.11.0` | yes (exact match) | **1.17.0** (2026-11-19) | 6 minors, no major | No (and none needed — same major) |
| dicom-parser | `^1.8.21` | yes (exact match) | **1.8.21** (same — last publish **2023-02-20**) | 0 — but upstream dormant ~3.75yrs | No |
| ffmpeg-static | `^5.2.0` | yes (exact match) | **5.3.0** (2025-11-14) | 1 minor | No |
| ffprobe-static | `^3.1.0` | yes (exact match) | **3.1.0** (same — last publish **2022-06-17**) | 0 — but upstream dormant ~4.4yrs | No |

None of the 11 packages is deprecated on npm (checked the `deprecated` field on each latest version — all empty).

## Findings

### 1. (Medium) electron-vite is 4 majors behind current and this is unflagged
`^2.3.0` vs npm latest `6.0.0`. This is a bigger version gap than zustand's (which *was* flagged), and electron-vite's major versions track Electron compatibility ranges — a future Electron major bump (already called out in Deferred) will very likely also force an electron-vite major bump that the spine doesn't mention. The Deferred section should either fold this into the Electron-upgrade item or list it separately.

### 2. (Medium) TypeScript is 2 majors behind, including a native-port rewrite, and is unflagged
`^5.7.3` vs npm latest `7.0.2`. TypeScript 6.0 (Mar 2026) and TypeScript 7.0 (Jul 2026, the Go-based native port, "often ~10x faster") are both out. A 5.7→7.x jump is not a drop-in bump (tsc CLI behavior, `tsconfig` option support, and plugin/LSP ecosystem compatibility all differ under the native compiler) — this deserves at least a Deferred-section callout, consistent with how Electron/zustand were treated.

### 3. (Low-Medium) Vite (3 majors behind) and React/react-dom (1 major behind) are also unflagged, same inconsistency
`^5.4.21` vs latest `8.4.0`; `^18.3.1` vs latest `19.3.1`. Individually smaller risk than #1/#2 (Vite major bumps are usually low-friction for simple configs; React 19 is additive for most 18-era code), but the spine's own Stack-table note format ("flagged: ... — see Deferred") was applied selectively rather than run uniformly across the table.

### 4. (Verified correct) sql.js's `sql-wasm-inline.js` claim checks out
Downloaded the actual sql.js 1.17.0 npm tarball and inspected `dist/`: `sql-wasm-inline.js` and `sql-wasm-inline-debug.js` (plus `worker.sql-wasm-inline.js`) are real, present build variants, distinct from the two-file `sql-wasm.js` + `sql-wasm.wasm` pairing. The architectural reasoning (avoids shipping/unpacking a separate `.wasm` asset under NSIS packaging) is sound — this is a legitimate, real option, not an invented one.

### 5. (Verified correct) "electron-builder is the standard NSIS tool" claim checks out
electron-builder's own docs (electron.build/configuration/nsis) confirm NSIS is electron-builder's **default and recommended** Windows target, supporting both per-user/per-machine installs and 32/64-bit builds. electron-builder `^26.18.0` is also, as it happens, the actual current npm latest (published 2026-10-20) — this is the one Stack-table entry that is genuinely current, not just copied from the existing project (it isn't in package.json yet).

### 6. (Low, informational) Two dependencies are upstream-dormant, not stale-pinned
`dicom-parser` (last publish 2023-02-20) and `ffprobe-static` (last publish 2022-06-17) are both pinned at npm's actual latest — there is nothing newer to move to — but both projects show no activity in 2–4+ years. This isn't a version error in the spine, but it's a supply-chain/longevity risk worth a line in Deferred (e.g., "if dicom-parser or ffprobe-static ever need a fix no longer forthcoming from upstream, a fork or replacement, not a version bump, is the remedy").

## Bottom line

The two things the spine explicitly staked a claim on and that were checkable independent of the existing codebase — the `sql-wasm-inline.js` build variant and "electron-builder is the standard NSIS tool" — both hold up under direct verification (tarball inspection and official docs respectively). The version numbers in the Stack table are all real, non-deprecated, installable versions (reality-checked against the existing `package.json`, which is a legitimate source) — but the currency/staleness analysis layered on top of that table (the "flagged: ... see Deferred" annotations) was not run consistently across all 11 rows, leaving TypeScript, electron-vite, Vite, and React silently more out-of-date than the two entries that did get flagged.
