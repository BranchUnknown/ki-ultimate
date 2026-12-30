'use strict';
// Add whatever the player hands over to character select, with no questions asked (tools/add-fighter.ps1 is the
// window around it; Ultratech Labs > Character Importer > Add a Fighter opens that).
//   node tools/add-fighter.js <file or folder> [--game KI3]   (the game beside the name: KIU, or KI3 for KI (2013))
//   node tools/add-fighter.js ki2013:sadira [--from <folder>]   a fighter out of the player's own installed Killer Instinct
//                                                (2013); folder: which installation, else the first one found
//   node tools/add-fighter.js --ki2013 [folder]  that game's fighters as JSON, for the window's list (folder: where it is)
// Takes a MUGEN fighter, a KI (2013) export or PAK, a GLB / glTF model or a character pack shared from Ultimate, as a
// folder, any file from it, or a ZIP / RAR / 7Z. Names, folders and versions are worked out here; importing the same
// fighter twice adds a numbered copy and never touches the first. A fighter is on character select with everything that belongs to
// them or not at all (tools/character-packs.js). Each one added prints
// "ADDED<tab>name<tab>folder<tab>what the player should know, if anything<tab>which fighter of KI (2013) it is, if one".

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {fighters, importCharacter, listFighters, installation, filesBelow, findPython, run, NO_GAME} = require('./import-character');
const {gameIn, findGame, remember, fighterOfPak} = require('./ki2013/find-game');
const {packRoot, idOf, packFolders, packFighters, stage, publish, discard, readJSON} = require('./character-packs');

const importMugen = path.join(__dirname, 'import-mugen-fighter.py');
const MOST = 12; // fighters from one drop
const extension = file => path.extname(file).toLowerCase();
const MODEL = ['.glb', '.gltf'], MUGEN = ['.def', '.sff', '.air', '.cmd', '.cns', '.act', '.snd'];
// what a character pack is made of: nothing a browser would run
const PACK_FILE = /\.(json|png|webp|jpe?g|glb|gltf|bin|kipack|wav|ogg|mp3|m4a|flac|webm|txt|md)$/i;

// a pack folder name nobody uses yet: "Test Guy", "Test Guy 2", ...
function freeFolder(wanted) {
 const base = wanted.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 _-]+/gi, ' ').replace(/\s+/g, ' ')
  .replace(/^[^a-z0-9]+/i, '').slice(0, 56).trim() || 'Fighter';
 const ids = new Set(packFighters().map(fighter => fighter.id)), names = new Set(packFolders().map(name => name.toLowerCase()));
 for (let n = 1; ; n++) {
  const folder = n === 1 ? base : base + ' ' + n;
  if (!names.has(folder.toLowerCase()) && !ids.has(idOf(folder))) return {folder, n};
 }
}

// What only this tool knows about a pack that is not on character select yet: the game beside the name, which fighter of KI (2013) this
// is (for the ticks in the window's list), and the number of a second copy. -> the fighter
function label(made, n, game, ki2013) {
 const file = path.join(made, 'pack.json'), pack = readJSON(file), fighter = pack.fighter;
 if (game) fighter.origin = game;
 if (ki2013) fighter.ki2013 = ki2013;
 if (n > 1 && !fighter.name.endsWith(' ' + n)) fighter.name += ' ' + n;
 fs.writeFileSync(file, JSON.stringify(pack, null, 2) + '\n');
 return fighter;
}
// Character select leaves a pack out that lacks something, without a word (js/data/roster.js). So its own check is asked here, before the
// pack is in place and the fighter is called ready. (A pack made to be measured has no pictures.)
function check(made, folder, shared) {
 if (process.env.KI_BAKE === 'measure') return;
 require('../js/data/roster.js');
 let pack;
 try { pack = globalThis.KIRoster.readPack(folder, readJSON(path.join(made, 'pack.json'))); }
 catch (error) { throw Error('KI Ultimate cannot use this ' + (shared ? 'pack' : 'fighter') + ' (' + error.message + ').'); }
 const gone = pack.fighterFiles.map(file => file.slice(pack.root.length)).find(file => !fs.existsSync(path.join(made, file)));
 if (gone) throw Error(shared ? 'This pack is not complete: ' + gone + ' is missing. Download it again.' : gone + ' is missing in the finished fighter. Add the fighter again.');
}
function said({name, ki2013}, folder, note = '') {
 console.log(['ADDED', name.replace(/\s+/g, ' '), folder, note, /^\w+$/.test(ki2013 || '') ? ki2013 : ''].join('\t').trimEnd());
}

