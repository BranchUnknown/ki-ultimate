'use strict';
// Which thing a row throws. Some rows name it ("Hail_Light"), some only what is seen of it, and for many the game's scripts make it. The game's
// own numbers tell: a thing has a row of its own, "(Carbine)", and that row has the frame data of the one it comes out of.
// Nothing in here knows a fighter.
const {toldOf, readName, similar} = require('./rows');

const flat = name => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const FULL = {stnd: 'standing', crch: 'crouching', jmp: 'jumping', cl: 'close', lt: 'light', med: 'medium', hvy: 'heavy'};
const wholeName = row => flat(row.move.split('_').slice(1).map(word => FULL[word.toLowerCase()] || word).join(''));
// what kind of move a name belongs to: its shadow version, a linker, an ender, the one of Instinct
const kindOf = name => [/shdw|shadow/i, /(?:^|_)lnk|link/i, /(?:^|_)end\d*(?:_|$)|ender/i, /instinct/i].map(kind => kind.test(name) ? 1 : 0).join('');
// the damages the frame data lists, each once, and how long whoever is hit reacts
const numbersOf = row => { const {damages, stun} = toldOf(row); return damages.length ? [...new Set(damages)] + '|' + stun : ''; };

// things: a Map of the rows in brackets, name -> row. line(name): the attack table's {damage, chip} for a row or a thing (undefined: it has none),
// or null in place of the function where the export has no tables.
module.exports = function thingFinder(things, line) {
 const hurts = name => !line || line(name)?.damage > 0;
 // whether a line can be what the frame data tells: what the hit takes, or what a guard takes
 const agrees = (name, told) => { const own = told > 0 && line?.(name); return !!own && (own.damage === told || own.chip === told); };

 // -> the name of the thing, or undefined. named: what the row itself says it throws
 function thingOf(row, named = '') {
  const key = numbersOf(row), told = toldOf(row), list = String(told.damages), own = named.trim().toLowerCase();
  const same = !key ? [] : [...things].filter(([, thing]) => numbersOf(thing) === key && (told.stun || String(toldOf(thing).damages) === list)).map(([name]) => name);
  // ("Hail_1to4" beside "Hail": one of its hits, with a line of its own)
  if (own && (!same.length || hurts(own) && same.some(name => own.startsWith(name)))) return named.trim();
  const kind = kindOf(row.move), {strength} = readName(row.move), full = wholeName(row), sum = line?.(row.move)?.damage || 0;
  const score = name => {
   const of = readName(name).strength, apart = Math.abs((line?.(name)?.damage || 0) * told.damages.length - sum);
   return (same.includes(name) ? 3 : 0) + (name === own ? 2 : 0) + (kindOf(name) === kind ? 2 : 0) + (of ? of === strength ? 1 : -1 : 0) - (hurts(name) ? 0 : 5)
    + (String(toldOf(things.get(name)).damages) === list ? .5 : 0) + similar(flat(name), full) / 2 + (own ? similar(flat(name), flat(own)) : 0) - Math.min(.2, apart / 100);
  };
  return [...new Set([...(own ? [own] : []), ...same])].map(name => [score(name), name]).sort((a, b) => b[0] - a[0])[0]?.[1];
 }
 return {thingOf, hurts, agrees};
};
