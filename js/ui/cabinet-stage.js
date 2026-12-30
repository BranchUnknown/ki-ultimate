// The cabinets behind the main menu (KICabinetStage), on their own canvas under the UI layer:
//  closet:   Play › Arcade Ladders. The KI1 and KI2 cabinets in the broom closet of the game over (cabinet-scene.js). The
//            highlighted cabinet switches on and plays its attract clips; the other sits dark. KI1 / KI2 Arcade drops the
//            camera to that cabinet's coin door for its options; Start Ladder feeds your bill into the door, pushes into the
//            screen and boots the game (boot()), the game over run backwards.
//  showroom: The Vault › Records / Stats. One cabinet on a slowly turning lit stand on a dark floor; picking another spins
//            it away and the next spins in. Ultimate puts both on the stand.
// set({focus, view}) says what to show (focus 1 / 2 / 'ultimate' / 'both'; view 'room' / 'door'); the camera eases there.
// If WebGL or a model fails, the stage marks itself failed and the menu keeps its usual look.
(function(){
'use strict';
const S=()=>globalThis.KICabinetScene;
const FPS=12;
const DOOR_CUE='SFX_Door', LIGHT_CUE='SFX_Lights';
// a cabinet's own video clips (assets/stills/kiN/media/NN/frame-NNN.png, decoded from its disk), played one after another
class Attract{
 constructor(THREE,game){
  const c=this.canvas=Object.assign(document.createElement('canvas'),{width:320,height:240});this.g=c.getContext('2d');this.g.fillStyle='#000';this.g.fillRect(0,0,320,240);
  const t=this.texture=new THREE.CanvasTexture(c);t.flipY=false;t.colorSpace=THREE.SRGBColorSpace;t.minFilter=t.magFilter=THREE.LinearFilter;
  this.clips=[];this.frames=null;this.t=0;this.last=-1;this.clip=0;
  const base='assets/stills/ki'+game+'/';
  Promise.all([fetch(base+'decoded-media-manifest.json').then(r=>r.json()),fetch('assets/stills/video-thumbs.json').then(r=>r.json()).catch(()=>null)]).then(([m,thumbs])=>{
   const count=new Map((m.entries||[]).filter(e=>e.count>8).map(e=>[String(e.index).padStart(2,'0'),e.count]));
   const order=(thumbs?.['ki'+game]||[]).map(s=>s.split('/').at(-2)).filter(d=>count.has(d));
   this.clips=[...new Set(order.length?order:[...count.keys()])].map(d=>({dir:base+'media/'+d+'/',count:count.get(d)}));
   if(this.clips.length)this.load(0);}).catch(()=>{});
 }
 load(k){this.clip=k;const c=this.clips[k];this.t=0;this.last=-1;this.frames=Array.from({length:c.count},(_,i)=>Object.assign(new Image(),{src:c.dir+'frame-'+String(i).padStart(3,'0')+'.png'}));}
 step(dt){if(!this.frames)return;const i=Math.floor(this.t*FPS),img=this.frames[i];
  if(i>=this.frames.length){this.load((this.clip+1)%this.clips.length);return;}
  if(!img.complete)return;   // wait for the frame (no skipping ahead of the download)
  this.t+=dt;if(i===this.last||!img.naturalWidth)return;this.last=i;this.g.drawImage(img,0,0,320,240);this.texture.needsUpdate=true;}
}
// CRT power on / off on a screen material, from the seconds since the switch (stateless)
function crt(u,lit,e){const ease=S().ease;u.sx.value=1;u.sy.value=1;u.glow.value=0;u.on.value=1;u.dot.value=0;
 if(lit){if(e<.1){u.on.value=0;u.dot.value=e/.1;}else if(e<.22){u.sy.value=.004;u.sx.value=Math.max(.004,(e-.1)/.12);u.glow.value=1;}else if(e<.45){const k=(e-.22)/.23;u.sy.value=Math.max(.004,ease(k));u.glow.value=1-k;}}
 else{if(e<.18){const k=e/.18;u.sy.value=Math.max(.004,1-ease(k));u.glow.value=.3+.6*k;}else if(e<.3){const k=(e-.18)/.12;u.sy.value=.004;u.sx.value=Math.max(.004,1-k*k);u.glow.value=1;}else{u.on.value=0;u.dot.value=e<.7?Math.pow(1-(e-.3)/.4,2):0;}}}
const damp=(rate,dt)=>1-Math.exp(-rate*dt);
class Stage{
 constructor(app,mode){
  this.app=app;this.mode=mode;this.closed=false;this.failed=false;this.live=false;this.busy=false;this.want={focus:null,view:'room'};this.owner=app.screen;
  const stage=document.getElementById('stage'),ui=document.getElementById('ui');if(!stage){this.failed=true;return;}
  const c=this.canvas=Object.assign(document.createElement('canvas'),{width:1920,height:1080,className:'cabinet-stage'});
  Object.assign(c.style,{position:'absolute',inset:'0',width:'1920px',height:'1080px',opacity:'0',transition:'opacity .45s',pointerEvents:'none'});
  if(mode==='closet'){
   Object.assign(c.style,{width:'100%',height:'100%'});
   stage.parentNode.insertBefore(c,stage);
  }else stage.insertBefore(c,ui||null);
  // closet: the room and its closed door go up as soon as three.js is in, so the door is there while the cabinets
  // load; then the door swings open and the bulb flickers on (update). Showroom: shown once the cabinets are in.
  if(mode==='closet'){app.preloadCustom?.(DOOR_CUE);app.preloadCustom?.(LIGHT_CUE);}
  const cabs=Promise.all([S().loadCabinet(1),S().loadCabinet(2)]);cabs.catch(()=>{});
  // shaders compile in the background (compileAsync), so the menu doesn't freeze while the room goes up
  if(mode==='closet'){c.style.background='#000';requestAnimationFrame(()=>{if(!this.closed)c.style.opacity='1';});}   // black at once while the room builds
  S().three().then(([THREE])=>{if(this.closed)return;this.setup(THREE);return this.renderer.compileAsync?.(this.scene,this.camera).catch(()=>{});})
   .then(()=>{if(this.closed)return;if(this.mode==='closet')this.start();return cabs;})
   .then(g=>{if(this.closed||!g)return;const tmp=new this.THREE.Scene();tmp.add(g[0].scene,g[1].scene);return Promise.resolve(this.renderer.compileAsync?.(tmp,this.camera,this.scene)).catch(()=>{}).then(()=>g);})
   .then(g=>{if(this.closed||!g)return;this.addCabinets({1:g[0],2:g[1]});if(this.mode!=='closet')this.start();})
   .catch(e=>{console.warn('Cabinet stage unavailable:',e);this.failed=true;this.close();});
 }
 set(want){this.want={...this.want,...want};}
 close(){if(this.closed)return;this.closed=true;cancelAnimationFrame(this.raf);const c=this.canvas,r=this.renderer;if(c){c.style.opacity='0';setTimeout(()=>{c.remove();r?.dispose();r?.forceContextLoss?.();},this.live?300:0);}}
 setup(THREE){
  const r=this.renderer=new THREE.WebGLRenderer({canvas:this.canvas,antialias:true,preserveDrawingBuffer:true});r.setSize(1920,1080,false);
  r.toneMapping=THREE.ACESFilmicToneMapping;r.toneMappingExposure=.9;r.shadowMap.enabled=true;r.shadowMap.type=THREE.PCFSoftShadowMap;
  this.THREE=THREE;this.scene=new THREE.Scene();this.camera=new THREE.PerspectiveCamera(50,16/9,.01,40);
  if(this.mode==='closet'){this.room=S().buildCloset(THREE,this.scene,{door:true});this.room.level=0;this.intro={at:null};
   const fill=this.fill=new THREE.PointLight(0xffc890,0,2.2,2);this.scene.add(fill);}
 }
 // one cabinet set up: screen faces playing its attract clips, CRT state, coin door position
 rig(gltf,game,spot,shared){const THREE=this.THREE,f=S().stand(THREE,this.scene,gltf,game,spot),attract=shared?null:new Attract(THREE,game),mat=S().screenMaterial(THREE,null);mat.uniforms.map.value=(shared||attract).texture;for(const m of f.screens)m.material=mat;
  return{...f,game,frame:f.screens.length?S().screenFrame(THREE,f.screens):null,attract,mat,lit:false,since:-10};}
 addCabinets(gltfs){const THREE=this.THREE;
  if(this.mode==='closet'){this.rigs={1:this.rig(gltfs[1],1),2:this.rig(gltfs[2],2)};
   for(const k of [1,2]){const g=this.rigs[k];g.coinAt=g.coin?g.coin.getWorldPosition(new THREE.Vector3()):new THREE.Vector3(g.cab.position.x,.48,.5);}
   this.intro.at=Math.max(this.t||0,.35);}   // the door stays shut a moment even when everything was already loaded
  else this.buildShowroom(THREE,gltfs,(...a)=>this.rig(...a));}
 start(){const r=this.renderer,scene=this.scene;
  // camera starts where the first pose wants it (no swoop in from nowhere)
  const p=this.pose();this.cam={pos:p.pos.clone(),look:p.look.clone(),fov:p.fov};
  this.debug={THREE:this.THREE,scene,camera:this.camera,renderer:r,stage:this};
  let prev=0;const loop=now=>{if(this.closed)return;if(this.app.screen!==this.owner){this.close();return;}const dt=Math.min(.1,prev?(now-prev)/1000:0);prev=now;this.t=(this.t||0)+dt;
   try{if(this.mode==='closet')this.fitCloset();this.update(dt);r.render(scene,this.camera);}catch(e){console.warn('Cabinet stage stopped:',e);this.failed=true;this.close();return;}
   if(!this.live){this.live=true;this.canvas.style.opacity='1';}
   this.raf=requestAnimationFrame(loop);};
  this.raf=requestAnimationFrame(loop);
 }
 fitCloset(){
  const width=this.canvas.clientWidth,height=this.canvas.clientHeight;
  if(!width||!height||(width===this.viewWidth&&height===this.viewHeight))return;
  this.viewWidth=width;this.viewHeight=height;
  const scale=Math.min(window.devicePixelRatio||1,1920/width,1080/height);
  this.renderer.setSize(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)),false);
  this.camera.aspect=width/height;
 }
 // The Records showroom: a dark floor, a turntable with a purple rim light, a key light from above. Each choice is a set on
 // the turntable (1, 2, or both side by side); the turntable sways slowly, and a change spins the old set away.
 buildShowroom(THREE,gltfs,rig){
  const scene=this.scene;scene.background=new THREE.Color(0x060509);scene.fog=new THREE.Fog(0x060509,5,11);
  const floor=new THREE.Mesh(new THREE.CircleGeometry(9,64),new THREE.MeshStandardMaterial({color:0x0f0d14,roughness:.35,metalness:.3}));floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor);
  const table=this.table=new THREE.Group();scene.add(table);
  const plate=new THREE.Mesh(new THREE.CylinderGeometry(.95,.98,.07,64),new THREE.MeshStandardMaterial({color:0x17141f,roughness:.4,metalness:.6}));plate.position.y=.035;plate.receiveShadow=plate.castShadow=true;table.add(plate);
  const rim=new THREE.Mesh(new THREE.TorusGeometry(.975,.012,8,96),new THREE.MeshStandardMaterial({color:0x7a3cff,emissive:0x8a4dff,emissiveIntensity:2.2}));rim.rotation.x=Math.PI/2;rim.position.y=.05;scene.add(rim);
  const spin=this.spin=new THREE.Group();spin.position.y=.07;table.add(spin);
  const key=new THREE.SpotLight(0xfff0e0,110,10,Math.PI/7,.55,2);key.position.set(1.1,4.2,2.6);key.target.position.set(0,.9,0);key.castShadow=true;key.shadow.mapSize.set(1024,1024);scene.add(key,key.target);
  const back=new THREE.SpotLight(0x7a3cff,60,9,Math.PI/5,.7,2);back.position.set(-2.2,2.6,-2.4);back.target.position.set(0,1,0);scene.add(back,back.target);
  const front=new THREE.PointLight(0xc8d0ff,7,7,2);front.position.set(-.6,1.4,2.3);scene.add(front);
  scene.add(new THREE.HemisphereLight(0x4a4060,0x080610,.8));
  // sets: KI1 alone, KI2 alone, both (clones of the same models, sharing the attract screens)
  const one=(gltf,game,x=0,yaw=0)=>{const g=rig(gltf,game,{x,yaw});spin.remove(g.cab);scene.remove(g.cab);return g;};
  const holder=list=>{const h=new THREE.Group();for(const g of list)h.add(g.cab);h.visible=false;spin.add(h);return{holder:h,rigs:list};};
  const copy1={scene:gltfs[1].scene.clone(true)},copy2={scene:gltfs[2].scene.clone(true)};   // copied before rig() swaps the screen materials (it finds them by name)
  const r1=one(gltfs[1],1),r2=one(gltfs[2],2),c1=rig(copy1,1,{x:-.37,yaw:.12},r1.attract),c2=rig(copy2,2,{x:.37,yaw:-.12},r2.attract);
  for(const g of [c1,c2])scene.remove(g.cab);
  for(const g of [r1,r2,c1,c2])g.lit=true;   // since -10: already on
  this.sets={1:holder([r1]),2:holder([r2]),both:holder([c1,c2])};this.rigs={1:r1,2:r2};this.extra=[c1,c2];
  this.shown=null;this.turn={from:0,to:0,at:-10,swap:null};
 }
 // where the camera wants to be for the current want
 pose(){const T=this.THREE,w=this.want,V=(x,y,z)=>new T.Vector3(x,y,z);
  if(this.mode==='showroom')return{pos:V(-.55,1.35,3.55),look:V(.55,.95,0),fov:44};
  const it=this.intro;if(it&&(it.at==null||this.t-it.at<.3))return{pos:V(.05,1.45,5.1),look:V(.05,1.12,2.8),fov:50};   // in the hallway, facing the closet door
  const g=this.rigs?.[w.focus];
  if(w.view==='door'&&g){const c=g.coinAt;return{pos:V(c.x-.16,c.y+.42,c.z+1.15),look:V(c.x+.2,c.y+.2,c.z),fov:42};}
  const lean=g?g.cab.position.x*.18:0;   // ease a little toward the highlighted cabinet
  return{pos:V(.02+lean,1.5,2.6),look:V(.5+lean*.5,.82,.1),fov:56};}
 update(dt){const T=this.THREE,w=this.want;
  if(this.mode==='closet'){this.room.update(this.t);
   // the way in: the door swings open, the switch clicks as the bulb starts flickering, then the screens wake
   const it=this.intro,e=it.at==null?-1:this.t-it.at,ease=S().ease;
   this.room.door?.set(1.8*ease(Math.min(1,Math.max(0,e/.95))));if(e>=0&&!it.doorPlayed){it.doorPlayed=true;this.app.playEffect?.(DOOR_CUE);}
   const f=e-.45,bulb=f<0?0:f<.07?1:f<.2?0:f<.25?.8:f<.45?0:f<.52?1:f<.62?.25:1;
   if(f>=0&&!it.lightPlayed){it.lightPlayed=true;this.app.playEffect?.(LIGHT_CUE);}
   this.room.level=bulb;
   const awake=e>1.3;if(e>1.15&&!it.entered){it.entered=true;this.onEntered?.();}   // in the room: the menu folds down (mainmenu.js)
   if(!this.rigs)return this.moveCamera(dt);
   // Ultimate Ladder: both come on, with a bad, glitching signal
   const ult=!this.bootGame&&w.focus==='ultimate';
   for(const k of [1,2]){const g=this.rigs[k],lit=this.bootGame?this.bootGame===k:awake&&(w.focus===k||ult),u=g.mat.uniforms;if(lit!==g.lit){g.lit=lit;g.since=this.t;}
    u.glitch.value+=((ult?1:0)-u.glitch.value)*damp(8,dt);u.time.value=this.t;u.seed.value=k*1.618;}
   const door=w.view==='door'&&this.rigs[w.focus];
   this.fill.intensity+=((door?.9:0)-this.fill.intensity)*damp(4,dt);
   if(door){const c=door.coinAt;this.fill.position.set(c.x+.25,c.y+.35,c.z+.8);}}
  else this.updateShowroom(dt);
  for(const g of [...Object.values(this.rigs||{}),...(this.extra||[])]){crt(g.mat.uniforms,g.lit,this.t-g.since);if(g.lit&&g.attract)g.attract.step(dt);}
  this.moveCamera(dt);}
 // camera: eases toward the wanted pose (boot() drives it itself)
 moveCamera(dt){const w=this.want;
  if(!this.bootGame){const p=this.pose(),k=damp(this.mode==='closet'&&w.view==='door'?3.2:2.6,dt);this.cam.pos.lerp(p.pos,k);this.cam.look.lerp(p.look,k);this.cam.fov+=(p.fov-this.cam.fov)*k;}
  else this.bootStep();
  const cam=this.camera;cam.position.copy(this.cam.pos);cam.fov=this.cam.fov;cam.updateProjectionMatrix();cam.lookAt(this.cam.look);}
 updateShowroom(dt){const want=this.want.focus==='ultimate'?'both':this.want.focus,tn=this.turn,ease=S().ease,SPIN=.75;
  if(want&&want!==this.shown&&this.t-tn.at>=SPIN){   // start a spin: the old set turns away, the new one turns in
   if(!this.shown){this.shown=want;this.sets[want].holder.visible=true;}
   else{tn.from=tn.to;tn.to=tn.from+Math.PI;tn.at=this.t;tn.swap=want;}}
  const k=ease(Math.min(1,(this.t-tn.at)/SPIN)),angle=tn.from+(tn.to-tn.from)*k;
  if(tn.swap&&k>=.5){for(const s of Object.values(this.sets))s.holder.visible=false;const s=this.sets[tn.swap];s.holder.visible=true;s.holder.rotation.y=-tn.to;this.shown=tn.swap;tn.swap=null;}   // edge-on: swap sets; the new one faces front when the turn ends
  this.spin.rotation.y=angle+.42*Math.sin(this.t*.33)-.3;}
 // Start Ladder: the bill slides into the left-side acceptor (unless Free Play), the camera pushes into the screen, the picture
 // flares, then the promise resolves and the caller boots the game. Resolves at once if the scene isn't up.
 boot(game,cash){if(!this.live||this.mode!=='closet'||!this.rigs?.[game]?.frame)return Promise.resolve();const T=this.THREE,g=this.rigs[game];this.busy=true;
  const value=cash>0&&g.billReceiver?S().notes(cash)[0]:0;
  let slot,normal;
  if(value){const {mouth,billWidth}=g.billReceiver;
   const map=S().billTexture(T,value),geo=new T.PlaneGeometry(billWidth*(.25/.106),billWidth),mesh=new T.Mesh(geo,new T.MeshStandardMaterial({map,emissiveMap:map,emissive:0xffffff,emissiveIntensity:.35,side:T.DoubleSide,roughness:.8}));
   const rotation=mouth.getWorldQuaternion(new T.Quaternion());
   slot=mouth.getWorldPosition(new T.Vector3());
   normal=new T.Vector3(1,0,0).applyQuaternion(rotation);
   const across=new T.Vector3(0,0,-1).applyQuaternion(rotation),up=new T.Vector3(0,1,0).applyQuaternion(rotation);
   mesh.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(normal,across,up));
   this.bill=mesh;mesh.visible=false;this.scene.add(mesh);}
  const f=g.frame,dist=(f.h/2)/Math.tan(30*Math.PI/360);
  this.boot0={t:this.t,feed:value?1.15:0,pos:this.cam.pos.clone(),look:this.cam.look.clone(),fov:this.cam.fov,to:{pos:f.center.clone().addScaledVector(f.normal,dist),look:f.center.clone(),fov:30},slot,normal,game};
  this.bootGame=game;this.set({focus:game,view:'door'});
  return new Promise(res=>{this.bootDone=res;});}
 bootStep(){const b=this.boot0,e=this.t-b.t,ease=S().ease,PUSH=1.25,FLARE=.3;
  // the bill: shown at the slot, pushed in with a little judder while the acceptor motor pulls it
  if(this.bill){const k=Math.min(1,e/b.feed);this.bill.visible=k<1;
   const s=Math.max(0,(k-.2)/.8),j=.009*Math.sin(s*Math.PI*6)*(1-s);
   this.bill.position.copy(b.slot).addScaledVector(b.normal,.18-s*.30+j);}
  const p=ease(Math.min(1,Math.max(0,(e-b.feed)/PUSH)));
  this.cam.pos.lerpVectors(b.pos,b.to.pos,p);this.cam.look.lerpVectors(b.look,b.to.look,p);this.cam.fov=b.fov+(b.to.fov-b.fov)*p;
  // into the picture: a white flare, then done
  const fl=Math.min(1,Math.max(0,(e-b.feed-PUSH+.1)/FLARE)),u=this.rigs[b.game].mat.uniforms;if(fl>0)u.glow.value=Math.max(u.glow.value,fl);
  if(fl>=1&&this.bootDone){const done=this.bootDone;this.bootDone=null;done();}}
}
globalThis.KICabinetStage=Stage;
})();
