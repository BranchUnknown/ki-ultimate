'use strict';
// A grab that does not let go: "waiting automatically performs X", a blow "(up to 3 times)" out of it, "air version always performs X". He keeps the
// other one in his hand, his blows leave him there, and what he does in the end comes by itself. Without these words a hold lets go at its end, and a
// blow out of it does so too (moves.js, follow.js). Nothing in here knows a fighter.
const {flat} = require('./moves');

module.exports = function keepHolds(list, kit, {status, nameOf, told_, HOLD}) {
 const {moves, rows, find, build, line} = kit, told = entry => status.get(entry)?.state === 'playable' ? status.get(entry).moves : [], movesOf = entry => moves.filter(move => told(entry).includes(move.name)), names = made => made.map(move => move.name);
 const core = row => row.replace(/^[^_]+_(?:GA_)?/i,''), frames = phase => phase.frames || find(phase.row)?.frames || 0;
 // the attack table's line for a row that only a script strikes with: "(X_Followup_Drop)" for "X_Drop"
 const damageOf = row => { const [first,...rest] = core(row).split('_'); return [core(row),[first,'Followup',...rest].join('_')].map(name => line?.('(' + name + ')')).find(Boolean)?.damage; };
 // the same phases, in a combo's state after so many frames: something can be pressed from there on
 const openFrom = (phases, at) => {
  let start = 0;
  return phases.flatMap(phase => {
   const all = frames(phase), cut = at - start, [from,to] = phase.clipFrames || [0,all - 1], part = (first, last) => ({...phase, clipFrames:[from + first,Math.min(to,from + last)], rowFrom:(phase.rowFrom || 0) + first, frames:last - first + 1, trim:true});
   start += all;
   return cut >= all ? [phase] : cut <= 0 ? [{...phase, state:2}] : [part(0,cut - 1),{...part(cut,all - 1), state:2}];
  });
 };
 for (const entry of list) {
  const about = entry.about || '', by = flat(/\bwaiting automatically performs ([^.]+)\./i.exec(about)?.[1]), inAir = by && flat(/\bair version always performs ([^.]+)\./i.exec(about)?.[1]) === by;
  const kin = by ? list.filter(other => flat(other.read.during) === flat(entry.title) && movesOf(other).some(move => move.hold)) : [], ends = kin.find(other => flat(other.title) === by);
  if (!ends) continue;
  const holds = movesOf(entry).filter(move => move.followUp && move.hold), high = holds.filter(move => inAir && move.airborne), low = holds.filter(move => !move.airborne);
  const after = made => kin.flatMap(movesOf).filter(move => move.hold && move.after.some(name => names(made).includes(name))), out = after(low), last = out.find(move => movesOf(ends).includes(move));
  if (!last) continue;
  for (const move of out) move.damage = damageOf(move.phases[0].row) ?? move.damage;
  // ---- In the air ---- nothing can be pressed: he does it at once, in the row for up there where the export has one
  const sky = find(last.phases[0].row.replace(/_GA_/i,'_GA_Air_')), fall = high.length && build.holdOf(sky?.frames > 0 ? sky : find(last.phases[0].row));
  if (fall) {
   const gone = names(after(high));
   for (const hold of high) { Object.assign(hold,{phases:fall.phases, active:[[fall.release,fall.release + 2]], hold:{...hold.hold, until:fall.release - 1}, hit:last.hit, hard:true, damage:last.damage}); delete hold.state; }
   for (let i = moves.length - 1; i >= 0; i--) if (gone.includes(moves[i].name)) moves.splice(i,1);
  }
  // ---- On the ground ---- he lifts him first, and then the other one hangs there: for as long as that one's own row for it ("ThrowReact_X_Hold")
  const {after:_, cancelFrom, cancelMinFrame, airJump, free, ...same} = last, byItself = {...same, name:nameOf(last.name + ' (Waiting)',[]), input:low[0].input, followUp:true, phases:last.phases.map(phase => ({...phase}))};
  for (const hold of low) {
   const all = hold.phases.reduce((sum,phase) => sum + frames(phase),0), hangs = rows.find(row => row.frames > 0 && row.move.toLowerCase().startsWith(('ThrowReact_' + core(hold.phases[0].row).replace(/_(?:Lt|Med|Hvy)$/i,'') + '_Hold').toLowerCase()));
   Object.assign(hold,{phases:openFrom(hold.phases,all > hangs?.frames ? all - hangs.frames : hold.hold.until + 1), active:[], hold:{distance:HOLD}, into:byItself.name});
   for (const field of ['state','hit','damage']) delete hold[field];
  }
  // ---- The blows ---- each leaves him there, and what comes next can be pressed once it has landed
  const blows = kin.find(other => /\(up to \d+ times\)/i.test(other.about || '')), most = Number(/\(up to (\d+) times\)/i.exec(blows?.about || '')?.[1]) || 0, strikes = most ? out.filter(move => movesOf(blows).includes(move)) : [];
  const again = {...low[0], name:nameOf(entry.title + ' Hold (Again)',[]), phases:low[0].phases.filter(phase => phase.state === 2)}, before = [...names(low),...(most ? [again.name,...names(strikes)] : [])];
  for (const move of out) Object.assign(move,{after:before, cancelMinFrame:1});
  for (const move of strikes) {
   Object.assign(move,{phases:openFrom(move.phases,move.active.at(-1)[1]), hold:{distance:HOLD, keep:{most, then:byItself.name}}, into:again.name, hit:{record:3, level:'mid', stun:48, recordStun:27, push:0}});
   delete move.state;
  }
  moves.push(byItself,...(most ? [again] : []));
  status.get(ends).moves = [...told(ends),byItself.name];
  if (most) status.get(blows).moves = [...told(blows),again.name];
  told_(entry,['from when something can be pressed with the opponent in hand']);
 }
};
