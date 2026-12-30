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

### Simplified Combat

In **Options > Accessibility > Simplified Combat**, choose Player 1, Player 2, or Both Players for offline
Ultimate fights and Training. The default is Off. The existing Simplified Specials option is available independently.

| Action | Player 1 keyboard | Player 2 keyboard | Controller |
|---|---|---|---|
| Combo | H | Numpad 3 | Left stick click |
| Special | E | Numpad 7 | Assign in Custom Mapping |
| Powered Move | G | Numpad 8 | Assign in Custom Mapping |

Change these bindings under **Options > Controls > Custom Mapping**. If a binding is shared, the shortcut takes
precedence in Simplified Combat and the standard action returns when the mode is off. Tap Combo near the opponent to attempt a
short route. The opener has to connect and each follow-up still needs a legal cancel. Special selects a move with
the direction held when you press it (neutral, forward, back, or down). Powered Move uses the fighter's eligible
meter or resource move when available. The move list and combo route vary by fighter. Standard attacks and motions
are available alongside the shortcuts.

## Layout

```
index.html, css/, js/        the game (js/engine: native and classic engines; js/render; js/ui; js/data)
assets/, img/, audio/        the project's own art and sounds (the rest is generated: see .gitignore)
Stages/                      bundled Dojo and Rift Sanctuary, plus legacy stage definitions
Custom Characters and Stages/ optional character and stage packs
serve.ps1                    local web server: /  this folder, /arcade/ and /disk/ -> ../ki-arcade
Install KI Ultimate.bat      the installer (runs setup.ps1: builds ../ki-arcade and the generated folders)
tools/release/               build-data.js (the pipeline), manifest.js (verification), manifest.json
tools/arcade/                the extraction tools (sprite, stage, video, sound decoders, board emulator)
tools/, test/, docs/         the project's build tools, browser/Node tests and notes
```

### Optional packs

Place each pack in its own folder under `Custom Characters and Stages`. The local server discovers folders with a
`pack.json`, and character select shows a slot only when the pack's required files are present. Santa Jago's
folder includes the Ultratech Christmas Workshop. A pack can contain a fighter, a stage, or both. Use the Santa
Jago `pack.json` as an example, with asset paths relative to the pack and stage paths relative to `stage.json`.

Santa Orchid's pack is local development content. To leave all optional packs out of the installer, run
`tools/installer/build-installer.ps1 -WithoutCustomPacks`. The bundled Dojo and Rift Sanctuary remain available.

### Import a WinMUGEN fighter

Most fighters only need **Add a Fighter** (see below). To choose the settings yourself, open **Ultratech Labs → Character
Customization → Character Importer → Add a Fighter → Advanced converter**, then select **Import MUGEN**.
Choose an original or authorized fighter's DEF from its character folder. The importer follows the
DEF to its SFF sprites (WinMUGEN v1, or MUGEN 1.0 v2 with RLE8, RLE5, LZ5 and PNG images) and AIR actions. Choose a new pack folder, **Standalone**, and an idle action.
After import, go back to the Character Importer and find the new fighter on
the **Ultimate** row in Dojo or Ultimate Versus.

The converter bakes the available ACT palettes declared in the DEF, with `pal.defaults` first.
Use **Choose ACTs** to select up to 12 files yourself. The palettes appear by filename on the
character-select and Dojo color menus.

If the DEF references a MUGEN SND bank, the converter extracts its WAV samples. For standalone
attacks, it binds supported `PlaySnd` frame triggers and character-local `HitDef` hit and block
sounds automatically.

Standalone fighters use AIR `Clsn1` hitboxes and `Clsn2` hurtboxes in combat. Edit those rectangles
in the source AIR before importing, or edit the installed pack's `collision.json` and reload the
match. A frame with no hurtboxes cannot be hit by ordinary strikes and projectiles. Use the Dojo
**Collision Overlay** to see the current hitboxes in red and hurtboxes in cyan for both
stock and standalone fighters.

Standalone imports every usable AIR action. The importer writes `frames.json` and
`collision.json` for playback and combat, and `air-actions.json` for browsing action numbers,
frame counts, suggested active frames, and any skipped actions.

Leave **Moves JSON** blank to auto-bind grounded and jumping strikes. The importer follows named commands
in the DEF's CMD and state files to literal attack states and their AIR actions. MUGEN
`x/y/z` map to the three punches and `a/b/c` to the three kicks. When there are no usable
script bindings, the importer tries standard AIR actions `200, 210, 220, 230, 240, 250`.
The action list records unsupported command routes. To override a binding, edit the installed
`moves.json` and reopen the match, or select a JSON file like this during import.

