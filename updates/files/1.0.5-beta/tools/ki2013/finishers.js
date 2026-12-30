'use strict';
// A fighter's finishers from the game's own rows: the Ultra Combo and the Ultimate, for the FINISHERS entries of the command list.
// Nothing in here knows a fighter.
//
// finishers(entries, kit) -> one item for each entry: {entry, moves: [move specs for the converter], estimates: [what is a guess],
// missing: why there is none}. kit is what listed.js hands to moves.js: {character, rows, find, picker, build, blows, moves, clipNamed}.
//
// The Ultra is a chain of rows. Which of them belong to it, and in which order, the rows say themselves: each blow carries a mark
// for the announcer and the screen (step A0, B0, C0, D0, E1 to E10, and where the Ultra starts and ends). A row left over from the
// fighter this one was copied from falls out of that order, or carries only the other one's effects. No blow names a clip, so
// each one borrows a blow of the same fighter (borrow.js) and is played so that both land on the same frame.
const {framesOf, rangesOf, shotsOf} = require('./rows');
const {aimOf} = require('./borrow');

const MOST = 48;                       // phases the engine takes in a finisher
const APART = 8;                       // hits of one row this far apart are blows of their own
const AFTER = 230;                     // the fight is over this long after an Ultimate's last hit: nothing later is seen
const HOLD = {record:3, level:'mid', stun:90, recordStun:27, push:0};
const STAGE = "Stage Ultras belong to the 2013 game's own stages";
const POSES = ['combat/basic/standing/instinctmode_r_01'], ENDERS = ['combat/specials/ultra_ender_r_01','combat/special/ultra_ender_r_01'];
const GONE = /port(?:al|[fbu])?(?:_|\d|$)|vanish/i;      // a blow he disappears for is no part of a string of blows
const clamp = (value, least, most) => Math.max(least,Math.min(most,value));

// ---- Reading a row ----
const RANK = {A:0, B:1, C:2, D:3};
// The marks of a row: {steps: [[place in the order, frame]], start, end}
function marksOf(row) {
 const out = {steps:[], start:false, end:false};
 for (const {class:type, props:p} of row.events || []) {
  if (type !== 'UltraEffectProps' || p['Trigger Frame'] > row.frames) continue;      // (marks after the row's end are from an older, longer one)
  const [,letter,digits] = /Step_?([A-E])(\d+)/.exec(p['Ultra Effect Type'] || '') || [], at = p['Trigger Frame'] || 1;
  if (letter) out.steps.push([letter === 'E' ? 3 + (Number(digits) || 1) : RANK[letter],at]);
  else if (/End$/.test(p['Ultra Effect Type'] || '')) out.end = true;
  else if (/Start$/.test(p['Ultra Effect Type'] || '')) out.start = true;
 }
 out.steps.sort((a,b) => a[1] - b[1]);
 return out;
}
// Whose effects and sounds a row plays: the names in its cues.
function namesIn(row) {
 const names = new Set();
 for (const {class:type, props:p} of row.events || []) {
  const name = type === 'PlaySoundProps' ? /^(?:Play_)([A-Za-z]+)/.exec(p['Cue Name'] || '')?.[1] : type === 'FXTriggerProps' ? /cFX[\\/]([^\\/]+)/i.exec(p['Effect Key'] || '')?.[1] : null;
  if (name) names.add(name.toLowerCase());
 }
 return names;
}
// The names that are the fighter's own (the files often call him something else): the one most of his other rows play.
function ownNames(rows, character) {
 const count = new Map(), like = character.toLowerCase();
 for (const row of rows) if (/_(?:Spc|Shdw|End\d|Lnk|Stnd|Crch|Jmp)_/i.test(row.move) && !/_(?:Ult|Stage)_/i.test(row.move)) for (const name of namesIn(row)) count.set(name,(count.get(name) || 0) + 1);
 const most = Math.max(0,...count.values());
 return {known:new Set(count.keys()), own:new Set([...count].filter(([name,n]) => n >= most * .9 || name.includes(like) || like.includes(name)).map(([name]) => name))};
}
// When a row hits: its boxes, else what stands on the opponent, else its marks (they come a frame before the hit), else its shots.
function hitsOf(row) {
 for (const kind of ['hit','follows']) { const ranges = rangesOf(framesOf(row,kind)); if (ranges.length) return ranges; }
 const {steps} = marksOf(row), ticks = steps.length ? steps.map(([,at]) => at + 1) : shotsOf(row).map(({props}) => (props['Trigger Frame'] || 1) + 1);
 return rangesOf([...new Set(ticks.map(t => clamp(t,1,row.frames)))].sort((a,b) => a - b));
}

