/* Animated model presentation over the native KI2 fighter simulation. */
(function(){
'use strict';
const SIZE=512,SPAN=4.8,TOP=3.4,PIXELS=64;
const AIR=new Set([13,29,30,44,46,47,67,68,73,74,79,94,97,103]);
let libraries;
const assets=new Map(),propAssets=new Map();
function modules(){return libraries ||= Promise.all([
 import('../vendor/three/three.module.js'),import('../vendor/three/GLTFLoader.js'),import('../vendor/three/SkeletonUtils.js')
]);}
async function asset(character){
 const key=character.model.url;
 if(!assets.has(key))assets.set(key,(async()=>{
  const [THREE,{GLTFLoader},{clone}]=await modules();
  const url=new URL(key,document.baseURI);
  const [response,meta]=await Promise.all([fetch(url),fetch(character.model.animations).then(r=>{if(!r.ok)throw Error('Model animation metadata HTTP '+r.status);return r.json();})]);
  if(!response.ok)throw Error('Fighter model HTTP '+response.status);
  const gltf=await new GLTFLoader().parseAsync(await response.arrayBuffer(),new URL('.',url).href);
  return {THREE,clone,gltf,meta,recolors:new Map()};
 })().catch(error=>{assets.delete(key);throw error;}));
 return assets.get(key);
}
// Alternate colours (character.model.colors[i]; a missing entry is the original look). 'red-green' swaps the red cloth for
// Christmas green. Measured on Santa Jago's textures: the reds sit at hue -15..10 deg with saturation ~0.9, skin at 20..45 deg
// with saturation ~0.46, so the mask keys on hue and saturation together (reds ~98% swapped, skin bands untouched).
const smooth=(e0,e1,x)=>{const t=Math.max(0,Math.min(1,(x-e0)/(e1-e0)));return t*t*(3-2*t);};
function hsv(h,s,v){h=((h%360)+360)%360/60;const i=Math.floor(h)%6,f=h-Math.floor(h),p=v*(1-s),q=v*(1-s*f),t=v*(1-s*(1-f));return [[v,t,p],[q,v,p],[p,v,t],[p,q,v],[t,p,v],[v,p,q]][i];}
const RECOLOR={
 'deep-red'(data){
  for(let i=0;i<data.length;i+=4){
   const w=outfitWeights(data[i]/255,data[i+1]/255,data[i+2]/255)[0];
   for(let c=0;c<3;c++)data[i+c]=Math.round(data[i+c]*(1-.30*w));
  }
 },
 'red-green'(data){
  for(let i=0;i<data.length;i+=4){
   const r=data[i]/255,g=data[i+1]/255,b=data[i+2]/255,mx=Math.max(r,g,b),d=mx-Math.min(r,g,b);
   if(d<1e-6||mx!==r)continue;
   const h=60*(g-b)/d,s=d/mx,w=(h<0?smooth(-30,-18,h):1-smooth(10,18,h))*smooth(.5,.68,s)*smooth(.04,.1,mx);
   if(w<=0)continue;
   const n=hsv(h+125,s,mx*.88);
   data[i]=Math.round((r+(n[0]-r)*w)*255);data[i+1]=Math.round((g+(n[1]-g)*w)*255);data[i+2]=Math.round((b+(n[2]-b)*w)*255);
  }
 },
};
// Outfit colours (Santa Jago 3-8, {suit, trim} sRGB 0-1): the red cloth becomes the suit colour and the cream fur trim
// the trim colour, each keeping the texture's own shading (value relative to the red's median 0.52 / the fur's 0.84);
// belts, boots and buckles (dark, or saturated brown) are untouched. Fur: saturation 0.14-0.28, hue 21-39 deg, value 0.73-0.87.
function outfitWeights(r,g,b){   // [suit (red cloth), trim (cream fur)] weights of one pixel, 0-1
 const mx=Math.max(r,g,b),d=mx-Math.min(r,g,b),s=mx>0?d/mx:0;
 let h=0;if(d>1e-6){h=mx===r?60*(g-b)/d:mx===g?120+60*(b-r)/d:240+60*(r-g)/d;if(h>180)h-=360;}
 const wr=mx===r&&d>1e-6?(h<0?smooth(-30,-18,h):1-smooth(10,18,h))*smooth(.5,.68,s)*smooth(.04,.1,mx):0;
 return [wr,(1-smooth(.3,.4,s))*smooth(.42,.6,mx)*(1-wr)];
}
function outfit({suit,trim}){
 return data=>{
  for(let i=0;i<data.length;i+=4){
   const r=data[i]/255,g=data[i+1]/255,b=data[i+2]/255,mx=Math.max(r,g,b),[wr,wt]=outfitWeights(r,g,b);
   if(wr<=0&&wt<=0)continue;
   const kr=Math.min(1.25,mx/.52),kt=Math.min(1.15,mx/.84),o=[r,g,b];
   for(let c=0;c<3;c++){let v=o[c];v+=(Math.min(1,suit[c]*kr)-v)*wr;v+=(Math.min(1,trim[c]*kt)-v)*wt;data[i+c]=Math.round(v*255);}
  }
 };
}
const OUTFIT={purple:[.40,.12,.58],black:[.13,.13,.15],pink:[.98,.45,.72],blue:[.10,.28,.80],red:[.80,.08,.08],silver:[.72,.74,.79],gold:[.95,.60,.02]};
for(const [suit,trim] of [['purple','gold'],['black','gold'],['pink','silver'],['blue','red'],['silver','gold'],['gold','silver']])RECOLOR[suit+'-'+trim]=outfit({suit:OUTFIT[suit],trim:OUTFIT[trim]});
// Reflective outfits ({metal: true}: Silver, Gold): a metalness/roughness map (glTF channels: G roughness, B metalness)
// that makes the suit and trim polished metal (metalness 1, roughness 0.28) while belts, boots and skin stay matte cloth
// (roughness 0.85), plus a studio environment to reflect: neutral grey sky above, bright horizon band with soft-box lights, dark floor.
function metalMask(data){
 for(let i=0;i<data.length;i+=4){
  const [wr,wt]=outfitWeights(data[i]/255,data[i+1]/255,data[i+2]/255),m=Math.min(1,wr+wt);
  data[i]=0;data[i+1]=Math.round((.85-.57*m)*255);data[i+2]=Math.round(m*255);data[i+3]=255;
 }
}
let studio;
function studioEnvironment(THREE){
 if(studio)return studio;
 const canvas=document.createElement('canvas');canvas.width=512;canvas.height=256;const ctx=canvas.getContext('2d');
 const sky=ctx.createLinearGradient(0,0,0,256);
 for(const [at,colour] of [[0,'#56657c'],[.32,'#b4bcc8'],[.47,'#f0f0f0'],[.53,'#d6d6d6'],[.6,'#6a6a6a'],[1,'#2a2a2a']])sky.addColorStop(at,colour);
 ctx.fillStyle=sky;ctx.fillRect(0,0,512,256);ctx.fillStyle='#ffffff';
 for(const x of [40,170,300,430]){ctx.globalAlpha=.8;ctx.fillRect(x,58,46,40);}
 ctx.globalAlpha=1;
 studio=new THREE.CanvasTexture(canvas);studio.mapping=THREE.EquirectangularReflectionMapping;studio.colorSpace=THREE.SRGBColorSpace;
 return studio;
}
// Props (character.model.props): extra GLB objects shown on chosen clip frames, placed in the model's space (glTF axes:
// x forward, y up, z toward the camera). {url, keys: [entry keys], frames: [first, last], position, rotationY (deg), rotationX (deg, tilt
// about the forward axis, applied after the turn: shows the top toward the camera), scale,
// pop: frames to scale in/out, bob: metres of float, grounded: hidden while airborne, mirrorOnFlip: un-mirror text on
// a left-facing draw}. Santa Jago: the naughty/nice scroll in his taunt, the sled under his forward slide.
async function propAsset(url){
 if(!propAssets.has(url))propAssets.set(url,(async()=>{const [,{GLTFLoader}]=await modules();return new GLTFLoader().loadAsync(new URL(url,document.baseURI).href);})().catch(error=>{propAssets.delete(url);throw error;}));
 return propAssets.get(url);
}
function recolored(shared,name,texture,recolor=RECOLOR[name]){
 const key=name+'|'+texture.uuid;
 if(!shared.recolors.has(key)){
  const image=texture.image,canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0);
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);recolor(pixels.data);ctx.putImageData(pixels,0,0);
  // clone() shares the image Source; give the copy its own so the original colour keeps its texture
  const copy=texture.clone();copy.source=new texture.source.constructor(canvas);if(recolor===metalMask)copy.colorSpace=shared.THREE.NoColorSpace;copy.needsUpdate=true;shared.recolors.set(key,copy);
 }
 return shared.recolors.get(key);
}
class ModelFighter{
 constructor(gl,character,color=0){this.gl=gl;this.character=character;this.color=color;this.ready=this.load();}
 async load(){
  const shared=await asset(this.character),{THREE,clone,gltf,meta}=shared;
  if(this.disposed)return this;
  this.THREE=THREE;this.shared=shared;this.model=clone(gltf.scene);this.scene=new THREE.Scene();this.scene.add(this.model);
  const presentation=this.character.model.presentation;
  if(presentation){this.model.rotation.y=(presentation.rotationY||0)*Math.PI/180;this.model.scale.setScalar(presentation.scale||1);}
  this.materials=new Set();const cloth=new Map();this.colorMaterials=new Map();this.solidColorMaterials=new Map();
  // never left out as "off screen": a clip carries the body metres away from where three.js expects the mesh to be
  this.model.traverse(node=>{if(node.isSkinnedMesh)node.frustumCulled=false;});
  this.model.traverse(node=>{if(!node.isMesh)return;const replace=material=>{
   const isCloth=this.character.model.clothMaterials?.includes(material.name);
   if(!isCloth)return material;   // colours recolour the outfit only (not the candy cane, skin or hair)
   if(!cloth.has(material)){
    const copy=material.clone();copy.metalness=0;copy.roughness=presentation?.clothRoughness??.85;
    if(presentation?.clothSheen!=null&&'sheen' in copy)copy.sheen=presentation.clothSheen;
    if(presentation?.clothSpecular!=null&&'specularIntensity' in copy)copy.specularIntensity=presentation.clothSpecular;
    cloth.set(material,copy);this.materials.add(copy);if(copy.map)this.colorMaterials.set(copy,copy.map);else this.solidColorMaterials.set(copy,copy.color.clone());
   }return cloth.get(material);
  };node.material=Array.isArray(node.material)?node.material.map(replace):replace(node.material);});
  // colors[n].textures {texture name: image file}: a fighter whose other colors are whole textures (KI 2013)
  this.colorTextures=new Map();
  for(const [index,spec]of(this.character.model.colors||[]).entries())for(const [name,url]of Object.entries(spec?.textures||{})){
   const image=await new THREE.TextureLoader().loadAsync(url);
   this.colorTextures.set(index+'|'+name,image.image);
  }
  if(this.colorTextures.size){const own=new Map();this.model.traverse(node=>{if(!node.isMesh)return;const copy=material=>{if(!own.has(material))own.set(material,material.clone());return own.get(material);};
   node.material=Array.isArray(node.material)?node.material.map(copy):copy(node.material);});this.texturedMaterials=[...own.values()].filter(material=>material.map).map(material=>[material,material.map]);}
  if(this.disposed)return this;
  this.applyColor();
  const light=presentation?.lightIntensity??1;
  this.scene.add(new THREE.AmbientLight(0xffffff,2*light));
  this.scene.add(new THREE.HemisphereLight(0xdce8ff,0x665040,2*light));
  const key=new THREE.DirectionalLight(0xffead4,3*light);key.position.set(-2,4,5);this.scene.add(key);
  this.camera=new THREE.OrthographicCamera(-SPAN/2,SPAN/2,TOP,TOP-SPAN,.1,30);
  this.camera.position.set(0,0,6);this.camera.lookAt(0,0,0);
  this.canvas=document.createElement('canvas');
  this.renderer=new THREE.WebGLRenderer({canvas:this.canvas,alpha:true,antialias:true,preserveDrawingBuffer:true});
  this.renderer.setPixelRatio(1);this.renderer.setSize(SIZE,SIZE,false);this.renderer.setClearColor(0,0);
  this.renderer.outputColorSpace=THREE.SRGBColorSpace;this.renderer.toneMapping=THREE.ACESFilmicToneMapping;
  this.mixer=new THREE.AnimationMixer(this.model);this.entries=new Map(meta.entries.map(e=>[e.key,e]));
  this.byAnimation=new Map();for(const e of meta.entries){const id=+e.key.split(':')[1];if(!this.byAnimation.has(id)||e.key.startsWith('main:'))this.byAnimation.set(id,e);}
  this.clips=new Map(gltf.animations.map(clip=>[clip.name,clip]));
  if(!this.clips.size)this.clips.set('__static_pose__',new THREE.AnimationClip('__static_pose__',0,[]));
  this.vector=new THREE.Vector3();
  this.derivedClips=new Map();
  for(const e of meta.entries.filter(e=>e.standingLowerBody)){
   const source=this.clips.get(e.action),idle=this.clips.get(e.standingLowerBody);if(!source||!idle)continue;
   const lower=name=>/^bind_(root|hips|(?:left|right)_(?:thigh|calf|ankle|toe))/.test(name.split('.')[0]);
   const derived=source.clone();derived.name=e.key+' standing lower body';derived.tracks=derived.tracks.filter(t=>!lower(t.name));
   for(const track of idle.tracks.filter(t=>lower(t.name))){const constant=track.clone(),n=track.getValueSize();constant.times=new Float32Array([0,source.duration]);constant.values=new Float32Array([...track.values.slice(0,n),...track.values.slice(0,n)]);derived.tracks.push(constant);}
   this.derivedClips.set(e.key,derived);
  }
  this.rootBone=this.model.getObjectByName('bind_root');
  this.motionBone=this.model.getObjectByName(presentation?.motionBone||'bind_root');
  this.props=[];
  for(const spec of this.character.model.props||[]){
   try{const gltf=await propAsset(spec.url);const object=gltf.scene.clone(true);object.visible=false;this.scene.add(object);
    if(spec.gulp)object.traverse(n=>{if(n.isMesh)n.material=n.material.clone();});   // own materials: the gulp glow is per fighter
    let mixer=null,action=null;
    if(spec.animation){const clip=gltf.animations.find(a=>a.name===spec.animation.name);if(clip){mixer=new THREE.AnimationMixer(object);action=mixer.clipAction(clip);action.setLoop(THREE.LoopOnce,1);action.clampWhenFinished=true;action.play();}}
    if(spec.brightness)object.traverse(n=>{if(n.isMesh){n.material=n.material.clone();n.material.color.multiplyScalar(spec.brightness);if(spec.toneMapped===false)n.material.toneMapped=false;this.materials.add(n.material);}});
    if(spec.lightSize)object.traverse(n=>{if(!n.isMesh)return;const count=spec.verticesPerLight||6,geometry=n.geometry.clone(),position=geometry.attributes.position.clone();geometry.setAttribute('position',position);
     for(let first=0;first<position.count;first+=count){const end=Math.min(first+count,position.count),center=new THREE.Vector3();for(let i=first;i<end;i++)center.add(new THREE.Vector3().fromBufferAttribute(position,i));center.divideScalar(end-first);for(let i=first;i<end;i++){const p=new THREE.Vector3().fromBufferAttribute(position,i).sub(center).multiplyScalar(spec.lightSize).add(center);position.setXYZ(i,p.x,p.y,p.z);}}
     position.needsUpdate=true;geometry.computeBoundingBox();geometry.computeBoundingSphere();n.geometry=geometry;(this.ownedGeometries||=new Set()).add(geometry);});
    this.props.push({spec,object,mixer,action});}
   catch(error){console.warn('Model prop failed',spec.url,error);}
  }
  this.pose({animation:0,time:0});this.model.updateMatrixWorld(true);
  this.idleHeight=this.rootBone?.getWorldPosition(this.vector).y||0;
  this.idleMotion=this.motionBone?.getWorldPosition(new THREE.Vector3());
  this.loaded=true;return this;
 }
 setColor(color){if(color===this.color)return;this.color=color;if(this.colorMaterials)this.applyColor();}
 applyColor(){
  for(const [material,original]of this.texturedMaterials||[]){
   // ("name*": the picture for a see-through material of the same texture name, with its cut-outs)
   const clear=material.transparent||material.alphaTest>0,image=clear&&this.colorTextures.get(this.color+'|'+original.name+'*')||this.colorTextures.get(this.color+'|'+original.name),key='image|'+this.color+'|'+original.uuid+clear;
   let map=original;
   if(image){map=this.shared.recolors.get(key);if(!map){map=original.clone();map.source=new original.source.constructor(image);map.needsUpdate=true;this.shared.recolors.set(key,map);}}
   material.map=map;material.needsUpdate=true;
  }
  const spec=this.character.model.colors?.[this.color],name=spec?.recolor||this.character.model.baseRecolor;
  // Authored cloth can use a constant albedo as well as a texture (Santa Orchid's bodice and trim).
  for(const [material,original] of this.solidColorMaterials){
   const match=this.character.model.colorMatch?.[material.name],base=match?[...this.solidColorMaterials].find(([m])=>m.name===match)?.[1]||original:original;
   const rgb=base.clone().convertLinearToSRGB(),data=new Uint8ClampedArray([rgb.r*255,rgb.g*255,rgb.b*255,255]);
   if(name&&RECOLOR[name])RECOLOR[name](data);
   material.color.setRGB(data[0]/255,data[1]/255,data[2]/255,this.THREE.SRGBColorSpace);
   material.userData.solidMatte||={metalness:material.metalness,roughness:material.roughness};
   Object.assign(material,spec?.metal?{metalness:1,roughness:.28,envMap:studioEnvironment(this.THREE),envMapIntensity:1}:{...material.userData.solidMatte,envMap:null});
   material.needsUpdate=true;
  }
  for(const [material,original] of this.colorMaterials){
   const map=name&&RECOLOR[name]?recolored(this.shared,name,original):original;
   if(material.map!==map){material.map=map;material.needsUpdate=true;}
   material.userData.matte||={metalnessMap:material.metalnessMap,roughnessMap:material.roughnessMap,metalness:material.metalness,roughness:material.roughness};
   const metal=spec?.metal?recolored(this.shared,'metal',original,metalMask):null,m=material.userData.matte;
   if(metal?material.metalnessMap!==metal:material.envMap){
    Object.assign(material,metal?{metalnessMap:metal,roughnessMap:metal,metalness:1,roughness:1,envMap:studioEnvironment(this.THREE),envMapIntensity:1}:{...m,envMap:null});
    material.needsUpdate=true;
   }
  }
 }
 // Real-time moves (Santa block 16): an entry with a `timeline` plays its source animation by elapsed engine ticks instead of by
 // native sprite frame (those native frames run ping-pong or out of order). A sequence starts when the fighter enters an
 // animation listed in timeline.starts ([anim, minFrame]) from a different one, and lasts while it stays in timeline.group.
 // timeline.points maps elapsed ticks to clip seconds (the strike peak sits on the native hit tick). Variants: `alternate`
 // swaps to another key on every other start (quick punch 1 / 2); `pick` takes another key when an actor RAM byte read at the
 // start matches (Laser Blade: MP and FP run different move scripts).
 timelinePose(state){
  if(state.tick==null||state.key||(state.bank&&state.bank!=='main')){this.seq=this.prevAnim=null;return null;}
  const animation=state.animation||0,frame=state.frame||1,tick=state.tick,s=this.seq;
  const continued=this.prevAnim!=null&&tick>=this.prevTick&&tick-this.prevTick<=4;
  const animChanged=animation!==this.prevAnim;let fresh=!continued||animChanged;this.prevAnim=animation;this.prevTick=tick;
  // `restart` (normals): mashing re-runs the move inside the same animation; the move script word (actor 0x20-0x21) jumps back
  // only then (Laser Blade / Fierce moves never jump back), so a backward jump starts the clip (and the QP 1 / 2 swap) again.
  const pc=state.read?state.read(0x20)|state.read(0x21)<<8:0;
  // a different move entering the group's next animation (actor 0x1E = KI2 move id) is a new move, not a run-on: a
  // Candy Cane (Laser Blade, 50 / 113) cancelled out of a one-tick Down + FP (36, group 56 / 81 / 101) gets its own clip
  const moveNow=state.read?state.read(0x1E):0,newMove=animChanged&&s?.move!=null&&moveNow!==0&&moveNow!==s.move;   // 0: no move id (the Ultra clears it mid-move)
  if(s&&continued&&s.group.includes(animation)&&!newMove){
   if(!(s.restart&&animation===s.anim&&pc<s.pc)){
    const was=s.frame;s.pc=pc;s.frame=frame;
    // `chain` (quick punch, MP): a re-press extends the move into a second punch (native frames crossing up to
    // chain.frame; MP opens on frame 33, which is not a crossing) -> its own clip
    if(s.chain&&!s.chained&&animation===s.anim&&frame>=s.chain.frame&&was<s.chain.frame){const e=this.entries.get(s.chain.key);if(e)return this.seq={...s,entry:e,points:e.timeline.points,start:tick,chained:true};}
    return s;
   }
   fresh=true;
  }
  this.seq=null;if(!fresh)return null;
  this.timelines||=[...this.entries.values()].filter(e=>e.timeline?.starts);   // variants (alternate / pick targets) carry points only
  const has=c=>!c||(state.read&&state.read(c.offset)===c.value);   // `when`: only for one move script (F+FK enters through the MK animation)
  const base=this.timelines.find(e=>e.timeline.starts.some(([a,f,m])=>a===animation&&frame>=f&&(m==null||frame<=m))&&has(e.timeline.when));
  if(!base)return null;
  const t=base.timeline;let entry=base;
  if(t.alternate){this.alternated||={};this.alternated[base.key]=!this.alternated[base.key];if(!this.alternated[base.key])entry=this.entries.get(t.alternate)||base;}
  if(t.pick&&state.read&&state.read(t.pick.offset)===t.pick.value)entry=this.entries.get(t.pick.key)||base;
  return this.seq={entry,group:t.group,points:(entry.timeline||t).points,start:tick,restart:!!t.restart,chain:t.chain,anim:animation,pc,frame,move:state.read?state.read(0x1E):null};
 }
 pose(state){
  const seq=this.timelinePose(state);
  if(seq){
   const e=state.tick-seq.start,p=seq.points;let time=p[p.length-1][1];
   for(let i=1;i<p.length;i++)if(e<=p[i][0]){const [a,ta]=p[i-1],[b,tb]=p[i];time=ta+(tb-ta)*Math.max(0,Math.min(1,(e-a)/(b-a||1)));break;}
   state={...state,key:seq.entry.key,time,clamp:true};
  }
  const bank=state.bank??'main',animation=state.animation||0;
  const entry=(state.key&&this.entries.get(state.key))||this.entries.get(bank+':'+animation+':0')||this.entries.get('main:'+animation+':0')||this.byAnimation.get(animation)||this.entries.get('main:0:0');
  const clip=this.derivedClips.get(entry?.key)||this.clips.get(entry?.action);if(!clip)return;
  if(this.clip!==clip){this.action?.stop();this.clip=clip;this.action=this.mixer.clipAction(clip);this.action.reset().setLoop(this.THREE.LoopOnce,1);this.action.clampWhenFinished=true;this.action.play();this.action.paused=true;}
  const times=entry.pose_times||[];
  let time=state.time;
  if(state.progress!=null){time=clip.duration*Math.max(0,Math.min(1,state.progress));state={...state,clamp:true};}
  if(time==null&&entry.loop&&state.tick!=null)time=state.tick/60;
  if(time==null&&entry.normalizedNativeFrames){const count=this.shared.meta.nativeFrames?.[animation]||entry.frames;time=clip.duration*Math.max(0,Math.min(1,((state.frame||1)-1)/Math.max(1,count-1)));state={...state,clamp:true};}
  if(time==null){const frame=Math.max(0,Math.min(times.length-1,(state.frame||1)-1));time=times[frame]||0;}
  else time=clip.duration>0?(state.clamp?Math.min(time,clip.duration):time%clip.duration):0;
  this.action.time=Math.max(0,Math.min(clip.duration,time));this.mixer.update(0);
  this.model.position.set(0,0,0);this.model.updateMatrixWorld(true);
  const presentation=this.character.model.presentation;
  if(presentation?.stripHorizontalMotion&&this.motionBone&&this.idleMotion){
   const motion=this.motionBone.getWorldPosition(this.vector);this.model.position.x=this.idleMotion.x-motion.x;this.model.position.z=this.idleMotion.z-motion.z;
  }
  // Native physics already positions the actor in the air. Remove the standalone preview's
  // baked vertical root arc so jumps are not applied twice; retain all limb articulation.
  if((state.stripVerticalMotion||state.height>0&&presentation?.airAnimations?.includes(animation))&&this.motionBone&&this.idleMotion){
   const dy=this.motionBone.getWorldPosition(this.vector).y-this.idleMotion.y;this.model.position.y=state.stripVerticalMotion&&!state.preserveVerticalCrouch?-dy:-Math.max(0,dy);
  }else if(!presentation?.airAnimations&&state.height>0&&AIR.has(animation)&&this.rootBone&&this.idleHeight!=null){
   this.model.position.y=-Math.max(0,this.rootBone.getWorldPosition(this.vector).y-this.idleHeight);
  }
  this.lastPose={key:entry.key,time:this.action.time,animation};
  if(this.props?.length){
   let frame=state.frame||1;if(state.time!=null){frame=1;for(let i=0;i<times.length;i++)if(times[i]<=this.action.time)frame=i+1;}
   let replaced=false;
   for(const prop of this.props){const {spec,object,mixer}=prop;
    const [first,last]=spec.frames||[1,1e9],on=spec.keys.includes(entry.key)&&frame>=first&&frame<=last&&!(spec.grounded&&state.height>0);
    object.visible=on;if(!on){prop.started=null;continue;}
    if(spec.replaceBody)replaced=true;
    if(mixer){const tick=state.tick??0;prop.started??=tick;const a=spec.animation;mixer.setTime(Math.min(a.end??Infinity,(a.start||0)+Math.max(0,tick-prop.started)/60*(a.speed||1)));}
    const pop=spec.pop?Math.min(1,(Math.min(frame-first,last-frame)+1)/spec.pop):1,k=pop*pop*(3-2*pop),S=Array.isArray(spec.scale)?spec.scale:[spec.scale||1,spec.scale||1,spec.scale||1];   // scale: number or [x, y, z] (glTF axes)
    const bob=spec.bob?spec.bob*Math.sin((globalThis.performance?.now?.()||0)/1000*Math.PI*2*0.8):0;
    object.position.set(spec.position[0],spec.position[1]+bob,spec.position[2]);
    if(spec.quaternion)object.quaternion.set(...spec.quaternion);else   // quaternion: [x, y, z, w] in glTF axes (Santa's sack, placed by claude-block20-sack.py)
    object.rotation.set((spec.rotationX||0)*Math.PI/180,(spec.rotationY||0)*Math.PI/180+(spec.bob?0.06*Math.sin((globalThis.performance?.now?.()||0)/1000*1.7):0),0);
    // gulp (Santa's sack swallowing a projectile, state.gulp = ticks since): bulge and gold glow, then a small kick as it burps
    let swell=1,glow=0;const g=spec.gulp?state.gulp:null;
    if(g!=null){if(g<14)swell+=0.32*Math.sin(Math.PI*g/14);if(g>=24&&g<34)swell+=0.16*Math.sin(Math.PI*(g-24)/10);glow=g<6?g/6:Math.max(0,1-(g-6)/18);}   // glow through the bell tree, kick on the burp (tick 24)
    if(spec.gulp)object.traverse(n=>{if(n.isMesh&&n.material.emissive){n.material.emissive.setRGB(1,0.55,0.05);n.material.emissiveIntensity=glow*0.9;}});
    object.scale.set(S[0]*k*swell*(spec.mirrorOnFlip&&this.flipped?-1:1),S[1]*k*swell,S[2]*k*swell);
   }
   this.model.visible=!replaced;
  }
 }
 frame(state){
  if(!this.loaded||this.disposed)return null;
  this.pose(state);this.renderer.render(this.scene,this.camera);
  if(!this.texture)this.texture=this.gl.texture(this.canvas);
  else this.gl.updateTexture(this.texture,this.canvas);
  return {texture:this.texture,width:SPAN*PIXELS,height:SPAN*PIXELS,x:SPAN*PIXELS/2,top:TOP*PIXELS};
 }
 draw(state,x,y,scale,flip=false,options={}){
  this.flipped=flip;return this.blit(this.frame(state),x,y,scale,flip,options);
 }
 // a frame already rendered this tick (the game renders once and uses it for the floor shadow and the body).
 // Feet anchor: f.top - 10 source px below the frame's top edge, f.x from its left.
 blit(f,x,y,scale,flip=false,options={}){
  if(!f)return false;this.gl.draw(f.texture,x-f.x*scale,y+(10-f.top)*scale,f.width*scale,f.height*scale,{...options,add:false,flip,filter:true});return true;
 }
 release(){
  if(this.disposed)return;this.disposed=true;this.mixer?.stopAllAction();if(this.model)this.mixer?.uncacheRoot(this.model);
  if(this.texture)this.gl.free(this.texture);this.texture=null;for(const geometry of this.ownedGeometries||[])geometry.dispose();this.ownedGeometries?.clear();for(const prop of this.props||[])prop.mixer?.stopAllAction();for(const material of this.materials||[])material.dispose();this.materials?.clear();this.renderer?.dispose();this.renderer?.forceContextLoss();
 }
}
// The baked fighter uses the same native frame/timeline routing as the live model.
class BakedFighter {
 constructor(gl,character,color,tex,preview){
  Object.assign(this,{gl,character,tex,preview});this.color=this.availableColor(color);this.ready=this.load();
 }
 availableColor(color){return Number.isInteger(color)&&color>=0&&color<(this.character.model.colors?.length||1)?color:0;}
 async load(){
  const url=this.character.model.sprites;
  const response=await fetch(url);if(!response.ok)throw Error('Baked fighter metadata HTTP '+response.status);
  this.meta=await response.json();
  if(this.meta.version!==1||!this.meta.entries?.length)throw Error('Invalid baked fighter metadata');
  this.root=url.slice(0,url.lastIndexOf('/')+1);
  this.entries=new Map(this.meta.entries.map(entry=>[entry.key,entry]));
  this.byAnimation=new Map();
  for(const entry of this.meta.entries){
   const id=+entry.key.split(':')[1];
   if(!this.byAnimation.has(id)||entry.key.startsWith('main:'))this.byAnimation.set(id,entry);
  }
  if(this.character.collisionData){
   const response=await fetch(this.character.collisionData,this.character.standalone?{cache:'no-store'}:undefined);
   if(!response.ok)throw Error('Baked fighter collision data HTTP '+response.status);
   const data=await response.json();
   if(data.version!==1||!data.frames)throw Error('Invalid baked fighter collision data');
   this.collision=data.frames;
  }
  if(this.character.standalone&&!this.preview){
   const response=await fetch(this.character.moveData,{cache:'no-store'});
   if(!response.ok)throw Error('Standalone fighter move data HTTP '+response.status);
   // (a stranger may have made the pack, and its names and notes go into the page as HTML: no markup, as in js/data/roster.js)
   const moves=JSON.parse(await response.text(),(key,value)=>typeof value==='string'?value.replace(/[<>]/g,''):value);
   this.customFighter=KINativeCustomFighter.load(moves,this);
  }
  if(this.character.model.nativeSpriteMap&&!this.preview){
   const response=await fetch(this.character.model.nativeSpriteMap);
   if(!response.ok)throw Error('Native sprite map HTTP '+response.status);
   const data=await response.json();
   if(data.version!==1||!data.frames)throw Error('Invalid native sprite map');
   this.nativeSpriteMap=new Map(Object.entries(data.frames));
  }
  await this.loadColor(this.color);
  this.loaded=!this.disposed;return this;
 }
 async loadColor(color){
  if(this.disposed)return;
  const serial=this.colorRequest=(this.colorRequest||0)+1,dir=this.root+'color-'+color+'/';
  const response=await fetch(dir+'anchors.json');if(!response.ok)throw Error('Baked fighter color HTTP '+response.status);
  const anchors=await response.json();
  const idle=this.entries.get('main:0:0');
  const keys=this.customFighter?['main:0:0',...Object.values(this.customFighter.poses),...(this.customFighter.reactions||[]).map(reaction=>reaction.key),...(this.customFighter.blends||[]).map(blend=>blend.key),
   ...this.customFighter.moves.flatMap(move=>move.phases.flatMap(phase=>[phase.key,...phase.projectiles.map(shot=>shot.animation)]))]:null;
  const selected=this.preview?[...new Set([...(idle.timed||[]),...idle.frames])].map(i=>anchors[i]):
   keys?[...new Set([...new Set(keys)].flatMap(key=>this.entries.get(key).frames))].map(i=>anchors[i]):
   this.nativeSpriteMap?[...new Set([...this.nativeSpriteMap.values()].map(([sample])=>sample))].map(i=>anchors[i]):anchors;
  const urls=[...new Set(selected.map(frame=>dir+frame[0]))];
  if(this.disposed||serial!==this.colorRequest)return;
  const lease=await this.tex.preload(urls,{upload:false});
  if(this.disposed||serial!==this.colorRequest){lease.release();return;}
  this.lease?.release();this.lease=lease;this.anchors=anchors;this.dir=dir;
 }
 setColor(color){
  color=this.availableColor(color);
  if(color===this.color)return;
  this.color=color;
  if(this.entries)this.loadColor(color).catch(error=>console.warn('Baked fighter color:',error));
 }
 nativeFrame(animation,frame){
  const match=this.nativeSpriteMap?.get(animation+':'+frame?.offset);
  if(!match||!this.anchors||this.disposed)return null;
  const [sample,dx,dy]=match,anchor=this.anchors[sample];
  if(!anchor)return null;
  const [file,,,width,height]=anchor,texture=this.tex.get(this.dir+file);
  return texture?{texture,width,height,x:frame.x+dx,top:10+frame.h-frame.y+dy}:null;
 }
 frame(state){
  if(!this.anchors||this.disposed)return null;
  const seq=ModelFighter.prototype.timelinePose.call(this,state);
  if(seq){
   const elapsed=state.tick-seq.start,points=seq.points;let time=points.at(-1)[1];
   for(let i=1;i<points.length;i++)if(elapsed<=points[i][0]){
    const [a,ta]=points[i-1],[b,tb]=points[i];time=ta+(tb-ta)*Math.max(0,Math.min(1,(elapsed-a)/(b-a||1)));break;
   }
   state={...state,key:seq.entry.key,time,clamp:true};
  }
  const bank=state.bank??'main',animation=state.animation||0;
  const entry=(state.key&&this.entries.get(state.key))||this.entries.get(bank+':'+animation+':0')||this.entries.get('main:'+animation+':0')||this.byAnimation.get(animation)||this.entries.get('main:0:0');
  let time=state.time,clamp=state.clamp;
  if(state.progress!=null){time=entry.duration*Math.max(0,Math.min(1,state.progress));clamp=true;}
  if(time==null&&entry.loop&&state.tick!=null)time=state.tick/60;
  if(time==null&&entry.normalizedNativeFrames){
   const count=this.meta.nativeFrames?.[animation]||entry.frames.length;
   time=entry.duration*Math.max(0,Math.min(1,((state.frame||1)-1)/Math.max(1,count-1)));clamp=true;
  }
  const frames=state.height>0&&entry.airborne?entry.airborne:entry.frames;
  let sample,poseIndex=Math.max(0,Math.min(frames.length-1,(state.frame||1)-1));
  if(entry.gulp&&state.gulp!=null&&state.gulp<entry.gulp.length)sample=entry.gulp[state.gulp];
  else if(time!=null){
   time=clamp?Math.min(time,entry.duration):entry.duration>0?time%entry.duration:0;
   // Timed previews and native frame playback share the authored pose numbering.
   const poses=entry.pose_times||[];
   const timedIndex=entry.timed?Math.max(0,Math.min(entry.timed.length-1,Math.round(time*30))):null;
   const sampleTime=timedIndex==null?time:Math.min(timedIndex/30,entry.duration);
   poseIndex=0;
   while(poseIndex+1<frames.length&&poses[poseIndex+1]<=sampleTime+1e-6)poseIndex++;
   sample=timedIndex==null?frames[poseIndex]:entry.timed[timedIndex];
  }else{
   sample=frames[poseIndex];
  }
  const anchor=this.anchors[sample];if(!anchor)return null;
  const [file,x,top,width,height]=anchor,texture=this.tex.get(this.dir+file);
  return texture?{texture,width,height,x,top,collision:this.collision?.[entry.key+'/'+(poseIndex+1)]}:null;
 }
 draw(state,x,y,scale,flip=false,options={}){return this.blit(this.frame(state),x,y,scale,flip,options);}
 blit(frame,x,y,scale,flip=false,options={}){
  if(!frame)return false;
  this.gl.draw(frame.texture,x-(flip?frame.width-frame.x:frame.x)*scale,y+(10-frame.top)*scale,frame.width*scale,frame.height*scale,{...options,add:false,flip,filter:false});return true;
 }
 drawCollision(frame,x,y,scale,flip){
  if(!frame?.collision)return;
  for(const [kind,color] of [['hurt',[.15,.8,1,1]],['hit',[1,.25,.3,1]]]){
   for(const [dx,dy,w,h] of frame.collision[kind]){
    const left=x+(flip?-dx-w:dx)*scale,top=y+dy*scale,width=w*scale,height=h*scale;
    const edge=Math.min(2,width/2,height/2);
    this.gl.rect(left,top,width,height,[...color.slice(0,3),.19]);
    this.gl.rect(left,top,width,edge,color);
    this.gl.rect(left,top+height-edge,width,edge,color);
    this.gl.rect(left,top,edge,height,color);
    this.gl.rect(left+width-edge,top,edge,height,color);
   }
  }
 }
 release(){this.disposed=true;this.lease?.release();this.lease=null;}
}
ModelFighter.create=(gl,ch,color,tex,preview=false)=>ch.model.sprites?new BakedFighter(gl,ch,color??0,tex,preview):new ModelFighter(gl,ch,color);
ModelFighter.recolor=RECOLOR;
globalThis.KIModelFighter=ModelFighter;
})();
