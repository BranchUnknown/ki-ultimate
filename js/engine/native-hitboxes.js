// Shared attack-record storage. Handles are pool-local; no address belongs to an arcade board.
(function () {
  'use strict';
  class Hitboxes {
    constructor() { this.bytes = new Uint8Array(32 * 12); this.view = new DataView(this.bytes.buffer); this.actors = new Array(32).fill(null); }
    // coordinates: four packed signed (x,y) byte pairs, consumed as little-endian halfwords by the VM.
    add(actor, actorIndex, lifetime, hitRecord, coordinates) {
      if (!Number.isInteger(actorIndex) || actorIndex < 0 || actorIndex > 31 || coordinates.length !== 4) throw new Error('Invalid native attack record');
      let slot = 0; while (slot < 32 && this.bytes[slot * 12 + 2]) slot++;
      if (slot === 32) return null;
      const p = slot * 12;
      this.bytes[p] = actorIndex;
      this.bytes[p + 1] = actor.read(0) === 0x12 ? actor.read(0x54) : actorIndex;
      if (actor.definition.game === 2 && actor.read(0x40, 2) > 256) lifetime = Math.max(1, lifetime - (lifetime >> 2));
      this.bytes[p + 2] = lifetime; this.bytes[p + 3] = hitRecord;
      // At the end of Eyedol's rush, body push can hold Fulgore just beyond the two-frame headbutt box.
      const headbutt = actor.definition.game === 1 && actor.read(0) === 11 &&
        (hitRecord === 24 || hitRecord === 26) && actor.read(0x34, 2) === 29;
      for (let i = 0; i < 4; i++) {
        const point = coordinates[i], x = point & 255;
        const reach = headbutt && x > 0 && x < 122 ? 6 : 0;
        this.view.setUint16(p + 4 + i * 2, (point + reach + 0x3F00) & 65535, true);
      }
      this.actors[slot] = actor; actor.attack = slot;
      actor.write(0xAC, 4, slot + 1); actor.write(0x8A, 1, actor.read(0xB8));
      return slot;
    }
    clear(actorIndex) { for (let n = 0; n < 32; n++) if (this.bytes[n * 12] === actorIndex) this.bytes[n * 12 + 2] = 0; }
    tick() {
      const active = [];
      for (let n = 0; n < 32; n++) {
        const p = n * 12, life = this.bytes[p + 2];
        if (!life) continue;
        if (life !== 0xF0) this.bytes[p + 2]--;
        active.push(n);
      }
      return active;
    }
  }
  globalThis.KINativeHitboxes = Hitboxes;
})();

