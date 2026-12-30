'use strict';
// Rash ("prince"): what the general importer (auto-profile.js) cannot read from his export. In KI (2013) his tongue, ball, run,
// carry throw and bike are driven by scripts; the frame counts, hits, sounds and clips below come from his own rows and his
// inputs from the game's own lists (princeinputmotions.xml, princecommandlist.xml).
// The ball, the bike jump, the run and the throw go the way his clips go ("path").
// Ours, not the game's: how fast and far the tongue and the ridden bike carry him, the input of Rash Bash, and which
// clip each Ultra and auto-double hit shows (those of the auto-doubles by the sound the row plays).
const stand = 'combat/basic/standing/', crouch = 'combat/basic/crouching/', air = 'combat/basic/jumping/', cmd = 'combat/commandattacks/',
 special = 'combat/specials/', hands = 'combat/throws/throwpickup_', bike = 'navigation/bike/';
const QCF = ['D','DF','F'], QCB = ['D','DB','B'], sizes = [['Lt','Quick','Q'],['Med','Medium','M'],['Hvy','Fierce','F']];
const BOOT = special + 'spikedbigboot_r_02', LINK = special + 'spikedbigboot_lnk_r_01', SHADOW_BOOT = special + 'spikedbigboot_shadow_r_01',
 RAM = special + 'ramhorns_r_02', SLAM = cmd + 'doublefistslam_r_01', FLIGHT = cmd + 'airtravel_', MANIAC = 'combat/enders/battlemaniac_r_01';
const DRIFT = {clip:'reactions/inair/airrecovery_r_01', clipFrames:[0,24], frames:40, trim:true, untilLanding:true, airborne:true, velocityX:0, state:6};   // Prince_Tongue_Recover
const free = {stance:'any', state:2, cancelFrom:[1]}, chain = {stance:'any', free:false, onHit:true};
const RUN = 9;   // the state the boot leaves him in: only a run comes out of it

