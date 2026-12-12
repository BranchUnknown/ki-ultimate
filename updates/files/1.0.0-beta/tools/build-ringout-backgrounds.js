'use strict';
// Offline CPU-only original KI1 GfxDecode extraction for 8801457C. Outputs stay
// inside this workspace; no GPU upscale and no modification of shared art banks.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),crypto=require('node:crypto');
const {Machine}=require('../js/engine/cpu'),{png}=require('../../ki-arcade/tools/emu/kinst');
const root=path.resolve(__dirname,'../../ki-arcade'),out=path.resolve(__dirname,'../assets/ringouts'),raw=fs.readFileSync(path.join(root,'out/kinst_l15d.bin'));
function build(){
 const fd=fs.openSync(path.join(root,'disk/kinst.raw'),'r'),manifest={game:1,source:'8801457C / 88031170 / 88031250',stages:[]};
 fs.mkdirSync(out,{recursive:true});
 try{for(const stage of [6,7,8,9]){
  const snapshot=zlib.gunzipSync(fs.readFileSync(path.join(root,'out/art/kinst/stages3d',String(stage).padStart(2,'0'),'ram.bin.gz'))),m=new Machine(require('../js/engine/gen/ki1'),raw);
  m.ram2.set(snapshot);m.rl[29]=0x884FF000|0;m.rh[29]=-1;
  const lba=m.rd32(0x8808DF5C),sectors=m.rd32(0x8808DF58),bank=Buffer.alloc(sectors*512);
  if(fs.readSync(fd,bank,0,bank.length,lba*512)!==bank.length)throw Error('Short disk bank');m.ram2.set(bank,0x600000);
  const entry={stage,lba,sectors,bankSHA256:crypto.createHash('sha256').update(bank).digest('hex'),presentation:{landingY:m.rd16(0x8808df64)<<16>>16,depth:m.rd16(0x8808df66)<<16>>16,animationShift:m.rd16(0x8808df68),animationY:m.rd16(0x8808df6a)<<16>>16,shake:Array.from({length:10},(_,i)=>m.rd16(0x88035d28+i*2)<<16>>16)},frames:[]};
  for(const index of [0,1]){
   const stream=bank.readUInt32LE(8+index*4),destination=index?0x88760000:0x88700000,offset=destination-0x88000000,maxHeight=index?240:480;
   m.ram2.fill(255,offset,offset+320*maxHeight*2);
   m.rl[4]=0;m.rh[4]=0;m.rl[5]=stream|0;m.rh[5]=-1;m.call(0x88031170,10000000);
   const count=m.rl[2];if(count!==1)throw Error('Unexpected image count '+count);
   m.rl[26]=destination|0;m.rh[26]=-1;m.call(0x88031250,20000000);
   let w=0,h=0;
   for(let y=0;y<maxHeight;y++)for(let x=0;x<320;x++)if(m.rd16(destination+(y*320+x)*2)!==65535){w=Math.max(w,x+1);h=Math.max(h,y+1);}
   if(w!==320||h<240)throw Error('Unexpected image extent '+w+'x'+h);
   const pixels=Buffer.from(m.ram2.subarray(offset,offset+w*h*2)),rgba=new Uint8Array(w*h*4);
   for(let i=0;i<w*h;i++){const v=pixels.readUInt16LE(i*2);rgba[i*4]=(v&31)*255/31;rgba[i*4+1]=(v>>>5&31)*255/31;rgba[i*4+2]=(v>>>10&31)*255/31;rgba[i*4+3]=255;}
   const file='ki1-stage'+stage+'-'+index;
   fs.writeFileSync(path.join(out,file+'.rgb555.gz'),zlib.gzipSync(pixels,{level:9}));fs.writeFileSync(path.join(out,file+'.png'),png(rgba,w,h));
   entry.frames.push({index,stream,destination,width:w,height:h,file:file+'.rgb555.gz',sha256:crypto.createHash('sha256').update(pixels).digest('hex')});
  }
  manifest.stages.push(entry);console.log('PASS: KI1 stage '+stage+' original splash images '+entry.frames.map(f=>f.width+'x'+f.height).join(', '));
 }}finally{fs.closeSync(fd);}
 fs.writeFileSync(path.join(out,'ki1.json'),JSON.stringify(manifest,null,2));return manifest;
}
if(require.main===module)build();module.exports={build};
