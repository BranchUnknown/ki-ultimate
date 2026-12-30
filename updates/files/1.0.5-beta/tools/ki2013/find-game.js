'use strict';
// Finds the player's own Killer Instinct (2013) for Add a Fighter. "The game" is the folder that holds PAK (the Xbox app
// calls it Content), and it has to be a whole one: what the reader (tools/ki2013/game/pak.py) cannot open is passed over. Looked for in this order: KI2013_GAME, the folder picked last time, the Xbox app's game folders on
// every drive, then Steam's libraries. The game is only ever read.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const CHARACTER = /^SPLIT_CHAR_([A-Z_]+?)\d*\.pak$/i;
const STEAM_APP = '577940';
const list = folder => { try { return fs.readdirSync(folder); } catch { return []; } };
const read = (file, encoding) => { try { return fs.readFileSync(file, encoding); } catch { return null; } };

// PAK/DX11 with the shared archive the reader starts from and at least one fighter. A folder with only the fighters' PAKs, such as
// the rest of an old copy, is not the game.
const holdsFighters = root => { const paks = list(path.join(root, 'PAK', 'DX11')); return paks.some(name => /^GLOBAL\.pak$/i.test(name)) && paks.some(name => CHARACTER.test(name)); };

// The game, from any folder a player may point at: its own, one above it, or the one its PAKs are in.
function gameIn(folder) {
 const start = path.resolve(folder), below = list(start).filter(name => /^killer instinct/i.test(name)).map(name => path.join(start, name));
 return [...[start, ...below].flatMap(place => [place, path.join(place, 'Content')]), path.dirname(start), path.dirname(path.dirname(start))].find(holdsFighters) || null;
}

// The Xbox app notes its folders in a .GamingRoot file on each drive: "RGBX", how many, then UTF-16 names.
function xboxFolders(drive) {
 const note = read(path.join(drive, '.GamingRoot'));
 const noted = note?.toString('latin1', 0, 4) === 'RGBX' ? note.toString('utf16le', 8).split('\0').filter(Boolean) : [];
 return [...new Set([...noted, 'XboxGames'])].map(name => path.join(drive, name));
}

// Where Steam put the game: every library listed in libraryfolders.vdf, and the folder name in the game's own manifest.
function steamFolders(steam) {
 const libraries = [...(read(path.join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8') || '').matchAll(/"path"\s+"([^"]+)"/g)].map(match => match[1].replace(/\\\\/g, '\\'));
 return [...new Set([steam, ...libraries])].map(library => {
  const manifest = read(path.join(library, 'steamapps', 'appmanifest_' + STEAM_APP + '.acf'), 'utf8');
  return path.join(library, 'steamapps', 'common', manifest?.match(/"installdir"\s+"([^"]+)"/)?.[1] || 'Killer Instinct');
 });
}
function steamRoots() {
 if (process.platform !== 'win32') return ['.local/share/Steam', '.steam/steam'].map(folder => path.join(os.homedir(), folder));
 return ['HKCU\\Software\\Valve\\Steam', 'HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam'].flatMap(key => {
  // (65001: UTF-8. Without it an accented letter in the folder's name arrives as something else)
  const found = spawnSync('cmd.exe', ['/d', '/s', '/c', '"chcp 65001>nul & reg query ' + key + '"'], {encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: true});
  return [...String(found.stdout || '').matchAll(/^\s+(?:SteamPath|InstallPath)\s+REG_SZ\s+(.+?)\s*$/gim)].map(match => path.resolve(match[1]));
 });
}

// the folder the player picked, kept beside the launcher's settings
const settings = () => path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.config'), 'KI Ultimate', 'ki2013.json');
function remember(game) {
 const file = settings();
 fs.mkdirSync(path.dirname(file), {recursive: true});
 fs.writeFileSync(file, JSON.stringify({game}, null, 2) + '\n');
}
function remembered() { try { return JSON.parse(read(settings(), 'utf8')).game; } catch { return null; } }

function findGame() {
 for (const folder of [process.env.KI2013_GAME, remembered()]) {
  const game = typeof folder === 'string' && folder && gameIn(folder);
  if (game) return game;
 }
 const drives = process.platform === 'win32' ? [...'CDEFGHIJKLMNOPQRSTUVWXYZAB'].map(letter => letter + ':\\').filter(drive => fs.existsSync(drive)) : [];
 for (const folder of drives.flatMap(xboxFolders)) { const game = gameIn(folder); if (game) return game; }
 for (const folder of [...new Set(steamRoots())].flatMap(steamFolders)) { const game = gameIn(folder); if (game) return game; }
 return null;
}

// SPLIT_CHAR_SADIRA2.pak: which fighter it is, and the game it belongs to. A PAK copied out of the game still needs the
// game itself: the sounds, the move names and the shared rules are in other PAKs.
function fighterOfPak(file) {
 const id = CHARACTER.exec(path.basename(file))?.[1].toLowerCase();
 return id ? {id, game: gameIn(path.dirname(path.resolve(file))) || findGame()} : null;
}

module.exports = {gameIn, findGame, remember, fighterOfPak, xboxFolders, steamFolders};
