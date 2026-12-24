<p align="center"><img src="../docs/screenshots/logo.png" alt="ECM Player logo" width="420"></p>

# ECM Player — User Guide

*Every loop, every frame, every detail.*

Guide for version 0.1.0 · December 2026 · Dr Rasika Kulasinghe

ECM Player (Echo Cath Media Player) helps doctors and teaching staff find, study, mark up and present heart videos (echo and cath), and carry them to another hospital on a USB stick. This guide explains every screen in plain language, with a picture of each one.

*The pictures in this guide show real echo recordings that have been de-identified. The patient names, IDs and dates are made up, and **Hide patient names** is switched on, so patients appear as "Patient #" and a number.*

## Goal

ECM Player gets you from "I want to show that heart recording" to the right moment on the projector in under 10 seconds.

It is made for cardiologists, other doctors, trainers, trainees, physiologists, sonographers and cath lab staff. You do not need any computer skills beyond using a mouse and keyboard.

- **Find and watch quickly.** Type a patient's name, click a recording, and watch it. You can move one picture (frame) at a time to see exactly what happens.
- **Teach clearly.** Put recordings in a list for your talk, show two side by side, draw arrows and circles on them, and show it all on a projector with patient names hidden.
- **Carry and share.** Save a whole teaching set as one folder, copy it to a USB stick, and open it on another computer exactly as you left it.
- **Prepare videos.** Make smaller copies that are easy to email or put in PowerPoint, including from a hospital DICOM CD.

ECM Player installs for your own Windows user, needs no administrator password, and **works completely offline**. It never sends anything over the internet, and patient information stays on your computer.

**Important:** ECM Player is for teaching and review. It is not for making a diagnosis. Zoom, brightness, drawings and the Converter never change your original recordings.

## Everything it can do

The app has three main tabs along the top: **Video Player**, **Playlists Manager** and **Converter**. Next to them is the **Search everything** box (<kbd>Ctrl</kbd>+<kbd>K</kbd>). The projector button, **Import…**, **Export…** and the **Settings** gear sit in the top-right corner.

| Group | What you can do | Where to find it | Section |
| --- | --- | --- | --- |
| Find and watch | Search patients by name, ID, visit date or folder name, across all your source folders; filter the file list by Echo or Cath, and by Images or Videos | Video Player › Search | 2 |
| Find and watch | Read patients from several folders; add or remove a folder in one click | Side menu › Sources | 1 |
| Find and watch | Find anything from any screen: patients, files, video notes, bookmarks, playlists | Search everything box, or Ctrl + K | 2 |
| Find and watch | Play, pause, move one frame at a time, repeat | Play bar under the video | 3 |
| Find and watch | Pick up where you left off last time | Message when the app opens | 1 |
| Look closely | Zoom in on any part of the picture | Magnifier button on the video, or Z | 4 |
| Look closely | Make the picture brighter or sharper | Sun button on the video | 4 |
| Look closely | Fill the whole screen | Full-screen button, or F | 4 |
| Mark and explain | Save the current frame as a picture | Camera button, or C | 5 |
| Mark and explain | Draw arrows, circles, lines and text; use a red laser pointer | Pen button, or D | 6 |
| Mark and explain | Write a note at an exact moment | Video notes, or B | 8 |
| Mark and explain | Bookmark a patient or a file | Ribbon beside a name, or the Bookmarks panel | 9 |
| Compare | Show two recordings side by side | Compare button, or Ctrl + D | 7 |
| Organise and present | Make playlists of files, groups and whole folders | Lists panel; Playlists Manager | 10, 11 |
| Organise and present | Play a whole playlist automatically | Play all | 12 |
| Organise and present | Show the video on a projector; blank it; hide patient names | Projector button, or U; Settings | 13 |
| Share | Save chosen playlists, with their videos, notes and bookmarks, into one folder for another computer | Export… | 14 |
| Share | Open an export folder from another computer | Import… | 15 |
| Share | Find folders that were moved or are on an unplugged drive | Message that opens by itself | 16 |
| Prepare videos | Make smaller or easier-to-share copies, including from a DICOM CD | Converter tab | 17 |
| Personalise | Text size, file list side, playback speed, folders and more | Gear icon (Settings) | 18 |

## Words used in this guide

| Word | What it means here |
| --- | --- |
| Recording | One echo or cath video, or one still picture |
| Frame | One single picture inside a video. A video is many frames shown quickly |
| Patient folder | All the recordings of one patient, shown in the file list on the right |
| Visit | One day's recordings of a patient. Each patient in the list opens into their visits, newest dates listed with their number of files |
| Playlist | Your own list of recordings for a talk or review. The recordings are not moved or copied |
| Group | A named section inside a playlist, for example "LAD stent — before & after" |
| Linked folder | A folder on the computer added to a playlist. New files saved there appear in the playlist by themselves |
| Capture | A picture of one frame, saved next to its video |
| Export folder | One folder that holds a teaching set: the videos and pictures, arranged like your playlists, plus files with your notes, bookmarks and playlists. Copy the whole folder to another computer |
| Projector window | A clean second window that shows the picture, for the projector or a second screen |
| Click / right-click | Press the left / right mouse button once |
| Ctrl + D | Hold the Ctrl key and press D |

## 1. Installing and opening the app

### Install

1. Download the **ECM Player** installer (a file such as `ECM.Player.0.1.0.exe`) from the **Releases** page of the project on GitHub.
2. Double-click it. Windows may show **"Windows protected your PC — Unknown publisher"** because the installer is not yet signed by a commercial certificate authority. Click **More info**, then **Run anyway**.
3. Choose the install folder if you wish, keep the desktop and Start menu shortcuts ticked, and click **Install**.
4. To update later, run the newer installer over the old one. It keeps all your notes, bookmarks and playlists. Uninstalling also keeps them.

ECM Player needs Windows 10 or Windows 11 (64-bit).

### Tell the app where your recordings are

The app reads patients from your **source folders**. You can have as many as you like, for example one on the computer and one on a USB drive. The first time you open the app, the **Sources** panel opens on the left and says **"No source folders yet."**

1. Click **Sources** in the side menu (it is open the first time).
2. Click **Add folder…** and choose a folder that holds your patient folders. The app looks through it straight away, and its patients appear under **Search**.
3. To add another place, click **Add folder…** again. Patients from every source are listed together.

Each source shows its folder name and, under it, its full path (hidden like a patient name while **Hide patient names** is on). A folder that is already a source, a folder inside one, or a folder that holds one can't be added; a short message says why.

<img src="../docs/screenshots/45-sources.png" alt="The Sources panel with one source folder" width="100%">

*Picture 1 — The Sources panel: your source folders, with Add folder… at the bottom.*

**Removing a source.** Click **✕** on its row. Its patients leave the list at once (a patient who also has visits in another source stays, with just those visits). Nothing is deleted: not your files, and not your notes, bookmarks or drawings. Click **Undo** on the message straight away, or add the same folder again later, and its patients come back. Recordings you imported (section 15) or added from the computer never depend on a source, so they always stay.

