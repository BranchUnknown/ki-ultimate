// Slowdown Guard can suspend stage weather during a fight. It asks before disabling other effects,
// and restores optional effects at the end of the match. Rendering quality reductions remain session-only.
// main.js calls KIPerfGuard.frame(app, now, rendered) once a display frame; effects ask KIPerfGuard.off('weather') etc.
// Options > Graphics > Hardware Settings > Slowdown Guard turns it off (kiu.perfGuard = 'off'). Classic (emulated arcade)
// screens are left alone.
//
// Wrong graphics card (Bug Forum #122): on a PC with two graphics cards the browser can draw the game on the slow one
// built into the processor. WebGL names the card it draws on; WebGPU, asked for its high-performance adapter, names the
// fast one. When they are different makers and the fast one is NVIDIA or AMD, a menu (outside fights, once a session)
// says how to set the browser to High performance in Windows. Don't Show Again keeps it quiet for that pair of cards.
(function(){
'use strict';
const WINDOW=2000;        // ms of play judged at a time
const SETTLE=3000;        // ms ignored after a screen change (loading, texture uploads)
const BAD_WINDOWS=2;      // windows in a row below the bar before acting
const BAR=.8;             // below 80% of the target picture rate counts as struggling
const MEMORY_BAR=.88;     // JS heap above 88% of its limit counts too (Chromium reports it)

const EFFECTS=['weather','particles','menuVfx','ladderEffects'];
const NAMES={weather:'weather',particles:'extra hit effects',menuVfx:'menu fire and smoke',ladderEffects:'extra ladder effects',upscales:'Upscaled fighter art',supersample:'Supersampling'};
const lower=app=>app.renderScale>.75?.75:.5;   // the next Resolution step down (the 'lowres' question)
const enabled=()=>{try{return localStorage.getItem('kiu.perfGuard')!=='off';}catch{return true;}};
const currentMatch=app=>app.screen?.world?.training?null:app.screen?.world?.match;
const running=match=>!!match&&['intro','fight','bar-break','finisher'].includes(match.phase);
const inFight=app=>{const match=currentMatch(app);return running(match)&&!match.paused;};
// Classic mode (the original arcade code on the emulated board: arcade.js, fight.js) is never judged: its speed is the
// emulator's, and nothing this guard turns off is drawn there
const classic=app=>{const s=app.screen;return !!(s&&((globalThis.KIFight&&s instanceof KIFight)||(globalThis.KIArcade&&s instanceof KIArcade)));};
// which maker a graphics card name belongs to ('' when unknown)
const maker=text=>{const t=String(text||'').toLowerCase();
 return /nvidia|geforce|quadro|rtx|gtx/.test(t)?'nvidia':/\bamd\b|radeon|\bati\b/.test(t)?'amd':/intel|\buhd\b|iris/.test(t)?'intel':/apple/.test(t)?'apple':/qualcomm|adreno/.test(t)?'qualcomm':'';};
const MAKERS={nvidia:'NVIDIA',amd:'AMD',intel:'Intel',apple:'Apple',qualcomm:'Qualcomm'};
const browserExe=()=>{const b=(navigator.userAgentData?.brands||[]).map(x=>x.brand).join(' ')+' '+navigator.userAgent;
 return /Edg/.test(b)?['Microsoft Edge','msedge.exe']:/Opera|OPR/.test(b)?['Opera','opera.exe']:/Chrome/.test(b)?['Google Chrome','chrome.exe']:['your browser',''];};
// names and the "and" in the player's language: the sentences around them are translated as patterns (strings-1-0-4.js)
const t=s=>globalThis.KILang?.t?KILang.t(s):s;
const list=names=>{
 names=names.map(t);
 const language=globalThis.KILang?.lang||document.documentElement.lang;
 if(language==='ja'||language==='zh-Hans')return names.join('、');
 return names.length<2?names.join(''):names.slice(0,-1).join(', ')+' '+t('and')+' '+names.at(-1);
};

const G={
 dropped:new Set(),keepEffects:false,declined:false,pending:false,menu:null,warnedStill:false,
 card:null,cardShown:false,
 stats:{fps:0,target:60,bad:0,memory:0,windows:0},
 off(name){return this.dropped.has(name);},
 enabled,
 setEnabled(on){try{localStorage.setItem('kiu.perfGuard',on?'on':'off');}catch{}if(!on){this.restoreEffects();this.pending=false;}this.reset(performance.now());},
 reset(now){this.start=now;this.pictures=0;this.stats.bad=0;},

 restoreEffects(){for(const name of EFFECTS)this.dropped.delete(name);},
 setKeepEffects(on){this.keepEffects=on;if(on)this.restoreEffects();this.pending=false;this.declined=false;this.reset(performance.now()+SETTLE);},
 effectsLeft(app){return this.keepEffects?[]:EFFECTS.filter(n=>!this.off(n)&&(n!=='menuVfx'||app.menuVfx)&&(n!=='particles'||globalThis.KIExtraImpactParticles?.extrasWanted?.()!==false));},
 askLeft(app){
  const effects=this.effectsLeft(app);if(effects.length)return effects;
  const out=[];if(!this.off('upscales')&&!app.art1x)out.push('upscales');if(!this.off('supersample')&&app.renderScale>1)out.push('supersample');
  if(!out.length&&app.renderScale>.5&&app.renderScale<=1)out.push('lowres');return out;
 },

 frame(app,now,rendered){
  const match=currentMatch(app);
  if(this.match&&(this.match!==match||!running(match)||match.frame<this.matchFrame)){
   this.restoreEffects();this.reset(now+SETTLE);
  }
  this.match=running(match)?match:null;this.matchFrame=match?.frame;
  if(this.menu&&!this.menu.el.isConnected)this.menu=null;
  if(!this.card&&app.gl)this.checkCard(app);
  if(this.card?.wrong&&!this.cardShown&&!this.menu&&!inFight(app)&&!document.hidden&&!this.cardDismissed())this.askCard(app);
  if(this.pending&&!this.menu&&!inFight(app)&&!document.hidden&&enabled()&&!classic(app))this.ask(app);
  const gap=now-(this.lastFrame??now);this.lastFrame=now;
  if(!enabled()||document.hidden||!app.screen||classic(app)){this.reset(now);this.screen=app.screen;return;}
  // Backgrounded browser panes may report visible while their frame cadence is throttled.
  if(gap>=500&&document.hasFocus?.()===false){this.reset(now);return;}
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
  const match=currentMatch(app);
  const active=match&&!match.paused&&match.phase==='fight';
  const weather=active&&app.screen.weather?.()?.type;
  if(weather&&weather!=='clear'&&!this.keepEffects&&!this.off('weather')){
   this.drop(app,'weather');
   app.toast?.(t('Stage weather is off until this match ends.'));
   return;
  }
  if(!this.declined&&!this.pending&&this.askLeft(app).length){
   this.pending=true;this.why=why;
   if(inFight(app))app.toast?.(why+'. You will get options to speed it up after this fight.');
   return;
  }
  if(!this.warnedStill&&!this.pending&&!this.menu){
   this.warnedStill=true;
   app.toast?.(why+(app.gl?.software?'. The browser is not using the graphics card: turn on hardware acceleration in its settings.':
    this.card?.wrong?'. It is drawing on '+this.card.drawingName+', not the faster '+this.card.fastName+' card: set the browser to High performance in Windows Settings › System › Display › Graphics.':
    '. Options › Graphics › Hardware Settings shows what it is drawing with.'));
  }
 },

 drop(app,name){
  this.dropped.add(name);
  if(name==='upscales'){app.art1x=true;if(globalThis.KIDirectStream)KIDirectStream.enabled=app.originalSource==='stream';app.tex?.dropMatching?.(/arcade\/art\/kinst2?\/fighters/);}
  if(name==='supersample')app.sessionRenderScale?.(1);
  if(name==='lowres'){app.sessionRenderScale?.(lower(app));this.dropped.delete('lowres');}
 },

 // the wrong-card check: compares the card WebGL draws on with WebGPU's high-performance adapter. fake ({renderer,
 // adapter}) is for tests. No WebGPU, no adapter or the same maker: nothing to say (a PC with one card lands here)
 async checkCard(app,fake){
  this.card={checking:true};
  const renderer=fake?.renderer??[app.gl?.renderer,app.gl?.vendor].join(' ');
  let adapter=fake?.adapter;
  if(adapter===undefined){
   try{adapter=navigator.gpu?await Promise.race([navigator.gpu.requestAdapter({powerPreference:'high-performance'}),new Promise(r=>setTimeout(()=>r(null),2000))]):null;}catch{adapter=null;}
  }
  const info=adapter?.info||{},fastText=[info.vendor,info.architecture,info.description].filter(Boolean).join(' ');
  const drawing=maker(renderer),fast=maker(fastText);
  const drawingName=globalThis.KIGL?.shortName?KIGL.shortName(fake?.renderer??app.gl?.renderer).replace(/ · .*$/,''):renderer;
  const fastName=info.description||MAKERS[fast]||'';
  this.card={drawing,fast,drawingName,fastName,wrong:!!(drawing&&fast&&drawing!==fast&&(fast==='nvidia'||fast==='amd')&&!app.gl?.software)};
  return this.card;
 },
 cardKey(){return this.card?this.card.drawing+'>'+this.card.fast:'';},
 cardDismissed(){try{return localStorage.getItem('kiu.cardWarning.off')===this.cardKey();}catch{return false;}},
 askCard(app){
  this.cardShown=true;const c=this.card,[browser,exe]=browserExe();
  style();
  const host=document.createElement('div');host.className='perf-guard';document.body.appendChild(host);
  const close=()=>{this.menu?.close();this.menu=null;host.remove();};
  const extra=c.fast==='nvidia'?' Or: NVIDIA Control Panel › Manage 3D Settings › Program Settings, pick '+browser+' and choose the high-performance NVIDIA processor.':
   c.fast==='amd'?' Or: AMD Software › Gaming › Graphics, add '+browser+' and pick the separate card.':'';
  this.menu=new KIMenu(host,'SLOWER GRAPHICS CARD',[
   {label:'OK',act:close},
   {label:'Don\'t Show Again',act:()=>{try{localStorage.setItem('kiu.cardWarning.off',this.cardKey());}catch{}close();}},
  ],{onCancel:close,subtitle:'The game is drawing on '+c.drawingName+', but this PC also has a faster '+c.fastName+' card. To use it: Windows Settings › System › Display › Graphics, find '+browser+(exe?' (or Add an app: '+exe+')':'')+', set it to High performance, then close and reopen the game.'+extra});
 },

 // the question: a small menu over whatever screen is showing (pads reach it through main.js while it is open)
 ask(app){
  this.pending=false;const names=this.askLeft(app);if(!names.length)return;
  style();
  const host=document.createElement('div');host.className='perf-guard';document.body.appendChild(host);
  const close=()=>{this.menu?.close();this.menu=null;host.remove();};
  if(EFFECTS.includes(names[0])){
   this.menu=new KIMenu(host,'RUNNING SLOW',[
    {label:'Turn Off Effects',act:()=>{for(const name of names)this.drop(app,name);close();}},
    {label:'Keep Them',act:()=>{this.declined=true;close();}},
   ],{onCancel:()=>{this.declined=true;close();},subtitle:this.why+'. '+t('Turn off optional effects until the next match ends?')+' '+list(names.map(n=>NAMES[n]))});
   return;
  }
  if(names[0]==='lowres'){
   const step=lower(app);
   this.menu=new KIMenu(host,'RUNNING SLOW',[
    {label:'Lower It To '+step+'x For This Session',act:()=>{this.drop(app,'lowres');close();app.toast?.('Drawing at '+step+'x resolution until the game is closed.');}},
    {label:'Keep It',act:()=>{this.declined=true;close();}},
   ],{onCancel:()=>{this.declined=true;close();},subtitle:this.why+'. Drawing at '+step+'x resolution ('+Math.round(step*step/app.renderScale/app.renderScale*100)+'% of the pixels) is much lighter on the graphics card; the picture gets softer. Your saved Resolution stays as it is.'});
   return;
  }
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
