'use strict';
// Builds a standalone fighter (no KI2 base) from a Killer Instinct (2013) character export: the GLB with the game's
// clip names, the move export JSON (move / frames / frame_data / events), the Wwise bank with its WAVs extracted
// and the gameinfo/scriptdata damage tables. A profile in tools/ki2013/<character>-standalone.json lists the moves,
// their inputs and the export rows they come from.
//   node tools/import-ki2013-standalone.js "<export folder>" [--profile <file>] [--out <folder>] [--bake <pack folder>]
// Writes fighter.json, animations.json, moves.json, audio-cues.json and audio/*.wav into --out (default:
// <export folder>/ultimate-standalone). Hitboxes are written as bone attachments; --bake measures them (and the
// moves' root motion) on the posed model and writes the playable pack.
const fs = require('node:fs'), path = require('node:path'), {spawnSync} = require('node:child_process');
const {readBrokenEnds, readClips, readRootMotion, repairShiftedClips, validateAnimationMap} = require('./import-fighter-animations');
const {importAudioCues} = require('./import-fighter-audio');
const {findExport, bankAudio} = require('./import-ki2013-fighter');
const {painOf, SHARED, STRENGTHS, strikesAlone, readImpacts, kindOf} = require('./ki2013/impact-sounds');
const {writeFlac} = require('./ki2013/flac');
const {decodeWem} = require('./ki2013/wwise-audio');
const {pace} = require('./ki2013/pacing');
const {startOf, lungeWay, skeleton} = require('./ki2013/reach');
const {FLASH, SHADOW_START} = require('./ki2013/phases');
const {BODY, NORMAL, farOf} = require('./ki2013/travel');
const {checkMoves} = require('./ki2013/game-rules');
const {readDamage, laterLine, readComboStun, readShadowMeter, shadowMeterFile} = require('./ki2013/tables'), {borrowForms} = require('./ki2013/forms'), {spans, asMany, windowsByHit} = require('./ki2013/hits'), {toldOf, lasting, sentOut} = require('./ki2013/rows');
const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^Ã¯Â»Â¿/, ''));
const writeJSON = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
const POSES = ['walk', 'back', 'crouch', 'jump', 'jumpForward', 'jumpBack', 'hit', 'block', 'crouchHit', 'crouchBlock',
 'jumpStart', 'jumpForwardStart', 'jumpBackStart', 'land', 'landForward', 'landBack'];
const STANCES = ['any', 'stand', 'crouch', 'air'];
// PP / KK: any two punches / kicks together (KI 2013 shadow moves).
// PPP / KKK: all three (finishers). QPQK / MPMK / FPFK: both buttons of one strength (throw, counter, Instinct).
const BUTTONS = new Set(['QP', 'MP', 'FP', 'QK', 'MK', 'FK', 'PP', 'KK', 'PPP', 'KKK', 'QPQK', 'MPMK', 'FPFK']), DIRECTIONS = new Set(['U', 'UF', 'F', 'DF', 'D', 'DB', 'B', 'UB']);

// Export hitboxes: "Attack Active" boxes hit (and "Timeline Projectile Active" ones, a wave or a beam the clip itself carries), unflagged
// "Vulnerable" boxes are hurt boxes. Offsets and sizes are metres in character space (X forward, Y up) from the attached bone; frames are
// 60 Hz ticks of the row. The row counts its trigger frames from 0 (its own "Impact Frame" is the trigger frame + 1), ours start at 1; the
// end frame is the first without. onOpponent: the hits the game puts on the opponent instead ("Relative To Opponent").
// A few boxes between two bones have a width no box can have (-2^31): those go from the one bone to the other and no farther.
const NO_SIZE = 1000, sized = value => Math.abs(value ?? 1) < NO_SIZE ? value ?? 1 : 0, unsized = row => (row?.events || []).some(({class: kind, props: p}) => kind === 'HitboxProps' && /^(Attack|Timeline Projectile) Active/.test(p.Flags || '') && [p['Size X'], p['Size Y']].some(value => Math.abs(value ?? 1) >= NO_SIZE));
function hitboxes(row, onOpponent = false) {
 const boxes = [];
 for (const {class: kind, props: p} of (row.events || [])) {
  if (kind !== 'HitboxProps' || p['Add Hitbox to Opponent'] || !!p['Relative To Opponent'] !== onOpponent || !onOpponent && /opponent/i.test(p.Name || '')) continue;
  const flags = p.Flags || '', type = /^(Attack|Timeline Projectile) Active/.test(flags) ? 'hit' : !onOpponent && (!flags || flags === 'Vulnerable To Attack') ? 'hurt' : null;
  if (!type || !p['Bone Attachment 1']) continue;
  const from = Number.isInteger(p['Trigger Frame']) && p['Trigger Frame'] > 0 ? p['Trigger Frame'] + (p['Trigger Frame'] < (p['End Frame'] > 0 ? p['End Frame'] : Infinity)) : 1;
  const to = Number.isInteger(p['End Frame']) && p['End Frame'] > 0 ? p['End Frame'] : Infinity;
  // ("Hit Name": the table's own row for this one blow, where it is not the move's)
  boxes.push({...(p.Name ? {name: p.Name} : {}), ...(type === 'hit' && /_/.test(p['Hit Name'] || '') ? {blow: String(p['Hit Name']).trim().toLowerCase()} : {}), kind: type, bone: p['Bone Attachment 1'], offset: [p['Bone 1 Offset X'] ?? 0, p['Bone 1 Offset Y'] ?? 0],
   // A second point spans the box between two bones, or two offsets on the same bone.
   ...(p['Bone Attachment 2'] || p['Bone 2 Offset X'] != null || p['Bone 2 Offset Y'] != null
    ? {bone2: p['Bone Attachment 2'] || p['Bone Attachment 1'], offset2: [p['Bone 2 Offset X'] ?? 0, p['Bone 2 Offset Y'] ?? 0]} : {}),
   size: [sized(p['Size X']), sized(p['Size Y'])], ...(onOpponent && p['Clamp Y To Ground Plane'] ? {ground: true} : {}), from, to});
 }
 return boxes;
}
// Those hits as one box in pixels from the opponent's feet, [x, y, width, height]. Bones: how high they are on somebody standing, in metres.
const HEIGHTS = {S_XForm: 0, bind_left_ankle: .1, bind_right_ankle: .1, bind_left_knee: .5, bind_right_knee: .5, bind_left_wrist: 1, bind_right_wrist: 1, bind_hips: 1, bind_spine: 1.25, bind_head: 1.65};
function trackedBox(boxes, scale) {
 const sides = boxes.map(({bone, offset: [x, y], size: [w, h]}) => { const up = (HEIGHTS[bone] ?? 1) + y; return [x - Math.abs(w) / 2, up - Math.abs(h) / 2, x + Math.abs(w) / 2, up + Math.abs(h) / 2]; });
 const [left, low, right, high] = [0, 1, 2, 3].map(i => Math[i < 2 ? 'min' : 'max'](...sides.map(side => side[i])));
 return {box: [left, -high, right - left, high - low].map(value => Math.round(value * scale)), ground: boxes.every(box => box.ground)};
}

// Bone names in a GLB. Some boxes hang on the game's attachment points, which an exported model may not have: those use
// the bone the point sits on.
const ATTACHMENTS = {root: 'S_XForm', leftelbow: 'bind_left_elbow', rightelbow: 'bind_right_elbow', leftshin: 'bind_left_knee', rightshin: 'bind_right_knee',
 leftfoot: 'bind_left_ankle', rightfoot: 'bind_right_ankle', mouth: 'bind_head'};
function readBones(glb) {
 const file = fs.openSync(glb, 'r');
 try {
  const head = Buffer.alloc(20);
  fs.readSync(file, head, 0, 20, 0);
  const json = Buffer.alloc(head.readUInt32LE(12));
  fs.readSync(file, json, 0, json.length, 20);
  return new Set((JSON.parse(json.toString('utf8')).nodes || []).map(node => node.name));
 } finally { fs.closeSync(file); }
}
function findBone(bones, name) {
 if (!name || bones.has(name)) return name;
 const bone = ATTACHMENTS[/^attachmentPoint_(\w+)$/i.exec(name)?.[1].toLowerCase()];
 return bones.has(bone) ? bone : null;
}
// The bone nearest to one the model lacks: a weapon is in the right hand, a tail starts at the hips.
const NEAREST = [[/sword|weapon|blade|staff/i, 'bind_right_wrist'], [/tail/i, 'bind_hips'], [/jaw|neck/i, 'bind_head']];
const standIn = (bones, name) => { const bone = NEAREST.find(([part]) => part.test(name))?.[1]; return bones.has(bone) ? bone : null; };

// A move kept to a mode that no move leads into (one the export has no clip for, say) can never be used: it is left out, and a move that is
// only kept out of such a mode is always there.
function reachable(moves, profile, log) {
 for (let gone = true; gone;) {
  const known = new Set(['instinct', profile.modes?.start, ...moves.map(move => move.setMode)]), knows = name => known.has(name.replace(/^!/, ''));
  gone = false;
  for (let i = moves.length - 1; i >= 0; i--) {
   const move = moves[i], names = move.mode?.filter(name => name[0] !== '!') || [];
   if (names.length && !names.some(knows) && !move.followUp) {
    if (!moves.some((other, n) => n < i && other.name === move.name)) log.push('Skipped ' + move.name + ': nothing leads into its mode (' + names.join(', ') + ').');
    moves.splice(i, 1);
    gone = true;
   }
  }
  if (gone) continue;
  for (const move of moves) if (move.mode?.some(name => !knows(name))) {
   move.mode = move.mode.filter(knows);
   if (!move.mode.length) delete move.mode;
  }
 }
}

// The game's own loader refuses the whole fighter for one wrong move (a throw whose clip is over before it lets go, say). Such a move is left
// out here, before the minutes of drawing, and so is what leads into it: [{name, reason}].
function leaveOut(pack, entries) {
 const dropped = [];
 for (;;) {
  try { checkMoves(pack, entries); return dropped; }
  catch (error) {
   const rest = pack.moves.filter(move => move.name !== error.move);
   if (!error.move || rest.length === pack.moves.length || !rest.length) throw error;
   pack.moves = rest;
   dropped.push({name: error.move, reason: error.message.replace(/^.*?: /, '')});
  }
 }
}

