'use strict';
// The rule tables of Killer Instinct (2013) as a character export has them, read from the player's own copy at import time:
//  gameinfo/scriptdata/a_<fighter>*.csv      what each attack does (a line per row of the move export, "(name)" for its later hits and shots)
//  gameinfo/scriptdata/defaultcombostun.xml  how much of the combo meter a hit fills (shared by everybody)
//  gameinfo/scriptdata/defaultdamagescaling.xml  what is left of the damage in a combo and on low health
//  gameinfo/shadowmeter.xml                  the shadow meter: what hits give both sides, what moves cost
const fs = require('node:fs'), path = require('node:path');

const filesIn = (folder, wanted) => !folder || !fs.existsSync(folder) ? [] : fs.readdirSync(folder, {withFileTypes: true}).flatMap(entry =>
 entry.isDirectory() ? filesIn(path.join(folder, entry.name), wanted) : wanted.test(entry.name) ? [path.join(folder, entry.name)] : []);
const cellsOf = line => { const cells = []; line.replace(/"([^"]*)"|([^,]*)/g, (m, quoted, plain, offset) => { if (offset === 0 || line[offset - 1] === ',') cells.push(quoted ?? plain); return m; }); return cells; };
// the numbers of a cell such as "8, 0.03, 8, 0.15"
const numbers = cell => String(cell ?? '').split(',').map(part => part.trim() === '' ? NaN : Number(part));

// The attack tables. A folder with every fighter's: only this one's (a_<name>*.csv) count. Each map goes by the row's name in lower case:
//  rows                 every name (a set)
//  damage, chip         "Damage" ("10, 1": hit, guarded); harmless: those that say 0
//  length, guard        "LengthMod" ("14, 10": frames of hitstun, of blockstun)
//  hitStop              "HitStop" ("8, 0.03, 6, 0.15": frames both fighters freeze and how far they shake. What the second pair is for is not
//                       certain, a guarded hit or the one who is hit, so it is not read)
//  comboStun            "ComboStunEntry", a name in defaultcombostun.xml
//  shadowCost, shadowEntry  "ShadowMeterCost", "ShadowMeterAttackEntry": names in shadowmeter.xml
//  counters             "OnCounterLabel", the line a counter hit takes its damage and stun from
//  flight               where a blow sends whoever it touches, in metres a second: {out, up} from the ground ("ZVel", "Yvel"), {airOut, airUp} from
//                       the air ("ZVelAir", "YVelAir"); guard: the share of "out" a guard is pushed with ("ZVelBlockMult"); float: [share, frames],
//                       so long only that share of the gravity pulls him ("EZJuggle", "20,40": 20 percent for 40 hundredths of a second. Found from the
//                       written reactions: with it, and with no other reading, they are the time in the air and the 51 frames of getting up)
//  range                "AIRange" ("0,2.4"): from how near to how far the game's own CPU uses the move, in metres from one middle to the other
//  instinct             {stun, kv, damage}: what Instinct adds to them (InstinctModeBonusHitStun, ...ReducedComboStun, InstinctBonusDamage by row)
function readDamage(folder, name) {
 const table = {rows: new Set(), harmless: new Set(), instinct: {stun: 0, kv: 1, damage: new Map()}};
 for (const key of ['damage', 'chip', 'length', 'guard', 'hitStop', 'comboStun', 'shadowCost', 'shadowEntry', 'counters', 'flight', 'range']) table[key] = new Map();
 const files = filesIn(folder, /^a_.*\.csv$/i), own = files.filter(file => name && new RegExp('^a_' + name + '(_\\w+)?\\.csv$', 'i').test(path.basename(file)));
 for (const file of own.length ? own : files) {
  const lines = fs.readFileSync(file, 'latin1').split(/\r?\n/), header = cellsOf(lines[0] || ''), small = header.map(column => column.trim().toLowerCase());
  for (const line of lines.slice(1)) {
   const cells = cellsOf(line), cell = column => { const at = header.indexOf(column); return at > 0 ? cells[at]?.trim() || '' : ''; }, row = cells[0]?.trim().toLowerCase();
   if (Number(cell('InstinctModeBonusHitStun')) > 0 && !/_(ender|ultra)\.csv$/i.test(file)) {
    table.instinct.stun = Math.max(table.instinct.stun, Number(cell('InstinctModeBonusHitStun')));
    table.instinct.kv = Math.min(table.instinct.kv, 1 - (Number(cell('InstinctModeBonusReducedComboStun')) || 0));
   }
   if (!row || !/^\(?\w+\)?$/.test(row)) continue;
   table.rows.add(row);
   const set = (key, value, least) => { if (value >= least) table[key].set(row, value); }, [hurt, chip] = numbers(cells[1]), [stun, guard] = numbers(cell('LengthMod'));
   if (hurt > 0) set('damage', hurt, 0); else if (hurt === 0) table.harmless.add(row);
   if (chip > 0) set('chip', chip, 0);
   if (stun > 0) set('length', Math.trunc(stun), 1);
   if (guard > 0) set('guard', Math.trunc(guard), 1);
   set('hitStop', Math.min(30, Math.trunc(numbers(cell('HitStop'))[0])), 0);
   for (const [key, column] of [['comboStun', 'ComboStunEntry'], ['shadowCost', 'ShadowMeterCost'], ['shadowEntry', 'ShadowMeterAttackEntry']]) if (cell(column)) table[key].set(row, cell(column));
   if (cell('OnCounterLabel')) table.counters.set(row, cell('OnCounterLabel').toLowerCase());
   if (Number(cell('InstinctBonusDamage')) > 0) table.instinct.damage.set(row, Number(cell('InstinctBonusDamage')));
   // (these columns are not spelled alike: "ZVel", "Yvel")
   const number = column => { const at = small.indexOf(column), text = at > 0 ? cells[at]?.trim() : ''; return text ? Number(text) : NaN; }, [out, up, airOut, airUp, share] = ['zvel', 'yvel', 'zvelair', 'yvelair', 'zvelblockmult'].map(number);
   const [pull, time] = small.includes('ezjuggle') ? numbers(cells[small.indexOf('ezjuggle')]) : [], float = pull >= 0 && pull < 100 && Math.round(time * .6) > 0 ? {float: [pull / 100, Math.round(time * .6)]} : {};
   if ([out, up, airOut, airUp].every(Number.isFinite)) table.flight.set(row, {out, up, airOut, airUp, guard: Number.isFinite(share) ? share : 1, ...float});
   const [near, far] = numbers(cells[small.indexOf('airange')]);
   if (small.includes('airange') && near >= 0 && far > near) table.range.set(row, [near, far]);
  }
 }
 return table;
}

