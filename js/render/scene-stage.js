/* Animated glTF scenery, projected into the native fighter viewport. */
(function(){
'use strict';
let modules;
function libraries(){
 return modules ||= Promise.all([
  import('../vendor/three/three.module.js'),
  import('../vendor/three/GLTFLoader.js'),
  import('../vendor/three/BufferGeometryUtils.js')
 ]);
}
class SceneStage extends KIVideoStage{
 async load(){
  const [THREE,{GLTFLoader},{mergeGeometries}]=await libraries();
  this.THREE=THREE;
  const url=new URL(encodeURI(this.definition.model),document.baseURI);
  const response=await fetch(url,{signal:this.controller.signal});
  if(!response.ok)throw Error('Stage scene HTTP '+response.status);
  const gltf=await new GLTFLoader().parseAsync(await response.arrayBuffer(),new URL('.',url).href);
  this.scene=new THREE.Scene();
  this.scene.add(gltf.scene);
  this.resources={geometries:new Set(),materials:new Set(),textures:new Set()};
  this.scene.traverse(node=>{
   if(node.geometry)this.resources.geometries.add(node.geometry);
   for(const material of node.material?(Array.isArray(node.material)?node.material:[node.material]):[]){
    this.resources.materials.add(material);
    for(const value of Object.values(material))if(value?.isTexture)this.resources.textures.add(value);
   }
  });
  if(this.disposed){this.freeScene();return this;}
  this.camera=gltf.cameras[0];
  if(!this.camera?.isPerspectiveCamera)throw Error('Stage scene needs a perspective camera');
  this.scene.updateMatrixWorld(true);
  this.cameraBase=this.camera.position.clone();
  this.mixer=new THREE.AnimationMixer(this.scene);
  for(const clip of gltf.animations)this.mixer.clipAction(clip).play();
  this.duration=Math.max(0,...gltf.animations.map(clip=>clip.duration));
  this.animationTime=0;
  this.mixer.setTime(0);
  this.scene.updateMatrixWorld(true);
  this.batchScene(gltf.animations,mergeGeometries);
  this.lightScene();
  this.canvas=document.createElement('canvas');
  this.renderer=new THREE.WebGLRenderer({canvas:this.canvas,alpha:false,antialias:true,preserveDrawingBuffer:true});
  this.renderer.setSize(960,720,false);
  this.renderer.shadowMap.enabled=true;
  this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  this.renderer.setPixelRatio(1);
  this.renderer.outputColorSpace=THREE.SRGBColorSpace;
  this.renderer.toneMapping=THREE.ACESFilmicToneMapping;
  this.renderer.toneMappingExposure=1;
  this.scene.background=new THREE.Color(0x080e1d);
  this.projected=new THREE.Vector3();
  return this;
 }
 batchScene(animations,mergeGeometries){
  const THREE=this.THREE,animated=new Set(),groups=new Map(),snow=[];
  for(const clip of animations)for(const track of clip.tracks){
   const name=THREE.PropertyBinding.parseTrackName(track.name).nodeName;
   const node=THREE.PropertyBinding.findNode(this.scene,name);
   if(node)animated.add(node);
  }
  const meshes=[];
  this.scene.traverse(node=>{if(node.isMesh)meshes.push(node);});
  for(const mesh of meshes){
   if(/^Exterior[_ ]snowflake/.test(mesh.name)){snow.push(mesh);continue;}
   if(mesh.isSkinnedMesh||mesh.morphTargetInfluences||animated.has(mesh)||Array.isArray(mesh.material))continue;
   let parent=mesh.parent;
   while(parent&&!animated.has(parent))parent=parent.parent;
   parent||=this.scene;
   const transform=new THREE.Matrix4().copy(parent.matrixWorld).invert().multiply(mesh.matrixWorld);
   let geometry=mesh.geometry.clone().applyMatrix4(transform);
   if(geometry.index){
    const flat=geometry.toNonIndexed();
    geometry.dispose();
    geometry=flat;
   }
   const key=parent.uuid+mesh.material.uuid+Object.keys(geometry.attributes).sort().join(',');
   if(!groups.has(key))groups.set(key,{parent,material:mesh.material,geometries:[]});
   groups.get(key).geometries.push(geometry);
   mesh.visible=false;
  }
  for(const {parent,material,geometries} of groups.values()){
   const merged=mergeGeometries(geometries);
   if(!merged)throw Error('Stage geometry could not be batched');
   this.resources.geometries.add(merged);
   parent.add(new THREE.Mesh(merged,material));
   for(const geometry of geometries)geometry.dispose();
  }
  if(snow.length){
   this.snowNodes=snow;
   this.snow=new THREE.InstancedMesh(snow[0].geometry,snow[0].material,snow.length);
   this.snow.frustumCulled=false;
   this.scene.add(this.snow);
   for(const node of snow)node.visible=false;
  }
 }
 lightScene(){
  const THREE=this.THREE;
  this.scene.traverse(node=>{if(node.isLight)node.intensity*=.003;});
  this.scene.add(new THREE.HemisphereLight(0x9eb9eb,0x302019,.4));
  for(const [color,intensity,x,y,z] of [
   [0xff7733,1.7,5,3,-1],[0x668aff,1.6,-5,8,6],[0xb8cfff,.65,0,5,-5]
  ]){
   const light=new THREE.DirectionalLight(color,intensity);
   light.position.set(x,y,z);
   light.target.position.set(0,2,0);
   if(color===0x668aff){
    light.castShadow=true;
    light.shadow.mapSize.set(1024,1024);
    Object.assign(light.shadow.camera,{left:-12,right:12,top:12,bottom:-12,near:.5,far:40});
    light.shadow.normalBias=.03;
    light.shadow.bias=-.0001;
   }
   this.scene.add(light,light.target);
  }
  this.scene.traverse(node=>{
   if(!node.isMesh||node===this.snow)return;
   const material=Array.isArray(node.material)?node.material[0]:node.material;
   const luminous=material.emissiveIntensity>1||material.name.startsWith('Starry winter sky')||material.name==='Falling exterior snow';
   node.castShadow=!luminous;
   node.receiveShadow=!luminous;
  });
  this.twinkles=[...this.resources.materials].filter(m=>m.name.startsWith('Warm tree twinkle')).map(m=>({material:m,base:m.emissiveIntensity}));
  for(const material of this.resources.materials){
   if(material.name==='igły')material.color.setRGB(.35,.6,.35);
   if(material.transparent&&material.map){material.alphaTest=.04;material.transparent=false;material.depthWrite=true;material.needsUpdate=true;}
  }
 }
 updateCamera(){
  if(!this.camera)return;
  const units=this.definition.scene?.units??67;
  this.camera.position.copy(this.cameraBase);
  this.camera.position.x-=this.center/units;
  const crop=KIVideoStage.crop({videoWidth:1600,videoHeight:900},0,this.framing());
  const view=this.wideCrop(crop);this.camera.setViewOffset(1600,900,view.sx,view.sy,view.sw,view.sh);
  this.camera.updateMatrixWorld(true);
 }
 // Widescreen (native-stage.js widescreen, fixed when the stage first draws): the camera keeps its height and sees a
 // 16:9 window (a third wider) round the same centre, drawn across the full 1920-wide view
 isWide(){return this.wideMode??=!!globalThis.KINativeStage?.widescreen?.();}
 wideCrop(c){if(!this.isWide())return c;const extra=c.sw/6;return {...c,sx:c.sx-extra,sw:c.sw+2*extra};}
 hasSides(){return this.isWide()&&!!this.texture;}
 drawSides(){}
 point(x,y,z=0){
  const config=this.definition.scene||{},units=config.units??67;
  this.projected.set(-x/256/units,(config.floor??1.1)+y/256/units,-(config.lane??7)-z/256/units).project(this.camera);
  return {x:this.isWide()?(this.projected.x+1)*960:240+(this.projected.x+1)*720,y:(1-this.projected.y)*540};
 }
 view(){
  const view=super.view();
  if(!this.camera)return view;
  this.updateCamera();
  const origin=this.point(0,0),up=this.point(0,256);
  view.floor=origin.y;
  view.scale=Math.abs(up.y-origin.y);
  view.point=(x,y,z)=>({...this.point(x,y,z),scale:view.scale});
  view.project=i=>{
   const actor=this.actors?.[i];
   if(!actor)return null;
   const x=actor.read(4,4)|0,y=actor.read(12,4)|0,z=actor.read(8,4)|0;
   const position=this.point(x,y,z),floor=this.point(x,0,z),up=this.point(x,y+256,z);
   return {...position,floor:floor.y,scale:Math.abs(up.y-position.y)};
  };
  return view;
 }
 reset(actors,frame=0){
  this.actors=actors;
  this.animationTime=0;
  this.paused=false;
  this.mixer?.setTime(0);
  return super.reset(actors,frame);
 }
 advance(actors,frame){
  const elapsed=Math.max(0,Math.min(4,frame-(this.clock??frame)));
  this.actors=actors;
  if(!this.paused)this.animationTime=(this.animationTime+elapsed/60)%(this.duration||60);
  return super.advance(actors,frame);
 }
 setPaused(paused){this.paused=paused;}
 prepare(gl){if(this.renderer&&!this.disposed)this.renderScene(gl);}
 renderScene(gl){
  const height=Math.max(360,Math.min(2160,gl.canvas?.height||720)),width=Math.round(height*(this.isWide()?16/9:4/3));
  if(this.canvas.width!==width||this.canvas.height!==height){
   gl.flush?.();
   if(this.texture)gl.free(this.texture);
   this.texture=null;
   this.renderer.setSize(width,height,false);
  }
  this.mixer.setTime(this.animationTime);
  this.scene.updateMatrixWorld(true);
  if(this.snowNodes)for(let i=0;i<this.snowNodes.length;i++)this.snow.setMatrixAt(i,this.snowNodes[i].matrixWorld);
  if(this.snow)this.snow.instanceMatrix.needsUpdate=true;
  for(let i=0;i<this.twinkles.length;i++){
   const {material,base}=this.twinkles[i];
   material.emissiveIntensity=base*(.86+.14*Math.sin(this.animationTime*Math.PI*2/5+i*.55));
  }
  this.updateCamera();
  this.renderer.render(this.scene,this.camera);
  if(this.texture)gl.updateTexture(this.texture,this.canvas);
  else{this.texture=gl.texture(this.canvas);this.gl=gl;}
 }
 draw(gl){
  if(!this.renderer||this.disposed)return super.draw(gl);
  const key=[this.animationTime,this.center,this.verticalOffset,gl.canvas?.height].join(',');
  if(!this.texture||this.drawKey!==key){this.renderScene(gl);this.drawKey=key;}
  if(this.isWide())gl.draw(this.texture,0,this.shakeY||0,1920,1080,{add:false,filter:true});else gl.draw(this.texture,240,this.shakeY||0,1440,1080,{add:false,filter:true});
  return this.view();
 }
 freeScene(){
  this.mixer?.stopAllAction();
  if(this.scene)this.mixer?.uncacheRoot(this.scene);
  for(const texture of this.resources?.textures||[]){texture.source?.data?.close?.();texture.dispose();}
  for(const material of this.resources?.materials||[])material.dispose();
  for(const geometry of this.resources?.geometries||[])geometry.dispose();
  this.snow?.dispose();
  this.renderer?.dispose();
  this.renderer?.forceContextLoss();
  this.scene=this.camera=this.renderer=this.mixer=this.resources=this.snow=this.snowNodes=this.canvas=null;
 }
 release(){if(this.disposed)return;super.release();this.freeScene();this.actors=null;}
}
globalThis.KISceneStage=SceneStage;
})();
