// Dad Fighter demo engine: the author's own game (Dad Fighter: Backyard Brawl), ported for KI Ultimate's
// Dad Fighter Demo from dad-fighter (20).html and now maintained here. Sounds are in assets/dad-fighter.
// KI Ultimate rules: two life bars per fighter instead of rounds (a 99 count per bar), Danger on the last bar, every
// combo hit is real damage (no pending white damage), the combo limit forces a knockdown. Meters: Coach Gore has a KI2
// super meter, Sorry Chief KI1 Shadow Pips. Both dads are drawn as Fighter Shapes. The HUD is the screen's DOM (hud()).
// env (js/game/dad-fighter.js): canvas, pad / pressed / held (KI Ultimate controls), sfx, musicState, plainStage.
globalThis.KIDadFighterGame = function (env) {
'use strict';

// ---------- Constants ----------
const GAME_W = 960, GAME_H = 720, HUD_H = 0, GROUND_Y = 600;   // 4:3, shown at 1.5x across the play area
const GRAVITY = 0.62, JUMP_V = -12.6, MOVE_SPEED = 3.5;
const PROJECTILE_FLIGHT_Y = GROUND_Y - 40; // low, sweeping trajectory: comfortably below crouch's hurtbox
                                            // top (472) so ducking no longer avoids it, and only needs ~40px
                                            // of a jump's ~128px max height to clear -- a wide, forgiving
                                            // window instead of needing to be almost at the jump's apex.
                                             // different hardcoded numbers between rendering and hit detection
const ROUND_TIME = 99;   // seconds per life bar
// How long a block "engagement" stays locked in after the last real threat, so blocking the first hit of a
// multi-hit barrage (a string of projectiles, an auto-double, etc.) doesn't drop the instant the attacker's
// own throw animation ends -- which was happening before, since a thrown projectile's attacker returns to
// idle almost immediately while the projectile itself is still in flight (or the next one hasn't been
// thrown yet). As long as you keep holding back, the lock keeps refreshing on every new threat and only
// counts down during genuine gaps; releasing back resets it immediately (blocking is "use it or lose it").
const BLOCK_LOCK_FRAMES = 120;
const CPU_BLOCK_CHANCE = 0.20;
const CPU_BLOCK_LOCK_FRAMES = 24;
const HIT_PAUSE_FRAMES = { L: 3, M: 4, H: 6 };
const ATTACK_BUFFER_FRAMES = 12;
function updateBlockLock(f, threatenedNow, wantsToGuard, lockFrames = BLOCK_LOCK_FRAMES){
  if (!wantsToGuard){
    f.blockLockTimer = 0;
    return false;
  }
  if (threatenedNow) f.blockLockTimer = lockFrames;
  else if (f.blockLockTimer > 0) f.blockLockTimer--;
  return threatenedNow || f.blockLockTimer > 0;
}

const canvas = env.canvas;
const ctx = canvas.getContext('2d');
function syncDebugSliders(){}

// ---------- Button / level lookup ----------
const BUTTONS = {
  LP:{level:'L',type:'P'}, MP:{level:'M',type:'P'}, HP:{level:'H',type:'P'},
  LK:{level:'L',type:'K'}, MK:{level:'M',type:'K'}, HK:{level:'H',type:'K'},
};
const BUTTON_CODES = Object.keys(BUTTONS);
const LEVEL_BUTTONS = { L:['LP','LK'], M:['MP','MK'], H:['HP','HK'] };

// ---------- Motion patterns (numpad notation, forward-relative) ----------
const MOTIONS = {
  qcf: [2,3,6],
  qcb: [2,1,4],
  hcf: [4,1,2,3,6],
  hcb: [6,3,2,1,4],
  dp:  [6,2,3],
  bf:  [4,6],
};

// ---------- Normals ----------
const NORMALS = {
  zoner: {
    LP:{dmg:4, startup:4, active:4, recovery:8,  range:48, height:62, push:5,  hitstun:11, blockstun:7},
    MP:{dmg:7, startup:7, active:5, recovery:12, range:54, height:66, push:7,  hitstun:15, blockstun:9},
    HP:{dmg:11,startup:11,active:6, recovery:18, range:60, height:70, push:11, hitstun:20, blockstun:12},
    LK:{dmg:4, startup:5, active:4, recovery:9,  range:44, height:38, push:5,  hitstun:11, blockstun:7},
    MK:{dmg:7, startup:8, active:5, recovery:13, range:52, height:48, push:8,  hitstun:16, blockstun:10},
    HK:{dmg:12,startup:13,active:6, recovery:20, range:58, height:54, push:13, hitstun:21, blockstun:13},
  },
  grappler: {
    LP:{dmg:5, startup:5, active:5, recovery:10, range:46, height:55, push:5,  hitstun:12, blockstun:8},
    MP:{dmg:8, startup:9, active:7, recovery:15, range:58, height:76, push:8,  hitstun:18, blockstun:11},
    HP:{dmg:13,startup:14,active:6, recovery:23, range:54, height:86, push:15, hitstun:26, blockstun:15},
    LK:{dmg:5, startup:6, active:5, recovery:10, range:42, height:34, push:5,  hitstun:12, blockstun:8},
    MK:{dmg:9, startup:10,active:6, recovery:16, range:50, height:48, push:9,  hitstun:18, blockstun:11},
    HK:{dmg:14,startup:15,active:7, recovery:25, range:56, height:58, push:17, hitstun:27, blockstun:16},
  }
};

// ---------- Specials (motion + button-type) ----------
const SPECIALS = {
  zoner: [
    { motion:'qcf', pattern:MOTIONS.qcf, buttonType:'P', kind:'proj', name:'Football Pass', emoji:'🏈',
      defs:{
        L:{dmg:6, startup:8,  active:1, recovery:15, speed:8,   life:80,  hitstun:14, blockstun:9,  volley:1},
        M:{dmg:6, startup:10, active:1, recovery:20, speed:9,   life:85,  hitstun:17, blockstun:11, volley:2},
        H:{dmg:6, startup:13, active:1, recovery:26, speed:10.5,life:90,  hitstun:21, blockstun:13, volley:3},
      }},
    { motion:'qcb', pattern:MOTIONS.qcb, buttonType:'P', kind:'proj', name:'Baseball Lob', emoji:'⚾',
      defs:{
        L:{dmg:5, startup:10, active:1, recovery:16, speed:5.5, life:95,  hitstun:15, blockstun:9},
        M:{dmg:8, startup:12, active:1, recovery:19, speed:6,   life:100, hitstun:18, blockstun:11},
        H:{dmg:11,startup:15, active:1, recovery:24, speed:6.5, life:105, hitstun:22, blockstun:13},
      }},
    { motion:'qcf', pattern:MOTIONS.qcf, buttonType:'K', kind:'dash-melee', name:'Blitz Rush', emoji:'💨',
      defs:{
        L:{dmg:8, startup:10, active:6, recovery:16, range:40, height:70, push:10, hitstun:16, blockstun:10, dashSpeed:9},
        M:{dmg:11,startup:12, active:6, recovery:19, range:44, height:72, push:12, hitstun:19, blockstun:12, dashSpeed:11},
        H:{dmg:15,startup:14, active:7, recovery:24, range:48, height:74, push:16, hitstun:23, blockstun:14, dashSpeed:13},
      }},
  ],
  grappler: [
    { motion:'← →', pattern:MOTIONS.bf, buttonType:'P', kind:'dash-melee', name:'Because I Said So', emoji:'🙅',
      defs:{
        L:{dmg:4, startup:12, active:16, recovery:18, range:55, height:75, push:4,  hitstun:20, blockstun:12, dashSpeed:6,  multiHit:3, hitGap:5},
        M:{dmg:5, startup:14, active:18, recovery:21, range:60, height:78, push:5,  hitstun:24, blockstun:14, dashSpeed:7,  multiHit:3, hitGap:5},
        H:{dmg:7, startup:17, active:20, recovery:25, range:66, height:82, push:7,  hitstun:29, blockstun:17, dashSpeed:8,  multiHit:3, hitGap:5},
      }},
    { motion:'hcf', pattern:MOTIONS.hcf, buttonType:'K', kind:'proj', name:'No-Can-Do', emoji:'🍖',
      defs:{
        L:{dmg:6, startup:14, active:1, recovery:20, speed:6,  hitstun:15, blockstun:10},
        M:{dmg:8, startup:16, active:1, recovery:22, speed:8,  hitstun:18, blockstun:12},
        H:{dmg:10,startup:18, active:1, recovery:25, speed:10, hitstun:21, blockstun:14},
      }},
    { motion:'dp', pattern:MOTIONS.dp, buttonType:'P', kind:'rising', name:'Ask Your Mom', emoji:'🙃',
      defs:{
        L:{dmg:10,startup:4, active:12, recovery:20, range:50, height:150, push:6,  hitstun:30, blockstun:14, rise:-9},
        M:{dmg:13,startup:5, active:14, recovery:24, range:54, height:165, push:8,  hitstun:34, blockstun:16, rise:-11},
        H:{dmg:17,startup:6, active:16, recovery:28, range:58, height:180, push:10, hitstun:38, blockstun:18, rise:-13},
      }},
  ]
};

// KI damage: the dads' numbers above were Dad Fighter's (about a third of KI's). KI1's hit records give a light hit
// 3 whole units, most hits 8 and heavies 12, on a 120-unit bar, plus a quarter (KI1 damage, js/engine/native-damage.js).
// On a 250 hp bar that is about 10 / 23 / 33, so the tables are scaled to land there; DMG_SCALE keeps meter gain,
// white-damage recovery and chip where they were.
const DMG_SCALE = 2.6;
const KI_NORMAL_SCALE = { L: 2.3, M: 2.9, H: 2.6 };
for (const set of Object.values(NORMALS)) for (const [code, n] of Object.entries(set)) n.dmg = Math.round(n.dmg * KI_NORMAL_SCALE[code[0] === 'L' ? 'L' : code[0] === 'M' ? 'M' : 'H']);
for (const list of Object.values(SPECIALS)) for (const sp of list) for (const d of Object.values(sp.defs)) d.dmg = Math.round(d.dmg * 2.4);
// KI1 combo damage scale by hit (88033DCC): full, full, 13/16, 11/16, 1/2, 3/8, then 1/4 for every hit after
const KI_COMBO_SCALE = [1, 1, 0.8125, 0.6875, 0.5, 0.375, 0.25];
// Auto-doubles cross over (the cross KI1 uses after a jump-in): the second hit is the paired button's attack
const CROSS = { HP: 'MK', MK: 'HP', LP: 'LK', LK: 'LP', MP: 'HK', HK: 'MP' };

const ARCHETYPE_INFO = {
  zoner:    { name:'Coach Gore',   color:'#3E8EDE', dark:'#1e4a7c' },
  grappler: { name:'Sorry Chief',  color:'#E2603B', dark:'#7c2f1e' },
};


// ---------- Sound effects ----------
const SFX_DATA = {
  explosion1: "assets/dad-fighter/sfx/explosion1.mp3",
  explosion2: "assets/dad-fighter/sfx/explosion2.mp3",
  knockdownThud: "assets/dad-fighter/sfx/knockdownThud.mp3",
  hitDefault: "assets/dad-fighter/sfx/hitDefault.mp3",
  hitSweep: "assets/dad-fighter/sfx/hitSweep.mp3",
  hitUppercut: "assets/dad-fighter/sfx/hitUppercut.mp3",
};
const SFX_VOLUME = 0.25;   // under the music and the menu sounds (Options › Sound › Effects scales it further)
let sfxMuted = false;
function playSfx(key, fighter, volumeMult = 1){
  if (sfxMuted) return;
  env.sfx(SFX_DATA[key], SFX_VOLUME * volumeMult, !!fighter && fighter === p2);
}
function playRandomSfx(keys, fighter, volumeMult){
  playSfx(keys[Math.floor(Math.random()*keys.length)], fighter, volumeMult);
}
function fighterVoice(fighter, cue){
  if (sfxMuted) return;
  const bank = fighter.archetype === 'grappler' ? 'chief' : 'coach';
  env.fighterVoice?.(bank, cue, fighter === p2);
}
function playPain(fighter){
  fighterVoice(fighter, 'pain');
}

// Music: the screen plays it (env.musicState: normal, red in Danger, ending; null stops it).

function updateSpriteAnim(f){}   // Fighter Shapes: no sprite animation

// ---------- Move resolution helpers ----------
// Combo roles, akin to Killer Instinct:
//  opener     - a non-projectile special landed on a fresh (non-comboing) opponent. Starts the combo state.
//  autoDouble - any normal (LP/MP/HP/LK/MK/HK) thrown while the opponent is already in a combo state.
//               Automatically becomes a 2-hit sequence instead of its usual single hit.
//  linker     - a non-projectile special's Light/Medium version, thrown mid-combo. Extends the combo.
//               Light = 1 hit, Medium = 2 hits.
//  ender      - a non-projectile special's Heavy version, thrown mid-combo. Cashes the combo out for bonus
//               damage that scales with how many linkers/auto-doubles preceded it, then closes the combo.
//               Normally can't be Combo Broken -- UNLESS it's thrown directly off an opener with nothing
//               in between, in which case it's just as breakable as anything else.
// Grounded normals thrown at a non-comboing opponent are just single-hit pokes: they damage and stun, but
// (like real KI) they can't open a combo by themselves.
const ENDER_LEVEL_MULT = [1, 1.15, 1.3, 1.5];
// Commit meter (akin to KI's KV meter): fills as a combo goes on. Once full, the combo can no
// longer be extended with normals/linkers -- only cashed out. Forces a real decision instead of infinite combos.
// Per real KI balance: light attacks build a LOT of meter (short, hard-to-break combos), heavy attacks build
// very little (longer combos, but easier for the opponent to see coming and defend/break).
const METER_MAX = 100;
const METER_FILL = { L: 28, M: 18, H: 8 };
// How fast pending (white) damage recovers per frame once a combo drops without being broken or cashed out.
const WHITE_RECOVER_RATE = 0.6 * DMG_SCALE;

// Chip damage: a blocked hit still gets a sliver of its damage through. Never lethal on its own -- once chip
// has ground someone down to 1 HP, block becomes a full wall again (no more damage gets through it).
const CHIP_DAMAGE_RATIO = 0.15;

// Command grab (LP+LK, same frame, from standing/walking/crouching/blocking range).
const GRAB_RANGE = 85;
const GRAB_DAMAGE = 30;   // KI1 throws: about 12 whole units
const GRAB_KNOCKBACK = 70;
const GRAB_HITSTUN = 40;
const GRAB_RECOVER = 16;      // attacker's own recovery after a successful grab
const GRAB_WHIFF_RECOVER = 10; // shorter recovery if the grab found nobody in range

// "Dad Rage" (EX) meter: two bars, one EX move per bar. Builds from damage dealt and taken, on both hits
// and blocked chip. EX inputs are a Heavy + a Light-or-Medium of the same button type pressed on the same
// frame (e.g. HP+LP, HP+MP for punches; HK+LK, HK+MK for kicks), combined with the special's normal motion.
// KI Ultimate meters: Coach Gore runs a KI2 super meter (192 units, two levels of 96; an EX move spends a level), Sorry Chief KI1
// Shadow Pips (a combo breaker refills three; an EX move spends one). Dad Rage's gains feed the KI2 meter.
const EX_METER_MAX = 192;
const EX_BAR = 96;
function meterKind(f){ return f.archetype === 'grappler' ? 'ki1' : 'ki2'; }
function gainMeter(f, amount){ if (meterKind(f) === 'ki2') f.exMeter = Math.min(EX_METER_MAX, f.exMeter + amount * 0.96); }
// meter from damage: the same as before the KI damage scale
function gainMeterFromDamage(f, dmg){ gainMeter(f, dmg / DMG_SCALE); }
function canEx(f){ return meterKind(f) === 'ki1' ? f.pips > 0 : f.exMeter >= EX_BAR; }
function spendEx(f){ if (meterKind(f) === 'ki1') f.pips--; else f.exMeter -= EX_BAR; }
const EX_DAMAGE_MULT = 1.5;
const EX_GLOW_FRAMES = 34; // how long the post-move glow trail lingers

function codeFor(level, type){ return level + type; }

// Guarantees the defender is still in hitstun by the time the attacker recovers, so a follow-up input actually
// has a window to land -- otherwise hitstun/recovery numbers can silently make combos impossible to confirm
// no matter how well-timed the input is. margin = how many frames of real frame-advantage to leave on top.
function withAdvantage(mv, margin){
  const minHitstun = mv.active + mv.recovery + margin;
  if (mv.hitstun < minHitstun) mv.hitstun = minHitstun;
  return mv;
}

function buildMoveFromButton(f, opp, code, matchedSpecial){
  const { level } = BUTTONS[code];
  if (matchedSpecial){
    const sp = matchedSpecial;
    const base = sp.defs[level];
    if (sp.kind === 'proj'){
      return { ...base, strength: level, kind: 'proj', name: sp.name, emoji: sp.emoji, comboRole: null };
    }
    if (!opp.comboOpen){
      return withAdvantage({ ...base, strength: level, kind: sp.kind, name: sp.name, emoji: sp.emoji, comboRole: 'opener' }, 22);
    }
    // Heavy always cashes out as an Ender, even at a full meter -- that's the intended release valve.
    if (level === 'H'){
      return withAdvantage({ ...base, strength: level, kind: sp.kind, name: sp.name, emoji: sp.emoji, comboRole: 'ender' }, 22);
    }
    // Meter's maxed and this isn't the cash-out -- causes a blowout: the combo ends right here without
    // being cashed out, so the pending white damage survives and starts regenerating like any dropped combo.
    if (opp.comboMeter >= METER_MAX){
      return withAdvantage({ ...base, strength: level, kind: sp.kind, name: sp.name, emoji: sp.emoji, comboRole: 'blowout' }, 22);
    }
    const linker = { ...base, strength: level, kind: sp.kind, name: sp.name, emoji: sp.emoji, comboRole: 'linker' };
    if (level === 'M' && !base.multiHit){
      linker.multiHit = 2;
      linker.hitGap = 8;
      linker.active = base.active + linker.hitGap; // room for the 2nd hit to actually land within the active window
      linker.dmg = Math.round(base.dmg * 0.6);
    }
    return withAdvantage(linker, 22);
  }

  const base = NORMALS[f.archetype][code];
  if (opp.comboOpen && opp.comboMeter < METER_MAX){
    return withAdvantage({
      ...base, strength: level, kind: 'melee', comboRole: 'autoDouble', button: code,
      dmg: Math.round(base.dmg * 0.55),
      active: base.active + 10,
      recovery: base.recovery + 4,
      multiHit: 2, hitGap: 8,
      cross: crossHit(f, code),
    }, 8);
  }
  if (opp.comboOpen && opp.comboMeter >= METER_MAX){
    // Meter's full -- a normal here causes a blowout instead of a free extra hit.
    return withAdvantage({ ...base, strength: level, kind: 'melee', comboRole: 'blowout', button: code }, 8);
  }
  // Jump-in Heavy Punch/Kick, landed fresh: unlike other grounded normals, a jump-in heavy is a real combo
  // starter, same as an opener special -- this is what makes jumping in and confirming into a combo work.
  const isJumpInHeavy = (f.state === 'jump' || f.y < GROUND_Y) && level === 'H';
  return withAdvantage({ ...base, strength: level, kind: 'melee', comboRole: isJumpInHeavy ? 'opener' : null, button: code }, 8);
}

// the second hit of an auto-double: the crossed button's attack (reach, height, strength, damage)
function crossHit(f, code){
  const c = CROSS[code], n = NORMALS[f.archetype][c];
  return { button: c, strength: c[0], range: n.range, height: n.height, dmg: Math.round(n.dmg * 0.55) };
}
function matchMotion(buffer, pattern, frame, maxAge=20){
  let idx = 0, lastFrame = null;
  for (const e of buffer){
    if (idx < pattern.length && e.dir === pattern[idx]){ idx++; lastFrame = e.frame; }
  }
  return idx === pattern.length && lastFrame !== null && (frame - lastFrame) <= maxAge;
}
function resolveMoveForButton(f, opp, code, frame){
  const { type } = BUTTONS[code];
  const candidates = SPECIALS[f.archetype]
    .filter(s => s.buttonType === type)
    .sort((a,b) => b.pattern.length - a.pattern.length);
  for (const sp of candidates){
    if (matchMotion(f.motionBuffer, sp.pattern, frame)){
      return buildMoveFromButton(f, opp, code, sp);
    }
  }
  return buildMoveFromButton(f, opp, code, null);
}

// EX version of a motion special: same motion input, but thrown with an extra Light/Medium punch or kick
// held alongside the Heavy one. Built off the special's Heavy-tier numbers (bigger payoff, same as the
// button that has to be part of the chord), boosted further, and flagged isEX for the glow + meter spend.
// Not part of the combo economy (comboRole stays null) -- it's a real, unblockable-through-guard-chip hit
// like any raw special, just a stronger one.
function buildExMove(sp){
  const base = sp.defs.H;
  const mv = {
    ...base, strength: 'H', kind: sp.kind, name: `EX ${sp.name}`, emoji: sp.emoji, comboRole: null, isEX: true,
    dmg: Math.round(base.dmg * EX_DAMAGE_MULT),
    hitstun: Math.round(base.hitstun * 1.15),
    blockstun: Math.round(base.blockstun * 1.15),
  };
  return sp.kind === 'proj' ? mv : withAdvantage(mv, 22);
}
function resolveExMove(f, buttonType, frame){
  const candidates = SPECIALS[f.archetype]
    .filter(s => s.buttonType === buttonType)
    .sort((a,b) => b.pattern.length - a.pattern.length);
  for (const sp of candidates){
    if (matchMotion(f.motionBuffer, sp.pattern, frame)) return buildExMove(sp);
  }
  return null;
}

function updateMotionBuffer(f, input, frame){
  const h = (input.right?1:0) - (input.left?1:0);
  const v = (input.up?1:0) - (input.down?1:0);
  const hp = h * f.facing;
  let dir;
  if (v === -1) dir = hp===-1?1: hp===1?3:2;
  else if (v === 1) dir = hp===-1?7: hp===1?9:8;
  else dir = hp===-1?4: hp===1?6:5;

  const buf = f.motionBuffer;
  if (buf.length === 0 || buf[buf.length-1].dir !== dir){
    buf.push({ dir, frame });
    if (buf.length > 14) buf.shift();
  }
  f.motionBuffer = buf.filter(e => frame - e.frame <= 40);
}

// ---------- Fighter ----------
class Fighter {
  constructor(archetype, x, facing){
    this.archetype = archetype;
    this.info = ARCHETYPE_INFO[archetype];

    this.x = x; this.y = GROUND_Y; this.vx = 0; this.vy = 0;
    this.facing = facing;
    this.w = 46; this.h = 128; this.crouchH = 88;

    this.maxHp = 250; this.hp = 250;
    this.state = 'idle';
    this.attack = null;
    this.attackTimer = 0; this.attackPhase = null;
    this.hitsThisSwing = 0; this.hitGapTimer = 0; this.attackElapsed = 0;
    this.wasCrouchingWhenHit = false;
    this.hardKnockdown = false;
    this.blockLockTimer = 0;
    this.wasCrouchingOnAttack = false;
    this.aerialAttack = false;
    this.hasAirAttacked = false;

    this.hitstunTimer = 0; this.blockstunTimer = 0; this.stunnedTimer = 0;
    this.knockbackTimer = 0; this.knockbackPerFrame = 0;
    this.isBlocking = false;
    this.comboCounter = 0;
    this.lastMoveStrength = null;

    // Killer-Instinct-style combo state (tracked on the fighter while they're the one being combo'd)
    this.comboOpen = false;
    this.comboLinkCount = 0;
    this.enderUnbreakable = false;
    this.comboMeter = 0;      // fills as the combo goes; once full, only an Ender can continue/close it
    this.whiteHp = 0;         // pending "at risk" damage from the current combo, not yet locked in
    this.comboCallout = null; // {text, color, life} - the small Opener/Linker/Ender readout in the HUD

    this.inputBuffer = null; this.inputBufferTimer = 0;
    this.impactButtons = {};
    this.breakerFlashTimer = 0;
    this.hitFlashTimer = 0;
    this.blockFlashTimer = 0;

    this.motionBuffer = [];
    this._prevBtn = { LP:false, MP:false, HP:false, LK:false, MK:false, HK:false };
    this._prevTaunt = false;
    this._breakerConsumed = false;
    this.lastPress = { LP:-999, MP:-999, HP:-999, LK:-999, MK:-999, HK:-999 };
    this.tauntTimer = 0;
    this.grabRecoverTimer = 0; // brief lockout after throwing (or whiffing) a grab

    this.exMeter = 0;          // KI2 super meter (Coach) -- 0..EX_METER_MAX, EX_BAR spent per EX move
    this.pips = 0;             // KI1 Shadow Pips (Sorry Chief) -- a breaker sets three, an EX move spends one
    this.second = false;       // on the last life bar
    this.exGlowTimer = 0;      // counts down while the EX aura/trail should still be rendering
    this.exTrail = [];         // recent {x,y} snapshots for the EX afterimage trail

    this.aiTimer = 0; this.aiState = 'approach'; this._aiBreakerTried = false;
    this._aiBlockDecided = false; this._aiWillBlock = false; this._aiBlockCrouch = false;
    this.animState = null; this.animFrame = 0; this.animTimer = 0;
    this.control = { type:'ai' };
  }

  get actionable(){
    return (this.state === 'idle' || this.state === 'walk' || this.state === 'crouch') && this.grabRecoverTimer <= 0;
  }

  startAttack(mv){
    this.inputBuffer = null;
    if (mv.name) this.motionBuffer = [];
    this.isBlocking = false;
    this.blockLockTimer = 0;
    this.wasCrouchingOnAttack = (this.state === 'crouch');
    this.aerialAttack = (this.state === 'jump' || this.y < GROUND_Y);
    // KI: a jump punch or kick stays out until its user lands (landing ends it, see updateFighter)
    if (this.aerialAttack && !mv.name) mv = { ...mv, active: 90 };
    this.attack = mv;
    this.state = 'attack';
    this.attackPhase = 'startup';
    this.attackTimer = mv.startup;
    this.hitsThisSwing = 0;
    this.hitGapTimer = 0;
    this.attackElapsed = 0;
    if (!this.aerialAttack) this.vx = 0;   // a jump attack keeps the jump's arc (KI)

    fighterVoice(this, mv.name ? mv.name.replace(/^EX /, '') : 'exert');
  }
  bufferAttack(code, mv){
    const special = mv.name && SPECIALS[this.archetype].find(move => move.name === mv.name);
    this.inputBuffer = { code, special };
    this.inputBufferTimer = ATTACK_BUFFER_FRAMES;
  }
  startTaunt(){
    fighterVoice(this, 'taunt');
    this.state = 'taunt';
    this.tauntTimer = 42; // pure flavor -- purely cosmetic, no combat properties, but still interruptible/punishable
    this.vx = 0;
  }
}

// ---------- Match state ----------
let p1, p2, projectiles = [];
let matchPhase = 'select';
let phaseTimer = 0;
let roundTimeLeft = ROUND_TIME;
let wins = [0,0];
let announce = [];
let shake = 0;
let impactPause = 0;
const impactShortcuts = new Set();
let frame = 0;
let sparks = [];

function assignP1Control(){ if (p1) p1.control = { type:'pad', side:0 }; }
function assignP2Control(){ if (p2) p2.control = { type:'ai' }; }
function startPressed(){ return env.pressed(0, 'Start') || env.pressed(0, 'Confirm'); }
function pauseTogglePressed(){ return env.held(0, 'Start'); }
let paused = false;
let _pauseTogglePrev = false;

// Character select (KI Ultimate demo): Player 1 picks Coach Gore or Sorry Chief, the CPU picks at random.
const ROSTER = ['zoner', 'grappler'];
let selIndex = 0;
function newFighter(carry){
  p1 = new Fighter(ROSTER[selIndex], 300, 1);
  p2 = new Fighter(cpuArchetype, 660, -1);
  // Mirror match: P2 gets its own label so the HUD and banners stay unambiguous.
  if (cpuArchetype === p1.archetype) p2.info = { ...p2.info, name: p1.info.name + ' (P2)' };
  // a life bar ended: the fight goes on with each fighter's health, bar and meter as they were
  if (carry) [p1, p2].forEach((f, i) => Object.assign(f, carry[i]));
  projectiles = [];
  assignP1Control();
  assignP2Control();
}
let cpuArchetype = 'zoner';

let pendingCarry = null;
let walkback = null;
function startRound(carry){
  newFighter(carry);
  walkback = null;
  impactPause = 0;
  impactShortcuts.clear();
  fin = null; finishWin = null; pendingWinBanner = null; victory = []; mom = null;
  if (!carry) roundTimeLeft = ROUND_TIME;   // KI: one clock for the whole fight, it doesn't reset when a bar ends
  matchPhase = 'roundIntro';
  phaseTimer = carry ? 24 : 100;
  if (!carry) pushAnnounce('READY', '#FFC845', 60, 70);
}

function startMatch(){
  env.resetVoices?.();
  wins = [0,0];
  announce = [];   // a rematch drops the last fight's banners (the winner's stays up until cleared)
  startRound(null);
  env.musicState('normal');
}
function toSelect(){ matchPhase = 'select'; paused = false; announce = []; env.resetVoices?.(); env.musicState(null); }

function pushAnnounce(text, color, size, life, after = false){
  announce.push({ text, life:life||70, maxLife:life||70, color: color||'#FFC845', size: size||34, serial: ++announceSerial });
  env.announce?.(text.replace(' (P2)', ''), after);
}
let announceSerial = 0;

const STEP = 1000/60;

// ---------- Finishers (KI Ultimate's finishing moves, under Dad Fighter names) ----------
//  Final Warning (an Ultimate) and Dad-a-strophic Combo (an Ultra): thrown as a combo ender into a foe in Danger
//    on their last bar -- the fight ends with it.
//  Lights Out (the No Mercies: The Belt, Bedtime) and Who's Your Daddy (the Humiliation, only for a winner who never
//    lost a bar): in the few seconds after the last bar empties, while the loser stands dazed.
const FINISH_INPUTS = {
  zoner:    { ultra: { pattern: MOTIONS.hcb, button: 'HP' }, ultimate: { pattern: MOTIONS.hcf, button: 'HK' } },
  grappler: { ultra: { pattern: MOTIONS.hcb, button: 'HP' }, ultimate: { pattern: MOTIONS.qcf, button: 'HK' } },
};
const NO_MERCY_INPUTS = { belt: { pattern: [4,6], button: 'HP' }, bedtime: { pattern: [2,5,2], button: 'HK' } };
const FINISH_WINDOW = 150;   // frames the loser stands dazed
const FINISH_NAMES = { ultra: 'DAD-A-STROPHIC COMBO', ultimate: 'FINAL WARNING', belt: 'THE BELT', bedtime: 'BEDTIME', daddy: "WHO'S YOUR DADDY?" };
let fin = null;              // the running finisher: { kind, by, on, t, hits }
let finishWin = null;        // the dazed window: { winner, loser, t }

function canFinishCombo(f, opp){
  return opp.second && (danger(opp) || opp.hp <= 0) && !opp.hardKnockdown &&
    opp.comboOpen && opp.state === 'hitstun' && Math.abs(opp.x - f.x) < 170;
}
function tryComboFinisher(f, opp, justPressed){
  if (!canFinishCombo(f, opp)) return false;
  const set = FINISH_INPUTS[f.archetype];
  for (const kind of ['ultra', 'ultimate']){
    const inp = set[kind];
    const action = kind === 'ultra' ? 'Ultra' : 'Ultimate';
    const shortcut = env.finisherPressed(action) || impactShortcuts.has(action);
    if (shortcut || (justPressed[inp.button] && matchMotion(f.motionBuffer, inp.pattern, frame))){
      startFinisher(kind, f, opp); return true;
    }
  }
  return false;
}
function startFinisher(kind, by, on){
  fin = { kind, by, on, t: 0, hits: on.comboCounter || 0, startHp: Math.max(1, on.hp) };
  matchPhase = 'finisher';
  projectiles = [];
  by.state = 'idle'; by.vx = 0; by.attack = null;
  by.facing = on.x >= by.x ? 1 : -1;
  on.state = 'hitstun'; on.hitstunTimer = 999; on.vx = 0; on.isBlocking = false;
}
function openFinishWindow(winner, loser){
  matchPhase = 'finish';
  finishWin = { winner, loser, t: 0 };
  projectiles = [];
  loser.hp = 0; loser.state = 'stunned'; loser.vx = 0; loser.attack = null; loser.whiteHp = 0;
  winner.state = 'idle'; winner.vx = 0; winner.attack = null;
  winner.facing = loser.x >= winner.x ? 1 : -1;
  winner.motionBuffer = []; winner._prevBtn = {};
  pushAnnounce('FINISH HIM', '#FFC845', 60, FINISH_WINDOW);
  playPain(loser);
}
// the winner's buttons during the dazed window (a human's pad, or the CPU's pick after a beat)
function finishWindowChoice(f){
  const lostABar = f.second;
  if (f.control.type === 'ai'){
    if (finishWin.t !== 55) return null;
    const r = Math.random();
    if (!lostABar && r < 0.3) return 'daddy';
    return r < 0.55 ? 'belt' : r < 0.8 ? 'bedtime' : null;
  }
  const input = getInputState(f), justPressed = {};
  for (const code of [...BUTTON_CODES, 'taunt']){ justPressed[code] = input[code] && !f._prevBtn[code]; f._prevBtn[code] = input[code]; }
  updateMotionBuffer(f, input, frame);
  if (!lostABar && (justPressed.taunt || env.finisherPressed('Humiliation'))) return 'daddy';
  // The demo has two No Mercies. The third slot uses the first, as in KI Ultimate.
  if (env.finisherPressed('NoMercy1') || env.finisherPressed('NoMercy3')) return 'belt';
  if (env.finisherPressed('NoMercy2')) return 'bedtime';
  for (const kind of ['belt', 'bedtime']){
    const inp = NO_MERCY_INPUTS[kind];
    if (justPressed[inp.button] && matchMotion(f.motionBuffer, inp.pattern, frame)) return kind;
  }
  return null;
}
// a fighter flying free during a finisher: the roof holds them, past its edge they drop
function finisherPhysics(f){
  f.vy += GRAVITY; f.x += f.vx; f.y += f.vy;
  const onRoof = f.x > -40 && f.x < GAME_W + 40;
  if (onRoof && f.y >= GROUND_Y){ f.y = GROUND_Y; f.vy = 0; f.vx *= 0.8; }
}
function lashFlash(f){ f.hitFlashTimer = 6; pushSpark(f.x, f.y - 70, SHAPE_ORANGE); }
function stepFinish(){
  frame++;
  updateAnnounce();
  if (shake > 0) shake -= 1;
  [p1, p2].forEach(f => { if (f.hitFlashTimer > 0) f.hitFlashTimer--; });
  if (matchPhase === 'finish'){
    const w = finishWin; w.t++;
    const pick = finishWindowChoice(w.winner);
    if (pick){ finishWin = null; startFinisher(pick, w.winner, w.loser); return; }
    if (w.t >= FINISH_WINDOW){
      // no finisher: the loser drops
      finishWin = null;
      w.loser.state = 'hitstun'; w.loser.hardKnockdown = true; w.loser.hitstunTimer = 60;
      playSfx('knockdownThud', w.loser, 0.8);
      winMatch(w.winner);
    }
    return;
  }
  if (fin.kind === 'mom'){ stepMom(); return; }
  const s = fin, by = s.by, on = s.on, away = by.facing; s.t++;
  const hit = (dmgFrac, strength, h) => {
    s.hits++; on.comboCounter = s.hits; on.hp = Math.max(0, Math.round(s.startHp * (1 - dmgFrac)));
    by.state = 'attack'; by.attackPhase = 'active'; by.attack = { kind: 'melee', range: 62, height: h, strength };
    on.hitFlashTimer = 4; on.x += away * 2; pushSpark(on.x - away * 20, GROUND_Y - h * 0.7, SHAPE_STRENGTH[strength]);
    playSfx(s.hits % 3 ? 'hitDefault' : 'hitSweep', by, 0.8);
    if (s.hits % 5 === 0) playPain(on);
  };
  const end = name => {
    on.hp = 0; by.state = 'idle'; by.attack = null;
    if (name) pushAnnounce(name, '#FFC845', 52, 110, name === 'LIGHTS OUT');
    fin = null; winMatch(by, name ? 110 : 40, 'finisher');
  };
  if (s.kind === 'ultra'){
    // Dad-a-strophic Combo: a long string of hits, then a launch off the roof
    const N = 18;
    if (s.t % 7 === 0 && s.t / 7 <= N){
      const k = s.t / 7, str = ['L', 'M', 'H'][k % 3];
      hit(k / N * 0.95, str, k % 2 ? 40 : 72);
      if (k === N){ on.vy = -15; on.vx = away * 9; on.y = GROUND_Y - 1; playSfx('hitUppercut', by); playSfx('explosion1', by, 0.7); shake = 10; }
    }
    if (s.t > 7 * N) finisherPhysics(on);
    if (s.t === 7 * N + 70){ on.hp = 0; end(FINISH_NAMES.ultra); }
    return;
  }
  if (s.kind === 'ultimate'){
    // Final Warning: a short string, the warning, then the dad's own blow
    if (s.t <= 28 && s.t % 7 === 0) hit(s.t / 28 * 0.5, ['L', 'M', 'M', 'H', 'H'][s.t / 7], 66);
    if (s.t === 34){ by.state = 'idle'; by.attack = null; pushAnnounce('FINAL WARNING', '#FF4D8C', 60, 70); }
    if (by.archetype === 'zoner'){
      // Coach Gore: the long bomb -- a giant football through the defender and off the roof
      if (s.t === 60){ s.ball = { x: by.x + away * 30, vx: away * 22 }; }
      if (s.ball){ s.ball.x += s.ball.vx; if (!s.blown && (s.ball.x - on.x) * away >= -30){
        s.blown = true; on.vx = away * 16; on.vy = -13; on.y = GROUND_Y - 1; on.hp = 0; on.comboCounter = ++s.hits;
        playSfx('explosion2', by); playPain(on); shake = 16; lashFlash(on);
      } }
      if (s.blown) finisherPhysics(on);
      if (s.t === 150) end('');
    } else {
      // Sorry Chief: "Sorry, can't do that" -- straight up and down onto the roof, flattening the defender
      if (s.t === 60){ by.vy = -17; by.vx = (on.x - by.x) / 54; }
      if (s.t > 60 && !s.landed){
        by.vy += GRAVITY; by.x += by.vx; by.y += by.vy;
        if (by.y >= GROUND_Y && s.t > 70){ by.y = GROUND_Y; s.landed = s.t; on.pose = { sx: 1.8, sy: 0.2 }; on.hp = 0; on.comboCounter = ++s.hits;
          playSfx('explosion1', by); playSfx('knockdownThud', on); shake = 18; s.wave = 0; }
      }
      if (s.wave !== undefined) s.wave += 12;
      if (s.t === 160) end('');
    }
    return;
  }
  if (s.kind === 'belt'){
    // The Belt: three lashes, the last one sends them off the roof
    if ([30, 55, 80].includes(s.t)){
      s.lash = 10; lashFlash(on); playSfx('hitSweep', by); playPain(on);
      on.x += away * 10;
      if (s.t === 80){ on.vx = away * 14; on.vy = -12; on.y = GROUND_Y - 1; shake = 12; playSfx('hitUppercut', by); }
    }
    if (s.lash > 0) s.lash--;
    if (s.t > 80) finisherPhysics(on);
    if (s.t === 85) pushAnnounce('THE BELT', '#FFC845', 56, 80);
    if (s.t === 170) end('LIGHTS OUT');
    return;
  }
  if (s.kind === 'bedtime'){
    // Bedtime: the loser lies down, the lights go out
    if (s.t === 20){ on.state = 'hitstun'; on.hardKnockdown = true; on.hitstunTimer = 60; playSfx('knockdownThud', on, 0.7); }
    if (s.t === 40) pushAnnounce('BEDTIME', '#73D9FF', 56, 80);
    if (s.t === 175) end('LIGHTS OUT');
    return;
  }
  if (s.kind === 'daddy'){
    // Who's Your Daddy: the loser shrinks to kid size and dances
    on.state = 'idle'; on.hitstunTimer = 0;
    const k = Math.min(1, s.t / 30);
    on.pose = { sx: 1 - 0.45 * k, sy: 1 - 0.45 * k };
    if (s.t > 30){ on.y = GROUND_Y - Math.abs(Math.sin(s.t / 7)) * 30; on.facing = ((s.t / 20) | 0) % 2 ? 1 : -1; }
    if (s.t === 30){ pushAnnounce("WHO'S YOUR DADDY?", '#FFC845', 52, 120); }
    if (s.t === 190){ on.y = GROUND_Y; end('HUMILIATION'); }
  }
}
function drawFinisherFx(){
  const s = fin;
  if (!s || s.kind === 'mom') return;
  const by = s.by, on = s.on, away = by.facing;
  ctx.save();
  if (s.kind === 'belt' && s.t >= 15 && s.t < 90){
    // the belt: a strap from the dad's hand, cracked toward the defender on each lash
    const hx = by.x + away * 26, hy = GROUND_Y - 88, reach = s.lash > 0 ? Math.abs(on.x - by.x) + 10 : 50;
    const tx = by.x + away * reach, ty = s.lash > 0 ? GROUND_Y - 70 : GROUND_Y - 150;
    ctx.strokeStyle = '#7a4a1e'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.quadraticCurveTo((hx + tx) / 2, Math.min(hy, ty) - 50, tx, ty); ctx.stroke();
    ctx.fillStyle = '#c8c8c8'; ctx.fillRect(hx - 9, hy - 9, 18, 18);
  }
  if (s.kind === 'ultimate' && s.ball && !s.blown){
    ctx.fillStyle = '#8a4b1f'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(s.ball.x, GROUND_Y - 80, 70, 40, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(s.ball.x - 30, GROUND_Y - 80); ctx.lineTo(s.ball.x + 30, GROUND_Y - 80); ctx.stroke();
  }
  if (s.kind === 'ultimate' && s.wave !== undefined && s.wave < 500){
    ctx.strokeStyle = `rgba(255,200,69,${1 - s.wave / 500})`; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.ellipse(by.x, GROUND_Y, s.wave, s.wave * 0.18, 0, 0, Math.PI * 2); ctx.stroke();
  }
  if (s.kind === 'ultimate' && s.t >= 34 && s.t < 60){
    // the warning: the screen dims around the dad
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, 0, GAME_W, GAME_H);
  }
  if (s.kind === 'bedtime' && s.t > 40){
    ctx.fillStyle = `rgba(0,0,0,${Math.min(0.92, (s.t - 40) / 60)})`; ctx.fillRect(0, 0, GAME_W, GAME_H);
    if (s.t > 70){
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
      for (let i = 0; i < 3; i++){
        const u = ((s.t - 70) / 40 + i / 3) % 1;
        ctx.globalAlpha = 1 - u; ctx.font = `bold ${22 + i * 10}px Arial`;
        ctx.fillText('Z', on.x + 20 + u * 50 + i * 12, GROUND_Y - 40 - u * 90 - i * 20);
      }
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
}
// Victory lines, by KI Ultimate's rules (js/engine/native-victory.js): Awesome after a finisher, Supreme when the winner
// never lost a bar, none on a time-out; Perfect as an extra line when the winner also never took a hit.
const VICTORY = { awesome: 'HELL YEAH BROTHER!', supreme: 'FATHER OF THE YEAR', perfect: "THAT'S MY BOY!" };
let victory = [];
// Time-out: Mom's Pissed. Mom walks in between the dads and ends the fight; whoever has more life left (both bars
// counted) wins, as in KI's time-out; dead even, Mom wins.
let mom = null;
function momArrives(){
  const life = f => f.hp + (f.second ? 0 : f.maxHp);
  const winner = life(p1) === life(p2) ? null : life(p1) > life(p2) ? p1 : p2;
  projectiles = [];
  [p1, p2].forEach(f => { f.state = 'idle'; f.attack = null; f.vx = 0; f.hitstunTimer = 0; f.isBlocking = false; f.comboOpen = false; f.whiteHp = 0; });
  const fromRight = (p1.x + p2.x) / 2 < GAME_W / 2;
  mom = { x: fromRight ? GAME_W + 70 : -70, t: 0, winner, yell: -1 };
  fin = { kind: 'mom', t: 0 };
  matchPhase = 'finisher';
}
function stepMom(){
  const m = mom; m.t++;
  const mid = (p1.x + p2.x) / 2;
  if (m.t <= 60) m.x += (mid - m.x) / Math.max(1, 61 - m.t);       // marches in, lands between them
  [p1, p2].forEach(f => { if (f.y < GROUND_Y || f.vy) finisherPhysics(f); f.facing = m.x >= f.x ? 1 : -1; });
  if (m.t === 12){ pushAnnounce("MOM'S PISSED", '#FF4D8C', 64, 110); }
  if (m.t === 66){
    // the yell: both dads get pushed apart and cower
    m.yell = 0; shake = 14; playSfx('explosion1', null, 0.6); playSfx('knockdownThud');
    [p1, p2].forEach(f => { f.hitFlashTimer = 8; f.vx = (f.x < m.x ? -1 : 1) * 7; });
  }
  if (m.yell >= 0) m.yell += 14;
  if (m.t > 66){
    [p1, p2].forEach(f => { f.vx *= 0.85; f.x = Math.max(40, Math.min(GAME_W - 40, f.x + f.vx)); f.pose = { sx: 1.05, sy: 0.8 }; });
  }
  if (m.t === 160){
    fin = null;
    if (m.winner) winMatch(m.winner, 0, 'timeout');
    else { matchPhase = 'matchEnd'; phaseTimer = 999999; pushAnnounce('MOM WINS', '#FF4D8C', 60, 999999); env.musicState('ending'); }
  }
}
function drawMom(){
  const m = mom;
  if (!m) return;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(m.x, GROUND_Y + 6, 34, 8, 0, 0, Math.PI * 2); ctx.fill();
  // Mom: a purple Fighter Shape, a bit taller than the dads, hair in a bun, wooden spoon raised
  const w = 50, h = 168, x = m.x - w / 2, y = GROUND_Y - h;
  ctx.fillStyle = 'rgb(170,60,210)';
  roundRect(ctx, x, y, w, h, 10); ctx.fill(); shapeEdge('#fff', 3);
  ctx.beginPath(); ctx.arc(m.x, y - 10, 16, 0, Math.PI * 2); ctx.fill(); shapeEdge('#fff', 3);
  const raised = m.t > 40;
  ctx.strokeStyle = '#b07a3c'; ctx.lineWidth = 8; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(m.x + 22, y + 50); ctx.lineTo(m.x + 30, raised ? y - 40 : y + 110); ctx.stroke();
  ctx.fillStyle = '#b07a3c'; ctx.beginPath(); ctx.ellipse(m.x + 31, raised ? y - 52 : y + 122, 9, 14, 0, 0, Math.PI * 2); ctx.fill();
  if (m.yell >= 0 && m.yell < 520){
    ctx.strokeStyle = `rgba(255,77,140,${1 - m.yell / 520})`; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(m.x, y + 30, m.yell, 0, Math.PI * 2); ctx.stroke();
  }
  if (m.t > 60){ ctx.fillStyle = '#ff4d8c'; ctx.font = 'bold 44px Arial'; ctx.textAlign = 'center'; ctx.fillText('!!', m.x, y - 40); }
  ctx.restore();
}

function winMatch(winner, delay, how){
  matchPhase = 'matchEnd';
  phaseTimer = 999999;
  wins[winner === p1 ? 0 : 1]++;
  if (winner === p1) env.playerWon?.();
  const flawless = !winner.second, lines = [];
  if (how === 'finisher') lines.push(VICTORY.awesome);
  else if (how !== 'timeout' && flawless) lines.push(VICTORY.supreme);
  if (flawless && winner.hp >= winner.maxHp) lines.push(VICTORY.perfect);
  const show = () => {
    pushAnnounce(winner.info.name.toUpperCase() + ' WINS', '#FFC845', 52, 999999, true);
    if (winner === p2) env.announce?.('YOU LOSE', true);
    for (const line of lines) env.announce?.(line, true);
    victory = lines;
  };
  if (delay) pendingWinBanner = { show, t: delay }; else show();
  env.musicState('ending');
}
let pendingWinBanner = null;

function update(){
  if (paused) return; // freezes everything -- physics, timers, AI, projectiles, animation -- all downstream

  if (matchPhase === 'select'){
    if (env.pressed(0, 'Left') || env.pressed(0, 'Right')){
      selIndex = 1 - selIndex; env.menuMove(); env.announce?.(ARCHETYPE_INFO[ROSTER[selIndex]].name);
    }
    if (env.pressed(0, 'Select')) { env.quit(); return; }
    if (startPressed()){ cpuArchetype = ROSTER[Math.random() < 0.5 ? 0 : 1]; env.menuPick(); startMatch(); }
    return;
  }
  if (matchPhase === 'roundIntro'){
    phaseTimer--;
    if (p1) updateSpriteAnim(p1);
    if (p2) updateSpriteAnim(p2);
    if (phaseTimer <= 0){ matchPhase = 'fighting'; pushAnnounce('FIGHT!', '#FFC845', 60, 45); }
    return;
  }
  if (matchPhase === 'finish' || matchPhase === 'finisher'){ stepFinish(); return; }
  if (matchPhase === 'roundEnd'){ stepWalkback(); return; }
  if (matchPhase === 'matchEnd'){
    phaseTimer--;
    if (pendingWinBanner && --pendingWinBanner.t <= 0){ pendingWinBanner.show(); pendingWinBanner = null; }
    if (matchPhase === 'matchEnd') [p1, p2].forEach(f => { if (f && f.y !== GROUND_Y && !f.pose) finisherPhysics(f); });
    updateAnnounce();
    if (p1) updateSpriteAnim(p1);
    if (p2) updateSpriteAnim(p2);
    if (matchPhase === 'matchEnd' && phaseTimer < 999999 - 90 && startPressed()) startMatch();
    if (matchPhase === 'matchEnd' && env.pressed(0, 'Select')) toSelect();
    return;
  }

  if (impactPause > 0){
    impactPause--;
    const input = getInputState(p1);
    updateMotionBuffer(p1, input, frame);
    for (const code of BUTTON_CODES){
      if (input[code] && !p1._prevBtn[code]) p1.impactButtons[code] = true;
      p1._prevBtn[code] = input[code];
    }
    for (const action of ['Ultra', 'Ultimate']){
      if (env.finisherPressed(action)) impactShortcuts.add(action);
    }
    return;
  }

  frame++;
  roundTimeLeft = Math.max(0, roundTimeLeft - STEP/1000);
  assignP1Control();
  assignP2Control();
  if (roundTimeLeft <= 0 && p1.hp > 0 && p2.hp > 0){
    // time: the fighter with less life left (both bars counted) loses the bar; even life plays the bar again
    roundTimeLeft = 0;
    momArrives();
    return;
  }
  env.musicState(danger(p1) || danger(p2) ? 'red' : 'normal');
  for (const fighter of [p1, p2]) if (danger(fighter) && !fighter.dangerCalled){
    fighter.dangerCalled = true;
    pushAnnounce('GROUNDED', '#FF4D8C', 54, 60);
  }

  dispatchInput(p1, p2);
  impactShortcuts.clear();
  if (matchPhase !== 'fighting') return;
  dispatchInput(p2, p1);
  if (matchPhase !== 'fighting') return;
  updateSpriteAnim(p1);
  updateSpriteAnim(p2);

  updateFighter(p1, p2);
  updateFighter(p2, p1);

  // A depleted fighter can still be juggled. If the attacker drops the combo, let the victim collapse.
  const depleted = [p1, p2].filter(f => f.hp <= 0);
  for (const f of depleted){
    if (f.state !== 'hitstun'){
      f.state = 'hitstun';
      f.hardKnockdown = true;
      f.hitstunTimer = 60;
    }
  }
  if (depleted.length && depleted.every(f => f.hardKnockdown && f.y >= GROUND_Y)){
    endRound(depleted);
    return;
  }

  separate(p1, p2);
  updateProjectiles();
  checkHits();
  updateAnnounce();

  if (shake > 0) shake -= 1;

}

function dispatchInput(f, opp){
  if (f.hp <= 0) return;
  if (f.control.type === 'ai') runAI(f, opp);
  else handleInput(f, opp);
}

function updateAnnounce(){
  for (const a of announce) a.life--;
  announce = announce.filter(a => a.life > 0);
}

// Danger: on the last bar with a quarter of it or less (KI1's 0x2000 of 0x7800): the bar flashes, the music turns red
function danger(f){ return !!f && f.second && f.hp > 0 && f.hp <= f.maxHp * 0x2000 / 0x7800; }

function endRound(depleted){
  const finalLoser = depleted.find(f => f.second);
  if (finalLoser){
    openFinishWindow(finalLoser === p1 ? p2 : p1, finalLoser);
    return;
  }

  matchPhase = 'roundEnd';
  phaseTimer = 28;
  projectiles = [];
  const retreat = Math.max(48, (320 - Math.abs(p1.x - p2.x)) / 2);
  const direction = p1.x <= p2.x ? 1 : -1;
  walkback = [p1, p2].map((f, i) => {
    const facing = i === 0 ? direction : -direction;
    f.facing = facing;
    f.vx = 0;
    f.attack = null;
    f.isBlocking = false;
    if (f.hp <= 0) f.hitstunTimer = 60;
    else f.state = 'idle';
    return Math.max(40, Math.min(GAME_W - 40, f.x - facing * retreat));
  });
  pendingCarry = [p1, p2].map((f, i) => ({
    hp: f.hp <= 0 ? f.maxHp : f.hp, second: f.second || f.hp <= 0,
    exMeter: f.exMeter, pips: f.pips, breakers: f.breakers || 0,
    x: walkback[i], facing: f.facing,
  }));
}

function stepWalkback(){
  frame++;
  updateAnnounce();
  if (shake > 0) shake--;
  for (const f of [p1, p2]){
    if (f.y < GROUND_Y) finisherPhysics(f);
    updateSpriteAnim(f);
  }
  if (phaseTimer > 0){ phaseTimer--; return; }
  if (p1.y < GROUND_Y || p2.y < GROUND_Y) return;
  [p1, p2].forEach((f, i) => {
    const distance = walkback[i] - f.x;
    f.x += Math.sign(distance) * Math.min(Math.abs(distance), MOVE_SPEED);
    f.state = distance ? 'walk' : 'idle';
  });
  if (p1.x === walkback[0] && p2.x === walkback[1]) startRound(pendingCarry);
}

// ---------- Input reading ----------
function blankInput(){
  return { left:false,right:false,up:false,down:false, LP:false,MP:false,HP:false,LK:false,MK:false,HK:false, taunt:false };
}
function getInputState(f){ return env.pad(f.control.side); }

function decrementTimers(f){
  if (f.inputBufferTimer > 0){ f.inputBufferTimer--; if (f.inputBufferTimer<=0) f.inputBuffer=null; }
  if (f.hitFlashTimer > 0) f.hitFlashTimer--;
  if (f.breakerFlashTimer > 0) f.breakerFlashTimer--;
  if (f.blockFlashTimer > 0) f.blockFlashTimer--;
  if (f.grabRecoverTimer > 0) f.grabRecoverTimer--;
  if (f.comboCallout){ f.comboCallout.life--; if (f.comboCallout.life <= 0) f.comboCallout = null; }

  // EX afterimage trail: only collected while the glow is actually active, oldest snapshot drops off the back.
  if (f.exGlowTimer > 0){
    f.exGlowTimer--;
    f.exTrail.push({ x: f.x, y: f.y, facing: f.facing });
    if (f.exTrail.length > 5) f.exTrail.shift();
  } else if (f.exTrail.length){
    f.exTrail.length = 0;
  }
}

function setComboCallout(f, text, color){
  f.comboCallout = { text, color, life: 50 };
}

function attemptBreaker(defender){
  const attacker = defender === p1 ? p2 : p1;
  defender.state = 'idle';
  defender.hitstunTimer = 0;
  defender.comboCounter = 0;
  defender.comboOpen = false;
  defender.comboLinkCount = 0;
  defender.enderUnbreakable = false;
  defender.comboMeter = 0;
  defender.whiteHp = 0; // pending damage is wiped, not cashed out -- the whole combo attempt is punished
  applyKnockback(defender, -defender.facing * 8, 10);
  defender.breakerFlashTimer = 30;

  // KI: the breaker throws the combo-er clear -- up and back across the stage, landing in a knockdown
  attacker.state = 'hitstun';
  attacker.attack = null; attacker.attackPhase = null; attacker.inputBuffer = null;
  attacker.hardKnockdown = true;
  attacker.hitstunTimer = 95;
  attacker.comboCounter = 0; attacker.comboOpen = false;
  attacker.knockbackTimer = 0;
  attacker.vx = -attacker.facing * 6.5;
  attacker.vy = -9;
  attacker.y = Math.min(attacker.y, GROUND_Y - 1);
  attacker.hitFlashTimer = 10;
  attacker._breakerFall = true;
  playSfx('hitUppercut', defender); playPain(attacker);

  if (meterKind(defender) === 'ki1') defender.pips = 3;   // KI1: a breaker refills the Shadow Pips
  defender.breakers = (defender.breakers || 0) + 1;
  pushAnnounce('BALL BUSTER!', '#FFC845', 30);
  shake = 14;
}

// Command grab: bypasses block entirely. throwDir is relative to the attacker's facing -- 1 sends the
// defender further away (a standard forward throw), -1 sends them back past the attacker (a back throw).
// Whiffs quietly (just a shorter recovery) if nobody's in range or the opponent isn't in a grabbable state.
const GRABBABLE_STATES = ['idle', 'walk', 'crouch', 'blockstun'];
function attemptGrab(attacker, defender, throwDir){
  attacker.vx = 0;
  const inRange = Math.abs(defender.x - attacker.x) <= GRAB_RANGE;
  if (!inRange || !GRABBABLE_STATES.includes(defender.state)){
    attacker.grabRecoverTimer = GRAB_WHIFF_RECOVER;
    return;
  }
  attacker.grabRecoverTimer = GRAB_RECOVER;

  defender.state = 'hitstun';
  defender.hitstunTimer = GRAB_HITSTUN;
  defender.hardKnockdown = false;
  defender.isBlocking = false;
  defender.blockstunTimer = 0;
  defender.wasCrouchingWhenHit = false;
  defender.comboCounter = 0;
  defender.comboOpen = false;
  defender.comboLinkCount = 0;
  defender.enderUnbreakable = false;
  defender.comboMeter = 0;
  defender.whiteHp = 0; // a grab bypasses guard and any pending combo state entirely
  defender.hp = Math.max(0, defender.hp - GRAB_DAMAGE);

  applyKnockback(defender, attacker.facing * throwDir * GRAB_KNOCKBACK, 14);
  defender.hitFlashTimer = 8;
  attacker.lastMoveStrength = null;

  // A landed grab always lands on a fresh (non-comboing) target, so it always counts for the first-hit bonus.
  gainMeterFromDamage(attacker, GRAB_DAMAGE * 0.5); gainMeter(attacker, EX_BAR / 2);
  gainMeterFromDamage(defender, GRAB_DAMAGE * 0.3);

  playSfx('hitDefault', attacker); // no dedicated throw sfx in the pack -- reuse the generic impact
  playPain(defender);
  pushSpark((attacker.x + defender.x) / 2, defender.y - bodyDims(defender).h * 0.6, '#FFC845');
  setComboCallout(attacker, 'THROW!', '#FFC845');
  impactPause = Math.max(impactPause, 5);
  shake = Math.min(shake + 6, 10);
}

function handleInput(f, opp){
  const input = getInputState(f);
  decrementTimers(f);
  if (f.actionable) f.facing = opp.x >= f.x ? 1 : -1;

  // Track button presses first so the breaker check below can use a short leniency window instead of
  // requiring both buttons to land on the exact same 16ms frame, which is basically impossible by hand.
  const justPressed = {};
  for (const code of BUTTON_CODES){
    justPressed[code] = f.impactButtons[code] || (input[code] && !f._prevBtn[code]);
    if (justPressed[code]) f.lastPress[code] = frame;
    f._prevBtn[code] = input[code];
  }
  f.impactButtons = {};

  // Combo breaker: matching-level punch+kick pressed within ~130ms of each other during hitstun in a real
  // combo. (Openers are safe automatically since they leave comboCounter at 1; enders are safe via
  // enderUnbreakable, unless they were thrown straight off an opener with nothing in between.)
  if (f.state === 'hitstun' && f.comboCounter >= 2 && !f.enderUnbreakable){
    const level = opp.lastMoveStrength;
    if (level){
      const [pBtn, kBtn] = LEVEL_BUTTONS[level];
      const pRecent = input[pBtn] || (frame - f.lastPress[pBtn] <= 8);
      const kRecent = input[kBtn] || (frame - f.lastPress[kBtn] <= 8);
      if (pRecent && kRecent && !f._breakerConsumed){
        attemptBreaker(f);
        f._breakerConsumed = true;
      }
    }
  }
  if (!(input.LP||input.MP||input.HP||input.LK||input.MK||input.HK)) f._breakerConsumed = false;

  updateMotionBuffer(f, input, frame);

  // Update crouch state BEFORE attacks resolve below -- previously this only happened later in the function,
  // so pressing down+attack on the exact same frame would read the stale (pre-crouch) state and miss the
  // crouching-attack sprite/behavior, forcing players to hold down for a frame first. That's the "finicky"
  // input the crouch attacks had.
  if (f.actionable && input.down){
    f.state = 'crouch';
    f.vx = 0;
  }

  // Command grab and EX chords both need their buttons to land on the exact same frame -- the moment either
  // button fires alone it's already committed to a normal single attack below, so there's no useful leniency
  // window to add here the way the breaker check above gets away with (hitstun already blocks normal attacks
  // from firing immediately, these states don't).
  if (f.actionable && tryComboFinisher(f, opp, justPressed)) return;
  // Throws: close, toward (or away, to throw behind) + FP (HP) -- unless the motion made it a special.
  // LP + LK also throws, with a few frames' leniency: the first button's attack is cancelled if the second follows.
  const throwReady = (f.state === 'idle' || f.state === 'walk') && f.grabRecoverTimer <= 0;
  const close = Math.abs(opp.x - f.x) <= GRAB_RANGE && GRABBABLE_STATES.includes(opp.state) && opp.y >= GROUND_Y;
  const towardDir = Math.sign(opp.x - f.x) || f.facing, held = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (throwReady && close && justPressed.HP && held !== 0 && !resolveMoveForButton(f, opp, 'HP', frame).name){
    attemptGrab(f, opp, held === towardDir ? 1 : -1);
    return;
  }
  const lateChord = f.state === 'attack' && f.attack && !f.attack.name && f.attackPhase === 'startup' && f.attackElapsed <= 4 &&
    ((justPressed.LK && f.attack.button === 'LP') || (justPressed.LP && f.attack.button === 'LK'));
  if (lateChord){
    f.state = 'idle'; f.attack = null; f.attackPhase = null;
    attemptGrab(f, opp, held === -towardDir ? -1 : 1);
    return;
  }
  if (f.actionable && (f.state === 'idle' || f.state === 'walk') && justPressed.LP && justPressed.LK){
    const towardOpp = Math.sign(opp.x - f.x) || f.facing;
    let moveDir = 0;
    if (input.left) moveDir -= 1;
    if (input.right) moveDir += 1;
    const throwDir = (moveDir === 0 || moveDir === towardOpp) ? 1 : -1; // neutral defaults forward
    attemptGrab(f, opp, throwDir);
    justPressed.LP = false; justPressed.LK = false;
  } else if (f.actionable){
    const exPartnerP = justPressed.LP ? 'LP' : justPressed.MP ? 'MP' : null;
    if (justPressed.HP && exPartnerP && canEx(f)){
      const exMove = resolveExMove(f, 'P', frame);
      if (exMove){
        spendEx(f);
        f.exGlowTimer = EX_GLOW_FRAMES;
        f.startAttack(exMove);
        justPressed.HP = false; justPressed[exPartnerP] = false;
      }
    }
    const exPartnerK = justPressed.LK ? 'LK' : justPressed.MK ? 'MK' : null;
    if (f.actionable && justPressed.HK && exPartnerK && canEx(f)){
      const exMove = resolveExMove(f, 'K', frame);
      if (exMove){
        spendEx(f);
        f.exGlowTimer = EX_GLOW_FRAMES;
        f.startAttack(exMove);
        justPressed.HK = false; justPressed[exPartnerK] = false;
      }
    }
  }

  for (const code of BUTTON_CODES){
    if (justPressed[code]){
      const mv = resolveMoveForButton(f, opp, code, frame);
      const canAirAttack = f.state === 'jump' && !f.hasAirAttacked;
      if (f.actionable || canAirAttack){
        if (canAirAttack) f.hasAirAttacked = true;
        f.startAttack(mv);
    } else {
        f.bufferAttack(code, mv);
      }
    }
  }

  const tauntJustPressed = input.taunt && !f._prevTaunt;
  f._prevTaunt = input.taunt;
  if (tauntJustPressed && f.actionable){
    f.startTaunt();
  }

  if (!f.actionable) return;

  if (f.inputBuffer){
    const { code, special } = f.inputBuffer;
    f.startAttack(buildMoveFromButton(f, opp, code, special));
    return;
  }

  let moveDir = 0;
  if (input.left) moveDir -= 1;
  if (input.right) moveDir += 1;
  const towardOpp = Math.sign(opp.x - f.x) || f.facing;
  const holdingBack = moveDir !== 0 && moveDir !== towardOpp;
  const opponentThreatening = opp.state === 'attack';

  if (input.down){
    f.state = 'crouch';
    f.vx = 0;
    // Crouch-blocking is a deliberate, committed stance -- holding back while crouched always blocks,
    // whether or not anything is actually incoming.
    f.isBlocking = holdingBack;
  } else if (input.up && f.y >= GROUND_Y){
    f.vy = JUMP_V; f.state = 'jump';
    f.vx = moveDir * MOVE_SPEED * 1.25;   // up-forward / up-back jump in an arc (KI), straight up otherwise
    f.blockLockTimer = 0;
    f.isBlocking = false;
  } else if (moveDir !== 0){
    f.vx = moveDir * MOVE_SPEED;
    f.state = f.y < GROUND_Y ? f.state : 'walk';
    // Standing/walking: holding back only blocks when there's a real threat -- but once engaged, it stays
    // locked in through gaps between hits of a barrage (see BLOCK_LOCK_FRAMES above), not just the single
    // frame the opponent happens to be in their attack state.
    f.isBlocking = updateBlockLock(f, opponentThreatening, holdingBack);
  } else {
    f.vx = 0;
    if (f.y >= GROUND_Y) f.state = 'idle';
    f.blockLockTimer = 0;
    f.isBlocking = false;
  }
}

// ---------- AI ----------
function aiChooseAttack(f, opp, dist){
  const r = Math.random();
  const comboSpecials = SPECIALS[f.archetype].filter(s => s.kind !== 'proj');

  if (opp.comboOpen && canFinishCombo(f, opp) && r < 0.4){ startFinisher(r < 0.2 ? 'ultra' : 'ultimate', f, opp); return null; }
  if (opp.comboOpen){
    // We already landed an opener on them -- keep the combo going, then cash out.
    if (comboSpecials.length && r < 0.5){
      const sp = comboSpecials[Math.floor(Math.random()*comboSpecials.length)];
      let level;
      if (opp.comboLinkCount >= 1 && r < 0.2) level = 'H';        // go for the ender
      else level = r < 0.3 ? 'L' : 'M';                           // extend with a linker
      return buildMoveFromButton(f, opp, codeFor(level, sp.buttonType), sp);
    }
    const codes = ['LP','MP','HP','LK','MK','HK'];
    return buildMoveFromButton(f, opp, codes[Math.floor(Math.random()*codes.length)], null);
  }

  // Neutral: nothing is open yet. Normals here are just pokes -- need a non-projectile special to open.
  if (f.archetype === 'zoner'){
    if (dist > 260){
      const projSpecials = SPECIALS.zoner.filter(s => s.kind === 'proj');
      const sp = projSpecials[Math.floor(Math.random()*projSpecials.length)];
      const level = r<0.4?'L':r<0.75?'M':'H';
      return buildMoveFromButton(f, opp, codeFor(level, sp.buttonType), sp);
    }
    if (dist < 90 && r < 0.4){
      const sp = comboSpecials[0]; // Blitz Rush
      return buildMoveFromButton(f, opp, codeFor(r<0.5?'M':'H', sp.buttonType), sp);
    }
    const codes=['MP','MK','HP','HK'];
    return buildMoveFromButton(f, opp, codes[Math.floor(Math.random()*codes.length)], null);
  } else {
    if (dist >= 90){
      const kind = dist <= 150 ? 'dash-melee' : 'proj';
      if (r >= 0.35) return null;
      const sp = SPECIALS[f.archetype].find(s => s.kind === kind);
      return buildMoveFromButton(f, opp, codeFor(r < 0.2 ? 'M' : 'H', sp.buttonType), sp);
    }
    if (comboSpecials.length && r < 0.3){
      const sp = comboSpecials[Math.floor(Math.random()*comboSpecials.length)];
      return buildMoveFromButton(f, opp, codeFor(r<0.5?'M':'H', sp.buttonType), sp);
    }
    const codes=['LP','LK','MP','MK','HP','HK'];
    return buildMoveFromButton(f, opp, codes[Math.floor(Math.random()*codes.length)], null);
  }
}

function runAI(f, opp){
  decrementTimers(f);
  f.aiTimer--;
  const dist = Math.abs(opp.x - f.x);
  f.facing = opp.x >= f.x ? 1 : -1;

  if (f.state === 'hitstun' && f.comboCounter >= 2 && !f.enderUnbreakable && !f._aiBreakerTried){
    f._aiBreakerTried = true;
    if (Math.random() < 0.35) attemptBreaker(f);
  }
  if (f.state !== 'hitstun') f._aiBreakerTried = false;

  // Don't touch isBlocking here -- it needs to survive blockstun/hitstun untouched, same as the human input
  // path already does. Forcing it false the instant the AI became non-actionable (right when blockstun from
  // a *successful* block kicked in) was the actual freeze/no-block-on-barrage bug: the AI would correctly
  // block hit 1, immediately get flagged as not-blocking on the very next frame while still visibly in
  // blockstun, and then eat hit 2 and 3 of the same barrage for real.
  if (!f.actionable) { return; }

  const preferredRange = f.archetype === 'zoner' ? 340 : 60;

  // A thrown projectile can threaten from any range, not just melee distance -- gating purely on `dist` meant
  // the AI never even considered blocking a zoning projectile thrown from far away.
  const projectileThreat = !!(opp.attack && opp.attack.kind === 'proj');
  const threatNow = opp.state === 'attack' && (dist < 140 || projectileThreat);

  // Pick once per threat sequence and keep the choice through brief gaps between hits.
  if (threatNow && !f._aiBlockDecided){
    f._aiBlockDecided = true;
    f._aiWillBlock = Math.random() < CPU_BLOCK_CHANCE;
    f._aiBlockCrouch = Math.random() < 0.5;
  }

  f._aiBlockDecided = updateBlockLock(f, threatNow, f._aiBlockDecided, CPU_BLOCK_LOCK_FRAMES);
  if (f._aiBlockDecided && f._aiWillBlock){
    f.isBlocking = true;
    f.vx = 0;
    f.state = f._aiBlockCrouch ? 'crouch' : (f.y < GROUND_Y ? f.state : 'idle');
    return;
  }
  f.isBlocking = false;

  if (f.aiTimer <= 0){
    f.aiTimer = 20 + Math.floor(Math.random()*20);
    // a turtling player gets thrown now and then
    const turtling = opp.isBlocking || opp.state === 'blockstun' || opp.state === 'crouch';
    if (dist <= GRAB_RANGE && turtling && f.grabRecoverTimer <= 0 && GRABBABLE_STATES.includes(opp.state) && Math.random() < 0.45){ attemptGrab(f, opp, 1); return; }
    if (opp.comboOpen) f.aiState = 'attack';
    else if (dist > preferredRange + 40) f.aiState = 'approach';
    else if (dist < preferredRange - 40 && f.archetype === 'zoner') f.aiState = 'retreat';
    else f.aiState = Math.random() < 0.6 ? 'attack' : 'approach';
  }

  if (f.aiState === 'approach'){
    f.vx = Math.sign(opp.x - f.x) * MOVE_SPEED * 0.9;
    f.state = 'walk';
    if (dist < 60 + Math.random()*20) f.aiState = 'attack';
  } else if (f.aiState === 'retreat'){
    f.vx = -Math.sign(opp.x - f.x) * MOVE_SPEED * 0.7;
    f.state = 'walk';
  } else if (f.aiState === 'attack'){
    f.vx = 0;
    const mv = aiChooseAttack(f, opp, dist);
    if (mv) f.startAttack(mv); else f.aiState = 'approach';
  }
}

// ---------- Physics / state machine ----------
function updateFighter(f, opp){
  if (f.state === 'jump' || f.y < GROUND_Y){
    f.vy += GRAVITY;
    f.y += f.vy;
    f.x += f.vx;
    if (f.y >= GROUND_Y){
      f.y = GROUND_Y; f.vy = 0;
      // Only auto-idle a plain jump landing -- don't clobber a mid-air attack (let it finish its recovery
      // grounded) or airborne hitstun/blockstun, which already have their own timers driving the recovery.
      if (f.state === 'jump') f.state = 'idle';
      // KI: a jump attack ends when its user lands
      if (f.state === 'attack' && f.aerialAttack){ f.state = 'idle'; f.attack = null; f.attackPhase = null; }
      if (f._breakerFall){ f._breakerFall = false; playSfx('knockdownThud', f, 0.8); shake = Math.max(shake, 6); }
      if (f.state !== 'jump') f.vx = 0;
      f.hasAirAttacked = false; // ready to attack again next time this fighter leaves the ground
    }
  } else if (f.state === 'walk' || f.state === 'idle'){
    f.x += f.vx;
  }

  f.x = Math.max(40, Math.min(GAME_W-40, f.x));

  if (f.state === 'attack'){
    f.attackElapsed++;
    if (f.attack.dashSpeed && f.attackPhase === 'startup'){
      // Don't let the dash sail past the opponent -- stop short so the hit still reaches forward into them,
      // instead of whiffing behind them (this was the main reason mid-combo dash-linkers weren't connecting).
      const desired = f.x + f.facing * f.attack.dashSpeed;
      const stopAt = opp.x - f.facing * 30;
      let nx = desired;
      if (f.facing === 1) nx = Math.min(desired, Math.max(stopAt, f.x));
      else nx = Math.max(desired, Math.min(stopAt, f.x));
      f.x = Math.max(40, Math.min(GAME_W-40, nx));
    }
    f.attackTimer--;
    if (f.attackTimer <= 0){
      if (f.attackPhase === 'startup'){
        f.attackPhase = 'active';
        f.attackTimer = f.attack.active;
        if (f.attack.kind === 'proj') spawnProjectile(f);
        // Rising uppercuts leave the ground when the hit becomes active.
        if (f.attack.kind === 'rising'){ f.vy = f.attack.rise || -10; f.y = Math.min(f.y, GROUND_Y - 1); }
      } else if (f.attackPhase === 'active'){
        f.attackPhase = 'recovery';
        f.attackTimer = f.attack.recovery;
      } else {
        f.state = f.aerialAttack && f.y < GROUND_Y ? 'jump' : 'idle';
        f.attack = null;
        f.attackPhase = null;
      }
    }
  }

  if (f.state === 'hitstun'){
    if (f.knockbackTimer > 0){ f.x += f.knockbackPerFrame; f.knockbackTimer--; }
    f.hitstunTimer--;
    if (f.hitstunTimer <= 0){
      f.state = 'idle'; f.comboCounter = 0;
      f.comboOpen = false; f.comboLinkCount = 0; f.enderUnbreakable = false; f.comboMeter = 0;
      f.hardKnockdown = false;
      // whiteHp deliberately survives here -- a dropped combo's pending damage recovers gradually below,
      // it isn't wiped instantly (that only happens on a Combo Breaker).
    }
  }

  // Pending (white) damage recovers back whenever this fighter isn't currently being combo'd.
  if (!f.comboOpen && f.whiteHp > 0){
    f.whiteHp = Math.max(0, f.whiteHp - WHITE_RECOVER_RATE);
  }

  if (f.state === 'blockstun'){
    if (f.knockbackTimer > 0){ f.x += f.knockbackPerFrame; f.knockbackTimer--; }
    f.blockstunTimer--;
    if (f.blockstunTimer <= 0){ f.state = 'idle'; }
  }

  if (f.state === 'stunned'){
    if (f.knockbackTimer > 0){ f.x += f.knockbackPerFrame; f.knockbackTimer--; }
    f.stunnedTimer--;
    if (f.stunnedTimer <= 0){ f.state = 'idle'; }
  }

  if (f.state === 'taunt'){
    f.tauntTimer--;
    if (f.tauntTimer <= 0){ f.state = 'idle'; }
  }

  if (f.state === 'crouch' && f.control.type !== 'ai'){
    // AI-controlled fighters manage their own crouch/block transitions directly in runAI and have no
    // keymap to read here -- this check is only meaningful for real keyboard/gamepad input.
    const input = getInputState(f);
    if (!input.down) f.state = 'idle';
  }
}

function separate(a, b){
  const minDist = 44;
  const d = b.x - a.x;
  if (Math.abs(d) < minDist && a.state !== 'hitstun' && b.state !== 'hitstun'){
    const push = (minDist - Math.abs(d)) / 2;
    const dir = Math.sign(d) || 1;
    a.x -= push * dir; b.x += push * dir;
  }
}

// ---------- Projectiles ----------
function spawnProjectile(f){
  const mv = f.attack;
  for (let i = 0; i < (mv.volley || 1); i++) projectiles.push({
    x: f.x + f.facing*(30 - i*70), vx: mv.speed*f.facing, emoji: mv.emoji,
    dmg: mv.dmg, hitstun: mv.hitstun, blockstun: mv.blockstun, owner: f, dead: false, strength: mv.strength
  });
}
function updateProjectiles(){
  // No time-based expiry -- a projectile that hasn't hit anything only gets removed once it's actually
  // off-screen (or explicitly marked dead by a collision below). Previously each move's `life` field would
  // count down and cull the projectile after a fixed number of frames regardless of position, which meant
  // slower throws could visibly fizzle out mid-screen before ever reaching the edge.
  for (const p of projectiles){ p.x += p.vx; }
  projectiles = projectiles.filter(p => !p.dead && p.x > -40 && p.x < GAME_W+40);
}

// ---------- Hit detection ----------
function hurtbox(f){
  const h = f.state === 'crouch' ? f.crouchH : f.h;
  // f.y is the character's actual current ground-contact ("feet") height -- it equals GROUND_Y while
  // standing, but drops below it while airborne (jump physics already track this every frame). Previously
  // this function ignored f.y entirely and always anchored to GROUND_Y, so a jumping character's hurtbox
  // never actually moved -- projectiles and grounded attacks would still connect no matter how high you'd
  // jumped. Anchoring to f.y instead makes the hurtbox rise with the jump for real.
  return { x1: f.x - f.w/2, x2: f.x + f.w/2, y1: (f.y - h), y2: f.y };
}

function checkProjectileCollisions(){
  for (let i = 0; i < projectiles.length; i++){
    const a = projectiles[i];
    if (a.dead) continue;
    for (let j = i+1; j < projectiles.length; j++){
      const b = projectiles[j];
      if (b.dead || a.owner === b.owner) continue; // only opposing projectiles cancel each other
      if (Math.abs(a.x - b.x) < 26){
        a.dead = true; b.dead = true;
        pushSpark((a.x+b.x)/2, PROJECTILE_FLIGHT_Y, '#FFC845');
      }
    }
  }
}

function checkHits(){
  checkProjectileCollisions();
  checkMelee(p1, p2);
  checkMelee(p2, p1);
  for (const p of projectiles){
    if (p.dead) continue;
    const target = p.owner === p1 ? p2 : p1;
    if (target.state === 'hitstun') continue;
    const hb = hurtbox(target);
    // PROJECTILE_FLIGHT_Y matches where drawProjectiles actually renders them -- these were previously two
    // different hardcoded numbers (100 here vs 78 there), so the projectile could visually clear a jumping
    // character while still registering a hit a few pixels below where it looked like it was.
    if (p.x > hb.x1 - 14 && p.x < hb.x2 + 14 && PROJECTILE_FLIGHT_Y > hb.y1 && PROJECTILE_FLIGHT_Y < hb.y2){
      resolveHit(p.owner, target, { strength:p.strength, dmg:p.dmg, hitstun:p.hitstun, blockstun:p.blockstun, push:4, kind:'proj', comboRole:null }, p.x, PROJECTILE_FLIGHT_Y);
      p.dead = true;
    }
  }
}

// bottom of a melee attack's area: the ground, or the attacker's own feet (plus a little reach below) in the air
function attackBottom(f){
  if (f.attack.kind === 'rising') return f.y;
  return f.aerialAttack ? Math.min(GROUND_Y, f.y + 30) : GROUND_Y;
}
function checkMelee(f, opp){
  if (f.hp <= 0 || (opp.hp <= 0 && opp.hardKnockdown)) return;
  if (f.state !== 'attack' || f.attackPhase !== 'active') return;
  if (f.attack.kind === 'proj') return;

  const maxHits = f.attack.multiHit || 1;
  if (f.hitsThisSwing >= maxHits) return;
  if (f.hitGapTimer > 0){ f.hitGapTimer--; return; }

  const reach = f.attack.range;
  const x1 = f.x + (f.facing===1 ? 0 : -reach);
  const x2 = f.x + (f.facing===1 ? reach : 0);
  const y2 = attackBottom(f);
  const y1 = y2 - f.attack.height;

  const hb = hurtbox(opp);
  const overlap = x2 > hb.x1 && x1 < hb.x2 && y2 > hb.y1 && y1 < hb.y2;
  if (overlap){
    f.hitsThisSwing++;
    f.hitGapTimer = f.attack.hitGap || 0;
    const isFinal = f.hitsThisSwing >= maxHits;
    resolveHit(f, opp, f.attack, (x1+x2)/2, (y1+y2)/2, f.hitsThisSwing, isFinal);
    // auto-double: the next hit is the crossed button's
    if (f.attack && f.attack.cross && f.hitsThisSwing === 1){ Object.assign(f.attack, f.attack.cross); f.attack.cross = null; }
  }
}

function resolveHit(attacker, defender, move, hitX, hitY, hitIndex=1, isFinal=true){
  const opponentBlocking = defender.isBlocking && defender.state !== 'hitstun' && defender.state !== 'stunned';

  if (opponentBlocking){
    defender.state = 'blockstun';
    defender.blockstunTimer = move.blockstun;
    defender.blockFlashTimer = 10; // brief blue tint on the block pose so a blocked hit reads distinctly
                                    // from just standing there holding guard -- no dedicated block-hit art
                                    // exists in the sheet, so this is a code-level stand-in for that reaction.
    applyKnockback(defender, attacker.facing * (move.push*0.5), 10);
    defender.comboCounter = 0;
    defender.comboOpen = false;
    defender.comboLinkCount = 0;
    defender.enderUnbreakable = false;

    // Chip damage: a sliver of the move's damage gets through the guard regardless. Never lethal by itself --
    // once chip alone has worn someone down to 1 HP, block becomes a full wall (no HP, no more meter either).
    if (defender.hp > 1){
      const chipDmg = Math.max(1, Math.round(move.dmg * CHIP_DAMAGE_RATIO));
      defender.hp = Math.max(1, defender.hp - chipDmg);
      gainMeterFromDamage(attacker, chipDmg * 0.8);
      gainMeterFromDamage(defender, chipDmg * 0.4);
    }

    pushSpark(hitX, hitY, '#8fa6cc');
    impactPause = Math.max(impactPause, 2);
    return;
  }

  if (defender === p1) env.rumbleHit?.(move.strength === 'L' ? 0 : move.strength === 'H' ? 2 : 1);
  const wasAlreadyStunned = defender.state === 'hitstun' || defender.state === 'stunned';
  defender.comboCounter = wasAlreadyStunned ? defender.comboCounter + 1 : 1;

  const scale = KI_COMBO_SCALE[Math.min(defender.comboCounter - 1, KI_COMBO_SCALE.length - 1)];
  let dmg = Math.max(1, Math.round(move.dmg * scale));

  // ---- Killer-Instinct-style combo role handling ----
  // Non-ender combo hits deal PENDING (white) damage, not real damage yet: it recovers if the combo is
  // dropped, is wiped entirely if broken, and only becomes real HP loss when an Ender cashes it out.
  const cashOut = move.comboRole === 'ender' || move.comboRole === 'blowout';
  const role = cashOut && !isFinal ? null : move.comboRole;
  const fill = METER_FILL[move.strength] || 15;

  if (role === 'opener'){
    defender.comboOpen = true;
    defender.comboLinkCount = 0;
    defender.enderUnbreakable = false;
    defender.comboMeter = Math.min(METER_MAX, fill);
    defender.hp = Math.max(0, defender.hp - dmg);
    setComboCallout(attacker, 'OPENER!', '#3ddc84');
  } else if (role === 'autoDouble' || role === 'linker'){
    if (hitIndex === 1){
      defender.comboLinkCount++;
      defender.enderUnbreakable = false;
      setComboCallout(attacker, role === 'linker' ? 'LINKER!' : 'AUTO-DOUBLE!', '#FFC845');
    }
    defender.comboMeter = Math.min(METER_MAX, defender.comboMeter + fill);
    defender.hp = Math.max(0, defender.hp - dmg);
  } else if (role === 'ender'){
    // Ender level scales with how full the commit meter got before cashing out -- a fuller meter (closer to
    // forcing a blowout) means a bigger payoff. (Previously this was based on pending white damage instead.)
    const level = Math.min(4, Math.max(1, Math.floor((defender.comboMeter / METER_MAX) * 4) + 1));
    dmg = Math.round(dmg * ENDER_LEVEL_MULT[level-1]);
    defender.enderUnbreakable = defender.comboLinkCount > 0; // opener->ender direct stays breakable
    setComboCallout(attacker, `ENDER! LV.${level}`, '#FFC845');
    // Cash out: the whole pending white bar plus the ender's own (bonus) damage becomes real HP loss.
    const totalLoss = dmg;
    defender.hp = Math.max(0, defender.hp - totalLoss);
    defender.whiteHp = 0;
    defender.comboMeter = 0;
    defender.comboOpen = false;
    defender.comboLinkCount = 0;
  } else if (role === 'blowout'){
    // Meter maxed out without an Ender -- the combo ends here. Real damage from this hit only (not added
    // to white), and the white life already built up survives to regenerate, same as any dropped combo --
    // UNLESS the pending white damage already covers all remaining real HP, in which case there's nothing
    // left to recover from: the opponent is out, same as if this had been cashed out by an Ender.
    defender.hp = Math.max(0, defender.hp - dmg);   // the combo limit: this hit knocks down (below)
    defender.comboOpen = false;
    defender.comboLinkCount = 0;
    defender.comboMeter = 0;
    defender.enderUnbreakable = false;
    setComboCallout(attacker, 'BLOWOUT!', '#8fa6cc');
  } else {
    // Not part of the combo system (a plain poke, or a projectile) -- deals real damage immediately.
    defender.hp = Math.max(0, defender.hp - dmg);
  }

  // Dad Rage builds off both sides of a real hit landing -- dealing it and eating it -- same as most
  // fighting-game EX meters. The first hit of a fresh exchange (comboCounter just reset to 1, not a
  // continuation of one already in progress) also pays out a flat half-bar bonus to the attacker, since
  // per-hit gain alone made meter build too slowly to actually get much EX mileage out of a round.
  gainMeterFromDamage(attacker, dmg * 0.5);
  gainMeterFromDamage(defender, dmg * 0.3);
  if (defender.comboCounter === 1){
    gainMeter(attacker, EX_BAR / 2);
  }

  defender.wasCrouchingWhenHit = (defender.state === 'crouch');

  // Two special crouching-normal properties, only on a fresh/raw hit (role === null) so they don't fire
  // mid-combo off an auto-double or blowout -- these are meant as raw combo starters/finishers, not links.
  let hitstunOverride = move.hitstun;
  defender.hardKnockdown = false;
  const isLauncher = (role === null && attacker.wasCrouchingOnAttack && move.button === 'HP') || move.kind === 'rising';
  const isCrouchSweepKnockdown = role === null && attacker.wasCrouchingOnAttack && move.button === 'HK';
  // Combo Enders always close the combo with a hard knockdown too, same tumble/faint/wakeup sequence,
  // so cashing out a combo reads as a genuine finisher rather than just resetting to neutral.
  const isEnderKnockdown = role === 'ender' || role === 'blowout';
  const isHardKnockdown = isCrouchSweepKnockdown || isEnderKnockdown;
  if (isLauncher){
    // Crouching Heavy Punch: uppercut launcher -- pop the defender airborne into hitstun.
    defender.vy = -11;
    defender.y = Math.min(defender.y, GROUND_Y - 1); // nudge above ground so gravity actually picks it up
    hitstunOverride = 55;
  } else if (isHardKnockdown){
    // Hard knockdown: plays the full knockdown/faint/wakeup sequence mid-fight, same animations used for
    // the round-end loser, just triggered by the move (crouching HK) or a combo Ender instead of the round outcome.
    defender.hardKnockdown = true;
    hitstunOverride = 100;
  }

  if (isLauncher) playSfx('hitUppercut', attacker);
  else if (isCrouchSweepKnockdown){ playSfx('hitSweep', attacker); playSfx('knockdownThud', defender, 0.8); }
  else if (isEnderKnockdown){ playSfx('hitDefault', attacker); playSfx('knockdownThud', defender, 0.8); }
  else if (move.kind === 'proj') playRandomSfx(['explosion1','explosion2'], attacker);
  else playSfx('hitDefault', attacker);
  playPain(defender); // vocal reaction layered under the impact sound

  defender.state = 'hitstun';
  defender.hitstunTimer = hitstunOverride;
  const pushAmt = isFinal ? move.push : move.push * 0.15;
  applyKnockback(defender, attacker.facing * pushAmt, 10);
  defender.hitFlashTimer = 8;
  defender.stunnedTimer = 0;

  attacker.lastMoveStrength = move.strength;

  pushSpark(hitX, hitY, '#FF6A1A');
  impactPause = Math.max(impactPause, isFinal ? (HIT_PAUSE_FRAMES[move.strength] || 3) : 2);
  shake = Math.min(shake+4, 10);
}

function pushSpark(x,y,color){ sparks.push({x,y,color,life:14,maxLife:14}); }
// Applies a knockback as a fixed total distance spread evenly over `frames`, instead of a decaying velocity --
// keeps the total drift predictable (== totalDist) regardless of how long hitstun lasts.
function applyKnockback(f, totalDist, frames=10){
  f.knockbackPerFrame = totalDist / frames;
  f.knockbackTimer = frames;
}

// ---------- Rendering ----------
function render(){
  syncDebugSliders();
  ctx.clearRect(0,0,GAME_W,GAME_H);
  ctx.save();
  if (shake > 0 && !env.reduceFlashing()) ctx.translate((Math.random()-0.5)*shake, (Math.random()-0.5)*shake);

  drawBackground();
  if (p1 && p2){
    drawFighter(p1);
    drawFighter(p2);
    drawProjectiles();
    drawSparks();
    drawFinisherFx();
    drawMom();
  }
  if (matchPhase === 'select') drawSelectScreen();

  ctx.restore();
}

function drawBackground(){
  // Developer > Gameplay Tools > Experimental > Plain Stage: black, with only the floor line
  if (env.plainStage()){
    ctx.fillStyle = '#000'; ctx.fillRect(0,0,GAME_W,GAME_H);
    ctx.fillStyle = '#808080'; ctx.fillRect(0, GROUND_Y, GAME_W, 3);
    return;
  }
  if (!stageArt) stageArt = buildRooftop();
  ctx.drawImage(stageArt, 0, 0);
  if (matchPhase === 'finish' || (matchPhase === 'fighting' && (danger(p1) || danger(p2)))){
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(0, 0, GAME_W, GAME_H);
  }
}
// The demo stage: Shadow Desert Rooftop's box (same 1120 x 480 roof), with its own art --
// a blue sky, a gray roof and black walls. Drawn once, in perspective, to an offscreen canvas.
let stageArt = null;
function buildRooftop(){
  const c = document.createElement('canvas'); c.width = GAME_W; c.height = GAME_H;
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, GAME_H);
  sky.addColorStop(0, '#0b2f8a'); sky.addColorStop(0.75, '#2f6fd6'); sky.addColorStop(1, '#5d97ec');
  g.fillStyle = sky; g.fillRect(0, 0, GAME_W, GAME_H);
  // roof corners: far edge narrower (the camera looks down onto it), near edge wider than the screen
  const FAR = 470, NEAR = 640;
  const fl = 150, fr = GAME_W - 150, nl = -40, nr = GAME_W + 40;
  const at = (y, far, near) => far + (near - far) * (y - FAR) / (NEAR - FAR);
  // walls: black from the roof's outline down; the side walls lean out toward the bottom
  g.fillStyle = '#000';
  const edgeY = (far, near, x) => FAR + (x - far) * (NEAR - FAR) / (near - far);   // where a side edge meets the screen edge
  g.beginPath(); g.moveTo(fl, FAR); g.lineTo(fr, FAR); g.lineTo(GAME_W, edgeY(fr, nr, GAME_W));
  g.lineTo(GAME_W, GAME_H); g.lineTo(0, GAME_H); g.lineTo(0, edgeY(fl, nl, 0)); g.closePath(); g.fill();
  // roof
  const roof = g.createLinearGradient(0, FAR, 0, NEAR);
  roof.addColorStop(0, '#5c5c5c'); roof.addColorStop(1, '#8c8c8c');
  g.fillStyle = roof;
  g.beginPath(); g.moveTo(fl, FAR); g.lineTo(fr, FAR); g.lineTo(nr, NEAR); g.lineTo(nl, NEAR); g.closePath(); g.fill();
  // tar seams on the roof, for depth
  g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 2;
  for (let i = 1; i < 12; i++){
    const u = i / 12;
    g.beginPath(); g.moveTo(fl + (fr - fl) * u, FAR); g.lineTo(nl + (nr - nl) * u, NEAR); g.stroke();
  }
  for (let i = 1; i < 5; i++){
    const y = FAR + (NEAR - FAR) * Math.pow(i / 5, 1.4);
    g.beginPath(); g.moveTo(at(y, fl, nl), y); g.lineTo(at(y, fr, nr), y); g.stroke();
  }
  // lit ledge along the far edge, dark lip along the near edge
  g.fillStyle = '#b4b4b4'; g.fillRect(fl, FAR - 3, fr - fl, 4);
  g.fillStyle = '#3a3a3a'; g.fillRect(0, NEAR, GAME_W, 5);
  return c;
}

function bodyDims(f){ return { h: f.state==='crouch' ? f.crouchH : f.h, w: f.w }; }

// "Dad Rage" EX glow: a handful of translucent afterimages trailing the fighter's recent positions, plus a
// pulsing rim around the current silhouette while the move itself is still resolving. Drawn generically here
// (not inside drawCoachSprite) so it works the same for the sprite-based archetype and the vector-drawn one.
function drawExGlow(f, w, h, topY){
  if (f.exGlowTimer <= 0 && f.exTrail.length === 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < f.exTrail.length; i++){
    const t = f.exTrail[i];
    ctx.globalAlpha = 0.2 * ((i+1) / f.exTrail.length);
    ctx.fillStyle = '#FF6A1A';
    roundRect(ctx, t.x - w/2, t.y - h, w, h, 10);
    ctx.fill();
  }
  if (f.exGlowTimer > 0){
    ctx.globalAlpha = 0.35 + 0.25 * Math.sin(performance.now()/60);
    ctx.shadowColor = '#FFC845';
    ctx.shadowBlur = 22;
    ctx.strokeStyle = '#FF6A1A';
    ctx.lineWidth = 4;
    roundRect(ctx, f.x - w/2 - 3, topY - 3, w+6, h+6, 12);
    ctx.stroke();
  }
  ctx.restore();
}

// Fighter silhouettes are dark blue for Player 1 and bright red for Player 2.
// The attack is its hit area, coloured by strength (light blue, yellow, pink-red)
// with a blinking green edge while it can hit, white otherwise. A struck fighter flashes orange, a blocking one white.
const SHAPE_BODY = ['rgb(13,38,191)', 'rgb(255,26,26)'];
const SHAPE_STRENGTH = { L: 'rgb(115,217,255)', M: 'rgb(255,235,26)', H: 'rgb(255,77,140)' };
const SHAPE_GREEN = 'rgb(26,255,64)', SHAPE_ORANGE = 'rgb(255,128,0)';
function shapeEdge(color, width){ ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke(); }
function drawSilhouette(f, height, color, down){
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.scale(f.facing, 1);
  if (down){
    ctx.translate(52, -18);
    ctx.rotate(Math.PI / 2);
    ctx.scale(0.85, 0.85);
  }
  const h = height;
  const stride = f.state === 'walk' ? 10 * Math.sin(frame / 3) : 0;
  const guard = f.isBlocking || f.state === 'blockstun';
  const attacking = f.state === 'attack' && f.attack;
  const kick = attacking && f.attack.button?.endsWith('K');
  const limbs = [
    [[0, -h * 0.46], [-13 - stride, -h * 0.24], [-19 - stride, -9]],
    kick ? [[0, -h * 0.46], [22, -h * 0.45], [45, -h * 0.49]]
         : [[0, -h * 0.46], [14 + stride, -h * 0.24], [21 + stride, -9]],
    [[-8, -h * 0.71], [-19, -h * 0.55], [-5, -h * 0.57]],
    [[8, -h * 0.71], [18, -h * 0.6],
      guard ? [21, -h * 0.85] : attacking && f.attack.kind === 'rising' ? [19, -h * 1.05]
        : attacking && !kick ? [41, -h * 0.69] : [23, -h * 0.69]],
  ];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [paint, edge] of [['#fff', 3], [color, 0]]){
    ctx.strokeStyle = paint;
    ctx.lineWidth = 14 + edge;
    ctx.beginPath();
    for (const [[x, y], [jointX, jointY], [endX, endY]] of limbs){
      ctx.moveTo(x, y); ctx.lineTo(jointX, jointY); ctx.lineTo(endX, endY);
    }
    ctx.stroke();
    ctx.lineWidth = 30 + edge;
    ctx.beginPath(); ctx.moveTo(-2, -h * 0.44); ctx.lineTo(1, -h * 0.69); ctx.stroke();
    ctx.fillStyle = paint;
    ctx.beginPath(); ctx.arc(5, -h * 0.88, 13 + edge / 2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
function drawFighter(f){
  const side = f === p1 ? 0 : 1, hb = hurtbox(f);
  const down = f.state === 'hitstun' && f.hardKnockdown && f.y >= GROUND_Y && f.hitstunTimer < 70;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  if (f.y <= GROUND_Y + 1){ ctx.beginPath(); ctx.ellipse(f.x, GROUND_Y+6, f.w*0.7, 8, 0, 0, Math.PI*2); ctx.fill(); }
  if (f.pose){ ctx.translate(f.x, f.y); ctx.scale(f.pose.sx, f.pose.sy); ctx.translate(-f.x, -f.y); }
  drawExGlow(f, f.w, hb.y2 - hb.y1, hb.y1);
  // attack area: the whole move, from its first frame to its last
  if (f.state === 'attack' && f.attack && f.attack.kind !== 'proj'){
    const reach = f.attack.range || 40, x1 = f.x + (f.facing === 1 ? 0 : -reach), yb = attackBottom(f), y1 = yb - (f.attack.height || 60);
    const live = f.attackPhase === 'active', blink = env.reduceFlashing() || ((frame / 3) | 0) % 2 === 0;
    ctx.globalAlpha = 0.85; ctx.fillStyle = SHAPE_STRENGTH[f.attack.strength] || '#fff';
    roundRect(ctx, x1, y1, reach, yb - y1, 4); ctx.fill(); ctx.globalAlpha = 1;
    shapeEdge(live && blink ? SHAPE_GREEN : '#fff', live ? 4 : 2);
  }
  // body
  let color = SHAPE_BODY[side];
  const flash = env.reduceFlashing() || ((frame >> 2) & 1) === 0;
  if ((f.hitFlashTimer > 0 || f.breakerFlashTimer > 0) && flash) color = SHAPE_ORANGE;
  else if ((f.blockFlashTimer > 0 || f.state === 'blockstun') && flash) color = '#fff';
  drawSilhouette(f, hb.y2 - hb.y1, color, down);
  if (f.state === 'stunned'){ ctx.fillStyle = '#fff'; ctx.font = 'bold 22px Arial'; ctx.textAlign = 'center'; ctx.fillText('?', f.x, hb.y1 - 10); }
  ctx.restore();
}

function shadeColor(hex, percent){
  const num = parseInt(hex.slice(1),16);
  let r = (num>>16) + percent, g = ((num>>8)&0xff) + percent, b = (num&0xff) + percent;
  r = Math.max(0,Math.min(255,r)); g = Math.max(0,Math.min(255,g)); b = Math.max(0,Math.min(255,b));
  return `rgb(${r},${g},${b})`;
}

function roundRect(c, x, y, w, h, r){
  c.beginPath();
  c.moveTo(x+r,y);
  c.arcTo(x+w,y,x+w,y+h,r);
  c.arcTo(x+w,y+h,x,y+h,r);
  c.arcTo(x,y+h,x,y,r);
  c.arcTo(x,y,x+w,y,r);
  c.closePath();
}

function drawProjectiles(){
  for (const p of projectiles){
    ctx.fillStyle = SHAPE_STRENGTH[p.strength] || '#fff';
    roundRect(ctx, p.x - 14, PROJECTILE_FLIGHT_Y - 14, 28, 28, 6); ctx.fill(); shapeEdge('#fff', 3);
  }
}

function drawSparks(){
  for (const s of sparks){
    ctx.globalAlpha = s.life / s.maxLife;
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 10*(1-s.life/s.maxLife)+4, 0, Math.PI*2);
    ctx.fill();
    ctx.globalAlpha = 1;
    s.life--;
  }
  sparks = sparks.filter(s=>s.life>0);
}

function drawSelectScreen(){
  ctx.fillStyle = 'rgba(5,13,28,0.92)';
  ctx.fillRect(0,0,GAME_W,GAME_H);
  ctx.save(); ctx.translate(0, (GAME_H - 600) / 2);
  ctx.textAlign='center';
  ctx.fillStyle = '#F3F1E7';
  ctx.font = 'bold 46px Impact, Arial';
  ctx.fillText('DAD FIGHTER', GAME_W/2, 120);
  ctx.font = '16px Arial';
  ctx.fillStyle = '#8fa6cc';
  ctx.fillText('DEMO \u00b7 VERSUS THE CPU', GAME_W/2, 150);
  ROSTER.forEach((type, i) => {
    const info = ARCHETYPE_INFO[type], x = GAME_W/2 + (i ? 150 : -150), on = i === selIndex;
    ctx.fillStyle = on ? info.color : 'rgba(255,255,255,0.06)';
    roundRect(ctx, x - 120, 200, 240, 220, 14); ctx.fill();
    ctx.lineWidth = on ? 5 : 2; ctx.strokeStyle = on ? '#FFC845' : 'rgba(255,255,255,0.25)'; ctx.stroke();
    ctx.fillStyle = on ? SHAPE_BODY[0] : '#2a3550'; roundRect(ctx, x - 23, 236, 46, 128, 8); ctx.fill(); shapeEdge('#fff', 3);
    ctx.fillStyle = '#fff'; ctx.fillRect(x + 11, 248, 10, 6);
    ctx.fillStyle = '#FFC845'; ctx.font = 'bold 13px Arial'; ctx.fillText(type === 'zoner' ? 'KI2 SUPER METER' : 'KI1 SHADOW PIPS', x, 222);
    ctx.fillStyle = '#F3F1E7'; ctx.font = 'bold 20px Arial';
    ctx.fillText(info.name, x, 400);
    ctx.font = '14px Arial'; ctx.fillStyle = '#c9d4e8';
    const moves = SPECIALS[type].map(s => s.motion.toUpperCase() + '+' + s.buttonType + ' ' + s.name);
    moves.forEach((m, k) => ctx.fillText(m, x, 450 + k*20));
  });
  ctx.font = 'bold 20px Arial';
  ctx.fillStyle = '#FFC845';
  ctx.fillText('LEFT / RIGHT: CHOOSE  \u00b7  START: FIGHT  \u00b7  SELECT: BACK', GAME_W/2, 574);
  ctx.restore();
}

function hud(){
  const side = (f, opp) => f && {
    name: f.info.name, hp: f.hp, maxHp: f.maxHp, second: f.second, danger: danger(f), meterKind: meterKind(f),
    meter: f.exMeter, pips: f.pips, hits: opp.comboCounter, reacting: opp.state === 'hitstun', limit: opp.comboMeter / METER_MAX,
    breaker: f.breakerFlashTimer,
  };
  const a = announce[announce.length - 1] || null;
  return { phase: matchPhase, time: Math.max(0, Math.ceil(roundTimeLeft)), frame, sides: [side(p1, p2), side(p2, p1)], banner: a && { text: a.text, serial: a.serial }, victory };
}
// Command list (pause menu): each dad's specials, EX versions and the shared system moves, in KI notation.
const ARROW = { 1:'↙', 2:'↓', 3:'↘', 4:'←', 6:'→', 7:'↖', 8:'↑', 9:'↗' };
function moveList(){
  return ROSTER.map(type => {
    const ki1 = type === 'grappler';
    const motion = sp => sp.pattern.map(d => ARROW[d]).join('');
    return {
      type, name: ARCHETYPE_INFO[type].name, meter: ki1 ? 'KI1 SHADOW PIPS' : 'KI2 SUPER METER',
      groups: [
        { title: 'SPECIAL MOVES', rows: SPECIALS[type].map(sp => [sp.name, motion(sp) + ' + ' + (sp.buttonType === 'P' ? 'Punch' : 'Kick')]) },
        { title: 'EX MOVES (' + (ki1 ? '1 SHADOW PIP' : '1 METER LEVEL') + ')', rows: SPECIALS[type].map(sp =>
            ['EX ' + sp.name, motion(sp) + ' + ' + (sp.buttonType === 'P' ? 'HP + LP or MP' : 'HK + LK or MK')]) },
        { title: 'FINISHERS', rows: [
          ['Final Warning (Ultimate)', motion(FINISH_INPUTS[type].ultimate) + ' + HK  as a combo ender, foe in Danger'],
          ['Dad-a-strophic Combo (Ultra)', motion(FINISH_INPUTS[type].ultra) + ' + HP  as a combo ender, foe in Danger'],
          ['The Belt (Lights Out)', motion(NO_MERCY_INPUTS.belt) + ' + HP  after the last bar, foe dazed'],
          ['Bedtime (Lights Out)', '↓ ↓ + HK  after the last bar, foe dazed'],
          ["Who's Your Daddy (Humiliation)", 'Taunt  after the last bar, if you never lost a bar'],
        ]},
        { title: 'SYSTEM', rows: [
          ['Throw', 'Close: → + HP  (← + HP throws behind), or LP + LK'],
          ['Launcher', '↓ + HP'],
          ['Auto-Double', 'Any normal during a combo; the 2nd hit crosses: HP-MK, LP-LK, MP-HK'],
          ['Linker', 'Light or Medium special during a combo'],
          ['Ender', 'Heavy special during a combo'],
          ['Ball Buster (Breaker)', "Punch + Kick matching the hit's strength, during a combo" + (ki1 ? '  (fills 3 Shadow Pips)' : '')],
          ['Taunt', 'Taunt'],
          ["Time-Out: Mom's Pissed", 'At 0 Mom ends the fight; more life left wins'],
        ]},
      ],
    };
  });
}
return { update, render, hud, moveList, get player() { return p1 ? p1.archetype : ROSTER[selIndex]; }, restart: startMatch, toSelect, get phase() { return matchPhase; }, get paused() { return paused; }, set paused(v) { paused = !!v; } };
};
