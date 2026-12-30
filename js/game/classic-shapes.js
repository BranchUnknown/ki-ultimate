// Fighter Shapes / Plain Stage (Developer > Gameplay Tools > Experimental) and Fighter Silhouettes (Settings > Accessibility) in the classic arcade games (js/game/arcade.js), read from
// the emulated board each frame, drawn over the 320 x 240 picture.
// Board layout (the native engine's actors mirror it, see test/native-hitboxes.js):
// - objects: 32 x 0x100 bytes from KI1 8808BC00 / KI2 887FC0B0 (fighters are objects 0 and 1); +0 type (0x12 projectile),
//   +4 / +8 / +0C x / z / y (24.8), +24 facing (bit 2 = facing left), +46 hit-stop, +2C act flags (bit 3 guarding),
//   +1E current move id (0 when no move), +68 / +6C render position on the screen (16.16 pixels), +70 render scale
//   (4.12; 0x1000 on a flat stage), +AC the record of the fighter's body box (a pointer into the pool).
// - attack records: 32 x 12 bytes from KI1 88089A48 / KI2 887F9360 (+0 object, +1 owner, +2 life, +4 corners), the
//   format KINativeHitboxes keeps (ClearOwnAttacks KI1 88005430 / KI2 88008A6C index objects by (object - base) >> 8).
// - hurt shapes: the ROM table KI1 88033D18 / KI2 8802FEFC, as KINative's hurtShape.
// Colours, flashes and the whole-move attack area follow drawShapeView in native-test.js. The attack area runs the move
// once in a scratch native world (the native moves are the board's own scripts).
(function(){
'use strict';
const BOARD={1:{objects:0x8808BC00,pool:0x88089A48,hurt:0x88033D18,stage:0x8808623A},2:{objects:0x887FC0B0,pool:0x887F9360,hurt:0x8802FEFC,stage:0x887F5706}};
const BODY=[[.05,.15,.75],[1,.1,.1]],STRENGTH=[[.45,.85,1],[1,.92,.1],[1,.3,.55]],UNKNOWN=[1,1,1],EDGE=[1,1,1,1],GREEN=[.1,1,.25,1],ORANGE=[1,.5,0,1];
const BLANK=0x8000,FLASH=18,PAIRS=[9,18,36],HUD=26,X0=240,K=4.5;   // the picture is drawn at 240,0 at 4.5 x (Arcade.draw)
const strengthOf=mask=>{for(let n=2;n>=0;n--)if(mask&PAIRS[n])return n;return null;};
class ClassicShapes{
 constructor(arcade){this.arcade=arcade;this.game=arcade.game;this.b=BOARD[arcade.game];this.flash=[null,null];this.hitStop=[0,0];this.pressed=[[],[]];this.moveSeen=[0,0];this.moveStrength=[null,null];
  this.defs=new Map();this.areas=new Map();this.strengths=new Map();
  KINativeFighterData.program(this.game).then(image=>{this.image=image;}).catch(()=>{});this.hooks();}
 get m(){return this.arcade.board?.m;}
 def(type){if(!this.image||type<1||type>11)return null;if(!this.defs.has(type)){let d=null;try{d=this.image.fighter(type);}catch{}this.defs.set(type,d);}return this.defs.get(type);}
 // a board object as a native-actor-shaped reader (+AC turned into the pool slot + 1, as the native actor keeps it)
 actor(index){const m=this.m,base=this.b.objects+index*0x100,b=this.b;
  return {index,base,read:(off,n=1)=>{if(off===0xAC&&n===4){const p=m.rd32(base+0xAC)>>>0,slot=(p-b.pool)/12;return Number.isInteger(slot)&&slot>=0&&slot<32?slot+1:0;}
   return n===4?m.rd32(base+off):n===2?m.rd16(base+off):m.rd8(base+off);},
   definition:{game:this.game,hurtShape:i=>{const p=m.rd32(b.hurt+m.rd8(base)*4)+i*9,out=new Uint8Array(9);for(let k=0;k<9;k++)out[k]=m.rd8(p+k);return out;}}};}
 fighting(){const m=this.m;if(!m)return false;const o=this.b.objects;
  for(let i=0;i<2;i++){const t=m.rd8(o+i*0x100);if(t<1||t>11||!m.rd32(o+i*0x100+0x70))return false;}
  return m.rd16(o+0x54)>0||m.rd16(o+0x154)>0;}
 // per frame (Arcade.step after the board frame): hit flashes and the button strength of each fighter's move
 step(inputs){if(!this.fighting())return;const m=this.m,t=this.arcade.t;
  for(let i=0;i<2;i++){const a=this.b.objects+i*0x100,stop=m.rd8(a+0x46);
   if(stop>this.hitStop[i])this.flash[i]={until:t+FLASH,blocked:!!(m.rd8(a+0x2C)&8)};this.hitStop[i]=stop;
   const recent=this.pressed[i];recent.push(inputs?.[i]||0);if(recent.length>8)recent.shift();
   const move=m.rd8(a+0x1E);if(move!==this.moveSeen[i]){this.moveSeen[i]=move;this.moveStrength[i]=move?this.strengthFor(m.rd8(a),move,recent):null;}}}
 // the move's strength from the fighter's command list when every command for it uses one strength; otherwise the
 // strongest attack button the player pressed in the last 8 frames (a CPU's mixed-strength move stays white)
 strengthFor(type,move,recent){const key=type+':'+move;
  if(!this.strengths.has(key)){let found=new Set();const d=this.def(type);
   if(d)for(let stance=0;stance<4;stance++){let list;try{list=new KINativeInputs(d).list(stance);}catch{break;}
    for(const entry of list)for(const motion of entry.motions)if(!motion.unavailable&&motion.move===move){const s=strengthOf(entry.mask);if(s!==null)found.add(s);}}
   this.strengths.set(key,found.size===1?[...found][0]:null);}
  const known=this.strengths.get(key);if(known!==null)return known;
  const mask=recent.reduce((n,w)=>n|w,0);return strengthOf(mask);}
 // the move id (+1E) stays set after the move ends: it is running while the drawn animation (+1C) is the move's own
 inMove(a){const move=a.read(0x1E),d=this.def(a.read(0));if(!move||!d)return false;try{return a.read(0x1C)===d.move(move).animation;}catch{return false;}}
 // every attack box the move makes over its animation (native scratch world), in the fighter's own frame
 area(type,move){if(!move)return null;const key=type+':'+move;if(this.areas.has(key))return this.areas.get(key);const d=this.def(type);if(!d)return null;
  let area=null;
  try{const w=new KINativeWorld([d,d],{training:true}),me=w.actors[0];w.pool.bytes.fill(0);w.actors[1].write(4,4,400*256);const seen=new Map();let flip=!!(me.read(0x24)&4);
   const current=()=>this.game===2?me.read(-0x180):me.read(0x1E);
   const animation=d.move(move).animation;
   if(w.runMove(0,move))for(let f=0;f<240;f++){w.step([0,0]);if(f>2&&(current()!==move||me.read(0x1C)!==animation))break;flip=!!(me.read(0x24)&4);
    for(const polygon of KINativeCollision.overlayShapes(w.pool,me,0,1<<30).hit)seen.set(JSON.stringify(polygon),polygon);}
   if(seen.size)area={polygons:[...seen.values()],flip};}catch{area=null;}
  this.areas.set(key,area);return area;}
 draw(gl,[left,top,width,height],cropX,cropY){
  const A=globalThis.KIAccess;if(A?.silhouettes){this.hud(false);return;}   // Fighter Silhouettes: painted on the board itself (hooks()), in place of any shapes
  const plain=!!A?.plainStage,mode=plain&&A.shapes==='off'?'blocks':A?.shapes,on=!!mode&&mode!=='off'&&this.fighting();
  this.hud(on&&plain);if(!on)return;
  const m=this.m,app=this.arcade.app,t=this.arcade.t,solid=mode==='blocks',alpha=solid?1:.55,blink=((t/3)|0)%2===0||app.reduceFlashing;
  gl.mode(false);
  // Plain Stage clears the stage on the board (hooks()); Blocks alone dims the picture under the HUD (its fighters are
  // already left out by the board's blitter)
  if(!plain&&solid)gl.rect(X0,HUD*K,320*K,(240-HUD)*K,[0,0,0,.72]);
  if(plain)this.drawGuides(gl);
  const mapX=x=>left+((x-X0)/(320*K)-cropX)*width/(1-2*cropX);
  const mapY=y=>top+(y/(240*K)-cropY)*height/(1-2*cropY);
  const clip=Math.max(0,mapY(HUD*K));
  const fill=(points,color)=>{const ys=points.map(p=>p[1]),top=Math.max(clip,Math.floor(Math.min(...ys))),bottom=Math.ceil(Math.max(...ys));
   for(let y=top;y<bottom;y+=2){const c=y+1;let lo=Infinity,hi=-Infinity;
    for(let k=0;k<points.length;k++){const [x0,y0]=points[k],[x1,y1]=points[(k+1)%points.length];if((y0<=c&&y1>c)||(y1<=c&&y0>c)){const x=x0+(c-y0)*(x1-x0)/(y1-y0);lo=Math.min(lo,x);hi=Math.max(hi,x);}}
    if(hi>lo)gl.rect(Math.max(X0,lo),y,Math.min(X0+320*K,hi)-Math.max(X0,lo),2,[...color,alpha]);}};
  const edgeIn=(points,width,tint)=>{for(let k=0;k<points.length;k++){const [x,y]=points[k],[ex,ey]=points[(k+1)%points.length],dx=ex-x,dy=ey-y,length=Math.hypot(dx,dy);if(!length)continue;
   gl.draw(gl.white,x,y-width/2,length,width,{tint,rotation:Math.atan2(dy,dx),pivotX:x,pivotY:y,add:false});}},edge=(points,width)=>edgeIn(points,width,EDGE);
  const pool={bytes:new Uint8Array(384)};for(let k=0;k<384;k++)pool.bytes[k]=m.rd8(this.b.pool+k);
  const f=[this.actor(0),this.actor(1)],dx=((f[1].read(4,4)-f[0].read(4,4))|0)>>8,dz=((f[1].read(8,4)-f[0].read(8,4))|0)>>8,distance=Math.round(Math.hypot(dx,dz))*256;
  const attacks=[];
  for(let index=0;index<32;index++){const a=index<2?f[index]:this.actor(index),type=a.read(0);if(!type)continue;
   if(index>=2&&!pool.bytes.some((v,k)=>k%12===0&&v===index&&pool.bytes[k+2]))continue;
   let boxes;try{boxes=KINativeCollision.overlayShapes(pool,a,index,distance);}catch{continue;}
   const scale=(a.read(0x70,4)|0)/4096||1,o={x:X0+(a.read(0x68,4)|0)/65536*K,y:(a.read(0x6C,4)|0)/65536*K,s:scale*K};
   const screen=polygon=>polygon.map(([x,y])=>[mapX(o.x+x*o.s),mapY(o.y-y*o.s)]);
   const owner=index<2?index:pool.bytes.find((v,k)=>k%12===1&&pool.bytes[k-1]===index);
   const s=owner===0||owner===1?this.moveStrength[owner]:null,color=STRENGTH[s]||UNKNOWN;
   if(index<2){const area=this.inMove(a)?this.area(type,a.read(0x1E)):null,flip=!!(a.read(0x24)&4);
    if(area)for(const polygon of area.polygons)attacks.push([screen(flip===area.flip?polygon:polygon.map(([x,y])=>[-x,y])),color,boxes.hit.length>0]);
    const flash=this.flash[index],left=flash?flash.until-t:0,lit=left>0&&left<=FLASH&&(app.reduceFlashing||((FLASH-left)/3|0)%2===0);
    if(boxes.hurt[0]){const p=screen(boxes.hurt[0]);fill(p,lit?(flash.blocked?[1,1,1]:[1,.55,0]):BODY[index]);edge(p,3);}}
   for(const polygon of boxes.hit)attacks.push([screen(polygon),color,true]);}
  for(const [p,color,live] of attacks){fill(p,color);if(live&&blink)edgeIn(p,6,GREEN);else edge(p,live?3:5);}
 }
 // Plain Stage keeps the arcade's own HUD (only the stage, props and fighter sprites are cleared: hooks()), and adds
 // what the arcade HUD lacks: KI1 breaker pips (+BB: 3, Spinal 5; Eyedol none) and KI2 Spinal's skulls (+F3, 6), just
 // below the HUD at each bar's outer end.
 hud(show){
  if(!show){if(this.hudEl)this.hudEl.hidden=true;return;}
  const m=this.m,g=this.game,o=this.b.objects;
  if(!this.hudEl||!this.hudEl.isConnected){this.hudEl=document.createElement('div');this.hudEl.className='classic-hud';this.hudEl.setAttribute('aria-hidden','true');
   this.pips=[0,1].map(i=>this.hudEl.appendChild(Object.assign(document.createElement('div'),{className:'classic-hud-pips side'+i})));this.arcade.app.ui.append(this.hudEl);}
  this.hudEl.hidden=false;
  const at=(el,x,y,w,h)=>Object.assign(el.style,{left:(X0+x*K)+'px',top:(y*K)+'px',width:(w*K)+'px',height:(h*K)+'px'});
  for(let i=0;i<2;i++){const a=o+i*0x100,self=m.rd8(a+0xBC)||m.rd8(a),spinal=self===3,box=this.pips[i];
   const pip=g===1?(self===11?null:{count:m.rd8(a+0xBB),max:spinal?5:3}):spinal?{count:m.rd8(a+0xF3),max:6}:null;
   box.hidden=!pip;if(!pip)continue;
   box.className='classic-hud-pips side'+i+' ki'+g+(spinal?' skulls':'');if(g===1)at(box,i?216:24,23,80,7);else at(box,i?243:20,33,57,6);
   const key=pip.count+'/'+pip.max;if(box.dataset.key!==key){box.dataset.key=key;box.innerHTML=Array.from({length:pip.max},(_,n)=>'<b class="'+(n<pip.count?'on':'')+'"></b>').join('');}}
 }
 // Plain Stage / Blocks on the board itself (installed once per board): at the start of DrawActors the frame being drawn
 // is cleared to black (Plain Stage: the stage background and its scroll layers are already in it), and the blitter
 // skips the fighters' sprites and shadows (Blocks or Plain Stage) and the stage props' (Plain Stage). Projectiles,
 // hit sparks, blood, particles and the HUD still draw.
 // - sprites: KI1 88001B90 / KI2 880032F4 take the object in fp and blit it (return 88001DD4 for its glow layer, 88001E68 for its body / 8800331C);
 // - shadows: DrawActors' own blit (return KI1 880019E0, object at 88087278 / KI2 88002B48, object at 887F676C);
 // - stage props: the object types in the stage's spawn list (KI1 8800E848 / KI2 88016FB8, 20-byte entries from
 //   slot 2, as native-stage-actors-ki1/2.js decode them);
 // - KI2 ambient particles: DrawActors' particle pass (return 88003CA0, particle at 887F676C), types 7 and 10-16;
 // - Fighter Silhouettes: the stage goes as in Plain Stage, and each fighter's own sprite is blitted onto a blank picture
 //   first; every pixel it drew then takes that player's color (paintSilhouette). Its glow layer is left out, as in
 //   Ultimate fights. Comes before Fighter Shapes and Plain Stage when more than one is on.
 // - the frame being drawn: the buffer the display flag (KI1 88086200 / KI2 887F56C0) bit 0 selects.
 hooks(){
  const m=this.m;if(!m)return;const installed=!!m.kiClassicShapes;m.kiClassicShapes=this;   // the hooks follow the board's current owner
  const H=this.game===1?{draw:0x880017E4,blit:0x880107A8,sprite:0x88001B90,spriteRA:[0x88001DD4,0x88001E68],bodyRA:0x88001E68,shadowRA:0x880019E0,shadowObj:0x88087278,flag:0x88086200,props:0x8800E848}
   :{draw:0x880028D4,blit:0x88017BC8,sprite:0x880032F4,spriteRA:[0x8800331C],bodyRA:0x8800331C,shadowRA:0x88002B48,shadowObj:0x887F676C,flag:0x887F56C0,props:0x88016FB8,particleRA:0x88003CA0};
  this.H=H;if(installed)return;
  const hook=(addr,fn)=>{const i=(addr-m.base)>>>2,original=m.T[i];if(typeof original!=='function')return;m.T[i]=()=>fn(original);};
  let drawing=0,painting=null;
  const own=()=>m.kiClassicShapes,hide=obj=>{const me=own(),s=me.layers;if(!s)return false;const index=(obj-me.b.objects)/0x100;if(!Number.isInteger(index)||index<0||index>=40)return false;
   if(index<2)return s.fighters;return s.plain&&me.propTypes().has(m.rd8(obj));};
  hook(H.draw,original=>{const me=own();me.layers=me.disposed?null:me.layerState();if(me.layers?.plain){const base=(0x30000+(m.rd8(H.flag)&1)*0x28000)>>1;m.r_16.fill(0,base,base+76800);}return original();});
  hook(H.sprite,original=>{drawing=m.rl[30]>>>0;return original();});
  hook(H.blit,original=>{const ra=m.rl[31]>>>0;
   if(H.spriteRA.includes(ra)){
    if(hide(drawing))return m.rl[31]|0;
    const me=own(),side=me.layers?.silhouettes?(drawing-me.b.objects)/0x100:-1;
    if(side===0||side===1){if(ra!==H.bodyRA)return m.rl[31]|0;painting=me.beginSilhouette(side);}
   }
   if(ra===H.shadowRA&&(hide(m.rd32(H.shadowObj)>>>0)||own().layers?.silhouettes))return m.rl[31]|0;
   // KI2 ambient stage particles (weather, embers, drips: pool 887FA898 types 7 and 10-16, native-stage-particles-ki2.js)
   // go with the stage; projectile trails and impact particles stay
   if(ra===H.particleRA&&own().layers?.plain){const t=m.rd8(m.rd32(H.shadowObj)>>>0);if(t===7||(t>=10&&t<=16))return m.rl[31]|0;}
   return original();});
  // back from a fighter's sprite blit
  hook(H.bodyRA,original=>{if(painting){const p=painting;painting=null;own().paintSilhouette(p);}return original();});
 }
 // the picture so far is set aside and blanked with a value no 15-bit colour has, so what the sprite covers can be told apart
 beginSilhouette(side){const m=this.m,base=(0x30000+(m.rd8(this.H.flag)&1)*0x28000)>>1,saved=this.saved||=new Uint16Array(76800);
  saved.set(m.r_16.subarray(base,base+76800));m.r_16.fill(BLANK,base,base+76800);return {side,base};}
 paintSilhouette({side,base}){const r=this.m.r_16,saved=this.saved,[red,green,blue]=KIAccess.silhouetteColor(side)[2].map(v=>Math.round(v*31)),color=red|green<<5|blue<<10;
  for(let i=0;i<76800;i++)r[base+i]=r[base+i]===BLANK?saved[i]:color;}
 layerState(){const A=globalThis.KIAccess,plain=!!A?.plainStage;if(!this.fighting())return null;if(A?.silhouettes)return {plain:true,fighters:false,silhouettes:true};return {plain,fighters:plain||A?.shapes==='blocks'};}
 propTypes(){const m=this.m,n=m.rd8(this.b.stage);if(this.propStage===n)return this.props;this.propStage=n;this.props=new Set();
  try{const list=m.rd32(this.H.props+n*4),count=m.rd32(list+4);if(count<64)for(let slot=2;slot<count;slot++){const t=m.rd8(list+8+slot*20)&127;if(t>11&&t!==0x12)this.props.add(t);}}catch{}
  return this.props;}
 dispose(){this.disposed=true;this.hudEl?.remove();this.hudEl=null;}
 // Plain Stage guides, as drawStageGuides in native-test.js: walls (yellow), the floor (grey) and knock-off areas
 // (orange). World points are placed on the screen along the line through both fighters, perspective-correct from
 // their render scales (exact on flat stages; on 3D stages, along the fighters' line).
 drawGuides(gl){
  const m=this.m,o=this.b.objects,n=m.rd8(this.b.stage),def=(globalThis.KINativeStageCatalog||[]).find(d=>d.id==='ki'+this.game+':'+n);if(!def)return;
  const F=[0,1].map(i=>{const a=o+i*0x100,s=(m.rd32(a+0x70)|0)/4096||1;return {x:m.rd32(a+4)|0,u:(m.rd32(a+0x68)|0)/65536,v:(m.rd32(a+0x6C)|0)/65536+((m.rd32(a+0x0C)|0)/256)*s,s};});
  const span=F[1].x-F[0].x;
  // world x -> screen point on the floor (perspective-correct between the fighters: u * depth is linear along the line)
  const at=x=>{if(Math.abs(span)<8*256){const s=F[0].s;return {x:X0+(F[0].u+(x-F[0].x)/256*s)*K,y:F[0].v*K,s};}
   const q=(x-F[0].x)/span,z0=1/F[0].s,z1=1/F[1].s,z=z0+(z1-z0)*q;if(z<=0.05)return null;
   return {x:X0+((F[0].u*z0)*(1-q)+(F[1].u*z1)*q)/z*K,y:((F[0].v*z0)*(1-q)+(F[1].v*z1)*q)/z*K,s:1/z};};
  let walls=null;const p=def.camera;
  if(def.walls)walls=[def.walls[0]*256,def.walls[1]*256];else if(p)walls=[(p.min-p.edge)*256,(p.max+p.edge)*256];   // flat stages: arena coordinates
  const ground=(x0,x1,color)=>{const steps=24;let prev=null;for(let k=0;k<=steps;k++){const q=at(x0+(x1-x0)*k/steps);if(!q){prev=null;continue;}const pt=[q.x,q.y];
   if(prev){const dx=pt[0]-prev[0],dy=pt[1]-prev[1],len=Math.hypot(dx,dy);if(len)gl.draw(gl.white,prev[0],prev[1]-4,len,8,{tint:color,rotation:Math.atan2(dy,dx),pivotX:prev[0],pivotY:prev[1],add:false});}prev=pt;}};
  if(walls)ground(walls[0],walls[1],[.35,.35,.4,1]);
  const MIN=32*256,far=0x30000,zone=(lo,hi)=>{if(walls){if(lo>=walls[1]){lo=walls[1]-64*256;hi=walls[1];}else if(hi<=walls[0]){lo=walls[0];hi=walls[0]+64*256;}else{lo=Math.max(lo,walls[0]);hi=Math.min(hi,walls[1]);}
   if(hi-lo<MIN){if(lo<=walls[0])hi=walls[0]+MIN;else if(hi>=walls[1])lo=walls[1]-MIN;else{const c=(lo+hi)/2;lo=c-MIN/2;hi=c+MIN/2;}}}ground(lo,hi,ORANGE);};
  const d=this.ringOut(n);
  if(d){if(d.boundary){zone(d.boundary.x[0]-far,d.boundary.x[0]);zone(d.boundary.x[1],d.boundary.x[1]+far);}
   else if(d.kind===5)zone(-0x14000,0x14000);
   // a KI2 zone is in arena coordinates, which a flat stage's board x already is; a 3D stage's x is centred
   else if(d.zone?.timer){const c=def.walls&&p?KINativeCamera.origin(p):0;zone(d.zone.min-c,d.zone.max-c);}}
  if(walls)for(const x of walls){const b=at(x);if(!b)continue;const top=Math.max(HUD*K,b.y-200*b.s*K);if(b.y>top)gl.rect(b.x-5,top,10,b.y-top,[1,.9,0,1]);}   // stops under the arcade HUD
 }
 ringOut(n){if(!this.image)return null;if(this.ringStage===n)return this.ringData;this.ringStage=n;this.ringData=null;const box={};
  try{if(this.game===2)KINativeRingOutWorldKI2.configure(box,this.image,n);else KINativeRingOutWorldKI1.configure(box,this.image,n);}catch{}
  this.ringData=box.ringOutData||box.ringOutDataKI1||null;return this.ringData;}
}
globalThis.KIClassicShapes=ClassicShapes;
})();
