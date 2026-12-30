// Hit sparks / blood: emitter KI1 8800A398 / KI2 88012358 (records 8803422A / 880308CA + id*10, rows by fighter type at
// 880343B4 / 88030A60) and the shared type-10 update, which throws one type-11 particle a frame (script from the child
// table 8805E310 / 8805E410) until its count runs out. Particles keep their emitter's palette and are drawn from the
// boot effect art (88090100 bank). KI2 differences: no costume palette override, types above 15 read row 1.
// Blood level 3 (the arcade's blood-on setting): particles live until they leave the screen.
(function(){
'use strict';
const s8=n=>n<<24>>24,s16=n=>n<<16>>16;
const TABLES={1:{records:0x8803422A,rows:0x880343B4,bonus:0x880343A6},2:{records:0x880308CA,rows:0x88030A60,bonus:0x88030A50}};
class Scene {
 constructor(){this.emitters=[];this.particles=[];this.seed=0x5EED;}
 random(){this.seed=(Math.imul(this.seed,1103515245)+12345)>>>0;return this.seed>>>16;}
 clear(){this.emitters.length=0;this.particles.length=0;}
 // fighter = the anchor (hit victim, or the actor running SPAWN_SPARK); side = its index; image = the emitting game's program
 emit(image,fighter,side,id,row,{count,hits=0,direction=[256,0],fallHeight}={}){
  if(id<=0||id>=40||row>=0x40)return;   // out-of-range ids drew nothing (garbage emitter) - see transplant.js
  const game=image.game,t=TABLES[game];let type=fighter.definition.game===game?fighter.read(0):KINative.counterpartType(fighter.read(0));
  if(game===2&&type>15)type=1;
  const r=t.records+id*10,rows=image.u32(t.rows+type*4)+row*3,sign=side?-1:1;
  // Cross-play: retain the attacker's emitter geometry/scripts, but obtain
  // the blood colour from the victim's own source table (A398 / 12358).
  // Shared palettes 67..72 are byte-identical in both boot banks; foreign
  // KI1 costume palettes have prebuilt source-shaped effects in native-cross-blood.
  const victimImage=fighter.definition.image,victimGame=fighter.definition.game,victimType=fighter.read(0),paletteRows=victimImage.u32(TABLES[victimGame].rows+(victimGame===2&&victimType>15?1:victimType)*4)+row*3;
  let palette=victimImage.u8(paletteRows+2);if(victimGame===1&&(victimType===5||victimType===7))palette=6*(victimType-1)+1+(fighter.costume||0);
  this.emitters.push({image,fighter,side,type,speed:image.u16(r),vy:fallHeight===undefined?s16(image.u16(r+2)):-0x300,fallHeight,child:image.u8(r+4),spread:image.u16(r+6),vspread:fallHeight===undefined?image.u16(r+6)>>8:0,
   speedSpread:image.u16(r+6)&255,// blood on (mode 3): the record's count plus a bonus by combo hits (880343A6), no cap
   count:count??image.u8(r+5)+image.u8(t.bonus+Math.min(15,hits)),dx:s8(image.u8(rows))*sign,dz:fallHeight===undefined?image.u8(rows+1):0,palette,cam:direction,dir:direction.map(n=>n*sign)});
 }
 tick(vm,context){const random=()=>this.random();
  for(let i=this.emitters.length-1;i>=0;i--){
   const e=this.emitters[i];if(e.type===3||e.count<=0){this.emitters.splice(i,1);continue;}   // Spinal does not bleed
   const a=new KINative.Actor(e.image.fighter(1));new Uint8Array(a.fields.buffer).fill(0);a.write(0,1,17);a.ownerIndex=e.side;
   const f=e.fighter,vspread=((random()&255)*e.vspread)>>4,sspread=((random()&255)*e.speedSpread)>>4;random();
   a.write(4,4,(f.read(4,4)|0)+e.cam[0]*e.dx);a.write(8,4,(f.read(8,4)|0)+e.cam[1]*e.dx);
   a.ground=(f.read(0x0C,4)|0)-(f.read(0x98,4)|0);
   a.write(0x0C,4,(e.fallHeight??(f.read(0x0C,4)|0))+(e.dz>0xCF?-(e.dz^0xFF):e.dz)*256);
   a.write(0x98,4,Math.max(0,(a.read(0x0C,4)|0)-a.ground));
   a.write(0x10,4,e.vy?e.vy+vspread:0);a.write(0x3C,4,e.vy?0x50:0);a.write(0x84,2,e.speed+sspread);a.write(0x86,2,8);
   a.write(0x7C,2,e.dir[0]);a.write(0x80,2,e.dir[1]);a.write(0x8C,1,e.palette);a.write(0x58,4,0x10001000);a.write(0x40,4,0x01000100);a.write(0x4C,4,0x01000100);
   a.write(0xBF,1,e.child);KINativeEffects.initialize(a);a.palette=e.palette;a.life=0;this.particles.push(a);
   e.count--;
  }
  for(let i=this.particles.length-1;i>=0;i--){
   const p=this.particles[i];p.life++;
   KINativePhysics.vertical(p);KINativePhysics.knockback(p);
   p.write(0x98,4,Math.max(0,(p.read(0x0C,4)|0)-p.ground));
   vm.tick(p,1024,{...context,side:p.ownerIndex,actorIndex:2,opponent:context.actors?.[p.ownerIndex^1],
    drawOrder:{set(_slot,rank){p.drawRank=rank;}}});
   // off the bottom of the screen (or finished): gone
   if(p.ended||!p.script||(p.read(0x0C,4)|0)<-48*256||p.life>240)this.particles.splice(i,1);
  }
 }
}
globalThis.KINativeSparks=Object.freeze({Scene});
})();
