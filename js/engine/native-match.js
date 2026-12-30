// Ultimate match lifecycle. No arcade board, asset loads, or presentation dependencies.
(function(){
'use strict';
const HEALTH=0x7800;
class Match {
 constructor({seconds=99,introFrames=90,breakFrames=111,endFrames=120}={}){
  if(!Number.isInteger(seconds)||seconds<1||seconds>999)throw new Error('Invalid match clock');
  for(const frames of [introFrames,breakFrames,endFrames])if(!Number.isInteger(frames)||frames<0)throw new Error('Invalid match transition duration');
  this.options={seconds,introFrames,breakFrames,endFrames};this.reset();
 }
 reset(){this.phase=this.options.introFrames?'intro':'fight';this.wait=this.options.introFrames;this.remaining=this.options.seconds*60;this.winner=null;this.reason=null;this.breaking=[];this.knockedOut=[false,false];this.timeUp=null;this.freeze=0;this.deferredFreeze=0;this.paused=false;this.frame=0;}
 get seconds(){return Math.ceil(this.remaining/60);}
 get active(){return !this.paused&&this.phase==='fight'&&!this.freeze;}
 hitstop(frames,{deferred=false}={}){if(!Number.isFinite(frames)||frames<0)throw new Error('Invalid hitstop');if(deferred)this.deferredFreeze=Math.floor(frames);else this.freeze=Math.max(this.freeze,Math.floor(frames));}
 health(actor){return actor.read(0x54,2)+(actor.read(0x8F)?0:HEALTH);}
 timeoutWinner(actors,players=[],teamRemaining){
  // KI1 TimeOver 8800BF04; KI2 880145A8. KI2's Gargos/CPU
  // branch precedes health comparison. CPU P1 wins when both are CPUs.
  const cpu=players.map(p=>!!p?.cpu),games=actors.map(a=>a.definition?.game);
  if(actors.some((a,i)=>games[i]===2&&a.read(0)===11&&!players[i]?.normalBoss)&&(cpu[0]||cpu[1]))return cpu[0]?0:1;
  const health=actor=>teamRemaining?actor.read(0x54,2):this.health(actor);
  const a=health(actors[0]),b=health(actors[1]);
  if(a!==b)return a>b?0:1;
  if(cpu[0]||cpu[1])return cpu[0]?0:1;
  // Only two KI1 fighters have comparable source KI1 score fields. Mixed
  // matches use the shared health/CPU/full-bar rules, without comparing a
  // KI1 score with the unrelated KI2 actor field at the same offset.
  if(games[0]===1&&games[1]===1){
   const x=actors[0].read(0xB4,4)|0,y=actors[1].read(0xB4,4)|0;
   if(x!==y)return x>y?0:1;
  }
  return actors[1].read(0x54,2)===HEALTH?null:0;
 }
 finish(winner,reason){this.winner=winner;this.reason=reason;this.phase=this.options.endFrames?'finish':'over';this.wait=this.options.endFrames;this.freeze=0;this.deferredFreeze=0;return {kind:'finish',winner,reason};}
 barBreak(side){
  if(this.breaking.includes(side))return null;
  this.breaking.push(side);this.phase='bar-break';this.wait=this.options.breakFrames;this.freeze=0;this.deferredFreeze=0;
  return {kind:'bar-break',sides:this.breaking.slice()};
 }
 before({training=false}={}){
  if(this.paused||(!training&&this.phase==='over'))return {simulate:false};
  this.frame++;
  if(this.freeze){this.freeze--;return {simulate:false};}
  // KI2's 0110C transfers the pending contact pause after one further
  // simulation frame, then decrements it. That first frame must still run.
  if(this.deferredFreeze){this.freeze=this.deferredFreeze-1;this.deferredFreeze=0;}
  if(training)return {simulate:true};
  if(this.phase==='finisher')return {simulate:true};
  if(this.phase!=='fight'){
   if(this.wait>0)this.wait--;
   // Bar-break READY: both arcades keep the fight running (fighters get up and step apart, projectiles explode:
   // native-world.js); only the round clock holds. KI2 887F56F0 / KI1 88086228 count the same 6F frames.
   if(this.wait&&this.phase==='bar-break')return {simulate:true,intermission:this.wait};
   // Round start (READY): the fighters keep animating their stances, as on the board; native-world.js movementLocked
   // holds every input and CPU move until the fight begins. Frozen here, they stood still through READY.
   if(this.wait&&this.phase==='intro')return {simulate:true,intermission:this.wait};
   if(this.wait)return {simulate:false};
   if(this.phase==='finish'){this.phase='over';return {simulate:false,kind:'over',winner:this.winner};}
   this.breaking=[];this.phase='fight';
   return {simulate:false,kind:'fight'};
  }
  return {simulate:true};
 }
 after(actors,{holdClock=false,players=[],teamRemaining,landed=()=>true}={}){
  if(this.paused||this.phase!=='fight')return null;
  const down=[0,1].filter(i=>!actors[i].read(0x54,2));
  if(down.length){
   const eliminated=down.filter(i=>actors[i].read(0x8F)||teamRemaining?.[i]>1);
   // Team Elimination: the beaten fighter also comes to rest on the floor first (landed: native-team-fall.js).
   if(eliminated.length&&eliminated.every(i=>this.knockedOut[i]&&landed(i)))return this.timeUp?this.finish(this.timeUp.winner,'timeout'):this.finish(eliminated.length===2?null:eliminated[0]^1,eliminated.length===2?'double-ko':'ko');
   // The depleted fighter must finish the source knockdown. CHECK_KO refills
   // and requests the intermission; zero health alone does not freeze the fall.
   return null;
  }
  if(holdClock)return null;
  if(this.remaining>0)this.remaining--;
  if(!this.remaining){
   const winner=this.timeoutWinner(actors,players,teamRemaining),losers=[0,1].filter(i=>i!==winner);
   // Team Elimination: time beats the fighter, not the team. He falls like any other knockout, then the result comes.
   if(teamRemaining&&losers.every(i=>teamRemaining[i]>1)){this.timeUp={winner};for(const i of losers)actors[i].write(0x54,2,0);return null;}
   return this.finish(winner,'timeout');
  }
  return null;
 }
}
globalThis.KINativeMatch=Match;
})();
