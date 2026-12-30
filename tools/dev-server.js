'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {spawn} = require('node:child_process');
// An update interrupted by a crash or power cut is undone before anything is served, and before this server loads any
// other game file (they may be among the files being swapped). As in serve.ps1, recovery runs from the updater copy in
// .update/bootstrap, and the server refuses to start while the restore is unfinished.
{
  const gameRoot = path.resolve(__dirname, '..'), journal = path.join(gameRoot, '.update/journal.json');
  if (fs.existsSync(journal)) {
    let updater = path.join(gameRoot, '.update/bootstrap/tools/updater/updater.js');
    if (!fs.existsSync(updater)) updater = path.join(gameRoot, 'tools/updater/updater.js');
    console.log('Undoing an interrupted update...');
    if (fs.existsSync(updater)) require('node:child_process').spawnSync(process.execPath, [updater, 'recover', '--root', gameRoot], {stdio: 'ignore', windowsHide: true});
    if (fs.existsSync(journal)) {
      console.error('An update was interrupted and the game is not ready to run. Some files could not be put back yet: close every program that may be using the game\'s files, then start KI Ultimate again.');
      process.exit(1);
    }
  }
}
const {forwardUpgrade, guestPath} = require('./netplay-upgrade');
const {createVfs} = require('./kipak/vfs');
const K = require('./kipak/kipak');

const root = path.resolve(__dirname, '..');
const out = path.resolve(root, '../ki-arcade/out');
const disk = path.resolve(root, '../ki-arcade/disk');
const port = Number(process.env.PORT || 18643);
// Game files resolve through the virtual filesystem (tools/kipak/vfs.js: mods, patches, packages, loose files).
// With no packages/packages.json this is development mode: loose files first, exactly as before.
// An update interrupted by a crash or power cut is undone before anything is served (as serve.ps1 does).
if (fs.existsSync(path.join(root, '.update/journal.json')) && fs.existsSync(path.join(root, 'tools/updater/updater.js'))) {
  console.log('Undoing an interrupted update...');
  require('node:child_process').spawnSync(process.execPath, [path.join(root, 'tools/updater/updater.js'), 'recover', '--root', root], {stdio: 'ignore', windowsHide: true});
}
const vfs = createVfs({gameRoot: root, arcadeOut: out});
let lastRefresh = 0;
function refreshVfs() { const now = Date.now(); if (now - lastRefresh > 2000) { lastRefresh = now; vfs.refresh(); } }
const relay = process.env.KI_NETPLAY_RELAY ? new URL(process.env.KI_NETPLAY_RELAY) : null;
if (relay && (relay.protocol !== 'http:' || relay.pathname !== '/' || relay.username || relay.password ||
    relay.search || relay.hash)) throw Error('KI_NETPLAY_RELAY must be the Windows bridge HTTP origin');

const types = {
  '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.css': 'text/css',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.wav': 'audio/wav',
  '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.glb': 'model/gltf-binary'
};

function byteRange(header, size) {
  if (!header) return [0, size - 1];
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2]) || !size) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return start <= end ? [start, end] : null;
}

function localHost(request) {
  return request.headers.host === '127.0.0.1:' + port || request.headers.host === 'localhost:' + port;
}

let workshopBake;
function bakeWorkshop(request, response) {
  const url = new URL(request.url, 'http://' + request.headers.host);
  const sendResult = (status, data) => {
    if (!response.destroyed) response.writeHead(status, {'Content-Type':'application/json'}).end(JSON.stringify(data));
  };
  const name = url.searchParams.get('name');
  const length = Number(request.headers['content-length']);
  if (request.method !== 'POST' || request.headers.origin !== url.origin || request.headers['x-ki-ultimate'] !== '1') {
    sendResult(403, {ok:false,error:'Local Workshop access required.'});
    return;
  }
  if (!name || !/^[a-z0-9][a-z0-9 _-]{0,63}$/i.test(name)) {
    sendResult(400, {ok:false,error:'Enter a valid fighter name.'});
    return;
  }
  if (!Number.isInteger(length) || length < 20 || length > 128 * 1024 * 1024) {
    sendResult(413, {ok:false,error:'Upload a GLB of up to 128 MiB.'});
    return;
  }
  if (workshopBake) {
    sendResult(409, {ok:false,error:'A fighter is already baking.'});
    return;
  }
  const child = spawn(process.execPath, [path.join(root,'tools','bake-workshop-upload.js'),name],
    {cwd:root,windowsHide:true,stdio:['pipe','ignore','pipe']});
  workshopBake = child;
  let errors = '';
  child.stderr.on('data', chunk => { errors = (errors + chunk).slice(-4096); });
  child.stdin.on('error', () => request.resume());
  request.on('aborted', () => child.stdin.destroy());
  request.pipe(child.stdin);
  child.once('error', error => {
    workshopBake = null;
    sendResult(500, {ok:false,error:error.message});
  });
  child.once('close', code => {
    if (workshopBake !== child) return;
    workshopBake = null;
    sendResult(code === 0 ? 200 : 422, code === 0 ? {ok:true} :
      {ok:false,error:errors.trim() || 'The fighter could not be baked.'});
  });
}

