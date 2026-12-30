'use strict';
// A fighter's whole move list from the game's own command list: every entry in turn, the plain ones first, then those that need
// another move to be there (a follow-up, an opener that is a special). moves.js makes the single moves. What is left over is
// said with a reason. Nothing in here knows a fighter.
const moveList = require('./moves');
const conditions = require('./conditions');
const followers = require('./follow');
const traits = require('./traits');
const helpers = require('./helpers');
const chains = require('./chains');
const extras = require('./extras');
const leftOut = require('./leftout');
const finishers = require('./finishers');
const unlisted = require('./unlisted');
const keepHolds = require('./keep');
const cancels = require('./cancels');
const {NORMAL, toldOf, framesOf} = require('./rows');
const {LABEL, shadowInput} = moveList;

const BUTTON = {P:{lt:'QP',med:'MP',hvy:'FP'},K:{lt:'QK',med:'MK',hvy:'FK'}}, STANCE = {stnd:'stand',crch:'crouch',jmp:'air',air:'air'};
const KIND = {COMMAND_ATTACKS:'command', SPECIAL_MOVES:'special', SHADOWS:'shadow', COMBO_OPENERS:'special', COMBO_LINKERS:'linker', COMBO_ENDERS:'ender'};

// ---- Normals ---- one for each stance, limb and strength, from the rows' names; and those of a mode, whose rows end in its name
function normals({rows, picker, build, moves}, mode) {
 for (const row of rows) {
  const [,stance,close,limb,strength,copy,rest] = NORMAL.exec(picker.suffix(row)) || [];
  if (!stance || copy || !(row.frames > 0) || (mode ? !mode.suffixes.has((rest || '').replace(/^_/,'').toLowerCase()) : rest)) continue;
  const at = STANCE[stance.toLowerCase()], s = strength.toLowerCase(), input = [BUTTON[limb.toUpperCase()][s]];
  if (mode ? moves.some(move => move.mode?.includes(mode.name) && move.input.at(-1) === input[0] && (move.stance === at && move.input.length === 1 || at === 'crouch' && move.input[0] === 'D' && move.input.length === 2) && !!move.close === !!close)
   : moves.some(move => move.category === 'Normals' && move.stance === at && !!move.close === !!close && move.input[0] === input[0])) continue;
  // (one from close up that the frame data does not know, where it knows the same button from afar: an old clip, which none of the game's lists ever names)
  const told = other => !!other.frame_data?.['Impact Frame'];
  if (close && !told(row) && rows.some(other => told(other) && new RegExp('^' + stance + '_' + limb + '_' + strength + '(?:_|$)','i').test(picker.suffix(other)))) continue;
  const built = build.moveOf(row.move,{strength:s, air:at === 'air', chain:[{row, part:'main', n:0, strength:s, variant:''}]});
  if (!built || ['none','grab'].includes(built.kind)) continue;
  const [phase] = built.phases, plain = !phase.trim && !phase.projectiles && !phase.hits && !phase.frames;
  const move = {name:[at === 'air' ? 'Air' : at === 'crouch' ? 'Crouching' : 'Standing',...(close ? ['Close'] : []),LABEL[s],limb.toUpperCase() === 'P' ? 'Punch' : 'Kick',...(mode ? ['(' + mode.name + ')'] : [])].join(' '), ...(mode ? {mode:[mode.name]} : {}), category:'Normals', row:row.move, clip:phase.clip,
   ...(plain ? {} : {phases:built.phases}), input, stance:at, close:!!close, airborne:at === 'air', ...(at === 'air' ? {cancelFrom:[6]} : {state:1})};
  Object.defineProperty(move,'built',{value:built, enumerable:false, configurable:true});
  moves.push(move);
 }
}
const POSE_ONLY = 'only its pose is in the export, what it does is in the game\'s scripts';

