// Breaker HUD/announcer state: KI1 88007BD8 / 8800B63C, KI2 8800C210 / 88013AD4.
(function(){'use strict';
const DURATION=160,VOICE=0x14EE;
const LOCKOUT=180,PAIRS=[9,18,36],catalogs=new WeakMap();
function strength(mask){for(let n=2;n>=0;n--)if(mask&PAIRS[n])return n;return null;}
function catalog(definition){let list=catalogs.get(definition);if(!list){list=[];for(const entry of new KINativeInputs(definition).list(0))for(const motion of entry.motions)if(!motion.unavailable&&motion.steps.some(s=>s.op===0xE8))list.push({entry,motion});catalogs.set(definition,list);}return list;}
function isMove(actor,id){return catalog(actor.definition).some(p=>p.motion.move===id);}
function locked(state,side,frame){return !!state?.lockouts?.[side]&&frame<state.lockouts[side].until;}
// Ultimate: no breaker once the breaker's own bar is empty (+54 = 0), CPU or human
function receiving(actor,opponent){return !!actor.read(0x54,2)&&!!(actor.read(0x2C)&16)&&opponent.read(0x8D)>0;}
function windowFor(actor,opponent,context){
 if(!receiving(actor,opponent)||context.ultra||context.finisher||context.sceneState?.ringOut)return null;
 const attack=opponent.breakerAttack;if(!attack||attack.strength===null||attack.kind==='finisher'||attack.kind==='breaker'||attack.move!==(opponent.definition.game===2?opponent.read(-0x180):opponent.read(0x1E)))return null;
 if(attack.kind==='auto'&&(opponent.read(0x2C)&4))return attack;
 const contact=context.sceneState?.breakerContacts?.[context.actorIndex];
 if(!attack.comboStart||!contact||contact.attacker!==opponent||contact.move!==attack.move||!contact.continued)return null;
 if(attack.kind==='linker'&&(opponent.read(0x2C)&4))return attack;
 if(context.hitstop&&context.frameCounter-contact.frame<=24)return attack;
 return null;
}
function attackFor(opponent){
 const attack=opponent?.breakerAttack;
 if(!attack||attack.move!==(opponent.definition.game===2?opponent.read(-0x180):opponent.read(0x1E)))return null;
 return {kind:attack.kind==='manual'&&!attack.comboStart?'opener':attack.kind,strength:attack.strength};
}
function feedback(context,success,attack,reason,attempt){
 const state=context.sceneState,side=context.actorIndex??context.side??0;
 if(!state||side>1)return;
 (state.breakerFeedback||=[])[side]={success,attack,reason,attempt,frame:context.frameCounter||0};
}
function fail(actor,context,reason){const state=context.sceneState,side=context.actorIndex??context.side??0;if(!state||locked(state,side,context.frameCounter))return;
 (state.lockouts||=[])[side]={reason,frame:context.frameCounter,until:context.frameCounter+LOCKOUT};actor.write(0xA9,1,0);
 actor.events.push({kind:'breaker-lockout',side,reason,ticks:LOCKOUT});
}
function input(actor,opponent,inputs,history,context){
 if(!context.sceneState)return null;
 const now=history.at(0),pressed=now>>>16,held=now&1023,side=context.actorIndex??context.side??0;
 const pairs=PAIRS.map((bits,n)=>({bits,n})).filter(p=>(held&p.bits)===p.bits&&(pressed&p.bits));
 const canBreak=receiving(actor,opponent)&&!context.finisher&&!context.ultra&&!context.sceneState.ringOut;
 if(!canBreak){
  if(context.breakerPractice&&pairs.length)feedback(context,false,attackFor(opponent),'no-window',pairs.length===1?pairs[0].n:null);
  return null;
 }
 if(pairs.length){
  const attack=attackFor(opponent),attempt=pairs.length===1?pairs[0].n:null;
  if(locked(context.sceneState,side,context.frameCounter)){
   feedback(context,false,attack,'locked',attempt);return {handled:true};
  }
  if(globalThis.KINative2013?.baited(actor,opponent,context))return {handled:true};   // a KI (2013) counter breaker
  const window=windowFor(actor,opponent,context);
  // Blitz Easy Breakers: any one strength breaks (the right one is used)
  if(!window||pairs.length!==1||(!context.blitzEasyBreakers&&!window.any&&pairs[0].n!==window.strength)){
   feedback(context,false,attack,!window?'no-window':pairs.length!==1?'mixed':'strength',attempt);
   fail(actor,context,window?'strength':'timing');return {handled:true};
  }
  const want=context.blitzEasyBreakers?window.strength:pairs[0].n;
  const candidates=catalog(actor.definition).filter(p=>!p.motion.steps.some(s=>s.op>=0xE0&&s.op!==0xE8&&s.op!==0xE1));
  const pick=candidates.find(p=>strength(p.entry.mask)===want)||candidates[0];if(!pick){feedback(context,false,attack,'unavailable',attempt);fail(actor,context,'timing');return {handled:true};}
  return {handled:true,command:{kind:'move',move:pick.motion.move,arg:pick.motion.arg,mask:pick.entry.mask,modernBreaker:true}};
 }
 // Failed special-motion attempts share the lockout; successful legacy inputs keep their source rules.
 for(const entry of inputs.candidates(KINativeInputControl.stance(actor,held),history))for(const motion of entry.motions){
  if(!motion.steps.some(s=>s.op===0xE8))continue;
  const clone=new KINative.Actor(actor.definition),other=new KINative.Actor(opponent.definition);new Uint8Array(clone.fields.buffer).set(new Uint8Array(actor.fields.buffer));new Uint8Array(other.fields.buffer).set(new Uint8Array(opponent.fields.buffer));
  const gates={...context};if(!inputs.match(motion,history,{facing:(actor.read(0x24)<<24)>>24,condition:step=>step.op===0xE8||KINativeInputConditions.test(clone,other,step,gates)}))continue;
  if(locked(context.sceneState,side,context.frameCounter)){
   feedback(context,false,attackFor(opponent),'locked',strength(entry.mask));return {handled:true};
  }
  const valid=inputs.match(motion,history,{facing:(actor.read(0x24)<<24)>>24,condition:step=>KINativeInputConditions.test(clone,other,step,gates)})&&(actor.definition.game!==1||entry.release||!!(entry.mask&pressed&actor.read(0x50,2)))&&KINativeInputControl.resolve(clone,{move:motion.move,arg:motion.arg,mask:entry.mask,release:entry.release,terminal:motion.terminal},{...context,opponent:other});
  if(!valid){
   const window=windowFor(actor,opponent,context),attempt=strength(entry.mask);
   feedback(context,false,attackFor(opponent),window?(attempt===window.strength?'unavailable':'strength'):'no-window',attempt);
   fail(actor,context,window?'strength':'timing');return {handled:true};
  }
 }
 return null;
}
// Ultimate: the source breaker gate (op E8, minimum 1) lets the arcade CPU break the very first
// hit of an exchange, e.g. a lone opener at the start of a round. CPU breakers wait for an actual combo: two hits landed,
// an attack started mid-combo, or an auto-double in progress (the player's modern window already requires this).
function inCombo(attacker){const attack=attacker.breakerAttack;return attacker.read(0x8D)>=2||(!!attack&&attack.comboStart>0)||(!!attack&&attack.kind==='auto'&&!!(attacker.read(0x2C)&4));}
function remaining(entry,frame){return entry?Math.max(0,DURATION-(frame-entry.frame+1)):0;}
function begin(actor,context){
 const state=context.sceneState,side=context.actorIndex??context.side??0;
 if(!state||side>1)return;
 context.stats?.breaker(side);
 delete actor.bubbleBank;
 if(context.opponent){delete context.opponent.easyComboPending;delete context.opponent.easyComboContact;}
 if(state.lockouts)state.lockouts[side]=null;
 const attack=state.breakerTargets?.[side];
 if(attack){feedback(context,true,attack);state.breakerTargets[side]=null;}
 const serial=state.breakerSerial=(state.breakerSerial||0)+1;
 (state.breakers||(state.breakers=[]))[side]={game:actor.definition.game,frame:context.frameCounter||0,serial};
 actor.events.push(Object.freeze({kind:'combo-breaker',game:actor.definition.game,side,serial}));
}
function tick(world){
 const state=world.sceneState;
 for(let side=0;side<2;side++){const lock=state.lockouts?.[side];if(lock&&(world.t>=lock.until||!receiving(world.actors[side],world.actors[side^1])))state.lockouts[side]=null;}
 for(const entry of state.breakers||[]){
  if(!entry)continue;const timer=remaining(entry,world.t);
  // Both original HUDs select voice-table entry 11 for combo count 99:
  // 1358 + 4000. Retriggers at 152,144,136,128,120,112 produce the stutter.
  if(timer>111&&!(timer&7)&&!(entry.game===1?state.dangerLevel:state.finisher))
   world.emit([Object.freeze({kind:'sound',game:entry.game,id:VOICE,category:'announcer',breakerSerial:entry.serial})]);
 }
}
globalThis.KINativeBreaker=Object.freeze({inCombo,begin,tick,remaining,DURATION,VOICE,LOCKOUT,PAIRS,strength,isMove,locked,windowFor,attackFor,input,fail,feedback});
})();
