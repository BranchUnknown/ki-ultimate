(function(){
'use strict';
const FINISH_ACTIONS=[['Ultimate','Easy Finisher · Ultimate'],['Ultra','Easy Finisher · Ultra'],['Humiliation','Easy Finisher · Humiliation'],['NoMercy1','Easy Finisher · No Mercy 1'],['NoMercy2','Easy Finisher · No Mercy 2'],['NoMercy3','Easy Finisher · No Mercy 3']];
const ACTIONS=[['Up','Up'],['Down','Down'],['Left','Left'],['Right','Right'],['R','Quick / Light Punch'],['Y','Medium Punch'],['X','Fierce / Heavy Punch'],['L','Quick / Light Kick'],['B','Medium Kick'],['A','Fierce / Heavy Kick'],['Start','Pause / Menu'],['Select','Select / View · Arcade Start'],['Taunt','Taunt (Ultimate)']];
const arrows=v=>'< '+v+' >';
const SMOOTHING=['Off','Surface Smooth','Soft','Edge Smooth'];
const CONTRAST=[['normal','Normal',1],['high','High',1.2],['higher','Higher',1.4]];
// Picture: brightness and contrast as a CSS filter on #stage (canvas and UI alike). Defaults are the Arcade style:
// high contrast, a little brightness, scanlines (main.js). Modern: normal contrast, no boost, no overlay.
const contrastLevel=()=>{let v;try{v=localStorage.getItem('kiu.contrast');}catch{}return CONTRAST.some(c=>c[0]===v)?v:'high';};
const BRIGHTNESS={min:.7,max:1.5,step:.05,def:1.1};
const brightnessLevel=()=>{let v=NaN;try{v=parseFloat(localStorage.getItem('kiu.brightness'));}catch{}return Number.isFinite(v)?Math.min(BRIGHTNESS.max,Math.max(BRIGHTNESS.min,v)):BRIGHTNESS.def;};
function applyContrast(){const c=CONTRAST.find(c=>c[0]===contrastLevel()),b=brightnessLevel(),stage=document.getElementById('stage');if(!stage)return;const f=[];const cb=globalThis.KIAccess?.colorFilter();if(cb)f.push(cb);if(b!==1)f.push('brightness('+b+')');if(c[2]!==1)f.push('contrast('+c[2]+') saturate('+(1+(c[2]-1)/2)+')');stage.style.filter=f.join(' ');}
function setContrast(v){try{localStorage.setItem('kiu.contrast',v);}catch{}applyContrast();}
function setBrightness(v){v=Math.round(Math.min(BRIGHTNESS.max,Math.max(BRIGHTNESS.min,v))*100)/100;try{localStorage.setItem('kiu.brightness',String(v));}catch{}applyContrast();}
// frame: the cabinet bezel (Arcade Frame), part of the Arcade style
const DISPLAY_STYLES={arcade:{label:'Arcade',contrast:'high',brightness:BRIGHTNESS.def,overlay:'scanlines',frame:true},modern:{label:'Modern',contrast:'normal',brightness:1,overlay:'off',frame:false}};
const displayStyle=app=>Object.keys(DISPLAY_STYLES).find(k=>{const d=DISPLAY_STYLES[k];return d.contrast===contrastLevel()&&d.brightness===brightnessLevel()&&d.overlay===app.videoEffect&&d.frame===!!app.arcadeFrame;})||'custom';
function setDisplayStyle(app,key){const d=DISPLAY_STYLES[key];if(!d)return;setContrast(d.contrast);setBrightness(d.brightness);app.setVideoEffect(d.overlay);app.setArcadeFrame?.(d.frame);}
if(typeof document!=='undefined')applyContrast();
class Options {
 constructor(owner){this.owner=owner;this.app=owner.app;this.open();}
 show(title,items,back=()=>this.open(),subtitle,extra=false){const o=typeof extra==='object'?extra:{quiet:extra};this.owner.menu?.close();this.owner.menu=new KIMenu(this.owner.root,title,items,{onCancel:back,subtitle,...o});}   // extra: quiet, or {quiet, cls, onPress}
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
  {label:'Updates',act:()=>{this.updatesRow=7;this.updates?.();}},   // js/ui/updates.js
  {label:'Back',act:()=>this.owner.open(1)}
 ],()=>this.owner.open(1));this.owner.menu.i=selection;this.owner.menu.paint();}
 // Arcade: the KI1 and KI2 cabinet options
 // Gameplay Settings groups Ultimate rules and the arcade cabinet options.
 gameplay(selection=0){const p=this.app.arcadeProfile,toggle=()=>{p.state.finisherShortcuts=!p.state.finisherShortcuts;p.save();this.owner.menu.paint();};this.show('GAMEPLAY SETTINGS',[{label:'KI1 Arcade',act:()=>this.arcade(1)},{label:'KI2 Arcade',act:()=>this.arcade(2)},{label:'Ultimate',act:()=>this.gameplayRules()},
  {label:()=> 'Easy Finishers · '+arrows(p.state.finisherShortcuts?'On':'Off'),adjust:toggle,act:toggle,info:'Enables controller shortcuts for Ultras, Ultimates, Humiliations and No Mercies.'},
  {label:'Back',act:()=>this.open(3)}],()=>this.open(3));this.owner.menu.i=selection;this.owner.menu.paint();}
 // Options > Display: style preset (Arcade / Modern), brightness (Left / Right, or A for the calibration screen), contrast, overlays
 display(selection=0){const app=this.app,paint=()=>this.owner.menu.paint(),keys=Object.keys(DISPLAY_STYLES),
  style=d=>{const i=keys.indexOf(displayStyle(app));setDisplayStyle(app,keys[i<0?(d>0?0:keys.length-1):(i+d+keys.length)%keys.length]);paint();},
  bright=d=>{setBrightness(brightnessLevel()+d*BRIGHTNESS.step);paint();},contrast=d=>{const i=CONTRAST.findIndex(c=>c[0]===contrastLevel());setContrast(CONTRAST[(i+d+CONTRAST.length)%CONTRAST.length][0]);paint();},
  overlays=[['off','Off'],['scanlines','Scanlines'],['crt','CRT mask + scanlines']],
  overlay=d=>{const i=overlays.findIndex(o=>o[0]===app.videoEffect);app.setVideoEffect(overlays[(i+d+overlays.length)%overlays.length][0]);paint();},
  arcadeFrame=()=>{app.setArcadeFrame(!app.arcadeFrame);paint();},
  wideOn=()=>globalThis.KINativeStage?.widescreen?.()||false,
  // Widescreen (js/render/native-stage.js): the bezel would cover the new side picture, so turning it on turns the bezel off
  widescreen=()=>{const on=!wideOn();try{localStorage.setItem('kiu.widescreen',on?'1':'0');}catch{}if(on&&app.arcadeFrame)app.setArcadeFrame(false);paint();};
  this.show('DISPLAY',[
   {label:()=> 'Display Style · '+arrows(DISPLAY_STYLES[displayStyle(app)]?.label||'Custom'),adjust:style,act:()=>style(1),desc:'Arcade: high contrast, a little extra brightness, scanlines and the cabinet bezel. Modern: normal contrast and brightness, no overlay, no bezel.'},
   {label:()=> 'Brightness · '+arrows(Math.round(brightnessLevel()*100)+'%'),adjust:bright,act:()=>this.calibrate(),desc:'Left / Right adjusts. Press A for the calibration screen: raise or lower it until the logo is barely visible.'},
   {label:()=> 'Contrast · '+arrows(CONTRAST.find(c=>c[0]===contrastLevel())[1]),adjust:contrast,act:()=>contrast(1)},
   {label:()=> 'Overlays · '+arrows(overlays.find(o=>o[0]===app.videoEffect)?.[1]||app.videoEffect),adjust:overlay,act:()=>overlay(1)},
   {label:'Graphics',act:()=>this.graphics()},
   {label:()=> 'Arcade Frame · '+arrows(app.arcadeFrame?'On':'Off'),adjust:arcadeFrame,act:arcadeFrame,desc:'Show a cabinet bezel around the 4:3 game area.'},
   {label:()=> 'Widescreen (Beta) · '+arrows(wideOn()?'On':'Off'),adjust:widescreen,act:widescreen,desc:'Ultimate engine: show more of the stage either side of the 4:3 fight, rebuilt from the stage camera views. Display only: the fight plays exactly the same.'}
  ],()=>this.open(1));this.owner.menu.i=selection;this.owner.menu.paint();}
 // Brightness calibration: the Ultratech logo drawn just above black. Left / Right until it is barely visible; A / B done.
 calibrate(){const owner=this.owner,B=KIInput.BTN;owner.menu?.close();owner.menu=null;owner.infoHint.hidden=true;owner.infoBox.hidden=true;
  const el=document.createElement('div');el.className='bright-cal';
  el.innerHTML='<div class="bc-title">BRIGHTNESS</div><div class="bc-logos"><img class="bc-dim" src="img/ui/ultratech.png" alt=""><img class="bc-ref" src="img/ui/ultratech.png" alt=""></div><p class="bc-text">Adjust until the left logo is <b>barely visible</b>. The right logo should stay clearly visible.</p><div class="bc-value"></div><div class="bc-keys"><span>&lt; / &gt; Adjust</span><span>'+KIInput.prompt('a','inline')+' / '+KIInput.prompt('b','inline')+' Done</span></div>';
  owner.root.appendChild(el);const value=el.querySelector('.bc-value'),paint=()=>{value.textContent='< '+Math.round(brightnessLevel()*100)+'% >';};paint();
  let prev=0xFFFF;owner.recordsView={step:pads=>{const pad=(pads[0]|pads[1])>>>0,now=pad&~prev;prev=pad;
   if(now&(B.Left|B.Right)){setBrightness(brightnessLevel()+(now&B.Left?-1:1)*BRIGHTNESS.step);KIMenu.onMove?.();paint();}
   if(now&(B.A|B.B|B.Start|B.Select)){el.remove();owner.recordsView=null;this.display(1);}}};}
 gameplayRules(){
  const app=this.app,P=KIExtraImpactParticles;
  const paint=()=>this.owner.menu.paint();
  const health=()=>{app.setHealthbarType(app.healthbarType==='KI2'?'KI1':'KI2');paint();};
  const frame=()=>{app.setHealthbarFrame(app.healthbarFrame===false);paint();};
  const danger=()=>{app.setBalancedDanger(!app.balancedDanger);paint();};
  const slowMo=()=>{app.setKi2SlowMo(app.ki2SlowMo===false);paint();};
  const rings=()=>{app.setRingOuts(app.ringOuts===false);paint();};
  const sky=()=>{KINativeSkybox.setEnabled(!KINativeSkybox.isEnabled());paint();};
  const impact=direction=>{P.setMode(P.modes[(P.modes.indexOf(P.mode())+direction+P.modes.length)%P.modes.length]);paint();};
  const strength=()=>{P.setStrengthColors(!P.strengthColors());paint();};
  const preview=()=>{
   const type=app.healthbarType==='KI2'?2:1;
   return '<span class="healthbar-preview" role="img" aria-label="'+app.healthbarType+' health bar preview">'+[false,true].map((second,index)=>{
    const body=type===2?KINativeHUDVectors.health(0x4800,0,0x4800,0,0,second,true,'settings-'+index,2,app.healthbarFrame!==false):'<span class="nt-health-fill" style="width:60%;background:'+KINativeLifeBar.gradient(1,0x4800,second,0,0,true)+'"></span>';
    return '<span class="nt-health" data-frame="'+(app.healthbarFrame!==false)+'" data-type="'+type+'" data-bar="'+(second?'second':'first')+'">'+body+'</span>';
   }).join('')+'</span>';
  };
  this.show('ULTIMATE',[
   {label:()=> 'Health Bar Type · '+arrows(app.healthbarType||'KI1'),adjust:health,act:health},
   {label:preview,html:true,cls:'mi-sub healthbar-preview-row',skip:true},
   {label:()=>arrows(app.healthbarFrame===false?'Frameless':'Frame'),cls:'mi-sub',adjust:frame,act:frame},
   {label:()=> 'KI2 Danger State · '+arrows(app.balancedDanger!==false?'On':'Off'),adjust:danger,act:danger,info:'Cross-play always uses Danger. This option controls same-game Ultimate matches.'},
   {label:()=> 'KI2 Slow-Mo · '+arrows(app.ki2SlowMo!==false?'On':'Off'),adjust:slowMo,act:slowMo,info:'The half-speed slow motion when a KI2 fighter lands the last hit of a match. Off keeps the game at full speed. Online matches always use it.'},
   {label:()=> 'Ring-Outs/Knockoffs · '+arrows(app.ringOuts!==false?'On':'Off'),adjust:rings,act:rings},
   {label:'Tiger Shrine Sky Mod',cls:'mi-head',skip:true},
   {label:()=>arrows(KINativeSkybox.isEnabled()?'Sunset':'Arcade Black'),cls:'mi-sub',adjust:sky,act:sky,info:'A painted sunset and birds behind the KI1 Tiger Shrine stage. Applies when the stage loads.'},
   {label:'Impact Particles',cls:'mi-head',skip:true},
   {label:()=>arrows(['Original','New','Both','Off'][P.modes.indexOf(P.mode())]),cls:'mi-sub',adjust:impact,act:()=>impact(1),info:()=>P.mode()==='off'?'No impact effects at all: the new particles and the arcade’s own hit sparks are both hidden.':''},
   {label:'New Particle Color',cls:'mi-head',skip:true},
   {label:()=>arrows(P.strengthColors()?'Hit Strength Helper':'Match Projectiles'),cls:'mi-sub',adjust:strength,act:strength,info:'Match Projectiles uses projectile colors and faint white melee sparks. Hit Strength Helper colors melee hits blue for Quick, yellow for Medium, and red for Fierce.'}
  ],()=>this.gameplay(2),null,{breaks:[0,5],cls:'ultimate-settings-menu'});
 }
 // Settings > Accessibility (access.js): flashing, colorblind correction, HUD visibility, screen shake, hold-to-repeat
 safety(selection=0){const app=this.app,A=globalThis.KIAccess,paint=()=>this.owner.menu.paint(),flash=()=>{app.setReduceFlashing(!app.reduceFlashing);paint();},
  cycle=(list,cur,set)=>d=>{const i=list.findIndex(x=>x[0]===cur());set(list[(i+d+list.length)%list.length][0]);paint();},
  cb=cycle(A.COLORBLIND,()=>A.colorblind,v=>A.setColorblind(v)),shake=cycle(A.SHAKE,()=>A.shake,v=>A.setShake(v)),
  hud=()=>{A.setHudHiVis(!A.hudHiVis);paint();},hold=()=>{A.setHoldRepeat(!A.holdRepeat);paint();},pan=cycle(A.PANNING,()=>A.panning,v=>A.setPanning(v)),side=cycle(A.SIDE_CALLS,()=>A.sideCalls,v=>A.setSideCalls(v)),mirror=()=>{A.setMirrorPitch(!A.mirrorPitch);paint();},shapes=cycle(A.SHAPES,()=>A.shapes,v=>A.setShapes(v)),plain=()=>{A.setPlainStage(!A.plainStage);paint();},
  clock=d=>{const L=A.CLOCK_SIZES,i=L.findIndex(x=>x[0]===A.hudClock);A.setHudClock(L[Math.max(0,Math.min(L.length-1,i+d))][0]);paint();},
  callouts=d=>{const L=A.CALLOUT_SIZES,i=L.findIndex(x=>x[0]===A.hudCallouts);A.setHudCallouts(L[Math.max(0,Math.min(L.length-1,i+d))][0]);paint();},sizeName=(L,v)=>L.find(x=>x[0]===v)[1];
  const silhouette=()=>{A.setSilhouettes(!A.silhouettes);paint();},specials=()=>{A.setSimpleSpecials(!A.simpleSpecials);paint();},
   colors=[0,1].map(side=>cycle(A.SILHOUETTES,()=>A.silhouetteColor(side)[0],v=>A.setSilhouetteColor(side,v))),
   proximity=cycle(A.VOLUMES,()=>A.proximity,v=>A.setProximity(v));
  this.show('ACCESSIBILITY',[
   {label:'Screen Reader',disabled:!globalThis.KINarrator,act:()=>this.screenReader(),desc:'Reads menus, character and stage select, the ladder and fights aloud. Ctrl+Alt+N turns it on or off anywhere.'},
   {label:()=> 'Reduce Flashing · '+arrows(app.reduceFlashing?'On':'Off'),adjust:flash,act:flash,desc:'Softens full-screen flashes and strobes.'},
   {label:()=> 'Colorblind · '+arrows(A.COLORBLIND.find(c=>c[0]===A.colorblind)[1]),adjust:cb,act:()=>cb(1),desc:'Protanopia (red), Deuteranopia (green), Tritanopia (blue): shifts colors so reds, greens or blues that look alike are easier to tell apart. Applies to the whole picture.'},
   {label:()=> 'Hi-Vis HUD · '+arrows(A.hudHiVis?'On':'Off'),adjust:hud,act:hud,desc:'High-visibility HUD: thicker outlines and solid backings on health bars, meters, timer, names and combo text.'},
   {label:()=> 'Clock Size · '+arrows(sizeName(A.CLOCK_SIZES,A.hudClock)),adjust:clock,act:()=>clock(A.hudClock===A.CLOCK_SIZES.at(-1)[0]?-99:1),desc:'How big the round clock is in Ultimate fights. Left makes it smaller, right bigger; Normal is the usual size.'},
   {label:()=> 'Callout Size · '+arrows(sizeName(A.CALLOUT_SIZES,A.hudCallouts)),adjust:callouts,act:()=>callouts(A.hudCallouts===A.CALLOUT_SIZES.at(-1)[0]?-99:1),desc:'How big READY, K.O., the win titles (SUPREME, AWESOME, ULTIMATE) and PLAYER WINS are in Ultimate fights. Left makes them smaller, right bigger; Normal is the usual size.'},
   {label:()=> 'Screen Shake · '+arrows(A.SHAKE.find(s=>s[0]===A.shake)[1]),adjust:shake,act:()=>shake(1),desc:'How much the picture shakes on heavy hits, stage falls and finishers (Ultimate matches and Training).'},
   {label:()=> 'Hold to Repeat · '+arrows(A.holdRepeat?'On':'Off'),adjust:hold,act:hold,desc:'Hold to repeat attacks: holding an attack button presses it again about ten times a second, so nothing needs rapid tapping. Fights only; menus are unaffected.'},
   {label:()=> 'Fighter Panning · '+arrows(A.PANNING.find(p=>p[0]===A.panning)[1]),adjust:pan,act:()=>pan(1),desc:'Each fighter'+'’s voice and own sounds come from where they stand: left of the screen in the left speaker. Wide pans all the way to each side. Impacts, the announcer and music stay centred. Ultimate fights and Training.'},
   {label:()=> 'Side Callouts · '+arrows(A.SIDE_CALLS.find(p=>p[0]===A.sideCalls)[1]),adjust:side,act:()=>side(1),desc:'Says Left! or Right! when the chosen player switches sides, so a cross-up can be heard: Left means you are now on the left of the screen. Off by default.'},
   {label:()=> 'Fighter Shapes · '+arrows(A.SHAPES.find(p=>p[0]===A.shapes)[1]),adjust:shapes,act:()=>shapes(1),desc:'For low vision: each fighter as a solid shape, Player 1 dark blue and Player 2 bright red, and every attack as a block coloured by its strength: light blue quick, yellow medium, pink-red fierce, edged in white. Overlay draws them over the fighters; Blocks replaces the fighters with them and darkens the stage. Ultimate fights, Training and the classic arcade games.'},
   {label:()=> 'Plain Stage · '+arrows(A.plainStage?'On':'Off'),adjust:plain,act:plain,desc:'Fights on a black background: no stage art, props or weather. Tall yellow lines mark the stage edges and orange lines on the ground mark where a knock-off can happen. In Ultimate fights the turning 3D camera is off, so the fighters stay on one line. Pairs with Fighter Shapes. Ultimate fights, Training and the classic arcade games (there, the stage, its props and the fighter sprites are removed; the arcade HUD and hit effects stay).'},
   {label:()=> 'Fighter Silhouettes · '+arrows(A.silhouettes?'On':'Off'),adjust:silhouette,act:silhouette,desc:'Solid fighter colors on a black stage in Ultimate fights and Training.'},
   {label:()=> 'Player 1 Silhouette · '+arrows(A.silhouetteColor(0)[1]),adjust:colors[0],act:()=>colors[0](1)},
   {label:()=> 'Player 2 Silhouette · '+arrows(A.silhouetteColor(1)[1]),adjust:colors[1],act:()=>colors[1](1)},
   {label:()=> 'Opponent Proximity · '+arrows(A.VOLUMES.find(v=>v[0]===A.proximity)[1]),adjust:proximity,act:()=>proximity(1),desc:'A stereo tone pulses faster and higher as the opponent approaches in Ultimate fights and Training.'},
   ...[['jump','Opponent Jump Cue'],['shot','Projectile Cue'],['wall','Corner Cue'],['ledge','Ring-Out Edge Cue']].map(([cue,label])=>{
    const adjust=cycle(A.VOLUMES,()=>A.cueVolume(cue),v=>A.setCueVolume(cue,v));
    return {label:()=>label+' · '+arrows(A.VOLUMES.find(v=>v[0]===A.cueVolume(cue))[1]),adjust,act:()=>adjust(1)};
   }),
   {label:()=> 'Simplified Specials · '+arrows(A.simpleSpecials?'On':'Off'),adjust:specials,act:specials,desc:'Press the Taunt binding with or without a direction for specials in offline Ultimate fights and Training.'},
   {label:()=> 'Simplified Combat · '+arrows(['Off','Player 1','Player 2','Both Players'][A.simpleCombat]),adjust:d=>{A.setSimpleCombat((A.simpleCombat+d+4)%4);paint();},act:()=>{A.setSimpleCombat((A.simpleCombat+1)%4);paint();},desc:'One-press Combo, Special and Powered Move in offline Ultimate fights and Training. Set their bindings in Controls > Custom Mapping. Powered moves depend on the fighter and available meter.'},
   {label:()=> 'Mirror Match Pitch · '+arrows(A.mirrorPitch?'On':'Off'),adjust:mirror,act:mirror,desc:'When both players pick the same fighter, the second one'+'’s voice and sounds play 3 semitones lower so you can tell them apart by ear.'}
  ],()=>this.open(4));this.owner.menu.i=selection;this.owner.menu.paint();}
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
 sound(selection=0){const app=this.app,bar=v=>'<span class="vol-bar"><i style="width:'+Math.round(v*100)+'%"></i></span><span class="vol-pc">'+Math.round(v*100)+'%</span>',
  rows=(name,label)=>[{label,cls:'mi-head',skip:true},{label:()=>bar(app.levels[name]),html:true,cls:'mi-sub mi-vol',adjust:d=>{app.setAudioLevel(name,app.levels[name]+d*.1);app.playEffect?.('MenuFX');},act:()=>{app.setAudioLevel(name,app.levels[name]>=1?0:app.levels[name]+.1);this.owner.menu.paint();}}];
  const profile=app.metaProfile,announcerUnlocked=!!globalThis.KIDadAnnouncer?.unlocked(profile),
   dadAnnouncer=announcerUnlocked?{
    label:()=> KIDadAnnouncer.enabled(profile)?'Dad Fighter':'Original',
    cls:'mi-sub',
    act:()=>{profile.setUnlock('dadAnnouncerOff',KIDadAnnouncer.enabled(profile)?true:null);this.owner.menu.paint();},
    desc:'Dad Fighter voices combos, finishers and selected match calls in Ultimate.',
   }:{label:'Win the Demo to Unlock Dad Fighter',cls:'mi-sub',disabled:true};
  this.show('SOUND',[...rows('music','Music Volume'),...rows('sfx','SFX Volume'),...rows('announcer','Announcer Volume'),...rows('voice','Fighter Voice Volume'),{label:'Ultimate Announcer',cls:'mi-head',skip:true},dadAnnouncer,{label:'Back',act:()=>this.open(0)}],()=>this.open(0),'Left / Right to adjust. Custom music (audio/*.ogg) plays at the loudness of the original tracks. In Versus (arcade board) fights, fighter voices count as sound effects.',{breaks:[0,6],cls:'sound-menu'});   // sound-menu: a waveform picture instead of the dossier, the info box under it (mainmenu.js decorate)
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
 controls(){const input=this.app.input,styles=Object.keys(KIInput.BUTTON_STYLES),changeStyle=d=>{
  input.setButtonStyle(styles[(styles.indexOf(input.buttonStyle)+d+styles.length)%styles.length]);this.owner.menu.paint();
 };this.show('CONTROLS MAPPING',[
  {label:'Preset · '+this.app.input.presetName,disabled:true},
  {label:'SNES Style',act:()=>{this.app.input.setPreset('SNES');this.controls();}},
  {label:'Modern',act:()=>{this.app.input.setPreset('Modern');this.controls();}},
  {label:'Custom Mapping',act:()=>this.custom()},
  {label:'Controller Assignment',act:()=>this.assign(),info:'Choose which connected controller is Player 1, Player 2 and so on.'},
  {label:()=> 'UI Buttons · '+arrows(KIInput.BUTTON_STYLES[input.buttonStyle]),adjust:changeStyle,act:()=>changeStyle(1),
   info:'Choose Xbox, PlayStation, Nintendo Switch Pro, Detect, or Keyboard prompts. Detect follows the controller or keyboard in use.'},
  {label:'Pad Test · Start',act:()=>this.owner.startPadTest?.(),info:'Lights up each button on the controller as you press it. Start begins the test from anywhere on this page; Start + Select together end it.'},
  {label:'Restore Default Keyboard Controls',act:()=>{this.app.input.resetDefaults();this.app.input.setPreset('SNES');this.controls();}},
  {label:'Back',act:()=>this.open(2)}
 ],()=>this.open(2),'Modern: X = light punch · Y = medium punch · RB = heavy punch · A = light kick · B = medium kick · RT = heavy kick. Presets change controller buttons; keyboard bindings can be edited separately.');
  this.owner.menu?.el?.classList.add('controls-menu');}   // the controller picture with button callouts (mainmenu.js decorate, menu-controller.js)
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
  this.show('CONTROLLER ASSIGNMENT',rows.concat({label:'Back',act:()=>this.controls()}),()=>this.controls(),'Player 1 and Player 2 play in matches; more controllers wait on standby. Press a button on a controller to light its row.');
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
   {label:'Forget This Controller',act:()=>{input.forgetPad(key);this.assign(0);},info:'Removes it from the list and drops its saved player slot. If it is a real controller, pressing a button on it brings it back after the others. Use this on a copy left behind after unplugging and replugging.'},
   {label:'Back',act:back}],back,name);}
 custom(){this.show('CUSTOM MAPPING',[{label:'Controller',act:()=>this.bindings('pad',0)},{label:'Player 1 Keyboard',act:()=>this.bindings('key',0)},{label:'Player 2 Keyboard',act:()=>this.bindings('key',1)},{label:'Back',act:()=>this.controls()}],()=>this.controls());}
 // with Easy Finishers on, the controller list also maps the six finisher shortcuts (a button or a right-stick direction)
 bindings(kind,player){const input=this.app.input,fin=kind==='pad'&&!!this.app.easyFinishers?.(),assist=[['SimpleCombo','Combo (Simplified Combat)'],['SimpleSpecial','Special (Simplified Combat)'],['SimplePower','Powered Move (Simplified Combat)']];this.show(kind==='pad'?'CUSTOM CONTROLLER':'PLAYER '+(player+1)+' KEYBOARD',ACTIONS.concat(assist,fin?FINISH_ACTIONS:[]).map(([action,label])=>({label:label+' · '+(kind==='pad'?(input.pad[action]||[]).map(KIInput.bindingName).join(', ')||'none':input.keys[player][action].join(', ')||'none'),act:()=>{
  this.capturing=true;const capture=value=>{this.capturing=false;input.capture=null;input.down.clear();if(kind==='pad'&&value.button!==undefined)input.setPad(action,value.button);if(kind==='pad'&&value.axis)input.setPad(action,value.axis);if(kind==='key'&&value.key&&value.key!=='Escape')input.setKey(player,action,value.key);this.bindings(kind,player);};const stick=kind==='pad'&&FINISH_ACTIONS.some(f=>f[0]===action);capture.pad=kind==='pad';capture.axes=stick;input.capturePrev=null;input.capture=capture;
  this.show('PRESS '+(kind==='pad'?(stick?'A BUTTON OR RIGHT STICK':'A CONTROLLER BUTTON'):'A KEY'),[{label:'Cancel',act:()=>capture({})}],()=>capture({}),'Mapping '+label+'. Escape cancels. Press and release the desired '+(stick?'button, or push the right stick.':'button.'));
 }})).concat({label:'Back',act:()=>this.custom()}),()=>this.custom());}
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
  const resolutionNames={1:'1x Display Resolution',1.5:'1.5x Super Sampling',2:'2x Capped 4k'};
  const resolution=cycle([1,1.5,2],()=>app.renderScale,value=>app.setRenderScale(value));
  const menuVfx=cycle([0,1],()=>app.menuVfx,value=>app.setMenuVfx(value));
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
  this.show('GRAPHICS',[
   {label:'Resolution',cls:'mi-head',skip:true},
   {label:()=>arrows(resolutionNames[app.renderScale]),cls:'mi-sub',adjust:resolution,act:()=>resolution(1)},
   {label:'Smoothing Filter',cls:'mi-head',skip:true},
   {label:()=>arrows(SMOOTHING[app.gl.filter]),cls:'mi-sub',adjust:smoothing,act:()=>smoothing(1)},
   {label:'Renderer',cls:'mi-head',skip:true},
   {label:()=>app.gl.api+' · '+KIGL.shortName(app.gl.renderer)+(app.gl.software?' · SOFTWARE':''),cls:'mi-sub',act:()=>this.resources(15),info:()=>Options.rendererNote(app)},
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
   {label:'Hardware Settings',act:()=>this.resources()},
   {label:()=>arrows('Menu VFX · '+(app.menuVfx?'On':'Off')),adjust:menuVfx,act:()=>menuVfx(1),
    info:'Disable the animated flames, smoke and VHS effects behind the menu.'}
  ],()=>this.display(4),null,{breaks:[0,6,12],marquee:true,cls:'graphics-menu'});   // three sections a page
  this.owner.menu.i=selection;this.owner.menu.paint();
 }
 assetFolders(){this.graphics(10);}
 resources(selection=1){
  const app=this.app,cache=app.tex;
  const msaa=()=>{KIGL.setMsaa(!KIGL.msaa());this.owner.menu.paint();};
  // what the browser reports about the machine (read-only rows). The WebGPU adapter name arrives async and repaints.
  if(this.gpuAdapter===undefined){this.gpuAdapter=null;navigator.gpu?.requestAdapter?.().then(a=>{this.gpuAdapter=a?(a.info?.description||a.info?.vendor||'available'):'none';this.owner.menu?.paint();}).catch(()=>{this.gpuAdapter='none';});}
  const mb=b=>Math.round(b/1048576)+' MB';
  // the graphics card and API KI Ultimate.exe opens the game window with: saved through the local server in
  // launcher.json (serve.ps1 /api/launcher/settings), read by the launcher when it next starts the browser
  if(this.launcherCfg===undefined){
   this.launcherCfg=null;
   fetch('api/launcher/settings',{cache:'no-store',headers:{'X-KI-Ultimate':'1'}}).then(r=>r.ok?r.json():null).then(s=>{
    if(!s?.ok)return;
    this.launcherCfg=s;Options.launcherAtStart||={gpu:s.gpu||'high',angle:s.angle||'auto'};this.owner.menu?.paint();
   }).catch(()=>{});
  }
  // the launcher's default is the high-performance card (Launcher.cs GpuFlags); auto leaves the choice to the browser
  const gpuNames={high:'High Performance Card',low:'Power Saving Card',auto:'Browser\'s Choice'},launcherDefault={gpu:'high',angle:'auto'};
  const angleNames={auto:'Automatic',d3d11:'Direct3D 11',d3d11on12:'Direct3D 12',vulkan:'Vulkan',gl:'OpenGL'};
  const launcherRow=(head,key,names,info)=>{
   const values=Object.keys(names),current=()=>this.launcherCfg?.[key]||launcherDefault[key];
   const adjust=direction=>{
    const cfg=this.launcherCfg;if(!cfg)return;
    const value=values[(values.indexOf(current())+direction+values.length)%values.length];
    cfg[key]=value;this.launcherError=null;this.owner.menu.paint();
    fetch('api/launcher/settings',{method:'POST',cache:'no-store',headers:{'X-KI-Ultimate':'1','Content-Type':'application/json'},body:JSON.stringify({[key]:value})})
     .then(r=>r.json()).then(s=>{if(s?.ok)Object.assign(cfg,s);else this.launcherError='Could not save: '+(s?.error||'the server refused');this.owner.menu.paint();})
     .catch(error=>{this.launcherError='Could not save: '+error.message;this.owner.menu.paint();});
   };
   const label=()=>!this.launcherCfg?'Only with KI Ultimate.exe':arrows(names[current()]+(Options.launcherAtStart&&current()!==Options.launcherAtStart[key]?' · reopen the game to apply':''));
   const note=()=>this.launcherError||(!this.launcherCfg?'Needs the game\'s own server (KI Ultimate.exe or Play KI Ultimate.bat on Windows).':
    info()+' Takes effect the next time KI Ultimate.exe opens the game.'+(this.launcherCfg.launcher?'':' This copy has no KI Ultimate.exe: in your own browser, pick the card in Windows Settings › System › Display › Graphics instead.'));
   return [{label:head,cls:'mi-head',skip:true},{label,cls:'mi-sub',adjust,act:()=>adjust(1),info:note}];
  };
  const choice=[
   ...launcherRow('Use Graphics Card','gpu',gpuNames,()=>'On a PC with two graphics cards, High Performance (the default) is usually the separate card (NVIDIA or AMD) and Power Saving the one built into the processor. Browser\'s Choice leaves it to the browser, which can pick the slower one. Now drawing on '+KIGL.shortName(app.gl.renderer)+'.'),
   ...launcherRow('Drawing API','angle',angleNames,()=>'What the browser turns the game\'s WebGL drawing into. Automatic is Direct3D 11, the most tested; try another if the game draws wrongly or slowly on your card.')
  ];
  // read-only rows (what the browser reports): shown, never selected
  const hw={
   card:[{label:'Graphics card',cls:'mi-head',skip:true},
    {label:()=>KIGL.shortName(app.gl.renderer)+(app.gl.software?' · SOFTWARE RENDERING':''),cls:'mi-sub',skip:true}],
   api:[{label:'Graphics API',cls:'mi-head',skip:true},
    {label:()=>app.gl.api+(app.gl.software?' · software':' · accelerated')+' · WebGPU '+(navigator.gpu?(this.gpuAdapter||'checking'):'none'),cls:'mi-sub',skip:true}],
   display:[{label:'Display',cls:'mi-head',skip:true},
    {label:()=>(app.displayHz?Math.round(app.displayHz)+' Hz':'measuring')+' · canvas '+app.gl.canvas.width+'x'+app.gl.canvas.height+' · '+(window.devicePixelRatio||1)+'x pixel ratio',cls:'mi-sub',skip:true}],
   cpu:[{label:'Processor and memory',cls:'mi-head',skip:true},
    {label:()=>{const m=performance.memory;return (navigator.hardwareConcurrency||'?')+' threads · system RAM '+(navigator.deviceMemory?(navigator.deviceMemory>=8?'8 GB or more':navigator.deviceMemory+' GB'):'not reported')+(m?' · page heap '+mb(m.usedJSHeapSize)+' of '+mb(m.jsHeapSizeLimit):'');},cls:'mi-sub',skip:true}]
  };
  const rows=(label,values,current,set)=>{
   const adjust=direction=>{
    const index=values.indexOf(current());
    set(values[(index+direction+values.length)%values.length]);
    this.owner.menu.paint();
   };
   const text=()=>label==='Rendering cadence'?(current()?current()+' FPS':'Display rate'):current()+' MB';
   return [{label,cls:'mi-head',skip:true},{label:()=>arrows(text()),cls:'mi-sub',adjust,act:()=>adjust(1),info:label==='Rendering cadence'?'How often the picture is redrawn. The game itself always runs at 60 steps a second; Display rate redraws on every frame your monitor shows.':undefined}];
  };
  // three sections a page: the caches, then drawing, then the machine (read only: LT / RT shows it)
  this.show('HARDWARE SETTINGS',[
   ...rows('GPU texture cache',[64,128,256,512,1024],()=>Math.round(cache.budget/1048576),value=>app.setCacheBudget('gpu',value)),
   ...rows('RAM decoded cache',[256,512,1024,2048],()=>Math.round(cache.ramBudget/1048576),value=>app.setCacheBudget('ram',value)),
   {label:'Resident textures',cls:'mi-head',skip:true},
   {label:()=> (cache.bytes/1048576).toFixed(1)+' MB GPU / '+(cache.ramBytes/1048576).toFixed(1)+' MB RAM',cls:'mi-sub',skip:true},
   ...rows('Rendering cadence',app.renderRates,()=>app.renderFPS,value=>app.setRenderFPS(value)),
   {label:'Edge Smoothing (MSAA)',cls:'mi-head',skip:true},
   {label:()=>arrows((KIGL.msaa()?'On':'Off')+(KIGL.msaa()!==app.gl.msaa?' · reload to apply':'')),cls:'mi-sub',adjust:msaa,act:()=>msaa(1),info:'Smooths the edges of rotated sprites only; the art itself is unaffected. Off saves a little GPU time every frame. Takes effect the next time the page loads.'},
   ...hw.display,...hw.card,...choice,...hw.api,...hw.cpu,
   // Slowdown Guard (perf-guard.js): drops optional effects for the session when the PC falls behind
   {label:'Slowdown Guard',cls:'mi-head',skip:true},
   {label:()=>{const g=globalThis.KIPerfGuard;return arrows(!g?'Not available':(g.enabled()?'On':'Off')+(g.dropped.size?' · '+g.dropped.size+' turned off':''));},cls:'mi-sub',
    adjust:()=>{const g=globalThis.KIPerfGuard;if(g){g.setEnabled(!g.enabled());this.owner.menu.paint();}},act:()=>{const g=globalThis.KIPerfGuard;if(g){g.setEnabled(!g.enabled());this.owner.menu.paint();}},
    info:()=>{const g=globalThis.KIPerfGuard,names={weather:'stage weather',particles:'Extra hit effects',menuVfx:'menu fire and smoke',upscales:'Upscaled fighter art',supersample:'Supersampling'};
     return 'When this PC cannot keep up, turns off stage weather, Extra hit effects and the menu fire for the rest of the session, then asks before turning off Upscaled art or Supersampling. Your saved settings never change.'+
      (g?.dropped.size?' Off this session: '+[...g.dropped].map(n=>names[n]).join(', ')+'.':'');}}
  ],()=>this.graphics(12),null,{breaks:[0,6,12,18],cls:'hardware-menu'});
  this.owner.menu.i=selection;this.owner.menu.paint();
 }
 arcade(game){const profile=this.app.arcadeProfile,p=profile.game(game);this.show('KI'+game+' ARCADE',[
  {label:'Freeplay · '+(p.freeplayEnabled?'On':'Off')+(p.earned?'':' · Locked'),disabled:!p.earned,act:()=>{profile.set(game,{freeplayEnabled:!p.freeplayEnabled});this.arcade(game);}},
  {label:'Blood · '+(p.blood?'On':'Off'),act:()=>{profile.set(game,{blood:!p.blood});this.arcade(game);}},
  {label:'Difficulty · '+KIArcadeProfile.LEVELS[p.difficulty],act:()=>this.difficulty(game)},
  {label:'Back',act:()=>this.gameplay(game-1)}
 ],()=>this.gameplay(game-1),'Freeplay must be unlocked by winning on Hard difficulty.'+(game===1?' Win on Medium to unlock Hard; win on Hard to unlock Extra Hard.':'')+' Changes apply to the next arcade run.');}
 difficulty(game){const p=this.app.arcadeProfile.game(game);this.show('KI'+game+' · DIFFICULTY',KIArcadeProfile.LEVELS.map((label,difficulty)=>({label:label+(!KIArcadeProfile.unlocked(game,p,difficulty)?' · Locked':''),disabled:!KIArcadeProfile.unlocked(game,p,difficulty),act:()=>{this.app.arcadeProfile.set(game,{difficulty});this.arcade(game);}})).concat({label:'Back',act:()=>this.arcade(game)}),()=>this.arcade(game));}
}
// Sound Test labels per game: KI1 names identified by ear by the user, plus uses from the code.
// Fill-in sheet: docs/sound-labels.xlsx (tools/sound-label-sheet.py).
// clip names: a Developer rename (Sound Test, kiu.soundNames in this browser) over the built-in list below
// Renderer note for the Graphics page and Hardware Settings: what the game draws with, and why there is no Vulkan switch
Options.rendererNote=app=>'Sprites are drawn with '+app.gl.api+' through the browser, which maps it onto Direct3D, Vulkan or Metal itself (the name in brackets says which). '+
 (app.gl.software?'The browser fell back to software rendering: turn on hardware acceleration in its settings. ':'')+
 'Select to choose the graphics card and API KI Ultimate.exe opens the game with.';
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
