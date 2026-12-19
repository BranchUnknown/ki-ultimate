(() => {
  'use strict';

  // Offline preview rooms share a browser profile. No relay or network is needed.
  function localRelay(room, side) {
    const channel = new BroadcastChannel('ki-ultimate-preview-' + room);
    const id = crypto.randomUUID();
    let peer;
    const deliver = data => relay.onmessage?.({data: JSON.stringify(data)});
    const post = (to, kind, data) => channel.postMessage({from: id, to, kind, data});
    const relay = {
      readyState: WebSocket.OPEN,
      send: data => post(peer, 'data', data),
      close() {
        if (relay.readyState === WebSocket.CLOSED) return;
        relay.readyState = WebSocket.CLOSED;
        if (peer) post(peer, 'leave');
        channel.close();
        window.removeEventListener('pagehide', relay.close);
      }
    };
    window.addEventListener('pagehide', relay.close);
    channel.onmessage = ({data: message}) => {
      if (!message || typeof message.from !== 'string') return;
      if (!side && !peer && message.kind === 'join') {
        peer = message.from;
        post(peer, 'accept');
        deliver('host');
      } else if (side && !peer && message.to === id && message.kind === 'accept') {
        peer = message.from;
        deliver('guest');
      } else if (message.to === id && message.from === peer) {
        if (message.kind === 'data') relay.onmessage?.({data: message.data});
        if (message.kind === 'leave') relay.onclose?.({reason: 'Peer closed its window.'});
      }
    };
    queueMicrotask(() => side ? post(null, 'join') : deliver('waiting'));
    return relay;
  }

  // Lobby messages ride the relay as ['lobby', serial, text]: the text is URI-encoded JSON (the relay accepts only
  // those characters), one of
  //   {t:'sel', id, stage, color}  this player's character select cursor (fighter id, null on Random), its step
  //                                (0 grid, 1 colour list, 2 locked) and colour
  //   {t:'stagecur', id}           the host's stage select cursor;  {t:'stage', id}  the host's chosen stage
  //   {t:'hello', name, build}     on joining: this player's online name and build fingerprint
  //   {t:'ready', n, h}            fight n has loaded here (h: the world's hash at its first frame);  {t:'next', choice}  after a match: 'rematch' or 'select'
  const encode = message => encodeURIComponent(JSON.stringify(message));
  const decode = text => JSON.parse(decodeURIComponent(text));
  const SET = 2;   // wins that take a best-of-3 set

  // Online name (Online Matches > Online Name, localStorage kiu.onlineName): up to 16 letters, digits, spaces and . _ -
  // No accounts: it is a label the other player sees, nothing more.
  const NAME_KEY = 'kiu.onlineName';
  const cleanName = text => String(text ?? '').normalize('NFKC').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  globalThis.KINetplayName = {
    clean: cleanName,
    get() { try { return cleanName(localStorage.getItem(NAME_KEY)); } catch { return ''; } },
    set(name) { try { localStorage.setItem(NAME_KEY, cleanName(name)); } catch {} },
  };

  // Online Matches > Direct Connection (Beta), localStorage kiu.netplayDirect: on unless turned off (it falls back to the
  // relay either way). A link's ?direct=0 also turns it off for that room.
  globalThis.KINetplayDirectSetting = {
    get() { try { return localStorage.getItem('kiu.netplayDirect') !== 'off'; } catch { return true; } },
    set(on) { try { localStorage.setItem('kiu.netplayDirect', on ? 'on' : 'off'); } catch {} },
  };

  // Same build on both PCs: a fingerprint of the game scripts this page loaded (rollback needs identical code). Game
  // data and settings are checked per fight instead: each side's world at the first frame ({t:'ready', h}).
  let buildPrint = null;
  function fingerprint() {
    return buildPrint ??= (async () => {
      let hash = 2166136261;
      // the game's code under js/ (not js/ui/ menus, not optional asset scripts such as assets/holiday-cosmetics)
      const sources = [...document.scripts].map(script => script.src).filter(src => {
        if (!src) return false;
        const url = new URL(src);
        return url.origin === location.origin && url.pathname.startsWith('/js/') && !url.pathname.startsWith('/js/ui/');
      }).sort();
      for (const src of sources) {
        const text = await (await fetch(src, {cache: 'force-cache'})).text();
        for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
      }
      return (hash >>> 0).toString(16).padStart(8, '0');
    })().catch(() => 'unknown');
  }

  function relayOrigin(relay) {
    const url = new URL(relay);
    const local = ['localhost', '127.0.0.1'].includes(url.hostname);
    if (!(url.protocol === 'wss:' || (local && url.protocol === 'ws:')) ||
        url.username || url.password || url.search || url.hash || url.pathname !== '/') {
      throw Error('Use a secure relay origin such as wss://your-relay.onrender.com.');
    }
    return url;
  }

  const primaryRelay = 'wss://ki-ultimate-netplay-relay.onrender.com';
  const deployedFallback = 'wss://ki-ultimate-netplay-relay.bfstudioapp.workers.dev';
  let relayProbe;
  async function selectRelay(preferred) {
    if (preferred) return preferred;
    const query = new URLSearchParams(location.search);
    if (query.get('relay')) return query.get('relay');
    const fallback = query.get('relayFallback') || deployedFallback;
    if (!fallback) return primaryRelay;
    if (relayProbe && Date.now() < relayProbe.expires) return relayProbe.result;
    const result = (async () => {
      for (const [origin, timeout] of [[primaryRelay, 12000], [fallback, 8000]]) {
        try {
          const url = relayOrigin(origin);
          url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
          url.pathname = '/api/netplay/rooms';
          const response = await fetch(url, {cache: 'no-store', signal: AbortSignal.timeout(timeout)});
          if (response.ok && Array.isArray(await response.json())) return origin;
        } catch {}
      }
      return primaryRelay;
    })();
    relayProbe = {result, expires: Date.now() + 30000};
    return result;
  }

  class VersusSession {
    constructor(app, query) {
      this.app = app;
      this.guestRoom = query.get('room');
      this.side = this.guestRoom === null ? 0 : 1;
      this.scripted = query.get('scripted') === '1';                    // tests: no lobby, scripted inputs, an 8 second match
      this.bots = this.scripted || query.get('bots') === '1';            // tests through the lobby: scripted inputs
      this.matchSeconds = this.scripted ? 8 : Math.min(99, Math.max(0, Number(query.get('matchSeconds')) || 0));
      this.offline = query.get('offline') === '1';
      this.remoteRelay = query.get('relay');
      this.publicRoom = !!this.remoteRelay && !this.offline && query.get('public') === '1';
      this.delay = Math.min(250, Math.max(0, Number(query.get('delay')) || 0));
      // input delay in frames (inputDelay=0..8 in the link; the guest's invite carries the host's): 3 over the internet
      this.inputDelay = query.has('inputDelay') ? Math.min(8, Math.max(0, Math.round(Number(query.get('inputDelay'))) || 0))
        : this.remoteRelay ? 3 : 0;
      this.peer = false;          // the other player is in the room
      this.serial = 0;
      this.fight = 0;             // fights started in this room (both players count the same)
      this.selfReady = this.peerReady = -1;
      this.score = [0, 0];
      this.setOver = false;
      this.remoteSel = null;      // the other player's latest character select state
      this.pendingStage = null;   // the host's chosen stage, when it arrives before this player has picked
      // direct link (js/netplay/direct.js): match traffic peer to peer when it connects, else the relay; ?direct=0 = relay only
      this.directAllowed = query.get('direct') !== '0' && KINetplayDirectSetting.get();
      this.direct = null;
      this.early = [];            // this fight's direct-link messages that arrived before the match started here
      this.names = ['', ''];      // online names (KINetplayName); '' = none given
      this.names[this.side] = KINetplayName.get();
      this.build = null;          // this build's fingerprint, then checked against the peer's hello
      fingerprint().then(print => { this.build = print; this.hello(); });
    }

    // P1 / P2 or the player's online name
    nameOf(side) { return this.names[side] || 'P' + (side + 1); }

    connected() {
      return 'P' + (this.side + 1) + (this.names[this.side] ? ' ' + this.names[this.side] : '')
        + (this.names[this.remote] ? ' vs ' + this.names[this.remote] : '');
    }

    // the two PCs cannot play in sync: tell the other player why, then end the room
    refuse(why, tell = true) {
      if (this.ended) return;
      if (tell) this.lobby({t: 'refuse', why});
      this.finish(why === 'build'
        ? 'You and ' + this.nameOf(this.remote) + ' have different versions of KI Ultimate. Both of you need the same update to play online.'
        : 'This fight is set up differently on the two PCs (different game files or game settings), so it cannot stay in sync. Both of you need the same game data.');
    }

    hello() { if (this.peer && this.build) this.lobby({t: 'hello', name: this.names[this.side], build: this.build}); }

    get remote() { return this.side ^ 1; }

    async open() {
      const {app} = this;
      app.mode = 'versus';
      app.versusEngine = 'ultimate';
      app.nativeTesting = true;
      app.netplay = this;
      this.buildPanel();
      this.connect();
      if (this.scripted) {
        // test matches skip the lobby: KI1 Jago against KI2 Jago on the KI1 Bridge
        const pick = ['ki1_jago', 'ki2_jago'].map(id => {
          const char = KIRoster.cast.find(fighter => fighter.id === id);
          return {char, cpu: false, color: char.defaultColor};
        });
        pick.nativeStage = 'ki1:10';
        await this.startFight(pick);
      } else app.toSelect();
    }

    buildPanel() {
      this.panel = document.createElement('section');
      this.panel.className = 'nt-netplay';
      this.status = document.createElement('span');
      this.status.setAttribute('role', 'status');
      this.status.textContent = this.side ? 'Joining host…' : 'Opening room…';
      this.invite = document.createElement('a');
      this.invite.target = '_blank';
      this.invite.rel = 'noopener';
      this.invite.hidden = true;
      this.invite.textContent = 'Guest invite';
      this.copy = document.createElement('button');
      this.copy.type = 'button';
      this.copy.hidden = true;
      this.copy.tabIndex = -1;
      this.copy.textContent = 'Copy invite';
      this.copy.onclick = () => navigator.clipboard?.writeText(this.invite.href).then(() => { this.copy.textContent = 'Copied'; }, () => {});
      this.scoreLine = document.createElement('b');
      this.diagnostics = document.createElement('output');
      const leave = document.createElement('button');
      leave.type = 'button';
      leave.textContent = 'Leave';
      // a mouse click only: Space or Enter (also game buttons) must never press Leave while it has focus
      leave.tabIndex = -1;
      leave.onclick = event => { if (event.detail === 0) { leave.blur(); return; } this.leave(); };
      this.panel.append(this.status, this.invite, this.copy, this.scoreLine, this.diagnostics, leave);
      document.body.append(this.panel);
      this.paintScore();
    }

    paintScore() {
      const [a, b] = this.score;
      this.scoreLine.hidden = !a && !b;
      this.scoreLine.textContent = 'Set · ' + this.nameOf(0) + ' ' + a + ' – ' + b + ' ' + this.nameOf(1);
    }

    connect() {
      const room = this.guestRoom ?? crypto.randomUUID();
      const role = this.side ? 'guest' : 'host';
      const query = new URLSearchParams({room, role});
      for (const [key, value] of Object.entries(this.extraQuery || {})) query.set(key, value);   // rift rooms (js/netplay/rift.js)
      let endpoint = 'ws://' + location.host + '/api/netplay';
      if (this.remoteRelay) endpoint = relayOrigin(this.remoteRelay).origin + '/api/netplay';
      if (this.publicRoom) {
        query.set('public', '1');
        if (!this.side) {
          query.set('name', this.names[0]);
          query.set('inputDelay', this.inputDelay);
        }
      }
      const socket = this.socket = this.offline ? localRelay(room, this.side)
        : new WebSocket(endpoint + '?' + query);
      // a shared relay hears from each player every 4 seconds, even while the host waits for its guest: some
      // connections (phone tethering, local proxies) cut a WebSocket that is idle for about 10 seconds
      clearInterval(this.keepAlive);
      if (this.remoteRelay) this.keepAlive = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send('["ping",0,0]');
        else if (socket.readyState > WebSocket.OPEN) clearInterval(this.keepAlive);
      }, 4000);
      socket.onmessage = event => {
        try {
          if (this.ended || event.data === '["ping",0,0]') return;
          const message = JSON.parse(event.data);
          if (message === 'waiting' && !this.side && !this.peer) {
            const link = new URL(location.href);
            link.searchParams.set('room', room);
            this.invite.href = link.href;
            this.invite.hidden = this.copy.hidden = this.publicRoom;
            this.status.textContent = this.publicRoom ? 'Waiting for a player in the Public Lobby…'
              : this.offline ? 'Open the invite in a second window of this browser.'
              : 'Send the invite to your opponent.';
          } else if (message === role && !this.peer) {
            this.peer = true;
            this.invite.hidden = this.copy.hidden = true;
            this.status.textContent = this.connected();
            this.app.screen?.netPeerJoined?.();
            this.openDirect();
            this.hello();
            if (this.selfReady === this.fight) this.lobby({t: 'ready', n: this.fight, h: this.startHash});
            this.tryStart();
          } else if (Array.isArray(message) && message[0] === 'lobby' && typeof message[2] === 'string') {
            this.receiveLobby(decode(message[2]));
          } else if (Array.isArray(message)) {
            // match traffic: only while a match runs (the peer's last messages of a finished match are dropped)
            if (this.match && this.live) this.advance(() => this.match.receive(message));
          } else throw Error('Unexpected relay message');
        } catch (error) { this.finish(error.message); }
      };
      socket.onerror = () => {
        if (this.ended || socket !== this.socket) return;
        if (!this.side && !this.offline && !this.remoteRelay && !this.peer) {
          // The portable localhost server can serve game files without a host relay.
          this.offline = true;
          const url = new URL(location.href);
          url.searchParams.set('offline', '1');
          history.replaceState(null, '', url);
          this.connect();
        } else this.finish(this.publicRoom && this.side && !this.peer
          ? 'Could not join this public match. It may be full or closed. Leave to refresh the Public Lobby.'
          : this.remoteRelay ? 'Could not connect to the shared relay.'
          : 'Could not connect to the local relay.');
      };
      socket.onclose = event => {
        if (socket === this.socket) this.finish(event.reason && !/peer/i.test(event.reason) ? event.reason : 'Your opponent left the room.');
      };
    }

    // Match messages (input, hash, sync; never lobby ones) go on the direct link while it is open, tagged with the fight number ([fight, kind, frame, value]),
    // since that link does not keep order with the relay's lobby messages; otherwise on the relay.
    send(message) {
      const socket = this.socket;
      if (!socket) return;
      const fight = this.fight;
      const deliver = () => {
        if (message[0] !== 'lobby' && this.direct?.open && this.direct.send(JSON.stringify([fight, ...message]))) return;
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
      };
      if (message[0] === 'input' && this.delay) setTimeout(deliver, this.delay);
      else deliver();
    }

    openDirect() {
      if (this.direct || !this.directAllowed || this.offline) return;
      this.direct = new KINetplayDirect({
        side: this.side,
        signal: message => this.lobby(message),
        receive: data => this.receiveDirect(data),
        changed: (state, was) => {
          // the link dropped mid-match: anything it was carrying may be lost, so the recent match messages go again on
          // the relay (the peer ignores ones it already has)
          if (state === 'relay' && was === 'direct' && this.match && this.live) this.match.resend();
          this.paintLink();
        },
      });
      this.paintLink();
    }

    receiveDirect(data) {
      try {
        if (this.ended) return;
        const packet = JSON.parse(data);
        if (!Array.isArray(packet) || packet.length !== 4 || packet[0] !== this.fight) return;   // another fight's leftovers
        const message = packet.slice(1);
        if (!this.match) { if (this.early.length < 600) this.early.push(message); return; }
        if (this.live) this.advance(() => this.match.receive(message));
      } catch (error) { this.finish(error.message); }
    }

    get link() {
      const state = this.direct?.state;
      // Relay: the shared free server (limited monthly use), the fallback when no direct link connects
      return state === 'direct' ? 'Direct (beta)' : state === 'connecting' ? 'Connecting direct (beta)…' : 'Relay';
    }

    paintLink() {
      if (!this.match && this.diagnostics) this.diagnostics.textContent = this.peer && !this.offline ? 'Link · ' + this.link : '';
    }

    lobby(message) { if (this.peer) this.send(['lobby', this.serial++, encode(message)]); }

    receiveLobby(message) {
      const screen = this.app.screen;
      if (message.t === 'rtc') this.direct?.signalled(message);
      else if (message.t === 'hello') {
        this.names[this.remote] = cleanName(message.name);
        this.paintScore();
        screen?.netPeerJoined?.();
        const check = () => {
          if (!this.build) { setTimeout(check, 200); return; }
          if (message.build !== this.build) this.refuse('build');
        };
        check();
      }
      else if (message.t === 'sel') {
        this.remoteSel = message;
        screen?.netRemote?.(message);
      } else if (message.t === 'stagecur') screen?.netMirror?.(message.id);
      else if (message.t === 'stage' && typeof message.id === 'string') {
        this.pendingStage = message.id;
        // the guest already picked and waits on the stage select: the fight starts now
        if (this.side && this.pick && !this.pick.nativeStage) this.picked(this.pick);
      } else if (message.t === 'refuse' && (message.why === 'build' || message.why === 'setup')) {
        this.refuse(message.why, false);
      } else if (message.t === 'ready' && Number.isInteger(message.n)) {
        this.peerReady = message.n;
        this.peerStart = message.h;
        this.tryStart();
      } else if (message.t === 'next' && (message.choice === 'rematch' || message.choice === 'select')) {
        this.peerChoice = message.choice;
        if (!this.choice) this.status.textContent = message.choice === 'rematch' ? 'Your opponent wants a rematch.' : 'Your opponent wants to change fighters.';
        this.decide();
      }
    }

    // Character select (js/ui/select.js) calls this with the two fighters, the stage select with the stage as well
    // (main.js onPicked hands both here while a netplay room is open)
    picked(pick) {
      this.pick = pick;
      if (pick.nativeStage) {
        if (!this.side) this.lobby({t: 'stage', id: pick.nativeStage});
        this.startFight(pick);
      } else if (this.side && this.pendingStage) {
        pick.nativeStage = this.pendingStage;
        this.startFight(pick);
      } else this.app.screen = new KIStageSelect(this.app, pick);
    }

    // rematch: same fighters, colours and stage, so the loaded fight screen restarts in place (no reload)
    async startFight(pick, {rematch = false} = {}) {
      const {app} = this;
      this.pick = pick;
      this.fight++;
      this.match = null;
      this.live = false;
      this.choice = this.peerChoice = null;
      this.pendingStage = null;
      this.early = [];
      this.menu?.close();
      this.menu = null;
      if (this.setOver) { this.score = [0, 0]; this.setOver = false; this.paintScore(); }
      app.nativeTesting = true;
      pick.netplay = this;
      const fight = this.fight;
      let screen = this.screen;
      if (!rematch || !screen || screen.disposed || app.screen !== screen || !screen.world) {
        app.screen?.releaseTextures?.();
        screen = this.screen = app.screen = new KINativeTest(app, pick);
        screen.root.querySelector('[data-action="open-pause"]').hidden = true;
        screen.readoutHint.hidden = true;
        this.status.textContent = 'Loading rollback preview…';
        await screen.ready;
        if (screen.disposed || fight !== this.fight || this.ended) return;
        if (screen.loadError) throw Error(screen.loadError);
      }
      const world = screen.world;
      Object.assign(world.options, {modifiers: {}, airCaptures: false, zeroHealthCombos: false, balancedDanger: true, steadyScreen: true,
        enableRingOutPrototype: false});
      world.projectiles.reserved = null;
      if (this.matchSeconds) Object.assign(world.match.options, {seconds: this.matchSeconds, introFrames: 30, endFrames: 30});
      screen.playMatch();
      this.selfReady = fight;
      this.status.textContent = this.peer ? this.connected() + ' · waiting for your opponent to load' : 'Open the invite in a second browser.';
      this.startHash = KINetplayRollback.digest(world);
      this.lobby({t: 'ready', n: fight, h: this.startHash});
      this.tryStart();
    }

    // both players have loaded this fight: the rollback match starts
    tryStart() {
      if (this.match || !this.peer || this.ended || this.selfReady !== this.fight || this.peerReady !== this.fight) return;
      if (this.peerStart !== this.startHash) {
        this.refuse('setup');
        return;
      }
      this.match = new KINetplayRollback(this.screen.world, this.side, data => this.send(data), {delay: this.inputDelay});
      this.live = true;
      const early = this.early;
      this.early = [];
      for (const message of early) this.advance(() => this.match.receive(message));
      this.status.textContent = this.connected();
    }

    sample(pad) {
      if (!this.live) return;
      if (this.bots) {
        const frame = this.match.frame;
        const cycle = (frame + this.side * 13) % 64;
        pad = frame < 30 ? 0 : cycle < 24 ? (this.side ? 256 : 512)
          : cycle === 24 || cycle === 35 ? (this.side ? 32 : 4)
            : cycle >= 48 && cycle <= 53 ? 128 : 0;
      }
      try { this.advance(() => this.match.sample(pad)); }
      catch (error) { this.finish(error.message); }
    }

    advance(action) {
      const oldFrame = this.match.confirmed.t;
      action();
      const {confirmed, predicted, rollbacks, verifyingThrough, complete, hashes, peakReplay} = this.match;
      if (confirmed.t !== oldFrame) this.screen.presentNetplay();
      this.report = {confirmed: confirmed.t, predicted: predicted.t, verified: verifyingThrough, stalls: this.match.stalls,
        rollbacks, peakReplay, hash: hashes[confirmed.t], lastHit: confirmed.lastHit, complete};
      this.diagnostics.textContent = 'Frame ' + confirmed.t + ' · Verified ' + verifyingThrough + ' · Rollbacks ' + rollbacks
        + ' · Delay ' + this.match.delay + ' · Sync waits ' + this.match.stalls + (this.offline ? '' : ' · ' + this.link
          + (this.remoteRelay && this.link === 'Relay' ? ' (shared free server)' : ''));
      if (complete && this.live) this.matchOver(confirmed.match.winner);
    }

    // A verified match end: the set score, then Rematch / Character Select / Leave. Both players choose; the next fight
    // starts when both pick Rematch, otherwise both return to character select.
    matchOver(winner) {
      this.live = false;
      if (winner === 0 || winner === 1) this.score[winner]++;
      this.setOver = this.score.some(wins => wins >= SET);
      this.paintScore();
      this.status.textContent = winner === null ? 'Draw. Match verified.' : this.nameOf(winner) + ' wins. Match verified.';
      if (this.scripted) return;
      const [a, b] = this.score;
      const title = this.setOver ? this.nameOf(a > b ? 0 : 1) + ' wins the set ' + Math.max(a, b) + '–' + Math.min(a, b)
        : 'Set · ' + this.nameOf(0) + ' ' + a + ' – ' + b + ' ' + this.nameOf(1) + ' · best of 3';
      this.menu = new KIMenu(this.screen.root, title, [
        {label: this.setOver ? 'New Set' : 'Rematch', act: () => this.choose('rematch')},
        {label: 'Character Select', act: () => this.choose('select')},
        {label: 'Leave', act: () => this.leave()},
      ], {cls: 'nt-match-options'});
    }

    choose(choice) {
      this.choice = choice;
      this.menu?.close();
      this.menu = null;
      this.lobby({t: 'next', choice});
      this.status.textContent = 'Waiting for your opponent to choose…';
      this.decide();
    }

    decide() {
      if (!this.choice || !this.peerChoice || this.ended) return;
      if (this.choice === 'rematch' && this.peerChoice === 'rematch') {
        const pick = this.pick;
        this.status.textContent = 'Rematch!';
        this.startFight(pick, {rematch: true}).catch(error => this.finish(error.message));
      } else this.toSelect();
    }

    toSelect() {
      this.match = null;
      this.live = false;
      this.pick = null;
      this.pendingStage = null;
      this.remoteSel = null;
      this.choice = this.peerChoice = null;
      this.status.textContent = this.connected() + ' · choose your fighter';
      this.app.toSelect();
    }

    finish(message) {
      if (this.ended) return;
      this.close();
      this.status.textContent = message;
      this.invite.hidden = this.copy.hidden = true;
      this.menu?.close();
      this.menu = null;
      this.app.screen?.netPeerJoined?.();
    }

    close() {
      this.ended = true;
      this.live = false;
      this.direct?.close();
      clearInterval(this.keepAlive);
      if (this.socket?.readyState < WebSocket.CLOSING) this.socket.close();
    }

    leave() {
      this.close();
      history.replaceState(null, '', location.pathname);
      this.app.toMainMenu();
      if (this.publicRoom) {
        const menu = this.app.screen;
        (menu.online = new KIOnlineMatches.Online(menu)).lobby(this.remoteRelay);
      }
    }

    // main.js toMainMenu: the room ends with the netplay screens
    dispose() {
      this.close();
      this.menu?.close();
      this.panel?.remove();
      if (this.app.netplay === this) this.app.netplay = null;
    }
  }

  globalThis.KINetplayVersus = {
    relayOrigin,
    selectRelay,
    Session: VersusSession,   // js/netplay/rift.js builds its invasion fights on it
    fingerprint,
    open(app) {
      const session = new VersusSession(app, new URLSearchParams(location.search));
      session.open().catch(error => session.finish(error.message));
    }
  };
})();
