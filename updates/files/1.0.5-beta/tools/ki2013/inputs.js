'use strict';
// Reads KI (2013)'s command lists: which moves a fighter has (<character>commandlist.xml) and, from the game's own text table,
// what to press for them. A text such as "<TT>BACK</TT><TT>UP</TT> + <TT>LOWKICK</TT> x2, while in air"
// becomes data; what it says in words around the buttons (a stance, another move, Instinct, something the fighter must have)
// becomes a named condition. Nothing in here knows a fighter. The words are read in English.
const TOKENS = {UP:'U', DOWN:'D', BACK:'B', FORWARD:'F', UPFORWARD:'UF', UPBACK:'UB', DOWNFORWARD:'DF', DOWNBACK:'DB',
 LOWPUNCH:'QP', MEDPUNCH:'MP', HIGHPUNCH:'FP', LOWKICK:'QK', MEDKICK:'MK', HIGHKICK:'FK', ANYPUNCH:'P', ANYKICK:'K', PLUS:'+'};
const DIRECTIONS = new Set(['U','UF','F','DF','D','DB','B','UB']);
const ANY = {P:['QP','MP','FP'], K:['QK','MK','FK']};
// buttons pressed together, sorted by name
const TOGETHER = {'FP+MP+QP':'PPP', 'FK+MK+QK':'KKK', 'QK+QP':'QPQK', 'MK+MP':'MPMK', 'FK+FP':'FPFK'};

