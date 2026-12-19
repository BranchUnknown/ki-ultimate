// Replays (chunk 1): every finished offline Local Versus match on the Ultimate engine is recorded and can be watched
// again from The Vault > Replays. The engine is deterministic (online rollback depends on it), so a replay stores
// only the match setup and, for each engine frame, the two controller words the fight screen received and the button
// bits it gave the engine (js/game/native-test.js calls record / frame / finish). Playback rebuilds the same fight
// and feeds those back. The engine's state hash (KINetplayRollback.digest) is stored at the first and last frame, so
// a replay that no longer matches (other game files or settings) says so instead of quietly showing a different fight.
// Kept in IndexedDB on this PC: the newest KEEP finished matches, plus every replay marked keep (★) or imported.
// Watching: pause, frame step, 1/4 to 2x speed, restart. A replay can be saved as a .kireplay file and imported.
(function () {
 'use strict';
 const KEEP = 30, DB = 'kiu-replays', STORE = 'replays', FORMAT = 1;
 // What kind of match a replay is (Watch / Export: Game Mode, left / right). Local VS and Local Tournament are recorded;
 // Online VS is listed but not recorded yet. Add a mode here, return it from modeOf and allow it in recordable.
 const MODES = [['versus', 'Local VS'], ['tournament', 'Local Tournament'], ['online', 'Online VS'], ['ladder', 'Ultimate Ladder'], ['classic', 'Classic Ladders'], ['sparring', 'Sparring']];
 const NOT_YET = { online: 'Online VS matches are not recorded yet', classic: 'Classic Ladder matches are not recorded yet' };
 const modeName = id => (MODES.find(m => m[0] === id) || MODES[0])[1];
 // sparring: a match started from the Training dojo (Mode · Match); ladder: an Ultimate Ladder fight (any rung, Survival too)
 const modeOf = s => s.ladderMatch ? 'ladder' : s.app.mode === 'training' ? 'sparring' : s.app.tournament?.live ? 'tournament' : 'versus';
 const digest = w => { try { return KINetplayRollback.digest(w); } catch { return null; } };

 // ---- storage ----
 function open() {
  return new Promise((resolve, reject) => {
   const r = indexedDB.open(DB, 2);
   // v2: date and keep indexes, so the cleanup after each match finds what to remove without loading any replay's
   // frames. keep is stored as 1 or left out (a key index skips records without it); v1 stored true / false.
   r.onupgradeneeded = e => {
    const store = e.oldVersion < 1 ? r.result.createObjectStore(STORE, { keyPath: 'id' }) : r.transaction.objectStore(STORE);
    if (!store.indexNames.contains('date')) store.createIndex('date', 'date');
    if (!store.indexNames.contains('keep')) store.createIndex('keep', 'keep');
    if (e.oldVersion >= 1) store.openCursor().onsuccess = ev => { const c = ev.target.result; if (!c) return; const v = c.value;
     if (v.keep !== 1 && 'keep' in v) { if (v.keep) v.keep = 1; else delete v.keep; c.update(v); } c.continue(); };
   };
   r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
 }
 async function run(mode, work) {
  const db = await open();
  try {
   return await new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode), store = t.objectStore(STORE); let out;
    const req = work(store); if (req) req.onsuccess = () => { out = req.result; };
    t.oncomplete = () => resolve(out); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error);
   });
  } finally { db.close(); }
 }
 const list = async () => ((await run('readonly', s => s.getAll())) || []).sort((a, b) => b.date - a.date);
 const remove = id => run('readwrite', s => s.delete(id));
 async function save(replay) {
  await run('readwrite', s => s.put(replay));
  // drop the unsaved replays past the newest KEEP. Only ids are read (the saved ones from the keep index, the rest
  // newest first from the date index), so no replay's frames are loaded.
  await run('readwrite', s => {
   const saved = s.index('keep').getAllKeys();
   saved.onsuccess = () => {
    const keep = new Set(saved.result); let kept = 0; const req = s.index('date').openKeyCursor(null, 'prev');
    req.onsuccess = () => { const c = req.result; if (!c) return; if (!keep.has(c.primaryKey) && ++kept > KEEP) s.delete(c.primaryKey); c.continue(); };
   };
  });
 }

 // ---- recording (called by the fight screen) ----
 const recordable = s => !s.replay && !s.netplay && !!globalThis.KINetplayRollback && (s.ladderMatch || s.app.mode === 'training' || s.app.mode === 'versus' && s.app.versusEngine !== 'classic');
 function setupOf(s) {
  const pick = s.pick.map(p => {
   const o = {};
   for (const [k, v] of Object.entries(p)) {
    if (k === 'char') { o.char = v?.id; continue; }
    if (v === undefined || typeof v === 'function') continue;
    try { o[k] = JSON.parse(JSON.stringify(v)); } catch {}
   }
   return o;
  });
  let modifiers = {}; try { modifiers = JSON.parse(JSON.stringify(s.world.options.modifiers || {})); } catch {}
  return {
   // Sparring: the stage in use (the dojo's own default, or one picked from its pause menu), not the pick's
   // the engine's starting random seed (js/game/native-test.js matchSeed): playback needs it to rebuild the same fight
   seed: s.world.initialSeed >>> 0,
   mode: modeOf(s), pick, nativeStage: (modeOf(s) === 'sparring' ? s.stageId || s.pick.nativeStage : s.pick.nativeStage) ?? null, stageName: s.stage?.definition?.name || s.stageId || null,
   names: s.pick.map(p => p.char?.name || p.char?.id || '?'),
   modifiers, blitz: (s.blitzCodes || []).map(c => c.id),
   flags: { airCaptures: !!s.app.airCaptures, zeroHealthCombos: !!s.app.zeroHealthCombos, balancedDanger: s.app.balancedDanger !== false, ki2SlowMo: s.app.ki2SlowMo !== false, ringOuts: s.app.ringOuts !== false, cpuDifficulty: s.app.cpuDifficulty },
   // Survival: the health and bar carried over from the last fight (ultimate-ladder.js carryHealth), put back on playback
   carry: (() => { const run = s.ladderMatch && s.app.ladderRun; return run?.survival && run.health ? { bar: run.health.bar | 0, hp: run.health.hp | 0 } : null; })(),
   projectilePass: (() => { try { return localStorage.getItem('kiu.projectilePass') === '1'; } catch { return false; } })(),
  };
 }
 // one engine frame about to run: pads (the screen's two controller words), held (the engine's button bits), flags
 // (1 = the winner skipped the finisher hold this frame)
 function record(s, pads, held, flags, comboOpeners) {
  if (!recordable(s)) return;
  const w = s.world; if (w.training) return;
  let r = s.replayRecording;
  if (r && w.t < r.lastT) r = s.replayRecording = null;   // the match was restarted (rematch / restart): start over
  if (!r) { if (w.t !== 0) return; r = s.replayRecording = { setup: setupOf(s), startHash: digest(w), frames: [], count: 0, lastT: 0, last: null, checks: {} }; }
  if (r.count % 600 === 0) r.checks[r.count] = digest(w);   // a checkpoint every 10 s: where a replay that drifts first differs
  const k = [pads[0] >>> 0, pads[1] >>> 0, held[0] | 0, held[1] | 0, flags | 0], l = r.last;
  if (comboOpeners) k.push(comboOpeners);
  if (!comboOpeners && l?.length === 6 && l[1] === k[0] && l[2] === k[1] && l[3] === k[2] && l[4] === k[3] && l[5] === k[4]) l[0]++;
  else { r.last = [1, ...k]; r.frames.push(r.last); }
  r.count++; r.lastT = w.t;
 }
 // after the last engine frame of the match (its result is ready): store it
 function finish(s) {
  const r = s.replayRecording; if (!r || r.done) return; r.done = true; s.replayRecording = null;
  const w = s.world;
  r.lastT = Infinity;
  const endHash = digest(w), result = { winner: w.match.winner ?? null, reason: w.match.reason || null };   // now: the game keeps running during the await below
  (async () => {
   let version = null; try { version = (await (await fetch('version.json', { cache: 'no-store' })).json()).version; } catch {}
   const replay = { format: FORMAT, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), date: Date.now(), version,
    setup: r.setup, frames: r.frames, count: r.count, startHash: r.startHash, endHash, result, checks: r.checks };
   await save(replay);
  })().catch(e => console.warn('Replay not saved:', e?.message || e));
 }

 // ---- playback ----
 // Controls while watching (pad names as on an Xbox pad; keyboard: the same roles from Controls):
 //   A pause / resume · Right (paused) one frame · Up / Down speed (1/4, 1/2, 1, 2x) · Y watch from the start
 //   B, Start, Back or Esc leave
 const SPEEDS = [0.25, 0.5, 1, 2];
 class Player {
  constructor(replay) { this.r = replay; this.k = 0; this.run = 0; this.i = 0; this.ended = false; this.checked = false; this.prevLive = 0; this.paused = false; this.speedIndex = 2; }
  get speed() { return SPEEDS[this.speedIndex]; }
  peek() { const f = this.r.frames[this.k]; return f ? { pads: [f[1], f[2]], held: [f[3], f[4]], flags: f[5], comboOpeners: f[6] } : null; }
  advance() { if (++this.run >= this.r.frames[this.k][0]) { this.k++; this.run = 0; } this.i++; }
 }
 const t = s => globalThis.KILang?.t ? KILang.t(s) : s;
 function clock(frames) { const secs = Math.floor(frames / 60); return Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0'); }
 function paintTag(s) {
  const p = s.replay, tag = s.replayTag; if (!tag) return;
  const state = p.paused ? t('PAUSED') : p.speed === 1 ? t('REPLAY') : t('REPLAY') + ' ' + (p.speed < 1 ? '1/' + (1 / p.speed) : p.speed) + 'x';
  const text = state + ' · ' + clock(p.i) + ' / ' + clock(p.r.count);
  if (tag.firstChild?.textContent !== text) tag.firstChild.textContent = text;
 }
 // the fight screen's step while a replay plays: returns the recorded frame to use, or null (hold this step)
 function frame(s, livePads) {
  const p = s.replay, B = KIInput.BTN, live = (livePads[0] | livePads[1]) >>> 0, now = live & ~p.prevLive; p.prevLive = live;
  if (p.ended) {
   if (now & B.X) { const again = s.replayAgain; s.replayExit = s.replayAgain = null; again?.(); }
   else if (s.replayExit && (now & (B.Start | B.Select | B.A | B.B))) { const exit = s.replayExit; s.replayExit = s.replayAgain = null; exit(); }
   return null;
  }
  if (now & (B.Start | B.Select | B.A)) { end(s, 'left'); return null; }
  if (now & B.X) { restart(s); return null; }
  if (now & B.B) p.paused = !p.paused;
  if (now & B.Up) p.speedIndex = Math.min(SPEEDS.length - 1, p.speedIndex + 1);
  if (now & B.Down) p.speedIndex = Math.max(0, p.speedIndex - 1);
  const go = !p.paused || !!(now & B.Right);
  paintTag(s);
  if (!go) return null;
  if (!p.checked) { p.checked = true; p.startOk = !p.r.startHash || digest(s.world) === p.r.startHash; }
  const want = p.r.checks?.[p.i]; if (want && p.drift === undefined && digest(s.world) !== want) p.drift = p.i;
  const f = p.peek();
  if (!f) { end(s, 'finished'); return null; }
  return f;
 }
 function end(s, why) {
  const p = s.replay; if (!p || p.ended) return; p.ended = true;
  const ok = why === 'finished' ? (!p.r.endHash || digest(s.world) === p.r.endHash) && p.startOk && p.drift === undefined : null;
  if (ok === false) console.warn('Replay differs from its recording' + (p.drift !== undefined ? ' from about frame ' + p.drift : p.startOk ? ' near the end' : ' from the start'));
  s.replayTag?.remove(); s.replayTag = null;
  overlay(s, why === 'left' ? null : ok);
 }
 function overlay(s, ok) {
  const leave = () => back(s.app, s.replay?.restore);
  if (ok === null) { leave(); return; }
  const el = document.createElement('div'); el.className = 'kirp-done';
  el.innerHTML = '<b></b><span></span><small></small>';
  el.querySelector('b').textContent = t('Replay finished');
  el.querySelector('span').textContent = ok ? t('It played back exactly as recorded.') : t('This replay did not play back the same: it was recorded with different game files or settings.');
  el.querySelector('small').textContent = t('Y: watch again · A, B or Start: back to Replays');
  s.root.appendChild(el);
  s.replayExit = () => { el.remove(); leave(); };
  s.replayAgain = () => { el.remove(); restart(s); };
 }
 function restart(s) {
  const p = s.replay, app = s.app; if (!p) return; p.ended = true; p.restore?.();
  try { s.leave?.(); s.releaseTextures?.(); } catch {}
  try { play(app, p.r); } catch { back(app, null); }
 }
 function back(app, restore) { restore?.(); app.toMainMenu(); try { browse(app.screen, 'watch'); } catch {} }

 // start watching a stored replay
 function play(app, replay) {
  const missing = [], pick = replay.setup.pick.map(p => { const char = KIRoster.cast.find(c => c.id === p.char); if (!char) missing.push(p.char); return { ...p, char }; });
  if (missing.length) throw Error(t('This replay needs fighters that are not installed:') + ' ' + missing.join(', '));
  pick.nativeStage = replay.setup.nativeStage; pick.replay = true; pick.seed = replay.setup.seed;
  // the recording's gameplay settings, for this replay only
  const f = replay.setup.flags || {}, saved = { airCaptures: app.airCaptures, zeroHealthCombos: app.zeroHealthCombos, balancedDanger: app.balancedDanger, ki2SlowMo: app.ki2SlowMo, ringOuts: app.ringOuts, cpuDifficulty: app.cpuDifficulty, mode: app.mode, versusEngine: app.versusEngine, nativeTesting: app.nativeTesting, classicGame: app.classicGame };
  let pass = null; try { pass = localStorage.getItem('kiu.projectilePass'); } catch {}
  const restore = () => { Object.assign(app, saved); try { if (pass === null) localStorage.removeItem('kiu.projectilePass'); else localStorage.setItem('kiu.projectilePass', pass); } catch {} };
  Object.assign(app, { airCaptures: f.airCaptures, zeroHealthCombos: !!f.zeroHealthCombos, balancedDanger: f.balancedDanger, ki2SlowMo: f.ki2SlowMo, ringOuts: f.ringOuts, cpuDifficulty: f.cpuDifficulty, mode: 'versus', versusEngine: 'ultimate', nativeTesting: true, classicGame: null });
  try { if (replay.setup.projectilePass) localStorage.setItem('kiu.projectilePass', '1'); else localStorage.removeItem('kiu.projectilePass'); } catch {}
  app.sfxStop?.(); app.menuMusic = 0;
  const screen = app.screen = new KINativeTest(app, pick);
  const player = new Player(replay); player.restore = restore;
  screen.ready.then(() => {
   if (app.screen !== screen || screen.loadError) { restore(); return; }
   screen.world.options.modifiers = JSON.parse(JSON.stringify(replay.setup.modifiers || {}));
   screen.blitzCodes = (globalThis.KIBlitz?.CODES || []).filter(c => replay.setup.blitz?.includes(c.id));
   screen.replay = player;
   screen.menuInput = true;   // the controls read the standard menu layout (pad A / B / Y), whatever fight layout is set
   screen.playMatch();
   const carry = replay.setup.carry, a = screen.actors?.[0]; if (carry && a) { a.write(0x8F, 1, carry.bar); a.write(0x54, 2, carry.hp); }
   const tag = screen.replayTag = document.createElement('div'); tag.className = 'kirp-tag';
   tag.innerHTML = '<b></b><small></small>';
   tag.querySelector('small').textContent = t('A pause · ► frame (paused) · ▲▼ speed · Y restart · B leave');
   screen.root.appendChild(tag); paintTag(screen);
  });
 }

 // ---- .kireplay files (export / import) ----
 // A replay file is the stored replay as gzip-compressed JSON. Imported files are checked field by field (they come
 // from other people) and kept (never pruned); names shown in the list always come from this PC's roster.
 async function exportFile(r) {
  const n = names(r), date = new Date(r.date).toISOString().slice(0, 10);
  const name = ('KI-Ultimate-replay-' + n[0] + '-vs-' + n[1] + '-' + date).replace(/[^\w.-]+/g, '-') + '.kireplay';
  const { keep, imported, ...data } = r;
  let blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  if (globalThis.CompressionStream) blob = await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  KICommunity.download(name, blob);
  return name;
 }
 const HEX = /^[0-9a-f]{8}$/, ID = /^[\w:.-]{1,64}$/, BAD = new Set(['__proto__', 'constructor', 'prototype']);
 function plain(v, depth = 0) {   // JSON values only, small, no prototype keys
  if (v === null || typeof v === 'boolean' || typeof v === 'string' && v.length <= 200 || typeof v === 'number' && Number.isFinite(v)) return v;
  if (depth > 3) return undefined;
  if (Array.isArray(v)) return v.length <= 64 ? v.map(x => plain(x, depth + 1)).filter(x => x !== undefined) : undefined;
  if (typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) { if (BAD.has(k) || k.length > 40) continue; const y = plain(x, depth + 1); if (y !== undefined) o[k] = y; } return o; }
  return undefined;
 }
 function validate(o) {
  const fail = why => { throw Error(t('Not a KI Ultimate replay file') + ' (' + why + ').'); };
  if (!o || typeof o !== 'object' || o.format !== FORMAT) fail('format');
  if (!Array.isArray(o.frames) || !o.frames.length || o.frames.length > 500000) fail('frames');
  let count = 0;
  const frames = o.frames.map(f => {
   if (!Array.isArray(f) || (f.length !== 6 && f.length !== 7) || !f.slice(0, 6).every(x => Number.isInteger(x) && x >= 0 && x <= 0xFFFFFFFF) || f[0] < 1) fail('frame data');
   if (f.length === 7 && (f[0] !== 1 || !Array.isArray(f[6]) || f[6].length !== 2 || !f[6].every(words =>
    words === null || Array.isArray(words) && words.length > 0 && words.length <= 256 &&
    words.every(word => Number.isInteger(word) && word >= 0 && word <= 1023)))) fail('combo opener');
   count += f[0]; return f.slice();
  });
  if (count > 60 * 60 * 30) fail('too long');
  const s = o.setup || {};
  if (!Array.isArray(s.pick) || s.pick.length !== 2 || !s.pick.every(p => p && ID.test(p.char))) fail('fighters');
  const pick = s.pick.map(p => { const q = plain(p) || {}; q.char = p.char; return q; });
  const nativeStage = typeof s.nativeStage === 'string' && ID.test(s.nativeStage) || Number.isInteger(s.nativeStage) ? s.nativeStage : null;
  const modifiers = {}; for (const [k, v] of Object.entries(s.modifiers || {})) if (/^\w{1,40}$/.test(k) && !BAD.has(k) && ['boolean', 'number', 'string'].includes(typeof v)) modifiers[k] = v;
  const fl = s.flags || {};
  const checks = {}; for (const [k, v] of Object.entries(o.checks || {})) if (/^\d+$/.test(k) && HEX.test(v)) checks[k] = v;
  const win = o.result?.winner;
  return { format: FORMAT, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), date: Number.isFinite(o.date) ? o.date : Date.now(),
   version: typeof o.version === 'string' ? o.version.slice(0, 24) : null, frames, count,
   setup: { seed: Number.isInteger(s.seed) && s.seed >= 0 && s.seed <= 0xFFFFFFFF ? s.seed : undefined, mode: MODES.some(m => m[0] === s.mode) ? s.mode : 'versus', pick, nativeStage, stageName: typeof s.stageName === 'string' ? s.stageName.slice(0, 80) : null, modifiers,
    blitz: Array.isArray(s.blitz) ? s.blitz.filter(x => typeof x === 'string' && ID.test(x)).slice(0, 8) : [],
    flags: { airCaptures: !!fl.airCaptures, zeroHealthCombos: !!fl.zeroHealthCombos, balancedDanger: fl.balancedDanger !== false, ki2SlowMo: fl.ki2SlowMo !== false, ringOuts: fl.ringOuts !== false, cpuDifficulty: Number.isInteger(fl.cpuDifficulty) ? fl.cpuDifficulty : undefined },
    projectilePass: !!s.projectilePass, carry: s.carry && Number.isInteger(s.carry.bar) && Number.isInteger(s.carry.hp) ? { bar: s.carry.bar & 0xFF, hp: s.carry.hp & 0xFFFF } : null },
   startHash: HEX.test(o.startHash) ? o.startHash : null, endHash: HEX.test(o.endHash) ? o.endHash : null, checks,
   result: { winner: win === 0 || win === 1 ? win : null, reason: typeof o.result?.reason === 'string' ? o.result.reason.slice(0, 24) : null },
   keep: 1, imported: true };
 }
 async function importFile(file) {
  if (!file || file.size > 8 * 1024 * 1024) throw Error(t('That file is too large to be a replay.'));
  let bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
   if (!globalThis.DecompressionStream) throw Error(t('This browser cannot open compressed replay files.'));
   bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
   if (bytes.length > 64 * 1024 * 1024) throw Error(t('That file is too large to be a replay.'));
  }
  let data; try { data = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw Error(t('Not a KI Ultimate replay file') + '.'); }
  const replay = validate(data);
  await save(replay);
  return replay;
 }
 function pickFile() {
  return new Promise(resolve => {
   const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.kireplay,application/json,application/gzip' });
   input.style.display = 'none'; document.body.append(input);
   input.addEventListener('change', () => { resolve(input.files?.[0] || null); input.remove(); }, { once: true });
   input.addEventListener('cancel', () => { resolve(null); input.remove(); }, { once: true });
   input.click();
  });
 }

 // ---- the Replays list (The Vault > Replays) ----
 function names(r) { return (r.setup.pick || []).map((p, i) => KIRoster.cast.find(c => c.id === p.char)?.name || r.setup.names?.[i] || p.char || '?').map(x => String(x).slice(0, 40)); }
 function when(time) { const d = new Date(time); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); }
 function describe(r) {
  const n = names(r), win = r.result?.winner;
  return t(modeName(r.setup.mode)) + ' · ' + (r.setup.stageName ? r.setup.stageName + ' · ' : '') + (win === 0 || win === 1 ? t('Winner') + ': ' + t('Player') + ' ' + (win + 1) + ' (' + n[win] + ')' : t('No winner')) + ' · ' + clock(r.count || 0)
   + (r.version ? ' · ' + t('recorded on') + ' ' + r.version : '') + (r.imported ? ' · ' + t('imported') : '');
 }
 // Replays (The Vault): Export / Import / Watch. Watch and Export browse the same way: Game Mode (left / right),
 // Saved Only / All (left / right), then 3 replays a page, newest first (All: the newest 30; Saved Only: every saved one).
 const view = { mode: 'versus', saved: false, page: 0 };   // kept while a replay plays, so leaving it returns here
 const PER_PAGE = 3, SHOWN = 30;   // SHOWN and KEEP: the Replays note says 30 (one sentence, for translation)
 // pager: { page, pages, turn(d) } puts the replay pages on the box's own LT ▲ n / m ▼ RT pager
 function show(mm, title, items, info, at, onCancel, pager) {
  mm.menu?.close();
  const menu = mm.menu = new KIMenu(mm.root, title, items, { onCancel, cls: 'versus-menu replays-menu' + (pager ? ' replays-browser' : ''), subtitle: info, page: pager ? 6 : undefined, marquee: true });   // long rows: one line, the highlighted one scrolls
  if (pager && menu.pager) {
   const reveal = menu.reveal.bind(menu);
   menu.turnPage = d => pager.turn(d);
   menu.reveal = () => { reveal(); menu.pager.hidden = pager.pages < 2; menu.previousPage.disabled = menu.nextPage.disabled = false; menu.pageStatus.data = (pager.page + 1) + ' / ' + pager.pages; };
  }
  menu.i = Math.max(0, Math.min(at, items.length - 1)); menu.paint();
 }
 function menu(mm, selection = 2, note) {
  mm.section = 'vault';
  const leave = () => mm.bonus(2);
  show(mm, 'REPLAYS', [
   { label: t('Export'), info: t('Save a replay as a .kireplay file in your Downloads folder, to share or keep.'), act: () => browse(mm, 'export') },
   { label: t('Import'), info: t('Open a .kireplay file someone shared. Imported replays are saved until you delete them.'), act: async () => {
    const file = await pickFile(); if (!file) return;
    try { const r = await importFile(file); view.mode = r.setup.mode; view.saved = false; view.page = 0; browse(mm, 'watch', 3, t('Imported') + ': ' + names(r).join(' vs ')); }
    catch (e) { menu(mm, 1, e.message); }
   } },
   { label: t('Watch'), info: t('Watch your recorded matches again, by game mode.'), act: () => browse(mm, 'watch') },
   { label: t('Back'), act: leave },
  ], note || t('The newest 30 matches are kept, plus every saved (★) replay.'), selection, leave);
 }
 async function browse(mm, purpose, selection = 1, note, cache) {
  mm.section = 'vault';
  let all; try { all = cache || await list(); } catch (e) { menu(mm, 2, t('Replays are not available:') + ' ' + (e?.message || e)); return; }
  if (mm.app.screen !== mm) return;
  const back = () => menu(mm, purpose === 'export' ? 0 : 2);
  const pool = all.filter(r => (MODES.some(m => m[0] === r.setup.mode) ? r.setup.mode : 'versus') === view.mode && (!view.saved || r.keep));
  const shown = view.saved ? pool : pool.slice(0, SHOWN), pages = Math.max(1, Math.ceil(shown.length / PER_PAGE));
  view.page = Math.max(0, Math.min(view.page, pages - 1));
  const again = (k, text) => browse(mm, purpose, k, text, all);
  const cycleMode = d => { const i = MODES.findIndex(m => m[0] === view.mode); view.mode = MODES[(i + d + MODES.length) % MODES.length][0]; view.page = 0; again(1); };
  const flipSaved = () => { view.saved = !view.saved; view.page = 0; again(2); };
  const items = [
   { label: t('Game Mode:'), cls: 'mi-head', skip: true },
   { label: '< ' + t(modeName(view.mode)) + ' >', cls: 'mi-sub', info: t('Left / right: which kind of match.'), adjust: cycleMode, act: () => cycleMode(1) },
   { label: '< ' + (view.saved ? t('Saved Only') : t('All')) + ' >', cls: 'mi-sub', info: t('Left / right: every replay, or only the ones you saved (★).'), adjust: flipSaved, act: flipSaved },
  ];
  const slice = shown.slice(view.page * PER_PAGE, view.page * PER_PAGE + PER_PAGE);
  const turn = d => { if (pages < 2) return; const row = mm.menu.i; view.page = (view.page + d + pages) % pages; again(row); };
  for (const r of slice) {
   const row = items.length;
   items.push({ label: (r.keep ? '★ ' : '') + names(r).join(' vs ') + ' · ' + when(r.date), info: describe(r) + (pages > 1 ? ' · ' + t('Left / right or LT / RT: more replays.') : ''), adjust: turn,
    act: purpose === 'export'
     ? async () => { try { again(row, t('Saved to Downloads:') + ' ' + await exportFile(r)); } catch (e) { again(row, e.message); } }
     : () => options(mm, r, row) });
  }
  if (!slice.length) items.push({ label: NOT_YET[view.mode] ? t(NOT_YET[view.mode]) : view.saved ? t('No saved replays here') : t('No replays yet'), disabled: true,
   info: view.saved ? t('Open a replay in Watch and choose Save to keep it here.') : t('Finished matches in this mode are recorded here automatically.') });
  items.push({ label: t('Back'), act: back });
  show(mm, purpose === 'export' ? 'EXPORT REPLAY' : 'WATCH REPLAYS', items, note || (purpose === 'export' ? t('Choose a replay to save as a .kireplay file.') : t('Choose a replay to watch.')), selection, back, { page: view.page, pages, turn });
 }
 // one replay's page (from Watch): watch, save (★), save as a file, delete
 function options(mm, r, row) {
  const title = names(r).join(' vs '), back = () => browse(mm, 'watch', row);
  const page = (k = 0, info = describe(r)) => show(mm, title.toUpperCase(), [
   { label: t('Watch'), act: () => { try { play(mm.app, r); } catch (e) { page(0, e.message); } } },
   { label: () => (r.keep ? '★ ' + t('Saved') + ' · ' + t('On') : t('Save') + ' · ' + t('Off')), info: t('A saved replay is never removed to make room for new ones, and shows under Saved Only.'), act: async () => { if (r.keep) delete r.keep; else r.keep = 1; await run('readwrite', s => s.put(r)); mm.menu.paint(); } },
   { label: t('Export as file (.kireplay)'), info: t('Saves this replay to your Downloads folder, to share or keep.'), act: async () => { try { page(2, t('Saved to Downloads:') + ' ' + await exportFile(r)); } catch (e) { page(2, e.message); } } },
   { label: t('Delete'), act: () => show(mm, t('DELETE THIS REPLAY?'), [
    { label: t('No, keep it'), act: () => page(3) },
    { label: t('Yes, delete it'), act: async () => { await remove(r.id); browse(mm, 'watch', Math.max(3, row - 1)); } },
   ], title, 0, () => page(3)) },
   { label: t('Back'), act: back },
  ], info, k, back);
  page();
 }

 const css = document.createElement('style');
 css.textContent = `.kirp-tag{position:absolute;left:50%;top:13%;transform:translateX(-50%);z-index:40;display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 22px;border:3px solid #ffd34d;border-radius:6px;background:rgba(10,6,24,.72);color:#ffd34d;font:700 34px system-ui,Segoe UI,sans-serif;letter-spacing:.08em;pointer-events:none;white-space:nowrap}
 .main-menu .replays-browser .mi.mi-sub{height:auto;min-height:0;padding-top:1px;padding-bottom:1px;margin-top:-4px;font-size:21px;line-height:1.15}
 .kirp-tag small{font:600 20px system-ui,Segoe UI,sans-serif;letter-spacing:.02em;color:#e8dcff}
 .kirp-done{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:50;display:flex;flex-direction:column;gap:14px;align-items:center;max-width:70%;padding:30px 40px;border:3px solid #7d5cff;border-radius:8px;background:rgba(14,9,32,.92);color:#eee;font:26px system-ui,Segoe UI,sans-serif;text-align:center}
 .kirp-done b{font-size:44px;letter-spacing:.06em;text-transform:uppercase;color:#fff}.kirp-done small{font-size:22px;color:#a99fd0}`;
 document.head.appendChild(css);

 globalThis.KIReplays = { record, finish, frame, play, menu, list, remove, KEEP, leave: s => end(s, 'left'), exportFile, importFile, validate, SPEEDS };
})();
