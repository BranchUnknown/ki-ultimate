// Slowdown Guard: notices when this PC cannot keep up the game's picture rate (a weak or unused graphics card, the browser
// drawing in software, upscaled art that takes too long to draw, or memory running out) and turns off optional
// presentation for the rest of the session. Nothing here touches the fight itself, and nothing is saved: the player's
// settings are back the next time the game opens.
//
//  - Dropped by itself, with a note at the top of the screen: the stage weather layers (snow, rain, the Rift Storm...),
//    the Extra hit particles (back to the arcade's own sparks) and the main menu's fire and smoke.
//  - Offered, with a question (never in the middle of a fight: it waits for the next menu): Upscaled fighter art (back
//    to the arcade art) and Supersampling (back to the display's own resolution), which cost the most but are the
//    player's visible choice.
//
// main.js calls KIPerfGuard.frame(app, now, rendered) once a display frame; effects ask KIPerfGuard.off('weather') etc.
// Options > Graphics > Hardware Settings > Slowdown Guard turns it off (kiu.perfGuard = 'off'). Classic (emulated arcade)
// screens are left alone.
(function(){
'use strict';
const WINDOW=2000;        // ms of play judged at a time
const SETTLE=3000;        // ms ignored after a screen change (loading, texture uploads)
const BAD_WINDOWS=2;      // windows in a row below the bar before acting
const BAR=.8;             // below 80% of the target picture rate counts as struggling
const MEMORY_BAR=.88;     // JS heap above 88% of its limit counts too (Chromium reports it)

const AUTO=['weather','particles','menuVfx','ladderEffects'];
const NAMES={weather:'weather',particles:'extra hit effects',menuVfx:'menu fire and smoke',ladderEffects:'extra ladder effects',upscales:'Upscaled fighter art',supersample:'Supersampling'};
const enabled=()=>{try{return localStorage.getItem('kiu.perfGuard')!=='off';}catch{return true;}};
const inFight=app=>{const s=app.screen;return !!(s&&(s.world||(globalThis.KIFight&&s instanceof KIFight)||(globalThis.KIArcade&&s instanceof KIArcade)||(globalThis.KIDadFighter&&s instanceof KIDadFighter)));};
// Classic mode (the original arcade code on the emulated board: arcade.js, fight.js) is never judged: its speed is the
// emulator's, and nothing this guard turns off is drawn there
const classic=app=>{const s=app.screen;return !!(s&&((globalThis.KIFight&&s instanceof KIFight)||(globalThis.KIArcade&&s instanceof KIArcade)));};
const list=names=>names.length<2?names.join(''):names.slice(0,-1).join(', ')+' and '+names.at(-1);

const G={
 dropped:new Set(),declined:false,pending:false,menu:null,warnedStill:false,
 stats:{fps:0,target:60,bad:0,memory:0,windows:0},
 off(name){return this.dropped.has(name);},
 enabled,
 setEnabled(on){try{localStorage.setItem('kiu.perfGuard',on?'on':'off');}catch{}this.reset(performance.now());},
 reset(now){this.start=now;this.pictures=0;this.stats.bad=0;},

 // what can still be turned off: automatic ones, then the ones to ask about
 autoLeft(app){return AUTO.filter(n=>!this.dropped.has(n)&&(n!=='menuVfx'||app.menuVfx)&&(n!=='particles'||globalThis.KIExtraImpactParticles?.extrasWanted?.()!==false));},
 askLeft(app){const out=[];if(!this.dropped.has('upscales')&&!app.art1x)out.push('upscales');if(!this.dropped.has('supersample')&&app.renderScale>1)out.push('supersample');return out;},

 frame(app,now,rendered){
  if(this.menu&&!inFight(app)&&!this.menu.el.isConnected)this.menu=null;
  if(this.pending&&!this.menu&&!inFight(app)&&!document.hidden)this.ask(app);
  if(!enabled()||document.hidden||!app.screen||classic(app)){this.reset(now);this.screen=app.screen;return;}
  if(app.screen!==this.screen){this.screen=app.screen;this.reset(now+SETTLE);return;}
  if(now<this.start)return;
  if(rendered)this.pictures++;
  const span=now-this.start;if(span<WINDOW)return;
  // the goal: 60 pictures a second (the game's own rate), or the Rendering cadence when that is lower. Not the measured
  // display rate: it is measured from the pictures drawn, so it sinks with them when the PC struggles
  const target=Math.min(60,app.renderFPS||60);
  const fps=this.pictures*1000/span,m=performance.memory,memory=m&&m.jsHeapSizeLimit?m.usedJSHeapSize/m.jsHeapSizeLimit:0;
  Object.assign(this.stats,{fps,target,memory,windows:this.stats.windows+1});
  this.start=now;this.pictures=0;
  const struggling=fps<target*BAR||memory>MEMORY_BAR;
  this.stats.bad=struggling?this.stats.bad+1:0;
  if(this.stats.bad>=BAD_WINDOWS){this.stats.bad=0;this.act(app,fps,target,memory>MEMORY_BAR);this.start=now+SETTLE;}
 },

 act(app,fps,target,memory){
  const why=memory?'The game is running low on memory':'The game is running slow ('+Math.round(fps)+' of '+Math.round(target)+' pictures a second)';
  const auto=this.autoLeft(app);
  if(auto.length){
   for(const n of auto)this.drop(app,n);
   app.toast?.(why+': '+list(auto.map(n=>NAMES[n]))+' turned off for this session.');
   return;
  }
  if(!this.declined&&!this.pending&&this.askLeft(app).length){
   this.pending=true;this.why=why;
   if(inFight(app))app.toast?.(why+'. You will get options to speed it up after this fight.');
   return;
  }
  if(!this.warnedStill&&!this.pending&&!this.menu){
   this.warnedStill=true;
   app.toast?.(why+(app.gl?.software?'. The browser is not using the graphics card: turn on hardware acceleration in its settings.':'. Options › Graphics › Hardware Settings shows what it is drawing with.'));
  }
 },

 drop(app,name){
  this.dropped.add(name);
  if(name==='menuVfx')app.menuVfx=0;   // in memory only: the saved setting stays
  if(name==='upscales'){app.art1x=true;if(globalThis.KIDirectStream)KIDirectStream.enabled=app.originalSource==='stream';app.tex?.dropMatching?.(/arcade\/art\/kinst2?\/fighters/);}
  if(name==='supersample')app.sessionRenderScale?.(1);
 },

 // the question: a small menu over whatever screen is showing (pads reach it through main.js while it is open)
 ask(app){
  this.pending=false;const names=this.askLeft(app);if(!names.length)return;
  style();
  const host=document.createElement('div');host.className='perf-guard';document.body.appendChild(host);
  const close=()=>{this.menu?.close();this.menu=null;host.remove();};
  this.menu=new KIMenu(host,'RUNNING SLOW',[
   {label:'Turn Off For This Session',act:()=>{for(const n of names)this.drop(app,n);close();app.toast?.(list(names.map(n=>NAMES[n]))+' off until the game is closed.');}},
   {label:'Keep Them',act:()=>{this.declined=true;close();}},
  ],{onCancel:()=>{this.declined=true;close();},subtitle:this.why+'. '+list(names.map(n=>NAMES[n]))+(names.length>1?' cost':' costs')+' the most to draw. Your saved settings stay as they are.'});
 },
};

function style(){if(document.getElementById('perf-guard-style'))return;const s=document.createElement('style');s.id='perf-guard-style';
 s.textContent='.perf-guard{position:fixed;inset:0;z-index:99990;display:flex;align-items:center;justify-content:center;background:#000a}.perf-guard .menu{position:static;transform:none;max-width:760px}';
 document.head.appendChild(s);}

globalThis.KIPerfGuard=G;
})();
