import http from 'http';
import type { AddressInfo } from 'net';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { prisma } from '../config/prisma';
import { matchSimulator } from '../modules/matches/matchSimulator';
import { DEFAULT_MAX_BUFFERED_BYTES, safeSend, type TrackedClient } from '../realtime/matchRooms';
import { attachWebSocketServer, type WsHubHandle } from '../realtime/wsServer';
import type { WsBallMessage } from '../realtime/events';

const MATCH_A = `ws-test-a-${Date.now()}`;
const MATCH_B = `ws-test-b-${Date.now()}`;

function fixedOutcome(runs: number, label: string) {
  return {
    runs,
    extras: 0,
    extraType: null,
    isLegal: true,
    wicket: false,
    dismissalType: null,
    commentary: label,
  };
}

function waitForOpen(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    if (ws.readyState === WebSocket.OPEN) {
      resolve();
      return;
    }
    const onOpen = () => {
      cleanup();
      resolve();
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      ws.off('open', onOpen);
      ws.off('error', onError);
    };
    ws.once('open', onOpen);
    ws.once('error', onError);
  });
}

function expectUpgradeRejection(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timeout = setTimeout(() => {
      ws.terminate();
      reject(new Error(`Timed out waiting for rejection on ${url}`));
    }, 5000);

    ws.once('unexpected-response', (_req, res) => {
      clearTimeout(timeout);
      res.resume();
      ws.terminate();
      resolve(res.statusCode ?? 0);
    });
    ws.once('open', () => {
      clearTimeout(timeout);
      ws.close();
      reject(new Error(`Expected rejection but connection opened for ${url}`));
    });
    ws.once('error', () => {
      // handled by unexpected-response
    });
  });
}

function collectMessages(
  ws: WebSocket,
  expectedCount: number,
  timeoutMs = 5000,
): Promise<Array<{ msg: WsBallMessage; receivedAt: number }>> {
  return new Promise((resolve, reject) => {
    const collected: Array<{ msg: WsBallMessage; receivedAt: number }> = [];
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(
        new Error(
          `Expected ${expectedCount} message(s), received ${collected.length}: [${collected.map((c) => c.msg.seq).join(',')}]`,
        ),
      );
    }, timeoutMs);

    const onMsg = (data: WebSocket.RawData) => {
      const msg = JSON.parse(data.toString()) as WsBallMessage;
      collected.push({ msg, receivedAt: Date.now() });
      if (collected.length >= expectedCount) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(collected);
      }
    };

    ws.on('message', onMsg);
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntil(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Condition timed out');
    }
    await delay(15);
  }
}

