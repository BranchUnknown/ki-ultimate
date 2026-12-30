// Ultimate (Finisher Reaction Editor "Victim exit" options) for a custom finisher reaction:
//  launch  - the victim flies up and off the top of the screen;
//  swallow - a hole opens under the victim, who sinks into it (the renderer masks the body at the floor line,
//            js/game/native-test.js), then the hole closes.
// and the "Iced over" look: frost climbs the victim's body from the feet (gl.js frost mode), with either exit or none.
// Arcade reference: KI1 Glacius' No Mercy (move 81) plays the victim's own ice-statue animation 155 (pre-drawn art,
// palette bank and +8C unchanged), so a generic palette remap stands in for it on every victim.
// Runs after the world's arena / wall clamps each frame and owns the victim's placement from then on. The reaction's
// own script and art keep playing; only the placement is replaced. Nothing here touches the arcade dialects.
(function(){'use strict';
const TOP=1200*256;   // far above any stage's top edge (the 1080 px view is 240 arcade units tall)
const DEPTH=200*256;  // deeper than any fighter frame is tall: fully under the floor
const OPEN=10,CLOSE=12;   // hole opening / closing frames at speed 1
function step(world){
 for(let i=0;i<2;i++){
  const v=world.actors[i],death=v?.finisherDeath,custom=death?.started?(death.custom||(death.allowExit?death.exit:null)):null,mode=custom?.launch?'launch':custom?.swallow?'swallow':null;
  // ice: a look, not an exit (combines with either). +1 per frame from the reaction's start; the renderer reads frost().
  if(death?.started&&custom?.ice){if(!v.ice||v.ice.custom!==custom)v.ice={custom,t:0};v.ice.t++;}else if(v?.ice)delete v.ice;
  // Orchid frog (KIAnimationEdits frog reaction): the frog is squashed when the attacker comes down on it after a jump of at
  // least 32 units, within 48 units of the frog (KI1 Orchid's stomp lands 16 units away). squash = reaction tick it happened.
  if(death?.started&&custom?.frog){const a=world.actors[i^1],h=a.read(0x0C,4)|0,dx=Math.abs((a.read(4,4)|0)-(v.read(4,4)|0));if(!v.frogState||v.frogState.custom!==custom)v.frogState={custom,peak:0,squash:null};const f=v.frogState;f.peak=Math.max(f.peak,h);if(f.squash===null&&f.peak>=32*256&&h<=0&&dx<=48*256)f.squash=death.elapsed||0;}else if(v?.frogState)delete v.frogState;
  if(!mode){if(v?.launch)delete v.launch;continue;}
  const speed=custom[mode];let s=v.launch;
  if(!s||s.custom!==custom||s.mode!==mode){
   const a=world.actors[i^1],away=((v.read(4,4)|0)>=(a.read(4,4)|0))?1:-1;
   s=v.launch={mode,custom,speed,t:0,x:v.read(4,4)|0,h:Math.max(0,v.read(0x0C,4)|0),vx:away*Math.round(256*speed),vy:Math.round(9*256*speed),ay:Math.round(48*speed),depth:0,sink:0,hole:0};
  }
  s.t++;
  if(mode==='launch'){
   if(s.h<TOP){s.x+=s.vx;s.h=Math.min(TOP,s.h+s.vy);s.vy+=s.ay;}
   v.write(4,4,s.x);v.write(0x68,4,s.x);v.write(0x0C,4,s.h);v.write(0x98,4,s.h);v.write(0x10,4,0);continue;
  }
  // swallow: drop to the floor, open the hole, sink ever faster, close the hole over the victim
  const open=Math.max(1,Math.round(OPEN/speed)),close=Math.max(1,Math.round(CLOSE/speed));
  if(custom.portalDrop){
   if(s.t===1)s.vy=11*256;
   const falling=s.h>0||s.vy>0;
   if(falling){s.h=Math.max(0,s.h+s.vy);s.vy-=148;}
   if(death.portalOpen&&s.depth<DEPTH)s.hole=Math.min(1,s.hole+1/open);
   if(s.h===0&&s.hole>=.6&&s.depth<DEPTH){
    s.sink=Math.max(s.sink+48,-s.vy);s.depth=Math.min(DEPTH,s.depth+s.sink);
   }else if(s.depth===DEPTH)s.hole=Math.max(0,s.hole-1/close);
  }else if(s.h>0)s.h=Math.max(0,s.h-Math.round(12*256*speed));
  else if(s.depth<DEPTH){s.hole=Math.min(1,s.hole+1/open);if(s.hole>=.6){s.sink+=Math.round(40*speed);s.depth=Math.min(DEPTH,s.depth+Math.round(256*speed)+s.sink);}}
  else s.hole=Math.max(0,s.hole-1/close);
  v.write(4,4,s.x);v.write(0x68,4,s.x);v.write(0x0C,4,s.h-s.depth);v.write(0x98,4,s.h);v.write(0x10,4,0);
 }
}
// Iced over: frost front 0..1 (fraction of the body, from the feet up) after ICE frames at speed 1.
const ICE=24;
function frost(actor){const s=actor?.ice;return s?Math.min(1,s.t*s.custom.ice/ICE):0;}
function active(actor){return !!actor?.launch;}
// Renderer: the hole under a swallowed victim. depth / floor in arcade units * 256, hole 0..1 open.
// show = false: the editor's "hide the hole" option, the victim is only masked away at the floor line.
function hole(actor){const s=actor?.launch;return s?.mode==='swallow'?{open:s.hole,show:!s.custom.hideHole,depth:s.depth,airborne:s.h,done:s.depth>=DEPTH&&s.hole<=0}:null;}
globalThis.KINativeLaunch=Object.freeze({step,active,hole,frost,TOP,DEPTH,ICE});
})();
