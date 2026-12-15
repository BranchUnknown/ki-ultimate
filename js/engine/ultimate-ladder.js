// Ultimate Ladder: sequencing, run state and reward rules (docs/ultimate-ladder.md). No DOM; needs KIRoster.
(function () {
'use strict';
const RUNGS = 10, REGULAR = 7, RIVAL_RUNG = 7;   // zero-based: rungs 0..6 regular, 7 rival, 8 Eyedol, 9 Gargos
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
const LEVELS = Object.freeze(['Very Easy', 'Easy', 'Normal', 'Hard', 'Very Hard', 'Extreme']);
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
  if (!Number.isInteger(base) || base < 0 || base > 5) throw new Error('Invalid ladder difficulty');
  const step = (r) => r < 3 ? 0 : r < 6 ? 1 : 2, regular = (r) => Math.max(base, Math.min(4, base + step(r)));
  return rung >= 8 ? Math.min(5, regular(RIVAL_RUNG) + 1) : regular(rung);
}
function shuffle(list, rng) { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
// One run's 10 rungs. player: a KIRoster cast entry (or its id). rng: () => [0, 1).
function plan(player, { rng = Math.random, difficulty: base = 2, color = player?.defaultColor || 0 } = {}) {
  const me = typeof player === 'string' ? byId(player) : byId(player?.id);
  const myKey = me.boss ? null : identity(me.id);
  // rival first, so the regular picks can avoid its identity
  let rival = null;
  if (!me.boss) {
    const other = isCustom(me.id) ? byId(CUSTOM_RIVAL) : SANTA_RIVALS[me.id] ? byId(SANTA_RIVALS[me.id]) : versions(myKey).find((c) => c.game !== me.game);
    rival = other || versions(RIVALS[myKey])[0] || byId(CUSTOM_RIVAL);
    if (!rival) throw new Error('No rival for ' + me.id);
  }
  const used = new Set([myKey, rival && identity(rival.id)].filter(Boolean));
  const pools = TIERS.map((tier) => shuffle(tier.filter((k) => !used.has(k)), rng));
  const wanted = me.boss ? [...RUNG_TIERS, 2] : RUNG_TIERS;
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
    const vs = versions(key), ch = vs.find((c) => c.game === game) || vs[0];
    game = ch.game === 1 ? 2 : 1;
    return { kind: 'regular', char: ch };
  });
  if (me.boss) {
    rungs.push({ kind: 'mirror', char: me });
    rungs.push({ kind: 'boss', char: byId(BOSSES[me.game === 1 ? 2 : 1]) });
  } else {
    rungs.push({ kind: 'rival', char: rival });
    rungs.push({ kind: 'boss', char: byId(BOSSES[1]) }, { kind: 'boss', char: byId(BOSSES[2]) });
  }
  if (rungs.length !== RUNGS) throw new Error('Ladder must have ' + RUNGS + ' rungs');
  return Object.freeze(rungs.map((r, rung) => {
    let c = r.char.defaultColor || 0, stageId = homeStage(r.char), skin = null, recolor = null, skullRoom = false;
    // the bosses are the two shadow lords working together against the other timelines: always in their Shadow skin
    const look = (r.kind === 'rival' || r.kind === 'mirror' || r.kind === 'boss') && rivalLook(r.char.id);
    if (look) {
      ({ skin, recolor } = look); c = look.color;
      // boss Eyedol, the enslaved Shadow Lord: glowing toxic green against his purple / green lair (mirror Eyedol stays purple)
      if (r.kind === 'boss' && r.char.id === 'ki1_eyedol') skin = 'toxic';
      if (r.kind !== 'boss' && hasStage(RIFT)) stageId = RIFT;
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
// freeplay false: the $5 Challenge (a $5 bill: the start and each continue cost $1).
function rewards(ch, { difficulty: base, losses, rival = null, freeplay = true }) {
  const list = SANTA_RIVALS[ch.id] ? [] : [{ id: 'shadow:' + ch.id, label: 'Shadow skin · ' + ch.name }];
  if (rival && rival !== ch.id) { const r = byId(rival); list.push({ id: 'shadow:' + r.id, label: 'Shadow skin · ' + r.name + ' (KI' + r.game + ', rival finished)' }); }
  const slot = endingSlot(ch);
  if (slot) list.push({ id: 'ending:' + ch.game + ':' + slot, label: 'KI' + ch.game + ' ending · ' + ch.name });
  // Ultratech Labs White keycard: clear the Ultimate Ladder with either Fulgore
  if (/^ki[12]_fulgore$/.test(ch.id)) list.push({ id: 'labkey:white', label: 'Ultratech Labs keycard · White' });
  // Silver costumes: clear the $5 Challenge at any difficulty. Gold costumes: clear on Extreme, free play or not.
  if (!freeplay) list.push({ id: 'silver', label: 'Silver costumes · $5 Challenge cleared' });
  if (base === 5) list.push({ id: 'gold', label: 'Gold costumes · Extreme cleared' });
  if (base === 5 && losses < 3) list.push({ id: 'developer', label: 'Developer Options' });
  return list;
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
    p.nativeStage = hasStage(SKULL_ROOM) ? SKULL_ROOM : homeStage(ch); p.toneStage = false;
    return p;
  }
  // winner: the winning side (0 = player) or null for a draw. finished: the win was a finisher (finishedOff).
  // Finishing off the rival earns the rival's Shadow skin right away (returned as rivalSkin by rivalSkin()).
  result(winner, now = Date.now(), { finished = false } = {}) {
    if (this.cleared) throw new Error('Ladder already cleared');
    if (winner === 0) {
      if (finished) this.finished.push(this.current.id);
      if (finished && this.current.kind === 'rival') this.rivalFinished = this.current.id; this.rung++; if (this.rung >= RUNGS) { this.cleared = true; this.finishedAt = now; } return this.cleared ? 'cleared' : 'won'; }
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
// Survival (Ultimate Ladder mode): one fight after another until the player loses once. Opponents are drawn from the
// ladder's own pool (both games), never the same identity twice running; every 10th fight is Eyedol or Gargos. The CPU
// climbs one level every 5 wins (to Extreme). The player's health carries over between fights (the screen stores it in
// `health` and adds a third of a bar after each win: js/ui/ultimate-ladder.js). Blitz codes open on every VS screen.
class Survival {
  constructor(player, { rng = Math.random, difficulty: base = 2, now = Date.now() } = {}) {
    if (!Number.isInteger(base) || base < 0 || base > 5) throw new Error('Invalid ladder difficulty');
    this.player = player; this.difficulty = base; this.survival = true; this.freeplay = true; this.rng = rng;
    this.wins = 0; this.losses = 0; this.health = null; this.startedAt = now; this.finishedAt = null; this.over = false; this.lastKey = null;
    this.draw();
  }
  draw() {
    const fight = this.wins + 1, me = this.player.char, boss = fight % 10 === 0;
    const pool = boss ? Object.values(BOSSES).map(byId) : TIERS.flat().filter((k) => k !== this.lastKey).flatMap(versions);
    const ch = pool[Math.floor(this.rng() * pool.length)];
    let c = ch.defaultColor || 0, skin = null; if (ch.id === me.id && c === this.player.color) c = (c + 1) % 6;
    let recolor = null; const look = boss && rivalLook(ch.id); if (look) { ({ skin, recolor } = look); c = look.color; }   // shadow lords, as on the ladder
    this.lastKey = ch.boss ? null : identity(ch.id);
    this.current = Object.freeze({ rung: this.wins, kind: boss ? 'boss' : 'regular', id: ch.id, game: ch.game, type: ch.type, name: ch.name,
      color: c, skin, recolor, stageId: homeStage(ch), difficulty: Math.min(5, this.difficulty + Math.floor(this.wins / 5)) });
  }
  pick() {
    const r = this.current; if (this.over) throw new Error('Survival is over');
    const p = [{ ...this.player, cpu: false }, { char: byId(r.id), color: r.color, cpu: true, difficulty: r.difficulty, finish: null, skin: r.skin, recolor: r.recolor || null, rival: !!r.skin }];
    p.nativeStage = r.stageId; if (r.kind === 'boss') p.weather = riftWeather(3); p.toneStage = r.kind === 'boss'; return p;
  }
  // a win draws the next opponent; a loss or a draw ends the run
  result(winner, now = Date.now()) {
    if (this.over) throw new Error('Survival is over');
    if (winner === 0) { this.wins++; this.draw(); return 'won'; }
    this.losses++; this.over = true; this.finishedAt = now; return 'over';
  }
  get seconds() { return Math.round(((this.finishedAt ?? Date.now()) - this.startedAt) / 1000); }
}
globalThis.KIUltimateLadder = Object.freeze({ RUNGS, REGULAR, TIERS, RIVALS, SANTA_RIVALS, WORKSHOP, LEVELS, RIVAL_LOOKS, RIFT, SKULL_ROOM, SKULL_CHANCE, identity, homeStage, stageVariants, difficulty, plan, rewards, finishedOff, endingSlot, Run, Survival });
})();
