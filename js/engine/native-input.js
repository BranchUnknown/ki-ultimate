// Source input grammar, independent of either arcade engine. Malformed streams fail rather than truncate.
(function () {
  'use strict';
  class Inputs {
    constructor(definition) { this.definition = definition; this.cache = new Map(); }
    motion(address) {
      // Eyedol has a null alternative in the original release list. It is not a program pointer.
      if (address === 0) return Object.freeze({ address: 0, unavailable: true, reason: 'Null source motion pointer', steps: Object.freeze([]) });
      if (this.cache.has(address)) return this.cache.get(address);
      const image = this.definition.image, end = this.definition.game === 2 ? 0xFE : 0xFF;
      const steps = []; let p = address;
      for (let n = 0; n < 256; n++, p += 3) {
        const op = image.u8(p), a = image.u8(p + 1), b = image.u8(p + 2);
        if (op >= end) {
          const result = Object.freeze({ address, steps: Object.freeze(steps), move: a, arg: b, terminal: op });
          this.cache.set(address, result); return result;
        }
        steps.push(Object.freeze({ op, min: a, max: b }));
      }
      throw new Error('Unterminated motion at ' + address.toString(16));
    }
    list(stance) {
      const image = this.definition.image, result = [];
      let p = this.definition.inputList(stance);
      for (let n = 0; n < 256; n++) {
        const mask = image.u8(p), count = image.u8(p + 1);
        if (!count) return Object.freeze(result);
        const release = image.u8(p + 2) !== 0, hold = image.u8(p + 3), motions = [];
        for (let i = 0; i < count; i++) {
          const motion = this.motion(image.u32(p + 4 + i * 4));
          motions.push(motion);
          const extra = Inputs.extra(this.definition, motion);
          if (extra) motions.push(extra);
        }
        result.push(Object.freeze({ mask, release, hold, motions: Object.freeze(motions) }));
        p += 4 + count * 4;
      }
      throw new Error('Unterminated fighter input list');
    }
    match(motion, history, { facing = 2, condition, matchedInput } = {}) {
      if (motion.unavailable) return false;
      const image = this.definition.image;
      const directionTable = this.definition.game === 1 ? (facing > 0 ? 0x88005DE4 : 0x88005DF8) : (facing > 0 ? 0x880097F4 : 0x88009808);
      let age = 0;
      const symbol = (op) => {
        if (op < 0x40) {
          if (!(op <= 8 || (op >= 11 && op <= 18))) throw new Error('Unsupported direction symbol ' + op);
          const bits = image.u16(directionTable + 2 * (op > 10 ? op - 10 : op));
          return { bits, mask: op > 10 ? bits : 0x3C0 };
        }
        return { bits: op & 0x3F, mask: op > 0x7F ? op & 0x3F : 0x3F };
      };
      for (let i = motion.steps.length - 1; i >= 0; i--) {
        const step = motion.steps[i];
        if (step.op === 0xE1) {
          const { bits, mask } = symbol(step.max);
          let found = false;
          for (let remaining = step.min; remaining > 0; remaining--, age++) {
            const word = history.at(age);
            if (word === null) return false;
            if ((word & mask) === bits) { if(bits)matchedInput?.(age); found = true; break; }
          }
          if (!found) return false;
        } else if (step.op >= 0xE0) {
          if (!condition) throw new Error('Native input condition not implemented: ' + step.op.toString(16));
          const accepted = condition(step, this.definition.game);
          if (typeof accepted !== 'boolean') throw new Error('Input condition must return a boolean');
          if (!accepted) return false;
        } else {
          const { bits, mask } = symbol(step.op);
          if (step.max === 255) {
            let found = false;
            for (let remaining = step.min; remaining > 0; remaining--) {
              const word = history.at(age++);
              if (word === null) return false;
              if ((word >>> 16) & bits) { matchedInput?.(age - 1); found = true; break; }
            }
            if (!found) return false;
          } else {
            const first = age;
            let min = step.min, max = step.max;
            do {
              const word = history.at(age); min--; max--;
              if (word === null) return false;
              if ((word & mask) !== bits) break;
              age++;
            } while (max > 0);
            if (min >= 0) return false;
            if(bits&&age>first)matchedInput?.(first);
          }
        }
      }
      return true;
    }
    recognize(stance, history, context) {
      for (const entry of this.candidates(stance, history)) {
        for (const motion of entry.motions) {
          if (this.match(motion, history, context)) return Object.freeze({ move: motion.move, arg: motion.arg });
        }
      }
      return null;
    }
    // Button trigger filtering precedes motion matching, just as in the arcade list walker.
    candidates(stance, history) {
      const now = history.at(0);
      if (now === null) return [];
      const previous = history.at(1), pressed = now >>> 16;
      const released = previous === null ? 0 : (previous & ~now & 0xFFFF);
      return this.list(stance).filter((entry) => {
        if (!((entry.release ? released : pressed) & entry.mask)) return false;
        if (!entry.hold) return true;
        for (let age = 1; age <= entry.hold; age++) {
          const past = history.at(age);
          if (past === null || (past & entry.mask) !== entry.mask) return false;
        }
        return true;
      });
    }
  }
  // Ultimate-only extra inputs (Classic runs the arcade code and never reads this). KI1 Fulgore's Cyber Dash
  // (moves 74 / 75 / 76: QK / MK / FK) is charge back 30 frames, then forward held at the press. It also takes a half
  // circle back to forward (B, DB, D, DF, F + K), read like his own half-circle finisher (move 102: 7 6 5 4 3, then F
  // within 10 frames). Placed right after the charge motion, so every move listed before it keeps its priority.
  const CHARGE_BACK = 0x11, HALF_CIRCLE = [[7, 1, 254], [6, 1, 10], [5, 1, 10], [4, 1, 10], [3, 1, 10], [0xE1, 10, 3]];
  Inputs.extra = (definition, motion) => {
    if (definition.game !== 1 || definition.type !== 6 || ![74, 75, 76].includes(motion.move)) return null;
    const s = motion.steps;
    if (s.length < 3 || s[0].op !== CHARGE_BACK || s[1].op !== 0xE1 || s[2].op !== 3) return null;
    const steps = [...HALF_CIRCLE.map(([op, min, max]) => Object.freeze({ op, min, max })), ...s.slice(3)];
    return Object.freeze({ address: motion.address, extra: 'half-circle', steps: Object.freeze(steps), move: motion.move, arg: motion.arg, terminal: motion.terminal });
  };
  globalThis.KINativeInputs = Inputs;
})();




