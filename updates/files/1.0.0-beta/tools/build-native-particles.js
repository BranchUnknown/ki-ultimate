'use strict';
// KI2 particle art (pool 887FA898, drawn by 88003928): lossless additive index frames of the boot effect chunks the
// particles use - chunk 6 (types 1/7/8/9/14: its first frame) and chunk 10 (type 2: frame = +18 >> 2) - from the chain
// at 88095D00 (palette bank LBA 400, offset 0x5C00). Drawn with the ramp in particle +3 like any indexed additive frame.
// Output ki-arcade/out/art/native-additive/ki2/particles/a<chunk>-f<n>.png + meta.json {chunk: [{file,x,y,w,h}]}.
const fs=require('node:fs'),path=require('node:path');
const {decode}=require('./build-native-additive.js');
const root=path.join(__dirname,'../../ki-arcade'),CHUNKS=[6,10];
const disk=fs.openSync(path.join(root,'disk/kinst2.raw'),'r'),bank=Buffer.alloc(485*512);fs.readSync(disk,bank,0,bank.length,400*512);fs.closeSync(disk);
const effects=JSON.parse(fs.readFileSync(path.join(root,'out/art/kinst2/effects/meta.json')))['68'];
const crcTable=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xEDB88320^(n>>>1):n>>>1;return n>>>0;});
function chunk(type,data){const t=Buffer.from(type),body=Buffer.concat([t,data]),out=Buffer.alloc(body.length+8);out.writeUInt32BE(data.length);body.copy(out,4);let crc=0xFFFFFFFF;for(const b of body)crc=crcTable[(crc^b)&255]^(crc>>>8);out.writeUInt32BE((crc^0xFFFFFFFF)>>>0,body.length+4);return out;}
function png(w,h,rgba){const header=Buffer.alloc(13);header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=6;const rows=Buffer.alloc(h*(w*4+1));for(let y=0;y<h;y++)rgba.copy(rows,y*(w*4+1)+1,y*w*4,(y+1)*w*4);return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',require('node:zlib').deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);}
const out=path.join(root,'out/art/native-additive/ki2/particles');fs.mkdirSync(out,{recursive:true});
const meta={};let o=0x5C00,total=0;
for(let i=0;i<40&&o<bank.length-8;i++){
 const id=bank.readUInt16LE(o),count=bank.readUInt16LE(o+2),size=bank.readUInt32LE(o+4);if(!(count>0&&count<200&&size>16))break;
 if(CHUNKS.includes(id)&&!meta[id]){
  meta[id]=[];
  for(let n=0;n<count;n++){
   const offset=o+bank.readUInt32LE(o+8+4*n),geometry=effects[String(id)]?.[n];if(!geometry?.file)continue;
   const w=bank.readUInt16LE(offset+4),h=bank.readUInt16LE(offset+6),file='a'+id+'-f'+n+'.png';
   fs.writeFileSync(path.join(out,file),png(w,h,decode(bank,{offset,w,h})));
   meta[id].push({file,asset:'arcade/art/native-additive/ki2/particles/'+file,x:geometry.x,y:geometry.y,w,h});total++;
  }
 }
 o+=size;
}
fs.writeFileSync(path.join(out,'meta.json'),JSON.stringify(meta));
console.log('Dumped '+total+' KI2 particle index frames ('+Object.keys(meta).join(', ')+')');
