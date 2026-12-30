'use strict';
// Offline source-renderer probe. Never loaded by the game.
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'../../ki-arcade');
const {KInst}=require(path.join(root,'tools/emu/kinst.js'));
function fixture(stage){
 const prog=fs.readFileSync(path.join(root,'out/kinst2_l14.bin'));
 const k=new KInst({rom:path.join(root,'roms/kinst2/ki2-l14.u98'),disk:path.join(root,'disk/kinst2.raw'),ki2:true});
 k.load(path.join(root,'out/state/ki2_fight_jago_maya.gz'));k.cpu.timerIrq=false;
 const fd=fs.openSync(path.join(root,'disk/kinst2.raw'),'r'),lba=prog.readUInt32LE(0x16A48+stage*16),n=prog.readUInt32LE(0x16A4C+stage*16),block=Buffer.alloc(n*512);
 fs.readSync(fd,block,0,block.length,lba*512);fs.closeSync(fd);k.ram2.set(block.subarray(0,0xEE0*512),0x618000);
 const mode={0:3,4:2,12:4,11:1}[stage]||0;
 k.wr8(0x887FF5C0,mode===3||mode===4?0:mode);k.wr8(0x887FF5D0,mode===3?1:0);k.wr8(0x887FF5D1,mode===4?1:0);
 k.wr8(0x887FF624,0x78);k.wr16(0x887FF5C8,0x7A);
 const sky=k.rd32(0x88618420)+8;
 function render(camera,time,trace){
  k.wr32(0x887FF5C4,time-1);k.ram.fill(0,0x30000,0x55800);
  // Animated skyline modes advance a second clock (8802DCB8). Make a
  // requested time reproducible instead of retaining the previous probe's phase.
  if(mode===1||mode===2||mode===4)k.wr8(0x887FF625,((time%(mode===4?196:mode===2?98:100))+(mode===4?196:mode===2?98:100)-1)%(mode===4?196:mode===2?98:100));
  const c=k.cpu,stop=0x880090A8|0;c.rl[26]=0x80030000|0;c.rh[26]=-1;c.rl[27]=camera;c.rh[27]=0;c.rl[31]=stop;c.rh[31]=-1;c.pc=0x8802D4C0|0;c.npc=(c.pc+4)|0;
  let done=false;c.trace=pc=>{trace?.(pc>>>0,c.rl);if((pc|0)===stop){done=true;c.halt='ret';}};
  for(let guard=0;!done&&guard<400;guard++)c.run(c.cycles+100000);
  c.trace=null;c.halt=null;if(!done)throw Error('Stage renderer did not return');
  return Uint16Array.from(k.ram16.subarray(0x30000/2,0x55800/2));
 }
 return {k,sky,render};
}
if(require.main===module){
 for(const stage of process.argv.slice(2).map(Number)){
  const {k,sky,render}=fixture(stage),a=render(392,0),b=render(392,120);let changed=0;
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])changed++;
  console.log(JSON.stringify({stage,sky:(sky>>>0).toString(16),changedAtFixedCamera:changed}));
 }
}
// Faster translated-source validation. Independent instruction traces still
// supply extraction plans and boundary reference frames through fixture().
function fastFixture(stage){
 const {Machine}=require('../js/engine/cpu'),reference=fixture(stage),prog=fs.readFileSync(path.join(root,'out/kinst2_l14.bin')),m=new Machine(require('../js/engine/gen/ki2'),prog);
 m.ram.set(reference.k.ram);m.ram2.set(reference.k.ram2);fs.closeSync(reference.k.ide.fd);
 const mode={0:3,4:2,12:4,11:1}[stage]||0;
 function render(camera,time){m.wr32(0x887ff5c4,time-1);m.ram.fill(0,0x30000,0x55800);if(mode===1||mode===2||mode===4){const period=mode===4?196:mode===2?98:100;m.wr8(0x887ff625,((time%period)+period-1)%period);}m.rl.fill(0);m.rh.fill(0);for(const[r,v]of[[26,0x80030000],[27,camera],[29,0x880A0000]]){m.rl[r]=v|0;m.rh[r]=(v|0)>>31;}m.call(0x8802d4c0,10000000);return m.r_16.slice(0x30000/2,0x55800/2);}
 return{k:m,render};
}
// The same renderer as fixture(), translated to JavaScript with watch points (about 15 times faster): what the builders
// extract from. The builders still compare a sample of views with the emulator above.
// Watched: the instructions whose registers the builders record, and every return address in the sky code.
const WATCH=[0x8802DBB4,0x8802D7CC,0x8802DAA0,0x8802D938,0x8802DAF8,0x8802DB94,0x8802DB5C,0x8802D894,0x8802D89C,0x8802D8C0,0x8802D8C8];
let watched;
function tracedFixture(stage){
 const {Machine}=require('../js/engine/cpu'),reference=fixture(stage),prog=fs.readFileSync(path.join(root,'out/kinst2_l14.bin'));
 if(!watched){const points=new Set(WATCH);for(let a=0x2D4C0;a<0x2E000;a+=4)if(prog.readUInt32LE(a)>>>26===3)points.add((0x88000000+a+8)>>>0);
  const module={exports:{}};new Function('module',require('./recomp').translate('ki2',points).source)(module);watched=module.exports;}
 const m=new Machine(watched,prog,{ki2:true}),c=reference.k.cpu;m.ram.set(reference.k.ram);m.ram2.set(reference.k.ram2);m.rl.set(c.rl);m.rh.set(c.rh);m.ram16=m.r_16;fs.closeSync(reference.k.ide.fd);
 const period={0:0,4:98,12:196,11:100}[stage]||0;
 function render(camera,time,trace){
  m.wr32(0x887FF5C4,time-1);m.ram.fill(0,0x30000,0x55800);if(period)m.wr8(0x887FF625,((time%period)+period-1)%period);
  m.watch=trace?pc=>trace(pc,m.rl):()=>{};m.rl[26]=0x80030000|0;m.rh[26]=-1;m.rl[27]=camera;m.rh[27]=0;m.call(0x8802D4C0,10000000);
  return m.r_16.slice(0x30000/2,0x55800/2);
 }
 return{k:m,sky:reference.sky,render};
}
module.exports={fixture,fastFixture,tracedFixture};

