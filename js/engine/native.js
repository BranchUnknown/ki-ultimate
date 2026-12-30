// Native source-data access: no boards, transplanted slots, or shared arcade memory.
(function () {
  'use strict';
  const TABLES = { 1: { hurt: 0x88033D18, hit: 0x88033BE8, reaction: 0x88033B0C, idle: 0x88033A5C, cycle: 0x88033C98, move: 0x88033AE0, sound: 0x88033D70, input: 0x88033B2C }, 2: { hurt: 0x8802FEFC, hit: 0x8802FDC8, reaction: 0x8802FCEC, idle: 0x8802FC3C, cycle: 0x8802FE78, move: 0x8802FCC0, sound: 0x8802FF54, input: 0x8802FD0C } };
  const COUNTS = { 1: [0,114,83,117,105,94,108,94,87,98,107,41], 2: [0,137,112,126,122,124,130,126,122,126,113,128] };
  class Image {
    constructor(game, bytes) {
      if (!TABLES[game] || !(bytes instanceof Uint8Array)) throw new Error('Invalid program image');
      this.game = game; this.bytes = bytes.slice(); this.view = new DataView(this.bytes.buffer);
    }
    offset(a, n) {
      const p = a - 0x88000000;
      if (!Number.isInteger(p) || p < 0 || p + n > this.bytes.length) throw new RangeError('Invalid program address: ' + a.toString(16));
      return p;
    }
    u8(a) { return this.view.getUint8(this.offset(a, 1)); }
    u16(a) { return this.view.getUint16(this.offset(a, 2), true); }
    u32(a) { return this.view.getUint32(this.offset(a, 4), true); }
    fighter(type) {
      if (!Number.isInteger(type) || type < 1 || type > 11) throw new Error('Invalid fighter type');
      const image = this, game = this.game, base = this.u32(TABLES[game].move + type * 4);
      const moveCount=COUNTS[game][type]+(type===11&&globalThis.KIEyedolFinishers?.present(this)?KIEyedolFinishers.spec.length+1:0)+(type===11&&game===2&&globalThis.KIGargosFinishers?.present(this)?KIGargosFinishers.spec.length:0);
      const reactionCount = game === 1 ? (type === 11 ? 48 : 54) : (type === 11 ? 54 : 56);
      // Normal fight initialization: KI1 E56C..E590; KI2 16CA8..16CDC,
      // speed-table entry zero. Generic actor allocation's 256 is not the
      // normal fighter rate used once an original match starts.
      const baseRates=game===1?0x00D000D0:image.u32(0x88016C4C);
      // fighter t's character sound table in this game (0 when t has none)
      const soundTable=t=>{if(!Number.isInteger(t)||t<0||t>15)return 0;const p=image.u32(TABLES[game].sound+t*4);return p>=0x88000000&&p<0x88800000?p:0;};
      const soundSamplesFor=t=>{
        let p=soundTable(t);const samples=new Set();if(!p)return Object.freeze([]);
        for(let n=0;n<1024;n++){
          if(!image.u16(p))return Object.freeze([...samples]);const count=image.u16(p+2);
          for(let i=0;i<count;i++)samples.add(image.u16(p+4+2*i));p+=4+2*count;
        }
        throw new Error('Unterminated character sound table');
      };
      const soundGroupFor=(t,id)=>{
        if (!Number.isInteger(id) || id < 0 || id > 65535) throw new RangeError('Invalid sound group');
        let p = soundTable(t);
        if (!id || !p) return Object.freeze([]);
        for (let n = 0; n < 1024; n++) {
          const group = image.u16(p);
          if (!group) return Object.freeze([]);
          const count = image.u16(p + 2);
          if (group === id) {
            const samples = []; for (let i = 0; i < count; i++) samples.push(image.u16(p + 4 + 2 * i));
            return Object.freeze(samples);
          }
          p += 4 + 2 * count;
        }
        throw new Error('Unterminated character sound table');
      };
      return Object.freeze({ image, game, type, moveCount, reactionCount, baseRates,
        move(id) {
          if (!Number.isInteger(id) || id < 0 || id >= moveCount) throw new RangeError('Invalid move');
          const p = base + id * 8;
          return Object.freeze({ script: image.u32(p), animation: image.u8(p + 4), voice: image.u8(p + 5), flags: image.u8(p + 6), hitClass: image.u8(p + 7) });
        },
        priority(attack, defense) {
          if(!Number.isInteger(attack)||attack<0||attack>255||!Number.isInteger(defense)||defense<0||defense>255)throw new RangeError('Invalid priority class');
          return image.u8((game===1?0x88033F16:0x880303AD)+attack*20+defense)!==0;
        },
        guardClass(attackClass, pose) {
          if(!Number.isInteger(attackClass)||attackClass<0||attackClass>63||!Number.isInteger(pose)||pose<0||pose>255)throw new RangeError('Invalid guard class');
          return image.u8((game===1?0x88033F12:0x880303A9)+attackClass*8+pose)!==0;
        },
        hurtShape(index) {
          if(!Number.isInteger(index)||index<0||index>255)throw new RangeError('Invalid hurt shape index');
          const p=image.u32(TABLES[game].hurt+type*4)+index*9;
          const offset=image.offset(p,9);return image.bytes.slice(offset,offset+9);
        },
        reaction(id) {
          if(!Number.isInteger(id)||id<0||id>=reactionCount)throw new RangeError('Invalid source reaction');
          const p=image.u32(TABLES[game].reaction+type*4)+id*8;
          return Object.freeze({script:image.u32(p),move:image.u8(p+4),animation:image.u8(p+5),flags:image.u8(p+6),clearOpponentHistory:!!image.u8(p+7)});
        },
        guardPose(id) {
          const count=game===1?(type===6||type===7?11:10):(type===3?9:type===11?11:13);
          if(!Number.isInteger(id)||id<0||id>=count)throw new RangeError('Invalid native guard pose');
          const p=image.u32((game===1?0x88033CEC:0x8802FED0)+type*4)+id*8;
          return Object.freeze({script:image.u32(p),animation:image.u8(p+4),scriptIndex:image.u8(p+5),flags:image.u8(p+6),guardClass:image.u8(p+7)});
        },
        guardSelection(threat,crouch) {
          if(!Number.isInteger(threat)||threat<0||threat>15)throw new RangeError('Invalid native threat type');
          return image.u8(image.u32((game===1?0x88033CC0:0x8802FEA4)+type*4)+threat*2+(crouch?1:0));
        },
        guardScript(pose) {
          if(game!==2)throw new Error('KI1 guards do not use a separate block-stun script table');
          if(!Number.isInteger(pose)||pose<0||pose>255)throw new RangeError('Invalid native guard pose');
          return image.u32(image.u32(0x8802FFD8+type*4)+pose*4);
        },
        defaultHitRecord() { return this.hitRecord(image.u8((game===1?0x88034657:0x88030D03)+type)); },
        hitRecord(id) {
          if (!Number.isInteger(id) || id < 0 || id > 255) throw new RangeError('Invalid hit record');
          const size = game === 1 ? 32 : 40, address = image.u32(TABLES[game].hit + type * 4) + id * size;
          const offset = image.offset(address, size); return image.bytes.slice(offset, offset + size);
        },
        comboScale(index, humanDifficulty = false) {
          if (!Number.isInteger(index) || index < 0) throw new RangeError('Invalid combo scale index');
          return image.u16((game === 2 ? 0x88030262 : humanDifficulty ? 0x88033E2C : 0x88033DCC) + index * 2);
        },
        idleScript(randomWord) {
          const table = image.u32(TABLES[game].idle + type * 4), count = image.u8(table);
          if (!count) throw new Error('Empty idle-script list');
          return image.u32(table + 4 + (((count - 1) * 4) & randomWord));
        },
        idleCycle() { return image.u32(TABLES[game].cycle + type * 4); },
        soundSamples() { return soundSamplesFor(type); },
        soundGroup(id) { return soundGroupFor(type, id); },
        // another fighter's entries in this game's character sound table (Lab › Voice & Sound Banks: a fighter speaking
        // with another fighter's voice). t = that fighter's type; an empty list when it has no such table or group.
        soundSamplesFor, soundGroupFor,
        inputList(stance) {
          if (!Number.isInteger(stance) || stance < 0 || stance > 3) throw new RangeError('Invalid stance');
          return image.u32(TABLES[game].input + type * 16 + stance * 4);
        },
      });
    }
  }
  class Actor {
    constructor(definition) {
      this.definition = definition; this.fields = new DataView(new ArrayBuffer(0x300));
      this.events = []; this.script = 0; this.timer = 0; this.frame = 0; this.ended = false;
      this.write(0x42, 2, 0x100); this.write(0, 1, definition.type || 0);
    }
    get script() { return this.read(0x20, 4); }
    set script(value) { this.write(0x20, 4, value); }
    get timer() { return this.read(0x18, 4) | 0; }
    set timer(value) { this.write(0x18, 4, value); }
    get frame() { return this.read(0x14); }
    set frame(value) { this.write(0x14, 1, value); }
    offset(f, size) {
      if (!Number.isInteger(f) || f < -0x200 || f + size > 0x100 || ![1,2,4].includes(size)) throw new RangeError('Invalid actor field');
      return f + 0x200;
    }
    read(f, size = 1) {
      const p = this.offset(f, size);
      return size === 1 ? this.fields.getUint8(p) : size === 2 ? this.fields.getUint16(p, true) : this.fields.getUint32(p, true);
    }
    write(f, size, n) {
      const p = this.offset(f, size);
      if (size === 1) this.fields.setUint8(p, n);
      else if (size === 2) this.fields.setUint16(p, n, true);
      else this.fields.setUint32(p, n, true);
    }
    startMove(id) {
      const m = this.definition.move(id);
      this.script = m.script; this.timer = 0; this.ended = false; this.moveAnim = m.animation;   // moveAnim: native-projectile-rules.js inMove
      if (this.definition.game === 1) {
        if (id !== 0x0B) this.write(0x1E, 1, id);
        this.write(0x88, 4, 0); this.write(0xB8, 1, m.hitClass);
        this.write(0x2E, 1, this.read(0x2E) & 0xFD);
        this.write(0x34, 4, m.animation);
        for (const [field, size] of [[0xA8,2],[0xAA,1],[0xB9,1],[0x50,4],[0x38,4],[0x60,4],[0x94,1],[0xCC,1],[0xB0,4]]) this.write(field,size,0);
      } else {
        this.write(0x8A, 2, m.hitClass); this.write(0x34, 2, m.animation);
      }
      this.write(0x1C, 1, m.animation); this.write(0x20, 4, m.script);
      this.write(0x18, 4, 0); this.write(0x14, this.definition.game === 1 ? 2 : 4, 0);
      this.write(0x2C, 2, m.flags);
      this.onMoveStart?.(id);
      return m;
    }
  }
  class InputHistory {
    constructor() { this.words = new Uint32Array(256); this.index = -1; this.held = 0; this.count = 0; this.serial = 0; }
    push(held, sourcePressed) {
      held &= 0xFFFF;
      const pressed = sourcePressed===undefined?held & ~this.held:sourcePressed&0xFFFF, released = this.held & ~held;
      this.index = (this.index + 1) & 255; this.words[this.index] = (held | pressed << 16) >>> 0;
      this.held = held; this.count = Math.min(256, this.count + 1); this.serial++;
      return { held, pressed, released };
    }
    at(age) { return Number.isInteger(age) && age >= 0 && age < this.count ? this.words[(this.index - age) & 255] : null; }
  }
  // Ultimate reference body/timing data for casts without a direct counterpart
  // uses Jago. This does not map move numbers or transplant character scripts.
  const counterpartType=type=>{if(!Number.isInteger(type)||type<1||type>11)throw Error('Invalid counterpart type');return [0,1,2,3,1,5,6,1,8,9,1,1][type];};
  globalThis.KINative = Object.freeze({ Image, Actor, InputHistory, counterpartType });
})();









