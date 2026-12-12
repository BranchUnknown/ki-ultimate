'use strict';
// Builds converter inputs for a Killer Instinct (2013) character export: a GLB with the game's clip names, the move
// export JSON (move / frames / frame_data / events), and the character's Wwise bank with its WAVs already extracted.
//   node tools/import-ki2013-fighter.js "<export folder>" [--base orchid] [--out <folder>] [--bake <pack folder>]
// Writes fighter.json, animations.json, moves.json, audio-cues.json and audio/*.wav into --out
// (default: <export folder>/ultimate-import). --bake then runs the converter with those files.
const fs = require('node:fs'), path = require('node:path'), {spawnSync} = require('node:child_process');
const {readClips, validateAnimationMap} = require('./import-fighter-animations');
const {importMoves} = require('./import-fighter-moves');
const {importAudioCues} = require('./import-fighter-audio');
const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
const writeJSON = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');

// ---- Wwise bank: Play event name -> labelled media files -------------------------------------------------------
function fnv1(name) {
 let h = 2166136261;
 for (const c of Buffer.from(name.toLowerCase())) h = (Math.imul(h, 16777619) ^ c) >>> 0;
 return h;
}
function readBank(file) {
 const b = fs.readFileSync(file), sections = {};
 for (let p = 0; p + 8 <= b.length;) { const n = b.readUInt32LE(p + 4); sections[b.toString('latin1', p, p + 4)] = [p + 8, n]; p += 8 + n; }
 for (const s of ['DIDX', 'DATA', 'HIRC']) if (!sections[s]) throw Error('The bank has no ' + s + ' section: ' + file);
 // Every embedded WEM carries its source file name in a RIFF adtl/labl chunk; the extracted WAVs use the same name.
 const labels = new Map(), [didx, didxSize] = sections.DIDX, data = sections.DATA[0];
 for (let i = 0; i < didxSize / 12; i++) {
  const id = b.readUInt32LE(didx + i * 12), start = data + b.readUInt32LE(didx + i * 12 + 4), end = start + b.readUInt32LE(didx + i * 12 + 8);
  for (let q = start + 12; q + 8 <= end;) {
   const tag = b.toString('latin1', q, q + 4), size = b.readUInt32LE(q + 4);
   if (tag === 'LIST' && b.toString('latin1', q + 8, q + 16) === 'adtllabl') {
    // LIST size, 'adtl', 'labl', labl size, cue ID, then the zero-terminated name
    labels.set(id, b.toString('latin1', q + 24, q + 20 + b.readUInt32LE(q + 16)).replace(/\0.*$/s, ''));
   }
   q += 8 + size + (size & 1);
  }
 }
 const objects = new Map(), [hirc] = sections.HIRC;
 for (let i = 0, p = hirc + 4, count = b.readUInt32LE(hirc); i < count; i++) {
  const type = b[p], size = b.readUInt32LE(p + 1), body = b.subarray(p + 5, p + 5 + size);
  objects.set(body.readUInt32LE(0), {type, body});
  p += 5 + size;
 }
 // A node and its parent name each other: the parent lists the child, the child stores its parent ID.
 const mentions = body => { const s = new Set(); for (let i = 4; i + 4 <= body.length; i++) s.add(body.readUInt32LE(i)); return s; };
 for (const o of objects.values()) o.mentions = mentions(o.body);
 function media(id, seen = new Set()) {
  const o = objects.get(id);
  if (!o || seen.has(id) || o.type === 7) return [];   // 7: actor-mixer, always above the containers an event plays
  seen.add(id);
  if (o.type === 2) { const source = o.body.readUInt32LE(9); return labels.has(source) ? [labels.get(source)] : []; }
  if (![5, 6, 9].includes(o.type)) return [];
  return [...o.mentions].filter(c => objects.get(c)?.mentions.has(id)).flatMap(c => media(c, seen));
 }
 return function eventFiles(name) {
  const event = objects.get(fnv1(name));
  if (!event || event.type !== 4) return [];
  let p = 4, count = 0, shift = 0;
  for (;;) { const v = event.body[p++]; count |= (v & 127) << shift; shift += 7; if (!(v & 128)) break; }
  const files = [];
  for (let i = 0; i < count; i++) {
   const action = objects.get(event.body.readUInt32LE(p + i * 4));
   if (action?.type === 3 && action.body.readUInt16LE(4) === 0x0403) files.push(...media(action.body.readUInt32LE(6)));
  }
  return [...new Set(files)].sort();
 };
}

