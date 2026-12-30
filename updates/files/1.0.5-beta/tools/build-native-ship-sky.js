'use strict';
// Ship stage source plans: independent continuous sky clock, quarter-rate waves,
// and nine source sway offsets. No original code runs in native presentation.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),assert=require('node:assert/strict');
// KI_BUILD_CHECKS=sample (installs): compare every 8th camera with the source renderer instead of every one
const FULL=process.env.KI_BUILD_CHECKS!=='sample';
const {fixture,fastFixture,tracedFixture}=require('./probe-stage-sky');require('../js/render/native-sky');require('../js/data/native-stages');
const stage=KINativeStageCatalog.find(s=>s.id==='ki2:12'),{k,sky,render}=tracedFixture(12),emulator=fixture(12),skyStart=sky&0x7fffff,bytes=Buffer.from(k.ram2.subarray(skyStart,0x7f4000)),source=new Uint16Array(bytes.length/2);
for(let i=0;i<source.length;i++)source[i]=bytes.readUInt16LE(i*2);
const animated=new Uint16Array(49*40*324),palette=k.rd32(0x88618424)>>>0;
for(let phase=0;phase<49;phase++){
 let at=k.rd32(0x88618428+phase*4)>>>0;
 for(let row=0;row<40;row++){let x=0,last=0;while(x<320){const code=k.rd8(at++),n=(code&15)+1;last=k.rd16(palette+(code>>>4)*2)&65535;assert.ok(x+n<=320,'wave RLE row');animated.fill(last,(phase*40+row)*324+x,(phase*40+row)*324+x+n);x+=n;}animated.fill(last,(phase*40+row)*324+320,(phase*40+row+1)*324);}
}
// Lists of numbers, each distinct one stored once: data holds them end to end, intern() returns a list's number.
class Pool{
 constructor(){this.data=new Int32Array(1<<20);this.size=0;this.start=[];this.count=[];this.table=new Int32Array(1<<21).fill(-1);this.hashes=[];}
 get values(){return this.data.subarray(0,this.size);}
 intern(list){
  const n=list.length,data=this.data;let h=n;for(let i=0;i<n;i++){h=Math.imul(h^list[i],0x9e3779b1);h^=h>>>15;}
  let mask=this.table.length-1,slot=h&mask;
  for(let id;(id=this.table[slot])>=0;slot=(slot+1)&mask)if(this.hashes[id]===h&&this.count[id]===n){const at=this.start[id];let i=0;while(i<n&&data[at+i]===list[i])i++;if(i===n)return id;}
  const id=this.start.length;this.table[slot]=id;this.hashes.push(h);this.start.push(this.size);this.count.push(n);
  if(this.size+n>this.data.length){const grown=new Int32Array(this.data.length*2);grown.set(this.data);this.data=grown;}
  for(let i=0;i<n;i++)this.data[this.size++]=list[i];
  if(this.start.length*2>this.table.length){this.table=new Int32Array(this.table.length*2).fill(-1);mask=this.table.length-1;for(let k=0;k<=id;k++){let s=this.hashes[k]&mask;while(this.table[s]>=0)s=(s+1)&mask;this.table[s]=k;}}
  return id;
 }
}
const fast=fastFixture(12),commands=new Pool(),literals=new Pool(),blockIds=new Pool(),frames=[],blocks=[],blockOffsets=[];
let independentChecks=0,checks=0,maxCommands=0,planBytes=0;
const pixel=a=>((a&0x7ffff)-0x30000)/2,max=stage.frames.at(-1).index*8,cameras=process.argv.includes('--probe')?[0,1,7,8,200,392,max-4,max]:Array.from({length:max+1},(_,i)=>i);
const literal=values=>literals.start[literals.intern(values)];
const command=record=>commands.intern(record);
function encode(ids){const bytes=[];let previous=0;for(const id of ids){const delta=id-previous;let v=((delta<<1)^(delta>>31))>>>0;do{let b=v&127;v>>>=7;if(v)b|=128;bytes.push(b);}while(v);previous=id;}return Uint8Array.from(bytes);}
function compile(ops,base){const records=[],written=new Uint8Array(76800),needed=new Uint8Array(76800),need=i=>{if(i>=0&&i<76800&&!written[i])needed[i]=1;};
 for(let i=0;i<ops.length;){const kind=ops[i++],dst=ops[i++];let src=ops[i++];const n=ops[i++],extra=kind===0||kind===3?ops[i++]:0;if(kind===5){src=literal(ops.slice(i,i+n));i+=n;}records.push([kind,dst,src,n,extra]);for(let x=0;x<n;x++){if(kind===1)need(src+x);else if(kind===2){need(src+x);need(src+x+1);}else if(kind===3){need(src);need(extra);}if(dst+x>=0&&dst+x<76800)written[dst+x]=1;}}
 const ids=[];for(let i=0;i<76800;){if((written[i]&&!needed[i])||!base[i]){i++;continue;}const at=i,values=[];while(i<76800&&(!written[i]||needed[i])&&base[i]&&values.length<1024)values.push(base[i++]);ids.push(command([5,at,literal(values),values.length,0]));}
 for(const record of records)ids.push(command(record));maxCommands=Math.max(maxCommands,ids.length);const idsOfBlocks=[];let begin=0;
 const store=end=>{const values=ids.slice(begin,end),known=blockIds.start.length,id=blockIds.intern(values);if(id===known){const encoded=encode(values);blockOffsets.push(blocks.length,encoded.length);for(const byte of encoded)blocks.push(byte);}idsOfBlocks.push(id);begin=end;};
 for(let i=0;i<ids.length;i++)if(i-begin+1>=8&&((Math.imul(ids[i],0x9e3779b1)&31)===0||i-begin+1>=64))store(i+1);if(begin<ids.length)store(ids.length);
 const encoded=encode(idsOfBlocks),plan=new Int32Array(ids.length);assert.equal(KINativeSky.decodePlan(encoded,plan,blocks,blockOffsets),ids.length);assert.ok(plan.every((v,i)=>v===ids[i]),'plan round trip');planBytes+=encoded.length;return{encoded,plan};
}
try{for(const camera of cameras)for(let sway=-4;sway<=4;sway++){
 k.wr8(0x887f56f4,sway&255);emulator.k.wr8(0x887f56f4,sway&255);fast.k.wr8(0x887f56f4,sway&255);const ops=[],base=render(camera,0,(pc,r)=>{
  if(pc===0x8802DBB4){const row=k.rd8(0x887ff624);if(row<40)ops.push(6,pixel(r[26]+r[18]),row*324,324);}
  else if(pc===0x8802D7CC)ops.push(5,pixel(r[24]),0,4,r[13]&65535,r[13]>>>16,k.cpu.rh[13]&65535,k.cpu.rh[13]>>>16);
  else if(pc===0x8802DAA0){const dst=pixel(r[24]),n=(r[25]-r[24])/2,ptr=r[17]>>>0,row=k.rd16(0x887ff5c8)<<16>>16;if(ptr>=0x80030000&&ptr<0x80055800)ops.push(1,dst,pixel(ptr),n);else ops.push(0,dst,(ptr-(sky>>>0))/2,n,row>=102?2147483647:row);}
  else if(pc===0x8802D938)ops.push(r[10]?2:1,pixel(r[24]),pixel(r[17]),(r[23]-r[17])/2);
  else if(pc===0x8802DAF8)ops.push(1,pixel(r[24])-1,pixel(r[24]),1);
  else if(pc===0x8802DB94)ops.push(1,pixel(r[25])+1,pixel(r[25]),1);
  else if(pc===0x8802DB5C)ops.push(3,pixel(r[27]),pixel(r[24]),1,pixel(r[17]));
  else if(pc===0x8802D894)ops.push(4,pixel(r[26])-324,0,4);
  else if(pc===0x8802D89C)ops.push(4,pixel(r[26])-328,0,4);
  else if(pc===0x8802D8C0)ops.push(4,pixel(r[26])-8,0,4);
  else if(pc===0x8802D8C8)ops.push(4,pixel(r[26])-4,0,4);
 });
 const {encoded,plan}=compile(ops,base);
 if(FULL||camera%8===0||camera===max)for(const time of(process.argv.includes('--probe')?[0,1,35,120,197,360]:[0,35,120])){const actual=KINativeSky.planRender(commands.values,literals.values,source,animated,plan,plan.length,time),expected=fast.render(camera,time);if(process.argv.includes('--probe')||camera%100===0){assert.deepEqual(expected,emulator.render(camera,time),'Independent ship source '+camera+'/'+sway+'/'+time);independentChecks++;}let different=0,first;for(let i=0;i<76800;i++)if(actual[i]!==expected[i]){different++;first??=[i%320,i/320|0,actual[i],expected[i]];}assert.equal(different,0,JSON.stringify({camera,sway,time,different,first}));checks++;}
 frames.push({index:camera*9+sway+4,plan:Buffer.from(encoded).toString('base64')});
 if(sway===4&&camera%10===0)console.log(JSON.stringify({camera,max,checks,independentChecks,commands:commands.start.length,literals:literals.size,planBytes,blockBytes:blocks.length,maxCommands}));
}
 if(!process.argv.includes('--probe')){const data={version:6,blocks:Buffer.from(blocks).toString('base64'),blockOffsets:Buffer.from(Uint32Array.from(blockOffsets).buffer).toString('base64'),cameraStep:1,swayVariants:9,sky:bytes.toString('base64'),commands:Buffer.from(commands.values.slice().buffer).toString('base64'),literals:Buffer.from(Uint16Array.from(literals.values).buffer).toString('base64'),frames,maxCommands,animated:Buffer.from(animated.buffer).toString('base64')},out=path.resolve(__dirname,'../../ki-arcade/out',stage.dir,'sky.json.gz');fs.writeFileSync(out,zlib.gzipSync(JSON.stringify(data),{level:9}));console.log('PASS ship plans '+checks+' source comparisons / '+independentChecks+' independent checks; '+fs.statSync(out).size+' bytes');}
 else console.log('PASS ship probe '+checks+' source comparisons');
}finally{fs.closeSync(emulator.k.ide.fd);}





