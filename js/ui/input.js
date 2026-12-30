// Keyboard + gamepad -> SNES pad words (bit layout of $4218/$4219 read as one 16-bit value).
(function () {
  'use strict';
  // Taunt uses an otherwise-unused low bit (the SNES signature nibble); only the Ultimate engine reads it.
  // PageUp / PageDown: LT / RT in menu reads only (paged menus turn pages with them), two more unused signature bits
  const BTN = { B: 0x8000, Y: 0x4000, Select: 0x2000, Start: 0x1000, Up: 0x0800, Down: 0x0400, Left: 0x0200, Right: 0x0100, A: 0x0080, X: 0x0040, L: 0x0020, R: 0x0010, Taunt: 0x0008, PageUp: 0x0004, PageDown: 0x0002 };
  const ORDER = ['Up', 'Down', 'Left', 'Right', 'Y', 'B', 'X', 'A', 'L', 'R', 'Start', 'Select', 'Taunt'];
  const ASSISTS = ['SimpleCombo', 'SimpleSpecial', 'SimplePower', 'SimpleTapCombo', 'SimplePunchSpecial', 'SimpleKickSpecial', 'SimpleStrength', 'SimpleBlock'];
  // Easy Reach face-button pairs. 'Ultimate' is A (the Ultimate shortcut in Easy Reach, Block in Easy Reach 2); the
  // last two pairs exist only in Easy Reach 2, where A is not a game button.
  const COMBAT_CHORDS = [
    ['SimpleTapCombo','SimplePunchSpecial','ExtraPunch1'],
    ['Ultimate','SimpleKickSpecial','ExtraKick1'],
    ['Ultimate','SimpleTapCombo','ExtraPunch2'],
    ['SimpleKickSpecial','SimplePunchSpecial','ExtraKick2'],
    ['Ultimate','SimplePunchSpecial','ExtraPunch3'],
    ['SimpleTapCombo','SimpleKickSpecial','ExtraKick3'],
  ];
  // assist bits sit above the pad word (bits 16..30); all four face buttons at once is the unused signature bit 0
  ASSISTS.slice(0,7).concat(COMBAT_CHORDS.slice(0,4).map(([, ,name])=>name),'BufferedUltra','SimpleBlock','ExtraPunch3','ExtraKick3').forEach((name,i)=>{BTN[name]=0x10000<<i;});
  BTN.EasyBreaker = 0x0001;
  BTN.CustomMove = 0x80000000;
  BTN.Layer = 0x0002;   // Easy Reach 2: RT held (game reads only; menus read RT as PageDown on the same bit)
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
  const STICK = { 'a0+': 'Left Stick Right', 'a0-': 'Left Stick Left', 'a1-': 'Left Stick Up', 'a1+': 'Left Stick Down',
    'a2+': 'Right Stick Right', 'a2-': 'Right Stick Left', 'a3-': 'Right Stick Up', 'a3+': 'Right Stick Down' };
  // Stick roles (Options › Controls › Left Stick / Right Stick): each stick on its own is Movement, Easy Finishers or Off.
  // Movement reads the stick as the four directions; Easy Finishers lets finisher slots bound to that stick's directions
  // fire; Off ignores the stick (for a controller whose stick shows up on other axes, mapped in Guided Setup instead).
  // Any binding may also be a single axis direction 'a<axis><+|->' (an N64 style stick or C-buttons on odd axes).
  const STICK_AXES = { left: [0, 1], right: [2, 3] }, STICK_ROLES = ['move', 'finishers', 'off'];
  const DEFAULT_STICKS = { left: 'move', right: 'finishers' };
  const AXIS = /^a(\d+)([+-])$/, AXIS_ON = .5;
  const STICK_THRESHOLDS = Array.from({length:13},(_,i)=>(20+5*i)/100);
  const stickThresholds = values => Object.fromEntries(Object.keys(STICK_AXES).map(stick=>
    [stick,STICK_THRESHOLDS.includes(values?.[stick])?values[stick]:AXIS_ON]));
  const defaultStickAxes=stick=>STICK_AXES[stick].map(axis=>'a'+axis+'+');
  function normalizeStickAxes(values) {
    return Object.fromEntries(Object.keys(STICK_AXES).map(stick=>{
      const pair=values?.[stick],x=AXIS.exec(pair?.[0]),y=AXIS.exec(pair?.[1]);
      return [stick,x&&y&&x[1]!==y[1]?[pair[0],pair[1]]:defaultStickAxes(stick)];
    }));
  }
  function stickPosition(gp,stick,axes=defaultStickAxes(stick)) {
    return axes.map(code=>{
      const [,axis,sign]=AXIS.exec(code);
      return (gp?.axes[+axis]||0)*(sign==='-'?-1:1);
    });
  }
  function stickMovement(gp,stick,threshold=AXIS_ON,axes) {
    const [ax,ay]=stickPosition(gp,stick,axes);
    return (ax < -threshold?BTN.Left:ax > threshold?BTN.Right:0) |
      (ay < -threshold?BTN.Up:ay > threshold?BTN.Down:0);
  }
  const axisHeld = (gp, code) => { const m = AXIS.exec(code); if (!m) return false; const v = gp.axes[+m[1]] || 0; return m[2] === '+' ? v > AXIS_ON : v < -AXIS_ON; };
  const FIN_XBOX = {
    Ultimate: ['combo:0'], Ultra: [5],
    NoMercy1: ['chord:0:a0+','chord:0:15'],
    NoMercy2: ['chord:0:a1+','chord:0:13'],
    NoMercy3: ['chord:0:a0-','chord:0:14'],
    Humiliation: ['chord:0:a1-','chord:0:12'],
  };
  const COMBO_FINISHER = /^combo:(\d+)$/;
  const FINISHER_CHORD = /^chord:(\d+):(a\d+[+-]|1[2-5])$/;
  const stickOf = code => { const m = AXIS.exec(code); if (!m) return null; const a = +m[1]; return a < 2 ? 'left' : a < 4 ? 'right' : null; };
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

  // KI (2013)'s own controller layout, on a side for as long as its fighter comes from that game (KIInput.layout2013, set
  // by the fight screen). Never saved over the player's mapping. LB / LT press all three punches / kicks at once; RB + RT
  // is Instinct because they are the two heavy buttons. The right stick is a combo breaker shortcut there, so it has no
  // finisher shortcuts: up heavy, left / right medium, down light.
  const PAD_2013 = { R:[2,4], Y:[3,4], X:[5,4], L:[0,6], B:[1,6], A:[7,6] };
  const STICK_2013 = { Up:['X','A'], Down:['R','L'], Left:['Y','B'], Right:['Y','B'] };
  // Arcade sticks and hitboxes already have the six buttons where the player wants them: they keep their mapping.
  const fightStick = id => /arcade|fight(?:ing)?[ _-]?(?:stick|pad|board)|\bstick\b.*(?:hori|qanba|mayflash|razer)|hitbox|hit box|\brap\b|real arcade pro|qanba|panthera|atrox|obsidian|drone|mayflash|victrix pro fs|\bte2?\b|madcatz.*(?:sfiv|tournament)|8bitdo.*arcade|snack ?box|brook/i.test(id || '');

  // Saved maps are merged over the defaults one binding at a time; a binding that is not a list of key codes /
  // button indices is dropped (a damaged save used to crash setKey later).
  function load(name, def) {
    const out = JSON.parse(JSON.stringify(def));
    try {
      const v = JSON.parse(localStorage.getItem(name));
      if (v && typeof v === 'object') {
        for (const [b, codes] of Object.entries(v)) if (Array.isArray(codes) && codes.every(c => typeof c === 'string' || Number.isInteger(c))) out[b] = codes;
        const taken = ORDER.concat(FINISHERS).flatMap(name => out[name] || []);
        for (const name of ASSISTS) if (!Object.hasOwn(v,name)) out[name] = (out[name] || []).filter(code => !taken.includes(code));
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
      if (this.presetName === 'SNES' || this.presetName === 'Modern') { try { localStorage.setItem('kiu.defaultLayout',this.presetName); } catch {} }
      this.fillFinishers();Input.current = this;
      this.sticks = Object.assign({}, DEFAULT_STICKS);
      try { const v = JSON.parse(localStorage.getItem('kiu.sticks')); for (const k in DEFAULT_STICKS) if (STICK_ROLES.includes(v?.[k])) this.sticks[k] = v[k]; } catch {}
      if(!this.pad.SimpleStrength?.length&&this.pad.SimplePunchSpecial?.length&&this.pad.SimpleKickSpecial?.length){
        const click=this.sticks.right==='move'?10:11;
        if(!ASSISTS.some(name=>this.pad[name]?.includes(click)))this.pad.SimpleStrength=[click];
      }
      try{this.easyReach2=localStorage.getItem('kiu.easyReach2')==='1';}catch{this.easyReach2=false;}
      // layouts saved before RT + face buttons took over the finishers still had them on LT + a direction
      if(this.easyReach2&&this.pad&&['NoMercy1','NoMercy2','NoMercy3','Humiliation'].some(name=>this.pad[name]?.some(code=>/^chord:6:/.test(code)))){
        for(const name of ['NoMercy1','NoMercy2','NoMercy3','Humiliation'])this.pad[name]=[];
        save('kiu.pad',this.pad);
      }
      this.pad2=load('kiu.pad2',this.pad);
      save('kiu.pad2',this.pad2);
      this.stickAxes = normalizeStickAxes();
      try { this.stickAxes=normalizeStickAxes(JSON.parse(localStorage.getItem('kiu.stickAxes'))); } catch {}
      this.stickThresholds = stickThresholds();
      try { this.stickThresholds=stickThresholds(JSON.parse(localStorage.getItem('kiu.stickThresholds'))); } catch {}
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
      // Hardware indices stay distinct even when only the second controller is being sampled.
      if (!Array.isArray(this.capturePrev)) this.capturePrev = [];
      const side=this.capture.player;
      const selected=side===undefined?null:this.players()[side];
      this.pads().forEach(gp => {
        if (!this.capture||(side!==undefined&&(!selected||gp.index!==selected.index)))return;
        const n=gp.index;
        const now = gp.buttons.map(b => b.pressed).concat(gp.axes.map(a => Math.abs(a) > (this.capture.axisThreshold??.6))), prev = this.capturePrev[n] || now;
        this.capturePrev[n] = now;
        for (let i = 0; i < gp.buttons.length; i++) {
          if (now[i] && !prev[i] && (!this.capture.buttons || this.capture.buttons(i))) { const f = this.capture; this.capture = null; f({ button: i }); return; }
        }
        // controller slots also take a stick direction (any axis: an N64 style stick can report on odd axes)
        if (this.capture.axes) for (let i = 0; i < gp.axes.length; i++) {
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
    finisherHeld(gp, name, previousButtons, comboActive, side=0) {
      if (!gp) return false;
      const pad=this.padFor(side);
      const down = i => !!(gp.buttons[i]?.pressed || gp.buttons[i]?.value > .5);
      const pressed = i => down(i) && !previousButtons?.[i];
      const direction = code => {
        const axis=AXIS.exec(code);
        if(!axis)return down(+code);
        const stick=Object.keys(STICK_AXES).find(name=>this.sticks?.[name]==='move'&&this.stickAxes?.[name]?.some(mapped=>mapped.slice(0,-1)===code.slice(0,-1)));
        const threshold=this.stickThresholds?.[stick]??AXIS_ON;
        return (gp.axes[+axis[1]]||0)*(axis[2]==='-'?-1:1)>threshold;
      };
      return (pad[name] || []).some(b => {
        const chord = FINISHER_CHORD.exec(b);
        if (chord) return pressed(+chord[1]) && direction(chord[2]);
        const combo = COMBO_FINISHER.exec(b);
        const button = combo ? +combo[1] : b;
        if (typeof button === 'number') {
          if ((combo && !comboActive) || !pressed(button)) return false;
          // A direction-specific binding takes priority over the same bare button.
          return !FINISHERS.some(slot => (pad[slot] || []).some(binding => {
            const other = FINISHER_CHORD.exec(binding);
            return other && +other[1] === button && direction(other[2]);
          }));
        }
        const s = stickOf(b); if (s && (this.sticks || DEFAULT_STICKS)[s] !== 'finishers') return false;   // that stick moves the fighter, or is off
        return axisHeld(gp, b);
      });
    }
    // Left Stick / Right Stick role. A stick that becomes Easy Finishers takes the finisher directions from the stick that
    // stops being one (the defaults sit on the right stick), so swapping the roles swaps the shortcuts too.
    setStickRole(stick, role) {
      if (!STICK_AXES[stick] || !STICK_ROLES.includes(role)) return;
      const other = stick === 'left' ? 'right' : 'left', was = this.sticks[stick];
      this.sticks[stick] = role;
      if (role === 'finishers' && was !== 'finishers' && this.sticks[other] === 'finishers') this.sticks[other] = was === 'move' ? 'move' : 'off';
      if (role === 'finishers' && this.sticks[other] !== 'finishers') {
        const from = STICK_AXES[other], to = STICK_AXES[stick], move = c => { const m = AXIS.exec(c), i = m ? from.indexOf(+m[1]) : -1; return i < 0 ? c : 'a' + to[i] + m[2]; };
        for (const k of FINISHERS) this.pad[k] = (this.pad[k] || []).map(move);
        save('kiu.pad', this.pad);
      }
      // a stick given to the finishers stops driving any action it was bound to (Guided Setup can bind directions to it)
      if (role === 'finishers') { for (const k of ORDER.concat(ASSISTS)) if (this.pad[k]) this.pad[k] = this.pad[k].filter(c => stickOf(c) !== stick); save('kiu.pad', this.pad); }
      save('kiu.sticks', this.sticks);
    }

    mappedWord(bindings,held,assist) {
      const active = assist?new Set():null;
      let word = 0;
      if (assist) for (const name of ASSISTS) for (const code of bindings[name] || []) if (held(code)) {
        active.add(code);
        word |= BTN[name];
      }
      for (const name of ORDER) for (const code of bindings[name]) {
        if (!active?.has(code) && held(code)) word |= BTN[name];
      }
      return word;
    }
    // which layout this side's controller uses in the fight that is on: true for KI (2013)'s
    uses2013(side, gp) { return !!gp && !fightStick(gp.id) && !!this.layout2013?.(side); }
    padWord2013(gp, breaker, side=0) {
      const held=i=>typeof i==='number'?!!(gp.buttons[i]?.pressed||gp.buttons[i]?.value>.5):axisHeld(gp,i);
      const bindings=this.padFor(side),pad={...bindings,...PAD_2013};
      for (const name of ['Up','Down','Left','Right']) pad[name]=DEFAULT_PAD[name];
      for (const name of ['Start','Select','Taunt']) pad[name]=(bindings[name]||[]).filter(code=>typeof code!=='number'||code>7);
      if (!pad.Start.length) pad.Start=[9];
      let w=this.mappedWord(pad,held,false)|stickMovement(gp,'left',this.stickThresholds?.left);
      if (breaker) {
        const tilt=stickMovement(gp,'right',.6);
        for (const name in STICK_2013) if (tilt&BTN[name]) { for (const button of STICK_2013[name]) w|=BTN[button]; break; }
      }
      return w;
    }
    padWord(gp,menu=false,assist=false,menuStick=true,side=0) {
      if (!gp) return 0;
      const b = gp.buttons,pad=this.padFor(side);
      const held=i=>typeof i==='number'?!!(b[i]?.pressed||b[i]?.value>.5):axisHeld(gp,i);
      const locks=this.combatChords||=new Map(),key=gp.index??gp;
      let chord=!menu&&assist?locks.get(key):null;
      if(chord&&!chord.buttons.some(held))chord=null;
      const er2=this.easyReach2;
      if(!menu&&assist&&chord?.word!==BTN.EasyBreaker){
        const combo=pad.Ultimate?.map(code=>COMBO_FINISHER.exec(code)).find(Boolean);
        const buttons={Ultimate:er2?pad.SimpleBlock?.[0]:combo?+combo[1]:pad.Ultimate?.find(Number.isInteger),SimpleTapCombo:pad.SimpleTapCombo?.[0],
          SimplePunchSpecial:pad.SimplePunchSpecial?.[0],SimpleKickSpecial:pad.SimpleKickSpecial?.[0]};
        // all four face buttons: the combo breaker (held through a dizzy, it shakes the fighter out); it replaces a pair
        // that was pressed a moment earlier
        const face=Object.values(buttons);
        if(new Set(face).size===4&&face.every(code=>Number.isInteger(code)&&held(code)))chord={buttons:face,word:BTN.EasyBreaker};
      }
      if(!chord&&!menu&&assist){
        const combo=pad.Ultimate?.map(code=>COMBO_FINISHER.exec(code)).find(Boolean);
        const buttons={Ultimate:er2?pad.SimpleBlock?.[0]:combo?+combo[1]:pad.Ultimate?.find(Number.isInteger),SimpleTapCombo:pad.SimpleTapCombo?.[0],
          SimplePunchSpecial:pad.SimplePunchSpecial?.[0],SimpleKickSpecial:pad.SimpleKickSpecial?.[0]};
        for(const [first,second,name] of COMBAT_CHORDS.slice(0,this.easyReach2?6:4)){
          const pair=[buttons[first],buttons[second]];
          if(pair[0]!==pair[1]&&pair.every(code=>Number.isInteger(code)&&held(code))){
            chord={buttons:pair,word:BTN[name]};break;
          }
        }
      }
      if(chord)locks.set(key,chord);else locks.delete(key);
      const ultra=!menu&&assist&&!chord&&pad.SimpleTapCombo?.length&&this.bufferUltra?.()&&this.finisherHeld(gp,'Ultra',null,false,side);
      let w = this.mappedWord(menu?DEFAULT_PAD:pad,i=>!chord?.buttons.includes(i)&&!(ultra&&pad.Ultra.includes(i))&&held(i),!menu&&assist);
      if(chord)w|=chord.word;
      if(ultra)w|=BTN.BufferedUltra;
      // Easy Reach 2: RT held makes the face buttons finishers, extra specials and (in pairs) powered moves
      if(!menu&&assist&&er2&&pad.Ultra?.some(code=>Number.isInteger(code)&&held(code)))w|=BTN.Layer;
      if (menu) { if (b[6] && (b[6].pressed || b[6].value > 0.5)) w |= BTN.PageUp; if (b[7] && (b[7].pressed || b[7].value > 0.5)) w |= BTN.PageDown; }   // LT / RT
      // sticks set to Movement (menus always read the left stick too, so a stick set to Off can still find its way back)
      if (!menu || menuStick) for (const stick of Object.keys(STICK_AXES)) {
        if ((this.sticks || DEFAULT_STICKS)[stick] !== 'move' && !(menu && stick === 'left')) continue;
        w |= stickMovement(gp,stick,menu?AXIS_ON:this.stickThresholds?.[stick],menu?undefined:this.stickAxes?.[stick]);
      }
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
      const now = performance.now(), list = this.pads().filter(Boolean);
      const sig = gp => gp.buttons.map(b => b.pressed || b.value > .5 ? 1 : 0).join('') + gp.axes.map(a => a > .5 ? 1 : a < -.5 ? 2 : 0).join('');
      const ignored = this.ignoredPads();
      for (const gp of list) {
        let r = this.padSeen[gp.index];
        // first sight of a controller the player forgot in an earlier session (a virtual pad such as vJoy): hidden until pressed
        if (!r || !r.checked) { r = this.padSeen[gp.index] ||= { at: 0, ts: gp.timestamp, active: 0 }; r.checked = true; if (ignored.includes(gp.id)) this.padHidden[gp.index] = gp.timestamp; }
        if (gp.timestamp !== r.ts) { r.ts = gp.timestamp; r.active = now; }
      }
      // a forgotten pad comes back when it is pressed, unless a visible pad with the same id shows the very same input
      // (one controller the browser lists twice: forgetting the copy keeps it gone)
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
    // It stays forgotten in later sessions too (kiu.padIgnored, by controller name), so a virtual pad (vJoy) that the
    // browser lists first no longer takes Player 1 at every start (GitHub #13); pressing it brings it back for the session.
    forgetPad(key) {
      const e = this.padEntries().find(x => x.key === key); if (e) this.padHidden[e.gp.index] = e.gp.timestamp;
      this.playerEntries(); this.padSlots = this.padSlots.filter(k => k !== key); save('kiu.padSlots', this.padSlots);
      if (e && !this.ignoredPads().includes(e.gp.id)) { this.padIgnored.push(e.gp.id); save('kiu.padIgnored', this.padIgnored); }
    }
    forgetAllPads() { this.padSlots = []; save('kiu.padSlots', []); this.padIgnored = []; save('kiu.padIgnored', []); }
    ignoredPads() { if (!this.padIgnored) { try { const v = JSON.parse(localStorage.getItem('kiu.padIgnored')); this.padIgnored = Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch { this.padIgnored = []; } } return this.padIgnored; }
    playerEntries() {
      if (!this.padSlots) { try { const v = JSON.parse(localStorage.getItem('kiu.padSlots')); this.padSlots = Array.isArray(v) ? v : []; } catch (e) { this.padSlots = []; } }
      const all = this.padEntries(), out = [];
      for (const key of this.padSlots) { const e = all.find(x => x.key === key); if (e && !out.includes(e)) out.push(e); }
      // then the rest in connection order; a controller forgotten earlier comes back after the others when it is pressed
      const ignored = this.ignoredPads();
      for (const late of [false, true]) for (const e of all) if (!out.includes(e) && ignored.includes(e.gp.id) === late) out.push(e);
      return out;
    }
    players() { return this.playerEntries().map(e => e.gp); }   // [P1 pad, P2 pad, ...]
    dualSensePad(pad){return !!pad&&/dualsense|054c.*(?:0ce6|0df2)/i.test(pad.id);}
    async connectDualSenseRumble(){
      if(!navigator.hid)return 'This browser does not offer direct DualSense rumble.';
      const pads=this.players().filter(pad=>this.dualSensePad(pad));
      if(pads.length!==1)return 'Connect one DualSense controller and press a button on it first.';
      try{
        const devices=await navigator.hid.requestDevice({filters:[{vendorId:0x054c,productId:0x0ce6},{vendorId:0x054c,productId:0x0df2}]});
        const device=devices[0];
        if(!device)return 'DualSense rumble connection canceled.';
        if(!device.opened)await device.open();
        const ids=device.collections.flatMap(collection=>collection.outputReports.map(report=>report.reportId));
        const reportId=ids.includes(0x31)?0x31:ids.includes(0x02)?0x02:0;
        if(!reportId)return 'The selected DualSense has no accessible rumble report.';
        this.dualSenseRumble={device,reportId,padIndex:pads[0].index,sequence:0};
        return this.testRumble(this.players().findIndex(pad=>pad?.index===pads[0].index));
      }catch{return 'Could not open DualSense rumble. Check the controller connection and try again.';}
    }
    sendDualSenseRumble(link,weak,strong){
      // DualSense compatible vibration report. Bluetooth adds a sequence, tag and transport CRC.
      const bluetooth=link.reportId===0x31,offset=bluetooth?2:0;
      const payload=new Uint8Array(bluetooth?77:62);
      payload[offset]=3;
      payload[offset+2]=Math.round(weak*255);
      payload[offset+3]=Math.round(strong*255);
      if(bluetooth){
        payload[0]=(link.sequence++&15)<<4;
        payload[1]=0x10;
        let crc=0xffffffff;
        for(const byte of [0xa2,link.reportId,...payload.subarray(0,-4)]){
          crc^=byte;
          for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
        }
        new DataView(payload.buffer).setUint32(payload.length-4,~crc,true);
      }
      return link.device.sendReport(link.reportId,payload);
    }
    playRumble(pad,duration,weak,strong){
      const link=this.dualSenseRumble;
      if(link?.device.opened&&pad.index===link.padIndex&&this.dualSensePad(pad)){
        clearTimeout(link.stop);
        link.stop=setTimeout(()=>this.sendDualSenseRumble(link,0,0).catch(()=>{}),duration);
        return this.sendDualSenseRumble(link,weak,strong);
      }
      const actuator=pad.vibrationActuator||pad.hapticActuators?.[0];
      if(actuator?.playEffect)return actuator.playEffect('dual-rumble',{startDelay:0,duration,weakMagnitude:weak,strongMagnitude:strong});
      return actuator?.pulse?.(Math.max(weak,strong),duration);
    }
    async testRumble(side=0){
      if(!globalThis.KIAccess?.rumble)return 'Turn on Controller Rumble to test it.';
      const pad=this.players()[side];
      if(!pad)return 'Press a button on the assigned controller, then test again.';
      try{
        const strength=KIAccess.rumbleStrength;
        const effect=this.playRumble(pad,300,strength,strength);
        if(!effect)return this.dualSensePad(pad)?'This connection does not expose gamepad rumble. Try Connect DualSense Rumble.':'This connection does not expose controller rumble.';
        const result=await effect;
        if(result===false||typeof result==='string'&&result!=='complete')return 'The controller did not complete the rumble test.';
        return 'Rumble test sent to Player '+(side+1)+'.';
      }catch{return 'Controller rumble failed. Check the connection and try again.';}
    }
    rumbleHit(side,strength) {
      const access=globalThis.KIAccess;
      if(!access?.rumble||this.focused===false||document.hidden)return;
      const pad=this.players()[side];
      if(!pad)return;
      const tier=[0,1,2].includes(strength)?strength:1;
      const duration=[42,68,95][tier], magnitude=[.16,.36,.68][tier]*access.rumbleStrength;
      const now=performance.now(),pulses=this.rumblePulses||=new Map(),last=pulses.get(pad.index);
      if(last&&last.until>now&&last.tier>=tier)return;
      try{
        const effect=this.playRumble(pad,duration,magnitude,magnitude*[.25,.6,1][tier]);
        if(!effect)return;
        pulses.set(pad.index,{until:now+duration,tier});
        effect?.catch?.(()=>{});
      }catch{} // Some controllers expose an actuator without an available effect.
    }
    rumbleDamage(side,damage){
      if(damage>0)this.rumbleHit(side,damage<0x500?0:damage<0xA00?1:2);
    }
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
    read(menu=false,assist=true,repeat=true,menuStick=true) {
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
      const pending=this.easyReachPending||=[null,null],locks=this.easyReachLocks||=[null,null];
      const words=[0,1].map(p=>{
        const assistSide=!!(enabled&(1<<p)),gp=gps[p];
        if(!menu&&this.uses2013(p,gp)){pending[p]=locks[p]=null;return this.padWord2013(gp,!!this.breaker2013?.(p),p);}
        const word=this.padWord(gp,menu,assistSide,menuStick,p);
        const fighter=assistSide&&this.easyReachFighter?.(p),mapping=globalThis.KIEasyReachMappings;
        let lock=locks[p];
        const device=gp?.index??gp;
        const queued=pending[p];
        if(!fighter||!gp||queued&&(queued.fighter!==fighter||queued.device!==device||queued.layout!==this.easyReach2))pending[p]=null;
        if(!fighter||!gp||!mapping?.enabled(this,p)||
            lock&&(lock.fighter!==fighter||lock.device!==device||lock.layout!==this.easyReach2||
             !mapping.buttons(gp).some(id=>lock.move.buttons.includes(id))))lock=null;
        if(!lock&&fighter&&gp){
          const move=mapping?.match(this,fighter,gp,p);
          if(move){lock={move,fighter,device,layout:this.easyReach2};pending[p]=lock;}
        }
        locks[p]=lock;
        if(!lock)return word;
        this.combatChords?.delete(device);
        return BTN.CustomMove|(word&(BTN.Up|BTN.Down|BTN.Left|BTN.Right));
      });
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
      return repeat?this.repeatAttacks(out,menu):out;
    }
    takeEasyReachMove(side) {
      const pending=this.easyReachPending?.[side];
      if(pending)this.easyReachPending[side]=null;
      return pending?.move;
    }
    repeatAttacks(out,menu) {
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
    xboxCombatPad(bindings={}) {
      const shortcuts={SimpleTapCombo:2,SimplePunchSpecial:3,SimpleKickSpecial:1,SimpleStrength:this.sticks.right==='move'?10:11,Ultra:5,...bindings};
      const finisherButton=shortcuts.Ultimate??0,noMercyButton=shortcuts.NoMercy??finisherButton;
      const pad=JSON.parse(JSON.stringify(this.pad));
      const combat=['SimpleTapCombo','SimplePunchSpecial','SimpleKickSpecial'];
      const clicks=this.sticks.right==='move'?[10,11]:[11,10];
      const strength=[shortcuts.SimpleStrength,...clicks].find(click=>!combat.some(name=>shortcuts[name]===click)&&click!==shortcuts.Ultra&&click!==finisherButton&&click!==noMercyButton);
      const used=combat.map(name=>shortcuts[name]).concat(strength);
      for (const name of ASSISTS) pad[name]=combat.includes(name)?[shortcuts[name]]:(pad[name]||[]).filter(code=>!used.includes(code));
      pad.SimpleStrength=strength===undefined?[]:[strength];
      for (const name of FINISHERS) pad[name]=FIN_XBOX[name].map(code=>
       typeof code==='string'?code.replace(/^(combo:|chord:)0/, (match,prefix)=>prefix+(prefix==='combo:'?finisherButton:noMercyButton)):code);
      pad.Ultra=[shortcuts.Ultra];
      return pad;
    }
    setXboxCombat() {
      this.rememberAccessLayout();
      if(this.easyReach2)this.setPreset(this.defaultLayout());
      this.setLayoutName('EZ1');
      this.pad=this.xboxCombatPad();
      save('kiu.pad',this.pad);
      this.setEasyReach2(false);
    }
    // Easy Reach 2: X opener / auto-doubles, Y linkers, B enders, A blocks, RB strength, RT Ultra (with a direction:
    // Ultimate), LT plus a direction No Mercy / Humiliation, R3 Select, the right stick moves and the left is off.
    xboxCombatPad2() {
      const pad=JSON.parse(JSON.stringify(this.pad)),used=[0,1,2,3,5,6,7,11];
      const combat={SimpleTapCombo:[2],SimplePunchSpecial:[3],SimpleKickSpecial:[1],SimpleBlock:[0],SimpleStrength:[5]};
      for (const name of ASSISTS) pad[name]=combat[name]||(pad[name]||[]).filter(code=>!used.includes(code));
      for (const name of ['Start','Select','Taunt']) pad[name]=(pad[name]||[]).filter(code=>code!==11);
      pad.Select=[11,...pad.Select.filter(code=>code!==11)];
      const directions=['a2+','a2-','a3+','a3-',12,13,14,15];
      pad.Ultra=[7];pad.Ultimate=directions.map(code=>'chord:7:'+code);
      // Humiliation and the No Mercies are RT + Y / X / A / B, handled by the combat assist (KIInput.layerFinisher)
      pad.NoMercy1=[];pad.NoMercy2=[];pad.NoMercy3=[];pad.Humiliation=[];
      return pad;
    }
    setXboxCombat2() {
      this.rememberAccessLayout();
      this.setLayoutName('EZ2');
      this.pad=this.xboxCombatPad2();
      save('kiu.pad',this.pad);
      this.sticks={left:'off',right:'move'};save('kiu.sticks',this.sticks);
      this.stickAxes=normalizeStickAxes({...this.stickAxes,right:defaultStickAxes('right')});save('kiu.stickAxes',this.stickAxes);
      this.setEasyReach2(true);
    }
    setEasyReach2(on) {
      this.easyReach2=!!on;
      try{localStorage.setItem('kiu.easyReach2',on?'1':'0');}catch{}
    }
    setXboxFinishers() {
      for (const name of FINISHERS) this.pad[name] = FIN_XBOX[name].slice();
      save('kiu.pad', this.pad);
    }
    padFor(side=0) { return side===1?(this.pad2??this.pad):this.pad; }
    setPad(name,i,side=0) {
      const assist=ASSISTS.includes(name),pad=this.padFor(side);
      if(side===0&&!assist){this.presetName='Custom';save('kiu.controlPreset',this.presetName);}
      for(const binding in pad)if(ASSISTS.includes(binding)===assist)pad[binding]=pad[binding].filter(code=>code!==i);
      pad[name]=[i];
      this.combatChords?.clear();
      save(side===1?'kiu.pad2':'kiu.pad',pad);
    }
    resetDefaults() { this.resetKeyboard(); this.resetController(); }
    resetKeyboard() {
      this.keys = [JSON.parse(JSON.stringify(DEFAULT_KEYS)), JSON.parse(JSON.stringify(DEFAULT_KEYS2))];
      save('ki.keys1', this.keys[0]); save('ki.keys2', this.keys[1]);
      if (this.promptStyle === 'keyboard') this.refreshPrompts(true);
    }
    // every controller binding back to the SNES Style preset, finishers to their defaults, both sticks to their default roles
    resetController() {
      this.pad = JSON.parse(JSON.stringify(DEFAULT_PAD)); this.sticks = Object.assign({}, DEFAULT_STICKS); save('kiu.sticks', this.sticks); this.setEasyReach2(false);
      this.stickThresholds=stickThresholds();save('kiu.stickThresholds',this.stickThresholds);
      this.stickAxes=normalizeStickAxes();save('kiu.stickAxes',this.stickAxes);
      this.setPreset('SNES');
    }
    // Guided Setup writes a whole map at once (cancelling puts the old one back)
    padSnapshot() { return { pad: JSON.parse(JSON.stringify(this.pad)), sticks: Object.assign({}, this.sticks), thresholds: stickThresholds(this.stickThresholds), axes:normalizeStickAxes(this.stickAxes), preset: this.presetName }; }
    savedAccessLayout(name) {
      try{const data=JSON.parse(localStorage.getItem('kiu.accessLayout.'+name));return data?.pad&&data.sticks?data:null;}catch{return null;}
    }
    rememberAccessLayout(){
      const name=this.currentLayout();
      if(['Custom','EZ1','EZ2'].includes(name))save('kiu.accessLayout.'+name,{...this.padSnapshot(),preset:name});
    }
    switchAccessLayout(name){
      if(name===this.currentLayout())return;
      const saved=this.savedAccessLayout(name);
      if(saved){this.rememberAccessLayout();this.restorePad(saved);this.setEasyReach2(name==='EZ2');}
      else if(name==='EZ1')this.setXboxCombat();
      else if(name==='EZ2')this.setXboxCombat2();
      else if(name==='SNES'||name==='Modern'){
        const fromEasy=['EZ1','EZ2'].includes(this.currentLayout());
        this.setPreset(name);
        if(fromEasy){
          for(const action of ['SimpleTapCombo','SimplePunchSpecial','SimpleKickSpecial','SimpleBlock','SimpleStrength'])this.pad[action]=[];
          save('kiu.pad',this.pad);
        }
      }
    }
    restorePad(s) { this.pad = JSON.parse(JSON.stringify(s.pad)); this.sticks = Object.assign({}, s.sticks); this.presetName = s.preset;
      if(s.axes){this.stickAxes=normalizeStickAxes(s.axes);save('kiu.stickAxes',this.stickAxes);}
      if(s.thresholds){this.stickThresholds=stickThresholds(s.thresholds);save('kiu.stickThresholds',this.stickThresholds);}
      save('kiu.pad', this.pad); save('kiu.sticks', this.sticks); save('kiu.controlPreset', this.presetName); }
    setPadList(name, codes) { this.pad[name] = codes.slice(); this.presetName = 'Custom'; save('kiu.controlPreset', this.presetName); save('kiu.pad', this.pad); }
    setLayoutName(name) { this.presetName=name; save('kiu.controlPreset',name); }
    currentLayout() {
      if (this.easyReach2) return 'EZ2';
      if (this.presetName === 'EZ1') return 'EZ1';
      if (this.presetName === 'Custom') return 'Custom';
      // Older installs saved EZ1 bindings without recording the active preset name.
      const matches=(action,button)=>this.pad[action]?.length===1&&this.pad[action][0]===button;
      if (matches('SimpleTapCombo',2)&&matches('SimplePunchSpecial',3)&&matches('SimpleKickSpecial',1)&&matches('Ultra',5)) return 'EZ1';
      return ['SNES','Modern','Custom'].includes(this.presetName) ? this.presetName : 'Custom';
    }
    defaultLayout() {
      if (this.presetName === 'SNES' || this.presetName === 'Modern') return this.presetName;
      try { return localStorage.getItem('kiu.defaultLayout') === 'Modern' ? 'Modern' : 'SNES'; }
      catch { return 'SNES'; }
    }
    setPreset(name){
      this.rememberAccessLayout();
      if(this.easyReach2&&this.sticks.left==='off'&&this.sticks.right==='move'){this.sticks={...DEFAULT_STICKS};save('kiu.sticks',this.sticks);}
      this.setEasyReach2(false);
      const assists=Object.fromEntries(ASSISTS.map(action=>[action,this.pad[action]||[]]));this.pad=Object.assign(JSON.parse(JSON.stringify(DEFAULT_PAD)),assists);if(name==='Modern')Object.assign(this.pad,{R:[2],Y:[3],X:[5],L:[0],B:[1],A:[7]});this.presetName=name==='Modern'?'Modern':'SNES';this.fillFinishers(true);save('kiu.pad',this.pad);try{localStorage.setItem('kiu.controlPreset',this.presetName);localStorage.setItem('kiu.defaultLayout',this.presetName);}catch{}}
  }
  Input.STICK_THRESHOLDS=STICK_THRESHOLDS; Input.stickMovement=stickMovement; Input.stickPosition=stickPosition; Input.defaultStickAxes=defaultStickAxes;
  Input.BTN = BTN; Input.ORDER = ORDER; Input.FINISHERS = FINISHERS; Input.PUNCH_CHORDS=BTN.ExtraPunch1|BTN.ExtraPunch2|BTN.ExtraPunch3; Input.KICK_CHORDS=BTN.ExtraKick1|BTN.ExtraKick2|BTN.ExtraKick3;
  Input.ASSIST_MASK = ASSISTS.reduce((mask,name)=>mask|BTN[name],Input.PUNCH_CHORDS|Input.KICK_CHORDS|BTN.BufferedUltra|BTN.EasyBreaker|BTN.Layer|BTN.CustomMove);
  // Which further special a face-button pair picks, counted after the neutral / forward / back specials ([Easy Reach,
  // Easy Reach 2]); Easy Reach 2 tries a projectile, teleport or reflect / absorb first on Y+B, X+A and A+B.
  const EXTRA_SLOTS=[{ExtraPunch1:3,ExtraPunch2:4,ExtraKick1:3,ExtraKick2:4},{ExtraPunch1:3,ExtraPunch3:4,ExtraPunch2:5,ExtraKick3:3,ExtraKick2:4,ExtraKick1:5}];
  const EASY_MOVES={ExtraKick2:'projectile',ExtraPunch2:'teleport',ExtraKick1:'reflect'};
  Input.extraSlot=(pressed,second)=>{for(const [name,slot] of Object.entries(EXTRA_SLOTS[+!!second]))if(pressed&BTN[name])return slot;return 3;};
  // Easy Reach 2, RT + one face button: north Humiliation, west / south / east No Mercy 1 / 2 / 3
  Input.LAYER_FACES=BTN.SimpleTapCombo|BTN.SimplePunchSpecial|BTN.SimpleKickSpecial|BTN.SimpleBlock;
  Input.layerFinisher=pressed=>pressed&BTN.SimplePunchSpecial?'humil':pressed&BTN.SimpleTapCombo?'fin1':pressed&BTN.SimpleBlock?'fin2':pressed&BTN.SimpleKickSpecial?'fin3':null;
  Input.easyMove=pressed=>Object.entries(EASY_MOVES).find(([name])=>pressed&BTN[name])?.[1]||null;
  Input.BUTTON_STYLES = BUTTON_STYLES;
  Input.padFamily = padFamily; Input.fightStick = fightStick;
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
  Input.bindingName = b => {
    const combo = COMBO_FINISHER.exec(b);
    if (combo) return (+combo[1]===0?'A':Input.bindingName(+combo[1]))+' during a combo';
    const chord = FINISHER_CHORD.exec(b);
    if (chord) {
      const button = ['A','B','X','Y','LB','RB','LT','RT','View','Menu','L3','R3'][+chord[1]] || 'button ' + chord[1];
      return button + ' + ' + (STICK[chord[2]] || ['D-pad Up','D-pad Down','D-pad Left','D-pad Right'][+chord[2]-12] || Input.bindingName(chord[2]));
    }
    return typeof b === 'number' ? 'button ' + b : STICK[b] || 'axis ' + String(b).slice(1);
  };
  Input.STICK_ROLES = STICK_ROLES; Input.STICK_AXES = STICK_AXES; Input.stickOf = stickOf; Input.DEFAULT_PAD = DEFAULT_PAD;
  globalThis.KIInput = Input;
})();
