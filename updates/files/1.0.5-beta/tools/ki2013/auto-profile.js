'use strict';
// Builds a standalone profile for any KI (2013) export that has no hand-made one: normals from the row names, and
// (with the game's <character>commandlist.xml) command attacks, specials, shadow moves, linkers and enders with
// their real inputs. Clips and rows are matched by name; the travel, hits and damage come from the export.
// With the game's text table the whole list is read (listed.js), under the game's own names. Without it, and for the fighters with a
// file of their own (which knows these moves by name), only what the names in the list say.
const {hitboxes} = require('../import-ki2013-standalone');
const {readCommandList, MOTIONS} = require('./inputs');
const {clipPicker, framesOf, lasting} = require('./rows');
const phaseBuilder = require('./phases');
const borrower = require('./borrow');
const listedMoves = require('./listed');
const handmade = require('./handmade');
const modern = require('./modern');
const shared = require('./sadira-standalone.json');   // shared KI (2013) reaction clips and shadow meter

const buttons = {
 P:{lt:'QP',med:'MP',hvy:'FP'}, K:{lt:'QK',med:'MK',hvy:'FK'}
};
const stances = {stnd:'stand', crch:'crouch', air:'air', jmp:'air'};
const directions = new Set(['U','UF','F','DF','D','DB','B','UB']);
const validButtons = new Set(['QP','MP','FP','QK','MK','FK','PP','KK']);
const strengthNames = {lt:'Quick',med:'Medium',hvy:'Fierce'};
const flat = name => name.toLowerCase().replace(/[^a-z0-9]/g,'');
// How alike two move names are: their longest shared run, a shared ending counting more ("DarkSlide" ~ "NinjaSlide").
function likeness(a, b) {
 a = flat(a); b = flat(b);
 if (a === b) return 100;
 let best = 0;
 for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) {
  let n = 0;
  while (i + n < a.length && j + n < b.length && a[i+n] === b[j+n]) n++;
  if (n >= 4) best = Math.max(best, n + (i + n === a.length && j + n === b.length ? .5 : 0));
 }
 return best;
}
const closest = (name, items, key) => items.map(item => [likeness(name,key(item)),item]).filter(([score]) => score).sort((a,b) => b[0]-a[0])[0]?.[1];

