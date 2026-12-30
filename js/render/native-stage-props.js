// Stage props: KI2 crates, crew, barrels, walls, candelabra... (js/engine/native-stage-actors-ki2.js) and KI1's gym
// sprites, signs and blimp (native-stage-actors-ki1.js; Codex), driven by the fighters and drawn with their 1x art
// (ki-arcade/out/art/kinst{,2}/stage_actors/NN: meta.json + textures.kipack, tools/stage-actors-*art.js,
// tools/pack-stage-actors.js). KI1 projects its flat-stage actors the same way (checked on two TJ gym snapshots:
// exact screen x / y for fighters and props with the 3.0 floor offset and camera y 35400).
// Positions: the arcade projects every actor through the stage rig (8801C054) even on flat stages, so a prop's screen
// place depends on its depth z. Each prop is projected with that rig and placed relative to the fighters' lane (z 10C00),
// which the native flat camera draws linearly: native = lane point + (prop - lane point) / lane slope. Sizes are the
// prop's own scale (+58, 1000 = 1; the arcade's +70 is 1000 for these). Props behind the lane draw before the fighters,
// the others after. Arcade x = native x + the stage origin (KINativeCamera.origin).
// KI2 stage 1 (jungle) also runs the ambient particle pool (native-stage-particles-ki2.js, Codex): the falling leaves /
// drips (types 12 / 13) and the props' impact smoke / debris (10 / 11), with its index art
// (ki-arcade/out/art/kinst2/stage_particles/stage-01-*): additive frames through the ramp atlas, normal ones coloured
// with palette 78 at load. Their size comes from the projected inverse depth (scaleX / 2048: about 2 for the jungle
// types, 0.5 for impact smoke at the lane).
(function(){
'use strict';
const LANE=0x10C00,cache=new WeakMap();
// projection constants (KI2 88032020.. / 88031D60; KI1 88035DE0.. / 880354F8): the same float projection in both games
function constants(image){
 const v=new DataView(image.bytes.buffer,image.bytes.byteOffset,image.bytes.byteLength),f=a=>v.getFloat32(a-0x88000000,true);
 if(image.game===1)return {unit:f(0x88035e08),trig:Array.from({length:10},(_,i)=>f(0x88035de0+i*4)),centre:[f(0x88035e0c),f(0x88035e10)],near:f(0x88035e28),limit:f(0x88035e24),scale:f(0x880354f8)};
 return {unit:f(0x88032048),trig:[0x88032020,0x88032024,0x88032028,0x8803202c,0x88032030,0x88032034,0x88032038,0x8803203c,0x88032040,0x88032044].map(f),centre:[f(0x8803204c),f(0x88032050)],near:f(0x88032068),limit:f(0x88032064),scale:f(0x88031d60)};
}
const MODULE={1:()=>globalThis.KINativeStageActorsKI1,2:()=>globalThis.KINativeStageActorsKI2},PROPS={1:[0,1],2:[0,1,3,4,11,12,15]};
class StageProps {
 static fighterContact(actor,index,pool){
  if(actor.definition.game===2){const attack=actor.read(-0x1B4),wallImpact=actor.propImpactGame===1&&attack===2&&(actor.read(0x98,4)||(actor.read(0x0C,4)|0)>0)&&(actor.read(0x84,2)||actor.read(0x7E,2)||actor.read(0x28,2));return {attack,active:actor.read(-0x1B0),...(wallImpact?{wallImpact:true}:{})};}
  // KI2 uses a generic strike/body contact shape, plus a live melee flag.
  // KI1 supplies the same situations through its shared attack pool and reaction flags.
  let active=actor.propContactActive??0;
  if(actor.propContactActive===undefined&&pool)for(let n=0;n<32;n++){const p=n*12;if(pool.bytes[p]===index&&pool.bytes[p+1]===index&&pool.bytes[p+2]){active=pool.bytes[p+2];break;}}
  const reacting=!!(actor.read(0x2C)&16),airborne=!!actor.read(0x98,4)||(actor.read(0x0C,4)|0)>0;
  // KI1 launch records often carry slower, longer-lived horizontal recoil than
  // KI2's wall gate (>4 units/frame). A launched KI1 body reaching the wall is
  // still an impact; map that situation without modifying fighter velocity.
  const wallImpact=reacting&&airborne&&!!(actor.read(0x84,2)||actor.read(0x7E,2)||actor.read(0x28,2));
  return {attack:reacting?2:active?1:0,active,...(wallImpact?{wallImpact:true}:{})};
 }
 // Flat-stage actor +01 selects a fixed 1000 sprite depth. Position still
 // projects at its own world z (KI1 88000ED0; KI2 88001E58..880020D0).
 static spriteDepth(game,e,raw){return (game===1?e.mode:e.projectionMode)?4096:raw>>9;}
 // custom (optional): a custom stage hosting this KI2 stage's objects (KICustomStages destructibles): {items:[{slot,x,y,z,sprite}],
 // root, propZoom}. Only the chosen slots stay alive, moved by their offsets; the donor's weather and arena changes are not used.
 constructor(app,definition,image,custom=null){
  this.app=app;this.definition=definition;this.custom=custom;this.n=definition.n;this.game=definition.game;this.module=MODULE[this.game]();
  let entry=cache.get(image);if(!entry){entry={data:this.module.decode(image),constants:constants(image)};cache.set(image,entry);}
  this.data=entry.data;this.constants=entry.constants;
  // shake patterns (88030D0C: pointers to signed screen-pixel offsets, ending on two zeros), KI2
  if(this.game===2&&!entry.shakes){const v=new DataView(image.bytes.buffer,image.bytes.byteOffset,image.bytes.byteLength),u32=a=>v.getUint32(a-0x88000000,true),i8=a=>v.getInt8(a-0x88000000);entry.shakes=[];
   for(let k=0;k<16;k++){const ptr=u32(0x88030d0c+k*4),list=[];if(ptr<0x88000000||ptr>=0x88000000+image.bytes.length-64){entry.shakes.push(list);continue;}for(let i=0;i<64;i++){const b=i8(ptr+i);list.push(b);if(i&&!b&&!list[i-1])break;}entry.shakes.push(list);}}
  this.shakes=entry.shakes;this.baseDefinition=definition;
  // type 2C lamps' light beam colours (js/engine/native-lamp-beam-ki2.js, 8803196C)
  if(this.game===2&&globalThis.KINativeLampBeamKI2){entry.beam||=KINativeLampBeamKI2.table(image);this.beamColours=entry.beam;}
  if(this.game===2&&globalThis.KINativeStageParticlesKI2){entry.particles||=KINativeStageParticlesKI2.decode(image);entry.atlas||=KINativeAdditive.atlas(image);this.particleData=entry.particles;this.atlas=entry.atlas;}this.dir='arcade/art/'+(this.game===1?'kinst':'kinst2')+'/stage_actors/'+String(this.n).padStart(2,'0');
  this.reset();
 }
 static has(definition){return !!definition&&!definition.stage3d&&!!PROPS[definition.game]?.includes(definition.n)&&!!MODULE[definition.game]();}
 reset(){if(this.baseDefinition)this.definition=this.baseDefinition;this.opened=false;this.shake=null;this.state=this.module.create(this.n,{data:this.data});this.list=[];this.clock=0;if(this.particleData)this.particles=KINativeStageParticlesKI2.create(this.n,{data:this.particleData});if(globalThis.KINativeStageDrawOrderKI2)this.queue=KINativeStageDrawOrderKI2.initialQueue(this.game===1?32:40);this.groups=null;
  this.weather=!this.custom&&this.game===2&&[1,3,12].includes(this.n)&&globalThis.KINativeWeatherKI2?KINativeWeatherKI2.create(this.n):null;
  if(this.custom)this.applyCustom();
  // Ultimate fix: the Jungle's right-hand hanging branch (slot 9, chunk 12) hangs 6 units lower
  // than its twin (slot 10, y 160), so its art's chopped-off stem can show at the top of the screen. Raise it 8 units.
  else if(this.game===2&&this.n===1){const P=this.module,branch=this.state.actors.find(a=>a.slot===9&&P.read(a,0)===0x23);if(branch)P.write(branch,12,4,((P.read(branch,12,4)|0)+8*256)|0);}this.weatherCenter=null;this.weatherPending=null;this.weatherDirty=true;this.particlePresentation=this.weather&&this.particleData?KINativeStageParticlesKI2.create(this.n,{data:this.particleData}):null;
 }
 async load(){
  const r=await fetch(this.dir+'/meta.json');if(!r.ok)throw Error('Stage prop art missing: '+this.dir);
  const meta=await r.json();this.frames=new Map();this.counts=new Map();
  for(const c of meta.chunks)this.counts.set(c.id+':'+c.blend,c.count);
  for(const f of meta.frames)this.frames.set(f.chunk+':'+f.frame+':'+f.palette+':'+f.blend,f);
  // ramped additive frames are drawn from their index art through the ramp atlas (draw), so that art is resident too
  this.lease=await this.app.tex.preload(meta.frames.filter(f=>!f.empty).flatMap(f=>[f.file,f.blend==='add'?f.indexFile:null]).filter(Boolean).map(file=>this.dir+'/'+file),{concurrency:8});
  if(this.particleData)await this.loadParticles();
  if(this.custom){const files=[...new Set(this.custom.items.filter(i=>i.sprite).map(i=>i.sprite.url||this.custom.root+i.sprite.file))];this.spriteLease=files.length?await this.app.tex.preload(files):null;}
  if(this.weather){this.weatherImage=new ImageData(320,240);this.weatherTexture=this.app.gl.texture(this.weatherImage);}
  return this;
 }
 // the stage's particle banks (stage_particles/stage-NN-normal / -add, Codex's revision-3 export with all palettes):
 // additive frames are index art drawn through the ramp atlas; normal frames keep their palette-index image and are
 // coloured per palette on first use
 async loadParticles(){
  const base='arcade/art/kinst2/stage_particles/',gl=this.app.gl,nn=String(this.n).padStart(2,'0');
  const root=await (await fetch(base+'meta.revision3.json')).json();this.palettes=root.palettes||{};this.particleFrames=new Map();this.coloured=new Map();
  this.particleTextures=this.particleTextures||[];this.rampTexture(gl);
  for(const bank of ['stage-'+nn+'-add','stage-'+nn+'-normal',...(this.n===0?['stage-00-special','boot']:[])]){
   const r=await fetch(base+bank+'/meta.json');if(!r.ok)continue;const meta=await r.json();
   for(const g of meta.frames){if(g.empty||!g.file)continue;const url=base+bank+'/'+g.file,key=(bank==='boot'?'boot:':'')+g.chunk+':'+g.frame;if(this.particleFrames.has(key))continue;
    if(meta.blend==='add'){this.particleFrames.set(key,{g,url,add:true});continue;}
    this.particleFrames.set(key,{g,url,add:false,palette:meta.palette});}
  }
  this.particleLease=await this.app.tex.preload([...this.particleFrames.values()].map(f=>f.url),{concurrency:8,upload:false});
  for(const [key,f]of this.particleFrames){
   if(f.add)continue;
   const bitmap=this.app.tex.map.get(f.url)?.bitmap;
   if(!bitmap){this.particleFrames.delete(key);continue;}
   const c=new OffscreenCanvas(bitmap.width,bitmap.height),x=c.getContext('2d');x.drawImage(bitmap,0,0);
   f.index=x.getImageData(0,0,bitmap.width,bitmap.height);
  }
 }
 colouredFrame(f,palette){
  const pal=this.palettes[palette]||this.palettes[f.palette]||this.palettes['78'];const key=f.g.chunk+':'+f.g.frame+':'+palette;let tex=this.coloured.get(key);if(tex)return tex;
  const img=new ImageData(new Uint8ClampedArray(f.index.data),f.index.width,f.index.height),d=img.data;
  for(let i=0;i<d.length;i+=4){const v=pal?.[d[i]>>1]||0;d[i]=(v&31)*255/31;d[i+1]=((v>>5)&31)*255/31;d[i+2]=((v>>10)&31)*255/31;}
  tex=this.app.gl.texture(img);tex.w=f.g.w;tex.h=f.g.h;this.coloured.set(key,tex);this.particleTextures.push(tex);return tex;
 }
 release(){this.lease?.release();this.lease=null;this.spriteLease?.release();this.spriteLease=null;this.particleLease?.release();this.particleLease=null;for(const t of this.particleTextures||[])this.app.gl.free(t);this.particleTextures=[];this.rampTex=null;this.rampIndex=null;if(this.weatherTexture)this.app.gl.free(this.weatherTexture);this.weatherTexture=null;}
 // one simulation frame: the fighters in arcade units (x + origin, lane z), sounds to the caller's audio queue
 step(actors,options={}){
  const origin=KINativeCamera.origin(this.definition.camera),view=options.view;
  // KI1 (signs, blimp, gym sprites): no fighter contact; the signs pick their frame from their own screen x
  if(this.game===1){const screenX={};if(view)for(const a of this.state.actors){const r=this.module.read;screenX[a.slot]=Math.round(this.screen(view,r(a,4,4)|0,r(a,8,4)|0,r(a,12,4)|0).sx*65536);}
   const result=this.module.step(this.state,{screenX});this.list=result.drawList;this.updateQueue(actors,options);return result.events;}
  // Screen-space contact flags read +68/+6A as 16.16 projection results,
  // not the 24.8 world x left there by actor allocation. Use the same rig as draw.
  if(view)for(const prop of this.state.actors){const P=KINativeStageActorsKI2;if(!P.read(prop,0))continue;const p=this.screen(view,P.read(prop,4,4)|0,P.read(prop,8,4)|0,P.read(prop,12,4)|0);P.write(prop,0x68,4,Math.round(p.sx*65536));P.write(prop,0x6C,4,Math.round(p.sy*65536));}
  const fighters=[0,1].map(i=>{const a=actors[i],s16=n=>n<<16>>16,s8=n=>n<<24>>24,x=(a.read(4,4)|0)+origin,y=a.read(0x0C,4)|0;
   return {x,y,screenX:view?((this.custom?undefined:view.project?.(i)?.screenX)??Math.round(this.screen(view,x,LANE+(a.read(8,4)|0),y).sx*65536)):0,height:a.read(0x98,4)|0,vy:a.read(0x10,4)|0,speed:s16(a.read(0x84,2)),facing:s8(a.read(0x24)),...StageProps.fighterContact(a,i,options.hitboxes)};});
  const gameplay=actors.slice(2).flatMap((a,i)=>a?.read(0)?[{slot:i+2,nativeIndex:i+2,read:(o,n)=>a.read(o,n)}]:[]);
  const result=KINativeStageActorsKI2.step(this.state,{fighters,occupiedSlots:new Set(gameplay.map(a=>a.slot)),clock:this.clock++,count:options.count||0,finisherHolder:options.finisher||0,soundBlocked:!!options.soundBlocked});
  // Ultimate treats the Helipad's three stacked barrels as one destructible.
  // The source actors have separate contacts; leaving the others intact makes
  // the upper barrel float after the lower one disappears.
  if(this.state.stage===4&&!this.state.helipadStackBreaking){
   const P=KINativeStageActorsKI2,barrels=this.state.actors.filter(a=>P.read(a,0)===0x33),broken=barrels.find(a=>P.read(a,0x48));
   if(broken){this.state.helipadStackBreaking=true;const timer=P.read(broken,0x48);
    for(const barrel of barrels)if(!P.read(barrel,0x48)){P.write(barrel,0x58,4,0x00010001);P.write(barrel,0x48,1,timer);}
    result.drawList=P.drawList(this.state);
   }
  }
  this.list=result.drawList;
  this.updateQueue(actors,options,gameplay);
  if(this.particles&&view){
   const impacts=result.events.filter(e=>e.kind==='impact-particles').map(e=>({x:e.x,z:e.z,y:e.y,vx:e.vx}));
   // 1307C's event fields name registers: count is particle type, type is
   // vertical velocity scale, and angle is base vertical velocity. One spawn.
   const spawns=result.events.filter(e=>e.kind==='particle-burst'&&[7,15].includes(e.count)).map(e=>({type:e.count,x:e.x,z:e.z,y:e.y,life:e.life,gravity:e.gravity,velocityScale:e.type,vy:e.angle,ramps:e.ramp,vx:e.vx,vz:e.vz}));
   const context={count:options.count||0,cameraX:Math.round(view.center*256)+origin,fighters:fighters.map(f=>({x:f.x,z:LANE,y:f.y})),impacts,spawns,draw:true,collectDrawList:false,ambient:!this.weather};
   KINativeStageParticlesKI2.step(this.particles,context);
   if(this.weather){
    // DrawActors draws the existing ambient pool before F450 spawns the next
    // jungle leaves. Preserve that displayed pool while retaining source state.
    this.particlePresentation.pool.set(this.particles.pool);this.weatherPending={context,transition:!!(options.transition||this.state.arena?.transition)};
    if(!options.deferWeather)this.stepWeather(view);
   }
  }
  return result.events;
 }
 stepWeather(view){
  if(!this.weatherPending||!view)return;const{context,transition}=this.weatherPending;this.weatherPending=null;this.weather.seed=this.particles.seed;
  // F450 follows the source camera update, while prop handlers read the prior
  // projection. The runtime calls this after Stage.advance, not before it.
  const cameraDelta=this.weatherCenter===null?0:Math.round((view.center-this.weatherCenter)*256);this.weatherCenter=view.center;
  context.cameraX=Math.round(view.center*256)+KINativeCamera.origin(this.definition.camera);
  // clock is the frame counter driving the 2048-frame weather cycle; context.count is the cycle-count random seed (passing it
  // as the clock put every frame at a random phase, so the snow / rain flashed on and off)
  KINativeWeatherKI2.step(this.weather,{clock:this.clock,count:context.count,cameraDelta,transition});this.particles.seed=this.weather.seed;this.particles.wind=this.weather.wind;
  for(let i=0;i<this.weather.ambientCalls;i++)KINativeStageParticlesKI2.ambient(this.particles,context);
  this.weather.seed=this.particles.seed;this.weatherDirty=true;
 }
 drawWeather(gl,viewport){
  if(!this.weather?.active||!this.weatherTexture)return;
  if(this.weatherDirty){const d=this.weatherImage.data;for(let i=0;i<76800;i++){const v=this.weather.mask[i],p=i*4;d[p]=(v&31)*255/31;d[p+1]=(v>>5&31)*255/31;d[p+2]=(v>>10&31)*255/31;d[p+3]=255;}gl.updateTexture(this.weatherTexture,this.weatherImage);this.weatherDirty=false;}
  gl.orOverlay(this.weatherTexture,...viewport);
 }
 updateQueue(actors,options={},gameplay=actors.slice(2).flatMap((a,i)=>a?.read(0)?[{slot:i+2,nativeIndex:i+2,read:(o,n)=>a.read(o,n)}]:[])){
  if(!this.queue)return;const count=this.queue.length,requests=this.state.actors.filter(a=>a.slot<count&&a.fields[0]&&a.fields[0x54]>=1&&a.fields[0x54]<=count).sort((a,b)=>a.slot-b.slot).map(a=>({slot:a.slot,position:a.fields[0x54]}));
  // The board runs every actor once per frame in slot order (KI1 88002038 / KI2 880034A8) and applies each insert as it
  // executes. Gameplay requests already carry that order; each prop's goes in at the turn of its own slot. Sorting by the
  // slot MOVED is wrong: a fighter's script can move the other fighter after itself.
  const pending=[];let next=0;
  for(const r of options.drawRequests||[]){
   if(r.slot>=count)continue;
   for(const by=r.by??r.slot;by>1&&next<requests.length&&requests[next].slot<by;)pending.push(requests[next++]);
   pending.push({slot:r.slot,position:Math.min(count,r.position)});
  }
  pending.push(...requests.slice(next));
  this.queue=KINativeStageDrawOrderKI2.update(this.queue,pending);this.groups=null;this.gameplay=gameplay;this.fighters=actors.slice(0,2).map((a,i)=>({depth:options.view?.project?.(i)?.depth??(a.read(0x70,4)||0x1000)}));
 }
 // arcade screen position of world point (24.8) for the camera centred on the native view
 screen(view,x,z,y){
  const c=this.constants,origin=KINativeCamera.origin(this.definition.camera),P=KINativeStage3DPortKI2Bridge;
  const rig=[Math.round(view.center*256)+origin,this.game===1||this.n===15?0x35400:0x36000,LANE,0xE400,0,0xE400>>4,0,1966080,524288,524288,0,0,0];
  const project=P.projector({constants:c},rig),F=Math.fround,p=v=>[F(F(v[0])*c.scale),F(F(F(v[2])*c.scale)+3),F(F(v[1])*c.scale)];
  const at=project(p([x,z,y])),ref=project(p([rig[0],LANE,0])),side=project(p([rig[0]+0x6400,LANE,0])),k=(side.x-ref.x)/65536/100;
  return {sx:at.x/65536,sy:at.y/65536-(view.sway||0),dx:(at.x-ref.x)/65536/k,dy:(at.y-ref.y)/65536/k,raw:at.depth,k};
 }
 // the KI2 additive ramp atlas as a texture (shared with the particles once they load)
 rampTexture(gl){if(this.rampTex)return this.rampTex;if(!this.atlas)return null;this.rampTex=gl.texture(new ImageData(this.atlas.data,this.atlas.width,this.atlas.height));(this.particleTextures||=[]).push(this.rampTex);return this.rampTex;}
 frame(chunk,frame,palette,blend){
  const count=this.counts.get(chunk+':'+blend);if(!count)return null;frame=Math.max(1,Math.min(count,frame||1));
  return this.frames.get(chunk+':'+frame+':'+palette+':'+blend)||this.frames.get(chunk+':'+frame+':0:'+blend)||null;
 }
 // which props draw before each fighter: KI2 by the arcade's persistent actor queue (native-stage-draw-order-ki2.js,
 // DrawActors 880028D4: the fighters at equal depth on flat stages); KI1 by depth (behind the lane before fighter 0)
 group(e){
  if(this.queue){
   if(!this.groups){const actors=[...this.state.actors.filter(a=>a.slot<40&&a.fields[0]),...(this.gameplay||[])],{list,queue}=KINativeStageDrawOrderKI2.resolve(this.fighters||[{depth:0x1000},{depth:0x1000}],Object.assign(actors,{queue:this.queue}),this.queue);this.queue=queue;this.fighterOrder=list.filter(e=>e.kind==='fighter').map(e=>e.index);this.actorOrder=[];this.groups=new Map();this.paintOrder=new Map(list.flatMap((e,i)=>e.kind==='prop'&&actors[e.index].nativeIndex===undefined?[[actors[e.index].slot,i]]:[]));
    const before=[];for(const item of list){const index=item.kind==='fighter'?item.index:actors[item.index].nativeIndex;if(index!==undefined){this.actorOrder.push(index);for(const slot of before)this.groups.set(slot,'before'+index);before.length=0;}else before.push(actors[item.index].slot);}
    for(const slot of before)this.groups.set(slot,'front');}
   return this.groups.get(e.slot)||'front';
  }
  return e.z>LANE?'before'+(this.firstFighter??0):'front';
 }
 drawIndices(indices){
  if(!this.queue){const order=Array.from(indices).reverse();this.firstFighter=order.find(i=>i<2)??0;return order;}
  this.group({slot:-1});if(this.gameplay)return this.actorOrder.slice();let at=0;return Array.from(indices,i=>i<2?this.fighterOrder[at++]:i);
 }
 // layer: 'before0' / 'before1' (just before that fighter is drawn) or 'front' (after the actors; particles too)
 draw(gl,view,layer,shake=0){
  if(!this.frames)return;
  if(this.queue)this.group({slot:-1});
  // Behind-lane particles (Ultimate): merged into the first fighter's layer by depth, each drawn before the first prop
  // nearer than it. The Jungle's pond drips / ripples (types 12 / 13, z 244-399) all go first, behind every prop and
  // both fighters (they drew over the fighters and the totems). The arcade draws the
  // whole pool after DrawActors.
  const castle=this.game===2&&this.n===0,firstLayer='before'+(this.fighterOrder?.[0]??this.firstFighter??0),merge=!castle&&this.particleFrames&&layer===firstLayer,drawn=merge?new Set():null;
  const water=e=>e.type===12||e.type===13,flush=z=>{if(merge)this.drawParticles(gl,view,shake,e=>!drawn.has(e.slot)&&(water(e)||(e.z>LANE&&e.z>z)),drawn);};
  flush(Infinity);
  for(const e of this.queue?this.list.slice().sort((a,b)=>(this.paintOrder.get(a.slot)??99)-(this.paintOrder.get(b.slot)??99)):this.list){
   if(this.group(e)!==layer)continue;
   flush(e.z);
   const p=this.screen(view,e.x,e.z,e.y),at=this.custom&&view.point?view.point(e.x-KINativeCamera.origin(this.definition.camera),e.y,e.z-LANE):null,zoom=this.custom?.propZoom??1;
   const S=(at?at.scale:view.point?4.5*StageProps.spriteDepth(this.game,e,p.raw)/4096:view.scale)*zoom,scale=(e.scaleX?e.scaleX/4096:1)*S,scaleY=(e.scaleY?e.scaleY/4096:1)*S,ramp=this.game===2&&(e.mode&0x60)===0x60;
   const X=at?at.x:view.point?240+p.sx*4.5:960+p.dx*view.scale,Y=at?at.y+shake:view.point?p.sy*4.5+shake:view.floor+shake+p.dy*view.scale;
   if(this.drawSprite(gl,e,X,Y,S))continue;
   if(ramp&&!this.counts.get(e.chunk+':add')&&this.drawRampIndex(gl,e,X,Y,scale,scaleY))continue;
   for(const blend of ramp?['add']:['normal','add']){
    // ramped additive frames (chunk ramp > 0, e.g. the KI2 Jungle flames, ramp 12) are exported as grey intensity:
    // draw their index art through the source ramp atlas, as the particles do, or they come out white
    const g=this.frame(e.chunk,e.frame,e.palette,blend),tint=blend==='add'&&g?.indexFile&&this.rampTexture(gl),tex=g&&!g.empty&&this.app.tex.get(this.dir+'/'+(tint?g.indexFile:g.file));if(!tex)continue;
    // blitter origin: frame x columns right of the left edge (+1 for the edge-blend column), bottom row frame y below
    const w=tex.w*scale,h=tex.h*scaleY,left=e.flip?X-(tex.w-g.x-1)*scale:X-(g.x+1)*scale,top=Y+(g.y+1)*scaleY-h;
    // 88002F2C loads the blitter ramp (887F56BC) and fade (887F56BD) from the actor's own +8E / +97, not from the art chunk
    // (Stonehenge fire: ramp 9, chunk 12). Stage-prop index art stores the raw index (fighter / particle art stores index*8).
    gl.draw(tex,left,top,w,h,tint?{flip:e.flip,add:true,palette:tint,ramp:e.ramp,fade:e.fade,indexDiv:1}:{flip:e.flip,add:blend==='add',filter:true});
   }
   // KI2 hanging lamp (type 2C): its light beam is drawn right after the lamp, as 880028D4 runs 880176D4 after the sprite
   if(this.game===2&&e.type===0x2c&&this.beamColours)this.drawBeam(gl,X,e.angle,shake);
  }
  const castleFire=this.game===2&&this.n===0;
  if(castleFire&&this.particleFrames&&layer===firstLayer)this.drawParticles(gl,view,shake,'fire');
  // Other stages: particles behind the fighters' lane (z > 10C00, e.g. the Jungle's pond ripples) draw before the first
  // fighter, the rest after the actors, matching the props' depth rule (pond splashes drew
  // over the fighters).
  flush(-Infinity);
  if(layer==='front'&&this.particleFrames)this.drawParticles(gl,view,shake,castleFire?'other':'ahead');
 }
}
// Custom stage: keep the chosen slots (others removed before the first frame), apply each one's offset (arcade units)
StageProps.prototype.applyCustom=function(){
 const P=this.module,items=new Map(this.custom.items.map(i=>[i.slot,i]));this.intact=new Map();
 for(const a of this.state.actors){if(a.slot>=40||!P.read(a,0))continue;const item=items.get(a.slot);if(!item){a.fields.fill(0);continue;}
  for(const [field,offset]of [[4,item.x],[8,item.z],[12,item.y]])if(offset)P.write(a,field,4,((P.read(a,field,4)|0)+Math.round(offset*256))|0);}
};
// Alternative sprite while the object is intact (its first animation bank is still showing); the source debris,
// reactions and destruction frames take over once it changes. Bottom centre at the object's position.
StageProps.prototype.drawSprite=function(gl,e,X,Y,S){
 const item=this.custom?.items.find(i=>i.slot===e.slot);if(!item?.sprite)return false;
 if(!this.intact.has(e.slot))this.intact.set(e.slot,e.chunk);if(this.intact.get(e.slot)!==e.chunk)return false;
 const tex=this.app.tex.get(item.sprite.url||this.custom.root+item.sprite.file);if(!tex)return false;const k=S*(item.sprite.scale??1),w=tex.w*k,h=tex.h*k;
 gl.draw(tex,X-w/2,Y-h,w,h,{flip:e.flip,filter:true,add:false});return true;
};
// Mode-60 actors whose chunk has no ramp export (KI2 Jungle temple smoke: emitter 24's type-1A children, chunk 10,
// ramp +8E = 12, fade +97 rising; the puffs never drew). 88002F2C sends them through the ramp
// blitter, so the chunk's index bytes become ramp intensity (byte >> 3, the uIndexDiv default) instead of palette
// colours. The prop export only has that chunk as palette art; the particle bank's index art of the same chunk is used.
StageProps.prototype.drawRampIndex=function(gl,e,X,Y,scale,scaleY){
 const count=this.counts.get(e.chunk+':normal'),f=count&&this.particleFrames?.get(e.chunk+':'+Math.max(1,Math.min(count,e.frame||1))),atlas=this.rampTexture(gl);
 if(!f||f.add||!f.index||!atlas)return false;
 const cache=this.rampIndex||=new Map();let tex=cache.get(f);if(!tex){tex=gl.texture(f.index);cache.set(f,tex);this.particleTextures.push(tex);}
 const g=f.g,edge=g.w>g.sourceWidth?1:0,w=tex.w*scale,h=tex.h*scaleY,left=e.flip?X-(tex.w-g.x-edge)*scale:X-(g.x+edge)*scale,top=Y+(g.y+1)*scaleY-h;
 gl.draw(tex,left,top,w,h,{flip:e.flip,add:true,palette:atlas,ramp:e.ramp,fade:e.fade});return true;
};
// KI2 lamp beam: the source raster (KINativeLampBeamKI2, verified against 880178C8 / 880179D4) of the beam alone, cut to
// its bounding box and added on screen. X is the lamp's canvas x (arcade x = (X - 240) / 4.5); rows are fixed screen rows.
StageProps.prototype.drawBeam=function(gl,X,angle,shake){
 const B=KINativeLampBeamKI2,sx=Math.round((X-240)/4.5*65536)|0,key=sx+':'+angle;
 if(this.beamKey!==key){
  const fb=this.beamBuffer||(this.beamBuffer=new Uint16Array(320*240));fb.fill(0);B.apply(fb,sx,angle,this.beamColours);
  let x0=320,x1=-1,y0=240,y1=-1;for(let y=0;y<240;y++)for(let x=0;x<320;x++)if(fb[y*320+x]){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}
  this.beamKey=key;this.beamBox=x1<0?null:[x0,y0,x1-x0+1,y1-y0+1];
  if(this.beamBox){const [bx,by,w,h]=this.beamBox,img=new ImageData(320,240),d=img.data;
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){const v=fb[(by+y)*320+bx+x],p=(y*320+x)*4;d[p]=(v&31)*255/31;d[p+1]=((v>>5)&31)*255/31;d[p+2]=((v>>10)&31)*255/31;d[p+3]=255;}
   if(!this.beamTexture){this.beamTexture=gl.texture(img);(this.particleTextures||=[]).push(this.beamTexture);}else gl.updateTexture(this.beamTexture,img);}
 }
 if(!this.beamBox)return;const [bx,by,w,h]=this.beamBox;
 gl.draw(this.beamTexture,240+bx*4.5,by*4.5+shake,w*4.5,h*4.5,{sx:0,sy:0,sw:w,sh:h,add:true,filter:false});
};
// the ambient pool, split by depth like the props; additive frames through the ramp atlas (ramp = particle palette)
StageProps.prototype.drawParticles=function(gl,view,shake,pass='all',drawn=null){
 const P=KINativeStageParticlesKI2,state=this.particlePresentation||this.particles,include=typeof pass==='function'?pass:e=>pass==='all'||(pass==='ahead'?e.z<=LANE&&e.type!==12&&e.type!==13:((e.type===7||e.type===15)===(pass==='fire'))),entries=P.drawList(state).filter(include);
 for(const e of entries){drawn?.add(e.slot);
  const f=this.particleFrames.get((e.bank==='boot'?'boot:':'')+e.chunk+':'+Math.max(1,e.frame));if(!f)continue;
  const g=f.g,p=this.screen(view,e.x,e.z,e.y),S=view.point?4.5:view.scale/p.k,scale=(P.drawScale(state.particles[e.slot],p.raw)||2048)/2048*S;
  const X=view.point?240+p.sx*4.5:960+p.dx*view.scale,Y=view.point?p.sy*4.5+shake:view.floor+shake+p.dy*view.scale,edge=g.w>g.sourceWidth?1:0;
  const left=X-(e.flip?g.w-g.x-edge:g.x+edge)*scale,top=Y+(g.y+1-g.h)*scale;
  if(left>=1920||top>=1080||left+g.w*scale<=0||top+g.h*scale<=0)continue;
  const tex=f.add?this.app.tex.get(f.url):this.colouredFrame(f,e.palette);if(!tex)continue;
  const w=tex.w*scale,h=tex.h*scale;
  gl.draw(tex,e.flip?X-(tex.w-g.x-edge)*scale:left,Y+(g.y+1)*scale-h,w,h,f.add?{flip:e.flip,add:true,palette:this.rampTex,ramp:e.palette,fade:e.fade}:{flip:e.flip,filter:true});
 }
};
// arena effects from the props (Codex milestone 9): wallLeft / wallRight open the camera range (castle wall: right 507
// -> 700; helipad barrels: left 260 -> 0), keeping the native origin; the shake request plays its pattern (each sample
// held 4 ticks; screen pixels added to the camera y, here the actors' draw offset). The 28-tick white flash
// (effect 0x011C) is left out on purpose (photosensitivity).
StageProps.prototype.arena=function(){
 const a=this.state.arena;if(!a)return null;let opened=null;
 if((a.wallLeft!==undefined||a.wallRight!==undefined)&&!this.opened){const base=this.baseDefinition.camera;this.opened=true;
  opened={...this.baseDefinition,camera:{...base,min:a.wallLeft??base.min,max:a.wallRight??base.max,origin:KINativeCamera.origin(base)}};this.definition=opened;}
 if(a.shake){this.shake={pattern:this.shakes?.[a.shake]||[],cursor:0,ticks:0};a.shake=0;}
 return opened;
};
StageProps.prototype.shakeOffset=function(){
 const s=this.shake;if(!s)return 0;const v=s.pattern[s.cursor]||0;
 if(++s.ticks>=4){s.ticks=0;s.cursor++;if(s.cursor>=s.pattern.length||(!s.pattern[s.cursor]&&!s.pattern[s.cursor+1]))this.shake=null;}
 return v;
};
globalThis.KINativeStageProps=StageProps;
})();

