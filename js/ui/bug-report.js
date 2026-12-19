// Player bug reports. Hold X + Y + A + B + LB + LT + RB + RT together for one second on a controller (or press
// Ctrl + Shift + B on the keyboard) to open a report: the game pauses, the report gathers the version, the screen and
// fight, the graphics card and display, the main settings and the most recent errors, the player can add what happened,
// then copy it all to the clipboard and open the KI Ultimate site to post it. No personal data is collected (no names,
// paths outside the game, or account details), and nothing is sent anywhere: the player copies and posts it.
(function () {
 'use strict';
 const SITE = 'https://kiultimate.com/';   // where players post reports (the same site as the community link)
 const HOLD_MS = 1000;
 const CHORD = [0, 1, 2, 3, 4, 5, 6, 7];   // standard gamepad: A, B, X, Y, LB, RB, LT, RT
 const t = s => globalThis.KILang?.t ? KILang.t(s) : s;

 // recent errors, from page load on (the report lists the last ones)
 const errors = [];
 const note = (kind, text) => { errors.push(new Date().toISOString().slice(11, 19) + ' ' + kind + ': ' + String(text).replace(/\s+/g, ' ').slice(0, 300)); if (errors.length > 25) errors.shift(); };
 addEventListener('error', e => note('error', (e.message || e.error || 'unknown') + (e.filename ? ' (' + String(e.filename).replace(location.origin, '') + ':' + e.lineno + ')' : '')));
 addEventListener('unhandledrejection', e => note('promise', e.reason?.stack?.split('\n').slice(0, 2).join(' | ') || e.reason));
 const consoleError = console.error;
 console.error = function (...a) { try { note('console', a.map(x => x instanceof Error ? x.message : typeof x === 'object' ? (() => { try { return JSON.stringify(x); } catch { return String(x); } })() : String(x)).join(' ')); } catch {} return consoleError.apply(this, a); };

 const CSS = `
 .kibr[hidden]{display:none}
 .kibr{position:fixed;inset:0;z-index:2147483600;display:flex;align-items:center;justify-content:center;background:rgba(4,2,12,.78);font-family:system-ui,Segoe UI,sans-serif}
 .kibr-box{width:min(900px,94vw);max-height:92vh;display:flex;flex-direction:column;gap:12px;padding:22px 24px;border:2px solid #7d5cff;border-radius:6px;background:#140d2b;color:#eee;box-shadow:0 0 40px rgba(125,92,255,.45)}
 .kibr h2{margin:0;font-size:26px;letter-spacing:.04em;color:#fff;text-transform:uppercase}
 .kibr p{margin:0;font-size:15px;color:#cfc8ea}
 .kibr label{font-size:14px;color:#cfc8ea}
 .kibr textarea{width:100%;box-sizing:border-box;background:#0b0718;color:#eee;border:1px solid #4d3a99;border-radius:4px;padding:8px;font:13px/1.4 Consolas,monospace;resize:vertical}
 .kibr .kibr-notes{min-height:70px;font-family:system-ui,Segoe UI,sans-serif;font-size:15px}
 .kibr .kibr-text{flex:1;min-height:180px;height:34vh}
 .kibr-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
 .kibr button{font:600 16px system-ui,Segoe UI,sans-serif;padding:10px 18px;border-radius:4px;border:2px solid #7d5cff;background:#2a1d5c;color:#fff;cursor:pointer}
 .kibr button:focus,.kibr textarea:focus{outline:3px solid #ffd34d;outline-offset:2px}
 .kibr-status{font-size:14px;color:#9effa8;min-height:1.2em}
 .kibr-hint{font-size:13px;color:#a99fd0}`;

 class BugReport {
  constructor(app) {
   this.app = app; this.open = false; this.heldSince = 0; this.prev = []; this.waitRelease = false;
   addEventListener('keydown', e => this.key(e), true);
   const poll = () => { try { this.poll(); } catch {} requestAnimationFrame(poll); };
   requestAnimationFrame(poll);
  }
  pads() { try { return [...(navigator.getGamepads?.() || [])].filter(Boolean); } catch { return []; } }
  pressed(p, i) { const b = p.buttons[i]; return !!b && (b.pressed || b.value > 0.5); }
  poll() {
   const pads = this.pads(), now = performance.now();
   const any = pads.some(p => p.buttons.some((b, i) => i < 16 && (b.pressed || b.value > 0.5)));
   if (this.closing) { if (!any) { this.closing = false; this.app.bugReportOpen = false; } return; }   // closed: the game waits for the buttons to be let go
   if (!this.open) {
    const chord = pads.some(p => CHORD.every(i => this.pressed(p, i)));
    if (!chord) { if (this.heldSince) this.app.bugReportOpen = false; this.heldSince = 0; return; }
    if (!this.heldSince) { this.heldSince = now; this.app.bugReportOpen = true; }   // the game holds still while the chord is held
    if (now - this.heldSince >= HOLD_MS) { this.heldSince = 0; this.show(); }
    return;
   }
   // while open: the controller moves between the fields and buttons (D-pad / stick), A presses, B closes
   const p = pads.find(x => x.buttons.some((b, i) => i < 16 && (b.pressed || b.value > 0.5))) || pads[0];
   if (!p) return;
   const down = i => this.pressed(p, i), axis = p.axes[1] || 0;
   const now_ = { up: down(12) || axis < -0.6, dn: down(13) || axis > 0.6, a: down(0), b: down(1) };
   if (this.waitRelease) { if (!Object.values(now_).some(Boolean) && !CHORD.some(i => down(i))) this.waitRelease = false; this.prev = now_; return; }
   const edge = k => now_[k] && !this.prev[k];
   if (edge('up')) this.move(-1); if (edge('dn')) this.move(1);
   if (edge('a')) { const f = document.activeElement; if (f?.tagName === 'BUTTON') f.click(); }
   if (edge('b')) this.hide();
   this.prev = now_;
  }
  key(e) {
   if (!this.open) {
    if (e.ctrlKey && e.shiftKey && e.code === 'KeyB') { e.preventDefault(); e.stopImmediatePropagation(); this.show(); }
    return;
   }
   // the game hears no keys while the report is open; typing and Tab still work in the report itself
   e.stopImmediatePropagation();
   if (e.key === 'Escape') { e.preventDefault(); this.hide(); }
  }
  focusables() { return [...this.el.querySelectorAll('textarea,button')]; }
  move(step) { const list = this.focusables(), i = list.indexOf(document.activeElement); list[(i + step + list.length) % list.length].focus(); }

  async gather() {
   const app = this.app, s = app.screen || {}, gl = app.gl || {}, lines = [];
   let version = null; try { version = await (await fetch('version.json', { cache: 'no-store' })).json(); } catch {}
   let update = null; try { update = await globalThis.KIUpdates?.status?.(); } catch {}
   const pickName = p => p ? (p.char?.id || p.char?.name || '?') + (p.color !== undefined ? ' color ' + p.color : '') + (p.empowered ? ' (empowered)' : '') : null;
   const pick = s.pick || null, stage = s.stage?.definition?.name || pick?.nativeStage || pick?.stage?.name || null;
   const push = (k, v) => { if (v !== null && v !== undefined && v !== '') lines.push(k.padEnd(18) + String(v)); };
   lines.push('KI Ultimate bug report');
   push('Created', new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC');
   version = version || update?.version;
   push('Version', version ? version.version + ' (build ' + version.build + ', ' + version.channel + ')' : 'unknown (no version.json: a development copy)');
   push('Install', update ? (update.devCheckout ? 'development copy' : update.managed ? 'installed, self-updating' : 'loose files') + (update.mode ? ' · files from ' + update.mode : '') + (update.server ? ' · ' + update.server : '') : 'the local server did not answer (another copy or program may be holding the port)');
   push('Page', location.origin + location.pathname);
   push('Screen', (s.constructor?.name || '?') + (app.mode ? ' · mode ' + app.mode : '') + (app.netplay ? ' · online' : ''));
   if (pick) push('Fighters', [pickName(pick[0]), pickName(pick[1])].filter(Boolean).join(' vs '));
   push('Stage', stage);
   // hardware: the same facts as Options > Display > Hardware Settings, plus a few more
   let webgpu = 'none';
   try { if (navigator.gpu) { const a = await Promise.race([navigator.gpu.requestAdapter(), new Promise(r => setTimeout(() => r(undefined), 1500))]); webgpu = a === undefined ? 'no answer' : a ? [a.info?.vendor, a.info?.architecture, a.info?.description].filter(Boolean).join(' / ') || 'available' : 'no adapter'; } } catch { webgpu = 'error'; }
   const mb = b => Math.round(b / 1048576) + ' MB', mem = performance.memory;
   lines.push('', '[Hardware]');
   push('Graphics card', (gl.renderer || 'unknown') + (gl.software ? ' (SOFTWARE RENDERING: not using the graphics card)' : ''));
   push('Graphics API', (gl.api || '?') + (gl.software ? ' · software' : ' · accelerated') + ' · MSAA ' + (gl.msaa ? 'on' : 'off') + (gl.maxTexture ? ' · max texture ' + gl.maxTexture : '') + ' · WebGPU ' + webgpu);
   push('Display', (app.displayHz ? Math.round(app.displayHz) + ' Hz' : '?') + ' · screen ' + screen.width + 'x' + screen.height + ' · window ' + innerWidth + 'x' + innerHeight + ' · canvas ' + (gl.canvas ? gl.canvas.width + 'x' + gl.canvas.height : '?') + ' · pixel ratio ' + (devicePixelRatio || 1) + (document.fullscreenElement ? ' · fullscreen' : ''));
   push('Frame rate', app.lastFps ? app.lastFps + ' FPS (last reading, before this report opened)' : null);
   push('Processor', (navigator.hardwareConcurrency || '?') + ' threads · system RAM ' + (navigator.deviceMemory ? (navigator.deviceMemory >= 8 ? '8 GB or more' : navigator.deviceMemory + ' GB') : 'not reported') + (mem ? ' · page heap ' + mb(mem.usedJSHeapSize) + ' of ' + mb(mem.jsHeapSizeLimit) : ''));
   push('Controllers', this.pads().map(p => p.id.replace(/\s*\(.*$/, '').slice(0, 40) + (p.mapping === 'standard' ? '' : ' (non-standard mapping)')).join(', ') || 'none (keyboard)');
   push('Browser', navigator.userAgent.replace(/^Mozilla\/5\.0 /, ''));
   // every Options setting the game saves, by allowlist: never names, initials, direct-connect addresses, profiles,
   // records, stats or editor data
   lines.push('', '[Settings]');
   push('Render', 'scale ' + (app.renderScale ?? '?') + 'x · cadence ' + (app.renderFPS ? app.renderFPS + ' FPS' : 'display rate') + ' · menu VFX ' + (app.menuVfx === 0 ? 'off' : 'on') + ' · language ' + (globalThis.KILang?.lang || 'en'));
   const SETTINGS = ['kiu.filter', 'kiu.msaa', 'kiu.art4x', 'kiu.videoEffect', 'kiu.brightness', 'kiu.contrast', 'kiu.arcadeFrame', 'kiu.healthbarType', 'kiu.healthbarFrame', 'kiu.hudHiVis', 'kiu.colorblind', 'kiu.shapes', 'kiu.strengthColors', 'ki.reduceFlashing', 'kiu.shake', 'kiu.impactParticles', 'kiu.stageSky', 'kiu.weather', 'kiu.stage3dCam', 'kiu.plainStage', 'kiu.originalSource', 'kiu.menuTheme', 'kiu.selectTheme', 'kiu.buttonStyle', 'ki.audioLevels', 'kiu.uiAudio', 'kiu.narrator', 'kiu.sideCalls', 'kiu.panning', 'kiu.mirrorPitch', 'kiu.classicStageMusic', 'kiu.soundNames', 'ki.cpuDifficulty', 'kiu.versusMode', 'kiu.blitz', 'kiu.ultracombo', 'kiu.ringOuts', 'kiu.airCaptures', 'kiu.projectilePass', 'kiu.balancedDanger', 'kiu.costumes', 'kiu.controlPreset', 'kiu.holdRepeat', 'kiu.padSlots', 'kiu.pad', 'ki.keys1', 'ki.keys2', 'ki.keys2.layout', 'kiu.updates.auto', 'kiu.updates.channel'];
   const saved = [];
   for (const k of SETTINGS) { let v = null; try { v = localStorage.getItem(k); } catch {} if (v !== null) saved.push(k.replace(/^kiu?\./, '') + '=' + (v.length > 160 ? v.slice(0, 160) + '…' : v)); }
   lines.push(...(saved.length ? [...saved, '(every setting not listed is at its default)'] : ['all defaults']));
   push('Developer opts', app.metaProfile?.state ? (app.metaProfile.state.hideDev === false ? 'unlocked' : 'locked') : null);
   lines.push('', 'Recent errors (' + errors.length + '):');
   lines.push(...(errors.length ? errors.slice(-15) : ['none']));
   return lines.join('\n');
  }
  build() {
   if (!document.getElementById('kibr-css')) document.head.append(Object.assign(document.createElement('style'), { id: 'kibr-css', textContent: CSS }));
   const el = this.el = document.createElement('div'); el.className = 'kibr'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', t('Bug report'));
   el.innerHTML = `<div class="kibr-box">
    <h2></h2><p class="kibr-intro"></p>
    <label class="kibr-l1"></label><textarea class="kibr-notes" rows="3"></textarea>
    <label class="kibr-l2"></label><textarea class="kibr-text" readonly spellcheck="false"></textarea>
    <div class="kibr-row"><button class="kibr-copy"></button><button class="kibr-site"></button><button class="kibr-restart"></button><button class="kibr-close"></button></div>
    <div class="kibr-status" aria-live="polite"></div><div class="kibr-hint"></div></div>`;
   const $ = c => el.querySelector(c);
   $('h2').textContent = t('Bug report');
   $('.kibr-intro').textContent = t('The game is paused. This report describes your game and PC, with no personal information. Add what happened, copy it, then post it on the KI Ultimate site.');
   $('.kibr-l1').textContent = t('What happened? What were you doing just before? (optional)');
   $('.kibr-l2').textContent = t('Report');
   $('.kibr-copy').textContent = t('Copy to clipboard');
   $('.kibr-site').textContent = t('Open KIUltimate.com');
   $('.kibr-restart').textContent = t('Restart game');
   $('.kibr-close').textContent = t('Close');
   $('.kibr-hint').textContent = t('Controller: D-pad to move, A to press, B to close. Keyboard: Tab to move, Enter to press, Esc to close.');
   $('.kibr-copy').addEventListener('click', () => this.copy());
   $('.kibr-site').addEventListener('click', async () => {
    // a controller press may not count as a click for the browser's pop-up rules: if the window is refused, say where to go
    let w = null; try { w = window.open('', '_blank'); } catch {}
    if (w) { try { w.opener = null; w.location.href = SITE; } catch {} }
    const copied = await this.copy(true);   // the report goes on the clipboard too, ready to paste on the site
    this.status((w ? t('The KI Ultimate site opened in your browser.') : t('Your browser blocked the new window. Go to') + ' ' + SITE.replace(/^https:\/\/|\/$/g, '') + '.') + ' ' + (copied ? t('The report is copied: paste it there.') : t('Copy the report text by hand and paste it there.')));
   });
   $('.kibr-restart').addEventListener('click', () => this.restart());
   $('.kibr-close').addEventListener('click', () => this.hide());
   el.addEventListener('mousedown', e => { if (e.target === el) this.hide(); });
   document.body.append(el);
  }
  // Restart game: for a game that is stuck or misbehaving, reachable from the controller. The first press asks again;
  // the second copies the report (so the notes survive), asks the local server to restart itself (serve.ps1
  // /api/server/restart: a fresh copy in a new window), waits for it, then reloads this page. Without that server
  // (another host, an old copy) it just reloads the page.
  async restart() {
   const btn = this.el.querySelector('.kibr-restart');
   if (this.restarting) return;
   if (!this.restartArmed) {
    this.restartArmed = true; btn.textContent = t('Press again to restart');
    this.status(t('Restarting reloads the game and its local server. Anything not saved, like a match in progress, is lost. The report is copied first.'));
    clearTimeout(this.restartTimer); this.restartTimer = setTimeout(() => { this.restartArmed = false; btn.textContent = t('Restart game'); }, 5000);
    return;
   }
   clearTimeout(this.restartTimer); this.restarting = true; btn.disabled = true;
   await this.copy(true);
   this.status(t('Restarting the game…'));
   const wait = ms => new Promise(res => setTimeout(res, ms));
   let restarted = false;
   try { const r = await fetch('/api/server/restart', { method: 'POST', headers: { 'X-KI-Ultimate': '1' } }); restarted = r.ok && (r.headers.get('content-type') || '').includes('json') && !!(await r.json()).ok; } catch {}
   if (restarted) {   // the old server exits; reload once the new one answers
    await wait(1500);
    for (let i = 0; i < 60; i++) { try { const r = await fetch('version.json?restart=' + Date.now(), { cache: 'no-store' }); if (r.ok || r.status === 404) break; } catch {} await wait(500); }
   }
   location.reload();
  }
  status(text) { this.el.querySelector('.kibr-status').textContent = text; }
  fullText() {
   const notes = this.el.querySelector('.kibr-notes').value.trim();
   return (notes ? 'What happened:\n' + notes + '\n\n' : '') + this.el.querySelector('.kibr-text').value;
  }
  async copy(quiet) {
   const text = this.fullText();
   let ok = false;
   try { await navigator.clipboard.writeText(text); ok = true; } catch {}
   if (!ok) { const ta = Object.assign(document.createElement('textarea'), { value: text }); ta.style.cssText = 'position:fixed;left:-9999px'; document.body.append(ta); ta.select(); try { ok = document.execCommand('copy'); } catch {} ta.remove(); }
   if (!quiet) this.status(ok ? t('Copied. Paste it into your report on the KI Ultimate site.') : t('Could not copy automatically: select the report text and copy it by hand.'));
   return ok;
  }
  async show() {
   if (this.open) return;
   this.open = true; this.waitRelease = true; this.prev = {};
   this.app.bugReportOpen = true;   // the main loop pauses the game while this is set
   if (!this.el) this.build();
   this.el.hidden = false; this.status('');
   this.el.querySelector('.kibr-notes').value = '';
   const text = this.el.querySelector('.kibr-text'); text.value = t('Gathering…');
   this.el.querySelector('.kibr-copy').focus();
   try { text.value = await this.gather(); } catch (e) { text.value = 'KI Ultimate bug report\n(could not gather all details: ' + e.message + ')'; }
  }
  hide() {
   if (!this.open) return;
   this.open = false; this.el.hidden = true; clearTimeout(this.restartTimer); if (this.restartArmed && !this.restarting) { this.restartArmed = false; this.el.querySelector(".kibr-restart").textContent = t("Restart game"); }
   if (this.pads().some(p => p.buttons.some(b => b.pressed || b.value > 0.5))) this.closing = true; else this.app.bugReportOpen = false;
   try { document.activeElement?.blur(); } catch {}
  }
 }
 globalThis.KIBugReport = BugReport;
})();
