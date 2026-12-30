// Optional Ultimate presentation only: no actor fields, hitboxes or arcade random state are changed.
(function(){'use strict';
// Original and new particle layers are independent of the contact flash.
const modes=['original','extra','stacked','off'],labels=['Original','Extra','Original + Extra','Off'];
// the new particles play in Extra and Original + Extra; the arcade's own hit effects show in Original and Original + Extra
const extrasOn=()=>{const m=mode();return m==='extra'||m==='stacked';},originalOn=()=>{const m=mode();return m==='original'||m==='stacked';};
function hitSparksOn(){try{return localStorage.getItem('kiu.hitSparks')!=='off';}catch{return true;}}
function setHitSparks(on){try{localStorage.setItem('kiu.hitSparks',on?'on':'off');}catch{}}
// the player's choice, before the Slowdown Guard (perf-guard.js): with the extras dropped for the session, Extra and
// Original + Extra play as Original, so hits keep the arcade's sparks
const extrasWanted=()=>{const m=saved();return m==='extra'||m==='stacked';};
function saved(){try{const m=localStorage.getItem('kiu.impactParticles');return modes.includes(m)?m:'original';}catch{return 'original';}}
function mode(){const m=saved();return (m==='extra'||m==='stacked')&&globalThis.KIPerfGuard?.off('particles')?'original':m;}
function setMode(value){if(!modes.includes(value))return;try{localStorage.setItem('kiu.impactParticles',value);}catch{}}
// Hit Colors by Strength (Settings > Gameplay): punch / kick hit effects and sparks blue / yellow / red for Quick / Medium / Fierce
const STRENGTH=[[.3,.6,1],[1,.88,.18],[1,.16,.1]];
const COLOR_CHOICES=['default','strength','blue','yellow','red'];
function colorMode(layer){
 try{
  const saved=localStorage.getItem('kiu.impactColor.'+layer);
  if(COLOR_CHOICES.includes(saved))return saved;
  return localStorage.getItem('kiu.strengthColors')==='on'?'strength':'default';
 }catch{return 'default';}
}
function setColorMode(layer,value){if(COLOR_CHOICES.includes(value))try{localStorage.setItem('kiu.impactColor.'+layer,value);}catch{}}
const strengthColors=()=>colorMode('new')==='strength';
const setStrengthColors=on=>setColorMode('new',on?'strength':'default');
function layerTint(layer,strength,mode=colorMode(layer)){
 if(mode==='strength')return STRENGTH[strength]||null;
 return STRENGTH[COLOR_CHOICES.indexOf(mode)-2]||null;
}
// projectile sparks take the projectile's colour, keyed thrower game:type (each thrower's shots share one colour). Measured from the rendered
// projectile art (average of its saturated pixels), then brightened so the largest channel is 1.
const PROJECTILE={'1:1':[0.83,1,0.33],'1:5':[0.52,0.5,1],'1:6':[0.72,0.49,1],'1:7':[1,0.52,0.06],'1:8':[1,0.3,0],'1:9':[1,0.78,0.06],'1:10':[1,0.5,0],'1:11':[1,0.4,0],'2:1':[0.75,1,0.45],'2:3':[1,0.62,0.18],'2:5':[0.52,0.6,1],'2:6':[0.54,0.48,1],'2:7':[0.59,0.49,1],'2:9':[1,0.55,0.13],'2:11':[1,0.58,0.06]};   // KI2 Fulgore: Laser Storm and Eye Laser alike; Kim Wu: the white-violet Fire Flower burst
const FIRE=[1,.38,.055],FIRE_TAIL=[1,.16,.015];   // the original orange (unknown projectiles)
function colorFor(e){const tint=layerTint('new',e.particleStrength??e.strength);if(tint)return {rgb:tint,alpha:1};
 if(e.projectile)return {rgb:PROJECTILE[e.game+':'+e.type]||FIRE,alpha:1};
 return {rgb:[1,1,1],alpha:.2};}   // regular punches and kicks: faint white
class Scene{
 constructor({enabled=extrasOn,color=colorFor}={}){this.enabled=enabled;this.color=color;this.particles=[];this.free=Array.from({length:640},()=>({x:.1,y:.1,z:.1,floor:0,vx:.1,vy:.1,vz:.1,age:0,life:0,size:.1,ground:false}));this.clock=null;this.seed=0x51a7;this.core={add:true,tint:[1,1,1,1]};this.tail={add:true,tint:[1,1,1,1]};}
 clear(){for(const p of this.particles)this.free.push(p);this.particles.length=0;}
 random(){this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;return this.seed/4294967296;}
 // Hit Colors by Strength on: punch / kick hits throw a few large sparks, a readable strength guide rather than a spray
 emit(e){if(!this.enabled())return;const guide=!e.projectile&&strengthColors()&&e.strength!=null,count=e.projectile?42:guide?6:26;
  const overflow=this.particles.length+count-640;
  if(overflow>0){for(let i=0;i<overflow;i++)this.free.push(this.particles[i]);this.particles.copyWithin(0,overflow);this.particles.length-=overflow;}
  const c=this.color(e);for(let i=0;i<count;i++){const p=this.free.pop()||{};p.rgb=c.rgb;p.alpha=c.alpha;p.x=e.x;p.y=e.y;p.z=e.z;p.floor=e.floor;p.vx=(this.random()-.5)*(guide?900:1400);p.vy=(guide?300:350)+this.random()*(guide?600:900);p.vz=(this.random()-.5)*220;p.age=0;p.life=(guide?44:36)+Math.floor(this.random()*30);p.size=guide?1.8+this.random()*.8:.35+this.random()*.65;p.ground=false;this.particles.push(p);}
 }
 step(clock,wind=0){if(this.clock!==null&&clock<this.clock)this.clear();const dt=this.clock===null?0:Math.max(0,Math.min(4,clock-this.clock));this.clock=clock;
  if(!this.enabled()){this.clear();return;}for(let n=0;n<dt;n++)for(const p of this.particles){p.age++;p.x+=p.vx+wind*8;p.z+=p.vz;if(!p.ground){p.y+=p.vy;p.vy-=55;if(p.y<=p.floor){p.y=p.floor;p.vy=-p.vy*.26;p.vx*=.55;if(p.vy<130){p.ground=true;p.vy=0;}}}else p.vx*=.82;}
  let live=0;for(const p of this.particles){if(p.age<p.life)this.particles[live++]=p;else this.free.push(p);}this.particles.length=live;
 }
 draw(gl,place,shake=0){if(!this.enabled()||!this.particles.length)return;const texture=gl.roundParticle();for(const p of this.particles){const a=place(p.x,p.y,p.z),fade=Math.min(1,(p.life-p.age)/18),r=Math.max(1,p.size*a.scale),x=a.x,y=a.y+shake;
  const k=p.rgb||FIRE,al=p.alpha??1;this.core.tint[0]=k[0];this.core.tint[1]=k[1];this.core.tint[2]=k[2];this.core.tint[3]=fade*.8*al;gl.draw(texture,x-r/2,y-r/2,r,p.ground?r*.45:r*1.5,this.core);
  if(!p.ground){const tk=k===FIRE?FIRE_TAIL:k;this.tail.tint[0]=tk[0];this.tail.tint[1]=tk[1];this.tail.tint[2]=tk[2];this.tail.tint[3]=fade*.22*al;gl.draw(texture,x-p.vx/256*a.scale*.3,y+p.vy/256*a.scale*.3,r*.5,r*2,this.tail);}}
 }
}
function preview(canvas){
 const ctx=canvas.getContext('2d'),width=canvas.width,height=canvas.height;
 const target=width*.69,y=height*.51,ground=height*.84,travel=20;
 const shot={projectile:true,game:1,type:1,x:0,y:0,z:0,floor:(y-ground)*160};
 const rgb=(color,alpha)=>'rgba('+color.map(n=>Math.round(n*255)).join(',')+','+alpha+')';
 let frame=0,request,particles,showOriginal=false,showSparks=false,reduceFlashing=false,originalTint=null;
 const glow=(x,y,r,color,opacity)=>{
  const gradient=ctx.createRadialGradient(x,y,0,x,y,r);
  gradient.addColorStop(0,rgb(color,opacity));
  gradient.addColorStop(1,rgb(color,0));
  ctx.fillStyle=gradient;ctx.fillRect(x-r,y-r,r*2,r*2);
 };
 function draw(){
  ctx.clearRect(0,0,width,height);
  ctx.fillStyle='#15141b';ctx.fillRect(target+7,y-34,3,68);
  ctx.fillStyle='#ffffff26';ctx.fillRect(0,ground,width,1);
  if(frame<travel){
   const x=width*.1+(target-width*.1)*frame/travel;
   ctx.save();ctx.translate(x,y);ctx.scale(2,1);
   glow(-8,0,24,PROJECTILE['1:1'],.8);glow(1,0,10,[.95,1,.78],.95);
   ctx.restore();
  }else{
   const age=frame-travel;
   if(showSparks&&age<6)glow(target,y,14,[1,1,1],(1-age/6)*(reduceFlashing?.45:.8));
   if(showOriginal&&age<15){
    const r=10+age*2.6,fade=1-age/15;
    ctx.globalAlpha=fade*(reduceFlashing?.55:1);
    ctx.fillStyle=originalTint?rgb(originalTint,1):'#fff1a8';ctx.beginPath();
    for(let i=0;i<16;i++){const a=i*Math.PI/8,d=i%2?r*.24:r;ctx.lineTo(target+Math.cos(a)*d,y+Math.sin(a)*d);}
    ctx.closePath();ctx.fill();ctx.globalAlpha=1;
   }
   ctx.globalCompositeOperation='lighter';
   for(const p of particles.particles){
    const x=target+p.x/160,py=y-p.y/160;
    glow(x,py,3+p.size*3,p.rgb,Math.min(.88,(p.life-p.age)/18));
   }
   ctx.globalCompositeOperation='source-over';
  }
 }
 return (selected,strength,originalColor,newColor,dim,sparks=hitSparksOn())=>{
  if(!ctx)return;
  cancelAnimationFrame(request);
  const extra=selected==='extra'||selected==='stacked';
  showOriginal=selected==='original'||selected==='stacked';showSparks=sparks;reduceFlashing=dim;
  originalTint=layerTint('original',strength,originalColor);
  const newTint=layerTint('new',strength,newColor);
  particles=new Scene({enabled:()=>extra,color:()=>({rgb:newTint||PROJECTILE['1:1'],alpha:1})});
  frame=0;draw();
  const start=performance.now();
  const tick=now=>{
   if(!canvas.isConnected)return;
   const next=Math.max(0,Math.min(88,Math.floor((now-start)*.06)));
   if(frame<travel&&next>=travel){particles.emit(shot);particles.step(travel);}
   for(let i=Math.max(frame+1,travel+1);i<=next;i++)particles.step(i);
   frame=next;draw();
   if(frame<88)request=requestAnimationFrame(tick);
  };
  request=requestAnimationFrame(tick);
 };
}
const api={Scene,preview,mode,savedMode:saved,setMode,modes,labels,extrasOn,extrasWanted,originalOn,hitSparksOn,setHitSparks,COLOR_CHOICES,colorMode,setColorMode,layerTint,strengthColors,setStrengthColors,strengthColor:n=>STRENGTH[n]||null,colorFor};globalThis.KIExtraImpactParticles=Object.freeze(api);if(typeof module!=='undefined'&&module.exports)module.exports=api;
})();
