'use strict';
// A row without a word about what its hit does: the row it is a form of tells it. "X_Stnd_Cl_K_Hvy" is Fierce Kick up close ("X_Stnd_K_Hvy"),
// "X_Spc_Y_Lt_FlameOn" the special while he burns, "X_Stnd_P_Lt_Chain_Atk2" the last of three jabs, "X_Shdw_Lnk_Y" the shadow move inside a combo.
// Borrowed is only what the hit does: its line in the attack table and the reaction in the frame data. When it hits and how long the move lasts is
// in the row itself. An estimate: close and far normals that both have numbers agree in half of the cases, the other forms nearly always.
const REACTION = ['Hit Location', 'Hit Reaction Frames', 'Block Reaction Frames'], MARKS = 'Special Characteristics';
const LINE = ['damage', 'chip', 'length', 'guard', 'hitStop', 'comboStun', 'shadowEntry', 'counters', 'flight'];

// The names a row may be a form of, the nearest first.
function formsOf(name) {
 const words = name.split('_'), out = [], [, stem, n] = /^(.*\D)(\d)$/.exec(name) || [];
 // ("_Lvl_3" goes by "_Lvl_2")
 for (let less = n - 1; less > 0; less--) out.push(stem + less);
 for (let at = words.length - 1; at > 1; at--) if (!/^(?:lt|med|hvy)$/i.test(words[at])) out.push(words.filter((_, index) => index !== at).join('_'));
 for (const last of [2, 3]) if (words.length > last + 2) out.push(words.slice(0, -last).join('_'));
 return out;
}

// rows: name in lower case -> row; tables: readDamage's (tables.js); strikes(row): whether it hits. Both are completed in place.
// Returns the rows that go by another one now: Map name -> the other's.
function borrowForms(rows, tables, strikes) {
 const told = name => parseFloat(rows.get(name)?.frame_data?.['Hit Reaction Frames']) > 0 || tables.length.has(name), out = new Map();
 for (const [name, row] of rows) {
  if (!strikes(row) || told(name) || tables.harmless.has(name)) continue;
  const from = formsOf(name).find(other => rows.has(other) && told(other));
  if (from) out.set(name, from);
 }
 for (const [name, from] of out) {
  for (const key of LINE) if (!tables[key].has(name) && tables[key].has(from)) tables[key].set(name, tables[key].get(from));
  const row = rows.get(name), own = row.frame_data || {}, data = rows.get(from).frame_data || {}, marks = /[A-Z]{3}/.test(own[MARKS] || '') ? own[MARKS] : data[MARKS];
  rows.set(name, {...row, frame_data: {...own, ...Object.fromEntries(REACTION.filter(key => data[key] !== undefined).map(key => [key, data[key]])), ...(marks ? {[MARKS]: marks} : {})}});
 }
 return out;
}

module.exports = {borrowForms, formsOf};