```json
{
  "version": 1,
  "poses": {"walk": 20, "jump": 41},
  "moves": [
    {"name": "Sweep", "action": 240, "input": ["D", "MK"], "damage": 8},
    {"name": "Rising Strike", "action": 310, "input": ["D", "DF", "F", "QP"],
     "damage": 12, "active": [[5, 8]]}
  ]
}
```

`action` is the AIR action number. Inputs use relative directions `U UF F DF D DB B UB`
followed by one attack button, or `PP` / `KK` for any two punches or kicks pressed together
(MUGEN `x+y`, `a+b`). A two-button move is tried before a one-button move with the same motion. If the second button comes up to 3 frames after the first, the one-button move that already started turns into the two-button move, when there is meter for it. `active` is optional and uses inclusive, one-based AIR ticks at
60 Hz. Omit it to use the span from the first hitbox to the last. Each range can land once, and
only on ticks with a hitbox. The optional `poses` object can bind `walk`, `back`, `crouch`,
`jump`, `hit`, and `block` by AIR action number. The animation supplies startup
and recovery. `damage` is the base value before KI match rules. The pause menu shows the imported
commands in the main cast's categories. `category` names one (`Special Moves`, `Shadow Moves`, `Command Normals`, `Linkers`,
`Enders`, `Normals` ...); without it the game picks one from the name, meter cost and input. `opener: true` also lists the
move under Special Openers. Moves named `X (Quick)`, `X (Medium)` and `X (Fierce)` share one line.

`hitStop` (0 to 30) freezes both fighters for that many frames when the move connects. `dash: true` with the input
`["F","F"]` or `["B","B"]` makes a movement move that a double tap starts. A button pressed up to 8 frames before a
fighter can act is remembered.

`jump` gives a fighter its own jump: `{"up":{"start":3,"frames":40,"height":100},"forward":{...,"distance":128},"back":{...}}`,
with `start` frames on the ground, then `frames` in the air, in arcade pixels. The poses `jumpStart`, `jumpForwardStart`,
`jumpBackStart`, `land`, `landForward` and `landBack` show the take-off and the landing. `blends` lists drawn in-between
animations: `{"from":0,"frame":1,"to":3,"action":1018}` plays action 1018 when action 0 gives way to action 3.

To add missing AIR actions to an older pack, import the original DEF again under a new pack
folder and use the new pack's action list.

Standalone uses KI movement, hit reactions and match rules. Command import handles single
buttons, simple motions, a held direction with a button (`holddown`, `holdfwd`, `holdback`),
alternative buttons in one condition (`command = "qcfx" || command = "qcfy"`), literal
end-of-animation state chains, and follow-ups from listed states on contact (`movecontact`,
`movehit`), after a time, or from an animation element (`animelemtime(N) >= 0`). Moves that start from
the run states are free moves. Conditions that stay fixed for a round are evaluated:
variables at the values the round-start state (5900) sets, AI level 0, single match, a full power bar.
A move offered only in another mode, such as Majin Vegeta's, is left out. An animation chosen by
`ifelse` uses its default branch. One set on the first tick with `ChangeAnim` is used when the
statedef has none. Projectile controllers and Helpers whose state has a `HitDef` spawn AIR
hitboxes at their authored frame, position, velocity and lifetime. Effect helpers are ignored.
Throws (`HitDef` attr `NT`, `ST` or `HT`), punch + kick commands, opponent-specific variants and
helper-controlled fighters still require additional engine support.

The MUGEN power bar becomes the fighter's **Ki** meter: `[Data] power` divided into 1000-unit bars.
It is shown on the KI2 super meter. A move that needs `power >= N`, or whose states take power away,
gets `meterCost` and cannot start without it. Statedef `poweradd` and `HitDef getpower` become its
`meterGain`. Fighters also gain meter when hit, by KI2 rules.

Any standalone pack can use a meter. In `moves.json`:

```json
{
  "version": 1,
  "meter": {"name": "Ki", "bars": 3, "size": 1000},
  "meterGainDefaults": {"hit": 20, "block": 10},
  "meterGainOnDamage": 0.5,
  "moves": [
    {"name": "Kamehameha", "action": 2000, "input": ["D", "DF", "F", "D", "DF", "QP"],
     "damage": 12, "meterCost": 1000, "meterGain": {"hit": 0, "block": 0, "use": 0}}
  ]
}
```

The meter holds `bars * size` units, starts empty and is read from the KI2 super meter, so training
refills and the dev console's `SPM` set it as well. `meterGain` (`hit`, `block`, `use`) overrides
`meterGainDefaults`. `meterGainOnDamage` adds units for each point of health lost.

For a gameplay-based import, choose a KI2 fighter in **Fighter mode**. The imported fighter
appears on the **Ultimate** row and uses the selected KI2 moves. Idle is the only animation
mapped by default. Add one KI2 animation slot and MUGEN action per line, such as `30=200`.

