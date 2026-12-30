'use strict';
// "About this fighter.txt" in the pack of a KI (2013) fighter: what became of that game's command list, and what is an estimate.
// aboutFighter({name, entries, estimates, dropped}) -> the text. entries: the fighter's profile.entries ({group, name, state
// 'playable' | 'covered' | 'missing', moves, by, reason, estimate}); dropped: moves the build had to leave out ({name, reason}).

const FILE = 'About this fighter.txt';
const list = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
const count = (number, one, many) => number + ' ' + (number === 1 ? one : many);
const row = (name, text) => '  ' + name + (text ? ': ' + text : '');

// An entry whose moves the build left out, all or some of them
function settled(entry, dropped) {
 const gone = list(entry.moves).filter(name => dropped.has(name));
 if (entry.state !== 'playable' || !gone.length) return entry;
 if (gone.length === entry.moves.length) return {...entry, state: 'missing', reason: dropped.get(gone[0])};
 return {...entry, short: gone};
}

// Entries with the same name and the same words (a Stage Ultra for every stage) are one line.
function rows(entries, words) {
 const seen = new Map();
 for (const entry of entries) { const text = row(entry.name, words(entry)); seen.set(text, (seen.get(text) || 0) + 1); }
 return [...seen].map(([text, times]) => times > 1 ? text + ' (' + times + ' entries)' : text);
}

// What holds for every fighter, whatever his moves are (a move whose way is not even in the clips is named on its own)
const ALWAYS = [row('In every move', 'how the way he goes is spread over its frames. How far it reaches is in the game\u2019s data where it is not named below, and a normal move that came short of that has a longer hit box here'),
 row('Whatever is thrown', 'how fast it flies, how long it stays, and how close together its hits come where there are several'),
 row('A move of several blows', 'how long an earlier blow keeps the opponent up. It sends him up as fast as the game does, and up to eight frames longer where he would land just before the next one'),
 row('Every ender', 'how its second to fourth level look: they show the clip of the first one'),
 row('Every hit', 'how long it holds the opponent where only the attack table has a number for it. Somebody knocked off his feet needs 51 frames to get up again then, as in the moves where the game does say it')];

// Estimates read better by what was estimated: one line for each, with the moves it is about
function guesses(entries, estimates) {
 const about = new Map();
 for (const {name, estimate} of [...entries, ...estimates]) for (const what of list(estimate)) about.set(what, [...new Set([...(about.get(what) || []), name])]);
 return [...about].sort((a, b) => b[1].length - a[1].length).map(([what, names]) => row(what[0].toUpperCase() + what.slice(1), names.join(', ')));
}

function aboutFighter({name, entries = [], estimates = [], dropped = []}) {
 const why = new Map(dropped.map(move => [move.name, move.reason])), all = entries.map(entry => settled(entry, why));
 const of = state => all.filter(entry => entry.state === state), playable = of('playable'), covered = of('covered'), missing = of('missing');
 const short = playable.filter(entry => entry.short), known = new Set(all.flatMap(entry => list(entry.moves))), extra = dropped.filter(move => !known.has(move.name));
 const lines = ['About ' + name, '', 'This fighter was made on this PC from an installed copy of Killer Instinct (2013).', 'KI Ultimate plays by its own rules, so some things differ from that game.', ''];
 const section = (title, body) => { if (body.length) lines.push(title, ...body, ''); };
 if (all.length) section('The 2013 command list has ' + count(all.length, 'entry', 'entries') + ':', [
  row('Playable', String(playable.length)), row('Covered by KI Ultimate\u2019s own rules', String(covered.length)), row('Missing', String(missing.length))]);
 else lines.push('The game\u2019s command list was not found, so only the normal moves were brought over.', '');
 section('Missing, and why', rows(missing, entry => entry.reason));
 section('Playable, but not complete', rows(short, entry => 'without ' + entry.short.join(', ')));
 section('Covered by KI Ultimate\u2019s own rules', rows(covered, entry => entry.by));
 section('Other moves that were left out', rows(extra, move => move.reason));
 const unsure = guesses(all.filter(entry => entry.state !== 'missing' && entry.estimate), estimates);
 section('Estimates', all.length || unsure.length ? ['The 2013 game keeps these only in its locked scripts. They were worked out from the rest of its data', 'and may differ from the original:', ...(all.length ? ALWAYS : []), ...unsure] : []);
 return lines.join('\r\n').trimEnd() + '\r\n';
}

module.exports = {aboutFighter, FILE};
