// Native motion selection, source cancel lists and deferred input activation.
(function(){
 'use strict';
 const breakerMasks=new WeakMap();
 const bossCombo=(actor,id)=>actor.definition.type===11&&!!(actor.definition.game===1?globalThis.KIEyedolFinishers:globalThis.KIGargosFinishers)?.spec.some(spec=>spec.id===id&&(spec.combo||spec.ultra));
 const strictMotionGates=new Set([0xE8,0xE9,0xEF,0xF2,0xF5]);
 // KI2 Gargos was CPU-only. His meter motions (gate ED = KI2 meter: moves 14, 42, 65, 99, 101-104) and some combo
 // motions (8, 80, 81, 124, 125, and F3 alternates 7, 16, 32) start placeholder records on art-less animation 112 whose
 // script never ends: a player-run Gargos turned invisible and froze for good. They are skipped
 // for a player; the CPU keeps the original list.
 function deadPlayerMove(actor,move,context){
  if(context.cpuControlled||actor.definition.game!==2||actor.read(0)!==11)return false;
  try{return actor.definition.move(move).animation===112;}catch{return false;}
 }
 function crossBreaker(actor,opponent,cancel=actor.read(0xA8)){
  if(actor.definition.game!==2||opponent?.definition.game!==1||!(actor.read(0x2C)&16)||cancel>=128)return null;
  const kind=cancel&63;if(![8,9,10,14].includes(kind))return null;
  // KI1 classes 8/9/10 select quick/medium/fierce breakers; 14
  // permits every strength. KI2's own punch-breaker class is 9.
  return {cancel:(cancel&~63)|9,mask:kind===14?7:1<<(kind-8)};
 }
 function breakerMask(actor,move){
  let masks=breakerMasks.get(actor.definition);if(!masks){masks=new Map();for(const entry of new KINativeInputs(actor.definition).list(0))for(const motion of entry.motions)if(motion.steps.some(s=>s.op===0xE8))masks.set(motion.move,(masks.get(motion.move)||0)|entry.mask);breakerMasks.set(actor.definition,masks);}
  return masks.get(move)||0;
 }
 function stance(actor,held){return actor.read(0x98,4)||(actor.read(0x10,4)|0)>=0x181?3:held&128?2:0;}
 function advance(actor,context={}){
  if(actor.definition.game!==2||!actor.read(-0x1FE))return;
  actor.write(-0x1FE,1,actor.read(-0x1FE)-1);
  const mask=actor.read(-0x200),ready=mask===1?!actor.read(0xA6):!!(mask&actor.read(0x2C));
  if(!ready)return;
  if(actor.read(0xBC)||context.ultra)actor.write(0xA8,1,0);
  else {actor.write(0x50,2,63);actor.write(0x52,2,63);actor.write(0xA8,1,actor.read(-0x1FF));}
  actor.write(-0x1FE,1,0);
 }
 function resolve(actor,match,{buffered=false,opponent,sceneState,actorIndex=0,frameCounter=0,crossPlay=!!opponent&&actor.definition.game!==opponent.definition.game}={}){
  if(actor.disabledMoves?.has(match.move))return false;
  if(globalThis.KINativeBreaker?.locked(sceneState,actorIndex,frameCounter)&&KINativeBreaker.isMove(actor,match.move))return false;
  if(crossPlay&&(match.comboVariant||globalThis.KINativeGrabs?.isThrowMove(actor,match.move)))return false;
  const game=actor.definition.game,move=match.move,release=match.release?1:0;
  const queue=()=>{
   actor.queuedInputMask=match.mask;actor.queuedAttackMask=match.attackMask;actor.queuedComboKind=match.comboInput;actor.queuedBreakerKind=match.breakerKind;actor.queuedMotionInputs=match.motionInputs;
   actor.write(0xA9,1,move);actor.write(0xAB,1,match.arg);
   // KI2 keeps "this waiting move came from a button release" only in +FE, and the first hit of a new combo clears +FC..+FF.
   // T.J. Combo's Triple Roller Coaster with MP let go 6-12 frames in: the release leaves a single Roller Coaster waiting,
   // the first roll's hit made it a fresh press, and after three hits that used up the auto-double's window. Kept apart too.
   actor.queuedRelease=release;
   if(game===2){actor.write(0xFE,1,release);actor.write(-0x1E1,1,match.specialVariant||0);}
   return false;
  };
  // The original cancel tables predate these boss combo finishers. Their motion already checks live hitstun.
  if(!buffered&&match.bossCombo){actor.write(0xA9,1,0);return true;}
  let cancel=actor.read(0xA8);
  const bridge=crossBreaker(actor,opponent,cancel);
  if(bridge){if(!(breakerMask(actor,match.move)&bridge.mask))return false;cancel=bridge.cancel;}
  if(game===1){
   if((buffered||(release&&(actor.read(0x2C)&4)))&&!cancel)return queue();
   if(!buffered&&release&&!(actor.read(0x2C)&4)){actor.write(0xFF,1,(actor.read(0xFF)&240)+release);return true;}
  }else{
   if(!buffered){
    if(!match.comboVariant&&actor.read(-0x1F2,2)&&(!actor.read(-0x1B6)||actor.read(-0x1B6)!==cancel))return queue();
    if(move===255){actor.write(-0x1E0,1,1);return false;}
    if(!(actor.read(release?0x52:0x50,2)&match.mask)){
     if(match.terminal===255){actor.write(-0x1EE,1,actor.read(-0x17F));return false;}
     if(actor.read(-0x1F2,2)&&(!actor.read(-0x1B6)||actor.read(-0x1B6)!==cancel))return false;
     if(!cancel)return queue();
    }
   }else{
    if(actor.read(-0x1F2,2)&&(!actor.read(-0x1B6)||actor.read(-0x1B6)!==cancel))return false;
    if(!cancel)return queue();
   }
  }
  if(cancel){
   const original=cancel;cancel&=63;
   if(cancel===14||(cancel>=8&&cancel<11)||(game===2&&actor.read(0x8D)>=3&&!release)){
    actor.write(0xA8,1,0);actor.write(0x50,4,0);if(game===2)actor.write(-0x1D4,2,0);
   }
   const image=actor.definition.image,table=image.u32((game===1?0x88033D44:0x8802FF28)+actor.read(0)*4);
   const list=image.u32(table+cancel*4);let found=false,ended=false;
   for(let i=0;i<256;i++){const value=image.u8(list+i);if(!value){ended=true;break;}if(value===move){found=true;break;}}
   if(!found&&!ended)throw new Error('Unterminated native cancel list');
   if(found===(original>=128)){actor.write(0xA9,1,0);return false;}
  }
  actor.write(0xFF,1,(actor.read(0xFF)&240)+release);return true;
 }
 function easyChain(actor,opponent,context){
  return context.easyCombos&&!context.cpuControlled&&!context.movementLocked&&!context.roundTransition&&context.matchRunning!==false
   &&!context.finisher&&!context.ultra&&!context.grabOwner&&!context.sceneState?.inputLock&&actor.read(0x54,2)&&opponent.read(0x54,2)
   &&!(actor.read(0x2C)&24)&&!!(opponent.read(0x2C)&16)&&actor.read(0x8D)>0;
 }
 // a combo-gated (E2) special in the crouching list that this press completes with the stick read from the last frame
 // that still held Down (only motions of directions and the gate, so the check has no side effects): returns that
 // view of the input history, or null
 function crouchLinker(actor,opponent,inputs,history,pressed,context){
  const back=[1,2].find(i=>(history.at(i)??0)&128);if(!back)return null;
  const stick=history.at(back)&0x3C0,view=Object.create(history);view.at=i=>{const w=history.at(i);return i===0&&w!==null?(w&~0x3C0)|stick:w;};
  const facing=(actor.read(0x24)<<24)>>24;
  for(const entry of inputs.candidates(2,view)){if(entry.release||!(entry.mask&pressed))continue;
   for(const motion of entry.motions){if(!motion.steps.some(s=>s.op===0xE2)||motion.steps.some(s=>s.op>=0xE0&&s.op!==0xE2&&s.op!==0xE1))continue;
    let ages=0;if(inputs.match(motion,view,{facing,matchedInput:()=>ages++,condition:step=>KINativeInputConditions.test(actor,opponent,step,{...context,motionMove:motion.move,alternateMove:0,specialVariant:0,comboVariant:0})})&&ages)return view;}}
  return null;
 }
 // Three KI1 combo moves are only in the crouching list and need Down-Back on the very frame of the button: Fulgore's Eye
 // Laser linker (96) and Jago's linker 79 and ender 69. Every other combo move of this kind is in the standing list with
 // slack after the last direction, as the openers with the same motion are (51, 46, 47). In a combo those openers end it.
 // So Ultimate treats the three as if the standing list held them too: where that list matched the opener, and the
 // combo move's own gates (combo count, distance) pass, it comes out instead. The slack is exactly the opener's own.
 const COMBO_FORMS={1:{46:79,47:69},6:{51:96}};
 const directions=motion=>motion.steps.filter(s=>s.op>0&&s.op<0x40).map(s=>s.op).join();
 function standingLinker(actor,opponent,inputs,entry,motion,context){
  const move=actor.definition.game===1&&(opponent.read(0x2C)&16)?COMBO_FORMS[actor.read(0)]?.[motion.move]:0;if(!move)return null;
  for(const other of inputs.list(2)){if(other.mask!==entry.mask||other.release!==entry.release)continue;
   for(const m of other.motions)if(m.move===move&&directions(m)===directions(motion)
    &&m.steps.every(s=>s.op<0xE0||s.op===0xE1||KINativeInputConditions.test(actor,opponent,s,context)))return m;}
  return null;
 }
 function tick(actor,opponent,inputs,history,context={}){
  const now=history.at(0);if(now===null)return null;
  const universal=globalThis.KINativeBreaker?.input(actor,opponent,inputs,history,context);if(universal?.handled)return universal.command||null;
  const game=actor.definition.game,held=now&65535,pressed=(now>>>16)&63,previous=history.at(1),released=previous===null?0:(previous&~now&63);
  const chain=easyChain(actor,opponent,context);
  const landingChain=chain&&actor.read(0x98,4)<0x800&&(actor.read(0x10,4)|0)<=0&&!opponent.read(0x98,4);
  let inputStance=landingChain?(held&128?2:0):stance(actor,held);
  // KI1 linkers that end on down-back (Fulgore's Eye Laser, DF D DB + FK) sit in the crouching list (stance 2) behind a
  // combo gate (E2): the button has to land while Down is still held. Let go of Down a frame early and the standing list
  // gives the opener instead, which knocks down and ends the combo, so the same input linked only about half the time
  // (GitHub #12). Ultimate allowance: in a combo, Down held in either of the last 2 frames still reads the crouching
  // list, read with that frame's stick, but only when a combo-gated special there matches this press. Normals and
  // auto-doubles are unchanged.
  if(game===1&&inputStance===0&&pressed&&!landingChain&&(opponent.read(0x2C)&16)&&actor.read(0x8D)>0){const view=crouchLinker(actor,opponent,inputs,history,pressed,context);if(view){inputStance=2;history=view;}}
  const finish=(match,buffered,easy=false)=>{
   match={...match,attackMask:buffered?actor.queuedAttackMask:((match.release?released:pressed)&match.mask)};
   if(!easy&&!resolve(actor,match,{...context,buffered,opponent}))return null;
   if(easy&&(actor.disabledMoves?.has(match.move)||globalThis.KINativeGrabs?.isThrowMove(actor,match.move)))return null;
   if(match.comboVariant)return {...match,kind:'parry'};
   if(game===2){actor.write(-0x1E2,1,match.specialVariant||0);if(!buffered&&(match.mask&0x24))actor.write(-0x1EC,1,0);}
   opponent.write(0x47,1,match.arg);actor.write(0xF6,2,context.frameCounter||0);
   return {...match,...(easy?{easyChain:true}:{}),kind:'move',mask:match.mask||actor.queuedInputMask||0,comboInput:match.comboInput||(buffered?actor.queuedComboKind:null),breakerKind:match.breakerKind||(buffered?actor.queuedBreakerKind:null)};
  };
  if(!chain)delete actor.easyComboPending;
  if(!pressed&&!released){
   if(chain&&actor.easyComboPending&&actor.easyComboContact===actor.breakerAttack){const command=actor.easyComboPending;delete actor.easyComboPending;return command;}
   const move=actor.read(0xA9);
   if(move){const command=finish({move,arg:actor.read(0xAB),release:game===2?!!(actor.read(0xFE)||actor.queuedRelease):true,specialVariant:game===2?actor.read(-0x1E1):0,mask:0,motionInputs:actor.queuedMotionInputs},true);if(command)return command;}
   if((actor.read(0x50,2)&held&128)&&!(game===1&&actor.read(0)===11)){
    actor.write(0x2E,1,0);actor.write(0xF6,2,context.frameCounter||0);return {kind:'move',move:11};
   }
   return null;
  }
  if(game===2)actor.write(-0x17F,1,actor.read(-0x1EE));
  const state=context.inputState||{};
  let double=null,manual=null;
  for(const entry of inputs.candidates(inputStance,history)){
   // KI1 filters new presses with its input mask before walking the move list.
   for(let motion of entry.motions){
    const authoredCombo=bossCombo(actor,motion.move);
    if(authoredCombo&&(actor.read(0x2C)&24||context.finisher||context.ultra||context.roundTransition||context.movementLocked))continue;
    if(!authoredCombo&&game===1&&!chain&&!entry.release&&!(entry.mask&pressed&actor.read(0x50,2)))continue;
    if(context.crossPlay&&globalThis.KINativeGrabs?.isThrowMove(actor,motion.move))continue;
    const gates={...context,motionMove:motion.move,bossCombo:authoredCombo,alternateMove:state.alternateMove||0,specialVariant:0,comboVariant:0};
    const ages=[],facing=(actor.read(0x24)<<24)>>24;
    const comboMotion=chain&&!entry.release&&!motion.steps.some(s=>strictMotionGates.has(s.op))&&motion.move!==255;
    const auto=motion.steps.some(s=>s.op===0xE3);
    const matched=inputs.match(motion,history,{matchedInput:age=>ages.push(age),facing,condition:step=>{
     if(comboMotion&&(step.op===0xE2||auto&&(step.op===0xE3||step.op===0xEE)))return true;
     return KINativeInputConditions.test(actor,opponent,step,gates);
    }});
    state.alternateMove=gates.alternateMove;
    if(matched&&inputStance===0&&!chain)motion=standingLinker(actor,opponent,inputs,entry,motion,gates)||motion;
    if(matched&&deadPlayerMove(actor,gates.moveOverride===undefined?motion.move:gates.moveOverride,context))continue;
    if(matched){
     const special=ages.length&&!auto&&!motion.steps.some(s=>s.op===0xE8||s.op===0xE9);
     const triggerAge=entry.release?1:0;
     const motionInputs={history,kind:auto?'auto':special?'special':'normal',
      serials:(auto?[triggerAge]:[...ages,triggerAge]).map(age=>history.serial-age),
      directions:ages.slice().reverse().map(age=>history.at(age)&0x3C0),
      held:history.at(triggerAge)&0x3C0,buttons:(entry.release?released:pressed)&entry.mask,
      facing,air:inputStance===3,release:entry.release};
     const match={motionInputs,bossCombo:authoredCombo,move:gates.moveOverride===undefined?motion.move:gates.moveOverride,arg:motion.arg,mask:entry.mask,release:entry.release,terminal:motion.terminal,specialVariant:gates.specialVariant,comboVariant:gates.comboVariant,comboInput:motion.steps.some(s=>s.op===0xE3)?'auto':'manual',breakerKind:motion.steps.some(s=>s.op===0xE9)?'finisher':motion.steps.some(s=>s.op===0xE8)?'breaker':motion.steps.some(s=>s.op===0xE3)?'auto':(comboMotion&&special&&ages.length>1||motion.steps.some(s=>s.op===0xE2)&&motion.steps.some(s=>(s.op>0&&s.op<0x40)||s.op===0xE1))?'linker':'manual'};
     if(comboMotion&&!special){
      if(actor.disabledMoves?.has(match.move)||globalThis.KINativeGrabs?.isThrowMove(actor,match.move))continue;
      if(auto)double??=match;else manual??=match;
      continue;
     }
     const command=finish(match,false,comboMotion&&!gates.comboVariant);
     if(command?.easyChain){
      if(actor.easyComboContact!==actor.breakerAttack){actor.easyComboPending=command;return null;}
      delete actor.easyComboPending;
     }
     if(command||!comboMotion)return command;
    }
   }
  }
  if(chain){
   // Crouching attacks are manuals even when that button has a standing auto-double.
   const next=inputStance===2?manual||double:double||manual;
   if(next){
    const command=finish(next,false,true);
    if(actor.easyComboContact===actor.breakerAttack){delete actor.easyComboPending;return command;}
    actor.easyComboPending=command;
   }
  }
  return null;
 }
 globalThis.KINativeInputControl=Object.freeze({stance,advance,resolve,tick,crossBreaker,easyChain});
})();