// The line of a row's nth hit, where the table has one. The game names them in more than one way: "(X_Atk2)", "(X_Hit2)", "(X_2nd)", "(X_B)", and the
// last one "(X_LastHit)", "(X_Final)", "(X_Last)" or "(X_Ender)". Some leave out the fighter and what kind of move it is ("(DarkFury_Hvy_2nd)"), or
// say that at the end ("(Teleport_Shdw_Lnk_Atk2)"). table: readDamage's; row: a row's name or a shot's line, in lower case.
const TH = ['', '1st', '2nd', '3rd'];
function laterLine({rows, shadowEntry}, row, nth, last = false) {
 if (!(nth > 1) || !row) return undefined;
 const shot = row[0] === '(', own = shot ? row.slice(1, -1) : row, short = own.replace(/^[^_]+_/, ''), [, kind, name] = /^((?:shdw|spc|lnk|end)(?:_(?:lnk|end))?)_(.+)$/.exec(short) || [];
 const th = TH[nth] || nth + 'th', ends = [...(last ? ['atk' + nth + '_lasthit', 'atk' + nth + '_final', 'lasthit', 'final', 'last', 'atklast', ...(shot ? [] : ['ender'])] : []), 'atk' + nth, 'hit' + nth, th, th + 'hit', th + '_hit', 'atk_' + nth, 'abcdefghi'[nth - 1]];
 for (const stem of shot ? [own] : [own, short, ...(name ? [name + '_' + kind, ...(kind === 'spc' || kind === 'shdw' ? [name] : [])] : [])]) for (const end of [...ends.map(word => '_' + word), ...(shot ? [] : [String(nth)])]) {
  const line = '(' + stem + end + ')';
  // (the bare name can be a special's or its shadow version's: what they pay tells them apart)
  if (rows.has(line) && (shot || stem !== name || (kind === 'shdw') === (shadowEntry.get(line)?.toLowerCase() === 'shadow'))) return line;
 }
 return undefined;
}

