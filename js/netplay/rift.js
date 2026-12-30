// Rift Invasions (docs/rift-invasions-design.md). Ultimate Ladder only, never the Classic games.
//  * The invaded player: while Rift Invasions is on (Online Matches › Online Settings, on by default), an Ultimate
//    Ladder or Rift Collapse run (not Survival) holds a rift room open on the relay (tools/render-relay/rift.js) with its online name,
//    Rift Shard level, difficulty and rung. When an invader steps in, the run's next VS screen (the ladder tower) shows
//    "The rift opens and a new challenger steps through." and the invader's name, and the fight starts: no declining.
//    Never on the rival or boss rungs, never mid-fight or in a menu. Afterwards the ladder goes on where it was.
//    The room stays open for the whole run, also while the run cannot be invaded (its invasions are used up): an
//    invader who joins then is queued and steps through at the first VS screen where the rift is open again.
//  * CPU invaders: at a VS screen with no online invader in, a random chance (higher the better the run is going:
//    win streak, no losses, difficulty) that a CPU shadow steps through instead: a random KI1 / KI2 fighter in the black
//    Shadow costume. Same stakes as an online invader (smaller rewards), a limit of their own per run (the same size: they
//    never use up an online invasion); works offline too. Not on
//    the online records.
//  * The invader: Online Matches › Rift Invasion lists the players on a ladder run, priority first (those who can be
//    invaded now, then (the most shards at risk, then the
//    highest difficulty), picks one, chooses a fighter, and waits (queued) for the target's next VS screen. Invading needs
//    Rift Invasions on (your own runs open to invaders) and puts up a stake of STAKE banked shards; each invasion
//    then keeps the setting on for OWED more ladder fights.
//  * Rift Shards (a currency): every ladder win earns shards on any difficulty (EARN: 1 on Very Easy … 6 on Extreme,
//    more above), past DAILY_CPU a day only 1 a win. A run's shards are AT RISK until it is cleared, which banks them
//    for good; a game over or quitting loses them. Rifts with more at risk are invaded first and may be invaded once
//    per 25 at risk (others once per run). A defender who wins gains DEFEND; an invader who wins gets the stake back,
//    INVADE_WIN and a STEAL share of the defender's shards at risk (STEAL_CAP at most), which the defender loses.
//  * Rift Collapse plays by the ladder's rules (its continues are free, so only the instability reaching 100% loses the
//    run's shards). Survival: its wins earn shards (by the CPU's climbing difficulty), every boss win (each 10th fight)
//    banks them, a loss loses what is still at risk; CPU shadows only (at its VS screens), no online invaders.
// The fight itself is an ordinary rollback match (js/netplay/versus.js Session): same build and same setup checked on
// both PCs, inputs verified frame by frame. Records stay on this PC (kiu.riftRecord) until leaderboards exist.
(() => {
  'use strict';
  const RELAY = 'wss://ki-ultimate-netplay-relay.onrender.com';
  const SETTING = 'kiu.riftInvasions', RECORD = 'kiu.riftRecord';
  const WAIT_LIMIT = 15 * 60 * 1000, QUEUE_LIMIT = 60 * 60 * 1000, CARD_MS = 4600;
  // the Rift Shard economy (starting values; see the header)
  const STAKE = 10, INVADE_WIN = 15, DEFEND = 25, STEAL = .25, STEAL_CAP = 50, DAILY_CPU = 100, OWED = 3, PER_INVASION = 25;
  const EARN = difficulty => difficulty <= 5 ? Math.max(1, difficulty + 1) : 6 + (difficulty - 5);
  const stolen = atRisk => Math.min(STEAL_CAP, Math.floor(atRisk * STEAL));
  const WALLET = 'kiu.riftShards';
  const TEXT = 'The rift opens and a new challenger steps through.';
  const t = text => globalThis.KILang?.t ? KILang.t(text) : text;
  const read = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };

  // ---- settings, relay, records ----
  // the netplay pieces rifts build on (versus.js Session / relayOrigin / fingerprint, the online name); without them no rift opens
  const ready = () => !!(globalThis.KINetplayVersus?.Session && KINetplayVersus.relayOrigin && KINetplayVersus.fingerprint && globalThis.KINetplayName);
  const enabled = () => read(SETTING, true) !== false;
  // Off is refused while invasions you made are still owed ladder fights with your own rift open
  const setEnabled = on => { if (!on && wallet().owed > 0) return false; write(SETTING, !!on); if (!on) closeHost(); return true; };
  function relayOverride() {
    let r = new URLSearchParams(location.search).get('relay');
    try { r ||= localStorage.getItem('kiu.riftRelay'); } catch {}
    return r;
  }
  const relay = () => relayOverride() || RELAY;
  const selectRelay = () => KINetplayVersus.selectRelay(relayOverride());
  function record() {
    const r = read(RECORD, {}) || {}, n = v => Number.isInteger(v) && v >= 0 ? v : 0, list = v => Array.isArray(v) ? v.slice(-50) : [];
    return {won: n(r.won), lost: n(r.lost), defenses: n(r.defenses), captures: n(r.captures), bestBanked: n(r.bestBanked), trophies: list(r.trophies), banked: list(r.banked)};
  }
  function bump(change) { const r = record(); change(r); write(RECORD, r); return r; }
  // the banked shards (kiu.riftShards): {banked, day, today (CPU shards earned on that day), owed (ladder fights still
  // owed with your rift open after invading)}
  const today = () => new Date().toISOString().slice(0, 10);
  function wallet() {
    const w = read(WALLET, {}) || {}, n = v => Number.isInteger(v) && v >= 0 ? v : 0;
    return {banked: n(w.banked), day: typeof w.day === 'string' ? w.day : '', today: n(w.today), owed: n(w.owed)};
  }
  function spend(change) { const w = wallet(); change(w); w.banked = Math.max(0, w.banked); w.owed = Math.max(0, w.owed); write(WALLET, w); return w; }
  const recordLine = (r = record(), w = wallet()) => 'Rift Shards ' + w.banked + ' banked · Invasions ' + r.won + '–' + r.lost + ' · Steals ' + r.captures + ' · Defenses ' + r.defenses + (r.bestBanked ? ' · Best run ' + r.bestBanked : '');
  const charById = id => globalThis.KIRoster?.cast.find(c => c.id === id) || null;
  // only the original KI1 and KI2 fighters (the select's first two rows) fight in rifts: a custom fighter the other PC
  // does not have would break the match
  const original = ch => !!ch && (ch.row === 0 || ch.row === 1) && (ch.game === 1 || ch.game === 2) && !ch.standalone;
  const levelName = level => globalThis.KIUltimateLadder?.LEVELS?.[level] || 'Level ' + level;

  // ---- Rift Shards on a run (app.ladderRun.rift: streak, atRisk, invasions) ----
  function state(run) { const s = run.rift ||= {streak: 0, atRisk: 0, invasions: 0, shadows: 0}; s.atRisk ??= 0; s.shadows ??= 0; return s; }
  function shard(run) { return run ? state(run).atRisk : 0; }   // the shards at risk on this run
  const fightNo = run => run.survival ? run.wins : run.rung;   // fights won so far (Survival) or the ladder rung
  const allowed = run => 1 + Math.floor(shard(run) / PER_INVASION);
  // the crystal's look for an amount (shardSvg brightens at 3, 6, 9)
  const tier = n => n >= 100 ? 9 : n >= 40 ? 6 : n >= 15 ? 3 : 1;
  // a ladder win: EARN shards for the difficulty, 1 a win once DAILY_CPU have come from the CPU today
  function earn(run, difficulty = run.difficulty) {
    let got = 0;
    spend(w => { if (w.day !== today()) { w.day = today(); w.today = 0; } got = w.today >= DAILY_CPU ? 1 : Math.min(EARN(difficulty), DAILY_CPU - w.today); w.today += got; });
    state(run).atRisk += got;
    return got;
  }
  // online invaders: the ladder and Rift Collapse (VS screens); CPU shadows (cpu): Survival too, between fights
  function eligible(run, cpu = false) {
    const r = run?.current;
    return !!run && (cpu || !run.survival) && !run.over && !run.collapsed && !run.cleared && !!r && r.kind !== 'rival' && r.kind !== 'boss' && !r.skullRoom && original(run.player?.char) && state(run)[cpu ? 'shadows' : 'invasions'] < allowed(run);
  }
  // a run other players can see and queue for: not over, and with a fight still ahead that can be invaded
  const invadable = r => !!r && r.kind !== 'rival' && r.kind !== 'boss';
  function live(run) {
    return !!run && !run.survival && !run.over && !run.collapsed && !run.cleared && !!run.current && original(run.player?.char) &&
      (invadable(run.current) || !!run.rungs?.slice(run.rung).some(invadable));
  }
  // can it be invaded now, and if not, the shards at risk it takes (0: only this fight is in the way)
  function status(run) {
    const s = state(run), used = s.invasions >= allowed(run);
    return {open: eligible(run), need: used ? s.invasions * PER_INVASION : 0, shard: s.atRisk};
  }
  // Survival: each win earns by the difficulty of the fight just won (it climbs every 10 wins); each boss win (every 10th
  // fight) banks the shards at risk; the loss that ends the run loses the rest
  function survivalResult(run, outcome) {
    const s = state(run), fighter = run.player.char.id;
    if (outcome === 'won') {
      s.streak++;
      run.riftEarned = earn(run,Math.min(5,run.tier(run.wins)));
      if (run.wins % 10 === 0 && s.atRisk) {
        const banked = s.atRisk; s.atRisk = 0;
        run.riftBanked = banked; run.riftBankedTotal = (run.riftBankedTotal || 0) + banked;
        spend(w => { w.banked += banked; });
        bump(r => { r.banked.push({level: banked, difficulty: run.difficulty, fighter, date: Date.now()}); r.bestBanked = Math.max(r.bestBanked, run.riftBankedTotal); });
        globalThis.KIPlayerKey?.submit({board: 'rift-shard', difficulty: run.difficulty, value: run.riftBankedTotal, fighter});   // the run's total so far
      } else run.riftBanked = 0;
    } else if (outcome === 'over') {
      s.streak = 0; run.riftLost = s.atRisk; s.atRisk = 0;
      if (run.wins > run.startWins) globalThis.KIPlayerKey?.submit({board: 'survival', difficulty: run.difficulty, value: run.wins, fighter});
    }
  }
  // js/ui/ultimate-ladder.js matchOver, once per ladder fight
  function ladderResult(run, outcome) {
    if (!run) return;
    if (run.survival) return survivalResult(run, outcome);
    if (outcome === 'cleared' || outcome === 'over' || outcome === 'collapsed') closeHost('over');
    const s = state(run);
    if (enabled()) spend(w => { w.owed--; });   // a ladder fight with your rift open pays off an invasion you made
    if (outcome === 'won' || outcome === 'cleared') {
      s.streak++;
      run.riftEarned = earn(run);
      if (outcome === 'cleared') {
        const banked = s.atRisk;
        run.riftBanked = banked; s.atRisk = 0;
        if (banked) {
          spend(w => { w.banked += banked; });
          bump(r => { r.banked.push({level: banked, difficulty: run.difficulty, fighter: run.player.char.id, date: Date.now()}); r.bestBanked = Math.max(r.bestBanked, banked); });
        }
        // the leaderboards: the clear (time, losses; not Rift Collapse's) and the shards it banked
        const fighter = run.player.char.id, key = globalThis.KIPlayerKey;
        if (!run.collapse) key?.submit({board: 'ladder', difficulty: run.difficulty, mode: run.freeplay ? 'free' : 'challenge', value: (run.finishedAt || Date.now()) - run.startedAt, losses: run.losses, fighter});
        if (banked) key?.submit({board: 'rift-shard', difficulty: run.difficulty, value: banked, fighter});
      }
    } else if (outcome === 'lost') s.streak = 0;
    else if (outcome === 'over' || outcome === 'collapsed') { s.streak = 0; run.riftLost = s.atRisk; s.atRisk = 0; }   // game over / the rift collapsed: the run's shards are lost
  }

  // ---- styles ----
  const STYLE = `
.rift-badge{position:absolute;left:300px;top:10px;z-index:6;display:flex;flex-direction:row;align-items:center;gap:14px;white-space:nowrap;font:700 22px/1.2 var(--menu-font,system-ui);letter-spacing:.06em;text-transform:uppercase;color:#e9d8ff;text-shadow:0 0 8px #7a2cff,0 2px 2px #000;pointer-events:none}
.rift-badge .shard{display:flex;align-items:center;gap:8px;padding:4px 12px 4px 8px;border:1px solid #b07cff;border-radius:3px;background:linear-gradient(90deg,#2a0b4dcc,#5a1d9ccc);box-shadow:0 0 14px #8e4dffaa}
.rift-badge .state{position:absolute;left:750px;top:12px;display:flex;flex-direction:column;font-size:17px;opacity:.9}   /* right of the portraits, above the time stream */
.rift-card{position:absolute;inset:0;z-index:40;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:radial-gradient(ellipse at center,#3b0d6ee6 0%,#12021fee 55%,#000 100%);color:#f3e8ff;text-align:center;animation:rift-in .5s ease-out both;font-family:var(--menu-font,system-ui)}
.rift-card .tear{width:min(60vw,640px);height:8px;border-radius:50%;background:radial-gradient(#fff,#c69bff 40%,#6c1cff 70%,transparent);box-shadow:0 0 40px 12px #8b44ff;animation:rift-tear 1.2s ease-out both}
.rift-card .line{max-width:80vw;font:700 clamp(20px,3vw,34px)/1.25 var(--menu-font,system-ui);letter-spacing:.04em;text-shadow:0 0 12px #9a5cff,0 3px 3px #000}
.rift-card .who{font:800 clamp(34px,6vw,72px)/1 var(--menu-font,system-ui);letter-spacing:.08em;text-transform:uppercase;color:#fff;text-shadow:0 0 18px #b583ff,0 0 40px #7a2cff,0 4px 4px #000;animation:rift-who 1s .9s ease-out both}
.rift-card .sub{font:600 18px/1.3 var(--menu-font,system-ui);opacity:.85;animation:rift-who 1s 1.3s ease-out both}
.rift-card .stake{animation:rift-who 1s 1.1s ease-out both}
.rift-card.steady,.rift-card.steady *{animation:none!important}
.rift-wait{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:radial-gradient(ellipse at center,#2a0a4f 0%,#0b0214 70%);color:#ecdfff;font-family:var(--menu-font,system-ui);text-align:center}
.rift-wait h2{margin:0;font:800 40px/1 var(--menu-font,system-ui);letter-spacing:.1em;text-shadow:0 0 16px #8b44ff}
.rift-wait p{margin:0;max-width:70vw;font-size:20px;line-height:1.35}
.rift-wait .hint{font-size:15px;opacity:.7}
@keyframes rift-in{from{opacity:0}to{opacity:1}}
@keyframes rift-tear{from{transform:scaleX(.05);opacity:0}to{transform:scaleX(1);opacity:1}}
@keyframes rift-who{from{opacity:0;transform:scale(1.3)}to{opacity:1;transform:none}}`;
  function style() { if (document.getElementById('rift-style')) return; const s = document.createElement('style'); s.id = 'rift-style'; s.textContent = STYLE; document.head.appendChild(s); }
  function card(root, app, who, sub, level = 0) {
    style();
    const el = document.createElement('div');
    el.className = 'rift-card' + (app.reduceFlashing ? ' steady' : '');
    el.setAttribute('role', 'alert');
    el.innerHTML = '<div class="tear"></div><div class="line"></div><div class="who"></div><div class="sub"></div>';
    el.querySelector('.line').textContent = t(TEXT);
    el.querySelector('.who').textContent = who;
    el.querySelector('.sub').textContent = sub || '';
    if (level) el.querySelector('.sub').insertAdjacentHTML('beforebegin', '<div class="stake">' + shardSvg(tier(level), 96) + '</div>');
    root.appendChild(el);
    app.sfxReady?.(1).then(p => p?.command(0x1568, 'announcer')).catch(() => {});   // the announcer's challenger call
    return el;
  }

  // ---- the fight: a rollback match on the versus.js session ----
  let Session = null;
  function sessionClass() {
    if (Session) return Session;
    Session = class RiftSession extends KINetplayVersus.Session {
      // side 0 = the invaded player (the rift's host), 1 = the invader
      constructor(app, {side, room = null, mine = null, target = null}) {
        const q = new URLSearchParams({relay: target?.relay || relay()});
        if (side) q.set('room', room);
        super(app, q);
        // the room id: both sides sign "rift:<room>" for the leaderboards (the relay reports the agreed result)
        this.riftRoom = side ? room : crypto.randomUUID();
        if (!side) this.guestRoom = this.riftRoom;   // versus.js connects the host with this id instead of a new one
        globalThis.KIPlayerKey?.get();
        this.mine = mine; this.target = target; this.invader = null; this.fighting = false; this.done = false;
      }
      async begin(extra) {
        this.buildPanel();
        this.panel.classList.add('rift');
        this.panel.hidden = true;
        if (!this.side) {
          [this.remoteRelay, extra.build] = await Promise.all([selectRelay(), KINetplayVersus.fingerprint()]);
        }
        this.extraQuery = {rift: '1', ...extra};
        if (this.ended) return;
        this.connect();
        const socket = this.socket, handle = socket.onmessage;
        socket.addEventListener('open', () => { if (this.pendingCard) this.updateCard(this.pendingCard); });   // a card change while connecting
        socket.onmessage = event => { const was = this.peer; handle(event); if (!was && this.peer && !this.ended) this.joined(); };
      }
      joined() {
        if (this.side) { this.lobby({t: 'invader', id: this.mine.id, color: this.mine.color, name: this.names[1]}); waitScreen?.paint('joined'); }
      }
      // a new card while waiting (shard, rung): the relay updates the rift list
      updateCard(c) {
        this.pendingCard = c;
        // the build fingerprint is only known once begin() has worked it out
        if (this.peer || this.socket?.readyState !== WebSocket.OPEN || !this.extraQuery?.build) return;
        this.socket.send(JSON.stringify(['rift', 0, encodeURIComponent(JSON.stringify({...c, build: this.extraQuery.build}))]));
        this.pendingCard = null;
      }
      receiveLobby(message) {
        if (message.t === 'invader' && !this.side && !this.invader) {
          const char = charById(message.id);
          if (!original(char)) { this.refuse('setup'); return; }
          this.invader = {id: char.id, color: Math.max(0, Math.min(15, message.color | 0))};
          this.names[1] ||= KINetplayName.clean(message.name);   // the versus hello can come later than this
          hostArrived();
          this.sendStatus();
          if (!this.fighting && this.run && towerScreen(this.app)) badge(this.app.screen, this.run);   // "… is queued to invade"
        } else if (message.t === 'rift-status' && this.side && !this.fighting) {
          const n = v => Math.max(0, Math.min(9999, v | 0));
          this.targetStatus = {open: message.open !== false, need: n(message.need), shard: n(message.shard)};
          waitScreen?.paint('joined');
        } else if (message.t === 'rift-over' && this.side && !this.fighting) {
          const who = this.nameOf(0);
          this.finish(message.why === 'past' ? who + ' is past the last fight that can be invaded.' : who + '’s ladder run is over.');
        } else if (message.t === 'rift-fight' && this.side && !this.fighting) this.guestFight(message);
        else super.receiveLobby(message);
      }
      // the invaded player's side: tells a queued invader whether the rift is open
      sendStatus() { if (this.invader && this.run && !this.fighting) this.lobby({t: 'rift-status', ...status(this.run)}); }
      // both sides build the same pick from fighter ids, colours and the stage
      pickFrom(p0, p1, stage) {
        const a = charById(p0.id), b = charById(p1.id);
        if (!original(a) || !original(b)) { this.refuse('setup'); return null; }
        const pick = [{char: a, color: p0.color, cpu: false}, {char: b, color: p1.color, cpu: false}];
        pick.nativeStage = stage;
        return pick;
      }
      // the invaded player's side, at its VS screen after the rift card
      hostFight(run) {
        const stage = /^ki[12]:\d+$/.test(run.current?.stageId || '') ? run.current.stageId : 'ki1:10';
        this.stake = {shard: shard(run), level: run.difficulty, rung: run.rung + 1};
        const p0 = {id: run.player.char.id, color: run.player.color | 0};
        state(run).invasions++;
        this.lobby({t: 'rift-fight', p0, p1: this.invader, stage, ...this.stake});
        this.fight0(this.pickFrom(p0, this.invader, stage));
      }
      guestFight(m) {
        this.stake = {shard: Math.max(0, Math.min(9999, m.shard | 0)), level: m.level | 0, rung: m.rung | 0};
        const pick = this.pickFrom(m.p0 || {}, m.p1 || {}, typeof m.stage === 'string' ? m.stage : 'ki1:10');
        if (!pick) return;
        this.fighting = true;
        spend(w => { w.banked -= STAKE; w.owed += OWED; });   // the invader's stake, and ladder fights owed with their own rift open
        this.paid = true;
        const who = this.nameOf(0);
        waitScreen?.close();
        const el = card(this.app.ui, this.app, 'You enter ' + (this.names[0] ? who + '’s' : 'their') + ' world',
          (this.stake.shard ? this.stake.shard + ' shards at risk. Win to take ' + stolen(this.stake.shard) + ' of them. ' : 'Fight ' + this.stake.rung + ' · ' + levelName(this.stake.level) + '. ') + 'Your stake: ' + STAKE + ' shards.', this.stake.shard);
        setTimeout(() => { el.remove(); this.fight0(pick); }, CARD_MS);
      }
      fight0(pick) {
        if (!pick || this.ended) return;
        const {app} = this;
        this.fighting = true;
        if (!(app.screen instanceof KINativeTest)) app.screen?.leave?.();   // the ladder tower / waiting screen
        app.mode = 'versus'; app.versusEngine = 'ultimate'; app.nativeTesting = true; app.netplay = this;
        this.panel.hidden = false;
        this.startFight(pick).catch(error => this.finish(error.message));
      }
      // a verified result (both PCs agree, frame for frame)
      // the agreed result to the relay, which reports it to the leaderboards once both sides sent the same one
      async sendResult(winner) {
        const k = await globalThis.KIPlayerKey?.get();
        if (!k || this.socket?.readyState !== WebSocket.OPEN) return;
        const run = this.app.ladderRun;
        const value = {winner, key: k.key, sig: await k.sign('rift:' + this.riftRoom), name: KINetplayName.get(),
          fighter: this.side ? this.mine?.id : run?.player?.char?.id, shard: this.stake?.shard || 0, difficulty: this.stake?.level || 0};
        if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(['rift-result', 0, encodeURIComponent(JSON.stringify(value))]));
      }
      matchOver(winner) {
        this.live = false; this.done = true;
        if (winner === 0 || winner === 1) this.sendResult(winner).catch(() => {});
        const won = winner === this.side, stake = this.stake?.shard || 0, take = stolen(stake), other = this.nameOf(this.remote);
        let title, subtitle;
        if (!this.side) {
          const run = this.app.ladderRun, s = run && state(run);
          if (winner === 1) { if (s) { s.streak = 0; s.atRisk = Math.max(0, s.atRisk - take); } bump(r => r.lost++); title = take ? 'Shards Stolen' : 'The Invader Wins';
            subtitle = other + (take ? ' took ' + take + ' of your shards at risk. Your streak starts over.' : ' won. Your run goes on.'); }
          else if (winner === 0) { if (s) s.atRisk += DEFEND; bump(r => { r.won++; r.defenses++; }); title = 'Invader Repelled';
            subtitle = other + ' is cast back through the rift. +' + DEFEND + ' shards at risk' + (run ? ' (' + shard(run) + ')' : '') + '.'; }
          else { title = 'Draw'; subtitle = 'The rift closes. Your run goes on.'; }
          subtitle += ' Next: your ladder fight.';
        } else {
          if (winner === 1) { spend(w => { w.banked += STAKE + INVADE_WIN + take; }); bump(r => { r.won++; if (take) { r.captures++; r.trophies.push({name: other, level: take, difficulty: this.stake.level, date: Date.now()}); } });
            title = take ? 'Shards Stolen' : 'Invasion Won'; subtitle = 'You beat ' + other + ' in their own world: your stake back, +' + INVADE_WIN + (take ? ' and ' + take + ' stolen shards' : ' shards') + '.'; }
          else if (winner === 0) { bump(r => r.lost++); title = 'Repelled'; subtitle = other + ' cast you back through the rift. Your ' + STAKE + '-shard stake is lost.'; }
          else { spend(w => { w.banked += STAKE; }); title = 'Draw'; subtitle = 'The rift closes. Your stake comes back.'; }
        }
        this.status.textContent = title + '. Match verified.';
        const items = this.side
          ? [{label: 'Invade Again', act: () => this.leave(true)}, {label: 'Main Menu', act: () => this.leave()}]
          : [{label: 'Return to the Ladder', act: () => this.leave()}];
        this.menu = new KIMenu(this.screen.root, title, KINerdStats.add(items, this.screen, this), {cls: 'nt-match-options', subtitle: subtitle + '\n' + recordLine()});
      }
      // the end of the room: an error, the other player leaving, or a choice after the result
      finish(message) {
        if (this.ended) return;
        if (this.done) { this.close(); return; }
        const fighting = this.fighting;
        super.finish(message);
        if (!this.side) hostEnded(this, fighting, message);
        else guestEnded(this, fighting, message);
      }
      leave(again = false) {
        this.close();
        if (!this.side) { backToLadder(this); return; }
        this.dispose();
        this.app.toMainMenu();
        if (again) openInvadeMenu(this.app.screen);
      }
    };
    return Session;
  }

  // ---- the invaded player (host) ----
  const host = {session: null, run: null, app: null, poll: 0};
  function cardFor(run) { return {name: KINetplayName.get(), shard: shard(run), level: run.difficulty, rung: run.rung + 1, open: eligible(run) ? 1 : 0}; }
  // why: what a queued invader is told ('over': the run ended, 'past': no fight left that can be invaded)
  function closeHost(why = 'over') {
    clearInterval(host.poll); host.poll = 0;
    const s = host.session; host.session = null; host.run = null;
    if (s && !s.fighting) { if (s.invader) s.lobby({t: 'rift-over', why}); s.close(); s.panel?.remove(); }
  }
  const towerScreen = app => app.screen instanceof globalThis.KIUltimateLadderScreen && app.screen.view === 'tower' && !app.screen.disposed;
  // js/ui/ultimate-ladder.js show(): every ladder tower (the VS screen before each fight)
  function tower(app, screen) {
    const run = app.ladderRun;
    if (!run) { closeHost(); return; }
    badge(screen, run);
    if (run.survival) { closeHost(); if (cpuRoll(run)) cpuInvade(app, run, screen); return; }   // Survival: CPU shadows only
    if (host.session && host.run !== run) closeHost();
    if (!ready() || !enabled() || !live(run)) closeHost(enabled() && !live(run) ? 'past' : 'over');
    else if (!host.session) openHost(app, run);
    else { host.session.updateCard(cardFor(run)); host.session.sendStatus(); }
    // no online invader who can step in now: maybe a CPU shadow (the rift stays open behind it)
    if (!(host.session?.invader && eligible(run)) && cpuRoll(run)) { cpuInvade(app, run, screen); return; }
    if (host.session?.invader) hostArrived();
  }
  // this run's room on the relay, listed (and queued for) until the run ends
  function openHost(app, run) {
    const session = host.session = new (sessionClass())(app, {side: 0});
    host.run = session.run = run; host.app = app;
    session.begin(cardFor(run)).catch(() => { if (host.session === session) host.session = null; });
  }
  // the Rift Shard: a violet crystal that brightens with its level (1–2 dim, 3–5 bright, 6–8 cracked with light, 9+ gold-rimmed)
  let shardIds = 0;
  function shardSvg(level, size = 40) {
    const id = 'rs' + (++shardIds), tier = level >= 9 ? 3 : level >= 6 ? 2 : level >= 3 ? 1 : 0;
    const [deep, mid, rim] = [['#2a0b55', '#6a35c9', '#9c74e8'], ['#3a0c78', '#8f4dff', '#c9a6ff'], ['#45108f', '#a463ff', '#e6d2ff'], ['#4a1290', '#b06cff', '#ffd27a']][tier];
    const glow = [3, 5, 7, 9][tier];
    const cracks = tier >= 2 ? '<path d="M20 9 L22 22 L18 31 M22 22 L27 27" stroke="#fff" stroke-width="1.1" fill="none" opacity=".9"/>' : '';
    return '<svg class="rift-shard-icon" viewBox="0 0 40 56" width="' + size * 40 / 56 + '" height="' + size + '" aria-hidden="true">' +
      '<defs><linearGradient id="' + id + 'g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".25" stop-color="' + rim + '"/>' +
      '<stop offset=".6" stop-color="' + mid + '"/><stop offset="1" stop-color="' + deep + '"/></linearGradient>' +
      '<filter id="' + id + 'f" x="-60%" y="-40%" width="220%" height="180%"><feGaussianBlur stdDeviation="' + glow / 2 + '" result="b"/>' +
      '<feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>' +
      '<g filter="url(#' + id + 'f)">' +
      '<polygon points="20,1 31,16 27,46 19,55 11,43 8,17" fill="url(#' + id + 'g)" stroke="' + rim + '" stroke-width="' + (tier === 3 ? 1.6 : 1) + '"/>' +
      '<polygon points="20,1 31,16 21,23 8,17" fill="#fff" opacity=".28"/>' +
      '<polygon points="21,23 31,16 27,46 19,55" fill="#000" opacity=".22"/>' +
      '<polyline points="8,17 21,23 19,55" fill="none" stroke="' + rim + '" stroke-width=".7" opacity=".8"/>' + cracks + '</g></svg>';
  }
  function badge(screen, run) {
    if (!screen?.root) return;
    style();
    screen.root.querySelector('.rift-badge')?.remove();
    const level = shard(run), can = ready() && enabled() && live(run), {open, need} = status(run), queued = can && !open && host.session?.run === run && host.session.invader ? host.session.nameOf(1) : '';
    if (!level && !can) return;
    const el = document.createElement('div');
    el.className = 'rift-badge';
    el.innerHTML = (level ? '<span class="shard"></span>' : '') + (can ? '<div class="state"><span class="open"></span>' + (queued ? '<span class="open queued"></span>' : '') + '</div>' : '');
    if (level) {
      el.querySelector('.shard').innerHTML = shardSvg(tier(level), 48) + '<span></span>';
      el.querySelector('.shard span').textContent = t('Rift Shards') + ' · ' + level + ' ' + t('at risk');
    }
    if (can) el.querySelector('.open').textContent = t(open ? 'The rift is open' : need ? 'The rift opens again at ' + need + ' shards at risk' : 'The rift is closed for this fight');
    if (queued) el.querySelector('.queued').textContent = t(queued + ' is queued to invade');
    screen.root.appendChild(el);
  }
  // an invader is in: the card and the fight at this run's next VS screen with the rift open (now, if it is showing and no menu is open)
  function hostArrived() {
    const s = host.session, app = host.app;
    if (!s?.invader || s.fighting) return;
    clearInterval(host.poll); host.poll = 0;
    const go = () => {
      if (host.session !== s || s.ended || s.fighting) { clearInterval(host.poll); host.poll = 0; return; }
      const screen = app.screen;
      if (!towerScreen(app) || screen.menu || !eligible(host.run)) return;   // never on the rival / boss VS screens
      clearInterval(host.poll); host.poll = 0;
      s.fighting = true;
      screen.menu = {step() {}, close() {}, paint() {}};   // the VS screen's input is off from here: no declining
      card(screen.root, app, s.nameOf(1), (charById(s.invader.id)?.name || '').toUpperCase() + ' · ' + stakes(host.run, DEFEND), shard(host.run));
      app.stopCustom?.();
      setTimeout(() => { if (host.session === s && !s.ended) s.hostFight(host.run); }, CARD_MS);
    };
    host.poll = setInterval(go, 400);
    go();
  }
  function backToLadder(session) {
    const app = session.app;
    session.dispose();
    if (host.session === session) { host.session = null; host.run = null; }
    app.netplay = null; app.mode = 'ultimate-ladder'; app.versusEngine = 'ultimate'; app.nativeTesting = true;
    if (app.ladderRun) KIUltimateLadderUI.show(app); else app.toMainMenu();
  }
  function hostEnded(session, fighting, message) {
    const app = session.app;
    if (!fighting) {   // the rift dropped while waiting (relay restart, an invader who left): it opens again in a moment
      if (host.session === session) { host.session = null; host.run = null; clearInterval(host.poll); host.poll = 0; }
      session.panel?.remove();
      const run = session.run;
      setTimeout(() => { if (run && app.ladderRun === run && !host.session && ready() && enabled() && live(run)) openHost(app, run); }, 15000);
      return;
    }
    const run = app.ladderRun;
    if (session.forfeit) {   // this game stopped responding: the same loss as losing the fight
      const take = stolen(session.stake?.shard || 0), s = run && state(run);
      if (s) { s.streak = 0; s.atRisk = Math.max(0, s.atRisk - take); }
      bump(r => r.lost++);
      session.menu = new KIMenu(session.screen?.root || app.ui, 'Fight Forfeited', [{label: 'Return to the Ladder', act: () => backToLadder(session)}],
        {cls: 'nt-match-options', subtitle: message + ' It counts as a loss' + (take ? ': ' + take + ' of your shards at risk are gone' : '') + '. Your streak starts over.'});
      return;
    }
    // mid-fight: the invader left, so the invaded player keeps their run and their shard
    bump(r => r.won++);
    if (run) state(run).atRisk += DEFEND;
    session.menu = new KIMenu(session.screen?.root || app.ui, 'The Invader Fled', [{label: 'Return to the Ladder', act: () => backToLadder(session)}],
      {cls: 'nt-match-options', subtitle: (message || 'The connection was lost.') + ' The win is yours: +' + DEFEND + ' shards at risk.'});
  }

  // ---- CPU invaders ----
  // the chance at one VS screen: 6%, +3% a win in the streak (up to 10), +4% with no losses, +2% a difficulty past Normal; 45% at most
  function cpuChance(run) {
    const s = state(run);
    return Math.min(.45, .06 + .03 * Math.min(10, s.streak) + (run.losses ? 0 : .04) + .02 * Math.max(0, Math.min(7, run.difficulty - 2)));
  }
  // once per rung, from the second fight on, while Rift Invasions is on and the run could be invaded (?riftcpu=1: always)
  function cpuRoll(run, rng = Math.random) {
    const s = state(run);
    if (!enabled() || !eligible(run, true) || fightNo(run) < 1 || s.cpuRolled === fightNo(run)) return false;
    s.cpuRolled = fightNo(run);
    return new URLSearchParams(location.search).get('riftcpu') === '1' || rng() < cpuChance(run);
  }
  // a random original fighter, never a boss or your own fighter
  function cpuFighter(run, rng = Math.random) {
    const list = (globalThis.KIRoster?.cast || []).filter(c => original(c) && !/^ki[12]_(eyedol|gargos)$/.test(c.id) && c.id !== run.player?.char?.id);
    return list[Math.floor(rng() * list.length)] || null;
  }
  // the challenger card's line: the streak, the shards at risk and what a defense earns
  const stakes = (run, reward) => t('Streak ' + state(run).streak + ' · ' + shard(run) + ' shards at risk · Defend: +' + reward);
  const cpuReward = run => 2 * EARN(run.difficulty);   // a CPU shadow repelled (a human invader pays DEFEND)
  function cpuInvade(app, run, screen) {
    const ch = cpuFighter(run);
    if (!ch) return false;
    screen.menu = {step() {}, close() {}, paint() {}};   // the VS screen's input is off from here: no declining
    const level = shard(run);
    state(run).shadows++;
    setTimeout(() => {
      if (app.screen !== screen || screen.disposed) return;
      card(screen.root, app, t('Shadow') + ' ' + ch.name.toUpperCase(), KIRoster.gameTag(ch) + ' · ' + stakes(run, cpuReward(run)), level);
      app.stopCustom?.();
      setTimeout(() => { if (app.screen === screen && !screen.disposed) cpuFight(app, run, ch, level); }, CARD_MS);
    }, 700);
    return true;
  }
  function cpuFight(app, run, ch, level) {
    app.screen?.leave?.(); app.screen?.releaseTextures?.();
    const screen = app.screen = new KINativeTest(app, run.riftPick(ch));
    screen.riftCpu = {char: ch, stake: level};
    screen.ready.then(() => { if (app.screen === screen && !screen.loadError) screen.playMatch(); });
  }
  // js/ui/ultimate-ladder.js matchOver for a CPU invader's fight: the Rift Shard's stakes, then back to the same rung
  function cpuOver(screen) {
    const app = screen.app, run = app.ladderRun, w = screen.world, winner = w.match.winner, {char, stake} = screen.riftCpu, s = run && state(run);
    w.match.paused = true;
    if (screen.ladderOutcome === undefined && s) {
      screen.ladderOutcome = winner === 0 ? 'repelled' : winner === 1 ? 'lost' : 'draw';
      if (winner === 1) { s.streak = 0; s.atRisk = Math.max(0, s.atRisk - stolen(stake)); } else if (winner === 0) s.atRisk += cpuReward(run);
    }
    // whole English sentences, translated once (strings-1-0-4.js has them as patterns around the name and numbers)
    const who = 'Shadow ' + char.name.toUpperCase(), take = stolen(stake);
    const [title, line] = winner === 0 ? [t('Shadow Repelled'), t(who + ' is cast back through the rift. +' + cpuReward(run) + ' shards at risk (' + shard(run) + ').')]
      : winner === 1 ? [take ? t('Shards Stolen') : t('The Shadow Wins'), t((take ? who + ' took ' + take + ' of your shards at risk. ' : '') + 'Your streak starts over.')]
      : [t('Draw'), t('The rift closes.')];
    const next = {label: run?.survival ? t('Return to Survival') : t('Return to the Ladder'), act: () => KIUltimateLadderUI.show(app)};
    screen.showMenu(title, [next], null, {cls: 'nt-match-options', subtitle: line + ' ' + (run?.survival ? t('Next: your Survival fight.') : t('Next: your ladder fight.'))});
  }

  // ---- the invader (guest) ----
  let waitScreen = null;
  class WaitScreen {
    constructor(app, target, session) {
      style();
      this.app = app; this.target = target; this.session = session; this.prev = 0xFFFF; this.since = Date.now();
      app.ui.innerHTML = '';
      this.root = document.createElement('div');
      this.root.className = 'rift-wait';
      this.root.innerHTML = '<h2>THE RIFT</h2><p class="msg"></p><p class="hint">Press B, Escape or Back to step out of the rift.</p>';
      app.ui.appendChild(this.root);
      this.paint('connecting');
      this.timer = setInterval(() => { if (Date.now() - this.since > (session.targetStatus?.open === false ? QUEUE_LIMIT : WAIT_LIMIT) && !session.fighting) session.finish('The rift closed: ' + this.who() + ' did not reach a fight in time.'); }, 2000);
    }
    who() { return this.target.name || 'Your target'; }
    paint(phase, text) {
      const msg = this.root.querySelector('.msg'), s = this.session.targetStatus;
      if (phase === 'joined') this.since = Date.now();   // news from the target
      msg.textContent = text || (phase === 'connecting' ? 'Stepping into ' + this.who() + '’s rift…'
        : s && !s.open ? 'You are in the queue. ' + this.who() + (s.need ? ' cannot be invaded yet: their rift opens again at ' + s.need + ' shards at risk (' + s.shard + ' now). You step through as soon as it does.'
          : ' cannot be invaded during this fight. You step through as soon as their rift opens.')
        : 'You are in. You step through at ' + this.who() + '’s next VS screen (if they are mid-fight, when it ends).');
    }
    step(pads) {
      const B = KIInput.BTN, w = pads[0] | pads[1], nw = w & ~this.prev; this.prev = w;
      if (this.session.fighting) return;
      if (nw & (B.A | B.Select)) { this.close(); this.session.close(); this.session.dispose(); this.app.toMainMenu(); openInvadeMenu(this.app.screen); }
    }
    draw() {}
    close() { clearInterval(this.timer); this.root.remove(); if (waitScreen === this) waitScreen = null; }
    leave() { this.close(); }
  }
  function guestEnded(session, fighting, message) {
    const app = session.app;
    if (!fighting) { waitScreen?.paint('ended', message + ' Press B to choose another rift.'); return; }
    const choices = [{label: 'Invade Again', act: () => session.leave(true)}, {label: 'Main Menu', act: () => session.leave()}];
    if (session.forfeit) {   // this game stopped responding: the stake is lost
      bump(r => r.lost++);
      session.menu = new KIMenu(session.screen?.root || app.ui, 'Fight Forfeited', choices,
        {cls: 'nt-match-options', subtitle: message + ' It counts as a loss' + (session.paid ? ': your ' + STAKE + '-shard stake is gone' : '') + '.'});
      return;
    }
    bump(r => r.won++);
    if (session.paid) spend(w => { w.banked += STAKE; });
    session.menu = new KIMenu(session.screen?.root || app.ui, 'They Fled the Rift', choices,
      {cls: 'nt-match-options', subtitle: (message || 'The connection was lost.') + ' The win is yours. Your stake comes back (nothing stolen: the fight did not finish).'});
  }
  // Online Matches › Rift Invasion: the players on a ladder run with this build, those who can be invaded now first. A relay
  // from before the queue leaves out "open" (the wait screen then says how things stand) and players with someone queued
  async function openInvadeMenu(mm, selection = 0) {
    if (!mm?.root || !ready()) return;
    mm.menu?.close();
    const back = () => (mm.online ||= new KIOnlineMatches.Online(mm)).open(2);
    // invading needs your own runs open to invaders and a stake to put up
    const w = wallet(), lock = !enabled() ? 'Turn on Rift Invasions (Online Settings) to invade: only players whose own runs can be invaded may invade others.'
      : w.banked < STAKE ? 'Invading puts up a stake of ' + STAKE + ' banked Rift Shards; you have ' + w.banked + '. Earn shards by winning Ultimate Ladder fights and bank them by clearing the ladder.' : '';
    const show = (rifts, status) => {
      const items = [
        {label: 'Refresh Rifts', act: () => openInvadeMenu(mm, 0), info: 'Look again for open rifts.'},
        ...(rifts || []).map(r => ({
          label: (r.name || 'A player') + ' · ' + (r.taken ? 'Queue Full' : r.open === false ? 'Rift Closed' : r.open ? 'Rift Open' : 'Fight ' + r.rung),
          act: () => invade(mm.app, r), disabled: !!lock || !!r.taken,
          info: (r.shard ? r.shard + ' shards at risk · ' : '') + levelName(r.level) + ' · Fight ' + r.rung + '\n' + (lock || (r.taken ? 'Another player is already queued for this run. Look again later.' : (r.open === false ? 'They cannot be invaded yet: choose your fighter to queue, and you step through as soon as their rift opens.\n' : '') + 'Stake: ' + STAKE + ' banked shards (you have ' + w.banked + '). Win: your stake back, +' + INVADE_WIN + (r.shard ? ' and ' + stolen(r.shard) + ' of their shards at risk' : '') + '. Lose: the stake. Afterwards your own rift stays open for ' + OWED + ' ladder fights. Choose your fighter, then wait for their next VS screen. They cannot decline.')),
        })),
        {label: 'Back to Online Matches', act: back},
      ];
      mm.menu?.close();
      mm.menu = new KIMenu(mm.root, 'RIFT INVASION', items, {cls: 'online-matches-menu', page: 8, onCancel: back, subtitle: (lock ? lock + '\n' : '') + status + '\n' + recordLine()});
      if (items[selection] && !items[selection].disabled) { mm.menu.i = selection; mm.menu.paint(); }
    };
    show(null, 'Looking for open rifts…');
    const loading = mm.menu;
    try {
      const [origin, build] = await Promise.all([selectRelay(), KINetplayVersus.fingerprint()]);
      const url = KINetplayVersus.relayOrigin(origin);
      url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
      url.pathname = '/api/netplay/rifts';
      url.searchParams.set('build', build);
      const response = await fetch(url, {cache: 'no-store', signal: AbortSignal.timeout(60000)});
      if (!response.ok) throw Error('unavailable');
      const rifts = (await response.json()).filter(r => r && /^[0-9a-f-]{36}$/i.test(r.id) && Number.isInteger(r.shard))
        .map(r => ({...r, relay: origin}));
      if (mm.menu === loading) show(rifts, rifts.length === 1 ? '1 player is on a ladder run. Choose them to step in, or to queue until they can be invaded.'
        : rifts.length ? rifts.length + ' players are on a ladder run. Choose one to step in, or to queue until they can be invaded.' : 'No one is on an Ultimate Ladder run right now. Choose Refresh Rifts to look again.');
    } catch { if (mm.menu === loading) show([], 'Could not reach the rifts. Choose Refresh Rifts to try again.'); }
  }
  // the invader picks a fighter (the single-player select), then steps in
  function invade(app, target) {
    app.sfxStop?.(); app.menuMusic = 0;
    app.mode = 'ultimate-ladder'; app.versusEngine = 'ultimate'; app.classicGame = null; app.nativeTesting = true; app.ladderRun = null;
    app.riftInvade = target;
    app.toSelect();
  }
  // main.js onPicked while app.riftInvade is set
  function invadePicked(app, pick) {
    const target = app.riftInvade; app.riftInvade = null;
    const p = pick[0];
    if (!original(p?.char) || !enabled() || wallet().banked < STAKE) { app.toMainMenu(); openInvadeMenu(app.screen); return; }   // the select offers only the originals
    const session = new (sessionClass())(app, {side: 1, room: target.id, mine: {id: p.char.id, color: p.color | 0}, target});
    session.names[0] = target.name || '';
    app.screen?.releaseTextures?.();
    app.screen = waitScreen = new WaitScreen(app, target, session);
    session.begin({}).catch(error => session.finish(error.message));
  }
  // main.js toMainMenu: a run that ends closes its rift (a rift fight hands back through backToLadder instead)
  function leftToMenu(app) {
    app.riftInvade = null;
    if (host.session && !host.session.fighting) closeHost();
    waitScreen?.close();
  }

  globalThis.KIRift = Object.freeze({original, wallet, STAKE, OWED, EARN, stolen, cpuChance, cpuRoll, cpuFighter, cpuOver, shardSvg, enabled, setEnabled, relay, record, recordLine, shard, eligible, live, status, allowed, ladderResult, tower, openInvadeMenu, invadePicked, leftToMenu,
    TEXT, _host: host});
})();
