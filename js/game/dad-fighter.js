// Dad Fighter Demo: the author's own Dad Fighter (js/game/dad-fighter-engine.js) as a KI Ultimate screen. It needs no
// arcade data, so the main menu offers it when the ROM data is missing (mainmenu.js); Developer always lists it.
// Controls are KI Ultimate's (Options › Controls): R / Y / X = light / medium / heavy punch, L / B / A = light /
// medium / heavy kick, Taunt; Start / Esc pause. Player 2 is the CPU. Sounds go through the game mixer.
// The HUD is KI Ultimate's fight HUD (native-test.js classes and css): the life bars (Display › Healthbar KI1 / KI2,
// KINativeLifeBar / KINativeHUDVectors), the timer, names, Coach Gore's KI2 super meter, Sorry Chief's KI1 Shadow
// Pips, the live hit counter with the combo limit meter, and the banners. None of it loads arcade data (the arcade
// lettering, KIHudGlyphs, does, so the text here is plain type).
// Music: the custom Shadow Desert Rooftop stage's playlist (Stages/Shadow Desert Rooftop/stage.json: main, red in
// Danger, ending), on the stage music player (KIInteractiveMusic); Dad Fighter's own battle loop if that is missing.
(function () {
  'use strict';
  const W = 960, H = 720, MUSIC = 0.7, STAGE = 'Stages/Shadow Desert Rooftop/', FALLBACK = 'assets/dad-fighter/battle-theme.ogg';
  const RAW = 0x7800;   // a full KI life bar (120 pixels x 256)
  const FINISHER_ACTIONS = ['Ultra', 'Ultimate', 'Humiliation', 'NoMercy1', 'NoMercy2', 'NoMercy3'];
  class DadFighter {
    constructor(app) {
      this.app = app; app.ui.innerHTML = ''; app.sfxStop(); app.perf.el.hidden = true;
      this.root = document.createElement('div'); this.root.className = 'dad-fighter';
      this.canvas = document.createElement('canvas'); this.canvas.width = W; this.canvas.height = H;
      this.canvas.setAttribute('role', 'img'); this.canvas.setAttribute('aria-label', 'Dad Fighter demo');
      this.root.appendChild(this.canvas); app.ui.appendChild(this.root);
      this.buildHUD();
      this.announcer = new KIDadAnnouncer(app);
      this.announcer.preload();
      this.voices = [new KIDadAnnouncer(app), new KIDadAnnouncer(app)];
      this.pads = [0xFFFF, 0xFFFF]; this.prev = [0xFFFF, 0xFFFF];   // nothing counts as newly pressed on the first frame
      this.heldFinishers = new Set(); this.pressedFinishers = new Set();
      this.buffers = new Map(); this.musicWant = null; this.t = 0;
      const B = KIInput.BTN, bit = { ...B, Confirm: B.B };
      const env = {
        canvas: this.canvas,
        pad: side => { const w = this.pads[side] || 0; return { left: !!(w & B.Left), right: !!(w & B.Right), up: !!(w & B.Up), down: !!(w & B.Down),
          LP: !!(w & B.R), MP: !!(w & B.Y), HP: !!(w & B.X), LK: !!(w & B.L), MK: !!(w & B.B), HK: !!(w & B.A), taunt: !!(w & B.Taunt) }; },
        held: (side, name) => !!(this.pads[side] & bit[name]),
        pressed: (side, name) => !!(this.pads[side] & ~this.prev[side] & bit[name]),
        finisherPressed: action => this.pressedFinishers.has(action),
        announce: (cue, after) => this.announcer.play(cue, undefined, {after}),
        fighterVoice: (bank, cue, playerTwo) =>
          this.voices[Number(playerTwo)].play(cue, undefined, {bank, lowerPitch: playerTwo}),
        resetVoices: () => this.stopVoices(),
        sfx: (url, volume, playerTwo) => this.play(url, volume, playerTwo),
        rumbleHit: strength => app.input.rumbleHit?.(0,strength),
        musicState: state => this.musicState(state),
        menuMove: () => globalThis.KIMenu?.onMove?.(),
        menuPick: () => globalThis.KIMenu?.onPick?.(),
        reduceFlashing: () => !!app.reduceFlashing,
        plainStage: () => !!globalThis.KIAccess?.plainStage,
        quit: () => { if (app.dadOnly) { this.leave?.(); app.screen = new KIDadFighter(app); } else app.toMainMenu(); },   // Dad Fighter only: back to its select
      };
      this.game = KIDadFighterGame(env);
      this.loadMusic();
      // Esc pauses like the other fights
      this.onKey = e => { if (e.code === 'Escape' && !e.repeat && this.app.screen === this) this.cmd ? this.closeCommands() : this.menu ? this.resume() : this.pause(); };
      window.addEventListener('keydown', this.onKey);
    }
    // ---- KI Ultimate fight HUD ----
    buildHUD() {
      const hud = this.hud = document.createElement('div'); hud.className = 'native-test dad-hud';
      hud.innerHTML = '<div class="nt-match-state nt-timer" aria-label="Time"></div><div class="nt-sides"></div><div class="nt-banner" aria-live="polite" hidden></div><p class="dad-victory" aria-live="polite" hidden></p><p class="dad-hint" hidden></p>';
      this.sides = [0, 1].map(i => {
        const el = document.createElement('section'); el.className = 'nt-side';
        el.innerHTML = '<h2></h2><div class="nt-health" role="meter" aria-valuemin="0" aria-valuemax="120"><div class="nt-health-fill"></div><div class="nt-health-tip" aria-hidden="true"></div></div>' +
          '<div class="nt-meter"></div><div class="nt-combo"></div><div class="nt-livecombo" hidden><span class="nt-livecount"></span><span class="nt-limit" role="meter" aria-valuemin="0" aria-valuemax="100"><i></i></span></div>';
        hud.querySelector('.nt-sides').appendChild(el);
        const q = s => el.querySelector(s);
        return { el, name: q('h2'), health: q('.nt-health'), fill: q('.nt-health-fill'), tip: q('.nt-health-tip'), meter: q('.nt-meter'), combo: q('.nt-combo'), live: q('.nt-livecombo'),
          lag: RAW, trail: (RAW - 0x3000) & 0xffff, meterShown: 0, last: 0, until: 0 };
      });
      this.root.appendChild(hud);
    }
    updateHUD() {
      const s = this.game.hud(), fight = s.phase !== 'select', reduce = !!this.app.reduceFlashing, t = this.t;
      this.hud.hidden = !fight;
      if (!fight || s.phase === 'roundIntro' && s.banner?.text === 'READY' && s.banner.serial !== this.bannerSerial) {
        for (const side of this.sides) side.voiceHits = 0;
      }
      if (!fight) { this.bannerSerial = null; return; }
      const timer = this.hud.querySelector('.nt-match-state'); if (timer.textContent !== String(s.time)) timer.textContent = String(s.time);
      s.sides.forEach((f, i) => {
        const p = this.sides[i], other = s.sides[i ^ 1]; if (!f) return;
        if (p.name.textContent !== f.name) p.name.textContent = f.name;
        // life bar: KI1's or KI2's (Display › Healthbar), lagging behind health as on the arcade
        const raw = Math.max(0, Math.round(f.hp / f.maxHp * RAW)), danger = f.danger ? 0x14 : 0;
        if (p.second !== f.second) { p.second = f.second; p.lag = raw; p.trail = (raw - 0x3000) & 0xffff; }
        p.lag = KINativeLifeBar.lag(p.lag, raw); p.trail = KINativeLifeBar.trail2(p.trail, p.lag, other?.reacting ? 1 : 0).trail16;
        const type = this.app.healthbarType === 'KI2' ? 2 : 1, lagHP = Math.max(0, Math.min(120, p.lag / 256));
        p.health.dataset.type = String(type); p.health.dataset.frame = String(this.app.healthbarFrame !== false); p.health.dataset.game = f.meterKind === 'ki1' ? '1' : '2';
        p.health.dataset.bar = f.second ? 'second' : 'first';
        p.fill.style.width = (lagHP / 120 * 100) + '%';
        p.fill.style.background = KINativeLifeBar.gradient(type, raw, f.second, t, danger, reduce, 1);
        if (type === 1) { const tip = KINativeLifeBar.tip(raw, p.lag, t, danger, s.phase === 'matchEnd', reduce); p.tip.hidden = !tip.shown; p.tip.style.left = (lagHP / 120 * 100) + '%'; p.tip.style.background = tip.color; }
        else p.tip.hidden = true;
        if (type === 2) { p.vector ||= p.health.appendChild(Object.assign(document.createElement('span'), { className: 'nt-health-vector-host' }));
          p.vector.innerHTML = KINativeHUDVectors.health(p.lag, KINativeLifeBar.trail2(p.trail, p.lag, 1).pixels, raw, t, danger, f.second, reduce, 'dad' + i, 1, this.app.healthbarFrame !== false); }
        else if (p.vector) { p.vector.remove(); p.vector = null; }
        p.health.setAttribute('aria-valuenow', String(Math.round(raw / 256)));
        p.health.setAttribute('aria-label', f.name + ' health, ' + (f.second ? 'last' : 'first') + ' life bar');
        // Coach Gore: KI2 super meter (shown value walks one unit a frame toward the real one); Sorry Chief: KI1 pips
        p.meterShown += Math.sign(f.meter - p.meterShown) * Math.min(1, Math.abs(f.meter - p.meterShown));
        const ki2 = f.meterKind === 'ki2', cell = ki2 ? Math.round(p.meterShown) + (!reduce && (t & 4) ? 193 : 0) : f.pips, key = f.meterKind + ':' + cell;
        if (p.meterKey !== key) { p.meterKey = key; p.meter.className = 'nt-meter ' + f.meterKind;
          p.meter.innerHTML = ki2 ? KINativeHUDVectors.meter(Math.round(p.meterShown), t, reduce, 'dad' + i)
            : '<span class="nt-pips">' + [0, 1, 2].map(n => '<b class="' + (n < f.pips ? 'on' : '') + '"></b>').join('') + '</span>';
          p.meter.setAttribute('aria-label', ki2 ? 'Super meter ' + Math.floor(f.meter / 192 * 100) + '%' : 'Shadow pips ' + f.pips + ' of 3'); }
        p.meter.classList.toggle('breaker-reward', f.breaker > 0);
        // hit counter from the third hit while the opponent is still reacting, with the combo limit meter; the count
        // stays up for two seconds after the combo
        const liveHits = f.hits >= 3 && f.reacting;
        if (s.phase === 'fighting' && liveHits) p.voiceHits = f.hits;
        else if (p.voiceHits) {
          if (['fighting', 'roundEnd'].includes(s.phase)) this.announcer.play(Math.min(12, p.voiceHits) - 3, undefined, {after: true});
          p.voiceHits = 0;
        }
        p.live.hidden = !liveHits;
        if (liveHits) { const pct = Math.round(Math.min(1, f.limit) * 100), lk = f.hits + ':' + pct;
          if (p.liveKey !== lk) { p.liveKey = lk; p.live.className = 'nt-livecombo ' + f.meterKind + (pct >= 80 ? ' near' : '');
            p.live.firstChild.textContent = f.hits + ' HITS'; p.live.lastChild.firstChild.style.width = pct + '%'; p.live.lastChild.setAttribute('aria-valuenow', String(pct)); } }
        if (f.hits >= 2 && f.reacting) { p.last = f.hits; p.until = t + 120; }
        const shown = p.until > t && !liveHits ? p.last : 0, ck = String(shown);
        if (p.comboKey !== ck) { p.comboKey = ck; p.combo.className = 'nt-combo dad-combo' + (shown && !reduce ? ' pop' : ''); p.combo.textContent = shown ? shown + ' HITS' + (shown >= 3 ? '\n' + DadFighter.comboName(shown) : '') : ''; }
      });
      // banners: READY, FIGHT!, BREAKER!, TIME, the winner
      const banner = this.hud.querySelector('.nt-banner');
      const english = !!globalThis.KILang?.englishFightCallouts;
      const changed = english !== this.englishFightCallouts;
      if (changed) {
        this.englishFightCallouts = english;
        for (const el of this.hud.querySelectorAll('.nt-banner, .nt-combo, .nt-livecombo, .dad-victory')) {
          el.toggleAttribute('data-no-i18n', english);
        }
      }
      if (changed || s.banner?.serial !== this.bannerSerial) {
        this.bannerSerial = s.banner?.serial; banner.hidden = !s.banner; banner.textContent = s.banner?.text || '';
      }
      else if (!s.banner && !banner.hidden) banner.hidden = true;
      // the victory lines under the winner's banner
      const vic = this.hud.querySelector('.dad-victory'), vk = (s.victory || []).join('\n');
      if (vic.textContent !== vk) { vic.textContent = vk; vic.hidden = !vk; }
      const hint = this.hud.querySelector('.dad-hint'), end = s.phase === 'matchEnd';
      hint.hidden = !end; if (end && !hint.textContent) hint.textContent = 'START: REMATCH  ·  SELECT: CHOOSE AGAIN'; if (!end) hint.textContent = '';
    }
    // ---- pause (Start / Esc during a fight): KI Ultimate's menu ----
    pause(side=this.game.paused?this.pauseSide:0) {
      if (this.menu || this.cmd || ['select', 'matchEnd'].includes(this.game.phase)) return;
      this.pauseSide=side;
      this.game.paused = true; this.music?.setPaused(true); this.loop?.gain && (this.loop.gain.gain.value = 0);
      const go = fn => () => { this.closeMenu(); fn(); };
      this.menu = new KIMenu(this.app.ui, 'PAUSED', [
        { label: 'Resume', act: () => this.resume() },
        { label: 'Command List', act: () => this.openCommands() },
        KIOptions.pauseOptions(this, (title, items, back, opts) => {
          this.menu.close();
          this.menu = new KIMenu(this.app.ui, title, items, { ...opts, onCancel: back, cls: 'dad-pause '+(opts.cls||'') });
        }, () => { this.menu.close(); this.menu = null; this.pause(); }, {allowSpeed:false}),
        { label: 'Restart Match', act: go(() => this.game.restart()) },
        { label: 'Choose Dads', act: go(() => this.game.toSelect()) },
        { label: 'Main Menu', act: go(() => this.app.toMainMenu()) },
      ], { onCancel: () => this.resume(), cls: 'dad-pause', pauseSide:this.pauseSide });
    }
    // ---- command list: one dad per page, Left / Right to switch, any back or pick button returns to the pause menu ----
    openCommands() {
      this.menu?.close(); this.menu = null;
      const lists = this.game.moveList();
      this.cmd = { lists, page: Math.max(0, lists.findIndex(l => l.type === this.game.player)), el: document.createElement('div') };
      this.cmd.el.className = 'dad-commands'+(this.pauseSide===1?' pause-p2':'');
      this.root.appendChild(this.cmd.el);
      this.drawCommands();
    }
    drawCommands() {
      const c = this.cmd, l = c.lists[c.page], esc = t => String(t).replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]);
      c.el.innerHTML = `<h1>COMMAND LIST</h1><h2>◀ ${esc(l.name)} ▶</h2><p class="dad-cmd-meter">${esc(l.meter)}</p>` +
        l.groups.map(g => `<h3>${esc(g.title)}</h3><table>${g.rows.map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('')}</table>`).join('') +
        `<p class="dad-cmd-hint">LEFT / RIGHT: OTHER DAD  ·  BACK: PAUSE MENU</p>`;
    }
    stepCommands() {
      const hit = b => (this.pads[0] & ~this.prev[0] & b) !== 0, B = KIInput.BTN;
      if (hit(B.Left) || hit(B.Right)) { this.cmd.page = 1 - this.cmd.page; this.drawCommands(); globalThis.KIMenu?.onMove?.(); }
      else if (hit(B.A | B.B | B.Start | B.Select)) this.closeCommands();
    }
    closeCommands() { this.cmd.el.remove(); this.cmd = null; this.pause(this.pauseSide); }
    closeMenu() { this.menu?.close(); this.menu = null; this.game.paused = false; this.music?.setPaused(false); if (this.loop?.gain) this.loop.gain.gain.value = MUSIC; }
    resume() { this.closeMenu(); }
    step(pads) {
      this.prev = this.pads; this.pads = [pads[0] >>> 0, pads[1] >>> 0]; this.t++;
      const input = this.app.input, pad = input.players()[0];
      const held = new Set(FINISHER_ACTIONS.filter(action => input.finisherHeld(pad, action)));
      this.pressedFinishers.clear();
      if (input.focused) for (const action of held) {
        if (!this.heldFinishers.has(action)) this.pressedFinishers.add(action);
      }
      this.heldFinishers = held;
      if (this.cmd) { this.stepCommands(); return; }
      if (this.menu) { this.menu.step(pads); return; }
      const pauseSide=this.pads.findIndex((pad,side)=>pad&~this.prev[side]&KIInput.BTN.Start);
      if(pauseSide>=0&&!['select','matchEnd'].includes(this.game.phase)){this.pause(pauseSide);return;}
      this.game.update();
    }
    draw() {
      const gl = this.app.gl; gl.begin([1920, 1080]); gl.end();
      this.canvas.classList.toggle('fight-menu-backdrop', !!(this.menu || this.cmd) || this.game.phase === 'matchEnd');
      this.game.render(); this.updateHUD();
    }
    // ---- sound: one-shots into the sfx bus (Options › Sound › Effects) ----
    buffer(url) {
      if (!this.buffers.has(url)) {
        const ctx = this.app.audio();
        this.buffers.set(url, ctx ? fetch(url).then(r => { if (!r.ok) throw Error('HTTP ' + r.status); return r.arrayBuffer(); }).then(b => ctx.decodeAudioData(b)).catch(e => { console.warn('Dad Fighter audio', url, e); return null; }) : Promise.resolve(null));
      }
      return this.buffers.get(url);
    }
    play(url, volume = 1, playerTwo = false) {
      if (!url || this.closed) return;
      this.buffer(url).then(buf => {
        const ctx = this.app.audio(), out = this.app.sfxBus(); if (!buf || !ctx || !out || this.closed) return;
        const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buf;
        if (playerTwo) s.detune.value = -300; // cents
        g.gain.value = volume; s.connect(g); g.connect(out); s.start();
        s.onended = () => { s.disconnect(); g.disconnect(); };
      });
    }
    // ---- music: the rooftop stage's playlist (normal / red / ending), or Dad Fighter's loop without it ----
    loadMusic() {
      this.musicReady = fetch(encodeURI(STAGE + 'stage.json'), { cache: 'no-store' }).then(r => { if (!r.ok) throw Error('HTTP ' + r.status); return r.json(); }).then(async stage => {
        const a = stage.audio || {}, files = { normal: a.main || [], red: a.red || [], ending: a.ending || [] };
        if (!files.normal.length || !globalThis.KIInteractiveMusic) throw Error('no stage music');
        const music = new KIInteractiveMusic(this.app, Math.random, { root: STAGE, files, cycle: stage.cycle || 'sequence', normalLoopFrom: stage.introOnce ? 1 : 0 });
        await music.preload(); if (this.closed) { music.stop(); return; }
        this.music = music;
      }).catch(e => { console.warn('Dad Fighter: rooftop stage music unavailable, using the battle loop', e); this.music = null; });
    }
    musicState(state) {
      if (state === this.musicWant) return; this.musicWant = state;
      this.musicReady.then(() => {
        if (this.closed || this.musicWant !== state) return;
        if (this.music) {
          if (!state) { this.music.stop(); return; }
          if (!this.music.has(state)) state = 'normal';
          if (this.music.state === 'stopped' || state === 'normal' && this.music.state === 'ending') this.music.start(state);
          else if (this.music.state !== state) this.music.transition(state);
          return;
        }
        // fallback: one loop for the whole match
        if (!state || state === 'ending') { this.stopLoop(); return; }
        if (this.loop) return;
        const loop = this.loop = {};
        this.buffer(FALLBACK).then(buf => {
          const ctx = this.app.audio(), out = this.app.musicBus(); if (!buf || !ctx || !out || this.closed || this.loop !== loop) return;
          loop.source = ctx.createBufferSource(); loop.gain = ctx.createGain(); loop.source.buffer = buf; loop.source.loop = true;
          loop.gain.gain.value = this.game.paused ? 0 : MUSIC; loop.source.connect(loop.gain); loop.gain.connect(out); loop.source.start();
        });
      });
    }
    stopLoop() { const l = this.loop; this.loop = null; if (!l) return; try { l.source?.stop(); } catch (e) {} l.source?.disconnect(); l.gain?.disconnect(); }
    stopVoices() { this.announcer.stop(); for (const voice of this.voices) voice.stop(); }
    leave() { if (this.closed) return; this.closed = true; this.stopVoices(); this.music?.stop(); this.stopLoop(); this.menu?.close(); this.cmd?.el.remove(); window.removeEventListener('keydown', this.onKey); this.root.remove(); }
    releaseTextures() { this.leave(); }
  }
  // true when the original program files are missing: Classic and Ultimate both run them (native-test.js program())
  // combo names by hit count (Dad Fighter's own)
  DadFighter.comboName = KIDadAnnouncer.comboName;
  DadFighter.dataMissing = () => DadFighter._missing ||= Promise.all(['arcade/kinst_l15d.bin', 'arcade/kinst2_l14.bin'].map(url => fetch(url, { method: 'HEAD', cache: 'no-store' }).then(r => !r.ok, () => true))).then(list => list.some(Boolean));
  globalThis.KIDadFighter = DadFighter;
})();
