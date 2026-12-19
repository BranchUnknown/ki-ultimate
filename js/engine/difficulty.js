// Explicit versus-CPU difficulty, independent of the hidden arcade ladder state.
(function(){
 'use strict';
 const games={
  1:{setting:0x8803A168,table:0x8800055C,value:0x8808DC2C,dynamic:0x8808DC2E,hints:0x8808A588},
  2:{setting:0x88036518,table:0x880007B4,value:0x887FEA5C,dynamic:0x887FEA5E,hints:0x887F9EA0},
 };
 function apply(m,game,level){
  if(!games[game]||!Number.isInteger(level)||level<0||level>4)return null;
  const addresses=games[game],skill=level===0?1:m.rd8(addresses.table+16*level);
  const settings=Object.freeze({...addresses,level,skill,chance:Math.min(255,skill*5+5),weight:59-skill});
  m.wr8(settings.setting,level);m.wr8(settings.value,skill);m.wr8(settings.dynamic,0);
  // Both source initializers seed these 64 defensive hint classes from skill.
  // Rebuild them together, rather than changing only the displayed setting/skill.
  for(let i=0;i<64;i++){m.wr8(settings.hints+i,settings.chance);m.wr8(settings.hints+64+i,settings.weight);}
  return settings;
 }
 function maintain(m,settings){
  if(!settings||settings.level!==0)return;
  m.wr8(settings.value,settings.skill);m.wr8(settings.dynamic,0);
  // Source hints gain probability on every repeated move, independently of skill.
  // Very Easy must not learn its way back to aggressive counters mid-match.
  for(let i=0;i<64;i++)if(m.rd8(settings.hints+i)>settings.chance)m.wr8(settings.hints+i,settings.chance);
 }
 // KI2's CPU programs read the opponent's recent joystick bytes in AI ops 19, 20, 32, 33 and 34 (IF_OPP_HELD_* /
 // IF_OPP_BLOCKS(_HI), op table 8800E298 + op*4), the same five ops KI1 Very Easy and the SNES port stub
 // (ki1-ruleset.js). On Very Easy they are pointed at the interpreter's shared "condition false" path 8800E94C, so the
 // CPU reacts to the fight without checking which controls the player is holding. Safe to call every frame.
 const KI2_HELD={table:0x8800E298,falsePath:0x8800E94C,ops:[[19,0x8800E8F0],[20,0x8800E908],[32,0x8800E8E4],[33,0x8800E8FC],[34,0x8800E95C]]};
 function ignoreHeldInputs(m,game,ignore){
  if(game!==2||!m||typeof m.rd32!=='function')return false;
  const {table,falsePath,ops}=KI2_HELD;
  if(!ops.every(([op,handler])=>{const w=m.rd32(table+op*4)>>>0;return w===handler>>>0||w===falsePath>>>0;}))return false;
  for(const [op,handler] of ops){const a=table+op*4,want=(ignore?falsePath:handler)>>>0;if((m.rd32(a)>>>0)!==want)m.wr32(a,want|0);}
  return true;
 }
 const api=Object.freeze({apply,maintain,ignoreHeldInputs});
 if(typeof module!=='undefined')module.exports=api;else globalThis.KIDifficulty=api;
})();