function generateProfile(character, rows, clips, {commandList, cpuList, text, damage, chip, adjust, name, energy, rootMotion = new Map(), rules = {}} = {}) {
 rows = rows.map(lasting);
 const clipByName = new Map(clips.map(clip => [clip.name.toLowerCase(),clip.name]));
 // KI (2013) files some fighters' clips under "placeholder_" names
 const clipNamed = file => clipByName.get(file) || clipByName.get(file.replace(/[^/]+$/,'placeholder_$&'));
 const lengths = new Map(clips.map(clip => [clip.name,Math.round((clip.duration || 0) * 60) + 1]));
 const prefix = character.toLowerCase() + '_';
 const suffix = row => row.move.toLowerCase().startsWith(prefix) ? row.move.slice(prefix.length) : row.move;
 const rowClip = row => typeof row.animation?.path === 'string' && clipByName.get(row.animation.path.toLowerCase());
 const usable = rows.filter(row => rowClip(row) && Number.isInteger(row.frames) && row.frames > 0 && row.frames <= 3600);
 const findPose = (pattern, conventionalClip, airborne = false) => {
  const row = usable.find(row => pattern.test(suffix(row)));
  let clip = row ? rowClip(row) : clipNamed(conventionalClip);
  // a take-off of a few frames: the arc itself is its own "mid" clip
  if (!row && airborne && (!clip || lengths.get(clip) < 12)) clip = clipNamed(conventionalClip.replace('_start_','_mid_')) || clip;
  return clip ? {clip, ...(row ? {row:row.move} : {}), ...(airborne ? {airborne:true} : {})} : undefined;
 };
 const idle = findPose(/^stnd_idle$/i,'navigation/standing/idle_r_01');
 if (!idle) return null;
 const poses = Object.fromEntries([
  ['walk',findPose(/^wlk_fwd$/i,'navigation/standing/walkf_r_01')],
  ['back',findPose(/^wlk_bck$/i,'navigation/standing/walkb_r_01')],
  ['crouch',findPose(/^crch_idle$/i,'navigation/crouching/idle_r_01')],
  ['jump',findPose(/^jmp_neu$/i,'navigation/jumping/jump_start_r_01',true)],
  ['jumpForward',findPose(/^jmp_fwd$/i,'navigation/jumping/jumpf_start_r_01',true)],
  ['jumpBack',findPose(/^jmp_bck$/i,'navigation/jumping/jumpb_start_r_01',true)],
  ['hit',findPose(/^reaction_?standing_?hit$/i,'reactions/standing/r1_highf_r_01')],
  ['block',findPose(/^reaction_?standing_?block$/i,'reactions/standing/r1_block_r_01')],
  ['crouchHit',findPose(/^reaction_?crouching_?hit$/i,'reactions/crouching/r1_highf_r_01')],
  ['crouchBlock',findPose(/^reaction_?crouching_?block$/i,'reactions/crouching/r1_block_r_01')],
  ['taunt',findPose(/^(?:stnd_)?taunt(?:_01)?$/i,'behavior/taunt_r_01')]
 ].filter(([,pose]) => pose));
 const jump = jumpsOf();
 // ---- Jumps ----
 // The game keeps a jump as three clips (start, mid, end) or as one that holds all three. Its root bone draws the arc:
 // where it leaves the ground and comes back splits the single clip, and gives the frames in the air and the height.
 // These stages have no camera that follows a jump up: above 100 pixels (KI2 Jago's is 97) his head leaves the picture.
 function jumpsOf() {
  const TOP = 100;
  const jumps = {}, parts = {};
  for (const [name,letter,start,land,rows] of [['up','','jumpStart','land','(?:neu|fwd)'],['forward','f','jumpForwardStart','landForward','fwd'],['back','b','jumpBackStart','landBack','bck']]) {
   const pose = {up:'jump',forward:'jumpForward',back:'jumpBack'}[name], file = part => clipNamed('navigation/jumping/jump' + letter + '_' + part + '_r_01');
   const startRow = rows_(new RegExp('^jmp_strt_' + rows + '$','i')), landRow = rows_(new RegExp('^jmp_lnd_' + rows + '$','i'));
   const row = found => found ? {row:found.move} : {};
   const mid = file('mid'), whole = mid || file('start'), path = rootMotion.get(whole);
   jumps[name] = {start:0};
   if (!path) continue;
   const first = path.findIndex(([height]) => height > .02), last = path.length - 1 - [...path].reverse().findIndex(([height]) => height > .02);
   const height = Math.max(...path.map(([height]) => height));
   // Some clips stay on the spot or barely rise (the scripts move those fighters): no arc to read.
   if (first < 0 || height < .9) continue;
   const from = Math.max(0,first-1), until = Math.min(path.length-1,last+1);
   const distance = Math.min(3.5,Math.abs(path[until][1] - path[from][1]));
   parts[name] = {frames:until-from, height:Math.min(TOP,Math.round(height*64)), ...(name !== 'up' && distance >= 1 ? {distance:Math.round(distance*64)} : {})};
   const end = file('end');
   if (mid) {
    poses[pose] = {clip:mid, airborne:true};
    if (file('start')) poses[start] = {clip:file('start'), frames:Math.max(1,Math.min(6,startRow?.frames || lengths.get(file('start')) - 1)), ...row(startRow)};
    if (end) poses[land] = {clip:end, ...row(landRow)};
   } else {
    poses[pose] = {...poses[pose], clip:whole, clipFrames:[from,until], airborne:true};
    delete poses[pose].row;
    if (from >= 1) poses[start] = {clip:whole, clipFrames:[0,from], frames:Math.max(1,Math.min(6,startRow?.frames || from)), ...row(startRow)};
    if (lengths.get(whole) - 1 - until >= 4) poses[land] = {clip:whole, clipFrames:[until,lengths.get(whole)-1], ...row(landRow)};
   }
   jumps[name].start = poses[start]?.frames || 0;
  }
  // a direction with no arc of its own takes another's
  for (const name of ['up','forward','back']) {
   const arc = parts[name] || parts.forward || parts.back || parts.up;
   if (!arc) return undefined;
   const {distance,...rest} = arc;
   Object.assign(jumps[name],rest,parts[name] && distance ? {distance} : {});
  }
  return jumps;
 }
 function rows_(pattern) { return rows.find(row => pattern.test(suffix(row)) && Number.isInteger(row.frames) && row.frames > 0); }
 const whole = !!(text && commandList && !adjust), moves = [], seen = new Set();
 if (!whole) for (const row of usable) {
  if (!hitboxes(row).some(box => box.kind === 'hit' && box.from <= row.frames)) continue;
  const normal = /^(stnd|crch|air|jmp)_(?:(cl)_)?(p|k)_(lt|med|hvy)$/i.exec(suffix(row));
  const input = Array.isArray(row.input) ? row.input : normal ? [buttons[normal[3].toUpperCase()][normal[4].toLowerCase()]] : null;
  if (!input || input.length > 9 || !validButtons.has(input.at(-1)) || !input.slice(0,-1).every(token => directions.has(token))) continue;
  const stance = normal ? stances[normal[1].toLowerCase()] : row.stance || 'any';
  if (!['stand','crouch','air','any'].includes(stance)) continue;
  const close = !!normal?.[2], key = [stance,close,input.join(' ')].join(':');
  if (seen.has(key)) continue;
  seen.add(key);
  const name = normal ? [stance === 'air' ? 'Air' : stance === 'crouch' ? 'Crouching' : 'Standing',
   ...(close ? ['Close'] : []), strengthNames[normal[4].toLowerCase()],
   normal[3].toLowerCase() === 'p' ? 'Punch' : 'Kick'].join(' ') : row.name || suffix(row).replace(/_/g,' ');
  moves.push({name,...(normal ? {category:'Normals'} : {}),row:row.move,clip:rowClip(row),input,stance,close,airborne:stance==='air',
   ...(normal && commandList ? stance === 'air' ? {cancelFrom:[6]} : {state:1} : {})});
 }
 if (!moves.length && !whole) return null;
 const profile = {idle, poses, ...(jump ? {jump} : {}), smooth:true, moves, autoHurt:true, level:true, origin:'KI3', ...(name ? {name} : {})};
 if (!commandList) return profile;

 // ---- Moves from the command list ----
 // (some rows come twice, with names that differ only in capitals: the one that hits is meant, else the last)
 const rowByName = new Map();
 for (const row of rows) {
  const file = row.move.toLowerCase(), other = rowByName.get(file);
  if (Number.isInteger(row.frames) && row.frames > 0 && row.frames <= 3600 && (!other || framesOf(row,'hit').length || !framesOf(other,'hit').length)) rowByName.set(file,row);
 }
 const find = file => rowByName.get(file.toLowerCase());
 const moveClips = clips.map(clip => clip.name).filter(file => /(^|\/)(specials?|enders|commandattacks|shadow)\//i.test(file));
 const bare = file => file.replace(/^.*\//,'').replace(/^placeholder_/i,'').replace(/(_[rl])?_\d+$/i,'');
 const core = row => suffix(row).replace(/^.*?(?:Spc|Shdw|Lnk|End\d?|Cmd|Air)_(?:(?:Lnk|End\d?|Air)_)*/i,'').replace(/_(?:Lt|Med|Hvy|Lnd|Begin|Start|Atk\d).*$/i,'');
 const clipOf = row => rowClip(row) || closest(core(row),moveClips.slice().sort((a,b) => a.length-b.length),bare);
 const attacks = row => {
  const frames = new Set();
  for (const box of hitboxes(row)) if (box.kind === 'hit') for (let t = box.from; t <= Math.min(box.to,row.frames); t++) frames.add(t);
  return frames;
 };
 const shots = row => (row.events || []).filter(event => event.class === 'ProjectileProps' && event.props['Projectile Name']);
 const playable = row => !!row && !!clipOf(row) && (attacks(row).size > 0 || shots(row).length > 0);
 const hitCount = row => String(row.frame_data?.Damage ?? '').split(',').filter(value => Number(value) > 0).length;
 // The strengths' own speeds are in the game's scripts, not the export
 const speeds = {lt:5,med:7,hvy:9};
 // Frames from start to finish when the move connects, from the game's frame data. One strength measured much shorter than
 // the others (it struck point blank) takes theirs.
 function realLength(row) {
  const read = row => { const at = key => /^\d+$/.test(row?.frame_data?.[key] ?? '') ? Number(row.frame_data[key]) : NaN; return at('Impact Frame') + at('Recovery after Impact Frame'); };
  const file = row.move.replace(/_(?:Lt|Med|Hvy)$/i,''), all = ['Lt','Med','Hvy'].map(strength => read(find(file + '_' + strength))).filter(Boolean);
  const own = read(row), most = Math.max(0,...all);
  return own ? own < most * .6 ? most : own : 0;
 }
 function phasesOf(row, {air = false, strength = 'med', lunge = false} = {}) {
  const clip = clipOf(row), native = lengths.get(clip), landing = find(row.move.replace(/_(?:Lt|Med|Hvy)$/i,'') + '_Lnd');
  const begin = find(row.move + '_Begin'), phases = [];
  let landed;
  if (begin) phases.push({row:begin.move, clip:clipOf(begin) || clip, clipFrames:[0,4], frames:8, velocityX:0});
  const main = {row:row.move, clip}, frames = attacks(row), hits = hitCount(row), more = landing && attacks(landing).size > 0;
  // a landing row plays the rest of the clip, at the clip's own speed
  const split = landing && native > row.frames + 4;
  if (split) main.clipFrames = [0,row.frames-1];
  // In the game a leap ends when the feet touch down, well before its clip does. The frame data has the real length:
  // hurry what follows the strike so the move, landing included, takes that long.
  const total = split && !more && realLength(row);
  if (total && total < native) {
   const last = Math.max(...frames), pivot = last < row.frames - 1 ? last : Math.min(...frames) + 4;
   const length = Math.max(total - landing.frames, pivot + 6);
   if (length < row.frames) { Object.assign(main,{frames:length,pivot}); landed = landing.frames; }
  }
  let windows = 0;
  for (const t of frames) if (!frames.has(t-1)) windows++;
  if (!more && hits > windows && windows && frames.size >= hits) main.hits = hits;
  const projectiles = shots(row).map(({props}) => ({sprite:'energy', ...(energy ? {color:energy} : {}), tick:Math.max(1,Math.min(row.frames,props['Trigger Frame'] || 1)),
   damageRow:props['Projectile Name'], speed:speeds[strength], angle:air ? 40 : 0, lifetime:90, offset:[props['Offset Z'] ?? .8,props['Offset Y'] ?? 1.2]}));
  projectiles.sort((a,b) => a.tick-b.tick);
  // an air move ends at the landing, some 20 frames away: throw everything before that
  if (air && projectiles.length && projectiles.at(-1).tick > 16) projectiles.forEach((shot,index) => { shot.tick = 4 + Math.round(12 * index / Math.max(1,projectiles.length-1)); });
  if (projectiles.length) main.projectiles = projectiles;
  if (lunge && frames.size && !projectiles.length) main.lunge = {speed:speeds[strength], frames:Math.min(24,Math.max(...frames))};
  phases.push(main);
  if (split) phases.push({...(more ? {row:landing.move, frames:landing.frames} : landed ? {frames:landed} : {}), clip, clipFrames:[row.frames-1,native-1]});
  else if (more) phases.push({row:landing.move, clip:clipOf(landing) || clip});
  return phases.map(phase => air ? {...phase, airborne:true, velocityX:0} : phase);
 }
 const title = row => core(row).replace(/_/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2');
 const taken = new Set(), titles = new Map();   // a move's shadow version, linker and ender carry its special's name
 function add(move, row, strength, options) {
  const {input:command, air} = move;
  if (!playable(row)) return false;
  const input = [...command.motion, command.two ? command.limb + command.limb : buttons[command.limb][strength]];
  const key = [options.kind,air ? 'air' : '',input.join(' ')].join(':');
  if (taken.has(key)) return true;
  taken.add(key);
  const special = move.name.split('_').filter(part => !['SHDW','AIR'].includes(part.toUpperCase())).join('_');
  if (!titles.has(special)) titles.set(special,title(row));
  const label = [options.shadow && 'Shadow',air && 'Air',titles.get(special),options.label].filter(Boolean).join(' ');
  const opener = options.kind === 'free' && openers.has('free' + move.input.motion.join('') + move.input.limb);
  moves.push({category:options.category, ...(opener && !options.shadow && !air ? {opener:true} : {}), name:label + (!command.two && command.strengths.length > 1 ? ' (' + strengthNames[strength] + ')' : ''), input,
   ...(air ? {stance:'air',airborne:true} : {stance:options.stance || 'any'}), ...options.rules(air), phases:phasesOf(row,{air,strength,lunge:openers.has(options.kind + move.input.motion.join('') + move.input.limb)})});
  return true;
 }
 const entries = readCommandList(commandList,text), list = entries.filter(move => move.input), inGroup = group => list.filter(move => move.group === group);
 // Openers close the distance; an uppercut or a projectile does not
 const openers = new Set(inGroup('COMBO_OPENERS').filter(move => move.input.motion.length > 1 && move.input.motion !== MOTIONS.DP).map(move => 'free' + move.input.motion.join('') + move.input.limb));
 const strengthsOf = move => move.input.two ? ['med'] : move.input.strengths;
 const rowFor = (file, strength) => [file + '_' + {lt:'Lt',med:'Med',hvy:'Hvy'}[strength], file].map(find).find(playable);
 const special = air => air ? {cancelFrom:[6]} : {state:2,cancelFrom:[1]};
 let made, listed = null;
 if (whole) readWhole(); else readNamed();
 // Only what the names in the list say: moves with a plain motion, under the names of their rows.
 function readNamed() {
  for (const move of inGroup('COMMAND_ATTACKS')) if (move.row) for (const strength of strengthsOf(move))
   add(move,rowFor(move.row,strength),strength,{kind:'free',category:'Command Normals',stance:'stand',rules:() => ({cancelFrom:[1]})});
  for (const group of ['SPECIAL_MOVES','SHADOWS']) for (const move of inGroup(group)) if (move.row) for (const strength of strengthsOf(move)) {
   const file = move.air ? move.row.replace(/_Spc_/i,'_Jmp_Spc_').replace(/_Shdw_/i,'_Shdw_Air_') : move.row;
   add(move,rowFor(file,strength) || rowFor(file.replace(/_Shdw_/i,'_Shdw_End_'),strength),strength,{kind:'free',category:group === 'SHADOWS' ? 'Shadow Moves' : 'Special Moves',shadow:group === 'SHADOWS',rules:special});
  }
  autoDoubles();
  const chain = {free:false,onHit:true};
  const enderRows = shadow => rows.filter(row => playable(find(row.move)) && row.move.toLowerCase().startsWith(prefix) && (shadow ? /_Shdw_End_[a-z]+$/i : /_End1_[a-z]+$/i).test(row.move));
  for (const move of inGroup('COMBO_ENDERS')) {
   const row = closest(move.name.replace(/^SHDW_/i,''),enderRows(move.input.two),core);
   for (const strength of strengthsOf(move)) if (row) add(move,row,strength,{kind:'combo',category:'Enders',shadow:move.input.two,label:'Ender',rules:() => ({state:5,...chain,cancelFrom:[2,3,4]})});
  }
  for (const move of inGroup('COMBO_LINKERS')) if (move.row) for (const strength of strengthsOf(move))
   add(move,rowFor(move.row,strength),strength,{kind:'combo',category:'Linkers',shadow:move.input.two,label:'Linker',rules:() => ({state:3,...chain,cancelFrom:[2,4]})});
 }
 // the attack table's {damage, chip} for a row, or for something thrown
 function lineOf(name) { const key = [name.toLowerCase(),'(' + name.toLowerCase() + ')'].find(line => damage.has(line)); return key && {damage:damage.get(key), chip:chip?.get(key)}; }
 // what turns rows into phases (made once, when somebody asks: a fighter's own file may do without)
 function parts() {
  if (made) return made;
  const picker = clipPicker(clips,character), blows = borrower(rows,picker);
  return made = {picker, blows, build:phaseBuilder({rows, picker, energy, standIn:blows.standIn, line:damage ? lineOf : null, lines:damage ? [...damage.keys()] : [], who:rules.throwName || character})};
 }
 const builder = () => parts().build;
 // how many blows the damage table has for a row: its own line and "(X_Atk2)", "(X_Atk3)" ...
 // (how many lines a row has in the attack table: a further blow that is a row itself is not its own)
 const lines = row => { const own = row.move.toLowerCase(); return [own,...[2,3,4,5,6,7,8,9].map(n => own + '_atk' + n).filter(name => !find(name))].filter(key => damage?.has(key) || damage?.has('(' + key + ')')).length; };
 // Every entry of the list (listed.js), under the game's own names.
 function readWhole() {
  const {picker, blows, build} = parts();
  const motionOf = ({motion, buttons:[button]}) => motion.join('') + (/^(?:PP|KK|.{3,})$/.test(button) ? button : button.at(-1));   // (three buttons, or both of one strength, are not just any punch or kick)
  const kit = {pack:{}, line:damage ? lineOf : null, cpuList, energy, character, rows, find, picker, build, blows, moves, clipNamed, openers:new Set(entries.filter(entry => entry.group === 'COMBO_OPENERS').flatMap(entry => entry.read.ways.filter(way => way.steps.length === 1 && way.steps[0].buttons.length).map(way => motionOf(way.steps[0]))))};
  listed = listedMoves(entries,kit);
  autoDoubles();
  listed.chained();
  listed.giveWay();
  const {instinct, ...pack} = kit.pack;
  for (const [key,value] of Object.entries(pack)) if (value) profile[key] = value;
  if (instinct) rules = {...rules, instinct:{...instinct, ...rules.instinct}};
 }
 // Combos: normal or special, then auto-doubles and linkers in turn, then an ender.
 function autoDoubles() {
  for (const limb of ['P','K']) for (const [strength,first,second] of [['Lt','lt','med'],['Med','close_med','med'],['Hvy','close_hvy','hvy']]) {
   const pair = ['','_Atk2'].map(end => find(character + '_AutoDbl_' + limb + '_' + strength + end)), folder = 'combat/basic/standing/' + (limb === 'P' ? 'punch_' : 'kick_');
   const clipsFor = [first,second].map(file => clipNamed(folder + file + '_r_01'));
   if (!pair.every(row => row && attacks(row).size) || !clipsFor.every(Boolean)) continue;
   const button = buttons[limb][strength.toLowerCase()];
   moves.push({category:'Normal Openers and Auto Double', name:'Auto-Double ' + button, input:[button], stance:'any', state:4, free:false, cancelFrom:[2,3], onHit:true, clipGuess:true,
    phases:pair.map((row,index) => ({row:row.move,clip:clipsFor[index]}))});
  }
 }

 // ---- Dashes ----
 // Double tap forward or back. How far they go is in the game's scripts: 96 and 72 pixels are estimates.
 for (const [name,file,token,distance] of [['Dash','Dsh_Fwd','F',96],['Back Dash','Dsh_Bck','B',-72]]) {
  const row = find(character + '_' + file), clip = row && rowClip(row);
  if (!clip || whole && moves.some(move => move.dash && move.stance === 'stand' && move.input[0] === token && !move.mode && !move.needs && !move.after)) continue;
  const teleport = (row.events || []).some(event => /teleport/i.test(event.props['Effect Key'] || ''));
  const back = teleport && Math.max(...hitboxes(row).filter(box => box.kind === 'hurt').map(box => box.from));
  let phases = [{row:row.move, clip, frames:row.frames, trim:true, stride:distance, ...(distance > 0 ? {homing:true} : {})}];
  // gone from frame 11 until his body can be hit again
  if (back > 14 && back < row.frames) {
   const last = lengths.get(clip) - 1;
   phases = [{row:row.move, clip, frames:10, trim:true, velocityX:0},
    {synthetic:{shape:'vanish', color:energy || '#b03cff'}, frames:back-11, velocityX:Math.round(distance * 1.25 / (back-11) * 100) / 100, ...(distance > 0 ? {homing:true} : {})},
    {row:row.move, clip, clipFrames:[Math.max(0,last-3),last], frames:row.frames-back+1, rowFrom:back-1, trim:true, velocityX:0}];
  }
  moves.push({name:teleport ? name.replace('Dash','Teleport Dash') : name, category:'Command Normals', input:[token,token], stance:'stand', dash:true, movement:true, phases});
 }

 // ---- Reactions and voice ----
 const cues = rows.flatMap(row => (row.events || []).filter(event => event.class === 'PlaySoundProps').map(event => event.props['Cue Name'])).filter(Boolean);
 // (some fighters' cries are named the other way round, "<fighter>_VOX_Pain_Lt")
 const SHORT = {low:'lt|light|low', mid:'md|med|medium|mid', hard:'hv|hvy|heavy|hard'};
 const voice = cue => {
  const [pain,strength] = /Pain(Low|Mid|Hard)_VOX$/i.exec(cue) || [];
  return pain && (cues.find(own => own.toLowerCase().endsWith(pain.toLowerCase())) || cues.find(own => RegExp('VOX_Pain_(?:' + SHORT[strength.toLowerCase()] + ')$','i').test(own)));
 };
 profile.reactions = shared.reactions.map(({sounds,soundRow,...reaction}) => {
  const own = (sounds || []).map(voice).filter(Boolean);
  return {...reaction, clip:clipNamed(reaction.clip) || clipNamed(reaction.clip.replace(/_r_01$/,'_01')), ...(own.length ? {sounds:own} : {}), ...(soundRow && find(soundRow) ? {soundRow} : {})};
 }).filter(reaction => reaction.clip);
 if (find(shared.koSoundRow)) profile.koSoundRow = shared.koSoundRow;
 for (const key of ['meter','meterGainOnDamage','meterGainDefaults','meterGainTable']) profile[key] = shared[key];
 profile.modern = true;
 // after the fighter's own file, which may change the moves it reads
 if (listed) Object.defineProperty(profile,'general',{value:listed, enumerable:false});
 profile.shared = done => {
  modern(done, character, {rows, find, clipNamed, attacks, lengths, own:rules, holdOf:listed?.holdOf, lines, damage, build:builder});
  if (listed) report(done,listed.finish(done)); else if (adjust && text && commandList) beside(done);
  return done;
 };
 // His own file made the moves: the general path gives the list and what is not among them.
 function beside(done) {
  const other = generateProfile(character,rows,clips,{commandList, cpuList, text, damage, chip, name, energy, rootMotion, rules}), {list, kit, cond} = other.general, checked = handmade(list,done,{done:other.shared(other), cond},{...kit, rules});
  report(done,checked.entries);
  done.added = checked.added;
 }
 // What became of every entry of the list: played by its moves, covered by something every fighter has, or missing with the reason.
 function report(done, all) {
  done.entries = all.map(({entry, ...status}) => ({group:entry.group, name:entry.title, ...status}));
  done.missing = done.entries.filter(entry => entry.state === 'missing').map(({name, reason}) => ({name, reason}));
  // (a move that belongs to no entry brings its own)
  const listed_ = new Set(done.entries.flatMap(entry => entry.moves || []));
  done.estimates = [...done.entries.filter(entry => entry.estimate).map(({name, estimate}) => ({name, estimate})),...done.moves.filter(move => move.built?.estimates.length && !listed_.has(move.name)).map(({name, built}) => ({name, estimate:[...built.estimates]}))];
 }
 return profile;
}

module.exports = {generateProfile, readCommandList, likeness};
