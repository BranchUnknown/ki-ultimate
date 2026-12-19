// Ultimate-only Taunt. KI2 authored a fifth end-of-round pose per fighter (per-type move table 8801697F,
// art stream 4) that kinst2 l14 never reads; the Taunt action plays it. The trigger is new, not original
// behaviour: see docs/taunt-source-audit.md. KI1 has no such table, and Gargos's entry is a placeholder.
(function(){
'use strict';
const TABLE=0x8801697F;
// Kim Wu's table entry (move 71, anim 23) is an ordinary move; his stream-4 bank 134 belongs to move 81.
const OVERRIDES={7:81};
function move(definition){
 if(definition.game!==2||definition.type===11)return null;
 return OVERRIDES[definition.type]??definition.image.u8(TABLE+definition.type);
}
// Standing, walking or idling on the ground (stance 0, walk 1, idle fidgets 10/11), in live play.
function eligible(world,i){
 const a=world.actors[i],state=world.sceneState;
 if(world.match.paused||!(world.training||world.match.phase==='fight'))return false;
 if(state.finisher||state.inputLock||state.ringOut)return false;
 return [0,1,10,11].includes(a.read(0x34,2))&&!!(a.read(0x54,2)||a.read(0xE4));
}
// Queue the pose like any recognised move, so forced actions (grabs, continuations) still take precedence.
function request(world,i){
 if(world.players?.[i]?.santaOrchid)return !!globalThis.KINativeSantaOrchid?.taunt(world,i);
 const actor=world.actors[i];
 if(actor.customFighter){
  if(!actor.customFighter.poses.taunt||actor.customAttack||!eligible(world,i))return false;
  actor.customTaunt=world.fighterT;
  return true;
 }
 const id=move(actor.definition);
 if(id===null||!eligible(world,i))return false;
 world.pending[i]={command:{kind:'move',move:id},frame:world.t};
 // roster tauntPips (Santa Jago: 2): each taunt adds that many KI2 meter levels (48 of 192 each)
 const bonus=world.players?.[i]?.tauntMeter|0,a=world.actors[i];if(bonus&&a.definition.game===2)a.write(-0x1FB,1,Math.min(192,a.read(-0x1FB)+bonus));
 return true;
}
globalThis.KINativeTaunt=Object.freeze({move,eligible,request});
})();
