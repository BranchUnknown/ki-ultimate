'use strict';
// What has to be true for a move of KI (2013)'s command lists: the mode a fighter is in ("while holding X", "(X)", a page of the list for
// it) and the things they must have (a trap that lies there, charges, arrows). Who gives, needs or uses up a thing is in the regular
// wording of the descriptions: "Grants one X", "Requires 1 X", "in exchange for a X", "leaving behind an X". How many there can be and
// how fast they come back is ours where the game does not say it, and named as an estimate. Nothing in here knows a fighter.
const {similar} = require('./rows');
const NUMBER = {a:1,an:1,one:1,single:1,two:2,three:3,four:4,five:5}, count = word => NUMBER[String(word).toLowerCase()] || Number(word) || 1;
const flat = text => String(text || '').toLowerCase().replace(/[^a-z0-9]/g,'');
const title = text => text.toLowerCase().replace(/\b[a-z]/g,letter => letter.toUpperCase());
// "SKULLS" and "a Skull" are one thing
const stemOf = text => flat(text).replace(/s$/,'');
const MANY = 5, REFILL = 600;   // ours: how many of a thing where nothing is said, and frames until one comes back by itself

module.exports = function conditions(list, {character, rows}) {
 const moves = list.filter(entry => entry.group !== 'COMBAT_TRAIT');
 // ---- Modes ----
 const modes = new Map();
 for (const {read} of moves) if (read.mode && !modes.has(flat(read.mode))) modes.set(flat(read.mode),{name:title(read.mode), words:read.mode.split(/\s+/).map(flat).filter(word => word.length > 3 && word !== 'body')});
 // something he turns into ("... Mode") is one too, though the list says "during" it
 for (const {read} of moves) { const found = /^(.*\bmode)\b/i.exec(read.during || '')?.[1]; if (found && !modes.has(flat(found))) modes.set(flat(found),{name:found, words:[flat(found.replace(/mode/i,''))], entered:true}); }
 // a page of the list that is one mode's: every move on it
 function modeOf(entry) {
  const said = entry.read.mode ? modes.get(flat(entry.read.mode)) : [...modes.values()].find(mode => mode.entered && flat(entry.read.during).startsWith(flat(mode.name)));
  return said || (/_MOVES$/.test(entry.group) ? [...modes.values()].find(mode => !mode.entered && flat(entry.group.replace(/_MOVES$/,'')) === flat(mode.name)) : undefined);
 }
 // how the rows call a mode: a word of its name, or the word all rows of its entries carry
 for (const mode of modes.values()) {
  const own = moves.filter(entry => modeOf(entry) === mode && entry.row), words = new Map();
  for (const {row} of own) for (const word of new Set(row.split('_').slice(1).map(flat))) if (word.length > 4 && !/^(?:start|begin|crush.*|energy|quick)$/.test(word)) words.set(word,(words.get(word) || 0) + 1);
  const common = [...words].filter(([word,n]) => n > 1 && n >= own.length * .4 && !list.some(entry => modeOf(entry) !== mode && entry.row && entry.row.split('_').map(flat).includes(word))).map(([word]) => word);
  mode.suffixes = new Set([...mode.words,...common]);
 }

 // ---- Things ----
 const things = new Map();
 const thing = name => { const key = stemOf(name); if (key && !things.has(key)) things.set(key,{name:title(name).replace(/s$/i,''), key, max:0, start:0, notes:[]}); return things.get(key); };
 // "WALL BEHIND HIM" is a wall, "MAX REACTOR" a full reactor, "BOTH DAGGERS" two daggers
 function needed(text) {
  const all = /^max\b/i.test(text), both = /^both\b/i.test(text), name = text.replace(/^(?:max|both|an?|one|\d+)\s+/i,'').replace(/\s+behind\b.*$/i,'').replace(/^its\s+/i,'');
  return {thing:thing(name), n:both ? 2 : 1, all};
 }
 const USES = /\b([Uu]ses|[Rr]equires|[Ss]pends|[Cc]onsumes|[Ii]n exchange for) (one|an?|\d+) ([A-Z][\w-]*(?: [A-Z][a-z]+)?|[a-z]+)\b/;
 const NOT_THINGS = /^(?:equal|bar|chunk|pip|small|moment|shadow|instinct|special|variety|large|series|quick)/i;
 for (const entry of moves) {
  if (entry.read.needs) needed(entry.read.needs);
  const found = USES.exec(entry.about);
  if (found && !NOT_THINGS.test(found[3])) thing(found[3]);
 }
 // "can use one X to erect a Y": whatever gives a Y takes an X
 const trades = [];
 for (const {about} of list) { const found = /\b(?:can use|uses) one ([A-Z][a-z]+(?: [A-Z][a-z]+)?) to \w+ an? (\w+)/.exec(about || ''); if (found && [...things.keys()].some(key => key === stemOf(found[2]))) { const own = thing(found[1]); own.begins = true; trades.push([things.get(stemOf(found[2])),own]); } }
 // "BOTH DAGGERS": two of them, and he starts with them
 for (const {read} of moves) if (/^both\b/i.test(read.needs || '')) Object.assign(needed(read.needs).thing,{max:2, begins:true});
 // "Name: he ... every 8 seconds, his next special ..." is a thing as well: it comes back by itself, and the rows have moves for it
 const buff = list.filter(entry => entry.group === 'COMBAT_TRAIT').map(entry => [entry,/every (\d+) seconds?\b.*\bnext\b/i.exec(entry.about)]).find(([,found]) => found);
 const spare = new Map();
 for (const {move} of rows) { const word = /_([A-Z][a-z]+(?:On|Up))$/.exec(move)?.[1]; if (word) spare.set(word,(spare.get(word) || 0) + 1); }
 const buffWord = [...spare].sort((a,b) => b[1] - a[1])[0];
 if (buff && buffWord?.[1] > 2) Object.assign(thing(buff[0].title),{max:1, start:1, carried:true, refill:Number(buff[1][1]) * 60, variant:buffWord[0]});
 // what the traits say is carried in a number ("holds 18 rounds", "carries three grenades", "a limited number of arrows")
 for (const {about} of list) for (const [,number,name,after] of (about || '').matchAll(/\b(?:holds|carries|hold a|only hold a) (\d+|two|three|four|five|limited number of) (\w+s)\b([^.]*)/g)) {
  const own = thing(name), n = count(number);
  own.max = Math.max(own.max,/limited/.test(number) ? 10 : n); own.start = own.max; own.carried = true;
  if (/limited/.test(number)) own.notes.push('how many ' + name + ' there are');
  if (/over time|salvaged|regenerat/.test(after) || /limited/.test(number)) { own.refill = REFILL; own.notes.push('how fast ' + name + ' come back'); }
 }
 // how many, where a description says it next to the thing's name
 for (const own of things.values()) {
  const name = new RegExp('\\b(?:' + own.name.split(' ').join('|') + ')s?\\b','i');
  for (const {about} of list) if (name.test(about || '')) {
   const most = /\bup to (\d+|two|three|four|five)\b/i.exec(about) || /\btotal of (\d+)\b/i.exec(about), only = new RegExp('only one ' + own.name,'i').test(about);
   const pips = [...about.matchAll(/(\d+) pips/g)].map(([,n]) => Number(n));
   if (pips.length > 1) { own.max = Math.max(...pips); own.fixed = true; own.refill = 120; }
   if (!own.carried && !own.fixed && own.max !== 2) own.max = only ? 1 : Math.max(own.max,most ? count(most[1]) : 0);
   if (/regenerat\w* over time|always spins/i.test(about) && !own.refill) { own.refill = REFILL; own.notes.push('how fast it comes back'); }
  }
 }
 const mentions = (about, own) => { const words = own.name.split(' ').map(word => word + 's?').join(' '); return new RegExp('\\b' + words + '\\b','i').exec(about); };
 // what a description says it does to a thing: {gives, spends, needs}
 function effectOf(entry, own) {
  const NOT = /do(?:es)? not consume[^.]*/ig, about = (entry.about || '').replace(NOT,''), kept = about !== (entry.about || ''), out = {};
  const name = own.name.split(' ').map(word => word + 's?').join(' '), n = '(?:(one|an?|\\d+|single) )?(?:\\w+ )?';
  const uses = new RegExp('\\b(uses|requires|spends|consumes|in exchange for|can use|fires|stirs) ' + n + name + '\\b','i').exec(about), burst = new RegExp('holds \\d+ ' + name + '[^.]*?(\\w+)-shot bursts','i').exec(about);
  const short = own.name.includes(' ') ? own.name.split(' ')[0] + '(?: ' + own.name.split(' ')[1] + ')?s?(?=[.,;]| and\\b)' : name;
  const gives = !entry.read.needs && new RegExp('\\b(?:grants?|gains?|gaining|generates|picks up|retrieves?|leaves|leaving|leaves behind|leaving behind|spawns|stirs up|summons|stores|embeds|launches)\\b(?: \\w+){0,4}? ' + n + '(?:' + name + '|' + short + ')','i').exec(about);
  const each = Object.fromEntries([...about.matchAll(new RegExp('\\{(\\w+)\\} fires (\\d+) ' + name,'gi'))].map(([,button,n]) => [button,Number(n)])), many = new RegExp('up to (\\d+) ' + name + ' can be','i').exec(about);
  if (many) out.gives = Number(many[1]);
  else if (own.variant) return out;
  else if (Object.keys(each).length) out.spends = Math.min(...Object.values(each));
  else if (burst) out.spends = count(burst[1]);
  else if (own.carried && !kept && entry.read.ways.length && new RegExp('\\b(?:shoots|fires|tosses|throws) (?:\\w+ ){0,3}?' + name + '\\b','i').test(about)) out.spends = 1;
  else if (own.carried && new RegExp('\\b' + own.name + ' Shot\\b','i').test(entry.title)) out.spends = 1;
  else if (own.begins && new RegExp('\\bthrows (?:her|his|its) (?:\\w+ )?' + name + '\\b','i').test(about)) out.spends = 1;
  else if (uses && !/fires|stirs/i.test(uses[1])) out.spends = count(uses[2]);
  if (Object.keys(each).length) out.each = each;
  if (!out.spends && gives && !/destroy|will launch|automatically/i.test(about.slice(0,gives.index + gives[0].length).split('.').at(-1))) out.gives = /for each/i.test(about.slice(gives.index)) ? 1 : count(gives[1]);
  if (entry.read.needs && needed(entry.read.needs).thing === own && new RegExp('(?:destroy\\w*|grabs) (?:the|his|her) ' + own.name.split(' ').at(-1),'i').test(about)) out.spends = 1;
  return out;
 }
 const effects = new Map(moves.map(entry => [entry,[...things.values()].map(own => [own,effectOf(entry,own)]).filter(([,effect]) => Object.keys(effect).length)]));
 for (const [made,paid] of trades) for (const [,all] of effects) if (all.some(([own,effect]) => own === made && effect.gives) && !all.some(([own]) => own === paid)) all.push([paid,{spends:1}]);
 for (const own of things.values()) {
  own.givers = moves.filter(entry => (effects.get(entry) || []).some(([other,effect]) => other === own && effect.gives));
  own.known = own.givers.length > 0 || own.carried || !!own.refill;
  if (!own.max) { own.max = own.givers.some(entry => /\bleav|\bspawn|\bstir/i.test(entry.about)) ? 1 : MANY; own.notes.push('how many ' + own.name.toLowerCase() + 's there can be'); }
  if (own.begins) { own.start = own.max; own.notes.push('that he starts with ' + own.max); }
 }

 // "If she is not holding the Left blade, {QP} will trigger {QK}": then each of the two is a thing of its own.
 const swaps = [], apart = new Map();
 for (const {about} of list) for (const [,part,word,button,other] of (about || '').matchAll(/\bnot holding the (\w+) (\w+), \{(\w+)\} will trigger \{(\w+)\}/gi)) {
  const own = things.get(stemOf(word));
  if (!own) continue;
  const one = {...own, name:title(part + ' ' + word), key:stemOf(part + word), max:1, start:own.start ? 1 : 0, first:part, known:true};
  apart.set(own,[...(apart.get(own) || []),one]); swaps.push({needs:{[one.name]:1}, button, other, word:'the ' + word.toLowerCase()});
  const both = /\bnot holding both \w+, \{(\w+)\} will trigger \{(\w+)\}/i.exec(about);
  if (both && apart.get(own).length === 2) swaps.push({needs:Object.fromEntries(apart.get(own).map(({name}) => [name,1])), button:both[1], other:both[2], word:'both ' + word.toLowerCase() + 's'});
 }
 for (const parts of apart.values()) for (const one of parts) things.set(one.key,one);
 const split = (rules, entry) => {
  for (const [own,parts] of apart) for (const field of ['needs','spends','gives']) if (rules[field]?.[own.name]) {
   const {[own.name]:n, ...rest} = rules[field], said = parts.filter(({first}) => new RegExp('\\b' + first + '\\b','i').test(entry.title + ' ' + entry.about));
   rules[field] = {...rest, ...Object.fromEntries((n > 1 || !said.length ? parts : said).map(({name}) => [name,1]))};
  }
 };

 // -> {rules (fields of the move), key (tells apart moves with the same input), notes (what is a guess)}
 function of(entry) {
  const rules = {}, notes = [], {read} = entry, mode = modeOf(entry);
  if (mode) rules.mode = [mode.name]; else if (read.mode) notes.push('when he is in ' + read.mode);
  if (read.instinct) rules.mode = ['instinct'];
  if (read.needs) {
   const {thing:own, n, all} = needed(read.needs);
   if (!own.known) notes.push('that he has ' + read.needs.toLowerCase() + ': nothing here takes it away');
   else { rules.needs = {[own.name]:all ? own.max : Math.min(own.max,n)}; if (all) rules.spends = {[own.name]:own.max}; if (read.on) notes.push('that he stands on the ' + own.name.toLowerCase()); notes.push(...own.notes); }
  }
  for (const [own,effect] of effects.get(entry) || []) if (own.known) {
   if (effect.each) rules.spendsBy = {name:own.name, each:effect.each};
   if (effect.spends) rules.spends = {...rules.spends,[own.name]:Math.min(own.max,effect.spends)};
   if (effect.gives) rules.gives = {...rules.gives,[own.name]:Math.min(own.max,effect.gives)};
   notes.push(...own.notes);
  }
  if (rules.spends) for (const name of Object.keys(rules.spends)) if (rules.needs?.[name] <= rules.spends[name]) delete rules.needs[name];
  if (rules.needs && !Object.keys(rules.needs).length) delete rules.needs;
  split(rules,entry);
  return {rules, notes, key:rules.mode || rules.needs || rules.spends ? JSON.stringify([rules.mode,rules.needs,rules.spends]) : ''};
 }
 // what the pack has to know: the things some move of his gives or takes
 const stockOf = made => {
  const used = new Set(made.flatMap(move => ['needs','spends','gives'].flatMap(field => Object.keys(move[field] || {}))));
  const stock = Object.fromEntries([...things.values()].filter(own => used.has(own.name)).map(own => [own.name,{max:own.max, start:own.start, ...(own.refill ? {refill:own.refill} : {})}]));
  return Object.keys(stock).length ? stock : undefined;
 };
 return {of, swaps, modes, modeOf, things, stockOf, effects, needed};
};
Object.assign(module.exports,{count});
