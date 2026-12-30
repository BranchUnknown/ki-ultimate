'use strict';
// What cuts a move short, as far as its own text says it: "can be canceled into X, Y or Z", "can be shadow canceled", "can be jump canceled", "can
// Special/Shadow cancel out of the recovery", "can be canceled into after normal attacks". Each becomes a copy of that move which comes out of the ones
// named in "after" ("X after Y"). Runs last: the throws, the dashes and the enders have to be there. When it opens is in the game's scripts: here it
// does once the last blow has touched, and out of a throw once the other one is let go. Nothing in here knows a fighter.
const HELD = 8, OTHER = 9;      // the state of a throw's hold (as in unlisted.js), and of a move nothing came out of so far

module.exports = function cancels(list, moves, {status, guess, cond}) {
 const own = entry => status.get(entry)?.state === 'playable' ? moves.filter(move => status.get(entry).moves.includes(move.name)) : [], names = all => all.map(move => move.name), once = all => [...new Set(all)];
 const open = move => move.stance !== 'air' && !move.airborne, free = move => !move.followUp && !move.after && !move.needs && !move.role && !move.finish, same = (a, b) => a.stance === b.stance && a.input.join() === b.input.join();
 // out of a grab something comes once he has let go, so out of its hold
 const sources = entry => once(own(entry).map(move => move.throw ? moves.find(other => other.name === move.into && other.hold) : move)).filter(move => move && (move.hold || !move.followUp));
 const classed = (group, category) => list.filter(entry => entry.group === group).flatMap(own).filter(move => free(move) && open(move) && move.category === category);
 const shadows = () => classed('SHADOWS','Shadow Moves'), specials = () => classed('SPECIAL_MOVES','Special Moves');

 // The moves a phrase names, in the group it means: "Shadow X and Shadow Y", "the X Linker", "Shadow Moves"; "X Enders" are the ones whose text calls them so.
 function named(text, self) {
  if (/^(?:any )?Shadow (?:Moves?|Attacks?)\b/i.test(text)) return shadows();
  if (/^(?:any )?Special (?:Moves?|Attacks?)\b/i.test(text)) return specials();
  const [,word,kind] = /\b(?:([A-Z]\w+) )?(Linker|Ender)s?\b/.exec(text) || [], group = kind && 'COMBO_' + kind.toUpperCase() + 'S', found = [];
  let left = text;
  for (const entry of list.filter(one => one.title !== self.title && own(one).length && (kind ? one.group === group : !/^COMB|^INSTINCT|^FINISH/.test(one.group))).sort((a,b) => b.title.length - a.title.length)) {
   const at = new RegExp('\\b' + entry.title.trim().replace(/[^\w ]/g,'\\$&') + '\\b','i').exec(left);
   if (at) { left = left.slice(0,at.index) + '|' + left.slice(at.index + at[0].length); found.push(entry); }
  }
  if (kind && !found.length && word) found.push(...list.filter(entry => entry.group === group && new RegExp('\\b' + word + ' ' + kind + '\\b').test(entry.about || '')));
  const all = found.flatMap(entry => { const every = own(entry).filter(move => !move.followUp), low = every.filter(open); return low.length ? low : every; });
  return all.filter(move => !move.dash || !/\bforward\b/i.test(text) || move.input[0] === 'F');
 }

 const jobs = [];
 // (the throws forward and backward say the same: one copy for both)
 function job(title, from, to, rules) {
  for (const move of from) {
   const state = rules.state ?? (move.state ??= move.hold ? HELD : OTHER), {state:_, ...told} = rules, {last} = move.built || {}, phases = move.phases || [], start = phases.slice(0,-1).reduce((sum,phase) => sum + (phase.frames || 0),0);
   if (!move.hold && !move.movement && move.category !== 'Normals' && last) told.cancelMinFrame = last + 1 - (last > start ? start : 0);
   const goal = to.filter(one => !from.includes(one) && (!one.mode || JSON.stringify(one.mode) === JSON.stringify(move.mode))), key = JSON.stringify([names(goal),state,told]), there = jobs.find(one => one.key === key);
   if (there) { there.from = once([...there.from,move]); there.titles = once([...there.titles,title]); } else jobs.push({key, state, to:goal, rules:told, from:[move], titles:[title]});
  }
 }

 for (const entry of list) {
  const about = entry.about || '', from = sources(entry);
  if (!from.length || /TRAIT/.test(entry.group)) continue;
  if (/\bcan (?:also )?(?:be )?jump cancel(?:ed)?\b(?! if)/i.test(about)) for (const move of from) if (move.hold) move.jumpCancel = true;
  // the other way round: this one comes out of the normals
  const [normals,air] = /\bcan be cancell?ed into (?:off of |after |out of |with |from )?(?:any |most |all )?(air )?normal/i.exec(about) || [];
  if (normals) { job('a Normal',moves.filter(move => move.category === 'Normals' && free(move) && open(move) === !air),own(entry).filter(move => free(move) && !move.cancelFrom?.length),{onHit:true, state:air ? 6 : 1}); continue; }
  const touched = {...(from.every(move => move.movement && !move.hold) ? {} : {onHit:true})}, [,kinds] = /\bcan ((?:special|shadow)(?:\/(?:special|shadow))?) cancel out of the recovery\b/i.exec(about) || [];
  if (kinds) { for (const move of from) move.phases.at(-1).state = OTHER; job(entry.title,from,[...(/special/i.test(kinds) ? specials() : []),...(/shadow/i.test(kinds) ? shadows() : [])],{...touched, state:OTHER}); continue; }
  if (/\bshadow cancell?ed\b/i.test(about)) job(entry.title,from,shadows(),touched);
  for (const [,text] of about.matchAll(/\b(?:cancel(?:s|l?ed)? into|be followed up with) (?:the |a )?([^.\n]+)/gi)) {
   const to = named(text,entry), buff = [...(cond?.things.values() || [])].find(thing => thing.variant && text.includes('when ' + thing.name));
   for (const rules of buff ? [{spends:{[buff.name]:1}},{mode:['instinct']}] : [{}]) if (to.length) job(entry.title,from,to,{...(/\bon whiff\b/i.test(text) ? {} : touched), ...rules});
  }
 }
 const made = [];
 for (const {state, to, rules, from, titles} of jobs) {
  const after = once(from.flatMap(move => [move.name,...(move.levels || [])])), title = titles.length > 1 ? titles.reduce((a,b) => a.split(' ').filter(word => b.split(' ').includes(word)).join(' ')) : from.length < 2 && !from[0].hold ? from[0].name : titles[0];
  for (const move of to) {
   // (not one that comes out of there anyway, or has an entry of its own that says so)
   const mode = rules.mode || move.mode, spends = {...move.spends,...rules.spends}, like = other => other.category === move.category && same(other,move) && !other.followUp && (!other.mode || String(other.mode) === String(mode)) && Object.keys(other.spends || {}).every(name => spends[name]);
   if ([...moves,...made].some(other => other.cancelFrom?.includes(state) && (!other.after || after.every(name => other.after.includes(name))) && (like(other) || other.name.startsWith(move.name.replace(/ \((?:Quick|Medium|Fierce)\)$/,'') + ' after ') && !other.mode && !rules.mode && !rules.spends))) continue;
   const {free:_, onHit, cancelMinFrame, after:__, ...rest} = move;
   made.push({...rest, ...rules, ...(Object.keys(spends).length ? {spends} : {}), name:move.name + ' after ' + title + (rules.mode ? ' (Instinct)' : ''), ...(move.phases ? {phases:move.phases.map(phase => ({...phase}))} : {}), free:false, cancelFrom:[state], after});
  }
 }
 // (a linker out of a normal comes before the special with the same input)
 moves.unshift(...made.filter(move => move.category === 'Linkers'));
 moves.push(...made.filter(move => move.category !== 'Linkers'));
 for (const entry of list) if (jobs.some(one => one.titles.includes(entry.title) && made.some(move => move.after.includes(one.from[0].name)))) guess(entry,['from when on it can be canceled']);
 return made;
};
