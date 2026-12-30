'use strict';
// Moves that come out of another move: a button in the middle of a special ("during X"), the next presses of a target combo, what
// a button kept down turns into. Each names the moves it comes out of (after) and the state they leave him in (cancelFrom).
// Nothing in here knows a fighter.
const {similar, familyOf, toldOf} = require('./rows');
const {STRENGTH, flat} = require('./moves');
const {choose} = require('./phases');
const AIR = 7;             // the state of an air normal another one may follow

module.exports = function followers(list, kit, tools) {
 const {character, rows, find, moves} = kit, {status, single, make, add, known} = tools;
 const movesOf = entry => { const own = status.get(entry); return own?.state === 'playable' ? own.moves.map(name => moves.find(move => move.name === name)).filter(Boolean) : []; };
 const clashes = new Map();   // entry -> the move that has its input already
 const inCombo = entry => /LINKERS|ENDERS/.test(entry.group);

 // ---- "during X" ----
 // The moves a condition's words mean: the entry of that name, else the one most like it.
 function basesOf(words) {
  const all = list.filter(entry => !inCombo(entry) && movesOf(entry).length);
  return [...new Set(words.split('/').flatMap(name => {
   const same = all.filter(entry => flat(entry.title) === flat(name));
   if (same.length) return same;
   const near = all.map(entry => [flat(name).startsWith(flat(entry.title)) || flat(entry.title).startsWith(flat(name)) ? 1 : similar(flat(entry.title),flat(name)),entry]).filter(([score]) => score >= .6).sort((a,b) => b[0] - a[0]);
   return near.length ? [near[0][1]] : [];
  }).flatMap(movesOf))].filter(move => !move.followUp || move.hold);
 }
 const lastOf = move => move.built?.last || 0, runs = move => move.phases?.some(phase => phase.run);
 // Moves grouped by what a follow-up has to say to come out of them.
 function groups(bases) {
  const found = new Map();
  for (const base of bases) {
   if (!runs(base)) base.state ||= 2;
   const air = base.stance === 'air' || base.airborne === true, key = [air,runs(base) ? 'run' : base.state].join();
   if (!found.has(key)) found.set(key,{air, run:runs(base), state:base.state, bases:[]});
   found.get(key).bases.push(base);
  }
  return [...found.values()];
 }
 // -> the moves made for an entry that is pressed during another
 function during(entry, conditions) {
  const all = basesOf(entry.read.during), held = all.filter(move => move.hold), bases = held.length ? held : all, made = [];
  if (!bases.length) return null;
  for (const {air, run, state, bases:own} of groups(bases)) {
   const from = Math.max(1,Math.min(...own.map(base => base.hold ? base.hold.until + 1 : lastOf(base) ? lastOf(base) + 1 : 5)));
   const rules = {...conditions.rules, after:own.map(base => base.name), ...(run ? {free:undefined} : {cancelFrom:[state], ...(from !== 5 ? {cancelMinFrame:from} : {})})};
   const before = made.length;
   for (const way of entry.read.ways) {
    const steps = way.steps.map(step => ({...step, motion:step.motion[0] === '*' ? [] : step.motion}));
    if (!steps[0].buttons.length || own.some(base => base.hold)) made.push(...directed(entry,steps[0],rules,own)); else made.push(...single({...entry, air, read:{...entry.read, air:air ? 'only' : undefined}},{...way, steps},'follow',{rules, extra:[' after ' + own[0].name.replace(/ \(.*\)$/,'')], conditions:conditions.key + own.map(base => base.name).join()}));
   }
   if (own.every(base => base.dash && base.input[0] === 'B')) for (const move of made.slice(before)) turnRound(move);
  }
  for (const move of made) if (move.free === undefined) delete move.free;
  return made;
 }
 // Out of a run away from the opponent he turns round first, where the export has a row for that ("X_Pivot", "X_Pivot_Med"). Its impact counts from
 // the turn, so it tells how much of the row is played.
 function turnRound(move) {
  const main = move.built?.main, row = main && [main.move.replace(/_(Lt|Med|Hvy)$/i,'_Pivot_$1'),main.move.replace(/_(?:Lt|Med|Hvy)$/i,'') + '_Pivot'].map(find).find(own => own?.frames > 0), clip = row && kit.picker.pick(row)?.clip;
  if (!clip || move.phases[0].row === row.move) return;
  const written = toldOf(row).impact - move.built.first, frames = written > 1 ? Math.min(row.frames,written) : row.frames, {first, last, length} = move.built;
  move.phases = [{row:row.move, clip, frames, trim:true, velocityX:0},...move.phases];
  Object.defineProperty(move,'built',{value:{...move.built, first:first + frames, last:last + frames, length:length + frames}, enumerable:false, configurable:true});
 }
 // With the opponent in hand he stays there. (A direction alone: the engine knows it as a jump off the spot that needs no jump, airJump.)
 function directed(entry, {motion, buttons}, rules, bases) {
  const made = [];
  for (const button of buttons.length ? buttons : [null]) {
   const strength = button && STRENGTH[button[0]], stem = (entry.row || '').replace(/_(?:Lt|Med|Hvy)$/i,''), row = button && choose(familyOf(rows,stem).filter(item => item.part === 'main' && !item.variant),strength)?.row || find(entry.row || ''), own = row && kit.build.holdOf(row);
   if (!own || !bases.some(base => base.hold)) continue;
   // another entry with the same input in the same place: nothing says which of them it is
   const place = bases[0].name, input = [...motion,...(button ? [button] : [])];
   if (known('follow','any',input,place)) { clashes.set(entry,known('follow','any',input,place)[0].name); continue; }
   const {free, ...rest} = rules, damage = tools.told(row).damages.reduce((sum,value) => sum + value,0);
   made.push(...add([{...rest, name:tools.nameOf(entry.title,[],button && buttons.length > 1 ? strength : null), category:'Special Moves', input, stance:'any', state:2, free:false, ...(button ? {} : {airJump:true}), movement:true, damage:Math.max(4,Math.min(120,damage)), unblockable:true, active:[[own.release,own.release + 2]], hold:{distance:tools.HOLD, until:own.release - 1}, hit:{record:24, level:'mid'}, ...(button ? {} : {hard:true}), phases:own.phases}],place));
  }
  // a blow with him in hand leads into the other ways to let go
  const at = made[0] && {blows:made.some(move => !move.airJump), names:made.map(move => move.name)};
  for (const move of moves) if (at && move.hold && move.after?.some(name => bases.some(base => base.name === name)) && !made.includes(move)) { if (at.blows && move.airJump) move.after.push(...at.names); else if (!at.blows && !move.airJump) for (const own of made) own.after = [...own.after,move.name]; }
  return made;
 }

 // ---- Target combos ----
 const paths = [];   // {steps: [buttons], air, made}: what stands at the end of a row of presses
 const same = (a, b) => a.motion.length === b.motion.length && a.motion.every((token,index) => token === b.motion[index]);
 const covers = (path, steps, air) => path.air === air && path.steps.length === steps.length && path.steps.every((step,index) => same(step,steps[index]) && step.buttons.some(button => steps[index].buttons.includes(button)));
 function firstMoves(step, air, entry) {
  const stance = air ? 'air' : step.motion.join() === 'D' ? 'crouch' : 'stand';
  if (step.motion.length > 1) return step.buttons.flatMap(button => known('special','any',[...step.motion,button]) || []);
  return step.buttons.flatMap(button => moves.filter(move => move.category === 'Normals' && !move.mode && move.stance === stance && move.input[0] === button));
 }
 // The row of the n-th press: the entry's own for the last one, a numbered sibling, the normal's row for a chain, the normal itself.
 function rowsOf(entry, steps, index, button, air) {
  const step = steps[index], last = index === steps.length - 1, out = [], named = entry.row && find(entry.row), number = /^(.*?)(\d)$/.exec(entry.row || '');
  if (number && steps[0].motion.length > 1) out.push(number[1] + (index + 1));
  const first = steps[0].buttons.some(one => entry.row?.toLowerCase() === normalRow(one,steps[0],air).toLowerCase());
  const target = /^(.*_Target_Atk)\d$/i.exec(entry.row || '');
  if (target && !last) out.push(target[1] + (index + 1));
  if (named && last && !first && !(number && steps[0].motion.length > 1)) out.push(entry.row);
  const plain = normalRow(button,step,air);
  // ("X_Target_Atk2" and "_Atk3" without a first one are the second and the third press)
  out.push(...[...(find(plain + '_Target_Atk1') ? [] : ['_Target_Atk' + (index + 1)]),'_Chain','_Chain_Atk1','_Target','_Target_Atk1','_Link','_Magic_Chain',...(steps[index-1].buttons.includes(button) ? ['_Atk2'] : [])].map(end => plain + end),plain);
  const sized = name => find(name) || find(name + '_' + {lt:'Lt',med:'Med',hvy:'Hvy'}[STRENGTH[button[0]]]);
  return [...new Set(out.filter(name => sized(name) && tools.doesOf(sized(name))))];
 }
 const normalRow = (button, step, air) => character + '_' + (air ? 'Jmp' : step.motion.join() === 'D' ? 'Crch' : 'Stnd') + '_' + (/P/.test(button) ? 'P' : 'K') + '_' + {lt:'Lt',med:'Med',hvy:'Hvy'}[STRENGTH[button[0]]];
 function sequence(entry, way, conditions) {
  const {steps} = way, air = entry.read.air === 'only', anyway = /whiff/i.test(entry.about) && !/cannot be performed on whiff/i.test(entry.about), special = steps[0].motion.length > 1;
  let before = firstMoves(steps[0],air,entry);
  if (!before.length) return [];
  for (let index = 1; index < steps.length; index++) {
   const upto = steps.slice(0,index + 1), at = paths.filter(path => covers(path,upto,air));
   const missing = steps[index].buttons.filter(button => !at.some(path => path.steps[index].buttons.includes(button)));
   const made = at.flatMap(path => path.made);
   for (const move of before) if (air) move.state ||= AIR; else move.state ||= special ? 2 : 1;
   const states = [...new Set(before.map(move => move.state))], from = Math.max(...before.map(move => lastOf(move) + 1 || 1));
   for (const button of missing) {
    let done = [];
    for (const row of rowsOf(entry,upto,index,button,air)) {
     const last = index === steps.length - 1;
     done = make(entry,{title:last ? entry.title : entry.title + ' ' + (index + 1), motion:steps[index].motion, button, kind:special ? 'follow' : 'next', air, label:steps[index].buttons.length > 1, stem:row,
      rules:{...conditions.rules, ...(air ? {state:AIR} : {}), cancelFrom:states, after:before.map(move => move.name), ...(special || !anyway ? {onHit:true} : {onHit:undefined, cancelMinFrame:Math.max(5,Math.min(40,from))})}});
     if (done.length) break;
    }
    for (const move of done) if (move.onHit === undefined) delete move.onHit;
    if (done.length) { add(done,entry.title + index + button); paths.push({steps:upto.map((step,n) => n === index ? {...step, buttons:[button]} : step), air, made:done}); made.push(...done); }
   }
   if (!made.length) return [];
   before = made;
  }
  return before;
 }

 // ---- Kept down ----
 // While the button stays down the move waits before it strikes; held to the end it becomes the other one.
 const WAIT = 4;
 // (until: the frames from the press to the end of the whole hold, where the game tells them)
 function holdInto(base, into, max, until = 0) {
  const from = Math.min(WAIT,(base.built?.first || 12) - 1);
  if (from < 1 || base.charge || into.name === base.name) return false;
  into.followUp = true;
  for (const field of ['cancelFrom','onHit','after','cancelMinFrame','opener']) delete into[field];
  delete into.free;
  base.charge = {from, max:until > from ? until - from : max, into:into.name};
  return true;
 }
 return {during, sequence, holdInto, movesOf, basesOf, clashes};
};
