// Command list (pause menu), KI 2013 style, from the SNES port: KI1 fighters from js/data/moves_ki1.js
// and KI2 fighters from js/data/moves_ki2.js (both StrategyWiki).
// Up / Down move, Left / Right category, L / R the other player's list, Back closes.
// Menu sounds as in every other menu (KIMenu.onMove / onAdjust / onPick / onBack). Screen reader (narrator.js): opening
// says where you are and how to move, then every highlighted move is read with its command, cost and notes.
(function () {
  'use strict';
  const B = KIInput.BTN;
  const CAT_ORDER = [['Specials', 'Special Moves'], ['Special Moves', 'Special Moves'], ['Super Moves', 'Super Moves'],
    ['Release Specials', 'Release Specials'], ['Shadow Moves', 'Shadow Moves'], ['Universal Mechanics', 'Universal Mechanics'],
    ['Finishers', 'Finishers'], ['Command Normals', 'Command Normals'], ['Normal Openers and Auto Double', 'Openers & Auto-Doubles'],
    ['Special Openers', 'Special Openers'], ['Linkers', 'Linkers'], ['Enders', 'Enders']];
  const FLAG_TEXT = { breaker: 'Combo Breaker', after_breaker: 'Only available after a Combo Breaker', shadow: 'Shadow version possible (after a Combo Breaker)' };
  const KI1_KEY = { 'T.J. Combo': 'Combo' };
  // arcade rules worth spelling out in a move's description (verified in the ROM scripts)
  const MOVE_NOTES = { 2: { Spinal: { 'Searing Skull': 'Arcade rule: at a full 6 skulls, Searing Skull does not use one up (the script skips the spend at exactly 6). Super Searing Skull still spends two.' } } };
  const escapeName = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  function nameHtml(n) {
    n = escapeName(n.toUpperCase());
    const m = /^(.*?)\s*\(([^)]+)\)$/.exec(n);
    return m && m[1] ? m[1] + '<small>' + m[2] + '</small>' : n;
  }
  // a fighter's move sections. A roster entry with `commands` (Santa Jago) takes another fighter's list (`base`), renames
  // moves (`rename`) and adds its own ({section, move}); a move's `note` is shown under it.
  function moveData(ch) {
    const source = ch.game === 1 ? (globalThis.KIMovesKI1 || {}) : (globalThis.KIMovesKI2 || {}), c = ch.commands;
    if(c?.sections)return c.sections.map(sec=>({...sec,moves:sec.moves.map(move=>({...move,input:move.input.slice()}))}));
    if (!c) return source[ch.game === 1 ? KI1_KEY[ch.name] || ch.name : ch.name];
    const base = source[c.base]; if (!base) return null;
    const data = base.filter(sec=>!c.omitSections?.includes(sec.name)).map((sec) => ({ ...sec, moves: sec.moves.filter((m) => !(c.rename && c.rename[m.name] === null)).map((m) => ({...m,name:c.rename?.[m.name]||m.name,...(c.omitFlags?{flags:(m.flags||[]).filter(f=>!c.omitFlags.includes(f))}:{})})) }));   // rename to null: the move is gone
    for (const { section, move } of c.add || []) { const sec = data.find((x) => x.name === section); if (sec) sec.moves.push(move); else data.push({ name: section, moves: [move] }); }
    return data;
  }
  globalThis.KIMoveData = moveData;
  function commandList(ch) {
    const data = moveData(ch);
    if (!data) return { name: ch.name.toUpperCase(), cats: [], src: '' };
    const cats = [];
    for (const [key, title] of CAT_ORDER) {
      const sec = data.find((x) => x.name === key);
      if (sec && sec.moves.length && !(sec.moves.length === 1 && sec.moves[0].name === 'None')) cats.push({ title, moves: sec.moves });
    }
    for (const sec of data) if (!CAT_ORDER.some(([k]) => k === sec.name) && sec.moves.length) cats.push({ title: sec.name, moves: sec.moves });
    if(ch.game===2&&!ch.standalone&&globalThis.KINativeHumiliation){
      const move={name:'Humiliation (Ultimate)',input:KINativeHumiliation.command(ch.type)},section=cats.find(c=>c.title==='Finishers');
      if(section){section.moves=section.moves.slice();if(!section.moves.some(m=>/humiliation/i.test(m.name)))section.moves.push(move);}
      else cats.push({title:'Finishers',moves:[move]});
    }
    return { name: ch.name.toUpperCase(), cats, src: ch.standalone?'Imported move definitions':'move list: StrategyWiki'+(ch.game===2?' / Ultimate additions':'') };
  }

  class CmdList {
    // chars = [P1 character, P2 character]
    constructor(parent, chars, opts) {
      this.chars = chars; this.pinned = opts?.pinned; this.shortcuts = opts?.shortcuts;
      this.tab = (opts?.pauseSide===1&&chars[1]?1:this.pinned?.tab ?? 0); this.cat = this.pinned?.cat ?? 0; this.row = this.pinned?.row ?? 0; this.prev = 0xFFFF; this.onCancel = (opts && opts.onCancel) || null; this.onPick = (opts && opts.onPick) || null;
      this.el = document.createElement('div'); this.el.className = 'cmdl'+(opts?.pauseSide===1?' pause-p2':''); parent.appendChild(this.el);
      this.draw(); this.speak('open');
    }
    // ---- screen reader ----
    speak(what) {
      const N = globalThis.KINarrator; if (!N) return;
      const ch = this.chars[this.tab], cl = commandList(ch), cat = cl.cats[this.cat], I = globalThis.KIMoveIcons, t = globalThis.KILang?.t;
      if (this.help) { const box = this.el.querySelector('.cl-help'), head = this.el.querySelector('.cl-cat span')?.textContent || '';
        N.say([what === 'help' ? 'Help' : '', head.replace(/PAGE (\d+)\/(\d+)/, 'page $1 of $2'), ...[...(box?.querySelectorAll('p,.clh-row') || [])].map(e => e.classList.contains('clh-row') ? (e.dataset.look ? e.dataset.look.replace(/\.?$/, '. ') : '') + (e.lastElementChild?.textContent || '') : e.textContent), 'Left and right turn the page. X goes back to the moves.']); return; }
      if (!cat) { N.say(['Command List', ch.name, 'No move data']); return; }
      const move = cat.moves[this.row], info = this.el.querySelector('.cl-desc'), extra = [...(info?.querySelectorAll('.cl-flag') || [])].map(e => e.textContent);
      const command = move ? this.spoken(move.input) : '';
      const moveParts = move ? [move.name + (move.flags?.includes('breaker') ? ', breaker' : ''), command, ...extra, 1200, 'Additional explanation and help can be accessed by pressing X.'] : [];
      const where = this.chars.length > 1 && this.chars[1] ? (this.tab ? 'Player 2' : 'Player 1') + ' list, ' : '';
      if (what === 'open') N.say(['Command List, ' + ch.name, where, 'You are in the ' + cat.title + ' category. Press left or right to change. Press up and down to select a move.', 300, ...moveParts, 300, this.hintText()], { queue: true });
      else if (what === 'cat') N.say([cat.title + ' category', cat.moves.length + (cat.moves.length === 1 ? ' move' : ' moves'), ...moveParts]);
      else if (what === 'tab') N.say([where + ch.name, cat.title + ' category', ...moveParts]);
      else N.say(moveParts);
    }
    // a command as it is said: "Down, Down-Forward, Forward plus any Punch"; hold / release / tap join the button after
    // them, and a bracketed part (a button held from the start) comes first: "hold Fierce Punch, then Down ..."
    spoken(input) {
      const I = globalThis.KIMoveIcons, t = globalThis.KILang?.t, out = []; let lead = '';
      for (const x of input) {
        if (x === '(' || x === ')') { if (x === ')' && out.length) out[out.length - 1] += ', then'; continue; }
        if (x === '+') { out.push('plus'); continue; }
        const w = I.words([x], t); if (/^(hold|release|tap)$/.test(x)) { lead += w + ' '; continue; }
        out.push(lead + w); lead = '';
      }
      if (lead) out.push(lead.trim());
      return out.join(', ').replace(/, plus, /g, ' plus ').replace(/then, /g, 'then ');
    }
    // the bottom strip's buttons, as "A button, Pin Selected Command"
    hintText() {
      const key = { 'A': 'A button', 'B': 'B button', 'X': 'X button', 'Y': 'Y button', 'LB/RB': 'L B and R B', '\u25B2\u25BC': 'Up and down', '\u25C0\u25B6': 'Left and right' };
      return ['Buttons', ...[...this.el.querySelectorAll('.cl-hint > :not(.cl-src)')].map(sp => {
        const icons = [...sp.querySelectorAll('i')];
        const labels = icons.map(icon => {
          const name = icon.textContent;
          return icon.dataset.uiButtonStyle && icon.dataset.uiButtonStyle !== 'xbox' ?
            icon.getAttribute('aria-label') : key[name] || name;
        });
        const caption = [...sp.childNodes].filter(node => !icons.includes(node)).map(node => node.textContent).join('');
        return labels.join(' and ') + ', ' + caption;
      })].join('. ');
    }
    // Help page (X): meter use and what each icon means
    helpHtml() {
      const I = globalThis.KIMoveIcons, PP = globalThis.KIProjectilePass?.enabled() ? globalThis.KIProjectilePass : null;   // experimental dev toggle, off by default
      // look: what the icon looks like, for the screen reader (it reads the look, then the text)
      const row = (icon, text, look = '') => '<div class="clh-row"' + (look ? ' data-look="' + look.replace(/"/g, '&quot;') + '"' : '') + '><span class="clh-icon">' + icon + '</span><span>' + text + '</span></div>';
      return ('' +
        '<section><h3>METER</h3>' +
        '<p><b>KI2 super meter:</b> the bar under the health bar (192 points). Landing and taking hits fill it, and a KI2 fighter hit by a KI1 fighter gains meter from the damage. Super moves need enough meter to start and spend it; the cost line under a move shows how much. Some KI2 attacks drain a KI2 victim&rsquo;s meter.</p>' +
        '<p><b>KI1 shadow pips:</b> KI1 fighters have no super meter. A Combo Breaker sets their three pips to full (it refills, it does not add), and each Shadow move spends one. Eyedol gets no pips.</p>' +
        '<p><b>Sabrewulf:</b> Howl also fills his three pips. Long Sabre-Pounce spends one; Double Sabre-Spin and Double Sabre-Roll use up all three.</p>' +
        '<p><b>Spinal&rsquo;s skulls:</b> the skull row counts them (KI1 up to 5, KI2 up to 6). Absorbing projectiles with his shield or landing a Combo Breaker adds skulls. Searing Skull spends one, Super Searing Skull two. KI2 Spinal also summons with them, and absorbing one more at 6 makes him explode and lose them all. Arcade rule: at a full 6, KI2 Searing Skull does not use one up; only Super Searing Skull or the explosion lowers a full row.</p></section>' +
        '<section><h3>ICONS</h3>' +
        row(I.button('P', 'Q') + I.button('P', 'M') + I.button('P', 'F'), 'Quick, Medium and Fierce Punch (blue, yellow, red). A grey fist means any punch.', 'Punch buttons: a rounded square with a white fist in it, coloured by strength. Blue is quick, or light. Yellow is medium. Red is fierce, or heavy. A letter Q, M or F sits in the corner.') +
        row(I.button('K', 'Q') + I.button('K', 'M') + I.button('K', 'F'), 'Quick, Medium and Fierce Kick. A grey foot means any kick.', 'Kick buttons: the same coloured squares with a white foot in them instead of a fist.') +
        row(I.arrow('D') + I.arrow('DF') + I.arrow('F'), 'Joystick directions, shown facing right. Flip them when you face left.', 'Directions: white arrows pointing the way to push the stick, including the diagonals.') +
        row(I.arrow('B', true), 'HOLD on an arrow: charge by holding that direction for about a second first.', 'Charge: an arrow with the word HOLD written under it in yellow.') +
        row(I.render(['hold']) + I.render(['release']), 'Hold the button down, then let go (REL) to finish the move.', 'Small text tags, HOLD and REL, short for release, next to a button.') +
        row(I.render(['air']), 'Done in the air.', 'A small text tag reading AIR.') +
        row('<span class="nt-in-auto clh-auto">AUTO</span>', 'A purple glow around a black input box means the game accepted a successful auto-double.', 'A black box with the word AUTO, glowing purple.') +
        row('<em class="clh-em">BREAKER</em>', 'A Combo Breaker: interrupts the opponent\'s combo.', 'The word BREAKER in highlighted letters after the move name.') +
        (PP ? row(PP.icon(), 'Passes through some projectiles. The move&rsquo;s description lists which ones it passes, which it only sometimes passes, and which still hit it. In a match it sits above the health bar and flashes when the opponent throws a projectile: white when one of your moves passes through it, yellow when one only sometimes does, red when nothing you have can.') : '') +
        row('<span class="clh-rule parry"></span><span class="clh-rule throw"></span>', 'Beside a KI2 meter in a match: green means parries and throws are on. Grey and crossed out means they are off (against KI1 fighters).', 'Two stick-figure icons. Parry: the figure on the left swats away the hand of a second figure trying to punch them, parrying the attack. Throw: the figure on the left holds the other one upside down, with a line drawn above them to show the movement, flipping or throwing the opponent.') +
        row('<span class="clh-regen"><svg viewBox="0 0 32 32"><path fill="#3ddc5a" stroke="#0b3a14" stroke-width="1.2" d="M16 29 4.6 17.6A7 7 0 0 1 16 8.3a7 7 0 0 1 11.4 9.3z"/><path fill="#fff" d="M14 11.5h4v4.5h4.5v4H18v4.5h-4V20H9.5v-4H14z"/></svg></span>', 'Regains health: a CPU boss (KI1 Eyedol, KI2 Gargos) that heals during the fight. Its health bar boils; the heart pulses and the regained health glows green when it heals.', 'Boss health: a green heart with a white plus sign in the middle, beside a health bar that boils. The heart pulses while the boss heals itself.') +
        '</section>').split('');   // one page per section
    }
    draw(scrollTop=0) {
      const cl = commandList(this.chars[this.tab]), I = globalThis.KIMoveIcons, PP = globalThis.KIProjectilePass?.enabled() ? globalThis.KIProjectilePass : null;   // experimental dev toggle, off by default
      const arrows = (label, title) => '<div class="cl-cat"><button type="button" class="cl-prev" aria-label="Previous '+label+'">&lt;</button><span>'+title+'</span><button type="button" class="cl-next" aria-label="Next '+label+'">&gt;</button></div>';
      const button = (action, label) => '<button type="button" class="cl-btn" data-action="'+action+'">'+label+'</button>';
      const close = this.onCancel ? button('close', KIInput.prompt('b','hint')+'Close') : '';
      const players = this.chars[1] ? button('player', KIInput.prompt('lb','hint')+KIInput.prompt('rb','hint')+'P1 / P2') : '';
      if (this.help) {
        this.el.innerHTML = '<div class="cl-head"><span class="cl-title">COMMAND LIST</span><span class="cl-name">HELP</span></div>' +
          (() => { const pages = this.helpHtml(), n = pages.length; this.helpPage = ((this.helpPage || 0) % n + n) % n;
            return arrows('help page', ['METER', 'ICONS'][this.helpPage] + ' &middot; PAGE ' + (this.helpPage + 1) + '/' + n) +
              '<div class="cl-help">' + pages[this.helpPage] + '</div>'; })() +
          '<div class="cl-hint"><span><i>&#9664;&#9654;</i>Page</span><span><i>&#9650;&#9660;</i>Scroll</span>' +
          button('help',KIInput.prompt('x','hint')+'Back to moves') + close + '</div>';
        this.el.querySelector('.cl-prev').onclick = () => this.turn(-1);
        this.el.querySelector('.cl-next').onclick = () => this.turn(1);
        this.hintButtons();
        return;
      }
      if (!cl.cats.length) {
        this.el.innerHTML = '<div class="cl-head"><span class="cl-title">COMMAND LIST</span><span class="cl-name">' + escapeName(cl.name) + '</span></div><p style="margin:4cqh 7cqw">No move data.</p><div class="cl-hint">'+players+close+'</div>';
        this.hintButtons(); return;
      }
      this.cat = (this.cat % cl.cats.length + cl.cats.length) % cl.cats.length;
      const cat = cl.cats[this.cat], moves = cat.moves;
      this.row = Math.max(0, Math.min(this.row, moves.length - 1));
      const sel = moves[this.row] || { name: '', input: [] };
      let h = '<div class="cl-head"><span class="cl-title">COMMAND LIST</span><span class="cl-name">' + cl.name.toUpperCase() + '</span>' +
        '<span class="cl-who">' + (this.tab ? 'P2' : 'P1') + '</span></div>' +
        arrows('category',escapeName(cat.title.toUpperCase()))+'<div class="cl-list">';
      moves.forEach((m, i) => {
        h += '<div class="cl-row' + (i === this.row ? ' on' : '') + (m.sub ? ' sub' : '') + '" data-i="' + i + '"><span class="cl-mname">' +
          (m.sub ? '<i>&#9492;</i>' : '') + nameHtml(m.name) + (m.flags && m.flags.includes('breaker') ? ' <em>BREAKER</em>' : '') + (PP && PP.move(this.chars[this.tab], m) ? ' ' + PP.icon() : '') +
          '</span><span class="cl-inp' + (m.input.length > 22 ? ' xlong' : m.input.length > 14 ? ' long' : '') + '">' + I.render(m.input) + '</span></div>';
      });
      h += '</div><div class="cl-info"><div class="cl-desc"><p class="cl-dname">' + escapeName(sel.name.toUpperCase()) + '</p><p>' + I.words(sel.input, globalThis.KILang?.t) + '</p>' +
        (sel.resource ? '<p class="cl-flag">Cost: ' + sel.resource + '</p>' : '') + (MOVE_NOTES[this.chars[this.tab].game]?.[this.chars[this.tab].name]?.[sel.name] ? '<p class="cl-flag">' + MOVE_NOTES[this.chars[this.tab].game][this.chars[this.tab].name][sel.name] + '</p>' : '') + (sel.note ? '<p class="cl-flag">' + sel.note + '</p>' : '') +
        (sel.flags || []).map((f) => '<p class="cl-flag">' + FLAG_TEXT[f] + '</p>').join('') +
        (PP && PP.move(this.chars[this.tab], sel) ? '<p class="cl-flag">' + PP.icon() + ' ' + PP.describe(this.chars[this.tab], sel) + '</p>' : '') + '</div>' +
        '<div class="cl-legend"><span>' + I.button('P', 'Q') + I.button('K', 'Q') + ' QUICK</span><span>' + I.button('P', 'M') + I.button('K', 'M') + ' MEDIUM</span>' +
        '<span>' + I.button('P', 'F') + I.button('K', 'F') + ' FIERCE</span><span>' + I.button('P', 'A') + I.button('K', 'A') + ' ANY</span></div></div>' +
        '<div class="cl-hint"><span><i>&#9650;&#9660;</i>Move</span>' +
        (this.shortcutDefinition() ? button('map',KIInput.prompt('select','hint')+'Map Custom Config') : '') + (this.onPick && moves[this.row] ? button('pin',KIInput.prompt('a','hint') +
          (this.isPinned() ? 'Unpin Selected Command' : 'Pin Selected Command')) : '') + '<span><i>&#9664;&#9654;</i>Category</span>' +
        players + button('help',KIInput.prompt('x','hint')+'Help') + close +
        '<span class="cl-src">Inputs shown facing right &middot; ' + cl.src + '</span></div>';
      this.el.innerHTML = h;
      const def=this.shortcutDefinition();
      if(def){
        const record={name:sel.name,section:cat.title,tokens:sel.input};
        const existing=KIEasyReachMappings.list(this.shortcuts.input,def).find(entry=>KIEasyReachMappings.sameMove(entry,record));
        if(existing||this.mapNotice){
          const p=document.createElement('p');p.className='cl-flag';p.setAttribute('role','status');
          p.textContent=this.mapNotice||(this.formatButtons(existing.buttons)+' shortcut');
          this.el.querySelector('.cl-desc').append(p);this.mapNotice='';
        }
      }
      this.el.querySelectorAll('.cl-row').forEach((r) => { r.onclick = () => this.selectRow(+r.dataset.i); });
      this.el.querySelector('.cl-prev').onclick = () => this.turn(-1);
      this.el.querySelector('.cl-next').onclick = () => this.turn(1);
      if(this.chars[1])this.el.querySelector('.cl-who').onclick = () => this.switchPlayer();
      this.hintButtons();
      this.el.querySelector('.cl-list').scrollTop=scrollTop;
      const on = this.el.querySelector('.cl-row.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
    }
    shortcutDefinition() {
      return globalThis.KIEasyReachMappings?.enabled(this.shortcuts?.input)&&!this.chars[this.tab]?.standalone?this.shortcuts.definition(this.tab):null;
    }
    formatButtons(buttons,style='xbox') { return buttons.map(id=>KIInput.padLabel(id,style)).join(' + '); }
    openMapping() {
      const definition=this.shortcutDefinition();
      const section=commandList(this.chars[this.tab]).cats[this.cat],move=section?.moves[this.row];
      if(!definition||!move)return false;
      const record={name:move.name,section:section.title,tokens:move.input};
      if(!KIEasyReachMappings.routes(definition,record).length){
        this.mapNotice='This command has no compatible shortcut.';this.draw();globalThis.KINarrator?.say(this.mapNotice||'This command has no compatible shortcut.');return true;
      }
      const input=this.shortcuts.input;
      const previous=KIEasyReachMappings.list(input,definition).find(entry=>KIEasyReachMappings.sameMove(entry,record));
      const box=document.createElement('div');box.className='cl-map-overlay';
      box.innerHTML='<div class="cl-map-box" role="dialog" aria-modal="true" aria-label="Map Custom Config">'+
        '<h2>Map Custom Config</h2><p class="cl-map-name"></p><p class="cl-map-buttons" role="status"></p>'+
        '<p>Press the button or hold the buttons you want together.</p><div class="cl-map-actions">'+
        '<button type="button" data-save>Start to confirm</button><button type="button" data-cancel>Select to cancel</button></div></div>';
      this.el.append(box);
      this.mapping={definition,record,buttons:previous?.buttons||[],box,ready:false,previousCount:0};
      box.querySelector('.cl-map-name').textContent=move.name;
      box.querySelector('[data-save]').onclick=()=>this.finishMapping(true);
      box.querySelector('[data-cancel]').onclick=()=>this.finishMapping(false);
      this.paintMapping();
      box.querySelector('[data-cancel]').focus();
      globalThis.KINarrator?.say(['Map Custom Config',move.name,'Press the buttons together. Start confirms. Select cancels.']);
      return true;
    }
    paintMapping() {
      const m=this.mapping;
      const label=this.formatButtons(m.buttons,m.style);
      m.box.querySelector('.cl-map-buttons').textContent=label||'Waiting for buttons';
      m.box.querySelector('[data-save]').disabled=!m.buttons.length;
    }
    finishMapping(confirm) {
      const m=this.mapping;
      if(confirm){
        if(!m.buttons.length)return;
        if(!KIEasyReachMappings.save(this.shortcuts.input,m.definition,{...m.record,buttons:m.buttons})){
          m.box.querySelector('.cl-map-buttons').textContent='Could not save the shortcut.';return;
        }
        this.mapNotice='Saved '+this.formatButtons(m.buttons,m.style)+' for '+m.record.name+'.';
        globalThis.KINarrator?.say(this.mapNotice);
      }
      m.box.remove();this.mapping=null;this.draw();
    }
    stepMapping(nw) {
      const m=this.mapping;
      if(nw&B.Select){this.finishMapping(false);return;}
      if(nw&B.Start){this.finishMapping(true);return;}
      const pads=this.shortcuts.input.players();
      const pad=pads.find(p=>p&&p.index===m.padIndex)||pads.find(p=>KIEasyReachMappings.buttons(p).length);
      const next=KIEasyReachMappings.buttons(pad);
      if(!m.ready){m.ready=!next.length;return;}
      if(next.length&&next.length>=m.previousCount){
        const changed=next.join()!==m.buttons.join();
        m.padIndex=pad.index;m.style=KIInput.padFamily(pad.id)||'xbox';m.buttons=next;
        if(changed)this.paintMapping();
      }
      m.previousCount=Math.max(next.length?m.previousCount:0,next.length);
    }
    step(pads) {
      const w = pads[0] | pads[1], nw = w & ~this.prev; this.prev = w;
      if(this.mapping){this.stepMapping(nw);return;}
      if(!this.help&&nw&B.Select&&this.openMapping())return;
      if (nw & B.Y) { this.toggleHelp(); return; }   // pad X: help page
      if (this.help) {   // D-pad: left/right turn the page, up/down scroll it (held to keep scrolling)
        if ((nw & (B.Select | B.Start | B.A)) && this.onCancel) { this.cancel(); return; }
        if (nw & B.Left) this.turn(-1);
        if (nw & B.Right) this.turn(1);
        const box = this.el.querySelector('.cl-help'); if (box && (w & (B.Up | B.Down))) box.scrollTop += (w & B.Down ? 1 : -1) * box.clientHeight * .04;
        return;
      }
      // the list does not wrap: pressing on past either end plays the locked-lab sound and says so
      const count = commandList(this.chars[this.tab]).cats[this.cat]?.moves.length || 0;
      const edge = (where) => { globalThis.__app?.playEffect?.('Lab Locked'); globalThis.KINarrator?.say(where + ' of the list'); };
      if (nw & B.Up) { if (this.row <= 0) edge('Top'); else this.selectRow(this.row-1); }
      if (nw & B.Down) { if (this.row >= count - 1) edge('Bottom'); else this.selectRow(this.row+1); }
      if (nw & B.Left) this.turn(-1);
      if (nw & B.Right) this.turn(1);
      if ((nw & (B.L | B.R)) && this.chars[1]) this.switchPlayer();
      if ((nw & B.B) && this.togglePin()) return;   // pad A: toggle the practice overlay
      if (nw & (B.Select | B.Start | B.A)) this.cancel();    // Back, Start or pad B
    }
    selectRow(row) {
      if(row===this.row)return;
      const list=this.el.querySelector('.cl-list'),top=list?.scrollTop||0;
      this.row=row;KIMenu.onMove?.();this.draw(top);this.speak('move');
    }
    turn(delta) {
      if(this.help)this.helpPage+=delta;
      else {this.cat+=delta;this.row=0;}
      KIMenu.onAdjust?.();this.draw();this.speak(this.help?'page':'cat');
    }
    switchPlayer() {
      this.tab^=1;this.cat=0;this.row=0;KIMenu.onAdjust?.();this.draw();this.speak('tab');
    }
    toggleHelp() {
      this.help=!this.help;KIMenu.onPick?.();this.draw();this.speak(this.help?'help':'cat');
    }
    cancel() { if(this.onCancel){KIMenu.onBack?.();this.onCancel();} }
    isPinned() {
      const p = this.pinned;
      return !!p && p.tab === this.tab && p.cat === this.cat && p.row === this.row;
    }
    togglePin() {
      if (!this.onPick) return false;
      const ch = this.chars[this.tab], move = commandList(ch).cats[this.cat]?.moves[this.row];
      if (!move) return false;
      const pinned = this.isPinned(); KIMenu.onPick?.();
      this.onPick(pinned ? null : { move, ch, tab: this.tab, cat: this.cat, row: this.row });
      globalThis.KINarrator?.say(pinned ? 'Unpinned ' + move.name : 'Pinned ' + move.name, { queue: true });
      return true;
    }
    // The hint strip also works as mouse controls.
    hintButtons() {
      const actions={close:()=>this.cancel(),help:()=>this.toggleHelp(),player:()=>this.switchPlayer(),pin:()=>this.togglePin(),map:()=>this.openMapping()};
      for (const button of this.el.querySelectorAll('.cl-hint button[data-action]')) button.onclick=()=>actions[button.dataset.action]();
    }
    close() { this.el.remove(); }
  }
  globalThis.KICmdList = CmdList;
})();
