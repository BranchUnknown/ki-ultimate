'use strict';
// From the game's own command list to moves. Each entry says what to press and what has to be true (inputs.js), its rows say what
// happens (rows.js, phases.js). Every entry ends as playable, as covered by something the importer builds anyway, or as missing
// with a reason: nothing is left out in silence. Nothing in here knows a fighter.
const {familyOf, framesOf, rangesOf, toldOf, shotsOf, similar, readName, NORMAL} = require('./rows');
const {doesOf, choose} = require('./phases'), {turning} = require('./modern');

const LABEL = {lt:'Quick',med:'Medium',hvy:'Fierce'}, STRENGTH = {Q:'lt',M:'med',F:'hvy'}, WORD = {lt:'Lt',med:'Med',hvy:'Hvy'};
const BEHIND = -40;   // where somebody who appears behind the opponent, or passes him, stands: so many pixels from his middle
const flat = text => String(text || '').toLowerCase().replace(/[^a-z0-9]/g,'');
const pairOf = button => button.length > 2;                       // both buttons of one strength, or three
const shadowInput = button => button === 'PP' || button === 'KK';
// What a kind of move is in a combo: opener or special (state 2), linker (3), ender (5); out of which it comes.
const KINDS = {
 command:{category:'Command Normals'},
 special:{category:'Special Moves', state:2, cancelFrom:[1]},
 shadow:{category:'Shadow Moves', state:2, cancelFrom:[1], shadow:true},
 linker:{category:'Linkers', label:' Linker', state:3, free:false, onHit:true, cancelFrom:[2,4]},
 ender:{category:'Enders', label:' Ender', state:5, free:false, onHit:true, cancelFrom:[2,3,4]},
 follow:{category:'Special Moves', state:2, free:false},
 // the next press of a target combo
 next:{category:'Command Normals', state:1, free:false, onHit:true}
};
const BUTTONS = {QP:'LP',MP:'MP',FP:'HP',QK:'LK',MK:'MK',FK:'HK'};
const FULL = 2000; // both bars of the shadow meter (sadira-standalone.json)
const HOLD = 44;   // how far in front of him somebody he holds stands, in pixels: ours