module.exports = function listedMoves(list, kit) {
 const {moves, rows, find, picker, character} = kit, tools = moveList(list,kit), {status, playable, covered, missing, single, add, make, known, stemsFor} = tools;
 tools.told = toldOf;
 const cond = conditions(list,kit), follow = followers(list,kit,tools), {movesOf, holdInto} = follow;
 const inGroup = (...names) => list.filter(entry => names.includes(entry.group)), done = entry => status.has(entry);
 const estimates = new Map(), guess = (entry, notes) => { if (notes.length) estimates.set(entry,[...new Set([...(estimates.get(entry) || []),...notes])]); };
 const settle = (entry, made, notes = []) => { playable(entry,[...new Set(made)]); guess(entry,notes); };
 // a page of the list for one mode, or for what follows a move, holds specials
 const kindOf = entry => { const kind = KIND[entry.group]; return kind || (entry.read.ways.some(way => way.steps.some(step => step.buttons.some(shadowInput))) ? 'shadow' : entry.read.ways.some(way => way.steps[0]?.motion.length > 1) ? 'special' : 'command'); };
 const sameWay = (a, b) => JSON.stringify([a.read.ways,a.read.during,a.read.mode,a.air]) === JSON.stringify([b.read.ways,b.read.during,b.read.mode,b.air]);
 const step = way => way.steps[0], plainWay = way => way.steps.length === 1 && step(way).buttons.length > 0;
 const free = way => ({...way, steps:way.steps.map(one => one.motion[0] === '*' ? {...one, motion:one.motion.slice(1)} : one)});

 // An entry that is one of the normals: its row is that normal's, or it is told as a button (and down) by itself.
 function normal(entry) {
  const found = NORMAL.exec(entry.row ? entry.row.replace(/^[^_]+_/,'') : '');
  if (!found || found[6] || cond.of(entry).key || entry.read.during) return false;
  const own = moves.filter(move => move.category === 'Normals' && move.row?.toLowerCase() === entry.row.toLowerCase());
  const plain = entry.read.ways.length && entry.read.ways.every(way => way.steps.length === 1 && !way.hold && (!step(way).motion.length || step(way).motion.join() === 'D' && /crch/i.test(found[1])));
  if (!own.length || !plain) return false;
  playable(entry,own);
  return true;
 }
 // ---- Entries of one press ----
 const single1 = entry => { const {ways, during, automatic, wall, downed, jumps, words} = entry.read; return ways.length > 0 && ways.every(plainWay) && (!during || cond.modeOf(entry)?.entered) && !automatic && !wall && !downed && !jumps && !(words && !ways.length); };
 function place(entry, kind = kindOf(entry)) {
  const {rules, key, notes} = cond.of(entry), made = [], own = {...rules};
  if (own.mode?.[0] === 'instinct') delete own.free;
  for (const way of entry.read.ways) {
   const before = way.hold === 'must' && twin(entry,way,kind,key);
   if (before) made.push(...before); else made.push(...single(entry,free(way),kind,{rules:own, conditions:key}));
  }
  if (!made.length) return missing(entry,reasonOf(entry,kind));
  if (tools.idle(entry,made) && !cond.modes.has(tools.flat(entry.title))) return onlyPose(entry,made);
  if (kind === 'linker') held(entry,made,own);
  if (entry.read.ways.some(way => way.hold === 'must') && !made.some(move => move.followUp)) guess(entry,['that a press is enough, where the game wants the button kept down']);
  if (kind !== 'linker' && kind !== 'ender') { longer(entry,made); made.push(...sided(entry,kind,own,key)); }
  settle(entry,made,notes);
 }
 // "{B} + {PPP} steps back and then grabs", "the distance can be changed by pressing {B} or {F}": the same press with a direction, where the export
 // has a row of its own for it ("X_Back", "Cmd_Back_X").
 function sided(entry, kind, rules, conditions) {
  const stem = entry.row?.replace(/_(?:Lt|Med|Hvy)$/i,''), made = [];
  for (const [token,label,words] of [['B','Back',['Back','Bck']],['F','Forward',['Fwd','Forward']]]) {
   const row = stem && entry.about?.includes('{' + token + '}') && words.flatMap(word => [stem + '_' + word,stem.replace(/_(Cmd|Spc)_/i,'_$1_' + word + '_')]).map(find).find(own => own?.frames > 0);
   if (row) for (const way of entry.read.ways) if (plainWay(way) && !step(way).motion.length) made.push(...single({...entry, title:entry.title + ' (' + label + ')', row:row.move, side:token},{...way, steps:[{...step(way), motion:[token]}]},kind,{rules, conditions}));
  }
  return made;
 }
 function onlyPose(entry, made) {
  for (const move of made) if (moves.includes(move) && !list.some(other => movesOf(other).includes(move))) moves.splice(moves.indexOf(move),1);
  missing(entry,POSE_ONLY);
 }
 // "Or hold": tapped it is the light or medium linker, kept down the fierce one.
 function held(entry, made, rules) {
  for (const way of entry.read.ways) if (way.hold) for (const button of new Set(step(way).buttons.map(name => 'F' + name[1]))) {
   const taps = made.filter(move => step(way).buttons.includes(move.input.at(-1)) && !move.charge && !move.airborne);
   const stem = stemsFor(entry,'linker',{two:false, many:true})[0], [strong] = stem && taps.length ? make(entry,{motion:step(way).motion, button, kind:'linker', label:true, stem, rules}) : [];
   if (!strong) continue;
   if (!taps.filter(move => strong.phases.some(phase => !move.phases.some(other => other.row === phase.row)) && holdInto(move,strong,8)).length) { tools.names.delete(strong.name); continue; }
   moves.push(strong);
   made.push(strong);
  }
 }
 // The same input as another entry, but kept down: that one's moves become this one.
 function twin(entry, way, kind, key) {
  const {motion, buttons} = step(way), stance = entry.read.air === 'only' ? 'air' : motion.length > 1 || /^D/.test(motion[0] || '') || buttons[0].length > 1 ? 'any' : 'stand', made = [];
  for (const button of buttons) {
   const base = known(kind,stance,[...motion,button],key) || known('command',stance,[...motion,button],key), stem = base && stemsFor(entry,kind,{two:shadowInput(button), many:buttons.length > 1 || shadowInput(button)})[0];
   if (!stem) return null;
   const [into] = make(entry,{motion, button, kind, air:stance === 'air', label:buttons.length > 1, stem, rules:cond.of(entry).rules});
   if (!into || !holdInto(base[0],into,20)) return null;
   moves.push(into);
   made.push(into);
  }
  return made.length ? made : null;
 }
 // "Hold it during X", "fully charge X": X's button kept down turns it into the big one.
 function charged(entry) {
  const kin = list.filter(other => other.read.during && tools.flat(other.read.during) === tools.flat(entry.read.during) && (other.read.charged || other.read.ways.every(way => way.hold === 'must')));
  const known = kin.map(movesOf).find(own => own.length);
  if (known) return known;
  const row = kin.map(other => find(other.row || '')).find(row => row && tools.doesOf(row)), bases = row ? follow.basesOf(entry.read.during).filter(move => !move.charge && !move.followUp) : [];
  return bases.flatMap(base => {
   const [into] = make(kin.find(other => other.row === row.move),{motion:base.input.slice(0,-1), button:base.input.at(-1), kind:'special', stem:row.move, air:base.stance === 'air', label:bases.length > 1, rules:cond.of(entry).rules});
   if (!into || !holdInto(base,into,45)) return [];
   moves.push(into);
   return [into];
  });
 }
 // Rows for a button let go late ("Release_Lvl_3"): the longest hold's version. What is written as its impact, or as that of the row he waits in
 // ("X_Hold"), counts from the press: that tells how long the whole hold is.
 function longer(entry, made) {
  for (const move of made) if (move.built && !move.charge && !move.followUp && !move.airborne) {
   const stem = move.built.main?.move.replace(/_Release(?:_.*)?$/i,''), family = stem ? rows.filter(row => new RegExp('^' + stem + '_Release_(?:Lvl_\\d|Unblockable)$','i').test(row.move)).sort((a,b) => /Unblock/i.test(b.move) - /Unblock/i.test(a.move) || b.move.localeCompare(a.move)) : [];
   if (family.length < 2 || !tools.doesOf(family[0]) || family[0] === move.built.main) continue;
   const [into] = make(entry,{title:entry.title + ' (held)', motion:move.input.slice(0,-1), button:move.input.at(-1), kind:kindOf(entry), stem:family[0].move, rules:{...(move.mode ? {mode:move.mode} : {}), ...(/unblock/i.test(entry.about) ? {unblockable:true} : {})}});
   const wait = find(stem + '_Hold'), let_go = Math.max(toldOf(family[0]).impact || 0,wait && toldOf(wait).impact || 0) - framesOf(family[0],'hit')[0];
   if (into && holdInto(move,into,40,let_go)) { moves.push(into); guess(entry,['what the button kept down for a shorter time adds']); }
  }
 }
 // ---- Directions alone ---- a dash of its own, more jumps in the air, a hover
 const STEP = 6;   // pixels a frame of a dash through the air: ours
 function directions(entry) {
  const {ways, air, jumps} = entry.read, {rules, notes, key} = cond.of(entry);
  if (jumps) return moreJumps(entry,jumps);
  const same = list.find(other => other !== entry && done(other) && status.get(other).state === 'playable' && sameWay(entry,other) && tools.flat(other.title) === tools.flat(entry.title));
  if (same) return settle(entry,movesOf(same),estimates.get(same) || []);
  const taps = ways.filter(way => way.steps.length === 1 && !step(way).buttons.length && step(way).motion.length === 2 && step(way).motion[0] === step(way).motion[1] && /^[FB]$/.test(step(way).motion[0])).map(way => step(way).motion[0]);
  if (!ways.length || ways.some(way => way.steps.some(one => one.buttons.length))) return;
  if (taps.length !== ways.length) return air === 'only' && step(ways[0]).motion.join() === 'U' ? hover(entry,rules,notes) : undefined;
  const made = [];
  for (const token of taps) {
   const side = token === 'F' ? 'Fwd' : 'Bck', named = entry.row && !/_Dsh_/i.test(entry.row) && (find(entry.row.replace(/_(?:Fwd|Bck)$/i,'_' + side)) || find(entry.row)), run = /\brun|run(?:ner)?\b/i.test(entry.title);
   const own = air === 'only' ? find(character + '_AirDash_' + side) || named : run ? rows.find(row => row.frames > 0 && row.move.toLowerCase() === (character + '_' + entry.title.replace(/ /g,'_')).toLowerCase()) || rows.find(row => row.frames > 0 && new RegExp('^' + character + '_(?:Spc_|Cmd_)?' + entry.title.replace(/ /g,'_?') + '(?:_|$)','i').test(row.move)) || named : named;
   if (!own || !key && !run && air !== 'only' && toldOf(own).damages.length) continue;
   const clip = picker.pick(own)?.clip || moves.find(move => move.dash)?.phases[0].clip;
   if (!clip) continue;
   const sign = token === 'F' ? 1 : -1, frames = Math.min(own.frames,40);
   const phase = air === 'only' ? {row:own.move, clip, frames:Math.min(frames,24), trim:true, airborne:true, velocityX:0, zip:{x:STEP * sign, y:0}} : run ? {row:own.move, clip, velocityX:STEP * 1.5 * sign, frames:Math.max(20,frames), trim:true, ...(sign > 0 ? {run:120} : {})} : {row:own.move, clip, frames, trim:true, stride:sign > 0 ? 96 : -72};
   made.push({...rules, name:tools.nameOf(entry.title,[sign > 0 ? '' : ' (Back)']), category:'Command Normals', input:[token,token], stance:air === 'only' ? 'air' : 'stand', dash:true, movement:true, ...(air === 'only' ? {airborne:true} : {}), phases:[phase]});
  }
  if (made.length) settle(entry,add(made,key),[...notes,'how fast it goes']);
 }
 // Any direction and three buttons, with a row for each direction: he flies that way.
 const WAYS = {fwd:'F',forward:'F',bck:'B',back:'B',up:'U',down:'D',upfwd:'UF',upforward:'UF',upbck:'UB',upback:'UB',downfwd:'DF',downforward:'DF',downbck:'DB',downback:'DB'}, GLIDE = 7;
 function glides(entry) {
  const way = entry.read.ways.find(way => way.steps.length === 1 && step(way).motion[0] === '*' && step(way).buttons.length === 1), words = tools.flat(entry.title), {rules, key, notes} = cond.of(entry), made = [];
  if (!way) return;
  const stem = entry.row || rows.find(row => row.frames > 0 && /_(?:Fwd|Bck)$/i.test(row.move) && tools.flat(row.move).includes(words))?.move.replace(/_(?:Fwd|Bck)$/i,'');
  // (the row without a direction is the start of it, and "_End" the recovery on the ground)
  const part = name => { const row = find(name), clip = row?.frames > 0 && picker.pick(row)?.clip; return clip ? [{row:row.move, clip, frames:row.frames, trim:true, velocityX:0}] : []; };
  for (const row of stem ? rows : []) {
   const token = row.frames > 0 && row.move.toLowerCase().startsWith(stem.toLowerCase() + '_') && WAYS[tools.flat(row.move.slice(stem.length))], clip = token && (picker.pick(row)?.clip || kit.clipNamed('navigation/jumping/jumpf_start_r_01'));
   if (!clip) continue;
   const x = /F/.test(token) ? GLIDE : /B/.test(token) ? -GLIDE : 0, y = /U/.test(token) ? GLIDE : /D/.test(token) ? -GLIDE : 0;
   for (const air of entry.read.air === 'only' ? [true] : entry.read.air ? [false,true] : [false]) if (air || y >= 0)
    made.push({...rules, name:tools.nameOf((air && entry.read.air !== 'only' ? 'Air ' : '') + entry.title + ' (' + token + ')',[]), category:'Special Moves', input:[token,step(way).buttons[0]], stance:air ? 'air' : 'any', movement:true, ...(air ? {cancelFrom:[6]} : {}), airborne:air || y > 0, ...(air ? {free:true} : {}),
     phases:[...part(stem).map(phase => air ? {...phase, airborne:true, zip:{x:0, y:0}} : phase),{row:row.move, clip, frames:Math.min(28,row.frames), trim:true, velocityX:0, ...(air || y > 0 ? {airborne:true, zip:{x, y}} : {velocityX:x})},...(air || y > 0 ? [] : part(stem + '_End'))]});
  }
  for (const move of made) if (move.free) { delete move.free; delete move.cancelFrom; }
  if (made.length > 1) settle(entry,add(made,key),[...notes,'how fast and how far he flies']);
 }
 function moreJumps(entry, jumps) {
  const made = [];
  for (const [token,word,side] of [['U','',/Neu|(?:^|_)Jmp$/i],['UF','forward',/Fwd/i],['UB','back',/Bck/i]]) {
   const own = rows.filter(row => row.frames > 0 && /(?:Double|Dbl|Air)_?Jmp|Jmp_?(?:Double|Dbl)/i.test(row.move)), row = own.find(one => side.test(one.move)) || own[0], clip = row && (picker.pick(row)?.clip || kit.clipNamed('navigation/jumping/jump' + (word ? word[0] : '') + '_start_r_01') || kit.clipNamed('navigation/jumping/jump' + (word ? word[0] : '') + '_mid_r_01'));
   if (clip) made.push({name:tools.nameOf(entry.title + (word ? ' (' + word[0].toUpperCase() + word.slice(1) + ')' : ''),[]), category:'Command Normals', input:[token], stance:'air', airJump:true, movement:true, airborne:true, phases:[{row:row.move, clip, jump:word || 'up', velocityX:0}]});
  }
  if (!made.length) return;
  if (jumps > 1) kit.pack.airJumps = jumps - 1;
  settle(entry,add(made));
 }
 function hover(entry, rules, notes) {
  const row = find(entry.row || ''), clip = row && (picker.pick(row)?.clip || kit.clipNamed('navigation/jumping/jump_mid_r_01') || kit.clipNamed('navigation/jumping/jump_start_r_01'));
  if (clip) settle(entry,add([{...rules, name:tools.nameOf(entry.title,[]), category:'Command Normals', input:['U'], stance:'air', airJump:true, movement:true, airborne:true, phases:[{row:row.move, clip, frames:Math.min(60,Math.max(30,row.frames)), airborne:true, velocityX:0, zip:{x:0, y:0}}]}]),[...notes,'how long he hangs in the air']);
 }
 function reasonOf(entry, kind) {
  if (!entry.read.ways.length && !entry.read.during) return /Option Ender|Followups?$/i.test(entry.title) ? 'an ender cannot be led on by a direction here' : 'a rule of the fighter without an input: what it does is only in the game\'s scripts';
  if (!entry.told) return 'the game does not say how it is done';
  const stems = stemsFor(entry,kind,{two:entry.read.ways.some(way => way.steps.some(one => one.buttons.some(shadowInput))), many:true});
  // (a row nobody plays that is called like something in its text)
  const said = tools.flat(entry.about || ''), free = !stems.length && rows.some(row => row.frames > 0 && /_Cmd_[A-Z]\w{3,}$/i.test(row.move) && said.includes(tools.flat(row.move.replace(/^.*?_Cmd_/i,''))) && !moves.some(move => [move,...move.phases || []].some(part => part.row === row.move)));
  return free ? POSE_ONLY : stems.length ? 'the export has no animation or no hit for it' : 'the export has no data for it';
 }
 // ---- Modes ---- who gets him into one and out again
 function modeMoves() {
  const {modes} = cond, page = [...modes.values()].filter(mode => !mode.entered), changers = entry => /\binto one of\b|\bswitch(?!\w* sides\b)/i.test(entry.about || '');   // (a throw that "switches sides with the opponent" changes nothing about him)
  for (const mode of modes.values()) {
   const own = list.filter(entry => tools.flat(entry.title) === tools.flat(mode.name)).flatMap(movesOf);
   for (const move of new Set(own)) { move.setMode = mode.name; mode.set = true; }
   // the same input again leaves it
   if (own.length && mode.entered) for (const move of new Set(own)) { const {setMode, ...rest} = move; add([{...rest, name:tools.nameOf(move.name + ' (Out)',[]), mode:[mode.name], setMode:''}],'out'); move.mode = ['!' + mode.name]; }
   if (own.length && !mode.entered) for (const entry of list) if (cond.modeOf(entry) === mode && /\b(?:recycles|tosses|throws|hurls|destroys?)\b[^.]*\b(?:it|his|her|the)\b/i.test(entry.about) && new RegExp('(?:recycles|tosses|throws|hurls) (?:his |her |the |its )?' + mode.name,'i').test(entry.about)) for (const move of movesOf(entry)) move.setMode = '';
  }
  const loose = page.filter(mode => !mode.set);
  if (loose.length < 2) return;
  kit.pack.modes = {start:loose[0].name};
  const trait = list.find(entry => entry.group === 'COMBAT_TRAIT' && /\bswitch\w*\b.*\bafter any\b/i.test(entry.about || ''));
  // "switches after any special": here every special, shadow move and ender does
  if (trait) { for (const [index,mode] of loose.entries()) for (const move of moves) if (move.mode?.includes(mode.name) && !move.charge && move.state && ['Special Moves','Shadow Moves','Enders'].includes(move.category)) move.setMode = loose[(index + 1) % loose.length].name;
   for (const entry of list) if (/\bswitch heads\b|\bto switch\b/i.test(entry.about || '') && entry.group !== 'COMBAT_TRAIT') for (const move of movesOf(entry).filter(move => !move.mode)) { move.mode = [loose[0].name]; move.setMode = loose[1].name; for (const [index,mode] of loose.entries()) if (index) add([{...move, name:tools.nameOf(move.name + ' (' + mode.name + ')',[]), mode:[mode.name], setMode:loose[(index + 1) % loose.length].name}],mode.name); }
   return; }
  for (const entry of list) if (!done(entry) && changers(entry) && entry.read.ways.length) turn(entry,loose);
 }
 // One entry that leads through all modes: its first input to the next one, its second to the one before.
 function turn(entry, modes) {
  const kind = kindOf(entry) === 'ender' ? 'ender' : 'command', made = [];
  for (const [side,button] of entry.read.ways.flatMap(way => step(way).buttons).entries()) for (const [index,mode] of modes.entries()) {
   const next = modes[(index + (side ? modes.length - 1 : 1)) % modes.length];
   for (const stem of stemsFor(entry,kind,{two:false, many:false}).concat(list.filter(other => other.title === entry.title && other.row).flatMap(other => stemsFor(other,'command',{two:false, many:false})))) {
    const own = make(entry,{title:next.name, motion:[], button, kind, stem, extra:[side ? ' (K)' : '',' from ' + mode.name + (side ? ' (K)' : '')], rules:{mode:[mode.name], setMode:next.name}});
    if (own.length) { made.push(...add(own,mode.name)); break; }
   }
  }
  if (made.length) settle(entry,made,['the order of the bodies']);
 }
 // ---- Instinct ---- the button for it again while it lasts
 function instinctAgain(entry) {
  const {ways, air} = entry.read, {rules} = cond.of(entry), [way] = ways;
  if (ways.length !== 1 || !plainWay(way) || !['FPFK','PPP','KKK'].includes(step(way).buttons[0])) return;
  const words = (entry.title + ' ' + entry.about).toLowerCase(), own = rows.filter(row => new RegExp('^' + character + '_Instinct_(?!Dsh|Run|Additive)','i').test(row.move) && tools.doesOf(row));
  const row = own.sort((a,b) => fit(b) - fit(a))[0];
  if (!row && step(way).buttons[0] === 'FPFK' && !step(way).motion.length) return bareAgain(entry);
  function fit(row) { return row.move.split('_').slice(2).filter(word => words.includes(word.toLowerCase())).length; }
  if (!row) return;
  const again = step(way).buttons[0] === 'FPFK' && !step(way).motion.length;
  const made = make(entry,{motion:step(way).motion, button:step(way).buttons[0], kind:'command', stem:row.move, rules:{...rules, ...(again ? {followUp:true, mode:undefined} : {})}});
  for (const move of made) if (!move.mode) delete move.mode;
  if (!made.length) return again ? bareAgain(entry) : undefined;
  if (again) kit.pack.instinct = {again:made[0].name};
  if (/deactivates instinct/i.test(entry.about)) guess(entry,['that Instinct goes on after it']);
  if (made.length) settle(entry,add(made,'instinct'));
 }
 // The same button again where the export has no row for it, but the sentence says all there is to do: let go of a move, take a thing,
 // send a shot, catch a hit.
 function bareAgain(entry) {
  const about = entry.about || '', pose = names => names.map(name => find(character + '_' + name) || find(name)).map(row => row && [row,picker.pick(row)?.clip]).find(own => own?.[1]);
  const held = (own, frames) => [{row:own[0].move, clip:own[1], frames:Math.min(frames,own[0].frames), trim:true, velocityX:0}], move = {name:tools.nameOf(entry.title,[]), category:'Command Normals', input:['FPFK'], stance:'stand', followUp:true, movement:true};
  const idle = pose(['Stnd_Idle','Crch_Idle']), show = pose(['Activate_Instinct']), pip = /\bfills one (?:\w+) of .*?(\w+) meter/i.exec(about), thing = pip && [...cond.things.values()].find(own => tools.flat(own.name).includes(tools.flat(pip[1])));
  const caught = /\bability to parry\b/i.test(about) && pose(['Base_Parry_Combobreaker','Parry']), shoot = show && !caught && !pip && tools.throwsOf(entry,show[0].move,null,'FPFK'), more = {};
  let notes;
  if (/neutral,? ready state/i.test(about) && idle) { move.phases = held(idle,4); more.anytime = true; more.cooldown = 0; notes = ['that it comes out of any move on the ground']; }
  else if (thing && show) { move.phases = held(show,20); move.gives = {[thing.name]:1}; notes = ['its pose and how long it takes']; }
  else if (caught) {
   const into = {...move, name:move.name + ' Hit', phases:held(idle || caught,4)};
   Object.assign(move,{parry:[3,20], into:into.name, phases:held(caught,32)}); moves.push(into); notes = ['how long it catches a hit; what follows is his own move'];
  } else if (shoot && kit.build.table.has(shoot.name)) {
   // (a row called like the thing he sends has the frames of it, and shows the pose of Instinct)
   const own = pose(['Cmd_' + shoot.name]) || find(character + '_Cmd_' + shoot.name) && [find(character + '_Cmd_' + shoot.name),show[1]], built = kit.build.moveOf((own || show)[0].move,{shoot});
   if (built?.phases.some(phase => phase.projectiles)) { move.phases = own ? built.phases.map(phase => ({...phase, clip:own[1]})) : built.phases; delete move.movement; if (/\bstagger on hit\b/i.test(about)) move.stagger = 45; notes = ['its pose is the one of Instinct','what it costs']; }
  }
  if (!notes) return;
  kit.pack.instinct = {again:move.name, ...more};
  settle(entry,add([move],'instinct'),notes);
 }
 // "Without an X" in what Instinct does: those entries once more, for as long as it lasts.
 function instinctGifts(entry) {
  const found = /\buse ([^.]*?) without an? /i.exec(entry.about || '')?.[1];
  if (found) for (const other of list) if (other.read.needs && found.toLowerCase().includes(other.title.toLowerCase())) for (const move of movesOf(other)) {
   const {needs, spends, ...rest} = move;
   add([{...rest, name:tools.nameOf(move.name + ' (Instinct)',[]), mode:['instinct']}],'instinct ' + move.name);
  }
 }
 // ---- What comes back by itself ("Fired Up") ---- the rows have versions of the specials for it; Instinct keeps him that way
 function buffed() {
  const buff = [...cond.things.values()].find(own => own.variant);
  if (!buff) return;
  const lasting = list.some(entry => entry.group === 'INSTINCT' && entry.about?.includes(buff.name)), made = [];
  for (const move of moves.filter(one => one.category === 'Special Moves' && one.built && !one.after)) {
   const stem = move.built.main?.move.replace(/_(?:Lt|Med|Hvy)$/i,''), entry = list.find(one => movesOf(one).includes(move));
   if (!stem || !entry) continue;
   for (const rules of [{spends:{[buff.name]:1}},...(lasting ? [{mode:['instinct']}] : [])]) {
    const own = make(entry,{title:move.name.replace(/ \((?:Quick|Medium|Fierce)\)$/,'') + ' ' + buff.name, motion:move.input.slice(0,-1), button:move.input.at(-1), kind:'special', air:move.stance === 'air', label:/\((?:Quick|Medium|Fierce)\)$/.test(move.name), stem, variant:buff.variant, extra:[' (Instinct)'], rules});
    made.push(...own.filter(one => one.phases.some(phase => new RegExp('_' + buff.variant + '$','i').test(phase.row || ''))));
   }
  }
  moves.push(...made);
  buff.made = made.map(move => move.name);
 }

 // Later moves that want the same button out of the same state give way: an ender to the linker with its input, an auto-double to a
 // linker of one button. They still come out of the states that are left.
 function giveWay() {
  // (a linker of one button comes behind an auto-double only, which cannot follow another one: behind an opener or a linker the same button is
  // the auto-double. The combos the CPU has know no other order.)
  const double = new Set(moves.filter(move => move.state === 4).map(move => move.input.join()));
  for (const move of moves) if (move.category === 'Linkers' && move.input.length === 1 && move.cancelFrom?.includes(4) && double.has(move.input[0])) move.cancelFrom = [4];
  const placed = new Map();
  for (const move of moves.filter(one => one.free === false && one.cancelFrom && !one.followUp)) {
   const key = JSON.stringify([move.stance,move.input,move.mode,move.after,move.needs,move.spends]), used = placed.get(key) || new Set(), left = move.cancelFrom.filter(state => !used.has(state));
   if (left.length) move.cancelFrom = left; else move.gone = true;
   placed.set(key,new Set([...used,...left]));
  }
  for (let i = moves.length - 1; i >= 0; i--) if (moves[i].gone) moves.splice(i,1);
 }

 // ---- The walk ----
 // "X 2nd Hit" is pressed during "X 1st Hit"
 for (const entry of list) {
  const [,start,n] = /^(.*?)(\d)(?:st|nd|rd|th)\b/i.exec(entry.title) || [], before = n > 1 && list.find(other => tools.flat(other.title).startsWith(tools.flat(start + (n - 1))) && other.group === entry.group);
  if (before && !entry.read.during && entry.read.ways.every(way => plainWay(way) && !step(way).motion.length)) entry.read = {...entry.read, during:before.title};
 }
 // the same entry twice, once in the group of another run or stance: there it is pressed during that one
 for (const entry of list) if (entry.read.during) {
  const twin = list.slice(0,list.indexOf(entry)).find(other => other.group !== entry.group && !/^COMBO_/.test(entry.group) && other.title === entry.title && sameWay(other,entry)), head = twin && list.find(other => other.group === entry.group);
  if (head && !head.read.during && head.title !== entry.read.during && list.some(other => other.group === entry.group && other.read.during === head.title)) entry.read = {...entry.read, during:head.title};
 }
 // two specials whose rows the list has mixed up: an opener with the same title names the other's, and that one is called like it
 for (const entry of inGroup('SPECIAL_MOVES')) if (entry.row) {
  const core = row => tools.flat(tools.bare(row).replace(/(?:_(?:Begin|Start|Lt|Med|Hvy))+$/i,'')), title = tools.flat(entry.title), right = inGroup('COMBO_OPENERS').find(other => other.title === entry.title && other.row && core(other.row) === title), other = right && core(entry.row) !== title && inGroup('SPECIAL_MOVES').find(one => one !== entry && one.row && core(one.row) === title);
  if (other) [entry.row,other.row] = [other.row,entry.row];
 }
 kit.helper = helpers(list,kit,{...tools, told_:guess},cond);
 normals(kit);
 for (const move of moves) { tools.names.add(move.name); tools.register(move); }
 for (const entry of list) if (entry.group !== 'COMBO_OPENERS' && !/^(?:COMBAT_TRAIT|FINISHERS)$/.test(entry.group)) normal(entry);
 const walked = entry => !done(entry) && !/^(?:COMBAT_TRAIT|FINISHERS|COMBO_\w+)$/.test(entry.group), throwing = entry => entry.read.ways.length > 0 && entry.read.air !== 'only' && entry.read.ways.every(way => plainWay(way) && step(way).buttons.join() === 'QPQK' && /^[FB]?$/.test(step(way).motion.join(''))) && !cond.of(entry).rules.mode;
 const must = entry => entry.read.ways.some(way => way.hold === 'must') ? 1 : 0;
 for (const entry of list.filter(walked)) { directions(entry); if (!done(entry)) glides(entry); }
 for (const entry of list.filter(walked)) if (entry.group === 'INSTINCT') instinctAgain(entry);
 for (const entry of list.filter(walked).sort((a,b) => must(a) - must(b))) if (single1(entry) && !throwing(entry) && !(entry.group === 'INSTINCT' && step(entry.read.ways[0]).buttons.join() === 'FPFK')) { if (!/\binto one of\b/i.test(entry.about || '')) place(entry); }
 for (const entry of inGroup('COMBO_LINKERS','COMBO_ENDERS')) if (!done(entry) && single1(entry) && !/\binto one of\b/i.test(entry.about || '')) place(entry);
 const twins = entry => list.find(other => other.group !== entry.group && !/^COMBO_/.test(other.group) && done(other) && status.get(other).state === 'playable' && tools.flat(other.title) === tools.flat(entry.title) && sameWay(entry,other));
 const longest = entry => Math.max(...entry.read.ways.map(way => way.steps.length));
 const sequences = entries => { for (const entry of entries.filter(entry => entry.read.ways.length && longest(entry) > 1 && !entry.read.during).sort((a,b) => longest(a) - longest(b))) { const made = entry.read.ways.flatMap(way => way.steps.length > 1 ? follow.sequence(entry,way,cond.of(entry)) : single(entry,free(way),kindOf(entry),{rules:cond.of(entry).rules, conditions:cond.of(entry).key})); if (made.length) settle(entry,made,cond.of(entry).notes); } };
 sequences(list.filter(walked));
 // the further presses of an opener, where the special of its name has none of its own
 const presses = (entry, base) => moves.some(move => move.input.length === 1 && move.after?.some(name => base.some(one => one.name === name))) ? [] : entry.read.ways.flatMap(way => way.steps.length > 1 ? follow.sequence(entry,way,cond.of(entry)) : []);
 const opener = entry => { const other = twins(entry); if (other) settle(entry,movesOf(other),estimates.get(other) || []); else if (longest(entry) > 1) { const kin = list.find(one => one !== entry && done(one) && status.get(one).state === 'playable' && tools.flat(one.title) === tools.flat(entry.title)); if (kin) settle(entry,[...movesOf(kin),...presses(entry,movesOf(kin))],estimates.get(kin) || []); } else if (single1(entry)) place(entry,'special'); };
 for (const entry of inGroup('COMBO_OPENERS')) if (!entry.read.during && longest(entry) < 2) opener(entry);
 modeMoves();
 for (const mode of cond.modes.values()) normals(kit,mode);
 kit.helper?.inHand();
 // what is pressed during another move, until no more of them find theirs
 for (let more = true; more;) {
  more = false;
  for (const entry of list) if (!done(entry) && entry.group !== 'COMBO_OPENERS' && entry.read.during && !cond.modeOf(entry)?.entered && (entry.read.ways.length || entry.read.charged)) {
   const made = entry.read.charged || entry.read.ways.every(way => way.hold === 'must') ? charged(entry) : follow.during(entry,cond.of(entry));
   if (made?.length && tools.idle(entry,made)) onlyPose(entry,made); else if (made?.length) { if (!/^COMBO_/.test(entry.group)) longer(entry,made); settle(entry,made,cond.of(entry).notes); more = true; }
  }
 }
 keepHolds(list,kit,{...tools, told_:guess});
 for (const entry of inGroup('COMBO_OPENERS')) if (!done(entry)) opener(entry);
 sequences(inGroup('COMBO_OPENERS').filter(entry => !done(entry)));
 buffed();
 for (const entry of inGroup('INSTINCT')) instinctGifts(entry);
 for (const {entry, moves:made, estimates:notes, missing:why} of finishers(inGroup('FINISHERS'),kit)) if (made.length) { moves.push(...made); settle(entry,made,notes); } else missing(entry,why || 'the export has no rows for it');
 kit.pack.stock = cond.stockOf(moves);
 kit.moves = moves;

 // The combos the traits tell about, once the auto-doubles are there.
 const rest = unlisted(list,kit,{...tools, told_:guess},cond,{place});
 function chained() { rest.early(); swapped(); aimed(); extras(list,kit,{...tools, told_:guess},cond); chains(list,kit,{...tools, told_:guess},cond); leftOut(list,status,movesOf,guess); kit.pack.stock = cond.stockOf(moves); }

 // "Not holding the dagger, {QP} triggers {QK}": the normal needs the thing, and without it the button does the other one.
 function swapped() {
  for (const {needs, button, other, word} of cond.swaps) for (const move of moves.filter(one => one.category === 'Normals' && one.input.at(-1) === button && !one.needs)) {
   const twin = moves.find(one => one.category === 'Normals' && one.input.join() === [...move.input.slice(0,-1),other].join() && one.stance === move.stance && !!one.close === !!move.close && !one.needs) || moves.find(one => one.category === 'Normals' && one.input.join() === [...move.input.slice(0,-1),other].join() && one.stance === move.stance && !one.needs);
   if (!twin) continue;
   move.needs = needs;
   moves.push({...twin, phases:twin.phases?.map(phase => ({...phase})), name:move.name + ' (without ' + word + ')', input:[...move.input], ...(move.close ? {close:true} : {})});
  }
 }
 // A drawn bow: shots that are "may hold" and have a stronger one in the table ("(arrow)", "(arrowlv2)") wait while the button is down.
 function aimed() {
  const levels = name => [...kit.build.table.keys()].filter(other => new RegExp('^' + name + '_?lv(?:l)?\\d$').test(other)).sort(), told = list.find(entry => entry.group === 'COMBAT_TRAIT' && /\bcharge\b[^.]*\bby holding\b/i.test(entry.about || ''));
  if (!told) return;
  const full = /\b(?:level \d|full) charge\b[^.]*\bunblockable\b/i.test(told.about), staggers = /\bstaggers?\b/i.test(told.about), made = [];
  for (const entry of list) if (done(entry) && entry.read.ways.some(way => way.hold)) for (const move of movesOf(entry)) {
   const at = move.phases?.findIndex(phase => phase.projectiles?.length), shot = at >= 0 && move.phases[at].projectiles[0], stronger = shot?.damageRow && levels(shot.damageRow.replace(/[()]/g,'')).at(-1);
   if (!stronger || move.charge) continue;
   const {cancelFrom, opener, ...rest} = move, name = move.name + ' Charged', before = move.phases.slice(0,at).reduce((sum,phase) => sum + (phase.frames || find(phase.row)?.frames || 0),0);
   made.push({...rest, name, followUp:true, ...(full ? {unblockable:true} : {}), ...(staggers ? {stagger:60} : {}), phases:move.phases.map((phase,i) => i === at ? {...phase, projectiles:phase.projectiles.map(one => ({...one, damageRow:shot.damageRow.replace(/[a-z]+/i,stronger)}))} : {...phase})});
   move.charge = {from:Math.max(2,before + shot.tick - 2), max:60, into:name};
  }
  if (made.length) { moves.push(...made); tools.playable(told,made); guess(told,['how long each step of the charge takes; the middle one is left out']); }
 }

 // What other parts build comes at the end: dashes and throws, Instinct, what the traits describe.
 function finish(profile) {
  const named = names => names.filter(name => profile.moves.some(move => move.name === name)), {instinct} = profile;
  for (const entry of list) if (!done(entry)) {
   const {ways} = entry.read, taps = ways.map(way => way.steps.length === 1 && !step(way).buttons.length && step(way).motion.join(''));
   if (throwing(entry)) { const own = ways.map(way => profile.moves.find(move => move.throw && !move.throw.air && !move.mode && (move.input[0] === 'B') === (step(way).motion.join('') === 'B'))?.name).filter(Boolean); if (own.length === ways.length) { status.set(entry,{state:'playable', moves:own}); continue; } }
   if (taps.length && taps.every(tap => tap === 'FF' || tap === 'BB') && entry.read.air !== 'only' && !cond.of(entry).key) { const own = profile.moves.filter(move => move.dash && move.stance === 'stand' && taps.includes(move.input.join(''))).map(move => move.name); if (own.length >= taps.length) { status.set(entry,{state:'playable', moves:own}); continue; } }
  }
  for (const entry of list) if (!done(entry) && throwing(entry)) place(entry,'command');
  rest.tackOn(profile.moves);
  cancels(list,profile.moves,{status, guess, cond});
  traits(list,{...kit, moves:profile.moves},{...tools, cond, movesOf, guess, instinct},profile);
  // "Recaptures airborne opponents": most rows have a mark for it, a few moves only these words (a sentence with a button in it is about that one)
  for (const entry of list) if (status.get(entry)?.state === 'playable') for (const line of (entry.about || '').split(/(?<=[.!])\s+/)) if (/\brecaptur(?:es?|ing)\b/i.test(line) && !/\bcounter hit\b|\boutside of\b/i.test(line)) {
   const keys = [...line.matchAll(/\{([QMF][PK])\}/g)].map(([,key]) => key);
   for (const move of profile.moves) if (status.get(entry).moves.includes(move.name) && !move.movement && (!keys.length || keys.some(key => move.input.at(-1).includes(key)))) move.recapture = true;
  }
  for (const entry of list) if (!done(entry)) missing(entry,follow.clashes.has(entry) ? 'the list gives it the same input as ' + follow.clashes.get(entry) + ', and only the scripts tell them apart' : entry.read.automatic ? 'it happens by itself, out of the game\'s scripts' : entry.read.wall ? 'the walls of a stage are not something to jump off here' : entry.read.downed ? 'an opponent on the ground can only be hit by a finisher here' : reasonOf(entry,kindOf(entry)));
  leftOut(list,status,movesOf,guess,false);   // the dashes and throws every fighter has came after the first look
  // a move the converter or a later step took out again takes its entry along
  return list.map(entry => { const own = status.get(entry), left = own.moves ? named(own.moves) : [], notes = [...(estimates.get(entry) || []),...left.flatMap(name => profile.moves.find(move => move.name === name).built?.estimates || [])];
   return {entry, ...(own.moves && !left.length ? {state:'missing', reason:'its moves are not there'} : own), ...(left.length ? {moves:left} : {}), ...(notes.length ? {estimate:[...new Set(notes)]} : {})}; });
 }
 return {list, kit, cond, status, finish, chained, giveWay, holdOf:kit.build.holdOf};
};
Object.assign(module.exports,{normals});