function build(source, profile, out) {
 const bones = readBones(source.glb), missingBones = new Set();
 // (a few of the game's boxes have a negative size)
 const attached = row => {
  const placed = (box, bone, bone2) => ({...box, bone, bone2: bone2 || undefined, offset2: bone2 ? box.offset2 : undefined, size: box.size.map(v => Math.abs(v) || 0.05)});
  const boxes = hitboxes(row).map(box => {
   const bone = findBone(bones, box.bone), bone2 = findBone(bones, box.bone2);
   for (const [name, found] of [[box.bone, bone], [box.bone2, bone2]]) if (name && !found) missingBones.add(name);
   // between two bones of which the model lacks one: on the one it has
   return bone && (!box.bone2 || bone2) ? placed(box, bone, bone2) : bone ? placed(box, bone) : bone2 ? placed({...box, offset: box.offset2}, bone2) : null;
  }), found = boxes.filter(Boolean);
  if (found.some(box => box.kind === 'hit')) return found;
  // every blow of the row is on parts he does not have: where such a part would sit
  return [...found, ...hitboxes(row).filter((box, i) => box.kind === 'hit' && !boxes[i]).flatMap(box => { const bone = standIn(bones, box.bone); return bone ? [placed(box, bone)] : []; })];
 };
 // path: the clip's own way across the stage, in pixels (64 a metre): [ahead since the last frame, height]
 const slid = new Set(), paths = new Map(), wayOf = name => { if (!paths.has(name)) paths.set(name, readRootMotion(source.glb, new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$')).get(name)); return paths.get(name); };
 // where a long clip starts for a row whose blow would come before the limb is out (tools/ki2013/reach.js)
 let joints;
 const lateStart = (row, clipName, frames, length) => {
  const blow = attached(row).filter(box => box.kind === 'hit').sort((a, b) => a.from - b.from)[0];
  if (!blow || [blow.bone, blow.bone2].every(bone => !bone || bone === 'S_XForm')) return 0;
  joints ||= skeleton(source.glb);
  const reach = (bone, offset, frame) => bone ? (joints.at(clipName, frame, bone)?.[2] ?? 0) - (joints.at(clipName, frame, 'S_XForm')?.[2] ?? 0) + (offset?.[0] || 0) + blow.size[0] / 2 : -Infinity;
  return startOf({length, frames, first:blow.from, last:blow.to, front:frame => Math.max(reach(blow.bone, blow.offset, frame), reach(blow.bone2, blow.offset2, frame))});
 };
 // whether a blow of the row would come where somebody stands (metres), if the clip started at that frame
 const meets = (row, clipName, start) => {
  joints ||= skeleton(source.glb);
  return attached(row).some(box => box.kind === 'hit' && [[box.bone, box.offset], [box.bone2, box.offset2]].some(([bone, offset]) => {
   const at = bone && joints.at(clipName, start + box.from - 1, bone), height = at && at[1] + (offset?.[1] || 0);
   return at && height - box.size[1] / 2 < 1.6 && height + box.size[1] / 2 > .1 && at[2] + (offset?.[0] || 0) + box.size[0] / 2 > .35;
  }));
 };
 const clips = readClips(source.glb), clipByName = new Map(clips.map(c => [c.name, c])), broken = readBrokenEnds(source.glb);
 const rows = readJSON(source.exportFile).map(lasting), rowByName = new Map(), struck = row => (row.events || []).some(e => e.class === 'HitboxProps' && /^Attack Active/.test(e.props?.Flags || ''));
 // Some rows come twice, with names that differ only in capitals: the one that hits is meant, else the last.
 for (const row of rows) { const name = row.move.toLowerCase(), first = rowByName.get(name); if (!first || struck(row) || !struck(first)) rowByName.set(name, row); }
 const gameinfo = source.gameinfo || path.join(path.dirname(source.exportFile), 'gameinfo');
 const tables = readDamage(gameinfo, source.name), {rows: tableRows, damage: damageTable, harmless, chip: chipTable, hitStop: stopTable, comboStun: comboStunEntries, shadowCost, shadowEntry, length: lengthTable, guard: guardTable, counters, flight: flightTable, range: rangeTable, instinct: instinctBonus} = tables;
 // (rows that do not say what their hit does go by the one they are a form of)
 const borrowed = profile.modern ? borrowForms(rowByName, tables, struck) : new Map();
 const comboStunTable = readComboStun(gameinfo), noMeter = [], noGain = new Set();
 // Shadow meter: profile.meter {name, bars, size}. What a move costs (its rows' ShadowMeterCost) and what its hits give both fighters (their
 // ShadowMeterAttackEntry) is in the game's gameinfo/shadowmeter.xml, in percent of a full meter. An export without that file: "OneBar" is one
 // bar, and the gains are the estimates in the profile's meterGainTable. A profile's own meterCost and meterGain (units) come first.
 const meterSize = profile.meter?.size ?? 0, meterBars = profile.meter?.bars ?? 2, shadowMeter = profile.meter ? readShadowMeter(source.shadowMeter || shadowMeterFile(gameinfo)) : null;
 const BAR_COSTS = {OneBar: 1, TwoBars: 2, ThreeBars: 3, OneAndHalfBars: 1.5, HalfBar: .5, FifthBar: meterBars / 5}, units = percent => Math.round(percent * meterBars * meterSize / 10) / 10;
 const costOf = row => { const name = shadowCost.get(row); return !name ? 0 : shadowMeter ? units(shadowMeter.costs.get(name.toLowerCase()) || 0) : (BAR_COSTS[name] || 0) * meterSize; };
 const gainOf = row => {
  const entry = shadowEntry.get(row), told = entry && (shadowMeter ? shadowMeter.gains.get(entry.toLowerCase()) : profile.meterGainTable?.[entry]);
  if (entry && !told) noGain.add(entry);
  return told && shadowMeter ? Object.fromEntries(Object.entries(told).map(([who, percent]) => [who, units(percent)])) : told;
 };
 const kvOf = row => { const told = comboStunTable?.get(comboStunEntries.get(row)); return told && {ground: told.ground, air: told.air}; };
 // A shot's own line in the attack table; the line of a move's nth hit: "(<row>_Atk2)" for a row's second one where the table has it.
 // (nth, last: a shot that hits several times is as many shots, each with the line of its hit. row: what a row's own hit is drawn as)
 const shotRow = shot => { const own = [shot.damageRow && '(' + String(shot.damageRow).toLowerCase() + ')', shot.row && C(shot.row).toLowerCase()].filter(Boolean); return own.flatMap(name => [laterLine(tables, name, shot.nth, shot.last), name]).find(name => name && damageTable.has(name)) || own[0] || ''; };
 // Where a blow sends somebody from that game, in pixels a frame (readDamage's "flight" is in metres a second).
 const flightOf = (row, full) => { const told = flightTable.get(row), step = speed => Math.max(-64, Math.min(64, Math.round(speed * 64 * (profile.scale ?? 1) / 60 * 100) / 100)); return told && {...Object.fromEntries(['out', 'up', 'airOut', 'airUp'].map(key => [key, step(told[key])])), ...(told.guard !== 1 ? {guard: told.guard} : {}), ...(told.float && Math.max(told.up, told.airUp) > 0 && !heavy(row, full) ? {float: told.float} : {})}; };
 // (things: what a phase sends right onto the opponent, hit by hit; phases.js)
 const thingLine = (p, nth = 1) => p?.things?.length ? '(' + p.things[Math.min(nth, p.things.length) - 1].toLowerCase() + ')' : undefined;
 // How many hits the attack tables name for a row.
 const namedHits = row => { const own = C(row).toLowerCase(), later = [2, 3, 4, 5, 6, 7, 8, 9, 10].findLast(n => laterLine(tables, own, n)); return [...[comboStunEntries, shadowEntry].map(table => Number(/_(\d+)hit/i.exec(table.get(own))?.[1])), later].filter(Boolean); };
 const bank = bankAudio(source, out), log = [], copied = new Map(), mixes = new Map(), missingEvents = new Map();
 const C = name => name.replace('{C}', source.name);
 const rowFor = name => name ? rowByName.get(C(name).toLowerCase()) : null;
 fs.mkdirSync(path.join(out, 'audio'), {recursive: true});
 function clipFile(event) {
  const files = bank.eventFiles(event).filter(f => bank.file(f));
  const pick = files.find(f => !/\.[LR]$/.test(f)) || files.find(f => /\.L$/.test(f)) || files[0];
  if (!pick) { missingEvents.set(event); return null; }
  return copyClip(pick, event);
 }
 // Every take of an event (a mono file, or the left channel of a stereo pair): one is picked at random when it plays.
 function clipFiles(event) {
  const files = bank.eventFiles(event).filter(f => !/\.R$/.test(f) && bank.file(f));
  if (!files.length) missingEvents.set(event);
  return files.map(file => copyClip(file, event));
 }
 // What an event sounds like: [{delay (frames after it), takes: [{clip, weight, level}]}], one for each layer heard together, of whose takes one
 // plays. A bank reader without eventSounds knows only the event's files: the first of them, or (everyTake) all as takes of one layer.
 function layersOf(event, everyTake) {
  if (!bank.eventSounds) {
   const takes = everyTake ? clipFiles(event) : [clipFile(event)].filter(Boolean);
   return takes.length ? [{delay: 0, takes: takes.map(file => ({file}))}] : [];
  }
  const layers = bank.eventSounds(event, {most: everyTake || heardOften(event) ? OFTEN_TAKES : RARE_TAKES});
  if (!layers.length) missingEvents.set(event, bank.silence?.(event));
  return layers;
 }
 // How many takes a sound keeps, or a pack would grow to three and four times its size: one that is heard all the time (he moves with it, a blow
 // lands, five or more of his rows play it) ten, which is all of them for most (a few have up to 33), and a rare one three.
 const OFTEN_TAKES = 10, RARE_TAKES = 3, plainName = event => String(event ?? '').trim().toLowerCase(), often = new Map();
 for (const {row} of Object.values(profile.poses || {})) for (const {props} of rowFor(row)?.events || []) if (props['Cue Name']) often.set(plainName(props['Cue Name']), 5);
 for (const row of rowByName.values()) for (const event of new Set((row.events || []).map(({props}) => plainName(props['Cue Name'])))) often.set(event, (often.get(event) || 0) + 1);
 const heardOften = event => often.get(plainName(event)) >= 5;
 // Its cues at a frame of a move or a reaction. Takes share a "pick", and have a "weight" where one is heard more often than another.
 function sound(move, animation, event, frame, everyTake) {
  if (!event || frame > 255) return;
  layersOf(event, everyTake).forEach(({delay = 0, takes}, layer) => {
   if (frame + delay > 255) return;
   const uneven = new Set(takes.map(take => take.weight ?? 1)).size > 1, name = String(move).replace('reaction:', '') + ':' + event + ':' + frame + (layer ? ':' + layer : '');
   for (const {clip, file, level, weight = 1} of takes)
    cues.push({move, event: 'frame', animation, frame: frame + delay, clip: file || copyClip(clip, event, level), ...(everyTake || takes.length > 1 ? {pick: name} : {}), ...(uneven ? {weight} : {})});
  });
 }
 // How a blow sounds when it lands (tools/ki2013/impact-sounds.js): each animation of an attack names the kind of its blow, and every kind that
 // is named gets its sounds once, by the name "impact:<kind>". What he sounds like when he is hit or guards goes by the strength of the blow.
 const impacts = readImpacts(gameinfo, source.name), blowKinds = new Map();
 function blowKind(number, lines) {
  const kind = impacts && !blowKinds.has(number) && kindOf(impacts, lines);
  if (kind) blowKinds.set(number, kind);
 }
 function moveKinds(phases, phaseSpecs) {
  const linesOf = p => { const own = p.row ? C(p.row).toLowerCase() : ''; return own ? [own, '(' + own + ')', ...[1, 2, 3].map(n => '(' + own + '_atk' + n + ')')] : []; }, all = phaseSpecs.flatMap(linesOf);
  phases.forEach(({action: number, projectiles = []}, i) => {
   const own = [...linesOf(phaseSpecs[i]), ...phaseSpecs.slice(0, i).reverse().flatMap(linesOf), ...all];
   projectiles.forEach((shot, n) => blowKind(shot.action, [shotRow(phaseSpecs[i].projectiles[n]), ...own]));
   if (!strikesAlone(rowFor(phaseSpecs[i].row))) blowKind(number, own);
  });
 }
 function impactCues() {
  const named = (name, contact, events) => events.forEach((event, nth) => layersOf(event, true).forEach(({delay = 0, takes}, layer) => {
   const uneven = new Set(takes.map(take => take.weight ?? 1)).size > 1;
   for (const {clip, file, level, weight = 1} of takes) cues.push({move: name, event: 'contact', contact, clip: file || copyClip(clip, event, level), ...(delay ? {delay} : {}),
    ...(takes.length > 1 ? {pick: [name, contact, nth, layer].join(':')} : {}), ...(uneven ? {weight} : {})});
  }));
  for (const kind of new Set(blowKinds.values())) for (const [contact, events] of Object.entries(impacts.blows.get(kind))) named('impact:' + kind, contact, events);
  if (impacts) for (const kind of STRENGTHS) for (const contact of ['hit', 'block']) named('guard:' + kind, contact, impacts.body.get(kind)?.[contact] || []);
  // (a cue needs a clip: the first of its kind)
  for (const [number, kind] of blowKinds) { const own = cues.find(cue => cue.move === 'impact:' + kind); if (own) cues.push({move: number, event: 'contact', as: 'impact:' + kind, clip: own.clip}); }
 }
 // profile.level: each clip at the volume the game's own mix gives it in this event (see levelClips).
 function copyClip(pick, event, level) {
  const mix = profile.level ? level ?? bank.eventLevels(event).get(pick) ?? 0 : 0, id = pick + '|' + mix;
  if (!copied.has(id)) {
   const target = 'audio/sample-' + (copied.size + 1) + '.wav';
   fs.copyFileSync(bank.file(pick), path.join(out, target));
   copied.set(id, target);
   if (profile.level) mixes.set(target, mix);
  }
  return copied.get(id);
 }

 // One animation entry ("AIR action") per distinct row + clip + length. Poses play their clip at 60 Hz;
 // move phases stretch the clip over the row's frame count (or the profile's "frames").
 const entries = [], cues = [], actions = new Map(), airborne = [], onOpponent = new Map(), blowNames = new Map();
 function action(spec, {pose = false, loop = false} = {}) {
  if (spec.synthetic) {
   // A projectile sprite drawn by the bake (no mesh in the export): reuses the idle clip as a placeholder.
   // (with a row, its sounds from "rowFrom" on still play)
   const id = JSON.stringify(['synthetic', spec.synthetic, spec.frames, ...(spec.row || spec.cues ? [spec.row, spec.rowFrom, spec.cues] : [])]);
   if (actions.has(id)) return actions.get(id);
   const number = entries.length;
   entries.push({key: 'main:' + number + ':0', action: profile.idle.clip, pose_times: Array(spec.frames || 1).fill(0), airAction: number, hitboxes: [], synthetic: spec.synthetic});
   actions.set(id, number);
   if (spec.row && !rowFor(spec.row)) throw Error('The export has no row ' + C(spec.row));
   if (spec.row) rowSounds(rowFor(spec.row), number, spec.rowFrom || 0, spec.frames);
   extraSounds(spec, number);
   return number;
  }
  const row = rowFor(spec.row);
  if (spec.row && !row) throw Error('The export has no row ' + C(spec.row));
  const clipName = spec.clip || row?.animation?.path;
  const clip = clipByName.get(clipName);
  if (!clip) throw Error((row ? row.move : 'Pose') + ': ' + (clipName ? 'the GLB has no clip ' + clipName : 'the row has no clip; set "clip" in the profile'));
  // "clipFrames" [first, last] (60 Hz frames of the clip) plays only that part of it, at its own length.
  let range = spec.clipFrames;
  if (range && !(Array.isArray(range) && range.length === 2 && range.every(Number.isFinite) && 0 <= range[0] && range[0] < range[1])) throw Error(clipName + ': clipFrames must be [first, last].');
  // (only a row on its own, from the front of a clip it does not use up)
  if (range && spec.late && spec.trim && row && range[0] === 0) {
   const start = lateStart(row, clipName, range[1] + 1, Math.round(clip.duration * 60) + 1);
   if (start) { range = range.map(frame => frame + start); spec.late(); }
  }
  // (the row after the start of a shadow move goes on in the clip where that one stopped, if all its blows would pass overhead else)
  if (range && spec.onward && spec.trim && row && range[0] === 0 && !meets(row, clipName, 0) && meets(row, clipName, spec.onward)) { range = [spec.onward, Math.min(Math.round(clip.duration * 60), range[1] + spec.onward)]; spec.shifted(); }
  const [from, until] = range ? range.map(f => Math.min(clip.duration, f / 60)) : [0, clip.duration];
  const native = Math.max(1, Math.round((until - from) * 60) + 1);
  const count = spec.frames || (pose || !row || range ? native : row.frames);
  if (!Number.isInteger(count) || count < 1 || count > 3600) throw Error((row?.move || clipName) + ': invalid frame count ' + count);
  // What comes out of a rising move begins where that one has taken him: a clip that goes down from there is drawn, and strikes, from that height. (The engine has him on the ground, as in the rising move itself.)
  const down = spec.risen > .3 && wayOf(clipName) || [], under = -Math.min(0, ...(range ? down.slice(range[0], range[1] + 1) : down).map(([height]) => height)), lift = under > .3 && under <= spec.risen + .3 ? Math.round(under * 100) / 100 : 0;
  const id = JSON.stringify([row?.move, clipName, count, !!spec.airborne, range || null, ...(lift ? ['lift', lift] : []), ...(spec.trim || spec.pivot ? [spec.trim, spec.rowFrom, spec.pivot] : []), ...(spec.pace ? ['pace', spec.pace] : []), ...(spec.cues ? [spec.cues] : []), ...(spec.centered ? ['centered'] : []), ...(spec.strike ? ['strike', spec.strike] : []), ...(spec.path ? ['path'] : []), ...(spec.still ? ['still'] : []), ...(spec.slides ? ['slides'] : []), ...(spec.noTongue ? ['noTongue'] : []), ...(spec.boxes ? [spec.boxes] : []), ...(spec.line ? [spec.line] : []), ...(spec.only ? ['only', spec.only] : [])]);
  if (actions.has(id)) return actions.get(id);
  const number = entries.length;
  if (number > 999) throw Error('Too many animations (more than 1000).');   // (blends are numbered from there on)
  const key = 'main:' + number + ':0';
  // "trim" plays the clip at its own speed ("pace" times it) and stops after "frames" (the row's ticks from "rowFrom" on); "pivot" plays it
  // at its own speed up to that tick and hurries the rest into "frames".
  const {trim, pivot, pace = 1, rowFrom = 0} = spec;
  const pose_times = trim ? Array.from({length: count}, (_, i) => Math.min(until, from + i * pace / 60))
   : pivot ? Array.from({length: count}, (_, i) => i < pivot ? from + i / 60 : from + pivot / 60 + (until - from - pivot / 60) * (i - pivot + 1) / (count - pivot))
   : pose ? Array.from({length: count}, (_, i) => Math.min(until, from + i / 60))
   : Array.from({length: count}, (_, i) => from + (count > 1 ? (until - from) * i / (count - 1) : 0));
  // a broken first or last frame shows its neighbour instead
  const bad = broken.get(clipName);
  if (bad) pose_times.forEach((time, i) => { if (bad.first && time < 1 / 60) pose_times[i] = Math.min(clip.duration, 1 / 60); if (bad.last && time > clip.duration - 1 / 60) pose_times[i] = Math.max(0, clip.duration - 1 / 60); });
  // Row ticks map onto this entry's ticks (identity unless "frames" retimes it).
  // A pose runs at the clip's own speed however long its row is (reactions: 60 ticks written for a clip of 18), so its ticks stay as they are.
  const span = row ? row.frames : count, scale = t => pose && !trim && !pivot && !range ? t >= span ? count : Math.min(count, Math.max(1, t)) : trim ? Math.min(count, Math.max(1, t - rowFrom)) : pivot ? Math.max(1, Math.min(count, t <= pivot ? t : pivot + Math.round((t - pivot) * (count - pivot) / (span - pivot)))) : Math.min(count, Math.max(1, 1 + Math.round((t - 1) * (count - 1) / Math.max(1, span - 1))));
  const shown = b => !trim || b.from <= rowFrom + count && b.to > rowFrom;
  // "strike": boxes of this name in the row are what hits (a tongue: the game asks its script where it touches)
  // "line": those boxes measured along a slant instead, {x, y, length} from the mouth out (the export's box around a slanted
  // tongue would be a square as big as the screen); "noTongue" leaves them out. "boxes": where the row's boxes sit on the body.
  const slant = b => {
   const {x, y, length} = spec.line, far = Math.hypot(x, y), count = Math.ceil(length / .35);
   return Array.from({length: count}, (_, i) => ({kind: 'hit', bone: 'S_XForm', offset: [.35 * (Math.sign(x) || 1) + x / far * i * .35, 1.55 + y / far * i * .35], size: [.4, .4], from: Math.min(b.to, b.from + Math.floor(i * 5 / count)), to: b.to}));
  };
  const placed = row ? attached(row).flatMap(b => spec.strike && b.name === spec.strike ? spec.line ? slant(b) : [b, {...b, kind: 'hit'}] : spec.noTongue && b.name === spec.noTongue ? [] : [b]) : [];
  const drawn = placed.map(b => spec.boxes?.[b.kind] ? {...b, bone: 'S_XForm', bone2: undefined, offset2: undefined, ...spec.boxes[b.kind]} : b);
  // (a box that begins just past the end of its row strikes in a phase that is a little longer)
  const endOf = b => b.to === Infinity ? count : scale(Math.min(b.to, trim && b.kind === 'hit' && b.from > span ? count + rowFrom : span));
  const boxes = row ? drawn.filter(shown).map(({name, blow, ...b}) => ({...b, from: scale(b.from), to: endOf(b)})).filter(b => b.from <= b.to) : [];
  // and nobody stops being there before the pose is over: what can be hit last stays to its end
  if (pose) { const hurt = boxes.filter(b => b.kind === 'hurt'), last = Math.max(0, ...hurt.map(b => b.to)); for (const b of hurt) if (b.to === last) b.to = count; }
  const named = placed.filter(shown).filter(b => b.kind === 'hit');
  if (named.some(b => b.blow)) blowNames.set(number, named.map(b => ({from: scale(b.from), to: endOf(b), blow: b.blow})));
  const entry = {key, action: clipName, pose_times, airAction: number, hitboxes: boxes}, tracked = row ? hitboxes(row, true).filter(shown) : [];
  if (tracked.length) onOpponent.set(number, tracked.map(b => ({...b, from: scale(b.from), to: b.to === Infinity ? count : scale(Math.min(b.to, span))})).filter(b => b.from <= b.to));
  // "slides": a clip that runs well ahead of an even pace (or out and back) carries the fighter, not just the picture.
  const root = spec.slides && wayOf(clipName);
  if (root) {
   const at = time => root[Math.min(root.length - 1, Math.round(time * 60))][1], first = at(pose_times[0]), last = at(pose_times.at(-1));
   if (pose_times.some((time, i) => Math.abs(at(time) - first - (last - first) * i / Math.max(1, count - 1)) > .8)) slid.add(number);
  }
  if (lift) entry.lift = lift;
  if (spec.only) entry.only = spec.only;   // a part of the model on its own (Rash's bike without him)
  else if (profile.autoHurt && !boxes.some(box => box.kind === 'hurt')) entry.autoHurt = true;
  if (loop) entry.loop = true;
  // Moves keep the clip's root motion in the sprite except the net travel, which becomes velocity (bake).
  if (!pose && !spec.path && !spec.still && !slid.has(number)) entry.residualMotion = true;
  // "centered": the hips stay over the fighter's spot, for a cinematic that walks the body around the stage.
  if (spec.centered) entry.centered = true;
  // path and still: the picture stays over his feet, and the move says where those go
  if (spec.airborne || spec.path || spec.still) { entry.airborne = true; airborne.push(number); }
  // (in the air the engine brings him down: what the clip's own root goes down there comes out of the picture as well. Who sinks into the floor by a path does so on purpose.)
  if (spec.airborne && !spec.path && !spec.still) entry.falls = true;
  entries.push(entry);
  actions.set(id, number);
  if (row && (!pose || spec.sounds)) for (const [event, t] of soundsOf(row)) if (t <= span && !(trim && (t <= rowFrom || t > rowFrom + count))) sound(number, key, event, scale(t));
  extraSounds(spec, number);
  return number;
 }
 // muteSounds: sound events left out of every move (layers that play too loud or long without KI (2013)'s mix).
 // [[event, frame of the row]]
 function soundsOf(row, wanted = () => true) {
  const plain = name => String(name ?? '').trim().toLowerCase(), muted = new Set((profile.muteSounds || []).map(plain));
  return (row.events || []).filter(e => e.class === 'PlaySoundProps' && e.props['Cue Name'] && !muted.has(plain(e.props['Cue Name'])) && !SHARED.guard.test(plain(e.props['Cue Name'])) && wanted(e.props))
   .map(({props}) => [props['Cue Name'], Number.isInteger(props['Trigger Frame']) && props['Trigger Frame'] > 0 ? props['Trigger Frame'] : 1]);
 }
 function rowSounds(row, number, rowFrom, count) {
  for (const [event, t] of soundsOf(row)) if (t > rowFrom && t <= rowFrom + count) sound(number, 'main:' + number + ':0', event, t - rowFrom);
 }
 // "cues": [[event, frame, 'takes'?]], sounds the row does not have; "takes" plays one of the event's files at random.
 function extraSounds(spec, number) {
  for (const [event, frame, takes] of spec.cues || []) sound(number, 'main:' + number + ':0', event, frame, !!takes);
 }

 action(profile.idle, {pose: true, loop: true});
 const poses = {};
 for (const name of [...POSES, 'taunt']) if (profile.poses?.[name]) poses[name] = action(/^(jump.*Start|land.*|taunt)$/.test(name) ? {...profile.poses[name], sounds: true} : profile.poses[name], {pose: true});
 // Hit reactions: standalone fighters run KI2 Jago's reaction scripts, so each of his reaction animations (and a range of
 // its frames) is shown with one of the fighter's own clips.
 const reactions = (profile.reactions || []).map(r => {
  if (!Number.isInteger(r.anim) || !Array.isArray(r.frames) || r.frames.length !== 2 || !(r.frames[0] <= r.frames[1])) throw Error('Profile reaction needs anim and frames [from, to].');
  return {anim: r.anim, frames: r.frames, action: action({clip: r.clip, row: r.row || profile.idle.row}, {pose: true}),
   ...(r.ids ? {ids: r.ids} : {}), ...(r.loop ? {loop: true} : {})};
 });
 // Reaction sounds: cues on move "reaction:<index>" (or "reaction:ko" for the knockout hit), at frames counted from the
 // reaction's start. "sounds" plays events on its first frame; "soundRow" takes an export row's PlaySoundProps (their
 // Trigger Type 33 cues are left out: those are conditional effects, e.g. the Widow's Drop crash on Base_R_Getup).
 const reactionCues = (name, spec) => {
  const events = (spec.sounds || (impacts && profile.modern && !spec.soundRow ? painOf(impacts, spec.clip || '') : [])).map(event => [event, 1]);
  if (spec.soundRow) {
   const row = rowFor(spec.soundRow);
   if (!row) throw Error('Profile soundRow ' + spec.soundRow + ' is not in the export.');
   events.push(...soundsOf(row, props => props['Trigger Type'] !== 33));
  }
  for (const [event, frame] of events) sound('reaction:' + name, 'reaction', event, frame, true);
 };
 (profile.reactions || []).forEach((r, index) => reactionCues(index, r));
 if (profile.koSoundRow) reactionCues('ko', {soundRow: profile.koSoundRow});
 const reactionFallbacks = (profile.reactions || []).filter(r => r.fallback).map(r => 'Jago ' + r.anim + ' = ' + r.clip);
 const moves = [], unverified = [], guessed = [], turned = new Set();
// A projectile: "sprite" kunai|web|energy (drawn by the bake; energy takes a "color"), "angle" in degrees below forward, "speed" in arcade pixels per
// tick, "offset" [forward, up] in metres from the feet, "tick" of the phase it spawns on, and "onHit" the followUp move
// its owner switches to when it connects. Engine units follow MUGEN: x forward, y down, in pixels.
const pixelsPerMetre = 64 * (profile.scale ?? 1);
function projectile(shot, spec) {
 const fail = message => { throw Error('Profile move "' + spec.name + '" projectile: ' + message); };
 if (!shot.part && !['kunai', 'web', 'energy', 'trap'].includes(shot.sprite)) fail('sprite must be kunai, web, energy or trap.');
 const angle = shot.angle ?? 0, speed = shot.speed ?? 8, a = angle * Math.PI / 180, [forward = 0.4, up = 0.9] = shot.offset || [];
 const round = v => Math.round(v * 100) / 100;
 // "part": a piece of the model instead of a drawing, posed by its own clip: {row, clip, clipFrames, frames, only}
 return {action: shot.part ? action({trim: true, still: true, ...shot.part}) : action({synthetic: {shape: shot.sprite, angle, ...(shot.color ? {color: shot.color} : {})}, ...(shot.frames ? {frames: shot.frames} : {})}), tick: shot.tick ?? 1,
  velocity: [round(Math.cos(a) * speed), round(Math.sin(a) * speed)], offset: [round(forward * pixelsPerMetre), round(-up * pixelsPerMetre)],
  lifetime: shot.lifetime ?? 60, damage: Math.max(1, Math.min(120, Math.round((shot.damage ?? damageTable.get(shotRow(shot)) ?? shot.told ?? 6) * damageScale))), ...(shot.onHit ? {onHit: shot.onHit} : {}), ...(stopTable.has(shotRow(shot)) ? {hitStop: stopTable.get(shotRow(shot))} : {}),
  ...(shot.hit ? {hit: shot.hit} : {}), ...Object.fromEntries(['loop', 'pierce', 'mount', 'stagger', 'recapture', 'sound', 'kv'].filter(key => shot[key] !== undefined).map(key => [key, shot[key]])), ...(profile.modern && flightTable.has(shotRow(shot)) ? {versus: {flight: flightOf(shotRow(shot))}} : {})};
}
// Hit properties from the export's frame data: "Hit Location" (Low must be blocked crouching, Overhead standing), "Hit
// Reaction Frames" (hitstun) and "Special Characteristics" (LNCH/UPP launch, HARD/GBNCE knockdown). Standalone fighters
// borrow KI2 Jago's hit records; these ids were measured on a KI2 victim (standing hitstun in frames, launch height).
const RECORDS = {light: [10, 10], medium: [5, 18], heavy: [3, 27], sweep: 55, bounce: 24, launch: [[80, 26], [Infinity, 27]]};
const firstOf = value => { const n = parseInt(String(value ?? '').split(',')[0], 10); return Number.isFinite(n) ? n : undefined; };
// (a reaction of one or two frames stands where nobody filled one in: the attack table's own length counts)
const unsaid = d => { const n = firstOf(d?.['Hit Reaction Frames']); return n >= 0 && n <= 2; };
// how long a guard holds, "Block Reaction Frames"
const guardOf = rows => { const most = of => Math.max(0, ...rows.map(r => r && of(r) || 0)), n = most(r => firstOf(r.frame_data?.['Block Reaction Frames'])) || most(r => guardTable.get(r.move.toLowerCase())); return profile.modern && n ? {block: Math.min(120, n)} : {}; };
// (for a rival from that game: as the row says that strikes last, or its advantage and its recovery do)
const guardAgainst = rows => { const d = rows.map(r => r?.frame_data).findLast(d => firstOf(d?.['Frame Advantage on Block']) !== undefined), told = firstOf(d?.['Block Reaction Frames']) ?? firstOf(d?.['Frame Advantage on Block']) + firstOf(d?.['Recovery after Impact Frame']); return told > 0 ? told : undefined; };
// how long a knockdown keeps them down, from the hit until they stand
const downOf = stun => profile.modern && stun >= 45 ? {down: Math.min(200, stun)} : {};
// The game gives the fighter back before the clip has played out: "Recovery after Impact Frame". A few moves end sooner once
// they touch (Rash's ram): the reaction less the advantage.
// A move that hits more than once counts from its last hit.
// (a clip that is over a few frames before that: he waits for them in its last one, up to RESTS)
// shot: the frame its only shot comes out on.
const RESTS = 10, WAITS = 30;
function settleOf(row, move, start, shot) {
 const d = row?.frame_data, {impact, rest} = toldOf(row);
 if (!profile.modern || !impact || !rest || unsaid(d)) return undefined;
 // (what it threw touched nobody when it was measured, "NA": the time tells how long the thing was there, not how long he takes)
 if (/^NA$/i.test(String(d['Frame Advantage on Hit']).trim()) && firstOf(d['Hit Reaction Frames']) === undefined && impact + rest > row.frames + RESTS) return undefined;
 const after = (reaction, advantage) => { const a = firstOf(d[reaction]), b = firstOf(d[advantage]); return a > 0 && b !== undefined && a - b > 0 && Math.abs(a - b - rest) > 1 ? a - b : undefined; };
 const ranges = move.active || [], first = ranges[0]?.[0] ?? shot;
 // (a later row of some moves counts the impact from the move's first frame on)
 if (start && first && ranges.length < 2 && Math.abs(first - impact) < Math.abs(first - start - impact)) start = 0;
 const late = first ? impact - (first - start) : 0;
 // (a hit that comes out later than the game's gives him back that much later; one that comes sooner counts from the touch)
 const at = Math.max(ranges.length > 1 ? ranges.at(-1)[0] + (late > 0 && late < 4 ? late : 0) + rest : start + impact + Math.max(0, -late) + rest, (ranges.at(-1)?.[1] ?? 0) + 1), hit = after('Hit Reaction Frames', 'Frame Advantage on Hit'), block = after('Block Reaction Frames', 'Frame Advantage on Block');
 if (!hit && !block && late > 0 && (ranges.length === 1 || !ranges.length && late > 2)) return {at, soon: true, hit: rest, block: rest};
 // (it can still hit when the recovery is over: that counts from the touch, whenever it comes)
 if (ranges.length === 1 && start + impact + rest <= ranges[0][1]) return {at, hit: hit ?? rest, block: block ?? rest};
 return {at, ...(hit ? {hit} : {}), ...(block ? {block} : {})};
}
const levelOf = data => data.some(d => d['Hit Location'] === 'Low') ? 'low' : data.some(d => d['Hit Location'] === 'Overhead') ? 'overhead' : 'mid';
// (less: an ender's level whose reaction counts from its first blow, up to the last one)
function hitProps(rows, combo, ender, less = 0) {
 const data = rows.map(r => r?.frame_data).filter(d => d && Number.isFinite(Number(d['Hit Reaction Frames'])) && !(profile.modern && unsaid(d)));
 if (!data.length) {
  // no frame data: the damage tables have the hitstun too
  const stun = profile.modern && Math.max(0, ...rows.map(r => r && lengthTable.get(r.move.toLowerCase()) || 0));
  if (!stun) return undefined;
  const [record, recordStun] = stun < 14 ? RECORDS.light : stun < 22 ? RECORDS.medium : RECORDS.heavy;
  return {record, level: levelOf(rows.map(r => r?.frame_data).filter(Boolean)), stun: Math.min(stun, recordStun * 2), recordStun, ...guardOf(rows)};
 }
 const stun = Math.max(...data.map(d => Number(d['Hit Reaction Frames']))) - less;
 const traits = new Set(data.flatMap(d => String(d['Special Characteristics'] || '').split(',').map(t => t.trim())));
 const level = levelOf(data);
 // A combo move (opener, linker, auto-double, or a follow-up) keeps the victim standing so the combo can go on.
 if (!combo && (traits.has('LNCH') || traits.has('UPP'))) return {record: RECORDS.launch.find(([limit]) => stun <= limit)[1], level, ...downOf(stun), ...guardOf(rows)};
 if (!combo && (traits.has('HARD') || traits.has('GBNCE'))) return {record: level === 'low' ? RECORDS.sweep : RECORDS.bounce, level, ...downOf(stun), ...guardOf(rows)};
 // a knockdown the row does not call one: nobody reels on their feet for a second
 if (!combo && !ender && profile.modern && stun >= 60 && !traits.has('STAG')) return {record: level === 'low' ? RECORDS.sweep : RECORDS.launch[0][1], level, ...downOf(stun), ...guardOf(rows)};
 // every ender ends on the ground
 if (ender && profile.modern && stun >= 45) return {record: RECORDS.bounce, level, ...downOf(stun), ...guardOf(rows)};
 const [record, recordStun] = stun < 14 ? RECORDS.light : stun < 22 ? RECORDS.medium : RECORDS.heavy;
 // Stretched at most to twice the borrowed reaction, so a launcher kept standing does not freeze in place.
 return {record, level, stun: Math.min(stun, recordStun * 2), recordStun, ...guardOf(rows)};
}
 // The same against somebody from that game: nobody is kept on their feet for the combo's sake. (hitProps keeps the KI2 cast
 // standing, whose falls would end it.) A launch and a knockdown last as long as the game's reaction, a stagger too.
 // line: the table's line of the last blow. Many rows that lift somebody have no mark for it, and many lines with an upward speed do not
 // lift him (a hit on the ground makes no use of it). The written reaction tells: he reels for the line's own length, or it is the flight
 // that speed gives and about 51 frames until he is up again.
 const AIRBORNE = 46, GETUP = 51, GRAVITY = 8 * 9.81 / 60;
 // (float: so many frames he weighs only a share of himself, tables.js)
 function flightTime(up, [share, light] = [1, 0]) {
  const soft = Math.max(.01, share) * GRAVITY, down = (speed, from, pull) => (speed + Math.sqrt(speed * speed + 2 * pull * from)) / pull, whole = down(up, 0, soft);
  return whole <= light ? whole : light + down(up - soft * light, (up - soft * light / 2) * light, GRAVITY);
 }
 // A blow that sends him up for the next one of the same move: with the tables' speeds he comes down within a few frames of that one, sooner or
 // later, and the gravity here is an estimate. So he is up until it comes (not for blows in quick succession). frames: from one to the other
 const NEARLY = 8;
 function upFor(speed, float, frames) {
  const time = () => flightTime(speed * 60 / 64, float), short = frames + 1 - time();
  if (speed > 0 && frames >= 20 && short > 0 && short <= NEARLY) while (time() < frames + 1) speed = Math.round((speed + .1) * 100) / 100;
  return speed;
 }
 // (a few reactions are the flight without the float and not the one with it: that blow does not have it. told: the written reaction)
 function heavy(line, told) { const {up, float} = flightTable.get(line) || {}, off = time => Math.abs(told - time - GETUP); return !!float && up > 0 && told > 0 && off(flightTime(up)) < off(flightTime(up, float)); }
 function versusHit(rows, hit, line, less = 0, ender) {
  const all = rows.map(r => r?.frame_data).filter(Boolean), data = all.filter(d => firstOf(d['Hit Reaction Frames']) > 2), {up = 0, float} = flightTable.get(line) || {};   // (whether it lifts him at all: by the shorter flight, without the float)
  const traits = new Set((data.length ? data : all).flatMap(d => String(d['Special Characteristics'] || '').split(',').map(t => t.trim())));
  // (of a start and a main row that both have numbers the later one's count, as its recovery does)
  const main = firstOf(data.at(-1)?.['Frame Advantage on Hit']) !== undefined ? data.at(-1) : undefined;
  // (no reaction in the table: from the advantage, which it may still have; else the line's own length, or the flight it sends him on)
  const told = all.map(d => firstOf(d['Frame Advantage on Hit']) + firstOf(d['Recovery after Impact Frame'])).find(Number.isFinite), bare = () => up > 0 && (ender || traits.has('LNCH')) ? Math.round(flightTime(up, float)) + GETUP : lengthTable.get(line) || 0;
  const stun = (main ? firstOf(main['Hit Reaction Frames']) : data.length ? Math.max(...data.map(d => firstOf(d['Hit Reaction Frames']))) : told > 2 ? told : bare()) - less;
  if (!(stun > 0)) return undefined;
  const {push, stun: _, recordStun: __, record: ___, down: ____, level = 'mid', ...rest} = hit || {}, base = {...rest, level}, full = stun;
  const reel = {full, hit: {...base, record: RECORDS.heavy[0], stun: Math.min(200, stun), recordStun: RECORDS.heavy[1], ...(push !== undefined ? {push} : {})}};
  if (traits.has('STAG') && !traits.has('GBNCE')) return {...reel, stagger: Math.min(200, stun)};
  const thrown = {full, hit: {...base, record: RECORDS.launch.find(([limit]) => stun <= limit)[1], ...downOf(stun)}};
  if (traits.has('LNCH')) return thrown;
  if (traits.has('HARD') || traits.has('GBNCE')) return stun >= 45 ? {full, hit: {...base, record: level === 'low' ? RECORDS.sweep : RECORDS.bounce, ...downOf(stun)}, ...(traits.has('HARD') ? {hard: true} : {})} : reel;
  if (up > 0 && stun - flightTime(up) >= AIRBORNE) return thrown;
  if (Math.abs(stun - (lengthTable.get(line) ?? -9)) <= 4 && stun >= 22 || traits.has('UPP')) return reel;
  if (stun >= 60) return {full, hit: {...base, record: level === 'low' ? RECORDS.sweep : RECORDS.launch[0][1], ...downOf(stun)}};
  return stun >= 14 ? {full, hit: {...base, record: hit?.record && [5, 10, 3].includes(hit.record) ? hit.record : stun < 22 ? RECORDS.medium[0] : RECORDS.heavy[0], stun, recordStun: hit?.recordStun || (stun < 22 ? RECORDS.medium[1] : RECORDS.heavy[1]), ...(push !== undefined ? {push} : {})}} : undefined;
 }
 // How many frames of what a blow does to them can be left out: a guard holds four at least (move data, native-custom-fighter.js), a fall takes the
 // flight and the time to get up, or as long as one on the spot.
 // (many: he can be in the air already when the last blow comes)
 function spareOf(rows, hit, line, less, ender, many) {
  const {hit: does, full} = versusHit(rows, hit, line, less, ender) || {}, guard = hit?.block && guardAgainst(rows), speeds = flightTable.get(line) || {}, up = Math.max(speeds.up || 0, many && speeds.airUp || 0), float = heavy(line, full) ? undefined : speeds.float;
  return {hit: Math.max(0, does?.down ? does.down - (up > 0 ? Math.ceil(flightTime(up, float)) + GETUP : AIRBORNE) : does?.stun ? does.stun - 6 : Infinity), block: Math.max(0, guard ? guard - 4 : Infinity)};
 }
 // Of the frames his clip has too few, those the reaction gives up. What it has not he waits as well (its time in the engine is limited: REST in
 // native-custom-fighter.js); where even that is not enough, the reaction gives up all of them.
 function giveUp(missing, {hit = Infinity, block = Infinity}) { const give = Math.min(missing, hit, block); return missing - give > WAITS ? missing : give; }
 // KI (2013) rules read by js/engine/native-ki2013.js: what the rows' "Special Characteristics" say, and the counter hit row.
 const RULES = ['role', 'throw', 'hold', 'armor', 'parry', 'invincible', 'projectileProof', 'bait', 'stagger', 'recapture', 'flipOut', 'wallSplat', 'unblockable', 'hard', 'counterHit', 'into', 'tongue', 'levels', 'strikes', 'after', 'jumpCancel'];
 function ruleProps(spec, rows, move, combo) {
  const out = {}, traits = new Set(rows.flatMap(r => String(r.frame_data?.['Special Characteristics'] || '').split(',').map(t => t.trim()))), last = move.active?.at(-1)?.[1];
  const stun = Math.max(0, ...rows.map(r => Number(r.frame_data?.['Hit Reaction Frames'])).filter(Number.isFinite));
  if (traits.has('RECAP')) out.recapture = true;
  if (traits.has('FLIP')) out.flipOut = true;
  if (traits.has('WSPLT')) out.wallSplat = true;
  if (traits.has('HARD') && !combo) out.hard = true;
  if (traits.has('STAG') && stun) out.stagger = Math.min(120, stun);
  if (last && traits.has('SUP')) out.armor = [1, last];
  if (last && traits.has('PROJ')) out.projectileProof = [1, last];
  // a normal or a special that starts something: more damage and stun on an opponent caught in an attack of their own
  for (const r of rows) {
   const own = r.move.toLowerCase(), counter = counters.get(own), damage = damageTable.get(counter);
   if (!damage || spec.free === false || spec.followUp || spec.finish) continue;
   out.counterHit = {ratio: Math.max(1, Math.min(2, damage / Math.max(1, damageTable.get(own) || damage))), stun: Math.max(0, Math.min(30, (lengthTable.get(counter) || 0) - (lengthTable.get(own) || 0)))};
   break;
  }
  for (const key of RULES) if (spec[key] !== undefined) out[key] = spec[key];
  for (const key of Object.keys(out)) if (out[key] === false || out[key] === null) delete out[key];
  return out;
 }
 // What the hits of one move differ in besides their damage: how long they freeze, what they add to the combo meter and to the shadow meters.
 // blows: the lines of the attack table for each of them, the nearest first. (a line without an entry for the combo meter adds nothing to it)
 function eachHit(move, spec, blows) {
  const nearest = of => lines => lines.map(of).find(value => value !== undefined);
  const read = {...(spec.hitStop === undefined ? {hitStop: nearest(line => stopTable.get(line))} : {}), ...(spec.kv || !comboStunTable ? {} : {kv: ([line]) => line && (kvOf(line) || {ground: 0, air: 0})}), ...(spec.meterGain || !profile.meter ? {} : {meterGain: nearest(gainOf)})};
  for (const [key, of] of Object.entries(read)) {
   const told = blows.map(of), list = told.map((value, i) => value ?? told.slice(0, i).findLast(earlier => earlier !== undefined) ?? move[key]);
   // (a grab's entry for the combo meter stands with the row that takes hold, its blows have none: the first of them brings it. The entry of something thrown is not theirs.)
   const nothing = key === 'kv' && list.every(value => value && !value.ground && !value.air), held = nothing && [spec, ...(spec.phases || [])].map(p => p.row && kvOf(p.row.toLowerCase())).find(Boolean);
   if (held && list.length > 1) list[0] = held;
   const same = new Set(list.map(value => JSON.stringify(value))).size < 2, thrown = nothing && !held && (move.kv?.ground || move.kv?.air);
   if (same && list[0] !== undefined && !nothing) move[key] = list[0];
   if (same && !thrown) continue;
   move.strikes ||= blows.map(() => ({damage: move.damage}));
   list.forEach((value, i) => { if (value !== undefined && JSON.stringify(value) !== JSON.stringify(move[key])) move.strikes[i][key] = value; });
  }
 }
 const BLOW = {offset: [.75, 1.2], size: [1.5, 1.2]};
 const way = (number, spec) => {
  const {pose_times, action: name} = entries[number], root = wayOf(typeof spec.path === 'string' ? spec.path : name);
  if (!root) throw Error(name + ': it has no way of its own to follow.');
  const at = (time, axis) => { const f = Math.min(root.length - 1, time * 60), low = Math.floor(f), high = Math.min(root.length - 1, low + 1); return (root[low][axis] + (root[high][axis] - root[low][axis]) * (f - low)) * 64 * (profile.scale ?? 1); };
  const tenth = value => Math.round(value * 10) / 10;
  return pose_times.map((time, i) => [tenth(at(time, 1) - at(i ? pose_times[i - 1] : Math.max(0, time - 1 / 60), 1)), tenth(at(time, 0))]);
 };
 // what the importer had to guess about a move goes with its line in the command list (About this fighter.txt)
 const unsure = (spec, what) => { const entry = profile.entries?.find(one => one.moves?.includes(spec.name)); if (entry) entry.estimate = [...new Set([...(entry.estimate || []), what])]; else (profile.estimates ||= []).push({name: spec.name, estimate: [what]}); };
 // (a clip that stays on the spot: how far the game's scripts carry him in it is a guess, `lunge`, used where the drawing finds less than these 32 pixels)
 const onTheSpot = number => { const {pose_times, action: name} = entries[number], root = wayOf(name), at = time => root[Math.min(root.length - 1, Math.round(time * 60))][1]; return !root || (at(pose_times.at(-1)) - at(pose_times[0])) * 64 * (profile.scale ?? 1) < 32; };
 const ownWay = (number, p, spec) => {
  const path = way(number, p).map(([ahead]) => [ahead, 0]), blows = p.lunge ? entries[number].hitboxes.filter(box => box.kind === 'hit') : [];
  if (!blows.length) return path;
  const kept = lungeWay(path, Math.min(path.length, Math.max(...blows.map(box => box.to))));
  if (kept.some(([ahead], i) => ahead !== path[i][0])) turned.add(spec.name);
  return kept;
 };
 // Modes, stock and charging (native-ki2013.js), as the profile has them.
 const STATE = ['mode', 'setMode', 'modeFrames', 'modeAt', 'needs', 'spends', 'gives', 'charge'];
 // which of the game's rows each move is made of (tools/ki2013/parity.js compares by them): <name> -> [{row, from, clipped}], one per phase
 const origins = new Map();
 // (a throw's row without a line of its own: the hardest blow its boxes name)
 const boxDamage = row => { const told = hitboxes(row).map(box => tableDamage(box.blow)).filter(value => value !== undefined); return told.length ? Math.max(...told) : undefined; };
 const damageScale = profile.damageScale ?? 1, tableDamage = name => name ? damageTable.get(name) ?? damageTable.get('(' + name + ')') : undefined, minFrame = profile.cancelMinFrame ?? 5, linkerFrame = profile.linkerMinFrame ?? 8;
 // How far up (metres) the clips of these moves take him
 const risesTo = names => Math.max(0, ...profile.moves.filter(move => names.includes(move.name)).flatMap(move => move.phases || [move]).flatMap(p => p.clip && wayOf(p.clip) || []).map(([height]) => height));
 for (const spec of profile.moves) {
  const fail = message => { throw Error('Profile move "' + spec.name + '": ' + message); };
  // airJump (a double jump): its input ends in the direction that triggers it rather than a button.
  if (!Array.isArray(spec.input) || !(BUTTONS.has(spec.input.at(-1)) || (spec.airJump || spec.dash) && DIRECTIONS.has(spec.input.at(-1))) || !spec.input.slice(0, -1).every(t => DIRECTIONS.has(t))) fail('input must be directions then one button (an airJump move ends in a direction).');
  if (!STANCES.includes(spec.stance || 'any')) fail('unknown stance.');
  const phaseSpecs = spec.phases ? [...spec.phases] : [{row: spec.row, clip: spec.clip, frames: spec.frames}];
  // "only after a hit" can not be what a move starts with: it would end on its first frame
  if (phaseSpecs[0]?.onHitOnly) phaseSpecs[0] = {...phaseSpecs[0], onHitOnly: undefined};
  const phases = [];
  let damage = 0;
  for (const [index, given] of phaseSpecs.entries()) {
   // A combo's own blows reach whoever is in it: the clip standing in for one (the export does not name it) may strike to the side.
   const blow = profile.modern && !given.boxes && !given.path && !given.hits && ((given.state ?? spec.state) === 4 || spec.ladder && index < phaseSpecs.length - 1 && !given.untilLanding && !given.airborne);
   const p = blow ? {...given, boxes: {hit: BLOW}} : given;
   const alone = !!profile.modern && !spec.finish && !(p.airborne ?? spec.airborne) && phaseSpecs.filter(other => other.clip === p.clip).length === 1;
   const part = () => unsure(spec, 'which part of its clip the move shows'), start = phaseSpecs[index - 1], onward = !!profile.modern && start?.row && SHADOW_START.test(start.row) && start.clip === p.clip && start.clipFrames ? start.clipFrames[1] + 1 : 0;
   const grounded = !!profile.modern && !(p.airborne ?? spec.airborne) && spec.stance !== 'air' && !p.path && !p.still && !p.zip && !p.teleport && !p.untilLanding && !p.jump;
   const number = action({...p, ...(grounded && spec.after?.length ? {risen: risesTo(spec.after)} : {}), ...(alone ? {late: part} : {}), ...(onward ? {onward, shifted: part} : {}), airborne: p.airborne ?? spec.airborne, slides: !!profile.modern && !(p.airborne ?? spec.airborne) && spec.stance !== 'air' && !spec.finish && !spec.dash && !spec.movement && !p.path && !p.still && !p.zip && !p.teleport && !p.untilLanding && !p.jump && !Number.isFinite(p.velocityX)});
   const row = rowFor(p.row);
   damage = Math.max(damage, (row && (damageTable.get(row.move.toLowerCase()) ?? boxDamage(row) ?? Number(String(row.frame_data?.Damage ?? '').split(',')[0]))) || 0);
   const state = p.state ?? spec.state;
   // (the shot an ender closes with does what the ender does)
   const projectiles = (p.projectiles || []).map(shot => projectile({...shot, hit: shot.hit ?? (shot.closes ? hitProps(phaseSpecs.map(part => rowFor(part.row)), false, true) : hitProps([row], true))}, spec));
   phases.push({action: number, ...(Number.isInteger(state) ? {state} : {}), velocityX: p.path || slid.has(number) ? 0 : Number.isFinite(p.velocityX) ? p.velocityX : 'auto',
    ...(p.lunge ? {lunge: p.lunge} : {}), ...(p.stride ? {stride: p.stride} : {}), ...(p.jump ? {jump: p.jump} : {}), ...(p.stopOnHit ? {stopOnHit: true} : {}), ...(p.endOnHit ? {endOnHit: true} : {}), ...(Number.isInteger(p.travelFrames) ? {travelFrames: p.travelFrames} : {}), ...(projectiles.length ? {projectiles} : {}),
    // fall (height units a frame down), homing (velocityX toward the opponent, never past them), untilLanding (the
    // phase lasts until touchdown): a dive such as Widow's Drop or Salticidae.
    // teleport: {height, over?}, a rise out of sight
    ...(p.teleport ? {teleport: p.teleport} : {}), ...(p.ride ? {ride: p.ride} : p.then ? {ride: {slow: 1, bounce: p.then}} : {}), ...(p.zip ? {zip: p.zip} : {}), ...(p.path ? {path: way(number, p)} : slid.has(number) ? {path: ownWay(number, p, spec), slide: true, homing: true} : {}), ...(p.run ? {run: p.run} : {}), ...(p.walk ? {walk: action(p.walk)} : {}),
    ...(Number.isFinite(p.fall) ? {fall: p.fall} : {}), ...(Number.isInteger(p.fallAfter) ? {fallAfter: p.fallAfter} : {}), ...(p.homing === true || Number.isFinite(p.homing) ? {homing: p.homing} : {}), ...(p.untilLanding ? {untilLanding: true} : {}), ...(p.onHitOnly ? {onHitOnly: true} : {})});
  }
  if (!spec.movement) moveKinds(phases, phaseSpecs);
  // tracks: the hits the row puts on the opponent count too, and all of the move's stand on him
  const tracked = spec.tracks ? phases.flatMap(p => onOpponent.get(p.action) || []) : [], landing = index => spec.tracks && !onOpponent.has(phases[index].action) && phaseSpecs[index].lands || [];
  if (!spec.movement && !spec.active && !phases.some((p, i) => p.projectiles || landing(i).length) && !tracked.length && !entries.some(e => phases.some(p => p.action === e.airAction) && e.hitboxes.some(b => b.kind === 'hit'))) {
   log.push('Skipped ' + spec.name + ': its rows have no attack hitbox.');
   continue;
  }
  const move = {name: spec.name, input: spec.input, action: phases[0].action, damage: Math.max(1, Math.min(120, Math.round((spec.damage ?? (damage || 1) * damageScale) * (spec.scale ?? 1)))),
   stance: spec.stance || 'any', ...(spec.close ? {maxDistance: profile.closeDistance ?? 20} : {}), phases,
  ...(spec.followUp ? {followUp: true} : {}), ...(spec.airJump ? {airJump: true} : {}), ...(spec.dash ? {dash: true} : {}), ...(spec.category ? {category: spec.category} : {}), ...(spec.opener ? {opener: true} : {}), ...(spec.movement ? {movement: true} : {}), ...(spec.keepOnLanding ? {keepOnLanding: true} : {}),
  ...(spec.ignoresComboCap ? {ignoresComboCap: true} : {}), ...(spec.juggleEnd ? {juggleEnd: true} : {}), ...(spec.finish ? {finish: spec.finish} : {}), ...(spec.surge ? {surge: spec.surge} : {}), ...(spec.soft ? {soft: true} : {}),
  ...Object.fromEntries(STATE.filter(key => spec[key] !== undefined).map(key => [key, spec[key]])), ...(spec.tracks ? {tracks: spec.tracks.box ? spec.tracks : tracked.length ? trackedBox(tracked, pixelsPerMetre) : true} : {})};
  // One active range per distinct Attack Active window (overlapping boxes are one hit), never joined across phases:
  // each range lands once, so a two-hit auto-double or a multi-hit linker hits more than once.
  const found = [];
  let offset = 0;
  for (const [index, p] of phases.entries()) {
   const entry = entries[p.action], own = [], windows = [...entry.hitboxes.filter(b => b.kind === 'hit'), ...(spec.tracks && onOpponent.get(p.action) || []), ...landing(index).map(([from, to]) => ({from, to: Math.min(to, entry.pose_times.length)}))].map(b => [b.from + offset, b.to + offset]).sort((a, b) => a[0] - b[0]);
   for (const w of windows) if (own.length && w[0] <= own.at(-1)[1]) own.at(-1)[1] = Math.max(own.at(-1)[1], w[1]); else own.push(w);
   // hits: how many hits the phase makes, for a multi-hit move whose export boxes overlap (the game counts its hits in script, e.g. Shadow
   // Recluse's "2,2,2,2,3"). An ender's boxes that follow each other without a gap are one blow; only shadow moves have hits that close.
   const {hits, row} = phaseSpecs[index], ends = (p.state === 5 || spec.state === 5) && !spec.meterCost && !spec.finish, made = Number.isInteger(hits) && hits > 0 && own.length ? asMany(own, hits) : ends && (spec.ladder || !profile.modern) ? spans(own) : own;
   if (!made) fail('hits is more than the phase\'s ' + own.reduce((sum, [from, to]) => sum + to - from + 1, 0) + ' active frames.');
   const state = p.state ?? spec.state;
   found.push({windows: made, fixed: !profile.modern || !!hits || !!spec.ladder || !!spec.finish || !!spec.movement || !!phaseSpecs[index].boxes, list: row ? toldOf(rowFor(row)).damages.join() : '', named: row ? namedHits(row) : [], shadow: !!spec.meterCost, close: !!spec.meterCost || state === 3 || state === 4});
   offset += entry.pose_times.length;
  }
  const byHit = windowsByHit(found);
  // (one hit is all the game lists for it, and its windows follow each other from phase to phase: a ride)
  if (profile.modern && byHit.flat().length > 1 && spans(byHit.flat()).length === 1 && String([...new Set(found.map(p => p.list).filter(Boolean))]).split(',').length === 1 && found.some(p => p.list)) byHit.splice(0, byHit.length, ...byHit.map((windows, index) => index === byHit.findIndex(some => some.length) ? spans(byHit.flat()) : []));
  const active = byHit.flat(), phaseOf = byHit.flatMap((windows, index) => windows.map(() => index));
  if (spec.active || active.length) move.active = spec.active || active;
  // Every hit, and the phase it is in: as the boxes have them, or where the profile says when it hits.
  const startsAt = index => phases.slice(0, index).reduce((sum, p) => sum + entries[p.action].pose_times.length, 0), placeAt = frame => { let end = 0; return phases.findIndex(p => frame <= (end += entries[p.action].pose_times.length)); };
  const ranges = move.active || [], places = spec.active ? ranges.map(([from]) => placeAt(from)) : phaseOf, nthOf = index => places.slice(0, index + 1).filter(at => at === places[index]).length, isLast = index => nthOf(index) > 1 && places.lastIndexOf(places[index]) === index;
  // (how long a hit holds both of them still: by the row that hits, not by one before it)
  const strikes = index => found[index].windows.length || phases[index].projectiles, stop = [...phaseSpecs.filter((p, i) => strikes(i)), ...phaseSpecs].map(p => p.row && stopTable.get(C(p.row).toLowerCase())).find(value => value !== undefined);
  if ((spec.hitStop ?? stop) !== undefined && !spec.dash) move.hitStop = spec.hitStop ?? stop;
  // An ender's level: when its blows and its shots strike. The written reaction counts from the last of them, for some from the first:
  // the one that is more like the first level's.
  // (a scene that a touch starts, tools/ki2013/scenes.js: the reaction counts from that touch)
  const sceneAt = phaseSpecs.findIndex(p => p.scene), sceneBlow = index => phaseSpecs[places[index]]?.blows?.[nthOf(index) - 1];
  const beats = spec.ladder || sceneAt > 0 ? [...ranges.map(([from]) => from), ...phases.flatMap((p, i) => (p.projectiles || []).map(shot => startsAt(i) + shot.tick))].sort((a, b) => a - b) : [];
  const gap = beats.length > 1 ? beats.at(-1) - beats[0] : 0, reaction = names => Math.max(0, ...names.map(name => firstOf(rowFor(name)?.frame_data?.['Hit Reaction Frames']) || 0)), usual = spec.first ? reaction([spec.first]) : 0, whole = usual && reaction(phaseSpecs.map(p => p.row).filter(Boolean));
  const less = sceneAt > 0 && ranges.length ? Math.max(0, ranges.at(-1)[0] - startsAt(sceneAt)) : whole > gap && Math.abs(whole - gap - usual) < Math.abs(whole - usual) - 2 ? gap : 0;
  const states = phaseSpecs.map(p => p.state ?? spec.state), combo = !states.includes(5) && (!!spec.followUp || states.some(s => s === 2 || s === 3 || s === 4));
  const hit = spec.hit ? {...guardOf(phaseSpecs.map(p => rowFor(p.row))), ...([24, 26, 27, 28, 55].includes(spec.hit.record) ? downOf(Math.max(0, ...phaseSpecs.map(p => firstOf(rowFor(p.row)?.frame_data?.['Hit Reaction Frames']) || 0))) : {}), ...spec.hit} : hitProps(phaseSpecs.map(p => rowFor(p.row)), combo, states.includes(5), less);
  // what one blow takes: the table's row its box names, else the one of the row it is in
  const rowDamage = p => p?.row ? damageTable.get(thingLine(p)) ?? damageTable.get(C(p.row).toLowerCase()) : undefined;
  const blowOf = index => {
   const phase = places[index], boxes = !phases[phase] ? [] : [...blowNames.get(phases[phase].action) || [], ...(spec.tracks && onOpponent.get(phases[phase].action) || []).filter(box => box.blow)], at = ranges[index][0] - startsAt(phase);
   return (boxes.find(box => box.from === at) || boxes.find(box => box.from <= at && box.to >= at))?.blow;
  };
  // (a blow with a line of its own that says 0: it only touches)
  const namedDamage = index => { const name = blowOf(index), own = phaseSpecs[places[index]]?.row; return tableDamage(name) ?? (name && name !== (own && C(own).toLowerCase()) && (harmless.has(name) || harmless.has('(' + name + ')')) ? 0 : undefined); };
  // the table's line of one blow: the one its box names, then the end of its row that has a line of its own, the row's nth, the row itself
  const linesAt = index => {
   const p = phaseSpecs[places[index]], row = p?.row && C(p.row).toLowerCase(), nth = nthOf(index);
   return [sceneBlow(index)?.line, blowOf(index), thingLine(p, nth), ...(row ? [laterLine(tables, row, nth, isLast(index)), row] : [])].filter(Boolean).flatMap(name => [name, '(' + name + ')']).filter(name => tableRows.has(name));
  };
  // (what a catch takes has a line of its own that does not move him: then he flies as the row's line has it)
  const speeds = name => ['out', 'up', 'airOut', 'airUp'].some(key => flightTable.get(name)[key]);
  const lineOf = index => { const names = linesAt(index).filter(name => flightTable.has(name)); return sceneBlow(index) && names.find(speeds) || names[0]; };
  // (the damage of what was thrown right onto him, or of a row's later hit, where it has a line)
  const laterDamage = index => { const p = phaseSpecs[places[index]], nth = nthOf(index); return damageTable.get(thingLine(p, nth)) ?? (p?.row && nth > 1 ? damageTable.get(laterLine(tables, C(p.row).toLowerCase(), nth, isLast(index))) : undefined); };
  let blows = [];
  const holdFor = frames => ({record: 3, level: 'mid', stun: Math.max(40, frames + 12), recordStun: 27, push: 0}), hold = from => holdFor((beats.find(at => at > from) ?? from) - from);
  // ladder: an ender's higher level. Every hit has its own damage, and holds the opponent for the next one until the last ("closes": that is a shot).
  if (spec.ladder && (active.length > 1 || active.length && spec.closes)) {
   // (all in one row: the numbers in their order, where the table has a line for each of them)
   const single = new Set(phaseOf.map(at => phaseSpecs[at].row)).size === 1 && C(phaseSpecs[phaseOf[0]].row).toLowerCase(), own = single && [single, ...[2, 3, 4, 5, 6, 7, 8, 9].map(n => '(' + single + '_atk' + n + ')')].map(name => damageTable.get(name)), inTurn = single && spec.ladder.length === beats.length && spec.ladder.every(value => own.includes(value)) ? spec.ladder : [];
   move.strikes = active.map((range, index) => ({damage: Math.max(1, Math.min(120, Math.round((sceneBlow(index)?.damage ?? inTurn[beats.indexOf(range[0])] ?? namedDamage(index) ?? damageTable.get('(' + C(phaseSpecs[phaseOf[index]].row).toLowerCase() + '_atk' + (index + 1) + ')') ?? (/_end1_/i.test(phaseSpecs[phaseOf[index]].row) && phaseOf.filter(at => at === phaseOf[index]).length > 1 ? spec.ladder[index] : undefined) ?? rowDamage(phaseSpecs[phaseOf[index]]) ?? spec.ladder[index] ?? (harmless.has(C(phaseSpecs[phaseOf[index]].row).toLowerCase()) ? 0 : move.damage)) * damageScale))),
    ...(index < active.length - 1 || spec.closes ? {hit: hold(range[0])} : {})}));
   move.damage = move.strikes.at(-1).damage;
  } else if (spec.ladder?.length) move.damage = Math.min(120, spec.ladder.at(-1));
  // A row's hits can end in a harder one ("(Shago_Shdw_DarkSlide_LastHit)"); several rows each have their own damage.
  else if (profile.modern && ranges.length && !(ranges.length === 1 && (spec.hold || spec.throw)) && !(spec.active && spec.hold) && spec.damage === undefined && !spec.finish) {
   // (a last hit in a row with a line of its own: the endings of other rows do not count, but for those it is a part of)
   const own = phaseSpecs[places.at(-1)], partOf = p => p.row && (p === own || rowDamage(own) === undefined || C(own.row).toLowerCase().startsWith(C(p.row).toLowerCase()));
   const final = [...phaseSpecs].reverse().filter(partOf).map(p => damageTable.get(laterLine(tables, C(p.row).toLowerCase(), ranges.length, true))).find(Boolean);
   const list = ranges.map((range, index) => Math.max(1, Math.min(120, Math.round((sceneBlow(index)?.damage ?? namedDamage(index) ?? laterDamage(index) ?? (ranges.length > 1 && index === ranges.length - 1 && final || rowDamage(phaseSpecs[places[index]]) || damage || 1)) * damageScale * (spec.scale ?? 1)))));
   blows = list;
   if (sceneAt > 0 && list.length > 1) { move.strikes = list.map((value, index) => ({damage: value, ...(index < list.length - 1 ? {hit: hold(ranges[index][0])} : {})})); move.damage = list.at(-1); }
   else if (new Set(list).size > 1) { move.strikes = list.map(value => ({damage: value})); move.damage = Math.max(...list); }
   else move.damage = list[0];
  }
  let late = 0;
  // the table's line of the last blow (its last shot has one of its own)
  const struck = profile.modern ? ranges.map((range, index) => lineOf(index)) : [];
  const struckBy = () => (shooter >= 0 && (!active.length || spec.closes) ? phaseSpecs.flatMap(p => p.projectiles || []).map(shotRow).findLast(name => flightTable.has(name)) : undefined) ?? struck.findLast(Boolean);
  const spare = () => spareOf(phaseSpecs.map(p => rowFor(p.row)), hit, struckBy(), less, states.includes(5), Math.max(ranges.length, ticks.length) > 1);
  // The row of the phase that hits last (or throws the last shot) says when the move is over.
  const shooter = phases.findLastIndex(p => p.projectiles), ticks = shooter < 0 ? [] : phases[shooter].projectiles.map(shot => shot.tick), last = ranges.length && !spec.closes ? places.at(-1) : shooter;
  if (last >= 0 && sceneAt < 0 && !(active.length && shooter >= 0 && !spec.ladder) && move.stance !== 'air' && !spec.airborne && !spec.finish && !spec.dash && !spec.throw && !spec.hold && !spec.thrown && !spec.movement
   && phases.slice(last).every((p, i) => (!p.path || p.slide) && !p.untilLanding && (!i || !p.onHitOnly) && !p.jump && !p.teleport && (!p.zip || spec.tongue) && !p.run && !phaseSpecs[last + i].airborne)) {
   const own = phaseSpecs[last], before = phases.slice(0, last).reduce((sum, p) => sum + entries[p.action].pose_times.length, 0);
   const told = p => rowFor(p?.row)?.frame_data?.['Recovery after Impact Frame'] !== undefined, row = rowFor((told(own) ? own : phaseSpecs.slice(0, last).reverse().find(told))?.row);
   const settle = settleOf(row, move, before - (own.trim ? own.rowFrom || 0 : 0), !ranges.length && ticks.length === 1 ? before + ticks[0] : undefined);
   // (several shots: he waits from the last one as long as the table says, the reaction less the advantage)
   if (settle && ticks.length > 1) settle.at = before + Math.max(...ticks) + (settle.hit ?? firstOf(row.frame_data['Recovery after Impact Frame']));
   // (a level: from its last blow, or from its first where only that fits its rows)
   if (settle && beats.length) {
    const rest = settle.hit ?? firstOf(row.frame_data['Recovery after Impact Frame']), [byFirst, byLast] = [beats[0], beats.at(-1)].map(at => at + rest);
    settle.at = byLast > offset + RESTS && byFirst > beats.at(-1) && byFirst <= offset + RESTS ? byFirst : byLast;
    delete settle.soon;
   }
   // a tongue still pulls him in after a hit
   if (settle && spec.tongue) Object.assign(settle, {at: offset, hit: undefined, block: settle.block ?? firstOf(rowFor(own.row).frame_data['Recovery after Impact Frame'])});
   // (one that counts from the touch: from the first it can have. If it touches nobody he waits the few frames of the written end)
   const until = settle?.soon && settle.at > offset + RESTS ? Math.min(settle.at, Math.max(offset, (active[0]?.[0] ?? before + ticks[0]) + settle.hit)) : settle?.at;
   const short = settle && !spec.tongue && !phaseSpecs.some(p => p.ride) ? Math.max(0, until - offset) : 0;
   if (short > RESTS) late = giveUp(short, toldOf(row).impact + 3 < row.frames ? spare() : {});
   const at = !short ? Math.min(settle?.at, offset) : until - late;
   if (settle && (at !== offset || settle.hit || settle.block)) move.settle = {...settle, at, ...(at > offset ? {rest: true} : {})};
  }
  // A ball in flight cannot stop short: what is left of it goes by faster instead.
  else if (last >= 0 && active.length && spec.keepOnLanding && !spec.finish && phases.slice(last).some(p => p.path && !p.slide)) {
   const told = [...phaseSpecs.slice(0, last + 1)].reverse().map(p => rowFor(p.row)?.frame_data).find(d => firstOf(d?.['Frame Advantage on Hit']) !== undefined);
   if (told) {
    const wait = (reaction, advantage) => { const n = firstOf(told[reaction]) - firstOf(told[advantage]); return n > 0 ? Math.min(120, n) : undefined; };
    move.settle = {at: offset, rush: true, hit: wait('Hit Reaction Frames', 'Frame Advantage on Hit'), block: wait('Block Reaction Frames', 'Frame Advantage on Block')};
    for (const key of ['hit', 'block']) if (move.settle[key] === undefined) delete move.settle[key];
   }
  }
  // (a guarded move that would hold him past the end of its clip: a few frames he waits as well, else the guard gives up what is missing)
  const over = key => {
   const n = move.settle?.[key];
   if (!n || !active.length || move.settle.soon) return late;
   const more = Math.max(0, active.at(-1)[0] + n - offset);
   if (move.settle.rush) return more;   // (he is in his ball and cannot wait)
   const give = more > RESTS ? giveUp(more, {[key]: spare()[key]}) : 0;
   if (give) move.settle[key] = n - give;
   if (more > give) move.settle.rest = true;
   return give;
  }, lateHit = over('hit'), lateBlock = over('block');
  // Combo moves push the victim back less so the next hit still reaches ("comboPush", default 0.3).
  if (hit) move.hit = combo && !spec.hit ? {...hit, push: profile.comboPush ?? 0.3} : hit;
  // Its clip is over long before the game's recovery is: the reaction gives up what is missing, so the advantage is the game's.
  // guardLess: the same for a move whose landing is shorter here.
  if (spec.guardLess && move.hit?.block) move.hit = {...move.hit, block: Math.max(4, move.hit.block - spec.guardLess)};
  if ((lateHit || lateBlock) && move.hit) {
   const apart = Math.max(0, ...active.map((range, i) => i ? range[0] - active[i - 1][0] : 0)) + 4, less = value => Math.max(6, apart, value - lateHit);
   move.hit = {...move.hit, ...(move.hit.stun ? {stun: Math.min(move.hit.stun, less(move.hit.stun))} : {}), ...(move.hit.block ? {block: Math.max(4, move.hit.block - lateBlock)} : {}), ...(move.hit.down ? {down: less(move.hit.down)} : {})};
  }
  if (profile.modern) Object.assign(move, ruleProps(spec, phaseSpecs.map(p => rowFor(p.row)).filter(Boolean), move, combo));
  // (a profile that says how each hit holds him need not say what it takes: the table does)
  if (spec.strikes) move.strikes = spec.strikes.map((strike, i) => ({...strike, damage: strike.damage ?? blows[i] ?? move.damage}));
  const rival = profile.modern && move.hit && !move.hold && !spec.finish && spec.versus !== false ? versusHit(phaseSpecs.map(p => rowFor(p.row)), move.hit, struckBy(), less, states.includes(5)) : undefined;
  if (rival) {
   // (its whole length: the engine's own limit is 200)
   Object.defineProperty(rival, 'full', {enumerable: false});
   if (lateHit) for (const key of ['stun', 'down']) if (rival.hit[key]) rival.hit[key] = Math.min(200, Math.max(6, rival.full - lateHit));
   // (what is left is too short to have been on the ground: he stays on his feet)
   if (lateHit && rival.hit.down < AIRBORNE) { const {down, ...rest} = rival.hit; rival.hit = {...rest, record: RECORDS.heavy[0], stun: down, recordStun: RECORDS.heavy[1]}; delete rival.hard; }
   const guarded = guardAgainst(phaseSpecs.map(p => rowFor(p.row)));
   if (guarded && rival.hit.block) rival.hit.block = Math.min(120, Math.max(4, guarded - lateBlock - (spec.guardLess || 0)));
   if (rival.hit.stun) rival.hit.stun += spec.reelMore || 0;   // its landing is longer here than there
   if (move.stagger && !rival.stagger && !/^(3|5|10)$/.test(rival.hit.record)) rival.stagger = 0;
   // (a move that hits with what it throws: its last shot does this to him, unless it does already)
   const shot = phases.flatMap(p => p.projectiles || []).at(-1)?.hit, does = shot && !active.length ? [shot] : shot ? [move.hit, shot] : [move.hit], sum = ({record, stun, down, block}, stagger) => JSON.stringify([record, stun, down, block, stagger || 0]);
   if (does.some(other => sum(other, move.stagger) !== sum(rival.hit, rival.stagger))) move.versus = {...rival, ...(spec.versus || {})};
  }
  // Who was thrown can act the written number of frames after the one who threw him. Too short a time to have been on the ground: he stays on his feet.
  if (profile.modern && spec.thrown && move.hit && move.active?.length) {
   if (spec.thrown.guess) unsure(spec, 'how long he lies after the grab');
   const {gain, hard = false, launch, stands} = spec.thrown, left = Math.max(1, Math.min(200, offset - move.active.at(-1)[0] + gain));
   // (at the speeds of the last blow's own line, where the table has them: the hold's boxes name it, or its row, or all of his throws share one)
   const line = phaseSpecs.some(p => p.blows) ? struck.findLast(Boolean) : phaseSpecs.map(p => rowFor(p.row)).filter(Boolean).reverse().flatMap(row => { const own = row.move.toLowerCase(), boxes = attached(row).filter(box => box.kind === 'hit' && box.blow).sort((a, b) => b.from - a.from).map(box => box.blow); return [...boxes, ...[6, 5, 4, 3, 2].map(n => laterLine(tables, own, n, true)), own, own.replace(/_[^_]*$/, '') + '_dmg', own.replace(/(_ga_throw)[fb]$/, '$1'), own.replace(/(_ga_throw)[fb]$/, '$1_dmg')]; }).filter(Boolean).flatMap(name => ['(' + name + ')', name]).find(name => flightTable.has(name)), {up = 0} = flightTable.get(line) || {};
   const falls = launch || up > 0 && left - flightTime(up) >= AIRBORNE;
   move.versus = {...(hard || falls || !stands && left >= AIRBORNE ? {hit: {record: falls ? RECORDS.launch[0][1] : RECORDS.bounce, level: 'mid', down: left}, hard} : {hit: {record: RECORDS.heavy[0], level: 'mid', stun: left, recordStun: RECORDS.heavy[1], push: 0}, hard: false}), ...(line ? {flight: flightOf(line)} : {})};
  }
  // Combo meter (KV): each hit adds its row's ComboStunEntry value (ground, or air on an airborne victim); "kv" overrides. The shadow meter
  // goes by its row too. A move that hits with its shots, or with what it sends right onto him, has them in the lines of those.
  const sent = [...phaseSpecs.map(p => thingLine(p)), ...(active.length || spec.active ? [] : phaseSpecs.flatMap(p => (p.projectiles || []).map(shotRow)))].filter(name => name && damageTable.has(name));
  const lines = [...sent, ...phaseSpecs.map(p => rowFor(p.row)?.move.toLowerCase()), ...phaseSpecs.flatMap(p => (p.projectiles || []).map(shotRow))].filter(Boolean);
  const kv = spec.kv ? {ground: spec.kv.ground, air: spec.kv.air} : lines.map(kvOf).find(Boolean);
  if (kv) move.kv = kv;
  // (a line without an entry, a shadow move or an ender, adds nothing in that game)
  else if (profile.modern && comboStunTable && lines.length && !spec.finish) move.versus = {...move.versus, kv: {ground: 0, air: 0}};
  else if (comboStunTable && (hit || phases.some(p => p.projectiles)) && !states.includes(5)) noMeter.push(spec.name);
  if (profile.meter) {
   const meterCost = spec.meterCost ?? (lines.map(costOf).find(Boolean) || 0), gain = spec.meterGain ?? lines.map(gainOf).find(Boolean);
   if (meterCost) move.meterCost = meterCost;
   if (gain) move.meterGain = gain;
  }
  // the start of a shadow move: everything stands still for it, and no number in that game's tables counts those frames
  const started = profile.modern && !spec.finish ? phaseSpecs.findIndex((p, i) => !SHADOW_START.test(p.row || '') || p.rowFrom || entries[phases[i].action].pose_times.length > FLASH || strikes(i)) : 0;
  if (started > 0) move.flash = phases.slice(0, started).reduce((sum, p) => sum + entries[p.action].pose_times.length, 0);
  // where each of its blows sends somebody from that game
  if (profile.modern && move.hit && !move.hold && !spec.finish && !spec.tongue && move.active?.length && !(spec.active && spec.hit)) {
   const last = struck.findLast(Boolean), told = struck.map(line => flightOf(line, line === last && rival?.hit.down ? rival.full : 0)), flights = told.map((flight, i) => flight ?? told.slice(0, i).findLast(Boolean) ?? told.find(Boolean));
   // (a part that gives way once it has hit takes its other frames along)
   ranges.slice(1).forEach(([next], i) => {
    if (!flights[i]) return;
    const from = ranges[i][0], frames = next - from - (phases[places[i]].endOnHit && places[i + 1] > places[i] ? startsAt(places[i] + 1) - 1 - from : 0), {up, airUp, float} = flights[i];
    flights[i] = {...flights[i], up: upFor(up, float, frames), airUp: upFor(airUp, float, frames)};
   });
   if (flights[0]) {
    move.versus = {...move.versus, flight: flights.at(-1)};
    if (flights.some(flight => JSON.stringify(flight) !== JSON.stringify(flights[0]))) { move.versus.flights = flights; move.strikes ||= move.active.map(() => ({damage: move.damage})); }
   }
  }
  const chip = profile.modern && !spec.finish && (sent.length ? sent : lines).map(line => chipTable.get(line)).find(Boolean), extra = lines.map(line => instinctBonus.damage.get(line)).find(Boolean);
  if (chip) move.versus = {...move.versus, chip: Math.max(1, Math.round(chip * damageScale))};
  if (extra && !spec.finish) move.instinctDamage = Math.max(1, Math.round(extra * damageScale));
  if (profile.modern && ranges.length && !(spec.active && (spec.strikes || spec.hold)) && !spec.finish) eachHit(move, spec, ranges.map((range, index) => linesAt(index)));
  // A blow that only comes when the one before has landed ("onHitOnly"): that one holds him until then, where the move's own reaction would be over.
  // (one that ends in a knockdown says no such time: its other blows hold him for twice the longest stun)
  if (move.hit && !spec.ladder && !spec.active && sceneAt < 0) ranges.slice(1).forEach(([next], index) => {
   const between = phases.slice(places[index], places[index + 1]), frames = next - ranges[index][0];
   if (!phases[places[index + 1]].onHitOnly || !between.length || between.some(p => p.endOnHit) || frames < (move.hit.stun ?? RECORDS.heavy[1] * 2) || move.strikes?.[index].hit) return;
   move.strikes ||= ranges.map(() => ({damage: move.damage}));
   move.strikes[index].hit = holdFor(frames);
  });
  if (ranges.length && phaseSpecs.some(p => p.row && borrowed.has(C(p.row).toLowerCase()))) unsure(spec, 'what its hit does (as another form of the move)');
  if (ranges.length && phaseSpecs.some(p => unsized(rowFor(p.row)))) unsure(spec, 'how wide its blow is');
  // how far it reaches: the drawing step, which knows where his boxes are, makes it so (tools/ki2013/travel.js)
  if (profile.modern && active.length && move.stance !== 'air' && spec.free !== false && !states.includes(5) && !spec.active && !spec.close && !phases.some(p => p.projectiles) && !['linker', 'airborne', 'finish', 'dash', 'movement', 'throw', 'hold', 'tracks', 'followUp', 'tongue'].some(key => spec[key])) {
   const before = phases.slice(0, phaseOf[0] + 1), row = phaseSpecs.map(p => p.row && C(p.row).toLowerCase()).find(name => name && farOf(name, rangeTable, sentOut(rowFor(name)))), far = row && farOf(row, rangeTable);
   if (far && !before.some((p, i) => p.jump || p.teleport || p.zip || p.run || p.ride || p.fall || p.untilLanding || p.path && !p.slide || phaseSpecs[i].airborne)) move.reach = {far: Math.round((far - BODY) * pixelsPerMetre), ...(NORMAL.test(row) ? {box: true} : {})};
  }
  origins.set(spec.name, phaseSpecs.map(p => ({row: p.row ? C(p.row) : null, from: p.trim ? p.rowFrom || 0 : 0, ...(p.trim || p.frames || p.clipFrames || p.hits ? {clipped: true} : {}), ...(spec.scale ? {scaled: spec.scale} : {}), ...(p.scene ? {scene: true} : {}), ...(p.blows?.[0]?.line ? {line: p.blows[0].line} : {})})));
  if (spec.unverified) unverified.push(spec.name + ' = ' + spec.input.join(' '));
  // (what the table tells the reach of goes as far as that needs)
  if (!move.reach && (turned.has(spec.name) || phaseSpecs.some((p, i) => p.lunge && phases[i].velocityX === 'auto' && onTheSpot(phases[i].action)))) unsure(spec, 'how far it carries him');
  if (spec.clipGuess) guessed.push(spec.name + ' uses ' + (spec.clip || phaseSpecs.map(p => p.clip).filter(Boolean).join(' + ') || 'its row clip'));
  if (spec.linker) moves.push({...move, cancel: {state: 2, minFrame: linkerFrame}});
  else {
   if (spec.free !== false || spec.followUp) moves.push(move);
   const from = spec.cancelMinFrame ?? (spec.onHit ? 1 : minFrame);
   for (const state of spec.cancelFrom || []) moves.push({...move, cancel: {state, minFrame: from, ...(spec.onHit ? {onHit: true} : {})}});
  }
 }
 reachable(moves, profile, log);
 let instinct;
 if (profile.instinct) {
  const {pose, ...rest} = profile.instinct;
  instinct = {...(instinctBonus.stun ? {stun: instinctBonus.stun, kv: Math.round(instinctBonus.kv * 100) / 100} : {}), ...rest, action: action({...pose, sounds: true}, {pose: true})};
 }
 const own = new Map(moves.map(move => [move, structuredClone([move.damage, move.strikes?.map(strike => strike.damage), move.phases.flatMap(phase => phase.projectiles || []).map(shot => shot.damage)])]));
 pace(moves);
 // Among fighters of that game the damage is the game's: what pace raises for the KI2 cast is raised only there.
 if (profile.modern) for (const move of moves) {
  const [damage, strikes, shots] = own.get(move), ratio = move.counterHit?.ratio;
  if (strikes ? strikes.some((value, i) => value !== move.strikes[i].damage) : damage !== move.damage) {
   move.versus = {...move.versus, ...(strikes ? {damages: strikes} : {damage})};
   if (ratio) move.versus.counterHit = {damage: Math.min(120, Math.max((strikes?.[0] ?? damage) + 1, Math.round((strikes?.[0] ?? damage) * ratio))), stun: move.counterHit.stun};
  }
  move.phases.flatMap(phase => phase.projectiles || []).forEach((shot, i) => { if (shot.damage !== shots[i]) shot.versus = {...shot.versus, damage: shots[i]}; });
 }
 for (const move of moves) if (move.counterHit?.ratio) move.counterHit = {damage: Math.min(120, Math.max((move.strikes?.[0].damage ?? move.damage) + 1, Math.round((move.strikes?.[0].damage ?? move.damage) * move.counterHit.ratio))), stun: move.counterHit.stun};
 // the game refuses two moves with one input: the first one keeps it
 const inputs = new Map(), dropped = [];
 for (const move of [...moves]) if (!move.followUp) {
  const key = JSON.stringify([move.stance, move.maxDistance ?? null, move.cancel ?? null, move.input, move.role || !!move.throw, move.after, move.mode, move.needs, move.spends]);
  if (!inputs.has(key)) { inputs.set(key, move.name); continue; }
  moves.splice(moves.indexOf(move), 1);
  if (!dropped.some(({name}) => name === move.name)) dropped.push({name: move.name, reason: 'same input as ' + inputs.get(key)});
 }
 const blends = profile.smooth ? smooth(entries, poses, reactions, moves) : [];
 const map = validateAnimationMap({entries}, clips);
 const config = {fighter: {id: profile.id || 'ultimate_' + source.name.toLowerCase() + '_standalone', name: profile.name || source.name, standalone: true, ...(profile.origin ? {origin: profile.origin} : {}), ...(profile.level ? {audioCueGain: 1} : {}),
  model: {presentation: {stripHorizontalMotion: true, motionBone: profile.motionBone || 'S_XForm', rotationY: profile.rotationY ?? 90, scale: profile.scale ?? 1, airAnimations: airborne}}}};
 writeJSON(path.join(out, 'fighter.json'), config);
 writeJSON(path.join(out, 'animations.json'), map);
 // (what has no line in the game's meter table gives nothing)
 const meterData = profile.meter ? {meter: profile.meter, ...(shadowMeter ? {meterGainDefaults: {hit: 0, block: 0, hurt: 0, guard: 0}} : profile.meterGainDefaults ? {meterGainDefaults: profile.meterGainDefaults} : {}), ...(Number.isFinite(profile.meterGainOnDamage) ? {meterGainOnDamage: profile.meterGainOnDamage} : {})} : {};
 const pack = {version: 1, poses, ...(profile.jump ? {jump: profile.jump} : {}), ...Object.fromEntries(['airJumps', 'modes', 'stock'].filter(key => profile[key] !== undefined).map(key => [key, profile[key]])),
  reactions, moves, ...(instinct ? {instinct} : {}), ...(blends.length ? {blends} : {}), ...meterData};
 dropped.push(...leaveOut(pack, map.entries));
 for (const {name, reason} of dropped) log.push('Skipped ' + name + ': ' + reason);
 writeJSON(path.join(out, 'moves.json'), pack);
 impactCues();
 const seen = new Set(), uniqueCues = cues.filter(c => { const k = JSON.stringify(c); return !seen.has(k) && seen.add(k); });
 if (uniqueCues.length) {
  if (profile.level) levelClips(out, uniqueCues, mixes);
  packClips(out, uniqueCues);
  writeJSON(path.join(out, 'audio-cues.json'), {version: 1, cues: uniqueCues});
  importAudioCues(path.join(out, 'audio-cues.json'), map);
 }
 // (a bank reader that can say why an event is silent does)
 const silent = new Map();
 for (const [event, why = 'no WAV in ' + (source.bank ? path.basename(source.bank) : 'the character bank') + ' (shared banks)'] of [...missingEvents].sort()) silent.set(why, [...silent.get(why) || [], event]);
 for (const [why, events] of silent) log.push('Sound events with ' + (/^no /.test(why) ? '' : 'no sound, ') + why + ': ' + events.join(', '));
 if (missingBones.size) log.push('Hitboxes on parts this model does not have (left out, or on the nearest part where the blow has no other): ' + [...missingBones].sort().join(', '));
 if (unverified.length) log.push('Unverified inputs (edit the profile if they differ): ' + unverified.join('; '));
 if (!comboStunTable) log.push('No gameinfo/scriptdata/defaultcombostun.xml: the combo limit uses the KI2 per-hit costs.');
 else if (noMeter.length) log.push('No combo meter entry (KI2 per-hit cost instead): ' + [...new Set(noMeter)].join('; '));
 if (!impacts) log.push('No gameinfo/impacteffects: his blows and his guard have no sound of their own.');
 if (profile.meter && !shadowMeter) log.push('No gameinfo/shadowmeter.xml: what hits give the shadow meter is an estimate.');
 if (noGain.size) log.push('Shadow meter gain entries without a value (defaults used): ' + [...noGain].sort().join(', '));
 if (reactionFallbacks.length) log.push('Reaction stand-ins (no matching clip in the export): ' + reactionFallbacks.join('; '));
if (guessed.length) log.push('Clip chosen without an export link: ' + guessed.join('; '));
 bank.close(log);
 return {config, entries: entries.length, moves: pack.moves.length, cues: uniqueCues.length, clips: copied.size, log, dropped, origins, damageScale};
}

// The export's clips are recorded at full level; the game turns them down in its mix (a voice by 13 dB, a kick by 12). Each
// clip gets its own mix volume, then all of them together move to the loudness of Sadira Standalone, whose sounds were set by
// ear beside the arcade fighters: nine cues in ten below -12 dB over their loudest 400 ms, none above -9 dB.
const LEVEL = {most: -12.1, top: -9};
function readWave(file) {
 const bytes = fs.readFileSync(file);
 let channels, rate, data;
 for (let p = 12; p + 8 <= bytes.length;) {
  const tag = bytes.toString('latin1', p, p + 4), size = Math.min(bytes.readUInt32LE(p + 4), bytes.length - p - 8);
  if (tag === 'fmt ') {
   if (![1, 0xFFFE].includes(bytes.readUInt16LE(p + 8)) || bytes.readUInt16LE(p + 22) !== 16) return null;
   channels = bytes.readUInt16LE(p + 10); rate = bytes.readUInt32LE(p + 12);
  } else if (tag === 'data') data = [p + 8, size - size % 2];
  p += 8 + size + (size & 1);
 }
 return channels && data ? {bytes, channels, rate, start: data[0], size: data[1]} : null;
}
function loudness({bytes, channels, rate, start, size}) {
 const count = Math.floor(size / 2 / channels), window = Math.round(rate * .4), power = new Float64Array(count + 1);
 for (let i = 0; i < count; i++) {
  let sum = 0;
  for (let c = 0; c < channels; c++) sum += bytes.readInt16LE(start + (i * channels + c) * 2);
  power[i + 1] = power[i] + (sum / channels / 32768) ** 2;
 }
 let most = count <= window ? power[count] : 0;
 for (let i = window; i <= count; i++) most = Math.max(most, power[i] - power[i - window]);
 return 10 * Math.log10(most / window + 1e-9);
}
function levelClips(out, cues, mixes) {
 const waves = new Map();
 for (const [clip, mix] of mixes) { const wave = readWave(path.join(out, clip)); if (wave) waves.set(clip, {wave, level: loudness(wave) + mix, mix}); }
 const levels = cues.filter(cue => !/^(impact|guard):/.test(cue.as || cue.move)).map(cue => waves.get(cue.clip)?.level)   // (blows that land are not in the measure, which was set without them)
 .filter(Number.isFinite).sort((a, b) => a - b);
 if (!levels.length) return;
 const shift = LEVEL.most - levels[Math.floor((levels.length - 1) * .9)];
 for (const [clip, {wave, level, mix}] of waves) {
  const {bytes, start, size} = wave;
  let peak = 1;
  for (let p = start; p < start + size; p += 2) peak = Math.max(peak, Math.abs(bytes.readInt16LE(p)));
  const gain = Math.min(10 ** ((mix + shift + Math.min(0, LEVEL.top - level - shift)) / 20), 32000 / peak);
  for (let p = start; p < start + size; p += 2) bytes.writeInt16LE(Math.round(bytes.readInt16LE(p) * gain), p);
  fs.writeFileSync(path.join(out, clip), bytes);
 }
}

// The clips of the cues as FLAC, which is the same sound at half the size (one that is no plain 16-bit WAV stays as it is).
function packClips(out, cues) {
 const packed = new Map();
 for (const cue of cues) {
  if (!packed.has(cue.clip)) {
   const file = path.join(out, cue.clip);
   let sound;
   try { sound = decodeWem(fs.readFileSync(file)); } catch { /* another kind of WAV */ }
   const small = sound && sound.channels <= 2 && sound.data.length ? cue.clip.replace(/\.wav$/, '.flac') : cue.clip;
   if (small !== cue.clip) { fs.writeFileSync(path.join(out, small), writeFlac(sound)); fs.rmSync(file); }
   packed.set(cue.clip, small);
  }
  cue.clip = packed.get(cue.clip);
 }
}

// Drawn in-between frames, so a change of animation does not snap. A game plays 3D clips over each other for a few frames;
// a sprite pack needs those pictures drawn. Two kinds, both made by the bake from the posed model:
//  - "blend" entries, from the end of a move (or a stance) into the next stance, shown before that stance's own frames;
//  - "ease" on a move's own first frames (before it can hit), from the stance, or from the phase before.
// The lengths are ours: the export has no blend times.
function smooth(entries, poses, reactions, moves) {
 const blends = [], count = number => entries[number].pose_times.length, idle = 0;
 const add = (from, frame, to, frames) => {
  if (from === undefined || to === undefined || from === to) return;
  const number = 1000 + blends.length, target = 1 + frames % count(to);
  entries.push({key: 'main:' + number + ':0', action: entries[to].action, pose_times: Array(frames).fill(0), airAction: number, hitboxes: [],
   blend: {from: [entries[from].key, frame], to: [entries[to].key, target]}});
  blends.push({from, frame, to, action: number});
 };
 const {walk, back, crouch, block, crouchBlock} = poses, total = entries.length;
 const quarters = number => [0, 1, 2, 3].map(k => 1 + Math.floor(k * count(number) / 4));
 for (const stride of new Set([walk, back].filter(Number.isInteger))) {
  add(idle, 1, stride, 5);
  for (const frame of quarters(stride)) { add(stride, frame, idle, 6); add(stride, frame, crouch, 4); }
 }
 add(idle, 1, crouch, 4); add(crouch, 1, idle, 5);
 for (const stride of new Set([walk, back].filter(Number.isInteger))) add(crouch, 1, stride, 5);
 add(idle, 1, block, 2); add(back, 1, block, 2); add(block, block === undefined ? 1 : count(block), idle, 5);
 add(crouch, 1, crouchBlock, 2); add(crouchBlock, crouchBlock === undefined ? 1 : count(crouchBlock), crouch, 4);
 for (const land of new Set([poses.land, poses.landForward, poses.landBack].filter(Number.isInteger))) add(land, count(land), idle, 5);
 for (const reaction of new Map(reactions.filter(r => !r.loop).map(r => [r.action, r])).values()) add(reaction.action, count(reaction.action), idle, 5);
 const ended = new Set(), before = new Map(), clash = new Set();
 for (const move of moves) {
  const last = move.phases.at(-1).action;
  if (move.stance === 'air') for (const jump of new Set([poses.jump, poses.jumpForward, poses.jumpBack].filter(Number.isInteger))) {
   if (!ended.has(last + '>' + jump)) { ended.add(last + '>' + jump); add(last, count(last), jump, 4); }
  } else for (const to of [move.stance === 'crouch' ? crouch ?? idle : idle, ...(move.stance === 'crouch' ? [idle] : [])]) if (!ended.has(last + '>' + to)) {
   ended.add(last + '>' + to); add(last, count(last), to, 6);
  }
  // what comes right before each of the move's phases
  let offset = 0;
  for (const [index, phase] of move.phases.entries()) {
   const stance = move.cancel ? null : move.stance === 'air' ? poses.jump : move.stance === 'crouch' ? crouch : idle;
   const previous = index ? move.phases[index - 1].action : stance, frame = index ? count(previous) : move.stance === 'air' ? Math.min(12, previous === undefined || previous === null ? 1 : count(previous)) : 1;
   const first = Math.min(count(phase.action) + 1, ...(move.active || []).filter(([, end]) => end > offset).map(([start]) => start - offset));
   offset += count(phase.action);
   if (previous === null || previous === undefined || entries[previous].synthetic || entries[phase.action].synthetic) continue;
   const wish = {from: [entries[previous].key, frame], frames: Math.min(3, first - 1)}, known = before.get(phase.action);
   if (known && JSON.stringify(known.from) !== JSON.stringify(wish.from)) clash.add(phase.action);
   else before.set(phase.action, known ? {...wish, frames: Math.min(known.frames, wish.frames)} : wish);
  }
 }
 for (const [number, ease] of before) if (!clash.has(number) && ease.frames >= 1 && number < total) entries[number].ease = ease;
 return blends;
}

if (require.main === module) {
 try {
  const args = process.argv.slice(2), options = {}, positional = [];
  for (let i = 0; i < args.length; i++) {
   if (['--profile', '--out', '--bake'].includes(args[i])) { if (!args[i + 1]) throw Error(args[i] + ' needs a value.'); options[args[i]] = args[++i]; }
   else positional.push(args[i]);
  }
  const folder = positional[0];
  if (!folder) throw Error('Usage: node tools/import-ki2013-standalone.js "<export folder>" [--profile <file>] [--out <folder>] [--bake <pack folder>]');
  const source = findExport(path.resolve(folder));
  const profileFile = path.resolve(options['--profile'] || path.join(__dirname, 'ki2013', source.name.toLowerCase() + '-standalone.json'));
  if (!fs.existsSync(profileFile)) throw Error('No standalone profile ' + profileFile + '. Copy tools/ki2013/sadira-standalone.json and edit its rows and inputs.');
  const out = path.resolve(options['--out'] || path.join(folder, 'ultimate-standalone'));
  if (fs.existsSync(out)) {
   const own = new Set(['fighter.json', 'animations.json', 'moves.json', 'audio-cues.json', 'audio', 'model.glb']);
   if (!fs.readdirSync(out).every(f => own.has(f))) throw Error('The output folder has other files; choose an empty or new --out folder: ' + out);
   fs.rmSync(out, {recursive: true});
  }
  fs.mkdirSync(out, {recursive: true});
  const result = build(source, readJSON(profileFile), out);
  for (const line of result.log) console.log('Note: ' + line);
  console.log(`${source.name}: ${result.entries} animations, ${result.moves} moves, ${result.cues} sound cues (${result.clips} WAVs). Output: ${out}`);
  if (options['--bake']) {
   if (!source.portrait) throw Error('Add a portrait named ' + source.name + '.png next to the GLB to bake.');
   const fixed = path.join(out, 'model.glb'), model = repairShiftedClips(source.glb, fixed, console.log).length ? fixed : source.glb;
   const run = spawnSync(process.execPath, [path.join(__dirname, 'bake-santa-jago-sprites.js'), '--custom', path.join(out, 'fighter.json'), model,
    path.join(out, 'animations.json'), source.portrait, options['--bake'], path.join(out, 'moves.json'), ...(result.cues ? ['--audio-cues', path.join(out, 'audio-cues.json')] : [])], {stdio: 'inherit'});
   if (run.status !== 0) throw Error('The bake failed.');
  }
 } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {build, hitboxes, trackedBox, reachable, leaveOut, findBone, standIn, levelClips, readWave, loudness};
