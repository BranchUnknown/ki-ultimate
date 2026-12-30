#!/usr/bin/env node
'use strict';
// Rebuilds every game asset that comes from the original arcade games (and is therefore not in this repository)
// from the player's own copies of the MAME ROM sets and hard-disk images:
//
//   node tools/release/build-data.js --kinst-zip kinst.zip --kinst2-zip kinst2.zip \
//        --kinst-chd kinst.chd --kinst2-chd kinst2.chd --chdman <path to chdman.exe>
//
// Output: ../ki-arcade (a sibling of this folder, the layout serve.ps1 and every tool expects) and the derived folders
// inside this repository (assets/stills, assets/native-*, assets/ringouts, img/*-select, js/engine/gen, js/data/*).
// Steps are resumable: a step whose outputs exist is skipped (--force reruns, --only a,b runs some, --list shows them).
// Steps that do not depend on each other run at the same time, and so do the independent tool runs inside a step
// (--jobs N sets how many tools run at once; the default is one per CPU thread, fewer on PCs with little memory).
// Tool output is prefixed with its step's id. The slow stage builders check a sample of their camera views against the
// source renderer (KI_BUILD_CHECKS=sample); --full-checks checks every one, as running the tools by hand does.
// setup.ps1 is the interactive wrapper for Windows; this script is the whole pipeline and runs anywhere with
// node >= 18, python >= 3.10 (+ pillow, numpy), bsdtar or unzip, and chdman (from MAME). DCS sound extraction uses the
// bundled DCS Explorer build (tools/arcade/bin, Windows); other platforms can pass --dcs <their own build>.
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os'), { AsyncLocalStorage } = require('async_hooks');

const KU = path.resolve(__dirname, '..', '..');
const ARC = path.resolve(KU, '..', 'ki-arcade');
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a.startsWith('--')) { const k = a.slice(2); if (i + 1 < args.length && !args[i + 1].startsWith('--')) opt[k] = args[++i]; else opt[k] = true; }
}
const PY = opt.python || process.env.KI_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const DCS = opt.dcs || path.join(KU, 'tools', 'arcade', 'bin', 'DCSExplorer.exe');
const CHDMAN = opt.chdman || 'chdman';
const log = (...m) => { const s = m.join(' '); console.log(s); try { fs.appendFileSync(path.join(ARC, 'build-log.txt'), new Date().toISOString() + ' ' + s + '\n'); } catch {} };
const exists = (p) => fs.existsSync(p);
const A = (...p) => path.join(ARC, ...p), U = (...p) => path.join(KU, ...p);
function validDcsIndex(game) {
  try {
    const index = JSON.parse(fs.readFileSync(A('out/dcs', game, 'tracks.json'), 'utf8'));
    return index && !Array.isArray(index) && typeof index === 'object' && Object.keys(index).length > 0;
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return false;
    throw error;
  }
}
const releaseFolders = require('./manifest.json').folders;
const ki2SecondaryFrames = releaseFolders['arcade:out/art/kinst2/fighters'].list.filter(file => /\/xa[^/]*\.png$/.test(file));
const hasKi2SecondaryFrames = () => ki2SecondaryFrames.every(file => exists(A('out/art/kinst2/fighters', file)));
const videoFrames = (g) => { const movies = new Map(); for (const f of releaseFolders['arcade:out/art/' + g + '/video'].list) { const d = f.split('/')[0]; movies.set(d, [...(movies.get(d) || []), f]); } return [...movies].map(([dir, files]) => ({ entry: Number(dir.split('_')[0]), files: files.map(f => A('out/art', g, 'video', f)) })); };
const skyFiles = ['kinst', 'kinst2'].flatMap(g => releaseFolders['arcade:out/art/' + g + '/stages'].list.filter(f => /\/(sky|sky-symbolic|motion)\.(json|bin)\.gz$/.test(f)).map(f => A('out/art', g, 'stages', f)));
const hasAdditiveArt = () => releaseFolders['arcade:out/art/native-additive'].list.every(file => exists(A('out/art/native-additive', file)));
const mkdir = (p) => fs.mkdirSync(p, { recursive: true });

