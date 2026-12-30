// A / Start finishes the typing, then A, B, Select or Start closes it.
// Up / Down scroll. Shown through MainMenu.recordsView like the other full-screen views (step / close / info).
(function(){
'use strict';
const TEXT=[
 'In the present day, Killer Instinct is just a game. Everybody knows that.',
 'Then the sightings start. People swear they have seen its "characters" in real life. It was a popular game with a passionate fanbase, so: cosplayers. Right?',
 'You start digging, and find there really was an UltraTech. The first ones you turn up are dead ends: an environmental safety company that manages spill containment, a cement manufacturer in India. Then a third: a robotics firm that went under in the mid-90s.',
 'One lead survives. A plant that still makes spare parts for military equipment, under a new name, keeps showing up in the old robotics firm’s paperwork. You decide to take a closer look.',
 'You apply for a job there. They hire you almost instantly. Nobody is hiring these days... Why are they this eager? Maybe they already know why you’re here, and plan to use you somehow. Then again, what company doesn’t use its people? The feeling passes...',
 'They put you in a technical sector. A few nights of snooping later, behind a door nobody seems to use, you find a dusty old computer terminal. Two arcade cabinets sit in the corner, still plugged in.',
 'This is definitely the place...',
 'You check your pocket. Funny, you don’t usually carry cash, but you have a $5 bill on you.',
 'The terminal still boots.',
];
const LAST='ULTRATECH ARCHIVE · ACCESS GRANTED';
const STYLE=`
@font-face{font-family:Cousine;src:url("assets/fonts/Cousine-Regular.ttf") format("truetype");font-weight:400;font-display:swap}
@font-face{font-family:Cousine;src:url("assets/fonts/Cousine-Bold.ttf") format("truetype");font-weight:700;font-display:swap}
.backstory{--terminal-font:Cousine,"Consolas","Lucida Console",monospace;position:absolute;inset:0;display:flex;align-items:center;justify-content:center;z-index:5;pointer-events:auto;background:rgba(2,6,4,.82)}
.backstory .bs-screen{position:relative;width:1240px;height:860px;box-sizing:border-box;padding:46px 60px 40px;border:3px solid #2f6b45;border-radius:26px;overflow:hidden;
 background:radial-gradient(ellipse at 50% 45%,#0c2216 0%,#06120b 70%,#030806 100%);box-shadow:0 0 60px rgba(60,255,140,.15),inset 0 0 90px rgba(0,0,0,.85)}
.backstory .bs-screen::after{content:"";position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(0,0,0,.28) 0 2px,transparent 2px 5px)}
.backstory .bs-head{font:700 22px/1.2 var(--terminal-font);letter-spacing:.2em;color:#4dbb79;border-bottom:2px solid #1f4a30;padding-bottom:12px;margin-bottom:22px}
.backstory .bs-body{height:640px;overflow:hidden;font:400 30px/1.42 var(--terminal-font);color:#8cffb6;text-shadow:0 0 8px rgba(90,255,150,.45)}
.backstory .bs-body p{margin:0 0 22px}
.backstory .bs-body p.bs-last{color:#d6ffe4;font-weight:700;letter-spacing:.08em}
.backstory .bs-cursor{display:inline-block;width:.6em;height:1em;vertical-align:-.12em;background:#8cffb6;animation:bs-blink 1s steps(1) infinite}
.backstory .bs-more{position:absolute;right:60px;bottom:20px;font:700 22px var(--terminal-font);color:#8cffb6;letter-spacing:.12em;animation:bs-blink 1.2s steps(1) infinite}
.backstory .bs-more[hidden]{display:none}
.backstory .ui-foot.bs-buttons{right:60px;bottom:16px;font-size:24px}
.backstory .bs-buttons button{font-family:var(--terminal-font)}
.backstory .bs-foot{position:absolute;left:60px;right:460px;bottom:22px;font:400 20px var(--terminal-font);color:#3f8f60;letter-spacing:.1em}
@keyframes bs-blink{50%{opacity:0}}
`;
function style(){if(document.getElementById('bs-style'))return;const s=document.createElement('style');s.id='bs-style';s.textContent=STYLE;document.head.appendChild(s);}
class View{
 constructor(root,onExit){style();this.onExit=onExit;this.prev=0xFFFF;this.pos=0;this.done=false;this.info='';
  this.full=TEXT.concat(LAST).map(text=>globalThis.KILang?.t(text)??text);this.total=this.full.reduce((n,t)=>n+t.length,0);
  const el=this.el=document.createElement('div');el.className='menu backstory';
  el.innerHTML='<div class="bs-screen"><div class="bs-head">ULTRATECH // TERMINAL 07 · BACKSTORY</div><div class="bs-body" data-no-i18n></div><div class="bs-foot">A skip · Up / Down scroll · B back</div><div class="bs-more" hidden>▼ MORE</div></div>';
  KIMenu.promptCopy(el.querySelector('.bs-foot'),'A skip · Up / Down scroll · B back');
  root.append(el);this.body=el.querySelector('.bs-body');this.more=el.querySelector('.bs-more');this.body.addEventListener('scroll',()=>this.mark());el.addEventListener('click',()=>this.advance());
  // mouse: Skip finishes the typing (then reads Continue, which closes), Back closes at any time
  this.foot=KIMenu.footer(el.querySelector('.bs-screen'),[{key:'a',label:'Skip',act:()=>this.advance()},{key:'b',label:'Back',act:()=>this.close()}],'bs-buttons');
  el.addEventListener('wheel',e=>{this.body.scrollTop+=e.deltaY;e.preventDefault();},{passive:false});
  this.timer=setInterval(()=>this.type(3),16);this.render();
  // screen reader: the whole story at once (the typing is only the look), then the buttons
  setTimeout(()=>{if(!this.closed)globalThis.KINarrator?.say(['Backstory',...this.full,'Up and down scroll. B goes back.']);},120);}
 type(n){if(this.done)return;this.pos=Math.min(this.total,this.pos+n);if(this.pos>=this.total){this.done=true;clearInterval(this.timer);KIMenu.promptCopy(this.el.querySelector('.bs-foot'),'A / B back · Up / Down scroll');const skip=this.foot?.firstElementChild;if(skip)skip.lastChild.textContent='Continue';}this.render();}
 render(){let left=this.pos;const html=[];for(let i=0;i<this.full.length&&left>0;i++){const t=this.full[i],shown=t.slice(0,left);left-=t.length;
   const p=document.createElement('p');if(i===this.full.length-1)p.className='bs-last';p.textContent=shown;html.push(p);}
  const cursor=document.createElement('span');cursor.className='bs-cursor';(html[html.length-1]||this.body).appendChild(cursor);
  this.body.replaceChildren(...html);this.mark();}   // no auto-scroll: typing carries on below the screen until the player scrolls
 // "▼ MORE" whenever some of the text (typed so far) is below the screen
 mark(){const b=this.body;this.more.hidden=b.scrollTop+b.clientHeight>=b.scrollHeight-4;}
 advance(){if(!this.done){this.pos=this.total;this.type(0);}else this.close();}
 step(pads){const B=KIInput.BTN,pad=(pads[0]|pads[1])>>>0,now=pad&~this.prev;this.prev=pad;
  if(now&B.Up)this.body.scrollTop-=60;else if(now&B.Down)this.body.scrollTop+=60;
  if(now&(B.B|B.Start))this.advance();else if(now&(B.A|B.Select))this.close();}   // pad A = BTN.B (pick), pad B = BTN.A / Back (js/ui/menu.js)
 close(){if(this.closed)return;this.closed=true;clearInterval(this.timer);this.el.remove();globalThis.KINarrator?.stop?.();this.onExit();}
}
globalThis.KIBackstory=Object.freeze({View,TEXT});
})();
