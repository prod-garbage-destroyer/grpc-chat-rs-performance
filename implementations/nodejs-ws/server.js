const WebSocket = require('ws');

const wss = new WebSocket.Server({ port: 8080 });
const connectedClients = new Set();
let totalMessages = 0;
let totalAcks = 0;

const describeClient = (ws) => {
  const addr = ws._socket?.remoteAddress || 'unknown';
  const port = ws._socket?.remotePort || 'n/a';
  return `${addr}:${port}`;
};

setInterval(() => {
  console.log(
    `[ws] heartbeat clients=${connectedClients.size} messages=${totalMessages} acks=${totalAcks}`,
  );
}, 5000);

wss.on('connection', (ws) => {
  connectedClients.add(ws);
  console.log(`[ws] connected ${describeClient(ws)} active=${connectedClients.size}`);

  ws.on('close', () => {
    connectedClients.delete(ws);
    console.log(`[ws] disconnected ${describeClient(ws)} active=${connectedClients.size}`);
  });

  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      totalMessages += 1;
      console.log(`[ws] recv id=${data.id} sender=${data.sender_id} type=${data.type}`);

      wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify(data));
        }
      });

      ws.send(JSON.stringify({ type: 'ACK', id: data.id }));
      totalAcks += 1;
      console.log(`[ws] ack id=${data.id}`);
    } catch (err) {
      console.error('[ws] invalid_json', err);
    }
  });
});

console.log('[ws] server_running ws://0.0.0.0:8080');
