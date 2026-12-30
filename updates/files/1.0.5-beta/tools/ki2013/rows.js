'use strict';
// What the rows of a KI (2013) timeline say: when a row hits, grabs or throws something, which clip of the model it plays and
// which rows are the parts of one move. The names follow the game's own habits (X_Begin, X_Lt, X_Lt_Atk2, X_Lnd ...).
// Nothing in here knows a fighter.

// ---- Windows ----
// A box counts from the frame after its trigger to its end frame (see hitboxes in import-ki2013-standalone.js).
const relative = p => !!(p['Relative To Opponent'] || p['Add Hitbox to Opponent']);
const strikes = p => /^(?:Attack|Timeline Projectile) Active/.test(p.Flags || '');
const WINDOWS = {
 hit: p => strikes(p) && !relative(p) && !/opponent/i.test(p.Name || '') && !!p['Bone Attachment 1'],
 follows: p => strikes(p) && !!p['Relative To Opponent'],                  // stands on the opponent wherever he is
 grab: p => /Ground Throw Active/.test(p.Flags || ''),
 airGrab: p => /Air Throw Active/.test(p.Flags || '')
};
// The frames of a row on which it hits (or grabs), in order.
function framesOf(row, kind) {
 const frames = new Set();
 for (const {class: type, props: p} of row?.events || []) {
  if (type !== 'HitboxProps' || !WINDOWS[kind](p)) continue;
  const trigger = p['Trigger Frame'] > 0 ? p['Trigger Frame'] : 0, end = p['End Frame'] > 0 ? p['End Frame'] : Infinity;
  for (let t = trigger ? trigger + (trigger < end) : 1; t <= Math.min(end,row.frames); t++) frames.add(t);
 }
 return [...frames].sort((a,b) => a - b);
}
// A few rows end on the very frame their box comes out: how long such a row has to be to strike (0 for all others).
function lateOf(row) {
 const from = (row?.events || []).filter(({class:type, props:p}) => type === 'HitboxProps' && WINDOWS.hit(p) && p['Trigger Frame'] >= row.frames && p['Trigger Frame'] < row.frames + 3).map(({props:p}) => p['Trigger Frame'] + 1);
 return from.length && !framesOf(row,'hit').length ? Math.min(...from) : 0;
}
// [3,4,5,9] -> [[3,5],[9,9]]
function rangesOf(frames) {
 const ranges = [];
 for (const t of frames) if (ranges.length && t === ranges.at(-1)[1] + 1) ranges.at(-1)[1] = t; else ranges.push([t,t]);
 return ranges;
}
const shotsOf = row => (row?.events || []).filter(event => event.class === 'ProjectileProps' && event.props['Projectile Name']);
// The frame data: damage of each hit, the frame of the first one, what is left after it. The game's own numbers; null where it has none.
function toldOf(row) {
 const data = row?.frame_data || {}, number = key => { const n = parseInt(String(data[key] ?? '').split(',')[0],10); return Number.isFinite(n) && n > 0 ? n : null; };
 const impact = String(data['Impact Frame'] ?? '').split(',').map(Number).filter(Number.isFinite);
 return {damages:String(data.Damage ?? '').split(',').map(Number).filter(value => value > 0), impact:impact.length ? impact.reduce((sum,value) => sum + value,0) || null : null,
  rest:number('Recovery after Impact Frame'), stun:number('Hit Reaction Frames')};
}
// (a row that would be over before what it throws comes out lasts as long as the frame data tells)
function lasting(row) {
 const late = Math.max(0,...shotsOf(row).map(({props}) => props['Trigger Frame'] || 0)), {impact, rest} = toldOf(row);
 return row.frames > 0 && late > row.frames && impact && rest ? {...row, frames:Math.max(late,impact + rest)} : row;
}