const server = http.createServer((request, response) => {
  if (!localHost(request)) { response.writeHead(403).end(); return; }
  if (request.url.split('?')[0] === '/api/custom-fighter/bake') { bakeWorkshop(request, response); return; }
  if (request.url.startsWith('/api/update/')) { updateApi(request.url.slice(12).split('?')[0], request, response); return; }
  if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405).end(); return; }
  let url;
  try { url = decodeURIComponent(request.url.split('?')[0]); }
  catch { response.writeHead(400).end(); return; }
  if (url.includes('\0')) { response.writeHead(400).end(); return; }
  if (url.startsWith('/api/vfs/')) { vfsApi(url.slice(9), request, response); return; }
  // /disk/: the hard-disk images, read in byte ranges straight from ../ki-arcade/disk (never packaged)
  if (url.startsWith('/disk/')) {
    const file = path.resolve(disk, url.slice(6));
    if (!file.startsWith(disk + path.sep)) { response.writeHead(403).end(); return; }
    fs.stat(file, (error, stat) => { if (error || !stat.isFile()) { response.writeHead(404).end(); return; } send(request, response, {file, size: stat.size}, file); });
    return;
  }
  const vpath = url === '/' ? 'index.html' : url.slice(1);
  refreshVfs();
  let hit = null, served = false;
  try { served = vfs.servedPath(K.normalizePath(vpath)); hit = served ? vfs.resolve(vpath) : null; } catch { response.writeHead(403).end(); return; }
  // a path a patch deleted stays deleted (no fallback to a loose copy, exactly as serve.ps1)
  if (!hit && vfs.mode === 'dev' && !(served && vfs.which(vpath).deletedBy)) {
    // development: anything else under the project folder, as this server always allowed (tests load tools / test files)
    const base = url.startsWith('/arcade/') ? out : root, file = path.resolve(base, url.startsWith('/arcade/') ? url.slice(8) : vpath);
    if (!file.startsWith(base + path.sep)) { response.writeHead(403).end(); return; }
    fs.stat(file, (error, stat) => { if (error || !stat.isFile()) { response.writeHead(404).end(); return; } send(request, response, {file, size: stat.size}, file); });
    return;
  }
  if (!hit) { response.writeHead(404).end(); return; }
  send(request, response, hit, vpath);
});

const VERIFY_LIMIT = 16 * 1048576, verified = new WeakMap();
function send(request, response, hit, name) {
  const size = hit.size, range = byteRange(request.headers.range, size);
  response.setHeader('Accept-Ranges', 'bytes');
  if (!range) { response.writeHead(416, {'Content-Range': 'bytes */' + size}).end(); return; }
  const [start, end] = range;
  response.setHeader('Content-Type', types[path.extname(name).toLowerCase()] || 'application/octet-stream');
  if (hit.layer) response.setHeader('X-KI-Source', hit.layer.id);
  // a deflated package entry goes out as gzip without being recompressed (whole-file requests only)
  if (hit.entry && hit.entry.method === K.METHOD.deflate && !request.headers.range && /\bgzip\b/.test(request.headers['accept-encoding'] || '')) {
    const pkg = hit.layer.pkg || hit.layer.mod.pkg;
    response.setHeader('Content-Encoding', 'gzip'); response.setHeader('Vary', 'Accept-Encoding');
    response.setHeader('Content-Length', hit.entry.stored + 18);
    response.writeHead(200);
    if (request.method === 'HEAD') { response.end(); return; }
    response.write(K.gzipHeader());
    const raw = fs.createReadStream(pkg.file, {start: hit.entry.offset, end: hit.entry.offset + hit.entry.stored - 1});
    raw.on('error', () => response.destroy()); response.on('close', () => raw.destroy());
    raw.on('end', () => response.end(K.gzipTrailer(hit.entry.crc, hit.entry.size)));
    raw.pipe(response, {end: false});
    return;
  }
  // a stored (uncompressed) package entry is checked against its CRC-32 before it is first sent whole; after that it
  // streams (larger entries and byte ranges always stream: `kipak verify` and the updater's repair check those)
  if (hit.entry && hit.entry.method === K.METHOD.store && !request.headers.range && size <= VERIFY_LIMIT) {
    const pkg = hit.layer.pkg || hit.layer.mod.pkg;
    let seen = verified.get(pkg); if (!seen) verified.set(pkg, seen = new Set());   // per mounted package: a remount checks again
    if (!seen.has(hit.entry.path)) {
      let body; try { body = pkg.read(hit.entry); } catch { response.removeHeader('Content-Type'); response.writeHead(500).end(); return; }
      seen.add(hit.entry.path);
      response.setHeader('Content-Length', body.length); response.writeHead(200);
      response.end(request.method === 'HEAD' ? undefined : body); return;
    }
  }
  response.setHeader('Content-Length', size ? end - start + 1 : 0);
  if (request.headers.range) response.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
  response.writeHead(request.headers.range ? 206 : 200);
  if (request.method === 'HEAD' || !size) { response.end(); return; }
  let stream;
  try { stream = hit.file ? fs.createReadStream(hit.file, {start, end}) : vfs.stream(hit, start, end); }
  catch { response.destroy(); return; }
  stream.on('error', () => response.destroy());
  response.on('close', () => stream.destroy());
  stream.pipe(response);
}

