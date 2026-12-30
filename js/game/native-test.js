// Interactive native-engine workbench; no emulated arcade board is constructed here.
(function () {
'use strict';
// The 3D camera per stage (Developer › Gameplay Tools › Tools › 3D Camera). Off: the fighters stay on one line (no
// launch turns) and the camera only pans. All start On: the corner glitches on Harbour, Gargos' Lair and City Streets
// were the KI2 line-lean and z limits the port lacked (native-world.js KI2_STAGE_Z). Bridge stages (port) never turn.
const STAGE_CAM_KEY='kiu.stage3dCam',STAGE_CAM_OFF=[];
globalThis.KIStage3DCam=Object.freeze({
 stages:()=>(globalThis.KINativeStageCatalog||[]).filter(d=>d.stage3d&&!d.port),
 saved(){try{return JSON.parse(localStorage.getItem(STAGE_CAM_KEY)||'{}')||{};}catch{return {};}},
 enabled(id){const v=this.saved()[id];return typeof v==='boolean'?v:!STAGE_CAM_OFF.includes(id);},
 set(id,on){const s=this.saved();s[id]=!!on;try{localStorage.setItem(STAGE_CAM_KEY,JSON.stringify(s));}catch{}},
});
const images=new Map();
function program(game){
 if(!images.has(game))images.set(game,fetch('arcade/'+(game===1?'kinst_l15d.bin':'kinst2_l14.bin')).then(r=>{if(!r.ok)throw new Error('Program HTTP '+r.status);return r.arrayBuffer();}).then(b=>new KINative.Image(game,game===1?KIEyedolFinishers.build(new Uint8Array(b)):KIGargosFinishers.build(new Uint8Array(b)))).catch(e=>{images.delete(game);throw e;}));
 return images.get(game);
}
const mapping=[['R',1],['Y',2],['X',4],['L',8],['B',16],['A',32],['Up',64],['Down',128],['Left',256],['Right',512]];
// Openers that lead to a short grounded route against standing KI1 and KI2 dummies.
const ASSIST_STRENGTHS=['Q','M','F'],ASSIST_STRENGTH_NAMES=['Quick / Light','Medium','Fierce / Heavy'];
const {simpleOpeners}=KINativeTraining;
// Streamed fighter art (finishers, Ultras, win / draw / taunt / dance poses): the 4X set (ki-arcade
// tools/upscale_finishers.ps1) once its meta.json exists, which the upscale copies only after the whole set is done;
// otherwise, and in original-art mode, the original frames.
const streamedCache=new Map();
function streamedArt(game,type,original){const key=game+':'+type+':'+(original?1:0);if(!streamedCache.has(key))streamedCache.set(key,loadStreamedArt(game,type,original).catch(e=>{streamedCache.delete(key);throw e;}));return streamedCache.get(key);}
globalThis.KINativeFighterData=Object.freeze({program,streamedArt});   // fighter-warm.js warms these on the character select
async function loadStreamedArt(game,type,original){
 const dir='arcade/art/'+(game===2?'kinst2':'kinst')+'/finishers';
 if(!original){const up=await fetch(dir+'_4x/'+type+'/meta.json').catch(()=>null);
  if(up?.ok){const meta=await up.json();for(const banks of Object.values(meta.costumes))for(const bank of banks)for(const f of bank.frames)if(f.asset?.startsWith(dir+'/')){f.asset=dir+'_4x/'+f.asset.slice(dir.length+1);f.sourceScale=4;}return meta;}}
 const response=await fetch(dir+'/'+type+'/meta.json');if(!response.ok)throw Error('Streamed art HTTP '+response.status);return response.json();
}
const SHAPE_FLASH=18;   // Fighter Shapes: frames a struck (orange) / blocking (white) fighter flashes
const RIVAL_SHOT=Object.freeze({finish:'rival-green'});   // rivalShot: green rival projectiles (gl.js appearance 4)
// Record initials, as the arcade enters them: a grid of letters picked one at a time, DEL takes the last one back,
// END saves (records need all three). Remember Me at the top keeps this player's initials (per side, in
// localStorage) and fills them in next time; they are still only saved when the player picks END.
const INITIALS_KEY='kiu.initials',INITIALS_CELLS=[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ','DEL','END'],INITIALS_COLS=7;
const manualInitials=[];
const rememberedInitials=()=>{try{return JSON.parse(localStorage.getItem(INITIALS_KEY))||{};}catch{return {};}};
class KIInitialsEntry {
 constructor(parent,candidate,{split,save}){
  const side=candidate.side,saved=rememberedInitials()[side];
  this.side=side;this.save=save;this.prev=0xFFFF;this.busy=false;
  this.remember=typeof saved==='string'&&/^[A-Z]{3}$/.test(saved);
  this.letters=this.remember?[...saved]:[];
  const streak=manualInitials[side];
  this.reminder=!this.remember&&streak?.count===3;
  this.at=this.remember?INITIALS_CELLS.length-1:0;this.row=this.remember?3:0;   // remembered: the cursor waits on END
  const el=this.el=document.createElement('div');el.className='menu nt-record-entry nt-initials'+(split?' nt-half nt-half-'+side:'');
  el.innerHTML='<div class="mbox"><div class="mt"></div><p class="menu-subtitle"></p><div class="nti-remember" role="button"></div><div class="nti-grid"></div><div class="nti-slots"><span></span><span></span><span></span></div><p class="nti-help">◀ ▲ ▼ ▶ MOVE · CONFIRM PICKS · BACK DELETES</p></div>';
  el.querySelector('.mt').textContent='Player '+(side+1)+' · Winner';
  el.querySelector('.menu-subtitle').textContent='KI'+candidate.game+' RECORD QUALIFY';
  const grid=el.querySelector('.nti-grid');
  this.cells=INITIALS_CELLS.map((label,k)=>{const c=document.createElement('div');c.className='nti-cell'+(label.length>1?' nti-word':'');c.textContent=label;c.addEventListener('mouseenter',()=>{this.row=k/INITIALS_COLS|0;this.at=k;this.paint();});c.addEventListener('click',()=>{this.row=k/INITIALS_COLS|0;this.at=k;this.pick();});grid.appendChild(c);return c;});
  const rem=this.rem=el.querySelector('.nti-remember');rem.addEventListener('mouseenter',()=>{this.row=-1;this.paint();});rem.addEventListener('click',()=>{this.row=-1;this.pick();});
  if(this.reminder){
   rem.classList.add('nti-reminder');
   const message=document.createElement('p');message.className='nti-reminder-message';
   message.textContent='Hey did you see this???';rem.after(message);
  }
  parent.appendChild(el);this.paint();
  // screen reader (narrator.js): what this screen is, then each cell as the cursor lands on it and each letter entered
  this.speak(['Player '+(side+1)+', KI'+candidate.game+' record qualify. Enter your initials',300,this.remember?'Remembered initials '+this.spelled()+'. Press the A button on End to save your initials and continue, or Delete to change them.':'Pick three letters with the A button. The B button deletes one.',300,this.cellText()],{queue:true});
 }
 speak(parts,o){globalThis.KINarrator?.say(parts,o);}
 spelled(){return this.letters.length?this.letters.join(', '):'none';}
 cellText(){if(this.row===-1)return 'Remember me, '+(this.remember?'checked':'not checked');const c=INITIALS_CELLS[this.at];return c==='DEL'?'Delete':c==='END'?(this.letters.length===3?'End, save '+this.spelled():'End, unavailable until three letters'):c;}
 paint(){
  this.rem.textContent=(this.remember?'☑':'☐')+' REMEMBER ME';this.rem.classList.toggle('on',this.row===-1);
  this.cells.forEach((c,k)=>c.classList.toggle('on',this.row>=0&&k===this.at));
  this.el.querySelectorAll('.nti-slots span').forEach((s,k)=>{s.textContent=this.letters[k]||'';s.classList.toggle('next',k===this.letters.length);});
  this.el.classList.toggle('nti-ready',this.letters.length===3);
 }
 move(dr,dc){
  if(dr){const rows=INITIALS_CELLS.length/INITIALS_COLS,col=this.at%INITIALS_COLS;this.row=(this.row+1+dr+rows+1)%(rows+1)-1;if(this.row>=0)this.at=this.row*INITIALS_COLS+col;}
  else if(this.row>=0){const col=(this.at%INITIALS_COLS+dc+INITIALS_COLS)%INITIALS_COLS;this.at=this.row*INITIALS_COLS+col;}
  KIMenu.onMove?.();this.paint();this.speak(this.cellText());
 }
 pick(){
  if(this.busy)return;
  if(this.row===-1){this.remember=!this.remember;KIMenu.onPick?.();this.paint();this.speak(this.cellText());return;}
  const cell=INITIALS_CELLS[this.at];
  if(cell==='DEL'){this.letters.pop();this.speak('Deleted. Initials: '+this.spelled());}
  else if(cell==='END'){if(this.letters.length<3){this.speak('Pick three letters first. Initials: '+this.spelled());return;}this.finish();return;}
  else{if(this.letters.length===3)this.letters.pop();this.letters.push(cell);const full=this.letters.length===3;if(full){this.at=INITIALS_CELLS.length-1;this.row=3;}
   this.speak(full?[cell+'. Initials '+this.spelled(),300,'On End. Press the A button to save your initials and continue']:cell+', letter '+this.letters.length+' of 3');}
  KIMenu.onPick?.();this.paint();
 }
 finish(){
  const name=this.letters.join(''),all=rememberedInitials();
  if(this.remember){all[this.side]=name;delete manualInitials[this.side];}
  else{
   delete all[this.side];
   const previous=manualInitials[this.side];
   manualInitials[this.side]={name,count:previous?.name===name?previous.count+1:1};
  }
  try{localStorage.setItem(INITIALS_KEY,JSON.stringify(all));}catch{}
  this.busy=true;KIMenu.onPick?.();this.el.classList.add('nti-saving');this.el.querySelector('.nti-help').textContent='SAVING RECORD…';this.speak('Saving record for '+this.spelled());this.save(name);
 }
 step(pads){
  const B=KIInput.BTN,w=(pads[0]|pads[1])>>>0,nw=w&~this.prev;this.prev=w;if(this.busy||!nw)return;
  if(nw&B.Up)this.move(-1,0);else if(nw&B.Down)this.move(1,0);else if(nw&B.Left)this.move(0,-1);else if(nw&B.Right)this.move(0,1);
  if(nw&(B.B|B.Start))this.pick();
  else if(nw&B.A&&this.letters.length){this.letters.pop();globalThis.__app?.playEffect?.('BackButton');this.paint();this.speak('Deleted. Initials: '+this.spelled());}
 }
 close(){this.el.remove();}
}
// READY letters for the Ultimate engine (NativeTest.stepReadyFX), drawn once per letter on a canvas in the KInifed font:
// a dark extruded side (the depth, down and a little right), a black outline, a chrome bevel rim, then a weathered
// gunmetal face (grime noise, a soft specular band, a lit top-left inner edge and a shaded bottom-right one).
// Logical size is the 1920-wide HUD's; drawn at READY_RES for sharpness.
const READY_FONT=190,READY_RES=2,READY_DEPTH=18;
let readyGrime=null;
function readyGrimeTexture(){
 if(readyGrime)return readyGrime;
 const W=256,c=document.createElement('canvas');c.width=c.height=W;const g=c.getContext('2d'),img=g.createImageData(W,W);
 let sd=0x2F6E2B1;const rnd=()=>(sd=Math.imul(sd,1664525)+1013904223>>>0)/4294967296;
 const layers=[[8,.55],[32,.3],[128,.15]].map(([n,a])=>({n,a,v:Float32Array.from({length:n*n},rnd)}));
 for(let y=0;y<W;y++)for(let x=0;x<W;x++){
  let v=0;for(const {n,a,v:grid} of layers){const fx=x*n/W,fy=y*n/W,ix=fx|0,iy=fy|0,tx=fx-ix,ty=fy-iy,at=(i,j)=>grid[((iy+j)%n)*n+(ix+i)%n];v+=a*((at(0,0)*(1-tx)+at(1,0)*tx)*(1-ty)+(at(0,1)*(1-tx)+at(1,1)*tx)*ty);}
  v+=(rnd()-.5)*.35;const o=(y*W+x)*4,k=v>.62?255:0;   // dark grime blotches and pits; a few bright scuffs
  img.data[o]=img.data[o+1]=img.data[o+2]=k;img.data[o+3]=v>.62?Math.min(255,(v-.62)*500):Math.max(0,(.5-v))*330;
 }
 g.putImageData(img,0,0);return readyGrime=c;
}
function readyLetterCanvas(ch){
 const R=READY_RES,font=READY_FONT+'px KInifed, "Arial Black", sans-serif',probe=document.createElement('canvas').getContext('2d');probe.font=font;
 const m=probe.measureText(ch),asc=m.actualBoundingBoxAscent,desc=m.actualBoundingBoxDescent,left=m.actualBoundingBoxLeft,right=m.actualBoundingBoxRight;
 const pad=14,D=READY_DEPTH,W=Math.ceil(left+right+pad*2+D*.5),H=Math.ceil(asc+desc+pad*2+D),x0=pad+left,y0=pad+asc;
 const c=document.createElement('canvas');c.width=W*R;c.height=H*R;c.style.width=W+'px';c.style.height=H+'px';
 const g=c.getContext('2d');g.scale(R,R);g.font=font;g.lineJoin='round';g.textBaseline='alphabetic';
 // the extruded side: back to front, darkest at the back
 for(let i=D;i>=1;i--){const k=1-i/D,v=Math.round(14+k*44);g.fillStyle=g.strokeStyle='rgb('+v+','+(v-2)+','+(v-6)+')';g.lineWidth=10;const x=x0+i*.5,y=y0+i;g.strokeText(ch,x,y);g.fillText(ch,x,y);}
 g.lineWidth=14;g.strokeStyle='#050404';g.strokeText(ch,x0,y0);   // outline, to part it from the stage
 const rim=g.createLinearGradient(0,y0-asc,0,y0+desc);[[0,'#ffffff'],[.18,'#c9ced4'],[.42,'#6c7076'],[.5,'#f4f6f8'],[.62,'#8d9298'],[.85,'#3d4045'],[1,'#b8bcc2']].forEach(([o,col])=>rim.addColorStop(o,col));
 g.lineWidth=10;g.strokeStyle=rim;g.strokeText(ch,x0,y0);   // the chrome bevel
 // the face, on its own canvas so the grime and inner bevel stay inside it
 const f=document.createElement('canvas');f.width=c.width;f.height=c.height;const fg=f.getContext('2d');fg.scale(R,R);fg.font=font;fg.lineJoin='round';
 const face=fg.createLinearGradient(0,y0-asc,0,y0+desc);[[0,'#8a8478'],[.3,'#59544b'],[.55,'#3b3832'],[1,'#26241f']].forEach(([o,col])=>face.addColorStop(o,col));
 fg.fillStyle=face;fg.fillText(ch,x0,y0);fg.globalCompositeOperation='source-atop';
 fg.globalAlpha=.85;fg.drawImage(readyGrimeTexture(),(ch.charCodeAt(0)*37)%128,(ch.charCodeAt(0)*11)%128,256,256,0,0,W*1.1,H*1.1);fg.globalAlpha=1;
 const spec=fg.createLinearGradient(x0-left,y0-asc,x0+right,y0+desc);[[0,'#fff0'],[.38,'#fff0'],[.46,'#ffffff38'],[.54,'#fff0'],[1,'#fff0']].forEach(([o,col])=>spec.addColorStop(o,col));
 fg.fillStyle=spec;fg.fillRect(0,0,W,H);
 fg.lineWidth=4;fg.strokeStyle='#000000a0';fg.strokeText(ch,x0+2.5,y0+2.5);   // inner bevel: shade below right
 fg.strokeStyle='#ffffffb0';fg.lineWidth=2.5;fg.strokeText(ch,x0-1.5,y0-1.5);   // and catch the light above left
 g.setTransform(1,0,0,1,0,0);g.drawImage(f,0,0);
 return c;
}
// READY from KI 2013's own art: img/fight-hud/title_ready.png is the outline of its fight HUD title_ready.dds (512x256,
// the word in scratched metal) cut at half opacity and cropped to 372x210, stored 1-bit (793 bytes): only the
// letter shapes are used. Cut into its five letters (alpha > 160 parts them at these columns; all
// cut at the full height so the spikes of R and Y hang below the rest as in the game), each given the depth KI 2013
// adds in game: a dark extruded side, an outline, a steel rim and an inner bevel around a silver chrome face.
const READY_ART='img/fight-hud/title_ready.png',READY_CUTS=[0,83,143,224,296,372],READY_ART_H=210,TITLE_SCALE=1.33;
// The other KI 2013 fight HUD titles, made the same way (outline only, cropped; ULTIMATE keeps its blood as a small
// palette of reds over white): K.O. at a knockout, then the win banner (stepTitleFX).
const TITLE_ART={ko:'img/fight-hud/title_ko.png',supreme:'img/fight-hud/title_supreme.png',awesome:'img/fight-hud/title_awesome.png',ultimate:'img/fight-hud/title_ultimate.png'};
// metalTitle(img, {cuts, height, scale, blood}): one canvas per piece between the cuts (READY: its five letters; a
// title: the whole word), in the KI 2013 look: extruded side, outline, steel rim, silver chrome face, inner bevel.
// blood: the art's non-white pixels laid over the chrome (ULTIMATE).
// The READY metal letters (metalTitle over READY_ART) take ~250 ms to build: built once per session, off the READY frame
// (idle time once the art has loaded), and kept with each letter's glint mask; every fight copies the canvases.
let readyCache=null;
function readyPieces(art){
 if(!readyCache&&art?.ok){const pieces=metalTitle(art,{cuts:READY_CUTS,height:READY_ART_H});readyCache=pieces?pieces.map(c=>({canvas:c,url:c.toDataURL(),overlap:c.dataset.overlap})):[];}
 return readyCache?.length?readyCache.map(({canvas,url,overlap})=>{const c=document.createElement('canvas');c.width=canvas.width;c.height=canvas.height;c.getContext('2d').drawImage(canvas,0,0);c.dataset.overlap=overlap;c.maskURL=url;return c;}):null;
}
function metalTitle(img,{cuts=[0,img.naturalWidth],height=img.naturalHeight,scale=TITLE_SCALE,blood=false,depth=READY_DEPTH}={}){
 const R=READY_RES,D=depth,pad=12,k=scale,mk=(w,h)=>{const c=document.createElement('canvas');c.width=Math.ceil(w*R);c.height=Math.ceil(h*R);const g=c.getContext('2d');g.scale(R,R);return [c,g];};
 return cuts.slice(0,-1).map((x0,i)=>{
  const sw=cuts[i+1]-x0,w=sw*k,h=height*k,W=w+pad*2+D*.5,H=h+pad*2+D;
  // the letter's face, and its shape in one colour (shape(color, grow): grown by drawing it around a circle)
  const [face,fg]=mk(W,H);fg.drawImage(img,x0,0,sw,height,pad,pad,w,h);
  // a hard-edged copy (the art's soft edge would swell into the letters' gaps when grown)
  const [mask,mg]=mk(W,H),px=fg.getImageData(0,0,face.width,face.height);for(let o=3;o<px.data.length;o+=4)px.data[o]=px.data[o]>=128?255:0;mg.putImageData(px,0,0);
  const shape=(color,grow=0)=>{const [c,g]=mk(W,H);if(grow)for(let a=0;a<16;a++)g.drawImage(mask,Math.cos(a*Math.PI/8)*grow,Math.sin(a*Math.PI/8)*grow,W,H);g.drawImage(mask,0,0,W,H);g.globalCompositeOperation='source-in';g.fillStyle=color;g.fillRect(0,0,W,H);return c;};
  const [c,g]=mk(W,H);
  for(let j=D;j>=1;j--){const v=Math.round(14+(1-j/D)*44);g.drawImage(shape('rgb('+v+','+(v-2)+','+(v-6)+')',1.5),j*.5,j,W,H);}   // the extruded side
  g.drawImage(shape('#050404',3.5),0,0,W,H);   // outline
  const rim=g.createLinearGradient(0,pad,0,pad+h*.62);[[0,'#9aa1aa'],[.45,'#3e434a'],[.55,'#7d848d'],[1,'#2b2f34']].forEach(([o,col])=>rim.addColorStop(o,col));
  g.drawImage(shape(rim,2),0,0,W,H);   // a darker steel rim, so the chrome face reads against it
  // the face: KI 2013's letter shapes only, in smooth silver chrome (a bright sky, a dark horizon band, a bright
  // floor), lit on its top-left inner edge and shaded on the bottom-right one (the shape's outside, shifted over it)
  const chrome=fg.createLinearGradient(0,pad,0,pad+h*.6);[[0,'#ffffff'],[.3,'#dde2e8'],[.46,'#9aa2ac'],[.5,'#6d747e'],[.54,'#d3d9e0'],[.8,'#f2f5f8'],[1,'#b9c0c8']].forEach(([o,col])=>chrome.addColorStop(o,col));
  fg.clearRect(0,0,W,H);fg.drawImage(mask,0,0,W,H);fg.globalCompositeOperation='source-in';fg.fillStyle=chrome;fg.fillRect(0,0,W,H);fg.globalCompositeOperation='source-atop';
  const [outside,og]=mk(W,H);og.fillStyle='#000';og.fillRect(0,0,W,H);og.globalCompositeOperation='destination-out';og.drawImage(mask,0,0,W,H);
  const tint=(color)=>{const [t,tg]=mk(W,H);tg.drawImage(outside,0,0,W,H);tg.globalCompositeOperation='source-in';tg.fillStyle=color;tg.fillRect(0,0,W,H);return t;};
  fg.drawImage(tint('#ffffffa8'),2,2,W,H);fg.drawImage(tint('#000000a0'),-2.5,-2.5,W,H);
  if(blood){const [b,bg]=mk(W,H);bg.drawImage(img,x0,0,sw,height,pad,pad,w,h);const d=bg.getImageData(0,0,b.width,b.height);for(let o=0;o<d.data.length;o+=4)if(d.data[o+1]>170&&d.data[o+2]>170)d.data[o+3]=0;bg.putImageData(d,0,0);fg.drawImage(b,0,0,W,H);}
  g.drawImage(face,0,0,W,H);
  c.style.width=W+'px';c.style.height=H+'px';c.dataset.overlap=String(pad*2+D*.5);return c;
 });
}
const optionSource=option=>globalThis.KILang?.source(option)??option?.textContent??'';
const fighterName=c=>String(c?.name||'').replace(/^T\.\s*J\.\s*/i,'');   // KI1's T.J. Combo and KI2's Combo are a mirror match too
const TEAM_READY_FRAMES=81;
class NativeTest {
 constructor(app,pick) {
  this.holidayCosmetics=globalThis.KIHolidayCosmetics?.enabled();
  app.screen?.releaseTextures?.();
  // Shadow Empowered picks (character select): the shadow boss's bar, shots and siphon; never online
  if(!pick.netplay)for(let i=0;i<2;i++)if(pick[i]?.empowered)pick[i]={...pick[i],rival:true,siphon:true};
  this.netplay=pick.netplay||null;this.app=app;this.pick=pick;this.t=0;this.seed=0x12345678;this.vm=new KINativeVM();this.pool=new KINativeHitboxes();this.drawOrder=new KINativeDrawOrder();
  this.inputState={alternateMove:0};this.previousStart=0xFFFF;
  this.audio=new KINativeAudio(game=>app.sfx(game));this.audio.stageMusic=()=>this.music;this.audio.shadowSides=pick.map(p=>!!globalThis.KICosmetics?.appearance(p,app.metaProfile).skin);
  if(globalThis.KIDadAnnouncer?.enabled(app.metaProfile)){
   this.dadAnnouncer=new KIDadAnnouncer(app);
   this.dadAnnouncer.preload();
   this.audio.replaceAnnouncer=({game,id,breakerSerial},fallback)=>{
    const cue=this.dadAnnouncer.arcadeCue(game,id,this.world?.match.winner);
    // The original breaker stutters one cue. Dad’s take plays once per breaker.
    if(breakerSerial!=null){
     if(this.dadBreaker?.world!==this.world)this.dadBreaker={world:this.world,played:new Set()};
     if(this.dadBreaker.played.has(breakerSerial))return true;
    }
    const played=!!cue&&this.dadAnnouncer.play(cue,fallback);
    if(played&&breakerSerial!=null)this.dadBreaker.played.add(breakerSerial);
    return played;
   };
  }
  // mirror match (the same fighter on both sides, either game): the second fighter's sounds a little lower, unless a
  // Shadow skin on just one of them already sets the voices apart (Options › Accessibility › Mirror Match Pitch)
  if(pick[0]?.char&&pick[1]?.char&&fighterName(pick[0].char)===fighterName(pick[1].char)&&this.audio.shadowSides[0]===this.audio.shadowSides[1]&&globalThis.KIAccess?.mirrorPitch!==false)this.audio.mirrorSide=1;   // Shadow skin voices: flanger + doubled 3 semitones down (dcs.js)
 this.combat=new KINativeCombat();this.combatEnabled=true;this.lastHit=null;this.comboHUD=[{count:0,until:0},{count:0,until:0}];this.hudFrame=0;
  app.sfxStop();app.selectMusicEnd?.();app.menuMusic=0;app.ui.innerHTML='';this.root=document.createElement('div');this.root.className='native-test';app.ui.appendChild(this.root);
  this.root.innerHTML='<div class="nt-match-state"><span class="nt-clock-label">Training</span><div class="nt-practice nt-assist-strength" role="status" hidden></div></div><div class="nt-breaker-drill" hidden><div class="nt-breaker-prompt">Press '+KIMenu.trigger('LT')+' + '+KIMenu.trigger('RT')+' to change to a new attack</div><p class="nt-breaker-feedback" role="status" hidden></p></div><div class="nt-sides"></div><div class="nt-banner" aria-live="polite" hidden></div><div class="nt-alert" role="status">Loading fighters…</div><button class="nt-pause-open" data-action="open-pause">Start / Esc · Pause</button><div class="nt-footer" role="dialog" aria-label="Pause options" hidden><h1>Paused</h1><p class="nt-note">Ultimate Engine · Development build. Some specials, finishers and 3D stages remain unfinished.</p><button data-action="pause">Resume</button><label><input type="checkbox" data-action="hits" checked> Hit resolution</label> <button data-action="match">Play match</button><button data-action="reset">Reset training</button><button data-action="select">Change fighters</button><button data-action="arcade">Return to existing game</button><div class="nt-debug"></div><p>P1: WASD · N J I / M K O &nbsp; P2: arrows · numpad 4 5 6 / 1 2 3.<br>Start or Esc resumes. Source move tools are available below for development testing.</p></div>';
  this.breakerDrill=this.root.querySelector('.nt-breaker-drill');
  this.breakerFeedback=this.breakerDrill.querySelector('.nt-breaker-feedback');
  this.trainingControls=document.createElement('fieldset');this.trainingControls.className='nt-training';
  this.trainingControls.innerHTML='<legend>Training opponent · Player 2</legend><label>Behavior <select data-training="mode"><option value="manual">Player 2 Controls</option><option value="stand">Stand Still / Dummy</option><option value="crouch">Always Crouch</option><option value="guard">Always Block · All</option><option value="guard-high">Always Block · High</option><option value="guard-low">Always Block · Low</option><option value="jump">Always Jump</option><option value="cpu">CPU Opponent</option><option value="recording">Use Recording</option><option value="combo">Preset Combo</option><option value="freeze">Glacius freeze ender · KI2 Glacius</option><option value="breaker">Combo-Breaker Practice</option><option value="attack">Attack</option><option value="savant">Breaker Savant</option><option value="parry">Parry God</option></select></label> <label><input type="checkbox" data-training="health"> Refill health and stun after combos</label> <label><input type="checkbox" data-training="meter"> Infinite Meter</label><label><input type="checkbox" data-training="meterafter"> Refill Meter After Combo</label> <button data-training="record">Record CPU combo · use P1 controls</button> <button data-training="clear">Clear recording</button> <button data-training="positions">Reset positions</button> <button data-training="ultra">Ultra setup</button> <button data-training="danger">Danger / finisher test</button><p data-training="status">Use Recording loops your input. Combo-Breaker Savant attempts valid breakers during combos.</p>';
  this.root.querySelector('.nt-footer').prepend(this.trainingControls);
  this.trainingControls.hidden=true;this.trainingToggle=document.createElement('button');this.trainingToggle.textContent='Training options';this.trainingToggle.dataset.action='training-options';this.trainingToggle.onclick=()=>{this.trainingControls.hidden=!this.trainingControls.hidden;};this.root.querySelector('.nt-footer').insertBefore(this.trainingToggle,this.trainingControls.nextSibling);
  const difficulty=document.createElement('label');difficulty.textContent=' CPU difficulty ';const difficultySelect=document.createElement('select');difficultySelect.dataset.training='difficulty';
  ['Very Easy','Easy','Normal','Hard','Very Hard','Extreme'].forEach((name,i)=>{const option=document.createElement('option');option.value=i;option.textContent=name;difficultySelect.appendChild(option);});difficultySelect.value=this.app.cpuDifficulty===undefined?2:this.app.cpuDifficulty;difficulty.appendChild(difficultySelect);this.trainingControls.appendChild(difficulty);
  difficultySelect.onchange=()=>{if(this.world){this.world.trainingCPUs[1]=new KINativeAI.CPU(Number(difficultySelect.value));this.world.trainers[1].configure('cpu');this.trainingControls.querySelector('[data-training=mode]').value='cpu';}};
  this.trainingControls.querySelector('[data-training=mode]').onchange=e=>{if(this.world)this.world.trainers[1].configure(e.target.value);};
  for(const [name,key]of [['health','refillHealth'],['meter','refillMeter'],['meterafter','refillMeterAfterCombo']])this.trainingControls.querySelector('[data-training='+name+']').onchange=e=>{if(this.world){
   // Infinite Meter and Refill Meter After Combo (KI 2013 style, 1.0.3) are either / or
   if(e.target.checked&&(name==='meter'||name==='meterafter')){const other=name==='meter'?['meterafter','refillMeterAfterCombo']:['meter','refillMeter'],box=this.trainingControls.querySelector('[data-training='+other[0]+']');if(box)box.checked=false;this.world.trainingOptions[other[1]]=false;}if(name==='health'&&e.target.checked&&this.world.trainingOptions.dangerSide!==undefined){KINativeTrainingDanger.disable(this.world);this.trainingControls.querySelector('[data-training=mode]').value=this.world.trainers[1].mode;}this.world.trainingOptions[key]=e.target.checked;if(name==='meter')this.world.refillTrainingMeter();}};
  this.trainingControls.querySelector('[data-training=record]').onclick=()=>{
   if(!this.world?.training)return;const trainer=this.world.trainers[1];
   if(trainer.recording){trainer.endRecord('recording');this.trainingControls.querySelector('[data-training=mode]').value='recording';}
   // Ultra Setup armed: recording starts from that setup (Player 2 on the final bar at 24 health), not full bars, so a
   // breaker before the Ultra can be recorded (GitHub #14)
   else{if(this.world.trainingOptions.ultraSetup&&!this.world.trainingOptions.refillHealth)this.ultraSetup();else{this.world.resetMatch();this.stage?.reset(this.actors,this.t);}trainer.beginRecord();this.syncPause();}
  };
  this.trainingControls.querySelector('[data-training=clear]').onclick=()=>{if(this.world){this.world.trainers[1].record=[];this.world.trainers[1].reset();}};
  this.trainingControls.querySelector('[data-training=positions]').onclick=()=>{if(this.world?.training){const paused=this.world.match.paused;this.world.resetMatch();this.world.match.paused=paused;this.stage?.reset(this.actors,this.t);this.audio.clear();this.syncPause();this.updateHUD();}};
  this.trainingControls.querySelector('[data-training=ultra]').onclick=()=>this.ultraSetup();
  this.trainingControls.querySelector('[data-training=danger]').onclick=()=>this.dangerMenu();
  const stageControls=document.createElement('label');stageControls.className='nt-stage';stageControls.textContent='Stage ';
  this.stageSelect=document.createElement('select');
  {const dojo=document.createElement('option');dojo.value='dojo';dojo.textContent='Training Dojo';this.stageSelect.appendChild(dojo);}   // its own stage (img/dojo.png), the training default
  for(const stage of KINativeStageCatalog){if(stage.id===globalThis.KICustomStages?.DOJO)continue;const option=document.createElement('option');option.value=stage.id;option.textContent='KI'+(stage.displayGame||stage.game)+' · '+stage.name;this.stageSelect.appendChild(option);}
  this.stageSelect.value=pick.nativeStage&&pick.nativeStage===globalThis.KICustomStages?.DOJO?'dojo':pick.nativeStage||(app.mode==='training'?'dojo':'ki1:10');this.stageSelect.disabled=true;stageControls.appendChild(this.stageSelect);
  this.stageStatus=document.createElement('span');stageControls.appendChild(this.stageStatus);this.root.querySelector('.nt-footer').prepend(stageControls);
  const footer=this.root.querySelector('.nt-footer'),debug=footer.querySelector('.nt-debug');
  for(const control of [stageControls,this.trainingToggle,this.trainingControls])footer.insertBefore(control,debug);
  this.stageSelect.onchange=()=>this.setStage(this.stageSelect.value).catch(error=>{this.stageStatus.textContent=String(error.message||error);this.stageSelect.value=this.stageId||'ki1:10';});
  this.panels=pick.map((p,i)=>{
   const el=document.createElement('section');el.className='nt-side';
   const title=document.createElement('h2');title.append('P'+(i+1)+' · '+KIRoster.gameTag(p.char)+' ',p.char.name.toUpperCase());el.appendChild(title);
   const health=document.createElement('div');health.className='nt-health';health.setAttribute('role','meter');health.setAttribute('aria-label','Player '+(i+1)+' health');health.setAttribute('aria-valuemin','0');health.setAttribute('aria-valuemax','120');const fill=document.createElement('div');fill.className='nt-health-fill';health.appendChild(fill);const spark=document.createElement('div');spark.className='nt-health-spark';spark.setAttribute('aria-hidden','true');spark.hidden=true;health.appendChild(spark);const tip=document.createElement('div');tip.className='nt-health-tip';tip.setAttribute('aria-hidden','true');health.appendChild(tip);el.appendChild(health);
   const easyCombos=document.createElement('span');easyCombos.className='nt-easy-combos';easyCombos.textContent='EZ';easyCombos.title='Really Easy Combos active';easyCombos.hidden=true;health.appendChild(easyCombos);
   const lockout=document.createElement('div');lockout.className='nt-lockout';lockout.hidden=true;el.appendChild(lockout);
   const meter=document.createElement('div');meter.className='nt-meter';el.appendChild(meter);const artSource=document.createElement('span');artSource.className='nt-artsrc';artSource.hidden=true;if(i)title.prepend(artSource);else title.appendChild(artSource);/* beside the name, toward the clock */const combo=document.createElement('div');combo.className='nt-combo';el.appendChild(combo);
   const comboInputs=document.createElement('ol');comboInputs.className='nt-combo-inputs';comboInputs.hidden=true;
   comboInputs.setAttribute('aria-label','Player '+(i+1)+' combo inputs');
   // live hit counter from the third hit, with the combo limit meter (updateHUD)
   const liveCombo=document.createElement('div');liveCombo.className='nt-livecombo';liveCombo.hidden=true;liveCombo.innerHTML='<span class="nt-livecount"></span><span class="nt-limit" role="meter" aria-valuemin="0" aria-valuemax="100"><i></i></span>';el.appendChild(liveCombo);
   el.appendChild(comboInputs);
   const airCapture=document.createElement('div');airCapture.className='nt-air-capture';airCapture.textContent='AIR CAPTURE!';airCapture.hidden=true;airCapture.setAttribute('role','status');el.appendChild(airCapture);
   const debug=document.createElement('section');debug.className='nt-debug-side';const name=document.createElement('h2');name.textContent=title.textContent;debug.appendChild(name);
   const status=document.createElement('pre');status.textContent='Loading native program and fighter art…';debug.appendChild(status);
   const label=document.createElement('label');label.textContent='Source move ID ';const input=document.createElement('input');input.type='number';input.min='0';input.value='0';label.appendChild(input);debug.appendChild(label);
   const run=document.createElement('button');run.textContent='Run move';run.disabled=true;run.onclick=()=>this.runMove(i,Number(input.value));debug.appendChild(run);
   const reset=document.createElement('button');reset.textContent='Recover / idle';reset.disabled=true;reset.onclick=()=>this.reset(i);debug.appendChild(reset);
   this.root.querySelector('.nt-debug').appendChild(debug);this.root.querySelector('.nt-sides').appendChild(el);return {el,status,input,run,reset,fill,spark,tip,health,easyCombos,meter,artSource,combo,lockout,liveCombo,airCapture,comboInputs};
  });
  if(pick.teamElimination){
   this.teamBodies=[null,null];
   this.teamCounts=this.panels.map(panel=>{
    const count=document.createElement('div');count.className='nt-team-count';
    panel.health.after(count);return count;
   });
  }
  this.root.querySelector('[data-action="hits"]').onchange=e=>{this.combatEnabled=e.target.checked;this.lastHit=null;this.actors?.forEach((a,i)=>this.reset(i));};
  this.root.querySelector('[data-action="reset"]').onclick=()=>{if(!this.world)return;this.clearVictoryMovie();const paused=this.world.training&&this.world.match.paused;if(!this.world.training)this.world.initialSeed=this.matchSeed();this.world.resetMatch();this.world.match.paused=paused;this.stage?.reset(this.actors,this.t);this.audio.clear();if(!this.world.training)this.music?.restart();this.syncPause();this.updateHUD();};
  this.root.querySelector('[data-action="match"]').onclick=()=>{if(this.world?.training)this.playMatch();else this.training();};
  this.root.querySelector('[data-action="pause"]').onclick=()=>this.pause();
  this.pauseFoot=KIMenu.footer(this.root,[{key:'start',label:'Pause',act:()=>this.pause()}],'fight-foot');   // mouse players' Start (the HUD pills stay hidden)
  this.root.querySelector('[data-action="open-pause"]').onclick=()=>this.pause();
  this.root.querySelector('[data-action="select"]').onclick=()=>{app.nativeTesting=true;app.toSelect();};
  this.root.querySelector('[data-action="arcade"]').onclick=()=>app.toMainMenu();
  this.readoutVisible=app.mode==='training';this.readoutTick=0;this.previousSelect=0xFFFF;this.inputReadouts=[[],[]];this.lastInputReadout=[0,0];
  this.readouts=document.createElement('div');this.readouts.className='nt-readouts';this.readouts.hidden=!this.readoutVisible;
  this.panels.forEach((p,i)=>{
   const box=document.createElement('section');box.className='nt-fighter-readout';
   const title=document.createElement('h2');title.append('P'+(i+1)+' · ',pick[i].char.name.toUpperCase());
   p.status.className='nt-move-readout';
   p.control=document.createElement('p');p.control.className='nt-control-readout';p.control.hidden=true;
   p.resources=document.createElement('p');p.resources.className='nt-resources-readout';
   box.append(title,p.status,p.control,p.resources);
   p.inputs=document.createElement('div');p.inputs.className='nt-input-readout nt-input-p'+(i+1);
   p.inputs.setAttribute('aria-label','Player '+(i+1)+' input history');
   this.readouts.append(box,p.inputs);
  });this.root.appendChild(this.readouts);
  this.readoutHint=document.createElement('button');this.readoutHint.className='nt-readout-toggle';this.readoutHint.onclick=()=>this.toggleReadout();this.root.appendChild(this.readoutHint);this.app.perf.el.hidden=true;
  this.versusMatch=app.mode==='versus'||app.mode==='ultimate-ladder';this.ladderMatch=app.mode==='ultimate-ladder'&&!!app.ladderRun;
  // Blitz codes on the VS screen (js/ui/blitz.js): Local Versus with Blitz Codes on, and every Survival fight
  this.blitzMatch=!this.netplay&&!pick.replay&&!!globalThis.KIBlitz&&(app.mode==='versus'?KIBlitz.enabled():this.ladderMatch&&!!app.ladderRun?.survival);
  if(this.versusMatch)this.startVersusLoading();
  app.preloadCustom?.('StatsLand');app.preloadCustom?.('GameOver');
  this.ready=this.load().catch(e=>{this.vsLogo?.stop();this.vsLoading?.remove();this.vsLoading=null;this.root.classList.remove('is-vs-loading');this.trainLoading?.remove();this.trainLoading=null;this.root.classList.remove('is-train-loading');this.loadError=String(e.message||e);(this.panels||[]).forEach(p=>{if(p?.status)p.status.textContent=this.loadError;});const al=this.root.querySelector('.nt-alert');if(al){al.hidden=false;al.textContent=this.loadError;}if(this.loadBar)this.loadBar.hidden=true;this.loadFailed();});
  // Training: the custom theme (audio/MX_Dojo.ogg) by default, and img/dojo.png as the arena backdrop
  this.ready.then(()=>{if(!this.disposed&&!this.versusMatch&&this.world?.training&&!this.customMusic&&!this.music?.stagePlaylist)this.toggleCustomMusic(true);});

 }
 startVersusLoading(){
  this.root.classList.add('is-vs-loading');
  const side=i=>'<div class="vs-side p'+(i+1)+'"><div class="vs-name"><small>'+(this.pick[i].char.ultimateOnly?KIRoster.gameTag(this.pick[i].char).replace(/[<&]/g,''):'Killer Instinct'+(this.pick[i].char.game===2?' 2':''))+'</small></div><div class="vs-clip"><img alt=""></div></div>';
  this.vsLoading=document.createElement('div');this.vsLoading.className='loading vsload nt-vsload';
  this.vsLoading.innerHTML=side(0)+'<div class="vs-vs">VS</div>'+side(1)+'<canvas class="vs-logo3d" width="480" height="480"></canvas><img class="vs-logo" alt="" hidden><div class="texture-load-status">Loading fight assets…</div><div class="lb"><i></i></div>';
  this.root.appendChild(this.vsLoading);
  this.vsLoading.querySelectorAll('.vs-name').forEach((label,i)=>label.prepend(this.pick[i].char.name.toUpperCase()));
  this.vsLoading.querySelectorAll('.vs-clip img').forEach((image,i)=>{
   const char=this.pick[i].char;
   if(char.standalone)image.src=char.portraitUrl;
  });
  try{this.vsLogo=new KILogo3D(this.vsLoading.querySelector('canvas'));}catch{}
  if(!this.vsLogo?.alive){this.vsLoading.querySelector('canvas').hidden=true;const logo=this.vsLoading.querySelector('.vs-logo');logo.hidden=false;logo.src='img/ultimate.png';logo.classList.add('spin');}
  this.vsClips=this.vsDone=KIFight.prototype.playVs.call(this,this.pick);
  // The VS screen waits for the Blitz entry to lock as well as for the fighters' clips.
  if(this.blitzMatch){
   // Entry only offers Start to lock in when exactly one side is human.
   this.blitzEntry=new KIBlitz.Entry(this.vsLoading,this.pick.map(p=>!p.cpu),{app:this.app,earlyConfirm:true});
   this.vsDone=Promise.all([this.vsDone,this.blitzEntry.done]);
  }
 }
 setLoading(label,complete=0,total=0){
  if(this.disposed)return;
  if(!this.loadBar){this.loadBar=document.createElement('div');this.loadBar.className='nt-loadbar';this.loadBar.innerHTML='<i role="progressbar" aria-label="Fight loading"><b></b></i><span role="status" aria-live="polite"></span>';this.root.appendChild(this.loadBar);}
  // Training's first load: a poster card covers the canvas (no grid / snow), bar at the bottom: "Practice Beats Button
  // Mashing" the first time, then half the time another poster (KIPosters.dojo, js/ui/posters.js)
  if(!this.vsLoading&&!this.versusMatch&&!this.loadingComplete&&!this.trainLoading){this.trainLoading=document.createElement('div');this.trainLoading.className='nt-train-load';{const p=globalThis.KIPosters?.dojo();if(p){this.trainLoading.style.backgroundImage='url("'+p.src+'")';this.trainLoading.classList.toggle('pixel',!!p.pixel);if(p.say)globalThis.KINarrator?.say(p.say,{queue:true});}}this.root.appendChild(this.trainLoading);this.root.classList.add('is-train-loading');}
  this.loadBar.hidden=!!this.vsLoading;this.loadBar.querySelector('span').textContent=label;
  if(this.vsLoading){this.vsLoading.querySelector('.texture-load-status').textContent=label;this.vsLoading.querySelector('.lb i').style.width=(total?Math.min(100,complete/total*100):0)+'%';}
  const bar=this.loadBar.querySelector('i');
  if(total){bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax',String(total));bar.setAttribute('aria-valuenow',String(complete));}else bar.removeAttribute('aria-valuenow');
  this.loadBar.querySelector('b').style.width=(total?Math.min(100,complete/total*100):0)+'%';
 }
 async load() {
  // setStage starts beside the rest and waits for this before it touches the fight world; opened on every way out of the load.
  this.worldReady=new Promise(resolve=>{this.worldBuilt=resolve;});
  try{await this.loadFight();}finally{this.worldBuilt();}
 }
 async loadFight() {
  // Give the VS clips decode priority before competing fight-image work starts.
  if(this.vsFramesReady)await this.vsFramesReady;
  // Everything loads behind the FMVs and the Blitz Code entry; the fight starts once all three are done.
  const buffered=new Map();
  if(this.vsDone){
   const urls=new Set(this.pick.flatMap(p=>['arcade/'+p.char.dir+'/meta.json','arcade/'+p.char.dir.replace('_4x','')+'/meta.json']));
   for(const game of new Set([2,...this.pick.map(p=>p.char.game)])){urls.add('arcade/art/'+(game===1?'kinst':'kinst2')+'/effects/meta.json');urls.add('assets/native-hit-effects/ki'+game+'/meta.json');}
   for(const url of urls)buffered.set(url,(globalThis.KIFighterWarm?.cached(url)?.then(text=>new Response(text))||fetch(url,{cache:'no-cache'})).then(async response=>{const text=await response.text();return {ok:response.ok,status:response.status,json:async()=>JSON.parse(text)};}));
   // Attach rejection handlers now; the normal load path reports individual failures.
   for(const pending of buffered.values())pending.catch(()=>{});
   // The fighters' art decodes off the main thread meanwhile (the character select may have done it already).
   if(!this.pick.teamElimination)this.pick.forEach((p,i)=>globalThis.KIFighterWarm?.warm(this.app,i,p.char,p.color||0,6));
  }
  const fetchMatch=(url,options)=>buffered.get(url)||fetch(url,options);
  const stage=this.setStage(this.stageSelect.value);stage.catch(()=>{});   // a failure is reported where it is awaited
  const team=this.pick.teamElimination,roster=team?team.teams.flat():this.pick;
  const active=team?this.pick.teamSlots.map((slot,side)=>side*team.size+slot):[0,1];
  this.setLoading('Loading fighter programs and art metadata…');
  const loadFighter=async p=>{
   const ch=p.char;
   const art1x=this.app.originalArt?this.app.originalArt(ch,p.color||0):!!this.app.art1x;   // per fighter: no 4X art of its own draws original
   const [image,meta,meta1]=await Promise.all([program(ch.game),fetchMatch('arcade/'+ch.dir+'/meta.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw new Error('Fighter art HTTP '+r.status);return r.json();}),fetchMatch('arcade/'+ch.dir.replace('_4x','')+'/meta.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw new Error('Original art metadata HTTP '+r.status);return r.json();})]);
   const finisherBanks=new Map(),secondBanks=new Map();   // second: each bank's second chunk of an id (the 200-entry second table)
   if(ch.game===1){   // every streamed KI1 bank (finishers, Ultras, specials, win poses, dance, acid, splat, roar)
    const banks=(await streamedArt(1,ch.type,art1x)).costumes[String(p.color||0)];
    // Eyedol's fireball No Mercy dissolves its victim in green ashes; anyone else's acid keeps the dissolve palette
    const eyedol=roster.some(o=>o!==p&&o.char.type===11);   // KI2 Gargos's fire breath No Mercy too (js/engine/gargos-finishers.js)
    for(const bank of banks){
     const effect=bank.effect==='19g'?(eyedol?19:null):bank.effect===19&&eyedol?null:bank.effect;
     if(effect===null)continue;if(!finisherBanks.has(effect))finisherBanks.set(effect,new Map());
     const ids=finisherBanks.get(effect);if(!ids.has(bank.id)){ids.set(bank.id,bank.frames);continue;}   // first chunk of an id: the main draw section
     if(!secondBanks.has(effect))secondBanks.set(effect,new Map());if(!secondBanks.get(effect).has(bank.id))secondBanks.get(effect).set(bank.id,bank.frames);
    }
   }
   const main=KINativeFrames.map(meta,ch.game,ch.type);
   if(ch.game===2){
    const table=KINativeKI2ArtTables[ch.type],streamed=new Map();
    for(const bank of Object.values(KINativeKI2StreamArt.banks).filter(b=>b.type===ch.type))for(const section of bank.sections){const frames=section.frames.map(f=>f?.asset?{...f,file:f.asset.split('/').at(-1)}:f);if(!section.section){if(!streamed.has(section.id)){streamed.set(section.id,frames);if(table[section.id]===0)main.set(section.id,frames);}}else{if(!secondBanks.has(bank.effect))secondBanks.set(bank.effect,new Map());secondBanks.get(bank.effect).set(section.id,frames);}}
    // Empty base-table aliases are not effect art. An absent streamed binding must not throw an idle fighter sprite.
    for(const [id]of main)if(id&&table[id]===0&&!streamed.has(id))main.delete(id);
    KINativeFrames.standIns(main,ch.game,ch.type);   // art for a player-run fighter's art-less animations (Gargos crouch / dizzy)
    finisherBanks.set('ki2',streamed);
   }
   // Any of the fighter's own streamed animations, for one that runs without its stream request first
   // (a move started mid-sequence): current bank, then main art, then this.
   const anyBank=new Map();for(const [key,ids] of finisherBanks)if(key!=='ki2'&&key!=='second')for(const [id,frames] of ids)if(!anyBank.has(id))anyBank.set(id,frames);
   const second=new Map(meta.anims.filter(a=>a.section==='x').map(a=>[a.id,a.frames]));
   for(const ids of secondBanks.values())for(const [id,frames] of ids)if(!second.has(id))second.set(id,frames);
   if(ch.game===2&&KINativeKI2StreamArt.secondaryTables?.[ch.type])KINativeKI2StreamArt.secondaryTables[ch.type].forEach((offset,id)=>second.set(id,KINativeKI2StreamArt.residentSecondary[ch.type][offset]));
   finisherBanks.set('second',new Map([...secondBanks.values()].flatMap(ids=>[...ids])));   // preloaded with the rest
   return {art1x,definition:image.fighter(ch.type),meta,meta1,finisherBanks,secondBanks,second,anyBank,original:new Map(meta1.anims.flatMap(a=>a.frames).filter(g=>g&&g.file).map(g=>[g.offset,g])),main};
  };
  const rosterData=await Promise.all(roster.map(loadFighter)),data=active.map(i=>rosterData[i]);
  if(this.disposed)return;
  data.forEach((d,i)=>this.showArtSource(i,d));
  const models=roster.map(p=>p.char.model?KIModelFighter.create(this.app.gl,p.char,p.modelColor??p.color,this.app.tex):null);
  this.fighterModels=active.map(i=>models[i]);
  if(team)this.teamAssets={data:rosterData,models,morphs:new Map()};
  // Santa Jago (model.hitEffect 'sweets'): his blood particles become thrown 3D sweets (js/render/sweets-effect.js)
  this.sweetSides=new Set(this.pick.map((p,i)=>p.char.model?.hitEffect==='sweets'?i:-1).filter(i=>i>=0));
  this.sweets=this.sweetSides.size&&globalThis.KISweetsEffect?new KISweetsEffect(this.app.gl,this.pick[[...this.sweetSides][0]].char.model.sweets):null;
  // Santa Jago's teleport clouds: KI1 Orchid's magic cloud (her frog No Mercy, streamed bank 6, anim 160, costume 0)
  this.teleportCloud=null;
  if(roster.some(p=>p.char.teleport))fetch('arcade/art/kinst/finishers/9/meta.json').then(r=>r.ok?r.json():null).then(meta=>{
   const b=meta?.costumes?.['0']?.find(b=>b.effect===6&&b.id===160&&!(b.sectionIndex||0));if(!b||this.disposed)return;
   this.teleportCloud=b.frames;for(const f of b.frames)if(f?.asset)this.app.tex.prefetch(f.asset);
  }).catch(error=>console.warn('Teleport cloud art',error));
  await Promise.all(models.map(model=>model?.ready));
  if(this.disposed)return;
  if(roster.some(p=>p.char.audioCues?.length)){
   if(team)this.teamCueSource=new KINativeAudio.FighterCues(this.app,roster);
   else{this.fighterCues=new KINativeAudio.FighterCues(this.app,this.pick);this.fighterCues.audio=this.audio;}
  }
  // Sounds, the announcer and the stage don't need each other: they load beside the fighters' art, and all are awaited below.
  const sounds=Promise.all([
   ...(team?Array.from({length:team.size},(_,i)=>[rosterData[i],rosterData[i+team.size]]):[data]).map(pair=>
    KINativeAudio.preload(pair.map(d=>d.definition),game=>this.app.sfxReady?.(game),team?[true,true]:this.audio.shadowSides,team?1:this.audio.mirrorSide)),
   (this.teamCueSource||this.fighterCues)?.preload()
  ]);
  // Combo titles / digits / bonus from each game's original announcer code (native-announcer-ki1.js); glyph text if unavailable
  this.announcers=new Map();
  const announcers=(async()=>{for(const game of [1,2])if(!this.disposed&&rosterData.some(d=>d.definition.game===game)&&globalThis.KINativeAnnouncer&&globalThis.KIBoot){try{this.announcers.set(game,await KINativeAnnouncer.create(this.app.gl,game));}catch(error){console.warn('KI'+game+' announcer unavailable',error);}}})();
  const together=Promise.all([sounds,announcers]);together.catch(()=>{});   // a failure is reported where it is awaited
  // Spinal's morph (op 35) draws him as the opponent; across games, as their counterpart from his own game
  this.setLoading('Loading morph art and effect manifests…');
  const skins=[],extras=new Map();
  for(let i=0;i<roster.length;i++){
   const ch=roster[i].char;if(ch.type!==3)continue;
   const opposite=team?Array.from({length:team.size},(_,slot)=>(i<team.size?team.size:0)+slot):[i^1];
   for(const j of opposite){
    const other=roster[j],morphs=new Map();
    if(other.char.game===ch.game)morphs.set(other.char.type,{data:rosterData[j],char:other.char,color:other.color});
    else{
     const types=KINativeMorph.choices(ch.game,other.char.type)||[KINative.counterpartType(other.char.type)];
     for(const type of types){
      const key=ch.game+':'+type;let morph=extras.get(key);
      if(!morph){
       const char=KIRoster.cast.find(c=>c.game===ch.game&&c.type===type);
       morph={data:await loadFighter({char,color:0}),char,color:0};extras.set(key,morph);skins.push(morph);
      }
      morphs.set(type,morph);
     }
    }
    if(team)this.teamAssets.morphs.set(i+':'+j,morphs);
    if(active.includes(i)&&active.includes(j))rosterData[i].morphs=morphs;
   }
  }
  const fighters=[...rosterData.map((d,i)=>({ch:roster[i].char,color:roster[i].color,meta:d.meta,meta1:d.meta1,original:d.art1x})),...skins.map(m=>({ch:m.char,color:m.color,meta:m.data.meta,meta1:m.data.meta1,original:m.data.art1x}))];
  // Hit sparks / blood: each game's boot effect animations its emitters' child scripts use, in its spark palettes
  // (and KI1 Glacius' / Cinder's costume palettes), preloaded like the rest. this.effects: game -> palette -> anim -> frames
  const sparkAssets=[];this.effects=new Map();this.hitArt=new Map();
  for(const game of new Set([2,...roster.map(p=>p.char.game)])){
   const dir=game===1?'kinst':'kinst2',records=game===1?0x8803422A:0x880308CA,children=game===1?0x8805E310:0x8805E410;
   const im=await program(game),meta=await fetchMatch('arcade/art/'+dir+'/effects/meta.json').then(r=>{if(!r.ok)throw Error('Effect art HTTP '+r.status);return r.json();}),anims=new Set();
   for(let id=1;id<40;id++){const child=im.u8(records+id*10+4);anims.add(im.u8(children+child*8+4));}
   if(game===1)anims.add(200);   // Cinder's embers (native-auras.js)
   if(game===1){anims.add(62);anims.add(1);}   // Sabrewulf's drool, child scripts 15 / 1 (native-auras.js)
   if(game===2)anims.add(12);    // shared-bank child 122's burst (palette 7)
   if(game===2)anims.add(31);    // the bar-break READY and TIME OUT banners (palette 76)
   const palettes=game===1?[68,69,71,72,...roster.filter(p=>p.char.game===1&&(p.char.type===5||p.char.type===7)).map(p=>6*(p.char.type-1)+(p.color||0)+1),...(roster.some(p=>p.char.game===1&&p.char.type===8)?[0x29]:[])]:[7,67,68,69,72,76];   // 7: shared-bank child 122
   const byPalette=new Map(palettes.map(pal=>[pal,new Map([...anims].map(a=>[a,meta[pal]?.[a]||[]]))]));this.effects.set(game,byPalette);
   const foreign=game===1?(fighters.some(f=>f.ch.game===2&&f.ch.type===5)?[67]:[]):fighters.filter(f=>f.ch.game===1&&(f.ch.type===5||f.ch.type===7)).map(f=>6*(f.ch.type-1)+(f.color||0)+1);
   for(const pal of new Set(foreign)){const frames=globalThis.KINativeCrossBlood?.[game]?.[pal];if(!frames)throw Error('Missing cross-game blood palette '+game+'/'+pal);byPalette.set(pal,new Map([...anims].map(a=>[a,frames[a]||[]])));}
   const hitFrames=await fetchMatch('assets/native-hit-effects/ki'+game+'/meta.json').then(r=>{if(!r.ok)throw Error('Hit art HTTP '+r.status);return r.json();});this.hitArt.set(game,new Map(Object.entries(hitFrames).map(([id,frames])=>[+id,frames])));for(const frames of Object.values(hitFrames))for(const g of frames)if(g.asset)sparkAssets.push(g.asset);
   for(const ids of byPalette.values())for(const frames of ids.values())for(const g of frames)if(g.asset)sparkAssets.push(g.asset);
  }
  // KI2 particles (trails / impact puffs / clash bursts): indexed boot chunks 6 and 10, drawn in the particle's ramp
  this.particleArt=roster.some(p=>p.char.game===2)?await fetch('arcade/art/native-additive/ki2/particles/meta.json').then(r=>{if(!r.ok)throw Error('Particle art HTTP '+r.status);return r.json();}):null;
  if(this.particleArt)for(const frames of Object.values(this.particleArt))for(const g of frames)sparkAssets.push(g.asset);
  const paletteAssets=Object.entries(globalThis.KINativePaletteOverrideFrames||{}).filter(([key])=>fighters.some(f=>key.startsWith(f.ch.game+':'+f.ch.type+':'))).flatMap(([,frames])=>Object.values(frames).map(g=>g.asset));
  const editCatalogs=globalThis.KIAnimationCatalog?await Promise.all(roster.map(p=>KIAnimationEdits.hasFor(p.char)?KIAnimationCatalog.load(p.char,p.color||0):null)):[];
  rosterData.forEach((d,i)=>{d.editAnimations=editCatalogs[i]?KIAnimationCatalog.runtime(editCatalogs[i]):null;});
  if(data.length>1)rosterData.forEach((d,i)=>{try{KIAnimationEdits.warmShakes?.(data[i^1].definition,d.definition);}catch{}});   // edited finisher reactions: whether their sources shake
  const editAssets=editCatalogs.flatMap((c,i)=>c?KIAnimationEdits.assetsFor(roster[i].char,c):[]);
  const ki2StreamAssets=globalThis.KINativeArtStreamKI2?KINativeArtStreamKI2.assets(roster.filter(p=>p.char.game===2).map(p=>p.char.type)):[];
  const finisherAssets=[...ki2StreamAssets,...editAssets,...sparkAssets,...paletteAssets,...[...rosterData,...skins.map(m=>m.data)].flatMap(d=>[...d.finisherBanks.values(),...d.secondBanks.values()].flatMap(bank=>Array.from(bank.values()).flatMap(frames=>frames.filter(f=>f?.asset).map(f=>f.asset))))];
  this.textureLease=await this.app.tex.preload([...KITextureAssets.manifest(fighters,this.app.art1x?'original':'upscale',{additive:false}),...KINativeAdditive.manifest(fighters),...finisherAssets,...(this.holidayCosmetics?KIHolidayCosmetics.assets(roster):[])],{progress:p=>{
   if(!this.disposed)this.panels.forEach(panel=>panel.status.textContent='Loading all fight textures: '+p.complete+' / '+p.total+'\n'+Math.round(p.bytes/1048576)+' MB decoded in RAM');
   this.setLoading('Loading fighter and effect textures · '+p.complete+' / '+p.total,p.complete,p.total);
  }});
  globalThis.KIFighterWarm?.releaseAll();   // this lease now pins what the character select warmed
  if(this.disposed){this.textureLease.release();return;}
  await this.prepareEmbers(roster);if(this.disposed)return;
  this.panels.forEach(panel=>panel.status.textContent='Preloading fighter audio…');
  if(this.disposed)return;
  this.data=data;
  this.particleDrawPool=Array.from({length:200},()=>({p:null,g:null,fade:0,key:0,options:{add:true,filter:true,palette:null,ramp:0,fade:0}}));this.particleDrawQueue=[];
  this.beams=new KINativeBeamRenderer(this.app.gl);
  this.app.gl.preparePulse();
  this.additivePalettes=new Map();for(const d of rosterData)if(!this.additivePalettes.has(d.definition.game)){const atlas=KINativeAdditive.atlas(d.definition.image);this.additivePalettes.set(d.definition.game,this.app.gl.texture(new ImageData(atlas.data,atlas.width,atlas.height)));}
  this.setLoading('Preparing smooth particle colours…');
  this.particleColours=new KINativeParticleColors(this.app.gl,Math.min(64*1048576,Math.max(0,this.app.tex.budget-this.app.tex.bytes)));
  if(this.particleArt&&this.additivePalettes.get(2))await this.particleColours.prepare(2,[this.particleArt[6]?.[0],...this.particleArt[10]||[]],this.app.tex,this.additivePalettes.get(2));
  if(this.additivePalettes.get(1))await this.particleColours.prepare(1,[this.hitArt.get(1)?.get(6)?.[0],...this.hitArt.get(1)?.get(200)||[]],this.app.tex,this.additivePalettes.get(1),32);
  if(this.disposed){this.particleColours.release();return;}
  this.particleBudgetBefore=this.app.tex.budget;this.app.tex.budget-=this.particleColours.bytes;this.particleBudgetAfter=this.app.tex.budget;
  this.extraImpacts=new KIExtraImpactParticles.Scene();
  if(this.teamCueSource){await sounds;if(this.disposed)return;}   // each team fight copies the loaded sounds
  this.buildFightWorld(data);
  this.trainingControls.querySelector('[data-training=mode]').value=this.world.trainers[1].mode;
  for(const key of ['t','seed','vm','pool','drawOrder','combat','actors','projectiles','errors','hints','histories','inputs','held','inputState','shakeTicks','lastHit','combatEnabled'])Object.defineProperty(this,key,{get:()=>this.world[key],set:value=>{this.world[key]=value;}});
  this.combatEnabled=true;this.world.trainers[0].configure('manual');this.world.trainers[1].configure('stand');this.world.trainingOptions.refillHealth=true;
  this.trainingControls.querySelector('[data-training=mode]').value='stand';this.trainingControls.querySelector('[data-training=health]').checked=true;
  this.histories=data.map(()=>new KINative.InputHistory());this.inputs=data.map(d=>new KINativeInputs(d.definition));this.held=[0,0];
  this.actors.forEach((a,i)=>{this.panels[i].input.max=a.definition.moveCount-1;this.panels[i].run.disabled=false;this.panels[i].reset.disabled=false;this.world.resetActor(i);});
  this.tools=new KITrainingTools(this);
  this.setLoading('Loading stage pack, props and music…');
  this.worldBuilt();await stage;
  await together;if(this.disposed)return;
  this.announcer=this.announcers.get(1)||null;
  if(this.vsLoading){this.vsLoading.querySelector('.lb i').style.width='100%';await this.vsDone;if(this.disposed)return;this.vsLogo?.stop();this.applyBlitz();this.vsLoading.remove();this.vsLoading=null;this.root.classList.remove('is-vs-loading');}
  this.prepareSmokeTexture();
  if(roster.some(p=>KICosmetics.appearance(p,this.app.metaProfile).skin)){this.cosmeticGlow=KICosmetics.auraTexture(this.app.gl);await this.cosmeticGlow.ready;}
  if(this.disposed)return;
  this.loadBar.hidden=true;this.trainLoading?.remove();this.trainLoading=null;this.root.classList.remove('is-train-loading');
  this.loadingComplete=true;this.root.querySelector('.nt-alert').hidden=true;this.updateHUD();
 }
 buildFightWorld(data,previous){
  const customFighters=this.fighterModels.map(model=>model?.customFighter);
  if(this.teamCueSource){
   this.fighterCues?.release();this.fighterCues=new KINativeAudio.FighterCues(this.app,this.pick);
   this.fighterCues.audio=this.audio;this.fighterCues.buffers=new Map(this.teamCueSource.buffers);
  }
  this.world=new KINativeWorld(data.map(d=>d.definition),{...previous?.options,training:!previous,deferVictoryCallouts:true,seed:this.matchSeed(),customFighters,airCaptures:!!this.app.airCaptures,zeroHealthCombos:!this.netplay&&!!this.app.zeroHealthCombos,balancedDanger:this.app.balancedDanger!==false,poweredFinishers:!!this.netplay||this.app.poweredFinishers!==false,ki2SlowMo:!!this.netplay||this.app.ki2SlowMo!==false,enableRingOutPrototype:this.app.ringOuts!==false,players:this.pick.map(p=>({teleport:!!p.char.teleport,sack:!!p.char.sack,noShadowMoves:!!p.char.noShadowMoves,santaOrchid:!!p.char.santaOrchid,disabledMoves:p.char.disabledMoves,tauntMeter:p.char.tauntMeter|0,normalBoss:!!p.normalBoss||!!this.pick.teamElimination,cpu:!!p.cpu,difficulty:p.difficulty===undefined?(this.app.cpuDifficulty===undefined?2:this.app.cpuDifficulty):p.difficulty})),onImpact:event=>{this.extraImpacts.emit(event);this.rumbleImpact(event);if(event.victim<2)(this.shapeFlash||=[])[event.victim]={until:event.frame+SHAPE_FLASH,blocked:event.blocked};},onFighterCue:this.fighterCues?(...args)=>this.fighterCues?.play(...args):undefined,onEvents:(events,frame)=>this.audio.enqueue(events,frame)});
  if(!previous)this.world.options.modifiers={...this.app.arcadeProfile?.state.modifiers,...this.app.metaProfile?.matchCheats?.()};
  // Ultimate Ladder Extreme+ and above (KIUltimateLadder.handicap): each side's damage scale; offline only
  if(!this.netplay&&this.pick.some(p=>p?.damageScale>0&&p.damageScale!==1))this.world.options.modifiers.sideDamage=[0,1].map(i=>this.pick[i]?.damageScale>0?this.pick[i].damageScale:1),this.world.options.modifiers.comboDamage=[0,1].map(i=>!!this.pick[i]?.comboDamage);
  // KI2 humiliation dance length: frames with art in the streamed bank 195 (trailing slots are padding).
  data.forEach((d,i)=>{this.world.actors[i].humiliationFrames=(d.main.get(195)||[]).filter(f=>f?.file).length;});
  // KI1 880017E4 / KI2 880028D4 share actor slots between props and gameplay.
  // Their source slot identities must stay disjoint before either pool spawns.
  this.world.projectiles.reserved=slot=>this.props?.state.actors.some(a=>a.slot===slot&&a.fields[0]);
  this.world.actors.forEach((a,i)=>{a.costume=this.pick[i].color||0;if(a.definition.game===2)a.write(0x8C,1,6*(a.definition.type-1)+a.costume+1);});   // sparks: Glacius / Cinder costume palettes
  if(previous){
   Object.assign(this.world,{ringOutData:previous.ringOutData,ringOutDataKI1:previous.ringOutDataKI1,trainingWalls:previous.trainingWalls});
   this.propsClock=-1;
  }
 }
 teamContinues(w=this.world){return !!w&&!!this.pick.teamRemaining&&!this.pick.teamRemaining.some((left,side)=>side!==w.match.winner&&left===1);}
 switchTeamFighters(next){
  const previous=this.world,oldSlots=this.pick.teamSlots,team=next.teamElimination,rematch=next.teamSlots.every(slot=>slot===0);
  const meter=previous.actors.slice(0,2).map(a=>[a.read(0xBB),a.read(0xF3),a.read(-0x1FB)]);
  next.netplay=this.netplay;next.toneStage=this.pick.toneStage;next.weather=this.pick.weather;
  if(!this.netplay)for(let i=0;i<2;i++)if(next[i].empowered)Object.assign(next[i],{rival:true,siphon:true});
  this.clearVictoryMovie();this.menu?.close();this.menu=null;this.teamRemaining=null;this.postFight?.remove();this.postFight=null;
  this.pick=next;const indices=next.teamSlots.map((slot,side)=>side*team.size+slot);
  this.data=indices.map(i=>this.teamAssets.data[i]);
  this.data.forEach((d,i)=>{d.morphs=this.teamAssets.morphs.get(indices[i]+':'+indices[i^1]);});
  this.fighterModels=indices.map(i=>this.teamAssets.models[i]);
  this.sweets?.release();this.sweetSides=new Set(next.flatMap((p,i)=>p.char.model?.hitEffect==='sweets'?[i]:[]));
  this.sweets=this.sweetSides.size&&globalThis.KISweetsEffect?new KISweetsEffect(this.app.gl,next[[...this.sweetSides][0]].char.model.sweets):null;
  this.audio.shadowSides=next.map(p=>!!KICosmetics.appearance(p,this.app.metaProfile).skin);
  this.audio.mirrorSide=fighterName(next[0].char)===fighterName(next[1].char)&&this.audio.shadowSides[0]===this.audio.shadowSides[1]&&KIAccess.mirrorPitch!==false?1:null;
  this.buildFightWorld(this.data,previous);
  this.world.match.options={...previous.match.options,introFrames:rematch?(this.netplay?.matchSeconds?30:90):TEAM_READY_FRAMES};
  this.teamHandoff=rematch?null:next.teamSlots.map((slot,side)=>slot===oldSlots[side]?null:{outgoing:previous.sceneState.teamFall?.side===side?null:this.teamBodies[side]});
  this.teamBodies.fill(null);
  this.readyFrom=0;
  this.playMatch({swap:!rematch});
  this.actors.slice(0,2).forEach((a,i)=>{
   if(!rematch&&next.teamSlots[i]===oldSlots[i]){
    if(a.definition.game===1)a.write(0xBB,1,meter[i][0]);
    else{a.write(0xF3,1,meter[i][1]);a.write(-0x1FB,1,meter[i][2]);}
   }
   const p=this.panels[i],title=p.el.querySelector('h2');
   title.replaceChildren('P'+(i+1)+' · '+KIRoster.gameTag(next[i].char)+' '+next[i].char.name.toUpperCase());
   if(i)title.prepend(p.artSource);else title.append(p.artSource);
   this.showArtSource(i,this.data[i]);
  });
  this.stageCameraLock=false;if(this.stage)this.stage.cameraLocked=false;
  this.updateHUD();
 }
 async prepareDojo(){
  if(!this.dojoReady)this.dojoReady=Promise.all(['img/dojo.png','img/dojo-fg.png'].map(async url=>{const image=new Image();image.decoding='async';image.src=url;await image.decode();return image;})).then(images=>{
   if(this.disposed)return;const textures=images.map(image=>{const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const ctx=c.getContext('2d');ctx.drawImage(image,0,0);return this.app.gl.texture(ctx.getImageData(0,0,c.width,c.height));});[this.dojoTex,this.dojoFg]=textures;
  });
  return this.dojoReady;
 }
 // While the fighters' art is still loading, its progress is the one shown.
 stageLabel(...args){if(this.world)this.setLoading(...args);}
 async setStage(id){
  // the dojo is its own stage (img/dojo.png + foreground): nothing else loads behind it; its walls and camera follow the
  // image (world.trainingWalls, set by the draw) in training and match alike; music: audio/MX_Dojo.ogg
  // Training Dojo: a custom stage (Stages/Training Dojo) when its manifest is registered; img/dojo.png otherwise
  if(id==='dojo'||id===globalThis.KICustomStages?.DOJO){const custom=KINativeStageCatalog.find(d=>d.id===KICustomStages.DOJO);id=custom?custom.id:'dojo';}
  if(id==='dojo'){
   if(this.stageId==='dojo'&&this.dojoTex&&this.dojoFg)return;
   const serial=this.stageSerial=(this.stageSerial||0)+1;this.pendingStage?.release();this.pendingStage=null;this.stageLoading=true;this.stageSelect.disabled=true;
   try{this.stageLabel('Loading Training Dojo…');await this.prepareDojo();await this.worldReady;if(this.disposed||!this.world||serial!==this.stageSerial)return;
    this.stageId='dojo';this.props?.release();this.props=null;this.music?.stop();this.music=null;this.stage?.release();this.stage=null;
    KINativeRingOutWorldKI2.configure(this.world,null,0);globalThis.KINativeRingOutWorldKI1?.configure(this.world,null,0);this.world.options.arena=null;this.world.options.walls=null;this.world.options.auraStage=null;this.world.options.auraGroundHeight=0;this.stageSelect.value='dojo';this.stageStatus.textContent=' · Training Dojo';
    if(this.loadingComplete)this.toggleCustomMusic(true);
   }finally{if(serial===this.stageSerial){this.stageLoading=false;this.stageSelect.disabled=false;if(this.loadingComplete&&this.loadBar)this.loadBar.hidden=true;}}
   return;
  }
  const definition=KINativeStageCatalog.find(stage=>stage.id===id);if(!definition)throw new Error('Unknown native stage');
  if(this.stageId===id&&this.stage?.definition.id===id)return;
  if(definition.video||definition.customStage){
   const serial=this.stageSerial=(this.stageSerial||0)+1,next=definition.cube?new KICubeStage(this.app.tex,definition):definition.model?new (KIModelStageClass(definition.model))(this.app.tex,definition):new KIVideoStage(this.app.tex,definition);this.pendingStage=next;this.stageLoading=true;this.stageSelect.disabled=true;
   try{
    this.stageLabel('Loading '+definition.name+' - backdrop and music');const music=new (globalThis.KIInteractiveMusic||KIPinnacleMusic)(this.app,Math.random,definition.playlist||(definition.musicPlaylist==='shadow'?KIPinnacleMusic.SHADOW:null));
    // custom stage destructibles: a KI2 stage's objects (native-stage-props.js custom mode)
    const destructibles=definition.customStage?.destructibles,donor=destructibles?.items?.length&&KINativeStageCatalog.find(d=>d.game===2&&d.n===destructibles.sourceStage),props=donor?new KINativeStageProps(this.app,donor,await program(2),{items:destructibles.items,root:definition.root,propZoom:definition.propZoom}):null;
    await Promise.all([next.load(),music.preload(),props?.load()]);next.prepare?.(this.app.gl);await this.worldReady;
    if(this.disposed||!this.world||serial!==this.stageSerial){next.release();props?.release();return;}
    this.props?.release();this.props=props;this.propsClock=-1;this.ringOutRenderer?.release();this.ringOutRenderer=null;this.projectiles.clear();this.music?.stop();this.music=null;
    if(this.app.customPlaying?.('Training'))this.app.stopCustom();this.customMusic=false;this.music=music;
    this.stage?.release();this.stage=next;this.stageId=id;this.world.trainingWalls=0;
    KINativeRingOutWorldKI2.configure(this.world,null,0);globalThis.KINativeRingOutWorldKI1?.configure(this.world,null,0);
    Object.assign(this.world.options,{arena:definition.camera,walls:definition.walls,auraStage:null,auraGroundHeight:0,shrine:false});
    KINativeCamera.constrain(definition.camera,this.actors);next.reset(this.actors,this.t);this.stageSelect.value=id===globalThis.KICustomStages?.DOJO?'dojo':id;this.stageStatus.textContent=(definition.customStage?' - Ready':' - Ready - looping video')+' - panning camera';
    // Playback starts at playMatch (or the first ready training step), after loading.
   }catch(error){next.release();throw error;}
   finally{if(serial===this.stageSerial){this.pendingStage=null;this.stageLoading=false;this.stageSelect.disabled=false;if(this.loadBar)this.loadBar.hidden=true;}}
   return;
  }

  const serial=this.stageSerial=(this.stageSerial||0)+1,next=definition.stage3d?new KINativeStage3D(this.app.tex,definition):new KINativeStage(this.app.tex,definition);this.pendingStage=next;this.stageLoading=true;this.stageSelect.disabled=true;
  try{
   const music=new KINativeMusic(await program(definition.game),definition.n,await this.app.sfxReady?.(definition.game));
   // KI2 stage props (js/render/native-stage-props.js): crates, crew, barrels, walls...
   const props=globalThis.KINativeStageProps?.has(definition)?new KINativeStageProps(this.app,definition,await program(definition.game)):null;
   const ringOut=this.app.ringOuts!==false?await KINativeRingOutRenderer.load(definition.game,definition.n):null;
   if(!definition.stage3d)next.flatProjection=KINativeFlatProjection.decode(await program(definition.game),definition.n);
   this.stageLabel('Loading '+definition.name+' · stage pack, props and music…');
   await Promise.all([music.preload(),props?.load(),definition.game===2&&definition.n===8?this.app.tex.preload(Array.from({length:4},(_,i)=>'assets/kimwu-shrine/state'+i+'.png')).then(lease=>{if(next.disposed)lease.release();else next.shrineLease=lease;}):null,definition.game===2&&definition.n===8?globalThis.KIShrineModel?.load().then(model=>{if(next.disposed)model.release();else next.shrineModel=model;}).catch(e=>console.warn('Shrine model:',e.message)):null,next.load(p=>{if(!this.disposed&&serial===this.stageSerial){this.stageStatus.textContent=' · Loading '+p.complete+' / '+p.total+' stage frames';this.stageLabel('Loading '+definition.name+' · stage frames '+p.complete+' / '+p.total,p.complete,p.total);}})]);
   await next.prepare?.(this.app.gl);await this.worldReady;
   if(this.disposed||!this.world||serial!==this.stageSerial){next.release();props?.release();ringOut?.release();return;}
   this.ringOutRenderer?.release();this.ringOutRenderer=ringOut;
   this.projectiles.clear();this.props?.release();this.props=props;this.propsClock=-1;
   this.music?.stop();this.music=music;
   this.stage?.release();this.stage=next;this.stageId=id;this.world.options.auraStage=definition.game===1?(definition.n===20?5:definition.n):null;
   // Drool 880085F4 samples the same live bridge nodes used by the renderer.
   this.world.options.auraGroundHeight=definition.port==='ki1-bridge'?drop=>{
    const proxy=next.mirror?{read:(field,size)=>field===4?-(drop.read(field,size)|0):drop.read(field,size)}:drop;
    return this.world.auras.droolBridgeFloor(proxy,i=>next.state.springs[i-4]?.[1]??next.scene.floorEndpoints[i],next.scene.fall);
   }:0;this.world.trainingWalls=0;if(!this.world.training&&this.customMusic)this.toggleCustomMusic(false);this.world.options.arena=definition.camera;this.world.options.walls=definition.walls||null;this.world.options.stageN=definition.game===2&&definition.stage3d&&!definition.port?definition.n:0;this.world.options.fixedLine=!!definition.stage3d&&!definition.port&&(!KIStage3DCam.enabled(definition.id)||!!globalThis.KIAccess?.plainStage);this.world.options.arenaKind=definition.stage3d?(definition.port?5:6):0;this.world.options.screenX=()=>this.stage?.fighters?.map(f=>f.x)||null;{const ringImage=this.world.options.enableRingOutPrototype?await program(definition.game):null;KINativeRingOutWorldKI2.configure(this.world,ringImage,definition.n);this.world.options.shrine=definition.game===2&&definition.n===KINativeShrineKI2.STAGE;next.fixedPoint=this.world.options.shrine?{x:KINativeShrineKI2.X,z:0}:null;globalThis.KINativeRingOutWorldKI1?.configure(this.world,ringImage,definition.n);}KINativeCamera.constrain(definition.camera,this.actors);next.reset(this.actors,this.t);this.stageSelect.value=id;this.stageStatus.textContent=definition.stage3d?' · Ready · original 3D renderer':' · Ready · '+definition.frames.length+' camera frames in RAM';
  }catch(error){next.release();throw error;}
  finally{if(serial===this.stageSerial){this.pendingStage=null;this.stageLoading=false;this.stageSelect.disabled=false;if(this.loadBar)this.loadBar.hidden=true;}}
 }
 // Stage weather (Ultimate, Pause > Weather): Auto = a stable per-match stage preset, or a chosen type and intensity (any type on any stage, for testing). Kept in localStorage kiu.weather.
 // The chosen weather is a Training tool for Developer Options only: every other mode (and Training without Developer) uses Auto,
 // so weather picked in the Dojo never carries into Versus / ladders.
 weatherManual(){return this.app.mode==='training'&&this.app.metaProfile?.state.hideDev===false;}
 weather(){if(this.netplay)return {type:'clear',level:0,wind:'auto',windDir:'auto'};   // online: no added weather (random per player, and a layer the match doesn't need)
 const saved=this.weatherSetting||(this.weatherSetting=(()=>{try{return JSON.parse(localStorage.getItem('kiu.weather'))||{};}catch{return {};}})()),w=this.weatherManual()?saved:{};
  const session=this.defaultWeatherSession||(this.defaultWeatherSession=new KINativeWeatherDefaults.Session());
  // KI2 props mirror the original exhibit-break count (887FEA18) in arena.trigger.
  const destruction=this.world&&this.world.t<(this.propsClock??0)?0:this.props?.state?.arena?.trigger||0;
  const base=session.get(this.stageId||'dojo',this.world?.t??this.t??0,destruction),automatic=!w.type||w.type==='auto';
  // Ultimate Ladder / Survival fights (pick.weather): the Rift Storm stands in for the stage default
  const chosen=automatic?(this.pick?.weather||base):{type:w.type,level:w.level??1,wind:'auto',windDir:'auto'};
  return {...chosen,wind:w.wind!==undefined&&w.wind!=='auto'?w.wind:chosen.wind,windDir:w.windDir&&w.windDir!=='auto'?w.windDir:chosen.windDir};
 }
 setWeather(next){this.weather();this.weatherSetting={...this.weatherSetting,...next};try{localStorage.setItem('kiu.weather',JSON.stringify(this.weatherSetting));}catch{}this.snow=null;}
 // Wind (screen px / frame at 1920 wide; + blows toward the right). Auto reads the stage's cloud scroll: KI2 flat skies
 // sample sky[x + t*16/(line+110)] (native-sky.js), so clouds drift LEFT at that rate per scanline; the KI2 3D-port
 // sky mode 1 steps its scroll down 1/16 px a frame (drifts RIGHT). Distant clouds move slowly on screen, so the
 // near-air wind is that drift scaled up (x6). Stages without a scrolling sky (KI1, turning panoramas) are calm.
 cloudWind(){
  const sky=this.stage?.sky,nodes=sky?.nodes;if(sky&&sky.windCache!==undefined)return sky.windCache;
  if(nodes){let sum=0,n=0;for(let i=0;i<nodes.length;i+=3)if(nodes[i]===0){sum+=16/(nodes[i+2]+110);n++;}if(n)return sky.windCache=-sum/n;}
  // animated skies (node kind 4, frames of 128 rows x 324, one per 2 ticks): measure the frame-to-frame cloud shift
  if(sky?.animated){const A=sky.animated,W=324,H=128,frames=Math.floor(A.length/(W*H)),lum=v=>(v&31)+((v>>5)&31)+((v>>10)&31);let total=0,pairs=0;
   for(let f=0;f+1<frames&&f<8;f++){let best=0,bd=Infinity;for(let dx=-12;dx<=12;dx++){let d=0;for(let y=0;y<H;y+=4)for(let x=20;x<W-20;x+=2){const a=lum(A[f*W*H+y*W+x]),b=lum(A[(f+1)*W*H+y*W+x+dx]);d+=(a-b)*(a-b);}if(d<bd){bd=d;best=dx;}}total+=best;pairs++;}
   return sky.windCache=pairs?total/pairs/2:0;}
  if(this.stage?.scene?.sky?.mode===1)return 1/16;
  return 0;
 }
 wind(){const w=this.weather(),STRENGTH=[0,1.5,3.5,6,10],auto=this.cloudWind();
  const speed=w.wind===undefined||w.wind==='auto'?Math.min(8,Math.abs(auto)*6):STRENGTH[w.wind];
  const sign=w.windDir==='left'?1:w.windDir==='right'?-1:auto<0?-1:1;
  return sign*speed;}
 weatherMenu(index=0){
  const WINDS=['Calm','Light','Moderate','Strong','Gale'],WIND_ORDER=['auto',0,1,2,3,4],TYPES=['auto','clear','snow','rain','smoke','heat','rift'],NAMES={auto:'Auto (stage default)',clear:'Clear',snow:'Snow',rain:'Rain',smoke:'Smoke & Embers',heat:'Heat Wave',rift:'Rift Storm'},LEVELS=['Light','Moderate','Heavy','Severe'];
  const cur=()=>this.weatherSetting?.type||'auto',lvl=()=>this.weather().level??1;
  this.showMenu('Weather',[
   {label:()=> 'Weather · '+NAMES[cur()]+(cur()==='auto'?' · '+NAMES[this.weather().type]:''),adjust:d=>{this.setWeather({type:TYPES[(TYPES.indexOf(cur())+d+TYPES.length)%TYPES.length]});},act:()=>{this.setWeather({type:TYPES[(TYPES.indexOf(cur())+1)%TYPES.length]});this.menu.paint();}},
   {label:()=> 'Intensity · '+LEVELS[lvl()],adjust:d=>{this.setWeather({type:this.weather().type,level:(lvl()+d+4)%4});},act:()=>{this.setWeather({type:this.weather().type,level:(lvl()+1)%4});this.menu.paint();}},
   {label:()=>{const w=this.weatherSetting?.wind;return 'Wind · '+(w===undefined||w==='auto'?'Auto (stage default)':WINDS[w]);},adjust:d=>{const i=(WIND_ORDER.indexOf(this.weatherSetting?.wind??'auto')+d+WIND_ORDER.length)%WIND_ORDER.length;this.setWeather({wind:WIND_ORDER[i]});},act:()=>{const i=(WIND_ORDER.indexOf(this.weatherSetting?.wind||'auto')+1)%WIND_ORDER.length;this.setWeather({wind:WIND_ORDER[i]});this.menu.paint();}},
   {label:()=> 'Wind From · '+({auto:'Auto (stage default)',left:'The Left',right:'The Right'}[this.weatherSetting?.windDir||'auto']),adjust:d=>{const o=['auto','left','right'],i=(o.indexOf(this.weatherSetting?.windDir||'auto')+d+3)%3;this.setWeather({windDir:o[i]});},act:()=>{const o=['auto','left','right'],i=(o.indexOf(this.weatherSetting?.windDir||'auto')+1)%3;this.setWeather({windDir:o[i]});this.menu.paint();}},
   {label:'Back',act:()=>this.pauseMenu()}],()=>this.pauseMenu(),{subtitle:'Left / Right to change. Auto uses each stage’s own weather.'});this.menu.i=index;this.menu.paint();}
 // layer 0: behind the fighters (far, smaller, less camera parallax); layer 1: in front of everything (near)
 prepareSmokeTexture(){const gl=this.app.gl;if(!this.smokeTexture){const canvas=document.createElement('canvas');canvas.width=canvas.height=64;const c=canvas.getContext('2d'),g=c.createRadialGradient(32,32,0,32,32,32);g.addColorStop(0,'rgba(255,255,255,.48)');g.addColorStop(.4,'rgba(255,255,255,.28)');g.addColorStop(1,'rgba(255,255,255,0)');c.fillStyle=g;c.fillRect(0,0,64,64);this.smokeTexture=gl.texture(canvas);}}
 // Rift Storm (Ultimate Ladder weather, also in the pause menu's Weather list): blue embers, and the time stream
 // misbehaving. Every REWIND frames time hiccups: the embers freeze, run backwards on cyan trails, then go on. Behind the
 // fighters, faint clock faces drift with their hands running backwards; in front, shards of frozen time tumble and
 // time-ripple rings spread from random points. level 0..3 (the ladder raises it as you climb). Reduce flashing: no
 // rewind trails or ripples, slower everything.
 prepareRiftTextures(){
  if(this.riftTex)return this.riftTex;const gl=this.app.gl,make=(size,paint)=>{const c=document.createElement('canvas');c.width=c.height=size;paint(c.getContext('2d'),size);return gl.texture(c);};
  const glow=(x,blur)=>{x.shadowColor='#fff';x.shadowBlur=blur;x.strokeStyle='#fff';x.fillStyle='#fff';};
  this.riftTex={
   ring:make(256,(x,S)=>{glow(x,14);x.lineWidth=5;x.beginPath();x.arc(S/2,S/2,S/2-20,0,Math.PI*2);x.stroke();x.lineWidth=1.5;x.globalAlpha=.6;x.beginPath();x.arc(S/2,S/2,S/2-34,0,Math.PI*2);x.stroke();}),
   clock:make(256,(x,S)=>{const c=S/2;glow(x,8);x.lineWidth=3;x.beginPath();x.arc(c,c,c-12,0,Math.PI*2);x.stroke();x.lineWidth=1.2;x.beginPath();x.arc(c,c,c-26,0,Math.PI*2);x.stroke();
    for(let i=0;i<60;i++){const a=i/60*Math.PI*2,r0=c-12-(i%5?6:16);x.lineWidth=i%5?1:3;x.beginPath();x.moveTo(c+Math.cos(a)*r0,c+Math.sin(a)*r0);x.lineTo(c+Math.cos(a)*(c-14),c+Math.sin(a)*(c-14));x.stroke();}
    x.beginPath();x.arc(c,c,5,0,Math.PI*2);x.fill();}),
   hand:make(256,(x,S)=>{const c=S/2;glow(x,6);x.lineCap='round';x.lineWidth=5;x.beginPath();x.moveTo(c,c+14);x.lineTo(c,c-70);x.stroke();x.lineWidth=2.5;x.beginPath();x.moveTo(c,c+18);x.lineTo(c,c-104);x.stroke();}),
   shard:make(128,(x,S)=>{const g=x.createLinearGradient(0,0,S,S);g.addColorStop(0,'rgba(255,255,255,.95)');g.addColorStop(.5,'rgba(255,255,255,.35)');g.addColorStop(1,'rgba(255,255,255,.75)');
    x.fillStyle=g;x.shadowColor='#fff';x.shadowBlur=6;x.beginPath();x.moveTo(S*.5,4);x.lineTo(S*.78,S*.42);x.lineTo(S*.6,S-6);x.lineTo(S*.3,S*.7);x.lineTo(S*.22,S*.3);x.closePath();x.fill();
    x.strokeStyle='rgba(255,255,255,.9)';x.lineWidth=1.5;x.stroke();x.beginPath();x.moveTo(S*.5,4);x.lineTo(S*.45,S*.6);x.lineTo(S*.6,S-6);x.stroke();}),
  };
  return this.riftTex;
 }
 drawRift(gl,v,layer,pan,level,state,dt){
  const R=this.prepareRiftTextures(),reduce=!!this.app.reduceFlashing,k=[.6,1,1.5,2.2][level],rnd=Math.random,t=this.t,REWIND=300;
  this.prepareSmokeTexture();gl.mode(true);
  // the hiccup: 0..1 through a rewind (freeze 0..0.2, backwards 0.2..0.8, resume) once every REWIND frames
  const cyc=t%REWIND,span=40+level*15,hic=reduce||cyc>=span?-1:cyc/span,freeze=hic>=0&&hic<.2,back=hic>=.2&&hic<.8,flow=freeze?0:back?-2.6:1;
  const wrap=(x,w)=>((x%w)+w)%w;
  if(!layer){
   // clock faces drifting behind the fighters, hands running backwards (faster in a rewind)
   const clocks=state.clocks||(state.clocks=Array.from({length:4},()=>({x:rnd(),y:.12+rnd()*.45,s:180+rnd()*240,ph:rnd()*6.28,spin:(rnd()<.5?-1:1)*(.0015+rnd()*.002)})));
   for(const c of clocks.slice(0,1+level)){
    c.x+=.00008*dt*(reduce?.4:1);const W=v[2]+500,x=v[0]-250+wrap(c.x*W-pan*.2,W),y=v[1]+c.y*v[3],a=(.16+.06*k)*(.7+.3*Math.sin(t*.015+c.ph))*(back?1.6:1);
    gl.draw(R.clock,x-c.s/2,y-c.s/2,c.s,c.s,{rotation:c.ph+t*c.spin,tint:[.3,.65,1,a],add:true,filter:true});
    const run=(reduce?.3:1)*(back?-.12:-.025);gl.draw(R.hand,x-c.s/2,y-c.s/2,c.s,c.s,{rotation:c.ph+t*run,tint:[.5,.85,1,a*1.4],add:true,filter:true});
   }
  }
  // blue embers (both layers): rise, flicker, freeze and run backwards on trails in a rewind
  const embers=state.layers[layer],n=Math.round((layer?26:48)*k),W2=v[2]+240,wind=this.wind()*(layer?1:.55);
  while(embers.length<n)embers.push({x:rnd(),y:rnd(),ph:rnd()*6.28,sp:.8+rnd()*1.6,r:(layer?7:4.5)*(.7+rnd()*.7)});embers.length=n;
  for(const e of embers){
   const py=e.y;e.y-=e.sp*2.2*flow*dt/v[3]*(reduce?.6:1);e.x+=(wind+Math.sin(e.ph)*.5)*flow*dt/W2;e.ph+=.02*dt*Math.abs(flow);
   if(e.y<-.1){e.y=1.08;e.x=rnd();}if(e.y>1.12){e.y=-.08;e.x=rnd();}
   e.screenX=v[0]-120+wrap(e.x*W2-pan*(layer?1:.35),W2);
   e.screenY=v[1]+e.y*v[3];
   e.life=Math.max(0,Math.min(1,(1.08-e.y)*5,(e.y+.1)*3));
   e.brightness=e.life*(.7+.3*Math.sin(t*.3+e.ph*5));
   if(back){const len=Math.min(90,(e.y-py)*v[3]*6);gl.rect(e.screenX-e.r*.35,e.screenY-len,e.r*.7,len,[.4,.85,1,.35*e.life]);}
  }
  // These sprites blend additively, so submitting each texture together avoids flushing twice per ember.
  for(const e of embers){
   const halo=freeze?[.6,.9,1,.9*e.life]:[.15,.5,1,.8*e.brightness];
   gl.draw(this.smokeTexture,e.screenX-e.r*4,e.screenY-e.r*4,e.r*8,e.r*8,{tint:halo,add:true});
  }
  const core=gl.roundParticle();
  for(const e of embers)gl.draw(core,e.screenX-e.r/2,e.screenY-e.r*.75,e.r,e.r*1.5,{tint:[.65,.9,1,e.brightness],add:true});
  if(layer){
   // shards of frozen time: slow tumbling slivers that stop dead in a freeze and spin back in a rewind
   const shards=state.shards||(state.shards=Array.from({length:8},()=>({x:rnd(),y:.1+rnd()*.7,s:34+rnd()*44,rot:rnd()*6.28,vr:(rnd()-.5)*.02,vx:(rnd()-.5)*.0004,vy:(rnd()-.5)*.0002,ph:rnd()*6.28})));
   for(const s of shards.slice(0,2+level*2)){
    s.rot+=s.vr*flow*dt*(reduce?.4:1);s.x+=s.vx*flow*dt;s.y+=s.vy*flow*dt;if(s.y<.05||s.y>.85)s.vy=-s.vy;
    const W=v[2]+300,x=v[0]-150+wrap(s.x*W-pan*.8,W),y=v[1]+s.y*v[3],a=(.4+.1*k)*(.6+.4*Math.sin(t*.04+s.ph));
    gl.draw(R.shard,x-s.s/2,y-s.s/2,s.s,s.s*1.4,{rotation:s.rot,tint:[.55,.85,1,a],add:true,filter:true});
   }
   // time ripples: rings spreading from random points (one burst per rewind, a few between)
   if(!reduce){const rip=state.ripples||(state.ripples=[]);
    // a burst once per rewind cycle, and a few between; nothing while the clock holds (READY, pauses: dt 0 redraws the
    // same frame, which once spawned a ring every display frame), never more than 10 on screen
    const cycle=Math.floor(t/REWIND),burst=state.burst!==cycle&&cyc<4;if(burst)state.burst=cycle;
    if(dt>0&&rip.length<10&&(burst||rnd()<.0025*(1+level)*dt))rip.push({x:v[0]+rnd()*v[2],y:v[1]+v[3]*(.2+rnd()*.6),age:0,max:180+rnd()*260});
    for(let i=rip.length-1;i>=0;i--){const r=rip[i];r.age+=dt;const p=r.age/80;if(p>=1){rip.splice(i,1);continue;}
     const s=r.max*(.15+p*.85),a=(1-p)*(.5+.12*level);gl.draw(R.ring,r.x-s/2,r.y-s/2,s,s,{tint:[.35,.8,1,a],add:true,filter:true});}}
  }
  gl.mode(false);
 }
 drawWeather(gl,v,layer,pan){
  if(globalThis.KIPerfGuard?.off('weather'))return;   // dropped for the session by the Slowdown Guard (perf-guard.js)
  const {type,level}=this.weather();if(type==='clear'||!v)return;
  const k=[0.4,1,1.8,3][level],rnd=Math.random,key=type+level,state=this.snow&&this.snow.key===key?this.snow:(this.snow={key,layers:[[],[]],t:[]});
  const dt=Math.max(0,Math.min(4,this.t-(state.t[layer]??this.t)));state.t[layer]=this.t;gl.mode(false);
  if(type==='rift'){this.drawRift(gl,v,layer,pan,level,state,dt);return;}
  if(type==='heat'){
   if(!layer){gl.heatRect(...v,this.app.reduceFlashing?0:this.t/60,[1.2,2.8,5,8][level]*(this.app.reduceFlashing?.5:1));return;}
   // Restore the warm veil and gently rising shimmer bands over the refracted backdrop.
   gl.rect(...v,[1,.55,.15,.035*k]);const t=this.app.reduceFlashing?this.t*.35:this.t;
   for(let i=0;i<Math.round(14*k);i++){const y=v[1]+v[3]-((t*.6*(1+i%3)+i*97)%v[3]),x=v[0]+Math.sin(t*.025+i)*30-40,h=4+(i%4)*3;gl.rect(x,y,v[2]+80,h,[1,.9,.7,.025*k]);}
   return;}
  if(type==='smoke'){
   const shadowBlue=this.stageId==='ki2013:shadow-tiger-lair';
   this.prepareSmokeTexture();
   const particles=state.layers[layer],span=v[2]+240,n=Math.round((layer?34:56)*k),wind=this.wind()*(layer?1:.55);
   while(particles.length<n)particles.push({x:rnd(),y:rnd(),phase:rnd()*Math.PI*2,r:30+rnd()*60,speed:.7+rnd()*1.4,ember:particles.length%3===0});particles.length=n;
   for(const f of particles){
    f.x+=(wind+Math.sin(f.phase)*.45)*dt/span;f.y-=f.speed*(f.ember?2.2:.75)*dt/v[3];f.phase+=.012*dt;
    if(f.y<-.12){f.y=1.08;f.x=rnd();}
    const x=v[0]-120+(((f.x*span-pan*(layer?1:.35))%span)+span)%span,y=v[1]+f.y*v[3],life=Math.max(0,Math.min(1,(1.08-f.y)*5,(f.y+.12)*3));
    if(f.ember){const r=layer?4:2.5;gl.draw(this.smokeTexture,x-r*3,y-r*3,r*6,r*6,{tint:shadowBlue?[.12,.4,1,.5*life]:[1,.24,.025,.5*life],add:true});gl.draw(gl.roundParticle(),x,y,r,r*1.5,{tint:shadowBlue?[.3,.68,1,.9*life]:[1,.48,.08,.9*life],add:true});}
    else {const r=f.r*(layer?1.5:1)*(1.5-f.y*.5);gl.draw(this.smokeTexture,x-r/2,y-r/2,r,r,{tint:shadowBlue?[.12,.23,.42,.28*life]:[.32,.34,.38,.28*life],add:false});}
   }
   return;}
  const wind=this.wind()*(layer?1:0.55);
  const flakes=state.layers[layer],n=Math.round((type==='rain'?(layer?60:180):(layer?110:260))*k/1.8),depth=layer?1:0.35,span=v[2]+200;
  while(flakes.length<n)flakes.push({x:rnd(),y:rnd(),r:layer?6+rnd()*6:3+rnd()*3,fall:(layer?2.2:0.9)+rnd()*(layer?1.4:0.6),phase:rnd()*6.28,a:layer?0.85:0.55+rnd()*0.3});flakes.length=n;
  for(const f of flakes){
   f.x+=wind*dt/span*(type==='rain'?1.6:1);
   if(type==='rain'){f.y+=(layer?0.05:0.032)*(0.8+f.fall*0.2)*dt*(0.8+0.2*k);if(f.y>1.02){f.y=-0.05;f.x=rnd();}
    // slanted streak: short steps leaning with the wind
    const x=v[0]-100+(((f.x*span-pan*depth)%span)+span)%span,y=v[1]+f.y*v[3],len=(layer?40:22)*(0.7+0.15*k),lean=wind*len*0.09,steps=4,w2=layer?2.5:1.5;
    for(let j=0;j<steps;j++)gl.rect(x-lean*(1-j/steps),y-len+j*len/steps,w2,len/steps+1,[0.75,0.82,0.95,layer?0.55:0.35]);continue;}
   f.y+=f.fall*dt/v[3]*(0.8+0.15*k);f.phase+=0.03*dt;if(f.y>1.02){f.y=-0.02;f.x=rnd();}
   const x=v[0]-100+(((f.x*span-pan*depth+Math.sin(f.phase)*18)%span)+span)%span,y=v[1]+f.y*v[3];gl.draw(gl.roundParticle(),x-f.r/2,y-f.r/2,f.r,f.r,{tint:[1,1,1,f.a]});}
 }
 // the "swallowed by a hole" floor hole: a black pit with a soft rim (one texture, stretched to the opening's size)
 makeHoleTexture(gl){const c=document.createElement('canvas');c.width=256;c.height=64;const x=c.getContext('2d');x.save();x.translate(128,32);x.scale(1,.25);const r=x.createRadialGradient(0,0,0,0,0,124);r.addColorStop(0,'rgba(0,0,0,1)');r.addColorStop(.72,'rgba(4,2,2,1)');r.addColorStop(.86,'rgba(40,26,18,.85)');r.addColorStop(1,'rgba(0,0,0,0)');x.fillStyle=r;x.beginPath();x.arc(0,0,124,0,Math.PI*2);x.fill();x.restore();return gl.texture(c);}
 releaseTextures(){this.clearVictoryMovie();this.dadAnnouncer?.stop();this.fighterCues?.release();this.teamCueSource?.release();if(this.riftTex){for(const t of Object.values(this.riftTex))this.app.gl.free(t);this.riftTex=null;}for(const model of this.teamAssets?.models||this.fighterModels||[])model?.release();this.fighterModels=[];this.sweets?.release();this.sweets=null;if(this.holeTexture)this.app.gl.free(this.holeTexture);this.holeTexture=null;this.particleColours?.release();if(this.app.tex.budget===this.particleBudgetAfter)this.app.tex.budget=this.particleBudgetBefore;this.app.setPauseTheme?.(this,false,false);this.vsLogo?.stop();this.vsLoading?.remove();for(const a of this.announcers?.values()||[])a.release();this.announcers=new Map();this.announcer=null;this.ringOutRenderer?.release();this.cosmeticGlow=null;if(this.smokeTexture)this.app.gl.free(this.smokeTexture);this.smokeTexture=null;this.disposed=true;for(const t of this.emberCache?.values()||[])if(t)this.app.gl.free(t);this.emberCache=null;this.props?.release();if(this.gameOverMusic)this.app.stopCustom?.();this.menu?.close();this.music?.stop();if(this.app.customPlaying?.('Training'))this.app.stopCustom?.();if(this.dojoTex)this.app.gl.free(this.dojoTex);if(this.dojoFg)this.app.gl.free(this.dojoFg);this.textureLease?.release();this.beams?.release();this.beams=null;for(const palette of this.additivePalettes?.values()||[])this.app.gl.free(palette);this.additivePalettes?.clear();this.stage?.release();this.pendingStage?.release();this.app.perf.el.hidden=true;}
 // post-match win screen: the user's audio/GameOver.ogg (stage music held off) until a rematch or leaving; the
 // original behaviour stays when the file is missing
 stepGameOver(){
  // Video-stage ending crossfades seven audio seconds after KO, even while entering initials.
  if(this.music?.stagePlaylist&&!this.world?.training&&['finish','over','finisher'].includes(this.world?.match.phase)){
   if(this.gameOverTried||this.music.state!=='ending'||!this.music.ctx||this.music.ctx.currentTime-this.music.endingStarted<7)return;
   this.gameOverTried=true;
   if(this.app.playCustom?.('GameOver',()=>{this.gameOverMusic=false;},{fade:3})){
    this.gameOverMusic=true;this.music.fadeOut(3);if(this.audio)this.audio.musicMuted=true;
    for(const player of KIDCS.players)if(player.remaining?.(0)===Infinity)player.stopChannel(0);
   }
   return;
  }

  // post-match win screen: the stage-ending clip (music.tick plays it at finish / over) plays out and the user's
  // audio/GameOver.ogg fades in over its last 3 s; it waits up to a second for the clip to load and report its length,
  // else fades in over 2 s. Stops on rematch / leaving; the original behaviour stays when the file is missing.
  const over=!!this.world&&!this.world.training&&this.world.match.phase==='over';
  if(!over){if(this.gameOverMusic)this.app.stopCustom?.();this.gameOverMusic=false;if(this.audio)this.audio.musicMuted=false;this.gameOverTried=false;this.gameOverWait=0;return;}
  if(this.gameOverTried)return;
  const left=this.music?.player?.remaining?.(0)||0,ending=left>0&&left<60;
  if(!ending&&++this.gameOverWait<60)return;
  this.gameOverTried=true;
  if(this.app.playCustom?.('GameOver',()=>{this.gameOverMusic=false;},ending?{delay:Math.max(0,left-3),fade:Math.min(3,left)}:{fade:2})){
   // Looping tracks never run out (the humiliation dance music is a fighter-script command, often on the other
   // game's player): stop every looping music channel as GameOver starts and keep scripts from restarting one.
   this.gameOverMusic=true;if(!ending)this.music?.stop();this.audio.musicMuted=true;
   for(const player of KIDCS.players)if(player.remaining?.(0)===Infinity)player.stopChannel(0);
  }
 }
 // stage props: reset with the match (world clock restarts), frozen with the fight, sounds to the audio queue
 stepProps(){
  const props=this.props;if(!props||!this.actors||!this.world){if(this.drawOrder?.requests)this.drawOrder.requests.length=0;return;}
  if(this.world.t<this.propsClock){props.reset();if(this.stage&&this.stage.definition!==props.baseDefinition&&this.stage.definition.id===props.baseDefinition.id){this.stage.definition=props.baseDefinition;this.world.options.arena=props.baseDefinition.camera;}}
  this.propsClock=this.world.t;
  if(this.world.match.paused||(!this.world.training&&this.world.match.freeze))return;
  const view=this.stage?.view?.(this.actors);this.audio.enqueue(props.step(this.actors,{view,count:this.world.t*33333,hitboxes:this.world.pool,deferWeather:true,drawRequests:this.drawOrder.requests.splice(0)}),this.t);
  // a broken castle wall / helipad barrel opens the camera range for the rest of the match (same origin)
  const opened=props.arena?.();if(opened&&this.stage&&!props.custom){this.stage.definition=opened;this.world.options.arena=opened.camera;}
  this.propShake=(props.shakeOffset?.()||0)*4.5;
 }
 random(){return this.world.random();}
 context(i){return this.world.context(i);}
 reset(i){this.world.recordsInvalid=true;this.tools?.clear(i);this.projectiles.clear();this.world.resetActor(i,{position:(i?25:-25)*256});this.stage?.reset(this.actors,this.t);this.audio.clear();}
 runMove(i,id){if(!this.actors)return;this.world.recordsInvalid=true;this.tools?.clear(i);try{this.world.runMove(i,id);this.panels[i].input.value=id;}catch(error){this.errors[i]=String(error.message||error);}}
 // The result (records, PLAYER # WINS menu, pause) waits for the announcer's "Ultra Combo" / "Ultimate Combo" call:
 // while it is due (combo HUD voiceAt, at most 72 frames ahead), queued (the audio queue's 30 frames), loading or
 // still sounding (DCS playing()). 10 s after it was queued the hold lets go regardless (a suspended or failed player).
 resultReady(w){
  const movieDone=this.victoryMovie?.scene===w.sceneState&&this.victoryMovie.done;
  const spec=this.victoryMovieSpec(w);
  if(spec&&!movieDone)return false;
  if(!this.netplay&&(!KINativeVictory.ready(w)||this.finisherVoiceHeld()))return false;
  if(this.replay)return true;
  const result=this.resultPresentation;
  return result?.scene===w.sceneState&&(result.skip||performance.now()-(movieDone?this.victoryMovie.endedAt:result.at)>=1000);
 }
 beginResultCallout(w,play=true){
  if(this.resultPresentation?.scene===w.sceneState)return this.resultPresentation;
  const kind=play?KINativeVictory.callout(w):null;
  const result=this.resultPresentation={scene:w.sceneState,kind,at:performance.now(),skip:false};
  if(kind){this.audio.enqueue([{kind:'sound',game:1,id:KINativeVictory.VOICE[kind],category:'announcer'}],this.t);this.audio.flush(this.t);}
  return result;
 }
 stepPerfectCallout(w){
  const result=this.resultPresentation;
  if(result?.scene!==w.sceneState||result.skip||result.perfectPlayed||!w.sceneState.victory?.perfect||performance.now()-result.at<1400)return;
  result.perfectPlayed=true;
  this.audio.enqueue([{kind:'sound',game:1,id:KINativeVictory.VOICE.perfect,category:'announcer'}],this.t);this.audio.flush(this.t);
 }
 updateMatchHUDMotion(w,forceExit=false){
  if(this.matchHUDScene!==w.sceneState){this.matchHUDScene=w.sceneState;this.matchHUDExitAt=null;}
  const m=w.match,pose=w.sceneState.victory;
  const winner=m.winner??(pose?.early?w.sceneState.finisherWinner:null);
  const winners=winner==null?[0,1]:[winner];
  if(!w.training&&!this.teamContinues(w)&&(forceExit||(['finisher','finish','over'].includes(m.phase)&&winners.every(i=>pose?.completed?.[i]!=null))))this.matchHUDExitAt??=performance.now();
  const intro=m.phase==='intro'?Math.max(0,Math.min(1,(m.options.introFrames-m.wait)/24)):1;
  const exit=this.matchHUDExitAt==null?0:Math.min(1,(performance.now()-this.matchHUDExitAt)/320);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scale=w.training?1:reduced?Number(!exit):(1-exit)*(1-Math.pow(1-intro,3));
  this.root.style.setProperty('--nt-match-hud-scale',String(scale));
  this.root.style.setProperty('--nt-match-hud-exit',(reduced?0:-65*exit)+'px');
  return reduced||exit>=1;
 }
 victoryMovieSpec(w){
  if(this.netplay?.spectating||this.replay||w.training||w.match.winner==null||this.teamContinues(w))return null;
  const death=this.ladderMatch&&w.match.winner===0&&KIUltimateLadderUI.bossDeath(this.app.ladderRun?.current);
  if(death)return {game:death[0],spec:death[1],bossDeath:true};
  const ch=this.pick[w.match.winner]?.char;
  if(!ch||ch.ultimateOnly||ch.standalone)return null;
  if(ch.game===1){const slot=KIMetaProfile.SLOT_TYPES[1].indexOf(ch.type)+1;return slot?{game:1,spec:{part:'clips',clips:[slot-1]}}:null;}
  const movie=[null,3,14,6,5,4,0,7,8,2,9,10][ch.type];
  return movie==null?null:{game:2,spec:{part:'movie',movie}};
 }
 clearVictoryMovie(){this.victoryMovie?.player.releaseTextures();this.victoryMovie=null;this.resultPresentation=null;}
 stepVictoryMovie(pads){
  const w=this.world,start=(pads[0]|pads[1])&KIInput.BTN.Start,pressed=start&&!this.victoryMovieStart;
  this.victoryMovieStart=start;
  if(this.victoryMovie&&this.victoryMovie.scene!==w.sceneState)this.clearVictoryMovie();
  if(w.match.phase!=='over'||(!this.netplay&&(!KINativeVictory.ready(w)||this.finisherVoiceHeld())))return false;
  if(this.teamContinues(w))return false;
  if(this.replay){this.beginResultCallout(w);return false;}
  const spec=this.victoryMovieSpec(w);
  const hudAway=this.updateMatchHUDMotion(w,true);
  if(!spec){if(hudAway||pressed){const result=this.beginResultCallout(w);if(pressed)result.skip=true;}return false;}
  if(!this.victoryMovie){
   const view={scene:w.sceneState,done:false,startedAt:performance.now(),frames:0};
   const a={gl:this.app.gl,ui:document.createElement('div'),sfxStop(){},sfxReady:this.app.movieSfxReady};
   const player=view.player=new KIEnding(a,spec.game,spec.spec,()=>{},'victory');
   player.finish=()=>{if(view.done)return;view.done=true;view.endedAt=performance.now();player.dcs?.stopAll();this.beginResultCallout(w);};
   this.victoryMovie=view;
  }
  const view=this.victoryMovie,p=view.player;
  if(view.done){if(pressed)this.beginResultCallout(w).skip=true;return false;}
  if(pressed||p.failed||performance.now()-view.startedAt>20000){
   if(pressed)this.beginResultCallout(w,false).skip=true;
   p.finish();this.previousStart=start;this.previousStartPads=pads.map(word=>word&KIInput.BTN.Start);
   return false;
  }
  if(hudAway){p.step([0,0]);view.canDraw=!!p.loaded;}
  this.updateHUD();return true;
 }
 finisherVoiceHeld(){
  if(this.world?.training)return false;
  if((this.comboHUD||[]).some(c=>c.voiceAt&&(c.voice===10||c.voice==='ultimate')&&this.t<=c.voiceAt+30))return true;
  const v=this.finisherVoice;if(!v||v.world!==this.world||this.t<v.at||this.t-v.at>600)return false;
  if(v.custom)return !!this.dadAnnouncer?.busy;
  const sounding=!!this.app.sfx?.(v.game)?.playing?.(v.id);if(sounding)v.seen=true;
  return sounding||(!v.seen&&this.t-v.at<=31);
 }
 playComboVoice(rank,voice){
  const world=this.world, finisher=rank===10||rank==='FINAL WARNING';
  const original=()=>{
   if(this.disposed||this.world!==world)return;
   this.audio.enqueue([voice],this.t);
   if(finisher)this.finisherVoice={game:voice.game,id:voice.id,at:this.t,world};
  };
  if(this.dadAnnouncer?.play(rank,original)){
   if(finisher)this.finisherVoice={custom:true,at:this.t,world};
  }else original();
 }
 // The match could not load (this.loadError): say so (narrator / screen reader), with how to send a bug report and how
 // to leave. Start, B (pad), Back or Esc returns to the main menu (online: the room's Leave button).
 loadFailed(){
  const blitz=this.blitzEntry;this.blitzEntry=null;try{blitz?.close();blitz?.remove();}catch{}   // its timer and voice stop too
  const report='To send a bug report, hold X, Y, A, B, LB, LT, RB and RT together for one second, or press Control, Shift and B on the keyboard.';
  const leave=this.netplay?'':'Press Start, B or Escape to go back to the main menu.';
  const alert=this.root.querySelector('.nt-alert');if(alert){alert.textContent=this.loadError+'\n'+report+(leave?' '+leave:'');alert.style.whiteSpace='pre-line';}
  const N=globalThis.KINarrator;if(N){N.release?.('blitz');N.say(['The match failed to load.',this.loadError,report,leave]);}
 }
 leaveFailedLoad(){if(this.app.screen!==this)return;this.app.toMainMenu();}
 pause(side=0){if(this.loadError&&!this.netplay){this.leaveFailedLoad();return;}const page=this.netplay?.menu||this.menu;if(page?.nerdStats){page.cancel();return;}if(this.netplay)return;if(this.replay){KIReplays.leave(this);return;}   // online: the room's Leave button (Esc must not drop the match)
if(!this.world||!this.loadingComplete||this.stageLoading||this.recordEntry||this.vsLoading)return;if(!this.world.training&&['finish','over'].includes(this.world.match.phase)&&!this.resultReady(this.world))return;if(this.world.match.phase==='over'&&this.world.sceneState.recordsChecked){this.matchOptions();return;}if(!this.world.match.paused)this.pauseSide=side;this.world.match.paused=!this.world.match.paused;this.syncPause();}
 // Workbook unlock progress (meta-profile.js) for each human fighter of a finished native match: wins / streaks,
 // finishers performed (+1E move at finisher start) and the victory level the KI1 rules give (native-victory.js).
 recordUnlocks(){
  const w=this.world,s=w.sceneState,m=w.match,meta=this.app.metaProfile;if(!meta)return;
  for(let i=0;i<2;i++){
   const ch=this.pick?.[i]?.char;if(!ch||ch.ultimateOnly||w.actors[i]?.customFighter||w.players?.[i]?.cpu)continue;
   const g=ch.game,t=ch.type,won=m.winner===i,ultimate=s.ultimateCombo?.side===i;
   meta.recordMatch(g,t,{win:won,loss:m.winner!==null&&!won});
   for(const f of s.finisherMoves||[])if(f.side===i)meta.recordFinisher(g,t,f.kind===5?'humiliation':ultimate?'ultimate':'noMercy',f.kind===5||ultimate?undefined:f.move);
   if(!won)continue;
   if(s.ultra)meta.recordFinisher(g,t,'ultra');
   if(m.reason==='ring-out')meta.recordFinisher(g,t,'knockOff');
   const flawless=!w.actors[i].read(0x8F),ringOut=m.reason==='ring-out';
   if(s.ultra||ringOut||(flawless&&!['timeout','no-mercy','humiliation'].includes(m.reason)))meta.recordVictory(g,t,2);
   else if(m.reason==='no-mercy'||m.reason==='humiliation')meta.recordVictory(g,t,1);
  }
 }
 stepRecords(){
  const w=this.world,s=w.sceneState;
  if(this.replay)return;
  if(!w.training&&w.match.phase==='over'&&this.resultReady(w))globalThis.KIReplays?.finish(this);
  if(w.training||w.match.phase!=='over'||!this.resultReady(w)||s.recordsChecked||this.recordEntry)return;
  if(!s.statsCounted&&!w.recordsInvalid){s.statsCounted=true;globalThis.KIUltimateStats?.record(w,this.pick);this.recordUnlocks();}   // Records > Ultimate
  s.recordsChecked=true;const result=KINativeRecords.snapshot(w,this.pick);if(!result){this.matchOptions();return;}
  this.recordsSession||=new KINativeRecords.Session();this.recordEntry=true;w.match.paused=true;
  this.showMenu('Cabinet Records',[{label:'Checking records…',disabled:true}],null,{cls:'nt-record-entry'});
  const finish=()=>{this.menu?.close();this.menu=null;this.recordEntry=false;if(this.disposed)return;this.suppressUntilRelease=true;this.matchOptions();};
  this.recordsSession.merge(result).then(candidates=>{
   if(this.disposed||!candidates.length){finish();return;}
   // Two players: both enter at the same time, each on their own half with their own pad, and each goes on to their
   // match vote as soon as they are done (a player with no record votes straight away). Otherwise one queue on the
   // shared pads, then the match menu. Commits run one at a time (both can write the same game's board).
   const split=this.twoHumans(),lanes=split?[0,1].map(side=>({side,queue:candidates.filter(c=>c.side===side)})):[{side:null,queue:candidates}];
   let commits=Promise.resolve();
   const board=split?this.voteMenus(lanes):null;
   const run=lane=>{
    lane.entry?.close();const candidate=lane.queue.shift();
    if(!candidate){lane.entry=null;lane.over=true;if(!lanes.every(l=>l.over))board?.open(lane.side);else if(board){this.recordEntry=false;this.suppressUntilRelease=true;board.open(lane.side);}else finish();return;}
    lane.entry=new KIInitialsEntry(this.root,candidate,{split,save:name=>{commits=commits.then(()=>this.recordsSession.commit(candidate,name)).then(()=>run(lane),error=>{this.errors[candidate.side]='Records: '+error.message;lane.queue.length=0;run(lane);});}});
    this.app.playEffect?.('StatsLand');
   };
   this.menu?.close();
   this.menu=board||{lanes,step:pads=>lanes.forEach(l=>l.entry?.step(pads)),close:()=>lanes.forEach(l=>{l.entry?.close();l.entry=null;}),paint(){},get el(){return lanes.find(l=>l.entry)?.entry.el||null;}};
   lanes.forEach(run);
  }).catch(error=>{this.errors[0]='Records: '+error.message;finish();});
 }
 // One rule for whether stage music is paused: the pause menu pauses it; the post-match menu, records entry and the
 // finish / finisher phases do not (the ending track plays on). step and draw both use it: two different rules made
 // the ending track stop and restart every frame on the post-match screen.
 musicPaused(){return !!this.world?.match.paused&&!this.recordEntry&&!['finish','over','finisher'].includes(this.world?.match.phase);}
 syncPauseAudio(){
  if(!this.loadingComplete||this.disposed)return;
  const paused=this.musicPaused();
  this.music?.setPaused?.(paused);
  this.app.setPauseTheme?.(this,paused,!!this.customMusic);
 }
 syncPause(){this.syncPauseAudio();const paused=!!this.world?.match.paused;if(!paused&&this.menu)this.suppressUntilRelease=true;this.root.querySelector('.nt-footer').hidden=true;this.root.querySelector('[data-action="open-pause"]').hidden=paused;this.menu?.close();this.menu=null;if(paused)this.pauseMenu();}
 showMenu(title,items,back,opts={}){this.menu?.close();this.pausePage=null;if(!back&&/\bnt-match-options\b/.test(opts.cls||''))items=KINerdStats.add(items,this);this.menu=new KIMenu(this.root,title,items,{onCancel:back,pauseSide:back&&this.world?.match.paused?(this.pauseSide??0):undefined,...opts});}
 resume(){this.world.match.paused=false;this.syncPause();}
 // Pause menu in pages (L1 / R1 or Left / Right on a page title turn pages): 1 match, 2 CPU / training, 3 stage,
 // 4 fighters.
 // Both fighters played by people (versus, no ladder): the post-match screens split per player.
 twoHumans(){return this.app.mode==='versus'&&!this.ladderMatch&&!this.world?.training&&!!this.pick?.[0]&&!!this.pick?.[1]&&!this.pick[0].cpu&&!this.pick[1].cpu;}
 // Two-player match complete: one menu per player on their own half, each driven by that player's pad only. A
 // side opens once that player is done with their initials (lanes[side].entry, if any, runs there until then).
 // Nothing happens until both have voted. Player 1 Exit: the main menu. Player 2 Exit alone: player 1 goes to the
 // character select with player 2 as the CPU there (to join again with Start). Otherwise Character Select beats
 // Rematch (a rematch needs both), and player 2 stays joined. Back takes a vote back while the other
 // player has not voted yet.
 voteMenus(lanes=[]){
  const votes=[null,null],menus=[null,null],acts={rematch:()=>this.rematch(),select:()=>this.toSelectFromEnd(),exit:()=>this.app.toMainMenu()};
  const names={rematch:'Rematch',select:'Character Select',exit:'Exit To Main Menu'};
  const note=s=>{const o=1-s,who='PLAYER '+(o+1);return votes[s]?'WAITING FOR '+who+' · BACK TO CHANGE':!menus[o]?who+' IS ENTERING INITIALS':votes[o]?who+' VOTED '+names[votes[o]].toUpperCase():'BOTH PLAYERS PICK REMATCH TO PLAY AGAIN';};
  const refresh=()=>menus.forEach((m,s)=>{if(!m)return;m.paint();m.el.querySelector('.mt').textContent='Player '+(s+1)+' · '+(votes[s]?names[votes[s]]:'Match Complete');m.el.classList.toggle('nt-voted',!!votes[s]);m.el.querySelector('.menu-subtitle').textContent=note(s);});
  const vote=(s,v)=>{
   if(votes[s])return;votes[s]=v;refresh();if(!votes[1-s])return;
   board.close();this.menu=null;
   if(votes[0]==='exit'){acts.exit();return;}   // the select screen always has player 1 in: player 1 leaving ends it
   if(votes[0]==='rematch'&&votes[1]==='rematch'){acts.rematch();return;}
   this.app.keepP2Joined=votes[1]!=='exit';acts.select();
  };
  const board={
   menus,lanes,
   get el(){return menus.find(Boolean)?.el||lanes.find(l=>l?.entry)?.entry.el||null;},
   open:s=>{
    if(menus[s])return;
    this.stopNoMercyAudio();
    menus[s]=new KIMenu(this.root,'',[
     {label:'Rematch',act:()=>vote(s,'rematch')},
     {label:'Character Select',act:()=>vote(s,'select')},
     {label:'Exit To Main Menu',act:()=>vote(s,'exit')},
     // one page for both players, so not while the other one is still entering initials
     ...KINerdStats.add([],this).map(it=>({label:()=>it.label+(lanes[1-s]?.entry?' (After Initials)':''),act:()=>{if(!lanes[1-s]?.entry&&!votes[s])it.act();}}))
    ],{cls:'nt-match-options nt-half nt-half-'+s,subtitle:' ',onCancel:()=>{if(votes[s]&&!votes[1-s]){votes[s]=null;refresh();}},quietBack:false});
    menus[s].el.querySelector('.mbox').insertAdjacentHTML('afterbegin','<div class="mt"></div>');refresh();
   },
   step:pads=>[0,1].forEach(s=>{const entry=lanes[s]?.entry;if(entry)entry.step([pads[s],0]);else menus[s]?.step([votes[s]?pads[s]&~(KIInput.BTN.Up|KIInput.BTN.Down):pads[s],0]);}),
   close:()=>{menus.forEach(m=>m?.close());lanes.forEach(l=>{l?.entry?.close();if(l)l.entry=null;});},
   paint:()=>menus.forEach(m=>m?.paint())
  };
  this.pausePage=null;return board;
 }
 // Character Select straight from the end-of-fight menu: arms the Announcer secret when a human won with an Ultra (js/ui/announcer-secret.js)
 toSelectFromEnd(){globalThis.KIAnnouncerSecret?.arm(KIAnnouncerSecret.earned(this));this.app.toSelect();}
 rematch(){
  this.recordEntry=false;this.postFightStart=null;
  const team=this.pick.teamElimination;
  if(team&&!this.netplay){team.reset();this.switchTeamFighters(team.pick(this.stageId));return;}
  this.root.querySelector('[data-action=reset]').click();
 }
 stopNoMercyAudio(){
  if(this.world?.match.phase==='over'&&this.world.match.reason==='no-mercy')this.audio?.stopResultLoops();
 }
 matchOptions(){
  if(this.disposed)return;this.stopNoMercyAudio();if(this.ladderMatch){KIUltimateLadderUI.matchOver(this);return;}this.world.match.paused=true;
  if(this.pick.teamElimination&&this.app.teamElimination){
   const team=this.app.teamElimination,stage=this.stageId;
   this.teamRemaining??=team.complete(this.world.match.winner,this.actors);
   const next=()=>{
    const pick=team.pick(stage);pick.toneStage=this.pick.toneStage;pick.weather=this.pick.weather;
    this.switchTeamFighters(pick);
   };
   this.showMenu(team.winner===null?'Team Draw':'Player '+(team.winner+1)+' Wins Team Elimination',[
    {label:'Rematch Teams',act:()=>{team.reset();next();}},
    {label:'Choose Teams',act:()=>this.app.startMode('versus',{engine:'ultimate',teamSize:team.size})},
    {label:'Exit To Main Menu',act:()=>this.app.toMainMenu()}
   ],null,{cls:'nt-match-options',subtitle:'Fighters left · P1 '+this.teamRemaining[0]+' / P2 '+this.teamRemaining[1]});
   return;
  }
  if(this.app.mode==='versus'&&this.app.tournament?.live){const t=KITournament.after(this,this.world.match.winner,()=>this.rematch());this.showMenu(t.title,t.items,null,{cls:'nt-match-options'});return;}   // js/ui/tournament.js
  if(this.twoHumans()){this.menu?.close();this.menu=this.voteMenus();this.menu.open(0);this.menu.open(1);return;}
  this.showMenu('Match Complete',[
   {label:'Rematch',act:()=>this.rematch()},
   {label:'Character Select',act:()=>this.toSelectFromEnd()},
   {label:'Exit To Main Menu',act:()=>this.app.toMainMenu()}
  ],null,{cls:'nt-match-options'});
 }
 pauseMenu(page=this.lastPausePage||0){
  const local=!this.netplay&&!this.replay;
  const options=KIOptions.pauseOptions(this,(...args)=>this.showMenu(...args),()=>this.pauseMenu(0),{
   allowSpeed:local,ultimate:local,
   difficulty:local&&!this.ladderMatch&&(this.world.training||this.world.players.some(p=>p.cpu))?(back,show)=>this.pauseDifficulty(back,show):null
  });
  if(this.versusMatch){
   if(this.world.match.phase==='over'){this.matchOptions();return;}
   this.showMenu('Paused',[
    {label:'Resume',act:()=>this.resume()},
    {label:'Command List',act:()=>this.commandList()},
    options,
    {label:'Restart Match',act:()=>this.rematch()},
    ...(this.ladderMatch||this.pick.teamElimination?[]:[{label:'Character Select',act:()=>this.app.toSelect()}]),
    {label:this.ladderMatch?'Quit Ladder':'Exit To Main Menu',act:()=>this.app.toMainMenu()}
   ],()=>this.resume());return;
  }
  const w=this.world,T=w.training,PAGES=['Match','CPU & Training','Training Modifiers','Fighters & Stage','Developer Tools'];
  page=(page%PAGES.length+PAGES.length)%PAGES.length;
  if(page===1)this.recordChoice=w.trainers[1].recording?1:0;
  const presets=[
   ['Breaker Practice',{action:'attack',attack:'combo',style:'long',hits:12}],
   ['Sparring',{action:'cpu'}],
   ['Practice Dummy',{action:'stand'}]
  ];
  const preset=()=>w.trainers[1].drill.preset??2;
  const changePreset=d=>{
   const index=(preset()+d+presets.length)%presets.length,trainer=w.trainers[1];
   trainer.configureDrill({...presets[index][1],preset:index});
   this.trainingControls.querySelector('[data-training=mode]').value=trainer.mode;
   this.menu.paint();
  };
  const state=(label,value)=>label+' - '+(value?'On':'Off');
  const toggle=(field,key)=>{
   const input=this.trainingControls.querySelector('[data-training='+field+']');
   input.checked=!w.trainingOptions[key];input.dispatchEvent(new Event('change'));this.menu.paint();
  };
  const items=[[
   {label:'Resume',act:()=>this.resume()},
   ...(T?[{label:'Getting Started',act:()=>this.gettingStarted()}]:[]),
   {label:'Command List',act:()=>this.commandList()},...(T&&this.practice?[{label:'Clear Practice Move',act:()=>{this.setPractice(null);this.pauseMenu(0);}}]:[]),
   options,
   {label:'Character Select Screen',act:()=>{this.app.nativeTesting=true;this.app.toSelect();}},
   {label:'Exit To Main Menu',act:()=>this.app.toMainMenu()}],
  [{label:'Mode · '+(T?'Training':'Match'),act:()=>this.modeMenu()},
   {label:T?'Reset Position':'Rematch',act:()=>this.root.querySelector('[data-action=reset]').click()},
   ...(T?[{label:()=> 'Training Presets · < '+presets[preset()][0]+' >',adjust:changePreset,act:()=>changePreset(1)}]:[]),
   {label:()=> 'Opponent Behavior · '+optionSource(this.trainingControls.querySelector('[data-training=mode]')?.selectedOptions[0]),disabled:!T,act:()=>this.behaviorMenu()},
   ...(!T?[{label:'Difficulty - '+optionSource(this.trainingControls.querySelector('[data-training=difficulty]')?.selectedOptions[0]),act:()=>this.difficultyMenu()}]:[]),
   // one row for the opponent recording: Left / Right picks Record / Stop / Clear, confirm runs it
   {label:()=>{const c=['Record Input','Stop Recording','Clear Input'];return '< '+c[this.recordChoice|0]+' >'+(w.trainers[1].recording?' · Recording':'');},disabled:!T,
    adjust:d=>{this.recordChoice=(((this.recordChoice|0)+d)%3+3)%3;},
    act:()=>{const c=this.recordChoice|0,rec=w.trainers[1].recording;
     if(c===2){this.root.querySelector('[data-training=clear]').click();this.pauseMenu(1);return;}
     if((c===0&&!rec)||(c===1&&rec))this.root.querySelector('[data-training=record]').click();
     if(w.trainers[1].recording)this.resume();else this.pauseMenu(1);}}],
  [{label:()=>state('Refill Health',w.trainingOptions.refillHealth),disabled:!T,act:()=>toggle('health','refillHealth')},
   {label:()=>state('Infinite Meter',w.trainingOptions.refillMeter),disabled:!T,act:()=>toggle('meter','refillMeter')},
   {label:()=>state('Refill Meter After Combo',w.trainingOptions.refillMeterAfterCombo),disabled:!T,act:()=>toggle('meterafter','refillMeterAfterCombo'),desc:'Your meter fills up again once a combo is over, so each combo still has to fit in one bar, like Killer Instinct (2013) training.'},
   {label:()=> 'Danger / Finisher Test'+(w.trainingOptions.dangerSide!==undefined?' - P'+(w.trainingOptions.dangerSide+1):''),disabled:!T,act:()=>this.dangerMenu()},
   {label:'Ultra Setup',disabled:!T,act:()=>this.trainingControls.querySelector('[data-training=ultra]').click()},
   {label:()=>state('View Input Commands',this.readoutVisible),act:()=>{this.toggleReadout();this.menu.paint();}}],
  [{label:'Player 1 Fighter - '+this.pick[0].char.name.toUpperCase(),act:()=>this.fighterMenu(0)},
   {label:'Player 1 Color - '+this.colorLabel(0),act:()=>this.colorMenu(0)},
   {label:'Player 2 Fighter - '+this.pick[1].char.name.toUpperCase(),act:()=>this.fighterMenu(1)},
   {label:'Player 2 Color - '+this.colorLabel(1),act:()=>this.colorMenu(1)},
   {label:'Stage',act:()=>this.stageMenu()}],
  [...(T?[{label:'Animation Tools',cls:'nt-dev-item',act:()=>this.tools.show()}]:[]),
   ...(this.weatherManual()?[{label:'Weather',cls:'nt-dev-item',act:()=>this.weatherMenu()}]:[]),
   {label:'Stage & Diagnostics',cls:'nt-dev-item',act:()=>this.diagnosticsMenu()},
   ...(this.app.arcadeProfile?.state.hitResolution===false?[]:[{label:()=>state('Hit Resolution',w.combatEnabled),cls:'nt-dev-item',act:()=>{const input=this.root.querySelector('[data-action=hits]');input.checked=!w.combatEnabled;input.dispatchEvent(new Event('change'));this.menu.paint();}}]),
   {label:()=>state('Dev Readout',!this.app.perf.el.hidden),cls:'nt-dev-item',disabled:this.app.metaProfile?.state.hideDev!==false,act:()=>{this.toggleDevReadout();this.menu.paint();}},
   ...(T?[{label:()=>state('Collision Overlay',this.importedCollisionOverlay),cls:'nt-dev-item',act:()=>{this.importedCollisionOverlay=!this.importedCollisionOverlay;this.menu.paint();}}]:[]),
   {label:()=>state('R3 Adds A Pip',this.r3Pips),cls:'nt-dev-item',disabled:!T,act:()=>{this.r3Pips=!this.r3Pips;this.menu.paint();}}]][page];
  this.showMenu('Paused · '+PAGES[page],items,()=>this.resume(),{pauseCategory:PAGES[page],subtitle:'Page '+(page+1)+' / '+PAGES.length});
  this.pausePage=this.lastPausePage=page;
  const pager=this.menu.el.querySelector('.menu-subtitle');
  pager.classList.add('nt-pause-pager');
  for(const [label,delta,description] of [['LT',-1,'Previous pause page'],['RT',1,'Next pause page']]){
   const button=document.createElement('button');button.type='button';button.innerHTML=KIMenu.trigger(label);button.setAttribute('aria-label',description);
   button.onclick=()=>this.turnPausePage(delta);
   if(delta<0)pager.prepend(button);else pager.append(button);
  }
 }
 turnPausePage(delta){
  KIMenu.onMove?.();this.pauseMenu(this.pausePage+delta);
 }
 // what the old footer pill cycled through: the stage and its load state, plus the readout / performance toggle
 diagnosticsMenu(){
  const stage=this.stage?'KI'+this.stage.definition.game+' · '+this.stage.definition.name+this.stageStatus.textContent:this.stageId==='dojo'?'Training Dojo · its own image, no stage frames loaded':'No stage';
  this.showMenu('Stage & Diagnostics',[{label:stage,disabled:true},{label:'Weather · '+this.weather().type+(this.cloudWind?' · wind '+this.wind().toFixed(1)+' px/frame':''),disabled:true},
   {label:'Input Readouts - '+(this.readoutVisible?'On':'Off'),act:()=>{this.toggleReadout();this.diagnosticsMenu();}},{label:'Back',act:()=>this.pauseMenu(4)}],()=>this.pauseMenu(4));
 }
 // fighter colours as the select screen names them (select.js): 6 Silver, 7 Gold need their unlocks; Eyedol has 8 SNES Green
 colorLabel(side){const p=this.pick[side],c=p.char.model?.paletteNames?(p.modelColor??p.color??0):p.char.alternateOutfit&&p.finish===p.char.alternateOutfit.finish?8:p.color|0;return KIRoster.colorName(p.char,c);}
 colorMenu(side){
  const ch=this.pick[side].char,count=KIRoster.colorCount(ch),meta=this.app.metaProfile;
  this.showMenu('Player '+(side+1)+' Color',Array.from({length:count},(_,c)=>{const locked=!ch.model?.paletteNames&&(c===6||c===7)&&!meta?.has(c===6?'silver':'gold'),name=KIRoster.colorName(ch,c);
   return {label:name+(locked?' · Locked':'')+(name===this.colorLabel(side)?' - Current':''),disabled:locked,act:()=>{
    const pick=this.pick.map(p=>({...p}));pick[side]={...pick[side],...(ch.model?.paletteNames?{color:0,modelColor:c}:{color:ch.alternateOutfit?KIRoster.colorBase(ch,c):c}),finish:KIRoster.colorFinish(ch,c)};const carry=this.trainingSettings();this.releaseTextures?.();this.app.nativeTesting=true;this.app.onPicked(pick);   // stay native (Training / Match), never the arcade VS path
   const next=this.app.screen;next.ready?.then(()=>next.applyTrainingSettings?.(carry));}};})
   .concat({label:'Back',act:()=>this.pauseMenu(3)}),()=>this.pauseMenu(3));
 }
 modeMenu(){this.showMenu('Mode',[
  {label:'Training',act:()=>this.training()},
  {label:'Match',act:()=>this.playMatch()},
  {label:'Back',act:()=>this.pauseMenu(1)}
 ],()=>this.pauseMenu(1));}
 cpuMenu(){
  const w=this.world,current=name=>{const select=this.trainingControls.querySelector('[data-training='+name+']');return optionSource(select?.selectedOptions[0]);};
  this.showMenu('CPU Behavior',[
   {label:'Opponent Behavior · '+current('mode'),disabled:!w.training,act:()=>this.behaviorMenu()},
   {label:w.trainers[1].recording?'Stop Recording':'Record Opponent Inputs',disabled:!w.training,act:()=>{this.root.querySelector('[data-training=record]').click();if(w.trainers[1].recording)this.resume();else this.cpuMenu();}},
   {label:'Clear Recording',act:()=>{this.root.querySelector('[data-training=clear]').click();this.cpuMenu();}},
   {label:'Back',act:()=>this.pauseMenu()}
  ],()=>this.pauseMenu());
 }
 // Training settings survive a fighter switch (cleared by the select screen / main menu, which make a new screen)
 trainingSettings(){const q=n=>this.root.querySelector(n);return {mode:q('[data-training=mode]')?.value,difficulty:q('[data-training=difficulty]')?.value,hits:q('[data-action=hits]')?.checked,health:q('[data-training=health]')?.checked,meter:q('[data-training=meter]')?.checked,meterAfter:q('[data-training=meterafter]')?.checked,r3:!!this.r3Pips,music:!!this.customMusic,readout:this.readoutVisible,collisionOverlay:!!this.importedCollisionOverlay,drill:{...this.world.trainers[1].drill},routeSeed:this.world.trainers[1].routeSeed};}
 applyTrainingSettings(c){if(!c||this.disposed)return;const set=(n,key,v)=>{const e=this.root.querySelector(n);if(!e||v===undefined)return;e[key]=v;e.dispatchEvent(new Event('change'));};
  this.importedCollisionOverlay=!!c.collisionOverlay;
  if(c.drill){const trainer=this.world.trainers[1];trainer.drill={...c.drill};trainer.routeSeed=c.routeSeed;}
  set('[data-training=difficulty]','value',c.difficulty);set('[data-training=mode]','value',c.mode);set('[data-action=hits]','checked',c.hits);set('[data-training=health]','checked',c.health);set('[data-training=meter]','checked',c.meter);set('[data-training=meterafter]','checked',c.meterAfter);this.r3Pips=c.r3;if(typeof c.readout==='boolean'&&c.readout!==this.readoutVisible)this.toggleReadout();if(c.music)this.toggleCustomMusic(true);}
 // Custom training music: audio/MX_Dojo.ogg (KI2013Audio.own.Training)
 // Ultra Setup (training): Player 2 on the final bar with 24 health, refill off. It stays armed: once Player 2 is down
 // at 0 (after an Ultra, a No Mercy or plain hits) it sets itself up again, so the player never has to reset (1.0.3,
 // player request). Turning health refill on, or starting the Danger test, ends it.
 ultraSetup(){
  const w=this.world;if(!w?.training)return;
  if(w.trainingOptions.dangerSide!==undefined){KINativeTrainingDanger.disable(w);this.trainingControls.querySelector('[data-training=mode]').value=w.trainers[1].mode;}
  const paused=w.match.paused;w.resetMatch();w.match.paused=paused;w.actors[1].write(0x8F,1,1);w.actors[1].write(0x54,2,24*256);w.trainingOptions.refillHealth=false;w.trainingOptions.ultraSetup=true;this.ultraSetupDown=0;this.ultraSetupHeld=0;
  this.trainingControls.querySelector('[data-training=health]').checked=false;this.stage?.reset(this.actors,this.t);this.syncPause();this.updateHUD();
 }
 stepUltraSetup(){
  const w=this.world,o=w?.trainingOptions;if(!w?.training||!o?.ultraSetup)return;
  if(o.refillHealth||o.dangerSide!==undefined){o.ultraSetup=false;return;}
  const v=w.actors[1],s=w.sceneState;
  if(!v.read(0x8F)||v.read(0x54,2)){this.ultraSetupDown=0;this.ultraSetupHeld=0;return;}
  // Training never ends the round, so after an Ultra the scene stays as the last hit left it: sceneState.ultra stays
  // set and KI2's final-KO slow motion (native-final-ko.js) keeps the game at half speed until a reset. So the wait
  // is for the hits to stop (the combo counter +8D; KINativeBreaker.inCombo stays true on a stale finisher attack), not
  // for the Ultra flag: 2.5 s with no combo running (a finisher scene still holds it
  // off, at most 20 s), then setting up again (resetMatch) also clears the slow motion.
  const busy=w.actors.slice(0,2).some(a=>a.read(0x8D)>=2)||((s.finisher||s.finisherEnding)&&++this.ultraSetupHeld<1200);
  if(busy){this.ultraSetupDown=0;return;}
  if(++this.ultraSetupDown>=150)this.ultraSetup();
 }
 toggleCustomMusic(on=!this.customMusic){
  // gapless loop through the app's custom player (js/main.js playCustom)
  if(on){this.music?.stop();this.customMusic=this.app.playCustom?.('Training',()=>{this.customMusic=false;})!==false;}
  else{if(this.app.customPlaying?.('Training'))this.app.stopCustom();this.customMusic=false;}
 }
 // Training: the command list; picking a move pins it on screen to practise its input
 gettingStarted(){
  const back=()=>this.pauseMenu(0);
  const topics=[
   {label:'Combo Basics',desc:'Start with an opener, follow with an auto-double, then finish with an ender. To extend the route, add a linker and another auto-double before the ender.'},
   {label:'Openers & Auto-Doubles',desc:'Land an opener, then press a compatible attack button once. Your fighter performs the auto-double automatically. The follow-up button depends on the opener and fighter.'},
   {label:'Jump-In Auto-Doubles',desc:'Land a jump-in attack close enough to follow up. As you land, press the compatible grounded attack button to trigger the auto-double. Check Openers & Auto-Doubles in the Command List for your fighter’s jump-in pairings.'},
   {label:'Linkers, Manuals, & Enders',desc:'Use a linker special during the combo to set up another follow-up. A manual is a normal attack you time yourself before the opponent recovers. An ender closes the combo. Check the Command List for your fighter’s linkers, enders and inputs.'},
   {label:'Combo Breakers',desc:'During a breakable hit, press punch and kick of the attack’s strength together. For example, use medium punch and medium kick to break an eligible medium attack. A wrong strength or mistimed attempt can lock out your breaker briefly.'},
   {label:'Shadow Pips & Super Meter',desc:'KI1 fighters usually refill three Shadow Pips with a Combo Breaker and spend them on Shadow Moves. KI2 fighters build Super Meter by landing and taking hits, then spend it on Super Moves. See the Command List for costs and fighters with special rules.'},
   {label:'Throws & Parries',desc:'KI2 fighters can throw and parry in KI2 vs. KI2 matches. Both mechanics are disabled in cross-play between KI1 and KI2 fighters. Check your KI2 fighter’s Command List for inputs.'},
   {label:'Ultra / Ultimate Combos',desc:'When the opponent is low on their final life bar, use an Ultra or Ultimate command during a qualifying combo. An Ultra ends the fight with a long hit sequence. An Ultimate triggers a character-specific finishing move from inside the combo. Check the Command List for the inputs.'},
   {label:'No Mercies / Humiliations',desc:'When the defeated opponent is standing in Danger, enter a No Mercy to perform a character-specific finishing move or a Humiliation to make them dance. Check Finishers in the Command List for the input and spacing, then try Danger / Finisher Test on pause page 3.'}
  ];
  let topic=0;
  const adjust=d=>{topic=(topic+d+topics.length)%topics.length;this.menu.paint();};
  const desc=()=>topics[topic].desc;
  this.showMenu('Getting Started',[
   {label:()=>'< '+topics[topic].label+' >',desc,adjust,act:()=>adjust(1)},
   {label:'Back',desc,act:back}
  ],back,{cls:'nt-getting-started'});
  this.menu.rows[1].before(this.menu.desc);
 }
 // A player whose fighter comes from KI (2013) has that game's controller layout for as long as they play them, unless they
 // kept their own on the select screen (pick.pad2013, ui/select.js). Online, controller 1 is this PC's fighter.
 padSide(controller){return this.netplay?controller?-1:this.netplay.side??0:controller;}
 layout2013(controller){const p=this.pick[this.padSide(controller)];return !this.replay&&!!p&&!p.cpu&&p.pad2013!==false&&KIRoster.gameTag(p.char)==='KI3';}
 breaker2013(controller){const actor=this.world?.actors[this.padSide(controller)];return !this.cameraStick&&!!actor&&!!(actor.read(0x2C)&16);}
 easyReachFighter(side){
  if(this.netplay){if(!this.netplayAssists())return null;side=this.padSide(side);}   // online: controller 1 is this PC's fighter
  if(this.replay||this.pick[side]?.cpu)return null;
  const actor=this.world?.actors[side];return actor?.customFighter?null:actor?.definition;
 }
 commandList(back=()=>this.pauseMenu()){
  this.menu?.close();
  const fighters=this.pick.map((p,i)=>{
   const pack=this.world.actors[i].customFighter;
   return pack?{...p.char,commands:{sections:KINativeCustomFighter.commandSections(pack)}}:p.char;
  });
  this.menu=new KICmdList(this.app.ui,fighters,{pauseSide:this.pauseSide,onCancel:()=>{this.menu.close();this.menu=null;back();},
   shortcuts:this.netplay||this.replay?null:{input:this.app.input,definition:side=>this.world.actors[side]?.definition},
   pinned:this.practice,onPick:this.versusMatch?null:practice=>{this.setPractice(practice);this.menu.close();this.menu=null;this.resume();}});
 }
 setPractice(p){
  this.practice=p;
  if(!p){this.practiceEl?.remove();this.practiceEl=null;return;}
  if(!this.practiceEl){this.practiceEl=document.createElement('div');this.practiceEl.className='nt-practice';this.root.appendChild(this.practiceEl);}
  this.practiceEl.innerHTML='<span class="np-who"></span><span class="np-name"></span><span class="np-input">'+KIMoveIcons.render(p.move.input)+'</span>';
  this.practiceEl.querySelector('.np-who').textContent=p.ch.name.toUpperCase();
  this.practiceEl.querySelector('.np-name').textContent=p.move.name.toUpperCase();
 }
 dangerMenu(){
  const w=this.world;if(!w?.training)return;
  const begin=side=>{if(!KINativeTrainingDanger.enable(w,side))return;this.stage?.reset(this.actors,this.t);this.audio.clear();this.trainingControls.querySelector('[data-training=health]').checked=false;this.trainingControls.querySelector('[data-training=mode]').value='manual';this.tools?.clear();this.updateHUD();this.resume();};
  this.showMenu('Danger / Finisher Test',[
   ...[1,0].map(side=>({label:'Put Player '+(side+1)+' in Danger'+(w.actors[side].definition.type===11?' - Boss immune':''),disabled:w.actors[side].definition.type===11,act:()=>begin(side)})),
   {label:'Hold Danger Window - '+(w.trainingOptions.dangerHold!==false?'On':'Off'),act:()=>{w.trainingOptions.dangerHold=w.trainingOptions.dangerHold===false;this.dangerMenu();}},
   {label:'Stop Danger Test',disabled:w.trainingOptions.dangerSide===undefined,act:()=>{KINativeTrainingDanger.disable(w);this.trainingControls.querySelector('[data-training=health]').checked=w.trainingOptions.refillHealth;this.trainingControls.querySelector('[data-training=mode]').value=w.trainers[1].mode;this.stage?.reset(this.actors,this.t);this.audio.clear();this.updateHUD();this.resume();}},
   {label:'Back',act:()=>this.pauseMenu(2)}
  ],()=>this.pauseMenu(2),{subtitle:'Practice No Mercy / Humiliation inputs. The selected player starts on their final bar in Danger; the other keeps a full first bar. Training resets and rearms after a finisher. Hold keeps the window open until you finish them.'});
 }
 // Change fighters without the select screen: same mode, other side and colours kept
 fighterMenu(side){
  this.showMenu('Player '+(side+1)+' Fighter',KIRoster.cast.map(ch=>({label:KIRoster.gameTag(ch)+' · '+ch.name.toUpperCase()+(ch===this.pick[side].char?' - Current':ch.boss&&!this.app.metaProfile?.has('boss:'+ch.game)?' · Locked':''),disabled:ch!==this.pick[side].char&&ch.boss&&!this.app.metaProfile?.has('boss:'+ch.game),act:()=>{
   const pick=this.pick.map(p=>({...p}));pick[side]={...pick[side],char:ch,color:ch.defaultColor||0};const carry=this.trainingSettings();this.releaseTextures?.();this.app.nativeTesting=true;this.app.onPicked(pick);   // stay native (Training / Match), never the arcade VS path
   const next=this.app.screen;next.ready?.then(()=>next.applyTrainingSettings?.(carry));
  }})).concat({label:'Back',act:()=>this.pauseMenu()}),()=>this.pauseMenu());
 }
 behaviorMenu(){
  const world=this.world,trainer=world.trainers[1],select=this.trainingControls.querySelector('[data-training=mode]');
  const difficulty=this.trainingControls.querySelector('[data-training=difficulty]'),back=()=>this.pauseMenu(1);
  const sameKI2=world.actors.slice(0,2).every(actor=>actor.definition.game===2);
  const action=()=>trainer.mode==='manual'?'manual':trainer.mode==='recording'?'recording':'cpu';
  const apply=changes=>{
   trainer.configureDrill(changes);
   select.value=trainer.mode;
  };
  const setDrill=changes=>{
   if(action()==='cpu')apply(changes);else Object.assign(trainer.drill,changes);
  };
  const cycle=(label,choices,get,set)=>{
   const index=()=>Math.max(0,choices.findIndex(([value])=>value===get()));
   const adjust=d=>{set(choices[(index()+d+choices.length)%choices.length][0]);this.menu.paint();};
   return {label:()=>label+' · < '+choices[index()][1]+' >',adjust,act:()=>adjust(1)};
  };
  const attacks=[['normal','Normal'],['command','Command Attacks'],['special','Special Attacks'],['projectile','Projectiles'],['combo','Combos']];
  const actions=[['stand','Dummy'],['attack','Attack'],['block','Block'],['savant','Breaker Savant'],...(sameKI2?[['parry','Parry God']]:[]),['cpu','Fight']];
  const drill=key=>trainer.drill[key];
  const items=[
   cycle('Opponent Action',[['manual','Player 2'],['cpu','CPU'],['recording','Recording']],action,value=>{
    if(value==='cpu')apply({action:trainer.drill.action==='parry'&&!sameKI2?'stand':trainer.drill.action});
    else{trainer.configure(value);select.value=value;}
   }),
   cycle('CPU Action',actions,()=>drill('action'),value=>setDrill({action:value})),
   cycle('Fight Difficulty',Array.from(difficulty.options,option=>[option.value,optionSource(option)]),()=>difficulty.value,value=>{
    difficulty.value=value;world.trainingCPUs[1]=new KINativeAI.CPU(Number(value));
   }),
   cycle('Block Type',[['guard-high','High'],['guard-low','Low'],['guard','All']],()=>drill('block'),value=>setDrill({block:value})),
   cycle('Attack Type',attacks,()=>drill('attack'),value=>{setDrill({attack:value});this.behaviorMenu();this.menu.i=4;this.menu.paint();}),
   ...(drill('attack')==='normal'?[cycle('Normal Attack',[[16,'MK'],[4,'FP'],[32,'FK'],[2,'MP'],[8,'QK'],[1,'QP']],()=>drill('normal'),value=>setDrill({normal:value}))]:[]),
   ...(this.app.metaProfile?.state.hideDev===false?[
    {...cycle('Combo Type',[['heavy','Heavy Triple'],['medium','Medium Autodouble'],['long','Show Me No Mercy']],()=>drill('style'),value=>setDrill(value==='long'?{style:value,hits:12}:{style:value})),cls:'nt-dev-item'},
    {...cycle('Hits To Attempt',Array.from({length:10},(_,i)=>[i+3,i===9?'12+':String(i+3)]),()=>drill('hits'),value=>setDrill({hits:value})),cls:'nt-dev-item'},
   ]:[]),
   {label:'Back',act:back}
  ];
  this.showMenu('Opponent Behavior',items,back,{subtitle:'Left / Right adjusts each setting. Long combo drills vary by fighter. Hits To Attempt sets a target; spacing and the opponent’s response affect the result.'});
 }
 difficultyMenu(){const select=this.trainingControls.querySelector('[data-training=difficulty]');this.showMenu('CPU Difficulty',Array.from(select.options).map(option=>({label:optionSource(option),act:()=>{select.value=option.value;select.dispatchEvent(new Event('change'));if(!this.world.training)this.world.cpus[1]=new KINativeAI.CPU(Number(option.value));this.pauseMenu(1);}})).concat({label:'Back',act:()=>this.pauseMenu(1)}),()=>this.pauseMenu(1));}
 pauseDifficulty(back,show){
  const world=this.world,select=this.trainingControls.querySelector('[data-training=difficulty]');
  const current=world.training?Number(select.value):world.cpus.find(Boolean)?.level;
  const choose=level=>{
   const setCPU=(cpus,side)=>{
    const actor=world.actors[side];
    cpus[side]=new KINativeAI.CPU(level);
    cpus[side].prepare(actor.definition).seedHints(world.hints.get(actor.definition.game));
   };
   if(world.training){select.value=String(level);setCPU(world.trainingCPUs,1);}
   else world.players.forEach((player,side)=>{if(player.cpu){player.difficulty=level;setCPU(world.cpus,side);}});
   back();
  };
  show('CPU Difficulty',Array.from(select.options,option=>{
   const level=Number(option.value);
   return {label:optionSource(option)+(level===current?' · Current':''),act:()=>choose(level)};
  }).concat({label:'Back',act:back}),back);
 }
 // Stage: two columns, KI1 | KI2, rows pairing the stages by character slot - mirror fighters first (Jago, Combo,
 // Spinal, Glacius, Fulgore, Sabrewulf, Orchid), then the fighters that replaced each other (Thunder / Tusk, Cinder /
 // Kim Wu, Riptor / Maya), the bosses, the alternates (Skull Room / Harbour, then KI1's others), the sky stages last.
 // The Training Dojo heads the KI2 column. Picking a stage keeps the current mode (training or match).
 stageMenu(){
  const ROWS=[[10,5],[0,7],[6,12],[3,3],[15,15],[1,0],[7,4],[5,11],[8,8],[12,1],[14,6],[13,10],[2,null],[4,null],[11,null],[9,9]];
  const entry=(game,n)=>{const stage=n===null?null:KINativeStageCatalog.find(x=>x.game===game&&x.n===n);
   return stage?{id:stage.id,label:stage.name,act:()=>this.pickStage(stage.id)}:{label:'',disabled:true};};
  const items=[entry(1,20),{id:'dojo',label:'Training Dojo',act:()=>this.pickStage('dojo')}];   // Eyedol's lava Warehouse Basement | the dojo
  for(const [a,b] of ROWS)items.push(entry(1,a),entry(2,b));
  const listed=new Set(items.map(i=>i.id).filter(Boolean));if(globalThis.KICustomStages)listed.add(KICustomStages.DOJO);
  for(const stage of KINativeStageCatalog)if(!listed.has(stage.id))items.push({id:stage.id,label:'KI'+(stage.displayGame||stage.game)+' · '+stage.name,act:()=>this.pickStage(stage.id)});   // anything new still shows
  items.push({label:'Back',act:()=>this.pauseMenu(3)});if(items.length%2)items.push({label:'',disabled:true});
  this.showMenu('Stage',items,()=>this.pauseMenu(3),{columns:2,cls:'stage-grid',heads:['Killer Instinct','Killer Instinct 2']});
  const at=items.findIndex(i=>i.id===this.stageId);if(at>=0){this.menu.i=at;this.menu.paint();}
 }
 async pickStage(id){if(this.stageLoading)return;try{await this.setStage(id);if(!this.disposed)this.pauseMenu();}catch(error){this.stageStatus.textContent=String(error.message||error);this.pauseMenu();}}
 // Ultimate Taunt (KINativeTaunt). R3 stays the training pip button while that option is on. A Taunt pressed
 // with Select fires on release, unless it was held long enough to toggle the readout instead.
 // L3 (either pad) turns the camera stick on / off: the right stick's x then turns a 3D stage's camera round the fighters
 // (stage.yawOffset, about 2.5 degrees a frame at full tilt). Off, the camera eases back to the arcade's own angle. A
 // finisher's camera lock holds it. While it is on, a tiny camera shows at the bottom centre and Easy Finishers (which
 // read the same stick) are off.
 stepCameraStick(){
  // single player only (vs the CPU, or Training): turning the camera far enough swaps the sides, so with two humans the
  // stick stays off
  const solo=!!this.world?.training||!!this.pick?.some(p=>p?.cpu);
  const gps=this.app.input.players?.()||[],down=gps.some(gp=>gp?.buttons?.[10]?.pressed);
  if(down&&!this.l3Prev&&solo)this.cameraStick=!this.cameraStick;this.l3Prev=down;if(!solo)this.cameraStick=false;
  if(!this.cameraStickIcon){const icon=this.cameraStickIcon=this.root.appendChild(document.createElement('div'));icon.className='nt-camera-stick';
   icon.innerHTML='<svg viewBox="0 0 24 16" width="26" height="17"><rect x="1" y="3" width="16" height="12" rx="2" fill="#fff"/><path d="M17 7l6-3.5v11L17 11z" fill="#fff"/><circle cx="9" cy="9" r="3.2" fill="#222"/></svg>';
   icon.style.cssText='position:absolute;left:50%;bottom:1.2%;transform:translateX(-50%);z-index:8;opacity:.85;pointer-events:none;filter:drop-shadow(0 1px 2px #000);line-height:0';}
  this.cameraStickIcon.style.display=this.cameraStick?'':'none';
  const st=this.stage;if(!(st instanceof KINativeStage3D))return;
  const full=0x6487e,half=0x3243f;let yaw=st.yawOffset|0;
  if(this.cameraStick){if(!this.stageCameraLock&&!this.world?.match?.paused){let x=0;for(const gp of gps){const v=gp?.axes?.[2]||0;if(Math.abs(v)>Math.abs(x))x=v;}if(Math.abs(x)>0.2)yaw+=Math.round(x*0xB00);}}
  else if(yaw){yaw=((yaw%full)+full)%full;if(yaw>half)yaw-=full;yaw-=Math.trunc(yaw/8);if(Math.abs(yaw)<64)yaw=0;}
  st.yawOffset=((yaw%full)+full)%full>half?(((yaw%full)+full)%full)-full:((yaw%full)+full)%full;
 }
 // Blitz health codes, once a frame before the world steps.
 // Resistance (the KI2013 white health): of the damage taken in a combo of two or more hits, WHITE_SHARE is white -
 // recoverable - (a 43% combo: about 20% real, the rest white). A combo finished with a heavy ender (the last attack a
 // Fierce special: breakerAttack kind 'manual', strength 2) cashes the white out; a combo breaker gives it all back at
 // once; any other ending (dropped, lighter ender) leaves it to recover: after 2 s without being hit it refills at a full
 // bar per 12 s. The next combo on you, a lone hit, or a new bar locks in any old white first.
 // Double Edge: both fighters lose a full bar a minute while the fight runs, down to a sliver of the current bar.
 // Ultimate Ladder shadow doppelgangers (pick.siphon, the rival / mirror rung): meeting your parallel self corrupts it,
 // and each clean hit it lands (the victim in hit reaction, +2C bit 10; chip damage on a block does not count) siphons
 // the victim: SIPHON_SHARE of that hit's damage drains away over the next SIPHON_TICKS, into the shadow's own health
 // (to a full bar, 7800), and a KI2 victim's meter (-1FB) loses SIPHON_METER of 192 per hit, which a KI2 shadow takes.
 // The drain never takes the last point of a bar, and stops outside live fighting (finishers, Ultras, paused, round end).
 // Ultimate Ladder shadows finish you like the arcade's best: on your final combo (last bar, at Ultimate-window health:
 // KI1 2000 / KI2 1800, its gate E9) a hit that connects in its combo is followed straight into its Ultimate; once you
 // are dizzy in Danger it performs a No Mercy (never the plain knock-out hit: its AI is held off until it can start).
 // Moves come from the fighter's own input list (KIEasyFinishers.shortcuts) and start through world.runMove.
 stepShadowFinisher(){
  const w=this.world,sc=w.sceneState;if(w.training||w.match.phase!=='fight'||sc.finisher||sc.finisherEnding||sc.ultra||!globalThis.KIEasyFinishers){if(w.match.phase!=='fight')this.shadowFinish=null;return;}if(w.match.paused)return;
  for(let s=0;s<2;s++){if(!this.pick[s]?.siphon||!this.pick[s]?.cpu)continue;
   const shadow=this.actors[s],victim=this.actors[s^1],st=(this.shadowFinish||=[])[s]||(this.shadowFinish[s]={});
   const list=(this.finisherMoves||=new Map()).get(shadow.definition)||KIEasyFinishers.shortcuts(shadow.definition);this.finisherMoves.set(shadow.definition,list);
   const hp=victim.read(0x54,2),danger=!!victim.read(0x8F)&&!hp&&!!victim.read(0xE4),grounded=!(shadow.read(12,4)|0)&&!(shadow.read(0x2C,2)&16);
   if(danger){
    // Danger: hold its AI (no knock-out hit), then the No Mercy as soon as it stands free
    st.hold=true;if(!grounded||!list.fin.length||w.t-(st.mercyAt??-1e9)<150)continue;   // a whiffed No Mercy: another after 2.5 s
    const pick=list.fin[(Math.imul(w.t+1,2654435761)>>>0)%list.fin.length];   // repeatable (replays, rollback), not Math.random
   st.mercyAt=w.t;w.runMove(s,pick.motion.move);continue;}
   st.hold=false;st.mercyAt=undefined;if(!victim.read(0x8F)){st.tried=false;continue;}   // first bar: nothing to finish yet
   const window=hp<=(shadow.definition.game===1?0x2000:0x1800),inCombo=(victim.read(0x2C,2)&16)&&shadow.read(0x8D)>=1;
   if(window&&inCombo&&list.ultimate&&!st.tried){st.tried=true;w.runMove(s,list.ultimate.motion.move);}
   if(!inCombo)st.tried=false;   // a dropped combo: the next one gets its own attempt
  }
 }
 // Ultimate Ladder rival in the Skull Room (pick.skullSecret, js/engine/ultimate-ladder.js): while player 1 stands at the
 // corridor's far left wall - the camera has scrolled as far left as it goes (the drawn camera, not just its target) and
 // player 1 is against the screen's left edge - the skull atop the middle pillar opens glowing red eyes. That background
 // frame is always the same there, so the eyes sit in its sockets. (Held at the screen edge anywhere else does not count.) Player 1's Select while they show calls onSkullSecret (the ladder's new challenger) once;
 // true = the fight is handed over (the step does nothing more).
 stepSkullEyes(pads){
  if(this.skullTaken)return true;
  if(!this.pick[1]?.skullSecret||!this.onSkullSecret||!this.world?.options.arena||this.world.training)return false;
  const w=this.world,p=w.options.arena,a=this.actors[0],b=this.actors[1],sc=w.sceneState;
  const live=w.match.phase==='fight'&&!w.match.paused&&!sc.finisher&&!sc.finisherEnding&&!sc.ultra;
  let edge=false;if(live){const x0=a.read(4,4)|0,x1=b.read(4,4)|0,left=p.min*256-KINativeCamera.origin(p),shown=this.stage?.camera?.center;edge=x0<x1&&Number.isFinite(shown)&&shown*256<=left&&x0-left<=-(p.edge-10)*256;}
  const eyes=this.skullEyes||=(()=>{const e=document.createElement('div');e.className='nt-skull-eyes';e.setAttribute('aria-hidden','true');e.innerHTML='<b></b><b></b>';this.root.appendChild(e);return e;})();
  this.skullEyesLevel=Math.max(0,Math.min(1,(this.skullEyesLevel||0)+(edge?1/50:-1/15)));
  eyes.hidden=!this.skullEyesLevel;eyes.style.opacity=String(this.skullEyesLevel);eyes.classList.toggle('steady',!!this.app.reduceFlashing);
  const select=pads[0]&KIInput.BTN.Select,fresh=select&&!this.skullSelect;this.skullSelect=select;
  if(!fresh||this.skullEyesLevel<.6)return false;
  this.skullTaken=true;w.match.paused=true;eyes.classList.add('taken');this.onSkullSecret();return true;
 }
 // The orbs of a siphon: from the victim's life bar (its fill end) up into the shadow's.
 siphonOrb(from,to){
  const host=this.root,pf=this.panels[from]?.health,pt=this.panels[to]?.health;if(!pf||!pt||!host.animate)return;
  const R=host.getBoundingClientRect(),k=R.width/(host.offsetWidth||1)||1;
  // P1's bar is mirrored (fill anchored at its right end)
  const end=(el,i)=>{const r=el.getBoundingClientRect(),f=Math.max(0,Math.min(1,this.actors[i].read(0x54,2)/0x7800)),x=i===0?r.right-f*r.width:r.left+f*r.width;return [(x-R.left)/k,(r.top+r.height/2-R.top)/k];};
  const [x0,y0]=end(pf,from),[x1,y1]=end(pt,to),dx=x1-x0,dy=y1-y0,dip=50+Math.random()*70,j=(Math.random()-.5)*30;
  const orb=document.createElement('div');orb.className='nt-siphon-orb';orb.style.left=x0+'px';orb.style.top=(y0+j*.3)+'px';host.appendChild(orb);
  const at=(fx,fy,s)=>'translate(-50%,-50%) translate('+fx+'px,'+fy+'px) scale('+s+')';
  orb.animate([{transform:at(0,0,.5),opacity:0},{transform:at(dx*.2+j,dip*.8,1),opacity:1,offset:.2},{transform:at(dx*.55+j,dy*.5+dip,1.15),offset:.55},{transform:at(dx,dy,.4),opacity:.15}],{duration:850+Math.random()*350,easing:'ease-in-out'}).onfinish=()=>orb.remove();
 }
 stepShadowSiphon(){
  const w=this.world;for(let s=0;s<2;s++){if(!this.pick[s]?.siphon)continue;
   const shadow=this.actors[s],victim=this.actors[s^1],st=(this.siphon||=[])[s]||(this.siphon[s]={queue:0,rate:0}),hp=victim.read(0x54,2),bar=victim.read(0x8F),
    live=w.match.phase==='fight'&&!w.sceneState.finisher&&!w.sceneState.ultra&&!w.match.paused;
   if(st.hp===undefined||bar!==st.bar||!live){st.queue=0;Object.assign(st,{hp,bar});continue;}
   const drop=st.hp-hp;
   if(drop>0&&(victim.read(0x2C,2)&16)){for(let n=0;n<3;n++)setTimeout(()=>this.siphonOrb(s^1,s),n*90);const take=Math.round(drop*NativeTest.SIPHON_SHARE*(this.pick[s].overpowered?2:1)*(this.pick[s].siphonScale>0?this.pick[s].siphonScale:1));   /* Insanity+: the rival siphons twice as hard */st.queue+=take;st.rate=Math.max(1,Math.ceil(st.queue/NativeTest.SIPHON_TICKS));
    if(victim.definition.game===2){const m=victim.read(-0x1FB),lost=Math.min(m,NativeTest.SIPHON_METER);victim.write(-0x1FB,1,m-lost);if(shadow.definition.game===2)shadow.write(-0x1FB,1,Math.min(192,shadow.read(-0x1FB)+lost));}}
   let now=victim.read(0x54,2);
   if(st.queue>0&&now>1){const n=Math.min(st.queue,st.rate,now-1);st.queue-=n;now-=n;victim.write(0x54,2,now);if(this.t%7===0)this.siphonOrb(s^1,s);
    const sh=shadow.read(0x54,2);if(sh>0)shadow.write(0x54,2,Math.min(0x7800,sh+n));}
   st.hp=now;st.bar=bar;}
 }
 stepBlitzHealth(){
  const w=this.world,m=w.options.modifiers||{},live=w.match.phase==='fight'&&!w.sceneState.finisher&&!w.sceneState.ultra&&!w.match.paused;
  if(m.blitzResistance){const st=this.whiteHealth||=[{white:0},{white:0}];
   this.actors.slice(0,2).forEach((a,i)=>{const s=st[i],o=this.actors[i^1],hp=a.read(0x54,2),bar=a.read(0x8F),count=o.read(0x8D),WHITE_SHARE=0.53,broke=w.sceneState.breakers?.[i]?.serial||0;
    if(s.hp===undefined||bar!==s.bar||!live&&w.match.phase!=='fight'){Object.assign(s,{hp,bar,white:0,first:0,combo:false,wait:0,broke});return;}
    const drop=Math.max(0,s.hp-hp);
    if(drop){s.wait=120;
     if(count>=2){if(!s.combo){s.combo=true;s.white=Math.round(s.first*WHITE_SHARE);}s.white+=Math.round(drop*WHITE_SHARE);const b=o.breakerAttack;s.ender=b?{kind:b.kind,strength:b.strength}:null;}
     else{s.white=0;s.combo=false;s.first=drop;}}   // a lone hit: real damage, unless a combo follows (then it joins the white)
    // a combo breaker by this fighter: all the white back now
    if(broke!==s.broke){s.broke=broke;if(broke&&s.white>0&&hp>0){a.write(0x54,2,Math.min(0x7800,hp+s.white));s.white=0;}s.combo=false;s.first=0;s.ender=null;s.wait=0;}
    if(s.combo&&!count){s.combo=false;s.first=0;if(s.ender?.kind==='manual'&&s.ender.strength===2)s.white=0;}   // heavy ender cashes out
    if(!s.combo&&!count&&s.wait>0)s.wait--;
    else if(live&&!s.combo&&s.white>0&&hp>0&&!s.wait){const gain=Math.min(s.white,43,0x7800-hp);if(gain>0){a.write(0x54,2,hp+gain);s.white-=gain;}else s.white=0;}
    s.white=Math.min(s.white,Math.max(0,0x7800-a.read(0x54,2)));s.hp=a.read(0x54,2);});}
  else this.whiteHealth=null;
  // (the drain is not a hit: Resistance's record of the health follows it)
  if(m.blitzDoubleEdge&&live)this.actors.slice(0,2).forEach((a,i)=>{const hp=a.read(0x54,2),floor=0x400;if(hp>floor){const to=Math.max(floor,hp-8);a.write(0x54,2,to);const s=this.whiteHealth?.[i];if(s?.hp!==undefined)s.hp=to;}});
 }
 // the white part of a life bar (Resistance), drawn just past the health it can return to
 // or, for KI (2013) combos, the end of the health itself: life an ender can still take
 drawWhiteHealth(p,i,lagHP){const s=this.whiteHealth?.[i],waiting=this.actors[i].customWhite?.amount/256||0;
  const white=waiting?Math.min(lagHP,waiting):s?Math.min(120-lagHP,s.white/256):0;if(waiting)lagHP-=white;
  if(!white){if(p.white)p.white.hidden=true;return;}
  if(!p.white){p.white=p.health.insertBefore(document.createElement('div'),p.fill.nextSibling);p.white.className='nt-health-white';p.white.style.cssText='position:absolute;top:0;bottom:0;background:#f4f4f4;opacity:.85;pointer-events:none;z-index:1';}
  p.white.hidden=false;p.white.style.left=(lagHP/120*100)+'%';p.white.style.width=(white/120*100)+'%';}
 // KI (2013) fighters: the Instinct bar under the super meter (it fills, then runs down while the mode is on) and the
 // words that game shows at the side for a Counter Hit, a Throw Escape or an Ender Level (sceneState.notices).
 instinctHUD(p,a,i){const pack=a.customFighter,rules=pack?.instinct;
  if(!pack?.modern&&!this.world.sceneState.notices){if(p.instinct)p.instinct.hidden=true;if(p.state)p.state.hidden=true;return;}
  if(rules&&(a.customInstinctOn||!KINative2013.spentAll(a))){   // (both uses gone: no bar)
   const bar=p.instinct||=p.meter.parentElement.insertBefore(Object.assign(document.createElement('div'),{className:'nt-instinct',innerHTML:'<i></i><b></b>'}),p.meter.nextSibling),on=a.customInstinctOn||0,
    share=Math.round(on?on*100/rules.frames:a.customInstinct||0),full=!on&&share>=100,key=share+':'+!!on+':'+full;
   bar.hidden=false;
   if(p.instinctKey!==key){p.instinctKey=key;bar.className='nt-instinct'+(on?' on':full?' full':'')+(this.app.reduceFlashing?' steady':'');bar.firstChild.style.width=share+'%';
    const label=on||full?'Instinct':'';if(bar.lastChild.textContent!==label)bar.lastChild.textContent=label;
    bar.setAttribute('role','img');bar.setAttribute('aria-label','Instinct '+share+'%');}
  }else if(p.instinct)p.instinct.hidden=true;
  this.stateHUD(p,a,i);
  const note=this.world.sceneState.notices?.[i],shown=note&&this.world.t>=note.frame&&this.world.t-note.frame<70;
  if(shown||p.notice){
   const el=p.notice||=p.combo.parentElement.insertBefore(Object.assign(document.createElement('div'),{className:'nt-notice'}),p.combo);
   el.hidden=!shown;if(shown&&el.textContent!==note.text&&p.noticeText!==note.text){p.noticeText=note.text;el.textContent=note.text;}else if(!shown)p.noticeText=null;
  }
 }
 // The stance or form such a fighter is in and what he keeps count of (daggers, charges), in one line under the Instinct bar.
 // Names in small letters are the importer's own and not for the eye.
 stateHUD(p,a,i){const pack=a.customFighter,shown=name=>name&&name[0]!==name[0].toLowerCase(),mode=pack?KINative2013.modeOf(a):'';
  const text=!pack?'':[mode,...Object.keys(pack.stock||{})].filter(shown).map(name=>{const max=name===mode?0:pack.stock[name].max,n=max&&KINative2013.stockOf(a,name);
   return name+(!max?'':max<=5?' '+'\u25cf'.repeat(n)+'\u25cb'.repeat(max-n):' '+n+'/'+max);}).join('   ');
  if(!text){if(p.state)p.state.hidden=true;return;}
  if(!p.state){p.state=p.meter.parentElement.insertBefore(document.createElement('div'),(p.instinct||p.meter).nextSibling);p.state.className='nt-state';
   p.state.style.cssText='margin-top:6px;font:600 16px/20px "Segoe UI",sans-serif;color:#cfe8ff;text-shadow:2px 2px 2px #000;white-space:nowrap;text-align:'+(i?'right':'left');}
  // the list of inputs, where it is on, runs down the edge of the picture: the line starts beside it
  const beside=p.inputs?.childElementCount&&!p.inputs.hidden?'90px':'';if(p.stateBeside!==beside){p.stateBeside=beside;p.state.style[i?'paddingRight':'paddingLeft']=beside;}
  p.state.hidden=false;if(p.stateText!==text)p.state.textContent=p.stateText=text;
 }
 taunt(pads){
  const gps=this.app.input.players();this.tauntState||=[{},{}];
  for(let i=0;i<2;i++){
   const s=this.tauntState[i],pip=this.r3Pips&&this.world.training&&gps[i]?.buttons[11]?.pressed&&!gps[i]?.buttons[8]?.pressed;
   const shortcut=KIAccess.simpleSpecials&&!(pads[i]&KIInput.BTN.Select);
   const down=!!(pads[i]&KIInput.BTN.Taunt)&&!shortcut&&!pip&&!this.pick[i].cpu&&!this.suppressUntilRelease;
   if(down&&!s.down){if(pads[i]&KIInput.BTN.Select)s.held=1;else KINativeTaunt.request(this.world,i);}
   else if(down&&s.held)s.held++;
   else if(!down&&s.held){if(s.held<30)KINativeTaunt.request(this.world,i);s.held=0;}
   s.down=down;
  }
 }
 toggleReadout(){this.readoutVisible=!this.readoutVisible;this.readouts.hidden=!this.readoutVisible;}
 toggleDevReadout(){const el=this.app.perf.el;el.hidden=this.app.metaProfile?.state.hideDev!==false||!el.hidden;}
 updateInputs(){
  // input readout in the command sheet's glyphs (js/ui/moveicons.js): one of the 8 arrows (screen direction: right = the
  // arrow the sheet uses for forward) and the fist / foot buttons by strength; native bits 1..32 = QP MP FP QK MK FK
  for(let i=0;i<2;i++){
   const p=this.panels[i],history=this.world.histories[i],list=this.inputReadouts[i],word=history.held&1023;
   let changed=false;
   if(p.inputHistory!==history){p.inputHistory=history;p.inputHighlight=null;list.length=0;this.lastInputReadout[i]=0;changed=true;}
   if(this.lastInputReadout[i]===word){
    if(word&&list[0])list[0].end=history.serial;
   }else{
    this.lastInputReadout[i]=word;
    const v=word&64?'U':word&128?'D':'',h=word&512?'F':word&256?'B':'',dir=v+h;
    const html=(dir?KIMoveIcons.arrow(dir):'')+[[1,'P','Q'],[2,'P','M'],[4,'P','F'],[8,'K','Q'],[16,'K','M'],[32,'K','F']].filter(([bit])=>word&bit).map(([,kind,str])=>KIMoveIcons.button(kind,str)).join('');
    if(html){list.unshift({html,start:history.serial,end:history.serial});list.length=Math.min(20,list.length);changed=true;}
   }
   const input=this.world.specialInputs[i];
   if(input?.history===history&&input!==p.inputHighlight){
    p.inputHighlight=input;
    for(const row of list)if(input.serials.some(serial=>serial>=row.start&&serial<=row.end))row[input.kind]=true;
    changed=true;
   }
   const route=this.world.comboInputs[i];
   const inDrill=i===1&&this.breakerPracticeActive();
   const host=inDrill?this.breakerDrill:p.el;
   if(p.comboInputs.parentNode!==host)host.appendChild(p.comboInputs);
   p.comboInputs.hidden=(!inDrill&&!this.readoutVisible)||!route.length;
   if(route!==p.comboInputRoute){
    p.comboInputRoute=route;
    p.comboInputs.replaceChildren(...route.map((input,index)=>{
     const tokens=this.comboInputTokens(input),kind=this.comboInputClass(input,index,tokens,this.pick[i].char);
     const row=document.createElement('li');
     row.innerHTML='<span class="nt-combo-icons">'+KIMoveIcons.render(tokens)+'</span><span class="nt-combo-class">'+kind+'</span>';
     return row;
    }));
   }
   if(changed)p.inputs.innerHTML=list.map(row=>'<span class="nt-in'+(row.special?' nt-in-special':'')+(row.auto?' nt-in-auto':'')+'">'+row.html+'</span>').join('');
  }
 }
 comboInputTokens(input){
  const buttons=['QP','MP','FP','QK','MK','FK'].filter((_,i)=>input.buttons&(1<<i)).flatMap((button,i)=>i?['+',button]:[button]);
  if(input.kind==='auto')return buttons;
  const dir=word=>{
   const vertical=word&64?'U':word&128?'D':'',left=!!(word&256),right=!!(word&512);
   return vertical+(left===right?'':right===(input.facing>0)?'F':'B');
  };
  const motion=input.directions.map(dir).filter(Boolean).filter((d,i,all)=>d!==all[i-1]);
  const held=input.air?'U':dir(input.held);
  const directions=motion.length?motion:held?[held]:[];
  return [...directions,...(directions.length&&buttons.length?['+']:[]),...(input.release?['release']:[]),...buttons];
 }
 comboInputClass(input,index,tokens,ch){
  if(input.kind==='auto')return 'Auto';
  if(index===0)return 'Opener';
  if(input.kind==='normal')return 'Manual';
  const key=tokens.filter(t=>t!=='+').join(' ');
  const enders=globalThis.KIMoveData?.(ch)?.find(section=>section.name==='Enders')?.moves||[];
  return enders.some(move=>move.input.filter(t=>t!=='+').join(' ')===key)?'Ender':'Linker';
 }
 refreshReadouts(){this.panels.forEach((p,i)=>{
  const a=this.actors[i],game=a.definition.game,animation=a.read(0x34,2),base=this.data?.[i];
  const data=(a.read(0xBC)&&base?.morphs?.get(a.read(0))?.data)||base;
  const edit=a.animationEditPose,edited=edit&&data?.editAnimations?.get(edit.key)?.frames;
  const frames=edited||(game===2?KINativeArtStreamKI2.frames(a,animation,0,this.world.sceneState):null)||
   data?.finisherBanks?.get(a.finisherBank)?.get(animation)||data?.main.get(animation)||data?.anyBank?.get(animation);
  const current=KINativeFrames.indexOfFrame(frames,edited?edit.frame:a.frame)+1;
  const total=KINativeFrames.indexOfFrame(frames,255)+1;
  const move=a.read(game===2?-0x180:0x1E);
  p.status.textContent=this.errors[i]?'Paused · '+this.errors[i]:'Move '+move+' · Animation '+animation+' · Frame '+(total?current+' / '+total:'—');
  const trainer=this.world.training&&i===1?this.world.trainers[1]:null;
  p.control.hidden=i!==0&&!trainer;
  if(i===0){
   const input=this.app.input,device=input?.lastDevice[0],pad=input?.players()?.[0];
   const padName=pad?.id?.replace(/\s*\([^)]*\)\s*$/,'').trim()||pad?.id||'Controller';
   const name=device==='touch'?'Touch Controls':device==='keyboard'||!pad?'Keyboard':padName;
   p.control.textContent='Player 1 - '+name;
  }else if(trainer){
   const mode=trainer.mode,option=this.trainingControls.querySelector('[data-training=mode] option[value="'+mode+'"]');
   const difficulty=this.trainingControls.querySelector('[data-training=difficulty]')?.selectedOptions[0];
   p.control.textContent='Dummy · '+(trainer.recording?'Recording Inputs':optionSource(option))+(mode==='cpu'&&!trainer.recording?' · '+optionSource(difficulty):'');
  }
  const type=a.read(0xBC)||a.read(0),spinal=type===3;
  const meter=game===2?'Super '+a.read(-0x1FB)+' / 192'+(spinal?' · Skulls '+a.read(0xF3)+' / 6':''):
   type===11||(a.noShadowMoves&&!this.pick[i].char.breakerPips)?'Meter —':spinal?'Skulls '+a.read(0xBB)+' / 5':'Shadow Pips '+a.read(0xBB)+' / 3';
  p.resources.textContent='Life '+(a.read(0x54,2)/256).toFixed(1)+' / 120 · Bar '+(a.read(0x8F)?2:1)+' / 2 · '+meter;
 });}
 // The Blitz codes entered on the VS screen: their modifiers for the whole match (rematches too), named over the fight
 applyBlitz(){const e=this.blitzEntry;if(!e)return;this.blitzEntry=null;e.close();this.blitzCodes=e.codes();e.remove();
  this.world.options.modifiers={...this.world.options.modifiers,...KIBlitz.modifiers(this.blitzCodes)};KIBlitz.toast(this.root,this.blitzCodes);}
 // a Blitz code switched on or off mid-match (dev console): the blitz* switches are made again from the codes in effect
 setBlitz(code,on){const list=(this.blitzCodes||[]).filter(c=>c!==code);if(on)list.push(code);this.blitzCodes=list;
  const m={...this.world.options.modifiers};for(const k of Object.keys(m))if(/^blitz/.test(k))delete m[k];
  this.world.options.modifiers={...m,...KIBlitz.modifiers(list)};if(!on&&code.id==='resistance')this.whiteHealth=null;}
 // Turbo (Blitz): the app's fixed-step loop runs this screen's logic this much faster (main.js)
 get accessSpeed(){
  const w=this.world;
  if(this.netplay||this.replay||!this.loadingComplete||this.vsLoading||this.stageLoading||!w||w.match.paused||this.menu||
     (!w.training&&!['fight','bar-break','finisher'].includes(w.match.phase)))return 1;
  let speed=KIAccess.gameSpeed;
  if((w.training||w.match.phase==='fight')&&!w.sceneState.ultra&&!w.sceneState.finisher){
   for(let i=0;i<2;i++){
    const actor=w.actors[i],opponent=w.actors[i^1];
    if(!(KIAccess.simpleCombat&(1<<i))||!this.app.input.padFor(i).SimpleTapCombo?.length||this.pick[i].cpu||actor.breakerAttack?.kind==='finisher'||!actor.read(0x8D)||!(opponent.read(0x2C)&16))continue;
    const ultraWindow=this.app.easyFinishers()&&opponent.read(0x8F)&&opponent.read(0x54,2)<=(actor.definition.game===1?0x2000:0x1800);
    if(ultraWindow)speed=Math.min(speed,.5);
    else if(this.simpleCombatInput?.[i]?.tapMode&&this.simpleCombatInput[i].combo)speed=Math.min(speed,.75);
   }
  }
  return speed;
 }
 get gameSpeed(){const m=this.world?.options.modifiers;return (m&&!this.world.match.paused&&!this.vsLoading?(m.blitzSpeed??1)*(m.hyperSpeed?1.5:1):1)*(this.replay&&!this.replay.ended?this.replay.speed:1);}   // replays: their playback speed too
 // Widescreen (native-stage.js widescreen): the scene may draw across the full 16:9 width, not only the 4:3 window
 clipRect(view){const v=view.viewport;return this.wide&&v?[0,v[1],1920,v[3]]:v;}
 // The engine's randomness (CPU decisions, random picks) starts from this seed each match. Offline it is new every
 // match, so a rematch or the same pairing again does not replay the last fight move for move. Online both PCs must
 // agree, so the fixed seed stays; a replay uses the seed it recorded (replays from before seeds were saved: the fixed one).
 matchSeed(){const FIXED=0x12345678;if(this.netplay)return FIXED;if(this.pick?.replay)return (this.pick.seed>>>0)||FIXED;
  try{return crypto.getRandomValues(new Uint32Array(1))[0]||1;}catch{return ((Math.random()*0x100000000)>>>0)||1;}}
 playMatch({swap=false}={}){if(!swap)this.toggleCustomMusic(this.stageId==='dojo');
  if(!this.world)return;this.world.options.oneBarHealth=this.pick.oneBarHealth||null;this.world.options.teamRemaining=this.pick.teamRemaining||null;if(this.pick.teamElimination)this.world.match.options.endFrames=20;this.recordsSession=new KINativeRecords.Session();this.world.training=false;this.world.combatEnabled=true;this.world.initialSeed=this.matchSeed();this.world.resetMatch();if(!swap)this.stage?.reset(this.actors,this.t);this.audio.clear();if(!swap)this.music?.restart();
  this.tools?.clear();this.tools?.sync();
  this.root.dataset.mode='match';this.root.querySelector('[data-action="hits"]').checked=true;
  this.trainingControls.hidden=true;
  this.trainingToggle.hidden=true;
  this.root.querySelector('[data-action="reset"]').textContent='Rematch';this.root.querySelector('[data-action="match"]').textContent='Training';
  this.panels.forEach(p=>{p.input.parentElement.hidden=true;p.run.hidden=true;p.reset.hidden=true;});
  this.syncPause();this.updateHUD();
 }
 training(){if(!this.world)return;if(this.music?.stagePlaylist){if(this.app.customPlaying?.('Training'))this.app.stopCustom();this.customMusic=false;this.music.restart();}else{this.toggleCustomMusic(true);this.music?.stop();}this.world.training=true;this.world.combatEnabled=true;this.world.resetMatch();this.audio.clear();this.stage?.reset(this.actors,this.t);this.tools?.clear();this.tools?.sync();this.trainingControls.hidden=false;this.trainingToggle.hidden=false;this.root.dataset.mode='training';this.root.querySelector('[data-action="reset"]').textContent='Reset training';this.root.querySelector('[data-action="match"]').textContent='Play match';this.panels.forEach(p=>{p.input.parentElement.hidden=false;p.run.hidden=false;p.reset.hidden=false;});this.syncPause();this.updateHUD();}
 updatePostFight(){
  const w=this.world,show=!w.training&&!this.teamContinues(w)&&w.match.phase==='over'&&this.resultReady(w);
  if(!show){this.postFightStart=null;if(this.postFight)this.postFight.hidden=true;return;}
  if(!this.postFight){
   this.postFight=document.createElement('section');this.postFight.className='nt-postfight';this.postFight.setAttribute('aria-label','Match results');
   this.postFightCards=[0,1].map(i=>{const card=document.createElement('article'),title=document.createElement('h3');title.append('PLAYER '+(i+1)+' · ',this.pick[i].char.name.toUpperCase());card.appendChild(title);const fields={};
    for(const [key,label]of [['score','SCORE'],['damage','DAMAGE'],['combos','COMBOS'],['bestHits','BEST COMBO'],['bestDamage','BEST DAMAGE'],['manual','MANUAL'],['auto','AUTO'],['juggle','JUGGLE']]){const row=document.createElement('div'),name=document.createElement('span'),value=document.createElement('strong');name.textContent=label;row.append(name,value);card.appendChild(row);fields[key]=value;}this.postFight.appendChild(card);return fields;});
   const hint=document.createElement('p');hint.textContent='START · MATCH OPTIONS';this.postFight.appendChild(hint);this.root.appendChild(this.postFight);
  }
  this.postFight.querySelector('p').textContent=this.recordEntry?'SAVE YOUR INITIALS TO CONTINUE':this.menu?.el?.matches('.nt-match-options')?'SELECT YOUR NEXT MATCH':'START · MATCH OPTIONS';
  this.postFight.hidden=!!this.menu&&!this.menu.el?.matches('.nt-record-entry,.nt-match-options');if(this.postFight.hidden)return;
  this.stopNoMercyAudio();
  this.postFightStart??=performance.now();w.stats?.tick(w.actors,true);const stats=w.stats?.snapshot(w.actors)||[],progress=Math.min(1,(performance.now()-this.postFightStart)/1500);
  this.postFightCards.forEach((fields,i)=>{const stat=stats[i]||{};for(const [key,el]of Object.entries(fields)){
   const value=key==='damage'||key==='bestDamage'?Math.round((stat[key]||0)/256*10)/10:stat[key]||0,shown=key==='score'?Math.floor(value*progress):value,text=String(shown);
   if(el.dataset.value!==text){el.dataset.value=text;el.textContent=text;}
  }});
 }
 // A green heart "+" joins the icons above the health bar, the remaining health boils, and each heal pulses the heart and
 // glows the regained part of the bar green (Reduce Flashing: a steady heart and glow, a slower boil).
 // Ultimate Ladder rivals (pick.rival, js/engine/ultimate-ladder.js RIVAL_LOOKS): their projectiles (+0 = 18, and KI1
 // Sabrewulf's bats) draw green. +54 is the thrower's side.
 rivalShot(a){if(a.read(0)!==18&&!a.bat)return false;const side=a.bat?a.ownerIndex:a.read(0x54);return (side===0||side===1)&&!!this.pick[side]?.rival;}
 regenHUD(p,on,raw,lagHP,second,rules,pass,phase){
  if(!p.regen){
   p.regen=p.meter.parentElement.appendChild(document.createElement('div'));p.regen.className='nt-regen';p.regen.title='Regains health';p.regen.setAttribute('role','img');p.regen.setAttribute('aria-label','Regains health');
   p.regen.innerHTML='<svg viewBox="0 0 32 32" aria-hidden="true"><path class="h" d="M16 29 4.6 17.6A7 7 0 0 1 16 8.3a7 7 0 0 1 11.4 9.3z"/><path class="p" d="M14 11.5h4v4.5h4.5v4H18v4.5h-4V20H9.5v-4H14z"/></svg>';
   p.boil=p.health.appendChild(document.createElement('span'));p.boil.className='nt-boil';p.boil.setAttribute('aria-hidden','true');
   p.healGlow=p.health.appendChild(document.createElement('span'));p.healGlow.className='nt-heal-glow';p.healGlow.setAttribute('aria-hidden','true');}
  const steady=!!this.app.reduceFlashing;
  p.regen.hidden=!on;p.boil.hidden=!on;p.regen.style.setProperty('--off',((rules?84:0)+(pass?44:0))+'px');
  p.regen.classList.toggle('steady',steady);p.boil.classList.toggle('steady',steady);
  // a heal = the same life bar grew by a small step during the fight (not a round reset or the second bar arriving)
  if(!on||p.regenFrame===undefined||this.t<p.regenFrame)p.healUntil=0;
  else if(raw>p.regenRaw&&raw-p.regenRaw<0x1800&&second===p.regenSecond&&!['finish','over'].includes(phase)){if(!(this.t<p.healUntil))p.healFrom=p.regenRaw;p.healTo=raw;p.healUntil=this.t+45;}
  p.regenRaw=raw;p.regenSecond=second;p.regenFrame=this.t;
  const healing=on&&this.t<p.healUntil;p.regen.classList.toggle('healing',healing);p.healGlow.hidden=!healing;
  if(healing){const from=Math.max(0,Math.min(120,p.healFrom/256)),to=Math.max(0,Math.min(120,p.healTo/256));
   p.healGlow.style.left=(from/120*100)+'%';p.healGlow.style.width=(Math.max(.8,to-from)/120*100)+'%';p.healGlow.style.opacity=steady?'.8':String(Math.min(1,(p.healUntil-this.t)/20));}
  if(on)p.boil.style.width=(lagHP/120*100)+'%';
 }
 // Beside each fighter's name: where the fighter's art comes from. A folder for 4X upscales, a box marked OG for Direct Stream
 // (decoded from the arcade disk), a folder marked OG for the original art dumps (PNG files).
 showArtSource(i,d){
  const el=this.panels?.[i]?.artSource,ch=this.pick[i]?.char;if(!el)return;
  if(!ch||ch.model||ch.custom||ch.ultimateOnly&&!ch.dir){el.hidden=true;return;}
  const kind=!d.art1x?'upscale':this.app.originalSource==='stream'&&globalThis.KIDirectStream?.enabled?'stream':'dumps';
  const folder='<path d="M2 6.5A1.5 1.5 0 0 1 3.5 5H9l2 2h9.5A1.5 1.5 0 0 1 22 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5z"/>';
  const og='<text x="12" y="16.6" text-anchor="middle">OG</text>';
  const icon={upscale:folder,stream:'<rect x="3" y="5" width="18" height="15" rx="1.5"/>'+og,dumps:folder+og}[kind];
  const label={upscale:'4X upscaled art',stream:'Original art, Direct Stream',dumps:'Original art, dumped files'}[kind];
  el.className='nt-artsrc '+kind;el.title=label;el.setAttribute('aria-label',label);el.setAttribute('role','img');
  el.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+icon+'</svg>';el.hidden=false;
 }
 stepReadyFX(){
  const t=this.world?.sceneState.lightning|0,on=t>0&&t<0x50&&!this.world?.training&&!this.recordEntry;
  const ready=globalThis.KILang?.fightCallout('READY')??'READY';
  let el=this.readyEl;
  if(el&&this.readyText!==ready){el.remove();el=this.readyEl=null;this.readyBuilt=false;this.readyFrom=0;}
  if(!el){document.fonts?.load('190px KInifed','READY').catch(()=>{});   // the fallback letters' font (a hidden element never fetches it)
   this.readyText=ready;
   const art=this.readyArt=new Image();art.onload=()=>{art.ok=true;if(!readyCache)(globalThis.requestIdleCallback||setTimeout)(()=>readyPieces(art),{timeout:1500});};art.src=(globalThis.KIBASE||'')+READY_ART;
   el=this.readyEl=document.createElement('div');el.className='nt-ready';el.setAttribute('aria-hidden','true');el.innerHTML='<div class="nt-ready-word">'+[...ready].map(c=>'<span>'+c+'</span>').join('')+'</div><i class="nt-ready-slash"></i>';this.root.appendChild(el);this.readyLetters=[...el.querySelectorAll('span')];this.readyWord=el.firstChild;this.readySlash=el.lastChild;}
  el.hidden=!on;if(!on){this.readyFrom=0;return;}
  if(!this.readyFrom||t>this.readyFrom)this.readyFrom=t;
  // the metal letters: KI 2013's art once it has loaded; without it after 8 frames, KInifed ones (readyLetterCanvas)
  if(!this.readyBuilt&&(this.readyArt.ok||this.readyFrom-t>8)){this.readyBuilt=true;
   const pieces=this.readyArt.ok&&ready==='READY'?readyPieces(this.readyArt):null;if(pieces)this.readyWord.classList.add('nt-ready-art');
   this.readyLetters.forEach((span,k)=>{const art=pieces?pieces[k]:readyLetterCanvas(span.textContent),glint=document.createElement('i');glint.className='nt-ready-glint';glint.style.webkitMaskImage=glint.style.maskImage='url('+(art.maskURL||art.toDataURL())+')';span.textContent='';span.append(art,glint);if(pieces&&k<4)span.style.marginRight=-art.dataset.overlap+'px';});}
  const f=this.readyFrom-t,clamp=v=>Math.max(0,Math.min(1,v)),landed=2+(this.readyLetters.length-1)*3+5;   // frames since READY began; the last letter lands
  this.readyLetters.forEach((span,k)=>{
   const p=clamp((f-(2+k*3))/5),e=1-p;   // each letter: 5 frames from big, blurred and high to its place
   span.style.opacity=p;span.style.transform='translateY('+(-60*e*e)+'px) scale('+(1+2.2*e*e)+')';span.style.filter=e>0?'blur('+(14*e)+'px)':'';
   span.style.setProperty('--g',(clamp((f-landed-4)/26)*1.6-.3-k*.12).toFixed(3));   // the glint, one letter after another
  });
  const flash=clamp(1-(f-landed)/10)*(f>=landed?1:0),out=t<0x11?1-t/0x11:0;
  el.style.setProperty('--flash',flash.toFixed(3));
  this.readyWord.style.transform=out?'scale('+(1+.35*out)+')':'';this.readyWord.style.opacity=1-out;this.readyWord.style.filter=out?'blur('+(10*out)+'px)':'';   // out: it drifts toward the camera, blurring and fading
  const sl=clamp((f-landed+2)/8);this.readySlash.style.opacity=sl>0&&sl<1?Math.sin(sl*Math.PI):0;this.readySlash.style.transform='rotate(-6deg) translateX('+(-25+50*sl)+'%) scaleX('+(.2+sl)+')';   // rotate last: scaling a rotated bar steepened it into a long diagonal flare
 }
 // Match-end titles in the KI 2013 metal (metalTitle): K.O. when a round is won by knockout, for KO_FRAMES; then the
 // win banner, by the user's rules: ULTIMATE for a No Mercy or an Ultimate, AWESOME for a Humiliation or an Ultra,
 // SUPREME when the winner never lost their first bar (the highest one that applies). Frame by frame on the result
 // timer (sceneState.victory.elapsed): it slams in, flashes, a glint crosses it; K.O. drifts toward the camera and
 // fades as it goes. The text banner (PLAYER n WINS / DRAW) waits under a win banner.
 stepTitleFX(){
  const w=this.world,m=w.match,v=w.sceneState.victory,s=w.sceneState,KO_FRAMES=100;
  let el=this.titleEl;
  if(!el){
   this.titleArt={};
   for(const [kind,src] of Object.entries(TITLE_ART)){const art=this.titleArt[kind]=new Image();art.onload=()=>{art.ok=true;};art.src=(globalThis.KIBASE||'')+src;}
   el=this.titleEl=document.createElement('div');el.className='nt-title';el.setAttribute('aria-hidden','true');el.innerHTML='<div class="nt-ready-word"><span></span></div>';this.root.appendChild(el);this.titleSpan=el.querySelector('span');this.titleWord=el.firstChild;this.titleCache={};}
  const live=!w.training&&!!v&&['finish','over'].includes(m.phase)&&!this.recordEntry&&!this.menu?.el?.matches('.nt-match-options');
  let kind=null,f=0;
  if(live){
   const result=this.resultPresentation;
   if(result?.scene===s){
    f=1+(performance.now()-result.at)*.06;
    if(f<90)kind=result.kind;
   }else if(m.reason==='ko'&&v.elapsed<KO_FRAMES){kind='ko';f=v.elapsed;}
  }
  this.titleShown=kind;el.hidden=!kind;if(!kind)return;
  const art=this.titleArt?.[kind];if(!art?.ok){el.hidden=true;return;}
  if(this.titleKind!==kind){this.titleKind=kind;
   const c=this.titleCache[kind]||=metalTitle(art,{blood:kind==='ultimate'})[0];
   const glint=document.createElement('i');glint.className='nt-ready-glint';glint.style.webkitMaskImage=glint.style.maskImage='url('+c.toDataURL()+')';this.titleSpan.replaceChildren(c,glint);}
  const clamp=x=>Math.max(0,Math.min(1,x)),p=clamp(f/6),e=1-p,out=kind==='ko'?clamp((f-(KO_FRAMES-14))/14):0;
  this.titleSpan.style.opacity=p;this.titleSpan.style.transform='translateY('+(-50*e*e)+'px) scale('+(1+2.2*e*e)+')';this.titleSpan.style.filter=e>0?'blur('+(14*e)+'px)':'';
  this.titleSpan.style.setProperty('--g',(clamp((f-10)/30)*1.6-.3).toFixed(3));
  el.style.setProperty('--flash',(f>=6?clamp(1-(f-6)/10):0).toFixed(3));
  this.titleWord.style.transform=out?'scale('+(1+.35*out)+')':'';this.titleWord.style.opacity=1-out;this.titleWord.style.filter=out?'blur('+(10*out)+'px)':'';
 }
 updateHUD(){
  if(!this.world)return;const m=this.world.match;
  this.updateMatchHUDMotion(this.world);
  this.stepPerfectCallout(this.world);
  if(this.t<this.hudFrame||!this.t){this.comboHUD=[{count:0,until:0},{count:0,until:0}];this.inputReadouts=[[],[]];this.lastInputReadout=[0,0];this.panels.forEach(p=>{p.inputHistory=null;p.inputHighlight=null;p.inputs.textContent='';});}this.hudFrame=this.t;
  // A break replaces the interrupted combo's pending name/voice on either side.
  const breakerSerial=this.world.sceneState.breakerSerial||0;
  if(this.breakerHUDSerial!==breakerSerial){this.breakerHUDSerial=breakerSerial;this.comboHUD=[{count:0,until:0},{count:0,until:0}];}
  this.panels.forEach((p,i)=>{const lock=this.world.sceneState.lockouts?.[i],left=lock?Math.max(0,lock.until-this.world.t):0;p.lockout.hidden=!left;p.lockout.classList.toggle('timing',lock?.reason==='timing');if(left){p.lockout.innerHTML='<strong>Lockout: '+(left/60).toFixed(2)+' sec</strong><small>'+(lock.reason==='timing'?'Timing error!':'Wrong strength!')+'</small>';p.lockout.setAttribute('aria-label',(lock.reason==='timing'?'Timing':'Strength')+' breaker lockout '+(left/60).toFixed(1)+' seconds');}
   const capture=this.world.sceneState.airCapture,captureAge=capture?this.world.t-capture.frame:72;
   p.airCapture.hidden=!capture||capture.owner!==i||captureAge>=72;
   if(!p.airCapture.hidden){
    p.airCapture.style.opacity=String(Math.min(1,(72-captureAge)/18));
    if(p.airCapture.dataset.frame!==String(capture.frame)){
     p.airCapture.dataset.frame=String(capture.frame);
     p.airCapture.getAnimations().forEach(animation=>animation.cancel());
     if(!this.app.reduceFlashing)p.airCapture.animate([{transform:'scale(1.18)',opacity:0},{transform:'scale(1)',opacity:1}],{duration:140,easing:'ease-out'});
    }
   }
   p.easyCombos.hidden=!this.world.options.modifiers?.easyCombos||!!this.world.players[i]?.cpu;
   if(!this.actors[i].read(0x8D)){const v=this.actors[i^1];(this.comboStart||=[])[i]={hp:v.read(0x54,2),second:v.read(0x8F)};}
   const a=this.actors[i],hp=Math.max(0,Math.min(120,a.read(0x54,2)/256)),second=!!a.read(0x8F),count=a.read(0x8D)?Math.min(999,a.comboDisplayCount||a.read(0x8D)):0,combo=this.comboHUD[i];
   // Both source bars trail health through +56; KI2 also has the signed +FA trailing end.
   const raw=a.read(0x54,2);if(p.lagFrame===undefined||this.t<p.lagFrame||!this.t)p.lag=raw;else for(let n=p.lagFrame;n<this.t;n++)p.lag=KINativeLifeBar.lag(p.lag,raw);
   if(p.lagFrame===undefined||this.t<p.lagFrame||!this.t)p.trail=(p.lag-0x3000)&0xffff;
   else for(let n=p.lagFrame;n<this.t;n++)p.trail=KINativeLifeBar.trail2(p.trail,p.lag,this.actors[i^1].read(0x8D)).trail16;
   p.lagFrame=this.t;
   const lagHP=Math.max(0,Math.min(120,p.lag/256));p.fill.style.width=(lagHP/120*100)+'%';this.drawWhiteHealth(p,i,lagHP);
   // Share KI1's low-green flash across the roster; red keeps fighter-specific Danger/music timing.
   const flashRules=second?a.definition.game:1;
   const healthGame=this.app.healthbarType==='KI2'?2:1;p.health.dataset.type=String(healthGame);p.health.dataset.frame=String(this.app.healthbarFrame!==false);
   p.health.dataset.game=String(a.definition.game);
   if(healthGame===1){const t=KINativeLifeBar.tip(raw,p.lag,this.t,a.read(0xE4),['finish','over'].includes(m.phase),this.app.reduceFlashing);p.tip.hidden=!t.shown;p.tip.style.left=(lagHP/120*100)+'%';p.tip.style.background=t.color;}else p.tip.hidden=true;
   // KI1 pips: the grey spark around the bar end (KINativeLifeBar.spark), on KI1-style bars of KI1 fighters with pips
   {const k=healthGame===1&&a.definition.game===1?KINativeLifeBar.spark(a.read(0xBB),raw,p.lag,this.t,this.app.reduceFlashing):null;p.spark.hidden=!k?.shown;if(k?.shown){p.spark.style.left=(lagHP/120*100)+'%';p.spark.style.background=k.color;}}p.health.dataset.bar=second?'second':'first';p.health.setAttribute('aria-valuenow',String(hp));p.health.setAttribute('aria-valuetext',hp.toFixed(1)+' health · '+(second?'final':'first')+' life bar');
   p.fill.style.background=KINativeLifeBar.gradient(healthGame,a.read(0x54,2),second,this.t,a.read(0xE4),this.app.reduceFlashing,flashRules);
   if(healthGame===2){
    p.vectorHealth||=p.health.appendChild(document.createElement('span'));p.vectorHealth.className='nt-health-vector-host';
    const tail=KINativeLifeBar.trail2(p.trail,p.lag,1);
    p.vectorHealth.innerHTML=KINativeHUDVectors.health(p.lag,tail.pixels,raw,this.t,a.read(0xE4),second,this.app.reduceFlashing,i,flashRules,this.app.healthbarFrame!==false);p.tip.hidden=true;
   }else if(p.vectorHealth){p.vectorHealth.remove();p.vectorHealth=null;}
   // Ultimate Ladder shadows (pick.rival: corrupted doppelgangers and the shadow lords): a bubbling purple bar, the
   // second one purple fading to black
   const shade=!!this.pick[i]?.rival;p.health.classList.toggle('nt-shadow-bar',shade);
   if(shade){const c=second?['#b45cff','#000']:['#e0b0ff','#7a2cd0'];
    if(healthGame===2)p.vectorHealth.innerHTML=p.vectorHealth.innerHTML.replace(/(<linearGradient id="health-fill-\d+">)[\s\S]*?(<\/linearGradient>)/,'$1<stop stop-color="'+c[0]+'"/><stop offset="1" stop-color="'+c[1]+'"/>$2');
    else p.fill.style.background=second?'linear-gradient(90deg,'+c[0]+','+c[1]+')':'linear-gradient('+c[0]+','+c[1]+')';
    p.bubbles||=p.health.appendChild(Object.assign(document.createElement('span'),{className:'nt-shadow-bubbles'}));p.bubbles.style.width=(lagHP/120*100)+'%';p.bubbles.classList.toggle('steady',!!this.app.reduceFlashing);
   }else if(p.bubbles){p.bubbles.remove();p.bubbles=null;}
   // KI1 breakers set +BB to three (not five) for ordinary fighters; most shadows spend one.
   // Sabrewulf has scripts that clear the whole reward. Spinal holds up to five skulls.
   const game=a.definition.game,spinal=(a.read(0xBC)||a.read(0))===3,eyedol=game===1&&(a.read(0xBC)||a.read(0))===11,pips=game===1&&!eyedol&&(!a.noShadowMoves||this.pick[i].char.breakerPips)?{count:a.read(0xBB),max:spinal?5:3}:spinal?{count:a.read(0xF3),max:6}:null;
   // Original HUD 88014860: displayed meter approaches the actual byte one unit per frame.
   const actual=Math.max(0,Math.min(192,a.read(-0x1FB)));
   if(p.meterFrame===undefined||this.t<p.meterFrame||!this.t)p.meterShown=actual;
   else if(p.meterFrame!==this.t)p.meterShown+=Math.sign(actual-p.meterShown)*Math.min(Math.abs(actual-p.meterShown),this.t-p.meterFrame);
   p.meterFrame=this.t;
   const meterCell=p.meterShown+(!this.app.reduceFlashing&&(this.t&4)?193:0);
   const skullFrame=spinal?((this.t>>>2)&15)+1:0,skull=spinal&&KINativeFrames.select(this.data?.[i]?.main.get(150),skullFrame);
   let skullURL='';if(skull?.file){const original=!!this.data[i].art1x,g=original?this.data[i].original.get(skull.offset):skull,ch=this.pick[i].char; if(g)skullURL=g.asset||'arcade/'+(original?ch.costumeDir(this.pick[i].color).replace('_4x',''):ch.costumeDir(this.pick[i].color))+'/'+(original?g.file:g.file.replace(/\.png$/,'.webp'));}
   // KI2 fighters: parry / throw icons beside the meter. Green in KI2 vs KI2; struck through (prohibited) against a KI1
   // fighter, where cross-play turns both off (native-input-control.js).
   const crossRules=game===2?(this.world.definitions[0].game!==this.world.definitions[1].game?'off':'on'):'';
   // Projectile warning (js/data/projectile-pass.js): the ball "!" at the clock end of the fighter a projectile is coming at,
   // beside KI2's parry / throw icons, only while one of the opponent's projectiles is out. It flashes white when one of
   // this fighter's moves passes through it, yellow when only "sometimes" moves (or an unmeasured matchup), red when
   // nothing they have can (KIProjectilePass.warning). Experimental dev toggle (Projectile Pass-Through), off by default.
   const passIcon=!!globalThis.KIProjectilePass?.enabled();let passShown=false;
   if(passIcon){const warn=KIProjectilePass.warning(this.pick[i].char,this.world.actors.slice(2).filter(x=>x&&x.read(0)===18&&x.read(0x54)===(i^1)&&x.read(0x8A)).map(x=>({game:this.world.actors[i^1].definition.game,type:this.world.actors[i^1].definition.type,cls:x.read(0x8A)})));
    passShown=!!warn&&!['finish','over'].includes(m.phase);
    if(p.pass){const cls='nt-pass'+(crossRules?' beside-rules':'')+(passShown?' warn-'+warn:'')+(this.app.reduceFlashing?' steady':'');if(p.pass.className!==cls)p.pass.className=cls;p.pass.hidden=!passShown;
     const label=!passShown?'':warn==='white'?'Incoming projectile: a move passes through it':warn==='yellow'?'Incoming projectile: a move may pass through it':'Incoming projectile: nothing passes through it';if(p.pass.title!==label){p.pass.title=label;p.pass.setAttribute('aria-label',label);}}}
   // Bosses that heal: CPU-run KI1 Eyedol and KI2 Gargos run CPU_HEAL (native-vm.js op 0x4F).
   this.regenHUD(p,(a.definition.type===11&&!!this.world.players?.[i]?.cpu&&!this.pick[i]?.normalBoss)||!!this.pick[i]?.overpowered,raw,lagHP,second,!!crossRules,passShown,m.phase);
   this.instinctHUD(p,a,i);
   const key=game+':'+(pips?pips.count+'/'+pips.max:'')+':'+meterCell+':'+spinal+':'+skullFrame+':'+crossRules+':'+passIcon;
   if(p.meterKey!==key){p.meterKey=key;p.meter.className='nt-meter ki'+game;
    // the icons sit above the health bar at the clock end (their own element: the meter row is filtered during breakers)
    const rules=p.rules||=Object.assign(p.meter.parentElement.appendChild(document.createElement('div')),{innerHTML:'<i class="parry"></i><i class="throw"></i>'});
    rules.className='nt-rules '+crossRules;rules.hidden=!crossRules;rules.title=crossRules==='off'?'Parry and throws are off against KI1 fighters':'Parry and throws available';
    const pass=p.pass||=Object.assign(p.meter.parentElement.appendChild(document.createElement('div')),{innerHTML:KIProjectilePass?.icon()||''});
    pass.className='nt-pass'+(crossRules?' beside-rules':'');pass.hidden=true;   // shown by the projectile warning above
    p.meter.innerHTML=(game!==2?'':a.customFighter?.meter.chunks?KINativeHUDVectors.chunks(p.meterShown,a.customFighter.meter.chunks,this.t,this.app.reduceFlashing,i,a.customFighter.meter.name):KINativeHUDVectors.meter(p.meterShown,this.t,this.app.reduceFlashing,i))+

     (pips?'<span class="nt-pips'+(spinal&&pips.count>=pips.max?' full':'')+'">'+Array.from({length:pips.max},(_,n)=>'<b class="'+(n<pips.count?'on':'')+(spinal?' skull':'')+'">'+(skullURL?'<img alt="" src="'+skullURL+'">':'')+'</b>').join('')+(spinal?'<strong>'+pips.count+' / '+pips.max+'</strong>':'')+'</span>':'');
    p.meter.setAttribute('aria-label',(game===2?'Super meter '+Math.floor(a.read(-0x1FB)/192*100)+'%':'')+(pips?' '+(spinal?'skulls ':'pips ')+pips.count+' of '+pips.max:''));}
   const lang=globalThis.KILang, english=!!lang?.englishFightCallouts;
   if(p.calloutLocale!==(english?'en':lang?.lang)){
    p.calloutLocale=english?'en':lang?.lang;
    p.comboKey=p.liveKey=null;
    p.combo.toggleAttribute('data-no-i18n',english);
   }
   const hitLabel=n=>lang?.fightCallout(n+' HITS')??n+' HITS';
   const breaker=this.world.sceneState.breakers?.[i],breakerTime=globalThis.KINativeBreaker?.remaining(breaker,this.world.t)||0;
   p.meter.classList.toggle('breaker-reward',breakerTime>0);
   if(breakerTime){
    combo.voiceAt=0;combo.live=false;
    const key='breaker:'+breaker.serial+':'+game;
    if(p.comboKey!==key){
     p.comboKey=key;p.combo.className='nt-combo ki'+game+' breaker'+(this.app.reduceFlashing?'':' pop');
     if(this.dadAnnouncer){p.combo.textContent=KIDadAnnouncer.BREAKER;p.combo.setAttribute('aria-label',KIDadAnnouncer.BREAKER);}
     else{p.combo.innerHTML=this.glyphHTML(game,NativeTest.glyphs(game,lang?.fightCallout('COMBO BREAKER')??'COMBO BREAKER'));p.combo.setAttribute('aria-label','Combo breaker');}
    }
    return;
   }
   // Live hit counter (Ultimate): from the third hit while the victim is still reacting, with the
   // combo limit meter. Both games force the next hit to a knockdown once the victim's accumulated per-hit cost (+90)
   // reaches 101 (KI1 88009E98, KI2 88011DB0; native-combat.js); KI2 also quarters damage once the victim is below the
   // combo damage cap (+FA, native-damage.js), shown by the meter turning red.
   // Only during the combo itself: once the original announcer starts this side's combo display
   // (stepAnnouncer sets combo.announced) the meter hides and empties until a new combo starts (count back below 3).
   {const v=this.actors[i^1];if(count<3)combo.announced=false;
    const liveHits=count>=3&&!combo.announced&&!!(v.read(0x2C)&16)&&!['finish','over'].includes(m.phase),el=p.liveCombo;
    if(el.hidden===liveHits){el.hidden=!liveHits;if(!liveHits){p.liveKey=null;const bar=el.lastChild;bar.firstChild.style.width='0%';bar.setAttribute('aria-valuenow','0');}}
    if(liveHits){const cost=Math.min(101,v.read(0x90)),pct=Math.round(cost*100/101),capped=game===2&&v.read(0x54,2)<((v.read(0xFA,2)<<16)>>16),key=count+':'+pct+':'+capped+':'+game;
     if(p.liveKey!==key){p.liveKey=key;el.className='nt-livecombo ki'+game+(capped?' capped':'')+(pct>=80?' near':'');el.firstChild.textContent=hitLabel(count);const bar=el.lastChild;bar.firstChild.style.width=pct+'%';bar.setAttribute('aria-valuenow',String(pct));bar.setAttribute('aria-label','Combo limit '+pct+'%'+(capped?', damage capped':''));el.setAttribute('aria-label',count+' hits, combo limit '+pct+'%');}}}
   // KI1 Ultimate (native-finisher-state.js ultimateCombo): ULTIMATE / n HITS for the record's A0 frames and voice
   // 1594 ("Ultimate Combo") when the record timer reaches 58 (8800B63C), in place of the ordinary combo name.
   const ultimate=this.world.sceneState.ultimateCombo;
   if(ultimate?.side===i&&this.world.t-ultimate.frame<0xA0){
    if(combo.ultimateFrame!==ultimate.frame){combo.ultimateFrame=ultimate.frame;combo.voiceAt=this.t+0xA0-0x58;combo.voice='ultimate';combo.live=false;}
    if(combo.voiceAt&&this.t>=combo.voiceAt){combo.voiceAt=0;this.playComboVoice('FINAL WARNING',{kind:'sound',game:1,id:0x1594,category:'announcer'});globalThis.KINarrator?.comboHits(this,i,ultimate.count,false);}
    if(this.dadAnnouncer){this.showDadCombo(p,i,ultimate.count,'FINAL WARNING',hitLabel(ultimate.count));return;}
    const key='ultimate:'+ultimate.frame+':'+game;
    if(p.comboKey!==key){p.comboKey=key;p.combo.className='nt-combo ki'+game+(this.app.reduceFlashing?'':' pop');p.combo.innerHTML=this.glyphHTML(game,NativeTest.glyphs(game,'ULTIMATE'));if(!this.announcers?.has(game))this.appendHitCount(p.combo,hitLabel(ultimate.count));p.combo.setAttribute('aria-label','Ultimate, '+ultimate.count+' hits');}
    return;
   }
   const live=count>=2&&(this.actors[i^1].read(0x2C)&16);
   if(live){if(!combo.live)combo.ultra=false;combo.count=count;combo.live=true;combo.until=this.t+120;if(this.world.sceneState.ultra)combo.ultra=true;}
   else{if(combo.live){combo.until=this.t+120;
     // arcade 8800B63C: the name is announced 24 frames after the combo ends (KI1 / KI2 share the voice table)
     // the clip is chosen now: a new hit before it plays resets the count
     if(combo.count>=3){combo.voiceAt=this.t+24;combo.voice=combo.ultra?10:Math.min(combo.count,12)-3;}}
    combo.live=false;if(count===1){combo.count=0;combo.until=0;}}
   if(combo.voiceAt&&this.t>=combo.voiceAt){combo.voiceAt=0;const n=combo.voice;
    // KI2's DCS only has the Ultra calls (1354 / 1358); its regular combo names come from KI1's announcer
    const voice={kind:'sound',game:a.definition.game===2&&n<10?1:a.definition.game,id:KINativeAudio.COMBO_VOICES[n],category:'announcer'};   // the announcer's own channel (KIDCS command)
    this.playComboVoice(n,voice);globalThis.KINarrator?.comboHits(this,i,combo.count,n===10);}   // screen reader: the hit count after the call
   // Combo text in the attacker's own arcade lettering (KI1 hud font, KI2 brush font)
   // The originals name the combo only once it is over; the count may tick up live
   const shown=combo.count>=2&&(combo.live||this.t<combo.until)?combo.count:0,named=shown>=3&&!combo.live;
   if(this.dadAnnouncer){this.showDadCombo(p,i,shown,named?KIDadAnnouncer.comboName(shown,combo.ultra):'',hitLabel(shown));return;}
   const comboKey=shown+':'+named+':'+a.definition.game+':'+!!combo.ultra;
   if(p.comboKey!==comboKey){p.comboKey=comboKey;p.combo.className='nt-combo ki'+a.definition.game+(named?' pop':'');
    const label=shown?shown+' HITS'+(named?' '+(combo.ultra?'ULTRA':NativeTest.comboName(shown))+' COMBO':''):'';
    p.combo.replaceChildren();
    if(shown&&!this.announcers?.has(game)){
     this.appendHitCount(p.combo,hitLabel(shown));
     if(named)p.combo.insertAdjacentHTML('beforeend',NativeTest.glyphs(game,(combo.ultra?'ULTRA':NativeTest.comboName(shown))+' COMBO'));
    }
    if(label)p.combo.setAttribute('aria-label',label);else p.combo.removeAttribute('aria-label');}
  });
  {const state=this.root.querySelector('.nt-match-state'),T=this.world.training;state.querySelector('.nt-clock-label').textContent=T?'Training':String(m.seconds);state.classList.toggle('nt-timer',!T);
  // centre the label / timer on the health bars (offset positions, unaffected by the page scale)
  const bar=this.root.querySelector('.nt-health');if(bar&&!this.stateAligned){let y=0;for(let e=bar;e&&e!==this.root;e=e.offsetParent)y+=e.offsetTop;if(y){this.stateAligned=true;state.style.top=(y+bar.offsetHeight/2)+'px';state.style.transform='translate(-50%,-50%)';}}}
  this.updateAssistStrengthHUD();
  this.updateBreakerDrill();
  this.teamCounts?.forEach((el,side)=>{
   const remaining=this.pick.teamRemaining[side];
   const left=m.phase==='over'&&!this.teamContinues()&&side!==m.winner?remaining-1:remaining;
   const total=this.pick.teamElimination.size,text=left+'/'+total;
   if(el.textContent!==text){el.textContent=text;el.setAttribute('aria-label','Player '+(side+1)+' · '+left+' of '+total+' fighters left');}
  });
  const banner=this.root.querySelector('.nt-banner'),finished=!this.world.training&&!this.teamContinues()&&['finish','over'].includes(m.phase);
  // READY is stepReadyFX's alone (the text banner used to show it too whenever the timer had run out with the round
  // still in its intro / bar-break, flashing the old READY after the new one); the banner keeps the result
  this.stepReadyFX();
  this.stepTitleFX();   // K.O. hides the text; a win banner pushes it down below itself
  {const movie=this.victoryMovieSpec(this.world);
   const result=finished&&!movie?.bossDeath&&(!movie||this.resultPresentation?.scene===this.world.sceneState)?(m.winner===null?'DRAW':'PLAYER '+(m.winner+1)+' WINS'):'';
   banner.toggleAttribute('data-no-i18n',!!globalThis.KILang?.englishFightCallouts);
   const text=globalThis.KILang?.fightCallout(result)??result;
   if(banner.dataset.text!==text){banner.dataset.text=text;banner.textContent=text;}}
  banner.hidden=!banner.dataset.text||this.titleShown==='ko'||!!this.recordEntry||!!this.menu?.el?.matches('.nt-match-options');banner.classList.toggle('nt-banner-low',!!this.titleShown&&this.titleShown!=='ko');
  this.updatePostFight();
  const error=this.errors.find(Boolean),alert=this.root.querySelector('.nt-alert');alert.hidden=!error;alert.textContent=error||'';
  this.readoutHint.textContent=Math.floor(this.readoutTick/180)%2&&(this.stage||this.stageId==='dojo')?(this.stage?'KI'+this.stage.definition.game+' · '+this.stage.definition.name+this.stageStatus.textContent:'Training Dojo · its own image, no stage frames loaded'):'Show/Hide Readout · Press '+KIInput.promptLabel('select')+' (hold on a gamepad)';this.updateInputs();if(this.readoutVisible||this.world.match.paused)this.refreshReadouts();
 }
 updateBreakerDrill(){
  if(!this.breakerDrill)return;
  const world=this.world;
  this.breakerDrill.hidden=!this.breakerPracticeActive()||world.match.paused;
  if(this.breakerDrill.hidden)return;
  this.breakerDrill.style.top=(this.root.querySelector('.nt-match-state').offsetTop+22)+'px';
  const result=world.sceneState.breakerFeedback?.[0];
  const pending=!!result&&world.t-result.frame<240;
  this.breakerFeedback.hidden=!pending;
  if(!pending)return;
  const levels=['Quick','Medium','Fierce'],classes={auto:'Auto-Double',linker:'Linker',manual:'Manual',opener:'Opener',finisher:'Finisher',breaker:'Breaker'};
  const attack=result.attack,level=levels[attack?.strength],kind=classes[attack?.kind];
  const move=[kind,level].filter(Boolean).join(' · ');
  const reasons={'no-window':'Outside the breaker window',strength:'Wrong strength'+(levels[result.attempt]?' — pressed '+levels[result.attempt]:''),locked:'Breaker lockout active',mixed:'Pressed more than one strength',unavailable:'Breaker input unavailable'};
  const text=result.success?(move?'Broke '+move:'Combo Broken'):(move?'Missed '+move:'Breaker Failed')+' — '+reasons[result.reason];
  if(this.breakerFeedback.textContent!==text)this.breakerFeedback.textContent=text;
  this.breakerFeedback.dataset.result=result.success?'success':'failure';
 }
 breakerPracticeActive(){
  const trainer=this.world?.trainers[1];
  return !!(this.world?.training&&trainer?.mode==='attack'&&trainer.drill.preset===0&&trainer.drill.attack==='combo'&&trainer.drill.style==='long');
 }
 breakerPracticeShortcut(){
  const B=KIInput.BTN,mask=B.PageUp|B.PageDown;
  const input=this.app.input,pad=input.players()[0];
  const pressed=(input.padWord(pad,true)&mask)===mask;
  const active=this.breakerPracticeActive()&&!this.world.match.paused;
  if(pressed&&!this.breakerChord&&active)this.world.trainers[1].requestComboRoute();
  this.breakerChord=pressed;
  return pressed&&active;
 }
 step(pads){
  if(this.netplay){this.stepNetplay(pads);return;}
  if(this.loadError){const B=KIInput.BTN,held=(pads[0]|pads[1])>>>0,now=held&~(this.failedPads??held);this.failedPads=held;if(now&(B.Start|B.A|B.Select))this.leaveFailedLoad();return;}
  if(this.blitzEntry?.step(pads)){this.previousStart=KIInput.BTN.Start;return;}   // consume solo Blitz confirmation before the fight
  if(!this.world||!this.loadingComplete||this.stageLoading||this.vsLoading)return;
  if(this.pick.teamElimination&&this.world.match.phase==='over'&&this.teamContinues()){
   const team=this.pick.teamElimination;team.complete(this.world.match.winner,this.actors);
   this.switchTeamFighters(team.pick(this.stageId));return;
  }
  if(this.stepVictoryMovie(pads))return;
  // watching a replay (js/ui/replays.js): the recorded controller words stand in for the live ones
  const replayFrame=this.replay?KIReplays.frame(this,pads):null;if(this.replay){if(!replayFrame){this.updateHUD();return;}pads=replayFrame.pads;}
  this.readoutTick++;const word=pads[0]|pads[1],commandMenu=!!globalThis.KICmdList&&this.menu instanceof KICmdList;
  const select=commandMenu?0:word&KIInput.BTN.Select;
  if(!this.replay&&this.stepSkullEyes(pads))return;
  // A gamepad's Select also carries Taunt (DEFAULT_PAD): there a tap taunts and a half-second hold toggles the
  // readout. Select alone (keyboard) still toggles on press.
  if(select&&!(word&KIInput.BTN.Taunt)){if(!this.previousSelect)this.toggleReadout();}else if(select&&(this.selectHeld=(this.selectHeld||0)+1)===30)this.toggleReadout();
  if(!select)this.selectHeld=0;this.previousSelect=select;const start=word&KIInput.BTN.Start;
  // Ultimate: once a finisher has ended, the winner (a human) may press Start to skip the arcade's result hold to PLAYER #
  // WINS. Only the winner's own pad: the loser watches it play out (their Start still pauses).
  const fresh=[0,1].map(i=>pads[i]&KIInput.BTN.Start&&!(this.previousStartPads?.[i]));this.previousStartPads=[0,1].map(i=>pads[i]&KIInput.BTN.Start);
  const sc=this.world.sceneState,winnerSide=sc.finisherWinner;let skipped=false;
  if(this.replay?!!(replayFrame.flags&1):sc.finisherEnding&&!this.world.training&&!this.world.match.paused&&(winnerSide===0||winnerSide===1)&&!this.pick[winnerSide]?.cpu&&fresh[winnerSide]){KINativeFinisherState.skip(this.world);skipped=true;}
  if(!this.replay&&start&&!this.previousStart&&!skipped&&!commandMenu&&!this.menu?.el?.matches('.nt-match-options'))this.pause(fresh[1]&&!fresh[0]?1:0);this.previousStart=start;
  const breakerShortcut=(this.breakerPracticeActive()||this.breakerChord)&&this.breakerPracticeShortcut();
  if(this.world.match.paused&&this.menu&&!commandMenu&&this.pausePage!=null){const B=KIInput.BTN,pad=(pads[0]|pads[1])>>>0,now=pad&~(this.pausePrev||0);this.pausePrev=pad;if(now&(B.PageUp|B.R)){this.turnPausePage(-1);return;}if(now&(B.PageDown|B.L)){this.turnPausePage(1);return;}}
  if(this.world.match.paused&&this.menu){this.simpleInput=null;this.simpleCombatInput=null;this.syncPauseAudio();this.menu.step(commandMenu?pads:pads.map(p=>p&~(KIInput.BTN.Select|(this.recordEntry||this.menu.el?.matches('.nt-match-options')?0:KIInput.BTN.Start))));this.updateHUD();return;}
  if(this.suppressUntilRelease&&!((pads[0]|pads[1])&~(KIInput.BTN.Start|KIInput.BTN.Select)))this.suppressUntilRelease=false;
  const held=[0,0];if(!this.suppressUntilRelease)for(let i=0;i<2;i++)for(const [key,bit]of mapping)if(pads[i]&KIInput.BTN[key])held[i]|=bit;
  this.taunt(pads);
  this.stepCameraStick();
  // Overcharged (Blitz): special meters stay full - KI1 +BB pips (5 for type 3), KI2 -1FB (192) or type 3's +F3 levels (6)
  this.stepBlitzHealth();   // Blitz Resistance (white health) and Double Edge (health drain)
  // the Ultimate Ladder's hidden challenger (pick.overpowered): the same, always, for that fighter only
  // and Insanity / Insanity+ (pick.fullMeter): the CPU's meter, the same way
  this.actors.slice(0,2).forEach((a,i)=>{if(!this.pick[i]?.overpowered&&!(this.pick[i]?.fullMeter&&!this.netplay))return;if(a.definition.game===1)a.write(0xBB,1,a.read(0)===3?5:3);else{if(a.read(0)===3)a.write(0xF3,1,6);a.write(-0x1FB,1,192);}});
  if(this.world.options.modifiers?.blitzOvercharged)for(const a of this.actors.slice(0,2)){if(a.definition.game===1)a.write(0xBB,1,a.read(0)===3?5:3);else if(a.read(0)===3)a.write(0xF3,1,6);else a.write(-0x1FB,1,192);}
  if(this.app.easyFinishers()&&!this.cameraStick){this.easy||=new KIEasyFinishers();const gamepads=this.app.input.players();for(let i=0;i<2;i++){
   if((i===0&&breakerShortcut)||(pads[i]&KIInput.ASSIST_MASK)||this.app.input.uses2013?.(i,gamepads[i]))continue;
   const actor=this.world.actors[i],opponent=this.world.actors[i^1],combo=actor.read(0x8D)>0&&!!(opponent.read(0x2C)&16);
   const word=this.easy.frame(i,gamepads[i],actor.definition,(actor.read(0x24)<<24)>>24,!this.pick[i].cpu&&!this.suppressUntilRelease&&(this.world.training||this.world.match.phase==='fight'),combo);if(word>=0)held[i]=word;
  }}else this.easy=null;
  if(breakerShortcut)for(const [key,bit] of mapping){
   const buttons=this.app.input.padFor(i)[key];
   if(buttons?.includes(6)||buttons?.includes(7))held[0]&=~bit;
  }
  // Training: R3 on a player's pad adds one pip / skull / KI2 meter level (testing; source caps)
  if(this.r3Pips&&!KIAccess.simpleSpecials&&this.world.training){const gps=this.app.input.players();for(let i=0;i<2;i++){const down=!!gps[i]?.buttons[11]?.pressed;
   if(down&&!this.r3Prev?.[i]&&!(pads[i]&KIInput.ASSIST_MASK)){const a=this.actors[i];if(a.definition.game===1)a.write(0xBB,1,Math.min(a.read(0)===3?5:3,a.read(0xBB)+1));else if(a.read(0)===3)a.write(0xF3,1,Math.min(6,a.read(0xF3)+1));else a.write(-0x1FB,1,Math.min(192,a.read(-0x1FB)+48));}
   (this.r3Prev||=[false,false])[i]=down;}}
  const priorX=this.holidayCosmetics?this.actors.slice(0,2).map(a=>a.read(4,4)|0):null;
  if(!this.replay&&KIAccess.simpleSpecials)this.stepSimpleSpecials(pads,held,breakerShortcut);
  else this.simpleInput=null;
  let comboOpeners;
  if(!this.replay&&KIAccess.simpleCombat)comboOpeners=this.stepSimpleCombat(pads,held,breakerShortcut);
  else this.simpleCombatInput=null;
  // replays: the recorded engine buttons replace this frame's (playback), or this frame is recorded
  if(this.replay){held[0]=replayFrame.held[0];held[1]=replayFrame.held[1];comboOpeners=replayFrame.comboOpeners;this.replay.advance();}else if(!this.pick.teamElimination)globalThis.KIReplays?.record(this,pads,held,skipped?1:0,comboOpeners);
  this.stepShadowFinisher();this.world.cpuHold=this.shadowFinish?.map(f=>!!f?.hold);
  this.world.step(held,comboOpeners);this.stepUltraSetup();this.stepShadowSiphon();this.ladderTick?.();   /* Rift Collapse: KIUltimateLadderUI collapseTick */
  if(priorX)this.holidayMotion=priorX.map((x,i)=>(this.actors[i].read(4,4)|0)-x);
  this.stepAnnouncer();this.extraImpacts?.step(this.world.t,this.wind());this.stepProps();if(!this.customMusic&&!this.gameOverMusic){if(this.world.training&&this.music&&!this.music.stagePlaylist){if(this.music.state==='stopped')this.music.restart();}   // training on an arcade stage: the stage's normal loop (1.0.3, player request); its danger / ending cues follow real matches only
   else if(!this.teamContinues()||!['finish','over'].includes(this.world.match.phase))this.music?.tick(this.actors,this.music.stagePlaylist?{...this.world.match,paused:this.musicPaused()}:this.world.training?null:this.world.match,this.world.sceneState);}this.stepGameOver();if(!this.teamContinues())this.stepRecords();if(!this.world.match.paused&&(this.world.training||!this.world.match.freeze)){// 3D stages: a No Mercy or Ultimate finisher (any finisher but Humiliation, 5; Ultras are not finishers) holds the camera
  // still from its first frame to the end of the round, so a victim thrown off screen leaves the screen as on a flat stage
  const fin=this.world.sceneState.finisher;if(fin&&fin!==5)this.stageCameraLock=true;else if(this.world.sceneState.teamFall)this.stageCameraLock=true;else if(!fin&&!['finisher','over'].includes(this.world.match.phase))this.stageCameraLock=false;
  if(this.stage){this.stage.cameraLocked=!!this.stageCameraLock;this.stage.cameraHeld=!!this.world.sceneState.teamFall;}this.stage?.advance(this.actors,this.t,this.stageAdvanceOptions());this.world.sceneState.turnDirection=this.stage?.turnDirection||0;}this.props?.stepWeather(this.stage?.view?.(this.actors));this.audio.flush(this.t);this.sideCallout();this.stepProximity();this.stepFightAlerts();this.updateHUD();
  if(this.t%6===0||this.world.match.paused){
   this.trainingControls.querySelector('[data-training=danger]').textContent=this.world.trainingOptions.dangerSide===undefined?'Danger / finisher test':'Danger test - Player '+(this.world.trainingOptions.dangerSide+1);
  const trainer=this.world.trainers[1];this.trainingControls.querySelector('[data-training=record]').textContent=trainer.recording?'Stop recording · '+trainer.record.length+' frames':'Record CPU combo · use P1 controls';
   this.trainingControls.querySelector('[data-training=status]').textContent=trainer.recording?'P1 controls now drive the CPU fighter. Press Stop recording when finished.':trainer.record.length?'Recorded combo: '+trainer.record.length+' frames. Recording loops it with a short pause.':(trainer.mode==='combo'&&!KINativeTraining.hasPreset(trainer.definition)?'Record a combo for this fighter. Presets: KI1 Jago, Fulgore, Orchid; KI2 Jago, Combo, Spinal, Tusk, Glacius, Fulgore, Kim Wu, Sabrewulf, Maya. ':'')+'Source input attempts: '+trainer.attempts+' · recognized: '+trainer.successes+'. Combo drills use source motions; record a sequence for a specific test.';
  }
 }
 // Submit ordinary controller words so the game's normal motion, cancel and meter rules still apply.
 // online (netplayAssist): the world to look at (a new copy every frame, so key says which match it is) and the side to help
 stepSimpleSpecials(pads,held,breakerShortcut,{world:w=this.world,key=w,sides=3}={}){
  const B=KIInput.BTN,states=this.simpleInput||=[{},{}];
  for(let i=0;i<2;i++){
   if(!(sides&(1<<i)))continue;
   const actor=w.actors[i],state=states[i],pad=pads[i];
   const down=!!(pad&B.Taunt)&&!(pad&B.Select),pressed=down&&!state.down;state.down=down;
   if(this.pick[i].cpu||actor.customFighter||this.suppressUntilRelease||w.match.paused||(!w.training&&w.match.phase!=='fight')||(i===0&&breakerShortcut)||(actor.read(0x2C)&16)){
    state.queue=null;continue;
   }
   if(state.world!==key||w.t<state.tick||state.definition!==actor.definition){state.queue=null;state.world=key;}
   state.tick=w.t;
   if(pressed){
    if(state.definition!==actor.definition){state.definition=actor.definition;state.moves=new KINativeInputs(actor.definition).list(0).flatMap(entry=>entry.release||entry.hold?[]:entry.motions.filter(motion=>!motion.unavailable&&motion.move>=28&&motion.move<80&&motion.steps.some(step=>step.op>0&&step.op<0x40)&&motion.steps.every(step=>step.op<0x40||step.op===0xE1)).map(motion=>({entry,motion})));}
    const facing=(actor.read(0x24)<<24)>>24,forward=facing>0?B.Right:B.Left;
    const slot=pad&B.Down?3:pad&forward?1:pad&(B.Left|B.Right)?2:0;
    const unique=[...new Map(state.moves.map(move=>[move.motion.move,move])).values()];
    const chosen=unique[slot%unique.length];
    state.queue=chosen&&KINativeTraining.compile(actor.definition,chosen.entry,chosen.motion,facing);
    state.index=0;state.facing=facing;
   }
   if(state.queue){
    const facing=(actor.read(0x24)<<24)>>24;
    if(facing!==state.facing)state.queue=null;
    else{held[i]=state.queue[state.index++];if(state.index===state.queue.length)state.queue=null;}
   }
  }
 }
 updateAssistStrengthHUD(){
  const panel=this.root.querySelector('.nt-assist-strength');
  const profiles=[0,1].map(i=>this.app.input.padFor(this.netplay?0:i));
  const bindings=profiles.map(pad=>pad.SimpleStrength?.[0]);
  const on=this.netplay?(this.netplayAssists()?(KIAccess.simpleCombat&1)<<this.netplay.side:0):KIAccess.simpleCombat;
  const sides=this.replay?[]:[0,1].filter(i=>(on&(1<<i))&&!this.pick[i]?.cpu&&(profiles[i].SimplePunchSpecial?.length||profiles[i].SimpleKickSpecial?.length));
  panel.hidden=!sides.length;
  if(panel.hidden)return;
  const values=sides.map(i=>this.assistStrength?.[i]??2),key=[...bindings,...sides,...values].join(',');
  if(panel.dataset.strength===key)return;
  panel.dataset.strength=key;
  panel.replaceChildren(...sides.map((side,i)=>{
   const binding=bindings[side],label=binding===undefined?'Unmapped':binding===10?'L3':binding===11?'R3':KIInput.bindingName(binding);
   const row=document.createElement('span'),strength=values[i],glyph=ASSIST_STRENGTHS[strength];
   row.setAttribute('aria-label',(sides.length>1?'Player '+(side+1)+' · ':'')+ASSIST_STRENGTH_NAMES[strength]+' special strength · '+label+' cycles strength');
   row.innerHTML=(sides.length>1?'<span class="np-who">P'+(side+1)+'</span>':'')+
    KIMoveIcons.button('P',glyph)+KIMoveIcons.button('K',glyph);
   const badge=document.createElement('span');badge.className='nt-strength-click';badge.textContent=label;row.appendChild(badge);
   return row;
  }));
 }
 stepSimpleCombat(pads,held,breakerShortcut,{world:w=this.world,key=w,sides=KIAccess.simpleCombat}={}){
  const B=KIInput.BTN,actions=KIInput.ASSIST_MASK&~(B.SimpleStrength|B.BufferedUltra|B.Layer);
  const specials=B.SimpleSpecial|B.SimplePower|B.SimplePunchSpecial|B.SimpleKickSpecial|KIInput.PUNCH_CHORDS|KIInput.KICK_CHORDS;
  const states=this.simpleCombatInput||=[{},{}];
  let comboOpeners;
  for(let i=0;i<2;i++){
   const actor=w.actors[i],opponent=w.actors[i^1],pad=pads[i];
   const facing=(actor.read(0x24)<<24)>>24;
   const strengths=this.assistStrength||=[2,2],strengthDown=this.assistStrengthDown||=[false,false];
   const click=!!(pad&B.SimpleStrength);
   if(click&&!strengthDown[i]&&(sides&(1<<i))&&!this.pick[i].cpu&&!this.suppressUntilRelease)
    strengths[i]=(strengths[i]+1)%3;
   strengthDown[i]=click;
   let state=states[i];
   if(state.world!==key||w.t<state.tick||state.definition!==actor.definition){
    state=states[i]={world:key,definition:actor.definition,down:0};
   }
   state.tick=w.t;
   const down=pad&actions,pressed=down&~state.down;
   state.down=down;
   const layerPressed=(pad&B.Layer)&&!state.layer;state.layer=!!(pad&B.Layer);
   const ki1Layout=this.app.input.easyReach2&&actor.definition.game===1;
   const ultraDown=!!(pad&B.BufferedUltra)&&!(ki1Layout&&pad&(KIInput.LAYER_FACES|KIInput.PUNCH_CHORDS|KIInput.KICK_CHORDS));
   const ultraPressed=ultraDown&&!state.ultraDown;
   state.ultraDown=ultraDown;
   const second=!!this.app.input.easyReach2;
   // All four face buttons (both schemes): held through a dizzy they mash it off (each new button press shortens it);
   // while being hit they send a combo breaker, tried again every few frames until one is taken.
   if(pad&B.EasyBreaker&&(sides&(1<<i))&&!this.pick[i].cpu&&!actor.customFighter&&!this.suppressUntilRelease&&
      !w.match.paused&&!w.sceneState.finisher&&!w.sceneState.ultra&&(w.training||w.match.phase==='fight')&&!(i===0&&breakerShortcut)){
    if(actor.read(0x91)&&!(actor.read(0x2C)&16)){held[i]=w.t&1?63:0;state.queue=null;state.combo=0;continue;}
    if(actor.read(0x2C)&16&&!(w.t<state.breakAt)){
     state.planner||=new KINativeTraining.Opponent(actor.definition);
     const plan=state.planner.plan(actor,opponent,w.context(i),true);
     if(plan){(comboOpeners||=[null,null])[i]=plan.pads.slice(0,-1);held[i]=plan.pads.at(-2)&63;state.breakAt=w.t+8;state.queue=null;state.combo=0;continue;}
    }
   }
   if(!(sides&(1<<i))||this.pick[i].cpu||actor.customFighter||this.suppressUntilRelease||
      this.app.input.focused===false||w.match.paused||w.movementLocked()||w.sceneState.finisher||w.sceneState.ultra||
      (!w.training&&w.match.phase!=='fight')||(i===0&&breakerShortcut)||(actor.read(0x2C)&16)||
      (held[i]&63)||(pad&B.Taunt)){
    state.queue=null;state.combo=0;state.ultraUntil=0;state.restart=false;continue;
   }
   if(state.facing!==facing||state.combo&&(w.t>=state.deadline||state.contact&&!(opponent.read(0x2C)&16))){
    state.restart=second&&state.combo&&w.t<state.deadline&&state.requests?.[0]==='advance';
    state.queue=null;state.combo=0;state.want=null;state.facing=facing;
   }
   if(state.restart&&w.t>=state.deadline)state.restart=false;
   // an opener that missed: once the fighter is back on the ground with no special move running for 8 frames, the combo
   // is over, so X, Y and B start a new attack instead of waiting out the combo timer
   if(state.combo&&!state.contact&&!(actor.read(0x2C)&6)){
    if((state.idle=(state.idle||0)+1)>=8){
     state.restart=second&&state.requests?.[0]==='advance';
     state.queue=null;state.combo=0;state.want=null;state.idle=0;
    }
   }
   else state.idle=0;
   if(pressed&B.CustomMove){
    const move=this.app.input.takeEasyReachMove?.(this.netplay?0:i);
    if(move&&KIEasyReachMappings.enabled(this.app.input,this.netplay?0:i)){
     state.planner||=new KINativeTraining.Opponent(actor.definition);
     const context=w.context(i),probe=this.assistMotionProbe(actor,opponent,context,state.planner.inputs);
     const words=KIEasyReachMappings.words(actor,opponent,move,strengths[i],context,{probe});
     if(words){
      (comboOpeners||=[null,null])[i]=words.slice(0,-1);held[i]=words.at(-2)&63;
      state.queue=null;state.combo=0;state.restart=false;state.want=null;
     }
     continue;
    }
   }
   const comboActive=actor.read(0x8D)>0&&!!(opponent.read(0x2C)&16);
   if(ultraPressed&&(comboActive||state.tapMode&&state.combo||pressed&B.SimpleTapCombo)){
    state.ultraUntil=w.t+90;
    state.ultraContact=comboActive;
   }
   if(state.ultraUntil&&comboActive)state.ultraContact=true;
   if(state.ultraUntil&&(!this.app.easyFinishers?.()||w.t>=state.ultraUntil||state.ultraContact&&!comboActive))state.ultraUntil=0;
   if(state.ultraUntil&&comboActive&&opponent.read(0x8F)&&opponent.read(0x54,2)<=(actor.definition.game===1?0x2000:0x1800)){
    const pick=state.ultraPick??=KIEasyFinishers.shortcuts(actor.definition).ultra;
    if(pick){
     const words=KINativeTraining.compile(actor.definition,pick.entry,pick.motion,facing)?.slice(0,-1);
     state.planner||=new KINativeTraining.Opponent(actor.definition);
     const command=words&&(!w.options.modifiers?.noPunch||!(words.at(-1)&7))&&this.assistMotionProbe(actor,opponent,w.context(i),state.planner.inputs)(words);
     if(command?.breakerKind==='finisher'&&command.move===pick.motion.move){
      (comboOpeners||=[null,null])[i]=words;held[i]=words.at(-1)&63;
      state.ultraUntil=0;state.combo=0;state.queue=null;
      continue;
     }
    }
   }
   const chord=pressed&(KIInput.PUNCH_CHORDS|KIInput.KICK_CHORDS);
   // Easy Reach 2 with RT held, one face button: Y Humiliation, X / A / B No Mercy 1 / 2 / 3 while that finisher is
   // allowed, otherwise an extra special (two face buttons make a powered special, below)
   const layer=second&&!!(pad&B.Layer);
   const ki1=ki1Layout;
   if(layer&&pressed&KIInput.LAYER_FACES&&!chord&&!(actor.read(0x2C)&6)){
    state.planner||=new KINativeTraining.Opponent(actor.definition);
    const words=this.layerWords(actor,opponent,w.context(i),state.planner.inputs,facing,pressed,strengths[i],ki1);
    if(words?.length||!ki1){
     state.queue=null;state.combo=0;state.want=null;
     if(words?.length){(comboOpeners||=[null,null])[i]=words;held[i]=words.at(-1)&63;}
     continue;
    }
   }
   if(ki1&&(pressed||layerPressed||state.ki1Motion)){
    const context=w.context(i);
    state.planner||=new KINativeTraining.Opponent(actor.definition);
    const inputs=state.planner.inputs;
    const probe=this.assistMotionProbe(actor,opponent,context,inputs);
    const shortcut=KIEasyReachKI1.select(actor,opponent,inputs,pad,pressed|(layerPressed?B.Layer:0),strengths[i],
     !!state.combo||comboActive,state,context,{probe});
    if(shortcut){
     if(shortcut.words){
      const words=shortcut.words.slice(0,-1);
      (comboOpeners||=[null,null])[i]=words;held[i]=words.at(-1)&63;
      state.queue=null;state.want=null;if(!shortcut.keepCombo)state.combo=0;
     }
     continue;
    }
   }
   // Easy Reach 2's A: guard whenever an attack is coming (low when the attacker is crouching on the ground), as the
   // training dummy's Always Block does; with nothing coming the stick still moves the fighter
   if(second&&pad&B.SimpleBlock&&!(pad&B.Layer)&&!state.queue&&(actor.read(0x5C)||opponent.read(0x2C)&4)){
    const low=opponent.read(0x2C)&1&&!opponent.read(0x98,4);
    held[i]=(held[i]&~0x3C0)|((opponent.read(4,4)|0)>=(actor.read(4,4)|0)?256:512)|(low?128:0);state.combo=0;continue;
   }
   // Easy Reach 2, during a combo: X asks for an auto-double, Y a linker and B an ender, sent at the next moment one is taken
   const asked=second&&state.combo&&!chord&&pressed&(B.SimpleTapCombo|B.SimplePunchSpecial|B.SimpleKickSpecial);
   if(asked)KINativeTraining.requestTap(state,pressed,w.t);
   const continuing=asked||!second&&state.combo&&state.tapMode&&!!(pressed&B.SimpleTapCombo)&&!(pressed&(specials|B.SimpleCombo));
   if(continuing&&!second)state.taps=Math.min(3-state.combo,state.taps+1);
   else if(pressed&~B.SimpleBlock&&!continuing){state.queue=null;state.combo=0;state.want=null;state.facing=facing;}
   if(pressed&(specials|B.SimpleBlock))state.restart=false;
   if(!pressed&&!state.combo&&!state.queue&&!state.restart)continue;
   const context=w.context(i);
   state.planner||=new KINativeTraining.Opponent(actor.definition);
   const directional=motion=>motion.steps.some(s=>s.op>0&&s.op<0x40);
   const resource=s=>(s.op===0xE5||s.op===0xF6)?s.min>0:s.op===0xED&&s.max>0;
   if(!continuing&&pressed&specials){
    if(actor.read(0x2C)&6)continue;
    const kind=second&&!layer&&KIInput.easyMove(chord);
    const named=kind&&KINativeTraining.easyReachMove(actor.definition,state.planner.inputs,kind,{actor,opponent,context,strength:strengths[i]});
    // fed to recognition on this frame, as the other specials are
    const namedWords=named&&KINativeTraining.compile(actor.definition,named.entry,named.motion,facing)?.slice(0,-1);
    if(namedWords?.length){(comboOpeners||=[null,null])[i]=namedWords;held[i]=namedWords.at(-1)&63;continue;}
    let attackType=pressed&(B.SimplePunchSpecial|KIInput.PUNCH_CHORDS)?7:pressed&(B.SimpleKickSpecial|KIInput.KICK_CHORDS)?56:63;
    // RT + two face buttons (Easy Reach 2): a powered special when one can be paid for (the pair's own attack first, else
    // the other), else the pair's usual move
    const list=powered=>{
    const allowed=new Set(powered?[0xE1,0xE5,0xED,0xF6]:[0xE1]);
    return state.planner.inputs.list(0).flatMap(entry=>entry.release||entry.hold||!(entry.mask&attackType)?[]:entry.motions.filter(motion=>
     !motion.unavailable&&directional(motion)&&(powered||attackType!==63||motion.move>=28&&motion.move<80)&&
     motion.steps.every(s=>s.op<0x40||allowed.has(s.op))&&motion.steps.some(resource)===powered&&
     (!powered||!actor.noShadowMoves&&motion.steps.filter(resource).every(s=>KINativeInputConditions.test(actor,opponent,s,context)))
    ).map(motion=>({entry,motion})));
    };
    let powered=!!(pressed&B.SimplePower)||layer&&!!chord,choices=list(powered);
    if(layer&&powered&&!(pressed&B.SimplePower)&&!choices.length&&attackType!==63){attackType^=63;choices=list(true);if(!choices.length){attackType^=63;choices=list(powered=false);}}
    if(attackType!==63){
     const rank=motion=>motion.steps.filter(s=>s.op>0&&s.op<0x40).length>1?0:1;
     choices.sort((a,b)=>rank(a.motion)-rank(b.motion));
    }
    const unique=[...new Map(choices.map(choice=>[choice.motion.move,choice])).values()];
    const forward=facing>0?B.Right:B.Left;
    const back=forward===B.Right?B.Left:B.Right;
    if(attackType!==63){
     const slot=(pad&forward)?1:(pad&back)?2:0;
     const extra=pressed&(KIInput.PUNCH_CHORDS|KIInput.KICK_CHORDS);
     const select=(index,strength,exact=false)=>this.directionalAssistSpecial(choices,actor,opponent,context,state.planner.inputs,facing,attackType,index,strength,exact);
     // Neutral chords cover commands four and five. Forward and back can reach the remaining commands.
     const extraSlot=KIInput.extraSlot(extra,second)+2*slot;
     const words=extra&&!(layer&&powered)?select(extraSlot,strengths[i],true)||select(slot,0):select(slot,strengths[i]);
     if(words){
      (comboOpeners||=[null,null])[i]=words;
      held[i]=words.at(-1)&63;
     }
    }else{
     const slot=pad&B.Down?3:pad&forward?1:pad&back?2:0;
     const chosen=unique[slot%unique.length];
     state.queue=chosen&&KINativeTraining.compile(actor.definition,chosen.entry,chosen.motion,facing);
    }
   }else if(!continuing&&(pressed&(B.SimpleCombo|B.SimpleTapCombo)||state.restart)){
    const air=KINativeInputControl.stance(actor,0)===3;
    if(second&&(pressed&B.SimpleTapCombo||state.restart)&&!(actor.read(0x2C)&4)){
     const normal=KINativeTraining.tapOpener(state.planner.inputs,air,actor,opponent);
     if(normal){
      KINativeTraining.startTaps(state,w.t,[0]);held[i]=normal;continue;
     }
    }
    // A single press starts a bounded opener → auto-double → ender route.
    if(actor.read(0x2C)&6||opponent.read(0x2C)&16)continue;
    const opener=simpleOpeners[actor.definition.game]?.[actor.definition.type];
    const plan=state.planner.plan(actor,opponent,{...context,
     trainingDrill:opener<28?'command':undefined,
     planScore:opener?(_,motion)=>motion.move===opener?1:0:null,
     motionFilter:(entry,motion)=>!entry.hold&&!motion.steps.some(resource)},false);
    if(plan){
      // Feed the motion to recognition on this frame without walking through its directions.
      (comboOpeners||=[null,null])[i]=plan.pads.slice(0,-1);
      held[i]=plan.pads.at(-2)&63;
      state.combo=1;state.deadline=w.t+100;state.hits=0;state.contact=false;
      if(second)KINativeTraining.startTaps(state,w.t,[0]);
      else{state.tapMode=!!(pressed&B.SimpleTapCombo);state.taps=0;state.want=null;state.queue=[0];}
      continue;
     }
    else {held[i]=1;if(second)KINativeTraining.startTaps(state,w.t,[0]);}
   }else if(second&&state.combo&&!state.queue){
    const hits=actor.read(0x8D);
    if(hits>state.hits&&(opponent.read(0x2C)&16))state.contact=true;
    if(state.requests?.length&&state.contact&&hits>state.hits&&KINativeInputControl.stance(actor,0)!==3){
     const probe=this.assistMotionProbe(actor,opponent,context,state.planner.inputs);
     const accepts=candidate=>probe(candidate.pads.slice(0,-1))?.move===candidate.move;
     const plan=KINativeTraining.tapFollowup(state,w.t,hits,(part,request)=>{
      const options=KINativeTraining.tapPlanOptions(part,request,state,
       (_,motion)=>!motion.steps.some(resource),accepts);
      const candidate=state.planner.plan(actor,opponent,{...context,...options},false);
      return candidate&&(request!=='advance'||accepts(candidate))?candidate:null;
     });
     if(plan){
      const words=plan.pads.slice(0,-1);
      (comboOpeners||=[null,null])[i]=words;held[i]=words.at(-1)&63;state.queue=[0];continue;
     }
    }
   }else if(state.combo&&!state.queue){
    const hits=actor.read(0x8D);
    if(hits>state.hits&&(opponent.read(0x2C)&16))state.contact=true;
    if(state.contact&&hits>state.hits&&(!state.tapMode||state.taps)){
     const plan=state.planner.plan(actor,opponent,{...context,motionFilter:(entry,motion)=>!entry.hold&&
      !motion.steps.some(resource)&&(state.combo===1?motion.steps.some(s=>s.op===0xE3):
       directional(motion)&&!motion.steps.some(s=>s.op===0xE3))},false);
     if(plan){
      state.queue=plan.pads;state.hits=hits;state.combo=state.combo===1?2:0;
      if(state.tapMode){state.taps--;state.deadline=w.t+100;}
     }
    }
   }
   if(state.queue){held[i]=state.queue.shift();if(!state.queue.length)state.queue=null;}
  }
  return comboOpeners;
 }
 assistMotionProbe(actor,opponent,context,inputs){
  const a=new KINative.Actor(actor.definition),o=new KINative.Actor(opponent.definition);
  const copy=(target,source)=>new Uint8Array(target.fields.buffer).set(new Uint8Array(source.fields.buffer));
  a.disabledMoves=actor.disabledMoves;a.noShadowMoves=actor.noShadowMoves;
  return words=>{
   const history=new KINative.InputHistory();history.push(0);
   for(const word of words)history.push(word);
   copy(a,actor);copy(o,opponent);
   return KINativeInputControl.tick(a,o,inputs,history,{...context,sceneState:null,inputState:{...context.inputState}});
  };
 }
 // Easy Reach 2, RT + one face button: the finisher on that button when it is allowed (Y Humiliation, X / A / B No Mercy
 // 1 / 2 / 3), otherwise an extra special from the end of the fighter's list (X and Y punches, B and A kicks). Words fed to
 // recognition on one frame, as the other specials are.
 layerWords(actor,opponent,context,inputs,facing,pressed,strength,finisherOnly=false){
  const B=KIInput.BTN,definition=actor.definition,kind=KIInput.layerFinisher(pressed),list=KIEasyFinishers.shortcuts(definition);
  const finisher=kind==='humil'?list.humil:list.fin[+kind.slice(3)-1]||list.fin[0];
  const ready=motion=>motion.steps.every(s=>s.op<0xE0||s.op===0xE0||s.op===0xE1||KINativeInputConditions.test(actor,opponent,s,context));
  if(finisher&&ready(finisher.motion))return KINativeTraining.compile(definition,finisher.entry,finisher.motion,facing)?.slice(0,-1);
  if(finisherOnly)return null;
  const attack=pressed&(B.SimpleTapCombo|B.SimplePunchSpecial)?7:56,isDirection=s=>s.op>0&&s.op<0x40,groups=new Map();
  for(const entry of inputs.list(0)){
   if(entry.release||entry.hold||!(entry.mask&attack))continue;
   for(const motion of entry.motions){
    if(motion.unavailable||!motion.steps.some(isDirection)||motion.steps.some(s=>s.op>=0x40&&s.op!==0xE1))continue;
    const key=motion.steps.map(s=>s.op===0xE1?s.max:s.op).join(',');
    if(!groups.has(key))groups.set(key,[]);groups.get(key).push({entry,motion});
   }
  }
  const rank=({motion})=>motion.steps.filter(isDirection).length>1?0:1;
  const ordered=[...groups.values()].sort((a,b)=>rank(a[0])-rank(b[0]));
  const group=ordered[ordered.length-1-(pressed&(B.SimplePunchSpecial|B.SimpleBlock)?1:0)]||ordered.at(-1);
  if(!group)return null;
  const level=mask=>mask&36?2:mask&18?1:0;
  const best=group.reduce((a,b)=>Math.abs(level(a.entry.mask)-strength)<=Math.abs(level(b.entry.mask)-strength)?a:b);
  return KINativeTraining.compile(definition,best.entry,best.motion,facing)?.slice(0,-1);
 }
 directionalAssistSpecial(choices,actor,opponent,context,inputs,facing,attackType,slot,strength,exact=false){
  const probe=this.assistMotionProbe(actor,opponent,context,inputs);
  const groups=new Map(),moves=new Set();
  for(const choice of choices){
   const pattern=choice.motion.steps.filter(step=>step.op<0x40||step.op===0xE1)
    .map(step=>step.op===0xE1?step.max:step.op).join(',');
   if(!groups.has(pattern))groups.set(pattern,[]);
   groups.get(pattern).push(choice);
  }
  const strengthOf=mask=>(mask&36)?2:(mask&18)?1:0;
  const preference=mask=>Math.abs(strengthOf(mask)-strength);
  let selected;
  for(const variants of groups.values()){
   let best;
   for(const {entry,motion} of variants){
    const words=KINativeTraining.compile(actor.definition,entry,motion,facing)?.slice(0,-1);
    if(!words)continue;
    const command=probe(words);
    if(command?.motionInputs?.kind!=='special'||!(command.attackMask&attackType)||moves.has(command.move))continue;
    const distance=preference(command.attackMask);
    if(!best||distance<best.distance)best={words,move:command.move,distance};
    if(distance===0)break;
   }
   if(!best)continue;
   moves.add(best.move);selected=best.words;
   if(moves.size>slot)break;
  }
  return !exact||moves.size>slot?selected:undefined;
 }
 stepProximity(){
  const w=this.world,volume=KIAccess.proximity;
  if(!volume||!w||w.match.paused||(!w.training&&w.match.phase!=='fight')||w.sceneState.ringOut||w.sceneState.finisher||this.vsLoading)return;
  if(w===this.proximityWorld&&w.t>=this.proximityTick&&w.t<this.proximityNext)return;
  const side=this.netplay?.side??0,own=w.actors[side],other=w.actors[side^1];
  if(!own||!other)return;
  const dx=(other.read(4,4)|0)-(own.read(4,4)|0),dz=(other.read(8,4)|0)-(own.read(8,4)|0);
  const near=1-Math.min(1,Math.hypot(dx,dz)/(256*320)),ctx=this.app.audio?.(),bus=this.app.sfxBus?.();
  if(!ctx||ctx.state!=='running'||!bus)return;
  const [p1,p2]=this.audio.screenX,screenDx=side===0?p2-p1:p1-p2;
  this.playFightCue(ctx,bus,360+460*near,(Number.isFinite(screenDx)?screenDx:dx/256)/160,volume);
  this.proximityWorld=w;this.proximityTick=w.t;this.proximityNext=w.t+Math.round(45-35*near);
 }
 playFightCue(ctx,bus,frequency,position,volume,type='sine'){
  const tone=ctx.createOscillator(),gain=ctx.createGain(),pan=ctx.createStereoPanner?.(),now=ctx.currentTime;
  tone.type=type;tone.frequency.value=frequency;gain.gain.setValueAtTime(0,now);
  gain.gain.linearRampToValueAtTime(volume*.12,now+.012);gain.gain.linearRampToValueAtTime(0,now+.085);
  tone.connect(gain);
  if(pan){pan.pan.value=Math.max(-1,Math.min(1,position));gain.connect(pan);pan.connect(bus);}else gain.connect(bus);
  tone.onended=()=>{tone.disconnect();gain.disconnect();pan?.disconnect();};
  tone.start(now);tone.stop(now+.09);
 }
 arenaWalls(){
  const w=this.world,p=w.options.arena;
  if(w.trainingWalls)return [-w.trainingWalls,w.trainingWalls];
  if(w.options.walls)return w.options.walls.map(x=>x*256);
  if(p&&!p.bridge){const edge=p.edge*256,origin=KINativeCamera.origin(p);return [p.min*256-origin-edge,p.max*256-origin+edge];}
  return null;
 }
 stepFightAlerts(){
  const levels=['jump','shot','wall','ledge'].map(cue=>KIAccess.cueVolume(cue)),w=this.world;
  if(!levels.some(Boolean)||!w||w.match.paused||(!w.training&&w.match.phase!=='fight')||w.sceneState.ringOut||w.sceneState.finisher){this.fightAlertState=null;return;}
  const side=this.netplay?.side??0,own=w.actors[side],opponent=w.actors[side^1],x=own.read(4,4)|0;
  const walls=this.arenaWalls(),near=48*256;
  const edge=walls?.findIndex(limit=>Math.abs(limit-x)<near)??-1;
  const data=w.ringOutData||w.ringOutDataKI1,arena=w.options.arena,origin=arena?KINativeCamera.origin(arena):0;
  const boundary=data?.boundary?.x,zone=data?.zone;
  const ledge=boundary?boundary.findIndex(limit=>Math.abs(limit-x)<near):zone?.timer&&walls?walls.findIndex(limit=>x>=Math.min(zone.min-origin,limit)-near&&x<=Math.max(zone.max-origin,limit)+near&&Math.abs(limit-x)<near):-1;
  const projectile=levels[1]&&w.actors.find((actor,index)=>index>=2&&actor?.read(0)===18&&actor.read(0x54)===(side^1));
  const ready=[(opponent.read(0x0C,4)|0)>12*256,!!projectile,edge>=0,ledge>=0].map((active,i)=>active&&levels[i]>0);
  const last=this.fightAlertState||[];
  this.fightAlertState=ready;
  if(!ready.some((active,i)=>active&&!last[i]))return;
  const ctx=this.app.audio?.(),bus=this.app.sfxBus?.();
  if(!ctx||ctx.state!=='running'||!bus)return;
  const positions=this.audio.screenX,pan=(positions[side^1]-positions[side])/160||0;
  const positionsByCue=[pan,projectile?Math.sign((projectile.read(4,4)|0)-x):0,edge===0?-1:1,ledge===0?-1:1];
  ready.forEach((active,i)=>{if(active&&!last[i])this.playFightCue(ctx,bus,[880,580,200,130][i],positionsByCue[i],levels[i],i===0?'sine':'triangle');});
 }
 rumbleImpact(event){
  const side=event.victim,session=this.netplay;
  if(!(event.damage>0)||side>1||this.replay||this.pick[side]?.cpu)return;
  if(session&&(session.spectating||session.bots||session.side!==side))return;
  const padSide=session?0:side,input=this.app.input;
  if(event.strength==null)input.rumbleDamage?.(padSide,event.damage);
  else input.rumbleHit?.(padSide,event.strength);
 }
 stepNetplay(pads){
  const session=this.netplay;
  if(session.resultMoviePending){
   if(this.stepVictoryMovie(pads))return;
   if(!this.resultReady(this.world)){this.updateHUD();return;}
   const {winner}=session.resultMoviePending;session.resultMoviePending=null;
   session.matchOver(winner,true);this.updateHUD();return;
  }
  if(session.menu){session.menu.step(pads);return;}   // after a match: Rematch / Character Select / Leave
  if(!session.match||session.ended)return;
  if(this.suppressUntilRelease&&!(pads[0]&~(KIInput.BTN.Start|KIInput.BTN.Select)))this.suppressUntilRelease=false;
  session.sample(this.netplayAssists()?()=>this.netplayAssist(pads[0]):this.engineWord(pads[0]));
 }
 engineWord(pad){let held=0;for(const [key,bit] of mapping)if(pad&KIInput.BTN[key])held|=bit;return held;}
 // Simplified Combat / Simplified Specials (Easy Reach) in an online match: this PC works out its own player's move and
 // sends the finished input (js/netplay/rollback.js), so the opponent's settings never matter. Player 1's assist settings
 // and controller drive whichever side this player is on. Never for a spectator.
 netplayAssists(){const s=this.netplay;return !!s&&!s.spectating&&!s.bots&&!!s.match?.ahead&&s.assists[s.side];}
 netplayAssist(pad){
  const side=this.netplay.side,B=KIInput.BTN,pads=[0,0],held=[0,0];pads[side]=pad;held[side]=this.engineWord(pad);
  // the match is only looked ahead while an assist button is held or an assist is still doing something
  const combat=this.simpleCombatInput?.[side],special=this.simpleInput?.[side];
  const busy=!!(combat&&(combat.combo||combat.queue||combat.restart||combat.ultraUntil||combat.ki1Motion))||!!special?.queue;
  const down=!!(pad&(KIInput.ASSIST_MASK|B.Taunt)),needed=down||busy||this.assistWasDown;this.assistWasDown=down;
  if(!needed)return held[side];
  const world=this.netplay.match.ahead(),on={world,key:this.netplay.match,sides:1<<side};
  if(world.match.phase==='over')return held[side];
  if(KIAccess.simpleSpecials)this.stepSimpleSpecials(pads,held,false,on);else this.simpleInput=null;
  let words=null;
  if(KIAccess.simpleCombat&1)words=this.stepSimpleCombat(pads,held,false,on)?.[side];else this.simpleCombatInput=null;
  return {pad:held[side]&1023,words};
 }
 presentNetplay(){
  this.stepAnnouncer();
  this.extraImpacts?.step(this.world.t,this.wind());
  this.stage?.advance(this.actors,this.t,this.stageAdvanceOptions());
  if(!this.teamContinues()||!['finish','over'].includes(this.world.match.phase))this.music?.tick(this.actors,this.world.match,this.world.sceneState);
  this.audio.flush(this.t);this.audio.updatePan();this.fighterCues?.updatePan();
  this.sideCallout();
  this.stepProximity();
  this.stepFightAlerts();
  this.updateHUD();
 }
 // Settings > Accessibility > Side Callouts: when the chosen player ends up on the other side of the opponent (a
 // cross-up, a jump over, a throw) the announcer says Left! or Right! - the side of the screen that player is now on,
 // panned to that side. The fighters must stay apart and switched for 10 frames, so a pass-through does not chatter.
 // SIDE_CALL_CLIPS: the arcade clips to use ({game, track}); until set, the browser voice says it.
 sideCallout(){const mode=globalThis.KIAccess?.sideCalls;if(!mode||mode==='off'||!this.audio){this.sideNow=null;return;}
  const p=mode==='p2'?1:0,x=this.audio.screenX,dx=(x[p]??960)-(x[1-p]??960);if(Math.abs(dx)<24){this.sidePending=0;return;}
  const side=dx<0?'left':'right';if(this.sideNow==null){this.sideNow=side;for(const c of Object.values(NativeTest.SIDE_CALL_CLIPS))if(c)this.app.sfxReady?.(c.game)?.then(pl=>pl?.load(c.track));return;}   // warm the clips   // the round start side is not called
  if(side===this.sideNow){this.sidePending=0;return;}if(++this.sidePending<10)return;this.sideNow=side;this.sidePending=0;this.playSideCall(side);}
 playSideCall(side){const clip=NativeTest.SIDE_CALL_CLIPS[side],player=clip&&this.app.sfx(clip.game);
  if(player?.index){player.load(clip.track).then(buf=>{if(!buf)return;const ctx=player.ctx,s=ctx.createBufferSource(),pan=ctx.createStereoPanner?.();s.buffer=buf;
   const bus=player.bus.announcer||player.bus.sfx;if(pan){pan.pan.value=side==='left'?-.8:.8;s.connect(pan);pan.connect(bus);}else s.connect(bus);s.start();});return;}
  try{const u=new SpeechSynthesisUtterance(side==='left'?'Left!':'Right!');u.rate=1.4;speechSynthesis.speak(u);}catch{}}
 // KI1 ring-out screen faller: 8801457C calls 88001E78 with screen x 160 (a3 = A00000), y = the clock's actor row (t0) and
 // +70 = 1000; below E6 (every KI1 stage) the faller keeps its current animation at scale 0700 (+58 / +5A), Eyedol excepted.
 drawRingOutFallerKI1(gl,s){
  const v=s.screen?.view;if(s.hideFaller||!v||v.actorY===null)return true;
  const i=s.side,a=this.actors[i],data=this.data[i],ch=this.pick[i].char,animation=a.read(0x34,2),frames=data.finisherBanks?.get(a.finisherBank)?.get(animation)||data.main.get(animation)||data.anyBank?.get(animation),f=KINativeFrames.select(frames,a.frame);if(!f)return true;
  const indexed=data.original.get(f.offset)?.blend==='add',original=!!data.art1x||indexed||!!f.colorIndexed,g=f.asset?f:original?data.original.get(f.offset):f;if(!g)return true;
  const dir=original?ch.costumeDir(this.pick[i].color).replace('_4x',''):ch.costumeDir(this.pick[i].color),tex=this.app.tex.get((g.asset?KINativeArtStreamKI2.asset(g,a.read(0x8C)&127,this.ki2ResolvedPalettes!==false):null)||'arcade/'+dir+'/'+(original?g.file:g.file.replace(/\.png$/,'.webp')));if(!tex)return true;
  const eyedol=a.definition.game===1&&a.definition.type===11,artScale=g.sourceScale||(original?1:4),scale=4.5*(eyedol?(a.read(0x58,2)||4096):0x700)/4096,fx=240+160*4.5,fy=v.actorY*4.5,flip=!!(a.read(0x24)&128);
  gl.draw(tex,flip?fx-(tex.w/artScale-g.x)*scale:fx-g.x*scale,fy-(tex.h/artScale-g.y)*scale,tex.w*scale/artScale,tex.h*scale/artScale,{flip,filter:true,add:g.blend==='add',...KICosmetics.appearance(this.pick[i],this.app.metaProfile),...(g.colorIndexed&&!(this.ki2ResolvedPalettes!==false&&g.previewPalette===(a.read(0x8C)&127))?{palette:this.app.tex.get(KINativeKI2StreamArt.paletteAsset),ramp:a.read(0x8C)&127,indexDiv:2,indexAlpha:true,fade:0}:g.indexedRamp?{palette:this.additivePalettes.get(2),ramp:a.read(0x8E),fade:a.read(0x97)}:{})});
  if(this.holidayCosmetics&&!indexed&&g.blend!=='add'){
   const width=tex.w*scale/artScale;
   const left=flip?fx-width+g.x*scale:fx-g.x*scale;
   KIHolidayCosmetics.drawHat(gl,this.app.tex,ch,g,left,fy-(tex.h/artScale-g.y)*scale,width,scale,flip,{frame:this.world.t,tex,speed:this.holidayMotion?.[i],track:(f.asset&&a.finisherBank!=null?a.finisherBank+':':'')+animation+'/'+a.frame});
  }
  return true;
 }
 // boss Gargos's burning art (stream 9, anim 170, shared by every KI2 fighter), for the defeat scene and his knock-off fall
 gargosBurnFrames(){return this._gargosBurn||=KINativeKI2StreamArt.banks['11:9']?.sections.find(x=>x.id===170)?.frames.map(f=>f?.asset?{...f,file:f.asset.split('/').at(-1)}:f)||null;}
 drawRingOut(gl){
  const s=this.world?.sceneState.ringOut;if(this.stageId==='dojo'||!this.ringOutRenderer?.draw(gl,s))return false;
  // the boss stages' knock-off movie takes the stage's purple / green tone (the falling fighter does not)
  const inv=!!this.pick?.toneStage;if(inv)gl.toneRect(240,0,1440,1080);
  if(s.game===1){this.drawRingOutFallerKI1(gl,s);gl.forceTone=inv;this.ringOutRenderer.drawLanding(gl,s);gl.flush();gl.forceTone=false;return true;}   // 8801457C order: picture, faller (88001E78), overlay (880147F4)
  const movie=s.movie,p=movie.pose;if(!movie.draw||!p)return true;
  // 3D model fighters (Santa Jago): their anim-170 art is streamed, not in data.main, so the sprite path below drew nothing.
  // Play the model's own spinning-victim clip (bank 8, anim 170) on the movie's pose instead.
  const model=s.game===2?this.fighterModels?.[s.side]:null;
  if(model?.loaded&&!model.nativeSpriteMap){model.draw({animation:170,bank:8,frame:p.frame},240+p.x*4.5,p.y*4.5,4.5*p.scale*(movie.actor.read(0x58,2)||4096)/4096,p.flip,KICosmetics.appearance(this.pick[s.side],this.app.metaProfile));return true;}
  const i=s.side,a=this.actors[i],data=this.data[i],ch=this.pick[i].char,animation=a.definition.game===2?170:180;
  // Boss Gargos (CPU-run KI2 Gargos) knocked off falls on fire: stream 9's anim 170 (the burning tumble every KI2 fighter's
  // stream-9 entry points at) in place of his own stream-8 fall. User report from the arcade, 2026-11-27.
  const burning=a.definition.game===2&&a.definition.type===11&&!!this.world.players?.[i]?.cpu?KINativeKI2StreamArt.banks['11:9']?.sections.find(x=>x.id===170)?.frames.map(f=>f?.asset?{...f,file:f.asset.split('/').at(-1)}:f):null;
  // the fighter's own ramp +8C: boss Gargos's launch script (88031B0C, op 12 8C 56) sets 86, the fire palette the board
  // draws his burning fall in (original KI2 board, Dungeon Lair knock-off)
  const ramp=movie.actor.read(0x8C)&127;
  // A KI1 victim's anim 180 (stream 13) is 11 frames: 1-4 tumble away from the camera (the knock-off fall), 5-11 face it
  // spread out (the splat against the screen, native-stage-fall.js). The KI2 movie counts 1..24, which landed a KI1
  // faller on the splat frames for most of its fall: it loops the four falling frames instead.
  const frames=burning||(a.definition.game===2?data.main.get(animation):data.finisherBanks?.get(13)?.get(animation)),f=KINativeFrames.select(frames,a.definition.game===2||burning?p.frame:(Math.max(1,p.frame)-1)%4+1);if(!f)return true;
  const indexed=data.original.get(f.offset)?.blend==='add',original=!!data.art1x||indexed||!!f.colorIndexed,g=f.asset?f:original?data.original.get(f.offset):f;if(!g)return true;
  const dir=original?ch.costumeDir(this.pick[i].color).replace('_4x',''):ch.costumeDir(this.pick[i].color),tex=this.app.tex.get((g.asset?KINativeArtStreamKI2.asset(g,ramp,this.ki2ResolvedPalettes!==false):null)||'arcade/'+dir+'/'+(original?g.file:g.file.replace(/\.png$/,'.webp')));if(!tex)return true;
  const artScale=g.sourceScale||(original?1:4),scale=4.5*p.scale*(movie.actor.read(0x58,2)||4096)/4096,fx=240+p.x*4.5,fy=p.y*4.5;
  gl.draw(tex,p.flip?fx-(tex.w/artScale-g.x)*scale:fx-g.x*scale,fy-(tex.h/artScale-g.y)*scale,tex.w*scale/artScale,tex.h*scale/artScale,{flip:p.flip,filter:true,add:g.blend==='add',...KICosmetics.appearance(this.pick[i],this.app.metaProfile),...(g.colorIndexed&&!(this.ki2ResolvedPalettes!==false&&g.previewPalette===(ramp))?{palette:this.app.tex.get(KINativeKI2StreamArt.paletteAsset),ramp:ramp,indexDiv:2,indexAlpha:true,fade:0}:g.indexedRamp?{palette:this.additivePalettes.get(2),ramp:a.read(0x8E),fade:a.read(0x97)}:{})});
  return true;
 }
 // Developer > Gameplay Tools > Experimental > Fighter Shapes (access.js), for low vision: each fighter's body (its hurt shape) as a solid
 // shape, Player 1 dark blue and Player 2 bright red, and every live attack box filled by the strength of the button
 // that started it (light blue quick, yellow medium, pink-red fierce; white when the move has none, e.g. a throw), all
 // edged in white so they hold against the stage and each other. 'overlay' draws them see-through over the art;
 // 'blocks' solid, with the fighters' art left out (drawPose) and the stage dimmed.
 drawShapeView(gl,view,place,shake,mode){
  const world=this.world,actors=world.actors,distance=world.context(0).fighterDistance,solid=mode==='blocks',alpha=solid?1:.55;
  const BODY=[[.05,.15,.75],[1,.1,.1]],STRENGTH=[[.45,.85,1],[1,.92,.1],[1,.3,.55]],UNKNOWN=[1,1,1],EDGE=[1,1,1,1];
  const screen=(polygon,o)=>{const s=o.scale||view.scale;return polygon.map(([x,y])=>[o.x+x*s,o.y+shake-y*s]);};
  const fill=(points,color)=>{   // convex polygon, as horizontal strips
   const ys=points.map(p=>p[1]),top=Math.floor(Math.min(...ys)),bottom=Math.ceil(Math.max(...ys));
   for(let y=top;y<bottom;y+=2){const c=y+1;let lo=Infinity,hi=-Infinity;
    for(let k=0;k<points.length;k++){const [x0,y0]=points[k],[x1,y1]=points[(k+1)%points.length];if((y0<=c&&y1>c)||(y1<=c&&y0>c)){const x=x0+(c-y0)*(x1-x0)/(y1-y0);lo=Math.min(lo,x);hi=Math.max(hi,x);}}
    if(hi>lo)gl.rect(lo,y,hi-lo,2,[...color,alpha]);}};
  const edgeIn=(points,width,tint)=>{for(let k=0;k<points.length;k++){const [x,y]=points[k],[ex,ey]=points[(k+1)%points.length],dx=ex-x,dy=ey-y,length=Math.hypot(dx,dy);if(!length)continue;
   gl.draw(gl.white,x,y-width/2,length,width,{tint,rotation:Math.atan2(dy,dx),pivotX:x,pivotY:y,add:false});}},edge=(points,width)=>edgeIn(points,width,EDGE);
  // the strength (0 quick, 1 medium, 2 fierce) of the move an actor is in: the fighter's own, a projectile's owner's
  const strength=index=>{const a=actors[index],owner=index<2?a:actors[a.read(0x54)];const r=owner?.breakerAttack;if(r==null)return null;
   if(index>=2)return r.strength??null;return r.move===(owner.definition.game===2?owner.read(-0x180):owner.read(0x1E))?r.strength??null:null;};
  gl.mode(false);const attacks=[],GREEN=[.1,1,.25,1],blink=((world.t/3)|0)%2===0||this.app.reduceFlashing;
  for(let index=0;index<actors.length;index++){const a=actors[index];if(!a?.read(0))continue;
   const boxes=KINativeCollision.overlayShapes(world.pool,a,index,distance);
   // a fighter's attack area for its whole move (attackArea), filled from the move's first frame; its edge flashes
   // green while the move's hit window is open (a live attack box) and is white otherwise
   const area=index<2?this.attackArea(index,a):null;
   if(!boxes.hurt.length&&!boxes.hit.length&&!area)continue;
   const origin=index<2&&view.project?.(index)||place(a.read(4,4),a.read(0x0C,4),a.read(8,4));
   if(area){const s=strength(index),color=STRENGTH[s]||UNKNOWN,live=boxes.hit.length>0,flip=!!(a.read(0x24)&4);
    for(const polygon of area.polygons)attacks.push([screen(flip===area.flip?polygon:polygon.map(([x,y])=>[-x,y]),origin),color,live]);}
   // a fighter just struck flashes orange, one that blocked flashes white (onImpact records it for SHAPE_FLASH frames;
   // blinking every 3 frames, steady with Reduce Flashing)
   const flash=index<2&&this.shapeFlash?.[index],left=flash?flash.until-world.t:0,lit=left>0&&left<=SHAPE_FLASH&&(this.app.reduceFlashing||((SHAPE_FLASH-left)/3|0)%2===0);
   if(index<2&&boxes.hurt[0]){const p=screen(boxes.hurt[0],origin);fill(p,lit?(flash.blocked?[1,1,1]:[1,.55,0]):BODY[index]);edge(p,3);}
   const s=strength(index),color=STRENGTH[s]||UNKNOWN;for(const polygon of boxes.hit)attacks.push([screen(polygon,origin),color,true]);}
  for(const [p,color,live] of attacks){fill(p,color);if(live&&blink)edgeIn(p,6,GREEN);else edge(p,live?3:5);}
 }
 // The attack boxes a fighter's move makes over its whole animation, in the fighter's own frame (cached per fighter
 // type and move): the move is run once in a scratch world (training, opponent far away) and every live box of the
 // mover's is collected, with the facing it was recorded in. null when the move makes none (or for custom fighters).
 attackArea(index,a){
  if(a.customFighter)return null;const game=a.definition.game,move=game===2?a.read(-0x180):a.read(0x1E);if(!move)return null;
  // the move id stays set after the move ends (only a block or a reaction clears it): the move is still running while
  // the drawn animation (+1C) is the move's own; idle (0), walking (1) and anything else end the area
  let animation;try{animation=a.definition.move(move).animation;}catch{return null;}if(a.read(0x1C)!==animation)return null;
  const key=game+':'+a.definition.type+':'+index+':'+move,cache=this.attackAreas||=new Map();if(cache.has(key))return cache.get(key);
  let area=null;
  try{const w=this.areaWorld||=new KINativeWorld(this.world.actors.slice(0,2).map(f=>f.definition),{training:true}),me=w.actors[index],other=w.actors[index^1];
   w.resetActor(0);w.resetActor(1);w.pool.bytes.fill(0);other.write(4,4,(index?-400:400)*256|0);
   const current=()=>game===2?me.read(-0x180):me.read(0x1E),seen=new Map();let flip=!!(me.read(0x24)&4);
   if(w.runMove(index,move))for(let f=0;f<240;f++){w.step([0,0]);if(f>2&&(current()!==move||me.read(0x1C)!==animation))break;
    flip=!!(me.read(0x24)&4);for(const polygon of KINativeCollision.overlayShapes(w.pool,me,index,1<<30).hit)seen.set(JSON.stringify(polygon),polygon);}
   if(seen.size)area={polygons:[...seen.values()],flip};}catch(e){area=null;}
  cache.set(key,area);return area;
 }
 // Plain Stage guides: tall yellow lines at the fighters' walking limits (training walls, a 3D stage's walls, or the
 // arena's constrain limits as KINativeCamera.constrain sets them) and orange lines on the ground where a knock-off can
 // happen (KI2 / KI1 ring-out data: outside a boundary, a zone's x range, or kind 5's +-0x14000), at the fighters' depth.
 drawStageGuides(gl,view,place,shake){
  const w=this.world;if(!w?.actors)return;const z=((w.actors[0].read(8,4)|0)+(w.actors[1].read(8,4)|0))>>1;
  const walls=this.arenaWalls(),p=w.options.arena;
  const ground=(x0,x1,color)=>{const n=24;let prev=null;for(let k=0;k<=n;k++){const q=place(x0+(x1-x0)*k/n,0,z),pt=[q.x,q.y+shake];
   if(prev){const dx=pt[0]-prev[0],dy=pt[1]-prev[1],len=Math.hypot(dx,dy);if(len)gl.draw(gl.white,prev[0],prev[1]-4,len,8,{tint:color,rotation:Math.atan2(dy,dx),pivotX:prev[0],pivotY:prev[1],add:false});}prev=pt;}};
  gl.mode(false);
  if(walls)ground(walls[0],walls[1],[.35,.35,.4,1]);   // the floor
  const d=w.ringOutData||w.ringOutDataKI1,ORANGE=[1,.5,0,1],far=0x30000;
  // Knock-off areas often lie at or past the walking walls (KI1 3D stages: boundary = walls, +-560; KI2 stage 0 / 4
  // zones 506..770 / -3100..-604 against walls +-381 / +-408): the fighter is launched over the edge. An area is drawn
  // clipped to the floor; one wholly past a wall is marked as the last 64 units of floor before that wall (an
  // approximation of where the launch has to start).
  // KI2 3D stages 6-10 put their boundary 2-4 units inside the walls and stage 12's zone overlaps its wall by 19: a
  // stretch that narrow is widened to 32 units from the wall it touches, so it can be seen
  const MIN=32*256,zone=(lo,hi)=>{if(walls){if(lo>=walls[1]){lo=walls[1]-64*256;hi=walls[1];}else if(hi<=walls[0]){lo=walls[0];hi=walls[0]+64*256;}else{lo=Math.max(lo,walls[0]);hi=Math.min(hi,walls[1]);}
    if(hi-lo<MIN){if(lo<=walls[0])hi=walls[0]+MIN;else if(hi>=walls[1])lo=walls[1]-MIN;else{const m=(lo+hi)/2;lo=m-MIN/2;hi=m+MIN/2;}}}ground(lo,hi,ORANGE);};
  if(d){if(d.boundary){zone(d.boundary.x[0]-far,d.boundary.x[0]);zone(d.boundary.x[1],d.boundary.x[1]+far);}
   // a KI2 zone is in arena coordinates: world x + the arena origin (native-ringout-world-ki2 detect)
   else if(d.kind===5)zone(-0x14000,0x14000);else if(d.zone?.timer){const o=p?KINativeCamera.origin(p):0;zone(d.zone.min-o,d.zone.max-o);}}
  if(walls)for(const x of walls){const b=place(x,0,z),t=place(x,200*256,z);gl.rect(b.x-5,Math.min(t.y,b.y)+shake,10,Math.abs(b.y-t.y),[1,.9,0,1]);}
 }
 drawCollisionOverlay(gl,view,place,shake){
  const world=this.world,actors=world.actors,distance=world.context(0).fighterDistance;
  const outline=(polygon,position,color)=>{
   const scale=position.scale||view.scale;
   for(let index=0;index<polygon.length;index++){
    const [x,y]=polygon[index],[endX,endY]=polygon[(index+1)%polygon.length];
    const dx=(endX-x)*scale,dy=(y-endY)*scale,length=Math.hypot(dx,dy);
    if(!length)continue;
    const left=position.x+x*scale,top=position.y+shake-y*scale;
    gl.draw(gl.white,left,top-1.25,length,2.5,{tint:color,rotation:Math.atan2(dy,dx),pivotX:left,pivotY:top,add:false});
   }
  };
  const hurt=[.15,.8,1,1],hit=[1,.25,.3,1],shapes=[];
  for(let index=0;index<actors.length;index++){
   const actor=actors[index];
   if(!actor?.read(0))continue;
   const boxes=KINativeCollision.overlayShapes(world.pool,actor,index,distance);
   if(!boxes.hurt.length&&!boxes.hit.length)continue;
   const origin=index<2&&view.project?.(index)||place(actor.read(4,4),actor.read(0x0C,4),actor.read(8,4));
   shapes.push({boxes,origin});
  }
  for(const shot of world.customShots){
   if(shot.spent)continue;
   const frame=KINativeCustomFighter.shotFrame(shot),pack=actors[shot.side].customFighter;
   const hitboxes=pack.collision[shot.spec.animation+'/'+frame]?.hit;
   if(hitboxes?.length)shapes.push({boxes:{hurt:[],hit:KINativeCollision.rectanglePolygons(hitboxes,shot.flip)},origin:place(shot.x,shot.y,shot.z)});
  }
  for(const {boxes,origin} of shapes)for(const polygon of boxes.hurt)outline(polygon,origin,hurt);
  for(const {boxes,origin} of shapes)for(const polygon of boxes.hit)outline(polygon,origin,hit);
 }
 stageAdvanceOptions(){
  const scene=this.world?.sceneState,ring=scene?.ringOut;
  if(scene?.teamFall)return {ringOut:{faller:scene.teamFall.side,ownDepth:true}};   // drawn behind the stage's edge; the camera is held
  return ring&&!ring.screen&&!ring.movie?{ringOut:{faller:ring.side}}:undefined;
 }
 drawBlood(gl,place,shake,side){
  // Sparks / blood particles (original-resolution boot effect art of the emitting game, emitter palette)
  if(this.world&&this.effects)for(const p of this.world.sparks.particles){if((p.drawRank===1)!==(side===null)||(side!==null&&p.ownerIndex!==side))continue;if(this.actors[p.ownerIndex]?.animationEditPose?.particles==='hide')continue;
   if(this.sweets&&this.sweetSides.has(p.ownerIndex)){const seen=this.sweetSeen||=new WeakSet();   // sweets instead of blood
    if(!seen.has(p)){seen.add(p);const d=(p.read(0x7C,2)<<16>>16)||1;this.sweets.spawn(p.read(4,4)|0,p.read(0x0C,4)|0,p.read(8,4)|0,Math.sign(d));}continue;}
   const list=this.effects.get(p.definition.game)?.get(p.palette)?.get(p.read(0x34,2)),g=KINativeFrames.select(list,p.frame),tex=g?.asset&&this.app.tex.get(g.asset);if(!tex)continue;
   // Finisher editor blood placement (KIAnimationEdits.blood): rotate the path about the spawn point, offset, scale and
   // optionally carry it with the victim. Each particle remembers its spawn point and the victim's position then.
   let px=p.read(4,4)|0,py=p.read(0x0C,4)|0,pz=p.read(8,4)|0,size=1;const owner=this.actors[p.ownerIndex],blood=owner?.animationEditPose?.blood;
   const tracks=this.bloodTracks||=new WeakMap();let r=tracks.get(p);if(!r&&owner){r={x:px,y:py,ox:owner.read(4,4)|0,oy:owner.read(0x0C,4)|0,oz:owner.read(8,4)|0};tracks.set(p,r);}
   if(blood&&r){const face=owner.read(0x24)&128?-1:1,a=blood.angle*Math.PI/180*face,c=Math.cos(a),s=Math.sin(a),dx=px-r.x,dy=py-r.y;size=blood.scale;
    px=Math.round(r.x+(dx*c-dy*s)*size+blood.x*256*face);py=Math.round(r.y+(dx*s+dy*c)*size+blood.y*256);
    if(blood.track){px+=(owner.read(4,4)|0)-r.ox;py+=(owner.read(0x0C,4)|0)-r.oy;pz+=(owner.read(8,4)|0)-r.oz;}}
   const at=place(px,py,pz),scale=at.scale*size,fx=at.x,fy=at.y+shake,flip=!!(p.read(0x24)&128);
   gl.draw(tex,flip?fx-(tex.w-g.x)*scale:fx-g.x*scale,fy-(tex.h-g.y)*scale,tex.w*scale,tex.h*scale,{flip,add:g.blend==='add',filter:true,blood:true});
  }
 }
 draw(){
  if(this.disposed)return;   // its textures are freed; the next screen has not taken over yet
  const predicted=this.netplay?.match?.predicted;
  if(!predicted||this.netplay.match.complete){this.drawFight();return;}
  const confirmed=this.world;
  this.world=predicted;
  try{this.drawFight();}finally{this.world=confirmed;}
 }
 drawFight(){
  const shakeScale=globalThis.KIAccess?.shake??1,hitShake=Math.max(-7,Math.min(7,this.world?.hitShakeY||0))*4.5,shake=((this.shakeTicks?Math.sin(this.t*2.3)*Math.min(4,this.shakeTicks):0)+(this.propShake||0)+hitShake)*shakeScale;   // Settings > Accessibility > Screen Shake
  const movie=this.victoryMovie;
  if(movie?.canDraw&&movie.scene===this.world?.sceneState&&movie.player.loaded&&(movie.player.game===1||movie.player.board.movieStarted)&&(!movie.done||movie.player.texture)){
   if(movie.done){
    const gl=this.app.gl;gl.begin([1920,1080]);gl.draw(movie.player.texture,240,0,1440,1080);gl.end();
   }else{
    movie.player.draw();
    if(movie.player.presenting&&this.resultPresentation?.scene!==movie.scene){this.beginResultCallout(this.world);this.updateHUD();}
   }
   return;
  }
  const silhouettes=!!globalThis.KIAccess?.silhouettes,gl=this.app.gl,art=!silhouettes&&!!this.world?.options.modifiers?.bloodGrayscale;
  if(this.artFilter!==art){this.artFilter=art;this.root.style.filter=art?'grayscale(1)':'';}
  gl.begin([1920,1080],this.world?.t??this.t,art);gl.rect(240,0,1440,1080,[0.025,0.035,0.06,1]);
  if(this.drawRingOut(gl)){const pulse=this.world&&KINativeScreenEffects.pulse(this.world.sceneState);if(pulse){if(this.app.reduceFlashing){gl.mode(false);gl.rect(240,0,1440,1080,[...pulse.color.slice(0,3),.16*Math.min(1,(this.world.sceneState.pulseWord&255)/31)]);}else gl.pulseRect(240,0,1440,1080,pulse);}
   // the combo titles / hit count stay up over the knock-off screen (an Ultra that knocks the victim off is still named)
   for(const a of this.announcers?.values()||[]){gl.mode(false);a.draw([240,0,1440,1080]);}
   gl.clip(null);gl.mode(false);gl.end();return;}
  let view={center:0,scale:4,floor:900};this.wide=false;
  const dojo=!!(this.stageId==='dojo'&&this.dojoTex&&this.actors);
  if(this.stage&&this.actors&&!dojo){this.stage.shakeY=((this.propShake||0)+hitShake)*shakeScale;if(this.music?.stagePlaylist){this.music.setPaused(this.musicPaused());this.stepGameOver();}this.stage.setPaused?.(!!this.world?.match.paused);this.stage.match=this.world?.training?null:this.world?.match;view=this.stage.draw(gl,this.actors,this.t);const definition=this.stage.definition,live3D=!!(definition?.model||definition?.stage3d&&definition.port!=='ki2-bridge');
   this.wide=live3D&&KINativeStage.widescreen()&&!!this.stage.hasSides?.();
   if(!this.app.commandBezelEnabled?.()&&!silhouettes&&!globalThis.KIAccess?.plainStage){
    if(this.wide)this.app.wideRequest='stage';
    else if(!live3D){
     this.app.wideRequest=KINativeStage.sideStyle();
     if(this.app.wideRequest==='blur'){
      if(this.stage.drawSides)this.stage.drawSides(gl,view);
      else KINativeStage.mirrorEdges(gl,this.stage.texture);
     }
    }
   }if(!silhouettes&&this.pick?.toneStage){
    if(this.wide||this.app.wideRequest==='blur')gl.toneRect(0,0,1920,1080);
    else gl.toneRect(...(view.viewport||[240,0,1440,1080]));
   }gl.clip(this.clipRect(view));if(!silhouettes)this.drawWeather(gl,view.viewport,0,(view.center||0)*(view.scale||4.5));if(this.world&&!this.netplay)this.world.viewCenter=view.center;}
  if(dojo){
   // Dojo backdrop at stage zoom: fills the height 1.4x, scrolls with the camera (world x 0 = image centre) and
   // sets the training walls to its width (world.trainingWalls, in arcade units).
   const v=view?.viewport||[240,0,1440,1080],scale=view?.scale||4.5,h=v[3]*1.4,w=h*this.dojoTex.w/this.dojoTex.h;
   // Training camera follows the fighters' midpoint, clamped to the dojo image (fighters are drawn with this view)
   const mid=((this.actors[0].read(4,4)|0)+(this.actors[1].read(4,4)|0))/512,room=Math.max(0,(w-v[2])/2/scale),center=Math.max(-room,Math.min(room,mid));
   view={viewport:v,floor:900,scale,center};gl.clip(v);this.world.viewCenter=center;
   const x=v[0]+v[2]/2-w/2-center*scale;gl.draw(this.dojoTex,Math.min(v[0],Math.max(v[0]+v[2]-w,x)),v[1]+v[3]-h-v[3]*0.04+shake,w,h,{add:false});this.drawWeather(gl,v,0,center*scale);   // shakes with the fighters
   this.world.trainingWalls=Math.round((w/scale/2-24)*256);}
  else if(!this.stage){for(let x=0;x<1920;x+=80)gl.rect(x,390,1,530,[0.1,0.16,0.23,1]);for(let y=400;y<=920;y+=80)gl.rect(0,y,1920,1,[0.1,0.16,0.23,1]);gl.rect(0,900+shake,1920,3,[0.3,0.65,0.8,1]);}
  // world point (24.8) -> view position and scale: the stage projection when it has one (flat stages place fighters
  // through the arcade rig), else the linear camera; effects use it so they land on the fighters
  this.lastView=view;
  const place=(x,y,z=0)=>{x|=0;y|=0;z|=0;return view.point?view.point(x,y,z):{x:960+(x/256-view.center)*view.scale,y:view.floor-(y/256)*view.scale,scale:view.scale};};
  // Ultimate: Kim Wu's dragon shrine (KI2 Dojo, native-shrine-ki2.js), at its fixed spot (stage.fixedPoint), behind the
  // fighters and behind any fence in front of it: its 3D model, or its pictures while that is missing. The 512px renders put the shrine's 390px-wide body over its 68px world
  // span, base at row 435, centre at column 256. A knock-off's stage cover paints over it, so it is drawn again after that.
  const drawShrine=()=>{const p=this.stage?.fixedView;if(!this.world?.options.shrine||!this.actors||!p)return;const S=KINativeShrineKI2;
   if(this.stage.drawShrine(gl,S.frame(this.world.sceneState.shrine),shake)){this.stage.drawFixedCover(gl);return;}
   const tex=this.app.tex.get('assets/kimwu-shrine/state'+S.frame(this.world.sceneState.shrine)+'.png');
   if(tex){const k=p.scale*(2*S.HALF/256)/390;gl.draw(tex,p.x-256*k,p.y+shake-435*k,tex.w*k,tex.h*k,{filter:true});this.stage.drawFixedCover(gl);}};
  drawShrine();
  const dim=this.world&&KINativeScreenEffects.color(this.world.sceneState),dimAll=(this.world?.sceneState.dimming?.amount||0)>32;
  // screen tints (darkening, red / white pulses): over the whole picture, the Widescreen 16:9 sides included
  const tintRect=this.wide?[0,0,1920,1080]:view.viewport||[240,0,1440,1080];
  if(dim&&!dimAll)gl.subtractRect(...tintRect,dim);
  const plain=!!(this.actors&&(silhouettes||globalThis.KIAccess?.plainStage));   // Developer > Gameplay Tools > Experimental > Plain Stage
  if(plain){gl.mode(false);gl.rect(...((silhouettes?this.clipRect(view):view.viewport)||[240,0,1440,1080]),[0,0,0,1]);if(!silhouettes)this.drawStageGuides(gl,view,place,shake);}
  else if(this.actors&&globalThis.KIAccess?.shapes==='blocks'){gl.mode(false);gl.rect(...(view.viewport||[240,0,1440,1080]),[0,0,0,.72]);}   // Fighter Shapes · Blocks: the stage dimmed behind the shapes
  // KI2 DrawActors 880028D4 does not hide +F8 projectiles: that byte marks
  // an anchored projectile (including Tusk's flame wall), not invisibility.
  let actorOrder=this.props&&!dojo?this.props.drawIndices(this.drawOrder.indices):Array.from(this.drawOrder.indices).reverse();
  if(this.stage&&!dojo&&!this.props){
   const count=this.stage.definition.game===1?32:40,queue=Array.from(this.drawOrder.indices).filter(i=>i<count),fighters=this.actors.slice(0,2).map((a,i)=>({depth:view.project?.(i)?.depth??(a.read(0x70,4)||4096)})),extra=this.actors.flatMap((a,i)=>i>=2&&i<count&&a?.read(0)?[{slot:i,read:(o,n)=>a.read(o,n)}]:[]),resolved=KINativeStageDrawOrderKI2.resolve(fighters,extra,queue);
   this.drawOrder.indices.set([...resolved.queue,...Array.from(this.drawOrder.indices).filter(i=>i>=count)]);actorOrder=resolved.list.map(e=>e.kind==='fighter'?e.index:extra[e.index].slot);this.drawOrder.requests.length=0;
  }
  const faller=!plain&&this.stage?.coverActive?this.stageAdvanceOptions()?.ringOut.faller:null;
  // A KI1-stage knock-off, in the arcade's order: both fighters at their place in the stage's own draw list (88014CF4), the
  // rest of the stage over them, and once the faller is below the floor the faller again over it all (88001E78). So the
  // building covers the attacker as the camera follows the fall, never the faller. On KI2 stages it can hide the faller.
  const ringOut=this.world?.sceneState.ringOut,stageOverBoth=ringOut?.game===1&&!ringOut.screen,overStage=stageOverBoth&&ringOut.level===2?ringOut.side:null;
  const drawCover=()=>{if(plain)return;gl.forceTone=!!this.pick?.toneStage;this.stage.drawKnockoffCover(gl);gl.flush();gl.forceTone=false;};
  if(overStage!=null)actorOrder=[...actorOrder.filter(i=>i!==overStage),overStage];
  else if(faller!=null&&!stageOverBoth)actorOrder=[faller,...actorOrder.filter(i=>i!==faller)];
  if(this.actors)KINativeDrawOrder.betweenFighters(actorOrder,this.actors).filter(i=>this.actors[i]?.read(0)&&this.actors[i].read(0)!==19&&i!==overStage).concat(overStage??[]).forEach(i=>{
   if(i===overStage)drawCover();
   if(this.props&&!dojo&&!plain){gl.forceTone=!!this.pick?.toneStage;this.props.draw(gl,view,'before'+i,shake);gl.flush();gl.forceTone=false;}   // props at their shared fighter/projectile queue position
   if(i<2){this.drawBlood(gl,place,shake,i);this.drawSkulls(gl,place,shake,'behind',i);this.drawParticlePool(gl,place,shake,'behind',i);}
   if(this.actors[i].finishHidden||(i<2&&this.world.sceneState.teamFall?.gone&&this.world.sceneState.teamFall.side===i))return;
   if(this.actors[i].read(0)===33){const side=this.actors[i].read(0x54);this.beams.draw(this.actors[i],this.actors,view,shake,(side===0||side===1)&&this.pick[side]?.rival?RIVAL_SHOT:null,place);return;}
   // KI1 hit-flare ghost (type 1A, native-hit-flare-ki1.js): child 12's indexed art in ramp +8E, scale +58 across / +5A up
   if(this.actors[i].flareGhost){const c=this.actors[i],g=KINativeFrames.select(this.hitArt?.get(1)?.get(c.read(0x34,2)),c.frame),tex=g?.asset&&this.app.tex.get(g.asset);if(!tex)return;
    const point=view.point?.(c.read(4,4)|0,c.read(12,4)|0,c.read(8,4)|0),base=point?.scale||view.scale,sx=base*c.read(0x58,2)/4096,sy=base*c.read(0x5A,2)/4096,fx=point?point.x:960+((c.read(4,4)|0)/256-view.center)*base,fy=point?point.y+shake:view.floor+shake-((c.read(0x0C,4)|0)/256)*base;
    const variant=this.particleColoursEnabled===false?null:this.particleColours?.get(1,g.asset,c.read(0x8E),c.read(0x97)),options={add:true,filter:true,palette:this.additivePalettes.get(1),ramp:c.read(0x8E),fade:c.read(0x97)};const sprite=this.particleColours?.apply(options,variant,this.additivePalettes.get(1),c.read(0x8E),c.read(0x97))||tex;this.app.gl.draw(sprite,fx-g.x*sx,fy-(tex.h-g.y)*sy,tex.w*sx,tex.h*sy,options);this.flareGhostDraws=(this.flareGhostDraws||0)+1;return;}
   // KI2 shared-bank child (type 20, child 122: Orchid / Sabrewulf burst): boot effect art, ramp +8E, additive
   if(this.actors[i].read(0)===20||this.actors[i].read(0)===21){const c=this.actors[i];if(c.hitEffect&&!KIExtraImpactParticles.hitSparksOn())return;const g=KINativeFrames.select(c.hitEffect?this.hitArt?.get(c.definition.game)?.get(c.read(0x34,2)):this.effects?.get(c.definition.game)?.get(c.read(0x8E))?.get(c.read(0x34,2)),c.frame),tex=g?.asset&&this.app.tex.get(g.asset);if(!tex)return;
    const point=view.point?.(c.read(4,4)|0,c.read(12,4)|0,c.read(8,4)|0),scale=(point?.scale||view.scale)*(c.hitEffect&&c.read(0x58,2)?c.read(0x58,2)/4096:1),fx=point?point.x:960+((c.read(4,4)|0)/256-view.center)*scale,fy=point?point.y+shake:view.floor+shake-((c.read(0x0C,4)|0)/256)*scale,flip=!!(c.read(0x24)&128);
    const fade=c.read(0)===21?Math.max(0,1-c.read(0x97)/48):1;   // type 21 fades out over its fade count (+97 to 48)
    this.app.gl.draw(tex,flip?fx-(tex.w-g.x)*scale:fx-g.x*scale,fy-(tex.h-g.y)*scale,tex.w*scale,tex.h*scale,{flip,add:g.indexed||g.blend==='add'||!c.hitEffect,filter:true,tint:[1,1,1,g.indexed?1:fade],...(g.indexed?{palette:this.additivePalettes.get(c.definition.game),ramp:c.read(0x8E),fade:c.read(0x97)}:{})});return;}
   // KI2 last-chance revival (Jago's Spirit, native-revival.js): his body stays on the floor in the pose he fell in
   // (the arcade's type-49 frozen copy), drawn first; the fighter who gets up is drawn see-through, as a spirit.
   const drawPose=pose=>{
   if(i<2&&!silhouettes&&globalThis.KIAccess?.shapes==='blocks')return;   // Fighter Shapes · Blocks: drawShapeView stands in for the fighters
   const a=pose||this.actors[i],customModel=i<2&&a.customFighter?this.fighterModels[i]:null;
   const customFrame=customModel?.frame(a.customFrame||{key:'main:0:0',frame:1});
   if(customFrame&&a.customBoxes)customFrame.collision=a.customBoxes;
   if(customModel&&!customFrame)return;
   const sourceArt=i>=2&&a.definition.game===2?this.data.findIndex(d=>d.definition.game===2&&d.definition.type===a.read(0x55)):-1,art=i<2?i:sourceArt>=0?sourceArt:a.ownerIndex,skin=i<2&&a.read(0xBC)?this.data[i].morphs?.get(a.read(0)):null,data=skin?skin.data:this.data[art],animation=a.read(0x34,2),streamFrames=a.definition.game===2?KINativeArtStreamKI2.frames(a,animation,0,this.world.sceneState):null,frames=streamFrames|| (i>=2&&a.read(0)===30&&a.definition.game===1&&a.read(0xB4)
    // KI1 SPAWN_CHILD that follows its anchor draws the anchor's frame from the second table (glow / effect layer)
    ?(data.secondBanks?.get(this.actors[a.read(0x54)]?.finisherBank)?.get(animation)||data.second?.get(animation)||[])
    :data.finisherBanks?.get(a.finisherBank)?.get(animation)||data.main.get(animation)||data.anyBank?.get(animation)||[]),frame=(i<2&&a.animationEditPose?KINativeFrames.select(data.editAnimations?.get(a.animationEditPose.key)?.frames,a.animationEditPose.frame):null)||(i<2&&this.tools?.frame(i,a))||KINativeFrames.select(frames,a.frame);if(!customFrame&&(!frame||!frame.file))return;const paletteFrame=globalThis.KINativePaletteOverrideFrames?.[a.definition.game+':'+data.definition.type+':'+a.read(0x8C)]?.[frame?.offset],paletteId=a.read(0x8C)&127,colorIndexed=!!frame?.colorIndexed&&!(this.ki2ResolvedPalettes!==false&&frame.previewPalette===paletteId),indexed=!!frame?.indexedRamp||data.original.get(frame?.offset)?.blend==='add',original=!!data.art1x||indexed||!!frame?.colorIndexed||!!paletteFrame,g=customFrame?{x:customFrame.x,y:customFrame.height+10-customFrame.top,sourceScale:1}:paletteFrame||(frame.asset?frame:original?data.original.get(frame?.offset):frame);if(!g)return;
   const ch=skin?skin.char:this.pick[art].char,color=skin?skin.color:this.pick[art].color,base=original?ch.dir.replace('_4x',''):ch.dir,costume=original?ch.costumeDir(color).replace('_4x',''):ch.costumeDir(this.pick[art].color),dir=g.blend==='add'?base:costume,file=original?g.file:g.file?.replace(/\.png$/,'.webp');let tex=customFrame?.texture||this.app.tex.get((g.asset?KINativeArtStreamKI2.asset(g,paletteId,this.ki2ResolvedPalettes!==false):null)||(indexed?KINativeAdditive.url(ch,g):'arcade/'+dir+'/'+file));if(!tex)return;
   // KI1 screen splat: the arcade's own screen placement and scale (+68 / +6C, +70 x +58)
   const fall=i<2&&KINativeStageFall.placement(this.world.sceneState,i,a,view.viewport||[240,0,1440,1080]);
   // 3D stages: each fighter where the arcade's own projection puts it (js/render/native-stage3d.js)
   const projected=i<2&&!fall&&view.project?.(i),wobble=i<2&&a.definition.game===2&&a.read(0xF8)?(a.read(0xF8)&2)*2-2:0;
   // Projectiles / children: the stage's own projection, as for the fighters. KI1 ones used the flat floor line, which
   // on camera stages sits ~15-19 arcade px above the projected feet (y 900 vs 967-986), so KI1 projectiles drew too high
   // and off to the side. On flat stages place() is that same flat formula.
   const placement=i>=2?place(a.read(4,4),a.read(12,4),a.read(8,4)):null;
   const scale=fall?.scale??((projected?projected.scale:placement?.scale||view.scale)*(a.bat||(i===overStage&&ringOut.pose)?a.read(0x58,2)/4096:1)),artScale=g.sourceScale||(original?1:4);let fx=placement?placement.x:projected?projected.x+wobble*scale:fall?fall.x:960+((a.read(4,4)|0)/256-view.center+wobble)*scale,fy=placement?placement.y+shake:projected?projected.y+shake:fall?fall.y+shake:view.floor+shake-((a.read(0x0C,4)|0)/256)*scale;const flip=!!(a.read(0x24)&128);
   if(i<2&&!pose&&this.world.match.phase==='intro'&&this.teamHandoff?.[i]){
    const progress=Math.max(0,Math.min(1,(TEAM_READY_FRAMES-this.world.match.wait-5)/47));
    const viewport=view.viewport?this.clipRect(view):[240,0,1440,1080];
    const edge=i?viewport[0]+viewport[2]+280:viewport[0]-280;
    fx=edge+(fx-edge)*progress;
    fy-=Math.sin(Math.PI*progress)*210;
   }
   if(i<2&&this.audio)this.audio.screenX[i]=fx;   // where its sounds pan (native-audio.js spatial mix)
   if(i<2){const lock=this.world.sceneState.lockouts?.[i],active=lock&&this.world.t<lock.until;const marker=this.panels[i].lockMarker||(this.panels[i].lockMarker=this.root.appendChild(Object.assign(document.createElement('div'),{className:'nt-lockout-marker',textContent:'✕'})));marker.hidden=!active;if(active){marker.style.left=(fx/1920*100)+'%';marker.style.top=((fy-100*scale)/1080*100)+'%';marker.classList.toggle('timing',lock.reason==='timing');}}
   const mirage=a.definition.game===1&&a.read(0)===7&&a.read(0x95)===9;
   // Original shadow geometry includes world-X skew and the blitter's extra
   // row halving; the source airborne anchor is separate from the body.
   // StageFall sets +95 & 2 on impact to suppress the shadow, while the splatted body stays visible.
   // A KI2-stage knock-off sets the same bit: KI2's draw pass (880029C8) reads it as "no shadow" and still draws the body,
   // so a KI1 fighter falling off a KI2 stage must not take KI1's meaning of it (body hidden).
   const knockedOff=i<2&&this.world.sceneState.ringOut?.game===2&&this.world.sceneState.ringOut.side===i;
   const hidden=!fall&&!knockedOff&&!!(a.read(0x95)&2)&&(a.definition.game===1||(i<2&&a.read(0)===6&&!!(a.read(0x95)&16)))||(i<2&&!!globalThis.KINativeSantaTeleport?.vanished(a));   // + Santa Jago mid-teleport
   // Finisher editor "swallowed by a hole" exit (native-launch.js): a dark hole on the floor under the victim; the body is
   // masked at the floor line (scissor below), so whatever has sunk under it disappears.
   const swallow=i<2&&globalThis.KINativeLaunch?.hole(a),floorY=swallow?fy+(a.read(0x0C,4)|0)/256*scale:0;
   if(swallow&&swallow.show&&swallow.open>0){const t=this.holeTexture||=this.makeHoleTexture(gl),w=104*scale*swallow.open,h=24*scale*swallow.open;gl.draw(t,fx-w/2,floorY-h/2,w,h,{filter:true});}
   // 3D model fighters (Santa Jago): rendered once here; the floor shadow below and drawBody both use this frame
   const candidate=i<2&&!skin?this.fighterModels?.[i]:null;
   const nativeModelFrame=candidate?.nativeFrame?.(animation,frame);
   const model=customModel||(candidate?.nativeSpriteMap?(nativeModelFrame?candidate:null):
    candidate?.character.model.spriteAnimations?.includes(animation)?null:candidate);
   let modelFrame=customFrame||nativeModelFrame||null;
   if(pose?.modelFrame)modelFrame=pose.modelFrame;   // the body's render, taken once (the model's own texture is redrawn every tick)
   else if(model&&!hidden&&!modelFrame){model.flipped=flip;modelFrame=model.frame({animation,frame:a.frame,bank:a.finisherBank,tick:this.world.fighterT??this.world.t,   // fighter clock: stops in hitstop
read:o=>a.read(o),...(globalThis.KINativeSantaOrchid?.pose(this.world,i)||globalThis.KINativeSantaTeleport?.pose(a)||globalThis.KINativeSantaSack?.pose(a,this.world.t)||{}),height:(a.read(0x0C,4)|0)/256});if(pose&&modelFrame)modelFrame=pose.modelFrame=model.canvas?{...modelFrame,texture:gl.texture(model.canvas)}:modelFrame;}
   const trailCopy=!!pose?.shadowTrailCopy;   // KI1 shadow trail copy: no floor shadow (type 1F is the body only)
   if(i<2&&!this.world.sceneState.flyCarry&&!silhouettes&&!fall&&!hidden&&!knockedOff&&i!==overStage&&g.blend!=='add'&&!swallow&&!trailCopy){
    const game=this.stage?.definition.game||a.definition.game,n=this.stage?.definition.n??-1,depth=Math.round((projected?.scale||view.scale)/4.5*4096),origin=this.stage?.definition.camera?KINativeCamera.origin(this.stage.definition.camera):400*256;
    // a model fighter casts its own render's silhouette (not the KI2 sprite's), through the same floor geometry; its frameY is
    // measured like a sprite's (feet to the frame's bottom edge: the render's feet sit top-10 px below its top)
    const shadow=KINativeShadows.geometry({game,stage:n,screenY:projected?.screenY??Math.round((fy-shake)/4.5*65536),worldX:projected?.worldX??(((a.read(4,4)|0)+origin)|0),height:a.read(0x98,4)|0,depth,frameY:modelFrame?modelFrame.height-(modelFrame.top-10):g.y,frameHeight:modelFrame?modelFrame.height:tex.h/artScale,scaleX:a.read(0x58,2)||4096,scaleY:a.read(0x5A,2)||4096}),S=4.5*shadow.scaleX;
    // The floor shear (worldX slope) is 0 at the frame edge next to the feet; a sprite ends just under its feet, but the model's
    // render runs ~1/3 of its height below them, so shift the shadow back by the shear at the feet row (else it slides off
    // him toward the stage edges).
    const below=modelFrame?(modelFrame.height-(modelFrame.top-10))/modelFrame.height:0,feetShift=(shadow.shearTop||0)+((shadow.shearBottom||0)-(shadow.shearTop||0))*(shadow.flipY?below:1-below);
    if(modelFrame)gl.draw(modelFrame.texture,(flip?fx-(modelFrame.width-modelFrame.x)*S:fx-modelFrame.x*S)-feetShift*4.5,shadow.top*4.5+shake,modelFrame.width*S,shadow.height*4.5,{flip,flipY:shadow.flipY,shearTop:shadow.shearTop*4.5,shearBottom:shadow.shearBottom*4.5,add:false,filter:true,...(shadow.reflection?KICosmetics.appearance(this.pick[i],this.app.metaProfile):{}),tint:shadow.reflection?[1,1,1,shadow.alpha]:[0,0,0,shadow.alpha]});
    else if(!model)gl.draw(tex,flip?fx-(tex.w/artScale-g.x)*S:fx-g.x*S,shadow.top*4.5+shake,tex.w*S/artScale,shadow.height*4.5,{flip,flipY:shadow.flipY,shearTop:shadow.shearTop*4.5,shearBottom:shadow.shearBottom*4.5,add:false,filter:true,...(shadow.reflection?KICosmetics.appearance(this.pick[i],this.app.metaProfile):{}),...(colorIndexed?{palette:this.app.tex.get(KINativeKI2StreamArt.paletteAsset),ramp:a.read(0x8C)&127,indexDiv:2,indexAlpha:true,fade:0}:{}),tint:shadow.reflection?[1,1,1,shadow.alpha]:[0,0,0,shadow.alpha]});
   }
   if(a.clipTargetIndex!==undefined){const target=this.actors[a.clipTargetIndex],edge=960+((target.read(4,4)|0)/256-view.center)*scale,viewport=view.viewport||[0,0,1920,1080],left=flip?Math.max(viewport[0],edge):viewport[0],right=flip?viewport[0]+viewport[2]:Math.min(viewport[0]+viewport[2],edge);gl.clip([left,viewport[1],Math.max(0,right-left),viewport[3]]);}
   if(swallow){const viewport=view.viewport||[0,0,1920,1080];let left=viewport[0],right=viewport[0]+viewport[2];if(a.clipTargetIndex!==undefined){const target=this.actors[a.clipTargetIndex],edge=960+((target.read(4,4)|0)/256-view.center)*scale;if(flip)left=Math.max(left,edge);else right=Math.min(right,edge);}gl.clip([left,viewport[1],Math.max(0,right-left),Math.max(0,floorY-viewport[1])]);}
   const layers=a.definition.game===2?KINativeActorLayers.ki2(a):null;
   const look=i<2?KICosmetics.layerAppearance(this.pick[i],this.app.metaProfile,indexed||g.blend==='add',ch):this.rivalShot(a)?RIVAL_SHOT:{};
   if(i<2&&!pose&&a.revivalBody)look.tint=(look.tint||[1,1,1,1]).map((v,c)=>c<3?v*1.1:v*0.55);   // the risen spirit: see-through
   if(i<2&&!indexed&&g.blend!=='add'&&this.stage?.definition.fighterTint){const tint=look.tint||[1,1,1,1];look.tint=tint.map((v,c)=>c<3?v*this.stage.definition.fighterTint[c]:v);}
   if(trailCopy)delete look.skin;
   if(!silhouettes&&look.skin&&!hidden){this.cosmeticGlow||=KICosmetics.auraTexture(gl);KICosmetics.haze(gl,this.cosmeticGlow,fx-tex.w*scale/artScale/2,fy-tex.h*scale/artScale,tex.w*scale/artScale,tex.h*scale/artScale,this.t,this.app.reduceFlashing,false,look.skin);}
   // Finisher editor "Iced over" (native-launch.js): frost climbs the body from the feet (gl.js frost mode)
   const frost=i<2?globalThis.KINativeLaunch?.frost(a)||0:0;
   const holiday=!customModel&&this.holidayCosmetics&&i<2&&!skin&&!trailCopy&&!indexed&&!colorIndexed&&g.blend!=='add'&&!a.animationEditPose;
   const replacement=holiday?KIHolidayCosmetics.replacement(this.app.tex,ch,g,color):null;
   const bodyLeft=flip?fx-(tex.w/artScale-g.x)*scale:fx-g.x*scale;
   const bodyTop=fy-(tex.h/artScale-g.y)*scale;
   const padding=(replacement?.padding||0)*scale;
   const drawBody=()=>{
    if(hidden||(layers&&!layers.body))return;
    const fill=silhouettes&&i<2?{flash:KIAccess.silhouetteColor(i)[2],tint:[1,1,1,1],frost:0,add:false}:null;
    if(model){
     const options={...look,...(a.reactionFrozen?{flash:[0.35,0.65,1,0.55]}:{}),...(frost?{frost}:{}),...fill};
     model.blit(modelFrame,fx,fy,scale,flip,options);
     if(this.teamBodies&&i<2&&!pose&&modelFrame)this.teamBodies[i]=effect=>model.blit(modelFrame,fx,fy,scale,flip,{...options,...effect});
     return;
    }
    const options={flip,add:mirage?false:g.blend==='add',filter:true,...look,...(colorIndexed?{palette:this.app.tex.get(KINativeKI2StreamArt.paletteAsset),ramp:paletteId,indexDiv:2,indexAlpha:true,fade:0}:indexed?{palette:this.additivePalettes.get(a.definition.game),ramp:a.read(0x8E),fade:a.read(0x97)}:{}),...(mirage?{tint:[0,0,0,0.5]}:{}),...(a.reactionFrozen?{flash:[0.35,0.65,1,0.55]}:{}),...(skin&&(a.read(0x8C)&128)?{gray:true}:{}),...(trailCopy?{gray:true,flash:undefined}:{}),...(frost&&g.blend!=='add'?{frost}:{}),...fill};
    const sprite=[replacement?.image||tex,bodyLeft-padding,bodyTop-padding,tex.w*scale/artScale+2*padding,tex.h*scale/artScale+2*padding];
    gl.draw(...sprite,options);
    if(this.teamBodies&&i<2&&!pose)this.teamBodies[i]=effect=>gl.draw(...sprite,{...options,...effect,tint:options.tint?.map((value,k)=>k===3?value*effect.tint[3]:value)||effect.tint});
    if(holiday&&!silhouettes)KIHolidayCosmetics.drawHat(gl,this.app.tex,ch,g,bodyLeft,bodyTop,tex.w*scale/artScale,scale,flip,{frame:this.world.t,tex,speed:this.holidayMotion?.[i],tint:this.stage?.definition.fighterTint,track:(frame.asset&&a.finisherBank!=null?a.finisherBank+':':'')+animation+'/'+a.frame});
   };
   if(!layers?.overlayFirst)drawBody();
   // A streamed animation's layer comes from its own bank first: the merged second table can hold another bank's chunk with
   // the same id (Cinder's humiliation dance, bank 17 anim 165, drew unrelated flame streaks).
   // KI1 overlay layer (88001B90): the second-section anim +94 at the fighter's frame, additive with ramp +8E / fade +97
   // (Glacius' steam, Cinder's flames, Fulgore's glow...), unless +94 = 0x60, +95 bit 2 or fade 0x5F
   const over=a.read(0x94),overFrames=(layers?layers.overlay:over&&over!==0x60&&!(a.read(0x95)&4)&&a.read(0x97)!==0x5F)?(a.definition.game===2?KINativeArtStreamKI2.frames(a,over,1,this.world.sceneState)||KINativeArtStreamKI2.own(a,over,1):null)||(fall?data.secondBanks?.get(13)?.get(over):(a.finisherBank!=null&&data.secondBanks?.get(a.finisherBank)?.get(over))||data.second?.get(over)):null,edit=i<2?a.animationEditPose:null,
    // An edited reaction ('sync', the default): the source animation's own layer (+94 = its +34: Cinder's outline, Glacius's
    // steam) belongs to the hidden source pose, so it fell over on the source timeline. The edited animation's own layer
    // (data.second / its stream section 1) is drawn at the edited frame instead, or none if it has none. Only for a finisher
    // reaction: edited moves, win poses and dances keep drawing their source layer as before.
    editLayer=edit&&a.finisherDeath?.started&&a.finisherDeath.custom&&!edit.frog&&edit.overlay!=='source'&&edit.overlay!=='hide'&&overFrames&&over===a.read(0x34,2)?(([bank,id])=>(bank==='main'?data.second?.get(+id):data.editAnimations?.get(KIAnimationEdits.layerKey(edit.key))?.frames)||[])(edit.key.split(':')):null,
    f2=a.animationEditPose?.overlay==='hide'?null:editLayer?KINativeFrames.select(editLayer,edit.frame):overFrames&&KINativeFrames.select(overFrames,a.animationEditPose&&a.animationEditPose.overlay!=='source'?a.animationEditPose.frame:a.frame);
   if(f2?.file&&(!silhouettes||i>=2)){const color2=!!f2.colorIndexed&&!(this.ki2ResolvedPalettes!==false&&f2.previewPalette===paletteId),ix=!!f2.indexedRamp||data.original.get(f2.offset)?.blend==='add',orig2=!!data.art1x||ix||color2,g2=f2.asset?f2:ix?data.original.get(f2.offset):f2.asset?f2:orig2?data.original.get(f2.offset):f2;   // additive frames always draw indexed (their 4x entries point at the original png)
    let tex2=g2&&this.app.tex.get(ix&&!g2.asset?KINativeAdditive.url(ch,g2):((g2.asset?KINativeArtStreamKI2.asset(g2,paletteId,this.ki2ResolvedPalettes!==false):null)||'arcade/'+(g2.blend==='add'?(orig2?ch.dir.replace('_4x',''):ch.dir):(orig2?ch.costumeDir(color).replace('_4x',''):ch.costumeDir(color)))+'/'+(orig2?g2.file:g2.file.replace(/\.png$/,'.webp'))));
    // 3D model fighters (Santa Jago): the second layer's glow traces the sprite's body (outline lines, Endokuken and
    // Laser Blade body glow, body sparkle anim 102); on the model it floats beside him as an outline, so it is not drawn.
    if(candidate&&!candidate.nativeSpriteMap)tex2=null;
    if(tex2){const s2=g2.sourceScale||(orig2?1:4);gl.draw(tex2,flip?fx-(tex2.w/s2-g2.x)*scale:fx-g2.x*scale,fy-(tex2.h/s2-g2.y)*scale,tex2.w*scale/s2,tex2.h*scale/s2,{flip,add:g2.blend==='add',filter:true,...(i<2?KICosmetics.layerAppearance(this.pick[i],this.app.metaProfile,ix||g2.blend==='add',ch):this.rivalShot(a)?RIVAL_SHOT:{}),...(color2?{palette:this.app.tex.get(KINativeKI2StreamArt.paletteAsset),ramp:a.read(0x8C)&127,indexDiv:2,indexAlpha:true,fade:0}:ix?{palette:this.additivePalettes.get(a.definition.game),ramp:a.read(0x8E),fade:a.read(0x97)}:{})});}}
   if(layers?.overlayFirst)drawBody();
   if(!silhouettes&&look.skin&&!hidden)KICosmetics.haze(gl,this.cosmeticGlow,fx-tex.w*scale/artScale/2,fy-tex.h*scale/artScale,tex.w*scale/artScale,tex.h*scale/artScale,this.t,this.app.reduceFlashing,true,look.skin);
   if(a.clipTargetIndex!==undefined||swallow)gl.clip(view.viewport?this.clipRect(view):null);
   };
   if(i<2&&this.actors[i].revivalBody)drawPose(this.actors[i].revivalBody);
   // KI1 shadow trail (native-shadow-trail-ki1.js): the grey copies, oldest first, behind their fighter
   if(i<2&&this.actors[i].shadowTrail)for(const c of this.actors[i].shadowTrail){c.body.shadowTrailCopy=true;drawPose(c.body);}
   drawPose(null);
   if(i===faller&&!stageOverBoth){
    drawCover();
    if(!(view.project?.(i)?.scale>this.stage.fixedView?.scale&&(this.actors[i].read(0x0C,4)|0)>=0))drawShrine();   // not over a fighter still in the air on the near side
   }
  });
  if(stageOverBoth&&overStage==null)drawCover();
  if(this.teamHandoff&&this.world.match.phase==='intro'){
   const age=TEAM_READY_FRAMES-this.world.match.wait;
   if(age<28){
    const opacity=Math.max(0,1-age/28),pulse=!this.app.reduceFlashing&&Math.floor(age/4)%2===0;
    for(const entry of this.teamHandoff)entry?.outgoing?.({tint:[1,1,1,opacity],flash:pulse?[1,1,1,.65]:undefined});
   }
  }
  for(const shot of this.world?.customShots||[]){
   if(shot.spent)continue;
   const model=this.fighterModels[shot.side],p=place(shot.x,shot.y,shot.z);
   model?.draw({key:shot.spec.animation,frame:KINativeCustomFighter.shotFrame(shot)},p.x,p.y+shake,p.scale||view.scale,shot.flip);
  }
  // stage layers drawn over the actors (KI2 5's mist, 88015868 after DrawActors' actor loop)
  if(this.stage&&this.actors&&!dojo&&!plain){gl.forceTone=!!this.pick?.toneStage;this.stage.drawFront?.(gl);this.props?.draw(gl,view,'front',shake);gl.flush();gl.forceTone=false;}
  if(this.world?.training&&this.importedCollisionOverlay)this.drawCollisionOverlay(gl,view,place,shake);
  if(this.world&&!silhouettes&&globalThis.KIAccess&&KIAccess.shapes!=='off')this.drawShapeView(gl,view,place,shake,KIAccess.shapes);
  this.drawBlood(gl,place,shake,null);
  if(this.sweets&&this.world)this.sweets.draw(gl,place,this.world.t,shake);
  // Santa's sack: each swallowed projectile plays his gulp sound (roster sackSound; KI2 sound 301 until that file exists),
  // then the sack burps a puff of soft white smoke out of its mouth: six blobs that billow out forward, rise, grow and fade
  if(this.world&&globalThis.KINativeSantaSack){
   for(const g of KINativeSantaSack.gulps(this.world,this.sackGulpSeen|0)){this.sackGulpSeen=g.id;this.playSackSound(g.side);}
   const puffs=KINativeSantaSack.puffs(this.world);
   if(puffs.length&&!this.puffTexture){const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d'),r=x.createRadialGradient(32,32,0,32,32,32);
    r.addColorStop(0,'rgba(255,255,255,1)');r.addColorStop(0.55,'rgba(240,240,245,0.7)');r.addColorStop(1,'rgba(230,230,240,0)');x.fillStyle=r;x.fillRect(0,0,64,64);this.puffTexture=gl.texture(c);}
   const span=KINativeSantaSack.GULP.puffFrames*KINativeSantaSack.GULP.puffTicks;
   for(const c of puffs)for(let k=0;k<6;k++){
    const t=c.age/span,ease=1-(1-t)*(1-t),spread=(k-2.5)/2.5;
    const forward=(k*1.2+ease*(14+k*2))*c.facing,up=ease*(6+k*1.5)+spread*3*ease,radius=3+ease*(9+(k%3)*2);
    const p=place(c.x+forward*256,c.y+up*256,c.z),size=radius*2*p.scale;
    gl.draw(this.puffTexture,p.x-size/2,p.y+shake-size/2,size,size,{filter:true,add:false,tint:[1,1,1,0.85*(1-t)*(t<0.12?t/0.12:1)]});
   }
  }
  if(this.teleportCloud&&this.world)for(const c of KINativeSantaTeleport.clouds(this.world)){   // over the fighters, standing on the floor, 1.25x so it covers him
   const g=this.teleportCloud[c.frame],tex=g?.asset&&this.app.tex.get(g.asset);if(!tex)continue;
   const p=place(c.x,0,c.z),s=p.scale*1.25;gl.draw(tex,p.x-g.x*s,p.y+shake-(tex.h-g.y)*s,tex.w*s,tex.h*s,{filter:true});
  }
  // READY: the Ultimate engine's own READY overlay (stepReadyFX), in place of the KI2 bar-break art (88014D4C,
  // boot chunk 31 frame 2, palette 76), on the same timer (887F56F0, shown below 50)
  // KI2 TIME OUT (88014BE0): chunk 31 frame 5 (0-based, v0 = 5), palette 76, origin at arcade (160, 64), full size; steady for 24 frames after the
  // clock runs out, then the round timer 887F7A3B restarts at EF and the banner shows while its bit 10 is clear (16 on, 16 off)
  {const m=this.world?.match,out=this.stage?.definition.game===2&&!this.world.training&&m?.reason==='timeout'&&['finish','over'].includes(m.phase);
   if(!out)this.timeOutAt=null;else{this.timeOutAt??=this.t;const t=this.t-this.timeOutAt;
    const g=(t<24||(t<24+0xB2&&!((0xEF-(t-24))&0x10)))?this.effects?.get(2)?.get(76)?.get(31)?.[5]:null,tex=g?.asset&&this.app.tex.get(g.asset),S=4.5;
    if(tex)gl.draw(tex,960+(-g.x)*S,(64-(tex.h-g.y))*S,tex.w*S,tex.h*S,{filter:true});}}
  // Spinal skulls in front of their owner (the ones behind were drawn just before the owner's sprite)
  this.drawSkulls(gl,place,shake,'front');
  // KI2 particle pool (88003928): chunk 6 / 10 index art, ramp +3, fade over the last 16 frames
  this.drawParticlePool(gl,place,shake,'front');
  this.extraImpacts?.draw(gl,place,shake);
  // KI1 auras: Glacius' cloud puffs (his additive anim, ramp +8E) and Cinder's embers (boot anim 200, half scale)
  if(this.world)for(const a of this.world.auras.clouds){
   const d=this.data[a.ownerIndex],ch=this.pick[a.ownerIndex].char,f=KINativeFrames.select(d.main.get(a.read(0x34,2)),a.frame);if(!f?.file)continue;
   const ix=d.original.get(f.offset)?.blend==='add',orig=!!d.art1x||ix,g=orig?d.original.get(f.offset):f;if(!g)continue;
   const tex=this.app.tex.get(ix?KINativeAdditive.url(ch,g):'arcade/'+(orig?ch.dir.replace('_4x',''):ch.dir)+'/'+(orig?g.file:g.file.replace(/\.png$/,'.webp')));if(!tex)continue;
   const s=g.sourceScale||(orig?1:4),at=place(a.read(4,4)|0,a.read(0x0C,4)|0,a.read(8,4)|0),scale=at.scale,fx=at.x,fy=at.y+shake,flip=!!(a.read(0x24)&128);
   gl.draw(tex,flip?fx-(tex.w/s-g.x)*scale:fx-g.x*scale,fy-(tex.h/s-g.y)*scale,tex.w*scale/s,tex.h*scale/s,{flip,add:true,filter:true,...(ix?{palette:this.additivePalettes.get(1),ramp:a.read(0x8E),fade:a.read(0x97)}:{})});
  }
  // KI1 Sabrewulf's drool (type 1D, native-auras.js): boot effect art in its own palette +8C (29), scale +58 / +5A
  if(this.world&&this.effects)for(const a of this.world.auras.drool){
   const g=KINativeFrames.select(this.effects.get(1)?.get(a.read(0x8C))?.get(a.read(0x34,2)),a.frame),tex=g?.asset&&this.app.tex.get(g.asset);if(!tex)continue;
   const at=place(a.read(4,4)|0,a.read(0x0C,4)|0,a.read(8,4)|0),sx=at.scale*a.read(0x58,2)/4096,sy=at.scale*a.read(0x5A,2)/4096,fx=at.x,fy=at.y+shake,flip=!!(a.read(0x24)&128);
   gl.draw(tex,flip?fx-(tex.w-g.x)*sx:fx-g.x*sx,fy-(tex.h-g.y)*sy,tex.w*sx,tex.h*sy,{flip,add:g.blend==='add',filter:true});this.droolDraws=(this.droolDraws||0)+1;
  }
  if(this.world&&this.effects)for(const e of this.world.auras.embers){
   const pal=6*6+(this.pick[e.owner].color||0)+1,g=KINativeFrames.select(this.effects.get(1)?.get(pal)?.get(200),1+Math.min(4,e.age>>2)),tex=g?.asset&&this.app.tex.get(g.asset);if(!tex)continue;
   const scale=view.scale*0.5,fx=960+(e.x/256-view.center)*view.scale,fy=view.floor+shake-(e.h/256)*view.scale;
   // The export is grey intensity art (blend 'add') with opaque dark edge pixels: drawn normally those pixels made a black
   // outline around every ember. Added in Cinder's warm colour instead: dark edges vanish and
   // the flame body reads bright and solid, as in the arcade.
   // Brightness becomes opacity (converted once per frame of art): solid where the flame is bright, nothing at the edges.
   const solid=this.emberArt(g.asset);if(solid)gl.draw(solid,fx-g.x*scale,fy-(tex.h-g.y)*scale,tex.w*scale,tex.h*scale,{add:false,filter:true,tint:[1,.58,.16,1]});
   else gl.draw(tex,fx-g.x*scale,fy-(tex.h-g.y)*scale,tex.w*scale,tex.h*scale,{add:true,filter:true,tint:[1,.62,.2,1]});
  }
  if(dojo&&this.dojoFg){
   // Foreground at the backdrop's own scale, bottom-aligned with it (its transparent band sits at the feet)
   const v=view.viewport,k=v[3]*1.4/this.dojoTex.h,bw=this.dojoTex.w*k,bottom=v[1]+v[3]-v[3]*0.04,w=this.dojoFg.w*k,h=this.dojoFg.h*k;
   const bx=Math.min(v[0],Math.max(v[0]+v[2]-bw,v[0]+v[2]/2-bw/2-view.center*view.scale));gl.mode(false);gl.draw(this.dojoFg,bx,bottom-h+v[3]*0.15+shake,bw,h,{add:false});}
  if(!plain)this.drawWeather(gl,view.viewport||[240,0,1440,1080],1,(view.center||0)*(view.scale||4.5));   // stretched to the backdrop width, native height
  if(!dojo&&!plain&&!globalThis.KIPerfGuard?.off('weather'))this.props?.drawWeather(gl,view.viewport||[240,0,1440,1080]);
  // KI2 880028D4 dims the completed actor/particle/weather scene at the end.
  if(dim&&dimAll)gl.subtractRect(...tintRect,dim);
  const pulse=this.world&&!silhouettes&&!this.app.reduceFlashing&&KINativeScreenEffects.pulse(this.world.sceneState);if(pulse)gl.pulseRect(...tintRect,pulse);
  // CPU Eyedol's defeat climax (native-eyedol-defeat-ki1.js flash: at scene tick 240 KI1 fades the palette to white, 32 steps,
  // held until the result): over his fountain of sparks the whole picture whites out as he explodes
  const boss=this.world?.sceneState.eyedolDefeat,white=boss?.count>=240?Math.min(32,boss.count-240+1)/32:0;if(white&&!silhouettes){gl.mode(false);gl.rect(...tintRect,[1,1,1,white]);}
  // Original screen window is applied after every scene layer, including actors
  // and front props. The framebuffer's scratch edge is never visible gameplay.
  if(this.stage&&!dojo&&!this.wide){const right=KINativeStage.visibleWidth(this.stage.definition);if(right<320){const [x,y,w,h]=view.viewport;gl.mode(false);gl.rect(x+w*right/320,y,w*(320-right)/320,h,[0,0,0,1]);}}
  // Ultimate crop for the KI2 Ship: its sway uncovers up to 4 rows of empty backdrop at the top
  // or bottom and loose rope ends at the left; 5-row bars top and bottom and an 8-column bar matching the right strip.
  if(this.stage?.definition.id==='ki2:12'&&!dojo){const [x,y,w,h]=view.viewport,k=w/320;gl.mode(false);gl.rect(x,y,w,5*k,[0,0,0,1]);gl.rect(x,y+h-5*k,w,5*k,[0,0,0,1]);gl.rect(x,y,8*k,h,[0,0,0,1]);}
  // Original announcers (titles, hit / damage digits, flare, bonus) over the 4:3 game area, after every scene layer
  for(const a of this.announcers?.values()||[]){gl.mode(false);a.draw(view.viewport||[240,0,1440,1080]);}
  gl.clip(null);gl.mode(false);gl.end();
 }
 // Where the attacker's game has its original announcer, it draws the titles: the HUD element keeps its label and state classes only.
 showDadCombo(panel,side,hits,name,hitLabel){
  const damage=hits?this.comboDamage(side,hits):null;
  const percent=damage==null?'':Math.max(0,Math.min(999,Math.round(damage)))+'%';
  const stats=hits?hitLabel+(percent?' · '+percent:''):'';
  const key='dad:'+name+':'+stats;
  if(panel.comboKey===key)return;
  const previous=panel.comboKey;
  panel.comboKey=key;
  panel.combo.className='nt-combo nt-dad-callout';
  if(name&&!this.app.reduceFlashing&&!previous?.startsWith('dad:'+name+':'))panel.combo.classList.add('pop');
  panel.combo.textContent=[name,stats].filter(Boolean).join('\n');
  if(hits)panel.combo.setAttribute('aria-label',[name,hitLabel,percent&&percent+' damage'].filter(Boolean).join(', '));
  else panel.combo.removeAttribute('aria-label');
 }
 // Combo damage uses accepted hit losses, including captures and bar breaks. The completed total survives training refill.
 comboDamage(side,count){
  const damage=this.world?.stats?.comboDamage(side,count);
  if(damage!=null)return damage*100/0x7800;
  const start=this.comboStart?.[side],victim=this.actors?.[side^1];
  if(!start||!victim)return null;
  const health=victim.read(0x54,2),lost=start.second===victim.read(0x8F)?start.hp-health:start.hp+0x7800-health;
  return Math.max(0,lost*100/0x7800);
 }
 // Cinder ember art with its intensity moved into alpha (white, alpha = grey level, a little boosted); null until converted.
 // Cinder's ember art made solid (brightness becomes opacity), one texture per frame. Built while the fight loads
 // (prepareEmbers: the frames used to be fetched again mid-fight); drawing falls back to it.
 emberArt(url){const cache=this.emberCache||=new Map();if(cache.has(url))return cache.get(url);this.emberBuild(url);return null;}
 emberBuild(url){const cache=this.emberCache||=new Map(),pending=this.emberPending||=new Map();if(cache.has(url))return Promise.resolve(cache.get(url));if(pending.has(url))return pending.get(url);cache.set(url,null);
  const job=fetch(url).then(r=>r.blob()).then(createImageBitmap).then(b=>{if(this.disposed)return null;const c=document.createElement('canvas');c.width=b.width;c.height=b.height;const x=c.getContext('2d');x.drawImage(b,0,0);const img=x.getImageData(0,0,c.width,c.height),d=img.data;
   for(let i=0;i<d.length;i+=4){const v=Math.max(d[i],d[i+1],d[i+2])*d[i+3]/255,a=Math.min(255,v*1.35);d[i]=d[i+1]=d[i+2]=255;d[i+3]=a<24?0:a;}const t=this.app.gl.texture(img);cache.set(url,t);return t;}).catch(()=>null).finally(()=>pending.delete(url));
  pending.set(url,job);return job;}
 prepareEmbers(roster=this.pick){const jobs=[];for(const p of roster)if(p.char.game===1&&p.char.type===7){const frames=this.effects?.get(1)?.get(6*6+(p.color||0)+1)?.get(200)||[];for(const g of frames)if(g?.asset)jobs.push(this.emberBuild(g.asset));}return Promise.all(jobs);}
 // KI2 particle pool (88003928): chunk 6 / 10 index art, ramp +3, fade over the last 16 frames. which: 'front' (everything
 // but tracker particles behind their fighter) or 'behind' (owner's tracker ring far side, drawn before that fighter)
 drawParticlePool(gl,place,shake,which,owner){
  if(!(this.world&&(this.particleArt||this.hitArt?.get(1))))return;
   const queue=this.particleDrawQueue;queue.length=0;const extraOnly=!KIExtraImpactParticles.originalOn(),originalColor=KIExtraImpactParticles.colorMode('original');   // Extra or Off: the arcade's impact particles are not drawn
   for(const p of this.world.particles.list){if(p.type>=3&&p.type<=6||p.impact&&extraOnly)continue;
    // Fulgore's tracker ring (track = marked fighter): its far side is drawn before that fighter (drawParticlePool 'behind')
    if(p.track!==undefined){const t=this.actors[p.track],behind=!!t&&(p.z|0)>(t.read(8,4)|0);if(which==='behind'?(p.track!==owner||!behind):behind)continue;}else if(which==='behind')continue;
    const game=p.game||2,look=KINativeParticlesKI2.Scene.look(p),g=game===1?this.hitArt?.get(1)?.get(look.chunk)?.[look.frame]:this.particleArt?.[look.chunk]?.[look.frame];if(!g)continue;
    if(queue.length>=this.particleDrawPool.length)break;const item=this.particleDrawPool[queue.length];item.p=p;item.game=game;item.g=g;item.fade=look.fade;item.key=((look.chunk*64+look.frame)*256+p.ramp)*32+((look.fade&62)>>>1);queue.push(item);
   }
   // These sprites all use positive additive blending. Grouping identical shader
   // state preserves additive output within framebuffer rounding and avoids per-particle submissions.
   if(this.particleDrawBatching!==false)queue.sort((a,b)=>a.key-b.key);
   for(const item of queue){const p=item.p,g=item.g,tex=this.app.tex.get(g.asset);if(!tex)continue;
    const at=place(p.x,p.y,p.z||0),scale=at.scale,fx=at.x,fy=at.y+shake;
    const palette=this.additivePalettes.get(item.game);if(!palette)continue;const variant=this.particleColoursEnabled===false?null:this.particleColours?.get(item.game,g.asset,p.ramp,item.fade),sprite=this.particleColours?.apply(item.options,variant,palette,p.ramp,item.fade)||tex;const tint=p.impact?KIExtraImpactParticles.layerTint('original',p.hitStrength,originalColor):null;item.options.gray=!!tint;item.options.tint=tint?[...tint,1]:null;gl.draw(sprite,fx-g.x*scale,fy-(tex.h-g.y)*scale,tex.w*scale,tex.h*scale,item.options);
   }

 }
 // Spinal skulls: KI1 88002424 / KI2 88003928, owner animation 150, using the source stage projector for all three orbit
 // coordinates and depth scale. Ultimate draws a skull whose orbit is behind its owner (deeper than the owner's z; the
 // camera looks toward +z) just before the owner's sprite, so the skulls pass behind and in front as they circle.
 // which: 'front', or 'behind' for one owner.
 // Santa's sack gulp sound: roster sackSound (the user's bell tree + burp), decoded once; KI2 sound 301 (Spinal's absorb)
 // when there is no file yet or it fails to load
 playSackSound(side){
  const url=this.pick[side]?.char.sackSound,ctx=this.app.audio?.(),fallback=()=>this.audio.enqueue([{kind:'sound',game:2,id:301}],this.t);
  if(!url||!ctx)return fallback();
  const cache=globalThis.KISackSounds||(globalThis.KISackSounds={});
  const entry=cache[url]||(cache[url]=fetch(url).then(r=>r.ok?r.arrayBuffer():null).then(b=>b?ctx.decodeAudioData(b):null).catch(()=>null));
  entry.then(buffer=>{if(!buffer)return fallback();const s=ctx.createBufferSource(),g=ctx.createGain();g.gain.value=this.app.levels?.sfx??1;s.buffer=buffer;s.connect(g);g.connect(globalThis.KIAudioBus?.ctx===ctx?KIAudioBus.game:ctx.destination);s.onended=()=>{s.disconnect();g.disconnect();};s.start();});
 }
 drawSkulls(gl,place,shake,which,owner){
  if(!this.world)return;const view=this.lastView;
  for(const p of this.world.particles.list){if(p.type<3||p.type>6)continue;
   const owner0=this.actors[p.owner];if(!owner0||(which==='behind'&&p.owner!==owner))continue;if(((p.z|0)>(owner0.read(8,4)|0))!==(which==='behind'))continue;
   const d=this.data[p.owner],pick=this.pick[p.owner],o=this.actors[p.owner];if(!d||!pick||!o)continue;
   const f=KINativeFrames.select(d.main.get(150),((p.anim&0xFC)>>2)+1);if(!f?.file)continue;
   const original=!!d.art1x,g=original?d.original.get(f.offset):f;if(!g)continue;
   const ch=pick.char,dir=original?ch.costumeDir(pick.color).replace('_4x',''):ch.costumeDir(pick.color),tex=this.app.tex.get(g.asset||'arcade/'+dir+'/'+(original?g.file:g.file.replace(/\.png$/,'.webp')));if(!tex)continue;
   const artScale=g.sourceScale||(original?1:4),lift=p.y+((p.z-(o.read(8,4)|0))>>2);
   const at=view.point?place(p.x,p.y,p.z):place(p.x,lift,0),scale=at.scale,fx=at.x,fy=at.y+shake;
   gl.draw(tex,fx-g.x*scale,fy-(tex.h/artScale-g.y)*scale,tex.w*scale/artScale,tex.h*scale/artScale,{filter:true,tint:p.ramp===0xA5?[1,.2,.2,1]:[1,1,1,1]});
  }
 }
 appendHitCount(parent,text){
  const count=document.createElement('span');count.className='nt-hitcount';count.textContent=text;parent.appendChild(count);
 }
 glyphHTML(game,html){return this.announcers?.has(game)?'':html;}
 // One original announcer frame per world frame: queued records start on the attacker's game, every record advances.
 stepAnnouncer(){
  const w=this.world,q=w?.sceneState.announce;if(!w)return;
  if(this.announcerT!==undefined&&w.t<this.announcerT){
   this.dadAnnouncer?.stop();this.dadBreaker=null;
   for(const a of this.announcers?.values()||[])a.clear();
  }
  if(q?.length){
   const broken=q.some(event=>event.count===99);
   if(broken)for(const announcer of this.announcers?.values()||[])announcer.clear();
   for(const event of q){
    if(broken&&event.count!==99)continue;
    const game=this.actors[event.side].definition.game,announcer=this.announcers?.get(game);
    const damage=event.count>=2&&event.count<99?this.comboDamage(event.side,event.count):null;
    const value=game===2&&damage!=null?Math.trunc(damage):event.points;
    if(!this.dadAnnouncer){
     announcer?.start(event.side,event.count,value,event.flag);
     announcer?.setDamage?.(event.side,damage);
    }
    if(event.count>=2&&event.count<99&&this.comboHUD?.[event.side])this.comboHUD[event.side].announced=true;
   }
   q.length=0;
  }
  // each game's machine sees only its own fighters' scores; the other game's side counts as CPU (no bonus row)
  if(w.t!==this.announcerT)for(const [game,a] of this.announcers||[])a.step(this.actors.slice(0,2).map((x,i)=>({score:x.definition.game===game?x.read(0xB4,4)|0:0,cpu:!!w.players?.[i]?.cpu||x.definition.game!==game})),!!w.sceneState.ultra);
  this.announcerT=w.t;
 }
}
// KI announcer ladder, by hits
NativeTest.comboName=n=>['TRIPLE','SUPER','HYPER','BRUTAL','MASTER','AWESOME','BLASTER','MONSTER','KING','KILLER'][Math.min(n,12)-3];
NativeTest.glyphs=(game,text)=>{
 const glyphs=KIHudGlyphs[game];
 if([...text].some(c=>c!==' '&&!glyphs[c])){
  const span=document.createElement('span');span.className='nt-localized-glyphs';span.textContent=text;
  return span.outerHTML;
 }
 return text.split('').map(c=>c===' '?'<span class="sp"></span>':'<img alt="" src="'+glyphs[c]+'">').join('');
};
NativeTest.SIPHON_SHARE=0.2;NativeTest.SIPHON_TICKS=60;NativeTest.SIPHON_METER=8;   // stepShadowSiphon: share of each hit drained, over this many ticks; KI2 meter per hit (of 192)
// Side Callouts: the arcade "Left!" / "Right!" clips as {game: 1 or 2, track: 'xxxx' (lowercase hex)}; null = the browser voice
NativeTest.SIDE_CALL_CLIPS={left:{game:2,track:'1668'},right:{game:2,track:'1669'}};   // KI2 unused announcer clips
globalThis.KINativeTest=NativeTest;
})();




