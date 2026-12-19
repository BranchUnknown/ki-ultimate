// KI1 shadow trail: the grey copies a fighter leaves behind while a shadow move (or, longer, an Ultra) runs with pips.
// Source (KI1 l1.5d):
//  The shadow-move scripts run IF_FIELD_EQ_GOTO 187 0 (skip when +BB, the pips, is 0) then SET_FIELD8 249 80 (Ultras: 250)
//   before spending the pip, so the trail only comes out of a move done with pips.
//  Fighter update tail (FightFrame 88002038 all.c ~1311, also ~3052 and ~5415): while +F9: +F9--; when the new value is
//   even: AllocObject 880053F4 + 8800700C (type 1F at the fighter's x / z / y), +55 = fighter type, +8C = fighter +8C | 80
//   (the grey palette bank), +34 animation, +14 frame, +24 facing copied, +38 = 14.
//  Type 1F update (88002088 case 1F): +38++, drawn (88006314) until it reaches 20, then freed: a frozen pose that shows
//   for 11 frames. Checked against the arcade (TJ Combo's shadow Powerline: type 1F objects with +8C 87, +38 rising
//   from 14).
// The port keeps the copies on the fighter (fighter.shadowTrail, drawn grey behind it in native-test.js). They only
// look: nothing hits or collides with them.
(function(){'use strict';
const LIFE=0x20-0x14-1;   // 11 drawn frames
function tick(fighter,t){
 let list=fighter.shadowTrail;
 if(list){list=list.filter(c=>t-c.born<LIFE);fighter.shadowTrail=list.length?list:undefined;}
 if(fighter.definition.game!==1)return null;
 const timer=fighter.read(0xF9);if(!timer)return null;
 const n=timer-1;fighter.write(0xF9,1,n);if(n&1)return null;
 if(!globalThis.KINative?.Actor)return null;
 const body=new KINative.Actor(fighter.definition);new Uint8Array(body.fields.buffer).set(new Uint8Array(fighter.fields.buffer));
 body.finisherBank=fighter.finisherBank;
 body.write(0x8C,1,fighter.read(0x8C)|0x80);body.write(0x94,1,0);   // grey palette; type 1F has no overlay layer
 const copy={body,born:t};(fighter.shadowTrail||(fighter.shadowTrail=[])).push(copy);return copy;
}
globalThis.KINativeShadowTrailKI1=Object.freeze({tick,LIFE});
})();
