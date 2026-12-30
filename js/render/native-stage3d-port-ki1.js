/* Structured KI1 stage renderer. Decode copies assets once; step owns all runtime
 * camera, animation, panorama and framebuffer state. No CPU/generated-code input.
 * Stage-only 320x240 output follows the oracle's framebuffer target selection.
 */
(function(){
'use strict';
const F=Math.fround;
// Output width (Ultimate widescreen, native-stage3d.js): W columns, the arcade's 320 centred EX in. 320 = the original.
let W=320,EX=0;
function round(x){const n=Math.floor(x),f=x-n;return (f===.5?(n&1?n+1:n):Math.round(x))|0;}
// Sprite commands target the arcade's active opaque buffer, which can differ
// from the stage framebuffer. Preserve that routing rather than compositing
// commands from a different buffer into this stage-only result.
function decodeSprites(r,nodes){
 const list=r.u32(0x8808dffc),backgrounds=Array.from({length:r.i32(list)},(_,i)=>{const a=r.u32(list+4+i*4);return Array.from({length:15},(_,j)=>r.i32(a+j*4));}),chunks=new Map(),palettes=new Map();
 function chunk(id,sentinel=false){if(chunks.has(id))return;const base=r.u32(r.u32(0x880359e0)+id*4),frames=[];for(let i=0,count=r.u16(base+2)-Number(sentinel);i<count;i++){const a=base+r.u32(base+8+i*4),w=r.u16(a+4),h=r.u16(a+6),segments=[],shadowLimit=sentinel?base+r.u32(base+8+(i+1)*4)-5:Infinity;let shadowHeight=0;if(w>1024||h>1024)throw new Error('Invalid KI1 sprite size');let row=a+8;for(let y=0;y<h;y++){if(row+1<shadowLimit)shadowHeight=y+1;const end=row+r.u8(row),runs=[];if(end<=row)throw new Error('Invalid KI1 sprite row');for(let q=row+1;q<end;){const flags=r.u8(q),skip=r.u8(q+1),n=r.u8(q+2);q+=3;runs.push({flags,skip,colours:Array.from({length:n},(_,j)=>r.u8(q+j)>>1)});q+=n;}segments.push(runs);row=end;}const additiveSegments=[];row=a+8;for(let y=0;y<h;y++){const end=row+r.u8(row),runs=[];let q=row+1;while(q<end){const skip=r.u8(q++),colours=[];while(q<end){const code=r.u8(q++);if(!code)break;for(let k=0;k<(code&7)+1;k++)colours.push(code>>3);}runs.push({skip,colours});}additiveSegments.push(runs);row=end;}frames.push({x:r.i16(a),y:r.i16(a+2),width:w,height:h,segments,additiveSegments,shadowHeight});}chunks.set(id,frames);}
 function palette(id){if(!palettes.has(id)){const a=r.u32(r.u32(0x880359dc)+id*4);palettes.set(id,Uint16Array.from({length:128},(_,i)=>a>=0x88000000&&a+256<=0x88800000?r.u16(a+i*2):0));}}
 for(const n of nodes)if(n.kind===1&&n.leafKind===1){chunk(n.record[2]);palette(n.record[4]);}
 for(const b of backgrounds)if(b[10]!==3){chunk(b[12]);if(b[10]===1)chunk(b[13]);palette(b[3]);}
 const particleMode=r.i32(0x8808dff0),particleList=r.u32(0x88019cbc);if(particleMode){chunk(1,true);palette(1);}const particles={mode:particleMode,records:Array.from({length:particleMode?r.i32(particleList):0},(_,i)=>Array.from({length:particleMode===1?12:18},(_,j)=>r.i32(r.u32(particleList+4+i*4)+j*4))),initialProjection:Array.from({length:particleMode?r.i32(particleList)*2:0},(_,i)=>{const a=r.u32(r.u32(particleList+4+(i>>1)*4)+12)+(i&1)*12;return{x:r.i32(a),y:r.i32(a+4),rawDepth:r.i32(a+8)};}),tick:r.i32(0x88019cc0),target:r.i32(0x88019cc4),targets:Array.from({length:9},(_,i)=>[r.i32(0x88019d08+i*8),r.i32(0x88019d0c+i*8)]),rotation:Array.from({length:64},(_,i)=>r.u8(0x8800c528+i)),directions:Array.from({length:41},(_,i)=>r.i8(0x88019cd4+i)),edge:r.f32(0x8808dfe8)};const cloudBase=r.u32(0x880359e8),clouds=Array.from({length:backgrounds.some(b=>b[10]===3)?4:0},(_,i)=>{const a=r.u32(cloudBase+i*4);return Uint16Array.from({length:320*51},(_,j)=>r.u16(a+8+j*2));});
 const additivePalettes=new Map();for(const b of backgrounds)if(b[10]===1||b[10]===2){const id=b[14]&255,a=r.u32(0x88034714+id*4);additivePalettes.set(id,Uint16Array.from({length:32},(_,i)=>r.u16(a+i*2)));}return {backgrounds,chunks,palettes,additivePalettes,particles,clouds,onStage:(0x80030000+(r.u8(0x88086200)&1)*0x28000)===(r.u32(0x88040dc8)>>>0)};
}
function drawSprite(frame,palette,x,y,scale,pixels){const shared=globalThis.KINativeStage3DPort||(typeof require==='function'?require('./native-stage3d-port.js'):null);if(!shared)throw new Error('Load native-stage3d-port.js before the KI1 module');shared.drawSprite(frame,palette,x,y,scale,false,pixels,false,{width:W,height:240});}
// KI1 $880165DC selects packed additive RLE ($60), not indexed alpha RLE.
// $88011890: low three bits encode length-1, upper five select the ramp.
function drawAdditiveBackground(frame,palette,cx,cy,pixels,scale=65536){if(!frame||scale<=0)return;const s=scale>>4;if(!s)return;const fx=cx*4096+2048-frame.x*s,fy=cy*4096+2048+frame.y*s,left=fx>>12,bottom=fy>>12,fracX=fx&4095,fracY=fy&4095,dh=frame.height*s>>12;for(let row=0;row<dh;row++){const y=bottom-row;if(y<0||y>=240)continue;const sy=Math.min(frame.height-1,Math.ceil((fracY+1+row*4096)/s)-1);let x=left,frac=fracX;for(const run of frame.additiveSegments[sy]){frac+=run.skip*s;x+=frac>>12;frac&=4095;for(const index of run.colours){frac+=s;while(frac>=4096){if(x>=0&&x<W){const p=y*W+x,a=pixels[p],b=palette[index],sum=a+b,carry=(a^b^sum)&0x8420;pixels[p]=sum|(carry-(carry>>>5));}x++;frac-=4096;}}}}}
function drawBackgrounds(scene,pixels,sky,records=scene.sprites.backgrounds,latch=scene.effects.latch){
 let trigger=false;const next=records.map(b=>[...b]),offset=(sky.shake>>1)-Math.trunc(sky.pitch/286);
 for(const b of next){if(b[9]){b[0]+=b[11];if(b[0]>959)b[0]-=960;b[9]--;latch=0;continue;}
  const drawFrame=b[7];b[6]++;if(b[6]>=b[5]){b[6]=0;b[7]++;if(b[7]>=b[4]){b[7]=0;b[9]=b[8];}}
  const angle=sky.yaw+(b[2]<401?sky.tangent:0),pan=((Math.trunc(angle/b[2])%960)+960)%960;let x=b[0]-pan;if(x< -320)x+=960;const y=b[1]+offset;if(b[10]===2&&x>=-30&&x<=350&&!latch){latch=10;trigger=!scene.effects.disableLightning;}
  if(b[10]===3){b[0]+=b[11];if(b[0]>959)b[0]-=960;if(b[0]<0)b[0]+=960;let left=x+EX-(b[12]>>1);if(y+b[13]<=0||left>=W||left+b[12]<=0||y>239-b[13])continue;const cloud=scene.sprites.clouds[x&3],aligned=left&~3;for(let sy=Math.max(0,-y);sy<b[13];sy++)for(let sx=Math.max(0,-aligned);sx<Math.min(b[12],W-aligned);sx+=4){addBlock(pixels,(y+sy)*W+aligned+sx,cloud,sy*b[12]+sx);}}
  else if(scene.sprites.onStage){const draw=id=>drawSprite(scene.sprites.chunks.get(id)?.[drawFrame],scene.sprites.palettes.get(b[3]),x+EX,y,65536,pixels);if(b[10]===2){if(!scene.effects.disableLightning&&!scene.effects.inhibit)drawAdditiveBackground(scene.sprites.chunks.get(b[12])?.[drawFrame],scene.sprites.additivePalettes.get(b[14]&255),x+EX,y,pixels);}else{draw(b[12]);if(b[10]===1)drawAdditiveBackground(scene.sprites.chunks.get(b[13])?.[drawFrame],scene.sprites.additivePalettes.get(b[14]&255),x+EX,y,pixels);}}
 }return {records:next,trigger,latch};
}
function memory(input){const b=input.ram2||input,d=new DataView(b.buffer,b.byteOffset,b.byteLength),o=a=>(a>>>0)-0x88000000;return {i32:a=>d.getInt32(o(a),true),u32:a=>d.getUint32(o(a),true),f32:a=>d.getFloat32(o(a),true),u8:a=>d.getUint8(o(a)),i8:a=>d.getInt8(o(a)),i16:a=>d.getInt16(o(a),true),u16:a=>d.getUint16(o(a),true)};}
function trig(c,angle,sine){let x=Math.abs(angle),negative=sine&&angle<0;while(x>c[0])x=F(x-c[0]);if(x>c[1]){x=F(c[0]-x);if(sine)negative=!negative;}if(x>c[2]){x=F(c[1]-x);if(!sine)negative=!negative;}const x2=F(x*x),x4=F(x2*x2);const v=sine?F(F(F(F(1-F(x2*c[4]))+F(x4*c[6]))-F(F(x4*x2)*c[8]))*x):F(F(F(F(1-F(x2*c[3]))+F(x4*c[5]))-F(F(x4*x2)*c[7]))+F(F(x4*x4)*c[9]));return negative?-v:v;}
function camera(scene,rig){const c=scene.projection,u=c.unit,yaw=F(F(rig[4])*u),pitch=F(F(rig[5])*u),co=trig(c.trig,yaw,false),si=trig(c.trig,yaw,true),cp=trig(c.trig,pitch,false),sp=trig(c.trig,pitch,true),distance=F(F(rig[3])*u);return {position:[F(F(F(rig[0])*u)-F(F(distance*si)*cp)),F(F(F(rig[1])*u)+F(distance*sp)),F(F(F(rig[2])*u)-F(F(distance*co)*cp))],yawCos:co,yawSin:si,pitchCos:cp,pitchSin:sp,focal:F(F(rig[7])*u),zoom:F(F(rig[8])*u),centerX:F(F(rig[10])+c.centerX),centerY:F(F(rig[11])+c.centerY)};}
function project(scene,cam,points,previous=[]){const co=cam.yawCos,si=cam.yawSin,cp=cam.pitchCos,sp=cam.pitchSin,c=scene.projection;return points.map((p,i)=>{const dx=F(p[0]-cam.position[0]),dy=F(p[1]-cam.position[1]),dz=F(p[2]-cam.position[2]),forward=F(F(dx*si)+F(dz*co)),depth=F(F(forward*cp)-F(dy*sp));let x=previous[i]?.x||0,y=previous[i]?.y||0,rawDepth=0;if(depth>=c.near){const inverse=F(F(cam.focal/depth)*65536),px=F(F(F(F(F(dx*co)-F(dz*si))*inverse)*cam.zoom)+cam.centerX),py=F(cam.centerY-F(F(F(F(forward*sp)+F(dy*cp))*inverse)*cam.zoom));if(Math.abs(px)<c.limit&&Math.abs(py)<c.limit&&inverse>=0&&inverse<c.limit){x=round(px);y=round(py);rawDepth=round(inverse);}}return {x,y,rawDepth,depth:rawDepth>>9};});}
function decode(input){const r=memory(input),vp=r.u32(0x8808de6c),pp=r.u32(0x8808de70),count=r.i32(0x8808de54),projection={trig:Array.from({length:10},(_,i)=>r.f32(0x88035de0+i*4)),unit:r.f32(0x88035e08),centerX:r.f32(0x88035e0c),centerY:r.f32(0x88035e10),limit:r.f32(0x88035e24),near:r.f32(0x88035e28),worldUnit:r.f32(0x880354f8),floorY:r.f32(0x8808dfdc)};
 const vertices=Array.from({length:count},(_,i)=>[0,4,8].map(o=>r.f32(vp+i*12+o))),initialVertices=Array.from({length:count},(_,i)=>({x:r.i32(pp+i*12),y:r.i32(pp+i*12+4),rawDepth:r.i32(pp+i*12+8)}));
 const faces=[],groups=[],nodes=new Map(),edges=[],edgeMap=new Map();
 const edge=a=>{if(!edgeMap.has(a)){edgeMap.set(a,edges.length);edges.push({references:r.i32(a+8)});}return edgeMap.get(a);};
 const face=a=>{const kind=r.i32(a),off=kind===0?16:12,flags=r.u32(a+(kind===0?12:8));const f={sourceOffset:a-0x88000000,kind,material:r.i32(a+4),skip:kind===0?r.i32(a+8):0,vertices:Array.from({length:4},(_,i)=>(r.u32(a+off+i*4)-pp)/12),edges:Array.from({length:4},(_,i)=>flags&(1<<(i*4))?edge(r.u32(a+off+16+i*4)):null)};if(kind===0&&f.material===0x18c6)f.material=r.u16(0x8860f040);if(kind===1){f.uv=Array.from({length:4},(_,i)=>[r.i32(a+44+i*8),r.i32(a+48+i*8)]);f.light=r.i32(a+76);}if(kind===2)f.shades=Array.from({length:4},(_,i)=>r.i32(a+44+i*4));faces.push(f);return faces.length-1;};
 const group=a=>{const n=r.i32(a+16),g={plane:[0,4,8,12].map(o=>r.f32(a+o)),twoSided:n<0,faces:Array.from({length:Math.abs(n)},(_,i)=>face(r.u32(a+20+i*4)))};groups.push(g);return groups.length-1;};
 const node=a=>{if(nodes.has(a))return nodes.get(a);const kind=r.i32(a),n={kind,id:nodes.size};nodes.set(a,n);if(kind===0){n.plane=[4,8,12].map(o=>r.f32(a+o));n.children=[node(r.u32(a+16)),node(r.u32(a+20))];}else if(kind===2)n.children=Array.from({length:r.i32(a+4)},(_,i)=>node(r.u32(a+8+i*4)));else {n.leafKind=r.i32(a+4);n.depthVertex=(r.u32(a+8)-pp)/12;if(n.leafKind===0)n.groups=Array.from({length:r.i32(a+12)},(_,i)=>group(r.u32(a+16+i*4)));else n.record=Array.from({length:16},(_,i)=>r.i32(a+4+i*4));}return n;};
 const roots=Array.from({length:r.i32(0x8808df6c)},(_,i)=>node(r.u32(0x8808def8+i*4))),bounds=Array.from({length:roots.length+1},(_,i)=>r.f32(0x8808df70+i*4));
 const skyBase=r.u32(r.u32(0x880359ec)); const skyAddress=r.u32(0x8808de4c),sky=Array.from({length:Math.max(0,r.i32(skyAddress))},(_,i)=>{const a=r.u32(skyAddress+4+i*4);const fields=Array.from({length:r.i32(a)===0?6:3},(_,j)=>r.i32(a+j*4));return {offset:(fields[5]+8)/2,kind:fields[0],y:fields[1],height:fields[2],width:fields[3],divisor:fields[4],pixels:fields[0]===0?Uint16Array.from({length:(fields[3]+4)*fields[2]},(_,k)=>r.u16(skyBase+fields[5]+8+k*2)):null,colour:fields[2]};});
 const atlasLength=Math.max(...sky.filter(l=>!l.kind).map(l=>l.offset+(l.width+4)*l.height)),skyAtlas=Uint16Array.from({length:atlasLength},(_,i)=>r.u16(skyBase+i*2)),layersAddress=r.u32(0x8808dff8),layers=Array.from({length:r.i32(layersAddress)},(_,i)=>{const a=r.u32(layersAddress+4+i*4),record=Array.from({length:9},(_,j)=>r.i32(a+j*4));if(record[0]===1)record.frames=Array.from({length:record[5]},(_,j)=>{const ptr=r.u32(r.u32(0x880359e4)+j*4);return Uint16Array.from({length:record[3]*record[4]},(_,k)=>r.u16(ptr+8+k*2));});return record;}); const shakeTables=Array.from({length:9},(_,i)=>i?Array.from({length:256},(_,j)=>r.i8(r.u32(0x88034660+i*4)+j)):[]); const textureTable=r.u32(0x880359f0),textures=Array.from({length:8},(_,id)=>faces.some(f=>f.kind===1&&f.material===id)?Array.from({length:4},(_,level)=>{const a=r.u32(textureTable+level*32+id*4);return Uint16Array.from({length:4096},(_,i)=>r.u16(a+8+i*2));}):[]),ramps=Array.from({length:21},(_,id)=>{const ramp={},a=id>=20?r.u32(0x88035a20+(id-20)*4):0x8860f000+id*256;for(let i=-2048;i<2112;i++)ramp[i]=r.u16(a+i*2);return ramp;}); const follow={shakeTables,shakeWord:r.i32(0x880884e8),clock:r.u32(0x8808726c),coefficients:Array.from({length:8},(_,i)=>r.f32(0x88035720+i*4)),slopeTable:Array.from({length:90},(_,i)=>r.i32(0x880357b0+i*4)),verticalDistanceScale:r.f32(0x88035918),floorY:r.i32(0x8808dfe0),edge:r.f32(0x8808dfe4),fast:r.u8(0x8808622c)!==0,offsetYaw:r.i32(0x8808de20),offsetPitch:r.i32(0x8808de24)}; const initialFollow={yaw:r.i32(0x8808de28),pitch:r.i32(0x8808de2c),flip:r.i32(0x8808de30),target:r.i32(0x8808de34),velocity:r.i32(0x8808de38)}; const sprites=decodeSprites(r,[...nodes.values()]); const effects={phase:r.i32(0x8808dfd8),flash:r.i32(0x880359a0),inhibit:r.u8(0x8808623d)!==0,disableLightning:r.u8(0x88086228)!==0,latch:r.i32(0x8808e004),colours:Array.from({length:11},(_,i)=>r.u16(0x880359a4+i*2))}; const skyFrames=sky.length?null:Array.from({length:50},(_,frame)=>{let a=r.u32(r.u32(0x880359dc)+frame*4)+4,i=0;const pixels=new Uint16Array(38400);while(i<pixels.length){const count=r.u8(a)+1,colour=r.u8(a+1)*256+r.u8(a+2);pixels.fill(colour,i,Math.min(i+count,pixels.length));i+=count;a+=3;}return pixels;});return {skyFrames,initialSkyFrame:r.u16(0x880359b6),skyAtlas,layers,effects,sprites,textures,ramps,follow,initialFollow,projection,vertices,initialVertices,faces,groups,edges,roots,bounds,sky,initialRig:Array.from({length:13},(_,i)=>r.i32(0x880861c0+i*4)),initialFighters:[0,1].map(i=>({x:r.i32(0x8808bc68+i*256),y:r.i32(0x8808bc6c+i*256),depth:r.i32(0x8808bc70+i*256)}))};
}
function projectFighters(scene,rig,fighters,options={}){const c=scene.projection,world=fighters.map(f=>[F(F(f.x|0)*c.worldUnit),F(F(F(f.y|0)*c.worldUnit)+c.floorY),F(F(f.z|0)*c.worldUnit)]);if(options.mirror)for(const p of world){p[0]=-p[0];p[2]=-p[2];}const cam=camera(scene,rig);return {camera:cam,world,fighters:project(scene,cam,world)};}
// Scan conversion uses inclusive rows and a half-pixel x bias. The lower
// segment begins after the inclusive middle row, matching the shared seam.
function triangleSpans(points,emit){
 let [a,b,c]=points.map(p=>({x:p.x|0,y:p.y|0}));if(b.y<=a.y)[a,b]=[b,a];if(c.y<=b.y)[b,c]=[c,b];if(b.y<=a.y)[a,b]=[b,a];
 const slope=(p,q)=>Math.trunc(((q.x-p.x)<<16)/(q.y-p.y))|0,scan=(y0,y1,l,r,dl,dr)=>{for(let y=y0;y<=Math.min(239,y1);y++,l=(l+dl)|0,r=(r+dr)|0)if(y>=0){const left=l>>16,right=r>>16;if(left<=W-1&&right>=0)emit(y,Math.max(0,left),Math.min(W-1,right),l,r);}};
 if(a.y===c.y){if(a.y>=0&&a.y<240)emit(a.y,Math.max(0,Math.min(a.x,b.x,c.x)),Math.min(W-1,Math.max(a.x,b.x,c.x)),0,0);return;}
 if(a.y===b.y){if(b.x<a.x)[a,b]=[b,a];scan(a.y,c.y,(a.x<<16)+32768,(b.x<<16)+32768,slope(a,c),slope(b,c));return;}
 if(b.y===c.y){if(c.x<b.x)[b,c]=[c,b];scan(a.y,c.y,(a.x<<16)+32768,(a.x<<16)+32768,slope(a,b),slope(a,c));return;}
 const long=slope(a,c),short=slope(a,b),longLeft=long<short,top=(a.x<<16)+32768;scan(a.y,b.y,top,top,longLeft?long:short,longLeft?short:long);
 const low=Math.trunc(((c.x-b.x)<<16)/(c.y-b.y))|0,shortStart=((b.x<<16)+32768+low)|0,longStart=(top+Math.imul(long,b.y-a.y+1))|0;
 scan(b.y+1,c.y,longLeft?longStart:shortStart,longLeft?shortStart:longStart,longLeft?long:low,longLeft?low:long);
}
function rasterFlat(points,colour,pixels){triangleSpans(points,(y,l,r)=>{if(l<=r)pixels.fill(colour&65535,y*W+l,y*W+r+1);});}
function attributeRows(points,values,emit){
 let order=[0,1,2];if(points[order[1]].y<=points[order[0]].y)[order[0],order[1]]=[order[1],order[0]];if(points[order[2]].y<=points[order[1]].y)[order[1],order[2]]=[order[2],order[1]];if(points[order[1]].y<=points[order[0]].y)[order[0],order[1]]=[order[1],order[0]];
 if(points[order[0]].y===points[order[1]].y&&points[order[1]].x<points[order[0]].x)[order[0],order[1]]=[order[1],order[0]];
 if(points[order[1]].y===points[order[2]].y&&points[order[1]].x<points[order[2]].x)[order[1],order[2]]=[order[2],order[1]];
 const [a,b,c]=order.map(i=>points[i]),[va,vb,vc]=order.map(i=>values[i]);if(a.y===c.y)return;
 const div=(v,d)=>d?Math.trunc(v/d)|0:0,longSlope=div((c.x-a.x)<<16,c.y-a.y),shortSlope=a.y===b.y?0:div((b.x-a.x)<<16,b.y-a.y),longLeft=a.y===b.y||longSlope<shortSlope;
 const vertical=va.map((v,j)=>div((vc[j]-v)<<20,c.y-a.y));let width,cross;
 if(a.y===b.y){width=b.x-a.x;cross=va.map((v,j)=>div((vb[j]-v)<<20,width));}
 else if(b.y===c.y){width=b.x-c.x;cross=vc.map((v,j)=>div((vb[j]-v)<<20,width));}
 else {width=Math.abs((Math.imul(longSlope,b.y-a.y)>>16)-(Math.imul(shortSlope,b.y-a.y)>>16));cross=va.map((v,j)=>div(((vb[j]<<20)-((v<<20)+Math.imul(vertical[j],b.y-a.y)))|0,width));}
 triangleSpans(points,(y,l,r,lf,rf)=>{const anchor=longLeft?lf:rf,anchorX=anchor>>16,attrs=va.map((v,j)=>((v<<20)+Math.imul(vertical[j],y-a.y))|0);emit(y,l,r,attrs,cross,longLeft,anchorX,anchor);});
}
function rasterGouraud(points,shades,ramp,pixels,offset=0){attributeRows(points,shades.map(v=>[v]),(y,l,r,attrs,cross,left,anchor)=>{let x=left?l:r,v=(attrs[0]+Math.imul(Math.abs(x-anchor),cross[0]))|0;for(;left?x<=r:x>=l;x+=left?1:-1,v=(v+cross[0])|0)pixels[y*W+x]=ramp[(v>>20)+offset]||0;});}
function rasterTexture(points,uv,texture,pixels,stride=64){attributeRows(points,uv,(y,l,r,attrs,cross,left,anchor,fixed)=>{let x=left?l:r;const v=attrs.map((a,j)=>(a+Math.imul(Math.abs(x-anchor),cross[j])+(left?-1:1)*Math.floor((fixed&65535)*cross[j]/65536))|0);for(;left?x<=r:x>=l;x+=left?1:-1){pixels[y*W+x]=texture[((v[1]>>20)&63)*stride+((v[0]>>20)&63)]||0;v[0]=(v[0]+cross[0])|0;v[1]=(v[1]+cross[1])|0;}});}
function blendQuarter(a,b,q){if(q===0)return a;if(q===1)return (a-((a>>2)&0x1ce7))+((b>>2)&0x1ce7);if(q===2)return ((a>>1)&0x3def)+((b>>1)&0x3def);return (b-((b>>2)&0x1ce7))+((a>>2)&0x1ce7);}
function addTint(pixels,colour){const tint=BigInt(colour)*0x1000100010001n,mask=0x8420842084208420n;for(let i=0;i<pixels.length;i+=4){let word=0n;for(let j=0;j<4;j++)word|=BigInt(pixels[i+j])<<BigInt(j*16);const sum=BigInt.asUintN(64,word+tint),carry=(word^tint^sum)&mask,value=BigInt.asUintN(64,(sum-carry)|(carry-(carry>>5n)));for(let j=0;j<4;j++)pixels[i+j]=Number((value>>BigInt(j*16))&65535n);}}
function addBlock(pixels,dest,source,src){let word=0n,colour=0n;for(let j=0;j<4;j++){const shift=BigInt(j*16);word|=BigInt(pixels[dest+j])<<shift;colour|=BigInt(source[src+j])<<shift;}if(!colour)return;const sum=BigInt.asUintN(64,word+colour),carry=(word^colour^sum)&0x8420842084208420n,value=BigInt.asUintN(64,(sum-carry)|(carry-(carry>>5n)));for(let j=0;j<4;j++)pixels[dest+j]=Number((value>>BigInt(j*16))&65535n);}
function updateLayers(scene,pixels,atlas,previous=scene.layers){return previous.map((old,i)=>{const b=[...old],start=b[2]*964+b[1];if(b[0]===0){for(let y=0;y<39;y++)for(let x=0;x<58;x++){const p=y*6*W+EX+15+x*5;atlas[start+y*964+x]=((pixels[p+2]&0x7bde)>>1)+((pixels[p]&0x7bde)>>1);}}else if(b[0]===1){b[7]++;if(b[7]>=b[6]){b[7]=0;b[8]++;if(b[8]>=b[5])b[8]=0;}if(b[7]===0){const image=scene.layers[i].frames[b[8]];for(let y=0;y<b[4];y++)for(let x=0;x<b[3];x++)atlas[start+y*964+x]=image[y*b[3]+x];}}return b;});}
function smoothEdge(a,b,pixels){if(a.y===b.y)return;const forward=a.y<b.y;if(!forward)[a,b]=[b,a];if((a.x<1&&b.x<1)||(a.x>W-2&&b.x>W-2)||(a.y<1&&b.y<1)||(a.y>238&&b.y>238))return;const slope=Math.trunc(((b.x-a.x)<<16)/(b.y-a.y))|0,amount=Math.abs(slope);let fixed=(a.x<<16)+32768;
 if(amount<131072){for(let y=a.y;y<=Math.min(b.y,238);y++,fixed=(fixed+slope)|0){const x=fixed>>16;if(y>0&&x>0&&x<W-1){const i=y*W+x,q=(fixed>>>14)&3;if(forward)pixels[i]=q===0?pixels[i+1]:blendQuarter(pixels[i],pixels[i+1],4-q);else pixels[i]=blendQuarter(pixels[i],pixels[i-1],q);}}return;}
 const positive=slope>0,startSkip=forward?positive:!positive,stop=Math.min(b.y,238)-(startSkip?0:1),writeRow=(forward?(positive?-1:1):(positive?1:-1))*W,span=amount>>16,step=Math.trunc(65535/span);
 for(let y=a.y+(startSkip?1:0);y<=stop;y++){fixed=((a.x<<16)+32768+Math.imul(slope,y-a.y))|0;if(y<=0)continue;const x=fixed>>16,to=x+(forward?-span:span);if(x>=W-1||to<=0)continue;let left=Math.max(1,x),end=Math.min(W-2,to),dest=y*W+x+writeRow,q=0;const dir=forward?-1:1;for(let at=left;dir>0?at<=end:at>=end;at+=dir,dest+=dir,q+=step){if(dest>=0&&dest<pixels.length)pixels[dest]=blendQuarter(pixels[dest],pixels[y*W+at],(q>>>14)&3);}}
}
function orderFaces(scene,cam,vertices,actorDepth=0,previousOrder={}){const ordered=[],position=cam.position,nodeOrder={};ordered.nodeOrder=nodeOrder;
 const visit=n=>{if(n.kind===0){const side=F(F(F(n.plane[0])*position[0])+F(F(n.plane[1])*position[2]));const front=F(side+F(n.plane[2]))<0;for(const child of front?[n.children[1],n.children[0]]:n.children)visit(child);}else if(n.kind===2){const depth=child=>child.leafKind===2?actorDepth:vertices[child.depthVertex]?.rawDepth||0;const indices=[...(previousOrder[n.id]||n.children.map((_,i)=>i))].sort((a,b)=>depth(n.children[a])-depth(n.children[b]));nodeOrder[n.id]=indices;for(const i of indices)visit(n.children[i]);}else if(n.leafKind===0){for(const id of n.groups){const g=scene.groups[id],p=g.plane,d=F(F(F(F(p[0]*position[0])+F(p[1]*position[1]))+F(p[2]*position[2]))+p[3]),visible=d<0;for(const face of g.faces)ordered.push({face,visible:visible||g.twoSided,back:!visible&&g.twoSided});}}else ordered.push({node:n});};
 let split=0;while(split<scene.roots.length&&position[1]>=scene.bounds[split+1])split++;for(let i=0;i<split;i++)visit(scene.roots[i]);for(let i=scene.roots.length-1;i>=split;i--)visit(scene.roots[i]);return ordered;
}
function renderScene(scene,rig,vertices,options={}){if(EX){const shift=p=>p&&{...p,x:(p.x+EX*65536)|0};vertices=vertices.map(shift);if(options.particleProjection)options={...options,particleProjection:options.particleProjection.map(shift)};}const cam=camera(scene,rig);if(EX)cam.centerX=F(cam.centerX+EX*65536);const pixels=new Uint16Array(W*240);if(options.previousPixels)pixels.set(options.previousPixels);const skyAtlas=new Uint16Array(options.skyAtlas||scene.skyAtlas);const skyFrame=scene.skyFrames?((options.skyFrame??scene.initialSkyFrame)+1)%50:0;drawSky(scene,pixels,options.sky||{yaw:rig[4],pitch:rig[5]},skyAtlas,skyFrame);const backgrounds=drawBackgrounds(scene,pixels,options.sky||{yaw:rig[4],pitch:rig[5],tangent:0,shake:0},options.backgrounds,options.lightningLatch);let flash=options.flash??scene.effects.flash;if(backgrounds.trigger)flash=10;if(flash===10&&!scene.effects.inhibit){pixels.fill(65535);return {pixels,skyFrame,backgrounds:backgrounds.records,lightningLatch:backgrounds.latch,skyAtlas,layers:options.layers||scene.layers,flash:9,width:W,height:240,camera:cam,vertices};}let particlesDrawn=false,actorSurface,probe;const visits=scene.edges.map(()=>0),visibleEdges=scene.edges.map(()=>0),ordered=orderFaces(scene,cam,vertices,options.actorDepth,options.nodeOrder);
 for(const entry of ordered){if(entry.node){const n=entry.node;if(n.leafKind===1&&scene.sprites.onStage){const rec=n.record,p=vertices[n.depthVertex];if(p?.rawDepth)drawSprite(scene.sprites.chunks.get(rec[2])?.[rec[5]],scene.sprites.palettes.get(rec[4]),(p.x>>8)/256,(p.y>>8)/256,Number((BigInt(rec[3])*BigInt(p.rawDepth))>>25n )*16,pixels);}if(n.leafKind===2&&!particlesDrawn&&scene.sprites.onStage){drawStageParticles(scene,pixels,options.particles||[],options.particleProjection||[]);particlesDrawn=true;}if(options.captureForeground&&n.leafKind===2&&!actorSurface){actorSurface=pixels.slice();probe=new Uint16Array(pixels.length);for(let i=0;i<probe.length;i++)probe[i]=pixels[i]^0x7fff;}options.trace?.({entry,pixels});continue;}const face=scene.faces[entry.face],projected=face.vertices.map(i=>vertices[i]),points=projected.map(p=>({x:p.x>>16,y:p.y>>16})),paint=entry.visible&&!face.skip&&projected.every(p=>p.rawDepth!==0);
  // captureForeground: the stage painted after the fighters' place is in front of them. It is painted a second time over
  // inverted colours, so a wall the same colour as what is behind it still counts.
  const edgeState=e=>visits[e]===scene.edges[e].references&&visibleEdges[e];
  for(const target of probe?[pixels,probe]:[pixels]){
  if(paint){for(const ids of face.kind===0?[[0,1,2],[0,2,3]]:[[0,1,2],[0,3,2]]){const pts=ids.map(i=>points[i]);if(face.kind===0)rasterFlat(pts,face.material,target);else if(face.kind===1){const depth=projected.reduce((a,p)=>(a+p.rawDepth)|0,0)>>17,level=depth>=18?0:depth>=12?1:depth>=6?2:3;rasterTexture(pts,ids.map(i=>face.uv[i]),scene.textures[face.material][level],target,1<<(face.light-1));}else rasterGouraud(pts,ids.map(i=>face.shades[i]),scene.ramps[Math.abs(face.material)],target,face.material>=20?(options.phase??scene.effects.phase)>>1:0);}}
  for(let i=0;i<4;i++){const e=face.edges[i];if(e===null)continue;if(target===pixels){visits[e]++;if(paint&&!entry.back)visibleEdges[e]++;}if(edgeState(e)){const a=points[i],b=points[(i+1)%4];if(paint&&!entry.back)smoothEdge(b,a,target);else smoothEdge(a,b,target);}}
  }
  options.trace?.({entry,pixels});
 }let actorCoverage=null;if(actorSurface){actorCoverage=new Uint8Array(pixels.length);for(let i=0;i<pixels.length;i++)if(pixels[i]!==actorSurface[i]||probe[i]===pixels[i])actorCoverage[i]=255;}const layers=updateLayers(scene,pixels,skyAtlas,options.layers);if(flash&&!scene.effects.inhibit){const colour=scene.effects.colours[flash];addTint(pixels,colour);flash--;}return {pixels,actorCoverage,skyFrame,backgrounds:backgrounds.records,lightningLatch:backgrounds.latch,skyAtlas,layers,flash,width:W,height:240,camera:cam,vertices,ordered,nodeOrder:ordered.nodeOrder};
}
function drawSky(scene,pixels,{yaw,pitch,tangent=0,shake=0},atlas,skyFrame=scene.initialSkyFrame){if(W!==320)return drawSkyWide(scene,pixels,{yaw,pitch,tangent,shake},atlas,skyFrame);if(scene.skyFrames){const frame=scene.skyFrames[skyFrame];pixels.set(frame,38400);for(let y=0;y<120;y++)pixels.set(frame.subarray((119-y)*320,(120-y)*320),y*320);return;}const offset=(shake>>1)-Math.trunc(pitch/286);let first=true;for(const layer of scene.sky){const y=offset+layer.y;if(layer.kind){pixels.fill(layer.colour,Math.max(0,y)*320);continue;}if(first){first=false;if(y>0)pixels.fill(0,0,Math.min(y,239)*320);}let x=Math.trunc((yaw+(layer.divisor<=400?tangent:0))/layer.divisor);x=((x%layer.width)+layer.width)%layer.width;const wrapped=x>layer.width-316,tail=4*(Math.floor((layer.width-x)/4)+1),overshoot=tail-(layer.width-x);for(let dy=Math.max(0,y);dy<Math.min(240,y+layer.height);dy++)for(let dx=0;dx<320;dx++){const sx=wrapped&&dx>=tail?overshoot+dx-tail:x+dx;pixels[dy*320+dx]=atlas?atlas[layer.offset+(dy-y)*(layer.width+4)+sx]:layer.pixels[(dy-y)*(layer.width+4)+sx];}}}// Widescreen sky: the same layers, read from EX columns further left and on round the panorama's wrap; a sky video
// (320 wide) keeps its centre and extends each row's edge colour.
function drawSkyWide(scene,pixels,{yaw,pitch,tangent=0,shake=0},atlas,skyFrame){
 if(scene.skyFrames){const frame=scene.skyFrames[skyFrame];for(let y=0;y<240;y++){const src=y<120?(119-y)*320:(y-120)*320,row=y*W;pixels.set(frame.subarray(src,src+320),row+EX);pixels.fill(frame[src],row,row+EX);pixels.fill(frame[src+319],row+EX+320,row+W);}return;}
 const offset=(shake>>1)-Math.trunc(pitch/286);let first=true;
 for(const layer of scene.sky){const y=offset+layer.y;if(layer.kind){pixels.fill(layer.colour,Math.max(0,y)*W);continue;}if(first){first=false;if(y>0)pixels.fill(0,0,Math.min(y,239)*W);}
  let x=Math.trunc((yaw+(layer.divisor<=400?tangent:0))/layer.divisor);x=((x%layer.width)+layer.width)%layer.width;const lw=layer.width,stride=lw+4,src=atlas||layer.pixels,base=atlas?layer.offset:0;
  for(let dy=Math.max(0,y);dy<Math.min(240,y+layer.height);dy++){const row=base+(dy-y)*stride;for(let dx=0;dx<W;dx++){const sx=(((x+dx-EX)%lw)+lw)%lw;pixels[dy*W+dx]=src[row+sx];}}}
}
// $88017588 -> 8808E010, read by the hit code (native-hit-impulse.js) to pick which way a launcher turns the fighters'
// line: the octant angle (0, pi/4, pi/2 per quadrant, from 4|z|/|x|) of the fighters' midpoint around the stage origin,
// less the follow target word 8808DE34 (as the original does, though that word holds degrees), wrapped to half a turn;
// 1 when negative. A midpoint on either axis gives 0.
function turnDirection(x,z,target){if(!x||!z)return 0;const oct=(a,b)=>{const q=Math.trunc(((a<<2)>>>0)/(b>>>0));return q<2?0:q<8?0xc910:0x19220;};
 const angle=x>0?(z>0?oct(z,x):0x6487e-oct(-z,x)):(z>0?0x3243f-oct(z,-x):oct(-z,-x)+0x3243f);let d=(angle-target)|0;if(d< -0x3243e)d+=0x6487e;else if(d>=0x32440)d-=0x6487e;return d<0?1:0;}
function normalize(angle){if(angle<=0){do{angle+=0x6487e;}while(angle<0);}else while(angle>0x6487d)angle-=0x6487e;return angle;}
function createState(scene){return {particles:scene.sprites.particles.records.map(p=>[...p]),particleTick:scene.sprites.particles.tick,particleTarget:scene.sprites.particles.target,rig:[...scene.initialRig],follow:{...scene.initialFollow},shakeWord:scene.follow.shakeWord,vertices:scene.initialVertices.map(p=>({...p})),fighters:scene.initialFighters.map(p=>({...p}))};}
function advanceCamera(scene,state,fighters,options={}){
 state??=createState(scene);const result=projectFighters(scene,state.rig,fighters,options),rig=[...state.rig],follow={...state.follow},cfg=scene.follow,c=cfg.coefficients;
 const dx=F(F(fighters[0].x)-F(fighters[1].x)),dz=F(F(fighters[0].z)-F(fighters[1].z)),distanceFloat=F(Math.sqrt(F(F(dx*dx)+F(dz*dz)))),distance=distanceFloat<3000?0:round(distanceFloat),fixed=result.world.map(p=>p.map(v=>round(F(v*65536))));
 const turnX=(fixed[1][0]-fixed[0][0])|0,turnZ=(fixed[1][2]-fixed[0][2])|0;
 if(distance>=8193&&(turnX||turnZ)){
  const ax=Math.abs(turnX),az=Math.abs(turnZ);let target=90;if(ax){const slope=Math.trunc(az*65536/ax);target=cfg.slopeTable.findIndex(v=>slope<v);if(target<0)target=90;}
  if(turnX<0){if(turnZ<0)target=360-target;}else if(turnZ<0)target+=180;else target=180-target;
  target+=follow.flip;if(target>=360)target-=360;let delta=target-follow.target;if(delta< -179)delta+=360;else if(delta>180)delta-=360;
  if(Math.abs(delta)<=90){if(target<0)target+=360;if(target>359)target-=360;follow.target=target;}else follow.flip=follow.flip?0:180;   // <=: the arcade has <. A line exactly square to the view then swapped the flip every frame and never turned the camera, both fighters on one screen column
 }
 let shakeWord=state.shakeWord,shake=0;const shakeType=shakeWord&255,shakeIndex=(shakeWord>>>8)&255;if(shakeType){shake=cfg.shakeTables[shakeType][shakeIndex];shakeWord=((shakeWord&0x00ffffff)|(shake<<24))|0;if(shake===0&&cfg.shakeTables[shakeType][shakeIndex+1]===0)shakeWord=0;else if(((options.clock??cfg.clock)&3)===0)shakeWord=(shakeWord&~65535)|(((shakeIndex+1)&255)<<8)|shakeType;} const oldYaw=normalize(follow.yaw),center=fixed[0].map((v,i)=>(v+fixed[1][i])>>1),lift=Math.max(0,center[1]-cfg.floorY-62000);
 // 880168A0 ring-out branch (88086234 set; faller 88086235 -> 8803570A / 8803570B): the camera aims at the faller
 // (8808E01C/E024 = P1 E018/E020 or P2 E02C/E030), chases the faller's height word (DE78 / DE7C) with a gain
 // 8803571C that starts at 3C and grows 3 a frame to 500, and dollies to 88035710 (1E000, -200 a frame while > 14FFF)
 // at 1/32. Once either fighter is below 8808DFE0 (8803570C / D) the pitch aims at -100000, at most 2000 a frame.
 const ring=options.ringOut&&(options.ringOut.faller===0||options.ringOut.faller===1)?options.ringOut.faller:null;
 if(ring===null){follow.ringGain=0x3c;follow.ringDistance=0x1e000;}
 else{follow.ringGain=Math.min(500,(follow.ringGain??0x3c)+3);follow.ringDistance??=0x1e000;if(follow.ringDistance>0x14fff)follow.ringDistance-=200;}
 const below=ring!==null&&(fixed[0][1]<cfg.floorY||fixed[1][1]<cfg.floorY),aim=ring===null?center:fixed[ring];
 rig[0]=(rig[0]+((aim[0]-rig[0])>>3))|0;rig[2]=(rig[2]+((aim[2]-rig[2])>>3))|0;
 {const h=(ring===null?cfg.floorY+lift:fixed[ring][1])+0x5400-rig[1];rig[1]=(rig[1]+(ring===null?h>>3:Math.trunc(h*follow.ringGain/500))+(options.shake??shake)*256)|0;}
 const desired=Math.max(0xeb90,distance,Math.abs(round(F(F(result.world[0][1]-result.world[1][1])*cfg.verticalDistanceScale))));let dolly=ring===null?(round(F(F(desired)*result.camera.pitchCos))-rig[3])>>3:(follow.ringDistance-rig[3])>>5;dolly=Math.max(-Math.max(2000,rig[3]>>6),dolly);if(cfg.fast)dolly*=2;rig[3]=(rig[3]+dolly)|0;
 const cam=result.camera.position,px=F(Math.abs(cam[0])-cfg.edge),py=F(cam[1]-scene.projection.floorY),pz=F(Math.abs(cam[2])-cfg.edge),squared=F(F(F(px*px)+F(py*py))+F(pz*pz));
 const correction=round(F(F(F(F(1/F(squared+1))*c[1])+c[0])*c[5]));{let step=((rig[3]>>4)+(lift>>2)+(below?-100000:correction)-follow.pitch)>>4;if(below&&step< -1999)step=-2000;follow.pitch+=step;}follow.pitch=Math.min(0x1447b,follow.pitch);
 const cardinal=follow.target<46?0:follow.target<136?90:follow.target<226?180:follow.target<316?270:360,blend=F(1/F(F(F(Math.max(0,distance-0xe000))/c[5])+1));
 const target=normalize(round(F(F(F(F(F(1-blend)*F(F(cardinal)/c[3]))*c[4])+F(F(blend*F(F(follow.target)/c[3]))*c[4]))*c[5])));let delta=target-oldYaw;if(delta< -0x3243e)delta+=0x6487e;else if(delta>0x3243f)delta-=0x6487e;
 follow.velocity=(follow.velocity+(((delta>>5)-follow.velocity)>>4))|0;follow.yaw=(follow.yaw+Math.max(-0x1ae2,Math.min(0x1ae2,follow.velocity)))|0;
 rig[4]=normalize(follow.yaw+cfg.offsetYaw+(options.yawOffset|0));rig[5]=normalize(follow.pitch+cfg.offsetPitch);   // Ultimate: options.yawOffset turns the camera round the fighters (the L3 camera stick; native-test.js), 0x6487e a turn
 // Ultimate: options.freezeCamera holds the camera where it is (No Mercy / Ultimate finishers; native-stage3d.js)
 if(options.freezeCamera){rig.splice(0,rig.length,...state.rig);for(const k of Object.keys(follow))delete follow[k];Object.assign(follow,state.follow);}
 const vertices=project(scene,camera(scene,rig),scene.vertices,state.vertices);
 return {...result,vertices,shake,state:{rig,follow,shakeWord,vertices,fighters:result.fighters,turnDirection:turnDirection(center[0],center[2],follow.target)},fighterDistance:distance};
}
// KI1 $880194E0 / $8801993C: stage bats (mode 1) and birds (mode 2).
function rotateParticle(cfg,radius,angle){let a=cfg.rotation[angle&63],b=cfg.rotation[(angle&63)^63];if(angle>=192)[a,b]=[b,-a];else if(angle>=128)[a,b]=[-a,-b];else if(angle>=64)[a,b]=[-b,a];return[(radius*a)>>8,(-radius*b)>>8];}
function advanceParticles(scene,state,rig,world){const cfg=scene.sprites.particles,records=(state?.particles||cfg.records).map(p=>[...p]);let tick=state?.particleTick??cfg.tick,target=state?.particleTarget??cfg.target;
 if(cfg.mode===1){let [tx,tz]=cfg.targets[target];for(const p of records){p[0]+=Math.max(-1000,Math.min(1000,(tx-p[0])>>5));p[2]+=Math.max(-1000,Math.min(1000,(tz-p[2])>>5));p[5]=(p[5]+p[7])&255;p[8]=(p[8]+p[10])&255;p[4]=(p[4]+1)%40;tx=p[4];/* $880195B0 reuses a1: next bat targets this frame index. */}if(++tick>239){tick=0;target=(target+1)%9;}}
 else if(cfg.mode===2){for(const p of records){p[8]=(p[8]+p[10])&255;const flying=p[14];if(!flying)p[5]=(p[5]+p[7])&255;else{p[0]+=p[12];p[2]+=p[13];}let a=Math.trunc(p[5]*40/255)-Math.trunc((Math.trunc(rig[4]/1144)-90)*40/360);if(a<0)a+=40;if(a>40)a-=40;const frame=cfg.directions[a];if(!flying)p[4]=frame*2;else if(!frame){p[16]=(p[16]+1)%20;p[4]=(p[16]+41)*2;}else{p[16]=0;p[4]=frame*2;}p[15]--;if(!flying){let fly=false;if(p[15]<-25||p[15]<51&&(p[15]<25||frame)){const low=p[0]<0?(p[2]<0?128:192):(p[2]<0?64:0),high=p[0]<0?(p[2]<0?192:255):(p[2]<0?128:64);fly=p[5]>=low&&p[5]<=high;}else if(p[15]<51)fly=true;if(fly){const a=rotateParticle(cfg,p[6],p[5]),b=rotateParticle(cfg,p[6],(p[5]+p[7])&255);p[12]=(b[0]-a[0])*256;p[13]=(b[1]-a[1])*256;p[14]=1;p[15]=60;}}else if(p[15]<1){p[14]=0;p[15]=p[17];}}}
 const center=[0,2].map(j=>(round(F(world[0][j]*65536))+round(F(world[1][j]*65536)))>>1),points=[];for(const p of records){const [dx,dz]=rotateParticle(cfg,p[6],p[5]),[dy]=rotateParticle(cfg,p[9],p[8]),x=F(F(p[0])+F(dx*256)),z=F(F(p[2])+F(dz*256)),ix=(round(x)-center[0])>>13,iz=(round(z)-center[1])>>13,d=cfg.mode===2?100:Math.min(500,ix*ix+iz*iz),lift=F(F(F(F(500-d)/500)*65535)+F(p[1])),y=F(F(lift+F(dy*256))/65536),px=F(x/65536),pz=F(z/65536);points.push([px,y,pz],[px,Math.abs(px)>=cfg.edge||Math.abs(pz)>=cfg.edge?1:scene.projection.floorY,pz]);}
 return {particles:records,particleTick:tick,particleTarget:target,particleProjection:project(scene,camera(scene,rig),points,state?.particleProjection||cfg.initialProjection)};
}
// $880114E8: the floor silhouette samples rows at half the vertical scale.
// Packed unaligned stores from $8801159C..$880117B8. Keep partial-word
// merges: reducing each pixel independently loses the original boundary bits.
function halfShadowSpan(pixels,start,count){const mask=0x7bde7bde7bde7bden,full=0xffffffffffffffffn,read=a=>{let v=0n;for(let j=0;j<4;j++)v|=BigInt(pixels[(a>>1)+j]||0)<<BigInt(j*16);return v;},write=(a,v)=>{for(let j=0;j<4;j++){const i=(a>>1)+j;if(i>=0&&i<pixels.length)pixels[i]=Number(v>>BigInt(j*16)&65535n);}},ldl=(v,a)=>{const shift=BigInt((7-(a&7))*8);return BigInt.asUintN(64,(read(a&~7)<<shift)|(v&((1n<<shift)-1n)));},ldr=(v,a)=>{const shift=BigInt((a&7)*8);return (read(a&~7)>>shift)|(v&(full^(full>>shift)));},sdl=(v,a)=>{const shift=BigInt((7-(a&7))*8),keep=full^(full>>shift);write(a&~7,(v>>shift)|(read(a&~7)&keep));},sdr=(v,a)=>{const shift=BigInt((a&7)*8);write(a&~7,BigInt.asUintN(64,(v<<shift)|(read(a&~7)&((1n<<shift)-1n))));};
 const a=start*2,end=a+count*2;let v=BigInt.asUintN(64,BigInt((pixels[start-1]||0)<<16>>16));v=ldr(v,a)&mask;
 if(count<=8){const cross=(end^a)&56;v>>=1n;if(!cross){for(let j=0;j<count;j++)pixels[start+j]=Number(v>>BigInt(j*16)&65535n);}else{sdr(v,a);if(!(cross&8)){const aligned=a&~7,mid=(read(aligned+8)&mask)>>1n;v=ldl(v,end-1);write(aligned+8,mid);v=(v&mask)>>1n;sdl(v,end-1);}else if(end&6){v=ldl(v,end-1);v=(v&mask)>>1n;sdl(v,end-1);}}}
 else{v>>=1n;sdr(v,a);const last=(end-10)&~7;let at=a&~7;do{at+=8;v=read(at)&mask;write(at,v>>1n);}while(at!==last);v=ldl(v,end-1);v=(v&mask)>>1n;sdl(v,end-1);}
}
function drawParticleShadow(frame,cx,cy,scale,pixels){if(!frame||scale<=0)return;const s=scale>>4,half=s>>1;if(!half||((frame.height*s)>>12)===0)return;const fx=cx*4096+2048-frame.x*s,fy=cy*4096+2048+((frame.y*s)>>12)*s,left=fx>>12,top=fy>>12,fracX=fx&4095,fracY=fy&4095,dh=Math.ceil(frame.height*half/4096),clipped=left<0||left+((frame.width*s)>>12)>W;if(left>=W||left+((frame.width*s)>>12)<=0)return;for(let row=0;row<dh;row++){const y=top-row;if(y<0||y>=240)continue;const sy=Math.ceil((fracY+1+row*4096)/half)-1;if(sy>=frame.shadowHeight)break;let x=left,frac=fracX;const edge=(at,guard=false,unchecked=false)=>{const i=y*W+at;if(i>=0&&i<pixels.length&&(unchecked||(at>=0||guard&&at===-1)&&at<=W)){const v=pixels[i];pixels[i]=v-((v&0x739c)>>>2);}};for(const run of frame.segments[sy]){frac+=run.skip*s;x+=frac>>12;frac&=4095;frac+=run.colours.length*s;const n=frac>>12;frac&=4095;if(!run.colours.length)continue;if(!n){edge(x,false,true);continue;}if(clipped&&x>=W)break;if(clipped&&x<0&&x+n<=0){x+=n;continue;}if(n){if(x+n>0)edge((clipped?Math.max(0,x):x)-1,true,!clipped);const begin=clipped?Math.max(0,x):x,end=clipped?Math.min(W,x+n):x+n;halfShadowSpan(pixels,y*W+begin,end-begin);}edge(clipped?Math.min(W,x+n):x+n,false,!clipped);x=clipped?Math.min(W,x+n):x+n;}}}
function drawStageParticles(scene,pixels,particles,projected){for(let i=0;i<particles.length;i++){const p=particles[i],v=projected[i*2];if(v?.rawDepth)drawSprite(scene.sprites.chunks.get(1)?.[p[4]>>1],scene.sprites.palettes.get(1),(v.x>>8)/256,(v.y>>8)/256,((v.rawDepth>>8)>>p[11])*16,pixels);const shadow=projected[i*2+1];if(shadow?.rawDepth)drawParticleShadow(scene.sprites.chunks.get(1)?.[p[4]>>1],(shadow.x>>8)/256,(shadow.y>>8)/256,((shadow.rawDepth>>8)>>p[11])*16,pixels);}}
function step(scene,state,fighters,options={}){
 const width=options.width??320;if(!Number.isInteger(width)||width<320||width>1920||(width&1))throw new RangeError('Expected an even width from 320 through 1920');
 if(state?.pixels&&state.pixels.length!==width*240)state={...state,pixels:undefined};
 W=width;EX=(width-320)>>1;try{return stepAt(scene,state,fighters,options);}finally{W=320;EX=0;}
}
function stepAt(scene,state,fighters,options){
 const advanced=advanceCamera(scene,state,fighters,options),cam=advanced.camera,co=cam.yawCos,si=cam.yawSin,[x,,z]=cam.position;
 const norm=F(F(si*si)+F(co*co)),dot=F(F(x*si)+F(z*co)),square=F(dot*dot),radial=F(F(F(x*x)+F(z*z))-F(square/norm));let tangent=radial<0?0:F(Math.sqrt(radial));if(F(F(x*co)-F(z*si))<0)tangent=-tangent;tangent=round(F(tangent*65536))>>3;
 const particleState=advanceParticles(scene,state,advanced.state.rig,advanced.world);const phase=((state?.phase??scene.effects.phase)+(scene.follow.fast?4:2))&127;const sky={yaw:advanced.state.follow.yaw+scene.follow.offsetYaw+(options.yawOffset|0),   /* the sky and backdrop sprites turn with the L3 camera too (rig[4]) */pitch:advanced.state.follow.pitch+scene.follow.offsetPitch,tangent,shake:advanced.shake},frame=renderScene(scene,advanced.state.rig,advanced.vertices,{...options,...particleState,sky,phase,skyFrame:state?.skyFrame,skyAtlas:state?.skyAtlas,layers:state?.layers,previousPixels:state?.pixels,backgrounds:state?.backgrounds,nodeOrder:state?.nodeOrder,flash:state?.flash,lightningLatch:state?.lightningLatch,actorDepth:options.captureForeground&&options.ringOut?.ownDepth?advanced.fighters[options.ringOut.faller].rawDepth:(advanced.fighters[0].rawDepth+advanced.fighters[1].rawDepth)>>1});
 return {...frame,sky,fighters:advanced.fighters,actorCamera:advanced.camera,state:{...advanced.state,...particleState,phase,skyFrame:frame.skyFrame,skyAtlas:frame.skyAtlas,layers:frame.layers,pixels:frame.pixels,nodeOrder:frame.nodeOrder??state?.nodeOrder,backgrounds:frame.backgrounds,flash:frame.flash,lightningLatch:frame.lightningLatch}};
}
// the bridges (native-stage3d-port-ki1-bridge.js) draw with these helpers at their own width: W only, the camera unshifted
function setOutputWidth(width){W=width;EX=0;}
const api={setOutputWidth,halfShadowSpan,drawParticleShadow,drawAdditiveBackground,decode,camera,project,projectFighters,createState,advanceCamera,step,triangleSpans,rasterFlat,rasterGouraud,rasterTexture,smoothEdge,drawSky,orderFaces,renderScene};globalThis.KINativeStage3DPortKI1=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})();



































