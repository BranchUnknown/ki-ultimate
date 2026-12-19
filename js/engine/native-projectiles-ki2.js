// KI2 projectile update (type 12 handler 88006660, entered from the type-13 wait at 8800652C). Ported branch for branch:
// owner-hit cancel (+FC), launch delay (+4A), finisher cancel, fade-out (+48 / +38 / +97), the grab-and-carry kinds
// (+F9 121..185 -> 7A / 7B), drop-in kinds (101 lands -> 102 sits; 103 skips physics), bouncing (+63 1), the floor
// (8800F904; native stages are flat), ground impacts, contact impacts (impact table 88030734: script, sound, mode) and
// the projectile-vs-projectile clash (88012B7C). Trails, impact puffs and clash bursts go to the KI2 particle pool
// (native-particles-ki2.js; carry debris 880067FC is not connected); sounds and shakes go out as events. Screen x (+6A) is derived from world x and the camera centre.
(function(){
'use strict';
const s8=n=>n<<24>>24,s16=n=>n<<16>>16;
const IMPACTS=0x88030734,BEAM_LENGTHS=0x88012DC4;
function screenX(a,context){return(((a.read(4,4)|0)-(context.projectileCenter||0))>>8)+160;}
// 8800F72C / 8800F774 (clamped): +10 -= gravity * rate, +0C advances by the new speed * rate
function vertical(a,clamp){
 const rate=s16(a.read(0x40,2)),v=((a.read(0x10,4)<<8)-Math.imul(s16(a.read(0x3C,2)),rate))|0;let speed=v>>8;
 if(clamp!==undefined){if(clamp<=speed)speed=clamp;if(speed<=-clamp)speed=-clamp;}
 a.write(0x10,4,speed);a.write(0x0C,4,(((a.read(0x0C,4)<<8)+(Math.imul(v,rate)>>8))|0)>>8);
}
function decay(a){const v=a.read(0x84,2)-((a.read(0x40,2)*a.read(0x86,2))>>8);a.write(0x84,2,v<1?0:v);}
// 88006004 (unsigned +7E) / 88006030 (a fixed distance)
function move(a,distance){
 let speed=distance;
 if(speed===undefined){speed=a.read(0x7E,2);if(!speed){if(!a.read(0x84,2))return;speed=(a.read(0x84,2)*a.read(0x40,2))>>8;}}
 a.write(0x7E,2,0);a.write(4,4,a.read(4,4)+(Math.imul(speed,s16(a.read(0x7C,2)))>>8));a.write(8,4,a.read(8,4)+(Math.imul(speed,s16(a.read(0x80,2)))>>8));decay(a);
}
function negateDirection(a){a.write(0x7C,2,-s16(a.read(0x7C,2)));a.write(0x80,2,-s16(a.read(0x80,2)));}
function sound(a,id){a.events.push(Object.freeze({kind:'sound',game:2,id}));}
// 880130A4 at the projectile (y = its height unless given), ramp +8E
function puff(a,context,o){context.particles?.burst(a.definition.image,{x:a.read(4,4)|0,z:a.read(8,4)|0,y:a.read(0x0C,4)|0,ramps:[a.read(0x8E),a.read(0x8E)],...o});}
// a mover's step (887F7030 / 887F7034)
function stepOf(a,fn){const x=a.read(4,4),z=a.read(8,4);fn();return{vx:(a.read(4,4)-x)|0,vz:(a.read(8,4)-z)|0};}
// 88008ABC + 88008A6C: anything holding this slot lets go, and its hitboxes end
function release(scene,index){
 for(const target of scene.actors)if(target&&(target.read(0x5C)===index+1||target.read(0x5E)===index+1)){target.write(0x5C,1,0);target.write(0x88,1,0);target.write(0x5F,1,10);}
 scene.pool.clear(index);
}
// 88012D30: a projectile's clash point and radius (beams measure from their tip)
// KI1 8800A9F4 is the same routine over the same bytes at 8800AA88
function clashPoint(p,image,table=BEAM_LENGTHS){
 if(p.read(0x61)!==11)return{x:p.read(4,4)|0,z:p.read(8,4)|0,r:12};
 const length=image.u8(table+p.read(0x14))-5,reach=length-0x4C;
 return{x:(p.read(4,4)+Math.imul(s16(p.read(0x7C,2)),reach))|0,z:(p.read(8,4)+Math.imul(s16(p.read(0x80,2)),reach))|0,r:length};
}
// 88012B7C
function clash(a,index,scene,context){
 for(let i=2;i<scene.actors.length;i++){
  const o=scene.actors[i];if(i===index||!o||o.read(0)!==0x12)continue;
  if(a.read(0x61)===0x16){if(o.read(0x61)!==0x16||o.read(0xF8)||o.read(0x54)===a.read(0x54))continue;}
  else if(o.read(0x61)===0x14||o.read(0x61)===0x15)continue;
  const p=clashPoint(a,a.definition.image),q=clashPoint(o,a.definition.image),r=p.r+q.r,dx=(p.x-q.x)>>8,dz=(p.z-q.z)>>8;
  if(Math.imul(r,r)<(Math.imul(dx,dx)+Math.imul(dz,dz))|0)continue;
  const dh=(((a.read(0x0C,4)|0)-(o.read(0x0C,4)|0))>>8)+0x18;if(dh<0||dh>0x30)continue;
  if(a.read(0xF9)&&o.read(0xF9))continue;
  if(o.read(0x54)===a.read(0x54)&&(o.read(0xBD)|a.read(0xBD)))continue;
  for(const t of [a,o]){if(!t.read(0xBC)){t.write(0x2C,1,0x40);t.write(0x38,1,1);}t.write(0xCE,1,0x80);}
  sound(a,0x1FC);sound(a,0x9CC);burst(a,o,p,q,context);
 }
}
// KI1 8800A7E8 (end of the KI1 projectile update): the same scan without the KI2 +BC / +F9 / +BD exceptions; a kind-16
// meeting another kind 16 pushes both apart (+10 = -+280, +66 = -+140) and marks this one +2C = E0 (its puff effect,
// 8800A96C, is not drawn natively); otherwise the clash sounds (8800AAA0: 1FC, 9CC)
function clashKI1(a,index,scene){
 const image=a.definition.image;
 for(let i=2;i<scene.actors.length;i++){
  const o=scene.actors[i];if(i===index||!o||o.read(0)!==0x12)continue;
  if(a.read(0x61)===0x16){if(o.read(0x61)!==0x16||o.read(0x54)===a.read(0x54))continue;}
  else if(o.read(0x61)===0x14||o.read(0x61)===0x15)continue;
  const p=clashPoint(a,image,0x8800AA88),q=clashPoint(o,image,0x8800AA88),r=p.r+q.r,dx=(p.x-q.x)>>8,dz=(p.z-q.z)>>8;
  if(Math.imul(r,r)<(Math.imul(dx,dx)+Math.imul(dz,dz))|0)continue;
  const dh=(((a.read(0x0C,4)|0)-(o.read(0x0C,4)|0))>>8)+0x18;if(dh<0||dh>0x30)continue;
  for(const t of [a,o]){t.write(0x2C,1,0x40);t.write(0x38,1,1);}
  if(o.read(0x61)===0x16){
   let push=0x140;if(a.read(0x61)===0x16){o.write(0x10,4,0x280);a.write(0x10,4,-0x280);push=-0x140;a.write(0x66,2,push&0xFFFF);}
   o.write(0x66,2,push&0xFFFF);a.write(0x2C,1,0xE0);
  }else{a.events.push(Object.freeze({kind:'sound',game:1,id:0x1FC}),Object.freeze({kind:'sound',game:1,id:0x9CC}));}
 }
}
// 88012DDC: the clash burst at the midpoint, both ramps, speed from both projectiles (vx base = this one's ramp, as the source)
function burst(a,o,p,q,context){
 const speed=Math.min(0x940,(a.read(0x84,2)||0x300)+(o.read(0x84,2)||0x300));
 context.particles?.burst(a.definition.image,{x:(p.x+q.x)>>1,z:(p.z+q.z)>>1,y:((a.read(0x0C,4)|0)+(o.read(0x0C,4)|0))>>1,ramps:[a.read(0x8E),o.read(0x8E)],speed,vx:a.read(0x8E),vz:0});
}
// LAB_88006DCC: the impact script and its sound (mode 2 turns the projectile round)
function impact(a,index,scene,context,spray){
 if(a.read(0xF9)!==0x65){
  const image=a.definition.image,entry=s8(a.read(0xCE))<0?IMPACTS:IMPACTS+(a.read(0xCD)<<4)+(s8(a.read(0x2C))<0?0:8);
  a.write(0x18,4,0);a.timer=0;a.ended=false;a.script=image.u32(entry);
  const id=image.u16(entry+4);if(id)sound(a,a.read(0x54)?id:id+2000);
  const mode=image.u16(entry+6);if(mode===2)negateDirection(a);
  if(!mode&&spray)puff(a,context,{y:(a.read(0x0C,4)|0)+0x400,...spray});
 }
 if(!a.script){scene.remove(index);return false;}
 a.write(0x2C,1,a.read(0x2C)&0x3F);release(scene,index);return true;
}
// One frame of a type-12 KI2 projectile. Returns false once it is gone.
function update(a,index,scene,context){
 const vm=scene.vm,side=a.read(0x54),owner=scene.actors[side],opponent=scene.actors[side^1];
 if(!owner)throw new Error('Native projectile owner is missing');
 const ownerHit=owner.read(0x2C)&0x10;
 if(a.read(0xF9)>=100&&ownerHit)a.write(0xFC,1,ownerHit);
 if(a.read(0x4A,2)){
  if(ownerHit){scene.remove(index);return false;}
  a.write(0x4A,2,a.read(0x4A,2)-owner.read(0x40,2));return true;
 }
 const tick=()=>{vm.tick(a,1024,context);if(a.ended)a.script=0;};   // native keeps the script pointer off +20 (the move id)
 if(a.read(0xF9)===0x66){
  if([10,4,3].includes(a.read(0x55)))tick();
  context.drawOrder?.set(index,1);return true;
 }
 // the bar-break READY sequence (887F56F0 >= 20, a bar break or a revival): most projectiles fade out
 if((context.sceneState?.lightning||0)>=0x20){
  const t=a.read(0x55);if(t!==4&&(![6,7].includes(t)||a.read(0x84,2))){a.write(0x2C,1,a.read(0x2C)|0xC0);a.write(0x38,1,1);}
 }
 if(owner.read(0)===10&&a.read(0x34,2)===0x17&&ownerHit){scene.remove(index);return false;}
 if(a.read(0x48)){
  let step=a.read(0x38),fade=true;
  if(!step){if(owner.read(0x2D)&0x10){scene.pool.clear(index);a.write(0x84,2,a.read(0x84,2)>>1);step=2;a.write(0x38,1,2);}else fade=false;}
  if(fade){const v=a.read(0x97)+step;a.write(0x97,1,v);if(v>=0x1F){scene.remove(index);return false;}}
 }
 if(a.read(0x2C)&0x40){
  const kind=a.read(0x63);
  if(kind===2){const x=opponent.read(0x6A,2);a.write(0xCA,2,x);if(s8(a.read(0x24))<0)a.write(0xC8,4,x);a.clipTargetIndex=side^1;}
  else if(kind===1){a.write(0x10,4,0x200);a.write(0x84,2,0x200);a.write(0x2C,1,0);negateDirection(a);}
  else{
   const flags=s8(a.read(0x2C));let spray={vx:0,vz:0},speed;
   if(flags<0){
    if((flags&0x20)||(a.read(0xF9)&&a.read(0x55)===4)){const d=stepOf(a,()=>move(a));spray={vx:d.vx>>1,vz:d.vz>>1};}
    else{move(a,a.read(0x84,2)<0x100?0:0x1800);const d=stepOf(a,()=>move(a));if(a.read(0x62)){spray={vx:d.vx<<1,vz:d.vz<<1};speed=a.read(0x62)<<4;}else spray=d;}
   }
   if(speed===undefined)speed=(a.read(0xF9)?0x400:a.read(0x84,2))+0x680;
   return impact(a,index,scene,context,{...spray,speed});
  }
 }
 // off screen (880068A8: screen x outside 0..320 on a flat stage; the half-width follows the native camera window)
 {const half=(context.projectileLimit??320*256)>>8,sx=screenX(a,context);if(sx<160-half||sx>160+half){scene.remove(index);return false;}}   // no arena: 320 px either side
 owner.write(0xA6,1,owner.read(0xA6)+1);context.drawOrder?.set(index,a.read(0xF9)===0x78?0x1E:1);
 tick();
 if(!a.script){scene.remove(index);return false;}
 if(a.read(0xFA)&&context.sceneState?.comboEndOwner!==undefined&&context.sceneState.comboEndOwner!==null){
  for(const f of [4,8,0x0C])opponent.write(f,4,a.read(f,4));opponent.write(0x98,4,a.read(0x0C,4));opponent.write(0x10,4,0);opponent.write(0x3C,4,0);
 }
 const kind=a.read(0xF9);
 if(kind===0x67)return true;
 if(kind>=0x79&&kind<0xBA){
  if(a.read(0xFB)<0x96)a.write(0xFB,1,a.read(0xFB)+1);   // 880067FC: debris particles (not connected)
  let carry=a.read(0xF9)>=0x7A;
  if(!carry){
   const target=opponent.read(0x0C,4)|0;let z=(a.read(0x0C,4)|0)-0x100;if(target>=z)z+=0x300;a.write(0x0C,4,z);
   const gap=screenX(opponent,context)-screenX(a,context)+2,state=context.sceneState||{};
   if(z+0x800<0||z+0x800>=0x1000||state.carryOwner||gap<0||gap>=4){
    a.write(0x7E,2,((screenX(opponent,context)-screenX(a,context))^s8(a.read(0x24)))<0?-0x100:0x100);
   }else{
    state.carryOwner=index;state.comboEndTimer=0;opponent.write(0xF8,2,0xB4);a.write(0x10,4,0);a.write(0x3C,4,0);negateDirection(a);a.write(0xF9,1,0x7A);opponent.write(0x95,1,opponent.read(0x95)|(opponent.definition.game===1?0:2));carry=true;
   }
  }
  if(carry){
   for(const f of [4,8])opponent.write(f,4,a.read(f,4));opponent.write(0x0C,4,a.read(0x0C,4)-0x400);opponent.write(0x10,4,0);
   if((a.read(0x10,4)|0)<0x300)a.write(0x10,4,a.read(0x10,4)+6);
   a.write(0x86,2,0x10);if((a.read(0x0C,4)|0)<0x5001)a.write(0x84,4,a.read(0x84,2)+8);
   if((a.read(0x0C,4)|0)>=0x12000){a.write(0x0C,4,0x12000);a.write(0xF9,1,0x7B);}
  }
 }
 const pushed=a.read(0x7E,2),moved=stepOf(a,()=>KINativePhysics.knockback(a));
 if(pushed){clash(a,index,scene,context);return true;}
 if(a.read(0x63)===1){
  const left=(a.read(0x38)-1)&255;a.write(0x38,1,left);
  if(!left){a.write(0x84,2,0x680);a.write(0x0C,4,a.read(0x0C,4)+0x400);sound(a,0x1FC);sound(a,0x9CC);puff(a,context,{speed:0x940,vx:a.read(0x8E),vz:0});scene.remove(index);return false;}
 }else{const held=context.held||0;a.write(0x3C,2,a.read(0x60)?held&0x40?-0x18:held&0x80?0x18:0:0);}
 let floor=true;
 if(a.read(0x61)===0x16){
  const d=(a.read(0x98,4)|0)-(a.read(0xC4)<<8);let g=-0xC0;if(d>=-0x300){g=0xC0;if(d<0x301){a.write(0x10,4,0);g=0;}}
  a.write(0x3C,2,g);vertical(a,0x280);
 }else{vertical(a);if(a.read(0xF9)<100&&a.read(0x55)===4&&!a.read(0xF8))floor=false;}
 if(floor){
  const height=(a.read(0x0C,4)|0)-(context.groundHeight||0);a.write(0x98,4,height);
  if(height<0){
   if(a.read(0xF9)===0x65){a.write(0x84,4,0);a.write(0xF9,1,0x66);a.write(0x0C,4,a.read(0x0C,4)-height);a.events.push(Object.freeze({kind:'screen-shake',game:2,ticks:4}));a.write(0x98,4,0);}
   else if(a.read(0xF8)||a.read(0x61)===0x16)a.write(0x98,4,0);
   else if(a.read(0x63)===1){let v=-(a.read(0x10,4)|0)>>1;if(v<0x100)v=-0x100;a.write(0x10,4,v);a.write(0x0C,4,context.groundHeight||0);a.write(0x84,2,a.read(0x84,2)>>1);}
   else{sound(a,0x1F9);return impact(a,index,scene,context,{speed:(a.read(0x84,2)+0x200)&0x7F80,vx:moved.vx>>2,vz:moved.vz>>2});}
  }
 }
 if(a.read(0xF8))return true;
 // flight trail: every 4th frame for ordinary projectiles (887F5734 & 3)
 if(!a.read(0x61)&&!((context.frameCounter||0)&3)&&!a.read(0xF9))puff(a,context,{speed:0x380,vx:moved.vx,vz:moved.vz});
 clash(a,index,scene,context);return true;
}
globalThis.KINativeProjectilesKI2=Object.freeze({update,vertical,clash,clashKI1});
})();