### Add a Fighter and Fighter Workshop

Open **Ultratech Labs → Character Customization → Character Importer → Add a Fighter** and drop a fighter on the
window. That is all: it works out the rest, and the fighter joins the bottom row of Ultimate character select by itself.

- Drop a ZIP, RAR or 7Z, a folder, or any file of the fighter. Several at once are fine.
- You can also drop a fighter on the `Convert Custom Fighter.bat` icon.
- Character packs exported with **Export Character Pack ZIP** go in the same way.
- If something goes wrong, the window says why and nothing is added, so you can simply try again. A shared pack that lacks a file
  is refused too.
- Adding the same fighter again makes a numbered copy. To remove a fighter, select **My fighters** and delete its folder.
- Fighters from your own Killer Instinct (2013) are in a list beside the box: see the next part. An export of such a fighter
  (its GLB, with the folders beside it) can be dropped too.
- Models are drawn with Google Chrome or Microsoft Edge, and can take a few minutes.

#### Fighters from your own Killer Instinct (2013)

If the game is installed on this PC, the window lists its 29 fighters under **Your Killer Instinct (2013)**. Click one and
they are read out of your copy, drawn and added. Several clicks wait in line, and **Add all** takes everyone who is not there
yet. You can play in the meantime. Nothing in the game's folder is changed.

What you need:

- Killer Instinct (2013) installed by the Xbox app or by Steam. Only the Xbox app version was tested. If the game is not
  found, select **Find the game** and pick its folder.
- Google Chrome or Microsoft Edge, which draws the pictures.
- Nothing else: no exporter, no unpacked files and no sound tool.

| | One fighter | All 29 |
| --- | --- | --- |
| Time | 38 to 111 seconds, 68 on average | 35 minutes |
| Disk space | 71 to 733 MB, 216 on average | 6.1 GB |

Measured with **Add all** on a PC from 2017 with nothing else running. With other heavy work it took up to four times as long.
While a fighter is read, about 300 MB more are used for a short time.

The fighter has the inputs, frame counts, damage, hit boxes, meter costs and sounds of your copy, and comes with throws, combo
and counter breakers, shadow moves, Instinct and an Ultra Combo (not every fighter has each of these). It is not a perfect copy. How far many moves travel, among
other things, is only in the game's encrypted scripts, and is estimated. A few moves are missing. Each fighter's folder has an
`About this fighter.txt` that names both. [docs/ki2013-importer.md](docs/ki2013-importer.md) has the whole list with numbers.

From the command line:

```powershell
node tools/add-fighter.js --ki2013
node tools/add-fighter.js ki2013:sadira
```

The first command lists the fighters and the names to use in the second. With more than one copy of the game on the PC, add
`--from "<folder of the game>"` to the second to say which one to read.

#### Advanced converter and Fighter Workshop

**Advanced converter** opens the old window with every field and **Quick Import**, which picks a
pack name from the source unless you enter one first.

| Source | What Quick Import uses |
| --- | --- |
| MUGEN DEF, character folder, or ZIP with one fighter | Reads SFF/AIR sprites and hitboxes, binds supported CMD/CNS moves and extracts SND cues. |
| KI 2013 export folder | Reads the fighter's move table and, with the game's `<fighter>commandlist.xml`, the whole command list with its real inputs: normals, command attacks, specials, shadow moves, linkers, enders, throws, Instinct and the Ultra Combo. Sounds come straight from the export's sound banks. How far openers travel and how fast projectiles fly are estimates: the game keeps those in its scripts. The KI2 Orchid mapping is available as a fallback. |
| KI 2013 PC PAK | Reads the fighter of a `SPLIT_CHAR_*.pak` out of your installed game. The PAK alone is not enough: sounds, move names and shared rules are in the game's other PAKs. **Extract KI 2013 PAK** unpacks assets by itself. |
| Other games' GLB or glTF exports | Generates an animation map and idle portrait, and uses the selected KI2 gameplay moveset. Keep a glTF's buffers and textures inside its model folder. |

Quick Import recognizes embedded clips named `main:<animation>:0`. On the Orchid base, it also
recognizes common names such as `Idle`, `Walk`, `Light Punch` and `Taunt`. For generic imports,
drop sound clips beside the model or into its `audio` folder. A name such as `move-4-start.wav`,
`move-4-hit.ogg` or `move-4-block.wav` binds the sound to native move 4. Use the Dojo's **Move**
number for sounds and its **Animation** number for clips. The importer creates the cue file.

