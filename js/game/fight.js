// Fight screen: the arcade fight logic (translated code on KIBoard) with our drawing.
//  * every call of the arcade sprite blitter is recorded instead of drawn (frame record, screen x / y, scale,
//    facing, mode) and drawn on the GPU with the 4x art of that frame, in the same order;
//  * the stage background (and for now the health bars) come from the arcade's own framebuffer (the stage
//    routines still run), shown under the sprites. Upscaled stages and our own HUD come later.
// Placement (fitted against the real blitter, test/blit_fit.js): with header origin ox, oy, size w x h, scale sx, sy:
//   facing right: left = x - (ox + 1) * sx      facing left (mirrored): left = x + (ox - w) * sx
//   bottom row = y + oy * sy, top = bottom - (h - 1) * sy; the art is w + 2 wide (one blend column a side).
(function () {
  'use strict';
  const B = KIInput.BTN;
  const MAP = [[B.R, 1], [B.Y, 2], [B.X, 4], [B.L, 8], [B.B, 0x10], [B.A, 0x20], [B.Up, 0x40], [B.Down, 0x80], [B.Left, 0x100], [B.Right, 0x200], [B.Select, 0x400]];   // Select = the arcade's Start (our Start pauses)
  const toArcade = (w) => { let a = 0; for (const [s, m] of MAP) if (w & s) a |= m; return 0xFFFF & ~a; };
  const S = 4.5, OX = (1920 - 320 * S) / 2;            // arcade 320x240 -> 1440x1080, centred
  const RN = ['zero', 'at', 'v0', 'v1', 'a0', 'a1', 'a2', 'a3', 't0', 't1', 't2', 't3', 't4', 't5', 't6', 't7', 's0', 's1', 's2', 's3', 's4', 's5', 's6', 's7', 't8', 't9', 'k0', 'k1', 'gp', 'sp', 'fp', 'ra'];
  const RI = (n) => RN.indexOf(n);
  // per game: clock (frames-left, units, tens), match end state (bit 0 = loser side) and its timer
  const MATCH = { 1: { clock: 0x880884F8, end: 0x88088522, endT: 0x88088523 }, 2: { clock: 0x887F7A10, end: 0x887F7A3A, endT: 0x887F7A3B } };

  // Runs in a worker (playVsThreaded): decodes both clips, says 'ready', and on 'go' plays them once at 15 frames a second,
  // each held on its last frame; says 'done' when the longer one has played.
  const VS_WORKER = function () {
    let clips = [];
    self.onmessage = async ({ data }) => {
      if (data !== 'go') {
        clips = await Promise.all(data.sides.map(async ({ canvas, urls }) => {
          const frames = await Promise.all(urls.map((u) => fetch(u).then((r) => r.ok ? r.blob() : null).then((b) => b && createImageBitmap(b)).catch(() => null)));
          return { canvas, frames, context: canvas.getContext('2d'), shown: -1 };
        }));
        self.postMessage('ready'); return;
      }
      const n = Math.max(1, ...clips.map((c) => c.frames.length)), t0 = performance.now();
      const tick = () => {
        const f = Math.floor((performance.now() - t0) / (1000 / 15));
        for (const c of clips) {
          const k = Math.min(f, c.frames.length - 1), im = c.frames[k]; if (!im || k === c.shown) continue;
          if (c.canvas.width !== im.width || c.canvas.height !== im.height) { c.canvas.width = im.width; c.canvas.height = im.height; }
          c.context.clearRect(0, 0, im.width, im.height); c.context.drawImage(im, 0, 0); c.shown = k;
        }
        if (f >= n) { clearInterval(timer); self.postMessage('done'); }
      };
      const timer = setInterval(tick, 1000 / 60); tick();
    };
  };
  class Fight {
    constructor(app, pick) {
      app.screen?.releaseTextures?.();
      this.app = app; this.gl = app.gl; this.tex = app.tex; this.pick = pick;
      this.classicHUD=app.versusEngine==='classic'||(app.mode==='versus'&&!app.nativeTesting);
      // Classic Versus: the arcade game draws itself. Its own blitter renders fighters, HUD
      // and stage objects (KI1's roof jumbotron included) into its framebuffer, shown as is; no 4X art or cosmetics.
      this.arcadePicture=this.classicHUD;
      this.blits = []; this.ready = false; this.waitDisk = false; this.t = 0;
      this.fighters = pick.map((p) => ({ ch: p.char, color: p.color, meta: null, offs: null, base: 0, original: app.originalArt ? app.originalArt(p.char, p.color) : !!app.art1x }));   // per fighter (main.js)
      // VS screen while the match loads: each fighter's name over its FMV, VS between them, the spinning 3D logo
      // bottom right, the loading bar bottom left. The menu music stops; the announcer's "Fight on!" plays.
      // The match starts when it has loaded and both clips have played through.
      const side = (i) => '<div class="vs-side p' + (i + 1) + '"><div class="vs-name"><small>' + (pick[i].char.game === 1 ? 'Killer Instinct' : 'Killer Instinct 2') + '</small></div><div class="vs-clip"><img alt=""></div></div>';
      app.ui.innerHTML = '<div class="loading vsload">' + side(0) + '<div class="vs-vs">VS</div>' + side(1) +
        '<canvas class="vs-logo3d" width="480" height="480"></canvas><img class="vs-logo" alt="" hidden><div class="texture-load-status">Loading fight assets...</div><div class="lb"><i></i></div></div>';
      app.ui.querySelectorAll('.vs-name').forEach((label, i) => label.prepend(pick[i].char.name.toUpperCase()));
      this.bar = app.ui.querySelector('.lb i');
      // the 3D KI logo (img/kilogo.obj, silver); without WebGL2 the Ultimate logo turning instead
      let l3 = null; try { l3 = new KILogo3D(app.ui.querySelector('.vs-logo3d')); } catch (e) { l3 = null; }
      if (!l3 || !l3.alive) { const logo = app.ui.querySelector('.vs-logo'); app.ui.querySelector('.vs-logo3d').hidden = true; logo.hidden = false; logo.src = 'img/ultimate.png'; logo.classList.add('spin'); }
      app.menuMusic = 0; if (app.sfxStop) app.sfxStop();
      this.vsDone = this.playVs(pick);
      this.fb = new Uint8Array(320 * 240 * 4);
      this.start().catch((e) => { this.releaseTextures();app.fail(e); });
    }
    async start() {
      const p = this.pick;
      if(!this.arcadePicture)await Promise.all(this.fighters.map((f) => this.loadMeta(f)));
      if(this.disposed)return;
      let bootProgress=0,textureProgress=0;
      const status=this.app.ui.querySelector('.texture-load-status');
      const update=()=>{this.bar.style.width=Math.round((bootProgress*.4+textureProgress*.6)*100)+'%';};
      const textures=this.arcadePicture?Promise.resolve((textureProgress=1,{release(){}})):KITextureAssets.preload(this.tex,this.fighters,{mode:this.app.art1x?'original':'upscale',progress:p=>{
        textureProgress=p.total?p.complete/p.total:1;update();
        if(status)status.textContent=(this.app.art1x?'Original sprites: ':'4X textures: ')+p.complete+' / '+p.total+' decoded | '+Math.round(p.bytes/1048576)+' MB in RAM';
      }}).then(lease=>{globalThis.KIFighterWarm?.releaseAll();this.textureLease=lease;if(this.disposed)lease.release();return lease;});
      const boot=KIBoot.startFight(p.map((x) => ({ game: x.char.game, type: x.char.type })), {
        versus: this.classicHUD, cpu2: p[1].cpu, difficulty: p[1].difficulty, colors: p.map((x) => x.color || 0), stage: p.stage, progress: (x) => { bootProgress=x;update(); },
        ...(this.arcadePicture?{}:{onBlit: (b, addr) => this.hookBlit(b, addr)}),
      });
      const [r,lease]=await Promise.all([boot,textures]);this.textureLease=lease;if(this.disposed){lease.release();return;}
      this.b = r.board; this.g = r.g; this.disk = r.disk; this.game = r.game;
      // as Full Arcade does: KI1's Eyedol finisher extension (the easy-finisher shortcuts read it too)
      if(r.game===1){const image=r.image||(await KIBoot.prepare(1)).image;if(this.disposed)return;KIEyedolFinishers.install(r.board.m,KIEyedolFinishers.build(image));}
      this.difficulty = r.difficulty;
      r.slots.forEach((t, i) => { this.fighters[i].slot = t; });      // a KI1 fighter in a KI2 match may sit in another type slot
      if (this.bar) this.bar.style.width = '100%';
      await this.vsDone;
      if(this.disposed)return;                                   // the FMVs play through before the match (and its sound) starts
      // sound: the DCS player of this game (the hidden start-up's sounds are not played)
      const ctx = this.app.audio();
      if (ctx) {
        this.dcs = new KIDCS(ctx, r.game); await this.dcs.ready;
        if (p[0].char.game !== p[1].char.game) { this.dcs1 = new KIDCS(ctx, 1); await this.dcs1.ready; }   // KI1 fighter's sounds in a KI2 match
        // replay what is still playing from the hidden start-up: the last looping track of each channel (music)
        const last = new Map(); let hi = -1, skipVol = false;
        for (const x of r.sounds || []) { if (hi < 0) { hi = x; continue; } const n = (hi << 8) | x; hi = -1;
          if (skipVol) { skipVol = false; continue; } if (n === 0x55AA) { skipVol = true; continue; }
          const t = this.dcs.index[n.toString(16).padStart(4, '0')]; if (t && t[1] === 1) last.set(t[0], [n, t[2]]); }
        this.musicCommands = [...last.values()].filter(([, loop]) => loop).map(([n]) => n);
        for (const n of this.musicCommands) this.dcs.command(n);
      }
      if(this.disposed)return;
      this.app.ui.innerHTML = '';
      this.buildHud();
      if (/debug/.test(location.search)) { this.dbg = document.createElement('div'); this.dbg.className = 'dbg'; this.app.ui.appendChild(this.dbg); }
      this.startState = this.b.snapshot();
      this.sampleStats();
      this.ready = true; this.intro = 999; // The cabinet owns round presentation.
    }
    // the two VS clips at 15 frames a second, once through (frames preloaded first, so they run smoothly),
    // then held on their last frame; resolves when both have played. "Fight on!" as they start.
    playVs(pick) {
      const imgs = [...this.app.ui.querySelectorAll('.vs-clip img')]; globalThis.KIVsBackdrop?.start(imgs[0]?.closest('.vsload'));   // menu fire + smoke, no tape effects
      return Fight.prototype.playVsThreaded.call(this, pick, imgs) || Fight.prototype.playVsOnPage.call(this, pick, imgs);   // native-test.js borrows playVs
    }
    playVsOnPage(pick, imgs) {
      const clips = pick.map((p) => { const v = p.char.vs; if (!v) return []; return Array.from({ length: v.frames }, (_, k) => { const im = new Image(); im.decoding='async';im.fetchPriority='high'; im.src = 'arcade/' + v.dir + '/f' + String(k).padStart(3, '0') + '.png'; return im; }); });
      const loaded = this.vsFramesReady = Promise.all(clips.flat().map((im) => im.decode().catch(() => null)));
      return loaded.then(() => new Promise((done) => {
        Fight.prototype.vsVoice.call(this, imgs);
        const n = Math.max(1, ...clips.map((c) => c.length)), t0 = performance.now();
        const tick = () => {
          if (!imgs[0].isConnected) { done(); return; }
          const f = Math.floor((performance.now() - t0) / (1000 / 15));
          clips.forEach((c, i) => { if (c.length) { const im = c[Math.min(f, c.length - 1)]; if (im.complete && im.naturalWidth && imgs[i].src !== im.src) imgs[i].src = im.src; } });
          if (f >= n) { done(); return; }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }));
    }
    // The same clips, played by a worker on its own canvases: the whole fight loads behind them, and nothing it does on the
    // main thread can hold a frame up. Null without OffscreenCanvas (then the page plays them, above); a worker that fails
    // before it starts falls back to the page too. A timer, not requestAnimationFrame: it also ends in a hidden window.
    playVsThreaded(pick, imgs) {
      if (globalThis.KIVsWorker === false || typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function' || !globalThis.HTMLCanvasElement?.prototype.transferControlToOffscreen || !imgs[0]) return null;
      const sides = [], canvases = [];
      pick.forEach((p, i) => {
        const v = p.char.vs; if (!v || !imgs[i]) return;
        const canvas = document.createElement('canvas'); canvases.push(canvas); imgs[i].after(canvas);
        sides.push({ canvas: canvas.transferControlToOffscreen(), urls: Array.from({ length: v.frames }, (_, k) => new URL('arcade/' + v.dir + '/f' + String(k).padStart(3, '0') + '.png', document.baseURI).href) });
      });
      if (!sides.length) return null;
      let url, worker;
      try { url = URL.createObjectURL(new Blob(['(' + VS_WORKER + ')()'], { type: 'text/javascript' })); worker = new Worker(url); worker.postMessage({ sides }, sides.map((s) => s.canvas)); }
      catch (e) { worker?.terminate(); canvases.forEach((c) => c.remove()); return null; } finally { if (url) URL.revokeObjectURL(url); }
      let ready; this.vsFramesReady = new Promise((r) => { ready = r; });
      return new Promise((done) => {
        let started = false;
        const end = () => { clearInterval(watch); worker.terminate(); ready(); done(); };
        const watch = setInterval(() => { if (!imgs[0].isConnected) end(); }, 200);
        worker.onmessage = ({ data }) => {
          if (data !== 'ready') { end(); return; }
          started = true; ready(); Fight.prototype.vsVoice.call(this, imgs); worker.postMessage('go');
        };
        worker.onerror = (e) => {
          e.preventDefault(); if (started) { end(); return; }
          clearInterval(watch); worker.terminate(); canvases.forEach((c) => c.remove());
          Fight.prototype.playVsOnPage.call(this, pick, imgs).then(done); this.vsFramesReady.then(ready);
        };
      });
    }
    // the voice KI1 plays as its VS screen / FMVs start ($0588, sent the frame the VS screen opens)
    vsVoice(imgs) {
      const voice = () => { if(this.disposed||!imgs[0]?.isConnected)return;const p = this.app.sfx && this.app.sfx(1); if (p) p.command(0x0588); else setTimeout(voice, 100); };
      voice();
    }
    // ---- HUD (ours; the arcade's names / timer are blitter sprites we do not draw) ----
    buildHud() {
      const ui = this.app.ui, h = this.hud = document.createElement('div'); h.className = 'hud';
      this.pauseFoot = KIMenu.footer(ui, [{ key: 'start', label: 'Pause', act: () => this.pause() }], 'fight-foot');   // mouse players' Start
      if(this.classicHUD){h.hidden=true;h.style.display='none';h.setAttribute('aria-hidden','true');}
      h.innerHTML = [0, 1].map((i) => '<div class="hp p' + (i + 1) + '"><div class="nm">' + this.pick[i].char.name.toUpperCase() + '<small>' + (this.pick[i].char.game === 1 ? 'KI' : 'KI2') + '</small></div>' +
        '<div class="bar"><i class="dr"></i><i class="lv"></i></div><div class="pips"><b></b><b></b></div></div>').join('') + '<div class="clock">99</div>';
      ui.appendChild(h);
      this.hudEl = [0, 1].map((i) => { const e = h.querySelector('.hp.p' + (i + 1)); return { lv: e.querySelector('.lv'), dr: e.querySelector('.dr'), pips: [...e.querySelectorAll('.pips b')] }; });
      this.clockEl = h.querySelector('.clock');
      this.hudCache = {};
    }
    updateHud() {
      if (!this.hud) return;
      const m = this.b.m, M = MATCH[this.game], c = this.hudCache;
      const set = (k, v, f) => { if (c[k] !== v) { c[k] = v; f(v); } };
      for (let i = 0; i < 2; i++) {
        const P = this.g.P[i], hp = m.rd16(P + 0x54), shown = m.rd16(P + 0x56), bar = m.rd8(P + 0x8F), e = this.hudEl[i];
        const fr = Math.min(1, hp / 0x7800);
        set('lv' + i, fr * 100, (v) => { e.lv.style.width = v + '%'; });
        // second bar: yellow-orange -> red as it empties (hue 42 at full, 0 at 20 %), flashing below 20 %
        set('col' + i, bar ? Math.round(Math.max(0, Math.min(1, (fr - 0.2) / 0.8)) * 42) : -1, (h) => { e.lv.classList.toggle('b2', h >= 0); if (h >= 0) e.lv.style.setProperty('--c', 'hsl(' + h + ' 100% 50%)'); });
        set('low' + i, !!bar && fr > 0 && fr < 0.2, (v) => { e.lv.classList.toggle('low', v); });
        set('dr' + i, Math.min(100, Math.max(hp, shown) / 0x7800 * 100), (v) => { e.dr.style.width = v + '%'; });
        set('bar' + i, bar, (v) => { e.pips[0].classList.toggle('gone', v >= 1); e.pips[1].classList.toggle('gone', v >= 2); });
      }
      const tens = m.rd8(M.clock + 2), units = m.rd8(M.clock + 1);
      set('clock', tens * 10 + units, (v) => { this.clockEl.textContent = String(v).padStart(2, '0'); });
    }
    // ---- pause / match end ----
    get accessSpeed() {
      return this.ready&&!this.paused&&!this.menu&&!this.waitDisk&&!this.frozen&&!this.endSeen?KIAccess.gameSpeed:1;
    }
    pause(side=this.paused?this.pauseSide:0) {
      if (this.menu || !this.ready || this.frozen || this.endSeen) return;     // no pause once the match is decided
      this.pauseSide = side;
      this.paused = true;
      this.app.setPauseTheme?.(this,true);
      this.menu = new KIMenu(this.app.ui, 'Paused', [
        { label: 'Resume', act: () => this.resume() },
        { label: 'Command List', act: () => { this.closeMenu(); this.menu = new KICmdList(this.app.ui, this.pick.map((p) => p.char), { pauseSide:this.pauseSide,onCancel: () => { this.closeMenu(); this.reopenPause(); } }); } },
        { label: 'Restart Match', act: () => this.rematch() },
        { label: 'Character Select', act: () => { this.closeMenu(); this.leave(); this.app.toSelect(); } },
        KIOptions.pauseOptions(this, (title, items, back, opts) => {
          this.closeMenu();
          this.menu = new KIMenu(this.app.ui, title, items, { onCancel: back, ...opts });
        }, () => { this.closeMenu(); this.pause(); }, {difficulty:this.pick[1]?.cpu?(back,show)=>this.pauseDifficulty(back,show):null}),
        { label: 'Exit To Main Menu', act: () => { this.closeMenu();this.leave();this.app.toMainMenu(); } },
      ], { onCancel: () => this.resume(), pauseSide:this.pauseSide });
    }
    pauseDifficulty(back,show) {
      show('CPU Difficulty', KIArcadeProfile.LEVELS.slice(0,5).map((label,level)=>({
        label:label+(level===this.difficulty?.level?' · Current':''),
        act:()=>{this.difficulty=KIDifficulty.apply(this.b.m,this.game,level);back();}
      })).concat({label:'Back',act:back}),back);
    }
    rematch() {
      if (!this.ready || !this.startState || this.disposed) return;
      // Restore the loaded board in place: actors, health bars, timer, projectiles, camera and AI.
      // The decoded textures, GPU cache, disk cache and blitter hooks remain attached.
      this.app.setPauseTheme?.(this,false,false);this.closeMenu(); this.introEl?.remove(); this.introEl = null;
      this.b.restore(this.startState);
      if(this.difficulty)this.difficulty=KIDifficulty.apply(this.b.m,this.game,this.difficulty.level);
      this.t = 0; this.paused = this.over = this.frozen = this.waitDisk = false;
      this.endSeen = this.endFrame = this.endSeenAt = this.endWinner = this.frozenAt = this.frozenWinner = 0;
      this.prevPad = 0xFFFF; this.intro = 999;
      this.resultStats=null;this.statsHealth=null;this.resultPanel?.remove();this.resultPanel=null;
      this.sampleStats();
      this.blits.length = 0; this.drawList = []; this.hudCache = {};
      this.fighters.forEach(f => { f.lastAnim = null; });
      this.dcs?.stopAll(); this.dcs1?.stopAll(); if (this.gameOverMusic) { this.app.stopCustom?.(); this.gameOverMusic = false; }
      if (this.dcs) { this.dcs.ctx.resume(); for (const n of this.musicCommands || []) this.dcs.command(n); }
      this.updateHud();
      this.restartSerial = (this.restartSerial || 0) + 1;
    }
    reopenPause() { this.paused = false; this.pause(this.pauseSide); this.menu.i = 1; this.menu.prev = 0xFFFF; this.menu.paint(); }
    resume() { this.app.setPauseTheme?.(this,false);this.closeMenu(); this.paused = false; this.prevPad = 0xFFFF; if (this.dcs) this.dcs.ctx.resume(); }
    releaseTextures() { this.pauseFoot?.remove(); this.pauseFoot = null; this.app.setPauseTheme?.(this,false,false);this.cosmeticGlow=null;this.disposed=true;this.textureLease?.release();this.resultPanel?.remove(); }
    leave() { if (this.gameOverMusic) { this.app.stopCustom?.(); this.gameOverMusic = false; } this.releaseTextures();if (this.dcs) { this.dcs.stopAll(); this.dcs.ctx.resume(); } if (this.dcs1) this.dcs1.stopAll(); }
    closeMenu() { if (this.menu) { this.menu.close(); this.menu = null; } }
    // Easy finishers (Gameplay option; bindings in ui/input.js): the right stick starts a human fighter's finisher, exactly
    // as in Full Arcade (KIArcade.easyInput). `word` is the arcade's active-low input word.
    easyInput(i, word) {
      if (!this.app.easyFinishers?.()) { this.easy = null; return word; } this.easy ||= new KIEasyFinishers();
      const m = this.b.m, p = this.g.P[i], type = m.rd8(p), live = !this.over && type >= 1 && type <= 11 && !m.rd8(this.g.cpu[i]) && m.rd16(p + 0x54) > 0;
      const combo = live && m.rd8(p + 0x8D) > 0 && !!(m.rd8(this.g.P[i ^ 1] + 0x2C) & 16);
      const easy = this.easy.frame(i, this.app.input.players()[i], live ? KIEasyFinishers.definition(this.game, type, this.game === 1) : null, (m.rd8(p + 0x24) << 24) >> 24, live, combo);
      return easy < 0 ? word : 0xFFFF & ~(easy | (~word & 0x400));
    }
    matchOver(winner) {
      if(this.over)return;
      this.over = this.frozen = true;
      this.dcs?.stopLoops();
      this.dcs1?.stopLoops();
      this.showResultStats();
      const w = this.pick[winner];
      const t = this.app.mode === 'versus' && this.app.tournament?.live ? KITournament.after(this, winner, () => this.rematch(), () => { this.closeMenu(); this.leave(); }) : null;   // js/ui/tournament.js
      this.menu = t ? new KIMenu(this.app.ui, t.title, t.items, { cls: 'end nt-match-options' }) : new KIMenu(this.app.ui, w.char.name.toUpperCase() + ' wins', [
        { label: 'Rematch', act: () => this.rematch() },
        { label: 'Character Select', act: () => { this.closeMenu(); this.leave(); this.app.toSelect(); } },
        { label: 'Exit To Main Menu', act: () => { this.closeMenu(); this.leave(); this.app.toMainMenu(); } },
      ], { cls: 'end nt-match-options' });
      // the result prompt: the board's own stage-ending clip plays out, and the user's audio/GameOver.ogg fades in over
      // its last 3 s (at once, over 2 s, when nothing or a looping track is playing), then loops until rematch /
      // leaving. The ending clip keeps playing because the frozen board sends no more commands.
      const left = this.dcs?.remaining(0) || 0, ending = left > 0 && left < 60;
      if (this.app.playCustom?.('GameOver', null, ending ? { delay: Math.max(0, left - 3), fade: Math.min(3, left) } : { fade: 2 })) {
        this.gameOverMusic = true; if (!ending) this.dcs?.stopChannel(0);
      }
    }
    sampleStats(rumble=false) {
      const m=this.b.m,health=this.g.P.map(P=>({hp:m.rd16(P+0x54),bar:m.rd8(P+0x8F)}));
      this.resultStats??=[0,1].map(()=>({damage:0,score:0,bestHits:0}));
      this.g.P.forEach((P,i)=>{const stat=this.resultStats[i];stat.score=m.rd32(P+0xB4)>>>0;stat.bestHits=Math.max(stat.bestHits,m.rd8(P+0xE7),m.rd8(P+0x8D));
        const before=this.statsHealth?.[i],now=health[i];if(before){const loss=before.bar===now.bar?before.hp-now.hp:before.bar===0&&now.bar===1?before.hp+0x7800-now.hp:0;if(loss>0){this.resultStats[i^1].damage+=loss;if(rumble&&!this.pick[i].cpu)this.app.input.rumbleDamage?.(i,loss);}}});
      this.statsHealth=health;
    }
    showResultStats() {
      this.sampleStats();this.resultPanel?.remove();const panel=this.resultPanel=document.createElement('section');panel.className='nt-postfight';panel.setAttribute('aria-label','Match statistics');
      this.resultStats.forEach((stat,i)=>{const card=document.createElement('article'),title=document.createElement('h3');title.textContent='PLAYER '+(i+1)+' · '+this.pick[i].char.name.toUpperCase();card.appendChild(title);
        for(const [name,value]of [['SCORE',stat.score],['DAMAGE',Math.round(stat.damage/256*10)/10],['BEST COMBO',stat.bestHits+' hits']]){const row=document.createElement('div'),label=document.createElement('span'),number=document.createElement('strong');label.textContent=name;number.textContent=String(value);row.append(label,number);card.appendChild(row);}panel.appendChild(card);});this.app.ui.appendChild(panel);
    }
    // frame lookups by offset in the art block: 4x art (fighters_4x meta) and the original-size frames
    // (fighters meta: same offsets, its own file names)
    async loadMeta(f) {
      const index = (d) => { const m = new Map(); for (const a of d.anims) for (const g of a.frames) if (g && g.file && g.w && g.offset !== undefined && !m.has(g.offset)) m.set(g.offset, g); return m; };
      const [text4,text1] = await Promise.all([fetch('arcade/' + f.ch.dir + '/meta.json', {cache:'no-cache'}).then(r=>r.text()), fetch('arcade/' + f.ch.dir.replace('_4x', '') + '/meta.json', {cache:'no-cache'}).then(r=>r.text()).catch(()=>null)]);
      // Buffer downloads while the VS clips play; defer parsing / board setup.
      if(this.vsDone)await this.vsDone;if(this.disposed)return;
      const d4=JSON.parse(text4);let d1=null;if(text1)try{d1=JSON.parse(text1);}catch{}
      f.meta1=d1;f.meta = d4; f.offs = index(d4); f.offs1 = d1 ? index(d1) : f.offs;
      f.glowFrames = new Map(d4.anims.filter(a => a.section === 'x').map(a => [a.id, new Set(a.frames.filter(g => g && g.offset !== undefined).map(g => g.offset))]));
      f.size = (d4.sectors || 0x1800) * 512;   // older meta files have no sector count
    }
    hookBlit(b, addr) {
      const m = b.m, i = ((addr | 0) - m.base) >>> 2, rl = m.rl, list = this.blits;
      const v1 = RI('v1'), s7 = RI('s7'), t8 = RI('t8'), t1 = RI('t1'), t3 = RI('t3'), t4 = RI('t4'), s6 = RI('s6'), s2 = RI('s2');
      // fighter frames are recorded (drawn by us with the 4x art); everything else - READY / FIGHT, combo names,
      // win text, stage objects - goes through the arcade's own blitter into its picture (our background)
      const orig0 = m.T[i], F = this.fighters;
      // the arcade blitter, run here to its return with a step budget: it calls nothing outside itself, so
      // leaving its code means it returned. A call it never finishes (a KI1 effect drawn by KI2's code -
      // Eyedol's third fireball hitting Gargos) is abandoned after the budget instead of hanging the frame.
      const BL = [addr >>> 0, ((addr >>> 0) + 0x2D80) >>> 0], T = m.T, base = m.base >>> 0;
      // while it runs, writes outside the framebuffer RAM (the low 512 KB) and its variables are dropped: a runaway call can only
      // scribble on this frame's picture, never on stage or game memory. A frame record that ever ran away is
      // skipped from then on. Normal sprites take up to ~50,000 steps.
      const W = m.M, w8 = W.w8, w16 = W.w16, w32 = W.w32, usd = m.usd, sdlr = m.sdlr, bad = new Set();
      // Source blitter scratch: KI1 $88086248-$8808625B includes its saved return address; KI2 uses its own ranges.
      // (only the two framebuffers, $30000-$7FFFF: below them the stage keeps picture data a runaway call
      // had damaged for good)
      const vram = (a) => { const q = a >>> 0, ph = q & 0x1FFFFFFF; return (q >= 0x80000000 && q < 0xC0000000 && ph >= 0x30000 && ph < 0x80000) || (b.game === 1 ? (q >= 0x88086248 && q < 0x88086260) : ((q >= 0x887F5680 && q < 0x887F5780) || (q >= 0x887F6700 && q < 0x887F6780))); };
      const g8 = (a, v) => { if (vram(a)) w8(a, v); }, g16 = (a, v) => { if (vram(a)) w16(a, v); }, g32 = (a, v) => { if (vram(a)) w32(a, v); };
      const gusd = function (rt, a) { if (vram(a)) usd.call(m, rt, a); }, gsdlr = function (op, rt, a) { if (vram(a)) sdlr.call(m, op, rt, a); };
      const orig = () => {
        const back = rl[31], p0 = rl[v1] >>> 0;
        if (bad.has(p0)) return back;
        if (globalThis.__blitLog) { const k = p0.toString(16) + '@' + (back >>> 0).toString(16) + ' m' + (rl[s6] >>> 0).toString(16); globalThis.__blitLog.set(k, (globalThis.__blitLog.get(k) || 0) + 1); }   // debug
        W.w8 = g8; W.w16 = g16; W.w32 = g32; m.usd = gusd; m.sdlr = gsdlr;
        try {
          let pc = orig0() >>> 0, n = 0;
          while (pc >= BL[0] && pc < BL[1]) {
            const f = T[(pc - base) >>> 2];
            pc = (f ? f() : m.interp(pc)) >>> 0;
            if (++n > 200000) {
              bad.add(p0);
              this.badInfo = p0.toString(16) + ' w ' + m.rd16(p0 + 4) + ' h ' + m.rd16(p0 + 6) + ' from ' + (back >>> 0).toString(16);
              console.warn('blitter call abandoned', this.badInfo);
              return back;
            }
          }
          if (n > (this.maxSteps || 0)) this.maxSteps = n;
          return pc | 0;
        } finally { W.w8 = w8; W.w16 = w16; W.w32 = w32; m.usd = usd; m.sdlr = sdlr; }
      };
      // a fighter's art range: its art block; on the KI2 board the whole fixed region it is loaded into
      // ($2A0000 per player) - a KI1 fighter's block is smaller and the rest must not count as "not a fighter"
      const mixed = b.game === 2 && F.some((f) => f.ch.game === 1);
      const span = (f) => b.game === 2 ? Math.max(f.size, 0x2A0000) : f.size, inF = (f, p) => f.base && p >= f.base && p < f.base + span(f);
      // the arcade's top band (bars, names, timer, "press start"): ours instead. KI2: by the HUD routines that
      // draw it (stage objects can be up there too); KI1: by position
      const HUD2 = new Set([0x88014D38, 0x88014B30, 0x88014BB4, 0x880025A4, 0x880025B0, 0x8802A058]);
      const topBand = b.game === 2 ? (y, ra) => y < 40 && HUD2.has(ra) : (y) => y < 28;
      m.T[i] = () => {
        const ptr = rl[v1] >>> 0;
        this.lastBlit = ptr;
        // cross-play: KI2's blitter never finishes on KI1-format data, so only sprites from where KI2 keeps its
        // own art may reach it (HUD / assets below the fighter regions, stage objects between them and the
        // transplanted KI1 data at $88800000)
        if (mixed && !(ptr < 0x880D8000 || (ptr >= 0x88618000 && ptr < 0x88800000)) && !F.some((f) => f.ch.game === 2 && inF(f, ptr))) {
          if (!F.some((f) => inF(f, ptr))) return rl[31];
        }
        if (F[0].base && F[1].base && !inF(F[0], ptr) && !inF(F[1], ptr)) { if (this.others) this.others.push([ptr, rl[s7] >> 8, rl[t8] >> 8, rl[31] >>> 0]); return !this.classicHUD&&topBand(rl[t8] >> 8, rl[31] >>> 0) ? rl[31] : orig(); }
        // a fighter frame we have no art for (e.g. win poses the art dump missed): the arcade draws it - but
        // not a KI1 fighter's frame on the KI2 board (KI1's frame format: KI2's blitter never finishes on it)
        for (const f of F) if (inF(f, ptr) && !f.offs.has(ptr - f.base) && !f.offs1.has(ptr - f.base)) return f.ch.game !== b.game ? rl[31] : orig();
        list.push([ptr, rl[s7], rl[t8], rl[t1], rl[t3], rl[t4], rl[s6], rl[s2]]); return rl[31];
      };
    }
    // the fighters' art blocks: base address = current frame record - that frame's offset in the block
    findBases() {
      const m = this.b.m;
      this.fighters.forEach((f, i) => {
        if (f.base) return;
        const P = this.g.P[i], ptr = m.rd32(P + 0x30) >>> 0, anim = m.rd8(P + 0x34), fr = m.rd8(P + 0x14);
        const a = f.meta.anims.find((x) => x.id === anim && x.section === 'main');
        const g = a && a.frames[fr - 1];
        if (g && g.offset !== undefined && ptr > g.offset) f.base = ptr - g.offset;
      });
    }
    step(pads) {
      this.t++;
      if (this.menu) { const serial = this.restartSerial; this.menu.step(pads); if (this.app.screen !== this || this.restartSerial !== serial) return; }
      if (this.frozen) { if (!this.over && !this.menu) this.matchOver(this.frozenWinner); return; }
      if (!this.ready || this.waitDisk) return;
      if (this.menu && !this.over) return;            // paused
      if (this.over) pads = [0, 0];                   // result menu up: the win pose plays on, no input to the fight
      // Start pauses (it never reaches the arcade in a fight)
      const nw = (pads[0] | pads[1]) & ~(this.prevPad || 0); this.prevPad = pads[0] | pads[1];
      if (nw & KIInput.BTN.Start) { this.pause(pads[0]&KIInput.BTN.Start?0:1); return; }
      pads = pads.map((p) => p & ~KIInput.BTN.Start);
      const b = this.b;
      // KI1 leaves the fight at timer 60, not zero. Freeze on its last fight
      // frame so neither CPU ladder setup nor continue/name entry can run.
      const end=MATCH[this.game];
      // Wait for the arcade's own hand-off to its points / continue screens (end timer run down), counted in cabinet
      // frames: screen ticks spent waiting on disk (the knock-off scene loads from disk) must not cut a knock-off short.
      // 900 cabinet frames is only a safety net against a stuck end timer.
      if(this.endSeen&&(b.m.rd8(end.endT)<=(this.game===1?61:3)||b.frame-this.endFrame>=900)){this.matchOver(this.endWinner);return;}
      KIDifficulty.maintain(b.m, this.difficulty);
      b.m.in[0] = this.easyInput(0, toArcade(pads[0]));
      b.m.in[1] = this.pick[1].cpu ? 0xFFFF : this.easyInput(1, toArcade(pads[1]));
      this.pick.forEach((p, i) => b.m.wr8(this.g.cpu[i], p.cpu ? 0xFF : 0));
      this.blits.length = 0;
      const tr = performance.now();
      let r;
      try { if (this.game === 1) { KIEyedolFinishers.classicTick(b, this.g); globalThis.KIRulesetKI1?.apply(b.m, this.ki1Ruleset ??= this.app.arcadeProfile?.game(1).ruleset); } else KIBoot.shrineTick(b.m); r = b.runFrame(); } catch (e) {     // name the last sprite handed to the blitter (diagnosis of blitter hangs)
        const F = this.fighters, lb = this.lastBlit >>> 0;
        const info = ' | last sprite ' + lb.toString(16) + ' | fighters ' + F.map((f) => f.ch.id + '@' + (f.base >>> 0).toString(16) + '+' + (f.size >>> 0).toString(16) + (f.base && lb >= f.base ? ' off ' + (lb - f.base).toString(16) : '')).join(', ');
        throw new Error(e.message + info);
      }
      this.app.perf.board = (this.app.perf.board || 0) + performance.now() - tr; this.runMs = (this.runMs || 0) + performance.now() - tr; this.runN = (this.runN || 0) + 1;
      if (this.dcs && b.sound.length) this.dcs.bytes(b.sound);
      if (b.m.ki1Sounds && b.m.ki1Sounds.length) { if (this.dcs1) for (const n of b.m.ki1Sounds) this.dcs1.command(n); b.m.ki1Sounds.length = 0; }   // a KI1 fighter's own sounds
      if (r === 'disk') { const serial = this.restartSerial; this.waitDisk = true; this.disk.load(b.waiting).then(() => { if (this.disposed || this.restartSerial !== serial) return; b.resume(); this.waitDisk = false; }); }
      const m = b.m;
      this.sampleStats(!this.over);
      // the arcade moved on from the fight (to its win / continue screens): stop on the previous frame, so the
      // winner stays on screen in the win pose under the result menu
      const want = (f) => f.slot || f.ch.type;     // Spinal's morph changes +00 but keeps his own type in +BC
      if (this.fighters.some((f, i) => m.rd8(this.g.P[i]) !== want(f) && m.rd8(this.g.P[i] + 0xBC) !== want(f))) {
        const hp = this.g.P.map((P) => m.rd16(P + 0x54) + (m.rd8(P + 0x8F) ? 0 : 0x7800));
        // the arcade's victory sequence (finisher, knock-off, win pose) is over and it would go on to its
        // continue / ladder screens: hold this frame and bring up the result menu; the music plays on under it
        // until an option is picked (leave() stops it)
        this.frozen = true; this.frozenAt = this.t; this.frozenWinner = this.endSeen ? this.endWinner : (hp[0] >= hp[1] ? 0 : 1);
        if (!this.over && !this.menu) this.matchOver(this.frozenWinner);
        return;
      }
      if(!this.arcadePicture){this.findBases(); this.prefetch();}
      this.drawList = this.blits.slice();
      // the frame the arcade just drew into (background + bars)
      const flag = this.game === 1 ? m.rd8(0x88086200) : m.rd8(0x887F56C0);
      this.fbBase = 0x30000 + (flag & 1) * 0x28000;
      this.updateHud();
      // match end: the arcade has decided; once its end timer runs low, stop before its continue / ladder screens
      // match end: the arcade has decided (end state, bit 0 = loser side). Stop when its end timer runs low or at
      // most 4 s later, before its continue / ladder / name-entry screens; and if the fighters in the arcade's
      // slots are no longer the ones picked (the arcade moved on to a ladder fight), stop at once
      const M = MATCH[this.game], st = m.rd8(M.end);
      if (st && !this.endSeen) { this.endSeen = this.t; this.endFrame = b.frame; this.endSeenAt = performance.now(); this.endWinner = (st & 1) ^ 1; }
    }
    // best texture for a frame now. 4x mode: 4x in the fighter's colour, else 4x default colour, else the
    // original-size frame (shown scaled while the 4x one loads); the 4x art is fetched as WebP (PNG if not
    // converted). Original-size mode (T): the arcade's own frames only, in the fighter's colour.
    frameTex(f, off, c, add) {
      if (f.original) {
        const g1 = f.offs1.get(off); if (!g1) return null;if(g1.asset)return this.tex.get(g1.asset);
        const base = f.ch.dir.replace('_4x', ''), dir = add || !c ? base : f.ch.costumeDir(c).replace('_4x', '');
        return this.tex.get('arcade/' + dir + '/' + g1.file) || (dir !== base ? this.tex.get('arcade/' + base + '/' + g1.file) : null) || null;
      }
      const g = f.offs.get(off); if (!g) return null;
      // Exported additive frames can retain their original-resolution asset.
      // The preload manifest honours this URL; requesting a synthetic 4x file misses that resident frame.
      if(g.asset)return this.tex.get(g.asset);
      const name = g.file.replace(/\.png$/, '.webp');
      const dir = add || !c ? f.ch.dir : f.ch.costumeDir(c);
      let t = this.tex.get('arcade/' + dir + '/' + name);
      if (t) return t;
      if (dir !== f.ch.dir) { const d = this.tex.get('arcade/' + f.ch.dir + '/' + name); if (d) return d; }
      const g1 = f.offs1.get(off);
      const lo = g1 ? this.tex.get('arcade/' + f.ch.dir.replace('_4x', '') + '/' + g1.file) : null;   // original size (small, quick)
      return lo || null;
    }
    // when a fighter starts an animation, fetch all of its frames
    prefetch() {
      this.fighters.forEach((f, i) => {
        const anim = this.b.m.rd8(this.g.P[i] + 0x34), c = this.costume(i), key = anim + ':' + c;
        if (f.lastAnim === key || !f.meta) return; f.lastAnim = key;
        const a = f.meta.anims.find((x) => x.id === anim && x.section === 'main'); if (!a) return;
        for (const g of a.frames) if (g && g.file && g.w && g.offset !== undefined) this.prefetchFrame(f, g, c);
      });
    }
    prefetchFrame(f, g, c) {
      const add = g.blend === 'add';
      if(!f.original&&g.asset){this.tex.prefetch(g.asset);return;}
      if (f.original) { const g1 = f.offs1.get(g.offset); if (g1) this.tex.prefetch('arcade/' + (add || !c ? f.ch.dir.replace('_4x', '') : f.ch.costumeDir(c).replace('_4x', '')) + '/' + g1.file); return; }
      this.tex.prefetch('arcade/' + (add || !c ? f.ch.dir : f.ch.costumeDir(c)) + '/' + g.file.replace(/\.png$/, '.webp'));
    }
    // the colour picked on the select screen (the arcade's own palette choice - by the button that confirmed
    // its hidden pick - is not ours)
    costume(i) { return this.fighters[i].color || 0; }
    drawBackground() {
      if (this.frozen && this.bgTex) { const gl = this.gl; gl.draw(this.bgTex, OX, 0, 320 * S, 240 * S); if(!this.classicHUD){gl.rect(OX, 0, 320 * S, 30 * S, [0.02, 0.01, 0.03, 1]); gl.rect(OX, 30 * S, 320 * S, 8 * S, [0.02, 0.01, 0.03, 0.45]);} return; }
      const gl = this.gl;
      // the picture only changes when the arcade ran a frame: at display rates above 60 Hz (or a paused game) the
      // texture from the last game frame is drawn again instead of converting and uploading 320x240 pixels each draw
      if (!this.bgTex || this.bgFrame !== this.b.frame) {
        const m = this.b.m, src = m.r_16, base = this.fbBase >> 1, out = this.fb;
        for (let y = 0, o = 0; y < 240; y++) {
          let p = base + y * 320;
          for (let x = 0; x < 320; x++, o += 4) { const v = src[p++]; out[o] = (v & 31) << 3 | (v & 31) >> 2; out[o + 1] = ((v >> 5) & 31) << 3 | ((v >> 5) & 31) >> 2; out[o + 2] = ((v >> 10) & 31) << 3 | ((v >> 10) & 31) >> 2; out[o + 3] = 255; }
        }
        if (!this.bgTex) this.bgTex = gl.texture(new ImageData(new Uint8ClampedArray(this.fb.buffer), 320, 240));
        else { gl.flush(); gl.gl.bindTexture(gl.gl.TEXTURE_2D, this.bgTex.t); gl.gl.texSubImage2D(gl.gl.TEXTURE_2D, 0, 0, 0, 320, 240, gl.gl.RGBA, gl.gl.UNSIGNED_BYTE, this.fb); }
        this.bgFrame = this.b.frame;
      }
      gl.draw(this.bgTex, OX, 0, 320 * S, 240 * S);
      // the arcade's own health bars are in the top rows of its picture: covered by our HUD band
      if(!this.classicHUD){
       gl.rect(OX, 0, 320 * S, 30 * S, [0.02, 0.01, 0.03, 1]);
       gl.rect(OX, 30 * S, 320 * S, 8 * S, [0.02, 0.01, 0.03, 0.45]);
      }
    }
    draw() {
      const gl = this.gl;
      gl.begin([1920, 1080]);
      if (!this.ready) { gl.end(); return; }
      const t0 = performance.now();
      this.drawBackground();
      const t1 = performance.now(); this.app.perf.bg = (this.app.perf.bg || 0) + t1 - t0;
      if(this.arcadePicture){gl.end();return;}   // the arcade's own picture holds everything
      gl.clip([OX, 0, 320 * S, 240 * S]);              // sprites stay inside the arcade picture
      const m = this.b.m; this.nDrawn = 0; const st = this.st = [0, 0, 0, 0];
      for (const [ptr, x8, y8, t1, t3, t4, mode, s2] of (globalThis.__noSprites ? [] : this.drawList) || []) {   // (__noSprites: debug, the arcade's picture alone)
        let fi = -1;
        for (let i = 0; i < 2; i++) { const f = this.fighters[i]; if (f.base && ptr >= f.base && ptr < f.base + f.size) fi = i; }
        if (fi < 0) continue;                                   // HUD and stage sprites: not drawn yet
        st[0]++;
        const f = this.fighters[fi], off = ptr - f.base, g = f.offs.get(off) || f.offs1.get(off); if (!g) continue;
        st[1]++;
        const ox = m.rd16(ptr) << 16 >> 16, oy = m.rd16(ptr + 2) << 16 >> 16, w = m.rd16(ptr + 4), h = m.rd16(ptr + 6);
        const sx = t1 / 4096, sy = t3 / 4096, x = x8 / 256, y = y8 / 256, flip = t4 < 0;
        const shadow = (mode & 0xF0) === 0x30, add = g.blend === 'add';
        const tex = this.frameTex(f, off, this.costume(fi), add);
        if (!tex) { st[2]++; this.lastUrl = g.file; continue; }
        st[3]++;
        const left = flip ? x + (ox - w) * sx : x - (ox + 1) * sx;
        const W = (w + 2) * sx, Hh = h * sy;
        if (shadow) {                                           // floor shadow: the frame squashed under the feet, dark
          gl.draw(tex, OX + left * S, (y - 1) * S, W * S, Hh * S, { flip, tint: [0, 0, 0, 0.45], flipY: true });
          continue;
        }
        const bottom = y + oy * sy, top = bottom - (h - 1) * sy;
        // KI1 Mirage uses the upright shadow blend, darkening the background
        // through Cinder's body mask. His separate flame sprites still draw normally.
        const P = this.g.P[fi], mirage = f.ch.game === 1 && f.ch.type === 7 && m.rd8(P + 0x95) === 9;
        const mirageBody = mirage && ptr === (m.rd32(P + 0x30) >>> 0);
        const mirageGlow = mirage && add && f.glowFrames.get(m.rd8(P + 0x94))?.has(off);
        // Extracted glow previews bake in their bright default ramp. Dim only
        // Cinder's current body-flame layer; his independent projectiles keep their colours.
        const look=ptr===(m.rd32(P+0x30)>>>0)?KICosmetics.layerAppearance(this.pick[fi],this.app.metaProfile,add,f.ch):{};
        if(look.skin){this.cosmeticGlow||=KICosmetics.auraTexture(gl);KICosmetics.haze(gl,this.cosmeticGlow,OX+left*S,top*S,W*S,Hh*S,this.t,this.app.reduceFlashing);}
        const tint = mirageBody ? [0, 0, 0, 0.5] : mirageGlow ? [0.35, 0.35, 0.35, 1] : null;
        gl.draw(tex, OX + left * S, top * S, W * S, Hh * S, { flip, add: mirageBody ? false : add, filter: true,...look, ...(tint ? {tint} : {}) }); this.nDrawn++;
        if(look.skin)KICosmetics.haze(gl,this.cosmeticGlow,OX+left*S,top*S,W*S,Hh*S,this.t,this.app.reduceFlashing,true);
        if (add) gl.mode(false);
      }
      gl.end();
      this.app.perf.sprites = (this.app.perf.sprites || 0) + performance.now() - t1; this.app.perf.nspr = (this.app.perf.nspr || 0) + this.nDrawn;
      if (this.dbg) this.dbg.textContent = 'frame ' + this.b.frame + '  blits ' + (this.drawList || []).length + '  tex ' + this.tex.map.size + '/' + this.tex.inflight + '/' + Math.round(this.tex.bytes / 1048576) + 'MB  drawn ' + this.nDrawn + ' st ' + this.st.join('/') + ' ' + (this.lastUrl || '') + '  bases ' + this.fighters.map((f) => (f.base >>> 0).toString(16)).join(',') + '  types ' + this.g.P.map((P) => m.rd8(P)).join(',') + '  ptrs ' + (this.drawList || []).slice(0, 6).map((d) => d[0].toString(16)).join(' ');
    }
  }
  globalThis.KIFight = Fight;
})();

