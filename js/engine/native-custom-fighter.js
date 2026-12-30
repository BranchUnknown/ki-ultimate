// Standalone sprite-pack inputs and poses on the shared native match controller.
(function(){
 'use strict';
 const buttons={QP:1,MP:2,FP:4,QK:8,MK:16,FK:32};
 // Two-button tokens (KI 2013 shadow moves): any two punches or any two kicks pressed together.
 // PPP / KKK (finishers): all three. QPQK / MPMK / FPFK: both buttons of one strength (native-ki2013.js).
 const pairs={PP:7,KK:56,PPP:7,KKK:56,QPQK:9,MPMK:18,FPFK:36},needed={PPP:3,KKK:3};
 const isButton=token=>Object.hasOwn(buttons,token)||Object.hasOwn(pairs,token);
 const together=token=>Object.hasOwn(pairs,token)?needed[token]||2:1;   // how many buttons it takes
 const ONE_STRENGTH=['QPQK','MPMK','FPFK'];
 // Which of two inputs that both fit is meant: the longer one (three buttons at once count for more than a direction held with one), then the
 // one with more buttons, then a move that only follows another, then one kept to a mode or to stock.
 const weight=input=>input.length+(together(input.at(-1))>2?1.5:0);
 const directions={U:64,UF:576,F:512,DF:640,D:128,DB:384,B:256,UB:320};
 const poseNames=['walk','back','crouch','jump','jumpForward','jumpBack','hit','block','crouchHit','crouchBlock','taunt',
  'jumpStart','jumpForwardStart','jumpBackStart','land','landForward','landBack'];
 function load(data,model){
  const entries=model.entries,collision=model.collision,rules=globalThis.KINative2013;
  // (move: the name of the one move that is wrong, for the import tools)
  const bad=(detail='',move)=>{throw Object.assign(Error('Invalid standalone fighter move data'+(detail?'. '+detail:'')),move?{move}:{});};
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
   const known=typeof move?.name==='string'&&move.name,reject=detail=>bad('Move '+(index+1)+(known?' ('+known+')':'')+': '+detail,known);
   if(!lengths.get(animation))reject('unknown AIR action or animation.');
   const sourcePhases=move.phases??[{action:move.action??move.animation,state:move.state}];
   if(!Array.isArray(sourcePhases)||!sourcePhases.length||sourcePhases.length>(move.finish?48:16))reject('invalid action sequence.');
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
     if(shot.mount!==undefined&&typeof shot.mount!=='string'||shot.stagger!==undefined&&!(Number.isInteger(shot.stagger)&&shot.stagger>0&&shot.stagger<=300))reject('invalid projectile.');
     // loop: its pictures go round; pierce: it goes on past whoever it hit; mount: the move that takes its owner along (native-ki2013.js)
     const spec={...shot,hitStop:validHitStop(shot.hitStop,reject),hit:validHit(shot.hit,reject),kv:validKV(shot.kv,reject),animation,frames,soundAction:entries.get(key).airAction,ownSound:shot.sound===true?entries.get(animation).airAction:undefined};
     if(shot.versus)spec.versus=Object.freeze({...spec,versus:undefined,...against(shot.versus,0,reject)});
     return spec;
    });
    if(phase.jump!==undefined&&!['forward','up','back'].includes(phase.jump))reject('jump must be forward, up or back.');
    if(phase.fall!==undefined&&!(Number.isFinite(phase.fall)&&phase.fall>0&&phase.fall<=32))reject('fall must be a speed above 0 (up to 32).');
    if(phase.homing!==undefined&&phase.homing!==true&&!(Number.isFinite(phase.homing)&&phase.homing>=0&&phase.homing<=256))reject('homing must be true or a stopping distance.');
    if(phase.fallAfter!==undefined&&!(Number.isInteger(phase.fallAfter)&&phase.fallAfter>=0&&phase.fallAfter<count))reject('fallAfter must be a frame of the phase.');
    // teleport: gone from sight, the fighter rises to "height" pixels over the phase; "over" also puts them that many pixels
    // short of the opponent (a negative number: behind them).
    const teleport=phase.teleport;
    if(teleport!==undefined&&!(teleport&&Number.isFinite(teleport.height)&&teleport.height>0&&teleport.height<=120&&(teleport.over===undefined||Number.isFinite(teleport.over)&&Math.abs(teleport.over)<=128)))reject('teleport needs a height of 1 to 120.');
    // ride: holding back slows the phase's speed to this share; up leaves it for the "off" move (native-ki2013.js)
    const ride=phase.ride;
    if(ride!==undefined&&!(ride&&Number.isFinite(ride.slow)&&ride.slow>=0&&ride.slow<=1&&(ride.off===undefined||typeof ride.off==='string')&&(ride.bounce===undefined||typeof ride.bounce==='string')))reject('ride needs a slow share.');
    // zip: carried along a line, {x, y} pixels a frame ahead and up, gravity off; "catch" turns it toward an opponent the move
    // touched. run: the phase goes round while forward is held (up to "run" frames). walk: shown instead while carrying someone.
    const zip=phase.zip,walk=phase.walk===undefined?undefined:animationFor(phase.walk);
    if(zip!==undefined&&!(zip&&[zip.x,zip.y].every(speed=>Number.isFinite(speed)&&Math.abs(speed)<=32)))reject('zip needs speeds of up to 32.');
    if(phase.run!==undefined&&!(Number.isInteger(phase.run)&&phase.run>=count&&phase.run<=600))reject('run must be the most frames it lasts.');
    if(walk!==undefined&&!lengths.get(walk))reject('unknown walk animation.');
    // path: the way the clip itself takes, one [pixels ahead, height above the start] a frame (Rash's wrecking ball)
    const path=phase.path;
    if(path!==undefined&&!(Array.isArray(path)&&path.length===count&&path.every(step=>Array.isArray(step)&&step.length===2&&step.every(value=>Number.isFinite(value)&&Math.abs(value)<=400))))reject('path needs one [ahead, height] for each frame.');
    return {key,start,end:length,velocityX,projectiles,ride:ride&&{slow:ride.slow,off:ride.off,bounce:ride.bounce},zip:zip&&Object.freeze({x:zip.x,y:zip.y,catch:zip.catch===true}),run:phase.run??0,walk,path:path&&Object.freeze(path.map(step=>Object.freeze([...step]))),slide:!!path&&phase.slide===true,teleport:teleport&&Object.freeze({height:teleport.height,over:teleport.over}),jump:phase.jump,stopOnHit:phase.stopOnHit===true,endOnHit:phase.endOnHit===true,fall:phase.fall,fallAfter:phase.fallAfter??0,homing:phase.homing===true||Number.isFinite(phase.homing)?phase.homing:false,untilLanding:phase.untilLanding===true,onHitOnly:phase.onHitOnly===true,travelFrames:Number.isInteger(phase.travelFrames)&&phase.travelFrames>0?phase.travelFrames:Infinity,state:Number.isInteger(phase.state)?phase.state:undefined,soundAction:entries.get(key).airAction};
   });
   if(phases[0].key!==animation)reject('sequence must start with the move action.');
   if(typeof move.name!=='string'||!move.name.trim()||!Number.isInteger(move.damage)||move.damage<1||move.damage>120
      ||!Array.isArray(move.input)||!(isButton(move.input.at(-1))||(move.airJump===true||move.dash===true)&&Object.hasOwn(directions,move.input.at(-1)))
      ||!move.input.slice(0,-1).every(token=>Object.hasOwn(directions,token))||move.input.length>9)reject('expected a name, damage and an input.');
   const stance=move.stance??'any';
   if(!['any','stand','crouch','air'].includes(stance))reject('unknown stance.');
   const maxDistance=move.maxDistance??Infinity;
   if(move.maxDistance!=null&&(!Number.isFinite(maxDistance)||maxDistance<0||maxDistance>1024))reject('invalid maxDistance.');
   const cancel=move.cancel??null;
   if(cancel&&(!Number.isInteger(cancel.state)||!Number.isInteger(cancel.minFrame)||cancel.minFrame<1))reject('invalid follow-up timing.');
   // followUp moves only start from a projectile that connects (shot.onHit); movement moves need no hitbox.
   const followUp=move.followUp===true,movement=move.movement===true;
   const command=(move.role||'')+(move.throw?'throw':'')+stance+' '+maxDistance+' '+(cancel?cancel.state+'/'+cancel.minFrame+(cancel.onHit?'/hit':''):'free')+' '+(move.after||'')+' '+move.input.join(' ')+(conditions(move)?' '+JSON.stringify([move.mode,move.needs,move.spends]):'');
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
   const hitStop=validHitStop(move.hitStop,reject);
   // finish: an Ultra (ends a combo and the fight) or an Ultimate (when a No Mercy would be allowed). surge: pressing the same kind of
   // button again between two frames of the move turns it into the followUp move of that name.
   if(move.finish!==undefined&&(!['ultra','ultimate'].includes(move.finish)||!active.length))reject('finish must be ultra or ultimate, with active frames.');
   if(move.finish==='ultra'&&move.after!==undefined)reject('only an Ultimate can come out of another finisher (after).');
   if(move.surge!==undefined&&!(move.surge&&typeof move.surge.move==='string'&&[move.surge.from,move.surge.until].every(Number.isInteger)&&move.surge.from>3&&move.surge.until>=move.surge.from&&(move.surge.start===undefined||Number.isInteger(move.surge.start))))reject('surge needs a move and its frames (from 4 on).');
   if(move.category!==undefined&&(typeof move.category!=='string'||!move.category.trim()))reject('category must be a name.');
   // white: a combo hit's share taken now and the share left as white health; cashOut: an ender, which takes what is waiting.
   const white=move.white;
   if(white!==undefined&&!(white&&[white.now,white.later].every(share=>Number.isFinite(share)&&share>=0&&share<=1)))reject('white needs now and later shares from 0 to 1.');
   // settle: the frame from which the fighter can act again although the clip still plays; "hit" and "block" count from the
   // touch instead, for a move that is over sooner once it connects.
   const settle=move.settle;
   if(settle!==undefined&&!(settle&&Number.isInteger(settle.at)&&settle.at>1&&settle.at<=length+(settle.rest===true?REST:0)&&[settle.hit,settle.block].every(frames=>frames===undefined||Number.isInteger(frames)&&frames>=0&&frames<=300)))reject('settle needs the frame the move is over.');
   // instinctDamage: what the hit does more while Instinct is active
   const bonus=[move,...Array.isArray(move.strikes)?move.strikes:[]].map(one=>one?.instinctDamage);
   if(!bonus.every(n=>n===undefined||Number.isInteger(n)&&n>=0&&n<=60))reject('instinctDamage must be 0 to 60.');
   const modern=rules?.moveData(move,length,reject);
   const done={...modern,instinctDamage:move.instinctDamage,white:white&&Object.freeze({now:white.now,later:white.later}),cashOut:move.cashOut===true,hitStop,settle:settle&&Object.freeze({at:settle.at,rush:settle.rush===true,soon:settle.soon===true,rest:settle.rest===true,hit:settle.hit,block:settle.block}),finish:move.finish,surge:move.surge&&{...move.surge},category:move.category,opener:move.opener===true,dash:move.dash===true,meterCost,meterGain:validGain(move.meterGain,reject),name:move.name,input:move.input,animation,damage:move.damage,hit,active,length,stance,maxDistance,phases,cancel,followUp,keepOnLanding:move.keepOnLanding===true,
    airJump:move.airJump===true,ignoresComboCap:move.ignoresComboCap===true,juggleEnd:move.juggleEnd===true,kv:validKV(move.kv,reject),
    soundAction:entries.get(animation).airAction};
   // strikes: one {damage, hit, hitStop, kv, meterGain} for each active range, when they differ; what one does not say is the move's. Only the
   // last one ends in what the move does, and not even that one where it has a hit of its own and a shot comes after it.
   if(move.versus!==undefined){
    if(!move.versus||typeof move.versus!=='object')reject('versus must be an object.');
    const rival=rules?.moveData({...move,...move.versus,stagger:undefined},length,reject);
    done.versus=Object.freeze({...done,...against(move.versus,0,reject),counterHit:rival?.counterHit});
    // of several blows only the last one ends in what the move does
    if(active.length>1&&move.versus.hit&&!move.strikes&&!phases.some(phase=>phase.ride))done.versus=Object.freeze({...done.versus,first:Object.freeze({...done.versus,hit,hard:false,stagger:undefined,wallSplat:false,flipOut:false,juggleEnd:false})});
   }
   if(move.strikes!==undefined){
    if(!Array.isArray(move.strikes)||move.strikes.length!==active.length||!move.strikes.every(strike=>Number.isInteger(strike?.damage)&&strike.damage>=1&&strike.damage<=120))reject('strikes needs a damage for each active range.');
    const shoots=phases.some(phase=>phase.projectiles?.length),ends=range=>range===active.length-1&&!(shoots&&move.strikes[range].hit);
    done.strikes=move.strikes.map((strike,range)=>Object.freeze({...done,damage:strike.damage,hit:validHit(strike.hit,reject)??hit,hitStop:validHitStop(strike.hitStop,reject)??hitStop,kv:validKV(strike.kv,reject)??done.kv,meterGain:validGain(strike.meterGain,reject)??done.meterGain,instinctDamage:strike.instinctDamage??done.instinctDamage,...(ends(range)?{}:{more:true,hard:false,stagger:undefined,wallSplat:false,flipOut:false,juggleEnd:false})}));
    if(move.versus)done.strikes=done.strikes.map((strike,range)=>Object.freeze({...strike,versus:Object.freeze({...strike,counterHit:done.versus.counterHit,...against(ends(range)?move.versus:{damages:move.versus.damages,kv:move.versus.kv,chip:move.versus.chip,flight:move.versus.flight,flights:move.versus.flights},range,reject)})}));
   }
   return done;
  }).sort((a,b)=>weight(b.input)-weight(a.input)||Number(Object.hasOwn(pairs,b.input.at(-1)))-Number(Object.hasOwn(pairs,a.input.at(-1)))||Number(!!b.after)-Number(!!a.after)||conditions(b)-conditions(a)||Number(a.stance==='any')-Number(b.stance==='any')||a.maxDistance-b.maxDistance);
  // A projectile's onHit names the followUp move its owner switches to when it connects.
  for(const move of moves)for(const phase of move.phases)for(const shot of phase.projectiles)if(shot.onHit!==undefined){
   shot.followUp=moves.find(other=>other.followUp&&other.name===shot.onHit);
   if(!shot.followUp)bad(move.name+': no follow-up move named '+shot.onHit,move.name);
  }
  for(const move of moves)if(move.surge){
   move.surge.into=moves.find(other=>other.followUp&&other.name===move.surge.move);
   if(!move.surge.into)bad(move.name+': no follow-up move named '+move.surge.move,move.name);
  }
  // meter: {name, bars, size}: the KI2 super meter (192 at full) read as bars*size units; moves spend meterCost and
  // gain meterGain ({hit, block, use}), or meterGainDefaults; meterGainOnDamage units per health point lost.
  const meter=data.meter===undefined?null:data.meter;
  if(meter!==null&&(typeof meter!=='object'||!Number.isInteger(meter.bars)||meter.bars<1||meter.bars>9||!Number.isFinite(meter.size)||meter.size<=0))bad('meter needs whole bars (1-9) and a size above 0.');
  if(meter?.chunks!==undefined&&!(Number.isInteger(meter.chunks)&&meter.chunks>=2&&meter.chunks<=10))bad('meter chunks must be 2 to 10.');
  const meterDefaults=validGain(data.meterGainDefaults,detail=>bad('meterGainDefaults: '+detail));
  const damageGain=data.meterGainOnDamage??0;
  if(!Number.isFinite(damageGain)||damageGain<0)bad('meterGainOnDamage must be a number from 0.');
  const total=meter?meter.bars*meter.size:192;
  for(const move of moves)if(move.meterCost>total)bad(move.name+': meterCost is more than a full meter.',move.name);
  // blends: a few drawn in-between frames from one animation (at "frame") to another, shown over the change.
  const blends=(data.blends??[]).map(blend=>{
   const [from,to,key]=[blend?.from,blend?.to,blend?.action].map(animationFor);
   if(![from,to,key].every(name=>lengths.get(name))||!Number.isInteger(blend.frame)||blend.frame<1||blend.frame>lengths.get(from))bad('invalid blend.');
   return {from,to,key,frame:blend.frame};
  });
  // jump: this fighter's own arc instead of the KI2 one: {up, forward, back} of {frames in the air, height, distance}
  // in arcade pixels. "start" frames of take-off on the ground come first.
  const jump=data.jump??null;
  if(jump)for(const name of ['up','forward','back']){
   const arc=jump[name];
   if(!arc||!Number.isInteger(arc.start)||arc.start<0||arc.start>12)bad('invalid '+name+' jump.');
   if(arc.frames!==undefined&&!(Number.isInteger(arc.frames)&&arc.frames>=16&&arc.frames<=120&&arc.height>=16&&arc.height<=240))bad('invalid '+name+' jump arc.');
   if(arc.distance!==undefined&&!(arc.distance>0&&arc.distance<=320))bad('invalid '+name+' jump distance.');
  }
  const soundActions=new Map([...poseNames].filter(name=>poses[name]).map(name=>[poses[name],entries.get(poses[name]).airAction]));
  const instinct=rules?.instinctData(data.instinct,moves,animationFor,lengths,bad)??null;
  if(instinct)soundActions.set(instinct.key,entries.get(instinct.key).airAction);
  const pack={moves,poses,reactions,lengths,collision,blends,jump,soundActions,instinct,meter:Object.freeze({name:meter?.name??'Super',bars:meter?.bars??2,chunks:meter?.chunks,total,
   defaults:meterDefaults,damageGain}),...rules?.packState(data,bad)};
  rules?.finishLoad(pack);
  return pack;
 }
 // A move kept to a mode or to what the fighter has in stock (native-ki2013.js) comes before one with the same input that is not.
 const conditions=move=>Number(!!move.mode)+Number(!!(move.needs||move.spends))+(move.mode?.includes('instinct')?.5:0);   // (what only Instinct has comes before what a stance has)
 // hitStop: frames both fighters freeze when the move connects.
 function validHitStop(value,reject){
  if(value!==undefined&&!(Number.isInteger(value)&&value>=0&&value<=30))reject('hitStop must be 0 to 30 frames.');
  return value;
 }
 function validGain(gain,reject){
  if(gain===undefined)return undefined;
  if(!gain||typeof gain!=='object'||!['hit','block','use','hurt','guard'].every(key=>gain[key]===undefined||Number.isFinite(gain[key])&&gain[key]>=0))reject('meterGain needs hit, block, use, hurt or guard amounts from 0.');
  return Object.freeze({hit:gain.hit??0,block:gain.block??0,use:gain.use??0,hurt:gain.hurt,guard:gain.guard});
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
 // (Instinct can make them cheaper)
 const price=(actor,move)=>globalThis.KINative2013?.price(actor,move)??move.meterCost;
 function canAfford(actor,move){return !move.meterCost||meterUnits(actor)+1e-6>=price(actor,move);}
 function spend(actor,move){
  if(move.meterCost)addMeter(actor,-price(actor,move));
  addMeter(actor,(move.meterGain??actor.customFighter.meter.defaults)?.use??0);
 }
 // The same with what it takes out of stock (native-ki2013.js).
 function pay(actor,move){spend(actor,move);globalThis.KINative2013?.take(actor,move);}
 const allowed=(actor,move,instead)=>globalThis.KINative2013?.allowed(actor,move,instead)??true;
 // A custom strike that connects: the attacker's meter gain for a hit or a block. "hurt" and "guard" are what the opponent gets for taking it
 // or guarding it, if he comes from KI (2013) too: then (true) neither the borrowed record nor the damage gives him any.
 function contact(attacker,move,blocked,victim){
  const pack=attacker.customFighter;
  if(!pack||!move)return false;
  const gain=move.meterGain??pack.meter.defaults,given=gain&&victim?.customFighter?.modern&&(blocked?gain.guard:gain.hurt);
  if(gain)addMeter(attacker,blocked?gain.block:gain.hit);
  if(!Number.isFinite(given))return false;
  addMeter(victim,given*victim.customFighter.meter.total/pack.meter.total);
  victim.customMeterTold=true;
  return true;
 }
 // move.hit: {record (base hit record id), level mid|low|overhead, stun and recordStun (frames)}.
 // kv: the KI (2013) combo meter a hit fills ({ground, air}, out of 100: a full meter ends the combo).
function validKV(kv,reject){
 if(kv===undefined)return undefined;
 if(!kv||![kv.ground,kv.air].every(v=>Number.isFinite(v)&&v>=0&&v<=100))reject('kv must be {ground, air} from 0 to 100.');
 return Object.freeze({ground:kv.ground,air:kv.air});
}
 // versus: what a move does to an opponent from the same game instead: {damage, damages (one for each active range), hit,
 // stagger, hard, wallSplat, flight (where the blow sends them), flights (one for each active range)}. The KI2 cast is kept standing where that game launches, and takes harder single hits.
 function against(versus,range,reject){
  const out={juggleEnd:false},damage=versus.damages?.[range]??versus.damage;   // (there the combo meter alone ends a juggle)
  if(damage!==undefined){if(!(Number.isInteger(damage)&&damage>=1&&damage<=120))reject('versus needs a damage of 1 to 120.');out.damage=damage;}
  if(versus.hit!==undefined)out.hit=validHit(versus.hit,reject);
  if(versus.stagger!==undefined){if(!(Number.isInteger(versus.stagger)&&versus.stagger>=0&&versus.stagger<=300))reject('versus stagger must be 0 to 300 frames.');out.stagger=versus.stagger||undefined;}
  if(versus.hard!==undefined)out.hard=versus.hard===true;
  if(versus.kv!==undefined)out.kv=validKV(versus.kv,reject);
  if(versus.chip!==undefined){if(!(Number.isInteger(versus.chip)&&versus.chip>=0&&versus.chip<=60))reject('versus chip must be 0 to 60.');out.chip=versus.chip;}
  const flight=versus.flights?.[range]??versus.flight;
  if(flight!==undefined){
   const {out:away,up,airOut,airUp,guard=1,float}=flight||{};
   if(![away,up,airOut,airUp].every(speed=>Number.isFinite(speed)&&Math.abs(speed)<=64)||!(Math.abs(guard)<=16))reject('versus flight needs out, up, airOut and airUp from -64 to 64 pixels a frame, and a guard of -16 to 16 if any.');
   if(float!==undefined&&!(Array.isArray(float)&&float.length===2&&float[0]>=0&&float[0]<=1&&Number.isInteger(float[1])&&float[1]>0&&float[1]<=120))reject('versus flight.float needs a share of his weight from 0 to 1 and 1 to 120 frames.');
   out.flight=Object.freeze({out:away,up,airOut,airUp,guard,...(float?{float:Object.freeze([...float])}:{})});
  }
  return out;
 }
function validHit(hit,reject){
  if(hit===undefined)return undefined;
  if(!hit||typeof hit!=='object'||!Number.isInteger(hit.record)||hit.record<0||hit.record>255||!['mid','low','overhead'].includes(hit.level??'mid')
     ||(hit.stun!==undefined&&!(Number.isInteger(hit.stun)&&hit.stun>0&&hit.stun<=600&&Number.isInteger(hit.recordStun)&&hit.recordStun>0)))reject('invalid hit properties.');
  if(hit.block!==undefined&&!(Number.isInteger(hit.block)&&hit.block>0&&hit.block<=120))reject('invalid block stun.');
  if(hit.down!==undefined&&!(Number.isInteger(hit.down)&&hit.down>0&&hit.down<=200))reject('invalid knockdown time.');
  if(hit.push!==undefined&&!(Number.isFinite(hit.push)&&hit.push>=0&&hit.push<=4))reject('invalid hit push.');
  return Object.freeze({record:hit.record,level:hit.level??'mid',stun:hit.stun,recordStun:hit.recordStun,push:hit.push,...(hit.block?{block:hit.block}:{}),...(hit.down?{down:hit.down}:{})});
 }
 // A double tap: the direction pressed now, let go to neutral and pressed before within a fifth of a second.
 function dashed(token,history,flip){
  const wanted=facingWord(directions[token],flip),stick=age=>{const word=history.at(age);return word===null?null:word&960;};
  if(stick(0)!==wanted||stick(1)!==0)return false;
  let age=1;
  while(age<=12&&stick(age)===0)age++;
  return age<=12&&stick(age)===wanted;
 }
 const facingWord=(word,flip)=>flip?(word&192)|((word&256)<<1)|((word&512)>>1):word;
 function matches(input,history,flip){
  const now=history.at(0),facing=wanted=>facingWord(wanted,flip);
  let age=0;
  // A final direction (an air jump's input) triggers on the frame up is pressed again: that exact direction now, up
  // released the frame before.
  if(Object.hasOwn(directions,input.at(-1))){
   const before=history.at(1);
   if(now===null||(now&960)!==facing(directions[input.at(-1)])||before!==null&&before!==undefined&&(before&64))return false;
   age=1;
  }else if(Object.hasOwn(pairs,input.at(-1))){
   // Two (or three) of the group: one newly pressed now, the others now or up to 3 frames before.
   const group=pairs[input.at(-1)],count=mask=>(mask&1)+(mask>>1&1)+(mask>>2&1)+(mask>>3&1)+(mask>>4&1)+(mask>>5&1);
   if(now===null||!((now>>>16)&group))return false;
   let pressed=0;
   for(let back=0;back<=3;back++){const entry=history.at(back);if(entry===null||entry===undefined)break;pressed|=(entry>>>16)&group;}
   if(count(pressed)<together(input.at(-1)))return false;
  }else if(now===null||!((now>>>16)&buttons[input.at(-1)]))return false;
  // One direction and a button (a command normal): the direction is held as the button is pressed, give or take three
  // frames. A longer reach made a heavy kick the forward one just after walking forward.
  const reach=input.length===2?3:20;
  for(let index=input.length-2;index>=0;index--){
   const wanted=facing(directions[input[index]]);
   while(age<=reach&&history.at(age)!==null&&(history.at(age)&960)!==wanted)age++;
   if(age>reach||history.at(age)===null)return false;
   age++;
  }
  return true;
 }
 function end(actor){
  if(!actor.customAttack)return;
  delete actor.customAttack;
  actor.write(0x2C,1,actor.read(0x2C)&~4);
 }
 // A button pressed a little early (in a recovery, in the hit freeze, just before landing) is kept and used on the first
 // frame it can be: this many frames, plus the freeze it waited through.
 const BUFFER=8;
 function waiting(world,actor){
  if(actor.customInputTime>world.t){delete actor.customInputTime;delete actor.customPress;delete actor.customMotion;actor.customSlack=0;}   // a new match
  const skipped=world.t-(actor.customInputTime??world.t)-1;
  actor.customInputTime=world.t;
  if(skipped>0){actor.customSlack=Math.min(40,skipped);actor.customSlackLeft=BUFFER;}
  else if(actor.customSlackLeft>0)actor.customSlackLeft--;
  else actor.customSlack=0;
  return BUFFER+(actor.customSlack||0);
 }
 // Over for the player, though the clip still plays out: anything pressed or held takes over from here.
 function settled(actor){
  const attack=actor.customAttack,settle=attack?.move.settle;
  if(!settle||settle.rush||attack.airborne)return false;
  // (a move that only sends something: once that has touched)
  const last=attack.move.active.length?attack.landed.has(attack.move.active.length-1):!!settle.soon&&!!attack.hit,wait=last?attack.guarded?settle.block:settle.hit:undefined;
  if(last)attack.touchedAt??=attack.frame;
  // soon: a hit counts from the touch, but one that came late does not hold him longer
  return attack.frame+(attack.rested||0)>=(wait===undefined?settle.at:settle.soon?Math.min(settle.at,attack.touchedAt+wait):attack.touchedAt+wait);
 }
 // rest: the clip is over before the game gives him back, by a few frames: he waits for them in its last one.
 const REST=30;
 function resting(actor){
  const attack=actor.customAttack;
  return !!attack.move.settle?.rest&&!attack.airborne&&attack.frame>=attack.move.length&&(attack.rested||0)<REST&&!settled(actor);
 }
 function onward(world,actor){
  const attack=actor.customAttack;
  if(resting(actor)){attack.rested=(attack.rested||0)+1;attack.waits=world.t;}else attack.frame++;
 }
 function input(world,side,context,forced){
  const actor=world.actors[side],pack=actor.customFighter,buffer=waiting(world,actor);
  if(globalThis.KINative2013?.before(world,side,context))return;
  const airborne=(actor.read(0x98,4)|0)>0;
  // Native fighters crouch through their move table, which standalone fighters skip: holding down on the
  // ground sets the crouch flag here, so they stop walking, guard low and use the crouch pose and hurtboxes.
  const crouching=!airborne&&!forced&&!!(world.held[side]&128)&&!context.roundTransition&&!context.finisher;
  actor.customCrouching=crouching;
  if(!!(actor.read(0x2C)&1)!==crouching&&!(actor.read(0x2C)&2))actor.write(0x2C,1,crouching?actor.read(0x2C)|1:actor.read(0x2C)&~1);
  if(actor.customLeap&&(forced||airborne||actor.customAttack||actor.read(0x2C)&24||!actor.read(0x54,2)||context.movementLocked||context.roundTransition||context.finisher)){
   if(!airborne&&!actor.customAttack&&!(actor.read(0x2C)&24))actor.write(0x2C,1,actor.read(0x2C)&~4);
   delete actor.customLeap;
  }
  // The landing script belongs to the KI2 fighter underneath and takes no attack for 16 frames: 4 are enough.
  if(!airborne&&!actor.customAttack&&!forced&&(actor.read(0x2C)&31)===4&&actor.read(0x2E,2)===2&&actor.read(0x54,2)){
   actor.customLandLag=(actor.customLandLag||0)+1;
   if(actor.customLandLag>4){actor.script=0;actor.timer=0;actor.ended=false;actor.write(0x60,4,0);actor.write(0x2E,2,0);actor.write(0x2C,1,actor.read(0x2C)&~4);}
  }else actor.customLandLag=0;
  if(actor.customAttack?.jumped&&airborne)actor.customAttack.airborne=true;
  if(actor.customAttack?.airborne&&!airborne&&pack.modern)KINative2013.jumpedIn(world,actor,actor.customAttack);
  // airJump moves (a double jump): one per time in the air, or as many as the pack's airJumps.
  if(!airborne)actor.customAirJumped=0;
  // keepOnLanding: an air move that carries on along the ground once it lands (its later phases).
  if(actor.customAttack?.airborne&&!airborne&&actor.customAttack.move.keepOnLanding)actor.customAttack.airborne=false;
  // A throw in the air ends on the ground: whoever comes down before its blow throws him as they land (between two 2013 fighters).
  if(actor.customAttack?.airborne&&!airborne&&actor.customAttack.move.hold&&world.actors[side^1].customHeld&&pack2013(actor,world.actors[side^1])){
   const attack=actor.customAttack;attack.airborne=false;attack.frame=Math.max(attack.frame,(attack.move.active.at(-1)?.[0]||1)-1);
  }
  if(actor.customAttack?.move.finish){
   if(!airborne&&!(actor.read(0x2C)&24)&&finishing(world,side,context,world.histories[side],!!(actor.read(0x24)&128),buffer))return;
   if(actor.read(0x2C)&24||!actor.read(0x54,2)||actor.customAttack.frame>=actor.customAttack.move.length)end(actor);
   else actor.customAttack.frame++;
   return;
  }
  if(actor.customAttack&&(forced||(actor.read(0x2C)&24)||!actor.read(0x54,2)||context.movementLocked
     ||context.roundTransition||context.finisher||(actor.customAttack.airborne&&!airborne)
     ||actor.customAttack.frame>=actor.customAttack.move.length&&!resting(actor)))end(actor);
  if(forced||!world.combatEnabled||(!world.training&&world.match.phase!=='fight')||context.movementLocked
     ||context.roundTransition||context.finisher||world.sceneState.inputLock||!actor.read(0x54,2)
     ||(!actor.customAttack&&actor.read(0x2C)&(airborne?28:actor.customLeap?26:30))){
   if(actor.customAttack)onward(world,actor);
   return;
  }
  const current=actor.customAttack,phase=current?.move.phases.find(phase=>current.frame<=phase.end);
  const gap=context.fighterDistance/256-KINativeBodies.width(actor)-KINativeBodies.width(world.actors[side^1]);
  const chain=KINativeInputControl.easyChain(actor,world.actors[side^1],context);
  // F F D DF + P is a dash, then an uppercut: a special takes over while the dash is only starting.
  const stepping=!!current?.move.dash&&current.frame<=10;
  const freeCancel=chain&&(!current||actor.easyComboContact===current);
  const history=world.histories[side],flip=!!(actor.read(0x24)&128),over=!airborne&&settled(actor);
  if(!airborne&&finishing(world,side,context,history,flip,buffer))return;
  const from=age=>age?{at:back=>history.at(back+age)}:history;
  const poseOf=word=>airborne?'air':(word&128)||current?.move.stance==='crouch'?'crouch':'stand';
  const suits=(move,stance)=>!move.followUp&&!move.finish&&!move.role&&!(move.throw&&!move.throw.air)&&(move.stance===stance||!airborne&&move.stance==='any');
  // From standing (free), out of the move under way (its phase's state), or out of a run or a dash that is only starting.
  // (another state than the one he is in: a jump-in or a normal by hand opens the way for auto-doubles, linkers and enders)
  const linked=pack.modern&&(current||!airborne)?KINative2013.linked(world,side,current):null;
  const opens=(move,free,from)=>(freeCancel||(from==='shadow'?move.cancel?.state===4&&move.meterCost>0&&move.phases.some(phase=>phase.state===3):from?move.cancel?.state===from&&(from!==6||move.input.length>2||move.after)&&(current||move.phases.some(phase=>phase.state===4)):stepping?!move.cancel&&!move.dash&&move.input.length>2:actor.customLeap?!move.cancel&&!move.dash&&(move.input.length>2||move.input.at(-1)==='PPP'):phase?.run?!move.cancel&&!move.dash:current&&!free?move.cancel&&move.cancel.state===phase?.state&&current.frame-phase.start+1>=move.cancel.minFrame
    &&(!move.cancel.onHit||current.hit||current.landed.size>0):!move.cancel))
   &&(!move.after||move.after.includes(current?.move.name))&&(globalThis.KINative2013?.reaches(world.actors[side^1],move)??true)&&gap<move.maxDistance
   &&(!move.airJump||(!context.noJump&&(actor.customAirJumped||0)<(pack.airJumps??1)))&&canAfford(actor,move)&&allowed(actor,move);
  // Both buttons of one strength after a motion, or with a direction held, can be a move of his own: a throw, the counter breaker and Instinct
  // leave that press to it.
  const own=age=>{
   const stance=poseOf(history.at(age)||0),mine=move=>move.input.length>1&&ONE_STRENGTH.includes(move.input.at(-1));
   const fuller=!age&&current&&replacement(world,side,actor,current,stance,gap);
   return !!fuller&&mine(fuller)||pack.moves.some(move=>mine(move)&&suits(move,stance)&&(opens(move,false)||over&&opens(move,true))&&matches(move.input,from(age),flip));
  };
  if(globalThis.KINative2013?.role(world,side,context,buffer,own))return;
  // Instinct that lets a move that touched be jumped out of (Sadira's).
  // (or a move of hers that always can: jumpCancel; or a normal that sent another 2013 fighter up)
  if(current&&!airborne&&(phase?.run||current.landed.size&&!current.move.role&&(current.move.jumpCancel||globalThis.KINative2013?.active(actor)?.jumpCancel||globalThis.KINative2013?.launching(world,side,current,phase)))&&world.held[side]&64){
   end(actor);actor.write(0x50,2,actor.read(0x50,2)|64);
   if(leap(actor,world.actors[side^1],world.held[side],context)||actor.customLeap)return;
  }
  if(current&&surging(world,side,actor,current,history,buffer))return;
  let stance,move,press;
  // The newest press first; one that already started a move is spent.
  for(let age=0;age<=buffer&&!move;age++){
   const word=history.at(age);
   if(word===null||world.t-age<=(actor.customPress??-1))break;
   const steps=age&&!((word>>>16)&63);   // a buffered direction can only be a dash out of a move (Rash's boot into his run)
   if(steps&&!phase?.state)continue;
   const seen=from(age);
   // Between two 2013 fighters a motion is spent with the move it brought out: the next button alone is no special again.
   const unspent=pack.modern&&world.actors[side^1].customFighter?.modern&&actor.customMotion!==undefined?{at:back=>world.t-age-back<=actor.customMotion?null:seen.at(back)}:seen;
   stance=poseOf(word);press=world.t-age;
   const pick=(free,from)=>pack.moves.find(move=>(!steps||move.dash&&move.cancel)&&suits(move,stance)&&opens(move,free,from)
    &&(move.dash?(!age||move.cancel)&&dashed(move.input.at(-1),seen,flip):matches(move.input,move.input.length>2?unspent:seen,flip)));
   // (between two 2013 fighters whoever is free again starts anew: there the same input is the special and no longer the linker of it)
   const late=over&&(!age||world.t-age>=current.overAt);
   move=late&&pack2013(actor,world.actors[side^1])&&pick(true)||linked&&pick(false,linked)||pick(false)||(late?pick(true):undefined);
  }
  if(over)current.overAt??=world.t;
  if(!move)stance=poseOf(world.held[side]);
  if(!move&&current&&upgrade(world,side,actor,current,stance,gap))return;
  if(!move){
   // a direction held (or an attack to answer) once it is over; in a combo the motion of what comes next must not cut it off
   // (between two 2013 fighters nothing comes out of a move that is over: whoever is free walks and crouches again)
   const busy=world.actors[side^1].read(0x2C),held=world.held[side]&960;
   if(over&&(held&&pack2013(actor,world.actors[side^1])||!(busy&16)&&(held||busy&2||world.actors[side^1].customAttack)))end(actor);
   else if(current&&!charging(world,side,actor,current))onward(world,actor);
   return;
  }
  actor.customPress=press;
  if(move.input.length>2)actor.customMotion=press;
  move=globalThis.KINative2013?.leveled(world,side,move)??move;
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
  delete actor.customLeap;
  actor.customAttack={move,frame:1,airborne,landed:new Set(),route:move.cancel?move.cancel.state:null,before:current,...(pack.modern&&KINative2013.byHand(world,side,move,current)?{byHand:true}:{})};
  delete actor.customJumpedIn;
  if(current)delete current.before;
  marked(actor,move);
  world.stats?.move(side);
  if(move.meterCost)world.stats?.superMove(side);
  pay(actor,move);
  if(move.airJump)actor.customAirJumped=(actor.customAirJumped||0)+1;
 }
 const pack2013=(...actors)=>actors.every(actor=>actor.customFighter?.modern);
 // charge: while its button stays down the move waits on one of its frames. Held to the end it becomes the follow-up move,
 // or goes on by itself where there is none.
 function charging(world,side,actor,current){
  const {charge,input}=current.move,last=input.at(-1);
  if(!charge||current.frame!==charge.from)return false;
  let down=0;
  for(let held=world.held[side]&(pairs[last]||buttons[last]);held;held&=held-1)down++;
  if(down<together(last))return false;
  current.charged=(current.charged||0)+1;
  if(current.charged<=charge.max){current.waits=world.t;return true;}
  const {into}=charge;
  if(!into||!canAfford(actor,into)||!allowed(actor,into))return false;
  begin(world,side,into);
  actor.customAttack.hit=false;
  // Between two 2013 fighters a linker held into the fierce one is that one from its press on: the time it was held is part of its startup, so
  // that it strikes on the frame its own row has. (Where exactly the game changes over is in its scripts.)
  if(pack2013(actor,world.actors[side^1])&&into.phases[0].state===3)actor.customAttack.frame=Math.max(1,Math.min(charge.from+current.charged-1,(into.active[0]?.[0]??1)-1));
  if(pack2013(actor,world.actors[side^1]))actor.customAttack.route=current.route;   // (still the step of the combo it was: native-ki2013.js keeps the two together)
  if(into.meterCost)world.stats?.superMove(side);
  spend(actor,into);
  return true;
 }
 // What a combo breaker has to answer (native-breaker.js): the move's kind and strength. A shadow move breaks with any of
 // them; enders and finishers with none.
 function marked(actor,move){
  const last=move.input.at(-1),state=move.phases.map(phase=>phase.state).find(Number.isInteger),any=Object.hasOwn(pairs,last),bits=buttons[last]||0;
  if(!actor.customFighter.modern||move.dash||move.movement||move.role)return void delete actor.breakerAttack;
  actor.breakerAttack={comboStart:actor.read(0x8D),move:actor.read(-0x180),mask:bits,strength:any?2:bits&9?0:bits&18?1:2,...(any?{any:true}:{}),
   kind:move.finish||move.category==='Enders'||state===5?'finisher':state===4?'auto':state===3?'linker':'manual',animation:0,frame:0};
 }
 // An Ultra answers to the end of a combo on the last life bar; an Ultimate to the main cast's own finisher rule, while the fighter still has
 // both life bars (KI 2013: "only on his first life bar").
 // With "after" an Ultimate takes over from the Ultra that runs (KI 2013), up to the frame its last hit comes on.
 function ready(actor,opponent,move,context){
  const state=context.sceneState,running=actor.customAttack?.move;
  if(move.finish==='ultimate'&&context.teamFinisherBlocked)return false;
  if(move.after||running?.finish)return move.finish==='ultimate'&&running?.finish==='ultra'&&!!move.after?.includes(running.name)&&!!state&&!state.finisher&&!state.ringOut
   &&!!actor.read(0x54,2)&&!!opponent.read(0x54,2)&&actor.customAttack.frame<running.active.at(-1)[0]-1&&!!state.noKO;
  if(!state||state.ultra||state.finisher||state.ringOut||!actor.read(0x54,2))return false;
  if(move.finish==='ultimate')return (!!context.teamRemaining||!actor.read(0x8F))&&KINativeInputConditions.test(actor,opponent,{op:0xE9,min:0,max:0},context);
  const health=opponent.read(0x54,2);
  return (!!opponent.read(0x8F)||context.teamFinisherBlocked)&&!!(opponent.read(0x2C)&16)&&health>0&&health-(opponent.customWhite?.amount||0)<=(opponent.definition.game===1?0x2000:0x1800)&&actor.read(0x8D)>=2;
 }
 function finishing(world,side,context,history,flip,buffer){
  const actor=world.actors[side],opponent=world.actors[side^1],current=actor.customAttack,asked=actor.customFinish;
  delete actor.customFinish;
  let move;
  for(const option of actor.customFighter.moves)if(option.finish&&!move&&(option.after||!current?.move.finish)&&allowed(actor,option)&&ready(actor,opponent,option,context)){
   if(asked===option.finish)move=option;
   for(let age=0;age<=buffer&&!move;age++){
    const word=history.at(age);
    if(word===null||word===undefined||option.after&&world.t-age<=(actor.customPress??-1))break;      // (not the press that began the Ultra)
    if((word>>>16)&63&&matches(option.input,age?{at:back=>history.at(back+age)}:history,flip))move=option;
   }
  }
  if(!move)return false;
  // The first of the three buttons may have started a shadow move a moment ago: give its meter back.
  if(current?.move.meterCost&&current.frame<=5){addMeter(actor,price(actor,current.move));world.stats?.superTaken(side);}
  if(current?.frame<=5)globalThis.KINative2013?.giveBack(actor,current.move);
  const state=world.sceneState;
  delete opponent.customWhite;
  actor.customPress=world.t;
  begin(world,side,move);
  actor.customAttack.hit=false;
  state.noKO=1;
  if(move.finish==='ultra'){
   opponent.write(0xF4,1,0);
   state.finisherState=2;state.finisherExit=2;state.finisherInput=2;state.endMusic=255;
   if(!state.musicState)state.musicState=1;
   state.ultra=1;state.ultraSide=side;
  }else{
   state.ultra=0;state.finisherState=0;state.finisherExit=0;state.finisherInput=0;      // an Ultra it takes over from is not one any more
   KINativeFinisherState.begin(actor,opponent,1,context,0);
  }
  state.customFinish=side+1;
  return true;
 }
 // A finisher's own frame: it always reaches, its last hit is the one that ends the fight, and an Ultra that was cut
 // short gives the fight back.
 function finish(world){
  const state=world.sceneState,side=state.customFinish-1,actor=world.actors[side],opponent=world.actors[side^1],attack=actor?.customAttack;
  if(!attack?.move.finish){
   delete state.customFinish;state.noKO=0;
   if(state.ultra&&opponent?.read(0x54,2))state.ultra=0;
   else if(state.ultra&&world.options.teamRemaining)state.ultra=2;
   // an Ultimate the victim got away from: without this nobody could win any more
   if(state.finisher&&!state.finisherEnding&&opponent?.read(0x54,2)){
    state.finisher=0;actor?.write(0xA4,1,0);
    if(!opponent.finisherDeath?.started)delete opponent.finisherDeath;
   }
   return;
  }
  const last=attack.move.active.at(-1);
  if(attack.move.finish==='ultra'){if(attack.frame>=last[0]-1){state.noKO=0;if(!attack.landed.has(attack.move.active.length-1)&&opponent.read(0x54,2)>1){world.stats?.comboPayout(side,opponent.read(0x54,2)-1);opponent.write(0x54,2,1);}}}
  else if(attack.landed.has(attack.move.active.length-1)&&!state.finisherEnding){state.noKO=0;KINativeFinisherState.end(actor,120,world.context(side),0);}
  if(!attack.landed.has(attack.move.active.length-1)){
   opponent.write(0x90,4,0);opponent.customComboCap=0;opponent.customJuggleLock=0;opponent.customKV=0;
   // Nobody walks out of a finisher: what is left of the hit before it, and a pause between two blows, last until the next one.
   const next=attack.move.active.find(([from])=>from>attack.frame),wait=next?next[0]-attack.frame:0;
   if(wait&&opponent.read(0x54,2)&&(!(opponent.read(0x2C)&16)||attack.frame===1&&!(opponent.read(0x98,4)|0)))globalThis.KINative2013?.keep(world,side^1,wait+20);
  }
 }
 // Shadow Jago's surge (KI 2013): the same kind of button again during a special spends a chunk of the meter on a stronger
 // ending. A press that comes early waits for the frame it can happen on ("start").
 function surging(world,side,actor,current,history,buffer){
  const surge=current.move.surge;
  if(!surge||current.surged)return false;
  const group=buttons[current.move.input.at(-1)]&7?7:56,flip=!!(actor.read(0x24)&128);
  // The end of a motion made since this move began is the linker or ender of it, not the button again.
  const motion=age=>{
   const fresh={at:back=>world.t-age-back<=(actor.customMotion??-1)?null:history.at(age+back)};
   return actor.customFighter.moves.some(move=>move.cancel&&!move.followUp&&!move.finish&&!move.role&&move.input.length>2&&matches(move.input,fresh,flip));
  };
  // a press during the hit freeze counts too, as for any other move
  let again=false;
  for(let age=0;age<=buffer&&!again;age++){
   const word=history.at(age);
   if(word===null||word===undefined||world.t-age<=(actor.customPress??-1))break;
   again=!!((word>>>16)&group)&&!motion(age);
  }
  if((current.frame>=surge.from||current.landed.size)&&current.frame<=surge.until&&(actor.customSurge||again)){current.surge=true;actor.customPress=world.t;}
  delete actor.customSurge;
  if(!current.surge||current.frame<(surge.start??surge.from)||!canAfford(actor,surge.into)||!allowed(actor,surge.into))return false;
  const move=surge.into,frame=move.phases[0].key===current.move.phases[0].key||surge.carry?Math.max(1,Math.round(current.frame*move.phases[0].end/current.move.phases[0].end)):1;
  if(world.t!==undefined)world.pool.clear(side);
  actor.customAttack={move,frame,airborne:current.airborne,jumped:current.jumped,surged:true,route:current.route,
   landed:new Set([...current.landed].filter(range=>move.active[range]?.[0]<=frame))};
  pay(actor,move);
  return true;
 }
 // A press of several buttons split over a few frames: the first one starts a move of its own, so for the first 3 frames of that a move with more
 // buttons and the same route (and the meter for it) replaces it, as if it had started instead: two punches or kicks with the same motion, or
 // all three and both of one strength, which have their own motion or none.
 function replacement(world,side,actor,current,stance,gap){
  const first=current.move,token=first.input.at(-1);
  if(current.frame>3||current.landed.size||first.followUp||first.role||first.throw||!isButton(token))return undefined;
  const motion=first.input.slice(0,-1).join(' '),airborne=(actor.read(0x98,4)|0)>0,pressed=buttons[token]||pairs[token];
  return actor.customFighter.moves.find(move=>{
   const last=move.input.at(-1);
   return together(last)>together(token)&&(pairs[last]&pressed)===pressed&&!move.followUp&&!move.finish&&!move.role&&!(move.throw&&!move.throw.air)
    &&(last==='PP'||last==='KK'?move.input.slice(0,-1).join(' ')===motion:move.input.length>=first.input.length||first.input.length<=2)
    &&(move.stance===stance||!airborne&&move.stance==='any')&&(move.cancel?.state??null)===(current.route??null)&&(!move.after||move.after.includes(current.before?.move.name))
    &&gap<move.maxDistance&&meterUnits(actor)+(first.meterCost?price(actor,first):0)+1e-6>=price(actor,move)&&allowed(actor,move,first)
    &&matches(move.input,world.histories[side],!!(actor.read(0x24)&128));
  });
 }
 function upgrade(world,side,actor,current,stance,gap){
  const move=replacement(world,side,actor,current,stance,gap),first=current.move;
  if(!move)return false;
  if(first.meterCost){addMeter(actor,price(actor,first));world.stats?.superTaken(side);}
  globalThis.KINative2013?.giveBack(actor,first);
  actor.customAttack={move,frame:1,airborne:current.airborne,landed:new Set(),route:current.route,before:current.before};
  marked(actor,move);
  actor.customPress=world.t;
  if(move.meterCost)world.stats?.superMove(side);
  pay(actor,move);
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
  marked(actor,move);
  globalThis.KINative2013?.take(actor,move);
  if(move.airJump)actor.customAirJumped=(actor.customAirJumped||0)+1;
 }
 // The jump of a fighter with its own arc: take-off frames on the ground (a special can still replace them), then the
 // native jump with this fighter's launch speed and gravity.
 function leap(actor,opponent,held,context={}){
  const jump=actor.customFighter.jump;
  if(!jump)return KINativeLocomotion.jump(actor,opponent,held,context);
  const s16=value=>value<<16>>16;
  let state=actor.customLeap;
  if(!state){
   if(context.movementLocked||context.noJump||(actor.read(0x98,4)|0)!==0||!(actor.read(0x50,2)&held&64)||actor.read(0x46)||!actor.read(0x54,2)
      ||(context.stageState||0)>=33||actor.read(0x2C)&28||actor.definition.game===2&&actor.read(-0x1F2,2))return false;
   const toward=((opponent.read(0x68,4)-actor.read(0x68,4))|0)>=0?512:256;
   const direction=held&toward?'forward':held&(toward^768)?'back':'up';
   state=actor.customLeap={direction,held:64|(held&768),frame:0};
   delete actor.customLanding;
  }else state.frame++;
  const arc=jump[state.direction];
  if(state.frame<arc.start){actor.write(0x2C,1,actor.read(0x2C)&~1|4);return false;}
  delete actor.customLeap;
  actor.write(0x2C,1,actor.read(0x2C)&~4);
  if(!KINativeLocomotion.jump(actor,opponent,state.held,context))return false;
  if(arc.frames){
   // Speeds move a fighter 25/32 of their value a frame; gravity takes the same share off the vertical one.
   const fall=8*arc.height*256*1.28/arc.frames**2;
   actor.write(0x10,4,Math.round(fall*(arc.frames+1)/2));actor.write(0x3C,2,Math.round(fall*1.28));
   if(arc.distance&&state.direction!=='up')actor.write(0x28,2,Math.round(Math.sign(s16(actor.read(0x28,2)))*arc.distance*256*1.28/arc.frames)&0xFFFF);
  }
  return true;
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
 const LANDINGS={jump:'land',jumpForward:'landForward',jumpBack:'landBack'},STARTS={up:'jumpStart',forward:'jumpForwardStart',back:'jumpBackStart'};
 // Between two 2013 fighters the match stands still for the start of a shadow move (native-ki2013.js: flash): only the one who does it goes on.
 function flashing(world,side){
  const actor=world.actors[side],attack=actor.customAttack;
  if(!(attack?.frame<attack?.move.flash)||world.match.paused||!pack2013(...world.actors.slice(0,2)))return;
  attack.frame++;
  const sample=pose(actor,world.fighterT),action=sample.phase?.soundAction;
  actor.customFrame=shown(actor,sample,world.fighterT);
  if(action!==undefined)world.options.onFighterCue?.(side,action,'frame',action,sample.frame,actor.customInstinctOn>0);
 }
 // The in-between frames for a change of animation, or nothing. "changed" is what was showing the frame before.
 function blendFor(pack,changed,key){
  let found,best=Infinity;
  const length=pack.lengths.get(changed.key);
  for(const blend of pack.blends)if(blend.from===changed.key&&blend.to===key){
   const apart=Math.abs(blend.frame-changed.frame),distance=changed.loop?Math.min(apart,length-apart):apart;
   if(distance<best){best=distance;found=blend;}
  }
  if(found&&(changed.loop||best<=2))return found;
  // a move that ends into a walk or a crouch: near enough to standing
  return changed.attack&&key!=='main:0:0'?pack.blends.find(blend=>blend.from==='main:0:0'&&blend.to===key):undefined;
 }
 // What to draw: the pose itself, or a blend into it. The hurtboxes stay the pose's own.
 function shown(actor,sample,tick){
  const pack=actor.customFighter,before=actor.customShown,attack=!!actor.customAttack;
  if(before&&before.key!==sample.key){
   // A blend cut short (quarter circles do it on every direction) goes back the way it came, or on from whichever of its
   // two ends is nearer: never through a pose the fighter had not reached.
   const cut=actor.customBlend,done=cut?(tick-cut.start)/pack.lengths.get(cut.key):1;
   const source=cut&&done<.5&&cut.from.key!==sample.key?cut.from:before;
   const blend=attack||tick-before.tick>2?undefined:blendFor(pack,source,sample.key);
   const skip=blend&&cut&&cut.from.key===sample.key?Math.floor((1-Math.min(1,done))*pack.lengths.get(blend.key)):0;
   actor.customBlend=blend?{key:blend.key,from:source,start:tick-skip}:null;
  }
  actor.customShown={key:sample.key,frame:sample.frame,tick,attack,loop:!attack&&!!sample.loop};
  const blend=actor.customBlend,frame=blend?1+tick-blend.start:0;
  if(!blend||attack||frame<1||frame>pack.lengths.get(blend.key)){actor.customBlend=null;return sample;}
  return {...sample,key:blend.key,frame};
 }
 function pose(actor,tick){
  const pack=actor.customFighter,attack=actor.customAttack;
  // the launch itself counts: the height is still 0 on that frame
  const launched=actor.read(0x2C)&2&&actor.read(0x2E,2)===1&&(actor.read(0x10,4)|0)>0&&!(actor.read(0x2C)&24);
  const inAir=(actor.read(0x98,4)|0)>0||!!launched,air=actor.customAir;
  if(inAir&&!air)actor.customAir={start:tick,pick:'jump'};
  else if(!inAir&&air){
   const key=pack.poses[LANDINGS[air.pick]]||pack.poses.land;
   actor.customLanding=key&&!attack&&!(actor.read(0x2C)&24)&&actor.read(0x54,2)?{key,start:tick}:null;
   delete actor.customAir;
  }
  if(attack)actor.customLanding=null;
  else if(actor.customLeap){
   const key=pack.poses[STARTS[actor.customLeap.direction]]||pack.poses.jumpStart;
   if(key)return {key,frame:Math.min(pack.lengths.get(key),1+actor.customLeap.frame),sound:pack.soundActions.get(key)};
  }
  if(attack){
   const phase=attack.move.phases.find(phase=>attack.frame<=phase.end);
   if(attack.walking&&phase.walk)return {key:phase.walk,frame:1+tick%pack.lengths.get(phase.walk),phase};
   return {key:phase.key,frame:attack.frame-phase.start,phase};
  }
  const flags=actor.read(0x2C),walk=actor.read(0x34,2)===1;
  if(actor.customTaunt!=null){
   const key=pack.poses.taunt,frame=1+Math.max(0,tick-actor.customTaunt);
   if(key&&frame<=pack.lengths.get(key)&&!(flags&31)&&!walk&&actor.read(0x54,2)&&!actor.read(0x98,4))return {key,frame,sound:pack.soundActions.get(key)};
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
  const kind=flags&16?(low&&pack.poses.crouchHit?'crouchHit':'hit'):flags&8?(low&&pack.poses.crouchBlock?'crouchBlock':'block'):inAir?'jump':flags&1?'crouch':
   walk?(actor.read(0x38,2)===0?'idle':actor.customWalkingBack?'back':'walk'):'idle';
  // A jump shows its direction's clip: the horizontal jump speed (+28) against the sign of the source fighter's forward
  // jump entry (jump table KI1 88033AB4 / KI2 8802FC94, +16), so it follows the jump the fighter is really making.
  let pick=kind;
  if(kind==='jump'){
   const speed=(actor.read(0x28,2)<<16)>>16,{image,game,type}=actor.definition;
   if(speed){const forward=(image.u16(image.u32((game===1?0x88033AB4:0x8802FC94)+type*4)+16)<<16)>>16;pick=Math.sign(speed)===Math.sign(forward)?'jumpForward':'jumpBack';}
   if(actor.customAir)actor.customAir.pick=pick;
  }
  if(actor.customLanding){
   const {key,start}=actor.customLanding,frame=1+tick-start;
   if(kind==='idle'&&frame>=1&&frame<=pack.lengths.get(key))return {key,frame,sound:pack.soundActions.get(key)};
   actor.customLanding=null;
  }
  const key=pack.poses[pick]||pack.poses[kind]||(kind==='back'&&pack.poses.walk)||'main:0:0';
  const length=pack.lengths.get(key);
  if(actor.customPose?.key!==key)actor.customPose={key,start:tick};
  // the arc's clip follows the time in the air, so an attack that ends up there does not start it over
  const elapsed=Math.max(0,tick-(kind==='jump'&&actor.customAir?actor.customAir.start:actor.customPose.start));
  const frame=kind!=='crouch'&&kind!=='walk'&&kind!=='back'&&kind!=='idle'?Math.min(length-1,elapsed):elapsed%length;
  return {key,frame:1+frame,loop:kind==='idle'||kind==='walk'||kind==='back'||kind==='crouch'};
 }
 // White health (KI 2013's potential damage): "customWhite" on the victim is life that is still theirs until an ender takes
 // it. It waits while the combo runs, a breaker halves it, and from two seconds after the combo it goes away, faster and
 // faster (percent of a life bar a second, from defaultdamagescaling.xml).
 const HEAL=[[18,90],[15,70],[12,50],[9,30],[6,15],[2,5]];
 function whiteDamage(victim,move,damage,count,serial,least){
  if(!(damage.damage>0)||!Number.isFinite(damage.rawAfter))return damage;
  const loss=damage.before-damage.rawAfter,waiting=victim.customWhite?.amount||0;
  let taken=loss;
  if(move.cashOut){taken+=waiting;delete victim.customWhite;}
  else if(move.white&&count>=2){
   taken=Math.round(loss*move.white.now);
   victim.customWhite={amount:waiting+Math.round(loss*move.white.later),time:0,bar:victim.read(0x8F),serial};
  }else if(victim.customWhite)victim.customWhite.time=0;
  if(taken===loss)return damage;
  const raw=Math.min(damage.before,Math.max(least,damage.before-taken)),after=Math.max(0,raw);
  victim.write(0x54,2,after);
  return Object.freeze({...damage,after,rawAfter:raw,damage:damage.before-after});
 }
 // A guarded hit between two KI (2013) fighters: versus.chip points of the life bar.
 function chipDamage(victim,chip,damage,least){
  const raw=Math.min(damage.before,Math.max(least,damage.before-chip*256)),after=Math.max(0,raw);
  victim.write(0x54,2,after);
  return Object.freeze({...damage,after,rawAfter:raw,damage:damage.before-after});
 }
 function heal(world,side){
  const actor=world.actors[side],white=actor.customWhite,health=actor.read(0x54,2),serial=world.sceneState.breakers?.[side]?.serial||0;
  if(!white)return;
  const live=world.training||world.match.phase==='fight',reacting=!!(actor.read(0x2C)&16);
  if(!live||!health||white.bar!==actor.read(0x8F)||world.sceneState.finisher||world.sceneState.ultra||health>=0x7800&&!reacting){delete actor.customWhite;return;}
  if(serial!==white.serial){white.serial=serial;white.amount>>=1;white.time=0;}
  if(world.actors[side^1].read(0x8D)||reacting)white.time=0;
  else{
   const seconds=++white.time/60,rate=HEAL.find(([from])=>seconds>=from)?.[1]||0;
   white.amount-=Math.round(0x7800*rate/6000);
  }
  if(white.amount<=0)delete actor.customWhite;
 }
 function advance(world){
  heal(world,0);heal(world,1);
  for(const actor of world.actors.slice(0,2))globalThis.KINative2013?.tick(actor);
  globalThis.KINative2013?.advance(world);
  for(const actor of world.actors.slice(0,2)){
   const pack=actor.customFighter;
   if(!pack?.meter.damageGain)continue;
   const health=actor.read(0x54,2);
   if(actor.customMeterHealth!==undefined&&health<actor.customMeterHealth&&!actor.customMeterTold)addMeter(actor,(actor.customMeterHealth-health)*pack.meter.damageGain);
   actor.customMeterHealth=health;delete actor.customMeterTold;
  }
  if(world.sceneState.customFinish)finish(world);
  for(const shot of world.customShots){
   shot.age++;
   shot.x+=shot.dx;shot.z+=shot.dz;shot.y+=shot.dy;
   if(shot.spec.ownSound!==undefined&&shot.age<=255)world.options.onFighterCue?.(shot.side,shot.spec.ownSound,'frame',shot.spec.ownSound,shot.age);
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
     const running=phases.find(phase=>attack.frame<=phase.end);
     if(running?.run){
      const forward=actor.read(0x24)&128?256:512;
      attack.ran=(attack.ran||0)+1;
      if(!(world.held[side]&forward)&&attack.ran>1||attack.ran>=running.run)attack.frame=running.end+1;
      else if(attack.frame>=running.end)attack.frame=running.start+1;
     }
     const index=phases.findIndex(phase=>attack.frame<=phase.end),phase=phases[index],dive=phase?.untilLanding?phase:phases[(index<0?phases.length:index)-1];
     if(dive?.untilLanding){
      const ranges=attack.move.active.filter(([start,end])=>start<=dive.end&&end>dive.start);
      const hold=ranges.length?Math.min(dive.end,Math.max(...ranges.map(range=>range[1]))):dive.end;
      if(!airborne&&phase===dive&&attack.frame>dive.start+1)attack.frame=dive.end+1;
      else if(airborne&&!attack.released&&attack.frame>hold)attack.frame=hold;
     }
     if(attack.frame>attack.move.length)end(actor);   // the landing was its last phase
    }}
   // The KI2 idle script starts over now and then and stands him up for a frame while down is held.
   if(actor.customCrouching&&!actor.customAttack&&!(actor.read(0x2C)&31)&&!(actor.read(0x98,4)|0)&&world.held[side]&128)actor.write(0x2C,1,actor.read(0x2C)|1);
   const back=actor.read(0x24)&128?512:256;
   actor.customWalkingBack=!!(world.held[side]&back);
   const sample=pose(actor,world.fighterT);
   actor.customFrame=shown(actor,sample,world.fighterT);
   const boxes=actor.customFighter.collision[sample.key+'/'+sample.frame];
   const attack=actor.customAttack;
   const active=!attack?.rested&&attack?.move.active.some(([start,end])=>start<=attack.frame&&attack.frame<=end);
   actor.customBoxes={hit:active?attack.move.hold?[[-176,-140,352,150]]:attack.move.finish?[[-16,-140,176,150]]:globalThis.KINative2013?.lent(world,actor,attack,boxes?.hit)||boxes?.hit||[]:[],hurt:boxes?.hurt||[]};
   // held back on one frame (charge): what that frame does has been done
   const waits=attack?.waits===world.t,action=sample.phase?.soundAction??sample.sound;
   if(action!==undefined&&!waits)world.options.onFighterCue?.(side,action,'frame',action,sample.frame,actor.customInstinctOn>0);   // (his blows sound different in Instinct)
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
   actor.customThrough=!!(sample.phase?.path&&!sample.phase.slide&&sample.phase.homing!==true||sample.phase?.zip||sample.phase?.teleport?.over<0||Number.isFinite(sample.phase?.homing));   // it passes the other body instead of pushing it
   if(!sample.phase||waits||world.sceneState.ringOut||world.sceneState.finisher&&!attack?.move.finish)continue;
   if(sample.phase.jump&&!(attack.jumps||=new Set()).has(sample.phase.start)){attack.jumps.add(sample.phase.start);jump(world,side,sample.phase.jump);}
   const opponent=world.actors[side^1],flip=!!(actor.read(0x24)&128);
   const toward=flip===(((opponent.read(0x68,4)-actor.read(0x68,4))|0)<0),sign=(side?-1:1)*(toward?1:-1);
   const [x,z]=world.cameraDirection.map(value=>value*sign);
   if(sample.phase.teleport){
    const {height,over}=sample.phase.teleport,left=sample.phase.end-sample.phase.start-sample.frame+1,at=actor.read(0x98,4)|0;
    if(!at&&sample.frame===1)jump(world,side,'up');
    const rise=Math.round((Math.max(at,height*256)-at)/left);
    actor.write(0x0C,4,(actor.read(0x0C,4)|0)+rise);actor.write(0x98,4,at+rise);
    actor.write(0x10,4,0);actor.write(0x28,2,0);
    if(over!==undefined){
     const dx=((opponent.read(4,4)|0)-(actor.read(4,4)|0))/256,dz=((opponent.read(8,4)|0)-(actor.read(8,4)|0))/256;
     // (behind them: along the line he left on, for he turns round as he passes)
     if(over<0&&!attack.teleportWay){const far=Math.hypot(dx,dz);attack.teleportWay=far?[dx/far,dz/far]:[x/256,z/256];}
     const [ahead,aside]=over<0?attack.teleportWay:[0,0],step=over<0?(dx*ahead+dz*aside-over)*256/left:toward?(Math.hypot(dx,dz)-over)/left:0;
     actor.write(4,4,actor.read(4,4)+Math.round((over<0?ahead:x)*step));actor.write(8,4,actor.read(8,4)+Math.round((over<0?aside:z)*step));
    }
   }
   if(sample.phase.path){
    // slide: along the ground, pushing like any walk; homing: no farther than the opponent (a number: than so many pixels from their middle,
    // for a blow that only reaches somebody closer than the two bodies stand)
    const at=actor.read(0x98,4)|0,[step,rise]=sample.phase.path[sample.frame-1]||[0,0];
    let ahead=step;
    // (whoever is behind him by now does not stop a slide)
    if(ahead>0&&(sample.phase.homing===true||sample.phase.slide&&sample.phase.homing!==false)&&(toward||!sample.phase.slide))ahead=toward?Math.max(0,Math.min(ahead,Math.hypot(((opponent.read(4,4)|0)-(actor.read(4,4)|0))/256,((opponent.read(8,4)|0)-(actor.read(8,4)|0))/256)-(sample.phase.homing===true?KINativeBodies.width(actor)+KINativeBodies.width(opponent):sample.phase.homing))):0;
    for(let skipped=attack.pathSkip||0;skipped>0;skipped--)ahead+=sample.phase.path[sample.frame-1-skipped]?.[0]||0;
    attack.pathSkip=0;
    const base=attack.pathBase??=at,height=Math.max(0,base+Math.round(rise*256));
    actor.write(4,4,actor.read(4,4)+Math.round(x*ahead));actor.write(8,4,actor.read(8,4)+Math.round(z*ahead));
    if(at>0||height>0){
     if(!at&&!(actor.read(0x2C)&2))jump(world,side,'up');
     actor.write(0x28,2,0);
     if(height<=512)actor.write(0x10,4,-1024);
     else{actor.write(0x0C,4,(actor.read(0x0C,4)|0)+height-at);actor.write(0x98,4,height);actor.write(0x10,4,0);}
    }
    // rush: it touched, so what is left goes by faster, to be over when the game's is
    const settle=attack.move.settle;
    if(settle?.rush&&attack.landed.has(attack.move.active.length-1)){
     // (only the way itself: the landing after it keeps its length)
     const wait=attack.guarded?settle.block:settle.hit,phases=attack.move.phases.filter(phase=>phase.end>attack.frame);
     const size=phase=>phase.end-Math.max(phase.start,attack.frame),flight=phases.filter(phase=>phase.path).reduce((sum,phase)=>sum+size(phase),0),rest=phases.filter(phase=>!phase.path).reduce((sum,phase)=>sum+size(phase),0);
     attack.rush??=wait?Math.max(1,flight/Math.max(4,wait-rest)):1;
     attack.rushed=(attack.rushed||0)+attack.rush-1;
     const skip=Math.max(0,Math.min(Math.floor(attack.rushed),sample.phase.end-1-attack.frame));
     attack.rushed-=Math.floor(attack.rushed);attack.frame+=skip;attack.pathSkip=skip;
    }
   }
   if(sample.phase.zip){
    const {zip}=sample.phase,at=actor.read(0x98,4)|0;let ahead=zip.x,up=zip.y,arrived=false;
    if(!at&&up>0&&sample.frame===1)jump(world,side,'up');
    if(zip.catch&&attack.landed.size){
     // hooked: along the line to them, until the bodies meet
     const speed=Math.hypot(zip.x,zip.y),gap=Math.hypot(((opponent.read(4,4)|0)-(actor.read(4,4)|0))/256,((opponent.read(8,4)|0)-(actor.read(8,4)|0))/256)-KINativeBodies.width(actor)-KINativeBodies.width(opponent);
     const climb=((opponent.read(0x98,4)|0)-at)/256+(at>0?24:0);
     ahead=toward?Math.max(0,Math.min(speed,gap)):0;up=at>0||up>0?Math.max(-speed,Math.min(speed,climb)):0;
     arrived=gap<=1&&sample.frame>2;
    }
    actor.write(4,4,actor.read(4,4)+Math.round(x*ahead));actor.write(8,4,actor.read(8,4)+Math.round(z*ahead));
    if(at>0||up>0){
     const rise=Math.round(up*256);
     actor.write(0x28,2,0);
     if(at+rise<=512)actor.write(0x10,4,-1024);   // the ground takes over
     else{actor.write(0x0C,4,(actor.read(0x0C,4)|0)+rise);actor.write(0x98,4,at+rise);actor.write(0x10,4,0);}
    }
    if(arrived)attack.frame=sample.phase.end;
   }
   // stopOnHit: a dash that halts once the move connects (it stays on the opponent instead of passing them).
   // endOnHit: the phase (a dash into the opponent) gives way to the next one as soon as the move connects.
   // (only a hit of its own: a blow in an earlier phase does not count)
   const touched=attack.landed.size>0&&attack.move.active.some((range,index)=>attack.landed.has(index)&&range[1]>sample.phase.start&&range[0]<=sample.phase.end);
   if(sample.phase.endOnHit&&touched&&attack.frame<sample.phase.end){attack.frame=sample.phase.end;attack.released=true;}
   // fall: the phase drives the fighter down at that many height units a frame (vertical speed +10, 1/256 units).
   // fallAfter: the first frames of the phase (its startup) hang in the air before the drop.
   // A dive that ends on hit (released) stops dead where it connected, so the next phase starts from there.
   if(sample.phase.fall&&(actor.read(0x98,4)|0)>0)actor.write(0x10,4,sample.frame<=sample.phase.fallAfter||attack.released&&sample.phase.endOnHit?0:-Math.round(sample.phase.fall*256));
   globalThis.KINative2013?.drawIn(world,side,attack);
   // travelFrames: the velocity applies to the phase's first frames only (a lunge that then recovers in place).
   if(sample.phase.velocityX&&sample.frame<=sample.phase.travelFrames&&!(sample.phase.stopOnHit&&touched)){
    // homing: the pull toward the opponent stops once the two bodies meet (it never carries the fighter past them), or
    // with a number at that distance between their centres (a stomp that comes down on top of them).
    let speed=sample.phase.velocityX;
    if(sample.phase.ride&&world.held[side]&back)speed*=sample.phase.ride.slow;
    if(sample.phase.homing!==false){
     const centres=Math.hypot(((opponent.read(4,4)|0)-(actor.read(4,4)|0))/256,((opponent.read(8,4)|0)-(actor.read(8,4)|0))/256);
     const gap=centres-(sample.phase.homing===true?KINativeBodies.width(actor)+KINativeBodies.width(opponent):sample.phase.homing);
     speed=toward?Math.max(0,Math.min(speed,gap)):0;
    }
    actor.write(4,4,actor.read(4,4)+Math.round(x*speed));
    actor.write(8,4,actor.read(8,4)+Math.round(z*speed));
   }
   for(const spec of sample.phase.projectiles)if(spec.tick===sample.frame&&world.customShots.length<32)shoot(world,side,spec,attack);
  }
 }
 function shoot(world,side,spec,attack){
  const actor=world.actors[side],opponent=world.actors[side^1],flip=!!(actor.read(0x24)&128);
  const toward=flip===(((opponent.read(0x68,4)-actor.read(0x68,4))|0)<0),sign=(side?-1:1)*(toward?1:-1);
  const [x,z]=world.cameraDirection.map(value=>value*sign),shot={side,spec,flip,age:0,landed:new Set(),attack,
   x:(actor.read(4,4)|0)+Math.round(x*spec.offset[0]),z:(actor.read(8,4)|0)+Math.round(z*spec.offset[0]),
   y:(actor.read(0x0C,4)|0)-Math.round(256*spec.offset[1]),
   dx:Math.round(x*spec.velocity[0]),dz:Math.round(z*spec.velocity[0]),dy:-Math.round(256*spec.velocity[1])};
  world.customShots.push(shot);
  return shot;
 }
 // The move list as the main cast has it: categories in the game's own terms (from the export, else worked out from what
 // a move is), one line for a move's three strengths.
 const SECTIONS=['Finishers','Combat Tools','Special Moves','Surge Moves','Shadow Moves','Super Moves','Command Normals','Special Openers','Normal Openers and Auto Double','Linkers','Enders','Normals'];
 function categoryOf(move,shadow){
  if(move.finish)return 'Finishers';
  if(move.category)return move.category;
  if(/\bEnder\b/i.test(move.name))return 'Enders';
  if(/\bLinker\b/i.test(move.name))return 'Linkers';
  if(/\bAuto[- ]?Double\b/i.test(move.name))return 'Normal Openers and Auto Double';
  if(move.meterCost)return shadow?'Shadow Moves':'Super Moves';
  const token=move.input.at(-1);
  if(Object.hasOwn(pairs,token)||move.input.length>2&&!move.dash)return 'Special Moves';
  return move.input.length===1&&!move.airJump?'Normals':'Command Normals';
 }
 // What a move asks for, in the few words its line has room for: the mode, what it uses up, the move it follows.
 const plainName=name=>name.replace(/ \((Quick|Medium|Fierce)\)$/,'').replace(/ (\d)$/,'').replace(/ ([QMF][PK])$/,'');
 const either=names=>names.length<4?names.join(', ').replace(/, ([^,]*)$/,' or $1'):names[0]+', '+names[1]+' and others';
 function conditionWords(pack,move){
  const shown=name=>name==='instinct'?'Instinct':name,ownName=name=>name[0]===name[0].toLowerCase()&&name!=='instinct',words=[];
  const modes=(move.mode||[]).filter(name=>!ownName(name.replace(/^!/,''))),yes=modes.filter(name=>name[0]!=='!');
  if(yes.length)words.push('in '+either(yes.map(shown)));
  else if(modes.length)words.push('not in '+either(modes.map(name=>shown(name.slice(1)))));
  for(const [key,verb] of [['spends','uses '],['needs','needs ']]){
   const names=Object.keys(move[key]||{}).filter(name=>!ownName(name)&&(key==='spends'||!move.spends?.[name]));
   if(names.length)words.push(verb+names.map(name=>(pack.stock?.[name]?.max===1?'':move[key][name]+' ')+name).join(' and '));
  }
  if(move.after&&!move.finish&&!/\b(after|during)\b/i.test(move.name)){
   const from=[...new Set(move.after.map(name=>plainName(name).replace(/ Close /,' ')))].filter(name=>name!==plainName(move.name)),normal=/^(Standing|Crouching|Air|Jumping) .*(Punch|Kick)$/;
   if(from.length)words.push('after '+(from.length>3&&from.every(name=>normal.test(name))?'another normal':either(from)));
  }
  if(move.stance==='air'&&!/\b(air|jump\w*|aerial)\b/i.test(move.name)&&!move.after)words.push('in the air');
  if(move.charge){const name=move.charge.intoName||'',into=plainName(name).replace(/ Hold$/,''),strength=/ \((\w+)\)$/.exec(name)?.[1];   // held longer it may be another strength, or another move
   words.push('hold the button'+(into&&into!==plainName(move.name)?' for '+into:strength&&!move.name.endsWith('('+strength+')')?' for '+strength:''));}
  return words.join(', ');
 }
 // A chain has a move for every button and every step ("Barrage QP 2", "Barrage FK 2", "Barrage QP 3" ...): the later steps go into the
 // line of the first. Returns the step a move goes on from, or 0.
 function chainStep(move){
  const step=+(/ (\d)$/.exec(move.name)?.[1]||0),stem=plainName(move.name);
  return step>1&&move.after?.some(name=>plainName(name)===stem&&+(/ (\d)$/.exec(name)?.[1]||1)===step-1||/^(Standing|Crouching) /.test(stem)&&name===stem)?step:0;
 }
 function commandSections(pack){
  const shadow=/shadow/i.test(pack.meter?.name||''),sections=new Map(SECTIONS.map(name=>[name,new Map()])),steps=new Map();
  for(const move of pack.moves){const step=chainStep(move),stem=plainName(move.name);if(step)steps.set(stem,Math.max(step,steps.get(stem)||0));}
  const put=(name,move)=>{
   if(!sections.has(name))sections.set(name,new Map());
   const motion=move.input.slice(0,-1),token=move.input.at(-1),strength=/ \((Quick|Medium|Fierce)\)$/.exec(move.name),each=/ ([QMF][PK])( \d)?$/.exec(move.name);
   const plain=strength?move.name.slice(0,strength.index):each?move.name.slice(0,each.index):move.name,lines=sections.get(name);
   const key=plain+' '+move.stance+' '+motion.join(' ')+' '+(each?'any':strength?buttons[token]&7?'P':'K':token);
   const line=lines.get(key)||lines.set(key,{move,plain,motion,tokens:[],strength:!!strength||!!each,asks:new Set()}).get(key);
   line.asks.add(conditionWords(pack,move));
   for(const each of move.role==='breaker'?['QPQK','MPMK','FPFK']:[token])if(!line.tokens.includes(each))line.tokens.push(each);   // the strength is the player's guess
  };
  for(const move of pack.moves)if(!move.followUp&&!chainStep(move)){
   // the special's own input, then its button again
   if(move.surge&&!move.cancel){const limb=buttons[move.input.at(-1)]&7?'P':'K',base=move.name.replace(/ \(\w+\)$/,'');
    sections.get('Surge Moves').set(base+move.stance,{move:{...move,input:[]},plain:move.surge.label??move.surge.move,motion:[...move.input.slice(0,-1),'+',limb],tokens:[limb],strength:false,surge:true});}
   const category=categoryOf(move,shadow);
   put(category,move);
   if(move.opener&&category!=='Special Openers')put('Special Openers',move);
  }
  // an opener that looks the same as in its own category is not listed again: there it says that it opens a combo
  const alike=(one,other)=>one.plain===other.plain&&one.move.stance===other.move.stance&&one.motion.join()===other.motion.join()&&one.tokens.join()===other.tokens.join();
  for(const [key,line] of sections.get('Special Openers'))for(const [name,lines] of sections)if(name!=='Special Openers')for(const other of lines.values())
   if(!other.surge&&alike(line,other)){other.opens=true;sections.get('Special Openers').delete(key);}
  const order=Object.keys(buttons);
  // (a line of several moves says what one of them asks for only when none of them comes out without it)
  const asked=line=>{const asks=[...line.asks],words=asks.includes('')?'':asks.slice(0,2).join(' or '),last=steps.get(plainName(line.move.name));
   return [line.opens&&'combo opener',words,last&&(/^(Standing|Crouching) /.test(line.plain)?'up to '+last+' in a row':'up to step '+last)].filter(Boolean).join(', ');};
  return [...sections].filter(([,lines])=>lines.size).map(([name,lines])=>({name,moves:[...lines.values()].map(line=>{
   const tokens=line.tokens.slice().sort((a,b)=>order.indexOf(a)-order.indexOf(b)),limb=tokens.every(token=>buttons[token]&7)?'P':'K';
   if(line.surge)return {...line.move,name:line.plain,meterCost:line.move.surge.into.meterCost,input:[...line.motion,'+',...tokens]};
   const all=tokens.length===6&&tokens.every(token=>token.length===2),words=asked(line);
   const last=all?['P','or','K']:tokens.length===3&&line.move.role!=='breaker'&&tokens.every(token=>!(buttons[token]&7)===(limb==='K'))?[limb]:tokens.flatMap((token,index)=>index?['or',token]:[token]);
   const mode=/ \(([^)]+)\)$/.exec(line.move.name)?.[1],title=line.strength&&tokens.length>1?line.plain:line.move.mode?.includes(mode)?line.move.name.slice(0,-mode.length-3):line.move.name;   // ("Swing (Mage)": "in Mage" says it)
   return {...line.move,name:title+(words?' ('+words+')':''),
    input:[...line.motion,...(line.motion.length&&!Object.hasOwn(directions,tokens[0])?['+']:[]),...last]};
  }).sort((a,b)=>name==='Normals'?rank(a)-rank(b):Number(a.stance==='air')-Number(b.stance==='air')||Number(!!a.after&&!a.finish)-Number(!!b.after&&!b.finish))}));
 }
 const rank=move=>['stand','any','crouch','air'].indexOf(move.stance)*20+(Number.isFinite(move.maxDistance)?10:0)+Object.keys(buttons).indexOf(move.input.at(-1));
 function shotFrame(shot){return shot.spec.loop?1+shot.age%shot.spec.frames:Math.min(shot.age+1,shot.spec.frames);}
 globalThis.KINativeCustomFighter=Object.freeze({load,commandSections,input,jump:leap,end,advance,begin,onward,spend,shoot,leapTo:jump,shotFrame,contact,meterUnits,addMeter,ready,whiteDamage,chipDamage,settled,flashing});
})();
