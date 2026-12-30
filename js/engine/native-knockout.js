// Source knockdown entry; refill belongs to CHECK_KO in the recovery script.
(function(){
 'use strict';
 function fall(actor,opponent,context={}){
  const game=actor.definition.game;
  actor.write(0xA5,1,224);actor.write(0xA4,1,128);
  if(context.sceneState)context.sceneState.koSide=(context.actorIndex||0)|128;
  KINativeReactions.start(actor,actor.definition.image.u8((game===1?0x88033ED7:0x8803036E)+actor.read(0)),opponent);
 }
 function needsDanger(actor,context={}){return !(context.teamRemaining?.[context.side]>1)&&!!context.balancedDanger&&!actor.dangerEntered&&!actor.dangerRevived&&!!actor.read(0x8F)&&!actor.read(0x54,2)&&!context.ultra&&!context.finisher&&!context.sceneState?.ringOut;}
 function danger(actor,opponent,context={}){
  actor.dangerEntered=true;
  if(context.autoRally)actor.rallyTimer=180;
  const scene=context.sceneState;
  if(scene&&!scene.ringOut&&!context.ultra&&!context.finisher){
   if(scene.finalKO)KINativeFinalKO.reset(scene.finalKO,context.actors,scene);
   scene.inputLock=0;scene.koLock=0;scene.comboEndTimer=0;scene.comboEndOwner=null;
  }
    actor.write(0x2C,1,actor.read(0x2C)&239);actor.write(0xF4,1,10);
    const distance=Math.max(192,Math.min(320,(context.fighterDistance||0)>>>8));
    actor.write(0xE4,1,81-Math.floor(distance/5));actor.write(0x91,1,1);actor.write(0xDF,1,1);actor.write(0x92,2,500);actor.write(0xDD,1,180);
    if(context.sceneState){context.sceneState.dangerTimer=180;context.sceneState.dangerLevel=0xC0;}   // 8808622B; 88088524 (880031E4)
    actor.events.push(Object.freeze({kind:'sound',game:1,id:0x158E}));
    KINativeRecovery.dizzy(actor,opponent,context,false);KINativeReactions.start(actor,46,opponent);return true;
 }
 function tick(actor,opponent,context={}){
  if(actor.read(0x54,2))delete actor.dangerEntered;
  if(context.roundEnded||(actor.read(0x2C)&20)||actor.read(0x54,2))return false;
  if(!actor.read(0x8F)){fall(actor,opponent,context);return true;}
  if(context.finisher||context.sceneState?.ringOut)return false;
  if(!context.ultra){
   // Ultimate option: reuse KI1's Danger entry (88002D84), then the victim's
   // own reaction 46 and shared revival countdown. Classic never sets this option.
   if(needsDanger(actor,context)||(actor.definition.game===1&&!actor.dangerRevived&&!actor.read(0xE4)&&!(context.teamRemaining?.[context.side]>1))){
    return danger(actor,opponent,context);
   }
   if(actor.definition.game===2||context.teamRemaining?.[context.side]>1)actor.write(0xE4,1,1);
  }
  fall(actor,opponent,context);return true;
 }
 function refill(actor){
  actor.write(0xA4,1,0);actor.write(0x90,4,0);actor.write(0x8F,1,1);actor.write(0x54,2,0x7800);actor.write(0xDB,1,0);
 }
 globalThis.KINativeKnockout=Object.freeze({fall,tick,refill,needsDanger,danger});
})();