// The sounds of blows in a row, those close together as one: the frame of each, or that of a shake of the picture among them.
const APART = 12, LANDS = /Imp|Hit|Stab|Break|Stomp|Slam|Kick|Punch|Pnch|Smash|Bite|Sweep/, MISSES = /Whoosh|Swing|VOX|Foley|_FS_|Footstep/i;
function heardIn(row) {
 const at = (type, wanted = () => true) => (row.events || []).filter(event => event.class === type && wanted(event.props['Cue Name'] || '')).map(event => event.props['Trigger Frame'] || 1).filter(tick => tick > 3 && tick < row.frames - 6).sort((a,b) => a - b);
 const shakes = at('CameraShake'), groups = [];
 for (const tick of at('PlaySoundProps',cue => LANDS.test(cue) && !MISSES.test(cue))) if (groups.length && tick - groups.at(-1).at(-1) < APART) groups.at(-1).push(tick); else groups.push([tick]);
 return {blows:groups.map(group => shakes.find(tick => tick >= group[0] && tick <= group.at(-1)) ?? group[0]), shakes};
}

// ---- Names ----
const STRENGTHS = {lt:'lt',light:'lt',lp:'lt',lk:'lt',med:'med',medium:'med',mp:'med',mk:'med',hvy:'hvy',heavy:'hvy',hp:'hvy',hk:'hvy'};
// words that say which part of a move something is, written the same way for rows and clips
const PARTS = {begin:'start',start:'start',strt:'start',approach:'start',tell:'start',attempt:'attempt',atk:'atk',attack:'atk',atck:'atk',hit:'atk',lnd:'lnd',land:'lnd',landing:'lnd',end:'end',recovery:'end',
 hold:'hold',charge:'hold',loop:'loop',release:'release',fwd:'fwd',forward:'fwd',f:'fwd',bck:'bck',back:'bck',b:'bck',up:'up',down:'down',air:'air',inair:'air',fail:'fail',whiff:'fail',success:'success',punch:'punch',kick:'kick',
 low:'low',high:'high',chain:'chain',recapture:'recapture',close:'close',cl:'close'};
const NOISE = new Set(['r','l','ga','gr','placeholder','shadow','shdw','ender','linker','boss','spc','lnk','cmd','jmp']);
const wordsOf = name => name.replace(/([a-z])([A-Z])/g,'$1_$2').toLowerCase().replace(/throw_?([fb])(?![a-z])/,'throw$1').split(/[^a-z0-9]+/).filter(Boolean);
// "Shdw_Lnk_WindKick_Begin" -> what is left of the name ("windkick"), its strength and its part words
function readName(name) {
 const out = {core:'', parts:new Set(), strength:null, count:1};
 for (const word of wordsOf(name)) {
  const [,letters,digits] = /^([a-z]*)(\d*)$/.exec(word) || [,word,''];
  if (STRENGTHS[letters]) out.strength = STRENGTHS[letters];
  else if (PARTS[letters]) { out.parts.add(PARTS[letters]); if (letters === 'atk' && digits) out.count = Number(digits); }
  else if (letters && !NOISE.has(letters) && !/^end\d$/.test(word)) out.core += letters;
 }
 out.core = out.core.replace(/shadow|shdw/g,'') || [...out.parts].join('');
 return out;
}
// How much two names share, 0 to 1: letters in the same order, in runs of three or more.
function shared(a, b) {
 let best = 0, at = [0,0];
 for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) {
  let n = 0;
  while (i + n < a.length && j + n < b.length && a[i+n] === b[j+n]) n++;
  if (n > best) { best = n; at = [i,j]; }
 }
 return best < 3 ? 0 : best + shared(a.slice(0,at[0]),b.slice(0,at[1])) + shared(a.slice(at[0]+best),b.slice(at[1]+best));
}
const similar = (a, b) => !a || !b ? 0 : a === b ? 1 : 2 * shared(a,b) / (a.length + b.length);

