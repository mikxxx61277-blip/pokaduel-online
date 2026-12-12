'use strict';
const assert = require('node:assert/strict');
const { once } = require('node:events');
const WebSocket = require('ws');
async function main() {
  const server = new WebSocket.Server({ host: '127.0.0.1', port: 0 });
  let client;
  const timer = setTimeout(() => { console.error('LOCAL_WS_TIMEOUT'); process.exit(1); }, 10000);
  try {
    await once(server, 'listening');
    server.on('connection', socket => socket.on('message', data => socket.send(data)));
    client = new WebSocket('ws://127.0.0.1:' + server.address().port);
    await once(client, 'open');
    const reply = once(client, 'message');
    client.send('pokaduel-reconstruction');
    assert.equal(String((await reply)[0]), 'pokaduel-reconstruction');
    console.log('LOCAL_WS_ECHO_OK');
  } finally {
    if (client) client.terminate();
    for (const socket of server.clients) socket.terminate();
    await new Promise(resolve => server.close(resolve));
    clearTimeout(timer);
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
