// Optional Ultimate presentation only: no actor fields, hitboxes or arcade random state are changed.
(function(){'use strict';
// off: no impact effects at all, the arcade's own hit sparks included (hidden when drawn, like Extra hides them: the
// fight itself is unchanged, so netplay is unaffected)
const modes=['original','extra','stacked','off'],labels=['Original','Extra','Original + Extra','Off'];
// the new particles play in Extra and Original + Extra; the arcade's own hit effects show in Original and Original + Extra
const extrasOn=()=>{const m=mode();return m==='extra'||m==='stacked';},originalOn=()=>{const m=mode();return m==='original'||m==='stacked';};
// the player's choice, before the Slowdown Guard (perf-guard.js): with the extras dropped for the session, Extra and
// Original + Extra play as Original, so hits keep the arcade's sparks
const extrasWanted=()=>{const m=saved();return m==='extra'||m==='stacked';};
function saved(){try{const m=localStorage.getItem('kiu.impactParticles');return modes.includes(m)?m:'original';}catch{return 'original';}}
function mode(){const m=saved();return (m==='extra'||m==='stacked')&&globalThis.KIPerfGuard?.off('particles')?'original':m;}
function setMode(value){if(!modes.includes(value))return;try{localStorage.setItem('kiu.impactParticles',value);}catch{}}
// Hit Colors by Strength (Settings > Gameplay): punch / kick hit effects and sparks blue / yellow / red for Quick / Medium / Fierce
function strengthColors(){try{return localStorage.getItem('kiu.strengthColors')==='on';}catch{return false;}}
function setStrengthColors(on){try{localStorage.setItem('kiu.strengthColors',on?'on':'off');}catch{}}
const STRENGTH=[[.3,.6,1],[1,.88,.18],[1,.16,.1]];
// projectile sparks take the projectile's colour, keyed thrower game:type (each thrower's shots share one colour). Measured from the rendered
// projectile art (average of its saturated pixels), then brightened so the largest channel is 1.
const PROJECTILE={'1:1':[0.83,1,0.33],'1:5':[0.52,0.5,1],'1:6':[0.72,0.49,1],'1:7':[1,0.52,0.06],'1:8':[1,0.3,0],'1:9':[1,0.78,0.06],'1:10':[1,0.5,0],'1:11':[1,0.4,0],'2:1':[0.75,1,0.45],'2:3':[1,0.62,0.18],'2:5':[0.52,0.6,1],'2:6':[0.54,0.48,1],'2:7':[0.59,0.49,1],'2:9':[1,0.55,0.13],'2:11':[1,0.58,0.06]};   // KI2 Fulgore: Laser Storm and Eye Laser alike; Kim Wu: the white-violet Fire Flower burst
const FIRE=[1,.38,.055],FIRE_TAIL=[1,.16,.015];   // the original orange (unknown projectiles)
function colorFor(e){if(e.projectile)return {rgb:PROJECTILE[e.game+':'+e.type]||FIRE,alpha:1};
 if(strengthColors()&&e.strength!=null)return {rgb:STRENGTH[e.strength],alpha:1};
 return {rgb:[1,1,1],alpha:.2};}   // regular punches and kicks: faint white
class Scene{
 constructor(){this.particles=[];this.free=Array.from({length:640},()=>({x:.1,y:.1,z:.1,floor:0,vx:.1,vy:.1,vz:.1,age:0,life:0,size:.1,ground:false}));this.clock=null;this.seed=0x51a7;this.core={add:true,tint:[1,1,1,1]};this.tail={add:true,tint:[1,1,1,1]};}
 clear(){for(const p of this.particles)this.free.push(p);this.particles.length=0;}
 random(){this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;return this.seed/4294967296;}
 // Hit Colors by Strength on: punch / kick hits throw a few large sparks, a readable strength guide rather than a spray
 emit(e){if(!extrasOn())return;const guide=!e.projectile&&strengthColors()&&e.strength!=null,count=e.projectile?42:guide?6:26;
  const overflow=this.particles.length+count-640;
  if(overflow>0){for(let i=0;i<overflow;i++)this.free.push(this.particles[i]);this.particles.copyWithin(0,overflow);this.particles.length-=overflow;}
  const c=colorFor(e);for(let i=0;i<count;i++){const p=this.free.pop()||{};p.rgb=c.rgb;p.alpha=c.alpha;p.x=e.x;p.y=e.y;p.z=e.z;p.floor=e.floor;p.vx=(this.random()-.5)*(guide?900:1400);p.vy=(guide?300:350)+this.random()*(guide?600:900);p.vz=(this.random()-.5)*220;p.age=0;p.life=(guide?44:36)+Math.floor(this.random()*30);p.size=guide?1.8+this.random()*.8:.35+this.random()*.65;p.ground=false;this.particles.push(p);}
 }
 step(clock,wind=0){if(this.clock!==null&&clock<this.clock)this.clear();const dt=this.clock===null?0:Math.max(0,Math.min(4,clock-this.clock));this.clock=clock;
  if(!extrasOn()){this.clear();return;}for(let n=0;n<dt;n++)for(const p of this.particles){p.age++;p.x+=p.vx+wind*8;p.z+=p.vz;if(!p.ground){p.y+=p.vy;p.vy-=55;if(p.y<=p.floor){p.y=p.floor;p.vy=-p.vy*.26;p.vx*=.55;if(p.vy<130){p.ground=true;p.vy=0;}}}else p.vx*=.82;}
  let live=0;for(const p of this.particles){if(p.age<p.life)this.particles[live++]=p;else this.free.push(p);}this.particles.length=live;
 }
 draw(gl,place,shake=0){if(!extrasOn()||!this.particles.length)return;const texture=gl.roundParticle();for(const p of this.particles){const a=place(p.x,p.y,p.z),fade=Math.min(1,(p.life-p.age)/18),r=Math.max(1,p.size*a.scale),x=a.x,y=a.y+shake;
  const k=p.rgb||FIRE,al=p.alpha??1;this.core.tint[0]=k[0];this.core.tint[1]=k[1];this.core.tint[2]=k[2];this.core.tint[3]=fade*.8*al;gl.draw(texture,x-r/2,y-r/2,r,p.ground?r*.45:r*1.5,this.core);
  if(!p.ground){const tk=k===FIRE?FIRE_TAIL:k;this.tail.tint[0]=tk[0];this.tail.tint[1]=tk[1];this.tail.tint[2]=tk[2];this.tail.tint[3]=fade*.22*al;gl.draw(texture,x-p.vx/256*a.scale*.3,y+p.vy/256*a.scale*.3,r*.5,r*2,this.tail);}}
 }
}
const api={Scene,mode,setMode,modes,labels,extrasOn,extrasWanted,originalOn,strengthColors,setStrengthColors,strengthColor:n=>STRENGTH[n]||null,colorFor};globalThis.KIExtraImpactParticles=Object.freeze(api);if(typeof module!=='undefined'&&module.exports)module.exports=api;
})();
