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
const {readBank, hashOf, playedBy, decodeWem, writeWav, toStereo, combine} = require('./ki2013/wwise-audio');
const {impactEvents} = require('./ki2013/impact-sounds');
const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
const writeJSON = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');

const soundEvents = rows => rows.flatMap(row => row.events || []).filter(e => e.class === 'PlaySoundProps' && typeof e.props['Cue Name'] === 'string');

const named = character => ({name: character.charAt(0).toUpperCase() + character.slice(1)});

// The KI 2013 PAK tools' own output folder, which tools/ki2013/game writes too: gltf/<fighter>.glb, movedata/<fighter>.json,
// gameinfo/scriptdata, and in audio the game's sound banks (wwise/generatedsoundbanks/windows2022/*.bnk), the sounds they
// hold only the beginning of (streamed/<number>.wem) and, from the PAK tools, extracted WAVs (wwise_wav/<bank>).
// Returns the same source as findExport, or null when the model is not in such a folder.
function findPakExport(model) {
 const root = path.resolve(path.dirname(model), '..'), character = path.basename(model, path.extname(model));
 const exportFile = path.join(root, 'movedata', character + '.json'), gameinfo = path.join(root, 'gameinfo', 'scriptdata');
 if (path.basename(path.dirname(model)).toLowerCase() !== 'gltf' || !fs.existsSync(exportFile)) return null;
 // Every bank that holds one of this fighter's sound events: his own, those he borrows from other fighters (a costume or an
 // alter ego has few of its own) and the shared ones. Names are compared as the game does it, without regard to case.
 const banks = path.join(root, 'audio', 'wwise', 'generatedsoundbanks', 'windows2022'), wanted = [...soundEvents(readJSON(exportFile)).map(e => e.props['Cue Name']), ...impactEvents(gameinfo, character)], events = new Set(wanted.map(event => hashOf(event.trim())));
 const sounds = (fs.existsSync(banks) ? fs.readdirSync(banks) : []).filter(file => /^(char_|global).*\.bnk$/i.test(file)).map(file => {
  const bank = path.join(banks, file), {objects} = readBank(bank);
  return {bank, wavDir: path.join(root, 'audio', 'wwise_wav', path.basename(file, path.extname(file))), count: [...events].filter(event => objects.get(event)?.kind === 'event').length};
 }).filter(({count}) => count).sort((a, b) => b.count - a.count).map(({bank, wavDir}) => ({bank, wavDir}));
 return {...named(character), glb: model, exportFile, gameinfo: fs.existsSync(gameinfo) ? gameinfo : undefined, sounds, streamed: path.join(root, 'audio', 'streamed'), eventList: path.join(root, 'wwise_events.csv')};
}

// ---- Export folder discovery ----------------------------------------------------------------------------------
function findExport(folder, {model, optionalAudio = false} = {}) {
 const list = (dir, test, depth = 6) => fs.readdirSync(dir, {withFileTypes: true}).flatMap(e => {
  const file = path.join(dir, e.name);
  return e.isDirectory() ? (depth ? list(file, test, depth - 1) : []) : test(e.name) ? [file] : [];
 });
 const top = fs.readdirSync(folder);
 const glb = model ? [path.basename(model)] : top.filter(f => /\.glb$/i.test(f));
 if (glb.length !== 1) throw Error('Expected one GLB in ' + folder + ', found ' + glb.length + '.');
 const character = path.basename(glb[0], path.extname(glb[0]));
 const exportFile = top.find(f => f.toLowerCase() === character.toLowerCase() + '.json');
 if (!exportFile) throw Error('Expected the move export ' + character + '.json next to ' + glb[0] + '.');
 const portrait = top.find(f => /\.(png|jpe?g|webp)$/i.test(f) && f.toLowerCase() === character.toLowerCase() + path.extname(f).toLowerCase());
 const allBanks = list(folder, f => /^char_.*\.bnk$/i.test(f));
 const namedBanks = allBanks.filter(file => path.basename(file).toLowerCase() === 'char_' + character.toLowerCase() + '.bnk');
 const banks = namedBanks.length ? namedBanks : allBanks;
 if (optionalAudio && banks.length > 1) return {...named(character), glb: path.join(folder, glb[0]), exportFile: path.join(folder, exportFile), portrait: portrait && path.join(folder, portrait),
  sounds: banks.map(bank => ({bank, wavDir: bank.replace(/\.bnk$/i, '_wav')}))};
 if (banks.length > 1 || (!optionalAudio && !banks.length)) throw Error('Expected one Char_*.bnk sound bank below ' + folder + ', found ' + banks.length + '.');
 const wavDir = banks[0]?.replace(/\.bnk$/i, '_wav');
 if (!optionalAudio && !fs.existsSync(wavDir)) throw Error('Extract the bank to WAVs first. Expected the folder ' + wavDir);
 return {...named(character), glb: path.join(folder, glb[0]), exportFile: path.join(folder, exportFile), portrait: portrait && path.join(folder, portrait), bank: banks[0], wavDir};
}

