// KI Ultimate shell: 1920x1080 stage scaled to the window, fixed 60 Hz logic, screens (select -> fight).
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  function fail(e) { const b = $('err'); b.hidden = false; b.textContent = 'Error: ' + (e && e.stack || e); }
  window.addEventListener('error', (e) => fail(e.error || e.message));
  // a promise nobody caught (a screen's fetch without .catch): logged and shown, without stopping the game
  window.addEventListener('unhandledrejection', (e) => { console.error('Unhandled rejection:', e.reason); toastMsg('Something failed in the background: ' + (e.reason?.message || e.reason)); });

  const app = { ui: $('ui'), nativeTesting: new URLSearchParams(location.search).get('native') === '1' }; window.__app = app;   // (for test/cdp_perf.js)
  app.mode=app.nativeTesting?'training':'versus';
  // custom stage index (Stages/index.json), awaited by the stage editor and the stage select
  // KI 2013 video stages (js/render/video-stage.js) are user-supplied: drop any whose video is not there, so
  // stage select and random picks never land on a stage that can't load
  const videoStages = Promise.all((globalThis.KINativeStageCatalog || []).filter(d => /^ki2013:/.test(d.id) && d.video).map(d => fetch(encodeURI(d.video), { method: 'HEAD', cache: 'no-store' }).then(r => r.ok, () => false).then(ok => { const i = KINativeStageCatalog.indexOf(d); if (!ok && i >= 0) KINativeStageCatalog.splice(i, 1); })));
  if (globalThis.KICustomStages) KICustomStages.ready = Promise.all([KICustomStages.reload().catch(error => console.error('Custom stages:', error)), videoStages]).then(async ([stages]) => { await KICustomStages.loadPackStages(); return stages; });
  let arcadeStorage;try{arcadeStorage=localStorage;}catch{}app.arcadeProfile=new KIArcadeProfile.Profile(arcadeStorage);app.metaProfile=new KIMetaProfile.Profile(arcadeStorage);
  app.toastLayer=Object.assign(document.createElement('div'),{id:'game-toast-layer',className:'game-toast-layer'});
  document.body.appendChild(app.toastLayer);
  app.arcadeProfile.onUnlock=app.metaProfile.onUnlock=KIUnlockToasts.queue(app.toastLayer, () => app.playToastSound?.());
  window.addEventListener('pagehide',()=>{const s=app.screen;if(s instanceof KIArcade&&s.loaded)s.records?.capture(s.board,s.game);});
  app.balancedDanger=true;try{app.balancedDanger=localStorage.getItem('kiu.balancedDanger')!=='0';}catch{}
  app.setBalancedDanger=value=>{app.balancedDanger=!!value;try{localStorage.setItem('kiu.balancedDanger',value?'1':'0');}catch{}};app.ki2SlowMo=true;try{app.ki2SlowMo=localStorage.getItem('kiu.ki2SlowMo')!=='0';}catch{}app.setKi2SlowMo=value=>{app.ki2SlowMo=!!value;try{localStorage.setItem('kiu.ki2SlowMo',value?'1':'0');}catch{}};   // KI2's final-KO slow motion in offline Ultimate matches (native-final-ko.js)
  app.poweredFinishers=true;
  try{app.poweredFinishers=localStorage.getItem('kiu.poweredFinishers')!=='0';}catch{}
  app.setPoweredFinishers=enabled=>{
    app.poweredFinishers=!!enabled;
    try{localStorage.setItem('kiu.poweredFinishers',enabled?'1':'0');}catch{}
  };
  app.healthbarType='KI1';try{app.healthbarType=localStorage.getItem('kiu.healthbarType')==='KI2'?'KI2':'KI1';}catch{}
  app.setHealthbarType=value=>{app.healthbarType=value==='KI2'?'KI2':'KI1';try{localStorage.setItem('kiu.healthbarType',app.healthbarType);}catch{}};
  app.healthbarFrame=true;
  try{app.healthbarFrame=localStorage.getItem('kiu.healthbarFrame')!=='0';}catch{}
  app.setHealthbarFrame=value=>{
    app.healthbarFrame=!!value;
    try{localStorage.setItem('kiu.healthbarFrame',value?'1':'0');}catch{}
  };
  app.airCaptures=false;
  try{app.airCaptures=localStorage.getItem('kiu.airCaptures')==='1';}catch{}
  app.setAirCaptures=value=>{
    app.airCaptures=!!value;
    try{localStorage.setItem('kiu.airCaptures',value?'1':'0');}catch{}
  };
  // Dev › Gameplay Tools › Experimental: combos on a fighter at 0 health skip the hit-meter knockdown (off by default)
  app.zeroHealthCombos=false;try{app.zeroHealthCombos=localStorage.getItem('kiu.zeroHealthCombos')==='1';}catch{}
  app.setZeroHealthCombos=value=>{app.zeroHealthCombos=!!value;try{localStorage.setItem('kiu.zeroHealthCombos',value?'1':'0');}catch{}};
  app.ringOuts=true;try{app.ringOuts=localStorage.getItem('kiu.ringOuts')!=='0';}catch{}
  app.setRingOuts=value=>{app.ringOuts=!!value;try{localStorage.setItem('kiu.ringOuts',value?'1':'0');}catch{}};
  try {
    app.gl = new KIGL($('gl'));
    app.tex = new KITextures(app.gl, 256);   // GPU memory budget (MB): 4x frames are big; more thrashes small GPUs
    app.input = new KIInput();
    // Existing Easy Reach profiles get the same defaults once. Later manual changes stay saved.
    try {
      const pad=app.input.pad;
      if(KIAccess.simpleCombat&&pad.SimpleTapCombo?.length&&pad.SimplePunchSpecial?.length&&pad.SimpleKickSpecial?.length&&
        localStorage.getItem('kiu.easyReachAssists.v1')!=='1')KIOptions.enableEasyReachAssists(app);
    } catch {}
    const KeyboardHelp = globalThis.KIKeyboardHelp;
    if (KeyboardHelp) app.keyboardHelp = new KeyboardHelp(app);
    else import('./ui/keyboard-help.js?v=focus-help-retry').then(() => {
      if (globalThis.KIKeyboardHelp) app.keyboardHelp = new globalThis.KIKeyboardHelp(app);
    }).catch(error => console.warn('Keyboard help could not be loaded:', error));
  } catch (e) { fail(e); return; }

  // Sprite filtering is selected in Display > Graphics and saved.
  try { app.gl.filter = +(localStorage.getItem('kiu.filter') ?? 0) % 4; } catch (e) { app.gl.filter = 0; }
  app.setFilter = value => { app.gl.filter = value; try { localStorage.setItem('kiu.filter', value); } catch (_) {} };
  const toast = document.createElement('div'); toast.className = 'toast'; document.body.appendChild(toast);
  const qf = new URLSearchParams(location.search).get('filter'); if (qf !== null) app.gl.filter = +qf;
  // WebGL without the graphics card (SwiftShader etc., e.g. Chrome with hardware acceleration off or the GPU blocklisted)
  // runs every pixel on the CPU: the game pins the CPU at 100 %. Say so in a banner that stays until it is closed.
  if (app.gl.software) {
    const warn = document.createElement('div');
    warn.setAttribute('role', 'alert');
    warn.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:100000;max-width:820px;padding:14px 18px;background:#400;color:#fff;border:2px solid #f44;border-radius:8px;font:16px/1.4 system-ui,sans-serif;box-shadow:0 4px 24px #000a';
    warn.innerHTML = '<b>Your browser is drawing the game without the graphics card</b> (' + String(app.gl.renderer).replace(/[<>&]/g, '') + '), so it will run very slowly and use all of the CPU.<br>Chrome / Edge / Opera: Settings &rsaquo; System &rsaquo; turn on <i>Use graphics acceleration when available</i>, then restart the browser. If it is already on, open <i>chrome://gpu</i> and check that WebGL says &ldquo;Hardware accelerated&rdquo;. Firefox also works.';
    const close = document.createElement('button'); close.type = 'button'; close.textContent = 'Close'; close.style.cssText = 'margin-left:12px;font:inherit;padding:2px 10px';
    close.onclick = () => warn.remove(); warn.appendChild(close); document.body.appendChild(warn);
  }
  // a longer note at the top of the screen, for other parts of the game (perf-guard.js)
  app.toast = (t, ms = 6000) => { toast.textContent = t; toast.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => toast.classList.remove('on'), ms); };
  app.tex.onWarning=text=>app.toast(text,9000);
  const toastMsg = (t) => { toast.textContent = t; toast.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => toast.classList.remove('on'), 1400); };
  // T: fighter art 4x upscaled / the arcade's original-size frames (much lighter); saved.
  // Original is the default: the 4X images were moved off to D:\KI-Ultimate-4x-Art,
  // so 4X only works after copying them back. New key so an old saved '4X' choice doesn't stick.
  // Without 4X art (KITextureSource.available) every request for 4X stays Original.
  app.has4x = () => !globalThis.KITextureSource || KITextureSource.available('upscale');
  // per fighter: Original art, or 4X with its own 4X art for that colour (a 4X folder may hold only some fighters)
  app.originalArt = (ch, color = 0) => !!app.art1x || !!(globalThis.KITextureSource && !KITextureSource.covers(ch.costumeDir(globalThis.KIRoster?.colorBase ? KIRoster.colorBase(ch, color) : color)));
  try { app.art1x = localStorage.getItem('kiu.art4x') !== '1'; } catch (e) { app.art1x = true; }
  if (/art1x/.test(location.search)) app.art1x = true;
  if (/art4x/.test(location.search)) app.art1x = false;
  if (!app.has4x()) app.art1x = true;
  app.setArtMode = original => { app.art1x = !!original || !app.has4x(); try { localStorage.setItem('kiu.art4x', app.art1x ? '0' : '1'); } catch (_) {} if (globalThis.KIDirectStream) KIDirectStream.enabled = app.originalSource === 'stream'; };
  // Original art comes either straight from the arcade disk images (Direct Stream) or from the dumped PNG folders.
  // Art sources: 'stream' (Direct Stream), 'png' (Original Art, dumped files), 'custom' (Custom Art / Upscales = 4X).
  try { app.originalSource = localStorage.getItem('kiu.originalSource') === 'png' ? 'png' : 'stream'; } catch (_) { app.originalSource = 'stream'; }
  if (/artpng/.test(location.search)) app.originalSource = 'png';
  app.artSource = () => app.art1x ? app.originalSource : 'custom';
  app.setArtSource = kind => {
    if (kind === 'stream' || kind === 'png') { app.originalSource = kind; try { localStorage.setItem('kiu.originalSource', kind); } catch (_) {} app.setArtMode(true); }
    else app.setArtMode(false);
    app.tex?.dropMatching?.(/arcade\/art\/kinst2?\/fighters/);   // re-decode under the new source
  };
  // Direct Stream handles only original-art URLs, so it stays on under 4X for fighters without 4X art (app.originalArt)
  if (globalThis.KIDirectStream) KIDirectStream.enabled = app.originalSource === 'stream';
  try { app.renderScale = Number(localStorage.getItem('kiu.renderScale')) || 1; } catch (_) { app.renderScale = 1; }
  // below 1: fewer pixels than the display (softer, much lighter on a weak graphics card); above 1: supersampling
  app.renderScales = [0.5, 0.75, 1, 1.5, 2];
  if (!app.renderScales.includes(app.renderScale)) app.renderScale = 1;
  // for this session only (the Slowdown Guard): the saved Resolution setting is unchanged
  app.sessionRenderScale = value => { if (!app.renderScales.includes(value)) return; app.renderScale = value; fit(); };
  app.setRenderScale = value => { if (!app.renderScales.includes(value)) return; app.renderScale = value; try { localStorage.setItem('kiu.renderScale', value); } catch (_) {} fit(); };
  const savedNumber=(key,values,fallback)=>{try{const n=Number(localStorage.getItem(key));return values.includes(n)?n:fallback;}catch{return fallback;}};
  app.setCacheBudget=(kind,value)=>{const allowed=kind==='gpu'?[64,128,256,512,1024]:[256,512,1024,2048];if(!allowed.includes(value))return;app.tex[kind==='gpu'?'budget':'ramBudget']=value*1048576;try{localStorage.setItem('kiu.cache.'+kind,value);}catch{}app.tex.trim();app.tex.trimRam();};
  app.setCacheBudget('gpu',savedNumber('kiu.cache.gpu',[64,128,256,512,1024],256));app.setCacheBudget('ram',savedNumber('kiu.cache.ram',[256,512,1024,2048],1024));
  // rendering cadence: 30/60/120/144/240 draws a second, or 0 = every display frame (whatever the monitor's refresh rate)
  app.menuVfx=1;
  try { if(localStorage.getItem('kiu.menuVfx')==='0')app.menuVfx=0; } catch {}
  app.setMenuVfx=value=>{
    app.menuVfx=value;
    try { localStorage.setItem('kiu.menuVfx',value); } catch {}
  };
  app.renderRates=[30,60,120,144,240,0];app.renderFPS=savedNumber('kiu.renderFPS',app.renderRates,60);app.setRenderFPS=value=>{if(!app.renderRates.includes(value))return;app.renderFPS=value;try{localStorage.setItem('kiu.renderFPS',value);}catch{}};
  const videoEffects=['off','scanlines','crt'];
  app.videoOverlay=document.createElement('div');app.videoOverlay.className='video-effect';
  app.videoOverlay.setAttribute('aria-hidden','true');$('stage').appendChild(app.videoOverlay);
  let labsDisplay=false,labLights;
  function setLabsDisplay(active){
    if(labsDisplay===active)return;
    labsDisplay=active;document.body.classList.toggle('ultratech-lab-view',active);
    if(active)labLights??=new KILabLights($('frame'));
  }
  app.setVideoEffect=value=>{if(!videoEffects.includes(value))return;app.videoEffect=value;app.videoOverlay.dataset.mode=value;try{localStorage.setItem('kiu.videoEffect',value);}catch{}};
  // Every start saves the overlay and the scanline look, chosen or not. So once, a saved look that is exactly the one before
  // 1.0.5 (scanlines, 2 px lines every 5 px, 33% dark) is dropped and gets the new default; any other look is the player's own.
  try{
    if(localStorage.getItem('kiu.displayDefaults')!=='2'){
      const sl=JSON.parse(localStorage.getItem('kiu.scanline')||'null');
      if((localStorage.getItem('kiu.videoEffect')||'scanlines')==='scanlines'&&(!sl||sl.thick===2&&sl.gap===3&&sl.dark===.33)){
        localStorage.removeItem('kiu.videoEffect');localStorage.removeItem('kiu.scanline');
      }
      localStorage.setItem('kiu.displayDefaults','2');
    }
  }catch{}
  let videoEffect='crt';try{videoEffect=localStorage.getItem('kiu.videoEffect')||'crt';}catch{}app.setVideoEffect(videoEffects.includes(videoEffect)?videoEffect:'crt');   // default: the Arcade display style (options.js)
  // Scanline look (Options > Display > Scanline Thickness / Spacing / Darkness): CSS variables read by .video-effect. The defaults
  // are thin, wide-spaced dark lines. Values are in the 1920x1080 stage's pixels.
  app.SCANLINE={thick:[1,1.5,2,3,4],gap:[1.5,2,3,4,6],dark:[.2,.33,.45,.6,.75]};app.SCANLINE_DEF={thick:1.5,gap:4,dark:.45};
  app.scanline={...app.SCANLINE_DEF};try{const v=JSON.parse(localStorage.getItem('kiu.scanline')||'{}');for(const k in app.SCANLINE)if(app.SCANLINE[k].includes(v[k]))app.scanline[k]=v[k];}catch{}
  app.setScanline=(k,v)=>{if(!app.SCANLINE[k]?.includes(v))return;app.scanline[k]=v;const st=app.videoOverlay.style,sl=app.scanline;st.setProperty('--sl-line',sl.thick+'px');st.setProperty('--sl-period',(sl.thick+sl.gap)+'px');st.setProperty('--sl-dark',String(sl.dark));try{localStorage.setItem('kiu.scanline',JSON.stringify(sl));}catch{}};
  app.setScanline('thick',app.scanline.thick);
  // Options > Display > Start in Fullscreen: a browser only allows full screen after a key press or click, so the first one
  // goes full screen (unless the window already fills the screen: KI Ultimate.exe opened it full screen, or F11)
  try{if(localStorage.getItem('kiu.startFullscreen')==='1'){const go=()=>{removeEventListener('keydown',go,true);removeEventListener('pointerdown',go,true);if(document.fullscreenElement||(innerWidth>=screen.width&&innerHeight>=screen.height))return;document.documentElement.requestFullscreen?.().catch(()=>{});};addEventListener('keydown',go,true);addEventListener('pointerdown',go,true);}}catch{}
  const arcadeFrame = document.createElement('div'), arcadeFrameBacking = document.createElement('div');
  arcadeFrame.className = 'arcade-frame-overlay';
  arcadeFrameBacking.className = 'arcade-frame-backing';   // black under the bezel (style.css)
  arcadeFrame.setAttribute('aria-hidden', 'true'); arcadeFrameBacking.setAttribute('aria-hidden', 'true');
  $('stage').append(arcadeFrameBacking, arcadeFrame);
  const showArcadeFrame = enabled => {
    if(arcadeFrame.hidden===!enabled)return;
    arcadeFrame.hidden = !enabled; arcadeFrameBacking.hidden = !enabled;
  };
  app.setArcadeFrame = enabled => {
    app.arcadeFrame=!!enabled;
    showArcadeFrame(app.arcadeFrameMode()!=='off');
    try { localStorage.setItem('kiu.arcadeFrame', enabled ? '1' : '0'); } catch {}
  };
  app.arcadeFrameStyle='commands';   // Bezel + Stickers unless the player chose the plain bezel
  try{if(localStorage.getItem('kiu.arcadeFrameStyle')==='standard')app.arcadeFrameStyle='standard';}catch{}
  app.setArcadeFrameStyle = style => {
    app.arcadeFrameStyle=style==='commands'?'commands':'standard';
    try{localStorage.setItem('kiu.arcadeFrameStyle',app.arcadeFrameStyle);}catch{}
  };
  app.classicArcadeFrame='commands';
  try{
    const mode=localStorage.getItem('kiu.classicArcadeFrame');
    if(mode==='off'||mode==='standard')app.classicArcadeFrame=mode;
  }catch{}
  app.arcadeFrameMode=(classic=app.screen instanceof KIArcade)=>classic?app.classicArcadeFrame:app.arcadeFrame?app.arcadeFrameStyle:'off';
  app.setArcadeFrameMode=(mode,classic=app.screen instanceof KIArcade)=>{
    if(classic){
      app.classicArcadeFrame=mode;
      try{localStorage.setItem('kiu.classicArcadeFrame',mode);}catch{}
      showArcadeFrame(app.arcadeFrameMode()!=='off');
      return;
    }
    if(mode!=='off')app.setArcadeFrameStyle(mode);
    app.setArcadeFrame(mode!=='off');
  };
  app.commandBezelEnabled=()=>app.arcadeFrameMode()==='commands';
  const overscanPercent=value=>Number.isFinite(value)?Math.min(10,Math.max(-10,Math.round(value))):0;
  app.classicOverscan=[-3,-3];
  try{
    const stored=JSON.parse(localStorage.getItem('kiu.classicOverscan'));
    if(Array.isArray(stored))app.classicOverscan=[overscanPercent(stored[0]),overscanPercent(stored[1])];
  }catch{}
  app.setClassicOverscan=(axis,value)=>{
    app.classicOverscan[axis]=overscanPercent(value);
    try{localStorage.setItem('kiu.classicOverscan',JSON.stringify(app.classicOverscan));}catch{}
  };
  // on by default: the bezel is part of the default Arcade display style (Options › Display); '0' = turned off
  let arcadeFrameEnabled = true;
  try { arcadeFrameEnabled = localStorage.getItem('kiu.arcadeFrame') !== '0'; } catch {}
  app.arcadeFrame=arcadeFrameEnabled;
  showArcadeFrame(arcadeFrameEnabled);
  // P: performance readout (game logic / drawing per frame, display rate)
  const perf = document.createElement('section'); perf.className = 'perf';
  perf.hidden = app.metaProfile.state.hideDev !== false || !/perf/.test(location.search);
  const perfTitle = document.createElement('h2'); perfTitle.textContent = 'Dev Readout';
  const perfStats = document.createElement('div');
  perf.append(perfTitle, perfStats); document.body.appendChild(perf);
  app.perf = { logic: 0, draw: 0, frames: 0, t0: performance.now(), el: perf };
  const fpsReadout=document.createElement('div');
  fpsReadout.className='fps-readout';
  fpsReadout.hidden=true;
  fpsReadout.textContent='— FPS';
  fpsReadout.setAttribute('aria-label','Rendered frames per second');
  document.body.appendChild(fpsReadout);
  app.fpsReadout=fpsReadout;
  window.addEventListener('keydown',event=>{
    if(event.code!=='KeyF'||event.repeat||event.ctrlKey||event.altKey||event.metaKey)return;
    if(event.target.closest?.('input,select,textarea,[contenteditable],[data-live-controls]'))return;
    event.preventDefault();
    fpsReadout.hidden=!fpsReadout.hidden;
  });
  window.addEventListener('keydown', (e) => {
    if(e.target.closest?.('[data-live-controls]'))return;
    if (e.repeat) return;
    if (e.code === 'KeyT') { if (app.screen instanceof KISelect) { app.setArtMode(!app.art1x); app.screen.updateTextureHint(); } else toastMsg('Choose a texture pack on character select.'); }
    if (e.code === 'KeyP'&&!(app.screen instanceof KIArcade))perf.hidden = app.metaProfile.state.hideDev !== false || !perf.hidden;
  });
  function playWidth() { return app.wideView ? 1920 : 1440; }
  function fit() {
    if (app.gl.gl.isContextLost()) return;
    // fit the 4:3 play area (1440 x 1080 in the middle of the logical stage) like the SNES port; the 16:9 sides are clipped,
    // except while a Widescreen fight is on screen (app.wideView): then the whole 1920 x 1080 stage fits
    const s = Math.min(window.innerWidth / playWidth(), window.innerHeight / 1080);
    $('stage').style.transform = 'scale(' + s + ')';
    app.toastLayer.style.transform='translate(-50%,-50%) scale('+s+')';
    perf.style.setProperty('--dev-prompt-offset',52*s+'px');perf.style.width=680*s+'px';perf.style.top=((window.innerHeight-1080*s)/2+82*s)+'px';perf.style.fontSize=Math.max(10,14*s)+'px';
    // render at the real pixel size (sharper on big screens, cheaper on small ones)
    const dpr = window.devicePixelRatio || 1;
    // Render at display resolution or a selected supersampling scale; cap at 4K and the GPU limits.
    const limit = Math.min(3840, app.gl.gl.getParameter(app.gl.gl.MAX_RENDERBUFFER_SIZE), app.gl.gl.getParameter(app.gl.gl.MAX_VIEWPORT_DIMS)[0]);
    const k = Math.min(limit / 1920, s * dpr * app.renderScale);
    app.gl.resize(Math.round(1920 * k), Math.round(1080 * k));
  }
  // black over everything outside the play area, 1 device pixel into it: the GPU-layered game canvas is clipped a
  // pixel differently from the bezel, and at fractional scales a sliver of picture showed past the bezel's outer edge
  const playMask = document.createElement('div'); playMask.className = 'play-area-mask'; playMask.setAttribute('aria-hidden', 'true');
  $('frame').append(playMask);
  const fitMask = () => {
    const W = playWidth(), s = Math.min(window.innerWidth / W, window.innerHeight / 1080), d = window.devicePixelRatio || 1;
    const x0 = Math.ceil((window.innerWidth - W * s) / 2 * d + 1) / d, x1 = Math.floor((window.innerWidth + W * s) / 2 * d - 1) / d;
    const y0 = Math.ceil((window.innerHeight - 1080 * s) / 2 * d + 1) / d, y1 = Math.floor((window.innerHeight + 1080 * s) / 2 * d - 1) / d;
    Object.assign(playMask.style, { left: x0 + 'px', top: y0 + 'px', width: (x1 - x0) + 'px', height: (y1 - y0) + 'px' });
  };
  window.addEventListener('resize', fit); window.addEventListener('resize', fitMask); fit(); fitMask();
  // Widescreen (Options > Display, js/render/native-stage.js): a screen that draws the 16:9 sides asks for them each frame
  // (app.wideRequest); anything else (menus, select screens) keeps the 4:3 fit
  const stageNode=$('stage');
  const edges=stageNode.insertBefore(Object.assign(document.createElement('div'),{className:'blurred-stage-edges',hidden:true}),app.ui);
  edges.setAttribute('aria-hidden','true');
  const commandArt=stageNode.appendChild(Object.assign(document.createElement('div'),{className:'fighter-command-panels',hidden:true}));
  const marquee=new Image();marquee.className='cabinet-marquee';
  const commandCards=Object.assign(document.createElement('div'),{className:'fighter-command-cards',hidden:true});
  // Each fighter's victory pose: frames setup made from the player's own copy (KI1 finisher banks, KI2 streamed art)
  const pose1=(type,frame)=>'arcade/art/kinst/finishers/'+type+'/0-c0-s0-'+frame+'.png',pose2=name=>'assets/native-ki2-streams/preview-'+name+'.png';
  const victoryPose={
    ki1_jago:pose1(1,'a93-f25'),ki1_tjcombo:pose1(2,'a79-f22'),ki1_spinal:pose1(3,'a92-f19'),ki1_thunder:pose1(4,'a93-f10'),
    ki1_glacius:pose1(5,'a102-f23'),ki1_fulgore:pose1(6,'a81-f24'),ki1_cinder:pose1(7,'a79-f18'),ki1_sabrewulf:pose1(8,'a88-f22'),
    ki1_orchid:pose1(9,'a89-f32'),ki1_riptor:pose1(10,'a165-f42'),ki1_eyedol:pose1(11,'a47-f19'),
    ki2_jago:pose2('p1-f139200-cd30'),ki2_combo:pose2('p7-f137184-10628'),ki2_spinal:pose2('p13-f137360-1954c'),ki2_tusk:pose2('p19-f137571-18aec'),
    ki2_glacius:pose2('p25-f137781-d1f8'),ki2_fulgore:pose2('p31-f137898-12278'),ki2_kimwu:pose2('p37-f138055-131c4'),ki2_sabrewulf:pose2('p43-f138216-1ab4c'),
    ki2_orchid:pose2('p49-f138442-12920'),ki2_maya:pose2('p55-f138599-1f0b8'),ki2_gargos:pose2('p61-f138855-24dac'),
  };
  const castStrip=Object.assign(document.createElement('div'),{className:'cabinet-victory-cast'});
  const cabinetControls=Object.assign(document.createElement('div'),{className:'cabinet-bezel-controls'});
  commandArt.append(marquee,commandCards,castStrip,cabinetControls);
  let cardRetraction=null;
  function hideCommandCards(){
    if(commandCards.hidden||cardRetraction!==null)return;
    const finish=()=>{
      cardRetraction=null;
      commandCards.hidden=true;
      commandCards.dataset.fighters='';
      commandCards.classList.remove('retracting');
      if(commandArt.classList.contains('cards-only'))commandArt.hidden=true;
    };
    commandCards.classList.remove('entering');
    commandCards.classList.add('retracting');
    cardRetraction=setTimeout(finish,420);
  }
  app.setWideView = mode => {
    const on=!!mode&&!(app.screen instanceof KIArcade);
    edges.hidden=!on||mode!=='blur';
    if(app.wideView===on)return;
    app.wideView=on;document.body.classList.toggle('wide-view',on);fit();fitMask();
  };
  function updateCommandPanels(screen,wide){
    const classic=screen instanceof KIArcade,ultimate=screen instanceof KINativeTest;
    const live=classic?screen.loaded&&!screen.poweredDown:ultimate&&(screen.vsLoading||screen.loadingComplete&&screen.actors);
    const bezel=!!live&&app.commandBezelEnabled(),stickers=!!live&&wide==='stickers'&&!bezel;
    const show=bezel||stickers;
    stageNode.classList.toggle('command-bezel',bezel);
    stageNode.classList.toggle('sticker-bezel',stickers);
    commandArt.classList.toggle('cards-only',!show);
    commandArt.hidden=!show&&commandCards.hidden;
    if(classic){
      const parent=bezel?cabinetControls:app.ui;
      for(const control of [screen.startFoot,screen.creditsHud,screen.pauseFoot])
        if(control&&control.parentNode!==parent)parent.appendChild(control);
    }
    if(!show){hideCommandCards();return;}
    const castKey=classic?String(screen.game):'all';
    if(castStrip.dataset.cast!==castKey){
      castStrip.dataset.cast=castKey;
      const ki2=classic&&screen.game===2;
      // the KI / KI2 logos in img/arcade-bezel/ are original arcade art: they stay out of releases (tools/release/distributable.json),
      // where the frame shows the Ultimate logo. A pose setup has not made yet shows as the select portrait.
      marquee.onerror=()=>{marquee.onerror=null;marquee.src='img/ultimate.png';marquee.classList.remove('ki2');};
      marquee.src=!classic?'img/ultimate.png':ki2?'img/arcade-bezel/marquee-ki2.png':'img/arcade-bezel/marquee.png';
      marquee.alt=!classic?'Killer Instinct Ultimate':ki2?'Killer Instinct 2':'Killer Instinct';
      marquee.classList.toggle('ki2',ki2);
      castStrip.replaceChildren(...KIRoster.cast.filter(ch=>!ch.ultimateOnly&&(!classic||ch.game===screen.game)).map(ch=>{
        const still=new Image();still.onerror=()=>{still.onerror=()=>still.remove();still.src=ch.arcadePortraitUrl;};still.src=victoryPose[ch.id];still.alt=ch.name;still.title=ch.name;
        return still;
      }));
    }
    const match=ultimate?screen.world?.match:null;
    const ended=match?.phase==='over'&&!screen.world.training&&!screen.teamContinues?.();
    const fighters=classic&&screen.shapes?.fighting()?screen.g.P.map(address=>{
      const m=screen.board.m,type=m.rd8(address+0xBC)||m.rd8(address);
      return KIRoster.cast.find(c=>!c.ultimateOnly&&c.game===screen.game&&c.type===type);
    }):ultimate&&screen.loadingComplete&&!screen.vsLoading&&!ended?screen.pick?.map(p=>p.char):null;
    if(!fighters?.[0]||!fighters[1]){hideCommandCards();return;}
    const reveal=commandCards.hidden||commandCards.screen!==screen||cardRetraction!==null;
    if(cardRetraction!==null){clearTimeout(cardRetraction);cardRetraction=null;}
    commandCards.classList.remove('retracting');
    commandCards.classList.toggle('command-layout',bezel);
    commandCards.hidden=false;commandCards.screen=screen;
    const danger=classic?screen.g.P.some(address=>{
      const m=screen.board.m;
      return m.rd8(address+0x8F)&&!m.rd16(address+0x54)&&m.rd8(address+0xE4);
    })||!!screen.board.m.rd16(screen.game===1?0x88089F10:0x887F9828):
      screen.actors?.slice(0,2).some(actor=>actor.read(0x8F)&&!actor.read(0x54,2)&&actor.read(0xE4))||
      !!screen.world?.sceneState?.finisher;
    const key=fighters.map(ch=>ch.id).join('|')+(danger?'|finishers':'|specials');
    if(!reveal&&commandCards.dataset.fighters===key)return;
    if(reveal)commandCards.classList.add('entering');
    commandCards.dataset.fighters=key;
    const cards=fighters.map((ch,i)=>{
      const card=(!reveal&&commandCards.children[i])||document.createElement('section');
      card.className='fighter-command-card';
      const portrait=new Image();portrait.src=ch.arcadePortraitUrl||ch.portraitUrl;portrait.alt='';
      const heading=document.createElement('h2');heading.textContent='P'+(i+1)+' · '+ch.name;
      card.replaceChildren(portrait,heading);
      const sections=globalThis.KIMoveData?.(ch)||[];
      const usable=move=>move.input?.length&&!move.sub;
      const specials=sections.filter(sec=>/special/i.test(sec.name)).flatMap(sec=>sec.moves).filter(usable);
      const finishers=sections.filter(sec=>/finisher/i.test(sec.name)).flatMap(sec=>sec.moves).filter(usable);
      if(ultimate&&ch.game===2&&!ch.standalone&&globalThis.KINativeHumiliation&&!finishers.some(move=>/humiliation/i.test(move.name))){
        const input=KINativeHumiliation.command(ch.type);
        if(input?.length)finishers.push({name:'Humiliation',input});
      }
      const ultra=finishers.find(move=>/^ultra(?: combo)?$/i.test(move.name));
      const ultimateMove=finishers.find(move=>/^ultimate\b/i.test(move.name));
      const moves=danger?finishers:[...specials.slice(0,4),...[ultra,ultimateMove].filter(Boolean)];
      for(const move of moves){
        const row=document.createElement('div'),name=document.createElement('span'),input=document.createElement('span');
        name.textContent=move.name;input.className='fighter-command-input';input.innerHTML=KIMoveIcons.render(move.input);
        row.append(name,input);card.append(row);
      }
      return card;
    });
    if(reveal)commandCards.replaceChildren(...cards);
  }

  // The on-screen Pause button is for mouse players: it shows while the mouse moves and hides 2.5 s after it stops
  // (css .mouse-idle). A move event at the same spot is the page changing under a still mouse, not a move.
  let mouseTimer=null,mouseAt='';
  const mouseAwake=event=>{
    const at=event.screenX+','+event.screenY;if(event.type==='pointermove'&&at===mouseAt)return;mouseAt=at;
    document.body.classList.remove('mouse-idle');clearTimeout(mouseTimer);
    mouseTimer=setTimeout(()=>document.body.classList.add('mouse-idle'),2500);
  };
  document.body.classList.add('mouse-idle');
  for(const type of ['pointermove','pointerdown'])window.addEventListener(type,mouseAwake,{capture:true,passive:true});
  // Quit like Alt+F4. The game's own window (KI Ultimate.exe) may close itself; an ordinary browser tab may refuse, and stays open.
  app.quitGame=()=>window.close();

  // title splash first (its press also starts the audio); the test hooks below go straight on
  // ?dadfighter (Play Dad Fighter.bat, setup's "play while you wait"): Dad Fighter only, for while the game data builds
  app.dadOnly = new URLSearchParams(location.search).has('dadfighter') && !!globalThis.KIDadFighter;
  if (app.dadOnly) app.mode = 'demo';
  app.screen = /[?&](p2|fight)=/.test(location.search) ? new KISelect(app) : app.dadOnly ? null : new KISplash(app);
  // test hook: ?p2=row,col joins player 2 on that slot (for screenshots)
  const q = new URLSearchParams(location.search).get('p2');
  if (q) { const [r, c] = q.split(',').map(Number); Object.assign(app.screen.side[1], { active: true, cur: { r, c } }); app.screen.refresh(); }
  app.fail = fail;
  // one AudioContext for the whole game; browsers only let it start after a key press / click
  let actx = null;
  // Output: every game sound goes into the game bus, the screen reader's recordings into the narrator bus, both into
  // the output (master) stage. While the narrator speaks, the game bus ducks (Screen Reader › Narrator Ducks All Sounds).
  // Text-to-speech is the browser's own and cannot be routed here, but it ducks the game bus just the same.
  const busesFor = (ctx) => { const out = ctx.createGain(), game = ctx.createGain(), narrator = ctx.createGain(); game.connect(out); narrator.connect(out); out.connect(ctx.destination);
    globalThis.KIAudioBus = { ctx, out, game, narrator, duck(on, db = -12) { const g = game.gain, t = ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.setTargetAtTime(on ? Math.pow(10, db / 20) : 1, t, on ? 0.04 : 0.18); } }; };
  app.audio = () => { if (!actx) { try { actx = new AudioContext(); busesFor(actx); } catch (e) { return null; } } if (actx.state === 'suspended') actx.resume(); return actx; };
  // shared DCS players for menus (select music, name calls, the VS screen's voice), one per game; made on first
  // use. sfx(game) returns the player once its track list is in (null until then)
  const sfx = {};
  const radioMixes=[];
  let desktopRadio=false;
  function connectRadio(input,destination){
    const ctx=input.context,dry=ctx.createGain(),wet=ctx.createGain();
    const highpass=ctx.createBiquadFilter(),lowpass=ctx.createBiquadFilter();
    highpass.type='highpass';highpass.frequency.value=360;highpass.Q.value=.7;
    lowpass.type='lowpass';lowpass.frequency.value=3100;lowpass.Q.value=.7;
    input.connect(dry).connect(destination);
    input.connect(highpass).connect(lowpass).connect(wet).connect(destination);
    dry.gain.value=desktopRadio?0:1;wet.gain.value=desktopRadio?1:0;
    radioMixes.push({dry,wet});
  }
  function setDesktopRadio(active){
    if(active===desktopRadio)return;
    desktopRadio=active;
    for(const {dry,wet} of radioMixes){
      const now=dry.context.currentTime;
      dry.gain.setTargetAtTime(active?0:1,now,.045);
      wet.gain.setTargetAtTime(active?1:0,now,.045);
    }
  }
  app.sfx = (game) => {
    if (sfx[game]) return sfx[game].ready ? sfx[game].p : null;
    const ctx = app.audio(); if (!ctx) return null;
    const e = sfx[game] = { p: new KIDCS(ctx, game), ready: false }; e.p.ready.then(() => { e.ready = true; });
    const music=e.p.bus.music;music.disconnect(e.p.master);connectRadio(music,e.p.master);
    const tap = app.musicAnalyser(); if (tap) e.p.master.connect(tap);
    return null;
  };
  // the user's own music (ki-ultimate/audio/<name>.ogg: Title, Select, GameOver, Training). Each file is decoded once;
  // playback queues one buffer source per pass, each started exactly where the previous pass ends (sample-accurate,
  // so gapless), always a whole pass ahead of time. This avoids both the <audio loop> wrap gap and a long looping
  // buffer source. One track at a time, through its own gain (options.fade: seconds of fade-in). playCustom returns
  // false when the file is known to be missing (then onMissing runs; it also runs if the file turns out missing after
  // the call), so callers fall back to the original arcade music. On a suspended (autoplay-blocked) context the
  // queued passes start with the first key / click.
  // Mixer (Options > Sound): music / sfx / announcer / voice levels 0..1, saved. The arcade players apply them per clip
  // (KIDCS buses); the custom music and one-shot effects go through app buses. Custom files are loudness-matched to
  // the original tracks when decoded: gain = TARGET / RMS (the arcade title / select themes measure about 0.08-0.12
  // RMS before the player's 0.85 master), never above 1.
  const LEVELS_KEY = 'ki.audioLevels', CUSTOM_RMS = 0.09;
  app.levels = { music: 0.8, sfx: 0.8, announcer: 0.8, voice: 0.8 };
  try { Object.assign(app.levels, JSON.parse(localStorage.getItem(LEVELS_KEY) || '{}')); } catch (e) {}
  for (const [k, v] of Object.entries(app.levels)) KIDCS.setLevel(k, v);
  if (globalThis.KINativeAudio) for (const id of KINativeAudio.COMBO_VOICES) KIDCS.announcer.add('1:' + id);
  for (const g of [1, 2]) for (const n of Object.values(KISelect.NAMECALL[g])) KIDCS.announcer.add(g + ':' + n);
  for(const id of [0x14EB,0x0D1B])KIDCS.announcer.add('2:' + id);
  // Match-end calls (native-victory.js), Danger and Humiliation use the announcer level too.
  for (const g of [1, 2]) for (const n of [...Object.values(globalThis.KINativeVictory?.VOICE || {}), 0x158E, 0x1590, 0x1594, 0x153D, 0x153E, 0x1540, 0x1546, 0x1583,0x150A]) KIDCS.announcer.add(g + ':' + n);
  const buses = {};
  const bus = (name) => { const ctx = app.audio(); if (!ctx) return null; if (!buses[name]) { const g = buses[name] = ctx.createGain(); g.gain.value = app.levels[name]; const destination=globalThis.KIAudioBus?.game||ctx.destination; if(name==='music')connectRadio(g,destination);else g.connect(destination); } return buses[name]; };
  app.musicBus = () => bus('music');
  app.announcerBus = () => bus('announcer');
  app.voiceBus = () => bus('voice');
  app.setAudioLevel = (name, value) => { value = Math.max(0, Math.min(1, Math.round(value * 10) / 10)); app.levels[name] = value; KIDCS.setLevel(name, value); if (buses[name]) buses[name].gain.value = value;
    try { localStorage.setItem(LEVELS_KEY, JSON.stringify(app.levels)); } catch (e) {} };
  const loudness = (buffer) => { let sum = 0, n = 0; for (let c = 0; c < buffer.numberOfChannels; c++) { const d = buffer.getChannelData(c); for (let i = 0; i < d.length; i += 16) { sum += d[i] * d[i]; n++; } } return Math.sqrt(sum / Math.max(1, n)); };
  const custom = {}; let customNow = null, customSerial = 0;
  // Menu theme (Options > Sound): 'title' (audio/MX_Menu.ogg), 1 / 2 (the arcade themes) or 'file' (a file the player
  // picked, kept in IndexedDB as the custom track 'UserTheme').
  const themeDB = () => new Promise((ok, fail) => { const r = indexedDB.open('kiu-theme', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
  const dbFile = async (key, value) => { const db = await themeDB(); return new Promise((ok, fail) => { const t = db.transaction('files', value === undefined ? 'readonly' : 'readwrite'), st = t.objectStore('files'), r = value === undefined ? st.get(key) : st.put(value, key); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); }); };
  const themeFile = (value) => dbFile('theme', value);
  // UI audio choices (Ultratech Labs › Multimedia Center › UI Music / UI Sounds): each slot is
  // 'default' (the file below, or for back: nothing) or 'custom' (a file the player picked, kept in IndexedDB as 'ui:<slot>'
  // and played as the custom track 'User:<slot>'). playEffect / playCustom swap a default name for the chosen file, so the
  // callers keep using the default names. The main menu and character select themes keep their own settings (menuTheme,
  // selectTheme 'file' = the 'select' slot's file).
  const UI_EFFECTS = { MenuFX: 'move', card4: 'adjust', MenuFX2: 'pick', BackButton: 'labBack', 'Lab Locked': 'labLocked', 'keycard acquired': 'keycard', 'Lab Unlocked': 'labEnter', Unlock: 'shadow', 'Lab Door': 'labDoor' };
  // each UI sound's volume (UI Sounds › Volume), the default or custom file alike; these start lower
  const UI_GAIN = { labBack: .5, labDoor: .45 };
  const UI_MUSIC = { UltimateLadder: 'ladder', RiftCollapse: 'ladder', Training: 'training' };
  const uiState = (() => { try { const v = JSON.parse(localStorage.getItem('kiu.uiAudio')); if (v && typeof v === 'object') return { choice: v.choice || {}, names: v.names || {}, gain: v.gain || {} }; } catch (e) {} return { choice: {}, names: {}, gain: {} }; })();
  const uiSave = () => { try { localStorage.setItem('kiu.uiAudio', JSON.stringify(uiState)); } catch (e) {} };
  app.uiAudio = {
    get: slot => uiState.choice[slot] === 'custom' && uiState.names[slot] ? 'custom' : 'default',
    set: (slot, v) => { uiState.choice[slot] = v === 'custom' ? 'custom' : 'default'; uiSave(); },
    name: slot => uiState.names[slot] || '',
    gain: slot => uiState.gain[slot] ?? UI_GAIN[slot] ?? 1,
    setGain: (slot, v) => { uiState.gain[slot] = Math.max(0, Math.min(1.5, Math.round(v * 10) / 10)); uiSave(); },
    pick: async (slot, file) => { await dbFile('ui:' + slot, file); delete custom['User:' + slot]; uiState.names[slot] = file.name; uiState.choice[slot] = 'custom'; uiSave(); },
    resolve: name => { const slot = UI_EFFECTS[name] || UI_MUSIC[name]; return slot && app.uiAudio.get(slot) === 'custom' ? 'User:' + slot : name; },
  };
  // Classic Stage Music's custom files are UI audio slots too ('stage<game>-<theme>[-danger|-ending]', played as
  // 'User:<slot>'); with none picked, Custom plays the Rift Sanctuary example ('Example:<part>')
  globalThis.KIClassicStageMusic?.attach({ has: slot => !!app.uiAudio.name(slot), load: name => app.preloadCustom(name) });
  app.menuTheme = 'title'; app.customThemeName = '';
  try { const v = localStorage.getItem('kiu.menuTheme'); app.menuTheme = v === '1' || v === '2' ? +v : v || 'title'; app.customThemeName = localStorage.getItem('kiu.customThemeName') || ''; } catch (e) {}
  app.setMenuTheme = (v) => { app.menuTheme = v; try { localStorage.setItem('kiu.menuTheme', String(v)); } catch (e) {} };
  app.setCustomThemeFile = async (file) => { await themeFile(file); delete custom.UserTheme; app.customThemeName = file.name; try { localStorage.setItem('kiu.customThemeName', file.name); } catch (e) {} app.setMenuTheme('file'); };
  const loadCustom = (name) => custom[name] ||= { missing: false, buffer: null, trim: 1, promise: (name === 'UserTheme' || name.startsWith('User:') ? (name === 'UserTheme' ? themeFile() : dbFile('ui:' + name.slice(5))).then(f => { if (!f) throw Error('no custom file'); return f.arrayBuffer(); }) : fetch(name.startsWith('Example:') ? encodeURI(globalThis.KIClassicStageMusic?.EXAMPLE[name.slice(8)] || '') : KI2013Audio.url(name)||('audio/' + name + '.ogg'))
    .then(r => { if (!r.ok) throw Error('HTTP ' + r.status); return r.arrayBuffer(); }))
    .then(b => app.audio().decodeAudioData(b))
    .then(buffer => { custom[name].buffer = buffer; const rms = loudness(buffer); custom[name].trim = rms > 0 ? Math.min(1, CUSTOM_RMS / rms) : 1; return buffer; }, () => { custom[name].missing = true; return null; }) };
  app.preloadCustom = name => loadCustom(name).promise;
  app.playCustom = (name, onMissing, options = {}) => {
    app.stopCustom();
    const ctx = app.audio(); if (!ctx) { onMissing?.(); return false; }
    const entry = loadCustom(app.uiAudio.resolve(name)); if (entry.missing) { onMissing?.(); return false; }   // name stays the caller's (customPlaying)
    const serial = ++customSerial, now = customNow = { name, entry, sources: [], timer: 0, gain: null, next: 0, passes: 0 };
    entry.promise.then(buffer => {
      if (serial !== customSerial) return;                       // stopped or replaced while loading
      if (!buffer) { customNow = null; onMissing?.(); return; }
      const gain = now.gain = ctx.createGain(), trim = entry.trim; gain.gain.value = trim; gain.connect(bus('music')); gain.connect(app.musicAnalyser());
      const start = ctx.currentTime + 0.05 + Math.max(0, options.delay || 0), fade = options.fade ?? (KI2013Audio.fadeIn[name] || 0);   // delay: seconds before it starts; KI2013Audio.fadeIn: tracks that fade in on their first pass only (the loops after it play at full level)
      if (fade > 0) { gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime(trim, start + fade); }
      now.next = start;
      const queue = () => {
        if (customNow !== now) return;
        while (now.next < ctx.currentTime + buffer.duration + 2) {  // always one whole pass queued ahead (hidden tabs slow timers)
          const s = ctx.createBufferSource(); s.buffer = buffer; s.connect(gain); s.start(now.next);
          s.onended = () => { const i = now.sources.indexOf(s); if (i >= 0) now.sources.splice(i, 1); s.disconnect(); };
          now.sources.push(s); now.next += buffer.duration; now.passes++;
        }
      };
      queue(); now.timer = setInterval(queue, 500);
    });
    return true;
  };
  app.stopCustom = () => {
    customSerial++; const now = customNow; customNow = null; if (!now) return;
    clearInterval(now.timer); for (const s of now.sources) { try { s.stop(); } catch (e) {} s.disconnect(); } now.sources = []; now.gain?.disconnect();
  };
  // Pause uses the same post-fight ambience as the stats screen, independently of stage ending cues.
  app.setPauseTheme = (owner,paused,restoreCustom=true) => {
    if(paused){
      if(app.pauseThemeOwner===owner){if(customNow?.name&&customNow.name!=='GameOver'&&!customNow.name.startsWith('Loading2013')){owner.pauseCustomName=customNow.name;app.playCustom('GameOver');}return;}
      if(app.pauseThemeOwner)app.setPauseTheme(app.pauseThemeOwner,false,false);
      app.pauseThemeOwner=owner;owner.pauseCustomName=customNow?.name;
      const fx=app.sfx(2);if(fx)fx.command(0x007C,'sfx');else app.sfxReady?.(2)?.then(player=>{if(app.pauseThemeOwner===owner)player?.command(0x007C,'sfx');});
      for(const player of KIDCS.players)player.setMusicPaused(true);
      app.playCustom('GameOver');
    }else if(app.pauseThemeOwner===owner){
      app.pauseThemeOwner=null;app.stopCustom();
      for(const player of KIDCS.players)player.setMusicPaused(false);
      const name=owner.pauseCustomName;owner.pauseCustomName=null;
      if(restoreCustom&&name&&name!=='GameOver')app.playCustom(name);
    }
  };
  app.customPlaying = (name) => !!customNow && customNow.name === name;
  // anything sounding: custom music, a one-shot, or a sound-board channel still playing (Y's play / stop toggle on the
  // waveform menus: Sound Test, UI Music, UI Sounds, Stage Music)
  app.audioBusy = () => { if (customNow || effects.size) return true; const now = app.audio()?.currentTime || 0; return [...KIDCS.players].some(p => p.ch.some(c => c.src && c.endsAt > now)); };
  app.customLoop = () => customNow?.gain ? { name: customNow.name, trim: +customNow.entry.trim.toFixed(3), passes: customNow.passes, queued: customNow.sources.length, seconds: customNow.sources[0]?.buffer.duration } : null;   // tests
  // one-shot effects (audio/<name>.ogg, e.g. MenuFX): decoded once, each call starts a fresh source; silent if missing
  const effects = new Set();   // playing one-shots (app.stopEffects: Y in Ultratech Labs › UI Music / UI Sounds)
  app.stopEffects = () => { for (const s of effects) { try { s.stop(); } catch (e) {} } effects.clear(); };
  app.playEffect = (name, gain = 1) => {   // gain: this one-shot's level, times its UI Sounds volume
    const ctx = app.audio(); if (!ctx) return; const slot = UI_EFFECTS[name] || (name.startsWith('User:') ? name.slice(5) : null); if (slot) gain *= app.uiAudio.gain(slot); const entry = loadCustom(app.uiAudio.resolve(name)); if (entry.missing) return;
    return entry.promise.then(buffer => {
      if (!buffer) return;
      return new Promise(resolve => {
        const s = ctx.createBufferSource(); s.buffer = buffer; let out = s;
        if (gain !== 1) { out = ctx.createGain(); out.gain.value = gain; s.connect(out); }
        out.connect(bus('sfx'));
        s.onended = () => { effects.delete(s); s.disconnect(); if (out !== s) out.disconnect(); resolve(); };
        s.start(); effects.add(s);
      });
    });
  };
  // the character select music has ended (a fight, the ladder or the main menu takes over): the user's sting
  // (audio/MX_SelectEnd.ogg) plays once over whatever track comes next. Not in Classic Versus, nor when the player only
  // changes the select theme. Its own source on the music bus, so starting or stopping the next track never cuts it.
  // STING: its level, and how much hall reverb is mixed in under it (0 = dry) with that tail's length in seconds.
  const STING = { level: 0.5, reverb: 1.2, tail: 2.8 };
  let hall = null;
  const stingHall = (ctx) => {   // stereo noise dying away to -60 dB, darker as it goes
    if (hall) return hall; const n = Math.round(ctx.sampleRate * STING.tail); hall = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = hall.getChannelData(c); let low = 0; for (let i = 0; i < n; i++) { const t = i / n; low += (Math.random() * 2 - 1 - low) * (0.6 - 0.45 * t); d[i] = low * Math.pow(10, -3 * t); } }
    return hall;
  };
  app.selectMusicEnd = () => {
    if (!app.menuMusic) return; app.menuMusic = 0;
    const ctx = !app.classicGame && app.audio(); if (!ctx) return;
    const entry = loadCustom('SelectEnd');
    entry.promise.then(buffer => { if (!buffer) return;
      const s = ctx.createBufferSource(), g = ctx.createGain(), room = ctx.createConvolver(), wet = ctx.createGain(), out = bus('music');
      s.buffer = buffer; g.gain.value = entry.trim * STING.level; room.buffer = stingHall(ctx); wet.gain.value = STING.reverb;
      s.connect(g); g.connect(out); g.connect(room); room.connect(wet); wet.connect(out); s.start();
      s.onended = () => setTimeout(() => { for (const node of [s, g, room, wet]) node.disconnect(); }, STING.tail * 1000 + 200);   // after the reverb dies away
    });
  };
  // music level tap for music-reactive visuals (main menu): custom music and the DCS players feed one analyser
  let analyser = null;
  app.musicAnalyser = () => { const ctx = app.audio(); if (!ctx) return null; if (!analyser) { analyser = ctx.createAnalyser(); analyser.fftSize = 256; analyser.smoothingTimeConstant = 0.75;
    const sink = ctx.createGain(); sink.gain.value = 0; analyser.connect(sink); sink.connect(ctx.destination); } return analyser; };   // the silent sink keeps it pulled
  app.musicLevels = (into) => { const a = analyser; if (!a) return null; a.getByteFrequencyData(into); return into; };
  KI2013Audio.install(app);
  // accessibility: full-screen flashes (the arcade's screen pulses, e.g. Orchid's ender) are skipped unless the player
  // turns Reduce Flashing on (Options > Graphics); off by default (full flashing, as the arcade)
  app.reduceFlashing = (() => { try { return localStorage.getItem('ki.reduceFlashing') === '1'; } catch (e) { return false; } })();
  // .reduce-flashing on <html> holds the CSS blink / glitch animations still (css/style.css, end of file)
  const applyReduceFlashing = () => document.documentElement.classList.toggle('reduce-flashing', app.reduceFlashing);
  app.setReduceFlashing = (on) => { app.reduceFlashing = !!on; applyReduceFlashing(); try { localStorage.setItem('ki.reduceFlashing', on ? '1' : '0'); } catch (e) {} };
  applyReduceFlashing();
  KIMenu.onMove = () => app.playEffect('MenuFX');   // menu movement: the user's one-shot audio/UI_Vertical.ogg
  KIMenu.supremeOn = () => app.metaProfile?.state.unlocks.supreme === true;   // Killer Instinct Supreme cheat (its own switch: Developer "all unlocks" leaves it off)
  KIMenu.onAdjust = () => app.playEffect('card4');  // Left / Right on an adjustable row (not in the Sound Test)
  // backing out is silent by default unless UI Sounds › Movement Back has a custom file; leaving
  // Ultratech Labs plays its own (audio/UI_Leave.ogg, mainmenu.js leaveLab)
  KIMenu.onBack = () => { if (app.uiAudio.get('back') === 'custom') app.playEffect('User:back'); };
  app.sfxBus = () => bus('sfx');   // synthesised one-shots (js/ui/lab-door.js)
  KIMenu.onPick = () => app.playEffect('MenuFX2');  // A on a row (not the Sound Test, not ULTRATECH LABS: it has its own)
  app.sfxStop = () => { if (!app.keepMusic) app.stopCustom();   // keepMusic: a screen change that carries the current track on (Ultimate Ladder loading)
 for (const k of Object.keys(sfx)) if (sfx[k].ready) sfx[k].p.stopAll(); };
  app.playToastSound = async () => {
    try {
      const player = await app.sfxReady(1);
      const buffer = await player?.load('10d9');
      if (!buffer) return;
      const source = player.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(player.bus.sfx);
      source.start();
    } catch (error) {
      console.warn('Could not play the unlock sound', error);
    }
  };
  const movieDCS=new Map();
  app.movieSfxReady=async game=>{
    const ctx=app.audio();if(!ctx)return null;
    if(!movieDCS.has(game))movieDCS.set(game,new KIDCS(ctx,game));
    const player=movieDCS.get(game);await player.ready;return player;
  };
  app.sfxReady = async(game) => { app.sfx(game);const entry=sfx[game];if(!entry)return null;await entry.p.ready;return entry.p; };
  const wake = () => { if (actx && actx.state === 'suspended') actx.resume(); };
  window.addEventListener('keydown', wake); window.addEventListener('pointerdown', wake);
  app.toSelect = () => { app.screen?.releaseTextures?.();app.screen = new KISelect(app); };
  app.toMainMenu=(options)=>{app.selectMusicEnd();app.netplay?.dispose();globalThis.KIRift?.leftToMenu(app);globalThis.KIFighterWarm?.releaseAll();globalThis.KIStagePreviewWarm?.release();app.screen?.leave?.();app.screen?.releaseTextures?.();app.nativeTesting=false;app.versusEngine=null;app.classicGame=null;app.ladderRun=null;app.teamElimination=null;app.mode='menu';app.tex?.relax?.();app.screen=new KIMainMenu(app,options);};
  app.startMode=(mode,options={})=>{app.teamElimination=options.teamSize?new KITeamElimination(options.teamSize):null;app.sfxStop();app.menuMusic=0;app.mode=mode==='developer'?'training':mode;app.versusEngine=app.mode==='versus'?(options.engine||'ultimate'):null;app.classicGame=app.versusEngine==='classic'?(options.game===2?2:1):null;app.nativeTesting=app.mode==='training'||app.versusEngine==='ultimate';app.toSelect();};
  app.input.bufferUltra=()=>app.easyFinishers();
  app.input.easyReachFighter=side=>app.screen?.easyReachFighter?.(side);
  app.input.layout2013=side=>!!app.screen?.layout2013?.(side);app.input.breaker2013=side=>!!app.screen?.breaker2013?.(side);   // KI (2013) fighters: their game's pad layout (ui/input.js PAD_2013)
  app.easyFinishers=()=>!!app.arcadeProfile.state.finisherShortcuts&&KIEasyFinishers.allowed(app.input);   // Gameplay option; bindings per preset in ui/input.js FINISHERS
  // Ultimate Ladder (js/ui/ultimate-ladder.js): single-player select, then the ladder tower and native fights
  app.toUltimateLadder=(mode=app.ultimateLadderMode||'ladder')=>{if(mode!=='ladder'&&!app.metaProfile?.riftRoyaleOpen())return;app.ultimateLadderMode=mode;app.sfxStop();app.menuMusic=0;app.mode='ultimate-ladder';app.versusEngine='ultimate';app.classicGame=null;app.nativeTesting=true;app.ladderRun=null;app.toSelect();};
  app.toArcade=(game,options={})=>{app.screen?.releaseTextures?.();app.mode='ladder';app.nativeTesting=false;app.screen=new KIArcade(app,game,options);};
  // after the character select: the stage select; with a stage chosen (rematch / restart keep it): the fight
  app.onPicked = (pick) => {
    for(const p of pick)if(p.color===undefined)p.color=globalThis.KIPreferredColors?.color(p.char)??(p.char.defaultColor||0);   // the player's saved default outfit (preferred-colors.js)
    if(app.riftInvade){KIRift.invadePicked(app,pick);return;}   // Online Matches > Rift Invasion: the invader's fighter (js/netplay/rift.js)
    if(app.mode==='ultimate-ladder'){KIUltimateLadderUI.start(app,pick);return;}
    if(app.netplay&&app.mode==='versus'){app.netplay.picked(pick);return;}   // online room: js/netplay/versus.js picks the stage and runs the fights
    if(app.versusEngine==='classic'&&pick.some(p=>p.char.game!==app.classicGame||p.char.ultimateOnly))throw Error('Classic Versus requires fighters from KI'+app.classicGame);
    if(app.versusEngine==='ultimate'&&app.mode==='versus'){
      if(!pick.nativeStage){app.screen=new KIStageSelect(app,pick);return;}
      const screen=app.screen=new KINativeTest(app,pick);screen.ready.then(()=>{if(app.screen===screen&&!screen.loadError)screen.playMatch();});return;
    }
    // only Classic Versus runs the arcade fight screen (KIFight, which then hides its old HUD: the arcade draws its own);
    // every other fight is the native one, so the old KIFight HUD is never shown
    app.screen=app.nativeTesting||app.versusEngine!=='classic'?new KINativeTest(app,pick):(pick.stage===undefined?new KIStageSelect(app,pick):new KIFight(app,pick));
  };
  // Esc (or Start) in a fight: pause menu
  window.addEventListener('keydown', (e) => { if(e.code!=='Escape'||e.repeat)return;if(app.screen instanceof KIArcade){app.screen.pause();return;}if(typeof KINativeTest!=='undefined'&&app.screen instanceof KINativeTest){app.screen.pause();return;}if(app.screen instanceof KIFight) { if (app.screen.menu && !app.screen.over) app.screen.resume(); else app.screen.pause(); } });
  // test hook: ?fight=ki1_jago,ki1_cinder starts that match against the CPU
  const qfight = new URLSearchParams(location.search).get('fight');
  if (app.dadOnly) app.screen = new KIDadFighter(app);   // everything (audio, input, mixer) is set up by now
  else if (new URLSearchParams(location.search).has('netplay')) KINetplayVersus.open(app);
  else if (new URLSearchParams(location.search).has('watch')) KISpectate.open(app);   // spectating an online match
  else if (qfight) { const [a, c] = qfight.split(','), find = (id) => KIRoster.cast.find((x) => x.id === id); const p = [{ char: find(a), cpu: /cpu1/.test(location.search) }, { char: find(c), cpu: true }]; if(a===c&&p[1].char)p[1].color=((p[1].char.defaultColor||0)+1)%6; const st = new URLSearchParams(location.search).get('stage'); p.stage = st === null ? -1 : +st; const ns = new URLSearchParams(location.search).get('nstage'); if (ns) p.nativeStage = /^\d+$/.test(ns) ? +ns : ns; app.onPicked(p); }   // &nstage=ki2:8: that Ultimate-engine stage

  // ` / ~: developer console, while Developer Options are unlocked (js/ui/dev-console.js); the game freezes while it is open
  app.devConsole = globalThis.KIDevConsole ? new KIDevConsole(app) : null;
  // hold X+Y+A+B+LB+LT+RB+RT (or Ctrl+Shift+B): player bug report (js/ui/bug-report.js); the game pauses while it is open
  app.bugReport = globalThis.KIBugReport ? new KIBugReport(app) : null;
  // fixed-step loop: logic at 60 Hz whatever the display rate; drawing at the chosen cadence, at most once per display frame
  let last = performance.now(), lastDraw=0, acc = 0, displayMs = 1000 / 60;
  // Menus read every controller with the standard layout (A confirms, B backs out, LT / RT turn pages), whatever the
  // player mapped for fighting: only live play uses the custom mapping. Before, only screens holding a menu object,
  // character / stage select and the title read it the standard way, so a custom mapping swapped buttons on the
  // other screens (ladder, results, story pages ...). Classic keeps the mapping: the arcade's own screens are play.
  function menuInput(app) {
    const s = app.screen, G = globalThis;
    if (G.KIPerfGuard?.menu || s.menu || s.menuInput) return true;
    const play = (G.KINativeTest && s instanceof G.KINativeTest && !!s.world && !s.loadError) || (G.KIArcade && s instanceof G.KIArcade) || (G.KIFight && s instanceof G.KIFight) || (G.KIDadFighter && s instanceof G.KIDadFighter);
    return !play;
  }
  let bufferedScreen=null,bufferedButtons=[0,0];
  function loop(now) {
    const dt = now - last; acc += Math.min(100, dt); last = now;
    if (dt > 1 && dt < 100) displayMs += (dt - displayMs) * .05;
    app.displayHz = 1000 / displayMs;
    app.displayHz = 1000 / displayMs;
    if (halted) { acc = 0; requestAnimationFrame(loop); return; }
    try {
      const a = performance.now();
      // at most 2 game frames per display frame: if the machine falls behind, slow down instead of piling up work
      const pacedScreen = app.screen;
      const accessSpeed = pacedScreen?.accessSpeed ?? 1;
      const stepMs = 1000 / 60 / ((pacedScreen?.gameSpeed || 1) * accessSpeed);
      const canBuffer = accessSpeed < 1 && !app.devConsole?.open && !app.bugReportOpen && !menuInput(app);
      if (!canBuffer || bufferedScreen !== pacedScreen) bufferedButtons = [0,0];
      bufferedScreen = canBuffer ? pacedScreen : null;
      const directions = KIInput.BTN.Up | KIInput.BTN.Down | KIInput.BTN.Left | KIInput.BTN.Right;
      const combatAssist=screen=>screen instanceof KIArcade?screen.assistActive:screen instanceof KINativeTest&&!screen.replay&&(!screen.netplay||screen.netplayAssists());
      let sampled;
      if (canBuffer) {
        // Sample short taps between slower fight frames. Movement still follows the current stick position.
        sampled = app.input.read(false, combatAssist(pacedScreen), false);
        bufferedButtons = sampled.map((word,i) => app.input.focused ? bufferedButtons[i] | (word & ~directions) : 0);
      }
      for (let k = 0; acc >= stepMs && k < 2; k++) {
        if (!app.devConsole?.open && !app.bugReportOpen) {
          const screen = app.screen;
          const assist = combatAssist(screen);
          const menu = menuInput(app);
          let pads;
          if (sampled && screen === pacedScreen && !menu) {
            pads = app.input.repeatAttacks(sampled.map((word,i) => word | bufferedButtons[i]), false);
            bufferedButtons = [0,0];
          } else pads = app.input.read(menu, assist, true, !app.screen.menu?.stickPreview);
          globalThis.KINarrator?.chords?.(app, pads);
          if (app.input.capture?.pad && !(screen instanceof KIMainMenu)) app.input.pollCapture();
          else if (globalThis.KIPerfGuard?.menu) KIPerfGuard.menu.step(pads); else app.screen.step(pads);
          globalThis.KINarrator?.frame(app, pads);
          app.devConsole?.tick();
        }
        app.keyboardHelp?.update();
        acc -= stepMs;
      }
      if (acc > stepMs) acc = 0;
      const b = performance.now();
      app.tex.pump(6);
      // display frames arrive at the monitor's rate with a millisecond or so of jitter (displayMs tracks it). A cadence at or
      // above that rate draws every frame. A lower one keeps its own schedule (lastDraw advances by the period, not to now)
      // and accepts a frame up to half a display frame early, so jitter never drops a frame: the old 0.5 ms tolerance made 60 run at 50.
      const period = app.renderFPS ? 1000 / app.renderFPS : 0;
      let rendered = true;
      if (period > displayMs + .5) { rendered = now - lastDraw >= period - displayMs / 2; if (rendered) lastDraw = now - lastDraw > 2 * period ? now : lastDraw + period; }
      else lastDraw = now;
      if (rendered) {
        const mainMenu=app.screen instanceof KIMainMenu;
        const labs=mainMenu&&app.screen.section==='lab';
        const closet=mainMenu&&app.screen.cabinets?.mode==='closet'&&!app.screen.cabinets.closed;
        document.body.classList.toggle('arcade-closet-view',closet);
        const computerMenu=mainMenu&&!closet&&['play','options','vault','dev','backstory'].includes(app.screen.section);
        if(mainMenu)app.screen.root.classList.toggle('computer-menu',computerMenu);
        setLabsDisplay(labs);
        const filterHost=$(labs||closet||(mainMenu&&app.screen.door)?'frame':'stage');
        if(app.videoOverlay.parentNode!==filterHost)filterHost.appendChild(app.videoOverlay);
        if(labs)labLights.draw(now,app.reduceFlashing);
        showArcadeFrame(!labs&&!closet&&!computerMenu&&app.arcadeFrameMode()!=='off');
        app.wideRequest=false;app.screen.draw();
        const desktopMenu=mainMenu&&app.screen.menu?.el?.classList.contains('main-top');
        const wide=app.screen instanceof KIArcade?false:desktopMenu?'desktop':computerMenu||app.wideRequest;
        setDesktopRadio(wide==='desktop');
        app.setWideView(wide);updateCommandPanels(app.screen,wide);
      }
      const screen = app.screen, match = screen.world?.match;
      const fightMenu = screen.menu?.el?.isConnected && (
        screen instanceof KINativeTest && (match?.paused || match?.phase === 'over') ||
        screen instanceof KIFight && (screen.paused || screen.over) ||
        screen instanceof KIArcade && screen.paused
      );
      const pauseMenu = fightMenu && (
        screen instanceof KINativeTest ? match?.paused && match.phase !== 'over' :
        screen instanceof KIFight ? screen.paused && !screen.over : screen.paused
      );
      app.ui.classList.toggle('fight-paused', !!pauseMenu);
      app.gl.canvas.classList.toggle('fight-menu-backdrop', !!fightMenu);
      // the Slowdown Guard (perf-guard.js) counts the pictures drawn and drops optional effects when the PC falls behind
      globalThis.KIPerfGuard?.frame(app, now, rendered);
      const P = app.perf, c = performance.now(); P.logic += b - a; P.draw += c - b; P.frames+=Number(rendered);
      if (c - P.t0 > 500) {
        app.lastFps=Math.round(1000*P.frames/(c-P.t0));if(!fpsReadout.hidden)fpsReadout.textContent=Math.round(1000*P.frames/(c-P.t0))+' FPS';
        if (app.metaProfile.state.hideDev !== false) perf.hidden = true;
        if (!perf.hidden) perfStats.textContent = (1000 * P.frames / (c - P.t0)).toFixed(0) + ' fps | logic ' + (P.logic / P.frames).toFixed(1) + ' ms (arcade code ' + ((P.board || 0) / P.frames).toFixed(1) + ') | draw ' + (P.draw / P.frames).toFixed(1) + ' ms (background ' + ((P.bg || 0) / P.frames).toFixed(1) + ', sprites ' + ((P.sprites || 0) / P.frames).toFixed(1) + ' for ' + Math.round((P.nspr || 0) / P.frames) + ') | ' + ((app.gl.flushes || 0) / P.frames).toFixed(0) + ' draw calls | textures ' + app.tex.map.size + ' (' + Math.round(app.tex.bytes / 1048576) + ' MB, ' + app.tex.inflight + ' loading) | ' + (app.art1x ? 'original size' : '4x') + ' | filter ' + ['off', 'smooth', 'soft', 'edge smooth'][app.gl.filter] + ' | ' + app.gl.canvas.width + 'x' + app.gl.canvas.height + ' | GPU: ' + app.gl.renderer;
        P.logic = P.draw = P.frames = 0; P.board = P.bg = P.sprites = P.nspr = 0; P.t0 = c; app.gl.flushes = 0;
      }
    } catch (e) { halt(e); }
    requestAnimationFrame(loop);
  }
  // a crash in a screen stops that screen only: the banner offers the main menu, and the loop carries on from there
  let halted = false;
  function halt(e) {
    halted = true; fail(e);
    try { updateCommandPanels(null, false); } catch {}   // the loop is what takes the fight's frame down, and it has stopped
    const banner = $('err'), back = document.createElement('button');
    back.type = 'button'; back.textContent = 'Return to main menu';
    back.addEventListener('click', () => { banner.hidden = true; back.remove(); halted = false; try { app.toMainMenu(); } catch (e2) { halt(e2); } });
    banner.append(' ', back);
  }
  // the browser or driver took the graphics away (out of memory, a driver reset): every texture is gone, so only a fresh start helps
  app.gl.canvas.addEventListener('webglcontextlost', () => {
    halted = true;
    const banner = $('err'), again = document.createElement('button');
    again.type = 'button'; again.textContent = 'Restart KI Ultimate';
    again.addEventListener('click', () => location.reload());
    banner.textContent = 'The graphics card stopped responding. Your saved progress is safe.';
    banner.append(' ', again); banner.hidden = false;
  });
  requestAnimationFrame(loop);
})();