// ---- Export folder discovery ----------------------------------------------------------------------------------
function findExport(folder) {
 const list = (dir, test, depth = 6) => fs.readdirSync(dir, {withFileTypes: true}).flatMap(e => {
  const file = path.join(dir, e.name);
  return e.isDirectory() ? (depth ? list(file, test, depth - 1) : []) : test(e.name) ? [file] : [];
 });
 const top = fs.readdirSync(folder);
 const glb = top.filter(f => /\.glb$/i.test(f));
 if (glb.length !== 1) throw Error('Expected one GLB in ' + folder + ', found ' + glb.length + '.');
 const character = path.basename(glb[0], path.extname(glb[0]));
 const exportFile = top.find(f => f.toLowerCase() === character.toLowerCase() + '.json');
 if (!exportFile) throw Error('Expected the move export ' + character + '.json next to ' + glb[0] + '.');
 const portrait = top.find(f => /\.(png|jpe?g|webp)$/i.test(f) && f.toLowerCase() === character.toLowerCase() + path.extname(f).toLowerCase());
 const banks = list(folder, f => /^char_.*\.bnk$/i.test(f));
 if (banks.length !== 1) throw Error('Expected one Char_*.bnk sound bank below ' + folder + ', found ' + banks.length + '.');
 const wavDir = banks[0].replace(/\.bnk$/i, '_wav');
 if (!fs.existsSync(wavDir)) throw Error('Extract the bank to WAVs first. Expected the folder ' + wavDir);
 const name = character.charAt(0).toUpperCase() + character.slice(1);
 return {name, glb: path.join(folder, glb[0]), exportFile: path.join(folder, exportFile), portrait: portrait && path.join(folder, portrait), bank: banks[0], wavDir};
}

// ---- Conversion -----------------------------------------------------------------------------------------------
const firstNumber = value => { const n = Number(String(value ?? '').split(',')[0]); return Number.isFinite(n) && n > 0 ? n : NaN; };
const total = value => String(value ?? '').split(',').map(Number).filter(Number.isFinite).reduce((a, b) => a + b, 0);

function build(source, profile, out) {
 const clips = readClips(source.glb), clipByName = new Map(clips.map(c => [c.name, c]));
 const rows = readJSON(source.exportFile), rowByName = new Map(rows.map(r => [r.move.toLowerCase(), r]));
 const eventFiles = readBank(source.bank), log = [];
 const entries = [], moves = [], cues = [], copied = new Map(), missingEvents = new Set();
 fs.mkdirSync(path.join(out, 'audio'), {recursive: true});
 function clipFile(event) {
  const files = eventFiles(event).filter(f => fs.existsSync(path.join(source.wavDir, f + '.wav')));
  const pick = files.find(f => !/\.[LR]$/.test(f)) || files.find(f => /\.L$/.test(f)) || files[0];
  if (!pick) { missingEvents.add(event); return null; }
  if (!copied.has(pick)) {
   const target = 'audio/' + pick.replace(/[^A-Za-z0-9_-]+/g, '_') + '.wav';
   fs.copyFileSync(path.join(source.wavDir, pick + '.wav'), path.join(out, target));
   copied.set(pick, target);
  }
  return copied.get(pick);
 }
 for (const slot of profile.slots) {
  const clip = clipByName.get(slot.clip), count = profile.nativeFrames[slot.anim];
  if (!clip) { log.push('Skipped animation ' + slot.anim + ': the GLB has no clip ' + slot.clip); continue; }
  if (!count) throw Error('Profile is missing nativeFrames for animation ' + slot.anim);
  const key = 'main:' + slot.anim + ':0';
  const pose_times = Array.from({length: count}, (_, i) => count > 1 ? clip.duration * i / (count - 1) : 0);
  entries.push({key, action: slot.clip, pose_times, ...(slot.loop ? {loop: true} : {}), ...(slot.airborne ? {airborne: true} : {})});
  for (const name of slot.sources || []) {
   const row = rowByName.get(name.replace('{C}', source.name).toLowerCase());
   if (!row) { log.push('No export row ' + name.replace('{C}', source.name) + ' for animation ' + slot.anim); continue; }
   // Export trigger frames are 60 Hz frames of the source move; the clip is stretched across the native frames.
   for (const e of row.events.filter(e => e.class === 'PlaySoundProps')) {
    const file = clipFile(e.props['Cue Name']);
    if (!file) continue;
    const t = Number.isInteger(e.props['Trigger Frame']) ? e.props['Trigger Frame'] : 1;
    const frame = Math.min(count, Math.max(1, 1 + Math.round((t - 1) / Math.max(1, row.frames - 1) * (count - 1))));
    for (const move of slot.moves || []) cues.push({move, event: 'frame', animation: key, frame, clip: file});
   }
   if (slot.move) {
    const f = row.frame_data || {}, impact = firstNumber(f['Impact Frame']), active = firstNumber(f['Active Frames']);
    const recovery = firstNumber(f.Recovery), damage = Math.min(120, total(f.Damage));
    if ([impact, active, recovery].every(Number.isFinite) && damage > 0) {
     moves.push({id: slot.move.name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), name: slot.move.name, animation: key,
      input: slot.move.input, role: 'normal', startup: impact - 1, active: [[impact, impact + active - 1]], recovery, damage});
    } else log.push('No usable frame data for ' + row.move);
   }
  }
 }
 const seen = new Set(), uniqueCues = cues.filter(c => { const k = JSON.stringify(c); return !seen.has(k) && seen.add(k); });
 const map = validateAnimationMap({entries}, clips);
 const config = {fighter: {id: 'ultimate_' + source.name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), name: source.name,
  gameplayId: profile.gameplayId, ...(profile.commandsBase ? {commands: {base: profile.commandsBase}} : {})}};
 writeJSON(path.join(out, 'fighter.json'), config);
 writeJSON(path.join(out, 'animations.json'), map);
 if (moves.length) writeJSON(path.join(out, 'moves.json'), importMoves({version: 1, moves}, map));
 writeJSON(path.join(out, 'audio-cues.json'), {version: 1, cues: uniqueCues});
 importAudioCues(path.join(out, 'audio-cues.json'), map);   // same validation the converter runs
 if (missingEvents.size) log.push('Sound events with no WAV in ' + path.basename(source.bank) + ' (shared banks): ' + [...missingEvents].sort().join(', '));
 return {config, entries: entries.length, moves: moves.length, cues: uniqueCues.length, clips: copied.size, log};
}

