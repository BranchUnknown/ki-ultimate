// Ultimate additions: KI2 Gargos's finishers, expressed in the arcade KI2 data grammar (no MIPS code is replaced).
// The original game gives Gargos no finisher routes (docs/ki2-finishers-2026-11-07.md). Like KIEyedolFinishers, build()
// copies his move table and input list into an extension block and appends authored entries:
//  128 No Mercy 2 · Triple Fire Breath: his unused triple fire breath (move 44, animation 77; the original gates its input
//      behind a -1EE count he never fills). Victims react as they do to Eyedol's green fireball No Mercy (KI1 victims dissolve
//      in green ashes, KI1 reaction 42 + bank 19; KI2 victims use the bundled 1:11:43 reaction edits). Works in Danger and,
//      unlike Eyedol's, may be tried while the opponent is flashing red on the final bar (KI2's own finisher window).
//  129 No Mercy 1 · Blood Rain: the grounded Overhead Slam sets up an aerial carry and blood rain. Requires Danger.
//  130 Ultimate Combo · Portal: an uppercut and a victory taunt open a portal under the falling victim.
//  131 Ultra Combo: the CPU’s kick and flame route, then varied combo chains and an uppercut.
// The finisher begins on contact, not on input (the fire breath can be blocked or miss while the victim is flashing red), and
// ends when Gargos's move does. A saved reaction edit keyed to the Gargos move (2:11:128>victim) replaces the Eyedol one.
(function(){
'use strict';
const BASE=0x88900000,MOVE=BASE+0x100,INPUT=BASE+0x800,TYPE=11,COUNT=128,ULTRA_VARIANTS=4;
const MOVE_TABLE=0x8802FCC0+TYPE*4,INPUT_TABLE=0x8802FD0C+TYPE*16;
// source: the original move the script and move-table entry are copied from, length its script up to END_MOVE (verified).
// KI2 button masks: 1 QP, 2 MP, 4 FP. Directions: 0 neutral, 3 forward, 7 back (both games' tables are identical).
const SPEC=Object.freeze([
 Object.freeze({id:129,name:'No Mercy 1 · Blood Rain',source:12,length:0x82,eyedol:41,button:8,directions:[7,6,5,4,3],close:56,flashing:false,exit:'flight'}),
 Object.freeze({id:128,name:'No Mercy 2 · Triple Fire Breath',source:44,length:0x52,eyedol:43,button:4,directions:[5,4,3],far:48,flashing:true}),
 Object.freeze({id:130,name:'Ultimate Combo · Portal',source:41,length:0x6C,button:4,directions:[5],close:100,flashing:true,exit:'portal',combo:true}),
 Object.freeze({id:131,name:'Ultra Combo',source:41,button:2,directions:[3],close:125,ultra:true})
]);
const byId=id=>SPEC.find(s=>s.id===id);
function build(raw){
 if(raw.length>BASE-0x88000000+8&&new DataView(raw.buffer,raw.byteOffset).getUint32(BASE-0x88000000,true)===0x47524147)return raw;   // already extended
 const bytes=new Uint8Array(BASE-0x88000000+0x2000);bytes.set(raw);const view=new DataView(bytes.buffer),offset=a=>a-0x88000000;
 const u32=a=>view.getUint32(offset(a),true),put=(a,data)=>bytes.set(data,offset(a)),w32=(a,n)=>view.setUint32(offset(a),n,true);
 put(BASE,Uint8Array.from('GARGOS01',c=>c.charCodeAt(0)));
 const hex=s=>Uint8Array.from(s.match(/../g).map(n=>parseInt(n,16)));
 const oldMoves=u32(MOVE_TABLE),oldInput=u32(INPUT_TABLE);
 put(MOVE,bytes.slice(offset(oldMoves),offset(oldMoves)+COUNT*8));
 let cursor=BASE+0x1000;
 const allocate=data=>{cursor=Math.ceil(cursor/4)*4;const a=cursor;put(a,data);cursor+=data.length;return a;};
 const join=(...arrays)=>Uint8Array.from(arrays.flatMap(a=>Array.from(a)));
 const pose=animation=>[0,1,0x34,animation];
 const stock=id=>offset(u32(oldMoves+id*8));
 const strike=(id,record)=>{
  const start=stock(id);
  for(let i=start;i<start+110;i++){
   if(bytes[i]===0&&bytes[i+1]===4&&bytes[i+3]===record){
    const box=bytes.slice(i,i+12);box[2]=1;return box;
   }
  }
  throw Error('Gargos hitbox signature missing for move '+id);
 };
 const kick=join(pose(18),hex('0f020d020b020a01'),strike(18,5),hex('09010802'));
 const fire=join(pose(77),hex('0301050109010c010e0111011301007cc80000156f4236000000'),hex('19021b02'.repeat(4)));
 const chains=[
  join(pose(17),hex('0d020b020901'),strike(17,4),hex('08020902'),pose(18),hex('0b020a01'),strike(18,5),hex('090208020a02'),strike(18,5),hex('0902')),
  join(pose(20),hex('040206020701'),strike(20,11),hex('08020a02'),pose(12),hex('07020a020b01'),strike(21,12),hex('0c020d020b02'),strike(21,12),hex('0c02')),
  join(pose(56),hex('050206020901'),strike(36,15),hex('0b020c02'),pose(28),hex('050206020b01'),strike(38,1),hex('0c0210020b02'),strike(38,1),hex('0c02')),
  join(pose(3),hex('030305010702'),strike(3,9),hex('08020902'),pose(4),hex('080209010a01'),strike(4,0),hex('09020a020901'),strike(4,0),hex('0a02'))
 ];
 const uppercut=join(pose(67),hex('04010501060108020902'),strike(41,28),hex('0a020c020d030e05120500012e021404150317031f03'));
 const ultra=Array.from({length:ULTRA_VARIANTS},(_,variant)=>allocate(join(
  hex('007200010012420000124301'),kick,fire,chains[variant],chains[(variant+1)%ULTRA_VARIANTS],
  chains[(variant+2)%ULTRA_VARIANTS],uppercut,hex('007200010000'))));
 ultra.forEach((address,i)=>w32(BASE+0x20+4*i,address));
 for(const spec of SPEC){
  const start=stock(spec.source),end=start+(spec.length||0);
  if(spec.length&&(bytes[end]!==0||bytes[end+1]!==0))throw Error('Gargos move '+spec.source+' script signature missing');
  // the original body, then END_MOVE: the finisher's begin and end are bound natively (contact / tick below)
  const portal=hex('07010004011c4b884af0f7f1008e080209020a020c010000');
  const body=bytes.slice(start,end);
  if(spec.exit==='flight'){
   // The real slam's hitbox can pass just over shorter Danger poses across games.
   const box=body.findIndex((value,i)=>value===0&&body[i+1]===4&&body[i+3]===0x77);
   if(box<0)throw Error('Gargos grounded slam hitbox signature missing');
   body[box+2]=1;
  }
  const copy=spec.ultra?ultra[0]:allocate(spec.combo?portal:join(body,[0,0]));
  put(MOVE+spec.id*8,bytes.slice(offset(oldMoves)+spec.source*8,offset(oldMoves)+spec.source*8+8));w32(MOVE+spec.id*8,copy);
 }
 let list=INPUT,crouchEntry=0;
 for(const spec of SPEC){
  // E7: victim on the ground; E9 0/0: KI2's ordinary finisher window (final bar <= 1800, or Ultimate's Danger)
  const steps=spec.ultra?[0xE2,2,0,0xE9,1,0]:spec.combo?[0xE2,2,0,0xE9,0,0]:[0xE7,0,0,0xE9,0,0];
  if(spec.close!==undefined)steps.push(0xE0,spec.close,0);if(spec.far!==undefined)steps.push(0xEA,spec.far,0);
  spec.directions.forEach((d,i)=>steps.push(d,0,i?10:254));
  steps.push(0xE1,10,spec.directions.at(-1),0xFE,spec.id,0);
  const motion=allocate(steps);if(spec.directions.at(-1)===5)crouchEntry=list;put(list,[spec.button,1,0,0]);w32(list+4,motion);list+=8;
 }
 let end=oldInput;
 for(let n=0;n<256;n++){const count=bytes[offset(end)+1];if(!count){end+=2;break;}end+=4+count*4;if(n===255)throw Error('Unterminated original Gargos inputs');}
 if(list+(end-oldInput)>BASE+0x1000)throw Error('Gargos input list overflow');
 put(list,bytes.slice(offset(oldInput),offset(end)));
 const crouch=u32(INPUT_TABLE+8);
 let stop=crouch;
 for(let entries=0;;entries++){
  const count=bytes[offset(stop)+1];
  if(!count){stop+=2;break;}
  if(entries>=255)throw Error('Unterminated Gargos crouching inputs');
  stop+=4+count*4;
 }
 w32(INPUT_TABLE+8,allocate(join(bytes.slice(offset(crouchEntry),offset(crouchEntry)+8),bytes.slice(offset(crouch),offset(stop)))));
 w32(MOVE_TABLE,MOVE);w32(INPUT_TABLE,INPUT);
 return bytes;
}
function present(image){return image.game===2&&image.bytes.length>=BASE-0x88000000+8&&image.u32(BASE)===0x47524147&&image.u32(BASE+4)===0x3130534F;}
function ultraScript(image,random){return image.u32(BASE+0x20+4*((random?.()??0)%ULTRA_VARIANTS));}
const gargos=a=>!!a&&a.definition.game===2&&a.read(0)===TYPE&&present(a.definition.image);
// the No Mercy an actor (the fighter, not a projectile) is running
function running(actor){return gargos(actor)?byId(actor.read(-0x180))||null:null;}
// Input gate (native-input-conditions.js, E9): bosses are immune; the uppercut needs Danger while the Danger state is on.
function gate(actor,opponent,context){
 const spec=gargos(actor)&&byId(context.motionMove);if(!spec)return true;
 if(spec.ultra)return true;
 if(opponent.read(0)===11||context.finisherRestricted||context.teamFinisherBlocked||context.ultra||context.ultraRunning)return false;
 if(!spec.flashing&&context.balancedDanger&&!(opponent.read(0x91)&&opponent.read(0xE4)))return false;
 return true;
}
// A contact by Gargos (or his fire breath) while one of these moves runs (native-finisher-death.js mapping): the first
// begins the finisher and claims the victim's death; later contacts keep the death running.
function contact(attacker,victim,id,context){
 const owner=context.owner||attacker,spec=running(owner),state=context.sceneState;
 if(!spec||spec.ultra||!state||context.ultra||victim.read(0)===11)return null;
 const side=context.ownerSide??attacker.ownerIndex??0;
 if(!state.finisher){
  KINativeFinisherState.begin(owner,victim,1,{...context,side});
  // Eyedol's No Mercies darken the screen as they begin (op 47 0 20 7FFF)
  KINativeScreenEffects.set(state,0,0x20,0x7FFF);
  owner.gargosFinisher={spec,side,frames:0};
  // the fire breath's later flames are not combo hits: 3+ would turn the No Mercy into an Ultimate at its end
  // (KINativeFinisherState.advance); the attacker's count stays what the first contact made it
  state.gargosComboPin={side,count:owner.read(0x8D)};
 }else if(!owner.gargosFinisher)return null;
 else if(state.gargosComboPin?.side===side)owner.write(0x8D,1,state.gargosComboPin.count);
 const death=victim.finisherDeath;
 if(death?.gargos)return {id:death.reaction,death:true,repeat:true};
 const ki1=victim.definition.game===1;
 if(spec.exit){
  const portal=spec.exit==='portal',reaction=portal?(ki1?20:34):(ki1?19:34);
  victim.finisherDeath={kind:'knockdown',reaction,started:true,gargos:true,allowExit:portal,exit:portal?{swallow:1,portalDrop:true}:null};
  return {id:reaction,death:true};
 }
 if(ki1&&spec.eyedol===43){
  // Eyedol's green ashes: KI1 dissolve 42 on its streamed bank 19 (drawn green, native-test.js)
  KINativeArtStream.request(victim,19,context);
  victim.finisherDeath={kind:'ash',reaction:42,started:true,gargos:true};return {id:42,death:true};
 }
 const edits=globalThis.KIAnimationEdits,who=edits?.identity(victim),own='2:11:'+spec.id+'>'+who,key='1:11:'+spec.eyedol+'>'+who;
 const custom=edits&&(victim.previewFinisherEdit?.key===own?victim.previewFinisherEdit.spec:edits.get('reactions',own)||edits.get('reactions',key));
 if(custom){victim.finisherDeath={kind:'custom',reaction:custom.reaction,custom,configuration:custom,elapsed:0,pendingSource:id,started:true,gargos:true};return {id:custom.reaction,death:true};}
 // KI1 victims with no golf-swing edit (Riptor): Eyedol's own arcade-grammar golf swing, the launch reaction 8 (record 234)
 // and the screen splat (op 50, KI1 only, so started here)
 if(ki1&&spec.eyedol===41){
  KINativeStageFall.start(victim,side^1,state,((owner.read(4,4)|0)+(victim.read(4,4)|0))/512);
  victim.finisherDeath={kind:'splat',reaction:8,started:true,gargos:true};return {id:8,death:true};
 }
 // no equivalent reaction authored: the victim's own finite fall and knockout
 victim.finisherDeath={kind:'knockdown',reaction:ki1?19:34,started:true,gargos:true};
 return ki1?{id:19,death:true}:{id:34,death:true,fall:Object.freeze({gravity:0x60})};
}
// Every frame (native-world.js): once Gargos's No Mercy move is over, the finisher ends (KI2 SET_END_TIMER 195).
function tick(world){
 const pin=world.sceneState.gargosComboPin;
 if(pin&&world.sceneState.finisher)world.actors[pin.side]?.write(0x8D,1,pin.count);else if(pin)delete world.sceneState.gargosComboPin;
 for(let side=0;side<2;side++){
  const a=world.actors[side],f=a?.gargosFinisher;if(!f)continue;
  const state=world.sceneState;if(!state.finisher){delete a.gargosFinisher;delete state.gargosComboPin;continue;}
  f.frames++;
  const victim=world.actors[side^1];
  if(f.spec.exit==='portal'){
   if(f.frames===12){
    globalThis.KINativeArtStreamKI2?.request(a,0x43,0,0,world.context(side));
    KINativeMoves.start(a,KINativeVictory.selection(a,{alternate:true}).move,world.context(side));
    victim.finisherDeath.portalOpen=true;
   }
   if(!KINativeLaunch.hole(victim)?.done&&f.frames<150)continue;
  }
  if(f.spec.exit==='flight'){
   if(!f.landing){
    if(!a.ended&&a.read(-0x180)===f.spec.id&&a.read(0x34,2)===23)return;
    if((victim.read(0x98,4)|0)>0)return;
    const x=victim.read(4,4)|0,z=victim.read(8,4)|0;
    const dx=x-(a.read(4,4)|0),dz=z-(a.read(8,4)|0),distance=Math.hypot(dx,dz);
    const gap=Math.min(distance,24*256);
    f.landing={x,z,targetX:x-Math.round(distance?dx*gap/distance:0),targetZ:z-Math.round(distance?dz*gap/distance:0),facing:dx<0?-2:2};
    state.flyPickup=true;
   }
   if(f.pickup===undefined){
    const {targetX,targetZ,facing}=f.landing,x=a.read(4,4)|0,z=a.read(8,4)|0;
    const dx=targetX-x,dz=targetZ-z,distance=Math.hypot(dx,dz);
    a.write(0x24,1,facing);
    if(distance){
     const step=Math.min(1,2*256/distance);
     a.write(4,4,x+Math.round(dx*step));a.write(8,4,z+Math.round(dz*step));
     a.write(0x68,4,a.read(4,4));
     const image=a.definition.image,walk=image.u32(0x8802FC68+4*TYPE);
     a.write(0x34,2,1);a.frame=image.u8(walk+2+Math.floor((f.walkFrames||0)*1.25)%image.u8(walk));
     f.walkFrames=(f.walkFrames||0)+1;
     continue;
    }
    f.pickup=f.frames;
   }
   const carryFrame=f.frames-f.pickup;
   if(carryFrame<8){
    a.write(0x34,2,13);
    a.frame=carryFrame<4?9:10;
    continue;
   }
   {
    state.flyCarry=true;
    // The original Fly loop cycles forward through frames 18–22.
    const fly=a.definition.move(19),ascent=carryFrame-8;
    f.carry??={x:a.read(4,4)|0, facing:a.read(0x24),victimFacing:victim.read(0x24),animation:victim.read(0x34,2),frame:victim.frame};
    a.write(0x34,2,fly.animation);a.frame=18+Math.floor(ascent/6)%5;
    a.write(0x24,1,f.carry.facing);victim.write(0x24,1,f.carry.victimFacing);
    victim.write(0x34,2,f.carry.animation);victim.frame=f.carry.frame;
    const h=Math.min(600,16+ascent*1.6+ascent*ascent*.047)*256;
    for(const [fighter,fx,fz,fy] of [[a,f.carry.x,f.landing.targetZ,h],[victim,f.landing.x,f.landing.z,h-16*256]]){
     fighter.write(8,4,fz);
     fighter.write(4,4,fx);fighter.write(0x68,4,fx);fighter.write(0x0C,4,fy);fighter.write(0x98,4,fy);fighter.write(0x10,4,0);
    }
    if(ascent===79){
     const group=0xAA,samples=victim.definition.soundGroup(group);
     if(samples.length)world.emit([{kind:'character-sound',game:victim.definition.game,side:side^1,speakerSide:side^1,group,samples}]);
    }
    if(ascent===86||ascent===96||ascent===106)
     world.sparks.emit(a.definition.image,victim,side^1,4,0,{count:12,fallHeight:310*256});
    if(ascent<132)continue;
   }
   a.finishHidden=victim.finishHidden=true;
   state.flyAwayWinner=side;
  }
  if(state.finisherEnding||(a.read(-0x180)===f.spec.id&&f.frames<180))continue;
  KINativeFinisherState.end(a,195,world.context(side));delete a.gargosFinisher;
 }
}
// CPU Gargos finishes a Danger opponent (Eyedol's rule): the uppercut up close, the fire breath from mid range.
function cpuInput(world,side,fallback){
 const actor=world.actors[side],victim=world.actors[side^1];
 if(!gargos(actor)||victim.read(0)===11||world.training)return fallback();
 const state=world.sceneState;if(state.finisher)return 0;
 const eligible=victim.read(0x8F)&&victim.read(0xE4)&&victim.read(0x91)&&!victim.read(0x54,2);
 if(!eligible){actor.finisherInput=null;return fallback();}
 const gap=Math.abs((actor.read(4,4)|0)-(victim.read(4,4)|0))/256;
 if(gap>=190){actor.finisherInput=null;return (actor.read(0x24)&128)?256:512;}
 if(!actor.finisherInput||actor.finisherInput.index>=actor.finisherInput.pads.length){
  const id=gap<56?129:128,entry=world.inputs[side].list(0).find(e=>e.motions[0]?.move===id);if(!entry)return fallback();
  actor.finisherInput={index:0,pads:(KINativeTraining.compile(actor.definition,entry,entry.motions[0],(actor.read(0x24)<<24)>>24)||[]).concat([0,0])};
 }
 return actor.finisherInput.pads[actor.finisherInput.index++]||0;
}
const api=Object.freeze({build,present,ultraScript,running,gate,contact,tick,cpuInput,spec:SPEC,base:BASE});
globalThis.KIGargosFinishers=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})();
