// Blitz codes: on the VS screen each human player sets three icons (the KI1 portraits) before the fight, the way the
// Midway sports games took icon codes on their matchup screen. Light attacks (Quick Punch / Quick Kick) turn icon 1,
// Medium attacks icon 2, Fierce attacks icon 3; every press steps to the next portrait. A combination in CODES switches on
// its match modifier for both fighters for the whole match. Local Versus (Blitz Codes: On) and the Ultimate Ladder's
// Survival mode open the entry; the fight screen (js/game/native-test.js) runs it and applies the result.
// The modifiers are Blitz's own (blitz* keys in the native-world context), separate from the Cheat Menu's.
(function(){
'use strict';
const KEY='kiu.blitz',SECONDS=10;
// Icon order: the KI1 select screen, Eyedol last. Codes name fighters by their key (ki1_<key>).
const icons=()=>KIRoster.cast.filter(c=>/^ki1_/.test(c.id)).sort((a,b)=>(a.boss?1:0)-(b.boss?1:0));
const key=c=>c.id.replace(/^ki1_/,'');
const CODES=Object.freeze([
 {id:'easyBreakers',name:'Easy Breakers',icons:['cinder','cinder','cinder'],info:'Any breaker strength breaks a combo',sound:[1,0x054E]},
 {id:'turbo',name:'Turbo',icons:['riptor','sabrewulf','spinal'],info:'Game speed +20%',sound:[1,0x05B2]},
 {id:'frozenClock',name:'Frozen Clock',icons:['glacius','glacius','glacius'],info:'The round timer stops',sound:[1,0x047D]},
 {id:'heavyHitters',name:'Heavy Hitters',icons:['thunder','thunder','thunder'],info:'Every hit does 50% more damage',sound:[1,0x156C]},
 {id:'overcharged',name:'Overcharged',icons:['fulgore','thunder','fulgore'],info:'Special meters stay full',sound:[1,0x00E8]},
 {id:'slowMode',name:'Slow Mode',icons:['eyedol','fulgore','spinal'],info:'Game speed -20%',sound:[1,0x109B]},
 {id:'noProjectiles',name:'No Projectiles',icons:['tjcombo','tjcombo','tjcombo'],info:'Fireballs and beams stay in the hand',sound:[1,0x1271]},
 // allies in the comics
 {id:'resistance',name:'Resistance',icons:['orchid','tjcombo','thunder'],info:'Half of combo damage is white: it recovers unless a heavy ender finishes it, and a breaker returns it at once',sound:[1,0x0139]},
 {id:'dizzyBrawl',name:'Dizzy Brawl',icons:['tjcombo','spinal','jago'],info:'Left and Right are reversed for both players'},
 {id:'doubleEdge',name:'Double Edge',icons:['jago','orchid','fulgore'],info:'Both fighters slowly lose health',sound:[1,0x1570]},
].map(Object.freeze));
// sound: [game, clip] the code plays as it is entered (sound test ids). Icon changes: one of the KI2 BOOP / BEEP blips.
const ICON_SOUNDS=[0x03D4,0x03D5,0x03D9,0x03DA];
function play(app,[game,clip]){const p=app?.sfx?.(game);if(p)p.command(clip);}
function enabled(){try{return localStorage.getItem(KEY)!=='0';}catch{return true;}}   // on by default
function setEnabled(on){try{localStorage.setItem(KEY,on?'1':'0');}catch{}}
// the code an icon combination makes (three icon indices), or null
// a code by its name as typed (dev console): case and spaces ignored; Turbo Mode / Fast Mode, Easy Combo Breakers also work
const NAMES={turbomode:'turbo',fastmode:'turbo',easycombobreakers:'easyBreakers'};
function find(text){const t=String(text).toLowerCase().replace(/[^a-z]/g,''),id=NAMES[t];return CODES.find(c=>c.id===id||c.name.toLowerCase().replace(/[^a-z]/g,'')===t)||null;}
function match(picks){const list=icons(),keys=picks.map(i=>list[i]&&key(list[i]));return CODES.find(c=>c.icons.every((k,j)=>k===keys[j]))||null;}
// the native-world context switches for a set of codes (each code once, whoever entered it)
function modifiers(codes){const on=new Set(codes.map(c=>c.id)),m={};
 if(on.has('easyBreakers'))m.blitzEasyBreakers=true;
 {const speed=(on.has('turbo')?1.2:1)*(on.has('slowMode')?0.8:1);if(speed!==1)m.blitzSpeed=speed;}   // both: 0.96
 if(on.has('noProjectiles'))m.blitzNoProjectiles=true;
 if(on.has('resistance'))m.blitzResistance=true;
 if(on.has('dizzyBrawl'))m.blitzReverse=true;
 if(on.has('doubleEdge'))m.blitzDoubleEdge=true;
 if(on.has('frozenClock'))m.blitzFrozenClock=true;
 if(on.has('heavyHitters'))m.blitzDamage=1.5;
 if(on.has('overcharged'))m.blitzOvercharged=true;
 return m;}
const STYLE=`
.blitz{position:absolute;bottom:9%;width:30%;transform:translateX(-50%);text-align:center;z-index:30;pointer-events:none;font-family:inherit}
.blitz.p1{left:25%}.blitz.p2{left:75%}
.blitz-head{font-size:30px;letter-spacing:6px;color:#ffcf5a;text-shadow:0 0 12px #c2410c,0 3px 0 #000}
.blitz-row{display:flex;justify-content:center;gap:18px;margin:10px 0 6px}
.blitz-slot{width:118px;height:118px;border:4px solid #ffcf5a;border-radius:8px;background:#000 center 30%/125% no-repeat;box-shadow:0 0 14px #ffb02088,inset 0 0 10px #000;transition:transform .08s}
.blitz-slot.bump{transform:scale(1.12)}
.blitz-keys{display:flex;justify-content:center;gap:18px;font-size:17px;letter-spacing:1px;color:#f3e6c8;opacity:.85;text-shadow:0 2px 0 #000}
.blitz-keys span{width:126px}
.blitz-code{height:40px;margin-top:6px;font-size:32px;letter-spacing:4px;color:#7dffb0;text-shadow:0 0 12px #2bff8a,0 3px 0 #000}
.blitz-code small{display:block;font-size:18px;letter-spacing:1px;color:#f3e6c8;text-shadow:0 2px 0 #000}
.blitz-time{position:absolute;left:50%;bottom:4%;transform:translateX(-50%);z-index:30;font-size:26px;letter-spacing:4px;color:#f3e6c8;text-shadow:0 3px 0 #000;pointer-events:none}
.blitz-banner{position:absolute;left:50%;bottom:calc(100% + 8px);transform:translateX(-50%);white-space:nowrap;padding:6px 22px;border:3px solid #7dffb0;border-radius:10px;background:#04140bdd;
 font-size:30px;letter-spacing:4px;color:#eafff2;text-shadow:0 0 12px #2bff8a,0 3px 0 #000;box-shadow:0 0 24px #2bff8a88;animation:blitz-pop .45s cubic-bezier(.2,1.6,.4,1) both}
.blitz-banner small{display:block;font-size:16px;letter-spacing:3px;color:#7dffb0}
@keyframes blitz-pop{0%{transform:translateX(-50%) scale(.3);opacity:0;filter:brightness(3)}100%{transform:translateX(-50%) scale(1);opacity:1;filter:brightness(1)}}
.blitz.entered .blitz-slot{border-color:#7dffb0;box-shadow:0 0 18px #2bff8a}
.blitz.closed .blitz-slot{border-color:#7a6a40;box-shadow:none}
.blitz-toast{position:absolute;left:50%;top:21%;transform:translateX(-50%);z-index:30;text-align:center;pointer-events:none;font-size:40px;letter-spacing:6px;color:#7dffb0;
 text-shadow:0 0 14px #2bff8a,0 3px 0 #000;animation:blitz-toast 3.2s ease-out forwards}
@keyframes blitz-toast{0%{opacity:0;transform:translateX(-50%) scale(.6)}10%{opacity:1;transform:translateX(-50%) scale(1)}75%{opacity:1}100%{opacity:0}}
`;
function style(){if(document.getElementById('blitz-style'))return;const s=document.createElement('style');s.id='blitz-style';s.textContent=STYLE;document.head.appendChild(s);}
const esc=t=>String(t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
// The entry on a VS screen. host: the VS screen element; players: which sides are human. done resolves when codes lock.
class Entry{
 constructor(host,players,{seconds=SECONDS,app=null,earlyConfirm=false}={}){
  style();this.list=icons();this.players=players;this.app=app;this.matched=[null,null];app?.sfx?.(1);app?.sfx?.(2);/* load both sound banks now */this.picks=[[0,0,0],[0,0,0]];this.prev=[0xFFFF,0xFFFF];this.open=true;
  this.earlyConfirm=earlyConfirm&&players.filter(Boolean).length===1;
  this.panels=players.map((human,i)=>{if(!human)return null;const el=document.createElement('div');el.className='blitz p'+(i+1);
   el.innerHTML='<div class="blitz-head">BLITZ CODE</div><div class="blitz-row">'+'<div class="blitz-slot"></div>'.repeat(3)+'</div><div class="blitz-keys"><span>Light</span><span>Medium</span><span>Heavy</span></div><div class="blitz-code"></div>';
   host.appendChild(el);return el;});
  this.timer=document.createElement('div');this.timer.className='blitz-time';host.appendChild(this.timer);
  this.ends=performance.now()+seconds*1000;this.done=new Promise(r=>{this.finish=r;});this.tick=setInterval(()=>this.clock(),100);
  this.players.forEach((h,i)=>h&&this.paint(i));this.clock();
  // screen reader (narrator.js): queued after the VS screen's fighter names
  // it takes the voice over the VS screen's fighter names until the codes lock
  globalThis.KINarrator?.claim('blitz');globalThis.KINarrator?.say('Blitz code. Input a blitz code with the attack buttons. '+seconds+' seconds'+(this.earlyConfirm?'. Press Start to confirm.':''),{owner:'blitz'});
 }
 clock(){const left=Math.max(0,Math.ceil((this.ends-performance.now())/1000));this.timer.textContent=this.open?'ENTER CODES · '+left+(this.earlyConfirm?' · '+KIInput.promptLabel('start',this.players.indexOf(true))+' TO CONFIRM':''):'';if(this.open&&left<=0)this.close();}
 close(){if(!this.open)return;this.open=false;clearInterval(this.tick);this.panels.forEach(p=>p?.classList.add('closed'));this.timer.textContent='';const codes=this.codes();
  globalThis.KINarrator?.say(['Codes locked',codes.length?(codes.length>1?'Active codes, ':'Active code, ')+codes.map(c=>c.name).join(', '):'No active code'],{owner:'blitz'});globalThis.KINarrator?.release('blitz');this.finish(codes);}
 // pads: the screen's pad words (KIInput.BTN). Each new press of a Light / Medium / Heavy button steps that icon.
 step(pads){if(!this.open)return;const B=KIInput.BTN,groups=[B.R|B.L,B.Y|B.B,B.X|B.A];
  for(let i=0;i<2;i++){if(!this.players[i])continue;const w=pads[i]||0,pressed=w&~this.prev[i];this.prev[i]=w;
   groups.forEach((g,slot)=>{if(pressed&g){this.picks[i][slot]=(this.picks[i][slot]+1)%this.list.length;this.paint(i,slot);play(this.app,[2,ICON_SOUNDS[Math.floor(Math.random()*ICON_SOUNDS.length)]]);}});
   if(this.earlyConfirm&&(pressed&B.Start)){this.close();return true;}}}
 paint(i,bump=-1){const p=this.panels[i];if(!p)return;const slots=p.querySelectorAll('.blitz-slot');
  slots.forEach((s,j)=>{s.style.backgroundImage='url("'+this.list[this.picks[i][j]].portraitUrl+'")';s.title=this.list[this.picks[i][j]].name;
   if(j===bump){s.classList.remove('bump');void s.offsetWidth;s.classList.add('bump');setTimeout(()=>s.classList.remove('bump'),90);}});
  const code=match(this.picks[i]);p.querySelector('.blitz-code').innerHTML=code?esc(code.name.toUpperCase())+'<small>'+esc(code.info)+'</small>':'';
  // a code just entered: its banner over the slots, and its sound
  if(code!==this.matched[i]){this.matched[i]=code;p.querySelector('.blitz-banner')?.remove();p.classList.toggle('entered',!!code);
   if(code){const b=document.createElement('div');b.className='blitz-banner';b.innerHTML='<small>CODE ENTERED</small>'+esc(code.name.toUpperCase());p.appendChild(b);if(code.sound&&bump>=0)play(this.app,code.sound);}}}
 // the codes entered, each once
 codes(){const out=[];for(let i=0;i<2;i++){if(!this.players[i])continue;const c=match(this.picks[i]);if(c&&!out.includes(c))out.push(c);}return out;}
 remove(){globalThis.KINarrator?.release('blitz');clearInterval(this.tick);this.panels.forEach(p=>p?.remove());this.timer.remove();}
}
// The codes in effect, over the fight's opening (the screen's root)
function toast(root,codes){if(!codes.length)return;style();const el=document.createElement('div');el.className='blitz-toast';el.innerHTML=codes.map(c=>esc(c.name.toUpperCase())).join('<br>');(document.getElementById('game-toast-layer')||root).appendChild(el);setTimeout(()=>el.remove(),3400);}
globalThis.KIBlitz=Object.freeze({CODES,SECONDS,icons,match,find,modifiers,enabled,setEnabled,Entry,toast});
})();