// at most JOBS tool processes at once (each emulator run can take 1-2 GB, hence the memory bound)
const JOBS = Math.max(1, Number(opt.jobs) || Math.min(os.availableParallelism ? os.availableParallelism() : os.cpus().length, Math.floor(os.totalmem() / 2 ** 31)));
// waiting runs of the steps on the long path to the end (the stage builders and what they wait for) get a free slot first
const PRIORITY = { attract: 3, fights: 3, skies: 3, stages: 2, 'native-stages': 2 };
let free = JOBS; const queue = [];
const acquire = (prio) => free > 0 ? (free--, Promise.resolve()) : new Promise(r => { queue.push({ r, prio }); queue.sort((a, b) => b.prio - a.prio); });
const release = () => { const next = queue.shift(); if (next) next.r(); else free++; };
const current = new AsyncLocalStorage();   // the id of the step a tool run belongs to
const ENV = { ...process.env, KI_PYTHON: PY, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', KI_KEEP_CATALOG: '1', KI_BUILD_CHECKS: opt['full-checks'] ? 'full' : 'sample' };
function lines(stream, sink) {
  let rest = ''; stream.setEncoding('utf8');
  stream.on('data', d => { rest += d; const parts = rest.split(/\r\n|\r|\n/); rest = parts.pop(); for (const l of parts) if (l.trim()) sink(l); });
  stream.on('end', () => { if (rest.trim()) sink(rest); });
}
async function run(cmd, cmdArgs, cwd, extra = {}) {
  const shown = [cmd, ...cmdArgs].map(s => /\s/.test(s) ? '"' + s + '"' : s).join(' '), step = current.getStore() || 'build', tag = '[' + step + '] ';
  await acquire(PRIORITY[step] || 0);
  try {
    log(tag + '  $', shown, '(in ' + path.relative(KU, cwd) + ')');
    return await new Promise((resolve, reject) => {
      const p = cp.spawn(cmd, cmdArgs, { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...ENV, ...(extra.env || {}) } }), out = [];
      if (extra.capture) p.stdout.on('data', d => out.push(d)); else lines(p.stdout, l => console.log(tag + l));
      lines(p.stderr, l => log(tag + l));
      p.on('error', e => reject(new Error(shown + ': ' + e.message)));
      p.on('close', code => code !== 0 && !extra.ok ? reject(new Error(shown + ' exited with ' + code)) : resolve(Buffer.concat(out).toString()));
    });
  } finally { release(); }
}
// waits for every run (none is left running when one fails), then throws the first failure
async function all(jobs) { const r = await Promise.allSettled(jobs); const bad = r.find(x => x.status === 'rejected'); if (bad) throw bad.reason; return r.map(x => x.value); }
const node = (script, a = [], cwd = KU) => run(process.execPath, [script, ...a], cwd);
const py = (script, a = [], cwd = KU) => run(PY, [script, ...a], cwd);
const copy = (from, to) => { mkdir(path.dirname(to)); fs.copyFileSync(from, to); };
const stateFile = (name) => A('out/state', name);
const validSnapshot = (file) => {
  if (!exists(file)) return false;
  try {
    // KInst saves a length-prefixed JSON header followed by both RAM banks.
    const data = require('node:zlib').gunzipSync(fs.readFileSync(file), { maxOutputLength: 16 * 1024 * 1024 });
    return data.length > 4 && data.readUInt32LE(0) > 0 &&
      data.length === 4 + data.readUInt32LE(0) + 0x880000;
  } catch (error) {
    if (error.code !== 'ENOENT' && !error.code?.startsWith('Z_') && error.code !== 'ERR_BUFFER_TOO_LARGE') throw error;
    return false;
  }
};
async function buildSnapshot(name, write) {
  const file = stateFile(name);
  if (validSnapshot(file)) return;
  if (exists(file)) log('   rebuilding invalid snapshot: ' + name);
  mkdir(path.dirname(file));
  const temporary = file + '.' + require('node:crypto').randomUUID() + '.tmp';
  try {
    await write(temporary);
    if (!validSnapshot(temporary)) throw new Error('Invalid snapshot generated: ' + name);
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}
// Resume just after each ROM loader hands off to the game program, before the visible boot screens.
const attractSnapshots = [
  ['ki', '700', 'ki_attract700.gz'], ['ki2', '1300', 'ki2_attract1300.gz'],
  ['ki', '53', 'ki_cold_boot.gz'], ['ki2', '63', 'ki2_cold_boot.gz'],
];
const fightSnapshots = [
  ...[5, 6, 7, 8, 9, 13, 20].map(n => ['mkfight.js', 'ki_fight_stage' + n + '.gz', String(n)]),
  ['mkfight2.js', 'ki2_fight_jago_maya.gz'],
  ...[1, 5, 6, 7, 8, 9, 10].map(n => ['mkfight2.js', 'ki2_fight_stage' + n + '.gz', String(n)]),
];
const snapshotCopies = [
  ['ki2_fight_idle.gz', 'ki2_fight_jago_maya.gz'],
  ['ki_after_start.gz', 'ki_fight_stage5.gz'],
  ['ki2_after_start.gz', 'ki2_fight_jago_maya.gz'],
];
// copies a file only when the destination is missing or older, so edits made in ../ki-arcade/tools are kept
const copyTree = (from, to, filter = () => true) => { for (const e of fs.readdirSync(from, { withFileTypes: true })) { const f = path.join(from, e.name), t = path.join(to, e.name); if (e.isDirectory()) copyTree(f, t, filter); else if (filter(f) && (!exists(t) || fs.statSync(t).mtimeMs < fs.statSync(f).mtimeMs)) copy(f, t); } };
const sizeIs = (p, n) => exists(p) && fs.statSync(p).size === n;
const dirCount = (p) => exists(p) ? fs.readdirSync(p).length : 0;

// ---- inputs
const ROMS = {
  kinst: { zip: opt['kinst-zip'], files: ['ki-l15d.u98', 'u10-l1', 'u11-l1', 'u12-l1', 'u13-l1', 'u33-l1', 'u34-l1', 'u35-l1', 'u36-l1'], dcs: ['u10-l1', 'u11-l1', 'u12-l1', 'u13-l1', 'u33-l1', 'u34-l1', 'u35-l1', 'u36-l1'], chd: opt['kinst-chd'], raw: 131076608 },
  kinst2: { zip: opt['kinst2-zip'], files: ['ki2-l14.u98', 'ki2_l1.u10', 'ki2_l1.u11', 'ki2_l1.u12', 'ki2_l1.u13', 'ki2_l1.u33', 'ki2_l1.u34', 'ki2_l1.u35', 'ki2_l1.u36'], dcs: ['ki2_l1.u10', 'ki2_l1.u11', 'ki2_l1.u12', 'ki2_l1.u13', 'ki2_l1.u33', 'ki2_l1.u34', 'ki2_l1.u35', 'ki2_l1.u36'], chd: opt['kinst2-chd'], raw: 457673216 },
};
if (opt['roms-dir']) for (const g of Object.keys(ROMS)) ROMS[g].zip ||= path.join(opt['roms-dir'], g + '.zip');
if (opt['chd-dir']) for (const g of Object.keys(ROMS)) ROMS[g].chd ||= [path.join(opt['chd-dir'], g + '.chd'), path.join(opt['chd-dir'], g, g + '.chd')].find(exists) || path.join(opt['chd-dir'], g + '.chd');

function extractZip(zip, dest) {
  mkdir(dest);
  // bsdtar (Windows 10+, macOS, most Linux) reads zip files; fall back to unzip
  // (on Windows the system's own tar.exe: a GNU tar earlier on PATH, e.g. Git's, cannot read zip files)
  const winTar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : null;
  const r = cp.spawnSync(winTar && exists(winTar) ? winTar : 'tar', ['-xf', zip, '-C', dest], { stdio: 'inherit' });
  if (r.status === 0) return;
  const u = cp.spawnSync('unzip', ['-o', '-q', zip, '-d', dest], { stdio: 'inherit' });
  if (u.status !== 0) throw new Error('could not extract ' + zip + ' (needs bsdtar or unzip)');
}
function chdExtract(chd, raw) {
  mkdir(path.dirname(raw));
  // modern chdman (0.141+): "extracthd -i in.chd -o out"; the 2010 release (0.140) uses "-extract in.chd out"
  let r = cp.spawnSync(CHDMAN, ['extracthd', '-i', chd, '-o', raw, '-f'], { stdio: 'inherit' });
  if (r.error) throw new Error('chdman not found (' + CHDMAN + '): pass --chdman <path to chdman.exe from your MAME folder>');
  if (r.status !== 0) { try { fs.unlinkSync(raw); } catch {} r = cp.spawnSync(CHDMAN, ['-extract', chd, raw], { stdio: 'inherit' }); }
  if (r.status !== 0) throw new Error('chdman could not extract ' + chd);
}

const KI1 = ['jago', 'tjcombo', 'spinal', 'thunder', 'glacius', 'fulgore', 'cinder', 'sabrewulf', 'orchid', 'riptor', 'eyedol'];
const KI2 = ['jago', 'combo', 'spinal', 'tusk', 'glacius', 'fulgore', 'kimwu', 'sabrewulf', 'orchid', 'maya', 'gargos'];
const pad = (n) => String(n).padStart(2, '0');
const fighterDir = (g, i) => pad(i + 1) + '_' + (g === 'kinst' ? KI1 : KI2)[i];

// The renderer asks for fighters_4x/<fighter>/meta.json (the upscaled art's index) before the original-size one and uses
// the original frames when no upscaled image exists; the index itself is the original one plus the empty-slot count.
function write4xMeta(src, dst) {
  const m = JSON.parse(fs.readFileSync(src, 'utf8'));
  let empty = 0; for (const a of m.anims || []) for (const f of a.frames || []) if (!f) empty++;
  const out = {}; for (const k of Object.keys(m)) { out[k] = m[k]; if (k === 'bad_frames') out.empty_slots = empty; }
  if (out.empty_slots === undefined) out.empty_slots = empty;
  mkdir(path.dirname(dst)); fs.writeFileSync(dst, JSON.stringify(out, null, 1));
}

// ---- the pipeline. after: the steps whose outputs a step reads (a step starts once those are done; the others run
// alongside). Steps are listed in a working serial order, so every dependency is listed before its step.
const steps = [
  { id: 'tools', title: 'Arcade tools into ../ki-arcade', always: true, run() {
    for (const d of ['roms/kinst', 'roms/kinst2', 'disk', 'out/state', 'out/emu', 'out/art', 'out/dcs', 'out/kinst', 'out/kinst2', 'tools/emu']) mkdir(A(d));
    copyTree(U('tools', 'arcade'), A('tools'), f => !f.includes(path.sep + 'bin' + path.sep) && !f.includes(path.sep + 'data' + path.sep));
    // analysis tables the tools read: function addresses (Ghidra) and script-command operand lengths (tools/emu/vm_lengths.js)
    for (const g of ['kinst', 'kinst2']) for (const f of ['functions.tsv', 'vm_lengths.txt']) if (!exists(A('out', g, f))) copy(U('tools', 'arcade', 'data', g, f), A('out', g, f));
  } },
  { id: 'roms', title: 'ROM sets (kinst.zip, kinst2.zip)', after: [], done: () => ['kinst', 'kinst2'].every(g => ROMS[g].files.every(f => sizeIs(A('roms', g, f), 524288))), run() {
    for (const g of ['kinst', 'kinst2']) {
      const r = ROMS[g];
      if (r.files.every(f => sizeIs(A('roms', g, f), 524288))) continue;
      if (!r.zip || !exists(r.zip)) throw new Error('need --' + g + '-zip <path to MAME ' + g + '.zip>' + (r.zip ? ' (not found: ' + r.zip + ')' : ''));
      extractZip(r.zip, A('roms', g));
      const missing = r.files.filter(f => !sizeIs(A('roms', g, f), 524288));
      if (missing.length) throw new Error(r.zip + ' is not the expected set (' + (g === 'kinst' ? 'Killer Instinct v1.5d' : 'Killer Instinct 2 v1.4') + '): missing ' + missing.join(', '));
    }
  } },
  { id: 'disk', title: 'Hard-disk images (kinst.chd, kinst2.chd -> disk/*.raw)', after: ['roms'], done: () => ['kinst', 'kinst2'].every(g => sizeIs(A('disk', g + '.raw'), ROMS[g].raw)), run() {
    for (const g of ['kinst', 'kinst2']) {
      const r = ROMS[g], raw = A('disk', g + '.raw');
      if (sizeIs(raw, r.raw)) continue;
      if (!r.chd || !exists(r.chd)) throw new Error('need --' + g + '-chd <path to MAME ' + g + '.chd>' + (r.chd ? ' (not found: ' + r.chd + ')' : ''));
      chdExtract(r.chd, raw);
      if (!sizeIs(raw, r.raw)) throw new Error(raw + ' is ' + fs.statSync(raw).size + ' bytes, expected ' + r.raw + ' (' + g + '.chd is not the expected image)');
    }
  } },
  { id: 'unpack', title: 'Program images (boot ROM unpacker -> out/*.bin)', after: ['roms'], done: () => sizeIs(A('out', 'kinst_l15d.bin'), 543232) && sizeIs(A('out', 'kinst2_l14.bin'), 633152), run() {
    return all([node(A('tools', 'unpack.js'), ['roms/kinst/ki-l15d.u98', 'out/kinst_l15d'], ARC), node(A('tools', 'unpack.js'), ['roms/kinst2/ki2-l14.u98', 'out/kinst2_l14'], ARC)]);
  } },
  // the fighter-script listings; artdump.default_ramp reads them to colour glow frames and previews with the ramp each
  // character uses most (without them every preview falls back to ramp 0)
  { id: 'scripts', title: 'Fighter-script listings (out/<game>/scripts_N.txt)', after: ['unpack', 'disk'], done: () => ['kinst', 'kinst2'].every(g => exists(A('out', g, 'scripts_11.txt'))), run() {
    const jobs = [];
    for (const g of ['kinst', 'kinst2']) for (let t = 1; t <= 11; t++) {
      mkdir(A('out', g)); jobs.push(run(PY, [A('tools/kiscript.py'), g, String(t)], ARC, { capture: true }).then(text => fs.writeFileSync(A('out', g, 'scripts_' + t + '.txt'), text)));
    }
    return all(jobs);
  } },
  { id: 'attract', title: 'Attract-mode board snapshots', after: ['unpack', 'disk'], done: () => attractSnapshots.every(([, , name]) => validSnapshot(stateFile(name))), run() {
    return all(attractSnapshots.map(([game, frames, name]) =>
      buildSnapshot(name, temporary => node(A('tools/emu/mkattract.js'), [game, frames, temporary], ARC))));
  } },
  { id: 'fights', title: 'Fight snapshots per stage (ring-outs, 3D stage packs, HUD)', after: ['attract'], done: () =>
    fightSnapshots.every(([, name]) => validSnapshot(stateFile(name))) &&
    snapshotCopies.every(([name]) => validSnapshot(stateFile(name))), async run() {
    await all(fightSnapshots.map(([script, name, stage]) => buildSnapshot(name, temporary => {
      const args = script === 'mkfight.js' ? ['2', '1'] : [];
      args.push(path.basename(temporary));
      if (stage) args.push(stage);
      return node(A('tools/emu', script), args, ARC);
    })));
    // the combo announcers (js/render/native-announcer-ki1.js) need a state taken after a game has started, when the HUD
    // palette is loaded: without it the KI1 / KI2 combo titles draw in colour 0 (black). Any fight snapshot qualifies.
    for (const [name, source] of snapshotCopies) await buildSnapshot(name, temporary => copy(stateFile(source), temporary));
  } },
  { id: 'recomp', title: 'Classic engine: arcade programs translated to JS (js/engine/gen/ki1.js, ki2.js)', after: ['unpack'], done: () => exists(U('js/engine/gen/ki1.js')) && exists(U('js/engine/gen/ki2.js')), run() {
    return all([node(U('tools/recomp.js'), ['ki1']), node(U('tools/recomp.js'), ['ki2'])]);
  } },
  { id: 'fighters', title: 'Fighter sprites, 6 costumes x 2 games', after: ['scripts'], done: () => hasKi2SecondaryFrames() && ['kinst', 'kinst2'].every(g => [0, 1, 2, 3, 4, 5].every(c => KI1.every((_, i) => exists(A('out/art', g, c ? 'fighters_c' + c + '_4x' : 'fighters_4x', fighterDir(g, i), 'meta.json'))))), run() {
    // One job per fighter: its six costumes are the same frames under six palettes, decoded once. meta.json is written last.
    const jobs = [];
    for (const g of ['kinst', 'kinst2']) for (let i = 0; i < 11; i++) {
      const folders = [0, 1, 2, 3, 4, 5].map(c => 'fighters' + (c ? '_c' + c : '')), meta = (dir) => A('out/art', g, dir, fighterDir(g, i), 'meta.json');
      const ready = folders.every(dir => exists(meta(dir))) && (g !== 'kinst2' || hasKi2SecondaryFrames());
      const dump = ready ? Promise.resolve() : py(A('tools/artdump.py'), [...(g === 'kinst2' ? ['kinst2'] : []), '--costume', 'all', String(i + 1)], ARC);
      jobs.push(dump.then(() => { for (const dir of folders) write4xMeta(meta(dir), meta(dir + '_4x')); }));
    }
    return all(jobs);
  } },
  { id: 'effects', title: 'Boot-loaded effect animations (sparks, blood, dust)', after: ['scripts'], done: () => exists(A('out/art/kinst/effects/meta.json')) && exists(A('out/art/kinst2/effects/meta.json')), run() {
    return all([py(U('tools/build-boot-effects.py')), py(U('tools/build-boot-effects.py'), ['kinst2'])]);
  } },
  { id: 'finishers', title: 'Streamed animation banks (finishers, ultras, specials, win poses)', after: ['scripts'], done: () => exists(A('out/art/kinst/finishers/11/meta.json')) && exists(A('out/art/kinst2/finishers/11/meta.json')), run() {
    return all([exists(A('out/art/kinst/finishers/11/meta.json')) ? null : py(U('tools/build-eyedol-finisher-art.py')), py(U('tools/build-eyedol-finisher-art.py'), ['kinst2'])]);
  } },
  { id: 'assets', title: 'HUD, fonts, portraits, boot screens', after: ['scripts'], done: () => exists(A('out/art/kinst/assets/hud_boot/index.json')) && exists(A('out/art/kinst2/assets/boot/index.json')), run() {
    return all([py(A('tools/assets.py'), ['kinst', '110000', '4510', '--name', 'hud_boot'], ARC), py(A('tools/assets.py'), ['kinst2', '--name', 'boot'], ARC)]);
  } },
  { id: 'stages', title: 'Stage backgrounds (2D)', after: ['scripts', 'fights'], done: () => exists(A('out/art/kinst/stages/15/bg_001.png')) && exists(A('out/art/kinst2/stages/15/bg_000.png')), run() {
    return all([exists(A('out/art/kinst/stages/15/bg_001.png')) ? null : py(A('tools/stagedump.py'), [], ARC), node(A('tools/emu/ki2bg.js'), ['0', '1', '3', '4', '11', '12', '15'], ARC)]);
  } },
  { id: 'stages3d', title: 'Real-time 3D stages (textures, skies, scenes)', after: ['scripts'], done: () => exists(A('out/art/kinst/stages3d/09/index.json')) && exists(A('out/art/kinst2/stages3d/09/index.json')) && exists(A('out/art/kinst2/stages3d/08/scene.obj')), async run() {
    await all([py(A('tools/stage3d.py'), ['kinst'], ARC), py(A('tools/stage3d.py'), ['kinst2'], ARC)]);
    await py(A('tools/stage3dobj.py'), [], ARC); await py(A('tools/ki2scene.py'), [], ARC);
  } },
  { id: 'video', title: 'Attract / ending video streams (decoded by the translated game code)', after: ['disk', 'recomp'], done: () => ['kinst', 'kinst2'].every(g => videoFrames(g).every(m => m.files.every(exists))), async run() {
    // the gallery's lists first: each movie is then decoded once for both the video folder and the gallery ('stills')
    await all([exists(U('assets/stills/ki1/manifest.json')) ? null : node(U('tools/build-stills-ki1.js')), exists(U('assets/stills/ki2/media-manifest.json')) ? null : node(U('tools/inventory-media-ki2.js'))]);
    const jobs = [];
    ['kinst', 'kinst2'].forEach((g, i) => {
      const todo = videoFrames(g).filter(m => opt.force || !m.files.every(exists)), decode = (list) => node(U('tools/build-media-frames.js'), ['--video', String(i + 1), ...list.map(m => String(m.entry))]);
      const pictures = todo.filter(m => m.files.length === 1); if (pictures.length) jobs.push(decode(pictures));
      for (const m of todo.filter(m => m.files.length > 1).sort((a, b) => b.files.length - a.files.length)) jobs.push(decode([m]));
    });
    return all(jobs);
  } },
  { id: 'stage-actors', title: 'Stage props and particles', after: ['fights', 'recomp', 'fighters', 'effects', 'stages', 'stages3d'], done: () => exists(A('out/art/kinst2/stage_actors/15/textures.kipack')) && exists(A('out/art/kinst/stage_actors/01/textures.kipack')) && exists(A('out/art/kinst2/stage_particles/meta.json')), async run() {
    await node(U('tools/stage-actors-art.js'), ['0', '1', '3', '4', '11', '12', '15']); await node(U('tools/stage-actors-ki1-art.js'));
    await node(U('tools/stage-actors-particles-ki2-art.js')); await node(U('tools/stage-actors-impact-art-ki2.js')); await node(U('tools/pack-stage-actors.js'));
  } },
  { id: 'additive', title: 'Additive (glow) frames and KI2 particles', after: ['fighters', 'effects', 'stage-actors'], done: () => hasAdditiveArt(), async run() {
    await node(U('tools/build-native-additive.js')); await node(U('tools/build-native-particles.js'));
  } },
  { id: 'dcs', title: 'Sound: DCS tracks rendered with DCS Explorer', after: ['roms'], done: () => ['kinst', 'kinst2'].every(validDcsIndex), async run() {
    if (!exists(DCS)) throw new Error('DCS Explorer not found: ' + DCS + ' (pass --dcs <DCSExplorer.exe>, see tools/arcade/bin)');
    for (const g of ['kinst', 'kinst2']) {
      if (validDcsIndex(g)) continue;
      const d = A('out/dcs', g); mkdir(path.join(d, 'roms')); mkdir(path.join(d, 'tracks'));
      ROMS[g].dcs.forEach((f, i) => copy(A('roms', g, f), path.join(d, 'roms', 'u' + (i + 2) + '.bin')));
      const rel = 'out/dcs/' + g;
      fs.writeFileSync(path.join(d, 'catalog.txt'), await run(DCS, ['--info', '--tracks', '--streams', rel + '/roms'], ARC, { capture: true, ok: true }));
      fs.writeFileSync(path.join(d, 'programs.txt'), await run(DCS, ['--info', '--programs', rel + '/roms'], ARC, { capture: true, ok: true }));
      await run(DCS, ['--silent', '--terse', '--extract-tracks=' + rel + '/tracks/track_', rel + '/roms'], ARC, { ok: true });
      if (dirCount(path.join(d, 'tracks')) < 1000) throw new Error('DCS Explorer wrote too few tracks for ' + g + ' (see ' + d + ')');
      await py(A('tools/dcs_index.py'), [g], ARC);
    }
  } },
  { id: 'tables', title: 'Generated tables: arcade AI, finisher inputs, KI2 stream art', after: ['fights', 'recomp', 'fighters', 'finishers'], done: () => ['ai-ki1.js', 'ai-ki2.js', 'ki1-humiliation-inputs.js', 'ki2-art-tables.js', 'ki2-stream-art.js'].every(f => exists(U('js/engine/gen', f))) && exists(U('assets/native-ki2-streams/palettes.png')), async run() {
    await node(U('tools/build-native-art-tables.js')); await node(U('tools/build-native-arcade-ai.js'));
    await node(U('tools/build-ki2-finisher-art.js')); await node(U('tools/build-humiliation-inputs.js'));
  } },
  { id: 'hit-art', title: 'Blood, hit effects and palette overrides', after: ['fighters', 'effects', 'additive'], done: () => exists(U('js/data/native-palette-overrides.js')) && exists(U('js/data/native-cross-blood.js')) && exists(U('assets/native-hit-effects/ki1/meta.json')), async run() {
    await node(U('tools/build-native-palette-overrides.js')); await node(U('tools/engine-12-hit-art.js')); await node(U('tools/build-cross-blood-palettes.js'));
  } },
  { id: 'meter', title: 'KI2 HUD meter art', after: ['fights', 'recomp'], done: () => exists(U('assets/native-hud/ki2-meter.png')) && exists(U('js/data/native-meter-vectors.js')), async run() {
    await node(U('tools/build-native-meter.js')); await node(U('tools/build-native-meter-vectors.js'));
  } },
  { id: 'stills', title: 'Still pictures and movie frames (gallery)', after: ['attract', 'fights', 'recomp', 'video'], done: () => exists(U('assets/stills/video-thumbs.json')), async run() {
    if (!exists(U('assets/stills/ki1/manifest.json'))) await node(U('tools/build-stills-ki1.js'));
    if (!exists(U('assets/stills/ki2/manifest.json'))) await node(U('tools/build-stills-ki2.js'));
    if (!exists(U('assets/stills/ki2/media-manifest.json'))) await node(U('tools/inventory-media-ki2.js'));
    await node(U('tools/build-media-frames.js')); await py(U('tools/build-video-thumbs.py'));
  } },
  { id: 'native-stages', title: 'Stage bundles and 3D stage packs', after: ['fights', 'stages', 'stages3d'], done: () => exists(A('out/art/kinst/stages/10/textures.kipack')) && exists(A('out/art/kinst/stages3d/20/ram.bin.gz')) && exists(A('out/art/kinst2/stages3d/10/ram.bin.gz')), async run() {
    // build-native-stages.js would also rewrite js/data/native-stages.js, but the shipped catalog has fields added later
    // (sky / motion files, the 3D stages): KI_KEEP_CATALOG keeps it, the step takes only the texture bundles
    await node(U('tools/build-native-stages.js'));
    await all([node(U('tools/build-stage3d-packs.js'), ['kinst', '5', '6', '7', '8', '9', '20']), node(U('tools/build-stage3d-packs.js'), ['kinst2', '5', '6', '7', '8', '9', '10'])]);
  } },
  { id: 'skies', title: 'Stage skies and camera motion', after: ['fights', 'recomp'], done: () => skyFiles.every(exists) && exists(U('assets/stage-previews/ki2-ship-sky.json.gz')), async run() {
    // these builders each write only their own stages' files: one run per stage, all at once (the longest first)
    require(U('js/data/native-stages.js'));
    const motion = globalThis.KINativeStageCatalog.filter(s => !s.stage3d && !s.sky).map(s => s.id);
    for (const f of skyFiles) mkdir(path.dirname(f));
    await all([
      // the ship-stage preview reads the ship sky
      node(U('tools/build-native-ship-sky.js')).then(() => node(U('tools/build-ship-stage-preview.js'))),
      ...['4', '11'].map(n => node(U('tools/build-native-animated-skies.js'), [n])),
      ...['4', '11'].map(n => node(U('tools/build-native-symbolic-skies.js'), [n])),
      ...['1', '3', '15'].map(n => node(U('tools/build-native-skies.js'), [n])),
      ...motion.map(id => node(U('tools/build-native-stage-motion.js'), [id])),
    ]);
  } },
  { id: 'ringouts', title: 'Ring-out backgrounds and movies', after: ['fights', 'recomp', 'stages3d', 'native-stages'], done: () => exists(U('assets/ringouts/ki1.json')) && exists(U('assets/ringouts/ki2.json')) && exists(U('assets/ringouts/ki1-stage6-landing.bin.gz')), async run() {
    await node(U('tools/build-ringout-backgrounds.js')); await node(U('tools/build-ringout-landing-ki1.js')); await node(U('tools/build-ringout-movies.js'));
  } },
  // bundles every art folder: after every step that writes art
  { id: 'packs', title: 'Texture bundles (one request per art folder)', after: ['fighters'], done: () => ['kinst', 'kinst2'].every(g => ['', '_c1', '_c2', '_c3', '_c4', '_c5'].every(c => KI1.every((_, i) => exists(A('out/art', g, 'fighters' + c, fighterDir(g, i), 'textures.kipack'))))), async run() {
    await py(U('tools/build-texture-packs.py'));   // artdump.py wrote the fighters' bundles; this makes any that are missing or older than their frames
    // the _4x folders hold only each fighter's meta.json (the renderer draws the original-size frames): drop their bundles
    for (const g of ['kinst', 'kinst2']) for (const c of ['', '_c1', '_c2', '_c3', '_c4', '_c5']) { const d = A('out/art', g, 'fighters' + c + '_4x'); if (exists(d)) for (const f of fs.readdirSync(d)) fs.rmSync(path.join(d, f, 'textures.kipack'), { force: true }); }
  } },
  { id: 'menu-art', title: 'Main-menu fighter sheets and name plates', after: ['assets', 'fighters', 'packs'], done: () => exists(U('img/ki1-select/27.png')) && exists(U('img/ki2-select/51.png')) && exists(U('img/Names/VS/19_a006_f000.png')), async run() {
    mkdir(U('img/ki1-select')); mkdir(U('img/ki2-select'));
    await all([py(U('tools/ki1-select-sheets.py')), py(U('tools/ki2-select-sheets.py'))]);
    for (const [sub, names] of Object.entries(NAMES)) for (const n of names) copy(A('out/art/kinst/assets/hud_boot', n), U('img/Names', sub, n));
  } },
  { id: 'portraits', title: 'Select-screen portraits (fallback for img/Portraits)', after: ['assets', 'packs'], done: () => exists(A('out/art/portraits_4x/ki1_11.png')) && exists(A('out/art/portraits_4x/ki2_22_f8.png')), run() {
    return py(U('tools/release/build-portraits.py'), [A('out/art')]);
  } },
  { id: 'thumbs', title: 'Stage-select thumbnails (each stage alone: no fighters or HUD, from the translated board)', after: ['attract', 'recomp', 'effects', 'tables', 'hit-art', 'meter'], done: () => THUMBS.every(([g, n]) => exists(A('out/art/stage_thumbs', g + '_' + pad(n) + '.png'))), run() {
    mkdir(A('out/art/stage_thumbs'));
    return all(THUMBS.map(([g, n]) => { const out = A('out/art/stage_thumbs', g + '_' + pad(n) + '.png'); if (exists(out) && !opt.force) return null;
      return run(process.execPath, [U('test/board_fight.js'), g === 'ki1' ? 'ki' : 'ki2', '1', g === 'ki1' ? '7' : '10', g === 'ki1' ? '1300' : '1400'], KU, { env: { STAGE: String(n), STAGEONLY: '1', OUT: out } }); }));
  } },
];
// stage numbers of js/data/roster.js (KIRoster.stages), each with a thumbnail art/stage_thumbs/<game>_<nn>.png
const THUMBS = [...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 20].map(n => ['ki1', n]), ...[0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15].map(n => ['ki2', n])];
// img/Names: fighter name plates (asset 17, animation 10) and the VS letters (asset 19, animation 6) of KI1's boot bank
const NAMES = {
  KI1: ['17_a010_f002.png', '17_a010_f004.png', '17_a010_f005.png', '17_a010_f006.png', '17_a010_f007.png', '17_a010_f008.png', '17_a010_f009.png', '17_a010_f010.png', '17_a010_f011.png', '17_a010_f012.png', '17_a010_f013.png'],
  VS: ['19_a006_f000.png', '19_a006_f001.png', '19_a006_f002.png', '19_a006_f003.png', '19_a006_f004.png', '19_a006_f005.png', '19_a006_f007.png', '19_a006_f009.png', '19_a006_f011.png', '19_a006_f013.png', '19_a006_f015.png', '19_a006_f017.png', '19_a006_f019.png', '19_a006_f021.png', '19_a006_f023.png', '19_a006_f025.png', '19_a006_f027.png', '19_a006_f029.png', '19_a006_f031.png', '19_a006_f033.png', '19_a006_f035.png', '19_a006_f037.png', '19_a006_f039.png', '19_a006_f041.png', '19_a006_f043.png'],
};