describe('Real-time WebSocket infrastructure (/ws)', () => {
  let server: http.Server;
  let wsHub: WsHubHandle;
  let baseUrl: string;

  beforeAll(async () => {
    await prisma.match.create({
      data: {
        id: MATCH_A,
        title: 'WS Test Match A',
        teamA: 'India',
        teamB: 'Australia',
        venue: 'WS Arena A',
        scheduledAt: new Date(),
        status: 'LIVE',
        overs: 20,
        currentInnings: 1,
        innings: {
          create: { inningsNumber: 1, battingTeam: 'India', bowlingTeam: 'Australia' },
        },
      },
    });
    await prisma.match.create({
      data: {
        id: MATCH_B,
        title: 'WS Test Match B',
        teamA: 'England',
        teamB: 'South Africa',
        venue: 'WS Arena B',
        scheduledAt: new Date(),
        status: 'LIVE',
        overs: 20,
        currentInnings: 1,
        innings: {
          create: { inningsNumber: 1, battingTeam: 'England', bowlingTeam: 'South Africa' },
        },
      },
    });

    const app = createApp();
    server = http.createServer(app);
    wsHub = attachWebSocketServer(server, {
      path: '/ws',
      heartbeatIntervalMs: 60_000,
      replayPageSize: 2, // force multi-page replay testing
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `ws://127.0.0.1:${addr.port}/ws`;
  });

  afterAll(async () => {
    matchSimulator.stop(MATCH_A);
    matchSimulator.stop(MATCH_B);
    await wsHub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.match.deleteMany({ where: { id: { in: [MATCH_A, MATCH_B] } } });
    await prisma.$disconnect();
  });

  it('1, 2 & 3. connects at /ws and rejects missing/invalid matchId and invalid since', async () => {
    expect(await expectUpgradeRejection(baseUrl)).toBe(400);
    expect(await expectUpgradeRejection(`${baseUrl}?matchId=does-not-exist-999`)).toBe(404);
    expect(await expectUpgradeRejection(`${baseUrl}?matchId=${MATCH_A}&since=-1`)).toBe(400);
    expect(await expectUpgradeRejection(`${baseUrl}?matchId=${MATCH_A}&since=abc`)).toBe(400);
    expect(await expectUpgradeRejection(`${baseUrl}?matchId=${MATCH_A}&since=1.5`)).toBe(400);

    const ws = new WebSocket(`${baseUrl}?matchId=${MATCH_A}`);
    await waitForOpen(ws);
    expect(wsHub.getClientCount(MATCH_A)).toBe(1);
    ws.close();
    await waitUntil(() => wsHub.getClientCount(MATCH_A) === 0);
  });

  it('4 & 5. broadcasts exact ball contract to single and multiple clients', async () => {
    const c1 = new WebSocket(`${baseUrl}?matchId=${MATCH_A}`);
    const c2 = new WebSocket(`${baseUrl}?matchId=${MATCH_A}`);
    await Promise.all([waitForOpen(c1), waitForOpen(c2)]);

    const p1 = collectMessages(c1, 1);
    const p2 = collectMessages(c2, 1);

    await matchSimulator.simulateNextBall(MATCH_A, {
      continuous: false,
      forcedOutcome: fixedOutcome(4, 'Live WS Four'),
    });

    const [[r1], [r2]] = await Promise.all([p1, p2]);
    expect(r1.msg).toMatchObject({
      type: 'ball',
      seq: 1,
      matchId: MATCH_A,
      overNumber: 1,
      ballNumber: 1,
      runs: 4,
      replayed: false,
    });
    expect(r1.msg.inningsId).toBeTypeOf('string');
    expect(r2.msg.seq).toBe(1);
    expect(r2.msg.runs).toBe(4);

    c1.close();
    c2.close();
    await waitUntil(() => wsHub.getClientCount(MATCH_A) === 0);
  });

  it('7. isolates events per match room', async () => {
    const clientA = new WebSocket(`${baseUrl}?matchId=${MATCH_A}`);
    const clientB = new WebSocket(`${baseUrl}?matchId=${MATCH_B}`);
    await Promise.all([waitForOpen(clientA), waitForOpen(clientB)]);

    const aReceived: WsBallMessage[] = [];
    const bReceived: WsBallMessage[] = [];
    clientA.on('message', (d) => aReceived.push(JSON.parse(d.toString())));
    clientB.on('message', (d) => bReceived.push(JSON.parse(d.toString())));

    await matchSimulator.simulateNextBall(MATCH_B, {
      continuous: false,
      forcedOutcome: fixedOutcome(6, 'Match B Six'),
    });

    await waitUntil(() => bReceived.length === 1);
    await delay(100);

    expect(aReceived).toHaveLength(0);
    expect(bReceived[0]).toMatchObject({ matchId: MATCH_B, seq: 1, runs: 6 });

    clientA.close();
    clientB.close();
    await waitUntil(() => wsHub.getClientCount() === 0);
  });

  it('8, 9, 10, 11 & 13. replays missed balls across multiple pages strictly after since, then transitions cleanly to live', async () => {
    // MATCH_A currently has seq 1. Generate seq 2, 3, 4, 5 while disconnected.
    for (let i = 2; i <= 5; i++) {
      await matchSimulator.simulateNextBall(MATCH_A, {
        continuous: false,
        forcedOutcome: fixedOutcome(i % 2, `Historical ball ${i}`),
      });
    }

    const ws = new WebSocket(`${baseUrl}?matchId=${MATCH_A}&since=2`);
    const replayPromise = collectMessages(ws, 3);
    await waitForOpen(ws);

    const replayed = await replayPromise;
    expect(replayed.map((r) => r.msg.seq)).toEqual([3, 4, 5]);
    expect(replayed.every((r) => r.msg.replayed === true)).toBe(true);

    // Wait briefly for replay -> live flip, then send live ball seq 6.
    await delay(50);
    const livePromise = collectMessages(ws, 1);
    await matchSimulator.simulateNextBall(MATCH_A, {
      continuous: false,
      forcedOutcome: fixedOutcome(6, 'Post-replay live six'),
    });

    const [live] = await livePromise;
    expect(live.msg.seq).toBe(6);
    expect(live.msg.replayed).toBe(false);

    ws.close();
    await waitUntil(() => wsHub.getClientCount(MATCH_A) === 0);
  });

  it('12. handles simultaneous live ball generation during replay with zero gaps and zero duplicates', async () => {
    // MATCH_A currently has seq 1..6. Connect at since=0 while firing seq 7, 8, 9 concurrently.
    const ws = new WebSocket(`${baseUrl}?matchId=${MATCH_A}&since=0`);
    const allPromise = collectMessages(ws, 9, 7000);

    const emitLive = async () => {
      await matchSimulator.simulateNextBall(MATCH_A, {
        continuous: false,
        forcedOutcome: fixedOutcome(1, 'Concurrent 7'),
      });
      await matchSimulator.simulateNextBall(MATCH_A, {
        continuous: false,
        forcedOutcome: fixedOutcome(2, 'Concurrent 8'),
      });
      await matchSimulator.simulateNextBall(MATCH_A, {
        continuous: false,
        forcedOutcome: fixedOutcome(4, 'Concurrent 9'),
      });
    };

    await Promise.all([waitForOpen(ws).then(() => emitLive()), allPromise]);
    const received = await allPromise;
    const seqs = received.map((r) => r.msg.seq);

    expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(new Set(seqs).size).toBe(9);

    ws.close();
    await waitUntil(() => wsHub.getClientCount(MATCH_A) === 0);
  });

  it('14 & 15. supports disconnect -> reconnect replay and cleans up room state', async () => {
    const first = new WebSocket(`${baseUrl}?matchId=${MATCH_A}`);
    await waitForOpen(first);

    const firstLive = collectMessages(first, 1);
    await matchSimulator.simulateNextBall(MATCH_A, {
      continuous: false,
      forcedOutcome: fixedOutcome(1, 'Before disconnect seq 10'),
    });
    const [ball10] = await firstLive;
    expect(ball10.msg.seq).toBe(10);

    first.close();
    await waitUntil(() => wsHub.getClientCount(MATCH_A) === 0);

    // Missed while disconnected: seq 11 & 12
    await matchSimulator.simulateNextBall(MATCH_A, {
      continuous: false,
      forcedOutcome: fixedOutcome(4, 'Missed seq 11'),
    });
    await matchSimulator.simulateNextBall(MATCH_A, {
      continuous: false,
      forcedOutcome: fixedOutcome(6, 'Missed seq 12'),
    });

    const reconnected = new WebSocket(`${baseUrl}?matchId=${MATCH_A}&since=${ball10.msg.seq}`);
    const missedPromise = collectMessages(reconnected, 2);
    await waitForOpen(reconnected);
    const missed = await missedPromise;
    expect(missed.map((m) => m.msg.seq)).toEqual([11, 12]);

    reconnected.close();
    await waitUntil(() => wsHub.getClientCount(MATCH_A) === 0);
    expect(wsHub.rooms.getClientCount(MATCH_A)).toBe(0);
  });

  it('6 & 18. delivers every live ball to 50 simultaneous clients within 1000ms', async () => {
    const CLIENT_COUNT = 50;
    const clients = Array.from(
      { length: CLIENT_COUNT },
      () => new WebSocket(`${baseUrl}?matchId=${MATCH_A}`),
    );
    await Promise.all(clients.map((ws) => waitForOpen(ws)));
    expect(wsHub.getClientCount(MATCH_A)).toBe(CLIENT_COUNT);

    const listeners = clients.map((ws) => collectMessages(ws, 1, 5000));
    const emitStart = Date.now();
    const emitted = await matchSimulator.simulateNextBall(MATCH_A, {
      continuous: false,
      forcedOutcome: fixedOutcome(4, '50-client fanout boundary'),
    });

    const results = await Promise.all(listeners);
    const latencies = results.map(([item]) => item.receivedAt - emitStart);
    const maxLatency = Math.max(...latencies);

    expect(results).toHaveLength(CLIENT_COUNT);
    for (const [item] of results) {
      expect(item.msg.seq).toBe(emitted.ball.seq);
      expect(item.msg.runs).toBe(4);
    }
    expect(maxLatency).toBeLessThan(1000);

    for (const ws of clients) ws.close();
    await waitUntil(() => wsHub.getClientCount(MATCH_A) === 0);
  });

  it('16. detects and terminates dead connections via heartbeat ping/pong', async () => {
    const hbServer = http.createServer(createApp());
    const hbHub = attachWebSocketServer(hbServer, {
      path: '/ws',
      heartbeatIntervalMs: 60,
      matchExists: async () => true,
    });

    await new Promise<void>((resolve) => hbServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = hbServer.address() as AddressInfo;

    const deadWs = new WebSocket(`ws://127.0.0.1:${addr.port}/ws?matchId=demo`, {
      autoPong: false,
    });
    await waitForOpen(deadWs);
    expect(hbHub.getClientCount('demo')).toBe(1);

    // Client ignores ping frames, so heartbeat removes it within ~2 intervals.
    await waitUntil(() => hbHub.getClientCount('demo') === 0, 2000);
    deadWs.terminate();

    await hbHub.close();
    await new Promise<void>((resolve) => hbServer.close(() => resolve()));
  });

  it('17. terminates stalled slow consumers whose bufferedAmount exceeds threshold', () => {
    let terminated = false;
    let sendCalled = false;

    const fakeWs = {
      readyState: WebSocket.OPEN,
      bufferedAmount: DEFAULT_MAX_BUFFERED_BYTES + 1,
      send: () => {
        sendCalled = true;
      },
      terminate: () => {
        terminated = true;
      },
    } as unknown as WebSocket;

    const client: TrackedClient = {
      id: 99,
      matchId: MATCH_A,
      ws: fakeWs,
      state: 'live',
      lastSentSeq: 0,
      queue: [],
      isAlive: true,
      maxBufferedBytes: DEFAULT_MAX_BUFFERED_BYTES,
    };

    const ok = safeSend(client, '{"type":"ball"}', { terminateOnSlowConsumer: true });
    expect(ok).toBe(false);
    expect(sendCalled).toBe(false);
    expect(terminated).toBe(true);
    expect(client.state).toBe('closed');
  });
});
