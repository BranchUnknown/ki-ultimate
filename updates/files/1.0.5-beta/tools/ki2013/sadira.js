'use strict';
// Sadira: what the general importer (auto-profile.js) cannot read from her export. In KI (2013) her air moves, web clings,
// Instinct webs and Ultra are driven by scripts; the frames, hits and sounds below come from her own rows, the paths of the
// air moves from the hand-made sadira-standalone.json (played and tuned in the game).
// Ours, not the game's: how long an Instinct web stays and its size, how fast the shadow Web Cling carries her, and which
// clip each Ultra hit shows (picked by the sound the row plays: a light punch's sound, a light punch's clip).
const tuned = require('./sadira-standalone.json');
const QCF = ['D','DF','F'], QCB = ['D','DB','B'], STRONG = {Quick:'Q',Medium:'M',Fierce:'F'};
const stand = 'combat/basic/standing/', crouch = 'combat/basic/crouching/', air = 'combat/basic/jumping/', special = 'combat/special/';
const chain = {stance:'any', free:false, onHit:true};

module.exports = function sadira(profile) {
 const own = (name, more) => {
  const {note, clipNote, airNote, unverified, clipGuess, ...move} = JSON.parse(JSON.stringify(tuned.moves.find(move => move.name === name)).replace(/\{C\}/g,'Sadira'));
  return {...move, ...more};
 };
 const moves = profile.moves.filter(move => !/^Web Cling Ender \((Medium|Fierce)\)/.test(move.name) && !/^Blade Demon (Ender|Linker \(Fierce\))/.test(move.name));
 const named = name => moves.find(move => move.name === name);

 // ---- Normals ---- the standing light kick can be jumped out of; in the air a light one leads into a medium one
 named('Standing Quick Kick').jumpCancel = true;
 for (const [name, file] of [['Air Quick Punch'],['Air Quick Kick']]) Object.assign(named(name),{state:7});
 for (const name of ['Air Medium Punch','Air Medium Kick']) moves.push({...named(name), name:name.replace('Air','Air Chain'), category:'Command Normals', cancelFrom:[7], free:false, onHit:true});

 // ---- Command moves ----
 const launcher = {category:'Command Normals', opener:true, jumpCancel:true, juggleEnd:false, hit:{record:27, level:'mid'}};
 moves.push(own('Fang',{...launcher, stance:'stand', cancelFrom:[]}),
  own('Fang',{...launcher, name:'Fang (after Medium Punch)', row:'Sadira_Cmd_LegLauncher_Chain', opener:false, stance:'stand', input:['FK'], free:false, onHit:true, cancelFrom:[1], after:['Standing Medium Punch','Standing Close Medium Punch']}),
  own("Widow's Drop",{category:'Command Normals', opener:true, input:['D','MK']}),
  own('Salticidae',{category:'Command Normals', soft:true, input:['D','FK']}));
 for (const name of ['Double Jump','Double Jump (Forward)','Double Jump (Back)']) moves.push(own(name,{category:'Command Normals'}));

 // ---- Specials ----
 for (const strength of Object.keys(STRONG)) {
  moves.push(own('Web Cling (' + strength + ')',{category:'Special Moves', stance:'any'}), own('Web Cling (' + strength + ', Air)',{name:'Air Web Cling (' + strength + ')', category:'Special Moves', cancelFrom:[6]}),
   own("Widow's Bite (" + strength + ')',{category:'Special Moves', opener:strength === 'Fierce'}));
 }
 moves.push(own('Web Jump',{category:'Special Moves', airJump:false}), own("Widow's Bite Pull",{category:'Special Moves'}), own("Shadow Widow's Bite",{category:'Shadow Moves', opener:true, meterCost:1000}), own("Shadow Widow's Bite Dive",{category:'Shadow Moves'}));
 // The shadow Web Cling is her way out: nothing touches her from the flash until she is up on the web, then she leaps at them.
 const cling = (name, more) => ({name, category:'Shadow Moves', movement:true, input:[...QCB,'PP'], meterCost:1000, invincible:[1,40], phases:[
  {row:'Sadira_Shdw_WallPull_Begin', clip:'commandattacks/cling_start_r_01', clipFrames:[0,4], frames:8, velocityX:0, airborne:!!more.airborne},
  {row:'Sadira_Shdw_WallPull', clip:'navigation/jumping/jumpb_start_r_01', clipFrames:[4,20], frames:18, jump:'back', velocityX:0, airborne:true},
  {clip:'commandattacks/cling_start_r_01', airborne:true, velocityX:0},
  {row:'Sadira_Shdw_WallCling_ForwardFlip', clip:'commandattacks/cling_jump_r_01', clipFrames:[0,29], frames:30, trim:true, airborne:true, jump:'forward', velocityX:4, homing:true, state:6}], ...more});
 moves.push(cling('Shadow Web Cling',{stance:'any', cancelFrom:[1]}), cling('Air Shadow Web Cling',{stance:'air', airborne:true, cancelFrom:[6]}));

 // ---- Blade Demon Ender ---- up to three blows (End2 to End4), then the spin that sends them up, and she jumps after them
 const blow = {right_elbow:[stand + 'punch_lt_r_01',4], left_elbow:[crouch + 'punch_lt_r_01',4], right_wrist:[stand + 'punch_med_r_01',6], left_wrist:[crouch + 'punch_med_r_01',6]};
 const rise = level => own('Blade Demon Ender').phases.map((phase,index) => index ? phase : {...phase, row:'Sadira_End' + level + '_BladeDemon_Lnd'});
 const strike = (row, limb, hit, frames) => { const [clip,first] = blow[limb], skip = Math.max(0,first - hit);
  return {row, clip, clipFrames:[skip, skip + 60], frames, trim:true, velocityX:3, homing:true}; };
 const base = own('Blade Demon Ender',{category:'Enders'}), up = {input:[...QCF,'FP'], stance:'any', category:'Enders', followUp:true, hit:base.hit};
 // [level, damages, blows: row, limb, hitting frame, frames]
 for (const [level, ladder, list] of [[2,[4,5],[['',  'right_elbow',14,18]]],
  [3,[4,6,8],[['','left_wrist',13,25],['_Atk2','right_wrist',3,12]]],
  [4,[5,6,8,13],[['','right_wrist',8,17],['_Atk2','left_elbow',3,12],['_Atk3','right_wrist',8,17]]]]) {
  const row = 'Sadira_End' + level + '_BladeDemon';
  moves.push({...up, name:'Blade Demon Ender ' + level, ladder, state:5, phases:[...list.map(([end,limb,hit,frames]) => strike(row + end,limb,hit,frames)), ...rise(level)]});
 }
 moves.push({...base, damage:4, levels:[2,3,4].map(level => 'Blade Demon Ender ' + level)});
 // the blows before a Web Cling, in the limb the row names
 const limbOf = row => String((row.events || []).find(e => /^Attack Active/.test(e.props?.Flags || ''))?.props['Bone Attachment 1']).replace('bind_','');
 for (const move of moves) if (/^Web Cling Ender/.test(move.name)) move.ladderPhases = (row,hit) => [strike(row.move, blow[limbOf(row)] ? limbOf(row) : 'right_elbow', hit, row.frames)];
 // Every level closes with a row without a number: she kicks them in the face, on the frame of her Air Fierce Kick
 for (const move of moves) if (/^Web Cling Ender/.test(move.name)) move.phases = [...move.phases,{row:'Sadira_End_WebCling_Final', clip:air + 'kick_hvy_r_01', velocityX:0}];
 // One line for the three punches that all end in the same Web Cling
 for (const letter of ['MP','FP']) moves.push({...named('Web Cling Ender (Quick)'), name:'Web Cling Ender (' + {MP:'Medium',FP:'Fierce'}[letter] + ')', input:[...QCB,letter]});

 // ---- Instinct ---- webs left in the air where she is, one at a time
 moves.push({followUp:true, movement:true, stance:'any', category:'Combat Tools', name:'Web Trap', input:['FPFK'], phases:[{clip:stand + 'bluff_r_01', clipFrames:[0,2], velocityX:0,
  projectiles:[{sprite:'trap', color:'#b9d4ff', frames:16, tick:1, angle:0, speed:0, offset:[0,.95], lifetime:260, damage:10, hit:{record:3, level:'mid', stun:54, recordStun:27, push:0}}]}]});

 // ---- Ultra ----
 const hits = [['01',special + 'airparry_r_01',0,32],['02',stand + 'punch_lt_r_01',0,5],['03',crouch + 'punch_hvy_r_01',3,21],['04',stand + 'kick_lt_r_01',0,7],['05',stand + 'kick_med_r_01',2,10],
  ['06',stand + 'punch_lt_r_01',0,17],['07',stand + 'punch_med_r_01',2,8],['08',stand + 'kick_close_med_r_01',1,8],['09',air + 'punch_lt_r_01',0,13],
  ['11',crouch + 'kick_lt_r_01',2,5],['12',special + 'blade_demon_r_03',0,24],['13',special + 'recluse_med_r_01',6,38],['14',stand + 'kick_lt_r_01',0,12],['15',air + 'punch_med_r_01',1,30],
  ['16',air + 'punch_lt_r_01',0,33],['17',special + 'recluse_hvy_r_01',6,25],['18',stand + 'kick_close_hvy_r_01',0,15],['19',special + 'blade_demon_strike_ender_r_03',0,39]];
 moves.push({name:'Ultra Combo', category:'Finishers', finish:'ultra', input:[...QCF,'PPP'], stance:'any', damage:1, hitStop:3,
  hit:{record:3, level:'mid', stun:90, recordStun:27, push:0}, phases:[
   ...hits.map(([row,clip,first,frames]) => ({row:'Sadira_Ult_Atk' + row, clip, clipFrames:[first,first + 200], frames, trim:true, velocityX:8, homing:true})),
   {row:'Sadira_Ult_Ender', clip:special + 'ultra_ender_r_01', velocityX:8, homing:true, travelFrames:38}]});

 profile.moves = moves;
 profile.cancelMinFrame = tuned.cancelMinFrame;
 profile.muteSounds = [...(profile.muteSounds || []), ...(tuned.muteSounds || [])];
 return profile;
};
