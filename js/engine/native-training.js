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
 const simpleOpeners={1:{1:50,2:40,4:76,6:75,7:47,8:30,9:47,10:23,11:10},2:{2:40,3:65,7:48,9:46,10:50}};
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
  if(motion.steps.at(-1)?.op>=0xE0){
   const bossDown=definition.type===11&&motion.move===(definition.game===1?42:130)&&motion.steps.at(-1)?.max===5;
   pads.push((pads[pads.length-1]&(bossDown?0x3C0:0x300))|entry.mask);
  }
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
   const choices=context.choosePlan?new Map():null;
   for(const entry of entries){
    if(bridge&&!(entry.mask&bridge.mask))continue;
    if(entry.release)continue;
    for(const motion of entry.motions){
     if(context.motionFilter&&!context.motionFilter(entry,motion))continue;
     if(context.crossPlay&&globalThis.KINativeGrabs?.isThrowMove(actor,motion.move))continue;
     if(context.practiceExclude?.includes(motion.move))continue;
     if(motion.unavailable||motion.steps.some(s=>s.op===0xE9||s.op===0xEF||s.op===0xF0||s.op===0xF2))continue;
     const isBreaker=motion.steps.some(s=>s.op===0xE8),isCombo=motion.steps.some(s=>[0xE2,0xE3,0xE6,0xEE].includes(s.op));
     if(isBreaker!==breaker||(!breaker&&isCombo!==combo&&!(combo&&(context.want==='manual'||context.allowSpecialLinker&&allowed&&cancel<128))))continue;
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
     const pads=(context.compile||compile)(actor.definition,entry,motion,(actor.read(0x24)<<24)>>24);
     if(!pads)continue;
     const plan={pads,move:gates.moveOverride===undefined?motion.move:gates.moveOverride};
     if(context.acceptPlan&&!context.acceptPlan(plan))continue;
     if(!choices&&!context.planScore)return plan;
     const score=context.planScore?.(entry,motion,pads)??0;
     if(choices){
      const previous=choices.get(plan.move);
      if(!previous||score>previous.score)choices.set(plan.move,{plan,score});
     }else if(!best||score>best.score)best={plan,score};
    }
   }
   return choices?context.choosePlan([...choices.values()]):best?.plan||null;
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
 // Easy Reach 2 chord moves, by source move id (matched against the SNES-port move lists): teleports, and reflects /
 // absorbs. Projectiles come from the projectile table above. The first listed id that can start now is used; for a
 // projectile the one nearest the chosen strength.
 const EASY_REACH_MOVES={
  teleport:{'1:3':[45,46,49,42,43,44],'1:5':[57,55,54],'1:6':[44,46,47,48,49,50],'1:7':[42],'2:3':[42,71,45],'2:5':[39],'2:6':[44,46,47,48,49,50]},
  reflect:{'1:3':[54],'1:6':[38,55,56],'2:3':[54],'2:6':[7]},
 };
 function easyReachMove(definition,inputs,kind,{actor,opponent,context={},strength=2,usable}={}){
  const ids=(kind==='projectile'?projectiles:EASY_REACH_MOVES[kind]||{})[definition.game+':'+definition.type];
  if(!ids?.length)return null;
  const strengthOf=mask=>mask&36?2:mask&18?1:0;let best=null;
  for(const stance of [0,2])for(const entry of inputs.list(stance)){
   if(entry.release)continue;
   for(const motion of entry.motions){
    const rank=ids.indexOf(motion.move);
    if(rank<0||motion.unavailable||!motion.steps.some(s=>s.op>0&&s.op<0x40)||motion.steps.some(s=>[0xE2,0xE3,0xE6,0xE8,0xE9].includes(s.op)))continue;
    if(usable&&!usable(entry,motion))continue;
    if(actor){
     const clone=new KINative.Actor(actor.definition),other=new KINative.Actor(opponent.definition);
     new Uint8Array(clone.fields.buffer).set(new Uint8Array(actor.fields.buffer));new Uint8Array(other.fields.buffer).set(new Uint8Array(opponent.fields.buffer));
     if(!motion.steps.every(s=>s.op<0xE0||s.op===0xE1||KINativeInputConditions.test(clone,other,s,{...context,alternateMove:0})))continue;
    }
    const score=(kind==='projectile'?Math.abs(strengthOf(entry.mask)-strength)*64:0)+rank*2+(stance?1:0);
    if(!best||score<best.score)best={entry,motion,score};
   }
  }
  return best&&{entry:best.entry,motion:best.motion};
 }
 // Easy Reach 2 combo parts: X an auto-double (E3), B an ender (a special whose E2 step needs a fresh combo state, second
 // value 0: Jago's Endokuken, Tiger Fury and Wind Kick in both games), Y a linker (any other special the move's cancel
 // list takes: KI1's E2 linkers such as Laser Sword, and KI2's, which carry no E2 step)
 function easyReachPart(motion,part){
  const double=motion.steps.some(s=>s.op===0xE3);
  if(part==='double')return double;
  if(part==='manual')return motion.move>0&&motion.steps.every(step=>step.op===0xE0);
  if(double||!motion.steps.some(s=>s.op>0&&s.op<0x40))return false;
  const ender=motion.steps.some(s=>s.op===0xE2&&s.max===0);
  return part==='ender'?ender:!ender;
 }
 const attackOrder=[1,8,2,16,4,32];
 const tapSources=new WeakMap();
 function tapOpener(inputs,air,actor,opponent){
  if(!tapSources.has(inputs)){
   const moves=new Set();
   for(const stance of [0,2])for(const entry of inputs.list(stance))for(const motion of entry.motions)
    if(!entry.release&&!entry.hold&&!motion.unavailable)for(const step of motion.steps)if(step.op===0xE3){
     if(step.min)moves.add(step.min);if(step.max)moves.add(step.max);
    }
   tapSources.set(inputs,moves);
  }
  const moves=tapSources.get(inputs),entries=inputs.list(air?3:0);
  for(const mask of attackOrder){
   const motion=entries.filter(e=>e.mask===mask&&!e.release&&!e.hold).flatMap(e=>e.motions).find(m=>!m.unavailable&&
    m.steps.every(step=>step.op===0xE0&&KINativeInputConditions.test(actor,opponent,step)));
   if(motion&&moves.has(motion.move))return mask;
  }
  return air?1:0;
 }
 function startTaps(state,now,queue){
  const requests=state.restart?state.requests.slice(1):[];
  Object.assign(state,{queue,combo:1,contact:false,hits:0,deadline:now+130,tap:true,tapMode:true,requests,want:null,restart:false,idle:0});
 }
 function requestTap(state,pressed,now){
  const B=KIInput.BTN,kind=pressed&B.SimpleTapCombo?'advance':pressed&B.SimplePunchSpecial?'linker':'ender';
  const requests=state.requests||=[];
  if(kind!=='advance'){
   // A deliberate linker/ender choice replaces an older one the fighter
   // could not take. Keep the independently buffered X taps.
   for(let i=requests.length-1;i>=0;i--)if(requests[i]!=='advance')requests.splice(i,1);
  }
  if(requests.length<6)requests.push(kind);
  state.deadline=now+130;
 }
 function tapFollowup(state,now,hits,makePlan){
  const requests=state.requests;
  if(!requests?.length)return;
  const first=requests[0];
  const choices=first!=='advance'&&requests[1]==='advance'?[first,'advance']:[first];
  for(const [index,request] of choices.entries()){
   const parts=request==='advance'?(state.combo===2?['ender','linker','double','manual']:['double','linker','ender']):
    request==='linker'?(state.combo===2?['linker','manual','double']:['linker','double','manual']):['ender'];
   for(const part of parts){
    const plan=makePlan(part,request);
    if(!plan)continue;
    if(request==='linker')state.lastMediumMove=plan.move;
    requests.splice(0,index+1);
    state.hits=hits;state.deadline=now+130;state.want=null;
    state.combo=part==='ender'||part==='manual'?0:part==='double'?2:3;
    return plan;
   }
  }
 }
 // A deliberate Y uses Medium punch/kick follow-ups, while B favours Fierce
 // punch/kick enders. X's automatic route retains the original scoring.
 function tapPlanOptions(part,request,state,usable,acceptPlan,random=Math.random){
  const medium=request==='linker',heavy=request==='ender';
  const chosenStrength=(entry,mask)=>!!(entry.mask&mask)&&!(entry.mask&~mask);
  return {
   want:part,allowSpecialLinker:medium&&part==='linker',
   motionFilter:(entry,motion)=>!entry.hold&&usable(entry,motion)&&easyReachPart(motion,part)&&
    (!medium||chosenStrength(entry,18)),
   planScore:(entry,motion)=>motion.steps.filter(step=>step.op>0&&step.op<0x40).length+
    (heavy&&chosenStrength(entry,36)?256:0),
   acceptPlan:request==='advance'?undefined:acceptPlan,
   choosePlan:medium?plans=>{
    if(!plans.length)return null;
    const different=plans.filter(({plan})=>plan.move!==state.lastMediumMove);
    const pool=different.length?different:plans;
    return pool.length===1?pool[0].plan:pool[Math.floor(random()*pool.length)].plan;
   }:undefined,
  };
 }
 globalThis.KINativeTraining=Object.freeze({Opponent,compile,hasPreset,easyReachMove,easyReachPart,tapOpener,startTaps,requestTap,tapFollowup,tapPlanOptions,DEFAULT_DRILL,simpleOpeners,MODES:Object.freeze(MODES)});
})();
