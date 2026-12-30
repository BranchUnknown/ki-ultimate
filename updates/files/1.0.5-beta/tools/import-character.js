'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {packGltf} = require('./pack-fighter-gltf');
const {extractPak} = require('./ki2013/extract-pak');
const {prepareCharacterPak} = require('./ki2013/prepare-character-pak');
const {readClips, repairShiftedClips, readRootMotion, readWorkshopProject, loadAnimationMap} = require('./import-fighter-animations');
const {announcerCall, findExport, findPakExport, build: buildKI} = require('./import-ki2013-fighter');
const {build: buildStandalone} = require('./import-ki2013-standalone');
const {writeWorkshopMoves} = require('./build-workshop-moves');
const {generateProfile} = require('./ki2013/auto-profile');
const {gameIn, findGame, fighterOfPak} = require('./ki2013/find-game');
const {readDamage} = require('./ki2013/tables');
const {aboutFighter, FILE: ABOUT} = require('./ki2013/about');
const {packRoot, idOf, packFighters, stage, publish, discard} = require('./character-packs');

// KI (2013) files some fighters under another name
// (voice: the name the announcer's sounds use; adjust: his own moves and sounds)
const fighters = {shago: {name: 'Shadow Jago', energy: '#b03cff', voice: 'JagoShdw', adjust: require('./ki2013/shago'), rules: {throwName: 'Jago'}},
 sadira: {name: 'Sadira', energy: '#b9d4ff', adjust: require('./ki2013/sadira'), rules: {counter: 'Shadow Recluse', instinct: {again: 'Web Trap', trap: true, jumpCancel: true, cooldown: 20}}},
 // parts: what he pulls out of nowhere, meshes of their own (tools/ki2013/build-with-props.py puts them in the model)
 prince: {name: 'Rash', energy: '#7bd63a', adjust: require('./ki2013/prince'), rules: {throws: false, chains: 'Crouching', counter: 'Shadow Big Boot', instinct: {again: 'Bike Assist', assist: true, atOnce: true, anytime: true, cooldown: 150}},
  parts: [{mesh: 'prince_bigboot_lf', bones: ['bind_left_bigBoot_ankle', 'bind_right_bigBoot_ankle'], wide: true}, {mesh: 'prince_ramhorns', bones: ['bind_ramHorns_base']}, {mesh: 'prince_speeder', bones: ['bind_speeder_root'], wide: true},
   {mesh: 'prince_stretchytongue', bones: ['bind_stretchyTongue_base_1'], wide: true}, {mesh: 'prince_wreckingball', bones: ['bind_wreckingBall'], wide: true},
   {mesh: 'prince_axe_rf', clips: ['combat/basic/standing/kick_hvy_r_01'], hides: 'prince_mirroringbase_lf', wide: true}]}};
