// Structured KI2 stage renderer. ROM addresses below identify data, never executable code.
(function () {
'use strict';
const WIDTH=320, HEIGHT=240, F=Math.fround;
const DEFAULT_VIEW={width:WIDTH,height:HEIGHT};
const round=v=>{const n=Math.floor(v),f=v-n;return f===0.5?(n%2===0?n:n+1):Math.round(v);};
function memory(input) {
 if(input.readers)return input.readers;
 const bytes=input.ram2||input;
 if(!(bytes instanceof Uint8Array)||bytes.byteLength<0x800000)throw new TypeError('Expected 8 MB main RAM');
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const offset=(a,n)=>{const o=(a>>>0)-0x88000000;if(o<0||o+n>bytes.length)throw new RangeError('Scene data outside RAM: '+(a>>>0).toString(16));return o;};
 return {u8:a=>d.getUint8(offset(a,1)),i8:a=>d.getInt8(offset(a,1)),u16:a=>d.getUint16(offset(a,2),true),i16:a=>d.getInt16(offset(a,2),true),u32:a=>d.getUint32(offset(a,4),true),i32:a=>d.getInt32(offset(a,4),true),f32:a=>d.getFloat32(offset(a,4),true),i64:a=>d.getBigInt64(offset(a,8),true)};
}
function bounded(n,max,name){if(!Number.isInteger(n)||n<0||n>max)throw new RangeError('Invalid '+name+' count '+n);return n;}
function decode(input) {
 const r=memory(input),vertices=[],edges=[],faces=[],textures=new Map();
 const vertexBase=0x887b8008,edgeBase=0x887c0004;
 for(let i=0,n=bounded(r.i32(0x887b8004),4096,'vertex');i<n;i++){
  const a=vertexBase+i*48;vertices.push({x:r.i32(a),y:r.i32(a+4),z:r.i32(a+8)});
 }
 for(let i=0,n=bounded(r.i32(0x887c0000),8192,'edge');i<n;i++){
  const a=edgeBase+i*44;const v=[r.u32(a),r.u32(a+4)].map(p=>(p-vertexBase)/48);
  if(v.some(i=>!Number.isInteger(i)||i<0||i>=vertices.length))throw new Error('Invalid edge vertex');
  edges.push({vertices:v});
 }
 function texture(address){
  if(textures.has(address))return textures.get(address);
  const exponent=bounded(r.u16(address),10,'texture mip'),levels=[];
  for(let level=0;level<exponent;level++){
   const size=1<<(exponent-level-1),start=address+r.u16(address+2+level*2),pixels=new Uint16Array(size*size);
   for(let i=0;i<pixels.length;i++)pixels[i]=r.u16(start+i*2);
   levels.push({width:size,height:size,pixels});
  }
  const result={levels};textures.set(address,result);return result;
 }
 for(let i=0,n=bounded(r.i32(0x887c4000),2048,'face');i<n;i++){
  const a=r.u32(0x887c4004+i*4),list=[];
  for(let j=0;j<10;j++){const p=r.i32(a+56+j*4);if(p===-1)break;const index=((p>>>0)-edgeBase)/44;if(!Number.isInteger(index)||index<0||index>=edges.length)throw new Error('Invalid face edge');list.push(index);}
  const kind=r.i16(a),material=r.u16(a+2);
  faces.push({kind,material,colour:material&0x7fff,flags:r.u16(a+4),scale:r.u16(a+6),offsetU:r.i16(a+8),offsetV:r.i16(a+10),objectGroup:r.i8(a+12),plane:[16,24,32,40].map(o=>r.i64(a+o)),edges:list,directions:list.map((_,j)=>r.u8(a+48+j)),texture:(kind===1||kind===2)&&material<65534?texture(r.u32(0x88620000+material*4)):null});
 }
 const bsp=[],bspAddress=r.u32(0x887feb44),seen=new Set();
 function node(index){
  if(index===-1||seen.has(index))return;bounded(index,4095,'BSP index');seen.add(index);
  const a=bspAddress+index*8,face=r.i16(a);if(face<0||face>=faces.length)throw new Error('Invalid BSP face');
  const children=[r.i16(a+2),r.i16(a+4),r.i16(a+6)];bsp[index]={face,children};children.forEach(node);
 }
 node(0);
 const skyMode=r.u8(0x887feb28),skyWidth=skyMode<2?960:640,skyAddress=r.u32(0x8862003c);
 const skyHeight=skyMode===0?240:skyMode===1?180:skyMode===2?180:240;
 const sky=new Uint16Array(skyMode>=4?80*160*60+1:4+(skyWidth+4)*skyHeight);
 for(let i=0;i<sky.length;i++)sky[i]=r.u16(skyAddress+i*2);
 const groups=[],groupAddress=r.u32(0x887feb90),objectAddress=r.u32(0x887feb94),objects=new Map();
 for(let g=0;g<256;g++){
  const a=groupAddress+g*8;if(r.i32(a)===-1)break;
  const ids=[];for(let j=0,n=bounded(r.u8(a),6,'object group');j<n;j++){
   const id=r.u8(a+2+j),o=objectAddress+id*36;ids.push(id);
   if(!objects.has(id))objects.set(id,{id,position:[r.i32(o),r.i32(o+4),r.i32(o+8)],behaviour:r.i8(o+28),counter:r.u8(o+32),record:Array.from({length:36},(_,i)=>r.u8(o+i))});
  }
  groups.push({attachment:r.i8(a+1),objects:ids});
 }
 const spriteSets=new Map(),ramps=[];
 for(let i=0;i<19;i++){const a=r.u32(0x88030dcc+i*4);ramps.push(Uint16Array.from({length:32},(_,j)=>r.u16(a+j*2)));}
 function frames(chunk,additive){
  const count=bounded(r.u16(chunk+2),400,'sprite frame');const out=[];
  for(let i=0;i<count;i++){
   const a=chunk+r.u32(chunk+8+i*4),w=r.u16(a+4),h=r.u16(a+6);
   if(!w||!h||w>1024||h>1024){out.push(null);continue;}
   const values=new Uint8Array((w+2)*h),coverage=new Uint8Array(values.length),segments=[];let row=a+8;
   for(let y=0;y<h;y++){
    const runs=[];segments.push(runs);const end=row+r.u8(row);if(end<=row)throw new Error('Invalid sprite row');let q=row+1,x=1;
    const put=(px,value,alpha)=>{if(px>=0&&px<w+2){values[y*(w+2)+px]=value;coverage[y*(w+2)+px]=alpha;}};
    if(additive){if(q<end){x+=r.u8(q++);while(q<end){const code=r.u8(q++);if(!code){x+=r.u8(q++);continue;}for(let n=0;n<(code&7)+1;n++)put(x++,code>>3,4);}}}
    else {while(q<end){const flags=r.u8(q),skip=r.u8(q+1),n=r.u8(q+2);q+=3;runs.push({skip,flags,followingColour:r.u8(q+n)>>1,colours:Array.from({length:n},(_,j)=>r.u8(q+j)>>1)});x+=skip;if(q+n>end)throw new Error('Invalid opaque sprite run');if(n){if(flags>>1&3)put(x-1,r.u8(q)>>1,flags>>1&3);for(let j=0;j<n;j++)put(x+j,r.u8(q+j)>>1,4);if(flags>>4&3)put(x+n,r.u8(q+n-1)>>1,flags>>4&3);}x+=n;q+=n;}}
    row=end;
   }
   out.push({x:r.i16(a),y:r.i16(a+2),width:w,height:h,values,coverage,additive,segments});
  }
  return out;
 }
 for(const object of objects.values()){
  const id=object.record[29]&63;if(spriteSets.has(id))continue;const a=0x88620040+id*12,palette=r.u32(a),opaque=r.u32(a+4),add=r.u32(a+8);
  spriteSets.set(id,{palette:Uint16Array.from({length:128},(_,i)=>r.u16(palette+i*2)),opaque:frames(opaque,false),additive:frames(add,true)});
 } return {behaviourFrames:[8415,8404,8384,8426,8449,8446,8475].map(offset=>{const a=[];for(let i=0;i<256;i++){const v=r.u8(0x88030000+offset+i);a.push(v);if(v===255)break;}return a;}),input:{ram2:input.ram2||input},spriteSets,ramps,vertices,edges,faces,bsp,textures:[...textures.values()],sky:{mode:skyMode,width:skyWidth,height:skyHeight,pixels:sky,frame:r.u16(0x887feb08),scroll:r.i32(0x887feb1c)},groups,objects:[...objects.values()],scale:r.f32(0x887feb80),origin:[r.i32(0x887feb84),r.i32(0x887feb88),r.i32(0x887feb8c)],floorHeights:[0x887feb10,0x887feb14,0x887feb18].map(r.i32)};
}
// IEEE single precision polynomial trig, preserving the arcade's rounding points.
function trig(r,angle,sine){
 let x=F(F(angle&4095)*r.f32(0x88037d50)),negative=false;
 const tau=r.f32(0x88037d20),pi=r.f32(0x88037d24),half=r.f32(0x88037d28);
 while(x>tau)x=F(x-tau);
 if(x>pi){x=F(tau-x);if(sine)negative=true;}
 if(x>half){x=F(pi-x);if(!sine)negative=true;}
 const x2=F(x*x),x4=F(x2*x2);
 let v;
 if(sine)v=F(F(F(F(1-F(x2*r.f32(0x88037d30)))+F(x4*r.f32(0x88037d38)))-F(F(x4*x2)*r.f32(0x88037d40)))*x);
 else v=F(F(F(F(1-F(x2*r.f32(0x88037d2c)))+F(x4*r.f32(0x88037d34)))-F(F(x4*x2)*r.f32(0x88037d3c)))+F(F(x4*x4)*r.f32(0x88037d44)));
 return round(F((negative?-v:v)*r.f32(0x88037d4c)));
}
function camera(scene,input,previous){
 const r=memory(input),position=[0,1,2].map(i=>round(F(r.f32(0x88032070+i*4)*scene.scale))+scene.origin[i]);
 // Actor projection supplies camera position; stage camera turn is advanced natively.
 const p=[0,1].map(i=>[0,1,2].map(j=>round(F(r.f32(0x887f4000+i*12+j*4)*65536))));
 if(input.freeze&&previous)return {...previous,position,velocity:0};   // held still (advance: options.freezeCamera)
 let target=previous?.target??r.i32(0x887feb00),flip=previous?.flip??r.i32(0x887feafc);
 const dx=p[1][0]-p[0][0],dz=p[1][2]-p[0][2];
 if((input.fighterDistance??r.i32(0x887f56b4))>=0x2001&&(dx||dz)){
  let degrees=90;if(dx){degrees=0;const ratio=Math.trunc(Math.abs(dz)*65536/Math.abs(dx));while(degrees<90&&ratio>=r.i32(0x88032170+degrees*4))degrees++;}
  if(dx<0){if(dz<0)degrees=360-degrees;}else if(dz<0)degrees+=180;else degrees=180-degrees;
  degrees+=flip;if(degrees>359)degrees-=360;
  let delta=degrees-target;if(delta< -179)delta+=360;else if(delta>180)delta-=360;
  if(Math.abs(delta)<=90)target=(degrees+360)%360;else flip=flip?0:180;   // <=: the arcade has <. A line exactly square to the view then swapped the flip every frame and never turned the camera, both fighters on one screen column
 }
 const oldAngle=previous?.angle??r.i32(0x887feaf8),oldVelocity=previous?.velocity??r.i32(0x887feb04);
 const full=0x6487e;let old=oldAngle%full;if(old<0)old+=full;
 let delta=target*0x477-old;if(delta< -0x3243e)delta+=full;else if(delta>0x3243f)delta-=full;
 const velocity=oldVelocity+(((delta>>5)-oldVelocity)>>4);
 const angle=oldAngle+Math.max(-0x1ae2,Math.min(0x1ae2,velocity));
 const turn=-Math.trunc(((angle+(input.yawOffset|0))|0)/100),sin=trig(r,turn,true),cos=trig(r,turn,false);
 let centerX=Math.max(-0x20000,Math.min(0x20000,r.u8(0x887f5718)<2?((p[0][0]+p[1][0])>>1):r.i32(0x887feae4)));
 let harbourPhase=previous?.harbourPhase??r.u16(0x887febc2),bob=r.i32(0x887febc4);if(r.u8(0x887f5706)===10){harbourPhase=(harbourPhase+16)&4095;centerX+=trig(r,harbourPhase,true)>>5;bob=trig(r,harbourPhase*2,true)>>6;}
 return {position,turn,sin,cos,target,flip,velocity,angle,centerX,harbourPhase,bob};
}
const trunc=Math.trunc,shift=(x,n)=>Number(BigInt(trunc(x))>>BigInt(n));
function viewTransform(scene,c){
 const [cx,cy,cz]=c.position;
 return scene.vertices.map(v=>{const dx=v.x-cx,dz=v.z-cz;return {x:dz*c.sin+dx*c.cos,y:(v.y-cy)*65536,z:dz*c.cos-dx*c.sin};});
}
function project(v,view=DEFAULT_VIEW){return {x:trunc(v.x*view.height/v.z)+view.width/2,y:view.height/2-trunc(v.y*view.height/v.z),z:v.z};}
function clippedEdge(edge,vertices,view=DEFAULT_VIEW){
 let [a,b]=edge.vertices.map(i=>vertices[i]);if(a.z<65536&&b.z<65536)return null;
 if(a.z<65536||b.z<65536){
  let visible=a.z>=65536?a:b,hidden=a.z<65536?a:b;
  const dz=BigInt(visible.z-hidden.z),amount=BigInt(visible.z-65536);
  const clip={z:65536,x:visible.x+Number(((BigInt(hidden.x-visible.x)*65536n/dz)*amount)>>16n),y:visible.y+Number(((BigInt(hidden.y-visible.y)*65536n/dz)*amount)>>16n)};
  if(a.z<65536)a=clip;else b=clip;
 }
 return [project(a,view),project(b,view)];
}
function orderFaces(scene,c){
 const ordered=[],[x,y,z]=c.position;
 function walk(i,depth){if(depth>scene.bsp.length)throw new Error('BSP cycle');const n=scene.bsp[i],f=scene.faces[n.face];const p=f.plane;
  const side=(p[0]*BigInt(x)+p[1]*BigInt(y)+p[2]*BigInt(z)+p[3])>>16n;
  const [front,back,middle]=n.children,children=side<0n?[back,middle,front]:[front,middle,back];
  if(children[0]!==-1)walk(children[0],depth+1);
  if(children[1]===-1){ordered.push(n.face);}else walk(children[1],depth+1);
  if(children[2]!==-1)walk(children[2],depth+1);
 }
 walk(0,0);return ordered;
}
function drawSky(scene,c,input,pixels,view=DEFAULT_VIEW,previous){
 const r=memory(input),s=scene.sky;let offset=0,height=s.height;
 if(s.mode>=4){
  const frame=((previous?.frame??s.frame)+(r.u8(0x887f56f8)?2:1))%80,base=frame*9600,image=new Uint16Array(76800),half=v=>(v>>1)&0x3def;
  for(let y=0;y<60;y++)for(let x=0;x<160;x++){const a=s.pixels[base+y*160+x],b=s.pixels[base+y*160+x+1],dst=y*640+x*2;image[dst]=a;image[dst+1]=half(a)+half(b);}
  for(let y=1;y<119;y+=2)for(let x=0;x<320;x++)image[y*320+x]=half(image[(y-1)*320+x])+half(image[(y+1)*320+x]);
  image.set(image.subarray(118*320,119*320),119*320);
  for(let y=120;y<240;y++)image.set(image.subarray((239-y)*320,(240-y)*320),y*320);
  if(view.width===320&&view.height===240)pixels.set(image);else for(let y=0;y<view.height;y++)for(let x=0;x<view.width;x++)pixels[y*view.width+x]=image[Math.floor(y*240/view.height)*320+Math.floor(x*320/view.width)];
  return {frame};
 }
 const scroll=s.mode===1?(previous?.scroll??r.i32(0x887feb1c))-(r.u8(0x887f56f8)?2:1):0;
 if(s.mode===0)offset=trunc(((-c.turn)&4095)*65536/0x44444);
 else if(s.mode===1)offset=scroll>>4;
 else {offset=trunc((-c.turn*65536+(s.mode===3?c.centerX*256:0))/0x33333);if(s.mode===3)offset=Math.max(-160,Math.min(160,offset%640));offset+=160;height=s.mode===3?(r.i32(0x887f568c)>=0x1a5e0?240:200):180;}
 offset=((offset%s.width)+s.width)%s.width;
  // Panorama storage has four padding words per row. The wrapping copy includes
 // the padding before resuming at the corresponding position in the next strip.
 if(view.width!==320||view.height!==240){
  const scale=view.height/240;
  for(let y=0;y<Math.min(view.height,Math.ceil(height*scale));y++){
   const logicalY=Math.floor(y/scale);if(s.mode===1&&logicalY>=130)offset=(scroll*((((logicalY-130)>>1)+1)*256))>>12;const sy=s.mode===0&&logicalY>=200?logicalY-40:logicalY;
   for(let x=0;x<view.width;x++){
    const sx=((Math.floor((x-view.width/2)/scale+160)+offset)%s.width+s.width)%s.width;
    pixels[y*view.width+x]=s.pixels[4+sy*(s.width+4)+sx];
   }
  }return {scroll};
 }
 const stride=s.width+4;
 let wrapped=offset>s.width-316;
 for(let y=0;y<Math.min(240,height);y++){
  if(s.mode===1)offset=((y<130?scroll>>4:(scroll*((((y-130)>>1)+1)*256))>>12)%s.width+s.width)%s.width;
  wrapped=offset>s.width-316;const tail=4*(Math.floor((s.width-offset)/4)+1),head=320-tail,overshoot=tail-(s.width-offset);
  const sy=s.mode===0&&y>=200?y-40:y,src=4+sy*stride,dst=y*320;
  if(!wrapped){for(let x=0;x<320;x++)pixels[dst+x]=s.pixels[src+offset+x];}
  else {for(let x=0;x<tail;x++)pixels[dst+x]=s.pixels[src+offset+x];for(let x=0;x<head;x++)pixels[dst+tail+x]=s.pixels[src+overshoot+x];}
 }
 return {scroll};
}
// Arcade inclusive scanline convention. Edge direction selects the left or right boundary.
function screenEdge(e,view=DEFAULT_VIEW){
 const W=view.width,H=view.height;
 if(!e)return null;
 let [a,b]=e.map(v=>({...v})),x1=a.x,x2=b.x,y1=a.y,y2=b.y;
 if(y1===y2)return null;
 let slope=trunc((x2-x1)*65536/Math.abs(y2-y1));
 const ycode=y=>(y<0?1:0)|(y>(H-1)?2:0),xcode=x=>(x<0?1:0)|(x>(W-1)?2:0);
 const ya=ycode(y1),yb=ycode(y2);if(ya&yb)return null;
 if((ya|yb)&1){const dx=shift(y1*slope,16);if(y1<0){y1=0;x1-=dx;}else {y2=0;x2=a.x+dx;}}
 if((ya|yb)&2){const dx=shift(((H-1)-y1)*slope,16);if(ya&2){y1=(H-1);x1-=dx;}else {y2=(H-1);x2=x1+dx;}}
 const originalY1=y1,originalY2=y2,xa=xcode(x1),xb=xcode(x2);
 if(xa&xb)return {constant:x1>0?W:0,y1:originalY1,y2:originalY2};
 if(xa|xb){
  const gradient=trunc((y2-y1)*65536/Math.abs(x2-x1));
  if((xa|xb)&1){const dy=shift(x1*gradient,16);if(x1<0){x1=0;y1-=dy;}else {x2=0;y2=y1+dy;}}
  if((xa|xb)&2){const dy=shift(((W-1)-x1)*gradient,16);if(xa&2){x1=(W-1);y1-=dy;}else {x2=(W-1);y2=y1+dy;}}
  if(y1!==y2)slope=trunc((x2-x1)*65536/Math.abs(y2-y1));
 }
 if(y1===y2){if(originalY1===originalY2)return null;return {constant:Math.min(x1,x2)===0?0:(W-1),y1:originalY1,y2:originalY2};}
 return {x1,x2,y1,y2,originalY1,originalY2,slope};
}
function scanFace(face,edgeViews,view=DEFAULT_VIEW){
 const viewport=view,W=view.width,H=view.height;
 const left={values:new Int32Array(H),min:(H-1),max:0},right={values:new Int32Array(H),min:(H-1),max:0};
 let active=0,visible=0,minX=(W-1),maxX=0;
 for(let j=0;j<face.edges.length;j++){const index=face.edges[j],view=edgeViews[index];const edge=screenEdge(view,viewport);if(!edge)continue;active++;
  if(edge.constant!==undefined){const side=(edge.y1<edge.y2)!==!!face.directions[j]?left:right,lo=Math.min(edge.y1,edge.y2),hi=Math.max(edge.y1,edge.y2);side.min=Math.min(side.min,lo);side.max=Math.max(side.max,hi);minX=Math.min(minX,edge.constant);maxX=Math.max(maxX,edge.constant);for(let y=lo;y<=hi;y++)side.values[y]=edge.constant;continue;}
  visible++;
  let {x1,x2,y1,y2,originalY1,originalY2,slope}=edge;
  let side=face.directions[j]?right:left;if(y1>y2){side=face.directions[j]?left:right;[x1,x2]=[x2,x1];[y1,y2]=[y2,y1];[originalY1,originalY2]=[originalY2,originalY1];slope=-slope;}
  const lo=Math.min(y1,originalY1),hi=Math.max(y2,originalY2);side.min=Math.min(side.min,lo);side.max=Math.max(side.max,hi);minX=Math.min(minX,x1,x2);maxX=Math.max(maxX,x1,x2);
  for(let y=lo;y<y1;y++)side.values[y]=x1;
  let fixed=x1*65536;for(let y=y1;y<=y2;y++,fixed=(fixed+slope)|0)side.values[y]=fixed>>16;
  if(hi!==y2)for(let y=y2+1;y<=hi+1;y++)side.values[y]=x2;
 }
 if(!active||(!visible&&(left.min!==right.min||left.max!==right.max)))return null;
 const minY=Math.min(left.min,right.min),maxY=Math.max(left.max,right.max);
 if(minY>=maxY)return null;
 for(const [side,fill] of [[left,0],[right,(W-1)]]){if(side.min>minY||side.max<maxY){if(side===left)minX=0;else maxX=(W-1);}for(let y=minY;y<side.min;y++)side.values[y]=fill;for(let y=side.max+1;y<=maxY;y++)side.values[y]=fill;}
 return {left:left.values,right:right.values,minY,maxY,minX,maxX};
}function rasterFlat(face,span,pixels,view=DEFAULT_VIEW){for(let y=span.minY;y<=span.maxY;y++)for(let x=span.left[y];x<=span.right[y];x++)pixels[y*view.width+x]=face.colour;}
function rasterFloor(face,span,pixels,scene,c,view=DEFAULT_VIEW){
 const W=view.width,H=view.height,CX=W/2,CY=H/2;
 const height=face.plane[1]===0n?0:Number(-face.plane[3]/face.plane[1]),levels=face.texture.levels;
 const distance=(height-c.position[1])*(H*65536);
 if(!distance)return;
 let inverse=trunc(2**48/-distance),lastDepth=256,step=trunc((trunc(2**48/trunc(distance/-CY))-inverse)/(CY-1));
 const rows=[];
 for(let y=(CY+1);y<H;y++){
  const depth=trunc(2**48/inverse);inverse+=step;const du=trunc(depth/H);let mip=0;
  for(let k=8;k<((lastDepth-(depth>>15))*3>>1)&&mip<9;k*=2)mip++;
  lastDepth=depth>>15;
  rows[y]={u:shift(shift(depth*c.sin,16)-shift(du*-CX*c.cos,16),2)*4,v:shift(shift(depth*c.cos,16)+shift(du*-CX*c.sin,16),2)*4,du:-shift(du*c.cos,16),dv:shift(du*c.sin,16),mip};
 }
 if(span.minY<(CY+1))return;
 for(let y=span.minY;y<=span.maxY;y++){
  const row=rows[y],mip=Math.min(levels.length-1,row.mip),tex=levels[mip];if(!tex)continue;
  let u=row.u+span.left[y]*row.du-(c.position[0]+face.offsetU)*65536,v=row.v+span.left[y]*row.dv+(c.position[2]+face.offsetV)*65536,du=row.du,dv=row.dv;
  if(face.flags&1)[u,v,du,dv]=[-v,u,-dv,du];if(face.flags&2)[u,v,du,dv]=[-u,-v,-du,-dv];
  const mask=tex.width-1;
  for(let x=span.left[y];x<=span.right[y];x++,u+=du,v+=dv){const tx=shift(u,mip+16)&mask,ty=shift(v,mip+16)&mask;pixels[y*W+x]=tex.pixels[ty*tex.width+tx];}
 }
}
function rasterWall(face,span,pixels,scene,c,edgeViews,columns=[],view=DEFAULT_VIEW){
 const W=view.width,H=view.height,CX=W/2;
 let chosen=null,extent=-1;
 for(const i of face.edges){const e=edgeViews[i];if(!e)continue;const dx=Math.abs(e[0].x-e[1].x);if(dx>=extent){extent=dx;chosen=e;}}
 if(!chosen)return;const [a,b]=chosen,unit=1n<<48n,wrap=v=>BigInt.asIntN(64,v);
 const invA=unit/BigInt(a.z),invB=unit/BigInt(b.z),invStep=extent===0?0n:(invB-invA)/BigInt(b.x-a.x);
 const minX=span.minX,maxX=span.maxX;
 const first=scene.vertices[scene.edges[face.edges[0]].vertices[face.directions[0]?1:0]];
 const sine=BigInt(c.sin),cosine=BigInt(c.cos);
 function coordinate(x,inv){const z=unit/inv,vx=BigInt(x-CX)*z/BigInt(H);let value;
  if(face.plane[2]===0n)value=(((vx*sine>>16n)+(z*cosine>>16n)+BigInt(c.position[2]-first.z)*65536n)*32n)/face.plane[0];
  else value=(((vx*cosine>>16n)-(z*sine>>16n)+BigInt(c.position[0]-first.x)*65536n)*32n)/-face.plane[2];
  return wrap((BigInt(face.scale)*value+BigInt(face.offsetU)*65536n)*inv);
 }
 const invL=invA+BigInt(minX-a.x)*invStep,invR=invA+BigInt(maxX-a.x)*invStep;if(!invL||!invR)return;
 const uL=coordinate(minX,invL),uR=coordinate(maxX,invR),uStep=maxX===minX?0n:wrap(uR-uL)/BigInt(maxX-minX);
 let numerator=uL;
 for(let x=minX;x<=maxX;x++,numerator=wrap(numerator+uStep)){const inv=invL+BigInt(x-minX)*invStep;if(!inv)return;columns[x]={u:Number(BigInt.asIntN(32,numerator/inv)),v:0,dv:Number(BigInt.asIntN(32,(face.flags?-1n:1n)*(0x14000000000n*240n/BigInt(H))/inv))};}
 const tex=face.texture.levels[0];if(!tex)return;
 for(let y=span.minY;y<=span.maxY;y++)for(let x=span.left[y];x<=span.right[y];x++){const col=columns[x];if(!col)continue;pixels[y*W+x]=tex.pixels[((col.v>>16)&(tex.height-1))*tex.width+((col.u>>16)&(tex.width-1))];col.v=(col.v+col.dv)|0;}
 return columns;
}// Smooth a shared edge after its final incident face has been painted.
function smoothEdge(view,direction,pixels,viewport=DEFAULT_VIEW){
 const W=viewport.width;
 const e=screenEdge(view,viewport);if(!e||e.constant!==undefined||!e.slope)return;
 let {x1,x2,y1,y2,slope}=e;
 const useRight=direction===0?y1>=y2:y1<y2;
 if(y1>y2){[x1,x2]=[x2,x1];[y1,y2]=[y2,y1];slope=-slope;}
 let fixed=x1*65536;
 function mix(index,other,quarter){
  const a=pixels[index]||0,b=pixels[other]||0;
  if(quarter===0)pixels[index]=b-(b>>2&0x1ce7)+(a>>2&0x1ce7);
  else if(quarter===1)pixels[index]=(a>>1&0x3def)+(b>>1&0x3def);
  else if(quarter===2)pixels[index]=a-(a>>2&0x1ce7)+(b>>2&0x1ce7);
 }
 if(Math.abs(slope)<0x20000){
  for(let y=y1;y<=y2;y++,fixed=(fixed+slope)|0){const index=y*W+(fixed>>16),fraction=fixed>>>14&3;
   if(useRight){if(fraction===0)pixels[index]=pixels[index+1];else if(fraction===1)mix(index,index+1,0);else if(fraction===2)mix(index,index+1,1);else mix(index,index+1,2);}
   else {if(fraction===1)mix(index,index-1,2);else if(fraction===2)mix(index,index-1,1);else if(fraction===3)mix(index,index-1,0);}
  }
 }else {
  const magnitude=Math.abs(slope)>>16,step=trunc(65535/magnitude),dx=useRight?-1:1,dy=useRight?(slope>0?-W:W):(slope>0?W:-W);
  const skipFirst=useRight?slope>=0:slope<=0,skipLast=useRight?slope<0:slope>0;
  const last=y2-(skipLast?1:0);
  for(let y=y1;y<=last;y++,fixed=(fixed+slope)|0){if(y===y1&&skipFirst)continue;let fraction=0;for(let j=0;j<=magnitude;j++,fraction+=step){const index=y*W+(fixed>>16)+j*dx,q=fraction>>>14&3;mix(index,index+dy,q);}}
 }
}function drawSprite(frame,palette,cx,cy,scale,flip,pixels,additive,view=DEFAULT_VIEW){
 const W=view.width,H=view.height;
 if(!frame||scale<=0)return;
 const scale12=scale>>4,factor=scale12/4096,w=frame.width,h=frame.height;if(!scale12)return;
 const fixedX=cx*4096+2048+(flip?frame.x:-frame.x)*scale12,fixedY=cy*4096+2048+frame.y*scale12;
 const left=fixedX>>12,bottom=fixedY>>12,fracX=(fixedX&4095)^(flip?4095:0),fracY=fixedY&4095;
 const scaledWidth=trunc(w*factor),clippedHoriz=flip?(left>=W||left-scaledWidth<0):(left<0||left+scaledWidth>W);
 if(flip?(left<0||left-scaledWidth>=W):(left>=W||left+scaledWidth<=0))return;
 const dw=Math.max(0,trunc((fracX+w*scale12)/4096)),dh=Math.max(0,trunc(h*factor));
 for(let row=0;row<dh;row++){const y=bottom-row;if(y<0||y>=H)continue;const sy=Math.min(h-1,Math.ceil((fracY+1+row*4096)/scale12)-1);
  if(!additive){
   let x=left,frac=fracX;const direction=flip?-1:1;
   const paint=(at,index,alpha,guard=false,raw=false)=>{if(clippedHoriz&&flip&&at===0&&(scale12===4096||(scale12>4096&&alpha===4)))return;if((clippedHoriz&&((at<0&&!(guard&&at===-1))||(at>=W&&!(guard&&at===W))))||!alpha)return;const p=y*W+at,colour=raw?index:palette[index],old=pixels[p];if(alpha===4)pixels[p]=colour;else if(alpha===2)pixels[p]=(old>>1&0x3def)+(colour>>1&0x3def);else if(alpha===1)pixels[p]=old-(old>>2&0x1ce7)+(colour>>2&0x1ce7);else pixels[p]=colour-(colour>>2&0x1ce7)+(old>>2&0x1ce7);};
   for(const run of frame.segments[sy]){
    frac+=run.skip*scale12;const advance=frac>>12;x+=advance*direction;frac&=4095;
    if(clippedHoriz&&scale12===4096){const end=x+run.colours.length*direction;if(flip?(x<0||end>=W):(x>=W||end<=0)){x=end;continue;}}
    if(run.colours.length){let first=true,leftProcessed=false,last=run.colours[0];
     for(const index of run.colours){frac+=scale12;while(frac>=4096){if(first){leftProcessed=!clippedHoriz||(x>=0&&x<W&&!(scale12>4096&&x===0));if(leftProcessed&&!(clippedHoriz&&scale12>=4096&&!flip&&x===0))paint(x-direction,index,run.flags>>1&3,true);first=false;}paint(x,index,4);last=index;x+=direction;frac-=4096;}}
     if(!first&&!(clippedHoriz&&scale12>4096&&!flip&&x<=0)){paint(x,last,(leftProcessed||scale12===4096)?(run.flags>>4&3):(run.flags>>2&3),!clippedHoriz);}
     else if(first&&clippedHoriz)paint(x,advance*2,run.flags>>2&3,false,true);
    }
   }
   continue;
  }  for(let col=-1;col<=dw;col++){const sx=Math.ceil((4096-fracX+col*4096)/scale12);if(sx<0||sx>=w+2)continue;const x=flip?left-col:left+col;if(clippedHoriz&&(x<0||x>=W))continue;
   const index=sy*(w+2)+sx,alpha=frame.coverage[index];if(!alpha)continue;const colour=palette[frame.values[index]],p=y*W+x,old=pixels[p];
   if(additive){const sum=old+colour,carry=(old^colour^sum)&0x8420;pixels[p]=sum|(carry-(carry>>>5));}
   else if(alpha===4)pixels[p]=colour;
   else if(alpha===2)pixels[p]=(old>>1&0x3def)+(colour>>1&0x3def);
   else if(alpha===1)pixels[p]=old-(old>>2&0x1ce7)+(colour>>2&0x1ce7);
   else pixels[p]=colour-(colour>>2&0x1ce7)+(old>>2&0x1ce7);
  }
 }
}
function animationContext(input,previous){
 const r=memory(input),switches=previous?new Uint8Array(previous.switches):Uint8Array.from({length:32},(_,i)=>r.u8(0x887fec08+i));let seed=previous?.seed??r.u32(0x887ff4a4);
 return {switches,get seed(){return seed;},random(){const old=BigInt(seed|0),mixed=((old&0x1ffffffffn)>>1n)^((old&0xfffffn)<<12n);seed=Number(BigInt.asUintN(32,(mixed>>20n)^mixed));return seed;}};
}
function sequenceFrame(record,sequence,repeats){const index=record[34];if(sequence[index]===255){record[30]=sequence[0];record[34]=0;record[35]=(record[35]+1)&255;if(record[35]===repeats)record[34]=255;}else{record[30]=sequence[index];record[34]=(index+1)&255;}}
function advanceObject(object,context){
 const b=object.record,p=object.position,word=new DataView(Uint8Array.from(b).buffer),signed=x=>x<<24>>24;
 const homeX=word.getInt32(12,true),homeY=word.getInt32(16,true);
 object.counter=(object.counter+1)&255;b[32]=object.counter;
 switch(object.behaviour){
 case -1:break;
 case 0:if(!(object.counter&7))b[30]=(b[30]+1)%11;p[0]+=b[30]<4?-1:1;break;
 case 1:if(!b[33]){p[1]=0;if(!(object.counter&3)){b[30]++;if(b[30]===14){const v=context.random();p[0]+=v&511;if(p[0]>499)p[0]-=600;b[33]=v&255;b[30]=0;}}}else{b[33]=(b[33]-1)&255;p[1]=-20;}break;
 case 2:{b[31]=0;p[0]+=homeX;if(p[0]<-1500){p[0]=1500;p[1]=context.random()&255;p[2]=(context.random()&511)+280;}if((object.counter&127)===127&&(context.random()&255)<81)b[33]^=1;if(b[30]>34)p[1]+=b[33]?-1:1;if(!(object.counter&1))b[30]=b[30]+1===40?30:b[30]+1;break;}
 case 3:{if(b[34]===255){let v=context.random();if(!(v&7))b[33]=p[0]>homeX+40||(p[0]>=homeX-40&&!((v>>1)&1))?1:0;else{v=context.random();b[33]=!(v&1)?((v>>1)&1)+2:5;}b[35]=0;b[34]=0;object.counter=0;b[32]=0;}
 const mode=b[33],mask=mode===0||mode===1?1:3;if(mode===4||!(object.counter&mask))sequenceFrame(b,context.sequences[mode<=5?mode:0],mode===5?4:1);
 if(mode===0)p[0]++;else if(mode===1)p[0]--;else if(mode===4){p[1]+=b[34]>13?4:-4;if(b[34]===255)p[1]=homeY;}break;}
 case 4:if(!(object.counter&1))sequenceFrame(b,context.sequences[6],1);break;
 case 5:if(!(object.counter&1))b[30]=(b[30]+1)%19;break;
 case 7:
  p[0]+=2;if(p[0]>919)p[0]=-920;
  if(context.switches[b[33]])b[30]=(b[34]+3)&255;
  else if(!(object.counter&7)){const next=b[30]+1;b[30]=next>b[34]+3?b[34]:next;}
  break;
 case 8:
  p[0]+=2;if(p[0]>919)p[0]=-920;
  if(!(object.counter&1)){
   b[30]++;
   if(b[30]===9){const visible=(context.random()&3)===0;p[1]=visible?homeY:400;context.switches[b[33]]=visible?1:0;b[30]=0;}
  }
  break;
 case 9:
  p[0]+=signed(b[33]);if(p[0]>299){p[0]=homeX;p[1]=homeY;}
  p[1]+=signed(b[34]);if(!(object.counter&3))b[30]=(b[30]+1)%10;
  break;
 }
 const view=new DataView(new ArrayBuffer(12));p.forEach((v,i)=>view.setInt32(i*4,v,true));for(let i=0;i<12;i++)b[i]=view.getUint8(i);
}function drawObjectGroup(scene,group,c,input,pixels,objects,context,view=DEFAULT_VIEW){
 const W=view.width,H=view.height,screenScale=H/240;
 const r=memory(input);
 for(const id of group.objects){const object=objects.get(id),bytes=object.record;advanceObject(object,context);
  const [x,y,z]=object.position,record=new DataView(Uint8Array.from(bytes).buffer),worldScale=record.getInt32(24,true);let cx,cy,scale;
  if(!worldScale){const sky=scene.sky;let scroll=sky.mode===2?trunc(-c.turn*65536/0x33333):0;if(sky.mode===3)scroll=Math.max(-160,Math.min(160,trunc((-c.turn*65536+c.centerX*256)/0x33333)%640));cx=trunc((x-scroll)*screenScale)+W/2;cy=H/2-trunc(y*screenScale);scale=trunc(65536*screenScale);}
  else {const depth=(z-c.position[2])*c.cos-(x-c.position[0])*c.sin;if(depth<65536)continue;cx=trunc(((z-c.position[2])*c.sin+(x-c.position[0])*c.cos)*H/depth)+W/2;cy=H/2-trunc((y-c.position[1])*(H*65536)/depth);scale=trunc(worldScale*(0xc00000*screenScale)/depth);}
  const set=scene.spriteSets.get(bytes[29]&63),frame=bytes[30],flip=bytes[31]!==0;object.screen={cx,cy,scale,frame,flip};
  if((bytes[29]&192)!==192)drawSprite(set.opaque[frame],set.palette,cx,cy,scale,flip,pixels,false,view);
  if(bytes[29]&128)drawSprite(set.additive[frame],scene.ramps[bytes[35]&31],cx,cy,scale,flip,pixels,true,view);
 }
}function renderScene(scene,input,options={}){
 const width=options.width??WIDTH,height=options.height??HEIGHT;
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<320||height<240||width>1920||height>1080||(width&1)||(height&1))throw new RangeError('Expected even dimensions from 320x240 through 1920x1080');
 const view={width,height};
 const c=camera(scene,input,options.previousCamera),vertices=viewTransform(scene,c),edgeViews=scene.edges.map(e=>clippedEdge(e,vertices,view));
 if(options.previousPixels&&options.previousPixels.length!==width*height)throw new RangeError('Invalid previous frame size');
 const pixels=new Uint16Array(width*height+width);
 if(options.previousSurface){if(options.previousSurface.length!==pixels.length)throw new RangeError('Invalid previous surface');pixels.set(options.previousSurface);}
 else if(options.previousPixels)pixels.set(options.previousPixels); const skyState=drawSky(scene,c,input,pixels,view,options.previousSky);
 const wallColumns=options.previousColumns?options.previousColumns.map(col=>col&&({...col})):Array.from({length:width+1},(_,i)=>{if(width!==320||height!==240)return {u:0,v:0,dv:0};const r=memory(input),a=0x887d580c+i*12;return {u:r.i32(a),v:r.i32(a+4),dv:r.i32(a+8)};});
 const guardColumn=options.previousColumns?.[-1];wallColumns[-1]=guardColumn?{...guardColumn}:width===320&&height===240?{u:memory(input).i32(0x887d5800),v:memory(input).i32(0x887d5804),dv:memory(input).i32(0x887d5808)}:{u:0,v:0,dv:0};
 const ordered=orderFaces(scene,c);
 const r=memory(input),objectBase=r.u32(0x887feb94);
 const oldObjects=options.previousObjects&&new Map(options.previousObjects.map(o=>[o.id,o]));
 const objects=new Map(scene.objects.map(o=>{const old=oldObjects?.get(o.id);if(old)return [o.id,{...old,record:[...old.record],position:[...old.position]}];const address=objectBase+o.id*36;return [o.id,{id:o.id,position:[0,4,8].map(offset=>r.i32(address+offset)),record:Array.from({length:36},(_,i)=>r.u8(address+i)),counter:r.u8(address+32),behaviour:r.i8(address+28)}];}));
 const context=animationContext(input,options.previousAnimation);context.sequences=scene.behaviourFrames;let actorsInserted=false;
 // which pixels show a face standing between the camera and a point: the falling fighter's, and the fixed prop's
 const cover=position=>position?{position,mask:new Uint8Array(width*height)}:null,fallCover=cover(options.fallPosition),fixedCover=cover(options.fixedPosition),covers=[fallCover,fixedCover].filter(Boolean);
 if(r.u8(0x887f56f8))for(const group of scene.groups)for(const id of group.objects)advanceObject(objects.get(id),context);
 const drawGroups=attachment=>{for(const g of scene.groups)if(g.attachment===attachment)drawObjectGroup(scene,g,c,input,pixels,objects,context,view);};
 drawGroups(-1);
 const references=scene.edges.map(()=>0),visits=scene.edges.map(()=>0);
 for(const f of scene.faces)for(const e of f.edges)references[e]++;
 for(const i of ordered){
  const face=scene.faces[i];if(face.kind===1&&face.material>=65534){if(face.material===65535){actorsInserted=true;drawGroups(-2);drawGroups(-3);}continue;}
  for(const e of face.edges)visits[e]++;
  if(face.plane[0]*BigInt(c.position[0])+face.plane[1]*BigInt(c.position[1])+face.plane[2]*BigInt(c.position[2])+face.plane[3]<0n){
   const span=scanFace(face,edgeViews,view);
   if(span){if(face.kind===1)rasterFloor(face,span,pixels,scene,c,view);else if(face.kind===2)rasterWall(face,span,pixels,scene,c,edgeViews,wallColumns,view);else rasterFlat(face,span,pixels,view);
    for(const {position:[x,y,z],mask} of covers){
     const [a,b,c,d]=face.plane;
     const hides=a*x+b*y+c*z+d>=0n?255:0;
     for(let y=Math.max(0,span.minY);y<=Math.min(height-1,span.maxY);y++){
      const left=Math.max(0,span.left[y]),right=Math.min(width-1,span.right[y]);
      if(left<=right)mask.fill(hides,y*width+left,y*width+right+1);
     }
    }
   }
  }
  options.trace?.({face:i,phase:'paint',pixels,wallColumns});
  drawGroups(i+1);
  for(let j=0;j<face.edges.length;j++){const e=face.edges[j];if(visits[e]===references[e]){smoothEdge(edgeViews[e],face.directions[j],pixels,view);options.trace?.({face:i,edge:e,phase:'edge',pixels});}}
  options.trace?.({face:i,phase:'edges',pixels});
 } if(!actorsInserted){drawGroups(-2);drawGroups(-3);}
 return {pixels:pixels.subarray(0,width*height),actorCoverage:fallCover?.mask??null,fixedCoverage:fixedCover?.mask??null,surface:pixels,skyState,wallColumns,width,height,camera:c,orderedFaces:ordered,vertices,objects:[...objects.values()],animation:{seed:context.seed,switches:context.switches}};
}

// Floating actor camera: the stage updates its rig after rendering, for next tick.
function actorTrig(r,angle,sine){
 let x=Math.abs(angle),negative=sine&&angle<0;const tau=r.f32(0x88032020),pi=r.f32(0x88032024),half=r.f32(0x88032028);
 while(x>tau)x=F(x-tau);if(x>pi){x=F(tau-x);if(sine)negative=!negative;}
 if(x>half){x=F(pi-x);if(!sine)negative=!negative;}
 const x2=F(x*x),x4=F(x2*x2);let value;
 if(sine)value=F(F(F(F(1-F(x2*r.f32(0x88032030)))+F(x4*r.f32(0x88032038)))-F(F(x4*x2)*r.f32(0x88032040)))*x);
 else value=F(F(F(F(1-F(x2*r.f32(0x8803202c)))+F(x4*r.f32(0x88032034)))-F(F(x4*x2)*r.f32(0x8803203c)))+F(F(x4*x4)*r.f32(0x88032044)));
 return negative?-value:value;
}
function createState(scene){
 const r=memory(scene.input);return {rig:Array.from({length:13},(_,i)=>r.i32(0x887f5680+i*4)),previous:null,projected:[0,1].map(i=>({x:r.i32(0x887fc118+i*256),y:r.i32(0x887fc11c+i*256),depth:r.i32(0x887fc120+i*256)}))};
}
function advance(scene,state,fighters,options={}){
 if(!Array.isArray(fighters)||fighters.length!==2)throw new TypeError('Expected two fighters with 24.8 x, z, y');
 state??=createState(scene);const base=memory(scene.input),words=new Map(),bits=new DataView(new ArrayBuffer(4));
 const write=(a,v)=>words.set(a,v|0),writeFloat=(a,v)=>{bits.setFloat32(0,F(v),true);write(a,bits.getInt32(0,true));};
 const read=(a)=>words.has(a)?words.get(a):base.i32(a),readFloat=a=>{bits.setInt32(0,read(a),true);return bits.getFloat32(0,true);};
 const readers={...base,u8:a=>a===0x887f56f8&&options.active!==undefined?(options.active?1:0):base.u8(a),i32:read,u32:a=>read(a)>>>0,f32:readFloat};
 // Ultimate: options.yawOffset turns the camera round the fighters (the L3 camera stick; native-test.js), 0x6487e a turn: the fighters' projection and the scene's turn both get it; rig[4] keeps the arcade's own angle
 const rig=[...state.rig],unit=base.f32(0x88032048),yaw=F(F((rig[4]+(options.yawOffset|0))|0)*unit),pitch=F(F(rig[5])*unit),co=actorTrig(base,yaw,false),si=actorTrig(base,yaw,true),cp=actorTrig(base,pitch,false),sp=actorTrig(base,pitch,true);
 const distance=F(F(rig[3])*unit),position=[F(F(F(rig[0])*unit)-F(F(distance*si)*cp)),F(F(F(rig[1])*unit)+F(distance*sp)),F(F(F(rig[2])*unit)-F(F(distance*co)*cp))];
 position.forEach((v,i)=>writeFloat(0x88032070+i*4,v));
 const toWorld=f=>[F(F(f.x|0)*base.f32(0x88031d60)),F(F(F(f.y|0)*base.f32(0x88031d60))+base.f32(0x887fead4)),F(F(f.z|0)*base.f32(0x88031d60))],world=fighters.map(toWorld),fixedWorld=options.fixedPoint?toWorld({y:0,...options.fixedPoint}):null;
 if(options.mirror)for(const p of fixedWorld?[...world,fixedWorld]:world){p[0]=-p[0];p[2]=-p[2];}
 world.forEach((p,i)=>p.forEach((v,j)=>writeFloat(0x887f4000+i*12+j*4,v)));
 const focal=F(F(rig[7])*unit),zoom=F(F(rig[8])*unit),centerX=F(F(rig[10])+base.f32(0x8803204c)),centerY=F(F(rig[11])+base.f32(0x88032050));
 const projectPoint=(p,co,si)=>{
  const dx=F(p[0]-position[0]),dz=F(p[2]-position[2]),dy=F(p[1]-position[1]),forward=F(F(dx*si)+F(dz*co)),depth=F(F(forward*cp)-F(dy*sp));let x=0,y=0,rawDepth=0;
  if(depth>=base.f32(0x88032068)){
   const inverse=F(F(focal/depth)*65536),sx=F(F(F(F(dx*co)-F(dz*si))*inverse)*zoom),sy=F(F(F(F(forward*sp)+F(dy*cp))*inverse)*zoom);
   const px=F(sx+centerX),py=F(centerY-sy),limit=base.f32(0x88032064);
   if(Math.abs(px)<limit&&Math.abs(py)<limit&&inverse>=0&&inverse<limit){x=round(px);y=round(py);rawDepth=round(inverse);}
  }
  return {x,y,rawDepth};
 };
 const projected=world.map((p,i)=>{
  let {x,y,rawDepth}=projectPoint(p,co,si);
  [x,y,rawDepth].forEach((v,j)=>write(0x887f4b40+i*12+j*4,v));
  const flags=fighters[i].projectionFlags??base.u8(0x887fc1a8+i*256);if(flags)x=(x+state.projected[i].depth*((flags&2)*2-2)*16)|0;
  return {x,y:(y-base.i8(0x887f56f4)*65536)|0,depth:rawDepth>>9,rawDepth};
 });
 const dx=(fighters[1].x|0)-(fighters[0].x|0),dz=(fighters[1].z|0)-(fighters[0].z|0),fighterDistance=Math.round(Math.hypot(dx,dz))|0;
 write(0x887f56b4,fighterDistance);const previous=state.previous,input={readers,fighterDistance,freeze:!!options.freezeCamera,yawOffset:options.yawOffset|0};
 const retreat=Math.max(2000,rig[3]>>6),dolly=(Math.max(0xef78,fighterDistance)-rig[3])>>3;if(!options.freezeCamera)rig[3]=(rig[3]+Math.max(-retreat,dolly))|0;write(0x887f568c,rig[3]);   // Ultimate: options.freezeCamera holds the camera where it is (No Mercy / Ultimate finishers; native-stage3d.js)
 const faller=options.captureForeground?world[options.ringOut?.faller]:null;
 const toScene=p=>p?.map((value,i)=>BigInt(round(F(value*scene.scale))+scene.origin[i])),fallPosition=toScene(faller),fixedPosition=toScene(fixedWorld&&[fixedWorld[0],F(fixedWorld[1]+F(0x2000*base.f32(0x88031d60))),fixedWorld[2]]);   // 32 px up the prop: its foot lies in the floor's own plane
 // the prop is part of the floor, which is drawn at the angle the camera has just turned to; the fighters are still at the last one
 const result=renderScene(scene,input,{...options,fallPosition,fixedPosition,previousSurface:previous?.surface,previousColumns:previous?.wallColumns,previousCamera:previous?.camera,previousObjects:previous?.objects,previousAnimation:previous?.animation,previousSky:previous?.skyState});
 const floorYaw=F(F((result.camera.angle+(options.yawOffset|0))|0)*unit),floorCos=actorTrig(base,floorYaw,false),floorSin=actorTrig(base,floorYaw,true);
 const fixedPoint=fixedWorld&&projectPoint(fixedWorld,floorCos,floorSin);if(fixedPoint){fixedPoint.y=(fixedPoint.y-base.i8(0x887f56f4)*65536)|0;fixedPoint.depth=fixedPoint.rawDepth>>9;}
 const fixed=world.map(p=>p.map(v=>round(F(v*65536)))),centerZ=(fixed[0][2]+fixed[1][2])>>1;
 if(!options.freezeCamera){rig[0]=(rig[0]+((result.camera.centerX-rig[0])>>3))|0;rig[2]=(rig[2]+((centerZ-rig[2])>>3))|0;
 rig[1]=0x63fc+result.camera.bob;rig[4]=result.camera.angle;}
 return {...result,fighters:projected,fixedPoint,fixedWorld,actorCamera:{focal,zoom,position,yawCos:floorCos,yawSin:floorSin,pitchCos:cp,pitchSin:sp},state:{rig,previous:result,projected}};
}
// Classic (boot.js): the arcade board has just drawn its stage. The camera it used, in the form advance() returns, a spot of
// the floor {x, z} in its world, and which 320x240 pixels show a face in front of that spot. scene: decode() of its memory.
function boardView(scene,input,spot){
 const r=memory(input),unit=r.f32(0x88032048),angle=r.i32(0x887feaf8),yaw=F(F(angle)*unit),pitch=F(F(r.i32(0x887f5694))*unit),world=r.f32(0x88031d60);
 const position=[0,1,2].map(i=>r.f32(0x88032070+i*4)),at=[spot.x*world,r.f32(0x887fead4),spot.z*world];
 const camera={focal:F(r.i32(0x887f569c))*unit,zoom:F(r.i32(0x887f56a0))*unit,position,yawCos:actorTrig(r,yaw,false),yawSin:actorTrig(r,yaw,true),pitchCos:actorTrig(r,pitch,false),pitchSin:actorTrig(r,pitch,true),
  centerX:(r.i32(0x887f56a8)+r.f32(0x8803204c))/65536,centerY:(r.i32(0x887f56ac)+r.f32(0x88032050))/65536};
 const inScene=p=>p.map((v,i)=>round(F(v*scene.scale))+scene.origin[i]),turn=-trunc(angle/100),c={position:inScene(position),turn,sin:trig(r,turn,true),cos:trig(r,turn,false)};
 const point=inScene([at[0],at[1]+0x2000*world,at[2]]).map(BigInt),eye=c.position.map(BigInt),vertices=viewTransform(scene,c),edges=scene.edges.map(e=>clippedEdge(e,vertices)),mask=new Uint8Array(WIDTH*HEIGHT);
 for(const i of orderFaces(scene,c)){
  const face=scene.faces[i],[a,b,d,e]=face.plane;if(face.kind===1&&face.material>=65534||a*eye[0]+b*eye[1]+d*eye[2]+e>=0n)continue;
  const span=scanFace(face,edges);if(!span)continue;const hides=a*point[0]+b*point[1]+d*point[2]+e>=0n?255:0;
  for(let y=Math.max(0,span.minY);y<=Math.min(HEIGHT-1,span.maxY);y++){const left=Math.max(0,span.left[y]),right=Math.min(WIDTH-1,span.right[y]);if(left<=right)mask.fill(hides,y*WIDTH+left,y*WIDTH+right+1);}
 }
 return {camera,spot:at,mask};
}
function step(input,state,fighters,options){if(input?.vertices&&fighters)return advance(input,state,fighters,options);return renderScene(decode(input),input,state);}
function render(input,options){return step(input,options).pixels;}
function rgba(pixels){const out=new Uint8ClampedArray(pixels.length*4);for(let i=0;i<pixels.length;i++){const v=pixels[i];out[i*4]=trunc((v&31)*255/31);out[i*4+1]=trunc((v>>5&31)*255/31);out[i*4+2]=trunc((v>>10&31)*255/31);out[i*4+3]=255;}return out;}
const api={WIDTH,HEIGHT,decode,boardView,createState,advance,camera,viewTransform,orderFaces,screenEdge,scanFace,clippedEdge,renderScene,step,render,rgba,drawSprite,rasterFlat,rasterFloor,rasterWall,drawSky};
globalThis.KINativeStage3DPort=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})();
