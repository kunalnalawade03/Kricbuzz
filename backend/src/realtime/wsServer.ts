import type http from 'http';
import type { Duplex } from 'stream';
import { WebSocket, WebSocketServer } from 'ws';
import { prisma } from '../config/prisma';
import { formatBallEvent, type WsBallMessage } from './events';
import { SimulatorEventBus, type RealtimeEventBus } from './eventBus';
import { matchEventPublisher } from './matchEventPublisher';
import {
  DEFAULT_MAX_BUFFERED_BYTES,
  MatchRoomManager,
  safeSend,
  type TrackedClient,
} from './matchRooms';
import { DEFAULT_REPLAY_PAGE_SIZE, replayBallsFromDb } from './replayService';

export interface WsServerOptions {
  /** Path for native WebSocket upgrades. Defaults to "/ws". */
  path?: string;
  /** Heartbeat ping/pong interval in milliseconds. Defaults to 30000ms. */
  heartbeatIntervalMs?: number;
  /** Maximum buffered outbound bytes before treating a client as a stalled slow consumer. */
  maxBufferedBytes?: number;
  /** Page size used when replaying missed deliveries from PostgreSQL. */
  replayPageSize?: number;
  /** Optional custom event bus (defaults to in-process matchSimulator EventEmitter). */
  eventBus?: RealtimeEventBus;
  /** Optional match existence validator (defaults to Prisma lookup). */
  matchExists?: (matchId: string) => Promise<boolean>;
}

export interface WsHubHandle {
  wss: WebSocketServer;
  rooms: MatchRoomManager;
  getClientCount: (matchId?: string) => number;
  close: () => Promise<void>;
}

function rejectUpgrade(socket: Duplex, statusCode: number, reason: string): void {
  if (!socket.destroyed) {
    socket.write(
      `HTTP/1.1 ${statusCode} ${reason}\r\nConnection: close\r\nContent-Type: text/plain\r\n\r\n${reason}`,
    );
    socket.destroy();
  }
}

function parseNonNegativeInt(raw: string | null): number | null {
  if (raw === null) return null;
  if (!/^\d+$/.test(raw)) return Number.NaN;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : Number.NaN;
}

/**
 * Attaches a native `ws` WebSocket server to an existing HTTP server at `/ws?matchId=<id>&since=<seq>`.
 *
 * Race-condition-free replay-to-live transition:
 * 1. Client joins match room synchronously in state `'replaying'` (incoming live events queue).
 * 2. Missed deliveries strictly after `since` are streamed page-by-page from PostgreSQL (`seq ASC`).
 * 3. Any gap between DB cursor and first queued live event is fetched from PostgreSQL before flushing.
 * 4. Queued live events are sorted ascending, deduplicated against `lastSentSeq`, and flushed synchronously.
 * 5. Client state flips atomically to `'live'` in the same JS turn (no gaps, no duplicates).
 */
