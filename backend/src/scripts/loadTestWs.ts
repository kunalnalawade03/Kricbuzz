import WebSocket from 'ws';
import type { WsBallMessage } from '../realtime/events';

const WS_URL = process.env.LOAD_TEST_WS_URL ?? 'ws://localhost:4000/ws';
const API_URL = process.env.LOAD_TEST_API_URL ?? 'http://localhost:4000/api';
const MATCH_ID = process.env.LOAD_TEST_MATCH_ID ?? 'demo';
const CLIENT_COUNT = Number(process.env.LOAD_TEST_CLIENTS ?? 50);
const EXPECTED_BALLS = Number(process.env.LOAD_TEST_BALLS ?? 2);
const TIMEOUT_MS = Number(process.env.LOAD_TEST_TIMEOUT_MS ?? 15_000);

interface ClientStats {
  id: number;
  connected: boolean;
  received: Array<{ seq: number; receivedAt: number; createdAtMs: number; latencyMs: number }>;
  duplicates: number;
  error?: string;
}

function connectClient(id: number, since: number): Promise<{ ws: WebSocket; stats: ClientStats }> {
  return new Promise((resolve) => {
    const stats: ClientStats = {
      id,
      connected: false,
      received: [],
      duplicates: 0,
    };
    const seen = new Set<number>();
    const url = `${WS_URL}?matchId=${encodeURIComponent(MATCH_ID)}&since=${since}`;
    const ws = new WebSocket(url);

    const timer = setTimeout(() => {
      if (!stats.connected) {
        stats.error = 'Connection timeout';
        ws.terminate();
        resolve({ ws, stats });
      }
    }, 5000);

    ws.on('open', () => {
      clearTimeout(timer);
      stats.connected = true;
      resolve({ ws, stats });
    });

    ws.on('message', (raw) => {
      const receivedAt = Date.now();
      try {
        const msg = JSON.parse(raw.toString()) as WsBallMessage;
        if (msg.type !== 'ball') return;
        if (seen.has(msg.seq)) {
          stats.duplicates += 1;
          return;
        }
        seen.add(msg.seq);
        const createdAtMs = Date.parse(msg.createdAt);
        const latencyMs = Number.isFinite(createdAtMs) ? Math.max(0, receivedAt - createdAtMs) : -1;
        stats.received.push({ seq: msg.seq, receivedAt, createdAtMs, latencyMs });
      } catch {
        // ignore malformed message
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timer);
      if (!stats.connected) {
        stats.error = err.message;
        resolve({ ws, stats });
      }
    });
  });
}

async function runLoadTest(): Promise<void> {
  const detailResp = await fetch(`${API_URL}/matches/${encodeURIComponent(MATCH_ID)}`);
  if (!detailResp.ok) {
    throw new Error(`Failed to fetch match ${MATCH_ID}: HTTP ${detailResp.status}`);
  }
  const detail = (await detailResp.json()) as { match: { lastSeq: number } };
  const startSince = detail.match.lastSeq;

  console.log(
    `Starting WebSocket load test: ${CLIENT_COUNT} clients on match "${MATCH_ID}" (since=${startSince}), waiting for ${EXPECTED_BALLS} ball(s)...`,
  );

  const connections = await Promise.all(
    Array.from({ length: CLIENT_COUNT }, (_, i) => connectClient(i + 1, startSince)),
  );
  const connected = connections.filter((c) => c.stats.connected);

  if (connected.length !== CLIENT_COUNT) {
    for (const c of connections) c.ws.close();
    throw new Error(`Only ${connected.length}/${CLIENT_COUNT} clients connected.`);
  }

  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    const done = connected.every((c) => c.stats.received.length >= EXPECTED_BALLS);
    if (done) break;
    await new Promise((r) => setTimeout(r, 50));
  }

  // Close all sockets cleanly.
  for (const c of connections) {
    c.ws.close();
  }

  // Determine the canonical sequence set observed across clients (first EXPECTED_BALLS deliveries).
  const expectedSeqs = Array.from({ length: EXPECTED_BALLS }, (_, i) => startSince + i + 1);
  let successfulDeliveries = 0;
  let failedDeliveries = 0;
  let missingSeqCount = 0;
  let duplicateSeqCount = 0;
  const allLatencies: number[] = [];
  const perSeqSpread: Map<number, number[]> = new Map();

  for (const { stats } of connected) {
    duplicateSeqCount += stats.duplicates;
    const gotSet = new Set(stats.received.map((r) => r.seq));
    for (const seq of expectedSeqs) {
      if (gotSet.has(seq)) {
        successfulDeliveries += 1;
        const entry = stats.received.find((r) => r.seq === seq)!;
        if (entry.latencyMs >= 0) allLatencies.push(entry.latencyMs);
        const list = perSeqSpread.get(seq) ?? [];
        list.push(entry.receivedAt);
        perSeqSpread.set(seq, list);
      } else {
        failedDeliveries += 1;
        missingSeqCount += 1;
      }
    }
  }

  const avgLatency =
    allLatencies.length > 0
      ? allLatencies.reduce((a, b) => a + b, 0) / allLatencies.length
      : -1;
  const maxLatency = allLatencies.length > 0 ? Math.max(...allLatencies) : -1;

  let maxFanoutSpreadMs = 0;
  for (const timestamps of perSeqSpread.values()) {
    if (timestamps.length > 1) {
      const spread = Math.max(...timestamps) - Math.min(...timestamps);
      if (spread > maxFanoutSpreadMs) maxFanoutSpreadMs = spread;
    }
  }

  console.log('\n=== 50-Client WebSocket Load Test Results ===');
  console.log(`Target URL:            ${WS_URL}?matchId=${MATCH_ID}&since=${startSince}`);
  console.log(`Expected sequences:    ${expectedSeqs.join(', ')}`);
  console.log(`Connected clients:     ${connected.length}/${CLIENT_COUNT}`);
  console.log(`Successful deliveries: ${successfulDeliveries}/${CLIENT_COUNT * EXPECTED_BALLS}`);
  console.log(`Failed deliveries:     ${failedDeliveries}`);
  console.log(`Missing seq count:     ${missingSeqCount}`);
  console.log(`Duplicate seq count:   ${duplicateSeqCount}`);
  console.log(`Average latency (ms):  ${avgLatency.toFixed(2)}`);
  console.log(`Maximum latency (ms):  ${maxLatency.toFixed(2)}`);
  console.log(`Max fan-out spread:    ${maxFanoutSpreadMs}ms`);

  const passed =
    connected.length === CLIENT_COUNT &&
    failedDeliveries === 0 &&
    missingSeqCount === 0 &&
    duplicateSeqCount === 0 &&
    maxLatency >= 0 &&
    maxLatency <= 1000;

  console.log(`Status:                ${passed ? 'PASS' : 'FAIL'}`);
  if (!passed) {
    process.exit(1);
  }
}

runLoadTest().catch((err) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
