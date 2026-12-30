'use strict';
// The entries of a command list that are not an input: what Instinct does and the combat traits, told in sentences. One of them counts as
// covered when what it tells about was built (chains.js builds the ones that are a rule); what is left of it is named with it. The numbers
// behind the others are only in the game's scripts.
const {flat} = require('./moves');

module.exports = function traits(list, kit, tools, profile) {
 const {status, covered, cond, movesOf} = tools, {moves} = profile, by = name => moves.some(move => move.name === name), note = (entry, ...notes) => tools.guess(entry,notes);
 const built = entry => status.get(entry)?.state === 'playable', inGroup = group => list.filter(entry => entry.group === group), stocked = name => !!profile.stock?.[name];
 const linkers = moves.filter(move => move.state === 3), names = found => [...new Set(found.map(move => move.name))].slice(0,3).join(', ');
 const wordsOf = text => new Set(text.toLowerCase().split(/[^a-z]+/).filter(word => word.length > 3).map(word => word.replace(/s$/,'')));

 for (const entry of list) if (!status.has(entry) && entry.group === 'INSTINCT' && !entry.read.instinct && entry.read.ways.some(way => way.steps[0].buttons.includes('FPFK')) && by('Instinct Mode')) {
  covered(entry,'Instinct Mode');
  // what of the sentence is there: its own moves, things it hands out, longer stun, jumps out of moves
  const there = moves.some(move => move.mode?.includes('instinct')) || profile.instinct?.again || profile.instinct?.jumpCancel || /extra frames? of advantage/i.test(entry.about || '');
  if (!there) note(entry,'only its time and the lighter combo meter: what else it changes is in the scripts');
 }
 for (const entry of list) if (!status.has(entry) && !entry.read.ways.length && !entry.read.automatic) {
  const about = entry.about || '', all = entry.title + ' ' + about, words = wordsOf(entry.title);
  // ---- linkers ----
  if (/one[- ]button Linkers/i.test(about)) { const found = linkers.filter(move => move.input.length === 1); if (found.length) covered(entry,names(found)); continue; }
  if (/\b(?:long[- ]ranged?|from a distance|far away)\b/i.test(about) && /Linkers?|Doubles?/.test(about)) {
   const found = moves.filter(move => move.tracks && (move.state === 3 || move.state === 4));
   if (found.length) { covered(entry,names(found)); if (/teleport/i.test(about)) note(entry,'he stays where he is instead of going to the opponent'); }
   continue;
  }
  if (/Throw Linkers/i.test(entry.title)) { const found = linkers.filter(move => move.input.at(-1) === 'QPQK'); if (found.length) { covered(entry,names(found)); continue; } }
  if (/\bas an Opener or (?:as )?an? (?:\w+ )?Linker/i.test(about)) {
   const found = inGroup('COMBO_LINKERS').filter(other => built(other) && (flat(all).includes(flat(other.title)) || (cond.effects.get(other) || []).some(([own,does]) => does.spends && words.has(own.name.toLowerCase()))));
   if (found.length) covered(entry,names(found.flatMap(movesOf)));
   continue;
  }
  if (/new Ender type/i.test(about)) { const found = moves.filter(move => move.state === 5 && move.stagger); if (found.length) covered(entry,names(found)); continue; }
  if (/\bwill trigger\b/i.test(about)) { const found = moves.filter(move => / \(without /.test(move.name)); if (found.length) covered(entry,names(found)); continue; }
  if (/\barmou?r\b|impossible to|individual health|\bimproves\b|\bthrough an? \w+ to deal\b/i.test(about)) continue;
  if (/\btarget combos\b/i.test(about)) {
   const found = list.filter(other => built(other) && other.read.ways.some(way => way.steps.length > 1));
   if (found.length) { covered(entry,names(found.flatMap(movesOf))); if (/\bwhiffs?\b/i.test(about)) note(entry,'that it goes on after a miss is not there'); }
   continue;
  }
  // ---- helpers ----
  if (kit.helper && new RegExp('\\bsummon ' + kit.helper.kind,'i').test(about)) { covered(entry,'the orders to them'); note(entry,...kit.helper.own.notes); continue; }
  if (/\bassists?\b/i.test(all)) {
   const found = list.filter(other => built(other) && /drone|assist/i.test(other.read.needs || '')).flatMap(movesOf), shot = move => moves.find(one => one.name === move.name)?.phases.some(phase => phase.projectiles?.length);
   if (found.length && (!/ \w+ Assist$/i.test(entry.title) || /projectile/i.test(about) && found.some(shot))) { covered(entry,names(found)); note(entry,'every helper does the same thing, and none of them can be hit'); }
   continue;
  }
  // ---- modes ----
  const modes = [...cond.modes.values()].filter(mode => moves.some(move => move.setMode === mode.name)), named = modes.filter(mode => flat(entry.title).includes(flat(mode.name)));
  const kind = modes.length > 1 && /\w+$/.exec(modes[0].name)[0], every = kind && modes.every(mode => mode.name.endsWith(kind)) && new RegExp('\\b' + kind + '\\b').test(about) && /unique/i.test(about);
  if (named.length || every || modes.length > 1 && /\bswitch/i.test(all)) {
   covered(entry,names(moves.filter(move => move.setMode && (!named.length || named.some(mode => mode.name === move.setMode)))));
   if (/\bincreases?\b|\bspeed\b/i.test(about)) note(entry,'that he is faster or reaches further in it is not there');
   for (const [,word] of about.matchAll(/\b([A-Z]{4,}) Charges?/g)) if (![...cond.things.values()].some(own => stocked(own.name) && own.name.toLowerCase().includes(word.toLowerCase()))) note(entry,'its ' + word.toLowerCase() + ' charges are not there');
   if (/\brandomly\b/i.test(about)) note(entry,'when he switches by himself');
   continue;
  }
  // ---- things ----
  const thing = [...cond.things.values()].find(own => stocked(own.name) && (flat(entry.title).includes(flat(own.name)) || words.has(own.name.toLowerCase().split(' ').at(-1).replace(/s$/,'')) || new RegExp('\\bholds? \\d+ (?:\\w+ )?' + own.name + 's?\\b','i').test(about)));
  if (thing && moves.some(move => move.spends?.[thing.name] || move.needs?.[thing.name])) {
   if (/unblockable/i.test(about) && !moves.some(move => move.unblockable && move.spends?.[thing.name])) continue;
   covered(entry,'the ' + thing.name + ' counter');
   note(entry,...thing.notes,...(/\bspeed\b/i.test(about) ? ['it fills at one pace, whatever he does'] : []),...(/remain on the ground/i.test(about) ? ['they come back by themselves instead of being picked up'] : []));
  }
 }
 // what a helper would fetch comes back by itself
 for (const entry of list) if (!built(entry) && status.get(entry)?.state !== 'covered') {
  const found = [...cond.things.values()].find(own => stocked(own.name) && profile.stock[own.name].refill && new RegExp('\\bretrieves? (?:the )?' + own.name + 's?\\b','i').test(entry.about || ''));
  if (found && entry.read.ways.length) { status.delete(entry); covered(entry,'the ' + found.name + ' counter'); note(entry,'they come back by themselves instead of being fetched'); }
 }
};
