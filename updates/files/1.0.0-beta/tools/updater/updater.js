#!/usr/bin/env node
'use strict';
// KI Ultimate updater (docs/packaging/UPDATES.md). A separate process: the game only asks the local server, which
// starts this program; this program is the only thing that changes installed files.
//
//   node tools/updater/updater.js check     [--channel stable|beta] [--json]
//   node tools/updater/updater.js download  [--channel ...]                       stage + verify the update's files
//   node tools/updater/updater.js apply     [--wait-pid N] [--restart PORT]       install the staged update (transaction)
//   node tools/updater/updater.js install   [--channel ...] [--restart PORT]      download, then apply
//   node tools/updater/updater.js repair    [--offline] [--wait-pid N] [--restart PORT]   restore missing / corrupt official files
//   node tools/updater/updater.js rollback  [--wait-pid N] [--restart PORT]       undo the last installed update
//   --restart-with node restarts tools/dev-server.js instead of serve.ps1
//   node tools/updater/updater.js recover                                         undo an interrupted install (server start)
//   node tools/updater/updater.js status    [--json]
// Common: --root <game folder> (default: this installation), --manifest <url or file> (instead of the channel URL),
//         --allow-downgrade, --adopt (manage an installation that has no installed manifest yet).
//
// Guarantees: manifests must carry a valid Ed25519 signature from a trusted key; every file is checked against its
// size and SHA-256 before it is installed; files are swapped under a journal with backups, so a failure or a power cut
// is rolled back (recover) and never leaves a half-updated game; only files listed in the installed manifest are ever
// replaced or removed (saves, settings, mods, custom content, extracted game data are never touched). No data about
// the player is sent: requests carry no identifiers, cookies or query strings.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), {spawn} = require('node:child_process');
const K = require('../kipak/kipak'), semver = require('../kipak/semver'), signing = require('../release/signing');

