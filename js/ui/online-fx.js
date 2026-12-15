// Online Matches look (main menu): falling light blue binary in place of the menu's purple fire, and a teleport-in transition
// where the menu snaps together from jagged pieces that fly in from all sides, with a red / cyan signal split.
// mainmenu.js decorate() calls KIOnlineFX.enter(mm, el) for each Online Matches page; the rain and the fire swap in
// MainMenu.draw (this.matrix). Reduce Flashing: the pieces still assemble, without the colour split or the bright heads.
(function(){
'use strict';
// The rain is binary: "Killer Instinct Ultimate Fan Project" in 8-bit ASCII, over and over. Each column streams the bits
// in order from its own starting point, so reading down a column (eight digits a letter) spells out the message.
const MESSAGE='Killer Instinct Ultimate Fan Project ';
const BITS=[...MESSAGE].map(ch=>ch.charCodeAt(0).toString(2).padStart(8,'0')).join('');
const SOUND='SFX_Online';   // audio/SFX_Online.ogg
const CELL=14;   // glyph cell in canvas pixels (the canvas is half the play area's size, scaled up: chunky, like 1999)

class Rain{
 constructor(root,calm){
  this.calm=calm;
  this.cv=document.createElement('canvas');this.cv.className='mm-matrix';this.cv.width=720;this.cv.height=540;
  root.prepend(this.cv);
  // see-through: the menu's tape look (VHS bar, scanlines) shows under the code
  this.c=this.cv.getContext('2d');
  const cols=Math.ceil(720/CELL);
  // each column: head row (in cells, starts above the top so they don't all begin at once), speed in rows a tick.
  // Kept quiet: about half the columns rest at any time, and the streams fall at a calm pace
  this.drops=Array.from({length:cols},()=>({y:-Math.random()*90,speed:Rain.speed(),bit:Rain.start(),prev:null}));
  this.alive=true;this.clock={};
  // 30 steps a second of real time on any display (KIGL.steps), not one every other picture
  const loop=now=>{if(!this.alive)return;for(let n=KIGL.steps(this.clock,now,30);n>0;n--)this.step();requestAnimationFrame(loop);};
  requestAnimationFrame(loop);
 }
 step(){
  const c=this.c;
  // older glyphs fade out (to see-through): the trails
  c.globalCompositeOperation='destination-out';c.fillStyle='rgba(0,0,0,.11)';c.fillRect(0,0,720,540);c.globalCompositeOperation='source-over';
  c.font='bold '+CELL+'px "Courier New",Consolas,monospace';c.textBaseline='top';c.textAlign='center';
  this.drops.forEach((d,i)=>{
   const before=Math.floor(d.y);d.y+=d.speed;const row=Math.floor(d.y);if(row===before||row<0)return;
   const x=i*CELL+CELL/2,y=row*CELL,digit=BITS[d.bit];d.bit=(d.bit+1)%BITS.length;
   // the last head settles to the trail colour (same digit: the message stays readable); the new head is bright.
   // Light blue, like the page's blueprint theme
   if(d.prev!==null){c.clearRect(x-CELL/2,y-CELL,CELL,CELL);c.fillStyle='#3f8fd8';c.fillText(d.prev,x,y-CELL);}
   c.fillStyle=this.calm?'#6fb6f0':'#cdeaff';c.fillText(digit,x,y);d.prev=digit;
   if(y>540&&Math.random()<.04){d.y=-Math.random()*70;d.speed=Rain.speed();d.bit=Rain.start();d.prev=null;}
  });
 }
 static speed(){return .25+Math.random()*.5;}
 static start(){return Math.floor(Math.random()*MESSAGE.length)*8;}   // at a letter boundary
 remove(){this.alive=false;this.cv.remove();}
}

// The pieces: copies of the new menu, each clipped to one cell of a jittered grid (neighbours share their corners, so
// the pieces fit exactly), flying in from scattered, spun positions. The real menu shows once they land.
// landed(): called as the pieces snap together (the arrival sound)
function assemble(el,calm,landed){
 const parent=el.parentElement;if(!parent)return;
 const cols=6,rows=5,W=1920,H=1080,P=[];
 for(let r=0;r<=rows;r++){P.push([]);for(let k=0;k<=cols;k++){
  const edge=r===0||r===rows||k===0||k===cols,j=edge?0:1;
  P[r].push([(k/cols)*100+(Math.random()-.5)*9*j,(r/rows)*100+(Math.random()-.5)*12*j]);}}
 const pct=([x,y])=>x.toFixed(2)+'% '+y.toFixed(2)+'%';
 const holder=document.createElement('div');holder.className='mm-shards'+(calm?' calm':'');holder.setAttribute('aria-hidden','true');
 el.classList.add('mm-teleporting');
 for(let r=0;r<rows;r++)for(let k=0;k<cols;k++){
  const piece=el.cloneNode(true);piece.classList.remove('mm-teleporting');piece.classList.add('mm-shard');
  piece.removeAttribute('id');piece.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));
  piece.style.clipPath='polygon('+[P[r][k],P[r][k+1],P[r+1][k+1],P[r+1][k]].map(pct).join(',')+')';
  const angle=Math.random()*Math.PI*2,dist=260+Math.random()*520;
  piece.style.setProperty('--dx',Math.round(Math.cos(angle)*dist)+'px');piece.style.setProperty('--dy',Math.round(Math.sin(angle)*dist*.6)+'px');
  piece.style.setProperty('--rot',Math.round((Math.random()-.5)*70)+'deg');
  piece.style.animationDelay=Math.round(Math.random()*180)+'ms';
  holder.appendChild(piece);
 }
 parent.appendChild(holder);
 const done=()=>{holder.remove();el.classList.remove('mm-teleporting');};
 setTimeout(done,calm?700:820);
 setTimeout(()=>landed?.(),calm?520:600);   // the bulk of the pieces are home by then
 return {W,H};
}

const live=new WeakMap();   // MainMenu -> Rain
globalThis.KIOnlineFX={
 // a new Online Matches page: start the rain (and teleport the menu in) when arriving from another screen
 enter(mm,el){
  const calm=!!mm?.app?.reduceFlashing;let rain=live.get(mm);
  const arriving=!rain||!rain.alive;
  if(arriving){rain=new Rain(mm.root,calm);live.set(mm,rain);mm.matrix=rain;mm.root.classList.add('mm-matrix-on');}
  // arrival sound: the user's audio/SFX_Online.ogg (the KI theme made from dial-up modem sounds), as the menu lands
  if(arriving){mm.app?.preloadCustom?.(SOUND);setTimeout(()=>{if(el.isConnected)assemble(el,calm,()=>{if(el.isConnected)mm.app?.playEffect?.(SOUND);});},0);}
  // leave: no Online Matches page on screen any more -> the fire comes back
  clearInterval(rain.watch);
  rain.watch=setInterval(()=>{
   if(mm.root.isConnected&&mm.root.querySelector(':scope > .mm-online:not(.mm-shard)'))return;
   clearInterval(rain.watch);rain.remove();mm.matrix=null;mm.root.classList.remove('mm-matrix-on');live.delete(mm);
  },150);
 },
};
})();
