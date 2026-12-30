(function(){
'use strict';
const FINISH_ACTIONS=[['Ultimate','Easy Finisher · Ultimate'],['Ultra','Easy Finisher · Ultra'],['Humiliation','Easy Finisher · Humiliation'],['NoMercy1','Easy Finisher · No Mercy 1'],['NoMercy2','Easy Finisher · No Mercy 2'],['NoMercy3','Easy Finisher · No Mercy 3']];
const ACTIONS=[['Up','Up'],['Down','Down'],['Left','Left'],['Right','Right'],['R','Quick / Light Punch'],['Y','Medium Punch'],['X','Fierce / Heavy Punch'],['L','Quick / Light Kick'],['B','Medium Kick'],['A','Fierce / Heavy Kick'],['Start','Pause / Menu'],['Select','Select / View · Arcade Start'],['Taunt','Taunt (Ultimate)']];
const arrows=v=>'< '+v+' >';
const ACCESS_CATEGORIES=['Sight','Sound','Input'];
const SMOOTHING=['Off','Surface Smooth','Soft','Edge Smooth'];
const CONTRAST=[['normal','Normal',1],['high','High',1.2],['higher','Higher',1.4]];
// Picture: brightness and contrast as a CSS filter on #stage (canvas and UI alike). Defaults are the Arcade style:
// high contrast, a little brightness, CRT mask + scanlines (main.js). Modern: normal contrast, no boost, no overlay.
const contrastLevel=()=>{let v;try{v=localStorage.getItem('kiu.contrast');}catch{}return CONTRAST.some(c=>c[0]===v)?v:'high';};
const BRIGHTNESS={min:.7,max:1.5,step:.05,def:1.1};
const brightnessLevel=()=>{let v=NaN;try{v=parseFloat(localStorage.getItem('kiu.brightness'));}catch{}return Number.isFinite(v)?Math.min(BRIGHTNESS.max,Math.max(BRIGHTNESS.min,v)):BRIGHTNESS.def;};
function applyContrast(){const c=CONTRAST.find(c=>c[0]===contrastLevel()),b=brightnessLevel(),stage=document.getElementById('stage');if(!stage)return;const f=[];const cb=globalThis.KIAccess?.colorFilter();if(cb)f.push(cb);if(b!==1)f.push('brightness('+b+')');if(c[2]!==1)f.push('contrast('+c[2]+') saturate('+(1+(c[2]-1)/2)+')');stage.style.filter=f.join(' ');}
function setContrast(v){try{localStorage.setItem('kiu.contrast',v);}catch{}applyContrast();}
function setBrightness(v){v=Math.round(Math.min(BRIGHTNESS.max,Math.max(BRIGHTNESS.min,v))*100)/100;try{localStorage.setItem('kiu.brightness',String(v));}catch{}applyContrast();}
// frame: the cabinet bezel (Arcade Frame), part of the Arcade style
const DISPLAY_STYLES={arcade:{label:'Arcade',contrast:'high',brightness:BRIGHTNESS.def,overlay:'crt',frame:true},modern:{label:'Modern',contrast:'normal',brightness:1,overlay:'off',frame:false}};
const displayStyle=app=>Object.keys(DISPLAY_STYLES).find(k=>{const d=DISPLAY_STYLES[k];return d.contrast===contrastLevel()&&d.brightness===brightnessLevel()&&d.overlay===app.videoEffect&&d.frame===!!app.arcadeFrame;})||'custom';
function setDisplayStyle(app,key){const d=DISPLAY_STYLES[key];if(!d)return;setContrast(d.contrast);setBrightness(d.brightness);app.setVideoEffect(d.overlay);app.setArcadeFrame?.(d.frame);}
if(typeof document!=='undefined')applyContrast();
class Options {
 static enableEasyReachAssists(app){
  KIAccess.setSimpleCombat(KIAccess.simpleCombat|1);
  KIAccess.setSimpleSpecials(true);
  app.metaProfile.setUnlock('easyCombos',true);
  app.arcadeProfile.state.finisherShortcuts=true;
  app.arcadeProfile.save();
  try{localStorage.setItem('kiu.easyReachAssists.v1','1');}catch{}
 }
 static gameSpeedItem(paint){
  const A=KIAccess,rates=A.GAME_SPEEDS;
  const adjust=d=>{const i=rates.indexOf(A.gameSpeed);A.setGameSpeed(rates[Math.max(0,Math.min(rates.length-1,i+d))]);paint();};
  return {label:()=> 'Game Speed · '+arrows(Math.round(A.gameSpeed*100)+'%'),adjust,act:()=>adjust(A.gameSpeed===1?1-rates.length:1),
   desc:'Slows offline fights and Training, including the round timer. Use Left or Right to adjust from 50% to 100%.'};
 }
 static basicAccessibility(app,paint){
  const A=KIAccess;
  const toggle=(label,get,set,desc)=>{
   const change=()=>{set(!get());paint();};
   return {label:()=>label+' · '+arrows(get()?'On':'Off'),adjust:change,act:change,desc};
  };
  return [
   toggle('Reduce Flashing',()=>app.reduceFlashing,v=>app.setReduceFlashing(v),'Softens full-screen flashes and strobes.'),
   toggle('Hi-Vis HUD',()=>A.hudHiVis,v=>A.setHudHiVis(v),'High-visibility HUD: thicker outlines and solid backings on health bars, meters, timer, names and combo text.'),
   toggle('Hold to Repeat',()=>A.holdRepeat,v=>A.setHoldRepeat(v),'Hold to repeat attacks: holding an attack button presses it again about ten times a second, so nothing needs rapid tapping. Fights only; menus are unaffected.')
  ];
 }
 static pauseOptions(screen,show,back,features={}){
  return {label:'Options',act:()=>new Options(screen,{show,back,...features}).pauseHome()};
 }
 pauseHome(){
  this.inPauseAccessibility=false;
  const {back,difficulty}=this.pauseAccess,home=()=>this.pauseHome();
  this.show('OPTIONS',[
   ...(difficulty?[{label:'CPU Difficulty',act:()=>difficulty(home,(...args)=>this.show(...args))}]:[]),
   {label:'Gameplay Options',act:()=>this.gameplayRules(home)},
   {label:'Controller Mapping',act:()=>this.pauseController()},
   {label:'Accessibility',act:()=>{this.inPauseAccessibility=true;this.safety();}},
   {label:'Back',act:back}
  ],back);
 }
 pauseController(){
  const back=()=>this.pauseHome();
  this.show('CONTROLLER MAPPING',[
   {label:'Input Style',act:()=>this.accessLayouts(()=>this.pauseController())},
   {label:'Player 1 Controller',act:()=>this.bindings('pad',0)},
   {label:'Player 2 Controller',act:()=>this.bindings('pad',1)},
   {label:'Back',act:back}
  ],back);
 }
 constructor(owner,pauseAccess=null){this.owner=owner;this.app=owner.app;this.pauseAccess=pauseAccess;if(!pauseAccess)this.open();}
 show(title,items,back=()=>this.open(),subtitle,extra=false){
  const o=typeof extra==='object'?extra:{quiet:extra};
  if(this.pauseAccess){
   this.pauseAccess.show(title,items,back,{subtitle,...o,pauseSide:this.owner.pauseSide??0,
    pauseHeading:this.inPauseAccessibility?'Accessibility':'Options',
    pauseDetail:this.inPauseAccessibility?(title==='ACCESSIBILITY'?this.accessCategory:title):null,
    pauseCategory:this.inPauseAccessibility?false:title==='OPTIONS'?'Pause':title,
    onPress:this.inPauseAccessibility?pressed=>this.accessCategoryInput(pressed):o.onPress});
   if(this.inPauseAccessibility)this.accessTabs();
   return;
  }
  this.owner.menu?.close();this.owner.menu=new KIMenu(this.owner.root,title,items,{onCancel:back,subtitle,...o});
 }
 open(selection=0){
  const toggleFightCallouts=()=>{KILang.setEnglishFightCallouts(!KILang.englishFightCallouts);this.owner.menu.paint();};
  this.show('OPTIONS',[
  {label:'Sound',act:()=>this.sound()},
  {label:'Display',act:()=>this.display()},
  {label:'Controls',act:()=>this.controls()},
  {label:'Gameplay',act:()=>this.gameplay()},
  {label:'Accessibility',act:()=>this.safety()},
  {label:()=>KILang.t('Language')+' · '+arrows(KILang.names[KILang.lang]),speak:()=>'Language, '+(globalThis.KINarrationPhrases?.english[KILang.lang]||KILang.names[KILang.lang]),adjust:d=>{KILang.cycle(d);this.owner.menu.paint();},act:()=>{KILang.cycle();this.owner.menu.paint();},info:'Choose the display language.'},
  {label:()=> 'English Fight Callouts · '+arrows(KILang.englishFightCallouts?'On':'Off'),adjust:toggleFightCallouts,act:toggleFightCallouts,desc:'Keep READY, K.O. and on-screen announcer callouts in English.'},
  {label:'Save Backup',act:()=>this.saveBackup()},
  {label:'Updates',act:()=>{this.updatesRow=8;this.updates?.();}},   // js/ui/updates.js
  {label:'Back',act:()=>this.owner.open(1)}
 ],()=>this.owner.open(1));this.owner.menu.i=selection;this.owner.menu.paint();}
 saveBackup(message){
  const keys=['kiu.meta.v1','kiu.arcade.v1','kiu.cabinet.records.v1'];
  const back=()=>this.open(7);
  const exportSave=()=>{
   let url;
   try{
    const saves={};
    for(const key of keys){
     const value=localStorage.getItem(key);
     if(value!==null)saves[key]=JSON.parse(value);
    }
    const backup={format:'KI Ultimate save backup',version:1,saves};
    url=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:'application/json'}));
    const link=document.createElement('a');
    link.href=url;
    link.download='ki-ultimate-save-'+new Date().toISOString().slice(0,10)+'.json';
    document.body.append(link);
    link.click();
    link.remove();
    this.saveBackup('Save backup exported.');
   }catch{this.saveBackup('Could not export the save backup.');}
   finally{if(url)setTimeout(()=>URL.revokeObjectURL(url),30000);}
  };
  const importSave=()=>{
   const input=document.createElement('input');
   input.type='file';
   input.accept='.json,application/json';
   input.onchange=async()=>{
    const file=input.files?.[0];
    if(!file)return;
    let entries;
    try{
     if(file.size>8*1024*1024)throw Error('Save file is too large.');
     const backup=JSON.parse(await file.text());
     const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
     if(!object(backup)||backup.format!=='KI Ultimate save backup'||backup.version!==1||!object(backup.saves))throw Error('Invalid save format.');
     entries=keys.filter(key=>Object.hasOwn(backup.saves,key)).map(key=>{
      const value=backup.saves[key];
      if(!object(value))throw Error('Invalid save data.');
      if(key==='kiu.meta.v1'&&!object(value.unlocks))throw Error('Invalid progress data.');
      if(key==='kiu.arcade.v1'&&!object(value.games))throw Error('Invalid arcade data.');
      return [key,JSON.stringify(value)];
     });
     if(!entries.length)throw Error('No save data found.');
    }catch{
     this.saveBackup('This file is not a valid KI Ultimate save backup.');
     return;
    }
    const cancel=()=>this.saveBackup();
    this.show('IMPORT SAVE?',[
     {label:'Replace Saved Progress',act:()=>{
      const previous=new Map();
      try{
       for(const [key] of entries)previous.set(key,localStorage.getItem(key));
       for(const [key,value] of entries)localStorage.setItem(key,value);
      }catch{
       for(const [key,value] of previous)try{
        if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,value);
       }catch{}
       this.saveBackup('Could not import the save backup.');
       return;
      }
      location.reload();
     }},
     {label:'Cancel',act:cancel}
    ],cancel,'This replaces the progress in this browser with the progress from the selected file and reloads the game.');
   };
   input.click();
  };
  this.show('SAVE BACKUP',[
   {label:'Export Save',act:exportSave},
   {label:'Import Save',act:importSave},
   {label:'Back',act:back}
  ],back,message||'Back up ladder progress, unlocks, and Classic cabinet records.');
 }
 // Arcade: the KI1 and KI2 cabinet options
 // Gameplay Settings groups Ultimate rules and the arcade cabinet options.
 easyFinishersItem(){
  const p=this.app.arcadeProfile,toggle=()=>{p.state.finisherShortcuts=!p.state.finisherShortcuts;p.save();this.owner.menu.paint();};
  return {label:()=> 'Easy Finishers · '+arrows(p.state.finisherShortcuts?'On':'Off'),adjust:toggle,act:toggle,desc:'Enables controller shortcuts for Ultras, Ultimates, Humiliations and No Mercies.'};
 }
 arcadeFrameItem(paint,classic=this.app.screen instanceof KIArcade,title='Arcade Frame'){
  const app=this.app,modes=['off','standard','commands'],labels=['Off','Current Bezel Frame','Bezel + Stickers'];
  const current=()=>modes.indexOf(app.arcadeFrameMode(classic));
  const adjust=d=>{
   app.setArcadeFrameMode(modes[(current()+d+modes.length)%modes.length],classic);paint();
  };
  return {label:()=> title+' · '+arrows(labels[current()]),adjust,act:()=>adjust(1),desc:'Bezel + Stickers makes room for fighter portraits and commands.'};
 }
 classicOverscanItems(paint){
  const app=this.app;
  return ['Horizontal','Vertical'].map((name,axis)=>{
   const adjust=delta=>{app.setClassicOverscan(axis,app.classicOverscan[axis]+delta);paint();};
   return {label:()=> 'Classic Overscan '+name+' · '+arrows(app.classicOverscan[axis]+'%'),
    adjust,act:()=>adjust(app.classicOverscan[axis]===10?-20:1),
    desc:'Positive values crop the '+(axis?'top and bottom':'left and right')+' edges. Negative values add a black border.'};
  });
 }
 flatStageSidesItem(paint){
  const change=()=>{KINativeStage.setSideStyle(KINativeStage.sideStyle()==='blur'?'stickers':'blur');paint();};
  return {label:()=> 'Pre-rendered Stage Sides · '+arrows(KINativeStage.sideStyle()==='blur'?'Blurred Edges':'Arcade Stickers'),adjust:change,act:change,desc:'Fill the sides of Ultimate’s pre-rendered stages with blurred stage art or fighter command stickers.'};
 }
 gameplay(selection=0){this.show('GAMEPLAY SETTINGS',[{label:'KI1 Arcade',act:()=>this.arcade(1)},{label:'KI2 Arcade',act:()=>this.arcade(2)},{label:'Ultimate',act:()=>this.gameplayRules()},
  {label:'Back',act:()=>this.open(3)}],()=>this.open(3));this.owner.menu.i=selection;this.owner.menu.paint();}
 // Options > Display: style preset (Arcade / Modern), brightness (Left / Right, or A for the calibration screen), contrast, overlays
 display(selection=0){const app=this.app,paint=()=>this.owner.menu.paint(),keys=Object.keys(DISPLAY_STYLES),
  style=d=>{const i=keys.indexOf(displayStyle(app));setDisplayStyle(app,keys[i<0?(d>0?0:keys.length-1):(i+d+keys.length)%keys.length]);paint();},
  bright=d=>{setBrightness(brightnessLevel()+d*BRIGHTNESS.step);paint();},contrast=d=>{const i=CONTRAST.findIndex(c=>c[0]===contrastLevel());setContrast(CONTRAST[(i+d+CONTRAST.length)%CONTRAST.length][0]);paint();},
  overlays=[['off','Off'],['scanlines','Scanlines'],['crt','CRT mask + scanlines']],
  overlay=d=>{const i=overlays.findIndex(o=>o[0]===app.videoEffect);app.setVideoEffect(overlays[(i+d+overlays.length)%overlays.length][0]);paint();},
  // scanline look (main.js setScanline): Left / Right steps through each list; the rows apply to both overlays
  SL_NAMES={thick:['Hairline','Thin','Medium','Thick','Heavy'],gap:['Tight','Narrow','Normal','Wide','Wider'],dark:['Light','Medium','Dark','Darker','Darkest']},
  slName=k=>{const i=app.SCANLINE[k].indexOf(app.scanline[k]);return SL_NAMES[k][i];},
  slStep=(k,d)=>{const l=app.SCANLINE[k],i=l.indexOf(app.scanline[k]);app.setScanline(k,l[Math.min(l.length-1,Math.max(0,i+d))]);paint();},
  slRow=(k,title,desc)=>({label:()=> title+' · '+arrows(slName(k)),adjust:d=>slStep(k,d),act:()=>{const l=app.SCANLINE[k],i=l.indexOf(app.scanline[k]);app.setScanline(k,l[(i+1)%l.length]);paint();},desc}),
  wideOn=()=>globalThis.KINativeStage?.widescreen?.()||false,
  // Widescreen (js/render/native-stage.js): the bezel would cover the new side picture, so turning it on turns the bezel off
  // Start in Fullscreen: saved for the game (first key or click goes full screen, main.js) and for KI Ultimate.exe, which
  // opens the window full screen from the start (launcher.json fullscreen, Launcher.cs). Off by default.
  fullOn=()=>{try{return localStorage.getItem('kiu.startFullscreen')==='1';}catch{return false;}},
  startFull=()=>{const on=!fullOn();try{localStorage.setItem('kiu.startFullscreen',on?'1':'0');}catch{}
   fetch('api/launcher/settings',{method:'POST',cache:'no-store',headers:{'X-KI-Ultimate':'1','Content-Type':'application/json'},body:JSON.stringify({fullscreen:on})}).catch(()=>{});paint();},
  widescreen=()=>{const on=!wideOn();try{localStorage.setItem('kiu.widescreen',on?'1':'0');}catch{}paint();};
  this.show('DISPLAY',[
   {label:'Graphics Options',act:()=>this.graphics()},
   {label:'Hardware Settings',act:()=>this.resources()},
   {label:()=> 'Start in Fullscreen · '+arrows(fullOn()?'On':'Off'),adjust:startFull,act:startFull,desc:'Open the game full screen every time. With KI Ultimate.exe it takes effect the next time the game opens. F11 still switches at any time.'},
   {label:'Performance Helpers',act:()=>this.performanceHelpers(),info:'Menu effects and the Slowdown Guard.'},
   {label:()=> 'Display Style · '+arrows(DISPLAY_STYLES[displayStyle(app)]?.label||'Custom'),adjust:style,act:()=>style(1),desc:'Arcade: high contrast, a little extra brightness, scanlines and the cabinet bezel. Modern: normal contrast and brightness, no overlay, no bezel.'},
   {label:()=> 'Brightness · '+arrows(Math.round(brightnessLevel()*100)+'%'),adjust:bright,act:()=>this.calibrate(),desc:'Left / Right adjusts. Press A for the calibration screen: raise or lower it until the logo is barely visible.'},
   {label:()=> 'Contrast · '+arrows(CONTRAST.find(c=>c[0]===contrastLevel())[1]),adjust:contrast,act:()=>contrast(1)},
   {label:()=> 'Overlays · '+arrows(overlays.find(o=>o[0]===app.videoEffect)?.[1]||app.videoEffect),adjust:overlay,act:()=>overlay(1)},
   slRow('thick','Scanline Thickness','How thick each dark line is. Default: Thin. Needs an overlay turned on.'),
   slRow('gap','Scanline Spacing','How much picture shows between the lines. Default: Wide. Needs an overlay turned on.'),
   slRow('dark','Scanline Darkness','How dark the lines are. Default: Dark. Needs an overlay turned on.'),
   this.arcadeFrameItem(paint),
   this.arcadeFrameItem(paint,true,'Classic Arcade Frame'),
   ...this.classicOverscanItems(paint),
   {label:()=> '3D Stage Widescreen · '+arrows(wideOn()?'On':'Off'),adjust:widescreen,act:widescreen,desc:'Render Ultimate’s 3D stages in true widescreen. Applies when the stage loads.'},
   this.flatStageSidesItem(paint)
  ],()=>this.open(1));this.owner.menu.i=selection;this.owner.menu.paint();}
 // Brightness calibration: the Ultratech logo drawn just above black. Left / Right until it is barely visible; A / B done.
 calibrate(){const owner=this.owner,B=KIInput.BTN;owner.menu?.close();owner.menu=null;owner.infoHint.hidden=true;owner.infoBox.hidden=true;
  const el=document.createElement('div');el.className='bright-cal';
  el.innerHTML='<div class="bc-title">BRIGHTNESS</div><div class="bc-logos"><img class="bc-dim" src="img/ui/ultratech.png" alt=""><img class="bc-ref" src="img/ui/ultratech.png" alt=""></div><p class="bc-text">Adjust until the left logo is <b>barely visible</b>. The right logo should stay clearly visible.</p><div class="bc-value"></div><div class="bc-keys"><span>&lt; / &gt; Adjust</span><span>'+KIInput.prompt('a','inline')+' / '+KIInput.prompt('b','inline')+' Done</span></div>';
  owner.root.appendChild(el);const value=el.querySelector('.bc-value'),paint=()=>{value.textContent='< '+Math.round(brightnessLevel()*100)+'% >';};paint();
  let prev=0xFFFF;owner.recordsView={step:pads=>{const pad=(pads[0]|pads[1])>>>0,now=pad&~prev;prev=pad;
   if(now&(B.Left|B.Right)){setBrightness(brightnessLevel()+(now&B.Left?-1:1)*BRIGHTNESS.step);KIMenu.onMove?.();paint();}
   if(now&(B.A|B.B|B.Start|B.Select)){el.remove();owner.recordsView=null;this.display(5);}}};}
 gameplayRules(back=()=>this.gameplay(2)){
  const parent=()=>this.gameplayRules(back);
  this.show(this.pauseAccess?'GAMEPLAY OPTIONS':'ULTIMATE',[
   ...(this.pauseAccess?.finishers===false?[]:[this.easyFinishersItem()]),
   {label:'HUD Options',act:()=>this.hudOptions(parent)},
   ...(!this.pauseAccess||this.pauseAccess.ultimate?[
    {label:'Rules',act:()=>this.matchRules(parent)},
    {label:'Particle & Hit FX',act:()=>this.impactParticles(parent)},
    {label:'Extras',act:()=>this.gameplayExtras(parent)}
   ]:[]),
   {label:'Back',act:back}
  ],back);
 }
 hudOptions(back){
  const app=this.app;
  const paint=()=>this.owner.menu.paint();
  const health=()=>{app.setHealthbarType(app.healthbarType==='KI2'?'KI1':'KI2');paint();};
  const frame=()=>{app.setHealthbarFrame(app.healthbarFrame===false);paint();};
  const preview=()=>{
   const type=app.healthbarType==='KI2'?2:1;
   return '<span class="healthbar-preview" role="img" aria-label="'+app.healthbarType+' health bar preview">'+[false,true].map((second,index)=>{
    const body=type===2?KINativeHUDVectors.health(0x4800,0,0x4800,0,0,second,true,'settings-'+index,2,app.healthbarFrame!==false):'<span class="nt-health-fill" style="width:60%;background:'+KINativeLifeBar.gradient(1,0x4800,second,0,0,true)+'"></span>';
    return '<span class="nt-health" data-frame="'+(app.healthbarFrame!==false)+'" data-type="'+type+'" data-bar="'+(second?'second':'first')+'">'+body+'</span>';
   }).join('')+'</span>';
  };
  this.show('HUD OPTIONS',[
   {label:()=> 'Health Bar Type · '+arrows(app.healthbarType||'KI1'),adjust:health,act:health},
   {label:preview,html:true,cls:'mi-sub healthbar-preview-row',skip:true},
   {label:()=> 'Health Bar Frame · '+arrows(app.healthbarFrame===false?'Off':'On'),adjust:frame,act:frame},
   this.arcadeFrameItem(paint),
   ...(app.screen instanceof KIArcade?this.classicOverscanItems(paint):[]),
   ...(!this.pauseAccess||this.pauseAccess.ultimate?[this.flatStageSidesItem(paint)]:[]),
   {label:'Back',act:back}
  ],back,null,{cls:'ultimate-settings-menu'});
 }
 matchRules(back){
  const app=this.app,world=this.pauseAccess?this.owner.world:null,paint=()=>this.owner.menu.paint();
  const danger=()=>{app.setBalancedDanger(!app.balancedDanger);if(world)world.options.balancedDanger=app.balancedDanger;paint();};
  const slowMo=()=>{app.setKi2SlowMo(app.ki2SlowMo===false);if(world)world.options.ki2SlowMo=app.ki2SlowMo;paint();};
  const powered=()=>{app.setPoweredFinishers(!app.poweredFinishers);if(world)world.options.poweredFinishers=app.poweredFinishers;paint();};
  const rings=()=>{app.setRingOuts(app.ringOuts===false);if(world)world.options.enableRingOutPrototype=app.ringOuts;paint();};
  this.show('RULES',[
   {label:()=> 'KI2 Danger State · '+arrows(app.balancedDanger!==false?'On':'Off'),adjust:danger,act:danger,info:'Cross-play always uses Danger. This option controls same-game Ultimate matches.'},
   {label:()=> 'KI2 Slow-Mo · '+arrows(app.ki2SlowMo!==false?'On':'Off'),adjust:slowMo,act:slowMo,info:'The half-speed slow motion when a KI2 fighter lands the last hit of a match. Off keeps the game at full speed. Online matches always use it.'},
   ...(!(app.screen instanceof KIArcade)&&!(app.screen instanceof KIFight)?[
    {label:()=> 'KI2 Powered Finishers · '+arrows(app.poweredFinishers?'On':'Off'),adjust:powered,act:powered,info:'KI2 fighters start the next Ultimate match with their four standard end specials powered up. Online matches always use this rule.'}
   ]:[]),
   {label:()=> 'Ring-Outs/Knockoffs · '+arrows(app.ringOuts!==false?'On':'Off'),adjust:rings,act:rings},
   {label:'Back',act:back}
  ],back);
 }
 gameplayExtras(back){
  const paint=()=>this.owner.menu.paint();
  const sky=()=>{KINativeSkybox.setEnabled(!KINativeSkybox.isEnabled());paint();};
  const nerds=()=>{KINerdStats.setEnabled(!KINerdStats.enabled());paint();};
  this.show('EXTRAS',[
   {label:()=> 'Tiger Shrine Sky Mod · '+arrows(KINativeSkybox.isEnabled()?'Sunset':'Arcade Black'),adjust:sky,act:sky,desc:'A painted sunset and birds behind the KI1 Tiger Shrine stage. Applies when the stage loads.'},
   {label:()=> 'Stats For Nerds · '+arrows(KINerdStats.enabled()?'On':'Off'),adjust:nerds,act:nerds,desc:'Show detailed statistics on the results screen after an Ultimate match.'},
   {label:'Back',act:back}
  ],back);
 }
 impactParticles(back){
  const P=KIExtraImpactParticles,levels=['Quick','Medium','Fierce'];
  let strength=1;
  const canvas=document.createElement('canvas');canvas.width=720;canvas.height=180;
  canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Jago Endokuken impact preview');
  const preview=P.preview(canvas);
  const replay=()=>preview(P.savedMode(),strength,P.colorMode('original'),P.colorMode('new'),this.app.reduceFlashing);
  const refresh=()=>{this.owner.menu.paint();replay();};
  const originalOn=()=>['original','stacked'].includes(P.savedMode());
  const extraOn=()=>P.extrasWanted();
  const setEffects=(original,extra)=>{P.setMode(original?(extra?'stacked':'original'):(extra?'extra':'off'));refresh();};
  const toggleOriginal=()=>setEffects(!originalOn(),extraOn());
  const toggleExtra=()=>setEffects(originalOn(),!extraOn());
  const toggleSparks=()=>{P.setHitSparks(!P.hitSparksOn());refresh();};
  const colorRow=(layer,label,defaultLabel)=>{
   const names=[defaultLabel,'Hit Strength Helper','Blue','Yellow','Red'];
   const index=()=>P.COLOR_CHOICES.indexOf(P.colorMode(layer));
   const step=d=>{P.setColorMode(layer,P.COLOR_CHOICES[(index()+d+names.length)%names.length]);refresh();};
   return {label:()=>label+' · '+arrows(names[index()]),adjust:step,act:()=>step(1),desc:'Choose a fixed color or use blue, yellow and red for Quick, Medium and Fierce.'};
  };
  const level=d=>{strength=(strength+d+levels.length)%levels.length;refresh();};
  this.show('PARTICLE & HIT FX',[
   {label:()=> 'Original Impact Particles · '+arrows(originalOn()?'On':'Off'),adjust:toggleOriginal,act:toggleOriginal,desc:'Show the arcade’s projectile bursts and impact particle layer.'},
   colorRow('original','Original Particle Color','Arcade Colors'),
   {label:()=> 'New Impact Particles · '+arrows(extraOn()?'On':'Off'),adjust:toggleExtra,act:toggleExtra,desc:'Show the newer particle effects on hit. Both layers can be on together.'},
   colorRow('new','New Particle Color','Match Projectiles'),
   {label:()=> 'Hit Sparks · '+arrows(P.hitSparksOn()?'On':'Off'),adjust:toggleSparks,act:toggleSparks,desc:'Show the brief contact flash when an attack connects.'},
   {label:()=> 'Preview Strength · '+arrows(levels[strength]),adjust:level,act:()=>level(1),desc:'Changes the preview color when Hit Strength Helper is on.'},
   {label:()=> 'Replay Endokuken · '+KIInput.promptLabel('y'),act:replay},
   {label:'Back',act:back}
  ],back,null,{cls:'impact-preview-menu',onPress:pressed=>{
   if(!(pressed&KIInput.BTN.X))return false;
   replay();return true;
  }});
  const menu=this.owner.menu,figure=document.createElement('figure');figure.className='impact-preview';
  const caption=document.createElement('figcaption');caption.textContent=KILang.t('Jago · Endokuken');
  figure.append(canvas,caption);
  if(this.pauseAccess)menu.el.querySelector('.access-section').after(figure);
  else menu.el.prepend(figure);
  replay();
 }
 // Share the same accessibility categories between Options and mid-match pause.
 safety(selection=0,category=this.accessCategory||'Sight'){const app=this.app,A=globalThis.KIAccess,paint=()=>this.owner.menu.paint(),
  cycle=(list,cur,set)=>d=>{const i=list.findIndex(x=>x[0]===cur());set(list[(i+d+list.length)%list.length][0]);paint();},
  cb=cycle(A.COLORBLIND,()=>A.colorblind,v=>A.setColorblind(v)),shake=cycle(A.SHAKE,()=>A.shake,v=>A.setShake(v)),
  pan=cycle(A.PANNING,()=>A.panning,v=>A.setPanning(v)),side=cycle(A.SIDE_CALLS,()=>A.sideCalls,v=>A.setSideCalls(v)),mirror=()=>{A.setMirrorPitch(!A.mirrorPitch);paint();},
  clock=d=>{const L=A.CLOCK_SIZES,i=L.findIndex(x=>x[0]===A.hudClock);A.setHudClock(L[Math.max(0,Math.min(L.length-1,i+d))][0]);paint();},
  callouts=d=>{const L=A.CALLOUT_SIZES,i=L.findIndex(x=>x[0]===A.hudCallouts);A.setHudCallouts(L[Math.max(0,Math.min(L.length-1,i+d))][0]);paint();},sizeName=(L,v)=>L.find(x=>x[0]===v)[1];
  const silhouette=()=>{A.setSilhouettes(!A.silhouettes);paint();},specials=()=>{A.setSimpleSpecials(!A.simpleSpecials);paint();},
   colors=[0,1].map(side=>cycle(A.SILHOUETTES,()=>A.silhouetteColor(side)[0],v=>A.setSilhouetteColor(side,v))),
   proximity=cycle(A.VOLUMES,()=>A.proximity,v=>A.setProximity(v));
  const [flash,hud,hold]=Options.basicAccessibility(app,paint);
  const speedToggle=()=>{const index=this.owner.menu.i;A.setGameSpeedEnabled(!A.gameSpeedEnabled);this.safety(index);};
  const rumble=()=>{A.setRumble(!A.rumble);paint();};
  const rumbleStrength=d=>{A.setRumbleStrength(Math.round(A.rumbleStrength*10+d)/10);paint();};
  const sight=[
   flash,
   {label:()=> 'Colorblind · '+arrows(A.COLORBLIND.find(c=>c[0]===A.colorblind)[1]),adjust:cb,act:()=>cb(1),desc:'Protanopia (red), Deuteranopia (green), Tritanopia (blue): shifts colors so reds, greens or blues that look alike are easier to tell apart. Applies to the whole picture.'},
   hud,
   {label:()=> 'Clock Size · '+arrows(sizeName(A.CLOCK_SIZES,A.hudClock)),adjust:clock,act:()=>clock(A.hudClock===A.CLOCK_SIZES.at(-1)[0]?-99:1),desc:'How big the round clock is in Ultimate fights. Left makes it smaller, right bigger; Normal is the usual size.'},
   {label:()=> 'Callout Size · '+arrows(sizeName(A.CALLOUT_SIZES,A.hudCallouts)),adjust:callouts,act:()=>callouts(A.hudCallouts===A.CALLOUT_SIZES.at(-1)[0]?-99:1),desc:'How big READY, K.O., the win titles (SUPREME, AWESOME, ULTIMATE) and PLAYER WINS are in Ultimate fights. Left makes them smaller, right bigger; Normal is the usual size.'},
   {label:()=> 'Screen Shake · '+arrows(A.SHAKE.find(s=>s[0]===A.shake)[1]),adjust:shake,act:()=>shake(1),desc:'How much the picture shakes on heavy hits, stage falls and finishers (Ultimate matches and Training).'},
   {label:()=> 'Fighter Silhouettes · '+arrows(A.silhouettes?'On':'Off'),adjust:silhouette,act:silhouette,desc:'Solid fighter colors on a black stage in Ultimate fights, Training and KI1 / KI2 Arcade.'},
   ...[0,1].map(side=>({label:()=> 'Player '+(side+1)+' Silhouette · '+arrows(A.silhouetteColor(side)[1]),adjust:colors[side],
    act:()=>globalThis.KIColorWheel?this.colorWheel(side,this.owner.menu.i):colors[side](1),
    desc:'Left / Right picks a ready-made color. A opens a color wheel to choose any color you can see best.'}))
  ];
  const sound=[
   {label:'Screen Reader',disabled:!globalThis.KINarrator,act:()=>this.screenReader(),desc:'Reads menus, character and stage select, the ladder and fights aloud. Ctrl+Alt+N turns it on or off anywhere.'},
   {label:()=> 'Fighter Panning · '+arrows(A.PANNING.find(p=>p[0]===A.panning)[1]),adjust:pan,act:()=>pan(1),desc:'Each fighter’s voice and own sounds come from where they stand. Wide pans all the way to each side. Impacts, the announcer and music stay centred.'},
   {label:()=> 'Side Callouts · '+arrows(A.SIDE_CALLS.find(p=>p[0]===A.sideCalls)[1]),adjust:side,act:()=>side(1),desc:'Says Left! or Right! when the chosen player switches sides.'},
   {label:()=> 'Opponent Proximity · '+arrows(A.VOLUMES.find(v=>v[0]===A.proximity)[1]),adjust:proximity,act:()=>proximity(1),desc:'A stereo tone pulses faster and higher as the opponent approaches in Ultimate fights and Training.'},
   ...[['jump','Opponent Jump Cue'],['shot','Projectile Cue'],['wall','Corner Cue'],['ledge','Ring-Out Edge Cue']].map(([cue,label])=>{
    const adjust=cycle(A.VOLUMES,()=>A.cueVolume(cue),v=>A.setCueVolume(cue,v));
    return {label:()=>label+' · '+arrows(A.VOLUMES.find(v=>v[0]===A.cueVolume(cue))[1]),adjust,act:()=>adjust(1)};
   }),
   {label:()=> 'Mirror Match Pitch · '+arrows(A.mirrorPitch?'On':'Off'),adjust:mirror,act:mirror,desc:'When both players pick the same fighter, the second fighter’s sounds play three semitones lower.'}
  ];
  const input=[
   {label:'Input Style',act:()=>this.accessLayouts(),desc:'Switch controller layouts immediately.'},
   hold,
   {label:()=> 'Controller Rumble · '+arrows(A.rumble?'On':'Off'),adjust:rumble,act:rumble,desc:'Vibrate the controller of the player who gets hit. Heavier hits rumble more.'},
   {label:()=> 'Rumble Strength · '+arrows(Math.round(A.rumbleStrength*100)+'%'),adjust:rumbleStrength,act:()=>rumbleStrength(A.rumbleStrength>=1?-9:1),desc:'Adjust the overall vibration strength from 10% to 100%.'},
   {label:'Test Controller Rumble',act:async()=>app.toast?.(await app.input.testRumble()),desc:'Send a short vibration to the Player 1 controller.'},
   ...(navigator.hid?[{label:'Connect DualSense Rumble',act:async()=>app.toast?.(await app.input.connectDualSenseRumble()),desc:'Allow direct rumble on one connected DualSense if the normal rumble test fails.'}]:[]),
   {label:()=> 'Simplified Specials · '+arrows(A.simpleSpecials?'On':'Off'),adjust:specials,act:specials,desc:'Press the Taunt binding with or without a direction for specials in Ultimate fights and Training.'},
   {label:()=> 'Simplified Combat · '+arrows(['Off','Player 1','Player 2','Both Players'][A.simpleCombat]),adjust:d=>{A.setSimpleCombat((A.simpleCombat+d+4)%4);paint();},act:()=>{A.setSimpleCombat((A.simpleCombat+1)%4);paint();},desc:'One-press Combo, Special and Powered Move in Ultimate fights and Training. The Easy Reach combo, special and Ultra buttons also work in KI1 and KI2 Arcade. Set their bindings in Controls > Custom Mapping. Powered moves depend on the fighter and available meter.'},
   ...(this.pauseAccess?.allowSpeed===false?[]:[
    {label:()=> 'Enable Game Speed · '+arrows(A.gameSpeedEnabled?'On':'Off'),adjust:speedToggle,act:speedToggle,desc:'Show the game speed controls for offline fights and Training.'},
    ...(A.gameSpeedEnabled?[Options.gameSpeedItem(paint)]:[])
   ])
  ];
  const groups={Sight:sight,Sound:sound,Input:input};
  this.accessCategory=category;
  const back=this.pauseAccess?()=>this.pauseHome():()=>this.open(4);
  this.show('ACCESSIBILITY',[...groups[category],{label:'Back',act:back}],back,null,{
   cls:'access-categories',
   onPress:pressed=>this.accessCategoryInput(pressed)
  });
  if(!this.pauseAccess)this.accessTabs();
  this.owner.menu.i=selection;this.owner.menu.paint();
 }
 turnAccessCategory(delta){
  const index=ACCESS_CATEGORIES.indexOf(this.accessCategory);
  KIMenu.onAdjust?.();this.safety(0,ACCESS_CATEGORIES[(index+delta+ACCESS_CATEGORIES.length)%ACCESS_CATEGORIES.length]);
 }
 accessCategoryInput(pressed){
  const B=KIInput.BTN;
  if(!(pressed&(B.L|B.R)))return false;
  this.turnAccessCategory(pressed&B.L?1:-1);return true;
 }
 accessTabs(){
  const nav=document.createElement('nav');
  nav.className='access-tabs'+(this.pauseAccess?' cl-cat':'');
  nav.setAttribute('aria-label','Accessibility categories');
  const tab=(label,action,selected)=>{
   const button=document.createElement('button');button.type='button';button.textContent=KILang.t(label);
   if(selected!==undefined)button.setAttribute('aria-pressed',String(selected));
   button.onclick=action;nav.append(button);
  };
  tab('‹',()=>this.turnAccessCategory(-1));nav.lastElementChild.setAttribute('aria-label','Previous category');
  for(const name of ACCESS_CATEGORIES)tab(name,()=>{KIMenu.onAdjust?.();this.safety(0,name);},name===this.accessCategory);
  tab('›',()=>this.turnAccessCategory(1));nav.lastElementChild.setAttribute('aria-label','Next category');
  this.owner.menu.el.querySelector('.mt').after(nav);
 }
 accessLayouts(back=()=>this.safety(0,'Input')){
  const input=this.app.input;
  const layouts=[['EZ1','Easy Reach 1'],['EZ2','Easy Reach 2'],['Custom','Custom'],['SNES','Standard SNES'],['Modern','Standard Modern']];
  const current=input.currentLayout();
  this.show('INPUT STYLE',layouts.map(([id,label])=>({
   label:label+(current===id?' · Current':''),disabled:id==='Custom'&&current!==id&&!input.savedAccessLayout(id),
   act:()=>{if(id!==current){input.switchAccessLayout(id);if(id==='EZ1'||id==='EZ2')Options.enableEasyReachAssists(this.app);}back();}
  })).concat({label:'Back',act:back}),back,'Controller layouts apply immediately. Create a custom layout under Options → Controls.');
 }
 // Settings > Accessibility > Player 1 / 2 Silhouette, A: the color wheel (color-wheel.js). Hue, Saturation and Brightness
 // are rows (Left / Right); the mouse can click or drag on the wheel. Use This Color saves it as the side's Custom color.
 colorWheel(side,back){const A=globalThis.KIAccess,W=globalThis.KIColorWheel,paint=()=>this.owner.menu.paint();
  const [h,s,v]=W.rgbToHsv(W.fromHex(A.silhouetteCustom(side))),c={h:Math.round(h/5)*5%360,s:Math.round(s*20)/20,v:Math.max(.25,Math.round(v*20)/20)};
  const pct=x=>Math.round(x*100)+'%',clamp=(x,lo,hi)=>Math.round(Math.min(hi,Math.max(lo,x))*100)/100,done=()=>this.safety(back);
  this.show('PLAYER '+(side+1)+' COLOR',[
   {label:()=> 'Hue · '+arrows(c.h+'° · '+W.name(c.h,c.s,c.v)),adjust:d=>{c.h=(c.h+d*10+360)%360;},act:()=>{c.h=(c.h+10)%360;paint();}},
   {label:()=> 'Saturation · '+arrows(pct(c.s)),adjust:d=>{c.s=clamp(c.s+d*.1,0,1);},act:()=>{c.s=c.s>=1?0:clamp(c.s+.1,0,1);paint();}},
   {label:()=> 'Brightness · '+arrows(pct(c.v)),adjust:d=>{c.v=clamp(c.v+d*.1,.25,1);},act:()=>{c.v=c.v>=1?.25:clamp(c.v+.1,.25,1);paint();}},
   {label:'Use This Color',act:()=>{A.setSilhouetteCustom(side,W.toHex(W.hsvToRgb(c.h,c.s,c.v)));done();}},
   {label:'Cancel',act:done},
  ],done,'Left / Right changes the highlighted row, or click and drag on the wheel. The square shows the color on black, as the silhouettes are drawn.');
  W.mount(this.owner.menu,c,paint);}
 // Settings > Accessibility > Screen Reader (narrator.js): on / off, voice or the player's own screen reader, voice, rate,
 // volume, descriptions, positions; Export Narration Phrases for custom recordings
 screenReader(selection=0){const N=globalThis.KINarrator,s=()=>N.settings,paint=()=>this.owner.menu.paint(),
  toggle=k=>()=>{N.set(k,!s()[k]);paint();},
  HITS=[['all','All Combos'],['12','12 Hits And Up'],['off','Off']],hitsMode=()=>s().hits===true?'all':s().hits===false?'off':HITS.some(h=>h[0]===s().hits)?s().hits:'all',
  hits=d=>{const i=HITS.findIndex(h=>h[0]===hitsMode());N.set('hits',HITS[(i+d+HITS.length)%HITS.length][0]);paint();},
  // the sample line waits for the row's own read (the narrator reads a repainted row 40 ms later, cutting off anything before it)
  step=(k,lo,hi,by)=>d=>{N.set(k,Math.round(Math.min(hi,Math.max(lo,s()[k]+d*by))*100)/100);paint();setTimeout(()=>N.say('Testing, Killer Instinct',{queue:true}),80);},
  output=()=>{N.set('output',s().output==='voice'?'reader':'voice');this.screenReader(this.owner.menu.i);},   // rebuilt: Narrator Ducks greys out for My Screen Reader
  voice=d=>{const list=N.voices();if(!list.length)return;const i=list.indexOf(N.voiceName());N.set('voice',list[(i+d+list.length)%list.length]);paint();setTimeout(()=>N.say('Testing, Killer Instinct',{queue:true}),80);},
  enabled=()=>{const on=!s().enabled;if(!on)N.say('Screen reader off',{force:true});N.set('enabled',on);paint();};
  this.show('SCREEN READER',[
   {label:()=>'Screen Reader · '+arrows(s().enabled?'On':'Off'),adjust:enabled,act:enabled,desc:'Reads menus, character and stage select, the ladder and fights aloud. Keys: F2 repeats the last line, F3 reads the fight status, F4 reads the whole screen, Shift+F4 stops speaking, Ctrl+Alt+N turns the screen reader on or off.'},
   {label:()=>'Output · '+arrows(s().output==='voice'?'Game Voice':'My Screen Reader'),adjust:output,act:output,desc:'Game Voice speaks with this computer’s text-to-speech voices. My Screen Reader sends every line to your own screen reader (NVDA, Narrator, JAWS, VoiceOver) to speak instead.'},
   {label:()=>'Voice · '+arrows(N.voiceName()),adjust:voice,act:()=>voice(1),desc:'The text-to-speech voice (Game Voice output). The list is the voices installed on this computer.'},
   {label:()=>'Speech Rate · '+arrows(s().rate.toFixed(1)+'x'),adjust:step('rate',.5,3,.1),act:()=>step('rate',.5,3,.1)(1),desc:'How fast the voice speaks.'},
   {label:()=>'Speech Volume · '+arrows(Math.round(s().volume*100)+'%'),adjust:step('volume',.1,1,.1),act:()=>step('volume',.1,1,.1)(1),desc:'How loud the voice and your recordings are.'},
   {label:()=>'Read Descriptions · '+arrows(s().descriptions?'On':'Off'),adjust:toggle('descriptions'),act:toggle('descriptions'),desc:'After a menu item, read its description.'},
   {label:()=>'Announce Number Of Hits · '+arrows(HITS.find(h=>h[0]===hitsMode())[1]),adjust:hits,act:()=>hits(1),desc:'After the announcer calls a combo, the narrator says how many hits it was. All Combos: every named combo (Triple and up, Ultra, Ultimate). 12 Hits And Up: only combos of 12 hits or more. The other fighter'+'’s combos are named with the fighter.'},
   {label:()=>'Read Positions · '+arrows(s().positions?'On':'Off'),adjust:toggle('positions'),act:toggle('positions'),desc:'Say where an item is in its list, like 2 of 6.'},
   {label:()=>'Narrator Ducks All Sounds · '+arrows(s().duck?'On':'Off'),disabled:s().output!=='voice',adjust:toggle('duck'),act:toggle('duck'),desc:'While the narrator talks, music, voices and sound effects drop in volume so every word is clear, and come back when it stops. Game Voice output only: your own screen reader is outside the game.'},
   {label:()=>'Read Button Prompts · '+arrows(s().prompts?'On':'Off'),adjust:toggle('prompts'),act:toggle('prompts'),desc:'On each new screen, read its button legend, like A button, Select; B button, Back.'},
   {label:'Export Narration Phrases',act:()=>{N.reloadClips().then(()=>N.exportPhrases()).then(n=>N.say('Exported '+n+' phrases to narration dot json',{force:true}));},desc:'Custom narration: downloads narration.json, every phrase the screen reader can say, with full transcripts of the KI1 and KI2 endings and biographies. Record them in your own voice, in any language, put the recordings and the filled-in narration.json in '+N.DIR+', and they play instead of the voice.'},
   {label:'Back',act:()=>this.safety(0)}
  ],()=>this.safety(0));this.owner.menu.i=selection;this.owner.menu.paint();}
 // Sound: Left / Right (or A) adjusts each level in tenths; saved (js/main.js app.setAudioLevel)
 // Sound: a title row per level and the volume bar under it (the bar is the selectable row).
 // The Sound Test moved to Ultratech Labs › Multimedia Center.
 sound(selection=0){
  const app=this.app,profile=app.metaProfile;
  const bar=v=>'<span class="vol-bar"><i style="width:'+Math.round(v*100)+'%"></i></span><span class="vol-pc">'+Math.round(v*100)+'%</span>';
  let previewRequest=0,source=null;
  const stopPreview=()=>{previewRequest++;if(source){source.stop();source=null;}};
  const preview=async name=>{
   stopPreview();const request=previewRequest,menu=this.owner.menu;
   if(!app.levels[name])return;
   if(name==='sfx'){app.playEffect?.('MenuFX');return;}
   if(name==='music'&&this.owner.musicStarted)return; // The active menu theme already follows this slider.
   const ctx=app.audio();if(!ctx)return;
   try{
    const buffer=name==='music'
     ?await KISoundEngine.for(app).decode('audio/MX_Menu.ogg')
     :await (await app.sfxReady(1))?.load(name==='announcer'?'14f4':'153d');
    if(!buffer||request!==previewRequest||this.owner.menu!==menu||!menu.el.isConnected)return;
    const clip=source=ctx.createBufferSource();clip.buffer=buffer;
    clip.connect(name==='music'?app.musicBus():name==='announcer'?app.announcerBus():app.voiceBus());
    clip.onended=()=>{clip.disconnect();if(source===clip)source=null;};
    clip.start(0,0,Math.min(buffer.duration,1.6));
   }catch(e){console.warn('Sound preview:',name,e);}
  };
  const rows=(name,label)=>{
   const change=value=>{app.setAudioLevel(name,value);this.owner.menu.paint();preview(name);};
   return [{label,cls:'mi-head',skip:true},{label:()=>bar(app.levels[name]),html:true,cls:'mi-sub mi-vol',silent:true,
    adjust:d=>change(app.levels[name]+d*.1),act:()=>change(app.levels[name]>=1?0:app.levels[name]+.1)}];
  };
  const announcers=globalThis.KIDadAnnouncer;
  const toggleAnnouncer=()=>{profile.setUnlock('dadAnnouncerOff',announcers.enabled(profile)?true:null);this.owner.menu.paint();};
  const announcerRows=announcers?.unlocked(profile)?[{label:'Ultimate Announcer',cls:'mi-head',skip:true},
   {label:()=>arrows(announcers.enabled(profile)?'Dad Fighter':'Original'),cls:'mi-sub',adjust:toggleAnnouncer,act:toggleAnnouncer,
    desc:'Dad Fighter voices combos, finishers and selected match calls in Ultimate.'}]:[];
  const back=()=>{stopPreview();this.open(0);};
  this.show('SOUND',[...rows('music','Music Volume'),...rows('sfx','SFX Volume'),...rows('announcer','Announcer Volume'),...rows('voice','Fighter Voice Volume'),...announcerRows,{label:'Back',act:back}],back,'Left / Right to adjust. Custom music (audio/*.ogg) plays at the loudness of the original tracks. In Versus (arcade board) fights, fighter voices count as sound effects.',{breaks:[0,6],cls:'sound-menu'});
  const m=this.owner.menu;m.i=selection*2+1;m.paint();}

 // Sound Test: every playable DCS track of either game. The announcer range 14C0..15FF holds every announcer call
 // found in the code (combo names 14D6.., name calls ~1505, match end 1508 / 150D, Danger 158E, humiliation 1590).
 // Menu theme (app.menuTheme): Title.ogg, the KI1 / KI2 arcade themes, or the player's own file once one is picked
 selectThemeName(){const t=this.app.selectTheme;return t==='2013'?'KI 2013':t===1?'KI1 Theme':t===2?'KI2 Theme':'Custom · Select.ogg';}
 cycleSelectTheme(d){const order=['custom','2013',1,2],i=order.indexOf(this.app.selectTheme||'custom');this.app.setSelectTheme(order[(i+d+order.length)%order.length]);this.owner.menu?.paint();}
 themeName(t){return t==='file'?'Your file':t===1?'KI1 Theme':t===2?'KI2 Theme':'Title.ogg';}
 cycleTheme(d){const order=['title',1,2,...(this.app.customThemeName?['file']:[])],i=order.indexOf(this.app.menuTheme);this.app.setMenuTheme(order[((i<0?0:i)+d+order.length)%order.length]);this.restartTheme();}
 restartTheme(){const owner=this.owner;this.app.stopCustom?.();this.app.sfxStop?.();if('musicStarted' in owner){owner.musicStarted=false;owner.musicFallback=false;}owner.menu?.paint();}
 pickTheme(){const input=document.createElement('input');input.type='file';input.accept='audio/*';
  input.onchange=async()=>{const file=input.files?.[0];if(!file)return;try{await this.app.setCustomThemeFile(file);}catch(error){console.warn('Custom theme not saved',error);}this.restartTheme();};input.click();}
 // Sound Test (rework): the waveform of the current clip replaces the fighter and dossier
 // (mainmenu.js decorate, .sound-test-menu). Clip row and its title row under it: Left / Right picks a clip and plays it,
 // A plays it again. Anywhere: Y (pad Y / SNES X) stops every sound, the left shoulder turns the volume down and the right
 // one up (the menu reads LB / SNES L as the R bit, RB / SNES R as the L bit). Rows stay on one line.
 async soundTest(){const app=this.app,owner=this.owner,st=this.soundState||={game:1,bank:'a',index:0,gain:1},players={};
  for(const game of [1,2])players[game]=await app.sfxReady(game);
  // Silence the menu music (custom track and DCS theme) while testing; the menu restarts it on leaving
  // (mainmenu.js step: startMusic when musicStarted is false). Volume scales each player's master gain only here.
  if(!this.soundTesting){this.soundTesting=true;app.stopCustom?.();for(const p of KIDCS.players)p.stopAll();this.testGains=new Map([...KIDCS.players].filter(p=>p.master).map(p=>[p,p.master.gain.value]));}
  const applyGain=()=>{for(const [p,g] of this.testGains)p.master.gain.value=g*st.gain;};applyGain();
  const leave=()=>{for(const p of KIDCS.players)p.stopAll();for(const [p,g] of this.testGains)p.master.gain.value=g;this.soundTesting=false;this.wave=null;if('musicStarted' in owner)owner.musicStarted=false;if(this.soundBack)this.soundBack();else this.sound();};   // soundBack: opened from the lab
  const announcer=k=>{const v=parseInt(k,16);return v>=0x14C0&&v<0x1600;};
  // KI2 tracks 0000..0042 are not audio (loud noise, data decoded as sound; checked by ear), nor are these
  const NOISE2=new Set([0x43,0x45,0x46,0x47,0x49,0x4E]);
  const noise=(game,k)=>{const v=parseInt(k,16);return game===2&&(v<=0x42||NOISE2.has(v));};
  // Banks (js/data/sound-banks.js, built by tools/sound-manifest.py from the games' own sound tables, scripts and code):
  // each clip sits in one; P2 copies (track + 2000) only show under All Sounds. Every fighter has a Voices and an SFX bank
  // ('v:Kim Wu', 'x:Kim Wu'): its own clips plus those it shares with one or two others; clips in 4+ fighters' tables
  // (hit sparks, blocks, generic yells) are under Shared SFX / All Sounds only.
  const fighters=()=>globalThis.KISoundBanks?.chars?.[st.game]||[];
  const SHORT={a:'announcer',v:'voice',x:'sound effect',s:'shared sound effect',m:'music',u:'in-game UI',c:'cabinet / test mode',n:'no caller found'};
  const bankOf=(game,k)=>globalThis.KISoundBanks?.[game]?.[k]||(announcer(k)?['a',[],'',0]:null);
  const BANKS=()=>[['a','Announcer'],['all','All Sounds'],...fighters().flatMap(f=>[['v:'+f,f+' · Voices'],['x:'+f,f+' · SFX']]),['s','Shared SFX'],['m','Music'],['u','In-Game UI'],['c','Cabinet / Test Mode'],['n','No Caller Found']];
  const fitsBank=(b,bank)=>{const [cat,who]=bank.split(':');if(!who)return b[0]===cat;
   return b[1].includes(who)&&b[1].length<4&&(cat==='v'?b[0]==='v':b[0]==='x'||b[0]==='s');};
  const tracks=()=>{const p=players[st.game];return p?Object.keys(p.index).filter(k=>{if(p.index[k]?.[1]!==1||noise(st.game,k))return false;if(st.bank==='all')return true;
   const b=bankOf(st.game,k);return !!b&&!b[3]&&fitsBank(b,st.bank);}).sort():[];};
  const bankName=()=>BANKS().find(b=>b[0]===st.bank)?.[1]||'All Sounds';
  const cycleBank=d=>{const list=BANKS(),i=list.findIndex(b=>b[0]===st.bank);st.bank=list[(i+d+list.length)%list.length][0];};
  // KI1 <-> KI2: a fighter bank whose fighter is not in the other game moves to that game's first fighter
  const switchGame=()=>{st.game=3-st.game;const [cat,who]=st.bank.split(':');if(who&&!fighters().includes(who))st.bank=cat+':'+fighters()[0];};
  // what plays the clip: the bank, its fighters and the first callers (so an untitled clip can be narrowed down by ear)
  const about=()=>{const key=current(),b=key&&bankOf(st.game,key);if(!b)return '';const who=b[1].length===1?b[1][0]+' ':'';const named=Options.soundName(st.game,parseInt(key,16));return (named&&b[4]&&named!==b[4]?'Suggested: '+b[4]+' · ':'')+(who+SHORT[b[0]]).replace(/^./,c=>c.toUpperCase())+(b[3]?' (P2 copy)':'')+(b[2]?' · '+(who?b[2].replace(who.trim()+' · ',''):b[2]):'');};
  const current=()=>{const list=tracks();st.index=Math.max(0,Math.min(st.index,list.length-1));return list[st.index];};
  // an untitled clip shows its suggested name (b[4]: Exert - Quick Punch #01, Pain #03, Special Move - Endokuken Fierce, SFX - ...)
  const title=()=>{const key=current();if(!key)return 'untitled';const b=bankOf(st.game,key);return Options.soundName(st.game,parseInt(key,16))||b?.[4]&&'? '+b[4]||'untitled'+(b&&b[0]!=='n'?' · '+(b[1].length===1?b[1][0]+' ':b[1].length>1?'shared ':'')+SHORT[b[0]]:'');};
  // the title row can't be selected, except with the Developer menu shown: then A on it renames the clip (saved in this browser)
  const dev=!app.metaProfile?.state?.hideDev;
  // Some tracks loop (ambient effects): every clip stops the previous ones first.
  const stop=()=>{for(const p of KIDCS.players)p.stopAll();if(this.wave)this.wave.playing=null;};
  const play=()=>{const key=current();if(!key)return;stop();const p=players[st.game],id=st.game+':'+key;
   const bus={a:'announcer',v:'voice',m:'music'}[bankOf(st.game,key)?.[0]];Promise.resolve(p.command(parseInt(key,16),bus)).then(ok=>{if(ok!==false&&p.ctx&&this.wave&&this.wave.key===id)this.wave.playing={at:p.ctx.currentTime,loop:!!p.index[key][2]};});};
  const refresh=()=>{this.owner.menu?.paint();this.drawWave(players[st.game],st.game,current(),title());
   const panel=this.owner.menu?.el?.querySelector('.mm-wave');if(panel){let el=panel.querySelector('.mw-about');   // under the waveform: who plays this clip
    if(!el){el=document.createElement('div');el.className='mw-about';panel.querySelector('canvas')?.after(el);}el.textContent=about();el.title=about();}};
  const step=d=>{const n=tracks().length;if(n){st.index=(st.index+d+n)%n;refresh();play();}else refresh();};
  const pick=fn=>()=>{fn();st.index=0;stop();refresh();};
  // volume: a bar under the waveform, LT on its left turns it down, RT on its right up (LB / RB still work)
  const showVolume=()=>{const bar=this.owner.menu?.el?.querySelector('.mw-vol .mw-bar');if(bar)bar.textContent='■'.repeat(Math.round(st.gain*5))+'□'.repeat(10-Math.round(st.gain*5))+' '+Math.round(st.gain*100)+'%';};
  const volume=d=>{st.gain=Math.max(0,Math.min(2,Math.round((st.gain+d*.1)*10)/10));applyGain();showVolume();};
  const B=KIInput.BTN;
  const onPress=nw=>{if(nw&B.X){if(app.audioBusy?app.audioBusy():this.wave?.playing)stop();else play();return true;}   // Y plays / stopsif(dev&&(nw&B.Start)){Options.exportSoundNames(this.owner.menu?.el?.querySelector('.mm-wave'));return true;}   // Developer: Start exports the renames
  if(nw&(B.R|B.PageUp)){volume(-1);return true;}if(nw&(B.L|B.PageDown)){volume(1);return true;}return false;};
  this.show('SOUND TEST',[
   {label:()=> 'Game · < KI'+st.game+' >',adjust:pick(switchGame),act:pick(switchGame)},
   {label:()=> 'Bank · < '+bankName()+' >',adjust:d=>pick(()=>cycleBank(d))(),act:pick(()=>cycleBank(1)),info:'Every fighter has a Voices and an SFX bank; those and Shared SFX come from the fighter sound tables; Music, Announcer, In-Game UI and Cabinet / Test Mode from the code that plays them. No Caller Found: nothing found yet that plays it (not proof it is unused).'},
   {label:()=>{const key=current();if(!key)return 'Clip · none';return 'Clip · < '+key.toUpperCase()+' > · '+(players[st.game].index[key][3]/1000).toFixed(1)+'s · ('+(st.index+1)+'/'+tracks().length+')';},adjust:step,act:play,info:()=>about()||'Left / Right picks a clip and plays it; A plays it again.'},
   {label:title,cls:'mi-sub',skip:!dev,adjust:step,act:()=>this.renameClip(st.game,current(),refresh),info:dev?'Developer: A renames this clip. Enter saves, Escape cancels; an empty name goes back to the built-in one.':undefined},
   {label:'Play Clip',info:()=>about()||'Plays the clip from the start. Left / Right picks the next one.',adjust:step,act:play},
   {label:'Back',act:leave}
  ],leave,'Left / Right picks a clip and plays it; A plays it again. Y plays / stops. LT / RT turn the volume down / up. Volume affects the Sound Test only. Menu music is paused here. Numbers are DCS track ids (the announcer plays command 4000 + n).',{quiet:true,cls:'sound-test-menu',onPress});
  setTimeout(()=>{const panel=this.owner.menu?.el?.querySelector('.mm-wave');panel?.classList.toggle('dev',dev);refresh();showVolume();
   panel?.querySelectorAll('.mw-vol [data-d]').forEach(b=>b.onclick=e=>{e.stopPropagation();volume(+b.dataset.d);});},0);}   // after mainmenu.js decorate has built the waveform panel; LT / RT can be clicked   // after mainmenu.js decorate has built the waveform panel
 // Developer: rename the current clip in place (Sound Test title row). Saved per browser in kiu.soundNames over KNOWN_SOUNDS.
 renameClip(game,key,done){const row=this.owner.menu?.rows?.[3];if(!row||!key)return;const v=parseInt(key,16),input=document.createElement('input');
  input.type='text';input.className='mi-rename';input.maxLength=40;input.value=Options.soundName(game,v)||globalThis.KISoundBanks?.[game]?.[key]?.[4]||'';   // untitled: starts from the suggested name
  input.placeholder='untitled';input.setAttribute('aria-label','Clip name');
  let closed=false;const close=save=>{if(closed)return;closed=true;if(save)Options.setSoundName(game,v,input.value);this.app.input.down.clear();done?.();};
  input.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();close(true);}else if(e.key==='Escape'){e.preventDefault();close(false);}});
  input.addEventListener('blur',()=>close(true));row.replaceChildren(input);input.focus();input.select();}
 // the waveform panel (built by mainmenu.js decorate): peaks of the whole clip, and a playhead while it plays
 // tag: header text instead of the key (UI Music / UI Sounds: player = {ctx, load} over one file)
 drawWave(player,game,key,name,tag){const panel=this.owner.menu?.el?.querySelector('.mm-wave');if(!panel||!player?.load)return;const canvas=panel.querySelector('canvas'),id=game+':'+key;
  const w=this.wave={key:id,panel,canvas,img:null,dur:0,playing:this.wave?.key===id?this.wave.playing:null,player};
  panel.querySelector('.mw-key').textContent=tag||(key?key.toUpperCase():'----');panel.querySelector('.mw-name').textContent=key||tag?name:'';panel.querySelector('.mw-len').textContent=key&&player.index?.[key]?(player.index[key][3]/1000).toFixed(2)+'s':'';
  const ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height;if(!key){ctx.clearRect(0,0,W,H);return;}panel.classList.add('mw-loading');   // the last waveform stays up until this one is decoded
  player.load(key).then(buf=>{if(this.wave!==w)return;panel.classList.remove('mw-loading');if(!buf){ctx.clearRect(0,0,W,H);w.img=null;if(!player.index)panel.querySelector('.mw-len').textContent='no file';return;}w.dur=buf.duration;if(!player.index)panel.querySelector('.mw-len').textContent=buf.duration.toFixed(2)+'s';
   const cs=getComputedStyle(panel),hi=cs.getPropertyValue('--hi').trim()||'246,220,140',a=cs.getPropertyValue('--a').trim()||'180,140,255';
   const data=buf.getChannelData(0),per=Math.max(1,Math.floor(data.length/W));let peak=0;for(let i=0;i<data.length;i+=4)peak=Math.max(peak,Math.abs(data[i]));const mid=H/2,amp=mid*.92/Math.max(peak,.05);   // scaled to the clip's own peak so quiet clips still read
   ctx.clearRect(0,0,W,H);ctx.fillStyle='rgba('+a+',.35)';ctx.fillRect(0,mid,W,1);
   const g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,'rgba('+hi+',.95)');g.addColorStop(.5,'rgba('+hi+',.5)');g.addColorStop(1,'rgba('+hi+',.95)');ctx.fillStyle=g;
   for(let x=0;x<W;x++){let lo=1,up=-1;for(let i=x*per,e=Math.min(data.length,i+per);i<e;i++){const v=data[i];if(v<lo)lo=v;if(v>up)up=v;}if(up<lo)continue;ctx.fillRect(x,mid-up*amp,1,Math.max(1,(up-lo)*amp));}
   w.img=ctx.getImageData(0,0,W,H);this.waveLoop();});}
 waveLoop(){if(this.waveTick)return;const tick=()=>{const w=this.wave;if(!w||!w.panel.isConnected){this.waveTick=0;return;}
   const ctx=w.canvas.getContext('2d'),W=w.canvas.width,H=w.canvas.height;if(w.img)ctx.putImageData(w.img,0,0);
   if(w.playing&&w.dur){let t=w.player.ctx.currentTime-w.playing.at;if(w.playing.loop)t%=w.dur;else if(t>w.dur)w.playing=null;
    if(w.playing){const x=Math.round(t/w.dur*W);ctx.fillStyle='rgba(0,0,0,.4)';ctx.fillRect(x,0,W-x,H);ctx.fillStyle='#fff';ctx.fillRect(x-1,0,3,H);}}
   w.panel.classList.toggle('playing',!!w.playing);this.waveTick=requestAnimationFrame(tick);};this.waveTick=requestAnimationFrame(tick);}
 controls(selection=0){const input=this.app.input,styles=Object.keys(KIInput.BUTTON_STYLES),changeStyle=d=>{
  input.setButtonStyle(styles[(styles.indexOf(input.buttonStyle)+d+styles.length)%styles.length]);this.owner.menu.paint();
 },
 // each stick on its own: Movement, Easy Finishers or Off (input.js setStickRole)
 ROLE_NAMES={move:'Movement',finishers:'Easy Finishers',off:'Off'},
 stickRow=(stick,title)=>{const roles=KIInput.STICK_ROLES,step=d=>{input.setStickRole(stick,roles[(roles.indexOf(input.sticks[stick])+d+roles.length)%roles.length]);this.controls(this.owner.menu.i);};
  return {label:()=>title+' · '+arrows(ROLE_NAMES[input.sticks[stick]]),adjust:step,act:()=>step(1),
   info:'Movement: the stick moves your fighter. Easy Finishers: its four directions are the Easy Finisher shortcuts (when Easy Finishers are on). Off: the stick does nothing in fights. Menus always follow the left stick.'};};
 const layouts=[['SNES','SNES'],['Modern','MODERN'],['EZ1','EZ1 (Simplified)'],['EZ2','EZ2'],['Custom','CUSTOM']];
 const current=input.currentLayout();
 let preset=Math.max(0,layouts.findIndex(([id])=>id===current));
 const cyclePreset=d=>{preset=(preset+d+layouts.length)%layouts.length;this.owner.menu.paint();};
 const applyPreset=()=>{
  const choice=layouts[preset][0];
  if(choice==='Custom'){this.custom();return;}
  if(choice==='EZ2'){this.easyReach2(()=>this.controls(1));return;}
  if(choice==='EZ1'){input.setXboxCombat();Options.enableEasyReachAssists(this.app);}
  else input.setPreset(choice);
  this.controls(1);
 };
 this.show('CONTROLS MAPPING',[
  {label:'CURRENT: '+current.toUpperCase(),skip:true},
  {label:()=> 'Select A Preset · '+arrows(layouts[preset][1]),adjust:cyclePreset,act:applyPreset,
   info:'Left / Right browses presets. Press A to apply the highlighted layout or open Custom Mapping.'},
  {label:'Guided Setup',act:()=>this.guidedMenu(),info:'Set up a controller one button at a time, with a picture showing which button each attack is on.'},
  {label:'Assign Gamepads',act:()=>this.assign(),info:'Choose which connected gamepad is Player 1, Player 2 and so on.'},
  stickRow('left','Left Stick'),stickRow('right','Right Stick'),
  {label:()=> 'UI Buttons · '+arrows(KIInput.BUTTON_STYLES[input.buttonStyle]),adjust:changeStyle,act:()=>changeStyle(1),
   info:'Choose Xbox, PlayStation, Nintendo Switch Pro, Detect, or Keyboard prompts. Detect follows the controller or keyboard in use.'},
  {label:'Restore Pad Default',act:()=>this.confirmReset('controller'),info:'Puts every controller button, the Easy Finisher shortcuts and both sticks back to the SNES Style defaults.'},
  {label:'Restore Keyboard Default',act:()=>this.confirmReset('keyboard'),info:'Puts both keyboard layouts back to their defaults. Controller buttons are not changed.'},
  {label:'Back',act:()=>this.open(2)}
 ],()=>this.open(2),'Modern: X = light punch · Y = medium punch · RB = heavy punch · A = light kick · B = medium kick · RT = heavy kick. Presets change controller buttons; keyboard bindings can be edited separately.',{breaks:[0,4,7]});
  this.owner.menu?.el?.classList.add('controls-menu');if(selection){this.owner.menu.i=selection;this.owner.menu.paint();}}   // the controller picture with button callouts (mainmenu.js decorate, menu-controller.js)
 confirmReset(kind){const input=this.app.input,row=this.owner.menu?.i||0,back=()=>this.controls(row);
  this.show(kind==='controller'?'RESET CONTROLLER?':'RESET KEYBOARD?',[
   {label:'Yes, Restore Defaults',act:()=>{if(kind==='controller')input.resetController();else input.resetKeyboard();back();}},
   {label:'Cancel',act:back}],back,kind==='controller'?'Every controller button, Easy Finisher shortcut and stick setting goes back to the SNES Style defaults.':'Both keyboard layouts go back to their defaults.');}
 // Guided Setup asks for each game action over the controller picture for the selected layout.
 guidedMenu(selection=0){
  this.show('GUIDED SETUP',[
   {label:'Reset To Layout Default',act:()=>this.resetGuidedLayout(),info:'Restore the default button assignments for your last selected controller layout.'},
   {label:'Easy Reach',act:()=>this.easyReach(),info:'Set up Ultimate and Classic Arcade around a few buttons you can comfortably reach. Start with the Xbox layout or choose your own buttons.'},
   {label:'Easy Reach 2',act:()=>this.easyReach2(()=>this.guidedMenu(2)),info:'A fixed Xbox layout built around combos: X starts and advances them, Y adds medium follow-ups, B prefers heavy enders, and A blocks for you. Shows the whole layout before anything changes.'},
   {label:'Configure All',act:()=>this.guided(),info:'Goes through every action and asks you to press the button you want for it.'},
   {label:'Back',act:()=>this.controls(2)}],()=>this.controls(2),'Press each button when asked. Escape on the keyboard cancels at any step.',{cls:'guided-start-menu',marquee:true});
  this.owner.menu.i=selection;this.owner.menu.paint();}
 resetGuidedLayout(){
  const input=this.app.input,current=input.currentLayout(),layout=current==='Custom'?input.defaultLayout():current,back=()=>this.guidedMenu();
  this.show('RESET LAYOUT?',[{label:'Reset Buttons',act:()=>{if(layout==='EZ1')input.setXboxCombat();else if(layout==='EZ2')input.setXboxCombat2();else input.setPreset(layout);back();}},{label:'Cancel',act:back}],back,
   'Restore the '+(layout==='SNES'?'SNES Style':layout)+' button defaults. Keyboard bindings and stick calibration are kept.');
 }
 guidedPanel(){
  const owner=this.owner;
  owner.menu?.close();owner.menu=null;
  if(owner.infoHint)owner.infoHint.hidden=true;
  if(owner.infoBox)owner.infoBox.hidden=true;
  const panel=document.createElement('div');panel.className='guided-setup';owner.root.appendChild(panel);
  return panel;
 }
 // Easy Reach 2: one fixed Xbox layout, shown in full before it is applied
 easyReach2(back=()=>this.controls()){
  const input=this.app.input,leave=()=>back();
  const layout=[
   ['X','Tap to start and advance a combo, including from a jump-in'],['Y','Punch special; during a combo, a medium linker, manual or auto-double as available'],['B','Kick special; during a combo, prefers a heavy ender'],
   ['A','Block: guards high or low for you while held'],['RB','Change special strength (Quick, Medium, Fierce)'],
   ['RT','Ultra during a combo; with a direction, Ultimate'],['RT + Y','Humiliation (when allowed); otherwise an extra special'],
   ['RT + X / A / B','No Mercy 1 / 2 / 3 (when allowed); otherwise an extra special'],['RT + two face buttons','Powered special (KI2 meter)'],
   ['Y + B, X + A, A + B','Fighter-specific specials'],['X + Y, X + B, A + Y','Additional specials where assigned'],
   ['X + Y + A + B','Combo breaker; held while dizzy, shakes it off'],['R3','Select'],['Right stick','Move (the left stick is off)']];
  this.show('EASY REACH 2',[
   {label:'Apply Layout',act:()=>{input.setXboxCombat2();Options.enableEasyReachAssists(this.app);
    this.show('EASY REACH 2 READY',[{label:'Custom Mapping',act:()=>this.bindings('pad',0)},{label:'Back to Controls',act:()=>this.controls()}],()=>this.controls(),
     'Easy Reach 2 is saved. Simplified Combat, Simplified Specials, Easy Combos and Easy Finishers are on. Applying Easy Reach or another layout switches it off.');}},
   ...layout.map(([button,what])=>({label:button+' · '+what,disabled:true})),
   {label:'Cancel',act:leave}],leave,'Nothing changes until Apply Layout. A fighter without a projectile, teleport or reflect uses another special on that pair.');
 }
 easyReach(){
  const input=this.app.input,draft=input.padSnapshot(),bindings={SimpleTapCombo:2,SimplePunchSpecial:3,SimpleKickSpecial:1,NoMercy:0,Ultra:5,Ultimate:0,SimpleStrength:draft.sticks.right==='move'?10:11};
  let strengthCustom=false;
  const steps=[
   ['SimpleTapCombo','Auto Combos','Press once to start. Tap again to continue. The fight briefly slows during the combo to give you more time.'],
   ['SimplePunchSpecial','Punch Special','Press this button for a punch special. Hold forward or back for another punch special when available.'],
   ['SimpleKickSpecial','Kick Special','Press this button for a kick special. Hold forward or back for another kick special when available.'],
   ['NoMercy','No Mercy Finishers','Hold Right, Down or Left for No Mercy 1, 2 or 3. Hold Up for Humiliation.'],
   ['Ultra','Ultra','Press this button during a combo. An early press waits for the first legal Ultra opening.'],
   ['Ultimate','Ultimate','Press it during a combo for Ultimate. It can share the No Mercy button.'],
   ['SimpleStrength','Changing Attack Strength','A stick click is suggested. Each press cycles Quick / Light, Medium and Fierce / Heavy.']
  ];
  const name=button=>button===10?'L3':button===11?'R3':KIInput.padLabel(button,'xbox');
  const movementPicture=()=>movementStick()==='left'?'LS':movementStick()==='right'?'RS':'DPad';
  const B=KIInput.BTN,directions=[['Up',B.Up],['Left',B.Left],['Right',B.Right],['Down',B.Down]];
  let panel;
  const view=()=>panel||=this.guidedPanel();
  const stopCapture=()=>{this.capturing=false;input.capture=null;input.down.clear();};
  const leaveSetup=()=>{stopCapture();panel?.remove();panel=null;};
  const cancel=()=>{leaveSetup();this.guidedMenu(1);};
  const diagram=(towardRight)=>{
   const stick=movementStick(),pad=KIMenuController.PADS.xbox,point=pad.pts[movementPicture()];
   const visual=document.createElement('div');visual.className='easy-reach-visual';
   const stage=document.createElement('div');stage.className='easy-reach-picture-stage';
   const picture=document.createElement('div');picture.className='easy-reach-picture';
   const image=document.createElement('img');image.src=pad.img;image.alt='Xbox controller';picture.appendChild(image);
   const ring=document.createElement('span');ring.className='easy-reach-ring';
   ring.style.left=point[0]*100+'%';ring.style.top=point[1]*100+'%';
   ring.setAttribute('aria-hidden','true');picture.appendChild(ring);
   if(stick){
    const hardware=KIInput.STICK_AXES[stick],pair=axes[stick];
    const vector=code=>{
     const index=hardware.indexOf(Number(code.slice(1,-1))),sign=code.endsWith('-')?-1:1;
     return index===0?[sign,0]:index===1?[0,sign]:null;
    };
    const right=vector(towardRight||pair[0]),down=vector(pair[1]);
    if(right){
     const angle=-Math.atan2(right[1],right[0])*180/Math.PI;
     const reflected=!towardRight&&down&&right[0]*down[1]-right[1]*down[0]<0;
     picture.style.transform=(reflected?'scaleY(-1) ':'')+'rotate('+angle+'deg)';
     picture.dataset.rotation=String(angle);
    }
   }
   stage.appendChild(picture);visual.appendChild(stage);
   const compass=document.createElement('div');compass.className='easy-reach-compass';compass.setAttribute('aria-label','Movement directions');
   for(const [direction,bit]of directions){
    const marker=document.createElement('span');marker.dataset.direction=direction.toLowerCase();marker.dataset.bit=bit;
    marker.textContent=direction;compass.appendChild(marker);
   }
   visual.appendChild(compass);
   return visual;
  };
  const lightDirections=(menu,word)=>{
   for(const marker of menu.easyReachVisual.querySelectorAll('[data-direction]'))marker.classList.toggle('active',!!(word&+marker.dataset.bit));
  };
  const showStage=(title,items,back,description,towardRight)=>{
   const overlay=view();
   this.show(title,items.map(item=>item.label==='Back'?{...item,label:'Previous Step'}:item),back,description,{cls:'easy-reach-stage-menu'});
   overlay.classList.add('easy-reach-stages');
   const menu=this.owner.menu;
   menu.easyReachVisual=diagram(towardRight);
   overlay.replaceChildren(menu.easyReachVisual,menu.el);
  };
  const thresholds={...draft.thresholds},axes={...draft.axes};
  const opposite=code=>code.slice(0,-1)+(code.endsWith('+')?'-':'+');
  const movementStick=()=>movement==='Left Stick'?'left':movement==='Right Stick'?'right':null;
  const percent=value=>Math.round(value*100)+'%';
  let movement=draft.sticks.left==='move'?'Left Stick':draft.sticks.right==='move'?'Right Stick':'D-pad';
  const apply=()=>{
   const pad=input.xboxCombatPad(bindings),sticks={left:movement==='Left Stick'?'move':'off',right:movement==='Right Stick'?'move':'off'};
   for(const direction of ['Up','Down','Left','Right'])pad[direction]=KIInput.DEFAULT_PAD[direction].slice();
   const stick=movementStick(),pair=axes[stick];
   for(const action of KIInput.FINISHERS){
    if(pair)pad[action]=pad[action].map(code=>typeof code==='string'?code.replace(/:a([01])([+-])$/,(_,axis,sign)=>':'+(sign==='+'?pair[+axis]:opposite(pair[+axis]))):code);
    else pad[action]=pad[action].filter(code=>typeof code!=='string'||!/:a[01][+-]$/.test(code));
   }
   input.restorePad({...draft,pad,sticks,thresholds,axes,preset:'EZ1'});input.setEasyReach2(false);
   Options.enableEasyReachAssists(this.app);
   const openMapping=()=>{leaveSetup();this.bindings('pad',0);};
   const openControls=()=>{leaveSetup();this.controls();};
   showStage('EASY REACH READY',[
    {label:'Custom Mapping',act:openMapping},
    {label:'Back to Controls',act:openControls}
   ],openControls,'Easy Reach is saved. Simplified Combat, Simplified Specials, Easy Combos and Easy Finishers are on.');
  };
  const review=()=>showStage('REVIEW EASY REACH',[
   {label:'Apply Layout',act:apply},
   ...steps.map(([action,label],i)=>({label:label+' · '+name(bindings[action]),act:()=>step(i)})),
   {label:'Movement · '+movement,act:()=>movementStep()},
   {label:'Confirm Directions',act:()=>confirmDirections()},
   {label:'Extra Special Chords',act:()=>chordGuide()},
   ...(movementStick()?[{label:'Stick Sensitivity · '+percent(thresholds[movementStick()])+' tilt',act:()=>sensitivityStep()}]:[]),
   {label:'Cancel',act:cancel}
  ],cancel,'Only Apply Layout saves the setup.');
  const movementStep=(note='')=>{
   showStage('SET YOUR MOVEMENT STICK',[
    ...['Left Stick','Right Stick','D-pad'].map(choice=>({label:choice+(choice===movement?' · Current':''),act:()=>{
     movement=choice;
     if(!strengthCustom){
      const clicks=choice==='Right Stick'?[10,11]:[11,10];
      bindings.SimpleStrength=clicks.find(click=>steps.every(([action])=>action==='SimpleStrength'||bindings[action]!==click))??bindings.SimpleStrength;
     }
     if(movementStick())orientationStep();else confirmDirections();
    }})),
    {label:'Back',act:()=>step(steps.length-1)},{label:'Cancel',act:cancel}
   ],()=>step(steps.length-1),[note,'Choose the stick you can reach comfortably. The D-pad also works with either stick selected.'].filter(Boolean).join(' '));
  };
  const chordGuide=()=>{
   const {SimpleTapCombo:x,SimplePunchSpecial:y,SimpleKickSpecial:b,Ultimate:a}=bindings;
   showStage('EXTRA SPECIAL CHORDS',[
    {label:name(x)+' + '+name(y)+' · Extra Punch 1',disabled:true},
    {label:name(a)+' + '+name(x)+' · Extra Punch 2',disabled:true},
    {label:name(a)+' + '+name(b)+' · Extra Kick 1',disabled:true},
    {label:name(b)+' + '+name(y)+' · Extra Kick 2',disabled:true},
    {label:'Back',act:review}
   ],review,'Press both buttons together. Hold forward or back for more moves. An unused slot performs a quick-strength special.');
  };
  const orientationStep=()=>{
   showStage('ADJUST STICK AXIS / TILT',[
    {label:'Keep Current Axes',act:()=>sensitivityStep()},
    {label:'Calibrate Stick Axes',act:()=>axisCapture()},
    {label:'Reset to Standard Axes',act:()=>{const stick=movementStick();axes[stick]=KIInput.defaultStickAxes(stick);sensitivityStep();}},
    {label:'Back',act:()=>movementStep()},{label:'Cancel',act:cancel}
   ],()=>movementStep(),'Hold the controller as you play, including sideways. Show the game which way you want to move right and down.');
  };
  const axisCapture=(right,note='')=>{
   this.capturing=true;input.capturePrev=null;
   const receive=value=>{
    this.capturing=false;input.capture=null;input.down.clear();
    if(value.key==='Escape'){cancel();return;}
    if(value.button===8||!value.axis){orientationStep();return;}
    if(!right){axisCapture(value.axis);return;}
    if(right.slice(0,-1)===value.axis.slice(0,-1)){axisCapture(right,'Choose a different axis for Down.');return;}
    axes[movementStick()]=[right,value.axis];sensitivityStep();
   };
   Object.assign(receive,{pad:true,axes:true,axisThreshold:.25,buttons:i=>i===8});input.capture=receive;
   showStage(right?'TILT TOWARD DOWN':'TILT TOWARD RIGHT',[
    {label:'Cancel Capture',act:()=>receive({})},{label:'Cancel Setup',act:cancel}
   ],()=>receive({}),[note,'Hold the controller as you play. Center the stick, then tilt it in the direction you want. Press View to cancel the capture.'].filter(Boolean).join(' '),right);
  };
  const sensitivityStep=()=>{
   const stick=movementStick(),rates=KIInput.STICK_THRESHOLDS;
   const adjust=delta=>{
    const index=rates.indexOf(thresholds[stick]);
    thresholds[stick]=rates[Math.max(0,Math.min(rates.length-1,index+delta))];
    this.owner.menu.paint();
   };
   showStage('ADJUST STICK DEADZONE',[
    {label:()=> 'Movement starts past '+percent(thresholds[stick])+' tilt',adjust,act:()=>adjust(-1)},
    {label:'Use Default (50%)',act:()=>{thresholds[stick]=.5;this.owner.menu.paint();}},
    {label:'Calibrate Stick Axes',act:()=>orientationStep()},
    {label:'Continue',act:()=>confirmDirections()},{label:'Back',act:()=>orientationStep()},{label:'Cancel',act:cancel}
   ],()=>orientationStep(),'Tilt the '+movement.toLowerCase()+' to test it. Use D-pad Left or Right to adjust. Lower percentages need less movement.');
   const menu=this.owner.menu;
   menu.stickPreview=true;
   const display=document.createElement('p');
   display.className='menu-subtitle';
   menu.el.querySelector('.menu-subtitle').after(display);
   const B=KIInput.BTN;
   const names=[['Left',B.Left],['Right',B.Right],['Up',B.Up],['Down',B.Down]];
   const update=()=>{
    if(this.owner.menu!==menu||!display.isConnected)return;
    const pad=input.players()[0],word=KIInput.stickMovement(pad,stick,thresholds[stick],axes[stick]);
    lightDirections(menu,word);
    const [x,y]=KIInput.stickPosition(pad,stick,axes[stick]);
    const active=names.filter(([,bit])=>word&bit).map(([label])=>label).join(' + ');
    const status=pad?'Horizontal '+percent(x)+' · Vertical '+percent(y)+' · '+(active||'No movement'):
     'Connect a controller assigned to Player 1 to test the stick.';
    if(display.textContent!==status)display.textContent=status;
    requestAnimationFrame(update);
   };
   update();
  };
  const confirmDirections=()=>{
   const stick=movementStick(),B=KIInput.BTN,dirs=[['Left',B.Left,14],['Right',B.Right,15],['Up',B.Up,12],['Down',B.Down,13]];
   const goal=B.Left|B.Right|B.Up|B.Down;
   let seen=0,active=0;
   showStage('CONFIRM LEFT, RIGHT, UP AND DOWN',[
    {label:'Continue to Review',disabled:true,act:review},
    ...(stick?[{label:'Recalibrate Stick',act:()=>axisCapture()},{label:'Adjust Deadzone',act:()=>sensitivityStep()}]:[]),
    {label:'Skip Direction Check',act:review},{label:'Back',act:()=>stick?sensitivityStep():movementStep()},{label:'Cancel',act:cancel}
   ],()=>stick?sensitivityStep():movementStep(),'Move in each direction. Check that the highlighted direction matches the way you intended to move.');
   const menu=this.owner.menu;
   menu.stickPreview=true;
   const status=menu.easyReachVisual.querySelector('.easy-reach-compass');
   status.classList.add('easy-reach-directions');status.setAttribute('role','status');
   const update=()=>{
    if(this.owner.menu!==menu||!status.isConnected)return;
    const pad=input.players()[0];
    const word=stick?KIInput.stickMovement(pad,stick,thresholds[stick],axes[stick]):
     dirs.reduce((bits,[,bit,button])=>pad?.buttons[button]?.pressed?bits|bit:bits,0);
    if(word!==active){
     active=word;
     lightDirections(menu,word);
     // Check cardinal directions individually so hitting a diagonal cannot confirm two steps.
     if(dirs.some(([,bit])=>word===bit))seen|=word;
     for(const item of status.children){
      const label=directions.find(([,bit])=>bit===+item.dataset.bit)[0];
      const text=label+((seen&+item.dataset.bit)?' ✓':'');
      if(item.textContent!==text)item.textContent=text;
     }
     if(seen===goal&&menu.items[0].disabled){
      menu.items[0].disabled=false;
      menu.rows[0].classList.remove('disabled');menu.rows[0].setAttribute('aria-disabled','false');
      menu.i=0;menu.paint();
     }
    }
    requestAnimationFrame(update);
   };
   update();
  };
  const step=(index,note='')=>{
   if(index>=steps.length){stopCapture();movementStep(note);return;}
   const [action,label,description]=steps[index],pad=KIMenuController.PADS.xbox;
   const buttonPanel=view();
   this.owner.menu?.close();this.owner.menu=null;
   buttonPanel.classList.remove('easy-reach-stages');
   const point=pad.pts[pad.names[bindings[action]]];
   buttonPanel.innerHTML='<div class="gs-title">EASY REACH · '+(index+1)+' / '+steps.length+'</div>'+
    '<div class="gs-pad"><img src="'+pad.img+'" alt="Xbox controller">'+
    (point?'<div class="gs-ring" style="left:'+point[0]*100+'%;top:'+point[1]*100+'%"></div>':'')+'</div>'+
    '<div class="gs-what">Set your button for <b>'+label+'</b></div>'+
    '<div class="gs-now"></div><div class="gs-note" role="status"></div><div class="gs-keys"></div>';
   buttonPanel.querySelector('.gs-now').textContent=description;
   buttonPanel.querySelector('.gs-note').textContent=note;
   const buttons=buttonPanel.querySelector('.gs-keys');
   const add=(label,act)=>{
    const button=document.createElement('button');button.type='button';button.textContent=label;button.onclick=act;buttons.appendChild(button);
   };
   const next=message=>{KIMenu.onMove?.();step(index+1,message);};
   const keep=()=>next();
   const back=()=>index?step(index-1):cancel();
   add('Keep '+name(bindings[action]),keep);
   if(!index)add('Use Xbox Defaults',()=>{stopCapture();if(movementStick())sensitivityStep();else confirmDirections();});
   else add('Previous Step',back);
   add('Cancel Setup',cancel);
   const hints=document.createElement('div');hints.className='gs-now';
   hints.textContent='Press the button you want. Menu keeps the highlighted button. View goes back. Escape cancels.';
   buttonPanel.appendChild(hints);
   this.capturing=true;input.capturePrev=null;
   const receive=value=>{
    const button=value.button;
    if(value.key==='Escape'){cancel();return;}
    if(value.key==='Enter'||button===9){keep();return;}
    if(button===8){back();return;}
    if(button===undefined){step(index,note);return;}
    const shares=other=>[action,other].includes('NoMercy')&&[action,other].includes('Ultimate');
    const taken=steps.find(([other])=>other!==action&&!shares(other)&&bindings[other]===button);
    if(taken&&steps.some(([other])=>other!==action&&bindings[other]===bindings[action])){
     step(index,name(button)+' is already used for '+taken[1]+'. Choose another button.');return;
    }
    if(taken){
     const previous=bindings[action];
     for(const [other]of steps)if(other!==action&&bindings[other]===button&&!shares(other))bindings[other]=previous;
    }
    if(action==='SimpleStrength'||taken?.[0]==='SimpleStrength')strengthCustom=true;
    bindings[action]=button;
    next(taken?taken[1]+' moved to '+name(bindings[taken[0]])+'.':'');
   };
   Object.assign(receive,{pad:true,buttons:i=>i<=11||i>=16});
   input.capture=receive;
  };
  step(0);
 }
 guided(){const input=this.app.input,before=input.padSnapshot(),pad=KIMenuController.PADS[KIMenuController.which(input.currentLayout()==='Custom'?input.defaultLayout():input.currentLayout())];
  const icon=(k,s)=>globalThis.KIMoveIcons?.button(k,s)||k+s;
  const STEPS=[['Up','Up','dir'],['Down','Down','dir'],['Left','Left','dir'],['Right','Right','dir'],
   ['R','Quick Punch',icon('P','Q')],['Y','Medium Punch',icon('P','M')],['X','Fierce Punch',icon('P','F')],
   ['L','Quick Kick',icon('K','Q')],['B','Medium Kick',icon('K','M')],['A','Fierce Kick',icon('K','F')],
   ['Start','Pause / Menu'],['Select','Select / View'],['Taunt','Taunt (Ultimate)',null,true]]
   .concat(this.app.easyFinishers?.()?FINISH_ACTIONS.map(([a,l])=>[a,l,null,true]):[]);
  const out=JSON.parse(JSON.stringify(before.pad)),sticks=Object.assign({},before.sticks),used=new Map();let i=0,note='';
  const el=this.guidedPanel();
  const nameOf=code=>{if(typeof code==='number'){if(code>=12&&code<=15)return ['D-pad ↑','D-pad ↓','D-pad ←','D-pad →'][code-12];return pad.names[code]||KIInput.bindingName(code);}return KIInput.bindingName(code);};
  const finish=ok=>{this.capturing=false;input.capture=null;input.down.clear();el.remove();
   if(ok){// a stick bound in its usual directions just moves (its role); bound any other way, its role is Off and the bindings drive it
    for(const [stick,[x,y]] of Object.entries(KIInput.STICK_AXES)){const std={Left:'a'+x+'-',Right:'a'+x+'+',Up:'a'+y+'-',Down:'a'+y+'+'};
     const dirs=['Up','Down','Left','Right'],mine=dirs.filter(d=>out[d].some(c=>KIInput.stickOf(c)===stick));if(!mine.length)continue;
     if(dirs.every(d=>out[d].includes(std[d]))){sticks[stick]='move';for(const d of dirs)out[d]=out[d].filter(c=>c!==std[d]);}else sticks[stick]='off';}
    input.restorePad({pad:out,sticks,preset:'Custom'});}
   this.controls(2);};
  const paint=()=>{const [,label,glyph,optional]=STEPS[i];
   const what=glyph==='dir'?'<span>Push</span> <b>'+label+'</b> <span>on the stick or D-pad you want to move with</span>':'<span>Set your button for</span> '+(glyph?'<span class="gs-glyph">'+glyph+'</span> ':'')+'<b>'+label+'</b>';
   el.innerHTML='<div class="gs-title">GUIDED SETUP · '+(i+1)+' / '+STEPS.length+'</div><div class="gs-pad"><img src="'+pad.img+'" alt=""></div>'+
    '<div class="gs-what">'+what+'</div>'+
    '<div class="gs-note">'+note+'</div><div class="gs-keys">'+(optional?'<span>Start (as just set) skips this one</span>':'')+'<span>Escape cancels</span></div>';
   arm();};
  const arm=()=>{this.capturing=true;input.capturePrev=null;const cap=v=>{
    if(v.key!==undefined){if(v.key==='Escape'){finish(false);return;}arm();return;}
    const code=v.button!==undefined?v.button:v.axis;if(code===undefined){arm();return;}
    const [action,label,glyph,optional]=STEPS[i];
    if(optional&&out.Start?.includes(code)&&used.get(code)==='Start'){out[action]=[];next();return;}
    const other=used.get(code);if(other&&!(action==='Taunt'&&other==='Select')){note=nameOf(code)+' · '+KILang.t('Already used')+': '+KILang.t(STEPS.find(s=>s[0]===other)[1])+' · '+KILang.t('Press another button.');paint();return;}
    // the new list: the pressed control; a direction set from a stick keeps its D-pad button (when free) so both work
    let codes=[code];if(glyph==='dir'&&typeof code!=='number'){const dp=KIInput.DEFAULT_PAD[action][0];if(!used.has(dp))codes.push(dp);}
    // the control leaves any action it had before (outside this setup), as Custom Mapping does
    const shared=k=>(action==='Taunt'&&k==='Select')||(action==='Select'&&k==='Taunt');   // Taunt shares Select's button by default
    for(const k in out)if(k!==action&&!shared(k)&&Array.isArray(out[k]))out[k]=out[k].filter(c=>!codes.includes(c));
    out[action]=codes;codes.forEach(c=>used.set(c,action));next();};
   cap.pad=true;cap.axes=true;input.capture=cap;};
  const next=()=>{note='';i++;if(i>=STEPS.length){finish(true);return;}KIMenu.onMove?.();paint();};
  paint();}
 // Controller Assignment: one row per connected controller, Left / Right (or A) moves it to another
 // player slot, swapping with whoever had it. A dot shows while that controller has a button held, so you can tell which is
 // which. Matches use P1 and P2; P3 and up wait on standby. Rebuilds itself when a controller connects or disconnects.
 assign(selection=0){const input=this.app.input,entries=input.playerEntries();
  const short=id=>{const t=id.replace(/\s*\([^)]*\)\s*/g,' ').replace(/\s+/g,' ').trim()||id;return t.length>30?t.slice(0,29)+'…':t;};
  const held=gp=>gp.buttons.some(b=>b.pressed||b.value>.5)||gp.axes.some(a=>Math.abs(a)>.5);
  const rows=entries.map((e,i)=>{const move=d=>{const at=input.playerEntries().findIndex(x=>x.key===e.key),n=input.playerEntries().length;input.setPlayer(e.key,(at+d+n)%n);this.assign(this.owner.menu?.i??0);};
   return {label:()=>{const now=input.playerEntries(),at=now.findIndex(x=>x.key===e.key),gp=now[at]?.gp;return 'P'+(at+1)+(at>1?' (standby)':'')+' · '+short(e.gp.id)+(gp&&held(gp)?'  ●':'');},
    adjust:n=>entries.length>1&&move(n),act:()=>this.padMenu(e.key,i),info:'Left / Right moves this controller to another player. A opens its options, including Forget This Controller. Press a button on a controller to see which row it is.'};});
  if(!rows.length)rows.push({label:'No controllers detected',disabled:true,info:'Connect a controller and press any button on it.'});
  rows.push({label:'Forget All Controllers',disabled:!(input.padSlots||[]).length,act:()=>{input.forgetAllPads();this.assign(this.owner.menu?.i??0);},info:'Clears every saved player slot. Controllers then take players in the order they connected.'});
  this.show('ASSIGN GAMEPADS',rows.concat({label:'Back',act:()=>this.controls(3)}),()=>this.controls(3),'Player 1 and Player 2 play in matches; more controllers wait on standby. Press a button on a controller to light its row.');
  const m=this.owner.menu;m.i=Math.min(selection,m.items.length-1);m.paint();
  const count=entries.map(e=>e.key).join('|');clearInterval(this.assignTimer);
  this.assignTimer=setInterval(()=>{if(this.owner.menu!==m){clearInterval(this.assignTimer);return;}if(input.playerEntries().map(e=>e.key).join('|')!==count)this.assign(m.i);else m.paint();},150);}
 // one controller: put it on a player, or forget it (its saved slot is dropped and it is hidden until it is pressed again;
 // a stale copy left by unplugging and replugging is never pressed, so it stays gone)
 padMenu(key,row){const input=this.app.input,at=()=>input.playerEntries().findIndex(x=>x.key===key),n=input.playerEntries().length,back=()=>this.assign(row);
  if(at()<0){back();return;}
  const name=input.playerEntries()[at()].gp.id.replace(/\s*\([^)]*\)\s*/g,' ').replace(/\s+/g,' ').trim();
  this.show('P'+(at()+1)+' CONTROLLER',[
   {label:'Make Player 1',disabled:at()===0,act:()=>{input.setPlayer(key,0);back();}},
   {label:'Make Player 2',disabled:at()===1||n<2,act:()=>{input.setPlayer(key,1);back();}},
   {label:'Forget This Controller',act:()=>{input.forgetPad(key);this.assign(0);},info:'Removes it from the list and drops its saved player slot, and keeps it out in later sessions too (handy for a virtual controller such as vJoy). Pressing a button on it brings it back after the others. Also use this on a copy left behind after unplugging and replugging.'},
   {label:'Back',act:back}],back,name);}
 custom(){this.show('CUSTOM MAPPING',[{label:'Player 1 Controller',act:()=>this.bindings('pad',0)},{label:'Player 2 Controller',act:()=>this.bindings('pad',1)},{label:'Xbox Finisher Shortcuts',act:()=>{this.app.input.setXboxFinishers();const profile=this.app.arcadeProfile;profile.state.finisherShortcuts=true;profile.save();this.bindings('pad',0);}},{label:'Player 1 Keyboard',act:()=>this.bindings('key',0)},{label:'Player 2 Keyboard',act:()=>this.bindings('key',1)},{label:'Back',act:()=>this.controls()}],()=>this.controls());}
 finisherBinding(action,label,back,player){
  const input=this.app.input;
  const menu=()=>this.finisherBinding(action,label,back,player);
  const save=code=>{input.setPad(action,code,player);back();};
  const prompt=(title,accept,axes,buttons,description)=>{
   this.capturing=true;
   const capture=value=>{
    this.capturing=false;input.capture=null;input.down.clear();
    const code=value.axis??value.button;
    if(code===undefined)menu();else accept(code);
   };
   Object.assign(capture,{pad:true,axes,buttons,player});input.capturePrev=null;input.capture=capture;
   this.show(title,[{label:'Cancel',act:()=>capture({})}],()=>capture({}),description);
  };
  this.show(label,[
   {label:'Button or Stick',act:()=>prompt('PRESS A BUTTON OR STICK',save,true)},
   {label:'Button + Direction',act:()=>prompt('PRESS A BUTTON',button=>
    prompt('CHOOSE A DIRECTION',direction=>save('chord:'+button+':'+direction),true,i=>i>=12&&i<=15,
     'Move the stick or press a D-pad direction. In a fight, hold that direction and press the button.'),false,i=>i<12||i>15)},
   {label:'Back',act:back}
  ],back);
 }
 // Easy Finishers adds six controller shortcuts to Custom Mapping.
 bindings(kind,player){const input=this.app.input,back=()=>this.pauseAccess?this.pauseController():this.custom(),fin=kind==='pad'&&!!this.app.easyFinishers?.(),assist=this.pauseAccess?[]:[['SimpleCombo','Combo (Simplified Combat)'],['SimpleSpecial','Special (Simplified Combat)'],['SimplePower','Powered Move (Simplified Combat)'],['SimpleTapCombo','Tap Combo (Simplified Combat)'],['SimplePunchSpecial','Punch Special (Simplified Combat)'],['SimpleKickSpecial','Kick Special (Simplified Combat)'],['SimpleStrength','Cycle Special Strength (Simplified Combat)'],['SimpleBlock','Block (Easy Reach 2)']];this.show('PLAYER '+(player+1)+(kind==='pad'?' CONTROLLER':' KEYBOARD'),ACTIONS.concat(assist,fin?FINISH_ACTIONS:[]).map(([action,label])=>({label:label+' · '+(kind==='pad'?(input.padFor(player)[action]||[]).map(KIInput.bindingName).join(', ')||'none':(input.keys[player][action]||[]).join(', ')||'none'),act:()=>{
  if(fin&&KIInput.FINISHERS.includes(action)){this.finisherBinding(action,label,()=>this.bindings(kind,player),player);return;}
  this.capturing=true;const capture=value=>{this.capturing=false;input.capture=null;input.down.clear();if(kind==='pad'&&value.button!==undefined)input.setPad(action,value.button,player);if(kind==='pad'&&value.axis)input.setPad(action,value.axis,player);if(kind==='key'&&value.key&&value.key!=='Escape')input.setKey(player,action,value.key);this.bindings(kind,player);};const stick=kind==='pad';capture.pad=kind==='pad';capture.axes=stick;capture.player=player;input.capturePrev=null;input.capture=capture;
  this.show('PRESS '+(kind==='pad'?(stick?'A BUTTON OR STICK':'A CONTROLLER BUTTON'):'A KEY'),[{label:'Cancel',act:()=>capture({})}],()=>capture({}),'Mapping '+label+'. Escape cancels. Press and release the desired '+(stick?'button, or push a stick.':'button.'));
 }})).concat({label:'Back',act:back}),back);}
 choices(title,values,value,choose,back){this.show(title,values.map(([v,label])=>({label:label+(v===value?' · Current':''),act:()=>{choose(v);back();}})).concat({label:'Back',act:back}),back);}
 folder(kind,selection=9,afterInstall){
  const input=document.createElement('input');
  input.type='file';input.multiple=true;input.webkitdirectory=true;input.accept='.png,.webp';
  input.onchange=()=>{
   if(!input.files?.length)return;
   try{
    KITextureSource.install(kind,[...input.files]);
    this.app.tex.dropMatching(/arcade\/art\/kinst2?\/fighters/);
    this.folderError=null;
    afterInstall?.();
   }catch(error){this.folderError=error.message;}
   this.graphics(selection);
  };
  input.click();
 }
 artSources(){this.graphics(5);}
 // DUMP_ROW: the Dump Arcade Disk Art row of graphics(), where its result / error message (info) is shown
 dumpArt(){
  const DUMP_ROW=8;
  if(!window.showDirectoryPicker){this.dumpStatus='This browser cannot write to folders. Use Chrome or Edge.';return this.graphics(DUMP_ROW);}
  // only a cancelled folder picker is silent; anything that goes wrong after a folder is picked is shown on the row
  window.showDirectoryPicker({id:'ki-art-dump',mode:'readwrite'}).then(async root=>{
   try{
    if(root.requestPermission&&await root.requestPermission({mode:'readwrite'})!=='granted')throw Error('the browser did not allow writing to '+root.name);
    let status='Reading the disk images...';
    this.show('DUMPING ART FROM DISK',[{label:()=>status,act:()=>{}}],()=>{},'Both games, every fighter, costumes 0-5. Keep this screen open.');
    const files=await KIDirectStream.dump(root,{progress:p=>{status=p.done+' / '+p.total+' fighter sets · '+p.files+' PNGs';this.owner.menu?.paint();}});
    this.dumpStatus=files+' PNGs written to '+root.name+'. Choose Dumps under Set Art Asset Folders to use this folder.';
   }catch(error){console.error('Dump Arcade Disk Art:',error);this.dumpStatus='Dump failed: '+error.name+': '+error.message;}
   this.graphics(DUMP_ROW);
  },error=>{if(error.name!=='AbortError'){this.dumpStatus='Could not open a folder: '+error.message;this.graphics(DUMP_ROW);}});
 }
 graphics(selection=1){
  const app=this.app;
  const cycle=(values,current,set)=>direction=>{
   const index=values.indexOf(current());
   set(values[(index+direction+values.length)%values.length]);
   this.owner.menu.paint();
  };
  const resolutionNames={.5:'0.5x Fastest',.75:'0.75x Faster',1:'1x Display Resolution',1.5:'1.5x Super Sampling',2:'2x Capped 4k'};
  const resolution=cycle(app.renderScales,()=>app.renderScale,value=>app.setRenderScale(value));
  const msaa=()=>{KIGL.setMsaa(!KIGL.msaa());this.owner.menu.paint();};
  const smoothing=cycle([0,2,3,1],()=>app.gl.filter,value=>app.setFilter(value));
  const sourceNames={stream:'Direct From Arcade Disk',png:'Dumped Art',custom:'Custom Art'};
  const source=cycle(['stream','png','custom'],()=>app.artSource(),value=>{
   if(value==='custom'&&!app.has4x())this.folder('upscale',7,()=>app.setArtSource('custom'));
   else app.setArtSource(value);
  });
  this.assetFolderChoice||='default';
  const folderNames={default:'Default',original:'Dumps',upscale:'Custom'};
  const folders=cycle(['default','original','upscale'],()=>this.assetFolderChoice,value=>{this.assetFolderChoice=value;});
  const folderPath=()=>this.assetFolderChoice==='default'?'/arcade/art/':KITextureSource.path(this.assetFolderChoice);
  const chooseFolder=()=>{
   const kind=this.assetFolderChoice==='default'?'original':this.assetFolderChoice;
   this.folder(kind,11,()=>{if(this.assetFolderChoice==='default')this.assetFolderChoice='original';});
  };
  this.show('GRAPHICS OPTIONS',[
   {label:'Resolution',cls:'mi-head',skip:true},
   {label:()=>arrows(resolutionNames[app.renderScale]),cls:'mi-sub',adjust:resolution,act:()=>resolution(1),
    info:'0.5x and 0.75x draw fewer pixels than your display: a softer picture, much lighter on a weak or built-in graphics card. 1.5x and 2x draw more for a sharper one.'},
   {label:'Smoothing Filter',cls:'mi-head',skip:true},
   {label:()=>arrows(SMOOTHING[app.gl.filter]),cls:'mi-sub',adjust:smoothing,act:()=>smoothing(1)},
   {label:'Edge Smoothing (MSAA)',cls:'mi-head',skip:true},
   {label:()=>arrows((KIGL.msaa()?'On':'Off')+(KIGL.msaa()!==app.gl.msaa?' · reload to apply':'')),cls:'mi-sub',adjust:msaa,act:msaa,info:'Smooths the edges of rotated sprites only; the art itself is unaffected. Off saves a little GPU time every frame. Takes effect the next time the page loads.'},
   {label:'Fighter Art',cls:'mi-head',skip:true},
   {label:()=>arrows(sourceNames[app.artSource()]),cls:'mi-sub',adjust:source,act:()=>source(1),info:()=>KIArtSources.desc[app.artSource()]},
   {label:'Dump Arcade Disk Art',act:()=>this.dumpArt(),info:()=>this.dumpStatus||'Writes every fighter and costume as PNGs into a folder you choose, straight from the arcade disk images.'},
   {label:'Set Art Asset Folders',cls:'mi-head',skip:true},
   {label:()=>arrows(folderNames[this.assetFolderChoice]),cls:'mi-sub',adjust:folders,act:()=>{
    if(this.assetFolderChoice==='default'){
     KITextureSource.clear('original');KITextureSource.clear('upscale');
     app.tex.dropMatching(/arcade\/art\/kinst2?\/fighters/);
    }else chooseFolder();
   },info:'Left / Right chooses a folder type. Select Default to restore the supplied folders.'},
   {label:folderPath,cls:'mi-sub graphics-path',act:chooseFolder,info:()=>this.folderError||'Select to choose a folder. Browser folder access lasts for this session. The browser shows relative folder paths.'},
  ],()=>this.display(0),null,{breaks:[0,6],marquee:true,cls:'graphics-menu'});
  this.owner.menu.i=selection;this.owner.menu.paint();
 }
 assetFolders(){this.graphics(10);}
 resources(selection=0,back=()=>this.display(1)){
  const app=this.app,cache=app.tex;
  // the graphics card and API KI Ultimate.exe opens the game window with: saved through the local server in
  // launcher.json (serve.ps1 /api/launcher/settings), read by the launcher when it next starts the browser
  if(this.launcherCfg===undefined){
   this.launcherCfg=null;
   fetch('api/launcher/settings',{cache:'no-store',headers:{'X-KI-Ultimate':'1'}}).then(r=>r.ok?r.json():null).then(s=>{
    if(!s?.ok)return;
    this.launcherCfg=s;Options.launcherAtStart||={gpu:s.gpu||'high',angle:s.angle||'auto'};this.owner.menu?.paint();
   }).catch(()=>{});
  }
  // Automatic (saved as high) asks for the high-performance card (Launcher.cs GpuFlags). With two or more cards each is
  // listed by name (serve.ps1 GpuCards), unless KI Ultimate.exe is too old to use one. auto (the browser's choice) is
  // offered only to a player who had it saved
  const launcherDefault={gpu:'high',angle:'auto'},oldExe=()=>!!this.launcherCfg?.launcher&&!this.launcherCfg.cardPick;
  const gpuNames=()=>{
   const cards=this.launcherCfg?.gpuCards||[],names={high:'Automatic'};
   if(cards.length>1&&!oldExe())for(const card of cards)names[card.id]=card.name.replace(/\((R|TM)\)/gi,'').replace(/\s+/g,' ').trim();
   if(['auto','low'].includes(Options.launcherAtStart?.gpu))names.auto='Browser\'s Choice';
   return names;
  };
  // Vulkan and OpenGL cannot be told which card to use
  const cardIgnored=()=>/^card:/.test(this.launcherCfg?.gpu||'')&&['vulkan','gl'].includes(this.launcherCfg?.angle);
  const angleNames={auto:'Automatic',d3d11:'Direct3D 11',d3d11on12:'Direct3D 12',vulkan:'Vulkan',gl:'OpenGL'};
  const launcherRow=(head,key,names,info)=>{
   const table=()=>typeof names==='function'?names():names;
   // gpu low (older builds) sent nothing, so it was the browser's choice all along; a card no longer in the PC is Automatic
   const known=v=>{if(key==='gpu'&&v==='low')v='auto';return v&&v in table()?v:launcherDefault[key];},current=()=>known(this.launcherCfg?.[key]);
   const adjust=direction=>{
    const cfg=this.launcherCfg;if(!cfg)return;
    const values=Object.keys(table()),value=values[(values.indexOf(current())+direction+values.length)%values.length];
    cfg[key]=value;this.launcherError=null;this.owner.menu.paint();
    fetch('api/launcher/settings',{method:'POST',cache:'no-store',headers:{'X-KI-Ultimate':'1','Content-Type':'application/json'},body:JSON.stringify({[key]:value})})
     .then(r=>r.json()).then(s=>{if(s?.ok)Object.assign(cfg,s);else this.launcherError='Could not save: '+(s?.error||'the server refused');this.owner.menu.paint();})
     .catch(error=>{this.launcherError='Could not save: '+error.message;this.owner.menu.paint();});
   };
   const label=()=>!this.launcherCfg?'Only with KI Ultimate.exe':arrows(table()[current()]+(key==='gpu'&&cardIgnored()?' · needs Direct3D':Options.launcherAtStart&&current()!==known(Options.launcherAtStart[key])?' · reopen the game to apply':''));
   const note=()=>this.launcherError||(!this.launcherCfg?'Needs the game\'s own server (KI Ultimate.exe or Play KI Ultimate.bat on Windows).':
    info()+' Takes effect the next time KI Ultimate.exe opens the game.'+(this.launcherCfg.launcher?'':' This copy has no KI Ultimate.exe: in your own browser, pick the card in Windows Settings › System › Display › Graphics instead.'));
   return [{label:head,cls:'mi-head',skip:true},{label,cls:'mi-sub',adjust,act:()=>adjust(1),info:note}];
  };
  const choice=[
   ...launcherRow('Use Graphics Card','gpu',gpuNames,()=>'Automatic asks for the faster card. Pick a card by name to always use that one. Now drawing on '+KIGL.shortName(app.gl.renderer)+'.'+
    (cardIgnored()?' Vulkan and OpenGL ignore the chosen card: set Drawing API to Automatic or Direct3D.':'')+
    (oldExe()?' Picking a card by name needs the newest KI Ultimate.exe: run the latest installer.':'')),
   ...launcherRow('Drawing API','angle',angleNames,()=>'What the browser turns the game\'s WebGL drawing into. Automatic is Direct3D 11, the most tested; try another if the game draws wrongly or slowly on your card.')
  ];
  const rows=(label,values,current,set)=>{
   const adjust=direction=>{
    const index=values.indexOf(current());
    set(values[(index+direction+values.length)%values.length]);
    this.owner.menu.paint();
   };
   const text=()=>label==='Rendering cadence'?(current()?current()+' FPS':'Display rate'):current()+' MB';
   return [{label,cls:'mi-head',skip:true},{label:()=>arrows(text()),cls:'mi-sub',adjust,act:()=>adjust(1),info:label==='Rendering cadence'?'How often the picture is redrawn. The game itself always runs at 60 steps a second; Display rate redraws on every frame your monitor shows.':undefined}];
  };
  this.show('HARDWARE SETTINGS',[
   {label:'System Readout',act:()=>this.systemReadout(()=>this.resources(0,back)),info:'Read-only display, renderer, processor, memory and texture usage details.'},
   ...rows('GPU texture cache',[64,128,256,512,1024],()=>Math.round(cache.budget/1048576),value=>app.setCacheBudget('gpu',value)),
   ...rows('RAM decoded cache',[256,512,1024,2048],()=>Math.round(cache.ramBudget/1048576),value=>app.setCacheBudget('ram',value)),
   ...rows('Rendering cadence',app.renderRates,()=>app.renderFPS,value=>app.setRenderFPS(value)),
   ...choice
  ],back,null,{cls:'hardware-menu'});
  this.owner.menu.i=selection;this.owner.menu.paint();
 }
 // Display > Performance Helpers: Menu VFX and the Slowdown Guard rows
 performanceHelpers(){const app=this.app,paint=()=>this.owner.menu.paint(),
  menuVfx=()=>{app.setMenuVfx(app.menuVfx?0:1);paint();};
  this.show('PERFORMANCE HELPERS',[
   {label:()=> 'Menu VFX · '+arrows(app.menuVfx?'On':'Off'),adjust:menuVfx,act:menuVfx,
    info:'Toggle the animated flames, smoke and VHS effects behind the menu.'},
   // Slowdown Guard (perf-guard.js): temporary effects and optional graphics reductions
   {label:'Slowdown Guard',cls:'mi-head',skip:true},
   {label:()=>{const g=globalThis.KIPerfGuard;return arrows(!g?'Not available':(g.enabled()?'On':'Off')+(g.dropped.size?' · '+g.dropped.size+' turned off':''));},cls:'mi-sub',
    adjust:()=>{const g=globalThis.KIPerfGuard;if(g){g.setEnabled(!g.enabled());this.owner.menu.paint();}},act:()=>{const g=globalThis.KIPerfGuard;if(g){g.setEnabled(!g.enabled());this.owner.menu.paint();}},
    info:()=>{const g=globalThis.KIPerfGuard,names={weather:'stage weather',particles:'Extra hit effects',menuVfx:'menu fire and smoke',ladderEffects:'extra ladder effects',upscales:'Upscaled fighter art',supersample:'Supersampling'};
     return 'Stage weather can turn off during a match. Outside a match, the guard asks first. Effects return after the match.'+
      (g?.dropped.size?' Currently off: '+[...g.dropped].map(n=>names[n]).join(', ')+'.':'');}},
   ...(!globalThis.KIPerfGuard?[]:[{
    label:()=>'Keep Effects On · '+arrows(KIPerfGuard.keepEffects?'On':'Off'),
    act:()=>{KIPerfGuard.setKeepEffects(!KIPerfGuard.keepEffects);this.owner.menu.paint();},
    adjust:()=>{KIPerfGuard.setKeepEffects(!KIPerfGuard.keepEffects);this.owner.menu.paint();},
    info:'Restore effects turned off by the Slowdown Guard and keep them on until the game closes.'
   }])
  ],()=>this.display(3),null,{cls:'hardware-menu'});
 }
 systemReadout(back=()=>this.resources()){
  const app=this.app,cache=app.tex;
  // what the browser reports about the machine (read-only rows). The WebGPU adapter name arrives async and repaints.
  if(this.gpuAdapter===undefined){this.gpuAdapter=null;navigator.gpu?.requestAdapter?.().then(a=>{this.gpuAdapter=a?(a.info?.description||a.info?.vendor||'available'):'none';this.owner.menu?.paint();}).catch(()=>{this.gpuAdapter='none';});}
  const mb=b=>Math.round(b/1048576)+' MB';
  // read-only rows (what the browser reports): shown, never selected
  const hw={
   card:[{label:'Graphics card',cls:'mi-head',skip:true},
    {label:()=>KIGL.shortName(app.gl.renderer)+(app.gl.software?' · SOFTWARE RENDERING':globalThis.KIPerfGuard?.card?.wrong?' · FASTER '+KIPerfGuard.card.fastName.toUpperCase()+' CARD UNUSED':''),cls:'mi-sub',skip:true}],   // the wrong-card check: perf-guard.js
   api:[{label:'Graphics API',cls:'mi-head',skip:true},
    {label:()=>app.gl.api+(app.gl.software?' · software':' · accelerated')+' · WebGPU '+(navigator.gpu?(this.gpuAdapter||'checking'):'none'),cls:'mi-sub',skip:true}],
   display:[{label:'Display',cls:'mi-head',skip:true},
    {label:()=>(app.displayHz?Math.round(app.displayHz)+' Hz':'measuring')+' · canvas '+app.gl.canvas.width+'x'+app.gl.canvas.height+' · '+(window.devicePixelRatio||1)+'x pixel ratio',cls:'mi-sub',skip:true}],
   cpu:[{label:'Processor and memory',cls:'mi-head',skip:true},
    {label:()=>{const m=performance.memory;return (navigator.hardwareConcurrency||'?')+' threads · system RAM '+(navigator.deviceMemory?(navigator.deviceMemory>=8?'8 GB or more':navigator.deviceMemory+' GB'):'not reported')+(m?' · page heap '+mb(m.usedJSHeapSize)+' of '+mb(m.jsHeapSizeLimit):'');},cls:'mi-sub',skip:true}]
  };
  this.show('SYSTEM READOUT',[
   ...hw.display,...hw.card,...hw.api,...hw.cpu,
   {label:'Resident textures',cls:'mi-head',skip:true},
   {label:()=> (cache.bytes/1048576).toFixed(1)+' MB GPU / '+(cache.ramBytes/1048576).toFixed(1)+' MB RAM',cls:'mi-sub',skip:true},
   {label:'Back',act:back}
  ],back,null,{cls:'hardware-menu',groupPageLimit:3});
 }
 arcade(game){const profile=this.app.arcadeProfile,p=profile.game(game);this.show('KI'+game+' ARCADE',[
  {label:'Freeplay · '+(p.freeplayEnabled?'On':'Off')+(p.earned?'':' · Locked'),disabled:!p.earned,act:()=>{profile.set(game,{freeplayEnabled:!p.freeplayEnabled});this.arcade(game);}},
  {label:'Blood · '+(p.blood?'On':'Off'),act:()=>{profile.set(game,{blood:!p.blood});this.arcade(game);}},
  {label:'Difficulty · '+KIArcadeProfile.LEVELS[p.difficulty],act:()=>this.difficulty(game)},
  ...(game===1&&globalThis.KIRulesetKI1?[{label:()=>'Ruleset · '+arrows(KIRulesetKI1.LABELS[profile.game(1).ruleset]),adjust:()=>{profile.set(1,{ruleset:profile.game(1).ruleset==='snes'?'arcade':'snes'});this.owner.menu.paint();},act:()=>{profile.set(1,{ruleset:profile.game(1).ruleset==='snes'?'arcade':'snes'});this.owner.menu.paint();},info:'SNES Rules make the arcade game play by two Super Nintendo rules: the CPU no longer hits you harder late in the ladder on high difficulty, and it can no longer react to what you do with the joystick. Everything else stays the arcade game. Applies to KI1 Classic (the arcade ladder and Classic Versus) from the next run.'}]:[]),
  ...(game===1?[{label:()=>'Movie Speed · '+arrows(KIBoot.movieSpeed()==='arcade'?'Arcade (estimate)':'Emulator (faster)'),info:'How fast KI1 movies play: victory screens, endings, bios and Video Test clips, in Classic and in Ultimate. The emulated board decodes movie pictures faster than the real one, so they ran fast. Arcade slows decoding to an estimate of the real board (no board was available to time it). Emulator plays them as before. Applies to the next movie.',adjust:()=>{KIBoot.setMovieSpeed(KIBoot.movieSpeed()==='arcade'?'fast':'arcade');this.owner.menu.paint();},act:()=>{KIBoot.setMovieSpeed(KIBoot.movieSpeed()==='arcade'?'fast':'arcade');this.owner.menu.paint();}}]:[]),
  {label:'Back',act:()=>this.gameplay(game-1)}
 ],()=>this.gameplay(game-1),'Freeplay must be unlocked by winning on Hard difficulty.'+(game===1?' Win on Medium to unlock Hard; win on Hard to unlock Extra Hard.':'')+' Changes apply to the next arcade run.');}
 difficulty(game){const p=this.app.arcadeProfile.game(game);this.show('KI'+game+' · DIFFICULTY',KIArcadeProfile.LEVELS.map((label,difficulty)=>({label:label+(!KIArcadeProfile.unlocked(game,p,difficulty)?' · Locked':''),disabled:!KIArcadeProfile.unlocked(game,p,difficulty),act:()=>{this.app.arcadeProfile.set(game,{difficulty});this.arcade(game);}})).concat({label:'Back',act:()=>this.arcade(game)}),()=>this.arcade(game));}
}
// Sound Test labels per game: KI1 names identified by ear by the user, plus uses from the code.
// Fill-in sheet: docs/sound-labels.xlsx (tools/sound-label-sheet.py).
// clip names: a Developer rename (Sound Test, kiu.soundNames in this browser) over the built-in list below
Options.soundNames=()=>{try{return JSON.parse(localStorage.getItem('kiu.soundNames'))||{};}catch{return {};}};
Options.soundName=(game,v)=>Options.soundNames()[game]?.[v]??Options.KNOWN_SOUNDS[game]?.[v];
Options.setSoundName=(game,v,name)=>{const all=Options.soundNames(),t=String(name||'').trim();all[game]||={};if(t)all[game][v]=t;else delete all[game][v];
 try{localStorage.setItem('kiu.soundNames',JSON.stringify(all));}catch{}console.info('Sound Test names (paste into Options.KNOWN_SOUNDS to keep them):',JSON.stringify(all));};