const UPDATER_VERSION = '1.0.0';
const PROTECTED = [/^mods(\/|$)/i, /^\.update(\/|$)/i, /^Custom Characters and Stages\//i, /^ultracombo-path\.txt$/i, /^runtime\//i, /(^|\/)\.git(\/|$)/i];
const MAX_MANIFEST = 16 * 1048576;

const argv = process.argv.slice(2), cmd = argv[0], flags = {};
for (let i = 1; i < argv.length; i++) if (argv[i].startsWith('--')) { const k = argv[i].slice(2); flags[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; }
const root = path.resolve(flags.root || path.join(__dirname, '../..'));
const state = path.join(root, '.update');
const P = (...p) => path.join(root, ...p);
class UpdateError extends Error { constructor(m, code) { super(m); this.code = code || 'failed'; } }
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
function writeJsonAtomic(file, v) { fs.mkdirSync(path.dirname(file), {recursive: true}); const t = file + '.tmp'; const fd = fs.openSync(t, 'w'); fs.writeSync(fd, JSON.stringify(v, null, 1)); fs.fsyncSync(fd); fs.closeSync(fd); fs.renameSync(t, file); }
function status(s) {
  const cur = readJson(path.join(state, 'status.json'), {});
  // --op-id: the run the game's server started; the game matches results to its own request by it
  const next = {...cur, ...s, ...(typeof flags['op-id'] === 'string' && /^[0-9a-f]{8,32}$/.test(flags['op-id']) ? {opId: flags['op-id'], op: cmd} : {}), updatedAt: new Date().toISOString()};
  try { writeJsonAtomic(path.join(state, 'status.json'), next); } catch {}
  if (flags.json && s.state) console.log(JSON.stringify({event: 'status', ...s}));
}
const config = () => readJson(path.join(__dirname, 'update-config.json'), {});
function trustedKeys() {
  const allowDev = process.env.KI_UPDATER_ALLOW_DEV_KEYS === '1';
  return (config().trustedKeys || []).filter(k => k && k.alg === 'ed25519' && typeof k.key === 'string' && (!k.dev || allowDev));
}
/** The installed manifest, only when its signature verifies and its paths are valid (it is just a file on disk: a
 *  manifest that does not verify is never used to decide what to download, replace or remove). */
function installedSigned() {
  const envelope = readJson(P('packages', 'installed-manifest.json'), null);
  if (!envelope?.signed) return {envelope, signed: null, error: envelope ? 'not signed' : null};
  try { signing.verifyEnvelope(envelope, trustedKeys()); return {envelope, signed: validateSigned(envelope.signed, null, {installed: true}), error: null}; }
  catch (e) { return {envelope, signed: null, error: e.message}; }
}
function installed() {
  const version = readJson(P('version.json'), null), inst = installedSigned();
  const files = new Map((inst.signed?.files || []).map(f => [f.path, f]));
  return {version: version?.version || null, channel: version?.channel || 'stable', build: version?.build || null, online: version?.online || null,
    manifest: inst.signed, files, folded: new Set([...files.keys()].map(p => p.toLowerCase())), managed: !!inst.envelope, trusted: !!inst.signed, untrustedReason: inst.error};
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// One updater at a time per installation: .update/lock holds the owner's process id (a dead owner's lock is taken over).
let lockHeld = false;
async function acquireLock(waitMs = 0) {
  if (lockHeld) return;
  assertNoLinks(state);
  fs.mkdirSync(state, {recursive: true});
  const lockFile = path.join(state, 'lock'), t = Date.now();
  for (;;) {
    try {
      const fd = fs.openSync(lockFile, 'wx'); fs.writeSync(fd, JSON.stringify({pid: process.pid, cmd})); fs.closeSync(fd);
      lockHeld = true; process.on('exit', () => { try { if (readJson(lockFile, {}).pid === process.pid) fs.unlinkSync(lockFile); } catch {} });
      return;
    } catch (e) { if (e.code !== 'EEXIST') throw e; }
    let holder = readJson(lockFile, null), age = Infinity; try { age = Date.now() - fs.statSync(lockFile).mtimeMs; } catch {}
    if ((holder && !alive(holder.pid)) || (!holder && age > 5000)) { try { fs.unlinkSync(lockFile); } catch {} continue; }
    if (Date.now() - t >= waitMs) throw new UpdateError('Another update operation is already running' + (holder ? ' (process ' + holder.pid + ')' : '') + '.', 'busy');
    await sleep(500);
  }
}
/** Refuses a path that runs through a symbolic link or junction below the game folder (a write could land anywhere). */
function assertNoLinks(abs) {
  const rel = path.relative(root, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new UpdateError('Refusing a path outside the game folder: ' + abs, 'invalid');
  for (let d = abs; d.length > root.length; d = path.dirname(d)) {
    let st = null; try { st = fs.lstatSync(d); } catch {}
    if (st?.isSymbolicLink()) throw new UpdateError('Refusing to write through a link: ' + path.relative(root, d) + ' (remove the link, then try again)', 'invalid');
  }
}
function isDevCheckout() { return fs.existsSync(P('.git')) && !fs.existsSync(P('version.json')); }

// ---- network ------------------------------------------------------------------------------------------------------
function allowedUrl(u) {
  const url = new URL(u);
  if (url.protocol === 'https:') return url;
  if (url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost') && process.env.KI_UPDATER_ALLOW_LOCAL_HTTP === '1') return url;
  throw new UpdateError('Refusing a non-HTTPS update address: ' + url.origin, 'insecure');
}
/** fetch() following at most 5 redirects, each checked before it is followed (never from HTTPS to plain HTTP). */
async function fetchFollow(u, init) {
  let url = allowedUrl(u);
  for (let hop = 0; ; hop++) {
    const r = await fetch(url, {...init, redirect: 'manual', credentials: 'omit'});
    if (![301, 302, 303, 307, 308].includes(r.status)) return r;
    const loc = r.headers.get('location');
    try { await r.body?.cancel(); } catch {}
    if (!loc || hop >= 5) throw new UpdateError('The update server redirected too often.', 'offline');
    url = allowedUrl(new URL(loc, url).href);
  }
}
async function fetchBytes(u, limit, timeoutMs) {
  if (!/^[a-z]+:\/\//i.test(u)) { const f = path.resolve(u); if (fs.statSync(f).size > limit) throw new UpdateError('Manifest too large', 'invalid'); return fs.readFileSync(f); }   // a local file (offline / tests)
  let r;
  try { r = await fetchFollow(u, {headers: {'User-Agent': 'KI-Ultimate-Updater/' + UPDATER_VERSION, Accept: 'application/json'}, signal: AbortSignal.timeout(timeoutMs)}); }
  catch (e) { if (e instanceof UpdateError) throw e; throw new UpdateError(e.name === 'TimeoutError' ? 'The update server did not answer in time.' : 'Could not reach the update server (' + (e.cause?.code || e.message) + ').', 'offline'); }
  if (!r.ok) throw new UpdateError('The update server answered ' + r.status + '.', 'offline');
  if (+r.headers.get('content-length') > limit) { try { await r.body?.cancel(); } catch {} throw new UpdateError('Manifest too large', 'invalid'); }
  // read with a running limit: a huge or endless body is cut off instead of filling memory
  const parts = []; let n = 0;
  try {
    for await (const chunk of r.body) { n += chunk.length; if (n > limit) throw new UpdateError('Manifest too large', 'invalid'); parts.push(chunk); }
  } catch (e) { if (e instanceof UpdateError) throw e; throw new UpdateError('Could not read the update manifest (' + (e.message || e) + ').', 'offline'); }
  return Buffer.concat(parts.map(c => Buffer.from(c)));
}
/** Download to a file, hashing on the way; resumes a .part file with a Range request when the server allows it. */
async function download(u, dest, expect, onBytes) {
  fs.mkdirSync(path.dirname(dest), {recursive: true});
  const part = dest + '.part';
  if (!/^[a-z]+:\/\//i.test(u)) { fs.copyFileSync(path.resolve(u), part); }
  else {
    let have = 0; try { have = fs.statSync(part).size; } catch {}
    if (have > expect.size) { fs.unlinkSync(part); have = 0; }
    const headers = {'User-Agent': 'KI-Ultimate-Updater/' + UPDATER_VERSION}; if (have) headers.Range = 'bytes=' + have + '-';
    const ctrl = new AbortController(); let idle;
    const bump = () => { clearTimeout(idle); idle = setTimeout(() => ctrl.abort(), config().downloadTimeoutMs || 120000); };
    bump();
    let r;
    try { r = await fetchFollow(u, {headers, signal: ctrl.signal}); }
    catch (e) { clearTimeout(idle); if (e instanceof UpdateError) throw e; throw new UpdateError('Download failed: ' + (e.cause?.code || e.message), 'offline'); }
    if (r.status === 200) have = 0; else if (r.status !== 206) { clearTimeout(idle); throw new UpdateError('Download failed: server answered ' + r.status, 'offline'); }
    const out = fs.createWriteStream(part, {flags: have ? 'a' : 'w'});
    let got = have;
    try {
      for await (const chunk of r.body) {
        bump(); got += chunk.length;
        if (got > expect.size) throw new UpdateError('Download is larger than the manifest says: ' + expect.path, 'corrupt');
        if (!out.write(chunk)) await new Promise(res => out.once('drain', res));
        onBytes?.(chunk.length);
      }
    } catch (e) { clearTimeout(idle); out.destroy(); throw e instanceof UpdateError ? e : new UpdateError('Download interrupted: ' + (e.message || e), 'offline'); }
    clearTimeout(idle);
    await new Promise((res, rej) => out.end(err => err ? rej(err) : res()));
  }
  const st = fs.statSync(part);
  if (st.size !== expect.size || K.fileSha256(part) !== expect.sha256) { fs.unlinkSync(part); throw new UpdateError('Downloaded file failed verification (size or SHA-256): ' + expect.path, 'corrupt'); }
  fs.renameSync(part, dest);
}

// ---- manifest -----------------------------------------------------------------------------------------------------
/** installed: the manifest of this installation (already installed, so its expiry and updater version do not apply). */
function validateSigned(m, channel, {installed = false} = {}) {
  const bad = (why) => { throw new UpdateError('Invalid manifest: ' + why, 'invalid'); };
  if (!m || m.schema !== 1) bad('unknown schema');
  if (m.product !== 'ki-ultimate') bad('wrong product');
  if (channel && m.channel !== channel) bad(`channel is ${m.channel}, expected ${channel}`);
  if (!semver.valid(m.version)) bad('bad version');
  if (!installed && m.expires && m.expires < new Date().toISOString().slice(0, 10)) bad('expired on ' + m.expires + ' (the update server is stale)');
  if (!installed && m.minUpdaterVersion && semver.gt(m.minUpdaterVersion, UPDATER_VERSION)) throw new UpdateError(`This update needs updater ${m.minUpdaterVersion}; this installation has ${UPDATER_VERSION}. Download the full installer instead.`, 'updater-too-old');
  if (m.minDirectUpgradeFrom && !semver.valid(m.minDirectUpgradeFrom)) bad('bad minDirectUpgradeFrom');
  if (!Array.isArray(m.files) || !m.files.length) bad('no files');
  const seen = new Set();
  for (const f of m.files) {
    let p; try { p = K.normalizePath(f.path); } catch { bad('bad path ' + JSON.stringify(f.path)); }
    if (p !== f.path || PROTECTED.some(r => r.test(p))) bad('path not allowed: ' + f.path);
    if (seen.has(p.toLowerCase())) bad('duplicate path ' + p); seen.add(p.toLowerCase());
    if (!/^[0-9a-f]{64}$/.test(f.sha256) || !Number.isSafeInteger(f.size) || f.size < 0) bad('bad hash or size for ' + p);
    if (typeof f.url !== 'string' || !f.url) bad('no URL for ' + p);
    for (const r of f.requires || []) if (!m.files.some(x => x.path === r)) bad(`${p} requires ${r}, which the release does not contain`);
  }
  return m;
}
async function fetchManifest(channel) {
  const cfg = config();
  const src = flags.manifest || cfg.manifestUrls?.[channel];
  if (!src) throw new UpdateError('No update address configured for the ' + channel + ' channel.', 'config');
  const envelope = JSON.parse((await fetchBytes(src, MAX_MANIFEST, cfg.timeoutMs || 10000)).toString('utf8'));
  const key = signing.verifyEnvelope(envelope, trustedKeys());
  return {envelope, signed: validateSigned(envelope.signed, channel), keyid: key.keyid, source: src};
}
function fileUrl(m, f, source) {
  if (/^[a-z]+:\/\//i.test(f.url)) return f.url;
  if (!/^[a-z]+:\/\//i.test(m.baseUrl || '') && source && !/^[a-z]+:\/\//i.test(source)) return path.resolve(path.dirname(source), m.baseUrl || '', decodeURIComponent(f.url));   // local test layout
  return new URL(f.url, m.baseUrl.endsWith('/') ? m.baseUrl : m.baseUrl + '/').href;
}
/** What the update would change: files to fetch (hash differs from the installed record or the file is missing) and remove. */
function plan(signed, inst) {
  const fetchList = [], remove = [];
  for (const f of signed.files) {
    const have = inst.files.get(f.path), exists = fs.existsSync(P(f.path));
    if (!exists || !have || have.sha256 !== f.sha256 || fs.statSync(P(f.path)).size !== f.size) fetchList.push(f);
  }
  const keep = new Set(signed.files.map(f => f.path.toLowerCase()));
  // only files the (verified) installed manifest lists are ever removed
  for (const p of inst.files.keys()) if (!keep.has(p.toLowerCase()) && !PROTECTED.some(r => r.test(p))) remove.push(p);
  return {fetch: fetchList, remove, bytes: fetchList.reduce((a, f) => a + f.size, 0)};
}
function freeBytes(dir) { if (process.env.KI_UPDATER_TEST_FREE_BYTES) return +process.env.KI_UPDATER_TEST_FREE_BYTES; try { const s = fs.statfsSync(dir); return Number(s.bavail) * Number(s.bsize); } catch { return Infinity; } }

// ---- commands -----------------------------------------------------------------------------------------------------
async function check() {
  const inst = installed(), channel = flags.channel || inst.channel;
  status({state: 'checking', channel, message: null});
  try {
    const m = await fetchManifest(channel);
    const current = inst.version || '0.0.0';
    const newer = semver.gt(m.signed.version, current);
    const p = plan(m.signed, inst);
    const result = {ok: true, channel, current: inst.version, managed: inst.managed, latest: m.signed.version, build: m.signed.build, releaseDate: m.signed.releaseDate,
      updateAvailable: newer, directUpgrade: !tooOld(m.signed, inst), changelog: m.signed.changelog, downloadSize: p.bytes, files: p.fetch.length, keyid: m.keyid,
      online: m.signed.online, onlineCompatible: !inst.online || !m.signed.online || inst.online.protocol >= (m.signed.online.minProtocol || 0)};
    status({state: 'idle', lastCheck: result, message: null});
    return result;
  } catch (e) { status({state: 'idle', lastCheck: {ok: false, error: e.message, code: e.code}}); throw e; }
}
const tooOld = (signed, inst) => !!(inst.version && signed.minDirectUpgradeFrom && semver.lt(inst.version, signed.minDirectUpgradeFrom));
async function stage() {
  if (isDevCheckout() && !flags.adopt) throw new UpdateError('This is a development checkout (git): update it with git, not the updater.', 'dev');
  await acquireLock();
  const inst = installed();
  if (!inst.managed && !flags.adopt) throw new UpdateError('This installation has no installed manifest; reinstall with the current installer to enable updates.', 'unmanaged');
  const channel = flags.channel || inst.channel;
  const m = await fetchManifest(channel);
  if (inst.version && !semver.gt(m.signed.version, inst.version) && !flags['allow-downgrade'] && !flags.force) throw new UpdateError(`Already up to date (${inst.version}).`, 'current');
  if (tooOld(m.signed, inst) && !flags.force) throw new UpdateError(`Version ${m.signed.version} cannot be installed over ${inst.version} directly; download the full installer instead.`, 'too-old');
  // only one update is ever staged: anything staged earlier (another version or channel) is dropped, so Install can only
  // install what this download fetched
  const stagingRoot = path.join(state, 'staging');
  for (const v of fs.existsSync(stagingRoot) ? fs.readdirSync(stagingRoot) : []) if (v !== m.signed.version && v !== 'repair') fs.rmSync(path.join(stagingRoot, v), {recursive: true, force: true});
  const dir = path.join(stagingRoot, m.signed.version), objects = path.join(dir, 'objects');
  try { fs.unlinkSync(path.join(dir, 'manifest.json')); } catch {}   // staged again: not ready until verified below
  assertNoLinks(objects); fs.mkdirSync(objects, {recursive: true});
  const p = plan(m.signed, inst);
  const pending = p.fetch.filter(f => { const o = path.join(objects, f.sha256); try { return fs.statSync(o).size !== f.size; } catch { return true; } });
  // room for the downloads now and for the copies Install makes of them later
  const need = pending.reduce((a, f) => a + f.size, 0) + p.bytes + 64 * 1048576;
  if (freeBytes(root) < need) throw new UpdateError(`Not enough disk space: the update needs ${(need / 1048576).toFixed(0)} MB free.`, 'disk-space');
  let done = p.bytes - pending.reduce((a, f) => a + f.size, 0);
  status({state: 'downloading', version: m.signed.version, progress: {bytes: done, totalBytes: p.bytes, files: p.fetch.length - pending.length, totalFiles: p.fetch.length}, message: null});
  let lastReport = 0;
  for (const f of pending) {
    for (let attempt = 1; ; attempt++) {
      try {
        await download(fileUrl(m.signed, f, m.source), path.join(objects, f.sha256), f, (n) => { done += n; if (Date.now() - lastReport > 250) { lastReport = Date.now(); status({progress: {bytes: done, totalBytes: p.bytes, files: p.fetch.length - pending.length, totalFiles: p.fetch.length}}); } });
        break;
      } catch (e) { if (attempt >= 3 || e.code === 'insecure') throw e; await new Promise(r => setTimeout(r, 1000 * attempt)); }
    }
  }
  status({state: 'verifying'});
  for (const f of p.fetch) { const o = path.join(objects, f.sha256); if (fs.statSync(o).size !== f.size || K.fileSha256(o) !== f.sha256) { fs.unlinkSync(o); throw new UpdateError('A staged file failed verification: ' + f.path, 'corrupt'); } }
  writeJsonAtomic(path.join(dir, 'manifest.json'), m.envelope);
  status({state: 'ready', version: m.signed.version, channel: m.signed.channel, progress: {bytes: p.bytes, totalBytes: p.bytes, files: p.fetch.length, totalFiles: p.fetch.length}, message: null});
  return {ok: true, version: m.signed.version, staged: dir, files: p.fetch.length, bytes: p.bytes, remove: p.remove.length};
}
let waited = false;
async function waitPid(pid, ms) {
  const t = Date.now();
  while (Date.now() - t < ms) { if (!alive(pid)) return true; await sleep(250); }
  return false;
}
/** Started by the game's server (--wait-pid): the server holds packages open, so nothing is touched until it has exited. */
async function waitForServer() {
  if (!flags['wait-pid'] || waited) return;
  waited = true; status({state: 'applying', message: 'Waiting for KI Ultimate to close'});
  if (!await waitPid(+flags['wait-pid'], 30000)) throw new UpdateError('KI Ultimate did not close, so nothing was changed. Close it and try again.', 'locked');
}
const RETRY = ['EBUSY', 'EPERM', 'EACCES'];
async function renameRetry(from, to) {
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(path.dirname(to), {recursive: true}); fs.renameSync(from, to); return; }
    catch (e) { if (i >= 40 || !RETRY.includes(e.code)) throw new UpdateError(`Could not replace ${path.relative(root, from)} (${e.code}): close KI Ultimate and any program using its files.`, 'locked'); await sleep(250); }
  }
}
/** The same, synchronous (used while undoing, which must not be interrupted). */
function retrySync(fn) { for (let i = 0; ; i++) { try { return fn(); } catch (e) { if (i >= 40 || !RETRY.includes(e.code)) throw e; sleepSync(250); } } }
// The updater's own files are among those an update replaces. A copy of the running updater is kept in
// .update/bootstrap/ before any file is touched, and both servers run recovery from that copy, so an update interrupted
// while the updater itself was half replaced can still be undone.
const BOOTSTRAP = ['tools/updater/updater.js', 'tools/updater/update-config.json', 'tools/kipak/kipak.js', 'tools/kipak/lz4.js', 'tools/kipak/semver.js', 'tools/release/signing.js'];
function writeBootstrap() {
  const here = path.resolve(__dirname, '../..'), dest = path.join(state, 'bootstrap');
  if (path.resolve(here).startsWith(path.resolve(dest))) return;   // already running from the copy
  for (const f of BOOTSTRAP) { const t = path.join(dest, f); fs.mkdirSync(path.dirname(t), {recursive: true}); fs.copyFileSync(path.join(here, f), t + '.tmp'); fs.renameSync(t + '.tmp', t); }
}
/** Runs a list of operations under a journal; on any error everything done so far is undone. */
async function transaction(kind, ops, extra, verify) {
  await waitForServer();
  writeBootstrap();
  const id = new Date().toISOString().replace(/[:.]/g, '-') + '-' + process.pid, backup = path.join(state, 'backup', id), journalFile = path.join(state, 'journal.json');
  for (const op of ops) { assertNoLinks(P(op.path)); assertNoLinks(path.join(backup, op.path)); }
  const journal = {kind, id, state: 'applying', backup, ops: ops.map(o => ({...o, done: false})), ...extra};
  writeJsonAtomic(journalFile, journal);
  const crash = (point) => { if (process.env.KI_UPDATER_TEST_CRASH_AT === point && journal.ops.filter(o => o.done).length >= +(process.env.KI_UPDATER_TEST_CRASH_AFTER || 0)) process.exit(99); };   // tests: simulated power cut
  try {
    for (const op of journal.ops) {
      const target = P(op.path), tmp = target + '.ki-new-' + id;
      // the new file is copied next to its place first (a fresh name, created exclusively: nothing existing is
      // overwritten), so the old file is missing only between two renames
      if (op.action !== 'remove') { fs.mkdirSync(path.dirname(target), {recursive: true}); fs.copyFileSync(op.from, tmp, fs.constants.COPYFILE_EXCL); }
      if (fs.existsSync(target)) { await renameRetry(target, path.join(backup, op.path)); op.backedUp = true; }
      writeJsonAtomic(journalFile, journal);   // the backup is recorded before the new file goes in
      crash('backup');
      if (op.action !== 'remove') await renameRetry(tmp, target);
      op.done = true; writeJsonAtomic(journalFile, journal);
      if (!process.env.KI_UPDATER_TEST_CRASH_AT && process.env.KI_UPDATER_TEST_CRASH_AFTER && journal.ops.filter(o => o.done).length >= +process.env.KI_UPDATER_TEST_CRASH_AFTER) process.exit(99);
      if (process.env.KI_UPDATER_TEST_FAIL_AFTER && journal.ops.filter(o => o.done).length >= +process.env.KI_UPDATER_TEST_FAIL_AFTER) throw new UpdateError('simulated failure', 'test');
    }
    verify();
  } catch (e) {
    undo(journal);   // throws (keeping the journal and backups) if the old files could not all be put back
    throw e;
  }
  journal.state = 'committed'; writeJsonAtomic(journalFile, journal);
  crash('commit');
  return finalize(journal);
}
/** After a commit: what to keep for "rollback", what to drop. Safe to run again (recover finishes an interrupted one). */
function finalize(journal) {
  const backups = path.join(state, 'backup'), last = path.join(state, 'last-transaction.json');
  const dropBackups = (keep) => { for (const old of fs.existsSync(backups) ? fs.readdirSync(backups) : []) if (old !== keep) fs.rmSync(path.join(backups, old), {recursive: true, force: true}); };
  if (journal.kind === 'update') {
    // player files that were in the way of a newly added official file leave the backup for good
    const displaced = journal.ops.filter(o => o.displaced);
    for (const op of displaced) {
      const from = path.join(journal.backup, op.path), to = path.join(state, 'displaced', journal.to || 'unknown', op.path);
      if (fs.existsSync(from)) { fs.mkdirSync(path.dirname(to), {recursive: true}); fs.rmSync(to, {force: true}); fs.renameSync(from, to); }
    }
    // the rollback record is written before older backups are dropped: a crash in between still leaves a valid one
    writeJsonAtomic(last, {...journal, ops: journal.ops.map(({from, ...o}) => o)});
    dropBackups(journal.id);
  } else if (journal.kind === 'rollback') {
    fs.rmSync(last, {force: true}); dropBackups(null);
  } else {
    fs.rmSync(journal.backup, {recursive: true, force: true});   // repair: its backup is of damaged files; the update's rollback stays
  }
  try { fs.unlinkSync(path.join(state, 'journal.json')); } catch {}
  return journal;
}
/** Puts the old files back. Each restored step is recorded, so running it again never touches what is already back.
 *  The journal and backups are kept until everything is restored; then they are removed. */
function undo(journal) {
  const journalFile = path.join(state, 'journal.json'), failed = [];
  for (const op of [...journal.ops].reverse()) {
    if (op.restored) continue;
    const target = P(op.path), saved = path.join(journal.backup, op.path);
    try {
      const tf = process.env.KI_UPDATER_TEST_RESTORE_FAIL; if (tf && (tf === '*' || tf === op.path)) throw Object.assign(new Error('simulated'), {code: 'ETEST'});   // tests
      try { fs.unlinkSync(target + '.ki-new-' + journal.id); } catch {}
      if (fs.existsSync(saved)) {
        // the original is in the backup: whatever is at the target now is new
        fs.mkdirSync(path.dirname(target), {recursive: true});
        retrySync(() => { try { fs.unlinkSync(target); } catch (e) { if (e.code !== 'ENOENT') throw e; } });
        retrySync(() => fs.renameSync(saved, target));
      } else if (op.action === 'add' || (op.done && !op.backedUp)) {
        // nothing was there before: an added file is removed (even if the journal missed its "done")
        retrySync(() => { try { fs.unlinkSync(target); } catch (e) { if (e.code !== 'ENOENT') throw e; } });
      }
      op.restored = true;
      try { writeJsonAtomic(journalFile, journal); } catch {}
    } catch (e) { failed.push(op.path + ' (' + (e.code || e.message) + ')'); }
  }
  if (failed.length) {
    journal.state = 'restore-failed'; try { writeJsonAtomic(journalFile, journal); } catch {}
    throw new UpdateError('The previous version could not be fully restored: ' + failed.slice(0, 3).join(', ') + (failed.length > 3 ? ` and ${failed.length - 3} more` : '') +
      '. Close every program that may be using the game\'s files, then start KI Ultimate again; it will finish restoring them.', 'restore-failed');
  }
  try { fs.unlinkSync(journalFile); } catch {}
  try { fs.rmSync(journal.backup, {recursive: true, force: true}); } catch {}
}
function verifyAgainst(signed) {
  const bad = [];
  for (const f of signed.files) { const file = P(f.path); try { if (fs.statSync(file).size !== f.size || K.fileSha256(file) !== f.sha256) bad.push(f.path); } catch { bad.push(f.path); } }
  if (bad.length) throw new UpdateError('Installed files failed verification: ' + bad.slice(0, 5).join(', ') + (bad.length > 5 ? ` and ${bad.length - 5} more` : ''), 'verify');
}
function sizeOf(files) { let n = 0; for (const f of files) try { n += fs.statSync(f).size; } catch {} return n; }
async function apply() {
  await acquireLock();
  recover(true);
  const stagingRoot = path.join(state, 'staging');
  const staged = fs.existsSync(stagingRoot) ? fs.readdirSync(stagingRoot).filter(v => semver.valid(v) && fs.existsSync(path.join(stagingRoot, v, 'manifest.json'))) : [];
  const version = flags.version || semver.max(staged);
  if (!version || !staged.includes(version)) throw new UpdateError('No downloaded update to install.', 'nothing');
  const dir = path.join(stagingRoot, version), envelope = readJson(path.join(dir, 'manifest.json'), null);
  signing.verifyEnvelope(envelope, trustedKeys());   // checked again: the staging folder is just files on disk
  const signed = validateSigned(envelope.signed, flags.channel || null), inst = installed();
  if (inst.version && !semver.gt(signed.version, inst.version) && !flags['allow-downgrade'] && !flags.force) throw new UpdateError(semver.lt(signed.version, inst.version) ? 'Refusing to install an older version.' : `Already up to date (${inst.version}).`, semver.lt(signed.version, inst.version) ? 'downgrade' : 'current');
  if (tooOld(signed, inst) && !flags.force) throw new UpdateError(`Version ${signed.version} cannot be installed over ${inst.version} directly; download the full installer instead.`, 'too-old');
  const p = plan(signed, inst), ops = [];
  for (const f of p.fetch) {
    const from = path.join(dir, 'objects', f.sha256);
    if (!fs.existsSync(from) || fs.statSync(from).size !== f.size || K.fileSha256(from) !== f.sha256) throw new UpdateError('The downloaded update is incomplete or damaged; download it again.', 'corrupt');
    const exists = fs.existsSync(P(f.path));
    // a file the installed manifest never listed belongs to the player: it is kept in .update/displaced/, not deleted
    ops.push({action: exists ? 'replace' : 'add', path: f.path, from, ...(exists && inst.trusted && !inst.folded.has(f.path.toLowerCase()) ? {displaced: true} : {})});
  }
  for (const r of p.remove) if (fs.existsSync(P(r))) ops.push({action: 'remove', path: r});
  // the installed manifest is swapped last, in the same transaction
  const manifestTmp = path.join(dir, 'installed-manifest.json'); writeJsonAtomic(manifestTmp, envelope);
  ops.push({action: fs.existsSync(P('packages/installed-manifest.json')) ? 'replace' : 'add', path: 'packages/installed-manifest.json', from: manifestTmp});
  if (freeBytes(root) < p.bytes + 32 * 1048576) throw new UpdateError('Not enough disk space to install the update.', 'disk-space');
  status({state: 'applying', version: signed.version, message: null});
  try { await transaction('update', ops, {from: inst.version, to: signed.version}, () => verifyAgainst(signed)); }
  catch (e) {
    const restored = e.code !== 'restore-failed';
    status({state: 'failed', version: signed.version, message: e.message + (restored ? ' The previous version was restored.' : ''), result: restored ? 'rolled-back' : 'restore-failed', code: e.code});
    throw e;
  }
  fs.rmSync(stagingRoot, {recursive: true, force: true});
  const displaced = ops.filter(o => o.displaced).map(o => o.path);
  status({state: 'done', version: signed.version, result: 'updated', from: inst.version, displaced: displaced.length ? displaced : undefined,
    message: displaced.length ? `${displaced.length} file(s) of yours were in the way of new game files and were moved to .update/displaced/${signed.version}/.` : null, progress: null});
  return {ok: true, from: inst.version, to: signed.version, changed: ops.length - 1, displaced};
}
/** An interrupted install (journal "applying" or "restore-failed") is undone; a "committed" one is finished. */
function recover(quiet) {
  const j = readJson(path.join(state, 'journal.json'), null);
  if (!j) return quiet ? null : {ok: true, recovered: false};
  if (j.state === 'committed') { finalize(j); return {ok: true, recovered: false, finished: j.kind}; }
  try { undo(j); }
  catch (e) { status({state: 'failed', result: 'restore-failed', code: e.code, message: e.message}); throw e; }
  status({state: 'failed', result: 'rolled-back', message: `The ${j.kind === 'repair' ? 'repair' : j.kind === 'rollback' ? 'rollback' : 'update to ' + (j.to || '?')} was interrupted and has been undone; the game is as it was before.`});
  return {ok: true, recovered: true, kind: j.kind, to: j.to};
}
async function rollback() {
  await acquireLock();
  recover(true);
  const last = readJson(path.join(state, 'last-transaction.json'), null);
  if (!last || last.kind !== 'update' || !fs.existsSync(last.backup)) throw new UpdateError('There is no update to roll back.', 'nothing');
  const ops = [];
  for (const op of last.ops) {
    const saved = path.join(last.backup, op.path);
    // a player's file that was set aside for a new official file goes back where it was
    if (op.displaced) { const d = path.join(state, 'displaced', last.to || 'unknown', op.path); ops.push(fs.existsSync(d) ? {action: 'replace', path: op.path, from: d} : {action: 'remove', path: op.path}); continue; }
    if (op.backedUp && fs.existsSync(saved)) ops.push({action: 'replace', path: op.path, from: saved}); else if (op.action === 'add') ops.push({action: 'remove', path: op.path});
  }
  // the backups become the new files: copied out first so the transaction's own backup folder can be removed safely;
  // room for that copy and for the transaction's copy of it
  const need = sizeOf(ops.filter(o => o.from).map(o => o.from)) * 2 + 32 * 1048576;
  if (freeBytes(root) < need) throw new UpdateError(`Not enough disk space to roll back: ${(need / 1048576).toFixed(0)} MB needed.`, 'disk-space');
  const hold = path.join(state, 'rollback-src'); fs.rmSync(hold, {recursive: true, force: true});
  for (const op of ops) if (op.from) { const t = path.join(hold, op.path); fs.mkdirSync(path.dirname(t), {recursive: true}); fs.copyFileSync(op.from, t); op.from = t; }
  status({state: 'applying', message: 'Rolling back to ' + (last.from || 'the previous version')});
  await transaction('rollback', ops, {from: last.to, to: last.from}, () => { const m = installedSigned(); if (m.signed) verifyAgainst(m.signed); });
  fs.rmSync(hold, {recursive: true, force: true});
  if (last.ops.some(o => o.displaced)) fs.rmSync(path.join(state, 'displaced', last.to || 'unknown'), {recursive: true, force: true});
  status({state: 'done', result: 'rolled-back', version: last.from, message: null});
  return {ok: true, restored: last.from};
}
async function repair() {
  await acquireLock();
  recover(true);
  const inst = installedSigned();
  if (!inst.envelope?.signed) throw new UpdateError('This installation has no installed manifest, so it cannot be repaired; run the installer again.', 'unmanaged');
  // what to restore comes only from a manifest whose signature verifies (the file on disk could have been altered)
  if (!inst.signed) throw new UpdateError('The installed manifest could not be verified (' + inst.error + '), so it cannot be used for a repair; run the installer again.', 'untrusted');
  const signed = inst.signed, broken = [];
  status({state: 'verifying', message: 'Checking installed files', progress: {files: 0, totalFiles: signed.files.length}});
  let n = 0;
  for (const f of signed.files) {
    const file = P(f.path);
    let ok = false; try { ok = fs.statSync(file).size === f.size && K.fileSha256(file) === f.sha256; } catch {}
    if (!ok) broken.push(f);
    if (++n % 25 === 0) status({progress: {files: n, totalFiles: signed.files.length}});
  }
  if (!broken.length) { status({state: 'done', result: 'repaired', message: null, progress: null}); return {ok: true, broken: 0}; }
  if (flags.offline) return {ok: false, broken: broken.map(f => f.path)};
  const dir = path.join(state, 'staging', 'repair'), objects = path.join(dir, 'objects');
  const need = broken.reduce((a, f) => a + f.size, 0);
  // the downloads, plus the copies the transaction makes of them
  if (freeBytes(root) < need * 2 + 32 * 1048576) throw new UpdateError('Not enough disk space to repair.', 'disk-space');
  assertNoLinks(objects);
  let done = 0; status({state: 'downloading', message: `Restoring ${broken.length} file(s)`, progress: {bytes: 0, totalBytes: need}});
  for (const f of broken) {
    const o = path.join(objects, f.sha256);
    if (!(fs.existsSync(o) && K.fileSha256(o) === f.sha256)) await download(fileUrl(signed, f, flags.manifest), o, f, (b) => { done += b; status({progress: {bytes: done, totalBytes: need}}); });
  }
  const ops = broken.map(f => ({action: fs.existsSync(P(f.path)) ? 'replace' : 'add', path: f.path, from: path.join(objects, f.sha256)}));
  status({state: 'applying', message: 'Restoring files'});
  await transaction('repair', ops, {}, () => verifyAgainst(signed));
  fs.rmSync(dir, {recursive: true, force: true});
  status({state: 'done', result: 'repaired', message: null, progress: null});
  return {ok: true, repaired: broken.map(f => f.path)};
}
function restartServer(port, using) {
  if (using === 'node') {
    // tools/dev-server.js (macOS / Linux, or run by hand): same port, same environment it was started with
    const log = fs.openSync(path.join(state, 'server.log'), 'a');
    spawn(process.execPath, [P('tools/dev-server.js')], {cwd: root, detached: true, stdio: ['ignore', log, log], windowsHide: true,
      env: {...process.env, PORT: String(Math.floor(port))}}).unref();
    fs.closeSync(log);
    return true;
  }
  if (process.platform !== 'win32') return false;
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  // through `start`: the server gets its own console window, as when the game was launched (a detached process
  // with no console at all exits at once)
  const q = (x) => '"' + x + '"';
  spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `start "KI Ultimate" /D ${q(root)} ${q(ps)} -NoProfile -ExecutionPolicy Bypass -File ${q(P('serve.ps1'))} -Port ${Math.floor(port)} -NoBrowser`],
    {cwd: root, detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true}).unref();
  return true;
}
function statusCmd() {
  const inst = installed();
  return {ok: true, version: inst.version, build: inst.build, channel: inst.channel, managed: inst.managed, devCheckout: isDevCheckout(), updater: UPDATER_VERSION,
    status: readJson(path.join(state, 'status.json'), {}), interrupted: fs.existsSync(path.join(state, 'journal.json')), canRollback: fs.existsSync(path.join(state, 'last-transaction.json')),
    trusted: inst.trusted, restoreFailed: readJson(path.join(state, 'journal.json'), {}).state === 'restore-failed', trustedKeys: trustedKeys().length};
}

const commands = {check, download: stage, apply, install: async () => { await stage(); return apply(); }, repair, rollback, recover: async () => { await acquireLock(120000); return recover(false); }, status: async () => statusCmd()};
if (require.main === module) {
  if (!commands[cmd]) { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 16).map(l => l.slice(3)).join('\n')); process.exit(cmd ? 2 : 0); }
  (async () => {
    let code = 0;
    try { const r = await commands[cmd](); console.log(JSON.stringify({event: 'result', ...r}, null, flags.json ? 0 : 1)); }
    catch (e) {
      code = 1; console.log(JSON.stringify({event: 'result', ok: false, code: e.code || 'error', error: e.message}, null, flags.json ? 0 : 1));
      if (cmd !== 'check' && cmd !== 'status') status({state: 'failed', message: e.message, code: e.code || 'error'});
    }
    if (flags.restart && ['apply', 'install', 'rollback', 'repair'].includes(cmd)) {
      if (flags['wait-pid'] && !await waitPid(+flags['wait-pid'], 30000)) { process.exitCode = 1; return; }   // the old server still has the port
      restartServer(+flags.restart || 8643, flags['restart-with']);
    }
    process.exitCode = code;
  })();
}
module.exports = {validateSigned, plan, UPDATER_VERSION, PROTECTED};
