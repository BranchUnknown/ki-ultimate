// Original arcade CPU routines in private decision memory; never runs the arcade scene/game loop.
(function(){
'use strict';
const Machine=typeof module!=='undefined'?require('./cpu.js').Machine:globalThis.KIMachine;
const settings={
 1:{entry:0x8800EBAC,rand:0x88005BDC,p1:0x8808BC00,pads:0x88087280,distance:0x880861F4,skill:0x8808DC2C,table:0x8800055C,hints:0x8808A588,finish:0x88089F10,ultra:0x88089F12,end:0x88088522,clock:0x880884F8,objects:30},
 2:{entry:0x8800D718,rand:0x880094E8,p1:0x887FC0B0,pads:0x887F677C,distance:0x887F56B4,skill:0x887FEA5C,table:0x880007B4,hints:0x887F9EA0,finish:0x887F9828,ultra:0x887F982A,end:0x887F7A3A,clock:0x887F7A10,objects:38}
};
class Arcade {
 constructor(definition,level){
  this.definition=definition;this.level=level;this.s=settings[definition.game];
  const gen=typeof module!=='undefined'?require('./gen/ai-ki'+definition.game+'.js'):globalThis['KIArcadeAI'+definition.game];
  this.machine=new Machine(gen,definition.image.bytes,{ki2:definition.game===2});
  this.machine.interp=pc=>{throw Error('Arcade AI escaped extracted kernel: '+(pc>>>0).toString(16));};
  const m=this.machine;m.T[(this.s.rand-0x88000000)>>>2]=()=>{m.rl[6]=this.random()|0;m.rh[6]=m.rl[6]>>31;return m.rl[31];};
  this.skill=level===5?50:level===0?1:m.rd8(this.s.table+16*level);m.wr8(this.s.skill,this.skill);
  this.decisions=0;this.requests=0;this.effects=[[0x24,1],[0x47,1],[0x60,4],[0x74,4],[0x78,4],[0xD4,1],[0xD6,1],[0xD7,1],[0xD8,1],[-0x184,2]];this.before=new Uint32Array(this.effects.length*2);
  this.rebind(definition);
 }
 rebind(definition){
  this.definition=definition;this.moveCommands=new Map();const inputs=new KINativeInputs(definition);
  for(const stance of [0,2,3])for(const entry of inputs.list(stance))for(const motion of entry.motions)if(!motion.unavailable&&!this.moveCommands.has(motion.move)){
   const has=op=>motion.steps.some(s=>s.op===op),kind=has(0xE9)?'finisher':has(0xE8)?'breaker':has(0xE3)?'auto':has(0xE2)?'linker':'manual';
   this.moveCommands.set(motion.move,{mask:entry.mask,kind});
  }
 }
 seedHints(hints){if(!hints||this.seededHints===hints)return;hints.profiles.fill(Math.min(255,this.skill*5+5),0,64);hints.profiles.fill(59-this.skill,64);this.seededHints=hints;}
 copy(actor,index,foreign=false){
  const m=this.machine,s=this.s,p=s.p1+index*256,bytes=new Uint8Array(actor.fields.buffer);
  m.ram2.set(bytes.subarray(0x200),p-0x88000000);
  if(this.definition.game===2&&index<2)m.ram2.set(bytes.subarray(0,0x100),p-0x88000000-0x200);
  if(foreign){
   // Shared actor fields describe the actual situation (height, velocity, flags,
   // damage/contact, cancel class). Foreign move numbers are never reinterpreted.
   // Shared fighters retain identity; replacement cast slots supply the original
   // game's range/body archetype (Thunder/Tusk, Cinder/Kim Wu, Riptor/Maya).
   m.wr8(p,index<2?actor.definition.type:actor.read(0));m.wr8(p+0xBF,0);
   // Generic moves 0..27 are shared; character-specific move IDs are not.
   if(actor.read(0x1E)>=28)m.wr8(p+0x1E,0xFF);
   m.wr8(p+0xD6,0);m.wr8(p+0xD7,0);
  }
 }
 tick(actor,opponent,frame,random,context){
  this.inputWord=0;
  if(context.roundEnded||context.roundTransition||context.movementLocked||!context.matchRunning||context.finisher||context.ultraRunning)return 0;
  const m=this.machine,s=this.s,side=context.side||0;this.random=random;
  this.copy(actor,side);this.copy(opponent,side^1,actor.definition.game!==opponent.definition.game);
  if(actor.definition.game!==opponent.definition.game&&actor.read(0xD7)&&actor.read(0xD6)<39){
   // Hints are situation IDs in each game's vocabulary. Translate the observed
   // threat instead of treating the other game's voice/move ID as an AI program.
   const projectile=context.actors?.slice(2).some(a=>a?.read(0)===18&&a.read(0x54)!==side&&a.read(0x61)!==20&&a.read(0x61)!==21);
   const situation=projectile?9:opponent.read(0x98,4)?12:opponent.read(0x2C)&1?7:6;
   m.wr8(s.p1+side*256+0xD6,situation);
  }
  for(let j=0;j<s.objects;j++){const other=context.actors?.[j+2];if(other?.read(0))this.copy(other,j+2,other.definition.game!==actor.definition.game);else m.wr8(s.p1+(j+2)*256,0);}
  m.wr32(s.distance,context.fighterDistance||0);m.wr8(s.finish,context.finisher?1:0);m.wr16(s.ultra,context.ultra?1:0);m.wr8(s.end,0);m.wr16(s.clock,context.roundSeconds??99);
  // Very Easy reacts to the fighter state without reading the opponent's raw controller word.
  m.wr32(s.pads+(side^1)*4,this.level===0?0:context.opponentHeld||0);
  m.wr32(this.definition.game===1?0x88088578:0x887F7A88,context.cpuOpponent?0:s.p1+(side^1)*256);
  if(context.aiHints){
   const hints=context.aiHints;
   this.seedHints(hints);
   // Keep repeated moves from raising Very Easy's defensive reaction rate.
   if(this.level===0)for(let i=0;i<64;i++)hints.profiles[i]=Math.min(hints.profiles[i],this.skill*5+5);
   m.ram2.set(hints.profiles,s.hints-0x88000000);
  }
  const vector=context.cameraDirection||[256,0],vectorBase=this.definition.game===1?0x88087B4C:0x887F705C;
  m.wr32(vectorBase,vector[0]);m.wr32(vectorBase+4,vector[1]);
  for(let i=0;i<2;i++)for(let k=0;k<this.effects.length;k++){const [offset,size]=this.effects[k];this.before[i*this.effects.length+k]=m['rd'+size*8](s.p1+i*256+offset)>>>0;}
  m.rl.fill(0);m.rh.fill(0);m.rl[3]=side;m.rl[29]=0x889FF000|0;m.rh[29]=-1;
  m.call(s.entry,20000);this.decisions++;
  const p=s.p1+side*256,move=m.rd8(p+0xBF);
  // Source-sanctioned direct combo requests have already passed the original
  // cancel-list checks. World consumes them once through NativeMoves.start.
  if(move&&move!==actor.read(0xBF)){actor.arcadeAIMove=move;this.requests++;}
  for(let i=0;i<2;i++)for(let k=0;k<this.effects.length;k++){const [offset,size]=this.effects[k],value=m['rd'+size*8](s.p1+i*256+offset)>>>0;if(value!==this.before[i*this.effects.length+k]&&(offset>=0||context.actors[i].definition.game===2))context.actors[i].write(offset,size,value);}
  this.inputWord=m.rd32(s.pads+side*4)>>>0;return this.inputWord&1023;
 }
}
globalThis.KINativeArcadeAI=Arcade;
})();
