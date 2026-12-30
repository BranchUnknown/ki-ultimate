// Explicit Ultimate mappings: extended KI1 hitstun is not a KI2 throw/freeze.
(function(){
'use strict';
const ordinary=[2,2,5,5,8,8,11,11,14,14],cache=new WeakMap();
const LAUNCH26=Object.freeze({vertical:0x400,gravity:0x80,push:0x200,decay:13});
function sequence(definition,id){
 let p=definition.reaction(id).script;const frames=[],image=definition.image;
 for(let n=0;n<256;n++){
  const frame=image.u8(p++),op=image.u8(p++);if(frame){frames.push({frame,ticks:op,end:p});continue;}
  if(op===0||op===0x0C)return frames;
  if(op===0x22)continue;
  if(op===0x12||op===0x21){p+=2;continue;}
  throw Error('Unmapped hitstun timing command '+op.toString(16));
 }
 throw Error('Unterminated hitstun timing');
}
const duration=(definition,id)=>sequence(definition,id).reduce((n,f)=>n+f.ticks,0);
function timed(attacker,victim,id,target=id){
 let table=cache.get(attacker.definition.image);if(!table){table=new Map();cache.set(attacker.definition.image,table);}
 const type=KINative.counterpartType(victim.read(0)),key=type+':'+id+':'+victim.read(0)+':'+target;let result=table.get(key);
 if(!result){const source=attacker.definition.image.fighter(type),ticks=duration(source,id),native=duration(victim.definition,target);
  if(!ticks||!native)throw Error('Empty mapped hitstun');
  // Keep the incoming game's elapsed stun time, not just its tick count.
  // Normal fighter clocks differ: KI1 208, KI2 200. Victim art stays local.
  result=Object.freeze({id:target,timing:Object.freeze({numerator:ticks*(victim.definition.baseRates>>>16),denominator:native*(source.baseRates>>>16)})});table.set(key,result);}
 return result;
}
function freeze(attacker,victim,id){
 const source=sequence(attacker.definition.image.fighter(KINative.counterpartType(victim.read(0))),id),target=sequence(victim.definition,2);
 const peak=list=>list.reduce((best,f,i)=>f.ticks>list[best].ticks?i:best,0),hold=peak(source),pose=peak(target),sum=list=>list.reduce((n,f)=>n+f.ticks,0);
 const durations=[],spread=(ticks,n)=>Array.from({length:n},(_,i)=>Math.floor((i+1)*ticks/n)-Math.floor(i*ticks/n));
 durations.push(...spread(sum(source.slice(0,hold)),pose),source[hold].ticks,...spread(sum(source.slice(hold+1)),target.length-pose-1));
 return {id:2,timing:{numerator:victim.definition.baseRates>>>16,denominator:attacker.definition.baseRates>>>16,freeze:true,holdIndex:pose,durations:Object.freeze(durations)}};
}
function map(attacker,victim,id,context={}){
 const game=attacker.definition.game;
 const death=globalThis.KINativeFinisherDeath?.mapping(attacker,victim,id,context);if(death)return death;
 if(game===victim.definition.game)return {id};
 if(id>=0&&id<=14)return timed(attacker,victim,id);
 // KI2 reaction 16 is its looping dizzy pose. KI1's slot 16 is a
 // character-specific recoil placeholder (some casts have no art for it).
 // Use KI1's actual dizzy art/script while keeping the incoming reaction's
 // hitstun and combo-history semantics, rather than KI1 Danger's flags.
 if(game===2&&id===16){const source=attacker.definition.image.fighter(KINative.counterpartType(victim.read(0))).reaction(id);return {id:46,flags:source.flags,clearOpponentHistory:source.clearOpponentHistory};}
 if(game===2&&id>=27&&id<=29)return freeze(attacker,victim,id);
 // KI2's 24, 25 and 26 throw the victim off their feet. KI1's same slots are standing flinches: a KI1 victim of T.J. Combo's
 // air doubles or air Powerline stayed put, with him on top of them (GitHub #7).
 // 24 (air doubles; its script: gravity +3C = 60, then +10 = 600) is KI1's 35: KI1's own air-double records (launch 6,
 // gravity 56, push 4 / 13) use that. 25 falls with the record's own impulse. 26 (juggle hits, whose records carry no
 // launch) sets its own in the script: gravity 80, +10 = 400, push +84 = 200, decay +86 = 4. KI2's
 // landing cuts that push short; KI1's does not, so decay 13 covers the same ground in the air and stops there. KI1's finite
 // fall plays both.
 if(game===2&&id===24)return {id:35};
 if(game===2&&id===25)return {id:19};
 if(game===2&&id===26)return {id:19,launch:LAUNCH26};
 // KI1's 35 is a bouncing knockdown. KI2's slot 35 is a character-specific
 // finisher/transition, not that fall (Combo even points into shared data).
 // Retain the incoming impulse and use the victim's authored finite bounce.
 // KI1's 35 script sets its own fall (Jago 88042AAC: gravity +3C = 60, then +10 = 600); KI2's 34 sets none and
 // waits for the floor. A victim hit while hovering (KI2 Fulgore's Air Eye Laser zeroes +10 and +3C) would hang
 // in the air for good, so the combat step gives such a victim KI1's gravity (native-combat.js, `fall`).
 if(game===1&&id===35)return {id:34,fall:Object.freeze({gravity:0x60})};
 if(game===1&&id>=22&&id<=31){
  // Retain the corresponding KI1 cast member's source stun length. Tusk,
  // Kim Wu, Maya and Gargos have no KI1 counterpart and use Jago's baseline.
  return timed(attacker,victim,id,ordinary[id-22]);
 }
 if(id>36){
  // Tusk's Ultra finish launches into KI2's bouncing knockdown, not KI1's
  // same-numbered No Mercy death. Retain the source hit impulse and use
  // KI1's own finite fall/bounce/KO script. Its reaction 20 is an indefinite
  // between-hit Ultra pose and cannot finish this landing.
  if(game===2&&attacker.read(0)===4&&id===44&&context.ultra)return {id:19};
  // KI2's rolling-launch reactions are not KI1 No Mercy deaths. KI1 has
  // no matching roll art; use its own landing/get-up script with the actual
  // KI2 hit impulse. Reaction 20 exits through a get-up before CHECK_KO;
  // terminal Ultra launches need the finite knockdown too.
  if(game===2&&id<=39)return {id:19};
  // Near-term fallback for the remaining special / finisher reactions that only exist in the attacker's game
  // (e.g. KI1 42, its dissolve death): the victim's own finite fall and knockdown, keeping the incoming hit's
  // damage and impulse, instead of stopping the fight. KI1 victims: 19 (20 inside an Ultra); KI2 victims: 34.
  // Replace with per-reaction semantic mappings as they are authored.
   // (KI2's 34 sets no fall of its own: give a hovering victim gravity, as for KI1's 35 above)
  return victim.definition.game===1?{id:context.ultra?20:19,fallback:id}:{id:34,fallback:id,fall:Object.freeze({gravity:0x60})};
 }
 return {id};
}
globalThis.KINativeReactionMap=Object.freeze({map,duration,sequence});
})();
