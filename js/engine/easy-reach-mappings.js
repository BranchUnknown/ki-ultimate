// Per-fighter, per-layout controller overrides for the paused command list.
(function(){
 'use strict';
 const storageKey='kiu.easyReach.commands.v1';
 const buttonIds=[0,1,2,3,4,5,6,7,10,11];
 const held=(pad,id)=>!!(pad?.buttons[id]?.pressed||pad?.buttons[id]?.value>.5);
 const buttons=pad=>buttonIds.filter(id=>held(pad,id));
 const key=(input,def)=>[input.easyReach2?2:1,def.game,def.type].join(':');
 const valid=entry=>entry&&typeof entry.name==='string'&&typeof entry.section==='string'&&Array.isArray(entry.tokens)&&
  entry.tokens.every(t=>typeof t==='string')&&Array.isArray(entry.buttons)&&entry.buttons.length>0&&
  entry.buttons.every(id=>buttonIds.includes(id))&&new Set(entry.buttons).size===entry.buttons.length;
 let stored;
 function config(){
  if(stored)return stored;
  stored=Object.create(null);
  try{
   const saved=JSON.parse(localStorage.getItem(storageKey)||'{}');
   for(const [name,entries] of Object.entries(saved||{}))if(/^[12]:[12]:\d+$/.test(name)&&Array.isArray(entries))stored[name]=entries.filter(valid);
  }catch{}
  return stored;
 }
 const enabled=(input,side=0)=>{
  const pad=input?.padFor?.(side)??input?.pad;
  return !!(globalThis.KIAccess?.simpleSpecials&&globalThis.KIAccess.simpleCombat&&
   pad?.SimpleTapCombo?.length&&pad.SimplePunchSpecial?.length&&pad.SimpleKickSpecial?.length);
 };
 const list=(input,def)=>config()[key(input,def)]||[];
 const sameMove=(a,b)=>a.name===b.name&&a.section===b.section&&JSON.stringify(a.tokens)===JSON.stringify(b.tokens);
 const sameButtons=(a,b)=>a.length===b.length&&a.every(id=>b.includes(id));
 function save(input,def,entry){
  if(!valid(entry))return false;
  const slot=key(input,def),data=config();
  const next=list(input,def).filter(old=>!sameMove(old,entry)&&!sameButtons(old.buttons,entry)).concat(entry);
  try{localStorage.setItem(storageKey,JSON.stringify({...data,[slot]:next}));}catch{return false;}
  data[slot]=next;return true;
 }
 const DIR={U:64,UF:576,F:512,DF:640,D:128,DB:384,B:256,UB:320,N:0};
 const ATTACK={QP:1,MP:2,FP:4,QK:8,MK:16,FK:32,P:7,K:56};
 const rank=mask=>mask&36?2:mask&18?1:0;
 const inputLists=new WeakMap(),moveCache=new WeakMap();
 const directions=(values)=>values.filter((value,i)=>value&&(!i||value!==values[i-1]));
 function routes(def,move){
  if(!def||!move.tokens.length)return [];
  if(!moveCache.has(def))moveCache.set(def,new Map());
  const cache=moveCache.get(def),id=JSON.stringify([move.name,move.section,move.tokens]);
  if(cache.has(id))return cache.get(id);
  let variants=[[]];
  for(const token of move.tokens)if(token==='or'||token==='/')variants.push([]);else variants.at(-1).push(token);
  const maskFor=tokens=>tokens.reduce((mask,t)=>mask|(ATTACK[t]||0),0);
  const fullMask=maskFor(move.tokens);
  const requested=variants.map(tokens=>({
   mask:maskFor(tokens)||fullMask,dirs:tokens.map(t=>DIR[t.replace(/^charge/,'')]).filter(Boolean),
   release:tokens.includes('release'),air:tokens.some(t=>/^air$|^in air$|^\(air\)$/i.test(t)),
  })).filter(variant=>variant.mask);
  if(!inputLists.has(def))inputLists.set(def,new KINativeInputs(def));
  const inputs=inputLists.get(def),image=def.image,table=def.game===1?0x88005DE4:0x880097F4;
  const section=move.section.toLowerCase(),finisher=section.includes('finisher');
  const chain=/linker|ender|auto.double/.test(section);
  const isEnder=section.includes('ender');
  const isShadow=/shadow|super/.test(section);
  const candidates=[];
  for(const stance of [0,2,3])for(const entry of inputs.list(stance))for(const motion of entry.motions){
   if(motion.unavailable||motion.extra)continue;
   const gates=motion.steps.filter(s=>s.op>=0xE0&&s.op!==0xE1);
   if(finisher!==gates.some(s=>s.op===0xE9)||(!chain&&!finisher&&gates.some(s=>s.op===0xE2||s.op===0xE3)))continue;
   if(isEnder&&!KINativeTraining.easyReachPart(motion,'ender'))continue;
   if(/auto.double/.test(move.name.toLowerCase())&&!gates.some(s=>s.op===0xE3))continue;
   const dir=directions(motion.steps.map(s=>s.op===0xE1?s.max:s.op).map(op=>op<0x40?image.u16(table+2*(op>10?op-10:op))&0x3C0:0));
   for(const v of requested){
    if(!(entry.mask&v.mask)||v.release!==entry.release||v.air&&stance!==3||
        dir.length!==v.dirs.length||!dir.every((d,i)=>d===v.dirs[i]))continue;
    const resource=gates.some(s=>s.op===0xE5&&s.min||s.op===0xED&&s.max||s.op===0xF6&&s.min);
    candidates.push({entry,motion,stance,gates,score:+(stance===3&&!v.air)*100+ +(!!resource!==isShadow)*40+
     +(entry.mask!==v.mask&&[1,2,4,8,16,32].includes(v.mask))*20});
    break;
   }
  }
  cache.set(id,candidates);return candidates;
 }
 function words(actor,opponent,move,strength,context,options={}){
  const facing=(actor.read(0x24)<<24)>>24,air=KINativeInputControl.stance(actor,0)===3;
  const candidates=routes(actor.definition,move).filter(r=>(r.stance===3)===air)
   .sort((a,b)=>a.score-b.score+Math.abs(rank(a.entry.mask)-strength)-Math.abs(rank(b.entry.mask)-strength));
  const trial=new KINative.Actor(actor.definition);
  trial.noShadowMoves=actor.noShadowMoves;
  const fields=new Uint8Array(trial.fields.buffer),current=new Uint8Array(actor.fields.buffer);
  for(const {entry,motion,stance,gates} of candidates){
   fields.set(current);
   const gatesContext={...context,motionMove:motion.move};
   if(actor.disabledMoves?.has(motion.move)||!gates.every(s=>KINativeInputConditions.test(trial,opponent,s,gatesContext)))continue;
   const words=KIEasyReachKI1.compile(actor.definition,entry,motion,facing,false,stance===2);
   if(words&&(!options.probe||options.probe(words.slice(0,-1))?.move===motion.move))return words;
  }
  return null;
 }
 function match(input,def,pad,side){
  if(!def||!pad||!enabled(input,side))return null;
  const pressed=buttons(pad);
  return list(input,def).find(entry=>sameButtons(entry.buttons,pressed))||null;
 }
 globalThis.KIEasyReachMappings=Object.freeze({enabled,buttons,save,list,sameMove,match,routes,words});
})();
