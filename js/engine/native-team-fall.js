// Team Elimination: a fighter with teammates left is knocked off the stage. Same entry rules as the stage's ring-out
// (native-ringout-world-ki1/ki2.js), but no result scene: the camera holds still, he drops past the stage, and once he
// is out of view the ordinary knockout result brings in the next fighter. The last fighter keeps the full ring-out.
// Also here: when a beaten team fighter has come to rest (landed), so the match never stops him in the air.
(function(){'use strict';
const GONE=-240*256;    // height by which a falling fighter is below the picture
const LIMIT=180;        // frames, if something keeps him in view
const REST=6;           // frames on the floor that count as landed (a bounce leaves it again at once)
const STUCK=300;        // frames at zero health before the result comes anyway
const relay=(world,side)=>!world.training&&world.options.teamRemaining?.[side]>1;
const falling=(world,side)=>world.sceneState.teamFall?.side===side;
// The ring-out rules ask for the last life bar; a relay fighter has only one, stored as the first.
const reader=(world,side,proxy)=>relay(world,side)?{read:(field,size)=>field===0x8F?1:proxy.read(field,size)}:proxy;
function start(world,side,rule){
 const scene=world.sceneState,actor=world.actors[side];
 scene.teamFall={side,elapsed:0,gone:false};
 actor.write(0x54,2,0);
 if(rule.nudge){actor.write(16,4,Math.max(0x500,(actor.read(16,4)|0)+0x300));actor.write(0x84,4,0x90500);}
 KINativeFinalKO.restoreRates(scene.finalKO,world.actors);
 return true;
}
// Once per simulated frame. True while the fall owns the match (no knockout or time result meanwhile).
function advance(world){
 const fall=world.sceneState.teamFall;if(!fall||world.match.phase!=='fight')return false;
 fall.elapsed++;
 if((world.actors[fall.side].read(0x0C,4)|0)>GONE&&fall.elapsed<LIMIT)return true;
 fall.gone=true;world.match.knockedOut[fall.side]=true;
 const event=world.match.finish(world.actors[fall.side^1].read(0x54,2)?fall.side^1:null,'ko');
 if(world.options.onMatchEvent)world.options.onMatchEvent(event);
 return true;
}
// Per frame: how long each beaten team fighter has been down (the last one of a team may still rally from Danger).
function track(world){
 if(!world.options.teamRemaining||world.training)return;
 const rest=world.sceneState.teamRest||=[{down:0,floor:0},{down:0,floor:0}];
 for(let side=0;side<2;side++){
  const actor=world.actors[side],state=rest[side];
  if(actor.read(0x54,2)){state.down=state.floor=0;continue;}
  state.down++;state.floor=(actor.read(0x0C,4)|0)>0?0:state.floor+1;
  if((relay(world,side)&&world.sceneState.ultra!==1||world.sceneState.ultra===2)&&state.down>=STUCK)world.match.knockedOut[side]=true;
 }
}
const landed=(world,side)=>{const state=world.sceneState.teamRest?.[side];return !world.options.teamRemaining||!state||state.floor>=REST||state.down>=STUCK;};
globalThis.KINativeTeamFall=Object.freeze({relay,falling,reader,start,advance,track,landed});
})();
