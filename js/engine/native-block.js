// Build the source game's block/chip record before parry and block-stun handling.
(function(){
 'use strict';
 function prepare(attacker,victim,source,healthOnly=false){
  const game=attacker.definition.game,ki2=game===2;
  if(source.length!==(ki2?40:32))throw new Error('Wrong source record for block preparation');
  const record=new Uint8Array(source.length);if(!healthOnly)victim.write(0x46,1,12);
  record[0]=255;record[1]=source[0x1E];record[4]=source[0x1F];
  record[0x18]=source[0x18]&15;
  for(const f of [3,0x19,0x1A])record[f]=source[f];
  if(ki2){
   if(!healthOnly){victim.write(0xF8,1,5);victim.write(-0x1EC,1,30);victim.write(0x90,1,0);}
   record[5]=255;record[8]=20;record[0x23]=source[0x23]>>>4;
   for(const f of [0xA,0x20,0x27])record[f]=source[f];
   if(!healthOnly&&attacker.read(0)<16){
    attacker.write(-0x182,1,attacker.read(0));
    if(victim.read(-0x1B8)&&(source[0xA]&6))record[8]=attacker.definition.image.u8(0x88030722+victim.read(-0x1B8)-1+(source[0xA]&6)*2);
   }
  }else {record[0x12]=20;if(attacker.read(0)===18&&attacker.read(0x63)===2)record[0x1D]=source[0x1D];}
  return record;
 }
 // frames: how long a standalone move holds the guard (move.hit.block), in place of the KI2 guard's own length.
 const GUARD=18;
 function stun(victim,ticks,frames){
  victim.guardTiming=null;
  if(victim.definition.game!==2||!(victim.read(0x2C)&8))return;
  const rate=victim.read(0x40,2);if(!rate)throw new Error('Native guard has zero movement rate');
  if(frames)victim.guardTiming={numerator:frames,denominator:GUARD};
  const script=victim.definition.guardScript(victim.read(-0x1F4)),time=Math.trunc((ticks<<16)/rate*(frames?frames/victim.guardTiming.denominator:1));
  victim.script=script+2;victim.frame=victim.definition.image.u8(script);victim.timer=time;victim.write(-0x1F2,2,time);
 }
 function resolve(attacker,owner,victim,source,context={},frames){
  const game=attacker.definition.game,record=prepare(attacker,victim,source);let damageDisabled=false,parried=false;
  // The defender owns parry capability. A KI2 defender can parry a KI1 melee hit
  // without giving KI1 actors KI2 extension state or changing the attack record dialect.
  if(!context.crossPlay&&game===2&&victim.definition.game===2){
   if(((victim.read(-0x1C5)<<24)>>24)>0){
    if(attacker.read(0)<16){
     for(const [f,size]of [[0xA8,1],[0x50,4],[0x28,4],[0xC0,1]])attacker.write(f,size,0);
     if(attacker.definition.game===2){for(const [f,size]of [[-0x1FE,1],[-0x1D4,2],[-0x1F0,2]])attacker.write(f,size,0);attacker.write(-0x1C5,1,255);}
     record[game===2?8:0x12]=25;record[4]=0;
     const rate=attacker.read(0x40,2);if(!rate)throw new Error('Native parried attacker has zero movement rate');
     attacker.timer=Math.trunc((victim.read(-0x1C5)<<16)/rate);victim.write(-0x18C,2,Math.trunc((25<<16)/rate));damageDisabled=true;parried=true;
    }
    victim.write(-0x1C5,1,0);
   }
  }
  if(game===2&&(record[0xA]&64)&&((victim.read(-0x1F2,2)<<16)>>16))attacker.write(-0x1FB,1,Math.min(192,attacker.read(-0x1FB)+16));
  const ticks=(((attacker.read(0x10,2)<<16)>>16)<-0x240&&(attacker.read(0x0C,4)|0)>=0x200)?8:5;
  stun(victim,ticks,frames);
  // Preserve the explicit projectile effect; KI2 source 11330 accidentally uses the stun tick count as its pointer.
  if(attacker.read(0)===18&&attacker.read(0x63)===2)record[0x1D]=source[0x1D];
  attacker.write(0x2C,1,attacker.read(0x2C)&0x7F);owner.write(0x1D,1,0);if(owner!==attacker)owner.write(0x2C,1,owner.read(0x2C)&0x3F);
  return Object.freeze({record,damageDisabled,parried});
 }
 globalThis.KINativeBlock=Object.freeze({prepare,stun,resolve});
})();
