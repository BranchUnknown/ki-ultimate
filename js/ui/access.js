// Accessibility settings (Options > Settings > Accessibility), saved in localStorage:
//  colorblind  'off' | 'protan' | 'deutan' | 'tritan'  daltonize correction (Machado 2009 simulation, Fidaner error
//              shift) as an SVG feColorMatrix that options.js puts first in #stage's CSS filter
//  hudHiVis    true / false   thicker outlines and solid backings on HUD bars and text (#stage.hud-hivis, style.css)
//  shake       1 | .5 | 0     screen-shake scale (native-test.js draw)
//  holdRepeat  true / false   holding an attack button repeats it (input.js read, fights only, not menus)
//  panning     'off' | 'normal' | 'wide'   fighters' own sounds panned to where they stand (native-audio.js)
//  sideCalls   'off' | 'p1' | 'p2'   says Left! / Right! when that player is crossed up (native-test.js sideCallout)
//  mirrorPitch true / false   mirror matches: the second fighter's sounds 3 semitones down (native-test.js)
//  shapes      'off' | 'overlay' | 'blocks'   fighters as solid colour shapes (P1 dark blue, P2 bright red) with attack
//              boxes coloured by strength, over the art or in place of it (native-test.js drawShapeView)
//  hudClock    .5 .. 1.5 (default 1.25)       round clock size in Ultimate fights (--hud-clock-size on #stage, style.css)
//  hudCallouts .5 .. 1.2 (default .75)        READY, K.O., the win titles and PLAYER n WINS / DRAW (--hud-callout-size)
//  plainStage  true / false   fights on black: no stage art, props or weather; yellow edge lines and orange knock-off
//              ground lines (native-test.js drawStageGuides)
(function(){
'use strict';
const COLORBLIND=[['off','Off'],['protan','Protanopia'],['deutan','Deuteranopia'],['tritan','Tritanopia']];
const MATRIX={
 protan:'1 0 0 0 0  0.4789 0.4769 0.0442 0 0  0.5973 -0.6887 1.0914 0 0  0 0 0 1 0',
 deutan:'1 0 0 0 0  0.1628 0.7250 0.1122 0 0  0.4547 -0.6454 1.1907 0 0  0 0 0 1 0',
 tritan:'0.9967 -0.4840 0.4873 0 0  -0.0033 0.5160 0.4873 0 0  0 0 1 0 0  0 0 0 1 0'};
const SHAKE=[[1,'Full'],[.5,'Reduced'],[0,'Off']];
const PANNING=[['normal','Normal'],['wide','Wide'],['off','Off']];
const SIDE_CALLS=[['off','Off'],['p1','Player 1'],['p2','Player 2']];
// 'custom': the player's own color from the color wheel (color-wheel.js), saved as kiu.silhouetteCustom0 / 1 ('#rrggbb')
const SILHOUETTES=[['cyan','Cyan',[.2,.9,1,1]],['yellow','Yellow',[1,.9,.15,1]],['white','White',[1,1,1,1]],['pink','Pink',[1,.4,.8,1]],['green','Green',[.35,1,.35,1]],['custom','Custom',null]];
const hexRGBA=hex=>{const m=/^#([0-9a-f]{6})$/i.exec(hex||'');if(!m)return null;const n=parseInt(m[1],16);return [(n>>16&255)/255,(n>>8&255)/255,(n&255)/255,1];};
const VOLUMES=[[0,'Off'],[.33,'Low'],[.66,'Medium'],[1,'High']];
const SHAPES=[['off','Off'],['overlay','Overlay'],['blocks','Blocks']];
// [value, label] steps; callout scaling is capped to keep the large award art inside the fight picture.
const sizes=list=>list.map(v=>[v,v===1?'Normal':Math.round(v*100)+'%']);
const GAME_SPEEDS=[.5,.6,.7,.8,.9,1];
const CLOCK_SIZES=sizes([.5,.6,.7,.8,.9,1,1.1,1.25,1.5]),CALLOUT_SIZES=sizes([.5,.6,.7,.75,.8,.9,1,1.1,1.2]);
const hudSize=(list,key,fallback)=>{const v=load(key,fallback);return list.some(p=>p[0]===v)?v:fallback;};
const load=(k,d)=>{try{const v=localStorage.getItem(k);return v===null?d:JSON.parse(v);}catch{return d;}};
const save=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch{}};
const state={colorblind:load('kiu.colorblind','off'),hudHiVis:!!load('kiu.hudHiVis',false),shake:load('kiu.shake',1),holdRepeat:!!load('kiu.holdRepeat',false),panning:load('kiu.panning','normal'),mirrorPitch:load('kiu.mirrorPitch',true)!==false,sideCalls:load('kiu.sideCalls','off'),shapes:load('kiu.shapes','off'),plainStage:!!load('kiu.plainStage',false),hudClock:hudSize(CLOCK_SIZES,'kiu.hudClock',1.25),hudCallouts:hudSize(CALLOUT_SIZES,'kiu.hudCallouts',.75)};
if(!SHAPES.some(p=>p[0]===state.shapes))state.shapes='off';
// Fighter Shapes and Plain Stage are in Developer > Gameplay Tools > Experimental: a saved choice counts only while
// Developer is unlocked, so nobody is left with one on and no menu to turn it off.
const devOpen=()=>globalThis.__app?.metaProfile?.state.hideDev===false;
if(!SIDE_CALLS.some(p=>p[0]===state.sideCalls))state.sideCalls='off';
if(!PANNING.some(p=>p[0]===state.panning))state.panning='normal';
if(!MATRIX[state.colorblind])state.colorblind='off';
if(!SHAKE.some(s=>s[0]===state.shake))state.shake=1;
function ensureFilters(){if(typeof document==='undefined'||document.getElementById('kiu-cb-filters'))return;
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.id='kiu-cb-filters';svg.setAttribute('width','0');svg.setAttribute('height','0');svg.style.position='absolute';
 svg.innerHTML=Object.entries(MATRIX).map(([k,m])=>'<filter id="kiu-cb-'+k+'" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="'+m+'"/></filter>').join('');
 document.body.appendChild(svg);}
// the HUD size settings as CSS custom properties for #stage
function hudVars(){return {'--hud-clock-size':String(state.hudClock),'--hud-callout-size':String(state.hudCallouts)};}
function applyHud(){const stage=typeof document!=='undefined'&&document.getElementById('stage');if(!stage)return;stage.classList.toggle('hud-hivis',state.hudHiVis);for(const [k,v] of Object.entries(hudVars()))stage.style.setProperty(k,v);}
const api={GAME_SPEEDS,COLORBLIND,SHAKE,PANNING,SIDE_CALLS,SHAPES,SILHOUETTES,VOLUMES,CLOCK_SIZES,CALLOUT_SIZES,
 get silhouettes(){return state.silhouettes??=load('kiu.silhouettes',false)===true;},
 setSilhouettes(v){state.silhouettes=!!v;save('kiu.silhouettes',state.silhouettes);},
 silhouetteColor(side){const fallback=SILHOUETTES[side];const id=state['silhouette'+side]??=load('kiu.silhouette'+side,fallback[0]);
  if(id==='custom'){const rgba=hexRGBA(this.silhouetteCustom(side));return rgba?['custom','Custom',rgba]:fallback;}
  return SILHOUETTES.find(c=>c[0]===id)||fallback;},
 setSilhouetteColor(side,id){if(!SILHOUETTES.some(c=>c[0]===id))return;state['silhouette'+side]=id;save('kiu.silhouette'+side,id);},
 // the color wheel's color for a side ('#rrggbb'; until one is picked, the side's own preset)
 silhouetteCustom(side){const v=state['silhouetteCustom'+side]??=load('kiu.silhouetteCustom'+side,null);if(hexRGBA(v))return v;
  return '#'+SILHOUETTES[side][2].slice(0,3).map(x=>Math.round(x*255).toString(16).padStart(2,'0')).join('');},
 setSilhouetteCustom(side,hex){if(!hexRGBA(hex))return;state['silhouetteCustom'+side]=hex.toLowerCase();save('kiu.silhouetteCustom'+side,state['silhouetteCustom'+side]);this.setSilhouetteColor(side,'custom');},
 get proximity(){const v=state.proximity??=load('kiu.proximity',0);return VOLUMES.some(x=>x[0]===v)?v:0;},
 setProximity(v){state.proximity=v;save('kiu.proximity',v);},
 cueVolume(cue){const v=state[cue]??=load('kiu.cue.'+cue,0);return VOLUMES.some(x=>x[0]===v)?v:0;},
 setCueVolume(cue,v){if(!VOLUMES.some(x=>x[0]===v))return;state[cue]=v;save('kiu.cue.'+cue,v);},
 get gameSpeedEnabled(){return state.gameSpeedEnabled??=load('kiu.gameSpeedEnabled',false)===true;},
 setGameSpeedEnabled(v){state.gameSpeedEnabled=!!v;save('kiu.gameSpeedEnabled',state.gameSpeedEnabled);},
 get gameSpeed(){if(!this.gameSpeedEnabled)return 1;const v=state.gameSpeed??=load('kiu.gameSpeed',1);return GAME_SPEEDS.includes(v)?v:1;},
 setGameSpeed(v){if(!GAME_SPEEDS.includes(v))return;state.gameSpeed=v;save('kiu.gameSpeed',v);},
 get rumble(){return state.rumble??=load('kiu.rumble',true)!==false;},
 setRumble(v){state.rumble=!!v;save('kiu.rumble',state.rumble);},
 get rumbleStrength(){const v=state.rumbleStrength??=load('kiu.rumbleStrength',1);return Number.isFinite(v)?Math.max(.1,Math.min(1,v)):1;},
 setRumbleStrength(v){if(!Number.isFinite(v))return;state.rumbleStrength=Math.max(.1,Math.min(1,v));save('kiu.rumbleStrength',state.rumbleStrength);},
 get simpleSpecials(){return state.simpleSpecials??=load('kiu.simpleSpecials',false)===true;},
 setSimpleSpecials(v){state.simpleSpecials=!!v;save('kiu.simpleSpecials',state.simpleSpecials);},
 get simpleCombat(){const v=state.simpleCombat??=load('kiu.simpleCombat',0);return [0,1,2,3].includes(v)?v:0;},
 setSimpleCombat(v){state.simpleCombat=v&3;save('kiu.simpleCombat',state.simpleCombat);},
 get hudClock(){return state.hudClock;},setHudClock(v){if(!CLOCK_SIZES.some(p=>p[0]===v))return;state.hudClock=v;save('kiu.hudClock',v);applyHud();},
 get hudCallouts(){return state.hudCallouts;},setHudCallouts(v){if(!CALLOUT_SIZES.some(p=>p[0]===v))return;state.hudCallouts=v;save('kiu.hudCallouts',v);applyHud();},
 hudVars,
 get plainStage(){return devOpen()&&state.plainStage;},setPlainStage(v){state.plainStage=!!v;save('kiu.plainStage',state.plainStage);},
 get shapes(){return devOpen()?state.shapes:'off';},setShapes(v){if(!SHAPES.some(p=>p[0]===v))return;state.shapes=v;save('kiu.shapes',v);},
 get sideCalls(){return state.sideCalls;},setSideCalls(v){if(!SIDE_CALLS.some(p=>p[0]===v))return;state.sideCalls=v;save('kiu.sideCalls',v);},
 get panning(){return state.panning;},get mirrorPitch(){return state.mirrorPitch;},
 setPanning(v){if(!PANNING.some(p=>p[0]===v))return;state.panning=v;save('kiu.panning',v);},
 setMirrorPitch(v){state.mirrorPitch=!!v;save('kiu.mirrorPitch',state.mirrorPitch);},
 get colorblind(){return state.colorblind;},get hudHiVis(){return state.hudHiVis;},get shake(){return state.shake;},get holdRepeat(){return state.holdRepeat;},
 // the CSS filter prefix for #stage ('' when off)
 colorFilter(){if(state.colorblind==='off')return '';ensureFilters();return 'url(#kiu-cb-'+state.colorblind+')';},
 setColorblind(v){if(!MATRIX[v]&&v!=='off')return;state.colorblind=v;save('kiu.colorblind',v);globalThis.KIOptions?.applyPicture?.();},
 setHudHiVis(v){state.hudHiVis=!!v;save('kiu.hudHiVis',state.hudHiVis);applyHud();},
 setShake(v){if(!SHAKE.some(s=>s[0]===v))return;state.shake=v;save('kiu.shake',v);},
 setHoldRepeat(v){state.holdRepeat=!!v;save('kiu.holdRepeat',state.holdRepeat);},
 applyHud};
globalThis.KIAccess=api;
if(typeof document!=='undefined'){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',applyHud);else applyHud();}
})();
