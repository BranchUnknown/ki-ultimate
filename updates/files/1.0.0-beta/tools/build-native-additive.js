'use strict';
// Lossless source additive indices, including opaque colour-zero runs versus skipped pixels.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const root=path.join(__dirname,'../../ki-arcade');
let total=0,bytes=0;
const crcTable=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xEDB88320^(n>>>1):n>>>1;return n>>>0;});
function chunk(type,data){const t=Buffer.from(type),body=Buffer.concat([t,data]),out=Buffer.alloc(body.length+8);out.writeUInt32BE(data.length);body.copy(out,4);let crc=0xFFFFFFFF;for(const b of body)crc=crcTable[(crc^b)&255]^(crc>>>8);out.writeUInt32BE((crc^0xFFFFFFFF)>>>0,out.length-4);return out;}
function png(w,h,rgba){const header=Buffer.alloc(13);header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=6;const rows=Buffer.alloc(h*(w*4+1));for(let y=0;y<h;y++)rgba.copy(rows,y*(w*4+1)+1,y*w*4,(y+1)*w*4);return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);}
function decode(block,frame){
 const {offset:off,w,h}=frame;if(block.readUInt16LE(off+4)!==w||block.readUInt16LE(off+6)!==h)throw Error('Source dimensions differ');
 const rgba=Buffer.alloc(w*h*4);let p=off+8;
 for(let row=0;row<h;row++){
  const length=block[p],end=p+length;if(!length||end>block.length)throw Error('Invalid source additive row');
  if(length>1){let q=p+2,x=block[p+1];while(q<end){const v=block[q++];if(!v){if(q>=end)throw Error('Invalid source skip');x+=block[q++];continue;}const count=(v&7)+1;if(x+count>w)throw Error('Source run exceeds frame');for(let i=0;i<count;i++){const o=((h-1-row)*w+x++)*4;rgba[o]=v&248;rgba[o+3]=255;}}}
  p=end;
 }
 return rgba;
}
function build(){for(const game of [1,2]){
 const folder=path.join(root,'out/art',game===1?'kinst':'kinst2','fighters'),disk=fs.openSync(path.join(root,'disk',game===1?'kinst.raw':'kinst2.raw'),'r');
 try{for(const name of fs.readdirSync(folder).filter(n=>/^\d\d_/.test(n))){
  const meta=JSON.parse(fs.readFileSync(path.join(folder,name,'meta.json'))),frames=new Map(meta.anims.flatMap(a=>a.frames).filter(g=>g.blend==='add'&&g.file&&g.w).map(g=>[g.file,g]));if(!frames.size)continue;
  const block=Buffer.alloc(meta.sectors*512);fs.readSync(disk,block,0,block.length,meta.lba*512);
  const dir=path.join(root,'out/art/native-additive','ki'+game,name);fs.mkdirSync(dir,{recursive:true});const index={},payload=[];let offset=0;
  for(const [file,frame]of frames){const data=png(frame.w,frame.h,decode(block,frame));fs.writeFileSync(path.join(dir,file),data);index[file]=[offset,data.length,'image/png'];offset+=data.length;payload.push(data);total++;}
  const header=Buffer.from(JSON.stringify(index)),prefix=Buffer.alloc(8);prefix.write('KITP');prefix.writeUInt32LE(header.length,4);const pack=Buffer.concat([prefix,header,...payload]);fs.writeFileSync(path.join(dir,'textures.kipack'),pack);bytes+=pack.length;
 }}finally{fs.closeSync(disk);}
}console.log('Dumped '+total+' lossless additive index/mask frames; '+(bytes/1048576).toFixed(2)+' MB bundled');}
if(require.main===module)build();module.exports={decode,png};
