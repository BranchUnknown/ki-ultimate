'use strict';

const http = require('node:http');
const {WebSocket, WebSocketServer} = require('ws');

const rooms = new Map();
const maxRooms = 64;
const roomLifetime = 15 * 60 * 1000;
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const server = http.createServer((request, response) => {
  const healthy = request.method === 'GET' && request.url === '/health';
  response.writeHead(healthy ? 200 : 404, {'Content-Type': 'text/plain', 'Cache-Control': 'no-store'});
  response.end(healthy ? 'ok\n' : 'Not found\n');
});
const sockets = new WebSocketServer({noServer: true, maxPayload: 512});

function validMessage(data) {
  let message;
  try { message = JSON.parse(data.toString()); } catch { return false; }
  if (!Array.isArray(message) || message.length !== 3) return false;
  const [kind, frame, value] = message;
  if (!Number.isSafeInteger(frame) || frame < 0 || frame > 100000) return false;
  if (kind === 'input') return Number.isInteger(value) && value >= 0 && value <= 1023;
  // lobby: character / stage select and rematch choices, URI-encoded JSON text (js/netplay/versus.js)
  if (kind === 'lobby') return typeof value === 'string' && value.length <= 400 && /^[A-Za-z0-9%._~*'()!-]*$/.test(value);
  if (kind === 'sync') return Number.isInteger(value) && value >= -64 && value <= 64;
  return kind === 'hash' && typeof value === 'string' && /^[a-f0-9]{8}$/.test(value);
}

function closeRoom(id, room, reason) {
  if (rooms.get(id) !== room) return;
  rooms.delete(id);
  clearTimeout(room.timeout);
  console.info('Room closed:', reason);
  room.host.close(1000, reason);
  room.guest?.close(1000, reason);
}

function handlePlayer(socket, room, role, id) {
  let messages = 0;
  let windowStart = Date.now();
  socket.lastPong = Date.now();
  socket.on('pong', () => { socket.lastPong = Date.now(); });
  socket.on('close', code => {
    if (rooms.get(id) === room) console.info('WebSocket closed:', role, code);
    closeRoom(id, room, 'Peer disconnected');
  });
  socket.on('error', () => closeRoom(id, room, 'Connection error'));
  socket.on('message', (data, binary) => {
    if (Date.now() - windowStart >= 1000) { messages = 0; windowStart = Date.now(); }
    const peer = role === 'host' ? room.guest : room.host;
    // ["ping",0,0]: a player keep-alive (some proxies cut a connection idle for ~10 seconds); never forwarded
    if (!binary && data.length < 32 && data.toString() === '["ping",0,0]') {
      if (++messages > 360) closeRoom(id, room, 'Invalid or excessive relay traffic');
      return;
    }
    if (++messages > 360 || binary || !validMessage(data) || !peer || peer.bufferedAmount > 65536) {
      closeRoom(id, room, 'Invalid or excessive relay traffic');
      return;
    }
    if (peer.readyState === WebSocket.OPEN) peer.send(data, {binary: false});
  });
}

server.on('upgrade', (request, socket, head) => {
  let url;
  try { url = new URL(request.url, 'http://relay.local'); }
  catch { socket.destroy(); return; }
  const id = url.searchParams.get('room');
  const role = url.searchParams.get('role');
  const room = rooms.get(id);
  const available = role === 'host' ? !room && rooms.size < maxRooms : role === 'guest' && room && !room.guest;
  if (url.pathname !== '/api/netplay' || !idPattern.test(id || '') || !available) {
    if (url.pathname === '/api/netplay' && idPattern.test(id || '')) {
      console.info('Upgrade rejected:', role === 'host' || role === 'guest' ? role : 'unknown',
        'room present:', Boolean(room), 'active rooms:', rooms.size);
    }
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  sockets.handleUpgrade(request, socket, head, player => {
    if (role === 'host') {
      const entry = {host: player};
      entry.timeout = setTimeout(() => closeRoom(id, entry, 'Room expired'), roomLifetime);
      rooms.set(id, entry);
      handlePlayer(player, entry, role, id);
      player.send('"waiting"');
    } else {
      room.guest = player;
      clearTimeout(room.timeout);   // only an unanswered invite expires; a match room lasts while both stay connected
      handlePlayer(player, room, role, id);
      player.send('"guest"');
      if (room.host.readyState === WebSocket.OPEN) room.host.send('"host"');
      else closeRoom(id, room, 'Host disconnected');
    }
  });
});

// A ping every 5 seconds: some connections (phone tethering, mobile proxies) cut a WebSocket that sits idle for
// about 10 seconds, and a host waiting for its guest sends nothing. A player silent for 35 seconds is dropped.
const heartbeat = setInterval(() => {
  const now = Date.now();
  for (const socket of sockets.clients) {
    if (now - (socket.lastPong ?? now) > 35000) socket.terminate();
    else if (socket.readyState === WebSocket.OPEN) socket.ping();
  }
}, 5000);
heartbeat.unref();
server.listen(Number(process.env.PORT || 8080), '0.0.0.0');