Choose **Fighter Workshop** from the Character Importer to start with the included articulated
fighter or load a GLB. Sculpt physique and facial features, recolor or hide meshes, and fit donor
pieces to attachment bones. An imported model exposes the sliders its rig and morph targets support.
Set the gameplay moveset and assign clips to specific attacks and the taunt. Donor clips transfer
joint rotations between matching bone names and hierarchies. Equipped donor pieces are rigid
accessories. Export the GLB, then drop it on Add a Fighter. The export remembers the gameplay
moveset. The converter's KI2 base field overrides it when selected.

#### KI 2013 PAKs and your own exporter

No exporter is needed. The importer reads models, animations, moves and sounds from the installed game itself: from the copy a
dropped PAK lies in, else from the folder you picked last, else from the Xbox app's and Steam's game folders. To name the folder
yourself, set `KI2013_GAME`.

You can still use an exporter of your own for a PAK, as an executable or a Node.js script: set `KI2013_EXPORTER` or pass
`--exporter`. It then replaces the built-in reader. It receives three arguments in order: the extracted-assets folder, an empty
export folder, and the original PAK path. For a `SPLIT_CHAR_*.pak` selected from an installed game, the importer
also stages matching numbered split archives and character-specific entries from `GLOBAL.pak` under
`_companions` inside the extracted-assets folder. The adapter should write one fighter GLB and any matching move table,
portrait and sound bank into the export folder. See the [PAK directory reference](https://www.zenhax.com/viewtopic.php%40t%3D17086.html).

Sound banks are read directly. WAVs that were extracted beside a bank take precedence. Only a clip in a format the importer does
not know is handed to `vgmstream-cli`, if that is on PATH or named in `KI_VGMSTREAM`. All 29 fighters work without it.

These commands use the same pipeline:

```powershell
node tools/import-character.js "My Fighter.zip"
node tools/import-character.js ki2013:sadira --folder "My Sadira"
node tools/import-character.js "character.pak" --exporter "C:/Tools/export-ki2013.cjs"
node tools/import-character.js "character.pak" --extract-only "character-extracted"
```

### Custom Fighter Converter

Use **Build Cues** beside Audio cue map to choose WAV, OGG or FLAC clips and set their triggers.
Use **Build Moves** beside Move data to pick an exported move table and match its rows to clips
from the GLB. Both builders fill the converter fields after you select **Use in Converter**.
Select **Run** to include those files in the bake. The Dojo input view shows the base fighter's
Move, Animation and Frame numbers. Sound banks must be exported to clips first.

Start the game with `Play KI Ultimate.bat` and open **Ultratech Labs → Character Customization → Character Importer → Add a
Fighter → Advanced converter**. Pick an original GLB and a portrait.
Enter a **Fighter name**, choose a **KI2 base**, and enter a new pack folder name. Turn on **Use config file** to load an existing
fighter config instead of entering a name and choosing a base. Select **Run**. Once the bake finishes, go back to
the importer menu. The fighter appears on the bottom row of Ultimate
character select. The slot uses the chosen KI2 base fighter's gameplay.

A minimal fighter config is `{"fighter":{"id":"ultimate_my_fighter","name":"My Fighter","gameplayId":"ki2_tusk"}}`.
Leave **Animation map** blank to preview an embedded clip named Idle. Clips already named like
`main:30:0` also map automatically. Unmapped moves use the idle sprite. For a full animation set,
supply an animation map as JSON. For example, `{"entries":[{"key":"main:0:0","action":"Idle","pose_times":[0,0.1]}]}`
maps the native idle to two points in the GLB's Idle clip, in seconds. Add the fighter's remaining native
animation entries for complete coverage.

The optional **Locate Move data** picker accepts a version-1 JSON file containing a `moves` array.
Each move supplies `id`, `name`, `animation` (a key from the animation map), `input` (e.g. `["D","DF","F","+","QP"]`),
`role`, `startup`, `active`, `recovery`, and `damage`. Startup counts frames before the first hit, and active
frames use inclusive, one-based ranges such as `[[5,7]]`. The converter validates the file before rendering
and writes `moves.json` into the pack. Combat still uses the KI2 base fighter.

#### Import a Killer Instinct (2013) character export

To play a 2013 fighter with their own moves, use the list in [Add a Fighter](#fighters-from-your-own-killer-instinct-2013).
This part is about the older way: a hand-made export folder, played with KI2 Orchid's moves or with a profile you edit.

Select **Import KI 2013** in the converter and choose the export folder. The folder needs these files:

- one GLB with the game's clip names, such as `sadira.glb`
- the move export with the same name, such as `sadira.json`
- a portrait with the same name, such as `Sadira.png`
- the character's `Char_<name>.bnk` sound bank, with its WAVs already extracted to `Char_<name>_wav`

The importer writes `fighter.json`, `animations.json`, `moves.json`, `audio-cues.json` and the needed WAVs into
`<export folder>/ultimate-import`. It then fills every converter field. Select **Run** to bake the pack.

From the command line, this command creates the pack folder `Sadira` in one step:

```powershell
node tools/import-ki2013-fighter.js "Custom Characters and Stages/Sadira Files" --bake Sadira
```

The importer maps 2013 clips onto KI2 Orchid's animation slots (`tools/ki2013/orchid.json`) and stretches each clip
over that slot's native frame count. It reads each sound event in the bank and copies the WAV that event plays.
The export's 60 Hz trigger frames become frame cues on the matching Orchid moves. Gameplay is KI2 Orchid's, so the
command list shows Orchid's moves. Edit a slot's `clip` in the profile to change which 2013 animation plays there.
Sounds stored in shared banks, such as the global hit sounds, are not included. The base fighter's own sounds still play.

##### Standalone (her own moves, hitboxes, inputs and sounds)

To play the character with her own move set instead of a KI2 base, use the standalone importer. This command creates
the pack folder `Sadira Standalone`:

```powershell
node tools/import-ki2013-standalone.js "Custom Characters and Stages/Sadira Files" --bake "Sadira Standalone"
```

The profile `tools/ki2013/<character>-standalone.json` lists every move: its input, stance (`stand`, `crouch`, `air`
or `any` for any grounded stance), and the export row it comes from. Each move uses that row's frame count, its
sound events and its hitboxes. Damage comes from the `gameinfo/scriptdata/a_*.csv` tables. The bake measures each
bone-attached **Attack Active** and **Vulnerable** box on the posed model, so the hitboxes and hurtboxes follow the
animation. Each distinct Attack Active window is its own hit, so multi-hit moves and auto-doubles hit more than once.
A move's net root-motion travel becomes its velocity. Steps out and back, such as a lunging punch, stay in the sprite
so the move keeps its reach.

Each move's hit properties come from its row's frame data:

- **Hit Location**: a Low must be blocked crouching, an Overhead standing.
- **Hit Reaction Frames**: the hitstun the victim's reaction is stretched to.
- **Special Characteristics**: LNCH and UPP launch; HARD and GBNCE knock down. Openers, linkers, auto-doubles and
  follow-ups keep the victim standing so the combo can go on, and push them back less (`comboPush`, default 0.3).

The reactions come from KI2 Jago's hit records, since standalone fighters use his definition. A move's `hit` field
overrides them.

Hit reaction sounds: each profile `reactions` entry can name KI (2013) sound events in `sounds` (played on its first
frame) or an export reaction row in `soundRow`, whose PlaySoundProps cues play on their trigger frames. `koSoundRow`
names the row for the knockout hit. The importer writes every take of each event into `audio-cues.json`, and one
take plays at random. Sadira's use her PainLow/Mid/Hard voice events and the Base_R_Stagger, Launcher, BackLand,
Getup and Stnd_Death rows. The base fighter's own voice and sounds are muted for a standalone fighter: the reaction
and throw scripts it runs on (and an opponent's throw or launch calling for the victim's voice) would otherwise play
Jago. Sounds that most fighters share, such as whooshes, thuds and impacts, still play. A profile's `muteSounds` lists
sound events left out of every move (Sadira's costume-bells foley, which KI (2013) mixes low).

Blows and guards: if the export has the game's impact tables (`gameinfo/impacteffects`), each blow sounds as the table says for its
kind, and so does the fighter's guard. A sound that is heard often keeps up to 10 takes, a rare one 3. Clips are stored as FLAC.

Jumps: the `jumpForward` and `jumpBack` poses show for forward and back jumps (by the fighter's real jump speed), and
`jump` for straight up. A move with `airJump: true` is a double jump: its input ends in a direction (`U`, `UF`, `UB`)
that triggers when up is pressed again in the air, and only one air jump is allowed per time in the air.

Dives: a phase's `fall` drives the fighter down at that many height units a frame (`fallAfter` frames of hang first),
`homing` turns its `velocityX` into a pull toward the opponent that stops when the bodies meet (or, as a number, at that
distance between centres), and `untilLanding` holds the phase on its last active frame until touchdown, then moves to
the next phase. With `endOnHit` the dive stops where it connects. Sadira's Widow's Drop (air down + FK) dives in and
lands; Salticidae (air down + MK) drops onto the head, perches and springs off.

Hit-only phases: a phase with `onHitOnly` runs only if the move has connected; on a whiff the move ends before it.
Sadira's Blade Demon Ender launches (hit record 27) and then jumps forward after the opponent in the air follow-up
state, so an air Widow's Bite (then FP to pull) can follow.

Shadow meter (KI 2013 importer): a profile `meter` ({name, bars, size}) gives the pack a meter. Inputs may end in `PP`
or `KK` (any two punches or kicks together). A move spends its rows' `ShadowMeterCost` from the export's
`a_<character>_*.csv` ("OneBar" = one bar of `size`), or its own `meterCost`. It gains its own `meterGain`, or the
profile `meterGainTable` entry named by its rows' `ShadowMeterAttackEntry` (Normal_Lt, Spc_Hvy_1hit, Linker_Med,
Ender, Shadow, ...). `meterGainDefaults` and `meterGainOnDamage` (per health unit lost) pass straight through. Costs and gains come
from the game's own `gameinfo/shadowmeter.xml` if the export has it, as every fighter read from the installed game does.
Without that file the profile's `meterGainTable` counts, and its numbers are estimates. The shadow moves of the Sadira profile:
Shadow Blade Demon (QCF+PP), Shadow Recluse (QCB+KK), air Shadow Widow's Bite (QCF+PP, any kunai that hits starts
the shadow dive), the Shadow Blade Demon linker and the Shadow Recluse ender, 1 bar each.

Finishers, surges and teleports (KI 2013 importer and `moves.json`): `finish: "ultra"` answers to the end of a combo on the
last life bar, `finish: "ultimate"` to the main cast's finisher rule; inputs may end in `PPP` or `KKK`. `surge: {move, from,
until, start}` lets the same kind of button during a special turn it into the follow-up move named `move`, which spends its
own `meterCost`. A phase with `teleport: {height, over}` rises out of sight, above the opponent when `over` is set.
`meter.chunks` splits the shown meter into that many parts. `origin` in `pack.json` is the game shown beside the name (KIU
without it), and `nameCall` a WAV the announcer plays on character select.

Stances, things to count and held buttons (optional fields of `moves.json`):

- `modes: {start}` on the pack names the mode every round begins in: a stance, a form or a weapon that is out. On a move, `mode`
  is a list of the modes it can be used in; `"!name"` means outside that mode, and `instinct` is always known. `setMode` enters a mode, and
  an empty `setMode` goes back to the first one. `modeFrames` (up to 3600) lets the new mode end by itself.
- `stock: {name: {max, start, refill}}` on the pack counts things the fighter has, such as charges. `refill` is the number of
  frames until one more comes back. On a move, `needs`, `spends` and `gives` are amounts such as `{"Charge": 1}`. What a move
  spends it also needs. Modes and stock start afresh every round.
- `modeAt` is the frame on which `setMode` and `gives` take effect. Without it that is the first frame that hits, or the end of the move.
- `charge: {from, max, into}` holds the move on frame `from` while its button stays down, for up to `max` frames. Held to the
  end, it becomes the follow-up move named in `into`. The frame must not be one that hits.
- `tracks` puts the hit where the opponent is, however far away: `true`, or `{box: [x, y, width, height], ground}` in pixels from
  the opponent's feet. `ground: false` lets the box follow them into the air.
- `throw.against: "air"` makes a throw take only an opponent who is off the ground. It needs `air: true` and an input of its own.
- `airJumps` on the pack is how many `airJump` moves fit into one time in the air (1 without it).

Combo limit: every hit fills the victim's combo meter, and when it is full the hit becomes a knockdown, as in KI2.
The importer takes each move's ComboStunEntry from the export's `a_<character>_*.csv` and looks up its value in KI
(2013)'s shared `gameinfo/scriptdata/defaultcombostun.xml` (GroundValue, or InAirValue on an airborne victim, out of
100). A profile move's `kv: {ground, air}` overrides it. Without that file, or for a move with no entry, the hit
adds its KI2 record's cost instead (about 10 per hit; full at 101). Standalone fighters can reach a falling opponent where KI2 fighters cannot, so after that
knockdown they get one more hit on the falling opponent, which slams them to the ground. After that their hits miss
until the opponent recovers. In practice a combo ends at about 11 hits plus the slam. Two profile flags adjust this per
move: `ignoresComboCap` lets a move (and its projectiles) still land past the cap with its own reaction, after which
the combo is over; `juggleEnd` leaves the opponent unhittable by the fighter until they land. Sadira's Heavy Widow's
Bite and its pull use both, so the kunai and the pull always connect and nothing follows until the opponent is down.

- Combos use KI states. A move or phase sets `state`: 1 normal, 2 opener, 3 linker, 4 auto-double, 5 ender,
  6 air follow-up. `cancelFrom` lists the states a move cancels out of. With `onHit`, the cancel needs the current move
  to have connected. `free: false` keeps a move out of neutral, so it exists only as a cancel. The Sadira profile chains
  opener â†’ auto-double â†’ linker â†’ auto-double â†’ ender.
- `clip` picks the GLB clip when the export row has none. `clipFrames` [first, last] plays part of a clip, in 60 Hz
  frames. `frames` retimes a phase. `phases` chains several rows into one move.
- A phase can `jump` (`forward`, `up` or `back`). In the air this jumps again. A phase can also fire
  `projectiles`: `sprite` (`kunai`, `web`, `energy` or `trap`, drawn by the bake), `angle` in degrees below forward, `speed`
  in pixels per tick, `offset` [forward, up] in metres, `lifetime`, `damage`, and `onHit`. `onHit` names a
  `followUp` move that starts when the projectile connects.
- `movement` moves need no hitbox. `keepOnLanding` keeps an air move going after it lands. `stopOnHit` stops a
  phase's velocity once the move connects, and `endOnHit` moves on to the next phase. `travelFrames` applies the
  velocity to a phase's first frames only.
- KI 2013 keeps special-move travel in its encrypted scripts, not the export. A move such as Blade Demon needs its
  `velocityX` set in the profile. The importer lists these moves after each run.
- Close normals (`close: true`) trigger within `closeDistance` pixels of the opponent.
- `rotationY` turns the model to a side-on profile facing right (90 for KI 2013 rigs, which face +z). `scale` sets
  her size; 1.1 makes Sadira the same height as the KI2 cast. A phase's `velocityX` overrides the measured
  root-motion speed, in pixels per tick.
- `poses` can also name `crouchHit` and `crouchBlock`. Without them, the standing hit and block poses are used.

The hand-made Sadira profile (`tools/ki2013/sadira-standalone.json`) covers:

- normals, close normals and jumping attacks
- Fang (F+HK), Widow's Drop and Salticidae
- Blade Demon (QCF+P) and Recluse (QCB+K)
- Web Cling (QCB+P): she jumps back, clings, and launches forward into air attacks or Widow's Bite
- Widow's Bite (air QCF+P): Light throws a kunai. Medium's web jumps her up again when it hits. Heavy's web pulls her
  into the opponent as an opener.
- auto-doubles on all six buttons
- Blade Demon and Recluse linkers
- the QCF+HP, QCB+HK and QCB+P (Web Cling) enders

- the shadow meter and six shadow moves

This profile has no throws, breakers, Instinct or Ultra. Sadira has them when you add her from your own game.

Some details are guesses:

- Widow's Drop (air D+HP) and Salticidae (air D+MK) are defined in the game's encrypted scripts, so their inputs
  are guessed.
- Clips the export does not link are chosen by name: Fang, the auto-doubles, Web Cling and its ender, and Web Jump.
- Projectile speeds and Blade Demon's travel distance are estimated.

The importer lists these after each run. Change them in the profile and run the command again into a new pack folder.

#### Convert an exported move table

For an original fighter whose export is a JSON array with `move` and `frame_data` records,
run this command from the project folder:

```powershell
node tools/convert-move-export.js export.json bindings.json fighter.glb converted
```

Create `bindings.json` to select the source moves and assign the embedded GLB clips, KI2
animation slots, command inputs, and roles. Supply the idle clip and one binding per move:

```json
{
  "version": 1,
  "idle": { "clip": "Idle" },
  "moves": [
    {
      "sourceMove": "Sweep",
      "id": "sweep",
      "clip": "Sweep",
      "animation": "main:30:0",
      "input": ["D", "FK"],
      "role": "normal"
    }
  ]
}
```

Use `sourceRow` (one-based) if multiple export rows have the same move name. The adapter reads
plain numeric **Impact Frame** (one-based), **Active Frames** (a count), **Recovery**, and **Damage**.
Supply explicit `startup`, `active`, `recovery`, and `damage` overrides for missing or ambiguous values,
including multi-hit active windows. You can also specify `pose_times` in seconds for the idle
or any move. Load the resulting `animations.json` and `moves.json` into their matching converter
fields and use **Run**.

Use the converter's **Collision data** picker to include per-pose hitboxes and hurtboxes.
Supply JSON like this:

```json
{
  "version": 1,
  "anchor": [100, 200],
  "pixelsPerArcadePixel": 2,
  "frames": [
    {
      "animation": "main:0:0",
      "frame": 1,
      "hit": [[120, 160, 30, 20]],
      "hurt": [[90, 130, 25, 70]]
    }
  ]
}
```

Use animation map keys and one-based indices into their `pose_times` arrays.
Rectangles are `[x, y, width, height]` in a right-facing source image, with X increasing
right and Y increasing down. Mark the feet as the anchor in those same coordinates.
A frame may supply its own `anchor` if its crop has shifted.

In developer mode, pick the fighter in Dojo and enable **Collision Overlay**
on pause page 5. Red boxes show hits and cyan boxes show hurt areas. Both follow the sprite
when it turns. These preview boxes do not affect combat.

Use **Audio cue map** to bundle exported, browser-decodable WAV, OGG or FLAC clips.
Put the clips next to the JSON file or in a subfolder. The converter copies each
referenced clip once into the fighter pack. The command-line option is
`--audio-cues path/to/cues.json`.

```json
{
  "version": 1,
  "cues": [
    { "move": 20, "event": "start", "clip": "clips/effort.ogg" },
    { "move": 20, "event": "frame", "animation": "main:30:0", "frame": 4, "clip": "clips/swing.wav" },
    { "move": 20, "event": "contact", "contact": "hit", "clip": "clips/impact.ogg" }
  ]
}
```

Use the selected KI2 base fighter's numeric move IDs. For frame cues, specify
a main animation key in the animation map and the one-based native animation
frame shown in Dojo. A held animation frame plays its cue once on entry.
Contact cues fire on accepted hits or blocks from the move. Choose `hit`
(the default), `block`, or `either`. Imported clips play through the sound effects
volume alongside the base fighter's sounds. For a fighter that is not from KI (2013), sound bank
extraction is a separate step that supplies the exported clips.

Cues that share a `pick` string are takes of one sound, and one of them plays at random each time.
Standalone fighters also take reaction cues: `"move": "reaction:<n>"` (the profile's nth reaction) with
`"event": "frame"`, `"animation": "reaction"` and a frame counted from the start of that reaction, and
`"move": "reaction:ko"`, which plays in place of the first reaction's cues on the hit that empties the health bar.

 A partial map uses the idle when an entry is missing. Props
listed in the fighter config are baked with their assigned animations. The converter uses Node.js,
Chrome, and Python with Pillow.

## Online rooms (beta)

From the main menu, open **Play > Online Matches**.

- **Public Lobby** lists waiting public matches and lets you host one or join from the list.
- **Host Private Room** opens a room and shows an invite link at the top of the screen. Send it to your opponent.
- **Join Private Room**: paste the invite (Ctrl+V) and press Enter. The link works even if the host's KI Ultimate runs on a different port.
- **Online Settings** contains **Online Name** and **Direct Connection (Beta)**. Your online name is the name your opponent sees. There are no accounts.

With **Direct Connection (Beta)** on by default, the two PCs connect directly (peer to peer). When that fails or drops mid-match, the room carries on through the shared relay. A direct connection shows each player the other's IP address. Turn the setting off to always use the relay.

The local **Ultimate Rollback Preview** and **Ultimate Netplay Lab** are under **Developer > Netplay Tools**.

You pick fighters together, the host picks the stage, and you play best-of-3 sets with rematches. The panel under the room shows **Direct (beta)** or **Relay**. Both players need the same version of KI Ultimate and the same game data. If they differ, the room says so and doesn't start.

**The relay is a free account with limited monthly use.** It runs the rooms and is mostly a fallback for matches that can't connect directly. If lots of matches end up on the relay, it can run out of use for the month. Please report connection problems, matches stuck on **Relay**, and desyncs, so they can be fixed before that happens.

## macOS with an extracted copy

Keep `ki-ultimate` and `ki-arcade` next to each other. With Node.js available in Terminal, type `sh `, drag `ki-ultimate/localhost.command` into Terminal, and press Enter. The launcher opens `http://127.0.0.1:8643/`. Keep Terminal open while playing. Use `?artpng` if your copy contains the extracted PNGs and omits the disk images.

To join a Windows-hosted match using the Mac copy of the assets:

1. In PowerShell on the PC, from `ki-ultimate`, run `node tools/netplay-vm-bridge.js PC_LAN_IP 19762 8643` with the PC's IPv4 address on the network shared with the Mac. Use the actual Windows game server port if it differs from `8643`.
2. On the Mac, type `KI_NETPLAY_RELAY=http://PC_LAN_IP:19762 sh ` in Terminal, drag in `localhost.command`, and press Enter.
3. On Windows, open `http://localhost:8643/?netplay&scripted=1&delay=85` and copy the guest invite. On the Mac, replace the invite's `http://localhost:8643` with `http://127.0.0.1:8643` and keep the full query string. Append `&artpng` if the Mac copy uses extracted PNGs.

The PC hosts the room. The Mac loads assets from its own copy and sends match messages through the bridge. Omit `scripted=1` from the Windows host URL to use live P1 controls in both browsers.

## Licence

The project's code and original artwork are released under the MIT licence (`LICENSE`). The arcade games' content
that the setup builds is not covered and is not redistributed. DCS Explorer (`tools/arcade/bin`) is BSD-3 licensed
by Michael J Roberts. The controller and ARIA models rendered into `img/` are Sketchfab works credited in the game's
Credits screen (The Vault > Credits).
