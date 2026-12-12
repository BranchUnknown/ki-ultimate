'use strict';
// KI1 ring-out landing overlay (8801457C -> 880147F4) for stages 6-9, rendered by the ORIGINAL code: the stage snapshot
// and its disk bank (8802D940) are loaded exactly as tools/build-ringout-backgrounds.js does, then 880147F4 is called once
// per animation index with 8808DE4A = index << 8808DF68 over a sentinel-filled display page. Every pixel it changes is
// overlay; nothing is decoded by hand. Output: assets/ringouts/ki1-stageN-landing.bin.gz = per index
// [u16 x, y, w, h] + w*h u16 RGB555 (FFFF = transparent), and a `landing` record in assets/ringouts/ki1.json.
//   node tools/build-ringout-landing-ki1.js
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),crypto=require('node:crypto');
const {Machine}=require('../js/engine/cpu');
const root=path.resolve(__dirname,'..'),arcade=path.resolve(root,'../ki-arcade'),rom=fs.readFileSync(path.join(arcade,'out/kinst_l15d.bin'));
const manifestFile=path.join(root,'assets/ringouts/ki1.json'),manifest=JSON.parse(fs.readFileSync(manifestFile,'utf8'));
const PAGES=[0x30000>>1,(0x30000+0x28000)>>1],SENTINEL=0xFFFF;
function capture(stage){
 const m=new Machine(require('../js/engine/gen/ki1'),rom),snapshot=zlib.gunzipSync(fs.readFileSync(path.join(arcade,'out/art/kinst/stages3d',String(stage).padStart(2,'0'),'ram.bin.gz')));
 m.ram2.set(snapshot);const disk=fs.openSync(path.join(arcade,'disk/kinst.raw'),'r');
 try{
  m.T[0x2d940/4]=()=>{const lba=m.rl[5]>>>0,sectors=m.rl[6]>>>0,b=Buffer.alloc(sectors*512);fs.readSync(disk,b,0,b.length,lba*512);m.ram2.set(b,0x600000);return m.rl[31];};
  m.skip([0x88001e78,0x88018994]);m.wr8(0x8808de44,0);m.wr16(0x8808de42,-1200);m.wr32(0x88040dc8,0x88500000);
  m.rl[29]=0x887e0000|0;m.rh[29]=-1;m.call(0x8801457c,30000000);   // first screen frame: loads and decodes the bank
 }finally{fs.closeSync(disk);}
 const header=m.rd32(0x880359f4)>>>0,chunk=m.rd32(header+4)>>>0,count=m.rd16(chunk+2)<<16>>16,shift=m.rd16(0x8808df68),y=m.rd16(0x8808df6a)<<16>>16;
 const frames=[];
 for(let index=0;index<count;index++){
  for(const b of PAGES)m.r_16.fill(SENTINEL,b,b+76800);
  m.wr16(0x8808de4a,index<<shift);m.rl[29]=0x887e0000|0;m.rh[29]=-1;m.call(0x880147f4,30000000);
  let page=null;for(const b of PAGES)for(let i=0;i<76800&&page===null;i++)if(m.r_16[b+i]!==SENTINEL)page=b;
  if(page===null){frames.push({x:0,y:0,w:0,h:0,pixels:new Uint16Array(0)});continue;}
  let x0=320,x1=-1,y0=240,y1=-1;for(let i=0;i<76800;i++)if(m.r_16[page+i]!==SENTINEL){const x=i%320,r=(i/320)|0;if(x<x0)x0=x;if(x>x1)x1=x;if(r<y0)y0=r;if(r>y1)y1=r;}
  const w=x1-x0+1,h=y1-y0+1,pixels=new Uint16Array(w*h);for(let r=0;r<h;r++)for(let x=0;x<w;x++)pixels[r*w+x]=m.r_16[page+(y0+r)*320+x0+x];
  frames.push({x:x0,y:y0,w,h,pixels});
 }
 return {count,shift,y,frames};
}
function pack(frames){
 const parts=[];for(const f of frames){const h=Buffer.alloc(8);h.writeUInt16LE(f.x,0);h.writeUInt16LE(f.y,2);h.writeUInt16LE(f.w,4);h.writeUInt16LE(f.h,6);parts.push(h,Buffer.from(f.pixels.buffer,f.pixels.byteOffset,f.pixels.byteLength));}
 return Buffer.concat(parts);
}
for(const record of manifest.stages){
 const c=capture(record.stage),raw=pack(c.frames),file='ki1-stage'+record.stage+'-landing.bin.gz';
 fs.writeFileSync(path.join(root,'assets/ringouts',file),zlib.gzipSync(raw,{level:9}));
 record.landing={file,count:c.count,shift:c.shift,y:c.y,drawn:c.frames.filter(f=>f.w).length,sha256:crypto.createHash('sha256').update(raw).digest('hex')};
 console.log('stage',record.stage,JSON.stringify({...record.landing,bytes:raw.length}));
}
fs.writeFileSync(manifestFile,JSON.stringify(manifest,null,2));   // the manifest's own format (2-space, no final newline)