// ---- Clips ----
// The export does not say which clip a row plays. Its reader pairs them where name and length agree; for the rest the best
// clip is guessed here by name, folder, strength and length. On the rows it did pair, told no length, nine in ten guesses
// are the same move's clip and three in four the very same one.
const FAMILY = /^(?:(?:Spc|Shdw|Lnk|End\d?|Cmd|GA|Jmp|Air)_)+/i;
const NORMAL = /^(Stnd|Crch|Jmp|Air)_(Cl_)?(P|K)_(Lt|Med|Hvy)(\d?)(?:_(\w+))?$/i;
const FOLDERS = {stnd:'standing',crch:'crouching',jmp:'jumping',air:'jumping'};
function clipPicker(clips, character) {
 const prefix = character.toLowerCase() + '_', suffix = row => row.move.toLowerCase().startsWith(prefix) ? row.move.slice(prefix.length) : row.move;
 const info = clips.map(({name,duration}) => {
  const folder = name.replace(/[^/]*$/,'').toLowerCase(), base = name.slice(folder.length).toLowerCase(), number = Number(/_(\d+)(?:_ga|_s\d+)?$/.exec(base)?.[1] || 1);
  return {name, folder, base, number, frames:Math.round((duration || 0) * 60), ...readName(base.replace(/(?:_[rl])?_\d+(?:_ga|_s\d+)?$/,'')), attacker:/_ga$/.test(base), victim:/_gr$/.test(base)};
 });
 const byName = new Map(info.map(clip => [clip.name.toLowerCase(),clip]));
 const moves = info.filter(clip => !clip.victim && clip.frames > 1 && !/^(?:cinematic|reactions|behavior|vfx|minions|drones|shrimp)\b/.test(clip.folder) && !/instinctmode|_react\b/.test(clip.base) && !/^combat\/basic\//.test(clip.folder));
 const fits = (clip, row) => Math.abs(clip.frames - row.frames) <= 1;
 function normal(row, [,stance,close,limb,strength,copy,rest]) {
  const wanted = readName(rest || ''), base = (limb.toLowerCase() === 'p' ? 'punch' : 'kick'), count = Math.max(wanted.count, Number(copy) || 1, /chain|target|link/i.test(rest || '') ? 2 : 1);
  let best = null;
  for (const clip of info) {
   if (!clip.folder.includes('combat/basic/' + FOLDERS[stance.toLowerCase()]) || !clip.base.replace('placeholder_','').startsWith(base) || clip.strength !== strength.toLowerCase()) continue;
   let score = .7 + (fits(clip,row) ? .35 : 0) + (clip.number === count ? .15 : clip.number > 1 ? -.1 : 0) + (clip.parts.has('close') === !!close ? .1 : -.1);
   for (const part of clip.parts) if (!['punch','kick','close'].includes(part)) score += wanted.parts.has(part) ? .1 : -.2;
   if (/placeholder/.test(clip.base)) score -= .02;
   if (!best || score > best.score) best = {clip:clip.name, score};
  }
  return best;
 }
 // Clips of one move that differ in nothing but the way he flies, and a row that does not name one: the clip exactly as long as the row, else the way
 // the box he strikes with stands from him (every row that does name its way has it there), else the nearest in length.
 const WAYS = ['fwd','bck','up','down'], waysOf = clip => WAYS.filter(way => clip.parts.has(way)), otherwise = clip => [clip.core,clip.strength,clip.attacker,...[...clip.parts].filter(part => !WAYS.includes(part)).sort()].join();
 function headed(row, name) {
  const found = byName.get(name.toLowerCase()), twins = waysOf(found).length ? moves.filter(clip => waysOf(clip).length && otherwise(clip) === otherwise(found)) : [], exact = twins.filter(clip => clip.frames === row.frames);
  const box = (row.events || []).filter(({class: type, props}) => type === 'HitboxProps' && WINDOWS.hit(props) && props['Bone Attachment 1'] === 'S_XForm').map(({props}) => props).sort((a,b) => (a['Trigger Frame'] || 0) - (b['Trigger Frame'] || 0))[0];
  if (new Set(twins.map(clip => waysOf(clip).join())).size < 2 || !box && !exact.length && !twins.some(clip => clip.parts.has('fwd'))) return name;
  const x = box?.['Bone 1 Offset X'] || 0, y = box?.['Bone 1 Offset Y'] || 0, to = [x > .1 ? 'fwd' : x < -.1 ? 'bck' : '',y >= 1.25 || Math.abs(x) <= .1 && y >= .8 ? 'up' : y < .8 ? 'down' : ''].filter(Boolean);
  const off = clip => box ? WAYS.filter(way => clip.parts.has(way) !== to.includes(way)).length : 0, far = clip => Math.abs(clip.frames - row.frames);
  return (exact.length ? exact : twins).sort((a,b) => off(a) - off(b) || fits(b,row) - fits(a,row) || a.number - b.number || far(a) - far(b) || b.parts.has('fwd') - a.parts.has('fwd') || waysOf(a).length - waysOf(b).length)[0].name;
 }
 function special(row, name) {
  const kind = (FAMILY.exec(name)?.[0] || '').toLowerCase(), wanted = readName(name.slice(kind.length)), grabbing = /ga_/.test(kind), shadow = /shdw/.test(kind);
  if (/(?:^|_)(?:air|jmp|inair)_/i.test(name)) wanted.parts.add('air');
  let best = null, next = 0;
  for (const clip of moves) {
   if (clip.attacker && !grabbing || /^throw/.test(wanted.core) && /^throw/.test(clip.core) && wanted.core[5] !== clip.core[5]) continue;
   let score = similar(wanted.core,clip.core);
   if (score < .45) continue;
   if (grabbing && !clip.attacker) score -= .15;
   if (/shadow|shdw/.test(clip.name.toLowerCase())) score += shadow ? .12 : -.15;
   if (/ender/.test(clip.name)) score += /end/.test(kind) ? .1 : -.15;
   if (/linker/.test(clip.name)) score += /lnk/.test(kind) ? .1 : -.15;
   if (/^(?:navigation|temp)\b/.test(clip.folder)) score -= .2;
   if (clip.strength) score += clip.strength === wanted.strength ? .15 : wanted.strength ? -.12 : -.05;
   // (a clip of the air or of a landing hangs over other ground than the row's: the root of such a clip leads him below the floor)
   for (const part of clip.parts) score += wanted.parts.has(part) ? .1 : part === 'air' || part === 'lnd' ? -.15 : -.07;
   if (/placeholder/.test(clip.base)) score -= .02;
   if (clip.number > 1) score -= .03;
   score += fits(clip,row) ? .35 : clip.frames >= row.frames * .7 && clip.frames <= row.frames * 1.6 ? .05 : 0;
   if (!best || score > best.score) { next = best && best.core !== clip.core ? best.score : next; best = {clip:clip.name, score, core:clip.core}; } else if (clip.core !== best.core) next = Math.max(next,score);
  }
  if (best && !waysOf(wanted).length) best.clip = headed(row,best.clip);
  return best && {...best, next};
 }
 // {clip, weak?}: weak = only a guess by a loose name. The reader's own pairing counts as a hint, and settles it where the length agrees.
 const known = new Map();
 function pick(row) {
  if (!row) return null;
  if (known.has(row)) return known.get(row);
  const given = byName.get(String(row.animation?.path || '').toLowerCase()), sure = given && row.animation.match === 'name+length' && fits(given,row) && !given.victim;
  const name = suffix(row), basic = NORMAL.exec(name), guess = Number.isInteger(row.frames) ? basic ? normal(row,basic) : special(row,name) : null;
  let out = null;
  // (what goes by the name is far too short for the row, and the reader's own pairing is not)
  const long = given && !given.victim && guess && byName.get(guess.clip.toLowerCase()).frames < row.frames * .3 && given.frames > row.frames * .5;
  if (sure && !(guess && guess.score >= 1.2 && fits(byName.get(guess.clip.toLowerCase()),row)) || long) out = {clip:given.name};
  else if (guess) out = {clip:guess.clip, ...(guess.score < .8 || guess.next > guess.score - .03 ? {weak:true} : {})};
  else if (given && !given.victim) out = {clip:given.name, weak:true};
  known.set(row,out);
  return out;
 }
 // (steep: a clip whose name says that he goes straight up or down, not ahead)
 const steep = name => { const clip = byName.get(String(name).toLowerCase()), ways = clip ? waysOf(clip) : []; return ways.length > 0 && !ways.includes('fwd') && !ways.includes('bck'); };
 return {pick, suffix, steep, framesOfClip:name => byName.get(String(name).toLowerCase())?.frames};
}

// ---- Families ----
// The rows that make up one move share its name: "X_Begin_Lt", "X_Lt", "X_Lt_Atk2", "X_Lnd". Each gets a part: before, main, grab
// (a try to take hold), more (a further hit, n), land, end, hold, release (level n), chain (the same button again, n) or other.
const ROLES = [[/^(?:Begin|Start|Strt|Approach)\d*$/i,'before'],[/^Part(\d+)$/i,'more'],[/^(?:Attempt|Grab)$/i,'grab'],[/^(?:Atk|Attack|Hit|Success|Swing)$/i,'atk'],[/^(?:Atk|Atck|Hit)(\d+)$/i,'more'],[/^LastHit$/i,'more'],
 [/^(?:Lnd|Land|Landing)$/i,'land'],[/^(?:End|Recovery|Falling|Fall)$/i,'end'],[/^Hold$/i,'hold'],[/^Release$/i,'release'],[/^(?:Lvl|Level|Lv)(\d*)$/i,'level'],[/^Unblockable$/i,'level'],[/^Chain$/i,'chain']];
// what a row does besides, which the importer has no use for: the boss versions, what the other side sees, tries that failed
const UNUSED = /^(?:BOSS|Old|New|Jitter|Tall|Blocked|Whiff|Recoil|Cancel|Fail|React|Miss|Unused|Test|Cine)\w*$/i;
function readPart(rest) {
 const out = {part:'main', n:0, strength:null, variant:''};
 for (const word of rest.split('_').filter(Boolean)) {
  const strength = /^(?:Lt|Med|Hvy|Light|Medium|Heavy)$/i.test(word) && STRENGTHS[word.toLowerCase()];
  if (strength) { out.strength = strength; continue; }
  if (/^\d+$/.test(word)) { out.n = Number(word); continue; }
  if (UNUSED.test(word)) return null;
  const found = ROLES.find(([pattern]) => pattern.test(word));
  if (!found) { out.variant += (out.variant ? '_' : '') + word; continue; }
  const n = Number(found[0].exec(word)[1]) || 0;
  if (found[1] === 'level') { out.n = n || out.n; if (/^Unblockable$/i.test(word)) out.n = 9; continue; }
  // "Chain_Atk2" is the second further press, "Atk_Lnd" the landing after the hit, "Lt_Atk" the hit itself
  if (out.part === 'chain') { out.n = n; continue; }
  // ("Begin_Part2" is still the start)
  if (out.part !== 'main' && (found[1] === 'atk' || /^Part/i.test(word))) continue;
  out.part = found[1]; out.n = n || (/^LastHit$/i.test(word) ? 9 : out.n);
 }
 return out;
}
function familyOf(rows, stem) {
 const start = stem.toLowerCase(), family = [];
 for (const row of rows) {
  const name = row.move.toLowerCase();
  if (!(row.frames > 0) || !(name === start || name.startsWith(start + '_'))) continue;
  const part = readPart(row.move.slice(stem.length));
  if (part) family.push({row, ...part});
 }
 return family;
}

// What strikes in it comes out at a place of its own and none of it is his body (the boxes are the timeline's projectiles).
const sentOut = row => { const boxes = (row?.events || []).filter(({class: type, props: p}) => type === 'HitboxProps' && WINDOWS.hit(p)); return boxes.length > 0 && boxes.every(({props}) => /^Timeline Projectile/.test(props.Flags)); };
module.exports = {framesOf, heardIn, lateOf, sentOut, lasting, rangesOf, shotsOf, toldOf, readName, similar, wordsOf, clipPicker, familyOf, NORMAL, STRENGTHS};