if (require.main === module) {
 try {
  const args = process.argv.slice(2), options = {}, positional = [];
  for (let i = 0; i < args.length; i++) {
   if (['--base', '--out', '--bake'].includes(args[i])) { if (!args[i + 1]) throw Error(args[i] + ' needs a value.'); options[args[i]] = args[++i]; }
   else positional.push(args[i]);
  }
  const option = name => options[name] || null, folder = positional[0];
  if (!folder) throw Error('Usage: node tools/import-ki2013-fighter.js "<export folder>" [--base orchid] [--out <folder>] [--bake <pack folder>]');
  const base = option('--base') || 'orchid', profileFile = path.join(__dirname, 'ki2013', base + '.json');
  if (!fs.existsSync(profileFile)) throw Error('No KI2 base profile ' + profileFile);
  const source = findExport(path.resolve(folder)), out = path.resolve(option('--out') || path.join(folder, 'ultimate-import'));
  if (fs.existsSync(out)) {
   // Only replace a folder this tool wrote before.
   const own = new Set(['fighter.json', 'animations.json', 'moves.json', 'audio-cues.json', 'audio']);
   if (!fs.readdirSync(out).every(f => own.has(f))) throw Error('The output folder has other files; choose an empty or new --out folder: ' + out);
   fs.rmSync(out, {recursive: true});
  }
  fs.mkdirSync(out, {recursive: true});
  const result = build(source, readJSON(profileFile), out);
  for (const line of result.log) console.log('Note: ' + line);
  console.log(`${source.name}: ${result.entries} animations, ${result.moves} moves, ${result.cues} sound cues (${result.clips} WAVs). Output: ${out}`);
  const pack = option('--bake');
  if (pack) {
   if (!source.portrait) throw Error('Add a portrait named ' + source.name + '.png next to the GLB to bake.');
   const bake = [path.join(__dirname, 'bake-santa-jago-sprites.js'), '--custom', path.join(out, 'fighter.json'), source.glb,
    path.join(out, 'animations.json'), source.portrait, pack, ...(result.moves ? [path.join(out, 'moves.json')] : []),
    '--audio-cues', path.join(out, 'audio-cues.json')];
   const run = spawnSync(process.execPath, bake, {stdio: 'inherit'});
   if (run.status !== 0) throw Error('The bake failed.');
  }
 } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {build, findExport, readBank};
