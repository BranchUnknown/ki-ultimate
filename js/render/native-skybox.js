// Ultimate stage skies: a sky picture behind a KI1 pre-rendered stage whose sky is plain black in the arcade art.
// Tiger Shrine (ki1:10): the sunset panorama plus a live, animated 3D bird flock.
// The stage's camera views are masked where they are pure black and connected to the top of the screen
// (native-stage-motion.js skyMask), so only the open sky shows it. Off = the arcade's black. Classic is unaffected.
(function(){
'use strict';
// horizon: sky image bottom, extended below the masked horizon to overlap the sea; scale: SNES -> arcade px
const PRESETS={'ki1:10':{dir:'assets/skybox/ki1-tiger-shrine',horizon:132,scale:1.35,band:[384,136],birdModel:'assets/stage-actors/shrine-bird/bird.glb'}};
function available(id){return !!PRESETS[id];}
function enabled(id){if(!PRESETS[id])return false;try{return localStorage.getItem('kiu.stageSky')!=='0';}catch(_){return true;}}
function setEnabled(on){try{localStorage.setItem('kiu.stageSky',on?'1':'0');}catch(_){}}
function isEnabled(){try{return localStorage.getItem('kiu.stageSky')!=='0';}catch(_){return true;}}
class Skybox{
 static async load(id){
  const p=PRESETS[id],image=async name=>{const r=await fetch(p.dir+'/'+name);if(!r.ok)throw Error('Stage sky '+name+' HTTP '+r.status);return createImageBitmap(await r.blob());};
  const s=new Skybox();s.p=p;[s.sky,s.birdFlock]=await Promise.all([image('sky.png'),KIShrineBirds.load(p.birdModel)]);
  // Composite at K x arcade resolution so the panorama and live model silhouettes retain their detail.
  const K=s.K=s.sky.width>p.band[0]*1.5?4:1;
  // Widescreen: E arcade px more each side (the 1920 view at 4.5x), so the sky fills the 16:9 sides too
  const E=s.E=globalThis.KINativeStage?.widescreen?.()?54:0;
  s.canvas=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas((320+2*E)*K,240*K):Object.assign(document.createElement('canvas'),{width:(320+2*E)*K,height:240*K});
  s.ctx=s.canvas.getContext('2d');return s;
 }
 // camera: the stage's camera view index (0..max); clock: world frames (bird flight / wing flaps)
 draw(gl,camera,max,clock,viewport){
  // The sky picture spans the SNES band's width on screen (384 SNES px x 1.35 = 518.4 arcade px) at its own aspect ratio,
  // bottom slightly below the horizon, overlapping the sea so no uncovered seam shows at the camera extremes.
  if(!this.texture||this.camera!==camera||this.max!==max||this.clock!==clock){
  const p=this.p,c=this.ctx,K=this.K,S=p.scale,w=p.band[0]*S,h=w*this.sky.height/this.sky.width,top=p.horizon-h,E=this.E;
  // the picture pans across its width as the camera travels; widescreen also needs E px of it beyond each edge, so it
  // pans over a shorter range (a distant sky moving a little slower) and never runs out
  const scroll=E+(max?Math.round(camera/max*Math.max(0,w-313-2*E)):0);
  c.setTransform(K,0,0,K,K*E,0);c.clearRect(-E,0,320+2*E,240);c.imageSmoothingEnabled=K>1;
  // above the picture (only if it is shorter than the sky): its top row
  if(top>0)c.drawImage(this.sky,0,0,this.sky.width,1,-scroll,0,w,top+1);
  c.drawImage(this.sky,-scroll,top,w,h);c.imageSmoothingEnabled=false;
  // Flight is anchored in the sky image. Apply its exact pan after 3D projection,
  // so camera motion cannot change a bird's heading, depth or position relative to the sunset.
  c.imageSmoothingEnabled=true;c.drawImage(this.birdFlock.render(clock),-scroll,0,320,240);
  if(this.texture)gl.updateTexture(this.texture,this.canvas);else{this.texture=gl.texture(this.canvas);this.gl=gl;}
  this.camera=camera;this.max=max;this.clock=clock;
  }
  const [x,y,vw,vh]=viewport,e=this.E*vw/320;gl.draw(this.texture,x-e,y,vw+2*e,vh,{filter:false});
 }
 release(){if(this.texture)this.gl.free(this.texture);this.texture=null;this.sky?.close?.();this.birdFlock?.release();}
}
globalThis.KINativeSkybox=Object.freeze({available,enabled,setEnabled,isEnabled,load:id=>Skybox.load(id)});
})();
