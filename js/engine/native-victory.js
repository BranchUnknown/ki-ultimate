// EndMatch / timer BE dispatch: KI1 880036F4..3774, KI2 8800542C..54DC.
// E8 in SetWinPose is a disk-sector cursor; the pose itself comes from these move tables.
(function(){'use strict';
function selection(actor,{draw=false,alternate=false}={}){
 const game=actor.definition.game,table=game===1?(draw?0x8800E153:0x8800E147):(draw?0x88016967:alternate?0x8801695B:0x8801694F);
 return {table,move:actor.definition.image.u8(table+actor.definition.type),bank:game===1?(draw?9:0):'ki2'};
}
// Match-end announcer. Original: EndMatch plays 4000 + 0x568 ("Winner!") for a human winner unless an Ultra ran
// (KI1 88006F2C..6F48 / 88006F74..6F90, KI2 8800AFD8), 4000 + 0x56D on a timeout (DecideTimeOut), and the perfect
// bonus "Perfect" when the human winner never lost a bar at full health (KI1 timer 100, 0x5ED). Ultimate adds the
// unused lines (identified by the user in Options > Sound Test): "Awesome Victory" 152A after a finisher,
// "Supreme Victory" 152C when the winner never lost a bar. A humiliation's own call (1590) plays as it starts.
const VOICE={winner:0x1508,time:0x150D,awesome:0x152A,supreme:0x152C,perfect:0x158D,ultimate:0x1594};
function callout(world){
 const {winner,reason}=world.match,state=world.sceneState;
 if(winner==null)return null;
 if(state.ultimateCombo?.side===winner)return 'ultimate';
 if(reason==='no-mercy'||reason==='humiliation'||state.ultra)return 'awesome';
 if(!world.actors[winner].read(0x8F)||state.ringOut?.game===1)return 'supreme';
 return null;
}
function announce(world,v){
 const w=world.match.winner;if(w===null||world.players?.[w]?.cpu)return;
 const a=world.actors[w],reason=world.match.reason,flawless=!a.read(0x8F);
 if(v.elapsed===1){
  const defer=world.options?.deferVictoryCallouts;
  if(defer?callout(world):world.sceneState.ultra||reason==='humiliation')return;
  const id=reason==='timeout'?VOICE.time:reason==='no-mercy'?VOICE.awesome:flawless||world.sceneState.ringOut?.game===1?VOICE.supreme:VOICE.winner;
  world.emit([Object.freeze({kind:'sound',game:id===VOICE.winner||id===VOICE.time?a.definition.game:1,id})]);
 }
 if(v.elapsed===140&&world.match.remaining>0&&flawless&&a.read(0x54,2)===0x7800){
  if(a.definition.game===1)a.write(0xB4,4,a.read(0xB4,4)+100000); // KI1 880023DC; KI2 880038xx has sounds only.
  v.perfect=true;
  if(!world.options?.deferVictoryCallouts)world.emit([Object.freeze({kind:'sound',game:1,id:VOICE.perfect})]);
 }   // end timer F0 -> 100
}
// Preserve score finalization, then hold the finished pose for one second at 60 Hz. A pose that never completes
// (a fighter that cannot land or loops oddly) must not keep the post-match menu away for good: 15 s after the result
// timer the match counts as ready regardless.
const READY_LIMIT=241+900;
function ready(world){
 const v=world.sceneState.victory;if(!v||v.elapsed<241)return false;if(v.elapsed>=READY_LIMIT)return true;
 const sides=world.match.winner===null?[0,1]:[world.match.winner];
 return sides.every(i=>v.completed?.[i]!==undefined&&v.elapsed-v.completed[i]>=60);
}
// Ultimate: after a finisher the winner's pose starts as the original's result timer passes BE (5 frames after the
// finisher timer runs out, C3 -> BE), while the victim's death plays on. It used to wait for the whole result hold
// (matchEndTimer) and then the ordinary F0 -> BE wait as well: about four seconds of the winner standing still.
// The match result, voices and banners still follow at the hold's end. native-world.js skips the posing winner.
function early(world){
 const state=world.sceneState;
 return !world.training&&world.match.phase==='finisher'&&!!state.finisherEnding&&!state.finisherEndTimer&&state.matchEndTimer<=0xBE&&state.finisherWinner!==undefined&&state.finisherWinner!==null;
}
function tick(world){
 if(early(world)){const state=world.sceneState,v=state.victory||(state.victory={elapsed:0,started:[false,false],completed:[],poseFrames:[new Set(),new Set()],early:true});pose(world,v,state.finisherWinner,state.finisherWinner,true);return;}
 if(world.training||!['finish','over'].includes(world.match.phase))return;
 const state=world.sceneState,v=state.victory||(state.victory={elapsed:0,started:[false,false]});v.elapsed++;v.completed||=[];v.poseFrames||=[new Set(),new Set()];
 // KI1 FighterUpdate's +26 score timer keeps running during the source's
 // F0-frame result hold, even though ordinary native combat has stopped.
 if(v.elapsed<=240)for(const a of world.actors.slice(0,2))if(a.definition.game===1&&a.read(0x26))KINativeStatus.tick(a);
 announce(world,v);
 if(v.elapsed<50&&!v.early)return; // original result timer F0 -> BE (a finisher's pose already started: early)
 for(let i=0;i<2;i++)pose(world,v,i,world.match.winner,false);
}
function pose(world,v,i,winner,before){
 {const state=world.sceneState;
  // TimeOver (KI1 8800BF04..BFE4, KI2 880145A8..880146C0) sets the result flag (88089F20 / 887F9838) to 1 and
  // streams the lower-health fighter's draw pose; EndMatch (KI1 8800372C..3748, KI2 88005484..880054A0) then gives
  // that loser its draw-table move. KO losers play nothing.
  const loser=winner!==null&&winner!==i;
  if(loser&&world.match.reason!=='timeout')return;
  if(state.flyAwayWinner===i){v.started[i]=true;v.completed[i]??=v.elapsed;return;}
  const a=world.actors[i],context={...world.context(i),endHold:true,onPoseComplete:()=>{v.completed[i]??=before?0:v.elapsed;}};
  if(!v.started[i]){
   if((a.read(0x98,4)|0)>0){
    // still airborne: let it land first. One left hovering by a move that switched gravity off (+3C) gets gravity
    // (KI1 4 bytes, KI2 2); after 4 s in the air it is put on the floor so its pose can start.
    const ki2=a.definition.game===2;if(!a.read(0x3C,ki2?2:4))a.write(0x3C,ki2?2:4,0x60);
    if(v.elapsed>=50+240){a.write(0x0C,4,0);a.write(0x98,4,0);a.write(0x10,4,0);}
    KINativePhysics.vertical(a);KINativePhysics.floor(a,0);return;}
   const pose=selection(a,{draw:winner===null||loser,alternate:!a.read(0x8F)||!!state.endMusic});
   if(a.definition.game===1)KINativeArtStream.request(a,pose.bank,context);
   else globalThis.KINativeArtStreamKI2?.request(a,0x43,0,0,context);
   // a follow-along effect child (type 30 with +B4: Glacius's ring, glows) left running from the fight copies the anchor's
   // animation, so it would draw the win pose's effect-table frames over it: end those first (the pose's own spawn later)
   for(let k=2;k<world.actors.length;k++){const c=world.actors[k];if(c?.read(0)===30&&c.read(0xB4)&&c.read(0x54)===i)world.projectiles.remove(k);}
   KINativeMoves.start(a,pose.move,context);a.victoryMove=pose.move;v.started[i]=true;
   if(a.definition.game===2){a.write(0x40,4,0x00C800C8);a.write(0x4C,4,0x00C800C8);}
  }
  if(v.completed[i]!==undefined)return;
  // A repeating win pose is complete after its first full script/frame cycle.
  if(a.timer<256){const key=a.script+':'+a.read(0x34,2)+':'+a.frame;if(v.poseFrames[i].has(key)){context.onPoseComplete();return;}v.poseFrames[i].add(key);}
  world.vm.tick(a,1024,context);if(a.ended)context.onPoseComplete();KINativePhysics.vertical(a);KINativePhysics.floor(a,0);KINativePhysics.knockback(a);
  if(a.events.length){world.emit(a.events);a.events.length=0;}
 }
}
globalThis.KINativeVictory=Object.freeze({selection,tick,ready,early,callout,VOICE});
})();