// The sounds of a fighter's events, as WAVs in "output" (close removes them). source: {sounds: [{bank, wavDir}]} or one
// {bank, wavDir}. A clip comes from the WAVs in wavDir when it is there, else out of the bank (tools/ki2013/wwise-audio.js),
// and only a format that this cannot read needs vgmstream. The init bank beside the banks has the volumes of the mix.
//   eventSounds(event) -> [{delay, takes: [{clip, weight, level}]}]: one item for each thing heard together, "delay" frames (60 a
//    second) after the event; one of its takes plays, by weight; level in dB; file(clip) is the finished WAV: 16 bits, 1 or
//    2 channels, at the game's pitch, without what is too quiet to hear at its end. [] = nothing to hear, and silence(event) says why.
//    most: no more takes of a thing than this, the likeliest. modes: the names of states the fighter is in, for sounds that depend on one ("Instinct").
//   eventFiles(event), eventLevels(event): the names of its single clips as they are in the bank, and {name: dB}.
function bankAudio(source, output, {modes = []} = {}) {
 const problems = [], listed = source.sounds || (source.bank ? [source] : []);
 const open = file => { try { return readBank(file); } catch (error) { problems.push('Sound bank ' + path.basename(file) + ': ' + error.message); return null; } };
 const banks = listed.flatMap(({bank, wavDir}) => { const read = open(bank); return read ? [{...read, wavDir}] : []; });
 const init = listed.length ? path.join(path.dirname(listed[0].bank), 'init.bnk') : '', buses = fs.existsSync(init) ? open(init)?.objects : undefined;
 const known = new Map(), made = new Map(), lost = new Map(), decoder = process.env.KI_VGMSTREAM || 'vgmstream-cli';
 let decoderMissing = false, failures = 0, count = 0;

 // {bank, layers}: the first bank that plays something for the event, else the first that has it, else undefined
 function look(event, states = modes) {
  const found = typeof event === 'string' ? banks.map(bank => ({bank, layers: playedBy(bank, event, {modes: states, buses})})).filter(({layers}) => layers) : [];
  return found.find(({layers}) => layers.length) || found[0];
 }
 // A clip's own name, or its number. Two clips of one name are told apart.
 function nameOf(bank, clip) {
  const label = bank.head(clip)?.label, name = !label ? '#' + clip : known.has(label) && known.get(label).clip !== clip ? '#' + clip + ' ' + label : label;
  known.set(name, {bank, clip});
  return name;
 }
 function vgmstream(bytes) {
  if (decoderMissing) return null;
  const wem = path.join(output, '.decode.wem'), wav = path.join(output, '.decode.wav');
  try {
   fs.writeFileSync(wem, bytes);
   const run = spawnSync(decoder, ['-o', wav, wem], {stdio: 'ignore', windowsHide: true});
   decoderMissing = run.error?.code === 'ENOENT';
   if (run.status === 0 && fs.existsSync(wav)) return decodeWem(fs.readFileSync(wav));
  } catch { /* no WAV that can be used */ } finally { for (const file of [wem, wav]) fs.rmSync(file, {force: true}); }
  if (!decoderMissing) failures++;
  return null;
 }
 // One clip's samples, or null (then "lost" says why)
 function decode(bank, clip) {
  const head = bank.head(clip), streamed = path.join(source.streamed || '', clip + '.wem');
  for (const file of head?.label && bank.wavDir ? [head.label + ' [' + clip + '].wav', head.label + '.wav'].map(name => path.join(bank.wavDir, name)) : []) {
   // (a WAV of another length belongs to another clip of the same name)
   try { const wav = decodeWem(fs.readFileSync(file)); if (wav.channels === head.channels && Math.abs(wav.data.length / wav.channels / wav.rate - head.samples / head.rate) < 0.1) return {...wav, mask: head.mask}; } catch { /* no such WAV */ }
  }
  const bytes = head?.whole ? bank.clip(clip) : source.streamed && fs.existsSync(streamed) ? fs.readFileSync(streamed) : null;
  if (!bytes) { lost.set(clip, 'its sound file is not in the export'); return null; }
  try { return decodeWem(bytes); } catch (error) {
   const sound = vgmstream(bytes);
   if (!sound) lost.set(clip, 'it needs vgmstream (' + error.message + ')');
   return sound;
  }
 }
 // The finished WAV of a take: {file, quieter}, or null when nothing of it can be heard
 function make(bank, parts, level) {
  const sounds = parts.flatMap(part => {
   const sound = decode(bank, part.clip), heard = sound && toStereo(sound);
   if (sound && !heard) lost.set(part.clip, 'only a subwoofer plays it');
   return heard ? [{...part, sound: heard, level: part.level - level}] : [];
  });
  if (parts.length && !sounds.length) return null;
  const sound = sounds.length ? combine(sounds) : {rate: 48000, channels: 1, data: new Int16Array(64), quieter: 0}, file = path.join(output, '.sound-' + ++count + '.wav');
  fs.writeFileSync(file, writeWav(trimmed(sound)));
  return {file, quieter: sound.quieter};
 }
 // A clip often ends in long near-silence: what stays 60 dB below its loudest moment is left out.
 function trimmed(sound) {
  const {data, channels} = sound;
  let loudest = 0, end = data.length;
  for (const value of data) loudest = Math.max(loudest, Math.abs(value));
  while (end > 0 && Math.abs(data[end - 1]) * 1000 <= loudest) end--;
  end = Math.max(64, Math.ceil(end / channels)) * channels;
  return end < data.length ? {...sound, data: data.subarray(0, end)} : sound;
 }
 // its key says what is in it: the clips' names, with pitch (cents), start (ms), level (dB) and side where they have one
 function clipOf(bank, parts) {
  const level = Math.max(...parts.map(part => part.level)), round = v => Math.round(v * 10) / 10;
  const key = parts.map(({clip, pitch, start, level: own, pan}) => nameOf(bank, clip) + (round(pitch) ? ' pitch ' + round(pitch) : '') + (start >= 0.0005 ? ' after ' + Math.round(start * 1000) : '') +
   (round(own - level) ? ' at ' + round(own - level) : '') + (parts.length > 1 && pan ? pan < 0 ? ' left' : ' right' : '')).join(' + ') || 'silence';
  if (!made.has(key)) made.set(key, make(bank, parts, level));
  return made.get(key) && {clip: key, level: parts.length ? round(level + made.get(key).quieter) : 0};
 }
 // (silence, where it is one of the takes, stays as likely as it was)
 function likeliest(takes, most) {
  const sum = list => list.reduce((n, {weight}) => n + weight, 0), heard = takes.filter(({parts}) => parts.length);
  if (heard.length <= most) return takes;
  const kept = heard.toSorted((a, b) => b.weight - a.weight).slice(0, most), more = sum(heard) / sum(kept);
  return [...kept.map(take => ({...take, weight: take.weight * more})), ...takes.filter(({parts}) => !parts.length)];
 }
 function eventSounds(event, {modes: states, most = Infinity} = {}) {
  const {bank, layers = []} = look(event, states) || {};
  return layers.map(({delay, takes}) => ({delay: Math.round(delay * 60), takes: likeliest(takes, most).flatMap(({weight, parts}) => { const clip = clipOf(bank, parts); return clip ? [{...clip, weight}] : []; })}))
   .filter(({takes}) => takes.some(({clip}) => clip !== 'silence'));
 }
 function silence(event) {
  if (eventSounds(event).length) return '';
  const found = look(event), parts = (found?.layers || []).flatMap(({takes}) => takes.flatMap(take => take.parts));
  if (parts.length) return lost.get(parts[0].clip) || 'it cannot be read';
  if (found) return 'it only changes the mix';
  if (/%/.test(event)) return 'an announcer line';
  const wanted = String(event).trim().toLowerCase(), line = source.eventList && fs.existsSync(source.eventList) && fs.readFileSync(source.eventList, 'utf8').split(/\r?\n/).find(text => text.split(',')[1]?.toLowerCase() === wanted);
  return line ? 'its bank ' + line.split(',')[2] + ' is not in the export' : 'the banks have no such event';
 }
 const single = event => { const {bank, layers = []} = look(event) || {}; return layers.flatMap(({takes}) => takes.flatMap(({parts}) => parts.map(part => ({name: nameOf(bank, part.clip), level: part.level})))); };
 const eventFiles = event => [...new Set(single(event).map(({name}) => name))].sort();
 const eventLevels = event => { const levels = new Map(); for (const {name, level} of single(event)) levels.set(name, Math.max(Math.round(Math.max(-60, Math.min(24, level)) * 10) / 10, levels.get(name) ?? -Infinity)); return levels; };
 function file(clip) {
  if (!made.has(clip) && known.has(clip)) made.set(clip, make(known.get(clip).bank, [{clip: known.get(clip).clip, level: 0}], 0));
  return made.get(clip)?.file || null;
 }
 function close(log) {
  for (const sound of made.values()) if (sound) fs.rmSync(sound.file, {force: true});
  log.push(...problems);
  if (decoderMissing) log.push('Some sounds are in a format the importer cannot read. Install vgmstream-cli or set KI_VGMSTREAM to have them too.');
  if (failures) log.push('vgmstream could not read ' + failures + ' sounds.');
 }
 return {eventSounds, silence, eventFiles, eventLevels, file, close};
}

