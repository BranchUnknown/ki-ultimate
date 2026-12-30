'use strict';
// What the combat traits let him do in a combo or out of a move, as far as the sentence is a rule: auto-doubles in a row, a third blow, a
// manual, linkers in a row, cancels paid with a thing. Each becomes moves of its own that come out of the ones named in "after".
const {framesOf} = require('./rows');
const {STRENGTH, flat} = require('./moves');

const RANK = {lt:0,med:1,hvy:2}, SIZE = {lt:'Lt',med:'Med',hvy:'Hvy'};
const sizeOf = button => STRENGTH[button[0]];

module.exports = function chains(list, kit, tools, cond) {
 const {moves, find, picker, build, character} = kit, {status, playable, told_} = tools, doubles = moves.filter(move => move.state === 4 && /^Auto-Double /.test(move.name));
 const buttonOf = move => move.input.at(-1), again = phases => phases.map(phase => ({...phase}));
 const made = (entry, all, notes = []) => { const names = new Set([...moves,...all].map(move => move.name)); for (const move of all) if (move.after) move.after = move.after.filter(name => names.has(name)); const good = all.filter(move => !move.after || move.after.length); moves.push(...good); if (good.length) { playable(entry,good); told_(entry,notes); } return good; };
 const third = move => { const [,limb,size] = /_AutoDbl_([PK])_(\w+?)(?:_Atk\d)?$/i.exec(move.phases[0].row) || [], row = size && find(character + '_AutoDbl_' + limb + '_' + size + '_Atk3'); return row && framesOf(row,'hit').length ? {...move.phases[1], row:row.move} : null; };
 const linked = move => moves.some(other => other !== move && other.onHit && (other.state === 3 || other.state === 5) && other.input.join() === move.input.join() && (other.stance === 'any' || other.stance === move.stance));

 // after(last button, next button): which of them may follow which
 function row_(entry, after, notes, onward = true) {
  const name = button => entry.title.replace(/s$/,'') + ' ' + button;
  return made(entry,doubles.map(next => { const from = doubles.filter(last => after(buttonOf(last),buttonOf(next))); return {...next, phases:again(next.phases), name:name(buttonOf(next)), cancelFrom:[4], after:from.flatMap(last => [last.name,...(onward ? [name(buttonOf(last))] : [])])}; }),notes);
 }
 const RULES = [
  [/consecutive Auto Doubles\b.*\bany button\b/i,entry => row_(entry,() => true)],
  [/consecutive Auto Doubles\b.*\blower strength\b/i,entry => row_(entry,(last,next) => RANK[sizeOf(next)] < RANK[sizeOf(last)],/instinct meter/i.test(entry.about) ? ['the Instinct a whole round gives is not there'] : [])],
  [/consecutive Auto Doubles\b.*\bhigher strength\b/i,entry => row_(entry,(last,next) => RANK[sizeOf(next)] > RANK[sizeOf(last)],/lock out/i.test(entry.about) ? ['what a whole round does to the opponent\'s meter is not there'] : [])],
  [/additional Auto Doubles when the same/i,entry => row_(entry,(last,next) => last === next,/accelerate/i.test(entry.about) ? ['that they get faster is not there'] : [])],
  [/additional attack during an Auto Double by pressing the same/i,entry => made(entry,doubles.map(move => { const phase = third(move); return phase && {...move, phases:[phase], name:entry.title.replace(/s$/,'') + ' ' + buttonOf(move), cancelFrom:[4], after:[move.name]}; }).filter(Boolean))],
  [/\b([A-Z]\w+ Armor) can absorb a single/,armored],
  [/follow up an Auto Double with an? ([A-Z]\w+(?: [A-Z]\w+)*) by pressing the same/,(entry,[,title]) => made(entry,doubles.map(move => {
   const built = build.moveOf(character + '_' + title.split(' ').at(-1),{strength:sizeOf(buttonOf(move))});
   return built && {category:'Linkers', name:title + ' ' + buttonOf(move), input:[...move.input], stance:'any', state:3, free:false, onHit:true, cancelFrom:[4], after:[move.name], phases:built.phases};
  }).filter(Boolean))],
  [/cancel the first hit of an Auto Double into the second hit of another/i,barrage],
  [/delay the second hit of .*Auto Doubles? by holding/i,windUp],
  [/perform two (.+?) Linkers in a row/i,(entry,[,title]) => {
   const first = moves.filter(move => move.state === 3 && !move.shadow && flat(move.name).startsWith(flat(title + ' Linker')));
   return made(entry,first.filter(move => move.cancelFrom).map(move => ({...move, phases:again(move.phases), name:'Second ' + move.name, cancelFrom:[3], after:first.map(one => one.name)})));
  }],
  [/cancel Special moves into another Special move in exchange for one (\w+) of (?:his|her|its) (\w+)/i,(entry,[,,name]) => {
   const thing = [...cond.things.values()].find(one => flat(one.name).includes(flat(name))), free = list.some(one => one.group === 'INSTINCT' && /cancels are now free/i.test(one.about || ''));
   return thing && cancels(entry,moves.filter(plain),'Cancel',[...(free ? [{mode:['instinct']}] : []),{spends:{[thing.name]:1}}]);
  }],
  [/cancel any attack on hit or block\b.*\bby performing (\w+(?: [A-Z]\w+)*) in exchange for one ([A-Z]\w+)/,(entry,[,title,name]) => {
   const thing = [...cond.things.values()].find(one => flat(one.name) === flat(name)), all = moves.filter(move => plain(move) && flat(move.name).startsWith(flat(title)));
   if (thing && all.length) moves.push(...all.map(move => ({...move, phases:again(move.phases), name:move.name + ' Cancel', free:false, cancelFrom:[1,2], onHit:true, spends:{...move.spends,[thing.name]:1}})));
  }],
  [/\blaunch the opponent\b.*\bby pressing .*\{(\w+)\} during any Auto Double\b/i,(entry,[,button]) => made(entry,moves.filter(move => move.input.join() === 'F,' + button && move.stance !== 'air' && !move.after && !move.followUp && !move.onHit).slice(0,1).map(move => ({...move, phases:move.phases && again(move.phases), name:entry.title, state:2, opener:undefined, free:false, onHit:true, cancelFrom:[4]})).map(({opener, ...move}) => move))],
  [/chain into any Special Attack after performing ([^.]+)\./i,(entry,[,title]) => { const all = moves.filter(plain), from = all.filter(move => flat(move.name).startsWith(flat(title))); return from.length && cancels(entry,from,'Chain',[{}],true); }],
 ];
 function plain(move) { return move.category === 'Special Moves' && move.cancelFrom?.includes(1) && !move.after && !move.followUp && !move.shadow && !move.airborne && !move.mode && !move.needs && move.input.length > 1; }
 // One special out of another. Where a linker has the same input that one comes on a hit, so only the others can be told from it.
 function cancels(entry, from, word, ways, late = false) {
  const titled = move => move.name.replace(/ \((?:Quick|Medium|Fierce)\)$/,''), all = moves.filter(plain).filter(move => late || !linked(move)), end = Math.max(...from.map(move => move.built?.last || 0)) + 8;
  return made(entry,ways.flatMap(rules => all.map(move => ({...move, ...rules, spends:rules.spends || move.spends ? {...move.spends,...rules.spends} : undefined, phases:again(move.phases), name:move.name + ' ' + word + (rules.mode ? ' (Instinct)' : ''), free:false, cancelFrom:[2], ...(late && linked(move) ? {cancelMinFrame:end} : {}),
   after:from.filter(one => titled(one) !== titled(move)).map(one => one.name)}))).map(move => { if (!move.spends) delete move.spends; return move; }),[late ? 'where a linker has the same input, the linker comes first on a hit' : 'a special with the input of a linker is not among them: on a hit the linker comes']);
 }
 // The first blow of one auto-double into the second of another, each button once; the sixth is an ender, the same button again a poorer one.
 function barrage(entry) {
  const word = entry.title, name = (button,n) => word + ' ' + button + ' ' + n, all = [], end = suffix => { const row = find(character + '_End_' + word.replace(/ /g,'') + suffix), clip = row && picker.pick(row); return row && (clip?.clip || clip) && {row:row.move, clip:clip.clip || clip}; };
  const good = end(''), poor = end('_Bad') || good, before = (button,n) => n === 1 ? ['Auto-Double ' + button] : [name(button,n)];
  if (!good) return null;
  for (const move of doubles) for (let n = 2; n <= 6; n++) {
   const button = buttonOf(move), {onHitOnly, ...second} = move.phases[1];   // (it leads a move of its own now: nothing has hit before it)
   all.push({...move, phases:n < 6 ? [second] : [{...second, endOnHit:true},{...good, onHitOnly:true}], ...(n < 6 ? {} : {category:'Enders', state:5}), name:n < 6 ? name(button,n) : word + ' Ender ' + button, cancelFrom:[4], after:doubles.filter(other => other !== move).flatMap(other => before(buttonOf(other),n - 1))});
  }
  for (const move of doubles) { const button = buttonOf(move); all.push({...move, phases:[{...poor}], category:'Enders', state:5, name:'Repeated ' + word + ' ' + button, cancelFrom:[4], after:[2,3,4,5].map(n => name(button,n))}); }
  const out = made(entry,all,['only the same button twice in a row counts as repeated','linkers and enders are still open during it']);
  for (const other of list) if (!status.has(other)) {
   const words = other.read.words || '', of = /without repeating/i.test(words) ? out.filter(move => / Ender /.test(move.name)) : /\brepeat an attack\b/i.test(words) ? out.filter(move => /^Repeated /.test(move.name)) : [];
   if (of.length) { playable(other,of); told_(other,['only the same button twice in a row counts as repeated']); }
  }
  return out;
 }
 // "X Armor can absorb a single physical attack": the moves whose description says they have it.
 function armored(entry, [,name]) {
  const all = list.filter(other => status.get(other)?.state === 'playable' && new RegExp('\\bhas(?: \\w+){0,2} ' + name,'i').test(other.about || '')).flatMap(other => moves.filter(move => status.get(other).moves.includes(move.name) && move.built));
  for (const move of all) { move.armor = [1,Math.max(3,move.built.last || Math.round(move.built.length / 2))]; if (/any number of projectiles/i.test(entry.about)) move.projectileProof = move.armor; }
  if (all.length) { playable(entry,all); told_(entry,['how long into the move it lasts']); }
 }
 // The second blow held back: kept down, the move waits before it and becomes the harder version.
 function windUp(entry) {
  const all = [];
  for (const move of doubles) {
   // (the row he waits in, then the one he lets go in, where there are both)
   const held = find(move.phases[1].row + '_Hold'), goes = find(move.phases[1].row + '_Release'), first = find(move.phases[0].row), part = {n:0, variant:'', strength:null};
   const built = held && build.moveOf(held.move,{chain:goes && tools.doesOf(goes) ? [{...part, row:held, part:'before'},{...part, row:goes, part:'main'}] : [{...part, row:held, part:'main'}]});
   if (!built || built.kind === 'none') continue;
   const name = entry.title.replace(/s$/,'') + ' ' + buttonOf(move), from = (move.phases[0].frames || first.frames) + 2;
   all.push({...move, cancelFrom:undefined, free:undefined, name, followUp:true, ...(built.active ? {active:built.active} : {}), phases:built.phases.map(({lunge, ...phase}) => phase)});
   move.charge = {from, max:4, into:name};
  }
  for (const move of all) { delete move.cancelFrom; delete move.free; }
  return made(entry,all,['how long the button has to stay down']);
 }
 // Auto-doubles that land wherever the opponent stands: a row of their own ("Ranged"), after a hit from afar.
 function ranged() {
  const far = () => moves.filter(move => move.tracks && (move.state === 2 || move.state === 3)).map(move => move.name), out = [];
  if (!find(character + '_AutoDbl_Ranged_Lt') || !far().length) return out;
  for (const button of ['QP','MP','FP','QK','MK','FK']) {
   const built = build.moveOf(character + '_AutoDbl_Ranged',{strength:sizeOf(button)});
   if (built?.kind === 'follows') out.push({category:'Normal Openers and Auto Double', name:'Ranged Auto-Double ' + button, input:[button], stance:'any', state:4, free:false, cancelFrom:[2,3], onHit:true, tracks:true, ...(built.active ? {active:built.active} : {}), clipGuess:true, after:far(), phases:built.phases});
  }
  moves.push(...out);
  return out;
 }
 // An auto-double whose blows are not on his own body is one of those, too.
 function lacking() {
  for (const limb of ['P','K']) for (const size of ['lt','med','hvy']) {
   const button = {lt:'Q',med:'M',hvy:'F'}[size] + limb, stem = character + '_AutoDbl_' + limb;
   if (moves.some(move => move.name === 'Auto-Double ' + button) || !find(stem + '_' + SIZE[size])) continue;
   const built = build.moveOf(stem,{strength:size});
   if (!built || !['hit','follows','shot','scripted'].includes(built.kind)) continue;
   const move = {category:'Normal Openers and Auto Double', name:'Auto-Double ' + button, input:[button], stance:'any', state:4, free:false, cancelFrom:[2,3], onHit:true, clipGuess:true, ...(built.kind === 'follows' ? {tracks:true, ...(built.active ? {active:built.active} : {})} : built.active ? {active:built.active} : {}), phases:built.phases.map(({lunge, ...phase}) => phase)};
   moves.push(move); doubles.push(move);
  }
 }
 lacking();
 for (const entry of list) if (entry.group === 'COMBAT_TRAIT' && !status.has(entry)) {
  const [rule,found] = RULES.map(own => [own,own[0].exec(entry.about || '')]).find(([,match]) => match) || [];
  if (rule && (doubles.length || !/Double/.test(rule[0].source))) rule[1](entry,found);
 }
 ranged();
 for (const entry of list) if (/\binterrupt any grounded attack\b/i.test(entry.about || '') && status.get(entry)?.state === 'playable') for (const move of moves) if (status.get(entry).moves.includes(move.name) && !move.airborne) move.cancelFrom = [1,2,3,4];
 return {doubles};
};
