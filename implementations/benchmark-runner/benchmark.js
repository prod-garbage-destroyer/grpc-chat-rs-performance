const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');

const MODE = process.env.BENCH_MODE || 'ws';
const TARGET_HOST = process.env.TARGET_HOST || 'nodejs-ws';
const TARGET_PORT = parseInt(process.env.TARGET_PORT || '8080', 10);
const CONCURRENCY = parseInt(process.env.CONCURRENCY || '1', 10);
const MESSAGE_COUNT = parseInt(process.env.MESSAGE_COUNT || '200', 10);
const OUTPUT_PATH = process.env.OUTPUT_PATH || '/artifacts/raw_logs.json';
const MAX_RUN_SECONDS = parseInt(process.env.MAX_RUN_SECONDS || '120', 10);
const LOG_SAMPLE_EVERY = Math.max(1, parseInt(process.env.LOG_SAMPLE_EVERY || '25', 10));
const GRPC_PROTO = process.env.GRPC_PROTO || '/proto/chat.proto';
const GRPC_PACKAGE = process.env.GRPC_PACKAGE || 'chat';
const GRPC_SERVICE = process.env.GRPC_SERVICE || 'Chat';
const GRPC_AUTH_SERVICE = process.env.GRPC_AUTH_SERVICE || 'Auth';

const now = () => Number(process.hrtime.bigint()) / 1_000_000;

const writeResult = (result) => {
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(result, null, 2));
};

const buildPayload = (id, senderId, recipientId) => ({
  id,
  sender_id: senderId,
  recipient_id: recipientId,
  content: 'hello world',
  timestamp: Date.now(),
  type: 0
});

const statsFromLatencies = (latencies) => {
  const sorted = [...latencies].sort((a, b) => a - b);
  const pick = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  const mean = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  const variance = latencies.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / latencies.length;
  return {
    count: latencies.length,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    mean,
    p50: pick(0.5),
    p95: pick(0.95),
    p99: pick(0.99),
    stddev: Math.sqrt(variance)
  };
};