// The announcer calls every fighter's name on the character select (events Play_ANN_Char_<name>_CS_01, _02): in the Shell
// bank, which the PAK tools leave inside GLOBAL.pak. "root" is an export folder. Writes a WAV into "output" or returns null.
async function announcerCall(root, names, output) {
 const {extractPak} = require('./ki2013/extract-pak');
 let bank = path.join(root, 'audio', 'wwise', 'generatedsoundbanks', 'windows2022', 'Shell.bnk'), unpacked;
 if (!fs.existsSync(bank)) {
  const pak = [path.join(root, '..', 'Killer Instinct', 'Content', 'PAK', 'DX11', 'GLOBAL.pak'), path.join(root, 'GLOBAL.pak')].find(file => fs.existsSync(file));
  if (!pak) return null;
  unpacked = path.join(output, '.shell');
  await extractPak(pak, unpacked, entry => /(^|\/)Shell\.(bnk|type21)$/i.test(entry.filename));
  bank = fs.readdirSync(unpacked, {recursive: true}).map(file => path.join(unpacked, String(file))).find(file => /Shell\.(bnk|type21)$/i.test(file));
 }
 try {
  if (!bank) return null;
  const sounds = bankAudio({bank}, output);
  try {
   for (const name of names) for (const take of ['01', '02']) {
    const call = sounds.eventSounds('Play_ANN_Char_' + name + '_CS_' + take)[0]?.takes[0], file = call && sounds.file(call.clip);
    if (!file) continue;
    const target = path.join(output, 'name-call.wav');
    fs.copyFileSync(file, target);
    return target;
   }
  } finally { sounds.close([]); }
  return null;
 } finally { if (unpacked) fs.rmSync(unpacked, {recursive: true, force: true}); }
}

