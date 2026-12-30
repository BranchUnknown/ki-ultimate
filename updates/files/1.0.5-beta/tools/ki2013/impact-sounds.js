'use strict';
// What a blow of Killer Instinct (2013) sounds like when it lands, from the game's own tables in the player's export:
//  gameinfo/scriptdata/a_<fighter>*.csv      column "ImpactEffectEntry": the kind of each attack ("Heavy", "Medium_Sword", ...)
//  gameinfo/impacteffects/attackereffects/<fighter>impacteffects.xml   for each kind the sounds of a hit, of a block and of a hit in Instinct
//  gameinfo/impacteffects/defendereffects/<body>impacteffects.xml      the same from the one who is hit: his guard is of skin, stone, metal ...
//  gameinfo/impacteffects/onhiteffects/<fighter>onhitimpacteffects.xml his own voice when he is hit
//  gameinfo/impacteffects/characterimpacteffectsmappings.xml           who has which body
// A pack gets them once, as cues on the names "impact:<kind>" and "guard:<strength>"; each attack only names its kind ("as").
const fs = require('node:fs'), path = require('node:path');
const {filesIn} = require('./tables');

// Sounds of the shared banks that a row of the timeline plays itself, and what becomes of them, as KI Ultimate has some of its own:
//  a blow's sound (hits, "...Imp")    heard; then the blow itself stays silent when it lands, or there would be two
//  a guard's sound                    not heard: who guards brings it, an arcade fighter from his own game
//  breaker flash, slow motion, launcher spin, juggle, blowout: heard. KI Ultimate has only the announcer's voice for a breaker, and
//  nothing for the others.
const SHARED = {blow: /^play_(global_hit|club_impact|spinal_imp|(\w+_)?(bodyimp|swordimp|axeimp|daggerimp|nunchuckimp|scythe_imp))(_|$)/i, guard: /^play_\w+_block_(lt|low|md|med|hv|hvy)$/i};
const strikesAlone = row => (row?.events || []).some(({props}) => SHARED.blow.test(String(props?.['Cue Name'] ?? '').trim()));

