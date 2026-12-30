'use strict';

const fs = require('node:fs');
const path = require('node:path');

const writeJSON = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
const directions = new Set(['U','UF','F','DF','D','DB','B','UB']);
const attacks = new Set(['QP','MP','FP','QK','MK','FK','PP','KK']);
const stances = new Set(['any','stand','crouch','air']);

// Turn Workshop assignments into the same engine format as other standalone fighters.
function writeWorkshopMoves(project, animationMap, directory) {
 if (!Array.isArray(project.moves) || !project.moves.length || project.moves.length > 64) {
  throw Error('A Workshop custom moveset needs between 1 and 64 moves.');
 }
 const entries = new Map(animationMap.entries.map(entry => [Number(entry.key.split(':')[1]), entry]));
 if (entries.size !== animationMap.entries.length) throw Error('A Workshop moveset needs unique numbered animation slots.');
 for (const [slot, entry] of entries) {
  entry.airAction = slot;
  entry.autoHurt = true;
 }
 const available = slot => Number.isInteger(slot) && entries.has(slot);
 const poses = {};
 for (const [name, slot] of [['walk',1],['crouch',10],['jump',13],['taunt',project.tauntSlot]]) {
  if (available(slot)) poses[name] = slot;
 }
 const commands = new Set();
 const moves = project.moves.map(move => {
  const {name, slot, input, stance, damage, bone, radius, from, to} = move || {};
  const fail = message => { throw Error('Workshop move ' + (name || '(unnamed)') + ': ' + message); };
  if (typeof name !== 'string' || !name.trim() || name.length > 64 || !available(slot) || slot === 0 || slot === project.tauntSlot) {
   fail('choose a name and an assigned attack slot.');
  }
  if (!Array.isArray(input) || !input.length || input.length > 9 || !attacks.has(input.at(-1)) || !input.slice(0,-1).every(token => directions.has(token)) || !stances.has(stance)) {
   fail('use directions followed by one attack button and choose a stance.');
  }
  const command = stance + ':' + input.join(' ');
  if (commands.has(command)) fail('that input and stance are already assigned.');
  commands.add(command);
  if (!Number.isInteger(damage) || damage < 1 || damage > 120) fail('damage must be from 1 to 120.');
  if (typeof bone !== 'string' || !bone.trim() || bone.length > 200 || !Number.isFinite(radius) || radius < .02 || radius > 1) {
   fail('choose a hitbox attachment and a radius from 0.02 to 1 metre.');
  }
  if (!(Number.isInteger(from) && Number.isInteger(to) && from >= 0 && from <= to && to <= 100)) fail('active range must be from 0 to 100%.');
  const entry = entries.get(slot);
  if (entry.hitboxes) fail('each custom attack needs its own animation slot.');
  const last = entry.pose_times.length - 1;
  const firstActive = 1 + Math.round(from / 100 * last), lastActive = 1 + Math.round(to / 100 * last);
  entry.hitboxes = [{kind:'hit',bone,offset:[0,0],size:[radius*2,radius*2],from:firstActive,to:lastActive}];
  if (stance === 'air') entry.airborne = true;
  return {name,action:slot,input,stance,damage,active:[[firstActive,lastActive]]};
 });
 for (const entry of entries.values()) {
  if (entry.key === 'main:13:0') entry.airborne = true;
 }
 writeJSON(path.join(directory, 'moves.json'), {version:1, poses, moves});
 return moves.length;
}

module.exports = {writeWorkshopMoves};
