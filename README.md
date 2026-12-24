<p align="center">
  <img src="docs/screenshots/logo.png" alt="ECM Player — Every loop, every frame, every detail." width="460">
</p>

<p align="center">
  <b>A cardiac video review player for echo and cath recordings.</b><br>
  Find the right heart recording, study it frame by frame, mark it up and put it on the projector, in under 10 seconds.
</p>

<p align="center">
  <a href="https://github.com/rasikakulasinghe/ECM-Player/releases"><b>⬇ Download for Windows</b></a>
  &nbsp;·&nbsp;
  <a href="#getting-started">Getting started</a>
  &nbsp;·&nbsp;
  <a href="#user-guide">User guide</a>
  &nbsp;·&nbsp;
  <a href="#for-developers">For developers</a>
</p>

<p align="center">
  <img src="docs/screenshots/01-main-screen.png" alt="The ECM Player main screen: patient search on the left, the video in the middle, the patient's file list on the right" width="900">
</p>

<p align="center"><b>Version 0.2.0</b> · Windows installer <code>ECM.Player.0.2.0.exe</code></p>

---

## Contents

- [What is ECM Player?](#what-is-ecm-player)
- [What's new in version 0.2.0](#whats-new-in-version-020)
- [Features](#features)
- [Screenshots](#screenshots)
- [Download and install](#download-and-install)
- [Getting started](#getting-started)
- [User guide](#user-guide)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Troubleshooting and FAQ](#troubleshooting-and-faq)
- [Privacy and patient data](#privacy-and-patient-data)
- [For developers](#for-developers)
- [Documentation](#documentation)
- [Author and support](#author-and-support)

## What is ECM Player?

**ECM Player** (Echo Cath Media Player) helps doctors and teaching staff **find, study, mark up and present** heart videos (echocardiography and cardiac catheterisation), and carry them to another hospital on a USB stick.

It is made for cardiologists, other doctors, trainers, trainees, physiologists, sonographers and cath lab staff. You need no computer skills beyond using a mouse and keyboard.

| | |
| --- | --- |
| **Find and watch** | Search patients by name or ID, filter by Echo/Cath and Images/Videos, step one frame at a time at each recording's true frame rate. |
| **Teach clearly** | Build playlists for a talk, compare two recordings side by side, draw arrows and circles, and show it all on a projector with patient names hidden. |
| **Carry and share** | Export a whole teaching set to one folder, copy it to a USB stick, and import it on another computer exactly as you left it. |
| **Prepare videos** | Convert recordings (including from a hospital DICOM CD) into smaller copies that are easy to email or put in PowerPoint. |

> **Important — for teaching and review only.** ECM Player is not a diagnostic tool and must not be used to make a diagnosis. Zoom, brightness, drawings and the Converter never change your original recordings.

## What's new in version 0.2.0

- **Several source folders:** add and remove patient folders in the new **Sources** panel, and search them together or one at a time.
- **Drop to play:** files and folders dropped on the window play straight away.
- **The patient list follows your files:** recordings deleted from a source folder leave the list, and the app asks whether to keep their notes, bookmarks and drawings.
- **More DICOM files open:** RLE and lossless JPEG pictures are now read.
- **Many fixes** to privacy, saving, playlists, compare, the projector, export, import and the Converter.

The installer is `ECM.Player.0.2.0.exe`. To upgrade, run it over the old version; your notes, bookmarks and playlists are kept. The full list is in the [release notes](https://github.com/rasikakulasinghe/ECM-Player/releases). The first version, 0.1.0, is on the same page, and its source is in the `release/v1.0` branch.

## Features

| Group | What you can do |
| --- | --- |
| **Find and watch** | Patient search · Search everything (`Ctrl+K`) across patients, files, notes, bookmarks and playlists · play, pause, frame-by-frame stepping, repeat · pick up where you left off |
| **Look closely** | Zoom with a navigation map · brightness and contrast · full screen |
| **Mark and explain** | Save any frame as a picture · draw arrows, circles, lines, text and a laser pointer · timestamped video notes · bookmarks with reminders |
| **Compare** | Two recordings side by side, linked or independent, each with its own drawings |
| **Organise and present** | Playlists of single files, named groups and linked folders · Play all · second-screen projector window with a blank key |
| **Share** | Export chosen playlists with their notes and bookmarks · import an export folder · relink files that moved |
| **Prepare videos** | Converter with presets, batch queue, DICOM CD support, optional de-identification |
| **Personalise** | Text size, file list side, playback speed, folders, first-run tips |
| **Privacy** | **Hide patient names** switch for the screen, projector and exports · fully offline |

## Screenshots

The screenshots show real echo recordings that have been de-identified: the patient names, IDs and dates are made up, and **Hide patient names** is switched on.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/06-search-everything.png" alt="Search everything"><br><sub><b>Search everything</b> (Ctrl+K) finds patients, files, notes, bookmarks and playlists.</sub></td>
    <td width="50%"><img src="docs/screenshots/07-file-list-large.png" alt="File list shown as a list with large thumbnails"><br><sub><b>File list</b> as one column, two columns or a list, with Echo/Cath and Images/Videos filters.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/08-zoom.png" alt="Zoomed in with the navigation map"><br><sub><b>Zoom, brightness and contrast</b> change only what you see, never the recording.</sub></td>
    <td><img src="docs/screenshots/12-draw.png" alt="Drawing toolbar with an arrow, circle, line and text label on the video"><br><sub><b>Draw</b> arrows, circles, lines and text; the projector shows every stroke live.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/16-compare.png" alt="Two recordings side by side with a linked play bar"><br><sub><b>Compare</b> two recordings side by side, linked or independent.</sub></td>
    <td><img src="docs/screenshots/17-video-notes.png" alt="Video notes panel with notes marked on the time line"><br><sub><b>Video notes</b> mark an exact moment; pink marks appear on the time line.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/22-playlists-manager.png" alt="Playlists Manager showing a group and a linked folder"><br><sub><b>Playlists Manager</b>: single files, named groups and linked folders.</sub></td>
    <td><img src="docs/screenshots/25-play-all.png" alt="Play all running with the bar above the video"><br><sub><b>Play all</b> runs a whole playlist hands-free.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/26-projector.png" alt="The projector window showing the picture"><br><sub><b>Projector window</b> shows the picture and your drawings, with a slim header line.</sub></td>
    <td><img src="docs/screenshots/27-hide-names.png" alt="The app with patient names replaced by Patient numbers"><br><sub><b>Hide patient names</b> replaces names with "Patient #" and the ID.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/28-export.png" alt="Export window: playlists, contents and your data"><br><sub><b>Export</b> a teaching set to one folder: playlists, contents and your notes and bookmarks.</sub></td>
    <td><img src="docs/screenshots/33-converter-empty.png" alt="The Converter with format and preset choices"><br><sub><b>Converter</b> makes smaller or easier-to-share copies, including from a DICOM CD.</sub></td>
  </tr>
</table>

## Download and install

**Releases page:** <https://github.com/rasikakulasinghe/ECM-Player/releases>

Open the page, then under **Assets** of the newest release download the installer, named like `ECM.Player.x.y.z.exe`.

| | |
| --- | --- |
| **Operating system** | Windows 10 or Windows 11, 64-bit. Windows 7, 8 and 8.1 are not supported by the standard build. |
| **Disk space** | About 450 MB for the installed app (the installer download is about 130 MB). Your recordings stay wherever they already are. |
| **Rights needed** | None. It installs for your user only; no administrator password. |
| **Internet** | Not needed, before or after installing. The app makes no network calls. |

### Install

1. Download `ECM.Player.x.y.z.exe` from the newest release.
2. Double-click it. If Windows shows **"Windows protected your PC"**, click **More info**, then **Run anyway**. This appears because the installer is signed with a personal (self-signed) certificate that Windows does not know (see the note below).
3. Choose the install folder if you wish, and keep the desktop and Start menu shortcuts ticked.
4. Click **Install**, then start **ECM Player** from the Start menu or desktop.

### Check your download (optional)

Each release lists a SHA-256 checksum. To check yours, open PowerShell and run:

```powershell
Get-FileHash "$env:USERPROFILE\Downloads\ECM.Player.0.2.0.exe" -Algorithm SHA256
```

The value printed must match the one in the release notes. If it does not, delete the file and download it again.

### Upgrade, uninstall and your data

- **Upgrade:** run the newer installer over the old one. It upgrades in place and keeps your data.
- **Uninstall:** Windows **Settings → Apps → ECM Player → Uninstall**. Uninstalling never deletes your notes, bookmarks or playlists.
- **Where your data lives:** `%APPDATA%\ecm-player\` holds the app's local database and saved annotation images. Your recordings are not stored there. Back this folder up before upgrading on a clinical machine.

> **About the Windows warning and antivirus.** The installer is signed by "Dr Rasika Kulasinghe" with a self-signed certificate, not one from a commercial certificate authority. Windows therefore still shows "Unknown publisher" and SmartScreen warns, and some antivirus tools may flag it, as they often do for Electron apps without a trusted signature. Only download it from this repository's Releases page and check the SHA-256 value above.

### Silent install (IT departments)

```powershell
.\ECM.Player.0.2.0.exe /S                    # silent, per user
.\ECM.Player.0.2.0.exe /S /D=C:\ECMPlayer    # custom folder (must be the last argument)
```

## Getting started

1. **Open the app.** The first time, three short tips point to the main controls. Click **Next**, or **Skip tips**. You can replay them in Settings › General.
2. **Point it at your recordings.** Settings (gear) › General › **Data folder** › **Change…**, then **Rescan folders** so the app indexes your patient folders. Patient folders are named like `204817_26_ALVAREZ MARIA_20261209` (`ID_code_NAME_YYYYMMDD`), directly inside the data folder or inside day folders such as `09-12-2026`.
3. **Find a patient.** Type part of a name or ID in **Find a patient** and click a recording. It plays at once, and the patient's folder appears in the file list on the right.
4. **Step through it.** Press <kbd>Space</kbd> to play or pause, <kbd>←</kbd>/<kbd>→</kbd> for one frame, <kbd>Shift</kbd>+<kbd>←</kbd>/<kbd>→</kbd> for one second.
5. **Press <kbd>?</kbd>** at any time to see every shortcut.

Next time you open the app it offers to **continue where you left off**.

## User guide

The full, illustrated guide is [`resource docs/ECM Player — User Introduction.md`](<resource docs/ECM Player — User Introduction.md>) (also as a [PDF](<resource docs/ECM Player — User Introduction.pdf>)). It covers every screen in plain language. The quick reference below takes you through the main tasks.

### The main screen

The app has three tabs: **Video Player** (watch), **Playlists Manager** (organise) and **Converter** (make copies). Next to them are **Search everything** (<kbd>Ctrl</kbd>+<kbd>K</kbd>), **Import**, **Export** and **Settings**.

In the Video Player: the **side menu** (Search, Bookmarks, Video notes, Lists) is on the left, the **video** and **play bar** are in the middle, and the patient's **file list** is on the right. Both side panels can be hidden with the small arrows to give the video more room.

### Find and play

- Type in **Find a patient** to narrow the list as you type, then click a recording.
- The file list has filters: **All / Echo / Cath** and **All / Images / Videos**. They work together.
- **Search everything** (<kbd>Ctrl</kbd>+<kbd>K</kbd>) searches names, IDs, dates, words in notes and playlist names from any screen.
- Each recording moves at its own true frame rate, so every step is exactly one frame. The mouse wheel over the video also steps frames.
- **Repeat** (<kbd>R</kbd>) loops the video. With Repeat off, the next file in the folder plays automatically. Choose what happens at the end in Settings › Playback.

### Look closely

Move the mouse over the video to see its buttons at the bottom right.

- **Zoom** (<kbd>Z</kbd>): click to zoom in, or drag a box around an area. Hold <kbd>Space</kbd> and drag to move around; right-click to zoom out; <kbd>Esc</kbd> to reset.
- **Brightness and contrast:** the sun button opens two sliders, with **Reset**.
- **Full screen** (<kbd>F</kbd>, or double-click the video).

### Save a frame, draw and add notes

- **Save a frame** (<kbd>C</kbd>): the picture is saved next to the video, with a gold **CAPTURE** label. **Undo** is available for 6 seconds.
- **Draw** (<kbd>D</kbd>): pen, line, arrow, circle, rectangle, text and a red laser pointer, in five colours and three thicknesses. Undo with <kbd>Ctrl</kbd>+<kbd>Z</kbd>; save the frame with drawings using <kbd>Ctrl</kbd>+<kbd>S</kbd>. Drawings belong to the recording on screen and are cleared when you open another one, so save a picture first if you want to keep them.
- **Video notes** (<kbd>B</kbd>): pause on a moment, add a note, and it saves as you type. Click its time to jump back to it.
- **Bookmarks:** click the ribbon beside a patient or file, and add a reminder such as "Recheck stent in 3 months".

### Compare two recordings

Press <kbd>Ctrl</kbd>+<kbd>D</kbd>, pick the second recording from **Suggested**, **Playlists**, **Patients** or **This PC**, then click **Compare side by side**. **Linked** plays both together; **Unlinked** lets you work on one side at a time (switch sides with <kbd>[</kbd> and <kbd>]</kbd>). Each side keeps its own drawings, and <kbd>Shift</kbd>+<kbd>C</kbd> saves both sides as one picture.

### Playlists and Play all

A playlist is your own list of recordings for a talk or review. Adding a recording never moves or copies it. A playlist can hold single recordings, named **groups**, and **linked folders** whose new files appear automatically.

- Build and arrange playlists in the **Playlists Manager**, or from the **Lists** panel in the Video Player (press <kbd>P</kbd> to add the recording on screen).
- Click the green **Play all** to run a whole playlist hands-free. Pictures stay on screen for a few seconds, with a countdown.
- Deleting a playlist never deletes the recordings, and **Undo** brings it back.

### Projector and hiding patient names

1. Connect the projector or second screen.
2. Open a recording and press <kbd>U</kbd> (or click the screen button in the top bar). A clean black window opens showing only the picture, with your drawings, zoom and laser pointer.
3. Drag it to the projector and double-click to fill the screen. Press <kbd>K</kbd> to blank it while you look for the next case.

Before teaching or screen-sharing, turn on **Hide patient names** in Settings › General. On screen and on the projector, patient IDs and study dates stay visible, and text burned into the picture itself is never hidden, even in exports.

### Export and Import a teaching set

- **Export…** saves chosen playlists into one folder: the original videos and pictures, arranged like your playlists, plus an `export.json` (notes, bookmarks, annotations, playlists) and a readable `summary.txt`. Copy the whole folder to a USB stick. Turn on **Hide patient names** before sharing outside your team.
- **Import…** (or drag the export folder onto the window) checks every file and recreates the playlists, groups, notes and bookmarks. If a playlist or patient already exists, it asks whether to merge, keep both or replace.
- If a recording is moved or its drive is unplugged, the app offers to **Relink** it.

### Converter

The **Converter** tab makes new copies of recordings (originals are never changed): smaller files for email, files that play in PowerPoint, or compact copies of a hospital DICOM CD. Add sources, choose an output format and a preset (**Visually lossless**, **Balanced**, **Small for sharing**, **Lossless archive** or **Custom**), and press **Convert** or **Start batch**. Turn on **De-identify copies** to strip names and IDs.

### Settings

Click the gear. **General** (data folder, text size, file list position, Hide patient names), **Playback** (speed, what happens when a video ends, picture timing), **Import & export** (default folders, imported folders), **Keyboard & mouse** (all shortcuts), and **About Developer**.

## Keyboard shortcuts

| To do this | Press |
| --- | --- |
| Play / pause | <kbd>Space</kbd> |
| Next / previous frame | <kbd>→</kbd> / <kbd>←</kbd> |
| Jump one second | <kbd>Shift</kbd>+<kbd>→</kbd> / <kbd>←</kbd> |
| Back to the start | <kbd>S</kbd> |
| Repeat on / off | <kbd>R</kbd> |
| Previous / next file (Repeat on) | <kbd>Ctrl</kbd>+<kbd>←</kbd> / <kbd>→</kbd> |
| Full screen | <kbd>F</kbd> |
| Zoom on / off | <kbd>Z</kbd> |
| Save a picture of the frame | <kbd>C</kbd> |
| Add a video note | <kbd>B</kbd> |
| Add recording to the open playlist | <kbd>P</kbd> |
| Compare on / off | <kbd>Ctrl</kbd>+<kbd>D</kbd> |
| Link / unlink the two sides | <kbd>L</kbd> |
| Drawing on / off | <kbd>D</kbd> |
| Pick a drawing tool | <kbd>1</kbd>–<kbd>8</kbd> |
| Undo / redo a drawing | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd> |
| Save the frame with drawings | <kbd>Ctrl</kbd>+<kbd>S</kbd> |
| Projector window on / off | <kbd>U</kbd> |
| Blank the projector | <kbd>K</kbd> |
| Search everything | <kbd>Ctrl</kbd>+<kbd>K</kbd> |
| Show all shortcuts | <kbd>?</kbd> |
| Close a window or message | <kbd>Esc</kbd> |

## Troubleshooting and FAQ

| Question | Answer |
| --- | --- |
| Windows says "Windows protected your PC" | The installer is signed with a self-signed certificate that Windows does not trust. Click **More info → Run anyway**, after checking the SHA-256 value from the release notes. |
| Will zoom, brightness or drawing change my recording? | No. They change only what you see. The Converter makes new copies and never touches the original. |
| I can't see the play buttons on the video | Move the mouse over the video. They appear in its bottom-right corner. |
| The play bar is grey | A still picture is open. Pictures have no time line. |
| A side panel or the file list has disappeared | Click the matching side-menu item again, or the small arrow at the edge of the screen. |
| My drawings vanished | Drawings are cleared when you open another recording. Save a picture (green camera) first. |
| "Imported folder not found" | The imported files were moved, or are on an unplugged drive. Plug it in, or click **Relink** and choose the new place. |
| The projector window does not open | Allow pop-up windows for ECM Player, then press <kbd>U</kbd> again. |
| Export is greyed out | Read the yellow line beside the button. It says what is missing. |
| Playback or thumbnails don't work after installing | Please [open an issue](https://github.com/rasikakulasinghe/ECM-Player/issues) with your Windows version and what you see. |
| I deleted a playlist by mistake | Click **Undo** straight away. The recordings were never deleted. |

## Privacy and patient data

- **Everything stays on your device.** ECM Player has no telemetry, no analytics, no accounts and no cloud features. It makes no network calls, and patient and assessment data stay in a local SQLite file on your computer.
- **Hide patient names** replaces names with "Patient #" and the ID on screen and on the projector, and with neutral labels in exports. The Converter can de-identify copies. On screen and on the projector, patient IDs and study dates stay visible, and text burned into the picture itself is never hidden, even in exports. Check these before showing or sharing a recording.
- **Your originals are never modified.** Exports and converted copies are new files.
- **Please do not post real patient data in issues or pull requests**, including screenshots. Use sample or de-identified material only.
- You are responsible for following your institution's rules on storing and sharing patient recordings, including who may hold an exported USB stick.

## For developers

ECM Player is an Electron app with a React renderer, written in TypeScript.

| Part | Technology |
| --- | --- |
| Shell and build | Electron 45, electron-vite, electron-builder (NSIS installer) |
| Renderer | React 18, zustand |
| Database | sql.js (SQLite compiled to WebAssembly), kept in memory and written atomically to disk after every change |
| Media | Bundled `ffmpeg` and `ffprobe` (`ffmpeg-static`, `ffprobe-static`); DICOM via `dicom-parser` |
| Tests | Vitest (unit tests of pure logic) |

### Run from source

You need **Node.js 22 LTS** (22.12 or later) and **Git** on Windows. No native build tools are needed, because the database is WebAssembly.

```powershell
git clone https://github.com/rasikakulasinghe/ECM-Player.git
cd ECM-Player
npm ci          # also downloads Electron and the bundled ffmpeg
npm run dev     # start the app with hot reload
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Start in development mode |
| `npm run build` | Build the app into `out/` |
| `npm run typecheck` | Type-check the whole project (`npm test` does **not** type-check) |
| `npm test` | Run the Vitest unit tests |
| `npm run check:ffmpeg` | Check the bundled ffmpeg works |
| `npm run dist` | Type-check, test, then build the Windows installer into `dist/` |
| `npm run dist:dir` | Quick unpacked build in `dist/win-unpacked/` for a sanity check |

### Project layout

```
src/main/        Electron main process: SQLite (db.ts), ffmpeg (ffmpeg.ts), library scan,
                 package import, one file per IPC domain in ipc/
src/preload/     The window.api bridge (main window and the reduced projector API)
src/renderer/    React UI: components/, state/store.ts
src/shared/      Types shared by both sides, including the PreloadApi contract
build/           electron-builder afterPack hook (app icon and version details)
icons/           App icon sources
resource docs/   User guide (Markdown and PDF), build and deploy guide
```

Before changing the installer, read [`resource docs/ECM Player — Build and Deploy Guide.md`](<resource docs/ECM Player — Build and Deploy Guide.md>). It also holds the release checklist.

### Contributing

Issues and pull requests are welcome. Please:

- Run `npm run typecheck` and `npm test` before opening a pull request.
- Keep the app offline. **Do not add telemetry, analytics, or any network call that could send patient or assessment data off the device.**
- Never commit real patient data, installers (`dist/`) or certificates and passwords.

## Documentation

| Document | For |
| --- | --- |
| [User Introduction](<resource docs/ECM Player — User Introduction.md>) ([PDF](<resource docs/ECM Player — User Introduction.pdf>)) | Everyone: every screen explained, with pictures |
| [Build and Deploy Guide](<resource docs/ECM Player — Build and Deploy Guide.md>) | Building the Windows installer and rolling it out |
| [Architecture](<resource docs/ECM Player — Architecture.md>) | Developers: how the app is built, and why |

## Author and support

ECM Player is developed by **Dr Rasika Kulasinghe** — [www.rasikakulasinghe.com](https://www.rasikakulasinghe.com).

- **Questions, bugs and ideas:** [open an issue](https://github.com/rasikakulasinghe/ECM-Player/issues).
- **Contact by email:** use the address shown in the app under Settings › About Developer.
