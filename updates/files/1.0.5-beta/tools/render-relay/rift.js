'use strict';
// Rift invasions (docs/rift-invasions-design.md, js/netplay/rift.js): a player on an offline Ultimate Ladder run holds
// a "rift" room open (host, ?rift=1 with its online name, Rift Shard level, difficulty, rung and build). Rifts are never
// listed in the Public Lobby. GET /api/netplay/rifts?build=… lists the open ones of that build, priority first: the
// ones that can be invaded now ("open"; the others can be queued for), then the biggest Rift Shard, the highest
// difficulty and the longest waiting; those with an invader in come last ("taken"). An invader joins one as its guest
// (?rift=1). While no invader has joined, the host may update its card with ["rift", 0, "<URI-encoded JSON>"].
const crypto = require('node:crypto');

const namePattern = /^[\p{L}\p{N} ._-]{1,16}$/u;
const int = (text, min, max) => { const n = Number(text); return Number.isInteger(n) && n >= min && n <= max ? n : null; };

function card(source, get) {
  const name = String(get(source, 'name') || '').trim();
  const shard = int(get(source, 'shard'), 0, 9999), level = int(get(source, 'level'), 0, 9), rung = int(get(source, 'rung'), 1, 12);
  const build = String(get(source, 'build') || '');
  if (shard === null || level === null || rung === null || !/^[a-f0-9]{8}$/.test(build)) return null;
  return {name: namePattern.test(name) ? name : '', shard, level, rung, build, open: String(get(source, 'open') ?? '1') !== '0'};
}
const fromQuery = url => card(url.searchParams, (q, key) => q.get(key));

// a host asking for a rift room: its card, or null (then it is an ordinary room)
function describe(entry, url) {
  if (url.searchParams.get('rift') !== '1') return false;
  const c = fromQuery(url);
  if (!c) return false;
  entry.rift = {...c, since: Date.now()};
  return true;
}

// rift hosts only take rift guests, and rift guests only join rifts
function allowed(url, role, room) {
  const wantsRift = url.searchParams.get('rift') === '1';
  if (role === 'host') return !wantsRift || !!fromQuery(url);
  return !!room && wantsRift === !!room.rift;
}

// ["rift", 0, text] from a rift host: a new card (shard, rung …). true = handled (never forwarded)
function update(room, data) {
  if (!room.rift || data.length > 400) return false;
  let message;
  try { message = JSON.parse(data.toString()); } catch { return false; }
  if (!Array.isArray(message) || message[0] !== 'rift' || typeof message[2] !== 'string') return false;
  let value;
  try { value = JSON.parse(decodeURIComponent(message[2])); } catch { return true; }
  const c = value && card(value, (v, key) => v[key]);
  if (c && c.build === room.rift.build) Object.assign(room.rift, c);
  return true;
}

// ["rift-result", 0, "<URI-encoded JSON>"] from either player after a rift fight: {winner, key, sig, name, fighter,
// shard, difficulty}; sig is that player's key signing "rift:<room id>" (js/netplay/player-key.js). Once both sides
// sent the same winner, the result goes to the leaderboards on kiultimate.com (KIU_LB_URL, signed with KIU_LB_SECRET);
// the site checks both player signatures. Never forwarded. true = handled.
function result(room, id, role, data, post = report) {
  if (!room.rift || data.length > 1200) return false;
  let message;
  try { message = JSON.parse(data.toString()); } catch { return false; }
  if (!Array.isArray(message) || message[0] !== 'rift-result' || typeof message[2] !== 'string') return false;
  let v;
  try { v = JSON.parse(decodeURIComponent(message[2])); } catch { return true; }
  if (!v || (v.winner !== 0 && v.winner !== 1) || typeof v.key !== 'string' || typeof v.sig !== 'string' || v.key.length > 120 || v.sig.length > 120) return true;
  const results = room.riftResults ??= {};
  if (results[role]) return true;
  results[role] = v;
  const host = results.host, guest = results.guest;
  if (!host || !guest || results.sent) return true;
  results.sent = true;
  if (host.winner !== guest.winner) return true;   // the games disagree: nothing is scored
  const side = p => ({name: String(p.name || '').slice(0, 24), key: p.key, sig: p.sig, fighter: String(p.fighter || '').slice(0, 24)});
  // the shards at risk when the fight began, as both games say; the room's card is from before the invader queued
  const shard = Number.isInteger(host.shard) && host.shard >= 0 && host.shard <= 9999 && host.shard === guest.shard ? host.shard : room.rift.shard;
  post({room: id, winner: host.winner, shard, difficulty: room.rift.level, host: side(host), invader: side(guest)});
  return true;
}

async function postResult(body, env) {
  const url = env.KIU_LB_URL, secret = env.KIU_LB_SECRET;
  if (!url || !secret || typeof fetch !== 'function') return;
  const text = JSON.stringify(body), time = String(Date.now());
  const signature = crypto.createHmac('sha256', secret).update(time + '.' + text).digest('hex');
  const response = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-KIU-Time': time, 'X-KIU-Signature': signature}, body: text});
  if (response.status >= 500) throw Error('site ' + response.status);
  if (!response.ok) console.warn('Leaderboard result refused:', response.status);
}

// POST a verified result to the site (a few retries over a couple of minutes if it can't be reached)
function report(body, attempt = 0, env = process.env) {
  return postResult(body, env)
    .catch(error => {
      if (attempt < 4) setTimeout(() => report(body, attempt + 1, env), 15000 * (attempt + 1));
      else console.warn('Leaderboard result not delivered:', error.message);
    });
}

function list(rooms, build) {
  const open = [];
  for (const [id, room] of rooms) {
    const r = room.rift;
    if (!r || room.host.readyState !== 1 || (build && r.build !== build)) continue;
    open.push({id, name: r.name, shard: r.shard, level: r.level, rung: r.rung, open: r.open !== false, ...(room.guest ? {taken: true} : {}), since: r.since});
  }
  open.sort((a, b) => !!a.taken - !!b.taken || b.open - a.open || b.shard - a.shard || b.level - a.level || a.since - b.since);
  return open.map(({since, ...rest}) => ({...rest, waiting: Math.round((Date.now() - since) / 1000)}));
}

// GET /api/netplay/rifts[?build=xxxxxxxx]; true = answered
function http(request, response, rooms) {
  if (request.method !== 'GET' || !request.url.startsWith('/api/netplay/rifts')) return false;
  const url = new URL(request.url, 'http://relay.local');
  if (url.pathname !== '/api/netplay/rifts') return false;
  const build = url.searchParams.get('build');
  response.writeHead(200, {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*'});
  response.end(JSON.stringify(list(rooms, /^[a-f0-9]{8}$/.test(build || '') ? build : null)));
  return true;
}

module.exports = {describe, allowed, update, result, postResult, list, http};
