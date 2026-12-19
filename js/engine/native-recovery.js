// Per-frame reaction bookkeeping belongs to the fighter update, not hit detection.
(function(){
'use strict';
function dizzy(actor,opponent,context,startPose=true){
 const roll=context.random()&7;
 opponent.write(0xD6,1,!roll&&!context.finisherRestricted&&actor.read(0)!==11&&opponent.read(0)!==11&&actor.read(0xE4)?40:39);
 opponent.write(0xD7,1,((context.aiReactionSkill??context.aiSkill??0)^63)+20);
 actor.write(0x2C,1,actor.read(0x2C)&0xEF);actor.write(0x91,1,1);actor.write(0xDF,1,1);actor.write(0xDD,1,180);
 if(startPose)KINativeReactions.start(actor,46,opponent);
}
function revive(actor,automatic=false){
 actor.dangerRevived=true;delete actor.rallyTimer;
 if(automatic)actor.write(0xE4,1,0);
 actor.write(0x90,4,0);actor.write(0x54,2,actor.definition.game===2&&actor.read(-0x1DF)?0x1E00:0x100);
 if(actor.definition.game===2)actor.write(-0x1E0,1,2);
 actor.script=0;actor.events.push(Object.freeze({kind:'sound',game:actor.definition.game,id:0xC54}),Object.freeze({kind:'sound',game:actor.definition.game,id:0x484}));
}
function exit(actor,opponent,context={}){
 const count=opponent.read(0x8D),game=actor.definition.game;
 if(game===2&&actor.read(-0x181)){dizzy(actor,opponent,context);return;}
 // a KI1 victim of a KI2 Ultimate (native-finisher-death.js prepare arms it at the move's start) recovers from the combo's
 // last hit during the wind-up, where a KI2 victim stays held: the combo is not over, so its count must survive for the
 // ULTIMATE call (native-finisher-state.js)
 if(actor.finisherDeath&&!actor.finisherDeath.started&&opponent.definition.game!==game)return;
 if(context.bubbleDamage)KINativeCombo.pop(actor,opponent,context);
 if(count>=3){
  // KI1 FightFrame 88002EB4..2F18: `if (2 < opponent+8D && (ShowFinisherBonus(), ...))` - a combo that ends with the
  // victim recovering (not through op 17) still gets its announcer record + bonus (ShowFinisherBonus 88002F74 ->
  // ShowComboText), BEFORE the +92 halving. Missing here, those combos voiced their name but never showed the title.
  globalThis.KINativeCombo?.record(opponent,count,actor,context.sceneState,(context.actorIndex||0)^1);
  actor.write(0x92,2,game===1?Math.min(150,actor.read(0x92,2)>>>1):0);
  actor.events.push(Object.freeze({kind:'combo-end',game,side:(context.actorIndex||0)^1,count}));
 }
 if(game===2){
  if(context.sceneState?.comboEndOwner===((context.actorIndex||0)^1))actor.write(0x92,2,600);
  actor.write(-0x1A9,1,0);actor.write(-0x1B4,1,0);
 }
 opponent.write(0x8D,1,0);opponent.write(0x1D,1,0);opponent.write(0xDC,2,0);
 if(opponent.definition.game===2)opponent.write(-0x1EE,2,0);
 // KI1 2EB4..3100: only on reaction exit, after the combo award can halve +92.
 if(game===1&&actor.read(0xBC)&&(!actor.read(0x54,2)||actor.read(0x92,2)<340||actor.read(0x91))){
  KINativeSpinalMorphKI1.interrupted(actor);KINativeMoves.start(actor,74,context);return;
 }
 if(actor.read(0x54,2)&&actor.read(0x92,2)>=340&&!actor.read(0x91))dizzy(actor,opponent,context);
}
function advance(actor,opponent,context={}){
 let flags=actor.read(0x2C);const previous=actor.read(0x2D);
 if(flags&32){
  flags&=223;actor.write(0x2C,1,flags);actor.write(0x8A,2,0);actor.write(0xC0,1,0);actor.write(0x28,2,0);actor.write(0xAA,1,0);
  if(actor.definition.game===2)actor.write(-0x1F0,2,0);
  context.hitboxes?.clear(context.actorIndex);
 }
 const reacting=flags&16;actor.write(0x2D,1,reacting);
 if(reacting){if(actor.read(0x47))actor.write(0x47,1,actor.read(0x47)-1);}
 else{
  actor.write(0x90,1,0);actor.write(0x47,1,0);actor.write(0xDF,1,0);
  let budget=actor.read(0x92,2);
  if(budget){
   const dizzy=actor.read(0x91),pressed=context.pressed||0;
   if(!dizzy)actor.write(0x92,2,budget-1);
   else{
    let threshold=70;
    if(context.matchRunning===false)budget=10;
    else if(actor.read(0xE4)){
     if(!context.finisherRestricted&&!context.finisher){
      if(actor.rallyTimer){if(previous&&!reacting)exit(actor,opponent,context);return;}
      if(pressed&1023){
       const count=actor.read(0xE4)+1;actor.write(0xE4,1,count);actor.timer-=768;
       if(count>=86&&!actor.dangerRevived){
        revive(actor);return;
       }
      }
      budget-=2;
     }
    }else{
     let taps=0;for(let bits=pressed&1023;bits;bits>>>=1)taps+=bits&1;
     budget-=taps*3+1;actor.timer-=taps*768;
    }
    actor.write(0x92,2,budget);
    if(budget<=threshold){
     const vulnerable=actor.read(0xE4);actor.write(0x90,4,0);
     if(!vulnerable||!actor.read(0x8F))actor.script=actor.definition.image.u32((actor.definition.game===1?0x88033C6C:0x8802FE4C)+actor.definition.type*4);
     else if(actor.definition.game===2&&actor.read(-0x1E0)===1){if(!globalThis.KINativeRevival)throw new Error('Native last-chance revival is not loaded');KINativeRevival.landing(actor,context);}   // 88004800
     else KINativeKnockout.fall(actor,opponent,context);
    }
   }
  }
 }
 if(previous&&!reacting)exit(actor,opponent,context);
}
globalThis.KINativeRecovery=Object.freeze({advance,exit,dizzy,revive});
})();
