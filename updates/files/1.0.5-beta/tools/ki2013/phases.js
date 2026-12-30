'use strict';
// Turns the rows that make up one move (rows.js: familyOf) into the phases import-ki2013-standalone.js plays: the start, the
// blows, the landing, what is thrown. The rows say how long each part is and when it hits. What only the game's scripts know
// (how fast somebody or something travels, where a hit without a box reaches) is ours, and is named in "estimates".
const {framesOf, heardIn, sentOut, rangesOf, shotsOf, toldOf, familyOf, similar, readName} = require('./rows'), thingFinder = require('./things');

const SPEED = {lt:5,med:7,hvy:9};      // of a shot, and of a step toward the opponent
const FLASH = 8;                       // the start of a shadow move here; the row's own is the time everything stands still
const SHADOW_START = /_Shdw_(?:.+_)?(?:Begin|Start|Strt)\d*(?:_(?:Lt|Med|Hvy))?$/i;
const AGAIN = 5;                       // something thrown that hits several times: this many frames apart
const GLOW = 10;                       // an effect that goes with something he sends comes at most this long after it
const TAIL = 12;                       // a blow with this much left after it is over unless it connects
const ORDER = ['lt','med','hvy'];
const clamp = (value, least, most) => Math.max(least,Math.min(most,value));

// What a row does by itself: 'hit', 'shot', 'follows' (hits the opponent wherever he is), 'grab' or ''.
// (something "NoHitbox" is only there to be seen: where the row has boxes on the opponent, those are its blows)
const harmless = ({props}) => /nohitbox/i.test(props['Projectile Name']);
function doesOf(row) {
 const follows = framesOf(row,'follows').length > 0;
 if (framesOf(row,'hit').length) return 'hit';
 if (shotsOf(row).some(shot => !follows || !harmless(shot))) return 'shot';
 if (follows) return 'follows';
 return framesOf(row,'grab').length || framesOf(row,'airGrab').length ? 'grab' : '';
}
const scripted = row => { const told = toldOf(row); return told.damages.length > 0 && told.impact > 0; };

// The row for a strength: its own, else the one for all of them, else the nearest.
function choose(list, strength) {
 const far = item => item.strength === strength ? 0 : !item.strength ? 1 : 2 + Math.abs(ORDER.indexOf(item.strength) - ORDER.indexOf(strength || 'med'));
 return list.map(item => [far(item),item]).sort((a,b) => a[0] - b[0])[0]?.[1];
}

