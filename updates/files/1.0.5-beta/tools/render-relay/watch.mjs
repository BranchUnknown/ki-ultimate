import {DurableObject} from 'cloudflare:workers';

// Spectating (js/netplay/spectate.js). A channel is separate from the match's own room: the host of a match opens it, and
// viewers only ever read from it, so nothing here can disturb the two players.
//   /api/watch?cast=<id>&build=&p1=&p2=[&public=1]   WebSocket, the match's host
//   /api/watch?watch=<id>                            WebSocket, a viewer
//   GET /api/watch/list[?build=]                     public matches being played now
// Host to viewers (JSON objects):
//   {t:'start', n, ...}   fight n begins: everything a viewer needs to build it (at most 4 KB)
//   {t:'in', n, f, d, c}  both players' inputs from frame f: 4 characters a frame; c = [frame, state hash] to check against
//   {t:'end', n, ...}     fight n is over;  {t:'idle'}  the players are choosing fighters
// Channel to host: {t:'watchers', n, all}: how many watch. The host sends inputs only while n > 0; all = send this fight
// from its first frame. The fight so far is kept in memory only, so a late viewer gets it without asking the host.
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const headers = {'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*'};
const ping = '["ping",0,0]';
const MAX_CASTS = 64, MAX_VIEWERS = 8;
const FRAME = 4, CHUNK = 4096 * FRAME;      // characters per frame; the most inputs in one message
const MAX_FRAMES = 60 * 60 * 20;            // one fight: 20 minutes
const cleanName = name => /^[\p{L}\p{N} ._-]{1,16}$/u.test(name || '') ? name.trim() : '';
const text = value => JSON.stringify(value);

