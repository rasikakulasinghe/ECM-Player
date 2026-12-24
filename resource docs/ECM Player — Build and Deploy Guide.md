# ECM Player — Build and Deploy Guide (Windows installer)

How to turn the source code into an installable `.exe` for Windows, and how to roll it out to other PCs.

> **Read this first — Windows version support.**
> The app is on **Electron 45**, which runs on **Windows 10 and Windows 11 only**.
> Electron dropped Windows 7, 8 and 8.1 after **Electron 22**. To reach Windows 7–8.1 you need a separate *legacy build* on Electron 22 (Part 7). That build is slower to maintain, receives no security fixes, and has **not been tested** with this app — treat Part 7 as an experiment and test on a real Windows 7 machine before you hand it out.
>
> | Windows | Build to use |
> |---|---|
> | 11, 10 (64-bit) | Standard build (Parts 1–6) |
> | 8.1, 8, 7 SP1 | Legacy build (Part 7) |

Packaging is **already set up** in the repository (`electron-builder`, the `dist` scripts, the `build` section in `package.json` and the app icon). Part 2 describes the setup; you do not need to repeat it.

---

## Part 1 — Prepare the build PC

Use a Windows 10/11 PC with internet access (needed once, to download tools).

1. Install **Node.js 22 LTS (64-bit)**, 22.12 or later, from <https://nodejs.org>. Accept the defaults.
2. Install **Git** if it is not already there.
3. Open **PowerShell** and check:
   ```powershell
   node -v      # v22.x or newer
   npm -v
   git --version
   ```
4. Get the code and install dependencies:
   ```powershell
   cd "D:\Projects\Current Projects\ECM Player"
   git status          # should be clean on the branch you intend to release (version 0.2.0: main)
   npm ci
   ```
   `npm ci` also downloads Electron (through the `postinstall` script, because Electron no longer does it by itself) and the bundled `ffmpeg.exe` (via `ffmpeg-static`). If it fails behind a proxy, fix the proxy first — the installer is useless without ffmpeg.

No Visual Studio / node-gyp is needed: the database is sql.js (WASM), so nothing is compiled natively.

## Part 2 — Packaging setup (already in place)

### 2.1 The packager
`electron-builder@25` is a dev dependency, so `npm ci` installs it. `@25` packages Electron 45 (checked 24 December 2026). Do not use a different major without checking.

After changing the Electron version (`npm install --save-dev electron@…`), run `npx install-electron`: npm does not download the program itself then.

