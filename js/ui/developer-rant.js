(function(){
'use strict';
const CODE=[4,5,4,5,10,11,3,3,3];
const PAGES=[
 `Slow down and read. Most of what people complain about is already in the game, usually right in front of them. This is set up for you to make it your own. Don't like something? Change it.`,
 `Forgot how to do a finisher? Turn on easy finishers. That's what they're there for. Too hardheaded for that? The command list is right there dude.`,
 `"What's that weird thing on Kim Wu's stage?" It's there to restore her abandoned alternate ending. Similar things were restored in other places. "Why did they add a stage?" Because it seemed like a cool thing to do.`,
 `"Ew, Eyedol looks like toxic sludge. Why is Gargos inverted?" They're corrupted shadow lords from an alternate timeline. It's in the story, which you mashed through just like the initials screen. Still hate it? Fine. The original colors are still there, and you don't have to fight these versions either.`,
 `"I don't care for the 2013 stuff." Then play the classic modes. We kept them for you.`,
 `"Where do I get the ROMs?" Not from us. You need to own them. Don't pirate things and then blame the installer. With the right files, setup is simple.`,
 `"It's too hard!" Have you played the original? Of course it's hard. Have you tried switching the difficulty to "very easy"? If you're still getting crushed, use the ALLY code. Don't want to unlock everything? Unlock the dev menu or other cheats. Someone figured out how to in the first few weeks. Just want to get into the lab and create? Use the ULTRA code.`,
 `To those who get it: thank you.`,
 `To everyone else: stop expecting 24/7 tech support and AAA polish on every small detail. We're a bunch of unpaid fans, and for a good while "we" was just one person. BranchUnknown built the first beta solo, and help didn't come until weeks later. And yeah, AI did a lot of the heavy lifting on the code. If that's a dealbreaker, the original arcade games are still out there. You've also had 30 years to make your own.`
];
class DeveloperRant {
 constructor(owner){
  this.owner=owner;
  this.controllers=new Map();
  this.jokeUnlocked=false;
 }
 detect(pads){
  const connected=new Set(pads.map(pad=>pad.index));
  for(const index of this.controllers.keys())if(!connected.has(index))this.controllers.delete(index);
  let consumed=false;
  for(const pad of pads){
   const held=pad.buttons.flatMap((b,i)=>b.pressed||b.value>.5?[i]:[]);
   let state=this.controllers.get(pad.index);
   if(!state){this.controllers.set(pad.index,{held,steps:[]});continue;}
   const presses=held.filter(i=>!state.held.includes(i));state.held=held;
   if(!presses.length)continue;
   if(presses.length!==1){state.steps=[];continue;}
   state.steps.push(presses[0]);
   while(!state.steps.every((button,i)=>button===CODE[i]))state.steps.shift();
   if(state.steps.length===CODE.length){this.controllers.clear();return 'open';}
   consumed||=state.steps.length>0;
  }
  return consumed?'consume':null;
 }
 open(word){
  this.prev=word;
  this.skipped=false;
  this.baseMenu=this.owner.menu?.el;
  if(this.baseMenu)this.baseMenu.inert=true;
  const overlay=this.overlay=document.createElement('div');
  overlay.className='developer-rant';
  overlay.setAttribute('role','dialog');
  overlay.setAttribute('aria-modal','true');
  overlay.setAttribute('aria-label','Developer rant');
  overlay.innerHTML='<div class="developer-rant-page"><p class="developer-rant-text" aria-live="polite"></p><p class="developer-rant-warning" role="status" hidden></p><button type="button" hidden>(Press A)</button></div>';
  this.owner.root.append(overlay);
  this.text=overlay.querySelector('.developer-rant-text');
  this.warning=overlay.querySelector('.developer-rant-warning');
  this.prompt=overlay.querySelector('button');
  this.prompt.onclick=()=>this.advance(performance.now());
  this.show(0,performance.now());
 }
 show(page,now){
  this.page=page;
  this.early=0;
  this.warningUntil=0;
  this.readyAt=now+2500;
  this.text.textContent=PAGES[page];
  this.warning.hidden=this.prompt.hidden=true;
 }
 advance(now){
  if(this.rewarding||this.jokeUnlocked||now<this.warningUntil)return;
  if(now<this.readyAt){
   if(++this.early===3){
    this.skipped=true;
    this.warningUntil=now+3000;
    this.readyAt=this.warningUntil+2500;
    this.early=0;
    this.warning.textContent="You're doing it right now.";
    this.warning.hidden=false;
   }
   return;
  }
  if(this.page<PAGES.length-1){this.show(this.page+1,now);return;}
  if(this.skipped){this.close();return;}
  this.reward();
 }
 async reward(){
  this.rewarding=true;
  this.prompt.hidden=true;
  const overlay=this.overlay,app=this.owner.app;
  globalThis.KIUltimateLadderUI?.confetti(overlay,[0,350,750]);
  try{await app.playEffect?.('Unlock');}catch{}
  if(this.overlay!==overlay)return;
  try{
   const player=await app.sfxReady?.(1);
   const sample=await player?.load('1558');
   if(this.overlay!==overlay)return;
   if(sample)await player.command(0x1558,'sfx',false,sample);
  }catch{}
  if(this.overlay!==overlay)return;
  this.jokeUnlocked=true;
  overlay.querySelector('.developer-rant-page').remove();
  const labels=this.owner.constructor.DEV_GROUPS.map(([,label])=>label).concat('Dad Fighter Demo');
  this.joke=new KIMenu(overlay,'Developer Menu Unlocked',[
   ...labels.map(label=>({label,disabled:true})),
   {label:'Hide dev menu',act:()=>this.close()},
   {label:'Back',disabled:true}
  ]);
  this.joke.i=labels.length;
  this.joke.paint();
 }
 step(word){
  const B=KIInput.BTN,fresh=word&~this.prev;this.prev=word;
  if(this.joke){this.joke.step([word,0]);return;}
  if(fresh&B.A){this.close();return;}
  if(this.rewarding)return;
  const now=performance.now();
  this.warning.hidden=now>=this.warningUntil;
  this.prompt.hidden=now<this.readyAt;
  if(fresh&B.B)this.advance(now);
 }
 close(){
  this.joke?.close();
  this.joke=null;
  this.jokeUnlocked=false;
  this.rewarding=false;
  this.overlay?.remove();
  this.overlay=null;
  if(this.baseMenu)this.baseMenu.inert=false;
  this.baseMenu=null;
  this.controllers.clear();
 }
}
globalThis.KIDeveloperRant=DeveloperRant;
})();