// Diagnostics: GET /api/vfs/status, /api/vfs/which?path=js/main.js, /api/vfs/list?prefix=Stages/
function vfsApi(op, request, response) {
  const q = new URL(request.url, 'http://x').searchParams, json = (code, v) => { const b = Buffer.from(JSON.stringify(v)); response.writeHead(code, {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': b.length}).end(b); };
  try {
    vfs.refresh();
    if (op === 'status') return json(200, vfs.status());
    if (op === 'which') { const w = vfs.which(q.get('path') || ''); return json(200, {path: w.path, allowed: w.allowed, source: w.winner?.layer.id || null, deletedBy: w.deletedBy, candidates: w.candidates}); }
    if (op === 'list') { const all = vfs.list(q.get('prefix') || ''); return json(200, {count: all.length, paths: all.slice(0, 5000), truncated: all.length > 5000}); }
    json(404, {error: 'unknown'});
  } catch (e) { json(500, {error: e.message}); }
}

// Updates: tools/updater/updater.js does the work in its own process; see serve.ps1 UpdateApi (same protocol).
// apply/repair/rollback stop this server; the updater starts it again on the same port (--restart-with node).
let updater = null;
function updateApi(op, request, response) {
  const json = (code, v) => { const b = Buffer.from(JSON.stringify(v)); response.writeHead(code, {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': b.length}).end(b); };
  const post = request.method === 'POST', origin = request.headers.origin;
  const ours = origin === 'http://127.0.0.1:' + port || origin === 'http://localhost:' + port;
  if (post ? !(ours && request.headers['x-ki-ultimate'] === '1') : (origin && !ours)) return json(403, {ok: false, error: 'refused'});
  const script = path.join(root, 'tools/updater/updater.js'), state = path.join(root, '.update');
  const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  if (op === 'status' && !post) {
    return json(200, {ok: true, server: 'dev-server', mode: vfs.mode, available: fs.existsSync(script), managed: fs.existsSync(path.join(root, 'packages/installed-manifest.json')),
      devCheckout: fs.existsSync(path.join(root, '.git')) && !fs.existsSync(path.join(root, 'version.json')), running: updater?.op || null,
      version: readJson(path.join(root, 'version.json')), status: readJson(path.join(state, 'status.json')),
      interrupted: fs.existsSync(path.join(state, 'journal.json')), canRollback: fs.existsSync(path.join(state, 'last-transaction.json'))});
  }
  if (!post || !['check', 'download', 'apply', 'repair', 'rollback'].includes(op)) return json(404, {ok: false, error: 'unknown'});
  const channel = new URL(request.url, 'http://x').searchParams.get('channel');
  if (channel && channel !== 'stable' && channel !== 'beta') return json(400, {ok: false, error: 'channel'});
  if (!fs.existsSync(script)) return json(503, {ok: false, error: 'The updater is missing: repair the installation.'});
  if (updater) return json(409, {ok: false, error: 'busy', running: updater.op});
  const restarts = ['apply', 'repair', 'rollback'].includes(op);
  // each run gets an id the updater writes into status.json: the game only takes a result carrying its own id
  const opId = require('node:crypto').randomBytes(8).toString('hex');
  const args = [script, op, '--json', '--op-id', opId, ...(channel ? ['--channel', channel] : []), ...(restarts ? ['--wait-pid', String(process.pid), '--restart', String(port), '--restart-with', 'node'] : [])];
  const child = require('node:child_process').spawn(process.execPath, args, {cwd: root, stdio: 'ignore', detached: restarts, windowsHide: true});
  updater = {op, child}; child.on('exit', () => { updater = null; }); child.on('error', () => { updater = null; });
  if (restarts) child.unref();
  json(202, {ok: true, started: op, opId, restarting: restarts});
  if (restarts) setTimeout(() => process.exit(0), 500);
}

server.on('upgrade', (request, client, head) => {
  const route = localHost(request) && guestPath(request, 'http://' + request.headers.host);
  if (!relay || !route) {
    client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }
  forwardUpgrade(request, client, head, relay, route);
});

server.listen(port, '127.0.0.1', () => console.log('KI Ultimate http://127.0.0.1:' + port + '/'));
module.exports = server;
