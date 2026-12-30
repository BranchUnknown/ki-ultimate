'use strict';
// Shadow Jago ("shago"): what the general importer (auto-profile.js) cannot read from his export. In KI (2013) his surge
// meter, teleports and finishers are driven by scripts; the frame counts, hits and sounds below come from his own rows.
// Ours, not the game's: the distances, heights and speeds of the teleports, the inputs of Tiger Fury and Laser Sword (rows he
// has but no longer uses in his command list) and of the Ultimate, and which clip each Ultra hit shows.
const STALK = 'combat/specials/darkstalking_r_01', SLIDE = 'combat/specials/placeholder_ninjaslide_r_01',
 SWORD = 'combat/specials/placeholder_lasersword_r_01', FURY = 'combat/specials/placeholder_tigerfury_r_01';
const strengths = [['Lt','Quick','Q'],['Med','Medium','M'],['Hvy','Fierce','F']];
const QCF = ['D','DF','F'], QCB = ['D','DB','B'], DP = ['F','D','DF'];

module.exports = function shago(profile, {energy = '#b03cff'} = {}) {
 const vanish = {shape:'vanish', color:energy};
 const free = {stance:'any', state:2, cancelFrom:[1]}, chain = {stance:'any', free:false, onHit:true};
 const linker = {...chain, category:'Linkers', state:3, cancelFrom:[2,4]}, ender = {...chain, category:'Enders', state:5, cancelFrom:[2,3,4]};
 const landing = (row, frames, more) => ({...(row ? {row} : {}), clip:STALK, clipFrames:[72,112], frames, velocityX:0, ...more});

 // ---- Dark Stalking: gone in a cloud, back in the air, then a dive that lasts until he lands ----
 const moves = profile.moves.filter(move => !/Dark Stalking/.test(move.name));
 const travel = {Lt:4, Med:6.5, Hvy:9}, dive = {Lt:4, Med:5.5, Hvy:7}, air = {Lt:[14,11], Med:[18,15], Hvy:[24,21]};
 for (const [size,name,letter] of strengths) {
  const fall = {row:'Shago_Spc_DarkStalking_' + size, clip:STALK, clipFrames:[46,62], frames:40, trim:true, fall:7, fallAfter:6, velocityX:dive[size], homing:true, untilLanding:true};
  const ended = landing('Shago_Spc_DarkStalking_Lnd',21);
  moves.push({...free, category:'Special Moves', opener:true, name:'Dark Stalking (' + name + ')', guardLess:17, reelMore:4, damage:12, input:[...QCF,letter + 'K'], keepOnLanding:true,
   surge:{move:'Dark Stalking Surge', from:14, until:36, start:24}, phases:[
    {row:'Shago_Spc_DarkStalking_' + size + '_Start', clip:STALK, clipFrames:[0,8], frames:3, velocityX:0},
    {row:'Shago_Spc_DarkStalking_Jump', synthetic:vanish, frames:18, teleport:{height:88}, velocityX:travel[size], homing:true}, fall, ended]});
  moves.push({category:'Special Moves', name:'Air Dark Stalking (' + name + ')', damage:12, input:[...QCF,letter + 'K'], stance:'air', cancelFrom:[6], keepOnLanding:true, phases:[
   {row:'Shago_Jmp_Spc_DarkStalking_' + size, synthetic:vanish, frames:air[size][1], teleport:{height:88}, velocityX:travel[size], homing:true}, fall, ended]});
 }
 moves.push({followUp:true, category:'Surge Moves', name:'Dark Stalking Surge', damage:6, input:[...QCF,'FK'], stance:'any', state:2, keepOnLanding:true, phases:[
  {row:'Shago_Spc_DarkStalking_Surge', clip:STALK, clipFrames:[46,69], frames:50, trim:true, fall:2, velocityX:5, homing:true, untilLanding:true},
  landing('Shago_Spc_DarkStalking_Lnd',21)]});
 // The shadow version comes back right above the opponent and drills down on them.
 const shadow = [
  {row:'Shago_Shdw_DarkStalking', clip:STALK, clipFrames:[0,4], frames:2, trim:true, velocityX:0},
  {row:'Shago_Shdw_DarkStalking', rowFrom:2, synthetic:vanish, frames:18, teleport:{height:104, over:30}, velocityX:0},
  {row:'Shago_Shdw_DarkStalking', rowFrom:20, clip:STALK, clipFrames:[18,46], frames:26, trim:true, fall:1, fallAfter:25, velocityX:0},
  {row:'Shago_Shdw_DarkStalking', rowFrom:46, clip:STALK, clipFrames:[46,62], frames:28, trim:true, fall:9, fallAfter:3, velocityX:5, homing:30, untilLanding:true},
  {row:'Shago_Shdw_DarkStalking_Lnd', clip:STALK, clipFrames:[54,69], frames:32, trim:true, velocityX:0},
  landing(null,30)];
 moves.push({...free, category:'Shadow Moves', opener:true, name:'Shadow Dark Stalking', input:[...QCF,'KK'], keepOnLanding:true, recapture:true, meterCost:1000, phases:shadow});
 moves.push({...linker, name:'Shadow Dark Stalking Linker', input:[...QCF,'KK'], keepOnLanding:true, meterCost:1000, phases:shadow});
 // Linkers and the ender are quicker: down again on frame 18. (In a combo the fierce button is the ender.)
 const short = (row, frames, out) => [
  {row, clip:STALK, clipFrames:[0,4], frames:2, trim:true, velocityX:0},
  {row, rowFrom:2, synthetic:vanish, frames:15, teleport:{height:60}, velocityX:4, homing:true, ...(out ? {cues:out} : {})},
  {row, rowFrom:17, clip:STALK, clipFrames:[50,57], frames:8, trim:true, fall:8, velocityX:3, homing:true, untilLanding:true},
  {row, rowFrom:25, clip:STALK, clipFrames:[72,112], frames:frames - 25, trim:true, velocityX:0, cues:[['Play_Jago_Landings1',1]]}];
 for (const [size,name,letter] of strengths.slice(0,2)) moves.push({...linker, name:'Dark Stalking Linker (' + name + ')', damage:{Lt:10,Med:8}[size], input:[...QCF,letter + 'K'], keepOnLanding:true,
  phases:short('Shago_Lnk_DarkStalking_' + size, 48, [['Play_ShdwJago_Teleport_A',1]])});
 // a higher level: out of sight and down on them again for each hit
 const again = (found, hit) => [{row:found.move, synthetic:vanish, frames:Math.max(3,hit - 5), teleport:{height:44}, velocityX:3, homing:true},
  {row:found.move, rowFrom:Math.max(3,hit - 5), clip:STALK, clipFrames:[50,69], frames:Math.max(6,Math.min(16,found.frames - hit + 5)), trim:true, fall:7, velocityX:3, homing:true}];
 moves.push({...ender, name:'Dark Stalking Ender', damage:7, ladderPhases:again, input:[...QCF,'FK'], keepOnLanding:true,
  phases:short('Shago_End1_Darkstalking', 48, [['Play_ShdwJago_Teleport_A',1],['Play_JagoShdw_WindKick_VOX_Hvy',12],['Play_Jago_MediumKicks1',14]])});

 // ---- Tiger Fury and Laser Sword ----
 for (const [size,name,letter] of strengths) {
  moves.push({...free, category:'Special Moves', name:'Tiger Fury (' + name + ')', damage:{Lt:10,Med:12,Hvy:14}[size], hit:{record:26, level:'mid'}, input:[...DP,letter + 'K'], phases:[
   {row:'Shago_Spc_TigerFury_' + size, clip:FURY, clipFrames:[0,33], frames:34, velocityX:{Lt:1,Med:1.6,Hvy:2.2}[size], homing:true, travelFrames:14}, {row:'Shago_Spc_TigerFury_Lnd', clip:FURY, clipFrames:[33,48], frames:21, velocityX:0}]});
  moves.push({...free, category:'Special Moves', opener:true, name:'Laser Sword (' + name + ')', hit:{record:3, level:'mid', stun:{Lt:27,Med:32,Hvy:31}[size], recordStun:27, push:.3}, input:[...QCB,letter + 'P'],
   phases:[{row:'Shago_Spc_Lasersword_' + size, clip:SWORD, lunge:{speed:{Lt:5,Med:7,Hvy:9}[size], frames:{Lt:9,Med:10,Hvy:14}[size]}}]});
  if (size !== 'Hvy') moves.push({...linker, name:'Laser Sword Linker (' + name + ')', hit:{record:3, level:'mid', stun:28, recordStun:27, push:.3}, input:[...QCB,letter + 'P'],
   phases:[{row:'Shago_Lnk_Lasersword' + {Lt:'_Lt',Med:''}[size], clip:SWORD, velocityX:3, homing:true, travelFrames:12}]});
 }
 moves.push({...free, category:'Shadow Moves', name:'Shadow Tiger Fury', input:[...DP,'KK'], meterCost:1000, phases:[
  {row:'Shago_Shdw_TigerFury_Begin', clip:FURY, clipFrames:[0,4], frames:8, velocityX:0}, {row:'Shago_Shdw_End_TigerFury', clip:FURY, velocityX:1.6, homing:true, travelFrames:14}]});
 const flourish = {row:'Shago_Shdw_LaserSword', clip:'combat/shadow/placeholder_shadowlaserswordflourish_r_01', velocityX:2, homing:true};
 moves.push({...free, category:'Shadow Moves', opener:true, name:'Shadow Laser Sword', input:[...QCB,'PP'], meterCost:1000, phases:[
  {row:'Shago_Shdw_LaserSword_Begin', clip:SWORD, clipFrames:[0,4], frames:8, velocityX:0, cues:[['Play_JagoShdw_LaserSword_VOX_Shadow',1]]}, flourish]});
 moves.push({...linker, name:'Shadow Laser Sword Linker', input:[...QCB,'PP'], meterCost:1000, phases:[
  {row:'Shago_Shdw_Lnk_LaserSword', clip:'combat/shadow/placeholder_shadowlasersword_r_01', velocityX:2, homing:true}]});
 moves.push({...ender, name:'Laser Sword Ender', hit:{record:24, level:'mid'}, input:[...QCB,'FP'], phases:[{row:'Shago_End1_Lasersword', clip:'combat/enders/placeholder_lasersword_r_01', velocityX:3, homing:true, travelFrames:17}]});
 moves.push({...ender, name:'Tiger Fury Ender', input:[...DP,'FK'], phases:[{row:'Shago_End1_TigerFury', clip:FURY, velocityX:2, homing:true, travelFrames:19}]});

 // ---- Surges ----
 // His meter is five chunks. Pressing the same button again in a special spends one (the damage tables' "FifthBar", a fifth of
 // the whole meter) on a stronger ending.
 for (const move of moves) {
  if (/^Shendokuken \(/.test(move.name)) move.surge = {move:'Shendokuken Surge', from:4, until:30, start:15};
  if (/^Air Shendokuken \(/.test(move.name)) move.surge = {move:'Air Shendokuken Surge', from:4, until:30, start:15};
  if (/^Dark Fury \(/.test(move.name)) move.surge = {move:'Dark Fury Surge', from:4, until:14};
  if (/^Dark Slide \(/.test(move.name)) move.surge = {move:'Dark Slide Surge', from:4, until:24};
 }
 const shot = (tick, angle, offset) => [{sprite:'energy', color:energy, tick, angle, speed:9, lifetime:90, damageRow:'Shendokuken_Surge', offset}];
 const surge = {followUp:true, category:'Surge Moves', state:2};
 moves.push({...surge, stance:'any', name:'Shendokuken Surge', input:[...QCF,'FP'], phases:[
  {row:'Shago_Spc_Shendokuken_Surge', clip:'combat/specials/endokuken_surge_r_01', projectiles:shot(6,-20,[.8,1.2]), velocityX:0}]});
 moves.push({...surge, stance:'any', name:'Air Shendokuken Surge', input:[...QCF,'FP'], airborne:true, phases:[
  {row:'Shago_Jmp_Spc_Shendokuken_Surge', clip:'combat/specials/endokuken_surge_r_01', airborne:true, projectiles:shot(6,25,[.8,1]), velocityX:0}]});
 moves.push({...surge, stance:'any', name:'Dark Fury Surge', input:[...DP,'FP'], phases:[
  {row:'Shago_Spc_DarkFury_Surge', clip:'combat/specials/darkfury_start_r_01', clipFrames:[8,66], frames:57, trim:true, velocityX:2, homing:true, travelFrames:16}]});
 moves.push({...surge, stance:'any', name:'Dark Slide Surge', input:[...QCB,'FK'], phases:[
  {row:'Shago_Spc_DarkSlide_Surge', rowFrom:16, clip:SLIDE, frames:38, trim:true, velocityX:9, homing:true, travelFrames:22, cues:[['Play_ShdwJago_DarkSlide_Hv',1]]}]});
 profile.meter = {...profile.meter, chunks:5};

 // ---- Ultra ----
 // The game's own list of blows (rows Ult_Atk01 to 19), each with a clip that strikes with the same limb: [row, clip, the clip's
 // first frame, so that both strike on the same tick].
 const basic = 'combat/basic/', stand = basic + 'standing/placeholder_', crouch = basic + 'crouching/placeholder_';
 const blows = [['01',stand + 'kick_lt_r_01',2],['02',stand + 'kick_close_med_r_01',0],['03',stand + 'kick_med_r_01',1],['04',stand + 'kick_close_lt_r_01',0],
  ['04B',crouch + 'punch_lt_r_01',1],['04C','combat/commandattacks/pushkick_r_01',4],['05',crouch + 'kick_med_r_01',0],['06',stand + 'kick_close_hvy_r_01',4],
  ['07','combat/commandattacks/tigertail_r_01',1],['08','combat/commandattacks/pushkick_r_01',1],['08B',stand + 'kick_hvy_r_01',6],['10',stand + 'punch_med_r_01',2],
  ['11','combat/shadow/placeholder_shadowlasersword_r_01',0],['12',basic + 'crouching/punch_hvy_r_02',4],['13','combat/shadow/placeholder_shadowlaserswordflourish_r_01',0],
  ['15','combat/specials/darkfury_start_r_01',0],['15B','combat/specials/darkfury_angled_start_r_01',0],['16',SWORD,2],['18',SLIDE,0],['19',FURY,0]];
 const lengths = {'01':9,'02':12,'03':9,'04':11,'04B':6,'04C':9,'05':15,'06':13,'07':25,'08':11,'08B':8,10:9,11:67,12:18,13:41,15:58,'15B':57,16:13,18:15,19:39};
 moves.push({name:'Ultra Combo', category:'Finishers', finish:'ultra', input:[...DP,'PPP'], stance:'any', damage:1, hitStop:3,
  // stun: longer than the longest wait between two hits, or the hit counter starts again
  hit:{record:3, level:'mid', stun:90, recordStun:27, push:0}, phases:[
   {row:'Shago_Ult_Start', clip:'combat/basic/standing/placeholder_instinctmode_r_01', frames:45, velocityX:0, cues:[['Play_JagoShdw_TigerFury_VOX_Shadow',1]]},
   ...blows.map(([row,clip,first]) => ({row:'Shago_Ult_Atk' + row, clip, clipFrames:[first,first + 200], frames:lengths[row], trim:true, velocityX:8, homing:true})),
   {row:'Shago_Ult_Ender', clip:'combat/specials/placeholder_ultra_ender_r_01', velocityX:8, homing:true, travelFrames:33}]});

 // ---- Ultimate ----
 const kill = 'cinematic/nomercy/nomercy_a_r_01_jago';
 moves.push({name:'Ultimate', category:'Finishers', finish:'ultimate', input:[...QCF,'PPP'], stance:'any', damage:1, hitStop:4,
  hit:{record:3, level:'mid', stun:54, recordStun:27, push:0}, active:[[68,70],[81,83],[96,98],[154,156],[272,275]], phases:[
   {row:'Shago_NoMercy_Begin', clip:'combat/nomercy/placeholder_nomercy_a_start_r_01', frames:60, velocityX:8, homing:true},
   // The cinematic carries him and his victim around the stage, then far above it: he stays on his spot, up to the last cut (brought forward 21 frames, before he leaps away).
   {row:'Shago_NoMercy_Atk_React', clip:kill, clipFrames:[0,221], frames:222, trim:true, velocityX:0, centered:true}]});
 profile.moves = moves;

 // ---- Sounds ----
 // His jump rows still name Jago's own grunts, and "JumpsB" is Jago being thrown. Shadow Jago's effort sounds instead.
 profile.muteSounds = [...(profile.muteSounds || []), 'Play_Jago_JumpsA','Play_Jago_JumpsB','Play_Jago_JumpsNeutral','Play_Jago_TigerPounce'];
 for (const name of ['jumpStart','jumpForwardStart','jumpBackStart']) if (profile.poses[name])
  profile.poses[name].cues = [['Play_JagoShdw_Autos',1,'takes'], ...(name === 'jumpStart' ? [['Play_Jago_JumpsFwdBckw',1]] : [])];
 profile.colorNames = {shadowjago_cm:['Default','White','Amber','Crimson','Violet','Olive']};
 return profile;
};
