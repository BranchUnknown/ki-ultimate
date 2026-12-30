// Simple pad / keyboard driven menu (pause menu, post-match menu). Up / Down move, A (or Start) picks,
// B (or Back) cancels.
(function () {
  'use strict';
  const B = KIInput.BTN;
  const PICK = B.B | B.Start;                 // pad A (bottom face button = SNES B) or Start
  const BACK = B.A | B.Select;                // pad B (right face button = SNES A) or Back
  class Menu {
    constructor(parent, title, items, opts) {
      opts = opts || {};
      const pause = opts.pauseSide !== undefined;
      if(pause)items=items.map(item=>item.adjust?{...item,cls:[item.cls,'mi-sub'].filter(Boolean).join(' ')}:item);
      // Main-menu screens (MainMenu.root): B goes back, so no Back row; boxed submenus show PAGE rows at a time under a
      // fixed title, moving past the last row of a page turns to the next one.
      const mainMenu = !!parent.classList?.contains('main-menu');
      if (mainMenu && opts.onCancel) items = items.filter(it => !(typeof it.label === 'string' && /^back$/i.test(it.label)));
      this.paged = mainMenu && !(opts.columns > 1) && !/main-options/.test(opts.cls || '');
      this.items = items; this.i = 0; this.prev = 0xFFFF; this.onCancel = opts.onCancel || null; this.quiet = !!opts.quiet; this.onPress = opts.onPress || null; this.columns = opts.columns || 1; this.page = opts.page || Menu.PAGE; this.groupPageLimit = opts.groupPageLimit ?? 4; this.marquee = !!opts.marquee; this.quietBack = !!opts.quietBack; this.breaks = opts.breaks || null; this.muted = !!opts.muted; if (this.muted) this.quiet = true; this.pageRow = opts.pageRow ?? null;   // quietBack: the menu's back plays its own sound; breaks: row indices that start a page   // onPress(newly pressed, held): true when it used the press;   // columns: a grid, Up / Down move a row, Left / Right a column
      this.el = document.createElement('div'); this.el.className = 'menu' + (opts.cls ? ' ' + opts.cls : '') + (this.columns > 1 ? ' menu-grid' : '') + (this.marquee ? ' menu-marquee' : '');
      if(pause){
        this.el.classList.add('access-pause');
        this.el.classList.toggle('pause-p2',opts.pauseSide===1);
      }
      if (this.columns > 1) this.el.style.setProperty('--menu-columns', this.columns);
      // labels are text (file and stage names come from the player); html:true rows render markup, as paint() does
      const box = document.createElement('div'); box.className = 'mbox';
      if(pause){
        const translate=text=>(globalThis.KILang?.t(text)||text).toUpperCase();
        const head=document.createElement('div');head.className='mt cl-head';
        const primary=document.createElement('span');primary.className='cl-title';
        primary.textContent=translate(opts.pauseHeading||'Paused');head.appendChild(primary);
        if(opts.pauseDetail){
          const detail=document.createElement('span');detail.className='cl-name';
          detail.textContent=translate(opts.pauseDetail);head.appendChild(detail);
        }
        box.appendChild(head);
        if(opts.pauseCategory!==false){
          const section=document.createElement('div');section.className='cl-cat access-section';
          section.textContent=translate(opts.pauseCategory||(/^paused$/i.test(title)?'Match':title));box.appendChild(section);
        }
      }else if (title) { const t = document.createElement('div'); t.className = 'mt'; t.innerHTML = title; box.appendChild(t); }
      items.forEach((it, k) => { const row = document.createElement('div'); row.className = 'mi'; row.dataset.k = k; const label = typeof it.label === 'function' ? it.label() : it.label; box.appendChild(row); Menu.paintLabel(row, it, label); });
      this.el.appendChild(box);
      parent.appendChild(this.el);
      if (opts.heads) { const box = this.el.querySelector('.mbox'), first = box.querySelector('.mi'); for (const h of opts.heads) { const d = document.createElement('div'); d.className = 'mhead'; d.textContent = h; box.insertBefore(d, first); } }
      this.subtitle = opts.subtitle;
      if(opts.subtitle){const note=document.createElement('p');note.className='menu-subtitle';Menu.promptCopy(note,opts.subtitle);this.el.querySelector('.mbox').insertBefore(note,this.el.querySelector('.mi'));}
      this.rows = [...this.el.querySelectorAll('.mi[data-k]')];
      if (this.paged) { const box = this.el.querySelector('.mbox'), list = document.createElement('div'); list.className = 'mm-list'; box.insertBefore(list, this.rows[0] || null); list.append(...this.rows.flatMap(row => row.choiceHeading ? [row.choiceHeading, row] : [row]));
        this.pager = document.createElement('div'); this.pager.className = 'mm-pager'; box.appendChild(this.pager);
        this.pageStatus = document.createTextNode('');
        this.previousPage = this.pageButton(-1, 'Previous page', 'LT', '▲');
        this.nextPage = this.pageButton(1, 'Next page', 'RT', '▼');
        this.pager.append(this.previousPage, this.pageStatus, this.nextPage);
        // The mouse wheel over the menu also turns pages, except over an info box that scrolls.
        let wheelAt = 0;
        box.addEventListener('wheel', e => { if (!e.deltaY) return; if (e.target.closest?.('.video-info.scrolls')) return;   // over a long info box (patch notes and the like): the wheel scrolls the text
        e.preventDefault(); const now = performance.now(); if (now - wheelAt < 180) return; wheelAt = now; this.turnPage(e.deltaY > 0 ? 1 : -1); }, { passive: false }); }
      // items with desc: the highlighted item's description shows under the list
      if (items.some(it => it.desc)) { this.desc = document.createElement('p'); this.desc.className = pause ? 'menu-desc cl-info' : 'menu-desc'; this.el.querySelector('.mbox').appendChild(this.desc); }
      this.rows.forEach((r, k) => {if(items[k].cls)r.classList.add(...items[k].cls.split(' '));r.classList.toggle('disabled',!!items[k].disabled);r.setAttribute('role','button');r.setAttribute('aria-disabled',String(!!items[k].disabled));r.style.pointerEvents = 'auto'; r.addEventListener('mouseenter', () => {if(items[k].disabled||items[k].skip)return;this.i = k; this.paint(); }); r.addEventListener('click', () => {if(items[k].disabled||items[k].skip)return;this.i = k; this.paint(); this.choose(); }); });
      if(items[this.i]?.disabled||items[this.i]?.skip)this.move(1);
      this.paint();
    }
    // html:true rows (Options › Sound volume bars) render their label as markup
    paint() { this.sane(); if (this.i >= this.items.length) this.i = Math.max(0, this.items.length - 1); this.rows.forEach((r, k) => {r.classList.toggle('on', k === this.i && !this.items[k].skip);if(typeof this.items[k].label==='function'){const label=this.items[k].label();Menu.paintLabel(r,this.items[k],label);}});this.supreme();this.paintVaultDots();if(this.desc){const d=this.items[this.i]?.desc;Menu.promptCopy(this.desc,(typeof d==='function'?d():d)||'');}this.reveal();if(this.marquee){this.fitMarquee();requestAnimationFrame(()=>this.fitMarquee());clearTimeout(this.mqTimer);this.mqTimer=setTimeout(()=>this.fitMarquee(),150);} Menu.onPaint?.(this); }
    static paintLabel(row, item, label) {
      if (item.html) { row.innerHTML = label; return; }
      const parts = typeof label === 'string' && (item.adjust || item.act) && !item.cls?.includes('mi-sub') &&
        (/^(?:<\s*)?(.+?)(?:\s+·\s+|:\s+)<\s*(.+?)\s*>(.*)$/.exec(label) ||
         /^(?:<\s*)?(.+?)(?:\s+·\s+|:\s+)(On|Off)(?=\s*(?:>|·|$))\s*>?(.*)$/i.exec(label));
      if (!parts) {
        if (row.choiceHeading) {
          row.choiceHeading.remove(); row.choiceHeading = null; row.classList.remove('mi-sub'); row.removeAttribute('aria-label');
        }
        Menu.promptCopy(row, label); return;
      }
      if (!row.choiceHeading) {
        const heading = row.choiceHeading = document.createElement('div');
        heading.className = 'mi mi-head mi-choice-heading';
        heading.setAttribute('aria-hidden','true');
        row.before(heading);
        row.classList.add('mi-sub');
      }
      const value = '< ' + parts[2] + ' >' + parts[3];
      Menu.promptCopy(row.choiceHeading, parts[1]); Menu.promptCopy(row, value);
      const t = text => globalThis.KILang?.t(text) ?? text;
      row.setAttribute('aria-label', t(parts[1]) + ' · ' + t(value));
    }
    paintVaultDots() {
      this.rows.forEach((row,i)=>{
        const pending=this.items[i].vaultNew;
        if(!pending)return;
        const dot=row.querySelector(':scope > .vault-new-dot');
        const isNew=pending();
        if(isNew&&!dot){
          const badge=document.createElement('span');
          badge.className='vault-new-dot';
          badge.setAttribute('role','img');
          badge.setAttribute('aria-label','New unlock');
          row.append(badge);
        }else if(!isNew)dot?.remove();
      });
    }
    // Killer Instinct Supreme (Vault cheat, Menu.supremeOn set by main.js): the sandwich marks the selected row
    supreme() { const on = !!Menu.supremeOn?.(); this.rows.forEach((r, k) => { let badge = r.querySelector(':scope > .mi-supreme'); if (on && k === this.i && !r.classList.contains('disabled')) { if (!badge) { badge = document.createElement('img'); badge.className = 'mi-supreme'; badge.src = 'img/ui/supreme.png'; badge.alt = ''; badge.setAttribute('aria-hidden', 'true'); } r.append(badge); } else badge?.remove(); }); }
    // marquee menus (opts.marquee): rows stay one line; a long label ends in … and the highlighted
    // one scrolls back and forth instead of wrapping. Row > .mq (clips) > .mq-in (the text that moves).
    fitMarquee() { this.rows.forEach((r, k) => { let box = r.firstElementChild; if (!box || !box.classList.contains('mq')) { box = document.createElement('span'); box.className = 'mq'; const inner = document.createElement('span'); inner.className = 'mq-in'; inner.append(...[...r.childNodes].filter(n => !n.matches?.('.mi-supreme, .vault-new-dot'))); box.append(inner); r.prepend(box); }
      const over = k === this.i && !r.hidden ? box.scrollWidth - box.clientWidth : 0; r.classList.toggle('mq-run', over > 2); if (over > 2) { r.style.setProperty('--mq', -over + 'px'); r.style.setProperty('--mq-time', Math.max(3, over / 40 + 2).toFixed(1) + 's'); } }); }
    pageButton(direction, label, trigger, symbol) {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', label);
      const arrow = '<span aria-hidden="true">' + symbol + '</span>';
      button.innerHTML = direction < 0 ? Menu.trigger(trigger) + arrow : arrow + Menu.trigger(trigger);
      button.addEventListener('click', event => {
        event.stopPropagation();
        this.turnPage(direction);
      });
      return button;
    }
    // keep the selected row visible by scrolling the menu box only (scrollIntoView also scrolls the page / UI layer)
    reveal() { if (this.paged) {
        const page = this.pageOf(this.i), pages = this.starts().length;
        this.rows.forEach((r, k) => { r.hidden = this.pageOf(k) !== page; if (r.choiceHeading) r.choiceHeading.hidden = r.hidden; });
        this.pager.hidden = pages < 2;
        this.previousPage.disabled = page === 0;
        this.nextPage.disabled = page === pages - 1;
        this.pageStatus.data = (page + 1) + ' / ' + pages;
        return;
      }
      const row = this.rows[this.i], box = this.el.querySelector('.mbox'); if (!row || !box) return; const top = row.offsetTop - box.offsetTop, bottom = top + row.offsetHeight; if (top < box.scrollTop) box.scrollTop = top; else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight; }
    // paged menus: go to the first selectable row of the previous / next page
    // page starts: opts.breaks, or every this.page rows
    starts() {
      const groups = [];
      let paired = 0;
      for (let k = 0; k < this.rows.length; k++) {
        const row = this.rows[k];
        groups.push(k);
        if (row.choiceHeading) { paired++; continue; }
        if (!row.classList.contains('mi-head') || !this.rows[k+1]?.classList.contains('mi-sub')) continue;
        paired++;
        while (this.rows[k+1]?.classList.contains('mi-sub') && !this.rows[k+1].choiceHeading) k++;
      }
      if (!paired && this.breaks) return this.breaks;
      const limit = paired > 1 ? Math.min(this.page,this.groupPageLimit) : this.page;
      const pages = [0];
      let count = 0;
      for (const start of groups) {
        if (count >= limit || (count && this.breaks?.includes(start))) { pages.push(start); count = 0; }
        count++;
      }
      return pages;
    }
    pageOf(k) { const s = this.starts(); let p = 0; while (p + 1 < s.length && s[p + 1] <= k) p++; return p; }
    turnPage(d) { const s = this.starts(), pages = s.length, page = this.pageOf(this.i) + d; if (page < 0 || page >= pages) return;
      let k = s[page]; const end = page + 1 < pages ? s[page + 1] : this.rows.length; while (k < end - 1 && (this.items[k].disabled || this.items[k].skip)) k++;
      // a page of read-only rows (Hardware Settings' machine details): shown, with nothing highlighted; Up / Down leave it
      if (this.items[k].disabled || this.items[k].skip) { this.i = s[page]; this.paint(); if (!this.muted) Menu.onMove?.(); return; }
      if (this.pageRow !== null) k = this.landing(page, k);
      this.i = k; this.paint(); if (!this.muted) Menu.onMove?.(); }
    // muted menus (UI Sounds): no move / pick / Left-Right sounds. pageRow: the row (counted from a
    // page's start) the cursor lands on whenever it reaches another page (UI Sounds: Play Selected Sound)
    landing(page, fallback) { const s = this.starts(), end = page + 1 < s.length ? s[page + 1] : this.rows.length, k = s[page] + this.pageRow, it = this.items[k]; return k < end && it && !it.disabled && !it.skip ? k : fallback; }
    // a selection that isn't a row number (a menu opened with a bad selection argument) starts again at the first row
    // instead of crashing the frame loop (seen once); the warning names the menu
    sane(){if(!Number.isInteger(this.i)||this.i<0){console.warn('KIMenu: bad selection',this.i,'in',this.el?.querySelector('.mt')?.textContent||'(untitled)');this.i=0;}}
    move(direction){this.sane();const from=this.i;for(let n=0;n<this.items.length;n++){this.i=(this.i+direction+this.items.length)%this.items.length;if(!this.items[this.i].disabled&&!this.items[this.i].skip)break;}
      if(this.paged&&this.pageRow!==null){const page=this.pageOf(this.i);if(page!==this.pageOf(from))this.i=this.landing(page,this.i);}this.paint();}
    // sounds (main.js): A on a row plays Menu.onPick, a Back row or B plays Menu.onBack. quiet menus (Sound Test) skip the
    // pick and Left / Right sounds; rows with silent:true play their own sound (ULTRATECH LABS)
    choose() { const it = this.items[this.i]; if (!it||it.disabled||!it.act) return;
      if (typeof it.label === 'string' && /^(back|exit)(\s|$)/i.test(it.label)) { if (!this.quietBack) Menu.onBack?.(); } else if (!this.quiet && !it.silent) Menu.onPick?.();
      it.act(); }
    cancel() { if (!this.onCancel) return; if (!this.quietBack) Menu.onBack?.(); this.onCancel(); }
    // pads: [P1, P2] words; either player may drive the menu
    step(pads) {
      const w = pads[0] | pads[1], nw = w & ~this.prev; this.prev = w;
      if (nw && this.onPress?.(nw, w)) return;
      const was = this.i;
      const c = this.columns;
      // paged menus: L1 / R1 turn pages too (the menu word reads LB / SNES L as the R bit, RB / SNES R as the L bit)
      if (this.paged && (nw & (B.L | B.R | B.PageUp | B.PageDown))) { this.turnPage(nw & (B.R | B.PageUp) ? -1 : 1); return; }   // LT / RT as well (B.PageUp / PageDown, input.js menu reads)
      if (nw & B.Up)this.move(-c);
      if (nw & B.Down)this.move(c);
      if (c > 1 && (nw & B.Left))this.move(-1);
      if (c > 1 && (nw & B.Right))this.move(1);
      if (this.i !== was && !this.muted) Menu.onMove?.();      // selection moved: the menu sound (main.js: audio/UI_Vertical.ogg)
      if(this.items[this.i]?.adjust&&(nw&(B.Left|B.Right))){if(!this.quiet&&!this.items[this.i].silent)Menu.onAdjust?.();this.items[this.i].adjust(nw&B.Left?-1:1);this.paint();}
      if ((nw & BACK) && this.onCancel) { this.cancel(); return; }
      if (nw & PICK) this.choose();
    }
    close() { this.el.remove(); }
  }
  // onPaint: the screen reader (narrator.js) hears every paint: a new menu, a moved selection, a changed setting
  Menu.onMove = null; Menu.onAdjust = null; Menu.onBack = null; Menu.onPick = null; Menu.onPaint = null;
  // On-screen buttons for screens that are not menus (records, credits, the fighter / stage select, a fight's Pause), so
  // nothing needs a pad or keyboard to get through: KIMenu.footer(host, [{key:'a'|'b'|'x'|'y'|'start'|'lb'|'rb', label, act, title}], cls)
  // Returns the .ui-foot element (position: absolute, bottom right of host; cls 'inline' puts it in the flow, centred).
  Menu.footer = (host, buttons, cls) => {
    const foot = document.createElement('div'); foot.className = 'ui-foot' + (cls ? ' ' + cls : '');
    for (const b of buttons) {
      const el = document.createElement('button'); el.type = 'button'; if (b.title) el.title = b.title;
      if (b.key) el.insertAdjacentHTML('beforeend', KIInput.prompt(b.key, 'footer'));
      el.appendChild(document.createTextNode(b.label));
      el.addEventListener('click', e => { e.stopPropagation(); b.act(); });
      foot.appendChild(el);
    }
    host.appendChild(foot); return foot;
  };
  Menu.PAGE = 5;
  // Xbox LT / RT trigger icons (css .xbox-trigger). The icon's text stays "LT" / "RT", so screen readers and textContent
  // checks read the same as before; data-no-i18n keeps the translator off it.
  Menu.trigger = name => KIInput.prompt(name.toLowerCase(), 'trigger');
  const copySources = new WeakMap();
  Menu.promptCopy = (root, source, player) => {
    source = String(source ?? '');
    const lang = globalThis.KILang?.lang;
    const previous = copySources.get(root);
    if (previous?.source === source && previous.lang === lang) return;
    const tokens = new Map();
    KIInput.buttonCallouts(source, (name, token) => { tokens.set(token, name); return token; });
    if (!tokens.size) {
      copySources.set(root, {source, lang});
      root.removeAttribute('data-button-copy');
      root.removeAttribute('data-no-i18n');
      root.textContent = source;
      return;
    }
    copySources.set(root, {source, lang, player});
    root.setAttribute('data-button-copy', '');
    root.setAttribute('data-no-i18n', '');
    const localized = globalThis.KILang?.t(source) ?? source;
    const aliases = new Map(tokens);
    for (const [token, name] of tokens) {
      if (token.endsWith(' button')) {
        aliases.set('botón ' + token[0], name);
        aliases.set(token[0], name);
      }
      if (token === 'Select / View') aliases.set('Select / Vista', name);
    }
    const fragment = document.createDocumentFragment();
    const appendPrompt = name => {
      const template = document.createElement('template');
      template.innerHTML = KIInput.prompt(name, /^(lt|rt)$/.test(name) ? 'trigger' : 'inline', player);
      fragment.append(template.content);
    };
    let start = 0;
    if (localized === source) {
      // Use the contextual matcher on source copy, so an unrelated capital A stays in the sentence.
      KIInput.buttonCallouts(source, (name, token, offset) => {
        fragment.append(source.slice(start, offset));
        appendPrompt(name);
        start = offset + token.length;
        return token;
      });
      fragment.append(source.slice(start));
    } else {
      const alternatives = [...aliases.keys()].sort((a,b) => b.length-a.length);
      const matches = new RegExp('\\b(' + alternatives.join('|') + ')\\b', 'g');
      localized.split(matches).forEach((part, i) => {
        if (i % 2) appendPrompt(aliases.get(part));
        else if (part) fragment.append(part);
      });
    }
    root.replaceChildren(fragment);
  };
  addEventListener('ki-lang', () => {
    for (const root of document.querySelectorAll('[data-button-copy]')) {
      const {source, player} = copySources.get(root);
      Menu.promptCopy(root, source, player);
    }
  });
  globalThis.KIMenu = Menu;
})();
