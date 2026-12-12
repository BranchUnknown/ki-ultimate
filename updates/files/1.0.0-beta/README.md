# KI Ultimate

A browser recreation of the two Killer Instinct arcade games (Killer Instinct v1.5d, 1994, and Killer Instinct 2
v1.4, 1996) in one engine: plain JavaScript, no build step, served by a small local web server. Both casts can meet
in one match ("Ultimate" rules, a native engine written from the decompiled arcade programs), or either game can be
played with its own rules ("Classic": the arcade program itself, translated to JavaScript and run on a virtual board).
Menus, ladders, cosmetics, a training dojo, record keeping, a stage editor and a gallery are the project's own work.

**This is an unofficial fan project.** It is not affiliated with, endorsed by or authorised by Microsoft, Rare,
Nintendo, Midway, Double Helix Games or Iron Galaxy Studios. Killer Instinct and its characters, artwork, music and
sound are their property. Please support the official releases.

## What this repository does not contain

Nothing from the original games is in this repository: no sprites, stages, music, sound, video, fonts or program
code. All of it is **built on your own PC from your own copies of the games** by the setup script. The build reads:

| You supply | What it is | Used for |
|---|---|---|
| `kinst.zip` | MAME ROM set *Killer Instinct (v1.5d)* | KI1 program (unpacked from the boot ROM) and DCS sound ROMs |
| `kinst.chd` | its hard-disk image | KI1 sprites, stages, video, fonts, HUD |
| `kinst2.zip` | MAME ROM set *Killer Instinct 2 (v1.4)* | KI2 program and DCS sound ROMs |
| `kinst2.chd` | its hard-disk image | KI2 sprites, stages, video, fonts, HUD |
| `chdman.exe` | the CHD tool shipped with every MAME release | reading the two disk images |

The build writes the data to a sibling folder, `../ki-arcade` (about 3 GB), and generates the derived folders inside
this one. `docs/release-exclusions.md` lists every excluded asset class, where it comes from and how it is rebuilt.

The menu music and the custom stages' music are the project's own and ship here. A few optional extras come from
*Killer Instinct (2013)* and *Killer Instinct Gold* and cannot be built from the arcade games: the custom stages'
background videos and textures, the 2013 character portraits and the 2013 menu sounds. The game runs without them;
`docs/release-exclusions.md` says where each would go if you own those games.

## Install (Windows 10 / 11)

1. Download **`KI Ultimate Setup.exe`** from this repository's *Releases* page.
2. Have your MAME files at hand: `kinst.zip`, `kinst2.zip`, `kinst.chd`, `kinst2.chd`, and `chdman.exe` from any
   MAME release.
3. Run `KI Ultimate Setup.exe`. It needs no administrator rights. The wizard:
   - asks where to install (default `%USERPROFILE%\KI Ultimate`; it needs about 5 GB);
   - finds your MAME files if they are in a usual place, otherwise lets you pick the MAME folder or each file, and
     checks that each one is the right file before it starts;
   - uses Node.js and Python if suitable ones are installed, otherwise downloads private copies into the install
     folder (the only time it uses the internet; nothing else on the PC is changed);
   - copies the game, builds its data from your files with a progress bar and a live log (30 to 90 minutes the first
     time: the video streams and finisher banks are decoded by the arcade code running in an emulator), and checks the
     result against `tools/release/manifest.json`. If it stops, run it again: it continues where it left off;
   - creates desktop and Start menu shortcuts and an entry in *Settings > Apps* to uninstall it.
4. Play: the **KI Ultimate** shortcut. It opens <http://localhost:8643/> in your browser (Chrome or Edge
   recommended) from a small local server that only this PC can reach; close its console window to stop it.

Without the setup program (from a clone or a ZIP of this repository): double-click `Install KI Ultimate.bat`, which runs
`setup.ps1`, the same steps in a console window (`setup.ps1 -MameDir C:\MAME` and the other options are listed in its
header). `serve.ps1 -Port 8651` serves on another port, `-NoBrowser` opens no browser window. The setup program is
built with `tools/installer/build-installer.ps1` (it packs the repository's files and compiles `tools/installer/Setup.cs`
with the C# compiler that ships with Windows).

Other platforms: the whole pipeline is `node tools/release/build-data.js` (run `--help`); it needs node, python with
pillow and numpy, `bsdtar` or `unzip`, `chdman`, and a DCS Explorer build passed with `--dcs` (the bundled one is a
Windows executable). `serve.ps1` is a Windows PowerShell script (it may run under PowerShell 7 elsewhere, untested);
any other static server must map `/arcade/` to `../ki-arcade/out` and `/disk/` to `../ki-arcade/disk` with byte-range
support.

## Controls

Keyboard (player 1), changeable in Options > Controls; press **Tab** in a match for the on-screen card:

| Action | Key |   | Action | Key |
|---|---|---|---|---|
| Up / Down / Left / Right | W / S / A / D |   | Start / Pause | Enter |
| Quick Punch | N |   | Quick Kick | M |
| Medium Punch | J |   | Medium Kick | K |
| Fierce Punch | I |   | Fierce Kick | O |
| Select | Right Shift or Backspace |   | Taunt | Q |

Player 2 uses the arrow keys and the numeric keypad (Numpad 0 or Numpad Enter = Start). Xbox and other gamepads
work out of the box (the pad is laid out like the SNES controller: X = quick punch, A = medium kick, LB / RB = quick
punch / kick, Y / B = fierce punch / kick); player 1 is the first pad that presses a button.

## Layout

```
index.html, css/, js/        the game (js/engine: native and classic engines; js/render; js/ui; js/data)
assets/, img/, audio/        the project's own art and sounds (the rest is generated: see .gitignore)
Stages/                      custom stages: stage.json and music ship, videos and textures are user-supplied
serve.ps1                    local web server: /  this folder, /arcade/ and /disk/ -> ../ki-arcade
Install KI Ultimate.bat      the installer (runs setup.ps1: builds ../ki-arcade and the generated folders)
tools/release/               build-data.js (the pipeline), manifest.js (verification), manifest.json
tools/arcade/                the extraction tools (sprite, stage, video, sound decoders, board emulator)
tools/, test/, docs/         the project's build tools, browser/Node tests and notes
```

## Licence

The project's code and original artwork are released under the MIT licence (`LICENSE`). The arcade games' content
that the setup builds is not covered and is not redistributed. DCS Explorer (`tools/arcade/bin`) is BSD-3 licensed
by Michael J Roberts. The controller and ARIA models rendered into `img/` are Sketchfab works credited in the game's
Credits screen (The Vault > Credits).
