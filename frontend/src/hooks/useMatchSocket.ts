import { useEffect, useRef, useState } from 'react';
import type { WsBallMessage } from '../types/match';

export type WsConnectionStatus = 'connecting' | 'live' | 'reconnecting' | 'disconnected';

const INITIAL_RETRY_MS = 500;
const MAX_RETRY_MS = 15_000;

export function buildWebSocketUrl(matchId: string, since: number): string {
  const configuredBase = import.meta.env.VITE_WS_BASE_URL?.trim();
  if (configuredBase) {
    const cleanBase = configuredBase.replace(/\/$/, '');
    return `${cleanBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
  }

  const apiBase = import.meta.env.VITE_API_BASE_URL?.trim();
  if (apiBase && /^https?:\/\//i.test(apiBase)) {
    const apiUrl = new URL(apiBase);
    const wsProtocol = apiUrl.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProtocol}//${apiUrl.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}

interface UseMatchSocketOptions {
  matchId: string | null;
  enabled: boolean;
  initialSince: number;
  onBall: (message: WsBallMessage) => void;
}

/**
 * Manages a native WebSocket connection to `/ws?matchId=<id>&since=<lastSeq>`
 * with strict sequence deduplication, automatic exponential-backoff reconnect,
 * and complete cleanup on unmount or match switch.
 */
export function useMatchSocket({
  matchId,
  enabled,
  initialSince,
  onBall,
}: UseMatchSocketOptions): { status: WsConnectionStatus } {
  const [status, setStatus] = useState<WsConnectionStatus>('disconnected');
  const lastSeqRef = useRef<number>(initialSince);
  const onBallRef = useRef(onBall);

  useEffect(() => {
    onBallRef.current = onBall;
  }, [onBall]);

  useEffect(() => {
    lastSeqRef.current = initialSince;
  }, [matchId, initialSince]);

  useEffect(() => {
    if (!enabled || !matchId) {
      setStatus('disconnected');
      return;
    }

    let active = true;
    let attempt = 0;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (!active) return;

      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');
      const url = buildWebSocketUrl(matchId, lastSeqRef.current);
      const ws = new WebSocket(url);
      socket = ws;

      ws.onopen = () => {
        if (!active) {
          ws.close();
          return;
        }
        attempt = 0;
        setStatus('live');
      };

      ws.onmessage = (event) => {
        if (!active) return;
        try {
          const parsed = JSON.parse(String(event.data)) as Partial<WsBallMessage>;
          if (
            parsed.type !== 'ball' ||
            typeof parsed.seq !== 'number' ||
            parsed.matchId !== matchId
          ) {
            return;
          }

          // Ignore duplicate or out-of-order already-processed deliveries.
          if (parsed.seq <= lastSeqRef.current) {
            return;
          }

          lastSeqRef.current = parsed.seq;
          onBallRef.current(parsed as WsBallMessage);
        } catch {
          // Ignore malformed non-JSON messages safely.
        }
      };

      ws.onerror = () => {
        // Close triggers exponential-backoff reconnect below.
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      };

      ws.onclose = () => {
        if (!active) return;
        attempt += 1;
        const delay = Math.min(MAX_RETRY_MS, INITIAL_RETRY_MS * 2 ** (attempt - 1));
        setStatus('reconnecting');
        reconnectTimer = window.setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      active = false;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        socket.close();
      }
    };
  }, [matchId, enabled]);

  return { status };
}