// What the window's list shows: {game, fighters: [{id, name, added}]}. A folder is where the player says the game is.
function installedFighters(folder) {
 const game = folder ? installation(folder) : findGame();
 if (!game) return {game, fighters: []};
 const here = packFighters(), list = listFighters(game);
 if (folder) remember(game);
 return {game, fighters: list.map(({id, name}) => ({id, name, added: here.some(fighter => fighter.ki2013 === id || (fighter.origin === 'KI3' && fighter.name === name))}))};
}

// PAKs as fighters: a fighter's split PAKs are one fighter, read from the installation they belong to and from no other
const PART = 'A PAK holds only a part of the fighter. ' + NO_GAME;
function pakFighters(files) {
 const found = new Map(files.map(file => fighterOfPak(file)).filter(Boolean).map(fighter => [(fighter.game + '|' + fighter.id).toLowerCase(), fighter]));
 if (found.size && [...found.values()].every(({game}) => !game)) throw Error(PART);
 return [...found.values()].map(({id, game}) => ({kind: 'ki2013', id, game, name: id}));
}

function unpack(file, target) {
 fs.mkdirSync(target);
 console.log('Unpacking ' + path.basename(file));
 // Python reads the old Japanese ZIP names Windows' own tar refuses; Windows' tar reads RAR and 7Z
 if (extension(file) === '.zip') return run(findPython(), [importMugen, file, '--unpack', target]);
 const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:/Windows', 'System32/tar.exe') : 'bsdtar';
 const child = spawnSync(tar, ['-xf', file, '-C', target], {windowsHide: true});
 if (child.status !== 0) throw Error('Windows could not open ' + path.basename(file) + '. Unpack it yourself (7-Zip can), then drop the folder here.');
}

function installPack(source, game) {
 const pack = readJSON(path.join(source, 'pack.json')), fighter = pack.fighter;
 if (!fighter || typeof fighter.name !== 'string' || !fighter.model) throw Error('This pack has no fighter in it.');
 const {folder, n} = freeFolder(path.basename(source));
 if (!/^ultimate_[a-z0-9_]+$/.test(fighter.id || '') || packFighters().some(({id}) => id === fighter.id)) fighter.id = idOf(folder);
 const packs = stage(), made = path.join(packs, folder);
 try {
  for (const file of filesBelow(source, 6)) {
   if (!PACK_FILE.test(file)) continue;
   const target = path.join(made, path.relative(source, file));
   fs.mkdirSync(path.dirname(target), {recursive: true});
   fs.copyFileSync(file, target);
  }
  fs.writeFileSync(path.join(made, 'pack.json'), JSON.stringify(pack, null, 2) + '\n');
  const done = label(made, n, game);
  check(made, folder, true);
  publish(made, folder);
  said(done, folder);
 } finally { discard(packs); }
}