// ---- The Ultra's rows ----
const BLOW = /^Atk([A-Z]?)(\d{2})([A-Z]?)(\d?)$/i;
const LAST = 3 + 10;                   // step E10
// Within one numbering the longest run of rows whose marks only go forward; rows of the fighter himself count for more. It is over
// with the first row of his own that ends the Ultra: what comes after that is from somebody else.
function runOf(all) {
 const stop = all.findIndex(item => item.end && item.high === LAST && !item.foreign), items = stop < 0 ? all : all.slice(0,stop + 1);
 const best = items.map(item => ({score:item.worth, from:-1}));
 const follows = (a, b) => !(a.end && a.high === LAST) && b.low >= a.low && b.high >= a.high && !(a.low === b.low && a.high === b.high && a.low < a.high);
 items.forEach((item,i) => { for (let j = 0; j < i; j++) if (follows(items[j],item) && best[j].score + item.worth > best[i].score) best[i] = {score:best[j].score + item.worth, from:j}; });
 let at = stop >= 0 && best[stop].from >= 0 ? stop : best.reduce((top,item,index) => top < 0 || item.score > best[top].score ? index : top,-1);
 const run = [];
 for (; at >= 0; at = best[at].from) run.unshift(items[at]);
 return run;
}
function chainOf(rows, character) {
 const prefix = character.toLowerCase() + '_ult_', {known, own} = ownNames(rows,character), groups = new Map();
 let start = null, ender = null;
 for (const row of rows) {
  if (!(row.frames > 0) || !row.move.toLowerCase().startsWith(prefix)) continue;
  const name = row.move.slice(prefix.length), found = BLOW.exec(name);
  if (/^(?:Atk)?Start$/i.test(name)) start = row;
  else if (/^Ender$/i.test(name)) { if (!ender || row.frames > ender.frames) ender = row; }
  if (!found || !(row.events || []).length) continue;
  const names = [...namesIn(row)].filter(word => known.has(word) && !/slowmo/.test(word)), {steps, start:first, end} = marksOf(row), ranks = steps.map(([rank]) => rank);
  const foreign = names.length > 0 && !names.some(word => own.has(word));
  const item = {row, foreign, first, end, steps, low:Math.min(...ranks), high:Math.max(...ranks), order:Number(found[2]) * 1000 + (found[3] ? found[3].toUpperCase().charCodeAt(0) - 64 : 0) * 10 + Number(found[4] || 0),
   worth:first ? 1 : foreign ? -.1 : (names.length ? 1 : .8) + (found[3] ? .01 : 0)};
  const letter = found[1].toUpperCase();
  if (!groups.has(letter)) groups.set(letter,[]);
  groups.get(letter).push(item);
 }
 const parts = [];
 for (const items of groups.values()) {
  items.sort((a,b) => a.order - b.order);
  const marked = items.filter(item => item.steps.length), run = new Set(runOf(marked)), kept = [];
  let place = -1;
  items.forEach((item,index) => {
   if (item.steps.length) { if (run.has(item)) { kept.push(item); place = item.high; item.place = item.low; } return; }
   // a row without a mark goes with the ones around it
   const before = items.slice(0,index).findLast(other => other.steps.length), after = items.slice(index + 1).find(other => other.steps.length);
   if (item.foreign || !after || !run.has(after) || before && !run.has(before)) return;
   item.place = before ? place : after.low;
   kept.push(item);
  });
  parts.push(...kept);
 }
 parts.sort((a,b) => a.place - b.place);      // stable: a second numbering slots in where its marks belong
 return {start, ender, blows:parts.map(item => item.row)};
}