### 2.2 App icon
The icon files are in `icons\` (see `icons\README.txt`). The build uses one of them, `icons\ecm-player.ico` (10 sizes, 16 to 256 px), named by `build.win.icon`. The SVG masters and PNGs are not used by the build.

It reaches the Windows files in two ways:
- **Installer and uninstaller** — electron-builder applies `build.win.icon` itself.
- **Installed `ECM Player.exe`** (and so the desktop and Start menu shortcuts and the taskbar) — `build\afterPack.cjs` writes it into the `.exe`, because electron-builder skips that while `signAndEditExecutable` is `false` (2.3). The hook also writes the app's version details (product name, company, version, copyright) into the `.exe`. It uses `resedit`, a dev dependency.

To change the icon, replace `icons\ecm-player.ico` (keep a 256×256 image in it) and rebuild. `npm run dev` still shows Electron's default icon.

### 2.3 What `package.json` contains
The scripts:
```json
"dist": "npm run typecheck && npm test && npm run check:ffmpeg && electron-vite build && electron-builder --win --x64",
"dist:dir": "electron-vite build && electron-builder --win --x64 --dir"
```
The top-level `author` (the installer shows it) and the `build` section:
```json
"author": "Dr Rasika Kulasinghe",
"build": {
  "appId": "com.ecmplayer.app",
  "productName": "ECM Player",
  "directories": { "output": "dist", "buildResources": "build" },
  "files": [
    "out/**/*",
    "package.json",
    "!node_modules/ffprobe-static/bin/{darwin,linux}/**",
    "!node_modules/ffprobe-static/bin/win32/ia32/**"
  ],
  "asarUnpack": [
    "node_modules/ffmpeg-static/**",
    "node_modules/ffprobe-static/**"
  ],
  "afterPack": "./build/afterPack.cjs",
  "win": {
    "icon": "icons/ecm-player.ico",
    "signAndEditExecutable": false,
    "target": [{ "target": "nsis", "arch": ["x64"] }]
  },
  "nsis": {
    "oneClick": false,
    "perMachine": false,
    "allowToChangeInstallationDirectory": true,
    "createDesktopShortcut": true,
    "createStartMenuShortcut": true,
    "shortcutName": "ECM Player",
    "deleteAppDataOnUninstall": false
  }
}
```
Why each non-obvious line matters:
- **`signAndEditExecutable: false`** — the build failed with an error without it, so keep it. It stops electron-builder from signing `ECM Player.exe` and from writing the icon and version details into it. The `afterPack` hook adds both instead.
- **`afterPack`** — without it the installed app shows Electron's icon and version details (2.2).
- **`asarUnpack`** — `src/main/ffmpeg.ts` rewrites `app.asar` to `app.asar.unpacked` to find `ffmpeg.exe` / `ffprobe.exe`. If they stay inside the archive, playback, transcoding and thumbnails all fail in the installed app (but work in `npm run dev`, which hides the mistake).
- **`!node_modules/ffprobe-static/bin/...`** — keeps the installer from shipping Mac/Linux/32-bit probes (tens of MB).
- **`deleteAppDataOnUninstall: false`** — uninstalling must never delete patient annotations, bookmarks and playlists (see Part 6).
- **`perMachine: false`** — installs per user, no administrator rights needed. Set `true` to install for all users (prompts for admin).

### 2.4 Check `.gitignore`
`dist/` and `out/` are already ignored. Do not commit installers.

## Part 3 — Build the installer

1. Make sure everything is committed, then set the version (this becomes the installer's version number):
   ```powershell
   npm version 0.2.0 --no-git-tag-version   # pick your release number
   ```
2. Build:
   ```powershell
   npm run dist
   ```
   This runs the type check, unit tests and ffmpeg check first and **stops if any fails** — do not bypass it. Then it builds the app and packages it. First run downloads the Electron and NSIS tools (a few minutes).
3. Result in `dist\`:
   - `ECM Player Setup 0.2.0.exe` — **the installer to distribute**
   - `win-unpacked\` — the unpacked app (for debugging; not for distribution)
   - `latest.yml`, `*.blockmap` — auto-update files; ignore unless you add auto-update later.

**Quick sanity check before a full installer** (about 1 minute): `npm run dist:dir`, then run `dist\win-unpacked\ECM Player.exe`.

## Part 4 — Test the installer (do not skip)

Test on a **clean PC or a Windows VM that has never had Node or this source code** — a dev PC hides missing-file mistakes.

1. Copy `ECM Player Setup 0.2.0.exe` to the test PC and run it. Accept the SmartScreen prompt (see Part 5).
2. Launch **ECM Player** from the Start menu.
3. Walk this checklist:
   - [ ] The installer, desktop shortcut, Start menu entry and taskbar show the ECM Player icon (navy tile, cyan heart), as do the uninstaller and the *Settings → Apps* entry.
   - [ ] App opens; no blank white window.
   - [ ] Add / scan a library folder with a few recordings.
   - [ ] A recording **plays**; one that needs conversion **transcodes** (proves `ffmpeg.exe` is found).
   - [ ] **Thumbnails** appear (proves ffmpeg again).
   - [ ] Add a bookmark and an annotation; close and reopen the app — they are still there (proves the database persists).
   - [ ] Open the **projector** window on a second screen if available.
   - [ ] Export a playlist, then import that export folder.
   - [ ] Convert one recording in the Converter.
   - [ ] Uninstall from *Settings → Apps*; reinstall; your data is still there.
4. If something fails only in the installed app, check `dist\win-unpacked\resources\app.asar.unpacked\node_modules\ffmpeg-static\ffmpeg.exe` exists. If not, `asarUnpack` is wrong.

## Part 5 — Signing and the SmartScreen warning

Versions 0.1.0 and 0.2.0 are signed with a **self-signed** certificate ("Dr Rasika Kulasinghe"). Windows does not trust it, so it still shows **"Windows protected your PC — Unknown publisher"**, as an unsigned installer would. Users click **More info → Run anyway**. For internal or clinical deployment you probably want to remove that warning:

- **Code-signing certificate** (OV or EV, from a certificate authority; EV removes SmartScreen reputation delay immediately). Then set, before `npm run dist`:
  ```powershell
  $env:CSC_LINK = "C:\secure\codesign.pfx"
  $env:CSC_KEY_PASSWORD = "<password>"
  ```
  electron-builder then signs the installer and uninstaller, but **not** the installed `ECM Player.exe`, because `signAndEditExecutable` is `false` (2.3). To sign the app too, that setting has to be removed and the build error it works around fixed first (electron-builder then writes the icon and version details itself, so the `afterPack` hook can go). Never commit the certificate or password.
- **Managed devices**: your IT department can allow-list the installer by hash or deploy it through Intune / SCCM / Group Policy, in which case no signing is required.

## Part 6 — Deploying to users

**Single PC:** copy the installer, double-click, follow the wizard.

**Many PCs (silent install):**
```powershell
"ECM Player Setup 0.2.0.exe" /S                 # silent, per-user
"ECM Player Setup 0.2.0.exe" /S /D=C:\ECMPlayer # custom folder (must be last argument)
```
Silent uninstall: `"%LOCALAPPDATA%\Programs\ECM Player\Uninstall ECM Player.exe" /S`

**Upgrading:** run the newer installer over the old one; it upgrades in place and keeps data.

**Where the data lives** (never inside the install folder):
- `%APPDATA%\ecm-player\` — the SQLite database, annotation images, and the media cache (`ecm-media-cache`, safe to delete; it is rebuilt).
- **Back up** `%APPDATA%\ecm-player\` before upgrades on clinical machines.

**Privacy:** the app makes no network calls and sends nothing off the device. The installer must not be changed to add telemetry or update-check calls. If you ever add auto-update, review it against that rule first.

**Handing it out:** share the `.exe` by internal file share / USB, with the version number and its SHA-256 so recipients can verify it:
```powershell
Get-FileHash "dist\ECM Player Setup 0.2.0.exe" -Algorithm SHA256
```

## Part 7 — Legacy build for Windows 7 / 8 / 8.1 (experimental)

**Limits:** Electron 22 (Chromium 108, Node 16) is unsupported and unpatched. Use only on isolated machines that cannot be upgraded. Windows 7 needs **Service Pack 1**.

Do this on a **separate branch** (`legacy/win7`), never on `main`.

1. Pin older tooling:
   ```powershell
   npm install --save-dev electron@22.3.27 electron-builder@24
   ```

   Then remove the `postinstall`, `predev` and `prepreview` lines from `package.json`: Electron 22 downloads itself and has no `install-electron`.
2. Re-run `npm run typecheck` and `npm test`. Expect breakage: the code is written against Electron 45 (Node 24 inside) and may use newer APIs. Fix each error on the legacy branch only.
3. Decide the architecture:
   - 64-bit Windows 7 → `--x64` (same as above).
   - 32-bit Windows 7 → also needs `--ia32`: set `npm_config_arch=ia32` **before** `npm ci` so `ffmpeg-static` fetches the 32-bit binary, remove the `!…/win32/ia32/**` line from `files`, and use `"arch": ["ia32"]`. A 32-bit machine will be slow for video and is not recommended.
4. Build with `npm run dist`, giving the output a distinct name, e.g. set `"artifactName": "ECM Player Legacy Setup ${version}.${ext}"` under `nsis`.
5. **Verify the bundled ffmpeg runs on Windows 7**: copy `dist\win-unpacked\resources\app.asar.unpacked\node_modules\ffmpeg-static\ffmpeg.exe` to the Windows 7 PC and run `ffmpeg.exe -version` in Command Prompt. If it errors, you need an older ffmpeg build with Windows 7 support — the app cannot transcode without it.
6. Repeat the full Part 4 checklist **on a real Windows 7 / 8.1 machine**. Do not assume it works.

If the legacy build proves too fragile, the supported alternative is upgrading those PCs to Windows 10/11, or giving users the recordings converted to a common format (MP4/H.264) to play in any standard player.

## Part 8 — Release checklist

- [ ] Branch merged and clean; version bumped in `package.json`.
- [ ] `npm run typecheck`, `npm test` and `npm run check:ffmpeg` pass (`npm run dist` enforces this).
- [ ] Installer built from a fresh `npm ci`.
- [ ] Part 4 checklist passed on a clean PC.
- [ ] Installer signed (or allow-listed by IT).
- [ ] SHA-256 recorded; file shared with version number.
- [ ] Release tagged in git (`git tag v0.2.0`).
- [ ] GitHub release created with the installer and its SHA-256. Leave **Set as a pre-release** unticked, otherwise `…/releases/latest` returns "Not Found".
- [ ] README and user guide mention the file name actually uploaded (version 0.2.0 was uploaded as `ECM.Player.0.2.0.exe`; GitHub turns spaces into dots).

## Part 9 — Refreshing the documentation screenshots

The screenshots in `docs\screenshots\` are used by the README and the user guide, and the repository is **public**.

1. **Never screenshot your real library.** Copy a few recordings into a separate demo folder and name the patient folders with made-up names, IDs and dates (`204817_26_ALVAREZ MARIA_20261209`).
2. Re-encode the copies to drop file metadata:
   ```powershell
   ffmpeg -i source.avi -an -map_metadata -1 -c:v libx264 -crf 16 -pix_fmt yuv420p copy.mp4
   ```
3. **Look at every clip for text burned into the picture** (name, ID, date of birth, hospital). Black it out or leave the clip out. Hide patient names does not remove it.
4. Run the app with its own empty profile, so your real database is not touched:
   ```powershell
   npm run build
   .\node_modules\electron\dist\electron.exe . --user-data-dir="D:\ECM Demo\profile"
   ```
5. Add the demo folder with **Sources › Add folder…**, turn on **Hide patient names by default** in Settings › General, and capture the window at 1500 × 816, keeping the same file names. If you add a picture to the user guide, renumber the "Picture N" captions after it.
6. Check every picture before committing.
7. Regenerate the PDFs in `resource docs\` from the Markdown files whenever a document or its pictures change: turn the Markdown into HTML (for example with `marked`, and `mermaid` for the diagrams in the Architecture document), then print that page to A4 PDF with backgrounds on. Check that all pictures and diagrams appear and that the page numbers run to the end.

Publishing de-identified images still needs patient consent or your institution's approval.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Installed app plays nothing, no thumbnails | `ffmpeg`/`ffprobe` not unpacked — fix `asarUnpack` (2.3) |
| `npm ci` fails downloading Electron or ffmpeg | Proxy/firewall; set `HTTPS_PROXY`, and `ELECTRON_GET_USE_PROXY=1` for Electron, and retry |
| Blank window after install | Run from a terminal: `& "$env:LOCALAPPDATA\Programs\ECM Player\ECM Player.exe"` and read the output; check the CSP in `electron.vite.config.ts` was not changed |
| SmartScreen warning | Installer not signed by a trusted certificate authority — Part 5 |
| "Not a valid Win32 application" on old PC | Wrong architecture (32 vs 64-bit) or Windows older than 10 on the standard build |
| Build says icon is invalid | `icons\ecm-player.ico` must include a 256×256 image |
| Build fails in `afterPack` | Read the message: `resedit` missing (run `npm ci`), `.ico` missing (check `build.win.icon`), or the `.exe` cannot be written (close the app; check antivirus) |
| Old or default icon still shown after upgrading | Windows icon cache; run `ie4uinit.exe -show` or restart the PC, and re-pin the taskbar shortcut |
| Antivirus flags the installer | Common for unsigned Electron apps; sign it and submit to the vendor as a false positive |
