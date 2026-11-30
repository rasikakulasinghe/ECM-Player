---
title: 'Import package path traversal (BUG-REVIEW A-1, A-2, A-45, E-25, E-41, E-42, V-10)'
type: 'bugfix'
created: '2026-11-30'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: ['{project-root}/BUG-REVIEW.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `src/main/import.ts` joins attacker-controlled strings from a package's `export.json` straight into file paths. These strings are the `checksums` keys, `exportId` and `playlists[].fileName`, plus the patient names from `patients.json`. A crafted package can therefore read any file the user can (verify hashes it, run copies it into the library) and write outside the import folder. The "Copy files to" check also lets through a package subfolder whose name starts with `..` (E-41).

**Approach:** Add a pure, unit-tested module `src/main/packagePaths.ts` with these helpers:
- `safePackagePath(root, rel)`: returns the joined path, or `null` when `rel` is empty or absolute, has a drive prefix or `:`, or has any `.`, `..` or empty segment, or when the resolved result is not strictly inside `root`.
- validators for `exportId` (UUID), playlist `fileName` (`playlists/<name>.json`) and media keys (`media/…` or `annotations/<name>.png`);
- `isOutside(parent, child)` for the E-41 check;
- `safeFolderName(name)`, which makes a patient name a safe Windows folder name (E-42).

`readManifest` validates the whole manifest up front and throws one clear error when anything is unsafe. Verify and run therefore both refuse a crafted package before touching any file. A genuine package, of any manifest version, always passes. Every remaining join in `import.ts` also goes through `safePackagePath`, as a second line of defence.

</frozen-after-approval>

## Implementation Notes

- **Decision: refuse the whole package rather than skip the bad entries.** A genuine export never produces an unsafe key, since `export.ts` always writes `media/…`, `annotations/<id>.png` with `/` separators, `playlists/<slug>.json` and a `randomUUID()` exportId. An unsafe entry therefore means the package was crafted or tampered with, and a partial import would hide that. The error reads: "This package contains unsafe file paths and can't be imported."
- Legacy `manifest.json` packages (v1) have no `checksums`, and v1 used the same `playlists/` and UUID formats (checked at `4dbfa01`), so they still pass.
- Patient folder names (E-42): `slug()`, then trailing dots and spaces are stripped. `.`, `..` and empty become `Patient`. Reserved device names (CON, PRN, AUX, NUL, COM1-9, LPT1-9, with or without an extension) get a `_` prefix. A name equal to `Unlinked files` (case-insensitive) gets ` (patient)`. A-13, the same-name collapse, is still deferred.
- Files: new `src/main/packagePaths.ts` and `packagePaths.test.ts`. In `src/main/import.ts`, `readManifest` now refuses the package, every read of a package file goes through `packageFile()`, the media destination goes through `safePackagePath`, the copy-to check uses `isOutside`, and assessment folders use `safeFolderName`.
- From review: `packageFile()` also compares `realpathSync` results, so a symlink or junction inside the package can't lead outside it. The refusal log names only the kind of entry, never the key, because keys can hold patient names.

## Review Triage Log

- Symlinks or junctions defeat the text-only containment check — **medium**: `resolve`/`relative` don't follow links, and NTFS media can carry junctions. Patched with a realpath re-check in `packageFile()`.
- `safeFolderName` adds folder collisions between patients — **low**, rejected. Names like "Smith Jr." and "Smith Jr" already collide on Windows, and the collapse of same-name patients is A-13, which is deferred.
- Import's `slug` differs from export's when matching legacy packages without `mediaPatients` — **low**, rejected. It only differs on control characters in patient names, it predates this change, and it only affects v1/v2 packages.
- Non-path manifest and patients fields aren't validated, so the import crashes partway — **medium**, but it predates this change. Deferred, with the same root cause as E-31.
- Windows reserved device names in package path segments — **low**, rejected. They can't escape the folder: Windows 11 treats only bare device names specially, and the worst case is a failed copy.
- The refusal log leaks patient names from keys — **low**, patched (it now logs only the kind of entry).
- Unreachable `!fullPath` branch in verify — **false**. It's now reachable through the link check, and a comment was added.
- Missing tests (another drive, integration) — **low**. Added the different-drive test. Integration tests of `import.ts` go against the project's pure-only test rule.
- A generic refusal message — **low**, rejected. A single message was the decision recorded in the spec.