**If a source can't be read** (for example its USB drive is unplugged), a rescan still looks through the other sources and a message names the one it could not read. Its patients stay in the list. They also stay when a different USB drive is plugged in under the same letter.

**How your folders should be named.** The app finds patients by folder name, in the form `ID_code_NAME_YYYYMMDD`, for example `204817_26_ALVAREZ MARIA_20261209`. Such a folder can sit directly in a source folder, or inside day folders named like `09-12-2026`; you can also choose one such patient folder as the source itself. Videos (`.mp4`, `.avi`, `.mov`, `.mkv`, `.webm`) and pictures (`.jpg`, `.png`, `.bmp`, `.tif`) inside it are added. A sub-folder called `images` is read too. Your files are never moved or changed. After adding files, click the **refresh** button next to "Find a patient" (or in the Sources panel) to look through every source again. The same click takes recordings that are no longer there off the list.

**If you delete recordings from a source folder** (in Windows Explorer, for example), they leave the patient list by themselves the next time you return to the app or start it. A patient or visit whose folder is still there stays in the list with 0 items; it leaves when the folder is gone. If a missing recording has notes, a bookmark, drawings or a place in a playlist, or a missing patient is bookmarked, the app asks once what to do with that work:

- **Keep** (also <kbd>Esc</kbd>) stores it, hidden. When the file is back in its folder, the recording returns to the list with all its work.
- **Delete permanently** removes the notes, bookmarks, drawings and playlist entries for good.

<img src="../docs/screenshots/46-missing-files.png" alt="The question about a missing recording with saved work" width="100%">

*Picture 2 — The app asks what to do with the saved work of a missing recording.*

Until the file is back, the missing recording and its work are hidden everywhere, also before you answer: the patient list, Bookmarks, Video notes, Search everything, the compare window, playlists (with their counts and **Play all**) and exports. A recording that is open in the player keeps showing its bookmark and notes until you open another one.

The app never deletes a file in your source folders. Nothing leaves the list because a drive is unplugged. A renamed file counts as a missing one, plus a new one after the next refresh.

### The main screen

<img src="../docs/screenshots/01-main-screen.png" alt="The main screen of the Video Player" width="100%">

*Picture 3 — The main screen with a recording open.*

1. **Main tabs** (top left): Video Player (watch), Playlists Manager (organise), Converter (make copies).
2. **Search everything, projector, Import, Export and Settings** (top).
3. **Side menu** (far left): Search, Sources, Bookmarks, Video notes and Lists. The small number shows how many you have. **Setup** at the bottom opens Settings.
4. **Side panel:** shows what you picked in the side menu. Click the side-menu item again to hide it and give the video more room.
5. **Header:** the kind of recording, the patient's name and the file name.
6. **Video:** the recording itself. The green text shows the patient ID, frame number, frame rate and zoom. When you move the mouse over the video, its buttons appear in the bottom-right corner.
7. **Play bar:** play and pause, the time line, the time, and repeat.
8. **File list** (right): every recording in this patient's folder, with filters at the top. Click one to play it. The **›** arrow hides it.
9. **Status bar** (bottom): the folder of the open recording, and a reminder of the main keys.

**First-time tips.** The first time you open the app, three short tips point to the main controls: Search everything, the side menu, and Import and Export. Click **Next** to read them or **Skip tips** to close them. You can see them again in Settings › General › **Show tips again**.

<img src="../docs/screenshots/02-first-run-tip-1.png" alt="The first of the three first-time tips" width="100%">

*Picture 4 — The first of the three first-time tips.*

**Continue where you left off.** Next time you open the app, it offers to go back to the last video at the same moment. Click **Continue**, or **Start fresh**. You can turn this off in Settings › Playback.

<img src="../docs/screenshots/03-continue.png" alt="The Continue where you left off message at the bottom right" width="100%">

*Picture 5 — The "Continue where you left off?" message.*

## 2. Finding a patient

Type part of a name, a patient ID, a visit date or a folder name in the search box, then click the recording you want. Patients from all your source folders are searched together.

1. Click **Search** in the side menu (it is open when the app starts).
2. Type part of the patient's name or ID, for example `chen` or `2109`. You can also type a visit date, such as `2026-12-09`, or part of a visit folder's name. The list shrinks as you type. (While names are hidden, search by ID, date or the rest of the folder name.)
3. Click a patient to open their visits. Click a visit date (for example *2026-12-09 · 3 files*) to see its recordings.
4. Click a recording. It starts in the player, and the patient's folder appears in the file list on the right.

<img src="../docs/screenshots/04-search-chen.png" alt="Searching for the ID 2109" width="100%">

*Picture 6 — Searching for "2109". The list shows only matching patients.*

**Only one source.** With two or more source folders, a second box with a folder icon appears under the search box, set to **All sources**. Click it and choose a source to list only the visits found in it (and only the patients who have such visits); choose **All sources** to see everyone again.

If the list says **"Add a source folder in Sources, then Rescan."**, no patients have been found yet: see section 1.

**Labels.** Each recording has a coloured label: teal **ECHO**, purple **CATH**, gold **IMG** (still picture), a grey-blue **VIDEO** for a video that has no type yet, a gold **CAPTURE** (a frame you saved) and a green **CONVERTED** (a copy made by the Converter).

**Setting Echo or Cath.** New recordings start as **VIDEO** or **IMG**. To mark one, **right-click** it in the file list and choose **Echo**, **Cath** or **Unclassified**. The Echo / Cath filters use this.

<img src="../docs/screenshots/44-file-type-menu.png" alt="Right-click menu in the file list: Set study type" width="100%">

*Picture 7 — Right-click a recording to set its type.*

**Filters.** The file list on the right has two rows of buttons. The top row picks **All**, **Echo** or **Cath**; the row under it picks **All**, **Images** (still pictures) or **Videos**. Pick one from each row and they work together: for example **Echo** + **Images** shows only echo still pictures. When a filter hides some files, a line says, for example, "Showing 1 of 4"; click **Clear filters** to see everything again.

<img src="../docs/screenshots/05-filters-echo-images.png" alt="Echo and Images filters applied" width="100%">

*Picture 8 — Echo + Images: only the echo still pictures are shown.*

**Search everything (Ctrl + K).** Click the **Search everything** box at the top, or press <kbd>Ctrl</kbd>+<kbd>K</kbd> on any screen (not while a dialog is open). Type part of a name, an ID, a date, words from a note, or a playlist name. A bookmark is found by its reminder, its patient or its file. The results are grouped into **Patients**, **Files**, **Video notes**, **Bookmarks** and **Playlists**. Click a result, or use <kbd>↑</kbd> <kbd>↓</kbd> and <kbd>Enter</kbd>. **Esc** closes it.

<img src="../docs/screenshots/06-search-everything.png" alt="Search everything for teach" width="100%">

*Picture 9 — Search everything, looking for "teach": a bookmark and a playlist.*

**Bookmark ribbon.** The small ribbon at the right of a patient or recording bookmarks it (see section 9).

## 3. Playing a recording

Click the round **Play** button under the video, or press <kbd>Space</kbd>. Press it again to pause.

