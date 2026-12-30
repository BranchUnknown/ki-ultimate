'use strict';

const http = require('node:http');
const {WebSocket, WebSocketServer} = require('ws');
const rift = require('./rift.js');   // Rift invasions: rift rooms and their priority list
const {validMessage} = require('./messages.js');

const rooms = new Map();
const maxRooms = 64;
const roomLifetime = 15 * 60 * 1000;
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const server = http.createServer((request, response) => {
  if (rift.http(request, response, rooms)) return;
  if (request.method === 'GET' && request.url === '/api/netplay/rooms') {
    const openRooms = [];
    for (const [id, room] of rooms) {
      if (room.public && !room.guest && room.host.readyState === WebSocket.OPEN) {
        openRooms.push({id, name: room.name, inputDelay: room.inputDelay});
      }
    }
    response.writeHead(200, {'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*'});
    response.end(JSON.stringify(openRooms));
    return;
  }
  const healthy = request.method === 'GET' && request.url === '/health';
  response.writeHead(healthy ? 200 : 404, {'Content-Type': 'text/plain', 'Cache-Control': 'no-store'});
  response.end(healthy ? 'ok\n' : 'Not found\n');
});
const sockets = new WebSocketServer({noServer: true, maxPayload: 512});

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
    if (role === 'host' && !peer && !binary && rift.update(room, data)) return;   // a rift host's new card
    if (!binary && room.rift && rift.result(room, id, role, data)) return;   // a rift fight's result for the leaderboards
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
  const isPublic = url.searchParams.get('public') === '1';
  const available = role === 'host' ? !room && rooms.size < maxRooms
    : role === 'guest' && room && !room.guest && (!isPublic || room.public) && room.host.readyState === WebSocket.OPEN;
  if (url.pathname !== '/api/netplay' || !idPattern.test(id || '') || !available || !rift.allowed(url, role, room)) {
    if (url.pathname === '/api/netplay' && idPattern.test(id || '')) {
      console.info('Upgrade rejected:', role === 'host' || role === 'guest' ? role : 'unknown',
        'room present:', Boolean(room), 'active rooms:', rooms.size);
    }
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  sockets.handleUpgrade(request, socket, head, player => {
    if (role === 'host') {
      const entry = {host: player, public: isPublic};
      if (isPublic) {
        const name = url.searchParams.get('name') || '';
        const delay = url.searchParams.get('inputDelay') || '';
        entry.name = /^[\p{L}\p{N} ._-]{1,16}$/u.test(name) ? name.trim() : '';
        entry.inputDelay = /^[0-8]$/.test(delay) ? Number(delay) : 3;
      }
      // a rift stays open as long as its run goes on (the heartbeat drops it if the host goes silent)
      if (!rift.describe(entry, url)) entry.timeout = setTimeout(() => closeRoom(id, entry, 'Room expired'), roomLifetime);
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