const runWsBenchmark = async () => {
  const clients = [];
  const inflight = new Map();
  const latencies = [];
  let ackCount = 0;

  console.log(
    `[bench][ws] start target=${TARGET_HOST}:${TARGET_PORT} concurrency=${CONCURRENCY} messages=${MESSAGE_COUNT}`,
  );

  const connectClient = (index) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${TARGET_HOST}:${TARGET_PORT}`);
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });

  for (let i = 0; i < CONCURRENCY; i++) {
    clients.push(await connectClient(i));
  }

  clients.forEach((ws) => {
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'ACK' && inflight.has(msg.id)) {
          const start = inflight.get(msg.id);
          inflight.delete(msg.id);
          latencies.push(now() - start);
          ackCount += 1;

          if (ackCount % LOG_SAMPLE_EVERY === 0 || ackCount === MESSAGE_COUNT) {
            console.log(`[bench][ws] ack_progress acks=${ackCount}/${MESSAGE_COUNT}`);
          }
        }
      } catch (err) {
        // ignore
      }
    });
  });

  const startTime = now();
  const timeoutAt = startTime + MAX_RUN_SECONDS * 1000;
  for (let i = 0; i < MESSAGE_COUNT; i++) {
    const ws = clients[i % clients.length];
    const id = `msg-${i}`;
    const payload = buildPayload(id, `user-${i % clients.length}`, `user-${(i + 1) % clients.length}`);
    inflight.set(id, now());
    ws.send(JSON.stringify(payload));

    const sent = i + 1;
    if (sent % LOG_SAMPLE_EVERY === 0 || sent === MESSAGE_COUNT) {
      console.log(`[bench][ws] send_progress sent=${sent}/${MESSAGE_COUNT}`);
    }
  }

  while (inflight.size > 0) {
    if (now() > timeoutAt) {
      throw new Error(`WS benchmark timed out with ${inflight.size} inflight messages`);
    }
    await new Promise((r) => setTimeout(r, 5));
  }
  const endTime = now();

  clients.forEach((ws) => ws.close());

  const stats = statsFromLatencies(latencies);
  const durationSec = (endTime - startTime) / 1000;
  console.log(
    `[bench][ws] done throughput=${(MESSAGE_COUNT / durationSec).toFixed(2)} msg/s p95=${stats.p95.toFixed(2)} ms`,
  );

  return {
    mode: 'ws',
    messages: MESSAGE_COUNT,
    durationSec,
    throughput: MESSAGE_COUNT / durationSec,
    latencies: stats
  };
};

const runGrpcBenchmark = async () => {
  console.log(
    `[bench][grpc] start target=${TARGET_HOST}:${TARGET_PORT} concurrency=${CONCURRENCY} messages=${MESSAGE_COUNT}`,
  );

  const packageDef = protoLoader.loadSync(GRPC_PROTO, {
    keepCase: true,
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true
  });
  const descriptor = grpc.loadPackageDefinition(packageDef);
  const chatPkg = descriptor[GRPC_PACKAGE];
  const Client = chatPkg[GRPC_SERVICE];
  const AuthClient = chatPkg[GRPC_AUTH_SERVICE];
  const client = new Client(`${TARGET_HOST}:${TARGET_PORT}`, grpc.credentials.createInsecure());
  const authClient = new AuthClient(`${TARGET_HOST}:${TARGET_PORT}`, grpc.credentials.createInsecure());

  const username = `bench_user_${Math.random().toString(36).slice(2, 10)}`;
  const password = 'BenchPass_123!';
  const email = `${username}@example.com`;

  const secondaryUsername = `bench_user_${Math.random().toString(36).slice(2, 10)}`;
  const secondaryEmail = `${secondaryUsername}@example.com`;

  const register = (user, mail) => new Promise((resolve, reject) => {
    authClient.Register({ username: user, password, email: mail, display_name: user }, (err, res) => {
      if (err) return reject(err);
      resolve(res);
    });
  });

  const login = (user) => new Promise((resolve, reject) => {
    authClient.Login({ username: user, password }, (err, res) => {
      if (err) return reject(err);
      resolve(res);
    });
  });

  let token;
  let recipientId;
  try {
    const reg = await register(username, email);
    recipientId = reg.user_id;
    console.log(`[bench][grpc] registered recipient=${recipientId}`);
  } catch (err) {
    const log = err && err.message ? err.message : String(err);
    if (!log.toLowerCase().includes('already') && !log.toLowerCase().includes('exists')) {
      throw err;
    }
  }

  if (!recipientId) {
    const loginRes = await login(username);
    recipientId = loginRes.user_id;
    console.log(`[bench][grpc] reused recipient=${recipientId}`);
  }

  try {
    await register(secondaryUsername, secondaryEmail);
  } catch (err) {
    const log = err && err.message ? err.message : String(err);
    if (!log.toLowerCase().includes('already') && !log.toLowerCase().includes('exists')) {
      throw err;
    }
  }

  const loginRes = await login(secondaryUsername);
  token = loginRes.token;
  console.log(`[bench][grpc] auth token_ready user=${loginRes.user_id}`);

  const metadata = new grpc.Metadata();
  metadata.set('authorization', `Bearer ${token}`);

  const streams = [];
  const inflight = new Map();
  const latencies = [];
  let recvCount = 0;
  let benchmarkDone = false;

  for (let i = 0; i < CONCURRENCY; i++) {
    const stream = client.ChatStream(metadata);
    stream.on('data', (msg) => {
      const started = inflight.get(msg.id);
      if (typeof started === 'number') {
        latencies.push(now() - started);
        inflight.delete(msg.id);
        recvCount += 1;

        if (recvCount % LOG_SAMPLE_EVERY === 0 || recvCount === MESSAGE_COUNT) {
          console.log(`[bench][grpc] recv_progress recv=${recvCount}/${MESSAGE_COUNT}`);
        }
      }
    });
    stream.on('error', (err) => {
      const code = typeof err?.code === 'number' ? err.code : -1;
      const details = err?.details || err?.message || String(err);
      const benignAfterDone = benchmarkDone && (code === 1 || code === 4 || code === 14);

      if (benignAfterDone) {
        console.warn(`[bench][grpc] stream_closed code=${code} details=${details}`);
        return;
      }

      throw err;
    });
    streams.push(stream);
  }

  const startTime = now();
  const timeoutAt = startTime + MAX_RUN_SECONDS * 1000;
  for (let i = 0; i < MESSAGE_COUNT; i++) {
    const stream = streams[i % streams.length];
    const id = `msg-${i}`;
    inflight.set(id, now());
    stream.write(buildPayload(id, loginRes.user_id, recipientId));

    const sent = i + 1;
    if (sent % LOG_SAMPLE_EVERY === 0 || sent === MESSAGE_COUNT) {
      console.log(`[bench][grpc] send_progress sent=${sent}/${MESSAGE_COUNT}`);
    }
  }

  while (inflight.size > 0) {
    if (now() > timeoutAt) {
      throw new Error(`gRPC benchmark timed out with ${inflight.size} inflight messages`);
    }
    await new Promise((r) => setTimeout(r, 5));
  }
  const endTime = now();
  benchmarkDone = true;

  streams.forEach((stream) => stream.end());
  client.close();
  authClient.close();

  const stats = statsFromLatencies(latencies);
  const durationSec = (endTime - startTime) / 1000;
  console.log(
    `[bench][grpc] done throughput=${(MESSAGE_COUNT / durationSec).toFixed(2)} msg/s p95=${stats.p95.toFixed(2)} ms`,
  );

  return {
    mode: 'grpc',
    messages: MESSAGE_COUNT,
    durationSec,
    throughput: MESSAGE_COUNT / durationSec,
    latencies: stats
  };
};

const main = async () => {
  const run = MODE === 'grpc' ? runGrpcBenchmark : runWsBenchmark;
  console.log(`[bench] mode=${MODE} output=${OUTPUT_PATH}`);
  const result = await run();
  writeResult(result);
  console.log(`[bench] wrote ${OUTPUT_PATH}`);
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
