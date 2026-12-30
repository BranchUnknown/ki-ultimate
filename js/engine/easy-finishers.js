// Gameplay option "Easy Finishers": the SNES port's controller shortcuts (ki-v1.1/port/js/macros.js) for both
// arcade casts. Right stick: up = Humiliation, right/down/left = No Mercy 1/2/3; SNES Style RT = Ultra, LT = Ultimate,
// Modern LT = Ultra, LB = Ultimate. The bindings live in the controller map (ui/input.js FINISHERS, editable in Custom Mapping).
// The motion comes from the fighter's own input list; the engine still decides whether the finisher is allowed.
(function(){
'use strict';
const KI1=['ultra','fin','humil','ultimate'];   // KI1 E9 argument, as the SNES finisher types
const VARIANT=[0xEE,0xF3,0xF4,0xF5];             // KI2 alternate-move gates: prefer the plain motion
function kind(game,motion){
 const gate=motion.steps.find(s=>s.op===0xE9);if(!gate)return null;
 if(game===1)return gate.min||motion.steps.some(s=>s.op===0xE2)?KI1[gate.min]||null:null;   // Ultra = combo ender
 if(gate.min)return 'ultra';                    // KI2: opponent on the last bar
 if(gate.max)return null;                       // KI2 Mini-Ultra (first bar): no shortcut
 return motion.steps.some(s=>s.op===0xE2)?'ultimate':'fin';
}
function shortcuts(definition){
 const out={ultra:null,ultimate:null,humil:null,fin:[]},plain=new Set();
 for(const entry of new KINativeInputs(definition).list(0)){
  if(entry.hold)continue;
  for(const motion of entry.motions){
   const k=kind(definition.game,motion);if(!k||motion.unavailable)continue;
   const clean=!motion.steps.some(s=>VARIANT.includes(s.op)),pick={entry,motion};
   if(k==='fin'){if(!out.fin.some(f=>f.motion.move===motion.move))out.fin.push(pick);continue;}
   if(!out[k]||(clean&&!plain.has(k))){out[k]=pick;if(clean)plain.add(k);}
  }
 }
 // Ultimate's KI2 humiliation routes live outside the original arcade input tables.
 if(definition.game===2){const entry=globalThis.KINativeHumiliation?.entries(definition).find(e=>e.stance===0);if(entry)out.humil={entry,motion:entry};}
 return out;
}
class EasyFinishers {
 constructor(){this.run=[null,null];this.prev=[{},{}];this.previousButtons=[[],[]];this.cache=new WeakMap();}
 static allowed(){return true;}   // every preset has its own finisher bindings
 // side's gamepad, fighter definition, signed facing (+24), and whether that side is a human in a live fight.
 // Returns the arcade input bits to use this frame, or -1 to keep the player's own input.
 frame(side,gp,definition,facing,live,comboActive=false,bufferUltra=false){
  if(!live||!definition){this.run[side]=null;this.prev[side]={};this.previousButtons[side]=[];return -1;}
  if(gp){
   const input=KIInput.current,held=n=>!!input?.finisherHeld(gp,n,this.previousButtons[side],comboActive,side),state={
    humil:held('Humiliation'),fin1:held('NoMercy1'),fin2:held('NoMercy2'),fin3:held('NoMercy3'),ultra:!bufferUltra&&held('Ultra'),ultimate:held('Ultimate'),
   },previous=this.prev[side];
   if(!this.run[side])for(const k in state)if(state[k]&&!previous[k]){this.start(side,definition,facing,k);break;}
   this.prev[side]=state;
   this.previousButtons[side]=gp.buttons.map(button=>button.pressed||button.value>.5);
  }
  const run=this.run[side];if(!run)return -1;
  const word=run.shift();if(!run.length)this.run[side]=null;return word;
 }
 start(side,definition,facing,k){
  let list=this.cache.get(definition);if(!list){list=shortcuts(definition);this.cache.set(definition,list);}
  // fewer than three No Mercies: the other directions use the first (as on the SNES)
  const pick=k.startsWith('fin')?list.fin[+k.slice(3)-1]||list.fin[0]:list[k];if(!pick)return;
  const pads=KINativeTraining.compile(definition,pick.entry,pick.motion,facing);if(pads)this.run[side]=[0,...pads];
 }
}
// Fighter definitions for the board-driven screens (Classic, Versus), read from the same program image the board
// runs; eyedol = the image carries the Eyedol finisher extension. Null until the image has loaded.
const images=new Map();
EasyFinishers.definition=(game,type,eyedol=false)=>{
 const key=game+(eyedol?'e':'');let entry=images.get(key);
 if(!entry){entry={definitions:[]};images.set(key,entry);KIBoot.prepare(game).then(L=>{entry.image=new KINative.Image(game,eyedol?KIEyedolFinishers.build(L.image):L.image);}).catch(()=>images.delete(key));}
 return entry.image?(entry.definitions[type]||=entry.image.fighter(type)):null;
};
EasyFinishers.shortcuts=shortcuts;
globalThis.KIEasyFinishers=EasyFinishers;
})();