// list: readCommandList with the game's text. kit: {character, rows, find, picker, build (phases.js), moves (added to), openers (the entries'
// inputs that open a combo)}
module.exports = function moveList(list, kit) {
 const {character, rows, find, picker, build, moves} = kit;
 const status = new Map(), taken = new Map(), names = new Set(moves.map(move => move.name));
 const settle = (entry, state, more) => { if (!status.has(entry) || state === 'playable' && status.get(entry).state !== 'playable') status.set(entry,{state,...more}); };
 const playable = (entry, made, note) => settle(entry,'playable',{moves:made.map(move => move.name), ...(note ? {note} : {})});
 const covered = (entry, by) => settle(entry,'covered',{by});
 const missing = (entry, reason) => settle(entry,'missing',{reason});

 // ---- Rows of an entry ----
 const start = character.toLowerCase() + '_', has = stem => !!stem && familyOf(rows,stem).length > 0;
 const bare = stem => stem.slice(start.length).replace(/^(?:(?:Spc|Shdw|Lnk|End\d?|Cmd|Jmp|Air)_)+/i,'');
 // every stem of a kind ("Spc", "Lnk", "End1" ...): the rows' names without their parts and strengths
 const stems = new Map();
 for (const row of rows) {
  const kind = row.frames > 0 && row.move.toLowerCase().startsWith(start) && /^(Jmp_Spc|Shdw_Lnk|Shdw_End|Shdw|Spc|Lnk|End1|End|Cmd)_/i.exec(row.move.slice(start.length))?.[1].toLowerCase();
  if (!kind) continue;
  const stem = row.move.replace(/(?:_(?:Begin|Start|Strt|Attempt|Atk\d*|Attack|Hit|LastHit|Lnd|Land(?:ing)?|End|Recovery|Falling|Hold|Release|Lvl|Level\d*|Lt|Med|Hvy|Chain|\d+))+$/i,'');
  if (!stems.has(kind)) stems.set(kind,new Map());
  stems.get(kind).set(stem.toLowerCase(),stem);
 }
 // the stem of a kind whose name is most like one of these
 function nearest(kind, wanted, least = .6, fits = () => true) {
  let best = null;
  for (const stem of [...stems.get(kind)?.values() || []].filter(fits)) for (const name of wanted.filter(Boolean)) {
   const score = similar(readName(bare(stem)).core,readName(name).core);
   if (score >= least && !(best?.score >= score)) best = {stem, score};
  }
  return best?.stem;
 }
 // Where to look for the rows of an entry, best first. The list names a row, or its first part, or only a similar one.
 function stemsFor(entry, kind, {two, many}) {
  const named = entry.row && entry.row.replace(/_(?:Begin|Start|Strt)$/i,''), wide = named && many ? named.replace(/(?:_Lnd)?_(?:Lt|Med|Hvy)$/i,'') : named;
  const core = wide && has(wide) ? bare(wide) : entry.row ? bare(entry.row) : '', key = entry.name.replace(/^(?:SHDW|SHADOW|AIR|LNK)_/i,''), like = [core,key,entry.title];
  // the same move under another heading of the list has the name its rows go by
  const plainTitle = title => flat(title).replace(/^shadow/,''), kin = list.filter(other => other !== entry && other.row && plainTitle(other.title) === plainTitle(entry.title)).map(other => bare(other.row).replace(/(?:_(?:Begin|Start|Strt|Lnd|Lt|Med|Hvy))+$/i,''));
  if (!entry.row) like.unshift(...new Set(kin));
  const at = prefix => core && has(character + '_' + prefix + '_' + core) ? character + '_' + prefix + '_' + core : null, out = [];
  const fits = stem => at('End1') ? stem : sameKind(entry,stem);
  if (kind === 'ender') out.push(...two ? [at('Shdw_End'),nearest('shdw_end',like),at('Shdw'),nearest('shdw',like)] : [fits(at('End1') || nearest('end1',like)),at('End1'),nearest('end1',like),strikes(at('End')),at('End2'),nearest('end',like,.6,strikes)]);
  else if (kind === 'linker') out.push(...two ? [at('Shdw_Lnk'),nearest('shdw_lnk',like,.7),at('Shdw'),nearest('shdw',like)] : [/_Lnk_/i.test(wide || '') ? wide : null,at('Lnk'),nearest('lnk',like)]);
  else if (two && !/_Shdw_/i.test(wide || '')) out.push(at('Shdw'),nearest('shdw',like));
  out.push(wide,named,entry.row);
  if (!has(named)) out.push(...kin.flatMap(name => (two ? ['Shdw','Spc'] : ['Spc']).map(from => character + '_' + from + '_' + name)));
  if (!has(named)) out.push(...(two ? ['shdw'] : kind === 'command' ? ['cmd','spc'] : ['spc','cmd']).map(from => nearest(from,like)));
  return [...new Set(out.filter(has))];
 }
 // What an ender does is told twice, in the first words of its text and in a column of its row. Where the row found by its name does
 // something else and one other does exactly this, it is that one's.
 const TELLS = [[/hard knockdown/i,/^HARD$/],[/\blauncher\b/i,/^LNCH$/],[/wall ?splat/i,/^WSPLT$/],[/\bexchange\b/i,/^(?:XCHNG|CRS)$/],[/\bdamage\b/i,/^DAM$/],[/\bbattery\b/i,/^BAT$/],[/\bstagger/i,/^STAG$/],[/ground bounce/i,/^GBNCE$/]];
 const codesOf = stem => familyOf(rows,stem).map(({row}) => String(row.frame_data?.['Special Characteristics'] || '').split(',').map(word => word.trim()).filter(Boolean)).find(codes => codes.length) || [];
 function sameKind(entry, stem) {
  const said = /^([^.]*?)\bEnders?\b/i.exec(entry.about || '')?.[1] || '', told = TELLS.filter(([words]) => words.test(said)), has_ = (name, some) => told[some ? 'some' : 'every'](([,code]) => codesOf(name).some(one => code.test(one)));
  if (!told.length || stem && (has_(stem,true) || !TELLS.some(([,code]) => codesOf(stem).some(one => code.test(one))))) return stem;
  const others = [...stems.get('end1')?.values() || []].filter(name => has_(name));
  return others.length === 1 ? others[0] : stem;
 }
 const strikes = stem => stem && familyOf(rows,stem).some(({row}) => doesOf(row) || toldOf(row).damages.length) ? stem : null;
 // "X_Lt_Rage", "X_Rage": the version called Rage of X, [stem, variant]
 function versionOf(row) {
  const found = /^(.*?_(?:Spc|Shdw|Cmd|Lnk|End1)_.+?)(?:_(?:Lt|Med|Hvy))?_([A-Z][A-Za-z]+)$/.exec(row || '');
  return found && has(found[1]) && familyOf(rows,found[1]).some(item => item.variant.toLowerCase() === found[2].toLowerCase()) ? [found[1],found[2]] : null;
 }
 // The same move done in the air has rows of its own in one of a few spellings; [stem, variant].
 function airStems(stem) {
  const swap = to => stem.replace(/_(Spc|Shdw|Cmd)_/i,to), forms = [swap('_Jmp_$1_'),swap('_$1_Air_'),swap('_Air_'),stem.replace(/_Ground/i,'_Air')].filter(form => form !== stem && has(form)).map(form => [form,'']);
  const variant = familyOf(rows,stem).find(item => /^(?:Air|InAir)$/i.test(item.variant))?.variant;
  return [...forms,...(variant ? [[stem,variant]] : []),...(/_(?:Air|Jmp)/i.test(stem) ? [[stem,'']] : [])];
 }

 // ---- Names ---- the game's own; what makes two alike different is added
 function nameOf(title, extra, strength) {
  const label = strength ? ' (' + LABEL[strength] + ')' : '';
  let name = title;
  for (const more of ['',...extra,' 2',' 3',' 4',' 5',' 6',' 7',' 8',' 9']) if (!names.has((name = title + more) + label)) break;
  names.add(name + label);
  return name + label;
 }

 // ---- One move ----
 const opens = (motion, button) => kit.openers.has(motion.join('') + (shadowInput(button) || pairOf(button) ? button : button.at(-1)));
 // {title, extra, input: {motion, button}, kind, air, label (its strength is part of its name), stem, variant, rules} -> the moves made ([]: no rows for it)
 function make(entry, {title = entry.title, extra = [], motion, button, kind, air = false, label = false, stem, variant = '', strength = STRENGTH[button[0]], rules = {}, lunge}) {
  if (pairOf(button) || shadowInput(button)) strength = rules.strength || null;
  // one row for the punch and one for the kick, and the list names the first of them
  const side = /[PK]$/.test(button) && (button.at(-1) === 'P' ? 'Punch' : 'Kick'), twin = side && (stem + (variant ? '_' + variant : '')).replace(/_(?:Punch|Kick)$/i,'_' + side);
  if (side) { const own = stem.replace(/_[PK]_(?=[A-Z])/i,'_' + side[0] + '_'); if (own !== stem && has(own)) stem = own; }
  if (twin && /_(?:Punch|Kick)$/i.test(twin) && find(twin)) { if (/^(?:Punch|Kick)$/i.test(variant)) variant = side; else stem = twin; }
  const base = KINDS[kind], reach = lunge ?? (kind !== 'linker' && kind !== 'ender' && motion.length > 1 && opens(motion,button) && motion.join('') !== 'FDDF');
  // a shadow move out of the ender's rows has its own start and landing
  const beside = kind !== 'ender' && /_Shdw_End_/i.test(stem) ? stem.replace(/_Shdw_End_/i,'_Shdw_') : null;
  let built = build.moveOf(stem,{strength, variant, air, lunge:reach, beside, ender:kind === 'ender' ? {shot:throwsOf(entry,stem,strength,button)} : null});
  // the row itself does nothing and the text says what it throws; further rows are what he does without it
  const first = choose(familyOf(rows,stem).filter(item => item.part === 'main' && item.variant.toLowerCase() === variant.toLowerCase()),strength), bare_ = built && first && !doesOf(first.row) && built.main !== first.row && /_Atk\d$/i.test(built.main.move);
  const shoot = (built?.kind === 'none' || bare_) && !rules.setMode && throwsOf(entry,stem,strength,button);
  if (shoot) built = build.moveOf(stem,{strength, variant, air, shoot, ...(bare_ ? {chain:[first]} : {})}) || built;
  // a linker or ender whose own rows show no blow lands like the special of that name
  if (built?.kind === 'none' && /^COMBO_(?:LINK|END)/.test(entry.group)) {
   const kin = list.filter(other => !/^COMBO_/.test(other.group) && flat(other.title) === flat(entry.title) && status.get(other)?.state === 'playable').flatMap(other => kit.moves.filter(move => status.get(other).moves.includes(move.name))).find(move => move.built?.kind === 'hit' && (!strength || move.input.at(-1) === button));
   if (kin) built = {...kin.built, phases:kin.phases.map(({lunge:_l, ...phase}) => phase), estimates:[...kin.built.estimates,'its blows are those of the special with this name']};
  }
  if (!built) return [];
  const {strength:_, spendsBy, ...own} = rules, {shadow, state, label:kindOf = '', ...plain} = base, passive = built.kind === 'none';
  const stance = air ? 'air' : motion.length > 1 || /^D/.test(motion[0] || '') || pairOf(button) || shadowInput(button) || ['follow','next','linker','ender'].includes(kind) ? 'any' : 'stand';
  const move = {...plain, name:nameOf(title + (title.endsWith(kindOf) ? '' : kindOf),extra,label && strength), input:[...motion,button], stance, ...(air ? {airborne:true, ...(kind === 'special' || kind === 'shadow' ? {cancelFrom:[6]} : {})} : passive ? {} : {state:state ?? (opens(motion,button) ? 2 : 1)}),
   ...(shadow || shadowInput(button) && kind !== 'follow' ? {shadow:true} : {}), ...(opens(motion,button) && (kind === 'special' || kind === 'command') && !air ? {opener:true} : {}), ...own, phases:built.phases};
  if (built.kind === 'follows' || built.held) Object.assign(move,{tracks:true, ...(built.active ? {active:built.active} : {}), ...(built.gain ? {thrown:{gain:built.gain}} : {})});
  // two rows of one name: the converter may read the one without the hit
  if (built.kind === 'hit' && built.phases.some(phase => phase.row && rows.filter(row => row.frames > 0 && row.move.toLowerCase() === phase.row.toLowerCase()).length > 1)) move.active = built.windows;
  // a shadow move by another input than two of a kind takes all there is
  if (kind === 'shadow' && !shadowInput(button) && pairOf(button)) move.meterCost = FULL;
  if (spendsBy?.each[button]) move.spends = {...move.spends,[spendsBy.name]:spendsBy.each[button]};
  if (kind === 'ender' && /^Stagger Ender\b/i.test(entry.about || '')) { move.stagger = 90; built.estimates.push('how long he staggers'); }
  if (passive) { move.movement = true; delete move.onHit; }
  if (kind === 'follow' && air) move.stance = 'air';
  if (built.weak.length && built.kind !== 'none') move.clipGuess = true;
  Object.defineProperty(move,'built',{value:built, enumerable:false, configurable:true});
  if (built.kind === 'grab') return grab(entry,move,built,stem,strength,kind);
  if (built.caught) return caught(move,built,stem);
  const answer = !air && kind !== 'linker' && kind !== 'ender' && COUNTER.test(entry.about || '') && counter(entry,move,stem,strength);
  if (answer) return answer;
  if (passive && kind !== 'follow' && VANISHES.test(entry.about || '')) vanish(entry,move,button);
  const there = built.kind === 'hit' && !air && /\bteleports?\b[^.]{0,40}\b(behind|in front of)\b/i.exec(placeOf(entry));
  if (there) comesOut(move,/behind/i.test(there[1]) ? BEHIND : 56);
  if (passive && /\babsorbs\b[^.]*\battacks/i.test(entry.about || '')) move.projectileProof = [1,built.length];
  return [move];
 }
 // Whom his blows have knocked up he catches: once they have landed and were not blocked, the move goes on as this one, which strikes him wherever he is by then.
 function caught(move, built, stem) {
  const rest = build.moveOf(stem,{chain:built.caught}), at = built.struckIn + 1, last = move.phases.at(-1);
  if (!rest) return [move];
  const into = nameOf(move.name + ' Catch',[]), {state, cancelFrom, opener, meterCost, shadow, needs, spends, gives, setMode, active, ...same} = move;
  // (`then`: the first frame after the blow looks whether it has)
  if (!move.phases[at]) move.phases.push({clip:last.clip, clipFrames:[Math.max(0,(picker.framesOfClip(last.clip) || 2) - 2),Math.max(1,(picker.framesOfClip(last.clip) || 2) - 1)], frames:2, velocityX:0});
  move.phases[at] = {...move.phases[at], then:into};
  return [move,{...same, name:into, stance:'any', followUp:true, state:2, tracks:true, ...(rest.gain ? {thrown:{gain:rest.gain}} : {}), phases:rest.phases}];
 }
 // ---- What only the description says ----
 const THROWS = /\b(?:fires?|shoots?|throws?|tosses|launches|spits|sends out|summons|obliterates)\b/i, NOT_THROWN = /\b(?:fake|does not hit|himself|herself|picks up|throws? (?:the|his|her) opponent)\b/i;
 // the way it goes, in degrees below straight ahead
 const angleOf = text => /straight (?:down|into the ground)/i.test(text) ? 80 : /vertical/i.test(text) ? -80 : /up-forward|upward/i.test(text) ? -40 : /down-forward|downward/i.test(text) ? 35 : /\barc\b/i.test(text) ? -15 : 0;
 // what the table calls it and what the text says
 const SAME = [[/bullet|carbine|shotgun/,/\b(?:gun|carbine|bullets?|shots? )\b/i],[/missile/,/\b(?:rockets?|missiles?)\b/i],[/meteor/,/\bbombs?\b/i]];
 // The row of the shot table a description means: the thing's name in it, for this kind of move and this strength.
 function throwsOf(entry, stem, strength, button) {
  if (kit.shots?.has(entry)) return kit.shots.get(entry);
  const about = entry.about || '';
  if (!THROWS.test(about) && !/ Shot\b/.test(entry.title) || NOT_THROWN.test(about)) return null;
  const words = flat(entry.title + ' ' + about + ' ' + bare(stem)), shadow = /_Shdw_/i.test(stem) || shadowInput(button), sizes = {lt:/light|_lt|low/,med:/medium|_med/,hvy:/heavy|_hvy/}, kind = /_End\d?_/i.test(stem) ? 'end' : /_Lnk_/i.test(stem) ? 'lnk' : '';
  const ranked = [...build.table.keys()].map(name => {
   const parts = name.split('_').map(part => part.replace(/\d+$/,'')), core = parts.find(part => part.length > 3 && words.includes(flat(part)) && !/^(?:medium|heavy|light|shadow|ender|special)$/.test(part)) || parts[0];
   if (core.length < 4 || !words.includes(flat(core)) && !SAME.some(([word,said]) => word.test(core) && said.test(about)) && !(similar(core,readName(bare(stem)).core) >= .75)) return null;
   let score = core.length * .01;
   for (const [size,pattern] of Object.entries(sizes)) if (pattern.test(name)) score += size === strength ? .3 : -.2;
   score -= /shadow|shdw/.test(name) === shadow ? 0 : .5;
   for (const [word,wanted] of [['end',kind === 'end'],['lnk',kind === 'lnk'],['instinct',false],['flameon',false],['combo',false],['chain',false],['no_dmg',false],['self',/self/i.test(entry.title)]]) if (name.includes(word) !== wanted) score -= .4;
   return [score,name];
  }).filter(Boolean).sort((a,b) => b[0] - a[0]), [found] = ranked;
  const turn = list.filter(other => JSON.stringify(other.read?.ways?.[0]?.steps) === JSON.stringify(entry.read?.ways?.[0]?.steps)).indexOf(entry), each = new RegExp('\\{' + button + '\\} fires (\\d+)').exec(about)?.[1] || /\b(?:group of|group) (\d+)\b/.exec(about)?.[1];
  const level = found && ranked.filter(([score]) => score === found[0]);
  return found ? {name:level[Math.max(0,turn) % level.length][1], angle:angleOf(about), count:Number(each) || 1} : null;
 }
 // "Counter": the pose catches a hit, and the row after it answers.
 const COUNTER = /\b(?:counters?|parr(?:y|ies)|deflects?|catches)\b/i;
 function counter(entry, move, stem, strength) {
  const answer = familyOf(rows,stem).filter(item => item.part === 'atk' && !item.variant), row = choose(answer,strength)?.row, at = move.phases.findIndex(phase => phase.row === row?.move);
  if (!row || at < 1 || framesOf(find(move.phases[at-1].row) || row,'hit').length) return null;
  const into = nameOf(move.name + ' Hit',[]), {input, stance, cancelFrom, opener, meterCost, needs, spends, setMode, ...rest} = move;
  move.built.estimates.push('how long it catches a hit');
  const pose = move.phases.slice(0,at).map(phase => ({...phase, frames:Math.max(phase.frames || 0,Math.min(49,find(phase.row)?.frames || 30)), trim:true}));
  const {gives, ...base} = move;
  for (const field of ['active','gives','state','opener','onHit']) delete move[field];
  Object.assign(move,{movement:true, parry:[3,Math.min(24,pose[0].frames - 4)], into, phases:pose});
  return [move,{...rest, name:into, input, stance, followUp:true, state:2, phases:move.built.phases.slice(at)}];
 }
 // "Teleports", "sinks into the ground and appears behind": gone for a moment, then on the side of the opponent the text names.
 const VANISHES = /\b(?:teleports?|sinks into the ground)\b/i, GONE = 12;
 // (what the text tells of the move with a direction comes after that direction)
 function placeOf(entry) {
  const parts = (entry.about || '').split(/(?=\{[BF]\} ?\+)/);
  return entry.side ? parts.find(part => part.startsWith('{' + entry.side + '}')) || entry.about : parts[0];
 }
 function vanish(entry, move, button) {
  const phase = move.phases[0], own = find(phase.row), length = own && picker.framesOfClip(phase.clip);
  if (move.phases.length > 2 || !length) return;
  // (so many pixels short of the opponent, or beyond)
  const said = new RegExp('\\{' + button + '\\}([^{]*)').exec(entry.about)?.[1] || entry.about, side = /\bbehind\b/i.test(said) ? BEHIND : /short distance/i.test(said) ? 100 : 56;
  const frames = Math.min(60,own.frames), before = Math.min(14,Math.max(6,Math.round(frames / 3))), after = Math.max(10,frames - before - GONE);
  move.phases = [{row:phase.row, clip:phase.clip, clipFrames:[0,Math.min(length - 1,before)], frames:before, trim:true, velocityX:0},{row:phase.row, rowFrom:before, synthetic:{shape:'vanish', color:kit.energy || '#b03cff'}, frames:GONE, teleport:{height:1, over:side}, velocityX:0},
   {row:phase.row, rowFrom:before + GONE, clip:phase.clip, clipFrames:[Math.max(0,length - 1 - after),length - 1], frames:after, trim:true, velocityX:0}];
  move.keepOnLanding = true;
  move.built.estimates.push('where he comes out again');
 }
 // "Teleports behind the opponent and performs a punch": he is gone before the blow, as long as the game waits for it beyond the row that strikes, or
 // for the start of that row.
 function comesOut(move, over) {
  const {main, first} = move.built, at = move.phases.findIndex(phase => phase.row === main.move), blow = move.phases[at], sum = phases => phases.reduce((all,phase) => all + (phase.frames || find(phase.row)?.frames || 0),0), own = first - sum(move.phases.slice(0,at)), wait = (toldOf(main).impact || 0) - own;
  const gone = (row, from, frames) => ({row, rowFrom:from, synthetic:{shape:'vanish', color:kit.energy || '#b03cff'}, frames, teleport:{height:1, over}, velocityX:0}), before = move.phases[at - 1];
  if (at < 0 || !blow.clip) return;
  if (wait > 3 && before) {
   move.phases.splice(at,0,gone(before.row,before.frames || 0,wait));
   Object.defineProperty(move,'built',{value:{...move.built, first:first + wait, last:move.built.last + wait, length:move.built.length + wait}, enumerable:false, configurable:true});
  } else if (own > 8) {
   const {lunge, ...rest} = blow, [from,to] = blow.clipFrames || [0,picker.framesOfClip(blow.clip) - 1], whole = blow.frames || main.frames, left = own - 5;
   move.phases.splice(at,1,gone(main.move,0,left),{...rest, rowFrom:left, clipFrames:[Math.min(to - 1,from + Math.round(left * (to - from) / whole)),to], frames:whole - left, trim:true});
  } else return;
  for (const phase of move.phases) delete phase.lunge;
  move.keepOnLanding = true;   // (he comes out just above the ground)
  move.built.estimates.push('where he comes out again');
 }
 // A move without a hit, a gift, a step or a trick: only its pose would be there.
 const MOVES = /\b(?:teleport|appears|sinks|melts|runs?|rolls?|steps?|dash|glide|travels?|hop|leaps|jumps?|flips|vanish|invulnerab|duck|low stance|slide|levitate|fake|feint|does not hit|absorbs|recycles|switch|transfers|(?:quickly )?moves? forward)/i;
 const idle = (entry, made) => made.length > 0 && made.every(move => move.built?.kind === 'none' && move.movement && !['setMode','gives','parry','throw','hold','into','projectileProof'].some(field => move[field] !== undefined)) && (/^COMBO_(?:LINK|END)/.test(entry.group) || SENDS.test(entry.about || '') || !MOVES.test(entry.about || ''));
 // something is sent out that the export knows nothing about
 const SENDS = /\blaunches an? \w+ that\b/i;
 // A command grab: the row's own window takes hold, then what the game plays once he has them, with the opponent in hand.
 function grab(entry, move, built, stem, strength, kind) {
  let held = heldRow(stem,strength), clip = held && (picker.pick(held) || kit.blows.standIn(held));
  // no row for the hold: the try goes on with him in hand
  if (!clip) { held = built.main; clip = picker.pick(held) || kit.blows.standIn(held); if (clip) built.estimates.push('what he does with the opponent in hand'); }
  if (!held || !clip) return [];
  // (where only one strength has its numbers, the others go by those)
  const stated = [held,built.main].find(row => row && toldOf(row).damages.length), like = !stated && choose(familyOf(rows,built.main.move.replace(/_(?:Lt|Med|Hvy)$/i,'')).filter(item => item.part === 'main' && !item.variant && toldOf(item.row).damages.length && doesOf(item.row) === 'grab'),strength)?.row, numbers = stated || like;
  const damage = numbers ? Math.min(120,toldOf(numbers).damages.reduce((sum,value) => sum + value,0)) : undefined, data = (numbers || [held,built.main].find(row => /\d/.test(row.frame_data?.['Frame Advantage on Hit'] || '')))?.frame_data, gain = parseInt(data?.['Frame Advantage on Hit'],10), codes = String(data?.['Special Characteristics'] || '');
  if (like) built.estimates.push('what it does to them: the numbers are those of another strength');
  if (clip.weak) built.estimates.push('which clip the hold plays');
  const hits = framesOf(held,'hit'), own = held !== built.main && build.holdOf(held,['linker','ender'].includes(kind) ? null : numbers), frames = own ? own.length : Math.max(16,Math.min(held.frames,Math.max(picker.framesOfClip(clip.clip) || held.frames,(hits.at(-1) || 0) + 6))), release = own ? own.release : Math.max(3,Math.min(frames - 6,hits.length ? rangesOf(hits).at(-1)[0] : Math.round(frames * .6)));
  const blow = {row:held.move, clip:clip.clip, frames, trim:true, velocityX:0}, blows = own ? own.phases : [blow];
  // in a combo they are already his: he takes hold, which keeps them there, and the hit comes as a blow
  if (kind === 'linker' || kind === 'ender') {
   // (the try is over as soon as it has them)
   let left = Math.max(3,built.first + 1);
   const tries = move.phases.flatMap(phase => { const length = Math.min(left,phase.frames || find(phase.row)?.frames || left); left -= length; return length > 0 ? [{...phase, frames:length, trim:true, clipFrames:phase.clipFrames || [0,Math.max(12,length)]}] : []; }), touch = tries.reduce((sum,phase) => sum + phase.frames,0) - 1;
   if (!hits.length || own) {
    const hurts = touch + 1 + (own?.struck || release), total = damage && Math.max(2,Math.min(60,damage));
    move.active = [[touch,touch + 1],[hurts,Math.min(hurts + 2,touch + 1 + frames)]]; move.tracks = true;
    move.strikes = [{damage:1, hit:{record:3, level:'mid', stun:Math.max(40,hurts - touch + 12), recordStun:27, push:0}},total ? {damage:total - 1} : {}];
    if (total) move.damage = total;
    if (!own?.struck) built.estimates.push('when the grab hurts');
   }
   move.phases = [...tries,...blows.map(phase => ({...phase, homing:true}))];
   return [move];
  }
  // (both light buttons with at most a direction: the throw every fighter has, which those buttons are before anything else)
  const plain = /^(?:[FB],)?QPQK$/.test(move.input.join()) && move.stance !== 'air' && framesOf(built.main,'grab').length > 0, back = plain && move.input[0] === 'B';
  if (plain) Object.assign(move,{stance:'stand', input:[back ? 'B' : 'F','QPQK']});
  const into = nameOf(move.name + ' Hold',[]), opener = move.opener, {state, cancelFrom, opener:_, meterCost, shadow, ...same} = move;
  Object.assign(move,{throw:{frames:[built.first,built.last], reach:reachOf(built.main), ...(plain ? {} : {air:true}), ...(!framesOf(built.main,'grab').length ? {against:'air'} : {})}, movement:true, into});
  // (a grab in the air has no reaction in the table for the converter to read)
  if (move.throw.against) move.hit = {record:3, level:'mid'};
  const launches = /LNCH|UPP/.test(held.frame_data?.['Special Characteristics'] || built.main.frame_data?.['Special Characteristics'] || '');
  if (!hits.length && !own?.struck) built.estimates.push('when the grab hurts');
  return [move,{...same, stance:'any', name:into, followUp:true, movement:true, ...(opener ? {state:2} : {}), ...(damage ? {damage} : {}), unblockable:true, active:[[release,release + 2]], hold:{distance:HOLD, until:release - 1, ...(back ? {swap:turning(release)} : {})},
   hit:opener ? {record:3, level:'mid', stun:48, recordStun:27, push:0} : {record:launches ? 27 : 24, level:'mid'}, ...(opener || launches ? {} : {hard:true}), ...(Number.isFinite(gain) ? {thrown:{gain, ...(/HARD/.test(codes) ? {hard:true} : {}), ...(launches ? {launch:true} : {}), ...(opener && !/HARD|BNCE|LNCH|UPP/.test(codes) ? {stands:true} : {})}} : {}), phases:blows}];
 }
 // how far a grab reaches, next to a plain throw (whose reach is modern.js's)
 function reachOf(row) {
  // (from where he stands; a box on a hand or a head is where that is by then: as far as a throw)
  const far = found => Math.max(0,...(found?.events || []).filter(({class:type, props:p}) => type === 'HitboxProps' && /Throw Active/.test(p.Flags || '') && /^S_XForm$/i.test(p['Bone Attachment 1'] || '')).map(({props:p}) => (p['Bone 1 Offset X'] || 0) + (p['Size X'] || 0) / 2));
  const plain = far(find(character + '_Cmd_ThrowF')), own = far(row);
  return plain && own ? Math.round(Math.max(8,Math.min(200,14 + (own - plain) * 64))) : 14;
 }
 function heldRow(stem, strength) {
  // ("X_Attempt" and "X_Success")
  const taken = /_Attempt$/i.test(stem) && find(stem.replace(/_Attempt$/i,'_Success'));
  if (taken?.frames > 0) return taken;
  const own = familyOf(rows,stem).filter(item => item.part === 'atk' && !item.variant), core = bare(stem), kind = /_(Lnk|End\d?|Shdw)_/i.exec(stem)?.[1], second = name => (/(?:^|_)Shdw_(Lnk|End)/i.exec(name)?.[1] || '').toLowerCase();
  const held = rows.filter(row => row.frames > 0 && row.move.toLowerCase().startsWith(start + 'ga_') && !/_BOSS|Ultra|Return|Jitter/i.test(row.move)).map(row => {
   const name = row.move.slice(start.length + 3), plain = name.replace(/^(?:(?:Lnk|End\d?|Shdw)_)+/i,''), other = /^(Lnk|End\d?|Shdw)_/i.exec(name)?.[1] || /_(End\d?)$/i.exec(name)?.[1], read = readName(plain);
   return [similar(readName(core).core,read.core) - ((kind || '').toLowerCase() === (other || '').toLowerCase() && second(stem) === second(name) ? 0 : .15) - (read.strength && read.strength !== strength ? .1 : 0) + (read.strength === strength && strength ? .05 : 0),row];
  }).filter(([score]) => score >= .55).sort((a,b) => b[0] - a[0])[0]?.[1];
  return held || choose(own,strength)?.row;
 }

 // ---- An entry's own inputs ----
 // Registers what was built; the same input with the same conditions exists once.
 function add(made, conditions = '') {
  for (const move of made) moves.push(move);
  const move = made[0];
  if (move) taken.set([move.free === false ? move.category : 'free',move.stance,move.input.join(' '),conditions].join('|'),made);
  return made;
 }
 const known = (kind, stance, input, conditions = '') => { const find_ = from => taken.get([from,stance,input.join(' '),conditions].join('|')), own = KINDS[kind].free === false ? KINDS[kind].category : 'free'; return find_(own) || (conditions && kind === 'follow' ? find_('free') : undefined); };
 // every button of a one-step way, on the ground and in the air
 function single(entry, way, kind, {rules, title, extra = [], conditions} = {}) {
  const {motion, buttons, any} = way.steps[0], made = [], many = buttons.length > 1;
  const airs = entry.read.air === 'only' || entry.air ? [true] : entry.read.air === 'ok' || way.air ? [false,true] : [false];
  for (const air of airs) for (const button of buttons) {
   const strength = STRENGTH[button[0]], two = shadowInput(button), stance = air ? 'air' : motion.length > 1 || /^D/.test(motion[0] || '') || pairOf(button) || two ? 'any' : 'stand';
   let before = known(kind,stance,[...motion,button],conditions) || (motion.join() === 'D' ? known(kind,'crouch',[button],conditions) : null);
   // the list has a move of its own for a button: it takes the normal's place
   if (before?.[0].category === 'Normals' && entry.row && has(entry.row) && !NORMAL.test(picker.suffix({move:entry.row}))) { moves.splice(moves.indexOf(before[0]),1); before = null; }
   if (before) { made.push(...before.filter(move => !made.includes(move))); continue; }
   // (a linker or an ender with a row of its own kind plays that: the second word of a name like "Spc_Meteor_Strike" is no version of the first)
   const kindRow = {linker:'Lnk',ender:'End1'}[kind], version = many && !(kindRow && entry.row && has(character + '_' + kindRow + '_' + bare(entry.row))) && versionOf(entry.row);
   let done = version ? make(entry,{title:title || entry.title, extra, motion, button, kind, air, label:many, stem:version[0], variant:version[1], rules}) : [];
   // a row for each button ("X_FollowUp_MK")
   const coded = kind === 'follow' && entry.row && rows.find(row => row.frames > 0 && new RegExp('^' + entry.row.replace(/(?:_(?:Begin|Start|Strt|Lt|Med|Hvy))+$/i,'') + '_Follow_?Up_' + BUTTONS[button] + '$','i').test(row.move));
   if (coded) done = make(entry,{title:title || entry.title, extra, motion, button, kind, air, label:many, stem:coded.move, rules, strength:null});
   let spare = null;
   if (!done.length) for (const stem of stemsFor(entry,kind,{two, many:many || two})) {
    const ways = air ? [...airStems(stem),...(entry.read.air === 'only' || !airStems(stem).length ? [[stem,'']] : [])] : [[stem,'']];
    for (const [from,variant] of ways) {
     done = make(entry,{title:title || (air && airs.length > 1 && !/\bair/i.test(entry.title) ? 'Air ' : '') + entry.title, extra, motion, button, kind, air, label:many, stem:from, variant, rules});
     if (done.length) break;
    }
    // a linker or ender has to hit: look on for one that does
    if (done.length && ['linker','ender'].includes(kind) && done[0].built.kind === 'none') { names.delete(done[0].name); spare ||= done; done = []; continue; }
    if (done.length) break;
   }
   if (!done.length && spare) done = spare;
   made.push(...add(done,conditions));
  }
  return made;
 }
 // a move made elsewhere: what is asked for by its input finds it
 const register = move => taken.set([move.free === false ? move.category : 'free',move.stance,move.input.join(' '),''].join('|'),[move]);
 return {status, throwsOf, register, idle, versionOf, HOLD, grab, playable, covered, missing, settle, single, make, add, known, stemsFor, airStems, nearest, has, bare, names, nameOf, opens, flat, stems, WORD, LABEL, STRENGTH, KINDS, heldRow, doesOf, NORMAL, shotsOf};
};
Object.assign(module.exports,{KINDS, LABEL, STRENGTH, BEHIND, flat, pairOf, shadowInput});
