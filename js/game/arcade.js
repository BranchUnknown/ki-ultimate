// Original arcade shell, selection, ladder, HUD, rendering and rules. No transplant.
(function(){
'use strict';
const B=KIInput.BTN,MAP=[['R',1],['Y',2],['X',4],['L',8],['B',16],['A',32],['Up',64],['Down',128],['Left',256],['Right',512],['Select',1024]];
const SPECIALS=B.SimplePunchSpecial|B.SimpleKickSpecial|KIInput.PUNCH_CHORDS|KIInput.KICK_CHORDS;
const COMBOS=B.SimpleTapCombo|B.SimpleCombo;
const isDirection=step=>step.op>0&&step.op<0x40;
const isCharge=step=>step.op>=0x0B&&step.op<=0x12&&step.min>=10;
const costsResource=step=>(step.op===0xE5||step.op===0xF6)?step.min>0:step.op===0xED&&step.max>0;
const strengthOf=mask=>mask&36?2:mask&18?1:0;
// The board only takes joystick input, so a charge move costs its whole hold (30 frames back, or 90 forward) before
// it starts, where Ultimate starts the move on the press. A charge only needs the stick to contain back (or forward),
// so the hold is sent as down-back (down-forward): the fighter crouches, guarding low, instead of walking. Holds over
// a second are left out; neutral specials prefer quick motions.
const QUICK=20,LONGEST=60,motionFrames=new WeakMap();
const crouchCharge=step=>step.op>=0x0B&&step.op<=0x12&&step.min>=10&&(step.op===0x0D||step.op===0x11)?{...step,op:step.op===0x0D?4:6}:step;
const compile=(definition,entry,motion,facing)=>KINativeTraining.compile(definition,entry,{...motion,steps:motion.steps.map(crouchCharge)},facing);
const framesOf=(definition,entry,motion)=>{
 let frames=motionFrames.get(motion);
 if(frames===undefined)motionFrames.set(motion,frames=compile(definition,entry,motion,1)?.length??Infinity);
 return frames;
};

class ClassicCombatAssist {
 constructor(){this.sides=[{},{}];this.strength=[2,2];}
 static special(inputs,definition,facing,word,pressed,strength,second=false){
  const attack=pressed&(B.SimplePunchSpecial|KIInput.PUNCH_CHORDS)?7:56;
  const forward=facing>0?B.Right:B.Left,back=facing>0?B.Left:B.Right;
  const slot=word&forward?1:word&back?2:0;
  const chord=pressed&(KIInput.PUNCH_CHORDS|KIInput.KICK_CHORDS);
  const ordered=ClassicCombatAssist.groups(inputs,definition,attack);
  const extra=KIInput.extraSlot(pressed,second)+2*slot;
  const choices=ordered[chord?extra:slot]||ordered[Math.min(slot,ordered.length-1)];
  if(!choices)return [(attack===7?1:8)<<strength,0];
  if(chord&&!ordered[extra])strength=0;
  return ClassicCombatAssist.pick(definition,choices,strength,facing);
 }
 static pick(definition,choices,strength,facing){
  const best=choices.reduce((a,b)=>Math.abs(strengthOf(a.entry.mask)-strength)<=Math.abs(strengthOf(b.entry.mask)-strength)?a:b);
  return compile(definition,best.entry,best.motion,facing);
 }
 // a fighter's punch (attack 7) or kick (56) specials, one group per motion: quick specials first, then charge
 // specials, then single-direction command moves
 static groups(inputs,definition,attack,resource=false){
  const groups=new Map();
  for(const entry of inputs.list(0)){
   if(entry.release||entry.hold||!(entry.mask&attack))continue;
   for(const motion of entry.motions){
    if(motion.unavailable||!motion.steps.some(isDirection)||framesOf(definition,entry,motion)>LONGEST)continue;
    if(resource?!motion.steps.some(costsResource)||motion.steps.some(s=>s.op>=0x40&&s.op!==0xE1&&!costsResource(s)):motion.steps.some(s=>s.op>=0x40&&s.op!==0xE1))continue;
    const key=motion.steps.map(s=>s.op===0xE1?s.max:s.op).join(',');
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push({entry,motion});
   }
  }
  const rank=({entry,motion})=>motion.steps.filter(isDirection).length>1?(framesOf(definition,entry,motion)<=QUICK?0:1):2;
  return [...groups.values()].sort((a,b)=>rank(a[0])-rank(b[0]));
 }
 // Easy Reach 2 with RT held. One face button: Y Humiliation, X / A / B No Mercy 1 / 2 / 3 while that finisher is
 // allowed; otherwise an extra special, taken from the end of the fighter's list (the moves the other buttons reach
 // least: X and Y punches, B and A kicks). Two face buttons: a powered move (KI2's meter moves); null when the fighter
 // has none, so the pair does its usual move.
 layerMove(m,p,q,other,state,definition,facing,pressed,strength,game,finisherOnly=false){
  const actor=ClassicCombatAssist.actor(m,definition,p),opponent=ClassicCombatAssist.actor(m,other,q),inputs=state.planner.inputs;
  const chord=pressed&(KIInput.PUNCH_CHORDS|KIInput.KICK_CHORDS);
  const ready=motion=>motion.steps.every(step=>step.op<0xE0||step.op===0xE0||step.op===0xE1||KINativeInputConditions.test(actor,opponent,step,{}));
  if(chord){
   // the pair's own attack (punch or kick) first, else the fighter's other powered moves
   const powered=attack=>ClassicCombatAssist.groups(inputs,definition,attack,true).map(group=>group.filter(({motion})=>ready(motion))).filter(group=>group.length);
   const own=chord&KIInput.PUNCH_CHORDS?7:56,first=powered(own),groups=first.length?first:powered(63^own);
   if(!groups.length)return null;
   return ClassicCombatAssist.pick(definition,groups[(KIInput.extraSlot(chord,true)-3)%groups.length],strength,facing);
  }
  const kind=KIInput.layerFinisher(pressed);
  const list=KIEasyFinishers.shortcuts(definition);
  const finisher=kind==='humil'?(game===1?list.humil:null):list.fin[+kind.slice(3)-1]||list.fin[0];
  if(finisher&&ready(finisher.motion))return compile(definition,finisher.entry,finisher.motion,facing);
  if(finisherOnly)return null;
  const ordered=ClassicCombatAssist.groups(inputs,definition,pressed&(B.SimpleTapCombo|B.SimplePunchSpecial)?7:56);
  const group=ordered[ordered.length-1-(pressed&(B.SimplePunchSpecial|B.SimpleBlock)?1:0)]||ordered.at(-1);
  return group?ClassicCombatAssist.pick(definition,group,strength,facing):null;
 }
 step(screen,side,pad,input){
  const m=screen.board.m,[p,q]=[screen.g.P[side],screen.g.P[side^1]];
  if(!screen.assistSide(side)||!m.rd16(p+0x54)){this.sides[side]={};return input;}
  const type=m.rd8(p),definition=KIEasyFinishers.definition(screen.game,type,screen.game===1);
  const other=KIEasyFinishers.definition(screen.game,m.rd8(q),screen.game===1);
  if(!definition||!other)return input;
  let state=this.sides[side];
  if(state.definition!==definition)state=this.sides[side]={definition,planner:new KINativeTraining.Opponent(definition),down:pad,queue:[]};
  const buttons=SPECIALS|COMBOS|B.SimpleStrength|B.BufferedUltra|B.SimpleBlock|B.EasyBreaker|B.Layer|B.CustomMove;
  const pressed=pad&buttons&~state.down,second=!!screen.app.input.easyReach2;
  state.down=pad;
  if(pressed&B.SimpleStrength)this.strength[side]=(this.strength[side]+1)%3;
  const facing=(m.rd8(p+0x24)<<24)>>24,flags=m.rd8(p+0x2C),hits=m.rd8(p+0x8D);
  const contact=hits>0&&!!(m.rd8(q+0x2C)&16),now=screen.t;
  // All four face buttons (both schemes): held through a dizzy they mash it off (each new button press shortens it,
  // as on the board); while being hit they send a combo breaker the first moment one would be taken.
  if(pad&B.EasyBreaker&&m.rd8(p+0x91)&&!(flags&16)){state.queue=[];state.combo=0;state.breaking=false;return (input&1024)|(now&1?63:0);}
  if(state.breaking){
   if(state.queue.length&&flags&16)return state.queue.shift()|(input&1024);
   state.breaking=false;state.queue=[];
  }
  if(pad&B.EasyBreaker&&flags&16){
   const plan=this.plan(m,p,q,other,state,{},true);
   if(plan){state.queue=plan.pads.slice();state.breaking=true;state.combo=0;state.ultraUntil=0;return state.queue.shift()|(input&1024);}
  }
  if(state.facing!==facing||flags&16||input&63||state.combo&&(now>=state.deadline||state.contact&&!contact)){
   state.restart=second&&state.combo&&now<state.deadline&&state.requests?.[0]==='advance'&&!(flags&16||input&63);
   state.queue=[];state.combo=0;state.ultraUntil=0;state.ultraSending=false;state.want=null;
  }
  if(state.restart&&now>=state.deadline)state.restart=false;
  state.facing=facing;
  if(pressed&B.CustomMove&&!(flags&16)){
   const move=screen.app.input.takeEasyReachMove?.(side);
   if(move&&KIEasyReachMappings.enabled(screen.app.input,side)){
    const actor=ClassicCombatAssist.actor(m,definition,p),opponent=ClassicCombatAssist.actor(m,other,q);
    const words=KIEasyReachMappings.words(actor,opponent,move,this.strength[side],{frameCounter:now});
    if(words){
     const immediate=screen.assistCabinetInput?.set(side,words.slice(0,-1));
     state.queue=immediate?[]:words;state.combo=0;state.restart=false;
     if(immediate)return input;
    }
    return state.queue.length?state.queue.shift()|(input&1024):input;
   }
  }
  // RB early in a combo is kept for 1.5 seconds and sent at the first moment the board would take the Ultra (its
  // gates and the cancel window, checked against this frame's fighters); a second RB while it is sent is ignored
  if(pressed&B.BufferedUltra&&!(second&&screen.game===1&&pad&(KIInput.LAYER_FACES|KIInput.PUNCH_CHORDS|KIInput.KICK_CHORDS))&&!state.ultraSending&&(contact||state.combo))state.ultraUntil=now+90;
  if(state.ultraUntil&&now>=state.ultraUntil)state.ultraUntil=0;
  if(state.ultraUntil&&contact&&m.rd8(q+0x8F)&&m.rd16(q+0x54)<=(screen.game===1?0x2000:0x1800)){
   const ultra=state.ultra??=KIEasyFinishers.shortcuts(definition).ultra||null;
   const words=ultra&&this.ultraReady(m,p,q,other,state,ultra)&&compile(definition,ultra.entry,ultra.motion,facing);
   if(words){state.queue=words;state.combo=0;state.ultraUntil=0;state.ultraSending=true;}
  }
  if(flags&16||input&63){state.restart=false;return input;}
  if(pressed&(SPECIALS|B.SimpleBlock))state.restart=false;
  const chord=pressed&(KIInput.PUNCH_CHORDS|KIInput.KICK_CHORDS);
  const ki1=second&&screen.game===1;
  const layer=second&&pad&B.Layer&&pressed&(KIInput.LAYER_FACES|KIInput.PUNCH_CHORDS|KIInput.KICK_CHORDS)&&!(flags&6)&&(!ki1||!chord)&&
   this.layerMove(m,p,q,other,state,definition,facing,pressed,this.strength[side],screen.game,ki1);
  let shortcut;
  if(ki1&&!layer&&(pressed||state.ki1Motion)){
   const actor=ClassicCombatAssist.actor(m,definition,p),opponent=ClassicCombatAssist.actor(m,other,q);
   shortcut=KIEasyReachKI1.select(actor,opponent,state.planner.inputs,pad,pressed,this.strength[side],
    !!state.combo||contact,state,{frameCounter:now},{classic:true});
  }
  if(layer||shortcut){
   const words=layer||shortcut.words;
   if(words){
    const immediate=shortcut&&screen.assistCabinetInput?.set(side,words.slice(0,-1));
    state.queue=immediate?[]:words;state.ultraUntil=0;state.want=null;
    if(!shortcut?.keepCombo)state.combo=0;
    if(immediate)return input;
   }
  // Easy Reach 2, during a combo: X sends an auto-double, Y a linker and B an ender at the next moment the board takes it
  }else if(second&&state.combo&&!chord&&pressed&(B.SimpleTapCombo|B.SimplePunchSpecial|B.SimpleKickSpecial)){
   KINativeTraining.requestTap(state,pressed,now);
  }else if(pressed&SPECIALS&&!(flags&6)){
   const kind=second&&KIInput.easyMove(chord);
   const named=kind&&KINativeTraining.easyReachMove(definition,state.planner.inputs,kind,{actor:ClassicCombatAssist.actor(m,definition,p),opponent:ClassicCombatAssist.actor(m,other,q),
    strength:this.strength[side],usable:(entry,motion)=>framesOf(definition,entry,motion)<=LONGEST});
   state.queue=(named&&compile(definition,named.entry,named.motion,facing))||ClassicCombatAssist.special(state.planner.inputs,definition,facing,pad,pressed,this.strength[side],second)||[];
   state.combo=0;state.ultraUntil=0;state.want=null;
  }else if(!second&&state.combo&&pressed&B.SimpleTapCombo){
   state.taps=Math.min(2,state.taps+1);
  }else if((pressed&COMBOS||state.restart)&&!state.combo&&!(flags&4)&&!contact){
   const air=!!m.rd32(p+0x98)||(m.rd32(p+0x10)|0)>=0x181;
   if(second&&(pressed&B.SimpleTapCombo||state.restart)){
    const normal=KINativeTraining.tapOpener(state.planner.inputs,air,ClassicCombatAssist.actor(m,definition,p),ClassicCombatAssist.actor(m,other,q));
    if(normal){
     KINativeTraining.startTaps(state,now,[]);
     return normal|(input&1024);
    }
   }
   if(flags&6)return input;
   // X starts with a quick opener the board follows with an auto-double (a move its auto-doubles name as the previous
   // move), never a charge when there is one: a charge needs the stick held down-back first, which crouches the fighter
   // as if guarding low. The fighter's usual opener is kept when quick. T.J. Combo and KI1 Sabrewulf open only with
   // charges on the ground, so they use their shortest one.
   const preferred=KINativeTraining.simpleOpeners[screen.game]?.[type];
   const doubles=state.doubles??=ClassicCombatAssist.doubleSources(state.planner.inputs);
   const opener=any=>this.plan(m,p,q,other,state,{
    trainingDrill:preferred<28?'command':undefined,
    planScore:(_,motion)=>(motion.move===preferred?2:0)+(doubles.has(motion.move)?1:0),
    motionFilter:(entry,motion)=>!entry.hold&&!motion.steps.some(costsResource)&&!motion.steps.some(isCharge)&&framesOf(definition,entry,motion)<=LONGEST&&(any||doubles.has(motion.move)),
   });
   const charged=()=>this.plan(m,p,q,other,state,{planScore:(entry,motion)=>-framesOf(definition,entry,motion),
    motionFilter:(entry,motion)=>!entry.hold&&!motion.steps.some(costsResource)&&framesOf(definition,entry,motion)<=LONGEST&&doubles.has(motion.move)});
   const plan=opener(false)||charged()||opener(true);
   if(second){
    const words=plan?.pads||[1,0];
    const immediate=screen.assistCabinetInput?.set(side,words.slice(0,-1));
    KINativeTraining.startTaps(state,now,immediate?[]:words);
    if(immediate)return input;
   }else{
    state.queue=plan?.pads||[1,0];
    state.combo=plan?1:0;state.tap=!!(pressed&B.SimpleTapCombo);state.want=null;
    state.contact=false;state.hits=0;state.taps=0;state.deadline=now+100;
   }
  }
  if(state.combo&&contact)state.contact=true;
  // an opener that missed: once it has been sent and the fighter is back on the ground with no special move running
  // for 8 frames, the combo is over, so X, Y and B start a new attack instead of waiting out the combo timer
  if(state.combo&&!state.contact&&!state.queue.length&&!(flags&6)){
   if((state.idle=(state.idle||0)+1)>=8){
    state.restart=second&&state.requests?.[0]==='advance';
    state.combo=0;state.want=null;state.idle=0;
   }
  }else state.idle=0;
  if(second&&state.combo&&state.requests?.length&&contact&&hits>state.hits&&!state.queue.length&&!m.rd8(p+0x46)&&!m.rd32(p+0x98)){
   const plan=KINativeTraining.tapFollowup(state,now,hits,(part,request)=>this.plan(m,p,q,other,state,
    KINativeTraining.tapPlanOptions(part,request,state,(entry,motion)=>
     !motion.steps.some(costsResource)&&framesOf(definition,entry,motion)<=LONGEST)));
   if(plan){
    if(screen.assistCabinetInput?.set(side,plan.pads.slice(0,-1)))return input;
    state.queue=plan.pads;
   }
  }
  if(!second&&state.combo&&contact&&hits>state.hits&&!state.queue.length&&(!state.tap||state.taps)&&!m.rd8(p+0x46)){
   const plan=this.plan(m,p,q,other,state,{motionFilter:(entry,motion)=>!entry.hold&&!motion.steps.some(costsResource)&&framesOf(definition,entry,motion)<=LONGEST&&
    (state.combo===1?motion.steps.some(s=>s.op===0xE3):motion.steps.some(isDirection)&&!motion.steps.some(s=>s.op===0xE3))});
   if(plan){
    state.queue=plan.pads;state.hits=hits;state.combo=state.combo===1?2:0;
    if(state.tap){state.taps--;state.deadline=now+100;}
   }
  }
  if(!state.queue.length)state.ultraSending=false;
  if(state.queue.length)return state.queue.shift()|(input&1024);
  // Easy Reach 2's A: guard whenever an attack is coming (low when the attacker is crouching on the ground), as the
  // training dummy's Always Block does; with nothing coming the stick still moves the fighter.
  if(second&&pad&B.SimpleBlock&&!(pad&B.Layer)&&(m.rd8(p+0x5C)||m.rd8(q+0x2C)&4)){
   const back=facing>0?256:512,low=m.rd8(q+0x2C)&1&&!m.rd32(q+0x98);
   return (input&1024)|back|(low?128:0);
  }
  return input;
 }
 // the moves a fighter's auto-doubles (button-only follow-ups) can follow: their "previous move" condition
 static doubleSources(inputs){
  const moves=new Set();
  for(const stance of [0,2,3])for(const entry of inputs.list(stance))for(const motion of entry.motions||[entry.motion].filter(Boolean))
   if(!motion.steps.some(isDirection))for(const step of motion.steps)if(step.op===0xE3){moves.add(step.min);moves.add(step.max);}
  return moves;
 }
 static actor(m,definition,base){
  const actor=new KINative.Actor(definition),offset=base-0x88000000;
  new Uint8Array(actor.fields.buffer).set(m.ram2.subarray(offset-0x200,offset+0x100));
  return actor;
 }
 plan(m,p,q,other,state,context,breaker=false){
  return state.planner.plan(ClassicCombatAssist.actor(m,state.definition,p),ClassicCombatAssist.actor(m,other,q),{...context,compile},breaker);
 }
 // The combo planner leaves finisher-gated moves out, so the Ultra is checked here: the current move's cancel list
 // must allow it (as in KINativeTraining's planner) and each of its conditions must hold.
 ultraReady(m,p,q,other,state,ultra){
  const actor=ClassicCombatAssist.actor(m,state.definition,p),opponent=ClassicCombatAssist.actor(m,other,q),cancel=actor.read(0xA8);
  if(actor.read(0x2C)&16||!cancel&&!(actor.read(0x50,2)&63))return false;
  if(cancel){
   const image=state.definition.image,table=image.u32((state.definition.game===1?0x88033D44:0x8802FF28)+actor.read(0)*4),list=image.u32(table+(cancel&63)*4);
   let listed=false;for(let i=0;i<256;i++){const move=image.u8(list+i);if(!move)break;if(move===ultra.motion.move){listed=true;break;}}
   if(listed===(cancel>=128))return false;
  }
  return ultra.motion.steps.every(step=>step.op<0xE0||step.op===0xE1||KINativeInputConditions.test(actor,opponent,step,{}));
 }
}

class Arcade {
 constructor(app,game,options={}){
  this.settings=app.arcadeProfile.game(game);this.freeplay=!!(options.freeplay??this.settings.freeplayEnabled)&&this.settings.earned;this.cash=app.arcadeProfile.cashFor(!!app.metaProfile?.has('startingCash'));this.balance=KIArcadeProfile.credits(this.cash);this.unlocked=false;this.run=new KIArcadeProfile.Run();
  this.app=app;this.game=game;this.prev=0xFFFF;this.t=0;this.fb=new Uint8ClampedArray(320*240*4);this.serial=0;app.ui.innerHTML='';app.sfxStop();app.menuMusic=0;app.perf.el.hidden=true;
  this.loading=document.createElement('div');this.loading.className='arcade-loading';this.loading.textContent='Loading KI'+game+' Arcade…';app.ui.appendChild(this.loading);this.ready=this.load(true);
  this.notice=document.createElement('div');this.notice.className='arcade-notice';this.notice.hidden=true;app.ui.appendChild(this.notice);
  this.pauseFoot=KIMenu.footer(app.ui,[{key:'start',label:'Pause',act:()=>this.pause()}],'fight-foot');   // mouse players' Start
  this.startFoot=KIMenu.footer(app.ui,[{key:'select',label:'Start',act:()=>this.cabinetStart()}],'classic-start');
  this.creditsHud=app.ui.appendChild(Object.assign(document.createElement('div'),{className:'classic-cash'}));
  this.hiVisHud=app.ui.appendChild(Object.assign(document.createElement('div'),{className:'classic-hivis',hidden:true}));
  this.hiVisHud.innerHTML='<div class="classic-life"><i></i></div><strong></strong><div class="classic-life"><i></i></div>';
  this.giveUpHud=app.ui.appendChild(Object.assign(document.createElement('div'),{className:'classic-game-over',hidden:true}));
  this.giveUpHud.innerHTML='<strong>GAME OVER</strong><span></span>';
 }
 cabinetStart(){
  if(this.bootCredits!==null&&this.bootCredits!==undefined){
   this.ready=this.load(true,{credits:this.bootCredits});
  }else if(this.loaded&&!this.menu&&!this.paused)this.startPulse=true;
 }
 async load(start,{newRun=false,cold=false,credits}={}){
  this.dcs?.stopAll();
  this.pictureFrame=null;
  this.loading.textContent=cold?'Restarting KI'+this.game+' Arcade…':'Loading KI'+this.game+' Arcade…';
  this.loading.hidden=false;
  this.noCreditsAt=null;this.gameOverFrames=0;this.shakeUntil=0;this.startPulse=false;
  if(this.giveUpHud)this.giveUpHud.hidden=true;
  if(this.loaded&&this.records)this.records.capture(this.board,this.game);
  if(newRun){this.settings=this.app.arcadeProfile.game(this.game);this.cash=this.app.arcadeProfile.cashFor(!!this.app.metaProfile?.has('startingCash'));this.balance=KIArcadeProfile.credits(this.cash);this.unlocked=false;this.run=new KIArcadeProfile.Run();}
  else if(this.loaded&&this.board)this.balance=this.bootCredits??this.board.m.rd32(this.g.credits);
  if(credits!==undefined)this.balance=credits;
  this.bootCredits=cold?this.balance:null;
  if(cold){
   this.balance=0;
   this.unlocked=false;
   this.run=new KIArcadeProfile.Run();
   this.noticeUntil=0;
   if(this.notice)this.notice.hidden=true;
  }
  this.combatAssist=null;this.accessDifficulty=null;
  this.run.streak=0;this.run.resultActive=false;this.poweredDown=false;
  const serial=++this.serial;this.loaded=false;this.waitDisk=false;this.failed=null;this.menu?.close();this.menu=null;
  try{const result=await KIBoot.openArcade(this.game,{cold});if(this.disposed||serial!==this.serial)return;Object.assign(this,result);this.dcs=await this.app.sfxReady(this.game);if(this.disposed||serial!==this.serial)return;this.placeSounds();
   if(this.coldStart)this.installBootCredits();
   else{this.configureCabinet(this.bootCredits??this.balance);this.bootCredits=null;}
   if(this.game===1){
    const source=await KIBoot.prepare(1);
    if(this.disposed||serial!==this.serial)return;
    KIEyedolFinishers.install(this.board.m,KIEyedolFinishers.build(source.image));
   }
   this.vsInputs=this.game===1?new KIArcadeVSInputs(this.board):null;
   this.assistCabinetInput=new KIEasyReachKI1.CabinetInput(this.board);
   this.shapes?.dispose();this.shapes=globalThis.KIClassicShapes?new KIClassicShapes(this):null;   // Fighter Shapes / Plain Stage (classic-shapes.js)
   // Unlock only when the original program actually enters its ending, not
   // merely on a synthetic boss KO or an attract-mode winner pose.
   {const m=this.board.m,pc=this.game===1?0x8802BC50:0x880294B8,index=(pc-m.base)>>>2,original=m.T[index];m.T[index]=()=>{
    const side=this.game===1?(m.rd16(0x8808F326)===1?0:1):(m.rd32(0x887F56C4)===1?0:1),active=this.game===1?[0x8808F326,0x8808F38E]:[0x887FF148,0x887FF278],selected=this.game===1?[0x8808F314,0x8808F37C]:[0x887FF15B,0x887FF28B];
    if(m.rd8(active[side])===1){const type=m.rd8(selected[side])+1;if(type>=1&&type<=11){const key=this.game===1?'red':'black',had=this.app.metaProfile?.labKey(key);this.app.metaProfile?.completeLadder(this.game,{difficulty:this.settings.difficulty,freeplay:this.freeplay,continues:this.run.continues,slot:type});if(this.game===2){const p=m.rl[4]>>>0;this.app.metaProfile?.rememberEnding(2,type,m.ram2.slice(p-0x88000000,p-0x88000000+0x130),m.ram2.slice(0x7F5700,0x7F5900));}else this.app.metaProfile?.unlock('ending:'+this.game+':'+type);
     // Ultratech Labs keycard newly earned (Fulgore clear): congratulations panel + sound over the ending (keycard-award.js)
     if(had===false&&this.app.metaProfile.labKey(key))globalThis.KIKeycardAward?.float(this.app,key);}}
    return original();};}
   // KI1 victory FMV (88027AF0): shown only when 88086230 is nonzero, for the active human winner (88086204 = 1 / 2,
   // active 8808F326 / 8808F38E, select slot 8808F314 / 8808F37C); level min(88086230, 2): 2 Supreme, 1 Awesome.
   if(this.game===1){const m=this.board.m,index=(0x88027AF0-m.base)>>>2,original=m.T[index];if(typeof original==='function')m.T[index]=()=>{
    const level=m.rd8(0x88086230),side=m.rd32(0x88086204);
    if(level&&(side===1||side===2)&&m.rd16(side===1?0x8808F326:0x8808F38E)===1){const slot=m.rd16(side===1?0x8808F314:0x8808F37C)+1;if(slot>=1&&slot<=11)this.app.metaProfile?.recordVictory(1,KIMetaProfile.SLOT_TYPES[1][slot-1],Math.min(level,2));}
    return original();};}
   if(this.game===1)this.installWinnerAudioTransitions();
   globalThis.KIArcadeHints?.install(this);   // KI1: the cut lose-screen hints, restored (js/ui/arcade-hints.js)
   this.dcs?.stopAll();this.t=0;this.prev=0xFFFF;this.autoStart=!!start&&(this.freeplay||this.balance>0);this.startCredits=this.balance;this.paused=false;this.loaded=true;this.loading.hidden=true;
  }catch(error){if(this.disposed||serial!==this.serial)return;this.failed=String(error.message||error);this.loading.hidden=false;this.loading.textContent=this.failed;}
 }
 configureCabinet(credits){
  KIArcadeProfile.configure(this.board.m,this.game,{...this.settings,credits:this.freeplay?0:credits,freeplay:this.freeplay});
  KIArcadeProfile.seed(this.board.m,this.game);
 }
 installBootCredits(){
  const m=this.board.m;
  m.dip=(m.dip&~3)|(this.settings.blood?3:0);
  const address=this.game===1?0x88023420:0x8802C7D0;
  const index=(address-m.base)>>>2,original=m.T[index];
  if(typeof original!=='function')throw new Error('Cabinet title screen entry not found');
  m.T[index]=()=>{
   m.T[index]=original;
   this.configureCabinet(this.bootCredits);
   this.bootCredits=null;
   return original();
  };
 }
 installWinnerAudioTransitions(){
  const board=this.board,m=board.m;
  // KI1 starts $000E in MatchEndReset. Keep it alive on the score/initials
  // screens, then stop it at the entry to the next front-end screen or fight.
  for(const address of [
   0x8802C2E0, // next opponent / ladder
   0x8802419C, // versus portraits
   0x88022C48, // character select
   0x88023420, // attract sequence
   0x88000398, // fight setup
  ]){
   const index=(address-m.base)>>>2,original=m.T[index];
   if(typeof original!=='function')continue;
   m.T[index]=()=>{
    this.dcs?.bytes(board.sound);
    board.sound.length=0;
    this.dcs?.stopCue(3,0x000E);
    return original();
   };
  }
 }
 get assistActive(){
  return this.loaded&&!this.paused&&!this.menu&&!this.poweredDown&&!this.disposed&&!!this.shapes?.fighting();
 }
 assistSide(side){return this.assistActive&&!!(KIAccess.simpleCombat&(1<<side))&&!this.board.m.rd8(this.g.cpu[side]);}
 // Game Speed, plus Easy Reach's slower timing: 75% while a tap combo can continue, 50% once an Ultra would land
 // (the opponent on the last bar under the finisher threshold). Not during a running finisher or Ultra.
 get accessSpeed(){
  const m=this.board?.m;
  if(!this.assistActive||this.waitDisk||!this.g.cpu.some(address=>m.rd8(address)===0))return 1;
  let speed=KIAccess.gameSpeed;
  const [finisher,ultra]=this.game===1?[0x88089F10,0x88089F12]:[0x887F9828,0x887F982A];
  if(!this.combatAssist||m.rd16(finisher)||m.rd16(ultra))return speed;
  for(let side=0;side<2;side++){
   const p=this.g.P[side],q=this.g.P[side^1];
   if(!this.assistSide(side)||!this.app.input.padFor(side).SimpleTapCombo?.length||!m.rd8(p+0x8D)||!(m.rd8(q+0x2C)&16))continue;
   const ultraWindow=this.app.easyFinishers()&&m.rd8(q+0x8F)&&m.rd16(q+0x54)<=(this.game===1?0x2000:0x1800);
   const state=this.combatAssist?.sides[side];
   if(ultraWindow)speed=Math.min(speed,.5);
   else if(state?.tap&&state.combo)speed=Math.min(speed,.75);
  }
  return speed;
 }
 updateStrengthHUD(){
  const bindings=[0,1].map(side=>this.app.input.padFor(side).SimpleStrength?.[0]);
  const sides=[0,1].filter(side=>bindings[side]!==undefined&&this.assistSide(side));
  if(!sides.length){if(this.strengthHUD)this.strengthHUD.hidden=true;return;}
  const panel=this.strengthHUD||=this.app.ui.appendChild(document.createElement('div'));
  panel.className='nt-practice nt-assist-strength classic-assist-strength';panel.setAttribute('role','status');panel.hidden=false;
  const values=sides.map(i=>this.combatAssist?.strength[i]??2);
  const key=[...bindings,...sides,...values].join(',');
  if(panel.dataset.strength===key)return;
  panel.dataset.strength=key;
  panel.replaceChildren(...sides.map((side,i)=>{
   const binding=bindings[side],label=binding===10?'L3':binding===11?'R3':KIInput.bindingName(binding);
   const row=document.createElement('span'),strength=values[i],glyph=['Q','M','F'][strength];
   row.setAttribute('aria-label',(sides.length>1?'Player '+(side+1)+' · ':'')+['Quick / Light','Medium','Fierce / Heavy'][strength]+' special strength · '+label+' cycles strength');
   row.innerHTML=KIMoveIcons.button('P',glyph)+KIMoveIcons.button('K',glyph);
   const badge=document.createElement('span');badge.className='nt-strength-click';badge.textContent=label;row.appendChild(badge);
   return row;
  }));
 }
 pause(side=this.paused?this.pauseSide:0){if(!this.loaded||this.poweredDown)return;if(this.menu){this.resume();return;}this.pauseSide=side;this.paused=true;this.menu=new KIMenu(this.app.ui,'Paused',[
  {label:'Resume',act:()=>this.resume()},
  {label:'Command List',act:()=>this.commands()},
  KIOptions.pauseOptions(this,(title,items,back,opts)=>{
   this.menu.close();this.menu=new KIMenu(this.app.ui,title,items,{onCancel:back,...opts});
  },()=>{this.menu.close();this.menu=null;this.pause();},{difficulty:(back,show)=>this.difficultyMenu(back,show)}),
  {label:'Restart',act:()=>{this.ready=this.load(false,{cold:true});}},
  {label:'Exit To Main Menu',act:()=>this.app.toMainMenu()}
 ],{onCancel:()=>this.resume(),pauseSide:this.pauseSide,subtitle:this.unlocked?this.unlockMessage:undefined});}
 difficultyMenu(back,show){show('CPU Difficulty · Restart Ladder',KIArcadeProfile.LEVELS.map((label,level)=>({label:label+(level===this.settings.difficulty?' · Current':''),disabled:!KIArcadeProfile.unlocked(this.game,this.app.arcadeProfile.game(this.game),level),act:()=>{
  if(level===this.settings.difficulty){back();return;}
  this.app.arcadeProfile.set(this.game,{difficulty:level});this.ready=this.load(true,{newRun:true});
 }})).concat({label:'Back',act:back}),back,'Uses the arcade difficulty setting. CPU strength still rises as you advance.'+' On Very Easy, the CPU reacts to the fight without checking which controls you are holding'+(this.game===1?' and uses the SNES damage rules.':'.')+' Changing difficulty restarts the entire ladder from character select with your cash back. Your current ladder progress is lost.');}
 easyReachFighter(side){
  if(!this.loaded||!this.assistSide(side))return null;
  return KIEasyFinishers.definition(this.game,this.board.m.rd8(this.g.P[side]),this.game===1);
 }
 commands(){this.menu.close();const chars=this.g.P.map(p=>KIRoster.cast.find(c=>c.game===this.game&&c.type===this.board.m.rd8(p))||KIRoster.cast.find(c=>c.game===this.game&&c.type===1));this.menu=new KICmdList(this.app.ui,chars,{pauseSide:this.pauseSide,shortcuts:{input:this.app.input,definition:side=>KIEasyFinishers.definition(this.game,chars[side].type,this.game===1)||this.shapes?.def(chars[side].type)},onCancel:()=>{this.menu.close();this.menu=null;this.pause();}});}
 resume(){if(this.poweredDown)return;this.menu?.close();this.menu=null;this.paused=false;this.prev=0xFFFF;}
 message(text){this.notice.textContent=text;this.notice.hidden=false;this.noticeUntil=this.t+240;}
 award(credits){const m=this.board.m;m.wr32(this.g.credits,Math.min(99,m.rd32(this.g.credits)+credits));this.balance=m.rd32(this.g.credits);}
 // Game over (story frame): losing a match with no credits left ends the run. The cabinet
 // whirs, spits your bill back out and powers down (screen goes dark), so there is no continue countdown to buy into.
 // Start Over reboots the cabinet for a fresh run from the beginning with the same cash; progress is lost.
 // The power-down scene (js/ui/power-down.js) plays first: the picture shuts off like a CRT, the view pulls back to the cabinet
 // and the coin return spits the cash out as bills; the menu then opens over that scene. The last picture stays drawn until
 // the scene is ready (poweredDown already blocks the pause menu).
 gameOver(){this.paused=true;this.poweredDown=true;this.dcs?.stopAll();this.menu?.close();const cash=this.cash;
  this.powerDown?.close();
  let picture=this.fb?new Uint8Array(this.fb):null;
  if(picture){
   const canvas=Object.assign(document.createElement('canvas'),{width:320,height:240}),ctx=canvas.getContext('2d');
   ctx.putImageData(new ImageData(new Uint8ClampedArray(picture),320,240),0,0);
   ctx.fillStyle='#000b';ctx.fillRect(0,0,320,240);
   ctx.fillStyle='#ffe693';ctx.font='bold 21px sans-serif';ctx.textAlign='center';ctx.fillText('GAME OVER',160,114);
   picture=new Uint8Array(ctx.getImageData(0,0,320,240).data);
  }
  const menu=()=>{if(!this.poweredDown||this.menu)return;
  this.menu=new KIMenu(this.app.ui,'GAME OVER',[
   {label:'Start Over · $'+cash,act:()=>{this.menu?.close();this.menu=null;this.powerDown?.close();this.powerDown=null;this.poweredDown=false;this.ready=this.load(true,{newRun:true});}},
   {label:'Exit To Main Menu',act:()=>{this.powerDown?.close();this.powerDown=null;this.app.toMainMenu();}}
  ],{subtitle:'Out of credits. The machine whirs at random, spits your $'+cash+' bill back out, and powers down. This run is lost. Start over from the beginning with the same $'+cash+'.'});};
  const hideCountdown=()=>{this.giveUpHud.hidden=true;};
  this.powerDown=globalThis.KIPowerDown?.play({app:this.app,game:this.game,cash,picture,onReady:hideCountdown,onDone:()=>{hideCountdown();menu();}})||null;
  if(!this.powerDown){hideCountdown();menu();}}
 observeResult(result){const reward=this.run.observe(result);if(!reward)return;
  // per-fighter wins / streaks for the workbook video unlocks (VS poses, bios): the human's fighter type at P +0
  if(result&&(result.win||result.loss)&&result.human!==undefined)this.app.metaProfile?.recordMatch(this.game,this.board.m.rd8(this.g.P[result.human]),{win:result.win,loss:result.loss});if(reward.completed&&this.app.arcadeProfile.earn(this.game,this.settings.difficulty)){this.unlocked=true;this.unlockMessage=this.settings.difficulty>=3?'Freeplay and Extra Hard unlocked!':this.settings.difficulty===2?'Hard difficulty unlocked!':'Arcade clear recorded.';this.message(this.unlockMessage);}if(reward.loss&&!this.freeplay&&!this.balance)this.noCreditsAt=this.t;}
 step(pads){
  if(this.disposed||this.failed)return;
  const w=pads[0]|pads[1],pressed=w&~this.prev;this.prev=w;
  if((pressed&B.Select)&&this.bootCredits!==null&&this.bootCredits!==undefined){this.cabinetStart();return;}
  if(!this.loaded)return;
  if(this.gameOverFrames){
   if(--this.gameOverFrames===0){this.giveUpHud.lastElementChild.textContent='';this.gameOver();}
   else this.giveUpHud.lastElementChild.textContent=Math.ceil(this.gameOverFrames/60);
   return;
  }
  if(this.menu){this.menu.step(pads);return;}if(pressed&B.Start){this.pause(pads[0]&B.Start?0:1);return;}if(this.paused)return;
  const physical=pads.map(word=>MAP.reduce((input,[key,bit])=>input|((word&B[key])?bit:0),0));this.vsInputs?.sample(physical);if(this.waitDisk)return;
  const m=this.board.m,p=this.g.P[0];if(this.autoStart&&(m.rd32(this.g.credits)<this.startCredits||(this.freeplay&&m.rd8(p)>=1&&m.rd8(p)<=11&&m.rd8(p+3)===0&&m.rd16(p+0x54)>0)))this.autoStart=false;
  this.t++;
  if(this.settings.difficulty===0&&this.assistActive&&this.g.cpu.some(address=>m.rd8(address)===0)){
   this.accessDifficulty||=KIDifficulty.apply(m,this.game,0);
   KIDifficulty.maintain(m,this.accessDifficulty);
  }
  if(this.game===2)KIDifficulty.ignoreHeldInputs(m,2,this.settings.difficulty===0);
  for(let i=0;i<2;i++){
   let input=physical[i];
   if(i===0&&this.startPulse)input|=1024;
   if(this.autoStart&&i===0&&this.t%90>=10&&this.t%90<16)input|=1024;
   if(this.assistActive&&KIAccess.simpleCombat)this.combatAssist||=new ClassicCombatAssist();
   const finisher=pads[i]&B.CustomMove?input:this.easyInput(i,input,!!(this.assistSide(i)&&this.app.input.padFor(i).SimpleTapCombo?.length));
   const assisted=this.combatAssist?.step(this,i,pads[i],input)??input;
   m.in[i]=0xFFFF&~(finisher===input?assisted:finisher);
  }
  const health=address=>m.rd16(address+0x54)+(m.rd8(address+0x8F)?0:0x7800);
  this.startPulse=false;
  const before=this.shapes?.fighting()?this.g.P.map(health):null;
  const start=performance.now();let result;try{if(this.game===1){KIEyedolFinishers.classicTick(this.board,this.g);globalThis.KIRulesetKI1?.apply(this.board.m,this.settings.ruleset,this.settings.difficulty);}else KIBoot.shrineTick(this.board.m);result=this.board.runFrame();if(result!=='disk')this.assistCabinetInput?.finish();}catch(error){this.assistCabinetInput?.finish();this.failed=String(error.message||error);this.loading.hidden=false;this.loading.textContent=this.failed;return;}
  if(before)before.forEach((hp,i)=>{const loss=hp-health(this.g.P[i]);if(loss<=0)return;
   if(!m.rd8(this.g.cpu[i]))this.app.input.rumbleDamage?.(i,loss);
   if(loss>=0x300){this.shakeUntil=this.t+(loss>=0xA00?12:8);this.shakePower=loss>=0xA00?9:5;}
  });
  this.app.perf.board=(this.app.perf.board||0)+performance.now()-start;this.shapes?.step(physical);
  this.dcs?.bytes(this.board.sound);this.dcs?.updatePan?.();this.narrateSelect();
  this.balance=this.board.m.rd32(this.g.credits);if(this.t%120===0)this.records?.capture(this.board,this.game);this.observeResult(KIArcadeProfile.result(m,this.game));if(this.noticeUntil&&this.t>this.noticeUntil)this.notice.hidden=true;
  if(this.noCreditsAt!==null&&(!KIArcadeProfile.result(m,this.game)||this.t-this.noCreditsAt>=720)){
   this.noCreditsAt=null;this.gameOverFrames=600;this.giveUpHud.lastElementChild.textContent='10';this.giveUpHud.hidden=false;
  }
  if(result==='disk'){this.waitDisk=true;const serial=this.serial;this.disk.load(this.board.waiting).then(()=>{if(!this.disposed&&serial===this.serial){this.board.resume();this.waitDisk=false;}}).catch(error=>{if(this.disposed||serial!==this.serial)return;this.failed=String(error.message||error);this.loading.hidden=false;this.loading.textContent=this.failed;});}
 }
 // Developer option: SNES-port finisher shortcuts for a human fighter in a live fight (KI1 reads the Eyedol extension)
 easyInput(i,input,bufferUltra=false){
  if(!this.app.easyFinishers()){this.easy=null;return input;}this.easy||=new KIEasyFinishers();
  const m=this.board.m,p=this.g.P[i],type=m.rd8(p),live=type>=1&&type<=11&&!m.rd8(this.g.cpu[i])&&m.rd16(p+0x54)>0;
  const combo=live&&m.rd8(p+0x8D)>0&&!!(m.rd8(this.g.P[i^1]+0x2C)&16);
  const word=this.easy.frame(i,this.app.input.players()[i],live?KIEasyFinishers.definition(this.game,type,this.game===1):null,(m.rd8(p+0x24)<<24)>>24,live,combo,bufferUltra);
  return word<0?input:word|(input&1024);
 }
 draw(){
  const gl=this.app.gl;gl.begin([1920,1080]);if(this.loaded&&(!this.poweredDown||(this.powerDown&&!this.powerDown.ready))){
   // convert and upload the arcade picture once per game frame (board.frame); extra display frames redraw the texture
   if(!this.texture||this.pictureFrame!==this.board.frame){const m=this.board.m,flag=m.rd8(this.game===1?0x88086200:0x887F56C0),base=(0x30000+(flag&1)*0x28000)>>1,src=m.r_16;
    for(let i=0;i<76800;i++){const v=src[base+i],p=i*4;this.fb[p]=(v&31)*255/31;this.fb[p+1]=((v>>>5)&31)*255/31;this.fb[p+2]=((v>>>10)&31)*255/31;this.fb[p+3]=255;}
    // KI1 VS pose clips fill only the P1 (left) half; mirror it onto the right as a mirror match's VS screen would
    if(this.type?.mirror)for(let y=0;y<240;y++)for(let x=0;x<160;x++){const a=(y*320+x)*4,b=(y*320+319-x)*4;for(let c=0;c<4;c++)this.fb[b+c]=this.fb[a+c];}
    const image=this.image||=new ImageData(this.fb,320,240);if(!this.texture)this.texture=gl.texture(image);else gl.updateTexture(this.texture,image);this.pictureFrame=this.board.frame;}
   const shake=!this.paused&&!this.poweredDown&&this.t<this.shakeUntil?(this.t&1?-1:1)*this.shakePower*KIAccess.shake:0;
   const classic=this instanceof Arcade,[x,y]=classic?this.app.classicOverscan:[0,0];
   const cropX=Math.max(0,x)/100,cropY=Math.max(0,y)/100;
   const insetX=1440*Math.max(0,-x)/100,insetY=1080*Math.max(0,-y)/100;
   const picture=[240+insetX,insetY+shake,1440-2*insetX,1080-2*insetY];
   if(classic&&this.app.arcadeFrameMode(true)!=='off'){
    gl.drawCrtPicture(this.texture,...picture,[cropX,cropY,1-cropX,1-cropY]);
   }else{
    gl.draw(this.texture,...picture,{sx:320*cropX,sy:240*cropY,sw:320*(1-2*cropX),sh:240*(1-2*cropY)});
   }
   if(this.shapes&&!this.poweredDown&&!this.menu){
    if(insetX||insetY)gl.clip(picture);
    this.shapes.draw(gl,picture,cropX,cropY);
    if(insetX||insetY)gl.clip(null);
   }else this.shapes?.hud(false);
  }gl.end();
  this.drawCabinetHud?.();
  this.updateStrengthHUD?.();   // the Ending screen borrows this draw and has no strength box
  paintArcadeCaption(this);
  if(this.hint)KIArcadeHints.update(this);
 }
 drawCabinetHud(){
  const show=this.loaded&&!this.poweredDown&&!this.gameOverFrames;
  this.startFoot.hidden=!show||!!this.menu;
  this.pauseFoot.hidden=!show||!!this.menu;
  this.creditsHud.hidden=!show;
  if(show){
   const label=this.freeplay?'Free Play':KIArcadeProfile.money(this.balance)+' remaining / '+this.balance+' credits';
   if(this.creditsHud.textContent!==label)this.creditsHud.textContent=label;
  }
  const hiVis=show&&KIAccess.hudHiVis&&this.shapes?.fighting();
  this.hiVisHud.hidden=!hiVis;
  if(hiVis)this.g.P.forEach((address,i)=>{
   const m=this.board.m,bar=this.hiVisHud.children[i*2],hp=Math.min(100,Math.max(0,m.rd16(address+0x54)/0x7800*100));
   bar.dataset.lastBar=String(!!m.rd8(address+0x8F));bar.firstElementChild.style.width=hp+'%';
  });
  if(hiVis){
   const m=this.board.m,clock=this.game===1?0x880884F8:0x887F7A10,tens=m.rd8(clock+2),units=m.rd8(clock+1);
   const display=tens<10&&units<10?String(tens)+String(units):'';
   if(this.hiVisHud.children[1].textContent!==display)this.hiVisHud.children[1].textContent=display;
  }
 }
 // Screen reader, in the retro arcade: the fighter under each player's cursor on the select screen. Each player's record
 // holds the slot its cursor is on (KI1 8808F314 / 8808F37C, KI2 887FF15B / 887FF28B; meta-profile SLOT_TYPES gives the
 // fighter), live as the cursor moves; only players who have joined (8808F326 / 8808F38E, 887FF148 / 887FF278 = 1).
 narrateSelect(){const N=globalThis.KINarrator,b=this.board;if(!N||!b)return;const m=b.m,k1=this.game===1;
  const active=k1?[0x8808F326,0x8808F38E]:[0x887FF148,0x887FF278],slot=k1?[0x8808F314,0x8808F37C]:[0x887FF15B,0x887FF28B];
  const seen=this.selectSeen||(this.selectSeen=[null,null]);
  for(let i=0;i<2;i++){const on=(k1?m.rd16(active[i]):m.rd8(active[i]))===1,v=on?(k1?m.rd16(slot[i]):m.rd8(slot[i])):null;
   if(v===seen[i])continue;const was=seen[i];seen[i]=v;if(v===null||v>10)continue;
   const type=KIMetaProfile.SLOT_TYPES[this.game][v],name=globalThis.KIRoster?.cast?.find(c=>c.game===this.game&&c.type===type)?.name;if(!name)continue;
   const both=seen[0]!==null&&seen[1]!==null,who=both?'Player '+(i+1)+', ':'';
   N.say(was===null?[who+'Choose your fighter',name]:who+name);}}
 // Settings > Accessibility > Fighter Panning, in the retro arcade: each fighter's own voice and sound effects (the
 // sound list's fighter banks: P1's clips, and P2's copies the board plays for the second player) are panned to where
 // that fighter stands on the 320-wide screen (fighter object +68, 16.16). Shared sounds, the announcer and music stay centred.
 placeSounds(){const dcs=this.dcs,banks=globalThis.KISoundBanks?.[this.game],P=this.game===1?[0x8808BC00,0x8808BD00]:[0x887FC0B0,0x887FC1B0];if(!dcs||!banks)return;
  dcs.placeFor=n=>{const mode=globalThis.KIAccess?.panning;if(!this.board||mode==='off')return null;const e=banks[n.toString(16).padStart(4,'0')];if(!e||(e[0]!=='v'&&e[0]!=='x'))return null;
   const side=e[3]?1:0,m=this.board.m,wide=mode==='wide'?2.5:1.5;
   return {pan:()=>{if(!m.rd8(P[side]))return 0;const x=(m.rd32(P[side]+0x68)|0)/65536;return Math.max(-1,Math.min(1,(x-160)/160*wide));}};};
  this.unplace=()=>{if(dcs.placeFor)dcs.placeFor=null;};}
 releaseTextures(){this.unplace?.();this.shapes?.dispose();this.strengthHUD?.remove();this.captionEl?.remove();this.pauseFoot?.remove();this.pauseFoot=null;this.startFoot?.remove();this.creditsHud?.remove();this.hiVisHud?.remove();this.giveUpHud?.remove();if(this.loaded)this.records?.capture(this.board,this.game);this.disposed=true;this.serial++;this.menu?.close();this.dcs?.stopAll();this.app.gl.free(this.texture);}
}
function paintArcadeCaption(view){
 const cue=view.loaded&&!view.disposed&&!view.menu&&!view.poweredDown?view.board.m.arcadeCaption:null;
 if(!cue){if(view.captionEl)view.captionEl.hidden=true;return;}
 const el=view.captionEl||=document.createElement('aside');
 if(!el.isConnected){el.className='arcade-caption';el.setAttribute('data-no-i18n','');view.app.ui.append(el);}
 if(view.captionCue!==cue){
  view.captionCue=cue;
  const text=document.createElement('p');
  text.textContent=cue.text;
  el.replaceChildren(text);
  if(cue.profile){
   const profile=document.createElement('dl');
   cue.profile.forEach((value,i)=>{
    const label=document.createElement('dt'),item=document.createElement('dd');
    label.textContent=cue.labels[i];
    item.textContent=value==='UNKNOWN'?cue.labels[4]:value.replaceAll("'",'′').replaceAll('#','″').replaceAll('[',' lb');
    profile.append(label,item);
   });
   el.prepend(profile);
  }
 }
 el.hidden=false;
}
globalThis.KIArcade=Arcade;
class Ending {
 constructor(app,game,type,onDone,kind='ending'){this.app=app;this.game=game;this.type=type;this.kind=kind;this.onDone=onDone;this.fb=new Uint8ClampedArray(320*240*4);this.prev=this.held=0xFFFF;app.ui.innerHTML='';app.sfxStop();this.loading=document.createElement('div');this.loading.className='arcade-loading';this.loading.textContent=kind==='records'?'Loading cabinet records…':'Loading ending…';app.ui.append(this.loading);this.ready=this.load();}
 async load(){try{const result=await(this.kind==='records'?KIBoot.openRecords(this.game):KIBoot.openEnding(this.game,this.type));if(this.disposed)return;Object.assign(this,result);this.dcs=await this.app.sfxReady(this.game);if(this.disposed)return;this.loaded=true;this.loading.hidden=true;if(this.kind!=='records')globalThis.KINarrator?.stop?.();/* the video starts: it overrides the menu's narration */}catch(e){if(!this.disposed){this.failed=String(e.message||e);this.loading.textContent=this.failed+' · Start to return';}}}
 // Buttons already down when the view opens (the menu's confirm press, a Start still held from the previous view) reach
 // the board only once released: KI2's record pages treat any button as "skip" and end the presentation before
 // drawing a page, which showed as a black screen and an instant return.
 // KI1's records program ignores buttons for its first ~62 frames (measured: a press at frame 60 is ignored,
 // 65 is taken); KI2's takes one at once, so a mashed confirm skipped straight out. KI2 gets the same guard: buttons are
 // ignored for RECORDS_GUARD frames, and one still down when it ends counts only after release (held mask).
 step(pads){const pad=pads[0]|pads[1],pressed=pad&~this.prev;this.prev=pad;this.held&=pad;if(pressed&KIInput.BTN.Start){this.finish();return;}if(!this.loaded||this.disposed||this.failed||this.waitDisk)return;
  if(this.kind==='records'&&this.game===2&&(this.guard=(this.guard||0)+1)<=Ending.RECORDS_GUARD)this.held|=pad;
  for(let i=0;i<2;i++)this.board.m.in[i]=this.kind==='records'?0xFFFF&~MAP.slice(0,10).reduce((n,[key,bit])=>n|(pads[i]&~this.held&B[key]?bit:0),0):0xFFFF;try{const r=this.board.runFrame();const gate=this.game===2&&this.kind!=='records'&&(['movie','gargos','ending'].includes(this.type?.part)||typeof this.type==='number');   // KI2 endings / Video Test start in the Gargos-death scene
  // started: the Video Test's own movie (hook), or the ending's movie byte 887FF49A has left Gargos's 1B
  const started=this.board.movieStarted||(!['movie','gargos'].includes(this.type?.part)&&this.board.m.rd8(0x887FF49A)!==0x1B);
  if(gate&&!started)this.board.sound.length=0;else if(gate&&!this.movieSilenced){this.movieSilenced=true;this.dcs?.stopAll();}this.dcs?.bytes(this.board.sound);if(this.board.presentationDone){this.finish();return;}if(r==='disk'){this.waitDisk=true;this.disk.load(this.board.waiting).then(()=>{if(!this.disposed){this.board.resume();this.waitDisk=false;}}).catch(e=>{this.failed=String(e.message||e);this.loading.hidden=false;this.loading.textContent=this.failed;});}}catch(e){this.failed=String(e.message||e);this.loading.hidden=false;this.loading.textContent=this.failed;}}
 // Show black until the presentation has drawn something of its own. (The attract picture left in the snapshot, the
 // Midway card, is blanked when the board is opened: boot.js blankPicture.)
 draw(){
  if(!this.presenting&&this.loaded){const m=this.board.m,flag=m.rd8(this.game===1?0x88086200:0x887F56C0),base=(0x30000+(flag&1)*0x28000)>>1,src=m.r_16;let sig=0;for(let i=0;i<76800;i+=61)sig=(sig*31+src[base+i])|0;
   if(this.snapSig===undefined)this.snapSig=sig;else if(sig!==this.snapSig)this.presenting=true;
   if(!this.presenting){const gl=this.app.gl;gl.begin([1920,1080]);gl.end();return;}}
  Arcade.prototype.draw.call(this);}
 finish(){if(this.disposed)return;this.releaseTextures();this.onDone();}
 releaseTextures(){this.disposed=true;this.captionEl?.remove();this.dcs?.stopAll();if(this.texture)this.app.gl.free(this.texture);}
}
Ending.RECORDS_GUARD=64;   // frames, matching KI1 (see Ending.step)
globalThis.KIEnding=Ending;
})();