// {rows, picker (rows.js: clipPicker), energy (the colour of his shots), standIn (a clip for a row that has none), line (what the attack table
// has for a row or for something thrown, things.js), lines (the names in it), who (the fighter as the rows of those he throws call him)}
module.exports = function phaseBuilder({rows, picker, energy, standIn = () => null, line = null, lines = [], who = ''}) {
 const table = new Map(rows.filter(row => /^\(/.test(row.move)).map(row => [row.move.replace(/[()]/g,'').trim().toLowerCase(),row])), {thingOf, hurts, agrees} = thingFinder(table,line);

 // ---- Which rows ---- in the order they play. variant: the words of another version ("Air", a mode's name).
 function chainOf(stem, strength, variant = '', beside = null) {
  const kin = beside ? familyOf(rows,beside).filter(item => ['before','end','land'].includes(item.part)) : [], family = [...kin,...familyOf(rows,stem).filter(item => !kin.some(other => other.part === item.part))], wanted = variant.toLowerCase();
  const own = family.filter(item => item.variant.toLowerCase() === wanted), plain = family.filter(item => !item.variant);
  const of = (part, n, list = own) => choose(list.filter(item => item.part === part && (n === undefined || item.n === n)),strength);
  // (where the written impact is that of the blow's own row and nothing is written for a row before it, he starts with the blow's: the
  // combos the CPU has name that one too)
  const first = of('before') || of('before',undefined,plain), blow = of('main')?.row, impact = blow && toldOf(blow).impact;
  const alone = first && blow && !/_Shdw_/i.test(blow.move) && impact > 0 && !toldOf(first.row).impact && Math.abs(impact - framesOf(blow,'hit')[0]) <= 1;
  if (first && !blow && !of('grab')) { const on = leadsInto(first.row,stem,family,strength,variant); if (on.length) return [first,...on]; }
  // (a grab's second row that strikes is what it does to somebody it cannot hold, where the hold has a row of its own or both show the very same clip: the
  // hold does not go on into it. "X_Success" is the hold of "X_Attempt", and "X" the way there)
  const takes = of('main') && doesOf(of('main').row) === 'grab' && of('main').row, tries = !takes && of('main') && !doesOf(of('main').row) && /_Attempt$/i.test(of('grab')?.row.move || '');
  const instead = item => takes ? !!item && (item.row.animation?.path && item.row.animation.path === takes.animation?.path && Math.abs(item.row.frames - takes.frames) <= 2 || doesOf(item.row) === 'hit' && !!sceneOf(stem)) : tries && /_Success$/i.test(item?.row.move || '');
  // (blows, and a grab for whom they have knocked up: that comes after them)
  const after = !of('main') && of('atk') && doesOf(of('atk').row) === 'hit' && of('grab') && catchOf(stem,of('grab').row);
  const chain = [alone ? null : first,tries ? {...of('main'), approach:true} : of('main') || (after ? null : of('grab')),of('main') && of('grab') && doesOf(of('main').row) === '' ? of('grab') : null,instead(of('atk')) ? null : of('atk')];
  if (takes && instead(of('atk'))) Object.assign(chain.find(item => item?.row === takes),{lacks:true});
  for (let n = 1; n <= 9; n++) if (of('more',n) && !(n === 1 && of('atk'))) chain.push(of('more',n));
  // ("X_Attempt" only takes hold: the run up to it is in a row for each strength, "X_Lt", whose impact is that of the whole move)
  const taking = /_Attempt$/i.test(stem) && of('main')?.row, run_ = taking && doesOf(taking) === 'grab' && choose(familyOf(rows,stem.replace(/_Attempt$/i,'')).filter(item => item.part === 'main' && item.strength && !item.variant && !doesOf(item.row)),strength);
  if (run_ && toldOf(run_.row).impact > framesOf(taking,'grab')[0] + 3) chain.unshift({...run_, part:'before', approach:true});
  const end = of('end') || of('end',undefined,plain), falls = end && /fall/i.test(end.row.move), down = of('land') || of('land',undefined,plain);
  // (the blow's own row lasts to the end of what is written for it: a landing or an end beside it is another move's, unless it has numbers)
  const told = blow && toldOf(blow), struck = blow && rangesOf(framesOf(blow,'hit')).at(-1)?.[0], whole = struck && told.damages.length && told.rest > 0 && struck + told.rest - 3 <= blow.frames, own_ = item => whole && item && !toldOf(item.row).damages.length ? null : item;
  // ("X", "X2", "X3": where the first row is over before all of its numbers are made, the same goes on in the next ones)
  if (struck && !whole && !chain.some(item => ['atk','more'].includes(item?.part))) for (let n = 2; n <= told.damages.length; n++) {
   const next = rows.find(item => item.frames > 0 && item.move.toLowerCase() === blow.move.toLowerCase() + n);
   if (!next || String(toldOf(next).damages) !== String(told.damages)) break;
   chain.push({row:next, part:'more', n, strength:of('main').strength, variant});
  }
  const land = own_(down);
  chain.push(falls ? own_(end) : null,land,falls ? null : own_(end));
  // "End1_X_Lnd" alone comes out of a run every level has ("End_X"); "End1_PreX" comes before "End1_X"
  const row = name => rows.find(item => item.frames > 0 && item.move.toLowerCase() === name.toLowerCase()), run = /_End\d_/i.test(stem) && !of('main') && !of('before') && land && row(stem.replace(/_End\d_/i,'_End_')), pre = !of('before') && of('main') && row(stem.replace(/_([^_]+)$/,'_Pre$1'));
  if (run && !doesOf(run)) chain.unshift({row:run, part:'main', n:0, strength:null, variant:'', run:true}); else if (pre && !doesOf(pre)) chain.unshift({row:pre, part:'before', n:0, strength:null, variant:''});
  if (blow) chain.push(...closingOf(stem));
  const list = chain.filter((item,index) => item && chain.findIndex(other => other?.row === item.row) === index);
  return blow && !/_(?:End\d?|GA)_/i.test(stem) ? list.map(item => further(item,of('main'),strength)).filter(Boolean) : list;
 }
 // What every level of an ender closes with after the blows of its own, in rows without a number: a last blow ("End_X_Final", "End_Final_X"), a shot ("End_Shot_X":
 // only the attack table knows that it hits), or he catches them ("End_X_Grab").
 const closes = more => ({part:'close', n:0, strength:null, variant:'', ...more});
 function closingOf(stem) {
  const [,whose,name] = /^([^_]+)_End1_(.+)$/i.exec(stem) || [], named = rest => name && find_(whose + '_' + rest), last = [named('End_' + name + '_Final'),named('End_Final_' + name)].find(row => row && doesOf(row)), shot = named('End_Shot_' + name), takes = named('End_' + name + '_Grab');
  if (last) return [closes({row:last, like:likeOf(last,name)})];
  return takes && catchOf(stem,takes) || (shot && !doesOf(shot) && line?.(shot.move)?.damage > 0 ? [closes({row:shot, sends:true, like:likeOf(shot,name)})] : []);
 }
 const find_ = name => rows.find(row => row.frames > 0 && row.move.toLowerCase() === name.toLowerCase());
 // the row for the time he has somebody in his hands ("GA_X", "GA_Shdw_X")
 const sceneOf = stem => { const [,whose,shadow = '',name] = /^([^_]+)_(Shdw_)?(?:(?:Spc|Lnk|End1)_)?(.+?)(?:_Atk)?$/i.exec(stem) || []; return name && find_(whose + '_GA_' + shadow + name); };
 // Whom his blows have knocked up he catches in the air: a row that takes hold only there, and a blow in the hold's own row ("GA_X", "GA_Shdw_X").
 // -> [the first for as long as he needs to take hold, the second], or null
 function catchOf(stem, takes) {
  const [,whose,shadow = '',name] = /^([^_]+)_(Shdw_)?(?:(?:Spc|Lnk|End1)_)?(.+?)(?:_Atk)?$/i.exec(stem) || [], grab = name && find_(whose + '_' + shadow + name + '_Grab') || takes, scene = sceneOf(stem), air = grab ? framesOf(grab,'airGrab') : [];
  if (!scene || !air.length || framesOf(grab,'grab').length || !framesOf(scene,'follows').length && !framesOf(scene,'hit').length) return null;
  // (the frame data tells what it takes as the last number of the first; its line in the attack table is the one that comes nearest to that)
  const told = toldOf(grab).damages.at(-1) || toldOf(scene).damages.at(-1), own = [scene.move,whose + '_' + shadow + name].flatMap(from => lines.map(key => key.replace(/[()]/g,'')).filter(key => key.startsWith(from.toLowerCase() + '_') && !/_atk\d+$/.test(key) && !find_(key) && line(key)?.damage > 0));
  const nearest = [...new Set(own)].sort((a,b) => Math.abs(line(a).damage - told) - Math.abs(line(b).damage - told))[0];
  return [closes({row:grab, frames:air[0] + 1}),closes({row:scene, held:true, blows:nearest || told ? [{damage:nearest ? line(nearest).damage : told, ...(nearest ? {line:nearest} : {})}] : undefined})];
 }
 // A row that closes an ender mostly has no clip of its own, or one far too short: the row that is as long and strikes on the same frames shows it, else the special of its name.
 function likeOf(row, name) {
  const flat = text => text.toLowerCase().replace(/_/g,''), own = picker.pick(row), kin = rows.filter(other => other !== row && other.frames > 0 && !/_End\d?_|_Shdw_|_GA_|ThrowReact|^\(/i.test(other.move) && flat(other.move).includes(flat(name)));
  if (own && row.animation?.path && (picker.framesOfClip(own.clip) || 1) * 2 > row.frames) return null;
  return kin.find(other => other.frames === row.frames && String(framesOf(other,'hit')) === String(framesOf(row,'hit'))) || kin.find(other => /_Spc_/i.test(other.move)) || null;
 }
 // The start of a shadow move without a row to go on in: the one with the very same numbers, which is the shadow move's own for an ender or a
 // linker ("X_Shdw_End_Y_Begin" into "X_Shdw_Y"), or the nearest where there is one for each distance ("X_Shdw_Y_Close").
 function leadsInto(start, stem, family, strength, variant) {
  const same = row => ['damages','rest','stun'].every(key => String(toldOf(row)[key]) === String(toldOf(start)[key])), own = stem.replace(/_Shdw_(?:End|Lnk)_/i,'_Shdw_');
  if (!/_Shdw_/i.test(stem) || !toldOf(start).damages.length) return [];
  const on = own === stem ? family.filter(item => item.part === 'main' && /^close$/i.test(item.variant)) : chainOf(own,strength,variant).filter(item => item.part !== 'before');
  return on.some(item => item.part === 'main' && (doesOf(item.row) || scripted(item.row)) && same(item.row)) ? on : [];
 }
 // The blow's own row can make every hit the frame data lists. Then a further row that strikes too is another move's: what the same button does
 // when it is pressed again, or a stronger version's. (null: it is not played. mute: it is, and strikes nobody.)
 function further(item, main, strength) {
  const told = toldOf(main.row), strikes = row => rangesOf(framesOf(row,'hit')).map(([from]) => from), thrown = row => shotsOf(row).map(({props}) => props['Trigger Frame'] || 1), made = [...strikes(main.row),...thrown(main.row)].sort((a,b) => a - b);
  if (item === main || !['atk','more','land','end'].includes(item.part) || !['hit','shot'].includes(doesOf(item.row)) || !told.damages.length || made.length < told.damages.length) return item;
  const numbers = toldOf(item.row).damages, another = item.strength && strength && item.strength !== strength;
  // (what is written for the blow is over when its row is)
  if (told.rest && [told.impact,made[0],made.at(-1)].some(at => at && Math.abs(at + told.rest - 1 - main.row.frames) <= 3)) return null;
  if (another && (!numbers.length || main.strength === strength && String(numbers) !== String(told.damages))) return null;
  return numbers.length || hurts(item.row.move) ? item : ['land','end'].includes(item.part) ? {...item, mute:true} : null;
 }

 // ---- Shots ----
 const shapeOf = name => /dagger|arrow|knife|kunai|bullet|carbine|spine/i.test(name) ? 'kunai' : /web|widow/i.test(name) ? 'web' : 'energy';
 // how somebody reacts to a shot, where only the shot's own row in the table says so (the same steps as hitProps in the converter)
 function reactionOf(found) {
  const {stun} = toldOf(found);
  if (!stun) return undefined;
  const [record,recordStun] = stun < 14 ? [10,10] : stun < 22 ? [5,18] : [3,27], where = found.frame_data['Hit Location'];
  return {record, level:where === 'Low' ? 'low' : where === 'Overhead' ? 'overhead' : 'mid', stun:Math.min(stun,recordStun*2), recordStun};
 }
 const aimed = row => shotsOf(row).filter(shot => shot.props['Spawn Relative To Target'] && !harmless(shot));
 // Its effects, each with the frames it comes on.
 function effectsOf(row) {
  const by = new Map();
  for (const {class: type, props} of row.events) if (type === 'FXTriggerProps' && props['Effect Key']) { const key = props['Effect Key'] + ' ' + props['Bone Attachment']; by.set(key,new Set([...(by.get(key) || []),props['Trigger Frame'] || 1])); }
  return [...by.values()].map(ticks => [...ticks].sort((a,b) => a - b));
 }
 // When what is thrown right onto the opponent lands: [from, to] of the row. Some rows have the boxes for it, else a few frames after it is sent.
 // (want: how many hits the frame data lists, where all of them are this row's)
 function landsOf(row, impact, want = 0) {
  if (!aimed(row).length) return [];
  // (a box with a name of its own is a blow of its own, also right after the one before)
  const named = row.events.filter(({class: type, props}) => type === 'HitboxProps' && props['Relative To Opponent'] && props['Hit Name']).map(({props}) => props['Trigger Frame'] + 1), boxes = rangesOf(framesOf(row,'follows'));
  if (boxes.length) return boxes.flatMap(([from,to]) => { const starts = [from,...named.filter(at => at > from && at <= to).sort((a,b) => a - b)]; return starts.map((at,n) => [at,(starts[n + 1] ?? to + 1) - 1]); });
  const sent = aimed(row).map(({props}) => props['Trigger Frame'] || 1).sort((a,b) => a - b);
  // (an effect that goes with each thing he sends and then comes again: the script sends that one, as long before it as the last)
  const glows = effectsOf(row).find(ticks => ticks.length > sent.length && sent.every((t,n) => ticks[n] >= t && ticks[n] - t <= GLOW)), after = glows && glows[sent.length - 1] - sent.at(-1);
  if (glows) sent.push(...glows.slice(sent.length).map(tick => tick - after));
  const lands = sent.map(t => clamp(impact > t ? impact : t + 5,1,row.frames)).map(t => [t,Math.min(row.frames,t + 3)]).filter(([from],index,all) => !index || from > all[index-1][1]);
  for (let n = lands.length; n && n < want && lands.at(-1)[0] + AGAIN + 3 <= row.frames; n++) lands.push([lands.at(-1)[0] + AGAIN,lands.at(-1)[0] + AGAIN + 3]);
  return lands;
 }
 // (most: how many hits its one shot may make, where the numbers it repeats are those of several rows. want: as in landsOf. tells: the row
 // that has the numbers, where this one has none. room: frames of the move after this row, for a shot that goes on hitting)
 function thrown(row, strength, air, most = 6, want = 0, tells = row, room = 0) {
  const lineOf = ({props}) => thingOf(tells,props['Projectile Name']);
  let own = shotsOf(row).filter(({props}) => !props['Spawn Relative To Target'] && !/nohitbox/i.test(props['Projectile Name']));
  // (something it leaves behind that does no harm is not one of its hits)
  if (own.length > most && own.some(shot => hurts(lineOf(shot)))) own = own.filter(shot => hurts(lineOf(shot)));
  const at = ({props}) => clamp(props['Trigger Frame'] || 1,1,row.frames), ahead = ({props}) => props['Offset Z'] ?? .8;
  own.sort((a,b) => at(a) - at(b));
  // one after the other farther and farther out: each bursts where it appears
  const row_ = own.length > 2 && own.every((shot,index) => !index || ahead(shot) > ahead(own[index-1]));
  const shots = own.map(shot => {
   const {props} = shot, name = props['Projectile Name'].trim(), damageRow = lineOf(shot), found = table.get(damageRow.toLowerCase()), pitch = ((props['Pitch Direction in Degrees'] || 0) + 540) % 360 - 180;
   const stays = row_ || /trap|lightning/i.test(name), reaction = !toldOf(row).stun && found && reactionOf(found);
   return {sprite:/trap/i.test(name) ? 'trap' : shapeOf(name), ...(energy ? {color:energy} : {}), tick:at(shot), damageRow, speed:stays ? 0 : SPEED[strength] || SPEED.med,
    angle:pitch ? -pitch : air ? 40 : 0, lifetime:stays ? 10 : 90, offset:[ahead(shot),props['Offset Y'] ?? (props['Spawn From Ground Plane'] ? .6 : 1.2)], ...(reaction ? {hit:reaction} : {})};
  });
  // one shot that hits several times: as many, close behind each other
  // (or, where all the numbers of the move are this row's, the last of several: as many as those)
  const hits = shots.length === 1 ? toldOf(table.get(shots[0].damageRow.toLowerCase())).damages.slice(-most) : [], before = shots.length - 1, more = shots.length ? Math.min(6,Math.max(hits.length,want - before)) : 0;
  const final = shots.at(-1), gap = before > 0 ? Math.max(3,final.tick - shots.at(-2).tick) : AGAIN;
  for (let n = 1; n < more; n++) shots.push({...final, tick:Math.min(row.frames + room,final.tick + n * gap), nth:n + 1, last:n === more - 1, ...(hits[n] ? {told:hits[n]} : {})});
  // an air move ends at the landing, some 20 frames away: throw everything before that
  if (air && shots.length && shots.at(-1).tick > 16) shots.forEach((shot,index) => { shot.tick = 4 + Math.round(12 * index / Math.max(1,shots.length-1)); });
  return shots;
 }
 // A hit the row only has numbers for (the script makes it): sent out from him on the frame the game says it lands. It flies where the
 // tables know something thrown with the row's numbers or of its name, and else reaches about as far as an arm with something in it.
 const FLIES = /shot|missile|bolt|arrow|grenade|gun|sticky|rain|scatter|bullet|carbine|fireball/i, coreOf = row => readName(row.move.replace(/^[^_]+_(?:(?:Spc|Shdw|Lnk|End\d?|Cmd|Jmp|Air)_)*/i,'')).core;
 function guessed(row, told, tick, strength, air) {
  const core = coreOf(row), alike = [...table.keys()].map(key => [similar(core,readName(key).core),key]).sort((a,b) => b[0] - a[0])[0], named = alike?.[0] >= .55 ? alike[1] : null;
  // (a stronger version that hits with something besides: what the others of its name throw)
  const thing = thingOf(row) || rows.filter(other => other !== row && other.frames > 0 && other.move.split('_')[1] === row.move.split('_')[1] && coreOf(other) === core && other.move[0] !== '(').map(other => thingOf(other)).find(name => name && told.damages.some(value => agrees(name,value)));
  // The line of each hit: the thing's, else the row's own, as long as it can be the one with these numbers. Where neither is, a line without a
  // second number for the guard leaves only that the numbers are what the hits take.
  const lineFor = value => thing && agrees(thing,value) ? {damageRow:thing} : agrees(row.move,value) ? {} : line?.(row.move) && !line(row.move).chip || thing ? {damage:value, ...(thing ? {damageRow:thing} : {})} : named ? {damageRow:named} : {};
  const flies = !!named || FLIES.test(row.move + ' ' + (thing || '')), count = Math.min(6,told.damages.length), gap = Math.max(3,Math.min(6,Math.floor((row.frames - tick) / Math.max(1,count))));
  return {flies, shots:Array.from({length:count},(_,n) => ({sprite:flies ? shapeOf(row.move + (thing || named || '')) : 'energy', ...(energy ? {color:energy} : {}), tick:clamp(tick + n * gap,1,row.frames),
   ...lineFor(told.damages[n]), row:row.move, ...(n ? {nth:n + 1, last:n === count - 1} : {}), told:told.damages[n],
   speed:flies ? SPEED[strength] || SPEED.med : 6, angle:air ? 40 : 0, lifetime:flies ? 70 : 10, offset:[.8,1.1]}))};
 }

 // The shot an ender closes with: it leaves him so long before the end of its row as he is written to need after it hits. (thing: what the text calls it)
 const leaves = (row, rest) => clamp(rest ? row.frames - rest : Math.round(row.frames * .4),1,row.frames);
 function lastShot(part, {damages, rest}, thing) {
  const damage = damages.at(-1), name = thing && agrees(thing.name,damage) ? thing.name : null;
  return [{sprite:shapeOf(name || part.row.move), ...(energy ? {color:energy} : {}), closes:true, tick:leaves(part.row,rest), ...(name ? {damageRow:name} : damage ? {damage} : {}), row:part.row.move, speed:SPEED.hvy, angle:0, lifetime:60, offset:[.8,1.2]}];
 }

 // What the description says it throws, by its row in the table: when it leaves the hand is ours where no row says it.
 function sent(part, {name, angle = 0, count = 1}, strength, air) {
  const at = clamp(part.told.impact || Math.round(Math.min(22,part.frames * .4)),1,part.frames), tick = air ? Math.min(at,14) : at, damage = toldOf(table.get(name)).damages[0];
  return {flies:true, shots:Array.from({length:Math.min(6,count)},(_,n) => ({sprite:shapeOf(name), ...(energy ? {color:energy} : {}), tick:Math.min(part.frames,tick + (count > 3 ? n * 4 : 0)), ...(damage ? {damageRow:name} : {damage:4}), ...(/minion/.test(name) ? {speed:3} : {speed:SPEED[strength] || SPEED.hvy}),
   angle:angle + (count > 1 && count <= 3 ? (n - (count - 1) / 2) * 12 : 0), lifetime:/minion/.test(name) ? 200 : 90, offset:[.8,/minion/.test(name) ? .6 : 1.2]}))};
 }

 // ---- Clips ----
 // Parts in a row that play the same clip each get their piece of it, at its own speed. Where the rows are longer than the clip a
 // piece starts early enough to have something left to show; what does not hit may also play slower.
 function shareClips(parts) {
  for (let from = 0; from < parts.length;) {
   let to = from + 1;
   while (to < parts.length && parts[to].clip === parts[from].clip && parts[to].from === undefined) to++;
   const group = parts.slice(from,to), length = picker.framesOfClip(group[0].clip) || 1;
   let before = 0;
   for (const part of group) {
    // (a row with blows that is as long as the clip shows it from its start, whatever came before)
    const whole = !part.from && Math.abs(length - part.frames) <= 2 && part.frames === part.row.frames;
    const start = whole && part.hits.length ? 0 : part.from ?? Math.round(Math.min(before,Math.max(0,length - .6 * part.frames))), left = length - 1 - start;
    before += part.frames;
    if (whole && (group.length === 1 || part.hits.length)) continue;
    // (a row cut short cannot be stretched: its hits would come earlier)
    part.stretch = left < part.frames && (!part.hits.length || part.weak && part.frames === part.row.frames);
    if (!(part.stretch && group.length === 1)) part.clipFrames = [start,Math.max(start + 1,start + Math.min(left,part.frames))];
   }
   from = to;
  }
 }
 function clipFor(row, near) {
  const found = picker.pick(row);
  if (found) return found;
  // a blow borrows one that lands like it; what does not hit goes on with the clip of the part beside it
  const borrowed = doesOf(row) === 'hit' || scripted(row) ? standIn(row) : null, other = near.map(item => picker.pick(item.row)).find(Boolean);
  return borrowed || (other ? {clip:other.clip, weak:true} : standIn(row));
 }

 // The frame data has him busy longer than the row of the blow is: what follows is a row all levels of an ender share ("End_X",
 // "End_X_Lnd"), or "X_Out", and where the export has none he stands in the last pose.
 function goOn(parts, end, missing) {
  if (missing <= 4 || missing > 60) return;
  const own = end.row.move.replace(/_Atk\d$/i,''), special = own.replace(/_Shdw_End_/i,'_Shdw_'), all = own.replace(/_End\d_/i,'_End_');
  const names = special !== own ? [special + '_Falling',special + '_Lnd'] : all === own ? [own + '_Out'] : [all,all + '_Falling',all + '_Final',all + '_Finish',all + '_Lnd',all.replace(/_End_/i,'_End_Final_')];
  for (const name of names) {
   const row = missing > 4 && rows.find(item => item.frames > 0 && item.move.toLowerCase() === name.toLowerCase()), found = row && !doesOf(row) && picker.pick(row);
   if (!found) continue;
   const frames = Math.min(missing,row.frames);
   parts.push({row, part:'end', n:0, strength:null, variant:'', does:'', hits:[], told:toldOf(row), frames, ...found, weak:undefined});
   missing -= frames;
  }
  const last = parts.at(-1), length = picker.framesOfClip(last.clip) || 1;
  if (missing > 4 && length > 2) parts.push(waiting(last,length,missing));
 }
 // the last pose of a part, for some more frames
 const waiting = ({row, clip}, length, frames) => ({row, part:'end', n:0, strength:null, variant:'', does:'', hits:[], told:{damages:[]}, frames, clip, pose:[length - 2,length - 1]});

 // ---- The move ----
 // -> null (no rows, or no clip to show) or {phases, kind: 'hit'|'shot'|'follows'|'grab'|'scripted'|'none', main (its striking row), first and last
 // (frames of the move it strikes on), length, active? (where the converter cannot see them), estimates, weak}
 // shoot: what the game says it throws where the rows have nothing of it: {name (a row of the table), angle, count}
 // ender: {shot (the same for the shot it closes with)}. Any other move only goes on in the row he catches them with where it landed: `caught` (moves.js)
 function moveOf(stem, {strength = null, variant = '', air = false, lunge = false, shoot = null, ender = null, beside = null, chain = chainOf(stem,strength,variant,beside)} = {}) {
  const blow_ = chain.findLastIndex(item => doesOf(item.row) === 'hit'), caught = blow_ >= 0 && !air && !chain.some(item => item.part === 'close') ? catchOf(stem,chain.slice(blow_ + 1).find(item => doesOf(item.row) === 'grab')?.row) : null;
  if (caught && ender) chain = [...chain.slice(0,blow_ + 1),...caught];
  if (air) chain = chain.filter(item => !['land','end'].includes(item.part) || doesOf(item.row));
  // further parts that do nothing are other ways to go on, not this move's end
  while (chain.length > 1 && chain.at(-1).part === 'more' && !doesOf(chain.at(-1).row) && !scripted(chain.at(-1).row)) chain = chain.slice(0,-1);
  if (!chain.length) return null;
  const parts = chain.map(item => ({...item, does:item.mute ? '' : item.held ? 'hit' : item.sends ? 'shot' : doesOf(item.row), hits:item.mute ? [] : framesOf(item.row,item.held ? 'follows' : 'hit'), told:toldOf(item.row), frames:item.frames || item.row.frames, ...(clipFor(item.like || item.row,chain) || {})})).filter(part => part.clip);
  const has = kind => parts.some(part => part.does === kind), kind = has('hit') ? 'hit' : has('shot') ? 'shot' : has('follows') ? 'follows' : has('grab') ? 'grab' : parts.some(part => scripted(part.row)) || shoot ? 'scripted' : 'none';
  if (!parts.length) return null;
  const strikes = part => kind === 'scripted' ? part === (parts.find(other => other.part !== 'before' && scripted(other.row)) || parts.find(other => other.part !== 'before') || parts.at(-1)) : kind === 'hit' || kind === 'shot' ? ['hit','shot'].includes(part.does) : kind !== 'none' && part.does === kind;
  const at = Math.max(0,parts.findIndex(strikes)), main = parts[at], estimates = [], approach = parts.find(part => part.approach), impact = approach ? approach.told.impact : Math.max(0,...parts.slice(0,at + 1).map(part => part.told.impact || 0));
  const windows = part => kind === 'hit' ? part.hits : kind === 'follows' ? framesOf(part.row,'follows') : kind === 'grab' ? [...framesOf(part.row,'grab'),...framesOf(part.row,'airGrab')] : part.does === 'shot' ? shotsOf(part.row).map(({props}) => clamp(props['Trigger Frame'] || 1,1,part.frames)).sort((a,b) => a - b) : [];

  // the start: the game says on which frame the move first hits, the striking row on which of its own
  const lead = parts.slice(0,at), own = windows(main)[0] || (kind === 'scripted' ? main.told.impact || 1 : 1), shadow = /_Shdw_/i.test(main.row.move);
  if (kind !== 'none') {
   // (a run lasts until he is there, and in a combo he is)
   const wait = impact > own + 3 || lead.some(part => part.run) ? Math.max(2,impact - own) : undefined, sum = lead.reduce((total,part) => total + part.frames,0);
   for (const part of lead) if (part.part !== 'close') part.frames = shadow && part.part === 'before' ? Math.min(FLASH,part.frames) : clamp(Math.round((wait ?? Math.min(20,sum)) * part.row.frames / sum),2,part.row.frames);
  } else if (shadow) for (const part of parts) if (part.part === 'before') part.frames = Math.min(FLASH,part.frames);
  // the blows: each lasts until the next one, or is over where it does not connect
  const last = parts.findLastIndex(strikes);
  for (let i = at; i < last; i++) {
   const hits = windows(parts[i]), tail = hits.length ? parts[i].frames - hits.at(-1) : 0, next = parts[i+1];
   // (what an ender closes with comes when his row is over)
   if (!hits.length || next.part === 'close') continue;
   // (a landing with blows of its own is the next one of them)
   if (next.part === 'land' && !strikes(next)) parts[i].frames = Math.min(parts[i].frames,hits.at(-1) + 4);
   else if (tail >= TAIL && kind === 'hit') { parts[i].endOnHit = true; for (let n = i + 1; n < parts.length; n++) parts[n].onHitOnly = true; }
  }
  // the landing: the clip runs on long after the feet are down, and the frame data has the real length
  const end = parts[last < 0 ? parts.length - 1 : last], after = parts.slice((last < 0 ? parts.length : last) + 1).reduce((sum,part) => sum + part.frames,0), rest = end.told.rest || main.told.rest, struck = windows(end).at(-1);
  if (after && struck) {
   const first = windows(end)[0], total = rest ? first + rest - after : struck + 8, fall = total - end.frames, length = picker.framesOfClip(end.clip) || 1;
   end.frames = clamp(total,Math.min(end.frames,struck + 3),end.frames);
   // (its row is over while he is still in the air, and the landing has one of its own: he falls in the last pose)
   if (kind === 'hit' && !air && fall > 4 && fall <= 60 && length > 2 && parts[parts.indexOf(end) + 1].part === 'land') parts.splice(parts.indexOf(end) + 1,0,waiting(end,length,fall));
  }
  else if (kind === 'hit' && !air && !after && struck && end.told.rest && end.told.stun) goOn(parts,end,windows(end)[0] + end.told.rest - end.frames);
  const flash = parts.filter(part => shadow && part.part === 'before' && part.frames <= FLASH);
  for (const part of parts) if (part.part === 'close') {
   const whole = picker.framesOfClip(part.clip) || 1;
   // (he catches them in the clip of the blow, and what he does then is the end of it; a shot leaves on the same frame of the special's clip)
   if (part.held && part.clip === main.clip) part.from = Math.max(0,whole - 1 - part.frames);
   else if (parts[parts.indexOf(part) + 1]?.held) Object.assign(part,{clip:main.clip, weak:undefined});
   else if (part.sends && part.like) part.from = Math.max(0,(toldOf(part.like).impact || 1) - leaves(part.row,main.told.rest));
  }
  shareClips(parts.filter(part => !flash.includes(part) && !part.pose));

  // as the converter wants them
  let offset = 0, first = 0, final = 0;
  // (all the numbers are one row's, and it throws: as many hits as that)
  const alone = kind === 'shot' && parts.filter(strikes).length === 1, want = alone && !/_End\d?_/i.test(main.row.move) ? Math.max(...parts.map(part => part.told.damages.length)) : 0;
  const tells = alone && !main.told.damages.length && parts.find(part => part.told.damages.length)?.row || undefined, phases = [], active = [], landed = [];
  let later = [];
  for (const part of parts) {
   const phase = {row:part.row.move, clip:part.clip}, hits = strikes(part) ? windows(part).filter(t => t <= part.frames) : [];
   if (part.pose) { delete phase.row; Object.assign(phase,{clipFrames:part.pose, frames:part.frames, velocityX:0}); }   // (the row again would strike and sound again)
   else if (flash.includes(part)) Object.assign(phase,{clipFrames:[0,Math.min(4,(picker.framesOfClip(part.clip) || 5) - 1)], frames:part.frames, velocityX:0});
   else if (part.clipFrames || part.stretch) Object.assign(phase,{...(part.clipFrames ? {clipFrames:part.clipFrames} : {}), frames:part.frames, ...(part.stretch ? {} : {trim:true})});
   if (part.mute) phase.boxes = NO_BLOW;
   if (part.blows) phase.blows = part.blows;
   if (part.endOnHit) phase.endOnHit = true;
   if (part.onHitOnly) phase.onHitOnly = true;
   const reach = shoot && kind === 'scripted' && strikes(part) ? sent(part,shoot,strength,air) : kind === 'scripted' && strikes(part) ? guessed(part.row,part.told.damages.length ? part.told : parts.find(other => scripted(other.row)).told,clamp(part.told.impact || impact - offset,1,part.frames),strength,air) : null;
   // (an ender has one row for all three strengths)
   let shots = [...later,...(reach ? reach.shots : part.sends ? lastShot(part,main.told,ender?.shot) : strikes(part) ? thrown(part.row,/_End\d?_/i.test(part.row.move) && !/_Shdw_/i.test(part.row.move) ? null : strength,air,part.told.damages.length || 6,want,tells,air ? 0 : parts.slice(parts.indexOf(part) + 1).reduce((sum,other) => sum + other.frames,0)) : [])];
   // (one that hits several times goes on doing so after its row)
   later = shots.filter(shot => shot.nth && shot.tick > part.frames).map(shot => ({...shot, tick:shot.tick - part.frames}));
   shots = shots.filter(shot => shot.tick <= part.frames);
   // (its boxes make every hit it is told: what it throws besides is the same blow, farther out)
   if (part.does === 'hit' && hits.length && part.told.damages.length && Math.max(rangesOf(hits).length,Math.min(hits.length,part.told.damages.length)) >= part.told.damages.length) shots = [];
   if (reach || part.sends) estimates.push(part.sends || reach.flies ? 'the way and speed of what it throws' : 'how far its hit reaches');
   if (shots.length) phase.projectiles = shots;
   // (what it sends right onto the opponent, hit by hit: their lines in the attack table)
   const onto_ = strikes(part) && !shots.length ? aimed(part.row).sort((a,b) => (a.props['Trigger Frame'] || 1) - (b.props['Trigger Frame'] || 1)).map(({props}) => thingOf(part.row,props['Projectile Name'])).filter(name => line && hurts(name)) : [];
   if (onto_.length) phase.things = onto_;
   if (strikes(part)) for (const [from,to] of landsOf(part.row,part.told.impact,want)) if (from <= part.frames) active.push([offset + from,offset + Math.min(to,part.frames)]);
   // more hits than boxes: the game counts them in its script
   if (kind === 'hit' && hits.length && part.part !== 'close') {
    // (rows that repeat the same numbers share them, and so do further ones that have none and what closes the move. Only a row without numbers goes by another's)
    const count = rangesOf(hits).length, own = part.told.damages, others = parts.filter(other => other !== part && strikes(other) && (other.part === 'close' || !other.told.damages.length || String(other.told.damages) === String(own))).reduce((sum,other) => sum + (other.sends ? 1 : rangesOf(windows(other)).length),0);
    const said = own.length ? own.length - others : parts.filter(strikes).length === 1 ? Math.max(...parts.map(other => other.told.damages.length)) : 0;
    if (said > count && said <= hits.length && said <= 8) phase.hits = said;
   }
   if (lunge && part === main && !shots.length && kind !== 'none' && !picker.steep(phase.clip) && !sentOut(part.row)) phase.lunge = {speed:SPEED[strength] || SPEED.med, frames:Math.min(24,hits.at(-1) || part.frames)};
   // (as far as another special of this strength goes, in the time he has)
   if (part.approach && !air) phase.lunge = {speed:Math.round((SPEED[strength] || SPEED.med) * 240 / part.frames) / 10, frames:part.frames};
   if (air) Object.assign(phase,{airborne:true, velocityX:0});
   landed.push(...rangesOf(hits).map(([from,to]) => [offset + from,offset + to]));
   if (hits.length || shots.length) { first ||= offset + (hits[0] || shots[0].tick); final = offset + (hits.at(-1) || shots.at(-1).tick); }
   phases.push(phase);
   offset += part.frames;
  }
  // thrown right onto the opponent: hits that stand on him, as long as nothing else of the move hits
  const onto = kind === 'shot' && active.length && !phases.some(phase => phase.projectiles?.length);
  // shots without a box of their own: the frame data still says when the move first hits
  let struckAt = 0;
  if (kind === 'shot' && !onto && !phases.some(phase => phase.projectiles?.length)) {
   const {damages, impact:told} = toldOf(main.row);
   if (!damages.length || !told || told > offset) return null;
   for (let n = 0; n < damages.length; n++) active.push([Math.min(offset - 3,told + n * 8),Math.min(offset,told + n * 8 + 3)]);
   struckAt = told;
  }
  if (struckAt || onto && parts.some(part => strikes(part) && aimed(part.row).length && !framesOf(part.row,'follows').length)) estimates.push('when it lands on the opponent');
  if (onto || struckAt) { first = active[0][0]; final = active.at(-1)[0]; }
  if (parts.some(part => strikes(part) && part.weak)) estimates.push('which clip it plays');
  if (parts.some(part => part.endOnHit)) estimates.push('that it goes on only after a blow that lands');
  if (parts.some(part => part.lacks)) estimates.push('what it does to somebody it cannot hold is not there');
  // (gain: the written advantage of the row he holds them in)
  const held = parts.find(part => part.held)?.row, gain = parseInt(held?.frame_data?.['Frame Advantage on Hit'],10);
  return {phases, kind:onto || struckAt ? 'follows' : kind, main:main.row, windows:landed, first, last:final, length:offset, held:!!held, ...(gain > 0 ? {gain} : {}), ...(caught && !ender && last >= 0 ? {caught, struckIn:last} : {}), estimates, weak:parts.filter(part => part.weak).map(part => [part.row.move,part.clip]),
   ...(onto || struckAt ? {active:[...active].sort((a,b) => a[0] - b[0]).filter(([from],index,all) => !index || from > all[index-1][1])} : {})};
 }
 // (boxes that end before they begin: only the hold's own `active` strikes, not each blow that is shown)
 const NO_BLOW = {hit:{from:1e6,to:0}};
 // The one who is held has a row of his own ("ThrowReactF_<fighter>", "ThrowReact_X_<fighter>"). Where it is over before the hold is, he has met the ground
 // by then: the clips the model has of him are as long as his row and end there. (0: nothing tells it)
 const short = name => name.toLowerCase().replace(/_|of/g,''), named = short(who), theirs = new Map();
 for (const row of rows) { const name = /^ThrowReact_?(.+)$/i.exec(row.move)?.[1]; if (named && name && row.frames > 0 && short(name).endsWith(named)) theirs.set(short(name).slice(0,-named.length),row); }
 const heldAs = row => short(row.move.replace(/^[^_]+_/,'').replace(/GA_/i,'').replace(/^Throw([FB])$/i,'$1'));
 function landsAt(row, length) {
  const core = heldAs(row), plain = core.replace(/(?:lt|med|hvy)$/,''), own = theirs.get(core) || theirs.get(plain) || [...theirs].find(([name]) => name.replace(/(?:lt|med|hvy)$/,'') === plain)?.[1];
  return own && own.frames < length - 3 ? own.frames + 1 : 0;
 }
 // A hold: its row and the further ones it goes on with ("GA_X", "GA_X_Atk1" ...), as phases that only show; when the last blow lands. grab: the row
 // that took hold, whose recovery tells when he can act again.
 function holdOf(row, grab = null) {
  const built = moveOf(row.move,{});
  if (!built || built.length < 10) return null;
  const phases = built.phases.map(({endOnHit, onHitOnly, hits, lunge, projectiles, things, ...phase}) => ({...phase, velocityX:0, boxes:NO_BLOW})), rowOf = name => rows.find(item => item.frames > 0 && item.move.toLowerCase() === String(name).toLowerCase()), long = phase => phase.frames || rowOf(phase.row)?.frames || 0;
  let length = built.length, heard = 0, at = 0;
  // (where a direction would bring a row of its own, "_Neutral" goes on without one, over the rest of the same clip)
  const on = phases.length === 1 && (rowOf(row.move + '_Neutral') || rowOf(row.move.replace(/_(?:Lt|Med|Hvy)$/i,'') + '_Neutral')), whole = on && picker.framesOfClip(phases[0].clip);
  if (on && Math.abs(whole - length - on.frames) <= 4) { phases.push({row:on.move, clip:phases[0].clip, clipFrames:[length,whole - 1], frames:on.frames, trim:true, velocityX:0, boxes:NO_BLOW}); length += on.frames; }
  for (const phase of phases) { const {blows, shakes} = heardIn(rowOf(phase.row) || {}), last = Math.max(blows.at(-1) || 0,shakes.at(-1) || 0); if (last) heard = at + last; at += long(phase); }
  const struck = built.windows.at(-1)?.[0] || landsAt(row,length), release = Math.max(3,Math.min(length - 6,struck || heard || Math.round(length * .6)));
  // (that can be before the last pose is over)
  const rest = grab ? toldOf(grab).rest : 0;
  if (rest > release + 6 && rest <= length && length - rest <= 30) {
   let over = length - rest + 1;
   length = rest - 1;
   while (over > 0) { const last = phases.pop(), left = long(last) - over; if (left > 0) phases.push({...last, frames:left, trim:true}); over = -left; }
  }
  return {release, struck, length, weak:built.weak.length > 0, stands:theirs.has(heldAs(row) + 'stagger'), phases};
 }
 return {chainOf, moveOf, holdOf, landsAt, thrown, landsOf, table, hurts, line};
};
Object.assign(module.exports,{doesOf, scripted, choose, SPEED, FLASH, SHADOW_START});