**The play bar, left to right**

- **Play / Pause** (<kbd>Space</kbd>).
- **Time line.** Click anywhere on it, or drag the white dot, to jump to that moment. Small pink marks are your video notes; click one to jump to it.
- **Time.** The current time and the total length, for example `00:02.20 / 00:09.00`. For a still picture it says "Still image".
- **Repeat** (<kbd>R</kbd>). When it is lit, the video starts again from the beginning when it ends. While Repeat is lit, **Previous file** and **Next file** arrows appear to its right. They (or <kbd>Ctrl</kbd>+<kbd>←</kbd> / <kbd>→</kbd>) open the neighbouring file in the file list and keep playing or paused as before. During Play all they move through the playlist instead.

**When a video ends with Repeat off.** What happens is set in Settings › Playback under **After a video ends**: **Stop**, **Loop**, **Next** (the next file in the patient's folder; the usual choice) or **Random**. A picture reached this way stays for the time set under **Pictures during auto-advance** (Skip, or 3, 5, 8 or 10 seconds). Nothing moves on while a window is open, while you are typing, or after you step or drag to the end of a video yourself.

**Videos the app has to prepare first.** Some videos (most `.avi`, `.mov` and `.mkv` files, and some MP4s) can't be played as they are. The first time you open one, the app makes a playing copy of it, which can take a moment; after that it opens at once. This playing copy has no sound. Your original file keeps its sound, and the Converter keeps it too unless you tick **Strip audio**.

**One frame at a time**

- Press <kbd>→</kbd> for the next frame and <kbd>←</kbd> for the previous one. Hold <kbd>Shift</kbd> to jump one second.
- Or turn the **mouse wheel** over the video: one notch = one frame, with <kbd>Shift</kbd> = 10 frames. You can turn this off in Settings › Playback.
- Every recording moves at its own true speed (for example 30, 50 or 60 frames each second), so each step is exactly one frame.

**Stop** (<kbd>S</kbd>) pauses and goes back to the start. Playback speed (0.25× to 2×) is in Settings › Playback. The speed also applies to both sides of a compare and to the projector.

**The file list on the right**

- At the top it says **Patient folder** and the patient's name, with an arrow that hides the list.
- Click any picture (thumbnail) to play that recording. The one playing has a blue frame and a ▶ mark.
- The buttons under the name change the layout (one column, two columns or a list) and the size (small, medium or large pictures). Under them are the two filter rows.
- In one or two columns each picture shows its label at the top left and its length, or "Picture", at the bottom right. A file without a picture shows "No preview" and its name. Point at any of them to see the file name. In the list each line shows the file name with the date, length and frames per second.
- Hold <kbd>Ctrl</kbd> and click two thumbnails, then click **Compare** to show them side by side (section 7).
- You can put the file list on the left of the video in Settings › General.

<img src="../docs/screenshots/07-file-list-large.png" alt="File list shown as a list with large pictures" width="100%">

*Picture 10 — The file list as a list with large pictures.*

**What the file list shows.** It shows the folder of the patient you clicked. Open a playlist, a group or a linked folder in the **Lists** panel and it shows just those files, with a link at the top to go back to the patient folder.

## 4. Looking closely

Move the mouse over the video and a row of buttons appears in its bottom-right corner. These change only what you see on screen, never the recording itself. (While comparing, the compare toolbar takes their place; the projector button is in the top bar, section 13.)

| Button | What it does | Key |
| --- | --- | --- |
| Magnifier | Zoom in | Z |
| Two boxes | Compare with another recording (section 7) | Ctrl + D |
| Pen | Draw on the video (section 6) | D |
| Camera | Save this frame as a picture (section 5) | C |
| Sun | Brightness and contrast | – |
| Corners | Full screen | F |

**Zoom**

1. Click the magnifier (or press <kbd>Z</kbd>). A short help line appears.
2. Click on the part you want to see bigger. Each click zooms in more.
3. Or drag a box around an area to fill the screen with it.
4. To move around, hold the <kbd>Space</kbd> bar and drag. To zoom out, right-click, or hold <kbd>Alt</kbd> and click.
5. Press <kbd>Esc</kbd> or click the magnifier again to go back to normal.

While zoomed, the **− / +** box at the top shows how much (for example 200%). The small map in the corner shows which part you are looking at. You can also hold <kbd>Ctrl</kbd> and turn the mouse wheel.

<img src="../docs/screenshots/08-zoom.png" alt="Zoomed in with the small map in the corner" width="100%">

*Picture 11 — Zoomed in, with the small map showing where you are.*

**Brightness and contrast.** Click the sun to open two sliders. Drag the top one for brightness and the bottom one for contrast. **Reset** puts both back to normal.

<img src="../docs/screenshots/09-brightness.png" alt="Brightness and contrast sliders" width="100%">

*Picture 12 — The brightness and contrast sliders.*

**Full screen.** Press <kbd>F</kbd>, double-click the video, or click the corners button. The side panels hide and the video fills the window. While comparing, full screen shows both sides with the compare toolbar and the play bar. Press <kbd>F</kbd> or <kbd>Esc</kbd> to come back.

<img src="../docs/screenshots/10-full-screen.png" alt="Full screen" width="100%">

*Picture 13 — Full screen.*

## 5. Saving a picture of a frame

Pause on the frame you want and press <kbd>C</kbd> (or click the camera button on the video). The picture is saved at once.

1. Pause the video on the right frame. Use <kbd>←</kbd> and <kbd>→</kbd> to get it exact.
2. Press <kbd>C</kbd>.
3. A green message says where the picture was saved. Click **Undo** within a few seconds if you did not mean to save it.
4. The new picture appears in the visit's file list with a gold **CAPTURE** label and the frame number.

<img src="../docs/screenshots/11-capture-saved.png" alt="The Saved message with its Undo button" width="100%">

*Picture 14 — The "Saved" message with its Undo button, and the new capture in the file list.*

By default the picture is saved next to the video, named after it with the frame number (for example `Parasternal long axis_f110.png`). If you prefer all pictures in an `images` folder inside the visit folder, turn on **Save pictures in the images folder** in Settings › General. Recordings on a CD always save into the images folder, because a CD cannot be written to.

If you are playing a playlist, the new picture is also added to the playlist, right after its video.

## 6. Drawing on the video

Press <kbd>D</kbd> (or click the pen button on the video) and draw straight onto the picture to point things out. The video keeps playing while you draw, and the projector shows every line as you draw it.

<img src="../docs/screenshots/12-draw.png" alt="Drawing mode with an arrow, a circle, a line and a text label" width="100%">

*Picture 15 — Drawing mode: an arrow, a circle, a line and a text label.*

**The drawing toolbar** is the narrow column on the left of the video. From top to bottom:

| Button | What it does | Key |
| --- | --- | --- |
| ✕ | Close the toolbar. Your drawings stay on screen | Esc |
| Pen | Freehand, straight line or arrow | 1, 2, 3 |
| Circle | Circle (oval) or rectangle | 4, 5 |
| T | Text label | 6 |
| Target | Red laser pointer that follows the mouse and fades away | 7 |
| Eraser | Rub out a drawing, or clear them all | 8 |
| Coloured dot | Pick a colour | – |
| Small dot | Pick a line thickness | – |
| Arrows | Undo / redo | Ctrl + Z / Ctrl + Y (or Ctrl + Shift + Z) |
| Green camera | Save the frame with your drawings as a picture | Ctrl + S |

**To draw**

1. Click a tool button, or press its number. Buttons with a tiny mark open their other tools to the side; click the one you want.
2. Pick a colour and thickness.
3. Press and drag on the video. Hold <kbd>Shift</kbd> to draw a perfect circle or square.
4. Made a mistake? Press <kbd>Ctrl</kbd>+<kbd>Z</kbd>, or use the eraser.

**To add a label**

1. Choose **T** (or press <kbd>6</kbd>), then click where the label should go.
2. Type the words and press <kbd>Enter</kbd>.
3. To change a label, click it. To move it, drag it.

<img src="../docs/screenshots/13-text-label.png" alt="Typing a text label on the video" width="100%">

*Picture 16 — Typing a text label on the video.*

**Good to know**

- The laser pointer is always red, so it is easy to see.
- Drawings belong to the recording on screen. When you open another recording they are cleared, so save a picture first (green camera) if you want to keep them.
- After you save a new picture with drawings, **Undo** removes it again for a few seconds. The drawings stay on screen.
- A saved drawing stays re-editable: when you open that picture again, the drawings can be changed, and the picture opens with the brightness and contrast it was saved with.
- After you close the toolbar, a small box shows how many drawings are on screen, with buttons to save or clear them.

## 7. Comparing two recordings side by side

Compare shows two recordings next to each other, for example before and after a stent, or the same view in two patients.

1. Open the first recording. It will be on the left.
2. Press <kbd>Ctrl</kbd>+<kbd>D</kbd> (or click the two-boxes button on the video). The **Compare side by side** window opens.
3. Find the second recording. On the left of the window, **Look in** offers **Suggested** (the same patient on other dates, and what you opened recently), **Playlists**, **Patients** and **This PC**. Or type in the search box at the top: it looks at names, IDs, dates, words in notes and folder names. The **Echo / Cath** and **Images / Videos** buttons narrow the pictures down.
4. Click a picture to see it in the preview on the right. It plays there and warns you about differences, such as a different frame rate or a different type of study. Double-click it, press <kbd>Enter</kbd>, or click **Compare side by side**.

<img src="../docs/screenshots/14-compare-chooser.png" alt="Choosing the recording for the right side, with a preview and warnings" width="100%">

*Picture 17 — Choosing the recording for the right side. The preview warns about a different frame rate.*

**A file that is not in the app yet.** Choose **This PC**, then click **Browse this PC…** for the normal Windows window, or drag a file from Windows Explorer onto the window. When you close compare (or the app), the app asks whether to add the file to a patient (and, if you like, to a playlist); the file itself stays where it is. To let the search box look in your own folders too, click **Choose folders…** once and tick the folders. If they hold more than the search looks through, the window says so.

<img src="../docs/screenshots/15-compare-this-pc.png" alt="The This PC page of the compare chooser" width="100%">

*Picture 18 — Choosing a file from this computer.*

Another way: in the file list, hold <kbd>Ctrl</kbd>, click two thumbnails, then click **Compare**.

<img src="../docs/screenshots/16-compare.png" alt="Two recordings side by side" width="100%">

*Picture 19 — Two recordings side by side, with one play bar under both.*

**The compare toolbar above the two pictures**

While comparing, one row of buttons above both pictures takes the place of the buttons on the video. Each picture has its own heading (label, file name, **Left** or **Right**) and shows its frame number at the top and its time at the bottom. One play bar sits under both.

- **Linked / Unlinked** (<kbd>L</kbd>). Linked: one Play button runs both, keeping the same time gap between them. The text beside the buttons shows that gap, for example "Offset +0.00 s". To set it, unlink, line the two sides up and link again.
- **Unlinked:** the play bar below drives the left side, and the right side gets its own small play bar.
- **Repeat** is on when compare opens, so both videos loop. Press <kbd>R</kbd> to turn it off. The **Previous file** and **Next file** arrows change the left side.
- **Swap** changes left and right. The small two-arrows button in the right picture's heading opens the chooser again to pick a different recording for the right side.
- **Active side.** The side with the blue border is the one your keys act on. Click a side, or press <kbd>[</kbd> for left and <kbd>]</kbd> for right.
- **Magnifier, sun and Draw** work on the active side. Each side keeps its own drawings.
- **C** saves the active side's frame; **Both** saves the two sides together as one picture (<kbd>Shift</kbd>+<kbd>C</kbd>).
- **The projector** shows both sides.
- **✕ Close compare** (or <kbd>Esc</kbd>, or <kbd>Ctrl</kbd>+<kbd>D</kbd> again) goes back to one recording.

## 8. Video notes

A video note marks one exact moment in a recording with your own words, such as "MV leaflet tip".

1. Pause on the moment you want.
2. Press <kbd>B</kbd>, or open **Video notes** in the side menu and click **+ Add note at …** at the bottom.
3. Type your note in its box. It saves as you type.

<img src="../docs/screenshots/17-video-notes.png" alt="The Video notes panel" width="100%">

*Picture 20 — Video notes for the open video. The pink marks on the time line are notes.*

- **Jump to a note:** click its pink time (for example 00:01.92), or click its mark on the time line.
- **Move a note** to the frame on screen now: click **Move here** on the note.
- **Delete a note:** click **✕**. A message lets you undo it for a few seconds.
- **This video / All videos:** show notes for the open recording only, or for every recording, grouped by patient. Notes on videos whose patient is not listed (only in a linked folder, or from a removed source) are grouped under **Not in the patient list**.
- **By time / Newest:** change the order. The search box finds words in any note.

Pictures have no frames, so notes are for videos only. Notes travel with exported teaching sets.

## 9. Bookmarks

Bookmarks keep the patients and recordings you come back to often one click away.

- **Add:** click the small ribbon next to a patient or recording in the search list. Or open **Bookmarks** in the side menu and click **+ Patient** or **+ File** at the bottom to bookmark what is open now.
- **Open:** click a bookmark's name in the Bookmarks panel.
- **Add a reminder:** type in the box under the bookmark, for example "Recheck stent in 3 months".
- **Remove:** click **✕** on the bookmark, or click the ribbon again. You can undo for a few seconds.
- **Sort:** the button at the top changes the order (**Newest** / **A–Z**). The search box finds bookmarks by name or reminder.

<img src="../docs/screenshots/18-bookmarks.png" alt="The Bookmarks panel with one patient and one file" width="100%">

*Picture 21 — The Bookmarks panel with one file and one patient.*

## 10. Playlists in the Video Player

A playlist is your own list of recordings for a talk, a teaching session or a follow-up review. Adding a recording to a playlist does not move or copy it.

A playlist can hold three kinds of things, in any mix:

- **Single recordings** from any patient.
- **Groups:** your own named sections, such as "LAD stent — before & after".
- **Linked folders:** a whole folder from the computer, shown with a gold folder icon and a **LINKED** label. Its subfolders open like a tree. New files saved in that folder appear in the playlist by themselves.

**Using a playlist**

1. Click **Lists** in the side menu.
2. Click a playlist to open it. Sort the list **A–Z** or **Newest first** with the buttons at the top.
3. Click the green **Play all** button to play it from the top (section 12), or click any item to play just that one. The file list on the right now shows the playlist; the link at its top returns to the patient's own files.

<img src="../docs/screenshots/19-lists.png" alt="The Lists panel with Teaching cases open" width="100%">

*Picture 22 — The Lists panel with "Teaching cases" open: single files, a group and a linked folder.*

**The buttons under the list**

| Button | What it does |
| --- | --- |
| **+** | New playlist. Type its name and press <kbd>Enter</kbd> |
| Folder | New playlist from a folder on the computer |
| Bin | Delete the playlist (the recordings themselves are kept) |
| **+ Add current video** | Add the recording on screen to the open playlist (<kbd>P</kbd>) |

Each item has arrows to move it up or down, and **✕** to take it out (the recording itself is not deleted). A group also has a **+** to add the video on screen into it.

**Quick ways to add a recording:** drag a thumbnail from the file list onto a playlist's name, or press <kbd>P</kbd> while it plays.

Before deleting, the app asks you to confirm. Straight after, an **Undo** button brings the playlist back.

## 11. Building playlists in the Playlists Manager

The **Playlists Manager** tab is the big, comfortable place to build and arrange playlists. Your playlists are on the left; the one you click opens on the right.

<img src="../docs/screenshots/22-playlists-manager.png" alt="The Playlists Manager with Teaching cases open" width="100%">

*Picture 23 — The Playlists Manager with "Teaching cases" open.*

**On the left:** **+ New playlist**, **New playlist from folder…** and **Export…**. Under them, all your playlists with how many videos each holds and their total playing time.

**On the right, at the top:** the playlist's name, **Rename**, **Delete** and the green **Play all** button (section 12). Under them, **+ Group** and **+ Linked folder…**.

**Right-click a playlist** for **Export…**, **Rename** and **Delete**. You can also select a playlist and press <kbd>F2</kbd> to rename it or <kbd>Delete</kbd> to delete it.

<img src="../docs/screenshots/20-playlist-menu.png" alt="The right-click menu on a playlist" width="100%">

*Picture 24 — The right-click menu on a playlist.*

Before deleting, the app asks you to confirm. The recordings themselves are always kept.

<img src="../docs/screenshots/21-delete-playlist.png" alt="Confirming a playlist delete" width="100%">

*Picture 25 — Confirming a playlist delete.*

**Arranging items**

- The **↑ ↓** arrows move an item up or down. You can also drag an item: drop it between two others to move it there (a green line shows the place), or on the name of a group to put it inside.
- **✕** takes it out of the playlist, with **Undo** on the message that follows. The recording itself is not deleted.
- **⇤** moves an item out of its group, to the end of the playlist. Dropping it on the empty space below the last item does the same.
- A file no longer in the library shows as **Missing file**, so you can remove it.
- Click the small arrow in front of a group or folder to open or close it.
- Files inside a linked folder follow the folder, so they have no arrows of their own.

**Adding single recordings**

1. Click **+ Add videos** at the bottom of the list.
2. Type a patient name, ID or title to find recordings, or open a patient with the arrow beside the name.
3. Tick the recordings you want (tick a patient to take all of theirs). Ones already in the playlist are greyed out.
4. Click **Add videos**.

<img src="../docs/screenshots/23-add-videos.png" alt="Choosing recordings to add" width="100%">

*Picture 26 — Choosing recordings to add.*

**Files that are not in the app yet.** Click **Browse files on disk…** at the bottom of the same window. In the Windows window, hold <kbd>Ctrl</kbd> to pick several files (or <kbd>Shift</kbd> for a run of files), then click **Add**. The files join the library and are added to the playlist. They stay where they are on the computer.

**Making a group.** Click **+ Group** and type a name, for example "Before and after". Use the **+** on the group to choose recordings for it, or drag recordings onto it.

**Linking a whole folder**

1. Click **+ Linked folder…** (or **New playlist from folder…** on the left).
2. The Windows window opens. Go to the folder, click it once, and click **Select folder**.
3. The app tells you how many videos, pictures and patients it found, and how many are already in the library. Click **Add to "…"** to add it to this playlist, or **New playlist** to make a new playlist from it. **Change…** picks a different folder.

<img src="../docs/screenshots/24-linked-folder.png" alt="What the app found in the chosen folder" width="100%">

*Picture 27 — What the app found in the folder.*

From then on, anything saved into that folder appears in the playlist automatically. The round arrow button on a linked folder looks again right now.

## 12. Play all

**Play all** plays a whole playlist from top to bottom by itself, which is handy for a talk or a slideshow of cases.

1. Open the playlist in the Playlists Manager (or the Lists panel).
2. Click the green **Play all** button.
3. A bar appears above the video. It shows the playlist name and which item is playing, for example "Playing: Teaching cases · 1 of 6".

<img src="../docs/screenshots/25-play-all.png" alt="Play all running" width="100%">

*Picture 28 — Play all running. The bar above the video has previous, next and Stop buttons.*

- Videos play to the end, then the next item starts.
- Still pictures stay on screen for a few seconds (5 by default; change it in Settings › Playback under **Play-all picture duration**).
- The buttons on the bar are **previous**, **next** and **Stop**.
- Clicking any other recording, or opening Compare, stops Play all.
- Starting Play all turns **Repeat** off and closes Compare. (If the right side has unsaved drawings, you are asked first.) Press <kbd>R</kbd> during Play all to keep one video looping, and again to go on when it ends.
- Play all goes on to the next item even when **After a video ends** in Settings is **Stop** or **Loop**.
- Files that are not available (for example on an unplugged USB drive) or can't be played are skipped, and the app tells you how many.

**Dropping files to play them.** Drag recordings or folders from Windows Explorer onto the ECM Player window:

- **One file** opens straight away and loops (Repeat is turned on).
- **Several files** play one after another in the order you dropped them, with the same bar: "Playing: Dropped files · 1 of 3", with previous, next and Stop.
- **A folder of recordings** (a visit folder, or any folder of videos and pictures) plays its files in name order, and the bar shows the folder's name. Its files join your library, but the folder is not added to Sources.
- **A folder that holds patient folders** is not played: it is added to Sources and searched, its patients appear in the list, and a message says "Added to Sources". If it is already a source, lies inside one, or holds one, a message says so and nothing changes.
- **An export folder** (one with `export.json`) opens Import instead (section 15).
- Files that are new to the app join the library for good, as **Browse files on disk…** does; files already in it are simply opened. Anything that can't be played (for example a text file or an empty folder) is named in one message, and the rest still play.
- If you have unsaved drawings on screen, you are asked first (Save, Discard or Cancel); Cancel starts nothing.
- "Reading what was dropped…" stays on the screen until the app is ready. If you drop something else meanwhile, the newest drop that can be played takes over. If a dialog is open when the app is ready, nothing starts: close it and drop again.

## 13. Projector and hiding patient names

**Showing on a projector**

1. Connect the projector or second screen as usual.
2. Open a recording, then click the **screen button in the top bar** (or press <kbd>U</kbd>). A second window opens. The button stays lit while it is open.
3. Drag that window onto the projector screen, then double-click it to fill the screen.

<img src="../docs/screenshots/26-projector.png" alt="The projector window" width="100%">

*Picture 29 — The projector window: the picture and your drawings, with a slim header line.*

The projector copies what you see: the playing video, zoom, brightness, drawings and the laser pointer as you make them, and both sides in Compare. A slim header line shows the kind of recording, the patient and the file name (the patient is shown as "Patient #…" when names are hidden). Menus and lists are never shown on it.

- **Change files:** just open the next one. The window stays open and switches to it.
- **Blank the projector:** press <kbd>K</kbd>, or click the crossed-out screen button that appears in the top bar, left of the projector button, while the projector window is open. The projector goes black while you look for the next case, and stays black as you change files. The crossed-out button is amber while it is blank. Press <kbd>K</kbd> or click it again to bring the picture back.
- **Close the projector window:** click the screen button again, press <kbd>U</kbd>, or close the window itself. It also closes when you close ECM Player.
- If nothing opens, the computer may be blocking pop-up windows. Allow them for ECM Player.

<img src="../docs/screenshots/26b-projector-blank.png" alt="The main window with the projector blanked" width="100%">

*Picture 30 — While the projector is blank, the crossed-out screen button in the top bar is amber.*

**Hiding patient names**

Before teaching or sharing your screen, turn on **Hide patient names by default** in Settings › General.

- Names are replaced by "Patient #" and the ID everywhere in the app and on the projector.
- Folder names that contain a patient's name are hidden too. Ordinary folder names such as "echo" or "images" stay.
- It also ticks **Hide patient names** for you in Export (section 14) and **De-identify copies** in the Converter (section 17), also when that tab is already open. You can untick De-identify copies again; conversions already in the queue keep the setting they were started with.
- A reminder, video note, playlist name or group name that contains a patient's name shows it hidden too. To see and change the real text, click the box, or press <kbd>Enter</kbd> in it; it is hidden again when you leave the box. Searches find only what is shown, so typing a hidden name finds nothing.
- Turning it on or off empties the patient, bookmark and note search boxes.
- If the app can't read your settings when it starts, it hides names until it can.
- Turn it off again in the same place.

**What it does not hide.** On screen and on the projector, patient IDs and study dates stay visible. Text burned into the picture itself (such as a name strip from the scanner) is never hidden, even in exports. Check these before you show or share a recording outside your team.

<img src="../docs/screenshots/27-hide-names.png" alt="The app with patient names replaced by Patient numbers" width="100%">

*Picture 31 — The app with patient names hidden.*

## 14. Sending a teaching set to another computer (Export)

Export saves the playlists you choose into **one folder** that you can copy to a USB stick or a shared drive. The folder holds the original videos and pictures, arranged like your playlists and unchanged (except for hidden names, step 5), plus files with your notes, bookmarks, annotations and playlists (`export.json` and others) and a plain `summary.txt` you can read.

1. Click **Export…** at the top right (or right-click a playlist and choose **Export…**).
2. **Playlists to export:** tick one or more playlists.
3. **Contents:** every group, linked folder and file of the ticked playlists has a tick box. Untick anything you want to leave out; unticking a group or folder unticks everything inside it.
4. **Your data:** video notes, bookmarks and annotations (pictures saved with your drawings). Untick a type to leave it out. Tags and player view settings are not part of exports yet.
5. **Hide patient names:** turn it on before sharing outside your team. Names become Patient 01, 02… and folder names P01, P02…. A patient's name or ID written in video note or bookmark text is replaced by "Patient" too, but only names and IDs of patients in your library are found, so still check the text. Names stored inside the video and picture files (titles, comments, camera details) are removed from the copies too, without changing the picture or the sound; your own files stay as they are. A file this can't be done for is left out, and is listed on the result screen and in `summary.txt`. Text that is part of the picture itself, such as a name the echo machine drew on the screen, is **not** removed, and neither is anything a machine hid inside the compressed video itself, so look at the recordings before you share them. While Hide patient names is on in Settings, this box is always ticked.
6. Under **Save to**, choose the place with **Browse…** and check the **Folder name**.
7. Check the numbers along the bottom (playlists, files and total size), then click **Export**.

<img src="../docs/screenshots/28-export.png" alt="The Export window" width="100%">

*Picture 32 — Exporting a playlist: playlists on the left, contents below, your data underneath, and a preview of the files on the right.*

**If the Export button is grey,** the line beside it says why, for example "Nothing ticked to export", "Choose where to save it" or a message about free space. When the export names three or more patients, you must tick a box confirming that the drive is kept safe, or turn on Hide patient names. If a folder with the same name is already there, the new export gets "(2)" added to its name, so nothing is overwritten.

**A file in two playlists** is copied into each playlist's folder, so every folder is complete on its own. When the export is done, copy the **whole folder** to the other computer.

**A ticked file that is missing on this computer** (moved, renamed or on an unplugged drive) is left out, and `summary.txt` lists it. The rest of the export imports normally.

**If the export fails** (for example, the drive is full), its unfinished folder is removed, so nothing half-written is left on the drive.

<img src="../docs/screenshots/29-export-done.png" alt="Export finished" width="100%">

*Picture 33 — Export finished: the number of files, their size and where they were saved.*

## 15. Receiving a teaching set (Import)

Import opens an export folder made on another computer and adds everything in it to your app, arranged exactly as it was.

1. Click **Import…** at the top right, or drag the export folder from Windows Explorer onto the ECM Player window. (Dropped recordings and other folders are played instead; see section 12.)
2. Click **Browse…** and pick the export folder (the one that contains `export.json`).
3. The app checks every file in the export. You see "All files verified" and what the export holds. If a file is damaged, a red message names it; the rest still import. An export made by an early version of the app holds no checksums: its files are imported, but the app says they "could not be verified". Click **Continue**.

<img src="../docs/screenshots/30-import-verified.png" alt="An export folder after it was checked" width="100%">

*Picture 34 — The export has been checked.*

4. Under **Copy files to**, keep the suggested folder or pick another with **Change…**. Keep this folder after importing; the videos stay there.
5. Leave **Apply view settings from the export** ticked to use the sender's zoom, brightness and contrast, when the export has them.
6. Click **Import**.

<img src="../docs/screenshots/31-import-choices.png" alt="Choices when a playlist with the same name exists" width="100%">

*Picture 35 — Choices when a playlist already exists.*

**If something already exists** the app asks before importing:

- **A playlist with the same name:** **Merge** (add only the new items) or **Keep both** (import it under a new name).
- **A patient ID used with a different name:** say whether it is the **same patient** (**Merge into** that patient) or a different patient (**Keep both**). You must choose for each such patient before **Import** works. When you import the same export again, the app does not ask again: it says which patient it uses.

Importing the same export again never replaces a picture that has drawings in your app: your version stays.

7. When it is done, a summary lists what was added. Files that were left out, because they are damaged, can't be read, are missing from the export or of a kind the app does not keep, are counted and named. So are pictures whose editable drawings could not be read. It also says how many notes and bookmarks were left out because the export does not say which recording they belong to (early versions of the app), or because that recording was not imported. Click **Open playlist** to go straight to it, or **Done**.

<img src="../docs/screenshots/32-import-done.png" alt="Import complete" width="100%">

*Picture 36 — Import complete.*

## 16. When the app can't find files

Imported recordings and linked folders stay in the folder they were copied to or linked from. If that folder is moved, renamed, or on a USB drive that is unplugged, the app shows **Imported folder not found** or **Linked folder not found**.

1. Plug the drive back in, if it was unplugged.
2. In the message, click the place where the folder is now. The app suggests matching folders it found nearby.
3. Click **Relink**. The recordings work again.

You can also do this later: Settings › Import & export lists every imported folder; a missing one has a **Locate…** button.

## 17. Converter: making smaller or easier-to-share copies

The **Converter** tab makes new copies of recordings: smaller ones for email, ones that play in PowerPoint, or compact copies of a hospital DICOM CD. Your originals are never changed.

<img src="../docs/screenshots/33-converter-empty.png" alt="The Converter, ready for sources" width="100%">

*Picture 37 — The Converter. Sources and settings are on the left; progress appears on the right.*

**Setting up (left side, top to bottom)**

1. **Source:** click **Add source…** and choose **Files…** (one or several videos, pictures or DICOM files) or **Folder or DICOM CD…** (everything in a folder or drive). Videos and pictures are added straight away; for DICOM you tick the series you want.
2. **Format:** leave it on **Same kind as input** (videos become MP4, pictures become PNG), or choose **MP4 (H.264)** (plays everywhere), **Smaller MP4 (H.265)**, **Lossless archive (MKV)**, **PNG sequence** (one file per frame), or **Single PNG still** (first frame).
3. **Preset:** how much to shrink the file (see the table).
4. **Strip audio:** tick to leave the sound out of the copies.
5. **De-identify copies:** tick to remove file names and details such as patient names and IDs from the copies. This does **not** cover names that are part of the picture itself, such as a name strip burned into the image.
6. **Save copies:** where the copies go. By default they go into the patient's own folder and appear in the app with a green **CONVERTED** label. Click **Change…** to pick another place, or **Reset** to go back to the default.

| Preset | Best for |
| --- | --- |
| Visually lossless (default) | Teaching, projector and compare. Looks the same as the original |
| Balanced | Everyday sharing between computers |
| Small for sharing | Email, messaging, slow USB sticks. The picture is made smaller (75% of its width and height) |
| Lossless archive | Shrinking DICOM CD copies without losing any detail |
| Custom | Your own quality, size and options |

<img src="../docs/screenshots/33b-converter-options.png" alt="The Converter's presets and options" width="100%">

*Picture 38 — Presets, Strip audio, De-identify copies and where the copies are saved.*

**Lossless archive (MKV).** For DICOM series only. The copy is an MKV video file that keeps every pixel of the picture as the app shows it. It is not a DICOM file: it holds no patient or study details, and PACS systems and DICOM viewers can't open it, so keep the original CD or files. PowerPoint and some players can't play it; choose MP4 for sharing.

**One file.** When you add a single file, the screen shows its details and a preview. Check the size estimate and click **Convert**. When it finishes, click **Open copy** to watch it, or **Show in folder**. The result is listed below the preview.

<img src="../docs/screenshots/34-converter-single.png" alt="Converting one file" width="100%">

*Picture 39 — One file: its details and a size estimate on the right, the Convert button at the bottom left.*

<img src="../docs/screenshots/35-converter-done.png" alt="A finished conversion" width="100%">

*Picture 40 — The finished copy, with Open copy and Show in folder.*

**Many files.** With several files the right side becomes a queue. Click **Start batch**. Two files convert at a time. Each line has buttons to pause, cancel or remove it. **Pause all**, **Cancel all** and **Clear finished** act on the whole queue. When the batch ends, its lines stay on the screen: a failed file shows the reason and a **Retry** button. If the app is closed in the middle, it offers to carry on next time. Each file then keeps the format, folder and De-identify choice it was started with. If you start a new batch instead, the app asks first, because the interrupted one can then no longer be resumed.

You can switch to another tab while you prepare or run a batch: the files you chose and the settings on the left stay as they are until you close the app.

<img src="../docs/screenshots/38-converter-batch-done.png" alt="A batch: two finished, two converting" width="100%">

*Picture 41 — A batch: two finished and two converting.*

**From a DICOM CD**

1. Put the CD in the drive, click **Add source…**, choose **Folder or DICOM CD…** and pick the drive.
2. The app lists each patient and their series on the disc. DICOM files in an ordinary folder, without a disc index (DICOMDIR), are listed the same way.
3. Leave **Copy the disc to this PC first** on for slow or scratched discs. While it copies, the percentage done is shown; **Stop copying** stops it and keeps your ticks.
4. Click **Add … series**, then **Start batch**.

The Converter reads series stored uncompressed, as RLE, as lossless JPEG or as ordinary JPEG. A series stored another way (for example JPEG 2000 or JPEG-LS) fails with a message that names its format; ask for the study in one of these, or open it in a DICOM viewer.

Many DICOM pictures hold more shades of grey than a screen shows, and say which of them to show (the window). Videos and PNG pictures use the window of the series' first file. The lossless archive keeps every shade, so it can look darker or flatter.

If the clips of a series were recorded at different speeds, a video format gives one copy per clip, each at its own speed. When the series starts, its line in the queue is replaced by one line per clip, such as "(clip 1 of 3)". A series recorded at one speed gives one copy, as do the PNG formats.

Keep the disc in the drive until its series are done. Before a series is converted, the app checks that all its files are there and belong to the same series and patient. If the disc was changed or files are missing, that line fails and nothing is saved; put the right disc back and click **Retry**.

## 18. Settings

Click the **gear** at the top right (or **Setup** in the side menu). Changes take effect straight away; close the window with **✕** or <kbd>Esc</kbd>.

**General**

| Setting | What it does |
| --- | --- |
| Source folders | How many folders the app reads patients from. **Manage…** opens the **Sources** panel, where you add and remove them (section 1) |
| Database | How many patients and recordings the library holds. **Rescan folders** looks through every source folder again for new and missing files |
| Text size | Makes everything on screen bigger (Small, Medium, Large) |
| File list panel position | Put the file list to the right or left of the player |
| Hide patient names by default | For teaching or screen sharing (section 13). Also pre-ticks the hide and de-identify options in Export and the Converter |
| Save pictures in the images folder | Off: pictures of frames are saved next to their video |
| Show first-run tips | **Show tips again** replays the three first-time tips |

<img src="../docs/screenshots/39-settings-general.png" alt="Settings, General" width="100%">

*Picture 42 — Settings › General.*

**Playback**

| Setting | What it does |
| --- | --- |
| Play-all picture duration | How long each still picture stays on screen: 3, 5, 8 or 10 seconds |
| After a video ends (while Repeat is off) | Stop, Loop, Next (play the next one in order) or Random |
| Pictures during auto-advance | Skip pictures, or show each for 3, 5, 8 or 10 seconds |
| Playback speed | 0.25×, 0.5×, 1× (normal) or 2× |
| Step frames with mouse wheel | Turn the wheel over the video to move frame by frame |
| Remember playback position | Offer to continue the last video next time you open the app |

<img src="../docs/screenshots/40-settings-playback.png" alt="Settings, Playback" width="100%">

*Picture 43 — Settings › Playback.*

**Import & export**

| Setting | What it does |
| --- | --- |
| Default export folder | Where new export folders are saved (**Browse…**) |
| Remember last export folder | Next export opens in the folder you used last |
| Default import folder | Where imported files are copied (you can change it each time) |
| Imported folders | Every set you imported. **Locate…** finds one whose folder went missing |

<img src="../docs/screenshots/41-settings-import-export.png" alt="Settings, Import and export" width="100%">

*Picture 44 — Settings › Import & export.*

**Keyboard & mouse shortcuts** lists every key and mouse action (the same list as section 20). Press <kbd>?</kbd> at any time to open it.

<img src="../docs/screenshots/42-settings-keyboard.png" alt="Settings, Keyboard and mouse shortcuts" width="100%">

*Picture 45 — Settings › Keyboard & mouse shortcuts.*

## 19. About the developer

ECM Player is developed by **Dr Rasika Kulasinghe**. Open the gear, then **About Developer**.

The window shows the ECM Player name and tagline, the developer's contact details (email and website, with buttons for social links), and a reminder that ECM Player is a review and teaching tool, not a clinical diagnostic device, and that all patient and assessment data stays on your computer: nothing in the app makes a network call.

<img src="../docs/screenshots/43-settings-about.png" alt="Settings, About Developer" width="100%">

*Picture 46 — Settings › About Developer.*

## 20. Keyboard and mouse shortcuts

You never need these, but they save time. The playing and picture keys work on the Video Player tab.

| To do this | Press |
| --- | --- |
| Play / pause | <kbd>Space</kbd> |
| Next / previous frame | <kbd>→</kbd> / <kbd>←</kbd> |
| Jump one second | <kbd>Shift</kbd>+<kbd>→</kbd> / <kbd>←</kbd> |
| Step frames with the mouse | Mouse wheel over the video (<kbd>Shift</kbd> = 10 frames) |
| Stop: pause and go back to the start | <kbd>S</kbd> |
| Repeat on / off | <kbd>R</kbd> |
| Previous / next file (Repeat on) | <kbd>Ctrl</kbd>+<kbd>←</kbd> / <kbd>→</kbd> |
| Full screen on / off | <kbd>F</kbd>, or double-click the video |
| Zoom on / off | <kbd>Z</kbd>, or <kbd>Ctrl</kbd>+mouse wheel |
| Zoom back out while zoomed | <kbd>Alt</kbd>+click, or right-click |
| Save a picture of the frame | <kbd>C</kbd> |
| Save both sides in Compare as one picture | <kbd>Shift</kbd>+<kbd>C</kbd> |
| Add a video note | <kbd>B</kbd> |
| Add the recording to the open playlist | <kbd>P</kbd> |
| Rename / delete the selected playlist or item | <kbd>F2</kbd> / <kbd>Delete</kbd> |
| Compare on / off | <kbd>Ctrl</kbd>+<kbd>D</kbd> |
| Pick two files to compare | <kbd>Ctrl</kbd>+click two thumbnails |
| Link / unlink the two sides | <kbd>L</kbd> |
| Make the left / right side active | <kbd>[</kbd> / <kbd>]</kbd> |
| Drawing on / off | <kbd>D</kbd> |
| Pick a drawing tool | <kbd>1</kbd> to <kbd>8</kbd> |
| Undo / redo a drawing | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd> |
| Save the frame with drawings | <kbd>Ctrl</kbd>+<kbd>S</kbd> |
| Projector window on / off | <kbd>U</kbd> |
| Blank the projector | <kbd>K</kbd> |
| Search everything | <kbd>Ctrl</kbd>+<kbd>K</kbd> |
| Show this list | <kbd>?</kbd> |
| Close a window or message | <kbd>Esc</kbd> |

## 21. Common questions

| Question | Answer |
| --- | --- |
| Windows says "Windows protected your PC" when I install | The installer is not signed by a commercial certificate authority. Click **More info**, then **Run anyway** |
| The list says "Add a source folder in Sources, then Rescan." | Click **Sources** in the side menu, then **Add folder…**. Folders must be named like `204817_26_ALVAREZ MARIA_20261209` (section 1) |
| Some patients disappeared | Their source folder was probably removed. Click **Sources**, then **Add folder…** and choose it again. Nothing was deleted. Or their folders were deleted, moved or renamed on the disk: put them back, then click the refresh button (section 1) |
| New files I added are not in the list | Click the refresh button beside "Find a patient", or **Rescan folders** in Settings |
| Will zoom, brightness or drawing change my recording? | No. They change only what you see. The Converter makes new copies and never touches the original |
| I can't see the play buttons on the video | Move the mouse over the video. The buttons appear in its bottom-right corner |
| The play bar is grey | A still picture is open. Pictures have no time line |
| The Echo / Cath filters show nothing | Recordings start as VIDEO or IMG. Right-click a recording in the file list and set its type |
| The side panel or file list has disappeared | Click the matching side-menu item again, or the small arrow at the edge of the screen |
| My drawings vanished | Drawings are cleared when you open another recording. Save a picture (green camera) before moving on |
| Play all stopped | Clicking another recording or opening Compare stops it. Click **Play all** again |
| "Imported folder not found" appeared | The imported files were moved or are on an unplugged drive. See section 16 |
| The projector window does not open | Allow pop-up windows for ECM Player, then press <kbd>U</kbd> again |
| Export is greyed out | Read the line beside the button; it says what is missing |
| "The window stopped working" appeared | Click **Reload**. Your library and recordings are not affected, but drawings that were not saved are lost |
| I want bigger text | Settings › General › Text size |
| I deleted a playlist by mistake | Click **Undo** straight away. The recordings were never deleted |
| Where is my information stored? | In a small database in your Windows user folder (`%APPDATA%\ecm-player`). Your recordings stay where they were. Nothing is ever sent over the internet |
| A bar says my latest changes are not saved to the disk yet | The disk is full, or something is blocking the app's database. Your changes are kept while the app is open, and saving is tried again by itself. Free some space and wait until the bar goes away before you close the app |
| Who do I contact? | Dr Rasika Kulasinghe: see Settings › About Developer, or open an issue on the project's GitHub page |
