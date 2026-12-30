// Real-time 3D stages (KI2 6-10, KI1 6-9) and the two bridges (KI1 5, KI2 5) in native mode, drawn by the native ports of
// the arcade renderers: js/render/native-stage3d-port.js (KI2) and native-stage3d-port-ki1.js (KI1), written from the
// decoded stage data and verified pixel for pixel against the original code (docs/stage3d-port.md; Codex). No arcade
// code runs: a stage pack (tools/build-stage3d-packs.js) is decoded once, then each simulation frame the fighters'
// x / z / y go into the port's step, which returns the 320x240 picture, the camera state for the next frame and each
// fighter's projected screen position (16.16) and size (+70 equivalent, 1000 = scale 1; KI1's camera pulls back as a
// fighter rises, so it shrinks). The fighters are drawn there through view.project; other actors use the linear fit
// from the two fighters. When a pack's camera faces the arena from the far side the projection reverses the fighters'
// order; they are then fed mirrored (decided once at reset). Stage actor objects (signs, blimps) are not drawn yet.
// Same interface as KINativeStage (load / reset / advance / draw / view / release).
(function(){
'use strict';
const PORT={1:()=>globalThis.KINativeStage3DPortKI1,2:()=>globalThis.KINativeStage3DPort,'ki1-bridge':()=>globalThis.KINativeStage3DPortKI1Bridge,'ki2-bridge':()=>globalThis.KINativeStage3DPortKI2Bridge};   // KI1 5 / KI2 5: the bridges (2D layers)
async function bytes(url){const r=await fetch(url);if(!r.ok)throw Error('Cannot load '+url+': '+r.status);return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());}
class Stage3D {
 constructor(textures,definition){
  if(!definition?.stage3d)throw Error('Not a 3D stage');
  this.textures=textures;this.definition=definition;this.center=0;this.frame={index:0};this.disposed=false;
  this.image=new ImageData(320,240);this.cameraFrame=-1;this.fit={k:1,center:0,scale:4.5,floor:990};this.mirror=false;
 }
 async load(progress){
  const port=PORT[this.definition.port||this.definition.game]();if(!port)throw Error('Native 3D stage renderer for KI'+this.definition.game+' is not loaded');
  const ram2=await bytes('arcade/'+this.definition.dir+'/'+this.definition.stage3d);if(this.disposed)return this;
  this.port=port;this.scene=port.decode({ram2});this.state=port.createState(this.scene);
  // Widescreen (native-stage.js widescreen): the KI1 and KI2 renderers draw the real scene wider (428 x 240: the
  // 1920-wide view at 4.5x, rounded up to even), the same camera and projection with more of the set either side. The
  // KI1 bridges (canyon, basement) show more of their wide wall picture; the KI2 bridge draws 320 only, so it stays 4:3.
  this.width=globalThis.KINativeStage?.widescreen?.()&&this.definition.port!=='ki2-bridge'?428:320;this.image=new ImageData(this.width,240);
  // Snapshots retain the arcade's alternating opaque-buffer selector. Native
  // presentation has one composed framebuffer, so route its stage sprites to it.
  if(this.definition.game===1&&[6,7,8].includes(this.definition.n)&&this.scene.sprites)this.scene.sprites.onStage=true;
  progress?.({complete:1,total:1});return this;
 }
 release(){this.disposed=true;this.shrineModel?.release();this.shrineModel=null;if(this.shrineTexture)this.gl?.free(this.shrineTexture);this.shrineTexture=null;this.shrineLease?.release();this.shrineLease=null;if(this.texture)this.gl?.free(this.texture);if(this.frontTexture)this.gl?.free(this.frontTexture);if(this.coverTexture)this.gl?.free(this.coverTexture);if(this.fixedCoverTexture)this.gl?.free(this.fixedCoverTexture);this.texture=this.frontTexture=this.coverTexture=this.fixedCoverTexture=null;this.scene=null;this.state=null;}
 reset(actors,frame=0){
  if(this.scene){
   const yaw=this.yawOffset;this.yawOffset=0;
   this.cameraLocked=false;this.state=this.port.createState(this.scene);this.step(actors,8);
   if(this.fit.k<0){this.mirror=!this.mirror;this.state=this.port.createState(this.scene);this.step(actors,8);}
   this.yawOffset=yaw;
  }
  this.cameraFrame=frame;return this.view(actors);
 }
 advance(actors,frame,options={}){
  if(!this.scene)return this.view(actors);
  if(frame<this.cameraFrame)return this.reset(actors,frame);
  if(frame!==this.cameraFrame){this.step(actors,Math.min(4,frame-this.cameraFrame),options);this.cameraFrame=frame;}
  return this.view(actors);
 }
 step(actors,times,options={}){
  // KI2 5: the fighters stand on the bridge (FloorHeight: native heights are above a flat floor) in the 2D lane
  // (z 10C00; native z is 0), and its camera reads
  // the airborne height +98, vertical speed +10 and the bridge height +A0 (port.ground)
  const fighters=[0,1].map(i=>{const a=actors[i],x=a.read(4,4)|0,f={x,z:a.read(8,4)|0,y:a.read(0x0C,4)|0};
   if(this.port.ground&&this.definition.port!=='ki1-bridge'){const g=this.port.ground(this.scene,this.state,this.mirror?-x:x);f.y=(f.y+g.floor)|0;f.z=(f.z+g.lane)|0;f.floor=g.camera;f.air=a.read(0x98,4)|0;f.vy=a.read(0x10,4)|0;}
   // Original bridge fighters stand in the same 10C00 depth lane as flat
   // stages; native fighters use a lane-relative z of zero.
   // KI1 5 / 20: they stand on the planks (the canyon's sway and sag; port.ground), the camera follows the floor word +A0
   if(this.definition.port==='ki1-bridge'){const g=this.port.ground(this.scene,this.state,this.mirror?-x:x);f.y=(f.y+g.floor)|0;f.z+=0x10C00;f.air=a.read(0x98,4)|0;f.vy=a.read(0x10,4)|0;f.floor=g.camera;}
   return f;});let result;
  for(let n=0;n<times;n++){result=this.port.step(this.scene,this.state,fighters,{mirror:this.mirror,ringOut:options.ringOut,captureForeground:!!options.ringOut,fixedPoint:this.fixedPoint,freezeCamera:!!this.cameraLocked,yawOffset:this.yawOffset|0,...(this.width>320?{width:this.width,height:240}:{})});this.state=result.state;}
  // layers the original draws after the actors (KI2 5's mist): an RGBA overlay for drawFront
  if(result.front?.alpha){const o=this.front||=new ImageData(320,240),d=o.data;for(let i=0;i<76800;i++){const v=result.front.colour[i],p=i*4;d[p]=(v&31)*255/31;d[p+1]=((v>>>5)&31)*255/31;d[p+2]=((v>>>10)&31)*255/31;d[p+3]=result.front.alpha[i];}this.frontDirty=true;}
  const px=result.pixels,rgba=this.image.data;
  for(let i=0,n=this.width*240;i<n;i++){const v=px[i],p=i*4;rgba[p]=(v&31)*255/31;rgba[p+1]=((v>>>5)&31)*255/31;rgba[p+2]=((v>>>10)&31)*255/31;rgba[p+3]=255;}
  this.coverActive=!!(result.actorCoverage);
  if(this.coverActive){
   const cover=this.cover||=new ImageData(this.width,240),d=cover.data;
   for(let i=0;i<px.length&&i<this.width*240;i++){
    const at=i*4;
    d[at]=rgba[at];d[at+1]=rgba[at+1];d[at+2]=rgba[at+2];
    d[at+3]=result.actorCoverage[i];
   }
   this.coverDirty=true;
  }
  this.dirty=true;
  // fixedPoint {x, z}: a prop standing at one spot of the arena (the Dojo shrine), where the camera sees that spot, and the
  // stage pixels in front of it
  this.fixedView=result.fixedPoint?.depth?{x:240+4.5*result.fixedPoint.x/65536,y:4.5*result.fixedPoint.y/65536,scale:4.5*result.fixedPoint.depth/0x1000}:null;
  if(this.fixedView)Object.assign(this.fixedView,{camera:result.actorCamera,world:result.fixedWorld,turned:!!this.mirror});
  if(this.fixedView&&result.fixedCoverage){
   const d=(this.fixedCover||=new ImageData(this.width,240)).data;
   for(let i=0,n=this.width*240;i<n;i++){const at=i*4;d[at]=rgba[at];d[at+1]=rgba[at+1];d[at+2]=rgba[at+2];d[at+3]=result.fixedCoverage[i];}
   this.fixedCoverDirty=true;
  }
  // each fighter where the arcade projects it; a linear fit (screen x = 160 + (x - centre) * k) for everything else
  const sx=result.fighters.map(f=>f.x/65536),sy=result.fighters.map(f=>f.y/65536),wx=[0,1].map(i=>(actors[i].read(4,4)|0)/256);
  this.fighters=[0,1].map(i=>{const size=result.fighters[i].depth|0,scale=4.5*(size>0?size/0x1000:1),y=4.5*sy[i],x=actors[i].read(4,4)|0;return {x:240+4.5*sx[i],y,scale,screenY:result.fighters[i].y,depth:size,worldX:this.mirror?-x:x,wx:x,wz:actors[i].read(8,4)|0,floor:y+((actors[i].read(0x0C,4)|0)/256)*scale};});
  const k=Math.abs(wx[1]-wx[0])>24?(sx[1]-sx[0])/(wx[1]-wx[0]):this.fit.scale/4.5,S=4.5*k;
  this.fit={k,scale:S,center:wx[0]-(sx[0]-160)/k,floor:(this.fighters[0].floor+this.fighters[1].floor)/2};
  this.center=this.fit.center;
  // which way a launcher turns the fighters' line (native-hit-impulse.js): KI1 8808E010, set by the stage camera
  // (88017588, ported in native-stage3d-port-ki1.js; test/native-stage3d-turn-direction.js). KI2 reads 887FEAD0, which
  // nothing in KI2 writes, so it always turns the same way (+16).
  this.turnDirection=this.state.turnDirection||0;
 }
 // project(i): fighter i's screen feet {x, y}, sprite scale and floor line, in 1920x1080 view coordinates
 // point(x, height, z): any other actor (projectiles, effects) placed along the fighters' line - its position between
 // them in world x / z sets screen x, floor and scale between their projections. World x alone (the linear fit) put a
 // projectile far off once a launcher had turned the line into the screen. Fighters very close together: the fit.
 point(x,y,z){const f=this.fighters,fit=this.fit;
  const dx=f?f[1].wx-f[0].wx:0,dz=f?f[1].wz-f[0].wz:0,L=dx*dx+dz*dz;
  if(L<(24*256)**2)return {x:960+(x/256-fit.center)*fit.scale,y:fit.floor-(y/256)*fit.scale,scale:fit.scale};
  const t=((x-f[0].wx)*dx+(z-f[0].wz)*dz)/L,lerp=(a,b)=>a+(b-a)*t,scale=Math.max(0.25,lerp(f[0].scale,f[1].scale));
  return {x:lerp(f[0].x,f[1].x),y:lerp(f[0].floor,f[1].floor)-(y/256)*scale,scale};}
 view(){const fighters=this.fighters;return {center:this.fit.center,scale:this.fit.scale,floor:this.fit.floor,viewport:[240,0,1440,1080],project:i=>fighters?.[i]||null,point:(x,y,z)=>this.point(x,y,z)};}
 draw(gl,actors,frame){
  if(frame!==undefined&&this.cameraFrame>frame)this.reset(actors,frame);
  if(this.dirty){if(this.texture)gl.updateTexture(this.texture,this.image);else{this.texture=gl.texture(this.image);this.gl=gl;}this.dirty=false;}
  const view=this.view(actors),dy=Math.max(-31.5,Math.min(31.5,this.shakeY||0)),[vx,vy,vw,vh]=view.viewport,extra=(this.width-320)/2*vw/320;if(this.texture)gl.draw(this.texture,vx-extra,vy+dy,vw+2*extra,vh,{filter:true});   // shakeY: the screen shake (native-test.js), as the flat stages
  return view;
 }
 // Widescreen: true when this stage has real picture for the 16:9 sides (the KI2 renderer drawing wide; draw() already
 // put it there). The other renderers have none, and the fight then stays 4:3.
 hasSides(){return this.width>320;}
 drawSides(){}
 // after the actors: the stage's front layer, if it has one
 drawKnockoffCover(gl){
  if(!this.coverActive)return;
  if(this.coverDirty){
   if(this.coverTexture)gl.updateTexture(this.coverTexture,this.cover);
   else{this.coverTexture=gl.texture(this.cover);this.gl=gl;}
   this.coverDirty=false;
  }
  const [x,y,w,h]=this.view().viewport,extra=(this.width-320)*w/640;
  gl.draw(this.coverTexture,x-extra,y+Math.max(-31.5,Math.min(31.5,this.shakeY||0)),w+2*extra,h,{filter:true,add:false});
 }
 // the shrine's 3D model (shrine-model.js) through this stage's camera; false = not loaded
 drawShrine(gl,state,shake=0){
  const p=this.fixedView,tile=p&&this.shrineModel?.render(state,p.camera,p.world,p.turned);if(!tile)return false;
  if(!this.shrineTexture){this.shrineTexture=gl.texture(tile.canvas);this.gl=gl;}else if(tile.changed)gl.updateTexture(this.shrineTexture,tile.canvas);
  gl.draw(this.shrineTexture,p.x+4.5*tile.x,p.y+4.5*tile.y+shake,4.5*tile.size,4.5*tile.size,{filter:true});return true;
 }
 // the stage in front of the fixed prop, drawn over the prop
 drawFixedCover(gl){
  if(!this.fixedView||!this.fixedCover)return;
  if(this.fixedCoverDirty){if(this.fixedCoverTexture)gl.updateTexture(this.fixedCoverTexture,this.fixedCover);else{this.fixedCoverTexture=gl.texture(this.fixedCover);this.gl=gl;}this.fixedCoverDirty=false;}
  const [x,y,w,h]=this.view().viewport,extra=(this.width-320)*w/640;
  gl.draw(this.fixedCoverTexture,x-extra,y+Math.max(-31.5,Math.min(31.5,this.shakeY||0)),w+2*extra,h,{filter:true,add:false});
 }
 drawFront(gl){
  if(!this.front)return;
  if(this.frontDirty){if(this.frontTexture)gl.updateTexture(this.frontTexture,this.front);else{this.frontTexture=gl.texture(this.front);this.gl=gl;}this.frontDirty=false;}
  {const v=this.view().viewport;gl.draw(this.frontTexture,v[0],v[1]+Math.max(-31.5,Math.min(31.5,this.shakeY||0)),v[2],v[3],{filter:true});}
 }
}
globalThis.KINativeStage3D=Stage3D;
})();


