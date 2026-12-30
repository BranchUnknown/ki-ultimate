// Shared Ultimate simulation: fighter dialects are data; match ownership stays in this runtime.
(function(){
'use strict';
// KI2 3D stages' z limits in pixels, by stage number (the table at 880101FC: x limits, then z at +40 = 8801022C; the clamp
// 8801011C widens both by 2 px). The KI1 3D stages keep a square floor (z as far as the x walls).
const SHAKE_PATTERNS=new WeakMap();
const KI2_STAGE_Z={6:[-32,20],7:[-256,256],8:[-192,192],9:[-164,272],10:[-1,1]};
class World {
 // A hit that makes a hit effect starts screen-shake pattern record[0x18]>>5 (1-7; KI1 8800A52C..A5E0 into 880884E8, KI2
 // 880124E8.. into 887F79F8). Patterns: pointer tables KI1 88034660, KI2 88030D0C, signed pixel offsets ending on two zeros.
 startHitShake(definition,kind){if(!kind||!definition?.image)return;const image=definition.image,cache=SHAKE_PATTERNS.get(image)||[];SHAKE_PATTERNS.set(image,cache);
  if(!cache[kind]){const list=[];try{const at=image.u32((definition.game===2?0x88030d0c:0x88034660)+kind*4);for(let i=0;i<64;i++){const b=image.u8(at+i)<<24>>24;list.push(b);if(i&&!b&&!list[i-1])break;}}catch{}cache[kind]=list;}
  if(cache[kind].length)this.hitShake={pattern:cache[kind],cursor:0,ticks:0};}
 constructor(definitions,options={}){
  if(!Array.isArray(definitions)||definitions.length!==2)throw new Error('Native world needs two fighter definitions');
  this.definitions=definitions;this.options=options;this.training=options.training===true;this.combatEnabled=true;
  this.players=options.players||[{},{}];this.initialSeed=(options.seed===undefined?0x12345678:options.seed)>>>0;
  this.vm=new KINativeVM();this.pool=new KINativeHitboxes();this.drawOrder=new KINativeDrawOrder();this.combat=new KINativeCombat();
  this.actors=definitions.map((d,i)=>{const a=new KINative.Actor(d);a.noShadowMoves=!!this.players[i]?.noShadowMoves;a.disabledMoves=new Set(this.players[i]?.disabledMoves||[]);return a;});this.sparks=new KINativeSparks.Scene();this.particles=new KINativeParticlesKI2.Scene();this.auras=new KINativeAuras.Scene();this.projectiles=new KINativeProjectiles.Scene(this.actors,this.pool,this.vm);
  this.actors.forEach((actor,side)=>{if(options.customFighters?.[side])actor.customFighter=options.customFighters[side];});
  this.hints=new Map(definitions.map(d=>[d.game,new KINativeAIHints(d.image)]));this.inputs=definitions.map(d=>new KINativeInputs(d));
  this.cpus=this.players.map(p=>p.cpu?new KINativeAI.CPU(p.difficulty===undefined?(options.difficulty===undefined?2:options.difficulty):p.difficulty):null);
  this.trainingCPUs=this.cpus.map(cpu=>cpu?new KINativeAI.CPU(cpu.level):null);
  this.trainers=definitions.map((d,i)=>new KINativeTraining.Opponent(d,this.cpus[i]?'cpu':'manual'));this.trainingOptions={refillHealth:false,refillMeter:false};
  if(options.onFighterCue)this.actors.forEach((actor,side)=>{
   actor.onMoveStart=move=>{
    actor.cueMove=move;
    actor.cuePose=null;
    options.onFighterCue(side,move,'start');
   };
  });
  this.match=new KINativeMatch(options.match);this.resetMatch();
 }
 random(){this.seed=(this.seed^(this.seed<<13))>>>0;this.seed=(this.seed^(this.seed>>>17))>>>0;this.seed=(this.seed^(this.seed<<5))>>>0;return this.seed;}
 // CHECK_KO marks a completed knockdown; zero health alone must not interrupt combos.
 movementLocked(){return !this.training&&(this.match.phase==='intro'||!!this.sceneState.teamFall||!!this.match.timeUp||this.actors.slice(0,2).some((a,i)=>(a.read(0x8F)||this.options.teamRemaining?.[i]>1)&&!a.read(0x54,2)&&(a.defeatedDown||this.match.knockedOut[i])));}
 provisionalKOLock(){return this.sceneState.koSlowMotion&&!this.sceneState.comboEndTimer&&!this.sceneState.finisher&&!this.sceneState.ringOut&&!this.sceneState.ultra&&!this.movementLocked();}
 // a fighter is going off the stage: no body push, walls or camera limits
 offStage(){return !!(this.sceneState.ringOut||this.sceneState.teamFall);}
 roundTransition(){return !this.training&&(this.match.phase==='bar-break'||!this.options.teamRemaining&&this.actors.slice(0,2).some(a=>!a.read(0x8F)&&!a.read(0x54,2)));}
 context(i,aura=false){
  const actor=this.actors[i],side=i<2?i:actor.ownerIndex===undefined?actor.read(0x54):actor.ownerIndex,threat=this.actors[actor.read(0x5E)-1];
  return {...this.options.modifiers,stats:this.stats,breakerPractice:this.training&&i===0&&this.trainers[1].mode==='attack'&&this.trainers[1].drill.preset===0,...(aura?{stage:this.options.auraStage,groundHeight:this.options.auraGroundHeight}:{}),hitstop:!!(this.match.freeze||this.match.deferredFreeze),crossPlay:this.definitions[0].game!==this.definitions[1].game,held:this.held[side],movementLocked:this.movementLocked(),side,actorIndex:i,actors:this.actors,opponent:this.actors[1-side],threatActor:threat?.read(0)?threat:this.actors[1-side],
   cameraDirection:this.cameraDirection||[256,0],inputState:this.inputState,sceneState:this.sceneState,ultra:!!this.sceneState.ultra,ultraRunning:!!this.sceneState.ultra&&this.sceneState.ultra!==2,cpuControlled:!!this.players[side]?.cpu,grabOwner:this.sceneState.grabOwner||0,frameCounter:this.t,aiHints:this.hints.get(actor.definition.game),hitboxes:this.pool,drawOrder:this.drawOrder,
   teamRemaining:this.options.teamRemaining,teamFinisherBlocked:(this.options.teamRemaining?.[side^1]||0)>1,
   finisher:!!this.sceneState.finisher,finisherRestricted:!!this.options.finisherRestricted,balancedDanger:!!this.options.balancedDanger||(this.training&&this.trainingOptions.dangerSide!==undefined)||(!this.training&&this.actors[0].definition.game!==this.actors[1].definition.game),roundEnded:!this.training&&['finish','over'].includes(this.match.phase),matchRunning:this.training||this.match.phase==='fight',roundTransition:this.roundTransition(),aiSkill:this.options.aiSkill||0,
   viewCenter:this.viewCenter,sparks:this.sparks,particles:this.particles,
   fighterDistance:Math.round(Math.hypot((this.actors[0].read(4,4)|0)-(this.actors[1].read(4,4)|0),(this.actors[0].read(8,4)|0)-(this.actors[1].read(8,4)|0))),   /* the x/z vector length (KI1 88000854, KI2 56B4): once a 3D stage turns the fighters' line, x alone made body push see overlap that isn't there */ opponentHeld:this.held[side^1],roundSeconds:this.match.seconds,cpuOpponent:this.training?this.trainers[side^1]?.mode==='cpu':!!this.players[side^1]?.cpu,aiReactionSkill:(this.training?this.trainingCPUs:this.cpus)[side^1]?.arcade?.skill,
   // Zooming bridges have a wider visible world interval than a flat stage.
   ...(this.options.arena?{projectileCenter:KINativeCamera.target(this.options.arena,this.actors[0].read(4,4)|0,this.actors[1].read(4,4)|0),projectileLimit:Math.max(208,this.options.arena.edge||0)*256}:{}),
   random:()=>this.random(),randomState:()=>this.seed,spawn:a=>{globalThis.KINativeProjectileRules?.tag(a,this.actors[side]);if(this.options.onFighterCue)a.cueMove=this.actors[side]?.cueMove;if(this.sceneState.ultraMove===131&&this.sceneState.ultra===1&&this.sceneState.ultraSide===side&&a.read(0x20)===0x36)a.authoredUltraBreath=true;const slot=this.projectiles.add(a);globalThis.KINativeSantaOrchid?.projectile(this,a);return slot;},checkKO:index=>this.checkKO(index),
   onProjectileError:(index,error)=>{this.errors[side]='Actor '+index+': '+String(error.message||error);},onArtStream:this.options.onArtStream,onEvents:events=>this.emit(events)};
 }
 clearRoundProjectiles(){
  // The transition starts at first-bar depletion, before the get-up script refills it.
  for(let i=2;i<this.actors.length;i++)if(this.actors[i]?.read(0))this.projectiles.explodeRound(i,this.context(i));
 }
 checkKO(index){
  if(this.actors[index].finisherDeath?.started){this.actors[index].finisherDeath.held=true;return {timer:0x700};}
  const actor=this.actors[index];
  if(this.options.teamRemaining&&this.sceneState.ultra===1&&this.sceneState.ultraSide!=null&&(this.sceneState.ultraSide^1)===index&&!actor.read(0x54,2))return {timer:0x300};
  if(KINativeRingOutWorldKI2.falling(this,index))return {timer:0x800};if(actor.read(0x54,2))return true;
  // Incoming KI2 finisher victims keep the source's looping control while local KI1 fall art plays.
  if(actor.crossFinisherKI2&&!this.sceneState.finisherEnding)return {timer:0x300};
  if(this.sceneState.eyedolDefeat?.count&&this.sceneState.eyedolDefeat.owner===index)return false;
  if(this.sceneState.gargosDefeat?.count&&this.sceneState.gargosDefeat.owner===index)return false;
  actor.write(0xA4,1,0);actor.write(0x90,4,0);
  if(actor.read(0x8F)||this.options.teamRemaining?.[index]>1){
   if(this.training)return false;
   if(KINativeRingOutWorldKI2.detect(this,index)||globalThis.KINativeRingOutWorldKI1?.detect(this,index))return {timer:0x800};
   if(KINativeKnockout.needsDanger(actor,this.context(index))){KINativeKnockout.danger(actor,this.actors[index^1],this.context(index));return {timer:0};}
   actor.defeatedDown=true;
   const opponent=this.actors[index^1],counts=this.sceneState.koWaitCounts||(this.sceneState.koWaitCounts=[0,0]);
   // A simultaneous knockout must let both recovery scripts reach CHECK_KO.
   // Clearing the other depleted fighter's script would cancel its own result.
   if(opponent.read(0x54,2)){
    if(opponent.read(0x34,opponent.definition.game===1?1:2)&&++counts[index]<100)return {timer:0x300};
    if(counts[index]>=100){opponent.write(0x34,opponent.definition.game===1?1:2,0);opponent.write(0x14,1,0);}
    opponent.script=0;
   }
   // A fighter who already rallied used their Danger window. Their next fall is a final KO.
   if(actor.read(0xE4)||actor.dangerRevived||this.sceneState.ultra||this.options.teamRemaining?.[index]>1)this.match.knockedOut[index]=true;
   return false;
  }
  KINativeKnockout.refill(actor);this.sceneState.koSide=0;
  // KI2 op 16 (8800AECC): a refilled bar with time left starts the bar-break READY sequence (887F56F0 = 6F)
  if(this.training||this.match.remaining>0)this.sceneState.lightning=0x6F;
  if(!this.training){const event=this.match.barBreak(index);if(event&&this.options.onMatchEvent)this.options.onMatchEvent(event);}
  return true;
 }
 // Whether a sample from this side's definition is its base fighter's own (used by fewer than half of the other fighters
 // of its game, by the character sound tables: KI1 88033D70, KI2 8802FF54) on a standalone fighter's side.
 customVoiceSample(side,sample){
  const actor=this.actors[side];if(!actor?.customFighter)return false;
  if(!actor.customOwnSamples){
   const {image,game,type}=actor.definition,table=game===1?0x88033D70:0x8802FF54,uses=new Map();let others=0;
   for(let t=0;t<16;t++){
    if(t===type)continue;let p=image.u32(table+t*4);if(p<0x88000000||p>=0x88800000)break;
    const samples=new Set();for(let n=0;n<1024&&image.u16(p);n++){const count=image.u16(p+2);for(let s=0;s<count;s++)samples.add(image.u16(p+4+2*s));p+=4+2*count;}
    others++;for(const s of samples)uses.set(s,(uses.get(s)||0)+1);
   }
   actor.customOwnSamples=new Set(actor.definition.soundSamples().filter(s=>(uses.get(s)||0)<others/2));
  }
  return actor.customOwnSamples.has(sample);
 }
 emit(events){
  // Sample character sounds in simulation even when no audio sink is attached.
  // Playback readiness, muting and headless replay must not change gameplay randomness.
  const resolved=[];
  for(const event of events){
   if(event.kind==='shared-child-burst'){const image=this.actors.find(a=>a.definition.game===2)?.definition.image;if(image){const start=this.particles.list.length;KINativeHitStarburstKI2.emit(this.particles,image,event);for(const p of this.particles.list.slice(start)){p.impact=true;p.hitStrength=event.hitStrength;}}continue;}
   // the script shake command (op 25: KI1 8800753C, KI2 8800B904) writes its first byte as the shake pattern, like a hit
   if(event.kind==='screen-shake')this.startHitShake(this.definitions.find(d=>d.game===event.game)||this.definitions[0],event.ticks);
   if(event.kind==='eyedol-defeat-shake')this.shakeTicks=Math.max(this.shakeTicks,event.ticks);
   // CPU Eyedol's defeat (native-eyedol-defeat-ki1.js): its two particles a frame are KI1 particle-list entries (8808A620,
   // update 880054EC: +1 life, +3 ramp, +4/+8/+C x/z/y, +10 vy, +12 gravity, +14 vx, +16 vz, +18 frame); Ultimate puts them in
   // the drawn particle scene, so he erupts in fire as he sinks (user: "boss eyedol should explode when he dies in ultimate")
   if(event.kind==='eyedol-defeat-particle'){const f=Uint8Array.from(event.fields),v=new DataView(f.buffer);if(this.particles.list.length<200&&f[1])this.particles.list.push({type:1,game:1,life:f[1],ramp:f[3],frame:f[0x18],gravity:v.getInt16(0x12,true),x:v.getInt32(4,true),z:v.getInt32(8,true),y:v.getInt32(12,true),vy:v.getInt16(0x10,true),vx:v.getInt16(0x14,true),vz:v.getInt16(0x16,true),eyedolDefeat:true});}
   // A standalone fighter runs on its base fighter's scripts, so the base fighter's own voice and sounds would play for it
   // (its own scripts, or an opponent's throw or launch calling for the victim's voice): those are dropped, and it plays
   // its own reaction cues instead (native-custom-fighter.js). Samples most fighters share (whooshes, thuds, impacts) stay.
   // speakerSide: whose definition supplied the samples (side is only the channel the sample plays on). The sample is
   // still drawn either way, keeping simulation randomness as it was.
   if(event.kind!=='character-sound'){if(!(event.bankSide!==undefined&&this.customVoiceSample(event.bankSide,event.id-(event.bankSide?2000:0))))resolved.push(event);continue;}
   if(!event.samples.length)continue;
   // Lab › Voice & Sound Banks: this speaker talks with another fighter's voice (the same group from that fighter's
   // sound table, when it has one), and its sounds.json can replace any variant with the player's own file
   // (js/data/custom-sounds.js). Still exactly one draw, so the fight's randomness is unchanged.
   let samples=event.samples;const speakerActor=this.actors[event.speakerSide??event.side],speaker=speakerActor?.customFighter?null:speakerActor?.definition;
   const voice=speaker&&event.group!==undefined?globalThis.KICustomization?.voiceType(speaker.game,speaker.type):null;
   if(voice!=null){const swap=speaker.soundGroupFor?.(voice,event.group);if(swap?.length)samples=swap;}
   const draw=this.random(),sample=samples[draw%samples.length],bank=event.bankOffset===undefined?(event.side?2000:0):event.bankOffset;
   const custom=speaker&&event.group!==undefined?globalThis.KICustomSounds?.pick(speaker.game,speaker.type,event.group,event.samples.length,draw):null;
   if(!this.customVoiceSample(event.speakerSide??event.side,sample))resolved.push(Object.freeze({kind:'sound',game:event.game,id:sample+bank,voiceSide:event.side,...(custom?{custom}:{})}));   // voiceSide: Shadow skin voice effect (native-audio.js)
  }
  if(resolved.length&&this.options.onEvents)this.options.onEvents(resolved,this.t);
 }
 resetActor(i,{health=0x7800,bar=0,meter=0,position}={}){
  globalThis.KINativeSantaOrchid?.reset(this,i);
  if(i!==0&&i!==1)throw new Error('Invalid fighter side');
  delete this.actors[i].cueMove;
  delete this.actors[i].cuePose;
  delete this.actors[i].constrainX;this.lastX=null;
  delete this.actors[i].propContactActive;
  delete this.actors[i].propImpactGame;
  delete this.actors[i].arcadeAIMove;
  delete this.actors[i].customAttack;
  delete this.actors[i].customPose;delete this.actors[i].customFinish;delete this.actors[i].customSurge;
  delete this.actors[i].customFrame;
  for(const field of ['customLeap','customAir','customLanding','customBlend','customShown','customLandLag','customCrouching','customWhite','customThrough'])delete this.actors[i][field];
  delete this.actors[i].customBoxes;globalThis.KINative2013?.reset(this.actors[i]);
  delete this.actors[i].finishHidden;delete this.actors[i].gargosFinisher;delete this.actors[i].finisherDeath;delete this.actors[i].previewFinisherEdit;globalThis.KIAnimationEdits?.clear(this.actors[i]);delete this.actors[i].editMove;
  if(this.sceneState.breakers)delete this.sceneState.breakers[i];
  const a=this.actors[i];a.comboDisplayCount=0;a.comboInput=null;delete a.healthWarningBar;delete a.breakerAttack;delete a.queuedInputMask;delete a.queuedAttackMask;delete a.queuedBreakerKind;delete a.queuedComboKind;delete a.dangerEntered;delete a.dangerRevived;delete a.rallyTimer;delete a.bubbleBank;delete a.iceVelocity;delete a.sweepMove;delete a.easyComboPending;delete a.easyComboContact;delete a.defeatedDown;a.definition=this.definitions[i];new Uint8Array(a.fields.buffer).fill(0);a.write(0,1,a.definition.type);if(a.definition.game===2)a.write(0x8C,1,6*(a.definition.type-1)+(a.costume||0)+1);
  if(a.definition.game===2&&this.options.poweredFinishers){
   // KI2's end-special scripts track completed enders in -1AC and their power in +BB.
   a.write(-0x1AC,1,0x0F);a.write(0xBB,1,4);
  }
  a.write(0x24,2,i?-2:2);a.write(4,4,position===undefined?(i?90:-90)*256:position);a.write(0x68,4,a.read(4,4));
  a.write(0x40,4,a.definition.baseRates);a.write(0x4C,4,a.definition.baseRates);a.write(0x54,2,health);a.write(0x8F,1,bar);a.write(-0x1FB,1,meter);
  delete a.crossFinisherKI2;delete a.revivalBody;delete a.shadowTrail;delete a.humiliationDance;a.ended=false;a.finisherBank=0;a.finisherInput=null;a.reactionTiming=null;a.reactionFrameIndex=0;a.reactionFrozen=false;a.timer=0;a.script=0;a.events.length=0;this.errors[i]='';this.pool.clear(i);this.histories[i]=new KINative.InputHistory();this.pending[i]=null;
 }
 resetMatch(){this.cameraDirection=[256,0];this.screenAxis=null;
  this.seed=this.initialSeed||1;this.t=0;this.recordsInvalid=false;this.errors=['',''];this.held=[0,0];this.histories=[];this.specialInputs=[null,null];this.acceptedComboInput=[null,null];this.comboInputs=[[],[]];this.pending=[null,null];this.shakeTicks=0;this.hitShake=null;this.hitShakeY=0;this.lastHit=null;this.inputState={alternateMove:0};this.sceneState={forceContact:0};this.stats=globalThis.KINativeMatchStats?new KINativeMatchStats():null;this.sparks?.clear();this.particles?.clear();this.auras?.clear();
  this.projectiles.clear();this.pool.bytes.fill(0);this.pool.actors.fill(null);this.combat=new KINativeCombat();this.match.reset();if(!this.training&&this.match.phase==='intro')this.sceneState.lightning=this.match.wait;this.cpus.forEach(c=>c?.reset());
  this.customShots=[];
  this.trainers?.forEach(t=>t.reset());
  this.trainingCPUs?.forEach(cpu=>cpu?.reset());
  this.drawOrder.requests.length=0;this.drawOrder.indices.set(Array.from({length:this.drawOrder.indices.length},(_,i)=>i));
  for(let i=0;i<2;i++)this.resetActor(i,this.options.oneBarHealth?{bar:this.options.teamRemaining?.[i]>1?0:1,health:this.options.oneBarHealth[i]}:undefined);
  for(const hints of this.hints.values())hints.profiles.fill(0);
  for(let i=0;i<2;i++){const cpu=(this.training?this.trainingCPUs:this.cpus)[i];cpu?.prepare(this.actors[i].definition).seedHints(this.hints.get(this.actors[i].definition.game));delete this.actors[i].arcadeAIMove;}
  const boss=this.actors.slice(0,2).find((a,i)=>a.definition.game===1&&a.read(0)===11&&this.players[i]?.cpu&&!this.players[i]?.normalBoss);
  if(boss){this.sceneState.eyedolDefeat=KINativeEyedolDefeatKI1.create({seed:this.seed});this.eyedolDefeatData=KINativeEyedolDefeatKI1.decode(boss.definition.image);}else this.eyedolDefeatData=null;
  this.sceneState.gargosDefeat=globalThis.KINativeGargosDefeatKI2&&[0,1].some(i=>KINativeGargosDefeatKI2.eligible(this,i))?KINativeGargosDefeatKI2.create():null;
  if(globalThis.KINativeFinalKO)this.sceneState.finalKO=KINativeFinalKO.create(this.actors);   // final-KO match clocks (native-final-ko.js)
  for(let i=0;i<2;i++)this.vm.tick(this.actors[i],1024,this.context(i));
 }
 runMove(i,id){if(this.actors[i].customFighter)return false;
  if(id===131&&this.actors[i].definition.game===2&&this.actors[i].definition.type===11){
   // A breath started before the Ultra cannot become part of its authored fire sequence.
   for(let slot=2;slot<this.actors.length;slot++){
    const shot=this.actors[slot];
    if(shot?.ownerIndex===i&&[18,19].includes(shot.read(0)))this.projectiles.remove(slot);
   }
  }
  this.pool.clear(i);this.errors[i]='';const move=KINativeMoves.start(this.actors[i],id,this.context(i));if(move){this.stats?.move(i,this.actors[i],id);this.actors[i].sweepMove=null;globalThis.KINativeSantaOrchid?.started(this,i,id);}return move;}
 command(i,command){
  if(!command||command.easyChain&&!KINativeInputControl.easyChain(this.actors[i],this.actors[i^1],this.context(i)))return;
  if(this.training)this.trainers[i].note(command);
  if(command.kind==='move'){const comboStart=this.actors[i].read(0x8D);
   const target=i<2&&(command.modernBreaker||command.breakerKind==='breaker')?KINativeBreaker.attackFor(this.actors[i^1]):null;
   const started=this.runMove(i,command.move);if(started&&i<2){
   (this.sceneState.breakerTargets||=[])[i]=target;
   const input=command.motionInputs;
   // Low Fierce Kick from the crouching normal table is the leg sweep.
   if(input&&(input.kind==='special'||input.kind==='auto'))this.specialInputs[i]=input;
   this.actors[i].sweepMove=input?.kind==='normal'&&!input.air&&(input.held&128)&&(input.buttons&32)?command.move:null;
   this.acceptedComboInput[i]=input?.buttons?{...input,move:command.move}:null;
  }this.actors[i].comboInput=command.comboInput||null;this.actors[i].breakerAttack={comboStart,move:command.move,mask:command.attackMask??command.mask??0,strength:KINativeBreaker.strength(command.attackMask??command.mask??0),kind:command.breakerKind||command.comboInput||'manual',animation:this.actors[i].read(0x34,2),frame:this.t};}
  else if(command.kind==='parry'){if(!this.players?.[i]?.sack)KINativeGuardControl.parry(this.actors[i],command,this.held[i],this.context(i));}   // Santa Jago: the sack replaces the parry
  else throw new Error('Unknown native input action '+command.kind);
 }
 bodies({push=true}={}){
  if(this.offStage())return;
  const [a,b]=this.actors;
  const distance=Math.round(Math.hypot((b.read(4,4)-a.read(4,4))|0,(b.read(8,4)-a.read(8,4))|0)),direction=this.context(0).cameraDirection;
  // KI2 00FCC..0100C writes the same vector length to 7064 and 56B4.
  // BodyPush's close-corner gate needs that distance, not an implicit zero.
  // Standalone callers may request body separation; the frame loop already did each actor in source order.
  if(push&&!this.actors.slice(0,2).some(a=>a.santaTeleport?.vanished||a.customHeld||a.customThrough))for(let side=0;side<2;side++)KINativeBodies.push(this.actors[side],this.actors[side^1],{actorIndex:side,fighterDistance:distance,wallDistance:distance,cameraDirection:direction,sceneState:this.sceneState,finisherType:this.sceneState.finisher});
  // Default flat-view separation remains an approximation. Stage-owned source
  // bounds override it: KI1's zooming bridge permits 1152 world units, not 288.
  // Past a cap only the fighter that moved away is stopped.
  if(!this.options.arena){KINativeCamera.separate(this.actors,288*256,this.lastX);this.lastX=this.actors.slice(0,2).map(a=>a.read(4,4)|0);}
  // Training backdrop walls (set by the screen from the dojo image width)
  if(this.trainingWalls)for(const f of[this.actors[0],this.actors[1]]){const x=f.read(4,4)|0,c=Math.max(-this.trainingWalls,Math.min(this.trainingWalls,x));if(c!==x){f.write(4,4,c);f.write(0x68,4,c);}}
 }
 refillTrainingMeter(){
  if(!this.training)return;const o=this.trainingOptions;
  if(!o.refillMeter){
   if(!o.refillMeterAfterCombo)return;
   // Refill Meter After Combo (1.0.3, KI 2013 style): full again once no combo (an Ultra is one) or finisher has run for 45 frames
   if(this.meterBusyAt===undefined||this.meterBusyAt>this.t)this.meterBusyAt=-1e9;
   if(this.sceneState.finisher||this.actors.slice(0,2).some(a=>a.read(0x8D)>=2))this.meterBusyAt=this.t;   // combo counter (an Ultra leaves a stale breakerAttack and ultra flag in training)
   if(this.t-this.meterBusyAt<45)return;
  }
  for(const actor of this.actors.slice(0,2)){
   const type=actor.read(0xBC)||actor.read(0),spinal=type===3;
   globalThis.KINative2013?.fill(actor,KINative2013.GAUGE);   // Instinct
   if(actor.definition.game===2){
    actor.write(-0x1FB,1,192);
    if(spinal)actor.write(0xF3,1,6);
   }else if(type!==11){
    actor.write(0xBB,1,spinal?5:3);
   }
  }
 }
 step(pads=[0,0],comboOpeners){
  if(this.match.paused||this.errors.some(Boolean))return;
  globalThis.KINativeTrainingDanger?.tick(this);
  this.refillTrainingMeter();
  this.t++;this.shakeTicks=Math.max(0,this.shakeTicks-1);
  // the arcade's hit shake (KI1 880884E8 / KI2 887F79F8, advanced by 88001B9C): each sample of the pattern is the
  // picture's vertical offset in screen pixels for four ticks; two zeros in a row end it
  {const s=this.hitShake;this.hitShakeY=s?s.pattern[s.cursor]||0:0;if(s&&++s.ticks>=4){s.ticks=0;s.cursor++;if(s.cursor>=s.pattern.length||(!s.pattern[s.cursor]&&!s.pattern[s.cursor+1]))this.hitShake=null;}}
  // Arena direction (KI1 88000854 / 8800099C, KI1 88087B4C..50): the unit vector from P1 toward P2, x / z in
  // 1/256, kept when they share a spot. Body pushes, hit impulses, grabs and projectiles push along it, so a fixed
  // [256, 0] let a crossed-up fighter be pushed through the other one for the rest of the round.
  {const [a,b]=this.actors,dx=((b.read(4,4)|0)-(a.read(4,4)|0)),dz=((b.read(8,4)|0)-(a.read(8,4)|0)),lean=this.leanLimited();
   // KI2's lean limit (below) only lets the line turn about 32 deg, so the direction may not turn further either. With both
   // against a side wall (same x, different z) it pointed straight into the screen: every push and step was along z, the lean
   // limit undid it, and the two stood on one spot for good. Straight above each other: the side P2 was on last.
   const x=lean&&!dx?(this.cameraDirection?.[0]<0?-1:1):dx,most=(160*Math.abs(dx))>>8,z=lean?Math.max(-most,Math.min(most,dz)):dz,d=Math.hypot(x,z);
   if(d>0&&(dx||dz||lean))this.cameraDirection=[Math.trunc(x*256/d),Math.trunc(z*256/d)];}
  globalThis.KINativeBreaker?.tick(this);
  globalThis.KINativeVictory?.tick(this);
  // KI2 finisher holder expiry (88001740): 887FEA40 counts down in play; at 0 the holder and the 7A38 / 7A39 locks clear
  {const st=this.sceneState;if(st.comboEndTimer&&(this.training||this.match.phase==='fight')&&!--st.comboEndTimer){st.comboEndOwner=null;st.inputLock=0;st.koLock=0;}}
  // SOUND_ONCE cooldown (8808622E / 887F56FA), counted down once a frame
  if(this.sceneState.soundOnce)this.sceneState.soundOnce--;
  if(this.sceneState.gargosDefeat?.count)KINativeGargosDefeatKI2.step(this);   // boss Gargos defeat (native-gargos-defeat-ki2.js)
  if(this.sceneState.turnCooldown)this.sceneState.turnCooldown--;   // 3D-stage turn cooldown (8808622D, FightFrame; native-hit-impulse.js)
  // KI2 bar-break READY timer (88002514 -> 88014D4C): counts down; the READY voice at 50 (6F on stage 9: 723), the banner
  // below 50 (renderer). Above 1F it also makes shots burst (KI1 native-projectiles.js, KI2 native-projectiles-ki2.js);
  // the arcade rule is restored: Ultimate's wipe at depletion and through READY is gone
  if(this.sceneState.lightning){const v=--this.sceneState.lightning;if(v===0x50)this.emit([Object.freeze({kind:'sound',game:2,id:0x150A,category:'announcer'})]);}
  const attackInputMask=this.options.modifiers?.noPunch?~7:~0;
  if(this.options.modifiers?.blitzReverse)pads=pads.map(word=>(word&~0x300)|((word&0x100)<<1)|((word&0x200)>>1));
  const samples=[],openerHistories=[],recording=this.training?this.trainers.findIndex(t=>t.recording):-1;
  // Bar-break READY (KI2 88004090 / KI1 88002960, while the timer is >= 20): every standing fighter closer than C000
  // (192 px) is walked backwards and buttons are ignored; farther fighters get no input (KI1 also leaves the fighter whose
  // bar broke, 8808622A, alone). Shots follow the source READY rule (timer
  // above 1F, with its kind exceptions). The last 20 frames of READY allow ordinary input.
  const intermission=!this.training&&!this.match.paused&&!this.match.freeze&&this.match.phase==='bar-break'&&this.match.wait>0x20;
  for(let i=0;i<2;i++){
   const cpu=()=>{const list=this.training?this.trainingCPUs:this.cpus;if(!list[i])list[i]=new KINativeAI.CPU(this.options.difficulty===undefined?2:this.options.difficulty);const ordinary=()=>list[i].tick(this.actors[i],this.actors[i^1],this.t,()=>this.random(),this.context(i));const finisher=()=>globalThis.KIGargosFinishers?KIGargosFinishers.cpuInput(this,i,ordinary):ordinary(),gargos=()=>globalThis.KIGargosKnockoff?KIGargosKnockoff.cpuInput(this,i,finisher):finisher();return globalThis.KIEyedolFinishers?KIEyedolFinishers.cpuInput(this,i,gargos):gargos();};   // boss CPUs: Eyedol finishers, Gargos knock-offs
   this.held[i]=this.training?this.trainers[i].tick(this.actors[i],this.actors[i^1],recording<0?(pads[i]||0):i===recording?(pads[i^1]||0):0,this.context(i),cpu):this.cpus[i]?cpu():(pads[i]||0)&1023;
   if(!this.training&&this.cpus[i]&&this.cpuHold?.[i])this.held[i]=0;   // Ultimate Ladder shadow: AI held off a Danger victim until its No Mercy
   if(this.training&&this.trainingOptions.dangerSide===i&&this.trainingOptions.dangerHold!==false&&!this.sceneState.finisher&&!this.sceneState.ultra)this.held[i]=0;
   const frogControl=this.sceneState.finisher===90&&this.sceneState.finisherWinner===i;
   if((this.sceneState.finisher&&!frogControl)||(this.sceneState.inputLock&&!this.provisionalKOLock())||this.movementLocked()){this.held[i]=0;this.pending[i]=null;}   // KI2 887F7A38: a finisher hit locks both players until 887FEA40 runs out
   if(intermission){
    const a=this.actors[i],other=this.actors[i^1],game=a.definition.game,distance=Math.abs((other.read(4,4)|0)-(a.read(4,4)|0));
    const standing=a.read(0x54,2)||a.read(0xE4),broken=game===1&&this.match.breaking.includes(i);
    this.held[i]=standing&&!broken&&distance<=0xC000?((a.read(0x24)<<24>>24)<0?512:256):0;
   }
   const bossScene=this.sceneState.eyedolDefeat,a=this.actors[i];
   if(bossScene?.count&&!this.sceneState.finisher){
    const eligible=(a.read(0x54,2)||a.read(0xE4))&&this.match.remaining>0;
    this.held[i]=eligible?KINativeEyedolDefeatKI1.spacing(bossScene,a,this.context(i).fighterDistance):0;
   }
   if(this.offStage()||this.movementLocked())this.held[i]=0;
   this.held[i]&=attackInputMask;
   const sourceCPU=(this.training?this.trainingCPUs:this.cpus)[i],sourceWord=sourceCPU?.inputFrame===this.t?sourceCPU.inputWord:null;
   samples[i]=this.histories[i].push(this.held[i],sourceWord!==null&&(sourceWord&1023)===this.held[i]?(sourceWord>>>16)&attackInputMask:undefined);
   if(comboOpeners?.[i]&&this.held[i]&63&&!this.cpus[i]&&recording<0){
    const history=openerHistories[i]=new KINative.InputHistory();
    history.push(0);
    for(const word of comboOpeners[i])history.push(word&attackInputMask);
   }
   if(this.actors[i].santaTeleport||this.actors[i].santaSack||globalThis.KINativeSantaOrchid?.lock(this.actors[i]))this.held[i]=0;   // Santa Jago's teleport (native-santa-teleport.js) / sack (native-santa-sack.js): he stands still, but the history keeps the real input so follow-ups buffer
  }
  if(KINativeAirCapture.advance(this,samples))return;
  const state=this.match.before({training:this.training});
  // Ultimate: a combo never carries across READY. The source leaves the attacker's +8D set
  // through a bar break, and its breaker gate (op E8: reacting and attacker count >= 1) then let a fighter getting up
  // at the restart break with no hit landed. Both fighters start the resumed fight with no combo.
  if(state.kind==='fight')for(const a of this.actors.slice(0,2)){a.write(0x8D,1,0);a.comboDisplayCount=0;delete a.breakerAttack;}
  if(state.kind==='fight'&&this.sceneState.breakerContacts)this.sceneState.breakerContacts=[];
  if(!state.simulate){
   globalThis.KINative2013?.frozen(this);
   for(let i=0;i<2;i++)globalThis.KINativeSantaOrchid?.capture(this,i);
   // Controller recognition stays live during hitstop; animation and physics stay frozen.
   if(this.training||this.match.phase==='fight')for(let i=0;i<2;i++)try{
    if(this.actors[i].customFighter)continue;
    if(this.inputs[i].definition!==this.actors[i].definition)this.inputs[i]=new KINativeInputs(this.actors[i].definition);   // Spinal's morph
    // Ultimate KI2 humiliations (native-humiliation.js) take precedence over ordinary recognition.
    const command=globalThis.KINativeHumiliation?.recognize(this,i,this.context(i))||KINativeAirCapture.launcher(this,i,this.held[i],samples[i].pressed)||KINativeInputControl.tick(this.actors[i],this.actors[i^1],this.inputs[i],openerHistories[i]||this.histories[i],this.context(i));
    if(command?.modernBreaker){this.match.freeze=0;this.match.deferredFreeze=0;this.pending[i]=null;this.command(i,command);}else if(command)this.pending[i]={command,frame:this.t};
   }catch(error){this.errors[i]=String(error.message||error);}
   // The hit pause skips only the FIGHTER case of each game's actor loop (KI1 FightFrame 88002038: `if (88087AEC) goto
   // next actor` in the fighter case; KI2 8800352C / 88003D9C with 887F6FFC). Every other actor - projectiles, impact
   // explosions (KI1 types 20 / 21), flare ghosts, sparks - and KI2's particle pool keep running (board: KI1 Jago's
   // explosion script advances through the pause; KI2 impact particles decay from the first paused frame). Freezing
   // them delayed the explosion past its star-scatter frames. Hit detection stays with the fighters.
   if(!this.errors.some(Boolean)){this.projectiles.tick(i=>this.context(i));this.sparks.tick(this.vm,this.context(0));this.particles.trackers(this.actors);this.particles.tick(this.actors,this.t,this.actors.find(x=>x.definition.game===2)?.definition.image);}
   return;
  }
  // Ultimate: the fighters' own clock - frames they actually simulate (not hitstop / freezes). 3D model clips timed in ticks
  // (js/render/model-fighter.js timelines) follow it, so a multi-hit move's clip does not run ahead during its hit pauses.
  this.fighterT=(this.fighterT|0)+1;
  for(let i=0;i<2;i++)try{
   if((this.sceneState.flyPickup||this.sceneState.flyCarry)&&this.sceneState.finisher)continue;
   if(this.match.phase==='finisher'&&this.sceneState.victory?.early&&this.sceneState.victory.started[i])continue;   // posing winner: native-victory.js early()
   const a=this.actors[i],context=this.context(i);
   KINativeArtStream.tick(a);globalThis.KINativeArtStreamKI2?.tick(a,context);KINativeStatus.tick(a,context);KINativeStatus.healthWarning?.(a);KINativeContinuations.collect(a,samples[i].pressed);
   KINativePhysics.tween(a);KINativeInputControl.advance(a,context);KINativeGuardControl.tick(a);KINativeRecovery.advance(a,this.actors[i^1],{...context,pressed:samples[i].pressed});
   if(!this.training&&!(this.match.knockedOut[i]&&KINativeTeamFall.relay(this,i)))KINativeKnockout.tick(a,this.actors[i^1],context);
   // Source gravity/floor contact precede this frame's input and script commands.
   // In particular, floor contact uses -6.0 velocity for script landing tests.
   KINativePhysics.vertical(a);
   const bossFloor=this.sceneState.eyedolDefeat;
   // A ring-out faller skips the floor clamp. KI2 only drops its shadow (+95 bit 1, 880029C8). The KI1
   // 3D stages keep drawing the faller while 880168A0's camera follows it down (original board, test/out/ringout-ki1-board-vs-native.png).
   if(KINativeRingOutWorldKI2.falling(this,i)){if(this.sceneState.ringOut&&this.sceneState.ringOut.game!==1)a.write(0x95,1,a.read(0x95)|2);}
   else KINativePhysics.floor(a,bossFloor?.count?KINativeEyedolDefeatKI1.floor(bossFloor,i,bossFloor.fall&&bossFloor.owner===i?(a.read(0x0C,4)|0):0):0);
   const continuation=KINativeContinuations.tick(a,this.actors[i^1],context);
   if(!continuation)KINativeLocomotion.landing(a,context);
   if(a.ended){a.ended=false;a.script=0;a.timer=0;}
   // Source guard selection precedes button actions. Running it afterward can
   // overwrite a just-selected defensive action with an ordinary block pose.
   const forced=continuation||KINativeGrabs.pending(a,context);
   if(!forced&&this.combatEnabled)KINativeGuardControl.update(a,this.actors[i^1],this.held[i],this.context(i));
   const captureLauncher=forced||a.customFighter?null:KINativeAirCapture.launcher(this,i,this.held[i],samples[i].pressed);
   const tapMove=forced||openerHistories[i]||a.customFighter||captureLauncher||a.santaTeleport||a.santaSack||globalThis.KINativeHumiliation?.armed(this,i,context)?0:KINativeLocomotion.tap(a,this.histories[i]);
   if(tapMove){
    if(this.runMove(i,tapMove)&&i<2)this.acceptedComboInput[i]={move:tapMove,kind:'normal',directions:[],held:this.held[i]&0x3C0,buttons:samples[i].pressed&63,facing:a.read(0x24)<<24>>24,air:KINativeInputControl.stance(a,this.held[i])===3};
    a.write(0xF6,2,this.t);
   }
   else if(!forced&&!openerHistories[i]&&!captureLauncher&&!a.customAttack){
    if(!context.noJump&&!KINativeAirCapture.jumpCancel(this,i,this.held[i]))(a.customFighter?KINativeCustomFighter:KINativeLocomotion).jump(a,this.actors[i^1],this.held[i],context);
   }
   const queued=this.pending[i];this.pending[i]=null;
   if(i<2&&this.inputs[i].definition!==a.definition)this.inputs[i]=new KINativeInputs(a.definition);   // Spinal's morph
   const teleported=!forced&&!tapMove&&!captureLauncher&&(!!globalThis.KINativeSantaTeleport?.recognize(this,i,context)||!!globalThis.KINativeSantaSack?.recognize(this,i,context)||!!globalThis.KINativeSantaOrchid?.recognize(this,i,context));   // + Santa's sack (Back + QP)
   let command=forced||a.customFighter||tapMove||teleported?null:captureLauncher||(queued&&(queued.command.easyChain||queued.command.bossCombo||this.t-queued.frame<=8)?queued.command:globalThis.KINativeHumiliation?.recognize(this,i,context)||KINativeInputControl.tick(a,this.actors[i^1],this.inputs[i],openerHistories[i]||this.histories[i],context));
   if(a.customFighter)KINativeCustomFighter.input(this,i,context,forced);
   if(a.santaTeleport&&command){KINativeSantaTeleport.queue(this,i,command);command=null;}   // mid-teleport: held for when it ends
   if(a.santaSack)command=null;   // holding the sack: nothing else comes out
   const cpuInput=i<2&&(this.training?this.trainingCPUs:this.cpus)[i]?.inputFrame===this.t;
   this.command(i,command?.kind==='move'&&KINativeBreaker.isMove(a,command.move)&&(!a.read(0x54,2)||this.sceneState.ultra||this.sceneState.finisher||this.actors[i^1].breakerAttack?.kind==='finisher'||(cpuInput&&!KINativeBreaker.inCombo(this.actors[i^1]))||globalThis.KINative2013?.baited(a,this.actors[i^1],this.context(i)))?null:command);   // no breaker on an empty bar
   if(i<2&&a.crossFinisherKI2)KINativeCrossFinisherKI2.tick(a,this.context(i));
   if(!a.customLying&&(!a.customAttack||a.customAttack.airborne))this.vm.tick(a,1024,this.context(i));
   {const followUp=globalThis.KINativeSantaTeleport?.tick(this,i);if(followUp)this.command(i,followUp);}
   globalThis.KINativeSantaSack?.tick(this,i);globalThis.KINativeSantaOrchid?.tick(this,i);   // a follow-up buffered during the teleport starts as it ends
   if(a.arcadeAIMove){const move=a.arcadeAIMove;delete a.arcadeAIMove;if(!forced&&!context.movementLocked&&!context.roundTransition&&!context.finisher&&!context.ultraRunning){
    const comboStart=a.read(0x8D),sourceCPU=(this.training?this.trainingCPUs:this.cpus)[i],info=sourceCPU?.arcade?.moveCommands.get(move);
    if((!context.noPunch||(info?.mask&56)&&!(info.mask&7))&&(!(info?.kind==='breaker'||KINativeBreaker.isMove(a,move))||(KINativeBreaker.inCombo(this.actors[i^1])&&a.read(0x54,2)&&!this.sceneState.ultra&&!this.sceneState.finisher&&this.actors[i^1].breakerAttack?.kind!=='finisher'&&!globalThis.KINative2013?.baited(a,this.actors[i^1],this.context(i)))))if(this.runMove(i,move)){a.breakerAttack={comboStart,move,strength:KINativeBreaker.strength(info?.mask||0),kind:info?.kind||'manual',animation:a.read(0x34,2),frame:this.t};this.vm.tick(a,1024,this.context(i));}
   }}
   globalThis.KINativeHumiliation?.dance(a);   // a KI2 humiliation victim keeps its bank-195 dance
   // KI1 88003554: right after the script, a queued move (+BF, Spinal's morph table) starts at once
   // KI1 Cinder: his glow layer (+94) follows his animation whenever nothing else set it (board trace: walk 1, kick 4, idle 199)
   if(i<2&&a.definition.game===1&&a.read(0)===7&&!a.read(0x94))a.write(0x94,1,a.read(0x34));
   // KI1 fade (+97, per-frame update all.c ~1287): every 2nd frame 0x40..0x7F counts up to 0x5F (fade out), 0x80..0xBF down
   if(i<2&&a.definition.game===1){const v=a.read(0x97);if(v&&!(this.t&1)&&v!==0x5F&&v!==0xFF&&v!==0xC0)a.write(0x97,1,(v+((v<<24)>>30))&255);}
   // ... and its script runs in the same frame (FighterUpdate re-enters it; native-spinal-morph-ki1.js timeline parity)
   if(i<2&&a.definition.game===1&&a.read(0xBC)&&a.read(0xBF)){const move=a.read(0xBF);a.write(0xBF,1,0);KINativeMoves.start(a,move,this.context(i));this.vm.tick(a,1024,this.context(i));}
   const motionContext={...this.context(i),pressed:samples[i].pressed};
   KINativePhysics.knockback(a);KINativeLocomotion.step(a,this.held[i],motionContext);
   // A cross-game death already belongs to its finisher's result controller;
   // its final-KO picture must not reclassify a stomp as a stage ring-out.
   if(!a.finisherDeath&&!KINativeRingOutWorldKI2.detect(this,i))globalThis.KINativeRingOutWorldKI1?.detect(this,i);
   if(!this.offStage()&&!a.santaTeleport?.vanished&&!this.actors[i^1].santaTeleport?.vanished&&!a.customHeld&&!this.actors[i^1].customHeld&&!a.customThrough&&!this.actors[i^1].customThrough)KINativeBodies.push(a,this.actors[i^1],{...motionContext,wallDistance:motionContext.fighterDistance,finisherType:this.sceneState.finisher});
   const bossScene=this.sceneState.eyedolDefeat;
   if(bossScene?.count&&bossScene.owner===i){
    bossScene.seed=this.seed;
    KINativeEyedolDefeatKI1.step(a,bossScene,{...this.context(i),data:this.eyedolDefeatData,count:this.t*33333,endMusic:this.options.eyedolEndMusic??0,   // sceneState.endMusic is a music-state code, not a sound id (it played the Glacius theme)
    allocateParticle:this.options.allocateEyedolParticle});
    this.seed=bossScene.seed;
    const n=bossScene.count;
    if(n<161&&(n&15)===2||n>=161&&n<225&&!(n&15))a.events.push(Object.freeze({kind:'eyedol-defeat-shake',game:1,pattern:bossScene.shake,ticks:bossScene.shakeTimer||28}));
    if(n===240)this.sceneState.eyedolDimming={...bossScene.flash}; // presentation policy may suppress this
    if(n===272)bossScene.resultFrame=this.t;
    if(!this.training)this.match.phase='finisher';
   }
   // KI1 fighter update tail (FightFrame 88002038 etc.): the +C4 hit flare spawns its type-1A ghosts (native-hit-flare-ki1.js)
   const ghost=globalThis.KINativeHitFlareKI1?.tick(a,i,this.t);if(ghost)this.projectiles.add(ghost);
   // KI1 shadow trail (+F9, FightFrame 88002038): grey frozen copies while a shadow move / Ultra done with pips runs (native-shadow-trail-ki1.js)
   globalThis.KINativeShadowTrailKI1?.tick(a,this.t);
   if(i<2&&a.cueMove!==undefined){
    const animation=a.read(0x34,2),frame=a.frame,pose=animation*256+frame;
    if(pose!==a.cuePose){
     a.cuePose=pose;
     if(frame>0)this.options.onFighterCue(i,a.cueMove,'frame',animation,frame);
    }
   }
   this.emit(a.events);a.events.length=0;
  }catch(error){this.errors[i]=String(error.message||error);}
  if(this.errors.some(Boolean))return;
  this.bodies({push:false});
  // Ultimate: Kim Wu's dragon shrine on the KI2 Dojo (native-shrine-ki2.js); impacts only while the fight runs
  if(this.options.shrine&&globalThis.KINativeShrineKI2&&!['finish','over'].includes(this.match.phase)){const shrine=this.sceneState.shrine||(this.sceneState.shrine=KINativeShrineKI2.create());
   if(KINativeShrineKI2.update(shrine,this.actors.slice(0,2).map(a=>({x:a.read(4,4)|0,z:a.read(8,4)|0,reacting:!!(a.read(0x2c)&16)}))))this.emit([{kind:'stage-shrine-hit',hits:shrine.hits}]);}
  const ultraSide=this.sceneState.ultraSide,ultraActor=this.actors[ultraSide];
  const bossUltra=this.sceneState.ultra===1&&ultraActor?.definition.type===11&&
    (ultraActor.definition.game===1&&this.sceneState.ultraMove===45||ultraActor.definition.game===2&&this.sceneState.ultraMove===131);
  if(bossUltra){
   const victim=this.actors[ultraSide^1];
   const dx=(victim.read(4,4)|0)-(ultraActor.read(4,4)|0),dz=(victim.read(8,4)|0)-(ultraActor.read(8,4)|0);
   const distance=Math.hypot(dx,dz);
   const drift=this.sceneState.bossUltraDrift??={x:distance?dx/distance:ultraActor.read(0x24)&128?-1:1,z:distance?dz/distance:0};
   const project=a=>(a.read(4,4)|0)*drift.x+(a.read(8,4)|0)*drift.z;
   const step=(a,n)=>{
    a.write(4,4,(a.read(4,4)|0)+Math.round(n*drift.x));
    a.write(8,4,(a.read(8,4)|0)+Math.round(n*drift.z));
   };
   const front=project(victim),rear=project(ultraActor),lastFront=drift.front??front,lastRear=drift.rear??rear;
   // Carry momentum down the line of the attack. Damp hit recoil without reversing either fighter.
   const lead=Math.min(2*256,Math.max(256,front-lastFront));
   const advance=Math.min(6*256,Math.max(256,(lastFront-lastRear-29*256)/5));
   step(ultraActor,lastRear+advance-rear);
   step(victim,Math.max(lastFront+lead,lastRear+advance+29*256)-front);
   victim.write(0xA4,1,0);
   if(!this.sceneState.bossUltraUppercut){
    victim.write(0x0C,4,ultraActor.read(0x0C,4));victim.write(0x98,4,0);
   }
  }else if(this.sceneState.bossUltraDrift){delete this.sceneState.bossUltraDrift;delete this.sceneState.bossUltraUppercut;}
  if(this.options.arena&&!this.trainingWalls&&!this.offStage())KINativeCamera.constrain(this.options.arena,this.actors);   // the dojo stage (training or match): its own walls + camera
  // KI2 3D stages (8800FBE0, per fighter before its wall clamp): the fighters' line may not lean more than about 32 deg -
  // z stays within (160*|dx|)>>8 of the other fighter's z (8800FC0C..FCCC) - except on the Sky Stage (+5706 == 9). Without
  // it the line turned without limit, and on Harbour, Gargos' Lair and City Streets the fighters walked into corners the
  // arcade camera never sees.
  if(this.leanLimited())for(let i=0;i<2;i++){
   const a=this.actors[i],o=this.actors[i^1],slope=(160*Math.abs((o.read(4,4)|0)-(a.read(4,4)|0)))>>8,oz=o.read(8,4)|0,z=a.read(8,4)|0,nz=Math.max(oz-slope,Math.min(oz+slope,z));if(nz!==z)a.write(8,4,nz);}
  // 3D stages: the arcade's own walking limits along the native line (catalog 'walls', tools/probe-stage3d-walls.js)
  if(this.options.walls&&!this.trainingWalls&&!this.offStage())for(const a of this.actors.slice(0,2)){const x=a.read(4,4)|0,lo=this.options.walls[0]*256,hi=this.options.walls[1]*256,next=Math.max(lo,Math.min(hi,x));if(next!==x)a.write(4,4,next);if(this.options.arenaKind===6){const z=a.read(8,4)|0,band=KI2_STAGE_Z[this.options.stageN],edge=Math.max(-lo,hi),nz=band?Math.max(band[0]*256-512,Math.min(band[1]*256+512,z)):Math.max(-edge,Math.min(edge,z));if(nz!==z)a.write(8,4,nz);}if(this.options.arena?.bridge&&(x<=lo||x>=hi))a.write(0xDE,1,21);}
  if(!this.options.arena&&!this.offStage())for(const a of this.actors.slice(0,2))
   a.write(4,4,Math.max(-210*256,Math.min(210*256,a.read(4,4)|0)));
  if(bossUltra){
   const drift=this.sceneState.bossUltraDrift,victim=this.actors[ultraSide^1];
   const front=(victim.read(4,4)|0)*drift.x+(victim.read(8,4)|0)*drift.z;
   const rear=(ultraActor.read(4,4)|0)*drift.x+(ultraActor.read(8,4)|0)*drift.z;
   // When the defender reaches the wall, leave room in front of the attacker for the projectiles.
   const brake=Math.max(0,Math.min(rear-(drift.rear??rear),rear-front+29*256));
   ultraActor.write(4,4,(ultraActor.read(4,4)|0)-Math.round(brake*drift.x));
   ultraActor.write(8,4,(ultraActor.read(8,4)|0)-Math.round(brake*drift.z));
  }
  // 3D stages (kind 6): +68 is the fighter's projected screen x, as in the arcade, not world x. Once the fighters' line
  // turns, world x no longer says who is on the left, and the side tests that read +68 (jump toward / away, guard, back
  // walk, chain range, hit side) disagreed with the screen after a crossup. screenLine places other actors on that line.
  this.screenLine=this.options.arenaKind===6?KINativeWorld.screenLine(this.actors,this.options.steadyScreen?this.steadyScreen():this.options.screenX?.()):null;
  this.actors.slice(0,2).forEach((a,i)=>{
   a.write(0x68,4,this.screenLine?this.screenLine.at(i):a.read(4,4));
   if(!this.options.manualFacing&&!(a.read(0x2C)&6)&&!a.read(0x98,4)){
    const delta=this.screenLine?this.screenLine.at(i^1)-this.screenLine.at(i):(this.actors[i^1].read(4,4)|0)-(a.read(4,4)|0);
    if(delta)a.write(0x24,1,delta>0?2:-2);
   }
  });
  if(bossUltra){
   const drift=this.sceneState.bossUltraDrift,victim=this.actors[ultraSide^1];
   drift.rear=(ultraActor.read(4,4)|0)*drift.x+(ultraActor.read(8,4)|0)*drift.z;
   drift.front=(victim.read(4,4)|0)*drift.x+(victim.read(8,4)|0)*drift.z;
  }
  globalThis.KINativeLaunch?.step(this);   // editor option: a launched finisher victim flies up and off screen
  this.projectiles.tick(i=>this.context(i));
  if(this.screenLine)for(let i=2;i<this.actors.length;i++){const p=this.actors[i];if(p?.read(0))p.write(0x68,4,this.screenLine.point(p.read(4,4)|0,p.read(8,4)|0));}   // projectiles on the same screen line
  if(this.errors.some(Boolean))return;
  // HitDetect 88010xxx: the combo-award contact flag expires before hit detection.
  if(this.sceneState.comboAwardTimer)this.sceneState.comboAwardTimer--;
  let impactBurst=this.sceneState.comboAwardTimer?this.sceneState.comboAwardSide:0;
  if(this.options.customFighters?.some(Boolean))KINativeCustomFighter.advance(this);
  if(this.combatEnabled)try{
   const eyedolGolf=this.sceneState.finisher&&this.sceneState.eyedolGolfHits>=2;
   const authoredComboSide=bossUltra?ultraSide:eyedolGolf?this.sceneState.finisherWinner:
    this.actors.slice(0,2).findIndex((a,side)=>a.definition.game===2&&a.definition.type===11&&
     (a.read(-0x180)===130||a.read(-0x180)===129&&this.context(side).fighterDistance<=80*256&&
      (this.actors[side^1].read(0x98,4)|0)<=0x400));
   const cueMoves=this.options.onFighterCue?this.actors.map(actor=>actor?.customFighter?actor.customFrame?.phase?.soundAction:actor?.cueMove):null;
   const hits=this.combat.step(this.pool,this.actors,{...this.options.modifiers,zeroHealthCombos:!!this.options.zeroHealthCombos,ki2SlowMo:this.options.ki2SlowMo!==false,customShots:this.customShots,screenLine:this.screenLine,trainingParry:this.training?this.trainers.findIndex(trainer=>trainer.mode==='parry'):-1,cpuSides:this.players.map(p=>!!p?.cpu),normalBossSides:this.players.map(p=>!!p?.normalBoss),arenaKind:this.options.arenaKind,fixedLine:!!this.options.fixedLine,airCaptures:KINativeAirCapture.available(this),particles:this.particles,held:this.held,crossPlay:this.definitions[0].game!==this.definitions[1].game,sceneState:this.sceneState,grabActive:!!this.sceneState.grabOwner,noKO:!!this.sceneState.noKO||(this.training&&this.trainingOptions.refillHealth),ultra:!!this.sceneState.ultra,finisher:!!this.sceneState.finisher,authoredComboSide,forceExpiredContact:!!this.sceneState.forceContact||this.sceneState.ultra===1,cameraDirection:this.context(0).cameraDirection,count:this.t*33333,onUnsupported:(contact,error)=>{this.errors[contact.victimIndex]=String(error.message||error);}});
   for(const hit of hits)if(hit.sack)this.projectiles.remove(hit.contact.actorIndex);   // swallowed by Santa's sack (native-santa-sack.js)
   for(const hit of hits)if(hit.chipOnly){
    if(hit.contact.customShot){
     const shot=hit.contact.customShot,source=this.actors[hit.contact.ownerIndex];
     this.particles.burst(source.definition.image,{x:shot.x,z:shot.z,y:shot.y,ramps:[0,0],speed:0x680,vx:0,vz:0,impact:true});
    }else if(this.actors[hit.contact.actorIndex]?.read(0))this.projectiles.explodeRound(hit.contact.actorIndex,this.context(hit.contact.actorIndex));
   }
   for(const hit of hits)if(hit.tank)this.projectiles.explodeRound(hit.contact.actorIndex,this.context(hit.contact.actorIndex));   // tanked by Eyedol's gallop (native-projectile-rules.js)
   for(const hit of hits){
    if(cueMoves&&(hit.damage||hit.contact.customAttack)&&hit.accepted&&!hit.absorbed&&!hit.parried){
     const {ownerIndex,actorIndex,customShot}=hit.contact,move=customShot?.spec.soundAction??cueMoves[actorIndex];
     if(ownerIndex<2&&move!==undefined)this.options.onFighterCue(ownerIndex,move,'contact',hit.blocked?'block':'hit');
    }
    if(!hit.damage)continue;
    if(bossUltra&&this.sceneState.ultraMove===131&&hit.contact.actorIndex===ultraSide&&ultraActor.read(0x34,2)===67)this.sceneState.bossUltraUppercut=true;
    this.stats?.hit(hit,this);
    if(hit.chipOnly)continue;
    if(!hit.blocked&&!hit.absorbed){const source=this.actors[hit.contact.ownerIndex];if(this.options.modifiers?.easyCombos)source.easyComboContact=source.customAttack??source.breakerAttack;(this.sceneState.breakerContacts||=[])[hit.contact.victimIndex]={attacker:source,move:source.breakerAttack?.move,frame:this.t,continued:hit.tracking?.continued};}
    const attacker=this.actors[hit.contact.actorIndex],owner=this.actors[hit.contact.ownerIndex],victim=this.actors[hit.contact.victimIndex];
    if(!hit.blocked&&!hit.absorbed&&hit.contact.ownerIndex<2){
     const side=hit.contact.ownerIndex,accepted=this.acceptedComboInput[side],route=this.comboInputs[side];
     if(accepted&&accepted.buttons&&accepted.move===owner.read(owner.definition.game===2?-0x180:0x1E)&&route.at(-1)!==accepted){
      this.comboInputs[side]=hit.tracking?.continued?[...route,accepted].slice(-20):[accepted];
     }else if(!hit.tracking?.continued&&route.at(-1)!==accepted){
      this.comboInputs[side]=[];
     }
    }
    if(!hit.blocked&&!hit.absorbed)this.sceneState.ringOutSelectedSide=hit.ringOut?hit.contact.victimIndex:null;   // see native-combat ringOut
    if(!hit.blocked&&!hit.absorbed)KINativeCrossFinisherKI2.attach(victim,attacker,hit.reaction,this.context(hit.contact.victimIndex));
    const bossScene=this.sceneState.eyedolDefeat;
    if(bossScene&&!this.sceneState.ultra&&!this.sceneState.finisher&&(victim.read(0xE4)||victim.read(0x91))&&hit.damage.rawAfter<0&&!hit.blocked&&!hit.absorbed&&victim.read(0x8F)&&this.players[hit.contact.victimIndex]?.cpu){
     // arcade 88009EB4 (record +6 > 2): no hit reaction, he stays in his Danger dizzy at the scene's rising animation rate
     // (+40 / +42 = 0x60, +42 += 4 a tick). Ultimate uses that for every finishing blow (user report: never the knockdown).
     const dizzyRate=victim.read(0x40,4);if(victim.definition.game===1&&victim.read(0)===11){KINativeReactions.start(victim,46,attacker);if(!(victim.read(0x98,4)|0))victim.write(0x10,4,0);}
     KINativeEyedolDefeatKI1.contact(victim,hit.record,bossScene,{side:hit.contact.victimIndex,cpuControlled:true,standing:true});
     if(!bossScene.count){victim.write(0x40,4,dizzyRate);}
     if(bossScene.count&&!this.training)this.match.phase='finisher';
    }
    const gargos=this.sceneState.gargosDefeat,gi=hit.contact.victimIndex;
    // HitDetect 88011CB4: any 0 hp hit on him on his last bar outside a finisher (FinisherActive; an Ultra does not stop it), +(-1E0) != 1
    if(gargos&&!gargos.count&&!this.sceneState.finisher&&!hit.blocked&&!hit.absorbed&&!victim.read(0x54,2)&&victim.read(0x8F)&&victim.read(-0x1E0)!==1&&gi<2&&KINativeGargosDefeatKI2.eligible(this,gi)){
     KINativeGargosDefeatKI2.begin(this,gi,hit.contact.ownerIndex<2?hit.contact.ownerIndex:gi^1);if(!this.training)this.match.phase='finisher';
    }
    const projectileHit=hit.contact.actorIndex>1,attackRecord=owner.breakerAttack,strength=!projectileHit&&attackRecord&&attackRecord.move===(owner.definition.game===2?owner.read(-0x180):owner.read(0x1E))?attackRecord.strength:null;   // Q/M/F 0/1/2 (hit colors by strength)
    const particleStrength=strength??(hit.damage.damage<0x500?0:hit.damage.damage<0xA00?1:2);
    if(projectileHit)attacker.hitStrength=particleStrength;
    const visual=KINativeHitEffects.create(attacker,owner,victim,hit.record,{ownerIndex:hit.contact.ownerIndex,blocked:hit.blocked,burst:impactBurst,cameraDirection:this.context(0).cameraDirection,ramp:this.sceneState.effectRamp??(hit.blocked?1:0)});if(visual){visual.hitStrength=particleStrength;this.projectiles.add(visual);this.startHitShake(attacker.definition,hit.record[0x18]>>5);if(attacker.definition.game===2&&impactBurst)this.shakeTicks=28;}if(attacker.definition.game===2)impactBurst=0;
    this.options.onImpact?.({frame:this.t,game:attacker.definition.game,owner:hit.contact.ownerIndex,victim:gi,projectile:projectileHit,type:owner.definition.type,cls:projectileHit?attacker.read(0x8A):0,strength,particleStrength,damage:!hit.blocked&&!hit.absorbed&&!hit.parried?hit.damage.damage:0,blocked:!!hit.blocked,x:victim.read(4,4)|0,z:victim.read(8,4)|0,y:(victim.read(12,4)|0)+40*256,floor:victim.read(0xA0,4)|0});
    const sounds=[];
    // Hit sparks / blood (KI1 hit code 8800A388, KI2 88012348: emitter record[0x0B], row record[9], at the victim)
    if(hit.record[0xB])this.sparks.emit(attacker.definition.image,victim,hit.contact.victimIndex,hit.record[0xB],hit.record[9],{hits:attacker.read(0x8D),direction:this.context(0).cameraDirection});
    for(const [speaker,side,group]of [[victim,hit.contact.victimIndex,hit.record[8]],[attacker,hit.contact.ownerIndex,hit.record[0x12]]]){
     if(speaker.customFighter)continue;
     const samples=speaker.definition.soundGroup(group);
     if(samples.length)sounds.push({kind:'character-sound',game:speaker.definition.game,side,group,samples});
    }
    this.emit(sounds);
    if(attacker.definition.game===2)KINativeMeter.apply(owner,victim,hit.record,{sourceMode:!!this.sceneState.superMode});
    else if(victim.definition.game===2)KINativeMeter.crossDefense(victim,hit.damage.damage);
    this.sceneState.forceContact=0;this.lastHit='P'+(hit.contact.ownerIndex+1)+' to P'+(hit.contact.victimIndex+1)+' · '+(hit.damage.damage/256).toFixed(2)+' damage';this.match.hitstop(hit.hitStop,{deferred:true}); // KI1 88000964 / KI2 8800110C: pending pause transfers after the next simulation frame.
    KINativeAirCapture.contact(this,hit);globalThis.KINativeSantaOrchid?.contact(this,hit);
    if(attacker.authoredUltraBreath){
     attacker.ultraBreathHits=(attacker.ultraBreathHits||0)+1;
     if(attacker.ultraBreathHits>=7)this.projectiles.remove(hit.contact.actorIndex);
    }
   }
  }catch(error){this.errors[0]=this.errors[1]=String(error.message||error);}
  else {this.pool.tick();for(const a of this.actors.slice(0,2))delete a.propContactActive;}
  if(this.options.modifiers?.autoRally)for(const a of this.actors.slice(0,2)){
   if(a.rallyTimer&&a.read(0xE4)&&!this.sceneState.finisher&&!this.sceneState.ultra&&!--a.rallyTimer)KINativeRecovery.revive(a,true);
  }
  for(const timer of ['comboTextTimer','dangerTimer'])if(this.sceneState[timer])this.sceneState[timer]--;
  KINativeScreenEffects.tick(this.sceneState);
  this.sparks.tick(this.vm,this.context(0));this.particles.trackers(this.actors);this.particles.tick(this.actors,this.t,this.actors.find(x=>x.definition.game===2)?.definition.image);
  this.stats?.tick(this.actors,!this.training&&['finish','over'].includes(this.match.phase),this);
  this.auras.tick(this);globalThis.KINativeBatsKI1?.seed(this);   // Cinder's embers, Glacius' cloud, Sabrewulf's bats
  for(const actor of this.actors.slice(0,2))globalThis.KIAnimationEdits?.tick(actor);
  // KI1 screen splat (OPP_8070): red flash 0x1F and shake table 4 (12 offsets, every 4th frame) on impact
  if(KINativeStageFall.tick(this.sceneState,this.actors,this.t)){KINativeScreenEffects.setPulse(this.sceneState,0x1F);this.shakeTicks=48;}
  if(this.sceneState.gargosDefeat?.count&&!this.training&&!this.sceneState.ringOut)return;   // the Gargos scene ends the match itself
  const bossResult=this.sceneState.eyedolDefeat;
  if(bossResult?.count){
   if(bossResult.resultFrame!==undefined&&this.t>bossResult.resultFrame&&bossResult.matchEndTimer>0&&!--bossResult.matchEndTimer){
    const winner=bossResult.owner^1,event=this.match.finish(winner,'boss-defeat');this.match.phase='over';this.match.wait=0;
    bossResult.complete=true;if(this.options.onMatchEvent)this.options.onMatchEvent(event);
   }
   if(!this.training)return; // no ordinary KO/timeout result may preempt the boss scene
  }
  if(KINativeTeamFall.advance(this))return;
  if(KINativeRingOutWorldKI2.advance(this)||globalThis.KINativeRingOutWorldKI1?.advance(this))return;
  globalThis.KIGargosFinishers?.tick(this);   // Ultimate Gargos No Mercies end with his move
  KINativeFinisherState.voice(this);
  if(this.sceneState.finisherEnding&&KINativeFinisherState.advance(this))return;
  if(this.training){
   this.refillTrainingMeter();
   // Training never ends the round: KI2's final-KO slow motion (native-final-ko.js) and the Ultra flag left by an Ultra
   // or a final hit would stay on, the game at half speed (and Refill Health held off), until a reset (1.0.3, player
   // report). Once no combo or finisher has run for 3 s, put the clocks back. The Danger test re-arms on its own.
   const sc=this.sceneState;
   if((sc.koSlowMotion||sc.ultra)&&sc.finalKO&&this.trainingOptions.dangerSide===undefined&&!sc.finisher&&!sc.finisherEnding&&!this.actors.slice(0,2).some(a=>a.read(0x8D)>=2)){   // combo counter, not inCombo(): an Ultra leaves a stale breakerAttack
    if((this.trainingKOSettle=(this.trainingKOSettle|0)+1)>=180){this.trainingKOSettle=0;KINativeFinalKO.reset(sc.finalKO,this.actors,sc);sc.ultra=false;}
   }else this.trainingKOSettle=0;
   if(this.trainingOptions.refillHealth&&!this.sceneState.ultra&&!this.sceneState.finisher&&this.actors.slice(0,2).every(a=>!(a.read(0x2C)&16)&&(!(a.read(0x2C)&4)||a.read(0x91))))for(const actor of this.actors.slice(0,2)){
    actor.write(0x54,2,0x7800);actor.write(0x92,2,0);
    // Auto-refill starts a fresh training attempt, including the stun budget.
    // Let a stunned dummy use its own get-up script instead of remaining in
    // a dizzy loop after its combo budget has been reset. Match is untouched.
    if(actor.read(0x91)&&!actor.read(0xE4)){
     actor.write(0x91,1,0);actor.write(0xDF,1,0);actor.write(0xDD,1,0);actor.write(0xA5,1,0);
     actor.script=actor.definition.image.u32((actor.definition.game===1?0x88033C6C:0x8802FE4C)+actor.definition.type*4);actor.timer=0;
    }
   }
  }
  KINativeTeamFall.track(this);   // an Ultra's victim, too, falls and lands before the result
  if(!this.training&&!this.sceneState.finisher&&!(this.options.teamRemaining&&this.sceneState.ultra===1)){const clock=this.match.remaining,event=this.match.after(this.actors,{holdClock:!!this.sceneState.ultra||!!this.options.modifiers?.blitzFrozenClock,players:this.players,teamRemaining:this.options.teamRemaining,landed:i=>KINativeTeamFall.landed(this,i)});   /* Blitz Frozen Clock */if(this.match.remaining<clock)this.sceneState.recordTicks=(this.sceneState.recordTicks||0)+1;if(event&&this.options.onMatchEvent)this.options.onMatchEvent(event);}
 }
}
// KI2 3D stages (not the Sky Stage) limit how far the fighters' line leans into the screen (step)
World.prototype.leanLimited=function(){return this.options.arenaKind===6&&!!KI2_STAGE_Z[this.options.stageN]&&this.options.stageN!==9&&!this.trainingWalls&&!this.offStage();};
// 3D stages: the fighters' projected screen x (24.8 view pixels; last frame's stage projection) as +68, and any other
// actor's +68 placed along the fighters' line between them (projectiles fly along that line)
// Netplay (options.steadyScreen): the screen x must come from the simulation, not from the stage camera, which is drawn
// at a different moment on each side (and for every rollback replay). A camera that keeps square to the fighters' line:
// the view axis turns with the line while they circle, and holds when they pass through each other (a crossup swaps
// them on screen). The axis lives in the world, so checkpoints and replays carry it.
World.prototype.steadyScreen=function(){
 const [a,b]=this.actors,ax=a.read(4,4)|0,az=a.read(8,4)|0,dx=(b.read(4,4)|0)-ax,dz=(b.read(8,4)|0)-az,axis=this.screenAxis||(this.screenAxis={x:1,z:0});
 const length=Math.sqrt(dx*dx+dz*dz);
 if(length>=16*256){let x=dx/length,z=dz/length;if(x*axis.x+z*axis.z<0){x=-x;z=-z;}axis.x=x;axis.z=z;}
 const cx=ax+dx/2,cz=az+dz/2,at=(x,z)=>Math.round(cx+(x-cx)*axis.x+(z-cz)*axis.z)/256;
 return [at(ax,az),at(ax+dx,az+dz)];
};
World.screenLine=function(actors,screen){
 if(!screen||!Number.isFinite(screen[0])||!Number.isFinite(screen[1]))return null;
 const s=screen.map(v=>Math.round(v*256)|0),[a,b]=actors,x0=a.read(4,4)|0,z0=a.read(8,4)|0,dx=(b.read(4,4)|0)-x0,dz=(b.read(8,4)|0)-z0,L=dx*dx+dz*dz;
 return {at:i=>s[i],point:(x,z)=>L<65536*16?(s[0]+s[1])>>1:Math.round(s[0]+(s[1]-s[0])*(((x-x0)*dx+(z-z0)*dz)/L))|0};
};
globalThis.KINativeWorld=World;
})();
