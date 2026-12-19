// Standalone sprite-pack inputs and poses on the shared native match controller.
(function(){
 'use strict';
 const buttons={QP:1,MP:2,FP:4,QK:8,MK:16,FK:32};
 // Two-button tokens (KI 2013 shadow moves): any two punches or any two kicks pressed together.
 const pairs={PP:7,KK:56};
 const isButton=token=>Object.hasOwn(buttons,token)||Object.hasOwn(pairs,token);
 const directions={U:64,UF:576,F:512,DF:640,D:128,DB:384,B:256,UB:320};
 const poseNames=['walk','back','crouch','jump','jumpForward','jumpBack','hit','block','crouchHit','crouchBlock','taunt'];
 function load(data,model){
  const entries=model.entries,collision=model.collision;
  const bad=(detail='')=>{throw Error('Invalid standalone fighter move data'+(detail?'. '+detail:''));};
  if(data?.version!==1||!Array.isArray(data.moves)||!entries?.get('main:0:0')?.frames.length||!collision)bad();
  for(const [frame,boxes] of Object.entries(collision)){
   const valid=kind=>Array.isArray(boxes?.[kind])&&boxes[kind].every(box=>Array.isArray(box)&&box.length===4&&box.every(Number.isFinite)&&box[2]>0&&box[3]>0);
   if(!valid('hit')||!valid('hurt'))throw Error('Invalid standalone collision rectangles at '+frame);
  }
  const actions=new Map([...entries].filter(([,entry])=>Number.isInteger(entry.airAction)).map(([key,entry])=>[entry.airAction,key]));
  const animationFor=value=>Number.isInteger(value)?actions.get(value):value;
  const poses={};
  for(const name of poseNames){
   const value=data.poses?.[name];
   if(value===undefined)continue;
   const animation=animationFor(value);
   if(!entries.has(animation))bad('Unknown '+name+' pose '+value);
   poses[name]=animation;
  }
  const lengths=new Map([...entries].map(([key,entry])=>[key,entry.frames.length]));
  // reactions: [{anim, frames [from, to], action, ids?, loop?}] - the fighter's clip for a range of one of KI2 Jago's
  // reaction animations (+34), whose reaction scripts standalone fighters run.
  const reactions=(data.reactions||[]).map((r,index)=>{
   const key=animationFor(r?.action);
   if(!Number.isInteger(r?.anim)||!Array.isArray(r.frames)||r.frames.length!==2||!r.frames.every(Number.isInteger)||r.frames[0]>r.frames[1]||!lengths.get(key))bad('Reaction '+(index+1)+' is invalid.');
   if(r.ids!==undefined&&!(Array.isArray(r.ids)&&r.ids.every(Number.isInteger)))bad('Reaction '+(index+1)+' ids must be integers.');
   return Object.freeze({anim:r.anim,from:r.frames[0],to:r.frames[1],key,ids:r.ids?Object.freeze([...r.ids]):null,loop:r.loop===true});
  });
  const commands=new Set();
  const moves=data.moves.map((move,index)=>{
   const animation=animationFor(move?.action??move?.animation);
   const reject=detail=>bad('Move '+(index+1)+': '+detail);
   if(!lengths.get(animation))reject('unknown AIR action or animation.');
   const sourcePhases=move.phases??[{action:move.action??move.animation,state:move.state}];
   if(!Array.isArray(sourcePhases)||!sourcePhases.length||sourcePhases.length>16)reject('invalid action sequence.');
   let length=0;
   const phases=sourcePhases.map(phase=>{
    const key=animationFor(phase?.action),count=lengths.get(key),velocityX=phase?.velocityX??0;
    if(!count||!Number.isFinite(velocityX)||Math.abs(velocityX)>64)reject('invalid action or velocity in sequence.');
    const start=length;
    length+=count;
    const projectiles=(phase.projectiles??[]).map(shot=>{
     const animation=animationFor(shot.action),frames=lengths.get(animation);
     const pair=value=>Array.isArray(value)&&value.length===2&&value.every(Number.isFinite);
     if(!frames||!Number.isInteger(shot.tick)||shot.tick<1||shot.tick>count||!pair(shot.velocity)||!pair(shot.offset)
        ||!Number.isInteger(shot.lifetime)||shot.lifetime<1||shot.lifetime>3600||!Number.isInteger(shot.damage)||shot.damage<1||shot.damage>120)reject('invalid projectile.');
     return {...shot,hit:validHit(shot.hit,reject),animation,frames,soundAction:entries.get(key).airAction};
    });
    if(phase.jump!==undefined&&!['forward','up','back'].includes(phase.jump))reject('jump must be forward, up or back.');
    if(phase.fall!==undefined&&!(Number.isFinite(phase.fall)&&phase.fall>0&&phase.fall<=32))reject('fall must be a speed above 0 (up to 32).');
    if(phase.homing!==undefined&&phase.homing!==true&&!(Number.isFinite(phase.homing)&&phase.homing>=0&&phase.homing<=256))reject('homing must be true or a stopping distance.');
    if(phase.fallAfter!==undefined&&!(Number.isInteger(phase.fallAfter)&&phase.fallAfter>=0&&phase.fallAfter<count))reject('fallAfter must be a frame of the phase.');
    return {key,start,end:length,velocityX,projectiles,jump:phase.jump,stopOnHit:phase.stopOnHit===true,endOnHit:phase.endOnHit===true,fall:phase.fall,fallAfter:phase.fallAfter??0,homing:phase.homing===true||Number.isFinite(phase.homing)?phase.homing:false,untilLanding:phase.untilLanding===true,onHitOnly:phase.onHitOnly===true,travelFrames:Number.isInteger(phase.travelFrames)&&phase.travelFrames>0?phase.travelFrames:Infinity,state:Number.isInteger(phase.state)?phase.state:undefined,soundAction:entries.get(key).airAction};
   });
   if(phases[0].key!==animation)reject('sequence must start with the move action.');
   if(typeof move.name!=='string'||!move.name.trim()||!Number.isInteger(move.damage)||move.damage<1||move.damage>120
      ||!Array.isArray(move.input)||!(isButton(move.input.at(-1))||move.airJump===true&&Object.hasOwn(directions,move.input.at(-1)))
      ||!move.input.slice(0,-1).every(token=>Object.hasOwn(directions,token))||move.input.length>9)reject('expected a name, damage and an input.');
   const stance=move.stance??'any';
   if(!['any','stand','crouch','air'].includes(stance))reject('unknown stance.');
   const maxDistance=move.maxDistance??Infinity;
   if(move.maxDistance!=null&&(!Number.isFinite(maxDistance)||maxDistance<0||maxDistance>1024))reject('invalid maxDistance.');
   const cancel=move.cancel??null;
   if(cancel&&(!Number.isInteger(cancel.state)||!Number.isInteger(cancel.minFrame)||cancel.minFrame<1))reject('invalid follow-up timing.');
   // followUp moves only start from a projectile that connects (shot.onHit); movement moves need no hitbox.
   const followUp=move.followUp===true,movement=move.movement===true;
   const command=stance+' '+maxDistance+' '+(cancel?cancel.state+'/'+cancel.minFrame+(cancel.onHit?'/hit':''):'free')+' '+move.input.join(' ');
   if(!followUp&&commands.has(command))reject('duplicate input.');
   if(!followUp)commands.add(command);
   let active=move.active;
   if(active===undefined){
    const ticks=[];
    for(const phase of phases)for(let tick=1;tick<=phase.end-phase.start;tick++)
     if(collision[phase.key+'/'+tick]?.hit.length)ticks.push(phase.start+tick);
    if(!ticks.length&&!movement&&!phases.some(phase=>phase.projectiles.length))reject('the action needs a Clsn1 hitbox or a projectile.');
    active=ticks.length?[[ticks[0],ticks.at(-1)]]:[];
   }
   if(!Array.isArray(active)||(!active.length&&!movement&&!phases.some(phase=>phase.projectiles.length)))reject('expected active frame ranges.');
   let last=0;
   for(const range of active){
    if(!Array.isArray(range)||range.length!==2||!range.every(Number.isInteger)||range[0]<=last||range[0]>range[1]||range[1]>length)reject('active frames must be ordered and within the animation.');
    last=range[1];
   }
   const hit=validHit(move.hit,reject);
   const meterCost=move.meterCost??0;
   if(!Number.isFinite(meterCost)||meterCost<0)reject('meterCost must be a number of meter units from 0.');
   return {meterCost,meterGain:validGain(move.meterGain,reject),name:move.name,input:move.input,animation,damage:move.damage,hit,active,length,stance,maxDistance,phases,cancel,followUp,keepOnLanding:move.keepOnLanding===true,
    airJump:move.airJump===true,ignoresComboCap:move.ignoresComboCap===true,juggleEnd:move.juggleEnd===true,kv:validKV(move.kv,reject),
    soundAction:entries.get(animation).airAction};
  }).sort((a,b)=>b.input.length-a.input.length||Number(Object.hasOwn(pairs,b.input.at(-1)))-Number(Object.hasOwn(pairs,a.input.at(-1)))||Number(a.stance==='any')-Number(b.stance==='any')||a.maxDistance-b.maxDistance);
  // A projectile's onHit names the followUp move its owner switches to when it connects.
  for(const move of moves)for(const phase of move.phases)for(const shot of phase.projectiles)if(shot.onHit!==undefined){
   shot.followUp=moves.find(other=>other.followUp&&other.name===shot.onHit);
   if(!shot.followUp)bad(move.name+': no follow-up move named '+shot.onHit);
  }
  // meter: {name, bars, size}: the KI2 super meter (192 at full) read as bars*size units; moves spend meterCost and
  // gain meterGain ({hit, block, use}), or meterGainDefaults; meterGainOnDamage units per health point lost.
  const meter=data.meter===undefined?null:data.meter;
  if(meter!==null&&(typeof meter!=='object'||!Number.isInteger(meter.bars)||meter.bars<1||meter.bars>9||!Number.isFinite(meter.size)||meter.size<=0))bad('meter needs whole bars (1-9) and a size above 0.');
  const meterDefaults=validGain(data.meterGainDefaults,detail=>bad('meterGainDefaults: '+detail));
  const damageGain=data.meterGainOnDamage??0;
  if(!Number.isFinite(damageGain)||damageGain<0)bad('meterGainOnDamage must be a number from 0.');
  const total=meter?meter.bars*meter.size:192;
  for(const move of moves)if(move.meterCost>total)bad(move.name+': meterCost is more than a full meter.');
  return {moves,poses,reactions,lengths,collision,meter:Object.freeze({name:meter?.name??'Super',bars:meter?.bars??2,total,
   defaults:meterDefaults,damageGain})};
 }
 function validGain(gain,reject){
  if(gain===undefined)return undefined;
  if(!gain||typeof gain!=='object'||!['hit','block','use'].every(key=>gain[key]===undefined||Number.isFinite(gain[key])&&gain[key]>=0))reject('meterGain needs hit, block or use amounts from 0.');
  return Object.freeze({hit:gain.hit??0,block:gain.block??0,use:gain.use??0});
 }
 // The fighter's meter in its own units, kept in the KI2 super meter byte (-0x1FB, 192 = full) so the HUD, training
 // refills and every native gain still apply; a remainder below one byte step is carried on the actor.
 function meterUnits(actor){
  const total=actor.customFighter.meter.total;
  return Math.min(total,actor.read(-0x1FB)*total/192+(actor.customMeterRest||0));
 }
 function addMeter(actor,units){
  const pack=actor.customFighter;
  if(!pack||!units||actor.definition.game!==2)return;
  const total=pack.meter.total,value=Math.max(0,Math.min(total,meterUnits(actor)+units));
  const level=Math.min(192,Math.floor(value*192/total+1e-9));
  actor.write(-0x1FB,1,level);
  actor.customMeterRest=level>=192?0:value-level*total/192;
 }
 function canAfford(actor,move){return !move.meterCost||meterUnits(actor)+1e-6>=move.meterCost;}
 function spend(actor,move){
  if(move.meterCost)addMeter(actor,-move.meterCost);
  addMeter(actor,(move.meterGain??actor.customFighter.meter.defaults)?.use??0);
 }
 // A custom strike that connects: the attacker's meter gain for a hit or a block.
 function contact(attacker,move,blocked){
  const pack=attacker.customFighter;
  if(!pack||!move)return;
  const gain=move.meterGain??pack.meter.defaults;
  if(gain)addMeter(attacker,blocked?gain.block:gain.hit);
 }
 // move.hit: {record (base hit record id), level mid|low|overhead, stun and recordStun (frames)}.
 // kv: the KI (2013) combo meter a hit fills ({ground, air}, out of 100: a full meter ends the combo).
function validKV(kv,reject){
 if(kv===undefined)return undefined;
 if(!kv||![kv.ground,kv.air].every(v=>Number.isFinite(v)&&v>=0&&v<=100))reject('kv must be {ground, air} from 0 to 100.');
 return Object.freeze({ground:kv.ground,air:kv.air});
}
function validHit(hit,reject){
  if(hit===undefined)return undefined;
  if(!hit||typeof hit!=='object'||!Number.isInteger(hit.record)||hit.record<0||hit.record>255||!['mid','low','overhead'].includes(hit.level??'mid')
     ||(hit.stun!==undefined&&!(Number.isInteger(hit.stun)&&hit.stun>0&&hit.stun<=600&&Number.isInteger(hit.recordStun)&&hit.recordStun>0)))reject('invalid hit properties.');
  if(hit.push!==undefined&&!(Number.isFinite(hit.push)&&hit.push>=0&&hit.push<=4))reject('invalid hit push.');
  return Object.freeze({record:hit.record,level:hit.level??'mid',stun:hit.stun,recordStun:hit.recordStun,push:hit.push});
 }
 function matches(input,history,flip){
  const now=history.at(0),facing=wanted=>flip?(wanted&192)|((wanted&256)<<1)|((wanted&512)>>1):wanted;
  let age=0;
  // A final direction (an air jump's input) triggers on the frame up is pressed again: that exact direction now, up
  // released the frame before.
  if(Object.hasOwn(directions,input.at(-1))){
   const before=history.at(1);
   if(now===null||(now&960)!==facing(directions[input.at(-1)])||before!==null&&before!==undefined&&(before&64))return false;
   age=1;
  }else if(Object.hasOwn(pairs,input.at(-1))){
   // Two of the group: one newly pressed now, the other now or up to 3 frames before.
   const group=pairs[input.at(-1)],count=mask=>(mask&1)+(mask>>1&1)+(mask>>2&1)+(mask>>3&1)+(mask>>4&1)+(mask>>5&1);
   if(now===null||!((now>>>16)&group))return false;
   let pressed=0;
   for(let back=0;back<=3;back++){const entry=history.at(back);if(entry===null||entry===undefined)break;pressed|=(entry>>>16)&group;}
   if(count(pressed)<2)return false;
  }else if(now===null||!((now>>>16)&buttons[input.at(-1)]))return false;
  for(let index=input.length-2;index>=0;index--){
   const wanted=facing(directions[input[index]]);
   while(age<=20&&history.at(age)!==null&&(history.at(age)&960)!==wanted)age++;
   if(age>20||history.at(age)===null)return false;
   age++;
  }
  return true;
 }
 function end(actor){
  if(!actor.customAttack)return;
  delete actor.customAttack;
  actor.write(0x2C,1,actor.read(0x2C)&~4);
 }
 function input(world,side,context,forced){
  const actor=world.actors[side],pack=actor.customFighter;
  const airborne=(actor.read(0x98,4)|0)>0;
  // Native fighters crouch through their move table, which standalone fighters skip: holding down on the
  // ground sets the crouch flag here, so they stop walking, guard low and use the crouch pose and hurtboxes.
  const crouching=!airborne&&!forced&&!!(world.held[side]&128)&&!context.roundTransition&&!context.finisher;
  if(!!(actor.read(0x2C)&1)!==crouching&&!(actor.read(0x2C)&2))actor.write(0x2C,1,crouching?actor.read(0x2C)|1:actor.read(0x2C)&~1);
  if(actor.customAttack?.jumped&&airborne)actor.customAttack.airborne=true;
  // airJump moves (a double jump): one per time in the air.
  if(!airborne)actor.customAirJumped=false;
  // keepOnLanding: an air move that carries on along the ground once it lands (its later phases).
  if(actor.customAttack?.airborne&&!airborne&&actor.customAttack.move.keepOnLanding)actor.customAttack.airborne=false;
  if(actor.customAttack&&(forced||(actor.read(0x2C)&24)||!actor.read(0x54,2)||context.movementLocked
     ||context.roundTransition||context.finisher||(actor.customAttack.airborne&&!airborne)
     ||actor.customAttack.frame>=actor.customAttack.move.length))end(actor);
  if(forced||!world.combatEnabled||(!world.training&&world.match.phase!=='fight')||context.movementLocked
     ||context.roundTransition||context.finisher||world.sceneState.inputLock||!actor.read(0x54,2)
     ||(!actor.customAttack&&actor.read(0x2C)&(airborne?28:30))){
   if(actor.customAttack)actor.customAttack.frame++;
   return;
  }
  const current=actor.customAttack,phase=current?.move.phases.find(phase=>current.frame<=phase.end);
  const stance=airborne?'air':(world.held[side]&128)||current?.move.stance==='crouch'?'crouch':'stand';
  const gap=context.fighterDistance/256-KINativeBodies.width(actor)-KINativeBodies.width(world.actors[side^1]);
  const chain=KINativeInputControl.easyChain(actor,world.actors[side^1],context);
  const freeCancel=chain&&(!current||actor.easyComboContact===current);
  const move=pack.moves.find(move=>!move.followUp&&(move.stance===stance||!airborne&&move.stance==='any')
   &&(freeCancel||(current?move.cancel&&move.cancel.state===phase?.state&&current.frame-phase.start+1>=move.cancel.minFrame
     &&(!move.cancel.onHit||current.hit||current.landed.size>0):!move.cancel))
   &&gap<move.maxDistance&&(!move.airJump||(!context.noJump&&!actor.customAirJumped))&&canAfford(actor,move)&&matches(move.input,world.histories[side],!!(actor.read(0x24)&128)));
  if(!move&&current&&upgrade(world,side,actor,current,stance,gap))return;
  if(!move){if(current)current.frame++;return;}
  world.pool.clear(side);
  if(!airborne){
   actor.script=0;
   actor.timer=0;
   actor.ended=false;
   actor.write(0x60,4,0);
  }
  actor.write(0x8A,2,0);
  actor.write(0x2C,1,airborne?(actor.read(0x2C)|4):4);
  delete actor.customTaunt;
  actor.customAttack={move,frame:1,airborne,landed:new Set(),route:current?phase?.state:null};
  spend(actor,move);
  if(move.airJump)actor.customAirJumped=true;
 }
 // A two-button press split over a few frames: the first button starts the one-button move, so for its first 3 frames
 // a PP/KK move with the same motion and route (and the meter for it) replaces it, as if it had started instead.
 function upgrade(world,side,actor,current,stance,gap){
  const first=current.move,token=first.input.at(-1);
  if(current.frame>3||current.landed.size||current.upgraded||!Object.hasOwn(buttons,token))return false;
  const pair=buttons[token]&7?'PP':'KK',motion=first.input.slice(0,-1).join(' ');
  const airborne=(actor.read(0x98,4)|0)>0;
  const move=actor.customFighter.moves.find(move=>!move.followUp&&move.input.at(-1)===pair&&move.input.slice(0,-1).join(' ')===motion
   &&(move.stance===stance||!airborne&&move.stance==='any')&&(move.cancel?.state??null)===(current.route??null)
   &&gap<move.maxDistance&&(first.meterCost?meterUnits(actor)+first.meterCost:meterUnits(actor))+1e-6>=move.meterCost
   &&matches(move.input,world.histories[side],!!(actor.read(0x24)&128)));
  if(!move)return false;
  if(first.meterCost)addMeter(actor,first.meterCost);
  actor.customAttack={move,frame:1,airborne:current.airborne,landed:new Set(),route:current.route,upgraded:true};
  spend(actor,move);
  return true;
 }
 // Start a move without input: a projectile's follow-up once it connects.
 function begin(world,side,move){
  const actor=world.actors[side],airborne=(actor.read(0x98,4)|0)>0;
  if(!airborne){actor.script=0;actor.timer=0;actor.ended=false;actor.write(0x60,4,0);}
  world.pool.clear(side);
  actor.write(0x8A,2,0);
  actor.write(0x2C,1,airborne?(actor.read(0x2C)|4):4);
  actor.customAttack={move,frame:1,airborne,landed:new Set(),hit:true};
  if(move.airJump)actor.customAirJumped=true;
 }
 // A phase's jump: the native source jump on the ground, or the same launch speeds again in the air.
 function jump(world,side,direction){
  if(world.options.modifiers?.noJump)return;
  const actor=world.actors[side],opponent=world.actors[side^1],attack=actor.customAttack;
  const difference=(opponent.read(0x68,4)-actor.read(0x68,4))|0,toward=difference>=0?512:256,away=toward^768;
  const held=64|(direction==='forward'?toward:direction==='back'?away:0);
  if(!(actor.read(0x98,4)|0)){
   const flags=actor.read(0x2C);
   actor.write(0x2C,1,0);
   if(!KINativeLocomotion.jump(actor,opponent,held,world.context(side))){actor.write(0x2C,1,flags);return;}
  }else{
   const image=actor.definition.image,base=image.u32(0x8802FC94+actor.definition.type*4);
   const entry=base+(direction==='forward'?16:direction==='back'?24:8);
   actor.write(0x10,4,(image.u16(entry+2)<<16)>>16);actor.write(0x3C,2,(image.u16(entry+4)<<16)>>16);actor.write(0x28,2,image.u16(entry));
  }
  actor.write(0x2C,1,actor.read(0x2C)|4);
  attack.jumped=true;
 }
 function pose(actor,tick){
  const pack=actor.customFighter,attack=actor.customAttack;
  if(attack){
   const phase=attack.move.phases.find(phase=>attack.frame<=phase.end);
   return {key:phase.key,frame:attack.frame-phase.start,phase};
  }
  const flags=actor.read(0x2C),walk=actor.read(0x34,2)===1;
  if(actor.customTaunt!=null){
   const key=pack.poses.taunt,frame=1+Math.max(0,tick-actor.customTaunt);
   if(key&&frame<=pack.lengths.get(key)&&!(flags&31)&&!walk&&actor.read(0x54,2)&&!actor.read(0x98,4))return {key,frame};
   delete actor.customTaunt;
  }
  // A running reaction (or its get-up) shows the clip mapped to Jago's current reaction animation, timed by his frame.
  const anim=actor.read(0x34,2),jagoFrame=actor.read(0x14,2);
  if((flags&16||anim===15)&&!(flags&8)&&pack.reactions?.length){
   const matches=pack.reactions.filter(r=>r.anim===anim&&(!r.ids||r.ids.includes(actor.sourceReactionId)));
   const r=matches.find(r=>jagoFrame>=r.from&&jagoFrame<=r.to)||matches.find(r=>jagoFrame<r.from)||matches.at(-1);
   if(r){
    const length=pack.lengths.get(r.key);
    if(actor.customPose?.key!==r.key)actor.customPose={key:r.key,start:tick,shown:0,tick};
    const pose=actor.customPose;
    const reaction=pack.reactions.indexOf(r);
    if(r.loop)return {key:r.key,frame:1+Math.max(0,tick-pose.start)%length,reaction};
    // Jago's art steps between a few key frames; the clip eases toward his current one (a third of the gap per tick).
    const target=Math.min(1,Math.max(0,(jagoFrame-r.from)/Math.max(1,r.to-r.from)))*(length-1);
    if(pose.tick!==tick){const gap=target-pose.shown;pose.shown+=Math.sign(gap)*Math.min(Math.abs(gap),Math.max(1,Math.abs(gap)/3));pose.tick=tick;}
    return {key:r.key,frame:1+Math.round(pose.shown),reaction};
   }
  }
  const low=flags&1&&!actor.read(0x98,4);
  const kind=flags&16?(low&&pack.poses.crouchHit?'crouchHit':'hit'):flags&8?(low&&pack.poses.crouchBlock?'crouchBlock':'block'):actor.read(0x98,4)?'jump':flags&1?'crouch':
   walk?(actor.read(0x38,2)===0?'idle':actor.customWalkingBack?'back':'walk'):'idle';
  // A jump shows its direction's clip: the horizontal jump speed (+28) against the sign of the source fighter's forward
  // jump entry (jump table KI1 88033AB4 / KI2 8802FC94, +16), so it follows the jump the fighter is really making.
  let pick=kind;
  if(kind==='jump'){
   const speed=(actor.read(0x28,2)<<16)>>16,{image,game,type}=actor.definition;
   if(speed){const forward=(image.u16(image.u32((game===1?0x88033AB4:0x8802FC94)+type*4)+16)<<16)>>16;pick=Math.sign(speed)===Math.sign(forward)?'jumpForward':'jumpBack';}
  }
  const key=pack.poses[pick]||pack.poses[kind]||(kind==='back'&&pack.poses.walk)||'main:0:0';
  const length=pack.lengths.get(key);
  if(actor.customPose?.key!==key)actor.customPose={key,start:tick};
  const elapsed=Math.max(0,tick-actor.customPose.start);
  const frame=kind!=='crouch'&&kind!=='walk'&&kind!=='back'&&kind!=='idle'?Math.min(length-1,elapsed):elapsed%length;
  return {key,frame:1+frame};
 }
 function advance(world){
  for(const actor of world.actors.slice(0,2)){
   const pack=actor.customFighter;
   if(!pack?.meter.damageGain)continue;
   const health=actor.read(0x54,2);
   if(actor.customMeterHealth!==undefined&&health<actor.customMeterHealth)addMeter(actor,(actor.customMeterHealth-health)*pack.meter.damageGain);
   actor.customMeterHealth=health;
  }
  for(const shot of world.customShots){
   shot.age++;
   shot.x+=shot.dx;shot.z+=shot.dz;shot.y+=shot.dy;
  }
  for(const shot of world.customShots){
   if(!shot.spent||!shot.spec.followUp||shot.followed)continue;
   shot.followed=true;
   const owner=world.actors[shot.side];
   if(owner.read(0x54,2)&&!(owner.read(0x2C)&24)&&(!owner.customAttack||owner.customAttack===shot.attack))begin(world,shot.side,shot.spec.followUp);
  }
  world.customShots=world.customShots.filter(shot=>!shot.spent&&shot.age<shot.spec.lifetime&&shot.y>0);
  for(let side=0;side<2;side++){
   const actor=world.actors[side];
   if(!actor.customFighter)continue;
   // untilLanding: an air phase (a dive) that lasts until the fighter lands. While airborne it holds on its last active
   // frame (so the attack stays live however long the drop), and on touchdown it gives way to the next phase (the
   // landing). endOnHit still ends it early (released).
   {const attack=actor.customAttack,phases=attack?.move.phases,airborne=(actor.read(0x98,4)|0)>0;
    // onHitOnly: a phase (a jump after a launcher) that only plays if the move connected; otherwise the move ends there.
    if(phases&&phases.find(phase=>attack.frame<=phase.end)?.onHitOnly&&!attack.landed.size)end(actor);
    else if(phases){
     const index=phases.findIndex(phase=>attack.frame<=phase.end),phase=phases[index],dive=phase?.untilLanding?phase:phases[(index<0?phases.length:index)-1];
     if(dive?.untilLanding){
      const ranges=attack.move.active.filter(([start,end])=>start<=dive.end&&end>dive.start);
      const hold=ranges.length?Math.min(dive.end,Math.max(...ranges.map(range=>range[1]))):dive.end;
      if(!airborne&&phase===dive&&attack.frame>dive.start+1)attack.frame=dive.end+1;
      else if(airborne&&!attack.released&&attack.frame>hold)attack.frame=hold;
     }
    }}
   const back=actor.read(0x24)&128?512:256;
   actor.customWalkingBack=!!(world.held[side]&back);
   const sample=pose(actor,world.fighterT);
   actor.customFrame=sample;
   const boxes=actor.customFighter.collision[sample.key+'/'+sample.frame];
   const attack=actor.customAttack;
   const active=attack?.move.active.some(([start,end])=>start<=attack.frame&&attack.frame<=end);
   actor.customBoxes={hit:active?boxes?.hit||[]:[],hurt:boxes?.hurt||[]};
   const action=sample.phase?.soundAction;
   if(action!==undefined)world.options.onFighterCue?.(side,action,'frame',action,sample.frame);
   // Reaction sounds: cue "reaction:<index>" runs frames from the start of each reaction segment (a new hit restarts it);
   // the hit that empties the health bar plays "reaction:ko" in place of its first segment's cues (later hits on a
   // fighter already at 0, as in the danger state, play their normal cues).
   const health=actor.read(0x54,2),hadHealth=actor.customCueHealth!==0;actor.customCueHealth=health;
   if(sample.reaction===undefined)actor.customReactionCue=null;
   else{
    let cue=actor.customReactionCue;
    if(!cue||cue.serial!==actor.reactionSerial||cue.index!==sample.reaction){
     const fresh=cue?.serial!==actor.reactionSerial;
     cue=actor.customReactionCue={serial:actor.reactionSerial,index:sample.reaction,elapsed:0,ko:fresh&&!health&&hadHealth};
    }
    cue.elapsed++;
    if(cue.elapsed<=255)world.options.onFighterCue?.(side,cue.ko?'reaction:ko':'reaction:'+cue.index,'frame','reaction',cue.elapsed);
   }
   if(!sample.phase||world.sceneState.ringOut||world.sceneState.finisher)continue;
   if(sample.phase.jump&&!(attack.jumps||=new Set()).has(sample.phase.start)){attack.jumps.add(sample.phase.start);jump(world,side,sample.phase.jump);}
   const opponent=world.actors[side^1],flip=!!(actor.read(0x24)&128);
   const toward=flip===(((opponent.read(0x68,4)-actor.read(0x68,4))|0)<0),sign=(side?-1:1)*(toward?1:-1);
   const [x,z]=world.cameraDirection.map(value=>value*sign);
   // stopOnHit: a dash that halts once the move connects (it stays on the opponent instead of passing them).
   // endOnHit: the phase (a dash into the opponent) gives way to the next one as soon as the move connects.
   if(sample.phase.endOnHit&&attack.landed.size&&attack.frame<sample.phase.end){attack.frame=sample.phase.end;attack.released=true;}
   // fall: the phase drives the fighter down at that many height units a frame (vertical speed +10, 1/256 units).
   // fallAfter: the first frames of the phase (its startup) hang in the air before the drop.
   // A dive that ends on hit (released) stops dead where it connected, so the next phase starts from there.
   if(sample.phase.fall&&(actor.read(0x98,4)|0)>0)actor.write(0x10,4,sample.frame<=sample.phase.fallAfter||attack.released&&sample.phase.endOnHit?0:-Math.round(sample.phase.fall*256));
   // travelFrames: the velocity applies to the phase's first frames only (a lunge that then recovers in place).
   if(sample.phase.velocityX&&sample.frame<=sample.phase.travelFrames&&!(sample.phase.stopOnHit&&attack.landed.size)){
    // homing: the pull toward the opponent stops once the two bodies meet (it never carries the fighter past them), or
    // with a number at that distance between their centres (a stomp that comes down on top of them).
    let speed=sample.phase.velocityX;
    if(sample.phase.homing!==false){
     const centres=Math.hypot(((opponent.read(4,4)|0)-(actor.read(4,4)|0))/256,((opponent.read(8,4)|0)-(actor.read(8,4)|0))/256);
     const gap=centres-(sample.phase.homing===true?KINativeBodies.width(actor)+KINativeBodies.width(opponent):sample.phase.homing);
     speed=toward?Math.max(0,Math.min(speed,gap)):0;
    }
    actor.write(4,4,actor.read(4,4)+Math.round(x*speed));
    actor.write(8,4,actor.read(8,4)+Math.round(z*speed));
   }
   for(const spec of sample.phase.projectiles)if(spec.tick===sample.frame&&world.customShots.length<32){
    world.customShots.push({side,spec,flip,age:0,landed:new Set(),attack,
     x:(actor.read(4,4)|0)+Math.round(x*spec.offset[0]),z:(actor.read(8,4)|0)+Math.round(z*spec.offset[0]),
     y:(actor.read(0x0C,4)|0)-Math.round(256*spec.offset[1]),
     dx:Math.round(x*spec.velocity[0]),dz:Math.round(z*spec.velocity[0]),dy:-Math.round(256*spec.velocity[1])});
   }
  }
 }
 function shotFrame(shot){return Math.min(shot.age+1,shot.spec.frames);}
 globalThis.KINativeCustomFighter=Object.freeze({load,input,end,advance,shotFrame,contact,meterUnits,addMeter});
})();
