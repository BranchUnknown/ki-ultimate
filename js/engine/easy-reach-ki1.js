// Fixed KI1 Easy Reach 2 shortcuts. Each row is a source move family, not an index
// into the fighter's move list. The original recognizer still decides when it can start.
(function(){
 'use strict';
 const B=KIInput.BTN;
 const X=B.SimpleTapCombo,Y=B.SimplePunchSpecial,K=B.SimpleKickSpecial,A=B.SimpleBlock;
 const YB=B.ExtraKick2,XA=B.ExtraPunch2,AB=B.ExtraKick1,XY=B.ExtraPunch1,RT=B.Layer;
 const face=KIInput.LAYER_FACES|KIInput.PUNCH_CHORDS|KIInput.KICK_CHORDS;
 const tables={
  1:{[Y]:50,[K]:[46,47,48],[YB]:[33,43,44],[XA]:{ids:[73,33],release:true},[AB]:{ids:[75,44],release:true},[RT|X]:[39,40,41],[RT|Y]:41},
  2:{[Y]:55,[K]:[49,51,50],[YB]:53,[XA]:42,[AB]:{ids:22,mask:4},[RT|X]:40},
  3:{[Y]:[67,66,65],[K]:89,[YB]:{ids:[57,58,59],resource:true},[XA]:{ids:[42,43,44],crouch:true},[AB]:54,[RT|X]:69,[RT|XA]:{ids:49,crouch:true},[RT|A]:{ids:15,crouch:true,mask:32},[RT|YB]:{ids:[60,61,62],resource:true},[RT|XY]:{ids:[90],resource:true}},
  4:{[Y]:[76,77,78],[K]:[49,50,50],[YB]:[35,36,37],[XA]:51,[AB]:{ids:[63],release:true},[RT|YB]:{ids:[62,63,64],release:true}},
  5:{[Y]:[85,5,23],[K]:[54,55,57],[YB]:[39,40,41],[XA]:{ids:[56,58],setup:[55,57]},[RT|X]:59,[RT|K]:{ids:[58,56],setup:[57,55]}},
  6:{[Y]:51,[K]:[74,75,76],[YB]:[57,58,59],[XA]:48,[AB]:[38,55,56],[RT|X]:[61,67,68],[RT|Y]:62,[RT|YB]:63,[RT|XA]:47,[RT|A]:46},
  7:{[Y]:[46,47,48],[K]:[3,1,2],[YB]:[43,44,45],[XA]:33,[AB]:42,[RT|X]:58,[RT|Y]:48,[RT|XA]:{ids:[81,82],resource:true}},
  8:{[Y]:[30,31,32],[K]:46,[YB]:[24,25,26],[XA]:38,[AB]:37,[RT|X]:{ids:[48,45],follow:[77]}},
  9:{[Y]:[47,83,47],[K]:[37,38,39],[YB]:[49,50,51],[XA]:[34,35,36],[AB]:9,[RT|X]:{ids:[2],crouch:true}},
  10:{[Y]:[14,23,24],[K]:[39,40,41],[YB]:61,[XA]:[49,50,51],[RT|X]:99,[RT|YB]:[37,54,55]},
  11:{[Y]:12,[K]:[15,22,23],[YB]:[11,26,27],[XA]:10},
 };
 const strengthOf=mask=>mask&36?2:mask&18?1:0;
 const direction=step=>step.op>0&&step.op<0x40;
 const activeMove=(a,ids)=>!!(a.read(0x2C)&4)&&ids.includes(a.read(0x1E));
 const resources=step=>step.op===0xE5&&step.min>0;
 const ready=(a,o,m,c)=>m.steps.every(s=>s.op<0xE0||s.op===0xE1||KINativeInputConditions.test(a,o,s,c));
 const candidates=new WeakMap();
 function inputsFor(inputs,stance){
  let cached=candidates.get(inputs);
  if(!cached)candidates.set(inputs,cached=new Map());
  if(!cached.has(stance))cached.set(stance,inputs.list(stance));
  return cached.get(stance);
 }
 function compile(def,entry,motion,facing,classic,crouch){
  if(classic){
   // A back/forward charge can be held diagonally down so the fighter guards low without walking.
   motion={...motion,steps:motion.steps.map(s=>s.min>=10&&[13,17].includes(s.op)?{...s,op:s.op===13?4:6}:s)};
  }
  // Triple Laser Storm overlaps the earlier Plasma Slice entry if its initial
  // forward is still within Plasma Slice's seek window at the final press.
  if(def.type===6&&motion.move===63)motion={...motion,steps:motion.steps.map((step,i)=>i===4?{...step,min:8}:step)};
  const words=KINativeTraining.compile(def,entry,motion,facing);
  if(!words)return null;
  const attack=words.length-2;
  if(crouch){
   const direction=(words.slice(0,attack+1).findLast(word=>word&128)||128)&0x3C0;
   words[attack]=direction|entry.mask;
  }
  if(!entry.release)return words;
  // Source release motions seek a held attack on the same historical frame
  // as the last direction. Keep both together before releasing the attack.
  const before=words.slice(0,attack);
  if(motion.steps.at(-1)?.op===0xE1&&motion.steps.at(-1).max>=0x40)before.pop();
  const lastDirection=(words[attack]&0x3C0)||((before.at(-1)||0)&0x3C0);
  if((before.at(-1)&0x3C0)!==lastDirection||!before.length)before.push(lastDirection);
  const prefix=Array(Math.max(1,entry.hold+1-before.length)).fill(entry.mask);
  return [...prefix,...before.map(word=>word|entry.mask),lastDirection,0];
 }
 function choice(actor,opponent,inputs,request,strength,context,{probe,classic=false}={}){
  const spec=typeof request==='object'&&!Array.isArray(request)?request:{ids:request};
  const configured=Array.isArray(spec.ids)?spec.ids:[spec.ids];
  const ids=configured.length===3?[configured[strength],...configured.filter((_,i)=>i!==strength)]:configured;
  const facing=(actor.read(0x24)<<24)>>24,air=!!actor.read(0x98,4),found=[];
  for(const stance of air?[3]:[0,2])for(const entry of inputsFor(inputs,stance)){
   if(entry.release!==!!spec.release||!entry.release&&entry.hold||spec.mask&&!(entry.mask&spec.mask))continue;
   for(const motion of entry.motions){
    const index=ids.indexOf(motion.move);
    if(index<0||motion.unavailable||classic&&motion.extra||actor.disabledMoves?.has(motion.move)||motion.steps.some(s=>s.op===0xE9||s.op===0xE8))continue;
    if(spec.motion&&!spec.motion(motion,entry))continue;
    if(!spec.combo&&!spec.follow&&!spec.setup&&motion.steps.some(s=>s.op===0xE2||s.op===0xE3||s.op===0xE6))continue;
    if(motion.steps.some(resources)&&(!spec.resource||actor.noShadowMoves))continue;
    if(!ready(actor,opponent,motion,context))continue;
    const words=compile(actor.definition,entry,motion,facing,classic,spec.crouch);
    if(words)found.push({words,move:motion.move,score:index*1000+Math.abs(strengthOf(entry.mask)-strength)*100+words.length+stance});
   }
  }
  for(const result of found.sort((a,b)=>a.score-b.score)){
   if(!probe||probe(result.words.slice(0,-1))?.move===result.move)return result.words;
  }
  return null;
 }
 const contextual=(ids)=>({ids,follow:true});
 function request(actor,opponent,pad,pressed,combo){
  const type=actor.definition.type,word=pad&face,layer=pad&RT,air=!!actor.read(0x98,4);
  if(!word||!(pressed&(word|RT)))return;
  const key=word|layer;
  if(type===11&&activeMove(actor,[9,10,29])&&key===A)return contextual([13,19]);
  if(type===2&&activeMove(actor,[6,42,61])){
   const moves={[XA]:66,[Y]:40,[YB]:67,[K]:[50,51,50]};
   if(moves[key])return contextual(moves[key]);
  }
  if(type===2&&combo&&key===A)return {ids:41,combo:true,crouch:true,mask:4};
  if(type===4){
   if(key===X&&pad&(B.Left|B.Right)){
    const forward=((actor.read(0x24)<<24)>>24)>0?B.Right:B.Left;
    return pad&forward?29:[83,4];
   }
   if(air&&key===XA)return [82];
   if(key===(RT|YB))return actor.read(0xBB)?{ids:[42,62,63,64],release:true,resource:true}:tables[4][key];
   const powered={[RT|Y]:{ids:[76,77,78],release:true},[RT|K]:{ids:[49,50],release:true},[RT|XA]:{ids:[85,51],release:true},[RT|AB]:{ids:[42,63],release:true,resource:!!actor.read(0xBB)}};
   if(powered[key])return powered[key];
  }
  if(type===7&&combo){
   if(key===(RT|Y))return {ids:[49,50],combo:true,mask:2};
   if(key===(RT|K))return {ids:[90,67,65],combo:true};
  }
  if(type===7&&air){
   if(key===Y)return [51,52,53];
   if(key===(RT|Y))return activeMove(actor,[51,52,53])?contextual(83):[53];
  }
  if(type===8&&key===(RT|X)&&activeMove(actor,[30,31,32,38,45,46,48]))return contextual([77,48,45]);
  if(type===9){
   if(key===Y&&activeMove(actor,[47,83]))return contextual(48);
   if(key===Y&&activeMove(actor,[48]))return contextual(53);
   if(key===X){const back=((actor.read(0x24)<<24)>>24)>0?B.Left:B.Right;if(pad&back)return [28,29];}
   if(key===YB&&opponent.read(0x98,4)&&[37,38,39,41,42,85,88].includes(actor.read(0x1E)))return {ids:[85,61,49],combo:true,mask:1};
  }
  if(type===10){
   if(air&&key===K)return [90];
   if(air&&key===YB)return null;   // Dragon Breath has no KI1 airborne input record.
   if(air&&key===(RT|YB))return [62,66,67];
   if(activeMove(actor,[14,23,24])&&[K,YB,XA].includes(key))return contextual({[K]:[39,40,41],[YB]:61,[XA]:[49,50,51]}[key]);
  }
  if(key===X||key===A||combo&&!layer&&(key===Y||key===K))return;
  return tables[type]?.[key]??null;
 }
 function select(actor,opponent,inputs,pad,pressed,strength,combo,state,context,options){
  if(actor.definition.game!==1)return;
  if(state.ki1Motion&&state.ki1Motion.until<context.frameCounter)state.ki1Motion=null;
  const pending=state.ki1Motion;
  if(pending&&pending.setup.includes(actor.read(0x1E))){
   const words=choice(actor,opponent,inputs,pending.spec,strength,context,options);
   if(words){state.ki1Motion=null;return {words,keepCombo:true};}
  }
  // Thunder also accepts RT just after a normal shortcut, while that
  // special is still active. Let the source cancel checks decide whether
  // the corresponding charged or shadow input can be taken.
  if(actor.definition.type===4){
   const attack=pad&face;
   if(!(pad&RT)&&pressed&attack&&[Y,K,YB,XA,AB].includes(attack)){
    state.ki1ThunderAttack={attack,until:context.frameCounter+30};
   }
   const previous=state.ki1ThunderAttack;
   if(!attack&&pressed&RT&&!combo&&actor.read(0x2C)&4&&previous?.until>=context.frameCounter){
    pad|=previous.attack;state.ki1ThunderAttack=null;
   }
  }
  const move=request(actor,opponent,pad,pressed,combo);
  if(move===undefined)return;
  if(move==null)return {words:null};
  const words=choice(actor,opponent,inputs,move,strength,context,options);
  if(words)return {words,keepCombo:combo};
  if(move.setup&&!(actor.read(0x2C)&6)){
   const start=choice(actor,opponent,inputs,move.setup,strength,context,options);
   if(start){state.ki1Motion={until:context.frameCounter+90,setup:move.setup,spec:move};return {words:start};}
  }
  return {words:null};
 }
 // InputFrame's final block records the two physical controller
 // words after CPU decisions. Present one assist motion to the unchanged
 // cabinet recognizer, then put the player's original history back.
 class CabinetInput {
  constructor(board){
   this.machine=board.m;this.pending=[null,null];this.saved=[];
   const m=this.machine,ki2=board.game===2;
   this.layout=ki2?{input:0x887F677C,ring:0x887F67F8,cursor:0x887F6FF8}:{input:0x88087280,ring:0x880872E8,cursor:0x88087AE8};
   const index=(((ki2?0x880010C0:0x88000918)|0)-m.base)>>>2,original=m.T[index];
   if(typeof original!=='function')return;
   this.installed=true;
   m.T[index]=()=>{
    const next=original();
    for(let side=0;side<2;side++){
     const words=this.pending[side];this.pending[side]=null;
     if(words)this.apply(side,words);
    }
    return next;
   };
  }
  set(side,words){
   if(!this.installed||this.saved.length||!words?.length||words.length>256)return false;
   this.pending[side]=words;
   return true;
  }
  apply(side,words){
   const m=this.machine,input=this.layout.input+4*side,release=input+8,ring=this.layout.ring+1024*side;
   const cursor=m.rd32(this.layout.cursor),start=cursor-4*words.length;
   const save=(address,size,value)=>{
    this.saved.push([address,size,size===2?m.rd16(address):m.rd32(address)]);
    if(size===2)m.wr16(address,value);else m.wr32(address,value);
   };
   let held=0,previous=0,packed=0;
   words.forEach((word,i)=>{
    previous=held;held=word;
    packed=held|((held&~previous)<<16);
    save(ring+((start+4*i)&1020),4,packed);
   });
   save(input,4,packed);
   save(release,2,previous&~held);
  }
  finish(){
   const m=this.machine;
   for(const [address,size,value] of this.saved){if(size===2)m.wr16(address,value);else m.wr32(address,value);}
   this.saved.length=0;
   this.pending.fill(null);
  }
 }
 globalThis.KIEasyReachKI1=Object.freeze({select,CabinetInput,compile});
})();
