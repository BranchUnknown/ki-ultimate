// KI2 source sky span plans, extracted offline. No original engine runs in a match.
(function(){
'use strict';
// The browser's own base64 decoder where it has one: the Ship's sky is 150 MB of text, and a loop over its characters took 10 s.
const bytes=text=>{if(Uint8Array.fromBase64)return Uint8Array.fromBase64(text);const raw=atob(text),out=new Uint8Array(raw.length);for(let i=0;i<out.length;i++)out[i]=raw.charCodeAt(i);return out;};
const words=text=>{const raw=bytes(text);return new Uint16Array(raw.buffer,raw.byteOffset,raw.length>>>1);};
const ints=text=>{const raw=bytes(text);return new Int32Array(raw.buffer,raw.byteOffset,raw.length>>>2);};
function expressionRender(base,sky,nodes,spans,time,out=new Uint16Array(base.length),values=new Uint16Array(nodes.length/3),animated=null,period=1,context={marks:new Uint32Array(nodes.length/3),epoch:0}){
 out.set(base);const epoch=++context.epoch,marks=context.marks;
 // Evaluate only dependencies of this camera's visible spans. The full resident
 // graph includes every camera; traversing all of it each frame causes hitches.
 const color=index=>{if(index<0)return -index-1;if(marks[index]===epoch)return values[index];const i=index*3,kind=nodes[i],a=nodes[i+1],b=nodes[i+2];let value;
  if(kind===4)value=animated[Math.floor(((time%period+period)%period)/2)*128*324+a];
  else if(kind===0)value=sky[a+Math.trunc(time*16/(b+110))%320];
  else if(kind===2)value=(((color(a)+0x421)&0x7BDE)+(color(b)&0x7BDE))>>>1;
  else value=((color(a)>>>1)&0x3DEF)+((color(b)>>>1)&0x3DEF);
  marks[index]=epoch;return values[index]=value;
 };
 for(let i=0;i<spans.length;i+=3){const p=spans[i],n=spans[i+1],index=spans[i+2];for(let j=0;j<n;j++)out[p+j]=color(index+j);}return out;
}
class Sky {
 constructor(data){
  if(data.version!==2&&data.version!==3)throw Error('Unsupported native sky format');this.animated=data.animated?words(data.animated):null;this.period=data.period||1;this.cameraStep=data.cameraStep||8;
  this.sky=words(data.sky);this.nodes=Int32Array.from(data.nodes);this.values=new Uint16Array(this.nodes.length/3);this.expressionContext={marks:new Uint32Array(this.values.length),epoch:0};
  this.frames=new Map(data.frames.map(f=>[f.index,{base:words(f.base),spans:Int32Array.from(f.spans)}]));
  this.pixels=new Uint16Array(76800);this.image=new ImageData(320,240);this.time=-1;this.index=-1;
 }
 draw(gl,index,time,viewport){
  const frame=this.frames.get(index);if(!frame)throw Error('Missing native sky camera '+index);
  if(time!==this.time||index!==this.index){
   expressionRender(frame.base,this.sky,this.nodes,frame.spans,time,this.pixels,this.values,this.animated,this.period,this.expressionContext);const rgba=this.image.data;
   for(let i=0;i<this.pixels.length;i++){const value=this.pixels[i],p=i*4;rgba[p]=(value&31)*255/31;rgba[p+1]=((value>>>5)&31)*255/31;rgba[p+2]=((value>>>10)&31)*255/31;rgba[p+3]=255;}
   if(this.texture)gl.updateTexture(this.texture,this.image);else{this.texture=gl.texture(this.image);this.gl=gl;}
   this.time=time;this.index=index;
  }
  gl.draw(this.texture,...viewport,{filter:true});
 }
 release(){if(this.texture)this.gl.free(this.texture);this.texture=null;this.frames.clear();this.sky=null;this.pixels=null;this.image=null;this.nodes=null;this.values=null;this.animated=null;this.expressionContext=null;}
}
function tileRender(tiles,map,time,period,out=new Uint16Array(76800)){
 let at=Math.floor(((Math.trunc(time)%period+period)%period)/2)*600;
 for(let y=0;y<240;y+=8)for(let x=0;x<320;x+=16){const from=map[at++]*128;for(let row=0;row<8;row++)out.set(tiles.subarray(from+row*16,from+row*16+16),(y+row)*320+x);}
 return out;
}
class AnimatedSky extends Sky {
 constructor(data){
  super({version:2,sky:'',nodes:[],frames:[]});this.tiles=words(data.tiles);this.period=data.period;
  this.frames=new Map(data.frames.map(f=>{const w=words(f.map),map=new Uint32Array(w.length/2);for(let i=0;i<map.length;i++)map[i]=(w[i*2]|w[i*2+1]<<16)>>>0;return[f.index,map];}));
 }
 draw(gl,index,time,viewport){const map=this.frames.get(index);if(!map)throw Error('Missing animated sky camera '+index);const phase=Math.floor(time/2);
  if(phase!==this.time||index!==this.index){tileRender(this.tiles,map,time,this.period,this.pixels);const rgba=this.image.data;for(let i=0;i<76800;i++){const v=this.pixels[i],p=i*4;rgba[p]=(v&31)*255/31;rgba[p+1]=((v>>>5)&31)*255/31;rgba[p+2]=((v>>>10)&31)*255/31;rgba[p+3]=255;}if(this.texture)gl.updateTexture(this.texture,this.image);else{this.texture=gl.texture(this.image);this.gl=gl;}this.time=phase;this.index=index;}
  gl.draw(this.texture,...viewport,{filter:true});
 }
 release(){super.release();this.tiles=null;}
}
// Source primitive plans share repeated commands/literal words across cameras.
// The resident byte stream is decoded into one reusable plan buffer on camera
// or sway changes; drawing never fetches, inflates, or runs a board CPU.
function decodePlan(bytes,out,blocks=null,offsets=null){let previous=0,n=0;for(let i=0;i<bytes.length;){let v=0,shift=0,b;do{b=bytes[i++];v|=(b&127)<<shift;shift+=7;}while(b&128);previous+=((v>>>1)^-(v&1));if(!blocks)out[n++]=previous;else{let at=offsets[previous*2],end=at+offsets[previous*2+1],id=0;while(at<end){let value=0,bits=0,c;do{c=blocks[at++];value|=(c&127)<<bits;bits+=7;}while(c&128);id+=((value>>>1)^-(value&1));out[n++]=id;}}}return n;}
// The ship renderer draws a few rows below the 240-row screen and copies them back up into the bottom row, so a plan
// renders into a buffer with spare rows underneath (only the first 76800 pixels are shown).
const PLAN_PIXELS=76800+320*8;
function planRender(commands,literals,sky,animated,plan,count,time,out=new Uint16Array(PLAN_PIXELS)){
 out.fill(0);const phase=Math.floor(((Math.trunc(time)%196+196)%196)/4)*40*324;
 for(let p=0;p<count;p++){const at=plan[p]*5,kind=commands[at],dst=commands[at+1],src=commands[at+2],n=commands[at+3],extra=commands[at+4],scroll=kind===0&&extra!==2147483647?Math.trunc(time*16/(extra+110))%320:0;
  for(let x=0;x<n;x++){
   if(kind===0)out[dst+x]=sky[src+x+scroll];
   else if(kind===1)out[dst+x]=out[src+x];
   else if(kind===2)out[dst+x]=(((out[src+x]+0x421)&0x7bde)+(out[src+x+1]&0x7bde))>>>1;
   else if(kind===3)out[dst+x]=((out[src]>>>1)&0x3def)+((out[extra]>>>1)&0x3def);
   else if(kind===4)out[dst+x]=0;
   else if(kind===5)out[dst+x]=literals[src+x];
   else if(kind===6)out[dst+x]=animated[phase+src+x];
   else throw Error('Unknown native sky primitive '+kind);
  }
 }
 return out;
}
const byteWords=bytes;
class PlanSky extends Sky{
 constructor(data){super({version:2,sky:'',nodes:[],frames:[]});this.pixels=new Uint16Array(PLAN_PIXELS);this.blocks=data.blocks?byteWords(data.blocks):null;this.blockOffsets=data.blockOffsets?ints(data.blockOffsets):null;this.commands=ints(data.commands);this.literals=words(data.literals);this.sky=words(data.sky);this.animated=words(data.animated);this.frames=new Map(data.frames.map(f=>[f.index,byteWords(f.plan)]));this.plan=new Int32Array(data.maxCommands);this.planKey=-1;this.cameraStep=1;this.swayVariants=9;}
 draw(gl,index,time,viewport,sway=0){const key=index*9+Math.max(0,Math.min(8,sway+4)),bytes=this.frames.get(key);if(!bytes)throw Error('Missing ship sky plan '+key);if(key!==this.planKey){this.planCount=decodePlan(bytes,this.plan,this.blocks,this.blockOffsets);this.planKey=key;}
  if(time!==this.time||index!==this.index||sway!==this.sway){planRender(this.commands,this.literals,this.sky,this.animated,this.plan,this.planCount,time,this.pixels);const rgba=this.image.data;for(let i=0;i<76800;i++){const v=this.pixels[i],p=i*4;rgba[p]=(v&31)*255/31;rgba[p+1]=((v>>>5)&31)*255/31;rgba[p+2]=((v>>>10)&31)*255/31;rgba[p+3]=255;}if(this.texture)gl.updateTexture(this.texture,this.image);else{this.texture=gl.texture(this.image);this.gl=gl;}this.time=time;this.index=index;this.sway=sway;}
  gl.draw(this.texture,...viewport,{filter:true});
 }
 release(){super.release();this.commands=this.literals=this.plan=this.blocks=this.blockOffsets=null;}
}
async function load(url){
 const response=await fetch(url,{cache:'no-store'});   // no-store: these files are tens of MB, and the browser's disk cache returns them far slower than the game's own server
 if(!response.ok)throw Error('Cannot preload native sky '+url+': '+response.status);
 const stream=response.body.pipeThrough(new DecompressionStream('gzip'));
 const data=await new Response(stream).json();return data.version===6?new PlanSky(data):data.version===4?new AnimatedSky(data):new Sky(data);
}
globalThis.KINativeSky=Object.freeze({expressionRender,tileRender,decodePlan,planRender,load});
})();