const textOf = file => file ? fs.readFileSync(file, 'utf8') : '';
const attributesOf = text => Object.fromEntries([...text.matchAll(/([\w:]+)\s*=\s*"([^"]*)"/g)].map(([, key, value]) => [key, value]));

// {<entry>: {ground, air}}: how much of the combo meter each hit fills, out of 100 (a full meter ends the combo). null: no such file.
function readComboStun(folder) {
 const [file] = filesIn(folder, /^defaultcombostun\.xml$/i), table = new Map();
 if (!file) return null;
 for (const [, text] of textOf(file).matchAll(/<Stun\b([^>]*)>/g)) {
  const {Name: name, GroundValue, InAirValue} = attributesOf(text), ground = parseFloat(GroundValue), air = parseFloat(InAirValue);
  if (name && Number.isFinite(ground) && Number.isFinite(air)) table.set(name, {ground, air});
 }
 return table;
}

// {gains: <entry> -> {hit, block, hurt, guard}, costs: <name> -> n}, all in percent of a full meter: what the attacker gets for a hit or a
// guarded one, and what the opponent gets for taking it or guarding it. null: no such file. Names count without regard to case.
function readShadowMeter(file) {
 if (!file || !fs.existsSync(file)) return null;
 const text = textOf(file).replace(/<!--[\s\S]*?-->/g, ''), gains = new Map(), costs = new Map();
 const value = (body, tag) => parseFloat(body.match(new RegExp('<' + tag + '>([^<]*)<', 'i'))?.[1]) || 0;
 for (const [, name, body] of text.matchAll(/<basicattack\s+name\s*=\s*"([^"]*)"\s*>([\s\S]*?)<\/basicattack>/gi))
  gains.set(name.trim().toLowerCase(), {hit: value(body, 'hit'), block: value(body, 'blocked'), hurt: value(body, 'DamagedByHit'), guard: value(body, 'DamagedWhileBlocked')});
 for (const [, name, body] of text.matchAll(/<shadowcost\s+name\s*=\s*"([^"]*)"\s*>([\s\S]*?)<\/shadowcost>/gi)) costs.set(name.trim().toLowerCase(), value(body, 'cost'));
 return gains.size && costs.size ? {gains, costs} : null;
}
// (it lies beside the folder of the other tables)
const shadowMeterFile = gameinfo => [gameinfo, gameinfo && path.dirname(gameinfo)].flatMap(folder => folder && fs.existsSync(folder) ? fs.readdirSync(folder).filter(name => /^shadowmeter\.xml$/i.test(name)).map(name => path.join(folder, name)) : [])[0];

// {combo: <kind of hit> -> share of its damage inside a combo, health: [[share of the health left, share of the damage]], lowest first}.
// null: no such file.
function readScaling(folder) {
 const [file] = filesIn(folder, /^defaultdamagescaling\.xml$/i), text = textOf(file), percent = value => Math.round(parseFloat(value) * 100) / 10000;
 if (!file) return null;
 const combo = Object.fromEntries([...text.matchAll(/<ComboScaling\b([^>]*)>/g)].map(([, one]) => attributesOf(one)).filter(one => one.Sqcat && parseFloat(one.Scale) > 0).map(one => [one.Sqcat, percent(one.Scale)]));
 const health = [...text.matchAll(/<HealthScaling\b([^>]*)>/g)].map(([, one]) => attributesOf(one)).map(one => [percent(one.MaxHlth), percent(one.Scale)]).filter(([most, share]) => most > 0 && share > 0).sort((a, b) => a[0] - b[0]);
 return {combo, health};
}

module.exports = {filesIn, readDamage, laterLine, readComboStun, readShadowMeter, shadowMeterFile, readScaling};
