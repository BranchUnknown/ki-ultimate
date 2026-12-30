'use strict';
// Moves a sentence adds to ones that are there already: a shot the export has only the numbers of, a gun that overheats, a gauge half of
// which buys a way out of any attack, the close normals on a direction of their own.
const {STRENGTH, BEHIND, flat} = require('./moves');
const {toldOf} = require('./rows');

const HOT = 6;     // shots until a gun is overheated: the game keeps that number in its scripts
const LEAP = 40;   // frames a jump lasts here

module.exports = function extras(list, kit, tools, cond) {
 const {moves, rows, find, build, character} = kit, {status, playable, told_} = tools;
 const built = entry => status.get(entry)?.state === 'playable', movesOf = entry => moves.filter(move => status.get(entry)?.moves?.includes(move.name)), again = phases => phases.map(phase => ({...phase}));
 const give = (entry, made, notes) => { if (!made.length) return; moves.push(...made); status.set(entry,{state:'playable', moves:made.map(move => move.name)}); told_(entry,notes); };
 const thing = (name, more) => { const own = {name, key:flat(name), known:true, notes:[], start:0, ...more}; cond.things.set(own.key,own); return own; };
 const sizeOf = move => STRENGTH[move.input.at(-1)[0]];

 // ---- A shot with numbers and no row of its own ---- ("X on a trap" is X that also sends it out; held down it becomes the big one)
 for (const entry of list) if (!built(entry) && entry.row && !find(entry.row) && entry.read.ways.length === 1 && !entry.read.during) {
  const stem = entry.row.toLowerCase(), data = size => rows.find(row => !(row.frames > 0) && row.move.toLowerCase() === stem + '_' + size), way = JSON.stringify(entry.read.ways);
  const base = list.find(other => built(other) && !/^COMBO_/.test(other.group) && !other.read.needs && JSON.stringify(other.read.ways) === way), {rules, notes} = cond.of(entry);
  if (!base || !rules.needs && !rules.spends || !data('lt')) continue;
  const shot = size => { const told = data(size)?.frame_data || {}; return {sprite:'energy', ...(kit.energy ? {color:kit.energy} : {}), tick:Number(told['Impact Frame']) || 10, damage:Number(told.Damage) || 4, speed:4, angle:0, lifetime:120, offset:[.8,1.2]}; };
  const paid = {spends:{...rules.needs,...rules.spends}}, made = movesOf(base).filter(move => move.input.length > 1).map(move => ({...move, ...paid, name:tools.nameOf(entry.title,[],sizeOf(move)), phases:again(move.phases).map((phase,i) => i ? phase : {...phase, projectiles:[shot(sizeOf(move))]})}));
  // the held version: a row of the same name that only charges
  const held = list.find(other => !built(other) && other.read.during && flat(other.read.during) === flat(base.title) && other.read.ways.every(one => one.hold === 'must')), charge = held && find((base.row || '') + '_Charge'), pose = charge && kit.picker.pick(charge);
  if (pose) {
   const name = tools.nameOf(held.title,[]), [first] = made, {cancelFrom, opener, ...rest} = first, at = Math.round(charge.frames * .7);
   moves.push({...rest, name, followUp:true, unblockable:true, phases:[{row:charge.move, clip:pose.clip, frames:charge.frames, projectiles:[{...shot('hvy'), tick:at}]}]});
   for (const move of made) move.charge = {from:Math.max(2,move.phases[0].projectiles[0].tick - 3), max:30, into:name};
   playable(held,[{name}]); told_(held,['how long the button has to stay down','how it flies']);
  }
  give(entry,made,[...notes,'how it flies']);
 }

 // ---- Close normals on a direction ----
 for (const entry of list) if (!built(entry) && /\balternate\b[^.]*\bcloser range\b/i.test(entry.about || '')) {
  const made = entry.read.ways.flatMap(way => way.steps[0].buttons.map(button => {
   const {motion} = way.steps[0], stem = character + (/D/.test(motion.join('')) ? '_Crch' : '_Stnd') + '_Cl_' + button.at(-1), one = build.moveOf(stem,{strength:STRENGTH[button[0]]});
   return one?.kind === 'hit' && {name:tools.nameOf(entry.title + (/D/.test(motion.join('')) ? ' (Low)' : ''),[],null) + ' ' + button, category:'Command Normals', input:[...motion,button], stance:/D/.test(motion.join('')) ? 'any' : 'stand', state:1, phases:one.phases};
  })).filter(Boolean);
  give(entry,made,[]);
 }

 // ---- A gun that overheats ----
 for (const entry of list) {
  const [,gun] = /\bUsing ([A-Z]\w+(?: [A-Z]\w+)*) attacks too much causes them to Overheat\b/.exec(entry.about || '') || [], hot = gun && [...build.table.keys()].filter(name => /^exploding_/.test(name)).find(name => build.table.has(name.slice(10)));
  if (!hot) continue;
  const shots = move => move.phases?.some(phase => phase.projectiles?.length), all = list.filter(other => built(other) && other.title.includes(gun)).flatMap(movesOf).filter((move,i,every) => shots(move) && every.indexOf(move) === i), heat = thing('Heat',{max:HOT});
  const version = (move, rules, short, word) => ({...move, ...rules, name:move.name + word, phases:move.phases.map(phase => phase.projectiles ? {...phase, projectiles:phase.projectiles.map(({damage, ...shot}) => ({...shot, damageRow:hot, ...(short ? {lifetime:24} : {})}))} : {...phase})});
  const lasting = list.some(other => other.group === 'INSTINCT' && /benefits of Overheat/i.test(other.about || '')), made = all.flatMap(move => [version(move,{needs:{...move.needs,[heat.name]:HOT}},true,' (Overheat)'),...(lasting ? [version(move,{mode:['instinct']},false,' (Instinct)')] : [])]);
  for (const move of all) move.gives = {...move.gives,[heat.name]:1};
  give(entry,made,['after how many shots it overheats','it cools down only by the move for it']);
  for (const other of list) if (!built(other) && other.row && /\bends Overheat\b/i.test(other.about || '')) {
   const [way] = other.read.ways, {motion, buttons} = way.steps[0], cool = tools.make(other,{motion, button:buttons.length > 1 ? buttons[0].at(-1).repeat(2) : buttons[0], kind:'shadow', stem:other.row, rules:{spends:{[heat.name]:HOT}}});
   for (const move of cool) move.cancelFrom = [1,2];
   give(other,cool,['it can be used only while the gun is overheated']);
  }
 }

 // ---- "Over 50% X she can cancel any attack into Y by sacrificing 50%" ----
 for (const entry of list) {
  const [,name,into] = /\bover 50% (\w+) \w+ can cancel any attack into (.+?) by sacrificing 50%/i.exec(entry.about || '') || [];
  if (!name) continue;
  const words = new Set([...into.split(/\W+/),.../\balso cancel into (\w+)/i.exec(entry.about)?.slice(1) || []].map(flat)), own = thing(name,{max:2, start:2, refill:600});
  const targets = list.filter(other => built(other) && !/^COMBO_|INSTINCT/.test(other.group) && other.title.split(/\W+/).filter(Boolean).every(word => words.has(flat(word)))).flatMap(movesOf).filter(move => !move.followUp && !move.after && !move.airborne);
  // (the export can have a row of its own for a move that is canceled into)
  const canceled = phases => again(phases).map(phase => { const row = phase.row && find(phase.row + '_Cancel'); return row?.frames > 0 ? {...phase, row:row.move} : phase; });
  give(entry,targets.map(({opener, ...move}) => ({...move, phases:canceled(move.phases), name:move.name + ' Cancel', free:false, cancelFrom:[1,2,3], spends:{...move.spends,[own.name]:1}})),['how fast ' + name.toLowerCase() + ' comes back','attacks do not lower it']);
 }

 // ---- "after the first or second hit of X" ---- (each is the second blow and the third, with a row for either)
 const either = list.filter(entry => entry.read.hits?.length > 1 && built(entry) && /\d$/.test(entry.row || ''));
 for (const entry of either) {
  const seconds = either.filter(other => other.read.during === entry.read.during).flatMap(movesOf).filter(move => !/ 3rd Hit$/.test(move.name)).map(move => move.name), thirds = [];
  for (const move of movesOf(entry)) {
   const row = n => tools.make(entry,{title:entry.title + (n === 3 ? ' 3rd Hit' : ' 2nd Hit'), motion:[], button:move.input[0], kind:'follow', stem:entry.row.replace(/\d$/,n), rules:{after:n === 3 ? seconds : move.after, cancelFrom:move.cancelFrom, ...(move.cancelMinFrame ? {cancelMinFrame:move.cancelMinFrame} : {})}}).find(one => one.built.kind === 'hit');
   const second = row(2), third = row(3);
   if (second) { const {clipGuess, ...rest} = move; moves.splice(moves.indexOf(move),1,Object.defineProperty({...rest, phases:second.phases, ...(second.clipGuess ? {clipGuess:true} : {})},'built',{value:second.built})); }
   if (third) thirds.push(third);
  }
  if (thirds.length) { moves.push(...thirds); status.get(entry).moves.push(...thirds.map(move => move.name)); }
 }

 // ---- "can jump by pressing {U} while rolling" ---- where the export has rows for that jump ("X_Jump_Lt"): each strength goes on with its own
 for (const entry of list) if (built(entry) && /\bjump by pressing \{U\}/i.test(entry.about || '')) for (const move of movesOf(entry)) {
  const there = moves.find(other => other.airJump && other.after?.includes(move.name));
  if (there) { status.get(entry).moves.push(there.name); continue; }
  const stem = !move.followUp && move.built?.main?.move.replace(/_(?:Lt|Med|Hvy)$/i,''), up = stem && build.moveOf(stem + '_Jump',{strength:sizeOf(move), air:true});
  if (up?.kind !== 'hit') continue;
  // (by the frame data he can act again so many frames after the first blow: what the jump leaves of it is the landing)
  const [first,...rest] = up.phases, down = build.moveOf(stem + '_Lnd'), over = up.first + (toldOf(up.main).rest || up.length), stay = down?.kind === 'none' ? Math.min(down.length,Math.max(6,over - LEAP)) : 0, leap = {name:move.name + ' Jump', category:move.category, input:['U'], airJump:true, stance:'any', state:2, free:false, cancelFrom:[move.state || 2], after:[move.name], ...(/\bHard Knockdown\b/i.test(entry.about) ? {hard:true} : {}),
   phases:[{...first, frames:Math.min(first.frames || up.length,over - stay), jump:'forward', untilLanding:true},...rest,...(stay ? [{...down.phases[0], frames:stay, trim:true, velocityX:0}] : [])]};
  moves.push(leap); status.get(entry).moves.push(leap.name);
  told_(entry,['how high and how far he jumps out of it']);
 }

 // ---- "Tapping {P} before the last hit allows him to cross-through the opponent" ---- where the export has the row of that slide ("X_SlideBehind")
 for (const entry of list) {
  const [,limb] = /\btapping \{([PK])\} before the last hit\b[^.]*\bcross-?through\b/i.exec(entry.about || '') || [];
  if (limb && built(entry)) for (const move of movesOf(entry)) {
   const main = !move.followUp && move.built?.main?.move, row = main && (find(main + '_SlideBehind') || find(main.replace(/_Shdw_Lnk_/i,'_Shdw_') + '_SlideBehind')), clip = row && kit.picker.pick(row)?.clip, length = clip && kit.picker.framesOfClip(clip), half = row && Math.round(row.frames / 2);
   if (!clip || moves.some(other => other.after?.includes(move.name) && other.phases[0].row === row.move)) continue;
   for (const [size,button] of [['Quick','Q'],['Medium','M'],['Fierce','F']]) {
    const pass = {name:move.name + ' Cross-Through (' + size + ')', category:move.category, input:[button + limb], stance:'any', state:move.state || 2, free:false, onHit:true, cancelFrom:[move.state || 2], after:[move.name], movement:true, keepOnLanding:true,
     phases:[{row:row.move, clip, clipFrames:[0,Math.round(length / 2)], frames:half, trim:true, velocityX:0, teleport:{height:1, over:BEHIND}},{row:row.move, rowFrom:half, clip, clipFrames:[Math.round(length / 2),length - 1], frames:row.frames - half, trim:true, velocityX:0}]};
    moves.push(pass); status.get(entry).moves.push(pass.name);
   }
   told_(entry,['where he comes out again']);
  }
 }

 // ---- The same button again and again ----
 for (const entry of list) if (built(entry) && !/^COMBO_/.test(entry.group) && /\b(?:chained|performed) [^.]*\bpressing [^.]*\b(?:again|repeatedly)\b|\bchained [^.]*\bpressing the same \{\w\}/i.test(entry.about || '')) {
  const from = movesOf(entry).filter(move => !move.followUp && !move.after && !move.airborne && move.phases);
  if (moves.some(move => from.some(one => move.after?.includes(one.name)) && move.input.length === 1 && flat(move.name).includes(flat(entry.title)))) continue;
  moves.push(...from.map(move => { const {opener, cancelFrom, lunge, needs, mode, ...rest} = move, name = entry.title + ' Again' + (from.length > 1 ? ' ' + move.input.at(-1) : ''); return {...rest, name, phases:again(move.phases), input:[move.input.at(-1)], free:false, cancelFrom:[move.state || 2], after:[move.name,name]}; }));
 }

 // ---- "can cancel normal attacks and X into Y in exchange for 1 bar of Shadow Meter" ----
 for (const entry of list) {
  const [,from,into,bars] = /\bcan cancel normal attacks(?: and (.+?))? into (.+?) on hit\b[^.]*\bin exchange for (\d) bars? of Shadow Meter/i.exec(entry.about || '') || [];
  if (!into) continue;
  const base = moves.filter(move => !move.followUp && !move.after && flat(move.name.replace(/ \(.*/,'')) === flat(into)), specials = moves.filter(move => from && !move.shadow && [2].includes(move.state) && flat(move.name).startsWith(flat(from)) && !move.followUp);
  give(entry,base.flatMap(move => [[1,null],...(specials.length ? [[2,specials.map(one => one.name)]] : [])].map(([state,after]) => ({...move, phases:again(move.phases), name:entry.title + (after ? ' after ' + from : ''), meterCost:1000 * bars, free:false, cancelFrom:[state], onHit:true, ...(after ? {after} : {})}))),[]);
 }
};