export class Watch extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.casts = new Map();
    this.windows = new WeakMap();
    // After an eviction the sockets are still open but the fight's inputs are gone: ask the host for them again.
    for (const socket of ctx.getWebSockets('cast')) {
      if (socket.readyState !== 1) continue;
      const {id, ...info} = socket.deserializeAttachment();
      this.casts.set(id, {...info, host: socket, viewers: new Set()});
    }
    for (const socket of ctx.getWebSockets('watch')) {
      if (socket.readyState !== 1) continue;
      const cast = this.casts.get(socket.deserializeAttachment().id);
      if (cast) cast.viewers.add(socket); else socket.close(1000, 'The match has ended.');
    }
    for (const cast of this.casts.values()) if (cast.viewers.size) this.count(cast, true);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(ping, ping));
  }

  async fetch(request) {
    const url = new URL(request.url), q = url.searchParams;
    if (url.pathname === '/api/watch/list') {
      const build = q.get('build'), open = [];
      for (const [id, cast] of this.casts) {
        if (cast.public && cast.host.readyState === 1 && (!build || cast.build === build)) {
          open.push({id, names: cast.names, watching: cast.viewers.size, full: cast.viewers.size >= MAX_VIEWERS});
        }
      }
      return Response.json(open, {headers});
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected WebSocket', {status: 426, headers});
    const casting = q.has('cast'), id = q.get(casting ? 'cast' : 'watch'), cast = this.casts.get(id);
    if (!idPattern.test(id || '')) return new Response(null, {status: 403, headers});
    const [client, socket] = Object.values(new WebSocketPair());
    if (casting) {
      const build = q.get('build');
      if (cast || this.casts.size >= MAX_CASTS || !/^[a-f0-9]{8}$/.test(build || '')) return new Response(null, {status: 403, headers});
      const info = {build, names: [cleanName(q.get('p1')), cleanName(q.get('p2'))], public: q.get('public') === '1'};
      this.ctx.acceptWebSocket(socket, ['cast']);
      socket.serializeAttachment({id, ...info});
      const entry = {...info, host: socket, viewers: new Set()};
      this.casts.set(id, entry);
      this.count(entry, false);
      return new Response(null, {status: 101, webSocket: client});
    }
    this.ctx.acceptWebSocket(socket, ['watch']);
    // refused after the handshake, so the browser is told why
    if (!cast || cast.host.readyState !== 1) socket.close(4004, 'This match is not running any more.');
    else if (cast.viewers.size >= MAX_VIEWERS) socket.close(4003, 'This match already has ' + MAX_VIEWERS + ' spectators.');
    else {
      socket.serializeAttachment({id});
      const first = !cast.viewers.size;
      cast.viewers.add(socket);
      socket.send(text({t: 'hello', build: cast.build, names: cast.names}));
      if (!first) this.replay(cast, socket);
      this.count(cast, first || !cast.fight);
    }
    return new Response(null, {status: 101, webSocket: client});
  }

  // the fight so far, for a viewer who joins late
  replay(cast, socket) {
    const fight = cast.fight;
    if (!fight) return;
    socket.send(fight.start);
    const {n, frames, check, end} = fight, all = fight.data.join('');
    for (let at = 0; at < all.length; at += CHUNK) {
      const last = at + CHUNK >= all.length;
      socket.send(text({t: 'in', n, f: at / FRAME, d: all.slice(at, at + CHUNK), ...(last && check?.[0] <= frames ? {c: check} : {})}));
    }
    if (end) socket.send(end);
  }

  count(cast, all) {
    const message = text({t: 'watchers', n: cast.viewers.size, all});
    if (cast.host.readyState === 1) cast.host.send(message);
    for (const viewer of cast.viewers) if (viewer.readyState === 1) viewer.send(text({t: 'watchers', n: cast.viewers.size}));
  }

  webSocketMessage(socket, data) {
    const {id} = socket.deserializeAttachment() || {}, cast = this.casts.get(id);
    if (!cast) return;
    if (cast.host !== socket) { this.drop(socket, 'Spectators cannot send.'); return; }
    const now = Date.now();
    let window = this.windows.get(socket);
    if (!window || now - window.start >= 1000) this.windows.set(socket, window = {start: now, count: 0});
    // 40 a second: a long fight sent from its start arrives as a short burst
    if (++window.count > 40 || typeof data !== 'string' || data.length > CHUNK + 256) { this.end(id, cast, 'Invalid or excessive traffic'); return; }
    let message;
    try { message = JSON.parse(data); } catch { message = null; }
    if (!this.accept(cast, message, data)) this.end(id, cast, 'Invalid spectator data');
  }

  accept(cast, message, data) {
    if (!message || typeof message !== 'object') return false;
    const fight = cast.fight;
    let out = data;
    if (message.t === 'start') {
      if (!Number.isSafeInteger(message.n) || message.n < 1 || data.length > 4096) return false;
      if (fight?.n === message.n) return true;                 // sent again: viewers have it
      cast.fight = {n: message.n, start: data, data: [], frames: 0, check: null, end: null};
    } else if (message.t === 'idle') {
      cast.fight = null;
      out = text({t: 'idle'});
    } else {
      if (!fight || message.n !== fight.n) return true;        // left over from an earlier fight
      if (message.t === 'in') {
        const {f, d, c} = message;
        if (!Number.isSafeInteger(f) || f < 0 || typeof d !== 'string' || d.length > CHUNK || d.length % FRAME || !/^[\w-]*$/.test(d)) return false;
        if (c !== undefined && !(Array.isArray(c) && c.length === 2 && Number.isSafeInteger(c[0]) && c[0] >= 0 && /^[a-f0-9]{8}$/.test(c[1]))) return false;
        if (f > fight.frames) { this.count(cast, true); return true; }   // a gap: from the start again
        const fresh = d.slice((fight.frames - f) * FRAME), from = fight.frames;
        if (!fresh) return true;
        if (from + fresh.length / FRAME > MAX_FRAMES) return false;
        fight.data.push(fresh);
        fight.frames += fresh.length / FRAME;
        if (c) fight.check = c;
        out = text({t: 'in', n: fight.n, f: from, d: fresh, ...(c ? {c} : {})});
      } else if (message.t === 'end') {
        if (data.length > 512) return false;
        if (fight.end) return true;
        fight.end = data;
      } else return false;
    }
    for (const viewer of cast.viewers) if (viewer.readyState === 1) viewer.send(out);
    return true;
  }

  drop(socket, reason) { try { socket.close(1000, reason); } catch {} }

  end(id, cast, reason) {
    if (this.casts.get(id) !== cast) return;
    this.casts.delete(id);
    this.drop(cast.host, reason);
    for (const viewer of cast.viewers) this.drop(viewer, 'The match has ended.');
  }

  gone(socket) {
    const {id} = socket.deserializeAttachment() || {}, cast = this.casts.get(id);
    if (!cast) return;
    if (cast.host === socket) { this.end(id, cast, 'Host left'); return; }
    if (!cast.viewers.delete(socket)) return;
    if (!cast.viewers.size) cast.fight = null;                 // nobody watches: the host stops sending
    this.count(cast, false);
  }

  webSocketClose(socket) { this.gone(socket); }
  webSocketError(socket) { this.gone(socket); }
}
