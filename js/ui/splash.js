// Title splash (KITitleFX, js/ui/title-fx.js): the KI emblem builds itself in flames, then "Press Start" under it. The
// first press starts the audio (browsers only allow sound after a key press / click / button press), plays
// audio/KI ULTIMATE.ogg and the "Killer Instinct Ultimate" text comes in with it (then audio/MX_Ambience.ogg); OUTRO_MS later (or on another press)
// the fan-project disclaimer
// (img/ui/disclaimer.png), shown until A / Start / Enter / click (the menu music loads meanwhile); after PROMPT_MS a
// "Press A to Continue" pill fades in. Pressing before the pill appears works too, so repeat visits can mash through.
// Then one poster from KIPosters (js/ui/posters.js, weighted) for POSTER_MS, also skippable, then the main menu. Clicking the Press
// Start text, the disclaimer or the poster works like pad A (css .splash: those parts take the pointer).
(function () {
  'use strict';
  const B = KIInput.BTN, GO = B.Start | B.B | B.A, SKIP = B.Start | B.B, PROMPT_MS = 5000, POSTER_MS = 5000, POSTERS = 6, OUTRO_MS = 4500;   // B.B is pad A
  const TITLE_SOUND = 'audio/KI ULTIMATE.ogg', AMBIENCE = 'audio/MX_Ambience.ogg', AMBIENCE_AT = 1.25, AMBIENCE_GAIN = .5;   // s into TITLE_SOUND: its "Ultimate"
  // The theme ambience: starts on the "Ultimate" of the title sound, on the music bus, and runs under the disclaimer
  // and posters; the main menu fades it out over 3.5 s as its theme starts, so the two overlap (KIMainMenu.startMusic calls app.titleAmbience.fadeOut).
  function startAmbience(app, engine, delay) {
    const ctx = engine.ctx; let src = null, gain = null, gone = false;
    const handle = app.titleAmbience = { fadeOut(sec = 5) { if (gone) return; gone = true; if (app.titleAmbience === handle) app.titleAmbience = null;
      if (!gain) return; const t = ctx.currentTime; gain.gain.cancelScheduledValues(t); gain.gain.setValueAtTime(gain.gain.value, t); gain.gain.linearRampToValueAtTime(0, t + sec); src.stop(t + sec + .05); } };
    engine.decode(AMBIENCE).then((buffer) => {
      if (gone) return; const at = ctx.currentTime + Math.max(0, delay - (performance.now() - handle.asked) / 1000);
      src = ctx.createBufferSource(); src.buffer = buffer; gain = ctx.createGain(); gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(AMBIENCE_GAIN, at + .4);
      src.connect(gain); gain.connect(engine.bus('music').input); src.onended = () => { src.disconnect(); gain.disconnect(); if (app.titleAmbience === handle) app.titleAmbience = null; }; src.start(at);
    }, (e) => console.warn('theme ambience', e));
    handle.asked = performance.now(); return handle;
  }
  class Splash {
    constructor(app) {
      this.app = app; this.prev = 0xFFFF; this.t = 0;
      const ui = app.ui; ui.innerHTML = '';
      this.root = document.createElement('div'); this.root.className = 'splash'; ui.appendChild(this.root);
      // the title itself is drawn by KITitleFX (js/ui/title-fx.js): flames, Press Start, then the logo building itself
      this.root.className = 'splash sp-title'; this.root.innerHTML = '<canvas class="sp-fx" width="1440" height="1080" aria-label="Killer Instinct Ultimate. Press Start"></canvas>';
      this.root.firstChild.setAttribute('aria-label', globalThis.KILang?.t('Killer Instinct Ultimate. Press Start') ?? 'Killer Instinct Ultimate. Press Start');
      try { this.fx = new KITitleFX(this.root.firstChild); } catch (e) { this.root.innerHTML = '<img class="sp-logo" src="img/ultimate.png" alt="Killer Instinct Ultimate"><div class="sp-start">Press Start</div>'; }
      this.go = () => {
        if (this.done) return;
        if (this.fx && !this.pressedAt) { this.pressedAt = performance.now(); app.audio(); this.titleSound(); return; }   // phase 2
        this.done = true; window.removeEventListener('keydown', this.onKey); this.fx?.stop(); app.audio(); this.disclaimer();
      };
      this.root.addEventListener('pointerdown', this.go);
      this.onKey = (e) => { if (!e.repeat && (e.code === 'Enter' || e.code === 'Space')) this.go(); };
      window.addEventListener('keydown', this.onKey);
    }
    // the "Killer Instinct Ultimate" sound on the UI's announcer bus; the text effects start with it (or after .6 s if
    // it is slow to load or fails), so the slams land on its hits
    titleSound() {
      const fx = this.fx, engine = globalThis.KISoundEngine?.for(this.app); fx.pressing = true; let started = false;
      const begin = () => { if (started) return; started = true; fx.press(); if (engine) startAmbience(this.app, engine, AMBIENCE_AT); };
      setTimeout(begin, 600);
      try { (engine ? engine.playOneShot(TITLE_SOUND, 'announcer') : Promise.reject(new Error('no sound engine'))).then(begin, (e) => { console.warn('title sound', e); begin(); }); }
      catch (e) { begin(); }
    }
    // Disclaimer: starts loading both arcade sound ROMs (the menu theme comes from one of them), then the main menu
    // on a fresh A / Start / Enter / Space / click; the Continue pill appears after PROMPT_MS.
    disclaimer() {
      const app = this.app; this.shownAt = performance.now();
      try { app.sfx?.(1); app.sfx?.(2); } catch (_) {}
      this.root.className = 'splash disclaimer'; this.root.innerHTML = '<img class="sp-disclaimer" src="img/ui/disclaimer.png" alt="Unofficial fan project disclaimer"><div class="sp-continue" hidden>Press '+KIInput.prompt('a')+' to Continue</div>';
      if (globalThis.KILang?.lang === 'es') {
        const notice = document.createElement('section');
        notice.className = 'sp-disclaimer sp-disclaimer-es';
        notice.innerHTML = `<h1>Proyecto no oficial de aficionados</h1>
          <p>Rare desarrolló el Killer Instinct original y Nintendo fue titular de los derechos. Midway lanzó los juegos arcade de 1994 y 1996 bajo licencia de Nintendo.</p>
          <p>La franquicia pertenece actualmente a Microsoft. Double Helix Games desarrolló la primera temporada de Killer Instinct (2013). Iron Galaxy Studios desarrolló la segunda y la tercera, y también contribuyó a las actualizaciones posteriores.</p>
          <p><strong>Este proyecto no cuenta con la afiliación, el aval ni la autorización de Microsoft, Rare, Nintendo, Midway, Double Helix Games ni Iron Galaxy Studios.</strong></p>
          <h2>Apoya los lanzamientos oficiales</h2>
          <p>Obtén todos los juegos y datos necesarios por medios legítimos. Este proyecto no reclama derechos de propiedad comercial ni de distribución.</p>
          <p><em>Las marcas, personajes, ilustraciones, audios y demás materiales protegidos pertenecen a sus respectivos titulares.</em></p>`;
        this.root.firstChild.replaceWith(notice);
      }
      // screen reader: the disclaimer's words (the picture's text; the Spanish notice is real text)
      const es = this.root.querySelector('.sp-disclaimer-es');
      globalThis.KINarrator?.say(es ? [...es.children].map(e => e.textContent) : 'Unofficial fan project. Killer Instinct was originally developed by Rare, with Nintendo as the original rights holder. The 1994 and 1996 arcade games were released by Midway under license from Nintendo. The Killer Instinct franchise is now owned by Microsoft. Killer Instinct 2013 was developed by Double Helix Games for Season One and Iron Galaxy Studios for Seasons Two and Three, with Iron Galaxy also contributing subsequent updates. This project is not affiliated with, endorsed by, or authorized by Microsoft, Rare, Nintendo, Midway, Double Helix Games, or Iron Galaxy Studios. Please support the official releases. Obtain all required games and game data through legitimate means. No commercial ownership or distribution rights are claimed by this fan project. All trademarks, characters, artwork, audio, and other proprietary materials remain the property of their respective owners.');
      this.root.removeEventListener('pointerdown', this.go); this.root.addEventListener('pointerdown', () => this.skip());
      this.onSkipKey = (e) => { if (!e.repeat && (e.code === 'Enter' || e.code === 'Space')) this.skip(); };
      window.addEventListener('keydown', this.onSkipKey);
    }
    // skip(): disclaimer -> poster -> main menu
    skip() { if (this.left) return; if (!this.posterAt) this.poster(); else this.toMenu(); }
    poster() {
      this.posterAt = performance.now(); this.root.className = 'splash disclaimer poster';
      const p = globalThis.KIPosters?.pick() || { src: 'img/posters/psa-' + (1 + Math.floor(Math.random() * POSTERS)) + '.png' };   // js/ui/posters.js
      this.root.innerHTML = '<img class="sp-poster' + (p.pixel ? ' pixel' : '') + '" src="' + p.src + '" alt="">';
      this.posterSay = p.say || ''; if (p.say) globalThis.KINarrator?.say(p.say);   // the card read aloud; it stays up until it has been read
    }
    toMenu() {
      if (this.left) return;
      this.left = true; window.removeEventListener('keydown', this.onSkipKey);
      const poster = this.root.querySelector('.sp-poster');
      this.app.toMainMenu();
      this.app.screen.revealDesktop(poster);
    }
    step(pads) {
      this.t++;
      const w = pads[0] | pads[1], nw = w & ~this.prev; this.prev = w;
      if (this.done) { if (nw & SKIP) { this.skip(); return; } if (this.posterAt) { if (performance.now() - this.posterAt >= POSTER_MS && !(this.posterSay && globalThis.KINarrator?.busy)) this.toMenu(); return; } const pill = this.root.querySelector('.sp-continue'); if (pill?.hidden && performance.now() - this.shownAt >= PROMPT_MS) pill.hidden = false; return; }
      if (this.pressedAt && performance.now() - this.pressedAt >= OUTRO_MS) { this.go(); return; }
      if (this.t > 20 && (nw & GO)) this.go();
    }
    draw() { this.app.wideRequest = true; const gl = this.app.gl; gl.begin([1920, 1080]); gl.end(); }
  }
  globalThis.KISplash = Splash;
})();


