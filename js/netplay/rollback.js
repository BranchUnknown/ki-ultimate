(() => {
  'use strict';
  const WINDOW = 12;
  // Time sync: every SYNC frames each side reports how far it runs ahead of the inputs it has from the peer. A side
  // whose own figure exceeds the peer's report by STALL or more in STEADY reports in a row (not jitter) holds one frame.
  const SYNC = 20, STALL = 4, STEADY = 3;

  // Fighter definitions and compiled program data are immutable inputs. Keep their
  // identity, and retain aliases between mutable actors, slots and buffer views.
  function checkpoint(world) {
    const seen = new Map();
    function copy(value) {
      if (!value || typeof value !== 'object' || Object.isFrozen(value) || value instanceof KINative.Image) return value;
      if (seen.has(value)) return seen.get(value);
      if (value instanceof ArrayBuffer) {
        const result = value.slice(0);
        seen.set(value, result);
        return result;
      }
      if (ArrayBuffer.isView(value)) {
        const result = new value.constructor(copy(value.buffer), value.byteOffset,
          value instanceof DataView ? value.byteLength : value.length);
        seen.set(value, result);
        return result;
      }
      const result = Array.isArray(value) ? new Array(value.length)
        : value instanceof Map ? new Map() : value instanceof Set ? new Set()
          : Object.create(Object.getPrototypeOf(value));
      seen.set(value, result);
      if (value instanceof Map) for (const [key, item] of value) result.set(copy(key), copy(item));
      else if (value instanceof Set) for (const item of value) result.add(copy(item));
      else for (const key of Object.keys(value)) result[key] = copy(value[key]);
      return result;
    }
    return copy(world);
  }

  function predictFrom(world) {
    const predicted = checkpoint(world);
    // Replay can run several times. Only confirmed simulation produces external effects.
    for (const key of ['onEvents', 'onImpact', 'onFighterCue']) delete predicted.options[key];
    for (const actor of predicted.actors) {
      if (!actor) continue;
      delete actor.onMoveStart;
      delete actor.cueMove;
      delete actor.cuePose;
    }
    return predicted;
  }

  function digest(world) {
    let hash = 2166136261;
    function add(text) {
      for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    }
    function bytes(view) {
      for (const byte of new Uint8Array(view.buffer, view.byteOffset, view.byteLength)) {
        hash = Math.imul(hash ^ byte, 16777619);
      }
    }
    add(JSON.stringify([world.t, world.seed, world.match, world.held, world.lastHit]));
    for (const actor of world.actors) {
      if (!actor) { add('empty'); continue; }
      add(JSON.stringify([actor.definition.game, actor.definition.type, actor.script, actor.timer, actor.frame]));
      bytes(actor.fields);
    }
    bytes(world.pool.bytes);
    return (hash >>> 0).toString(16).padStart(8, '0');
  }

  // debugging (globalThis.KINetplayDebug = true): what differs between a replayed prediction and the confirmed world
  function difference(a, b) {
    const out = [];
    const cmp = (x, y, where, depth) => {
      if (out.length > 12) return;
      if (x === y) return;
      if (typeof x === 'function' || typeof y === 'function') return;
      if (ArrayBuffer.isView(x) && ArrayBuffer.isView(y)) {
        const p = new Uint8Array(x.buffer, x.byteOffset, x.byteLength), q = new Uint8Array(y.buffer, y.byteOffset, y.byteLength);
        for (let i = 0; i < Math.max(p.length, q.length) && out.length <= 12; i++) if (p[i] !== q[i]) out.push(where + '[0x' + i.toString(16) + '] ' + p[i] + '/' + q[i]);
        return;
      }
      if (x && y && typeof x === 'object' && typeof y === 'object' && depth < 6) {
        if (x instanceof KINative.Image) return;
        for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (k !== 'definition' && k !== 'options') cmp(x[k], y[k], where + '.' + k, depth + 1);
        return;
      }
      if (!(Number.isNaN(x) && Number.isNaN(y))) out.push(where + ' ' + JSON.stringify(x)?.slice(0, 40) + '/' + JSON.stringify(y)?.slice(0, 40));
    };
    cmp(a, b, 'world', 0);
    return out.join('; ');
  }

  // One frame of one player's input: the ten button bits, or, when an assist (Simplified Combat / Easy Reach) made a move
  // this frame, {pad, words, text}. words is the motion the move recognizer reads on that frame (native-world.js step's
  // comboOpeners), worked out on that player's own PC; everyone else only replays it, so nobody else needs their settings.
  // text is how it travels: the pad as two base64url characters, then the words run by run, three characters each (how
  // often, then the word). Relays pass it as a short lobby text (versus.js send), so no relay needs to change.
  const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const word64 = word => DIGITS[word >> 6 & 63] + DIGITS[word & 63];
  const MOVE = /^[A-P][\w-](?:[B-Zabc-z\d_-][A-P][\w-]){1,100}$/;
  function packMove(pad, words) {
    let text = '';
    for (let i = 0; i < words.length;) {
      let n = 1;
      while (n < 63 && words[i + n] === words[i]) n++;
      text += DIGITS[n] + word64(words[i] & 1023);
      i += n;
    }
    return word64(pad & 1023) + text;
  }
  function readMove(text) {
    if (typeof text !== 'string' || !MOVE.test(text)) return null;
    const v = i => DIGITS.indexOf(text[i]), words = [];
    for (let i = 2; i < text.length; i += 3) for (let n = v(i); n > 0; n--) words.push(v(i + 1) << 6 | v(i + 2));
    return words.length > 400 ? null : {pad: v(0) << 6 | v(1), words, text};
  }
  const padOf = input => typeof input === 'object' ? input.pad : input;
  const same = (a, b) => a === b || typeof a === 'object' && typeof b === 'object' && a.text === b.text;
  // one simulation step from both players' inputs
  function play(world, inputs) {
    const moves = inputs.map(input => typeof input === 'object' ? input.words : null);
    world.step(inputs.map(padOf), moves.some(Boolean) ? moves : undefined);
    if (world.errors.some(Boolean)) throw Error(world.errors.filter(Boolean).join(', '));
  }

  class Rollback {
    constructor(world, side, send, {delay = 0} = {}) {
      this.confirmed = world;
      this.predicted = predictFrom(world);
      this.side = side;
      this.send = send;
      this.inputs = [[], []];
      this.used = [];
      this.hashes = [];
      this.remoteHashes = [];
      this.rollbacks = 0;
      this.peakReplay = 0;
      this.verifyingThrough = 0;
      // Input delay: a press lands `delay` frames after it is made, so the peer's inputs for the frame on screen have
      // usually arrived already (fewer mispredictions: a remote player who starts walking no longer slides into place).
      // This side's first `delay` frames are neutral and sent now.
      this.delay = Math.max(0, Math.min(8, delay | 0));
      for (let frame = 0; frame < this.delay; frame++) {
        this.inputs[side].push(0);
        send(['input', frame, 0]);
      }
      this.remoteFrames = 0;
      this.remoteAdvantage = 0;
      this.stalls = 0;
      this.aheadReports = 0;
    }

    // the frame on screen: inputs sampled so far, without the delay's neutral lead-in
    get tick() { return this.frame - this.delay; }
    get advantage() { return this.frame - this.remoteFrames; }

    get frame() { return this.inputs[this.side].length; }
    get complete() {
      return this.confirmed.match.phase === 'over' && this.verifyingThrough === this.confirmed.t;
    }

    // pad: the button bits, or a function that gives this frame's input (bits or {pad, words}). It is only called for a
    // frame that is really taken, so an assist never spends a press on a frame that waits.
    sample(pad) {
      if (this.confirmed.match.phase === 'over' || this.tick >= this.confirmed.t + WINDOW) return;
      if (this.aheadReports >= STEADY) {
        this.aheadReports = 0;
        this.stalls++;
        return;
      }
      if (this.tick % SYNC === 0) this.send(['sync', this.frame, Math.max(-64, Math.min(64, this.advantage))]);
      let input = typeof pad === 'function' ? pad() : pad;
      if (typeof input === 'object') input = input.words?.length ? readMove(packMove(input.pad, input.words)) || padOf(input) : padOf(input);
      this.sendInput(this.frame, input);
      this.inputs[this.side].push(input);
      this.advance();
    }

    sendInput(frame, input) { this.send(typeof input === 'object' ? ['move', frame, input.text] : ['input', frame, input]); }

    // The match as it is expected to be when the input being made now lands (input delay): what an assist looks at to
    // choose its move, so the move still fits by then.
    ahead() {
      if (!this.delay) return this.predicted;
      const world = predictFrom(this.predicted);
      while (world.t < this.frame && world.match.phase !== 'over') this.step(world, this.guess(world.t));
      return world;
    }

    // both inputs for a frame: the peer's real one, else the buttons of the last one received (a guess repeats the newest
    // real input, never an older guess, and never an assist's move)
    guess(frame) {
      const remote = this.inputs[this.side ^ 1], inputs = this.inputs.map(input => input[frame] ?? 0);
      inputs[this.side ^ 1] = remote[frame] ?? (padOf(remote[frame - 1] ?? remote.at(-1) ?? 0));
      return inputs;
    }

    receive([kind, frame, value]) {
      if (!Number.isSafeInteger(frame) || frame < 0 || frame > this.frame + 2 * WINDOW) throw Error('Invalid peer frame');
      if (kind === 'input' || kind === 'move') {
        const remote = this.inputs[this.side ^ 1], input = kind === 'move' ? readMove(value) : value;
        if (input === null || kind === 'input' && (!Number.isInteger(value) || value < 0 || value > 1023)) throw Error('Invalid peer input');
        if (remote[frame] !== undefined) {
          if (same(remote[frame], input)) return;   // sent again after the direct link dropped
          throw Error('Invalid peer input');
        }
        remote[frame] = input;
        this.remoteFrames = Math.max(this.remoteFrames, frame + 1);
        this.advance();
      } else if (kind === 'sync' && Number.isInteger(value) && value >= -64 && value <= 64) {
        this.remoteAdvantage = value;
        this.aheadReports = this.advantage - value >= STALL ? this.aheadReports + 1 : 0;
      } else if (kind === 'hash' && this.remoteHashes[frame] === value) {
        // sent again after the direct link dropped
      } else if (kind === 'hash' && /^[a-f0-9]{8}$/.test(value) && this.remoteHashes[frame] === undefined) {
        this.remoteHashes[frame] = value;
        this.verify();
      } else throw Error('Invalid peer message');
    }

    // The direct link dropped: messages it carried may be lost. Each side runs at most WINDOW frames past the inputs it
    // has, so the peer holds this side's inputs up to about 2 * WINDOW frames back; send everything newer again.
    resend() {
      const from = Math.max(0, this.frame - 3 * WINDOW - 8);
      for (let frame = from; frame < this.frame; frame++) this.sendInput(frame, this.inputs[this.side][frame]);
      for (let frame = Math.max(1, from); frame <= this.confirmed.t; frame++) {
        if (this.hashes[frame] !== undefined) this.send(['hash', frame, this.hashes[frame]]);
      }
    }

    step(world, inputs) { play(world, inputs); }

    advance() {
      let corrected = false;
      while (this.confirmed.match.phase !== 'over') {
        const frame = this.confirmed.t;
        if (frame >= this.tick) break;   // never past the frame on screen
        const pads = this.inputs.map(input => input[frame]);
        if (pads.includes(undefined)) break;
        const previous = this.used[frame];
        if (previous && !same(previous.pad, pads[this.side ^ 1])) corrected = true;
        this.step(this.confirmed, pads);
        const hash = digest(this.confirmed);
        if (previous && !corrected && previous.hash !== hash) throw Error('Rollback replay diverged at frame ' + this.confirmed.t + (globalThis.KINetplayDebug ? ': ' + difference(previous.world, this.confirmed) : ''));
        this.hashes[this.confirmed.t] = hash;
        this.send(['hash', this.confirmed.t, hash]);
      }
      if (corrected || this.predicted.t < this.confirmed.t) {
        if (corrected) {
          this.rollbacks++;
          this.peakReplay = Math.max(this.peakReplay, this.predicted.t - this.confirmed.t);
        }
        this.predicted = predictFrom(this.confirmed);
      }
      while (this.predicted.t < this.tick && this.predicted.match.phase !== 'over') {
        const frame = this.predicted.t;
        const remote = this.inputs[this.side ^ 1];
        // the peer's input, else the last one actually received (a guess repeats the newest real input, never an
        // older guess: after a correction the peer's real input for the previous frame is known)
        const pad = remote[frame] ?? padOf(remote[frame - 1] ?? this.used[frame - 1]?.pad ?? 0);
        const pads = this.inputs.map(input => input[frame]);
        pads[this.side ^ 1] = pad;
        this.step(this.predicted, pads);
        this.used[frame] = {pad, hash: digest(this.predicted), world: globalThis.KINetplayDebug ? checkpoint(this.predicted) : undefined};
      }
      this.verify();
    }

    verify() {
      for (let frame = this.verifyingThrough + 1; frame <= this.confirmed.t; frame++) {
        if (this.remoteHashes[frame] === undefined) break;
        if (this.remoteHashes[frame] !== this.hashes[frame]) {
          const inputs = this.inputs.map(pads => pads.slice(Math.max(0, frame - 8), frame));
          throw Error('Desync at frame ' + frame + ' (local ' + this.hashes[frame] + ', peer '
            + this.remoteHashes[frame] + '). Recent P1/P2 input masks ' + JSON.stringify(inputs));
        }
        this.verifyingThrough = frame;
      }
    }
  }

  Rollback.digest = digest;
  Rollback.play = play;
  Rollback.readMove = readMove;
  globalThis.KINetplayRollback = Rollback;
})();
