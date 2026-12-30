// Ultimate CPU ownership; decisions and learning come from the fighter's arcade AI.
(function(){
'use strict';
// Imported (standalone) fighters: the arcade AI knows only its own cast's moves, so on them it walks, blocks, jumps and
// presses buttons. The pilot adds their specials, meter moves and combos by playing the real inputs.
// Per level, in thousandths: a button press becomes a special; an idle moment does; a hit is followed up; and the most
// follow-ups in one combo.
const PILOT=[[60,20,150,1],[150,60,350,2],[280,120,600,3],[400,180,760,4],[520,240,880,5],[650,300,960,6]];
const STICK={U:64,UF:576,F:512,DF:640,D:128,DB:384,B:256,UB:320},BUTTON={QP:1,MP:2,FP:4,QK:8,MK:16,FK:32,PP:3,KK:24,PPP:7,KKK:56,QPQK:9,MPMK:18,FPFK:36};
class Pilot {
 constructor(level){this.level=level;this.plan=null;this.attack=null;this.links=0;this.idle=0;this.wait=0;this.motion=99;}
 // How a move covers ground, in screen pixels from the fighter's origin: its boxes, its travel, and whether it shoots.
 // grab: a throw with an input of its own. readies: no attack, but a change of stance or something to keep for later.
 static study(pack){
  if(pack.study)return pack.study;
  const routes=new Set(pack.moves.filter(move=>move.cancel).map(move=>move.cancel.state)),study=new Map();
  for(const move of pack.moves){
   const shoots=move.phases.some(phase=>phase.projectiles.length),grab=move.throw?.air===true,harmless=!move.active.length&&!shoots&&!grab;
   const readies=harmless&&(move.setMode!==undefined||!!move.gives);
   if(move.followUp||move.finish||move.airJump||move.role||move.throw&&!grab||harmless&&!readies)continue;   // (the plain throw: KINative2013.think)
   let reach=0,height=0,travel=0;
   for(const phase of move.phases)for(let frame=phase.start+1;frame<=phase.end;frame++){
    if(frame-phase.start<=(phase.travelFrames??Infinity))travel+=phase.velocityX;
    if(move.active.some(([from,to])=>frame>=from&&frame<=to))for(const [x,y,w] of pack.collision[phase.key+'/'+(frame-phase.start)]?.hit||[]){
     reach=Math.max(reach,x+w+travel);height=Math.max(height,-y);
    }
   }
   study.set(move,{shoots,grab,readies,reach,height,special:move.input.length>=3||move.meterCost>0,
    // A move nothing cancels from closes the combo.
    ends:!move.phases.some(phase=>routes.has(phase.state))});
  }
  return pack.study=study;
 }
 roll(random,chance){return (random()>>>0)%1000<chance;}
 pick(random,list){return list.length?list[(random()>>>0)%list.length]:null;}
 // One of each strength and name is one choice, so a fighter with three fireballs does not throw only fireballs.
 choose(random,moves){
  const groups=new Map();
  for(const move of moves){const name=move.name.replace(/ \([^)]*\)$/,'');groups.set(name,[...(groups.get(name)||[]),move]);}
  return this.pick(random,this.pick(random,[...groups.values()])||[]);
 }
 begin(move){this.plan={move,step:0,tries:0};this.idle=0;}
 play(actor){
  // A lone button too soon after a stick motion would still count as that motion (an ender for an auto-double): wait.
  if(this.plan.move.input.length===1&&this.motion<20)return 0;
  const {plan}=this,{input}=plan.move,last=input.length-1;
  const flip=!!(actor.read(0x24)&128),stick=token=>{const word=STICK[token]||0;return flip?(word&192)|((word&256)<<1)|((word&512)>>1):word;};
  if(last)this.motion=0;
  if(plan.step<last)return stick(input[plan.step++]);
  // The button goes down with the last direction still held, so F+HK is F+HK. The game remembers an early press for a
  // few frames; if nothing comes of it, press again.
  if(plan.step++===last)return stick(input[last-1])|BUTTON[input[last]];
  if(++plan.tries>24){this.plan=null;return 0;}
  if(plan.tries%12===0)plan.step=last;
  return plan.tries<3?stick(input[last-1]):0;
 }
 tick(actor,opponent,pad,pressed,random,context,frame){
  this.motion++;
  const flags=actor.read(0x2C),current=actor.customAttack,airborne=(actor.read(0x98,4)|0)>0;
  globalThis.KINative2013?.think(actor,opponent,this.level,random,context,frame);
  if(flags&24||!actor.read(0x54,2)||!opponent.read(0x54,2)||context.finisher||context.ultra){this.plan=null;this.attack=null;this.links=0;return pad;}
  if(current!==this.attack){
   if(current||this.plan?.move.cancel)this.plan=null;   // it came out, something else did, or the move to follow is over
   this.links=current?.move.cancel&&this.attack?this.links+1:0;
   this.attack=current;this.asked=false;
  }
  // Whatever the arcade AI pressed before a plan is forgotten, or the game would still play it.
  if(this.plan){if(!this.plan.tries&&this.plan.step<this.plan.move.input.length)actor.customPress=frame-1;return this.play(actor);}
  const pack=actor.customFighter,study=Pilot.study(pack),[press,idle,follow,most]=PILOT[this.level];
  const units=KINativeCustomFighter.meterUnits(actor),rules=globalThis.KINative2013;
  const affordable=move=>units+1e-6>=(rules?.price(actor,move)??move.meterCost)&&(rules?.allowed(actor,move)??true);
  // Finishers and surges are asked for by name: the pilot has no three-button presses to make.
  const finisher=(!current||!this.asked)&&pack.moves.find(move=>move.finish&&(rules?.allowed(actor,move)??true)&&KINativeCustomFighter.ready(actor,opponent,move,context));
  if(finisher&&!airborne&&(current?current.landed.size>0:++this.wait%20===0)&&this.roll(random,follow)){actor.customFinish=finisher.finish;return pad&~63;}
  if(current?.move.surge&&!current.surgeAsked&&current.frame>=current.move.surge.from+2){
   current.surgeAsked=true;
   if(affordable(current.move.surge.into)&&(current.landed.size||current.move.phases.some(phase=>phase.projectiles.length))&&this.roll(random,follow>>1))actor.customSurge=true;
  }
  // A move that gets stronger while its button is held: now and then all the way.
  if(current?.move.charge&&current.frame<=current.move.charge.from){
   current.cpuHolds??=this.roll(random,follow>>1);
   if(current.cpuHolds)return pad&~63|BUTTON[current.move.input.at(-1)];
  }
  if(current){
   const phase=current.move.phases.find(phase=>current.frame<=phase.end);
   // Follow up a hit, decided once per move and never into a block.
   if(!this.asked&&(current.hit||current.landed.size)&&!(opponent.read(0x2C)&8)){
    const next=pack.moves.filter(move=>study.has(move)&&!study.get(move).grab&&!study.get(move).readies&&move.cancel&&move.cancel.state===phase?.state&&affordable(move)&&(rules?.reaches(opponent,move)??true)
     &&(move.stance==='any'||move.stance===(airborne?'air':'stand')));
    if(next.length&&current.frame-phase.start+1>=Math.min(...next.map(move=>move.cancel.minFrame))){
     this.asked=true;
     if(this.roll(random,follow)){
      const closing=next.filter(move=>study.get(move).ends),going=next.filter(move=>!study.get(move).ends);
      const close=closing.length&&(!going.length||this.links+1>=most||this.links>0&&this.roll(random,250));
      const move=this.choose(random,close?closing:going);
      if(move){this.begin(move);actor.customPress=frame-1;return this.play(actor);}
     }
    }
   }
   return pad&~63;   // what follows a move is decided above, not by leftover presses
  }
  const free=!(flags&(airborne?28:30))&&!context.movementLocked&&!context.roundTransition;
  const wants=free&&(pressed?this.roll(random,press):++this.idle>=30&&(this.idle=0,!airborne&&this.roll(random,idle)));
  if(!wants)return pad;
  const gap=context.fighterDistance/256,above=(opponent.read(0x98,4)|0)/256,width=KINativeBodies.width(opponent);
  const list=pack.moves.filter(move=>{
   const about=study.get(move);
   if(!about||move.cancel||gap>=move.maxDistance||(airborne?move.stance!=='air':move.stance==='air')||!affordable(move))return false;
   if(about.readies)return !airborne&&(gap>90||!!(opponent.read(0x2C)&16));   // there is time for it
   if(about.grab)return gap<=move.throw.reach+width+KINativeBodies.width(actor)&&(move.throw.against==='air'?above>0:!above);
   if(!about.special)return false;
   if(about.shoots)return gap>70||airborne;
   return gap<=about.reach+width&&above<=about.height;
  });
  const move=this.choose(random,list);
  if(!move)return pad;
  this.begin(move);actor.customPress=frame-1;return this.play(actor);
 }
}
class CPU {
 constructor(level=2){if(!Number.isInteger(level)||level<0||level>5)throw Error('Invalid CPU difficulty');this.level=level;this.reset();}
 reset(){this.decisions=0;this.arcade=null;this.inputWord=0;this.inputFrame=-1;this.pilot=null;}
 prepare(definition){if(this.arcade?.definition!==definition){if(this.arcade?.definition.image===definition.image)this.arcade.rebind(definition);else this.arcade=new KINativeArcadeAI(definition,this.level);}return this.arcade;}
 tick(actor,opponent,frame,random,context){
  context||={side:0,actors:[actor,opponent],opponent,matchRunning:true,fighterDistance:Math.abs((actor.read(4,4)|0)-(opponent.read(4,4)|0))};
  const ai=this.prepare(actor.definition),pad=ai.tick(actor,opponent,frame,random,context);
  this.decisions=ai.decisions;this.inputWord=ai.inputWord;this.inputFrame=frame;
  if(!actor.customFighter||!context.matchRunning)return pad;
  // Where the pilot steps in, its word replaces the arcade one whole: held buttons and the ones that went down.
  this.pilot||=new Pilot(this.level);
  const word=this.pilot.tick(actor,opponent,pad,ai.inputWord>>>16&63,random,context,frame);
  // (the arcade word can carry a button that went down with nothing held)
  if(word!==pad||this.pilot.plan||actor.customAttack)this.inputWord=word|((word&63&~(this.lastWord||0))<<16);
  this.lastWord=word;return word;
 }
}
globalThis.KINativeAI=Object.freeze({CPU});
})();
