// KI2 particle pool (887FA898, 200 x 1C bytes): projectile trails, impact puffs and clash bursts. Spawner 88013108 via
// 880130A4 (speed row from 88012A82: spread, vy scale, vy bias, count, gravity, life), update 880036EC (types 1/2/7/8/9:
// gravity, flat-floor bounce, depth clamp), drawn by 88003928 from boot chunk 6 (chunk 10 for type 2) in ramp +3 with a
// fade over the last 16 frames. Visual only: its own random numbers, so gameplay randomness is untouched.
// Types 3-6: Spinal's skulls (spawner 8800BEE8, from absorption 88011364 and op 34), orbiting their owner (88008F00):
// radius +15 shrinks 252 -> 32, the slot angle +14 eases to its place in 880090A7[count][slot], released skulls (count
// below their slot) spin fast and spiral in; drawn from the owner's anim 150 (boot chunk 96) in its costume palette.
(function(){
'use strict';
const s16=n=>n<<16>>16,ROWS=0x88012A82,CAP=200,SLOTS=0x880090A7,QUARTER=0x88014FA8;
// 88014EF0: the quarter-wave byte table, (sin, cos) of an 8-bit angle as 0..255
function sinCos(image,a,quarter=QUARTER){
 const t=a&63,s=image.u8(quarter+t),c=image.u8(quarter+(t^63));
 return a<0x40?[s,c]:a<0x80?[-c,s]:a<0xC0?[-s,-c]:[c,-s];
}
class Scene {
 constructor(){this.list=[];this.seed=0x2A82;}
 random(){this.seed=(Math.imul(this.seed,1103515245)+12345)>>>0;return(this.seed>>>16)&255;}
 clear(){this.list.length=0;}
 // KI2 880046A8..46F0: Fulgore +F3 marks the opponent. The marker is a
 // body-centred particle orbit (880076BC), rather than an independent reticle actor.
 trackers(actors){for(let i=0;i<2;i++){const owner=actors[i],target=actors[i^1];if(owner?.definition.game!==2||owner.read(0)!==6||!owner.read(0xF3)||!target)continue;const angle=(target.read(-0x18D)+1)&255;target.write(-0x18D,1,angle);this.tracker(owner.definition.image,target,angle,i^1);}}
 // track: the marked fighter's index (presentation only: Ultimate draws the ring's far side behind that fighter)
 tracker(image,target,angle,track){
  if(this.list.length>=CAP)return;
  const [s1,c1]=sinCos(image,(angle<<3)&255),x1=(0x1400*s1)>>8,z1=(-0x1400*c1)>>8,[s2,c2]=sinCos(image,angle),x2=(z1*s2)>>8,z2=(-z1*c2)>>8;
  this.list.push({type:1,life:10,ramp:7,frame:0,gravity:0,vx:0,vy:0,vz:0,x:((target.read(4,4)|0)+((x1>>3)<<4))|0,z:((target.read(8,4)|0)+((z2>>3)<<4))|0,y:((target.read(12,4)|0)+((x2>>3)<<4)+0x2800)|0,...(track===undefined?{}:{track})});
 }
 // 8800BEE8: a skull for fighter `owner` in slot n (its new skull count)
 orbit(owner,n,actor){if(this.list.length<CAP)this.list.push({type:3,owner,slot:n,angle:0x60,radius:0xFC,anim:0,h:0,x:0,z:0,y:(actor.read(0x0C,4)|0)+0x7F00,ramp:0});}
 // 880130A4: x/z/y position, ramps [own, other] (+3, either at random), speed (row = min(speed, 380) >> 7), base vx / vz
 burst(image,{x,z,y,ramps,speed,vx=0,vz=0,impact=false,hitStrength}){
  // 880130A4: speed is raised TO 0x380 at least (if speed < 0x380), then row = speed >> 7. Rows 7.. give the counts:
  // 7 = the 1-particle trail, 8.. = impact bursts of 25..150. (A min() here pinned every burst to the trail row.)
  // KI1 8800AD0C is the same spawner on KI1's pool 8808A620 with its own rows at 8800A726 (same 6-byte layout).
  const row=(image.game===1?0x8800A726:ROWS)+(Math.max(speed>>>0,0x380)>>>7)*6,spread=image.u8(row),scale=image.u8(row+1),bias=image.u8(row+2)<<24>>24,count=image.u8(row+3),gravity=image.u8(row+4),life=image.u8(row+5);
  for(let n=0;n<count&&this.list.length<CAP;n++){
   const p={type:1,game:image.game,life:life===0x14?life+(this.random()&15):life,ramp:ramps[0],x,z,y,frame:0,gravity};
   if(impact){p.impact=true;p.hitStrength=hitStrength;}
   const r=this.random();if(r&1)p.ramp=ramps[1];   // the same draw picks the ramp and sets vy
   p.vy=s16((r+bias)*scale);p.vx=s16((this.random()-128)*spread+vx);p.vz=s16((this.random()-128)*spread+vz);
   this.list.push(p);
  }
 }
 tick(actors,frame=0,image=null){
  for(let i=this.list.length-1;i>=0;i--){
   const p=this.list[i];
   if(p.type>=3&&p.type<=6){if(!this.orbiter(p,actors,frame,image))this.list.splice(i,1);continue;}
   p.frame=(p.frame+1)%0xFF;
   if(--p.life<0){this.list.splice(i,1);continue;}
   const vy=s16(p.vy-p.gravity);p.vy=vy;p.y=(p.y+vy)|0;
   if(p.type<8&&p.y<0){   // 8800F828 on a flat stage: floor 0
    if(p.y+0x40000<0){this.list.splice(i,1);continue;}
    p.y=0;p.vx>>=1;p.vz>>=1;if((-vy>>1)<0x181&&p.life>11)p.life=12;p.vy=s16(-vy>>1);
   }
   p.x=(p.x+p.vx)|0;p.z=(p.z+p.vz)|0;if(p.type<7&&p.z>=0x18000)p.z=0x18000;
  }
 }
 // op 8C (8800D32C): 64 type-8 sparkles (ramp 8, no gravity) on a sphere: direction = the ring angle n * 4 (radius 800)
 // turned by a random angle, life 14..29, starting life * speed out from the point and flying back into it
 implode(image,actor,dx,dy){
  const flip=(actor.read(0x24)<<24>>24)<0,cx=((actor.read(4,4)|0)+(flip?-dx:dx)*256)|0,cy=((actor.read(0x0C,4)|0)+dy*256)|0,cz=actor.read(8,4)|0;
  for(let n=0xFC;n>=0&&this.list.length<CAP;n-=4){
   const [s1,c1]=sinCos(image,n),ax=(0x800*s1)>>8,az=(-0x800*c1)>>8,[s2,c2]=sinCos(image,this.random());
   const kx=(ax*s2+az*c2)>>8,ky=(az*s2-ax*c2)>>8,life=(this.random()&15)+14;
   this.list.push({type:8,life,ramp:8,frame:0,gravity:0,x:(cx+life*ax)|0,z:(cz+life*kx)|0,y:(cy+life*ky)|0,vx:s16(-ax),vz:s16(-kx),vy:s16(-ky)});
  }
 }
 // 88008F00..880090A4: one orbiting skull; false when it is gone
 orbiter(p,actors,frame,image){
  const o=actors?.[p.owner];image=o?.definition.image||image;if(!o||!image)return false;
  // KI1 88005628..88005820 shares this pool format, with its own tables and clock.
  const ki1=o.definition.game===1;
  p.anim=(p.anim-1)&0x3F;p.ramp=o.read(0x8C)|0x80;
  const count=o.read(ki1?0xBB:0xF3);if(ki1&&count>=5)p.ramp=0xA5;let speed=0x14,r=p.radius;
  if(p.slot&0x80){if(--r<0)return false;}
  else if(o.read(0x96)){speed=3;if(r<0xC1)r+=6;if(--r<0)return false;}
  else{speed=3;if(count<p.slot)p.slot|=0x80;if(r>0x20){r-=4;if(r<0)return false;}}
  p.radius=r;
  if(r<0x41&&!(p.slot&0x80)){const target=image.u8((ki1?0x880057D7:SLOTS)+count*8+p.slot);if(target!==p.angle)p.angle=(p.angle+(target>p.angle?2:-2))&0xFF;}
  let tick=frame&0xFF;if(!ki1&&count>=6)tick=(tick<<1)&0xFF;
  const [s,c]=sinCos(image,(p.angle+speed*(ki1?tick:tick^0xFF))&0xFF,ki1?0x8800C528:QUARTER);
  p.x=((o.read(4,4)|0)+r*s)|0;p.z=((o.read(8,4)|0)-r*c)|0;
  const lift=p.slot&0x80?0x7F00:o.read(0x2C)&1?0:0x1000,target=(o.read(0x0C,4)|0)+lift+0x1800;
  p.h=(p.h+((target-p.h)>>3))|0;let bob=(p.angle+(ki1?(frame&0xFFFF)>>1:(frame>>>16)>>1))&0xFF;if(bob>0x7F)bob^=0xFF;p.y=(p.h+(bob<<5))|0;
  return true;
 }
 // 88003928: art chunk / frame and the fade (887F56BD) for a particle
 static look(p){
  // KI1 88002424: type 1 = boot chain chunk 2 (anim 6) frame 0, faded over its last 16 frames; type 2 = chunk 3 (anim 200)
  if(p.game===1)return p.type===2?{chunk:200,frame:(p.frame&0xFC)>>2,fade:0}:{chunk:6,frame:0,fade:p.life<16?(p.life^15)<<1:0};
  const fade=p.type===8&&p.life>7?0:p.life<16?(p.life^15)<<1:0;
  return p.type===2?{chunk:10,frame:(p.frame&0xFC)>>2,fade:0}:{chunk:6,frame:0,fade};
 }
}
globalThis.KINativeParticlesKI2=Object.freeze({Scene});
})();
