// Motion gates from each game's source handlers. E1 is handled by the history matcher.
(function(){
 'use strict';
 function test(actor,opponent,step,context={}){
  const game=actor.definition.game,a=step.min,b=step.max,op=step.op;
  const distance=()=>context.fighterDistance===undefined?Math.abs((actor.read(4,4)-opponent.read(4,4))|0):context.fighterDistance|0;
  const comboCount=target=>target.read(0x8D)+target.read(0xB9);
  switch(op){
   case 0xE0: case 0xEA:{
    if(game===2&&op===0xE0&&b===1&&(opponent.read(0)===11||opponent.read(-0x19E)))return false;
    const image=opponent.definition.image,table=opponent.definition.game===1?0x88033E96:0x8803032C;
    const gap=(distance()>>8)-image.u8(table+opponent.read(0));
    return op===0xE0?gap<a:a<gap;
   }
   case 0xE2:{
    const state=actor.read(0xDC);
    if(state===3||(state===2?b===2:state!==0&&b===0))return false;
    return ((opponent.read(0x2C)&16)?comboCount(actor):0)>=a;
   }
   case 0xE3: case 0xE6:{const previous=actor.read(op===0xE3?0x1D:0x1E);return previous!==0&&(previous===a||previous===b);}
   case 0xE4:return !!(opponent.read(0x2C)&1);
   case 0xE5:return !(actor.noShadowMoves&&a>0)&&actor.read(0xBB)>=a;
   case 0xE7:return game===1?(opponent.read(0x98,4)|0)<=0:(opponent.read(0x98,4)|0)<((a+1)<<8);
   case 0xE8:return !!actor.read(0x54,2)&&((actor.read(0x2C)&16)?comboCount(opponent):0)>=a;   // Ultimate: never on an empty bar
   case 0xE9:{
    if(context.teamFinisherBlocked&&(game===2?a===0:a!==0&&a!==2))return false;
    if(game===2){
     if(globalThis.KIGargosFinishers&&!KIGargosFinishers.gate(actor,opponent,context))return false;   // Ultimate Gargos No Mercies
     if(a===0){
      if(context.ultra)return false;
      if(b===0){
       if(context.finisherRestricted||(!context.bossCombo&&(opponent.read(0x98,4)|0)>=0x400)||opponent.read(0)===11)return false;
       // Ultimate extension: a KI1-style Danger window permits the zero-combo
       // command on a dizzy KI2 victim. Classic retains the original KO exclusions.
       const balancedDizzy=context.balancedDanger&&opponent.read(0x91)&&opponent.read(0xE4);
       if(!context.bossCombo&&!opponent.read(0x54,2)&&!balancedDizzy&&(actor.read(0x8D)<3||distance()>=0x4C00))return false;
       if(context.ultraRunning)return false;
       // KI2 E9 handler 88009CA4: the ordinary zero-combo branch
       // rejoins the final-bar / <= 1800 health check after its exclusions.
       return !!opponent.read(0x8F)&&opponent.read(0x54,2)<=0x1800;
      }
      return !opponent.read(0x8F)&&opponent.read(0x54,2)<=0x100;
     }
     return (!!opponent.read(0x8F)||!!context.teamFinisherBlocked)&&opponent.read(0x54,2)<=0x1800;
    }
    if(a===0){if(context.ultra)return false;}
    else{
     if(opponent.read(0)===11)return false;
     // The authored Eyedol additions need the victim's KI1 dance/death banks.
     // Keep unavailable cross-game cinematics out of input selection until
     // equivalent KI2 victim sequences are implemented.
     if(!context.bossCombo&&actor.read(0)===11&&opponent.definition.game!==1&&globalThis.KIEyedolFinishers?.present(actor.definition.image)){const edits=globalThis.KIAnimationEdits,custom=a!==2&&edits?.get('reactions',edits.identity(actor)+':'+context.motionMove+'>'+edits.identity(opponent));if(!custom)return false;}
     if(a!==3){
      if(a===2&&!context.finisherRestricted&&actor.read(0x8F))return false;
      if(!opponent.read(0xE4)||opponent.read(0x92,2)<75||!opponent.read(0x91))return false;
     }
     if(a!==2&&context.finisherRestricted)return false;
    }
    return (!!opponent.read(0x8F)||!!context.teamFinisherBlocked&&a===0)&&opponent.read(0x54,2)<=0x2000;
   }
   case 0xEB:return game===1?(opponent.read(0x98,4)|0)>0:(opponent.read(0x98,4)|0)>(a<<8);
   case 0xEC:return !(context.actors||[]).some(p=>p.read(0)===18&&p.read(0xB4)&&p.read(0x54)===(context.actorIndex||0));
  }
  if(game!==2)throw new Error('Unsupported KI1 motion gate '+op.toString(16));
  switch(op){
   case 0xED:return actor.read(-0x1FB)>=b;
   case 0xEE:{const count=actor.read(-0x1EE);if(count<a)return false;actor.write(-0x1EE,1,Math.max(0,count-b));return true;}
   case 0xEF:return !!actor.read(0x91)&&!!actor.read(0xE4)&&!actor.read(-0x1E0);
   case 0xF0:return !actor.read(-0x1DF)&&actor.read(0x54,2)>=0x1E80;
   case 0xF1:{const previous=actor.read(-0x1DD);return previous===a||previous===b;}
   case 0xF2:return !context.crossPlay&&context.grabOwner===((context.actorIndex||0)^0x81);
   case 0xF3:context.alternateMove=b;context.specialVariant=a;return true;
   case 0xF4:
    if(opponent.read(0x90)+a>=98){context.moveOverride=b;context.specialVariant=context.alternateMove||0;}return true;
   case 0xF5:
    if(context.crossPlay)return false;
    if(!actor.read(-0x1C7)||!actor.read(-0x1C8)||actor.read(-0x1C8)!==a)return false;
    context.comboVariant=b;return true;
   case 0xF6:return actor.read(0xF3)>=a;
   case 0xF7:return !!actor.read(-0x18C,2);
   default:throw new Error('Unsupported KI2 motion gate '+op.toString(16));
  }
 }
 globalThis.KINativeInputConditions=Object.freeze({test});
})();
