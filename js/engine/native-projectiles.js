// Source projectile spawn capsules. Ownership uses scene indices, never shared arcade RAM.
(function(){
'use strict';
 const sharedData=new WeakMap();   // decoded shared-child entries per program image
const s8=n=>n<<24>>24,s16=n=>n<<16>>16;
function spawn(owner,parameters,context={},alternate=false){
 if(parameters.length!==6)throw new Error('Projectile spawn requires six parameters');
 const a=new KINative.Actor(owner.definition);new Uint8Array(a.fields.buffer).fill(0);
 const [x,y,move,speed,vertical,kind]=parameters,game=owner.definition.game;
 a.write(0,game===1?1:2,game===1||context.stage===5?0x13:0x113);
 a.write(0x7F,1,x);a.write(8,1,y);a.write(0x20,1,move);
 a.write(0x84,game===1?4:2,(s8(speed)<<4)>>(alternate?1:0));
 a.write(0x54,1,context.actorIndex||0);a.write(0x55,1,owner.read(0));a.write(0x8C,1,owner.read(0x8C));
 a.write(0x63,1,kind);a.ownerIndex=context.actorIndex||0;
 if(game===1){a.write(0x11,1,vertical);return a;}
 a.write(0x98,4,alternate?0x4100:0x4000);a.write(0x10,4,s8(vertical)<<8);
 // B4 is a source pointer. Native consumers only need a stable nonzero owner handle.
 a.write(0xB4,4,context.ownerHandle===undefined?a.ownerIndex+1:context.ownerHandle);
 let mode=kind;
 if(mode===99){const limit=((context.fighterDistance||0)>>>8)-4;if(limit<s8(x))a.write(0x7F,1,limit);mode=0;}
 if(!(s8(y)&254)&&mode<100){const rate=s16(owner.read(0x40,2))>>>0;if(!rate)throw new Error('Zero projectile owner rate');a.write(0xA4,2,Math.floor((mode<<8)/rate));mode=0;}
 a.write(0x63,1,mode);
 const random=()=>{if(!context.random)throw new Error('Projectile variant requires scene randomness');return context.random()>>>0;};
 const divide=(n,d)=>{if(!d)throw new Error('Zero projectile trajectory divisor');return Math.trunc(n/d)|0;};
 if(kind>=100){
  a.write(0xF9,1,kind);
  if(kind<190){
   if(kind>=120){
    a.write(0x84,2,a.read(0x84,2)+((random()&255)<<1));
    a.write(0x10,4,((random()&255)-128)<<1);
    a.write(0x0C,2,a.read(0x0C,4)+((random()&63)<<8));return a;
   }
   if(kind!==103&&kind!==106&&!(kind===101&&[3,10].includes(owner.read(0)))){
    let height;
    if(kind===101&&![3,10].includes(owner.read(0)))height=a.read(8)<<8;
    else {a.write(0x7F,1,(random()&63)-32);const r=random()&63;a.write(8,1,r+(r>>>1)+128);height=(a.read(8)-40+(random()&63)-32)<<8;}
    const duration=divide(context.fighterDistance||0,s16(a.read(0x84,2)));
    a.write(0x10,4,-divide(height,duration));
   }
  }
  a.write(0x63,1,0);
 }
 return a;
}
function initialize(a,actors,context={}){
 const game=a.definition.game,owner=actors[a.read(0x54)],move=a.definition.move(a.read(0x20));
 if(!owner)throw new Error('Projectile owner is missing');
 a.write(0x8A,2,move.hitClass);a.script=move.script;a.write(0x1C,1,move.animation);a.write(0x34,game===1?4:2,move.animation);
 a.timer=0;a.write(0x14,4,0);a.write(0x2C,2,move.flags);
 let anchor=owner,height=a.read(8);
 if(game===2&&!(height&254)){a.write(0xF8,1,18);a.write(8,1,0);if(!height)anchor=actors[a.read(0x54)^1];height=0;}
 if(!anchor)throw new Error('Projectile anchor is missing');
 a.write(0x24,1,owner.read(0x24));a.write(4,4,anchor.read(4,4));a.write(8,4,anchor.read(8,4));
 a.write(0x0C,4,anchor.read(0x0C,4)+(height<<8)-(game===2&&!height?anchor.read(0x98,4):0));
 const rates=game===1?0x01000100:context.rates===undefined?0x01000100:context.rates;
 a.write(0x40,4,rates);a.write(0x4C,4,rates);
 let x=anchor.read(0x74,4)|0,z=anchor.read(0x78,4)|0;
 if(a.read(0x54)){x=-x;z=-z;}
 if(game===2&&a.read(0x98,4)===0x4100){x<<=1;z<<=1;}
 a.write(0x7C,2,x);a.write(0x80,2,z);
 if(game===1){a.write(0x94,1,0x60);a.write(0x98,4,0x4000);a.write(0,1,18);return true;}
 if(!a.read(0xF9)){
  const delay=a.read(0xA4);a.write(0x94,1,0x60);
  if(delay){a.write(0xA4,2,delay<<8);return false;}
 }
 a.write(0,1,18);return true;
}
// The shared arena supplies terrain/camera limits. Character-specific returning weapons,
// particle emitters and their impact actors have separate update routines still to port.
// KI1 contact -> LAB_88004B24. With +2C bit 7: unless bit 5, 880041A0 moves the projectile a fixed 1800 (0 below speed
// 100) along +7C / +80; then 88004188 moves it by +7E or +84 and that step (88087B20 / 24) is the burst's spray. Both
// decay +84 by +86. Speed for 8800AD0C: +84 + 680. Burst only when the impact record's mode (+6) is 0.
function impactBurstKI1(a,context){
 const image=a.definition.image,flags=(a.read(0x2C)<<24)>>24,entry=(flags<0?0x88034214:0x8803421C)+a.read(0xCD)*16;
 const s16=n=>n<<16>>16,dir=[s16(a.read(0x7C,2)),s16(a.read(0x80,2))],decay=()=>{const v=a.read(0x84,2)-a.read(0x86,2);a.write(0x84,2,v<1?0:v);};
 const shift=d=>{const step=[Math.imul(d,dir[0])>>8,Math.imul(d,dir[1])>>8];a.write(4,4,(a.read(4,4)+step[0])|0);a.write(8,4,(a.read(8,4)+step[1])|0);decay();return step;};
 let spray=[0,0];
 if(flags<0){
  if(!(flags&0x20)){a.write(0x7E,2,0);spray=shift(a.read(0x84,2)<0x100?0:0x1800);}   // 880041A0
  const u=a.read(0x7E,2)||a.read(0x84,2);if(u){a.write(0x7E,2,0);spray=shift(u);}   // 88004188
 }
 if(image.u16(entry+6))return;
 context.particles?.burst(image,{x:a.read(4,4)|0,z:a.read(8,4)|0,y:a.read(0x0C,4)|0,ramps:[a.read(0x8E),a.read(0x8E)],speed:(a.read(0x84,2)+0x680)&0xFFFF,vx:spray[0],vz:spray[1],impact:true,hitStrength:a.hitStrength});
}
class Scene {
 constructor(actors,pool,vm){this.actors=actors;this.pool=pool;this.vm=vm;this.errors=new Map();}
 add(actor){
  let index=2;while(index<32&&(this.actors[index]?.read(0)||this.reserved?.(index)))index++;
  if(index===32)return null;
  // Keep the native actor array dense when source stage slots are reserved.
  // Existing simulation consumers visit inactive actors as well as live ones.
  for(let i=2;i<index;i++)if(!this.actors[i]){const empty=new KINative.Actor(actor.definition);empty.write(0,1,0);this.actors[i]=empty;}
  this.pool.clear(index);this.errors.delete(index);this.actors[index]=actor;return index;
 }
 remove(index){
  for(const target of this.actors)if(target&&(target.read(0x5C)===index+1||target.read(0x5E)===index+1)){
   target.write(0x5C,1,0);target.write(0x88,1,0);target.write(0x5F,1,10);
  }
  const a=this.actors[index];if(a)a.write(0,1,0);this.pool.clear(index);this.errors.delete(index);
 }
 explodeRound(index,context){
  const a=this.actors[index];if(!a||![18,19,32,33].includes(a.read(0)))return false;
  // Waiting shots have not appeared yet. Orbiting bats are resources, not flying shots.
  if(a.bat&&a.read(0x61)<22)return false;
  if(a.read(0)!==19){const ramp=a.read(0x8E);context.particles?.burst(a.definition.image,{x:a.read(4,4)|0,z:a.read(8,4)|0,y:a.read(0x0C,4)|0,ramps:[ramp,ramp],speed:0x680,vx:0,vz:0,impact:true,hitStrength:a.hitStrength});
   a.events.push({kind:'sound',game:a.definition.game,id:0x119B});
  }
  if(a.bat){const owner=this.actors[a.ownerIndex];if(owner)owner.write(0xE0,1,Math.max(0,owner.read(0xE0)-1));}
  if(context.onEvents&&a.events.length)context.onEvents(a.events);a.events.length=0;this.remove(index);return true;
 }
 clear(){for(let i=2;i<this.actors.length;i++)this.remove(i);this.actors.splice(2);}
 tick(contextFor){
  for(const a of this.actors.slice(0,2))a.write(0xA6,1,0);
  for(let index=2;index<this.actors.length;index++){
   const a=this.actors[index];if(!a?.read(0)||this.errors.has(index))continue;
   try{
    const context=contextFor(index),owner=this.actors[a.read(0x54)];
    if(a.bat){KINativeBatsKI1.tick(a,index,this,context);if(context.onEvents)context.onEvents(a.events);a.events.length=0;continue;}
    if(a.flareGhost){if(!KINativeHitFlareKI1.step(a,context,this.vm))this.remove(index);if(context.onEvents)context.onEvents(a.events);a.events.length=0;continue;}
    if(a.hitEffect){if(!KINativeHitEffects.tick(a,context,this.vm))this.remove(index);if(context.onEvents)context.onEvents(a.events);a.events.length=0;continue;}
    if(!owner)throw new Error('Native projectile owner is missing');
    if(a.definition.game===1&&a.read(0)===32){
     // KI1 FightFrame type 0x20: frozen frame, vertical motion and mover only; no VM/floor/lifetime.
     KINativePhysics.vertical(a);KINativePhysics.knockback(a);context.drawOrder?.set(index,1);continue;
    }
    if(a.read(0)===33){if(!KINativeBeams.tick(a,context))this.remove(index);continue;}
    // KI2 shared-bank children (child 122: Orchid move 100 / Sabrewulf move 56, palette 80..FE): type 20 initializes to
    // type 21 and runs its own lifecycle (native-shared-children-ki2.js, Codex; 062A8 / 064D0), not the type-30 physics
    if(a.definition.game===2&&(a.read(0)===20||a.read(0)===21)&&globalThis.KINativeSharedChildrenKI2){
     const image=a.definition.image;let data=sharedData.get(image);if(!data){data=KINativeSharedChildrenKI2.decode(image);sharedData.set(image,data);}
     if(!KINativeSharedChildrenKI2.tick(a,{...context,data},this.vm))this.remove(index);
     if(context.onEvents)context.onEvents(a.events);a.events.length=0;continue;
    }
    if(a.read(0)===30||a.read(0)===20){
     if(!KINativeEffects.tick(a,context,this.vm))this.remove(index);
     if(context.onEvents)context.onEvents(a.events);a.events.length=0;continue;
    }
    if(a.read(0)===19&&a.definition.game===2){
     // KI2 8800652C: initialization that sets a delay (+A5) counts its first frame at once; then type 12 runs this frame
     if(!a.read(0xA5))initialize(a,this.actors,context);
     if(a.read(0)===19){
      if(owner.read(0x2C)&16){this.remove(index);continue;}
      a.write(0xA5,1,a.read(0xA5)-1);if(a.read(0xA5))continue;a.write(0,1,18);
     }
    }
    if(a.read(0)===19){
     if(a.read(0xA5)){
      if(owner.read(0x2C)&16){this.remove(index);continue;}
      a.write(0xA5,1,a.read(0xA5)-1);if(a.read(0xA5))continue;a.write(0,1,18);
     }else if(!initialize(a,this.actors,context))continue;
    }
    if(a.definition.game===2&&a.read(0)===18){
     // native collision orients hitboxes by +68 (world x), which the source handler leaves to its draw pass
     if(KINativeProjectilesKI2.update(a,index,this,context))a.write(0x68,4,a.read(4,4));
     if(context.onEvents)context.onEvents(a.events);a.events.length=0;continue;
    }
    // KI1 FightFrame projectile case 12 (88004520): while the bar-break / round-start READY timer 88086228 is above 1F,
    // every shot but kinds 14 / 15 is flagged as hit (+2C | C0, +38 = 1) and bursts below; from 1F down shots fly normally
    if(a.definition.game===1&&a.read(0)===18&&(context.sceneState?.lightning||0)>0x1F&&![0x14,0x15].includes(a.read(0x61))){a.write(0x2C,1,a.read(0x2C)|0xC0);a.write(0x38,1,1);}
    const beam=a.read(0x61)===11&&a.read(0x63)===2;
    if(a.read(0xF9)||(!beam&&(a.read(0x61)>1||a.read(0x63))))throw new Error('Native projectile variant still needs its source update routine');
    // KI1 880046E4..88004860: Cinder's sustained flame keeps its contact
    // script alive. Interruptions/reflection fade the existing frame for 16
    // updates; they do not advance the hitboxes, animation or physics.
    if(beam&&a.definition.game===1&&(a.read(0x38)||(owner.read(0x2D)&16))){
     if(a.read(0x38)&&a.read(0x38)!==2)owner.script=0x8806766C;
     a.write(0x38,1,2);const fade=a.read(0x97)+2;a.write(0x97,1,fade);
     if(fade>=31)this.remove(index);
     continue;
    }
    // Contact consumption is resolved by the shared combat coordinator. Impact visuals follow.
    if(beam){
     if(a.read(0x2C)&64){
      const target=this.actors[a.read(0x54)^1];a.write(0xCA,2,target.read(0x6A,2));
      if(s8(a.read(0x24))<0)a.write(0xC8,4,target.read(0x6A,2));
      a.clipTargetIndex=a.read(0x54)^1;
     }
    }else if((a.read(0x2C)&64)||a.read(0x38)){
     // KI1 FightFrame projectile case, contact branch -> LAB_88004B24: impact record (88034214 when +2C bit 7, else
     // 8803421C, + +CD * 16) script / sound / mode; mode 0 spawns the impact burst on KI1's particle pool (8800AD0C),
     // speed +84 + 680, spray = the projectile's step (half when +2C bit 5). These are the green star bursts.
     if((a.read(0x2C)&64)&&a.definition.game===1&&a.read(0x63)!==1&&a.read(0x63)!==2)impactBurstKI1(a,context);
     this.remove(index);continue;}
    owner.write(0xA6,1,owner.read(0xA6)+1);context.drawOrder?.set(index,1);
    this.vm.tick(a,1024,context);
    if(a.ended||!a.script){this.remove(index);continue;}
    const initialOffset=a.read(0x7E,2),before=[a.read(4,4)|0,a.read(8,4)|0];KINativePhysics.knockback(a);
    // KI1: the flight trail, one particle every 4th frame while +61 is 0 (8800AD0C at speed 380, FightFrame projectile case)
    if(a.definition.game===1&&!a.read(0x61)&&!((context.frameCounter||0)&3))context.particles?.burst(a.definition.image,{x:a.read(4,4)|0,z:a.read(8,4)|0,y:a.read(0x0C,4)|0,ramps:[a.read(0x8E),a.read(0x8E)],speed:0x380,vx:((a.read(4,4)|0)-before[0])|0,vz:((a.read(8,4)|0)-before[1])|0});
    if(!initialOffset){
     const held=context.held||0;a.write(0x3C,2,a.read(0x60)?held&64?-24:held&128?24:0:0);
     KINativePhysics.vertical(a);a.write(0x98,4,a.read(0x0C,4)-(context.groundHeight||0));
    }
    a.write(0x68,4,a.read(4,4));
    const x=a.read(4,4)|0,ground=context.groundHeight||0;
    if((a.read(0x0C,4)|0)<ground||Math.abs(x-(context.projectileCenter||0))>(context.projectileLimit||320*256)){this.remove(index);continue;}
    if(a.definition.game===1)KINativeProjectilesKI2.clashKI1(a,index,this);   // KI1 8800A7E8, last in its update
    if(context.onEvents)context.onEvents(a.events);a.events.length=0;
   }catch(error){this.errors.set(index,String(error.message||error));if(contextFor(index).onProjectileError)contextFor(index).onProjectileError(index,error);}
  }
 }
}
globalThis.KINativeProjectiles=Object.freeze({spawn,initialize,Scene});
})();
