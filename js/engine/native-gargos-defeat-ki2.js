// CPU (boss) Gargos defeat scene, KI2 v1.4, ported from the arcade program.
// Entry, HitDetect 88011CB4..11D64: CPU Gargos (+03 set) on his second bar reaches 0 hp outside a finisher (the 0.5 hp
// hold above it lifts only for a knock-off-selected hit, 887F9848; js/engine/native-damage.js). The hit's StartReaction has
// already run (earlier in HitDetect, before the damage step), so he is in that reaction pose. Then: +A4 = 5A on both fighters, 887F9846 = his side, 887F9844 = 1, his +F8 =
// 28, the attacker's ext -1DA / -1D9 = 62 / 30, locks 887F7A38 / 39, and 88011B14(380038): 887FEA28 (the hit-effect
// rate) = 380038, both fighters' rates +40 / +4C = 887FEA20 (half the round-start rate). Board check (original KI2,
// Dungeon Lair, KI2 Jago Tiger Fury at 0.5 hp): reaction 95 held through the pause, launched at tick 80, anim A8 at 87
// (its 8E stream op restores the full rate 887FEA2C), ring-out at 101, the alternate ring-out movie from 160.
// Every frame, FightFrame 88003504 (fighter case, before the hit-pause test): 887F9844 += 1; below 41 the hit pause
// 887F6FFC = the count; then 88012E60(count):
//   3    88012F7C: 887FEA60 = 0, his +10 = A00, +3C = 34; 254 sparks (8801307C, pool 887FA898): type 1, ramp 6, life L,
//        standing still at the hit point 887FEA08..10 + random offsets ((Rand & FF) - 80) * 16 * L, L = (Rand & F) + 3C;
//        screen pulse 887F7A64 = 1F
//   20   sound F1B                     50   pulse 8120
//   74   pulse 121, SoundWriteGuarded(6), sounds 74A and F1A
//   77   88016368(B, 880166E8): stream his bank 6 (anim 172, 100 sectors) when streaming is on (887F9824)
//   82   8800A2BC(88031B04): the move at script 88031B0C, animation A8, +1C A8, +2C 34, opponent +1D / +1E cleared
//   n < A1 with (n & F) = 2: shake 887F79F8 = 6        290: MatchEndState 887F7A3A = side + 8
(function(){'use strict';
const SPARKS=0xFD+1;
function create(){return {count:0,owner:0,seed:0x2A82};}
function eligible(world,i){const a=world.actors[i];return a.definition.game===2&&a.read(0)===11&&!!world.players[i]?.cpu&&!world.players[i]?.normalBoss;}
function rand(s){s.seed=(Math.imul(s.seed,1103515245)+12345)>>>0;return (s.seed>>>16)&255;}
function hitPoint(world,a){
 // 887FEA08..10: the last hit-effect actor's position (type 14, 88003825); the fighter when none is up
 const fx=world.actors.slice(2).reverse().find(x=>x&&x.read(0)===20&&x.definition.game===2);const src=fx||a;
 return [src.read(4,4)|0,src.read(8,4)|0,src.read(0x0C,4)|0];
}
function begin(world,i,attackerIndex){const s=world.sceneState.gargosDefeat;if(!s||s.count)return false;
 const a=world.actors[i],o=world.actors[attackerIndex??(i^1)];s.count=1;s.owner=i;s.hit=hitPoint(world,a);
 for(const x of world.actors.slice(0,2))x.write(0xA4,1,0x5A);
 a.write(0xF8,1,0x28);if(o.definition.game===2){o.write(-0x1DA,1,0x62);o.write(-0x1D9,1,0x30);}
 world.sceneState.inputLock=1;world.sceneState.koLock=1;world.sceneState.hitEffectRate=0x380038;
 // 887FEA20 = the round-start rate >> 1 (the KI2 clock in cross-play, as native-final-ko.js)
 for(const x of world.actors.slice(0,2)){const rate=world.sceneState.finalKO?.halfRate??(a.definition.baseRates>>>1);x.write(0x40,4,rate);x.write(0x4C,4,rate);}
 return true;}
function sparks(world,s,a){
 const [x0,z0,y0]=s.hit;
 for(let k=0;k<SPARKS;k++){
  const dx=(rand(s)-128)<<4,dz=(rand(s)-128)<<4,dy=(rand(s)-128)<<4,life=(rand(s)&15)+0x3C;
  if(world.particles.list.length>=200)continue;   // the pool (887FA898..A9E78) has 200 slots; a full pool skips the spark
  world.particles.list.push({type:1,game:2,life,ramp:6,x:(x0+life*dx)|0,z:(z0+life*dz)|0,y:(y0+life*dy)|0,frame:0,gravity:0,vx:0,vy:0,vz:0});}
}
function stream(world,a){
 // 88016368: table 880166E8 + (type - 1) * 8 = LBA, sectors (Gargos: bank 6)
 const bank=globalThis.KINativeKI2StreamArt?.banks['11:6'];if(!bank)return;
 a.write(0xE8,4,bank.lba);a.write(-0x1C4,2,bank.sectors);a.write(-0x1C2,1,1);a.write(-0x1C1,1,0x2D);
 const all=world.sceneState.ki2ArtBindings||=(Object.create(null)),b=all[11]||=(Object.create(null));for(const sec of bank.sections)b[sec.id]={type:11,effect:6};
}
function move(world,a,o){
 // 8800A2BC with the descriptor at 88031B04: script, +4 -> +1C, +5 -> +34 (FF: keep), +6 -> +2C, +7: clear the opponent's +1D / +1E
 const image=a.definition.image,d=0x88031B04,script=image.u32(d);a.script=script;
 const anim=image.u8(d+5);if(anim!==255){a.write(0x34,2,anim);let p=script,b;do{b=image.u8(p);p+=4;}while(!b);a.write(0x14,2,b);a.write(0x1D,1,0);a.write(0x1E,1,0);a.write(-0x180,1,0);a.write(0x1C,1,image.u8(d+4));}
 a.write(0x2C,2,image.u8(d+6));if(image.u8(d+7)){o.write(0x1D,1,0);o.write(0x1E,1,0);}
 a.write(0x88,2,0);if(!(a.read(0xA8)&0x40)){a.write(0xA8,2,0);a.write(0x50,4,0);}
 for(const [f,n] of [[0x18,4],[0x60,4],[-0x1D0,4],[0x94,2],[0x96,1],[0xB0,4],[-0x1C0,4],[0x5C,4],[0x2E,2],[0xB8,2],[0xBA,1],[0xC0,1],[-0x1F0,2],[-0x1EE,2],[0xCC,1],[-0x1FE,1],[0x45,1],[-0x1E2,2],[-0x1DC,4],[-0x1F5,1],[-0x1C8,4],[-0x1BC,2],[-0x1B8,4],[-0x1B4,4],[-0x1A0,4],[-0x198,1]])a.write(f,n,0);
 a.write(0x97,1,a.read(0x97)|0xC0);a.timer=0;a.ended=false;
}
function step(world){const s=world.sceneState.gargosDefeat;if(!s?.count||s.complete)return;
 const n=s.count=(s.count+1)&65535,a=world.actors[s.owner],o=world.actors[s.owner^1],sound=id=>world.emit([Object.freeze({kind:'sound',game:2,id})]);
 // the pending contact pause (887F6FFD) was already moved into 887F6FFC on the first tick, which the count then overwrites
 if(n<41){world.match.freeze=n;world.match.deferredFreeze=0;}
 let pulse=null;
 if(n===3){a.write(0x10,4,0xA00);a.write(0x3C,4,0x34);sparks(world,s,a);pulse=0x1F;}
 else if(n===0x32)pulse=0x8120;else if(n===0x4A)pulse=0x121;
 if(pulse!==null){KINativeScreenEffects.setPulse(world.sceneState,pulse);if(pulse===0x121){sound(0x74A);sound(0xF1A);}}
 if(n===0x14)sound(0xF1B);
 if(n===0x4D)stream(world,a);
 else if(n===0x52)move(world,a,o);
 else{
  if(n<0xA1&&(n&15)===2)world.startHitShake(a.definition,6);
  if(n===0x290&&!world.training&&!world.sceneState.ringOut){const event=world.match.finish(s.owner^1,'boss-defeat');world.match.phase='over';world.match.wait=0;s.complete=true;if(world.options.onMatchEvent)world.options.onMatchEvent(event);}
 }}
globalThis.KINativeGargosDefeatKI2=Object.freeze({create,eligible,begin,step});
})();
