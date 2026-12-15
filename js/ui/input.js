// Keyboard + gamepad -> SNES pad words (bit layout of $4218/$4219 read as one 16-bit value).
(function () {
  'use strict';
  // Taunt uses an otherwise-unused low bit (the SNES signature nibble); only the Ultimate engine reads it.
  // PageUp / PageDown: LT / RT in menu reads only (paged menus turn pages with them), two more unused signature bits
  const BTN = { B: 0x8000, Y: 0x4000, Select: 0x2000, Start: 0x1000, Up: 0x0800, Down: 0x0400, Left: 0x0200, Right: 0x0100, A: 0x0080, X: 0x0040, L: 0x0020, R: 0x0010, Taunt: 0x0008, PageUp: 0x0004, PageDown: 0x0002 };
  const ORDER = ['Up', 'Down', 'Left', 'Right', 'Y', 'B', 'X', 'A', 'L', 'R', 'Start', 'Select', 'Taunt'];
  const ASSISTS = ['SimpleCombo', 'SimpleSpecial', 'SimplePower'];
  Object.assign(BTN, {SimpleCombo: 0x10000, SimpleSpecial: 0x20000, SimplePower: 0x40000});
  // KI Web controls.txt: WASD + right-hand arcade layout
  const DEFAULT_KEYS = {
    Up: ['KeyW'], Down: ['KeyS'], Left: ['KeyA'], Right: ['KeyD'],
    R: ['KeyN'], L: ['KeyM'], Y: ['KeyJ'], B: ['KeyK'], X: ['KeyI'], A: ['KeyO'],
    Start: ['Enter'], Select: ['ShiftRight', 'Backspace'], Taunt: ['KeyQ'],
    SimpleCombo: ['KeyH'], SimpleSpecial: ['KeyE'], SimplePower: ['KeyG'],
  };
  const DEFAULT_KEYS2 = {
    Up: ['ArrowUp'], Down: ['ArrowDown'], Left: ['ArrowLeft'], Right: ['ArrowRight'],
    R: ['Numpad1'], Y: ['Numpad5'], X: ['Numpad9'], L: ['Numpad2'], B: ['Numpad6'], A: ['NumpadSubtract'],
    Start: ['Numpad0', 'NumpadEnter'], Select: ['NumpadDecimal'], Taunt: [],
    SimpleCombo: ['Numpad3'], SimpleSpecial: ['Numpad7'], SimplePower: ['Numpad8'],
  };
  // Standard Gamepad layout (KI Ultimate: LB punch, RB kick)
  const DEFAULT_PAD = {
    Up: [12], Down: [13], Left: [14], Right: [15],
    R: [4], L: [5], Y: [2], B: [0], X: [3], A: [1],      // LB = quick punch (R role), RB = quick kick (L role)
    Start: [9], Select: [8], Taunt: [8, 11],   // Select / View and R3
    SimpleCombo: [10], SimpleSpecial: [], SimplePower: [],
  };
  // Easy finisher shortcuts (Vault cheat, engine/easy-finishers.js), kept in kiu.pad beside the buttons but outside ORDER so
  // they never make a pad word. A binding is a button index or a right-stick direction 'a<axis><+|->'.
  // SNES Style: LT Ultimate, RT Ultra; Modern (RT is heavy kick there): LT Ultra, LB Ultimate. Right stick alike in both.
  const FINISHERS = ['Ultimate', 'Ultra', 'Humiliation', 'NoMercy1', 'NoMercy2', 'NoMercy3'];
  const FIN_SNES = { Ultimate: [6], Ultra: [7], Humiliation: ['a3-'], NoMercy1: ['a2+'], NoMercy2: ['a3+'], NoMercy3: ['a2-'] };
  const FIN_MODERN = Object.assign({}, FIN_SNES, { Ultimate: [4], Ultra: [6] });
  const STICK = { 'a2+': 'Right Stick Right', 'a2-': 'Right Stick Left', 'a3-': 'Right Stick Up', 'a3+': 'Right Stick Down' };
  const BUTTON_STYLES = { xbox: 'Xbox', ps: 'PS', nsp: 'NSP', detect: 'Detect', keyboard: 'Keyboard' };
  const PROMPT_KEYS = { a:'B', b:'A', x:'Y', y:'X', lb:'R', rb:'L', start:'Start', select:'Select' };
  const PAD_LABELS = {
    xbox: { a:'A', b:'B', x:'X', y:'Y', lb:'LB', rb:'RB', lt:'LT', rt:'RT', start:'Menu', select:'View' },
    ps: { a:'Cross', b:'Circle', x:'Square', y:'Triangle', lb:'L1', rb:'R1', lt:'L2', rt:'R2', start:'Options', select:'Create / Share' },
    nsp: { a:'B', b:'A', x:'Y', y:'X', lb:'L', rb:'R', lt:'ZL', rt:'ZR', start:'+', select:'−' },
  };
  const psFamily = /dualsense|dualshock|playstation|sony|\b054c\b/i;
  const nspFamily = /(?:nintendo|057e|switch|\bpro controller\b)/i;
  const padFamily = id => psFamily.test(id) ? 'ps' : nspFamily.test(id) ? 'nsp' : 'xbox';
  const formatKey = code => ({Enter:'Enter', NumpadEnter:'Pad Enter', ShiftRight:'Right Shift', Space:'Space',
    ArrowUp:'↑', ArrowDown:'↓', ArrowLeft:'←', ArrowRight:'→'})[code] ||
    code.replace(/^Numpad/, 'Pad ').replace(/^Key|^Digit/g, '');
  const escapePrompt = value => value.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);

  // Saved maps are merged over the defaults one binding at a time; a binding that is not a list of key codes /
  // button indices is dropped (a damaged save used to crash setKey later).
  function load(name, def) {
    const out = JSON.parse(JSON.stringify(def));
    try {
      const v = JSON.parse(localStorage.getItem(name));
      if (v && typeof v === 'object') {
        for (const [b, codes] of Object.entries(v)) if (Array.isArray(codes) && codes.every(c => typeof c === 'string' || Number.isInteger(c))) out[b] = codes;
        const taken = ORDER.concat(FINISHERS).flatMap(name => out[name] || []);
        for (const name of ASSISTS) if (!Object.hasOwn(v,name)) out[name] = out[name].filter(code => !taken.includes(code));
      }
    } catch (e) { /* storage blocked */ }
    return out;
  }
  function save(name, v) { try { localStorage.setItem(name, JSON.stringify(v)); } catch (e) { /* storage blocked */ } }
  function player2Keys() {
    // Apply the requested layout once, including browsers with the old saved map.
    // Later changes in Custom Mapping still survive a reload.
    let current=false;try{current=localStorage.getItem('ki.keys2.layout')==='numpad-2026-11-08';}catch{}
    if(current)return load('ki.keys2',DEFAULT_KEYS2);
    const keys=JSON.parse(JSON.stringify(DEFAULT_KEYS2));save('ki.keys2',keys);
    try{localStorage.setItem('ki.keys2.layout','numpad-2026-11-08');}catch{}
    return keys;
  }

  class Input {
    constructor() {
      this.down = new Set();
      this.lastDevice = [null,null];this.helpPress = [0,0];this.previousGamepad = [0,0];this.previousTouch=0;
      this.focused=document.hasFocus?document.hasFocus():true;
      this.keys = [load('ki.keys1', DEFAULT_KEYS), player2Keys()];
      try { this.buttonStyle = JSON.parse(localStorage.getItem('kiu.buttonStyle')); } catch {}
      if (!Object.hasOwn(BUTTON_STYLES, this.buttonStyle)) this.buttonStyle = 'xbox';
      this.promptStyle = this.buttonStyle === 'detect' ? 'xbox' : this.buttonStyle;
      this.promptPlayer = 0;
      this.pad = load('kiu.pad', DEFAULT_PAD);
      try{this.presetName=(localStorage.getItem('kiu.controlPreset')||'SNES').replace(/^"|"$/g,'');}catch{this.presetName='SNES';}
      this.fillFinishers();Input.current = this;
      this.touch = 0;                 // bits from the on-screen pad
      this.capture = null;            // remap callback
      window.addEventListener('keydown', (e) => {
        if (this.capture) { e.preventDefault();e.stopImmediatePropagation(); const f = this.capture; this.capture = null; f({ key: e.code }); return; }
        if(e.target.closest?.('input,select,textarea,[contenteditable],[data-live-controls]'))return;
        const help=e.code==='Tab'?0:e.code==='NumpadMultiply'||e.key==='*'?1:-1;
        if(help>=0){e.preventDefault();if(!e.repeat){this.lastDevice[help]='keyboard';this.helpPress[help]++;}return;}
        if (this.isGameKey(e.code)) e.preventDefault();
        this.keys.forEach((keys,p)=>{if(Object.values(keys).some(codes=>codes.includes(e.code))){this.lastDevice[p]='keyboard';this.setPromptDevice('keyboard',p);}});
        if (e.code === 'PageUp' || e.code === 'PageDown') { e.preventDefault();this.setPromptDevice('keyboard',0); }
        this.down.add(e.code);
      });
      window.addEventListener('keyup', (e) => { this.down.delete(e.code); });
      window.addEventListener('blur', () => {this.down.clear();this.focused=false;});
      // controller bookkeeping by gamepad index: when it connected, when its input last changed (gp.timestamp moved), and
      // pads the player forgot (hidden until they press something). See padEntries.
      this.padSeen = {}; this.padHidden = {};
      window.addEventListener('gamepadconnected', e => { const i = e.gamepad?.index; if (i != null) { this.padSeen[i] = { at: performance.now(), ts: e.gamepad.timestamp, active: 0 }; delete this.padHidden[i]; } });
      window.addEventListener('gamepaddisconnected', e => { const i = e.gamepad?.index; if (i != null) { delete this.padSeen[i]; delete this.padHidden[i]; } });
      window.addEventListener('focus', () => {this.focused=true;});
      document.addEventListener?.('visibilitychange',()=>{this.down.clear();this.focused=!document.hidden&&(!document.hasFocus||document.hasFocus());});
      window.addEventListener('focusin',e=>{if(e.target.closest?.('input,select,textarea,[contenteditable],[data-live-controls]'))this.down.clear();});
    }
    isGameKey(code) {
      const enabled=globalThis.KIAccess?.simpleCombat||0;
      return this.keys.some((keys,p)=>Object.entries(keys).some(([name,codes])=>
        (!ASSISTS.includes(name)||(enabled&(1<<p)))&&codes.includes(code)));
    }
    pads() { const g = navigator.getGamepads ? navigator.getGamepads() : []; return Array.from(g || []).filter(p => p && p.connected); }

    // poll a pending remap capture on gamepads (call every frame while capturing)
    pollCapture() {
      if (!this.capture || !this.capture.pad) return;
      // previous state per controller (index in pads()), so a second pad doesn't overwrite the first one's
      if (!Array.isArray(this.capturePrev?.[0])) this.capturePrev = [];
      this.pads().forEach((gp, n) => {
        if (!this.capture) return;
        const now = gp.buttons.map(b => b.pressed).concat(gp.axes.map(a => Math.abs(a) > .6)), prev = this.capturePrev[n] || now;
        this.capturePrev[n] = now;
        for (let i = 0; i < gp.buttons.length; i++) {
          if (now[i] && !prev[i]) { const f = this.capture; this.capture = null; f({ button: i }); return; }
        }
        // finisher slots also take a right-stick direction (axes 2 / 3; the left stick is movement)
        if (this.capture.axes) for (let i = 2; i < gp.axes.length; i++) {
          const k = gp.buttons.length + i;
          if (now[k] && !prev[k]) { const f = this.capture; this.capture = null; f({ axis: 'a' + i + (gp.axes[i] > 0 ? '+' : '-') }); return; }
        }
      });
    }
    // fill unset finisher slots with the preset's defaults, skipping any button an attack / direction already uses
    fillFinishers(reset = false) {
      const fin = this.presetName === 'Modern' ? FIN_MODERN : FIN_SNES, used = new Set(ORDER.flatMap(n => this.pad[n] || []));
      for (const k of FINISHERS) if (reset || !Array.isArray(this.pad[k])) this.pad[k] = fin[k].filter(b => !used.has(b));
    }
    // is a finisher slot held on this controller
    finisherHeld(gp, name) {
      if (!gp) return false;
      return (this.pad[name] || []).some(b => {
        if (typeof b === 'number') { const x = gp.buttons[b]; return !!(x && (x.pressed || x.value > .5)); }
        const m = /^a(\d+)([+-])$/.exec(b); if (!m) return false; const v = gp.axes[+m[1]] || 0; return m[2] === '+' ? v > .6 : v < -.6;
      });
    }

    mappedWord(bindings,held,assist) {
      const active = assist?new Set():null;
      let word = 0;
      if (assist) for (const name of ASSISTS) for (const code of bindings[name]) if (held(code)) {
        active.add(code);
        word |= BTN[name];
      }
      for (const name of ORDER) for (const code of bindings[name]) {
        if (!active?.has(code) && held(code)) word |= BTN[name];
      }
      return word;
    }
    padWord(gp,menu=false,assist=false) {
      if (!gp) return 0;
      const b = gp.buttons;
      let w = this.mappedWord(menu?DEFAULT_PAD:this.pad,i=>b[i]&&(b[i].pressed||b[i].value>.5),!menu&&assist);
      if (menu) { if (b[6] && (b[6].pressed || b[6].value > 0.5)) w |= BTN.PageUp; if (b[7] && (b[7].pressed || b[7].value > 0.5)) w |= BTN.PageDown; }   // LT / RT
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (ax < -0.5) w |= BTN.Left; if (ax > 0.5) w |= BTN.Right;
      if (ay < -0.5) w |= BTN.Up; if (ay > 0.5) w |= BTN.Down;
      return w;
    }
    keyWord(p,assist=false) {
      if(document.activeElement?.closest('input,select,textarea,[contenteditable],[data-live-controls]'))return 0;
      return this.mappedWord(this.keys[p],code=>this.down.has(code),assist);
    }
    // [P1, P2]: P1 = keyboard set 1 + first gamepad + touch; P2 = keyboard set 2 + second gamepad
    // Controller assignment (Options › Controls › Controller Assignment): kiu.padSlots lists
    // controllers in player order (P1, P2, P3...). A controller's key is its gamepad id plus which one of that id it is
    // (two identical pads: #1, #2). Controllers with no slot follow in connection order. Matches read P1 and P2.
    // A replugged controller can leave a stale copy behind that the browser still reports as connected (Windows does this
    // with some pads): the stale one never changes, so it kept the old slot (often P1) and the real one landed on P2.
    // So a pad is left out when another pad with the same id connected later, has been used since, and this one has
    // not changed since that pad connected. Pads the player chose to forget are left out until they are pressed again.
    padActivity() {
      const now = performance.now(), list = this.pads();
      for (const gp of list) {
        const r = this.padSeen[gp.index] ||= { at: 0, ts: gp.timestamp, active: 0 };
        if (gp.timestamp !== r.ts) { r.ts = gp.timestamp; r.active = now; }
      }
      // a forgotten pad comes back when it is pressed, unless a visible pad with the same id shows the very same input
      // (one controller the browser lists twice: forgetting the copy keeps it gone)
      const sig = gp => gp.buttons.map(b => b.pressed || b.value > .5 ? 1 : 0).join('') + gp.axes.map(a => a > .5 ? 1 : a < -.5 ? 2 : 0).join('');
      for (const gp of list) {
        const h = this.padHidden[gp.index]; if (h == null || h === gp.timestamp) continue;
        const mine = sig(gp), twin = list.some(q => q !== gp && q.id === gp.id && this.padHidden[q.index] == null && sig(q) === mine);
        if (twin || !/1|2/.test(mine)) this.padHidden[gp.index] = gp.timestamp; else delete this.padHidden[gp.index];
      }
      return list;
    }
    stalePad(gp, list) {
      const r = this.padSeen[gp.index];
      return list.some(q => q !== gp && q.id === gp.id && (() => { const o = this.padSeen[q.index]; return o && o.at > (r?.active || 0) && o.active > o.at; })());
    }
    padEntries() { const seen = {}, list = this.padActivity(); return list.filter(gp => this.padHidden[gp.index] == null && !this.stalePad(gp, list)).map(gp => { const n = seen[gp.id] = (seen[gp.id] || 0) + 1; return { gp, key: gp.id + '#' + n }; }); }
    // Controller Assignment › Forget This Controller: drop its saved player slot and hide it until it is pressed again
    // (a stale copy never is, so it stays gone; a real pad comes back unassigned, after the others).
    forgetPad(key) {
      const e = this.padEntries().find(x => x.key === key); if (e) this.padHidden[e.gp.index] = e.gp.timestamp;
      this.playerEntries(); this.padSlots = this.padSlots.filter(k => k !== key); save('kiu.padSlots', this.padSlots);
    }
    forgetAllPads() { this.padSlots = []; save('kiu.padSlots', []); }
    playerEntries() {
      if (!this.padSlots) { try { const v = JSON.parse(localStorage.getItem('kiu.padSlots')); this.padSlots = Array.isArray(v) ? v : []; } catch (e) { this.padSlots = []; } }
      const all = this.padEntries(), out = [];
      for (const key of this.padSlots) { const e = all.find(x => x.key === key); if (e && !out.includes(e)) out.push(e); }
      for (const e of all) if (!out.includes(e)) out.push(e);
      return out;
    }
    players() { return this.playerEntries().map(e => e.gp); }   // [P1 pad, P2 pad, ...]
    setButtonStyle(style) {
      if (!Object.hasOwn(BUTTON_STYLES, style)) return;
      this.buttonStyle = style;
      save('kiu.buttonStyle', style);
      this.refreshPrompts();
    }
    setPromptDevice(device, player) {
      this.promptDevice = device;
      this.promptPlayer = player;
      if (this.buttonStyle === 'detect' || this.buttonStyle === 'keyboard') this.refreshPrompts();
    }
    refreshPrompts(force = false) {
      const style = this.buttonStyle === 'detect' ? this.promptDevice || this.connectedPromptStyle || 'xbox' : this.buttonStyle;
      if (!force && style === this.promptStyle && this.renderedPromptPlayer === this.promptPlayer) return;
      this.promptStyle = style;
      this.renderedPromptPlayer = this.promptPlayer;
      for (const el of document.querySelectorAll('[data-ui-button]')) {
        const player = el.dataset.uiButtonPlayer;
        el.outerHTML = Input.prompt(el.dataset.uiButton, el.dataset.uiButtonKind, player == null ? undefined : Number(player));
      }
      document.dispatchEvent(new Event('ki-button-prompts-changed'));
    }
    setPlayer(key, p) {
      const order = this.playerEntries().map(e => e.key).filter(k => k !== key);
      order.splice(Math.max(0, Math.min(order.length, p)), 0, key);
      this.padSlots = order.concat((this.padSlots || []).filter(k => !order.includes(k)));
      save('kiu.padSlots', this.padSlots);
    }
    read(menu=false,assist=true) {
      // the window's real focus, not only the events: a window that had focus before the page loaded (the KI Ultimate.exe
      // app window) never sends 'focus', and controls would stay off until a click
      if(!this.focused&&document.hasFocus?.()&&!document.hidden)this.focused=true;
      if(!this.focused)return [0,0];
      const gps = this.players();
      const connected = gps[0] ? padFamily(gps[0].id) : null;
      if (connected !== this.connectedPromptStyle || (this.promptDevice && this.promptDevice !== 'keyboard' && !gps[this.promptPlayer])) {
        this.connectedPromptStyle = connected;
        if (this.promptDevice !== 'keyboard' && !gps[this.promptPlayer]) this.promptDevice = null;
        if (this.buttonStyle === 'detect') this.refreshPrompts();
      }
      const enabled=!menu&&assist?(globalThis.KIAccess?.simpleCombat||0):0;
      const words=[0,1].map(p=>this.padWord(gps[p],menu,!!(enabled&(1<<p))));
      words.forEach((word,p)=>{if(word&&word!==this.previousGamepad[p]){this.lastDevice[p]='gamepad';this.setPromptDevice(padFamily(gps[p].id),p);}});this.previousGamepad=words;
      if(this.touch&&this.touch!==this.previousTouch)this.lastDevice[0]='touch';this.previousTouch=this.touch;
      let p1 = this.keyWord(0,!!(enabled&1)) | words[0] | this.touch;
      if (menu) {
        if (this.down.has('PageUp')) p1 |= BTN.PageUp;
        if (this.down.has('PageDown')) p1 |= BTN.PageDown;
      }
      let p2 = this.keyWord(1,!!(enabled&2)) | words[1];
      // a real pad cannot press opposite directions together
      const fix = (w) => {
        if ((w & BTN.Left) && (w & BTN.Right)) w &= ~(BTN.Left | BTN.Right);
        if ((w & BTN.Up) && (w & BTN.Down)) w &= ~(BTN.Up | BTN.Down);
        return w;
      };
      const out=[fix(p1), fix(p2)];
      // Settings > Accessibility > Hold to Repeat Attacks: a held attack button re-presses every 6 reads (3 on, 3 off)
      if(!menu&&globalThis.KIAccess?.holdRepeat){this.holdFrames||=[{},{}];const ATTACK=BTN.B|BTN.Y|BTN.A|BTN.X|BTN.L|BTN.R;
        out.forEach((w,p)=>{const f=this.holdFrames[p];for(let bit=1;bit<0x10000;bit<<=1){if(!(ATTACK&bit))continue;if(w&bit){f[bit]=(f[bit]||0)+1;if((f[bit]-1)%6>=3)out[p]&=~bit;}else f[bit]=0;}});}
      return out;
    }
    anyPressed() {
      if (this.down.size) return true;
      for (const gp of this.pads()) if (gp.buttons.some(b => b.pressed)) return true;
      return false;
    }
    setKey(p, name, code) {
      const k = this.keys[p];
      const assist=ASSISTS.includes(name);
      if(!assist){this.presetName='Custom';save('kiu.controlPreset',this.presetName);}
      for (const b in k) if(ASSISTS.includes(b)===assist) k[b] = k[b].filter(c => c !== code);
      k[name] = [code];
      save(p ? 'ki.keys2' : 'ki.keys1', k);
      if (this.promptStyle === 'keyboard') this.refreshPrompts(true);
    }
    setPad(name, i) {
      const assist=ASSISTS.includes(name);
      if(!assist){this.presetName='Custom';save('kiu.controlPreset',this.presetName);}
      for (const b in this.pad) if(ASSISTS.includes(b)===assist) this.pad[b] = this.pad[b].filter(c => c !== i);
      this.pad[name] = [i];
      save('kiu.pad', this.pad);
    }
    resetDefaults() {
      this.keys = [JSON.parse(JSON.stringify(DEFAULT_KEYS)), JSON.parse(JSON.stringify(DEFAULT_KEYS2))];
      this.pad = JSON.parse(JSON.stringify(DEFAULT_PAD)); this.fillFinishers(true);
      save('ki.keys1', this.keys[0]); save('ki.keys2', this.keys[1]); save('kiu.pad', this.pad);
      if (this.promptStyle === 'keyboard') this.refreshPrompts(true);
    }
    setPreset(name){const assists=Object.fromEntries(ASSISTS.map(action=>[action,this.pad[action]]));this.pad=Object.assign(JSON.parse(JSON.stringify(DEFAULT_PAD)),assists);if(name==='Modern')Object.assign(this.pad,{R:[2],Y:[3],X:[5],L:[0],B:[1],A:[7]});this.presetName=name==='Modern'?'Modern':'SNES';this.fillFinishers(true);save('kiu.pad',this.pad);try{localStorage.setItem('kiu.controlPreset',this.presetName);}catch{}}
  }
  Input.BTN = BTN; Input.ORDER = ORDER; Input.FINISHERS = FINISHERS;
  Input.BUTTON_STYLES = BUTTON_STYLES;
  Input.padFamily = padFamily;
  Input.padLabel = (index, style = 'xbox') => {
    const name = ['a','b','x','y','lb','rb','lt','rt','select','start'][index];
    return PAD_LABELS[style]?.[name] || ['Left stick click','Right stick click','D-pad ↑','D-pad ↓','D-pad ←','D-pad →'][index-10] || 'Button '+index;
  };
  Input.promptLabel = (name, player) => {
    const current = Input.current, style = current?.promptStyle || 'xbox';
    return style === 'keyboard' ? ({lt:'Page Up',rt:'Page Down'})[name] ||
      (current.keys[player ?? current.promptPlayer]?.[PROMPT_KEYS[name]] || []).filter(code => typeof code === 'string').map(formatKey).join(' / ') || 'Unmapped' : PAD_LABELS[style][name];
  };
  Input.prompt = (name, kind = 'face', player) => {
    const style = Input.current?.promptStyle || 'xbox';
    const label = Input.promptLabel(name, player);
    const tag = kind === 'footer' ? 'b' : kind === 'hint' ? 'i' : 'span';
    const cls = kind === 'footer' ? name + (style === 'xbox' ? ' xbox-'+name : '') : kind === 'name' ? 'ui-button-name' : kind === 'inline' ? 'ui-button-inline' : kind === 'trigger' ? 'xbox-trigger xbox-'+name : 'xbox-button xbox-'+name;
    const display = style === 'xbox' && kind !== 'name' && kind !== 'inline' && name === 'start' ? '≡' : label;
    const content = kind !== 'name' && style === 'ps' && name !== 'start' && name !== 'select' ?
      '<img class="ps-prompt-icon" src="img/ui/ps-buttons/'+name+'.png" alt="">' : escapePrompt(display);
    const spoken = style === 'xbox' && kind !== 'footer' ? 'Xbox '+label : label;
    return '<'+tag+' class="'+cls+' ui-button-prompt" data-no-i18n data-ui-button="'+name+'" data-ui-button-kind="'+kind+
      '" data-ui-button-style="'+style+'" aria-label="'+escapePrompt(spoken)+'"'+(player == null ? '' : ' data-ui-button-player="'+player+'"')+'>'+content+'</'+tag+'>';
  };
  // Recognize explicit button callouts without treating ordinary action words as buttons.
  const callout = /\b(?:[ABXY] button|(?<=(?:[Pp]ress|[Hh]old|[Tt]ap)(?: the)? )[ABXY]|[ABXY](?= (?:opens|plays|renames|skip|back|goes back|costume prompt|on a variant|=))|[ABXY](?= \/ [ABXY]\b)|(?<=[ABXY] \/ )[ABXY]|[LR][BT]|Start(?= (?:begins|exits|returns|\+ Select))|(?<=[Pp]ress )Start|(?<=Press )START|(?<=press )START(?= \+ SELECT)|(?<=Start \+ )Select|(?<=START \+ )SELECT|Select \/ View|(?<=Pad Test · )Start)\b/g;
  Input.buttonCallouts = (text, replace) => text.replace(callout, (token, offset) => replace(token.toLowerCase().split(' ')[0], token, offset));
  Input.spokenCallouts = text => Input.current?.promptStyle === 'xbox' || !Input.current ? text :
    Input.buttonCallouts(text, (name, token) => {
      const label = Input.promptLabel(name);
      if (!token.endsWith(' button')) return label;
      return label + (Input.current.promptStyle === 'keyboard' ? ' key' : ' button');
    });
  Input.bindingName = b => typeof b === 'number' ? 'button ' + b : STICK[b] || 'axis ' + String(b).slice(1);
  globalThis.KIInput = Input;
})();