// What is in this folder: [{kind:'pack'|'model'|'mugen'|'pak'|'ki2013', file, name}]
function look(folder, name) {
 const game = gameIn(folder), within = (outer, inner) => !path.relative(outer, inner).startsWith('..') && !path.isAbsolute(path.relative(outer, inner));
 if (game && (within(folder, game) || within(path.join(game, 'PAK'), folder))) {
  remember(game);
  console.log('GAME\t' + game);
  throw Error('This is the whole game. Pick the fighters you want from the list.');
 }
 // the PAK tools' whole output: a roster, gigabytes of it
 const roster = [folder, path.dirname(folder)].find(root => fs.existsSync(path.join(root, 'movedata')) && fs.existsSync(path.join(root, 'gltf')));
 if (roster && (roster === folder || path.basename(folder).toLowerCase() === 'gltf'))
  throw Error('This folder holds the whole KI (2013) roster. Open its gltf folder and drop just the fighter you want, such as jago.glb.');
 const files = filesBelow(folder, 6);
 const isPack = file => { try { return !!readJSON(file).fighter?.model; } catch { return false; } };
 const packFiles = files.filter(file => path.basename(file).toLowerCase() === 'pack.json' && isPack(file));
 if (packFiles.length) return packFiles.map(file => ({kind: 'pack', file: path.dirname(file)}));
 if (files.some(file => extension(file) === '.def')) {
  const found = spawnSync(findPython(), [importMugen, folder, '--find'], {encoding: 'utf8', windowsHide: true, env: {...process.env, PYTHONUTF8: '1'}});
  if (found.status !== 0) throw found.error || Error(found.stderr.trim().split(/\r?\n/).pop());
  const fighters = JSON.parse(found.stdout);
  if (fighters.length) return fighters.map(file => ({kind: 'mugen', file, name: path.basename(file, path.extname(file))}));
 }
 const models = files.filter(file => MODEL.includes(extension(file)));
 if (models.length) {
  // props and weapons sit deeper or are smaller than the fighter
  const depth = file => path.relative(folder, file).split(path.sep).length, top = Math.min(...models.map(depth));
  const file = models.filter(item => depth(item) === top).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
  if (models.length > 1) console.log('Found ' + models.length + ' models. Using ' + path.basename(file));
  return [{kind: 'model', file, name: path.basename(file, path.extname(file))}];
 }
 const pak = files.filter(file => extension(file) === '.pak');
 if (pak.length === 1 && process.env.KI2013_EXPORTER) return [{kind: 'pak', file: pak[0], name: path.basename(pak[0], path.extname(pak[0]))}];
 const fromGame = pakFighters(pak);
 if (fromGame.length) return fromGame;
 throw Error(files.some(file => extension(file) === '.def') ? 'The MUGEN fighter in ' + name + ' is missing its .sff or .air file. Download it again, or drop the whole folder.' : cannot(files, name));
}

function cannot(files, name) {
 const model = files.find(file => /\.(fbx|blend|obj|dae|max|ma|mb|stl|vrm|pmx)$/i.test(file));
 if (model) return path.basename(model) + ' is a 3D file the importer can\u2019t read. Open it in Blender and choose File > Export > glTF 2.0 (.glb), then drop that here.';
 return 'There is no fighter in ' + name + '. Drop a MUGEN fighter, a KI (2013) export, a GLB model or a shared character pack.';
}

