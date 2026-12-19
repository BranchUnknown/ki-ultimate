/* Baked three.js scenes (Stages/<name>/Model/*.three.json + a binary side file), projected into the fighter viewport.
   The scene file is three's own JSON format (ObjectLoader, core three only), so a stage keeps every material setting
   (bump maps, environment strength, decal offsets, light falloff). Big meshes live in the .bin the JSON names in
   userData.bin: an array written as {bin: [byteOffset, length]} is a view into it. userData.stage carries the render
   settings, the camera and a small room scene for the environment map; lights tagged userData.fire get animated flames. */
(function(){
'use strict';
let three;
const libraries=()=>three||=import('../vendor/three/three.module.js');
const TYPES={Float32Array,Int8Array,Uint8Array,Int16Array,Uint16Array,Uint32Array,Int32Array};
function resolveBinary(json,buffer){
 const view=a=>{if(!a?.array?.bin)return;const [offset,length]=a.array.bin,T=TYPES[a.type];if(!T)throw Error('Stage scene array type '+a.type);
  if(offset+length*T.BYTES_PER_ELEMENT>buffer.byteLength)throw Error('Stage scene binary is too short');a.array=new T(buffer,offset,length);};
 for(const g of json.geometries||[]){const d=g.data;if(!d)continue;for(const a of Object.values(d.attributes||{}))view(a);view(d.index);}
}
class ThreeStage extends KISceneStage{
 async load(){
  const THREE=this.THREE=await libraries(),signal=this.controller.signal;
  const url=new URL(encodeURI(this.definition.model),document.baseURI);
  const response=await fetch(url,{signal});if(!response.ok)throw Error('Stage scene HTTP '+response.status);
  const json=await response.json();
  if(json.userData?.bin){const r=await fetch(new URL(encodeURI(json.userData.bin),url),{signal});if(!r.ok)throw Error('Stage scene binary HTTP '+r.status);resolveBinary(json,await r.arrayBuffer());}
  const settings=json.object?.userData?.stage||{};if(json.object?.userData)delete json.object.userData.stage;
  const scene=await new THREE.ObjectLoader().parseAsync(json);
  if(this.disposed){this.scene=scene;this.collect();this.freeScene();return this;}
  this.scene=scene;this.collect();
  // the baked camera, or the stage's own (stage.json scene.camera: fov, position, target) for the fight framing
  const view={...settings.camera,...this.definition.scene?.camera},fov=view.fov??42,[px,py,pz]=view.position||[0,4.6,21.5],[tx,ty,tz]=view.target||[0,3.3,-5];
  this.camera=new THREE.PerspectiveCamera(fov,16/9,.1,200);this.camera.position.set(px,py,pz);this.camera.lookAt(tx,ty,tz);
  this.cameraBase=this.camera.position.clone();this.targetBase=new THREE.Vector3(tx,ty,tz);this.fovBase=fov;this.introFrom=new THREE.Vector3();this.introTarget=new THREE.Vector3();
  this.mixer=new THREE.AnimationMixer(scene);this.duration=3600;this.animationTime=0;this.twinkles=[];
  this.canvas=document.createElement('canvas');
  const renderer=this.renderer=new THREE.WebGLRenderer({canvas:this.canvas,alpha:false,antialias:true,preserveDrawingBuffer:true});
  renderer.setPixelRatio(1);renderer.setSize(960,720,false);
  // nothing that casts a shadow moves (the fighters are drawn over the scene), so the shadow maps are rendered once
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=settings.exposure??1;
  if(settings.background!==undefined)scene.background=new THREE.Color(settings.background);
  if(settings.room){
   const room=new THREE.ObjectLoader().parse(settings.room),pmrem=new THREE.PMREMGenerator(renderer);
   // roomLight: the baking page's three (r170) and this one (r187) light the room scene about 770x apart (matched on average frame brightness)
   room.traverse(o=>{if(o.isLight)o.intensity*=settings.roomLight??1;});
   this.environment=pmrem.fromScene(room,settings.envBlur??.04);scene.environment=this.environment.texture;
   pmrem.dispose();room.traverse(o=>{o.geometry?.dispose();o.material?.dispose?.();});
  }
  scene.environmentIntensity=settings.environmentIntensity??scene.environmentIntensity;
  this.fires=this.makeFires(settings);
  this.projected=new THREE.Vector3();
  scene.updateMatrixWorld(true);
  return this;
 }
 collect(){
  this.resources={geometries:new Set(),materials:new Set(),textures:new Set()};
  this.scene.traverse(node=>{
   if(node.geometry)this.resources.geometries.add(node.geometry);
   for(const material of node.material?[].concat(node.material):[]){this.resources.materials.add(material);for(const value of Object.values(material))if(value?.isTexture)this.resources.textures.add(value);}
  });
 }
 // the sanctuary page's braziers: rising additive sprites over each tagged light, light flicker on the same clock
 makeFires(settings){
  const THREE=this.THREE,lights=[];this.scene.traverse(o=>{if(o.isLight&&o.userData.fire)lights.push(o);});if(!lights.length)return [];
  const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d'),gr=g.createRadialGradient(32,32,0,32,32,32);
  gr.addColorStop(0,'rgba(255,248,210,1)');gr.addColorStop(.3,'rgba(255,170,45,.8)');gr.addColorStop(.7,'rgba(210,60,10,.25)');gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(0,0,64,64);
  const map=new THREE.CanvasTexture(c);map.colorSpace=THREE.SRGBColorSpace;this.resources.textures.add(map);
  const hot=new THREE.Color(0xfff0b0),cool=new THREE.Color(0xff3a08),scale=settings.fire??1;let seed=1994;
  const random=()=>{seed=seed*1664525+1013904223>>>0;return seed/4294967296;};
  return lights.map(light=>{
   const base=light.position.clone().sub(new THREE.Vector3(0,.9,.6)),parts=[];
   for(let i=0;i<46;i++){const m=new THREE.SpriteMaterial({map,blending:THREE.AdditiveBlending,depthWrite:false,transparent:true}),s=new THREE.Sprite(m);this.resources.materials.add(m);this.scene.add(s);parts.push({s,age:random(),life:.55+random()*.5,ox:0,oz:0,ph:random()*6});}
   return {light,base,parts,intensity:light.userData.base??light.intensity,scale,hot,cool,random};
  });
 }
 stepFires(t,dt){
  for(const f of this.fires||[]){
   const {base:pos,parts}=f;
   for(const p of parts){
    p.age+=dt/p.life;if(p.age>1){p.age-=1;p.ox=(f.random()-.5)*1.1;p.oz=(f.random()-.5)*.8;}
    const a=p.age;p.s.position.set(pos.x+p.ox*(1-a*.8)+Math.sin(t*6+p.ph)*.1*a,pos.y+a*1.9,pos.z+p.oz*(1-a));
    p.s.scale.setScalar(.25+(1-a)*.85);p.s.material.opacity=Math.sin(Math.min(a*3,Math.PI/2))*(1-a)*.95;p.s.material.color.copy(f.hot).lerp(f.cool,a);
   }
   f.light.intensity=f.scale*(f.intensity+Math.sin(t*13)*5+Math.sin(t*7.3+pos.x)*6);
  }
 }
 // same fighter-to-scene mapping as KISceneStage, but for a camera looking down -z: +x arcade is +x in the scene
 // scene.intro {position, target, fov}: where the camera starts at a match's READY; it eases to the fight camera over the
 // intro countdown (the native match's 'intro' phase; this.match is set by the fight screen each frame)
 introAmount(){
  const intro=this.definition.scene?.intro,m=this.match;if(!intro||!m||m.phase!=='intro'||!m.options?.introFrames)return 1;
  const p=Math.max(0,Math.min(1,(1-m.wait/m.options.introFrames-.06)/.84));return p*p*(3-2*p);
 }
 updateCamera(){
  if(!this.camera)return;
  const units=this.definition.scene?.units??67,shift=this.center/units,e=this.introAmount(),intro=this.definition.scene?.intro;
  this.camera.position.copy(this.cameraBase);this.camera.position.x+=shift;this.introTarget.copy(this.targetBase);this.introTarget.x+=shift*(1+(this.definition.scene?.camera?.turn??0));   // camera.turn: aim further out than the camera moves, so it turns toward the side walls
  let fov=this.fovBase;
  if(e<1){this.camera.position.lerpVectors(this.introFrom.set(...intro.position),this.camera.position,e);this.introTarget.lerpVectors(new this.THREE.Vector3(...intro.target),this.introTarget,e);fov=(intro.fov??fov)+(fov-(intro.fov??fov))*e;}
  this.camera.lookAt(this.introTarget);if(this.camera.fov!==fov){this.camera.fov=fov;this.camera.updateProjectionMatrix();}
  const crop=KIVideoStage.crop({videoWidth:1600,videoHeight:900},0,this.framing());
  const view=this.wideCrop(crop);this.camera.setViewOffset(1600,900,view.sx,view.sy,view.sw,view.sh);this.camera.updateMatrixWorld(true);
 }
 point(x,y,z=0){
  const config=this.definition.scene||{},units=config.units??67;
  this.projected.set(x/256/units,(config.floor??0)+y/256/units,(config.lane??0)-z/256/units).project(this.camera);
  return {x:this.isWide()?(this.projected.x+1)*960:240+(this.projected.x+1)*720,y:(1-this.projected.y)*540};
 }
 // Rendered at most scene.resolution pixels high (default 720) and filtered up: a lit scene with dozens of lights is
 // fill-rate bound, and at the display's full height it would halve the frame rate.
 renderScene(gl){
  const t=this.animationTime,dt=Math.max(0,Math.min(.1,t-(this.fireTime??t)));this.fireTime=t;this.stepFires(t,dt);
  const cap=this.definition.scene?.resolution??720,height=Math.max(360,Math.min(cap,gl.canvas?.height||720)),width=Math.round(height*(this.isWide()?16/9:4/3));
  if(this.canvas.width!==width||this.canvas.height!==height){gl.flush?.();if(this.texture)gl.free(this.texture);this.texture=null;this.renderer.setSize(width,height,false);}
  this.updateCamera();this.renderer.render(this.scene,this.camera);
  if(this.texture)gl.updateTexture(this.texture,this.canvas);else{this.texture=gl.texture(this.canvas);this.gl=gl;}
 }
 draw(gl){if(this.introAmount()<1)this.drawKey=null;return super.draw(gl);}
 freeScene(){this.environment?.dispose();this.environment=null;this.fires=null;super.freeScene();}
}
ThreeStage.test=file=>/\.three\.json$/i.test(file||'');
// one place that picks the class for a model stage (GLB scene, baked three.js scene, or the KI mesh format)
globalThis.KIModelStageClass=file=>ThreeStage.test(file)?ThreeStage:/\.glb$/i.test(file||'')?KISceneStage:KIMeshStage;
globalThis.KIThreeStage=ThreeStage;
})();
