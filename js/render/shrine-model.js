/* Kim Wu's dragon shrine on the KI2 Dojo as a 3D model (assets/kimwu-shrine/kimwu_dragon_shrine_obj, user art, four damage
   states), seen through the stage's own camera: it stands at one spot and turns with the floor. native-stage3d-port.js
   gives the camera (actorCamera: position, yaw / pitch, focal length in 320x240 pixels) and the spot (fixedPoint).
   render() draws a square tile around the shrine; native-test.js places it. The Classic arcade viewer (boot.js) paints the
   same model straight into the board's 320x240 picture instead: loadFaces() and paint(). */
(function(){
'use strict';
const DIR='assets/kimwu-shrine/kimwu_dragon_shrine_obj/',STATES=['00_intact','01_damage1','02_damage2','03_destroyed'];
// WIDTH: the model's 3.25 units are 68 px of a full-size (scale 1) fighter sprite, as its sprites were. SPAN: tile side, same px.
const PX=68/3.25,SPAN=108,CENTRE=1.27*PX,TILE=640;
// the light, fixed to the stage: from above / below, and the sun
const SKY=[0xffffff,0x8a6a5c,1.0],SUN=[0xfff0d8,1.7,[-3,6,5]];
let three,faces;
const text=async url=>{const r=await fetch(url);if(!r.ok)throw Error('Cannot load '+url+': '+r.status);return r.text();};
const files=read=>Promise.all([read(DIR+'shrine.mtl'),...STATES.map(s=>read(DIR+'kimwu_dragon_shrine_'+s+'.obj'))]);
function materials(source){
 const out=new Map();let name=null;
 for(const line of source.split(/\r?\n/)){const p=line.trim().split(/\s+/);if(p[0]==='newmtl')name=p[1];else if(p[0]==='Kd')out.set(name,p.slice(1,4).map(Number));}
 return out;
}
// OBJ faces as flat triangles per material. Z-up with the front at -Y becomes Y-up with the front at +Z.
function triangles(source){
 const v=[],out=new Map();let list=null;
 for(const line of source.split(/\r?\n/)){const p=line.trim().split(/\s+/);
  if(p[0]==='v'){const [x,y,z]=p.slice(1,4).map(Number);v.push([x,z,-y]);}
  else if(p[0]==='usemtl'){if(!out.has(p[1]))out.set(p[1],[]);list=out.get(p[1]);}
  else if(p[0]==='f'){const at=p.slice(1).map(s=>{const n=parseInt(s,10);return v[n<0?v.length+n:n-1];});for(let i=2;i<at.length;i++)list.push(...at[0],...at[i-1],...at[i]);}}
 return out;
}
// Each state as [{points: 3 corners, colours: [front, back] 15-bit}], lit as three.js lights the model above.
function shade([mtl,...objs]){
 const linear=hex=>[16,8,0].map(s=>{const v=(hex>>s&255)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}),up=linear(SKY[0]),down=linear(SKY[1]),sun=linear(SUN[0]),length=Math.hypot(...SUN[2]),dir=SUN[2].map(v=>v/length),colours=materials(mtl);
 const lit=(kd,n)=>{const w=n[1]*.5+.5,d=Math.max(0,n[0]*dir[0]+n[1]*dir[1]+n[2]*dir[2]);
  return kd.reduce((out,k,i)=>{const v=Math.min(1,k*((down[i]+(up[i]-down[i])*w)*SKY[2]+sun[i]*d*SUN[1])/Math.PI),s=v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055;return out|Math.round(s*31)<<i*5;},0);};
 return objs.map(source=>{const out=[];for(const [name,p] of triangles(source))for(let i=0;i<p.length;i+=9){
  const points=[0,3,6].map(k=>p.slice(i+k,i+k+3)),[a,b,c]=points,u=b.map((v,k)=>v-a[k]),v=c.map((x,k)=>x-a[k]),n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],size=Math.hypot(...n);if(!size)continue;
  const unit=n.map(x=>x/size),kd=colours.get(name)||[.6,.6,.6];out.push({points,colours:[lit(kd,unit),lit(kd,unit.map(x=>-x))]});}
  return out;});
}
const loadFaces=(read=text)=>faces||=files(read).then(shade).catch(e=>{faces=null;throw e;});
// Paints one state into a 320x240 15-bit picture that starts at pixels[base]. view: native-stage3d-port.js boardView().
function paint(list,{camera:cam,spot,mask},pixels,base=0){
 const {position:p,yawCos:co,yawSin:si,pitchCos:cp,pitchSin:sp}=cam,f=cam.focal*cam.zoom,unit=PX/(32*cam.zoom),near=new Float32Array(320*240);
 for(const {points,colours} of list){
  const at=[];for(const [x,y,z] of points){const dx=spot[0]+x*unit-p[0],dy=spot[1]+y*unit-p[1],dz=spot[2]-z*unit-p[2],forward=dx*si+dz*co,depth=forward*cp-dy*sp;if(depth<.01)break;
   at.push([cam.centerX+f*(dx*co-dz*si)/depth,cam.centerY-f*(forward*sp+dy*cp)/depth,1/depth]);}
  if(at.length<3)continue;const [a,b,c]=at,area=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);if(!area)continue;
  const colour=colours[area<0?0:1],ys=at.map(v=>v[1]),xs=at.map(v=>v[0]),x0=Math.max(0,Math.ceil(Math.min(...xs)-.5)),x1=Math.min(319,Math.floor(Math.max(...xs)-.5)),y0=Math.max(0,Math.ceil(Math.min(...ys)-.5)),y1=Math.min(239,Math.floor(Math.max(...ys)-.5));
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const X=x+.5,Y=y+.5,u=((X-a[0])*(c[1]-a[1])-(Y-a[1])*(c[0]-a[0]))/area,v=((b[0]-a[0])*(Y-a[1])-(b[1]-a[1])*(X-a[0]))/area;if(u<0||v<0||u+v>1)continue;
   const i=y*320+x,d=a[2]+(b[2]-a[2])*u+(c[2]-a[2])*v;if(d<=near[i])continue;near[i]=d;if(!mask[i])pixels[base+i]=colour;}
 }
}
class ShrineModel{
 async load(){
  const [THREE,[mtl,...objs]]=await Promise.all([three||=import('../vendor/three/three.module.js'),files(text)]);
  const colours=materials(mtl);this.owned=[];
  this.scene=new THREE.Scene();this.scene.add(new THREE.HemisphereLight(...SKY));
  // the light stays with the stage, not the camera
  this.pivot=new THREE.Group();this.scene.add(this.pivot);const sun=new THREE.DirectionalLight(SUN[0],SUN[1]);sun.position.set(...SUN[2]);this.pivot.add(sun,sun.target);
  this.states=objs.map(source=>{const group=new THREE.Group();
   for(const [name,points] of triangles(source)){
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3));geometry.computeVertexNormals();
    const material=new THREE.MeshLambertMaterial({color:new THREE.Color(...(colours.get(name)||[.6,.6,.6])),side:THREE.DoubleSide});
    this.owned.push(geometry,material);group.add(new THREE.Mesh(geometry,material));}
   this.pivot.add(group);return group;});
  this.camera=new THREE.PerspectiveCamera();this.camera.matrixAutoUpdate=false;this.THREE=THREE;
  this.canvas=document.createElement('canvas');this.renderer=new THREE.WebGLRenderer({canvas:this.canvas,alpha:true,antialias:true,preserveDrawingBuffer:true});
  this.renderer.setPixelRatio(1);this.renderer.setSize(TILE,TILE,false);this.renderer.setClearColor(0,0);this.renderer.outputColorSpace=THREE.SRGBColorSpace;
  return this;
 }
 // cam: actorCamera; spot: the shrine's foot in the camera's world; turned: that world is the arena seen from the far side.
 // Returns {canvas, x, y, size, changed}: the tile in 320x240 pixels from the foot's screen position.
 render(state,cam,spot,turned){
  if(this.disposed)return null;
  const {position:p,yawCos:co,yawSin:si,pitchCos:cp,pitchSin:sp,focal,zoom}=cam,d=spot.map((v,i)=>v-p[i]);
  const forward=d[0]*si+d[2]*co,depth=forward*cp-d[1]*sp;if(!(depth>0))return null;
  const X=d[0]*co-d[2]*si,Y=forward*sp+d[1]*cp,f=focal*zoom,scale=focal/depth/32,size=SPAN*scale,unit=PX/(32*zoom);
  const key=[state,X,Y,depth,co,sp,si,turned].join();
  if(key!==this.key){this.key=key;
   // the arcade's world is left-handed: z is negated for three.js
   this.camera.matrix.set(co,si*sp,-si*cp,p[0], 0,cp,sp,p[1], si,-co*sp,co*cp,-p[2], 0,0,0,1);this.camera.matrixWorldNeedsUpdate=true;
   const near=depth*.05,far=depth*20,ox=f*X/depth,oy=f*Y/depth+CENTRE*scale;
   this.camera.projectionMatrix.set(2*f/size,0,2*ox/size,0, 0,2*f/size,2*oy/size,0, 0,0,-(far+near)/(far-near),-2*far*near/(far-near), 0,0,-1,0);
   this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
   this.pivot.position.set(spot[0],spot[1],-spot[2]);this.pivot.scale.setScalar(unit);this.pivot.rotation.y=turned?Math.PI:0;
   this.states.forEach((g,i)=>{g.visible=i===state;});
   this.renderer.render(this.scene,this.camera);this.changed=true;}
  const changed=this.changed;this.changed=false;
  return {canvas:this.canvas,x:-size/2,y:-size/2-CENTRE*scale,size,changed};
 }
 release(){if(this.disposed)return;this.disposed=true;for(const o of this.owned||[])o.dispose();this.renderer?.dispose();this.renderer?.forceContextLoss();}
}
globalThis.KIShrineModel=Object.freeze({load:()=>new ShrineModel().load(),loadFaces,paint,triangles,materials});
})();
