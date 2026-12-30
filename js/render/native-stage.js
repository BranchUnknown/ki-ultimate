// Shared stage presentation. Camera-frame assets are independent of either arcade board.
(function(){
'use strict';
class Stage {
 // KI1 8800099C clears columns 313..319 after the complete fight draw.
 // KI2 88000528 sets the flat/bridge blitter window to 312 (3D: 320).
 static visibleWidth(definition){if(definition.video||definition.customStage)return 320;return definition.stage3d?(definition.port==='ki2-bridge'?312:320):definition.game===1?313:312;}
 // Widescreen (Options > Display): the 240-px bars either side of the 4:3 fight show more stage. Display only: the fight,
 // camera, hit boxes, replays and online play are unchanged. kiu.widescreen = '1'.
 static widescreen(){try{return localStorage.getItem('kiu.widescreen')!=='0';}catch{return true;}}
 static sideStyle(){try{return localStorage.getItem('kiu.flatStageSides')==='blur'?'blur':'stickers';}catch{return 'stickers';}}
 static setSideStyle(style){try{localStorage.setItem('kiu.flatStageSides',style==='stickers'?'stickers':'blur');}catch{}}
 static mirrorEdges(gl,texture,options={}){
  if(!texture)return;
  const sx=options.sx||0,sy=options.sy||0,sw=options.sw||texture.w,sh=options.sh||texture.h,strip=sw/6;
  gl.draw(texture,0,0,240,1080,{sx,sy,sw:strip,sh,flip:true,filter:true});
  gl.draw(texture,1680,0,240,1080,{sx:sx+sw-strip,sy,sw:strip,sh,flip:true,filter:true});
 }
 // Widescreen: only real stage picture goes in the 16:9 sides, never a stand-in. Pre-rendered stages with camera views
 // rebuild them from neighbouring views (native-stage-motion.js sides); live-sky and legacy stages have none and stay 4:3.
 hasSides(){return !!this.motion?.frames?.shifts;}
 drawSides(gl,view){
  if(!this.hasSides()){Stage.mirrorEdges(gl,this.sky?.texture||this.textures.get(this.url(this.frame)));return;}
  const W=Stage.visibleWidth(this.definition),viewport=view.viewport.slice();viewport[1]+=Math.max(-31.5,Math.min(31.5,this.shakeY||0));
  this.motion.drawSides(gl,this.position(),viewport,W);
 }
 constructor(textures,definition){
  if(!definition?.frames?.length)throw new Error('Stage has no camera frames');
  if(!definition.camera)throw new Error('Stage has no source camera profile');
  this.skyMask={width:313,limit:127,horizon:132};
  this.textures=textures;this.definition=definition;this.center=0;this.frame=definition.frames[0];this.disposed=false;
 }
 url(frame){return 'arcade/'+this.definition.dir+'/'+frame.file;}
 async load(progress){
  if(this.definition.motion){
   const motion=await KINativeStageMotion.load('arcade/'+this.definition.dir+'/'+this.definition.motion);if(this.disposed)motion.release();else this.motion=motion;
   // widescreen: outpainted side strips where the stage has them (else the stitched sides from neighbouring views)
   if(this.motion&&this.definition.wideSides){const wide=await KINativeStageMotion.loadSides('arcade/'+this.definition.dir+'/'+this.definition.wideSides).catch(()=>null);if(this.motion&&wide?.count===this.motion.frames.length)this.motion.wide=wide;}
   // Ultimate stage sky behind a black arcade sky (native-skybox.js; Options > Graphics > Stage Sky)
   if(globalThis.KINativeSkybox?.enabled(this.definition.id)){try{const sky=await KINativeSkybox.load(this.definition.id);if(this.disposed)sky.release();else this.skybox=sky;}catch(error){console.warn('stage sky unavailable',error);}}
  }else if(this.definition.sky&&globalThis.KINativeSky){
   const sky=await KINativeSky.load(this.definition.previewSkyUrl||'arcade/'+this.definition.dir+'/'+this.definition.sky);
   if(this.disposed)sky.release();else this.sky=sky;
  }else{
   const lease=await this.textures.preload(this.definition.frames.map(f=>this.url(f)),{progress,concurrency:8});
   if(this.disposed)lease.release();else this.lease=lease;
  }
  return this;
 }
 async prepare(gl){
  const viewport=[0,0,0,0];
  if(this.skybox&&KINativeSkybox.isEnabled()){this.motion.skyMask=this.skyMask;await this.motion.prepareMasks(this.skyMask);if(this.disposed)return;this.skybox.draw(gl,0,this.motion.max,0,viewport);}
  if(this.disposed)return;
  if(this.motion)this.motion.draw(gl,0,viewport);else if(this.sky)this.sky.draw(gl,this.definition.frames[0].index,0,viewport);
  gl.flush();
 }
 release(){this.disposed=true;this.skybox?.release();this.skybox=null;this.lease?.release();this.lease=null;this.sky?.release();this.sky=null;this.motion?.release();this.motion=null;}
 target(actors){
  const p=this.definition.camera;
  return {center:KINativeCamera.target(p,actors[0].read(4,4)|0,actors[1].read(4,4)|0)/256,scale:4.5,floor:900,viewport:[240,0,1440,1080]};
 }
 reset(actors,frame=0){this.camera=this.target(actors);this.cameraFrame=frame;this.clock=0;this.swayClock=0;return this.view(actors);}
 advance(actors,frame){
  if(!this.camera||frame<this.cameraFrame)return this.reset(actors,frame);
  if(frame===this.cameraFrame)return this.view(actors);
  this.clock+=frame-this.cameraFrame;this.swayClock=(this.swayClock||0)+1;
  const target=this.target(actors),camera=this.camera;
  if(!this.cameraHeld)camera.center=KINativeCamera.follow(this.definition.camera,Math.round(camera.center*256),Math.round(target.center*256))/256;
  this.cameraFrame=frame;return this.view(actors);
 }
 view(actors){
  const view=this.camera||this.target(actors);this.center=view.center;
  const p=this.definition.camera,frames=this.definition.frames,target=KINativeCamera.background(p,Math.round(this.center*256));
  this.frame=frames.reduce((best,f)=>Math.abs(f.index-target)<Math.abs(best.index-target)?f:best,frames[0]);
  const result={...view,viewport:view.viewport.slice()};if(this.sky?.swayVariants&&this.flatProjection?.shipSway)result.sway=KINativeFlatProjection.shipSway(this.flatProjection,this.swayClock||0);return this.flatProjection?KINativeFlatProjection.view(this.flatProjection,p,result,actors):result;
 }
 position(){if(this.definition.previewCamera!==undefined)return this.definition.previewCamera;const p=this.definition.camera,k=Math.trunc((Math.round(this.center*256)+KINativeCamera.origin(p))/p.panDivisor);return p.wrap?((k%(p.wrap*8))+p.wrap*8)%(p.wrap*8):Math.max(0,k);}
 draw(gl,actors,frame){
  if(frame!==undefined&&this.cameraFrame>frame)this.reset(actors,frame);
  const view=this.view(actors);
  if(this.motion){const camera=this.position(),viewport=view.viewport.slice();viewport[1]+=Math.max(-31.5,Math.min(31.5,this.shakeY||0));const sky=this.skybox&&KINativeSkybox.isEnabled()?this.skybox:null;this.motion.skyMask=sky?this.skyMask:null;if(sky)sky.draw(gl,Math.max(0,Math.min(this.motion.max,Math.trunc(camera))),this.motion.max,this.clock||0,viewport);this.motion.draw(gl,camera,viewport);return view;}
  const texture=this.sky?null:this.textures.get(this.url(this.frame));
  if(this.sky){const viewport=view.viewport.slice();viewport[1]+=Math.max(-31.5,Math.min(31.5,(this.shakeY||0)-(view.sway||0)*4.5));this.sky.draw(gl,this.sky.cameraStep===1?Math.min(this.definition.frames.at(-1).index*8,this.position()):this.frame.index,this.clock||0,viewport,view.sway||0);}
  // shakeY (view px): the stage picture moves with a prop shake (StageFrame 88015110 shifts the frame buffer by the
  // shake output, clamped to +-7 rows; exposed rows stay dark)
  else if(texture){
   const [x,y,w,h]=view.viewport,dy=Math.max(-31.5,Math.min(31.5,this.shakeY||0)),p=this.definition.camera;
   // Legacy catalogs without a motion pack have anchor pictures only.
   // Original KI1 88030AC0/30B9C also synthesizes seven intermediate views;
   // the resident motion path above restores those source camera positions.
   if(this.definition.game===1){gl.draw(texture,x,y+dy,w,h,{filter:true});return view;}
   // KI2 interpolation remains pending its separate layer-alignment audit.
   const k=(Math.round(this.center*256)+KINativeCamera.origin(p))/p.panDivisor,rest=p.wrap?0:Math.max(0,Math.min(8,k-this.frame.index*8)),px=rest*p.panDivisor/256,shift=px*w/320;
   gl.draw(texture,x-shift,y+dy,w,h,{filter:true});
   const next=shift>0.5&&this.definition.frames.find(f=>f.index===this.frame.index+1),nt=next&&this.textures.get(this.url(next));
   if(nt)gl.draw(nt,x+w-shift,y+dy,shift,h,{filter:true,sx:nt.w-px*nt.w/320,sw:px*nt.w/320});
  }
  return view;
 }
}
globalThis.KINativeStage=Stage;
})();


