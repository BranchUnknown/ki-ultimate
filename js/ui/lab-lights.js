(function(){
'use strict';

// Centers and sizes of the emissive pixels on the racks, in the 1280×720 reference render.
const LEDS=[
 [171,427,4,3],[164,428,4,3],[164,473,5,3],[164,488,5,3],[169,502,7,4],[164,519,5,4],[164,534,5,4],
 [164,549,5,4],[164,564,5,3],[295,412,3,2],[291,413,3,3],[239,419,3,3],[291,424,3,2],[235,433,7,3],
 [294,436,5,3],[234,446,4,3],[293,448,3,3],[239,458,3,2],[293,460,3,2],[293,472,3,2],[234,473,4,3],
 [292,483,5,3],[238,485,6,3],[291,496,3,2],[236,499,4,3],[235,512,7,4],[236,525,4,3],[295,529,3,3],
 [291,531,3,3],[239,537,4,3],[293,542,7,4],[235,552,7,3],[238,564,6,4],[392,392,5,3],[386,411,4,3],
 [346,417,4,2],[397,419,4,3],[387,420,2,2],[346,427,3,3],[386,430,2,2],[386,439,2,2],[346,448,2,2],
 [385,448,5,3],[343,458,3,2],[384,458,3,2],[398,464,4,2],[385,467,5,3],[398,474,4,2],[386,476,3,3],
 [345,479,4,3],[385,486,5,4],[344,490,2,2],[398,492,4,2],[387,494,2,2],[345,500,6,3],[398,500,4,2],
 [394,501,2,2],[384,505,3,2],[344,511,4,3],[344,520,2,2],[434,392,5,3],[429,410,4,3],[431,419,10,3],
 [444,420,4,2],[428,428,4,2],[436,428,10,2],[444,428,4,2],[439,438,5,2],[444,438,4,2],[428,446,4,2],
 [439,447,5,3],[444,447,4,3],[424,456,4,2],[434,456,5,2],[429,465,4,3],[439,483,5,3],[434,492,5,3],
 [439,492,4,3],[444,492,4,2],[719,393,4,3],[717,400,3,2],[718,402,2,2],[725,431,5,3],[736,431,4,3],
 [794,432,4,3],[736,450,5,3],[730,460,4,2],[736,460,5,2],[720,469,4,3],[736,469,5,3],[742,469,4,3],
 [730,488,4,3],[736,498,5,2],[794,498,4,2],[730,507,4,3],[800,394,5,2],[812,394,4,2],[800,403,5,3],
 [806,413,4,3],[817,442,5,2],[800,451,5,3],[800,460,5,2],[812,461,4,3],[817,461,5,3],[800,470,5,3],
 [806,470,4,3],[800,480,5,2],[806,480,4,3],[812,480,4,3],[800,499,5,3],[954,394,4,3],[971,395,4,2],
 [948,404,4,3],[960,404,5,3],[976,405,2,3],[948,414,4,2],[960,414,5,3],[976,414,2,2],[954,424,4,2],
 [975,425,2,2],[954,433,4,3],[976,435,4,3],[954,443,4,3],[966,443,5,3],[977,446,3,2],[954,453,4,3],
 [966,453,5,3],[978,456,2,2],[966,462,5,2],[976,465,3,3],[948,472,4,3],[976,475,3,3],[966,482,5,3],
 [976,485,2,2],[948,492,4,2],[966,492,5,3],[978,496,3,3],[960,501,5,2],[954,502,4,2],[976,505,2,2],
 [976,514,2,2],[1004,410,2,2],[1044,418,2,3],[1006,422,5,3],[1086,426,4,3],[1045,432,3,2],[1006,433,5,3],
 [1087,441,8,4],[1042,443,4,2],[1007,445,4,3],[1042,456,3,3],[1085,456,5,4],[1006,467,6,3],[1042,469,3,3],
 [1084,470,3,3],[1043,482,5,3],[1088,486,4,3],[1006,490,3,3],[1087,500,8,5],[1045,509,5,3],[1007,513,4,3],
 [1085,514,5,4],[1044,521,3,3],[1006,524,3,3],[1084,529,4,3],[1086,544,8,5],[1084,558,4,3],[1139,437,3,4],
 [1140,471,5,3],[1141,488,7,5],[1141,522,7,5],[1139,539,4,4],[1138,555,7,5],[1136,571,4,4],
];
const COLORS=[[92,255,207],[75,169,255],[255,201,74],[255,100,86],[180,136,255],[143,255,108]];
// Hanging strip lights under the left and right catwalks. The reactor ring stays steady.
const FIXTURES=[
 {points:[[36,340],[43,337],[89,338],[89,342]],center:[64,339],period:13900,phase:0.90},
 {points:[[280,345],[314,344],[315,348],[280,348]],center:[298,346],period:18100,phase:0.24},
 {points:[[1038,344],[1078,343],[1079,347],[1038,348]],center:[1059,346],period:21900,phase:0.91},
 {points:[[1129,340],[1186,338],[1187,342],[1129,344]],center:[1158,341],period:16700,phase:0.53}
];

// Each indicator has its own seeded activity stream. The gaps are longer than the
// pulses, like link/activity LEDs blinking as packets arrive in short batches.
function activitySeed(index){
 let seed=(index+1)*2654435761|0;
 return ()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296;};
}
function nextPulse(lamp,soft){
 const random=lamp.random,start=lamp.until;
 lamp.on=!lamp.on;
 if(lamp.on){
  if(!lamp.burst){
   lamp.burst=soft?1:1+Math.floor(random()*4);
   lamp.color=COLORS[Math.floor(random()*COLORS.length)];
  }
  lamp.until+=soft?580+random()*1030:105+random()*245;
 }else{
  lamp.burst--;
  lamp.until+=lamp.burst>0?85+random()*200:(soft?900:500)+random()*2600;
 }
 lamp.start=start;
}

class LabLights {
 constructor(parent){
  this.canvas=document.createElement('canvas');
  this.canvas.className='metric-lab-lights';
  const scene=document.createElement('div');scene.className='metric-lab-scene';
  this.canvas.width=1280;this.canvas.height=720;
  scene.setAttribute('aria-hidden','true');scene.append(this.canvas);parent.prepend(scene);
  this.ctx=this.canvas.getContext('2d');
  this.lamps=LEDS.map((_,index)=>{
   const random=activitySeed(index);
   return {random,until:random()*1700,on:false,burst:0,start:0,color:COLORS[0]};
  });
  this.lastFrame=-Infinity;
  this.reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
 }
 draw(now,reduceFlashing){
  if(now-this.lastFrame<66)return;
  this.lastFrame=now;this.startedAt??=now;
  const elapsed=now-this.startedAt,soft=reduceFlashing||this.reducedMotion.matches;
  const ctx=this.ctx;
  ctx.clearRect(0,0,this.canvas.width,this.canvas.height);
  this.drawChamber(ctx,elapsed,soft);
  LEDS.forEach(([x,y,width,height],i)=>{
   const lamp=this.lamps[i];
   // On returning to an inactive tab, skip missed activity instead of replaying it.
   if(elapsed-lamp.until>4000){lamp.on=false;lamp.burst=0;lamp.until=elapsed+lamp.random()*1100;}
   while(elapsed>=lamp.until)nextPulse(lamp,soft);
   if(!lamp.on)return;
   const level=soft?Math.min(1,(elapsed-lamp.start)/180,(lamp.until-elapsed)/230):1;
   const glow='rgb('+lamp.color.join(',')+')';
   ctx.fillStyle=glow;ctx.shadowColor=glow;ctx.shadowBlur=soft?3:5;ctx.globalAlpha=level;
   ctx.beginPath();ctx.roundRect(x-width/2,y-height/2,width,height,1);ctx.fill();
   ctx.shadowBlur=0;ctx.globalAlpha=1;
  });
  for(const {points,center:[x,y],period,phase} of FIXTURES){
   // Short, eased dips every 14–22 seconds, with no frame-to-frame strobe.
   const turn=(elapsed/period+phase)%1;
   const dim=(soft?.48:.86)*Math.pow(Math.max(0,Math.cos(turn*Math.PI*2)),8);
   const ambient=ctx.createRadialGradient(x,y,1,x,y,42);
   ambient.addColorStop(0,'rgba(0,6,10,'+dim*.53+')');
   ambient.addColorStop(1,'rgba(0,6,10,0)');
   ctx.fillStyle=ambient;ctx.fillRect(x-42,y-42,84,84);
   ctx.fillStyle='rgba(0,5,8,'+dim+')';
   ctx.beginPath();ctx.moveTo(...points[0]);
   for(const point of points.slice(1))ctx.lineTo(...point);
   ctx.closePath();ctx.fill();
  }
 }
 drawChamber(ctx,elapsed,soft){
  const cycle=elapsed/6800%1,charge=(1-Math.cos(cycle*Math.PI*2))*.5;
  const strength=(soft?.12:.22)*charge+.035;
  ctx.save();
  // The ellipse follows the glass surface in the same reference render as the rack LEDs.
  ctx.translate(631,337);ctx.scale(118,119);
  ctx.beginPath();ctx.arc(0,0,1,0,Math.PI*2);ctx.clip();
  const rim=ctx.createRadialGradient(0,0,0,0,0,1);
  rim.addColorStop(0,'rgba(28,204,194,0)');
  rim.addColorStop(.7,'rgba(28,204,194,'+strength*.12+')');
  rim.addColorStop(.92,'rgba(100,255,226,'+strength+')');
  rim.addColorStop(1,'rgba(42,224,206,'+strength*.3+')');
  ctx.fillStyle=rim;ctx.fillRect(-1,-1,2,2);
  if(!soft){
   const scan=1.12-2.24*cycle;
   const light=ctx.createLinearGradient(0,scan-.15,0,scan+.15);
   light.addColorStop(0,'rgba(38,235,207,0)');light.addColorStop(.5,'rgba(114,254,226,.13)');light.addColorStop(1,'rgba(38,235,207,0)');
   ctx.fillStyle=light;ctx.fillRect(-1,scan-.15,2,.3);
  }
  ctx.restore();
 }
}
globalThis.KILabLights=LabLights;
})();
