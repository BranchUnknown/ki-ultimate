// Ultratech Labs entrance: going into the lab from the main menu runs a heavy blast door over
// the screen. The two halves slam shut, the locking bolts pull back, the lamp turns green, the lab menu is put in place
// behind the door (onClosed), then the halves part (onDone: mainmenu.js plays audio/UI_Lab_Unlocked.ogg there).
// The door's sound is audio/UI_Lab_Door.ogg, on the one-shot effects bus (playDoor).
(function(){
'use strict';
const STYLE=`
.lab-door{position:fixed;inset:-9px;z-index:80;overflow:hidden;pointer-events:auto}
.lab-door .ld-half{position:absolute;top:0;bottom:0;width:50.5%;box-sizing:border-box;
 background:radial-gradient(circle at 50% 50%,#0006 0 3px,transparent 4px) 0 0/60px 60px,
  linear-gradient(180deg,#0000 0 30%,#0004 30% 31%,#0000 31% 69%,#0004 69% 70%,#0000 70%),
  linear-gradient(90deg,#2b3036,#4c545d 30%,#5d6670 50%,#41484f 75%,#22272c);
 box-shadow:inset 0 0 60px #000c}
.lab-door .ld-l{left:0;border-right:4px solid #111}
.lab-door .ld-r{right:0;border-left:4px solid #111}
.lab-door .ld-l::after,.lab-door .ld-r::after{content:"";position:absolute;top:0;bottom:0;width:46px;
 background:repeating-linear-gradient(45deg,#f2c21b 0 28px,#151515 28px 56px);box-shadow:inset 0 0 18px #000a}
.lab-door .ld-l::after{right:0}
.lab-door .ld-r::after{left:0}
.lab-door .ld-bolt{position:absolute;right:-70px;width:150px;height:46px;border-radius:6px;z-index:2;
 background:linear-gradient(180deg,#8d969f,#c9d0d6 40%,#6b737b);box-shadow:0 4px 10px #000a,inset 0 0 6px #0008}
.lab-door .ld-plate{position:absolute;left:50%;top:9%;translate:-50% 0;z-index:3;display:flex;align-items:center;gap:22px;
 padding:14px 30px;border:3px solid #111;border-radius:10px;background:linear-gradient(180deg,#30353b,#1b1f23);box-shadow:0 6px 16px #000b}
.lab-door .ld-lamp{width:34px;height:34px;border-radius:50%;background:#ff2a2a;box-shadow:0 0 18px #ff2a2a,inset 0 -4px 8px #0006;transition:background .15s,box-shadow .15s}
.lab-door .ld-lamp.go{background:#3dff7a;box-shadow:0 0 26px #3dff7a,inset 0 -4px 8px #0006}
.lab-door .ld-text{font:700 30px/1 "Consolas","Lucida Console",monospace;letter-spacing:.18em;color:#ffcf5a;text-shadow:0 2px 0 #000;white-space:nowrap}
.lab-door .ld-text.go{color:#8cffb6}
.lab-fog{position:fixed;inset:0;z-index:60;overflow:hidden;pointer-events:none;
 -webkit-mask-image:linear-gradient(0deg,#000 0 15%,transparent 58%);mask-image:linear-gradient(0deg,#000 0 15%,transparent 58%)}
.lab-fog i{position:absolute;bottom:-8%;width:46%;height:34%;border-radius:50%;filter:blur(26px);
 background:radial-gradient(closest-side,rgba(205,240,235,.55),rgba(150,215,210,.28) 55%,transparent)}
`;
function style(){if(document.getElementById('lab-door-style'))return;const s=document.createElement('style');s.id='lab-door-style';s.textContent=STYLE;document.head.appendChild(s);}
const wait=ms=>new Promise(r=>setTimeout(r,ms));

// ---- sound ----
// audio/UI_Lab_Door.ogg (the user's own door sound) replaces the synthesised slam, bolts and hiss. It starts with
// the door and plays to its end (including any tail). If it is still loading when the door starts, it
// starts that far in, to stay with the picture.
// its volume (45% by default, the user's level) and a custom file come from Ultratech Labs › UI Sounds › Lab Door
// (main.js uiAudio 'labDoor')
const DOOR='Lab Door';
function playDoor(app){const ctx=app.audio?.(),out=app.sfxBus?.();if(!ctx||!out||!app.preloadCustom)return;const t0=ctx.currentTime;
 const name=app.uiAudio?.resolve(DOOR)||DOOR,GAIN=app.uiAudio?.gain('labDoor')??.45;
 app.preloadCustom(name).then(buf=>{if(!buf)return;const now=ctx.currentTime,skip=Math.max(0,now-t0);if(skip>=buf.duration)return;
  const src=ctx.createBufferSource(),g=ctx.createGain();src.buffer=buf;g.gain.value=GAIN;src.connect(g);g.connect(out);src.start(now,skip);src.onended=()=>{src.disconnect();g.disconnect();};});}
// loads the file ahead of the first door (mainmenu.js calls this when the main menu opens)
function preload(app){app.preloadCustom?.(DOOR);}

// ---- the door ----
// The door and fog portal to the viewport frame. The menu root owns their lifetime.
async function run(app,host,{onClosed,onDone}={}){style();
 const el=document.createElement('div');el.className='lab-door';
 el.innerHTML='<div class="ld-half ld-l"></div><div class="ld-half ld-r"></div><div class="ld-plate"><i class="ld-lamp"></i><span class="ld-text">ULTRATECH LABS · AUTHORISED</span></div>';
 const [l,r]=el.querySelectorAll('.ld-half'),plate=el.querySelector('.ld-plate'),lamp=el.querySelector('.ld-lamp'),text=el.querySelector('.ld-text');
 const bolts=['22%','47%','72%'].map(top=>{const b=document.createElement('i');b.className='ld-bolt';b.style.top=top;l.appendChild(b);return b;});
 const frame=document.getElementById('frame');frame.appendChild(el);playDoor(app);
 const anim=(node,frames,ms,easing='ease',delay=0)=>node.animate(frames,{duration:ms,easing,delay,fill:'both'}).finished;
 plate.style.opacity='0';
 // shut
 await Promise.all([anim(l,[{transform:'translateX(-101%)'},{transform:'none'}],380,'cubic-bezier(.55,0,.9,.5)'),anim(r,[{transform:'translateX(101%)'},{transform:'none'}],380,'cubic-bezier(.55,0,.9,.5)')]);
 anim(el,[{transform:'none'},{transform:'translate(-7px,5px)'},{transform:'translate(6px,-4px)'},{transform:'translate(-3px,2px)'},{transform:'none'}],220,'linear');
 anim(plate,[{opacity:0},{opacity:1}],160);
 await wait(320);
 // bolts pull back into the left half, one by one
 for(const b of bolts){anim(b,[{transform:'none'},{transform:'translateX(-130px)'}],120,'ease-in');await wait(120);}
 lamp.classList.add('go');text.classList.add('go');text.textContent='ULTRATECH LABS · ACCESS GRANTED';
 await wait(260);
 if(!host.isConnected){el.remove();return;}
 onClosed?.();
 // the gas is already lying on the lab floor behind the shut door: it is there when the halves part
 fog(frame,el);
 await wait(140);
 // open
 const secs=.7;anim(plate,[{opacity:1},{opacity:0}],180);
 await Promise.all([anim(l,[{transform:'none'},{transform:'translateX(-101%)'}],secs*1000,'cubic-bezier(.5,0,.3,1)'),anim(r,[{transform:'none'},{transform:'translateX(101%)'}],secs*1000,'cubic-bezier(.5,0,.3,1)')]);
 el.remove();if(host.isConnected)onDone?.();else clearFog();}
// ---- floor fog ----
// Gas from the door: fog lying on the lab floor, put in while the door is shut, so it is
// already there as the door opens; it drifts outwards and thins, gone ~10 s later. Under the door while it opens (before), over the lab menu; it takes no clicks.
// clearFog: leaving the lab sooner takes it away at once (mainmenu.js leaveLab).
const FOG_MS=10000;let fogEl=null;
function fog(host,before){clearFog();const f=fogEl=document.createElement('div');f.className='lab-fog';
 const puffs=[[-12,0],[8,.3],[28,.1],[48,.4],[66,.2],[84,.5],[22,.6],[60,.7]];
 for(const [x,d] of puffs){const p=document.createElement('i');p.style.left=x+'%';f.appendChild(p);
  const dir=x<38?-1:1;
  p.animate([{transform:'none',opacity:1},{transform:`translate(${dir*8}%,-4%) scale(1.1)`,opacity:1,offset:.2},{transform:`translate(${dir*24}%,-16%) scale(1.4)`,opacity:.8,offset:.6},{transform:`translate(${dir*34}%,-26%) scale(1.6)`,opacity:0}],
   {duration:FOG_MS-d*1000,easing:'ease-in-out',fill:'both'});}
 host.insertBefore(f,before||null);
 f.animate([{opacity:1},{opacity:1,offset:.2},{opacity:.85,offset:.5},{opacity:0}],{duration:FOG_MS,easing:'linear',fill:'both'}).finished.then(()=>{if(fogEl===f)clearFog();},()=>{});}
function clearFog(){fogEl?.remove();fogEl=null;}
globalThis.KILabDoor=Object.freeze({run,preload,clearFog});
})();
