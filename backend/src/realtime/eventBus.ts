import type { MatchBallEvent } from '../cricket/types';
import { matchSimulator } from '../modules/matches/matchSimulator';

export type BallEventListener = (event: MatchBallEvent) => void;

/**
 * Abstraction layer between the ball producer (matchSimulator) and the WebSocket hub.
 * Single-instance deployments use InProcessBallEventBus.
 * Multi-instance deployments can drop in a RedisPubSubEventBus implementing this same interface
 * without modifying room management or WebSocket connection handling.
 */
export interface RealtimeEventBus {
  subscribeBall(listener: BallEventListener): () => void;
}

export class SimulatorEventBus implements RealtimeEventBus {
  public subscribeBall(listener: BallEventListener): () => void {
    matchSimulator.on('ball', listener);
    return () => {
      matchSimulator.off('ball', listener);
    };
  }
}
