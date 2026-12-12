'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { importMoves } = require('./import-fighter-moves');
const { readClips, validateAnimationMap } = require('./import-fighter-animations');

const readJSON = filename => JSON.parse(fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, ''));
function number(value) {
 if (typeof value === 'number') return value;
 return typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : NaN;
}

function convertMoveExport(rows, bindings, clips) {
 if (!Array.isArray(rows) || !rows.length || !rows.every(row => typeof row?.move === 'string')) {
  throw Error('The export must be a non-empty JSON array of records with a move name.');
 }
 if (bindings?.version !== 1 || typeof bindings.idle?.clip !== 'string' || !Array.isArray(bindings.moves) || !bindings.moves.length) {
  throw Error('Bindings need version 1, idle.clip, and a non-empty moves array.');
 }
 const clipByName = new Map(clips.map(clip => [clip.name, clip]));
 const animations = new Map();
 function addAnimation(key, clipName, times, loop = false) {
  const clip = clipByName.get(clipName);
  if (!clip) throw Error('No embedded GLB clip named "'+clipName+'".');
  const count = Math.ceil(clip.duration * 30);
  const poseTimes = times ?? Array.from({length:count+1}, (_, frame) => Math.min(frame/30, clip.duration));
  const entry = {key, action:clipName, pose_times:poseTimes, ...(loop?{loop:true}:{})};
  const previous = animations.get(key);
  if (previous && JSON.stringify(previous)!==JSON.stringify(entry)) throw Error('Conflicting clip or pose times for '+key+'.');
  animations.set(key,entry);
 }
 addAnimation('main:0:0',bindings.idle.clip,bindings.idle.pose_times,true);
 const moves = bindings.moves.map((binding, i) => {
  try {
   const candidates = binding.sourceRow == null ?
    rows.filter(row => row.move === binding.sourceMove) :
    Number.isInteger(binding.sourceRow) ? [rows[binding.sourceRow-1]].filter(Boolean) : [];
   if (candidates.length!==1) throw Error('Choose one export record using an exact sourceMove name or a one-based sourceRow.');
   const row = candidates[0], fields = row.frame_data ?? {};
   const impact = number(fields['Impact Frame']), activeCount = number(fields['Active Frames']);
   const startup = binding.startup ?? impact-1;
   const active = binding.active ?? [[startup+1,startup+activeCount]];
   const recovery = binding.recovery ?? number(fields.Recovery);
   const damage = binding.damage ?? number(fields.Damage);
   if (![startup,recovery,damage].every(Number.isFinite) || (binding.active==null&&(!Number.isInteger(activeCount)||activeCount<1))) {
    throw Error('Timing or damage in the export is missing or ambiguous. Add explicit startup, active, recovery, or damage values to this binding.');
   }
   addAnimation(binding.animation,binding.clip,binding.pose_times);
   return {id:binding.id,name:binding.name??row.move,animation:binding.animation,input:binding.input,role:binding.role,startup,active,recovery,damage};
  } catch (error) { throw Error('Binding '+(i+1)+': '+error.message); }
 });
 const animationMap = validateAnimationMap({entries:[...animations.values()]}, clips);
 return {animationMap, moveData:importMoves({version:1,moves},animationMap)};
}

if (require.main === module) {
 try {
  const [source, bindingFile, model, output] = process.argv.slice(2);
  if (!source || !bindingFile || !model || !output) throw Error('Usage: node tools/convert-move-export.js export.json bindings.json model.glb new-output-folder');
  const {animationMap,moveData} = convertMoveExport(readJSON(source),readJSON(bindingFile),readClips(model));
  fs.mkdirSync(output);
  for (const [name,data] of [['animations.json',animationMap],['moves.json',moveData]]) {
   fs.writeFileSync(path.join(output,name),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
  }
  console.log('Converted '+moveData.moves.length+' moves. Output: '+path.resolve(output));
 } catch (error) { console.error(error.message); process.exitCode=1; }
}

module.exports={convertMoveExport};
