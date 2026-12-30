// Authored SNES-port Eyedol additions expressed in the arcade KI1 data grammar.
// Reference: ki-v1.1/port/js/romfix.js eyedolFinishers(). No MIPS code is replaced.
(function(){
'use strict';
const BASE=0x88900000,MOVE=BASE+0x100,HIT=BASE+0x400,INPUT=BASE+0x2800;
const SPEC=Object.freeze([
 Object.freeze({id:41,name:'No Mercy · Golf Swing',button:4,directions:[7,0,7],close:56,finisher:1}),
 Object.freeze({id:42,name:'Humiliation · Roar',button:4,directions:[5,0,5,0,5],finisher:5}),
 Object.freeze({id:43,name:'No Mercy · Green Fireball',button:2,directions:[7],close:200,far:48,finisher:1}),
 Object.freeze({id:45,name:'Ultra Combo',button:8,directions:[7,3],close:80,ultra:true}),
 Object.freeze({id:46,name:'Ultimate Combo · Golf Swing',button:2,directions:[7,3],close:72,combo:true})
]);
function build(raw){
 const bytes=new Uint8Array(0x905000);bytes.set(raw);const view=new DataView(bytes.buffer),offset=a=>a-0x88000000;
 const u32=a=>view.getUint32(offset(a),true),put=(a,data)=>bytes.set(data,offset(a)),w32=(a,n)=>view.setUint32(offset(a),n,true);
 const hex=s=>Uint8Array.from(s.match(/../g).map(v=>parseInt(v,16)));
 put(BASE,hex('455945444f4c3031')); // EYEDOL01 identifies the extended 47-entry table.
 const oldMoves=u32(0x88033AE0+44),oldHit=u32(0x88033BE8+44),oldInput=u32(0x88033B2C+176);
 put(MOVE,bytes.slice(offset(oldMoves),offset(oldMoves)+41*8));put(HIT,bytes.slice(offset(oldHit),offset(oldHit)+256*32));
 // These are the actual authored SNES records, rather than unrelated arcade
 // records with coincidentally equal numeric IDs. All three choose the same
 // intended victim reaction on standing/crouch/air/combo contacts.
 put(HIT+233*32,hex('2a0c0500000000000000000000000000000074002a2a2a034618000000000000'));
 // 234: the SNES port gave the golf swing TJ's wall-splat record (its 114). The arcade splat is not a reaction:
 // TJ's screen No Mercy (move 81) hits with his launch record 111, then runs OPP_8070 (op 50, below).
 put(HIT+234*32,hex('0808030003ff00009708001280000000000006800e1408052750600000000080'));
 put(HIT+235*32,hex('310c0400f0000000000000000500000000000080313131000000000000000000'));
 let cursor=BASE+0x3000;
 const allocate=data=>{cursor=Math.ceil(cursor/4)*4;const a=cursor;put(a,data);cursor+=data.length;return a;};
 const join=(...arrays)=>Uint8Array.from(arrays.flatMap(a=>Array.from(a)));
 const prefix=type=>hex('00470020ff7f0049'+type.toString(16).padStart(2,'0')+'00');
 const original=id=>u32(oldMoves+id*8);
 const until=(a,pattern,max=256)=>{const p=offset(a),find=hex(pattern);for(let i=0;i<max;i++)if(find.every((n,j)=>bytes[p+i+j]===n))return bytes.slice(p,p+i);throw Error('Eyedol source script signature missing');};
 const golf=until(original(12),'0018');
 const box=Array.from(golf).findIndex((_,i)=>golf[i]===0&&golf[i+1]===4&&golf[i+2]===7&&golf[i+3]===15);
 if(box<0)throw Error('Eyedol golf hitbox signature missing');golf[box+3]=234;
 // After contact, TJ's screen No Mercy ending: OPP_8070 sends the victim at the screen (StageFall 8800D064,
 // splat 44 frames later), SFX_OPP $AA, the follow-through, then the splat: SOUND $156C, SFX_OPP $B4, shake.
 const golfEnding=hex('00500000'+'0030aa00'+'230325032703280329032a03'+'2a14'+'002d6c15'+'0030b400'+'00250400'+'00102000'+'2a28'+'004b7800'+'0000');
 const nm1=allocate(join(prefix(1),golf,golfEnding));
 const launch=golf.slice(box,box+12);launch[2]=1;
 const ultimate=allocate(join(prefix(1),hex('0401'),launch,golf.slice(0,box),golf.slice(box+12),golfEnding));
 const danceBox=hex('000402eb5bba1ce50dd157b0');
 // Roar 47 is a separately streamed Eyedol bank (effect 21). Keep a valid
 // club stance while it loads, then switch animation; waiting at frame zero
 // makes the original renderer walk an unavailable sprite chunk.
 const humiliation=allocate(join(hex('00110000004d0000'),prefix(5),hex('00431500010f0045004411000001342f'),danceBox,hex('02050305050500250300002d0a1414401440004bb4000000')));
 const cast=until(original(11),'0018');
 const spawn=Array.from(cast).findIndex((_,i)=>cast[i]===0&&cast[i+1]===0x15&&cast[i+4]===25);
 if(spawn<0)throw Error('Eyedol fireball spawn signature missing');cast[spawn+4]=44;
 const nm2=allocate(join(prefix(1),hex('00441300'),cast,hex('14060e060a06004bc3000000')));
 cursor=Math.ceil(cursor/4)*4;const projectile=cursor;
 const projectileStart=hex('0012b80c00212b0000128e09002d2b020004fae9d2f309f50b08d4070008fafa');
 const cycle=hex('010203020502070209020008fafa0b020d020f0211021302150217020007');
 const loop=projectile+projectileStart.length;
 put(projectile,join(projectileStart,cycle));cursor=projectile+projectileStart.length+cycle.length;cursor=Math.ceil(cursor/4)*4;w32(cursor,loop);cursor+=4;
 // Move 34 is Eyedol's longer scripted combo. Insert his own triple-fireball
 // cast (move 32) before its club-swing finish, keeping the source strike records.
 const king=until(original(34),'00364a00');
 const kingOpening=until(original(34),'000134240011');
 // Go straight from the third cast into the golf swing while the victim is still stunned.
 const tripleFireballs=until(original(32),'18021702180216021502');
 const kingSwing=king.slice(kingOpening.length);
 for(const part of [kingOpening,kingSwing]){
  for(let i=0;i<part.length-11;i++){
   if(part[i]===0&&part[i+1]===4&&part[i+3]>=28&&part[i+3]<=31){part[i+2]=1;i+=11;}
  }
 }
 const strike=(move,record)=>{
  const start=offset(original(move));
  for(let i=start;i<start+150;i++)if(bytes[i]===0&&bytes[i+1]===4&&bytes[i+3]===record){
   const box=bytes.slice(i,i+12);box[2]=1;return box;
  }
  throw Error('Eyedol combo hitbox signature missing for move '+move);
 };
 // Alternate the source club and body combo routes. Each links one strike into an auto-double.
 const club=join(hex('0001340306010701'),strike(16,16),hex('080309010a010001340505020702'),strike(16,17),
  hex('0804000134060401050106010701'),strike(16,18),hex('0901'));
 const body=join(hex('0001340e010102010301'),strike(17,19),hex('0601080109010001340c040105010601'),strike(17,20),
  hex('07020801090100013428010102010301'),strike(17,21),hex('0801'));
 const ultra=allocate(join(hex('004a'),club,body,club,body,hex('0001340b'),kingOpening,hex('00013421'),tripleFireballs,hex('1802'),kingSwing,hex('004a0000')));
 for(const [id,script,source,animation]of[[41,nm1,12,36],[42,humiliation,37,36],[43,nm2,11,33],[44,projectile,25,43],[45,ultra,34,11],[46,ultimate,12,36]]){
  put(MOVE+id*8,bytes.slice(offset(oldMoves)+source*8,offset(oldMoves)+source*8+8));w32(MOVE+id*8,script);bytes[offset(MOVE)+id*8+4]=animation;
 }
 let list=INPUT,crouchEntry=0;
 for(const spec of SPEC){
  const steps=spec.ultra||spec.combo?[0xE2,2,0,0xE9,spec.combo?3:0,0]:[0xE7,0,0,0xE9,spec.id===42?2:1,0];
  if(spec.close!==undefined)steps.push(0xE0,spec.close,0);if(spec.far!==undefined)steps.push(0xEA,spec.far,0);
  // Arcade matcher decrements before comparing: zero means one sampled tick.
  for(const direction of spec.directions)steps.push(direction,0,10);
  steps.push(0xE1,10,spec.directions.at(-1),0xFF,spec.id,0);
  const motion=allocate(steps);if(spec.directions.at(-1)===5)crouchEntry=list;put(list,[spec.button,1,0,0]);w32(list+4,motion);list+=8;
 }
 let end=oldInput;
 for(let n=0;n<256;n++){const count=bytes[offset(end)+1];if(!count){end+=2;break;}end+=4+count*4;if(n===255)throw Error('Unterminated original Eyedol inputs');}
 put(list,bytes.slice(offset(oldInput),offset(end)));
 const crouchTable=0x88033B2C+176+8,crouch=u32(crouchTable);
 let stop=crouch;
 for(let entries=0;;entries++){
  const count=bytes[offset(stop)+1];
  if(!count){stop+=2;break;}
  if(entries>=255)throw Error('Unterminated Eyedol crouching inputs');
  stop+=4+count*4;
 }
 const crouchList=allocate(join(bytes.slice(offset(crouchEntry),offset(crouchEntry)+8),bytes.slice(offset(crouch),offset(stop))));
 w32(crouchTable,crouchList);
 w32(0x88033AE0+44,MOVE);w32(0x88033BE8+44,HIT);w32(0x88033B2C+176,INPUT);
 return bytes;
}
function present(image){return image.game===1&&image.bytes.length>=0x905000&&image.u32(BASE)===0x44455945&&image.u32(BASE+4)===0x31304C4F;}
function install(machine,bytes){
 machine.ram2.set(bytes.subarray(BASE-0x88000000),BASE-0x88000000);
 for(const a of[0x88033AE0+44,0x88033BE8+44,0x88033B2C+176])machine.wr32(a,new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(a-0x88000000,true));
 for(let i=0;i<128;i++){
  const c=machine.rd16(0x88090100+37*256+i*2),v=Math.max(c&31,(c>>>5)&31,(c>>>10)&31);
  machine.wr16(BASE+0x4F00+i*2,i?Math.round(v*2.6*.35)|(Math.min(31,Math.round(v*2.6))<<5)|(Math.round(v*2.6*.12)<<10):c);
 }
}
// Called at the normal KI1 frame boundary. Boss behavior uses the original
// move startup routine; victim reactions, contact and disk streams remain original.
function classicTick(board,g){
 const m=board.m;if((board.pc>>>0)!==0x8800142C)return;
 const side=g.P.findIndex(p=>m.rd8(p)===11),v=side<0?0:g.P[side^1];
 // Green ashes: the blitter reads a fighter's colours straight from the bank (88090100 + palette * 256; the
 // 880359DC pointer table is not used for fighters). While Eyedol's No Mercy dissolves a victim, his green copy
 // replaces the dissolve palette 37 in place; the original colours return as soon as the victim leaves it.
 const PAL=0x88090100+37*256,green=side>=0&&m.rd8(v)!==11&&m.rd8(0x88089F10)===1&&m.rd8(v+0x8C)===37;
 if(green&&!board.eyedolDissolve){board.eyedolDissolve=Array.from({length:128},(_,i)=>m.rd16(PAL+i*2));for(let i=1;i<128;i++)m.wr16(PAL+i*2,m.rd16(BASE+0x4F00+i*2));}
 else if(board.eyedolDissolve&&!green){board.eyedolDissolve.forEach((c,i)=>m.wr16(PAL+i*2,c));board.eyedolDissolve=null;}
 if(side<0)return;
 const a=g.P[side];if(m.rd8(v)===11)return;
 // any CPU flag: the ladder's CPU is 16, Classic Versus writes FF every frame
 if(!m.rd8(g.cpu[side])||m.rd8(0x88089F10)||m.rd8(0x88088522)||!m.rd16(a+0x54)||!m.rd8(v+0x8F)||!m.rd8(v+0xE4)||!m.rd8(v+0x91)||m.rd16(v+0x92)<75)return;
 const gap=Math.abs((m.rd32(a+4)|0)-(m.rd32(v+4)|0))/256;
 const rl=m.rl.slice(),rh=m.rh.slice();
 try{m.rl[30]=a|0;m.rh[30]=-1;m.rl[6]=gap<56?41:43;m.rh[6]=0;m.call(0x880063FC,10000);}finally{m.rl.set(rl);m.rh.set(rh);}
}
function cpuInput(world,side,fallback){
 const actor=world.actors[side],victim=world.actors[side^1];
 // any victim but a boss (Eyedol / Gargos are immune): KI2 fighters too, who share the KI1 danger bytes under
 // cross-play balanced danger (native-knockout.js danger), so CPU Eyedol always finishes in the Ultimate Ladder
 if(actor.definition.game!==1||actor.read(0)!==11||victim.read(0)===11||!present(actor.definition.image))return fallback();
 const state=world.sceneState;if(state.finisher)return 0;
 const eligible=victim.read(0x8F)&&victim.read(0xE4)&&victim.read(0x91)&&victim.read(0x92,2)>=75;
 if(!eligible){actor.finisherInput=null;return fallback();}
 const gap=Math.abs((actor.read(4,4)|0)-(victim.read(4,4)|0))/256;
 if(gap>=190){actor.finisherInput=null;return (actor.read(0x24)&128)?256:512;}
 if(!actor.finisherInput||actor.finisherInput.index>=actor.finisherInput.pads.length){
  const id=gap<56?41:43,entry=world.inputs[side].list(0).find(e=>e.motions[0]?.move===id);
  actor.finisherInput={index:0,pads:KINativeTraining.compile(actor.definition,entry,entry.motions[0],(actor.read(0x24)<<24)>>24)};
 }
 return actor.finisherInput.pads[actor.finisherInput.index++]||0;
}
globalThis.KIEyedolFinishers=Object.freeze({build,present,install,classicTick,cpuInput,spec:SPEC,base:BASE});
})();


