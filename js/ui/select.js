// Character select: KI1 and KI2 rows, plus a third row when custom fighters are installed. The hovered fighters stand on either side in their stance animation (4x arcade art).
// Picking: A chooses the fighter, then a colour list opens (Color 1-6, up / down previews it on the fighter); A
// again locks the pick in. Back (Xbox B) steps back (colour list -> grid, locked -> colour list). Player 2 joins
// with Start; until then player 1 also picks the CPU opponent.
(function () {
  'use strict';
  const B = KIInput.BTN;
  // pad buttons by position (SNES names): the bottom face button (Xbox A) is B, the right one (Xbox B) is A
  const OK = B.B | B.Start;                             // choose / confirm: pad A (or Start / Enter)
  const BACK = B.A;                          // back: pad B (or Back)
  const DIFFICULTY = B.X; // Xbox Y (top face button): the Options menu (CPU difficulty, texture pack, music)
  const COSTUMES = B.Y;   // Xbox X (left face button): costumes enabled through Developer > Costumes
  const LEVELS = ['Very Easy', 'Easy', 'Normal', 'Hard', 'Very Hard', 'Extreme'];
  const badge = name => KIInput.prompt(name.toLowerCase());
  const NCOL = 9;
  const colorCount=ch=>KIRoster.colorCount(ch);
  const ownColors=ch=>!!ch?.model?.colors;   // a model fighter with its own outfit colours (Santa Jago): Silver / Gold recolour the outfit, no finish, no Shadow skins
  // sound (DCS track commands, found by driving each arcade's own select screen): select theme of each game, and
  // the announcer's name call per fighter type (the bosses - not selectable in the arcades - by inference: the
  // announcer clip right after Fulgore's in each game, $0D36 / $1505)
  const MUSIC = { 1: 0x0009, 2: 0x178D };
  // (also registered as announcer cues for the mixer, js/main.js)
  const NAMECALL = {
    1: { 1: 0x0D24, 2: 0x0D26, 3: 0x0D2A, 4: 0x0D28, 5: 0x0D2C, 6: 0x0D34, 7: 0x0DC1, 8: 0x0D31, 9: 0x0D33, 10: 0x0D2F, 11: 0x0D36 },
    2: { 1: 0x14F4, 2: 0x14F6, 3: 0x14FA, 4: 0x1502, 5: 0x14FC, 6: 0x1504, 7: 0x14FF, 8: 0x1501, 9: 0x1503, 10: 0x1500, 11: 0x1505 },
  };
  const HEX_DX = 118, ROW_DY = 96, GRID_TOP = 0;
  const ROW_FITS = 15, ROW_SHOWS = 13;                  // custom fighters side by side on the screen; at a time in a longer row
  const SCALE = 4.5;                                    // arcade pixel -> screen pixel for the big renders
  const FEET = [[500, 700], [1420, 700]];
  const THEME = {
    jago: [0.15, 0.85, 0.3], tjcombo: [1, 0.55, 0.1], combo: [1, 0.55, 0.1], spinal: [0.75, 0.25, 1], thunder: [1, 0.75, 0.2],
    tusk: [1, 0.6, 0.15], glacius: [0.25, 0.7, 1], fulgore: [1, 0.2, 0.2], cinder: [1, 0.45, 0.05], kimwu: [0.2, 0.9, 0.45],
    sabrewulf: [0.6, 0.5, 1], orchid: [0.2, 0.9, 0.4], riptor: [1, 0.5, 0.1], maya: [1, 0.7, 0.2], eyedol: [0.9, 0.15, 0.1],
    gargos: [0.9, 0.2, 0.15],
  };
  const el = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; if (parent) parent.appendChild(e); return e; };

  class Select {
    constructor(app) {
      this.holidayCosmetics = globalThis.KIHolidayCosmetics?.enabled();
      this.app = app; this.gl = app.gl; this.tex = app.tex;
      app.metaProfile||=new KIMetaProfile.Profile(globalThis.localStorage);
      this.levels=app.nativeTesting?LEVELS:LEVELS.slice(0,5);
      this.classicGame=app.versusEngine==='classic'?app.classicGame:null;
      this.solo=app.mode==='ultimate-ladder';   // Ultimate Ladder: player 1 only (js/ui/ultimate-ladder.js)
      this.cast = KIRoster.cast;
      this.rows = [0, 1, 2].map((r) => this.cast.filter((c) => c.row === r));
      this.rows[2] = this.bottomRow();
      this.meta = new Map();
      // The Announcer secret (js/ui/announcer-secret.js): armed only when this screen came straight from an Ultra win's end menu
      const secret = globalThis.KIAnnouncerSecret;
      this.secretHold = secret ? new secret.Hold(secret.take() && !app.netplay && !this.classicGame && !secret.unlocked(app.metaProfile)) : null;
      this.t = 0; this.done = null;
      let saved = 2; try { const value = localStorage.getItem('ki.cpuDifficulty'); if (value !== null) saved = Number(value); } catch (_) {}
      this.cpuDifficulty = Math.min(this.levels.length-1,Number.isInteger(app.cpuDifficulty) && app.cpuDifficulty >= 0 && app.cpuDifficulty < LEVELS.length ? app.cpuDifficulty : (Number.isInteger(saved) && saved >= 0 && saved < LEVELS.length ? saved : 2));
      if(app.nativeTesting)this.app.cpuDifficulty = this.cpuDifficulty;
      this.side = [
        { active: true, cur: { r: 0, c: 3 }, stage: 0, locked: false, color: 0, prev: 0xFFFF },
        { active: false, cur: { r: 1, c: 3 }, stage: 0, locked: false, color: 0, prev: 0xFFFF },
      ];
      if(this.classicGame)for(const side of this.side)side.cur.r=this.classicGame-1;
      // back from a two-player match that both stayed in (native-test.js voteMenus): player 2 is still joined
      if(app.keepP2Joined&&!this.solo)this.side[1].active=true;app.keepP2Joined=false;
      // Online room (js/netplay/versus.js): this PC steers its own side (host P1, guest P2) with player 1's controls; the
      // other side follows the opponent's messages. Custom fighters stay offline (the other PC may not have them).
      this.net=app.netplay||null;this.team=this.net?.team||app.teamElimination||null;
      if(this.net){this.local=this.net.side;this.side[this.local].active=true;this.side[this.local^1].active=!!this.net.peer;this.rows[2]=[];}
      if(app.riftInvade)this.rows[2]=[];   // Rift Invasion: the original KI1 and KI2 fighters only (custom fighters would break the other PC's match)
      this.fx = { glow: this.gl.texture(KIFx.glow(512)), hexes: this.gl.texture(KIFx.hexes(960, 540, 46)), beams: this.gl.texture(KIFx.beams(1024, 512)), fog: this.gl.texture(KIFx.fog(768, 256)) };
      this.build();
      if(this.team){
        this.teamStatus=el('div','team-draft-status',this.root);
        this.teamStatus.setAttribute('aria-live','polite');
        this.refreshTeamDraft();
      }
      if(this.net){const remote=this.net.remoteSel;if(remote)this.netRemote(remote);this.netSend();}
      KIRoster.ready?.then(() => {
        if (this.net || this.app.riftInvade || !this.root.isConnected || this.rows[2].length === this.bottomRow().length) return;
        this.rebuildBottomRow();
      });
      this.snd = {}; this.musicGame = 0;
    }
    // the app's shared DCS players (the music carries on into the stage select)
    dcs(game) { return this.app.sfx(game); }
    // the backdrop effect textures are this screen's own (the aura texture is shared per KIGL and stays)
    releaseTextures() { for(const model of this.fighterModels||[])model?.release();this.fighterModels=[]; for (const name of ['glow', 'hexes', 'beams', 'fog']) if (this.fx[name]) { this.gl.free(this.fx[name]); this.fx[name] = null; } }
    welcomeJoin() {
      const player=this.dcs(1);
      if(player)player.command(0x1529,'announcer');
      else this.app.sfxReady?.(1)?.then(player=>{if(this.root.isConnected&&this.side[1].active)player?.command(0x1529,'announcer');});
    }
    // one of the two games' select themes, chosen at random, from the moment the screen opens (the splash's
    // press has already allowed audio)
    // music: the user's audio/MX_Select.ogg by default (app.menuMusic 'custom'); Options > Music cycles to the two
    // games' select themes. Falls back to a random original theme when MX_Select.ogg is missing.
    music() {
      if (this.musicGame) return;
      if (!this.classicGame) this.app.preloadCustom?.('SelectEnd');   // the sting for when this music ends (main.js selectMusicEnd)
      if (this.app.menuMusic) { this.musicGame = this.app.menuMusic; this.updateMusicHint(); return; }      // already playing (back from the stage select)
      // Versus Mode: Classic opens on that game's own select theme; the Character Select Theme option (custom by
      // default) is Ultimate's
      const g = this.themeGame = this.themeGame || this.classicGame || ((this.app.selectTheme||'custom')==='custom'&&this.app.selectMissing?(Math.random()<.5?1:2):(this.app.selectTheme||'custom'));
      if (g === 'custom' || g === '2013' || g === 'file') {   // 'file': UI Music's custom select theme (main.js uiAudio 'select')
        const missing = () => { if(g==='custom')this.app.selectMissing=true; if (this.themeGame === g) { this.themeGame = g==='2013'?(Math.random()<.5?1:2):0; this.musicGame = this.app.menuMusic = 0; } this.updateMusicHint(); };
        if (this.app.playCustom(g==='2013'?'Select2013':g==='file'?'User:select':'Select', missing)) { this.musicGame = this.app.menuMusic = g; this.updateMusicHint(); } else missing();
        return;
      }
      const p = this.dcs(g); if (!p) return;
      p.command(MUSIC[g]); this.musicGame = this.app.menuMusic = g; this.updateMusicHint();
    }
    nextMusic() {
      const order = this.app.selectMissing ? ['2013',1,2] : ['custom','2013',1,2], now = this.musicGame || this.themeGame;
      this.app.sfxStop(); this.themeGame = order[(order.indexOf(now) + 1) % order.length]; if (!this.classicGame) this.app.setSelectTheme?.(this.themeGame); this.musicGame = this.app.menuMusic = 0; this.music(); this.updateMusicHint();
    }
    // The Announcer: one of the games' own "ULTRA" calls per press, and nothing else (no fighter, no colours, no fight)
    announcerCall() {
      const c = globalThis.KIAnnouncerSecret?.clip(); if (!c) return;
      const player = this.dcs(c.game);
      if (player) player.command(c.id, 'announcer');
      else this.app.sfxReady?.(c.game)?.then(p => { if (this.root.isConnected) p?.command(c.id, 'announcer'); });
    }
    // Held Select on KI1 Spinal long enough: saved, a black WELCOME screen, then his slot appears in the bottom row
    announcerWelcome() {
      const secret = globalThis.KIAnnouncerSecret; secret.unlock(this.app.metaProfile);
      const w = this.welcome = { until: this.t + 210, el: el('div', 'sel-welcome', this.app.ui, 'WELCOME') };
      w.el.setAttribute('role', 'alert');
      Object.assign(w.el.style, { position: 'absolute', inset: '0', zIndex: '200', background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: '#fff', font: '900 180px Impact, "Arial Black", sans-serif', letterSpacing: '24px', opacity: '0', transition: 'opacity .6s' });
      requestAnimationFrame(() => { if (w.el.isConnected) w.el.style.opacity = '1'; });
      globalThis.KINarrator?.say?.(['Welcome. The Announcer has joined the character select.']);
    }
    welcomeStep() {
      const w = this.welcome; if (this.t < w.until) return;
      this.welcome = null; w.el.remove(); this.rebuildBottomRow(); this.announcerCall();
    }
    rebuildBottomRow() { this.rows[2] = this.bottomRow(); this.grid.replaceChildren(); this.buildGrid(); this.refresh(); }
    nameCall(ch) { if(ch.nameCall)return this.packCall(ch.nameCall);if(ch.standalone||ch.announcer)return;const n = NAMECALL[ch.game][ch.type], p = n && this.dcs(ch.game); if (p) p.command(n, 'announcer'); }
    // An imported fighter's own call, a sound file in its pack, through the announcer's volume.
    async packCall(url) {
      const player = this.dcs(2) || await this.app.sfxReady?.(2), ctx = player?.ctx;
      if (!ctx) return;
      try {
        const calls = this.packCalls ||= new Map();
        if (!calls.has(url)) calls.set(url, fetch(encodeURI(url)).then(r => { if (!r.ok) throw Error('HTTP ' + r.status); return r.arrayBuffer(); }).then(data => ctx.decodeAudioData(data)));
        const buffer = await calls.get(url);
        if (!this.root?.isConnected) return;
        const source = ctx.createBufferSource(); source.buffer = buffer; source.connect(player.bus.announcer); source.onended = () => source.disconnect(); source.start();
      } catch (error) { this.packCalls.delete(url); console.warn('Announcer call unavailable:', url, error); }
    }


    // ---- DOM ----
    build() {
      const ui = this.app.ui; ui.innerHTML = '';
      this.root = el('div', 'sel', ui);
      el('div', 'sel-title', this.root, 'Select Your Fighter');
      // Online Matches › Rift Invasion (js/netplay/rift.js): whose rift this fighter steps into
      const rift = this.app.riftInvade;
      if (rift) {
        const tr = text => globalThis.KILang?.t ? KILang.t(text) : text, b = el('div', 'sel-rift', this.root);
        el('div', 'tag', b).textContent = tr('Rift Invasion');
        el('div', 'who', b).textContent = [rift.name || tr('A player'), rift.shard ? tr('Rift Shard') + ' ' + rift.shard : '', globalThis.KIUltimateLadder?.LEVELS?.[rift.level] || '', rift.rung ? tr('Fight') + ' ' + rift.rung : ''].filter(Boolean).join(' · ');
        el('div', 'how', b).textContent = tr(rift.open === false ? 'Choose your fighter to queue. You step through as soon as their rift opens.' : rift.shard ? 'Choose your fighter. Beat them to take their Rift Shard. You step through at their next VS screen.' : 'Choose your fighter. You step through at their next VS screen.');
      }
      this.name = [el('div', 'sel-name p1', this.root), el('div', 'sel-name p2', this.root)];
      this.sub = [el('div', 'sel-sub p1', this.root), el('div', 'sel-sub p2', this.root)];
      const paletteSlots=Math.max(NCOL,globalThis.KICustomization?.CUSTOM??0,...KIRoster.cast.map(colorCount));
      this.colEl = [0, 1].map((i) => { const d = el('div', 'sel-colors p' + (i + 1), this.root); for (let c = 0; c < paletteSlots; c++) el('div', 'opt', d); el('small','skin-choice',d);
        // LB + RB saves the highlighted colour as this fighter's default (saveDefault); the dot marks the saved one
        if (!this.net && globalThis.KIPreferredColors) el('small','pref-hint',d).innerHTML='<span>Select a color and press</span> '+KIInput.prompt('lb','inline')+' + '+KIInput.prompt('rb','inline')+' <span>to set it as default</span>';
        return d; });
      this.join = el('div', 'sel-join', this.root);
      KIMenu.promptCopy(this.join, 'Player 2: Press Start', 1);
      this.random = el('div', 'sel-random', this.root, '<div class="rim"></div><div class="in">?</div>');
      this.grid = el('div', 'grid', this.root); this.buildGrid();
      // mouse: a hex, colour or the random hex moves the steered cursor there and confirms; the A / B buttons below are the pad's
      this.random.addEventListener('click', () => { this.mouse = { cur: { r: -1, c: 0 }, bits: OK }; });
      this.colEl.forEach(d => [...d.querySelectorAll('.opt')].forEach((o, c) => o.addEventListener('click', () => { this.mouse = { color: c, bits: OK }; })));
      // Select / Back on the app's own layer (this.root is drawn at 3/4 scale), bottom right like every other menu
      KIMenu.footer(ui, [{ key: 'a', label: 'Select', act: () => { this.mouse = { bits: OK }; } }, { key: 'b', label: 'Back', act: () => { this.mouse = { bits: BACK }; } }]);
      // every extra setting (CPU difficulty, texture pack, music) sits behind one Options button on Xbox Y
      this.optionsHint = el('button', 'sel-options', this.root); this.optionsHint.type = 'button';
      this.optionsHint.onclick = () => this.openOptions(); this.updateOptionsHint();
      this.costumesHint = el('button', 'sel-costumes', this.root); this.costumesHint.type = 'button'; this.costumesHint.hidden = !!this.classicGame || !globalThis.KIHolidayCosmetics;
      this.costumesHint.onclick = () => this.toggleCostumes(); this.updateCostumesHint();
      this.refresh();
    }
    customOffset(index) { return index % 2 ? -(index + 1) / 2 : index / 2; }
    customRow() {
      return this.classicGame ? [] : this.cast.filter(ch => ch.row === 2).sort((a,b) => this.customOffset(a.col)-this.customOffset(b.col));
    }
    // the bottom row: custom fighters, then the Announcer once unlocked (not in Classic or online rooms)
    bottomRow() {
      const secret = globalThis.KIAnnouncerSecret, row = this.customRow();
      return !this.classicGame && !this.app.netplay && secret?.unlocked(this.app.metaProfile) ? [...row, secret.character()] : row;
    }
    buildGrid() {
      const grid = this.grid; this.hexEl = [[], [], []];
      const rowX = (r, n) => (1920 - ((n - 1) * HEX_DX + 132)) / 2 + (r === 1 ? HEX_DX / 2 : 0) - (r === 0 ? HEX_DX / 4 : 0);
      KIRoster.rows.forEach((row, r) => {
        const n = this.rows[r].length; if (!n) return;
        const x0 = r === 2 ? 894 + this.customOffset(this.rows[2][0].col) * HEX_DX : rowX(r, n), y = GRID_TOP + r * ROW_DY;
        const tag = el('div', 'rowtag', grid, r < 2 ? row.title + '<small>' + (r ? 'KI2 v1.4' : 'KI1 v1.5') + '</small>' : '');
        tag.style.left = (x0 - 222) + 'px'; tag.style.top = (y + 26) + 'px';
        for (let c = 0; c < n; c++) {
          const ch = this.rows[r]?.[c] || null;
          const h = el('div', 'hex' + (ch?.announcer ? ' announcer' : '') + (ch ? (ch.boss ? ' boss' + (this.bossLocked(ch) ? ' boss-locked' : '') : '') : ' locked'), grid, '<div class="rim"></div><div class="in"></div>');
          if(this.classicGame&&ch&&(ch.game!==this.classicGame||ch.ultimateOnly)){h.classList.add('locked');h.setAttribute('aria-disabled','true');h.style.opacity='.2';}
          h.style.left = (x0 + c * HEX_DX) + 'px'; h.style.top = y + 'px';
          const inn = h.lastChild;
          if (ch) { new Image().src = ch.portraitUrl;
            inn.style.backgroundImage = 'url("' + ch.portraitUrl + '")'; inn.style.backgroundSize = ch.announcer ? 'cover' : '122%'; inn.style.backgroundPosition = ch.announcer ? 'center 42%' : 'center 38%'; }
          else inn.textContent = '?';
          h.addEventListener('click', () => { if (ch && !h.classList.contains('locked')) this.mouse = { cur: { r, c }, bits: OK }; });
          this.hexEl[r].push(h);
        }
      });
      if (this.hexEl[2].length <= ROW_FITS) return;
      this.rowFirst ??= Math.floor((this.hexEl[2].length - ROW_SHOWS) / 2);
      this.rowArrows = [-1, 1].map(way => {
        const b = el('button', 'row-turn', grid, way < 0 ? '\u2039' : '\u203A'); b.type = 'button'; b.setAttribute('aria-label', way < 0 ? 'Previous' : 'Next');
        Object.assign(b.style, { position: 'absolute', left: (way < 0 ? 112 : 1748) + 'px', top: GRID_TOP + 2 * ROW_DY + 'px', width: '60px', height: '102px', padding: '0', border: '0',
          background: 'none', color: '#cfc4dd', font: '900 84px/84px "Segoe UI", sans-serif', pointerEvents: 'auto', cursor: 'pointer' });
        b.onclick = () => { this.rowTurned = true; this.rowFirst += way * (ROW_SHOWS - 1); this.slideBottomRow(); };
        return b;
      });
    }
    // More custom fighters than the screen is wide: the row shows some of them and slides along with the cursor that moved
    // last. Its arrows turn it for the mouse, until a cursor moves again.
    slideBottomRow() {
      const row = this.hexEl[2]; if (row.length <= ROW_FITS) return;
      if (!this.rowTurned) for (const s of [...this.side].sort((a, b) => (a === this.rowMover) - (b === this.rowMover)))
        if (s.cur.r === 2) this.rowFirst = Math.max(s.cur.c - ROW_SHOWS + 1, Math.min(s.cur.c, this.rowFirst));
      const last = row.length - ROW_SHOWS, first = this.rowFirst = Math.max(0, Math.min(last, this.rowFirst));
      row.forEach((h, c) => { h.style.left = 894 + (c - first - (ROW_SHOWS - 1) / 2) * HEX_DX + 'px'; h.hidden = c < first || c >= first + ROW_SHOWS; });
      this.rowArrows.forEach((b, i) => { b.disabled = first === (i ? last : 0); b.style.opacity = b.disabled ? '.2' : '1'; });
    }
    musicLabel() { const m = this.musicGame || this.themeGame; return m === 'custom' ? 'Custom · MX_Select.ogg' : m==='2013'?'KI 2013 character select': m ? 'KI' + m + ' select theme' : '…'; }
    updateOptionsHint() {
      if (!this.optionsHint) return;
      this.optionsHint.innerHTML = 'Press ' + badge('Y') + ' for options. <small>' + (this.app.riftInvade ? '' : (this.solo ? (this.app.ultimateLadderMode==='survival'?KIUltimateLadder.SURVIVAL_LEVELS[this.app.arcadeProfile.ultimate().survivalStart]:KIUltimateLadder.LEVELS[this.app.arcadeProfile.ultimate().difficulty]) : this.levels[this.cpuDifficulty]) + ' · ') + KIArtSources.label[this.app.artSource()] + ' · ' + this.musicLabel() + (this.watchable() && this.app.cpuVsCpu ? ' · CPU vs CPU' : '') + '</small>';
    }
    updateCostumesHint() {
      if (!this.costumesHint) return;
      this.costumesHint.hidden = !!this.classicGame || !globalThis.KIHolidayCosmetics?.enabled();
      this.costumesHint.innerHTML = 'Press ' + badge('X') + ' for costumes. <small>Holiday costumes · ' + (this.holidayCosmetics ? 'On' : 'Off') + '</small>';
    }
    toggleCostumes() {
      if (!globalThis.KIHolidayCosmetics?.enabled() || this.classicGame) return;
      this.holidayCosmetics = !this.holidayCosmetics; KIHolidayCosmetics.setEnabled(this.holidayCosmetics);
      const player = this.dcs(2); if (player) player.command(0x097D); this.updateCostumesHint();
    }
    updateDifficultyHint() { this.updateOptionsHint(); }
    updateTextureHint() { this.updateOptionsHint(); }
    updateMusicHint() { this.updateOptionsHint(); this.optionsMenu?.paint?.(); }
    // Options: CPU difficulty and texture pack open their own menus (returning here), music cycles in place
    watchable() { return !this.solo && this.app.mode === 'versus' && this.app.versusEngine !== 'classic' && !this.app.netplay; }
    openOptions() {
      if (this.optionsMenu || this.difficultyMenu || this.textureMenu) return;
      const close = () => { this.optionsMenu.close(); this.optionsMenu = null; };
      const sub = open => () => { const at = this.optionsMenu.i; close(); this.backToOptions = at; open(); };
      this.optionsMenu = new KIMenu(this.root, 'Options', [
        ...(this.solo ? [] : [{label: () => 'CPU difficulty · ' + this.levels[this.cpuDifficulty], act: sub(() => this.openDifficulty())}]),   // the Ultimate Ladder sets it in its own menu
        // CPU vs CPU: both fighters played by the CPU (Ultimate Versus only: Classic Versus runs the arcade board, which has no such mode)
        ...(this.watchable() ? [{label: () => 'Player 1 · ' + (this.app.cpuVsCpu ? 'CPU (watch CPU vs CPU)' : 'Human'), act: () => { this.app.cpuVsCpu = !this.app.cpuVsCpu; this.optionsMenu?.paint(); this.updateOptionsHint(); }}] : []),
        {label: () => 'Texture pack · ' + (this.app.art1x ? 'Original' : '4X Upscale'), act: sub(() => this.openTextures())},
        {label: () => 'Music · ' + this.musicLabel(), act: () => { this.nextMusic(); this.optionsMenu?.paint(); }},
        {label: 'Done', act: close},
      ], {onCancel: close, cls: 'sel-options-menu'});
      if (this.backToOptions !== undefined) { this.optionsMenu.i = this.backToOptions; this.optionsMenu.paint(); this.backToOptions = undefined; }
      el('p', 'difficulty-controls', this.optionsMenu.el.querySelector('.mbox'), '↑ / ↓ select &nbsp; ' + badge('A') + ' choose &nbsp; ' + badge('B') + ' close');
    }
    openTextures() {
      if (this.textureMenu || this.difficultyMenu) return;
      const close = () => { this.textureMenu.close(); this.textureMenu = null; if (this.backToOptions !== undefined) this.openOptions(); };
      const pack = kind => { this.app.setArtSource(kind); this.updateTextureHint(); close(); };
      const names = ['Off', 'Smooth', 'Soft', 'Edge Smooth'], source = this.app.artSource();
      const items = [
        {label: 'Direct Stream' + (source === 'stream' ? ' · Selected' : ''), act: () => pack('stream'), desc: KIArtSources.desc.stream},
        {label: 'Original Art' + (source === 'png' ? ' · Selected' : ''), act: () => pack('png'), desc: KIArtSources.desc.png},
        {label: 'Custom Art / Upscales' + (this.app.has4x?.() === false ? ' · Not installed' : source === 'custom' ? ' · Selected' : ''), act: () => pack('custom'), desc: KIArtSources.desc.custom},
        {label: '', act: () => { this.app.setFilter((this.gl.filter + 1) % names.length); repaint(); }},
        {label: '', act: () => { const values = this.app.renderScales || [1, 1.5, 2]; this.app.setRenderScale(values[(values.indexOf(this.app.renderScale) + 1) % values.length]); repaint(); }},
        {label: 'Done', act: close},
      ];
      const repaint = () => {
        this.textureMenu.rows[3].textContent = 'Edge smoothing: ' + names[this.gl.filter];
        this.textureMenu.rows[4].textContent = 'Render resolution: ' + (this.app.renderScale === 1 ? 'Native' : this.app.renderScale + '×') + ' (' + this.gl.canvas.width + ' × ' + this.gl.canvas.height + ')';
      };
      this.textureMenu = new KIMenu(this.root, 'Texture Pack', items, {onCancel: close, cls: 'sel-texture-menu'});
      this.textureMenu.i = {stream: 0, png: 1, custom: 2}[source]; this.textureMenu.paint(); repaint();
      el('p', 'difficulty-controls', this.textureMenu.el.querySelector('.mbox'), 'Render scale supersamples sprites and presentation.<br>Arcade background detail remains at its source resolution.');
    }
    navigationSound() {
      // KI2 coin insertion command, captured from the original arcade board.
      const player = this.dcs(2); if (player) player.command(0x097D);
    }
    openDifficulty() {
      if (this.difficultyMenu || this.textureMenu) return;
      const close = () => { this.difficultyMenu.close(); this.difficultyMenu = null; if (this.backToOptions !== undefined) this.openOptions(); };
      this.difficultyMenu = new KIMenu(this.root, 'CPU Difficulty', this.levels.map((label, level) => ({
        label: label + (level === this.cpuDifficulty ? ' · Selected' : ''),
        act: () => {
          this.cpuDifficulty = this.app.cpuDifficulty = level;
          try { localStorage.setItem('ki.cpuDifficulty', String(level)); } catch (_) {}
          this.updateDifficultyHint(); close();
        },
      })), {onCancel: close, cls: 'sel-difficulty-menu'});
      this.difficultyMenu.i = this.cpuDifficulty; this.difficultyMenu.paint();
      el('p', 'difficulty-controls', this.difficultyMenu.el.querySelector('.mbox'), '↑ / ↓ select &nbsp; ' + badge('A') + ' confirm &nbsp; ' + badge('B') + ' cancel');
    }
    // Confirming a KI (2013) fighter with a controller: their fights use that game's layout (ui/input.js PAD_2013), which
    // the player is told here and can turn down. Arcade sticks keep their own buttons and a keyboard has no pad: not asked.
    askLayout(i, controller, confirm) {
      const s = this.side[i], ch = this.charAt(s.cur), input = this.app.input, pad = input.players?.()[controller];
      s.pad2013 = undefined;
      if (this.layoutMenu || KIRoster.gameTag(ch) !== 'KI3' || !pad || KIInput.fightStick(pad.id) || (i === 1 && !this.net && !s.active) || (i === 0 && this.watchable() && this.app.cpuVsCpu)) return false;
      const close = () => { this.layoutMenu.close(); this.layoutMenu = null; this.layoutPad = undefined; };
      const choose = own => () => { close(); s.pad2013 = !own; confirm(); this.refresh(); };
      const name = button => KIInput.promptLabel(button, i);
      this.layoutPad = controller;
      this.layoutMenu = new KIMenu(this.root, 'KI (2013) Controls', [
        {label: 'Use the modern controls', act: choose(false)},
        {label: 'Keep my own buttons', act: choose(true)},
      ], {onCancel: close, cls: 'sel-layout-menu', subtitle: 'KI (2013) fighters need the modern control scheme. It only lasts while you play as one of them.'});
      const list = el('dl', 'layout-2013', null);
      for (const [buttons, action] of [
        [name('x') + ' / ' + name('y') + ' / ' + name('rb'), 'Punches: quick, medium, fierce'],
        [name('a') + ' / ' + name('b') + ' / ' + name('rt'), 'Kicks: quick, medium, fierce'],
        [name('lb'), 'All three punches: shadow moves and Ultras'],
        [name('lt'), 'All three kicks: shadow moves and Ultras'],
        [name('x') + ' + ' + name('a'), 'Throw (also escapes a throw)'],
        [name('y') + ' + ' + name('b'), 'Counter breaker, or shadow counter while blocking'],
        [name('rb') + ' + ' + name('rt'), 'Instinct mode'],
        ['Right Stick', 'Combo breakers: down quick, sideways medium, up fierce'],
      ]) { const key = el('dt', '', list, buttons); if (buttons !== 'Right Stick') key.dataset.noI18n = ''; el('dd', '', list, action); }
      this.layoutMenu.el.querySelector('.mbox').insertBefore(list, this.layoutMenu.el.querySelector('.mi'));
      return true;
    }
    charAt(cur) { return cur.r === -1 ? null : (this.rows[cur.r] || [])[cur.c] || null; }
    // Eyedol / Gargos join Versus and Training once unlocked (workbook: Hard / Extra Hard ladder clear as the boss, or the cheat)
    bossLocked(ch) { if(this.classicGame&&ch&&(ch.game!==this.classicGame||ch.ultimateOnly))return true;return !!ch?.boss && !this.app.metaProfile?.has('boss:' + ch.game); }
    sideShowing(i) {
      return this.side[i].active || (i===1&&!this.solo&&!this.net&&(this.side[0].locked||this.team?.draftSide===1));
    }
    refresh() {
      this.slideBottomRow();
      for (const row of this.hexEl) for (const h of row) { h.classList.remove('cur1', 'cur2', 'picked1', 'picked2'); h.querySelectorAll('.tag').forEach(t => t.remove()); }
      this.random.classList.remove('cur1', 'cur2');
      this.side.forEach((s, i) => {
        const showing = this.sideShowing(i);
        if (!showing) { this.name[i].textContent = ''; this.sub[i].textContent = ''; return; }
        if (s.cur.r === -1) this.random.classList.add('cur' + (i + 1));
        else {
          const h = this.hexEl[s.cur.r][s.cur.c]; h.classList.add('cur' + (i + 1)); if (s.locked) h.classList.add('picked' + (i + 1));
          el('span', 'tag p' + (i + 1), h, i === 1 && !s.active ? 'CPU' : this.net ? (i === this.local ? 'YOU' : (i + 1) + 'P') : (i + 1) + 'P');
        }
        const ch = this.charAt(s.cur);
        this.name[i].textContent = ch ? ch.name.toUpperCase() : 'Random';
        if (ch?.announcer) { this.name[i].style.fontSize = '70px'; const face = el('img', 'sel-announcer-face', null); face.src = ch.portraitUrl; face.alt = '';
          Object.assign(face.style, { height: '1.15em', width: '1.15em', objectFit: 'cover', objectPosition: 'center 35%', borderRadius: '50%', verticalAlign: 'middle', marginRight: '.25em', border: '4px solid currentColor' });
          this.name[i].prepend(face); } else this.name[i].style.fontSize = '';
        this.sub[i].textContent = (this.net?.names[i] ? this.net.names[i] + ' · ' : '') + (this.bossLocked(ch) ? 'Locked' : ch?.announcer ? 'Secret · Killer Instinct announcer' : ch ? (ch.ultimateOnly ? KIRoster.gameTag(ch) : ch.game === 1 ? 'Killer Instinct' : 'Killer Instinct 2') : 'any fighter');
        if(ch?.boss&&!this.classicGame&&this.bossLocked(ch))el('span','boss-hint',this.sub[i]).textContent=' · '+KIMetaProfile.bossHint(ch.game);
        if(ch&&s.stage&&colorCount(ch)>1&&!this.bossLocked(ch)){const b=el('b',this.empowered(i)?'empowered':'',this.sub[i]);b.textContent=' · '+(s.label||KIRoster.colorName(ch,ch.model?.paletteNames?this.modelColor(i):s.color));}
      });
      this.side.forEach((s, i) => {
        const d = this.colEl[i], ch=this.charAt(s.cur), banks=ch?this.banks(i):[], bank=banks[s.bank||0];
        d.classList.toggle('open', s.stage === 1&&!!ch&&banks.reduce((n,b)=>n+b.entries.filter(e=>!e.locked).length,0)>1);
        const custom=bank?.name==='Custom Colors',columns=custom?Math.max(1,Math.ceil(bank.entries.length/6)):1;
        d.classList.toggle('multi',columns>1);d.style.setProperty('--color-columns',columns);
        [...d.querySelectorAll('.opt')].forEach((o,c)=>{
          o.style.gridColumn=columns>1?String(i===0?Math.floor(c/6)+1:columns-Math.floor(c/6)):'';
          o.style.gridRow=columns>1?String(c%6+1):'';
          const e=bank?.entries[c];
          o.classList.toggle('on',!!e&&c===s.slot);o.hidden=!e;
          o.classList.toggle('locked',!!e?.locked);
          o.classList.toggle('empowered',!!e?.shadow&&c===s.slot&&this.empowered(i));
          o.classList.toggle('pref',!!ch&&!!globalThis.KIPreferredColors?.matches(ch.id,bank?.name,e));
          o.textContent=e?e.label+(e.empty?' · Empty':e.locked?' · Locked':''):'';
        });
        // the bank's name, with the arrows when there is another bank to go to
        const many=banks.filter(b=>this.usable(b)).length>1;
        d.querySelector('.skin-choice').hidden=!bank||banks.length<2;d.querySelector('.skin-choice').textContent=many?'◀  '+bank.name+'  ▶':bank?.name||'';
      });
      if(this.net){this.join.textContent=this.net.ended?'Your opponent left the room':'Waiting for your opponent to join';this.join.style.display=this.net.peer&&!this.net.ended?'none':'';}
      else this.join.style.display = this.solo || this.side[1].active || this.side[0].locked ? 'none' : '';
    }
    // Colour banks (KICustomization.banks): left / right picks the bank (Default Colors, Silver · Gold · Shadow, Custom
    // Colors), up / down the colour in it. Locked and empty entries show greyed out and are skipped. A side keeps
    // s.bank / s.slot; entry() copies the chosen entry's colour, Shadow effect and swaps to s.color / s.skin / s.recolor.
    banks(i){const ch=this.charAt(this.side[i].cur);return ch?KICustomization.banks(ch,this.app.metaProfile,{classic:!!this.classicGame}):[{name:'',entries:[]}];}
    usable(bank){return bank?.entries.some(e=>!e.locked);}
    entry(i){const s=this.side[i],banks=this.banks(i),bank=banks[s.bank]||banks[0],e=bank.entries[s.slot]||bank.entries[0];if(!e)return;
      s.color=e.color;s.skin=e.skin||null;s.recolor=e.rules||null;s.label=e.label;s.shadowSkin=!!e.shadow;}
    // Shadow Empowered (after defeating hidden Spinal, or Developer > Shadow Empowered): Select on a Shadow skin plays the
    // fighter as the Ultimate Ladder's shadow boss (pick.empowered: the bubbling shadow bar, shadow projectiles and the
    // health siphon). Offline only: never in online rooms or Classic.
    empowerable(i){return !this.net&&!this.classicGame&&!!this.side[i].shadowSkin&&!!globalThis.KIShadowEmpowered?.open(this.app.metaProfile);}
    empowered(i){return this.empowerable(i)&&!!this.side[i].empowered;}
    // KI1 clip $1422 turning it on, $1421 turning it off
    empowerSound(on){const id=on?0x1422:0x1421,p=this.dcs(1);if(p)p.command(id);else this.app.sfxReady?.(1)?.then(q=>{if(this.root?.isConnected)q?.command(id);});}
    // the fighter was just chosen: its default colour in Default Colors
    // (or the player's saved default outfit for this fighter, preferred-colors.js, when it is still unlocked)
    startColors(i){const s=this.side[i],banks=this.banks(i),fighter=this.charAt(s.cur),want=fighter?.defaultColor||0;s.bank=0;s.empowered=false;
      const pref=globalThis.KIPreferredColors?.get(fighter?.id);if(pref){const b=banks.findIndex(x=>x.name===pref.bank),k=b<0?-1:banks[b].entries.findIndex(e=>!e.locked&&!e.empty&&KIPreferredColors.matches(fighter.id,banks[b].name,e));if(k>=0){s.bank=b;s.slot=k;this.entry(i);return;}}
      const k=banks[0].entries.findIndex(e=>e.color===want&&!e.locked);s.slot=k>=0?k:Math.max(0,banks[0].entries.findIndex(e=>!e.locked));this.entry(i);}
    // LB + RB on the colour list: this colour becomes the fighter's default (again on the default clears it)
    saveDefault(i){const s=this.side[i],ch=this.charAt(s.cur),bank=this.banks(i)[s.bank||0],e=bank?.entries[s.slot],P=globalThis.KIPreferredColors;if(!P||!ch||!e||e.locked||e.empty)return false;
      const was=P.matches(ch.id,bank.name,e);if(was)P.clear(ch.id);else P.set(ch.id,{bank:bank.name,label:e.label,color:e.color,skin:e.skin||null,rules:e.rules||null});
      this.app.playEffect?.(was?'card1':'card4');const o=this.colEl[i].querySelectorAll('.opt')[s.slot];o?.classList.remove('pref-set');void o?.offsetWidth;if(!was)o?.classList.add('pref-set');return true;}
    moveColor(i,delta){const s=this.side[i],list=this.banks(i)[s.bank]?.entries||[];if(!this.usable({entries:list}))return false;
      const custom=this.banks(i)[s.bank]?.name==='Custom Colors'&&list.length>6;
      const start=custom?Math.floor(s.slot/6)*6:0,count=custom?Math.min(6,list.length-start):list.length;
      if(!list.slice(start,start+count).some(e=>!e.locked))return false;
      do{s.slot=start+(s.slot-start+delta+count)%count;}while(list[s.slot].locked);this.entry(i);return true;}
    moveBank(i,delta){const s=this.side[i],banks=this.banks(i),bank=banks[s.bank];
      if(bank?.name==='Custom Colors'&&bank.entries.length>6){
       const column=Math.floor(s.slot/6)+(i===0?delta:-delta);
       if(column>=0&&column*6<bank.entries.length){
        const start=column*6,list=bank.entries.slice(start,start+6);
        const row=Math.min(s.slot%6,list.length-1),target=list[row].locked?list.findIndex(e=>!e.locked):row;
        if(target<0)return false;
        s.slot=start+target;this.entry(i);return true;
       }
      }
      if(banks.filter(b=>this.usable(b)).length<2)return false;
      do{s.bank=(s.bank+delta+banks.length)%banks.length;}while(!this.usable(banks[s.bank]));
      const list=banks[s.bank].entries;if(!list[s.slot]||list[s.slot].locked)s.slot=list.findIndex(e=>!e.locked);this.entry(i);return true;}
    shownColor(i) {
      const s = this.side[i], f = this.charAt(s.cur); let c = s.stage ? s.color : (globalThis.KIPreferredColors?.color(f) ?? (f?.defaultColor || 0));
      if (i === 1) {       // the same fighter and colour on both sides: P2 gets the next colour
        const o = this.side[0], a = this.charAt(o.cur), b = this.charAt(s.cur);
        if (a && b && a.id === b.id && c === this.shownColor(0)) c = (c + 1) % 6;
      }
      return KIRoster.colorBase(this.charAt(s.cur),c);
    }
    // The 3D model's colour (character.model.colors): Santa Jago's Silver / Gold are his outfit colours 7 / 8 (model index 6 / 7),
    // while his sprite costume (shownColor, the art's fighters_c1..c6 folders and palettes) stays Color 1.
    modelColor(i) {
      const s = this.side[i], ch = this.charAt(s.cur), c = this.shownColor(i);
      if(ch?.model?.paletteNames){
        const c=s.stage?s.color:0,o=this.side[0],count=ch.model.colors?.length||1;
        // the same fighter in the same color on both sides: P2 gets the next one
        return i===1&&count>1&&this.charAt(o.cur)?.id===ch.id&&c===this.modelColor(0)?(c+1)%count:c;
      }
      if (!ownColors(ch) || !s.stage || (s.color !== 6 && s.color !== 7)) return c;
      if (i === 1) { const o = this.side[0]; if (this.charAt(o.cur)?.id === ch.id && this.modelColor(0) === s.color) return c; }   // same fighter and colour: P2's next colour
      return s.color;
    }

    // ---- input ----
    step(pads) {
      if (this.welcome) { this.t++; this.welcomeStep(); this.side[0].prev = pads[0]; this.side[1].prev = pads[1]; return; }   // the WELCOME screen takes no input
      // Consume modal input before fighter selection and P2 joining.
      if (this.difficultyMenu || this.textureMenu || this.optionsMenu || this.layoutMenu) {
        (this.difficultyMenu || this.textureMenu || this.optionsMenu || this.layoutMenu).step(this.layoutMenu ? pads.map((pad, i) => i === this.layoutPad ? pad : 0) : pads);
        this.side[0].prev = pads[0]; this.side[1].prev = pads[1];
        return;
      }
      if ((pads[0] & ~this.side[0].prev & DIFFICULTY) || (pads[1] & ~this.side[1].prev & DIFFICULTY)) {
        this.openOptions(); this.side[0].prev = pads[0]; this.side[1].prev = pads[1];
        return;
      }
      if ((pads[0] & ~this.side[0].prev & COSTUMES) || (pads[1] & ~this.side[1].prev & COSTUMES)) this.toggleCostumes();
      // a mouse action (hex / colour / random / footer button) steers whichever cursor P1 steers and presses for one frame
      if (this.mouse) {
        const m = this.mouse, s = this.team ? this.side[this.team.draftSide] : this.net ? this.side[this.local] : this.side[0].locked && !this.side[1].active ? this.side[1] : this.side[0]; this.mouse = null;
        let bits = m.bits;
        if (m.cur) { if (s.stage === 0 && !s.locked) { s.cur = { ...m.cur }; this.refresh(); } else bits = 0; }
        if (m.color !== undefined) { const i=this.side.indexOf(s),e=this.banks(i)[s.bank||0]?.entries[m.color]; if (s.stage === 1&&e&&!e.locked) { s.slot = m.color; this.entry(i); this.refresh(); } else bits = 0; }
        if(this.team&&!this.net&&this.team.draftSide===1&&this.side[1].active)pads=[pads[0],pads[1]|bits];
        else pads = [pads[0] | bits, pads[1]];
        if (this.net) pads = [pads[0], pads[1]];
      }
      this.t++;
      this.music();
      const voice=this.dcs(1);if(voice&&!this.welcomeWarm){this.welcomeWarm=true;voice.load?.('1529');}
      const sound = this.dcs(2);
      if (sound && sound.load && !this.navSoundWarm) { this.navSoundWarm = true; sound.load('097d'); }
      const p1 = pads[0], p2 = pads[1];
      if(this.net)return this.netStep(p1);
      if((p1&~this.side[0].prev&BACK)&&!this.side[0].stage&&(!this.team||this.team.draftSide===0)){const rift=!!this.app.riftInvade;this.app.toMainMenu();if(rift)globalThis.KIRift?.openInvadeMenu(this.app.screen);return;}   // a rift invader goes back to the list of open rifts
      const p2Press=p2&~this.side[1].prev;
      const draftJoin=this.team?.draftSide===1&&p2Press&(B.Up|B.Down|B.Left|B.Right|B.B);
      if (!this.solo && !this.side[1].active && (p2Press&B.Start||draftJoin)) {
        const side=this.side[1];side.active=true;delete side.cpu;
        if(this.team){
          for(const pick of this.team.teams[1])pick.cpu=false;
          side.prev|=p2&B.Start;
        }else{side.prev=p2;side.locked=false;side.stage=0;}
        // Joining takes over the CPU cursor, including during its confirmation
        // countdown. Consume Start so the join does not also confirm a fighter.
        this.vsAt=0;this.vsEl?.remove();this.vsEl=null;this.refresh();this.welcomeJoin();
      }
      // who steers which cursor: P1 steers P2's (the CPU) once P1 is locked and P2 never joined
      const ctl = [p1, this.side[1].active ? p2 : (this.side[0].locked||this.team?.draftSide===1 ? p1 : 0)];
      if(this.team)ctl[this.team.draftSide^1]=0;
      const prevs = [this.side[0].prev, this.side[1].active ? this.side[1].prev : this.side[0].prev];
      if (this.secretHold?.armed) {   // the Announcer secret: Select held on KI1 Spinal (grid cursor), 13 seconds unbroken
        const spinal = globalThis.KIAnnouncerSecret.SPINAL;
        const holding = [0, 1].some(i => { const s = this.side[i]; return (i === 0 || this.side[1].active || this.side[0].locked) && s.stage === 0 && !s.locked && !!(ctl[i] & B.Select) && this.charAt(s.cur)?.id === spinal; });
        if (this.secretHold.step(holding) === 'unlock') { this.announcerWelcome(); this.side[0].prev = p1; this.side[1].prev = p2; return; }
      }
      for (let i = 0; i < 2; i++) {
        const s = this.side[i], w = ctl[i], nw = w & ~prevs[i];
        const back = (x) => { x.stage--; x.locked = x.stage === 2; this.refresh(); };
        // P1 locked and steering the CPU's cursor: Back on the CPU's grid returns to P1's colour list
        if (i === 0 && this.side[0].locked && !this.side[1].active) { if ((nw & BACK) && this.side[1].stage === 0) back(s); continue; }
        if (s.locked) { if (nw & BACK) back(s); continue; }
        if (!(i === 0 || this.side[1].active || this.side[0].locked || this.team?.draftSide===1)) continue;
        if (s.stage === 1) {                                     // colour list
          let ch = false;
          // up / down: the colour in the bank; left / right: the bank (Classic: the arcade's six colours only, one bank)
          if (nw & B.Up) ch = this.moveColor(i,-1) || ch;
          if (nw & B.Down) ch = this.moveColor(i,1) || ch;
          if (nw & B.Left) ch = this.moveBank(i,-1) || ch;
          if (nw & B.Right) ch = this.moveBank(i,1) || ch;
          if ((w & B.R) && (w & B.L) && (nw & (B.R | B.L))) ch = this.saveDefault(i) || ch;   // LB + RB (L1 + R1): pad LB is the R role, RB the L role
          if ((nw & B.Select) && this.empowerable(i)) { s.empowered = !s.empowered; this.empowerSound(s.empowered); ch = true; }
          if ((nw & OK) && this.askLayout(i, i, () => { s.stage = 2; s.locked = true; })) { this.side[0].prev = p1; this.side[1].prev = p2; return; }
          if (nw & OK) { s.stage = 2; s.locked = true; if (i === 1 && !this.side[1].active) s.cpu = true; ch = true; }
          else if (nw & BACK) { s.stage = 0; s.skin = s.recolor = s.label = null; s.empowered = false; ch = true; }   // the slot belongs to this fighter
          if (ch) this.refresh();
          continue;
        }
        let moved = false;
        if (nw & B.Left) { this.move(s, -1, 0); moved = true; }
        if (nw & B.Right) { this.move(s, 1, 0); moved = true; }
        if (nw & B.Up) { this.move(s, 0, -1); moved = true; }
        if (nw & B.Down) { this.move(s, 0, 1); moved = true; }
        if (nw & OK) {
          // Random never lands on a locked boss; a locked boss cannot be picked (meta-profile.js 'boss:<game>')
          if (s.cur.r === -1) { do { s.cur = { r: this.classicGame?this.classicGame-1:(Math.random()<.5?0:1), c: 0 }; s.cur.c = Math.floor(Math.random() * this.rows[s.cur.r].length); } while (this.bossLocked(this.charAt(s.cur))); }
          if (this.charAt(s.cur)?.announcer) { this.announcerCall(); continue; }   // he only says ULTRA: no colours, no fight
          if (this.bossLocked(this.charAt(s.cur))) continue;
          s.stage = 1; this.startColors(i); moved = true; this.nameCall(this.charAt(s.cur));
        }
        if (moved) this.refresh();
      }
      this.warmPicks();
      this.side[0].prev = p1; this.side[1].prev = p2;
      if(this.team){
        const side=this.team.draftSide;
        if(this.side[side].locked)this.commitTeamPick(side);
        return;
      }
      if (this.solo && this.side[0].locked && this.app.onPicked) {   // the ladder picks its own opponents
        const s = this.side[0];
        this.app.onPicked([{ char: this.charAt(s.cur), color: this.shownColor(0), modelColor: this.modelColor(0), finish: KIRoster.colorFinish(this.charAt(s.cur),s.color), skin: s.skin || null, recolor: s.recolor || null, empowered: this.empowered(0), pad2013: s.pad2013, cpu: false, difficulty: this.cpuDifficulty }]);
        return;
      }
      if (this.side[0].locked && this.side[1].locked && !this.vsAt) this.vsAt = this.t;
      if (this.vsAt && !(this.side[0].locked && this.side[1].locked)) this.vsAt = 0;
      if (this.vsAt) this.showVs();
      if (this.vsAt && this.t - this.vsAt > 150 && this.app.onPicked) {
        const pick = (i) => ({ char: this.charAt(this.side[i].cur), color: this.shownColor(i),modelColor:this.modelColor(i),finish:this.classicGame?null:KIRoster.colorFinish(this.charAt(this.side[i].cur),this.side[i].color),skin:this.classicGame?null:this.side[i].skin||null,recolor:this.classicGame?null:this.side[i].recolor||null,empowered:this.empowered(i), pad2013: this.side[i].pad2013, cpu: (this.watchable() && !!this.app.cpuVsCpu) || (i === 1 && !this.side[1].active), difficulty: this.cpuDifficulty });
        const res = [pick(0), pick(1)]; this.vsAt = 0; if (this.vsEl) { this.vsEl.remove(); this.vsEl = null; }
        this.app.onPicked(res);
      }
    }
    // A chosen fighter (colour list or locked) starts loading its fight art in the background (fighter-warm.js).
    // Waits a moment after each colour change so scrolling the list does not start a load per colour.
    warmPicks() {
      const W = globalThis.KIFighterWarm; if (!W) return;
      for (let i = 0; i < 2; i++) {
        const s = this.side[i], ch = s.stage >= 1 ? this.charAt(s.cur) : null, key = ch ? ch.id + ':' + this.shownColor(i) : null;
        if (!key) { if (s.warmKey) { s.warmKey = s.warmed = null; W.release(i); } continue; }
        if (key !== s.warmKey) { s.warmKey = key; s.warmAt = this.t + 12; }
        if (this.t >= s.warmAt && s.warmed !== key) { s.warmed = key; W.warm(this.app, i, ch, this.shownColor(i)); }
      }
      // Versus: the stage select opens on the second fighter's home stage; its (often heavy) preview loads now too
      const second = this.side[1];
      if (second.warmed && this.t >= second.warmAt) globalThis.KIStagePreviewWarm?.warm(this.app, this.side.map(x => ({ char: x.stage >= 1 ? this.charAt(x.cur) : null })));
    }
    showVs() {
      if (this.vsEl) return;
      const a = this.charAt(this.side[0].cur), b = this.charAt(this.side[1].cur);
      this.vsEl = el('div', 'vs', this.root, 'VS<small>' + a.name + ' (' + (a.ultimateOnly ? KIRoster.gameTag(a) : a.game === 1 ? 'KI' : 'KI2') + ') &mdash; ' + b.name + ' (' + (b.ultimateOnly ? KIRoster.gameTag(b) : b.game === 1 ? 'KI' : 'KI2') + ')' + (this.side[1].active ? '' : ' &middot; CPU') + '</small>');
    }
    // ---- online room (js/netplay/versus.js) ----
    // this PC's side only: the grid, the colour list and the lock work as offline; Back never leaves the room (its
    // Leave button does) and cannot undo a lock once both fighters are locked (the fight is about to start on both PCs)
    netStep(p1) {
      const i = this.local, s = this.side[i], nw = p1 & ~s.prev, both = this.side[0].locked && this.side[1].locked;
      s.prev = p1;
      if (this.net.ended || this.team&&(!this.net.peer||this.team.draftSide!==i)) { this.refresh(); return; }
      if (s.locked) { if ((nw & BACK) && !both) { s.stage = 1; s.locked = false; this.refresh(); } }
      else if (s.stage === 1) {
        let ch = false;
        if (nw & B.Up) ch = this.moveColor(i, -1) || ch;
        if (nw & B.Down) ch = this.moveColor(i, 1) || ch;
        if (nw & B.Left) ch = this.moveBank(i, -1) || ch;
        if (nw & B.Right) ch = this.moveBank(i, 1) || ch;
        if ((nw & OK) && this.askLayout(i, 0, () => { s.stage = 2; s.locked = true; this.netSend(); })) return;
        if (nw & OK) { s.stage = 2; s.locked = true; ch = true; }
        else if (nw & BACK) { s.stage = 0; s.skin = s.recolor = s.label = null; ch = true; }
        if (ch) this.refresh();
      } else {
        let moved = false;
        if (nw & B.Left) { this.move(s, -1, 0); moved = true; }
        if (nw & B.Right) { this.move(s, 1, 0); moved = true; }
        if (nw & B.Up) { this.move(s, 0, -1); moved = true; }
        if (nw & B.Down) { this.move(s, 0, 1); moved = true; }
        if (nw & OK) {
          if (s.cur.r === -1) { do { s.cur = { r: Math.random() < .5 ? 0 : 1, c: 0 }; s.cur.c = Math.floor(Math.random() * this.rows[s.cur.r].length); } while (this.bossLocked(this.charAt(s.cur))); }
          if (!this.bossLocked(this.charAt(s.cur))) { s.stage = 1; this.startColors(i); moved = true; this.nameCall(this.charAt(s.cur)); }
        }
        if (moved) this.refresh();
      }
      this.netSend();
      if(this.team&&s.locked){this.commitTeamPick(i);return;}
      this.warmPicks();
      const ready = this.side[0].locked && this.side[1].locked && this.side[this.local ^ 1].active;
      if (ready && !this.vsAt) this.vsAt = this.t;
      if (this.vsAt && !ready) { this.vsAt = 0; this.vsEl?.remove(); this.vsEl = null; }
      if (this.vsAt) this.showVs();
      if (this.vsAt && this.t - this.vsAt > 150) {
        const pick = (k) => ({ char: this.charAt(this.side[k].cur), color: this.shownColor(k), modelColor: this.modelColor(k), finish: KIRoster.colorFinish(this.charAt(this.side[k].cur), this.side[k].color), skin: k === this.local ? this.side[k].skin || null : null, recolor: k === this.local ? this.side[k].recolor || null : null, pad2013: this.side[k].pad2013, cpu: false, difficulty: this.cpuDifficulty });
        const res = [pick(0), pick(1)]; this.vsAt = 0; this.vsEl?.remove(); this.vsEl = null;
        this.app.onPicked(res);
      }
    }
    refreshTeamDraft(){
      const side=this.team.draftSide,roster=this.team.teams[side];
      this.teamStatus.textContent='PLAYER '+(side+1)+' · CHOOSE FIGHTER '+(roster.length+1)+' / '+this.team.size+
        (roster.length?' · '+roster.map(p=>p.char.name).join(' / '):'');
    }
    commitTeamPick(i){
      const s=this.side[i],char=this.charAt(s.cur);
      if(!char)return;
      const color=this.net?KIRoster.colorBase(char,s.color):this.shownColor(i);
      this.team.add(i,{char,color,modelColor:this.net?color:this.modelColor(i),finish:KIRoster.colorFinish(char,s.color),
        skin:this.net?null:s.skin||null,recolor:this.net?null:s.recolor||null,
        empowered:!this.net&&this.empowered(i),pad2013:!this.net&&s.pad2013,
        cpu:!this.net&&i===1&&!s.active,difficulty:this.cpuDifficulty});
      if(this.team.filled){this.app.onPicked(this.team.pick());return;}
      Object.assign(s,{stage:0,locked:false,skin:null,recolor:null,label:null,empowered:false,cpu:false});
      this.refreshTeamDraft();this.refresh();
    }
    // this side's state to the opponent, when it changed
    netSend() {
      const s = this.side[this.local], ch = this.charAt(s.cur), message = { t: 'sel', id: ch ? ch.id : null, stage: s.stage, color: s.color || 0 };
      if(this.team){
        if(this.team.filled||this.team.draftSide!==this.local||!this.net.peer)return;
        message.draft=this.team.drafted;message.generation=this.net.draftGeneration;
      }
      const key = JSON.stringify(message); if (key === this.netKey && !this.netResend) return;
      this.netKey = key; this.netResend = false; this.net.lobby(message);
    }
    // the opponent's state: its cursor (the fighter by id: both rosters list the built-in cast the same), step and colour
    netRemote(message) {
      const i = this.local ^ 1, s = this.side[i], was = s.stage;
      s.active = true;
      let cur = { r: -1, c: 0 };
      if (message.id) for (let r = 0; r < 2; r++) { const c = this.rows[r].findIndex(ch => ch.id === message.id); if (c >= 0) { cur = { r, c }; break; } }
      s.cur = cur; s.stage = Math.max(0, Math.min(2, message.stage | 0)); s.locked = s.stage === 2;
      s.color = message.color | 0; s.skin = s.recolor = s.label = null; s.bank = s.slot = 0;
      if(this.team&&s.locked){this.commitTeamPick(i);return;}
      if (was === 0 && s.stage >= 1 && this.charAt(cur)) this.nameCall(this.charAt(cur));
      this.refresh();
    }
    netPeerJoined() { this.side[this.local ^ 1].active = !!this.net?.peer; this.netResend = true; if (this.net?.peer) this.welcomeJoin(); this.refresh(); }
    move(s, dx, dy) {
      this.rowMover = s; this.rowTurned = false;
      const before = s.cur.r + ":" + s.cur.c;
      this.moveCursor(s, dx, dy);
      if (before !== s.cur.r + ":" + s.cur.c) this.navigationSound();
    }
    moveCursor(s, dx, dy) {
      const c = s.cur;
      if(this.classicGame&&dy){if(c.r===-1&&dy>0){c.r=this.classicGame-1;c.c=3;}else if(c.r!==-1&&dy<0)c.r=-1;return;}
      if (dy) {
        if (c.r === -1) { if (dy > 0) { c.r = 0; c.c = 5; } return; }
        const r = c.r + dy;
        if (r === -1) { c.r = -1; return; }
        if (r < 0 || r >= this.rows.length || !this.rows[r].length) return;
        if (r === 2 || c.r === 2) {
          const x = Number.parseFloat(this.hexEl[c.r][c.c].style.left);
          c.c = this.hexEl[r].reduce((best, hex, i) => Math.abs(Number.parseFloat(hex.style.left)-x) < Math.abs(Number.parseFloat(this.hexEl[r][best].style.left)-x) ? i : best, 0);
        } else c.c = Math.min(Math.max(0, c.c), this.rows[r].length - 1);
        c.r = r;
        return;
      }
      if (c.r === -1) return;
      const n = this.rows[c.r].length; c.c = (c.c + dx + n) % n;
    }

    // ---- drawing ----
    getMeta(ch, original = !!this.app.art1x) {
      const dir = original ? ch.dir.replace("_4x", "") : ch.dir;
      let m = this.meta.get(dir);
      if (m) return m.obj;
      m = { obj: null }; this.meta.set(dir, m);
      fetch('arcade/' + dir + '/meta.json', {cache:'no-cache'}).then((r) => r.json()).then((d) => {
        const main = new Map(); for (const a of d.anims) if (a.section === 'main') main.set(a.id, a.frames);
        m.obj = { main };
      }).catch(() => { m.obj = { main: new Map() }; });
      return null;
    }
    drawFighter(i) {
      const s = this.side[i]; if (!this.sideShowing(i)) return;
      const ch = this.charAt(s.cur); if (!ch || ch.announcer) return;
      if(ch.model){
        this.fighterModels ||= [];
        let model=this.fighterModels[i];
        if(!model||model.character!==ch){model?.release();model=this.fighterModels[i]=KIModelFighter.create(this.gl,ch,0,this.tex,true);model.ready.catch(error=>{if(this.root.isConnected)this.sub[i].textContent=error.message;});}
        const [x,y]=FEET[i];model.setColor(this.modelColor(i));model.draw({animation:0,time:this.t/60},x,y,SCALE,i===1);
        return;
      }
      const color = this.shownColor(i), original = this.app.originalArt ? this.app.originalArt(ch, color) : !!this.app.art1x;   // per fighter (main.js)
      const m = this.getMeta(ch, original); if (!m) return;
      const frames = (m.main.get(0) || []).filter((g) => g && g.file && g.w);
      if (!frames.length) return;
      // preload the whole stance so it animates without gaps
      const artScale = original ? 1 : 4, base = original ? ch.dir.replace("_4x", "") : ch.dir, dir = original ? ch.costumeDir(color).replace("_4x", "") : ch.costumeDir(color);
      for (const g of frames) this.tex.get('arcade/' + (g.blend === 'add' ? base : dir) + '/' + g.file);
      const g = frames[Math.floor(this.t / 5) % frames.length];
      let tex = this.tex.get('arcade/' + (g.blend === 'add' ? ch.dir : dir) + '/' + g.file);
      if (tex === false && color) tex = this.tex.get('arcade/' + base + '/' + g.file);
      if (!tex) return;
      const k = SCALE / artScale, w = tex.w * k, h = tex.h * k, [fx, fy] = FEET[i];
      const flip = i === 1, left = flip ? fx - (tex.w / artScale - g.x) * SCALE : fx - g.x * SCALE;
      const top = fy - (tex.h / artScale - g.y) * SCALE;
      const lock = s.locked ? 1 : 0.94;
      const look=this.classicGame?{}:KICosmetics.appearance({char:ch,finish:KIRoster.colorFinish(this.charAt(s.cur),s.color),skin:s.skin,recolor:s.recolor},this.app.metaProfile);
      if(look.skin)KICosmetics.haze(this.gl,(this.fx.aura||=KICosmetics.auraTexture(this.gl)),left,top,w,h,this.t,this.app.reduceFlashing);
      const holiday=!this.classicGame&&this.holidayCosmetics&&g.blend!=='add';
      const replacement=holiday?KIHolidayCosmetics.replacement(this.tex,ch,g,color):null;
      const padding=(replacement?.padding||0)*SCALE;
      this.gl.draw(replacement?.image||tex, left-padding, top-padding, w+2*padding, h+2*padding, { flip, add: g.blend === 'add', tint: [lock, lock, lock, 1], filter: true,...look });
      if(holiday)KIHolidayCosmetics.drawHat(this.gl,this.tex,ch,g,left,top,w,SCALE,flip,{frame:this.t,tex,track:'0/'+(Math.floor(this.t/5)%frames.length+1)});
      if(look.skin)KICosmetics.haze(this.gl,this.fx.aura,left,top,w,h,this.t,this.app.reduceFlashing,true);
      this.gl.mode(false);
    }
    draw() {
      const gl = this.gl, f = this.fx, t = this.t;
      gl.begin([1920, 1080]);
      gl.mode(true);
      const pulse = 0.75 + 0.25 * Math.sin(t / 40);
      gl.draw(f.beams, 380, -40, 1160, 560, { tint: [0.55 * pulse, 0.08, 0.6 * pulse, 1] });
      gl.draw(f.glow, 560, 820, 800, 400, { tint: [0.45, 0.05, 0.4, 1] });
      for (let i = 0; i < 2; i++) {
        const s = this.side[i], ch = this.sideShowing(i) ? this.charAt(s.cur) : null;
        const c = ch ? THEME[ch.id.slice(4)] || [0.3, 0.8, 0.4] : [0.15, 0.12, 0.2];
        const a = 0.55 + 0.1 * Math.sin(t / 30 + i * 2);
        gl.draw(f.glow, (i ? 1420 : 500) - 620, 60, 1240, 920, { tint: [c[0] * a, c[1] * a, c[2] * a, 1] });
      }
      gl.mode(false);
      gl.draw(f.hexes, 0, 0, 1920, 1080, { tint: [0.6, 0.5, 0.75, 1] });
      gl.rect(0, 740, 1920, 340, [0, 0, 0, 0.35]);
      // Slow, overlapping banks of low fog behind the portraits and menu lettering.
      for (let layer = 0; layer < 3; layer++) {
        const drift = Math.sin(t / (260 + layer * 95) + layer * 2.1) * 360;
        gl.draw(f.fog, -480 + drift, 470 + layer * 52, 2880, 400 + layer * 30, {flip: !!(layer & 1), tint: [0.5, 0.46 + layer * 0.035, 0.63, 0.19 - layer * 0.035]});
      }
      this.drawFighter(0); this.drawFighter(1);
      gl.end();

    }
  }
  Select.NAMECALL = NAMECALL;
  globalThis.KISelect = Select;
})();
