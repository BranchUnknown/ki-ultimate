// Ultimate Ladder: sequencing, run state and reward rules (docs/ultimate-ladder.md). No DOM; needs KIRoster.
(function () {
'use strict';
const RUNGS = 10, REGULAR = 5, RIVAL_RUNG = 5;
// Identities: the same character in both games counts once (T.J. Combo / Combo too).
const identity = (id) => { const key = id.replace(/^ki[12]_/, ''); return key === 'tjcombo' ? 'combo' : key; };
const TIERS = Object.freeze([
  Object.freeze(['glacius', 'thunder', 'tusk', 'maya', 'cinder']),
  Object.freeze(['jago', 'orchid', 'combo', 'kimwu', 'riptor']),
  Object.freeze(['fulgore', 'spinal', 'sabrewulf']),
]);
const RUNG_TIERS = Object.freeze([0, 0, 0, 1, 1, 2, 2]);
const RIVALS = Object.freeze({ thunder: 'tusk', tusk: 'thunder', cinder: 'kimwu', kimwu: 'cinder', riptor: 'maya', maya: 'riptor' });
// The Christmas-timeline fighters (Ultimate-only) meet the version of themselves from the timeline they were pulled into.
// Their rival fight is in the Ultratech Christmas Workshop; they have no Shadow skin or arcade ending of their own (the
// ladder plays a short Christmas ending instead: js/ui/ultimate-ladder.js SantaEnding).
const SANTA_RIVALS = Object.freeze({ ultimate_santa_jago: 'ki2_jago', ultimate_santa_jago1: 'ki2_jago', ultimate_santa_orchid: 'ki1_orchid' });
const WORKSHOP = 'ultimate:christmas-workshop';
// Custom fighters (imported: not a KI1 / KI2 / Christmas fighter) have no other-timeline self or rival pair: their rival
// rung is always KI2 Jago in his rival Shadow skin, and they have no arcade ending slot.
const CUSTOM_RIVAL = 'ki2_jago';
const isCustom = (id) => !/^(ki[12]_|ultimate_santa_)/.test(id);
const BOSSES = Object.freeze({ 1: 'ki1_eyedol', 2: 'ki2_gargos' });
const LEVELS = Object.freeze(['Very Easy', 'Easy', 'Normal', 'Hard', 'Very Hard', 'Extreme', 'Extreme+', 'Extreme++', 'Insanity', 'Insanity+']);
// Beyond Extreme (Ultimate Ladder only, never Survival or versus): the CPU plays at Extreme (its arcade skill is already
// at the original game's maximum, 50) and the fight itself is stacked against you. Each level opens by clearing the one
// before it (rewards: 'ultimateLevel:n'), and each keeps everything the levels below it add:
//   Extreme+   the CPU's hits grow stronger with every rung, most of all in long combos (edge().cpuDamage)
//   Extreme++  your own hits do 20% less on the first rung, falling to 50% less on the last (edge().playerDamage)
//   Insanity   the CPU's meter is always full (KI1 pips, KI2 super meter)
//   Insanity+  every CPU siphons your health like the shadow rival; the rival itself siphons twice as hard
const EXTREME = 5, TOP = LEVELS.length - 1;
// The CPU damage scale on each rung (0..9) on Extreme+ and above: 1.2x on the first fight, 3x on Gargos. It is the scale
// a long combo (3 hits on) gets; the opening hit of a combo gets a third of the extra, the second two thirds, so one stray
// punch never takes a whole bar, but a long combo on the last fight can (Extreme CPU combos alone take a third of a bar).
const CPU_DAMAGE = Object.freeze([1.2, 1.4, 1.6, 1.8, 2.0, 2.2, 2.4, 2.6, 2.8, 3.0]);
// The player's damage scale on each rung on Extreme++ and above: 0.8 on the first fight, 0.5 on Gargos.
const PLAYER_DAMAGE = Object.freeze([0.8, 0.77, 0.73, 0.7, 0.67, 0.63, 0.6, 0.57, 0.53, 0.5]);
// The handicaps of one ladder level on one rung, or null below Extreme+.
function edge(base, rung, kind = 'regular') {
  if (!Number.isInteger(base) || base <= EXTREME || base > TOP) return null;
  const r = Math.max(0, Math.min(RUNGS - 1, rung | 0));
  return Object.freeze({ cpuDamage: CPU_DAMAGE[r], playerDamage: base >= 7 ? PLAYER_DAMAGE[r] : 1, fullMeter: base >= 8,
    siphon: base >= 9, siphonScale: base >= 9 && (kind === 'rival' || kind === 'mirror') ? 2 : 1 });
}
// Rivals (the rival rung, or a boss player's mirror match) wear their Shadow skin, with this skin and select-screen colour
// (1-based), whatever the player has unlocked; their projectiles draw green.
const RIVAL_LOOKS = Object.freeze({
  ki1_jago: ['purple', 3], ki1_spinal: ['purple', 2], ki1_tjcombo: ['purple', 4], ki1_fulgore: ['purple', 5], ki1_thunder: ['purple', 6],
  ki1_glacius: ['inverted', 5], ki1_orchid: ['purple', 5], ki1_cinder: ['inverted', 4], ki1_sabrewulf: ['purple', 5], ki1_riptor: ['purple', 6],
  ki1_eyedol: ['purple', 4],
  ki2_jago: ['inverted', 3], ki2_spinal: ['inverted', 4], ki2_combo: ['inverted', 5], ki2_fulgore: ['inverted', 5], ki2_tusk: ['inverted', 6],
  ki2_glacius: ['inverted', 5], ki2_orchid: ['purple', 2], ki2_kimwu: ['inverted', 3], ki2_sabrewulf: ['purple', 2], ki2_maya: ['inverted', 5],
  ki2_gargos: ['inverted', 4],
});
// Most rivals wear one of their shipped Shadow Skins (js/data/shadow-skins.js) instead: Shadow Skin n, with its base
// colour, overlay and swaps (an empty shipped slot: that slot's generic default). Fighters not listed use RIVAL_LOOKS above.
const RIVAL_SKIN_SLOT = Object.freeze({
  ki1_jago: 1, ki1_spinal: 2, ki1_tjcombo: 1, ki1_fulgore: 3, ki1_thunder: 1, ki1_glacius: 1, ki1_orchid: 2, ki1_cinder: 3,
  ki1_sabrewulf: 2, ki1_riptor: 3,
  ki2_jago: 3, ki2_combo: 4, ki2_fulgore: 1, ki2_tusk: 4, ki2_orchid: 2, ki2_kimwu: 2, ki2_sabrewulf: 1,
});
// a rival's look: {skin, color (0-based), recolor (swaps or null)}, or null for a fighter with no rival look
function rivalLook(id, slot = RIVAL_SKIN_SLOT[id]) {
  // the slot as Palette Studio shows it: shipped, else that slot's generic default (Invert / Purple-Black)
  const n = slot, C = globalThis.KICustomization;
  const s = n && (C ? C.shadowDefault(byId(id), n - 1) : globalThis.KIShippedShadowSkins?.[id]?.[n - 1]);
  if (s) return { skin: s.skin, color: s.color, recolor: s.rules?.length ? s.rules : null };
  const l = RIVAL_LOOKS[id]; return l ? { skin: l[0], color: l[1] - 1, recolor: null } : null;
}
// Rift Sanctuary (the recreated cut stage): home of the corrupted alternate-timeline fighters, a place that should never
// have existed. Every rival / mirror rung is fought there (when the stage is installed).
const RIFT = 'ultimate:rift-sanctuary';
const riftWeather = level => ({ type: 'rift', level, wind: 'auto', windDir: 'auto' });
const hasStage = (id) => !!globalThis.KINativeStageCatalog?.some((d) => d.id === id);
// One rival fight in SKULL_CHANCE is fought in KI1's Skull Room instead of the rift. There, a player who walks to the left
// edge of the screen sees red eyes in the dark (KINativeTest.stepSkullEyes); Select while they show interrupts the fight
// for the hidden challenger: KI1 Spinal in Shadow Skin 4, overpowered (Run.hiddenPick), in the Skull Room.
const SKULL_ROOM = 'ki1:13', SKULL_CHANCE = 0.1, HIDDEN = 'ki1_spinal', HIDDEN_SKIN = 4;

const cast = () => KIRoster.cast;
const byId = (id) => { const c = cast().find((x) => x.id === id); if (!c) throw new Error('Unknown fighter ' + id); return c; };
const versions = (key) => cast().filter((c) => !c.boss && identity(c.id) === key);
function homeStage(ch) {
  const s = KIRoster.stages[ch.game].find((x) => x.home === ch.type);
  if (!s) throw new Error('No home stage for ' + ch.id);
  return 'ki' + ch.game + ':' + s.n;
}
// Regular / rival CPU never exceed Very Hard unless the base already does; bosses one above rung 8, at most Extreme.
function stageVariants(profile, catalog) {
  const variants = [];
  const add = (sourceId, variant, suffix, presentation) => {
    const source = catalog.find(stage => stage.id === sourceId);
    if (source) variants.push({ ...source, id: source.id + ':' + variant, sourceId, name: source.name + ' · ' + suffix, ...presentation });
  };
  if (profile?.has('astralStages')) {
    for (const fighter of Object.values(BOSSES)) add(homeStage(byId(fighter)), 'astral', 'Astral', { toneStage: true });
  }
  if (profile?.has('riftTimestorm')) add(RIFT, 'timestorm', 'Timestorm', { weather: riftWeather(2) });
  return variants;
}
function difficulty(base, rung) {
  if (!Number.isInteger(base) || base < 0 || base > TOP) throw new Error('Invalid ladder difficulty');
  base = Math.min(EXTREME, base);   // above Extreme the CPU stays at Extreme; edge() adds the rest
  const step = (r) => r < 3 ? 0 : r < 6 ? 1 : 2, regular = (r) => Math.max(base, Math.min(4, base + step(r)));
  return rung >= 8 ? Math.min(5, regular(7) + 1) : regular(rung);
}
function shuffle(list, rng) { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
// One run's 10 rungs. player: a KIRoster cast entry (or its id). rng: () => [0, 1).
// cross: Rift Collapse (class Collapse): every opponent comes from the other game. Rungs: 7 opponents (8 for a boss
// player), the rival (the other game's version; none if your rival is from your own game), then the other game's boss.
function plan(player, { rng = Math.random, difficulty: base = 2, color = player?.defaultColor || 0, cross = false } = {}) {
  const me = typeof player === 'string' ? byId(player) : byId(player?.id);
  const myKey = me.boss ? null : identity(me.id);
  // rival first, so the regular picks can avoid its identity
  let rival = null;
  if (!me.boss) {
    const other = isCustom(me.id) ? byId(CUSTOM_RIVAL) : SANTA_RIVALS[me.id] ? byId(SANTA_RIVALS[me.id]) : versions(myKey).find((c) => c.game !== me.game);
    rival = other || versions(RIVALS[myKey])[0] || byId(CUSTOM_RIVAL);
    if (!rival) throw new Error('No rival for ' + me.id);
  }
  const away = me.game === 1 ? 2 : 1;
  if (cross && rival && rival.game !== away) rival = versions(identity(rival.id)).find((c) => c.game === away) || null;
  const used = new Set([myKey, rival && identity(rival.id), ...(!cross?['spinal','fulgore']:[])].filter(Boolean));
  const pools = TIERS.map((tier) => shuffle(tier.filter((k) => !used.has(k) && (!cross || versions(k).some((c) => c.game === away))), rng));
  const wanted = cross ? me.boss || !rival ? [...RUNG_TIERS, 2] : RUNG_TIERS : [0,0,1,1,2];
  const keys = wanted.map((t) => {
    // nearest tier with someone left: early rungs look later first, late rungs earlier first
    const order = [t, ...[1, 2].flatMap((d) => t === 2 ? [t - d, t + d] : [t + d, t - d])].filter((x) => x >= 0 && x < TIERS.length);
    const from = order.find((x) => pools[x].length);
    if (from === undefined) throw new Error('Ladder ran out of opponents');
    return pools[from].shift();
  });
  // alternate games, opposite the player's first; single-game characters keep their only game
  let game = me.game === 1 ? 2 : 1;
  const rungs = keys.map((key, i) => {
    const vs = versions(key), ch = vs.find((c) => c.game === (cross ? away : game)) || vs[0];
    game = ch.game === 1 ? 2 : 1;
    return { kind: 'regular', char: ch };
  });
  if (cross) {
    if (rival) rungs.push({ kind: 'rival', char: rival });
    rungs.push({ kind: 'boss', char: byId(BOSSES[away]) });
  } else {
    rungs.push({kind:'rival',char:rival||me}, {kind:'sub-boss',char:byId('ki1_spinal')},
      {kind:'sub-boss',char:byId('ki2_fulgore')}, {kind:'boss',char:byId(BOSSES[1])}, {kind:'boss',char:byId(BOSSES[2])});
  }
  if (rungs.length !== (cross ? RUNGS - 1 : RUNGS)) throw new Error('Ladder must have ' + RUNGS + ' rungs');
  return Object.freeze(rungs.map((r, rung) => {
    let c = (globalThis.KIPreferredColors?.color(r.char) ?? (r.char.defaultColor || 0)), stageId = homeStage(r.char), skin = null, recolor = null, skullRoom = false;
    // the bosses are the two shadow lords working together against the other timelines: always in their Shadow skin
    // Rift Collapse (cross): every opponent is a shadow of the other world, in its Shadow skin (ordinary rungs keep their stage)
    const look = (cross || r.kind === 'rival' || r.kind === 'mirror' || r.kind === 'boss') && rivalLook(r.char.id);
    if (look) {
      ({ skin, recolor } = look); c = look.color;
      // boss Eyedol, the enslaved Shadow Lord: glowing toxic green against his purple / green lair (mirror Eyedol stays purple)
      if (r.kind === 'boss' && r.char.id === 'ki1_eyedol') skin = 'toxic';
      if (r.kind !== 'boss' && r.kind !== 'regular' && hasStage(RIFT)) stageId = RIFT;
      if (r.kind === 'rival' && SANTA_RIVALS[me.id] && hasStage(WORKSHOP)) stageId = WORKSHOP;
      else if (r.kind === 'rival' && hasStage(SKULL_ROOM) && rng() < SKULL_CHANCE) { stageId = SKULL_ROOM; skullRoom = true; }
    } else if (r.char.id === me.id && c === color) c = (c + 1) % 6;
    return Object.freeze({ rung, kind: r.kind, id: r.char.id, game: r.char.game, type: r.char.type, name: r.char.name,
      color: c, skin, recolor, stageId, skullRoom, difficulty: difficulty(base, rung) });
  }));
}
// Select / ending slot for a fighter (KIMetaProfile.SLOT_TYPES order).
function endingSlot(ch) { if (SANTA_RIVALS[ch.id] || isCustom(ch.id)) return null; const i = KIMetaProfile.SLOT_TYPES[ch.game].indexOf(ch.type); return i < 0 ? null : i + 1; }
// A win counts as finishing the opponent off with a finisher: No Mercy, Humiliation, Ultra, Ultimate Combo or Knock-Off
// (the same set KI2's ladder story flags use, plus Humiliation).
function finishedOff({ reason, ultra = false, ultimate = false } = {}) { return !!ultra || !!ultimate || ['no-mercy', 'humiliation', 'ring-out'].includes(reason); }
// What a clear earns (ids, so the screen can show which are new). rival: the rival's fighter id when you finished them off.
// freeplay false: the $5 Challenge (a $5 bill: the start and each continue cost 50 cents).
function rewards(ch, { difficulty: base, losses, rival = null, freeplay = true }) {
  const list = SANTA_RIVALS[ch.id] ? [] : [{ id: 'shadow:' + ch.id, label: 'Shadow skin · ' + ch.name }];
  if (rival && rival !== ch.id) { const r = byId(rival); list.push({ id: 'shadow:' + r.id, label: 'Shadow skin · ' + r.name + ' (KI' + r.game + ', rival finished)' }); }
  const slot = endingSlot(ch);
  if (slot) list.push({ id: 'ending:' + ch.game + ':' + slot, label: 'KI' + ch.game + ' ending · ' + ch.name });
  // Ultratech Labs White keycard: clear the Ultimate Ladder with either Fulgore
  if (/^ki[12]_fulgore$/.test(ch.id)) list.push({ id: 'labkey:white', label: 'Ultratech Labs keycard · White' });
  // Silver costumes: clear the $5 Challenge at any difficulty. Gold costumes: clear on Extreme, free play or not.
  if (!freeplay) list.push({ id: 'silver', label: 'Silver costumes · $5 Challenge cleared' });
  if (base >= EXTREME) list.push({ id: 'gold', label: 'Gold costumes · Extreme cleared' });
  if (base >= EXTREME && losses < 3) list.push({ id: 'developer', label: 'Developer Options' });
  // each level past Very Hard's top opens the next: Extreme -> Extreme+ -> Extreme++ -> Insanity -> Insanity+
  if (base >= EXTREME && base < TOP) list.push({ id: 'ultimateLevel:' + (base + 1), label: LEVELS[base + 1] + ' difficulty · ' + LEVELS[base] + ' cleared' });
  return list;
}
// Extreme+ and above (edge()): the per-side damage scales, the CPU's full meter and siphon, on a pick KINativeTest takes.
function handicap(p, e) {
  if (!e) return p;
  p[0] = { ...p[0], damageScale: e.playerDamage };
  p[1] = { ...p[1], damageScale: e.cpuDamage, comboDamage: true, fullMeter: e.fullMeter || !!p[1].fullMeter,
    siphon: e.siphon || !!p[1].siphon, siphonScale: e.siphonScale };
  return p;
}
class Run {
  // freeplay false: the $5 Challenge, `cash` dollars at 50 cents a credit (10 credits); the start takes one, each continue
  // another (pay()). `credits` is the credits left.
  constructor(player, { rng = Math.random, difficulty: base = 2, now = Date.now(), freeplay = true, cash = 5 } = {}) {
    this.player = player; this.difficulty = base; this.freeplay = !!freeplay; this.credits = this.freeplay ? null : Math.round(cash * 2) - 1;
    this.rungs = plan(player.char, { rng, difficulty: base, color: player.color });
    this.rung = 0; this.losses = 0; this.startedAt = now; this.finishedAt = null; this.cleared = false; this.rivalFinished = null; this.finished = [];
  }
  get current() { return this.rungs[this.rung] || null; }
  // the pick KINativeTest takes for the current rung (player on the left, CPU on the right)
  pick() {
    const r = this.current; if (!r) throw new Error('Ladder is over');
    const p = [{ ...this.player, cpu: false }, { char: byId(r.id), color: r.color, cpu: true, difficulty: r.difficulty, finish: null, skin: r.skin, recolor: r.recolor || null, rival: !!r.skin,
      // the doppelganger (rival / mirror rung) is a corrupted shadow of the time stream: its hits siphon (KINativeTest.stepShadowSiphon)
      siphon: r.kind === 'rival' || r.kind === 'mirror' }];
    handicap(p, edge(this.difficulty, r.rung, r.kind));
    // the Rift Storm weather (KINativeTest.drawRift) on the rift's own fights only: the corrupted shadow (rival / mirror,
    // level 2) and the Shadow Lords (level 3); the ordinary rungs keep their stage's weather
    p.nativeStage = r.stageId; if (r.kind !== 'regular' && !r.skullRoom) p.weather = riftWeather(r.kind === 'boss' ? 3 : 2);
    p[1].skullSecret = !!r.skullRoom;   // the eyes in the dark (KINativeTest.stepSkullEyes)
    p.toneStage = r.kind === 'boss';   // the shadow lords' lairs in a purple / green tone (stage, props and knock-off movie: KINativeTest)
    return p;
  }
  // The hidden challenger: KI1 Spinal in Shadow Skin 4 at Extreme, overpowered (KINativeTest: skulls always full, a boiling
  // bar, a siphon twice the rival's), in the Skull Room. Its result does not count toward the run.
  hiddenPick() {
    const ch = byId(HIDDEN), look = rivalLook(HIDDEN, HIDDEN_SKIN) || rivalLook(HIDDEN);
    const p = [{ ...this.player, cpu: false }, { char: ch, color: look.color, cpu: true, difficulty: 5, finish: null, skin: look.skin, recolor: look.recolor || null,
      rival: true, siphon: true, overpowered: true }];
    handicap(p, edge(this.difficulty, this.current?.rung ?? 0, 'mirror'));
    p.nativeStage = hasStage(SKULL_ROOM) ? SKULL_ROOM : homeStage(ch); p.toneStage = false;
    return p;
  }
  // A CPU rift invader (js/netplay/rift.js: when no online invader steps in): fighter ch in the black Shadow costume
  // ('purple': a charcoal body, purple skin, the Shadow aura and voice), a step harder than this rung, in the Rift
  // Sanctuary's storm. Its result does not count toward the run (only toward the Rift Shard).
  riftPick(ch) {
    const r = this.current, color = ch.defaultColor === 8 || !ch.defaultColor ? 0 : ch.defaultColor;
    const p = [{ ...this.player, cpu: false }, { char: ch, color, cpu: true, difficulty: Math.min(EXTREME, (r?.difficulty ?? 2) + 1), finish: null, skin: 'purple', recolor: null, rival: true }];
    handicap(p, edge(this.difficulty, r?.rung ?? 0, 'regular'));
    p.nativeStage = hasStage(RIFT) ? RIFT : homeStage(ch); p.weather = riftWeather(2); p.toneStage = false;
    return p;
  }
  // winner: the winning side (0 = player) or null for a draw. finished: the win was a finisher (finishedOff).
  // Finishing off the rival earns the rival's Shadow skin right away (returned as rivalSkin by rivalSkin()).
  result(winner, now = Date.now(), { finished = false } = {}) {
    if (this.cleared) throw new Error('Ladder already cleared');
    if (winner === 0) {
      if (finished) this.finished.push(this.current.id);
      if (finished && this.current.kind === 'rival') this.rivalFinished = this.current.id; this.rung++; if (this.rung >= this.rungs.length) { this.cleared = true; this.finishedAt = now; } return this.cleared ? 'cleared' : 'won'; }
    this.losses++; return 'lost';
  }
  // a continue: free in free play, else one 50-cent credit while any is left. false = out of cash (game over)
  pay() { if (this.freeplay) return true; if (this.credits <= 0) return false; this.credits--; return true; }
  // KI2 ending story flags 887F5740[n] for the run: rival n (KI2 type n + 1) finished off, by identity, so beating
  // either game's version with a finisher counts; the stage-event flags 13..19 are off (the ladder has no Classic
  // stage events). { flag: 0 | 1 } for openEnding's spec.flags.
  ki2Flags() {
    const out = {}, done = new Set(this.finished.map(identity));
    for (const c of cast()) if (c.game === 2 && c.type >= 1 && c.type <= 11) out[c.type - 1] = done.has(identity(c.id)) ? 1 : 0;
    for (let f = 13; f <= 19; f++) out[f] = 0;
    return out;
  }
  rivalSkin() { return this.rivalFinished ? 'shadow:' + this.rivalFinished : null; }
  get seconds() { return Math.round(((this.finishedAt ?? Date.now()) - this.startedAt) / 1000); }
}
// Rift Collapse (Ultimate Ladder mode; idea by mooch-kun): the rift between the two games' worlds is tearing both apart,
// and only beating the other world's fighters restores the balance. Every opponent is from the other game (plan cross).
// The rift's instability (gauge, 0..100) rises all through every fight and carries from fight to fight; fighting well
// pulls it back down (GAUGE). It reaching 100 ends the run at once. Free continues; a loss only costs the time.
const GAUGE = Object.freeze({
  fill: 100 / 480,                    // per second of fighting: full after 8 minutes of fights with no drain at all
  combo: (hits) => Math.min(4, 0.5 + 0.25 * hits),   // a combo (2+ hits): 1% for 2 hits up to 4% at 14+
  manual: 0.5,                        // and a combo with a manual link in it
  breaker: 2,                         // each Combo Breaker you land
  win: 2,                             // each fight won
  health: 5,                          // a win with all your health left (in proportion)
  finisher: 6,                        // a win by finisher: No Mercy, Humiliation, Ultra, Ultimate or Knock-Off
});
class Collapse extends Run {
  constructor(player, opts = {}) {
    super(player, { ...opts, freeplay: true });
    this.rungs = plan(player.char, { rng: opts.rng || Math.random, difficulty: this.difficulty, color: player.color, cross: true });
    this.collapse = true; this.gauge = 0; this.peak = 0; this.drained = 0; this.collapsed = false; this.fightSeconds = 0;
  }
  // seconds of live fighting: the rift destabilises. Returns true when it collapses.
  fill(seconds) { if (this.collapsed || this.cleared) return this.collapsed; this.fightSeconds += seconds; this.gauge = Math.min(100, this.gauge + GAUGE.fill * seconds); this.peak = Math.max(this.peak, this.gauge); if (this.gauge >= 100) this.collapsed = true; return this.collapsed; }
  // fighting well stabilises it: percent points off (never below 0). Returns the points actually taken off.
  drain(points) { if (this.collapsed || !(points > 0)) return 0; const was = this.gauge; this.gauge = Math.max(0, this.gauge - points); this.drained += was - this.gauge; return was - this.gauge; }
  // a fight's end: { won, finished (finishedOff), health (0..1 of your full health left) } -> [[label, points]] taken off
  settle({ won = false, finished = false, health = 0 } = {}) {
    if (!won) return [];
    return [['Victory', GAUGE.win], ['Health left', Math.round(GAUGE.health * Math.max(0, Math.min(1, health)) * 10) / 10], ...(finished ? [['Finisher', GAUGE.finisher]] : [])]
      .map(([label, n]) => [label, this.drain(n)]).filter(([, n]) => n > 0);
  }
}
// Survival (Ultimate Ladder mode): one fight after another until the player loses once. Opponents are drawn from the
// ladder's own pool (both games), never the same identity twice running; every 10th fight is Eyedol or Gargos. The CPU
// climbs one tier every ten wins. The player carries health into the next fight
// and recovers 15% of the current bar after a win. Blitz codes open on every VS screen.
const SURVIVAL_LEVELS=Object.freeze(['Very Easy','Easy','Medium','Hard','Extra Hard','Extreme','Extreme+','Extreme++']);
// The five Time Crystal fragments (art: js/ui/time-crystal.js, same order). rewind: the chance that spending the piece by
// itself sends you back one match; otherwise it heals. Pieces spent together multiply
// their chances, so each one added makes health likelier, and heal more.
const FRAGMENTS=Object.freeze([
  {name:'Crown',rewind:.1},{name:'Left Edge',rewind:.4},{name:'Heart',rewind:.75},{name:'Right Edge',rewind:.55},{name:'Root',rewind:.2},
].map(Object.freeze));
class Survival {
  constructor(player, { rng = Math.random, difficulty = 0, unlocked = 0, now = Date.now() } = {}) {
    const base=Math.min(difficulty,unlocked,SURVIVAL_LEVELS.length-1);
    if(!Number.isInteger(base)||base<0)throw Error('Invalid Survival difficulty');
    this.player=player;this.difficulty=base;this.survival=true;this.freeplay=true;this.rng=rng;
    this.wins=this.startWins=base*10;this.highest=this.wins;this.losses=0;this.health=null;this.full=0x7800;
    this.startedAt=now;this.finishedAt=null;this.over=false;this.lastKey=null;
    this.beaten=[];this.ahead=[];this.pieces=[];this.crystals=0;this.award=null;this.attempts=new Map();this.freeRolls=new Set();
    this.draw();
  }
  tier(fight=this.wins+1){return Math.floor((fight-1)/10);}
  get level(){return Math.min(SURVIVAL_LEVELS.length-1,this.tier());}
  draw(){
    const queue=[...this.ahead],end=Math.ceil((this.wins+1)/10)*10;
    for(let fight=this.wins+1+queue.length;fight<=end;fight++)queue.push(this.make(fight));
    this.current=queue.shift();this.ahead=queue;
  }
  make(fight){
    const me=this.player.char,tier=this.tier(fight),boss=fight%10===0,slot=tier%7;
    const rival=versions(identity(me.id)).find(c=>c.game!==me.game)||versions(RIVALS[identity(me.id)])[0]||byId(CUSTOM_RIVAL);
    const ids=['ki1_spinal','ki2_fulgore',rival.id,'ki2_gargos','ki1_eyedol','ki2_gargos','ki1_eyedol'];
    const pool=TIERS.flat().filter(k=>k!==this.lastKey).flatMap(versions);
    const ch=boss?byId(ids[slot]):pool[Math.floor(this.rng()*pool.length)];
    const empowered=boss&&(slot===2||slot===5||slot===6),look=empowered?rivalLook(ch.id):null;
    let color=look?.color??globalThis.KIPreferredColors?.color(ch)??ch.defaultColor??0;
    if(ch.id===me.id&&color===this.player.color)color=(color+1)%6;
    this.lastKey=identity(ch.id);
    return Object.freeze({rung:fight-1,kind:boss?'boss':'regular',id:ch.id,game:ch.game,type:ch.type,name:ch.name,
      color,skin:look?.skin||null,recolor:look?.recolor||null,astral:empowered&&slot>=5,stageId:homeStage(ch),
      difficulty:Math.min(EXTREME,tier)});
  }
  pick(){
    const r=this.current;if(this.over)throw Error('Survival is over');
    const p=[{...this.player,cpu:false},{char:byId(r.id),color:r.color,cpu:true,difficulty:r.difficulty,finish:null,
      skin:r.skin,recolor:r.recolor,rival:!!r.skin,siphon:!!r.skin,overpowered:r.astral,normalBoss:r.kind==='boss'&&!r.astral&&byId(r.id).boss}];
    p.nativeStage=r.stageId;if(r.astral)p.weather=riftWeather(3);p.toneStage=r.astral;
    if(this.level===7)handicap(p,edge(7,r.rung%10,r.kind));
    return p;
  }
  beginFight(health){
    if(!this.attempts.has(this.wins))this.attempts.set(this.wins,{opponent:this.current,health:{...health}});
  }
  heal(amount){
    const {bar,hp}=this.health||{bar:0,hp:this.full};
    if(bar&&this.level===7){this.health={bar,hp:Math.min(this.full,hp+amount)};return;}
    const total=Math.min(this.full*2,hp+(bar?0:this.full)+amount);
    this.health=total>this.full?{bar:0,hp:total-this.full}:{bar:1,hp:total};
  }
  useCrystal(){
    if(!this.crystals||this.healthFull)return false;
    this.crystals--;this.heal(this.full);this.revive();return true;
  }
  get fragments(){return this.pieces.length;}
  get healthFull(){return !this.health||(!this.health.bar&&this.health.hp>=this.full);}
  // both bars, 0..1
  get healthLeft(){return this.health?(this.health.hp+(this.health.bar?0:this.full))/(this.full*2):1;}
  // after a loss, healing or going back carries the run on
  revive(){this.over=false;this.finishedAt=null;}
  get canRewind(){return this.wins>this.startWins&&this.attempts.has(this.wins-1);}
  rewind(){
    const previous=this.attempts.get(this.wins-1);
    this.ahead.unshift(this.current);this.current=previous.opponent;this.wins--;this.beaten.pop();
    this.health={...previous.health};this.revive();return 'rewound';
  }
  // what spending these fragments (FRAGMENTS indexes) can do: chances that add up to 1, and the usual heal in bars
  fragmentOdds(pieces){
    const n=pieces.length;if(!n)return {rewind:0,full:0,heal:0,amount:0};
    const rewind=this.canRewind?pieces.reduce((chance,i)=>chance*FRAGMENTS[i].rewind,1):0,full=(1-rewind)*(.1+n*.1);
    return {rewind,full,heal:1-rewind-full,amount:.15+.15*n};
  }
  // before a match, after a win or after a loss. Returns 'rewound', 'restored' (both bars), 'healed', or null if not held
  useFragments(pieces){
    if(!pieces.length||new Set(pieces).size!==pieces.length||!pieces.every(i=>this.pieces.includes(i)))return null;
    const odds=this.fragmentOdds(pieces),value=this.rng();
    this.pieces=this.pieces.filter(i=>!pieces.includes(i));
    if(value>=1-odds.rewind)return this.rewind();
    const restored=value<odds.full;
    this.heal(restored?this.full*2:Math.round(this.full*odds.amount));this.revive();
    return restored?'restored':'healed';
  }
  // the free roll: once per difficulty tier, only after a loss
  canRoll(){
    return this.over&&!this.freeRolls.has(this.tier());
  }
  roll(){
    if(!this.canRoll())return null;
    this.freeRolls.add(this.tier());
    if(this.rng()>=.8&&this.canRewind)return this.rewind();
    this.heal(Math.round(this.full*.15));this.revive();return 'healed';
  }
  // a CPU rift invader at Survival's VS screen (js/netplay/rift.js tower): a Shadow-costumed original fighter one level
  // above the next opponent, on the rift's own stage. Health is not carried into it.
  riftPick(ch) {
    const color = ch.defaultColor === 8 || !ch.defaultColor ? 0 : ch.defaultColor;
    const p = [{ ...this.player, cpu: false }, { char: ch, color, cpu: true, difficulty: Math.min(EXTREME, (this.current?.difficulty ?? this.difficulty) + 1), finish: null, skin: 'purple', recolor: null, rival: true }];
    p.nativeStage = hasStage(RIFT) ? RIFT : homeStage(ch); p.weather = riftWeather(2); p.toneStage = false;
    return p;
  }
  // a win draws the next opponent; a loss or a draw ends the run
  result(winner, now = Date.now()) {
    if (this.over) throw new Error('Survival is over');
    if(winner===0){
      const boss=this.current.kind==='boss',refill=boss&&this.level<=EXTREME;
      this.beaten.push(this.current);this.wins++;
      this.lastNewWin=this.wins>this.highest;this.highest=Math.max(this.highest,this.wins);
      this.award=null;
      if(this.lastNewWin){   // a piece you do not hold yet; the fifth completes a crystal
        const missing=FRAGMENTS.map((_,i)=>i).filter(i=>!this.pieces.includes(i)),piece=missing[Math.floor(this.rng()*missing.length)];
        this.pieces.push(piece);this.award={piece,crystal:missing.length===1};
        if(this.award.crystal){this.pieces=[];this.crystals++;}
      }
      if(refill)this.health={bar:0,hp:this.full};
      else if(this.health)this.health={bar:this.health.bar,hp:Math.min(this.full,this.health.hp+Math.round(this.full*.15))};
      this.draw();return 'won';
    }
    this.losses++;this.over=true;this.finishedAt=now;return 'over';
  }
  get seconds() { return Math.round(((this.finishedAt ?? Date.now()) - this.startedAt) / 1000); }
}
globalThis.KIUltimateLadder = Object.freeze({ GAUGE, Collapse, RUNGS, REGULAR, TIERS, RIVALS, SANTA_RIVALS, WORKSHOP, LEVELS, EXTREME, TOP, CPU_DAMAGE, PLAYER_DAMAGE, edge, handicap, SURVIVAL_LEVELS, FRAGMENTS, RIVAL_LOOKS, RIFT, SKULL_ROOM, SKULL_CHANCE, identity, homeStage, stageVariants, difficulty, plan, rewards, finishedOff, endingSlot, Run, Survival });
})();
