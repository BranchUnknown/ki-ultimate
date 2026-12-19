/* Native KI2 ambient/scene particles, decimal types 7 and 10–16. */
(function(){
'use strict';
const BASE=0x887fa898,COUNT=200,SIZE=28;
let defaults;
const read=(p,o,n=1)=>{let v=0;for(let i=0;i<n;i++)v|=p.fields[o+i]<<(i*8);return n===4?v|0:v;};
const write=(p,o,n,v)=>{for(let i=0;i<n;i++)p.fields[o+i]=v>>>(i*8);};
const short=(p,o)=>read(p,o,2)<<16>>16;
function decode(image){const bytes=image.bytes||image.ram2||image;const patterns=Array.from({length:7},(_,i)=>Object.freeze(Array.from(bytes.subarray(0x12b24+i*8,0x12b2c+i*8))));defaults=Object.freeze({patterns:Object.freeze(patterns)});return defaults;}
function create(stage,options={}){const data=options.data||defaults;if(!data)throw Error('Decode KI2 particle data first');const pool=new Uint8Array(COUNT*SIZE);if(options.pool)pool.set(options.pool);return{stage,data,pool,particles:Array.from({length:COUNT},(_,slot)=>({slot,fields:pool.subarray(slot*SIZE,(slot+1)*SIZE)})),seed:options.seed>>>0||0,wind:options.wind||0,accumulator:options.accumulator||0,frame:0,events:[]};}
function random(s,c){s.seed=((s.seed>>>9)^s.seed^(s.seed<<23)^(c.count|0))>>>0;return s.seed;}
function spawn(s,c,r){
 const pattern=r.pattern===undefined?null:s.data.patterns[r.pattern],type=pattern?pattern[6]:r.type;
 if(type!==7&&(type<10||type>16))throw RangeError('Ambient particle type must be 7 or 10?16');
 const p=s.particles.find(p=>!read(p,0));if(!p)return null;
 const life=pattern?pattern[5]:r.life||0,spread=pattern?pattern[0]:r.spread||0,scale=pattern?pattern[1]:r.velocityScale||0,bias=pattern?(pattern[2]<<24>>24):r.velocityBias||0;
 write(p,0,4,0);write(p,24,4,r.animationWord===undefined?0x02000000:r.animationWord);
 write(p,0,1,type);write(p,3,1,r.ramps||0);write(p,4,4,r.x||0);write(p,8,4,r.z||0);write(p,12,4,r.y||0);write(p,1,1,life);
 if(life===20)write(p,1,1,(random(s,c)&15)+20);
 const v=random(s,c);if(v&2)write(p,27,1,r.flip===undefined?2:r.flip);if(v&1)write(p,3,1,(r.ramps||0)>>>8);
 write(p,18,2,pattern?pattern[4]:r.gravity||0);write(p,16,2,((v&255)+bias)*scale+(r.vy||0));
 write(p,20,2,((random(s,c)&255)-128)*spread+(r.vx||0));write(p,22,2,((random(s,c)&255)-128)*spread+(r.vz||0));return p;
}
function jungle(s,c){
 if(s.stage!==1||c.transition)return;
 const wind=c.wind===undefined?s.wind:c.wind&255;s.wind=wind;
 const sum=s.accumulator+wind+5;s.accumulator=sum&255;if(sum<=199)return;s.accumulator=(s.accumulator+56)&255;
 let x=((c.cameraX|0)+((random(s,c)&511)-256)*256)|0,r=(random(s,c)&255)|(wind<3?128:0),pattern=2,ramps=0x0a0a;
 if(r>127){r=(r-56)*2;if(x< -4096)x=(-x)|0;if(x>24575){pattern=3;ramps=0;}}
 const a=s.data.patterns[pattern];spawn(s,c,{pattern,x,z:r*128+61440,ramps,animationWord:0x02000000+(a[3]<<16)+(a[7]<<8)});
}
function impact(s,c,r){const pattern=random(s,c)&1;return spawn(s,c,{pattern,x:r.x,z:r.z,y:r.y,ramps:0xcece,vy:320,vx:r.vx||0,vz:-256,flip:-2});}
function orbit(s,c,r){
 const f=(c.fighters||[])[r.owner||0]||{},x=((f.x|0)+((random(s,c)&255)-128)*512)|0,z=((f.z|0)+((random(s,c)&255)-128)*512)|0,y=((f.y|0)+((random(s,c)&255)-128)*512)|0;
 return spawn(s,c,{type:16,x,z,y,life:(r.owner||0)^1,gravity:r.gravity||0,flip:-2});
}
function update(s,c){
 for(const p of s.particles){const t=read(p,0);if(t!==7&&(t<10||t>16))continue;
 if(t===7){const life=read(p,1);write(p,1,1,life-1);if(!life){p.fields.fill(0);continue;}write(p,24,1,read(p,24)+1);let vy=short(p,16)-short(p,18);write(p,16,2,vy);write(p,12,4,read(p,12,4)+vy);
  if((read(p,12,4)|0)<0){if((read(p,12,4)|0)<-0x40000){p.fields.fill(0);continue;}write(p,12,4,0);write(p,20,2,short(p,20)>>1);write(p,22,2,short(p,22)>>1);if((-vy>>1)<0x181&&read(p,1)>11)write(p,1,1,12);write(p,16,2,-vy>>1);}
  write(p,4,4,read(p,4,4)+short(p,20));write(p,8,4,read(p,8,4)+short(p,22));continue;
 }
 if(t===16){const f=(c.fighters||[])[read(p,1)^1]||{},bound=((((BASE+p.slot*SIZE)&12)>>>2)*2+4)*256;
  for(const [pos,vel,key]of [[12,16,'y'],[4,20,'x'],[8,22,'z']]){const old=short(p,vel),v=old+((((read(p,pos,4)-(f[key]|0))|0)>>20&128)-64);if(v>=-bound&&v<=bound)write(p,vel,2,v);write(p,pos,4,read(p,pos,4)+old);}continue;
 }
 if(t===12||t===13){const life=read(p,1);write(p,1,1,life-1);if(!life)p.fields.fill(0);else write(p,24,1,read(p,24)+read(p,26));continue;}
 let anim=t===15?(read(p,5)+read(p,13))&12:read(p,24)+(t===10?2:1),limit=t===10?64:t===11?40:255;if(t!==15&&anim>=limit)anim-=t===14?255:limit;
 write(p,24,1,anim);
 const life=read(p,1);write(p,1,1,life-1);if(!life){p.fields.fill(0);continue;}
 const vy=short(p,16)-short(p,18);if(t!==11||vy>=-288)write(p,16,2,vy);write(p,12,4,read(p,12,4)+vy);write(p,4,4,read(p,4,4)+short(p,20));write(p,8,4,read(p,8,4)+short(p,22));
 if(t!==14){const vx=short(p,20);if(vx>63||vx< -64){write(p,20,2,vx-(vx>>5));const vz=short(p,22);write(p,22,2,vz-(vz>>5));}}
 }
}
function advanceDraw(s){for(const p of s.particles)if((read(p,0)&127)===16)write(p,24,1,read(p,24)+4>=72?0:read(p,24)+4);}
function drawScale(p,rawDepth=0x100000){
 const type=read(p,0)&127,normal=type!==16&&read(p,3)>=128,life=read(p,1);
 let depth=rawDepth>>9;
 if(type===7&&life<8)depth=Math.imul(depth,life)>>3;
 if(type===10||type===11)depth=depth>>>1;else if(type===12||type===13||type===14)depth=depth<<1;else if(type===15){depth=depth<<1;depth=(depth+(depth>>>1))|0;}if(normal)depth=depth<<1;
 return depth>>>1;
}
function drawList(s,context={}){
 return s.particles.filter(p=>(read(p,0)&127)===7||((read(p,0)&127)>=10&&(read(p,0)&127)<=16)).map(p=>{
 const type=read(p,0)&127,palette=read(p,3),normal=type!==16&&palette>=128,animation=read(p,24),scale=drawScale(p,context.rawDepth?.[p.slot]);
 return{slot:p.slot,type,scaleX:scale,scaleY:scale,...(type===16?{maskFrame:((animation&248)>>>2)+3}:{}),bank:type===7||type===14?'boot':type===15?'stage-special':type===16?'character':'stage',chunk:type===10?10:type===11?11:type===12||type===13?read(p,25):type===7||type===14?6:type===15?(context.specialChunk||200):(context.characterChunk||166),frame:type===7||type===14?1:type===16?((animation&248)>>>2)+1:((animation&252)>>>2)+1,palette:type===16?null:normal?palette&127:palette,blend:type===16?'special':normal?'normal':'add',fade:type===12||type===13?16:type===7?(read(p,1)<16?(read(p,1)^15)<<1:0):type===14?((read(p,1)^15)<<1)&255:0,scale:(type===10||type===11?0.5:type===12||type===13||type===14?2:type===15?3:1)*(normal?2:1),x:read(p,4,4),z:read(p,8,4),y:read(p,12,4),flip:(read(p,27)<<24>>24)<0,order:context.order||0};
 });
}
function step(s,c={}){s.events=[];if(c.ambient!==false)jungle(s,c);for(const r of c.spawns||[])spawn(s,c,r);for(const r of c.orbits||[])orbit(s,c,r);for(const r of c.impacts||[])impact(s,c,r);update(s,c);if(c.draw)advanceDraw(s);s.frame++;return{state:s,events:s.events,drawList:c.collectDrawList===false?undefined:drawList(s,c)};}
const api={decode,create,step,ambient:jungle,drawList,drawScale,spawn,orbit,impact,advanceDraw,read,write};globalThis.KINativeStageParticlesKI2=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})();
