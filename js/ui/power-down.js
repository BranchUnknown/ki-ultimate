// Arcade game over (out of credits): the picture shuts off like a CRT (collapses to a bright line, then a dot that fades),
// the view pulls back from the dead screen to show the whole cabinet in a dingy broom closet, and the machine spits your cash
// back out of the coin return as bills that flutter to the floor. Then the GAME OVER menu opens over the scene.
// Cabinets: assets/cabinets/ki1-cabinet.glb / ki2-cabinet.glb, converted from the user's SketchUp models (front = +Z,
// floor = 0, metres) with a "CoinReturn" node at the coin-return flaps of the coin-door photo.
// Any key, click or pad button skips to the end. If WebGL or the model fails, it finishes at once (menu as before).
(function(){
'use strict';
const {CABINETS,three,loadCabinet,notes,billTexture,buildCloset,screenFrame,screenMaterial,sounds,ease,clamp}=KICabinetScene;
// timeline (seconds)
const T={flash:0.08,squash:0.30,line:0.48,dot:1.5,pullFrom:1.35,pullTo:4.6,firstBill:4.35,billGap:0.62,slide:0.55,fall:0.95,rest:0.7};
// play({app,game,cash,picture,onReady,onDone}) -> {close(), ready} or null (no WebGL / no stage)
function play({app,game=1,cash=0,picture=null,onReady=()=>{},onDone=()=>{}}){
 const stage=document.getElementById('stage'),ui=document.getElementById('ui');if(!stage)return null;
 const canvas=Object.assign(document.createElement('canvas'),{width:1920,height:1080,className:'power-down'});
 Object.assign(canvas.style,{position:'absolute',inset:'0',width:'1920px',height:'1080px',visibility:'hidden'});
 stage.insertBefore(canvas,ui||null);
 // darkened corners for the closet, faded in with the pull-back (not over the picture at the start)
 const vignette=Object.assign(document.createElement('div'),{className:'power-down-vignette'});
 Object.assign(vignette.style,{position:'absolute',inset:'0',pointerEvents:'none',opacity:'0',background:'radial-gradient(ellipse 62% 70% at 50% 52%, rgba(0,0,0,0) 45%, rgba(0,0,0,.8) 100%)'});
 stage.insertBefore(vignette,ui||null);
 const owner=app.screen,handle={ready:false,closed:false,close(){if(handle.closed)return;handle.closed=true;cancelAnimationFrame(raf);removeEventListener('keydown',skip,true);removeEventListener('pointerdown',skip,true);
  canvas.remove();vignette.remove();renderer?.dispose();renderer?.forceContextLoss?.();}};
 let raf=0,renderer=null,finished=false,t0=0,skipped=false,padReleased=false;const skip=()=>{skipped=true;};
 const finish=()=>{if(finished)return;finished=true;handle.ready=true;onReady();onDone();};
 addEventListener('keydown',skip,true);addEventListener('pointerdown',skip,true);
 const other=game===1?2:1;
 Promise.all([three(),loadCabinet(game),loadCabinet(other).catch(()=>null)]).then(([[THREE],gltf,otherGltf])=>{
  if(handle.closed)return;
  renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false,preserveDrawingBuffer:true});renderer.setSize(1920,1080,false);
  renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.9;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  const scene=new THREE.Scene();
  // place a cabinet in its spot; returns its screen meshes and coin-return node
  const stand=(g,which)=>KICabinetScene.stand(THREE,scene,g,which);
  const played=stand(gltf,game),screens=played.screens,coin=played.coin;
  if(!screens.length)throw Error('no screen in cabinet '+game);
  // the other cabinet has been dark for years: dead grey glass
  if(otherGltf){const dead=new THREE.MeshStandardMaterial({color:0x0d0f12,roughness:.25,metalness:.1});for(const m of stand(otherGltf,other).screens)m.material=dead;}
  const frame=screenFrame(THREE,screens),screen=screenMaterial(THREE,picture);for(const m of screens)m.material=screen;
  const coinAt=coin?coin.getWorldPosition(new THREE.Vector3()):new THREE.Vector3(0,.48,.5);
  // room: the broom closet the cabinet was pushed into (buildCloset); a little warm light on the coin door
  const closet=buildCloset(THREE,scene);
  const fill=new THREE.PointLight(0xffc890,.8,2.2,2);fill.position.set(coinAt.x+.25,coinAt.y+.35,coinAt.z+.8);scene.add(fill);
  // camera: starts square-on to the screen with its picture filling the 4:3 frame, ends on the whole cabinet and the floor
  const fov=30,camera=new THREE.PerspectiveCamera(fov,16/9,.01,40),startDist=(frame.h/2)/Math.tan(fov*Math.PI/360);
  const from={pos:frame.center.clone().addScaledVector(frame.normal,startDist),look:frame.center.clone(),up:frame.up.clone()},
        to={pos:new THREE.Vector3(.12,1.5,2.68),look:new THREE.Vector3(0,.75,.2),up:new THREE.Vector3(0,1,0)},endFov=56;   // standing in the closet doorway, both cabinets in view
  const place=k=>{camera.fov=fov+(endFov-fov)*k;camera.updateProjectionMatrix();camera.position.lerpVectors(from.pos,to.pos,k);camera.up.lerpVectors(from.up,to.up,k).normalize();camera.lookAt(new THREE.Vector3().lerpVectors(from.look,to.look,k));};
  // bills
  const billGeo=new THREE.PlaneGeometry(.25,.106,10,1),pos=billGeo.attributes.position;for(let i=0;i<pos.count;i++)pos.setZ(i,.01*Math.sin(pos.getX(i)/.25*Math.PI));billGeo.computeVertexNormals();
  let seed=11;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
  const bills=notes(cash).map((value,i)=>{const map=billTexture(THREE,value),mesh=new THREE.Mesh(billGeo,new THREE.MeshStandardMaterial({map,emissiveMap:map,emissive:0xffffff,emissiveIntensity:.35,side:THREE.DoubleSide,roughness:.8}));mesh.castShadow=true;
   const holder=new THREE.Object3D();holder.add(mesh);mesh.rotation.set(-Math.PI/2,0,Math.PI/2);holder.visible=false;scene.add(holder);
   return{holder,start:T.firstBill+i*T.billGap,drift:new THREE.Vector3((rnd()-.5)*.4,0,.2+rnd()*.18),yaw:(rnd()-.5)*2.4,spin:(rnd()-.5)*5,land:.0015+i*.0012,sound:false};});
  const total=bills.at(-1).start+T.slide+T.fall+T.rest,sfx=sounds(app);let crt=false;
  const pose=t=>{
   // CRT shut-off
   const u=screen.uniforms;u.sx.value=1;u.sy.value=1;u.glow.value=0;u.on.value=1;u.dot.value=0;   // every frame from t alone
   if(t<T.flash){u.glow.value=.35*t/T.flash;}
   else if(t<T.squash){const k=(t-T.flash)/(T.squash-T.flash);u.sy.value=Math.max(.004,1-ease(k)*1.0);u.glow.value=.35+.6*k;}
   else if(t<T.line){const k=(t-T.squash)/(T.line-T.squash);u.sy.value=.004;u.sx.value=Math.max(.004,1-k*k);u.glow.value=1;}
   else{u.on.value=0;u.dot.value=t<T.dot?Math.pow(1-(t-T.line)/(T.dot-T.line),2):0;}
   const pull=ease(clamp((t-T.pullFrom)/(T.pullTo-T.pullFrom)));place(pull);vignette.style.opacity=String(pull);closet.update(t);
   for(const b of bills){const k=t-b.start,h=b.holder;if(k<0){h.visible=false;continue;}h.visible=true;
    if(k<T.slide){const s=k/T.slide,j=s-.04*Math.sin(s*Math.PI*6)*(1-s);h.position.set(coinAt.x,coinAt.y,coinAt.z-.26+j*.36);h.rotation.set(0,0,0);if(!b.sound&&!skipped){b.sound=true;sfx.motor(T.slide);}}
    else{const f=clamp((k-T.slide)/T.fall),edge=new THREE.Vector3(coinAt.x,coinAt.y,coinAt.z+.1);
     h.position.set(edge.x+b.drift.x*ease(f)+.03*Math.sin(f*9)*(1-f),edge.y+(b.land-edge.y)*(f*f*.6+f*.4),edge.z+b.drift.z*ease(f));
     h.rotation.set(Math.sin(f*Math.PI)*.9*(1-f)+(-.35)*Math.sin(f*7)*(1-f),b.yaw*f+b.spin*.1*Math.sin(f*6),.5*Math.sin(f*8)*(1-f));}}
  };
  handle.debug={THREE,scene,camera,renderer,bills,coinAt,pose,total:()=>total};   // for tests / inspection
  canvas.style.visibility='visible';handle.ready=true;onReady();
  const frameLoop=now=>{if(handle.closed)return;if(app.screen!==owner){handle.close();return;}
   t0||=now;let t=(now-t0)/1000;
   // a pad button skips only once it is pressed anew (one still held from the fight does not)
   if(!skipped){const pads=navigator.getGamepads?.()||[];let down=false;for(const p of pads)if(p&&p.buttons.some(b=>b.pressed))down=true;if(down&&padReleased)skipped=true;if(!down)padReleased=true;}
   if(skipped)t=total;
   if(!crt&&!skipped){crt=true;sfx.crt();}
   pose(Math.min(t,total));renderer.render(scene,camera);
   if(t>=total){finish();return;}
   raf=requestAnimationFrame(frameLoop);};
  raf=requestAnimationFrame(frameLoop);
 }).catch(e=>{console.warn('Power-down scene unavailable:',e);handle.close();finish();});
 return handle;
}
globalThis.KIPowerDown=Object.freeze({play,preload:game=>loadCabinet(game).catch(()=>null),notes});
})();
