'use strict';
// A grab that links or ends a combo: in the game its touch starts a scene with the opponent in hand, a row of its own ("End1_GA_X", "GA_End1_X"),
// and most of the harm is done there. That the scene belongs to the touch is in the frame data: the recovery it tells is as long as the scene, or
// more hits are told than the touch makes. Where no damage is told at all, the attack table has a line for the scene.
// Here the touch holds the opponent and gives way to the scene, and the scene's blows follow. What they take is in the attack table; when they land
// only the sounds of the row tell, and is named as an estimate. Nothing in here knows a fighter.
const {framesOf, heardIn, rangesOf, toldOf, similar} = require('./rows');
const {doesOf} = require('./phases');

const LONGER = 10, NEAR = 20;       // how much longer than its row the told recovery has to be, and how close to the scene's length
const FROM = .35, UNTIL = .75;   // without sounds the blows are spread over this part of the scene
const HOLD = {record:3, level:'mid', recordStun:27, push:0};
const sum = list => list.reduce((total,value) => total + value,0), first = value => { const n = parseFloat(String(value ?? '').split(',')[0]); return Number.isFinite(n) ? n : null; };

// {rows, find (a row by its name), attacks (the frames a row hits on), lengths (of the clips), damage (the attack table: line -> damage), build () -> the builder of phases.js}
module.exports = function scenes(profile, {rows, find, attacks, lengths, damage, build}) {
 const lengthOf = phase => phase.frames || find(phase.row || '')?.frames || 0;
 // the row's blows that fall into the part of it a phase shows
 const strikesOf = phase => { const row = phase.row && find(phase.row), from = phase.rowFrom || 0; return row && !phase.boxes ? rangesOf([...attacks(row)].sort((a,b) => a - b)).filter(([at]) => at > from && at <= from + lengthOf(phase)) : []; };
 const lineOf = name => { const key = name.toLowerCase(); return [key,'(' + key + ')'].find(line => damage?.has(line)); };
 const own = name => /^([^_]+)_((?:Shdw_)?(?:End\d?|Lnk))_(.+?)(?:_(?:Atk\d*|Grab|Start|Attempt))*$/i.exec(name);
 // The rows a scene may have for a touch, the level's own first.
 function sceneOf(touch) {
  const [,who,kind,core] = own(touch.move) || [];
  if (!core) return null;
  const kinds = [kind,...(/End[2-4]$/i.test(kind) ? [kind.replace(/\d$/,'1'),kind.replace(/\d$/,'')] : [])], shadow = /^Shdw_/i.test(kind);
  const names = [...kinds.flatMap(one => [one + '_GA_' + core,'GA_' + one + '_' + core,'GA_' + core + '_' + one]),...(shadow ? ['GA_Shdw_' + core,'GA_' + core + '_Shdw'] : /Lnk/i.test(kind) ? ['GA_' + core] : [])];
  return names.map(name => find(who + '_' + name)).find(row => row?.frames >= LONGER) || null;
 }
 // The lines of the attack table that are the scene's: its own name, and what goes on after it ("(End1_GA_X_Kick)"). A level without any has the first one's.
 function linesOf(scene) {
  for (const name of new Set([scene.move,scene.move.replace(/_End[2-4](?=_|$)/i,'_End1')])) {
   const key = name.toLowerCase(), found = [...damage?.keys() || []].filter(line => { const plain = line.replace(/[()]/g,''); return plain === key || plain.startsWith(key + '_') && !find(plain); });
   if (found.length) return found;
  }
  return [];
 }
 // [{line, damage}] of what the scene does to him. told: the numbers of the frame data that are left for it, done: what the touch takes itself
 function blowsOf(scene, touch, left) {
  const lines = linesOf(scene).filter(line => damage.get(line) > 0), windows = rangesOf(framesOf(scene,'hit'));
  if (windows.length && left.length === windows.length) return left.map(value => ({damage:value}));
  if (lines.length) return lines.map(line => ({line, damage:damage.get(line)}));
  const more = sum(left);
  if (!(more > 0)) return [];
  // ("(X_Dmg)" 18 for 36: two of them)
  const core = own(touch.move)[3], each = [...damage || []].find(([line,value]) => /(?:dmg|damage)\)$/i.test(line) && value > 1 && more % value === 0 && more / value <= 6 && similar(line.replace(/[()]|dmg|damage|shdw|shadow|_/gi,''),core.toLowerCase().replace(/_/g,'')) >= .5);
  return each ? Array.from({length:more / each[1]},() => ({line:each[0], damage:each[1]})) : [{damage:more}];
 }
 // when they land, as frames of the scene: its own boxes, the sounds of blows, or spread, the last one when he meets the ground (phases.js: landsAt)
 function timesOf(scene, count) {
  const windows = rangesOf(framesOf(scene,'hit')).map(([from]) => from);
  if (windows.length === count) return windows;
  const heard = heardIn(scene).blows;
  if (heard.length >= count) return heard.slice(-count);
  const ticks = Array.from({length:count},(_, n) => Math.round(scene.frames * (count > 1 ? FROM + (UNTIL - FROM) * n / (count - 1) : UNTIL))), met = !windows.length && build().landsAt(scene,scene.frames);
  return met > (ticks.at(-2) || 0) ? [...ticks.slice(0,-1),met] : ticks;
 }

 for (const move of profile.moves) {
  if (!['Enders','Linkers'].includes(move.category) || move.throw || move.hold || move.airborne || !move.phases?.length || move.phases.some(phase => phase.boxes || phase.projectiles?.length || phase.onHitOnly)) continue;
  const at = move.phases.findLastIndex(phase => strikesOf(phase).length);
  if (at < 0) continue;
  const phase = move.phases[at], touch = find(phase.row), scene = sceneOf(touch);
  // (some levels have one between their blows already, levels.js)
  if (!scene || move.phases.some(one => one.row === scene.move)) continue;
  const told = toldOf(touch), made = sum(move.phases.slice(0,at + 1).map(one => strikesOf(one).length)), last = strikesOf(phase).at(-1)[0], ender = move.category === 'Enders';
  const long = told.rest >= touch.frames - last + LONGER && Math.abs(told.rest - scene.frames) <= NEAR, windows = rangesOf(framesOf(scene,'hit')).length, more = windows && told.damages.length === made + windows, silent = !told.damages.length && linesOf(scene).length > 0;
  if (!long && !more && !silent) continue;
  const shown = build().holdOf(scene);
  if (!shown) continue;
  // (what goes on after the told recovery belongs to the special with this name)
  let length = 0;
  const pieces = shown.phases.filter(one => { const from = length; length += lengthOf(one); return !from || !long || from < told.rest - 4; });
  // ("End_X_Grab": a grab every level has, between its last blow and the scene)
  const [,who,kind,core] = own(touch.move), grab = silent && /End/i.test(kind) && !/^Shdw/i.test(kind) && find(who + '_End_' + core + '_Grab'), takes = grab && grab !== touch && doesOf(grab) === 'hit' ? build().moveOf(grab.move,{}) : null;
  // What the touch takes by its own line, and what is told beyond it. A touch that does everything by its line shares it with the end of the scene.
  const line = lineOf(touch.move), itself = line ? damage.get(line) : 0, numbers = told.damages.slice(made - 1);
  let taken = more ? numbers[0] : Math.max(1,itself);
  let blows = blowsOf(scene,touch,more ? numbers.slice(1) : [sum(numbers) - taken].filter(value => value > 0));
  if (!blows.length && ender && taken > 1) { blows = [{damage:taken - 1}]; taken = 1; }
  // (it lasts for the told recovery, which is a frame longer than the row: what is missing he waits in its last pose, or the row ends sooner)
  const spare = long ? told.rest - 1 - sum(pieces.map(lengthOf)) : 0, final = pieces.at(-1);
  if (spare < 0 && lengthOf(final) + spare > 12) pieces.splice(-1,1,{...final, frames:lengthOf(final) + spare, trim:true});
  if (spare > 1 && final.clip) { const ends = lengths.get(final.clip) - 1; pieces.push({clip:final.clip, clipFrames:[Math.max(0,ends - 1),ends], frames:spare, trim:true, velocityX:0}); }
  const ticks = timesOf(scene,blows.length), parts = [...move.phases.slice(0,at),{...phase, endOnHit:true, ...(taken !== itself ? {blows:[...strikesOf(phase).slice(1).map(() => null),{damage:taken}]} : {})},...(takes ? takes.phases.map(one => ({...one, velocityX:0, onHitOnly:true})) : [])];
  let offset = 0;
  const show = pieces.map((one, index) => {
   const length = lengthOf(one), from = offset, mine = ticks.map((tick, n) => ({tick:tick - from, blow:blows[n]})).filter(({tick}) => tick > 0 && (tick <= length || index === pieces.length - 1));
   offset += length;
   return {...one, still:true, onHitOnly:true, scene:true, ...(mine.length ? {lands:mine.map(({tick}) => [Math.min(tick,length),Math.min(length,tick + 1)]), blows:mine.map(({blow}) => blow)} : {})};
  });
  const before = move.active && move.phases.slice(0,at + 1).reduce((total,one) => total + lengthOf(one),0);
  move.phases = [...parts,...show];
  move.tracks = move.tracks || true;
  if (move.active) { let start = parts.reduce((total,one) => total + lengthOf(one),0); move.active = move.active.filter(([from]) => from <= before); for (const one of show) { for (const [from,to] of one.lands || []) move.active.push([start + from,start + to]); start += lengthOf(one); } }
  // The reaction counts from the touch. A row without one: as after the ender with this name, else as after the middle one of his others.
  const reaction = row => { const data = row?.frame_data || {}, rest = first(data['Recovery after Impact Frame']), gain = first(data['Frame Advantage on Hit']); return rest !== null && gain !== null ? {gain, hard:/HARD/.test(data['Special Characteristics'] || '')} : null; };
  const own_ = reaction(touch), named = ['End1_' + core,'Spc_' + core + '_Lt','Spc_' + core].map(name => reaction(find(who + '_' + name))), others = rows.filter(row => /_End1_/i.test(row.move)).map(reaction).filter(Boolean).map(({gain}) => gain).sort((a,b) => a - b);
  const free = offset - (ticks.at(-1) || 0) + ((own_ || named[0])?.gain ?? others[others.length >> 1] ?? 0);
  if (!ender) Object.assign(move,{hit:{...HOLD, stun:Math.max(20,Math.min(200,free))}, versus:false});
  else { move.hit = {record:24, level:'mid', down:Math.max(30,Math.min(200,free))}; if (!own_ && named.some(one => one?.hard)) move.hard = true; }
  const {built} = move;
  if (built) { built.estimates.push(...(blows.length ? ['when the grab hurts'] : []),...(own_ ? [] : ['how long he lies after the grab'])); if (shown.weak) { built.estimates.push('which clip the hold plays'); move.clipGuess = true; } }
 }
};
