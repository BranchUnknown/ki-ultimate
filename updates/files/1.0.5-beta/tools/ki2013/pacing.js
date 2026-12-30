'use strict';
// The pace of a KI (2013) fighter among KI2 ones, set on the finished move list (it changes nothing the second time).
//  - white health: what the 2013 combo rules call potential damage. Part of a combo hit waits as white life, which an ender
//    takes and time gives back (gameinfo/scriptdata/defaultdamagescaling.xml: the shares; js/engine/native-custom-fighter.js).
//  - single hits: 2013 damage is made for long combos, so on their own the moves hit softer than KI2's. Each gets at least
//    what KI2 Jago's does: medium 12, fierce 19, a special 14 to 19 over its hits, a shadow move 22.
// node tools/ki2013/pacing.js <pack folder>... brings packs made before this up to date.
const fs = require('node:fs'), path = require('node:path');
const NORMAL = {M: 12, F: 19}, SPECIAL = {Q: 14, M: 16, F: 19}, SHADOW = 22;
const LATE = {white: {now: .5, later: .75}}, EARLY = {white: {now: .75, later: .25}};
function pace(moves) {
 for (const move of moves) {
  if (move.finish || move.movement && !move.active?.length) continue;
  delete move.white; delete move.cashOut;
  const state = [...move.phases].reverse().map(phase => phase.state).find(Number.isInteger), shots = move.phases.flatMap(phase => phase.projectiles || []);
  const combo = [3, 4, 5].includes(state), special = move.input.length >= 3, button = move.input.at(-1);
  if (move.phases.some(phase => phase.state === 5)) { move.cashOut = true; continue; }
  // auto-doubles and normals added by hand are mostly potential; specials, linkers and shadow moves mostly count at once
  Object.assign(move, structuredClone(state === 4 || !special && !move.meterCost ? LATE : EARLY));
  if (combo || move.followUp || move.soft) continue;   // soft: a touch that is not meant to hurt (Salticidae)
  const least = move.meterCost ? SHADOW : (special ? SPECIAL : NORMAL)[button[0]];
  if (!least) continue;
  if (shots.length) for (const shot of shots) shot.damage = Math.max(shot.damage, Math.ceil(least / shots.length));
  if (move.strikes) { const sum = move.strikes.reduce((total, strike) => total + strike.damage, 0); if (sum < least) for (const strike of move.strikes) strike.damage = Math.ceil(strike.damage * least / sum); }
  else if (move.active?.length) move.damage = Math.max(move.damage, Math.ceil(least / move.active.length));
 }
 return moves;
}
module.exports = {pace};
if (require.main === module) for (const folder of process.argv.slice(2)) {
 const file = path.join(folder, 'moves.json'), text = fs.readFileSync(file, 'utf8'), data = JSON.parse(text);
 pace(data.moves);
 fs.writeFileSync(file, /^\{\s*\n/.test(text) ? JSON.stringify(data, null, 2) + '\n' : JSON.stringify(data) + (text.endsWith('\n') ? '\n' : ''));
 console.log(path.basename(folder) + ': ' + data.moves.filter(move => move.white).length + ' moves leave white health, ' + data.moves.filter(move => move.cashOut).length + ' enders take it');
}
