'use strict';

const roles = new Set(['normal', 'opener', 'auto-double', 'linker', 'manual', 'ender', 'special']);
const tokens = new Set(['U','UF','F','DF','D','DB','B','UB','QP','MP','FP','QK','MK','FK','P','K','+','hold','release','air','chargeB','chargeF','chargeU','chargeD']);
const frame = (value, min = 0) => Number.isInteger(value) && value >= min && value <= 3600;

function importMoves(source, animationMap) {
 if (source?.version !== 1 || !Array.isArray(source.moves) || !source.moves.length) {
  throw Error('Move data must be an Ultimate JSON object with version 1 and a non-empty moves array. Choose Bake Preview to skip optional data.');
 }
 const animations = new Set(animationMap.entries.map(entry => entry.key)), seen = new Set();
 return {version:1, moves:source.moves.map((move, i) => {
  const reject = message => { throw Error('Move '+(i+1)+(typeof move?.name==='string'?' ('+move.name+')':'')+': '+message); };
  if (!move || !/^[a-z][a-z0-9_-]{0,63}$/.test(move.id||'') || typeof move.name!=='string' || !move.name.trim()) reject('expected a unique id and a name');
  if (seen.has(move.id)) reject('duplicate id '+move.id);
  seen.add(move.id);
  if (!animations.has(move.animation)) reject('unknown animation '+String(move.animation));
  if (!Array.isArray(move.input) || !move.input.length || !move.input.every(token=>tokens.has(token))) reject('invalid input tokens');
  if (!roles.has(move.role)) reject('invalid combo role');
  if (!frame(move.startup)||!frame(move.recovery)||!Array.isArray(move.active)||!move.active.length) reject('expected startup, active frame ranges and recovery');
  let previous=move.startup;
  const active=move.active.map(range=>{
   if (!Array.isArray(range)||range.length!==2||!frame(range[0],1)||!frame(range[1],1)||range[0]>range[1]||range[0]<=previous) reject('active ranges must follow startup and be ordered and non-overlapping');
   previous=range[1];return [...range];
  });
  if (active[0][0]!==move.startup+1) reject('the first active frame must immediately follow startup');
  if (!Number.isFinite(move.damage)||move.damage<0||move.damage>120) reject('damage must be between 0 and 120');
  return {id:move.id,name:move.name.trim(),animation:move.animation,input:[...move.input],role:move.role,
   startup:move.startup,active,recovery:move.recovery,damage:move.damage};
 })};
}
module.exports={importMoves};