// One-time rename (2026-11-24, user's request): KI2 clips named after the wrong fighter, moved to the fighter whose sound table plays them
// (docs/sound-manifest.html, Mismatches). Applied once per browser to the saved names; a clip renamed to something else since keeps its name.
// Old and new names: docs/sound-names-before-2026-11-24.csv.
Options.SOUND_RENAMES=[{id:'2026-11-24',game:2,list:[[0x135,'FULGORE FX','SPINAL FX'],[0x2BD,'TUSK VO','TJ COMBO VO'],[0x2BE,'TUSK VO','TJ COMBO VO'],[0x2BF,'TUSK VO','TJ COMBO VO'],[0x2C2,'TUSK VO','TJ COMBO VO'],[0x2C8,'TUSK VO','TJ COMBO VO'],[0x2C9,'TUSK VO','TJ COMBO VO'],[0x2CA,'TUSK VO','TJ COMBO VO'],[0x2CC,'TUSK VO','TJ COMBO VO'],[0x2CD,'TUSK VO','TJ COMBO VO'],[0x2CE,'TUSK VO','TJ COMBO VO'],[0x2CF,'TUSK VO','TJ COMBO VO'],[0x2D0,'TUSK VO','TJ COMBO / TUSK VO'],[0x2D1,'TUSK VO','TJ COMBO VO'],[0x2D3,'TUSK VO','TJ COMBO VO'],[0x2D5,'TUSK VO','TJ COMBO VO'],[0x2D7,'TUSK VO','TJ COMBO VO'],[0x2D8,'TUSK VO','TJ COMBO VO'],[0x2D9,'TUSK VO','TJ COMBO VO'],[0x2DA,'TUSK VO','TJ COMBO VO'],[0x2DB,'TUSK VO','TJ COMBO VO'],[0x2DC,'TUSK VO','TJ COMBO VO'],[0x2DD,'TUSK VO','TJ COMBO VO'],[0x2DE,'TUSK VO','TJ COMBO VO'],[0x2E0,'TUSK VO','TJ COMBO VO'],[0x2E1,'TUSK VO','TJ COMBO VO'],[0x482,'GLACIUS FX','JAGO / ORCHID FX'],[0x4A5,'KIM WU VO','ORCHID / KIM WU VO'],[0x4A6,'KIM WU VO','ORCHID VO'],[0x4A7,'KIM WU VO','ORCHID / KIM WU VO'],[0x4A8,'KIM WU VO','ORCHID VO'],[0x4A9,'KIM WU VO','ORCHID VO'],[0x4AA,'KIM WU VO','ORCHID VO'],[0x4AB,'KIM WU VO','ORCHID VO'],[0x4AC,'KIM WU VO','ORCHID VO'],[0x4AD,'KIM WU VO','ORCHID VO'],[0x4AE,'KIM WU VO','ORCHID VO'],[0x4AF,'KIM WU VO','ORCHID VO'],[0x4B0,'KIM WU VO','ORCHID VO'],[0x4B1,'KIM WU VO','ORCHID VO'],[0x4B2,'KIM WU VO','ORCHID VO'],[0x4B3,'KIM WU VO','ORCHID VO'],[0x4B4,'KIM WU VO','ORCHID VO'],[0x4B5,'KIM WU VO','ORCHID VO'],[0x4B6,'KIM WU VO','ORCHID VO'],[0x4B8,'KIM WU VO','ORCHID VO'],[0x4B9,'KIM WU VO','ORCHID VO'],[0x4BA,'KIM WU VO','ORCHID VO'],[0x4BB,'KIM WU VO','ORCHID VO'],[0x4BC,'KIM WU VO','ORCHID VO'],[0x4BD,'KIM WU VO','ORCHID VO'],[0x4BE,'KIM WU VO','ORCHID VO'],[0x16A3,'KIM WU DOWNED','ORCHID DOWNED'],[0x16A5,'ORCHID DOWNED','KIM WU DOWNED']]},
 // 2026-11-24 (user's request): generic names (a fighter + VO, HIT FX) replaced by the suggested names from js/data/sound-banks.js.
 // Old and new: docs/sound-names-before-generic-replace-2026-11-24.csv
 {id:'2026-11-24b',game:2,list:[[0x65,'HIT FX','SFX - Medium Kick Hit #01'],[0x67,'HIT FX','SFX - Quick Kick Hit #01'],[0x68,'HIT FX','SFX - Quick Kick Hit #02'],[0x69,'HIT FX','SFX - Medium Kick Hit #02'],[0x78,'HIT FX','SFX - Fierce Punch Hit'],[0x81,'HIT FX','SFX - Medium Kick Hit #03'],[0x82,'HIT FX','SFX #01'],[0x8B,'HIT FX','SFX #02'],[0xB0,'WULF VO','Exert - Medium Punch #01'],[0xB3,'WULF VO','Exert - Medium Punch #02'],[0xB4,'WULF VO','Exert - Medium Punch #03'],[0xB5,'WULF VO','Exert - Medium Punch #04'],[0xB6,'WULF VO','Exert - Fierce Punch #01'],[0xB8,'WULF VO','Exert - Fierce Punch #02'],[0xB9,'WULF VO','Exert - Fierce Punch #03'],[0xBF,'WULF VO','Exert - Fierce Punch #04'],[0xC4,'WULF VO','Exert - Back Quick Punch'],[0xC6,'WULF VO','Special Move - F B Medium Kick #01'],[0xC7,'WULF VO','Special Move - F B Medium Kick #02'],[0xC8,'WULF VO','Special Move - F B Medium Kick #03'],[0xD7,'FULGORE VO','Pain #01'],[0xD8,'FULGORE VO','Pain #02'],[0xDA,'FULGORE VO','Pain #03'],[0xDB,'FULGORE VO','Pain #04'],[0xDC,'FULGORE VO','Pain #05'],[0xDD,'FULGORE VO','Pain #06'],[0xDE,'FULGORE VO','Pain #07'],[0xDF,'FULGORE VO','Pain #08'],[0xE0,'FULGORE VO','Pain #09'],[0xFC,'FULGORE VO','Exert - Fierce Kick #01'],[0xFD,'FULGORE VO','Exert - Fierce Kick #02'],[0xFE,'FULGORE VO','Exert #01'],[0x104,'FULGORE VO','Exert #02'],[0x13B,'JAGO VO','Special Move - Wind Kick Quick #01'],[0x13D,'JAGO VO','Special Move - Wind Kick Quick #02'],[0x13F,'JAGO VO','Exert #01'],[0x155,'JAGO VO','Special Move - Wind Kick Quick #04'],[0x157,'JAGO VO','Pain #01'],[0x158,'JAGO VO','Pain #02'],[0x159,'JAGO VO','Pain #03'],[0x15A,'JAGO VO','Pain #04'],[0x15B,'JAGO VO','Pain #05'],[0x15C,'JAGO VO','Pain #06'],[0x15D,'JAGO VO','Pain #07'],[0x15E,'JAGO VO','Pain #08'],[0x15F,'JAGO VO','Pain #09'],[0x160,'JAGO VO','Pain #10'],[0x162,'JAGO VO','Pain #01'],[0x163,'JAGO VO','Pain #02'],[0x164,'JAGO VO','Pain #03'],[0x165,'JAGO VO','Pain #04'],[0x167,'JAGO VO','Special Move - Tiger Fury Medium'],[0x168,'JAGO VO','Special Move - Tiger Fury Quick'],[0x169,'JAGO VO','Exert - Parry Move'],[0x29F,'TUSK VO','Exert - Medium Punch #01'],[0x2A0,'TUSK VO','Exert - Medium Punch #01'],[0x2A1,'TUSK VO','Exert - Medium Punch #02'],[0x2A2,'TUSK VO','Exert - Fierce Punch #01'],[0x2A3,'TUSK VO','Exert - Fierce Punch #02'],[0x2A4,'TUSK VO','Exert - Fierce Punch #03'],[0x2A5,'TUSK VO','Special Move - Boot Kick Fierce'],[0x2A7,'TUSK VO','Special Move - Web of Death Fierce'],[0x2A8,'TUSK VO','Pain #01'],[0x2A9,'TUSK VO','Pain #02'],[0x2AA,'TUSK VO','Pain #03'],[0x2AB,'TUSK VO','Pain #04'],[0x2AC,'TUSK VO','Pain #05'],[0x2AD,'TUSK VO','Pain #06'],[0x2AE,'TUSK VO','Pain #07'],[0x2AF,'TUSK VO','Pain #08'],[0x2B0,'TUSK VO','Pain #09'],[0x2B1,'TUSK VO','Pain #10'],[0x2B2,'TUSK VO','Pain #11'],[0x2B3,'TUSK VO','Pain #12'],[0x2BD,'TJ COMBO VO','Exert - Medium Punch #01'],[0x2BE,'TJ COMBO VO','Exert - Medium Punch #02'],[0x2BF,'TJ COMBO VO','Exert - Medium Punch #03'],[0x2C2,'TJ COMBO VO','Exert - Medium Punch #04'],[0x2C8,'TJ COMBO VO','Exert - Fierce Kick #01'],[0x2C9,'TJ COMBO VO','Exert - Fierce Kick #02'],[0x2CA,'TJ COMBO VO','Exert - Fierce Kick #03'],[0x2CC,'TJ COMBO VO','Exert - Fierce Kick #04'],[0x2CD,'TJ COMBO VO','Special Move - Dash Frenzy Fierce #01'],[0x2CE,'TJ COMBO VO','Special Move - Dash Frenzy Fierce #02'],[0x2CF,'TJ COMBO VO','Special Move - Dash Frenzy Fierce #03'],[0x2D0,'TJ COMBO / TUSK VO','Special Move - Dash Frenzy Fierce'],[0x2D1,'TJ COMBO VO','Pain #01'],[0x2D3,'TJ COMBO VO','Pain #02'],[0x2D5,'TJ COMBO VO','Pain #03'],[0x2D7,'TJ COMBO VO','Pain #04'],[0x2D8,'TJ COMBO VO','Pain #05'],[0x2D9,'TJ COMBO VO','Pain #06'],[0x2DA,'TJ COMBO VO','Pain #07'],[0x2DB,'TJ COMBO VO','Pain #08'],[0x2DC,'TJ COMBO VO','Pain #09'],[0x2DD,'TJ COMBO VO','Pain #10'],[0x2DE,'TJ COMBO VO','Pain #11'],[0x2E0,'TJ COMBO VO','Pain #12'],[0x2E1,'TJ COMBO VO','Pain #13'],[0x4A5,'ORCHID / KIM WU VO','Exert - Medium Punch #01'],[0x4A6,'ORCHID VO','Exert - Medium Punch #01'],[0x4A7,'ORCHID / KIM WU VO','Exert - Fierce Punch'],[0x4A8,'ORCHID VO','Exert - Medium Punch #02'],[0x4A9,'ORCHID VO','Exert - Fierce Punch #01'],[0x4AA,'ORCHID VO','Exert - Fierce Punch #02'],[0x4AB,'ORCHID VO','Exert - Fierce Punch #03'],[0x4AE,'ORCHID VO','Special Move - Air Buster Quick'],[0x4AF,'ORCHID VO','Pain #01'],[0x4B0,'ORCHID VO','Pain #02'],[0x4B1,'ORCHID VO','Pain #03'],[0x4B2,'ORCHID VO','Pain #04'],[0x4B3,'ORCHID VO','Pain #05'],[0x4B4,'ORCHID VO','Pain #06'],[0x4B5,'ORCHID VO','Pain #07'],[0x4B6,'ORCHID VO','Pain #08'],[0x4B7,'ORCHID VO','Pain #09'],[0x4B8,'ORCHID VO','Pain #10'],[0x4B9,'ORCHID VO','Pain #11'],[0x4BA,'ORCHID VO','Pain #12'],[0x4BB,'ORCHID VO','Pain #13'],[0x4BC,'ORCHID VO','Pain #14'],[0x4BD,'ORCHID VO','Pain #15'],[0x4BE,'ORCHID VO','Pain #16'],[0x15E7,'MAYA VO','Special Move - F B Fierce Kick #01'],[0x15E8,'MAYA VO','Special Move - F B Fierce Kick #02'],[0x15E9,'MAYA VO','Special Move - F B Fierce Kick #03'],[0x15EA,'MAYA VO','Special Move - Air Mantis Fierce #01'],[0x15EB,'MAYA VO','Special Move - Air Mantis Fierce #02'],[0x15EC,'MAYA VO','Special Move - Air Mantis Fierce #03'],[0x15ED,'MAYA VO','Special Move - Cobra Bite Quick #02'],[0x15EE,'MAYA VO','Special Move - Savage Blades Medium #03'],[0x15EF,'MAYA VO','Special Move - D DB B F Quick Kick'],[0x15F0,'MAYA VO','Pain #01 (+4000)'],[0x15F1,'MAYA VO','Pain #02 (+4000)'],[0x15F2,'MAYA VO','Pain #03 (+4000)'],[0x15F3,'MAYA VO','Pain #04 (+4000)'],[0x15F4,'MAYA VO','Pain #05 (+4000)'],[0x15F5,'MAYA VO','Pain #06 (+4000)'],[0x15F6,'MAYA VO','Exert'],[0x15F7,'MAYA VO','Pain #08 (+4000)'],[0x15F8,'MAYA VO','Pain #09 (+4000)'],[0x15FA,'MAYA VO','Pain #10 (+4000)'],[0x16A9,'GARGOS VO','Exert - Medium Punch #05'],[0x16AA,'GARGOS VO','Exert - Medium Punch #06'],[0x16AB,'GARGOS VO','Exert - Medium Punch #07'],[0x16AC,'GARGOS VO','Exert - Medium Punch #08'],[0x16AD,'GARGOS VO','Exert #04'],[0x16AE,'GARGOS VO','Exert #05'],[0x16AF,'GARGOS VO','Exert #06'],[0x16B0,'GARGOS VO','Exert #07'],[0x16B1,'GARGOS VO','Exert - Fierce Punch #05'],[0x16B2,'GARGOS VO','Exert - Fierce Punch #06'],[0x16B3,'GARGOS VO','Exert - Fierce Punch #07'],[0x16B4,'GARGOS VO','Exert - Fierce Punch #08'],[0x16B5,'GARGOS VO','Pain #01 (+4000)'],[0x16B6,'GARGOS VO','Pain #02 (+4000)'],[0x16B7,'GARGOS VO','Pain #03 (+4000)'],[0x16B8,'GARGOS VO','Pain #04 (+4000)'],[0x16B9,'GARGOS VO','Pain #05 (+4000)'],[0x16BA,'GARGOS VO','Pain #06 (+4000)'],[0x16BB,'GARGOS VO','Pain #07 (+4000)'],[0x16BC,'GARGOS VO','Pain #08 (+4000)'],[0x16BD,'GARGOS VO','Pain #09 (+4000)'],[0x16BE,'GARGOS VO','Exert #08'],[0x16BF,'GARGOS VO','Pain #11 (+4000)'],[0x16C0,'GARGOS VO','Pain #12 (+4000)'],[0x16C6,'GARGOS VO','Pain #13 (+4000)']]}];