// ---- The Ultra ----
function ultraOf(kit) {
 const {rows, character, picker, blows, clipNamed} = kit, {start, ender, blows:chain} = chainOf(rows,character), estimates = new Set(), used = [];
 if (!chain.length && !ender) return {missing:'the export has no rows for his Ultra'};
 if (!blows.blows.length) return {missing:'the export has no blow of his own to show in it'};
 const length = name => picker.framesOfClip(name) || 1, variety = Math.min(12,Math.floor(new Set(blows.blows.map(blow => blow.clip)).size * .6));
 const dash = picker.pick(rows.find(row => row.move.toLowerCase() === character.toLowerCase() + '_dsh_fwd'))?.clip;
 const parts = [], active = [];
 let offset = 0, borrowed = 0;
 // part: {row, clip, at (first frame of the clip), frames, rowFrom, speed}
 const add = part => { parts.push(part); offset += part.frames; };
 const leftOf = part => part ? length(part.clip) - 1 - part.at - Math.round(part.frames * (part.speed || 1)) : 0;
 // nothing hits: the last blow swings out, he steps closer, or swings and misses
 function between(row, frames, rowFrom) {
  const last = parts.at(-1);
  if (last && leftOf(last) >= frames * .6) return add({row, clip:last.clip, at:Math.min(length(last.clip) - 2,last.at + Math.round(last.frames * (last.speed || 1))), frames, rowFrom});
  if (dash && last?.clip !== dash) return add({row, clip:dash, at:0, frames, rowFrom});
  add({row, clip:borrow(row,null,frames,aimOf(row)).clip, at:0, frames, rowFrom});
 }
 function borrow(row, first, frames, aim) {
  const list = blows.like(row,{first, frames, aim, stance:'stand', avoid:new Set(used)}), best = list.find(item => !GONE.test(item.clip) && !GONE.test(item.row)) || list[0];
  used.push(best.clip); if (used.length > variety) used.shift();
  borrowed++;
  return best;
 }
 function blow(row, room) {
  const ranges = hitsOf(row), aim = aimOf(row), base = offset;
  if (!ranges.length) return between(row,row.frames,0);
  // the hits of one swing stay together, as many swings as there is room for
  const swings = [];
  for (const range of ranges) if (swings.length && (range[0] - swings.at(-1)[0][0] < APART || swings.length > room)) swings.at(-1).push(range); else swings.push([range]);
  let from = 0;
  swings.forEach((swing,index) => {
   const next = swings[index + 1], until = next ? 0 : row.frames, first = swing[0][0] - from, best = borrow(row,first,(until || next[0][0]) - from,aim), late = first - best.first;
   // the wait before a short swing: the last one swings out
   let lead = 0;
   if (late >= 4 && leftOf(parts.at(-1)) >= late * .6) { between(row,late,from); lead = late; }
   const end = until || Math.max(swing.at(-1)[1] + 2,Math.round((swing.at(-1)[1] * 2 + next[0][0]) / 3));
   const slow = !lead && late > 1 && !from && until ? Math.max(.4,best.first / first) : 1;
   add({row, clip:best.clip, at:best.from, frames:end - from - lead, rowFrom:from + lead, ...(slow < 1 ? {speed:slow} : {})});
   from = end;
  });
  for (const [a,b] of ranges) active.push([base + a,base + Math.min(b,row.frames)]);
 }
 function whole(row, clip, hits, more) {
  const base = offset, count = length(clip);
  add({row, clip, at:0, frames:row.frames, rowFrom:0, ...(Math.abs(count - row.frames) > 2 ? {speed:Math.min(1,count / row.frames)} : {whole:true}), ...more});
  for (const [a,b] of hits) active.push([base + a,base + b]);
 }

 const pose = POSES.concat('combat/basic/standing/instinctmode_r_01_' + character.toLowerCase()).map(clipNamed).find(Boolean);
 if (start) {
  const found = picker.pick(start), clip = pose || (found && !found.weak ? found.clip : dash);
  if (clip) { whole(start,clip,[],{still:true}); estimates.add('the pose it starts with'); }
 }
 chain.forEach((row,index) => {
  // room: how many more phases than one for each row are left, two for each row at most
  const room = MOST - 2 - parts.length - (chain.length - index) * 2;
  if (!parts.length && !hitsOf(row).length && pose) { whole(row,pose,[],{still:true}); estimates.add('the pose it starts with'); }
  else blow(row,Math.max(0,room));
 });
 if (ender) {
  const named = ENDERS.map(clipNamed).find(Boolean), found = picker.pick(ender), hits = hitsOf(ender);
  const clip = found && !found.weak ? found.clip : named || null;
  if (clip) whole(ender,clip,hits,{ender:true});
  else { blow(ender,0); parts.at(-1).ender = true; estimates.add('which clip its last blow plays'); }
 }
 if (!active.length) return {missing:'the export does not say when his Ultra hits'};
 if (parts.length > MOST) return {missing:'his Ultra has more parts than a finisher here can have'};
 const last = active.at(-1)[0];
 const phases = parts.map(part => {
  const end = Math.min(length(part.clip) - 1,part.at + (part.speed ? Math.round((part.frames - 1) * part.speed) : part.frames));
  return {row:part.row.move, clip:part.clip, ...(part.whole ? {} : {clipFrames:[part.at,Math.max(part.at + 1,end)], frames:part.frames, ...(part.speed ? {} : {trim:true, ...(part.rowFrom ? {rowFrom:part.rowFrom} : {})})}),
   ...(part.still ? {velocityX:0} : {velocityX:8, homing:true}), ...(part.ender ? {travelFrames:clamp(last - (offset - part.frames) - 2,1,part.frames)} : {})};
 });
 if (borrowed) estimates.add('which clips its blows play (' + borrowed + ' borrowed from his other moves)');
 if (chain.some(row => shotsOf(row).length)) estimates.add('what he throws in it is not drawn');
 return {phases, active:joined(active), borrowed, length:offset, told:[start,...chain,ender].filter(Boolean).reduce((sum,row) => sum + row.frames,0), rows:chain.length, estimates:[...estimates]};
}
// ranges in order, none on top of another
function joined(ranges) {
 const out = [];
 for (const [a,b] of ranges.sort((x,y) => x[0] - y[0])) if (out.length && a <= out.at(-1)[1]) out.at(-1)[1] = Math.max(b,out.at(-1)[1]); else out.push([a,b]);
 return out;
}

