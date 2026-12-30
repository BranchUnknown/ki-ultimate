// Ultimate addition (not in the arcade): Kim Wu's dragon shrine on the KI2 Dojo (stage 8), the stage object that
// story flag 19 was evidently meant for (her ending graph 88037DC0 branches on it, but stage table 8800B4C0 has no
// Dojo entry and the Dojo has no stage actors). User-made art: assets/kimwu-shrine/state0..3.png.
// A fighter in hit reaction (+2C & 0x10) entering the shrine's span is one impact (once per knockback); three impacts destroy
// it. Flag 19 = the shrine was destroyed, like the other stage events: on, her story is past failures; off, she is undefeated.
(function(){'use strict';
const STAGE=8,X=232*256,HALF=34*256,DEPTH=64*256,COOLDOWN=45,STATES=4;
function create(){return {hits:0,cooldown:[0,0],flash:0,inside:[false,false]};}
// It stands at (X, z 0). fighters: [{x, z, reacting}] for the two fighters (24.8 world units; no z = on its line). Returns true when an impact landed.
function update(state,fighters){
 let hit=false;if(state.flash)state.flash--;
 fighters.forEach((f,i)=>{
  // one impact per knockback: count when a reacting fighter first enters the span, not every frame it stays there
  const inside=f.reacting&&Math.abs(f.x-X)<=HALF&&Math.abs(f.z||0)<=DEPTH,entered=inside&&!state.inside[i];state.inside[i]=inside;
  if(state.cooldown[i]){state.cooldown[i]--;return;}
  if(state.hits>=STATES-1||!entered)return;
  state.hits++;state.cooldown[i]=COOLDOWN;state.flash=6;hit=true;});
 return hit;
}
const survived=state=>!!state&&state.hits<STATES-1;
const frame=state=>Math.min(STATES-1,state?.hits|0);
globalThis.KINativeShrineKI2=Object.freeze({STAGE,X,HALF,DEPTH,create,update,survived,frame});
})();
