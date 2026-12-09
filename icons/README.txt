ECM Player - Windows application icons (Frame Heart, Echo Cyan)

ecm-player.ico
  One Windows icon file with 10 sizes: 16, 20, 24, 32, 40, 48, 64, 96, 128 and 256 px.
  16-24 px use the small master (heavier corners, larger heart) so they stay sharp
  in the title bar, taskbar and file lists; 32 px and up use the detailed master.
  Sizes below 256 are stored as classic 32-bit bitmaps; 256 px is stored as PNG.

Where to use it
  - Visual Studio (WPF / WinForms / WinUI): Project Properties > Application > Icon,
    or <ApplicationIcon>ecm-player.ico</ApplicationIcon> in the .csproj.
  - Win32 resource file (.rc):  IDI_APPICON ICON "ecm-player.ico"
  - Electron (electron-builder): "win": { "icon": "ecm-player.ico" }
  - Inno Setup installer:  SetupIconFile=ecm-player.ico
  - Shortcuts / window icon at run time: load the same .ico.

png/        The same icon as separate PNGs (16-512 px) for MSIX/Store tiles, web, docs.
*.svg       Vector masters: ecm-player-icon.svg (32 px and up), ecm-player-icon-small.svg (24 px and below).

Colours: tile Cardio Navy #0C2340, heart Echo Cyan #3CC8F2, corners white.
A faint light edge keeps the navy tile visible on a dark taskbar.
