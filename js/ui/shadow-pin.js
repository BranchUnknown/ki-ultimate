// BATSY's second stage, shared by the keyboard, controller and clickable PIN pad. Drawn as a safe's electronic keypad:
// a round brushed-steel ring on a black textured plate, an LCD readout (time left and the digits entered), three status
// lights (green: opened, red: wrong PIN, amber: time running out), a dark title plate and rubber keys with number and letters.
(function(){
'use strict';
const PIN='91939',TIME=30000;
const LETTERS={1:'A',2:'BCD',3:'E',4:'FGH',5:'IJK',6:'LMN',7:'OPQ',8:'RST',9:'UVW',0:'XYZ'};
const t=s=>globalThis.KILang?.t?KILang.t(s):s;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const key=(main,sub,aria)=>({html:true,label:'<span class="kp-key" aria-hidden="true"><b>'+esc(main)+'</b><small>'+esc(sub)+'</small></span><span class="kp-sr">'+esc(aria)+'</span>'});
class ShadowPin {
 constructor(root,onFinish){
  this.onFinish=onFinish;
  this.deadline=performance.now()+TIME;
  this.entered='';
  const digits=Array.from({length:9},(_,i)=>({...key(String(i+1),LETTERS[i+1],String(i+1)),act:()=>this.press(String(i+1))}));
  this.menu=new KIMenu(root,'ENTER PIN',[...digits,
   {...key('✱',t('Clear PIN'),t('Clear PIN')),act:()=>{this.flash(9);this.entered='';this.update();}},
   {...key('0',LETTERS[0],'0'),act:()=>this.press('0')},
   {...key('#',t('Cancel'),t('Cancel')),act:()=>this.finish(false)}
  ],{columns:3,cls:'shadow-pin kipad',onCancel:()=>this.finish(false)});
  if(!document.getElementById('kipad-css'))document.head.append(Object.assign(document.createElement('style'),{id:'kipad-css',textContent:CSS}));
  const box=this.menu.el.querySelector('.mbox');
  const top=document.createElement('div');top.className='kp-top';
  top.innerHTML='<div class="kp-leds" aria-hidden="true"><i class="kp-led kp-ok"></i><i class="kp-led kp-bad"></i><i class="kp-led kp-low"></i></div>';
  this.leds=top.querySelector('.kp-leds');box.append(this.leds);   // on the plate itself: centred between the ring and the keys
  this.clock=document.createElement('div');
  this.clock.className='shadow-pin-countdown kp-lcd';
  box.insertBefore(top,this.menu.rows[0]);
  box.insertBefore(this.clock,this.menu.rows[0]);
  this.status=document.createElement('div');
  this.status.className='shadow-pin-status';
  this.status.setAttribute('role','status');
  box.append(this.status);
  this.keydown=e=>{
   if(!/^\d$/.test(e.key)&&!['Backspace','Escape'].includes(e.key))return;
   e.preventDefault();e.stopPropagation();
   if(e.repeat||!this.update())return;
   if(e.key==='Escape')this.finish(false);
   else if(e.key==='Backspace'){this.entered=this.entered.slice(0,-1);this.update();}
   else this.press(e.key);
  };
  window.addEventListener('keydown',this.keydown,true);
  this.update();
 }
 update(){
  if(this.done)return false;
  const remaining=this.deadline-performance.now();
  if(remaining<=0){this.finish(false);return false;}
  const seconds=Math.ceil(remaining/1000);
  if(seconds<=15&&!this.joked){
   this.joked=true;
   this.status.textContent=t('You probably needed more prep time.');
  }
  this.leds.classList.toggle('low',seconds<=10);
  const display='0:'+String(seconds).padStart(2,'0')+'  ·  '+this.entered.padEnd(PIN.length,'_').split('').join(' ');
  if(this.clock.textContent!==display)this.clock.textContent=display;
  return true;
 }
 // the key lights up as if pressed (keyboard digits too); k is the key's position on the pad
 flash(k){const row=this.menu.rows[k];if(!row)return;row.classList.remove('kp-hit');void row.offsetWidth;row.classList.add('kp-hit');}
 led(kind){this.leds.classList.remove('ok','bad');void this.leds.offsetWidth;this.leds.classList.add(kind);}
 press(digit){
  if(!this.update())return;
  this.flash(digit==='0'?10:Number(digit)-1);
  this.entered+=digit;
  if(this.entered.length===PIN.length){
   if(this.entered===PIN){this.led('ok');this.finish(true);return;}
   this.entered='';
   this.led('bad');
   this.status.textContent=t('Incorrect PIN. Try again.');
  }
  this.update();
 }
 step(pads){if(this.update())this.menu.step(pads);}
 finish(passed){if(this.done)return;this.dispose();this.onFinish(passed);}
 dispose(){this.done=true;window.removeEventListener('keydown',this.keydown,true);this.menu.close();}
}
const CSS=`
.menu.shadow-pin.kipad .mbox{position:relative;box-sizing:border-box;width:560px;height:560px;padding:58px 92px 40px;border-radius:50%;
 grid-template-columns:repeat(3,1fr);grid-auto-rows:auto;column-gap:14px;row-gap:12px;align-content:center;clip-path:none;overflow:visible;scrollbar-width:none;max-height:none;
 border:16px solid transparent;
 background:radial-gradient(circle at 50% 42%,#3b3e42 0,#26282b 48%,#16171a 70%) padding-box,
  conic-gradient(from 200deg,#f4f6f8,#8d9399,#e9edf0,#5d6369,#d5dade,#7c8288,#fbfcfd,#9aa0a6,#f4f6f8) border-box;
 box-shadow:0 0 0 10px #101113,0 0 0 12px #2a2c2f,0 18px 50px #000c,inset 0 6px 18px #000d,inset 0 -3px 10px #ffffff14}
.menu.shadow-pin.kipad .mbox::before,.menu.shadow-pin.kipad .mbox::after{display:none}
.menu.shadow-pin.kipad{background:radial-gradient(#ffffff0d 1px,transparent 1.6px) 0 0/7px 7px,radial-gradient(#0000004d 1px,transparent 1.8px) 3px 4px/9px 9px,#121214}
.menu.shadow-pin.kipad .mt{grid-column:1/-1;justify-self:center;margin:-14px 0 6px;padding:9px 26px 11px;border-radius:0 0 22px 22px/0 0 18px 18px;
 font:800 15px/1 var(--ui-font);letter-spacing:.32em;color:#b9bec4;text-shadow:0 1px 0 #000;animation:none;filter:none;-webkit-text-stroke:0;transform:none;
 background:radial-gradient(ellipse at 50% 20%,#4a4f56 0,#1a1b1e 60%,#070708 100%);box-shadow:0 2px 0 #ffffff1a,inset 0 -4px 8px #0009,inset 0 1px 0 #ffffff14}
.kipad .kp-top{grid-column:1/-1;position:relative;height:0}
.kipad .kp-leds{position:absolute;left:41px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:30px}
.kipad .kp-led{display:block;width:9px;height:9px;border-radius:50%;background:#3a3c3f;box-shadow:inset 0 1px 2px #000,0 1px 0 #ffffff1a}
.kipad .kp-leds.ok .kp-ok{background:#49ff7a;box-shadow:0 0 10px #49ff7a,0 0 2px #fff inset}
.kipad .kp-leds.bad .kp-bad{background:#ff3b3b;box-shadow:0 0 10px #ff3b3b,0 0 2px #fff inset;animation:kp-blink .25s 4 steps(1)}
.kipad .kp-leds.low .kp-low{background:#ffb02e;box-shadow:0 0 10px #ffb02e;animation:kp-blink 1s infinite steps(1)}
@keyframes kp-blink{50%{opacity:.25}}
.menu.shadow-pin.kipad .kp-lcd{grid-column:1/-1;justify-self:center;min-width:230px;margin:2px 0 8px;padding:4px 14px;border-radius:5px;
 background:linear-gradient(#9fb98f,#87a676);color:#18240f;font:700 22px/1.3 Consolas,"Courier New",monospace;letter-spacing:.06em;white-space:pre;
 box-shadow:inset 0 2px 6px #0007,0 0 0 3px #0b0c0d,0 0 0 4px #ffffff22;text-shadow:0 1px 0 #ffffff33}
.menu.shadow-pin.kipad .mi{position:relative;display:flex;align-items:center;justify-content:center;height:48px;padding:0;margin:0;border-radius:12px;
 background:linear-gradient(#4a4e53,#2b2e32);border:2px solid #b9bfc5;color:#f2f4f6;clip-path:none;transform:none;
 box-shadow:0 3px 0 #0b0c0d,0 5px 8px #000a,inset 0 1px 0 #ffffff40;transition:transform .06s,box-shadow .06s,background .12s}
.menu.shadow-pin.kipad .mi::before,.menu.shadow-pin.kipad .mi::after{display:none}
.menu.shadow-pin.kipad .mi:nth-child(n){font-style:normal}
.menu.shadow-pin.kipad .mi.on{border-color:#ffffff;background:linear-gradient(#5a6168,#353a40);box-shadow:0 3px 0 #0b0c0d,0 0 14px #9fd0ff99,inset 0 1px 0 #ffffff55}
.menu.shadow-pin.kipad .mi.kp-hit{animation:kp-press .18s}
@keyframes kp-press{40%{transform:translateY(3px);box-shadow:0 0 0 #0b0c0d,0 2px 4px #000a,inset 0 2px 6px #0008;background:linear-gradient(#2b2e32,#3c4046)}}
.kipad .kp-key{display:flex;flex-direction:column;align-items:center;line-height:1}
.kipad .kp-key b{font:700 23px/1 var(--ui-font);text-shadow:0 1px 0 #000}
.kipad .kp-key small{margin-top:2px;font:700 9px/1 var(--ui-font);letter-spacing:.08em;color:#d6dadd;text-transform:uppercase}
.kipad .kp-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.menu.shadow-pin.kipad .shadow-pin-status{grid-column:1/-1;min-height:1.3em;margin-top:4px;color:#d9dde1;font:600 15px/1.3 var(--ui-font);text-align:center}
`;
globalThis.KIShadowPin=ShadowPin;
})();
