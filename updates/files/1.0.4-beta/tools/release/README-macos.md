# macOS and Linux installers

Both pack exactly the files the Windows installer packs: the list `.gitignore` lets into the public repository. No ROM,
disk image or extracted arcade asset is included. Build them on any machine with Python 3.9+, `pycdlib` and git:

```sh
python tools/release/build-macos-dmg.py dist/KI-Ultimate-macOS.dmg
python tools/release/build-linux-installer.py dist/KI-Ultimate-Linux-Installer.sh
python tools/release/build-macos-dmg.py --list     # the release file list, nothing built
```

Both run the same installer script (`install-macos.command`). It copies the game to `~/Games/KI Ultimate`, then builds
the arcade data from the player's own MAME files (`kinst.zip`, `kinst2.zip`, `kinst.chd`, `kinst2.chd`) with
`tools/release/build-data.js`, as the Windows setup does. A rerun resumes the data build.

Players need Node.js 18+, Python 3.10+ with Pillow and NumPy, and `chdman` (`brew install rom-tools` on macOS,
`sudo apt install mame-tools` on Debian / Ubuntu). The arcade sound step runs the bundled Windows DCS Explorer through
Wine when Wine is installed; without Wine it is skipped and the arcade music and sound effects are missing.

- macOS: open the DMG, type `sh ` in Terminal, drag `Install KI Ultimate.command` in and press Return.
- Linux: `sh KI-Ultimate-Linux-Installer.sh`

`KI_MAME_DIR` (the folder with the MAME files) and `KI_INSTALL_PARENT` (instead of `~/Games`) skip the questions.
To play: `sh "$HOME/Games/KI Ultimate/ki-ultimate/localhost.command"`, then open http://127.0.0.1:8643/ on Linux.
