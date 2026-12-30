(function(){
'use strict';
const MONITOR_CLOSEUP='var(--monitor-closeup)';
class MainMenu {
 constructor(app,{preserveMusic=false}={}){
  // the lab door's sound file (lab-door.js) loads in the background, ready for the first door
  globalThis.KILabDoor?.preload(app);
  // title music: the user's audio/MX_Menu.ogg by default; Xbox Y (pad bit X) cycles MX_Menu.ogg / KI1 theme / KI2 theme
  this.app=app;this.game=Math.random()<.5?1:2;this.t=0;this.musicStarted=preserveMusic;this.prevPad=0xFFFF;app.ui.innerHTML='';
  if(!preserveMusic){app.sfxStop();app.menuMusic=0;}
  app.perf.el.hidden=true;
  this.root=document.createElement('div');this.root.className='main-menu';app.ui.appendChild(this.root);const logo=document.createElement('img');logo.className='main-menu-logo';logo.src='img/ultimate.png';logo.alt='Killer Instinct Ultimate';this.root.appendChild(logo);
  const computer=document.createElement('div');computer.className='main-computer';computer.setAttribute('aria-hidden','true');
  computer.innerHTML='<div class="main-computer-lights"><i></i><i></i><i></i></div>';
  this.root.prepend(computer);
  const community=KICommunity.link('Join The Community');
  community.classList.add('menu-community');community.hidden=true;this.root.append(community);
  const cheatBlaster=KICommunity.link('CheatBlaster.com');
  cheatBlaster.href='https://kiultimate.com/ki-ultimate/cheatblaster';
  cheatBlaster.classList.add('menu-cheatblaster');cheatBlaster.hidden=true;
  const blasty=document.createElement('img');blasty.src='img/ui/blasty-sticker.webp';blasty.alt='';
  cheatBlaster.prepend(blasty);this.root.append(cheatBlaster);
  const floppy=document.createElement('button');floppy.type='button';floppy.className='main-floppy';
  floppy.innerHTML='<span>BACKSTORY</span>';floppy.title='Backstory';floppy.hidden=!!globalThis.KIClassicSetup;
  const diskStack=document.createElement('div');diskStack.className='main-floppy-stack';diskStack.setAttribute('aria-hidden','true');
  diskStack.innerHTML='<i></i><i></i><i></i><i></i><i></i><i></i>';
  this.root.append(diskStack);
  floppy.onclick=()=>this.selectBackstory();this.root.append(floppy);
  // the tower's power button (the larger black one in the artwork), and the dark glass while the computer is off
  const power=document.createElement('button');power.type='button';power.className='main-power';power.tabIndex=-1;power.setAttribute('aria-label','Power');
  power.onclick=()=>{power.blur();this.setComputerPower(!!this.computerOff&&!this.bootTimer);};
  const glass=document.createElement('div');glass.className='main-glass';glass.setAttribute('aria-hidden','true');glass.innerHTML='<i></i><div class="main-os" data-no-i18n><img src="img/ui/ultratech.png" alt=""><b>ULTRA-OS</b><span><u></u><u></u><u></u></span></div>';
  this.root.append(glass,power);app.preloadCustom?.('Power Off');
  // Developer: RESTRICTED AREA tape across the logo (css: shown while a .sec-dev menu is up)
  const tape=document.createElement('div');tape.className='dev-tape';tape.setAttribute('aria-hidden','true');for(const k of ['a','b'])tape.insertAdjacentHTML('beforeend','<div class="dt dt-'+k+'">'+'RESTRICTED AREA · DO NOT ENTER · '.repeat(6)+'</div>');this.root.appendChild(tape);
  // video menus: a "Press X for more info" pill (pad X / Y role); the menu theme lives in Options > Sound
  this.infoHint=document.createElement('button');this.infoHint.type='button';this.infoHint.className='main-menu-music';this.infoHint.hidden=true;this.infoHint.innerHTML='<span>Press '+KIInput.prompt('x')+' <span class="ih-label">to hide info</span></span>';this.infoHint.onclick=()=>this.toggleInfo();this.root.appendChild(this.infoHint);
  this.infoBox=document.createElement('div');this.infoBox.className='video-info';this.infoBox.hidden=true;this.infoBox.addEventListener('scroll',()=>this.markInfo());this.root.appendChild(this.infoBox);
  // Submenus (every KIMenu here except the top level / PLAY): the KI2 select portrait of a random fighter on the left, the
  // menu as a slanted panel on the right with that fighter's eyes in the title bar. All interactive menus get button hints.
  new MutationObserver(list=>{
   for(const r of list)for(const el of r.addedNodes)if(el.classList?.contains('menu')){
    if(!el.classList.contains('easy-reach-stage-menu'))MainMenu.decorate(el,this);
    if(this.labKeysEl)this.labKeysEl.hidden=!el.classList.contains('main-top');
   }
   community.hidden=cheatBlaster.hidden=!this.root.querySelector(':scope > .main-top');
  }).observe(this.root,{childList:true});
  this.open();
  // the cabinet scenes (Arcade Ladders, Records) download in the background so they open quickly
  setTimeout(()=>globalThis.KICabinetScene?.preload(),1200);
 }
 open(selection=0){this.section=null;this.cheatListener=null;this.cheatWindow?.remove();this.cheatWindow=null;this.app.metaProfile||=new KIMetaProfile.Profile(globalThis.localStorage);this.optionsUI=null;this.menu?.close();if(globalThis.KIClassicSetup){this.classicSetupMenu();return;}this.menu=new KIMenu(this.root,'',[
  // Without the arcade data (MainMenu.noData, from KIDadFighter.dataMissing) PLAY, THE VAULT and ULTRATECH LABS are
  // greyed out and DAD FIGHTER DEMO is added last (the rows above keep their places) and selected
  {label:'PLAY',disabled:MainMenu.noData===true,act:()=>this.play()},
  {label:'OPTIONS',act:()=>{this.section='options';this.optionsUI=new KIOptions(this);}},
  {label:'THE VAULT',vaultNew:()=>this.vaultContentNew()||this.app.metaProfile.vaultNew('cheat:'),disabled:MainMenu.noData===true,act:()=>this.bonus()},
  // Create: music themes and the editors. Locked until the three Ultratech keycards are found (labKeys below).
  {label:'ULTRATECH LABS',disabled:MainMenu.noData===true,act:()=>this.labDoor()},
  // Developer is for development builds only (hidden for public release); cheats live under The Vault.
  ...(this.app.metaProfile.state.hideDev?[]:[{label:'DEVELOPER',act:()=>this.developerOptions()}]),
  ...(MainMenu.noData===true?[{label:'DAD FIGHTER DEMO',act:()=>this.dadFighter()}]:[])
 ].map(item=>({...item,act:()=>{if(item.label==='ULTRATECH LABS'&&!this.app.metaProfile.labOpen())item.act();else this.zoomMonitor(item.act,['PLAY','OPTIONS','THE VAULT','DEVELOPER'].includes(item.label));}})),{cls:'main-options main-top'});this.menu.rows[3]?.classList.toggle('locked',!this.app.metaProfile.labOpen());
  // DEVELOPER looks forbidden: red glitched-warning text (css .forbidden); Reduce Flashing keeps it still
  const dev=this.menu.rows[this.menu.items.findIndex(it=>it.label==='DEVELOPER')];if(dev){dev.classList.add('forbidden');dev.classList.toggle('steady',!!this.app.reduceFlashing);}this.menu.i=MainMenu.noData===true&&selection===0?this.menu.items.length-1:selection;this.menu.paint();this.labKeys();
  if(MainMenu.noData===undefined&&globalThis.KIDadFighter){MainMenu.noData=null;const m=this.menu;KIDadFighter.dataMissing().then(missing=>{MainMenu.noData=missing;if(missing&&this.menu===m&&!this.app.screen?.released&&this.app.screen===this)this.open(0);});}}
 classicSetupMenu(){
  this.menu=new KIMenu(this.root,'CLASSIC ARCADE',[
   {label:'KI1 ARCADE',act:()=>this.app.toArcade(1)},
   {label:'KI2 ARCADE',act:()=>this.app.toArcade(2)},
   {label:'OPTIONS',act:()=>{this.section='options';this.optionsUI=new KIOptions(this);}}
  ],{cls:'main-options main-top'});
  this.setupNotice?.remove();
  const notice=this.setupNotice=document.createElement('p');
  notice.className='menu-subtitle';
  notice.style.cssText='position:absolute;bottom:5%;left:10%;width:80%;text-align:center;pointer-events:none';
  notice.setAttribute('role','status');
  notice.textContent='You can play KI1 and KI2 Arcade while setup builds Ultimate.';
  this.root.append(notice);
  const check=async()=>{
   if(!notice.isConnected)return;
   try{
    const r=await fetch('api/setup/status',{cache:'no-store'});
    const status=r.ok&&await r.json();
    if(status?.state==='complete'){
     notice.textContent='Setup complete. Close and relaunch KI Ultimate to apply. Your progress is saved.';
     return;
    }
   }catch{}
   if(notice.isConnected)setTimeout(check,3000);
  };
  check();
 }
 // Dad Fighter Demo (js/game/dad-fighter.js): the author's own Dad Fighter, versus the CPU; needs no arcade data
 dadFighter(){this.releaseTextures();this.app.mode='demo';this.app.screen=new KIDadFighter(this.app);}
 // The three Ultratech Labs keycards along the bottom of the top-level menu: lit when found (Red = KI1, Black = KI2,
 // White = Ultimate Ladder, each cleared with Fulgore), dark slots otherwise. A card found since the last visit swipes in.
 labKeys(){const p=this.app.metaProfile;let el=this.labKeysEl;
  if(!el){el=this.labKeysEl=document.createElement('div');el.className='lab-keys';el.setAttribute('aria-label','Ultratech Labs keycards');this.root.appendChild(el);}
  let seen=[];try{seen=JSON.parse(localStorage.getItem('kiu.labKeysSeen')||'[]');}catch{}
  const names={red:'Red keycard · Killer Instinct',black:'Black keycard · Killer Instinct 2',white:'White keycard · Ultimate'};
  el.replaceChildren(...KIMetaProfile.LAB_KEYS.map(k=>{const owned=p.labKey(k),card=document.createElement('div');card.className='lab-key '+k+(owned?' owned':'')+(owned&&!seen.includes(k)?' fresh':'');
   card.title=(owned?'':'Missing: ')+names[k];card.innerHTML='<img src="img/ui/labkey-'+k+'.png" alt="">';return card;}));
  // while locked, a caption under the cards says what they open and how to find them
  if(!p.labOpen()){const cap=document.createElement('p');cap.className='lab-keys-caption';cap.textContent='ULTRATECH LABS · 3 KEYCARDS REQUIRED · Clear the KI, KI2 and Ultimate Arcade Ladders as Fulgore';el.appendChild(cap);}
  el.classList.toggle('open',p.labOpen());el.hidden=false;
  try{localStorage.setItem('kiu.labKeysSeen',JSON.stringify(KIMetaProfile.LAB_KEYS.filter(k=>p.labKey(k))));}catch{}}
 // Ultratech Labs picked while locked: the missing cards flash red and the access-denied buzz plays
 labDenied(){const el=this.labKeysEl;if(!el)return;el.classList.remove('denied');void el.offsetWidth;el.classList.add('denied');}
 // PLAY: the match modes (same headerless, boxless look as the top level)
 selectBackstory(){
  if(this.computerOff||!this.menu?.el.classList.contains('main-top')||globalThis.KIClassicSetup)return;
  KIMenu.onPick?.();this.zoomMonitor(()=>this.backstory(),true);
 }
 // The title computer's power button: the picture collapses, the lights go out and the menu music stops, under the
 // shutdown sound. The button again, or any game button (step), starts it: ULTRA-OS loads for BOOT_MS (css .computer-boot), then the
 // menu comes up and its theme starts over. computerOff holds until then; the power button also cuts a boot short.
 // Left off for QUIT_MS, the game quits (app.quitGame).
 setComputerPower(on){
  const running=!this.computerOff||!!this.bootTimer,look=name=>{for(const n of ['off','boot','on'])this.root.classList.toggle('computer-'+n,n===name);};
  if(on===running||this.monitorZoom||!this.menu?.el.classList.contains('main-top'))return;
  clearTimeout(this.bootTimer);this.bootTimer=null;clearTimeout(this.quitTimer);this.quitTimer=null;this.computerOff=true;
  if(on){look('boot');this.bootTimer=setTimeout(()=>{this.bootTimer=null;if(this.released)return;
   look('on');this.computerOff=false;this.powerHeld=true;this.musicStarted=false;this.musicFallback=false;this.powerCycled();},MainMenu.BOOT_MS);return;}
  look('off');
  this.app.titleAmbience?.fadeOut?.(.2);this.app.sfxStop();this.app.playEffect('Power Off');
  this.quitTimer=setTimeout(()=>{this.quitTimer=null;if(!this.released&&this.computerOff&&!this.bootTimer)this.app.quitGame?.();},MainMenu.QUIT_MS);
 }
 // Off and back on again: the first time, it unlocks the ALLY cheat as entering the code does (switched off later in
 // The Vault, it stays off).
 powerCycled(){
  const profile=this.app.metaProfile;if(profile.state.unlocks.startingCash!==undefined)return;
  profile.unlock('startingCash');if(this.app.arcadeProfile.state.cash<=5)this.app.arcadeProfile.setCash(10);
  this.cheatAccepted('startingCash','Extra Credits Unlocked','Have you tried powering off and then powering it back on?',6000);
 }
 zoomMonitor(open,computerMenu=false){
  if(this.monitorZoom)return;
  if(!computerMenu&&(!document.body.classList.contains('wide-view')||globalThis.KIAccess?.shake===0||
     matchMedia('(prefers-reduced-motion: reduce)').matches)){open();return;}
  if(computerMenu)this.root.classList.add('monitor-tuning');
  const zoom=this.monitorZoom=this.root.animate([
   {transformOrigin:'0 0',transform:'translate(0,0) scale(1)'},
   {transformOrigin:'0 0',transform:computerMenu?MONITOR_CLOSEUP:'translate(-510px,-490px) scale(2.75)'}
  ],{duration:computerMenu?580:340,easing:'cubic-bezier(.48,0,.22,1)',fill:'forwards'});
  zoom.onfinish=()=>{this.monitorZoom=null;this.root.classList.remove('monitor-tuning');zoom.cancel();if(this.app.screen===this&&!this.released)open();};
 }
 revealDesktop(poster){
  this.app.setWideView('desktop');
  this.root.classList.add('desktop-revealing');
  if(poster){poster.classList.replace('sp-poster','desktop-reveal-poster');this.menu.el.append(poster);
   poster.animate([{opacity:1},{opacity:1,offset:.28},{opacity:0,offset:.78},{opacity:0}],{duration:820,fill:'both'});
  }
  const reveal=this.monitorZoom=this.root.animate([
   {transformOrigin:'0 0',transform:MONITOR_CLOSEUP},
   {transformOrigin:'0 0',transform:'none'}
  ],{duration:820,easing:'cubic-bezier(.34,0,.22,1)'});
  reveal.onfinish=()=>{this.monitorZoom=null;poster?.remove();this.root.classList.remove('desktop-revealing');};
 }
 backstory(){this.section='backstory';this.menu?.close();this.menu=null;this.infoHint.hidden=true;this.infoBox.hidden=true;this.recordsView=new KIBackstory.View(this.root,()=>{this.recordsView=null;this.open(0);});}
 play(selection=0){this.section='play';this.menu?.close();this.menu=new KIMenu(this.root,'',[
  {label:'ARCADE LADDERS',act:()=>this.ladders()},
  {label:'RIFT ROYALE',cls:this.app.metaProfile.riftRoyaleOpen()?'':'locked',act:()=>this.riftRoyale()},
  {label:'LOCAL VERSUS',act:()=>this.versusModes()},
  {label:'ONLINE MATCHES',act:()=>(this.online||=new KIOnlineMatches.Online(this)).open()},   // js/ui/online-matches.js
  {label:'TRAINING DOJO',act:()=>this.app.startMode('training')},
  {label:'BACK',act:()=>this.open(0)}
 ],{cls:'main-options',onCancel:()=>this.open(0)});this.menu.i=selection;this.menu.paint();}
 riftRoyale(){
  if(!this.app.metaProfile.riftRoyaleOpen()){this.app.toast?.('Clear the Ultimate Ladder on any difficulty to unlock Rift Royale.');return;}
  this.menu?.close();this.menu=new KIMenu(this.root,'RIFT ROYALE',[
   {label:'Rift Collapse',info:'Fight the other game’s roster before Rift instability reaches its limit.',act:()=>this.ultimateOptions(0,'collapse')},
   {label:'Survival',info:'Carry your health forward, fight a boss every tenth match, and earn Time Crystals.',act:()=>this.ultimateOptions(0,'survival')},
   {label:'Back',act:()=>this.play(1)}
  ],{onCancel:()=>this.play(1)});
 }
 // Local Versus: Head to Head, Tournament (js/ui/tournament.js), and the Game Mode both use
 versusModes(selection=0){this.menu?.close();const T=KITournament,mode=()=>T.mode(),cycle=d=>{const i=T.MODES.findIndex(m=>m[0]===mode());T.setMode(T.MODES[(i+d+T.MODES.length)%T.MODES.length][0]);this.menu.paint();};
  this.menu=new KIMenu(this.root,'LOCAL VERSUS',[
  {label:'2 Player · Head to Head',info:'One match between Player 1 and Player 2 in the Game Mode below.',act:()=>{if(this.app.tournament)this.app.tournament.live=false;this.app.startMode('versus',T.modeOptions(mode()));}},
  {label:'Team Elimination',act:()=>this.teamElimination(),info:'Choose three to five fighters. Each has one health bar, and surviving fighters carry their remaining health forward.'},
  {label:()=>this.app.tournament?'Tournament · Resume':'Tournament · Multiplayer',info:'Three to eight players take turns: everyone plays everyone once, best of 3 matches per matchup. Each player can be given their own controller, or the pad is passed along.',act:()=>this.app.tournament?T.open(this):T.setup(this)},
  {label:()=>'Blitz Codes: < '+(KIBlitz.enabled()?'On':'Off')+' >',info:'On: on the VS screen each player sets three icons with Light, Medium and Heavy attacks. Some combinations switch on a match modifier, e.g. Riptor, Sabrewulf, Spinal for Turbo. Ultimate Game Mode only.',adjust:()=>{KIBlitz.setEnabled(!KIBlitz.enabled());this.menu.paint();},act:()=>{KIBlitz.setEnabled(!KIBlitz.enabled());this.menu.paint();}},
  {label:'Game Mode:',cls:'mi-head',skip:true},
  {label:()=> '< '+T.MODES.find(m=>m[0]===mode())[1]+' >',cls:'mi-sub',info:'Ultimate: both casts and all stages on the Ultimate engine. KI1 / KI2 Classic: one arcade game’s fighters, stages and rules.',adjust:cycle,act:()=>cycle(1)},
  {label:'Back',act:()=>this.play(2)}
 ],{onCancel:()=>this.play(2),cls:'versus-menu'});this.menu.i=selection;this.menu.paint();}
 teamElimination(){
  this.menu?.close();
  this.menu=new KIMenu(this.root,'TEAM ELIMINATION',[3,4,5].map(teamSize=>({
   label:teamSize+' Fighters Per Team',act:()=>{if(this.app.tournament)this.app.tournament.live=false;this.app.startMode('versus',{engine:'ultimate',teamSize});}
  })),{onCancel:()=>this.versusModes(1)});
 }
 // Records: KI1 / KI2 (native view of the stored cabinet records, the cabinet's own pages, reset) and Ultimate (native
 // match statistics, js/engine/ultimate-stats.js).
 records(selection=0){this.menu?.close();this.menu=new KIMenu(this.root,'RECORDS / STATS',[{label:'Killer Instinct',act:()=>this.gameRecords(1)},{label:'Killer Instinct 2',act:()=>this.gameRecords(2)},{label:'Ultimate',act:()=>this.ultimateRecords()},{label:'Back',act:()=>this.bonus(1)}],{onCancel:()=>this.bonus(1)});this.menu.i=selection;this.menu.paint();this.cabinetMenu('showroom',m=>({focus:[1,2,'both'][m.i]??null}));}
 gameRecords(game,selection=0){this.menu?.close();this.menu=new KIMenu(this.root,'KI'+game+' · RECORDS',[
  {label:'View Records',act:()=>this.viewRecords(game,'KI'+game+' · RECORDS',()=>this.gameRecords(game,0))},
  {label:'View In Cabinet',act:()=>{const sec=this.section;this.releaseTextures();this.app.screen=new KIEnding(this.app,game,0,()=>{const menu=this.app.screen=new KIMainMenu(this.app);menu.section=sec;menu.gameRecords(game,1);},'records');}},
  {label:'Reset Cabinet Records',act:()=>this.resetRecords(game)},{label:'Back',act:()=>this.records(game-1)}],{onCancel:()=>this.records(game-1),subtitle:'View Records reads what the cabinet has stored. View In Cabinet shows the original pages; Start returns here.'});this.menu.i=selection;this.menu.paint();this.cabinetMenu('showroom',()=>({focus:game}));}
 ultimateRecords(selection=0){this.menu?.close();this.menu=new KIMenu(this.root,'ULTIMATE · RECORDS',[
  {label:'View Records',act:()=>this.viewRecords('ultimate','ULTIMATE · RECORDS',()=>this.ultimateRecords(0))},
  {label:'Reset Ultimate Records',act:()=>{this.menu?.close();this.menu=new KIMenu(this.root,'RESET ULTIMATE RECORDS?',[{label:'Yes, reset',act:()=>{KIUltimateStats.reset();this.ultimateRecords(1);}},{label:'No',act:()=>this.ultimateRecords(1)}],{onCancel:()=>this.ultimateRecords(1),subtitle:'Clears the native match statistics kept in this browser.'});}},
  {label:'Back',act:()=>this.records(2)}],{onCancel:()=>this.records(2),subtitle:'Native (Ultimate) matches: finishes, wins and most used characters.'});this.menu.i=selection;this.menu.paint();this.cabinetMenu('showroom',()=>({focus:'both'}));}
 viewRecords(game,title,back){this.menu?.close();this.menu=null;this.infoHint.hidden=true;this.infoBox.hidden=true;this.recordsView=new KIRecordsView.View(this.root,title,game,()=>{this.recordsView=null;back();});}
 vaultMarker(...ids){return ()=>this.app.metaProfile.vaultNew(...ids);}
 vaultVideoMarker(game){return this.vaultMarker('ending:'+game+':','bio:'+game+':',...(game===1?['pose:1:','victory:']:[]));}
 vaultCosmeticsNew(kind){return KIUnlockList.hasNew(kind,this.app.metaProfile);}
 vaultContentNew(){return this.app.metaProfile.vaultNew('ending:','bio:','pose:','victory:')||
   this.vaultCosmeticsNew('skins')||this.vaultCosmeticsNew('colors');}
 // The Vault: Unlockable Content (Arcade Videos, Cosmetics), Records / Stats and the Cheat Menu.
 bonus(selection=0){this.section='vault';this.cheatListener=null;this.cheatWindow?.remove();this.cheatWindow=null;this.menu?.close();this.menu=new KIMenu(this.root,'THE VAULT',[{label:'Unlockable Content',vaultNew:()=>this.vaultContentNew(),act:()=>this.unlockables()},{label:'Records / Stats',act:()=>this.records()},{label:'Replays',info:'Watch your recent matches again, grouped by mode: Local VS, Local Tournament, Ultimate Ladder and Sparring (a match started in the Training dojo). Keep favourites, and save or open .kireplay files. Each finished match is recorded automatically.',disabled:!globalThis.KIReplays,act:()=>KIReplays.menu(this)},{label:'Cheat Menu',vaultNew:this.vaultMarker('cheat:'),act:()=>this.cheatsMenu()},{label:'Credits',info:'Killer Instinct Ultimate, the KI1 and KI2 arcade staff, and Killer Instinct (2013).',act:()=>this.credits()},{label:'Back',act:()=>this.open(2)}],{onCancel:()=>this.open(2)});this.menu.i=selection;this.menu.paint();this.unlockCounts();}
 // The Vault › Credits (credits.js): pages per game; back returns to the Credits row
 credits(){this.menu?.close();this.menu=null;this.infoHint.hidden=true;this.infoBox.hidden=true;this.recordsView=new KICredits.View(this.root,()=>{this.recordsView=null;this.bonus(3);});this.infoHint.hidden=false;this.showInfo();}
 unlockables(selection=0){this.menu?.close();this.menu=new KIMenu(this.root,'UNLOCKABLE CONTENT',[{label:'Arcade Videos',vaultNew:this.vaultMarker('ending:','bio:','pose:','victory:'),act:()=>this.bonusVideos()},{label:'Cosmetics',vaultNew:()=>this.vaultCosmeticsNew('skins')||this.vaultCosmeticsNew('colors'),act:()=>this.cosmetics()},{label:'Characters',act:()=>this.unlockCharacters()},{label:'Back',act:()=>this.bonus(0)}],{onCancel:()=>this.bonus(0)});this.menu.i=selection;this.menu.paint();this.unlockCounts('Unlockable Content');}
 // Unlockable Content › Characters: one row per boss, its state and how to unlock it
 unlockCharacters(selection=0){this.menu?.close();const p=this.app.metaProfile,row=game=>{const boss=game===1?'Eyedol':'Gargos';return {label:()=>boss+' · '+(p?.has('boss:'+game)?'Unlocked':'Locked'),info:KIMetaProfile.bossHint(game)+'. Clearing a Classic run as either boss on Hard or Extra Hard unlocks both bosses. Once unlocked, '+boss+' is playable in Versus and Training.',act:()=>this.toggleInfo()};};
  const secret=p?.state.unlocks['secret:devHint']===true?[{label:'Hidden Spinal · Defeated',info:globalThis.KIUltimateLadderUI?.DEV_HINT||'',act:()=>{}}]:[];
  this.menu=new KIMenu(this.root,'CHARACTERS',[row(1),row(2),...secret,{label:'Back',act:()=>this.unlockables(2)}],{onCancel:()=>this.unlockables(2)});this.menu.i=selection;this.menu.paint();this.unlockCounts('Unlockable Content','Characters');}
 bonusVideos(selection=0){this.menu?.close();this.menu=new KIMenu(this.root,'ARCADE VIDEOS',[{label:'Killer Instinct',vaultNew:this.vaultVideoMarker(1),act:()=>this.endings(1)},{label:'Killer Instinct 2',vaultNew:this.vaultVideoMarker(2),act:()=>this.endings(2)},{label:'Back',act:()=>this.unlockables(0)}],{onCancel:()=>this.unlockables(0)});this.menu.i=selection;this.menu.paint();this.unlockCounts('Unlockable Content','Arcade Videos');}
 cosmetics(selection=0){this.menu?.close();this.menu=new KIMenu(this.root,'COSMETICS',[
  {label:'Skins',vaultNew:()=>this.vaultCosmeticsNew('skins'),act:()=>this.unlockList('skins',0)},{label:'Colors',vaultNew:()=>this.vaultCosmeticsNew('colors'),act:()=>this.unlockList('colors',1)},
  ...(KIShadowEmpowered.open(this.app.metaProfile)?[{label:'Shadow Empowered',info:KIUnlockToasts.SHADOW_HINT,act:()=>this.toggleInfo()}]:[]),
  {label:'Back',act:()=>this.unlockables(1)}],{onCancel:()=>this.unlockables(1)});this.menu.i=selection;this.menu.paint();this.unlockCounts('Unlockable Content','Cosmetics');}
 // Vault unlock counts (unlock-counts.js) for the menu just opened, path = its place in the counts tree: "Unlocked: X / Y"
 // with a bar under the title, X / Y beside each row that is a group, and the breakdown card in the side panel, which
 // Y (BTN.X) swaps in for the fighter and dossier (remembered: kiu.vaultUnlocks).
 unlockCounts(...path){const m=this.menu,el=m?.el,U=globalThis.KIUnlockCounts;if(!el||!U)return;const node=U.find(U.tree(this.app.metaProfile,MainMenu),...path);if(!node)return;m.unlockNode=node;
  m.items.forEach((it,k)=>{const c=typeof it.label==='string'&&node.children?.find(x=>x.label===it.label),r=m.rows[k];if(!c||!r)return;const n=document.createElement('span');n.className='uc-row-count'+(c.have===c.total?' done':'');n.setAttribute('data-no-i18n','');n.textContent=c.have+' / '+c.total;r.append(n);});
  const box=el.querySelector('.mbox'),head=document.createElement('div');head.className='uc-head';head.innerHTML=U.line(node)+'<button type="button" class="uc-key">'+KIInput.prompt('y')+' <span>Unlock Details</span></button>';
  head.querySelector('.uc-key').onclick=e=>{e.stopPropagation();this.toggleUnlocks();};const title=box?.querySelector('h1');if(title)title.after(head);else box?.prepend(head);
  // the side panel is added by decorate() from a MutationObserver, so it is there one microtask later
  const addCard=()=>{const side=el.querySelector('.mm-art');if(!side)return false;if(!side.querySelector('.mm-unlocks')){const card=document.createElement('div');card.className='mm-unlocks';card.innerHTML=U.card(node);side.appendChild(card);}return true;};
  if(!addCard())queueMicrotask(()=>{if(!addCard())requestAnimationFrame(addCard);});
  el.classList.toggle('show-unlocks',this.unlocksShown());}
 unlocksShown(){try{return localStorage.getItem('kiu.vaultUnlocks')==='1';}catch{return false;}}
 toggleUnlocks(){const on=!this.unlocksShown();try{localStorage.setItem('kiu.vaultUnlocks',on?'1':'0');}catch{}this.menu?.el?.classList.toggle('show-unlocks',on);KIMenu.onMove?.();}
 // Per-fighter unlock list (unlock-list.js): Shadow skins, or the Silver / Gold colors.
 unlockList(kind,selection){this.app.metaProfile.checkVault(...(kind==='skins'?['shadow']:['silver','gold']));this.menu?.close();this.menu=null;this.infoHint.hidden=true;this.infoBox.hidden=true;this.recordsView=new KIUnlockList.View(this.root,kind,this.app.metaProfile,()=>{this.recordsView=null;this.cosmetics(selection);});this.infoHint.hidden=false;this.showInfo();}
 // Cheat Menu: Enter Code, then the unlocked cheats grouped by kind (cheatItems). Dev builds also show the dev-only rows.
 cheatsMenu(selection=0){this.cheatListener=null;this.cheatWindow?.remove();this.cheatWindow=null;this.menu?.close();
  this.menu=new KIMenu(this.root,'CHEAT MENU',[{label:'Enter Code',act:()=>this.cheats()},{label:'Unlocked Cheats',vaultNew:this.vaultMarker('cheat:'),act:()=>this.unlockedCheats()},{label:'Back',act:()=>this.bonus(2)}],{onCancel:()=>this.bonus(2),subtitle:'Enter a code to unlock a cheat; it then appears in its group under Unlocked Cheats.'});this.menu.i=selection;this.menu.paint();this.unlockCounts('Cheat Menu');}
 unlockedCheats(selection=0){this.menu?.close();const groups=[['Cosmetics','cosmetics'],['Videos','videos'],['Characters','characters'],['Arcade','arcade'],['Modifiers','modifiers']];
  this.menu=new KIMenu(this.root,'UNLOCKED CHEATS',[...groups.map(([label,kind],i)=>({label,vaultNew:this.vaultMarker(...KIMetaProfile.VAULT_CHEATS[kind].map(id=>'cheat:'+id)),act:()=>this.cheatGroup(kind,label,i)})),{label:'Back',act:()=>this.cheatsMenu(1)}],{onCancel:()=>this.cheatsMenu(1)});this.menu.i=selection;this.menu.paint();this.unlockCounts('Cheat Menu','Unlocked Cheats');}
 cheatGroup(kind,label,selection){this.menu?.close();let items=this.cheatItems(kind);if(!items.some(x=>!x.soon))items=[{label:'No cheats unlocked yet',disabled:true},...items];
  this.menu=new KIMenu(this.root,'CHEATS · '+label.toUpperCase(),items.concat({label:'Back',act:()=>this.unlockedCheats(selection)}),{onCancel:()=>this.unlockedCheats(selection)});}
 cheatItems(kind){const p=this.app.metaProfile,profile=this.app.arcadeProfile,dev=!p.state.hideDev,items=[],paint=()=>this.menu.paint();
  const info=(id,description=MainMenu.CHEAT_INFO[id])=>{
   const hint=KIMetaProfile.cheatHint(id);
   // the hint word stays in English in every language (it is the code); what it means and what the cheat does are translated
   return [hint&&'Hint: ⁨'+hint+'⁩',MainMenu.CHEAT_HINT_MEANING[id],description,MainMenu.CHEAT_EFFECT[id]].filter(Boolean).join('\n\n');
  };
  const cheat=(id,item)=>{
   const key='cheat:'+id;
   const check=action=>d=>{p.checkVault(key);action(d);this.menu.paintVaultDots();};
   items.push({...item,info:info(id,item.info),vaultNew:this.vaultMarker(key),act:check(item.act),adjust:item.adjust&&check(item.adjust)});
  };
  const toggle=(id,label)=>{if(p.state.unlocks[id]!==undefined)cheat(id,{label:()=>label+' · '+(p.state.unlocks[id]?'On':'Off'),act:()=>{p.setUnlock(id,!p.state.unlocks[id]);paint();}});};
  if(kind==='cosmetics')for(const [id,label]of [['silver','Silver costumes'],['gold','Gold costumes'],['shadow','Shadow skins']])if(p.has(id))cheat(id,{label:label+' · Unlocked',act:()=>this.toggleInfo()});
  if(kind==='cosmetics'&&p.state.unlocks.supreme!==undefined){
   const enabled=()=>p.state.unlocks.supreme===true;
   cheat('supreme',{label:()=> 'Killer Instinct Supreme · '+(enabled()?'On':'Off'),act:()=>{p.setUnlock('supreme',!enabled());paint();}});
  }
  if(kind==='videos'){
   if(p.state.unlocks.endings!==undefined||dev)cheat('endings',{label:()=> 'All endings · '+(p.has('endings')?'On':'Off'),act:()=>{p.toggleUnlock('endings');paint();}});
   toggle('endings:1','All KI1 endings');toggle('endings:2','All KI2 endings');toggle('videos','All videos');}
  if(kind==='characters'){
   if(p.state.unlocks.dadAnnouncerCode===true)cheat('dadAnnouncerCode',{label:'Dad Fighter announcer · Unlocked',act:()=>this.toggleInfo(),info:'Adds Dad Fighter as an announcer option for Ultimate fights. Choose it under Options › Sound.'});
   for(const game of [1,2]){
    const id='boss:'+game,boss=game===1?'Eyedol':'Gargos';
    const pending=p.vaultNew('cheat:'+id);
    if(!p.has(id)||(p.state.unlocks.bosses===true&&!pending))continue;
    const item={label:boss+' · Unlocked',info:boss+' is playable in every Ultimate mode: Versus and Training.'};
    cheat(id,{...item,act:()=>this.toggleInfo()});
   }
   toggle('bosses','Gargos and Eyedol unlocked');}
  if(kind==='arcade'){
   if(p.has('astralStages'))cheat('astralStages',{label:'Astral boss stages · Unlocked',info:'Filtered versions of Eyedol’s Colosseum and Gargos’s Dungeon Lair appear at the end of local Ultimate stage select.',act:()=>this.toggleInfo()});
   if(p.has('riftTimestorm'))cheat('riftTimestorm',{label:'Rift Sanctuary Timestorm · Unlocked',info:'The Ultimate Ladder version appears at the end of local Ultimate stage select when Rift Sanctuary is installed.',act:()=>this.toggleInfo()});
   if(p.state.unlocks.allKeycards===true)cheat('allKeycards',{label:'Ultratech Labs keycards · Unlocked',act:()=>this.toggleInfo(),info:'Grants the red, black and white keycards and opens Ultratech Labs.'});
   for(const game of [1,2]){const boss=game===1?'Eyedol':'Gargos';if(p.has('bossCode:'+game))cheat('bossCode:'+game,{label:boss+' Arcade Code',info:MainMenu.BOSS_CODES[game],act:()=>this.toggleInfo()});}
   // Cash cheat: how much you happened to have on you (KIArcadeProfile.CASH_BILLS); Left / Right or confirm changes it
   if(p.has('startingCash')){const bills=KIArcadeProfile.CASH_BILLS,step=d=>{const i=bills.indexOf(profile.state.cash);profile.setCash(bills[(i+d+bills.length)%bills.length]);};
    cheat('startingCash',{label:()=> 'Cash on you · < $'+profile.state.cash+' >',info:'Raises your starting cash for Classic arcade runs. Use Left or Right to change the amount. Every 50 cents buys one start or continue.',adjust:d=>step(d),act:()=>{step(1);paint();}});}}
  if(kind==='modifiers'){
   for(const [id,label]of Object.entries(KIMetaProfile.MATCH_CHEATS))toggle(id,label);}
  return items;}
 // Clears this browser's saved cabinet disk writes for one game (cabinet-records.js); the next boot uses the original disk.
 resetRecords(game){this.menu?.close();this.menu=new KIMenu(this.root,'RESET KI'+game+' RECORDS?',[{label:'Yes, reset',act:()=>{new KICabinetRecords.Store(globalThis.localStorage).reset(game);this.gameRecords(game,2);}},{label:'No',act:()=>this.gameRecords(game,2)}],{onCancel:()=>this.gameRecords(game,2),subtitle:'Clears every saved KI'+game+' cabinet record, high score and setting written by Classic play in this browser.'});}
 // Ending gallery (boot.js openEnding). Entries are the games' ending slots, named by the fighter each slot plays
 // (verified against every clip); unlocks stay per slot ('ending:<game>:<slot>').
 // the rebuilt main menu keeps the section it was opened from (its colour theme: vault, lab, dev)
 playEnding(game,spec,back){const sec=this.section;this.releaseTextures();this.app.screen=new KIEnding(this.app,game,spec,()=>{const menu=this.app.screen=new KIMainMenu(this.app);menu.section=sec;back(menu);});}
 endingOpen(game,slot){return this.app.metaProfile.endingOpen(game,slot);}
 // Bonus > Videos > <game>: Endings first, then the game's other cinematics (unlocked by any reached ending).
 endings(game,selection=0){this.menu?.close();const p=this.app.metaProfile,any=p.anyEnding(game);
  const items=[{label:'Endings',vaultNew:this.vaultMarker('ending:'+game+':'),info:'Each fighter’s ending. Finish the Classic Ladder with a fighter to unlock it.'+(game===2?' KI2 endings change with what you did on the way: rivals you finished off and stage objects you broke. Select a fighter, then press X on a variant to see how to get it.':''),act:()=>this.endingList(game)}];
  if(game===1){const clipList=(title,first,count,info,types,open,how,key)=>({label:title,vaultNew:this.vaultMarker(key+':1:'),info,act:()=>this.movieList(title,Array.from({length:count},(_,i)=>[MainMenu.KI1_CLIPS[first+i].split(' · ')[0],[first+i],open(types[i]),how,key+':1:'+types[i]]),this.menu.i)});
   items.push(clipList('VS Poses',11,11,'The pose each fighter strikes on the VS screen before a fight. Win 5 matches in any mode as a fighter to unlock theirs.',KIMetaProfile.SLOT_TYPES[1],t=>p.vsPose(1,t),'Win 5 matches in any mode as this character.','pose'),{label:'Victory FMVs',vaultNew:this.vaultMarker('victory:'),info:'The rendered victory movies that play after a Classic win. Awesome Victory follows a finisher; Supreme Victory an Ultra, a ring-out or a win without losing a bar. Superior Victory is unused in the arcade. Each line unlocks per fighter: Supreme with a Supreme Victory, Awesome with a No Mercy, Ultimate or Humiliation, Superior with an Ultra Combo.',act:()=>this.victoryMovies(this.menu.i)},clipList('Character Bios',22,10,'The attract-mode biography of each fighter. Win 3 matches in a row as a fighter to unlock theirs.',[2,6,5,1,7,9,10,3,4,8],t=>p.bio(1,t),'Get a 3 win streak or higher with this character.','bio'));}
  if(game===2)items.push({label:'Victory Poses',info:'Each fighter’s rendered victory pose movie.',disabled:!any,act:()=>this.ki2Movies('Victory Poses',MainMenu.KI2_VICTORY.map(([n,m])=>[n+' · Victory Pose',m]),this.menu.i)},
   {label:'Character Bios',vaultNew:this.vaultMarker('bio:2:'),info:'The attract-mode biography of each fighter. Win 3 matches in a row as a fighter to unlock theirs.',act:()=>this.ki2Bios(this.menu.i)});
  items.push({label:'Attract',info:'Attract-mode, boot and public service clips from the disk.',disabled:!any,act:()=>this.attractVideos(game,this.menu.i)});
  items.push({label:'Extra',info:'Death scenes, cut content and the credits.',disabled:!any&&!(game===1&&p.sabrewulfAlternate()),act:()=>this.extraVideos(game,this.menu.i)},{label:'Back',act:()=>this.bonusVideos(game-1)});
  this.menu=new KIMenu(this.root,'KI'+game+' · VIDEOS',items,{onCancel:()=>this.bonusVideos(game-1),subtitle:'Reaching any ending in Classic Ladder unlocks these. Start exits the video.',marquee:true});this.menu.i=Math.min(selection,items.length-1);this.menu.paint();this.unlockCounts('Unlockable Content','Arcade Videos',game===1?'Killer Instinct':'Killer Instinct 2');}
 // Bonus > Videos > <game> > Attract: PSAs, logos and boot screens (KI1 FMV clips / KI2 disk movies, user-named).
 // Thriller Instinct (KI1 clip 75) is one frame (8 ticks, +6 per repeat): 27 repeats hold it as long as a PSA (166).
 attractVideos(game,selection,index=0){this.menu?.close();
  const list=game===1?[78,79,80,75,83,71,72,73,74,84,85,98,76,77,82,81,86,97].map(c=>[MainMenu.KI1_CLIPS[c],{part:'clips',clips:c===75?Array(27).fill(75):[c]}]):MainMenu.KI2_ATTRACT.map(([n,m])=>[n,{part:'movie',movie:m}]);
  const items=list.map(([label,spec],i)=>({label,info:'An attract-mode, boot or public service clip from the KI'+game+' disk.',act:()=>this.playEnding(game,spec,menu=>menu.attractVideos(game,selection,i))})).concat({label:'Back',act:()=>this.endings(game,selection)});
  this.menu=new KIMenu(this.root,'KI'+game+' · ATTRACT',items,{onCancel:()=>this.endings(game,selection),subtitle:'Start exits the video.',marquee:true});this.menu.i=index;this.menu.paint();}
 // Bonus > Videos > <game> > Extra: death scenes, the unused Sabrewulf ending and the credits / staff roll.
 extraVideos(game,selection,index=0){this.menu?.close();
  const list=game===2?[['Gargos Death',{part:'gargos'},'Plays before every KI2 fighter ending, after Gargos is defeated.']]:[['Eyedol Death · Bridge',{part:'eyedol',list:'A'},'Eyedol’s death, one of the two versions that play after you beat him in the KI1 Classic Ladder.'],['Eyedol Death · Colosseum',{part:'eyedol',list:'B'},'Eyedol’s death, the other of the two versions that play after you beat him in the KI1 Classic Ladder.'],['Sabrewulf · Unused Alternate Ending',{part:'clips',clips:[65,67]},'An alternate Sabrewulf ending with a cut animation, left unused on the disk.']];
  const stills=game===2?[
   ['Tusk · Unused Early Ending','ki2/lba-400499.png','Unused source picture 40; absent from every original ending branch.'],
   ['FBI · Winners Don’t Use Drugs','ki2/lba-407612.png','Unused source picture 68, recovered from the original disk.'],
   ['G.R.E.A.T. · Anti-Gang PSA','ki2/lba-407728.png','Unused source picture 69, recovered from the original disk.'],
   ['EPA · Recycle It, Don’t Trash It','ki2/lba-408065.png','Unused source picture 70, recovered from the original disk.']]:[
   ['FBI · Winners Don’t Use Drugs','ki1/table-75.png','Original KI1 disk picture 75.'],
   ['G.R.E.A.T. · Anti-Gang PSA','ki1/table-76.png','Original KI1 disk picture 76.'],
   ['EPA · Recycle It, Don’t Trash It','ki1/table-77.png','Original KI1 disk picture 77.']];
  for(const [label,file,info]of stills)list.push([label,{part:'still',file},info]);
  list.push(['Credits / Staff Roll',{part:'credits'},'The staff roll that follows every ending.']);
  const p=this.app.metaProfile,open=label=>label.startsWith('Sabrewulf')?p.sabrewulfAlternate():p.anyEnding(game);
  const items=list.map(([label,spec,info],i)=>({label:label+(open(label)?'':' · Locked'),info:open(label)?info:label.startsWith('Sabrewulf')?'Perform all of Sabrewulf’s KI1 finishers once (Ultra, Ultimate, No Mercy 1, No Mercy 2, Humiliation).':'Reach any KI'+game+' ending in the Classic Ladder.',act:()=>{if(!open(label))return;if(spec.part==='still')this.showStill(spec.file,()=>this.extraVideos(game,selection,i),label);else this.playEnding(game,spec,menu=>menu.extraVideos(game,selection,i));}})).concat({label:'Back',act:()=>this.endings(game,selection)});
  this.menu=new KIMenu(this.root,'KI'+game+' · EXTRA',items,{onCancel:()=>this.endings(game,selection),subtitle:'Start exits the video.',marquee:true});this.menu.i=index;this.menu.paint();}
 // Recovered disk stills use the gallery's existing ending unlock; no new unlock policy.
 showStill(file,back,title='Recovered original picture'){this.menu?.close();this.menu=null;this.infoHint.hidden=true;this.infoBox.hidden=true;this.stillPrev=0xffff;this.stillEscape=!!this.app.input.down.has('Escape');this.stillBack=back;
  const box=this.stillPicture=document.createElement('div');box.className='recovered-still';box.style.cssText='position:absolute;inset:0;background:#000;display:flex;align-items:center;justify-content:center';
  const img=document.createElement('img');img.alt=title;img.style.cssText='width:100%;height:100%;object-fit:contain';img.src='assets/stills/'+file;box.appendChild(img);this.root.appendChild(box);
 }
 // Bonus > Videos > <game> > Endings: one entry per ending slot, named by the fighter it plays.
 endingList(game,selection=0){this.menu?.close();
  const items=MainMenu.ENDING_NAMES[game].map((name,i)=>({label:name,vaultNew:this.vaultMarker('ending:'+game+':'+(i+1)),info:'Finish the KI'+game+' Classic Ladder as '+name+' to unlock this ending.'+(game===2&&MainMenu.KI2_FLAGS[i].length?' Its story changes with: '+[...MainMenu.KI2_FLAGS[i]].sort((x,y)=>(x>10)-(y>10)||x-y).map(f=>MainMenu.KI2_FLAG_STATES[f][0]).join(', ')+'.':''),disabled:!this.endingOpen(game,i+1),act:()=>{const p=this.app.metaProfile,slot=i+1,key='ending:'+game+':'+slot,sel=this.menu.i;
   const latest=p.vaultNew(key)?p.state.endingStates[game+':'+slot]:null;
   p.checkVault(key);
   if(game===2&&MainMenu.KI2_FLAGS[i].length){
    const mask=latest?KIMetaProfile.historyFlags(latest.history):0;
    this.endingVariants(slot,sel,MainMenu.KI2_FLAGS[i].filter(f=>mask&(1<<f)));
   }else this.playEnding(game,slot,menu=>menu.endingList(game,sel));}}));
  items.push({label:'Back',act:()=>this.endings(game,0)});
  this.menu=new KIMenu(this.root,'KI'+game+' · ENDINGS',items,{onCancel:()=>this.endings(game,0),subtitle:'Reach a fighter’s ending in Classic Ladder to unlock replay.',marquee:true});this.menu.i=Math.min(selection,items.length-1);this.menu.paint();}
 // KI2 story variants: each fighter's story graph (88037DC0[slot]) branches on ladder flags 887F5740[n].
 // Layout: one toggle per flag (rivals as Name: < Alive / Finished >, then the stage scenario),
 // then Play Video for that combination (locked until it has been reached). state: the flags set on, kept across the video.
 endingVariants(slot,selection,state=[]){this.menu?.close();const flags=[...MainMenu.KI2_FLAGS[slot-1]].sort((x,y)=>(x>10)-(y>10)||x-y),set=new Set(state.filter(f=>flags.includes(f)));
  const p=this.app.metaProfile,open=()=>p.variantOpen(slot,flags,[...set]),flip=f=>()=>{if(set.has(f))set.delete(f);else set.add(f);this.menu.paint();};
  const value=f=>f<=10?(set.has(f)?'Finished':'Alive'):MainMenu.KI2_FLAG_STATES[f][set.has(f)?0:1];
  const items=flags.map(f=>({label:()=>(f<=10?MainMenu.KI2_FLAG_STATES[f][0].replace(/ Finished$/,'')+': ':'')+'< '+value(f)+' >',info:()=>value(f)+': '+MainMenu.flagHow(f,set.has(f)),adjust:flip(f),act:flip(f)}));
  items.push({label:()=> 'Play Video'+(open()?'':' · Locked'),info:()=>open()?'Plays this version of the ending.':'Locked. Reach this version in the KI2 Classic Ladder: '+flags.map(f=>MainMenu.KI2_FLAG_STATES[f][set.has(f)?0:1]+' ('+MainMenu.flagHow(f,set.has(f)).replace(/\.$/,'')+')').join('; ')+'.',
   act:()=>{if(!open()){this.app.playEffect?.('Lab Locked');return;}const keep=[...set],back=selection;this.playEnding(2,{slot,part:'ending',flags:Object.fromEntries(flags.map(f=>[f,keep.includes(f)?1:0]))},menu=>{menu.endingVariants(slot,back,keep);menu.menu.i=flags.length;menu.menu.paint();});}});
  items.push({label:'Back',act:()=>this.endingList(2,selection)});
  this.menu=new KIMenu(this.root,MainMenu.ENDING_NAMES[2][slot-1].toUpperCase()+' · ENDINGS',items,{onCancel:()=>this.endingList(2,selection),subtitle:'Left / Right sets each rival and the stage, then Play Video.',marquee:true});this.menu.paint();}
 // KI1 victory FMVs: 88023C1C(selection), text and announcer from 88086230 (capped at 2): 0 SUPERIOR VICTORY + 1528
 // "Fight on" (unreachable: 88027AF0 only shows the screen when it is nonzero), 1 Awesome (finisher op 49),
 // 2-3 Supreme (Ultra op 4A, KO op 16 with the winner never off bar 1, or the 88001E78 end path).
 victoryMovies(selection,index=0){this.menu?.close();
  // Display order Supreme, Awesome, Superior (unused); the game's level for each is 2, 1, 0.
  // Layout: the fighter's name, and under it the < announcer line > picker (the selectable row)
  const lines=['Supreme Victory','Awesome Victory','Superior Victory'],levels=[2,1,0],line=this.victoryLine||(this.victoryLine=MainMenu.ENDING_NAMES[1].map(()=>0));
  const p=this.app.metaProfile,type=i=>KIMetaProfile.SLOT_TYPES[1][i],open=i=>p.victoryLine(type(i),levels[line[i]]),how=i=>{const l=levels[line[i]];return (l===0?'Superior Victory · Fight On! is unused in the arcade. ':'')+(open(i)?'':'Locked: ')+(l===2?'Get a Supreme Victory as this character.':type(i)===11?(l===1?'Perform Eyedol’s No Mercy.':'Perform Eyedol’s Humiliation.'):l===1?'Get an Awesome Victory as this character (perform a No Mercy, Ultimate or Humiliation).':'Perform an Ultra Combo with this character.');};
  const items=MainMenu.ENDING_NAMES[1].flatMap((name,i)=>[{label:name,cls:'mi-head',skip:true,vaultNew:this.vaultMarker('victory:'+type(i)+':')},{label:()=> '< '+lines[line[i]]+' >'+(open(i)?'':' · Locked'),cls:'mi-sub',info:()=>how(i),adjust:d=>{line[i]=(line[i]+d+3)%3;this.menu.paint();},act:()=>{if(!open(i))return;p.checkVault('victory:'+type(i)+':'+levels[line[i]]);this.playEnding(1,{slot:i+1,part:'victory',line:levels[line[i]]},menu=>{menu.victoryLine=line;menu.victoryMovies(selection,i);});}}]);
  items.push({label:'Back',act:()=>this.endings(1,selection)});
  this.menu=new KIMenu(this.root,'KI1 · VICTORY FMVs',items,{onCancel:()=>this.endings(1,selection),subtitle:'Left / Right picks the announcer line.',page:8,marquee:true});this.menu.i=index*2+1;this.menu.paint();}
 // KI1 Movie Test: any clip from the FMV directory 8803DC18 through the ending player (no credits).
 // A list of named KI1 clip sequences (VS poses, bios), each played through the ending player.
 movieList(title,entries,selection,index=0){this.menu?.close();
  this.menu=new KIMenu(this.root,'KI1 · '+title.toUpperCase(),entries.map(([label,clips,open=true,how,key],i)=>({label:label+(open?'':' · Locked'),vaultNew:key?this.vaultMarker(key):undefined,info:how,act:()=>{if(!open)return;if(key)this.app.metaProfile.checkVault(key);this.playEnding(1,{part:'clips',clips,mirror:title==='VS Poses'},menu=>menu.movieList(title,entries,selection,i));}})).concat({label:'Back',act:()=>this.endings(1,selection)}),{onCancel:()=>this.endings(1,selection),marquee:true});this.menu.i=index;this.menu.paint();}
 // KI2 attract-mode biographies (boot.js openEnding part 'bio'): bio n is the fighter of slot n+1. Unlocked as KI1's:
 // a 3 win streak with the fighter (meta-profile bio). Locked ones are greyed out and cannot be chosen.
 ki2Bios(selection,index=0){this.menu?.close();const p=this.app.metaProfile;
  const entries=KIMetaProfile.SLOT_TYPES[2].slice(0,10).map((type,bio)=>{const name=KIRoster.cast.find(c=>c.game===2&&c.type===type)?.name?.toUpperCase()||'Fighter '+(bio+1),open=p.bio(2,type);
   const key='bio:2:'+type;return {vaultNew:this.vaultMarker(key),label:name+' · Bio'+(open?'':' · Locked'),info:open?'':'Get a 3 win streak or higher with this character.',disabled:!open,act:()=>{if(!open)return;p.checkVault(key);this.playEnding(2,{part:'bio',bio},menu=>menu.ki2Bios(selection,bio));}};});
  this.menu=new KIMenu(this.root,'KI2 · CHARACTER BIOS',entries.concat({label:'Back',act:()=>this.endings(2,selection)}),{onCancel:()=>this.endings(2,selection),subtitle:'Win 3 matches in a row as a fighter to unlock their bio. Start exits the video.',marquee:true});this.menu.i=index;if(this.menu.items[index]?.disabled)this.menu.move(1);this.menu.paint();}
 // a list of KI2 disk movies (Victory Poses), each played through the Video Test player
 ki2Movies(title,entries,selection,index=0){this.menu?.close();
  this.menu=new KIMenu(this.root,'KI2 · '+title.toUpperCase(),entries.map(([label,movie],i)=>({label,act:()=>this.playEnding(2,{part:'movie',...(typeof movie==='object'?movie:{movie})},menu=>menu.ki2Movies(title,entries,selection,i))})).concat({label:'Back',act:()=>this.endings(2,selection)}),{onCancel:()=>this.endings(2,selection),subtitle:'Start exits the video.',marquee:true});this.menu.i=index;this.menu.paint();}
 // KI2 Video Test: any of the 31 disk movies (ki-arcade/out/art/kinst2/video 00..30) through the Gargos-death player.
 // Video Test (like the Sound Test): Game < KI1 / KI2 >, Clip < internal number > (i/N), the clip's
 // name under it, Play Clip. The panel on the left shows the clip's first visible frame (assets/stills/video-thumbs.json,
 // tools/build-video-thumbs.py). KI1: the 99 FMV clips (directory 8803DC18); KI2: the 31 disk movies (slot 30 = clip 2).
 // from 'lab': Ultratech Labs › Multimedia Center; otherwise Developer › Videos. The old entry points call videoTest.
 videoTest(game=1,clip=0,from,selection=3){this.menu?.close();const st={game,n:clip},count=()=>st.game===1?99:31,back=()=>from==='lab'?this.labClassic(1):this.devGameplay('tools',2);
  const name=()=>(st.game===1?MainMenu.KI1_CLIPS[st.n]:MainMenu.KI2_MOVIES[st.n])||'Unidentified';
  const spec=()=>st.game===1?{part:'clips',clips:[st.n]}:{part:'movie',...(MainMenu.KI2_ALT[st.n]||{movie:st.n})};
  const step=d=>{st.n=(st.n+d+count())%count();this.menu.paint();},game2=()=>{st.game=3-st.game;st.n=0;this.menu.paint();};
  const play=()=>{const {game,n}=st,sel=this.menu.i;this.playEnding(game,spec(),menu=>menu.videoTest(game,n,from,sel));};
  this.menu=new KIMenu(this.root,from==='lab'?'LABS · VIDEO TEST':'VIDEOS · VIDEO TEST',[
   {label:()=> 'Game · < KI'+st.game+' >',adjust:game2,act:game2},
   {label:()=> 'Clip · < '+st.n+' > · ('+(st.n+1)+'/'+count()+')',info:'Left / Right steps through the clips. Numbers are the game’s own clip numbers.',adjust:step,act:play},
   {label:name,cls:'mi-sub',skip:true},
   {label:'Play Clip',info:'Plays the clip. Start exits the video.',adjust:step,act:play},
   {label:'Back',act:back}],{cls:(from==='lab'?'lab-menu ':'')+'video-test-menu',onCancel:back,marquee:true});
  this.menu.i=selection;
  // the thumbnail: decorate builds the empty panel; this fills it for the current clip on every paint
  const m=this.menu,paint=m.paint.bind(m),thumbs=MainMenu.videoThumbs||=fetch('assets/stills/video-thumbs.json').then(r=>r.json()).catch(()=>null);
  const show=()=>{if(this.menu!==m)return;const panel=m.el.querySelector('.mm-thumb');if(!panel)return;panel.querySelector('.mw-key').textContent=(st.game===1?'CLIP ':'MOVIE ')+st.n;panel.querySelector('.mw-name').textContent=name();
   thumbs.then(t=>{if(this.menu!==m)return;const src=t?.['ki'+st.game]?.[st.n],img=panel.querySelector('img');if(src){if(img.getAttribute('src')!==src)img.src=src;img.hidden=false;}else img.hidden=true;});};
  m.paint=()=>{paint();show();};setTimeout(show,0);m.paint();}
 videoTestKI2(movie=0,from){this.videoTest(2,movie,from);}
 movieTest(selection,clip=0){this.videoTest(1,clip,selection==='lab'?'lab':undefined);}
 // Arcade Ladders (KI1, KI2, then Ultimate) in the broom closet (cabinet-stage.js): the highlighted cabinet switches on; KI1 / KI2 Arcade drops to its coin door
 ladders(selection=0){this.menu?.close();const classicInfo='KI1 / KI2 Arcade: you happen to have a $5 bill on you. Every 50 cents is one credit (one start or continue), so $5 is 10 credits. Run out of credits and the machine whirs, spits your bill back out and powers down: the run is lost, but you can start over with the same cash. Beat Hard to unlock Freeplay.';this.menu=new KIMenu(this.root,'ARCADE LADDERS',[
  {label:'KI1 ARCADE',info:classicInfo,act:()=>this.arcadeOptions(1)},
  {label:'KI2 ARCADE',info:classicInfo,act:()=>this.arcadeOptions(2)},
  {label:'ULTIMATE LADDER',info:'Both casts on the Ultimate engine: five opponents, then Rival, Spinal, Fulgore, Eyedol and Gargos, each on their home stage. Pick the difficulty and Free Play or the $5 Challenge.',act:()=>this.ultimateOptions()},
  {label:'Back',act:()=>this.play(0)}
 ],{onCancel:()=>this.play(0)});this.menu.i=selection;this.menu.paint();this.cabinetMenu('closet',m=>({focus:[1,2,'ultimate'][m.i]??null,view:'room'}));}
 // KI1 / KI2 Arcade: Start Ladder, Difficulty (Left / Right through the unlocked levels), Free Play
 // Ultimate Ladder settings (KIArcadeProfile ultimate()): difficulty, and free play (on by default) or the $5 Challenge.
 // Rewards (KIUltimateLadder.rewards): Shadow skin + ending always; the $5 Challenge at any difficulty: Silver; Extreme: Gold.
 ultimateOptions(selection=0,mode='ladder'){const survival=mode==='survival',collapse=mode==='collapse',back=()=>mode==='ladder'?this.ladders(2):this.riftRoyale();const profile=this.app.arcadeProfile,u=()=>profile.ultimate(),L=KIUltimateLadder.LEVELS,paint=()=>this.menu.paint();this.menu?.close();
  // Left / Right through the open levels: Extreme+ and above once earned (KIMetaProfile ultimateLevelOpen), ladder only
  const open=()=>L.map((_,i)=>i).filter(i=>i<=KIUltimateLadder.EXTREME||!survival&&this.app.metaProfile?.ultimateLevelOpen(i));
  const shown=()=>{if(survival)return u().survivalStart;const o=open();return o.includes(u().difficulty)?u().difficulty:Math.min(u().difficulty,o.at(-1));};
  const level=d=>{
   if(survival){const n=u().survivalUnlocked+1;profile.setUltimate({survivalStart:(shown()+d+n)%n});}
   else{const o=open(),i=o.indexOf(shown());profile.setUltimate({difficulty:o[(i+d+o.length)%o.length]});}
   paint();
  };
  const BEYOND=['','','','','','',
   'Extreme+: the CPU fights at Extreme, and its hits grow stronger every rung, most of all in long combos. By Gargos one combo can take a whole bar.',
   'Extreme++: everything in Extreme+, and your own hits do 20% less on the first fight, down to 50% less against Gargos.',
   'Insanity: everything in Extreme++, and the CPU’s meter is always full.',
   'Insanity+: everything in Insanity, and every opponent siphons your health like your shadow rival. The rival siphons twice as hard.'];
  const toggleFree=()=>{profile.setUltimate({freeplay:!u().freeplay});paint();};
  this.menu=new KIMenu(this.root,survival?'SURVIVAL':collapse?'RIFT COLLAPSE':'ULTIMATE LADDER',[
  {label:()=>survival?'Start Survival':collapse?'Start Rift Collapse':'Start Ladder',info:()=>collapse?'Rift Collapse: the rift joining the two worlds is tearing them apart. Face only the other game\u2019s fighters to restore the balance, before the rift\u2019s instability fills. It rises all through every fight and carries over; combos, Combo Breakers, wins, health left and finishers bring it down. Free continues, but the clock keeps running. Clear it for your fighter\u2019s Shadow skin and ending.':survival?'Survival: face a boss every tenth fight and earn the next starting difficulty by defeating it. Wins earn Time Crystal fragments. Five fragments make one crystal.':(u().freeplay?'Free Play: unlimited continues.':'$5 Challenge: you have a $5 bill. The start and each continue cost 50 cents (10 credits); run out and the run is over.')+' Clear it to unlock your fighter’s Shadow skin and original ending'+(u().freeplay?'':', plus the Silver costumes')+(u().difficulty>=5&&!survival?', and on '+L[shown()]+' the Gold costumes'+(shown()<L.length-1?' and '+L[shown()+1]:''):'')+'.',act:()=>this.app.toUltimateLadder(mode)},
  {label:()=>'Difficulty: < '+(survival?KIUltimateLadder.SURVIVAL_LEVELS[shown()]:L[shown()])+' >',info:()=>survival?'Start at fight '+(shown()*10+1)+'. Defeat the boss to unlock the next starting difficulty.':BEYOND[shown()]||('Left / Right picks the CPU difficulty. Later opponents climb above it (up to Very Hard) and Eyedol and Gargos fight one step higher. Clear on Extreme, with or without Free Play, to unlock the Gold costumes'+(survival?'.':' and the Extreme+ difficulty. Each level above Extreme opens the next: Extreme+, Extreme++, Insanity, Insanity+.')),adjust:level,act:()=>level(1)},
  ...(mode==='ladder'?[{label:()=>'Mode: < '+(u().freeplay?'Free Play':'$5 Challenge')+' >',info:'Free Play gives unlimited continues. Clear the $5 Challenge to unlock Silver costumes.',adjust:toggleFree,act:toggleFree}]:[]),
  // Challenge (GitHub #8): every opponent must be finished with an Ultra or an Ultimate; any other win counts as a loss
  ...(!survival?[{label:()=>'Challenge: < '+(u().finisherRule?'Ultra or Ultimate Only':'Off')+' >',info:'Left / Right switches. Ultra or Ultimate Only: every opponent, Eyedol and Gargos included, must be finished with an Ultra Combo or an Ultimate. Any other win counts as a loss (a continue). Ladder only, not Survival.',adjust:()=>{profile.setUltimate({finisherRule:!u().finisherRule});paint();},act:()=>{profile.setUltimate({finisherRule:!u().finisherRule});paint();}}]:[]),
  {label:'Back',act:back}
 ],{onCancel:back});this.menu.i=selection;this.menu.paint();if(mode==='ladder')this.cabinetMenu('closet',()=>({focus:'ultimate',view:'room'}));}
 arcadeOptions(game,selection=0){const profile=this.app.arcadeProfile,p=()=>profile.game(game),L=KIArcadeProfile.LEVELS,paint=()=>this.menu.paint();this.menu?.close();
  const level=d=>{const open=L.map((_,i)=>i).filter(i=>KIArcadeProfile.unlocked(game,p(),i)),i=open.indexOf(p().difficulty);profile.set(game,{difficulty:open[((i<0?0:i)+d+open.length)%open.length]});paint();};
  const free=()=>{if(!p().earned)return;profile.set(game,{freeplayEnabled:!p().freeplayEnabled});paint();};
  this.menu=new KIMenu(this.root,'KI'+game+' ARCADE',[
  {label:'Start Ladder',info:()=>{const cash=profile.cashFor(!!this.app.metaProfile.has('startingCash'));return p().freeplayEnabled?'Free Play: start and continue as often as you like.':'You happen to have $'+cash+' on you: '+KIArcadeProfile.credits(cash)+' credits. Every 50 cents is one start or continue. Run out and the machine spits your bill back out: the run is lost, but you can start over with the same cash.';},act:()=>this.startArcade(game)},
  {label:()=> 'Difficulty: < '+L[p().difficulty]+' >',info:'Left / Right picks the CPU difficulty. Hard opens after a Medium clear, Extra Hard after a Hard clear. Changing it during a ladder restarts the run.',adjust:level,act:()=>level(1)},
  {label:()=> 'Free Play: '+(p().earned?'< '+(p().freeplayEnabled?'On':'Off')+' >':'LOCKED'),info:()=>p().earned?'Free Play: unlimited credits for this game.':'Beat KI'+game+' on Hard to unlock Free Play.',adjust:free,act:free},
  {label:'Back',act:()=>this.ladders(game-1)}
 ],{onCancel:()=>this.ladders(game-1)});this.menu.i=selection;this.menu.paint();this.cabinetMenu('closet',()=>({focus:game,view:'door'}));}
 // Start Ladder from the coin door: the bill goes in, the camera pushes into the screen, then the game boots (no scene: at once)
 startArcade(game){const st=this.cabinets,go=()=>{if(this.app.screen===this)this.app.toArcade(game);};if(!st?.live||st.busy)return go();
  const profile=this.app.arcadeProfile,p=profile.game(game),free=!!p.freeplayEnabled&&!!p.earned,cash=profile.cashFor(!!this.app.metaProfile.has('startingCash'));
  this.menu?.el.classList.add('cabinet-leaving');this.infoHint.hidden=true;this.infoBox.hidden=true;st.boot(game,free?0:cash).then(go);}
 // menus with the cabinets behind them: mode 'closet' / 'showroom', want(menu) -> {focus, view}, read on every paint
 cabinetMenu(mode,want){const m=this.menu;if(!m)return;m.cabinet=mode;m.cabinetWant=()=>want(m);m.el.classList.add('cabinet-menu');const paint=m.paint.bind(m);m.paint=()=>{paint();if(this.menu===m)this.syncCabinets();};this.syncCabinets();}
 cabinetEntered(){if(!this.root.classList.contains('cabinet-entering'))return;this.root.classList.remove('cabinet-entering');const m=this.menu;if(!m?.el.classList.contains('cabinet-menu'))return;
  m.prev=0xFFFF;m.el.classList.remove('cabinet-unfold');void m.el.offsetWidth;m.el.classList.add('cabinet-unfold');this.syncInfo();}   // buttons held through the door don't pick
 // one stage at a time; it goes when the menu on screen no longer wants it (or wants the other mode)
 syncCabinets(){const m=this.menu,mode=m?.cabinet||null;let st=this.cabinets;
  if(st&&(st.mode!==mode||(st.closed&&!st.failed))){st.close();st=this.cabinets=null;}
  if(mode&&!st&&globalThis.KICabinetStage){st=this.cabinets=new KICabinetStage(this.app,mode);
   // the closet's way in: the menu stays hidden while the door opens and folds down once inside (a slow load shows it anyway)
   if(mode==='closet'){this.root.classList.add('cabinet-entering');st.onEntered=()=>this.cabinetEntered();setTimeout(()=>{if(this.cabinets===st)this.cabinetEntered();},7000);}}
  if(!st||st.failed)this.root.classList.remove('cabinet-entering');
  this.root.classList.toggle('cabinet-view',!!st&&!st.failed);if(st&&!st.failed&&m.cabinetWant)st.set(m.cabinetWant());}
 arcadeDifficulty(game){this.menu.close();this.menu=new KIMenu(this.root,'KI'+game+' · CPU DIFFICULTY',KIArcadeProfile.LEVELS.map((label,difficulty)=>({label,disabled:!KIArcadeProfile.unlocked(game,this.app.arcadeProfile.game(game),difficulty),act:()=>{this.app.arcadeProfile.set(game,{difficulty});this.arcadeOptions(game);}})).concat({label:'Back',act:()=>this.arcadeOptions(game)}),{onCancel:()=>this.arcadeOptions(game)});}
 // Developer: grouped. developerOptions(selection) is the group list; developerOptions(0,
 // group) opens a group directly (Videos and Win States come back to theirs).
 developerOptions(selection=0,group=null){this.section='dev';if(group)return this.devGroup(group);this.menu?.close();
  const groups=MainMenu.DEV_GROUPS,items=groups.map(([key,label,info])=>({label,info,act:()=>this.devGroup(key)}));
  items.push({label:'Dad Fighter Demo',info:'Dad Fighter versus the CPU: the demo the main menu offers when the arcade data is missing. Needs no ROM data.',act:()=>this.dadFighter()},{label:'Hide Dev Menu',info:'Hides DEVELOPER from the main menu. The Developer code in The Vault › Cheat Menu brings it back.',act:()=>{this.app.metaProfile.set('hideDev',true);this.open();}},{label:'Back',act:()=>this.open(4)});
  this.menu=new KIMenu(this.root,'DEVELOPER',items,{onCancel:()=>this.open(4),subtitle:'Development tools and saved test states.'});this.menu.i=selection;this.menu.paint();}
 // Ultratech Labs › Character Customization › Character Importer (was in Developer). Add a Fighter opens the drop
 // window (tools/add-fighter.ps1); greyed out without it (importerStatus). New fighters appear by themselves (watchFighters).
 customCharacterImporter(){
  this.menu?.close();
  const back=()=>this.labCharacter(4);
  let busy=false;
  const run=async(action,pending)=>{
   if(busy)return;
   busy=true;
   status.textContent=pending;
   try{status.textContent=await action();}
   catch(error){status.textContent=error.message;}
   finally{busy=false;}
  };
  const items=[
   {label:'Add a Fighter',info:'Drop in a MUGEN fighter, a 3D model (GLB), a KI (2013) export or a shared character pack. ZIP files are fine. The game does the rest.',act:()=>run(async()=>{
    let result;
    try{
     const response=await fetch('api/custom-fighter/importer',{method:'POST',headers:{'X-KI-Ultimate':'1'}});
     result=await response.json();
    }catch{throw Error('Start the game with Play KI Ultimate.bat, or open Convert Custom Fighter.bat from the game folder.');}
    if(!result.ok)throw Error(result.error||'The Add a Fighter window could not open.');
    MainMenu.watchFighters(this.app);
    return 'Drop a fighter on the Add a Fighter window. It joins character select by itself.';
   },'Opening the Add a Fighter window…')},
   {label:'Fighter Workshop',info:'Sculpt a 3D fighter, fit outfit pieces, and assign animation clips.',act:()=>{
    MainMenu.watchFighters(this.app);window.open('js/ui/fighter-workshop/index.html','_blank','noopener');
   }},
   {label:'Export Character Pack ZIP',info:'Select the converted character’s folder containing pack.json.',act:()=>{
    const picker=Object.assign(document.createElement('input'),{type:'file',webkitdirectory:true});
    picker.onchange=()=>{if(picker.files.length)run(async()=>{
     const files=new Map([...picker.files].map(file=>[file.webkitRelativePath,file]));
     const folder=files.keys().next().value.split('/')[0];
     const manifest=files.get(folder+'/pack.json');
     if(!manifest||!JSON.parse(await manifest.text()).fighter)throw Error('Choose a character pack folder containing its pack.json.');
     const zip=await KICommunity.zip(files);
     if(this.menu===m)KICommunity.download(folder+'.zip',zip);
     return 'Character pack exported. Share the ZIP on KIUltimate.com.';
    },'Packing character files…');};
    picker.click();
   }},
   {label:'Share on KIUltimate.com',act:()=>KICommunity.open()},
  ];
  items.push({label:'Back',act:back});
  const m=this.menu=new KIMenu(this.root,'LABS · CHARACTER IMPORTER',items,{cls:'lab-menu',onCancel:back,subtitle:'Add new fighters to Ultimate character select.'});
  const status=m.el.querySelector('.menu-subtitle');
  status.setAttribute('role','status');
  this.importerStatus().then(s=>{if(this.menu!==m)return;this.setMenuDisabled(m,0,!s.converter);if(s.server)MainMenu.watchFighters(this.app);
   if(!s.server)status.textContent='Start the game with Play KI Ultimate.bat to use the importer.';
   else if(!s.converter)status.textContent='The Add a Fighter window is missing from this installation.';});
 }
 devGroup(key,selection=0){if(key==='video')return this.devGameplay('tools',2);const profile=this.app.arcadeProfile,meta=this.app.metaProfile,index=MainMenu.DEV_GROUPS.findIndex(g=>g[0]===key),[,title,info]=MainMenu.DEV_GROUPS[index],items=[],paint=()=>this.menu.paint(),back=()=>this.developerOptions(index);
  this.menu?.close();
  if(key==='arcade')items.push({label:'Killer Instinct 1',act:()=>this.devArcade(1)},{label:'Killer Instinct 2',act:()=>this.devArcade(2)},
   {label:'Reset Arcade Test Settings',info:'Resets both games’ test states.',act:()=>{profile.reset();paint();}});
  // Unlocks: page 1 the switches, page 2 the Ultratech Labs keycards one by one
  const flip=id=>()=>{meta.setUnlock(id,meta.state.unlocks[id]===true?null:true);paint();};
  const keycard=k=>()=>{const u=meta.state.unlocks;if(u.labs===true){meta.setUnlock('labs',null);for(const c of KIMetaProfile.LAB_KEYS)meta.setUnlock('labkey:'+c,true);}meta.setUnlock('labkey:'+k,u['labkey:'+k]===true?null:true);paint();};
  if(key==='unlocks')items.push(
   {label:()=> 'Everything: '+(meta.state.devAll?'On':'Off'),info:'Bosses, videos, variants, cosmetics and the lab: everything a player would earn.',act:()=>{meta.set('devAll',!meta.state.devAll);paint();}},
   {label:()=> 'All Cosmetics: '+(meta.state.devUnlocks?'On':'Off'),act:()=>{meta.set('devUnlocks',!meta.state.devUnlocks);paint();}},
   // the 'videos' entitlement covers every ending as well (meta-profile.js endingOpen); per-fighter unlocks are kept
   {label:()=> 'All Videos: '+(meta.state.unlocks.videos===true?'On':'Off'),info:'Every ending, variant and video in The Vault.',act:()=>{if(meta.state.unlocks.videos===true){meta.setUnlock('videos',null);meta.setUnlock('endings',null);}else meta.setUnlock('videos',true);paint();}},
   {label:()=> 'Lab Video Test: '+(meta.state.unlocks.labVideoTest===true?'On':'Off'),info:'Opens Video Test in Ultratech Labs › Multimedia Center without Developer access.',act:flip('labVideoTest')},
   // Ultimate Ladder levels past Extreme (KIUltimateLadder.LEVELS 6..9): each normally opens by clearing the one before it
   ...[6,7,8,9].map(n=>({label:()=>KIUltimateLadder.LEVELS[n]+' · '+(meta.state.unlocks['ultimateLevel:'+n]===true?'On':'Off'),info:'Opens '+KIUltimateLadder.LEVELS[n]+' in the Ultimate Ladder. Normally earned by clearing the ladder on '+KIUltimateLadder.LEVELS[n-1]+'.',act:flip('ultimateLevel:'+n)})),
   {label:'Lab Unlock Progress',cls:'mi-head',skip:true},
   ...[['red','Red'],['white','White'],['black','Black']].map(([k,label])=>({label:()=>label+' · < '+(meta.labKey(k)?'Yes':'No')+' >',cls:'mi-sub',info:label+' keycard collected. All three open Ultratech Labs.',adjust:keycard(k),act:keycard(k)})));
  if(key==='netplay')items.push(
   {label:'Ultimate Rollback Preview',act:()=>location.assign('/?netplay'),info:'Play a local two-browser match with the Ultimate fight screen.'},
   {label:'Ultimate Netplay Lab',act:()=>window.open('/netplay.html','_blank','noopener'),info:'Run a two-browser rollback test on this PC with simulated connection delay.'});
  if(key==='gameplay')items.push(
   {label:'Tools',info:'Dojo Frame Test, Cosmetic Tracking Editor and Video Test.',act:()=>this.devGameplay('tools')},
   {label:'Experimental',info:'Experimental gameplay switches and costumes.',act:()=>this.devGameplay('experimental')});
  items.push({label:'Back',act:back});
  this.menu=new KIMenu(this.root,'DEV · '+title.toUpperCase(),items,{onCancel:back,subtitle:info,...(key==='unlocks'?{page:4}:{})});this.menu.i=selection;this.menu.paint();}
 // Developer › Gameplay Tools › Tools › 3D Camera: one On / Off row per turning 3D stage (KIStage3DCam, native-test.js)
 devStageCam(selection=0){const paint=()=>this.menu.paint(),back=()=>this.devGameplay('tools',globalThis.KIHolidayCosmetics?3:2);this.menu?.close();
  const items=KIStage3DCam.stages().map(d=>{const flip=()=>{KIStage3DCam.set(d.id,!KIStage3DCam.enabled(d.id));paint();};
   return {label:()=>'KI'+d.game+' '+d.name.replace(/ \(.*\)$/,'')+' · '+(KIStage3DCam.enabled(d.id)?'On':'Off'),info:d.name+' · KI'+d.game+'. Off: the fighters stay on one line and the camera only pans.',adjust:flip,act:flip};});
  items.push({label:'Back',act:back});this.menu=new KIMenu(this.root,'TOOLS · 3D STAGE CAM',items,{onCancel:back});this.menu.i=selection;this.menu.paint();}
 devGameplay(section,selection=0){
  const profile=this.app.arcadeProfile,items=[],paint=()=>this.menu.paint(),back=()=>this.devGroup('gameplay',section==='tools'?0:1);
  this.menu?.close();
  if(section==='tools'){
   items.push(
   {label:()=> 'Dojo Frame Test: '+(profile.state.animationTools?'On':'Off'),info:'The frame-by-frame animation tools in the Training Dojo.',act:()=>{profile.state.animationTools=!profile.state.animationTools;profile.save();paint();}});
  if(globalThis.KIHolidayCosmetics)items.push({label:'Cosmetic Tracking Editor',act:()=>{
   this.releaseTextures();
   this.app.screen=new KICosmeticEditor(this.app,()=>{
    this.app.screen.releaseTextures();
    const menu=this.app.screen=new KIMainMenu(this.app,{preserveMusic:true});
    menu.devGameplay('tools',1);
   });
  }});
   items.push({label:'Video Test',info:'Any KI1 FMV clip or KI2 disk movie.',act:()=>this.videoTest(1,0)});
   if(globalThis.KIStage3DCam)items.push({label:'3D Camera',info:'The turning 3D camera, stage by stage. Off keeps the fighters on one line and the camera only pans.',act:()=>this.devStageCam()});
  }else{
   items.push(
   {label:()=> 'Dojo Hit Resolution: '+(profile.state.hitResolution!==false?'On':'Off'),info:'Shows the Hit Resolution switch in the Training Dojo’s Training Modifiers. Off hides it and hits always land.',act:()=>{profile.state.hitResolution=profile.state.hitResolution===false;profile.save();paint();}},
   {label:()=> 'Projectile Pass-Through: '+(globalThis.KIProjectilePass?.enabled()?'On':'Off'),info:'Experimental. Marks the moves that pass through projectiles in the Command List (the ball “!” and the line listing which shots each one passes), and shows the ball above a fighter’s health bar while an enemy projectile is out: flashing white when one of their moves passes through it, yellow when a move only sometimes does, red when nothing they have can. Off by default.',act:()=>{KIProjectilePass.setEnabled(!KIProjectilePass.enabled());paint();}});
  if(globalThis.KIHolidayCosmetics)items.push({label:()=>'Costumes · '+(globalThis.KIHolidayCosmetics?.enabled()?'On':'Off'),info:'Enables holiday costumes and the X costume prompt on character select. Off by default.',act:()=>{KIHolidayCosmetics.setEnabled(!KIHolidayCosmetics.enabled());this.app.playEffect?.('card4');this.menu.paint();}});
  {const u=()=>this.app.metaProfile.state.unlocks,on=()=>KIShadowEmpowered.open(this.app.metaProfile);
   items.push({label:()=>'Shadow Empowered · '+(on()?'On':'Off'),info:'Character select: Select on a Shadow skin plays that fighter as an empowered shadow boss (the shadow bar, shots and health siphon). Normally earned by defeating hidden Spinal. Not available online.',act:()=>{this.app.metaProfile.setUnlock('shadowEmpowered',!on());this.menu.paint();}});}
  items.push({label:()=> 'Zero-Health Infinites · '+(this.app.zeroHealthCombos?'On':'Off'),info:'Experimental. A fighter at 0 health on either bar can be comboed forever: the full hit meter no longer forces the knockdown. Off by default (the arcade rule: the combo ends when the hit meter fills). Not used online.',act:()=>{this.app.setZeroHealthCombos(!this.app.zeroHealthCombos);this.menu.paint();}});
  items.push({label:()=> 'Air Captures · '+(this.app.airCaptures?'On':'Off'),info:'Experimental Ultimate mechanic. Down + Fierce Punch buffers during an autodouble for a combo launcher. Jump after the launcher and connect a Fierce Kick in midair to return both fighters to standing and continue the combo. Off by default.',act:()=>{this.app.setAirCaptures(!this.app.airCaptures);this.menu.paint();}});
   const toggleJuggles=()=>{profile.state.modifiers.infiniteJuggles=!profile.state.modifiers.infiniteJuggles;profile.save();paint();};
   items.push({label:()=>'Infinite Juggles · '+(profile.state.modifiers.infiniteJuggles?'On':'Off'),adjust:toggleJuggles,act:toggleJuggles});
   // Fighter Shapes and Plain Stage (access.js) only take effect while Developer is unlocked
   if(globalThis.KIAccess){const A=KIAccess,shapes=d=>{const i=A.SHAPES.findIndex(p=>p[0]===A.shapes);A.setShapes(A.SHAPES[(i+d+A.SHAPES.length)%A.SHAPES.length][0]);paint();},plain=()=>{A.setPlainStage(!A.plainStage);paint();};
    items.push({label:()=>'Fighter Shapes · < '+A.SHAPES.find(p=>p[0]===A.shapes)[1]+' >',adjust:shapes,act:()=>shapes(1),info:'For low vision: each fighter as a solid shape, Player 1 dark blue and Player 2 bright red, and every attack as a block coloured by its strength: light blue quick, yellow medium, pink-red fierce, edged in white. Overlay draws them over the fighters; Blocks replaces the fighters with them and darkens the stage. Ultimate fights, Training and the classic arcade games.'},
     {label:()=>'Plain Stage · < '+(A.plainStage?'On':'Off')+' >',adjust:plain,act:plain,info:'Fights on a black background: no stage art, props or weather. Tall yellow lines mark the stage edges and orange lines on the ground mark where a knock-off can happen. In Ultimate fights the turning 3D camera is off, so the fighters stay on one line. Pairs with Fighter Shapes. Ultimate fights, Training and the classic arcade games (there, the stage, its props and the fighter sprites are removed; the arcade HUD and hit effects stay).'});}
  }
  items.push({label:'Back',act:back});
  this.menu=new KIMenu(this.root,'GAMEPLAY · '+(section==='tools'?'TOOLS':'EXPERIMENTAL'),items,{onCancel:back});
  this.menu.i=selection;this.menu.paint();
 }
 // ULTRATECH LABS (the "Create" menu, open to every player): Multimedia Center, the Stage Editor and Character
 // Customization. lab(selection): 0 Multimedia Center, 1 Stage Editor, 2 Character Customization.
 // the select sound plays first (KIMenu.onPick), then: locked, Lab Locked and the keycards shake; open, the blast door
 // (js/ui/lab-door.js) and Lab Unlocked once the lab is on screen. Input waits while the door runs (step: this.door).
 labDoor(){if(this.door)return;if(!this.app.metaProfile.labOpen()){setTimeout(()=>this.app.playEffect?.('Lab Locked'),120);this.labDenied();return;}
  this.door=true;KILabDoor.run(this.app,this.root,{onClosed:()=>this.lab(),onDone:()=>{this.door=false;this.app.playEffect?.('Lab Unlocked');}});}
 leaveLab(){this.app.playEffect?.('BackButton');globalThis.KILabDoor?.clearFog();this.open(3);}   // at UI Sounds' Lab Back volume (50% by default)
 lab(selection=0){this.section='lab';this.menu?.close();const go=make=>()=>{this.releaseTextures();this.app.screen=make();};
  this.menu=new KIMenu(this.root,'ULTRATECH LABS',[
   {label:'Multimedia Center',act:()=>this.labMusic(),info:'Sound and vision. Classic: the Sound Test, the Video Test and Stage Music. Ultimate: UI Music and UI Sounds.'},
   {label:'Stage Editor',act:go(()=>new KIStageEditor(this.app)),info:'Build your own battlegrounds. Custom stages show up on the stage select.'},
   {label:'Character Customization',act:()=>this.labCharacter(),info:'Make a fighter your own: moves, finisher reactions, and new fighters from the Character Importer.'},
   {label:'Back',act:()=>this.leaveLab()}],{cls:'lab-menu',quietBack:true,onCancel:()=>this.leaveLab(),subtitle:'Welcome to the lab. Ultratech’s finest minds built Fulgore here. Now it’s your turn.'});
  this.menu.i=selection;this.menu.paint();}
 // Ultratech Labs › Character Customization: the Move / Animation and Finisher Reaction editors (moved from the lab),
 // the Character Importer (moved from Developer) and the tools still to come. labCharacter(selection): 0 Move /
 // Animation Editor, 1 Finisher Reaction Editor, 2 Palette Studio, 3 Voice & Sound Banks, 4 Character Importer, 5 Create-A-Fighter (dev-only, absent from public releases); the
 // editors and the importer come back here. Anything that can't be used is greyed out and can't be picked.
 labCharacter(selection=0){this.section='lab';this.menu?.close();const go=make=>()=>{this.releaseTextures();this.app.screen=make();},back=()=>this.lab(2);
  // the lab's own editors that take a back callback: back returns to their row here
  const tool=(row,Editor)=>go(()=>new Editor(this.app,()=>{this.app.screen.releaseTextures();const menu=this.app.screen=new KIMainMenu(this.app,{preserveMusic:true});menu.labCharacter(row);}));
  const items=[
   {label:'Move / Animation Editor',disabled:!globalThis.KIHumiliationEditor,act:go(()=>new KIHumiliationEditor(this.app)),info:'Rework a fighter’s moves frame by frame. Ultratech accepts no liability for what you create.'},
   {label:'Finisher Reaction Editor',disabled:!globalThis.KIFinisherReactionEditor,act:go(()=>new KIFinisherReactionEditor(this.app)),info:'Decide how the loser reacts to each finisher.'},
   {label:'Palette Studio',disabled:!globalThis.KIPaletteStudio,act:tool(2,globalThis.KIPaletteStudio),info:'Make Custom 1-6 colours from a fighter’s base colours, and choose or edit their Shadow Skins 1-4.'},
   {label:'Voice & Sound Banks',disabled:!globalThis.KIVoiceBanks,act:tool(3,globalThis.KIVoiceBanks),info:'Give a fighter another fighter’s voice, or your own sound files for any of their voice lines, grunts and hit sounds.'},
   {label:'Character Importer',act:()=>this.customCharacterImporter(),info:'Add a MUGEN fighter, a 3D model or a KI (2013) fighter to Ultimate character select. Needs the game started with Play KI Ultimate.bat.'},
   ...(globalThis.KICharacterCreator?[{label:'Create-A-Fighter',act:tool(5,globalThis.KICharacterCreator),info:'Build a 3D fighter from scratch: sculpt the body and face, mix outfit pieces from other fighters, and pick their moves, taunt, intro and victory pose.'}]:[]),
   {label:'Back',act:back}];
  const m=this.menu=new KIMenu(this.root,'LABS · CHARACTER CUSTOMIZATION',items,{cls:'lab-menu',onCancel:back});m.i=selection;m.paint();
  // the importer needs the game's own local server
  this.importerStatus().then(s=>{if(this.menu===m)this.setMenuDisabled(m,4,!s.server);});}
 // Fighters added (or deleted) while the game runs: every few seconds, compare the custom packs folder with the loaded
 // roster and reload it when they differ. Only while the main menu is up, so no fight or character select loses its
 // fighters; anything added meanwhile is picked up on the way back. Runs until the page closes, once the importer was opened.
 static watchFighters(app){
  if(MainMenu.fighterWatch)return;
  const names=()=>new Map(KIRoster.packs.filter(p=>p.fighter).map(p=>[p.root,p.fighter.name.toUpperCase()]));let seen=null,busy=false;
  const look=async()=>{
   if(busy||!(app.screen instanceof MainMenu))return;busy=true;
   try{const r=await fetch('api/custom-packs',{cache:'no-store'});if(!r.ok)return;const list=JSON.stringify((await r.json()).sort());
    if(list===seen||!(app.screen instanceof MainMenu))return;
    const before=names();await KIRoster.refresh();seen=list;
    const fresh=[...names()].filter(([root])=>!before.has(root)).map(([,name])=>name);
    if(fresh.length)app.toast?.(fresh.length===1?KILang.t('New fighter ready:')+' '+fresh[0]:KILang.t('New fighters ready:')+' '+fresh.join(', '));}
   catch{/* the server is restarting; look again next time */}
   finally{busy=false;}};
  MainMenu.fighterWatch=setInterval(look,3000);addEventListener('focus',look);look();}
 // what the Character Importer can use: server = the game's local server (Play KI Ultimate.bat) answers, converter =
 // it can open the converter window (local, tools/add-fighter.ps1 present). A server from before the GET
 // check answers 403 and still counts: Add a Fighter reports any problem itself.
 async importerStatus(){
  try{const r=await fetch('api/custom-fighter/importer',{headers:{'X-KI-Ultimate':'1'},cache:'no-store'});
   const j=await r.json();return{server:true,converter:j.available??r.status===403};}
  catch{return{server:false,converter:false};}}
 // grey a menu row out (or back in) after the menu was built; the highlight moves off a row that went grey
 setMenuDisabled(m,k,off){const it=m.items[k],row=m.rows[k];if(!it||!row)return;it.disabled=off;row.classList.toggle('disabled',off);row.setAttribute('aria-disabled',String(off));
  if(off&&m.i===k)m.move(1);m.paint();}
 // Ultratech Labs › Multimedia Center: Classic (the arcade boards' own sound and vision: the Sound Test, the Video Test
 // and Stage Music) and Ultimate (Ultimate's menus: UI Music and UI Sounds). labMusic(selection): 0 Classic, 1 Ultimate.
 labMusic(selection=0){this.menu?.close();const back=()=>this.lab(0);
  this.menu=new KIMenu(this.root,'LABS · MULTIMEDIA CENTER',[
   {label:'Classic',info:'The arcade boards’ own sound and vision: the Sound Test, the Video Test and the classic stages’ music.',act:()=>this.labClassic()},
   {label:'Ultimate',info:'Ultimate’s own menus: UI Music and UI Sounds.',act:()=>this.labUltimate()},
   {label:'Back',act:back}],{cls:'lab-menu',onCancel:back});this.menu.i=selection;this.menu.paint();}
 // Multimedia Center › Classic: the Sound Test (moved here from Options › Sound), the Video Test (Developer › Videos too;
 // needs Developer access or the Lab Video Test unlock) and Stage Music. labClassic(selection): 0, 1, 2 as listed.
 labClassic(selection=0){this.menu?.close();const meta=this.app.metaProfile,videos=!meta.state.hideDev||meta.has('labVideoTest');
  const themes=Object.assign(Object.create(KIOptions.prototype),{app:this.app,owner:this,soundBack:()=>this.labClassic(0)}),back=()=>this.labMusic(0);
  this.menu=new KIMenu(this.root,'MULTIMEDIA · CLASSIC',[
   {label:'Sound Test',info:'Every sound in both games, with its waveform.',act:()=>themes.soundTest()},
   {label:'Video Test'+(videos?'':' · Locked'),info:videos?'Play any KI1 FMV clip or KI2 disk movie.':'Locked: Seems the lab has deeper secrets to uncover.',act:()=>{if(videos)this.videoTest(1,0,'lab');else this.app.playEffect?.('Lab Locked');}},
   {label:'Stage Music',info:'Give a classic stage another stage’s theme, in KI1 or KI2.',act:()=>this.stageMusic()},
   {label:'Back',act:back}],{cls:'lab-menu',onCancel:back});this.menu.i=selection;this.menu.paint();}
 // Multimedia Center › Ultimate: UI Music (the themes) and UI Sounds. labUltimate(selection): 0 UI Music, 1 UI Sounds.
 labUltimate(selection=0){this.menu?.close();const back=()=>this.labMusic(1);
  this.menu=new KIMenu(this.root,'MULTIMEDIA · ULTIMATE',[
   {label:'UI Music',info:'The main menu, character select, Ultimate Ladder and Training Dojo themes: the built-in ones or your own files.',act:()=>this.uiMusic()},
   {label:'UI Sounds',info:'The menu and Ultratech Labs sound effects: the built-in ones or your own files.',act:()=>this.uiSounds()},
   {label:'Back',act:back}],{cls:'lab-menu',onCancel:back});this.menu.i=selection;this.menu.paint();}
 // Classic › Stage Music: KI1 / KI2, then one screen per game (stageMusicGame), laid out like the Online pages: the
 // title under the logo, the waveform viewer and description on the right, and on the left a Stage box (Left / Right picks the stage theme: js/data/classic-stage-music.js) and a
 // column of three boxes, Normal, Danger and Ending (the arcade's three parts), each with < the song > (Original,
 // another stage's same part from the same game, or Custom: your file, else the Rift Sanctuary example), Select Custom
 // (a file window; the file is kept in this browser) and Play Selected Music. Y plays / stops.
 // Applies in Classic arcade play and to Ultimate fights on those stages. stageMusic(selection): 0 KI1, 1 KI2, 2 Reset.
 stageMusic(selection=0){this.menu?.close();const M=KIClassicStageMusic,back=()=>{this.uiLeave();this.labClassic(2);};
  const items=[1,2].map(game=>({label:'KI'+game+' Stages',info:'Pick the song each KI'+game+' stage plays: one of the game’s stage themes, or your own file.',act:()=>this.stageMusicGame(game)}));
  items.push({label:'Reset All',info:'Every classic stage plays its own theme again. Your custom files stay kept.',act:()=>{M.reset();this.app.playEffect?.('card4');this.menu.paint();}},{label:'Back',act:back});
  this.menu=new KIMenu(this.root,'CLASSIC · STAGE MUSIC',items,{cls:'lab-menu',onCancel:back});this.menu.i=selection;this.menu.paint();}
 stageMusicGame(game,stage=0,selection=0){this.menu?.close();this.uiStop();const M=KIClassicStageMusic,app=this.app,ui=app.uiAudio,list=M.THEMES[game],root=this.root;
  let at=Math.max(0,Math.min(list.length-1,stage));const cur=()=>list[at];
  const back=()=>{this.uiLeave();this.stageMusic(game-1);};
  const song=(t,v)=>v==='custom'?'Custom':v===t.id?'Original':M.theme(game,v).stages[0];
  const play=kind=>{const t=cur(),v=M.get(game,t.id,kind.key);app.sfxStop();app.stopEffects?.();this.uiPreview=true;this.musicStarted=true;
   if(v==='custom'){app.playCustom(M.source(game,t.id,kind.key));this.uiWaveView?.play(kind.key!=='ending');return;}
   app.sfxReady?.(game).then(p=>{if(this.uiPreview){p?.command(M.theme(game,v).cues[kind.cues[0]]);this.uiWaveView?.play(kind.key!=='ending');}});};
  const what={normal:'fight theme',danger:'low-health theme',ending:'match ending'};
  const pickStage=d=>{at=(at+d+list.length)%list.length;this.uiStop();this.menu.paint();};
  const items=[{label:()=>'< '+M.name(game,cur().id)+' >',cls:'sm-stage',info:'The stage whose music you are setting. Left / Right picks the stage; stages that share a theme in the arcade share it here.',adjust:pickStage,act:()=>pickStage(1)}];
  // a part row's info / wave: which part the highlighted row belongs to
  const partOf=i=>i<1?M.KINDS[0]:M.KINDS[Math.min(2,Math.floor((i-1)/4))];
  for(const kind of M.KINDS){const slot=()=>M.slot(game,cur().id,kind.key),choices=()=>[...list.map(x=>x.id),'custom'];
   const step=d=>{const t=cur(),c=choices(),i=c.indexOf(M.get(game,t.id,kind.key));M.set(game,t.id,kind.key,c[((i<0?0:i)+d+c.length)%c.length]);this.uiStop();this.menu.paint();};
   items.push(
    {label:kind.label,cls:'mi-head sm-head',skip:true},
    {label:()=>'< '+song(cur(),M.get(game,cur().id,kind.key))+' >',cls:'mi-sub',info:()=>'The stage’s '+what[kind.key]+'. Original is its own; or another KI'+game+' stage’s '+kind.label.toLowerCase()+' theme. Custom plays your file (Select Custom), or the Rift Sanctuary example until you pick one.',adjust:step,act:()=>step(1)},
    {label:()=>'Select Custom · '+(ui.name(slot())||M.EXAMPLE.label),cls:'mi-sub',info:'Opens a file window. The file is kept in this browser'+(kind.key==='ending'?' and plays once as the match ends.':' and loops for as long as the '+(kind.key==='normal'?'fight':'low-health')+' music would.'),act:()=>this.uiPicker(async f=>{await ui.pick(slot(),f);M.set(game,cur().id,kind.key,'custom');this.uiStop();this.uiWaveView?.refresh();})},
    {label:'Play Selected Music',cls:'mi-sub',silent:true,info:'Plays the selected song.',act:()=>play(kind)});}
  items.push({label:'Back',act:back});
  const m=this.menu=new KIMenu(root,'STAGE MUSIC · KI'+game,items,{cls:'lab-menu wave-menu stage-music-screen',page:20,groupPageLimit:20,onCancel:back,marquee:true,onPress:this.uiPress(),muted:true});
  // the boxes: Stage, then Normal / Danger / Ending (a header and its three rows each), in one column under the title
  const list_=m.el.querySelector('.mm-list');if(list_){const box=(cls,rows,caption)=>{const b=document.createElement('div');b.className='sm-box '+cls;if(caption){const c=document.createElement('div');c.className='sm-caption';c.textContent=caption;b.append(c);}b.append(...rows);return b;};
   const r=m.rows,stageBox=box('sm-stagebox',[r[0]],'Stage'),parts=document.createElement('div');parts.className='sm-parts';
   M.KINDS.forEach((kind,k)=>parts.append(box('sm-part sm-'+kind.key,r.slice(1+k*4,5+k*4))));
   list_.prepend(stageBox,parts);}
  // the right column against the boxes: the description from the Stage box's top, the viewer under it ending level with
  // the Ending box's bottom (menu units; the root is scaled, so measured sizes are divided back by the scale)
  const fit=()=>{if(this.menu!==m)return;const el=m.el,box=el.querySelector('.mbox'),wave=el.querySelector('.mm-wave'),stageBox=el.querySelector('.sm-stagebox'),parts=el.querySelector('.sm-parts');if(!box||!wave||!stageBox||!parts)return;
   const R=el.getBoundingClientRect(),k=el.offsetWidth/R.width,y=r=>(r-R.top)*k,top=y(stageBox.getBoundingClientRect().top),bottom=y(parts.getBoundingClientRect().bottom),gap=16,waveTop=bottom-wave.offsetHeight;
   el.style.setProperty('--sm-wave-top',waveTop+'px');el.style.setProperty('--sm-info-top',(top-box.offsetTop)+'px');el.style.setProperty('--sm-info-h',Math.max(80,waveTop-gap-top)+'px');};
  requestAnimationFrame(fit);setTimeout(fit,250);setTimeout(fit,800);
  m.i=selection;
  this.uiWave(i=>{const kind=partOf(i),t=cur(),v=M.get(game,t.id,kind.key);
   return v==='custom'?{name:M.source(game,t.id,kind.key),tag:'CUSTOM · '+kind.label,title:ui.name(M.slot(game,t.id,kind.key))||M.EXAMPLE.label}:{tag:'KI'+game+' · '+kind.label,title:M.theme(game,v).stages[0]+' '+kind.label.toLowerCase()+' theme',game,cue:M.theme(game,v).cues[kind.cues[0]]};});
  m.paint();}
 // UI Music / UI Sounds: a page per theme or sound: its title, then < Default / Custom >, Select
 // Custom (a file window; picking a file switches to Custom) and Play. Custom needs a file first. Files are kept in this
 // browser (main.js app.uiAudio). A preview stops the menu theme; leaving UI Music brings the theme back.
 // UI Music / UI Sounds: the Sound Test's waveform panel shows the highlighted page's track (trackFor(row) -> {name: the
 // custom track to draw, tag: header, title}); Play moves a playhead over it. Y stops every sound when one plays, else plays the section (themes, previews and
 // one-shots); the menu theme comes back on leaving the page (uiLeave).
 uiWave(trackFor){const app=this.app,m=this.menu,view=Object.assign(Object.create(KIOptions.prototype),{app,owner:this});let last=null;
  const refresh=()=>{if(this.menu!==m||!m.el.querySelector('.mm-wave'))return;const t=trackFor(m.i)||{},id=(t.name||'')+'|'+(t.cue??'')+'|'+t.title;if(id===last)return;last=id;
   // an arcade track ({game, cue}): the sound board's rendered WAV, drawn like the Sound Test's (its own length and loop)
   if(t.cue!==undefined){app.sfxReady?.(t.game).then(p=>{if(p&&last===id&&this.menu===m)view.drawWave(p,t.game,t.cue.toString(16).padStart(4,'0'),t.title||'',t.tag);});return;}
   view.drawWave({ctx:app.audio(),load:()=>t.name?app.preloadCustom(t.name):Promise.resolve(null)},'ui',t.name||'',t.title||'',t.tag);
   if(!t.name){const p=m.el.querySelector('.mm-wave');if(p){p.querySelector('.mw-key').textContent=t.tag||'----';p.querySelector('.mw-name').textContent=t.title||'';p.querySelector('.mw-len').textContent='';}}};
  const paint=m.paint.bind(m);m.paint=()=>{paint();refresh();};setTimeout(refresh,0);
  this.uiWaveView={play:loop=>{const w=view.wave;if(w&&w.panel.isConnected)w.playing={at:(app.audio()?.currentTime||0)+.05,loop};},stop:()=>{if(view.wave)view.wave.playing=null;},refresh:()=>{last=null;refresh();}};}
 uiStop(){const app=this.app;app.sfxStop();app.stopEffects?.();this.uiPreview=true;this.musicStarted=true;this.uiWaveView?.stop();}
 uiLeave(){if(this.uiPreview){this.uiPreview=false;this.app.sfxStop();this.musicStarted=false;this.musicFallback=false;}}
 // pad Y (the menu word's X bit) plays / stops: something sounding -> stop it all; else play the highlighted section's
 // song or sound (its Play row: the silent row between the section's headers; before the first header, the first one)
 uiPress(){return nw=>{if(!(nw&KIInput.BTN.X))return false;if(this.app.audioBusy?.()){this.uiStop();return true;}
  const m=this.menu,items=m?.items||[],head=k=>!!items[k]?.cls?.includes('mi-head');let top=m?.i??0;while(top>=0&&!head(top))top--;
  for(let k=Math.max(0,top+1);k<items.length&&!(top>=0&&head(k));k++){const it=items[k];if(it.silent&&it.act&&!it.disabled){it.act();m.paint();break;}}
  return true;};}
 uiPicker(done){const input=document.createElement('input');input.type='file';input.accept='audio/*';input.onchange=async()=>{const f=input.files?.[0];if(!f)return;try{await done(f);}catch(e){console.warn('UI audio file not saved',e);}this.menu?.paint();};input.click();}
 // volume: a Volume row (UI Sounds) above Play: Left / Right in 10% steps, 0-150%, kept per sound
 uiSlotRows(key,title,labels,play,playLabel,volume){const ui=this.app.uiAudio,vol=d=>{ui.setGain(key,ui.gain(key)+d*.1);this.menu.paint();},toggle=()=>{if(ui.get(key)==='custom')ui.set(key,'default');else if(ui.name(key))ui.set(key,'custom');this.menu.paint();};
  return [{label:title,cls:'mi-head',skip:true},
   {label:()=> '< '+labels[ui.get(key)==='custom'?1:0]+' >',cls:'mi-sub',info:()=>ui.name(key)?'Left / Right: the built-in '+(labels[0]==='None'?'(no sound)':'one')+' or your file, '+ui.name(key)+'.':'Select Custom picks a file first.',adjust:toggle,act:toggle},
   {label:()=> 'Select Custom'+(ui.name(key)?' · '+ui.name(key):'…'),cls:'mi-sub',info:'Opens a file window. The file is kept in this browser.',act:()=>this.uiPicker(f=>ui.pick(key,f))},
   ...(volume?[{label:()=>{const g=ui.gain(key),n=Math.round(g*10);return 'Volume · '+'■'.repeat(Math.min(n,10))+'□'.repeat(Math.max(0,10-n))+' '+Math.round(g*100)+'%';},cls:'mi-sub',info:'Left / Right: this sound’s volume, wherever it plays. A plays it at that volume.',adjust:vol,act:play}]:[]),
   ...(play?[{label:playLabel,cls:'mi-sub',silent:true,act:play}]:[])];}
 // UI Music is muted like UI Sounds: the theme stops on entry, changing a choice plays nothing, Play Selected
 // Music plays it; the cursor starts, and lands on every page, on Play Selected Music
 uiMusic(selection=3){this.menu?.close();this.uiStop();const app=this.app,ui=app.uiAudio,themes=Object.assign(Object.create(KIOptions.prototype),{app,owner:this});
  const back=()=>{this.uiLeave();this.labUltimate(0);};
  const preview=name=>{app.sfxStop();app.stopEffects?.();this.uiPreview=true;this.musicStarted=true;app.playCustom(name);this.uiWaveView?.play(true);};
  // main menu theme: 'title' (audio/MX_Menu.ogg), 1 / 2 (the arcade themes), 'file' (the player's file, Options' old custom theme)
  const MENU=[['title','Ultimate'],[1,'KI1'],[2,'KI2'],['file','Custom']],menuTheme=d=>{const list=MENU.filter(m=>m[0]!=='file'||app.customThemeName),i=list.findIndex(m=>m[0]===app.menuTheme);app.setMenuTheme(list[((i<0?0:i)+d+list.length)%list.length][0]);this.uiStop();this.menu.paint();};
  // character select theme: 'custom' (audio/MX_Select.ogg, Ultimate), 1 / 2, 'file' (UI Music's 'select' slot); '2013' still works
  const SELECT=[['custom','Ultimate'],[1,'KI1'],[2,'KI2'],['file','Custom']],selectTheme=d=>{const list=SELECT.filter(m=>m[0]!=='file'||ui.name('select')),i=list.findIndex(m=>m[0]===app.selectTheme);app.setSelectTheme(list[((i<0?0:i)+d+list.length)%list.length][0]);this.menu.paint();};
  const name=(list,v)=>(list.find(m=>m[0]===v)||[,v==='2013'?'KI 2013':String(v)])[1];
  const items=[
   {label:'Main Menu Theme',cls:'mi-head',skip:true},
   {label:()=> '< '+name(MENU,app.menuTheme)+' >',cls:'mi-sub',info:'Ultimate is MX_Menu.ogg. Custom needs a file: Select Custom.',adjust:menuTheme,act:()=>menuTheme(1)},
   {label:()=> 'Select Custom'+(app.customThemeName?' · '+app.customThemeName:'…'),cls:'mi-sub',info:'Opens a file window. The file is kept in this browser.',act:()=>this.uiPicker(async f=>{await app.setCustomThemeFile(f);this.uiStop();})},
   {label:'Play Selected Music',cls:'mi-sub',silent:true,info:'Plays the main menu theme from the start.',act:()=>{app.sfxStop();this.uiPreview=false;themes.restartTheme();if(app.menuTheme==='title'||app.menuTheme==='file')this.uiWaveView?.play(true);}},
   {label:'Ultimate Character Select Theme',cls:'mi-head',skip:true},
   {label:()=> '< '+name(SELECT,app.selectTheme||'custom')+' >',cls:'mi-sub',info:'Ultimate is MX_Select.ogg. Custom needs a file: Select Custom.',adjust:selectTheme,act:()=>selectTheme(1)},
   {label:()=> 'Select Custom'+(ui.name('select')?' · '+ui.name('select'):'…'),cls:'mi-sub',info:'Opens a file window. The file is kept in this browser.',act:()=>this.uiPicker(async f=>{await ui.pick('select',f);app.setSelectTheme('file');})},
   // the arcade select themes are DCS commands (select.js MUSIC: KI1 0x0009, KI2 0x178D)
   {label:'Play Selected Music',cls:'mi-sub',silent:true,info:'Plays the character select theme.',act:()=>{const t=app.selectTheme||'custom';if(t===1||t===2){app.sfxStop();this.uiPreview=true;this.musicStarted=true;app.sfxReady(t).then(p=>{if(this.uiPreview)p?.command(t===1?0x0009:0x178D);});}else preview(t==='2013'?'Select2013':t==='file'?'User:select':'Select');}},
   ...this.uiSlotRows('ladder','Ultimate Ladder Theme',['Ultimate','Custom'],()=>preview('UltimateLadder'),'Play Selected Music'),
   ...this.uiSlotRows('training','Training Dojo Theme',['Ultimate','Custom'],()=>preview('Training'),'Play Selected Music'),
   {label:'Back',act:back}];
  this.menu=new KIMenu(this.root,'LABS · UI MUSIC',items,{cls:'lab-menu wave-menu',onCancel:back,marquee:true,breaks:[0,4,8,12],onPress:this.uiPress(),muted:true,pageRow:3});this.menu.i=selection;
  const arcade=(t,what,cue)=>({tag:'KI'+t,title:'KI'+t+' arcade '+what,game:t,cue});   // the board's rendered WAV
  this.uiWave(i=>{const g=i<4?0:i<8?1:i<12?2:3;
   if(g===0){const t=app.menuTheme;return t==='file'?{name:'UserTheme',tag:'CUSTOM',title:app.customThemeName}:t===1||t===2?arcade(t,'theme',t===1?0x0023:0x1771):{name:'Title',tag:'ULTIMATE',title:KI2013Audio.own.Title};}
   if(g===1){const t=app.selectTheme||'custom';return t==='file'?{name:'User:select',tag:'CUSTOM',title:ui.name('select')}:t===1||t===2?arcade(t,'select theme',t===1?0x0009:0x178D):t==='2013'?{name:'Select2013',tag:'KI 2013',title:'KI 2013 select theme'}:{name:'Select',tag:'ULTIMATE',title:KI2013Audio.own.Select};}
   const [slot,file]=g===2?['ladder','UltimateLadder']:['training','Training'];
   return ui.get(slot)==='custom'?{name:'User:'+slot,tag:'CUSTOM',title:ui.name(slot)}:{name:file,tag:'ULTIMATE',title:KI2013Audio.own[file]};});
  this.menu.paint();}
 // UI Sounds is muted like the Sound Test: the menu theme stops while it is open (back on leaving) and the menu makes no
 // sounds of its own; the cursor starts, and lands on every page, on Play Selected Sound
 uiSounds(selection=4){this.menu?.close();this.uiStop();const app=this.app,ui=app.uiAudio,back=()=>{this.uiLeave();this.labUltimate(1);};
  const SLOTS=[['move','Movement Up/Down SFX','MenuFX'],['adjust','Movement Left/Right SFX','card4'],['pick','Make Selection SFX','MenuFX2'],['back','Movement Back SFX',null],
   ['labBack','Movement Back (Lab Only) SFX','BackButton'],['labLocked','Locked Lab SFX','Lab Locked'],['keycard','Keycard Unlock Jingle','keycard acquired'],['labEnter','Entering Lab SFX','Lab Unlocked'],['shadow','Shadow Skin Unlock SFX','Unlock'],['labDoor','Lab Door SFX','Lab Door']];
  const items=SLOTS.flatMap(([key,title,file])=>this.uiSlotRows(key,title,[file?'Default':'None','Custom'],()=>{if(file)app.playEffect(file);else if(app.uiAudio.get(key)==='custom')app.playEffect('User:'+key);else return;this.uiWaveView?.play(false);},'Play Selected Sound',true));
  items.push({label:'Back',act:back});
  this.menu=new KIMenu(this.root,'LABS · UI SOUNDS',items,{cls:'lab-menu wave-menu',onCancel:back,marquee:true,page:5,onPress:this.uiPress(),muted:true,pageRow:4});this.menu.i=selection;
  this.uiWave(i=>{const [key,,file]=SLOTS[Math.min(SLOTS.length-1,Math.floor(i/5))];return ui.get(key)==='custom'?{name:'User:'+key,tag:'CUSTOM',title:ui.name(key)}:file?{name:file,tag:'DEFAULT',title:KI2013Audio.own[file]}:{tag:'NONE',title:'No sound by default'};});
  this.menu.paint();}
 labVideos(){this.videoTest(1,0,'lab');}
 // Arcade Test States > Killer Instinct 1 / 2
 devArcade(game,selection=0){const profile=this.app.arcadeProfile,back=()=>this.devGroup('arcade',game-1);this.menu?.close();
  this.menu=new KIMenu(this.root,'DEV · KILLER INSTINCT '+game,[
   {label:()=> 'Freeplay Earned: '+(profile.game(game).earned?'On':'Off'),act:()=>{profile.set(game,{earned:!profile.game(game).earned});this.menu.paint();}},
   {label:'Win States',act:()=>this.winStates(game)},{label:'Back',act:back}],{onCancel:back,subtitle:'Saved test flags for this game’s Arcade. They drive the real difficulty and Freeplay locks and apply to the next run.'});
  this.menu.i=selection;this.menu.paint();}
 winStates(game){const profile=this.app.arcadeProfile;this.menu.close();this.menu=new KIMenu(this.root,'KI'+game+' · WIN STATES',['medium','hard','extraHard'].map((key,i)=>({label:()=>['Medium','Hard','Extra Hard'][i]+' clear: '+(profile.game(game).wins[key]?'On':'Off'),act:()=>{const wins=profile.game(game).wins;wins[key]=!wins[key];profile.set(game,{wins});this.menu.paint();}})).concat({label:'Back',act:()=>this.devArcade(game,1)}),{onCancel:()=>this.devArcade(game,1),subtitle:'These saved test flags drive the real difficulty and Freeplay locks.'});}
 // Menu theme from Options > Sound (app.menuTheme): MX_Menu.ogg, the player's file, or an arcade theme; a missing
 // custom file falls back to this visit's arcade theme
 startMusic(){
  this.app.titleAmbience?.fadeOut();   // the title screen's ambience (splash.js) gives way to the theme
  const theme=this.app.menuTheme;this.musicStarted=true;
  if((theme==='title'||theme==='file')&&!this.musicFallback&&this.app.playCustom(theme==='file'?'UserTheme':'Title',()=>{this.musicFallback=true;this.musicStarted=false;}))return;
  this.musicFallback=true;const g=theme===1||theme===2?theme:this.game,p=this.app.sfx(g);   // KI1 0x23: the main theme (0x01 is Glacius' stage)
  if(p)p.command(g===1?0x0023:0x1771);else this.musicStarted=false;
 }
 // Video menu info: the selected entry's info text in a panel, toggled by X; hidden when the menu has none
 // X (pad Y) more-info box: the menu's subtitle plus the highlighted item's info / desc (main-menu screens show no
 // description text inline), or the open custom view's info (unlock-list.js).
 infoText(){if(this.recordsView){const v=this.recordsView.info;return typeof v==='function'?v():v||'';}const m=this.menu;if(!m||m.el.classList.contains('easy-reach-stage-menu'))return '';const it=m.items?.[m.i],v=it?.info||it?.desc,t=typeof v==='function'?v():v;
  const subtitle=m.el?.querySelector('.menu-subtitle');
  return [m.subtitle ?? globalThis.KILang?.source(subtitle) ?? subtitle?.textContent,t].filter(Boolean).join('\n\n');}
 // The info box is open by default; X (pad Y) hides / shows it, remembered across visits (localStorage kiu.infoHidden).
 toggleInfo(){this.infoHidden=!this.isInfoHidden();try{localStorage.setItem('kiu.infoHidden',this.infoHidden?'1':'0');}catch{}this.showInfo();}
 isInfoHidden(){if(this.infoHidden===undefined){try{this.infoHidden=localStorage.getItem('kiu.infoHidden')==='1';}catch{this.infoHidden=false;}}return this.infoHidden;}
 // under a submenu's rows the info box must end above the Press X pill and the A / B legend: cap its height there; longer
 // text scrolls with the right stick (step: scrollInfo) or the mouse wheel, and fades at the edge while there is more
 fitInfo(){const box=this.infoBox;box.style.maxHeight='';box.scrollTop=0;box.classList.remove('scrolls');if(box.hidden||!box.closest('.mbox,.mm-deco'))return;const foot=box.closest('.menu')?.querySelector('.mm-foot');
  const limit=Math.min(...[this.infoHint,foot].filter(e=>e&&!e.hidden&&e.offsetParent).map(e=>e.getBoundingClientRect().top))-6;if(!isFinite(limit))return;
  const r=box.getBoundingClientRect();if(r.bottom<=limit||!r.height){box.classList.toggle('scrolls',box.scrollHeight>box.clientHeight+1);this.markInfo();this.placeInfoRS();return;}const unit=box.offsetHeight/r.height;
  box.style.maxHeight=Math.max(60,(limit-r.top)*unit)+'px';box.classList.toggle('scrolls',box.scrollHeight>box.clientHeight+1);this.markInfo();this.placeInfoRS();}
 markInfo(){const b=this.infoBox;b.classList.toggle('more',b.classList.contains('scrolls')&&b.scrollTop+b.clientHeight<b.scrollHeight-2);
  if(this.infoRS){this.infoRS.classList.toggle('at-top',b.scrollTop<2);this.infoRS.classList.toggle('at-end',!b.classList.contains('more'));}}
 // a long info box (one that scrolls) gets ▲ (RS) ▼ down its right edge: the right stick scrolls
 // it; the arrows dim at either end and can be clicked. A sibling laid over the box's right padding, so it doesn't scroll.
 placeInfoRS(){const b=this.infoBox,on=!b.hidden&&b.classList.contains('scrolls');let r=this.infoRS;
  if(!r){r=this.infoRS=document.createElement('div');r.className='info-rs';r.innerHTML='<span role="button" title="Scroll up (right stick)">▲</span><b>RS</b><span role="button" title="Scroll down (right stick)">▼</span>';
   r.children[0].onclick=e=>{e.stopPropagation();b.scrollBy({top:-60});};r.children[2].onclick=e=>{e.stopPropagation();b.scrollBy({top:60});};}
  r.hidden=!on;if(!on)return;if(r.previousElementSibling!==b)b.after(r);
  Object.assign(r.style,{top:b.offsetTop+'px',left:b.offsetLeft+b.offsetWidth-48+'px',height:b.offsetHeight+'px'});this.markInfo();}
 // right stick up / down scrolls a long info box
 scrollInfo(){const b=this.infoBox;if(b.hidden||!b.classList.contains('scrolls'))return;let y=0;for(const gp of this.app.input.pads?.()||[])if(gp&&Math.abs(gp.axes?.[3]||0)>Math.abs(y))y=gp.axes[3];
  if(Math.abs(y)<.3)return;b.scrollTop+=Math.sign(y)*(Math.abs(y)-.3)/.7*16;this.markInfo();}
 // Options › Controls Mapping pad test: Start begins it, the held buttons light up on the controller
 // picture (menu-controller.js light), Start + Select together end it. The menu gets no input meanwhile. Returns true while it has the input.
 padTestStep(pad,prev){const el=this.menu?.el,ctl=el?.querySelector('.mm-controller');if(!ctl){this.padTest=false;return false;}const B=KIInput.BTN,now=pad&~prev;
  if(!this.padTest){if(!(now&B.Start))return false;this.startPadTest();return true;}
  const both=B.Start|B.Select;if((pad&both)===both&&(now&both)){this.padTest=false;ctl.classList.remove('testing');KIMenuController.clear(ctl);this.menu.prev=0xFFFF;return true;}   // held buttons don't reach the menu as new presses
  KIMenuController.light(ctl,this.app.input);return true;}
 startPadTest(){const ctl=this.menu?.el?.querySelector('.mm-controller');if(!ctl)return;this.padTest=true;ctl.classList.add('testing');}
 showInfo(){const t=this.infoText(),show=!!t&&!this.isInfoHidden(),was=this.infoBox.hidden,home=this.infoBox.parentElement;this.infoBox.hidden=!show;
  if(show&&(this.infoSource!==t||was||home!==this.infoHome)){this.infoSource=t;KIMenu.promptCopy(this.infoBox,t);this.infoHome=home;this.fitInfo();}this.placeInfoRS();const label=this.infoHint.querySelector('.ih-label');if(label)label.textContent=this.isInfoHidden()?'for more info':'to hide info';}
 syncInfo(){const has=!this.cheatListener&&!this.optionsUI?.capturing&&!!this.infoText();this.infoHint.hidden=!has;if(!has){this.infoBox.hidden=true;return;}this.showInfo();}
 // Developer code: the unlock trial (js/ui/dev-trial.js). Passing shows Developer Options and plays the ghostly Spinal
 // laugh (KI1 1568, announcer range); failing goes back to the main menu.
 startDevTrial(){this.cheatListener=null;this.cheatWindow?.remove();this.cheatWindow=null;this.menu?.close();this.menu=null;this.infoHint.hidden=true;this.infoBox.hidden=true;
  this.devTrial=new KIDevTrial(this.root,this.app,{onFail:()=>{this.devTrial=null;this.open();},onPass:()=>{this.devTrial=null;this.app.metaProfile.set('hideDev',false);
   this.app.sfxReady(1).then(p=>p?.command(0x1568,'announcer')).catch(()=>{});this.open();}});}
 startShadowPin(hint){
  this.cheatListener=null;this.cheatWindow?.remove();this.cheatWindow=null;
  this.menu?.close();this.infoHint.hidden=true;this.infoBox.hidden=true;
  this.shadowPin=new KIShadowPin(this.root,passed=>{
   this.shadowPin=null;this.menu=null;
   if(passed)this.app.metaProfile.unlock('shadow');
   this.cheatsMenu(passed?1:0);
   if(passed)this.cheatAccepted('shadow',hint);
  });
  this.menu=this.shadowPin.menu;
 }
 // Code entry: a blank box (codes give nothing away) with the exit hint above it. View / Select exits (Start is part of
 // several codes, so it is ordinary code input here).
 cheats(){this.menu?.close();this.cheatListener=new KIMetaProfile.Listener(this.app.metaProfile);this.cheatWindow=document.createElement('div');this.cheatWindow.className='menu cheat-window';this.cheatWindow.innerHTML='<div class="mbox"><div class="cheat-log"></div></div>';this.root.append(this.cheatWindow);
  // the exit hint sits above the box (a CSS ::before, so the box itself stays blank until something is pressed)
  this.cheatLog=this.cheatWindow.querySelector('.cheat-log');this.cheatPrev=null;this.cheatExitArmed=false;}
 cheatAccepted(id,hint,text,duration=2600){
  const labels={
   shadow:'Shadow Skins','endings:1':'All KI1 Endings','endings:2':'All KI2 Endings',
   'boss:1':'Eyedol','boss:2':'Gargos',colors:'Silver and Gold Colors',silver:'Silver Colors',gold:'Gold Colors',
   astralStages:'Astral Boss Stages',riftTimestorm:'Rift Sanctuary Timestorm',
   startingCash:'Extra Cash',supreme:'Supreme',bosses:'Eyedol and Gargos',dadAnnouncerCode:'Dad Fighter Announcer',...KIMetaProfile.MATCH_CHEATS,videos:'All Videos',
  };
  const feedback=KIMetaProfile.FEEDBACK[id],message=text??feedback?.message??(id==='noPunch'?'No punching mode.':(labels[id]||'Cheat')+' Unlocked');
  const sound=feedback?.sound??0x05AD;
  const playback=this.cheatPlayback=(this.cheatPlayback||0)+1;
  const current=()=>!this.released&&this.cheatPlayback===playback;
  if(feedback?.sequence){
   Promise.all(feedback.sequence.map(async([game,cue])=>{
    const player=await this.app.sfxReady(game), buffer=await player?.load(cue.toString(16).padStart(4,'0'));
    return {player,cue,buffer};
   })).then(async clips=>{
    for(const [index,{player,cue,buffer}] of clips.entries()){
     if(!current())return;
     if(buffer&&await player.command(cue,'sfx',false,buffer)&&index<clips.length-1)
      await new Promise(resolve=>setTimeout(resolve,buffer.duration*1000));
    }
   }).catch(()=>{});
  }else if(sound)this.app.sfxReady(1).then(player=>{if(current())player?.command(sound,'sfx');}).catch(()=>{});
  if(feedback?.confetti)globalThis.KIUltimateLadderUI?.confetti(this.root,[0]);
  const toastHost=this.app.toastLayer||this.root;
  toastHost.querySelector('.cheat-unlock-toast')?.remove();
  const toast=document.createElement('div');
  toast.className='cheat-unlock-toast'+(text?' at-top':'');
  toast.setAttribute('role','status');
  toast.textContent=message;
  if(hint){
   const word=document.createElement('div');
   word.className='cheat-word-hint';
   word.textContent=hint;
   toast.append(word);
  }
  toastHost.append(toast);
  setTimeout(()=>toast.remove(),duration);
 }
 // code-entry log in the training readout's glyphs (js/ui/moveicons.js); pad indices as the Listener sees them
 cheatGlyph(button){const icon={4:['P','Q'],2:['P','M'],3:['P','F'],5:['K','Q'],0:['K','M'],1:['K','F']}[button],arrow={12:'U',13:'D',14:'B',15:'F'}[button];
  return icon?KIMoveIcons.button(...icon):arrow?KIMoveIcons.arrow(arrow):'<span class="mi-tag">'+({8:'SELECT',9:'START',10:'L3',11:'R3'}[button]||'B'+button)+'</span>';}
 step(pads){this.t++;const pad=(pads[0]|pads[1])>>>0;
  if(this.computerOff){if(pad&~this.prevPad&&!this.bootTimer)this.setComputerPower(true);this.prevPad=pad;return;}
  if(this.powerHeld){this.prevPad=pad;if(pad)return;this.powerHeld=false;}   // a button still down as the menu comes up is not a menu choice
  if(this.developerRant?.overlay){this.developerRant.step(pad);this.prevPad=pad;return;}
  if(!this.section&&!this.monitorZoom&&!this.door&&!this.cabinets?.busy&&!this.stillPicture&&this.menu?.el.classList.contains('main-top')){
   const rant=this.developerRant??=new KIDeveloperRant(this),match=rant.detect(this.app.input.pads());
   if(match){if(match==='open')rant.open(pad);this.prevPad=pad;return;}
  }else this.developerRant?.controllers.clear();
  if(this.monitorZoom){this.prevPad=pad;return;}
  if((pad&~this.prevPad&KIInput.BTN.Y)&&this.menu?.el.classList.contains('main-top')&&!globalThis.KIClassicSetup){this.prevPad=pad;this.selectBackstory();return;}
if(this.stillPicture){const escape=this.app.input.down.has('Escape'),exit=(pad&~this.stillPrev&(KIInput.BTN.Start|KIInput.BTN.A|KIInput.BTN.B))||(escape&&!this.stillEscape);this.stillPrev=pad;this.stillEscape=escape;if(exit){this.stillPicture.remove();this.stillPicture=null;const back=this.stillBack;this.stillBack=null;back();}return;}if(!this.musicStarted)this.startMusic();if(this.cabinets)this.syncCabinets();if(this.cabinets?.busy||this.root.classList.contains('cabinet-entering')){this.prevPad=pad;return;}if(this.door){this.prevPad=pad;return;}if(this.online?.box&&!this.root.querySelector(':scope > .online-matches-menu, :scope > .online-netplay'))this.online.closeEdit();   // the Online pages were left another way: no stray box
 if(this.online?.box){if(pad&~this.prevPad&(KIInput.BTN.A|KIInput.BTN.Select))this.online.closeEdit();this.prevPad=pad;return;}   // an Online text box (invite link, name, address) is open: the controller's back button closes it; the menu underneath waits
if(this.devTrial){this.devTrial.step();this.prevPad=pad;return;}if(this.shadowPin){this.shadowPin.step(pads);this.prevPad=pad;return;}if(this.cheatListener){const buttons=[];for(const gp of this.app.input.pads())gp.buttons.forEach((b,i)=>{if(b.pressed||b.value>.5)buttons.push(i);});for(const [role,button]of [['R',4],['B',0],['A',1],['L',5],['X',3],['Y',2],['Select',8],['Start',9]])if(this.app.input.keys.some(map=>(map[role]||[]).some(k=>this.app.input.down.has(k))))buttons.push(button);if(this.app.input.down.has('KeyV'))buttons.push(11);if(this.app.input.down.has('KeyC'))buttons.push(10);for(const [role,button]of [['Up',12],['Down',13],['Left',14],['Right',15]])if(!buttons.includes(button)&&this.app.input.keys.some(map=>(map[role]||[]).some(k=>this.app.input.down.has(k))))buttons.push(button);
  // buttons still held from the menu confirm that opened this window are not code input: seed both the log and the Listener with them
  const held=new Set(buttons.filter(b=>b!==8));if(!this.cheatPrev){this.cheatPrev=held;this.cheatListener.prev=new Set(buttons);}for(const b of held)if(!this.cheatPrev.has(b)){this.cheatLog.insertAdjacentHTML('beforeend','<span class="nt-in">'+this.cheatGlyph(b)+'</span>');while(this.cheatLog.children.length>12)this.cheatLog.firstChild.remove();}this.cheatPrev=held;
  const firstCash=this.app.metaProfile.state.unlocks.startingCash===undefined;
  const unlocked=this.cheatListener.feed(buttons.filter(b=>b!==8));if(unlocked){
   if(unlocked==='startingCash'&&firstCash&&this.app.arcadeProfile.state.cash<=5)this.app.arcadeProfile.setCash(10);
   this.cheatExitArmed=false;if(unlocked==='dev'||unlocked==='shadowPin')KIMenu.onMove?.();else this.cheatAccepted(unlocked,this.cheatListener.lastHint);this.cheatWindow.animate([{opacity:.3},{opacity:1}],{duration:250});this.cheatLog.replaceChildren();if(unlocked==='dev')this.startDevTrial();else if(unlocked==='shadowPin')this.startShadowPin(this.cheatListener.lastHint);}const exit=this.app.input.down.has('Escape')||buttons.includes(8);if(exit&&this.cheatListener)this.cheatListener.bald=false;if(!exit)this.cheatExitArmed=true;else if(this.cheatExitArmed&&!unlocked)this.cheatsMenu();this.prevPad=pad;return;}if(pad&~this.prevPad&KIInput.BTN.Y&&!this.optionsUI?.capturing&&!this.infoHint.hidden)this.toggleInfo();if(pad&~this.prevPad&KIInput.BTN.X&&this.menu?.unlockNode&&!this.optionsUI?.capturing)this.toggleUnlocks();this.scrollInfo();if(this.padTestStep(pad,this.prevPad)){this.prevPad=pad;return;}this.prevPad=pad;if(this.recordsView){this.recordsView.step(pads);return;}if(this.optionsUI?.capturing){this.app.input.pollCapture();return;}if(!this.menu){this.records();return;}const B=KIInput.BTN;this.menu.step(this.section==='lab'?pads.map(word=>word&B.Select?(word&~B.Select)|B.B:word):pads);this.syncInfo();}
 // background: KI2's flame wall (boot animation 00, 50 frames of 160 x 120) looping at 20 fps, with music-reactive
 // smoke: soft grey puffs rising off the flames, more / bigger / denser as the music gets louder, a burst on each hit
 // (spectral flux spike). Over it a VHS tracking bar rolls down (its noise lit a little more by the mids) and
 // scanlines. Nothing flashes: no full-screen brightness changes.
 loadBackground(){
  const dir='arcade/art/kinst2/assets/boot/',gl=this.app.gl;this.flame=Array.from({length:50},(_,i)=>dir+'00_anim_'+String(i).padStart(3,'0')+'_160x120.png');
  this.app.tex.preload(this.flame,{concurrency:8}).then(lease=>{if(this.released)lease.release();else this.flameLease=lease;}).catch(()=>{});
  const noise=()=>{const d=new ImageData(320,240);for(let i=0;i<d.data.length;i+=4){const v=Math.random()*255;d.data[i]=d.data[i+1]=d.data[i+2]=v;d.data[i+3]=255;}return gl.texture(d);};
  this.noise=[noise(),noise(),noise()];this.puff=gl.texture(KIFx.glow(128));
  const lines=new ImageData(1,360);for(let y=0;y<360;y++)lines.data[y*4+3]=y%3===2?255:0;this.scan=gl.texture(lines);
  this.levels=new Uint8Array(128);this.energy=0;this.mid=0;this.burst=0;this.smoke=[];this.spawn=0;
 }
 draw(){
  if(this.section==='lab')return;
  if(!this.app.menuVfx||globalThis.KIPerfGuard?.off('menuVfx')){
   const gl=this.app.gl;
   if(this.smoke?.length)this.smoke.length=0;
   gl.begin([1920,1080]);
   gl.rect(240,0,1440,1080,this.matrix?[.005,.02,.012,1]:[.025,.012,.04,1]);
   gl.end();
   return;
  }
  // Online Matches pages: falling code (online-fx.js, a see-through canvas over this) instead of the fire and smoke; the
  // VHS tracking bar and scanlines (the tape look) stay
  if(this.matrix){const gl=this.app.gl;if(!this.flame)this.loadBackground();gl.begin([1920,1080]);gl.rect(240,0,1440,1080,[.005,.02,.012,1]);gl.clip([240,0,1440,1080]);this.drawTape(gl);gl.clip(null);gl.end();return;}
  const gl=this.app.gl;if(!this.flame)this.loadBackground();gl.begin([1920,1080]);gl.rect(240,0,1440,1080,[.025,.012,.04,1]);gl.clip([240,0,1440,1080]);
  const tex=this.app.tex.get(this.flame[Math.floor(this.t/3)%this.flame.length]),L=this.app.musicLevels?.(this.levels),band=(a,b)=>{if(!L)return 0;let s=0;for(let i=a;i<b;i++)s+=L[i];return s/((b-a)*255);};
  // the music response and the smoke move in 60 Hz steps of real time (KIGL.steps), not one per picture, so they run at
  // the same speed on a 60, 144 or 240 Hz display and when the browser draws slowly
  for(let n=KIGL.steps(this.vfxClock||={});n>0;n--){
   this.energy+=(band(1,90)-this.energy)*.08;this.mid+=(band(10,40)-this.mid)*.2;
   // hits: spectral flux (the frame-to-frame rise across the spectrum) well above its recent average
   let flux=0;if(L){const prev=this.prevLevels||=new Uint8Array(L.length);for(let i=1;i<100;i++){const d=L[i]-prev[i];if(d>0)flux+=d;}prev.set(L);flux/=99*255;}
   this.fluxAvg=(this.fluxAvg||0)+(flux-(this.fluxAvg||0))*.05;const hit=flux-this.fluxAvg*1.6-.004;
   if(hit>0)this.burst=Math.min(1,this.burst+hit*12);this.burst*=.92;
   // smoke: spawn rate and size follow the music; each puff rises, drifts, grows and fades in / out
   const R=Math.random,e=this.energy,k=this.burst;this.spawn+=.12+e*1.1+k*2.5;
   while(this.spawn>=1){this.spawn--;this.smoke.push({x:240+R()*1440,y:820+R()*200,vx:(R()-.5)*.6,vy:-(1.2+R()*1.6+e*1.5),size:90+R()*90+e*120,grow:.5+R()*.8,life:0,max:200+R()*160,shade:.34+R()*.2,peak:.2+e*.24+k*.14,phase:R()*6.28});}
   if(this.smoke.length>220)this.smoke.splice(0,this.smoke.length-220);
   for(const p of this.smoke){p.life++;p.x+=p.vx+Math.sin(p.phase+p.life*.03)*.5;p.y+=p.vy;p.vy*=.995;p.size+=p.grow;}
   this.smoke=this.smoke.filter(p=>p.life<p.max);
  }
  // purple flames: the fire video in grey, tinted violet
  if(tex)gl.draw(tex,240,0,1440,1080,{add:false,filter:true,gray:true,tint:[.78,.42,1,1]});
  for(const p of this.smoke){const u=p.life/p.max,a=p.peak*Math.min(1,u*5)*Math.max(0,1-u);
   gl.draw(this.puff,p.x-p.size/2,p.y-p.size/2,p.size,p.size,{add:false,filter:true,tint:[p.shade,p.shade*.95,p.shade*.92,a]});}
  this.drawTape(gl);
  gl.clip(null);gl.end();
 }
 // VHS tracking bar rolling down, a little brighter with the mids (capped: no flashing), and the scanlines
 drawTape(gl){
  const R=Math.random,noise=this.noise?.[this.t%this.noise.length],bar=(this.t*4)%1400-160;
  if(noise)gl.draw(noise,240,bar,1440,70+(this.mid||0)*80,{add:true,sx:R()*120,sy:R()*200,sw:200,sh:20,tint:[1,1,1,Math.min(.22,.07+(this.mid||0)*.25)]});
  if(this.scan)gl.draw(this.scan,240,0,1440,1080,{add:false,tint:[0,0,0,.28]});
 }
 // KI2 select-screen fighter art from the boot disk (ki-arcade/out/art/kinst2/assets/boot groups 51..71, 10 frames each),
 // packed per fighter into img/ki2-select/<group>.png sheets (frames registered on the planted feet so the fighter stands in
 // place; transparent gutters so scaled frames do not bleed): [group, cell w, h]. Built by tools/ki2-select-sheets.py.
 // KI1 select-screen turntables (ki-arcade/out/art/kinst/assets/hud_boot groups, 20 frames = one turn), packed by
 // tools/ki1-select-sheets.py: [group, cell w, h, frames, roster id]. Only the KI1-only fighters with dossier files.
 static KI1_SELECT=[[27,117,174,20,'ki1_thunder'],[33,120,157,20,'ki1_cinder'],[37,160,144,20,'ki1_riptor'],[43,180,168,20,'ki1_eyedol']];
 static KI2_SELECT=[[51,145,210],[53,132,200],[55,98,197],[57,132,198],[59,119,202],[61,123,215],[63,128,192],[65,132,192],[67,117,172],[69,118,195],[71,136,207]];
 static decorate(el,mm){
  // round ring menus (the top menu, Play) keep the main menu look: no section backdrop
  // the info box (shown with X) sits under the rows of a boxed submenu, elsewhere at the bottom of the screen
  if(mm?.infoBox&&mm.infoBox.parentElement!==mm.root)mm.root.appendChild(mm.infoBox);
  if(mm?.menu?.el===el)MainMenu.addControls(el,mm);
  if(el.matches('.main-options,.records-view,.unlock-list,.cheat-window,.menu-grid,.backstory')||el.querySelector('.mm-art'))return;
  // one fighter from the KI2 breathing poses and the KI1 turntables together
  // Ultratech Labs (cls lab-menu): always Fulgore, with the lab's own file, in the teal lab theme (css)
  const labMenu=el.classList.contains('lab-menu');
  const n=MainMenu.KI2_SELECT.length,who=labMenu?0:Math.floor(Math.random()*(n+MainMenu.KI1_SELECT.length)),ki1=who>=n?MainMenu.KI1_SELECT[who-n]:null;
  const [group,w,h]=ki1||MainMenu.KI2_SELECT[who],frames=ki1?ki1[3]:10,url='url("img/'+(ki1?'ki1':'ki2')+'-select/'+group+'.png")';
  el.classList.add('mm-sub');const box=el.querySelector('.mbox'),title=box?.querySelector('.mt');
  if(box&&mm?.infoBox)box.appendChild(mm.infoBox);
  const side=document.createElement('div');side.className='mm-art';side.innerHTML='<div class="mm-ring"></div><div class="mm-pic"></div>';
  // shrink: Riptor's wide turntable drew him too big (18% smaller), and a little higher (lift, px)
  const riptor=ki1?.[4]==='ki1_riptor',shrink=riptor?.82:1,lift=riptor?150:0,full=ki1?780:860;
  const pic=side.querySelector('.mm-pic'),tall=Math.round(full*shrink),wide=Math.round(tall*w/h);Object.assign(pic.style,{backgroundImage:url,width:wide+'px',height:tall+'px',marginLeft:-wide/2+'px',marginTop:full-tall-lift+'px',backgroundSize:frames*100+'% 100%'});
  // KI1: the select screen's full turn, looping (KI2 poses breathe back and forth)
  if(ki1){pic.classList.add('ki1');pic.style.animation='mm-in .35s ease-out, mm-frames 2.4s steps('+frames+',jump-none) infinite';}
  el.prepend(side);
  // floating Ultratech dossier cards about that fighter (menu-dossier.js)
  // Options › Controls Mapping: the preset's controller with button callouts instead of the fighter and dossier (menu-controller.js)
  const pad=el.classList.contains('controls-menu')&&mm?.app?.input&&globalThis.KIMenuController?KIMenuController.build(mm.app.input):null;
  if(pad){pic.remove();side.querySelector('.mm-ring')?.remove();side.appendChild(pad);}
  // Options › Sound Test: the clip's waveform panel instead (drawn by options.js drawWave)
  const wave=el.classList.contains('sound-test-menu')||el.classList.contains('wave-menu');   // wave-menu: Ultratech Labs › UI Music / UI Sounds
  const legend=el.classList.contains('wave-menu')?'<span>'+KIInput.prompt('a','name')+' select</span><span>'+KIInput.prompt('y','name')+' play / stop</span><span>'+KIMenu.trigger('LT')+' '+KIMenu.trigger('RT')+' <span>Page</span></span>':'<span>'+KIInput.prompt('a','name')+' play</span><span>'+KIInput.prompt('y','name')+' play / stop</span><span class="mw-dev">'+KIInput.prompt('start','name')+' export names</span>';
  if(wave){pic.remove();side.querySelector('.mm-ring')?.remove();side.insertAdjacentHTML('beforeend','<div class="mm-wave"><div class="mw-head"><b class="mw-key"></b><span class="mw-name"></span><span class="mw-len"></span></div><canvas width="560" height="260"></canvas>'+(el.classList.contains('sound-test-menu')?'<div class="mw-vol"><b role="button" data-d="-1" title="Volume down (LT)">'+KIMenu.trigger('LT')+'</b><span class="mw-label">Volume</span><span class="mw-bar"></span><b role="button" data-d="1" title="Volume up (RT)">'+KIMenu.trigger('RT')+'</b></div>':'')+'<div class="mw-foot">'+legend+'</div><div class="mw-note"></div></div>');}   // no ring, spinner or Ultratech emblem behind the controller
  // Video Test: the clip's first frame instead (filled by videoTest)
  const thumb=el.classList.contains('video-test-menu');
  if(thumb){pic.remove();side.querySelector('.mm-ring')?.remove();side.insertAdjacentHTML('beforeend','<div class="mm-wave mm-thumb"><div class="mw-head"><b class="mw-key"></b><span class="mw-name"></span></div><div class="mt-frame"><img alt="" hidden></div><div class="mw-foot"><span>A play</span><span>Start exits a video</span></div></div>');}
  const impact=el.classList.contains('impact-preview-menu')&&el.querySelector(':scope > .impact-preview');
  if(impact){side.replaceChildren(impact);}
  // Options › Sound: a waveform picture (it shows no sound) instead of the dossier; the info box sits under it
  const deco=el.classList.contains('sound-menu');
  if(deco){pic.remove();side.querySelector('.mm-ring')?.remove();const panel=document.createElement('div');panel.className='mm-wave mm-deco';panel.innerHTML='<canvas width="560" height="220"></canvas>';side.appendChild(panel);
   if(mm?.infoBox)panel.appendChild(mm.infoBox);setTimeout(()=>MainMenu.drawDecoWave(panel.querySelector('canvas')),0);}
  // Online Matches pages: no fighter or dossier; the menu takes the left side and the info box gets the right side
  // as a full panel (the menu needs no pages then: online-matches.js opens these menus with a taller page)
  const online=el.matches('.online-matches-menu,.online-netplay');
  if(online){pic.remove();side.querySelector('.mm-ring')?.remove();el.classList.add('mm-online');const panel=document.createElement('div');panel.className='mm-wave mm-deco mm-online-info';side.appendChild(panel);
   if(mm?.infoBox)panel.appendChild(mm.infoBox);globalThis.KIOnlineFX?.enter(mm,el);}   // falling code + teleport-in (online-fx.js)
  // Developer pages: Ultratech's unfinished Project ARIA as a turning green wireframe (wire-model.js), with
  // its build progress, instead of a fighter and dossier. 17%: in the mid-90s she is a long way from finished.
  const aria=!labMenu&&mm?.section==='dev'&&!(pad||wave||thumb||deco||online||impact)&&globalThis.KIWireModel;
  if(aria){pic.remove();const box=document.createElement('div');box.className='mm-aria';
   box.innerHTML='<canvas></canvas><div class="ar-card"><div class="ar-k">ULTRATECH · CLASSIFIED PROTOTYPE</div><div class="ar-name">PROJECT ARIA</div><div class="ar-bar"><i style="width:17%"></i></div><div class="ar-pct">17% COMPLETE</div></div>';
   side.appendChild(box);KIWireModel.mount(box.querySelector('canvas'),'img/aria-wire.bin');}
  const file=labMenu||mm?.section==='lab'||pad||wave||thumb||deco||online||aria||impact?null:globalThis.KIMenuDossier?.build(ki1?ki1[4]:who);
  // each top-level section draws its own coloured blueprint backdrop (css .sec-*): play, options, vault, lab, dev.
  // this.section is set by the section's entry (play / bonus / developerOptions / lab, the OPTIONS row) and cleared by open()
  const sec=labMenu?'lab':mm?.section;if(sec){el.classList.add('sec','sec-'+sec);if(sec==='dev'&&mm?.app?.reduceFlashing)el.classList.add('steady');const bg=document.createElement('div');bg.className='sec-bg';el.prepend(bg);}if(file){side.appendChild(file);KIMenuDossier.fit(file);}
  // timestream anomalies (Cinder; Tusk, Kim Wu and Maya alive centuries late): red / cyan ghost copies of the fighter that
  // tear sideways now and then, and jittery file cards. Reduce Flashing keeps a faint, still colour split instead.
  if(file?.classList.contains('anomaly')){side.classList.add('anomaly');if(mm?.app?.reduceFlashing)side.classList.add('steady');
   const frames=ki1?'mm-frames 2.4s steps('+ki1[3]+',jump-none) infinite':'mm-frames 2.6s steps(10,jump-none) infinite alternate';
   for(const [tone,delay] of [['red','0s'],['cyan','.13s']]){const g=pic.cloneNode();g.classList.add('mm-ghost',tone);g.style.animation=frames+', mm-tear-'+tone+' 3.7s steps(1) '+delay+' infinite';side.insertBefore(g,pic);}}
  // Ultratech scan (menu-scan.js): every dossier fighter is now and then wiped over by a light blue wireframe
  if(file&&globalThis.KIMenuScan)KIMenuScan.attach(pic,'img/'+(ki1?'ki1':'ki2')+'-select/'+group+'.png',frames);
  // title bar: the same fighter's head, frame 0 scaled up
  if(title){const len=title.textContent.length;if(len>13)title.style.fontSize=Math.max(30,Math.round(64*13/len))+'px';}
 }
 static addControls(el,mm){
  if(el.querySelector('.mm-foot'))return;
  const foot=document.createElement('div');
  foot.className='mm-foot';
  const select=document.createElement('button');
  select.type='button';
  select.innerHTML=KIInput.prompt('a','footer')+'SELECT';
  select.onclick=()=>{if(mm.menu?.el===el)mm.menu.choose();};
  foot.appendChild(select);
  if(el.classList.contains('main-top')&&!globalThis.KIClassicSetup){
   const story=document.createElement('button');
   story.type='button';story.innerHTML=KIInput.prompt('x','footer')+'BACKSTORY';
   story.onclick=()=>mm.selectBackstory();foot.appendChild(story);
  }
  if(mm.menu.onCancel){
   const back=document.createElement('button');
   back.type='button';
   back.innerHTML=KIInput.prompt('b','footer')+'BACK';
   back.onclick=()=>{if(mm.menu?.el===el)mm.menu.cancel();};
   foot.appendChild(back);
  }
  el.appendChild(foot);
 }

 releaseTextures(){clearTimeout(this.bootTimer);this.bootTimer=null;clearTimeout(this.quitTimer);this.quitTimer=null;this.developerRant?.close();if(this.section==='lab')globalThis.KILabDoor?.clearFog();this.monitorZoom?.cancel();this.monitorZoom=null;this.released=true;this.devTrial?.dispose();this.devTrial=null;this.shadowPin?.dispose();this.shadowPin=null;this.menu?.close();this.flameLease?.release();this.flameLease=null;for(const t of [...(this.noise||[]),this.scan,this.puff])if(t)this.app.gl.free(t);this.noise=this.scan=this.puff=null;}
}
// Fighter shown by each ending slot (KI1 8803DB7C[slot - 1], KI2 movie slot - 1 + 15). Slots follow the games'
// selection order, not the roster type: verified by the user against every clip.
// Classic Ladder boss codes, revealed in Bonus > Cheats once earned (docs/unlocks.xlsx rows 13 / 78).
// Developer menu groups: [key, title, what's inside]
MainMenu.DEV_GROUPS=[
 ['arcade','Arcade Test States','Saved Freeplay and win-state flags for the KI1 / KI2 Arcade. They drive the real difficulty and Freeplay locks and apply to the next run.'],
 ['unlocks','Unlocks','Turn on everything the player would normally earn.'],
 ['gameplay','Gameplay Tools','Tools and experimental gameplay settings.'],
 ['netplay','Netplay Tools','Local rollback testing and simulated network conditions.']];
MainMenu.CHEAT_INFO=Object.freeze({
 silver:'Makes the silver costumes available in fighter select.',
 gold:'Makes the gold costumes available in fighter select.',
 shadow:'A dark night is upon us and the shadows will fall.',
 supreme:'Why is it called Ultimate? Because supreme sounds like some sort of fast food item. Here, have a sandwich.',
 endings:'Opens every KI1 and KI2 ending in the Vault.',
 'endings:1':'Opens every KI1 ending in the Vault.',
 'endings:2':'Opens every KI2 ending and its variants in the Vault.',
 videos:'Opens the Vault’s video galleries, including endings, bios, VS poses and victory videos.',
 bosses:'Makes Eyedol and Gargos selectable in Ultimate fights.',
 easyCombos:'Chain attack buttons, auto-doubles, manuals and linkers in any order during a combo. The combo can still be broken.',
 noPunch:"You carved the band's name into your arms too many times and can't use them for fighting.",
 noBlock:'Disables guarding for both fighters in Ultimate fights.',
 projectileChip:'Projectiles burst on contact. An unguarded hit deals normal block chip damage without stun or knockback. A guarded hit deals zero damage.',
 autoRally:'A fighter in Danger revives automatically if the timer expires before the opponent lands a hit.',
 hyperSpeed:'Runs Ultimate fights at 1.5× speed.',
 noJump:'Disables jumping for both fighters in Ultimate fights.',
 iceFloor:'Tap Left or Right to keep sliding in that direction until you tap the opposite direction or reach a stage wall.',
 bubbleDamage:'Combos of four hits or more apply their damage all at once when they end. Shorter combos and sweeps deal zero damage. A combo breaker wipes the stored damage.',
 bloodGrayscale:'Renders the fight in grayscale and preserves the red in blood effects.',
});
// Cheat hints (Vault › Cheat Menu › Unlocked Cheats): what each hint word means, for players who don't read English. The
// hint words themselves stay in English everywhere (they are the codes); these lines are translated (strings-cheats.js).
MainMenu.CHEAT_HINT_MEANING=Object.freeze({
 silver:'Someone with a lot of money is “ballin’”: a BALLA, or baller. RARE is the British studio that created Killer Instinct, and START is the Start button.',
 gold:'Someone with a lot of money is “ballin’”: a BALLA, or baller, and gold costumes show it.',
 shadow:'BATSY is a nickname for Batman, the Dark Knight, who hides in the shadows.',
 supreme:'The Konami Code is the most famous cheat code in video games, first used in Konami’s games in the 1980s.',
 'endings:2':'BARRAL is a classic code from Donkey Kong Country, another game by Rare, the studio behind Killer Instinct.',
 videos:'STRESS: unlocking every little video yourself is stressful, so this cheat does it for you.',
 bosses:'BAD BAD BULLY: the two bosses, Eyedol and Gargos, are the biggest bullies in the game.',
 dadAnnouncerCode:'DADDY is another word for dad, as in Dad Fighter.',
 startingCash:'ALLY means a friend who is on your side; this one lends you money.',
 allKeycards:'ULTRA, as in Ultratech, the company behind Ultratech Labs.',
 astralStages:'ASTRAL means of the stars or of the spirit world.',
 riftTimestorm:'An ALTAR is the sacred table at the heart of a sanctuary, like the Rift Sanctuary.',
 easyCombos:'REALLY REALLY, as in really, really easy combos.',
 noBlock:'A BARFLY is someone who spends their nights drinking in bars: the kind of brawler who never guards.',
 noPunch:'SLAYR is the name of the metal band Slayer, written without the E.',
 projectileChip:'BURLY means big, strong and heavily built.',
 autoRally:'To RALLY means to recover and fight back.',
 hyperSpeed:'BARRY is Barry Allen, the superhero The Flash; BLURRY is how you look moving that fast.',
 noJump:'TAR is thick, sticky black goo: your feet are stuck to the ground.',
 iceFloor:'LARD is slippery cooking fat.',
 bubbleDamage:'BUBBAL and BUBBL3 are playful spellings of “bubble”.',
 bloodGrayscale:'ART, as in an old black-and-white art film.',
});
// What the cheat does, where its description is only a joke
MainMenu.CHEAT_EFFECT=Object.freeze({
 supreme:'Effect: a sandwich icon marks the selected row in every menu.',
 shadow:'Effect: makes the Shadow skins available in fighter select.',
 noPunch:'Effect: punch buttons do nothing for both fighters in Ultimate fights; only kicks work.',
});
MainMenu.BOSS_CODES={1:'Play as Eyedol (Boss). Select Cinder on the character select screen. On the versus screen, hold Right on the joystick and press Quick Punch, Medium Punch, Fierce Punch, Quick Kick, Medium Kick, Fierce Kick. The announcer roars “Eyedol!” and you play as the boss for that match.',
 2:'Play as Gargos (Boss). On the character select wheel, hold Up, then press Fierce Punch, Medium Punch, Medium Kick, Fierce Kick, Medium Punch, Quick Punch, Quick Kick, Medium Kick. A sound confirms the code and Gargos becomes selectable on the wheel.'};
MainMenu.ENDING_NAMES={1:['TJ Combo','Jago','Chief Thunder','Glacius','Orchid','Cinder','Sabrewulf','Riptor','Spinal','Fulgore','Eyedol'],
 2:['Fulgore','TJ Combo','Orchid','Jago','Glacius','Tusk','Spinal','Kim Wu','Sabrewulf','Maya','Gargos']};
// Ladder flags (887F5740[n]) each KI2 slot's story graph 88037DC0[slot - 1] branches on (leaf nodes read flag 0 but ignore it).
// What sets each flag (match end 8800B444, copied 887FEA68 -> 887F5740 before the ending):
// 0..10: the CPU opponent of type n+1 was beaten with 887F56FF nonzero (2 Ultra, 3 ring-out, 4/5 finisher);
// 13..18: table 8800B4C0, a (flag, prop counter 887FEA18) pair per stage. The arcade indexed it by stage, not
// stage*2, so these were unreachable; Ultimate's ladder reads it as laid out (boot.js recoverStageFlags). 19 had no source; Ultimate sets it when Kim Wu's Dojo shrine is destroyed (native-shrine-ki2.js).
// Meanings from the unused ending screens (The Cutting Room Floor).
// [set, clear] wording for each flag, Title Case; rivals 0..10 by KI2 type n+1
// How each flag state comes about on the KI2 Classic Ladder (stage events need the win on that stage; counts are
// "at least"). Rivals: a finisher of any kind when you beat them.
MainMenu.flagHow=(f,on)=>{
 if(f<=10)return on?'finish them when you beat them on the ladder (No Mercy, Ultimate Combo, Ultra or Knock-Off).':'beat them on the ladder without a finisher.';
 const how={13:['On Fulgore’s Ultratech Museum, break the exhibits at least 3 times, then win there.','Leave the Ultratech Museum exhibits (fewer than 3 breaks) or win elsewhere.'],
  14:['On Spinal’s Ship, smash both cargo crates, then win there.','Leave at least one Ship crate whole.'],
  15:['On Tusk’s Stonehenge, fully break one of the standing stones (5 hits), then win there.','Leave the Stonehenge stones standing.'],
  16:['On Sabrewulf’s Castle, knock the wall down, then win there.','Leave the Castle wall standing.'],
  17:['On Glacius’s Crash Site, hit the hanging piece of the ship on the right 10 times, then win there.','Do not hit the Crash Site’s hanging ship piece 10 times.'],
  18:['On Maya’s Jungle, destroy all three totems (9 hits in all), then win there.','Leave at least one Jungle totem standing.'],
  19:['On Kim Wu’s Dojo, let the dragon shrine be destroyed (3 knockdowns into it), then win there.','On Kim Wu’s Dojo, keep the dragon shrine from being destroyed and win there.']}[f];
 return how?how[on?0:1]:'';
};
MainMenu.KI2_FLAG_STATES={...Object.fromEntries(['Jago','TJ Combo','Spinal','Tusk','Glacius','Fulgore','Kim Wu','Sabrewulf','Orchid','Maya','Gargos'].map((n,i)=>[i,[n+' Finished',n+' Alive']])),
 13:['Museum Destroyed','Museum Intact'],14:['Gold Found','Gold Not Found'],15:['Artifact Found','Artifact Not Found'],16:['Castle Wall Broken','Castle Wall Intact'],
 17:['Cure Found','Cure Not Found'],18:['Totems Destroyed','Totems Standing'],19:['Shrine Desecrated','Shrine Protected']};
// KI2 disk movies 0..30 (user-identified in the Video Test). The per-fighter clips are victory poses.
MainMenu.KI2_VICTORY=[['Fulgore',0],['TJ Combo',14],['Orchid',2],['Orchid (Alternate)',{movie:2,file:2}],['Jago',3],['Glacius',4],['Tusk',5],['Spinal',6],['Kim Wu',7],['Sabrewulf',8],['Maya',9],['Gargos',10]];
MainMenu.KI2_ATTRACT=[['TJ Combo Attract',1],['KI2 Logo Attract',11],['Nintendo Logo',12],['Rareware Logo',13],['Presents',26],['Rareware Glow',28],['Nintendo Glow',29]];
MainMenu.KI2_MOVIES=Object.assign({},...MainMenu.KI2_VICTORY.filter(([,m])=>typeof m==='number').map(([n,m])=>({[m]:n+' · Victory Pose'})),...MainMenu.KI2_ATTRACT.map(([n,m])=>({[m]:n})),{27:'Gargos Death',30:'Orchid · Victory Pose (alternate, unused clip 2)'});
// movie table 8803B7F4 holds movies 0..29; entry 30 is story text. Test slot 30 plays the unreferenced disk clip 2.
MainMenu.KI2_ALT={30:{movie:2,file:2}};
MainMenu.KI2_FLAGS=KIMetaProfile.KI2_FLAGS;
// KI1 FMV clips 0..98 (directory 8803DC18), named by the user from the Movie Test.
MainMenu.KI1_CLIPS=(()=>{const order=['TJ Combo','Jago','Thunder','Glacius','Orchid','Cinder','Sabrewulf','Riptor','Spinal','Fulgore','Eyedol'],bios=['TJ Combo','Fulgore','Glacius','Jago','Cinder','Orchid','Riptor','Spinal','Thunder','Sabrewulf'],c=[];
 order.forEach((n,i)=>{c[i]=n+' · Victory';c[11+i]=n+' · VS';});bios.forEach((n,i)=>{c[22+i]=n+' · Bio (full, with text)';c[87+i]=n+' · Bio (video only)';});
 for(let i=0;i<3;i++){c[32+i]='Eyedol · Death A (Bridge) '+(i+1)+'/3';c[35+i]='Eyedol · Death B (Colosseum) '+(i+1)+'/3';}
 for(let s=0;s<11;s++){const list=[[38,39,40],[50,51,52],[63,64],[47,48,49],[57,58],[53,54,55,56],[65,66],[59,60],[61,62],[41,42,43,44,45,46],[68,69,70]][s];list.forEach((clip,i)=>{c[clip]=order[s]+' · Ending '+(i+1)+'/'+list.length;});}
 c[61]+=' (ends mid director audio)';c[67]='Sabrewulf · Ending, unused alternate (stays human)';
 Object.assign(c,{71:'KI Logo',72:'KI Logo word slide',73:'KI Logo glow large',74:'KI Logo glow ending',75:'Thriller Instinct (unused, single frame)',76:'Nintendo Presents',77:'Rareware logo spin',78:'FBI: Winners Don’t Use Drugs',79:'G.R.E.A.T.',80:'US-EPA Recycle',81:'Licensing (startup, music)',82:'Midway',83:'Ultra 64 promo',84:'KI Logo (music)',85:'KI Logo (no music)',86:'Nintendo Rare licensing',97:'Licensing',98:'KI Logo landed (music)'});
 return c;})();
// Options › Sound's waveform picture: a made-up mirrored waveform in the section's colours (a fixed seed: the same each time)
MainMenu.drawDecoWave=canvas=>{if(!canvas?.isConnected)return;const ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height,css=getComputedStyle(canvas),hi=(css.getPropertyValue('--hi')||'246,220,140').trim(),a=(css.getPropertyValue('--a')||'180,140,255').trim();
 let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;ctx.clearRect(0,0,W,H);
 ctx.strokeStyle='rgba('+a+',.25)';ctx.beginPath();ctx.moveTo(0,H/2+.5);ctx.lineTo(W,H/2+.5);ctx.stroke();
 const g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,'rgba('+hi+',.95)');g.addColorStop(.5,'rgba('+a+',.9)');g.addColorStop(1,'rgba('+hi+',.95)');ctx.fillStyle=g;
 for(let x=0;x<W;x+=3){const t=x/W,env=.25+.75*Math.abs(Math.sin(t*Math.PI*3.2+.6))*(.55+.45*Math.sin(t*Math.PI)),h=Math.max(1,env*(.35+.65*rnd())*H*.46);ctx.fillRect(x,H/2-h,2,h*2);}};
MainMenu.QUIT_MS=10000;   // powered off this long: the game quits
MainMenu.BOOT_MS=5600;   // the ULTRA-OS boot screen (css computer-os runs the same length)
globalThis.KIMainMenu=MainMenu;
})();