export function attachWebSocketServer(
  server: http.Server,
  options: WsServerOptions = {},
): WsHubHandle {
  const wsPath = options.path ?? '/ws';
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 30_000;
  const maxBufferedBytes = options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
  const replayPageSize = options.replayPageSize ?? DEFAULT_REPLAY_PAGE_SIZE;
  const eventBus = options.eventBus ?? new SimulatorEventBus();
  const matchExists =
    options.matchExists ??
    (async (matchId: string) => {
      const found = await prisma.match.findUnique({
        where: { id: matchId },
        select: { id: true },
      });
      return Boolean(found);
    });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 64 * 1024, // 64 KiB cap protects against oversized malicious frames
  });
  const rooms = new MatchRoomManager();
  let nextClientId = 1;

  // Single subscription to the ball event bus regardless of connected client count.
  const unsubscribeBall = eventBus.subscribeBall((event) => {
    const message = formatBallEvent(event, false);
    rooms.broadcastBall(message);
  });

  // Single subscription for predictions, leaderboard, chat, and async AI commentary events.
  const unsubscribeMatchEvents = matchEventPublisher.subscribe((event) => {
    rooms.broadcastMatchEvent(event);
  });

  const heartbeatTimer = setInterval(() => {
    for (const client of rooms.getAllClients()) {
      if (client.state === 'closed' || client.ws.readyState !== WebSocket.OPEN) {
        rooms.leave(client.matchId, client);
        continue;
      }

      if (!client.isAlive) {
        client.state = 'closed';
        client.queue.length = 0;
        rooms.leave(client.matchId, client);
        client.ws.terminate();
        continue;
      }

      client.isAlive = false;
      try {
        client.ws.ping();
      } catch {
        client.state = 'closed';
        rooms.leave(client.matchId, client);
        client.ws.terminate();
      }
    }
  }, heartbeatIntervalMs);
  heartbeatTimer.unref?.();

  async function runReplayAndGoLive(client: TrackedClient, since: number): Promise<void> {
    const sendReplayed = (message: WsBallMessage): boolean => {
      if (client.state === 'closed' || client.ws.readyState !== WebSocket.OPEN) {
        return false;
      }
      if (message.seq <= client.lastSentSeq) {
        return true;
      }
      const sent = safeSend(client, JSON.stringify(message), { terminateOnSlowConsumer: true });
      if (!sent) {
        return false;
      }
      client.lastSentSeq = message.seq;
      return true;
    };

    try {
      await replayBallsFromDb({
        matchId: client.matchId,
        since,
        pageSize: replayPageSize,
        onBall: sendReplayed,
      });

      // Handle any rare gap where queued live events start beyond lastSentSeq + 1
      // (for example, external commits or rapid replay bursts).
      while (client.state === 'replaying') {
        if (client.queue.length > 0) {
          client.queue.sort((a, b) => a.seq - b.seq);
          const earliestQueuedSeq = client.queue[0].seq;
          if (earliestQueuedSeq > client.lastSentSeq + 1) {
            const recovered = await replayBallsFromDb({
              matchId: client.matchId,
              since: client.lastSentSeq,
              beforeSeq: earliestQueuedSeq,
              pageSize: replayPageSize,
              onBall: sendReplayed,
            });
            // Only retry the gap check if PostgreSQL actually yielded missing rows
            // (prevents a spin loop if a non-contiguous seq ever occurred).
            if (recovered > 0) {
              continue;
            }
          }
        }

        // Flush queued live events and switch to 'live' synchronously (single JS event-loop turn).
        const queued = client.queue.splice(0, client.queue.length);
        queued.sort((a, b) => a.seq - b.seq);

        for (const msg of queued) {
          if (client.state !== 'replaying') {
            return;
          }
          if (msg.seq <= client.lastSentSeq) {
            continue;
          }
          const sent = safeSend(client, JSON.stringify(msg), { terminateOnSlowConsumer: true });
          if (!sent) {
            return;
          }
          client.lastSentSeq = msg.seq;
        }

        if (client.queue.length === 0 && client.state === 'replaying') {
          client.state = 'live';
        }
      }
    } catch (err) {
      console.error(`[WS:${client.matchId}] Replay failed for client #${client.id}:`, err);
      client.state = 'closed';
      client.queue.length = 0;
      rooms.leave(client.matchId, client);
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.close(1011, 'Replay error');
      }
    }
  }

  function handleConnection(ws: WebSocket, matchId: string, since: number | null): void {
    const client: TrackedClient = {
      id: nextClientId++,
      matchId,
      ws,
      // Register synchronously BEFORE any async DB replay so no live ball event can slip past.
      state: since !== null ? 'replaying' : 'live',
      lastSentSeq: since !== null ? since : -1,
      queue: [],
      isAlive: true,
      maxBufferedBytes,
    };

    rooms.join(matchId, client);

    const cleanup = () => {
      if (client.state === 'closed') return;
      client.state = 'closed';
      client.queue.length = 0;
      rooms.leave(matchId, client);
    };

    ws.on('pong', () => {
      client.isAlive = true;
    });
    ws.on('close', cleanup);
    ws.on('error', cleanup);

    if (since !== null) {
      void runReplayAndGoLive(client, since);
    }
  }

  const handleUpgrade = (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    let url: URL;
    try {
      url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    } catch {
      rejectUpgrade(socket, 400, 'Bad Request');
      return;
    }

    if (url.pathname !== wsPath) {
      // Ignore unrelated upgrade paths cleanly.
      socket.destroy();
      return;
    }

    const matchId = url.searchParams.get('matchId')?.trim() ?? '';
    if (!matchId) {
      rejectUpgrade(socket, 400, 'Missing required query parameter: matchId');
      return;
    }

    const since = parseNonNegativeInt(url.searchParams.get('since'));
    if (since !== null && Number.isNaN(since)) {
      rejectUpgrade(socket, 400, 'Invalid query parameter: since must be a non-negative integer');
      return;
    }

    let aborted = false;
    const onAbort = () => {
      aborted = true;
    };
    socket.once('close', onAbort);

    void matchExists(matchId)
      .then((exists) => {
        socket.off('close', onAbort);
        if (aborted || socket.destroyed) return;

        if (!exists) {
          rejectUpgrade(socket, 404, 'Match not found');
          return;
        }

        wss.handleUpgrade(req, socket, head, (ws) => {
          handleConnection(ws, matchId, since);
        });
      })
      .catch((err) => {
        socket.off('close', onAbort);
        console.error('[WS] Upgrade validation error:', err);
        rejectUpgrade(socket, 500, 'Internal Server Error');
      });
  };

  server.on('upgrade', handleUpgrade);

  return {
    wss,
    rooms,
    getClientCount: (matchId?: string) =>
      matchId ? rooms.getClientCount(matchId) : rooms.getTotalClientCount(),
    close: async () => {
      clearInterval(heartbeatTimer);
      unsubscribeBall();
      unsubscribeMatchEvents();
      server.off('upgrade', handleUpgrade);

      for (const client of rooms.getAllClients()) {
        client.state = 'closed';
        client.queue.length = 0;
        try {
          client.ws.terminate();
        } catch {
          // ignore already closed socket
        }
      }
      rooms.clear();

      await new Promise<void>((resolve) => {
        wss.close(() => resolve());
      });
    },
  };
}