if (opt.list || opt.help) {
  console.log('Steps (in order):'); for (const s of steps) console.log('  ' + s.id.padEnd(14) + s.title + (s.done && s.done() ? '   [done]' : ''));
  if (opt.help) console.log('\nOptions: --kinst-zip --kinst2-zip --kinst-chd --kinst2-chd (or --roms-dir, --chd-dir) --chdman --python --dcs --only a,b --from id --skip a,b --force --jobs N --full-checks --list');
  process.exit(0);
}
const only = opt.only ? String(opt.only).split(',') : null, skip = opt.skip ? String(opt.skip).split(',') : [];
for (const s of steps) for (const d of s.after || []) if (!steps.some(x => x.id === d)) throw new Error(s.id + ': unknown step ' + d);

// A self-updating install (packages/packages.json, mode release: the installers ship it) keeps the game's code and
// data in .kipak packages, which the game reads through its server. The tools below read those files from disk (the
// engine for stage previews, js/data catalogs...), so before any step runs, every packaged file is written out as a
// plain copy: base packages first, then patches on top (deletion markers remove a copy). A copy that already matches
// is left alone, so after an update only the changed files are rewritten. The game never serves these copies (in
// release mode packages win over loose files) and the updater never manages them.
function unpackPackages() {
  let pj; try { pj = JSON.parse(fs.readFileSync(U('packages', 'packages.json'), 'utf8')); } catch { return; }
  if (!pj || pj.mode !== 'release' || !Array.isArray(pj.packages)) return;
  const K = require(U('tools', 'kipak', 'kipak.js')), crypto = require('crypto');
  const order = [...pj.packages.filter(x => x.role !== 'patch'), ...pj.packages.filter(x => x.role === 'patch').reverse()];
  const files = new Map(), open = [];
  try {
    for (const x of order) {
      const pkg = K.openPackage(U('packages', x.file)); open.push(pkg);
      for (const e of pkg.list('')) files.set(e.path.toLowerCase(), e.deleted ? null : { pkg, path: e.path });
    }
    let wrote = 0, removed = 0, same = 0;
    for (const [fold, f] of files) {
      if (!f) continue;
      const to = U(...f.path.split('/'));
      if (!to.startsWith(KU + path.sep)) throw new Error('package path outside the game folder: ' + f.path);
      const data = f.pkg.read(f.path);
      if (exists(to) && fs.statSync(to).size === data.length && crypto.createHash('sha256').update(fs.readFileSync(to)).digest('hex') === crypto.createHash('sha256').update(data).digest('hex')) { same++; continue; }
      mkdir(path.dirname(to)); const tmp = to + '.unpacking'; fs.writeFileSync(tmp, data); fs.renameSync(tmp, to); wrote++;
    }
    for (const [fold, f] of files) if (f === null) { const at = U(...fold.split('/')); if (exists(at)) { fs.rmSync(at); removed++; } }
    log('== packaged game files on disk for the build tools: ' + wrote + ' written, ' + same + ' already current' + (removed ? ', ' + removed + ' removed' : ''));
  } finally { for (const pkg of open) pkg.close(); }
}
(async () => {
  const t0 = Date.now(); let ran = 0, active = !opt.from;
  mkdir(ARC);
  unpackPackages();
  log('== build-data: ' + ARC + ' from ' + KU + ' (node ' + process.version + ', ' + os.platform() + ', ' + JOBS + ' jobs' + (opt['full-checks'] ? ', full checks' : '') + ')');
  // what to run: the selected steps whose outputs are missing; every other step counts as done
  const todo = new Set(), finished = new Set();
  for (const s of steps) {
    if (opt.from && s.id === opt.from) active = true;
    if (s.always) { await s.run(); finished.add(s.id); continue; }
    if (!active || (only && !only.includes(s.id)) || skip.includes(s.id)) { finished.add(s.id); continue; }
    if (!opt.force && s.done && s.done()) {
      // already built: skipped, but it counts as done only after the steps it reads are done (a later step relies on
      // those too, e.g. bundled board snapshots make 'attract' done before 'unpack' has written out/*.bin)
      log('-- ' + s.id + ': done, skipped');
      if ((s.after || []).every(d => finished.has(d))) finished.add(s.id); else todo.add(Object.assign(Object.create(s), { prebuilt: true }));
      continue;
    }
    todo.add(s);
  }
  const running = new Set(); let failed = null;
  const progress = () => log('.. progress: ' + finished.size + '/' + steps.length + ' done' + (running.size ? '; running: ' + [...running].join(', ') : ''));
  await new Promise(resolve => {
    const pump = () => {
      if (!failed) for (const s of [...todo]) {
        if (!(s.after || []).every(d => finished.has(d))) continue;
        if (s.prebuilt) { todo.delete(s); finished.add(s.id); progress(); continue; }
        todo.delete(s); running.add(s.id); log('== ' + s.id + ': ' + s.title); progress();
        const t = Date.now();
        current.run(s.id, async () => s.run()).then(() => {
          if (s.done && !s.done()) throw new Error('it finished but its outputs are missing');
          log('   ' + s.id + ' ok in ' + ((Date.now() - t) / 1000).toFixed(0) + 's'); ran++; finished.add(s.id);
        }).catch(e => {
          log('!! ' + s.id + ' failed: ' + e.message);
          if (!failed) { failed = s.id; if (running.size > 1) log('   waiting for the steps still running to finish: ' + [...running].filter(id => id !== s.id).join(', ')); }
        }).finally(() => { running.delete(s.id); progress(); pump(); });
      }
      if (!running.size) resolve();
    };
    pump();
  });
  if (failed) { log('   run the same command again to continue where it stopped'); process.exit(1); }
  if (todo.size) { log('!! steps left that cannot start: ' + [...todo].map(s => s.id).join(', ')); process.exit(1); }
  log('== all steps done (' + ran + ' run) in ' + ((Date.now() - t0) / 60000).toFixed(1) + ' min');
})().catch(e => { log('!! build failed: ' + (e && e.message || e)); process.exit(1); });
