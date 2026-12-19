// KI1 Arcade ruleset (Options › KI1 Arcade › Ruleset), applied to the original board program (kinst_l15d, v1.5d).
//   'arcade': the board as shipped. On Very Easy the SNES rules below apply whatever the ruleset setting is.
//   'snes':   the SNES rules that are known at exact v1.5d addresses (docs/ruleset-revisions-scope.md §2 and §7):
//     S1  no extra damage when the CPU hits the human. v1.5d's HitDetect adds +50 % (+25 % at low dynamic
//         difficulty) at 88009A3C..88009A68 when the victim is the human marked at fight start (88088578). The SNES
//         (and arcade v1.4) have no such step: the block is entered and always leaves by its "not the human" exit
//         88009A6C.
//     S4  the CPU cannot read the human's inputs. AI ops 19, 20, 32, 33, 34 (IF_OPP_HELD_* / IF_OPP_BLOCKS(_HI))
//         compare the opponent's recent joystick bytes; the SNES port stubs them. Their entries in the op jump table
//         (8800F634 + op*4) are pointed at the interpreter's shared "condition false" path 8800FC28 (next op at
//         (p + 8) & ~3), so the programs simply fall through.
// Rules the SNES has that are not here yet: Easy Combo Breakers (an SNES option), the SNES hit records and move lists
// (§2 S6 / S8), and the AI reaction thresholds (the SNES AI is built differently; not mapped).
(function () {
  'use strict';
  const RULES = ['arcade', 'snes'];
  const TABLE = 0x8800F634, FALSE_PATH = 0x8800FC28, BOOST = 0x88009A3C, PAST_BOOST = 0x88009A6C;
  const OPS = [[19, 0x8800FBCC], [20, 0x8800FBE4], [32, 0x8800FBC0], [33, 0x8800FBD8], [34, 0x8800FC38]];
  const clean = (rule) => RULES.includes(rule) ? rule : 'arcade';
  // the board's memory/CPU object (Board.m): rd32 / wr32, the block table T and its base
  function matches(m) { return OPS.every(([op, handler]) => { const w = m.rd32(TABLE + op * 4) >>> 0; return w === handler >>> 0 || w === FALSE_PATH >>> 0; }); }
  // apply (or undo) a ruleset; safe to call every frame: it only writes what differs. Returns false when the loaded
  // program is not the one these addresses belong to (nothing is changed then).
  function apply(m, rule, difficulty) {
    if (!m || typeof m.rd32 !== 'function' || !m.T) return false;
    const snes = clean(rule) === 'snes' || difficulty === 0;
    if (!matches(m)) return false;
    for (const [op, handler] of OPS) { const a = TABLE + op * 4, want = (snes ? FALSE_PATH : handler) >>> 0; if ((m.rd32(a) >>> 0) !== want) m.wr32(a, want | 0); }
    const i = ((BOOST | 0) - m.base) >>> 2;
    if (snes && !m.ki1RulesetBoost) {
      const original = m.T[i]; if (typeof original !== 'function') return false;
      m.ki1RulesetBoost = original;
      m.T[i] = function () { original(); return PAST_BOOST | 0; };   // same work and cycle count as the "not the human" path
    } else if (!snes && m.ki1RulesetBoost) { m.T[i] = m.ki1RulesetBoost; m.ki1RulesetBoost = null; }
    m.ki1Ruleset = snes ? 'snes' : 'arcade';
    return true;
  }
  const api = { RULES, clean, apply, matches, LABELS: { arcade: 'Arcade (v1.5d)', snes: 'SNES Rules' } };
  globalThis.KIRulesetKI1 = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
