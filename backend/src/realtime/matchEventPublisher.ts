import { EventEmitter } from 'events';
import type { WsMatchEventMessage } from './events';

/**
 * Decoupled in-process publisher for non-ball realtime match events
 * (predictions, leaderboard, fan chat, async AI commentary).
 * Route handlers and background workers publish here without importing wsServer directly.
 * Can be swapped for Redis Pub/Sub in multi-instance deployments.
 */
class MatchEventPublisher extends EventEmitter {
  public publish(event: WsMatchEventMessage): void {
    this.emit('match_event', event);
  }

  public subscribe(listener: (event: WsMatchEventMessage) => void): () => void {
    this.on('match_event', listener);
    return () => {
      this.off('match_event', listener);
    };
  }
}

export const matchEventPublisher = new MatchEventPublisher();
