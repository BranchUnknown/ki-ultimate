'use strict';
// What every KI (2013) fighter shares beyond their own moves: throws, the combo breaker, the counter breaker, the shadow
// counter and Instinct. Frame counts, damage, clips and sounds come from the fighter's own rows; the rules are in
// js/engine/native-ki2013.js.
const enderLevels = require('./levels'), scenes = require('./scenes');
// Ours, not the game's: how far a throw reaches and holds, how long a counter breaker's pose lasts when nobody falls for it.
const REACH = 14, HOLD = 44, POSE = 44;
// (between which frames of a hold the two change sides in a throw backward, by the frame he lets go)
const turning = release => [Math.max(2, Math.round(release * .3)), Math.max(4, Math.round(release * .8))];

// {holdOf (phases.js: a hold with all its rows, where the general list was read), rows, find (a row by its name), clipOf, clipNamed, hitboxes, attacks (a row's hitting frames), lengths (a clip's frames),
// lines, build (levels.js), damage (the attack table)}
module.exports = function modern(profile, character, {rows, find, clipNamed, attacks, lengths, own = {}, holdOf, lines, damage, build}) {
 const upper = character[0].toUpperCase() + character.slice(1), row = name => find(character + '_' + name);
 const clipFor = (found, ...files) => found?.animation?.path && clipNamed(found.animation.path.toLowerCase()) || files.map(clipNamed).find(Boolean);
 const add = move => { profile.moves.push({stance:'any', movement:true, category:'Combat Tools', ...move}); };
 const first = (...found) => found.find(Boolean);

 // ---- Throws ---- the grab reaches on frames 5 and 6 of its row, then the thrower's own clip plays with the opponent in hand
 const attempt = clipNamed('combat/throws/throwattempt_r_01') || clipNamed('combat/throws/throwpickup_attempt_r_01');
 for (const [side, token, label] of [['F','F','Throw'],['B','B','Back Throw']]) {
  const grab = row('Cmd_Throw' + side), hold = row('GA_Throw' + side), clip = clipFor(hold, 'combat/throws/throw' + side.toLowerCase() + '_r_01_ga');
  // (one that opens combos, or whose try has a clip of its own, is made from the command list)
  if (!attempt || !hold || !clip || own.throws === false || profile.moves.some(move => move.throw && !move.throw.air && !move.mode && (move.input[0] === 'B') === (side === 'B'))) continue;
  const whole = holdOf?.(hold,grab), frames = whole ? whole.length : Math.min(hold.frames, lengths.get(clip)), hits = [...attacks(hold)], react = find('ThrowReact' + side + '_' + (own.throwName || upper));
  const release = whole ? whole.release : Math.min(frames - 6, hits.length ? Math.min(...hits) : react?.frames || Math.round(frames * .5));
  const damage = String(grab?.frame_data?.Damage ?? '40').split(',').reduce((sum, value) => sum + (Number(value) || 0), 0) || 40;
  const launches = /LNCH/.test(hold.frame_data?.['Special Characteristics'] || grab?.frame_data?.['Special Characteristics'] || '');
  add({name:label, input:[token,'QPQK'], stance:'stand', throw:{frames:[5,6], reach:REACH}, into:label + ' Hold',
   phases:[{...(grab ? {row:grab.move} : {}), clip:attempt, clipFrames:[0, Math.min(lengths.get(attempt) - 1, 30)], frames:Math.max(20, Math.min(40, grab?.frames || 27)), trim:true, velocityX:0}]});
  // (when he can act again before the one he threw, which the frame data has)
  const gain = parseInt(grab?.frame_data?.['Frame Advantage on Hit'], 10), marks = grab?.frame_data?.['Special Characteristics'] || '';
  add({name:label + ' Hold', followUp:true, input:[token,'QPQK'], damage, active:[[release, release + 2]], unblockable:true, ...(Number.isFinite(gain) ? {thrown:{gain, ...(/HARD/.test(marks) ? {hard:true} : {}), ...(launches ? {launch:true} : {}), ...(whole?.stands ? {stands:true} : {})}} : {}),
   hit:{record:launches ? 27 : 24, level:'mid'}, hold:{distance:HOLD, until:release - 1, ...(side === 'B' ? {swap:turning(release)} : {})},
   ...(launches ? {} : {hard:true}), phases:whole ? whole.phases : [{row:hold.move, clip, frames, trim:true, velocityX:0}]});
 }

 // ---- Light chains ---- a light normal that touched leads into another, up to three (rows X_Chain, then X_Chain_Atk2)
 const lights = own.chains === false ? [] : profile.moves.filter(move => /^(Standing|Crouching) Quick (Punch|Kick)$/.test(move.name) && move.row && (!own.chains || move.name.startsWith(own.chains)));
 for (const [end, count, before] of [['_Chain', 2, lights.map(move => move.name)], ['_Chain_Atk2', 3, lights.map(move => move.name + ' 2')]])
  for (const move of lights) if (find(move.row + end) && attacks(find(move.row + end)).size) {
   const {jumpCancel, opener, flipOut, ...rest} = move;
   profile.moves.push({...rest, name:move.name + ' ' + count, category:'Command Normals', row:find(move.row + end).move, free:false, onHit:true, cancelFrom:[1], after:before});
  }

 // ---- Combo breaker ---- each fighter breaks with a move of their own
 const breaker = rows.find(found => new RegExp('^' + character + '_CB_(?!Air|Dsh)', 'i').test(found.move) && attacks(found).size && clipFor(found)) || row('Parry_Combobreaker') || find('Base_Parry_Combobreaker');
 const parry = clipNamed('combat/specials/airparry_r_01') || clipNamed('combat/special/airparry_r_01'), breakerClip = clipFor(breaker) || parry;
 if (breaker && breakerClip) add({name:'Combo Breaker', role:'breaker', input:['MPMK'], invincible:[1, Math.min(breaker.frames, lengths.get(breakerClip), 45)],
  phases:[{row:breaker.move, clip:breakerClip, frames:Math.min(breaker.frames, lengths.get(breakerClip), 50), trim:true, velocityX:0}]});

 // ---- Counter breaker ---- a pose that dares the other player to break
 const bluff = clipNamed('combat/basic/standing/bluff_r_01') || attempt || parry;
 if (bluff) add({name:'Counter Breaker', role:'counter', input:['MPMK'], bait:20, phases:[{clip:bluff, clipFrames:[0, lengths.get(bluff) - 1], frames:POSE, pivot:Math.min(20, lengths.get(bluff) - 2), velocityX:0}]});

 // ---- Ender levels ----
 enderLevels(profile, {find, attacks, lengths, lines, build});
 if (build) scenes(profile, {rows, find, attacks, lengths, damage, build});

 // ---- Shadow counter ---- a parry out of block; struck, it becomes one of the fighter's shadow moves
 const shadows = profile.moves.filter(move => move.category === 'Shadow Moves' && !move.airborne && move.stance !== 'air' && !move.followUp);
 const answer = shadows.find(move => move.name === own.counter) || shadows.find(move => /Recluse|Boot|Fury/.test(move.name)) || shadows[0];
 if (answer && parry) {
  const name = answer.name + ' Counter', {cancelFrom, opener, surge, ...rest} = answer;
  profile.moves.push({...rest, name, followUp:true, meterCost:0});
  add({name:'Shadow Counter', role:'shadowCounter', input:['MPMK'], meterCost:profile.meter?.size || 0, parry:[1,20], into:name,
   phases:[{clip:parry, clipFrames:[0, lengths.get(parry) - 1], frames:Math.min(find('Base_Shdw_Armor')?.frames || 61, lengths.get(parry)), trim:true, velocityX:0}]});
 }

 // ---- Instinct ---- 15 seconds; what it does is in the damage tables (stun, combo meter) or the fighter's own file
 const pose = row('Activate_Instinct'), poseClip = clipFor(pose, 'combat/basic/standing/instinctmode_r_01');
 if (pose && poseClip) {
  profile.instinct = {name:'Instinct Mode', frames:900, freeze:Math.min(120, pose.frames), ...(own.instinct || {}), pose:{row:pose.move, clip:poseClip}};
  add({name:'Instinct Mode', role:'instinct', input:['FPFK'], phases:[{clip:poseClip, clipFrames:[0, lengths.get(poseClip) - 1], frames:Math.min(pose.frames, lengths.get(poseClip)), trim:true, velocityX:0}]});
 }
 return profile;
};
module.exports.turning = turning;
