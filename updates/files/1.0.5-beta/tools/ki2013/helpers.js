'use strict';
// A creature he calls and then gives orders ("summons a Skeleton minion", "commands his minion to ..."). The export has the rows of the
// orders and, in the shot table, what the creature's own attacks do ("(bony_minion)", "(bony_thrown)"), but nothing that could walk about
// by itself. So it is kept as a number, and every order sends its attack out as a shot and uses it up.
const {STRENGTH, flat} = require('./moves');

const SIZES = {lt:'_Lt',med:'_Med',hvy:'_Hvy'};
const attackOf = about => /\btoss\w*\b[^.]*\binto the air\b/i.test(about) ? 'lobbed' : /\btoss\w*\b/i.test(about) ? 'thrown' : /unique special attack/i.test(about) ? 'special' : null;

module.exports = function helpers(list, kit, tools, cond) {
 const CALLS = /\bsummons an? [A-Z]\w+ (\w+)\b/, called = list.filter(entry => entry.read.ways.length && CALLS.test(entry.about || '')), kind = called.length && CALLS.exec(called[0].about)[1].toLowerCase();
 const kinds = kind ? [...kit.build.table.keys()].filter(name => name.endsWith('_' + kind)).map(name => name.slice(0,-kind.length)) : [];
 if (!kinds.length) return null;
 const own = {name:kind[0].toUpperCase() + kind.slice(1), key:kind, max:called.length, start:0, known:true, notes:['a ' + kind + ' is a shot, gone after one attack: how fast it goes is a guess']};
 cond.things.set(kind,own);
 const effect = (entry, does) => cond.effects.set(entry,[...(cond.effects.get(entry) || []),[own,does]]), about = entry => entry.about || '';
 const orders = list.filter(entry => entry.read.ways.length && !called.includes(entry) && new RegExp('\\b(?:his|her|its|the) ' + kind + '\\b','i').test(about(entry)));
 kit.shots = new Map();
 for (const entry of called) effect(entry,{gives:1});
 for (const entry of orders) {
  const attack = attackOf(about(entry)), leaves = /\blets go\b|\bconsumes\b/i.test(about(entry));
  effect(entry,/\blets go\b/i.test(about(entry)) ? {needs:1} : {spends:1});
  if (!leaves) kit.shots.set(entry,{name:kinds[0] + (attack || kind), angle:attack === 'lobbed' ? -40 : 0, count:1});
 }

 // Orders given during a grab: with no opponent in reach he has the creature in his hand instead. They follow the grab that missed.
 function inHand() {
  for (const entry of orders) if (entry.read.during) {
   const base = list.find(other => flat(other.title) === flat(entry.read.during) && tools.status.get(other)?.state === 'playable'), tries = base ? kit.moves.filter(move => move.throw && !move.airborne && tools.status.get(base).moves.includes(move.name)) : [];
   const kin = list.find(other => other !== entry && other.title === entry.title && other.read.during === entry.read.during && other.row), stems = [entry.row,kin?.row].filter(Boolean), made = [];
   if (!tries.length) continue;
   for (const way of entry.read.ways) for (const button of way.steps[0].buttons.length ? way.steps[0].buttons : [null]) {
    const size = button ? SIZES[STRENGTH[button[0]]] : '', row = stems.flatMap(stem => [stem + size + '_' + own.name,...(stem.endsWith('_' + own.name) && stem !== entry.row ? [stem] : [])]).map(kit.find).find(Boolean) || (kit.find(entry.row || '') && new RegExp('_' + own.name + '$').test(entry.row) ? kit.find(entry.row) : null);
    const shoot = kit.shots.get(entry), built = row && kit.build.moveOf(row.move,{chain:[{row, part:'main', variant:'', strength:null}], ...(shoot ? {shoot} : {})});
    if (!built) continue;
    const move = {name:tools.nameOf(entry.title,[' with the ' + own.name],button && STRENGTH[button[0]]), category:'Special Moves', input:[...way.steps[0].motion,...(button ? [button] : [])], stance:'any', state:2, free:false, cancelFrom:[2],
     cancelMinFrame:Math.max(...tries.map(one => one.throw.frames[1])) + 2, after:tries.map(one => one.name), [/\blets go\b/i.test(about(entry)) ? 'needs' : 'spends']:{[own.name]:1},
     ...(button ? {} : {airJump:true}), ...(built.kind === 'none' || !shoot ? {movement:true} : {}), ...(/\bStagger on hit\b/i.test(about(entry)) ? {stagger:45} : {}), phases:built.phases};
    Object.defineProperty(move,'built',{value:built, enumerable:false, configurable:true});
    made.push(move);
   }
   if (made.length) { kit.moves.push(...made); tools.playable(entry,made); tools.told_(entry,[...own.notes,'that the ' + kind + ' is always within reach',...(/instinct meter/i.test(about(entry)) ? ['the Instinct it gives is not there'] : [])]); }
  }
 }
 return {own, kind, inHand};
};