// ---- Conversion -----------------------------------------------------------------------------------------------
const firstNumber = value => { const n = Number(String(value ?? '').split(',')[0]); return Number.isFinite(n) && n > 0 ? n : NaN; };
const total = value => String(value ?? '').split(',').map(Number).filter(Number.isFinite).reduce((a, b) => a + b, 0);

function build(source, profile, out) {
 const clips = readClips(source.glb), clipByName = new Map(clips.map(c => [c.name, c]));
 const rows = readJSON(source.exportFile), rowByName = new Map(rows.map(r => [r.move.toLowerCase(), r]));
 const bank = bankAudio(source, out), log = [];
 const entries = [], moves = [], cues = [], copied = new Map(), missingEvents = new Map();
 fs.mkdirSync(path.join(out, 'audio'), {recursive: true});
 function copyClip(clip) {
  if (!copied.has(clip)) {
   const target = 'audio/sample-' + (copied.size + 1) + '.wav';
   fs.copyFileSync(bank.file(clip), path.join(out, target));
   copied.set(clip, target);
  }
  return copied.get(clip);
 }
 // One cue for each thing the event plays at once. The takes of one share a pick; "last" is the animation's last frame.
 function soundCues(event, frame, last) {
  const layers = bank.eventSounds(event);
  if (!layers.length) missingEvents.set(event.trim(), bank.silence(event));
  return layers.flatMap(({delay, takes}, i) => takes.map(({clip, weight}) => ({frame: Math.min(last, 255, frame + delay), clip: copyClip(clip),
   ...(takes.length > 1 ? {pick: [event.trim(), frame, i].join(':'), ...(takes.some(take => take.weight !== weight) ? {weight} : {})} : {})})));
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
   for (const e of soundEvents([row])) {
    const t = Number.isInteger(e.props['Trigger Frame']) ? e.props['Trigger Frame'] : 1;
    const frame = Math.min(count, Math.max(1, 1 + Math.round((t - 1) / Math.max(1, row.frames - 1) * (count - 1))));
    for (const cue of soundCues(e.props['Cue Name'], frame, count)) for (const move of slot.moves || []) cues.push({move, event: 'frame', animation: key, ...cue});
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
 if (uniqueCues.length) {
  writeJSON(path.join(out, 'audio-cues.json'), {version: 1, cues: uniqueCues});
  importAudioCues(path.join(out, 'audio-cues.json'), map);
 }
 if (missingEvents.size) log.push('Sound events that stay silent: ' + [...missingEvents].sort().map(([event, why]) => event + ' (' + why + ')').join(', '));
 bank.close(log);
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
    ...(result.cues ? ['--audio-cues', path.join(out, 'audio-cues.json')] : [])];
   const run = spawnSync(process.execPath, bake, {stdio: 'inherit'});
   if (run.status !== 0) throw Error('The bake failed.');
  }
 } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {announcerCall, build, findExport, findPakExport, readBank, bankAudio};