module.exports = function prince(profile) {
 const moves = profile.moves.filter(move => !/^Standing Close|^Auto-Double (MP|MK|FP|FK)|^Shadow Big Boot( Counter)?$|^Dash$|Big Boot Linker/.test(move.name));
 const named = name => { const found = moves.find(move => move.name === name); if (!found) throw Error('Rash: no move named ' + name); return found; };
 const start = (row, clip, frames = 8) => ({row, clip, clipFrames:[0,4], frames, velocityX:0});

 // ---- Normals ---- the big boot of the air heavy kick, the crouching uppercut that launches, the two flip-outs
 named('Air Fierce Kick').clip = air + 'kick_hvy_r_02';
 Object.assign(named('Crouching Fierce Punch'),{hit:{record:26, level:'mid'}});
 for (const name of ['Crouching Quick Punch','Air Quick Punch']) named(name).flipOut = true;
 for (const name of ['Standing Quick Punch','Standing Quick Kick']) named(name).cancelFrom = [8];
 for (const name of ['Air Quick Punch','Air Quick Kick','Air Medium Punch','Air Medium Kick','Air Fierce Punch','Air Fierce Kick']) named(name).cancelFrom = [6];

 // ---- Battlemaniac ---- light punch or kick again and again: the light blow and three more, then the ram and the boot. The game's own combos have
 // the rows in this order, with the fist slam as the third blow on somebody who is in the air (it recaptures).
 const again = (n, letter, row, clip, after, more) => ({...chain, category:'Command Normals', name:'Battlemaniac ' + n + (letter === 'QK' ? ' (Kick)' : ''), input:[letter], after:letter === 'QK' ? [...after].reverse() : after, row, clip, ...more});
 const both = n => ['Battlemaniac ' + n,'Battlemaniac ' + n + ' (Kick)'], ram = {row:'Prince_Shdw_RamHorns', clip:RAM, hits:5}, begun = start('Prince_Shdw_RamHorns_Begin',RAM);
 const maniac = [];
 for (const letter of ['QP','QK']) {
  const lights = ['Standing Quick Punch','Standing Quick Kick'];
  const blow = n => ({phases:[{...(letter === 'QP' ? {row:'Prince_Spc_Autocombo_Punch' + n, clip:stand + (n === 2 ? 'punch_lt_r_02' : 'punch_lt_r_01')} : {row:'Prince_Spc_Autocombo_Kick' + n, clip:stand + 'kick_lt_r_01'}), velocityX:4, homing:true, travelFrames:8}]});
  maniac.push(again(2,letter,undefined,undefined,lights,{state:2, opener:true, cancelFrom:[1], ...blow('')}),
   again(3,letter,undefined,undefined,both(2),{state:4, cancelFrom:[2], ...blow(2)}),
   again(4,letter,undefined,undefined,[...both(3),...both('3 (Air)')],{state:4, cancelFrom:[4], ...blow(3)}),
   again('3 (Air)',letter,undefined,undefined,[...both(2),'(in the air)'],{state:4, cancelFrom:[2], phases:[{row:'Prince_Spc_Autocombo_Air', clip:SLAM, clipFrames:[8,33], frames:29, velocityX:3, homing:true, travelFrames:12}]}));
  // with a bar of meter the shadow moves follow, without one the plain finish
  const order = both(4);
  maniac.push(again(5,letter,undefined,undefined,order,{state:3, cancelFrom:[4], meterCost:1000, phases:[begun,{...ram, velocityX:5, homing:true, travelFrames:18}]}),
   again('Finish',letter,undefined,undefined,[...order,'(no meter)'],{category:'Enders', state:5, cancelFrom:[4], phases:[{row:'Prince_End_AutoCombo', clip:stand + 'punch_hvy_r_01', velocityX:3, homing:true, travelFrames:12}]}));
 }
 // ---- Rash Bash ---- the overhead that starts the combo system
 const bash = {name:'Rash Bash', category:'Command Normals', opener:true, input:['F','FP'], stance:'stand', state:2, cancelFrom:[8], phases:[{row:'Prince_Cmd_FistSlam', clip:SLAM, velocityX:1.5, homing:true, travelFrames:20}]};

 // ---- Run ---- forward, neutral, forward and hold; any move or a jump comes out of it, and it comes out of the boot
 const run = {name:'Run', category:'Command Normals', input:['F','F'], stance:'stand', dash:true, movement:true, phases:[
  {row:'Prince_Dsh_Fwd', clip:'navigation/standing/runf_r_01', clipFrames:[0,19], frames:20, trim:true, stride:96, homing:true},
  {row:'Prince_Run', clip:'navigation/standing/runf_r_01', clipFrames:[0,39], frames:40, trim:true, run:132, velocityX:6.4, homing:true},
  {row:'Prince_Run_End', clip:'navigation/standing/runf_skid_r_02', frames:25, trim:true, homing:true}]};
 moves.push(run, {...run, name:'Boot Run', stance:'any', free:false, onHit:true, cancelFrom:[RUN]});

 // ---- Wicked Tongue ---- a direction and all three punches, on the ground or in the air. It shoots out and he follows it: to
 // whoever it caught, or along the line. No damage; it eats projectiles for shadow meter.
 const lines = {F:['Towards','right','Forward',9,0], B:['Away','left','Back',-9,0], U:['Up','up','Up',0,9], UF:['Up_Towards','upright','Up-Forward',7,7], UB:['Up_Away','upleft','Up-Back',-7,7],
  D:['Down','down','Down',0,-9], DF:['Down_Towards','downright','Down-Forward',7,-7], DB:['Down_Away','downleft','Down-Back',-7,-7]};
 for (const [token,[row,file,label,x,y]] of Object.entries(lines)) for (const up of [false,true]) {
  const flat = !up && y < 0, line = flat ? {x:x && 9 * Math.sign(x), y:0} : {x,y}, off = up || line.y > 0, back = x < 0;
  const phases = [{row:'Prince_Cmd_Tongue_' + row, strike:'tongue vulnerable', ...(y ? {line:{x, y, length:flat ? x ? 2.2 : 1.5 : 4}} : {}), clip:cmd + 'wickedtongue_' + file + '_r_01', clipFrames:[0,60], frames:19, trim:true, ...(up ? {airborne:true, zip:{x:0,y:0}} : {velocityX:0})}];
  if (line.x || line.y) phases.push({row:'Prince_Cmd_Tongue_' + row + '_Pull_In', noTongue:'tongue vulnerable', clip:FLIGHT + file + '_r_01', clipFrames:[0,30], frames:off ? 16 : 18, trim:true, velocityX:0, airborne:off, zip:{...line, ...(back ? {} : {catch:true})}, state:off ? 6 : 8});
  if (off) phases.push(DRIFT);
  phases.push({row:'Prince_Cmd_Tongue_' + row, rowFrom:22, noTongue:'tongue vulnerable', clip:cmd + 'wickedtongue_' + file + '_r_01', clipFrames:[22,40], frames:off ? 6 : 11, trim:true, velocityX:0, state:8});
  moves.push({name:(up ? 'Air ' : '') + 'Wicked Tongue (' + label + ')', category:'Special Moves', input:[token,'PPP'], stance:up ? 'air' : 'any', airborne:up, keepOnLanding:true, cancelFrom:up ? [6] : [1], damage:1,
   hit:{record:3, level:'mid', stun:30, recordStun:27, push:0}, tongue:{frames:[10,23], reach:100, rise:0, gain:400}, active:[[12,19]], phases});
 }

 // five hits, the first four of which hold the opponent for the last
 const five = last => ({hit:last, strikes:[1,2,3,4,5].map(n => ({...(n < 5 ? {hit:{record:3, level:'mid', stun:40, recordStun:27, push:0}} : {})}))});

 // ---- Big Bad Boot ---- always launches; medium and heavy high enough to follow, and it runs on from a hit or a block
 for (const [size,name,letter] of sizes)
  moves.push({...free, state:RUN, category:'Special Moves', name:'Big Bad Boot (' + name + ')', input:[...QCF,letter + 'K'], hit:{record:{Lt:26,Med:27,Hvy:27}[size], level:'mid'}, phases:[{row:'Prince_Spc_BigBoot_' + size, clip:BOOT}]});
 const shadowBoot = [start('Prince_Shdw_BigBoot_Begin',SHADOW_BOOT), {row:'Prince_Shdw_BigBoot', clip:SHADOW_BOOT, frames:94, trim:true, clipFrames:[0,94], hits:5, velocityX:2.5, homing:true, travelFrames:20, state:RUN}];
 const boots = {invincible:[1,28], ...five({record:27, level:'mid'}), phases:shadowBoot};
 moves.push({...free, state:undefined, category:'Shadow Moves', name:'Shadow Big Boot', meterCost:1000, input:[...QCF,'KK'], ...boots});
 for (const [size,name,letter] of sizes.slice(0,2)) moves.push({...chain, category:'Linkers', name:'Big Boot Linker (' + name + ')', state:3, cancelFrom:[2,4], input:[...QCF,letter + 'K'],
  phases:[{row:'Prince_Lnk_BigBoot_' + size, clip:LINK, clipFrames:[0,77], frames:{Lt:35,Med:49}[size], trim:true, velocityX:2.2, homing:true}]});

 // ---- Battering Ram ---- his opener; medium and heavy cross two thirds of the screen
 for (const [size,name,letter] of sizes)
  moves.push({...free, opener:true, category:'Special Moves', name:'Battering Ram (' + name + ')', input:[...QCF,letter + 'P'], phases:[{row:'Prince_Spc_RamHorns_' + size, clip:RAM, ...(size === 'Lt' ? {} : {lunge:{speed:{Med:9,Hvy:10.5}[size], frames:18}})}]});
 for (const move of moves) { move.name = move.name.replace('Ram Horns','Battering Ram'); if (move.levels) move.levels = move.levels.map(name => name.replace('Ram Horns','Battering Ram')); }

 // ---- Wrecking Ball ---- rolled into a ball with one hit of armor, over them in an arc, and any air normal on the way down
 const BALL = {Lt:special + 'wreckingball_light_r_01', Med:special + 'wreckingball_med_r_01', Hvy:special + 'wreckingball_r_01'};
 const top = {Lt:30,Med:34,Hvy:40}, END = 56;
 const boxes = {hit:{offset:[0,.65], size:[1.15,1.5]}, hurt:{offset:[0,.6], size:[.9,1.2]}};   // on the ball (the export hangs them on his feet)
 const fall = {...DRIFT, row:'Prince_Spc_WreckingBall_Falling', velocityX:3};
 const way = (size, first, last, row, more) => ({row, rowFrom:first, clip:BALL[size], clipFrames:[first,64], frames:last - first, trim:true, path:true, boxes, velocityX:0, ...more});
 const land = {clip:'navigation/jumping/jump_start_r_01', clipFrames:[52,62], frames:10, trim:true, velocityX:0};
 for (const [size,name,letter] of sizes) for (const up of [false,true]) {
  const row = (up ? 'Prince_Jmp_Spc_WreckingBall_' : 'Prince_Spc_WreckingBall_') + size;
  moves.push({category:'Special Moves', name:(up ? 'Air ' : '') + 'Wrecking Ball (' + name + ')', input:[...QCB,letter + 'K'], ...(up ? {stance:'air', airborne:true, cancelFrom:[6]} : {...free, state:undefined}),
   keepOnLanding:true, armor:[1,top[size]], wallSplat:true, hit:size === (up ? 'Hvy' : 'Lt') ? {record:3, level:'mid', stun:30, recordStun:27} : {record:27, level:'mid'}, phases:[way(size,0,top[size],row), way(size,top[size],END,row,{state:6}), ...(up ? [fall] : []), land]});
 }
 // the shadow ball stays on them for its five hits, then goes on
 const roll = {clip:BALL.Hvy, clipFrames:[0,64], frames:29, trim:true, still:true, boxes, hits:5, velocityX:7, homing:20};
 const ball = [start('Prince_Shdw_WreckingBall_Begin',BALL.Hvy), {...roll, row:'Prince_Shdw_WreckingBall'}], onward = way('Hvy',29,END,'Prince_Shdw_WreckingBall',{state:6});
 moves.push({...free, state:undefined, category:'Shadow Moves', name:'Shadow Wrecking Ball', meterCost:1000, input:[...QCB,'KK'], keepOnLanding:true, wallSplat:true, armor:[1,36], ...five({record:27, level:'mid'}), phases:[...ball, onward, land]},
  {category:'Shadow Moves', name:'Air Shadow Wrecking Ball', stance:'air', airborne:true, cancelFrom:[6], meterCost:1000, input:[...QCB,'KK'], keepOnLanding:true, wallSplat:true, armor:[1,36], ...five({record:27, level:'mid'}), phases:[
   {...ball[0], row:'Prince_Jmp_Shdw_WreckingBall_Begin', airborne:true, zip:{x:0,y:0}}, {...roll, row:'Prince_Jmp_Shdw_WreckingBall', airborne:true, zip:{x:0,y:0}}, onward, fall, land]});
 // the ball that ends a combo rolls on after them
 for (const move of moves) if (/^Wrecking Ball Ender/.test(move.name)) move.keepOnLanding = true, move.phases = [...move.phases.map(phase => ({...phase, path:true, boxes, frames:END, trim:true})), land];

 // ---- Shadow enders ---- the boot (also the end of Battlemaniac) and the ball
 const shadowEnder = {...chain, category:'Enders', state:5, meterCost:1000, hit:{record:24, level:'mid'}};
 moves.push({...shadowEnder, name:'Shadow Big Boot Ender', cancelFrom:[2,3,4], input:[...QCF,'KK'], phases:shadowBoot.map(phase => ({...phase, state:5}))},
  {...shadowEnder, name:'Shadow Wrecking Ball Ender', keepOnLanding:true, cancelFrom:[2,3,4], wallSplat:true, input:[...QCB,'KK'], phases:[...ball, {...onward, row:undefined, rowFrom:undefined, state:5}, land]});
 for (const letter of ['QP','QK']) maniac.push(again(6,letter,undefined,undefined,both(5),{...shadowEnder, cancelFrom:[3], phases:shadowBoot.map(phase => ({...phase, state:5}))}));

 // ---- Medium and heavy auto-doubles ----
 for (const [letter,size,first,second] of [['MP','P_Med',stand + 'kick_med_r_01',crouch + 'punch_med_r_01'],['MK','K_Med',stand + 'kick_med_r_01',crouch + 'punch_med_r_01'],['FP','P_Hvy',crouch + 'kick_hvy_r_01',crouch + 'punch_hvy_r_01'],['FK','K_Hvy',crouch + 'kick_hvy_r_01',crouch + 'punch_hvy_r_01']])
  moves.push({...chain, category:'Normal Openers and Auto Double', name:'Auto-Double ' + letter, input:[letter], state:4, cancelFrom:[2,3], clipGuess:true, phases:[
   {row:'Prince_AutoDbl_' + size, clip:first, clipFrames:[0,60], frames:/Med/.test(size) ? 14 : 19, trim:true}, {row:'Prince_AutoDbl_' + size + '_Atk2', clip:second, clipFrames:[/Med/.test(size) ? 2 : 1,60], frames:/Med/.test(size) ? 29 : 32, trim:true}]});

 // ---- Throw ---- he picks them up, walks them about and throws them with any button (Prince_GA_Walk, GA_Throw_End)
 const attempt = hands + 'attempt_r_01', idle = {row:'Prince_GA_Idle', clip:hands + 'idle_r_01_ga', clipFrames:[0,39], frames:40, trim:true, velocityX:0, walk:{row:'Prince_GA_Walk', clip:hands + 'walkf_r_01_ga', clipFrames:[0,59], frames:60, trim:true}};
 for (const [token,label,swap] of [['F','Throw'],['B','Back Throw',true]]) {
  moves.push({movement:true, category:'Combat Tools', name:label, input:[token,'QPQK'], stance:'stand', throw:{frames:[5,6], reach:14}, into:label + ' Carry', phases:[{row:'Prince_Cmd_Throw' + token, clip:attempt, clipFrames:[0,29], frames:swap ? 25 : 30, trim:true, velocityX:0}]},
   {movement:true, category:'Combat Tools', name:label + ' Carry', followUp:true, stance:'any', input:[token,'QPQK'], into:label + ' Toss', hold:{distance:10, height:66, rise:[8,24], walk:497, go:true, ...(swap ? {swap:[8,24]} : {})},
    phases:[{row:'Prince_GA_Throw' + token, clip:hands + 'grab_r_01_ga', clipFrames:[0,27], frames:28, trim:true, velocityX:0}, idle, idle]},
   {category:'Combat Tools', name:label + ' Toss', followUp:true, stance:'any', input:[token,'QPQK'], damage:swap ? 40 : 45, active:[[7,9]], unblockable:true, recapture:true, hit:{record:27, level:'mid'}, thrown:{gain:60, launch:true, guess:!!swap}, hold:{distance:10, height:66, until:6},
    phases:[{row:'Prince_GA_Throw_End', clip:hands + 'throw_r_01_ga', clipFrames:[0,59], frames:44, trim:true, path:true, velocityX:0}]});
 }

 // ---- Instinct ---- the Speeder Bike: it races in from behind on its own, staggers who it meets, and takes him along when it
 // reaches him on the ground, whatever he is doing. Back slows it, up jumps off, and he bounces off whoever he runs over.
 const engine = [['Play_Rash_Bike_JumpOn_Mech',1],['Play_Rash_Bike_JumpOn_Mvmt',1]];
 const riding = {row:'Prince_Ride_Bike', clip:bike + 'bike_riding_r_01', clipFrames:[0,19], frames:20, trim:true, velocityX:8.5, homing:false, ride:{slow:.35, off:'Bike Jump', bounce:'Bike Bounce'}};
 const mount = {row:'Prince_Mount_Bike', clip:bike + 'mountbike_r_01', frames:20, velocityX:4, homing:false, cues:engine};
 const ride = {followUp:true, category:'Combat Tools', stance:'any', input:['FPFK'], damage:12, stagger:90, recapture:true, hit:{record:3, level:'mid', stun:54, recordStun:27, push:0}};
 const stop = {row:'Prince_Decelerate_Bike', clip:bike + 'bike_decelerate_r_01', frames:38, trim:true, clipFrames:[0,38], velocityX:3, homing:false, travelFrames:22};
 const off = {row:'Prince_Spc_Jmp_Bike_Hit', clip:FLIGHT + 'up_r_01', clipFrames:[0,30], frames:12, trim:true, airborne:true, velocityX:0, zip:{x:-1.5,y:8}, state:6}, drift = DRIFT;
 moves.push({followUp:true, movement:true, category:'Combat Tools', stance:'any', input:['FPFK'], name:'Bike Assist', phases:[{clip:stand + 'bluff_r_01', clipFrames:[0,2], velocityX:0, projectiles:[
   {part:{row:'Prince_Ride_Bike', clip:bike + 'bike_riding_r_01', clipFrames:[0,19], frames:20, only:'prince_speeder', cues:[['Play_Rash_Bike_Ride_Engine_1Shot',1]]}, tick:1, angle:0, speed:8.5, offset:[-3.2,0], lifetime:110, damage:12,
    loop:true, pierce:true, sound:true, mount:'Speeder Bike', stagger:90, recapture:true, hit:{record:3, level:'mid', stun:54, recordStun:27, block:37, push:0}}]}]},
  {...ride, name:'Speeder Bike', phases:[mount,riding,riding,riding,riding,riding,stop]},
  {followUp:true, movement:true, category:'Combat Tools', stance:'any', input:['FPFK'], name:'Bike Bounce', phases:[off,drift]},
  {...ride, name:'Bike Jump', phases:[{...off, row:'Prince_Jmp_Bike', clip:bike + 'bike_jump_r_01', clipFrames:[0,50], frames:46, zip:undefined, path:true},drift]});

 // ---- Ultra ---- his 21 blows and the double fist
 const blows = [[stand + 'punch_hvy_r_01',2,25],[RAM,0,32],[crouch + 'kick_hvy_r_01',0,19],[SLAM,0,36],[stand + 'punch_lt_r_01',0,11],[crouch + 'punch_med_r_01',0,12],[BALL.Med,4,30],[crouch + 'punch_hvy_r_01',0,19],[stand + 'punch_lt_r_02',0,13],
  [stand + 'kick_lt_r_01',0,13],[stand + 'punch_med_r_01',2,13],[crouch + 'kick_med_r_01',0,15],[stand + 'kick_hvy_r_01',0,25],[crouch + 'kick_hvy_r_01',0,19],[crouch + 'kick_lt_r_01',0,9],[RAM,0,32],[stand + 'kick_med_r_01',1,19],[SLAM,8,29],[stand + 'punch_med_r_01',2,13],[stand + 'punch_lt_r_01',0,10],[BOOT,0,45]];
 moves.push({name:'Ultra Combo', category:'Finishers', finish:'ultra', input:[...QCF,'PPP'], stance:'any', damage:1, hitStop:3, hit:{record:3, level:'mid', stun:90, recordStun:27, push:0}, phases:[
  ...blows.map(([clip,first,frames],n) => ({row:'Prince_Ult_Atk' + String(n + 1).padStart(2,'0'), clip, clipFrames:[first,first + 200], frames, trim:true, velocityX:8, homing:true})),
  {row:'Prince_Ult_Ender', clip:MANIAC, frames:69, velocityX:8, homing:true, travelFrames:25}]});

 profile.moves = [...maniac, bash, ...moves];
 profile.lightIntensity = 2; // his skin is a dark olive that the 2013 stages light up
 profile.muteSounds = [...(profile.muteSounds || []), 'Play_Rash_Bike_Ride_Engine', 'Play_Rash_Bike_Ride_Engine_1Shot', 'Play_Rash_Tongue_Pull_Player'];
 // ---- Combo breaker ---- a boot in the face (Prince_CB_BigBoot has no box of its own, so modern.js passes it by)
 const shared = profile.shared;
 profile.shared = made => {
  const done = shared(made), breaker = done.moves.find(move => move.role === 'breaker');
  if (breaker) Object.assign(breaker,{invincible:[1,33], phases:[{row:'Prince_CB_BigBoot', clip:BOOT, clipFrames:[0,45], frames:33, trim:true, velocityX:0}]});
  return done;
 };
 return profile;
};