async function addFighters(input, {game, from} = {}) {
 if (game !== undefined && !/^[\w .+-]{1,12}$/.test(game)) throw Error('Name the game in 12 letters or numbers at most, such as KI3.');
 const wanted = /^ki2013:(\w+)$/.exec(input)?.[1].toLowerCase(), source = path.resolve(input), name = path.basename(source);
 if (!wanted && !fs.existsSync(source)) throw Error('Could not find ' + name + '.');
 fs.mkdirSync(packRoot, {recursive: true});
 const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-fighter-add-'));
 try {
  let list, type = extension(source);
  if (wanted) list = [{kind: 'ki2013', id: wanted, game: installation(from), name: wanted}];
  else if (fs.statSync(source).isDirectory()) list = look(source, name);
  else if (['.zip', '.rar', '.7z'].includes(type)) {
   const folder = path.join(workspace, path.basename(name, path.extname(name)).replace(/[. ]+$/, '') || 'fighter');
   unpack(source, folder);
   list = look(folder, name);
  } else if (MODEL.includes(type)) list = [{kind: 'model', file: source, name: path.basename(source, path.extname(source))}];
  else if (type === '.pak') {
   list = process.env.KI2013_EXPORTER ? [{kind: 'pak', file: source, name: path.basename(source, path.extname(source))}] : pakFighters([source]);
   if (!list.length) throw Error('There is no fighter in ' + name + '. The game keeps its fighters in the PAKs called SPLIT_CHAR.');
  }
  // any file of a MUGEN fighter or a pack stands for its folder
  else if (MUGEN.includes(type) || name.toLowerCase() === 'pack.json') {
   const folder = path.dirname(source), beside = look(folder, path.basename(folder)).filter(item => path.dirname(item.file) === folder || item.file === folder);
   list = beside.length ? beside.slice(0, 1) : [];
   if (type === '.def' && beside[0]?.kind === 'mugen') list = [{...beside[0], file: source, name: path.basename(source, type)}];
   if (!list.length) throw Error(name + ' is only part of a fighter. Drop the whole folder it came in.');
  } else throw Error(cannot([source], name));

  if (list.length > MOST) throw Error('There are ' + list.length + ' fighters in ' + name + '. Drop up to ' + MOST + ' at a time.');
  // who is in the installations the drop names (more than one when PAKs of two copies are dropped together)
  const rosters = new Map(), rosterOf = at => rosters.get(at) || rosters.set(at, listFighters(at)).get(at);
  const failed = [];
  for (const item of list) {
   try {
    if (item.kind === 'pack') { installPack(item.file, game); continue; }
    if (item.kind === 'ki2013') {
     if (!item.game) throw Error(PART);
     const fighter = rosterOf(item.game).find(({id}) => id === item.id);
     if (!fighter) throw Error('This copy of Killer Instinct (2013) has no fighter called ' + item.id + '.');
     item.name = fighter.name;
     item.file = 'ki2013:' + item.id;
    }
    const {folder, n} = freeFolder(fighters[item.name.toLowerCase()]?.name || item.name);
    let done;
    const {missing = []} = await importCharacter(item.file, {folder, finish: made => { done = label(made, n, game, item.id); check(made, folder); }, ...(item.id ? {name: item.name, from: item.game} : {})});
    said(done, folder, missing.length ? missing.length + (missing.length === 1 ? ' move' : ' moves') + ' could not be brought over. Details lists ' + (missing.length === 1 ? 'it.' : 'them.') : '');
   } catch (error) {
    if (list.length === 1) throw error;
    failed.push(item.name || path.basename(item.file));
    console.log('Skipped ' + failed.at(-1) + ': ' + error.message);
   }
  }
  if (failed.length) throw Error('Could not add ' + failed.join(', ') + '.');
 } finally { discard(workspace); }
}

// errors a player can act on
function plain(error) {
 const text = String(error.message || error);
 if (/python/i.test(text) && (error.code === 'ENOENT' || /was not found|not recognized/i.test(text)) || /No module named/.test(text))
  return 'A part of the game\u2019s setup is missing (Python with Pillow). Run KI Ultimate Setup again, then retry.';
 if (error.code === 'ENOENT' && /chrome|msedge/i.test(text)) return '3D models need Google Chrome or Microsoft Edge installed.';
 return text;
}

// "--game KI3 --from <folder>" -> {game, from}
function optionsOf(words) {
 const options = {};
 for (let i = 0; i < words.length; i += 2) {
  const key = {'--game': 'game', '--from': 'from'}[words[i]];
  if (!key) throw Error('Unknown option: ' + words[i]);
  options[key] = words[i + 1] ?? '';
 }
 return options;
}

if (require.main === module) {
 const fail = error => { console.error(plain(error)); process.exitCode = 1; }, [input, ...words] = process.argv.slice(2);
 if (!input || input === '--help') console.log('Usage: node tools/add-fighter.js <file or folder, or ki2013:sadira> [--game KI3] [--from <folder of the installed game>]\n       node tools/add-fighter.js --ki2013 [folder of the installed game]');
 else (async () => input === '--ki2013' ? console.log(JSON.stringify(installedFighters(words[0]))) : addFighters(input, optionsOf(words)))().catch(fail);
}
module.exports = {addFighters, freeFolder, look, installedFighters};
