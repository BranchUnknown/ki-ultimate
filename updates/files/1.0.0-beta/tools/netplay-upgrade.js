'use strict';

const http = require('node:http');

function forwardUpgrade(request, client, clientHead, target, pathname) {
  const upstream = http.request({
    hostname: target.hostname, port: target.port, path: pathname,
    headers: {
      host: target.host, origin: target.origin, upgrade: 'websocket', connection: 'Upgrade',
      'sec-websocket-key': request.headers['sec-websocket-key'] || '',
      'sec-websocket-version': request.headers['sec-websocket-version'] || ''
    }
  });
  upstream.on('upgrade', (reply, peer, peerHead) => {
    client.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      'Sec-WebSocket-Accept: ' + reply.headers['sec-websocket-accept'] + '\r\n\r\n');
    if (peerHead.length) client.write(peerHead);
    if (clientHead.length) peer.write(clientHead);
    peer.on('error', () => client.destroy());
    peer.on('close', () => client.destroy());
    client.on('close', () => peer.destroy());
    client.pipe(peer).pipe(client);
  });
  client.on('error', () => upstream.destroy());
  client.on('close', () => upstream.destroy());
  upstream.on('response', reply => {
    reply.resume();
    client.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
  });
  upstream.on('error', () => client.destroy());
  upstream.end();
}

function guestPath(request, origin) {
  if (request.headers.origin !== origin || request.headers.upgrade?.toLowerCase() !== 'websocket' ||
      !request.url.startsWith('/api/netplay?')) return null;
  const url = new URL(origin + request.url);
  const room = url.searchParams.get('room');
  if (url.searchParams.get('role') !== 'guest' ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(room || '')) return null;
  return '/api/netplay?role=guest&room=' + room;
}

module.exports = {forwardUpgrade, guestPath};
