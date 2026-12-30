// Full fighter move entry. KI2's simple move-record loader is not its gameplay move-start routine.
(function(){
 'use strict';
 function start(actor,id,context={}){
  if(actor.disabledMoves?.has(id))return null;
  actor.moveStartHits=actor.read(0x8D);   // combo hits landed before this move: a KI2 Ultimate starts inside a combo (native-finisher-state.js)
  if(context.crossPlay&&!context.finisher&&!context.ultra&&globalThis.KINativeGrabs?.isThrowMove(actor,id))return null;
  delete actor.propImpactGame;
  globalThis.KIAnimationEdits?.start(actor,id);
  actor.reactionTiming=null;actor.reactionFrameIndex=0;actor.reactionFrozen=false;
  if(actor.definition.game===1){
   const move=actor.startMove(id);
   if(move&&!context.keepDrawOrder&&context.actorIndex<2)context.drawOrder?.set(context.actorIndex,1);
   return move;
  }
  if(!context.opponent||context.actorIndex===undefined||!context.drawOrder)throw new Error('Native KI2 move start requires opponent and scene order');
  const move=actor.definition.move(id);if(!context.keepDrawOrder)context.drawOrder.set(context.actorIndex,1);
  actor.ended=false;actor.write(-0x180,1,id);if(id!==11)actor.write(0x1E,1,id);
  globalThis.KINativeFinisherDeath?.prepare(actor,id,context);
  actor.write(0x88,4,0);actor.write(-0x1C5,1,0);actor.write(-0x182,1,actor.read(-0x1F2,2)?255:0);actor.write(-0x1F0,2,0);
  actor.write(0x8B,1,0);actor.write(0xB8,1,move.hitClass);actor.write(0x2E,1,actor.read(0x2E)&0xFD);if(context.opponent.definition.game===2)context.opponent.write(-0x1EC,1,0);
  if(move.voice>0&&move.voice<40&&!context.roundEnded){if(!context.aiHints)throw new Error('Native KI2 move start requires AI hint state');context.aiHints.hint(context.opponent,move.voice,context.random);}
  actor.moveAnim=move.animation;actor.write(0x1C,1,move.animation);actor.write(0x34,2,move.animation);actor.script=id===131&&actor.definition.type===11&&globalThis.KIGargosFinishers?.present(actor.definition.image)?KIGargosFinishers.ultraScript(actor.definition.image,context.random):move.script;actor.timer=0;actor.write(0x14,2,0);actor.write(0x2C,2,move.flags);
  for(const [f,n]of [[0xA8,2],[-0x1B8,4],[0xBA,1],[0xAA,1],[0xB9,1],[0x50,4],[0x38,4],[0x60,4],[-0x1D0,4],[0x94,1],[0xCC,1],[0xB0,4],[-0x1C0,4],[-0x1FE,1],[-0x1DC,4],[0x45,1],[-0x1BC,1],[-0x1B4,4],[-0x1A0,4]])actor.write(f,n,0);
  actor.onMoveStart?.(id);
  return move;
 }
 globalThis.KINativeMoves=Object.freeze({start});
})();
