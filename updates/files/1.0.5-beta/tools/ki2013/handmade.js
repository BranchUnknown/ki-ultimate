'use strict';
// A fighter with moves of his own (shago.js, sadira.js, prince.js) keeps them and their names. The game's command list is laid beside his
// finished moves: which entry is which move, what the traits tell about, and what is still missing. That is then taken over from the
// general path, which reads the same list, as long as its input is free and what it comes out of is there.
const {flat} = require('./moves');
const chains = require('./chains');
const traits = require('./traits');
const leftOut = require('./leftout');
const cancels = require('./cancels');

const LINKS = {COMBO_LINKERS:3, COMBO_ENDERS:5}, states = move => [move.state,...(move.phases || []).map(phase => phase.state)];
const where = move => [move.stance === 'any' ? 'stand' : move.stance,move.input.join(' '),move.free === false || move.after ? JSON.stringify([move.after,move.cancelFrom]) : 'free',JSON.stringify([move.mode,move.needs,move.spends])].join('|');

module.exports = function handmade(list, done, general, kit) {
 const {moves} = done, status = new Map(), notes = new Map(), donor = general.done, given = new Map(donor.entries.map((entry,i) => [list[i],entry]));
 const built = entry => status.get(entry)?.state === 'playable', named = name => moves.find(move => move.name === name);
 const playable = (entry, made) => status.set(entry,{state:'playable', moves:made.map(move => move.name)}), covered = (entry, by) => status.set(entry,{state:'covered', by});
 const guess = (entry, told) => { if (told.length) notes.set(entry,[...new Set([...(notes.get(entry) || []),...told])]); };

 // ---- Which move is it? ----
 const kindOf = move => move.finish ? 'finish' : states(move).includes(3) ? 3 : states(move).includes(5) || move.category === 'Enders' ? 5 : 0;
 // by the name on the screen, the name behind it, or the row it plays
 const rowOf = move => (move.row || move.phases?.find(phase => phase.row)?.row || '').toLowerCase(), plainName = text => flat(text.replace(/^Shadow |\bSurge\b/gi,''));
 function same(entry, move) {
  const surge = /surge/i.test(entry.title), name = flat(move.name), key = flat((entry.name || '').replace(/^SHDW_|_SURGE$|_DSH\b/gi,''));
  if (surge !== /surge/i.test(move.name)) return false;
  return name.includes(plainName(entry.title)) || key.length > 4 && name.includes(key) || !!entry.row && !LINKS[entry.group] && (rowOf(move) + '_').startsWith(entry.row.toLowerCase() + '_');
 }
 function fits(entry, move, input) {
  const {read, group} = entry, kind = LINKS[group] || 0;
  if ((input[0] === '*' ? move.input.at(-1) !== input.at(-1) || move.input.length > 2 : move.input.join() !== input.join()) || (kindOf(move) || 0) !== kind || / Hold$/.test(move.name)) return false;
  if (read.air === 'only' ? move.stance !== 'air' : move.stance === 'air' && read.air !== 'ok') return false;
  if (!!read.instinct !== !!move.mode?.includes('instinct') || move.role && !/counter|breaker/i.test(entry.title)) return false;
  const alike = same(entry,move);
  // pressed during another move: it has to come out of that one
  return read.during || read.ways.some(way => way.steps.length > 1) ? alike || !!move.after?.some(name => flat(name).includes(flat(read.during || '-'))) : alike || !move.after;
 }
 const open = new Set();   // entries with an input that none of his moves has
 function match(entry) {
  const {read} = entry, found = [];
  if (!read.ways.length) return null;
  if (/surge/i.test(entry.title)) return moves.filter(move => move.followUp && same(entry,move));
  for (const way of read.ways) {
   const {motion, buttons} = way.steps.at(-1), inputs = buttons.length ? buttons.map(button => [...motion,button]) : [motion], own = [];
   for (const input of inputs) { const all = moves.filter(move => fits(entry,move,input)), alike = all.filter(move => same(entry,move)); own.push(...(alike.length ? alike : all.slice(0,1))); }
   if (own.length) found.push(...own); else open.add(entry);
  }
  return found;
 }
 const pair = entry => entry.read.ways.length === 1 && entry.read.ways[0].steps.length === 1 && entry.read.ways[0].steps[0].buttons.join() === 'FPFK' && !entry.read.ways[0].steps[0].motion.length;
 for (const entry of list) {
  const {group, title, read} = entry;
  if (group === 'FINISHERS') { const kind = /ultimate/i.test(title) ? 'ultimate' : /stage/i.test(title) ? null : 'ultra', own = kind && moves.filter(move => move.finish === kind); if (own?.length) playable(entry,own); else if (given.get(entry)?.reason) status.set(entry,{state:'missing', reason:given.get(entry).reason}); }
  else if (read.instinct && pair(entry)) { const again = named(done.instinct?.again || kit.rules.instinct?.again); if (again) playable(entry,[again]); }
  else if (read.ways.length && !LINKS[group] && read.ways.every(way => way.steps.length === 1 && way.steps[0].buttons.join() === 'QPQK' && /^[FB]?$/.test(way.steps[0].motion.join('')))) { const own = read.ways.map(way => named(way.steps[0].motion[0] === 'B' ? 'Back Throw' : 'Throw')).filter(Boolean); if (own.length) playable(entry,own); }
  else if (group !== 'COMBAT_TRAIT') { const own = match(entry); if (own?.length) playable(entry,[...new Set(own)]); }
 }

 // ---- What the traits tell about ----
 const {cond} = general, movesOf = entry => (status.get(entry)?.moves || []).map(named).filter(Boolean), tools = {status, playable, covered, told_:guess, guess, cond, movesOf};
 const TOLD = [[/\bdouble tapping in exchange\b/i,move => move.surge],[/\bair target combo\b/i,move => move.cancelFrom?.includes(7)],[/\blaunch the opponent\b.*\bduring any Auto Double\b/i,move => move.cancelFrom?.includes(4) && move.input.join() === 'F,FK' && move.free === false],
  [/\bcombos by mashing\b/i,move => move.after?.length && /^Q[PK]$/.test(move.input.join()) && (move.category === 'Command Normals' || states(move).includes(5))]];
 for (const entry of list) if (entry.group === 'COMBAT_TRAIT') { const own = TOLD.filter(([when]) => when.test(entry.about || '')).flatMap(([,is]) => moves.filter(is)); if (own.length) playable(entry,own); }
 chains(list,{...kit, moves},tools,cond);
 traits(list,{...kit, moves},tools,done);
 cancels(list,moves,tools);
 leftOut(list,status,movesOf,guess,false);

 // ---- What is missing comes from the general path ----
 const used = new Set(moves.map(where)), added = [];
 function take(move, seen = new Set()) {
  if (named(move.name) || seen.has(move.name)) return true;
  seen.add(move.name);
  const needs = [move.into,move.charge?.into,...(move.levels || [])].filter(Boolean).map(name => donor.moves.find(other => other.name === name)), after = move.after?.filter(name => named(name) || seen.has(name));
  if (needs.some(other => !other) || move.after && !after.length || move.role || !move.followUp && used.has(where(move))) return false;
  const things = ['needs','spends','gives'].flatMap(field => Object.keys(move[field] || {})), modes = (move.mode || []).map(name => name.replace(/^!/,'')).filter(name => name !== 'instinct');
  if (modes.some(name => !moves.some(other => other.setMode === name)) || things.some(name => !donor.stock?.[name])) return false;
  for (const name of things) done.stock = {...done.stock,[name]:done.stock?.[name] || donor.stock[name]};
  const own = {...move, ...(after ? {after} : {})};
  if (move.built) Object.defineProperty(own,'built',{value:move.built, enumerable:false, configurable:true});
  moves.push(own); used.add(where(own)); added.push(own.name);
  return needs.every(other => take(other,seen));
 }
 // a longer way into a move of his that a surge follows takes the surge along
 function surging(entry) {
  const base = list.find(other => flat(other.title) === plainName(entry.title) && other.group === entry.group), [surge] = movesOf(entry), from = surge && moves.find(move => move.surge?.move === surge.name)?.surge;
  if (base && from) for (const move of movesOf(base)) if (!move.surge && added.includes(move.name)) move.surge = {...from};
 }
 for (const entry of list) if (!status.has(entry) || open.has(entry) && built(entry)) {
  const had = movesOf(entry);
  const other = given.get(entry);
  if (other?.state !== 'playable') { if (!had.length) status.set(entry,{state:'missing', reason:other?.reason || 'it was not found among his moves'}); continue; }
  const at = moves.length, own = other.moves.map(name => donor.moves.find(move => move.name === name)).filter(Boolean), taken = own.filter(move => take(move));
  if (taken.length) { playable(entry,[...had,...taken]); guess(entry,other.estimate || []); }
  else { moves.length = at; if (!had.length) status.set(entry,{state:'missing', reason:'another move of his has its input, or the move it comes out of is a different one here'}); }
 }
 for (const entry of list) if (/surge/i.test(entry.title)) surging(entry);
 return {added, entries:list.map(entry => ({entry, ...status.get(entry), ...(notes.get(entry)?.length ? {estimate:notes.get(entry)} : {})}))};
};
