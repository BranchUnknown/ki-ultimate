// Shared pieces of the cabinet scenes (power-down.js: the game over; cabinet-stage.js: the Arcade Ladders picker in the
// closet and the Records showroom): the converted cabinet models, the broom closet, the screen face and its CRT shader, the
// arcade-cash bills. Exposed as KICabinetScene.
(function(){
'use strict';
const CABINETS={
 1:{url:'assets/cabinets/ki1-cabinet.glb',screen:'[0082_LightSeaGreen]',glass:'[Translucent Glass Sky Reflection]'},
 2:{url:'assets/cabinets/ki2-cabinet.glb',screen:'[Translucent_Glass_Sky_Reflection]',glass:null},
};
const BILL_SLOTS={
 1:{center:[.98425,.60043,-.27017],billWidth:.055},
 2:{center:[1.0795,.60675,-.26482],billWidth:.044,depth:.012,sideWall:.005,rail:.0075,
    doorMaterial:'[Color_B02]',textureCenter:[281/640,155/480]},
};
const tLabel=text=>globalThis.KILang?.t(text)??text;
const BILLS=[50,20,10,5,1];
const ease=x=>x<=0?0:x>=1?1:x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2,clamp=x=>Math.max(0,Math.min(1,x));
let modules=null,cache={};
const three=()=>modules||=Promise.all([import('../vendor/three/three.module.js'),import('../vendor/three/GLTFLoader.js')]);
// the file is fetched once; every play parses a fresh scene (each play swaps the screen materials)
function cabinetBytes(game){const c=CABINETS[game];if(!cache[game]){cache[game]=fetch(c.url).then(r=>{if(!r.ok)throw Error('cabinet '+r.status);return r.arrayBuffer();});cache[game].catch(()=>{delete cache[game];});}return cache[game];}
// the main menu calls this a moment after it opens, so Arcade Ladders / Records find everything downloaded
function preload(){three().catch(()=>{modules=null;});for(const g of [1,2])cabinetBytes(g).catch(()=>{});}
function loadCabinet(game){
 const c=CABINETS[game],bytes=cabinetBytes(game);
 return Promise.all([three(),bytes]).then(([[,{GLTFLoader}],buffer])=>new GLTFLoader().parseAsync(buffer.slice(0),new URL('.',new URL(c.url,location.href)).href));
}
// both cabinets stand side by side against the closet's back wall: KI1 on the left, KI2 on the right
const SPOTS={1:{x:-.42,yaw:.03},2:{x:.42,yaw:-.025}};
// a bill split of the cash, largest first (at most 8 notes)
function notes(cash){const out=[];let left=Math.max(0,Math.round(cash||0));for(const b of BILLS)while(left>=b&&out.length<8){out.push(b);left-=b;}return out.length?out:[1];}
function billTexture(THREE,value){
 const c=document.createElement('canvas');c.width=512;c.height=216;const g=c.getContext('2d');
 const bg=g.createLinearGradient(0,0,512,216);bg.addColorStop(0,'#c9d6bd');bg.addColorStop(.5,'#e2e8d4');bg.addColorStop(1,'#b9c9ad');
 g.fillStyle=bg;g.fillRect(0,0,512,216);g.strokeStyle='#2f5a3a';g.lineWidth=10;g.strokeRect(9,9,494,198);g.lineWidth=2;g.strokeRect(22,22,468,172);
 for(let i=0;i<40;i++){g.strokeStyle='rgba(47,90,58,.12)';g.beginPath();g.ellipse(256,108,40+i*5,22+i*2,0,0,Math.PI*2);g.stroke();}
 g.fillStyle='#2f5a3a';g.beginPath();g.ellipse(256,108,62,70,0,0,Math.PI*2);g.fill();
 g.fillStyle='#e2e8d4';g.font='bold 64px Georgia,serif';g.textAlign='center';g.textBaseline='middle';g.fillText('KI',256,112);
 g.fillStyle='#2f5a3a';g.font='bold 54px Georgia,serif';for(const [x,y] of [[62,62],[450,62],[62,156],[450,156]])g.fillText(String(value),x,y);
 g.font='bold 20px Georgia,serif';g.fillText(tLabel('ARCADE CASH'),256,32);g.fillText(tLabel(value===1?'ONE DOLLAR':value+' DOLLARS'),256,190);
 const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t;
}
// The cabinet's resting place: a dingy, forgotten broom closet. Stained concrete floor, grimy painted cinderblock, one bare
// bulb on a cord (flickering), the hallway's light spilling in through the open door behind the camera, a broom, a mop
// and bucket, a rusty shelf of junk, cardboard boxes, a wet-floor sign, cobwebs and dust in the air. Closet: x -1.1..1.1,
// z -0.75 (back wall)..2.5 (door), ceiling 2.4 m; the cabinet stands at the origin facing the door (+Z).
const W=1.45,BACK=-.6,DOOR=2.8,CEIL=2.4;
function canvasTex(THREE,w,h,draw,repeat){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);
 const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;if(repeat){t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(...repeat);}return t;}
function rng(seed){let s=seed;return()=>(s=(s*16807)%2147483647)/2147483647;}
function concrete(THREE){return canvasTex(THREE,1024,1024,(g,w,h)=>{const r=rng(3);g.fillStyle='#5a5650';g.fillRect(0,0,w,h);
 const img=g.getImageData(0,0,w,h),d=img.data;for(let i=0;i<d.length;i+=4){const n=(r()-.5)*26;d[i]+=n;d[i+1]+=n;d[i+2]+=n;}g.putImageData(img,0,0);
 for(let i=0;i<46;i++){const x=r()*w,y=r()*h,s=20+r()*120,gr=g.createRadialGradient(x,y,0,x,y,s);const dark=r()<.75;
  gr.addColorStop(0,dark?'rgba(30,24,16,.35)':'rgba(150,140,120,.18)');gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(x-s,y-s,s*2,s*2);}
 g.strokeStyle='rgba(20,18,15,.55)';for(let i=0;i<9;i++){g.lineWidth=1+r()*1.5;g.beginPath();let x=r()*w,y=r()*h;g.moveTo(x,y);for(let j=0;j<12;j++){x+=(r()-.5)*70;y+=(r()-.3)*50;g.lineTo(x,y);}g.stroke();}
 g.fillStyle='rgba(15,12,8,.5)';for(let i=0;i<500;i++)g.fillRect(r()*w,r()*h,1+r()*3,1+r()*3);},[2,3]);}
// painted cinderblock, 0.4 x 0.2 m blocks; grime toward the floor, rust-brown water streaks from the top, peeled patches
function blockWall(THREE,width,height,seed){const px=200;return canvasTex(THREE,Math.round(width*px),Math.round(height*px),(g,w,h)=>{const r=rng(seed);
 g.fillStyle='#626553';g.fillRect(0,0,w,h);const img=g.getImageData(0,0,w,h),d=img.data;for(let i=0;i<d.length;i+=4){const n=(r()-.5)*14;d[i]+=n;d[i+1]+=n;d[i+2]+=n;}g.putImageData(img,0,0);
 g.strokeStyle='rgba(40,38,32,.55)';g.lineWidth=3;const bw=.4*px,bh=.2*px;
 for(let row=0;row*bh<h;row++){const y=h-row*bh;g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke();for(let x=(row%2)*bw/2;x<w;x+=bw){g.beginPath();g.moveTo(x,y);g.lineTo(x,y-bh);g.stroke();}}
 const grime=g.createLinearGradient(0,h,0,h*.45);grime.addColorStop(0,'rgba(24,20,14,.9)');grime.addColorStop(1,'rgba(24,20,14,0)');g.fillStyle=grime;g.fillRect(0,0,w,h);
 const top=g.createLinearGradient(0,0,0,h*.2);top.addColorStop(0,'rgba(20,18,14,.55)');top.addColorStop(1,'rgba(20,18,14,0)');g.fillStyle=top;g.fillRect(0,0,w,h);
 for(let i=0;i<Math.round(width*6);i++){const x=r()*w,len=h*(.2+r()*.7),sw=6+r()*22,gr=g.createLinearGradient(0,0,0,len);gr.addColorStop(0,'rgba(92,58,24,.5)');gr.addColorStop(1,'rgba(92,58,24,0)');g.fillStyle=gr;g.fillRect(x,0,sw,len);}
 for(let i=0;i<Math.round(width*4);i++){const x=r()*w,y=r()*h,s=8+r()*30;g.fillStyle='rgba(165,160,140,.35)';g.beginPath();for(let a=0;a<7;a++){const q=a/7*Math.PI*2,rr=s*(.6+r()*.5);g.lineTo(x+Math.cos(q)*rr,y+Math.sin(q)*rr*.7);}g.fill();}});}
function cobweb(THREE){return canvasTex(THREE,256,256,(g,w,h)=>{g.strokeStyle='rgba(225,225,215,.55)';g.lineWidth=1;
 const spokes=9;for(let i=0;i<spokes;i++){const a=i/(spokes-1)*Math.PI/2;g.beginPath();g.moveTo(0,0);g.lineTo(Math.cos(a)*w,Math.sin(a)*h);g.stroke();}
 for(let ring=1;ring<10;ring++){g.beginPath();for(let i=0;i<spokes;i++){const a=i/(spokes-1)*Math.PI/2,rr=ring*24*(1+(i%2)*.06);g.lineTo(Math.cos(a)*rr,Math.sin(a)*rr);}g.stroke();}
 g.strokeStyle='rgba(225,225,215,.25)';g.beginPath();g.moveTo(40,250);g.quadraticCurveTo(80,120,250,60);g.stroke();});}
function signTex(THREE){return canvasTex(THREE,256,384,(g,w,h)=>{g.fillStyle='#e7c21b';g.fillRect(0,0,w,h);g.fillStyle='rgba(60,45,10,.25)';for(let i=0;i<40;i++)g.fillRect(Math.random()*w,Math.random()*h,2+Math.random()*10,1+Math.random()*4);
 g.fillStyle='#111';g.font='bold 46px Arial';g.textAlign='center';g.fillText(tLabel('CAUTION'),w/2,70);g.beginPath();g.moveTo(w/2,110);g.lineTo(w/2+70,230);g.lineTo(w/2-70,230);g.closePath();g.fill();
 g.fillStyle='#e7c21b';g.font='bold 80px Arial';g.fillText('!',w/2,218);g.fillStyle='#111';g.font='bold 34px Arial';g.fillText(tLabel('WET'),w/2,290);g.fillText(tLabel('FLOOR'),w/2,330);});}
// opts.door: the closet's front wall with a door in it, and a strip of hallway outside (the Arcade Ladders way in)
function buildCloset(THREE,scene,opts={}){
 const mat=(o)=>new THREE.MeshStandardMaterial({roughness:.9,...o}),add=(m,x,y,z,ry=0,rx=0,rz=0)=>{m.position.set(x,y,z);m.rotation.set(rx,ry,rz);m.castShadow=m.receiveShadow=true;scene.add(m);return m;};
 scene.background=new THREE.Color(0x0b0907);scene.fog=new THREE.Fog(0x0b0907,3.2,8);
 // shell
 const floor=add(new THREE.Mesh(new THREE.PlaneGeometry(2*W,DOOR-BACK+1),mat({map:concrete(THREE),roughness:.97})),0,0,(DOOR+BACK)/2+.5,0,-Math.PI/2);
 const depth=DOOR-BACK,side=[[-W,Math.PI/2,1],[W,-Math.PI/2,2]];
 for(const [x,ry,seed] of side)add(new THREE.Mesh(new THREE.PlaneGeometry(depth,CEIL),mat({map:blockWall(THREE,depth,CEIL,seed)})),x,CEIL/2,(DOOR+BACK)/2,ry);
 add(new THREE.Mesh(new THREE.PlaneGeometry(2*W,CEIL),mat({map:blockWall(THREE,2*W,CEIL,5)})),0,CEIL/2,BACK);
 add(new THREE.Mesh(new THREE.PlaneGeometry(2*W,depth),mat({color:0x4a463c,roughness:1})),0,CEIL,(DOOR+BACK)/2,0,Math.PI/2);
 // baseboard pipe along the back wall
 add(new THREE.Mesh(new THREE.CylinderGeometry(.025,.025,2*W,12),mat({color:0x5d4a37,metalness:.6,roughness:.6})),0,.12,BACK+.05,0,0,Math.PI/2);
 // broom against the left wall
 const wood=mat({color:0x8a6a45,roughness:.7});
 const broom=new THREE.Group();broom.add(new THREE.Mesh(new THREE.CylinderGeometry(.012,.012,1.3,10),wood));
 const bristle=new THREE.Mesh(new THREE.BoxGeometry(.06,.16,.32),mat({color:0x9c8650,roughness:1}));bristle.position.y=-.72;broom.add(bristle);
 const head=new THREE.Mesh(new THREE.BoxGeometry(.05,.05,.3),mat({color:0x3b2f25}));head.position.y=-.63;broom.add(head);
 broom.traverse(o=>{o.castShadow=o.receiveShadow=true;});broom.position.set(-W+.13,.8,.75);broom.rotation.set(0,0,-.13);scene.add(broom);
 // mop bucket with wringer and a mop leaning out of it
 const yellow=mat({color:0xc99a12,roughness:.55});
 const bucket=add(new THREE.Mesh(new THREE.CylinderGeometry(.2,.17,.32,24,1,true),new THREE.MeshStandardMaterial({color:0xc99a12,roughness:.55,side:THREE.DoubleSide})),-1.12,.18,1.35);
 add(new THREE.Mesh(new THREE.CircleGeometry(.17,24),yellow),-1.12,.025,1.35,0,-Math.PI/2);
 add(new THREE.Mesh(new THREE.CircleGeometry(.185,24),mat({color:0x3d4033,roughness:.3,metalness:.1})),-1.12,.22,1.35,0,-Math.PI/2);   // grey water
 add(new THREE.Mesh(new THREE.BoxGeometry(.16,.1,.2),mat({color:0x6c6e70,metalness:.5,roughness:.5})),-1.12,.37,1.22);
 for(const dx of [-.2,.2])add(new THREE.Mesh(new THREE.SphereGeometry(.025,10,8),mat({color:0x222222})),-1.12+dx*.9,.025,1.35+dx*.5);
 add(new THREE.Mesh(new THREE.CylinderGeometry(.012,.012,1.4,10),wood),-1.23,.88,1.3,0,.05,.22);
 add(new THREE.Mesh(new THREE.SphereGeometry(.09,12,8),mat({color:0x8d8676,roughness:1})),-1.12,.24,1.36).scale.set(1.2,.6,1.2);
 // rusty steel shelf on the right wall, with junk
 const steel=mat({color:0x6b6157,metalness:.55,roughness:.75});
 for(const z of [-.55,.45])for(const x of [W-.33,W-.03])add(new THREE.Mesh(new THREE.BoxGeometry(.03,1.8,.03),steel),x,.9,z);
 for(const y of [.35,.85,1.35,1.78])add(new THREE.Mesh(new THREE.BoxGeometry(.32,.02,1.03),steel),W-.18,y,-.05);
 const r=rng(9),can=(x,y,z,c)=>{add(new THREE.Mesh(new THREE.CylinderGeometry(.075,.075,.14,18),mat({color:c,metalness:.4,roughness:.5})),x,y+.07,z);};
 can(W-.2,.36,-.4,0x8d8c86);can(W-.2,.36,-.22,0x9a6a3a);can(W-.22,.86,.25,0xb6b3a9);can(W-.16,1.36,-.35,0x5b6c7c);can(W-.2,1.36,-.18,0x8d8c86);
 const box=(x,y,z,sx,sy,sz,ry,c=0x8a6d48)=>add(new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz),mat({color:c,roughness:1})),x,y+sy/2,z,ry);
 box(W-.18,.86,-.25,.26,.2,.3,.1);box(W-.18,.36,.2,.27,.3,.35,-.05);box(W-.17,1.36,.2,.24,.16,.28,.2,0x7a1f1a);   // red toolbox
 add(new THREE.Mesh(new THREE.CylinderGeometry(.06,.06,.22,16),mat({color:0xe8e4da})),W-.18,1.79+.11,-.3);   // paper towels
 for(let i=0;i<3;i++)add(new THREE.Mesh(new THREE.TorusGeometry(.07,.012,8,20),mat({color:0x2a2a2a})),W-.18,1.8+.012,.1+i*.05,0,-Math.PI/2);   // coiled cord
 // cardboard boxes stacked in the back-left corner, and a light-tube box leaning on them
 box(-W+.27,0,BACK+.3,.5,.42,.5,.08);box(-W+.25,.42,BACK+.28,.42,.3,.4,-.15,0x7f6542);box(-W+.24,0,.55,.3,.24,.34,.3);
 add(new THREE.Mesh(new THREE.BoxGeometry(.1,1.25,.06),mat({color:0x9b8a68})),-W+.56,.62,BACK+.6,0,0,-.08);
 // wet-floor sign, folded, leaning on the right wall near the door
 const sign=new THREE.Mesh(new THREE.PlaneGeometry(.3,.6),new THREE.MeshStandardMaterial({map:signTex(THREE),roughness:.6,side:THREE.DoubleSide}));add(sign,W-.06,.3,1.75,-Math.PI/2,0,.08);
 // cobwebs in the two back top corners
 const web=cobweb(THREE),webMat=new THREE.MeshBasicMaterial({map:web,transparent:true,depthWrite:false,side:THREE.DoubleSide,opacity:.8,fog:true});
 for(const [x,sx] of [[-W+.002,1],[W-.002,-1]]){const m=new THREE.Mesh(new THREE.PlaneGeometry(.5,.5),webMat);m.position.set(x,CEIL-.25,BACK+.25);m.rotation.y=Math.PI/2*sx;m.scale.x=sx;m.rotation.z=Math.PI;scene.add(m);}
 // bare bulb on a cord, slightly off-centre in front of the cabinet

 // front wall and door (opts.door): a 0.95 m doorway at DX, the door hinged on its left edge, opening out into the hallway
 let door=null;
 if(opts.door){const DX=.05,DW=.95,DH=2.05,T=.12,L=DX-DW/2,R=DX+DW/2,wall=mat({map:blockWall(THREE,2*W,CEIL,7)});
  const piece=(x0,x1,y0,y1)=>{const m=add(new THREE.Mesh(new THREE.BoxGeometry(x1-x0,y1-y0,T),wall),(x0+x1)/2,(y0+y1)/2,DOOR+T/2);m.material=wall.clone();m.material.map=wall.map.clone();m.material.map.repeat.set((x1-x0)/(2*W),(y1-y0)/CEIL);m.material.map.offset.set((x0+W)/(2*W),y0/CEIL);m.material.map.needsUpdate=true;return m;};
  piece(-W-.4,L,0,CEIL);piece(R,W+.4,0,CEIL);piece(L,R,DH,CEIL);
  const trim=mat({color:0x2b2a26,roughness:.6,metalness:.3});for(const [x,w,y,h] of [[L-.03,.06,DH/2,DH],[R+.03,.06,DH/2,DH],[DX,DW+.12,DH+.03,.06]])add(new THREE.Mesh(new THREE.BoxGeometry(w,h,T+.02),trim),x,y,DOOR+T/2);
  add(new THREE.Mesh(new THREE.PlaneGeometry(2*W+.8,3),mat({map:concrete(THREE),roughness:.95})),0,.001,DOOR+T+1.5,0,-Math.PI/2);   // hallway floor
  const face=canvasTex(THREE,256,560,(g,w,h)=>{const r=rng(21);g.fillStyle='#4a524a';g.fillRect(0,0,w,h);
   const img=g.getImageData(0,0,w,h),d=img.data;for(let i=0;i<d.length;i+=4){const n=(r()-.5)*16;d[i]+=n;d[i+1]+=n;d[i+2]+=n;}g.putImageData(img,0,0);
   g.strokeStyle='rgba(20,22,18,.6)';g.lineWidth=4;g.strokeRect(26,40,w-52,200);g.strokeRect(26,280,w-52,190);   // panels
   g.fillStyle='#6b6a62';g.fillRect(0,h-60,w,60);g.fillStyle='rgba(0,0,0,.25)';for(let i=0;i<60;i++)g.fillRect(r()*w,h-60+r()*60,2+r()*18,1+r()*2);   // kick plate
   for(let i=0;i<26;i++){g.strokeStyle='rgba(15,15,12,'+(.15+r()*.3)+')';g.lineWidth=1+r()*2;g.beginPath();const x=r()*w,y=h*.55+r()*h*.4;g.moveTo(x,y);g.lineTo(x+(r()-.5)*40,y+(r()-.5)*10);g.stroke();}   // scuffs
   g.fillStyle='#b9b29a';g.fillRect(58,96,140,44);g.strokeStyle='#2a2820';g.lineWidth=3;g.strokeRect(58,96,140,44);g.fillStyle='#22211b';g.font='bold 26px Arial';g.textAlign='center';g.textBaseline='middle';g.fillText(tLabel('JANITOR'),128,119);
   const gr=g.createLinearGradient(0,0,0,h);gr.addColorStop(0,'rgba(0,0,0,.15)');gr.addColorStop(1,'rgba(0,0,0,.35)');g.fillStyle=gr;g.fillRect(0,0,w,h);});
  const pivot=new THREE.Group();pivot.position.set(L,0,DOOR+T);scene.add(pivot);
  const slab=new THREE.Mesh(new THREE.BoxGeometry(DW-.01,DH-.01,.045),[mat({color:0x3d443d}),mat({color:0x3d443d}),mat({color:0x3d443d}),mat({color:0x3d443d}),mat({map:face,roughness:.75}),mat({map:face,roughness:.75})]);
  slab.position.set(DW/2,DH/2,-.03);slab.castShadow=slab.receiveShadow=true;pivot.add(slab);
  const brass=mat({color:0x9a8150,metalness:.85,roughness:.35});for(const z of [.04,-.1]){const k=new THREE.Mesh(new THREE.SphereGeometry(.03,14,10),brass);k.position.set(DW-.1,.98,z);k.castShadow=true;pivot.add(k);}
  // a tired hallway fixture above and in front of the door, so the shut door reads while the cabinets load
  const lamp=new THREE.PointLight(0xb8c4d8,2.6,4,2);lamp.position.set(.5,2.3,DOOR+1.1);scene.add(lamp);
  door={pivot,set(a){pivot.rotation.y=-a;}};}
 const bulbAt=new THREE.Vector3(0,1.78,1.05);   // between the two cabinets, in view
 {const cord=new THREE.Mesh(new THREE.CylinderGeometry(.004,.004,CEIL-bulbAt.y,6),mat({color:0x111111}));cord.position.set(bulbAt.x,(CEIL+bulbAt.y)/2,bulbAt.z);scene.add(cord);}
 {const socket=new THREE.Mesh(new THREE.CylinderGeometry(.016,.02,.05,12),mat({color:0x2a2a2a,metalness:.5}));socket.position.copy(bulbAt).y+=.035;scene.add(socket);}
 const glass=new THREE.MeshStandardMaterial({color:0xfff1c8,emissive:0xffc070,emissiveIntensity:3}),bulb=new THREE.Mesh(new THREE.SphereGeometry(.03,16,12),glass);bulb.position.copy(bulbAt);bulb.scale.y=1.25;scene.add(bulb);
 const light=new THREE.PointLight(0xffa850,4.2,0,2);light.position.copy(bulbAt).add(new THREE.Vector3(0,-.04,0));light.castShadow=true;light.shadow.mapSize.set(1024,1024);light.shadow.bias=-.002;light.shadow.radius=3;scene.add(light);
 // the hallway behind the camera: a cool spill through the open door, and a dim bounce
 const hall=new THREE.SpotLight(0x8ea2c8,3.2,9,Math.PI/6,.8,2);hall.position.set(.35,2.05,DOOR+1.4);hall.target.position.set(0,.2,.4);hall.castShadow=true;hall.shadow.mapSize.set(1024,1024);scene.add(hall,hall.target);
 scene.add(new THREE.HemisphereLight(0x3a3a30,0x080706,.12));
 // dust in the air, catching the bulb
 const N=260,dust=new Float32Array(N*3),base=[];for(let i=0;i<N;i++){base.push([(r()*2-1)*(W-.1),.2+r()*(CEIL-.4),BACK+.2+r()*(DOOR-BACK-.4),r()*6.28]);}
 const dg=new THREE.BufferGeometry();dg.setAttribute('position',new THREE.BufferAttribute(dust,3));
 // each mote a soft round dot (a bare PointsMaterial draws squares)
 const mote=canvasTex(THREE,64,64,(g,w,h)=>{const gr=g.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(.45,'rgba(255,255,255,.75)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,w,h);});
 const motes=new THREE.Points(dg,new THREE.PointsMaterial({color:0xd8c8a8,size:.008,map:mote,alphaTest:.02,transparent:true,opacity:.55,depthWrite:false}));scene.add(motes);
 // level (0..1) dims the bulb: 0 is off (the Arcade Ladders way in switches it on)
 const api={door,level:1,
  update(t){
   // flicker: a steady hum with a stutter now and then (stateless in t)
   const stutter=(t>2.05&&t<2.18)||(t>2.3&&t<2.36)||((t%5.3)>5.1)?.25:1;
   const k=stutter*(.93+.07*Math.sin(t*50)*Math.sin(t*13.7))*api.level;light.intensity=4.2*k;glass.emissiveIntensity=3*k;
   for(let i=0;i<N;i++){const [x,y,z,p]=base[i];dust[i*3]=x+.05*Math.sin(t*.3+p);dust[i*3+1]=y+.04*Math.sin(t*.21+p*2);dust[i*3+2]=z+.05*Math.cos(t*.27+p);}
   dg.attributes.position.needsUpdate=true;}};
 return api;
}
// the screen face's plane: centre, outward normal, up / right axes in the plane, size; and plane UVs (0..1) for its vertices
function screenFrame(THREE,meshes){
 const pts=[],n=new THREE.Vector3();
 for(const m of meshes){m.updateWorldMatrix(true,false);const p=m.geometry.attributes.position,nr=m.geometry.attributes.normal,nm=new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
  for(let i=0;i<p.count;i++){pts.push(new THREE.Vector3().fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld));if(nr)n.add(new THREE.Vector3().fromBufferAttribute(nr,i).applyMatrix3(nm));}}
 const center=pts.reduce((a,b)=>a.add(b),new THREE.Vector3()).multiplyScalar(1/pts.length);n.normalize();if(n.z<0)n.negate();
 const up=new THREE.Vector3(0,1,0).addScaledVector(n,-n.y).normalize(),right=new THREE.Vector3().crossVectors(up,n).normalize();
 let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;for(const p of pts){const d=p.clone().sub(center),x=d.dot(right),y=d.dot(up);x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}
 // the picture is 4:3 inside the face (the glass of some models is squarer); the rest of the face stays dead glass
 const mid=center.clone().addScaledVector(right,(x0+x1)/2).addScaledVector(up,(y0+y1)/2),fw=x1-x0,fh=y1-y0,w=fw/fh>4/3?fh*4/3:fw,h=w*3/4;
 for(const m of meshes){const p=m.geometry.attributes.position,uv=new Float32Array(p.count*2);
  for(let i=0;i<p.count;i++){const d=new THREE.Vector3().fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld).sub(mid);uv[i*2]=d.dot(right)/w+.5;uv[i*2+1]=d.dot(up)/h+.5;}
  m.geometry=m.geometry.clone();m.geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));}
 return {center:mid,normal:n,up,right,w,h};
}
function screenMaterial(THREE,picture){
 const tex=picture?new THREE.DataTexture(picture,320,240,THREE.RGBAFormat):new THREE.DataTexture(new Uint8Array(4),1,1,THREE.RGBAFormat);
 tex.colorSpace=THREE.SRGBColorSpace;tex.magFilter=THREE.LinearFilter;tex.minFilter=THREE.LinearFilter;tex.needsUpdate=true;
 return new THREE.ShaderMaterial({uniforms:{map:{value:tex},sx:{value:1},sy:{value:1},glow:{value:0},on:{value:1},dot:{value:0},glitch:{value:0},time:{value:0},seed:{value:0}},
  vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
  // glitch (0..1): a bad signal, stepped 14 times a second from time + seed: torn bands, RGB split, vertical jumps,
  // bursts of static, a rolling bar and flicker (the Arcade Ladders picker's Ultimate Ladder row)
  fragmentShader:`uniform sampler2D map;uniform float sx,sy,glow,on,dot,glitch,time,seed;varying vec2 vUv;
   float h(float n){return fract(sin(n*12.9898+seed*78.233)*43758.5453);}
   void main(){vec2 q=vUv-.5;vec2 p=q/vec2(sx,sy)+.5;vec3 col=vec3(.012,.014,.018);
    if(on>0.&&p.x>=0.&&p.x<=1.&&p.y>=0.&&p.y<=1.){
     vec2 s=p;float split=0.,snow=0.,dim=1.;
     if(glitch>0.){float tb=floor(time*14.),burst=step(.45,h(tb*1.7)),band=floor(p.y*(10.+20.*h(tb*.3)));
      s.x+=(h(band+tb*3.1)-.5)*.16*burst*step(.55,h(band*.7+tb))*glitch;
      s.y+=(h(tb*2.3)>.88?(h(tb*4.1)-.5)*.35:0.)*glitch;
      split=(.004+.02*burst*h(tb*5.3))*glitch;
      snow=step(.82,h(tb*6.7))*glitch*.85;
      float roll=fract(time*.37+seed*.5);dim=1.-glitch*(.3*smoothstep(.06,0.,abs(p.y-roll))+.18*burst*h(tb*8.9));}
     vec2 a=vec2(fract(s.x+split),1.-fract(s.y)),b=vec2(fract(s.x),1.-fract(s.y)),d=vec2(fract(s.x-split),1.-fract(s.y));
     vec3 c=vec3(texture2D(map,a).r,texture2D(map,b).g,texture2D(map,d).b);
     vec2 g=floor(p*vec2(320.,240.));float n=fract(sin(g.x*12.9898+g.y*78.233+floor(time*30.)*1.37)*43758.5453);   // (the dot uniform hides dot())
     c=mix(c,vec3(n),snow)*dim;
     c*=.9+.1*sin(p.y*240.*6.2831853);col=mix(c,vec3(1.),glow)*on;}
    float r=length(q*vec2(1.333,1.));col+=vec3(.85,.92,1.)*dot*exp(-r*r/(.00025+.0012*dot));
    col+=vec3(.03,.035,.04)*(1.-smoothstep(.0,.7,r));
    gl_FragColor=vec4(col,1.);
    #include <colorspace_fragment>
   }`});
}
function addBillReceiver(THREE,door,{center,billWidth,depth=.027,sideWall=.009,rail=.011,textureCenter},doorMaterial){
 const receiver=new THREE.Group();receiver.name='BillReceiver';receiver.position.set(...center);door.add(receiver);
 const housing=doorMaterial||new THREE.MeshStandardMaterial({color:0x29292b,roughness:.7,metalness:.25});
 const lip=doorMaterial||new THREE.MeshStandardMaterial({color:0x646261,roughness:.54,metalness:.4});
 const recess=new THREE.MeshBasicMaterial({color:0x080809});
 const opening=billWidth+.012,outer=opening+2*sideWall,gap=.009;
 const box=(material,x,y,z,d,h,w)=>{
  const geometry=new THREE.BoxGeometry(d,h,w);
  if(doorMaterial&&material===doorMaterial){
   const pos=geometry.attributes.position,uv=geometry.attributes.uv;
   // Project from the cabinet face so the inset texture continues across the receiver.
   for(let i=0;i<pos.count;i++){
    const dy=y+pos.getY(i),dz=z+pos.getZ(i);
    uv.setXY(i,textureCenter[0]+.0094*dy-1.075*dz,textureCenter[1]-1.4343*dy+.031*dz);
   }
  }
  const mesh=new THREE.Mesh(geometry,material);
  mesh.position.set(x,y,z);receiver.add(mesh);
 };
 box(recess,.004,0,0,.008,gap+rail*2,outer);
 for(const side of [-1,1]){
  const y=side*(gap+rail)/2;
  box(housing,depth/2,y,0,depth,rail,outer);
  box(lip,depth-.001,y,0,.003,.002,opening);
  box(housing,depth/2,0,side*(opening+sideWall)/2,depth,gap,sideWall);
 }
 const mouth=new THREE.Object3D();mouth.name='BillReceiverMouth';mouth.position.x=depth;receiver.add(mouth);
 return {mouth,billWidth};
}
// Put a parsed cabinet in its closet spot (or at the origin, spot null). The glass over a
// screen is made see-through so the screen face shows.
function stand(THREE,scene,gltf,which,spot=SPOTS[which]){const cab=gltf.scene,cfg=CABINETS[which],found={cab,screens:[],coin:null,billReceiver:null};if(spot){cab.position.x=spot.x;cab.rotation.y=spot.yaw;}scene.add(cab);cab.updateMatrixWorld(true);
 const slot=BILL_SLOTS[which];let doorMaterial;
 cab.traverse(o=>{if(o.name==='CoinReturn')found.coin=o;if(!o.isMesh)return;o.castShadow=true;o.receiveShadow=true;const name=o.material?.name;
  if(slot.doorMaterial&&name===slot.doorMaterial)doorMaterial=o.material;
  if(name===cfg.screen)found.screens.push(o);else if(cfg.glass&&name===cfg.glass){o.material=o.material.clone();o.material.transparent=true;o.material.opacity=.12;o.material.depthWrite=false;}});
 if(found.coin?.parent)found.billReceiver=addBillReceiver(THREE,found.coin.parent,slot,doorMaterial);
 return found;}
globalThis.KICabinetScene=Object.freeze({CABINETS,SPOTS,three,preload,loadCabinet,notes,billTexture,buildCloset,screenFrame,screenMaterial,stand,ease,clamp,closet:{W,BACK,DOOR,CEIL}});
})();
