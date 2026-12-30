(() => {
  'use strict';
  // Spectating online matches (Online Matches > Watch Live Matches, or a watch link: /?watch=<channel>).
  //
  // The engine is deterministic, so a spectator is sent no picture, only what both players pressed: the host of a match
  // streams its confirmed inputs in batches to a channel on the Cloudflare relay (tools/render-relay/watch.mjs), and each
  // spectator's PC plays the same fight from them about two seconds behind. The channel is separate from the match's own
  // room: whatever happens to it, the match goes on. The host sends inputs only while somebody watches.
  const BATCH = 15;                  // frames per message: four a second
  const CHUNK = 4096;                // the most frames in one message
  const START = 120, REFILL = 60;    // frames held before playing starts, and after running dry
  const BEHIND = 420, CAUGHT = 150;  // further behind than this: fast-forward until this close
  const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
  const Session = KINetplayVersus.Session;

  // Online Settings > Spectators, localStorage kiu.spectators: public matches you host can be watched unless turned off.
  const setting = {
    get() { try { return localStorage.getItem('kiu.spectators') !== 'off'; } catch { return true; } },
    set(on) { try { localStorage.setItem('kiu.spectators', on ? 'on' : 'off'); } catch {} },
  };

  // always the Cloudflare relay, whichever one the match uses (?watchRelay= for tests)
  function relay() {
    return KINetplayVersus.relayOrigin(new URLSearchParams(location.search).get('watchRelay') || KINetplayVersus.fallbackRelay);
  }
  const socketURL = query => relay().origin + '/api/watch?' + new URLSearchParams(query);
  function link(id) {
    const url = new URL('/', location.origin), custom = new URLSearchParams(location.search).get('watchRelay');
    url.searchParams.set('watch', id);
    if (custom) url.searchParams.set('watchRelay', custom);
    return url.href;
  }
  // a pasted watch link, opened on this PC's own server; null when it is not one
  function linkFrom(text) {
    try { const id = new URL(text.trim()).searchParams.get('watch'); return idPattern.test(id || '') ? link(id) : null; } catch { return null; }
  }
  async function list() {
    const url = relay();
    url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
    url.pathname = '/api/watch/list';
    url.searchParams.set('build', await KINetplayVersus.fingerprint());
    const response = await fetch(url, {cache: 'no-store', signal: AbortSignal.timeout(15000)});
    if (!response.ok) throw Error('Live matches unavailable');
    const matches = await response.json();
    if (!Array.isArray(matches)) throw Error('Invalid live match list');
    return matches.filter(m => m && idPattern.test(m.id) && Array.isArray(m.names) && m.names.length === 2)
      .map(m => ({id: m.id, names: m.names.map(KINetplayName.clean), watching: m.watching | 0, full: !!m.full}));
  }

  // One frame: both players' ten button bits as two base64url characters each.
  const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const VALUES = new Map([...DIGITS].map((c, i) => [c, i]));
  const encode = (a, b) => DIGITS[a >> 6 & 63] + DIGITS[a & 63] + DIGITS[b >> 6 & 63] + DIGITS[b & 63];
  // An assist's move on a frame (rollback.js {pad, words}) goes in front of that frame as extra groups of four characters,
  // one per run of its motion: the side (Q or R, which no frame starts with), then the run. The relay counts groups, not
  // frames, so f in {t:'in'} counts groups too, and the relay does not need to change.
  const group = (a, b) => [a, b].map((input, side) => typeof input !== 'object' ? ''
    : input.text.slice(2).replace(/.{3}/g, run => (side ? 'R' : 'Q') + run)).join('') + encode(...[a, b].map(input => typeof input === 'object' ? input.pad : input));
  // the stream back into frames, appended to fight.inputs
  function decode(fight, data) {
    for (let at = 0; at < data.length; at += 4) {
      const v = i => VALUES.get(data[at + i]) || 0, side = v(0) - 16;
      if (side === 0 || side === 1) { fight.moves[side] += data.slice(at + 1, at + 4); continue; }
      const pads = [(v(0) << 6 | v(1)) & 1023, (v(2) << 6 | v(3)) & 1023];
      fight.inputs.push(pads.map((pad, i) => {
        if (!fight.moves[i]) return pad;
        const input = KINetplayRollback.readMove(DIGITS[pad >> 6] + DIGITS[pad & 63] + fight.moves[i]);
        if (!input) throw Error('Invalid match data');
        return input;
      }));
      fight.moves = ['', ''];
    }
    fight.frames = fight.inputs.length;
  }

  // some connections cut a WebSocket that is idle for about ten seconds; the relay answers these without waking up
  function keepAlive(socket) {
    const timer = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) socket.send('["ping",0,0]');
      else if (socket.readyState > WebSocket.OPEN) clearInterval(timer);
    }, 8000);
  }

  // ---- the host's side. Every failure here is quiet: the match never depends on it. ----
  class Caster {
    constructor(session) {
      this.session = session;
      this.id = crypto.randomUUID();
      this.watchers = 0;
      this.tries = 0;
      this.fight = null;
      this.connect();
    }

    connect() {
      const {session} = this;
      let socket;
      try {
        socket = this.socket = new WebSocket(socketURL({cast: this.id, build: session.build, p1: session.names[0], p2: session.names[1],
          public: session.publicRoom ? '1' : '0'}));
      } catch { return; }
      keepAlive(socket);
      socket.onmessage = event => {
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (message?.t !== 'watchers' || !Number.isInteger(message.n)) return;
        this.tries = 0;
        this.watchers = message.n;
        session.showWatchers(message.n);
        if (message.all && this.fight) { this.fight.begun = false; this.fight.sent = 0; }
        this.flush(true);
      };
      socket.onclose = () => {
        this.watchers = 0;
        session.showWatchers(0);
        if (!this.closed && this.tries < 5) setTimeout(() => { if (!this.closed) this.connect(); }, 4000 * ++this.tries);
      };
    }

    send(message) {
      if (this.watchers && this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
    }

    start() {
      const {session} = this, {pick} = session;
      this.fight = {n: session.fight, data: '', groups: 0, frames: 0, sent: 0, begun: false, end: null, check: null, start: {
        t: 'start', n: session.fight, hash: session.startHash, assists: [...session.assists], score: [...session.score], seconds: session.matchSeconds,
        stage: pick.nativeStage, pick: [0, 1].map(i => ({char: pick[i].char.id, color: pick[i].color ?? 0, modelColor: pick[i].modelColor ?? null})),
      }};
      this.flush();
    }

    // the match moved on: take the newly confirmed frames
    frames(match) {
      const fight = this.fight, [a, b] = match.inputs;
      if (!fight || fight.end) return;
      const to = match.confirmed.t;
      let text = '';
      for (let i = fight.frames; i < to; i++) text += group(a[i], b[i]);
      fight.data += text;
      fight.groups += text.length / 4;
      fight.frames = to;
      if (to) fight.check = [to, match.hashes[to]];
      this.flush();
    }

    end(winner) {
      const fight = this.fight;
      if (!fight || fight.end) return;
      fight.end = {t: 'end', n: fight.n, winner, score: [...this.session.score]};
      this.flush(true);
    }

    idle() { this.fight = null; this.send({t: 'idle'}); }

    flush(now) {
      const fight = this.fight;
      if (!this.watchers || this.socket.readyState !== WebSocket.OPEN) return;
      if (!fight) return;
      if (!fight.begun) { fight.begun = true; fight.endSent = false; this.send(fight.start); now = true; }
      if (fight.groups - fight.sent < (now || fight.end ? 1 : BATCH)) { this.finish(); return; }
      while (fight.sent < fight.groups) {
        const to = Math.min(fight.groups, fight.sent + CHUNK);
        this.send({t: 'in', n: fight.n, f: fight.sent, d: fight.data.slice(fight.sent * 4, to * 4), ...(to === fight.groups && fight.check ? {c: fight.check} : {})});
        fight.sent = to;
      }
      this.finish();
    }

    finish() {
      const fight = this.fight;
      if (fight.end && !fight.endSent) { fight.endSent = true; this.send(fight.end); }
    }

    close() { this.closed = true; try { this.socket?.close(); } catch {} }
  }

  // ---- the spectator's side: a versus session that only plays what it is sent ----
  class WatchSession extends Session {
    constructor(app, query) {
      super(app, new URLSearchParams());
      this.id = query.get('watch');
      this.spectating = true;
      this.assists = [false, false];
      this.peer = true;
      this.names = ['', ''];
      this.fights = [];        // received and not yet played, oldest first
      this.current = null;
      this.watchers = 0;
      this.tries = 0;
    }

    hello() {}
    lobby() {}
    send() {}
    openDirect() {}
    connected() { return 'Watching ' + this.nameOf(0) + ' vs ' + this.nameOf(1); }

    async open() {
      const {app} = this;
      Object.assign(app, {mode: 'versus', versusEngine: 'ultimate', nativeTesting: true, netplay: this});
      app.screen?.releaseTextures?.();
      app.ui.innerHTML = '';
      app.screen = {step() {}, draw() {}, leave() {}};   // nothing to show until a fight is loaded
      this.buildPanel();
      this.panel.classList.add('nt-spectate');
      this.status.textContent = 'Joining the match…';
      if (!idPattern.test(this.id || '')) throw Error('This watch link is not complete.');
      this.connect();
    }

    connect() {
      const socket = this.socket = new WebSocket(socketURL({watch: this.id}));
      keepAlive(socket);
      socket.onmessage = event => {
        if (this.ended || event.data === '["ping",0,0]') return;
        try { this.tries = 0; this.receive(JSON.parse(event.data)); } catch (error) { this.finish(error.message); }
      };
      socket.onclose = event => {
        if (this.ended || socket !== this.socket) return;
        if (event.code === 1006 && this.tries < 4) {   // the connection dropped: join again, the relay sends the fight so far
          setTimeout(() => { if (!this.ended) this.connect(); }, 1500 * ++this.tries);
          return;
        }
        this.over = event.reason || 'The connection to the match was lost.';
        if (!this.current && !this.fights.length) this.finish(this.over);   // else once the last fight has played out
      };
    }

    receive(message) {
      if (message.t === 'hello') {
        this.names = [0, 1].map(i => KINetplayName.clean(message.names?.[i]));
        this.paintScore();
        KINetplayVersus.fingerprint().then(print => {
          if (print !== message.build) this.finish('This match uses a different version of KI Ultimate. You need the same update as the players to watch it.');
        });
        if (!this.current) this.status.textContent = this.connected() + ' · waiting for a fight to start';
      } else if (message.t === 'watchers') {
        this.watchers = message.n | 0;
      } else if (message.t === 'start') {
        if (this.find(message.n)) return;                // sent again after a reconnect
        this.fights.push({n: message.n, start: message, inputs: [], moves: ['', ''], groups: 0, frames: 0, checks: new Map(), end: null});
        this.idle = false;
        if (!this.current) this.nextFight();
      } else if (message.t === 'in') {
        const fight = this.find(message.n);
        if (!fight || message.f > fight.groups || fight.groups === Infinity) return;
        const fresh = message.d.slice((fight.groups - message.f) * 4);
        fight.groups += fresh.length / 4;
        decode(fight, fresh);
        if (message.c) fight.checks.set(message.c[0], message.c[1]);
      } else if (message.t === 'end') {
        const fight = this.find(message.n);
        if (fight) fight.end = message;
      } else if (message.t === 'idle') {
        this.idle = true;
        if (!this.current) this.showIdle();
      }
    }

    find(n) { return this.current?.n === n ? this.current : n <= (this.lastPlayed || 0) ? {checks: new Map(), groups: Infinity} : this.fights.find(f => f.n === n); }
    showIdle() { this.status.textContent = this.connected() + ' · choosing fighters'; }

    nextFight() {
      const fight = this.current = this.fights.shift();
      const {start} = fight, before = this.pick;
      const pick = start.pick.slice(0, 2).map(p => {
        const char = KIRoster.cast.find(c => c.id === p.char);
        if (!char) throw Error('This match uses a fighter that is not installed here.');
        const color = p.color | 0;
        return {char, color, modelColor: Number.isInteger(p.modelColor) ? p.modelColor : undefined, finish: KIRoster.colorFinish(char, color), cpu: false};
      });
      if (pick.length !== 2 || !/^[\w:.-]{1,64}$/.test(start.stage)) throw Error('Invalid match data');
      pick.nativeStage = start.stage;
      const same = !!before && before.nativeStage === pick.nativeStage && [0, 1].every(i => before[i].char === pick[i].char && before[i].color === pick[i].color);
      this.matchSeconds = Math.min(99, Math.max(0, start.seconds | 0));
      this.startHashWanted = start.hash;
      this.setOver = false;
      this.score = [0, 1].map(i => Math.max(0, start.score?.[i] | 0));
      this.assists = [0, 1].map(i => start.assists?.[i] === true);
      this.paintScore();
      this.startFight(same ? before : pick, {rematch: same}).catch(error => this.finish(error.message));
    }

    // the fight has loaded here (startFight calls this)
    tryStart() {
      const fight = this.current;
      if (this.match || this.ended || !fight || this.selfReady !== this.fight) return;
      if (this.startHash !== this.startHashWanted) {
        this.finish('This match is set up differently on this PC (different game files), so it cannot be shown correctly.');
        return;
      }
      const world = this.screen.world;
      this.match = {confirmed: world, predicted: world, complete: false};
      this.live = true;
      this.holding = START;
      this.status.textContent = this.connected();
    }

    // once per screen frame, in place of a player's input
    sample() {
      const fight = this.current, world = this.screen.world;
      if (!this.live || !fight) return;
      const left = fight.frames - world.t, done = fight.end || this.over;
      if (this.holding) {
        if (left < this.holding && !done) { this.say(this.holding === START ? 'Starting…' : 'Waiting for the match…'); return; }
        this.holding = 0;
      }
      if (left <= 0) {
        if (done) this.fightOver(); else this.holding = REFILL;
        return;
      }
      if (left > BEHIND) this.skipping = true;
      else if (left <= CAUGHT || done && left <= BEHIND) this.skipping = false;
      try {
        if (this.skipping) this.skip(world, fight);
        else {
          this.step(world, fight);
          if (left > CAUGHT + 60 && world.t % 8 === 0 && world.t < fight.frames) this.step(world, fight);   // drift slowly back to two seconds
        }
        this.screen.presentNetplay();
      } catch (error) { this.finish(error.message); return; }
      this.say(this.skipping ? 'Catching up · ' + Math.ceil(left / 60) + ' s behind' : 'Live');
    }

    step(world, fight) {
      KINetplayRollback.play(world, fight.inputs[world.t]);
      const want = fight.checks.get(world.t);
      if (want === undefined) return;
      fight.checks.delete(world.t);
      if (KINetplayRollback.digest(world) !== want) throw Error('This PC is playing the match differently from the players, so watching has stopped.');
    }

    // fast-forward without the sounds and effects of every skipped frame, a few milliseconds at a time
    skip(world, fight) {
      const {onEvents, onImpact, onFighterCue} = world.options, none = () => {}, until = performance.now() + 9;
      Object.assign(world.options, {onEvents: onEvents && none, onImpact: onImpact && none, onFighterCue: onFighterCue && none});
      try { do this.step(world, fight); while (performance.now() < until && fight.frames - world.t > CAUGHT); }
      finally { Object.assign(world.options, {onEvents, onImpact, onFighterCue}); }
    }

    say(text) {
      const line = text + (this.watchers > 1 ? ' · ' + this.watchers + ' watching' : '');
      if (this.diagnostics.textContent !== line) this.diagnostics.textContent = line;
    }

    fightOver() {
      const {end, n} = this.current;
      this.live = false;
      this.lastPlayed = n;
      this.current = null;
      if (end) {
        this.score = [0, 1].map(i => Math.max(0, end.score?.[i] | 0));
        this.paintScore();
        this.status.textContent = this.connected() + ' · ' + (end.winner === 0 || end.winner === 1 ? this.nameOf(end.winner) + ' wins' : 'Draw');
      }
      this.diagnostics.textContent = '';
      if (this.fights.length) this.nextFight();
      else if (this.over) this.finish(this.over);
      else if (this.idle) this.showIdle();
    }

    leave() {
      this.close();
      const custom = new URLSearchParams(location.search).get('watchRelay');
      history.replaceState(null, '', location.pathname + (custom ? '?watchRelay=' + encodeURIComponent(custom) : ''));
      this.app.toMainMenu();
      const menu = this.app.screen;
      (menu.online = new KIOnlineMatches.Online(menu)).live();
    }
  }

  globalThis.KISpectate = {
    setting, list, link, linkFrom, Caster, WatchSession, encode, decode,
    open(app) {
      const session = new WatchSession(app, new URLSearchParams(location.search));
      session.open().catch(error => session.finish(error.message));
    },
  };
})();
