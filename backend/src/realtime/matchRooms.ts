import { WebSocket } from 'ws';
import type { WsBallMessage, WsMatchEventMessage } from './events';

export type ClientState = 'replaying' | 'live' | 'closed';

export interface TrackedClient {
  id: number;
  matchId: string;
  ws: WebSocket;
  state: ClientState;
  lastSentSeq: number;
  queue: WsBallMessage[];
  isAlive: boolean;
  maxBufferedBytes: number;
}

export const DEFAULT_MAX_BUFFERED_BYTES = 1024 * 1024; // 1 MiB slow-consumer threshold

/**
 * Sends a pre-serialized JSON frame safely to a client if open and not severely backpressured.
 * Returns false if the socket is closed or treated as a stalled slow consumer.
 */
export function safeSend(
  client: TrackedClient,
  payload: string,
  options?: { terminateOnSlowConsumer?: boolean },
): boolean {
  if (client.state === 'closed' || client.ws.readyState !== WebSocket.OPEN) {
    return false;
  }

  if (client.ws.bufferedAmount > client.maxBufferedBytes) {
    if (options?.terminateOnSlowConsumer) {
      client.state = 'closed';
      client.queue.length = 0;
      client.ws.terminate();
    }
    return false;
  }

  try {
    client.ws.send(payload);
    return true;
  } catch {
    return false;
  }
}

/**
 * Manages match-specific WebSocket room subscriptions with O(1) join/leave and single-serialize fan-out.
 */
export class MatchRoomManager {
  private readonly rooms = new Map<string, Set<TrackedClient>>();

  public join(matchId: string, client: TrackedClient): void {
    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set<TrackedClient>();
      this.rooms.set(matchId, room);
    }
    room.add(client);
  }

  public leave(matchId: string, client: TrackedClient): void {
    const room = this.rooms.get(matchId);
    if (!room) return;
    room.delete(client);
    if (room.size === 0) {
      this.rooms.delete(matchId);
    }
  }

  public getClientCount(matchId: string): number {
    return this.rooms.get(matchId)?.size ?? 0;
  }

  public getTotalClientCount(): number {
    let total = 0;
    for (const room of this.rooms.values()) {
      total += room.size;
    }
    return total;
  }

  public getAllClients(): TrackedClient[] {
    const all: TrackedClient[] = [];
    for (const room of this.rooms.values()) {
      for (const client of room) {
        all.push(client);
      }
    }
    return all;
  }

  /**
   * Fans out a live ball message to every client subscribed to `message.matchId`.
   * - Serializes JSON once per ball event for all clients in the room.
   * - Clients currently replaying from PostgreSQL queue the event for race-free flush.
   * - Live clients deduplicate strictly by sequence number.
   */
  public broadcastBall(message: WsBallMessage): number {
    const room = this.rooms.get(message.matchId);
    if (!room || room.size === 0) return 0;

    const serialized = JSON.stringify(message);
    let sentCount = 0;

    for (const client of [...room]) {
      if (client.state === 'closed') {
        room.delete(client);
        continue;
      }

      if (client.state === 'replaying') {
        client.queue.push(message);
        continue;
      }

      if (message.seq <= client.lastSentSeq) {
        continue;
      }

      const sent = safeSend(client, serialized, { terminateOnSlowConsumer: true });
      if (sent) {
        client.lastSentSeq = message.seq;
        sentCount += 1;
      } else if ((client.state as ClientState) === 'closed') {
        room.delete(client);
      }
    }

    if (room.size === 0) {
      this.rooms.delete(message.matchId);
    }

    return sentCount;
  }

  /**
   * Fans out non-ball match events (predictions, leaderboard, chat, async AI commentary)
   * to all open clients subscribed to `message.matchId` without affecting ball sequencing.
   */
  public broadcastMatchEvent(message: WsMatchEventMessage): number {
    const room = this.rooms.get(message.matchId);
    if (!room || room.size === 0) return 0;

    const serialized = JSON.stringify(message);
    let sentCount = 0;

    for (const client of [...room]) {
      if (client.state === 'closed') {
        room.delete(client);
        continue;
      }
      const sent = safeSend(client, serialized, { terminateOnSlowConsumer: true });
      if (sent) {
        sentCount += 1;
      } else if ((client.state as ClientState) === 'closed') {
        room.delete(client);
      }
    }

    if (room.size === 0) {
      this.rooms.delete(message.matchId);
    }

    return sentCount;
  }

  public clear(): void {
    for (const room of this.rooms.values()) {
      for (const client of room) {
        client.state = 'closed';
        client.queue.length = 0;
      }
    }
    this.rooms.clear();
  }
}
