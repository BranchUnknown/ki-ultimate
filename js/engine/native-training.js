// Training opponents generate controller inputs; they do not force combat results.
(function(){
 'use strict';
 const MODES=['manual','stand','crouch','guard','guard-high','guard-low','jump','cpu','combo','recording','freeze','breaker','attack','savant','parry'];
 // Only expose casts whose source opener/cancel/ender paths have been played
 // through here. Other casts can still use a controller recording; selecting
 // an unsupported transformation or shared-bank finisher is not a preset.
 const presets={1:new Set([1,6,9]),2:new Set([1,2,3,4,5,6,7,8,10])};
 // Source moves observed spawning projectiles by the projectile-pass probes.
 const projectiles={"1:1":[33,43,44,65],"1:4":[35,36,37,42,58,60,65],"1:5":[39,40,41,67],"1:6":[51,57,58,59,62,71,88,106],"1:7":[43,44,45,58,64],"1:8":[24,25,26],"1:9":[49,50,51,54,85,88],"1:10":[37,54,55,57,86,96],"1:11":[11,26,27,32],"2:1":[33,43,44,81],"2:3":[67,125],"2:5":[33,43,44,54],"2:6":[51,52,57,58,59,80,97,119,127],"2:7":[33,61,65,68,82],"2:9":[33,43,44,97],"2:11":[33]};
 // Choices verified against a close standing dummy with the original move scripts.
 const LONG_ROUTES={'1:1':[9,14],'1:9':[11,31],'2:1':[1,9]};
 const DEFAULT_DRILL=Object.freeze({action:'stand',block:'guard',attack:'combo',normal:16,style:'heavy',hits:8});
 const hasPreset=d=>!!presets[d.game]?.has(d.type);
 function compile(definition,entry,motion,facing){
  const image=definition.image,table=definition.game===1?(facing>0?0x88005DE4:0x88005DF8):(facing>0?0x880097F4:0x88009808),pads=[];
  const bits=op=>op<0x40?image.u16(table+2*(op>10?op-10:op)):op&63;
  for(const step of motion.steps){
   if(step.op===0xE1){pads.push(bits(step.max));continue;}
   if(step.op>=0xE0)continue;
   const n=Math.max(1,step.min);if(n>90)return null;
   for(let i=0;i<n;i++)pads.push(bits(step.op));
  }
  if(!pads.length)pads.push(0);
  if(motion.steps.at(-1)?.op>=0xE0)pads.push((pads[pads.length-1]&0x300)|entry.mask);
  else pads[pads.length-1]|=entry.mask;
  pads.push(0);return pads;
 }
 class Opponent {
  constructor(definition,mode='manual'){this.definition=definition;this.inputs=new KINativeInputs(definition);this.record=[];this.mode=mode;this.drill={...DEFAULT_DRILL};this.routeSeed=0;this.reset();}
  reset(){this.queue=[];this.cursor=0;this.wait=0;this.recording=false;this.attempts=0;this.successes=0;this.expected=null;this.practicePhase=0;this.practiceUntil=0;this.drillClosing=false;this.changeRoutePending=false;this.routeOpener=null;this.alternateOpener=null;this.expectedOpener=false;}
  configure(mode){if(!MODES.includes(mode))throw new Error('Invalid training opponent mode');this.mode=mode;this.reset();}
  configureDrill(settings){
   const wasLong=this.drill.style==='long'&&this.mode==='attack'&&this.drill.attack==='combo';
   this.drill={...this.drill,...settings};
   if(this.drill.style==='long'&&!wasLong)this.pickComboRoute();
   this.configure(this.drill.action==='block'?this.drill.block:this.drill.action);
  }
  pickComboRoute(){
   const routes=LONG_ROUTES[this.definition.game+':'+this.definition.type];
   const choices=routes?.filter(seed=>seed!==this.routeSeed);
   this.routeSeed=choices?.length?choices[Math.floor(Math.random()*choices.length)]:(this.routeSeed+1+Math.floor(Math.random()*65534))%65535;
   return this.definition.game===1&&!!routes;
  }
  requestComboRoute(){this.changeRoutePending=true;}
  beginRecord(){this.reset();this.record=[];this.recording=true;}
  endRecord(mode='combo'){this.recording=false;this.mode=mode;this.cursor=0;this.wait=30;}
  note(command){
   if(command?.kind!=='move'||command.move!==this.expected)return;
   this.successes++;
   if(this.expectedOpener){
    if(this.alternateOpener!==null&&command.move!==this.alternateOpener)this.alternateOpener=null;
    this.routeOpener=command.move;
   }
   this.expected=null;this.expectedOpener=false;
  }
  plan(actor,opponent,context,breaker){
   const drill=context.trainingDrill;
   const bridge=breaker?KINativeInputControl.crossBreaker(actor,opponent):null,cancel=bridge?bridge.cancel:actor.read(0xA8),combo=!!(opponent.read(0x2C)&16)&&actor.read(0x8D)>0;
   if(breaker&&(!(actor.read(0x2C)&16)||!cancel))return null;
   if(!breaker&&(actor.read(0x2C)&16))return null;
   if(!breaker&&!combo&&(actor.read(0x2C)&6))return null;
   if(!breaker&&combo&&!cancel&&!(actor.read(0x50,2)&63))return null;
   let allowed=null;
   if(cancel){
    const image=actor.definition.image,table=image.u32((actor.definition.game===1?0x88033D44:0x8802FF28)+actor.read(0)*4),list=image.u32(table+(cancel&63)*4);allowed=[];
    for(let i=0;i<256;i++){const move=image.u8(list+i);if(!move)break;allowed.push(move);}
   }
   const entries=this.inputs.list(0).slice();if(!breaker&&!combo){
    // Combo's heavy-punch starter keeps a reachable follow-up with ordinary
    // body separation; his medium-kick route relied on overlapping the dummy.
    // Fulgore's quick-kick route keeps a valid follow-up at KI1's normal
    // 208 rate. The former medium-kick practice relied on the faster 256.
      // KI2 Tusk/Fulgore use their heavy-kick opener at the source 200 rate.
    const preferred=this.definition.game===1&&this.definition.type===6?8:this.definition.game===2&&this.definition.type===2?4:this.definition.game===2&&[4,6].includes(this.definition.type)?32:16;
    const rank=m=>m===preferred?0:m>=8?1:2;entries.sort((a,b)=>rank(a.mask)-rank(b.mask));
   }
   let best=null;
   for(const entry of entries){
    if(bridge&&!(entry.mask&bridge.mask))continue;
    if(entry.release)continue;
    for(const motion of entry.motions){
     if(context.motionFilter&&!context.motionFilter(entry,motion))continue;
     if(context.crossPlay&&globalThis.KINativeGrabs?.isThrowMove(actor,motion.move))continue;
     if(context.practiceExclude?.includes(motion.move))continue;
     if(motion.unavailable||motion.steps.some(s=>s.op===0xE9||s.op===0xEF||s.op===0xF0||s.op===0xF2))continue;
     const isBreaker=motion.steps.some(s=>s.op===0xE8),isCombo=motion.steps.some(s=>[0xE2,0xE3,0xE6,0xEE].includes(s.op));
     if(isBreaker!==breaker||(!breaker&&isCombo!==combo))continue;
     if(motion.steps.some(s=>s.op===0xF5))continue;
     const direction=motion.steps.some(s=>(s.op>0&&s.op<0x40)||s.op===0xE1);
     if(!breaker&&!combo){
      const shot=projectiles[actor.definition.game+':'+actor.definition.type]?.includes(motion.move);
      if(drill==='projectile'){if(!shot)continue;}
      else if(drill==='command'){if(!direction||motion.move>=28)continue;}
      else if(drill==='special'){if(!direction||shot||motion.move<28)continue;}
      else if(motion.move<28||motion.move>=80||!motion.steps.some(s=>s.op>0&&s.op<0x40))continue;
     }
     if(allowed&&allowed.includes(motion.move)===(cancel>=128))continue;
     const clone=new KINative.Actor(actor.definition),other=new KINative.Actor(opponent.definition);new Uint8Array(clone.fields.buffer).set(new Uint8Array(actor.fields.buffer));new Uint8Array(other.fields.buffer).set(new Uint8Array(opponent.fields.buffer));
     const gates={...context,alternateMove:0};let valid=true;
     for(const step of motion.steps)if(step.op>=0xE0&&step.op!==0xE1&&!KINativeInputConditions.test(clone,other,step,gates)){valid=false;break;}
     if(!valid)continue;
     const pads=compile(actor.definition,entry,motion,(actor.read(0x24)<<24)>>24);if(pads){const plan={pads,move:gates.moveOverride===undefined?motion.move:gates.moveOverride};if(!context.planScore)return plan;const score=context.planScore(entry,motion,pads);if(!best||score>best.score)best={plan,score};}
    }
   }
   return best?.plan||null;
  }
  attack(actor,opponent,context,delta){
   const {attack,normal,style,hits}=this.drill;
   const count=actor.read(0x8D),inCombo=!!(opponent.read(0x2C)&16)&&count>0;
   if(!inCombo){
    this.drillClosing=false;
    if(this.changeRoutePending&&!this.queue.length&&!(actor.read(0x2C)&6)){
     this.changeRoutePending=false;
     // Tested route seeds already change the follow-up. Other casts need an explicit
     // alternate opener so a different seed cannot select the same route again.
     if(!this.pickComboRoute()){
      this.alternateOpener=this.routeOpener;
      this.routeOpener=null;
     }
    }
   }
   if(this.queue.length)return this.queue.shift();
   if(this.wait){this.wait--;return 0;}
   const approach=Math.max(60,KINativeBodies.width(actor)+KINativeBodies.width(opponent)+4)*256;
   if(attack!=='projectile'&&!inCombo&&Math.abs(delta)>approach)return delta>=0?512:256;
   if(attack==='normal'){
    if(actor.read(0x2C)&22)return 0;
    this.wait=24;return normal;
   }
   if(attack==='combo'){
    if(this.drillClosing)return 0;
    if(!inCombo&&!hasPreset(actor.definition))return 0;
    const target=hits===12?13:hits;
    const closing=inCombo&&count>=target;
    const preferred=style==='medium'?18:36;
    const planScore=inCombo?(entry,motion)=>{
     const auto=motion.steps.some(step=>step.op===0xE3);
     const directional=motion.steps.some(step=>(step.op>0&&step.op<0x40)||step.op===0xE1);
     const variation=style==='long'?((Math.imul(motion.move+this.routeSeed,1103515245)>>>17)&15):0;
     return (closing?(auto?-100:directional?40:0):auto?(entry.mask&preferred?25:15):directional?12:0)+variation;
    }:this.routeOpener===null?null:(_,motion)=>motion.move===this.routeOpener?1:0;
    const avoid=!inCombo&&this.alternateOpener!==null;
    const plan=(avoid?this.plan(actor,opponent,{...context,planScore,practiceExclude:[this.alternateOpener]},false):null)||
     this.plan(actor,opponent,{...context,planScore},false);
    if(!plan)return 0;
    this.drillClosing=closing;
    this.expectedOpener=!inCombo;
    this.expected=plan.move;this.attempts++;this.queue=plan.pads;return this.queue.shift();
   }
   const plan=this.plan(actor,opponent,{...context,trainingDrill:attack},false);
   if(!plan)return 0;
   this.wait=26;this.expected=plan.move;this.attempts++;this.queue=plan.pads;return this.queue.shift();
  }
  tick(actor,opponent,pad,context,cpu){
   if(this.recording){if(this.record.length<1800)this.record.push(pad&1023);else this.endRecord('recording');return pad&1023;}
   const delta=(opponent.read(4,4)|0)-(actor.read(4,4)|0),back=delta>=0?256:512;
   switch(this.mode){
    case 'manual':return pad;
    case 'stand':return 0;
    case 'crouch':return 128;
    case 'guard-high':return (actor.read(0x5C)||(opponent.read(0x2C)&4))?back:0;
    case 'guard-low':return 128|((actor.read(0x5C)||(opponent.read(0x2C)&4))?back:0);
    case 'guard':return (actor.read(0x5C)||(opponent.read(0x2C)&4))?back|((opponent.read(0x2C)&1)&&!opponent.read(0x98,4)?128:0):0;
    case 'jump':return 64;
    case 'cpu':return cpu();
    case 'savant':{
     const window=KINativeBreaker.windowFor(actor,opponent,context);
     if(!window||KINativeBreaker.locked(context.sceneState,context.actorIndex,context.frameCounter))return 0;
     const pair=KINativeBreaker.PAIRS[window.strength];
     return context.held&pair?0:pair;
    }
    case 'parry':
     if(context.crossPlay||actor.definition.game!==2)return 0;
     // Stand ready to guard; Combat upgrades eligible KI2 blocks to parries for this drill.
     return (actor.read(0x5C)||(opponent.read(0x2C)&4))?back|((opponent.read(0x2C)&1)&&!opponent.read(0x98,4)?128:0):0;
    case 'attack':return this.attack(actor,opponent,context,delta);
    case 'recording':case 'combo':case 'freeze':case 'breaker':{
     const practice=this.mode==='freeze',combo=this.mode==='combo'||practice;
     if(practice){
      if(this.definition.game!==2||this.definition.type!==5)return 0;
      const frame=context.frameCounter||0;
      if(this.practicePhase===0&&actor.read(-0x180)===47){this.practicePhase=1;this.practiceUntil=frame+160;this.queue=[];}
      if(this.practicePhase===1){if(frame<this.practiceUntil)return 0;this.practicePhase=2;}
      if(this.practicePhase===2&&actor.read(-0x180)===56&&actor.read(0xBB)>=2){this.practicePhase=3;this.queue=[];}
      if(this.practicePhase===3){if((actor.read(0x2C)&6)||(opponent.read(0x2C)&16))return 0;this.practicePhase=2;this.wait=30;}
     }
     if(this.wait){this.wait--;return 0;}
     if((this.mode==='recording'||this.mode==='combo')&&this.record.length){
      if(this.cursor>=this.record.length){this.cursor=0;this.wait=30;return 0;}return this.record[this.cursor++];
     }
     if(this.mode==='recording')return 0;
     if(combo&&!hasPreset(this.definition))return 0;
     if(this.queue.length)return this.queue.shift();
     // Large bodies can keep their centers more than 60 pixels apart even
     // while touching. Do not walk forever against the corner in that case.
     const approach=Math.max(60,KINativeBodies.width(actor)+KINativeBodies.width(opponent)+4)*256;
     // Glacius's ranged linker remains reachable after knockback. Walking
     // at that point consumes his ender window. Other source routes still
     // need their approach/charge inputs between close-range contacts.
     const rangedLink=this.definition.game===2&&this.definition.type===5&&(opponent.read(0x2C)&16)&&actor.read(0x8D)>0;
     if(combo&&!rangedLink&&Math.abs(delta)>approach)return delta>=0?512:256;
     const plan=this.plan(actor,opponent,practice&&this.practicePhase===0?{...context,practiceExclude:[54,55,56]}:context,this.mode==='breaker');
     if(!plan)return 0;
     this.attempts++;this.expected=plan.move;this.queue=plan.pads;return this.queue.shift();
    }
   }
   return 0;
  }
 }
 globalThis.KINativeTraining=Object.freeze({Opponent,compile,hasPreset,DEFAULT_DRILL,MODES:Object.freeze(MODES)});
})();
