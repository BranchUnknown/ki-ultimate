// VS loading screen backdrop: the main menu's background (mainmenu.js draw) without its tape effects. KI2's flame wall
// (boot animation 00, 50 frames of 160 x 120) looping at 20 fps in grey tinted violet, with soft grey smoke puffs rising
// off it. No VHS tracking bar, no scanlines, no music reaction (the menu music has stopped by now). A 2D canvas, so it
// runs while the fight's WebGL is busy loading; it stops itself once the canvas leaves the page.
(function(){
'use strict';
const DIR='arcade/art/kinst2/assets/boot/',W=720,H=540;   // drawn at half the 1440 x 1080 picture, scaled up by CSS
function start(host){
 if(!host||host.querySelector('.vs-backdrop'))return;
 const canvas=document.createElement('canvas');canvas.className='vs-backdrop';canvas.width=W;canvas.height=H;host.prepend(canvas);
 const ctx=canvas.getContext('2d');if(!ctx)return;
 const frames=Array.from({length:50},(_,i)=>{const im=new Image();im.decoding='async';im.src=DIR+'00_anim_'+String(i).padStart(3,'0')+'_160x120.png';return im;});
 // one soft round puff, drawn scaled and faded for every particle
 const puff=document.createElement('canvas');puff.width=puff.height=64;{const p=puff.getContext('2d'),g=p.createRadialGradient(32,32,0,32,32,32);
  g.addColorStop(0,'rgba(140,134,130,1)');g.addColorStop(.5,'rgba(120,114,110,.45)');g.addColorStop(1,'rgba(110,104,100,0)');p.fillStyle=g;p.fillRect(0,0,64,64);}
 const smoke=[],R=Math.random,t0=performance.now(),clock={};let spawn=0;
 const tick=now=>{
  if(!canvas.isConnected)return;
  // the smoke moves in 60 Hz steps of real time (KIGL.steps): rounding the gap between pictures made a 144 Hz display
  // run it 2.4x fast
  const steps=KIGL.steps(clock,now);
  // the frame timestamp can sit just before t0 (taken after the frame began): keep the index inside the list
  const n=frames.length,im=frames[((Math.floor((now-t0)/50)%n)+n)%n];
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;ctx.fillStyle='#06030a';ctx.fillRect(0,0,W,H);
  if(im.complete&&im.naturalWidth){
   // purple flames: the fire in grey, multiplied by the menu's violet tint (.78, .42, 1)
   ctx.filter='grayscale(1)';ctx.imageSmoothingEnabled=true;ctx.drawImage(im,0,0,W,H);ctx.filter='none';
   ctx.globalCompositeOperation='multiply';ctx.fillStyle='rgb(199,107,255)';ctx.fillRect(0,0,W,H);ctx.globalCompositeOperation='source-over';}
  for(let s=0;s<steps;s++){
   spawn+=.35;while(spawn>=1){spawn--;smoke.push({x:R()*W,y:H*.76+R()*H*.2,vx:(R()-.5)*.3,vy:-(.6+R()*.8),size:45+R()*45,grow:.25+R()*.4,life:0,max:200+R()*160,peak:.22+R()*.12,phase:R()*6.28});}
   for(const p of smoke){p.life++;p.x+=p.vx+Math.sin(p.phase+p.life*.03)*.25;p.y+=p.vy;p.vy*=.995;p.size+=p.grow;}
   for(let i=smoke.length-1;i>=0;i--)if(smoke[i].life>=smoke[i].max)smoke.splice(i,1);
   if(smoke.length>160)smoke.splice(0,smoke.length-160);}
  for(const p of smoke){const u=p.life/p.max;ctx.globalAlpha=p.peak*Math.min(1,u*5)*Math.max(0,1-u);ctx.drawImage(puff,p.x-p.size/2,p.y-p.size/2,p.size,p.size);}
  ctx.globalAlpha=1;requestAnimationFrame(tick);};
 requestAnimationFrame(tick);
}
globalThis.KIVsBackdrop={start};
})();
