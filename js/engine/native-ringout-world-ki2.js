// KI2 ring-out world lifecycle: flat zones 0/4/11/12, bridge 5 (kind 5) and 3D stages 6-10 (kind 6; 7 and 10 have
// no ring-out rule, only the z pull). Source FBE0 entry (every kind reaches LAB_8800FE1C: 887F5700=1) and FightFrame 37B0 timer;
// the 3D kinds use the 88010114/1011C bounds (KINativeRingOutBoundaries.outside). FBE0's per-frame kind-6 z pull
// toward the opponent (stages other than 9, before the gates) runs for both fighters. Not ported: stage-5 8800F90C.
// Only the flat zone stages add the camera origin to x: the bridge and 3D stages already use the arcade's centred x
// (adding it made every Dojo knockdown look outside the ring).
// The streamed splat presentation is reported as an event; it still needs its art renderer.
(function(){'use strict';
function configure(world,image,stage){world.ringOutData=image?.game===2&&[0,4,5,6,7,8,9,10,11,12].includes(stage)?KINativeRingOutBoundaries.decode(image,stage):null;
 if(world.ringOutData){const p=0x8800B288+image.u8(0x8800B278+stage);world.ringOutData.image=image;world.ringOutData.movieEntry=Array.from({length:20},(_,i)=>image.u8(p+i));}}
function detect(world,side){const data=world.ringOutData,scene=world.sceneState;if(!data||world.training||scene.ringOut||scene.teamFall||(world.match.phase!=='fight'&&!scene.gargosDefeat?.count))return false;if(data.kind===6&&data.stage!==9)KINativeRingOutBoundaries.prepare(data,world.actors[side],world.actors[side^1]);if(scene.ringOutSelectedSide!==side)return false;const actor=world.actors[side],origin=world.options.arena&&data.kind!==5&&data.kind!==6?KINativeCamera.origin(world.options.arena):0,proxy=KINativeTeamFall.reader(world,side,{read:(field,n)=>field===4&&n===4?((actor.read(4,4)|0)+origin)>>>0:actor.read(field,n)}),rule=KINativeRingOutRules.evaluate(data,proxy,{clock:world.match.remaining,selected:true,outside:data.boundary?KINativeRingOutBoundaries.outside(data,proxy):false});if(!rule)return false;if(KINativeTeamFall.relay(world,side))return KINativeTeamFall.start(world,side,rule);KINativeRingOutRules.enter(actor,side,rule,scene);Object.assign(scene.ringOut,{stage:data.stage,started:world.t,splat:false});KINativeFinalKO.restoreRates(scene.finalKO,world.actors);world.match.phase='finisher';return true;}
function falling(world,side){return KINativeTeamFall.falling(world,side)||!!world.sceneState.ringOut&&world.sceneState.ringOut.side===side&&!world.sceneState.ringOut.complete;}
function advance(world){
 const scene=world.sceneState,s=scene.ringOut,data=world.ringOutData;if(!s||s.game!==2||!data||s.complete)return false;s.elapsed++;
 const update=a=>{world.vm.tick(a,1024,world.context(s.side));if(a.events.length)world.emit(a.events.splice(0));};
 if(s.movie){
  KINativeRingOutPresentation.movieTick(s.movie,update);s.timer=s.movie.timer;scene.matchEndTimer=s.timer;
  for(const event of s.movie.events||[]){if(event.pulse!==undefined)KINativeScreenEffects.setPulse(scene,event.pulse);if(event.sound!==undefined)world.emit([{kind:'sound',game:2,id:event.sound,category:'sfx'}]);}
  if(!s.movie.complete)return true;
  s.complete=true;const event=world.match.finish(s.side^1,'ring-out');world.match.phase='over';world.match.wait=0;if(world.options.onMatchEvent)world.options.onMatchEvent(event);return true;
 }
 s.timer--;scene.matchEndTimer=s.timer;if(s.timer!==60)return true;
 s.splat=true;
 // Keep scene-owned screen/script fields outside the fighter's world physics.
 // The selected stage owns the script dialect; cross-play retains local art.
 const victim=world.actors[s.side],type=victim.definition.game===2?victim.definition.type:KINative.counterpartType(victim.definition.type),actor=new KINative.Actor(data.image.fighter(type));
 new Uint8Array(actor.fields.buffer).set(new Uint8Array(victim.fields.buffer));
 // 880024xx: the movie word is 322744FF (the alternate clock) while the Gargos defeat count 887F9844 runs, else the stage entry's
 s.movie=KINativeRingOutPresentation.movieStart(actor,data.movieEntry,s.stage,data.kind,update,!!scene.gargosDefeat?.count);
 s.timer=s.movie.timer;scene.matchEndTimer=s.timer;
 world.emit([{kind:'stage-ringout-splat',game:2,stage:s.stage,side:s.side,timer:250,script:0x88031a90}]);return true;
}
globalThis.KINativeRingOutWorldKI2=Object.freeze({configure,detect,falling,advance});})();
