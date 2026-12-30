import {DurableObject} from 'cloudflare:workers';
import rift from './rift.js';
import messages from './messages.js';

export {Watch} from './watch.mjs';

const {validMessage} = messages;
const roomLifetime = 15 * 60 * 1000;
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const headers = {'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*'};
const ping = '["ping",0,0]';
const encoder = new TextEncoder();

export default {
  fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && ['/health', '/api/netplay', '/api/netplay/rooms', '/api/netplay/rifts'].includes(path)) {
      return env.RELAY.getByName('rooms').fetch(request);
    }
    // spectating has its own object, so its traffic never waits behind (or slows) the match rooms
    if (request.method === 'GET' && ['/api/watch', '/api/watch/list'].includes(path)) return env.WATCH.getByName('watch').fetch(request);
    return new Response('Not found\n', {status: 404, headers});
  }
};

export class Relay extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.rooms = new Map();
    this.windows = new WeakMap();
    // Attachments survive eviction along with the accepted sockets.
    for (const socket of ctx.getWebSockets('host')) {
      if (socket.readyState !== 1) continue;
      const {id, ...state} = socket.deserializeAttachment();
      this.rooms.set(id, {...state, host: socket});
    }
    for (const socket of ctx.getWebSockets('guest')) {
      if (socket.readyState !== 1) continue;
      const {id} = socket.deserializeAttachment();
      const room = this.rooms.get(id);
      if (room) room.guest = socket;
      else socket.close(1000, 'Host disconnected');
    }
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(ping, ping));
  }

  async fetch(request) {
    const url = new URL(request.url);
    this.expireRooms();
    if (url.pathname === '/health') return new Response('ok\n', {headers});
    if (url.pathname === '/api/netplay/rooms') {
      const open = [];
      for (const [id, room] of this.rooms) {
        if (room.public && !room.guest && room.host.readyState === 1) {
          open.push({id, name: room.name, inputDelay: room.inputDelay});
        }
      }
      return Response.json(open, {headers});
    }
    if (url.pathname === '/api/netplay/rifts') {
      const build = url.searchParams.get('build');
      return Response.json(rift.list(this.rooms, /^[a-f0-9]{8}$/.test(build || '') ? build : null), {headers});
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket', {status: 426, headers});
    }
    const id = url.searchParams.get('room');
    const role = url.searchParams.get('role');
    const room = this.rooms.get(id);
    const isPublic = url.searchParams.get('public') === '1';
    const available = role === 'host' ? !room && this.rooms.size < 64
      : role === 'guest' && room && !room.guest && (!isPublic || room.public) && room.host.readyState === 1;
    if (!idPattern.test(id || '') || !available || !rift.allowed(url, role, room)) {
      return new Response(null, {status: 403, headers});
    }

    const [client, socket] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(socket, [role]);
    if (role === 'host') {
      const entry = {host: socket, public: isPublic};
      if (isPublic) {
        const name = url.searchParams.get('name') || '';
        const delay = url.searchParams.get('inputDelay') || '';
        entry.name = /^[\p{L}\p{N} ._-]{1,16}$/u.test(name) ? name.trim() : '';
        entry.inputDelay = /^[0-8]$/.test(delay) ? Number(delay) : 3;
      }
      if (!rift.describe(entry, url)) entry.expires = Date.now() + roomLifetime;
      this.rooms.set(id, entry);
      this.saveRoom(id, entry);
      socket.send('"waiting"');
      if (entry.expires) await this.scheduleExpiry();
    } else {
      room.guest = socket;
      delete room.expires;
      socket.serializeAttachment({id, role});
      this.saveRoom(id, room);
      socket.send('"guest"');
      room.host.send('"host"');
    }
    return new Response(null, {status: 101, webSocket: client});
  }

  saveRoom(id, room) {
    const {host, guest, ...state} = room;
    host.serializeAttachment({id, role: 'host', ...state});
  }

  async scheduleExpiry() {
    const reports = await this.ctx.storage.list({prefix: 'result:'});
    const alarm = await this.ctx.storage.getAlarm();
    let next = Infinity;
    for (const room of this.rooms.values()) next = Math.min(next, room.expires ?? Infinity);
    for (const entry of reports.values()) next = Math.min(next, entry.next);
    if (next !== Infinity && (alarm === null || alarm > next)) await this.ctx.storage.setAlarm(next);
  }

  expireRooms() {
    const now = Date.now();
    for (const [id, room] of this.rooms) {
      if (room.expires && room.expires <= now) this.closeRoom(id, room, 'Room expired');
    }
  }

  async alarm() {
    this.expireRooms();
    const now = Date.now();
    for (const [key, entry] of await this.ctx.storage.list({prefix: 'result:'})) {
      if (entry.next <= now) await this.deliverResult(key, entry);
    }
    await this.scheduleExpiry();
  }

  closeRoom(id, room, reason) {
    this.rooms.delete(id);
    for (const socket of [room.host, room.guest]) {
      if (socket?.readyState === 1) socket.close(1000, reason);
    }
  }

  webSocketMessage(socket, data) {
    const {id, role} = socket.deserializeAttachment();
    const room = this.rooms.get(id);
    if (!room || room[role] !== socket) return;
    const now = Date.now();
    let window = this.windows.get(socket);
    if (!window || now - window.start >= 1000) {
      window = {start: now, count: 0};
      this.windows.set(socket, window);
    }
    const invalid = () => this.closeRoom(id, room, 'Invalid or excessive relay traffic');
    if (++window.count > 360 || typeof data !== 'string' || data.length > 512 || encoder.encode(data).length > 512) {
      invalid();
      return;
    }
    const peer = role === 'host' ? room.guest : room.host;
    if ((role === 'host' && !peer && rift.update(room, data)) ||
        rift.result(room, id, role, data, body => this.queueReport(id, body))) {
      this.saveRoom(id, room);
      return;
    }
    if (!validMessage(data) || peer?.readyState !== 1 || peer.bufferedAmount > 65536) {
      invalid();
      return;
    }
    peer.send(data);
  }

  queueReport(id, body) {
    if (!this.env.KIU_LB_URL || !this.env.KIU_LB_SECRET) return;
    const key = 'result:' + id;
    const entry = {body, attempt: 0, next: Date.now()};
    this.ctx.waitUntil(this.ctx.storage.put(key, entry).then(() => this.scheduleExpiry()));
  }

  async deliverResult(key, entry) {
    try {
      await rift.postResult(entry.body, this.env);
    } catch (error) {
      if (entry.attempt < 4) {
        entry.attempt++;
        entry.next = Date.now() + 15000 * entry.attempt;
        await this.ctx.storage.put(key, entry);
        return;
      }
      console.warn('Leaderboard result not delivered:', error.message);
    }
    await this.ctx.storage.delete(key);
  }

  webSocketClose(socket) {
    this.disconnect(socket, 'Peer disconnected');
  }

  webSocketError(socket) {
    this.disconnect(socket, 'Connection error');
  }

  disconnect(socket, reason) {
    const {id, role} = socket.deserializeAttachment();
    const room = this.rooms.get(id);
    if (room?.[role] === socket) this.closeRoom(id, room, reason);
  }
}
