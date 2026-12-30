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
  //   {t:'hello', name, build, version, assists}  on joining: this player's online name, build fingerprint, version label
  //                                (shown only when the builds differ; missing from older versions) and assists on or off
  //   {t:'watchers', n}            from the host: how many spectators there are (js/netplay/spectate.js)
  //   {t:'away'}                 the receiver stopped responding, so the sender ended the match
  //   {t:'ready', n, h, a}         fight n has loaded here (h: the world's hash at its first frame, a: assists on);  {t:'next', choice}  after a match: 'rematch' or 'select'
  const encode = message => encodeURIComponent(JSON.stringify(message));
  const decode = text => JSON.parse(decodeURIComponent(text));
  const SET = 2;   // wins that take a best-of-3 set
  // An opponent who goes silent while still connected (a frozen or minimized game): said after SILENT_NOTE, and the
  // match ends after SILENT_LIMIT. LOAD_LIMIT: how long a loaded player waits for the other one to load the fight.
  // AWAY_GAP: this game not running for that long counts as having been away.
  const SILENT_NOTE = 5000, SILENT_LIMIT = 20000, LOAD_LIMIT = 120000, AWAY_GAP = 2000;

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

  // This copy's version as Options > Updates shows it ('1.0.4-beta 20261219.f0c12876'), for the different versions message
  const cleanVersion = text => String(text ?? '').replace(/[^\w .+-]/g, '').trim().slice(0, 48);
  let versionPrint = null;
  function versionLabel() {
    return versionPrint ??= (async () => {
      const response = await fetch('/api/update/status', {cache: 'no-store', signal: AbortSignal.timeout(3000)});
      if (!response.ok) return '';
      const {version} = await response.json();   // no version.json: a development copy
      return cleanVersion(version?.version ? version.version + ' ' + (version.build || '') : 'development copy');
    })().catch(() => '');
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
      const teamSize=Number(query.get('teamSize'));
      this.team=[3,4,5].includes(teamSize)?new KITeamElimination(teamSize):null;
      this.draftGeneration=0;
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
      this.assists = [false, false];
      this.assists[this.side] = this.ownAssists();   // who plays with assists on
      this.versions = ['', ''];   // both players' version label and fingerprint, for the different versions message
      Promise.all([fingerprint(), versionLabel()]).then(([print, version]) => {
        this.version = version;
        this.versions[this.side] = this.describe(version, print);
        this.build = print;
        this.hello();
      });
    }

    // P1 / P2 or the player's online name
    nameOf(side) { return this.names[side] || 'P' + (side + 1); }

    describe(version, print) { return (version || 'version unknown') + ' [' + (/^[a-f0-9]{8}$/.test(print) ? print : '?') + ']'; }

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
          + ' You: ' + (this.versions[this.side] || '?') + '. ' + this.nameOf(this.remote) + ': ' + (this.versions[this.remote] || '?') + '.'
        : 'This fight is set up differently on the two PCs (different game files or game settings), so it cannot stay in sync. Both of you need the same game data.');
    }

    hello() { if (this.peer && this.build) this.lobby({t: 'hello', name: this.names[this.side], build: this.build, version: this.version, assists: this.assists[this.side]}); }

    // Simplified Combat / Simplified Specials (Easy Reach) work online too. Both players and anyone watching see who has
    // them on (paintScore). Read again before every fight: the settings can change between fights, never during one.
    ownAssists() { return !!(globalThis.KIAccess && (KIAccess.simpleCombat & 1 || KIAccess.simpleSpecials)); }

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
      this.assistLine = document.createElement('span');
      this.assistLine.className = 'nt-assists';
      this.assistLine.hidden = true;
      this.diagnostics = document.createElement('output');
      const leave = document.createElement('button');
      leave.type = 'button';
      leave.textContent = 'Leave';
      // a mouse click only: Space or Enter (also game buttons) must never press Leave while it has focus
      leave.tabIndex = -1;
      // the host's: spectators (js/netplay/spectate.js); a private room is watchable only once its link is copied
      this.watchLink = document.createElement('button');
      this.watchLink.type = 'button';
      this.watchLink.hidden = true;
      this.watchLink.tabIndex = -1;
      this.watchLink.textContent = 'Copy watch link';
      this.watchLink.onclick = () => {
        this.caster ||= new KISpectate.Caster(this);
        if (this.selfReady === this.fight && this.match && !this.caster.fight) this.caster.start();
        if (this.match) this.caster.frames(this.match);
        navigator.clipboard?.writeText(KISpectate.link(this.caster.id)).then(() => { this.watchLink.textContent = 'Watch link copied'; }, () => {});
      };
      this.watching = document.createElement('span');
      this.watching.hidden = true;
      leave.onclick = event => { if (event.detail === 0) { leave.blur(); return; } this.leave(); };
      this.panel.append(this.status, this.invite, this.copy, this.scoreLine, this.assistLine, this.diagnostics, this.watchLink, this.watching, leave);
      document.body.append(this.panel);
      this.paintScore();
    }

    // spectators: the host of an ordinary online room streams the match (never a rift, a preview or a test match)
    openToSpectators() {
      if (this.side || this.team || this.constructor !== VersusSession || this.offline || this.scripted || !this.remoteRelay || !globalThis.KISpectate) return;
      if (this.publicRoom && KISpectate.setting.get()) this.caster ||= new KISpectate.Caster(this);
      this.watchLink.hidden = this.publicRoom && !this.caster;
    }

    showWatchers(count) {
      if (this.ended) return;
      this.watching.hidden = !count;
      this.watching.textContent = count + ' watching';
      if (!this.side) this.lobby({t: 'watchers', n: count});
    }

    paintScore() {
      const on = [0, 1].filter(i => this.assists[i]);
      this.assistLine.hidden = !on.length;
      this.assistLine.textContent = on.length ? 'Assists on: ' + on.map(i => this.nameOf(i)).join(', ') : '';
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
          if (Array.isArray(message)) this.heard = true;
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
            if (this.selfReady === this.fight) this.lobby({t: 'ready', n: this.fight, h: this.startHash, a: this.assists[this.side]});
            this.tryStart();
          } else if (Array.isArray(message) && message[0] === 'lobby' && typeof message[2] === 'string' && message[2][0] !== '~') {
            this.receiveLobby(decode(message[2]));
          } else if (Array.isArray(message)) {
            if (message[0] === 'lobby') message.splice(0, 3, 'move', message[1], String(message[2]).slice(1));   // an assist's move (send)
            // match traffic: only while a match runs (the peer's last messages of a finished match are dropped)
            if (this.match && this.live) this.advance(() => this.match.receive(message));
          } else throw Error('Unexpected relay message');
        } catch (error) { this.finish(error.message); }
      };
      socket.onerror = () => {
        if (this.ended || socket !== this.socket) return;
        if (this.brokeWhileAway) { this.wentAway(); return; }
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
        if (!this.ended && socket === this.socket && event.wasClean === false && this.brokeWhileAway) this.wentAway();
        else if (socket === this.socket) this.finish(event.reason && !/peer/i.test(event.reason) ? event.reason : 'Your opponent left the room.');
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
        // relays only know the ten button bits as an input: an assist's move goes as a lobby text marked with ~
        const relayed = message[0] === 'move' ? ['lobby', message[1], '~' + message[2]] : message;
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(relayed));
      };
      if ((message[0] === 'input' || message[0] === 'move') && this.delay) setTimeout(deliver, this.delay);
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
        this.heard = true;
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
      else if (message.t === 'away') {
        if (this.ended || this.menu) return;
        this.wentAway();
      }
      else if (message.t === 'hello') {
        this.names[this.remote] = cleanName(message.name);
        this.versions[this.remote] = this.describe(cleanVersion(message.version), message.build);
        this.assists[this.remote] = message.assists === true;
        this.paintScore();
        screen?.netPeerJoined?.();
        const check = () => {
          if (!this.build) { setTimeout(check, 200); return; }
          if (message.build !== this.build) this.refuse('build');
          else this.openToSpectators();
        };
        check();
      }
      else if (message.t === 'watchers' && this.side && Number.isInteger(message.n) && message.n >= 0 && message.n < 100) {
        this.showWatchers(message.n);
      } else if (message.t === 'sel') {
        if(this.team&&(message.generation!==this.draftGeneration||this.team.filled||
          this.team.draftSide!==this.remote||message.draft!==this.team.drafted))return;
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
        this.assists[this.remote] = message.a === true;
        this.paintScore();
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
    async startFight(pick, {rematch = false, replacement = false} = {}) {
      const {app} = this;
      this.pick = pick;
      this.fight++;
      this.match = null;
      this.live = false;
      this.resultMoviePending = null;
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
      if(replacement)screen.switchTeamFighters(pick);
      else if (!rematch || !screen || screen.disposed || app.screen !== screen || !screen.world) {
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
      if(this.matchSeconds){
        world.match.options.seconds=this.matchSeconds;
        if(!replacement)Object.assign(world.match.options,{introFrames:30,endFrames:30});
      }
      if(!replacement)screen.playMatch();
      else world.match.remaining=world.match.options.seconds*60;
      this.selfReady = fight;
      this.status.textContent = this.peer ? this.connected() + ' · waiting for your opponent to load' : 'Open the invite in a second browser.';
      this.startHash = KINetplayRollback.digest(world);
      if (!this.spectating) this.assists[this.side] = this.ownAssists();
      this.paintScore();
      this.lobby({t: 'ready', n: fight, h: this.startHash, a: this.assists[this.side]});
      this.tryStart();
      const waiting = () => !this.ended && !this.match && this.peer && this.fight === fight && this.peerReady !== fight;
      // the second look: a timer that ran late (this PC was asleep) lets the messages that waited arrive first
      setTimeout(() => { if (waiting()) setTimeout(() => { if (waiting()) this.peerGone(); }, 3000); }, LOAD_LIMIT);
    }

    // the opponent is connected but no longer playing: they are told, and the match ends
    peerGone() {
      this.lobby({t: 'away'});
      this.finish(this.nameOf(this.remote) + ' stopped responding.');
    }

    // this game was the one that stopped (the rift counts it as a loss: js/netplay/rift.js)
    wentAway() {
      this.forfeit = true;
      this.finish('Your game stopped responding, so the match ended.');
    }

    // The connection broke while this game itself was not running (left in the background, asleep): no message from the
    // opponent can say so, and it is not the opponent who left.
    get brokeWhileAway() {
      const now = performance.now();
      return this.live && (now - (this.sampledAt ?? now) >= AWAY_GAP || now - (this.awayAt ?? -Infinity) < 10000);
    }

    // Counts only while this game is running itself (sample is called every frame), so a player whose own game was
    // frozen or minimized never claims the match.
    peerSilent() {
      const now = performance.now(), gap = now - (this.sampledAt ?? now), step = Math.min(250, gap);
      if (gap >= AWAY_GAP) this.awayAt = now;
      this.sampledAt = now;
      if (this.heard) {
        if (this.silence >= SILENT_NOTE) this.status.textContent = this.connected();
        this.heard = false;
        this.silence = 0;
        return false;
      }
      this.silence += step;
      if (this.silence >= SILENT_LIMIT) { this.peerGone(); return true; }
      if (this.silence >= SILENT_NOTE) {
        const text = this.nameOf(this.remote) + ' is not responding. The match ends in ' + Math.ceil((SILENT_LIMIT - this.silence) / 1000) + '.';
        if (this.status.textContent !== text) this.status.textContent = text;
      }
      return false;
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
      this.heard = true;
      this.silence = 0;
      this.sampledAt = this.awayAt = undefined;
      this.caster?.start();
      const early = this.early;
      this.early = [];
      for (const message of early) this.advance(() => this.match.receive(message));
      this.status.textContent = this.connected();
    }

    sample(pad) {
      if (!this.live || this.peerSilent()) return;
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
      if (confirmed.t !== oldFrame) {
        this.caster?.frames(this.match);
        this.screen.presentNetplay();
      }
      this.report = {confirmed: confirmed.t, predicted: predicted.t, verified: verifyingThrough, stalls: this.match.stalls,
        rollbacks, peakReplay, hash: hashes[confirmed.t], lastHit: confirmed.lastHit, complete};
      this.diagnostics.textContent = 'Frame ' + confirmed.t + ' · Verified ' + verifyingThrough + ' · Rollbacks ' + rollbacks
        + ' · Delay ' + this.match.delay + ' · Sync waits ' + this.match.stalls + (this.offline ? '' : ' · ' + this.link
          + (this.remoteRelay && this.link === 'Relay' ? ' (shared free server)' : ''));
      if (complete && this.live) this.matchOver(confirmed.match.winner);
    }

    // A verified match end: the set score, then Rematch / Character Select / Leave. Both players choose; the next fight
    // starts when both pick Rematch, otherwise both return to character select.
    matchOver(winner,presented=false) {
      this.live = false;
      if(!presented&&!this.scripted&&!this.spectating&&!this.screen.teamContinues(this.screen.world)){
        this.resultMoviePending={winner};return;
      }
      this.screen.stopNoMercyAudio();
      if(this.team){
        const remaining=this.team.complete(winner,this.screen.world.actors);
        if(this.team.winner===undefined){
          this.startFight(this.team.pick(this.pick.nativeStage),{replacement:true}).catch(error=>this.finish(error.message));
          return;
        }
        const victor=this.team.winner,title=victor===null?'Team Draw':this.nameOf(victor)+' wins Team Elimination';
        this.status.textContent=title+' · Match verified';
        if(!this.scripted)this.menu=new KIMenu(this.screen.root,title,[
          {label:'Rematch Teams',act:()=>this.choose('rematch')},
          {label:'Choose Teams',act:()=>this.choose('select')},
          {label:'Leave',act:()=>this.leave()}
        ],{cls:'nt-match-options',subtitle:'Fighters left · '+remaining[0]+' / '+remaining[1]});
        return;
      }
      if (winner === 0 || winner === 1) this.score[winner]++;
      this.setOver = this.score.some(wins => wins >= SET);
      this.caster?.end(winner);
      this.paintScore();
      this.status.textContent = winner === null ? 'Draw. Match verified.' : this.nameOf(winner) + ' wins. Match verified.';
      if (this.scripted) return;
      const [a, b] = this.score;
      const title = this.setOver ? this.nameOf(a > b ? 0 : 1) + ' wins the set ' + Math.max(a, b) + '–' + Math.min(a, b)
        : 'Set · ' + this.nameOf(0) + ' ' + a + ' – ' + b + ' ' + this.nameOf(1) + ' · best of 3';
      this.menu = new KIMenu(this.screen.root, title, KINerdStats.add([
        {label: this.setOver ? 'New Set' : 'Rematch', act: () => this.choose('rematch')},
        {label: 'Character Select', act: () => this.choose('select')},
        {label: 'Leave', act: () => this.leave()},
      ], this.screen, this), {cls: 'nt-match-options'});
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
        if(this.team){
          if(this.team.winner!==undefined)this.team.reset();
          this.startFight(this.team.pick(this.pick.nativeStage),{replacement:true}).catch(error=>this.finish(error.message));
          return;
        }
        const pick = this.pick;
        this.status.textContent = 'Rematch!';
        this.startFight(pick, {rematch: true}).catch(error => this.finish(error.message));
      } else this.toSelect();
    }

    toSelect() {
      if(this.team){this.team=new KITeamElimination(this.team.size);this.draftGeneration++;}
      this.caster?.idle();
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
      this.caster?.close();
      if (this.watchLink) this.watchLink.hidden = this.watching.hidden = true;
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
    fallbackRelay: deployedFallback,   // Cloudflare: also where spectating runs (js/netplay/spectate.js)
    selectRelay,
    Session: VersusSession,   // js/netplay/rift.js builds its invasion fights on it
    fingerprint,
    open(app) {
      const session = new VersusSession(app, new URLSearchParams(location.search));
      session.open().catch(error => session.finish(error.message));
    }
  };
})();
