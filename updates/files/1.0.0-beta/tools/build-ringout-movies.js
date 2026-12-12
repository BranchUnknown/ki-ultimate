'use strict';
// KI2 ring-out movie source: 8800B278/B288 stage entries, 88001144 frame
// selection, 88020270 palette copy, 8802C92C indexed background raster.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../../ki-arcade'),out=path.resolve(__dirname,'../assets/ringouts');
function build(){
 const raw=fs.readFileSync(path.join(root,'out/kinst2_l14.bin')),fd=fs.openSync(path.join(root,'disk/kinst2.raw'),'r'),manifest={game:2,source:'8800B278 / 8800B288 / 88001144 / 8802C92C',stages:[]};fs.mkdirSync(out,{recursive:true});
 try{for(const stage of [0,4,5,6,8,9,11,12]){
  const index=raw[0xB278+stage],at=0xB288+index,entry=Array.from(raw.subarray(at,at+20)),lba=raw.readUInt32LE(at+12),sectors=raw.readUInt32LE(at+16),bank=Buffer.alloc(sectors*512);
  if(fs.readSync(fd,bank,0,bank.length,lba*512)!==bank.length)throw Error('Short disk bank');
  const frameCount=Math.floor((bank.length-256)/38400),file='ki2-stage'+stage+'.movie.gz';
  if(frameCount<entry[9])throw Error('Movie shorter than source loop '+stage);
  fs.writeFileSync(path.join(out,file),zlib.gzipSync(bank,{level:9}));
  manifest.stages.push({stage,index,entry,lba,sectors,file,frameCount,sha256:crypto.createHash('sha256').update(bank).digest('hex'),splatBanks:[8,9],animation:170,script:0x88031A90});
  console.log('PASS: KI2 stage '+stage+' '+frameCount+' indexed source movie frames, '+sectors+' sectors');
 }}finally{fs.closeSync(fd);}
 fs.writeFileSync(path.join(out,'ki2.json'),JSON.stringify(manifest,null,2));return manifest;
}
if(require.main===module)build();module.exports={build};
