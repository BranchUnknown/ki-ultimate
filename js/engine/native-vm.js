// Native script interpreter, under construction. Unsupported commands fail explicitly.
(function () {
  'use strict';
  const ULTRA_GRACE = 8;   // frames: see the KI1 Ultra allowance in tick()
  const CROSS_ENDER_GRACE=3,enderMoves=new WeakMap();
  function crossEnderRecovery(actor,context){
    const source=context.opponent;
    if(context.actorIndex>=2||actor.definition.game!==1||source?.definition.game!==2||
       !(actor.read(0x2C)&16)||source.read(0x8D)<2||actor.crossEnderRecovery===actor.reactionSerial)return false;
    let moves=enderMoves.get(source.definition);
    if(!moves){
      moves=new Set();const inputs=new KINativeInputs(source.definition);
      for(const stance of [0,1,2,3])for(const entry of inputs.list(stance))for(const motion of entry.motions)
        if(motion.steps.some(step=>step.op===0xE2&&step.min>=2&&step.max===0))moves.add(motion.move);
      enderMoves.set(source.definition,moves);
    }
    if(context.sceneState?.ultra!==1&&!moves.has(source.read(-0x180)))return false;
    actor.crossEnderRecovery=actor.reactionSerial;
    return true;
  }
  class VM {
    tick(actor, budget = 1024, context = {}) {
      if (actor.ended) return;
      if (actor.timer >= 256) { actor.timer -= 256; return; }
      const image = actor.definition.image;
      let pc = actor.script;
      if (!pc) pc = KINativeIdle.reset(actor, context);
      const signed8 = (n) => (n << 24) >> 24;
      const signed16 = (n) => (n << 16) >> 16;
      const orientVelocity = () => {
        const [x, z] = context.cameraDirection || [256, 0];
        const dot = (Math.imul(x, actor.read(0x74, 4)) + Math.imul(z, actor.read(0x78, 4))) | 0;
        if (dot >= 0 || (actor.definition.game === 1 && context.ultra)) {
          actor.write(0x74, 4, x); actor.write(0x78, 4, z);
        }
      };
      const divide = (n, d) => d === 0 ? (n < 0 ? 1 : -1) : Math.trunc(n / d) | 0;
      const comboEnd = () => {
            const target=context.opponent;if(!target)throw new Error('Native combo end requires opponent');
            if(actor.definition.game===2&&actor.read(-0x181))return;
            const count=target.read(0x8D);
            if(context.bubbleDamage)KINativeCombo.pop(actor,target,context);
            if(count>=3){KINativeCombo.record(target,count,actor,context.sceneState,(context.side||0)^1);actor.write(0x92,2,actor.definition.game===1?Math.min(150,actor.read(0x92,2)>>>1):0);actor.events.push(Object.freeze({kind:'combo-end',game:actor.definition.game,side:(context.side||0)^1,count}));}
            target.write(0x8D,1,0);target.write(0xDC,2,0);
            if(actor.definition.game===2){actor.write(-0x1A9,1,0);actor.write(-0x1B4,1,0);target.write(0x1D,1,0);if(target.definition.game===2)target.write(-0x1EE,2,0);}
      };
      const byte = () => image.u8(pc++);
      const half = () => { const n = image.u16(pc); pc += 2; return n; };
      const pointer = () => { pc = Math.ceil(pc / 4) * 4; const n = image.u32(pc); pc += 4; return n; };
      for (let i = 0; i < budget; i++) {
        // KI2 Maya's move 0E ends in a GOTO whose pointer is the start of move 41 (0x28201810, outside memory); the board
        // reads zeros there, i.e. frame 0 / op 00 END_MOVE. Any jump off the program image reads that way.
        const outside = (pc>>>0) < 0x88000000 || (pc>>>0) - 0x88000000 + 2 > image.bytes.length;
        const at = pc, frame = outside ? 0 : byte(), op = outside ? 0 : byte();
        if (frame) {
          const rate = actor.read(0x42, 2);
          if (!rate) throw new Error('Zero animation rate');
          actor.frame = frame; actor.script = pc;
          const state=actor.read(0x2C),timing=(state&16)&&actor.reactionTiming||(state&8)&&actor.guardTiming;
          const index=actor.reactionFrameIndex||0,ticks=timing?.durations?timing.durations[index]:op;
          if(ticks===undefined)throw Error('Mapped reaction exhausted its frame timing');
          actor.reactionFrozen=!!((timing?.freeze&&index===timing.holdIndex)||(!timing&&actor.reactionFreezeHold&&op>=32));if(timing?.durations)actor.reactionFrameIndex=index+1;
          actor.timer = (actor.timer & 255) + Math.trunc(ticks * 65536 * (timing?timing.numerator:1) / ((timing?timing.denominator:1)*signed16(rate))) - 256;
          if (actor.timer >= 0) return;
          continue;
        }
        if (op > 0x57 && actor.definition.game !== 2) {
          actor.script = at; throw new Error('KI2 opcode in KI1 script at ' + at.toString(16));
        }
        switch (op) {
          case 0x49: {
            const kind=byte(),flags=byte();KINativeFinisherState.begin(actor,context.opponent,kind,context,flags);break;
          }
          case 0x4B: {
            const duration=byte(),flags=byte();KINativeFinisherState.end(actor,duration,context,flags);
            if(actor.definition.game===2)break;   // KI2 8800C660 continues the script (and streams the winner's pose, bound natively)
            actor.script=KINativeIdle.reset(actor,context);actor.timer=0;return;
          }
          case 0x43: case 0x44: {
            const effect=byte(),set=byte();const target=op===0x43?actor:context.opponent;
            if(!target)throw Error('Native art stream requires opponent');
            if(actor.definition.game===2){KINativeArtStreamKI2.request(actor,op,effect,set,context);break;}
            if(target.definition.game===2){if(op===0x44&&effect===17)globalThis.KINativeHumiliation?.startDance(target,{...context,opponent:actor});break;}
            KINativeArtStream.request(target,effect,context);break;
          }
          case 0x8E: case 0x8F: {
            if(actor.definition.game!==2)throw Error('KI2 art command in KI1 script');const type=byte(),set=byte();KINativeArtStreamKI2.request(actor,op,type,set,context);break;
          }
          case 0x45: case 0x46: {
            if(actor.definition.game===2){const target=op===0x45?actor:context.opponent;if(target?.read(-0x1C4,2)){actor.script=at;actor.timer=0x100;return;}break;}
            const target=op===0x45?actor:context.opponent;if(!target)throw Error('Native art wait requires opponent');
            if(target.read(0xF0,2)){actor.script=at;actor.timer=0;return;}break;
          }
          case 0x50: {
            if(actor.definition.game!==1)throw Error('Native KI2 opcode 50 requires its own mapping');
            byte();byte();const victim=context.opponent;if(!victim||!context.sceneState||context.actorIndex===undefined)throw Error('Native screen splat requires opponent and scene');
            const center=context.viewCenter??((actor.read(4,4)|0)+(victim.read(4,4)|0))/512;
            KINativeStageFall.start(victim,context.actorIndex^1,context.sceneState,center);break;
          }
          case 0x4A: {
            const state=context.sceneState;if(!state||!context.opponent)throw new Error('Native Ultra requires match state and opponent');
            if(state.ultra===1)state.ultra=2;
            else{
              context.opponent.write(0xF4,1,0);state.ultra=1;state.ultraSide=context.actorIndex;state.ultraMove=actor.read(0x1E);
              if(actor.definition.game===1){actor.write(0x26,1,200);state.endMusic=3;}
              else{state.finisherState=2;state.finisherExit=2;state.finisherInput=2;state.endMusic=255;}
            }
            context.ultra=true;context.ultraRunning=true;break;
          }
          case 0x47: {
            const amount=byte(),target=byte(),mask=half();if(!context.sceneState)throw new Error('Native screen effect requires scene state');
            KINativeScreenEffects.set(context.sceneState,amount,target,mask);break;
          }
          case 0x23: {
            const offset=signed8(byte());byte();if(!context.opponent)throw new Error('Native relative placement requires an opponent');
            KINativePlacement.relative(actor,context.opponent,offset,context);break;
          }
          case 0x33: {
            const id=half(),side=context.side||0,game=actor.definition.game;
            // voice: the fighter's own sample bank (side / alternate), so a Shadow-skinned speaker's lines can take the shadow
            // voice effect (native-audio.js shadowSides); the mixer category is unchanged
            const voice=id===65?{}:{voiceSide:side};   // 65 is a shared cue, not the speaker's bank
            actor.events.push(Object.freeze({kind:'sound',game,id:id===65?id:id+4000,...voice}));
            actor.events.push(Object.freeze({kind:'sound',game,id:id===65?id:id+(side?2000:0),...voice}));
            if(context.sceneState)context.sceneState.dangerTimer=70;
            break;
          }
          case 0xA5: {
            const variant=byte();byte();if(actor.read(0x8D)<3)break;
            const target=context.opponent;if(!target||!context.sceneState)throw new Error('Native combo-end knockback requires opponent and scene');
            target.write(0x47,1,30);if(target.definition.game===2)target.write(-0x181,1,30);target.write(0x92,2,600);context.sceneState.comboEndOwner=context.actorIndex;
            const sign=context.side?-1:1,[x,z]=context.cameraDirection||[256,0];target.write(0x7C,2,x*sign);target.write(0x80,2,z*sign);target.write(0x7E,2,0);target.write(0x82,2,0);target.write(0x84,4,variant?0x00900600:0x00900900);break;
          }
          case 0x92: case 0xA3: {
            const to=pointer();
            // Ordinary recovery passes this last-chance checkpoint without a branch; a revival (8800BCF0) takes it.
            if(!actor.read(0x54,2)&&actor.read(0x8F)&&!context.ultra&&!context.finisher&&actor.read(-0x1E0)===1){
              if(!globalThis.KINativeRevival){actor.script=at;throw new Error('Native last-chance revival is not loaded');}
              KINativeRevival.op(actor,context);pc=to;
            }
            break;
          }
          case 0x4E: {
            const value=byte();byte();if(!context.sceneState)throw new Error('Native body hold requires scene state');
            if(actor.definition.game===1)context.sceneState.bodyPushHold=value;
            else context.sceneState.throwPosePending=value;
            break;
          }
          case 0x81: {
            if(!context.spawn)throw Error('Native beam requires scene allocation');
            {const args=Array.from({length:4},()=>byte());if(context.blitzNoProjectiles&&!context.finisher&&!context.ultra&&actor.read(0)<16)break;   // Blitz No Projectiles: a fighter's beam is not fired
            context.spawn(KINativeBeams.spawn(actor,args,context));}break;
          }
          case 0x48: {
            if(!context.spawn)throw new Error('Native child command requires scene allocation');
            const args=Array.from({length:6},()=>byte());
            context.spawn(actor.definition.game===1?KINativeEffects.childKI1(actor,args,context):KINativeEffects.child(actor,args,context));break;
          }
          case 0x5B: {
            const group=byte();byte();if(!KINativeGrabs.pose(actor,group,context)){actor.timer=0;return;}break;
          }
          case 0x5C: {
            const group=byte(),frame=byte();KINativeGrabs.place(actor,group,frame,context);break;
          }
          case 0x16: {
            actor.write(0xE5,1,0);
            if(!actor.read(0x54,2)){
              if(!context.checkKO)throw new Error('Native KO command requires match coordination');
              const result=context.checkKO(context.actorIndex);if(result!==true){actor.timer=result?.timer||0;return;}
            }
            break;
          }
          case 0x17: {
            if(crossEnderRecovery(actor,context)){actor.script=at;actor.timer=CROSS_ENDER_GRACE*256;return;}
            comboEnd();break;
          }
          case 0x31: case 0x32: case 0x53: case 0x4C: {
            if(op===0x53&&actor.definition.game!==1){actor.script=at;throw new Error('Unimplemented native KI2 opcode 53 at '+at.toString(16));}
            const to=pointer(),hp=actor.read(0x54,2),bar=actor.read(0x8F),ki2=actor.definition.game===2;
            if(op===0x4C){if(hp||!bar)pc=to;break;}
            if(op===0x53){if(!hp)pc=to;break;}
            if(context.ultra||(ki2&&!hp&&bar))actor.write(0xE4,1,1);
            if(!hp&&(actor.read(0xE4)||!bar))pc=to;break;
          }
          case 0x19: case 0x1A: {
            const to=pointer();
            if(op===0x19){
              actor.write(0x38,4,0);
              if(actor.read(0x92,2)>=300){
                if(!context.opponent||!context.random)throw new Error('Native dizzy branch requires opponent and randomness');
                KINativeRecovery.dizzy(actor,context.opponent,context,false);pc=to;
              }
            }else if(actor.read(0x92,2)>=70)pc=to;
            break;
          }
          case 0: case 0x27: {
            // KI1 finisher death banks (dissolve 19, Jago's sword 2, ...) end with END_MOVE. Keep the defeated victim's final pose
            // while the finisher/result timers run instead of resetting to a standing idle.
            if(op===0 && actor.definition.game===1 && actor.finisherBank &&
               context.finisher && context.finisher!==5 && context.sceneState?.finisherWinner===(context.side^1)) {actor.script=at;actor.timer=0x700;return;}
            if(op===0 && actor.finisherDeath?.started) {actor.finisherDeath.held=true;actor.script=at;actor.timer=0x700;return;}
            if(op===0x27 && actor.read(0xA6))break;
            // cross-game death armed on a finished (0 health) victim but not started yet (KI2 Tusk 93 / Kim Wu 104 before the finisher
            // phase): hold the last hit pose instead of standing back up in the gap
            if(actor.finisherDeath && !actor.finisherDeath.started && !actor.read(0x54,2)) {actor.script=at;actor.timer=0x700;return;}
            if(op===0 && context.endHold) {context.onPoseComplete?.();actor.script=at;actor.timer=0x700;return;}
            if(op===0 && (actor.read(0x2C)&0x10) && actor.read(0x47)) {actor.timer=0;return;}
            if(op===0&&context.sceneState?.ultra!==1&&crossEnderRecovery(actor,context)){actor.script=at;actor.timer=CROSS_ENDER_GRACE*256;return;}
            // Ultimate allowance: a KI1 Ultra victim's hit-stun gets up to ULTRA_GRACE more frames, once per hit, before the
            // combo can end. In the arcade T.J. Combo's Ultra drops on Riptor: Riptor stands wider, so the launcher (hit 21)
            // reaches him 5 frames after hit 20's stun runs out, the combo ends at 20 and the last hits count as a new
            // combo. On everyone else that hit lands on the stun's last frame. Classic (the arcade itself) is unchanged.
            if(op===0 && (actor.read(0x2C)&0x10) && actor.definition.game===1 && context.sceneState?.ultra===1 && context.opponent) {
              const hit=context.opponent.read(0x8D);
              if(hit>0 && actor.ultraGraceHit!==hit) {actor.ultraGraceHit=hit;actor.write(0x47,1,ULTRA_GRACE);actor.timer=0;return;}
            }
            if(op===0&&context.teamRemaining&&context.sceneState?.ultra===1&&context.sceneState.ultraSide===context.actorIndex)context.sceneState.ultra=2;
            pc=KINativeIdle.reset(actor,context,op===0);break;
          }
          case 3: {
            if(actor.finisherDeath && !actor.read(0x54,2)) {actor.script=at;actor.timer=0x700;return;}   // cross-game death (armed or started) on a finished victim: no idle cycle
            if(actor.definition.game===2)actor.script=at-4;
            const result=KINativeIdle.cycle(actor,context);
            if(result.reset) {pc=KINativeIdle.reset(actor,context);break;}
            actor.timer=result.timer;return;
          }
          case 4: {
            if (!context.hitboxes || context.actorIndex === undefined) { actor.script = at; throw new Error('Native hitbox command requires attack pool and actor index'); }
            const life = byte(), record = byte(), coordinates = [];
            for (let n = 0; n < 4; n++) coordinates.push(signed16(half()));
            const slot=context.hitboxes.add(actor, context.actorIndex, life, record, coordinates);if(slot!==null&&actor.definition.game===2&&context.sceneState?.comboAwardTimer)context.sceneState.comboAwardTimer=40;break;
          }
          case 0x10: {
            const rank=byte();byte();
            if(rank) {
              if(!context.drawOrder || context.actorIndex===undefined)throw new Error('Native draw-order command requires scene order and actor index');
              let index=context.actorIndex,position=rank;
              if(index<2 && rank>=10){index^=1;position=1;}
              context.drawOrder.set(index,position,context.actorIndex);
            }
            break;
          }
          case 0x29: case 0x39: {
            const value=byte(),duration=byte(),other=op===0x39;
            const target=other?context.opponent:actor;
            if(!target)throw new Error('Native opponent cancel command requires opponent');
            if(other && actor.definition.game===2 && !(target.read(0x2C)&0x10))break;
            if(!other && (actor.read(0xBC) || (actor.definition.game===1 && context.ultra))){actor.write(0xA8,1,0);break;}
            if(other && value && context.cancelOverride){target.write(0x50,2,0x3F);target.write(0x52,2,0x3F);target.write(0xA8,1,0x4E);break;}
            target.write(0x50,2,other&&!value?0:0x3F);target.write(0x52,2,other&&!value?0:0x3F);
            const cancel=value|(other&&value?0x40:0);target.write(0xA8,1,cancel);
            if(actor.definition.game===2){target.write(-0x1D3,1,cancel);target.write(-0x1D4,1,duration);}
            break;
          }
          case 8: case 0x6C: case 0x79: case 0x7D: {
            const target=context.opponent;if(!target)throw new Error('Native threat command requires opponent');
            const extended=op===0x6C||op===0x79;
            let radius=byte();const flags=byte();const guardTicks=extended?byte():0,extra=extended?byte():0;
            if(radius===255)radius=300;else if(actor.definition.game===2 && radius===10)radius=700;
            if(actor.definition.game===2)target.write(-0x1A0,1,extended?extra>>>6:0);
            const dx=((target.read(4,4)-actor.read(4,4))|0)>>8,dz=((target.read(8,4)-actor.read(8,4))|0)>>8;
            const distance=(Math.imul(dx,dx)+Math.imul(dz,dz))|0;
            if((Math.imul(radius,radius)|0)<distance)break;
            target.write(0x27,1,actor.read(0x98,4)?1:0);
            const owner=context.actorIndex;
            if(owner===undefined)throw new Error('Native threat command requires actor index');
            target.write(0x5C,1,owner+1);target.write(0x5E,1,owner+1);target.write(0x5D,1,flags&15);target.write(0x5F,1,((flags&240)>>>1)+10);
            if(actor.definition.game===2){for(const f of [-0x1BB,-0x1C8,-0x1C6])target.write(f,1,0);if(op===0x7D)target.write(-0x1BB,1,255);
              if(extended){
                if(op===0x79){target.write(-0x1C8,1,guardTicks);target.write(-0x1C7,1,extra&63);}
                if((target.read(0x2C)&8)&&target.read(-0x1F2,2)){
                  const rate=target.read(0x40,2),time=rate?Math.trunc(((op===0x6C?guardTicks:extra&63)<<16)/rate):0xFFFFFFFF;
                  target.write(-0x1F2,2,time);target.timer=time;
                }
              }}
            break;
          }
          case 0x2A: case 0x7A: {
            const to=pointer(),extended=op===0x7A;actor.write(extended?0x17:0x16,1,actor.read(0x34));actor.write(extended?-0x1C0:0xB0,4,to);
            if((!extended||signed8(actor.read(-0x1C5))<0)&&(actor.read(0x2C)&0xC0)===0x40){pc=to;actor.write(0xB0,4,0);actor.write(0x16,1,0);if(extended){actor.write(-0x1C0,4,0);actor.write(0x17,1,0);}}
            break;
          }
          case 0x6D: {
            const value=byte(),window=byte();if(!window)break;
            actor.write(-0x200,1,1);actor.write(-0x1FF,1,value);actor.write(-0x1FE,1,divide(window<<8,signed16(actor.read(0x42,2))));break;
          }
          case 0x54: case 0x80: {
            const range=byte(),height=byte(),target=context.opponent;
            if(!target)throw new Error('Native descent wait requires opponent');
            const otherGame=target.definition.game,image=target.definition.image;
            const width=image.u8((otherGame===1?0x88033EC1:0x88030358)+target.read(0));
            const distance=context.fighterDistance===undefined?Math.abs((target.read(4,4)|0)-(actor.read(4,4)|0)):context.fighterDistance;
            if(op===0x80&&!(target.read(0x2C)&16))break;
            if((actor.read(0x98,4)|0)<=(height<<8)&&(actor.read(0x10,4)|0)>0&&(op===0x80||signed16(actor.read(0x28,2))<0)&&!target.read(0x98,4)&&((distance|0)>>8)-width<=range){actor.timer=0;return;}
            break;
          }
          case 0x52: {
            byte();const value=byte();if(!context.sceneState)throw new Error('Native forced-contact command requires scene state');
            context.sceneState.forceContact=actor.definition.game===2&&value===123?123:1;break;
          }
          case 0x69: {
            const value=byte();byte();if(!context.sceneState)throw new Error('Native grab command requires scene state');
            context.sceneState.grabOwner=value?((context.side||0)|128):0;break;
          }
          case 0x6A: {
            if(!context.sceneState)throw new Error('Native grab wait requires scene state');
            if(context.sceneState.grabOwner!==((context.side||0)|128)){actor.timer=0;return;}
            byte();byte();break;
          }
          case 0x72: {
            const value=byte(),startUltra=byte(),state=context.sceneState;
            if(!state)throw new Error('Native no-KO command requires scene state');state.noKO=value;
            if(startUltra){
              if(!context.opponent)throw new Error('Native Ultra command requires opponent');
              if(state.ultra===1)state.ultra=2;
              else {context.opponent.write(0xF4,1,0);state.finisherState=2;state.finisherExit=2;state.finisherInput=2;state.endMusic=255;if(!state.musicState)state.musicState=1;state.ultra=1;state.ultraSide=context.actorIndex;state.ultraMove=actor.read(-0x180);}
            }
            break;
          }
          case 0x0B: {
            const back=byte(),height=byte();
            if((actor.read(0x98,4)|0)>(height<<8)||(actor.read(0x10,4)|0)>=0)pc=at-back;
            else if(actor.definition.game===1&&context.ultra&&actor.read(0)===11&&context.cpuControlled){
              const scene=context.sceneState?.eyedolDefeat;if(!scene)throw Error('CPU Eyedol defeat state is missing');
              const transition=KINativeEyedolDefeatKI1.landing(actor,scene,{...context,at,standing:true});
              if(transition){comboEnd();pc=transition.next;} // source 6C20 -> 7128 -> at-2, then ScriptStep in this tick
            }
            break;
          }
          case 0x7E: {
            byte();byte();byte();byte();const pips=actor.read(0xBB);if(pips)actor.write(-0x1D9,1,image.u8(0x8800D0C3+Math.min(4,pips)));break;
          }
          case 0x85: case 0x86: {
            const field=byte()-(op===0x86?512:0),delta=signed8(byte()),target=context.opponent;
            if(!target)throw new Error('Native opponent increment requires opponent');target.write(field,1,Math.max(0,target.read(field)+delta));break;
          }
          case 0x42: {
            const target=context.opponent,state=context.sceneState;if(!state)throw new Error('Native combo award requires scene state');
            if(actor.definition.game===1){actor.write(0xB4,4,actor.read(0xB4,4)+50000);state.comboEnded=true;(state.announce||(state.announce=[])).push(Object.freeze({side:context.side||0,count:99,points:50000,flag:0}));   // 88007BD8: BREAKER record
            actor.events.push(Object.freeze({kind:'score',value:50000,side:context.side||0}));globalThis.KINativeBreaker?.begin(actor,context);}
            else{
              if(!target)throw new Error('Native combo award requires opponent');target.write(-0x1A9,1,199);target.write(0x8D,1,0);
              if(state.comboAwardTimer)break;
              globalThis.KINativeBreaker?.begin(actor,context);
              actor.write(-0x1A9,1,0);actor.write(-0x1B4,1,0);actor.write(0x8D,1,0);target.write(0xDC,2,0);target.write(-0x1EE,2,0);target.write(0x1D,1,0);
              state.ultra=false;state.noKO=false;state.finisher=false;state.finisherState=0;actor.write(0xA4,1,30);actor.write(0x2E,2,0);state.comboAwardTimer=40;state.comboAwardSide=(context.actorIndex||0)|128;state.comboTextTimer=120;
              (state.announce||(state.announce=[])).push(Object.freeze({side:context.side||0,count:99,points:0,flag:0}));   // KI2 op 42: BREAKER record (887F7070 + 2 * side; +10 / +14 untouched)
            }
            break;
          }
          case 0x67: {
            const field=byte()-512,value=byte(),target=context.opponent;if(!target)throw new Error('Native opponent extension command requires opponent');target.write(field,1,value);break;
          }
          case 0x82: {
            const value=byte(),duration=byte(),target=context.opponent;
            if(!target)throw new Error('Native opponent cancel command requires opponent');
            if(!target.read(-0x1F2,2))break;
            target.write(-0x1B6,1,value);target.write(0x50,2,63);target.write(0x52,2,63);target.write(0xA8,1,value);target.write(-0x1D3,1,value);target.write(-0x1D4,1,duration);break;
          }
          case 0xA6: {
            byte();byte();const target=context.opponent;if(!target)throw new Error('Native opponent cancel command requires opponent');
            if(target.read(0xA8)===20&&target.read(-0x1B6)===20){target.write(0xA8,1,0);target.write(0x50,4,0);target.write(-0x1D4,2,0);}break;
          }
          case 0x55: case 0x56: case 0x6E: case 0x6F: case 0x73: case 0x70: case 0x74: {
            // KI2 8800CA18 / 8800C9EC / 8800C9D4 (73: mask 0x40, e.g. uppercut follow-ups) share the tail at 8800CA24
            if(actor.definition.game!==2)throw new Error('Unimplemented native KI1 opcode '+op.toString(16)+' at '+at.toString(16));
            const value=byte(),window=byte(),extended=op===0x6E||op===0x6F||op===0x70||op===0x74;
            let duration=0;if(extended){byte();duration=byte();}
            const mask=op===0x70?1:op===0x73||op===0x74?0x40:op===0x55||op===0x6E?0x80:0xC0;   // 70 (8800C9FC): the timed window alone; 74 (8800C9CC): 73 extended
            if(op===0x70){if(window){actor.write(-0x200,1,1);actor.write(-0x1FF,1,value);actor.write(-0x1FE,1,divide(window<<8,signed16(actor.read(0x42,2))));actor.write(-0x1D3,1,value);actor.write(-0x1D4,1,duration);}break;}
            actor.write(-0x1FE,1,0);
            if(signed8(actor.read(-0x1C5))<0)break;
            if(actor.read(0x2C)&mask){
              if(actor.read(0xBC)||context.ultra){actor.write(0xA8,1,0);break;}
              actor.write(0x50,2,0x3F);actor.write(0x52,2,0x3F);actor.write(0xA8,1,value);
            } else {
              if(!window)break;
              actor.write(-0x200,1,mask);actor.write(-0x1FF,1,value);actor.write(-0x1FE,1,divide(window<<8,signed16(actor.read(0x42,2))));
            }
            if(extended){actor.write(-0x1D3,1,value);actor.write(-0x1D4,1,duration);}
            break;
          }
          case 0x91: {
            // KI2 PUSH_OPPONENT (8800D430): the opponent's +7C / +80 = arena direction (negated when P1 pushes),
            // +84 = speed << 4, +86 = deceleration << 4
            if(actor.definition.game!==2){actor.script=at;throw new Error('Unimplemented native KI1 opcode 91 at '+at.toString(16));}
            const speed=byte(),decel=byte(),side=context.side||0,target=context.actors?.[side^1];if(!target)throw new Error('Native push requires opponent');
            const [x,z]=context.cameraDirection||[256,0],sign=side?1:-1;
            target.write(0x7C,2,x*sign);target.write(0x80,2,z*sign);target.write(0x84,2,speed<<4);target.write(0x86,2,decel<<4);break;
          }
          case 0xA4: {
            // KI2 8800D624: every projectile of mine (type 12, +54 = side) loses its live hitboxes (88008A7C clears the slot's
            // hitbox entries, like Hitboxes.clear); the projectiles themselves keep running
            if(actor.definition.game!==2){actor.script=at;throw new Error('Unimplemented native KI1 opcode a4 at '+at.toString(16));}
            if(!context.hitboxes)throw new Error('Native projectile hitbox clear requires the hitbox pool');
            byte();byte();const side=context.side||0,list=context.actors||[];
            for(let index=2;index<Math.min(list.length,40);index++){const p=list[index];if(p&&p.read(0)===0x12&&p.read(0x54)===side)context.hitboxes.clear(index);}
            break;
          }
          case 0x1F: case 0x20: {
            // SET_ANIM_RATE_BOTH (KI1 880073E0 / KI2 8800B7C4; 20 only after contact, +2C bit 6): both fighters'
            // +40 / +42 = their base rates +4C / +4E plus the signed operands
            const da=signed8(byte()),db=signed8(byte());if(op===0x20&&!(actor.read(0x2C)&0x40))break;
            for(const f of (context.actors||[]).slice(0,2))if(f){f.write(0x40,2,f.read(0x4C,2)+da);f.write(0x42,2,f.read(0x4E,2)+db);}
            break;
          }
          case 0x2E: {
            // HOLD_WHILE_STEERING (KI1 88007710 / KI2 8800BB90): with a projectile out (+A6), holding a button in the mask
            // loops back 6 bytes (keeps the pose); releasing it ends steering (+60 = 0) on every projectile of mine
            const mask=byte();byte();if(!actor.read(0xA6))break;if((context.held||0)&mask){pc=at-6;break;}
            const side=context.side||0;for(const p of (context.actors||[]).slice(2))if(p&&p.read(0)===0x12&&p.read(0x54)===side)p.write(0x60,1,0);
            break;
          }
          case 0x41: {
            // SOUND_ONCE (KI1 880076C8 / KI2 8800BB48): a sound unless one played in the last 20 frames (8808622E / 887F56FA)
            const id=half(),state=context.sceneState;if(!state)throw new Error('Native sound-once command requires scene state');
            if(!state.soundOnce){state.soundOnce=20;actor.events.push(Object.freeze({kind:'sound',game:actor.definition.game,id}));}
            break;
          }
          case 0x64: {
            // KI2 IF_FAR_GOTO (8800CD54): fighter distance (887F56B4 >> 8) - the opponent's width (8803032C by type) - radius >= 0
            const radius=byte(),to=pointer(),opponent=context.opponent;if(!opponent)throw new Error('Native distance branch requires opponent');
            const type=opponent.definition.game===2?opponent.read(0):KINative.counterpartType(opponent.read(0));
            if((((context.fighterDistance||0)>>8)-image.u8(0x8803032C+type)-radius)>=0)pc=to;
            break;
          }
          case 0x7F: {
            // KI2 HITBOX_FIXED (8800A6D0): HITBOX with the stock box at 8800A7D4; sets 887F7A84 (the hit is a special contact)
            if (!context.hitboxes || context.actorIndex === undefined) { actor.script = at; throw new Error('Native hitbox command requires attack pool and actor index'); }
            const life=byte(),record=byte(),coordinates=[0,1,2,3].map(n=>signed16(image.u16(0x8800A7D4+n*2)));
            if(context.sceneState)context.sceneState.specialContact=1;
            const slot=context.hitboxes.add(actor,context.actorIndex,life,record,coordinates);if(slot!==null&&context.sceneState?.comboAwardTimer)context.sceneState.comboAwardTimer=40;break;
          }
          case 0x83: {
            // KI2 SET_X1B4_RATE (8800D1EC): ext -1B4 = a, -1B3 = max(1, b * 256 / rate)
            const a=byte(),b=byte();actor.write(-0x1B4,1,a);actor.write(-0x1B3,1,Math.max(1,divide(b<<8,signed16(actor.read(0x42,2)))));break;
          }
          case 0x90: {
            // KI2 SET_ANIM_RATE_ABS (8800B73C): +40 / +4C and +42 / +4E = the operands, 0 = the default rates (887FEA2C)
            const a=byte(),b=byte(),rates=context.rates===undefined?0x01000100:context.rates;
            const x=a||rates&0xFFFF,y=b||rates>>>16;actor.write(0x40,2,x);actor.write(0x4C,2,x);actor.write(0x42,2,y);actor.write(0x4E,2,y);break;
          }
          case 0x96: {
            // KI2 LEAP_TO_OPP (8800CDB4): +28 = fighter distance / frames, +3C = gravity, +10 = (gravity >> 1) * frames
            const frames=byte(),gravity=byte();if(!frames)throw new Error('Native leap needs a frame count');
            actor.write(0x28,2,Math.floor(((context.fighterDistance||0)>>>0)/frames));actor.write(0x3C,2,gravity);actor.write(0x10,4,Math.imul(gravity>>1,frames));break;
          }
          case 0x97: {
            // KI2 DEC_OPP_58 (8800D4E0): on fighter (operand ^ side), +58 / +5A (0 = 1000) -= amount, floor 80
            const who=byte(),amount=byte(),f=context.actors?.[(who^(context.side||0))&1];if(!f)throw new Error('Native rate command requires fighters');
            let v=signed16(f.read(0x58,2))||0x1000;v-=amount;if(v<0x81)v=0x80;f.write(0x58,2,v);f.write(0x5A,2,v);break;
          }
          case 0x9D: {
            // KI2 CLR_OPP_CANCEL_IF_COMBOED (8800D58C, 2 bytes): a reacting opponent (+2C bit 4) loses its cancel (+50, +A8, -1D4)
            const o=context.opponent;if(o&&(o.read(0x2C)&0x10)){o.write(0x50,4,0);o.write(0xA8,1,0);o.write(-0x1D4,2,0);}
            pc=at+2;break;
          }
          case 0xA1: {
            // KI2 RESET_ANIM_RATES (8800D5DC): both fighters' +40 / +4C = the default rates (887FEA2C)
            byte();byte();const fk=context.sceneState?.finalKO;
            if(fk&&globalThis.KINativeFinalKO&&(context.actors||[]).length>=2)KINativeFinalKO.restoreRates(fk,context.actors);   // the match's immutable normal words (EA2C)
            else{const rates=context.rates===undefined?0x01000100:context.rates;for(const f of (context.actors||[]).slice(0,2))if(f){f.write(0x40,4,rates);f.write(0x4C,4,rates);}}
            break;
          }
          case 0xA2: {
            // KI2 GOTO_CHAR_SCRIPT (8800D608): continue at the fighter type's script (8803192C)
            pc=image.u32(0x8803192C+actor.read(0)*4);break;
          }
          case 0x26: {
            // REPEAT_PREV_IF (KI1 88007504 / KI2 8800B914): loads +A6 but branches on v0, which the dispatcher never sets -
            // a source bug; with v0 clear it falls through as a 2-byte no-op (no fighter script uses it)
            pc=at+2;break;
          }
          case 0x87: {
            // KI2 8800B81C: op 23's relative placement with the offset doubled and without 887F7A09 (placement flag)
            const offset=signed8(byte())*2;byte();if(!context.opponent)throw new Error('Native relative placement requires an opponent');
            KINativePlacement.relative(actor,context.opponent,offset,{...context,sceneState:undefined});break;
          }
          case 0xA7: {const ignored=byte(),set=byte();KINativeArtStreamKI2.request(actor,op,ignored,set,context);break;}

          case 0x8C: {   // KI2 SPAWN_PARTICLES (8800D32C): 64 sparkles converging on (x + dx, y + dy); reached by KI2 Jago's move 1F
            const dx=signed8(byte()),dy=byte();
            if(actor.definition.game===2&&context.particles){context.particles.implode(image,actor,dx,dy);break;}
            actor.script=at;throw new Error('Native KI'+actor.definition.game+' opcode 8c needs the KI2 particle pool');
          }
          case 0x51: {
            if(actor.definition.game!==1){actor.script=at;throw Error('KI2 split clone is not connected');}
            // KI1 88007FF8: freeze a copy of the victim's current art, then separate the two halves vertically.
            const velocity=signed16(half()),v=actor.finisherDeath?.custom?actor:context.opponent;if(!v||!context.spawn)throw Error('Split clone requires opponent and actor pool');
            const clone=new KINative.Actor(v.definition);new Uint8Array(clone.fields.buffer).fill(0);
            clone.ownerIndex=(context.side||0)^(v===actor?0:1);clone.finisherBank=v.finisherBank;clone.write(0,1,32);
            for(const field of [4,8,0x0C,0x8C,0x34,0x14,0x24])clone.write(field,4,v.read(field,4));
            clone.write(0x55,1,v.read(0));clone.write(0x10,4,velocity);clone.write(0x40,4,0x01000100);
            context.spawn(clone);v.write(0x10,4,-0x400);break;
          }
          case 0x7B: case 0x89: {
            // Decoded (ki-arcade/docs/engine.md) but reached by no fighter move in either game (move audit): 51 SPLIT_CLONE (a
            // type-20 copy of the fighter, gravity + mover), 7B SPAWN_37 (a type-37 particle aura on the owner), 89 SPAWN_30
            // (a type-30 effect child)
            actor.script=at;throw new Error('Native KI'+actor.definition.game+' opcode '+op.toString(16)+' (reached by no fighter move) is not connected');
          }
          case 0x93: case 0x94: {
            // KI2 IF_IS_TARGET_GOTO (8800D480 / 8800D4C8): the combo-end holder (887FEA04, sceneState.comboEndOwner) is
            // 93: me (a projectile: its owner's fighter; other actors never match) / 94: P2 if I am P1's fighter, else P1
            const to=pointer(),side=context.side||0,owner=context.sceneState?.comboEndOwner;let fighter=-1;
            if(op===0x93){if(actor.read(0)===0x12||actor===context.actors?.[side])fighter=side;}
            else fighter=actor===context.actors?.[0]?1:0;
            if(owner!==undefined&&owner!==null&&owner===fighter)pc=to;
            break;
          }
          case 0x5F: case 0x68: case 0x8A: case 0x99: {
            const to=pointer(),target=context.opponent;if(!target)throw new Error('Native combo branch requires opponent');
            const allowed=op===0x68?actor.read(-0x1F3):(op===0x99?actor.read(0x8D)===1:actor.read(0x8D))&&(target.read(0x2C)&0x10);
            if(allowed && ([0x8A,0x99].includes(op)||(target.read(0x98,4)|0)<0x600))pc=to;
            break;
          }
          case 0x3C: {
            const id=byte();byte();
            if(actor.definition.game===1){if(!context.aiHints||!context.opponent)throw new Error('Native AI hint command requires hint state and opponent');context.aiHints.hint(context.opponent,id,context.random);}
            break;
          }
          case 9: {
            let source=context.threatActor||context.opponent;
            if(!actor.read(0x5E)||(source&&source.read(0)===18&&source.read(0x61)===20)){actor.write(0x88,1,0);break;}
            if(!source)throw new Error('Native guard loop requires threat actor');
            const difference=(source.read(0x68,4)-actor.read(0x68,4))|0,back=difference>=0?256:512;
            if((context.held||0)&back)pc-=4;
            break;
          }
          case 0x11: actor.write(0x28, 2, half()); orientVelocity(); break;
          case 0x57: {
            let from = signed16(half()); const to = signed16(half());
            let duration = half(); if (actor.definition.game === 1) duration &= 255;
            if (from === 0x7777) from = signed16(actor.read(0x28, 2));
            let ticks = divide(duration * 256, signed16(actor.read(0x42, 2)));
            if (actor.definition.game === 2) ticks = Math.max(1, ticks);
            actor.write(0xC2, 1, ticks); actor.write(0x2A, 2, divide(to - from, ticks));
            actor.write(0x28, 2, from); orientVelocity(); break;
          }
          case 0x13: case 0x4D: {
            if (op === 0x4D) { byte(); byte(); }
            if (!context.opponent) { actor.script = at; throw new Error('Native facing command requires opponent'); }
            const difference = (actor.read(0x68, 4) - context.opponent.read(0x68, 4)) | 0;
            actor.write(0x24, 1, ((difference >>> 24) & 4) - 2);
            const [x, z] = context.cameraDirection || [256, 0];
            actor.write(0x74, 4, x); actor.write(0x78, 4, z); break;
          }
          case 0x2C: case 0x2D: case 0x38: case 0x7C: {
            const id = half(), side = context.side || 0;
            if (op === 0x2C || op === 0x7C) {
              const samples = actor.definition.soundGroup(id);
              if (samples.length) actor.events.push(Object.freeze({ kind: 'character-sound', game: actor.definition.game, side, speakerSide: side, group: id, samples, ...(op === 0x7C ? {bankOffset:4000} : {}) }));
            } else actor.events.push(Object.freeze({ kind: 'sound', game: actor.definition.game, id: id + (op === 0x38 && side ? 2000 : 0), ...(op === 0x38 ? {bankSide: side} : {}) }));
            break;
          }
          case 0x3D: case 0x3E: {
            // KI1 PROJECTILE_CATCH (88007A64) / RELAUNCH (88007B28).
            if(actor.definition.game!==1){actor.script=at;throw new Error('Unimplemented native KI2 opcode '+op.toString(16)+' at '+at.toString(16));}
            const args=[byte(),byte()];globalThis.KINativeBatsKI1?.command(actor,args,context,op===0x3D);
            break;
          }
          case 0x40: {
            // SPAWN_SPARK (KI1 88007BB4 / KI2 8800C1EC): emitter 8800A398 / 88012358 (id, row) at this actor, count +38 = third
            // operand (native-sparks.js).
            const id=byte(),row=byte(),count=byte();byte();
            if(context.sparks)context.sparks.emit(actor.definition.image,actor,context.actorIndex??context.side??0,id,row,{count,direction:context.cameraDirection});
            break;
          }
          case 0x3F: {
            // KI2 8800BB10: the fighter's own sound group, on the opponent's side (KI1 3F is SFX_OPP, handled with 30)
            if(actor.definition.game!==2){const id=half(),target=context.opponent;if(!target)throw new Error('Native opponent voice requires opponent');const samples=target.definition.soundGroup(id);if(samples.length)actor.events.push(Object.freeze({kind:'character-sound',game:target.definition.game,side:(context.side||0)^1,speakerSide:(context.side||0)^1,group:id,samples}));break;}
            const id=half(),samples=actor.definition.soundGroup(id);
            if(samples.length)actor.events.push(Object.freeze({kind:'character-sound',game:2,side:(context.side||0)^1,speakerSide:context.side||0,group:id,samples}));break;
          }
          case 0x30: {
            const id=half(),target=context.opponent;if(!target)throw new Error('Native opponent voice requires opponent');
            const samples=target.definition.soundGroup(id);
            if(samples.length)actor.events.push(Object.freeze({kind:'character-sound',game:target.definition.game,side:(context.side||0)^1,speakerSide:(context.side||0)^1,group:id,samples}));break;
          }
          case 0x1B: case 0x1C: case 0x1D: case 0x1E: {
            const dx = signed8(byte()), dy = signed8(byte());
            if (op >= 0x1D && !(actor.read(0x2C) & 0x40)) break;
            const offset = op === 0x1B || op === 0x1D ? 0x4C : 0x40;
            actor.write(0x40, 2, actor.read(offset, 2) + dx);
            actor.write(0x42, 2, actor.read(offset + 2, 2) + dy); break;
          }
          case 0x18: case 0x3B: { const to = pointer(), mask = op === 0x18 ? 0x80 : 0xC0; if (actor.read(0x2C) & mask) pc = to; break; }
          case 0x60: actor.write(0x50, 2, half()); break;
          case 0x61: actor.write(0x52, 2, half()); break;
          case 0x62: actor.write(0x84, 2, half()); break;
          case 0x63: actor.write(0x86, 2, half()); break;
          case 0x66: actor.write(-0x1DC, 2, half()); break;
          case 0x71: actor.write(-0x1CC, 1, actor.read(-0x1CC) - 1); break;
          case 0x75: actor.write(-0x1F0, 1, byte()); actor.write(-0x1EF, 1, byte()); break;
          case 0x9A: {const word=half();if(!context.sceneState)throw Error('Native screen pulse requires scene state');KINativeScreenEffects.setPulse(context.sceneState,word);break;}
          case 0x9B: byte(); byte(); actor.write(-0x1E0, 2, 0xFF01); actor.write(0x54, 2, Math.max(0x80, actor.read(0x54, 2) - 0x1E00)); break;
          case 0x9C: actor.write(0x3C, 2, 0x60); break;
          case 0x9E: actor.write(0xC0, 2, 0); break;
          case 0x9F: actor.write(0x2E, 2, 2); break;
          case 0xA0: actor.write(0x84, 4, 0); break;
          case 2: { const n = signed16(half()); if ((actor.read(0x98, 4) | 0) < 256) actor.write(0x10, 4, n); break; }
          case 5: case 0x0D: {
            let mask;
            if (actor.definition.game === 2) {
              mask = half();
              if (mask >= 0x100 && signed8(actor.read(0x24)) < 0) mask ^= 0x300;
            } else { mask = byte(); byte(); }
            const to = pointer(); if ((context.held || 0) & mask) pc = to; break;
          }
          case 0x0A: { const mask = half(), to = pointer(); actor.write(0x60, 4, mask); actor.write(0x64, 4, to); break; }
          case 0x0C: { const to = pointer(); actor.reactionTiming=null;actor.write(0x60, 4, 0); actor.write(0x64, 4, 0); pc = to; break; }
          case 0x0E: actor.write(0x10, 4, signed16(half())); break;
          case 0x0F: actor.write(0x28, 2, signed16(actor.read(0x28, 2)) >> 1); break;
          case 0x22: actor.write(0x94, 1, 0); break;
          case 0x2F: case 0x5A: {
            const field = byte() - (op === 0x5A ? 0x200 : 0), delta = signed8(byte());
            if (field === -0x1FB && delta < 0 && !context.finisher) context.stats?.superMove(context.actorIndex);
            actor.write(field, 1, Math.max(0, actor.read(field) + delta)); break;
          }
          case 0x34:   // KI1 88007854 / KI2 8800BEC4: four-byte command, including two padding bytes.
            byte(); byte();
            if (actor.definition.game === 2) { const n = actor.read(0xF3) + 1; if (n < 7) { actor.write(0xF3, 1, n); context.particles?.orbit(context.actorIndex, n, actor); } }
            else { const before=actor.read(0xBB);if(before<5){const n=before+1;actor.write(0xBB,1,n);context.particles?.orbit(context.actorIndex,n,actor);} }
            break;
          case 0x37: actor.write(0x0C, 4, actor.read(0x0C, 4) - actor.read(0x98, 4)); actor.write(0x98, 4, 0); break;
          case 0x3A: case 0x95: { const field = byte() - (op===0x95?512:0), n = byte(), to = pointer(); if (actor.read(field) === n) pc = to; break; }
          case 0x58: case 0x59: { const field = byte() - 0x200, n = byte(); actor.write(field, op === 0x58 ? 2 : 1, n); break; }
          case 0x5D: { const to = pointer(); actor.write(-0x1E8, 4, pc); pc = to; break; }
          case 0x5E: pc = actor.read(-0x1E8, 4); break;
          case 0x76: case 0x77: case 0x78: {
            const field = byte(), mask = byte(), n = actor.read(field);
            actor.write(field, 1, op === 0x76 ? n | mask : op === 0x77 ? n & mask : n ^ mask); break;
          }
          case 0x8B: { const delta = signed8(byte()); byte(); if (delta < 0 && !context.finisher) context.stats?.superMove(context.actorIndex); actor.write(-0x1FB, 1, Math.max(0, Math.min(192, actor.read(-0x1FB) + delta))); break; }
          case 0x8D: {
            const delta=signed8(byte()),minimum=byte();
            if(actor.read(-0x1E2)>=minimum){if(delta<0&&!context.finisher)context.stats?.superMove(context.actorIndex);actor.write(-0x1FB,1,Math.max(0,Math.min(192,actor.read(-0x1FB)+delta)));}break;
          }
          case 0x88: {
            byte();const mask=byte(),seen=actor.read(-0x1AC);
            if(!(seen&mask)){actor.write(-0x1AC,1,seen|mask);actor.write(0xBB,1,actor.read(0xBB)+1);}break;
          }
          case 0x65: {
            const gravity=byte(),offset=signed8(byte()),cap=byte();byte();
            let distance=Math.max(1,((context.fighterDistance||0)-(offset<<8))|0);if(cap)distance=Math.min(distance,cap<<8);
            const speed=(signed16(actor.read(0x28,2))+Math.imul(actor.read(0xC2),signed16(actor.read(0x2A,2))))|0;
            const rate=(Math.imul(signed16(actor.read(0x40,2)),speed)|0)>>7;
            actor.write(0x3C,2,gravity);actor.write(0x10,4,Math.imul(divide(distance,rate),gravity));break;
          }
          case 0x6B: {
            let amount=byte();byte();const health=actor.read(0x54,2),other=context.opponent;
            if(!other)throw new Error('Native scaled life cost requires opponent');
            let next=0;
            if(health>256){
              const count=Math.max(0,other.read(0x8D)+signed8(other.read(-0x1CC)));
              amount=Math.imul(image.u16(0x88030262+count*2),amount)|0;
              if(count>=2&&health<actor.read(0xFA,2))amount>>=2;
              next=Math.max(128,health-amount);
            }
            delete actor.rallyTimer;
            if(!context.bubbleDamage||context.finisher||context.ultra){actor.write(0x54,2,next);if(context.actorIndex<2)context.stats?.comboPayout(context.actorIndex^1,Math.max(0,health-next));}break;
          }
          case 0x98: { const field = byte(), delta = signed8(byte()); actor.write(field, 2, signed16(actor.read(field, 2)) + delta); break; }
          case 1: { const f = byte(), n = byte(); actor.write(f, 2, n); break; }
          case 6: { const n = half(); actor.write(0x50, 2, n); actor.write(0x52, 2, n); break; }
          case 7: pc = pointer(); break;
          case 0x12: { const f = byte(), n = byte(); actor.write(f, 1, n); break; }
          case 0x2B: {
            const field=byte(),value=byte(),target=context.opponent;if(!target)throw new Error('Native opponent field command requires opponent');
            // +95 bit 1 hides a KI1 fighter (KI1 draw), not a KI2 one: a KI2 script setting it on a KI1 opponent (Combo's Ultimate)
            // made that opponent vanish, where a KI2 opponent stays drawn
            if(!(field===0xDC&&value===1&&target.read(field)===3))target.write(field,1,field===0x95&&actor.definition.game===2&&target.definition.game===1?value&~2:value);break;
          }
          case 0x14: actor.script = 0; actor.ended = true; return;
          case 0x15: case 0x84: {
            if(!context.spawn) {actor.script=at;throw new Error('Native projectile command requires scene actor allocation');}
            const parameters=Array.from({length:6},()=>byte());
            if(context.blitzNoProjectiles&&!context.finisher&&!context.ultra&&actor.read(0)<16)break;   // Blitz No Projectiles: a fighter's projectile is not thrown (finishers and Ultras keep theirs)
            context.spawn(KINativeProjectiles.spawn(actor,parameters,context,op===0x84));break;
          }
          case 0x21: actor.write(0x94, 1, byte()); byte(); break;
          case 0x25: { const ticks=byte();byte();const fd=actor.finisherDeath;if(fd?.started&&fd.custom&&(fd.custom.shake??'sync')!=='source'){fd.sourceShake??=ticks;break;}actor.events.push(Object.freeze({kind:'screen-shake',ticks,game:actor.definition.game}));break; }   // a custom finisher reaction's victim: animation-edits.js shakes on the edited timing   // ticks: the shake pattern (1-7; native-world startHitShake)
          case 0x35: {
            // MORPH_INTO_OPPONENT (Spinal; KI1 880078E8, KI2 8800BF60): keep own type / palette in +BC / +BD, become the
            // opponent's type (its moves, inputs, records; palette | 0x80) and queue its move n from the morph table.
            // Cross-game opponents have no data in this program: Spinal takes their counterpart from his own game; with
            // no counterpart (KI2 Tusk / Kim Wu / Maya / Gargos, KI1 Thunder / Cinder / Riptor / Eyedol) he becomes one of
            // his own game's fighters the other cast lacks, at random (KINativeMorph.choices).
            const n=byte();byte();const opponent=context.opponent;if(!opponent)throw Error('Native morph requires an opponent');
            const game=actor.definition.game,same=opponent.definition.game===game,choices=same?null:KINativeMorph.choices(game,opponent.read(0));
            const type=same?opponent.read(0):choices?choices[((context.random?context.random():0)+(context.frameCounter||0)>>>0)%choices.length]:KINative.counterpartType(opponent.read(0));
            actor.write(0xBC,1,actor.read(0));actor.write(0xBD,1,actor.read(0x8C));
            actor.write(0x8C,1,(same?opponent.read(0x8C):6*(type-1)+1)|0x80);actor.write(0,1,type);
            actor.write(0xBF,1,actor.definition.image.u8((game===1?0x880340AA:0x88030541)+type*16+n));
            actor.definition=actor.definition.image.fighter(type);
            if(game===2){actor.script=pc;actor.timer=0;return;}   // KI2 stores the script and ends the step
            break;
          }
          case 0x36: {
            const id=byte();byte();let next=id;
            if(actor.definition.game===2 && actor.read(0)===6 && (actor.read(0x95)&16) && !actor.read(-0x1FB))next=0x22;
            else if(!actor.read(0xBC))break;
            if(actor.read(0xBC)){
              const type=actor.read(0xBC),palette=actor.read(0xBD);actor.write(0,1,type);actor.write(0xBC,4,0);actor.write(0x8C,1,palette);actor.definition=actor.definition.image.fighter(type);
            }
            KINativeMoves.start(actor,next,context);pc=actor.script;break;
          }
          case 0x24: actor.write(0xA4, 1, byte()); byte(); break;
          case 0x4F: {   // CPU_HEAL (KI1 88007F94 / KI2 8800C758): +54 += s16, cap 0x7800; KI1 and KI2 Gargos only when CPU-run (+3)
            // The native world never sets +3 on a fighter (it marks a non-hittable actor in combat); a CPU-run fighter is
            // context.cpuControlled. Without it CPU Eyedol / Gargos played their heal and gained nothing.
            const amount=signed16(half());if((actor.definition.game===1||actor.read(0)===11)&&!actor.read(3)&&!context.cpuControlled)break;
            actor.write(0x54,2,Math.min(0x7800,(amount+actor.read(0x54,2))|0));break;
          }
          case 0x28: actor.write(0x52, 2, half()); break;
          default: actor.script = at; throw new Error('Unimplemented native KI' + actor.definition.game + ' opcode ' + op.toString(16) + ' at ' + at.toString(16));
        }
      }
      throw new Error('Native script instruction budget exceeded');
    }
  }
  globalThis.KINativeVM = VM;
})();