// The words, in the order they are looked for. What matched is taken out of the text; {X} is a direction or a button.
const WORDS = [
 [/\(\s*automatic\s*\)/i, out => { out.automatic = true; }],
 [/\bvs\.? knocked down opponent/i, out => { out.downed = true; }],
 [/\(?\bwhile close to the opponent\)?/i, out => { out.close = true; }],
 [/\bwhile near (?:a )?wall,?/i, out => { out.wall = true; }],
 [/\brepeatedly\b/i, out => { out.repeat = true; }],
 [/\(?\b(?:while|during) instinct(?: is active)?\s*\)?,?/i, out => { out.instinct = true; }],
 [/\binstinct only\b,?/i, out => { out.instinct = true; }],
 [/\bany jump(?: x(\d))?\s*\([^)]*\)/i, (out, times) => { out.jumps = Number(times) || 1; }],
 [/\(?\bwhile in (?:the )?air\)?,?/i, out => { out.air = 'only'; }],
 [/\bduring a (?:normal )?jump\b/i, out => { out.air = 'only'; }],
 [/\bin air\b,?/i, out => { out.air = 'only'; }],
 [/\brequires?\s+([^(){}]+?)\s*(?=\)|$)/i, (out, thing) => { out.needs = thing; }],
 [/\bwhile on ([^(){}]+?)\s*(?=\)|$)/i, (out, thing) => { out.needs = thing; out.on = true; }],
 [/\bwhile holding ((?:\{\w+\}\s*)+)/i, (out, held) => { out.holding = together(held.match(/\w+/g)); }],
 [/\bwhile (?:holding|tethered to) ([^(){},]+?)\s*(?=[(),]|$)/i, (out, thing) => { out.mode = thing; }],
 [/-\s*while in ([^(){},]+?)\s*(?=[(),]|$)/i, (out, stance) => { out.mode = stance; }],
 [/\bwhile in (\w+),/i, (out, move) => { out.during = move; }],
 [/\bafter first or second hit of ([^(){},]+?)\s*(?=[(),]|$)/i, (out, move) => { out.during = move; out.hits = [1,2]; }],
 [/\bduring (?:the )?([^(){},]+?)\s*(?=[(),]|$)/i, (out, move) => { out.during = move; }],
 [/\bafter ([^(){},]+?)\s*(?=[(),]|$)/i, (out, move) => { out.during = move; out.after = true; }],
 [/\bfully charge ([^(){},]+?)\s*(?=[(),]|$)/i, (out, move) => { out.during = move; out.charged = true; }],
 [/\bhold \{(\w+)\} ([A-Z][^(){},]+?),/i, (out, held, move) => { out.holding = held; out.during = move; }],
 [/\bany combination of\b/i, out => { out.anyOrder = true; }],
 [/^\s*([A-Z][A-Za-z' ]+?),(?=.*\{)/, (out, thing) => { out.needs = thing; }]
];
const together = names => names.length > 1 ? TOGETHER[[...names].sort().join('+')] : names[0];

// One part of a sequence, "{D}{DF}{F} + {QP} / {MP}": its motions (more than one with "{B} / {DB}") and what to press.
function readStep(text) {
 const motions = [[]], presses = [];
 let other = false;   // "/" was just read: what follows is another choice
 for (const [,word,sign,count] of text.matchAll(/\{(\w+|\*)\}|(\/)|x(\d)/g)) {
  if (sign) { other = true; continue; }
  if (count) { if (presses.length) presses.at(-1).twice = true; continue; }
  if (word === '*' || DIRECTIONS.has(word)) {
   if (other && motions.at(-1).length) motions.push([...motions.at(-1).slice(0,-1),word]); else motions.at(-1).push(word);
  } else if (other || !presses.length) presses.push([word]); else presses.at(-1).push(word);
  other = false;
 }
 const buttons = presses.flatMap(press => ANY[press[0]] ? press.twice ? [press[0] + press[0]] : ANY[press[0]] : [together(press)]).filter(Boolean);
 return motions.map(motion => ({motion, buttons, ...(presses.some(([name]) => ANY[name]) ? {any:true} : {})}));
}
// One way to do a move: its parts in order. Directions tapped one after the other ("{F}, {F}") are one motion.
function readWay(text) {
 let ways = [[]];
 for (const part of text.split(',')) {
  const steps = readStep(part).filter(step => step.motion.length || step.buttons.length);
  if (steps.length) ways = ways.flatMap(way => steps.map(step => {
   const last = way.at(-1);
   return last && !last.buttons.length && !step.buttons.length ? [...way.slice(0,-1),{...last,motion:[...last.motion,...step.motion]}] : [...way,step];
  }));
 }
 return ways.filter(way => way.length).map(steps => ({steps}));
}

// -> {ways: [{steps: [{motion, buttons, any?}], hold?: 'must'|'may', air?: 'ok'}], and what the words say:
//  air: 'only'|'ok', mode, during (+ after, hits, charged), needs (+ on), holding, instinct, close, wall, downed, automatic, repeat,
//  jumps, anyOrder, words (what nobody understood)}
function readInput(text) {
 const out = {ways:[]};
 let rest = ' ' + String(text || '').replace(/<TT>\s*(\w+)\s*<\/TT>/gi,(match,name) => { const token = TOKENS[name.toUpperCase()] || name; return token === '+' ? ' + ' : '{' + token + '}'; })
  .replace(/<[^>]*>/g,'').replace(/\s+/g,' ') + ' ';
 for (const [pattern,use] of WORDS) rest = rest.replace(pattern,(match,...parts) => { use(out,...parts.filter(part => typeof part === 'string').map(part => part.trim())); return ' '; });
 rest = rest.replace(/(\{\w+\}) *hold *\1/i,'$1 hold').replace(/\bany direction\b/i,'{*}').replace(/\btap or hold\b|\(can be held\)|\(hold [^)]+\)/i,' {may} ').replace(/\bpress and hold\b|\(?\bhold\b\)?/gi,' {must} ')
  .replace(/\(([A-Za-z][\w' ]*)\)/,(match,mode) => { if (/^air ok$/i.test(mode)) return match; out.mode ||= mode; return ' '; });
 const parts = rest.split(/\bor\b/i);
 for (const [index,part] of parts.entries()) {
  const air = /\bair ok\b/i.test(part), hold = /\{must\}/.test(part) ? 'must' : /\{may\}/.test(part) ? 'may' : undefined;
  // said at the end it goes for every way, said after one of them only for that one
  if (air && index === parts.length - 1) out.air ||= 'ok';
  const ways = readWay(part.replace(/\bair ok\b/i,' ').replace(/\{(must|may)\}/g,' ')), first = out.ways[0];
  // "or hold (the same button)" is not another input: the first one can be held
  if (hold === 'must' && first?.steps.length === 1 && ways.every(({steps}) => steps.length === 1 && !steps[0].motion.length && steps[0].buttons.every(name => first.steps[0].buttons.includes(name)))) { first.hold = 'may'; continue; }
  // "B + LP, hold LP": the last part is the same button kept down
  if (hold) for (const way of ways) { way.hold = hold; const [one,two] = way.steps.slice(-2); if (two && !two.motion.length && one.buttons.join() === two.buttons.join() && !/\([^)]*\{must\}/.test(part)) way.steps.pop(); }
  if (air && index < parts.length - 1) for (const way of ways) way.air = 'ok';
  out.ways.push(...ways);
 }
 const words = rest.replace(/\{[^}]*\}/g,' ').replace(/\bair ok\b|\bor\b|x\d/gi,' ').replace(/[^A-Za-z' ]+/g,' ').replace(/\s+/g,' ').trim();
 if (words) out.words = words;
 return out;
}

// "BASE_COMMAND_QCF_ANY_P" -> {motion, limb:'P', strengths:['lt','med','hvy'], two:false}; null when it is scripted
const MOTIONS = {QCF:['D','DF','F'],QCB:['D','DB','B'],DP:['F','D','DF'],HCF:['B','DB','D','DF','F'],HCB:['F','DF','D','DB','B'],
 B_F:['B','F'],D_U:['D','U'],F:['F'],B:['B'],DF:['DF'],DB:['DB']};
const LETTERS = {L:'lt',M:'med',H:'hvy'};
function readCommand(command) {
 const m = /_COMMAND_(?:LNK_)?(QCF|QCB|DP|HCF|HCB|B_F|D_U|DF|DB|F|B)_(ANY_|[LMH]|2)?(2)?([PK])(?:_AO)?$/i.exec(command || '');
 if (!m) return null;
 const two = m[2] === '2' || !!m[3], letter = LETTERS[m[2]?.toUpperCase()];
 return {motion:MOTIONS[m[1].toUpperCase()], limb:m[4].toUpperCase(), two, strengths:letter ? [letter] : ['lt','med','hvy']};
}
const clean = text => String(text || '').replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim();
// a description, its buttons as "{QP}"
const described = text => clean(String(text || '').replace(/<TT>\s*(\w+)\s*<\/TT>/gi,(match,name) => '{' + (TOKENS[name.toUpperCase()] || name) + '}'));
// Every entry of the list: its group, its name in the file, the row it points at and its input: from the command's name (input)
// and, with the game's text table {key: text}, from its text (read) under the game's own name (title), with what the game says about it (about).
function readCommandList(xml, text) {
 const list = [];
 for (const [,group,body] of xml.replace(/<!--[\s\S]*?-->/g,'').matchAll(/<Group\s+name="(?:COMMON_COMMAND_GROUP_)?(\w+)"\s*>([\s\S]*?)<\/Group>/g))
  for (const [,attributes] of body.matchAll(/<move\s([^>]*)>/g)) {
   const get = key => attributes.match(new RegExp('\\b' + key + '="([^"]*)"'))?.[1], key = get('name') || '', command = get('command');
   list.push({group:group.replace(/^\w+?_COMMAND_GROUP_/i,''), key, name:key.replace(/^\w+?_MOVE_/i,''), command, row:get('seqName'),
    ...(text ? {title:clean(text[key]) || clean(key.replace(/^\w+?_MOVE_/i,'').replace(/_/g,' ').toLowerCase()), read:readInput(text[command]), told:text[command] !== undefined && !!clean(text[command]), about:described(text[get('desc')])} : {})});
  }
 // "AIR_X" is X's own motion done in the air. The name alone does not say that (an air buster starts on the ground): the row does, or, where
 // there is no text that tells the input, a move X beside it.
 for (const move of list) {
  const ground = move.name.replace(/(^|_)AIR_/,'$1'), own = ground !== move.name && list.find(other => other.name === ground && other.group === move.group);
  move.air = ground !== move.name && (/_(?:Jmp|Air)_/i.test(move.row || '') || !!own && !move.read);
  move.input = readCommand((move.air && own || move).command);
 }
 return list;
}

module.exports = {readInput, readCommand, readCommandList, MOTIONS, ANY};
