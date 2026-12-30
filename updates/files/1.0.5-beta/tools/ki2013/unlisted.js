'use strict';
// What the command list only half tells: linkers and enders it leaves out although the game's own CPU fighter plays them, the second
// half of a move called "X/Y", a blow to follow up with, and what is tacked on after an ender. The rows are all in the game's table.
const {readName, similar, toldOf, familyOf, NORMAL} = require('./rows');
const {flat, STRENGTH} = require('./moves');
const {doesOf} = require('./phases');

const HELD = 8;      // the state of a throw's hold that something can be tacked on to
const plain = row => row.replace(/(?:_(?:Begin|Start|Lt|Med|Hvy|Lnd|Atk\d*))+$/i,'');
// the rows the game's own combos (precannedcombolist.xml) are made of
const cpuRows = text => new Set([...String(text || '').matchAll(/<Sequence>([^<]*)</gi)].flatMap(([,names]) => names.toLowerCase().split('|').map(name => name.trim())).filter(Boolean));

module.exports = function unlisted(list, kit, tools, cond, {place}) {
 const {moves, rows, find, build, character} = kit, {status, told_, add, make, single} = tools;
 const movesOf = entry => status.get(entry)?.state === 'playable' ? moves.filter(move => status.get(entry).moves.includes(move.name)) : [];
 const played = () => new Set(moves.flatMap(move => (move.phases || []).map(phase => plain(phase.row || '').toLowerCase())));
 const know = (entry, made, notes) => { status.set(entry,{...status.get(entry), moves:[...new Set([...status.get(entry).moves,...made.map(move => move.name)])]}); told_(entry,notes); };

 // ---- Linkers and enders that only the CPU fighter's combos name ---- they have the input of the special of that name
 function fromCpu() {
  const start = character.toLowerCase() + '_', named = cpuRows(kit.cpuList);
  for (const row of rows) {
   const [,shadow,part,core] = new RegExp('^' + character + '_(Shdw_)?(Lnk|End1?)_(.+)$','i').exec(row.move) || [];
   // (a combo may name the start of a move only: its blows are in the rows after it)
   const strikes = one => doesOf(one) || toldOf(one).damages.length;
   if (!core || !(row.frames > 0) || !named.has(row.move.toLowerCase()) || !strikes(row) && !(/_(?:Begin|Start)$/i.test(row.move) && familyOf(rows,plain(row.move)).some(item => strikes(item.row)))) continue;
   const stem = plain(row.move), kind = /^Lnk$/i.test(part) ? 'linker' : 'ender', used = played(), name = plain(core).toLowerCase();
   if (used.has(stem.toLowerCase())) continue;
   const source = list.find(entry => /^(?:SPECIAL_MOVES|SHADOWS)$/.test(entry.group) && /_(?:Spc|Shdw)_/i.test(entry.row || '') && plain(entry.row).toLowerCase().endsWith('_' + name) && /_Shdw_/i.test(entry.row) === !!shadow && movesOf(entry).length && entry.read.ways.length === 1 && entry.read.ways[0].steps.length === 1 && !entry.read.during);
   if (!source || source.read.ways[0].steps[0].motion.length < 2) continue;
   const step = source.read.ways[0].steps[0], limb = step.buttons[0].at(-1), buttons = shadow ? step.buttons : kind === 'linker' ? ['Q' + limb,'M' + limb] : ['F' + limb];
   // (one the list does name with this input is the one)
   if (buttons.some(button => moves.some(move => move.category === (kind === 'linker' ? 'Linkers' : 'Enders') && !move.followUp && move.input.join() === [...step.motion,button].join()))) continue;
   const entry = {group:kind === 'linker' ? 'COMBO_LINKERS' : 'COMBO_ENDERS', key:source.key, name:source.name, title:source.title, row:stem, about:'', command:source.command,
    read:{ways:[{steps:[{...step, buttons}], ...(kind === 'linker' && !shadow ? {hold:'may'} : {})}], ...(source.read.mode ? {mode:source.read.mode} : {})}};
   place(entry,kind);
   // (in front of the enders: with one input the linker comes first)
   const made = movesOf(entry), at = moves.findIndex(move => move.category === 'Enders' && !made.includes(move));
   if (kind === 'linker' && at >= 0) { const own = moves.filter(move => made.includes(move)); for (const move of own) moves.splice(moves.indexOf(move),1); moves.splice(moves.findIndex(move => move.category === 'Enders'),0,...own); }
   if (made.length) know(source,movesOf(entry),['the command list does not name its ' + kind + ': the game\'s own combos have it']);
  }
 }

 // ---- The same button again ---- after a normal the CPU's combos go on with rows of normals nothing else plays, each marked as one that is chained
 // ("CHN"): the further presses of that button.
 function pressedAgain() {
  const combos = [...String(kit.cpuList || '').replace(/<!--[\s\S]*?-->/g,'').matchAll(/<Combo\b[\s\S]*?<\/Combo>/gi)].map(([combo]) => [...combo.matchAll(/<Sequence>([^<]*)</gi)].map(([,names]) => names.toLowerCase().split('|').map(name => name.trim())));
  const used = new Set(moves.flatMap(move => [move.row,...(move.phases || []).map(phase => phase.row)]).filter(Boolean).map(row => row.toLowerCase()));
  const after = name => [...new Set(combos.flatMap(steps => steps.flatMap((names,i) => names.includes(name) ? steps[i + 1] || [] : [])))];
  const chained = (name, limb) => { const row = find(name), [,,,own] = NORMAL.exec(row ? kit.picker.suffix(row) : '') || /^(Stnd|Crch)_()([PK])_/i.exec(row ? row.move.replace(/^[^_]+_/,'') : '') || []; return row?.frames > 0 && !used.has(name) && !/_Chain/i.test(name) && own?.toUpperCase() === limb && doesOf(row) === 'hit' && /\bCHN\b/.test(row.frame_data?.['Special Characteristics'] || '') ? row : null; };
  for (const normal of moves.filter(move => move.category === 'Normals' && move.row && move.input.length === 1 && move.stance !== 'air' && !move.close)) {
   const button = normal.input[0];
   for (let n = 2, from = normal.row.toLowerCase(), before = normal.name; n < 8; n++) {
    const row = after(from).map(name => chained(name,button[1])).find(Boolean), built = row && build.moveOf(row.move,{chain:[{row, part:'main', n:0, strength:null, variant:''}]});
    if (!built) break;
    const move = {category:'Command Normals', name:tools.nameOf(normal.name + ' ' + n,[]), input:[button], stance:'any', state:1, free:false, onHit:true, cancelFrom:[1], after:[before], phases:built.phases};
    Object.defineProperty(move,'built',{value:{...built, estimates:[...built.estimates,'that the same button brings the next blow (the game\'s own combos have it there)']}, enumerable:false, configurable:true});
    moves.push(move); used.add(from = row.move.toLowerCase()); before = move.name;
   }
  }
 }

 // ---- "X/Y" ---- Y is the second blow of X, which waits for the opponent to come down again; pressing sooner sends it out sooner
 // (the list of X's row has the numbers of both, those of Y last; Y's own row can only repeat one of them)
 function shareOut(first, built, blow) {
  const numbers = row => { const own = build.line?.(row.move); return own ? [own.damage,own.chip].filter(value => value > 0) : []; }, theirs = numbers(blow), lists = new Set();
  for (const move of first) {
   const main = move.phases.find(phase => phase.row === move.built?.main?.move), told = main && toldOf(move.built.main).damages;
   if (!told?.length) continue;
   lists.add(String(told));
   if (theirs.includes(told.at(-1)) && main.hits > told.length - 1) { if (told.length > 2) main.hits = told.length - 1; else delete main.hits; }
  }
  if (lists.has(String(toldOf(blow).damages))) for (const phase of built.phases) if (phase.row === blow.move) delete phase.hits;
 }
 function halves() {
  for (const entry of list) {
   both(entry);
   const [,one,two] = /^(?!Shadow)([A-Z]\w+)\/([A-Z]\w+)$/i.exec(entry.title) || [], from = two && new RegExp('_' + one + '$','i').exec(entry.row || '');
   if (!from || !/\bfollows up with\b/i.test(entry.about || '')) continue;
   const stem = entry.row.slice(0,from.index + 1) + two, family = familyOf(rows,stem).filter(item => item.part === 'main'), blow = family.find(item => doesOf(item.row) === 'hit' && toldOf(item.row).damages.length)?.row, wait = rows.find(row => row.frames > 0 && row.move.toLowerCase() === (stem + '_Charge').toLowerCase()), first = movesOf(entry).filter(move => !move.followUp && move.phases?.length);
   const built = blow && build.moveOf(blow.move), pose = wait && kit.picker.pick(wait);
   if (!built || built.kind !== 'hit' || !first.length || moves.some(move => move.phases?.some(phase => phase.row === blow.move))) continue;
   shareOut(first,built,blow);
   const buttons = [...new Set(first.map(move => move.input.at(-1)))], last = Math.max(...first.map(move => move.built?.last || 0));
   const early = buttons.map(button => ({category:'Special Moves', name:tools.nameOf(two,[],STRENGTH[button[0]]), input:[button], stance:'any', state:2, free:false, onHit:true, cancelFrom:[2], cancelMinFrame:last + 1, after:first.map(move => move.name), phases:built.phases.map(phase => ({...phase}))}));
   // (the pose X ends in for whoever hits nobody takes its frames from the wait: Y comes when the opponent is down again)
   const waits = stands => !pose || stands >= wait.frames ? [] : [{row:wait.move, clip:pose.clip, ...(stands ? {clipFrames:[stands,wait.frames - 1], rowFrom:stands} : {}), frames:wait.frames - stands, trim:true, velocityX:0, onHitOnly:true}];
   for (const move of first) move.phases = [...move.phases,...waits(move.phases.at(-1).row ? 0 : move.phases.at(-1).frames || 0),...built.phases.map(phase => ({...phase, onHitOnly:true}))];
   moves.push(...early);
   know(entry,early,[]);
  }
 }

 // (a row of Y with the very same numbers as X's: the two are one list, and Y goes on where X has hit)
 function both(entry) {
  const [,one,two] = /^Shadow ([A-Z]\w+)\/([A-Z]\w+)$/i.exec(entry.title) || [];
  if (two) for (const move of movesOf(entry)) {
   const main = move.built?.main, row = main && new RegExp('_' + one + '$','i').test(main.move) && find(main.move.replace(/_[^_]+$/,'_' + two)), built = row && doesOf(row) === 'hit' && toldOf(row).damages.length > 1 && String(toldOf(row).damages) === String(toldOf(main).damages) && build.moveOf(row.move);
   if (built?.kind === 'hit' && !move.phases.some(phase => phase.row === row.move)) move.phases = [...move.phases,...built.phases.map(({hits, lunge, ...phase}) => ({...phase, onHitOnly:true}))];
  }
 }

 // ---- "Can follow up with {FP} on hit" ----
 function followUps() {
  for (const entry of list) {
   const [,button] = /\bfollow(?:ed)?[ -]?up (?:attack )?with \{([QMF][PK])\} on hit/i.exec(entry.about || '') || [], from = button && movesOf(entry).filter(move => !move.followUp && !move.movement), core = plain(entry.row || '');
   if (!from?.length || moves.some(move => move.input.join() === button && move.after?.some(name => from.some(one => one.name === name)))) continue;
   const stem = [core,core.replace(/_Shdw_/i,'_Spc_')].map(name => rows.find(row => row.frames > 0 && new RegExp('^' + name + '_Follow_?up$','i').test(row.move))).find(Boolean)?.move;
   if (!stem) continue;
   const made = make(entry,{title:entry.title + ' Follow-up', motion:[], button, kind:'follow', stem, strength:null, rules:{onHit:true, cancelFrom:[...new Set(from.map(move => move.state || 2))], after:from.map(move => move.name)}});
   if (made.length) { moves.push(...made); know(entry,made,[]); }
  }
 }
 // ---- "Can tack on X or fire Y after a throw or any Ender" ---- rows End_Tack_On_X, _Atk2 ... with the buttons of the moves X and Y.
 // Comes last: the enders' levels and the throws have to be there. all: the finished moves
 function tackOn(all) {
  const trait = list.find(entry => /\btack on\b/i.test(entry.about || '') && !entry.read.ways.length);
  const stems = new Set(rows.filter(row => row.frames > 0).map(row => /^(\w+?_End_Tack_?On_[A-Za-z]+)(?:_Atk\d)?$/i.exec(row.move)?.[1]).filter(Boolean)), names = [];
  if (!trait) return;
  const before = [...all];
  for (const stem of stems) {
   const word = stem.split('_').at(-1).toLowerCase(), source = list.find(entry => /COMMAND/.test(entry.group) && entry.read.air !== 'only' && status.get(entry)?.state === 'playable' && entry.read.ways[0]?.steps.length === 1 && !entry.read.ways[0].steps[0].motion.length && entry.read.ways[0].steps[0].buttons.length === 1 && flat([entry.title,entry.row,entry.about].join(' ')).includes(word));
   if (!source) continue;
   const button = source.read.ways[0].steps[0].buttons[0], about = trait.about.toLowerCase();
   const enders = before.filter(move => move.category === 'Enders' && !/^Shadow /.test(move.name) && !move.movement || move.hold && !move.after && (/^(?:Back )?Throw Hold$/.test(move.name) ? /\bthrow\b/.test(about) : flat(about).includes(flat(move.name.replace(/ \(.*| Hold.*/g,'')))));
   for (const move of enders) if (move.hold) move.state ??= HELD;
   let after = enders.map(move => move.name);
   for (let n = 1; n < 4; n++) {
    const row = find(stem + (n > 1 ? '_Atk' + n : '')), built = row && build.moveOf(row.move,{chain:[{row, part:'main', n:0, strength:null, variant:''}]});
    if (!built) break;
    const name = tools.nameOf(source.title.replace(/ \(.*\)$/,'') + ' Tack-on' + (n > 1 ? ' ' + n : ''),[]);
    all.push({category:'Enders', name, input:[button], stance:'any', state:5, free:false, onHit:true, cancelFrom:n > 1 ? [5] : [...new Set(enders.map(move => move.hold ? move.state : 5))], after, ...(built.kind === 'none' ? {movement:true, onHit:undefined} : {}), phases:built.phases});
    names.push(name);
    after = [name];
   }
  }
  for (const move of all) if (move.onHit === undefined) delete move.onHit;
  if (names.length) { status.set(trait,{state:'playable', moves:names}); told_(trait,['how what he tacks on flies']); }
 }
 return {early:() => { fromCpu(); halves(); followUps(); pressedAgain(); }, tackOn};
};
Object.assign(module.exports,{cpuRows});