// ---- The Ultimate ---- one long scene, filmed for this fighter
// The rows of a scene have no boxes: when a blow lands is told by what is heard and seen of it.
function sceneHits(row, length) {
 const boxes = rangesOf(framesOf(row,'hit')).concat(rangesOf(framesOf(row,'follows'))).map(([from]) => from), cues = [];
 let over = null;
 for (const {class:type, props:p} of row.events || []) {
  const at = p['Trigger Frame'], name = type === 'PlaySoundProps' ? p['Cue Name'] : type === 'FXTriggerProps' ? String(p['Effect Key'] || '').split(/[\\/]/).at(-1) : '';
  if (/^Set_\w*_Mix_OFF$/i.test(name || '')) over = at;      // the fight's own sound comes back: the scene is over
  if (at > 1 && (/_Hit_|Imp(?:act)?(?:_|$|\d)|impact|hit(?:_|$)|slam|destroy|shatter/.test(name || '') || type === 'SurfaceEffect' && /slam/i.test(p['Surface Effect Type'] || '')) && !/reverse/i.test(name || '')) cues.push(at);
 }
 const last = Math.max(0,...boxes,...cues);
 // a long silence before the end: the scene goes on without any sign of a blow, and the fight must not be over before it is
 if ((over || length) - last > 150 && over !== 0) cues.push(Math.min(over || length,length) - 90);
 const hits = [];
 for (const at of [...boxes,...cues].sort((a,b) => a - b)) if (at + 2 < length && (!hits.length || at - hits.at(-1) >= 6)) hits.push(at);
 return hits;
}
function scene(kit, parts, estimates) {
 let offset = 0;
 const active = [], phases = [];
 for (const {row, clip, still} of parts) {
  const count = Math.min(row.frames,kit.picker.framesOfClip(clip) || row.frames);
  if (!still) for (const at of sceneHits(row,count)) active.push([offset + at,offset + at + 2]);
  phases.push({row:row.move, clip, clipFrames:[0,Math.max(1,count - 1)], frames:count, trim:true, ...(still ? {velocityX:8, homing:true} : {velocityX:0, centered:true})});
  offset += count;
 }
 const told = parts.reduce((sum,{row}) => sum + row.frames,0);
 estimates.push('when its blows land');
 if (!active.length) active.push([Math.round(offset * .7),Math.round(offset * .7) + 2]);
 // what comes after the end of the fight is left out
 const over = offset - (active.at(-1)[0] + AFTER);
 if (over > 0 && over < phases.at(-1).frames - 30) { phases.at(-1).frames -= over; phases.at(-1).clipFrames[1] = phases.at(-1).frames - 1; offset -= over; }
 return {phases, active, length:offset, told, estimates};
}
function ultimateOf(kit) {
 const {find, character, clipNamed} = kit, row = find(character + '_Ultimate'), clip = row && clipNamed('cinematic/ult/ult_a_r_01_' + character.toLowerCase());
 return clip ? scene(kit,[{row, clip}],[]) : null;
}
// An older kind of scene: he takes hold first, then it plays. Its clip carries his name, or the other one the files have for him.
function noMercyOf(kit) {
 const {find, rows, character, clipNamed, picker} = kit, begin = find(character + '_NoMercy_Begin'), row = find(character + '_NoMercy_Atk_React');
 const hold = clipNamed('combat/nomercy/nomercy_a_start_r_01');
 const clip = [character.toLowerCase(),...ownNames(rows,character).own].map(name => clipNamed('cinematic/nomercy/nomercy_a_r_01_' + name)).find(Boolean);
 return begin && row && hold && clip && picker.framesOfClip(clip) > 60 ? scene(kit,[{row:begin, clip:hold, still:true},{row, clip}],[]) : null;
}