try{const done=JSON.parse(localStorage.getItem('kiu.soundRenames')||'[]'),all=Options.soundNames();let n=0;
 for(const r of Options.SOUND_RENAMES){if(done.includes(r.id))continue;const g=all[r.game]||={};for(const [v,from,to] of r.list)if(g[v]===from){g[v]=to;n++;}done.push(r.id);}
 if(n)localStorage.setItem('kiu.soundNames',JSON.stringify(all));localStorage.setItem('kiu.soundRenames',JSON.stringify(done));if(n)console.info('Sound Test: renamed '+n+' clips (docs/sound-names-before-*.csv)');}catch{}
// Developer (Sound Test, Start): download the renamed clips as ki-sound-names.json ({"KI1":{"14C1":"name"},...}) to hand over
// for the built-in list, and copy the same text to the clipboard. The waveform panel says how many went out.
Options.exportSoundNames=panel=>{const all=Options.soundNames(),out={};let n=0;
 for(const game of ['1','2']){const names=all[game]||{},keys=Object.keys(names).map(Number).sort((a,b)=>a-b);if(!keys.length)continue;out['KI'+game]={};for(const v of keys){out['KI'+game][v.toString(16).toUpperCase().padStart(4,'0')]=names[v];n++;}}
 const text=JSON.stringify(out,null,1),a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'application/json'}));a.download='ki-sound-names.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 navigator.clipboard?.writeText(text).catch(()=>{});
 const note=panel?.querySelector('.mw-note');if(note){note.textContent=n?'Exported '+n+' name'+(n===1?'':'s')+' · ki-sound-names.json':'No renamed clips yet';note.classList.remove('show');void note.offsetWidth;note.classList.add('show');}
 return out;};
