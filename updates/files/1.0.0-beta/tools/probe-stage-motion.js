'use strict';
// Offline original KI1 camera codec probe (88030AC0/30B9C); never loaded in a match.
const fs=require('node:fs'),path=require('node:path'),{load}=require('./stage3d-port-ki1-oracle');
const root=path.resolve(__dirname,'../../ki-arcade');
function fixture(stage){
 const m=load(13),prog=fs.readFileSync(path.join(root,'out/kinst_l15d.bin')),at=0xE22C+stage*16,dst=prog.readUInt32LE(at),lba=prog.readUInt32LE(at+4),size=prog.readUInt32LE(at+8)*512,bytes=Buffer.alloc(size),fd=fs.openSync(path.join(root,'disk/kinst.raw'),'r');
 fs.readSync(fd,bytes,0,size,lba*512);fs.closeSync(fd);m.ram2.set(bytes,dst-0x88000000);
 for(let i=0;i<122;i++){const a=dst+i*4;m.wr32(a,m.rd32(a)+a);}
 m.wr8(0x88086238,stage);
 function render(camera){
  m.ram.fill(0,0x30000,0x55800);m.rl.fill(0);m.rh.fill(0);
  // The stage payload extends through 887EEE00. A stack at 887E0000
  // overwrites compressed pixels for right-end camera views.
  for(const [r,v]of [[23,m.rd32(dst+4)],[26,0x80030000],[27,camera],[29,0x880A0000]]){m.rl[r]=v|0;m.rh[r]=(v|0)>>31;}
  m.call(0x88030AC0,10000000);return m.r_16.slice(0x30000/2,0x55800/2);
 }
 return {m,render};
}
module.exports={fixture};
if(require.main===module)for(const n of process.argv.slice(2).map(Number)){const {render}=fixture(n),a=render(40);let changed=[];for(let s=1;s<8;s++){const b=render(40+s);changed.push(b.reduce((n,v,i)=>n+Number(v!==a[i]),0));}console.log(n,changed);}
