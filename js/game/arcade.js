// Original arcade shell, selection, ladder, HUD, rendering and rules. No transplant.
(function(){
'use strict';
const B=KIInput.BTN,MAP=[['R',1],['Y',2],['X',4],['L',8],['B',16],['A',32],['Up',64],['Down',128],['Left',256],['Right',512],['Select',1024]];
class Arcade {
 constructor(app,game,options={}){
  this.settings=app.arcadeProfile.game(game);this.freeplay=!!(options.freeplay??this.settings.freeplayEnabled)&&this.settings.earned;this.cash=app.arcadeProfile.cashFor(!!app.metaProfile?.has('startingCash'));this.balance=KIArcadeProfile.credits(this.cash);this.unlocked=false;this.run=new KIArcadeProfile.Run();
  this.app=app;this.game=game;this.prev=0xFFFF;this.t=0;this.fb=new Uint8ClampedArray(320*240*4);this.serial=0;app.ui.innerHTML='';app.sfxStop();app.menuMusic=0;app.perf.el.hidden=true;
  this.loading=document.createElement('div');this.loading.className='arcade-loading';this.loading.textContent='Loading KI'+game+' Arcade…';app.ui.appendChild(this.loading);this.ready=this.load(true);
  this.notice=document.createElement('div');this.notice.className='arcade-notice';this.notice.hidden=true;app.ui.appendChild(this.notice);
  this.pauseFoot=KIMenu.footer(app.ui,[{key:'start',label:'Pause',act:()=>this.pause()}],'fight-foot');   // mouse players' Start
 }
 async load(start,{newRun=false}={}){
  if(this.loaded&&this.records)this.records.capture(this.board,this.game);
  if(newRun){this.settings=this.app.arcadeProfile.game(this.game);this.cash=this.app.arcadeProfile.cashFor(!!this.app.metaProfile?.has('startingCash'));this.balance=KIArcadeProfile.credits(this.cash);this.unlocked=false;this.run=new KIArcadeProfile.Run();}
  else if(this.loaded&&this.board)this.balance=this.board.m.rd32(this.g.credits);
  this.run.streak=0;this.run.resultActive=false;this.poweredDown=false;
  const serial=++this.serial;this.loaded=false;this.waitDisk=false;this.failed=null;this.menu?.close();this.menu=null;
  try{const result=await KIBoot.openArcade(this.game);if(this.disposed||serial!==this.serial)return;Object.assign(this,result);this.dcs=await this.app.sfxReady(this.game);if(this.disposed||serial!==this.serial)return;this.placeSounds();
   KIArcadeProfile.configure(this.board.m,this.game,{...this.settings,credits:this.freeplay?0:this.balance,freeplay:this.freeplay});   // Freeplay ignores your cash
   KIArcadeProfile.seed(this.board.m,this.game);
   if(this.game===1)KIEyedolFinishers.install(this.board.m,KIEyedolFinishers.build((await KIBoot.prepare(1)).image));
   this.vsInputs=this.game===1?new KIArcadeVSInputs(this.board):null;
   this.shapes?.dispose();this.shapes=globalThis.KIClassicShapes?new KIClassicShapes(this):null;   // Fighter Shapes / Plain Stage (classic-shapes.js)
   // Unlock only when the original program actually enters its ending, not
   // merely on a synthetic boss KO or an attract-mode winner pose.
   {const m=this.board.m,pc=this.game===1?0x8802BC50:0x880294B8,index=(pc-m.base)>>>2,original=m.T[index];m.T[index]=()=>{
    const side=this.game===1?(m.rd16(0x8808F326)===1?0:1):(m.rd32(0x887F56C4)===1?0:1),active=this.game===1?[0x8808F326,0x8808F38E]:[0x887FF148,0x887FF278],selected=this.game===1?[0x8808F314,0x8808F37C]:[0x887FF15B,0x887FF28B];
    if(m.rd8(active[side])===1){const type=m.rd8(selected[side])+1;if(type>=1&&type<=11){const key=this.game===1?'red':'black',had=this.app.metaProfile?.labKey(key);this.app.metaProfile?.completeLadder(this.game,{difficulty:this.settings.difficulty,freeplay:this.freeplay,continues:this.run.continues,slot:type});if(this.game===2){const p=m.rl[4]>>>0;this.app.metaProfile?.rememberEnding(2,type,m.ram2.slice(p-0x88000000,p-0x88000000+0x130),m.ram2.slice(0x7F5700,0x7F5900));}else this.app.metaProfile?.unlock('ending:'+this.game+':'+type);
     // Ultratech Labs keycard newly earned (Fulgore clear): congratulations panel + sound over the ending (keycard-award.js)
     if(had===false&&this.app.metaProfile.labKey(key))globalThis.KIKeycardAward?.float(this.app,key);}}
    return original();};}
   // KI1 victory FMV (88027AF0): shown only when 88086230 is nonzero, for the active human winner (88086204 = 1 / 2,
   // active 8808F326 / 8808F38E, select slot 8808F314 / 8808F37C); level min(88086230, 2): 2 Supreme, 1 Awesome.
   if(this.game===1){const m=this.board.m,index=(0x88027AF0-m.base)>>>2,original=m.T[index];if(typeof original==='function')m.T[index]=()=>{
    const level=m.rd8(0x88086230),side=m.rd32(0x88086204);
    if(level&&(side===1||side===2)&&m.rd16(side===1?0x8808F326:0x8808F38E)===1){const slot=m.rd16(side===1?0x8808F314:0x8808F37C)+1;if(slot>=1&&slot<=11)this.app.metaProfile?.recordVictory(1,KIMetaProfile.SLOT_TYPES[1][slot-1],Math.min(level,2));}
    return original();};}
   globalThis.KIArcadeHints?.install(this);   // KI1: the cut lose-screen hints, restored (js/ui/arcade-hints.js)
   this.dcs?.stopAll();this.t=0;this.prev=0xFFFF;this.autoStart=!!start&&(this.freeplay||this.balance>0);this.startCredits=this.balance;this.paused=false;this.loaded=true;this.loading.hidden=true;
  }catch(error){if(this.disposed||serial!==this.serial)return;this.failed=String(error.message||error);this.loading.hidden=false;this.loading.textContent=this.failed;}
 }
 pause(){if(!this.loaded||this.poweredDown)return;if(this.menu){this.resume();return;}this.paused=true;this.menu=new KIMenu(this.app.ui,'Paused',[
  {label:'Resume',act:()=>this.resume()},
  {label:'Command List',act:()=>this.commands()},
  {label:'CPU Difficulty · '+KIArcadeProfile.LEVELS[this.settings.difficulty],act:()=>this.difficultyMenu()},
  {label:'Arcade Title Screen / Attract',act:()=>{this.ready=this.load(false);}},
  {label:'Exit To Main Menu',act:()=>this.app.toMainMenu()}
 ],{onCancel:()=>this.resume(),subtitle:(this.unlocked?this.unlockMessage:this.freeplay?'Freeplay · KI'+this.game+' cleared':KIArcadeProfile.money(this.board.m.rd32(this.g.credits))+' left · '+this.board.m.rd32(this.g.credits)+' credits · 50¢ per start / continue')+' · To “Press Start” on the arcade machine, press Select / View.'});}
 difficultyMenu(){this.menu.close();this.menu=new KIMenu(this.app.ui,'CPU Difficulty · Restart Ladder',KIArcadeProfile.LEVELS.map((label,level)=>({label:label+(level===this.settings.difficulty?' · Current':''),disabled:!KIArcadeProfile.unlocked(this.game,this.app.arcadeProfile.game(this.game),level),act:()=>{
  if(level===this.settings.difficulty){this.menu.close();this.menu=null;this.pause();return;}
  this.app.arcadeProfile.set(this.game,{difficulty:level});this.ready=this.load(true,{newRun:true});
 }})).concat({label:'Back',act:()=>{this.menu.close();this.menu=null;this.pause();}}),{onCancel:()=>{this.menu.close();this.menu=null;this.pause();},subtitle:'Uses the original arcade difficulty setting. CPU strength still rises as you advance. Changing difficulty restarts the entire ladder from character select with your cash back. Your current ladder progress is lost.'});}
 commands(){this.menu.close();const chars=this.g.P.map(p=>KIRoster.cast.find(c=>c.game===this.game&&c.type===this.board.m.rd8(p))||KIRoster.cast.find(c=>c.game===this.game&&c.type===1));this.menu=new KICmdList(this.app.ui,chars,{onCancel:()=>{this.menu.close();this.menu=null;this.pause();}});}
 resume(){if(this.poweredDown)return;this.menu?.close();this.menu=null;this.paused=false;this.prev=0xFFFF;}
 message(text){this.notice.textContent=text;this.notice.hidden=false;this.noticeUntil=this.t+240;}
 award(credits){const m=this.board.m;m.wr32(this.g.credits,Math.min(99,m.rd32(this.g.credits)+credits));this.balance=m.rd32(this.g.credits);}
 // Game over (story frame): losing a match with no credits left ends the run. The cabinet
 // whirs, spits your bill back out and powers down (screen goes dark), so there is no continue countdown to buy into.
 // Start Over reboots the cabinet for a fresh run from the beginning with the same cash; progress is lost.
 // The power-down scene (js/ui/power-down.js) plays first: the picture shuts off like a CRT, the view pulls back to the cabinet
 // and the coin return spits the cash out as bills; the menu then opens over that scene. The last picture stays drawn until
 // the scene is ready (poweredDown already blocks the pause menu).
 gameOver(){this.paused=true;this.poweredDown=true;this.dcs?.stopAll();this.menu?.close();const cash=this.cash;
  this.powerDown?.close();const picture=this.fb?new Uint8Array(this.fb):null;
  const menu=()=>{if(!this.poweredDown||this.menu)return;
  this.menu=new KIMenu(this.app.ui,'GAME OVER',[
   {label:'Start Over · $'+cash,act:()=>{this.menu?.close();this.menu=null;this.powerDown?.close();this.powerDown=null;this.poweredDown=false;this.ready=this.load(true,{newRun:true});}},
   {label:'Exit To Main Menu',act:()=>{this.powerDown?.close();this.powerDown=null;this.app.toMainMenu();}}
  ],{subtitle:'Out of credits. The machine whirs at random, spits your $'+cash+' bill back out, and powers down. This run is lost. Start over from the beginning with the same $'+cash+'.'});};
  this.powerDown=globalThis.KIPowerDown?.play({app:this.app,game:this.game,cash,picture,onDone:menu})||null;if(!this.powerDown)menu();}
 observeResult(){const result=KIArcadeProfile.result(this.board.m,this.game),reward=this.run.observe(result);if(!reward)return;
  // per-fighter wins / streaks for the workbook video unlocks (VS poses, bios): the human's fighter type at P +0
  if(result&&(result.win||result.loss)&&result.human!==undefined)this.app.metaProfile?.recordMatch(this.game,this.board.m.rd8(this.g.P[result.human]),{win:result.win,loss:result.loss});if(reward.completed&&this.app.arcadeProfile.earn(this.game,this.settings.difficulty)){this.unlocked=true;this.unlockMessage=this.settings.difficulty>=3?'Freeplay and Extra Hard unlocked!':this.settings.difficulty===2?'Hard difficulty unlocked!':'Arcade clear recorded.';this.message(this.unlockMessage);}if(reward.loss&&!this.freeplay&&!this.board.m.rd32(this.g.credits))this.gameOver();}
 step(pads){
  if(!this.loaded||this.disposed||this.failed)return;const w=pads[0]|pads[1],pressed=w&~this.prev;this.prev=w;
  if(this.menu){this.menu.step(pads);return;}if(pressed&B.Start){this.pause();return;}if(this.paused)return;
  const physical=pads.map(word=>MAP.reduce((input,[key,bit])=>input|((word&B[key])?bit:0),0));this.vsInputs?.sample(physical);if(this.waitDisk)return;
  const m=this.board.m,p=this.g.P[0];if(this.autoStart&&(m.rd32(this.g.credits)<this.startCredits||(this.freeplay&&m.rd8(p)>=1&&m.rd8(p)<=11&&m.rd8(p+3)===0&&m.rd16(p+0x54)>0)))this.autoStart=false;
  this.t++;for(let i=0;i<2;i++){let input=0;for(const [key,bit]of MAP)if(pads[i]&B[key])input|=bit;if(this.autoStart&&i===0&&this.t%90>=10&&this.t%90<16)input|=1024;this.board.m.in[i]=0xFFFF&~this.easyInput(i,input);}
  const start=performance.now();let result;try{if(this.game===1)KIEyedolFinishers.classicTick(this.board,this.g);else KIBoot.shrineTick(this.board.m);result=this.board.runFrame();}catch(error){this.failed=String(error.message||error);this.loading.hidden=false;this.loading.textContent=this.failed;return;}
  this.app.perf.board=(this.app.perf.board||0)+performance.now()-start;this.shapes?.step(physical);this.dcs?.bytes(this.board.sound);this.dcs?.updatePan?.();this.narrateSelect();
  this.balance=this.board.m.rd32(this.g.credits);if(this.t%120===0)this.records?.capture(this.board,this.game);this.observeResult();if(this.noticeUntil&&this.t>this.noticeUntil)this.notice.hidden=true;
  if(result==='disk'){this.waitDisk=true;const serial=this.serial;this.disk.load(this.board.waiting).then(()=>{if(!this.disposed&&serial===this.serial){this.board.resume();this.waitDisk=false;}}).catch(error=>{if(this.disposed||serial!==this.serial)return;this.failed=String(error.message||error);this.loading.hidden=false;this.loading.textContent=this.failed;});}
 }
 // Developer option: SNES-port finisher shortcuts for a human fighter in a live fight (KI1 reads the Eyedol extension)
 easyInput(i,input){
  if(!this.app.easyFinishers()){this.easy=null;return input;}this.easy||=new KIEasyFinishers();
  const m=this.board.m,p=this.g.P[i],type=m.rd8(p),live=type>=1&&type<=11&&!m.rd8(this.g.cpu[i])&&m.rd16(p+0x54)>0;
  const word=this.easy.frame(i,this.app.input.players()[i],live?KIEasyFinishers.definition(this.game,type,this.game===1):null,(m.rd8(p+0x24)<<24)>>24,live);
  return word<0?input:word|(input&1024);
 }
 draw(){
  const gl=this.app.gl;gl.begin([1920,1080]);if(this.loaded&&(!this.poweredDown||(this.powerDown&&!this.powerDown.ready))){
   // convert and upload the arcade picture once per game frame (board.frame); extra display frames redraw the texture
   if(!this.texture||this.pictureFrame!==this.board.frame){const m=this.board.m,flag=m.rd8(this.game===1?0x88086200:0x887F56C0),base=(0x30000+(flag&1)*0x28000)>>1,src=m.r_16;
    for(let i=0;i<76800;i++){const v=src[base+i],p=i*4;this.fb[p]=(v&31)*255/31;this.fb[p+1]=((v>>>5)&31)*255/31;this.fb[p+2]=((v>>>10)&31)*255/31;this.fb[p+3]=255;}
    // KI1 VS pose clips fill only the P1 (left) half; mirror it onto the right as a mirror match's VS screen would
    if(this.type?.mirror)for(let y=0;y<240;y++)for(let x=0;x<160;x++){const a=(y*320+x)*4,b=(y*320+319-x)*4;for(let c=0;c<4;c++)this.fb[b+c]=this.fb[a+c];}
    const image=this.image||=new ImageData(this.fb,320,240);if(!this.texture)this.texture=gl.texture(image);else gl.updateTexture(this.texture,image);this.pictureFrame=this.board.frame;}
   gl.draw(this.texture,240,0,1440,1080,{filter:false});
   if(!this.poweredDown&&!this.menu)this.shapes?.draw(gl);else this.shapes?.hud(false);
  }gl.end();
  paintArcadeCaption(this);
  if(this.hint)KIArcadeHints.update(this);
 }
 // Screen reader, in the retro arcade: the fighter under each player's cursor on the select screen. Each player's record
 // holds the slot its cursor is on (KI1 8808F314 / 8808F37C, KI2 887FF15B / 887FF28B; meta-profile SLOT_TYPES gives the
 // fighter), live as the cursor moves; only players who have joined (8808F326 / 8808F38E, 887FF148 / 887FF278 = 1).
 narrateSelect(){const N=globalThis.KINarrator,b=this.board;if(!N||!b)return;const m=b.m,k1=this.game===1;
  const active=k1?[0x8808F326,0x8808F38E]:[0x887FF148,0x887FF278],slot=k1?[0x8808F314,0x8808F37C]:[0x887FF15B,0x887FF28B];
  const seen=this.selectSeen||(this.selectSeen=[null,null]);
  for(let i=0;i<2;i++){const on=(k1?m.rd16(active[i]):m.rd8(active[i]))===1,v=on?(k1?m.rd16(slot[i]):m.rd8(slot[i])):null;
   if(v===seen[i])continue;const was=seen[i];seen[i]=v;if(v===null||v>10)continue;
   const type=KIMetaProfile.SLOT_TYPES[this.game][v],name=globalThis.KIRoster?.cast?.find(c=>c.game===this.game&&c.type===type)?.name;if(!name)continue;
   const both=seen[0]!==null&&seen[1]!==null,who=both?'Player '+(i+1)+', ':'';
   N.say(was===null?[who+'Choose your fighter',name]:who+name);}}
 // Settings > Accessibility > Fighter Panning, in the retro arcade: each fighter's own voice and sound effects (the
 // sound list's fighter banks: P1's clips, and P2's copies the board plays for the second player) are panned to where
 // that fighter stands on the 320-wide screen (fighter object +68, 16.16). Shared sounds, the announcer and music stay centred.
 placeSounds(){const dcs=this.dcs,banks=globalThis.KISoundBanks?.[this.game],P=this.game===1?[0x8808BC00,0x8808BD00]:[0x887FC0B0,0x887FC1B0];if(!dcs||!banks)return;
  dcs.placeFor=n=>{const mode=globalThis.KIAccess?.panning;if(!this.board||mode==='off')return null;const e=banks[n.toString(16).padStart(4,'0')];if(!e||(e[0]!=='v'&&e[0]!=='x'))return null;
   const side=e[3]?1:0,m=this.board.m,wide=mode==='wide'?2.5:1.5;
   return {pan:()=>{if(!m.rd8(P[side]))return 0;const x=(m.rd32(P[side]+0x68)|0)/65536;return Math.max(-1,Math.min(1,(x-160)/160*wide));}};};
  this.unplace=()=>{if(dcs.placeFor)dcs.placeFor=null;};}
 releaseTextures(){this.unplace?.();this.shapes?.dispose();this.captionEl?.remove();this.pauseFoot?.remove();this.pauseFoot=null;if(this.loaded)this.records?.capture(this.board,this.game);this.disposed=true;this.serial++;this.menu?.close();this.dcs?.stopAll();this.app.gl.free(this.texture);}
}
function paintArcadeCaption(view){
 const cue=view.loaded&&!view.disposed&&!view.menu&&!view.poweredDown?view.board.m.arcadeCaption:null;
 if(!cue){if(view.captionEl)view.captionEl.hidden=true;return;}
 const el=view.captionEl||=document.createElement('aside');
 if(!el.isConnected){el.className='arcade-caption';el.setAttribute('data-no-i18n','');view.app.ui.append(el);}
 if(view.captionCue!==cue){
  view.captionCue=cue;
  const text=document.createElement('p');
  text.textContent=cue.text;
  el.replaceChildren(text);
  if(cue.profile){
   const profile=document.createElement('dl');
   cue.profile.forEach((value,i)=>{
    const label=document.createElement('dt'),item=document.createElement('dd');
    label.textContent=cue.labels[i];
    item.textContent=value==='UNKNOWN'?cue.labels[4]:value.replaceAll("'",'′').replaceAll('#','″').replaceAll('[',' lb');
    profile.append(label,item);
   });
   el.prepend(profile);
  }
 }
 el.hidden=false;
}
globalThis.KIArcade=Arcade;
class Ending {
 constructor(app,game,type,onDone,kind='ending'){this.app=app;this.game=game;this.type=type;this.kind=kind;this.onDone=onDone;this.fb=new Uint8ClampedArray(320*240*4);this.prev=this.held=0xFFFF;app.ui.innerHTML='';app.sfxStop();this.loading=document.createElement('div');this.loading.className='arcade-loading';this.loading.textContent=kind==='records'?'Loading cabinet records…':'Loading ending…';app.ui.append(this.loading);this.ready=this.load();}
 async load(){try{const result=await(this.kind==='records'?KIBoot.openRecords(this.game):KIBoot.openEnding(this.game,this.type));if(this.disposed)return;Object.assign(this,result);this.dcs=await this.app.sfxReady(this.game);if(this.disposed)return;this.loaded=true;this.loading.hidden=true;if(this.kind!=='records')globalThis.KINarrator?.stop?.();/* the video starts: it overrides the menu's narration */}catch(e){if(!this.disposed){this.failed=String(e.message||e);this.loading.textContent=this.failed+' · Start to return';}}}
 // Buttons already down when the view opens (the menu's confirm press, a Start still held from the previous view) reach
 // the board only once released: KI2's record pages treat any button as "skip" and end the presentation before
 // drawing a page, which showed as a black screen and an instant return.
 // KI1's records program ignores buttons for its first ~62 frames (measured: a press at frame 60 is ignored,
 // 65 is taken); KI2's takes one at once, so a mashed confirm skipped straight out. KI2 gets the same guard: buttons are
 // ignored for RECORDS_GUARD frames, and one still down when it ends counts only after release (held mask).
 step(pads){const pad=pads[0]|pads[1],pressed=pad&~this.prev;this.prev=pad;this.held&=pad;if(pressed&KIInput.BTN.Start){this.finish();return;}if(!this.loaded||this.disposed||this.failed||this.waitDisk)return;
  if(this.kind==='records'&&this.game===2&&(this.guard=(this.guard||0)+1)<=Ending.RECORDS_GUARD)this.held|=pad;
  for(let i=0;i<2;i++)this.board.m.in[i]=this.kind==='records'?0xFFFF&~MAP.slice(0,10).reduce((n,[key,bit])=>n|(pads[i]&~this.held&B[key]?bit:0),0):0xFFFF;try{const r=this.board.runFrame();const gate=this.game===2&&this.kind!=='records'&&(this.type?.part==='movie'||this.type?.part==='ending'||typeof this.type==='number');   // KI2 endings / Video Test start in the Gargos-death scene
  // started: the Video Test's own movie (hook), or the ending's movie byte 887FF49A has left Gargos's 1B
  const started=this.board.movieStarted||(this.type?.part!=='movie'&&this.board.m.rd8(0x887FF49A)!==0x1B);
  if(gate&&!started)this.board.sound.length=0;else if(gate&&!this.movieSilenced){this.movieSilenced=true;this.dcs?.stopAll();}this.dcs?.bytes(this.board.sound);if(this.board.presentationDone){this.finish();return;}if(r==='disk'){this.waitDisk=true;this.disk.load(this.board.waiting).then(()=>{if(!this.disposed){this.board.resume();this.waitDisk=false;}}).catch(e=>{this.failed=String(e.message||e);this.loading.hidden=false;this.loading.textContent=this.failed;});}}catch(e){this.failed=String(e.message||e);this.loading.hidden=false;this.loading.textContent=this.failed;}}
 // The board starts from a snapshot whose framebuffer still holds an attract frame (Midway logo / Fulgore VS): show
 // black until the presentation has drawn something of its own (the displayed buffer differs from the snapshot's).
 draw(){
  if(!this.presenting&&this.loaded){const m=this.board.m,flag=m.rd8(this.game===1?0x88086200:0x887F56C0),base=(0x30000+(flag&1)*0x28000)>>1,src=m.r_16;let sig=0;for(let i=0;i<76800;i+=61)sig=(sig*31+src[base+i])|0;
   if(this.snapSig===undefined)this.snapSig=sig;else if(sig!==this.snapSig)this.presenting=true;
   if(!this.presenting){const gl=this.app.gl;gl.begin([1920,1080]);gl.end();return;}}
  Arcade.prototype.draw.call(this);}
 finish(){if(this.disposed)return;this.releaseTextures();this.onDone();}
 releaseTextures(){this.disposed=true;this.captionEl?.remove();this.dcs?.stopAll();if(this.texture)this.app.gl.free(this.texture);}
}
Ending.RECORDS_GUARD=64;   // frames, matching KI1 (see Ending.step)
globalThis.KIEnding=Ending;
})();