// ---- Inputs ----
const inputsOf = entry => (entry.read?.ways || []).filter(way => way.steps.length === 1 && way.steps[0].buttons.length).map(({steps:[{motion, buttons}]}) => [...motion,buttons[0]]);
const MOTIONS = [['D','DF','F'],['D','DB','B'],['F','D','DF'],['B','F']];
// An input for KI Ultimate's own finisher rule that nothing else of his has: the Stage Ultra's where it is free.
function freeInput(kit, entries, ultra) {
 const taken = new Set([...(kit.moves || []).map(move => move.input.join(' ')),...(ultra ? [ultra.join(' ')] : [])]), stage = entries.filter(isStage).flatMap(inputsOf);
 return [...stage,...MOTIONS.flatMap(motion => ['PPP','KKK'].map(button => [...motion,button]))].find(input => !taken.has(input.join(' ')));
}
const isStage = entry => /STAGE/i.test(entry.name) || /stage/i.test(entry.title || ''), isUltimate = entry => /ULTIMATE/i.test(entry.name), isUltra = entry => /ULTRA/i.test(entry.name) && !isStage(entry);

module.exports = function finishers(entries, kit) {
 const ultraEntry = entries.find(isUltra), ultraInputs = ultraEntry ? inputsOf(ultraEntry) : [];
 const common = {category:'Finishers', stance:'any', damage:1}, made = new Map(), ultraName = ultraEntry?.title || 'Ultra';
 const spec = (name, finish, input, built, more) => ({name, ...common, finish, input, hitStop:finish === 'ultra' ? 3 : 4, hit:{...HOLD}, active:built.active, phases:built.phases, ...more});
 function ultra() {
  if (!ultraInputs.length) return {missing:'the game does not say how it is done'};
  const built = ultraOf(kit);
  return built.missing ? built : {moves:ultraInputs.map((input,index) => spec(ultraName + (index ? ' ' + (index + 1) : ''),'ultra',input,built)), estimates:built.estimates, built};
 }
 function ultimate(entry) {
  const told = inputsOf(entry)[0], during = !!entry.read?.during, film = ultimateOf(kit), hold = noMercyOf(kit), chosen = during ? film : hold || film;
  if (!chosen) return {missing:'the export has no scene for it'};
  const title = entry.title || 'Ultimate', moves = [];
  // as in that game: light punch and light kick while the Ultra runs
  const lone = during ? told : null, other = during ? hold || film : chosen, input = during || !told ? freeInput(kit,entries,ultraInputs[0]) : told;
  if (lone && ultraInputs.length) moves.push(spec(title + ' (during the ' + ultraName + ')','ultimate',lone,chosen,{after:[ultraName]}));
  if (input) moves.push(spec(title,'ultimate',input,other));
  return moves.length ? {moves, estimates:chosen.estimates, built:chosen} : {missing:'the game does not say how it is done'};
 }
 return entries.map(entry => {
  if (isStage(entry)) return {entry, moves:[], estimates:[], missing:STAGE};
  const kind = isUltimate(entry) ? 'ultimate' : isUltra(entry) ? 'ultra' : null;
  if (!kind) return {entry, moves:[], estimates:[], missing:'not a finisher the importer knows'};
  if (!made.has(kind)) made.set(kind,kind === 'ultra' ? ultra() : ultimate(entry));
  const {moves = [], estimates = [], missing, built} = made.get(kind);
  const item = {entry, moves, estimates, ...(missing ? {missing} : {})};
  if (built) Object.defineProperty(item,'built',{value:built, enumerable:false});
  return item;
 });
};
Object.assign(module.exports,{chainOf, marksOf, hitsOf, ultraOf, ultimateOf, noMercyOf});