Options.KNOWN_SOUNDS={1:{0x14C1:'title whoosh 1',0x14C2:'title whoosh 2',0x14C5:'victory FMV wind',0x14CA:'heartbeat',0x14CB:'health / status 1',0x14CE:'health / status 2',
 0x14D6:'Triple Combo',0x14D9:'Super Combo',0x14DA:'Hyper Combo',0x14DC:'Master Combo',0x14DD:'Monster Combo',0x14E0:'Brutal Combo',0x14E2:'King Combo',0x14E4:'Blaster Combo',0x14E6:'Awesome Combo',0x14E8:'Killer Combo',0x14EA:'Ultra Combo',0x14EE:'Combo-breaker!',0x14F0:'Killer Instinct',
 0x14F4:'Jago',0x14F6:'TJ Combo',0x14F8:'Chief Thunder',0x14FA:'Spinal',0x14FC:'Glacius',0x14FF:'Riptor',0x1501:'Sabrewulf',0x1503:'Orchid',0x1504:'Fulgore',0x1506:'Eyedol',
 0x1508:'Winner! · match end (KO)',0x150A:'Ready?',0x150C:'Ready.',0x150D:'match end (time)',0x1510:'Game Over',0x1512:'Continue',0x1528:'Fight On!',0x1529:'Welcome',0x152A:'Awesome Victory',0x152C:'Supreme Victory',
 0x1537:'Show No Mercy (unused)',0x1538:'Nintendo Ultra 64 promo',0x153B:'ribbit (Orchid frog)',0x153C:'splat (frog crushed)',0x153D:'Jago: "Hit it!" (unused)',0x153E:'Jago: "Okay!" (unused)',0x153F:'"Rex?!" (unused)',
 0x1540:'Cinder: "Get it on!" (unused)',0x1546:'Orchid: "Dance!" (unused)',0x154D:'insert coin',0x1550:'Eyedol hooves',0x1551:'Orchid unzip (Heart Attack NM)',0x1552:'car zooming by',0x1553:'No Mercy stinger (Fulgore?)',0x1555:'Spinal grunt',
 0x1556:'belch (Riptor NM)',0x1558:'fart (Riptor NM)',0x1559:'Eyedol agony',0x155A:'Eyedol / Glacius line',0x155C:'Glacius pain groan?',0x1562:'bone crunch',0x1564:'landing 1',0x1565:'landing 2',0x1566:'landing 3',0x1567:'landing 4',
 0x1568:'ghostly Spinal laugh',0x1569:'bone crunch 2',0x156A:'lightning crash',0x156B:'crowd cheering',0x156C:'gruesome thud',0x156D:'shorter thud',0x1570:'sword',0x1571:'fluttery landing',0x1572:'"Killer!" radio filter',
 0x1573:'heartbeat + fire',0x1574:'Sabrewulf grunt',0x1577:'Sabrewulf grunt 2',0x1578:'car door open',0x1579:'car door close',0x157A:'car speeds away',0x157B:'jet engine',0x157C:'jet engine 2',0x157E:'"Ahhh" (drink)',0x157F:'eagle',
 0x1580:'TJ pain 1',0x1581:'TJ pain 2',0x1582:'TJ pain 3',0x1583:'TJ: "Break it down!" (unused)',0x1584:'Director: "Spinal baby…"',0x1585:'Director: "Action"',0x1586:'Director: "Cut, cut!"',0x1587:'crunchy',0x1588:'crunchy 2',
 0x158D:'Perfect',0x158E:'Danger',0x1590:'Humiliation',0x1591:'Cinder',0x1592:'Heatshade (unused)',0x1593:'Pyrotech (unused)',0x1594:'Ultimate Combo',0x1595:'splash (knock-off)',0x1596:'hydraulic 1',0x1597:'hydraulic 2',
 0x1598:'police siren',0x1599:'car skid',0x159A:'engine running',0x159B:'Eyedol finished groan',0x159C:'Eyedol "RAAAH!" (unused?)',0x159D:'crash with clangs',0x159E:'swipe / UI',0x159F:'No Mercy stinger',0x15A0:'No Mercy stinger reversed',
 0x15A1:'high heels',0x15A2:'phone ringing',0x1514:'No Mercy stinger',0x1515:'No Mercy stinger',0x1516:'No Mercy stinger',0x1518:'No Mercy stinger',0x1519:'No Mercy stinger',0x151A:'No Mercy stinger',0x151B:'No Mercy stinger',0x1524:'No Mercy stinger'},
 2:{0x007C:'Pause menu open',0x0D1B:'Knockoff (match voice delay)',0x14EB:'Knockoff',0x150A:'Ready',0x1508:'match end (KO)',0x150D:'match end (time)'}};
Options.applyPicture=applyContrast;globalThis.KIOptions=Options;
})();
