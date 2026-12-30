'use strict';
// An ender's four levels. The game has each of them as rows of its own: "End3_X", "End3_X_Atk2" and "End3_X_Atk3" are three blows.
// Which level comes out depends on the combo (js/engine/native-ki2013.js); here every level is a move, and the first one turns into
// it. The export has no clips for single levels: a blow looks like the first level's, on the frame it strikes, and the last one ends
// as the first level does. Nothing in here knows a fighter.
const {framesOf, lateOf, rangesOf, toldOf} = require('./rows');
const {doesOf} = require('./phases');

const LEVELS = [2,3,4], ROOM = 12, APART = 12;                  // the least he has left after his last blow; from here on two blows are two swings
const NUMBER = /_End[12]?(?=_|$)/i, OWN = /_End[12](?=_|$)/i;   // "End1_X" (or "End2_X" where there is no first); "End_X" is every level's
const HOLD = {record:3, level:'mid', recordStun:27, push:0}, HELD = 40;   // what keeps the opponent there until the next blow, and for how long at least
const without = ({hits, projectiles, lands, things, endOnHit, onHitOnly, ...phase}) => phase;
const sum = (list, of) => list.reduce((total,item) => total + of(item),0);

// {find (a row by its name), attacks (the frames a row hits on), lengths (of the clips), lines (how many blows the damage table has for
// a row), build () -> the builder of phases.js}
module.exports = function enderLevels(profile, {find, attacks, lengths, lines = () => 0, build}) {
 // ---- Rows ----
 const rowOf = phase => phase.row ? find(phase.row) : undefined, frames = phase => phase.frames || rowOf(phase)?.frames || lengths.get(phase.clip) || 0;
 // the same row of a level, where it has one of its own
 const at = (name, level) => { const row = find(name.replace(NUMBER,'_End' + level)); return row && row.move.toLowerCase() !== name.toLowerCase() ? row : undefined; };
 const does = row => doesOf(row) || (lateOf(row) ? 'late' : ''), lengthOf = row => Math.max(row.frames,lateOf(row));
 // what it sends right onto the opponent (fewer: as many of them as a level's numbers leave)
 const fewer = new Map(), landing = row => build().landsOf(row).slice(0,fewer.get(row));
 // when it strikes, as [from, to]: its boxes, what it throws right onto the opponent, or the frames its shots leave him
 function strikesOf(row) {
  const kind = does(row);
  if (kind === 'late') return [[lateOf(row),lateOf(row)]];
  if (kind === 'shot') return [...landing(row),...build().thrown(row,null,false,1).map(({tick}) => [tick,tick])].sort((a,b) => a[0] - b[0]);
  if (kind === 'grab') return rangesOf([...framesOf(row,'grab'),...framesOf(row,'airGrab')]).slice(0,1);
  return [...(kind === 'hit' ? rangesOf([...attacks(row)].sort((a,b) => a - b)) : []),...(kind ? rangesOf(framesOf(row,'follows')) : [])].sort((a,b) => a[0] - b[0]);
 }
 const startOf = row => strikesOf(row)[0]?.[0] || 1, last = row => strikesOf(row).at(-1)?.[0] || 1;
 // The rows of a level in the order they play.
 function chainOf(stem, level) {
  const start = at(stem,level);
  if (!start) return [];
  const names = [start.move,start.move.replace(/_Start$/i,'')], chain = [start];
  for (const end of ['_Grab',...['',1,2,3,4,5,6,7,8,9].map(n => '_Atk' + n)]) {
   const row = names.map(name => find(name + end)).find(Boolean);
   if (row && !chain.includes(row) && (end !== '_Grab' || does(row))) chain.push(row);
  }
  return chain;
 }
 // The numbers a level has, at most five (the table has no more), and which of its rows are only shown: one that strikes without a number, where
 // the others make exactly the blows that are told.
 const MOST = 5, numbersOf = chain => { const all = chain.map(row => toldOf(row).damages); return all[0]?.length ? all[0] : all.sort((a,b) => b.length - a.length)[0] || []; };
 function trimmed(chain) {
  const told = numbersOf(chain).length, bare = row => does(row) && !toldOf(row).damages.length, own = chain.filter(row => does(row) && !bare(row));
  if (!told || told >= MOST || !chain.some(bare) || sum(own,row => strikesOf(row).length) !== told) return {chain, mute:null};
  const final = chain.indexOf(own.at(-1)), kept = chain.filter((row, index) => index > final || !bare(row));
  return {chain:kept, mute:kept.find((row, index) => index > kept.indexOf(own.at(-1)) && bare(row)) || null};
 }

 // ---- Looks ----
 const swings = strikes => strikes.map(([from]) => from).filter((tick, index, all) => !index || tick - all[index-1] >= APART);
 const paceOf = phase => phase.trim ? phase.pace || 1 : ((phase.clipFrames?.[1] ?? lengths.get(phase.clip) - 1) - (phase.clipFrames?.[0] || 0)) / Math.max(1,frames(phase) - 1);
 const struckOn = phase => phase.projectiles ? [phase.projectiles[0].tick] : swings(phase.lands || (rowOf(phase) ? strikesOf(rowOf(phase)).map(([from,to]) => [from - (phase.rowFrom || 0),to]).filter(([from]) => from > 0 && from <= frames(phase)) : []));
 // the frame of its clip that a phase of the first level strikes on: with its first swing, with its last
 const momentOf = (phase, which) => (phase.clipFrames?.[0] || 0) + ((struckOn(phase).at(which) || 1) - 1) * paceOf(phase);
 // A row in the look of a phase: the clip is where it strikes when the row does. Blows that are far apart get a swing each where the clip has
 // no more of them, and one that comes later than the clip's a slower start.
 function show(look, row, {pace, strikes, length}) {
  const ends = lengths.get(look.clip) - 1, ticks = swings(strikes), pieces = [];
  const piece = (from, until, start, speed) => pieces.push({...without(look), row:row.move, rowFrom:from || undefined, clipFrames:[Math.max(0,Math.min(ends - 1,Math.round(start))),ends], frames:until - from, trim:true, pace:Math.abs(speed - 1) > .02 ? Math.round(speed * 100) / 100 : undefined});
  const early = momentOf(look,0) - ((ticks[0] || 1) - 1) * pace, onward = ticks.length > 1 && early > -3 && early + (ticks.at(-1) - 1) * pace <= ends + 8;
  const beats = onward || !ticks.length ? [ticks[0] || 1] : ticks, moment = momentOf(look,onward ? 0 : -1);
  let from = 0;
  beats.forEach((tick, index) => {
   const next = beats[index+1], over = Math.max(tick,...strikes.filter(range => range[0] >= tick && range[0] < (next || Infinity)).map(range => range[1]));
   const until = next ? Math.max(over + 1,next - 1 - Math.floor(moment / pace)) : length, lead = tick - from - 1, start = moment - lead * pace;
   if (start > -4 || moment < 2) piece(from,until,start,pace);
   else { piece(from,tick - 1,0,moment / lead); piece(tick - 1,until,moment,pace); }
   from = until;
  });
  return pieces;
 }
 // what a row does, given to the pieces that show it
 function share(pieces, {shots, lands, hits, strikes}) {
  const longest = [...strikes].sort((a,b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
  return pieces.map(piece => {
   const from = piece.rowFrom || 0, until = piece === pieces.at(-1) ? Infinity : from + piece.frames, here = tick => tick > from && tick <= until, own = shots.filter(shot => here(shot.tick)), onto = lands.filter(range => here(range[0]));
   const more = hits === 1 ? strikes.filter(range => here(range[0])).length > 1 ? 1 : 0 : hits && longest && here(longest[0]) ? hits - strikes.length + strikes.filter(range => here(range[0])).length : 0;
   return {...piece, ...(more ? {hits:more} : {}), ...(own.length ? {projectiles:own.map(shot => ({...shot, tick:shot.tick - from}))} : {}), ...(onto.length ? {lands:onto.map(([a,b]) => [a - from,b - from])} : {})};
  });
 }

 // ---- The levels of one ender ---- -> their names, the second level's first
 function levelsOf(move) {
  const acts = phase => { const row = rowOf(phase); return !!row && (does(row) !== '' || !!phase.projectiles?.length); }, guess = what => move.built?.estimates.push(what);
  const own = pattern => move.phases.findIndex(phase => pattern.test(phase.row || '') && acts(phase)), first = own(OWN) < 0 ? own(NUMBER) : own(OWN);
  if (first < 0) return [];
  // (frames the profile itself says he strikes on go with the phase they fall in)
  let offset = 0;
  const phases = move.phases.map(phase => {
   const from = offset, until = offset += frames(phase), lands = (move.active || []).filter(range => range[0] > from && range[0] <= until).map(([a,b]) => [a - from,b - from]);
   return lands.length ? {...phase, lands} : phase;
  });
  const main = phases[first], base = rowOf(main), stem = base.move.replace(/_Atk\d*$/i,''), name = move.name.replace(/ \((?:Quick|Medium|Fierce)\)$/,''), made = new Map(), below = new Map(), ends = phase => lengths.get(phase.clip) - 1;
  // (a phase that goes its own way, or shows a part of a row that others show as well, stays as it is)
  const ownWay = phase => ['path','fall','untilLanding','zip','teleport','synthetic','jump'].some(key => phase[key] !== undefined) || phases.some(other => other !== phase && other.row && other.row === phase.row);
  const pose = phase => !phase.row && phase.clip === main.clip && phase.clipFrames?.[1] === phase.clipFrames?.[0] + 1;
  // what closes every level strikes in rows without a number, after the blows of the level's own
  const closers = OWN.test(base.move) ? phases.slice(first + 1).filter(phase => acts(phase) && !OWN.test(phase.row)) : [], sent = closers.at(-1)?.projectiles;
  // the numbers the first level has beside its blows (those of what closes it, of a throw after it, of what he leaves behind): every level has them
  const mine = [...new Set(phases.slice(first).filter(phase => acts(phase) && !closers.includes(phase)).map(rowOf))], beside = Math.max(0,toldOf(base).damages.length - (does(base) ? sum(mine,row => Math.max(strikesOf(row).length,mine.length > 1 ? 0 : lines(row))) : main.projectiles?.length || 0));
  for (const level of LEVELS) {
   const {chain, mute} = trimmed(chainOf(stem,level)), acting = chain.map(row => row !== mute && does(row) !== '');
   if (!chain.length) continue;
   const told = toldOf(chain[0]), numbers = numbersOf(chain), damages = numbers.slice(0,Math.max(0,closers.length && numbers.length === MOST ? Math.min(MOST,sum(chain,row => strikesOf(row).length)) : numbers.length - beside));
   const sends = chain.filter(row => does(row) === 'shot' && landing(row).length && landing(row).length === strikesOf(row).length);
   if (damages.length && numbers.length < MOST && sends.length === 1) fewer.set(sends[0],Math.max(1,damages.length - sum(chain,row => row === sends[0] ? 0 : strikesOf(row).length)));
   // More damages than blows: the script makes the rest out of a row that shows nothing, as it does in the first level.
   const left = damages.slice(sum(chain,row => strikesOf(row).length)), script = left.length && main.projectiles && !does(base) && !acting.at(-1) ? chain.at(-1) : null;
   if (!acting.includes(true) && !script) continue;
   const rows = script ? chain : chain.slice(0,acting.lastIndexOf(true) + 1), final = rows.at(-1), spare = script ? null : chain[rows.length], room = lengthOf(final) - last(final), blowsOf = sum(rows,row => strikesOf(row).length);
   // A grab every level has comes after the blows of its own. Where a level's rows stop short, it goes on with those of the level below.
   const short = OWN.test(base.move) && !spare && room < ROOM && does(base) === 'hit' && lengthOf(base) - last(base) >= room + ROOM && !(damages.length && blowsOf >= damages.length);
   const shared = short || !OWN.test(base.move) && does(base) === 'grab' && !rows.some(row => does(row) === 'grab');
   if (short) { rows.push(...(below.get(level - 1) || [])); below.set(level,[...rows]); }
   // How many hits a row makes, where that is not how many boxes it has. All in one row: as many as the table has lines for or as are told. Two
   // rows: the last one its own, the first one what else is told. As many rows as are told: one each, whichever of its boxes touches.
   const counts = new Map(), room_ = row => does(row) === 'hit' ? attacks(row).size : framesOf(row,'follows').length;
   if (!shared && rows.every(row => ['hit','follows'].includes(does(row)))) {
    if (chain.length === 1) counts.set(final,Math.min(room_(final),Math.max(blowsOf,lines(final),damages.length)));
    else if (damages.length && numbers.length < MOST) {
     const more = damages.length - blowsOf;
     if (more > 0 && rows.length === 2 && room_(rows[0]) >= strikesOf(rows[0]).length + more) counts.set(rows[0],strikesOf(rows[0]).length + more);
     if (more < 0 && rows.length === damages.length) for (const row of rows) counts.set(row,1);
    }
   }
   // he has what is written for him after his last blow in that blow's own row
   const enough = !shared && !closers.length && told.rest > 0 && lengthOf(final) >= last(final) + told.rest - 4;
   // The first level's other parts: a level's own where it has them, else the first level's.
   const other = phase => {
    const row = rowOf(phase), same = row && at(row.move,level);
    if (!same) return [phase];
    return chain.includes(same) ? [] : [{...phase, row:same.move, ...(same.frames === row.frames ? {} : {frames:same.frames, trim:true, clipFrames:[phase.clipFrames?.[0] || 0,ends(phase)]})}];
   };
   // (his own part before the blow is the level's too)
   const before = phases.slice(0,first).flatMap(phase => OWN.test(phase.row || '') ? other(phase).filter(done => done.row !== phase.row) : [phase]);
   // the last blow looks like the first level's last one
   const closing = phases.findLast((phase, index) => index > first && phase.row !== main.row && acts(phase) && chain.includes(at(rowOf(phase).move,level))) || main, shown = rowOf(closing), next = phases[phases.indexOf(closing) + 1];
   const after = phases.slice(first + 1).flatMap(phase => {
    if (phase.row && phase.row === main.row) return [closing === main && !shared && lengthOf(final) === lengthOf(base) ? {...phase, row:final.move} : phase];
    if (!phase.row) {
     // (what still comes after the pose, a landing, is part of the recovery)
     const wait = pose(phase) && told.rest > 0 && !shared ? last(final) + told.rest - lengthOf(final) - sum(phases.slice(phases.indexOf(phase) + 1),frames) : 0;
     return spare || pose(phase) && enough ? [] : [wait > 4 && wait <= 60 ? {...phase, frames:wait} : phase];
    }
    return enough && !acts(phase) ? [] : other(phase);
   });
   const blow = (row, index) => {
    const closes = row === final && !shared, kind = does(row), look = closes ? closing : main, following = rows[index+1] || (shared ? base : closers.length ? rowOf(closers[0]) : null), given = look.projectiles;
    if (kind === 'grab') return [{...look, row:row.move}];
    let strikes = strikesOf(row), shots = row !== script && ['shot','hit'].includes(kind) ? build().thrown(row,null,false,closes ? 1 + left.length : 1) : [];
    if (row === script) {
     const gap = Math.max(3,given.length > 1 ? given[1].tick - given[0].tick : 6);
     shots = left.map((damage, n) => { const {damageRow, ...shot} = given[Math.min(n,given.length - 1)]; return {...shot, damage, tick:Math.min(row.frames,given[0].tick + n * gap)}; });
     strikes = shots.map(({tick}) => [tick,tick]);
    }
    // what he throws holds the opponent until the next one is there, but for the last
    shots = shots.map((shot, n) => {
     const wait = shots[n+1] ? shots[n+1].tick - shot.tick : following ? row.frames - shot.tick + (following === script ? struckOn(closing)[0] || 1 : startOf(following)) : 0;
     return wait > 0 ? {...shot, hit:{...HOLD, stun:Math.max(HELD,wait + ROOM)}} : shot;
    });
    const count = counts.get(row), what = {shots, lands:kind === 'shot' ? landing(row) : [], hits:count && count !== strikes.length ? count : 0, strikes};
    if (!closes) {
     // a row he goes on from as soon as he touches: then comes the hold the game has for it
     const scene = kind === 'hit' && strikes.length === 1 && strikes[0][1] - strikes[0][0] >= 20 ? find(row.move.replace(/_Grab$/i,'').replace(/^([^_]+)_/,'$1_GA_')) : null;
     // (one that would go on for longer than the opponent is held gives way soon after its blow)
     const over = Math.max(0,...strikes.map(range => range[1])), long = !scene && kind === 'hit' && row.frames - over > HELD, ahead = {still:true, velocityX:3, homing:true};
     if (long) guess('when a level goes on with its next blow');
     const held = scene ? [{...without(main), row:scene.move, clipFrames:[Math.max(0,Math.min(ends(main) - 1,Math.round(momentOf(main,-1)))),ends(main)], frames:scene.frames, trim:true, still:true, velocityX:0}] : [];
     return [...share(show(main,row,{pace:1, strikes, length:long ? over + ROOM : lengthOf(row)}),what).map(part => ({...part, ...ahead, ...(scene ? {endOnHit:true} : {})})),...held];
    }
    const alike = lengthOf(row) === frames(look) && (row === script || strikes.length === strikesOf(shown).length && Math.abs(last(row) - last(shown)) <= 1);
    if (ownWay(look) || alike) return share([{...without(look), row:row.move}],what);
    // (its clip goes on in the next part: the same piece of it, however long this row is)
    if (next?.row && next.clip === look.clip && after.includes(next)) return share([{...without(look), row:row.move, clipFrames:look.clipFrames || [0,ends(look)], frames:lengthOf(row), trim:undefined}],what);
    return share(show(look,row,{pace:paceOf(look), strikes, length:lengthOf(row)}),what);
   };
   const blows = rows.flatMap((row, index) => index < rows.length - 1 && move.ladderPhases ? move.ladderPhases(row,startOf(row)) : blow(row,index));
   // what ends it, where the row of his last blow leaves him no time for that
   const tail = spare && !shared && room < ROOM ? [{...without(closing), row:spare.move, clipFrames:[Math.max(0,Math.min(ends(closing) - 1,Math.max(Math.round(momentOf(closing,-1) + room),ends(closing) - spare.frames))),ends(closing)], frames:spare.frames, trim:true, velocityX:0}] : [];
   const {cancelFrom, active, strikes, ...rest} = move, title = name + ' ' + level, done = [...before,...blows,...tail,...(shared ? [main] : []),...after];
   // (a shot is the last thing that strikes)
   const shot = !shared && (final === script || does(final) === 'shot') && blows.findLast(phase => phase.projectiles || phase.lands), ends_ = shot && shot.projectiles && shot.projectiles.at(-1).tick > (shot.lands?.at(-1)[0] || 0);
   made.set(level,title);
   if (!profile.moves.some(one => one.name === title)) profile.moves.push({...rest, name:title, followUp:true, ...(done.some(phase => phase.lands) || rows.some(row => framesOf(row,'follows').length) ? {tracks:rest.tracks || true} : {}), ladder:damages, first:base.move, ...(sent || !closers.length && ends_ ? {closes:'shot'} : {}), phases:done});
  }
  if (!made.size) return [];
  // (the first level's own blow holds them for what closes it as well)
  if (closers.length) Object.assign(move,{ladder:toldOf(base).damages.slice(0,Math.max(1,toldOf(base).damages.length - beside)), first:base.move, ...(sent ? {closes:'shot'} : {})});
  // Some have rows for the first and the last only: what is between them is the next lower one again.
  const most = Math.max(...made.keys());
  for (const level of LEVELS) {
   if (level > most || made.has(level)) continue;
   if (made.has(level - 1)) { made.set(level,made.get(level - 1)); guess('its levels between the first and the last'); continue; }
   const {cancelFrom, ...rest} = move, title = name + ' ' + level;
   made.set(level,title);
   if (!profile.moves.some(one => one.name === title)) profile.moves.push({...rest, name:title, followUp:true});
   guess('its levels between the first and the last');
  }
  // (the first level's own row has the numbers of one level, not of all: it makes as many blows as it has boxes, or lines in the table)
  const kept = Math.max(strikesOf(base).length,lines(base));
  if (find(stem.replace(NUMBER,'_End2') + '_Atk2') || lines(base) && move.phases[first].hits > kept) { if (lines(base) > strikesOf(base).length) move.phases[first].hits = kept; else delete move.phases[first].hits; }
  return LEVELS.filter(level => made.has(level)).map(level => made.get(level));
 }

 for (const move of [...profile.moves]) {
  if (move.category !== 'Enders' || move.followUp || move.levels) continue;
  if (move.meterCost || /^Shadow /.test(move.name)) {   // a shadow ender keeps its hits and grows (shadow_ender1 to 4 in defaultdamagescaling.xml)
   const {cancelFrom, ...rest} = move;
   move.levels = LEVELS.map((level, index) => { const name = move.name + ' ' + level; profile.moves.push({...rest, name, followUp:true, scale:[.8,1.05,1.35][index]}); return name; });
   move.scale = .5;
   continue;
  }
  const names = levelsOf(move);
  if (names.length) move.levels = names;
 }
};
