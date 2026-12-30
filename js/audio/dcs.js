// The DCS sound board, played from the tracks DCS Explorer rendered (ki-arcade/out/dcs/<game>/tracks/*.wav):
// the game sends 16-bit track numbers (high byte first); each track belongs to one of the board's 4 channels and
// a new track replaces the one playing on its channel; music tracks loop (from their loop point, tracks.json [4]). $55AA + value = volume (applied).
// Tracks are fetched and decoded on first use and kept.
(function () {
  'use strict';
  class DCS {
    constructor(ctx, game) {
      this.ctx = ctx; this.game = game; this.base = 'arcade/dcs/' + (game === 2 ? 'kinst2' : 'kinst') + '/';
      this.index = null; this.buf = new Map(); this.pending = -1; this.vol = false;
      this.master = ctx.createGain(); this.master.gain.value = 0.85; this.master.connect(globalThis.KIAudioBus?.ctx === ctx ? KIAudioBus.game : ctx.destination);
      this.ch = [0, 1, 2, 3, 4].map(() => ({ src: null, cmd: -1, serial: 0 }));   // 0..3 the board's channels; 4 the announcer's own (command)
      // volume buses (Options > Sound): every clip goes through its category's gain, set from DCS.levels
      this.bus = {}; for (const name of DCS.BUSES) { const g = this.bus[name] = ctx.createGain(); g.gain.value = DCS.levels[name]; g.connect(this.master); }
      DCS.players.add(this);
      this.ready = fetch(this.base + 'tracks.json', { cache: 'no-cache' }).then((r) => r.json()).then((j) => { // KI2 $177E has nested infinite loops. The repeating inner body starts after 1136 DCS frames;
        // the old index parser counted only the nested Loop line's Wait(426). See programs.txt $177E.
        if (game === 2 && j['177e']) { j['177e'] = j['177e'].slice(); j['177e'][4] = 1136 * 7.68; }
        this.index = j; });
    }
    load(key) {
      let p = this.buf.get(key);
      if (!p) {
        p = (async () => {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const r = await fetch(this.base + 'tracks/track__' + key + '.wav');
              if (!r.ok) throw new Error('DCS track ' + key + ' HTTP ' + r.status);
              return await this.ctx.decodeAudioData(await r.arrayBuffer());
            } catch (error) { this.lastError = String(error.message || error); }
          }
          if (this.buf.get(key) === p) this.buf.delete(key);
          return null;
        })();
        this.buf.set(key, p);
      }
      return p;
    }
    // Stage music families contain normal/alternate music, danger loop, then the ending cue.
    // Warm adjacent channel-zero cues before health changes; keep the current track playing while loading.
    warmMusic(n) {
      for (let i = 1; i <= 3; i++) {
        const key = (n + i).toString(16).padStart(4, '0'), track = this.index[key];
        if (!track || track[0] !== 0 || track[1] !== 1) break;
        this.load(key); if (!track[2]) break;
      }
    }
    // bytes as sent to the board this frame
    // Classic Stage Music (js/data/classic-stage-music.js) swaps a stage theme's cues here; a volume value is never a cue
    bytes(list) { for (const b of list) { if (this.pending < 0) this.pending = b; else { const n = (this.pending << 8) | b; this.pending = -1; if (this.vol) this.command(n); else this.stageCommand(n); } } }
    // a cue through Classic Stage Music: another theme's cue, or the player's own file in its place (looping or not as
    // the cue does; a missing file falls back to the stage's own track)
    stageCommand(n) {
      const r = globalThis.KIClassicStageMusic ? KIClassicStageMusic.route(this.game, n) : n;
      if (typeof r === 'number') return this.command(r);
      const key = n.toString(16).padStart(4, '0');
      return this.command(n, 'music', false, KIClassicStageMusic.hooks.load(r.custom).then((buf) => buf || this.load(key)), null, true);
    }
    // category: 'music' / 'sfx' / 'announcer' / 'voice'; unspecified: a known announcer cue, channel 0 music, else sfx
    category(n, chn) { if (DCS.announcer.has(this.game + ':' + n)) return 'announcer'; return chn === 0 ? 'music' : 'sfx'; }
    // shadow: play through the Shadow skin voice effect (shadowChain), into this clip's own bus
    // custom: an AudioBuffer played in place of track n (a fighter's own sound file, js/data/custom-sounds.js), on n's channel
    // place (fights, native-audio.js): {pan: () => -1..1, pitch: ratio} - the clip goes through a stereo panner that follows
    // its fighter (updatePan, every frame), and pitch (mirror matches) plays it pitch-shifted at its own length (DCS.pitched)
    // placeFor(n): the retro arcade's own placement for track n ({pan} or null), set by arcade.js while it drives this player
    // whole: a custom music file loops from start to end (not the original track's loop points)
    command(n, category, shadow = false, custom = null, place = null, whole = false) {
      if (!place && this.placeFor) place = this.placeFor(n);
      if (this.vol) { this.vol = false; this.master.gain.value = 0.85 * Math.min(1, (n >> 8) / 255 * 1.2); return; }
      if (n === 0x55AA) { this.vol = true; return; }
      if (n === 0) { this.stopAll(); return; }
      if (n >= 0x03E3 && n <= 0x03E6) { this.stopChannel(n - 0x03E3); return; }
      if (!this.index) return;
      const key = n.toString(16).padStart(4, '0'), t = this.index[key];
      if (!t) return;
      const [chn, type, loop, , loopAt] = t;      // loopAt (ms): where the track program's Loop { } starts
      if (type !== 1) return;
      // the announcer's calls get a channel of their own (GitHub #16): on the board's channel a hit sound sent there cut a
      // combo call off mid-word. A new call still replaces the one before it.
      const c = this.ch[(category || this.category(n, chn & 3)) === 'announcer' ? 4 : chn & 3], at = this.ctx.currentTime;
      c.cmd = n; c.when = performance.now(); c.started = false; const serial = ++c.serial;
      if (chn === 0 && loop) this.warmMusic(n);
      return (custom ? Promise.resolve(custom) : this.load(key)).then((buf) => {
        if (c.serial !== serial) return false;                               // replaced while loading
        if (!buf) { c.cmd = -1; return false; }                              // could not load: nothing will play
        if (c.src) { try { c.src.stop(); } catch (e) { /* already stopped */ } }
        if (c.src2) { try { c.src2.stop(); } catch (e) { /* already stopped */ } c.src2 = null; }
        // a looping track's WAV is its intro + one pass of the loop: loop back to the loop start, not to 0
        const bus = this.bus[category === 'voice-shadow' ? 'voice' : category || this.category(n, chn & 3)] || this.bus.sfx;
        shadow = (shadow || category === 'voice-shadow') && !loop;
        if (place?.pitch && place.pitch !== 1 && !loop) buf = DCS.pitched(this.ctx, buf, place.pitch);
        const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = !!loop;
        const out = shadow ? this.shadowChain(bus) : bus;
        if (c.panner) { c.panner.disconnect(); c.panner = null; } c.panAt = null;
        if (place?.pan && this.ctx.createStereoPanner) { const p = c.panner = this.ctx.createStereoPanner(); p.pan.value = place.pan(); p.connect(out); s.connect(p); c.panAt = place.pan; } else s.connect(out);
        if (loop && whole) { s.loopStart = 0; s.loopEnd = buf.duration; }
        else if (loop) {
          const end = t[3] > 0 ? Math.min(buf.duration, t[3] / 1000) : buf.duration;
          s.loopStart = loopAt >= 0 && loopAt / 1000 < end ? loopAt / 1000 : 0; s.loopEnd = end;
        }
        const startAt = Math.max(at, this.ctx.currentTime); s.start(startAt); c.src = s; c.started = true; c.endsAt = loop ? Infinity : startAt + buf.duration;
        // Shadow voice: doubled with a copy 3 semitones down (same length), both through the flanger
        if (shadow) { const d = this.ctx.createBufferSource(); d.buffer = DCS.pitched(this.ctx, buf, DCS.SHADOW_PITCH);
          if (c.panner) { const g = this.ctx.createGain(); g.gain.value = 0.8; d.connect(g); g.connect(c.panner); } else d.connect(this.shadowDouble);   // panned: the double joins its voice ahead of the chain
          d.start(startAt); c.src2 = d; }
        s.onended = () => { if (c.src === s) c.src = null; };
        return true;
      });
    }
    // Shadow skin voices: the voice plus a doubled copy 3 semitones lower, into a flanger
    // (short modulated delay with feedback, mixed with the dry signal), then the voice bus. Built once per player.
    shadowChain(bus = this.bus.voice) {
      this.shadowChains ||= new Map(); const built = this.shadowChains.get(bus); if (built) { this.shadowDouble = built.dbl; return built.input; }
      const ctx = this.ctx, input = ctx.createGain(), dbl = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain(), out = ctx.createGain();
      const delay = ctx.createDelay(0.05), feedback = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
      delay.delayTime.value = 0.0045; lfo.frequency.value = 0.3; depth.gain.value = 0.0035; lfo.connect(depth); depth.connect(delay.delayTime); lfo.start();
      feedback.gain.value = 0.6; dry.gain.value = 0.65; wet.gain.value = 0.65; dbl.gain.value = 0.8; out.gain.value = 0.9;
      dbl.connect(input); input.connect(dry); dry.connect(out); input.connect(delay); delay.connect(feedback); feedback.connect(delay); delay.connect(wet); wet.connect(out);
      out.connect(bus); this.shadowDouble = dbl; this.shadowIn = input; this.shadowChains.set(bus, { input, dbl }); return input;
    }
    // each placed clip's panner follows its fighter (called every fight frame)
    updatePan() { const now = this.ctx.currentTime; for (const c of this.ch) if (c.panner && c.panAt) c.panner.pan.setTargetAtTime(c.panAt(), now, 0.03); }
    setMusicPaused(paused) { this.musicPaused=!!paused;this.bus.music.gain.value=paused?0:DCS.levels.music; }
    stopChannel(index) {
      const c=this.ch[index];c.cmd=-1;c.serial++;
      if(c.src){try{c.src.stop();}catch(error){/* Already stopped. */}c.src=null;}
      if(c.src2){try{c.src2.stop();}catch(error){/* Already stopped. */}c.src2=null;}
    }
    // seconds until the clip on a channel ends (0: nothing playing, Infinity: a looping track)
    remaining(index = 0) { const c = this.ch[index]; return c.src ? Math.max(0, c.endsAt - this.ctx.currentTime) : 0; }
    // true while track n is loading or still sounding on its channel (false once it ends, is replaced or stopped)
    playing(n) { return this.ch.some((c) => c.cmd === n && (!c.started || (!!c.src && c.endsAt > this.ctx.currentTime))); }
    stopCue(index, command) {
      if (this.ch[index].cmd === command) this.stopChannel(index);
    }
    // The versus result freezes the board before it can send its channel stops.
    stopLoops() {
      this.ch.forEach((channel, index) => {
        const key = channel.cmd.toString(16).padStart(4, '0');
        if (!channel.started && this.index?.[key]?.[2]) this.stopChannel(index);
        else if (channel.src?.loop) {
          channel.src.stop();
          channel.src = null;
        }
      });
    }
    stopAll() { this.pending=-1;this.vol=false;for(let i=0;i<this.ch.length;i++)this.stopChannel(i); }

  }
  DCS.BUSES = ['music', 'sfx', 'announcer', 'voice'];
  // Pitch shift that keeps the clip's length (WSOLA): 40 ms Hann grains at 50% overlap, each read at `ratio` speed
  // (ratio < 1 lowers the pitch) from near its own time, nudged by up to 8 ms to line up with where the previous grain's
  // reading would have continued, so overlapping grains stay in phase. Cached per decoded clip.
  DCS.SHADOW_PITCH = Math.pow(2, -3 / 12);
  DCS.MIRROR_PITCH = Math.pow(2, -3 / 12);   // mirror matches: the second fighter's sounds, 3 semitones down
  const pitchCache = new WeakMap();
  DCS.pitched = (ctx, buf, ratio) => {
    let byRatio = pitchCache.get(buf); if (!byRatio) pitchCache.set(buf, byRatio = new Map());
    let out = byRatio.get(ratio); if (out) return out;
    out = ctx.createBuffer(buf.numberOfChannels, buf.length, buf.sampleRate);
    const sr = buf.sampleRate, N = Math.max(64, Math.round(sr * 0.04)), H = N >> 1, T = Math.round(sr * 0.008), w = new Float32Array(N);
    for (let k = 0; k < N; k++) w[k] = 0.5 - 0.5 * Math.cos(2 * Math.PI * k / N);
    const mono = buf.getChannelData(0), len = buf.length, at = (x, p) => { const i = p | 0, f = p - i; return i + 1 < len ? x[i] * (1 - f) + x[i + 1] * f : 0; };
    // read start of each grain (shared by every channel)
    const starts = []; let prev = -1;
    for (let o = 0; o < len; o += H) {
      let best = o;
      if (prev >= 0) {
        const want = prev + H * ratio; let score = -Infinity;
        for (let s = Math.max(0, o - T); s <= Math.min(len - 1, o + T); s += 2) {
          let c = 0; for (let k = 0; k < H; k += 4) c += at(mono, s + k * ratio) * at(mono, want + k * ratio);
          if (c > score) { score = c; best = s; }
        }
      }
      starts.push(best); prev = best;
    }
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const x = buf.getChannelData(ch), y = out.getChannelData(ch);
      starts.forEach((s, g) => { const o = g * H; for (let k = 0; k < N && o + k < len; k++) y[o + k] += at(x, s + k * ratio) * (g === 0 && k < H ? 1 : w[k]); });
    }
    byRatio.set(ratio, out); return out;
  };
  DCS.levels = { music: 1, sfx: 1, announcer: 1, voice: 1 };
  DCS.players = new Set(); DCS.announcer = new Set();   // 'game:command' announcer cues (main.js, select / audio tables)
  DCS.setLevel = (name, value) => { DCS.levels[name] = value; for (const p of DCS.players) if (p.bus[name]) p.bus[name].gain.value = name==='music'&&p.musicPaused?0:value; };
  globalThis.KIDCS = DCS;
})();