const STRENGTHS = ['light', 'medium', 'heavy', 'shadow'], HUMAN = 'humanbloodimpacteffects.xml';
const attributesOf = text => Object.fromEntries([...text.matchAll(/([\w:]+)\s*=\s*"([^"]*)"/g)].map(([, key, value]) => [key, value]));
const textOf = file => fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const cellsOf = line => [...line.matchAll(/(?:^|,)(?:"([^"]*)"|([^,]*))/g)].map(([, quoted, plain]) => (quoted ?? plain).trim());

// the folder "impacteffects" of an export, beside or below its script data
function folderOf(gameinfo) {
 const places = gameinfo ? [gameinfo, path.dirname(gameinfo)].flatMap(root => [path.join(root, 'impacteffects'), path.join(root, 'charactereffects', 'impacteffects')]) : [];
 return places.find(place => fs.existsSync(place));
}
// {<kind>: {hit, block, instinct: [events]}}
function readEffects(file) {
 const table = new Map();
 for (const [, head, body] of textOf(file).matchAll(/<ImpactEffect\b([^>]*)>([\s\S]*?)<\/ImpactEffect>/g)) {
  const sounds = part => { const [, text = ''] = new RegExp('<' + part + '\\b[^>]*>([\\s\\S]*?)</' + part + '>').exec(body) || []; return [...text.matchAll(/<SoundData\b([^>]*)>/g)].map(([, own]) => attributesOf(own).SoundFXID?.trim()).filter(Boolean); };
  const hit = sounds('Hit'), kind = attributesOf(head).Name?.trim().toLowerCase();
  // (some name one sound for both; it is not heard twice)
  if (kind) table.set(kind, {hit, block: sounds('Block'), instinct: sounds('InstinctMode').filter(event => !hit.includes(event))});
 }
 return table;
}
// The files of a fighter's blows and of his body, as the mapping has them, else by his name and with a human body.
function filesOf(folder, name) {
 const all = filesIn(folder, /\.xml$/i), named = (part, wanted) => all.find(file => path.basename(file).toLowerCase() === wanted?.toLowerCase() && path.basename(path.dirname(file)).toLowerCase() === part);
 const last = value => value?.split(/[\\/]/).at(-1), list = all.find(file => /^characterimpacteffectsmappings\.xml$/i.test(path.basename(file)));
 let own = name + 'impacteffects.xml', voice = name + 'onhitimpacteffects.xml', body;
 if (list) for (const [, head, inside] of textOf(list).matchAll(/<CharacterImpactEffectsMapping\b([^>]*)>([\s\S]*?)<\/CharacterImpactEffectsMapping>/g)) {
  const {Name, ImpactEffectsFile, OnHitEffectsFile} = attributesOf(head);
  if (Name?.toLowerCase() === name.toLowerCase()) { own = last(ImpactEffectsFile) || own; voice = last(OnHitEffectsFile) || voice; }
  for (const [, rival] of body ? [] : inside.matchAll(/<OpponentMapping\b([^>]*)>/g)) { const told = attributesOf(rival); if (told.OpponentName?.toLowerCase() === name.toLowerCase()) body = last(told.ImpactEffectsFile); }
 }
 return {attacker: named('attackereffects', own), voice: named('onhiteffects', voice), body: named('defendereffects', body) || named('defendereffects', HUMAN)};
}
// {<row in lower case>: <kind>}
function readKinds(gameinfo, name) {
 const kinds = new Map();
 for (const file of filesIn(gameinfo, new RegExp('^a_' + name + '(_\\w+)?\\.csv$', 'i'))) {
  const [head, ...lines] = fs.readFileSync(file, 'latin1').split(/\r?\n/), column = cellsOf(head).indexOf('ImpactEffectEntry');
  if (column > 0) for (const cells of lines.map(cellsOf)) if (cells[0] && cells[column]) kinds.set(cells[0].toLowerCase(), cells[column].toLowerCase());
 }
 return kinds;
}
// {kinds, blows: {<kind>: {hit, block, instinct}}, body: the same of the one who is hit, voice: and of his voice}, or null when the export has no such tables
function readImpacts(gameinfo, name) {
 const folder = folderOf(gameinfo), {attacker, body, voice} = folder ? filesOf(folder, name) : {}, kinds = attacker ? readKinds(gameinfo, name) : new Map();
 return kinds.size ? {kinds, blows: readEffects(attacker), body: body ? readEffects(body) : new Map(), voice: voice ? readEffects(voice) : new Map()} : null;
}
// Every sound event a fighter's impacts can play: whose banks an export needs.
function impactEvents(gameinfo, name) {
 const {kinds, blows, body, voice} = readImpacts(gameinfo, name) || {};
 if (!kinds) return [];
 const all = [...[...new Set([...kinds.values(), ...STRENGTHS])].map(kind => blows.get(kind)), ...STRENGTHS.flatMap(kind => [body.get(kind), voice.get(kind)])].filter(Boolean);
 return [...new Set(all.flatMap(({hit, block, instinct}) => [...hit, ...block, ...instinct]))];
}
// The kind of a blow: of the first of its lines that has one (a line may only be there for each of his forms, "<line>_<form>"),
// else what the end of a line's name says, else a medium one.
const ENDS = {lt: 'light', light: 'light', md: 'medium', med: 'medium', medium: 'medium', hv: 'heavy', hvy: 'heavy', heavy: 'heavy', shdw: 'shadow', shadow: 'shadow'};
function kindOf({kinds, blows}, lines) {
 const known = kind => kind && [kind, kind.split('_')[0]].find(one => blows.has(one));   // (a "Heavy_Sword" of someone without one is a "Heavy")
 const formed = line => kinds.get([...kinds.keys()].find(key => key.startsWith(line + '_') && !/_atk\d+$/.test(key)));
 for (const told of [line => kinds.get(line), formed, line => ENDS[/_(lt|light|med|medium|md|hvy|hv|heavy|shdw|shadow)\d*(?:_|\)|$)/.exec(line)?.[1]]]) for (const line of lines) { const kind = known(told(line)); if (kind) return kind; }
 return known('medium');
}

// His voice in a reaction, which the game's clips name by the strength of the blow (r1 to r4)
function painOf({voice}, clip) {
 const strength = /crumple/.test(clip) ? 'heavy' : {1: 'light', 2: 'medium', 3: 'heavy', 4: 'heavy'}[/\/r([1-4])_/.exec(clip)?.[1]];
 return voice.get(strength)?.hit || [];
}

module.exports = {painOf, SHARED, STRENGTHS, strikesAlone, readImpacts, impactEvents, kindOf};
