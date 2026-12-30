'use strict';
// Extract draw plans from the source renderer, not temporal camera sweeps.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const {fixture,tracedFixture}=require('./probe-stage-sky');require('../js/render/native-sky');require('../js/data/native-stages');
const root=path.join(__dirname,'../../ki-arcade/out');
// KI_BUILD_CHECKS=sample (set by tools/release/build-data.js for installs): check a sample of the camera views
// against the source renderer instead of every one (the extraction itself is unchanged)
const FULL=process.env.KI_BUILD_CHECKS!=='sample';
function expressions(ops,base,nodes,intern){
 // spare rows below the screen: the renderer draws a little past row 239 and copies those rows back up
 const pixels=new Int32Array(base.length+320*8).fill(-1),get=(kind,a,b)=>{
  const key=String.fromCharCode(kind,a&65535,a>>>16,b&65535,b>>>16);let index=intern.get(key);if(index===undefined){index=nodes.length/3;nodes.push(kind,a,b);intern.set(key,index);}return index;
 },mix=(kind,a,b)=>a<0&&b<0?-(kind===2?((((-a-1)+0x421)&0x7BDE)+((-b-1)&0x7BDE))>>>1:((((-a-1)>>>1)&0x3DEF)+(((-b-1)>>>1)&0x3DEF)))-1:get(kind,a,b);
 pixels.set(Int32Array.from(base,v=>-v-1));
 for(let i=0;i<ops.length;){
  const kind=ops[i++],dst=ops[i++],src=ops[i++],n=ops[i++],extra=kind===0||kind===3?ops[i++]:null;
  for(let x=0;x<n;x++){
   const value=kind===0?get(0,src+x,extra):kind===1?pixels[src+x]:kind===2?mix(2,pixels[src+x],pixels[src+x+1]):kind===3?mix(3,pixels[src],pixels[extra]):kind===5?-ops[i++]-1:-1;
   if(dst+x>=0&&dst+x<pixels.length)pixels[dst+x]=value;
  }
 }
 const spans=[];for(let p=0;p<base.length;){if(pixels[p]<0){p++;continue;}let n=1;while(p+n<base.length&&pixels[p+n]===pixels[p]+n)n++;spans.push(p,n,pixels[p]);p+=n;}
 return spans;
}
for(const number of (process.argv.slice(2).length?process.argv.slice(2).map(Number):[1,3,15])){
 if(number===4||number===11)throw Error('Use build-native-animated-skies.js for animated skyline stages');
 const stage=KINativeStageCatalog.find(s=>s.game===2&&s.n===number);if(!stage)throw Error('Missing stage '+number);
 const {k,sky,render}=tracedFixture(number),emulated=fixture(number).render,skyStart=sky&0x7FFFFF,bytes=Buffer.from(k.ram2.subarray(skyStart,0x7F4000)),source=new Uint16Array(bytes.length>>>1);
 for(let i=0;i<source.length;i++)source[i]=bytes.readUInt16LE(i*2);
 const frames=[],nodes=[],intern=new Map();let comparisons=0;
 const pixel=a=>((a&0x7FFFF)-0x30000)/2;
 for(const frame of Array.from({length:stage.frames.at(-1).index*8+1},(_,camera)=>({index:camera}))){
  const ops=[],base=render(frame.index,0,(pc,r)=>{
   if(pc===0x8802D7CC)ops.push(5,pixel(r[24]),0,4,r[13]&65535,r[13]>>>16,k.cpu.rh[13]&65535,k.cpu.rh[13]>>>16);
   else if(pc===0x8802DAA0){const src=((r[17]>>>0)-(sky>>>0))/2,dst=pixel(r[24]),n=(r[25]-r[24])/2,row=k.rd16(0x887FF5C8);assert.ok(Number.isInteger(src));ops.push(0,dst,src,n,row);}
   else if(pc===0x8802D938)ops.push(r[10]?2:1,pixel(r[24]),pixel(r[17]),(r[23]-r[17])/2);
   else if(pc===0x8802DAF8)ops.push(1,pixel(r[24])-1,pixel(r[24]),1);
   else if(pc===0x8802DB94)ops.push(1,pixel(r[25])+1,pixel(r[25]),1);
   else if(pc===0x8802DB5C)ops.push(3,pixel(r[27]),pixel(r[24]),1,pixel(r[17]));
   else if(pc===0x8802D894)ops.push(4,pixel(r[26])-324,0,4);
   else if(pc===0x8802D89C)ops.push(4,pixel(r[26])-328,0,4);
   else if(pc===0x8802D8C0)ops.push(4,pixel(r[26])-8,0,4);
   else if(pc===0x8802D8C8)ops.push(4,pixel(r[26])-4,0,4);
  });
  const spans=expressions(ops,base,nodes,intern);
  if(FULL||frame.index%16===0||frame.index===stage.frames.at(-1).index*8)for(const time of [1,35,120,360]){
   const expected=emulated(frame.index,time);comparisons++;
   assert.deepEqual(KINativeSky.expressionRender(base,source,nodes,spans,time),expected,'Sky expression graph must preserve every source pixel '+number+'/'+frame.index+'/'+time);
  }
  frames.push({index:frame.index,base:Buffer.from(base.buffer).toString('base64'),spans});
 }
 const data={version:2,cameraStep:1,sky:bytes.toString('base64'),nodes,frames},out=path.join(root,stage.dir,'sky.json.gz');fs.writeFileSync(out,zlib.gzipSync(JSON.stringify(data),{level:9}));
 console.log('PASS: '+stage.id+' '+comparisons+' pixel-exact source frames; '+fs.statSync(out).size+' resident sky bytes');
}








