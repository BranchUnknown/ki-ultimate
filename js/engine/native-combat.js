// Shared native combat coordinator. Source dialects supply data/rules; victim scripts remain local.
(function(){
 'use strict';
 class Combat {
  constructor(){this.frame=0;this.lastAcceptedSlot=null;this.contacts=new KINativeCollision.Collision();}
  step(pool,actors,context={}){
   this.frame++;this.projectileLanded=false;
   const contacts=this.contacts.collect(pool,actors,context),results=[];
   for(let index=0;index<2;index++){   // a custom move whose hits stand on the opponent or reach farther than the collision looks (native-ki2013.js)
    const far=globalThis.KINative2013?.onOpponent(actors,index);
    if(far&&!contacts.some(contact=>contact.customAttack===far.customAttack&&contact.range===far.range))contacts.push(far);
   }
   let burstShots;
   for(const contact of contacts){
    const shot=contact.customShot??contact.actorIndex;
    if(burstShots?.has(shot))continue;
    try {
     const result=this.resolve(pool,actors,contact,{...context,contacts});
     if(result)results.push(result);
     if(result?.chipOnly)(burstShots??=new Set()).add(shot);
    }
    catch(error){if(!context.onUnsupported)throw error;context.onUnsupported(contact,error);}
   }
   return results;
  }
  resolve(pool,actors,contact,context={}){
   const attacker=actors[contact.actorIndex],victim=actors[contact.victimIndex],game=attacker.definition.game;
   if(victim.read(3)||victim.read(0xA4)||victim.santaTeleport?.vanished)return null;   // Santa Jago mid-teleport: gone
   // Ultimate projectile rules (native-projectile-rules.js): Gargos's Overhead Slam passes shots, Eyedol's gallop tanks them
   {const rule=globalThis.KINativeProjectileRules?.contact(attacker,victim);
    if(rule==='pass')return null;
    if(rule==='tank'){pool.bytes[contact.slot*12+2]=0;return Object.freeze({accepted:false,absorbed:true,tank:true,contact});}}
   if(globalThis.KINativeSantaSack?.swallow(attacker,victim,contact,pool))return Object.freeze({accepted:false,absorbed:true,sack:true,contact});   // into Santa's sack: no damage, no meter
   // Ultimate: a shot passes through a fighter whose bar is empty (+54 = 0) once they are on the
   // ground (+98 height 0), going down or lying there. It used to restart their hit reaction there and snap them upright.
   // An airborne falling fighter can still be hit (juggles). Danger stays hittable, for finishers and the finishing blow:
   // KI1 88002D84 entered (dangerEntered, any reaction), or KI2's stand (+E4 set, no longer reacting +2C bit 4). Every
   // hit of a running finisher lands, and so does every hit of a running Ultra (the victim's bar is already empty
   // there: KI1 Fulgore's Ultra ends on eye lasers, which flew through and dropped the combo).
   if(attacker.read(0)===18&&contact.victimIndex<2&&!victim.read(0x54,2)&&(victim.read(0x98,4)|0)<=0&&!victim.dangerEntered&&!context.sceneState?.finisher&&!context.sceneState?.ultra&&!victim.finisherDeath&&((victim.read(0x2C)&16)||!victim.read(0xE4)))return null;
   if(!context.sceneState?.finisher&&!context.sceneState?.ultra)globalThis.KINative2013?.woken(victim,actors[contact.ownerIndex]);   // touched as he gets up (native-ki2013.js)
   const tracking={continued:!!(victim.read(0x2D)||(victim.read(0x2C)&16)||(game===2&&victim.read(-0x181))),air:!!victim.read(0x98,4)};
   // KI1 HitDetect (88009224 / 8800934C) puts projectiles through the same attack-class (+8A, zero = no attack) and
   // priority tests as fighters before its projectile branch (88009368). Cinder's Inferno column clears +8A between
   // its hit frames; without the test its long-lived box kept landing a hit every 4 frames.
   // a move whose hits differ (an ender of a higher level): each has its own damage and reaction
   // (versus: what it does to a fighter from its own game)
   const own=contact.customAttack?.move.strikes?.[contact.range]??contact.customAttack?.move,rival=victim.customFighter?.modern&&own?.versus,strike=rival&&contact.range<own.active?.length-1&&rival.first||rival||own;
   const thrower=contact.customShot?.attack?.move,volley=victim.customFighter?.modern&&thrower?.versus?.hit&&globalThis.KINative2013?.shotHit(thrower,contact.customShot.spec);
   const custom=volley?{move:{...contact.customShot.spec,hit:volley},landed:contact.customAttack.landed}:strike&&strike!==contact.customAttack.move?{move:strike,landed:contact.customAttack.landed}:contact.customAttack;
   // Standalone fighters can reach a falling victim that KI2 fighters cannot, so the cost knockdown alone never ended their
   // combos. Once a custom hit has been turned into that knockdown (cap 1), one more custom hit may catch the falling victim
   // and slams them to the ground (cap 2); after that custom hits miss until the victim recovers (cost reset).
   // A move with ignoresComboCap (a projectile uses its thrower's move) still lands; one with juggleEnd leaves the victim
   // unhittable by custom hits until they are back on the ground.
   if(victim.read(0x90)<101)victim.customComboCap=0;
   const customMove=victim.customFighter?.modern&&thrower?.versus||(thrower??custom?.move);
   const meterBefore=victim.read(0x90),wasAirborne=!!victim.read(0x98,4);
   // KI (2013) rules (native-ki2013.js): invincible frames, flip-outs, held opponents
   const modern=globalThis.KINative2013,modernProjectile=contact.actorIndex>1||!!contact.customShot;
   if(modern?.untouchable(victim,attacker,customMove,modernProjectile)&&!context.sceneState?.finisher&&!context.sceneState?.ultra)return null;
   if(victim.customJuggleLock&&!victim.read(0x98,4)&&this.frame>victim.customJuggleLock)victim.customJuggleLock=0;
   if(custom&&victim.customJuggleLock&&!context.infiniteJuggles)return null;
   if(custom&&customMove?.juggleEnd)victim.customJuggleLock=this.frame+2;
   let slam=false;
   if(custom&&victim.customComboCap&&!context.infiniteJuggles&&!customMove?.ignoresComboCap){
    if(victim.customComboCap>=2||!victim.read(0x98,4))return null;
    victim.customComboCap=2;slam=true;
   }
   const airCapture=!custom&&!!context.airCaptures&&KINativeAirCapture.eligible(actors,contact);
   if(!custom&&!airCapture&&contact.actorIndex!==context.authoredComboSide&&(attacker.read(0)!==18||game===1)&&!context.sceneState?.forceContact){
    if(game===2&&!KINativePriority.reciprocal(contact,context.contacts||[contact],actors))return null;
    if(!KINativePriority['ki'+game](attacker,victim,contact,pool,{frame:this.frame,lastAcceptedSlot:this.lastAcceptedSlot}))return null;
   }
   const state={lastAcceptedSlot:this.lastAcceptedSlot,grabActive:!!context.grabActive,projectilesDisabled:!!context.projectilesDisabled};
   let accepted;
   if(custom){
    // A KI2 strike record supplies the shared reaction and impact fields: a standard grounded strike, or the move's
    // own choice (move.hit.record: a heavier stun, a knockdown or a launch from the base fighter's table).
    const record=attacker.definition.hitRecord(custom.move.hit?.record??10).slice();
    record[1]=Math.min(255,custom.move.damage+(modern?.active(attacker)&&custom.move.instinctDamage||0));
    record[0x15]&=127;
    record[0x17]&=127;
    record[0x22]&=15;
    custom.landed.add(contact.range);if(contact.customAttack)contact.customAttack.guarded=false;
    if(contact.customShot){contact.customShot.hit=true;contact.customShot.spent=!custom.move.pierce;}
    accepted={accepted:true,owner:attacker,record};
   }else{
    // KI2 HitDetect (88010274): once a projectile's hit has been resolved this frame (887FEA88 = 12, set at 88012704
    // and cleared at the start of each pass), every other projectile contact waits for a later frame (88010D5C). KI2
    // Fulgore's Eye Laser beam and a following projectile (F D DF F + MP) both touching on one frame: the second hit
    // landed at once, after the first had already ended the victim's combo state for that frame, and restarted the
    // combo count at 1. KI1 has no such rule.
    if(game===2&&attacker.read(0)===0x12&&this.projectileLanded)return null;
    accepted=KINativeContact.accept(pool,contact,actors,state);
   }
   this.lastAcceptedSlot=state.lastAcceptedSlot;
   if(context.sceneState&&!state.grabActive)context.sceneState.grabOwner=0;
   if(!accepted.accepted)return accepted;
   if(game===2&&!custom&&attacker.read(0)===0x12)this.projectileLanded=true;
   const owner=accepted.owner;let record=accepted.record;
   if(modern&&contact.victimIndex<2&&!context.sceneState?.finisher&&!context.sceneState?.ultra){
    const shield=modern.shield(victim,record);
    if(shield)return Object.freeze({accepted:false,absorbed:true,armor:shield,contact});
   }
   const counterHit=custom&&modern?.counterHit(attacker,victim,customMove);
   if(counterHit)record[1]=counterHit.damage;
   if(custom&&customMove?.hold)modern.strike(victim,customMove,attacker);
   const absorption={},absorbed=KINativeAbsorption.resolve(attacker,victim,record,absorption);
   for(const n of absorption.skulls||[])context.particles?.orbit(contact.victimIndex,n,victim);   // 8800BEE8 per skull awarded
   const back=((attacker.read(0x68,4)-victim.read(0x68,4))|0)>=0?256:512;
   const guardInput=context.held?.[contact.victimIndex]||0;
   // A low (move.hit.level) must be guarded crouching, an overhead standing.
   const level=custom?.move.hit?.level,crouchGuard=!!(guardInput&128);
   // (between two 2013 fighters who guards one blow guards the next as well, whatever KI2 thinks of the reaction it would bring)
   const guarding=!!(victim.read(0x2C)&8)&&!(victim.read(0x2C)&18)&&owner.customFighter?.modern&&victim.customFighter?.modern;
   const customGuard=custom&&!context.noBlock&&(guarding||!(victim.read(0x2C)&22))&&!victim.read(0x98,4)&&(guardInput&back)&&!(level==='low'&&!crouchGuard)&&!(level==='overhead'&&crouchGuard);
   const projectile=contact.actorIndex>1||!!contact.customShot;
   const burly=context.projectileChip&&projectile&&!context.finisher&&!context.ultra;
   const blocked=absorbed||(!context.noBlock&&!customMove?.unblockable&&(customGuard||KINativeGuard.blocked(attacker,victim,record)));
   if(burly){
    // Consume every hitbox on this shot, including multi-hit beams.
    if(!contact.customShot){pool.clear(contact.actorIndex);this.lastAcceptedSlot=contact.slot;}
    const hp=victim.read(0x54,2);
    let damage={before:hp,after:hp,rawAfter:hp,damage:0};
    if(!blocked&&!victim.read(0xF4)&&!absorption.absorptionDamageDisabled&&!context.damageDisabled&&!context.bubbleDamage&&!custom){
     const chipRecord=KINativeBlock.prepare(attacker,victim,record,true);
     const comboCount=game===1?Math.min(80,(victim.read(0x2D)?owner.read(0x8D):0)+1):0;
     const index=game===1?comboCount:Math.max(0,owner.read(-0x1CC)<<24>>24);
     const cap=comboCount===1?(hp-(context.humanDifficulty?0x5000:0x3000))<<16>>16:undefined;
     damage=KINativeDamage['ki'+game](attacker,victim,chipRecord,{...context,healthOnly:true,cap,
      scale:attacker.definition.comboScale(index,game===1&&!!context.humanDifficulty),
      bossCpu:victim.definition.game===2&&!!context.cpuSides?.[contact.victimIndex],foe:contact.victimIndex<2?actors[contact.victimIndex^1]:owner});
    }
    if(!blocked&&victim.rallyTimer)delete victim.rallyTimer;
    return {accepted:true,chipOnly:true,contact,blocked,absorbed,damage,hitStop:0,reaction:null,record};
   }
   if(customGuard&&!(victim.read(0x2C)&8))KINativeGuardControl.start(victim,victim.definition.guardSelection(1,!!(guardInput&128)));
   let blockState={};
   const metered=custom&&KINativeCustomFighter.contact(attacker,customMove,blocked,victim);
   if(blocked)modern?.touched(victim,this.frame);
   else if(custom&&customMove&&modern&&(customMove.recapture||counterHit)){
    modern.strike(victim,customMove);
    if(counterHit)attacker.events.push(Object.freeze({kind:'counter-hit',side:contact.ownerIndex}));
    if(counterHit&&context.sceneState)(context.sceneState.notices||=[])[contact.ownerIndex]={text:'Counter Hit',frame:context.sceneState.clock2013||0};
   }
   if(blocked){
    if(contact.customAttack)contact.customAttack.guarded=true;
    if(!absorbed&&context.trainingParry===contact.victimIndex&&!context.crossPlay&&game===2&&victim.definition.game===2)victim.write(-0x1C5,1,1);
    blockState=KINativeBlock.resolve(attacker,owner,victim,record,context,custom?.move.hit?.block);record=blockState.record;
   }
   let hitStop=game===1?(blocked?3:record[0x17]&127):record[0x27]&15;
   if(game===2&&!blocked){
    const high=(victim.read(0x98,4)|0)>0xC00||(victim.read(0x10,4)|0)>=256;
    const delay=(record[0x26]>>>(high?4:0))&15;
    if(delay){const rate=victim.read(0x40,2);attacker.timer=attacker.timer+(rate?Math.trunc((delay<<16)/rate):0);}
    if(!owner.read(0x8D)){owner.write(-0x1CC,1,0);owner.write(-0x1ED,1,0);owner.write(0xFD,1,0);}
    if(!owner.read(-0x1ED)&&(record[0x27]>>>4)){owner.write(-0x1EE,1,record[0x27]>>>4);owner.write(-0x1ED,1,record[0x27]>>>4);}
    // 115AC..115CC stores the variant byte itself when nonzero; the
    // earlier record[27] pause survives only on the blocked branch.
    hitStop=owner.read(-0x1E2)||(record[0x17]&127);
   }
   if(game===2&&attacker===owner)attacker.write(-0x1F3,1,20);
   const bubble=context.bubbleDamage&&!context.finisher&&!context.ultra;
   const rules={...context,damageDisabled:!!context.damageDisabled||!!blockState.damageDisabled||absorption.absorptionDamageDisabled||!!custom&&blocked,source:attacker.definition,blockedState:blocked?1:0};
   const combo=KINativeCombo['ki'+game](owner,victim,record,rules);
   // KI1 morph interruption is a FightFrame reaction-exit transition (+2D !=0, +2C bit10 clear).
   // Keep this hit on the borrowed tables; native-recovery.js exit restores Spinal before the NEXT reaction/KO.
   const choice=KINativeReactionChoice.select(attacker,victim,record,combo.count);record=choice.record;
   let reel=0;
   let launch=null; // a cross-game reaction whose own script launched the victim (native-reaction-map.js, KI2 26)
   let fall=null;   // a cross-game reaction that must not keep a hovering victim in the air (native-reaction-map.js)
   if(choice.id!==null){
    const mapping=KINativeReactionMap.map(attacker,victim,choice.id,{...context,owner,ownerSide:attacker===owner?contact.actorIndex:attacker.ownerIndex});fall=mapping.fall||null;launch=mapping.launch||null;
    KINativeReactions.start(victim,mapping.id,owner,mapping);victim.reactionTiming=mapping.timing||null;
    // A standalone move's hitstun (move.hit.stun frames) stretches the borrowed grounded reaction (recordStun long).
    const stun=custom?.move.hit,longer=(stun?.stun||0)+(counterHit?.stun||0)+(custom&&modern?.stunBonus(attacker)||0);if(stun&&stun.recordStun&&longer!==stun.recordStun&&!mapping.timing&&!choice.air&&!blocked)victim.reactionTiming={numerator:longer,denominator:stun.recordStun};
    if(victim.customFighter?.modern&&stun?.recordStun&&!choice.air&&!blocked){reel=longer;victim.reactionTiming||={numerator:longer,denominator:stun.recordStun};}
    if(victim.read(0)===3&&victim.read(0xF5)===255){victim.write(0xF5,1,0);victim.script=victim.definition.game===1?0x88050CEC:0x8804C7C8;}
   }
   if((!blocked||game===1)&&!absorption.absorptionDamageDisabled){victim.write(0x95,1,0);victim.write(0x97,1,0);}
   // CPU Gargos's 0.5 hp hold (KI2 damage step 9) lifts only when the ring-out selection 887F9848 points at him: the
   // attack record's +17 bit 7, the same bit that selects a knock-off below.
   // Extreme+ and above (sideDamage, below): the original combo limiter (KI1: hits past 0x3000 lost in one combo do a
   // quarter; KI2: the combo scale past 0x1200) stretches by the same scale, so a boosted combo is the whole combo scaled
   // instead of reaching the limiter early (and a nerfed one reaches it that much sooner).
   const sideScale=contact.victimIndex<2?context.sideDamage?.[contact.victimIndex^1]:undefined;
   const sideCap=sideScale>0&&sideScale!==1&&!context.finisher&&!context.ultra?(((victim.read(0xFA,2)<<16)>>16)-Math.round((game===1?(context.humanDifficulty?0x5000:0x3000):0x1200)*(sideScale-1))):undefined;
   if(sideCap!==undefined)rules.cap=sideCap;
   let damage=victim.read(0xF4)||absorption.absorptionDamageDisabled?Object.freeze({before:victim.read(0x54,2),after:victim.read(0x54,2),damage:0}):KINativeDamage['ki'+game](attacker,victim,record,{...rules,allowBossKO:rules.allowBossKO||context.normalBossSides?.[contact.victimIndex]||!!(record[0x17]&0x80),bossCpu:victim.definition.game===2&&!!context.cpuSides?.[contact.victimIndex],foe:contact.victimIndex<2&&actors[contact.victimIndex^1]||owner,scale:combo.scale,count:context.count===undefined?this.frame*33333:context.count});
   // Blitz Heavy Hitters: the hit takes that much more (not finishers, Ultras or no-KO holds; CPU Gargos keeps his 0.5 hp hold)
   if(context.blitzDamage>1&&damage.damage>0&&!context.finisher&&!context.ultra&&!context.noKO&&Number.isFinite(damage.rawAfter)){const extra=Math.round(damage.damage*(context.blitzDamage-1)),hold=victim.definition.game===2&&victim.read(0)===11&&!!context.cpuSides?.[contact.victimIndex]&&!context.normalBossSides?.[contact.victimIndex]&&victim.read(0x8F)&&!(record[0x17]&0x80)?0x80:-Infinity,raw=Math.max(hold,damage.rawAfter-extra);victim.write(0x54,2,Math.max(0,raw));damage=Object.freeze({...damage,after:Math.max(0,raw),rawAfter:raw,damage:damage.before-Math.max(0,raw)});}
   // Ultimate Ladder Extreme+ and above (KIUltimateLadder.edge): each side's hits scale by sideDamage[attacker side]. Above
   // 1 (the CPU) the extra grows with the combo: a third of it on a combo's first hit, two thirds on the second, all of it
   // from the third (comboDamage[side]); below 1 (the player) every hit does that much less. Same exclusions as above.
   {const side=contact.victimIndex^1,k0=sideScale;
    if(k0>0&&k0!==1&&damage.damage>0&&!context.finisher&&!context.ultra&&!context.noKO&&Number.isFinite(damage.rawAfter)){
     const k=k0>1&&context.comboDamage?.[side]?1+(k0-1)*Math.min(1,Math.max(1,combo.count|0)/3):k0;
     const hold=victim.definition.game===2&&victim.read(0)===11&&!!context.cpuSides?.[contact.victimIndex]&&!context.normalBossSides?.[contact.victimIndex]&&victim.read(0x8F)&&!(record[0x17]&0x80)?0x80:-Infinity;
     const raw=Math.min(damage.before,Math.max(hold,damage.rawAfter-Math.round(damage.damage*(k-1))));
     victim.write(0x54,2,Math.max(0,raw));damage=Object.freeze({...damage,after:Math.max(0,raw),rawAfter:raw,damage:damage.before-Math.max(0,raw)});}}
   if(blocked&&!absorbed&&!blockState.parried&&customMove?.chip&&!context.damageDisabled&&!context.finisher&&!context.ultra&&!victim.read(0xF4))damage=KINativeCustomFighter.chipDamage(victim,customMove.chip,damage,context.noKO?0x20:-Infinity);
   // KI (2013) fighters: part of a combo hit waits as white health until an ender (native-custom-fighter.js). The Resistance
   // modifier has its own white health, and Bubble Damage its own way to pay a combo out.
   if(customMove&&(customMove.white||customMove.cashOut)&&contact.victimIndex<2&&!blocked&&!absorbed&&!bubble&&!context.blitzResistance&&!context.finisher&&!context.ultra){
    const hold=victim.definition.game===2&&victim.read(0)===11&&!!context.cpuSides?.[contact.victimIndex]&&!context.normalBossSides?.[contact.victimIndex]&&victim.read(0x8F)&&!(record[0x17]&0x80);
    damage=KINativeCustomFighter.whiteDamage(victim,customMove,damage,combo.count,context.sceneState?.breakers?.[contact.victimIndex]?.serial||0,context.noKO?0x20:hold?0x80:-Infinity);
   }
   if(!blocked&&!absorbed&&victim.rallyTimer)delete victim.rallyTimer;
   if(bubble){
    if(!blocked&&!absorbed){
     delete owner.bubbleBank;   // the attacker was hit out of their own pending combo
     const bossHold=victim.definition.game===2&&victim.read(0)===11&&!!context.cpuSides?.[contact.victimIndex]&&!context.normalBossSides?.[contact.victimIndex]&&victim.read(0x8F)&&!(record[0x17]&0x80);
     const sweep=!projectile&&(customMove?.hit?.level==='low'&&!!customMove.juggleEnd||
      attacker.sweepMove===(game===1?attacker.read(0x1E):attacker.read(-0x180)));
     const loss=sweep?0:Math.max(0,damage.before-(damage.rawAfter??damage.after));
     KINativeCombo.bank(victim,owner,combo.count,loss,context.noKO,bossHold);
    }
    victim.write(0x54,2,damage.before);
    damage=Object.freeze({...damage,after:damage.before,rawAfter:damage.before,damage:0});
   }
   // KI1 HitDetect 88009E98..09EEC; KI2 88011DB0..11E24:
   // the accumulated per-hit cost (+90), not a hit-count cap, substitutes
   // the default knockdown response after damage has used the original record.
   // KI (2013) combo meter: a standalone move with kv fills the victim's meter by its ComboStunEntry value (the air value on
   // an airborne victim) instead of the KI2 record cost. Full (100) maps to +90 >= 101, the cost knockdown below.
   const kv=customMove?.kv;
   if(kv&&!blocked){
    if(meterBefore===0)victim.customKV=0;
    victim.customKV=(victim.customKV||0)+(wasAirborne?kv.air:kv.ground)*(modern?.kvShare(attacker)??1);
    victim.write(0x90,1,victim.customKV>=100?Math.min(250,Math.max(101,Math.round(victim.customKV))):Math.max(1,Math.ceil(victim.customKV)));
   }
   const limited=game===1?(victim.read(0x90)>=101||(combo.count<2&&victim.read(0x92,2)>=350)):
    (victim.read(0x90)>=101||(!blocked&&owner.read(-0x1D6)!==0));
   // Modifiers: Infinite Juggles skips the per-hit cost knockdown
   // An ignoresComboCap move keeps its own reaction past the cap (so Heavy Widow's Bite's pull still meets the victim) and
   // closes the combo: every later custom hit misses until the victim recovers.
   const easyChain=context.easyCombos&&!context.cpuSides?.[contact.ownerIndex]&&!context.finisher&&!context.ultra&&!blocked&&!absorbed&&choice.id!==null;
   const exempt=limited&&!!customMove?.ignoresComboCap;if(exempt)victim.customComboCap=2;
   // The hit-meter knockdown also ends a combo on a victim at 0 health (both bars, as the arcade's HitDetect does), so a
   // combo there cannot run forever; finishers and Ultras are left alone. Dev toggle Zero-Health Infinites restores the old skip.
   if(limited&&!exempt&&!context.infiniteJuggles&&!easyChain&&(victim.read(0x54,2)||!context.zeroHealthCombos&&!context.finisher&&!context.ultra)&&!victim.read(0xF4)&&!absorption.absorptionDamageDisabled){
    if(custom&&!victim.customComboCap)victim.customComboCap=1;
    if((record[6]<<24>>24)<3){
     record=attacker.definition.defaultHitRecord();launch=null;
     const mapping=KINativeReactionMap.map(attacker,victim,record[0],context);
     KINativeReactions.start(victim,mapping.id,owner,mapping);victim.reactionTiming=mapping.timing||null;
    }
    hitStop=victim.read(0xE4)>=86?8:victim.read(0xE4)?2:hitStop+10;
   }
   // KI2 HitDetect (all.c ~27469): a hit on a victim falling fast (+10 < -280) and high (+98 > 7FF) marks the owner's combo +FD bit 0 (MANUAL)
   if(game===2&&(victim.read(0x10,4)|0)<-0x280&&(victim.read(0x98,4)|0)>0x7FF)owner.write(0xFD,1,owner.read(0xFD)|1);
   // final-bar KO slow motion: the match-rate transition (native-final-ko.js, Codex; 11B48 gate, 11B08 rates) when the
   // world keeps its state, else the earlier per-fighter rule
   if(game===2&&!victim.read(0xF4)){const fk=context.sceneState?.finalKO;if(fk&&globalThis.KINativeFinalKO)KINativeFinalKO.contact(fk,attacker,victim,record,{actors,sceneState:context.sceneState,keepSpeed:context.ki2SlowMo===false});else KINativeKOSpeed.apply(attacker,victim,record,{...context,actors});}
   KINativeHitImpulse.apply(attacker,victim,record,{...context,actorIndex:contact.actorIndex,comboCount:combo.count,airCode:choice.airCode,held:context.held?context.held[contact.actorIndex]:0});
   // A standalone combo move pushes the victim back less (move.hit.push), so the next hit of the combo stays in reach.
   if(easyChain&&!choice.air&&victim.read(0x54,2)){
    // Leave room for a slower manual or a second linker to reach the defender.
    victim.timer=Math.max(victim.timer,20*256);
    if(!wasAirborne&&(victim.read(0x10,4)|0)>0)victim.write(0x10,4,0);
    victim.write(0x84,2,victim.read(0x84,2)>>2);victim.write(0x7E,2,victim.read(0x7E,2)>>2);
   }
   // Blocked, only the last hit of several pushes them out (a shadow move stays on a guard for all five).
   const push=custom?.move.hit?.push;if(push!==undefined&&(!blocked||contact.customAttack&&contact.range<contact.customAttack.move.active?.length-1))for(const field of [0x84,0x7E])victim.write(field,2,Math.round(((victim.read(field,2)<<16)>>16)*push)&0xFFFF);
   // Between two 2013 fighters: off with the speeds of that game's own table. (not where the combo is over, nor on a knockout)
   const flight=modern&&!absorbed&&rival?.flight,over=limited&&!exempt,inAir=!blocked&&(victim.read(0x98,4)|0)>0;
   const flown=flight&&!over&&victim.read(0x54,2)?modern.fly(victim,flight,{blocked,launched:!blocked&&((record[6]<<24>>24)>0||customMove?.hit?.record===55),more:!!contact.customAttack&&(contact.range<contact.customAttack.move.active?.length-1||!!own?.more)}):0;
   // Between two 2013 fighters a shot that lands opens the move that threw it, as a blow of his own would.
   const sender=modern&&contact.customShot&&attacker.customFighter?.modern&&victim.customFighter?.modern&&attacker.customAttack;
   if(sender&&sender===contact.customShot.attack){sender.hit=true;sender.guarded=!!blocked;}
   if(customMove&&modern&&!blocked)modern.landed(attacker,victim,customMove,{attack:contact.customAttack,airborne:wasAirborne,sceneState:context.sceneState,cost:over,stun:reel,aloft:inAir&&flown});
   if(launch){victim.write(0x10,4,launch.vertical);victim.write(0x3C,2,launch.gravity);victim.write(0x84,2,launch.push);victim.write(0x86,2,launch.decay);}
   if(slam&&!blocked){victim.write(0x10,4,-0xC00);victim.write(0x84,2,0);victim.write(0x7E,2,0);}
   if(fall&&(victim.read(0x98,4)|0)>0&&!victim.read(0x3C,2))victim.write(0x3C,2,fall.gravity);
   // KI2 finisher holder (HitDetect 88012880, 887FEA04 = sceneState.comboEndOwner): a record with +22 bit 80 - or an unblocked
   // finisher projectile (+F9 set, +FC clear) - makes its fighter the holder for 400 frames (887FEA40) and locks input
   // (887F7A38 / 7A39). Bit 40 on such a projectile keeps the victim at 1 hp and down for 400; bit 20 needs the owner
   // out of hit / block (+2C & 30).
   if(game===2&&context.sceneState){
    const s=context.sceneState,flags=record[0x22];let claim=!!(flags&0x80);
    if(attacker.read(0)===0x12&&!blocked&&attacker.read(0xF9)){
     claim=false;
     if(!attacker.read(0xFC)){
      if(!(flags&0x40))claim=true;
      else if(!(actors[attacker.read(0x54)].read(0x2C)&0x30)){if(!victim.read(0x54,2))victim.write(0x54,2,1);victim.write(0x92,2,400);claim=true;}
     }
    }
    if(claim&&(s.comboEndOwner===undefined||s.comboEndOwner===null)&&(!(flags&0x20)||!(owner.read(0x2C)&0x30))){s.comboEndOwner=contact.ownerIndex;s.comboEndTimer=400;s.inputLock=1;s.koLock=1;}
   }
   // KI2 HitDetect 8801297C..129B0: the combo flags +FC..+FF restart with the combo (hit count 887F708E < 2); every hit ORs
   // record +22's low nibble into +FD; past three hits a set +FF low nibble becomes F0.
   if(game===2){if(combo.count<2)owner.write(0xFC,4,0);const flags=accepted.record[0x22];owner.write(0xFD,1,owner.read(0xFD)|(flags&15));if(combo.count>3&&(owner.read(0xFF)&15))owner.write(0xFF,1,0xF0);}
   // A standalone move freezes both fighters for its own hit stop (KI 2013's tables). A knockout keeps the match's.
   const ownStop=contact.customShot?.spec.hitStop??customMove?.hitStop;
   if(ownStop!==undefined&&!victim.read(0xE4)&&victim.read(0x54,2))hitStop=victim.customFighter?.modern?ownStop:Math.max(hitStop,ownStop);   // (between two of that game, just its own)
   if(game===1)KINativeCombo.scoreHit(owner,record,combo.count);
   // KI2 88012880..128A4 counts unblocked accepted hits, credited by victim side.
   KINativeCombo.recordHit(game,context.sceneState,contact.victimIndex,blocked);
   tracking.kind=tracking.air?'juggle':owner.comboInput||null;
   // KI1 HitDetect 88008FD8 (and 88008CBC / 88008FB0 / 8800A52C / 8800A720) and the four KI2 equivalents: the ring-out
   // selection 88089F30 / 887F9848 is cleared on every hit taken, then set to the victim only when the ATTACK's
   // record byte +17 has bit 7 (KI1's low 7 bits are the hit-stop above). Only those hits can ring a fighter out.
   const ringOut=!!(accepted.record[0x17]&0x80);
   if(metered){record=record.slice();record[0x20]=0;record[0x23]&=~7;}   // (no KI2 meter on top)
   return Object.freeze({accepted:true,airCapture,tracking,ringOut,contact,blocked,absorbed,parried:!!blockState.parried,damage,combo,hitStop,reaction:choice.id,record});
  }
 }
 globalThis.KINativeCombat=Combat;
})();
