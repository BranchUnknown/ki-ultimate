// KI1 OPP_8070 (op 50, 88008070) and StageFall (8800D064): the victim is sent at the screen and splats against
// it (TJ's screen No Mercy, Eyedol's golf swing). Camera-space fields as the original: +68 / +6C screen x / y
// (16.16, 320x240), +70 sprite scale (4.12), +58 the anim-180 draw scale (0x0A00 = 0.625), +98 height.
(function(){
'use strict';
const FLOOR=215;   // arcade screen y of the fighters' floor (a standing fighter's +6C)
// center: the camera's world x at the screen centre (native draws from world x; the arcade had +68/+6C ready)
function start(victim,victimIndex,state,center){
 const x=Math.round((160+(victim.read(4,4)|0)/256-center)*65536),y=Math.round((FLOOR-(victim.read(0x0C,4)|0)/256)*65536);
 state.stageFall={side:victimIndex,count:1,x,y,z:(victim.read(0x70,4)|0)||0x1000,vx:((0xA00000-x)/40|0)>>1,vy:(0x1300000-y)/40|0,vh:0xA0000,h:0,vz:0};
 victim.finisherBank=13;   // SetWinPose(1, .., 8800DE00) = stream effect 13: the victim's own anim-180 bank
}
// Once per frame after the fighters ran (the original runs it from the frame loop and overwrites their fields).
// Returns true on the splat frame (red flash 0x1F, shake table 4).
function tick(state,actors,frameCounter){
 const s=state.stageFall;if(!s)return false;
 if(s.count!==250)s.count++;
 const n=s.count-4;if(n<=0)return false;
 const v=actors[s.side];let splat=false;
 const ki2=v.definition.game===2;
 v.write(0x34,2,ki2?170:180);v.frame=ki2?(n>39?12:(n-1)%12+1):n>39?11:(frameCounter&4)?4:1;v.write(0x58,4,0x0A000A00);v.finisherBank=13;
 if(v.definition.game===1&&v.definition.type===7)v.write(0x94,1,180);   // Cinder’s streamed flame layer
 if(n>39){
  if(n===40){splat=true;v.write(0x95,1,v.read(0x95)|2);}
  s.vz=-8;if(n<0x47){s.vx=0;s.vy=0;s.vh=0;}
 }
 s.x+=s.vx;v.write(0x68,4,s.x);
 s.y+=s.vy;s.vh-=0x8000;s.h+=s.vh;v.write(0x98,4,s.h>>8);v.write(0x6C,4,s.y-s.h);
 s.vz+=8;s.z+=s.vz;v.write(0x70,4,s.z);
 return splat;
}
// StageFall writes 320×240 screen coordinates after the launch delay. Map those through the viewport,
// bypassing world-camera zoom, floor offset, and perspective.
function placement(state,index,actor,viewport){
 const fall=state.stageFall;
 if(fall?.side!==index||fall.count<=4)return null;
 const [x,y,width,height]=viewport;
 return {
  x:x+(actor.read(0x68,4)|0)/65536*width/320,
  y:y+(actor.read(0x6C,4)|0)/65536*height/240,
  scale:(actor.read(0x70,4)|0)/4096*(actor.read(0x58,2)/4096)*height/240
 };
}
globalThis.KINativeStageFall=Object.freeze({start,tick,placement,FLOOR});
})();