const bases = 'combo fulgore gargos glacius jago kimwu maya orchid sabrewulf spinal tusk'.split(' ');
const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const writeJSON = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
// (output: give back what the tool prints instead of passing it on; packs: the folder it puts the pack into)
function run(program, args, {output, packs} = {}) {
 // UTF-8 for Python: printing a Japanese file name into a pipe fails in the Windows code page otherwise
 const child = spawnSync(program, args, {stdio: ['ignore', output ? 'pipe' : 'inherit', 'pipe'], windowsHide: true, maxBuffer: 64 * 1048576,
  env: {...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', ...(packs ? {KI_PACK_ROOT: packs} : {})}});
 if (child.status === 0) { process.stderr.write(child.stderr); return output ? child.stdout.toString('utf8') : undefined; }
 // the tool's own last line says what went wrong ("Could not find x.sff inside the character folder.")
 const detail = String(child.stderr || '').trim().split(/\r?\n/).filter(line => !/^\s*at\s/.test(line)).pop();
 throw child.error || Error(detail || path.basename(args[0]) + ' exited with code ' + child.status + '.');
}
// Python: KI_PYTHON, the copy setup installs beside the game, else the one setup settled for (Setup.cs, Runtimes): with Pillow and
// NumPy, on the PATH or where python.org's installer puts it without telling the PATH
let found;
function findPython() {
 const own = path.resolve(__dirname, '../../runtime/python/tools/python.exe');
 if (process.env.KI_PYTHON || fs.existsSync(own)) return process.env.KI_PYTHON || own;
 if (!found) {
  const folder = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python'), version = name => Number(/^Python3(\d+)/i.exec(name)?.[1] || 0);
  const others = !process.env.LOCALAPPDATA || !fs.existsSync(folder) ? [] : fs.readdirSync(folder).filter(version).sort((a, b) => version(b) - version(a)).map(name => path.join(folder, name, 'python.exe'));
  const fits = python => spawnSync(python, ['-c', 'import sys, PIL, numpy; sys.exit(sys.version_info < (3, 10))'], {windowsHide: true}).status === 0;
  found = others.length && ['python', ...others].find(fits) || 'python';
 }
 return found;
}

// The player's own installed Killer Instinct (2013), read by tools/ki2013/game. listFighters: [{id, name}].
// readFighter: everything about one fighter in a new folder, laid out like the PAK tools' output (findPakExport).
const reader = path.join(__dirname, 'ki2013', 'game', 'export_fighter.py');
const NO_GAME = 'Killer Instinct (2013) was not found on this PC. Install it with the Xbox app or Steam. If it is somewhere else, choose its folder with Find the game in Add a Fighter.';
const NOT_THERE = 'Killer Instinct (2013) is not in that folder. Pick the folder the game is installed in.';
// the installed game: in the folder somebody names (from), else where it is found
function installation(from) {
 const game = from ? gameIn(from) : findGame();
 if (!game) throw Error(from ? NOT_THERE : NO_GAME);
 return game;
}
const listFighters = game => JSON.parse(run(findPython(), [reader, '--game', game, '--list'], {output: true}).trim().split(/\r?\n/).pop());
function readFighter(game, id, folder) {
 const parts = fighters[id]?.parts?.map(part => part.mesh);
 run(findPython(), [reader, '--game', game, '--fighter', id, '--out', folder, ...(parts ? ['--parts', parts.join(',')] : [])]);
 return path.join(folder, 'gltf', id + '.glb');
}

function filesBelow(directory, depth = 4) {
 return fs.readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
  const filename = path.join(directory, entry.name);
  if (entry.isDirectory() && depth) return filesBelow(filename, depth - 1);
  return entry.isFile() ? [filename] : [];
 });
}

function one(files, extension) {
 const matches = files.filter(file => path.extname(file).toLowerCase() === extension);
 if (matches.length > 1) throw Error('Found multiple ' + extension + ' files. Select the individual character file.');
 return matches[0];
}

function generateAudio(files, workspace) {
 const cues = [];
 for (const file of files.sort()) {
  const suffix = path.extname(file).toLowerCase();
  if (!['.ogg', '.wav'].includes(suffix)) continue;
  const match = /^move[-_](\d{1,3})(?:[-_](start|hit|block))?(?:[-_][\w-]+)?$/i.exec(path.basename(file, path.extname(file)));
  if (!match || Number(match[1]) > 255) continue;
  const move = Number(match[1]), trigger = match[2]?.toLowerCase() || 'start';
  const clip = 'cue-' + (cues.length + 1) + suffix;
  fs.copyFileSync(file, path.join(workspace, clip));
  cues.push({move, event: trigger === 'start' ? 'start' : 'contact',
   ...(trigger === 'start' ? {} : {contact: trigger}), pick: move + '-' + trigger, clip});
 }
 if (cues.length) writeJSON(path.join(workspace, 'audio-cues.json'), {version: 1, cues});
 return cues.length;
}

// a fighter's own additions, which need the moves of the command list
function tuned(modelName, profile, listFile) {
 const own = fighters[modelName.toLowerCase()];
 const done = profile && listFile && own?.adjust ? own.adjust(profile, own) : profile;
 return done?.shared ? done.shared(done) : done;
}

// The profile of a KI (2013) fighter: his moves with the inputs of the game's own list (listFile), and with the names and inputs
// of the game's text table (text.json, beside the folder of its tables) where the export has it.
function fighterProfile(model, rows, gameinfo, name) {
 const modelName = path.basename(model, path.extname(model)), key = modelName.toLowerCase(), own = fighters[key];
 const has = gameinfo && fs.existsSync(gameinfo), listFile = has && filesBelow(gameinfo).find(file => path.basename(file).toLowerCase() === key + 'commandlist.xml');
 const comboFile = has && filesBelow(gameinfo).find(file => path.basename(file).toLowerCase() === key + 'precannedcombolist.xml');   // what the game's own CPU plays
 const ready = path.join(__dirname, 'ki2013', key + '-standalone.json');
 if (fs.existsSync(ready) && !own) return {listFile, profile: readJSON(ready)};
 const text = has && [gameinfo, path.dirname(gameinfo)].map(folder => path.join(folder, 'text.json')).find(file => fs.existsSync(file));
 const tables = has && readDamage(gameinfo, modelName), options = {rootMotion: readRootMotion(model, /navigation\/jumping\//i), ...(name ? {name} : {}), ...(text ? {text: readJSON(text)} : {}), ...own,
  ...(has ? {damage: tables.damage, chip: tables.chip} : {}), ...(listFile ? {commandList: fs.readFileSync(listFile, 'utf8')} : {}), ...(comboFile ? {cpuList: fs.readFileSync(comboFile, 'utf8')} : {})};
 return {listFile, profile: tuned(modelName, generateProfile(modelName, rows, readClips(model), options), listFile)};
}

// The same for the tools that measure (tools/ki2013/parity.js), from <export folder>/gltf/<fighter>.glb.
function prepareFighter(glb, {name} = {}) {
 const model = path.resolve(glb), exported = findPakExport(model), id = path.basename(model, path.extname(model)).toLowerCase();
 if (!exported) throw Error('There is no whole KI (2013) export around ' + model + '.');
 const {profile} = fighterProfile(model, readJSON(exported.exportFile), exported.gameinfo, name);
 return {id, name: fighters[id]?.name || name || exported.name, exported, profile};
}

// from: the folder of the installed game to read "ki2013:sadira" from (else the first one found).
// finish(folder): the caller's last changes to the pack, made before the pack is on character select.
async function importCharacter(input, {folder, extractOnly, from, finish, ...options} = {}) {
 const {game, base} = options, exporter = options.exporter || process.env.KI2013_EXPORTER;
 if (game !== undefined && !/^[\w .+-]{1,12}$/.test(game)) throw Error('Name the game in 12 letters or numbers at most, such as KI3.');
 if (base && !bases.includes(base)) throw Error('Unknown KI2 base: ' + base);
 // "ki2013:sadira" (the list in Add a Fighter) or one of the game's SPLIT_CHAR PAKs: read out of the installed game
 const installed = /^ki2013:\w+$/.test(input) ? {id: input.slice(7).toLowerCase(), game: installation(from)} : /\.pak$/i.test(input) && !exporter && !extractOnly ? fighterOfPak(input) : null;
 if (installed && !installed.game) throw Error(NO_GAME);
 const original = path.resolve(input);
 const slug = installed?.id || path.basename(original, fs.statSync(original).isDirectory() ? '' : path.extname(original));
 folder ||= slug.replace(/[^a-z0-9 _-]+/gi, '_').replace(/^[^a-z0-9]+/i, '').slice(0, 64);
 if (!/^[a-z0-9][a-z0-9 _-]{0,63}$/i.test(folder)) throw Error('Enter a pack folder name using letters, numbers, spaces, underscores or hyphens.');
 if (extractOnly) {
  const count = await extractPak(original, path.resolve(extractOnly));
  console.log('Extracted ' + count + ' assets to ' + path.resolve(extractOnly));
  return;
 }
 if (fs.existsSync(path.join(packRoot, folder))) throw Error('The output folder already exists: ' + path.join(packRoot, folder));
 if (packFighters().some(fighter => fighter.id === idOf(folder))) throw Error('That fighter ID already exists. Use a different pack folder name.');
 const packs = stage(), made = path.join(packs, folder);
 try {
  const {about, ...result} = await makePack(original, {...options, exporter, folder, packs, installed});
  if (process.env.KI_PORTRAIT_ONLY) return result;   // (only the portrait was drawn)
  if (about) fs.writeFileSync(path.join(made, ABOUT), about);
  finish?.(made);
  console.log('Finished: ' + publish(made, folder));
  return result;
 } finally { discard(packs); }
}

// The pack itself, as packs/folder. -> {missing: the moves that could not be brought over, about: the text about the fighter}
async function makePack(original, {folder, packs, installed, base, name, portrait, audio, exporter, game}) {
 const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-fighter-import-'));
 try {
  let source = original;
  if (installed) {
   name ||= listFighters(installed.game).find(fighter => fighter.id === installed.id)?.name;
   source = readFighter(installed.game, installed.id, path.join(workspace, 'export'));
  } else if (/\.pak$/i.test(source)) {
   if (!exporter) throw Error(path.basename(source) + ' has no fighter in it. The fighters are in the PAKs called SPLIT_CHAR.');
   const assets = path.join(workspace, 'assets');
   await prepareCharacterPak(source, assets);
   console.log('Running the KI 2013 exporter.');
   source = path.join(workspace, 'export');
   fs.mkdirSync(source);
   const args = [assets, source, original];
   if (/\.(?:c?js|mjs)$/i.test(exporter)) run(process.execPath, [path.resolve(exporter), ...args]);
   else run(exporter, args);
  }
  const python = process.env.KI_PYTHON = findPython(); // the bake's packing step reads KI_PYTHON
  if (/\.(def|zip)$/i.test(source)) {
   run(python, [path.join(__dirname, 'import-mugen-fighter.py'), source, folder, ...(name ? ['--name', name] : []), ...(game ? ['--game', game] : [])], {packs});
   return {};
  }
  const directory = fs.statSync(source).isDirectory() ? source : path.dirname(source);
  const directFiles = filesBelow(directory, 0);
  const asset = /\.gl(?:b|tf)$/i.test(source) ? source : one(directFiles, '.glb') || one(directFiles, '.gltf');
  if (!asset) {
   const def = one(filesBelow(directory), '.def');
   if (!def) throw Error('Choose a MUGEN DEF/ZIP, KI 2013 PAK/export folder, or a GLB/glTF model.');
   run(python, [path.join(__dirname, 'import-mugen-fighter.py'), def, folder, ...(name ? ['--name', name] : []), ...(game ? ['--game', game] : [])], {packs});
   return {};
  }
  const modelName = path.basename(asset, path.extname(asset));
  const isGlb = /\.glb$/i.test(asset);
  const model = isGlb ? asset : path.join(workspace, modelName + '.glb');
  if (!isGlb) packGltf(asset, model);
  // the same fighter with his props (tools/ki2013/build-with-props.py), when the export has it: only the drawing needs it
  const props = path.join(path.dirname(asset), modelName + '_props.glb'), parts = fighters[modelName.toLowerCase()]?.parts;
  const drawn = isGlb && parts && fs.existsSync(props) ? props : model;
  const configFile = path.join(workspace, 'fighter.json'), mapFile = path.join(workspace, 'animations.json');
  const moves = path.join(workspace, 'moves.json'), cues = path.join(workspace, 'audio-cues.json');
  let config, animationMap = '--auto', nameCall, colors, missing = [], about;
  const pakExport = isGlb && findPakExport(path.resolve(asset));
  const sidecar = pakExport ? pakExport.exportFile : directFiles.find(file => path.basename(file).toLowerCase() === modelName.toLowerCase() + '.json');
  if (sidecar && isGlb) {
   const rows = readJSON(sidecar);
   if (Array.isArray(rows) && rows.length && rows.every(row => typeof row?.move === 'string') && rows.some(row => row.animation?.path || row.frame_data)) {
    const exported = pakExport || findExport(directory, {model, optionalAudio: true});
    // the game's own list of the fighter's moves and inputs
    const gameinfo = exported.gameinfo || path.join(directory, 'gameinfo');
    const {profile, listFile} = base ? {} : fighterProfile(model, rows, gameinfo, name);
    const orchid = readJSON(path.join(__dirname, 'ki2013', 'orchid.json'));
    const canUseOrchid = (!base || base === 'orchid') && readClips(model).some(clip => clip.name === orchid.slots[0].clip);
    if (profile || canUseOrchid) {
     if (profile?.autoHurt) console.log('Built a standalone KI 2013 moveset: ' + profile.moves.length + ' moves' + (listFile ? ', with the inputs from the game\u2019s command list.' : ' (normals only: the export has no command list).'));
     missing = profile?.missing || [];
     if (missing.length) console.log(['Moves of the game\u2019s command list left out:', ...missing.map(move => ' ' + move.name + ': ' + move.reason)].join('\n'));
     const result = profile ? buildStandalone(exported, profile, workspace) : buildKI(exported, orchid, workspace);
     if (result.log.length) console.log(result.log.join('\n'));
     missing = [...missing, ...(result.dropped || [])];
     if (profile?.entries) about = {entries: profile.entries, estimates: profile.estimates, dropped: result.dropped};
     if (pakExport) {
      const own = fighters[modelName.toLowerCase()], root = path.resolve(path.dirname(model), '..');
      nameCall = await announcerCall(root, [own?.voice, modelName, exported.name].filter(Boolean), workspace);
      if (nameCall) console.log('Found the announcer\u2019s call.');
      const list = path.join(workspace, 'colors');
      run(python, [path.join(__dirname, 'ki2013', 'costume-colors.py'), drawn, path.join(root, 'characters'), list, JSON.stringify(profile?.colorNames || {})]);
      if (fs.existsSync(path.join(list, 'colors.json'))) colors = path.join(list, 'colors.json');
     }
     config = result.config;
     // (a skin the 2013 stages light up: the bake has plain light)
     const lightIntensity = +process.env.KI_LIGHT || profile?.lightIntensity;
     if (lightIntensity) config.fighter.model = {...config.fighter.model, presentation: {...config.fighter.model?.presentation, lightIntensity}};
     if (drawn !== model) config.fighter.model.parts = parts;
     animationMap = mapFile;
    }
   }
  }
  const clipCount = readClips(model).length;
  if (!config) {
   const workshop = readWorkshopProject(model);
   const workshopBase = workshop?.base;
   base ||= bases.includes(workshopBase) ? workshopBase : 'orchid';
   config = {fighter: {...(workshop?.origin ? {origin: String(workshop.origin).trim().slice(0, 12)} : {}), gameplayId: 'ki2_' + base, model: {presentation: {rotationY: 45}}}};
   const standalone = workshop?.mode === 'standalone';
   const map = loadAnimationMap('--auto', model, standalone ? undefined : base);
   if (standalone) {
    delete config.fighter.gameplayId;
    config.fighter.standalone = true;
    const moveCount = writeWorkshopMoves(workshop, map, workspace);
    console.log('Generated ' + moveCount + ' Workshop moves with authored inputs, timing, damage and attached hitboxes.');
   } else {
    console.log('Mapped ' + map.entries.length + ' animation slots from ' + clipCount + ' embedded clips. Gameplay uses KI2 ' + base + '. Unmapped slots use idle.');
   }
   writeJSON(mapFile, map);
   animationMap = mapFile;
  }
  if (!fs.existsSync(cues)) {
   const audioFiles = audio ? filesBelow(path.resolve(audio)) : [...directFiles, ...['audio', 'sounds'].flatMap(sub => {
    const dir = path.join(directory, sub);
    return fs.existsSync(dir) && fs.statSync(dir).isDirectory() ? filesBelow(dir, 1) : [];
   })];
   const count = generateAudio(audioFiles, workspace);
   if (count) console.log('Generated ' + count + ' audio cues from move-numbered sounds.');
  }
  if (game) config.fighter.origin = game;
  config.fighter.name = name || config.fighter.name || modelName.replace(/[_-]+/g, ' ');
  config.fighter.id = idOf(folder);
  writeJSON(configFile, config);
  const image = portrait || directFiles.find(file => /\.(png|jpe?g|webp)$/i.test(file) &&
   [modelName.toLowerCase(), 'portrait'].includes(path.basename(file, path.extname(file)).toLowerCase())) || '--auto';
  const fixed = path.join(workspace, 'repaired.glb'), bakeModel = repairShiftedClips(drawn, fixed, console.log).length ? fixed : drawn;
  const args = [path.join(__dirname, 'bake-santa-jago-sprites.js'), '--custom', configFile, bakeModel, animationMap, image, folder];
  if (fs.existsSync(moves)) args.push(moves);
  if (fs.existsSync(cues)) args.push('--audio-cues', cues);
  if (nameCall) args.push('--name-call', nameCall);
  if (colors) args.push('--colors', colors);
  run(process.execPath, args, {packs});
  return {missing, about: about && aboutFighter({...about, name: config.fighter.name})};
 } finally { discard(workspace); }
}

if (require.main === module) {
 (async () => {
  const [source, ...args] = process.argv.slice(2), options = {};
  if (!source || source === '--help') {
   console.log('Usage: node tools/import-character.js <source, or ki2013:sadira for the installed game> [--folder NAME] [--name NAME] [--game KIU] [--base orchid] [--portrait FILE] [--audio FOLDER] [--exporter PROGRAM] [--extract-only FOLDER] [--from FOLDER OF THE INSTALLED GAME]');
   return;
  }
  for (let i = 0; i < args.length; i += 2) {
   const key = {'--folder': 'folder', '--base': 'base', '--name': 'name', '--game': 'game', '--portrait': 'portrait',
    '--audio': 'audio', '--exporter': 'exporter', '--extract-only': 'extractOnly', '--from': 'from'}[args[i]];
   if (!key || !args[i + 1]) throw Error('Unknown option or missing value: ' + args[i]);
   options[key] = args[i + 1];
  }
  await importCharacter(source, options);
 })().catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = {fighters, importCharacter, prepareFighter, listFighters, installation, tuned, filesBelow, findPython, run, NO_GAME, NOT_THERE};
